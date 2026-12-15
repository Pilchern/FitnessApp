import type { BodyMetric } from "@fitness-app/domain";
import { buildSparseTrendSeries } from "../../shared/trend-series";

export type BodyMetricSummary = {
  latestWeightLb: number | null;
  weightChangeLb: number | null;
  latestWaistIn: number | null;
  waistChangeIn: number | null;
  latestBodyFatPct: number | null;
  latestMuscleMassLb: number | null;
  latestBoneMassLb: number | null;
  latestFatFreeMassLb: number | null;
  latestHydrationPct: number | null;
  latestVisceralFatIndex: number | null;
  latestSource: "manual" | "imported" | null;
  /**
   * The latest hand-entered body-composition reading (a DEXA scan, typed in
   * from the report). Kept apart from the scale's daily BIA values above so
   * the next Withings sync does not push it off the page.
   */
  latestScan: BodyScanReading | null;
};

export type BodyScanReading = {
  measuredOn: string;
  bodyFatPct: number | null;
  fatFreeMassLb: number | null;
};

function roundOneDecimal(value: number) {
  return Math.round(value * 10) / 10;
}

function findLatestValue(
  metrics: BodyMetric[],
  getValue: (metric: BodyMetric) => number | null,
) {
  return [...metrics]
    .sort((left, right) => right.measuredOn.localeCompare(left.measuredOn))
    .find((metric) => getValue(metric) != null);
}

function findEarliestValue(
  metrics: BodyMetric[],
  getValue: (metric: BodyMetric) => number | null,
) {
  return [...metrics]
    .sort((left, right) => left.measuredOn.localeCompare(right.measuredOn))
    .find((metric) => getValue(metric) != null);
}

/** The value when the row came from a device import, else null. */
function scaleOnly(metric: BodyMetric, value: number | null) {
  return metric.source.sourceType === "manual" ? null : value;
}

export function buildBodyMetricSummary(
  metrics: BodyMetric[],
): BodyMetricSummary {
  const latest =
    [...metrics].sort((left, right) =>
      right.measuredOn.localeCompare(left.measuredOn),
    )[0] ?? null;
  const latestWeight = findLatestValue(metrics, (metric) => metric.weightLb);
  const earliestWeight = findEarliestValue(
    metrics,
    (metric) => metric.weightLb,
  );
  const latestWaist = findLatestValue(metrics, (metric) => metric.waistIn);
  const earliestWaist = findEarliestValue(metrics, (metric) => metric.waistIn);
  // Scale-only: a manual entry's body fat / fat-free mass is a DEXA reading
  // (see latestScan), and mixing it with daily BIA hides the scan-vs-scale
  // offset.
  const latestBodyFat = findLatestValue(metrics, (metric) =>
    scaleOnly(metric, metric.bodyFatPct),
  );
  const latestMuscleMass = findLatestValue(
    metrics,
    (metric) => metric.muscleMassLb,
  );
  const latestBoneMass = findLatestValue(
    metrics,
    (metric) => metric.boneMassLb,
  );
  const latestFatFreeMass = findLatestValue(metrics, (metric) =>
    scaleOnly(metric, metric.fatFreeMassLb),
  );
  const latestHydration = findLatestValue(
    metrics,
    (metric) => metric.hydrationPct,
  );
  const latestVisceralFat = findLatestValue(
    metrics,
    (metric) => metric.visceralFatIndex,
  );
  const latestScan = findLatestValue(metrics, (metric) =>
    metric.source.sourceType === "manual"
      ? (metric.bodyFatPct ?? metric.fatFreeMassLb)
      : null,
  );

  return {
    latestWeightLb: latestWeight?.weightLb ?? null,
    weightChangeLb:
      earliestWeight?.weightLb != null && latestWeight?.weightLb != null
        ? roundOneDecimal(latestWeight.weightLb - earliestWeight.weightLb)
        : null,
    latestWaistIn: latestWaist?.waistIn ?? null,
    waistChangeIn:
      earliestWaist?.waistIn != null && latestWaist?.waistIn != null
        ? roundOneDecimal(latestWaist.waistIn - earliestWaist.waistIn)
        : null,
    latestBodyFatPct: latestBodyFat?.bodyFatPct ?? null,
    latestMuscleMassLb: latestMuscleMass?.muscleMassLb ?? null,
    latestBoneMassLb: latestBoneMass?.boneMassLb ?? null,
    latestFatFreeMassLb: latestFatFreeMass?.fatFreeMassLb ?? null,
    latestHydrationPct: latestHydration?.hydrationPct ?? null,
    latestVisceralFatIndex: latestVisceralFat?.visceralFatIndex ?? null,
    latestSource: latest?.source.sourceType ?? null,
    latestScan: latestScan
      ? {
          measuredOn: latestScan.measuredOn,
          bodyFatPct: latestScan.bodyFatPct,
          fatFreeMassLb: latestScan.fatFreeMassLb,
        }
      : null,
  };
}

export function buildBodyWeightTrend(metrics: BodyMetric[]) {
  return buildSparseTrendSeries(
    metrics,
    (metric) => metric.measuredOn,
    (metric) => metric.weightLb,
  );
}

