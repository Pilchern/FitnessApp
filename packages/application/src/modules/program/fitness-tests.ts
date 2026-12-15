import type {
  FitnessTest,
  IsoDate,
  ProgramGate,
  TrainingProgram,
} from "@fitness-app/domain";
import { addDays, daysBetween, isGateCleared } from "./program-calendar";

/**
 * General fitness tests (program v2.22, Galpin additions): what each test
 * is, its unit, its floor and target, and how a logged value scores.
 * Values live in fitness_tests; FFMI comes from the latest DEXA scan.
 */

/** red: below the floor (or a red flag). amber: between floor and target. green: at or over target. */
export type TestTone = "red" | "amber" | "green" | "none";

export type FitnessTestDef = {
  key: string;
  label: string;
  unit: string;
  sided: boolean;
  /** Below this is red; null = no floor (amber until the target). */
  floor: number | null;
  /** Null = baseline only (no target yet). */
  target: number | null;
  /** Which step of the test week order it belongs to. */
  battery: "body" | "grip" | "core" | "bike" | "other";
};

export const FITNESS_TEST_DEFS: FitnessTestDef[] = [
  {
    key: "grip_kg",
    label: "Grip",
    unit: "kg",
    sided: true,
    floor: 40,
    target: 60,
    battery: "grip",
  },
  {
    key: "dead_hang_s",
    label: "Dead hang",
    unit: "s",
    sided: false,
    floor: 30,
    target: 60,
    battery: "grip",
  },
  {
    // v2.28: longevity battery. Eyes closed, hands on hips, best of 2.
    key: "sl_balance_eyes_closed_s",
    label: "Single-leg balance, eyes closed",
    unit: "s",
    sided: true,
    floor: 10,
    target: 30,
    battery: "other",
  },
  {
    key: "pushups_max",
    label: "Push-ups (max, full)",
    unit: "reps",
    sided: false,
    floor: 10,
    target: 25,
    battery: "core",
  },
  {
    key: "front_plank_s",
    label: "Front plank",
    unit: "s",
    sided: false,
    floor: null,
    target: 60,
    battery: "core",
  },
  {
    key: "side_plank_s",
    label: "Side plank",
    unit: "s",
    sided: true,
    floor: null,
    target: 45,
    battery: "core",
  },
  {
    key: "bike_10min_distance",
    label: "Bike 10-min distance",
    unit: "mi",
    sided: false,
    floor: null,
    target: null,
    battery: "bike",
  },
  {
    key: "nasal_steady_state_min",
    label: "Nasal steady state",
    unit: "min",
    sided: false,
    floor: null,
    target: 20,
    battery: "bike",
  },
];

/** Bike test raw values logged with the distance; recovery is computed. */
export const BIKE_TEST_HR_KEYS = {
  maxHr: "bike_10min_max_hr",
  avgHr: "bike_10min_avg_hr",
  plus1: "bike_10min_hr_plus_1min",
  plus2: "bike_10min_hr_plus_2min",
} as const;

/** Heart rate drop targets after the bike test, bpm. */
export const HR_RECOVERY_TARGETS = { oneMin: 30, twoMin: 60 } as const;

/** Movement screen: each pattern scored 0, 1 or 3. */
export const MOVEMENT_PATTERNS = ["hinge", "push", "pull", "squat"] as const;
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];
export const movementTestKey = (p: MovementPattern) => `movement_${p}`;

export const FFMI_TARGET = 20;
export const FFMI_FLAG = 17;
/** Grip: flag when L and R differ by more than this share of the stronger hand. */
export const GRIP_ASYMMETRY_FLAG = 0.1;

