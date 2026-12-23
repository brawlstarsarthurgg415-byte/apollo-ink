import http from "node:http";
import crypto from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";

const PORT = Number(process.env.PORT || 10000);
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "";
const CONTROL_FUNCTION_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/ssh-openbridge-control` : "";
const AGENT_AUTH_FUNCTION_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/ssh-openbridge-agent-auth` : "";
const ALLOWED_ORIGINS = new Set(
  (process.env.DASHBOARD_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
);
const MAX_STREAMS_PER_DEVICE = Number(process.env.MAX_STREAMS_PER_DEVICE || 4);
const HEARTBEAT_MS = 25_000;

const DATABASE_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
if (!DATABASE_CONFIGURED) {
  console.warn("SSH OpenBridge relay started in setup mode; configure the Supabase URL and publishable key.");
}

const agents = new Map();
const agentStreams = new Map();
const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
const tunnelWss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });

function json(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  res.end(JSON.stringify(body));
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (!ALLOWED_ORIGINS.has(origin)) return false;
  res.setHeader("access-control-allow-origin", origin);
  res.setHeader("vary", "Origin");
  res.setHeader("access-control-allow-methods", "GET,POST,DELETE,OPTIONS");
  res.setHeader("access-control-allow-headers", "Authorization,Content-Type");
  res.setHeader("access-control-max-age", "600");
  return true;
}

async function readBody(req, maxBytes = 16 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  if (!total) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function bearer(req) {
  const header = req.headers.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1] || null;
}

async function userFromToken(token) {
  if (!DATABASE_CONFIGURED || !token) return null;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      authorization: `Bearer ${token}`
    },
    signal: AbortSignal.timeout(8_000)
  });
  if (!response.ok) return null;
  const user = await response.json();
  return user?.id ? user : null;
}

async function controlRequest(path, method, userToken, body) {
  if (!DATABASE_CONFIGURED) {
    const error = new Error("Supabase functions are not configured");
    error.status = 503;
    throw error;
  }
  const response = await fetch(`${CONTROL_FUNCTION_URL}${path}`, {
    method,
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      authorization: `Bearer ${userToken}`,
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || "Supabase control function failed");
    error.status = response.status >= 500 ? 503 : response.status;
    throw error;
  }
  return payload;
}

async function verifyAgentToken(deviceId, suppliedToken) {
  if (!DATABASE_CONFIGURED || typeof suppliedToken !== "string" || !/^[a-f0-9]{64}$/.test(suppliedToken)) return null;
  const response = await fetch(AGENT_AUTH_FUNCTION_URL, {
    method: "POST",
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      "content-type": "application/json"
    },
    body: JSON.stringify({ device_id: deviceId, agent_token: suppliedToken }),
    signal: AbortSignal.timeout(8_000)
  });
  if (!response.ok) return null;
  const result = await response.json().catch(() => null);
  return result?.valid === true ? result : null;
}

async function authorizeTunnel(deviceId, target, userToken) {
  const result = await controlRequest("/authorize-tunnel", "POST", userToken, {
    device_id: deviceId,
    target
  });
  return result?.authorized === true;
}

function closeDeviceStreams(deviceId, code = 4001, reason = "device disconnected") {
  const streams = agentStreams.get(deviceId);
  if (!streams) return;
  for (const [streamId, client] of streams.entries()) {
    try { client.send(JSON.stringify({ type: "close", streamId, reason })); } catch {}
    try { client.close(code, reason); } catch {}
  }
  streams.clear();
}

function rejectUpgrade(socket, status, message) {
  const body = message || "Unauthorized";
  const phrase = ({401:"Unauthorized",403:"Forbidden",429:"Too Many Requests",503:"Service Unavailable"})[status] || "Bad Request";
  socket.write(
    `HTTP/1.1 ${status} ${phrase}\r\n` +
    "Connection: close\r\n" +
    "Content-Type: text/plain; charset=utf-8\r\n" +
    `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n` +
    body
  );
  socket.destroy();
}

function frame(streamId, payload) {
  const output = Buffer.allocUnsafe(4 + payload.length);
  output.writeUInt32BE(streamId, 0);
  payload.copy(output, 4);
  return output;
}

function parseBearerFromUpgrade(req) {
  return bearer(req);
}

