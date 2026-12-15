import "server-only";

import {
  buildBodyMetricSummary,
  buildCardioWeeklyTotals,
  buildReadinessHistory,
  buildPeerFitness,
  buildDailyStrain,
  buildSleepPlan,
  maxHeartRateFor,
  MEASURED_MAX_HEART_RATE,
  ageOn,
  buildTrendNotes,
  buildWeeklyWeightTrend,
  computeDailyReadiness,
  readinessTrend,
  type ReadinessOptions,
  dexaAdjustedBodyFat,
  dexaCalibrations,
  nextDexaScan,
  parseDexaDates,
  programSettingsFromRows,
  getCurrentWeekRangeForUser,
  getZonedDate,
} from "@fitness-app/application";
import {
  EARLIEST_BEDTIME,
  NICK_TRAINING_PLAN,
  SLEEP_TARGET_HOURS,
} from "@/lib/training-plan";
import { requireCurrentUser } from "@/lib/server/auth";
import {
  createCoreServices,
  getCachedUserProfile,
} from "@/lib/server/services";
import { after } from "next/server";
import {
  getActiveInsights,
  refreshInsightsIfDue,
} from "@/features/insights/server";
import {
  addDaysIsoDate,
  buildWeekPlan,
  formatZonedIsoDate,
  readinessCall,
  summarizeDailyActivity,
} from "./helpers";
import type { DashboardData, StrainSleep } from "./types";

function settledOrNull<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === "fulfilled" ? result.value : null;
}

