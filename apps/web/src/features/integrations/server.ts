import "server-only";

import { headers } from "next/headers";
import { requireCurrentUser } from "@/lib/server/auth";
import {
  APPLE_HEALTH_WEBHOOK_RECEIVED_JOB,
  createIntegrationStatusService,
  getWithingsIntegrationConfig,
  hasAppleHealthWebhookToken,
} from "@/lib/server/integrations";
import { hasAppleHealthServerEnv } from "@/lib/server/env";
import {
  createCoreServices,
  getCachedUserProfile,
} from "@/lib/server/services";
import { loadPlannedRideKinds } from "@fitness-app/application";
import { createSupabaseAdminClient } from "@/lib/server/supabase";
import {
  buildAppleHealthStreamStatus,
  buildFlashMessage,
  formatIntegrationDateTime,
  isFailureUnresolved,
  type AppleHealthStream,
} from "./helpers";
import {
  buildSyncHealth,
  localDateOf,
  summarizeReceipts,
  type ReceiptRow,
  type SyncHealthFacts,
  type SyncHealthStream,
} from "./sync-health";
import type { IntegrationsPageData } from "./types";

async function getAppUrl(): Promise<string> {
  const headersList = await headers();
  const host = headersList.get("host") ?? "localhost:3000";
  const proto =
    host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return `${proto}://${host}`;
}

const APPLE_HEALTH_JOBS: Record<AppleHealthStream, string> = {
  daily: "apple_health_daily_metrics_sync",
  sleep: "apple_health_sleep_sync",
  workouts: "apple_health_workout_sync",
};

const APPLE_HEALTH_STREAM_LABELS: Record<AppleHealthStream, string> = {
  daily: "Steps and activity",
  sleep: "Sleep",
  workouts: "Rides",
};

