import type {
  AppleHealthDailyMetricsPayload,
  AppleHealthNutritionPayload,
  AppleHealthSleepPayload,
  AppleHealthWorkoutPayload,
} from "@fitness-app/jobs";
import type {
  BloodPressureReading,
  CardioSeries,
  CardioSeriesMetric,
  OvernightMetric,
  OvernightSample,
  WatchStrengthWorkout,
} from "@fitness-app/application";

/**
 * Maps Health Auto Export's REST automation JSON ({ data: { metrics,
 * workouts } }) onto the payloads the three existing Apple Health
 * orchestrators already take, so the app accepts that app's native format
 * without a phone-side transform.
 *
 * Overnight metrics: a second automation can send HRV, heart rate,
 * respiratory rate, blood oxygen and sleeping wrist temperature grouped by
 * hour. HRV, heart rate, respiratory rate and SpO2 points between 18:00 and
 * 13:59 come back as `overnightSamples`; the route stores them and averages
 * each night over the time actually asleep (OvernightMetricsService).
 * Sleeping wrist temperature, one reading a night, still lands on the wake
 * date's sleep row here. A metric counts as intraday when any point carries a
 * clock time other than midnight or two points share a date; daily HRV keeps
 * feeding `hrv` as before.
 *
 * What is deliberately dropped:
 * - Weight and body fat: Withings syncs directly and outranks a relay.
 * - Workouts that are neither rides nor strength: Watch walks would count as
 *   Zone 2. Strength workouts are kept apart (`strengthWorkouts`) and merged
 *   into the day's lift session rather than imported as cardio.
 * - A ride that overlaps another ride in the same batch by more than half
 *   (Peloton and the Watch both writing the same session): the one with
 *   power, else heart rate, else the longer one, is kept, and it borrows the
 *   fields it lacks from the other copy.
 *
 * Zone 2: credited by the band `zone2CreditBy` names (power by default,
 * heart rate while the FTP is stale). Power mode falls back to heart rate;
 * heart rate mode has no fallback.
 */

type Quantity = { qty?: number; units?: string };

type HaeMetricPoint = {
  date?: string;
  qty?: number;
  Avg?: number;
  Min?: number;
  Max?: number;
  totalSleep?: number;
  asleep?: number;
  core?: number;
  deep?: number;
  rem?: number;
  awake?: number;
  inBed?: number;
  inBedStart?: string;
  inBedEnd?: string;
  sleepStart?: string;
  sleepEnd?: string;
  /** blood_pressure points carry both numbers on one point. */
  systolic?: number;
  diastolic?: number;
};

type HaeMetric = { name?: string; units?: string; data?: HaeMetricPoint[] };

type HaeWorkout = {
  id?: string;
  name?: string;
  start?: string;
  end?: string;
  duration?: number;
  distance?: Quantity;
  avgHeartRate?: Quantity;
  maxHeartRate?: Quantity;
  heartRate?: { avg?: Quantity; max?: Quantity };
  /** Per-interval heart rate during the workout (v2 "heartRateData"). */
  heartRateData?: {
    date?: string;
    Avg?: number;
    qty?: number;
    source?: string;
  }[];
  /** Per-sample power in watts (v2, "Include Workout Metrics"). Peloton writes it. */
  cyclingPower?: {
    date?: string;
    qty?: number;
    units?: string;
    source?: string;
  }[];
  /** Per-sample cadence in rpm (v2). Peloton writes it with power. */
  cyclingCadence?: {
    date?: string;
    qty?: number;
    units?: string;
    source?: string;
  }[];
  activeEnergyBurned?: Quantity;
  activeEnergy?: Quantity;
};

export type HealthAutoExportBody = {
  data?: { metrics?: HaeMetric[]; workouts?: HaeWorkout[] };
};

export type MappedHealthAutoExport = {
  dailyMetrics: AppleHealthDailyMetricsPayload[];
  /** Daylight minutes from 05:00 to 09:59 local, per date (hourly exports only). */
  morningDaylight: { date: string; minutes: number }[];
  sleep: AppleHealthSleepPayload[];
  workouts: AppleHealthWorkoutPayload[];
  /** Watch strength workouts; merged into that day's lift session. */
  strengthWorkouts: WatchStrengthWorkout[];
  /** Night-time vitals points, averaged over sleep once stored. */
  overnightSamples: OvernightSample[];
  /** Daily nutrition totals (Cronometer via HealthKit), one per date. */
  nutrition: AppleHealthNutritionPayload[];
  /** Walking asymmetry and speed per day, for the knee gates. */
  walking: WalkingDay[];
  /** Home blood pressure readings (entered in the Health app). */
  bloodPressure: BloodPressureReading[];
  /**
   * Each kept ride's sample series (heart rate, power, cadence), merged
   * across overlapping copies, keyed by the kept ride's workout_id.
   */
  workoutSeries: { workoutId: string; series: CardioSeries[] }[];
};

/** HealthKit names: Traditional/Functional Strength Training, Core Training. */
export const STRENGTH_PATTERN =
  /strength|weight ?lifting|functional training|core training/i;
export const RIDE_PATTERN = /cycl|bike|biking|ride|peloton|spin/i;
const KJ_PER_KCAL = 4.184;
const METERS = { km: 1000, mi: 1609.344, m: 1 } as const;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** "2026-06-11 00:00:00 +0200" or "2026-06-11" -> "2026-06-11". */
function toIsoDate(value: string | undefined): string | null {
  const match = value ? /^(\d{4}-\d{2}-\d{2})/.exec(value) : null;
  return match?.[1] ?? null;
}

/** "2026-08-10 17:08:29 +0200" -> "2026-08-10T17:08:29+02:00". */
export function toIsoDateTime(value: string | undefined): string | null {
  if (!value) return null;
  const match =
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(
      value.trim(),
    );
  if (!match) return null;
  const [, date, time, zone] = match;
  const offset =
    !zone || zone === "Z"
      ? "Z"
      : zone.includes(":")
        ? zone
        : `${zone.slice(0, 3)}:${zone.slice(3)}`;
  return `${date}T${time}${offset}`;
}

function minutesBetween(start?: string, end?: string): number | null {
  const a = Date.parse(toIsoDateTime(start) ?? "");
  const b = Date.parse(toIsoDateTime(end) ?? "");
  return Number.isFinite(a) && Number.isFinite(b) && b > a
    ? (b - a) / 60000
    : null;
}

/** "2026-10-11 21:42:10 -0500" -> "21:42", the phone's local clock time. */
export function toLocalClockTime(value: string | undefined): string | null {
  const match = value
    ? /^\d{4}-\d{2}-\d{2}[ T]([01]\d|2[0-3]):([0-5]\d)/.exec(value.trim())
    : null;
  return match ? `${match[1]}:${match[2]}` : null;
}

function hoursToMinutes(units: string | undefined, value: unknown) {
  if (!isFiniteNumber(value)) return undefined;
  return Math.min(1440, Math.round(units === "min" ? value : value * 60));
}

/** Morning light window for the sunlight habit: 05:00 to 09:59 local. */
const MORNING_START_HOUR = 5;
const MORNING_END_HOUR = 10;

const OVERNIGHT_METRICS = new Set([
  "heart_rate_variability",
  "heart_rate",
  "respiratory_rate",
  "blood_oxygen_saturation",
  "apple_sleeping_wrist_temperature",
]);