/** Placeholders shown but not loggable until their gate clears. */
export const GATED_TEST_PLACEHOLDERS: {
  key: string;
  label: string;
  target: string;
  gateKey: string;
}[] = [
  {
    key: "broad_jump",
    label: "Broad jump",
    target: ">= height",
    gateKey: "plyo_double",
  },
  {
    key: "vertical_in",
    label: "Vertical jump",
    target: "~24 in",
    gateKey: "plyo_double",
  },
  {
    key: "leg_ext_1rm",
    label: "Leg extension 1RM",
    target: "~bodyweight",
    gateKey: "rts",
  },
  {
    key: "goblet_bottom_hold",
    label: "Goblet squat bottom hold",
    target: "hold",
    gateKey: "depth_past_90",
  },
];

/** The latest value of a test (one side, or the unsided value); highest trial that day. */
export function latestTest(
  tests: FitnessTest[],
  testType: string,
  side: "L" | "R" | null = null,
): FitnessTest | null {
  let best: FitnessTest | null = null;
  for (const t of tests) {
    if (t.testType !== testType || t.side !== side) continue;
    if (
      !best ||
      t.testDate > best.testDate ||
      (t.testDate === best.testDate && t.value > best.value)
    ) {
      best = t;
    }
  }
  return best;
}

export function toneFor(
  value: number | null,
  floor: number | null,
  target: number | null,
): TestTone {
  if (value == null || target == null) return "none";
  if (value >= target) return "green";
  if (floor != null && value < floor) return "red";
  return "amber";
}

export type FitnessTestRow = {
  key: string;
  label: string;
  unit: string;
  /** "L 52 / R 58", "45", or null when never tested. */
  display: string | null;
  /** Lowest value of the row (the weaker side) for % of target. */
  value: number | null;
  target: number | null;
  floor: number | null;
  tone: TestTone;
  testDate: IsoDate | null;
  /** Share of target reached (0-1+); null without a target or value. */
  pctOfTarget: number | null;
  flag: string | null;
};

