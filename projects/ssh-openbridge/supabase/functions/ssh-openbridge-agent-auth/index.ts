import { withSupabase } from "npm:@supabase/server@1";

const TABLE = "ssh_openbridge_devices";

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return hex(new Uint8Array(digest));
}

export default {
  fetch: withSupabase({ auth: "none" }, async (req, ctx) => {
    if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
    let body: { action?: unknown; pairing_code?: unknown; device_name?: unknown; device_id?: unknown; agent_token?: unknown };
    try { body = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }

    if (body.action === "pair") {
      const pairingCode = typeof body.pairing_code === "string" ? body.pairing_code.toLowerCase() : "";
      const deviceName = typeof body.device_name === "string" ? body.device_name.trim().slice(0, 60) : "Termux device";
      if (!/^[a-f0-9]{64}$/.test(pairingCode) || !deviceName) {
        return reply({ error: "invalid_pairing_code" }, 400);
      }

      const agentToken = hex(crypto.getRandomValues(new Uint8Array(32)));
      const [pairingHash, agentTokenHash] = await Promise.all([
        sha256(pairingCode),
        sha256(agentToken)
      ]);
      const { data, error } = await ctx.supabaseAdmin.rpc("redeem_ssh_openbridge_pairing", {
        p_pairing_hash: pairingHash,
        p_agent_token_hash: agentTokenHash
      });
      if (error) {
        console.error("pairing redemption failed:", error.message);
        return reply({ error: "pairing_unavailable" }, 503);
      }
      if (!data) return reply({ error: "pairing_invalid_or_expired" }, 401);
      return reply({
        device: data,
        agent_token: agentToken,
        relay_url: "https://apollo-ink-ssh-openbridge-relay.onrender.com",
        targets: { ssh: { host: "127.0.0.1", port: 8022 } }
      }, 201);
    }

    const deviceId = typeof body.device_id === "string" ? body.device_id : "";
    const agentToken = typeof body.agent_token === "string" ? body.agent_token : "";
    if (!/^[0-9a-f-]{36}$/i.test(deviceId) || !/^[a-f0-9]{64}$/.test(agentToken)) {
      return reply({ error: "invalid_device_credentials" }, 401);
    }

    const hash = await sha256(agentToken);
    const admin = ctx.supabaseAdmin;
    const { data, error } = await admin.from(TABLE)
      .select("id,allowed_targets")
      .eq("id", deviceId).eq("agent_token_hash", hash)
      .is("revoked_at", null).maybeSingle();

    if (error) return reply({ error: "authorization_unavailable" }, 503);
    if (!data) return reply({ error: "invalid_device_credentials" }, 401);

    await admin.from(TABLE).update({ last_seen_at: new Date().toISOString() })
      .eq("id", deviceId).is("revoked_at", null);

    return reply({ valid: true, allowed_targets: data.allowed_targets ?? [] });
  })
};