/** Night-time vitals kept as samples: 18:00 to 13:59 local. */
function isNightHour(hour: number) {
  return hour >= 18 || hour < 14;
}

const SAMPLE_METRIC: Partial<Record<OvernightField, OvernightMetric>> = {
  sleep_hrv_avg: "hrv",
  sleep_avg_heart_rate: "heart_rate",
  sleep_respiratory_rate: "respiratory_rate",
  sleep_spo2_avg_pct: "spo2",
};

/** "2026-10-13 02:00:00 -0500" -> "2026-10-13T02:00:00" (wall clock). */
function toLocalDateTime(value: string | undefined): string | null {
  const match = value
    ? /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?/.exec(value.trim())
    : null;
  return match ? `${match[1]}T${match[2]}:${match[3] ?? "00"}` : null;
}

/** Hourly when every point sits on the hour; otherwise single readings. */
function bucketMinutes(metric: HaeMetric): 0 | 60 {
  const times = (metric.data ?? []).map((p) => toLocalDateTime(p.date));
  return times.length > 0 && times.every((t) => t?.endsWith(":00:00")) ? 60 : 0;
}

/** The local clock hour of "2026-10-13 02:00:00 -0500", or null. */
function localHour(value: string | undefined): number | null {
  const clock = toLocalClockTime(value);
  return clock ? Number(clock.slice(0, 2)) : null;
}

/** True when a metric's points are intraday (hourly or raw), not daily. */
function isIntraday(metric: HaeMetric): boolean {
  const dates = new Set<string>();
  for (const point of metric.data ?? []) {
    const clock = toLocalClockTime(point.date);
    if (clock && clock !== "00:00") return true;
    const date = toIsoDate(point.date);
    if (date && dates.has(date)) return true;
    if (date) dates.add(date);
  }
  return false;
}

function addDaysIso(isoDate: string, days: number) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The wake date a night-time point belongs to: evening rolls forward. */
function nightDate(value: string | undefined): string | null {
  const date = toIsoDate(value);
  const hour = localHour(value);
  if (!date || hour == null) return date;
  return hour >= 15 ? addDaysIso(date, 1) : date;
}

type OvernightField =
  | "sleep_hrv_avg"
  | "sleep_avg_heart_rate"
  | "sleep_respiratory_rate"
  | "sleep_spo2_avg_pct"
  | "sleep_wrist_temp_c";

function overnightValue(
  name: string,
  units: string | undefined,
  point: HaeMetricPoint,
): { field: OvernightField; value: number } | null {
  const qty = point.qty ?? point.Avg;
  if (!isFiniteNumber(qty)) return null;
  switch (name) {
    case "heart_rate_variability":
      return qty > 0 ? { field: "sleep_hrv_avg", value: qty } : null;
    case "heart_rate":
      return qty >= 20 && qty <= 250
        ? { field: "sleep_avg_heart_rate", value: qty }
        : null;
    case "respiratory_rate":
      return qty > 0 && qty < 60
        ? { field: "sleep_respiratory_rate", value: qty }
        : null;
    case "blood_oxygen_saturation": {
      const pct = qty <= 1 ? qty * 100 : qty;
      return pct > 50 && pct <= 100
        ? { field: "sleep_spo2_avg_pct", value: pct }
        : null;
    }
    case "apple_sleeping_wrist_temperature": {
      const celsius = /f/i.test(units ?? "") ? ((qty - 32) * 5) / 9 : qty;
      return celsius > 25 && celsius < 45
        ? { field: "sleep_wrist_temp_c", value: celsius }
        : null;
    }
    default:
      return null;
  }
}

function mapDailyAndSleep(metrics: HaeMetric[]) {
  const daily = new Map<string, AppleHealthDailyMetricsPayload>();
  const sleep = new Map<string, AppleHealthSleepPayload>();
  const dailyFor = (date: string) => {
    const row = daily.get(date) ?? { date };
    daily.set(date, row);
    return row;
  };
  const sleepFor = (date: string) => {
    const row = sleep.get(date) ?? { date };
    sleep.set(date, row);
    return row;
  };

  // Wrist temperature: date -> readings, averaged once every metric is read.
  const wristTemp = new Map<string, number[]>();
  // Resting HR: date -> readings. An hourly export sends several a day; the
  // day's value is their mean (as the Health app shows it), not the last
  // hour's, which read 73-85 on days that averaged near 58.
  const restingHr = new Map<string, number[]>();
  const overnightSamples: OvernightSample[] = [];
  const morningDaylight = new Map<string, number>();

  for (const metric of metrics) {
    const name = metric.name ?? "";
    if (name === "time_in_daylight") {
      // Only an hourly export says when the light was; a daily total is
      // ignored rather than credited to the morning.
      if (!isIntraday(metric)) continue;
      for (const point of metric.data ?? []) {
        const hour = localHour(point.date);
        const date = toIsoDate(point.date);
        const qty = point.qty;
        if (date == null || hour == null || !isFiniteNumber(qty)) continue;
        if (hour < MORNING_START_HOUR || hour >= MORNING_END_HOUR) continue;
        const minutes = metric.units === "hr" ? qty * 60 : qty;
        morningDaylight.set(date, (morningDaylight.get(date) ?? 0) + minutes);
      }
      continue;
    }
    if (isIntraday(metric)) {
      const bucket = bucketMinutes(metric);
      for (const point of metric.data ?? []) {
        const reading = overnightValue(name, metric.units, point);
        const hour = localHour(point.date);
        if (!reading || hour == null) continue;
        // Wrist temperature is one reading per night, whenever it is stamped.
        if (reading.field === "sleep_wrist_temp_c") {
          const date = nightDate(point.date);
          if (date)
            wristTemp.set(date, [
              ...(wristTemp.get(date) ?? []),
              reading.value,
            ]);
          continue;
        }
        const sampleMetric = SAMPLE_METRIC[reading.field];
        const sampleLocal = toLocalDateTime(point.date);
        if (!sampleMetric || !sampleLocal || !isNightHour(hour)) continue;
        overnightSamples.push({
          metric: sampleMetric,
          sampleLocal,
          bucketMinutes: bucket,
          value: Math.round(reading.value * 100) / 100,
        });
      }
      if (OVERNIGHT_METRICS.has(name)) continue;
    }
    for (const point of metric.data ?? []) {
      const date = toIsoDate(point.date);
      if (!date) continue;
      const qty = point.qty ?? point.Avg;

      if (name === "step_count" && isFiniteNumber(qty)) {
        const row = dailyFor(date);
        row.steps = Math.round((row.steps ?? 0) + qty);
      } else if (
        name === "resting_heart_rate" &&
        isFiniteNumber(qty) &&
        qty > 0
      ) {
        restingHr.set(date, [...(restingHr.get(date) ?? []), qty]);
      } else if (
        (name === "vo2_max" || name === "vo2max") &&
        isFiniteNumber(qty) &&
        qty > 0
      ) {
        dailyFor(date).vo2_max = qty;
      } else if (name === "apple_exercise_time" && isFiniteNumber(qty)) {
        const row = dailyFor(date);
        row.exercise_minutes = Math.min(
          1440,
          (row.exercise_minutes ?? 0) + qty,
        );
      } else if (name === "active_energy" && isFiniteNumber(qty)) {
        const kcal = metric.units === "kJ" ? qty / KJ_PER_KCAL : qty;
        const row = dailyFor(date);
        row.active_energy_kcal = (row.active_energy_kcal ?? 0) + kcal;
      } else if (name === "heart_rate_variability" && isFiniteNumber(qty)) {
        sleepFor(date).hrv = qty;
      } else if (name === "sleep_analysis") {
        const row = sleepFor(date);
        const staged = (point.core ?? 0) + (point.deep ?? 0) + (point.rem ?? 0);
        const total = point.totalSleep ?? (staged > 0 ? staged : point.asleep);
        const asleepMinutes = hoursToMinutes(metric.units, total);
        if (asleepMinutes != null && asleepMinutes > 0) {
          row.sleep_duration_minutes = asleepMinutes;
        }
        row.deep_sleep_minutes = hoursToMinutes(metric.units, point.deep);
        row.rem_sleep_minutes = hoursToMinutes(metric.units, point.rem);
        row.core_sleep_minutes = hoursToMinutes(metric.units, point.core);
        row.awake_minutes = hoursToMinutes(metric.units, point.awake);
        const inBed =
          hoursToMinutes(metric.units, point.inBed) ||
          minutesBetween(point.inBedStart, point.inBedEnd) ||
          minutesBetween(point.sleepStart, point.sleepEnd);
        if (inBed) row.time_in_bed_minutes = Math.min(1440, Math.round(inBed));
        // Watch-measured sleep onset and wake, falling back to the iPhone's
        // in-bed window. Onset runs a few minutes after lights out.
        const bedtime =
          toLocalClockTime(point.sleepStart) ??
          toLocalClockTime(point.inBedStart);
        const wake =
          toLocalClockTime(point.sleepEnd) ?? toLocalClockTime(point.inBedEnd);
        if (bedtime) row.bedtime_local = bedtime;
        if (wake) row.wake_time_local = wake;
      }
    }
  }

  for (const [date, values] of restingHr) {
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const bpm = Math.round(mean * 10) / 10;
    // Also on the recovery check-in, which is what /recovery charts.
    dailyFor(date).resting_heart_rate = bpm;
    sleepFor(date).resting_heart_rate = bpm;
  }

  for (const [date, values] of wristTemp) {
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    sleepFor(date).sleep_wrist_temp_c = Math.round(mean * 100) / 100;
  }

  return {
    overnightSamples,
    morningDaylight: [...morningDaylight.entries()].map(([date, minutes]) => ({
      date,
      minutes: Math.round(minutes),
    })),
    dailyMetrics: [...daily.values()].map((row) =>
      row.active_energy_kcal != null
        ? {
            ...row,
            active_energy_kcal: Math.round(row.active_energy_kcal * 10) / 10,
          }
        : row,
    ),
    sleep: [...sleep.values()].map(
      (row) =>
        Object.fromEntries(
          Object.entries(row).filter(([, value]) => value !== undefined),
        ) as AppleHealthSleepPayload,
    ),
  };
}

