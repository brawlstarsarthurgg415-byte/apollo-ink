import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(testDir, "../..");
const relayFile = path.join(root, "relay/src/server.js");
const agentFile = path.join(root, "agent/src/agent.js");
const userId = "11111111-1111-4111-8111-111111111111";
const deviceId = "22222222-2222-4222-8222-222222222222";

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve(server.address().port);
    });
  });
}

function closeServer(server) {
  if (!server?.listening) return Promise.resolve();
  return new Promise((resolve) => server.close(() => resolve()));
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      resolve();
    }, 4000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

function waitForOutput(child, marker, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for process output: " + marker + "\n" + output));
    }, timeoutMs);
    const onStdout = (chunk) => {
      output += chunk.toString();
      if (output.includes(marker)) {
        cleanup();
        resolve(output);
      }
    };
    const onStderr = (chunk) => { output += chunk.toString(); };
    const onExit = (code) => {
      cleanup();
      reject(new Error("Process exited early (" + code + "): " + output));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.stdout.off("data", onStdout);
      child.stderr.off("data", onStderr);
      child.off("exit", onExit);
    };
    child.stdout.on("data", onStdout);
    child.stderr.on("data", onStderr);
    child.on("exit", onExit);
  });
}

function waitForWsMessage(ws, predicate, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off("message", onMessage);
      reject(new Error("Timed out waiting for WebSocket message"));
    }, timeoutMs);
    const onMessage = (data, isBinary) => {
      let matches = false;
      try { matches = predicate(data, isBinary); } catch {}
      if (matches) {
        clearTimeout(timer);
        ws.off("message", onMessage);
        resolve({ data, isBinary });
      }
    };
    ws.on("message", onMessage);
  });
}

function supabaseStub() {
  const rows = [];
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/auth/v1/user") {
      if (req.headers.apikey !== "sb_publishable_test" ||
          req.headers.authorization !== "Bearer user-access-token") {
        res.writeHead(401).end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: userId }));
      return;
    }

    if (url.pathname !== "/rest/v1/ssh_openbridge_devices" ||
        req.headers.apikey !== "sb_secret_test" ||
        req.headers.authorization) {
      res.writeHead(401).end();
      return;
    }

    if (req.method === "GET") {
      let found = [...rows];
      const id = url.searchParams.get("id");
      const owner = url.searchParams.get("owner_id");
      const revoked = url.searchParams.get("revoked_at");
      if (id?.startsWith("eq.")) found = found.filter((row) => row.id === id.slice(3));
      if (owner?.startsWith("eq.")) found = found.filter((row) => row.owner_id === owner.slice(3));
      if (revoked === "is.null") found = found.filter((row) => row.revoked_at === null);
      const selection = url.searchParams.get("select");
      if (selection) {
        const keys = selection.split(",");
        found = found.map((row) => Object.fromEntries(keys.map((key) => [key, row[key]])));
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(found));
      return;
    }

    let body = "";
    for await (const chunk of req) body += chunk;
    const payload = body ? JSON.parse(body) : {};

    if (req.method === "POST") {
      const row = {
        id: deviceId,
        owner_id: payload.owner_id,
        name: payload.name,
        agent_token_hash: payload.agent_token_hash,
        allowed_targets: payload.allowed_targets,
        created_at: new Date().toISOString(),
        last_seen_at: null,
        revoked_at: null
      };
      rows.push(row);
      const selection = url.searchParams.get("select") || "id,name,created_at,allowed_targets";
      const publicRow = Object.fromEntries(selection.split(",").map((key) => [key, row[key]]));
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify([publicRow]));
      return;
    }

    if (req.method === "PATCH") {
      const id = url.searchParams.get("id");
      const owner = url.searchParams.get("owner_id");
      const row = rows.find((entry) =>
        entry.id === (id?.startsWith("eq.") ? id.slice(3) : entry.id) &&
        entry.owner_id === (owner?.startsWith("eq.") ? owner.slice(3) : entry.owner_id) &&
        (url.searchParams.get("revoked_at") !== "is.null" || entry.revoked_at === null)
      );
      if (row) Object.assign(row, payload);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(row ? [row] : []));
      return;
    }
    res.writeHead(405).end();
  });
}

test("relay authenticates a device and carries TCP through the local agent", { timeout: 20000 }, async (t) => {
  const fakeSupabase = supabaseStub();
  const supabasePort = await listen(fakeSupabase);
  const echoServer = net.createServer((socket) => socket.pipe(socket));
  const echoPort = await listen(echoServer);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "openbridge-agent-"));

  const probe = net.createServer();
  const relayPort = await listen(probe);
  await closeServer(probe);

  const relay = spawn(process.execPath, [relayFile], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(relayPort),
      SUPABASE_URL: "http://127.0.0.1:" + supabasePort,
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      SUPABASE_SECRET_KEY: "sb_secret_test",
      DASHBOARD_ORIGINS: "http://127.0.0.1:3000"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  let agent;
  let client;
  t.after(async () => {
    try { client?.terminate(); } catch {}
    await stopChild(agent);
    await stopChild(relay);
    await closeServer(echoServer);
    await closeServer(fakeSupabase);
    fs.rmSync(home, { recursive: true, force: true });
  });

  await waitForOutput(relay, "SSH OpenBridge relay listening");
  const httpBase = "http://127.0.0.1:" + relayPort;
  const health = await fetch(httpBase + "/healthz");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, service: "ssh-openbridge-relay", setupComplete: true });

  const createdResponse = await fetch(httpBase + "/v1/devices", {
    method: "POST",
    headers: {
      authorization: "Bearer user-access-token",
      "content-type": "application/json"
    },
    body: JSON.stringify({ name: "Termux test device" })
  });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(created.device.id, deviceId);
  assert.equal("agent_token_hash" in created.device, false);
  assert.equal(typeof created.agent_token, "string");
  assert.equal(created.agent_token.length > 30, true);

  const configDir = path.join(home, ".config", "ssh-openbridge");
  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(configDir, "agent.json"), JSON.stringify({
    relayUrl: httpBase,
    deviceId,
    agentToken: created.agent_token,
    targets: { ssh: { host: "127.0.0.1", port: echoPort } }
  }), { mode: 0o600 });

  agent = spawn(process.execPath, [agentFile], {
    cwd: root,
    env: { ...process.env, HOME: home },
    stdio: ["ignore", "pipe", "pipe"]
  });
  await waitForOutput(agent, "OpenBridge agent connected");

  const wsUrl = "ws://127.0.0.1:" + relayPort + "/v1/tunnel/" + deviceId + "/ssh";
  client = new WebSocket(wsUrl, {
    headers: { authorization: "Bearer user-access-token" }
  });
  client.on("error", () => {});
  const readyPromise = waitForWsMessage(client, (message, isBinary) =>
    !isBinary && JSON.parse(message.toString()).type === "ready"
  );
  await once(client, "open");
  await readyPromise;

  const data = Buffer.from("openbridge-tcp-roundtrip");
  const responsePromise = waitForWsMessage(client, (_message, isBinary) => isBinary);
  client.send(data, { binary: true });
  const echoed = await responsePromise;
  assert.equal(echoed.data.toString(), data.toString());

  const closedPromise = once(client, "close");
  const revoked = await fetch(httpBase + "/v1/devices/" + deviceId, {
    method: "DELETE",
    headers: { authorization: "Bearer user-access-token" }
  });
  assert.equal(revoked.status, 200);
  assert.deepEqual(await revoked.json(), { revoked: true });
  await closedPromise;
});
