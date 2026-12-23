import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { WebSocket } from "ws";

const configPath = path.join(os.homedir(), ".config", "ssh-openbridge", "agent.json");
let config;
let stopping = false;
let reconnectDelay = 1_000;
let socket;
let gatewaySocket;
const streams = new Map();
const gatewayStreams = new Map();

function loadConfig() {
  if (!fs.existsSync(configPath)) throw new Error(`Configuration not found: ${configPath}`);
  const stat = fs.statSync(configPath);
  if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) throw new Error("agent.json permissions are too open; run chmod 600 on the file");
  const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
  if (!parsed.relayUrl || !parsed.deviceId || !parsed.agentToken || !parsed.targets) throw new Error("agent.json must contain relayUrl, deviceId, agentToken and targets");
  const relay = new URL(parsed.relayUrl);
  if (relay.protocol !== "https:" && relay.protocol !== "http:") throw new Error("relayUrl must use https:// (or http:// only for local tests)");
  if (parsed.tcpGatewayUrl) {
    const gateway = new URL(parsed.tcpGatewayUrl);
    if (gateway.protocol !== "https:" && gateway.protocol !== "http:") throw new Error("tcpGatewayUrl must use https://");
  }
  for (const [name, target] of Object.entries(parsed.targets)) {
    if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new Error(`Invalid target name: ${name}`);
    if (!target || !["127.0.0.1", "::1"].includes(target.host)) throw new Error(`Target ${name} must use the loopback host 127.0.0.1 or ::1`);
    if (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535) throw new Error(`Invalid port for target ${name}`);
  }
  config = parsed;
}

function control(type, streamId, extra = {}) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, streamId, ...extra }));
}
function closeStream(streamId, notify = true) {
  const tcp = streams.get(streamId);
  if (tcp) {
    streams.delete(streamId);
    try { tcp.destroy(); } catch {}
    if (notify) control("close", streamId);
  }
}
function openLocalTarget(streamId, targetName) {
  if (streams.has(streamId)) return;
  const target = config.targets[targetName];
  if (!target) { control("error", streamId); return; }
  const tcp = net.createConnection({ host: target.host, port: target.port });
  streams.set(streamId, tcp);
  tcp.on("connect", () => control("ready", streamId));
  tcp.on("data", (chunk) => {
    if (socket?.readyState !== WebSocket.OPEN) return;
    for (let offset = 0; offset < chunk.length; offset += 60 * 1024) {
      const part = chunk.subarray(offset, offset + 60 * 1024);
      const packet = Buffer.allocUnsafe(4 + part.length);
      packet.writeUInt32BE(streamId, 0);
      part.copy(packet, 4);
      socket.send(packet, { binary: true });
    }
  });
  tcp.on("error", () => { control("error", streamId); closeStream(streamId, false); });
  tcp.on("close", () => { if (streams.has(streamId)) closeStream(streamId, true); });
}

function connect() {
  if (stopping) return;
  const relay = new URL(config.relayUrl);
  relay.protocol = relay.protocol === "https:" ? "wss:" : "ws:";
  relay.pathname = `/v1/agent/${config.deviceId}`;
  relay.search = "";
  const ws = new WebSocket(relay, { headers: { authorization: `Bearer ${config.agentToken}` }, handshakeTimeout: 10_000, maxPayload: 128 * 1024 });
  socket = ws;
  ws.on("open", () => { reconnectDelay = 1_000; console.log("OpenBridge agent connected."); });
  ws.on("message", (data, isBinary) => {
    if (isBinary) {
      if (data.length < 4) return;
      const id = data.readUInt32BE(0);
      const tcp = streams.get(id);
      if (tcp && !tcp.destroyed) tcp.write(data.subarray(4));
      return;
    }
    let message;
    try { message = JSON.parse(data.toString()); } catch { return; }
    const id = Number(message.streamId);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    if (message.type === "open") openLocalTarget(id, message.target);
    if (message.type === "close") closeStream(id, false);
  });
  ws.on("close", (code) => {
    for (const id of [...streams.keys()]) closeStream(id, false);
    if (stopping) return;
    if (code === 4003) { stopping = true; console.error("This device was revoked. Remove its local agent configuration."); return; }
    const wait = Math.min(reconnectDelay, 30_000) + Math.floor(Math.random() * 500);
    console.log(`Relay disconnected; reconnecting in ${Math.ceil(wait / 1000)}s.`);
    setTimeout(connect, wait);
    reconnectDelay = Math.min(reconnectDelay * 2, 30_000);
  });
  ws.on("error", () => {});
}