function quantity(value: Quantity | undefined): number | undefined {
  return isFiniteNumber(value?.qty) && value.qty > 0 ? value.qty : undefined;
}

export type HealthAutoExportOptions = {
  /** Zone 2 heart rate band, bpm; rides with per-interval HR get real minutes. */
  zone2Bpm?: [number, number] | null;
  /** Zone 2 power band, watts; wins over heart rate when a ride has power. */
  zone2Watts?: [number, number] | null;
  /**
   * Which band credits Zone 2 minutes: "power" (default, heart rate as the
   * fallback) or "heart_rate" (no fallback).
   */
  zone2CreditBy?: "power" | "heart_rate";
  /**
   * Work interval minutes of the VO2 ride the program plans, by local date.
   * A ride on one of these dates whose power shows the intervals is saved
   * as VO2 with each interval's average watts.
   */
  vo2IntervalMinutesByDate?: Record<string, number>;
  /**
   * Local dates the program plans a tempo ride. A ride on one of these dates
   * that shows no VO2 intervals is saved as tempo (program v2.23).
   */
  tempoDates?: string[];
  /** 85% of max heart rate, bpm: minutes at or above it are hard minutes. */
  hardBpm?: number | null;
};

/**
 * Minutes inside the Zone 2 band from per-interval workout heart rate. Each
 * reading covers the gap to the next one (capped at 5 min, 1 min for the
 * last), so the total tracks the ride even if the export interval changes.
 */
export function zone2MinutesFromHeartRate(
  data: HaeWorkout["heartRateData"],
  band: [number, number],
): number | null {
  const points = timedPoints(
    (data ?? []).map((p) => ({ date: p.date, value: p.Avg ?? p.qty })),
  );
  return points ? Math.round(minutesInBand(points, band)) : null;
}

/** Minutes at or above `threshold` bpm (85% of max HR) from workout heart rate. */
export function hardMinutesFromHeartRate(
  data: HaeWorkout["heartRateData"],
  threshold: number,
): number | null {
  const points = timedPoints(
    (data ?? []).map((p) => ({ date: p.date, value: p.Avg ?? p.qty })),
  );
  return points ? Math.round(minutesInBand(points, [threshold, 300])) : null;
}

type TimedPoint = { at: number; value: number; span: number };

/**
 * Sorted readings with the minutes each one covers: the gap to the next
 * reading, capped at 5 min; the last covers the previous gap, capped at 1.
 * Null with fewer than two readings.
 */
function timedPoints(
  raw: { date?: string; value?: number }[],
): TimedPoint[] | null {
  const points = raw
    .map((p) => ({
      at: Date.parse(toIsoDateTime(p.date) ?? ""),
      value: p.value,
    }))
    .filter(
      (p): p is { at: number; value: number } =>
        Number.isFinite(p.at) && isFiniteNumber(p.value),
    )
    .sort((a, b) => a.at - b.at);
  if (points.length < 2) return null;
  return points.map((p, i) => {
    const next = points[i + 1];
    const prev = points[i - 1]!;
    const span = next
      ? Math.min(5, (next.at - p.at) / 60000)
      : Math.min(1, (p.at - prev.at) / 60000);
    return { ...p, span };
  });
}

/** Rounded watts, or null when absent or above 2000 W (a sensor glitch). */
function plausibleWatts(value: number | null) {
  return value == null || value > 2000 ? null : Math.round(value);
}

function minutesInBand(points: TimedPoint[], [low, high]: [number, number]) {
  return points.reduce(
    (sum, p) => (p.value >= low && p.value <= high ? sum + p.span : sum),
    0,
  );
}

/** Mean heart rate per clock minute (epoch minutes) of a workout series. */
function heartRateByMinute(
  heartRate: HaeWorkout["heartRateData"],
): Map<number, number> {
  const samples = new Map<number, number[]>();
  for (const p of heartRate ?? []) {
    const minute = Math.floor(Date.parse(toIsoDateTime(p.date) ?? "") / 60000);
    const bpm = p.Avg ?? p.qty;
    if (!Number.isFinite(minute) || !isFiniteNumber(bpm)) continue;
    samples.set(minute, [...(samples.get(minute) ?? []), bpm]);
  }
  const means = new Map<number, number>();
  for (const [minute, values] of samples) {
    means.set(minute, values.reduce((sum, v) => sum + v, 0) / values.length);
  }
  return means;
}

