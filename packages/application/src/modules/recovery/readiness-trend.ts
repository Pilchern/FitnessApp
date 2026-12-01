import type { IsoDate, RecoveryCheckin } from "@fitness-app/domain";
import { addDays } from "../program/program-calendar";

/**
 * Multi-day readiness trend (program v2.23, Galpin's monitoring rules):
 * one bad morning means nothing; a run of them does.
 *
 * Each morning HRV (overnight average, else Apple's daily value) and resting
 * HR are compared with that morning's own baseline: the 30 days before it,
 * mean and SD, 14+ values needed. A morning is "off" when HRV sits more than
 * 1 SD below its mean or resting HR more than 1 SD above.
 *
 * - restore (about 50% for the day): off 7+ mornings in a row, or the last
 *   3 mornings all off on both HRV and resting HR while energy, soreness or
 *   stress is also worse than usual (all three domains down).
 * - reduce (lower load or effort, don't skip): off 3+ mornings in a row, or
 *   4 of the last 6.
 * - train: otherwise, including a single off morning.
 *
 * A heuristic on Watch data, not a validated measure.
 */

export type ReadinessTrendCall = "train" | "reduce" | "restore";

export type ReadinessTrend = {
  call: ReadinessTrendCall;
  /** Consecutive off mornings ending at the latest one. */
  streak: number;
  /** Off mornings among the last 6 with data. */
  offOfLastSix: number;
  /** Mornings that had a baseline, newest first: off or not. */
  days: { date: IsoDate; off: boolean; hrvLow: boolean; rhrHigh: boolean }[];
  message: string;
};

export const TREND_BASELINE_DAYS = 30;
export const TREND_MIN_BASELINE = 14;
export const TREND_SD = 1;
export const TREND_DAYS = 8;

function hrvOf(c: RecoveryCheckin): number | null {
  const v = c.sleepHrvAvg ?? c.hrv;
  return v != null && v > 0 ? v : null;
}

function rhrOf(c: RecoveryCheckin): number | null {
  const v = c.restingHeartRate;
  return v != null && v > 0 ? v : null;
}

function meanSd(values: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((a, b) => a + (b - mean) ** 2, 0) /
    Math.max(1, values.length - 1);
  return { mean, sd: Math.sqrt(variance) };
}

/** Subjective worse than usual: energy 2+ under, or soreness or stress 2+ over. */
function subjectiveDown(day: RecoveryCheckin, baseline: RecoveryCheckin[]) {
  const avg = (pick: (c: RecoveryCheckin) => number | null) => {
    const v = baseline.map(pick).filter((x): x is number => x != null);
    return v.length >= 5 ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const energy = avg((c) => c.energyLevel);
  const soreness = avg((c) => c.sorenessLevel);
  const stress = avg((c) => c.stressLevel);
  return (
    (day.energyLevel != null &&
      energy != null &&
      day.energyLevel <= energy - 2) ||
    (day.sorenessLevel != null &&
      soreness != null &&
      day.sorenessLevel >= soreness + 2) ||
    (day.stressLevel != null && stress != null && day.stressLevel >= stress + 2)
  );
}

export function readinessTrend(
  checkins: RecoveryCheckin[],
  today: IsoDate,
): ReadinessTrend {
  const sorted = [...checkins].sort((a, b) =>
    a.checkinDate.localeCompare(b.checkinDate),
  );
  const days: ReadinessTrend["days"] = [];
  const subjective: boolean[] = [];
  for (let i = 0; i < TREND_DAYS; i++) {
    const date = addDays(today, -i);
    const day = sorted.find((c) => c.checkinDate === date);
    if (!day) continue;
    const from = addDays(date, -TREND_BASELINE_DAYS);
    const prior = sorted.filter(
      (c) => c.checkinDate >= from && c.checkinDate < date,
    );
    const hrvBase = prior.map(hrvOf).filter((v): v is number => v != null);
    const rhrBase = prior.map(rhrOf).filter((v): v is number => v != null);
    const hrv = hrvOf(day);
    const rhr = rhrOf(day);
    let hrvLow = false;
    let rhrHigh = false;
    let scored = false;
    if (hrv != null && hrvBase.length >= TREND_MIN_BASELINE) {
      const { mean, sd } = meanSd(hrvBase);
      hrvLow = hrv < mean - TREND_SD * sd;
      scored = true;
    }
    if (rhr != null && rhrBase.length >= TREND_MIN_BASELINE) {
      const { mean, sd } = meanSd(rhrBase);
      rhrHigh = rhr > mean + TREND_SD * sd;
      scored = true;
    }
    if (!scored) continue;
    days.push({ date, off: hrvLow || rhrHigh, hrvLow, rhrHigh });
    subjective.push(subjectiveDown(day, prior));
  }

  let streak = 0;
  for (const d of days) {
    if (!d.off) break;
    streak += 1;
  }
  const offOfLastSix = days.slice(0, 6).filter((d) => d.off).length;
  const allDomains =
    days.length >= 3 &&
    days
      .slice(0, 3)
      .every((d, i) => d.hrvLow && d.rhrHigh && subjective[i] === true);

  let call: ReadinessTrendCall = "train";
  if (streak >= 7 || allDomains) call = "restore";
  else if (streak >= 3 || offOfLastSix >= 4) call = "reduce";

  const message =
    days.length === 0
      ? "Trend: needs about 2 weeks of HRV and resting HR first."
      : call === "restore"
        ? streak >= 7
          ? `Trend: HRV or resting HR off ${streak} mornings in a row. Restore day: about 50% of the plan, easy ride or walk; check sleep, illness, stress.`
          : "Trend: HRV low, resting HR high and you feel worse, 3 mornings running. Restore day: about 50% of the plan."
        : call === "reduce"
          ? streak >= 3
            ? `Trend: HRV or resting HR off ${streak} mornings in a row. Train, but lighter: drop a set or the last 5-10% of load, no new progression.`
            : `Trend: HRV or resting HR off ${offOfLastSix} of the last 6 mornings. Train, but lighter: drop a set or the last 5-10% of load, no new progression.`
          : streak === 1
            ? "Trend: one off morning. Ignore it; train as planned."
            : "Trend: HRV and resting HR in your normal range. Train as planned.";

  return { call, streak, offOfLastSix, days, message };
}
