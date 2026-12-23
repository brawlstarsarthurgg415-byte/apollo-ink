import { withSupabase } from "npm:@supabase/server@1";

const TABLE = "ssh_openbridge_devices";
const MAX_DEVICES_PER_USER = 10;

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

function routePath(req: Request) {
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  const functionIndex = segments.indexOf("ssh-openbridge-control");
  if (functionIndex >= 0) {
    return "/" + segments.slice(functionIndex + 1).join("/") || "/";
  }
  // Some runtimes expose only the path relative to the function entrypoint.
  if (segments[0] === "devices" || segments[0] === "authorize-tunnel") {
    return "/" + segments.join("/");
  }
  return "/";
}

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    const userId = ctx.userClaims?.id ?? ctx.userClaims?.sub;
    if (!userId) return reply({ error: "unauthorized" }, 401);
    const route = routePath(req);
    const admin = ctx.supabaseAdmin;

    if (req.method === "GET" && route === "/devices") {
      const { data, error } = await admin.from(TABLE)
        .select("id,name,created_at,last_seen_at,allowed_targets")
        .eq("owner_id", userId).is("revoked_at", null)
        .order("created_at", { ascending: false });
      if (error) return reply({ error: "device_list_failed" }, 503);
      return reply(data ?? []);
    }

    if (req.method === "POST" && route === "/devices") {
      let body: { name?: unknown };
      try { body = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : "";
      if (!name) return reply({ error: "name_required" }, 400);

      const { count, error: countError } = await admin.from(TABLE)
        .select("id", { count: "exact", head: true })
        .eq("owner_id", userId).is("revoked_at", null);
      if (countError) return reply({ error: "device_limit_check_failed" }, 503);
      if ((count ?? 0) >= MAX_DEVICES_PER_USER) return reply({ error: "device_limit_reached" }, 429);

      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const agentToken = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(agentToken));
      const hash = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
      const { data, error } = await admin.from(TABLE).insert({
        owner_id: userId,
        name,
        agent_token_hash: hash,
        allowed_targets: ["ssh"]
      }).select("id,name,created_at,allowed_targets").single();
      if (error || !data) return reply({ error: "device_creation_failed" }, 503);
      return reply({ device: { ...data, online: false }, agent_token: agentToken }, 201);
    }

    if (req.method === "POST" && route === "/authorize-tunnel") {
      let body: { device_id?: unknown; target?: unknown };
      try { body = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const deviceId = typeof body.device_id === "string" ? body.device_id : "";
      const target = typeof body.target === "string" ? body.target : "";
      if (!/^[0-9a-f-]{36}$/i.test(deviceId) || !/^[a-z0-9_-]{1,32}$/.test(target)) {
        return reply({ error: "invalid_request" }, 400);
      }
      const { data, error } = await admin.from(TABLE)
        .select("id,allowed_targets")
        .eq("id", deviceId).eq("owner_id", userId).is("revoked_at", null).maybeSingle();
      if (error) return reply({ error: "authorization_check_failed" }, 503);
      if (!data || !Array.isArray(data.allowed_targets) || !data.allowed_targets.includes(target)) {
        return reply({ error: "device_or_target_not_allowed" }, 403);
      }
      return reply({ authorized: true });
    }

    const match = /^\/devices\/([0-9a-f-]{36})$/i.exec(route);
    if (req.method === "DELETE" && match) {
      const { data, error } = await admin.from(TABLE).update({
        revoked_at: new Date().toISOString(),
        agent_token_hash: null
      }).eq("id", match[1]).eq("owner_id", userId).is("revoked_at", null)
        .select("id").maybeSingle();
      if (error) return reply({ error: "device_revocation_failed" }, 503);
      if (!data) return reply({ error: "device_not_found" }, 404);
      return reply({ revoked: true });
    }

    return reply({ error: "not_found" }, 404);
  })
};
