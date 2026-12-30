import "server-only";

import {
  isColdPlungeLiftDay,
  addDays,
  kneeFlagLines,
  rehabRulesFromNotes,
  mergeWalkJogRuns,
  runMinutesBetween,
  buildDayPlan,
  buildLiftLoggerPlan,
  buildBlockLoggerPlan,
  isLoggableBlock,
  countableSession,
  dayOfWeekOf,
  exerciseProgress,
  isScheduledSession,
  plannedZone2Minutes,
  getZonedDate,
  isGateCleared,
  kneeOffStreak,
  lastSetsByExercise,
  leftQuadDrop,
  priorBlockSetsByExercise,
  RESTING_HR_BASELINE_DAYS,
  rideGoals,
  legExerciseIndex,
  programMilestones,
  programWeekDates,
  programWeekInfo,
  resolveProgram,
  isSettingGate,
  nextBlockStart,
  estimatePlannedSession,
  evaluateFitnessTests,
  fitnessTestLookbackStart,
  isMonthlyRetestWindow,
  parseTestWeeks,
  sorenessGuidance,
  testWeekStep,
  weakestTest,
  withPushupTarget,
  supersetLabel,
  sessionsForBlock,
  sleepAverageHours,
  walkJogAdvice,
  weekDateRange,
  weeklyHardLegSets,
  calibrateSetTimes,
  isPlannedToday,
  pairingWarnings,
  setKindLookup,
  type SetTimeCalibration,
  type DatedKneeCheck,
  type DayPlan,
  type KneeFlags,
  type WalkJogRun,
  type LoggerPlan,
  type PlannedExercise,
  type ProgramSettings,
  type QuadDrop,
  type RideHistoryEntry,
  type UpperTemplateExercise,
} from "@fitness-app/application";
import {
  isStrengthTemplateDefinition,
  type FitnessTest,
  type KneeReadinessStatus,
  type ProgramSessionCheckoff,
  type ProgramMakeUp,
  type ProgramSessionOutcome,
  type StrengthSession,
  type TrainingProgram,
  type TrainingTemplate,
} from "@fitness-app/domain";
import { requireCurrentUser } from "@/lib/server/auth";
import {
  createCoreServices,
  getCachedUserProfile,
} from "@/lib/server/services";
import {
  applyRideMakeUps,
  formatPrescription,
  linkedLiftFor,
  makeUpCall,
  makeUpHref,
  sessionCompletion,
  splitLoggedLifts,
  blockLogHref,
  type LinkedLift,
} from "./helpers";
import type {
  ProgramHeader,
  ProgramPageData,
  ProgramSessionView,
  ProgramToday,
  ProgramWeekDay,
  StrengthProgramPlan,
} from "./types";

const HISTORY_DAYS = 730;
const HARD_SET_WEEKS = 6;
const PROGRESS_POINTS = 8;
/** Knee checks loaded for the streak and walk-jog rules. */
const CHECK_LOOKBACK_DAYS = 21;
const RUN_LOOKBACK_DAYS = 60;
/** Logged lifts fetched for the set-time calibration (its window is a setting, capped here). */
const TIME_CALIBRATION_FETCH_DAYS = 60;
/** Two crane tests at most 14 days stale need about a month of rows. */
const KNEE_TEST_LOOKBACK_DAYS = 35;

export async function zonedToday(userId: string) {
  const profile = await getCachedUserProfile(userId);
  return getZonedDate(profile?.timezone || "UTC")
    .toISOString()
    .slice(0, 10);
}

function headerFor(program: TrainingProgram, date: string): ProgramHeader {
  const info = programWeekInfo(program, date);
  const next = nextBlockStart(program, date);
  return {
    nextBlock: next ? { name: next.label, date: next.date } : null,
    week: info.week,
    blockName: info.block?.name ?? null,
    repScheme: info.block?.repScheme ?? null,
    isDeload: info.isDeload,
    weekStart: info.weekStart,
    weekEnd: info.weekEnd,
  };
}

/**
 * Sessions with no log of their own: marked done with a tap. Lifts are
 * logged in the logger and rides logged or synced; rest days need nothing.
 */
const CHECKABLE_TYPES = new Set<string>([
  "accessory",
  "walk_jog",
  "walk",
  "run",
  "golf",
  "test",
]);

