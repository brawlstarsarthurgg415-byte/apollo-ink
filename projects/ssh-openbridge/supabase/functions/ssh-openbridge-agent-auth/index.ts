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

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

export default {
  fetch: withSupabase({ auth: "none" }, async (req, ctx) => {
    if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
    let body: { device_id?: unknown; agent_token?: unknown };
    try { body = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }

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