/**
 * Average watts and minutes inside the Zone 2 power band from the workout's
 * power samples. Zero-watt samples count, as they do in Peloton's average.
 * With a heart rate cap, a minute in the power band whose heart rate is above
 * the cap is not Zone 2 (fatigue, heat, a bad day); minutes without a heart
 * rate reading still count by power.
 */
export function powerSummary(
  data: HaeWorkout["cyclingPower"],
  band: [number, number] | null,
  heartRateCap?: { heartRate: HaeWorkout["heartRateData"]; maxBpm: number },
): {
  avgWatts: number;
  zone2Minutes: number | null;
  best5MinWatts: number | null;
  best20MinWatts: number | null;
} | null {
  const points = timedPoints(
    (data ?? [])
      .filter((p) => !p.units || /^w(atts?)?$/i.test(p.units))
      .map((p) => ({ date: p.date, value: p.qty })),
  );
  if (!points) return null;
  const minutes = points.reduce((sum, p) => sum + p.span, 0);
  if (minutes <= 0) return null;
  const avgWatts =
    points.reduce((sum, p) => sum + p.value * p.span, 0) / minutes;
  if (avgWatts <= 0 || avgWatts > 2000) return null;
  const bpmByMinute = heartRateCap
    ? heartRateByMinute(heartRateCap.heartRate)
    : null;
  const underCap = bpmByMinute
    ? points.filter(
        (p) =>
          (bpmByMinute.get(Math.floor(p.at / 60000)) ?? 0) <=
          heartRateCap!.maxBpm,
      )
    : points;
  return {
    avgWatts: Math.round(avgWatts),
    zone2Minutes: band ? Math.round(minutesInBand(underCap, band)) : null,
    best5MinWatts: plausibleWatts(bestRollingAverage(points, 5)),
    best20MinWatts: plausibleWatts(bestRollingAverage(points, 20)),
  };
}

const WATCH_SOURCE = /watch/i;

/**
 * Heart rate from one source. A chest strap paired to the Peloton reaches
 * Apple Health through Peloton, so when any non-Watch readings exist the
 * Watch's optical readings are dropped rather than blended with them.
 */
export function preferredHeartRate(
  data: HaeWorkout["heartRateData"],
): HaeWorkout["heartRateData"] {
  const points = data ?? [];
  const other = points.filter((p) => p.source && !WATCH_SOURCE.test(p.source));
  return other.length >= 2 ? other : points;
}

function sourcesOf(data: { source?: string }[] | undefined): string[] {
  return [
    ...new Set((data ?? []).map((p) => p.source?.trim()).filter(Boolean)),
  ] as string[];
}

/**
 * Best average over any window of at least `minutes`, time-weighted. Null
 * when the series is shorter than the window.
 */
function bestRollingAverage(points: TimedPoint[], minutes: number) {
  let best: number | null = null;
  for (let i = 0; i < points.length; i += 1) {
    let span = 0;
    let sum = 0;
    for (let j = i; j < points.length && span < minutes; j += 1) {
      span += points[j]!.span;
      sum += points[j]!.value * points[j]!.span;
    }
    if (span < minutes * 0.95) break;
    const avg = sum / span;
    if (best == null || avg > best) best = avg;
  }
  return best;
}

/** The plan's VO2 ride: four work intervals. */
export const VO2_INTERVALS = 4;
/** Work intervals must average this much above the rest of the ride. */
const INTERVAL_CONTRAST = 1.2;

export type Vo2Intervals = {
  /** Average watts of each work interval, in ride order. */
  outputs: number[];
  /** Each interval's start and end, epoch ms, in ride order. */
  windows: { start: number; end: number }[];
};

/**
 * The VO2 work intervals in a ride's power: the `count` strongest
 * non-overlapping windows of `minutes`, time-weighted. Null when the ride has
 * no usable power, is too short, or its best windows are not clearly harder
 * than the rest of the ride (a steady ride on a VO2 day).
 */
export function detectVo2Intervals(
  data: HaeWorkout["cyclingPower"],
  minutes: number,
  count = VO2_INTERVALS,
): Vo2Intervals | null {
  const points = timedPoints(
    (data ?? [])
      .filter((p) => !p.units || /^w(atts?)?$/i.test(p.units))
      .map((p) => ({ date: p.date, value: p.qty })),
  );
  if (!points || minutes <= 0) return null;

  type Window = { start: number; end: number; avg: number };
  const windows: Window[] = [];
  for (let i = 0; i < points.length; i += 1) {
    let span = 0;
    let sum = 0;
    let j = i;
    for (; j < points.length && span < minutes; j += 1) {
      span += points[j]!.span;
      sum += points[j]!.value * points[j]!.span;
    }
    if (span < minutes * 0.95) break;
    windows.push({
      start: points[i]!.at,
      end: points[j - 1]!.at + points[j - 1]!.span * 60000,
      avg: sum / span,
    });
  }

  const picked: Window[] = [];
  for (const w of [...windows].sort((a, b) => b.avg - a.avg)) {
    if (picked.length === count) break;
    if (picked.every((p) => w.end <= p.start || w.start >= p.end)) {
      picked.push(w);
    }
  }
  if (picked.length < count) return null;

  const inPicked = (at: number) =>
    picked.some((p) => at >= p.start && at < p.end);
  let restSpan = 0;
  let restSum = 0;
  for (const p of points) {
    if (inPicked(p.at)) continue;
    restSpan += p.span;
    restSum += p.value * p.span;
  }
  const workAvg = picked.reduce((sum, p) => sum + p.avg, 0) / count;
  const restAvg = restSpan > 0 ? restSum / restSpan : 0;
  if (restSpan < minutes || workAvg < restAvg * INTERVAL_CONTRAST) return null;

  const ordered = picked.sort((a, b) => a.start - b.start);
  const outputs = ordered.map((p) => plausibleWatts(p.avg));
  if (!outputs.every((w): w is number => w != null && w > 0)) return null;
  return {
    outputs,
    windows: ordered.map(({ start, end }) => ({ start, end })),
  };
}

/** Average watts of each VO2 work interval, in ride order (see above). */
export function intervalOutputsFromPower(
  data: HaeWorkout["cyclingPower"],
  minutes: number,
  count = VO2_INTERVALS,
): number[] | null {
  return detectVo2Intervals(data, minutes, count)?.outputs ?? null;
}

/**
 * A planned VO2 day's ride with no power is tagged VO2 when its minutes at or
 * above 85% of max heart rate reach this share of the planned work time
 * (4 x 4 min: 8 minutes). Heart rate lags each rep by a minute or more and
 * the Watch smooths it, so the full 16 minutes never show; a Zone 2 ride
 * shows close to none.
 */
export const VO2_HR_FALLBACK_FRACTION = 0.5;

/**
 * End (epoch ms) of the last minute at or above `threshold` bpm: the end of
 * the last hard effort, standing in for the last interval's end on a ride
 * without power. Null when no minute reaches it.
 */
export function lastHardEffortEnd(
  heartRate: HaeWorkout["heartRateData"],
  threshold: number,
): number | null {
  let last: number | null = null;
  for (const [minute, bpm] of heartRateByMinute(heartRate)) {
    if (bpm >= threshold && (last == null || minute > last)) last = minute;
  }
  return last == null ? null : (last + 1) * 60000;
}

