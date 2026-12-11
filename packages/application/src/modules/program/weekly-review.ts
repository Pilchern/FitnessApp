import type {
  IsoDate,
  KneeReadinessStatus,
  StrengthSession,
} from "@fitness-app/domain";
import { addDays } from "./program-calendar";
import { exerciseProgress } from "./program-progression";
import {
  DEFAULT_PROGRAM_SETTINGS,
  type ProgramSettings,
} from "./program-settings";

export type Ratio = { done: number; target: number };

export type WeekAdherence = {
  lifts: Ratio;
  rides: Ratio;
  romDays: Ratio;
  /** Manual; null until entered. */
  pt: { attended: number | null; scheduled: number | null };
};

/** A logged lift linked to the program session it fulfils. */
export type LinkedLiftDate = { date: IsoDate; programSessionId: string };

/**
 * Lifts done on `dates`: linked lifts once per program session, plus days
 * with only unlinked lifts (`liftDates`) once per day. Two program sessions
 * logged on one day count as two; a manual lift beside a linked one that day
 * adds nothing, as on the program card. Without links the count is per day,
 * as before.
 */
export function countLifts(
  dates: IsoDate[],
  liftDates: Set<IsoDate>,
  linkedLifts: readonly LinkedLiftDate[] = [],
) {
  const inRange = new Set(dates);
  const linkedInRange = linkedLifts.filter((l) => inRange.has(l.date));
  const linked = new Set(linkedInRange.map((l) => l.programSessionId));
  const linkedDays = new Set(linkedInRange.map((l) => l.date));
  return (
    dates.filter((d) => liftDates.has(d) && !linkedDays.has(d)).length +
    linked.size
  );
}

/**
 * The week's scorecard: leg sessions, rides and ROM-check days done in the
 * week's dates (each counted once per day; linked lifts once per program
 * session), against the settings targets, plus the manually entered PT
 * visits.
 */
export function weekAdherence(input: {
  weekDates: IsoDate[];
  /** Days with an unlinked lift (all lifts, when nothing is linked). */
  liftDates: Set<IsoDate>;
  linkedLifts?: readonly LinkedLiftDate[];
  rideDates: Set<IsoDate>;
  romDates: Set<IsoDate>;
  pt?: { attended: number | null; scheduled: number | null } | null;
  settings?: Pick<
    ProgramSettings,
    "liftsPerWeek" | "ridesPerWeek" | "romDaysPerWeek" | "ptVisitsPerWeek"
  >;
}): WeekAdherence {
  const s = input.settings ?? DEFAULT_PROGRAM_SETTINGS;
  const count = (set: Set<IsoDate>) =>
    input.weekDates.filter((d) => set.has(d)).length;
  return {
    lifts: {
      done: countLifts(input.weekDates, input.liftDates, input.linkedLifts),
      target: s.liftsPerWeek,
    },
    rides: { done: count(input.rideDates), target: s.ridesPerWeek },
    romDays: { done: count(input.romDates), target: s.romDaysPerWeek },
    pt: {
      attended: input.pt?.attended ?? null,
      scheduled: input.pt?.scheduled ?? s.ptVisitsPerWeek,
    },
  };
}

/** Completed weeks in a row (newest first) that met the target. */
export function weekStreak(doneNewestFirst: number[], target: number) {
  let streak = 0;
  for (const done of doneNewestFirst) {
    if (done < target) break;
    streak += 1;
  }
  return streak;
}

