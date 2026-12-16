import { NextRequest, NextResponse } from "next/server";
import {
  createAppleHealthDailyMetricsOrchestrator,
  createAppleHealthSleepOrchestrator,
  createAppleHealthWebhookSecretLookup,
  createAppleHealthWorkoutOrchestrator,
  createBloodPressureRepository,
  createCardioSeriesRepository,
  createOvernightMetricsService,
  recordAppleHealthWebhookReceipt,
  recordAppleHealthWebhookRejection,
  takeHealthAutoExportUpload,
} from "@/lib/server/integrations";
import { hasAppleHealthServerEnv } from "@/lib/server/env";
import {
  completeDaylightHabits,
  completeStepHabits,
} from "@/lib/server/step-habits";
import {
  createCoreServices,
  getCachedUserProfile,
} from "@/lib/server/services";
import {
  ageOn,
  HARD_HR_FRACTION,
  loadPlannedRideKinds,
  ZONE2_CREDIT_BY,
  maxHeartRateFor,
  MEASURED_MAX_HEART_RATE,
  programSettingsFromRows,
  zone2HeartRateRange,
  zone2CreditWatts,
} from "@fitness-app/application";
import { syncWatchStrength } from "@/lib/server/watch-strength";
import {
  HAE_MAX_BODY_BYTES,
  MAX_WEBHOOK_ITEMS,
  readBoundedWebhookBody,
} from "../read-bounded-body";
import {
  verifyAppleHealthRequest,
  verifyBearerHeaders,
} from "../verify-request";
import {
  HAE_MAX_UPLOAD_BYTES,
  HAE_RELAY_CHECK_HEADER,
  HAE_RELAY_UPLOAD_HEADER,
  HAE_UPLOAD_BUCKET,
  isOwnUploadPath,
} from "../relay-upload";
import {
  mapHealthAutoExport,
  RIDE_PATTERN,
  summarizeHealthAutoExport,
  type HealthAutoExportBody,
  type MappedHealthAutoExport,
  type WalkingDay,
  walkingDaysFromTests,
  walkingWindows,
} from "../health-auto-export";

const DAILY_TYPES = ["walking_asymmetry_daily", "walking_speed_daily"] as const;

/** Health Auto Export's request timeout is 60 s; match it. */
export const maxDuration = 60;

const LOG_PREFIX = "[apple-health/health-auto-export]";

/**
 * A rejected request: logged (status, reason, size; never the body or the
 * user id) and, once the user is known, recorded for the sync health card.
 */
async function reject(
  request: NextRequest,
  userId: string | null,
  status: number,
  body: Record<string, unknown> & { error: string },
) {
  console.warn(LOG_PREFIX, "rejected", {
    status,
    error: body.error,
    contentLength: request.headers.get("content-length"),
    ...("limit" in body ? { limit: body.limit } : {}),
  });
  if (userId) {
    await recordAppleHealthWebhookRejection(userId, {
      status,
      code: String(body.limit ?? body.error),
      message:
        body.receivedBytes != null
          ? `${body.error} (${body.receivedBytes} bytes, max ${body.maxBytes})`
          : body.count != null
            ? `${body.error} (${body.stream}: ${body.count}, max ${body.max})`
            : body.error,
    });
  }
  return NextResponse.json({ ok: false, ...body }, { status });
}

/**
 * Attaches each ride's heart rate, power and cadence series to the cardio
 * session it landed on. Fails soft: a series error never fails the sync.
 */
async function storeRideSeries(
  userId: string,
  workoutSeries: MappedHealthAutoExport["workoutSeries"],
  sessionIdsByWorkoutId: Record<string, string>,
) {
  let stored = 0;
  const repository = createCardioSeriesRepository();
  for (const { workoutId, series } of workoutSeries) {
    const cardioSessionId = sessionIdsByWorkoutId[workoutId];
    if (!cardioSessionId) continue;
    try {
      await repository.upsertForSession({
        userId,
        cardioSessionId,
        sourceExternalId: workoutId,
        series,
      });
      stored += 1;
    } catch (error) {
      console.error(LOG_PREFIX, "Ride series upsert failed:", error);
    }
  }
  return stored;
}

