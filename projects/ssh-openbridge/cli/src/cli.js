import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { stdin, stdout } from "node:process";
import { WebSocket } from "ws";

const configDir = path.join(os.homedir(), ".config", "ssh-openbridge");
const sessionPath = path.join(configDir, "session.json");
const supabaseUrl = (process.env.OPENBRIDGE_SUPABASE_URL || "").replace(/\/$/, "");
const publishableKey = process.env.OPENBRIDGE_SUPABASE_PUBLISHABLE_KEY || process.env.OPENBRIDGE_SUPABASE_ANON_KEY || "";
const relayUrl = (process.env.OPENBRIDGE_RELAY_URL || "").replace(/\/$/, "");

async function authRequest(pathname, body) {
  if (!supabaseUrl || !publishableKey) {
    throw new Error("Set OPENBRIDGE_SUPABASE_URL and OPENBRIDGE_SUPABASE_PUBLISHABLE_KEY first.");
  }
  const response = await fetch(`${supabaseUrl}/auth/v1/${pathname}`, {
    method: "POST",
    headers: { apikey: publishableKey, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || "Supabase authentication failed");
  return data;
}

async function saveSession(session) {
  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2), { mode: 0o600 });
  try { fs.chmodSync(sessionPath, 0o600); } catch {}
}

function promptLine(prompt, { hidden = false } = {}) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Login requires an interactive terminal so the password can be entered safely.");
  }
  return new Promise((resolve, reject) => {
    let value = "";
    let finished = false;
    stdout.write(prompt);
    if (hidden) stdin.setRawMode(true);
    stdin.resume();

    const cleanup = () => {
      if (finished) return;
      finished = true;
      stdin.off("data", onData);
      if (hidden) stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };

    const onData = (chunk) => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\u0003") {
          cleanup();
          reject(new Error("Login canceled."));
          return;
        }
        if (char === "\r" || char === "\n") {
          cleanup();
          resolve(value);
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
          if (!hidden) stdout.write("\b \b");
          continue;
        }
        if (char >= " " && char !== "\u007f") {
          value += char;
          if (!hidden) stdout.write(char);
        }
      }
    };

    stdin.on("data", onData);
  });
}

async function login() {
  const email = await promptLine("Supabase email: ");
  const password = await promptLine("Supabase password (hidden): ", { hidden: true });
  const data = await authRequest("token?grant_type=password", { email: email.trim(), password });
  await saveSession({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600)
  });
  console.log("Session saved locally.");
}

async function getSession() {
  if (!fs.existsSync(sessionPath)) {
    throw new Error("Not logged in. Run: npm run cli -- login");
  }
  const session = JSON.parse(fs.readFileSync(sessionPath, "utf8"));
  if (session.expires_at > Math.floor(Date.now() / 1000) + 60) return session;
  const refreshed = await authRequest("token?grant_type=refresh_token", {
    refresh_token: session.refresh_token
  });
  const next = {
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + Number(refreshed.expires_in || 3600)
  };
  await saveSession(next);
  return next;
}

function parseOptions(args) {
  const result = {};
  for (let i = 0; i < args.length; i += 1) {
    const key = args[i];
    if (!key.startsWith("--") || !args[i + 1]) throw new Error(`Invalid option: ${key}`);
    result[key.slice(2)] = args[++i];
  }
  return result;
}

async function forward(args) {
  if (!relayUrl) throw new Error("Set OPENBRIDGE_RELAY_URL first.");
  const options = parseOptions(args);
  const deviceId = options["device-id"];
  const target = options.target || "ssh";
  const localPort = Number(options["local-port"] || 2222);
  if (!deviceId || !/^[0-9a-f-]{36}$/i.test(deviceId)) throw new Error("--device-id must be a device UUID.");
  if (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535) throw new Error("Invalid --local-port.");
  if (!/^[a-z0-9_-]{1,32}$/.test(target)) throw new Error("Invalid --target.");
  const session = await getSession();
  const relay = new URL(relayUrl);
  relay.protocol = relay.protocol === "https:" ? "wss:" : "ws:";
  relay.pathname = `/v1/tunnel/${deviceId}/${target}`;
  relay.search = "";

  const sockets = new Set();
  const localServer = net.createServer((localSocket) => {
    sockets.add(localSocket);
    localSocket.on("close", () => sockets.delete(localSocket));
    const remote = new WebSocket(relay, {
      headers: { authorization: `Bearer ${session.access_token}` },
      handshakeTimeout: 10_000,
      maxPayload: 128 * 1024
    });
    let ready = false;
    let pending = [];
    let pendingBytes = 0;

    localSocket.on("data", (chunk) => {
      if (ready && remote.readyState === WebSocket.OPEN) {
        remote.send(chunk, { binary: true });
        return;
      }
      pendingBytes += chunk.length;
      if (pendingBytes > 128 * 1024) {
        localSocket.destroy(new Error("Tunnel handshake buffer limit reached"));
        remote.close();
        return;
      }
      pending.push(Buffer.from(chunk));
    });

    remote.on("message", (data, isBinary) => {
      if (isBinary) {
        localSocket.write(data);
        return;
      }
      let message;
      try { message = JSON.parse(data.toString()); } catch { return; }
      if (message.type === "ready") {
        ready = true;
        for (const chunk of pending) remote.send(chunk, { binary: true });
        pending = [];
        pendingBytes = 0;
        return;
      }
      if (message.type === "error") {
        console.error("Target unavailable or tunnel rejected.");
        localSocket.destroy();
        remote.close();
      }
      if (message.type === "close") localSocket.end();
    });
    remote.on("error", () => localSocket.destroy());
    remote.on("close", () => localSocket.destroy());
    localSocket.on("error", () => remote.close());
    localSocket.on("close", () => remote.close());
  });

  localServer.on("error", (error) => {
    console.error(`Could not listen on 127.0.0.1:${localPort}: ${error.message}`);
    process.exitCode = 1;
  });
  localServer.listen(localPort, "127.0.0.1", () => {
    console.log(`Tunnel listening on 127.0.0.1:${localPort}. Connect with your SSH client.`);
    console.log(`Example: ssh -p ${localPort} TERMUX_USER@127.0.0.1`);
  });
  const stop = () => {
    localServer.close();
    for (const socket of sockets) socket.destroy();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "login") await login();
  else if (command === "logout") {
    if (fs.existsSync(sessionPath)) fs.rmSync(sessionPath);
    console.log("Local session removed.");
  } else if (command === "forward") await forward(args);
  else {
    console.log("Commands: login | logout | forward --device-id UUID [--target ssh] [--local-port 2222]");
    process.exitCode = 2;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