function sessionViews(
  plan: DayPlan,
  ctx: Pick<
    ProgramContext,
    | "templates"
    | "outcomes"
    | "settings"
    | "today"
    | "liftDates"
    | "linkedLifts"
    | "linkedBlocks"
    | "rideDates"
    | "rawRideDates"
    | "makeUps"
    | "rides"
    | "restingHr"
    | "checkoffs"
    | "runs"
  > &
    Partial<Pick<ProgramContext, "calibration">>,
): ProgramSessionView[] {
  const { templates, outcomes, settings } = ctx;
  return plan.sessions.map((s) => {
    const estimate = estimatePlannedSession(
      s,
      settings,
      ctx.calibration ?? null,
    );
    const pairing =
      s.session.sessionType === "lift" && s.visible
        ? pairingWarnings(
            s.exercises
              .filter(isPlannedToday)
              .filter((p) => !(s.legBlockReplaced && p.part === "legs"))
              .map((p) => ({
                name: p.name,
                supersetGroup: p.exercise.supersetGroup ?? null,
                supersetOrder: p.exercise.supersetOrder ?? null,
                loadKind: p.loadKind,
                station: p.exercise.station ?? null,
              })),
          )
        : [];
    const outcome = outcomes.find(
      (o) => o.programSessionId === s.session.id && o.date === plan.date,
    );
    const countable = countableSession(s);
    const loggable = isLoggableBlock(s.session);
    const blockLog = loggable
      ? linkedLiftFor(ctx.linkedBlocks, s.session.id, plan.date)
      : null;
    return {
      id: s.session.id,
      type: s.session.sessionType,
      name: s.name,
      visible: s.visible,
      hiddenReason: s.hiddenReason,
      legBlockReplaced: s.legBlockReplaced,
      // Optional rides are easy spins with their own HR cap: no power goals.
      ride:
        s.ride && s.visible && !s.session.isOptional
          ? {
              ...s.ride,
              goals: rideGoals(s.ride, ctx.rides, settings, plan.date, {
                kneeReadiness: plan.readiness,
                restingHr: ctx.restingHr,
              }),
            }
          : s.ride,
      scheduled: isScheduledSession(countable),
      zone2Minutes: plannedZone2Minutes(countable),
      structure: s.ride ? null : s.session.structure,
      isOptional: s.session.isOptional,
      notes: s.session.notes,
      upperTemplateName:
        templates.find((t) => t.id === s.session.upperTemplateId)?.name ?? null,
      estimatedMinutes: estimate?.minutes ?? null,
      overBudget: estimate?.overBudget ?? false,
      estimateCalibrated: estimate?.calibrated ?? false,
      pairingWarnings: pairing,
      outcome: outcome
        ? { outcome: outcome.outcome, reason: outcome.reason }
        : null,
      completion: sessionCompletion({
        type: s.session.sessionType,
        date: plan.date,
        today: ctx.today,
        liftDates: ctx.liftDates,
        rideDates: ctx.rideDates,
        outcome: outcome?.outcome ?? null,
        sessionId: s.session.id,
        linkedLifts: ctx.linkedLifts,
      }),
      checkable: CHECKABLE_TYPES.has(s.session.sessionType),
      logHref:
        loggable && s.visible && !blockLog && plan.date <= ctx.today
          ? blockLogHref(s.session.id, plan.date)
          : null,
      blockLogId: blockLog?.id ?? null,
      checkedOff:
        blockLog != null ||
        ctx.checkoffs.some(
          (c) => c.programSessionId === s.session.id && c.date === plan.date,
        ) ||
        // A logged run counts for the day's walk-jog.
        ((s.session.sessionType === "walk_jog" ||
          s.session.sessionType === "run") &&
          ctx.runs.some((r) => r.date === plan.date)),
      madeUpOn: madeUpOn(ctx, s.session, plan.date),
      rideMakeUpPending: rideMakeUpPending(ctx, s.session, plan.date),
      makeUp: null,
      exercises: s.exercises.filter(visibleRow).map((p) => ({
        name: p.name,
        part: p.part,
        status: p.status,
        lockedReason: p.lockedReason,
        prescription: formatPrescription(p),
        cue: p.exercise.cue,
        superset: supersetLabel(p.exercise),
      })),
    };
  });
}

/**
 * A row switched off in Settings (shoulder emphasis) is left out rather than
 * shown greyed; PT-gated rows still show what they wait on.
 */
function visibleRow(p: PlannedExercise) {
  return !(
    p.status === "locked" &&
    [p.exercise.gateKey, p.exercise.extraGateKey].some(
      (key) => key != null && isSettingGate(key),
    )
  );
}

function rideMakeUpFor(
  ctx: Pick<ProgramContext, "makeUps">,
  sessionId: string,
  date: string,
) {
  return (
    ctx.makeUps.find(
      (m) => m.programSessionId === sessionId && m.scheduledDate === date,
    ) ?? null
  );
}

/**
 * The later day this session was made up on: a linked lift dated after it,
 * or a ride make-up with a ride that day. Else null.
 */
