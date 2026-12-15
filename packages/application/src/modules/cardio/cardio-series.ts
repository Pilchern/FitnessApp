/**
 * Per-ride sample series (heart rate, power, cadence) kept from the Health
 * Auto Export workout export, so interval outputs and heart rate recovery
 * can be recomputed later rather than living only as the day's summary.
 */

export type CardioSeriesMetric = "heart_rate" | "power" | "cadence";

export type CardioSeries = {
  metric: CardioSeriesMetric;
  /** ISO datetime the offsets count from (the workout start). */
  startedAt: string;
  /** Export grouping in seconds (60 for HAE "Minutes"); null if irregular. */
  bucketSeconds: number | null;
  /** [offset_seconds, value] pairs, oldest first. */
  points: [number, number][];
  /** Apple Health sources of the points (the Watch, Peloton, a strap). */
  sources: string[];
};

export interface CardioSeriesRepository {
  /** Replaces the session's series for each metric given. */
  upsertForSession(input: {
    userId: string;
    cardioSessionId: string;
    sourceExternalId: string | null;
    series: CardioSeries[];
  }): Promise<void>;
}