export async function getDashboardData(): Promise<DashboardData> {
  const user = await requireCurrentUser();
  const {
    bodyMetricService,
    cardioService,
    recoveryService,
    strengthService,
    trainingTemplateService,
    supplementService,
    supplementLogService,
    dailyActivityService,
    dexaScanService,
    programService,
  } = await createCoreServices();

  const profile = await getCachedUserProfile(user.id);
  const weekStartsOn = profile?.weekStartsOn ?? 1;
  const timezone = profile?.timezone || "UTC";
  const { weekStart, weekEnd } = getCurrentWeekRangeForUser(
    timezone,
    weekStartsOn,
  );

  // "Today" in the user's timezone, the same basis as weekStart/weekEnd. A raw
  // `new Date()` would give the UTC date, which flips to tomorrow in the
  // evening for users west of UTC.
  const today = formatZonedIsoDate(getZonedDate(timezone));
  const daysAgo = (days: number) => addDaysIsoDate(today, -days);

  const [
    cardioThisWeekResult,
    recoveryResult,
    recentBodyResult,
    insightDataResult,
    strengthSessionsResult,
    cardioLast8WeeksResult,
    strengthTemplatesResult,
    cardioTemplatesResult,
    habitDefsResult,
    habitLogsResult,
    dailyActivityResult,
    dexaScansResult,
    settingsResult,
    kneeChecksResult,
  ] = await Promise.allSettled([
    cardioService.listByDateRange({
      userId: user.id,
      startDate: weekStart,
      endDate: weekEnd,
    }),
    // 30-day baseline before each of the last 8 days (readiness and its trend).
    recoveryService.listByDateRange({
      userId: user.id,
      startDate: daysAgo(38),
      endDate: today,
    }),
    bodyMetricService.listByDateRange({
      userId: user.id,
      startDate: daysAgo(90),
    }),
    getActiveInsights(),
    strengthService.listByDateRange({
      userId: user.id,
      startDate: daysAgo(90),
      endDate: today,
    }),
    cardioService.listByDateRange({
      userId: user.id,
      startDate: daysAgo(55),
      endDate: today,
    }),
    trainingTemplateService.listActiveStrengthTemplates({ userId: user.id }),
    trainingTemplateService.listActiveCardioTemplates({ userId: user.id }),
    supplementService.listActive({ userId: user.id }),
    supplementLogService.listByDateRange({
      userId: user.id,
      startDate: daysAgo(6),
      endDate: today,
    }),
    // A year, so the latest VO2 max estimate is found even when it is old.
    dailyActivityService.listByDateRange({
      userId: user.id,
      startDate: daysAgo(365),
      endDate: today,
    }),
    dexaScanService.list(user.id),
    programService.listSettings(user.id),
    // Morning knee checks feed readiness (today and the 7-day history).
    programService.listKneeChecks(user.id, daysAgo(7), today),
  ]);

  // Rendering stays read-only. Once the response is sent, regenerate if the
  // last run is an hour or more old, so the next load shows fresh insights
  // even when /insights is never opened.
  after(() =>
    refreshInsightsIfDue(user.id).catch((error) =>
      console.error("[dashboard] insight refresh", error),
    ),
  );

  const cardioThisWeek = settledOrNull(cardioThisWeekResult) ?? [];
  const recovery = settledOrNull(recoveryResult) ?? [];
  const recentBody = settledOrNull(recentBodyResult) ?? [];
  const insightData = settledOrNull(insightDataResult);
  const strengthSessions = settledOrNull(strengthSessionsResult) ?? [];
  // A Watch "strength" workout with no logged sets (core, mobility) is not a
  // lift: it still feeds strain, but never the lift count or plan ticks.
  const loggedLifts = strengthSessions.filter((s) => s.sets.length > 0);
  const cardioLast8Weeks = settledOrNull(cardioLast8WeeksResult) ?? [];
  const habitItems = (settledOrNull(habitDefsResult) ?? []).filter(
    (s) => s.kind === "habit",
  );
  const habitLogs = settledOrNull(habitLogsResult) ?? [];
  const activity = summarizeDailyActivity(
    settledOrNull(dailyActivityResult) ?? [],
    today,
  );
  const planTemplates = [
    ...(settledOrNull(strengthTemplatesResult) ?? []),
    ...(settledOrNull(cardioTemplatesResult) ?? []),
  ];

  const bodyMetricSummary = buildBodyMetricSummary(recentBody);
  const programSettings = programSettingsFromRows(
    settledOrNull(settingsResult) ?? [],
  );
  const dexaScans = settledOrNull(dexaScansResult) ?? [];
  const nextDexa = nextDexaScan({
    plannedDates: parseDexaDates(programSettings.dexaNextDates),
    scans: dexaScans,
    today,
  });
  const adjustedBodyFat = dexaAdjustedBodyFat(
    dexaCalibrations(dexaScans, recentBody),
    recentBody,
    today,
  );
  const latestBodyDate =
    [...recentBody]
      .filter((m) => m.weightLb != null)
      .sort((a, b) => b.measuredOn.localeCompare(a.measuredOn))[0]
      ?.measuredOn ?? null;

  const weekPlan = buildWeekPlan({
    weekStart,
    today,
    templates: planTemplates,
    strengthSessions: loggedLifts,
    cardioSessions: cardioThisWeek,
  });
  const todayItems = weekPlan.days.find((d) => d.isToday)?.items ?? [];

  const peerFitness = buildPeerFitness({
    today,
    birthDate: profile?.birthDate ?? null,
    sex: profile?.biologicalSex ?? null,
    vo2Max: activity.vo2Max,
    restingHeartRates: recovery
      .filter((c) => c.checkinDate > daysAgo(30) && c.restingHeartRate != null)
      .map((c) => c.restingHeartRate!),
  });

  const { card: strainSleep, trimpByDate } = buildStrainSleep({
    today,
    daysAgo,
    birthDate: profile?.birthDate ?? null,
    sex: profile?.biologicalSex ?? null,
    restingHeartRates: recovery
      .filter((c) => c.checkinDate > daysAgo(30) && c.restingHeartRate != null)
      .map((c) => c.restingHeartRate!),
    cardio: cardioLast8Weeks,
    strength: strengthSessions,
    recovery,
  });

  const readinessOptions: ReadinessOptions = {
    sleepTargetHours: SLEEP_TARGET_HOURS,
    trimpByDate: trimpByDate ?? undefined,
    liftDates: loggedLifts.map((s) => s.sessionDate),
    kneeChecks: (settledOrNull(kneeChecksResult) ?? []).map(
      ({ date, ...check }) => ({ date, check }),
    ),
  };
  const readiness = computeDailyReadiness(recovery, today, readinessOptions);

  const trendNotes = buildTrendNotes({
    today,
    strengthSessions: loggedLifts,
    cardioSessions: cardioLast8Weeks,
    bodyMetrics: recentBody,
    recovery,
    wakeTarget: NICK_TRAINING_PLAN.wakeTimeTarget ?? null,
  });
  // Plan section 5: resting HR up 3+ bpm means hold bike progression.
  const holdProgression = trendNotes.some(
    (n) => n.key === "rhr" && n.tone === "attention",
  );

  return {
    today,
    readiness,
    peerFitness,
    strainSleep,
    readinessHistory: buildReadinessHistory(
      recovery,
      today,
      7,
      readinessOptions,
    ),
    readinessTrend: readinessTrend(recovery, today).message,
    readinessCall: readinessCall(
      readiness.status === "scored" ? readiness.level : null,
      todayItems,
      { holdProgression },
    ),
    holdProgression,
    todayItems,
    feelToday:
      recovery.find((c) => c.checkinDate === today)?.readinessLevel ?? null,
    zone2Minutes: buildCardioWeeklyTotals(cardioThisWeek).zone2Minutes,
    weekPlan,
    latestWeightLb: bodyMetricSummary.latestWeightLb,
    latestBodyFatPct: bodyMetricSummary.latestBodyFatPct,
    adjustedBodyFatPct: adjustedBodyFat?.estimatePct ?? null,
    nextDexa,
    latestBodyDate,
    weeklyWeight: buildWeeklyWeightTrend(recentBody, today),
    topInsights: (insightData?.topInsights ?? []).slice(0, 2),
    trendNotes,
    habits: {
      items: habitItems,
      takenTodayIds: habitLogs
        .filter((l) => l.taken && l.logDate === today)
        .map((l) => l.supplementId),
      weekCounts: Object.fromEntries(
        habitItems.map((h) => [
          h.id,
          habitLogs.filter((l) => l.taken && l.supplementId === h.id).length,
        ]),
      ),
      logDate: today,
    },
    activity,
  };
}