function madeUpOn(
  ctx: Pick<ProgramContext, "linkedLifts" | "makeUps" | "rawRideDates">,
  session: { id: string; sessionType: string },
  date: string,
) {
  if (session.sessionType === "peloton") {
    const m = rideMakeUpFor(ctx, session.id, date);
    return m && ctx.rawRideDates.has(m.madeUpOn) ? m.madeUpOn : null;
  }
  const linked = linkedLiftFor(ctx.linkedLifts, session.id, date);
  return linked && linked.date > date ? linked.date : null;
}

/** A ride make-up set for a day with no ride (yet): that day, else null. */
function rideMakeUpPending(
  ctx: Pick<ProgramContext, "makeUps" | "rawRideDates">,
  session: { id: string; sessionType: string },
  date: string,
) {
  if (session.sessionType !== "peloton") return null;
  const m = rideMakeUpFor(ctx, session.id, date);
  return m && !ctx.rawRideDates.has(m.madeUpOn) ? m.madeUpOn : null;
}

function upperFor(
  templates: TrainingTemplate[],
  templateId: string | null,
): { notes: string | null; exercises: UpperTemplateExercise[] } | null {
  const template = templates.find((t) => t.id === templateId);
  if (!template || !isStrengthTemplateDefinition(template.definition)) {
    return null;
  }
  return {
    notes: template.definition.notes ?? null,
    exercises: template.definition.exercises.map((ex) => ({
      exerciseName: ex.exerciseName,
      exerciseOrder: ex.exerciseOrder,
      targetSets: ex.targetSets,
      targetReps: ex.targetReps,
      targetWeight: ex.targetWeight,
      targetRir: ex.targetRir,
      notes: ex.notes,
    })),
  };
}

export type ProgramContext = {
  program: TrainingProgram;
  settings: ProgramSettings;
  today: string;
  checks: DatedKneeCheck[];
  statusOn: (date: string) => KneeReadinessStatus | null;
  /** Back-off flags (swelling, tendon, rising pain) as of a date. */
  flagsOn: (date: string) => KneeFlags;
  outcomes: ProgramSessionOutcome[];
  sleepAverage: number | null;
  /** Left quad crane-test drop past the setting (PT Tracker); holds leg loads. */
  quadDrop: QuadDrop | null;
  templates: TrainingTemplate[];
  /** Logged runs and checked-off walk-jogs with minutes, one per date. */
  runs: WalkJogRun[];
  /** Cardio rows from the run lookback, for ride goals (rideGoals). */
  rides: RideHistoryEntry[];
  /** Morning resting HR for the ride-goal hold (rideHoldReason). */
  restingHr: { checkinDate: string; restingHeartRate: number | null }[];
  /**
   * Days with a logged lift (any sets) not linked to a program session, and
   * with a completed ride.
   */
  liftDates: Set<string>;
  rideDates: Set<string>;
  /** Ride days as logged, before make-ups move a ride to its scheduled day. */
  rawRideDates: Set<string>;
  /** Ride make-ups for the last two weeks. */
  makeUps: ProgramMakeUp[];
  /** Logged lifts linked to the program session they fulfil. */
  linkedLifts: LinkedLift[];
  /** Logged arms blocks, linked the same way; never counted as lifts. */
  linkedBlocks: LinkedLift[];
  /** Latest unlinked strength session per day, for "View". */
  liftIdByDate: Map<string, string>;
  /** Fitness tests (grip, push-ups, ...) for the retest reminder. */
  fitnessTests: FitnessTest[];
  /** Today's morning soreness tap (0-10), null until tapped. */
  sorenessToday: number | null;
  /** Sessions marked done with a tap (PT HEP, core, mobs...). */
  checkoffs: ProgramSessionCheckoff[];
  /** Today's cold plunge tick. */
  coldPlungeToday: boolean;
  /** Days since the last logged lift before today; null when none in the lookback. */
  daysSinceLastLift: number | null;
  /** Seconds per logged set from recent tick times; null = Settings budget. */
  calibration: SetTimeCalibration | null;
};