/**
 * Heart rate at `atMs` from the workout series. Each clock minute's mean is
 * placed at the middle of that minute; the value is interpolated between the
 * two minute means either side of `atMs` when both lie within 90 s of it,
 * else taken from the nearest one within 60 s. Null otherwise.
 *
 * Precision at Health Auto Export's "Minutes" grouping: each reading is a
 * 60 s average, and the interval end it is measured from is itself only
 * known to the minute, so the result is HR at roughly 1 min +/- 30-60 s
 * after the rep, smoothed. Expect it 5-15 bpm above a chest strap's true
 * 60 s value on a steep recovery curve. Good for trend, not for a single
 * reading.
 */
export function heartRateAfter(
  heartRate: HaeWorkout["heartRateData"],
  atMs: number,
): number | null {
  const mids = [...heartRateByMinute(heartRate)]
    .map(([minute, bpm]) => ({ at: minute * 60000 + 30000, bpm }))
    .sort((a, b) => a.at - b.at);
  let before: { at: number; bpm: number } | undefined;
  let after: { at: number; bpm: number } | undefined;
  for (const m of mids) {
    if (m.at <= atMs) before = m;
    if (m.at >= atMs && !after) after = m;
  }
  let bpm: number | null = null;
  if (
    before &&
    after &&
    atMs - before.at <= 90000 &&
    after.at - atMs <= 90000
  ) {
    bpm =
      after.at === before.at
        ? before.bpm
        : before.bpm +
          ((after.bpm - before.bpm) * (atMs - before.at)) /
            (after.at - before.at);
  } else {
    const nearest = [before, after]
      .filter((m): m is { at: number; bpm: number } => m != null)
      .sort((a, b) => Math.abs(a.at - atMs) - Math.abs(b.at - atMs))[0];
    if (nearest && Math.abs(nearest.at - atMs) <= 60000) bpm = nearest.bpm;
  }
  return bpmOrNull(bpm ?? undefined);
}

/** Series kept per ride: at most this many points per metric. */
const MAX_SERIES_POINTS = 20000;

/**
 * One metric's samples as a compact series: [offset_seconds, value] from the
 * first sample. bucket_seconds is the common gap when 80% of gaps share it
 * (60 for HAE "Minutes"), else null.
 */
function toSeries(
  metric: CardioSeriesMetric,
  raw: { date?: string; value?: number; source?: string }[],
): CardioSeries | null {
  const points = raw
    .map((p) => ({
      at: Date.parse(toIsoDateTime(p.date) ?? ""),
      value: p.value,
    }))
    .filter(
      (p): p is { at: number; value: number } =>
        Number.isFinite(p.at) && isFiniteNumber(p.value),
    )
    .sort((a, b) => a.at - b.at);
  if (points.length < 2 || points.length > MAX_SERIES_POINTS) return null;
  const first = points[0]!.at;
  const gaps = new Map<number, number>();
  for (let i = 1; i < points.length; i += 1) {
    const gap = Math.round((points[i]!.at - points[i - 1]!.at) / 1000);
    gaps.set(gap, (gaps.get(gap) ?? 0) + 1);
  }
  const [commonGap, commonCount] = [...gaps].sort((a, b) => b[1] - a[1])[0]!;
  return {
    metric,
    startedAt: new Date(first).toISOString(),
    bucketSeconds:
      commonGap >= 1 &&
      commonGap <= 3600 &&
      commonCount >= 0.8 * (points.length - 1)
        ? commonGap
        : null,
    points: points.map((p) => [
      Math.round((p.at - first) / 1000),
      Math.round(p.value * 10) / 10,
    ]),
    sources: sourcesOf(raw),
  };
}

/** A ride's heart rate (one source, as Zone 2 uses), power and cadence. */
export function seriesOfWorkout(workout: HaeWorkout): CardioSeries[] {
  const watts = (workout.cyclingPower ?? []).filter(
    (p) => !p.units || /^w(atts?)?$/i.test(p.units),
  );
  return [
    toSeries(
      "heart_rate",
      (preferredHeartRate(workout.heartRateData) ?? []).map((p) => ({
        date: p.date,
        value: p.Avg ?? p.qty,
        source: p.source,
      })),
    ),
    toSeries(
      "power",
      watts.map((p) => ({ date: p.date, value: p.qty, source: p.source })),
    ),
    toSeries(
      "cadence",
      (workout.cyclingCadence ?? []).map((p) => ({
        date: p.date,
        value: p.qty,
        source: p.source,
      })),
    ),
  ].filter((x): x is CardioSeries => x != null);
}

const WARM_UP_MINUTES = 10;
const MIN_ZONE2_HR_MINUTES = 10;

/**
 * Median heart rate over the minutes spent in the Zone 2 power band, after a
 * 10 minute warm-up. Needs 10 such minutes. Falling over months at the same
 * watts is the aerobic fitness signal.
 */
export function zone2HeartRateFromPower(
  power: HaeWorkout["cyclingPower"],
  heartRate: HaeWorkout["heartRateData"],
  [low, high]: [number, number],
): number | null {
  const minuteOf = (date?: string) =>
    Math.floor(Date.parse(toIsoDateTime(date) ?? "") / 60000);
  const bpmByMinute = new Map<number, number[]>();
  for (const p of heartRate ?? []) {
    const minute = minuteOf(p.date);
    const bpm = p.Avg ?? p.qty;
    if (!Number.isFinite(minute) || !isFiniteNumber(bpm)) continue;
    bpmByMinute.set(minute, [...(bpmByMinute.get(minute) ?? []), bpm]);
  }
  const wattsByMinute = new Map<number, number[]>();
  for (const p of power ?? []) {
    const minute = minuteOf(p.date);
    if (!Number.isFinite(minute) || !isFiniteNumber(p.qty)) continue;
    wattsByMinute.set(minute, [...(wattsByMinute.get(minute) ?? []), p.qty]);
  }
  const minutes = [...wattsByMinute.keys()].sort((a, b) => a - b);
  if (minutes.length === 0) return null;
  const mean = (values: number[]) =>
    values.reduce((sum, v) => sum + v, 0) / values.length;
  const inBand: number[] = [];
  for (const minute of minutes) {
    if (minute < minutes[0]! + WARM_UP_MINUTES) continue;
    const watts = mean(wattsByMinute.get(minute)!);
    const bpm = bpmByMinute.get(minute);
    if (bpm && watts >= low && watts <= high) inBand.push(mean(bpm));
  }
  if (inBand.length < MIN_ZONE2_HR_MINUTES) return null;
  inBand.sort((a, b) => a - b);
  const mid = Math.floor(inBand.length / 2);
  const median =
    inBand.length % 2 === 0
      ? (inBand[mid - 1]! + inBand[mid]!) / 2
      : inBand[mid]!;
  const bpm = Math.round(median);
  return bpm >= 20 && bpm <= 250 ? bpm : null;
}

