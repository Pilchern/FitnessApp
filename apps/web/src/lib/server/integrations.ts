import "server-only";

import { randomBytes } from "node:crypto";
import {
  BodyMetricService,
  CardioSessionService,
  IntegrationStatusService,
  OvernightMetricsService,
} from "@fitness-app/application";
import {
  SupabaseBloodPressureRepository,
  SupabaseBodyMetricRepository,
  SupabaseCardioSeriesRepository,
  SupabaseCardioSessionRepository,
  SupabaseDailyActivityMetricRepository,
  SupabaseImportBatchRepository,
  SupabaseIntegrationConnectionRepository,
  SupabaseIntegrationCredentialRepository,
  SupabaseIntegrationStatusRepository,
  SupabaseOvernightSampleRepository,
  SupabaseRawImportEventRepository,
  SupabaseRecoveryCheckinRepository,
  SupabaseSyncJobRunRepository,
} from "@fitness-app/infrastructure";
import { WithingsBodyMetricsAdapter } from "@fitness-app/integrations";
import {
  AppleHealthDailyMetricsSyncOrchestrator,
  AppleHealthSleepSyncOrchestrator,
  AppleHealthWorkoutSyncOrchestrator,
  BodyMetricSyncOrchestrator,
} from "@fitness-app/jobs";
import {
  getServerEnv,
  hasAppleHealthServerEnv,
  hasWithingsServerEnv,
} from "./env";
import {
  createSupabaseAdminClient,
  createSupabaseRequestClient,
} from "./supabase";

export function getWithingsIntegrationConfig() {
  if (!hasWithingsServerEnv()) {
    return null;
  }

  const env = getServerEnv();

  return {
    clientId: env.WITHINGS_CLIENT_ID!,
    clientSecret: env.WITHINGS_CLIENT_SECRET!,
    redirectUri: env.WITHINGS_REDIRECT_URI!,
    encryptionKey: env.INTEGRATION_ENCRYPTION_KEY!,
  };
}

export function createWithingsAdapter() {
  const config = getWithingsIntegrationConfig();

  if (!config) {
    throw new Error(
      "Withings integration is not configured. Add the Withings OAuth env vars first.",
    );
  }

  return new WithingsBodyMetricsAdapter({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
  });
}

export function createAppleHealthSleepOrchestrator() {
  if (!hasAppleHealthServerEnv()) {
    throw new Error(
      "Apple Health integration is not configured. Add INTEGRATION_ENCRYPTION_KEY to your env.",
    );
  }

  const client = createSupabaseAdminClient();

  return new AppleHealthSleepSyncOrchestrator(
    new SupabaseRecoveryCheckinRepository(client),
    new SupabaseIntegrationConnectionRepository(client),
    new SupabaseSyncJobRunRepository(client),
    new SupabaseImportBatchRepository(client),
    new SupabaseRawImportEventRepository(client),
  );
}

/**
 * Stores Health Auto Export's night-time vitals and averages each night over
 * the time asleep. Admin client: the webhook has no user session.
 */
export function createOvernightMetricsService() {
  const client = createSupabaseAdminClient();

  return new OvernightMetricsService(
    new SupabaseOvernightSampleRepository(client),
    new SupabaseRecoveryCheckinRepository(client),
  );
}

/** Home blood pressure from Health Auto Export. Admin client: no user session. */
export function createBloodPressureRepository() {
  return new SupabaseBloodPressureRepository(createSupabaseAdminClient());
}

/** Per-ride sample series from Health Auto Export. Admin client: no user session. */
export function createCardioSeriesRepository() {
  return new SupabaseCardioSeriesRepository(createSupabaseAdminClient());
}

/**
 * Records a Health Auto Export request the endpoint rejected after it knew
 * the user (oversized body, bad JSON, too many items, a sync error), as a
 * failed sync_job_runs row the Connected apps page counts. Unauthenticated
 * rejections are only logged: writing rows for them would let anyone fill
 * the table. Never throws.
 */
export async function recordAppleHealthWebhookRejection(
  userId: string,
  rejection: { status: number; code: string; message: string },
) {
  try {
    const now = new Date().toISOString();
    const { error } = await createSupabaseAdminClient()
      .from("sync_job_runs")
      .insert({
        user_id: userId,
        job_type: "apple_health_webhook_rejected",
        status: "failed",
        trigger_type: "webhook",
        started_at: now,
        finished_at: now,
        error_code: rejection.code,
        error_message: `${rejection.status}: ${rejection.message}`,
        payload: { provider: "apple_health", httpStatus: rejection.status },
      });
    if (error) throw error;
  } catch (error) {
    console.error(
      "Recording a rejected Health Auto Export request failed",
      error,
    );
  }
}

