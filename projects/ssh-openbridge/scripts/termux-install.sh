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
DEVICE_ID="c962d62c-0610-47a8-8180-d92c0ca3ac78"

if ! command -v pkg >/dev/null 2>&1; then
  echo "Este instalador deve ser executado no Termux."
  exit 1
fi

if [ -f "$PID_FILE" ]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    echo "SSH OpenBridge agent já está em execução (PID $OLD_PID)."
    echo "Log: $LOG_FILE"
    exit 0
  fi
fi

pkg install -y nodejs-lts openssh curl
command -v node >/dev/null 2>&1 || { echo "Node.js não foi instalado."; exit 1; }
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
[ "$NODE_MAJOR" -ge 20 ] || { echo "É necessário Node.js 20 ou superior."; exit 1; }

mkdir -p "$APP_DIR" "$CONFIG_DIR"
chmod 700 "$APP_DIR" "$CONFIG_DIR"

echo "Baixando o agente oficial da Apollo Ink..."
curl -fsSL --retry 2 "$BASE_URL/agent/src/agent.js" -o "$APP_DIR/agent.js"
cd "$APP_DIR"
npm install --no-save --omit=dev ws@8.23.4

printf 'Dispositivo: %s\nRelay: %s\n' "$DEVICE_ID" "$RELAY_URL"
read -r -s -p "Cole o token do agente (não aparecerá na tela): " AGENT_TOKEN
printf '\n'
AGENT_TOKEN="$(printf '%s' "$AGENT_TOKEN" | tr -d '\r\n[:space:]' | tr 'A-F' 'a-f')"
if [[ ! "$DEVICE_ID" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; then
  echo "ID de dispositivo inválido no instalador."
  exit 1
fi
if [[ ! "$AGENT_TOKEN" =~ ^[0-9a-f]{64}$ ]]; then
  unset AGENT_TOKEN
  echo "Token inválido: precisa ter 64 caracteres hexadecimais."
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
  targets: { ssh: { host: "127.0.0.1", port: 8022 } }
};
fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
fs.chmodSync(file, 0o600);
NODE
unset AGENT_TOKEN OPENBRIDGE_AGENT_TOKEN

node --check "$APP_DIR/agent.js"
nohup node "$APP_DIR/agent.js" >> "$LOG_FILE" 2>&1 < /dev/null &
AGENT_PID="$!"
printf '%s\n' "$AGENT_PID" > "$PID_FILE"
chmod 600 "$PID_FILE"
sleep 2
if ! kill -0 "$AGENT_PID" 2>/dev/null; then
  echo "O agente não iniciou. Últimas linhas do log:"
  tail -n 30 "$LOG_FILE" || true
  rm -f "$PID_FILE"
  exit 1
fi

echo "Agente SSH OpenBridge iniciado em segundo plano."
echo "PID: $AGENT_PID"
echo "Log: $LOG_FILE"
echo "Configuração protegida: $CONFIG_FILE"
echo "Próximo requisito: servidor SSH do Termux ativo em 127.0.0.1:8022."
