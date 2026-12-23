#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077

BASE_URL="https://raw.githubusercontent.com/brawlstarsarthurgg415-byte/apollo-ink/feature/ssh-openbridge/projects/ssh-openbridge"
APP_DIR="$HOME/.local/share/ssh-openbridge"
CONFIG_DIR="$HOME/.config/ssh-openbridge"
CONFIG_FILE="$CONFIG_DIR/agent.json"
LOG_FILE="$APP_DIR/agent.log"
PID_FILE="$APP_DIR/agent.pid"
RELAY_URL="https://apollo-ink-ssh-openbridge-relay.onrender.com"

if [ -f "$PID_FILE" ]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    echo "SSH OpenBridge agent já está em execução (PID $OLD_PID)."
    echo "Log: $LOG_FILE"
    exit 0
  fi
fi

if ! command -v pkg >/dev/null 2>&1; then
  echo "Este instalador deve ser executado no Termux."
  exit 1
fi

pkg install -y nodejs-lts openssh curl

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js não foi instalado corretamente."
  exit 1
fi

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "É necessário Node.js 20 ou superior."
  exit 1
fi

mkdir -p "$APP_DIR" "$CONFIG_DIR"
chmod 700 "$APP_DIR" "$CONFIG_DIR"

echo "Baixando o agente oficial da Apollo Ink..."
curl -fsSL --retry 2 "$BASE_URL/agent/src/agent.js" -o "$APP_DIR/agent.js"
cd "$APP_DIR"
npm install --no-save --omit=dev ws@8.23.4

read -r -p "ID do dispositivo: " DEVICE_ID
if [[ ! "$DEVICE_ID" =~ ^[0-9a-fA-F-]{36}$ ]]; then
  echo "ID de dispositivo inválido."
  exit 1
fi

read -r -s -p "Token do agente (entrada oculta): " AGENT_TOKEN
echo
if [[ ! "$AGENT_TOKEN" =~ ^[a-f0-9]{64}$ ]]; then
  echo "Token inválido. Ele deve ter 64 caracteres hexadecimais."
  exit 1
fi

OPENBRIDGE_DEVICE_ID="$DEVICE_ID" OPENBRIDGE_AGENT_TOKEN="$AGENT_TOKEN" OPENBRIDGE_RELAY_URL="$RELAY_URL" node --input-type=module <<'NODE'
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const directory = path.join(os.homedir(), ".config", "ssh-openbridge");
const file = path.join(directory, "agent.json");
const config = {
  relayUrl: process.env.OPENBRIDGE_RELAY_URL,
  deviceId: process.env.OPENBRIDGE_DEVICE_ID,
  agentToken: process.env.OPENBRIDGE_AGENT_TOKEN,
  targets: {
    ssh: { host: "127.0.0.1", port: 8022 }
  }
};

fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
fs.writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 });
fs.chmodSync(file, 0o600);
NODE

unset AGENT_TOKEN
node --check "$APP_DIR/agent.js"
nohup node "$APP_DIR/agent.js" >> "$LOG_FILE" 2>&1 < /dev/null &
AGENT_PID="$!"
printf '%s\n' "$AGENT_PID" > "$PID_FILE"
chmod 600 "$PID_FILE"

sleep 1
if ! kill -0 "$AGENT_PID" 2>/dev/null; then
  echo "O agente não iniciou. Consulte o log: $LOG_FILE"
  tail -n 30 "$LOG_FILE" || true
  exit 1
fi

echo "Agente instalado e iniciado em segundo plano."
echo "Log: $LOG_FILE"
echo "Configuração protegida: $CONFIG_FILE"
echo "O servidor SSH local precisa estar ativo em 127.0.0.1:8022 para abrir sessões."