function openGatewayTarget(streamId, targetName) {
  if (gatewayStreams.has(streamId)) return;
  const target = config.targets[targetName];
  if (!target) { gatewaySocket?.send(JSON.stringify({ type: "error", streamId })); return; }
  const tcp = net.createConnection({ host: target.host, port: target.port });
  gatewayStreams.set(streamId, tcp);
  tcp.on("connect", () => gatewaySocket?.readyState === WebSocket.OPEN && gatewaySocket.send(JSON.stringify({ type: "ready", streamId })));
  tcp.on("data", (chunk) => {
    if (gatewaySocket?.readyState !== WebSocket.OPEN) return;
    for (let offset = 0; offset < chunk.length; offset += 60 * 1024) {
      const part = chunk.subarray(offset, offset + 60 * 1024);
      const packet = Buffer.allocUnsafe(4 + part.length);
      packet.writeUInt32BE(streamId, 0);
      part.copy(packet, 4);
      gatewaySocket.send(packet, { binary: true });
    }
  });
  tcp.on("error", () => {
    if (gatewaySocket?.readyState === WebSocket.OPEN) gatewaySocket.send(JSON.stringify({ type: "error", streamId }));
    gatewayStreams.delete(streamId);
    tcp.destroy();
  });
  tcp.on("close", () => {
    if (gatewayStreams.has(streamId)) {
      gatewayStreams.delete(streamId);
      if (gatewaySocket?.readyState === WebSocket.OPEN) gatewaySocket.send(JSON.stringify({ type: "close", streamId }));
    }
  });
}
function closeGatewayStream(id) {
  const tcp = gatewayStreams.get(id);
  if (tcp) { gatewayStreams.delete(id); tcp.destroy(); }
}
function connectTcpGateway() {
  if (stopping || !config.tcpGatewayUrl) return;
  const gateway = new URL(config.tcpGatewayUrl);
  gateway.protocol = gateway.protocol === "https:" ? "wss:" : "ws:";
  gateway.pathname = `/v1/agent/${config.deviceId}`;
  gateway.search = "";
  const ws = new WebSocket(gateway, { headers: { authorization: `Bearer ${config.agentToken}` }, handshakeTimeout: 10_000, maxPayload: 128 * 1024 });
  gatewaySocket = ws;
  ws.on("open", () => console.log("Public SSH TCP gateway connected."));
  ws.on("message", (data, isBinary) => {
    if (isBinary) {
      if (data.length < 4) return;
      const id = data.readUInt32BE(0);
      const tcp = gatewayStreams.get(id);
      if (tcp && !tcp.destroyed) tcp.write(data.subarray(4));
      return;
    }
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    const id = Number(msg.streamId);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    if (msg.type === "open") openGatewayTarget(id, msg.target);
    if (msg.type === "close") closeGatewayStream(id);
  });
  ws.on("close", () => {
    for (const id of [...gatewayStreams.keys()]) closeGatewayStream(id);
    if (!stopping) setTimeout(connectTcpGateway, 3000);
  });
  ws.on("error", () => {});
}

try {
  loadConfig();
  console.log("Starting SSH OpenBridge agent.");
  connect();
  if (config.tcpGatewayUrl) connectTcpGateway();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
function shutdown() {
  stopping = true;
  for (const id of [...streams.keys()]) closeStream(id, false);
  for (const id of [...gatewayStreams.keys()]) closeGatewayStream(id);
  try { socket?.close(1000, "agent stopped"); } catch {}
  try { gatewaySocket?.close(1000, "agent stopped"); } catch {}
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