/** Everything the program screens share; null without an active program. */
export async function loadProgramContext(
  extraOutcomeStart?: string,
): Promise<ProgramContext | null> {
  const user = await requireCurrentUser();
  const {
    programService,
    trainingTemplateService,
    recoveryService,
    cardioService,
    strengthService,
  } = await createCoreServices();
  const today = await zonedToday(user.id);
  const loaded = await programService.getActiveProgram(user.id);
  if (!loaded) return null;

  const outcomeStart = extraOutcomeStart ?? today;
  const [
    settingRows,
    checks,
    outcomes,
    recovery,
    templates,
    rides,
    lifts,
    kneeTests,
    makeUps,
    fitnessTests,
    checkoffs,
  ] = await Promise.all([
    programService.listSettings(user.id),
    programService.listKneeChecks(
      user.id,
      addDays(today, -CHECK_LOOKBACK_DAYS),
      addDays(today, 7),
    ),
    programService.listOutcomes(
      user.id,
      outcomeStart < today ? outcomeStart : today,
      addDays(today, 7),
    ),
    // Sleep uses the last few nights; the ride hold's resting HR baseline
    // needs the month before.
    recoveryService.listByDateRange({
      userId: user.id,
      startDate: addDays(today, -(RESTING_HR_BASELINE_DAYS + 2)),
      endDate: today,
    }),
    trainingTemplateService.listActiveStrengthTemplates({ userId: user.id }),
    cardioService.listByDateRange({
      userId: user.id,
      startDate: addDays(today, -RUN_LOOKBACK_DAYS),
      endDate: today,
    }),
    // The program week holding today starts at most 6 days back; the
    // set-time calibration reads further.
    strengthService.listByDateRange({
      userId: user.id,
      startDate: addDays(today, -TIME_CALIBRATION_FETCH_DAYS),
      endDate: today,
    }),
    programService.listKneeTests(
      user.id,
      addDays(today, -KNEE_TEST_LOOKBACK_DAYS),
      today,
    ),
    programService.listMakeUps(user.id, addDays(today, -13), today),
    programService.listFitnessTests(
      user.id,
      fitnessTestLookbackStart(today),
      today,
    ),
    // The program week holding today starts at most 6 days back; walk-jog
    // check-offs feed the stage ladder, so they go back as far as runs.
    programService.listCheckoffs(
      user.id,
      addDays(outcomeStart < today ? outcomeStart : today, -RUN_LOOKBACK_DAYS),
      addDays(today, 7),
    ),
  ]);
  // Same rule as the dashboard plan: a completed ride, not a planned row or
  // an "other" activity.
  const rawRideDates = new Set(
    rides
      .filter(
        (r) =>
          r.plannedVsCompleted === "completed" && r.sessionKind !== "other",
      )
      .map((r) => r.sessionDate),
  );
  const liftStart = addDays(outcomeStart < today ? outcomeStart : today, -7);
  const logged = lifts
    .filter((l) => l.sets.length > 0 && l.sessionDate >= liftStart)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  // Core push-ups: today's target from the latest push-up test.
  const { program, settings, statusOn, flagsOn } = resolveProgram(
    withPushupTarget(loaded, fitnessTests, today),
    settingRows,
    checks,
  );
  const blockIds = new Set(
    loaded.sessions.filter(isLoggableBlock).map((s) => s.id),
  );
  const isBlockLog = (l: Pick<StrengthSession, "programSessionId">) =>
    l.programSessionId != null && blockIds.has(l.programSessionId);
  const { liftDates, liftIdByDate, linkedLifts, linkedBlocks } =
    splitLoggedLifts(
      logged,
      new Set(loaded.sessions.map((s) => s.id)),
      blockIds,
    );

  return {
    program,
    settings,
    today,
    checks,
    statusOn,
    flagsOn,
    outcomes,
    sleepAverage: sleepAverageHours(
      recovery,
      today,
      settings.sleepAverageNights,
    ),
    quadDrop: leftQuadDrop(kneeTests, today, settings.quadDropHoldN),
    calibration: calibrateSetTimes(
      lifts.filter((l) => !isBlockLog(l)),
      setKindLookup(program.sessions),
      today,
      settings,
    ),
    templates,
    liftDates,
    linkedLifts,
    linkedBlocks,
    rawRideDates,
    makeUps,
    rideDates: applyRideMakeUps(rawRideDates, makeUps),
    liftIdByDate,
    rides,
    fitnessTests,
    checkoffs,
    coldPlungeToday:
      recovery.find((r) => r.checkinDate === today)?.coldPlungeCompleted ===
      true,
    daysSinceLastLift: daysSinceLastLift(
      logged.filter((l) => !isBlockLog(l)),
      today,
    ),
    sorenessToday:
      recovery.find((r) => r.checkinDate === today)?.sorenessLevel ?? null,
    restingHr: recovery.map((r) => ({
      checkinDate: r.checkinDate,
      restingHeartRate: r.restingHeartRate,
    })),
    runs: mergeWalkJogRuns(
      rides
        .filter((r) => r.runMinutes != null && r.runMinutes > 0)
        .map((r) => ({
          date: r.sessionDate,
          runMinutes: r.runMinutes as number,
          walkMinutes: r.walkMinutes ?? null,
        })),
      walkJogCheckoffRuns(loaded, checkoffs),
    ),
  };
}

/** Checked-off walk-jogs logged with minutes, as runs. */
export function walkJogCheckoffRuns(
  program: Pick<TrainingProgram, "sessions">,
  checkoffs: ProgramSessionCheckoff[],
): WalkJogRun[] {
  const walkJogIds = new Set(
    program.sessions
      .filter((s) => s.sessionType === "walk_jog")
      .map((s) => s.id),
  );
  return checkoffs
    .filter(
      (c) =>
        walkJogIds.has(c.programSessionId) &&
        c.runMinutes != null &&
        c.runMinutes > 0,
    )
    .map((c) => ({
      date: c.date,
      runMinutes: c.runMinutes as number,
      walkMinutes: c.walkMinutes ?? null,
    }));
}

