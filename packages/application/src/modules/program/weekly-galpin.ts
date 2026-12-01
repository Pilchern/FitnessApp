import type { CardioSession, IsoDate } from "@fitness-app/domain";

/**
 * Weekly checks (program v2.23, Galpin):
 *
 * 5-4-3-2-1 [fact, Galpin]: active 5 days, train 4, sweat 3, very hard 2,
 * long 1. How the app counts each day [inferred definitions]:
 * - active: 8,000+ steps, or any lift or ride logged.
 * - train: a lift or a ride logged.
 * - sweat: a ride or run of 20+ min.
 * - very hard: a VO2 or tempo ride, or 4+ min at 85%+ of max HR.
 * - long: a ride or run of 45+ min.
 *
 * Conditioning [fact, Galpin]: about 120 min a week; hard minutes are time
 * at 85%+ of max heart rate (the 4x4 work lands here).
 */

export const GALPIN_54321 = {
  active: 5,
  train: 4,
  sweat: 3,
  veryHard: 2,
  long: 1,
} as const;
export const ACTIVE_STEPS = 8000;
export const SWEAT_MINUTES = 20;
export const LONG_MINUTES = 45;
export const VERY_HARD_MINUTES = 4;
export const CONDITIONING_TARGET_MINUTES = 120;
/** Office days (Mon, Tue, Thu): exercise snacks 4-5 min. */
export const SNACK_WEEKDAYS: readonly number[] = [1, 2, 4];

export type GalpinRide = Pick<
  CardioSession,
  | "sessionDate"
  | "sessionKind"
  | "plannedVsCompleted"
  | "durationMinutes"
  | "zone2Minutes"
  | "hardMinutes"
  | "hrPlus1Min"
  | "hrPlus2Min"
  | "maxHeartRate"
>;

export type GalpinWeek = {
  counts: {
    active: number;
    train: number;
    sweat: number;
    veryHard: number;
    long: number;
  };
  conditioning: {
    minutes: number;
    zone2Minutes: number;
    hardMinutes: number;
    /** Rides with no hard-minute value (synced before v2.23 or no HR series). */
    ridesWithoutHard: number;
  };
  /** Latest HR drop 1 and 2 min after a hard effort this week, bpm. */
  hrRecovery: {
    date: IsoDate;
    oneMin: number | null;
    twoMin: number | null;
  } | null;
  snacks: { days: number; officeDays: number };
};

const weekday = (date: IsoDate) => new Date(`${date}T12:00:00Z`).getUTCDay();

export function galpinWeek(input: {
  dates: IsoDate[];
  rides: GalpinRide[];
  liftDates: Set<IsoDate>;
  stepsByDate: Map<IsoDate, number>;
  snackDates: Set<IsoDate>;
}): GalpinWeek {
  const inWeek = new Set(input.dates);
  const rides = input.rides.filter(
    (r) => inWeek.has(r.sessionDate) && r.plannedVsCompleted !== "skipped",
  );
  const ridesOn = (d: IsoDate) => rides.filter((r) => r.sessionDate === d);
  const minutes = (r: GalpinRide) => r.durationMinutes ?? 0;

  const counts = { active: 0, train: 0, sweat: 0, veryHard: 0, long: 0 };
  for (const d of input.dates) {
    const day = ridesOn(d);
    const lift = input.liftDates.has(d);
    const trained = lift || day.length > 0;
    if (trained || (input.stepsByDate.get(d) ?? 0) >= ACTIVE_STEPS) {
      counts.active += 1;
    }
    if (trained) counts.train += 1;
    if (day.some((r) => minutes(r) >= SWEAT_MINUTES)) counts.sweat += 1;
    if (
      day.some(
        (r) =>
          r.sessionKind === "vo2" ||
          r.sessionKind === "tempo" ||
          (r.hardMinutes ?? 0) >= VERY_HARD_MINUTES,
      )
    ) {
      counts.veryHard += 1;
    }
    if (day.some((r) => minutes(r) >= LONG_MINUTES)) counts.long += 1;
  }

  const recovery = rides
    .filter(
      (r) =>
        r.maxHeartRate != null &&
        (r.hrPlus1Min != null || r.hrPlus2Min != null),
    )
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate))[0];

  const officeDays = input.dates.filter((d) =>
    SNACK_WEEKDAYS.includes(weekday(d)),
  );

  return {
    counts,
    conditioning: {
      minutes: rides.reduce((s, r) => s + minutes(r), 0),
      zone2Minutes: rides.reduce((s, r) => s + (r.zone2Minutes ?? 0), 0),
      hardMinutes: rides.reduce((s, r) => s + (r.hardMinutes ?? 0), 0),
      ridesWithoutHard: rides.filter((r) => r.hardMinutes == null).length,
    },
    hrRecovery: recovery
      ? {
          date: recovery.sessionDate,
          oneMin:
            recovery.hrPlus1Min != null
              ? (recovery.maxHeartRate as number) - recovery.hrPlus1Min
              : null,
          twoMin:
            recovery.hrPlus2Min != null
              ? (recovery.maxHeartRate as number) - recovery.hrPlus2Min
              : null,
        }
      : null,
    snacks: {
      days: officeDays.filter((d) => input.snackDates.has(d)).length,
      officeDays: officeDays.length,
    },
  };
}