export function buildBodyWaistTrend(metrics: BodyMetric[]) {
  return buildSparseTrendSeries(
    metrics,
    (metric) => metric.measuredOn,
    (metric) => metric.waistIn,
  );
}

/** Scale body fat this far from the 14-day median is a bad BIA read. */
export const BODY_FAT_OUTLIER_POINTS = 3;

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The metrics with implausible scale body-fat readings blanked (weight and
 * the rest of the row are kept). A reading is dropped when it sits more than
 * BODY_FAT_OUTLIER_POINTS from the median of scale readings within 7 days
 * either side; with fewer than 3 readings in that window nothing is judged.
 */
export function withoutBodyFatOutliers(metrics: BodyMetric[]): BodyMetric[] {
  const scale = metrics.filter(
    (m) => m.source.sourceType !== "manual" && m.bodyFatPct != null,
  );
  const dayNumber = (iso: string) =>
    Date.parse(`${iso}T12:00:00Z`) / 86_400_000;
  return metrics.map((m) => {
    if (m.source.sourceType === "manual" || m.bodyFatPct == null) return m;
    const day = dayNumber(m.measuredOn);
    const window = scale
      .filter((o) => Math.abs(dayNumber(o.measuredOn) - day) <= 7)
      .map((o) => o.bodyFatPct as number);
    if (window.length < 3) return m;
    return Math.abs(m.bodyFatPct - median(window)) > BODY_FAT_OUTLIER_POINTS
      ? { ...m, bodyFatPct: null }
      : m;
  });
}

export function buildBodyFatTrend(metrics: BodyMetric[]) {
  return buildSparseTrendSeries(
    metrics,
    (metric) => metric.measuredOn,
    // Scale readings only, so a DEXA entry never plots as a fake dip.
    (metric) => scaleOnly(metric, metric.bodyFatPct),
  );
}

/** Plan doc, nutrition: flag when the 7-day average climbs faster than this two weeks running. */
export const SURPLUS_THROTTLE_LB_PER_WEEK = 0.25;

/**
 * Weigh-ins each 7-day window needs before the throttle can fire. Single
 * readings swing 2-4 lb day to day, so one or two per week is noise.
 */
export const SURPLUS_THROTTLE_MIN_WEIGH_INS = 3;

export type WeeklyWeightTrend = {
  /** Mean of weigh-ins in the 7 days ending today. */
  sevenDayAvgLb: number | null;
  /** This 7-day average minus the previous 7 days' average. */
  weekOverWeekLb: number | null;
  /**
   * Up more than SURPLUS_THROTTLE_LB_PER_WEEK in each of the last two weeks,
   * with at least SURPLUS_THROTTLE_MIN_WEIGH_INS weigh-ins in all three windows.
   */
  surplusThrottle: boolean;
};

function shiftIsoDate(isoDate: string, days: number) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

/**
 * Rolling 7-day weight averages for the rehab-phase surplus: the 7-day
 * average is the number that matters, and two consecutive weeks of gaining
 * more than 0.5 lb/week trips the throttle flag (the fix is trimming the
 * surplus, never protein). Windows are calendar days in the user's timezone,
 * so pass the zoned `today`.
 */
export function buildWeeklyWeightTrend(
  metrics: Pick<BodyMetric, "measuredOn" | "weightLb">[],
  today: string,
  options: { riseLbPerWeek?: number; weeks?: number } = {},
): WeeklyWeightTrend {
  const riseLbPerWeek = options.riseLbPerWeek ?? SURPLUS_THROTTLE_LB_PER_WEEK;
  const weeks = Math.max(1, Math.round(options.weeks ?? 2));
  const windowAverage = (weeksBack: number) => {
    const end = shiftIsoDate(today, -7 * weeksBack);
    const start = shiftIsoDate(end, -6);
    const values = metrics
      .filter(
        (m) =>
          m.weightLb != null && m.measuredOn >= start && m.measuredOn <= end,
      )
      .map((m) => m.weightLb as number);
    return {
      avg:
        values.length > 0
          ? values.reduce((sum, v) => sum + v, 0) / values.length
          : null,
      count: values.length,
    };
  };

  // weeks + 1 windows: this week back to `weeks` weeks ago.
  const windows = Array.from({ length: weeks + 1 }, (_, i) => windowAverage(i));
  const averages = windows.map((w) => w.avg);
  const thisWeek = averages[0];
  const enoughWeighIns = windows.every(
    (w) => w.count >= SURPLUS_THROTTLE_MIN_WEIGH_INS,
  );
  const delta = (a: number | null | undefined, b: number | null | undefined) =>
    a != null && b != null ? a - b : null;
  const deltas = averages
    .slice(0, weeks)
    .map((avg, i) => delta(avg, averages[i + 1]));
  const recent = deltas[0] ?? null;

  return {
    sevenDayAvgLb: thisWeek != null ? roundOneDecimal(thisWeek) : null,
    weekOverWeekLb: recent != null ? roundOneDecimal(recent) : null,
    surplusThrottle:
      enoughWeighIns && deltas.every((d) => d != null && d > riseLbPerWeek),
  };
}