function mapWorkout(
  workout: HaeWorkout,
  options: HealthAutoExportOptions,
): AppleHealthWorkoutPayload | null {
  const name = workout.name?.trim();
  const start = toIsoDateTime(workout.start);
  if (!name || !start || !RIDE_PATTERN.test(name)) return null;
  const end = toIsoDateTime(workout.end) ?? undefined;
  const durationMinutes = isFiniteNumber(workout.duration)
    ? Math.min(1440, Math.round(workout.duration / 60))
    : undefined;
  const distance = quantity(workout.distance);
  const distanceUnits = workout.distance?.units as keyof typeof METERS;
  const heartRate = preferredHeartRate(workout.heartRateData);
  const power = powerSummary(
    workout.cyclingPower,
    options.zone2Watts ?? null,
    options.zone2Bpm ? { heartRate, maxBpm: options.zone2Bpm[1] } : undefined,
  );
  const heartRateZone2 = options.zone2Bpm
    ? zone2MinutesFromHeartRate(heartRate, options.zone2Bpm)
    : null;
  // Heart rate mode has no power fallback: the power band is stale then, and
  // a value from it would overwrite the stored heart rate value. Power mode
  // caps by the heart rate band's high end and falls back to heart rate on
  // rides with no power.
  const zone2 =
    options.zone2CreditBy === "heart_rate"
      ? heartRateZone2
      : (power?.zone2Minutes ?? heartRateZone2);
  const zone2HeartRate =
    power && options.zone2Watts
      ? zone2HeartRateFromPower(
          workout.cyclingPower,
          heartRate,
          options.zone2Watts,
        )
      : null;
  const heartRateSources = sourcesOf(workout.heartRateData);
  const powerSources = sourcesOf(workout.cyclingPower);
  const vo2Minutes =
    options.vo2IntervalMinutesByDate?.[toIsoDate(workout.start) ?? ""];
  const intervals = vo2Minutes
    ? detectVo2Intervals(workout.cyclingPower, vo2Minutes)
    : null;
  const intervalOutputs = intervals?.outputs ?? null;
  const tempoDay = (options.tempoDates ?? []).includes(
    toIsoDate(workout.start) ?? "",
  );
  const hardMinutes = options.hardBpm
    ? hardMinutesFromHeartRate(heartRate, options.hardBpm)
    : null;
  // No power to find the reps in: a planned VO2 day's ride is VO2 when its
  // heart rate shows the hard work (2026-12-08: Watch only, saved as Zone 2).
  const vo2ByHeartRate =
    !intervals &&
    !power &&
    vo2Minutes != null &&
    hardMinutes != null &&
    hardMinutes >= VO2_HR_FALLBACK_FRACTION * VO2_INTERVALS * vo2Minutes;
  const isVo2 = intervals != null || vo2ByHeartRate;
  // Heart rate recovery after the last rep: its end from power, else the
  // end of the last minute at or above 85% of max.
  const lastRepEnd = intervals
    ? intervals.windows[intervals.windows.length - 1]!.end
    : vo2ByHeartRate && options.hardBpm
      ? lastHardEffortEnd(heartRate, options.hardBpm)
      : null;
  const hrPlus1Min =
    lastRepEnd != null ? heartRateAfter(heartRate, lastRepEnd + 60000) : null;
  const hrPlus2Min =
    lastRepEnd != null ? heartRateAfter(heartRate, lastRepEnd + 120000) : null;

  return {
    // Export v1 has no id; start time is unique per workout.
    workout_id: workout.id?.trim() || `hae:${name}:${start}`,
    workout_type: name,
    session_kind: isVo2 ? "vo2" : tempoDay ? "tempo" : "zone2",
    ...(hardMinutes != null ? { hard_minutes: hardMinutes } : {}),
    ...(intervalOutputs ? { interval_outputs: intervalOutputs } : {}),
    ...(isVo2
      ? {
          interval_structure: `${VO2_INTERVALS} x ${vo2Minutes} min work / ${vo2Minutes} min recovery`,
        }
      : {}),
    ...(hrPlus1Min != null ? { hr_plus_1min: hrPlus1Min } : {}),
    ...(hrPlus2Min != null ? { hr_plus_2min: hrPlus2Min } : {}),
    start,
    end,
    duration_minutes: durationMinutes,
    avg_heart_rate:
      quantity(workout.avgHeartRate) ?? quantity(workout.heartRate?.avg),
    max_heart_rate:
      quantity(workout.maxHeartRate) ?? quantity(workout.heartRate?.max),
    distance_meters:
      distance != null && METERS[distanceUnits]
        ? Math.round(distance * METERS[distanceUnits])
        : undefined,
    source_name: "Health Auto Export",
    ...(power ? { avg_power_watts: power.avgWatts } : {}),
    ...(power?.best5MinWatts != null
      ? { best_5min_watts: power.best5MinWatts }
      : {}),
    ...(power?.best20MinWatts != null
      ? { best_20min_watts: power.best20MinWatts }
      : {}),
    ...(zone2HeartRate != null ? { zone2_heart_rate: zone2HeartRate } : {}),
    ...(heartRateSources.length > 0
      ? { heart_rate_sources: heartRateSources }
      : {}),
    ...(powerSources.length > 0 ? { power_sources: powerSources } : {}),
    ...(zone2 != null
      ? {
          zone2_minutes:
            durationMinutes != null ? Math.min(zone2, durationMinutes) : zone2,
        }
      : {}),
  };
}

function rangeOf(workout: AppleHealthWorkoutPayload) {
  const start = Date.parse(workout.start);
  const end = workout.end
    ? Date.parse(workout.end)
    : start + (workout.duration_minutes ?? 0) * 60000;
  return { start, end };
}

/**
 * Keeps the stronger of two rides that overlap by more than half (power, then
 * heart rate, then length) and fills its missing fields from the other copy.
 */
export function dedupeOverlappingRides(
  workouts: AppleHealthWorkoutPayload[],
): AppleHealthWorkoutPayload[] {
  const kept: AppleHealthWorkoutPayload[] = [];
  const score = (w: AppleHealthWorkoutPayload) =>
    (w.avg_power_watts != null ? 2e9 : 0) +
    (w.avg_heart_rate != null ? 1e9 : 0) +
    (rangeOf(w).end - rangeOf(w).start);
  const merge = (
    winner: AppleHealthWorkoutPayload,
    other: AppleHealthWorkoutPayload,
  ): AppleHealthWorkoutPayload => {
    // Recovery is measured from the copy whose intervals are kept.
    const [first, second] =
      winner.interval_outputs == null && other.interval_outputs != null
        ? [other, winner]
        : [winner, other];
    return {
      ...winner,
      avg_heart_rate: winner.avg_heart_rate ?? other.avg_heart_rate,
      max_heart_rate: winner.max_heart_rate ?? other.max_heart_rate,
      distance_meters: winner.distance_meters ?? other.distance_meters,
      // Power-measured Zone 2 comes with the winner when it has power.
      zone2_minutes: winner.zone2_minutes ?? other.zone2_minutes,
      zone2_heart_rate: winner.zone2_heart_rate ?? other.zone2_heart_rate,
      hard_minutes: winner.hard_minutes ?? other.hard_minutes,
      hr_plus_1min: first.hr_plus_1min ?? second.hr_plus_1min,
      hr_plus_2min: first.hr_plus_2min ?? second.hr_plus_2min,
      ...(winner.interval_outputs == null && other.interval_outputs != null
        ? {
            session_kind: other.session_kind,
            interval_outputs: other.interval_outputs,
            interval_structure: other.interval_structure,
          }
        : winner.session_kind !== "vo2" && other.session_kind === "vo2"
          ? {
              session_kind: other.session_kind,
              interval_structure: other.interval_structure,
            }
          : {}),
    };
  };

  for (const workout of [...workouts].sort((a, b) =>
    a.start.localeCompare(b.start),
  )) {
    const a = rangeOf(workout);
    const clashIndex = kept.findIndex((other) => {
      const b = rangeOf(other);
      const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
      const shorter = Math.min(a.end - a.start, b.end - b.start);
      return shorter > 0 && overlap > shorter / 2;
    });
    if (clashIndex === -1) {
      kept.push(workout);
    } else {
      const other = kept[clashIndex]!;
      kept[clashIndex] =
        score(workout) > score(other)
          ? merge(workout, other)
          : merge(other, workout);
    }
  }
  return kept;
}