function shiftIso(isoDate: string, days: number) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function walkingRows(
  date: string,
  asymType: string,
  speedType: string,
  asym: number | null,
  speed: number | null,
  notes: string | null,
) {
  return [
    ...(asym != null
      ? [
          {
            testDate: date,
            testType: asymType,
            side: null,
            value: asym,
            unit: "%",
            repIndex: 1,
            notes,
          },
        ]
      : []),
    ...(speed != null
      ? [
          {
            testDate: date,
            testType: speedType,
            side: null,
            value: speed,
            unit: "m/s",
            repIndex: 1,
            notes,
          },
        ]
      : []),
  ];
}

/**
 * Walking asymmetry and speed into knee_tests, source 'apple_health', where
 * the knee gates and weekly review read them. Each day in the payload is
 * stored as a *_daily row; the 7-day mean for those dates is then built from
 * the stored days (any source, apple_health first), because Health Auto
 * Export sends 1-2 days per run and splits a manual export into one request
 * per day. Fails soft: a walking error is logged and never fails the rest of
 * the sync.
 */
async function syncWalking(userId: string, days: WalkingDay[]) {
  if (days.length === 0) return 0;
  try {
    const { programService } = await createCoreServices();
    for (const d of days) {
      await programService.replaceKneeTests({
        userId,
        source: "apple_health",
        testDate: d.date,
        replaceTypes: [...DAILY_TYPES],
        rows: walkingRows(
          d.date,
          "walking_asymmetry_daily",
          "walking_speed_daily",
          d.asymmetryPct,
          d.speedMps,
          null,
        ),
      });
    }
    const dates = days.map((d) => d.date).sort();
    const tests = await programService.listKneeTests(
      userId,
      shiftIso(dates[0]!, -6),
      dates[dates.length - 1]!,
    );
    const readings = walkingWindows(walkingDaysFromTests(tests), dates);
    for (const r of readings) {
      await programService.replaceKneeTests({
        userId,
        source: "apple_health",
        testDate: r.date,
        replaceTypes: ["walking_asymmetry", "walking_speed"],
        rows: walkingRows(
          r.date,
          "walking_asymmetry",
          "walking_speed",
          r.asymmetryPct,
          r.speedMps,
          `7-day mean, ${r.days} days`,
        ),
      });
    }
    return readings.length;
  } catch (error) {
    console.error(LOG_PREFIX, "Walking sync failed:", error);
    return 0;
  }
}

/**
 * Health Auto Export (iOS) REST automation target. Accepts that app's native
 * JSON ({ data: { metrics, workouts } }) and fans it out to the same three
 * orchestrators the sleep, daily-metrics and workouts webhooks use, so one
 * phone-side automation covers all three. Nutrition is not tracked: dietary
 * metrics are ignored (listed on the receipt). Mapping rules (rides only, no weight, overlapping
 * rides deduped, Watch strength workouts merged into the day's lift session)
 * live in ../health-auto-export.ts.
 *
 * Auth is identical to the other Apple Health webhooks (verify-request.ts):
 *   Authorization: Bearer <per-user webhook token>  + X-User-Id
 */