function buildToday(ctx: ProgramContext): {
  view: ProgramToday;
  plan: DayPlan;
} {
  const { program, today, settings } = ctx;
  const kneeCheck = ctx.checks.find((c) => c.date === today) ?? null;
  const kneeStatus = ctx.statusOn(today);
  const flags = ctx.flagsOn(today);
  const plan = buildDayPlan(program, today, kneeStatus, settings, flags);
  const sessions = sessionViews(plan, ctx);
  const header = headerFor(program, today);
  const streak = kneeOffStreak(
    ctx.checks.map((c) => ({ date: c.date, status: ctx.statusOn(c.date) })),
    today,
  );
  const jogCleared = isGateCleared(program.gates, "jog", today);
  const week = buildWeek(ctx);
  return {
    plan,
    view: {
      today,
      header,
      kneeCheck,
      kneeStatus,
      kneeFlags: kneeFlagLines(flags, settings),
      tendonFlag: flags.tendon != null,
      swellingFlag: flags.swelling != null,
      runMinutesThisWeek: runMinutesBetween(
        ctx.runs,
        header.weekStart,
        header.weekEnd,
      ),
      sessions,
      hasLift: sessions.some((s) => s.type === "lift" && s.visible),
      testDayUrl: program.testDayUrl,
      kneeOffStreak: streak,
      showGoBackWeek: streak >= settings.kneeOffStreakDays,
      redFlag: { name: settings.orthoName, phone: settings.orthoPhone },
      sleepAverageHours: ctx.sleepAverage,
      sleepMinHours: settings.sleepMinHoursForIncrease,
      quadDrop: ctx.quadDrop,
      walkJog: jogCleared
        ? walkJogAdvice({
            runs: ctx.runs,
            checks: ctx.checks.map((c) => ({
              date: c.date,
              status: ctx.statusOn(c.date),
            })),
            today,
            settings,
            flags,
          })
        : null,
      warmUp: settings.warmUp || null,
      gaitDrill:
        settings.sessionGaitDrillMinutes > 0
          ? settings.gaitDrill || null
          : null,
      warmUpMinutes: settings.sessionWarmUpMinutes,
      gaitDrillMinutes: settings.sessionGaitDrillMinutes,
      warmUpCheckoff: warmUpCheckoff(sessions),
      liftTargetMinutes: settings.liftSessionTargetMinutes,
      // The lift linked to today's lift session first, else today's unlinked one.
      makeUps: todayMakeUps(week),
      loggedLiftId:
        plan.sessions
          .filter((s) => s.session.sessionType === "lift")
          .map((s) => linkedLiftFor(ctx.linkedLifts, s.session.id, today)?.id)
          .find((id) => id != null) ??
        ctx.liftIdByDate.get(today) ??
        null,
      week,
      soreness: {
        level: ctx.sorenessToday,
        guidance: sorenessGuidance(ctx.sorenessToday),
      },
      ...fitnessTestCallouts(ctx),
      coldPlunge: {
        done: ctx.coldPlungeToday,
        liftDay: isColdPlungeLiftDay(today, ctx.liftIdByDate.has(today)),
      },
      // The lookback holds about a week of lifts: none in it is a break too.
      liftBreak:
        ctx.daysSinceLastLift == null
          ? { days: 7, atLeast: true }
          : ctx.daysSinceLastLift >= BREAK_DAYS
            ? { days: ctx.daysSinceLastLift, atLeast: false }
            : null,
    },
  };
}

/**
 * The warm-up's check-off is today's PT HEP (morning) row: the warm-up does
 * the same five drills when they were not done in the morning, so one tick
 * covers both, from either place.
 */
function warmUpCheckoff(
  sessions: ProgramSessionView[],
): { sessionId: string; checked: boolean } | null {
  const hep = sessions.find(
    (s) => s.visible && s.checkable && /^pt hep\b/i.test(s.name),
  );
  return hep ? { sessionId: hep.id, checked: hep.checkedOff } : null;
}

/** Days since the most recent lift logged before today (null when none in range). */
function daysSinceLastLift(
  logged: Pick<StrengthSession, "sessionDate">[],
  today: string,
): number | null {
  const last = logged
    .map((l) => l.sessionDate)
    .filter((d) => d < today)
    .sort()
    .pop();
  return last ? dayGap(last, today) : null;
}

function dayGap(from: string, to: string) {
  return Math.round(
    (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) /
      86_400_000,
  );
}

/** First lift back after a break: repeat last loads. */
const BREAK_DAYS = 5;