function round(n: number, places = 1) {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

function defRow(tests: FitnessTest[], def: FitnessTestDef): FitnessTestRow {
  const sides: ("L" | "R" | null)[] = def.sided ? ["L", "R"] : [null];
  const latest = sides.map((side) => latestTest(tests, def.key, side));
  const values = latest.map((t) => t?.value ?? null);
  const present = values.filter((v): v is number => v != null);
  const value = present.length > 0 ? Math.min(...present) : null;
  const dates = latest
    .map((t) => t?.testDate ?? null)
    .filter((d): d is IsoDate => d != null)
    .sort();
  let flag: string | null = null;
  if (def.key === "grip_kg" && present.length === 2) {
    const [l, r] = values as [number, number];
    const diff = Math.abs(l - r) / Math.max(l, r);
    if (diff > GRIP_ASYMMETRY_FLAG) {
      flag = `L/R differ ${Math.round(diff * 100)}% (flag over 10%)`;
    }
  }
  if (def.key === "pushups_max" && value != null && value < (def.floor ?? 0)) {
    flag = "Red flag: under 10 push-ups";
  }
  return {
    key: def.key,
    label: def.label,
    unit: def.unit,
    display:
      present.length === 0
        ? null
        : def.sided
          ? sides
              .map(
                (s, i) =>
                  `${s} ${values[i] == null ? "–" : round(values[i] as number)}`,
              )
              .join(" / ")
          : String(round(value as number)),
    value,
    target: def.target,
    floor: def.floor,
    tone: toneFor(value, def.floor, def.target),
    // Not .at(-1): Safari 12 (the gym iPad) has no Array.prototype.at.
    testDate: dates.length > 0 ? (dates[dates.length - 1] as IsoDate) : null,
    pctOfTarget:
      value != null && def.target != null && def.target > 0
        ? value / def.target
        : null,
    flag,
  };
}

/** Heart rate recovery rows from the latest bike test (max HR minus HR at +1 / +2 min). */
function recoveryRows(tests: FitnessTest[]): FitnessTestRow[] {
  const max = latestTest(tests, BIKE_TEST_HR_KEYS.maxHr);
  const rows: FitnessTestRow[] = [];
  for (const [key, label, plusKey, target] of [
    [
      "hr_recovery_1min",
      "HR recovery, 1 min",
      BIKE_TEST_HR_KEYS.plus1,
      HR_RECOVERY_TARGETS.oneMin,
    ],
    [
      "hr_recovery_2min",
      "HR recovery, 2 min",
      BIKE_TEST_HR_KEYS.plus2,
      HR_RECOVERY_TARGETS.twoMin,
    ],
  ] as const) {
    const plus = latestTest(tests, plusKey);
    const drop =
      max && plus && plus.testDate === max.testDate
        ? max.value - plus.value
        : null;
    rows.push({
      key,
      label,
      unit: "bpm drop",
      display: drop == null ? null : `-${round(drop, 0)}`,
      value: drop,
      target,
      floor: null,
      tone: toneFor(drop, null, target),
      testDate: drop == null ? null : (max?.testDate ?? null),
      pctOfTarget: drop == null ? null : drop / target,
      flag: null,
    });
  }
  return rows;
}

function movementRows(tests: FitnessTest[]): FitnessTestRow[] {
  return MOVEMENT_PATTERNS.map((p) => {
    const t = latestTest(tests, movementTestKey(p));
    const v = t?.value ?? null;
    return {
      key: movementTestKey(p),
      label: `Movement: ${p}`,
      unit: "0/1/3",
      display: v == null ? null : String(v),
      value: v,
      target: 3,
      floor: 1,
      tone: v == null ? "none" : v >= 3 ? "green" : v >= 1 ? "amber" : "red",
      testDate: t?.testDate ?? null,
      pctOfTarget: v == null ? null : v / 3,
      flag: t?.notes ? `Video: ${t.notes}` : null,
    };
  });
}

/** DEXA inputs for FFMI: fat-free mass = lean + bone mineral content. */
export type FfmiScan = {
  scanDate: IsoDate;
  leanLb: number | null;
  bmcLb: number | null;
  heightIn: number | null;
};

const LB_TO_KG = 0.45359237;
const IN_TO_M = 0.0254;

/** FFMI (kg/m²) from a DEXA scan; null without lean mass or height. */
export function ffmiFromScan(scan: FfmiScan | null): number | null {
  if (!scan || scan.leanLb == null || !scan.heightIn) return null;
  const kg = (scan.leanLb + (scan.bmcLb ?? 0)) * LB_TO_KG;
  const m = scan.heightIn * IN_TO_M;
  return round(kg / (m * m), 2);
}

function ffmiRow(scan: FfmiScan | null): FitnessTestRow {
  const v = ffmiFromScan(scan);
  return {
    key: "ffmi",
    label: "FFMI (DEXA lean + BMC)",
    unit: "kg/m²",
    display: v == null ? null : String(v),
    value: v,
    target: FFMI_TARGET,
    floor: FFMI_FLAG,
    tone: toneFor(v, FFMI_FLAG, FFMI_TARGET),
    testDate: v == null ? null : (scan?.scanDate ?? null),
    pctOfTarget: v == null ? null : v / FFMI_TARGET,
    flag: v != null && v < FFMI_FLAG ? "Under 17" : null,
  };
}

/** Synced daily values the battery reads (Apple Watch). */
export type FitnessDailyMetric = {
  date: IsoDate;
  restingHeartRate: number | null;
  vo2Max: number | null;
};

/** Resting HR: green under 60, red at 70 or more [inferred floor]. */
export const RESTING_HR_TARGET = 60;
export const RESTING_HR_FLAG = 70;
/** Days in the resting HR median. */
export const RESTING_HR_MEDIAN_DAYS = 7;
/** Apple Watch VO2max estimate, ml/kg/min. */
export const VO2MAX_FLOOR = 35;
export const VO2MAX_TARGET = 50;

/** Median resting HR over the last 7 synced days (lower is better). */
function restingHrRow(daily: FitnessDailyMetric[]): FitnessTestRow {
  const recent = daily
    .filter((d) => d.restingHeartRate != null && d.restingHeartRate > 0)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, RESTING_HR_MEDIAN_DAYS);
  const values = recent
    .map((d) => d.restingHeartRate as number)
    .sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  const median =
    values.length === 0
      ? null
      : values.length % 2
        ? (values[mid] as number)
        : ((values[mid - 1] as number) + (values[mid] as number)) / 2;
  const tone: TestTone =
    median == null
      ? "none"
      : median < RESTING_HR_TARGET
        ? "green"
        : median >= RESTING_HR_FLAG
          ? "red"
          : "amber";
  return {
    key: "resting_hr",
    label: `Resting HR (${RESTING_HR_MEDIAN_DAYS}-day median, Watch)`,
    unit: "bpm, under",
    display: median == null ? null : String(round(median, 0)),
    value: median,
    target: RESTING_HR_TARGET,
    floor: null,
    tone,
    testDate: recent[0]?.date ?? null,
    // Lower is better: the share is target / value.
    pctOfTarget: median == null ? null : RESTING_HR_TARGET / median,
    flag: null,
  };
}

