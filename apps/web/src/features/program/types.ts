import type {
  FocusMetric,
  GalpinWeek,
  LiftWeekProgress,
  ReadinessCounts,
  SleepWeek,
  WeekAdherence,
  WalkJogAdvice,
  QuadDrop,
  KneeTestSummary,
  ExerciseProgressPoint,
  HardSetCount,
  LoggerPlan,
  PlannedExerciseStatus,
  PlannedRide,
  ProgramMilestone,
} from "@fitness-app/application";
import type {
  BlockPart,
  KneeCheck,
  KneeReadinessStatus,
  ProgramGate,
  ProgramSessionOutcome,
  ProgramSessionType,
  ProgramWeeklyCheckin,
} from "@fitness-app/domain";
import type { SessionCompletion } from "./helpers";

export type ProgramExerciseView = {
  name: string;
  part: BlockPart;
  status: PlannedExerciseStatus;
  lockedReason: string | null;
  /** "3 x 10–12 @ RIR 2", "3 x 20 s per leg", "5 x 5 s, peak N per leg". */
  prescription: string;
  /** One-line coaching cue. */
  cue: string | null;
  /** "A1", "A2"; null for straight sets. */
  superset: string | null;
};

export type ProgramSessionView = {
  id: string;
  type: ProgramSessionType;
  name: string;
  visible: boolean;
  hiddenReason: string | null;
  legBlockReplaced: boolean;
  ride: PlannedRide | null;
  /**
   * Counts toward the week's scheduled lifts and rides, and the Zone 2
   * minutes it adds to the week's target. Set on the server from the shared
   * program-week rules (`isScheduledSession`, `plannedZone2Minutes`), so the
   * dashboard and the weekly review count the same way.
   */
  scheduled: boolean;
  zone2Minutes: number | null;
  exercises: ProgramExerciseView[];
  upperTemplateName: string | null;
  /** Session structure (test day, golf, runs); rides use `ride`. */
  structure: string | null;
  isOptional: boolean;
  notes: string | null;
  /** Estimated minutes as it runs today; null when there is nothing to time. */
  estimatedMinutes: number | null;
  /** Lift session over the time target (85 min; Settings). */
  overBudget: boolean;
  /** The minutes come from logged set times, not the fixed budget. */
  estimateCalibrated?: boolean;
  /** Superset rule breaks (two barbells, two bench lifts); empty when none. */
  pairingWarnings?: string[];
  /** An explicit skip or red-flag stop logged for this date. */
  outcome: Pick<ProgramSessionOutcome, "outcome" | "reason"> | null;
  /** Done once logged (lifts and rides), else missed/today/planned. */
  completion: SessionCompletion;
  /** No log of its own (PT HEP, core, mobs, walk-jog...): marked done with a tap. */
  checkable: boolean;
  /** Tapped done for this date (or a walk-jog run or block sets logged). */
  checkedOff: boolean;
  /** Arms block: opens the set logger, today or a day already past this week. */
  logHref: string | null;
  /** Arms block: the strength session its sets were logged in. */
  blockLogId: string | null;
  /** Done by a lift logged on this later date (a make-up). */
  madeUpOn: string | null;
  /** A ride make-up set for this date with no ride yet: the date. */
  rideMakeUpPending: string | null;
  /**
   * Set on an earlier missed/skipped lift or ride this week that can be
   * made up today. Lifts open the logger (`href`); rides are set with
   * setRideMakeUpAction.
   */
  makeUp:
    | { kind: "lift"; href: string; warning: string | null }
    | { kind: "ride"; href: null; warning: string | null }
    | null;
};

export type ProgramHeader = {
  week: number;
  /** The next block and its first day. */
  nextBlock: { name: string; date: string } | null;
  blockName: string | null;
  repScheme: string | null;
  isDeload: boolean;
  weekStart: string;
  weekEnd: string;
};

export type ProgramToday = {
  today: string;
  header: ProgramHeader;
  kneeCheck: KneeCheck | null;
  kneeStatus: KneeReadinessStatus | null;
  /** v2.25 back-off flag lines (swelling, tendon); empty when none. */
  kneeFlags: string[];
  tendonFlag: boolean;
  swellingFlag: boolean;
  /** Running minutes this program week (logged runs + checked walk-jogs). */
  runMinutesThisWeek: number;
  sessions: ProgramSessionView[];
  hasLift: boolean;
  testDayUrl: string | null;
  kneeOffStreak: number;
  /** Knee-off streak at the setting: "go back one week on leg loads". */
  showGoBackWeek: boolean;
  redFlag: { name: string; phone: string | null };
  sleepAverageHours: number | null;
  sleepMinHours: number;
  /** Left quad crane-test drop past the setting: leg loads held. */
  quadDrop: QuadDrop | null;
  /** Next walk-jog, once the jog gate is cleared. */
  walkJog: WalkJogAdvice | null;
  /** Lift-day warm-up, items separated by "; " or numbered "1) ... 2) ...". */
  warmUp: string | null;
  gaitDrill: string | null;
  /** Budget minutes for the warm-up and gait drill (Settings). */
  warmUpMinutes?: number;
  gaitDrillMinutes?: number;
  /**
   * Today's "PT HEP (morning)" check-off (v2.26): ticking the warm-up ticks
   * the same row, so either one marks both. Null when no PT HEP runs today.
   */
  warmUpCheckoff?: { sessionId: string; checked: boolean } | null;
  /** Lift-day time target (85 min) the estimate warns past. */
  liftTargetMinutes?: number;
  /** Today's logged strength session, for the "View" link once done. */
  loggedLiftId: string | null;
  /** Lift and ride make-ups for today (see todayMakeUps). */
  makeUps: {
    kind: "lift" | "ride";
    sessionId: string;
    /** The missed session's scheduled date. */
    date: string;
    name: string;
    /** Lifts: the logger link. */
    href: string | null;
    warning: string | null;
    /** Rides: set for this day, waiting on a ride. */
    pendingOn: string | null;
  }[];
  /** The program week holding today, Monday to Sunday. */
  week: ProgramWeekDay[];
  /** Morning soreness tap and what it means for today's lift. */
  soreness: { level: number | null; guidance: string | null };
  /** Fitness test battery week: today's step (null on the rest days). */
  testWeek: { label: string | null } | null;
  /** First week of the month: retest the area furthest from its target. */
  retest: { label: string; pctOfTarget: number } | null;
  /**
   * Morning cold plunge, saved on the day's recovery row. Program v2.23:
   * Tue/Thu/Sat/Sun only; liftDay = Mon/Wed/Fri or a day with a logged lift.
   */
  coldPlunge: { done: boolean; liftDay: boolean };
  /** Days since the last lift when it is a break (5+), else null; atLeast = none in the lookback. */
  liftBreak: { days: number; atLeast: boolean } | null;
};