/**
 * Strain for today and the last few days (Banister TRIMP on average HR) and
 * the sleep plan that follows from it. Strain needs a birth date for max HR
 * and a week of resting HR; without them the sleep plan still runs, with no
 * strain allowance.
 */
function buildStrainSleep(input: {
  today: string;
  daysAgo: (days: number) => string;
  birthDate: string | null;
  sex: "male" | "female" | "unspecified" | null;
  restingHeartRates: number[];
  cardio: Parameters<typeof buildDailyStrain>[1];
  strength: Parameters<typeof buildDailyStrain>[2];
  recovery: Parameters<typeof buildSleepPlan>[0]["checkins"];
}): { card: StrainSleep; trimpByDate: Record<string, number> | null } {
  // 36 days: the card shows the last 7; readiness compares yesterday and the
  // last week with the 4 weeks before.
  const loadDates = Array.from({ length: 36 }, (_, i) => input.daysAgo(35 - i));
  const rhr = [...input.restingHeartRates].sort((a, b) => a - b);
  const restingHeartRate =
    rhr.length >= 7 ? rhr[Math.floor(rhr.length / 2)]! : null;
  // Measured max HR (the same one Zone 2 uses) wins over the age estimate.
  const maxHeartRate =
    MEASURED_MAX_HEART_RATE ??
    (input.birthDate
      ? maxHeartRateFor(ageOn(input.birthDate, input.today))
      : null);
  const load =
    maxHeartRate != null && restingHeartRate != null
      ? buildDailyStrain(loadDates, input.cardio, input.strength, {
          restingHeartRate,
          maxHeartRate,
          sex: input.sex === "female" ? "female" : "male",
        })
      : null;
  const strain = load ? load.slice(-7) : null;
  const sleep = buildSleepPlan({
    checkins: input.recovery,
    today: input.today,
    sleepTargetHours: SLEEP_TARGET_HOURS,
    strainByDate: new Map((strain ?? []).map((d) => [d.date, d.strain])),
    wakeTarget: NICK_TRAINING_PLAN.wakeTimeTarget ?? null,
    earliestBedtime: EARLIEST_BEDTIME,
  });
  return {
    card: {
      strain,
      missing:
        maxHeartRate == null
          ? "birth date"
          : restingHeartRate == null
            ? "a week of resting heart rate"
            : null,
      sleep,
    },
    trimpByDate: load
      ? Object.fromEntries(
          load.filter((d) => d.trimp > 0).map((d) => [d.date, d.trimp]),
        )
      : null,
  };
}