/** Latest Apple Watch VO2max estimate. */
function vo2MaxRow(daily: FitnessDailyMetric[]): FitnessTestRow {
  const last = daily
    .filter((d) => d.vo2Max != null && d.vo2Max > 0)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const v = last?.vo2Max ?? null;
  return {
    key: "vo2max_watch",
    label: "VO2max (Apple Watch estimate)",
    unit: "ml/kg/min",
    display: v == null ? null : String(round(v, 1)),
    value: v,
    target: VO2MAX_TARGET,
    floor: VO2MAX_FLOOR,
    tone: toneFor(v, VO2MAX_FLOOR, VO2MAX_TARGET),
    testDate: last?.date ?? null,
    pctOfTarget: v == null ? null : v / VO2MAX_TARGET,
    flag: null,
  };
}

/** Every scored row, in battery order. */
export function evaluateFitnessTests(input: {
  tests: FitnessTest[];
  scan: FfmiScan | null;
  /** Synced resting HR and VO2max (program v2.23); omit to leave them out. */
  daily?: FitnessDailyMetric[];
}): FitnessTestRow[] {
  const byKey = new Map(FITNESS_TEST_DEFS.map((d) => [d.key, d]));
  const def = (k: string) =>
    defRow(input.tests, byKey.get(k) as FitnessTestDef);
  return [
    ffmiRow(input.scan),
    ...movementRows(input.tests),
    def("grip_kg"),
    def("dead_hang_s"),
    def("sl_balance_eyes_closed_s"),
    def("pushups_max"),
    def("front_plank_s"),
    def("side_plank_s"),
    def("bike_10min_distance"),
    ...recoveryRows(input.tests),
    def("nasal_steady_state_min"),
    ...(input.daily ? [restingHrRow(input.daily), vo2MaxRow(input.daily)] : []),
  ];
}

const SYNCED_ROW_KEYS = new Set(["ffmi", "resting_hr", "vo2max_watch"]);

/** The tested area furthest from its target (lowest share), for the monthly retest. */
export function weakestTest(rows: FitnessTestRow[]): FitnessTestRow | null {
  let worst: FitnessTestRow | null = null;
  for (const r of rows) {
    // FFMI and the synced Watch rows are not retested by hand.
    if (r.pctOfTarget == null || SYNCED_ROW_KEYS.has(r.key)) continue;
    if (!worst || r.pctOfTarget < (worst.pctOfTarget as number)) worst = r;
  }
  return worst;
}

export type GatedPlaceholder = (typeof GATED_TEST_PLACEHOLDERS)[number] & {
  gateLabel: string;
  gateCleared: boolean;
};

export function gatedPlaceholders(
  gates: Pick<ProgramGate, "gateKey" | "clearedOn" | "label">[],
  date: IsoDate,
): GatedPlaceholder[] {
  return GATED_TEST_PLACEHOLDERS.map((p) => ({
    ...p,
    gateLabel: gates.find((g) => g.gateKey === p.gateKey)?.label ?? p.gateKey,
    gateCleared: isGateCleared(gates, p.gateKey, date),
  }));
}

