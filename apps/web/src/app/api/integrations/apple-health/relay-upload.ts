/**
 * Health Auto Export relay (supabase/functions/hae-relay). Vercel refuses
 * any function request over 4.5 MB before our code runs, and a day of ride
 * workouts with per-second power and cadence can be larger. The relay takes
 * the phone's request, has this route check the Bearer headers, parks a large
 * body in a private Storage bucket and then calls this route again with only
 * the headers and the stored object's path. Nothing here reads a secret.
 */

/** Private bucket the relay writes to; only the service role can read it. */
export const HAE_UPLOAD_BUCKET = "hae-uploads";

/** Relay's header-only auth check: answer 200 once the Bearer token passes. */
export const HAE_RELAY_CHECK_HEADER = "x-hae-relay";

/** Path of the stored body, `<userId>/<uuid>.json`. */
export const HAE_RELAY_UPLOAD_HEADER = "x-hae-upload";

/** Largest stored body the route will read (the bucket caps uploads at 50 MB). */
export const HAE_MAX_UPLOAD_BYTES = 45 * 1024 * 1024;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const UPLOAD_PATH = new RegExp(`^(${UUID})/${UUID}\\.json$`, "i");

/**
 * True when `path` is an upload in the authenticated user's own folder, so a
 * valid token for one user can never make the route read another user's
 * upload (or anything else in Storage).
 */
export function isOwnUploadPath(userId: string, path: string): boolean {
  const match = UPLOAD_PATH.exec(path);
  return match != null && match[1]!.toLowerCase() === userId.toLowerCase();
}