export async function POST(request: NextRequest) {
  if (!hasAppleHealthServerEnv()) {
    return NextResponse.json(
      { ok: false, error: "Apple Health webhook is not configured." },
      { status: 503 },
    );
  }

  // Bearer mode (Health Auto Export): authenticate from the headers first,
  // then read up to 4.25 MB. HMAC mode signs the body, so it must read first and
  // keeps the 256 KB cap.
  const lookupSecret = createAppleHealthWebhookSecretLookup();
  const bearer = await verifyBearerHeaders(request, lookupSecret);
  if (bearer && !bearer.ok) {
    return reject(request, null, bearer.status, { error: bearer.error });
  }
  // The relay (supabase/functions/hae-relay, see ../relay-upload.ts) asks
  // first whether the headers pass, then sends a large body as a Storage path.
  if (request.headers.get(HAE_RELAY_CHECK_HEADER) === "check") {
    return bearer
      ? NextResponse.json({ ok: true })
      : reject(request, null, 401, { error: "Missing Authorization." });
  }
  const uploadPath = request.headers.get(HAE_RELAY_UPLOAD_HEADER);
  if (uploadPath != null && !bearer) {
    return reject(request, null, 401, { error: "Missing Authorization." });
  }
  if (
    bearer &&
    uploadPath != null &&
    !isOwnUploadPath(bearer.userId, uploadPath)
  ) {
    return reject(request, bearer.userId, 400, {
      error: "invalid_upload_path",
    });
  }
  const bounded =
    bearer && uploadPath != null
      ? await takeHealthAutoExportUpload(
          HAE_UPLOAD_BUCKET,
          uploadPath,
          HAE_MAX_UPLOAD_BYTES,
        ).then((r) =>
          r.ok
            ? r
            : {
                ...r,
                limit: r.status === 413 ? ("body_bytes" as const) : undefined,
                maxBytes: r.status === 413 ? HAE_MAX_UPLOAD_BYTES : undefined,
              },
        )
      : await readBoundedWebhookBody(
          request,
          bearer ? HAE_MAX_BODY_BYTES : undefined,
        );
  if (!bounded.ok) {
    return reject(request, bearer?.userId ?? null, bounded.status, {
      error: bounded.error,
      limit: bounded.limit,
      maxBytes: bounded.maxBytes,
      receivedBytes: bounded.receivedBytes,
    });
  }
  const rawBody = bounded.rawBody;

  const auth =
    bearer ?? (await verifyAppleHealthRequest(request, rawBody, lookupSecret));
  if (!auth.ok) {
    return reject(request, null, auth.status, { error: auth.error });
  }
  const userId = auth.userId;

  let body: HealthAutoExportBody;
  try {
    body = JSON.parse(rawBody) as HealthAutoExportBody;
  } catch {
    return reject(request, userId, 400, { error: "Invalid JSON body." });
  }

  if (!body || typeof body !== "object" || typeof body.data !== "object") {
    return reject(request, userId, 400, { error: "invalid_payload" });
  }

  // Heart rate band from the measured max HR, else the profile's age. A
  // failed profile lookup must not drop the band while max HR is measured.
  const today = new Date().toISOString().slice(0, 10);
  const birthDate =
    MEASURED_MAX_HEART_RATE == null
      ? ((await getCachedUserProfile(userId).catch(() => null))?.birthDate ??
        null)
      : null;
  const maxHeartRate =
    MEASURED_MAX_HEART_RATE ??
    (birthDate ? maxHeartRateFor(ageOn(birthDate, today)) : null);
  // The Zone 2 band is the Settings one (zone2_hr_low/high); the max HR
  // estimate only fills in when Settings cannot be read.
  const settingsBand = await createCoreServices()
    .then(({ programService }) => programService.listSettings(userId))
    .then((rows): [number, number] => {
      const s = programSettingsFromRows(rows);
      return [s.zone2HrLow, s.zone2HrHigh];
    })
    .catch((error) => {
      console.error("Zone 2 band: settings read failed", error);
      return null;
    });
  // VO2 days the program plans for the rides in this batch (local dates).
  // Fails soft: without them every ride is saved as Zone 2, as before.
  const rideDates = (body.data?.workouts ?? [])
    .filter((w) => w.name && RIDE_PATTERN.test(w.name))
    .map((w) => /^(\d{4}-\d{2}-\d{2})/.exec(w.start ?? "")?.[1])
    .filter((d): d is string => d != null)
    .sort();
  const plannedRides =
    rideDates.length === 0
      ? { vo2: {}, tempo: [], rides: [] }
      : await createCoreServices()
          .then(({ programService }) =>
            loadPlannedRideKinds(programService, {
              userId,
              startDate: rideDates[0]!,
              endDate: rideDates[rideDates.length - 1]!,
            }),
          )
          .catch((error) => {
            console.error("VO2 plan: program read failed", error);
            return { vo2: {}, tempo: [], rides: [] };
          });
  const mapped = mapHealthAutoExport(body, {
    vo2IntervalMinutesByDate: plannedRides.vo2,
    tempoDates: plannedRides.tempo,
    // Hard minutes: at or above 85% of max HR (Galpin "very hard" work).
    hardBpm:
      maxHeartRate != null ? Math.round(maxHeartRate * HARD_HR_FRACTION) : null,
    zone2Bpm:
      settingsBand ??
      (maxHeartRate != null ? zone2HeartRateRange(maxHeartRate) : null),
    zone2Watts: zone2CreditWatts(),
    zone2CreditBy: ZONE2_CREDIT_BY,
  });
  // Records after mapping (one per day, night, ride or reading), not raw
  // samples: a normal day is a handful, a 30-day manual export ~30 per
  // stream. Overnight samples are stored in chunks and not counted here.
  const counted = {
    dailyMetrics: mapped.dailyMetrics.length,
    sleep: mapped.sleep.length,
    workouts: mapped.workouts.length,
    strengthWorkouts: mapped.strengthWorkouts.length,
    walking: mapped.walking.length,
    bloodPressure: mapped.bloodPressure.length,
  };
  const over = Object.entries(counted).find(([, n]) => n > MAX_WEBHOOK_ITEMS);
  if (over) {
    return reject(request, userId, 413, {
      error: "too_many_items",
      limit: "items",
      stream: over[0],
      count: over[1],
      max: MAX_WEBHOOK_ITEMS,
    });
  }

  try {
    // Sequential: each orchestrator auto-creates the connection row on first
    // use, and running them in parallel would race on that insert.
    const daily =
      mapped.dailyMetrics.length > 0
        ? await createAppleHealthDailyMetricsOrchestrator().syncDailyMetrics({
            userId,
            triggerType: "webhook",
            items: mapped.dailyMetrics,
          })
        : null;
    const sleep =
      mapped.sleep.length > 0
        ? await createAppleHealthSleepOrchestrator().syncSleep({
            userId,
            triggerType: "webhook",
            items: mapped.sleep,
          })
        : null;
    // After the sleep sync, so a night's bedtime and wake are on the row.
    // Whichever of the two automations lands second sees both.
    const overnight =
      mapped.overnightSamples.length > 0 || mapped.sleep.length > 0
        ? await createOvernightMetricsService().sync(
            userId,
            mapped.overnightSamples,
            mapped.sleep.map((s) => s.date),
          )
        : 0;
    const workouts =
      mapped.workouts.length > 0
        ? await createAppleHealthWorkoutOrchestrator().syncWorkouts({
            userId,
            triggerType: "webhook",
            items: mapped.workouts,
          })
        : null;
    const rideSeries = workouts
      ? await storeRideSeries(
          userId,
          mapped.workoutSeries,
          workouts.sessionIdsByWorkoutId,
        )
      : 0;

    const walking = await syncWalking(userId, mapped.walking);

    if (mapped.bloodPressure.length > 0) {
      await createBloodPressureRepository().upsertMany(
        userId,
        "apple_health",
        mapped.bloodPressure,
      );
    }

    const habitsCompleted = await completeStepHabits(
      userId,
      mapped.dailyMetrics,
    );

    const daylightHabitsCompleted = await completeDaylightHabits(
      userId,
      mapped.morningDaylight,
    );

    const strengthMerged = await syncWatchStrength(
      userId,
      mapped.strengthWorkouts,
    );

    const result = {
      dailyMetrics: daily?.processedItemCount ?? 0,
      sleep: sleep?.processedItemCount ?? 0,
      overnightNights: overnight,
      workouts: workouts?.processedItemCount ?? 0,
      rideSeries,
      walking,
      bloodPressure: mapped.bloodPressure.length,
      habitsCompleted: habitsCompleted + daylightHabitsCompleted,
      strengthMerged,
    };
    await recordAppleHealthWebhookReceipt(userId, {
      bytes: Buffer.byteLength(rawBody, "utf8"),
      via:
        uploadPath != null
          ? "relay_upload"
          : request.headers.get(HAE_RELAY_CHECK_HEADER) === "direct"
            ? "relay"
            : "direct",
      ...summarizeHealthAutoExport(body),
      mapped: counted,
      result,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error(LOG_PREFIX, "Sync failed:", error);
    return reject(request, userId, 500, { error: "sync_failed" });
  }
}