function toKcal(value: Quantity | undefined): number | null {
  const qty = quantity(value);
  if (qty == null) return null;
  const units = value?.units?.toLowerCase() ?? "kcal";
  const kcal = Math.round(units === "kj" ? qty / KJ_PER_KCAL : qty);
  return kcal <= 5000 ? kcal : null;
}

/** Rounded heart rate, or null when absent or outside 20-250 bpm. */
function bpmOrNull(value: number | undefined): number | null {
  if (value == null) return null;
  const bpm = Math.round(value);
  return bpm >= 20 && bpm <= 250 ? bpm : null;
}

function mapStrengthWorkout(workout: HaeWorkout): WatchStrengthWorkout | null {
  const name = workout.name?.trim();
  const startedAt = toIsoDateTime(workout.start);
  // The export's local wall-clock date ("2026-10-12 17:30:00 -0500").
  const localDate = toIsoDate(workout.start);
  if (!name || !startedAt || !localDate || !STRENGTH_PATTERN.test(name)) {
    return null;
  }
  const minutes = isFiniteNumber(workout.duration)
    ? Math.round(workout.duration / 60)
    : null;
  return {
    externalId: workout.id?.trim() || `hae:${name}:${startedAt}`,
    workoutType: name,
    localDate,
    startedAt,
    endedAt: toIsoDateTime(workout.end) ?? null,
    durationMinutes:
      minutes != null && minutes >= 1 ? Math.min(600, minutes) : null,
    avgHeartRate: bpmOrNull(
      quantity(workout.avgHeartRate) ?? quantity(workout.heartRate?.avg),
    ),
    maxHeartRate: bpmOrNull(
      quantity(workout.maxHeartRate) ?? quantity(workout.heartRate?.max),
    ),
    activeEnergyKcal: toKcal(
      workout.activeEnergyBurned ?? workout.activeEnergy,
    ),
  };
}

/**
 * A ride copy with power but no heart rate series (Peloton) borrows the series
 * of an overlapping copy that has one (the Watch), so heart rate at Zone 2
 * power can be measured when the two apps split the data.
 */
function shareHeartRateAcrossCopies(workouts: HaeWorkout[]): HaeWorkout[] {
  const rangeOfRaw = (w: HaeWorkout) => ({
    start: Date.parse(toIsoDateTime(w.start) ?? ""),
    end: Date.parse(toIsoDateTime(w.end) ?? ""),
  });
  const rides = workouts.filter(
    (w) =>
      w.name &&
      RIDE_PATTERN.test(w.name) &&
      (w.heartRateData?.length ?? 0) >= 2,
  );
  return workouts.map((w) => {
    if (!w.cyclingPower?.length || (w.heartRateData?.length ?? 0) >= 2)
      return w;
    const a = rangeOfRaw(w);
    const donor = rides.find((other) => {
      const b = rangeOfRaw(other);
      const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
      const shorter = Math.min(a.end - a.start, b.end - b.start);
      return other !== w && shorter > 0 && overlap > shorter / 2;
    });
    return donor ? { ...w, heartRateData: donor.heartRateData } : w;
  });
}

/**
 * Health Auto Export metric names for the dietary totals Cronometer writes
 * to HealthKit, and the payload field each one fills.
 */
const NUTRITION_METRICS: Record<
  string,
  keyof Omit<AppleHealthNutritionPayload, "date">
> = {
  dietary_energy: "calories",
  protein: "protein_g",
  carbohydrates: "carbs_g",
  total_fat: "fat_g",
  fiber: "fiber_g",
};

/** Grams from a mass unit; null for a unit we do not recognise. */
function dietaryGrams(units: string | undefined, qty: number): number | null {
  const unit = (units ?? "g").trim().toLowerCase();
  if (unit === "g" || unit === "gram" || unit === "grams") return qty;
  if (unit === "mg") return qty / 1000;
  if (unit === "kg") return qty * 1000;
  if (unit === "oz") return qty * 28.349523125;
  return null;
}

/** kcal from an energy unit; null for a unit we do not recognise. */
function dietaryKcal(units: string | undefined, qty: number): number | null {
  const unit = (units ?? "kcal").trim().toLowerCase();
  if (unit === "kcal" || unit === "cal" || unit === "calories") return qty;
  if (unit === "kj") return qty / KJ_PER_KCAL;
  return null;
}

/**
 * Daily dietary totals. Points are summed per date, so a daily export and an
 * hourly one give the same total. Values keep two decimals; the sync
 * rounds to whole numbers after working out net carbs.
 */
export function mapNutrition(
  metrics: HaeMetric[],
): AppleHealthNutritionPayload[] {
  const byDate = new Map<string, AppleHealthNutritionPayload>();
  for (const metric of metrics) {
    const field = NUTRITION_METRICS[metric.name ?? ""];
    if (!field) continue;
    for (const point of metric.data ?? []) {
      const date = toIsoDate(point.date);
      const qty = point.qty;
      if (!date || !isFiniteNumber(qty)) continue;
      const value =
        field === "calories"
          ? dietaryKcal(metric.units, qty)
          : dietaryGrams(metric.units, qty);
      if (value == null) continue;
      const row = byDate.get(date) ?? { date };
      row[field] = (row[field] ?? 0) + value;
      byDate.set(date, row);
    }
  }
  // Two decimals: drops float noise (kJ sums) so a resend hashes the same.
  return [...byDate.values()]
    .map(
      (row) =>
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => [
            key,
            typeof value === "number" ? Math.round(value * 100) / 100 : value,
          ]),
        ) as AppleHealthNutritionPayload,
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** One day's walking asymmetry and speed (means of the day's samples). */
export type WalkingDay = {
  date: string;
  /** Walking asymmetry, percent. */
  asymmetryPct: number | null;
  /** Walking speed, m/s. */
  speedMps: number | null;
};

/** Walking readings for the knee gates: a trailing 7-day mean per date. */
export type WalkingReading = WalkingDay & {
  /** Days with data in the window. */
  days: number;
};

/** Days of data a 7-day window needs before it is written. */
export const WALKING_MIN_DAYS = 5;

function speedToMps(units: string | undefined, value: number) {
  const u = (units ?? "").toLowerCase();
  if (u.includes("km")) return value / 3.6;
  if (u.includes("m/s") || u === "mps") return value;
  return value * 0.44704; // mi/hr, the US default
}

/**
 * Walking asymmetry and speed per day in this payload: the mean of the day's
 * samples (asymmetry keeps 0% samples). Health Auto Export can send a week
 * as one request per day, so the 7-day window is built from stored days
 * (walkingWindows), never from one payload.
 */