/** Job type of the per-request receipt (names and counts, no values). */
export const APPLE_HEALTH_WEBHOOK_RECEIVED_JOB =
  "apple_health_webhook_received";

/**
 * Records a Health Auto Export request that synced: how it came (direct,
 * through the relay, or as a relayed upload), its size, the metric names,
 * units and point counts it carried, the names the mapper ignored, and what
 * was mapped. No values. The sync health card reads it to tell "sent but
 * not read" (a renamed metric) from "never sent". Never throws.
 */
export async function recordAppleHealthWebhookReceipt(
  userId: string,
  receipt: Record<string, unknown>,
) {
  try {
    const now = new Date().toISOString();
    const { error } = await createSupabaseAdminClient()
      .from("sync_job_runs")
      .insert({
        user_id: userId,
        job_type: APPLE_HEALTH_WEBHOOK_RECEIVED_JOB,
        status: "succeeded",
        trigger_type: "webhook",
        started_at: now,
        finished_at: now,
        payload: { provider: "apple_health", ...receipt },
      });
    if (error) throw error;
  } catch (error) {
    console.error("Recording a Health Auto Export receipt failed", error);
  }
}

/**
 * Reads a Health Auto Export body the relay parked in Storage, then deletes
 * it (read once). The caller has checked the path is in the user's folder.
 */
export async function takeHealthAutoExportUpload(
  bucket: string,
  path: string,
  maxBytes: number,
): Promise<
  | { ok: true; rawBody: string }
  | { ok: false; status: number; error: string; receivedBytes?: number }
> {
  const storage = createSupabaseAdminClient().storage.from(bucket);
  try {
    const { data, error } = await storage.download(path);
    if (error || !data) {
      return { ok: false, status: 400, error: "upload_not_found" };
    }
    if (data.size > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Request body is too large.",
        receivedBytes: data.size,
      };
    }
    return { ok: true, rawBody: await data.text() };
  } finally {
    const { error } = await storage.remove([path]);
    if (error) {
      console.error(
        "Removing a relayed Health Auto Export upload failed",
        error,
      );
    }
  }
}

export function createAppleHealthDailyMetricsOrchestrator() {
  if (!hasAppleHealthServerEnv()) {
    throw new Error(
      "Apple Health integration is not configured. Add INTEGRATION_ENCRYPTION_KEY to your env.",
    );
  }

  const client = createSupabaseAdminClient();

  return new AppleHealthDailyMetricsSyncOrchestrator(
    new SupabaseDailyActivityMetricRepository(client),
    new SupabaseIntegrationConnectionRepository(client),
    new SupabaseSyncJobRunRepository(client),
    new SupabaseImportBatchRepository(client),
    new SupabaseRawImportEventRepository(client),
  );
}

export function createAppleHealthWorkoutOrchestrator() {
  if (!hasAppleHealthServerEnv()) {
    throw new Error(
      "Apple Health integration is not configured. Add INTEGRATION_ENCRYPTION_KEY to your env.",
    );
  }

  const client = createSupabaseAdminClient();

  return new AppleHealthWorkoutSyncOrchestrator(
    new CardioSessionService(new SupabaseCardioSessionRepository(client)),
    new SupabaseIntegrationConnectionRepository(client),
    new SupabaseSyncJobRunRepository(client),
    new SupabaseImportBatchRepository(client),
    new SupabaseRawImportEventRepository(client),
  );
}

/**
 * Builds the per-user secret lookup function `verifyAppleHealthRequest`
 * needs (see verify-request.ts). Resolves the webhook token for the
 * `X-User-Id` on the incoming request by reading
 * `integration_connection_credentials` with the admin client (RLS is
 * bypassed deliberately here — the request is unauthenticated by
 * definition, so there's no user session to scope an RLS-respecting client
 * to; the per-user secret comparison inside verify-request.ts is what
 * enforces ownership instead).
 */