/** Test-week battery step for today, else (days 1-7) the weakest area to retest. */
function fitnessTestCallouts(
  ctx: ProgramContext,
): Pick<ProgramToday, "testWeek" | "retest"> {
  const weeks = parseTestWeeks(ctx.settings.fitnessTestWeeks);
  const step = testWeekStep(weeks, ctx.today);
  if (step) return { testWeek: { label: step.label }, retest: null };
  if (!isMonthlyRetestWindow(weeks, ctx.today)) {
    return { testWeek: null, retest: null };
  }
  const weakest = weakestTest(
    evaluateFitnessTests({ tests: ctx.fitnessTests, scan: null }),
  );
  return {
    testWeek: null,
    retest: weakest
      ? {
          label: weakest.label,
          pctOfTarget: Math.round((weakest.pctOfTarget ?? 0) * 100),
        }
      : null,
  };
}

function hasVisible(plan: DayPlan, type: "lift" | "peloton") {
  return plan.sessions.some((s) => s.session.sessionType === type && s.visible);
}

/**
 * The program week holding today, each session with its completion, and a
 * make-up link on earlier missed or skipped lifts that can be done today.
 */
function buildWeek(ctx: ProgramContext): ProgramWeekDay[] {
  const { program, today, settings } = ctx;
  const dates = programWeekDates(program, today);
  const tomorrow = addDays(today, 1);
  const days = dates.map((date) => {
    const kneeStatus = ctx.statusOn(date);
    const plan = buildDayPlan(
      program,
      date,
      kneeStatus,
      settings,
      ctx.flagsOn(date),
    );
    return { date, kneeStatus, plan };
  });
  const todayPlan = days.find((d) => d.date === today)?.plan;
  const tomorrowPlan = buildDayPlan(
    program,
    tomorrow,
    ctx.statusOn(tomorrow),
    settings,
  );
  const byType = {
    lift: {
      todayHasOwn: todayPlan ? hasVisible(todayPlan, "lift") : false,
      alreadyToday:
        ctx.liftDates.has(today) ||
        ctx.linkedLifts.some((l) => l.date === today),
      nextTomorrow: hasVisible(tomorrowPlan, "lift"),
    },
    peloton: {
      todayHasOwn: todayPlan ? hasVisible(todayPlan, "peloton") : false,
      alreadyToday: ctx.makeUps.some((m) => m.madeUpOn === today),
      nextTomorrow: hasVisible(tomorrowPlan, "peloton"),
    },
  };
  return days.map(({ date, kneeStatus, plan }) => ({
    date,
    dayOfWeek: plan.info.dayOfWeek,
    isToday: date === today,
    kneeStatus,
    sessions: sessionViews(plan, ctx).map((view) => {
      if (!view.visible) return view;
      if (view.type !== "lift" && view.type !== "peloton") return view;
      const call = makeUpCall({
        type: view.type,
        completion: view.completion,
        date,
        today,
        weekStart: dates[0] ?? today,
        ...byType[view.type],
      });
      if (!call.eligible) return view;
      return {
        ...view,
        makeUp:
          view.type === "lift"
            ? {
                kind: "lift" as const,
                href: makeUpHref(view.id, date),
                warning: call.warning,
              }
            : { kind: "ride" as const, href: null, warning: call.warning },
      };
    }),
  }));
}

/**
 * Make-ups for the Today card, newest first: the latest lift and the latest
 * ride that can be made up today, and any ride make-up already set for today.
 */
function todayMakeUps(week: ProgramWeekDay[]): ProgramToday["makeUps"] {
  const out: ProgramToday["makeUps"] = [];
  const seen = new Set<string>();
  for (const day of [...week].reverse()) {
    for (const s of day.sessions) {
      if (s.rideMakeUpPending) {
        out.push({
          kind: "ride",
          sessionId: s.id,
          date: day.date,
          name: s.name,
          href: null,
          warning: null,
          pendingOn: s.rideMakeUpPending,
        });
        seen.add("ride");
      } else if (s.makeUp && !seen.has(s.makeUp.kind)) {
        out.push({
          kind: s.makeUp.kind,
          sessionId: s.id,
          date: day.date,
          name: s.name,
          href: s.makeUp.href,
          warning: s.makeUp.warning,
          pendingOn: null,
        });
        seen.add(s.makeUp.kind);
      }
    }
  }
  return out;
}

/** Today's program for the dashboard card. Null without an active program. */
export async function getProgramToday(): Promise<ProgramToday | null> {
  const ctx = await loadProgramContext();
  return ctx ? buildToday(ctx).view : null;
}

/**
 * Today's lift for /strength: the knee check state, and once it is in, the
 * combined plan with suggested leg loads. With `makeUp` (a session id and its
 * scheduled date) it loads that missed lift instead, when it is still
 * eligible (see makeUpCall); the saved lift links to it, which marks that
 * day done. Today's knee check gates both.
 */