// Push-ups in the core session ---------------------------------------------------

export const PUSHUP_EXERCISE_NAME = "Push-Up";
/** Target starts at test max minus this. */
export const PUSHUP_START_OFFSET = 2;
/** Cap: test max plus this until a retest. */
export const PUSHUP_CAP_OVER_MAX = 10;

/**
 * Push-up target for `date`: latest max - 2, +1 a week since that test,
 * capped at max + 10. Null before the first test.
 */
export function pushupTarget(
  tests: FitnessTest[],
  date: IsoDate,
): number | null {
  const last = latestTest(
    tests.filter((t) => t.testDate <= date),
    "pushups_max",
  );
  if (!last) return null;
  const weeks = Math.max(0, Math.floor(daysBetween(last.testDate, date) / 7));
  return Math.max(
    1,
    Math.min(
      last.value - PUSHUP_START_OFFSET + weeks,
      last.value + PUSHUP_CAP_OVER_MAX,
    ),
  );
}

/** The program with the core push-up rows set to today's target (unchanged without a test). */
export function withPushupTarget(
  program: TrainingProgram,
  tests: FitnessTest[],
  date: IsoDate,
): TrainingProgram {
  const target = pushupTarget(tests, date);
  if (target == null) return program;
  return {
    ...program,
    sessions: program.sessions.map((s) =>
      s.exercises.some((e) => e.name === PUSHUP_EXERCISE_NAME)
        ? {
            ...s,
            exercises: s.exercises.map((e) =>
              e.name === PUSHUP_EXERCISE_NAME
                ? { ...e, repsMin: target, repsMax: target }
                : e,
            ),
          }
        : s,
    ),
  };
}

// Test week ------------------------------------------------------------------------

/** Day-by-day order of the battery week (Monday = 0). */
export const TEST_WEEK_ORDER: { dayIndex: number; label: string }[] = [
  {
    dayIndex: 0,
    label:
      "Body comp (weigh-in; DEXA if booked) + film the movement screen (hinge, push, pull, squat; protocol on Tests)",
  },
  {
    dayIndex: 1,
    label:
      "Grip (L and R, best of 3) + dead hang + single-leg balance, eyes closed (L and R, best of 2)",
  },
  { dayIndex: 2, label: "Push-ups (max, full) + front and side planks" },
  {
    dayIndex: 3,
    label: "Bike test: 10-min max distance; log max HR and HR at +1 and +2 min",
  },
];

/** Monday dates from the setting "2026-12-21, 2027-06-21"; bad entries drop out. */
export function parseTestWeeks(text: string): IsoDate[] {
  return text.split(/[,\s]+/).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
}

/** Today's battery step when `date` is in a test week; null otherwise. */
export function testWeekStep(
  weekStarts: IsoDate[],
  date: IsoDate,
): { weekStart: IsoDate; label: string | null } | null {
  for (const start of weekStarts) {
    const d = daysBetween(start, date);
    if (d >= 0 && d < 7) {
      return {
        weekStart: start,
        label: TEST_WEEK_ORDER.find((s) => s.dayIndex === d)?.label ?? null,
      };
    }
  }
  return null;
}

/** First 7 days of the month and not a test week: time to retest the weakest area. */
export function isMonthlyRetestWindow(weekStarts: IsoDate[], date: IsoDate) {
  return (
    Number(date.slice(8, 10)) <= 7 && testWeekStep(weekStarts, date) == null
  );
}

/** How far back the tests page and Today read fitness tests. */
export const FITNESS_TEST_LOOKBACK_DAYS = 800;
export const fitnessTestLookbackStart = (today: IsoDate) =>
  addDays(today, -FITNESS_TEST_LOOKBACK_DAYS);

// Entry form -> rows ---------------------------------------------------------------

/** One loggable field of the entry form. */
export type FitnessTestField = {
  /** Form field name. */
  name: string;
  testType: string;
  side: "L" | "R" | null;
  unit: string;
  label: string;
  min: number;
  max: number;
  /** Integer only (reps, bpm, movement score). */
  integer: boolean;
};

