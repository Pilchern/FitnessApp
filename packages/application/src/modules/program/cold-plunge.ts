import type { IsoDate } from "@fitness-app/domain";

/**
 * Cold plunge schedule (program v2.23, owner request 2026-12-01): Tue, Thu,
 * Sat and Sun mornings only, never on a lift day. Cold water immersion on a
 * training day blunts muscle growth from that day's lifting (Roberts 2015,
 * Fyfe 2019), and left-quad hypertrophy is the top priority until return to
 * sport. Cold showers are fine any day.
 */

/** Lift days by weekday, Sunday = 0. */
export const LIFT_WEEKDAYS: readonly number[] = [1, 3, 5];

export const COLD_PLUNGE_RULE =
  "Tue/Thu/Sat/Sun mornings. 55°F, 5 min, then 10-20 min of sunlight.";

export const COLD_PLUNGE_LIFT_DAY =
  "Lift day: no cold plunge (cold water blunts muscle growth from today's lift). A cold shower is fine.";

/** Weekday of an ISO date, Sunday = 0 (calendar date, no time zone shift). */
export function weekdayOf(date: IsoDate) {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

/** A lift day: Mon/Wed/Fri, or any day a lift is logged (a make-up). */
export function isColdPlungeLiftDay(
  date: IsoDate,
  liftLogged = false,
): boolean {
  return liftLogged || LIFT_WEEKDAYS.includes(weekdayOf(date));
}