/** When each Apple Health stream last synced, so phone setup can be checked here. */
async function getAppleHealthLastReceived(userId: string) {
  const client = createSupabaseAdminClient();
  const entries = await Promise.all(
    Object.entries(APPLE_HEALTH_JOBS).map(async ([key, jobType]) => {
      const { data } = await client
        .from("sync_job_runs")
        .select("finished_at")
        .eq("user_id", userId)
        .eq("job_type", jobType)
        .eq("status", "succeeded")
        .order("finished_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return [key, (data?.finished_at as string | null) ?? null] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<
    AppleHealthStream,
    string | null
  >;
}

/** Latest failed Apple Health run, whatever the stream. */
async function getAppleHealthLatestFailure(userId: string) {
  const client = createSupabaseAdminClient();
  const { data } = await client
    .from("sync_job_runs")
    .select("job_type, error_message, finished_at, created_at")
    .eq("user_id", userId)
    .in("job_type", Object.values(APPLE_HEALTH_JOBS))
    .in("status", ["failed", "dead_letter"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const stream = (Object.keys(APPLE_HEALTH_JOBS) as AppleHealthStream[]).find(
    (key) => APPLE_HEALTH_JOBS[key] === data.job_type,
  );
  if (!stream) return null;
  return {
    stream,
    at: (data.finished_at as string | null) ?? (data.created_at as string),
    message: (data.error_message as string | null) ?? null,
  };
}

const RAW_EVENT_STREAMS = {
  workouts: { eventType: "workout", jobType: "apple_health_workout_sync" },
  daily: {
    eventType: "daily_metrics",
    jobType: "apple_health_daily_metrics_sync",
  },
  sleep: { eventType: "sleep_night", jobType: "apple_health_sleep_sync" },
} as const;

/** Rejected Health Auto Export requests (401/413/400 after auth), by the route. */
export const WEBHOOK_REJECTED_JOB = "apple_health_webhook_rejected";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

async function latest(
  query: PromiseLike<{ data: Record<string, unknown>[] | null }>,
  column: string,
): Promise<string | null> {
  const { data } = await query;
  return (data?.[0]?.[column] as string | null | undefined) ?? null;
}

async function rawEventFacts(
  client: AdminClient,
  userId: string,
  since: string,
  stream: (typeof RAW_EVENT_STREAMS)[keyof typeof RAW_EVENT_STREAMS],
): Promise<SyncHealthFacts> {
  const base = () =>
    client
      .from("raw_import_events")
      .select("created_at")
      .eq("user_id", userId)
      .eq("provider", "apple_health")
      .eq("provider_event_type", stream.eventType);
  const [lastReceivedAt, lastMappedAt, failedEvents, failedRuns] =
    await Promise.all([
      latest(
        base().order("created_at", { ascending: false }).limit(1),
        "created_at",
      ),
      latest(
        base()
          .eq("mapping_status", "mapped")
          .order("created_at", { ascending: false })
          .limit(1),
        "created_at",
      ),
      client
        .from("raw_import_events")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("provider", "apple_health")
        .eq("provider_event_type", stream.eventType)
        .eq("mapping_status", "failed")
        .gte("created_at", since),
      client
        .from("sync_job_runs")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("job_type", stream.jobType)
        .in("status", ["failed", "dead_letter"])
        .gte("created_at", since),
    ]);
  return {
    lastReceivedAt,
    lastMappedAt,
    failures7d: (failedEvents.count ?? 0) + (failedRuns.count ?? 0),
  };
}

/** Per-stream Apple Health sync health for the Connected apps page. */
async function getAppleHealthSyncHealth(userId: string, timeZone: string) {
  const client = createSupabaseAdminClient();
  const now = new Date();
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const stored = (at: string | null): SyncHealthFacts => ({
    lastReceivedAt: at,
    lastMappedAt: at,
    failures7d: 0,
  });
  const today = localDateOf(now.toISOString(), timeZone);
  const weekAgo = localDateOf(since, timeZone);
  const [
    workouts,
    daily,
    sleep,
    receipts,
    powerReceived,
    powerMapped,
    overnight,
    walking,
    bloodPressure,
    rejected,
    plannedRides,
  ] = await Promise.all([
    rawEventFacts(client, userId, since, RAW_EVENT_STREAMS.workouts),
    rawEventFacts(client, userId, since, RAW_EVENT_STREAMS.daily),
    rawEventFacts(client, userId, since, RAW_EVENT_STREAMS.sleep),
    client
      .from("sync_job_runs")
      .select("created_at, payload")
      .eq("user_id", userId)
      .eq("job_type", APPLE_HEALTH_WEBHOOK_RECEIVED_JOB)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(500),
    latest(
      client
        .from("raw_import_events")
        .select("created_at")
        .eq("user_id", userId)
        .eq("provider", "apple_health")
        .eq("provider_event_type", "workout")
        .not("payload->avg_power_watts", "is", null)
        .order("created_at", { ascending: false })
        .limit(1),
      "created_at",
    ),
    latest(
      client
        .from("cardio_sessions")
        .select("updated_at")
        .eq("user_id", userId)
        .eq("source_provider", "apple_health")
        .is("deleted_at", null)
        .not("avg_output", "is", null)
        .order("updated_at", { ascending: false })
        .limit(1),
      "updated_at",
    ),
    latest(
      client
        .from("overnight_samples")
        .select("updated_at")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(1),
      "updated_at",
    ),
    latest(
      client
        .from("knee_tests")
        .select("updated_at")
        .eq("user_id", userId)
        .eq("source", "apple_health")
        .in("test_type", ["walking_asymmetry_daily", "walking_speed_daily"])
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(1),
      "updated_at",
    ),
    latest(
      client
        .from("blood_pressure_readings")
        .select("created_at")
        .eq("user_id", userId)
        .eq("source", "apple_health")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(1),
      "created_at",
    ),
    client
      .from("sync_job_runs")
      .select("created_at, error_code, error_message", { count: "exact" })
      .eq("user_id", userId)
      .eq("job_type", WEBHOOK_REJECTED_JOB)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(1),
    createCoreServices()
      .then(({ programService }) =>
        loadPlannedRideKinds(programService, {
          userId,
          startDate: weekAgo,
          endDate: today,
        }),
      )
      .catch((error) => {
        console.error("Sync health: program read failed", error);
        return { rides: [] as string[] };
      }),
  ]);
  const facts: Record<SyncHealthStream, SyncHealthFacts> = {
    workouts,
    rides_with_power: {
      lastReceivedAt: powerReceived,
      lastMappedAt: powerMapped,
      failures7d: 0,
    },
    daily,
    sleep,
    overnight: stored(overnight),
    walking: stored(walking),
    blood_pressure: stored(bloodPressure),
  };
  const lastRejected = rejected.data?.[0];
  const receipt = summarizeReceipts(
    (receipts.data ?? []).map(
      (r): ReceiptRow => ({
        createdAt: r.created_at as string,
        payload: r.payload as ReceiptRow["payload"],
      }),
    ),
  );
  return {
    rows: buildSyncHealth(facts, {
      now,
      timeZone,
      plannedRideDates: plannedRides.rides,
    }).map((row) => ({
      ...row,
      lastReceivedLabel: formatIntegrationDateTime(
        row.lastReceivedAt,
        timeZone,
      ),
      lastMappedLabel: formatIntegrationDateTime(row.lastMappedAt, timeZone),
    })),
    lastRequest: receipt
      ? {
          ...receipt,
          lastAtLabel: formatIntegrationDateTime(receipt.lastAt, timeZone),
        }
      : null,
    rejected7d: rejected.count ?? 0,
    lastRejected: lastRejected
      ? {
          at: formatIntegrationDateTime(
            lastRejected.created_at as string,
            timeZone,
          ),
          reason:
            (lastRejected.error_message as string | null) ??
            (lastRejected.error_code as string | null) ??
            null,
        }
      : null,
  };
}

export async function getIntegrationsPageData(input?: {
  status?: string;
  error?: string;
}): Promise<IntegrationsPageData> {
  const user = await requireCurrentUser();
  const service = await createIntegrationStatusService();
  const [
    snapshot,
    appUrl,
    appleHealthHasWebhookToken,
    appleHealthLastReceived,
    appleHealthFailure,
    profile,
  ] = await Promise.all([
    service.getSnapshot({ userId: user.id, limit: 8 }),
    getAppUrl(),
    hasAppleHealthWebhookToken(user.id),
    getAppleHealthLastReceived(user.id),
    getAppleHealthLatestFailure(user.id),
    getCachedUserProfile(user.id),
  ]);
  const timeZone = profile?.timezone || "UTC";
  const appleHealthSyncHealth = await getAppleHealthSyncHealth(
    user.id,
    timeZone,
  ).catch((error) => {
    console.error("Sync health read failed", error);
    return null;
  });

  return {
    withingsConfigured: Boolean(getWithingsIntegrationConfig()),
    withingsConnection:
      snapshot.connections.find((c) => c.provider === "withings") ?? null,
    appleHealthConfigured: hasAppleHealthServerEnv(),
    appleHealthConnection:
      snapshot.connections.find((c) => c.provider === "apple_health") ?? null,
    appleHealthHasWebhookToken,
    appleHealthStreams: buildAppleHealthStreamStatus(
      appleHealthLastReceived,
      new Date(),
      timeZone,
    ),
    appleHealthFailure:
      appleHealthFailure &&
      isFailureUnresolved(
        appleHealthFailure.at,
        appleHealthLastReceived[appleHealthFailure.stream],
      )
        ? {
            label: APPLE_HEALTH_STREAM_LABELS[appleHealthFailure.stream],
            at: formatIntegrationDateTime(appleHealthFailure.at, timeZone),
            message: appleHealthFailure.message,
          }
        : null,
    appleHealthSyncHealth,
    timeZone,
    userId: user.id,
    appUrl,
    snapshot,
    flashMessage: buildFlashMessage(input?.status, input?.error),
  };
}