export async function getStrengthProgramPlan(
  sessions: StrengthSession[],
  makeUp?: { sessionId: string; date: string } | null,
  block?: { sessionId: string; date: string } | null,
): Promise<StrengthProgramPlan | null> {
  const ctx = await loadProgramContext();
  if (!ctx) return null;
  const { view, plan } = buildToday(ctx);
  if (block) {
    const found = blockPlan(ctx, view, sessions, block);
    if (found) return found;
  }
  const target = makeUp
    ? view.week
        .find((d) => d.date === makeUp.date)
        ?.sessions.find((s) => s.id === makeUp.sessionId && s.makeUp)
    : null;
  const sourcePlan = target
    ? buildDayPlan(
        ctx.program,
        makeUp!.date,
        view.kneeStatus,
        ctx.settings,
        ctx.flagsOn(ctx.today),
      )
    : plan;
  const lift = target
    ? sourcePlan.sessions.find((s) => s.session.id === target.id)
    : plan.sessions.find((s) => s.session.sessionType === "lift" && s.visible);
  if (!lift) return null;
  const loggerPlan =
    view.kneeStatus == null
      ? null
      : buildLiftLoggerPlan({
          program: ctx.program,
          planned: lift,
          info: sourcePlan.info,
          readiness: view.kneeStatus,
          history: lastSetsByExercise(sessions),
          priorBlock: priorBlockSetsByExercise(
            ctx.program,
            sourcePlan.date,
            sessions,
          ),
          upper: upperFor(ctx.templates, lift.session.upperTemplateId),
          sleepAverageHours: ctx.sleepAverage,
          quadDrop: ctx.quadDrop,
          painRising: ctx.flagsOn(ctx.today).painRising != null,
          today: sourcePlan.date,
          settings: ctx.settings,
        });
  return {
    today: view,
    sessionId: lift.session.id,
    makeUp: target
      ? {
          date: makeUp!.date,
          name: target.name,
          warning: target.makeUp?.warning ?? null,
        }
      : null,
    plan:
      loggerPlan && target
        ? {
            ...loggerPlan,
            notes: [
              `Make-up for ${target.name}, scheduled ${makeUp!.date}.`,
              loggerPlan.notes,
            ]
              .filter(Boolean)
              .join("\n\n"),
          }
        : loggerPlan,
  };
}

/**
 * An arms block for the logger, from this week's list (logHref). No knee
 * check: it is upper body only. Null when it is not there to log.
 */
function blockPlan(
  ctx: ProgramContext,
  view: ProgramToday,
  sessions: StrengthSession[],
  block: { sessionId: string; date: string },
): StrengthProgramPlan | null {
  const target = view.week
    .find((d) => d.date === block.date)
    ?.sessions.find((s) => s.id === block.sessionId && s.logHref);
  if (!target) return null;
  const day = buildDayPlan(
    ctx.program,
    block.date,
    view.kneeStatus,
    ctx.settings,
    ctx.flagsOn(ctx.today),
  );
  const planned = day.sessions.find((s) => s.session.id === target.id);
  if (!planned) return null;
  const blockIds = new Set(
    ctx.program.sessions.filter(isLoggableBlock).map((s) => s.id),
  );
  return {
    today: view,
    sessionId: target.id,
    makeUp: null,
    block: { date: block.date, name: target.name },
    plan: buildBlockLoggerPlan({
      program: ctx.program,
      planned,
      info: day.info,
      sessions: sessions.filter(
        (s) => s.programSessionId != null && blockIds.has(s.programSessionId),
      ),
      sleepAverageHours: ctx.sleepAverage,
      today: block.date,
      settings: ctx.settings,
    }),
  };
}

/**
 * The logger plan for a saved program lift, as of the lift's own date (for
 * "Add remaining from plan" in edit mode). The linked program session is
 * planned on the day it was scheduled: the lift's date, or for a make-up the
 * last matching weekday on or before it, the date the make-up logger used.
 * Gates, deload and substitutes apply as of that date (from the gate rows as
 * stored now); readiness is the knee check of the lift's date. Load targets
 * come from history before this lift. Null when the program or the linked
 * lift session is gone.
 */
