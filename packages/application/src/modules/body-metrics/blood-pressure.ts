/**
 * Home blood pressure (Apple Health via Health Auto Export). The 7-day average
 * is the number that matters clinically (AHA home monitoring guidance: two
 * readings morning and evening, seated, after 5 min rest). Morning and evening
 * are averaged separately because a morning surge is a separate signal.
 */

export type BloodPressureReading = {
  /** Phone wall-clock time, "YYYY-MM-DDTHH:MM:SS". */
  measuredLocal: string;
  systolic: number;
  diastolic: number;
  pulse: number | null;
};

export interface BloodPressureRepository {
  upsertMany(
    userId: string,
    source: string,
    readings: BloodPressureReading[],
  ): Promise<void>;
  /** Readings with measuredLocal in [fromLocal, toLocal), oldest first. */
  listBetween(
    userId: string,
    fromLocal: string,
    toLocal: string,
  ): Promise<BloodPressureReading[]>;
}

/** Stage 1 hypertension starts here (ACC/AHA 2017): either number. */
export const BP_FLAG_SYSTOLIC = 130;
export const BP_FLAG_DIASTOLIC = 80;
/** Readings before noon count as morning. */
const MORNING_END_HOUR = 12;

export type BloodPressureAverage = {
  systolic: number;
  diastolic: number;
  count: number;
};

export type BloodPressureSummary = {
  week: BloodPressureAverage | null;
  morning: BloodPressureAverage | null;
  evening: BloodPressureAverage | null;
  latest: BloodPressureReading | null;
  /** 7-day average at or above 130/80. */
  flagged: boolean;
};

function average(
  readings: BloodPressureReading[],
): BloodPressureAverage | null {
  if (readings.length === 0) return null;
  const sum = readings.reduce(
    (acc, r) => ({ s: acc.s + r.systolic, d: acc.d + r.diastolic }),
    { s: 0, d: 0 },
  );
  return {
    systolic: Math.round(sum.s / readings.length),
    diastolic: Math.round(sum.d / readings.length),
    count: readings.length,
  };
}

function hourOf(local: string) {
  return Number(local.slice(11, 13));
}

/** Summary of the readings in the 7 days ending on `today` (inclusive). */
export function summarizeBloodPressure(
  readings: BloodPressureReading[],
  today: string,
): BloodPressureSummary {
  const start = new Date(`${today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 6);
  const from = start.toISOString().slice(0, 10);
  const inWeek = readings
    .filter((r) => r.measuredLocal.slice(0, 10) >= from)
    .filter((r) => r.measuredLocal.slice(0, 10) <= today)
    .sort((a, b) => a.measuredLocal.localeCompare(b.measuredLocal));
  const week = average(inWeek);
  return {
    week,
    morning: average(
      inWeek.filter((r) => hourOf(r.measuredLocal) < MORNING_END_HOUR),
    ),
    evening: average(
      inWeek.filter((r) => hourOf(r.measuredLocal) >= MORNING_END_HOUR),
    ),
    latest: inWeek[inWeek.length - 1] ?? null,
    flagged:
      week != null &&
      (week.systolic >= BP_FLAG_SYSTOLIC ||
        week.diastolic >= BP_FLAG_DIASTOLIC),
  };
}
