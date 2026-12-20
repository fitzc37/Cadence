import { createClient } from "jsr:@supabase/supabase-js@2";

declare const Deno: {
  serve: (handler: (req: Request) => Response | Promise<Response>) => void;
  env: {
    get: (name: string) => string | undefined;
  };
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    // Enforce the limit on the actual body, not only Content-Length (which may
    // be absent for streamed/chunked requests).
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 256 * 1024) {
      return jsonResponse({ error: "Payload is too large" }, 413);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Authentication required" }, 401);
    }

    const payload = JSON.parse(rawBody);
    const events = Array.isArray(payload?.events) ? payload.events : [];
    if (!events.length) return jsonResponse({ error: "No events supplied" }, 400);
    if (events.length > 100) return jsonResponse({ error: "A maximum of 100 events may be sent at once" }, 413);

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Missing Supabase function environment configuration" }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const token = authHeader.slice("Bearer ".length).trim();
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return jsonResponse({ error: "Invalid or expired session" }, 401);

    const sessions = Math.max(0, Math.min(1000000, Number(payload?.sessions) || 0));
    const focusMinutes = Math.max(0, Math.min(10000000, Number(payload?.focusMinutes) || 0));
    const clientUserId = String(payload?.userId || authData.user.id).slice(0, 120);

    const rows = events.map((event: Record<string, unknown>) => {
      const meta = typeof event?.meta === "object" && event.meta !== null ? event.meta : {};
      return {
        client_user_id: clientUserId,
        user_id: authData.user.id,
        event_name: String(event?.name || "event").slice(0, 100),
        meta,
        sessions,
        focus_minutes: focusMinutes,
      };
    });

    const { error } = await admin.from("activity_events").insert(rows);
    if (error) return jsonResponse({ error: "Could not store activity events" }, 400);

    return jsonResponse({ ok: true, inserted: rows.length });
  } catch {
    return jsonResponse({ error: "Invalid request" }, 400);
  }
});
