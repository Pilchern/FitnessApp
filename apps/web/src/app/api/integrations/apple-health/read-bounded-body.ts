import type { NextRequest } from "next/server";

/**
 * Largest webhook body accepted, in bytes.
 *
 * Bridge apps post a batch of the last day's records; a few hundred KB is
 * already far past any legitimate payload. The cap exists because reading the
 * body is unavoidably the *first* thing these routes do — HMAC mode has to
 * verify a signature over the raw bytes, so authentication cannot come first —
 * which means an unauthenticated caller controls the allocation.
 */
export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

/**
 * Health Auto Export's cap. Its metrics export at Default grouping carries
 * raw samples, and one batched request on 2026-12-15 was 3.99 MB, so the cap
 * sits just under Vercel's 4.5 MB request limit (a larger body is refused by
 * the platform before this code runs, and is not logged). It is only read
 * after the bearer token has been checked from the headers, so the larger
 * allocation serves authenticated callers only.
 */
export const HAE_MAX_BODY_BYTES = 4.25 * 1024 * 1024;

/**
 * Largest number of records accepted in one webhook post.
 *
 * Each item costs a raw-import-event INSERT plus, in the mapping loop, a
 * find-by-date and an insert or update — all sequential. A payload of tens of
 * thousands of tiny items would run past the platform's function timeout
 * mid-loop, which kills the process before any catch block runs and strands
 * the sync_job_runs row at `running` and the import batch at `processing`
 * forever: the retry sweep only selects `failed`, so nothing ever reclaims
 * them.
 */
export const MAX_WEBHOOK_ITEMS = 500;

export type BoundedBodyResult =
  | { ok: true; rawBody: string }
  | {
      ok: false;
      status: number;
      error: string;
      /** Which limit tripped, so a 413 says what to shrink. */
      limit: "body_bytes";
      maxBytes: number;
      receivedBytes: number;
    };

function tooLarge(maxBytes: number, receivedBytes: number): BoundedBodyResult {
  return {
    ok: false,
    status: 413,
    error: "Request body is too large.",
    limit: "body_bytes",
    maxBytes,
    receivedBytes,
  };
}

export async function readBoundedWebhookBody(
  request: NextRequest,
  maxBytes: number = MAX_WEBHOOK_BODY_BYTES,
): Promise<BoundedBodyResult> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength) {
    const parsed = Number(declaredLength);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      return tooLarge(maxBytes, parsed);
    }
  }

  const rawBody = await request.text();

  // Content-Length is client-supplied and may be absent (chunked transfer), so
  // the actual byte length is checked too.
  const bytes = Buffer.byteLength(rawBody, "utf8");
  if (bytes > maxBytes) return tooLarge(maxBytes, bytes);

  return { ok: true, rawBody };
}