const server = http.createServer(async (req, res) => {
  try {
    if (!cors(req, res)) return json(res, 403, { error: "origin_not_allowed" });
    const url = new URL(req.url || "/", "http://localhost");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }
    if (req.method === "POST" && url.pathname === "/v1/pair") {
      if (!DATABASE_CONFIGURED) return json(res, 503, { error: "relay_not_configured" });
      const body = await readBody(req);
      const pairingCode = typeof body.pairing_code === "string" ? body.pairing_code.toLowerCase() : "";
      const deviceName = typeof body.device_name === "string" ? body.device_name.trim().slice(0, 60) : "Termux device";
      if (!/^[a-f0-9]{64}$/.test(pairingCode) || !deviceName) {
        return json(res, 400, { error: "invalid_pairing_request" });
      }
      const pairingResponse = await fetch(AGENT_AUTH_FUNCTION_URL, {
        method: "POST",
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          action: "pair",
          pairing_code: pairingCode,
          device_name: deviceName
        }),
        signal: AbortSignal.timeout(12_000)
      });
      const pairingResult = await pairingResponse.json().catch(() => ({}));
      return json(res, pairingResponse.status, pairingResult);
    }

    if (req.method === "GET" && url.pathname === "/healthz") {
      return json(res, 200, {
        ok: true,
        service: "ssh-openbridge-relay",
        setupComplete: DATABASE_CONFIGURED
      });
    }

    if (req.method === "POST" && url.pathname === "/v1/pairings") {
      const token = bearer(req);
      const user = await userFromToken(token);
      if (!user) return json(res, 401, { error: "unauthorized" });
      const body = await readBody(req);
      const result = await controlRequest("/pairings", "POST", token, body);
      return json(res, 201, result);
    }

    if (url.pathname === "/v1/devices") {
      const token = bearer(req);
      const user = await userFromToken(token);
      if (!user) return json(res, 401, { error: "unauthorized" });

      if (req.method === "GET") {
        const rows = await controlRequest("/devices", "GET", token);
        return json(res, 200, rows.map((row) => ({
          ...row,
          online: agents.has(row.id)
        })));
      }

      if (req.method === "POST") {
        const body = await readBody(req);
        const result = await controlRequest("/devices", "POST", token, body);
        return json(res, 201, result);
      }
    }

    const revokeMatch = /^\/v1\/devices\/([0-9a-f-]{36})$/.exec(url.pathname);
    if (req.method === "DELETE" && revokeMatch) {
      const token = bearer(req);
      const user = await userFromToken(token);
      if (!user) return json(res, 401, { error: "unauthorized" });
      const deviceId = revokeMatch[1];
      const result = await controlRequest(`/devices/${deviceId}`, "DELETE", token);
      const agent = agents.get(deviceId);
      if (agent) {
        agents.delete(deviceId);
        try { agent.close(4003, "device revoked"); } catch {}
      }
      closeDeviceStreams(deviceId, 4003, "device revoked");
      agentStreams.delete(deviceId);
      return json(res, 200, result);
    }

    return json(res, 404, { error: "not_found" });
  } catch (error) {
    console.error("request failed:", error.message);
    return json(res, error.status || 500, {
      error: error.status ? "service_error" : "internal_error"
    });
  }
});