export function mapWalkingDays(metrics: HaeMetric[]): WalkingDay[] {
  const days = new Map<
    string,
    { asymSum: number; asymN: number; speedSum: number; speedN: number }
  >();
  for (const metric of metrics) {
    const name = (metric.name ?? "").toLowerCase();
    const field = name.includes("asymmetry")
      ? "asym"
      : name === "walking_speed"
        ? "speed"
        : null;
    if (!field) continue;
    const points = (metric.data ?? []).filter((p) => isFiniteNumber(p.qty));
    // Some exports give asymmetry as a fraction (0.03), not percent.
    const fraction =
      field === "asym" &&
      points.some((p) => (p.qty as number) > 0) &&
      points.every((p) => (p.qty as number) <= 1);
    for (const point of points) {
      const date = toIsoDate(point.date);
      if (!date) continue;
      const row = days.get(date) ?? {
        asymSum: 0,
        asymN: 0,
        speedSum: 0,
        speedN: 0,
      };
      const qty = point.qty as number;
      if (field === "asym") {
        const v = fraction ? qty * 100 : qty;
        if (v < 0 || v > 100) continue;
        row.asymSum += v;
        row.asymN += 1;
      } else {
        const v = speedToMps(metric.units, qty);
        if (!(v > 0 && v <= 5)) continue;
        row.speedSum += v;
        row.speedN += 1;
      }
      days.set(date, row);
    }
  }
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, r]) => ({
      date,
      asymmetryPct: r.asymN
        ? Math.round((r.asymSum / r.asymN) * 100) / 100
        : null,
      speedMps: r.speedN
        ? Math.round((r.speedSum / r.speedN) * 1000) / 1000
        : null,
    }))
    .filter((d) => d.asymmetryPct != null || d.speedMps != null);
}

/**
 * Stored *_daily walking rows back into days. Per date, apple_health rows
 * win over imported ones (the PT Tracker import holds days before 11/2).
 */
export function walkingDaysFromTests(
  tests: {
    testDate: string;
    testType: string;
    value: number;
    source: string;
  }[],
): WalkingDay[] {
  const byDate = new Map<string, Map<string, WalkingDay>>();
  for (const t of tests) {
    const field =
      t.testType === "walking_asymmetry_daily"
        ? "asymmetryPct"
        : t.testType === "walking_speed_daily"
          ? "speedMps"
          : null;
    if (!field) continue;
    const days = byDate.get(t.testDate) ?? new Map<string, WalkingDay>();
    const day = days.get(t.source) ?? {
      date: t.testDate,
      asymmetryPct: null,
      speedMps: null,
    };
    day[field] = t.value;
    days.set(t.source, day);
    byDate.set(t.testDate, days);
  }
  return [...byDate.values()]
    .map((days) => days.get("apple_health") ?? [...days.values()][0]!)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Trailing 7-day mean of the stored days for each date in `dates`, written
 * only when the window has WALKING_MIN_DAYS days. Each day weighs the same.
 */
export function walkingWindows(
  stored: WalkingDay[],
  dates: string[],
): WalkingReading[] {
  const byDate = new Map(stored.map((d) => [d.date, d]));
  const mean = (xs: number[]) =>
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const out: WalkingReading[] = [];
  for (const date of [...new Set(dates)].sort()) {
    const window = Array.from({ length: 7 }, (_, i) => addDaysIso(date, -i))
      .map((d) => byDate.get(d))
      .filter((r): r is WalkingDay => r != null);
    if (window.length < WALKING_MIN_DAYS) continue;
    const asym = mean(
      window.flatMap((r) => (r.asymmetryPct == null ? [] : [r.asymmetryPct])),
    );
    const speed = mean(
      window.flatMap((r) => (r.speedMps == null ? [] : [r.speedMps])),
    );
    if (asym == null && speed == null) continue;
    out.push({
      date,
      asymmetryPct: asym == null ? null : Math.round(asym * 10) / 10,
      speedMps: speed == null ? null : Math.round(speed * 100) / 100,
      days: window.length,
    });
  }
  return out;
}

export function mapHealthAutoExport(
  body: HealthAutoExportBody,
  options: HealthAutoExportOptions = {},
): MappedHealthAutoExport {
  const { dailyMetrics, sleep, morningDaylight, overnightSamples } =
    mapDailyAndSleep(body.data?.metrics ?? []);
  const rides = shareHeartRateAcrossCopies(body.data?.workouts ?? [])
    .map((w) => ({ raw: w, payload: mapWorkout(w, options) }))
    .filter(
      (r): r is { raw: HaeWorkout; payload: AppleHealthWorkoutPayload } =>
        r.payload != null,
    );
  const workouts = dedupeOverlappingRides(rides.map((r) => r.payload));
  const workoutSeries = workouts
    .map((kept) => ({
      workoutId: kept.workout_id,
      series: mergedSeries(kept, rides),
    }))
    .filter((w) => w.series.length > 0);
  const strengthWorkouts = (body.data?.workouts ?? [])
    .map(mapStrengthWorkout)
    .filter((w): w is WatchStrengthWorkout => w != null);
  return {
    dailyMetrics,
    sleep,
    morningDaylight,
    workouts,
    strengthWorkouts,
    overnightSamples,
    nutrition: mapNutrition(body.data?.metrics ?? []),
    walking: mapWalkingDays(body.data?.metrics ?? []),
    bloodPressure: mapBloodPressure(body.data?.metrics ?? []),
    workoutSeries,
  };
}

/**
 * A kept ride's series: each metric from the ride itself, else from the
 * overlapping copy dedupe folded into it (the Watch's heart rate, Peloton's
 * power).
 */
function mergedSeries(
  kept: AppleHealthWorkoutPayload,
  rides: { raw: HaeWorkout; payload: AppleHealthWorkoutPayload }[],
): CardioSeries[] {
  const a = rangeOf(kept);
  const copies = rides
    .filter((r) => {
      const b = rangeOf(r.payload);
      const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
      const shorter = Math.min(a.end - a.start, b.end - b.start);
      return shorter > 0 && overlap > shorter / 2;
    })
    .sort(
      (x, y) =>
        Number(y.payload.workout_id === kept.workout_id) -
        Number(x.payload.workout_id === kept.workout_id),
    );
  const byMetric = new Map<CardioSeriesMetric, CardioSeries>();
  for (const copy of copies) {
    for (const series of seriesOfWorkout(copy.raw)) {
      if (!byMetric.has(series.metric)) byMetric.set(series.metric, series);
    }
  }
  return [...byMetric.values()];
}

/**
 * Health Auto Export's "blood_pressure" metric: one point per reading with
 * systolic and diastolic (mmHg). Implausible pairs are dropped; duplicates
 * at the same minute keep the last.
 */
export function mapBloodPressure(metrics: HaeMetric[]): BloodPressureReading[] {
  const byTime = new Map<string, BloodPressureReading>();
  for (const metric of metrics) {
    if ((metric.name ?? "").toLowerCase() !== "blood_pressure") continue;
    for (const point of metric.data ?? []) {
      const at = toLocalDateTime(point.date);
      const sys = point.systolic;
      const dia = point.diastolic;
      if (!at || !isFiniteNumber(sys) || !isFiniteNumber(dia)) continue;
      const systolic = Math.round(sys);
      const diastolic = Math.round(dia);
      if (
        systolic < 60 ||
        systolic > 260 ||
        diastolic < 30 ||
        diastolic > 160
      ) {
        continue;
      }
      if (systolic <= diastolic) continue;
      byTime.set(at, { measuredLocal: at, systolic, diastolic, pulse: null });
    }
  }
  return [...byTime.values()].sort((a, b) =>
    a.measuredLocal.localeCompare(b.measuredLocal),
  );
}
