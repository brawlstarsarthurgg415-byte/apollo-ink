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
PAIR_CODE=""
GATEWAY_URL=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --pair-code)
      [ "$#" -ge 2 ] || { echo "Código de pareamento ausente."; exit 2; }
      PAIR_CODE="$2"
      shift 2
      ;;
    --configure-gateway)
      [ "$#" -ge 2 ] || { echo "URL do gateway ausente."; exit 2; }
      GATEWAY_URL="$2"
      shift 2
      ;;
    *)
      echo "Parâmetro desconhecido: $1"
      exit 2
      ;;
  esac
done

if ! command -v pkg >/dev/null 2>&1; then
  echo "Este instalador deve ser executado no Termux."
  exit 1
fi
if [ -n "$GATEWAY_URL" ]; then
  [[ "$GATEWAY_URL" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || { echo "URL HTTPS do gateway inválida."; exit 1; }
  [ -f "$CONFIG_FILE" ] || { echo "Credencial existente não encontrada; não será feito novo pareamento."; exit 1; }
  pkg install -y nodejs-lts openssh curl
  mkdir -p "$APP_DIR" "$CONFIG_DIR"
  chmod 700 "$APP_DIR" "$CONFIG_DIR"
  echo "Atualizando agente e habilitando o gateway TCP público..."
  curl -fsSL --retry 2 "$BASE_URL/agent/src/agent.js" -o "$APP_DIR/agent.js"
  cd "$APP_DIR"
  npm install --no-save --omit=dev ws@8.23.4
  GATEWAY_URL="$GATEWAY_URL" node --input-type=module <<'NODE'
import fs from "node:fs";
const file = process.env.HOME + "/.config/ssh-openbridge/agent.json";
const config = JSON.parse(fs.readFileSync(file, "utf8"));
config.tcpGatewayUrl = process.env.GATEWAY_URL;
fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
fs.chmodSync(file, 0o600);
console.log("Gateway configurado sem novo pareamento.");
NODE
  if [ -f "$PID_FILE" ]; then
    OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
      kill "$OLD_PID" 2>/dev/null || true
      sleep 1
    fi
  fi
  node --check "$APP_DIR/agent.js"
  nohup node "$APP_DIR/agent.js" >> "$LOG_FILE" 2>&1 < /dev/null &
  AGENT_PID="$!"
  printf '%s\n' "$AGENT_PID" > "$PID_FILE"
  chmod 600 "$PID_FILE"
  sleep 2
  kill -0 "$AGENT_PID" 2>/dev/null || { echo "O agente não iniciou:"; tail -n 30 "$LOG_FILE" || true; exit 1; }
  echo "Gateway público configurado. Agente reiniciado (PID $AGENT_PID)."
  echo "Log: $LOG_FILE"
  exit 0
fi

if [[ ! "$PAIR_CODE" =~ ^[a-fA-F0-9]{64}$ ]]; then
  echo "Código de pareamento ausente ou inválido. Gere um novo comando no painel Apollo Ink."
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

echo "Baixando o agente público da Apollo Ink..."
curl -fsSL --retry 2 "$BASE_URL/agent/src/agent.js" -o "$APP_DIR/agent.js"
cd "$APP_DIR"
npm install --no-save --omit=dev ws@8.23.4

echo "Vinculando este Termux à conta que gerou o comando..."
OPENBRIDGE_PAIR_CODE="$PAIR_CODE" OPENBRIDGE_RELAY_URL="$RELAY_URL" node --input-type=module <<'NODE'
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const pairingCode = process.env.OPENBRIDGE_PAIR_CODE;
const relayUrl = process.env.OPENBRIDGE_RELAY_URL;
const deviceName = "Android Termux";

const response = await fetch(new URL("/v1/pair", relayUrl), {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ pairing_code: pairingCode, device_name: deviceName }),
  signal: AbortSignal.timeout(15000)
});
const result = await response.json().catch(() => ({}));
if (!response.ok || !result.device?.id || !/^[a-f0-9]{64}$/.test(result.agent_token || "")) {
  const reason = result.error === "pairing_invalid_or_expired"
    ? "Código expirado ou já utilizado. Gere um novo comando no painel."
    : result.error || `HTTP ${response.status}`;
  throw new Error(`Não foi possível vincular o dispositivo: ${reason}`);
}

const directory = path.join(os.homedir(), ".config", "ssh-openbridge");
const file = path.join(directory, "agent.json");
const config = {
  relayUrl,
  deviceId: result.device.id,
  agentToken: result.agent_token,
  targets: { ssh: { host: "127.0.0.1", port: 8022 } }
};
fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
fs.chmodSync(file, 0o600);
console.log(`Dispositivo vinculado: ${result.device.name}`);
console.log(`ID: ${result.device.id}`);
console.log("Credencial individual salva com permissão 600.");
NODE
unset PAIR_CODE OPENBRIDGE_PAIR_CODE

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

echo "Apollo Ink SSH OpenBridge instalado, vinculado e iniciado."
echo "PID: $AGENT_PID"
echo "Log: $LOG_FILE"
echo "O servidor SSH local precisa estar ativo em 127.0.0.1:8022."
