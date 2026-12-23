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
import crypto from "node:crypto";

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
  const pairings = new Map();
  const hash = (value) => {
    return crypto.createHash("sha256").update(value, "utf8").digest("hex");
  };
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (status, data) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };

    if (url.pathname === "/auth/v1/user") {
      if (req.headers.apikey !== "sb_publishable_test" ||
          req.headers.authorization !== "Bearer user-access-token") {
        send(401, { error: "unauthorized" });
        return;
      }
      send(200, { id: userId });
      return;
    }

    let body = {};
    if (req.method !== "GET") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      body = raw ? JSON.parse(raw) : {};
    }

    if (url.pathname === "/functions/v1/ssh-openbridge-agent-auth") {
      if (req.method !== "POST" || req.headers.apikey !== "sb_publishable_test") {
        send(401, { error: "unauthorized" });
        return;
      }
      if (body.action === "pair") {
        const pairHash = hash(String(body.pairing_code || ""));
        const pairing = pairings.get(pairHash);
        if (!pairing || pairing.consumed || pairing.expires_at <= Date.now()) {
          send(401, { error: "pairing_invalid_or_expired" });
          return;
        }
        pairing.consumed = true;
        const token = crypto.randomBytes(32).toString("hex");
        const row = {
          id: deviceId,
          owner_id: pairing.owner_id,
          name: pairing.name,
          agent_token_hash: hash(token),
          allowed_targets: ["ssh"],
          created_at: new Date().toISOString(),
          last_seen_at: null,
          revoked_at: null
        };
        rows.push(row);
        send(201, {
          device: { id: row.id, name: row.name, created_at: row.created_at, allowed_targets: row.allowed_targets },
          agent_token: token,
          relay_url: "http://127.0.0.1",
          targets: { ssh: { host: "127.0.0.1", port: 8022 } }
        });
        return;
      }
      const row = rows.find((entry) =>
        entry.id === body.device_id &&
        entry.agent_token_hash === hash(String(body.agent_token || "")) &&
        entry.revoked_at === null
      );
      if (!row) {
        send(401, { error: "invalid_device_credentials" });
        return;
      }
      row.last_seen_at = new Date().toISOString();
      send(200, { valid: true, allowed_targets: row.allowed_targets });
      return;
    }

    if (!url.pathname.startsWith("/functions/v1/ssh-openbridge-control")) {
      send(404, { error: "not_found" });
      return;
    }
    if (req.headers.apikey !== "sb_publishable_test" ||
        req.headers.authorization !== "Bearer user-access-token") {
      send(401, { error: "unauthorized" });
      return;
    }

    const route = url.pathname.replace("/functions/v1/ssh-openbridge-control", "") || "/";
    if (route === "/pairings" && req.method === "POST") {
      const code = crypto.randomBytes(32).toString("hex");
      const expiresAt = Date.now() + 5 * 60 * 1000;
      pairings.set(hash(code), { owner_id: userId, name: body.name, expires_at: expiresAt, consumed: false });
      send(201, { pairing_code: code, expires_at: new Date(expiresAt).toISOString() });
      return;
    }
    if (route === "/devices" && req.method === "GET") {
      send(200, rows.filter((row) => row.owner_id === userId && row.revoked_at === null)
        .map(({ id, name, created_at, last_seen_at, allowed_targets }) =>
          ({ id, name, created_at, last_seen_at, allowed_targets })));
      return;
    }
    if (route === "/devices" && req.method === "POST") {
      const token = crypto.randomBytes(32).toString("hex");
      const row = {
        id: deviceId,
        owner_id: userId,
        name: body.name,
        agent_token_hash: hash(token),
        allowed_targets: ["ssh"],
        created_at: new Date().toISOString(),
        last_seen_at: null,
        revoked_at: null
      };
      rows.push(row);
      send(201, {
        device: {
          id: row.id,
          name: row.name,
          created_at: row.created_at,
          allowed_targets: row.allowed_targets,
          online: false
        },
        agent_token: token
      });
      return;
    }
    if (route === "/authorize-tunnel" && req.method === "POST") {
      const row = rows.find((entry) =>
        entry.id === body.device_id &&
        entry.owner_id === userId &&
        entry.revoked_at === null &&
        entry.allowed_targets.includes(body.target)
      );
      send(row ? 200 : 403, row ? { authorized: true } : { error: "device_or_target_not_allowed" });
      return;
    }
    const revoke = /^\/devices\/([0-9a-f-]{36})$/i.exec(route);
    if (revoke && req.method === "DELETE") {
      const row = rows.find((entry) =>
        entry.id === revoke[1] && entry.owner_id === userId && entry.revoked_at === null
      );
      if (!row) {
        send(404, { error: "device_not_found" });
        return;
      }
      row.revoked_at = new Date().toISOString();
      row.agent_token_hash = null;
      send(200, { revoked: true });
      return;
    }
    send(404, { error: "not_found" });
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

  const pairingResponse = await fetch(httpBase + "/v1/pairings", {
    method: "POST",
    headers: {
      authorization: "Bearer user-access-token",
      "content-type": "application/json"
    },
    body: JSON.stringify({ name: "Termux paired test device" })
  });
  assert.equal(pairingResponse.status, 201);
  const pairing = await pairingResponse.json();
  assert.match(pairing.pairing_code, /^[a-f0-9]{64}$/);
  assert.ok(Date.parse(pairing.expires_at) > Date.now());

  const pairedResponse = await fetch(httpBase + "/v1/pair", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pairing_code: pairing.pairing_code, device_name: "Android Termux" })
  });
  assert.equal(pairedResponse.status, 201);
  const created = await pairedResponse.json();
  assert.equal(created.device.id, deviceId);
  assert.equal(created.device.name, "Termux paired test device");
  assert.equal("agent_token_hash" in created.device, false);
  assert.match(created.agent_token, /^[a-f0-9]{64}$/);

  const replayResponse = await fetch(httpBase + "/v1/pair", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pairing_code: pairing.pairing_code, device_name: "Second use" })
  });
  assert.equal(replayResponse.status, 401);

  const listed = await fetch(httpBase + "/v1/devices", {
    headers: { authorization: "Bearer user-access-token" }
  });
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).length, 1);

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