export function createAppleHealthWebhookSecretLookup() {
  const env = getServerEnv();
  const encryptionKey = env.INTEGRATION_ENCRYPTION_KEY;

  return async (userId: string): Promise<string | null> => {
    if (!encryptionKey) {
      return null;
    }

    const client = createSupabaseAdminClient();
    const credentialRepository = new SupabaseIntegrationCredentialRepository(
      client,
    );
    const credential = await credentialRepository.getByUserAndProvider(
      userId,
      "apple_health",
      encryptionKey,
    );

    return credential?.accessToken ?? null;
  };
}

/**
 * Generates (or rotates) the caller's Apple Health webhook token. Creates
 * the `apple_health` integration_connections row on first call if one
 * doesn't exist yet (mirrors the auto-creation the sync orchestrators do on
 * first successful webhook), then upserts an
 * integration_connection_credentials row holding the new token, encrypted
 * with INTEGRATION_ENCRYPTION_KEY. Returns the plaintext token once — the
 * caller (a server action) is expected to display it to the user
 * immediately, since it's not persisted in plaintext anywhere.
 *
 * Regenerating overwrites the previous token (rotation semantics, not
 * append) — any bridge app still configured with the old value will start
 * getting 401s until it's updated with the new one. That's an intentional
 * "generate = current token" model rather than a persistent secrets list,
 * to keep this simple.
 */
export async function generateAppleHealthWebhookToken(
  userId: string,
): Promise<string> {
  const env = getServerEnv();
  if (!env.INTEGRATION_ENCRYPTION_KEY) {
    throw new Error(
      "Apple Health integration is not configured. Add INTEGRATION_ENCRYPTION_KEY to your env.",
    );
  }

  const client = createSupabaseAdminClient();
  const connectionRepository = new SupabaseIntegrationConnectionRepository(
    client,
  );
  const credentialRepository = new SupabaseIntegrationCredentialRepository(
    client,
  );

  let connection = await connectionRepository.getByUserAndProvider(
    userId,
    "apple_health",
  );

  if (!connection) {
    connection = await connectionRepository.saveConnection({
      userId,
      provider: "apple_health",
      accountLabel: "Apple Health",
      providerUserId: null,
      scopes: [],
      capabilities: ["sleep", "daily_metrics", "workouts"],
      metadata: { autoCreated: true },
      status: "active",
    });
  }

  const token = randomBytes(32).toString("base64url");

  await credentialRepository.save(
    {
      connectionId: connection.id,
      userId,
      provider: "apple_health",
      accessToken: token,
      refreshToken: null,
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
      tokenType: "webhook_bearer",
      scopes: [],
    },
    env.INTEGRATION_ENCRYPTION_KEY,
  );

  return token;
}

/**
 * Whether the current user has already generated an Apple Health webhook
 * token — used by the Integrations UI to show "generate" vs. "regenerate"
 * copy without revealing the token value itself.
 */
export async function hasAppleHealthWebhookToken(
  userId: string,
): Promise<boolean> {
  const env = getServerEnv();
  if (!env.INTEGRATION_ENCRYPTION_KEY) {
    return false;
  }

  const client = createSupabaseAdminClient();
  const credentialRepository = new SupabaseIntegrationCredentialRepository(
    client,
  );
  const credential = await credentialRepository.getByUserAndProvider(
    userId,
    "apple_health",
    env.INTEGRATION_ENCRYPTION_KEY,
  );

  return credential != null;
}

export async function createIntegrationStatusService() {
  const client = await createSupabaseRequestClient();
  return new IntegrationStatusService(
    new SupabaseIntegrationStatusRepository(client),
  );
}

export function createWithingsSyncOrchestrator() {
  const config = getWithingsIntegrationConfig();

  if (!config) {
    throw new Error(
      "Withings integration is not configured. Add the Withings OAuth env vars first.",
    );
  }

  const client = createSupabaseAdminClient();
  const bodyMetricService = new BodyMetricService(
    new SupabaseBodyMetricRepository(client),
  );

  return new BodyMetricSyncOrchestrator(
    new WithingsBodyMetricsAdapter({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
    }),
    bodyMetricService,
    new SupabaseIntegrationConnectionRepository(client),
    new SupabaseIntegrationCredentialRepository(client),
    new SupabaseSyncJobRunRepository(client),
    new SupabaseImportBatchRepository(client),
    new SupabaseRawImportEventRepository(client),
    config.encryptionKey,
  );
}