/** Days in a row with an entry, ending today (or yesterday before today's). */
export function dayStreak(dates: Set<IsoDate>, today: IsoDate) {
  let day = dates.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (dates.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

/**
 * "Execution is the bottleneck, not the program": the last `weeks` completed
 * weeks (newest first) each had fewer leg sessions than the target.
 */
export function executionBanner(
  liftsDoneNewestFirst: number[],
  target: number,
  weeks: number,
) {
  const recent = liftsDoneNewestFirst.slice(0, Math.max(1, weeks));
  return (
    recent.length >= Math.max(1, weeks) && recent.every((done) => done < target)
  );
}

function mean(values: number[]) {
  return values.length > 0
    ? values.reduce((a, b) => a + b, 0) / values.length
    : null;
}

export type SleepWeek = {
  nights: number;
  avgHours: number | null;
  avgQuality: number | null;
  /** Average under the flag line (7 h). */
  flag: boolean;
};

/** Average sleep over the week's check-ins (dated by wake day). */
export function sleepWeek(
  rows: {
    checkinDate: IsoDate;
    sleepDurationMinutes: number | null;
    sleepQuality: number | null;
  }[],
  weekDates: IsoDate[],
  flagBelowH: number = DEFAULT_PROGRAM_SETTINGS.sleepFlagBelowH,
): SleepWeek {
  const week = new Set(weekDates);
  const inWeek = rows.filter((r) => week.has(r.checkinDate));
  const minutes = inWeek
    .map((r) => r.sleepDurationMinutes)
    .filter((v): v is number => v != null && v > 0);
  const quality = inWeek
    .map((r) => r.sleepQuality)
    .filter((v): v is number => v != null);
  const avg = mean(minutes);
  const avgHours = avg != null ? Math.round((avg / 60) * 10) / 10 : null;
  const avgQuality = mean(quality);
  return {
    nights: minutes.length,
    avgHours,
    avgQuality: avgQuality != null ? Math.round(avgQuality * 10) / 10 : null,
    flag: avgHours != null && avgHours < flagBelowH,
  };
}

export type ReadinessCounts = {
  normal: number;
  hold: number;
  kneeOff: number;
  unchecked: number;
};

export function readinessCounts(
  statuses: (KneeReadinessStatus | null)[],
): ReadinessCounts {
  return {
    normal: statuses.filter((s) => s === "normal").length,
    hold: statuses.filter((s) => s === "hold").length,
    kneeOff: statuses.filter((s) => s === "knee_off").length,
    unchecked: statuses.filter((s) => s == null).length,
  };
}

export type LiftWeekProgress = {
  name: string;
  perLeg: boolean;
  thisWeek: { load: number | null; left: number | null; right: number | null };
  lastWeek: { load: number | null; left: number | null; right: number | null };
  /**
   * v2.26: held this week for knee pain (a set marked "held: knee pain" or
   * pain during a set above the setting). Shown apart from stalls.
   */
  heldForPain?: { worstPain: number | null } | null;
  /** No higher top load than last week and not held for pain. */
  stalled?: boolean;
};

/** Knee pain hold in the range: a "held" mark or set pain above `above`. */
function painHoldIn(
  sessions: Pick<StrengthSession, "sessionDate" | "sets">[],
  name: string,
  range: { start: IsoDate; end: IsoDate },
  above: number,
): { worstPain: number | null } | null {
  const key = name.trim().toLowerCase();
  const sets = sessions
    .filter((s) => s.sessionDate >= range.start && s.sessionDate <= range.end)
    .flatMap((s) => s.sets)
    .filter((s) => !s.isWarmup && s.exerciseName.trim().toLowerCase() === key);
  const pains = sets
    .map((s) => s.painDuring)
    .filter((p): p is number => p != null);
  const worst = pains.length > 0 ? Math.max(...pains) : null;
  const marked = sets.some((s) => s.loadHeldReason === "knee_pain");
  return marked || (worst != null && worst > above)
    ? { worstPain: worst }
    : null;
}

function topOf(w: LiftWeekProgress["thisWeek"]) {
  const vals = [w.load, w.left].filter((v): v is number => v != null);
  return vals.length > 0 ? Math.max(...vals) : null;
}

function topIn(
  sessions: Pick<StrengthSession, "sessionDate" | "sets">[],
  name: string,
  range: { start: IsoDate; end: IsoDate },
) {
  const points = exerciseProgress(sessions, name).filter(
    (p) => p.date >= range.start && p.date <= range.end,
  );
  const max = (vals: (number | null)[]) => {
    const present = vals.filter((v): v is number => v != null);
    return present.length > 0 ? Math.max(...present) : null;
  };
  return {
    load: max(points.map((p) => p.load)),
    left: max(points.map((p) => p.leftLoad)),
    right: max(points.map((p) => p.rightLoad)),
  };
}

/** Top load per main lift this week vs last week; per-leg lifts split L/R. */
export function liftWeekOverWeek(
  sessions: Pick<StrengthSession, "sessionDate" | "sets">[],
  lifts: { name: string; perLeg: boolean }[],
  thisWeek: { start: IsoDate; end: IsoDate },
  painSetHoldAbove: number = DEFAULT_PROGRAM_SETTINGS.painSetHoldAbove,
): LiftWeekProgress[] {
  const lastWeek = {
    start: addDays(thisWeek.start, -7),
    end: addDays(thisWeek.end, -7),
  };
  return lifts
    .map((lift) => {
      const now = topIn(sessions, lift.name, thisWeek);
      const before = topIn(sessions, lift.name, lastWeek);
      const heldForPain = painHoldIn(
        sessions,
        lift.name,
        thisWeek,
        painSetHoldAbove,
      );
      const a = topOf(now);
      const b = topOf(before);
      return {
        ...lift,
        thisWeek: now,
        lastWeek: before,
        heldForPain,
        stalled: heldForPain == null && a != null && b != null && a <= b,
      };
    })
    .filter((l) =>
      [l.thisWeek, l.lastWeek].some(
        (w) => w.load != null || w.left != null || w.right != null,
      ),
    );
}

export type FocusMetric = {
  key: string;
  label: string;
  actual: number | null;
  target: number | null;
  /** Walking asymmetry: lower is better. */
  lowerIsBetter?: boolean;
  advice: string;
};

/** How far a metric is from target: 1 = on target, lower = further off. */
export function metricScore(m: FocusMetric): number | null {
  if (m.actual == null || m.target == null || m.target <= 0) return null;
  if (m.lowerIsBetter) {
    return m.actual <= m.target ? 1 : m.target / m.actual;
  }
  return Math.min(1, m.actual / m.target);
}

/**
 * Next week's focus: the single metric furthest below its target. Metrics
 * are passed in priority order, which breaks ties. Null when all are on
 * target or none has data.
 */
export function pickWeeklyFocus(metrics: FocusMetric[]): FocusMetric | null {
  let worst: { metric: FocusMetric; score: number } | null = null;
  for (const metric of metrics) {
    const score = metricScore(metric);
    if (score == null || score >= 1) continue;
    if (!worst || score < worst.score) worst = { metric, score };
  }
  return worst?.metric ?? null;
}

export type WeeklySummaryInput = {
  week: number;
  weekStart: IsoDate;
  weekEnd: IsoDate;
  blockName: string | null;
  nextBlock: { name: string; date: IsoDate } | null;
  adherence: WeekAdherence;
  liftStreakWeeks: number;
  romStreakDays: number;
  readiness: ReadinessCounts;
  lifts: LiftWeekProgress[];
  quadSets: { done: number; min: number; max: number };
  weight: { sevenDayAvgLb: number | null; weekOverWeekLb: number | null };
  sleep: SleepWeek;
  quadLsiPct: number | null;
  walkingAsymmetryPct: number | null;
  focus: FocusMetric | null;
};

function fmt(value: number | null | undefined, unit = "") {
  return value == null ? "–" : `${value}${unit}`;
}

function signed(value: number | null) {
  if (value == null) return "–";
  return `${value > 0 ? "+" : ""}${value}`;
}

function liftLine(l: LiftWeekProgress) {
  const tag = l.heldForPain
    ? " [held: knee pain]"
    : l.stalled
      ? " [no increase]"
      : "";
  if (l.perLeg) {
    return `${l.name}: L ${fmt(l.thisWeek.left)} / R ${fmt(l.thisWeek.right)} lb (last week L ${fmt(l.lastWeek.left)} / R ${fmt(l.lastWeek.right)})${tag}`;
  }
  return `${l.name}: ${fmt(l.thisWeek.load)} lb (last week ${fmt(l.lastWeek.load)})${tag}`;
}

/** Plain text for the LifeOS Sunday review. */
export function weeklySummaryText(r: WeeklySummaryInput): string {
  const a = r.adherence;
  const lines = [
    `Post-op week ${r.week}${r.blockName ? ` · ${r.blockName}` : ""} (${r.weekStart} to ${r.weekEnd})`,
    r.nextBlock
      ? `Next block: ${r.nextBlock.name} on ${r.nextBlock.date}`
      : null,
    "",
    "Adherence",
    `- Leg sessions ${a.lifts.done}/${a.lifts.target}, Peloton ${a.rides.done}/${a.rides.target}, ROM check ${a.romDays.done}/${a.romDays.target} days, PT ${fmt(a.pt.attended)}/${fmt(a.pt.scheduled)}`,
    `- Streaks: ${r.liftStreakWeeks} full leg weeks, ${r.romStreakDays} ROM days`,
    `- Knee checks: ${r.readiness.normal} normal, ${r.readiness.hold} repeat loads, ${r.readiness.kneeOff} knee-off, ${r.readiness.unchecked} not checked`,
    "",
    "Legs",
    `- Hard quad sets ${r.quadSets.done} (target ${r.quadSets.min}–${r.quadSets.max})`,
    ...r.lifts.map((l) => `- ${liftLine(l)}`),
    "",
    "Body, sleep",
    `- Weight 7-day avg ${fmt(r.weight.sevenDayAvgLb, " lb")} (${signed(r.weight.weekOverWeekLb)} lb vs last week)`,
    `- Sleep avg ${fmt(r.sleep.avgHours, " h")} over ${r.sleep.nights} nights${r.sleep.flag ? " LOW" : ""}`,
    "",
    "Rehab markers",
    `- Quad LSI ${fmt(r.quadLsiPct, "%")}, walking asymmetry ${fmt(r.walkingAsymmetryPct, "%")}`,
    "",
    `Next week's focus: ${r.focus ? `${r.focus.label}. ${r.focus.advice}` : "Everything on target. Keep it."}`,
  ];
  return lines.filter((l) => l != null).join("\n");
}
