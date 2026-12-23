import http from "node:http";
import net from "node:net";
import crypto from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";

const HTTP_PORT = Number(process.env.PORT || 8080);
const TCP_PORT = Number(process.env.TCP_PORT || 2222);
const DEVICE_ID = process.env.TCP_DEVICE_ID || "";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "";
const TARGET = process.env.TCP_TARGET || "ssh";
const MAX_CONNECTIONS = Number(process.env.MAX_TCP_CONNECTIONS || 4);
const AUTH_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/ssh-openbridge-agent-auth` : "";

if (!/^[0-9a-f-]{36}$/i.test(DEVICE_ID)) throw new Error("TCP_DEVICE_ID must be the paired device UUID");
if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required");
if (!/^[a-z0-9_-]{1,32}$/.test(TARGET)) throw new Error("Invalid TCP_TARGET");

const agents = new Map();
const streams = new Map();

function frame(id, payload) {
  const out = Buffer.allocUnsafe(4 + payload.length);
  out.writeUInt32BE(id, 0);
  payload.copy(out, 4);
  return out;
}
function control(ws, type, streamId) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, streamId }));
}
async function validToken(deviceId, token) {
  if (!/^[a-f0-9]{64}$/.test(token || "")) return false;
  const response = await fetch(AUTH_URL, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, "content-type": "application/json" },
    body: JSON.stringify({ device_id: deviceId, agent_token: token }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) return false;
  const result = await response.json().catch(() => ({}));
  return result.valid === true;
}
function dropStream(id, notify = true) {
  const item = streams.get(id);
  if (!item) return;
  streams.delete(id);
  clearTimeout(item.timer);
  item.socket.destroy();
  if (notify) control(item.agent, "close", id);
}
const app = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    return res.end(JSON.stringify({ ok: true, service: "apollo-ink-ssh-tcp-gateway", agentOnline: agents.has(DEVICE_ID), tcpPort: TCP_PORT }));
  }
  res.writeHead(404);
  res.end();
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
app.on("upgrade", async (req, socket, head) => {
  const match = /^\/v1\/agent\/([0-9a-f-]{36})$/.exec(new URL(req.url, "http://localhost").pathname);
  if (!match || match[1] !== DEVICE_ID) {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    return;
  }
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || "")?.[1] || "";
  try {
    if (!(await validToken(DEVICE_ID, token))) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
  } catch {
    socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const old = agents.get(DEVICE_ID);
    if (old && old !== ws) old.close(4001, "replaced");
    agents.set(DEVICE_ID, ws);
    ws.on("message", (data, binary) => {
      if (binary) {
        if (data.length < 4) return;
        const id = data.readUInt32BE(0);
        const item = streams.get(id);
        if (item && item.agent === ws && !item.socket.destroyed) item.socket.write(data.subarray(4));
        return;
      }
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      const id = Number(msg.streamId);
      const item = streams.get(id);
      if (!item || item.agent !== ws) return;
      if (msg.type === "ready") {
        item.ready = true;
        clearTimeout(item.timer);
        for (const chunk of item.pending) ws.send(frame(id, chunk), { binary: true });
        item.pending = [];
      } else if (msg.type === "error" || msg.type === "close") {
        dropStream(id, false);
      }
    });
    ws.on("close", () => {
      if (agents.get(DEVICE_ID) === ws) agents.delete(DEVICE_ID);
      for (const [id, item] of streams) if (item.agent === ws) dropStream(id, false);
    });
    ws.on("error", () => {});
    console.log("Device agent connected to TCP gateway.");
  });
});

const tcp = net.createServer((client) => {
  const agent = agents.get(DEVICE_ID);
  if (!agent || agent.readyState !== WebSocket.OPEN) {
    client.end();
    return;
  }
  if (streams.size >= MAX_CONNECTIONS) {
    client.end();
    return;
  }
  let id;
  do { id = crypto.randomBytes(4).readUInt32BE(0); } while (!id || streams.has(id));
  const item = { socket: client, agent, ready: false, pending: [], timer: null };
  streams.set(id, item);
  client.on("data", (chunk) => {
    if (item.ready && agent.readyState === WebSocket.OPEN) agent.send(frame(id, chunk), { binary: true });
    else {
      const pendingBytes = item.pending.reduce((n, part) => n + part.length, 0) + chunk.length;
      if (pendingBytes > 128 * 1024) return dropStream(id);
      item.pending.push(Buffer.from(chunk));
    }
  });
  client.on("close", () => dropStream(id));
  client.on("error", () => dropStream(id));
  item.timer = setTimeout(() => {
    if (!item.ready) dropStream(id);
  }, 10000);
  control(agent, "open", id);
  // The agent's target name is fixed by this gateway's deployment configuration.
  agent.send(JSON.stringify({ type: "open", streamId: id, target: TARGET }));
});

app.listen(HTTP_PORT, "0.0.0.0", () => console.log(`Gateway health server listening on ${HTTP_PORT}`));
tcp.listen(TCP_PORT, "0.0.0.0", () => console.log(`Public TCP gateway listening on ${TCP_PORT}`));
setInterval(() => {
  for (const ws of agents.values()) if (ws.readyState === WebSocket.OPEN) ws.ping();
}, 25000).unref();

function shutdown() {
  for (const [id] of streams) dropStream(id, false);
  for (const ws of agents.values()) ws.close(1001, "gateway shutdown");
  app.close(() => process.exit(0));
  tcp.close();
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