export type ProgramWeekDay = {
  date: string;
  dayOfWeek: number;
  isToday: boolean;
  kneeStatus: KneeReadinessStatus | null;
  sessions: ProgramSessionView[];
};

export type ExerciseProgressView = {
  name: string;
  perLeg: boolean;
  force: boolean;
  points: ExerciseProgressPoint[];
};

export type ProgramPageData = {
  program: {
    name: string;
    version: string | null;
    testDayUrl: string | null;
    /** The program's global rules, one per line. */
    rules: string[];
    /** "Rehab rules" from the program notes (read-only), null when none. */
    rehabRules: { heading: string; rules: string[] } | null;
    /** Cardio fallback rules (Settings › Cardio), shown on the week. */
    cardioRules: string[];
  } | null;
  today: ProgramToday | null;
  week: ProgramWeekDay[];
  milestones: (ProgramMilestone & { past: boolean })[];
  hardSets: { week: number; start: string; count: HardSetCount }[];
  hardSetTarget: { min: number; max: number };
  progress: ExerciseProgressView[];
  gates: ProgramGate[];
};

export type StrengthProgramPlan = {
  today: ProgramToday;
  /** Today's lift session, or the missed one being made up (skip, red flag and the saved lift's link). */
  sessionId: string;
  /** Making up a missed lift: its scheduled date and name; null for today's lift. */
  makeUp: { date: string; name: string; warning: string | null } | null;
  /** Logging an arms block instead of a lift: its scheduled date and name. */
  block?: { date: string; name: string } | null;
  /** Null until the knee check is in, or when today has no lift. */
  plan: LoggerPlan | null;
};

export type ProgramActionState = {
  saved?: boolean;
  error?: string;
  /** Saved, with a caution (e.g. a cold plunge logged on a lift day). */
  warning?: string;
  fieldErrors?: Record<string, string>;
};

export type AdherenceSnapshot = {
  adherence: WeekAdherence;
  liftStreakWeeks: number;
  romStreakDays: number;
  /** Leg sessions short two completed weeks running. */
  executionBanner: boolean;
  /** 7-day weight average rising too fast. */
  surplusBanner: boolean;
  waistDue: boolean;
  lastWaistOn: string | null;
  /** No ACL-RSI score in the last 30 days. */
  aclRsiDue: boolean;
  /** v2.28 monthly knee battery items with no result in 30 days. */
  testsDue: string[];
  /** v2.28 one-line week scoreboard (lifts and rides come from adherence). */
  weekLine: {
    /** 0 on the program week's first day. */
    dayIndex: number;
    runs: number;
    stepsAvg: number | null;
    weightAvgLb: number | null;
    weightChangeLb: number | null;
  };
};

export type WeeklyReviewData = {
  week: number;
  currentWeek: number;
  firstWeek: number;
  weekStart: string;
  weekEnd: string;
  blockName: string | null;
  nextBlock: { name: string; date: string } | null;
  adherence: WeekAdherence;
  liftStreakWeeks: number;
  romStreakDays: number;
  readiness: ReadinessCounts;
  /** Running minutes in the week (logged runs + checked walk-jogs). */
  runMinutes: number;
  lifts: LiftWeekProgress[];
  quadSets: { done: number; min: number; max: number };
  weight: { sevenDayAvgLb: number | null; weekOverWeekLb: number | null };
  sleep: SleepWeek;
  quadLsiPct: number | null;
  walkingAsymmetryPct: number | null;
  focus: FocusMetric | null;
  checkin: ProgramWeeklyCheckin | null;
  trend: {
    week: number;
    quadLsiPct: number | null;
    walkingAsymmetryPct: number | null;
  }[];
  /** PT Tracker knee tests as of the week's end (quad LSI 90° / 60°, H:Q, walking, the quad-drop hold). */
  knee: KneeTestSummary;
  /** Newest synced crane test, any week; null until the PT Tracker has synced. */
  kneeAsOf: string | null;
  targets: {
    lsi: number[];
    asymmetry: number;
    sleepH: number;
  };
  surplusBanner: boolean;
  /** 5-4-3-2-1, conditioning minutes, HR recovery, snacks (program v2.23). */
  galpin: GalpinWeek;
  /** Hard single-leg sets per side this week. */
  perLeg: { left: number; right: number };
  summaryText: string;
};
