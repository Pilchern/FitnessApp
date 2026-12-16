// Health Auto Export relay. Vercel refuses any function request over 4.5 MB
// before the app runs (FUNCTION_PAYLOAD_TOO_LARGE), and a day of rides with
// per-second power and cadence can be larger. Both HAE automations post here
// instead, with the same Authorization: Bearer <token> and X-User-Id headers.
//
// 1. The app checks the headers (x-hae-relay: check). Nothing is stored for a
//    request that fails, and this function never sees or holds a secret of
//    the app's: the token check stays in the app.
// 2. A body under 4 MB is passed straight through.
// 3. A larger one is parked in the private `hae-uploads` bucket under
//    <userId>/<uuid>.json, and the app is called again with only the headers
//    and that path (x-hae-upload). The app reads it once and deletes it.
//
// The app's response (status and JSON) goes back to the phone unchanged.
// Once the app has accepted the headers, a failure the app could not record
// itself (an upload or forward error, or a platform error page such as a
// function timeout) is written to sync_job_runs as a rejected request, so
// the sync health card counts it.
// Deployed with verify_jwt off: the caller sends the HAE token, not a
// Supabase JWT. Mapping lives in the app's route; keep this file thin.
import { createClient } from "jsr:@supabase/supabase-js@2";

const APP_URL =
  "https://fitness-app-web-six.vercel.app/api/integrations/apple-health/health-auto-export";
const BUCKET = "hae-uploads";
const DIRECT_MAX_BYTES = 4_000_000;
const MAX_BYTES = 45 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function passThrough(response: Response) {
  return new Response(await response.text(), {
    status: response.status,
    headers: {
      "content-type":
        response.headers.get("content-type") ?? "application/json",
    },
  });
}

function adminClient(key: string) {
  return createClient(Deno.env.get("SUPABASE_URL")!, key, {
    auth: { persistSession: false },
  });
}

/** Never throws: recording must not change what the phone gets back. */
async function recordFailure(
  userId: string,
  status: number,
  code: string,
  message: string,
) {
  const key = serviceKey();
  if (!key) return;
  try {
    const now = new Date().toISOString();
    const { error } = await adminClient(key)
      .from("sync_job_runs")
      .insert({
        user_id: userId,
        job_type: "apple_health_webhook_rejected",
        status: "failed",
        trigger_type: "webhook",
        started_at: now,
        finished_at: now,
        error_code: code,
        error_message: `${status}: ${message}`,
        payload: { provider: "apple_health", httpStatus: status, relay: true },
      });
    if (error) console.error("hae-relay: record failed", error.message);
  } catch (err) {
    console.error("hae-relay: record failed", String(err));
  }
}

/**
 * The app's answer, passed through. A 5xx that is not the app's own JSON
 * (Vercel's timeout or crash page) is recorded: the app never got to.
 */
async function forwardResult(
  userId: string,
  bytes: number,
  response: Response,
) {
  const isJson = (response.headers.get("content-type") ?? "").includes(
    "application/json",
  );
  if (response.status >= 500 && !isJson) {
    await recordFailure(
      userId,
      response.status,
      "app_platform_error",
      `app did not answer (${bytes} bytes)`,
    );
  }
  return passThrough(response);
}

function serviceKey(): string | undefined {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
  } catch {
    return undefined;
  }
}

Deno.serve(async (req) => {
  // Read the whole body before answering anything: the edge runtime stalls a
  // response sent while a large request body is still unread.
  const body = new Uint8Array(await req.arrayBuffer());
  if (req.method !== "POST") {
    return json(405, { ok: false, error: "POST only." });
  }
  const authorization = req.headers.get("authorization");
  const userId = req.headers.get("x-user-id");
  if (!authorization || !userId || !UUID.test(userId)) {
    return json(401, {
      ok: false,
      error: "Missing Authorization or X-User-Id.",
    });
  }
  if (body.byteLength > MAX_BYTES) {
    return json(413, {
      ok: false,
      error: "Request body is too large.",
      limit: "body_bytes",
      maxBytes: MAX_BYTES,
      receivedBytes: body.byteLength,
    });
  }
  const forward = { authorization, "x-user-id": userId };

  const check = await fetch(APP_URL, {
    method: "POST",
    headers: { ...forward, "x-hae-relay": "check" },
  });
  if (!check.ok) return passThrough(check);

  const owner = userId.toLowerCase();
  if (body.byteLength <= DIRECT_MAX_BYTES) {
    try {
      return await forwardResult(
        owner,
        body.byteLength,
        await fetch(APP_URL, {
          method: "POST",
          headers: {
            ...forward,
            "content-type": "application/json",
            "x-hae-relay": "direct",
          },
          body,
        }),
      );
    } catch (err) {
      console.error("hae-relay: forward failed", String(err));
      await recordFailure(owner, 502, "relay_forward_failed", String(err));
      return json(502, { ok: false, error: "relay_forward_failed" });
    }
  }

  const key = serviceKey();
  if (!key) return json(500, { ok: false, error: "relay_not_configured" });
  const storage = adminClient(key).storage.from(BUCKET);
  const path = `${owner}/${crypto.randomUUID()}.json`;
  const { error } = await storage.upload(path, body, {
    contentType: "application/json",
  });
  if (error) {
    console.error("hae-relay: upload failed", error.message);
    await recordFailure(owner, 502, "relay_upload_failed", error.message);
    return json(502, { ok: false, error: "relay_upload_failed" });
  }
  try {
    return await forwardResult(
      owner,
      body.byteLength,
      await fetch(APP_URL, {
        method: "POST",
        headers: { ...forward, "x-hae-upload": path },
      }),
    );
  } catch (err) {
    // The app never ran, so it never removed the upload.
    await storage.remove([path]);
    console.error("hae-relay: forward failed", String(err));
    await recordFailure(owner, 502, "relay_forward_failed", String(err));
    return json(502, { ok: false, error: "relay_forward_failed" });
  }
});