export async function getLinkedLiftPlan(
  lift: Pick<StrengthSession, "id" | "sessionDate" | "programSessionId">,
  sessions: StrengthSession[],
): Promise<LoggerPlan | null> {
  if (!lift.programSessionId) return null;
  const ctx = await loadProgramContext();
  if (!ctx) return null;
  const programSession = ctx.program.sessions.find(
    (s) => s.id === lift.programSessionId && s.sessionType === "lift",
  );
  if (!programSession) return null;
  const planDate = addDays(
    lift.sessionDate,
    -((dayOfWeekOf(lift.sessionDate) - programSession.dayOfWeek + 7) % 7),
  );
  const readiness = ctx.statusOn(lift.sessionDate);
  const day = buildDayPlan(
    ctx.program,
    planDate,
    readiness,
    ctx.settings,
    ctx.flagsOn(lift.sessionDate),
  );
  const planned = day.sessions.find((s) => s.session.id === programSession.id);
  if (!planned) return null;
  const before = sessions.filter(
    (s) => s.id !== lift.id && s.sessionDate <= lift.sessionDate,
  );
  return buildLiftLoggerPlan({
    program: ctx.program,
    planned,
    info: day.info,
    readiness,
    history: lastSetsByExercise(before),
    priorBlock: priorBlockSetsByExercise(ctx.program, planDate, before),
    upper: upperFor(ctx.templates, programSession.upperTemplateId),
    sleepAverageHours: ctx.sleepAverage,
    quadDrop: ctx.quadDrop,
    painRising: ctx.flagsOn(lift.sessionDate).painRising != null,
    today: lift.sessionDate,
    settings: ctx.settings,
  });
}

export async function getProgramPageData(): Promise<ProgramPageData> {
  const user = await requireCurrentUser();
  const { strengthService } = await createCoreServices();
  const firstToday = await zonedToday(user.id);
  const ctx = await loadProgramContext(addDays(firstToday, -7));

  if (!ctx) {
    return {
      program: null,
      today: null,
      week: [],
      milestones: [],
      hardSets: [],
      hardSetTarget: { min: 12, max: 16 },
      progress: [],
      gates: [],
    };
  }

  const { program, today, settings } = ctx;
  const currentWeek = programWeekInfo(program, today).week;
  const firstProgramWeek = Math.min(...program.blocks.map((b) => b.startWeek));
  const firstHardSetWeek = Math.max(
    firstProgramWeek,
    currentWeek - HARD_SET_WEEKS + 1,
  );

  const sessions = await strengthService.listByDateRange({
    userId: user.id,
    startDate: addDays(today, -HISTORY_DAYS),
    endDate: today,
    limit: 2000,
  });

  const { view: todayView } = buildToday(ctx);

  const index = legExerciseIndex(
    program.sessions
      .flatMap((s) => s.exercises)
      .filter((e) => e.blockPart === "legs"),
  );
  const hardSets = Array.from(
    { length: currentWeek - firstHardSetWeek + 1 },
    (_, i) => {
      const weekNumber = firstHardSetWeek + i;
      const range = weekDateRange(program.weekAnchorDate, weekNumber);
      return {
        week: weekNumber,
        start: range.start,
        count: weeklyHardLegSets(
          sessions,
          index,
          range,
          settings.hardSetMaxRir,
        ),
      };
    },
  );

  // Loaded leg lifts and isometrics in the current block, in session order.
  const block = programWeekInfo(program, today).block;
  const seen = new Set<string>();
  const progress = (block ? sessionsForBlock(program, block) : [])
    .filter((s) => s.sessionType === "lift")
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
    .flatMap((s) => s.exercises.filter((e) => e.blockPart === "legs"))
    .flatMap((ex) =>
      [ex.name, ex.substituteName]
        .filter((n): n is string => n != null)
        .map((name) => ({ name, ex })),
    )
    .filter(({ name, ex }) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return ex.measure === "force" || ex.loadKind !== "bodyweight";
    })
    .map(({ name, ex }) => ({
      name,
      perLeg: ex.sideMode === "per_leg",
      force: ex.measure === "force",
      points: exerciseProgress(sessions, name).slice(-PROGRESS_POINTS),
    }))
    .filter((p) => p.points.length > 0);

  return {
    program: {
      name: program.name,
      version: program.version,
      testDayUrl: program.testDayUrl,
      rules: settings.programRules
        .split("\n")
        .map((r) => r.trim())
        .filter(Boolean),
      rehabRules: rehabRulesFromNotes(program.notes),
      cardioRules: settings.cardioRules
        .split("\n")
        .map((r) => r.trim())
        .filter(Boolean),
    },
    today: todayView,
    week: todayView.week,
    milestones: programMilestones(program).map((m) => ({
      ...m,
      past: m.date <= today,
    })),
    hardSets,
    hardSetTarget: { min: settings.quadSetsMin, max: settings.quadSetsMax },
    progress,
    gates: program.gates,
  };
}

/** Gates and settings rows for the Settings page; empty without a program. */
export async function getProgramSettingsData() {
  const user = await requireCurrentUser();
  const { programService } = await createCoreServices();
  const [program, settings] = await Promise.all([
    programService.getActiveProgram(user.id),
    programService.listSettings(user.id),
  ]);
  return {
    gates: (program?.gates ?? []).filter((g) => !isSettingGate(g.gateKey)),
    settings,
  };
}
