import type {
  ExerciseMeasure,
  ProgramExerciseCategory,
  ProgramSessionType,
  SideMode,
} from "@fitness-app/domain";
import { isPlannedToday, type PlannedSession } from "./program-plan";
import {
  DEFAULT_PROGRAM_SETTINGS,
  type ProgramSettings,
} from "./program-settings";

type BudgetSettings = Pick<
  ProgramSettings,
  | "sessionWarmUpMinutes"
  | "sessionGaitDrillMinutes"
  | "sessionTransitionMinutes"
  | "setWorkSeconds"
  | "plyoWorkSeconds"
  | "restMainSeconds"
  | "restPairSeconds"
  | "restAccessorySeconds"
  | "restPlyoSeconds"
  | "liftSessionMaxMinutes"
> &
  Partial<Pick<ProgramSettings, "liftSessionTargetMinutes">>;

/** What the time budget and the rest timer need to know about one item. */
export type BudgetItem = {
  name: string;
  sets: number;
  /** Per-leg work: extra left-only sets (one side each). */
  leftExtraSets?: number;
  measure: ExerciseMeasure;
  sideMode: SideMode;
  category: ProgramExerciseCategory | null;
  secondsTarget: number | null;
  /** Superset letter; null = straight sets. */
  supersetGroup: string | null;
  supersetOrder: number | null;
  /** The row's RIR target; null = RIR not logged (plyos, Nordics). */
  rirTarget?: number | null;
  /** Floor on rest between sets (Block 3 compounds: 180 s). */
  restSecondsMin?: number | null;
  /** legs: knee work (the logger offers the knee pain field). */
  part?: "legs" | "upper";
};

/** "A1", "A2"; null outside a superset. */
export function supersetLabel(
  item: Pick<BudgetItem, "supersetGroup" | "supersetOrder">,
) {
  if (!item.supersetGroup) return null;
  return `${item.supersetGroup}${item.supersetOrder ?? ""}`;
}

/** Rest after a straight set: main 150 s, plyo 60 s, everything else 60 s. */
export function restSecondsFor(
  category: ProgramExerciseCategory | null,
  settings: BudgetSettings = DEFAULT_PROGRAM_SETTINGS,
) {
  if (category === "main") return settings.restMainSeconds;
  if (category === "plyo") return settings.restPlyoSeconds;
  return settings.restAccessorySeconds;
}

/** Straight-set rest: the Settings rest, raised to the row's floor. */
function straightRest(item: BudgetItem, settings: BudgetSettings) {
  return Math.max(
    restSecondsFor(item.category, settings),
    item.restSecondsMin ?? 0,
  );
}

/**
 * Rest at the end of a superset round: the pair rest, raised so the time
 * from one heavy set to the next (partners' work included) meets the
 * highest floor in the group. The partner fills the gap.
 */
function pairRest(group: BudgetItem[], settings: BudgetSettings) {
  let rest = settings.restPairSeconds;
  for (const item of group) {
    const floor = item.restSecondsMin ?? 0;
    if (floor <= 0) continue;
    const partnerWork = group
      .filter((g) => g !== item)
      .reduce((sum, g) => sum + sides(g) * workSeconds(g, settings), 0);
    rest = Math.max(rest, floor - partnerWork);
  }
  return rest;
}

function sides(item: Pick<BudgetItem, "sideMode">) {
  return item.sideMode === "bilateral" ? 1 : 2;
}

/**
 * One side of one set: the hold time for timed and isometric work, about
 * 15 s for a plyo set (a few contacts), else 40 s.
 */
function workSeconds(item: BudgetItem, settings: BudgetSettings) {
  if (
    (item.measure === "time" || item.measure === "force") &&
    item.secondsTarget != null &&
    item.secondsTarget > 0
  ) {
    return item.secondsTarget;
  }
  if (item.category === "plyo") return settings.plyoWorkSeconds;
  return settings.setWorkSeconds;
}

/**
 * Items in session order, grouped: a superset is the run of items sharing a
 * letter (only those planned today), anything else stands alone. A
 * "superset" with one item left (its partner gated off) is a straight set.
 */
export function groupItems<T extends BudgetItem>(items: T[]): T[][] {
  const groups: T[][] = [];
  const byLetter = new Map<string, T[]>();
  for (const item of items) {
    if (item.supersetGroup) {
      const existing = byLetter.get(item.supersetGroup);
      if (existing) {
        existing.push(item);
        continue;
      }
      const group = [item];
      byLetter.set(item.supersetGroup, group);
      groups.push(group);
    } else {
      groups.push([item]);
    }
  }
  return groups.map((g) =>
    [...g].sort((a, b) => (a.supersetOrder ?? 0) - (b.supersetOrder ?? 0)),
  );
}