server.on("upgrade", async (req, socket, head) => {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    const origin = req.headers.origin;
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return rejectUpgrade(socket, 403, "origin_not_allowed");
    }
    if (!DATABASE_CONFIGURED) {
      return rejectUpgrade(socket, 503, "relay_not_configured");
    }
    const agentMatch = /^\/v1\/agent\/([0-9a-f-]{36})$/.exec(url.pathname);
    const tunnelMatch = /^\/v1\/tunnel\/([0-9a-f-]{36})\/([a-z0-9_-]{1,32})$/.exec(url.pathname);

    if (agentMatch) {
      const deviceId = agentMatch[1];
      const suppliedToken = parseBearerFromUpgrade(req);
      const authorization = await verifyAgentToken(deviceId, suppliedToken);
      if (!authorization) {
        return rejectUpgrade(socket, 401, "Invalid device token");
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const previous = agents.get(deviceId);
        if (previous && previous.readyState === WebSocket.OPEN) {
          try { previous.close(4001, "replaced by reconnect"); } catch {}
        }
        closeDeviceStreams(deviceId, 4001, "agent reconnected");
        agents.set(deviceId, ws);
        agentStreams.set(deviceId, new Map());
        ws.isAlive = true;
        ws.on("pong", () => {
          ws.isAlive = true;
        });
        ws.on("message", (data, isBinary) => {
          if (isBinary) {
            if (data.length < 4) return;
            const streamId = data.readUInt32BE(0);
            const client = agentStreams.get(deviceId)?.get(streamId);
            if (client?.readyState === WebSocket.OPEN) client.send(data.subarray(4), { binary: true });
            return;
          }
          let message;
          try { message = JSON.parse(data.toString()); } catch { return; }
          const streamId = Number(message.streamId);
          const client = agentStreams.get(deviceId)?.get(streamId);
          if (!client || client.readyState !== WebSocket.OPEN) return;
          if (message.type === "ready") {
            client._openbridgeOpened = true;
            clearTimeout(client._openbridgeTimeout);
            client.send(JSON.stringify({ type: "ready" }));
          }
          if (message.type === "error") {
            clearTimeout(client._openbridgeTimeout);
            client.send(JSON.stringify({ type: "error", message: "local_target_unavailable" }));
            client.close(1011, "local target unavailable");
            agentStreams.get(deviceId)?.delete(streamId);
          }
          if (message.type === "close") {
            clearTimeout(client._openbridgeTimeout);
            client.send(JSON.stringify({ type: "close" }));
            client.close(1000, "target closed");
            agentStreams.get(deviceId)?.delete(streamId);
          }
        });
        ws.on("close", () => {
          if (agents.get(deviceId) === ws) {
            agents.delete(deviceId);
            closeDeviceStreams(deviceId);
            agentStreams.delete(deviceId);
          }
        });
        ws.on("error", () => {});
      });
      return;
    }

    if (tunnelMatch) {
      const [, deviceId, target] = tunnelMatch;
      const user = await userFromToken(parseBearerFromUpgrade(req));
      if (!user) return rejectUpgrade(socket, 401, "Authentication required");
      const authorized = await authorizeTunnel(deviceId, target, parseBearerFromUpgrade(req));
      if (!authorized) {
        return rejectUpgrade(socket, 403, "Device or target not allowed");
      }
      const agent = agents.get(deviceId);
      if (!agent || agent.readyState !== WebSocket.OPEN) {
        return rejectUpgrade(socket, 503, "Device is offline");
      }
      const streams = agentStreams.get(deviceId) || new Map();
      agentStreams.set(deviceId, streams);
      if (streams.size >= MAX_STREAMS_PER_DEVICE) {
        return rejectUpgrade(socket, 429, "Too many streams");
      }

      tunnelWss.handleUpgrade(req, socket, head, (client) => {
        client.isAlive = true;
        client.on("pong", () => { client.isAlive = true; });
        let streamId;
        do { streamId = crypto.randomBytes(4).readUInt32BE(0); } while (!streamId || streams.has(streamId));
        streams.set(streamId, client);
        client.on("message", (data, isBinary) => {
          if (!isBinary || !client._openbridgeOpened || agent.readyState !== WebSocket.OPEN) return;
          agent.send(frame(streamId, Buffer.from(data)), { binary: true });
        });
        client.on("close", () => {
          clearTimeout(client._openbridgeTimeout);
          streams.delete(streamId);
          if (agent.readyState === WebSocket.OPEN) {
            agent.send(JSON.stringify({ type: "close", streamId }));
          }
        });
        client.on("error", () => {});

        agent.send(JSON.stringify({ type: "open", streamId, target }));
        client._openbridgeTimeout = setTimeout(() => {
          if (!client._openbridgeOpened && client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({ type: "error", message: "target_open_timeout" }));
            client.close(1011, "target open timeout");
            streams.delete(streamId);
          }
        }, 8_000);
      });
      return;
    }

    rejectUpgrade(socket, 403, "WebSocket route not allowed");
  } catch (error) {
    console.error("upgrade failed:", error.message);
    rejectUpgrade(socket, 503, "Relay unavailable");
  }
});

const heartbeat = setInterval(() => {
  for (const [deviceId, ws] of agents.entries()) {
    if (ws.isAlive === false) {
      try { ws.terminate(); } catch {}
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
  for (const client of tunnelWss.clients) {
    if (client.isAlive === false) {
      try { client.terminate(); } catch {}
      continue;
    }
    client.isAlive = false;
    try { client.ping(); } catch {}
  }
}, HEARTBEAT_MS);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`SSH OpenBridge relay listening on ${PORT}`);
});

function shutdown() {
  clearInterval(heartbeat);
  for (const ws of agents.values()) {
    try { ws.close(1001, "server shutting down"); } catch {}
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