const field = (
  testType: string,
  unit: string,
  label: string,
  min: number,
  max: number,
  integer = false,
  side: "L" | "R" | null = null,
): FitnessTestField => ({
  name: side ? `${testType}_${side}` : testType,
  testType,
  side,
  unit,
  label,
  min,
  max,
  integer,
});

export const FITNESS_TEST_FIELDS: FitnessTestField[] = [
  field("grip_kg", "kg", "Grip L (kg)", 1, 150, false, "L"),
  field("grip_kg", "kg", "Grip R (kg)", 1, 150, false, "R"),
  field("dead_hang_s", "s", "Dead hang (s)", 1, 600),
  field(
    "sl_balance_eyes_closed_s",
    "s",
    "SL balance eyes closed L (s)",
    0,
    300,
    false,
    "L",
  ),
  field(
    "sl_balance_eyes_closed_s",
    "s",
    "SL balance eyes closed R (s)",
    0,
    300,
    false,
    "R",
  ),
  field("pushups_max", "reps", "Push-ups, max (full)", 0, 200, true),
  field("front_plank_s", "s", "Front plank (s)", 1, 900),
  field("side_plank_s", "s", "Side plank L (s)", 1, 900, false, "L"),
  field("side_plank_s", "s", "Side plank R (s)", 1, 900, false, "R"),
  field("bike_10min_distance", "mi", "Bike 10-min distance (mi)", 0.5, 10),
  field(BIKE_TEST_HR_KEYS.avgHr, "bpm", "Bike test avg HR", 60, 230, true),
  field(BIKE_TEST_HR_KEYS.maxHr, "bpm", "Bike test max HR", 60, 230, true),
  field(BIKE_TEST_HR_KEYS.plus1, "bpm", "HR at +1 min", 40, 230, true),
  field(BIKE_TEST_HR_KEYS.plus2, "bpm", "HR at +2 min", 40, 230, true),
  field("nasal_steady_state_min", "min", "Nasal steady state (min)", 1, 240),
  ...MOVEMENT_PATTERNS.map((p) =>
    field(movementTestKey(p), "score", `Movement: ${p} (0/1/3)`, 0, 3, true),
  ),
];

export type FitnessTestRowInput = {
  testDate: IsoDate;
  testType: string;
  side: "L" | "R" | null;
  value: number;
  unit: string;
  repIndex: number;
  notes: string | null;
};

/**
 * Rows for one entry: each filled field becomes a row; blank fields are
 * left alone (the test types they belong to are not replaced). Movement
 * scores must be 0, 1 or 3; the video link rides on each movement row.
 */
export function fitnessTestEntryRows(entry: {
  testDate: IsoDate;
  values: Record<string, number | null>;
  movementVideo?: string | null;
}): { rows: FitnessTestRowInput[]; replaceTypes: string[]; errors: string[] } {
  const rows: FitnessTestRowInput[] = [];
  const errors: string[] = [];
  for (const f of FITNESS_TEST_FIELDS) {
    const v = entry.values[f.name];
    if (v == null) continue;
    if (!Number.isFinite(v) || v < f.min || v > f.max) {
      errors.push(`${f.label}: ${f.min} to ${f.max}.`);
      continue;
    }
    if (f.integer && !Number.isInteger(v)) {
      errors.push(`${f.label}: whole numbers only.`);
      continue;
    }
    const movement = f.testType.startsWith("movement_");
    if (movement && v === 2) {
      errors.push(`${f.label}: score 0, 1 or 3.`);
      continue;
    }
    rows.push({
      testDate: entry.testDate,
      testType: f.testType,
      side: f.side,
      value: v,
      unit: f.unit,
      repIndex: 1,
      notes: movement ? entry.movementVideo?.trim() || null : null,
    });
  }
  return {
    rows,
    replaceTypes: [...new Set(rows.map((r) => r.testType))],
    errors,
  };
}