/** Seconds of work and rest for a list of items (no warm-up or transitions). */
export function workingSeconds(
  items: BudgetItem[],
  settings: BudgetSettings = DEFAULT_PROGRAM_SETTINGS,
) {
  let total = 0;
  for (const group of groupItems(items.filter((i) => i.sets > 0))) {
    if (group.length === 1) {
      const item = group[0] as BudgetItem;
      total +=
        item.sets *
          (sides(item) * workSeconds(item, settings) +
            straightRest(item, settings)) +
        (item.leftExtraSets ?? 0) *
          (workSeconds(item, settings) + straightRest(item, settings));
      continue;
    }
    const rounds = Math.max(...group.map((i) => i.sets));
    const roundRest = pairRest(group, settings);
    for (let round = 1; round <= rounds; round += 1) {
      for (const item of group) {
        if (item.sets >= round) {
          total += sides(item) * workSeconds(item, settings);
        }
      }
      total += roundRest;
    }
    // Extra left sets inside a superset: one side, then the pair rest.
    for (const item of group) {
      total +=
        (item.leftExtraSets ?? 0) *
        (workSeconds(item, settings) + settings.restPairSeconds);
    }
  }
  return total;
}

export type SessionEstimate = {
  minutes: number;
  /** Lift sessions over the target (85 min; the hard stop is the max). */
  overBudget: boolean;
  /** True when the minutes come from logged set times (v2.26). */
  calibrated?: boolean;
};

/**
 * Set times measured from the logger's tick times (v2.26). One "set row" is
 * one logged set: a per-leg set is two rows (left, right), a left-only extra
 * set one. The seconds per row take in the work, the rest and the walk to
 * the next station, so transitions are not added on top.
 */
export type SetTimeCalibration = {
  /** Seconds per lift set row (session fit). */
  liftSetSeconds: number;
  /** Seconds per plyo set row (session fit). */
  plyoSetSeconds: number;
  /** Clean sessions the fit used. */
  sessions: number;
  /** Median gap between ticks, by kind (for the report; null = no data). */
  medians: {
    straight: number | null;
    superset: number | null;
    plyo: number | null;
  };
};

/** Ticks this close together are one tap (left and right ticked at once). */
const SAME_TAP_SECONDS = 5;
/** Gaps longer than this are a pause, not a set: a new sitting starts. */
const PAUSE_SECONDS = 10 * 60;
/** A sitting shorter than this is sets stamped together by a later edit. */
const MIN_SITTING_SECONDS = 60;

type CalibrationSet = {
  exerciseName: string;
  completedAt?: string | null;
  isWarmup: boolean;
};

type SetKind = "straight" | "superset" | "plyo";

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/**
 * Fits seconds per lift row and per plyo row from the logged lifts in the
 * last `timeCalibrationDays` days. Ticks split into sittings at gaps over
 * 10 minutes, so a lift finished the next morning still counts and a break
 * is not lifting time. A sitting whose ticks all land within a minute (sets
 * stamped together by a later edit) adds nothing. A session counts when at
 * least 10 working sets carry tick times, at least half of them distinct,
 * and its sittings add up to 15 minutes to 3 hours. Null with fewer than
 * `timeCalibrationMinSessions` clean sessions; the Settings budget is used
 * then.
 */
