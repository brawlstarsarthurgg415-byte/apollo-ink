const cfg = window.OPENBRIDGE_CONFIG || {};
const authPanel = document.querySelector("#auth-panel");
const appPanel = document.querySelector("#app-panel");
const statusEl = document.querySelector("#status");
const authMessage = document.querySelector("#auth-message");
const appMessage = document.querySelector("#app-message");
const sessionKey = "ssh-openbridge-session";
const installScriptUrl = "https://raw.githubusercontent.com/brawlstarsarthurgg415-byte/apollo-ink/feature/ssh-openbridge/projects/ssh-openbridge/scripts/termux-install.sh";
let session = null;
let pairingCommand = "";

function setMessage(element, text) { element.textContent = text || ""; }
function getSession() {
  try { return JSON.parse(sessionStorage.getItem(sessionKey) || "null"); } catch { return null; }
}
function saveSession(value) {
  session = value;
  sessionStorage.setItem(sessionKey, JSON.stringify(value));
}
function clearSession() {
  session = null;
  sessionStorage.removeItem(sessionKey);
}
async function supabaseAuth(path, body) {
  const response = await fetch(`${cfg.supabaseUrl}/auth/v1/${path}`, {
    method: "POST",
    headers: { apikey: cfg.supabasePublishableKey, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || "Falha na autenticação");
  return data;
}
async function api(path, options = {}) {
  const response = await fetch(`${cfg.relayUrl}${path}`, {
    ...options,
    headers: {
      ...(options.headers || {}),
      authorization: `Bearer ${session.access_token}`,
      "content-type": "application/json"
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Falha na API do relay");
  return data;
}
function showApp() {
  authPanel.classList.add("hidden");
  appPanel.classList.remove("hidden");
  statusEl.textContent = "Conta conectada";
}
function showAuth() {
  authPanel.classList.remove("hidden");
  appPanel.classList.add("hidden");
  statusEl.textContent = "Desconectado";
}
function renderDevices(devices) {
  const root = document.querySelector("#devices");
  root.replaceChildren();
  if (!devices.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Nenhum dispositivo vinculado ainda.";
    root.append(empty);
    return;
  }
  for (const device of devices) {
    const card = document.createElement("article");
    card.className = "device";
    const info = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = device.name;
    const detail = document.createElement("small");
    detail.textContent = `${device.online ? "Online" : "Offline"} · ID ${device.id} · ${device.last_seen_at ? "Visto " + new Date(device.last_seen_at).toLocaleString() : "Ainda não conectado"}`;
    info.append(title, detail);
    const actions = document.createElement("div");
    actions.className = "device-actions";
    const revoke = document.createElement("button");
    revoke.className = "danger";
    revoke.textContent = "Revogar";
    revoke.addEventListener("click", async () => {
      if (!confirm(`Revogar o dispositivo "${device.name}"?`)) return;
      try {
        await api(`/v1/devices/${device.id}`, { method: "DELETE" });
        await loadDevices();
        setMessage(appMessage, "Dispositivo revogado.");
      } catch (error) { setMessage(appMessage, error.message); }
    });
    actions.append(revoke);
    card.append(info, actions);
    root.append(card);
  }
}
async function loadDevices() {
  const devices = await api("/v1/devices");
  renderDevices(devices);
}
async function loginOrSignup(kind) {
  const email = document.querySelector("#email").value.trim();
  const password = document.querySelector("#password").value;
  const route = kind === "signup"
    ? `signup?redirect_to=${encodeURIComponent(window.location.origin)}`
    : "token?grant_type=password";
  const data = await supabaseAuth(route, { email, password });
  if (!data.access_token) {
    setMessage(authMessage, "Conta criada. Confira o e-mail para confirmar e depois entre.");
    return;
  }
  saveSession({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + Number(data.expires_in || 3600) * 1000
  });
  showApp();
  await loadDevices();
}
document.querySelector("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try { await loginOrSignup("login"); } catch (error) { setMessage(authMessage, error.message); }
});
document.querySelector("#signup").addEventListener("click", async () => {
  try { await loginOrSignup("signup"); } catch (error) { setMessage(authMessage, error.message); }
});
document.querySelector("#logout").addEventListener("click", () => {
  clearSession();
  showAuth();
});
document.querySelector("#device-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const name = document.querySelector("#device-name").value.trim();
    const result = await api("/v1/pairings", {
      method: "POST",
      body: JSON.stringify({ name })
    });
    pairingCommand = `curl -fsSL ${installScriptUrl} | bash -s -- --pair-code '${result.pairing_code}'`;
    document.querySelector("#pair-command").textContent = pairingCommand;
    const expiration = new Date(result.expires_at);
    document.querySelector("#pair-expiry").textContent =
      `Código de uso único. Expira em ${expiration.toLocaleTimeString()} (horário local).`;
    document.querySelector("#pairing-panel").classList.remove("hidden");
    document.querySelector("#device-name").value = "";
    setMessage(appMessage, "Comando criado. Execute-o no Termux do dispositivo que será vinculado.");
  } catch (error) {
    const message = error.message === "device_limit_reached"
      ? "Limite de dispositivos atingido. Revogue um dispositivo antes de criar outro."
      : error.message;
    setMessage(appMessage, message);
  } finally {
    button.disabled = false;
  }
});
document.querySelector("#copy-command").addEventListener("click", async () => {
  if (!pairingCommand) return;
  try {
    await navigator.clipboard.writeText(pairingCommand);
    setMessage(appMessage, "Comando de pareamento copiado. Ele só pode ser usado uma vez e expira em cinco minutos.");
  } catch {
    setMessage(appMessage, "Não foi possível copiar automaticamente. Selecione o comando exibido.");
  }
});
document.querySelector("#refresh-devices").addEventListener("click", async () => {
  try {
    await loadDevices();
    setMessage(appMessage, "Lista atualizada.");
  } catch (error) { setMessage(appMessage, error.message); }
});
(async () => {
  if (!cfg.supabaseUrl || !cfg.supabasePublishableKey || !cfg.relayUrl) {
    setMessage(authMessage, "Painel sem configuração. Defina as variáveis de build da Vercel.");
    return;
  }
  session = getSession();
  if (session?.access_token && session.expires_at > Date.now()) {
    showApp();
    try { await loadDevices(); } catch (error) {
      clearSession();
      showAuth();
      setMessage(authMessage, error.message);
    }
  } else {
    clearSession();
    showAuth();
  }
})();