export function calibrateSetTimes(
  sessions: { sessionDate: string; sets: CalibrationSet[] }[],
  kindOf: (exerciseName: string) => SetKind,
  today: string,
  settings: Pick<
    ProgramSettings,
    "timeCalibrationDays" | "timeCalibrationMinSessions"
  > = DEFAULT_PROGRAM_SETTINGS,
): SetTimeCalibration | null {
  const from = new Date(`${today}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - settings.timeCalibrationDays);
  const start = from.toISOString().slice(0, 10);
  const rows: { lift: number; plyo: number; seconds: number }[] = [];
  const gaps: Record<SetKind, number[]> = {
    straight: [],
    superset: [],
    plyo: [],
  };
  for (const session of sessions) {
    if (session.sessionDate < start || session.sessionDate > today) continue;
    const ticked = session.sets
      .filter((s) => !s.isWarmup && s.completedAt)
      .map((s) => ({
        kind: kindOf(s.exerciseName),
        at: Date.parse(s.completedAt as string) / 1000,
      }))
      .filter((s) => Number.isFinite(s.at))
      .sort((a, b) => a.at - b.at);
    if (ticked.length < 10) continue;
    let distinct = 1;
    const sessionGaps: { kind: SetKind; gap: number }[] = [];
    const sittings: (typeof ticked)[] = [[ticked[0]!]];
    for (let i = 1; i < ticked.length; i += 1) {
      const gap = ticked[i]!.at - ticked[i - 1]!.at;
      if (gap > SAME_TAP_SECONDS) distinct += 1;
      if (gap > PAUSE_SECONDS) {
        sittings.push([ticked[i]!]);
        continue;
      }
      sittings[sittings.length - 1]!.push(ticked[i]!);
      if (gap > SAME_TAP_SECONDS) {
        sessionGaps.push({ kind: ticked[i]!.kind, gap });
      }
    }
    if (distinct / ticked.length < 0.5) continue;
    let span = 0;
    let lift = 0;
    let plyo = 0;
    for (const sitting of sittings) {
      const seconds = sitting[sitting.length - 1]!.at - sitting[0]!.at;
      if (seconds < MIN_SITTING_SECONDS) continue;
      const plyoRows = sitting.filter((t) => t.kind === "plyo").length;
      span += seconds;
      plyo += plyoRows;
      // A sitting's span starts at its first tick: that set is not in it.
      lift += Math.max(0, sitting.length - plyoRows - 1);
    }
    if (span < 15 * 60 || span > 180 * 60) continue;
    for (const g of sessionGaps) gaps[g.kind].push(g.gap);
    rows.push({ lift, plyo, seconds: span });
  }
  if (rows.length < Math.max(1, settings.timeCalibrationMinSessions)) {
    return null;
  }
  // Least squares, no intercept: seconds = lift x a + plyo x b.
  const sLL = rows.reduce((t, r) => t + r.lift * r.lift, 0);
  const sPP = rows.reduce((t, r) => t + r.plyo * r.plyo, 0);
  const sLP = rows.reduce((t, r) => t + r.lift * r.plyo, 0);
  const sLY = rows.reduce((t, r) => t + r.lift * r.seconds, 0);
  const sPY = rows.reduce((t, r) => t + r.plyo * r.seconds, 0);
  const det = sLL * sPP - sLP * sLP;
  let lift: number;
  let plyo: number;
  if (sPP > 0 && det > 0) {
    lift = (sLY * sPP - sPY * sLP) / det;
    plyo = (sPY * sLL - sLY * sLP) / det;
  } else {
    lift = sLL > 0 ? sLY / sLL : 0;
    plyo = median(gaps.plyo) ?? lift / 3;
  }
  if (!(lift > 0)) return null;
  // A fit on few plyo rows can drift; keep it between 20 s and a lift set.
  plyo = Math.min(lift, Math.max(20, plyo));
  return {
    liftSetSeconds: Math.round(lift),
    plyoSetSeconds: Math.round(plyo),
    sessions: rows.length,
    medians: {
      straight: median(gaps.straight),
      superset: median(gaps.superset),
      plyo: median(gaps.plyo),
    },
  };
}

/**
 * How the calibration reads a logged set: plyo by its program category, a
 * superset when its program row is in one, else a straight set. Names match
 * case-insensitively, substitutes included.
 */
export function setKindLookup(
  sessions: {
    exercises: {
      name: string;
      substituteName: string | null;
      category: ProgramExerciseCategory | null;
      supersetGroup?: string | null;
    }[];
  }[],
): (exerciseName: string) => SetKind {
  const kinds = new Map<string, SetKind>();
  for (const session of sessions) {
    for (const ex of session.exercises) {
      const kind: SetKind =
        ex.category === "plyo"
          ? "plyo"
          : ex.supersetGroup
            ? "superset"
            : "straight";
      for (const name of [ex.name, ex.substituteName]) {
        if (!name) continue;
        const key = name.trim().toLowerCase();
        if (kinds.get(key) !== "plyo") kinds.set(key, kind);
      }
    }
  }
  return (name) => kinds.get(name.trim().toLowerCase()) ?? "straight";
}

/** Logged set rows a list of items makes (per-leg: two per set). */
function setRows(items: BudgetItem[]) {
  let lift = 0;
  let plyo = 0;
  for (const item of items) {
    if (item.sets <= 0) continue;
    const n = item.sets * sides(item) + (item.leftExtraSets ?? 0);
    if (item.category === "plyo") plyo += n;
    else lift += n;
  }
  return { lift, plyo };
}

/** Over the target when set, else the hard max (older settings). */
function overTarget(minutes: number, settings: BudgetSettings) {
  return (
    minutes >
    (settings.liftSessionTargetMinutes ?? settings.liftSessionMaxMinutes)
  );
}

/** "HH:MM" start plus minutes, as "HH:MM" (wraps past midnight). */
export function projectedFinish(startHhMm: string, minutes: number) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(startHhMm);
  if (!match) return null;
  const total =
    (Number(match[1]) * 60 + Number(match[2]) + Math.round(minutes)) %
    (24 * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Estimated minutes: sets x (work + rest), plus warm-up, gait drill and
 * transitions on lift days. With a calibration (v2.26), lift days use the
 * measured seconds per logged set row instead (transitions included), plus
 * the warm-up and gait drill. Rides and walks use their planned length.
 */
export function estimateSessionMinutes(
  input: {
    sessionType: ProgramSessionType;
    items: BudgetItem[];
    minutesMax?: number | null;
    /** Extra fixed minutes (the knee-off ROM + walk block). */
    extraMinutes?: number;
  },
  settings: BudgetSettings = DEFAULT_PROGRAM_SETTINGS,
  calibration: SetTimeCalibration | null = null,
): SessionEstimate | null {
  const extra = input.extraMinutes ?? 0;
  if (input.sessionType === "lift") {
    const fixed =
      extra + settings.sessionWarmUpMinutes + settings.sessionGaitDrillMinutes;
    if (calibration) {
      const rows = setRows(input.items);
      const minutes =
        Math.ceil(
          (rows.lift * calibration.liftSetSeconds +
            rows.plyo * calibration.plyoSetSeconds) /
            60,
        ) + fixed;
      return {
        minutes,
        overBudget: overTarget(minutes, settings),
        calibrated: true,
      };
    }
    const minutes =
      Math.ceil(workingSeconds(input.items, settings) / 60) +
      fixed +
      settings.sessionTransitionMinutes;
    return { minutes, overBudget: overTarget(minutes, settings) };
  }
  if (input.items.length > 0) {
    const minutes =
      Math.ceil(workingSeconds(input.items, settings) / 60) + extra;
    return { minutes, overBudget: false };
  }
  if (input.minutesMax != null) {
    return { minutes: input.minutesMax, overBudget: false };
  }
  return null;
}

export type RestCall = {
  /** 0 = go straight to the next item or side. */
  seconds: number;
  /** "Right leg", "Next: A2 Pull-Up", "Back to A1 Squat". */
  next: string | null;
};

/**
 * Rest after ticking one set:
 * - per-leg or per-side, first side: no rest, do the other side;
 * - in a superset, before the last item: no rest, go to the next item;
 * - last item of a superset: the pair rest (90 s), then back to the first;
 * - a straight set: its category's rest (main 150 s, else 60 s).
 * `group` is the item's superset as planned today (itself alone outside one).
 */
export function restAfterSet(
  input: {
    item: BudgetItem;
    side: "left" | "right" | null;
    group: BudgetItem[];
  },
  settings: BudgetSettings = DEFAULT_PROGRAM_SETTINGS,
): RestCall {
  const { item, side } = input;
  if (item.sideMode !== "bilateral" && side === "left") {
    return {
      seconds: 0,
      next: item.sideMode === "per_leg" ? "Right leg" : "Right side",
    };
  }
  const group = [...input.group].sort(
    (a, b) => (a.supersetOrder ?? 0) - (b.supersetOrder ?? 0),
  );
  if (group.length > 1) {
    const index = group.findIndex((g) => g.name === item.name);
    const nextItem = group[index + 1];
    if (index >= 0 && nextItem) {
      return {
        seconds: 0,
        next: `Next: ${[supersetLabel(nextItem), nextItem.name].filter(Boolean).join(" ")}`,
      };
    }
    const first = group[0] as BudgetItem;
    return {
      seconds: pairRest(group, settings),
      next: `Then ${[supersetLabel(first), first.name].filter(Boolean).join(" ")}`,
    };
  }
  return { seconds: straightRest(item, settings), next: null };
}

/** Budget items for what actually runs today (gated-off and knee-off work left out). */
export function plannedBudgetItems(planned: PlannedSession): BudgetItem[] {
  return planned.exercises
    .filter(isPlannedToday)
    .filter((p) => !(planned.legBlockReplaced && p.part === "legs"))
    .map((p) => ({
      name: p.name,
      sets: p.sets,
      leftExtraSets: p.leftExtraSets ?? 0,
      measure: p.exercise.measure,
      sideMode: p.exercise.sideMode,
      category: p.exercise.category,
      secondsTarget: p.exercise.secondsTarget,
      supersetGroup: p.exercise.supersetGroup ?? null,
      supersetOrder: p.exercise.supersetOrder ?? null,
      restSecondsMin: p.exercise.restSecondsMin ?? null,
    }));
}

/** Estimate for one planned session, as it will run today. */
export function estimatePlannedSession(
  planned: PlannedSession,
  settings: BudgetSettings &
    Pick<ProgramSettings, "kneeOffBlockMinutes"> = DEFAULT_PROGRAM_SETTINGS,
  calibration: SetTimeCalibration | null = null,
): SessionEstimate | null {
  return estimateSessionMinutes(
    {
      sessionType: planned.session.sessionType,
      items: plannedBudgetItems(planned),
      minutesMax: planned.ride?.minutesMax ?? planned.session.minutesMax,
      extraMinutes: planned.legBlockReplaced ? settings.kneeOffBlockMinutes : 0,
    },
    settings,
    calibration,
  );
}
