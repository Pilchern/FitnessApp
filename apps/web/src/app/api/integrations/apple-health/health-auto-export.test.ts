import { describe, expect, it } from "vitest";
import {
  dedupeOverlappingRides,
  detectVo2Intervals,
  hardMinutesFromHeartRate,
  heartRateAfter,
  intervalOutputsFromPower,
  mapBloodPressure,
  mapHealthAutoExport,
  mapWalkingDays,
  walkingDaysFromTests,
  walkingWindows,
  toIsoDateTime,
  toLocalClockTime,
} from "./health-auto-export";

// Synthetic values in Health Auto Export's REST shape (aggregated by day).
const metricsBody = {
  data: {
    metrics: [
      {
        name: "step_count",
        units: "count",
        data: [{ date: "2026-10-08 00:00:00 -0500", qty: 7210, source: "W" }],
      },
      {
        name: "resting_heart_rate",
        units: "count/min",
        data: [{ date: "2026-10-08 00:00:00 -0500", qty: 58 }],
      },
      {
        name: "heart_rate_variability",
        units: "ms",
        data: [{ date: "2026-10-08 00:00:00 -0500", qty: 44.5 }],
      },
      {
        name: "vo2_max",
        units: "ml/(kg·min)",
        data: [{ date: "2026-10-08 00:00:00 -0500", qty: 40.1 }],
      },
      {
        name: "apple_exercise_time",
        units: "min",
        data: [{ date: "2026-10-08 00:00:00 -0500", qty: 32 }],
      },
      {
        name: "active_energy",
        units: "kJ",
        data: [{ date: "2026-10-08 00:00:00 -0500", qty: 2092 }],
      },
      {
        name: "weight_body_mass",
        units: "lb",
        data: [{ date: "2026-10-08 00:00:00 -0500", qty: 180, source: "W" }],
      },
      {
        name: "sleep_analysis",
        units: "hr",
        data: [
          {
            date: "2026-10-08 00:00:00 -0500",
            totalSleep: 7.5,
            asleep: 0,
            core: 4.5,
            deep: 1,
            rem: 2,
            awake: 0.25,
            inBed: 0,
            inBedStart: "2026-10-07 21:45:00 -0500",
            inBedEnd: "2026-10-08 05:45:00 -0500",
            sleepStart: "2026-10-07 21:58:12 -0500",
            sleepEnd: "2026-10-08 05:41:40 -0500",
          },
        ],
      },
    ],
  },
};

describe("mapHealthAutoExport metrics", () => {
  const mapped = mapHealthAutoExport(metricsBody);

  it("maps daily activity and converts kJ to kcal", () => {
    expect(mapped.dailyMetrics).toEqual([
      {
        date: "2026-10-08",
        steps: 7210,
        resting_heart_rate: 58,
        vo2_max: 40.1,
        exercise_minutes: 32,
        active_energy_kcal: 500,
      },
    ]);
  });

  it("maps sleep stages from hours, time in bed from the bed window, and HRV and resting HR", () => {
    expect(mapped.sleep).toEqual([
      {
        date: "2026-10-08",
        resting_heart_rate: 58,
        hrv: 44.5,
        sleep_duration_minutes: 450,
        deep_sleep_minutes: 60,
        rem_sleep_minutes: 120,
        core_sleep_minutes: 270,
        awake_minutes: 15,
        time_in_bed_minutes: 480,
        bedtime_local: "21:58",
        wake_time_local: "05:41",
      },
    ]);
  });

  it("falls back to the in-bed window for bedtime and wake", () => {
    const out = mapHealthAutoExport({
      data: {
        metrics: [
          {
            name: "sleep_analysis",
            units: "hr",
            data: [
              {
                date: "2026-10-09 00:00:00 -0500",
                totalSleep: 7,
                inBedStart: "2026-10-08 21:30:00 -0500",
                inBedEnd: "2026-10-09 06:05:00 -0500",
              },
            ],
          },
        ],
      },
    });
    expect(out.sleep[0]).toMatchObject({
      bedtime_local: "21:30",
      wake_time_local: "06:05",
    });
  });

  it("ignores weight (Withings is the direct source)", () => {
    expect(JSON.stringify(mapped)).not.toContain("180");
  });

  it("accepts the older vo2max name and a plain date", () => {
    const out = mapHealthAutoExport({
      data: {
        metrics: [
          { name: "vo2max", data: [{ date: "2026-10-01", qty: 39.7 }] },
        ],
      },
    });
    expect(out.dailyMetrics).toEqual([{ date: "2026-10-01", vo2_max: 39.7 }]);
  });
});

describe("mapHealthAutoExport workouts", () => {
  const ride = {
    id: "A1",
    name: "Indoor Cycling",
    start: "2026-10-08 19:00:00 -0500",
    end: "2026-10-08 19:30:00 -0500",
    duration: 1800,
    avgHeartRate: { qty: 118, units: "bpm" },
    maxHeartRate: { qty: 131, units: "bpm" },
    distance: { qty: 10, units: "km" },
  };

  it("keeps rides as Zone 2 and converts units", () => {
    const out = mapHealthAutoExport({ data: { workouts: [ride] } });
    expect(out.workouts).toEqual([
      {
        workout_id: "A1",
        workout_type: "Indoor Cycling",
        session_kind: "zone2",
        start: "2026-10-08T19:00:00-05:00",
        end: "2026-10-08T19:30:00-05:00",
        duration_minutes: 30,
        avg_heart_rate: 118,
        max_heart_rate: 131,
        distance_meters: 10000,
        source_name: "Health Auto Export",
      },
    ]);
  });

  it("drops walks and strength workouts", () => {
    const out = mapHealthAutoExport({
      data: {
        workouts: [
          { ...ride, id: "W", name: "Outdoor Walk" },
          { ...ride, id: "S", name: "Traditional Strength Training" },
        ],
      },
    });
    expect(out.workouts).toEqual([]);
  });

  it("reads v2 nested heart rate and builds an id for v1 exports", () => {
    const out = mapHealthAutoExport({
      data: {
        workouts: [
          {
            name: "Cycling",
            start: "2026-10-08 19:00:00 -0500",
            end: "2026-10-08 19:45:00 -0500",
            heartRate: { avg: { qty: 120 }, max: { qty: 140 } },
          },
        ],
      },
    });
    expect(out.workouts[0]?.workout_id).toBe(
      "hae:Cycling:2026-10-08T19:00:00-05:00",
    );
    expect(out.workouts[0]?.avg_heart_rate).toBe(120);
  });

  it("keeps one of two overlapping rides, preferring the one with heart rate", () => {
    const watch = { ...ride, id: "WATCH" };
    const peloton = {
      ...ride,
      id: "PELO",
      start: "2026-10-08 19:01:00 -0500",
      avgHeartRate: undefined,
      maxHeartRate: undefined,
    };
    const out = mapHealthAutoExport({ data: { workouts: [peloton, watch] } });
    expect(out.workouts.map((w) => w.workout_id)).toEqual(["WATCH"]);
  });

  it("keeps back-to-back rides that do not overlap", () => {
    const later = {
      ...ride,
      id: "B2",
      start: "2026-10-08 19:30:00 -0500",
      end: "2026-10-08 20:00:00 -0500",
    };
    expect(
      dedupeOverlappingRides(
        mapHealthAutoExport({ data: { workouts: [ride, later] } }).workouts,
      ),
    ).toHaveLength(2);
  });
});

describe("toLocalClockTime", () => {
  it("keeps the phone's wall-clock hour and minute", () => {
    expect(toLocalClockTime("2026-10-11 21:42:10 -0500")).toBe("21:42");
    expect(toLocalClockTime("2026-10-12T06:05:00Z")).toBe("06:05");
    expect(toLocalClockTime("2026-10-12")).toBeNull();
    expect(toLocalClockTime(undefined)).toBeNull();
  });
});

describe("toIsoDateTime", () => {
  it("normalizes Health Auto Export timestamps", () => {
    expect(toIsoDateTime("2026-08-10 17:08:29 +0200")).toBe(
      "2026-08-10T17:08:29+02:00",
    );
    expect(toIsoDateTime("2026-08-10T17:08:29Z")).toBe("2026-08-10T17:08:29Z");
    expect(toIsoDateTime("nope")).toBeNull();
  });
});

describe("mapHealthAutoExport strength workouts", () => {
  const lift = {
    id: "L1",
    name: "Traditional Strength Training",
    start: "2026-10-12 17:30:00 -0500",
    end: "2026-10-12 18:22:00 -0500",
    duration: 3120,
    heartRate: { avg: { qty: 112.4 }, max: { qty: 151 } },
    activeEnergyBurned: { qty: 1400, units: "kJ" },
  };

  it("keeps Watch strength workouts apart from rides, on their local date", () => {
    const out = mapHealthAutoExport({ data: { workouts: [lift] } });
    expect(out.workouts).toEqual([]);
    expect(out.strengthWorkouts).toEqual([
      {
        externalId: "L1",
        workoutType: "Traditional Strength Training",
        localDate: "2026-10-12",
        startedAt: "2026-10-12T17:30:00-05:00",
        endedAt: "2026-10-12T18:22:00-05:00",
        durationMinutes: 52,
        avgHeartRate: 112,
        maxHeartRate: 151,
        activeEnergyKcal: 335,
      },
    ]);
  });

  it("drops an implausible heart rate rather than the workout", () => {
    const out = mapHealthAutoExport({
      data: {
        workouts: [{ ...lift, heartRate: { avg: { qty: 400 } } }],
      },
    });
    expect(out.strengthWorkouts[0]?.avgHeartRate).toBeNull();
    expect(out.strengthWorkouts[0]?.durationMinutes).toBe(52);
  });

  it("ignores walks", () => {
    const out = mapHealthAutoExport({
      data: { workouts: [{ ...lift, name: "Outdoor Walk" }] },
    });
    expect(out.strengthWorkouts).toEqual([]);
  });
});

describe("mapHealthAutoExport overnight (hourly) metrics", () => {
  const hourly = (hours: [string, number][]) =>
    hours.map(([date, qty]) => ({ date: `${date} -0500`, qty }));

  const body = {
    data: {
      metrics: [
        {
          name: "heart_rate_variability",
          units: "ms",
          data: hourly([
            ["2026-10-12 15:00:00", 30], // daytime: ignored
            ["2026-10-12 23:00:00", 60], // counts toward 10-13
            ["2026-10-13 02:00:00", 70],
            ["2026-10-13 05:00:00", 80],
            ["2026-10-13 07:00:00", 20], // after the window: ignored
          ]),
        },
        {
          name: "heart_rate",
          units: "count/min",
          data: [
            { date: "2026-10-13 01:00:00 -0500", Min: 48, Avg: 52, Max: 60 },
            { date: "2026-10-13 03:00:00 -0500", Min: 49, Avg: 55, Max: 63 },
            { date: "2026-10-13 12:00:00 -0500", Min: 70, Avg: 95, Max: 130 },
          ],
        },
        {
          name: "respiratory_rate",
          units: "count/min",
          data: hourly([
            ["2026-10-13 01:00:00", 14],
            ["2026-10-13 04:00:00", 15],
          ]),
        },
        {
          name: "blood_oxygen_saturation",
          units: "%",
          data: hourly([
            ["2026-10-13 02:00:00", 0.96],
            ["2026-10-13 03:00:00", 0.97],
          ]),
        },
        {
          name: "apple_sleeping_wrist_temperature",
          units: "degF",
          data: hourly([["2026-10-12 22:00:00", 94.1]]),
        },
      ],
    },
  };

  it("returns night-time vitals as samples and wrist temperature on the wake date", () => {
    const out = mapHealthAutoExport(body);
    // Averaging over sleep happens once stored (OvernightMetricsService).
    expect(out.sleep).toEqual([
      { date: "2026-10-13", sleep_wrist_temp_c: 34.5 },
    ]);
    expect(out.overnightSamples).toEqual([
      // 15:00 is daytime and dropped; 07:00 is kept for a late wake.
      {
        metric: "hrv",
        sampleLocal: "2026-10-12T23:00:00",
        bucketMinutes: 60,
        value: 60,
      },
      {
        metric: "hrv",
        sampleLocal: "2026-10-13T02:00:00",
        bucketMinutes: 60,
        value: 70,
      },
      {
        metric: "hrv",
        sampleLocal: "2026-10-13T05:00:00",
        bucketMinutes: 60,
        value: 80,
      },
      {
        metric: "hrv",
        sampleLocal: "2026-10-13T07:00:00",
        bucketMinutes: 60,
        value: 20,
      },
      {
        metric: "heart_rate",
        sampleLocal: "2026-10-13T01:00:00",
        bucketMinutes: 60,
        value: 52,
      },
      {
        metric: "heart_rate",
        sampleLocal: "2026-10-13T03:00:00",
        bucketMinutes: 60,
        value: 55,
      },
      {
        metric: "heart_rate",
        sampleLocal: "2026-10-13T12:00:00",
        bucketMinutes: 60,
        value: 95,
      },
      {
        metric: "respiratory_rate",
        sampleLocal: "2026-10-13T01:00:00",
        bucketMinutes: 60,
        value: 14,
      },
      {
        metric: "respiratory_rate",
        sampleLocal: "2026-10-13T04:00:00",
        bucketMinutes: 60,
        value: 15,
      },
      {
        metric: "spo2",
        sampleLocal: "2026-10-13T02:00:00",
        bucketMinutes: 60,
        value: 96,
      },
      {
        metric: "spo2",
        sampleLocal: "2026-10-13T03:00:00",
        bucketMinutes: 60,
        value: 97,
      },
    ]);
    // Hourly HRV never overwrites the daily `hrv` the baseline is built on.
    expect(out.sleep[0]).not.toHaveProperty("hrv");
    expect(out.dailyMetrics).toEqual([]);
  });

  it("keeps HRV readings off the hour as single readings", () => {
    const out = mapHealthAutoExport({
      data: {
        metrics: [
          {
            name: "heart_rate_variability",
            units: "ms",
            data: [
              { date: "2026-10-13 02:31:05 -0500", qty: 62 },
              { date: "2026-10-13 05:12:40 -0500", qty: 70 },
            ],
          },
        ],
      },
    });
    expect(
      out.overnightSamples.map((s) => [s.sampleLocal, s.bucketMinutes]),
    ).toEqual([
      ["2026-10-13T02:31:05", 0],
      ["2026-10-13T05:12:40", 0],
    ]);
  });

  it("still treats one point per day at midnight as daily HRV", () => {
    const out = mapHealthAutoExport({
      data: {
        metrics: [
          {
            name: "heart_rate_variability",
            units: "ms",
            data: hourly([
              ["2026-10-12 00:00:00", 44],
              ["2026-10-13 00:00:00", 48],
            ]),
          },
        ],
      },
    });
    expect(out.sleep).toEqual([
      { date: "2026-10-12", hrv: 44 },
      { date: "2026-10-13", hrv: 48 },
    ]);
  });
});

describe("mapHealthAutoExport Zone 2 and daylight", () => {
  const ride = {
    id: "ride-1",
    name: "Indoor Cycling",
    start: "2026-10-13 17:00:00 -0500",
    end: "2026-10-13 17:10:00 -0500",
    duration: 600,
    heartRateData: [100, 112, 118, 125, 127, 131, 135, 126, 120, 108].map(
      (bpm, i) => ({
        date: `2026-10-13 17:${String(i).padStart(2, "0")}:00 -0500`,
        Avg: bpm,
      }),
    ),
  };

  it("counts minutes inside the Zone 2 band from workout heart rate", () => {
    const out = mapHealthAutoExport(
      { data: { workouts: [ride] } },
      { zone2Bpm: [110, 128] },
    );
    // 112, 118, 125, 127, 126, 120: six one-minute readings in band.
    expect(out.workouts[0]?.zone2_minutes).toBe(6);
  });

  it("leaves Zone 2 unset without a band or heart rate series", () => {
    expect(
      mapHealthAutoExport({ data: { workouts: [ride] } }).workouts[0],
    ).not.toHaveProperty("zone2_minutes");
    expect(
      mapHealthAutoExport(
        { data: { workouts: [{ ...ride, heartRateData: undefined }] } },
        { zone2Bpm: [110, 128] },
      ).workouts[0],
    ).not.toHaveProperty("zone2_minutes");
  });

  // Ten one-minute power readings: warm-up, eight in 97-130 W, cool-down.
  const cyclingPower = [60, 100, 110, 118, 125, 130, 128, 115, 105, 70].map(
    (watts, i) => ({
      date: `2026-10-13 17:${String(i).padStart(2, "0")}:00 -0500`,
      qty: watts,
      units: "W",
    }),
  );

  it("credits Zone 2 by power when the ride has power samples", () => {
    const out = mapHealthAutoExport(
      { data: { workouts: [{ ...ride, cyclingPower }] } },
      { zone2Bpm: [110, 140], zone2Watts: [97, 130] },
    );
    expect(out.workouts[0]?.zone2_minutes).toBe(8);
    expect(out.workouts[0]?.avg_power_watts).toBe(106);
  });

  it("drops power-band minutes whose heart rate is above the cap", () => {
    const out = mapHealthAutoExport(
      { data: { workouts: [{ ...ride, cyclingPower }] } },
      { zone2Bpm: [110, 128], zone2Watts: [97, 130] },
    );
    // Eight minutes in 97-130 W; 131 and 135 bpm are over the 128 cap.
    expect(out.workouts[0]?.zone2_minutes).toBe(6);
  });

  it("credits by power alone when the ride has no heart rate", () => {
    const out = mapHealthAutoExport(
      {
        data: {
          workouts: [{ ...ride, heartRateData: undefined, cyclingPower }],
        },
      },
      { zone2Bpm: [110, 128], zone2Watts: [97, 130] },
    );
    expect(out.workouts[0]?.zone2_minutes).toBe(8);
  });

  it("credits Zone 2 by heart rate when told to, even with power", () => {
    const out = mapHealthAutoExport(
      { data: { workouts: [{ ...ride, cyclingPower }] } },
      {
        zone2Bpm: [110, 128],
        zone2Watts: [97, 130],
        zone2CreditBy: "heart_rate",
      },
    );
    expect(out.workouts[0]?.zone2_minutes).toBe(6);
    expect(out.workouts[0]?.avg_power_watts).toBe(106);
  });

  it("leaves Zone 2 unset in heart rate mode when the ride has no heart rate", () => {
    const out = mapHealthAutoExport(
      {
        data: {
          workouts: [{ ...ride, heartRateData: undefined, cyclingPower }],
        },
      },
      {
        zone2Bpm: [110, 128],
        zone2Watts: [97, 130],
        zone2CreditBy: "heart_rate",
      },
    );
    expect(out.workouts[0]).not.toHaveProperty("zone2_minutes");
    expect(out.workouts[0]?.avg_power_watts).toBe(106);
  });

  it("falls back to heart rate when the ride has no power", () => {
    const out = mapHealthAutoExport(
      { data: { workouts: [ride] } },
      { zone2Bpm: [110, 128], zone2Watts: [97, 130] },
    );
    expect(out.workouts[0]?.zone2_minutes).toBe(6);
    expect(out.workouts[0]).not.toHaveProperty("avg_power_watts");
  });

  it("keeps the Peloton copy with power and borrows the Watch's heart rate", () => {
    const watch = {
      ...ride,
      id: "WATCH",
      avgHeartRate: { qty: 121, units: "bpm" },
      maxHeartRate: { qty: 135, units: "bpm" },
    };
    const peloton = {
      ...ride,
      id: "PELO",
      start: "2026-10-13 17:00:30 -0500",
      heartRateData: undefined,
      cyclingPower,
    };
    const out = mapHealthAutoExport(
      { data: { workouts: [watch, peloton] } },
      { zone2Bpm: [110, 128], zone2Watts: [97, 130] },
    );
    expect(out.workouts).toHaveLength(1);
    expect(out.workouts[0]).toMatchObject({
      workout_id: "PELO",
      avg_power_watts: 106,
      // The borrowed Watch heart rate caps the power minutes (131, 135 > 128).
      zone2_minutes: 6,
      avg_heart_rate: 121,
      max_heart_rate: 135,
    });
  });

  // 40 one-minute readings: 10 min warm-up at 80 W, 25 min at 115 W with
  // 5 min at 200 W in the middle, then 5 min at 90 W.
  const longRide = (() => {
    const at = (i: number) => {
      const t = new Date(Date.UTC(2026, 9, 14, 22, 0) + i * 60000);
      return `${t.toISOString().slice(0, 10)} ${t.toISOString().slice(11, 19)} +0000`;
    };
    const watts = (i: number) =>
      i < 10 ? 80 : i >= 20 && i < 25 ? 200 : i < 35 ? 115 : 90;
    const bpm = (i: number) => (i < 10 ? 110 : i >= 20 && i < 25 ? 150 : 125);
    const minutes = Array.from({ length: 40 }, (_, i) => i);
    return {
      id: "long-1",
      name: "Indoor Cycling",
      start: at(0),
      end: at(40),
      duration: 2400,
      cyclingPower: minutes.map((i) => ({
        date: at(i),
        qty: watts(i),
        units: "W",
        source: "Peloton",
      })),
      heartRateData: minutes.map((i) => ({
        date: at(i),
        Avg: bpm(i),
        source: "Nick’s Apple Watch",
      })),
    };
  })();

  it("measures best 5 and 20 min power and heart rate at Zone 2 watts", () => {
    const out = mapHealthAutoExport(
      { data: { workouts: [longRide] } },
      { zone2Bpm: [121, 140], zone2Watts: [97, 130] },
    );
    expect(out.workouts[0]).toMatchObject({
      best_5min_watts: 200,
      // Minutes 10-29: 15 at 115 W and 5 at 200 W.
      best_20min_watts: 136,
      zone2_heart_rate: 125,
      heart_rate_sources: ["Nick’s Apple Watch"],
      power_sources: ["Peloton"],
    });
  });

  it("drops best power values a glitch pushes past 2000 W", () => {
    const glitched = {
      ...longRide,
      cyclingPower: longRide.cyclingPower.map((p, i) =>
        i === 30 ? { ...p, qty: 20000 } : p,
      ),
    };
    const out = mapHealthAutoExport(
      { data: { workouts: [glitched] } },
      { zone2Watts: [97, 130] },
    );
    expect(out.workouts[0]).not.toHaveProperty("best_5min_watts");
  });

  it("prefers strap heart rate relayed by Peloton over the Watch", () => {
    const strap = longRide.heartRateData.map((p) => ({
      ...p,
      Avg: p.Avg! - 4,
      source: "Peloton",
    }));
    const out = mapHealthAutoExport(
      {
        data: {
          workouts: [
            {
              ...longRide,
              heartRateData: [...longRide.heartRateData, ...strap],
            },
          ],
        },
      },
      { zone2Watts: [97, 130] },
    );
    expect(out.workouts[0]?.zone2_heart_rate).toBe(121);
  });

  it("borrows the Watch copy's heart rate when Peloton's copy has only power", () => {
    const peloton = { ...longRide, id: "PELO", heartRateData: undefined };
    const watch = { ...longRide, id: "WATCH", cyclingPower: undefined };
    const out = mapHealthAutoExport(
      { data: { workouts: [watch, peloton] } },
      { zone2Watts: [97, 130] },
    );
    expect(out.workouts).toHaveLength(1);
    expect(out.workouts[0]).toMatchObject({
      workout_id: "PELO",
      zone2_heart_rate: 125,
    });
  });

  it("skips heart rate at Zone 2 watts with under 10 minutes in the band", () => {
    const short = {
      ...longRide,
      cyclingPower: longRide.cyclingPower.slice(0, 18),
    };
    const out = mapHealthAutoExport(
      { data: { workouts: [short] } },
      { zone2Watts: [97, 130] },
    );
    expect(out.workouts[0]).not.toHaveProperty("zone2_heart_rate");
    expect(out.workouts[0]).not.toHaveProperty("best_20min_watts");
  });

  it("sums hourly daylight between 05:00 and 09:59 per day", () => {
    const out = mapHealthAutoExport({
      data: {
        metrics: [
          {
            name: "time_in_daylight",
            units: "min",
            data: [
              { date: "2026-10-13 06:00:00 -0500", qty: 4 },
              { date: "2026-10-13 07:00:00 -0500", qty: 9 },
              { date: "2026-10-13 12:00:00 -0500", qty: 30 },
              { date: "2026-10-12 09:00:00 -0500", qty: 3 },
            ],
          },
        ],
      },
    });
    expect(out.morningDaylight).toEqual([
      { date: "2026-10-13", minutes: 13 },
      { date: "2026-10-12", minutes: 3 },
    ]);
  });

  it("ignores a daily daylight total, which says nothing about the morning", () => {
    const out = mapHealthAutoExport({
      data: {
        metrics: [
          {
            name: "time_in_daylight",
            units: "min",
            data: [{ date: "2026-10-13 00:00:00 -0500", qty: 45 }],
          },
        ],
      },
    });
    expect(out.morningDaylight).toEqual([]);
  });
});

describe("mapNutrition", () => {
  it("sums hourly dietary points per date and converts kJ to kcal", () => {
    const mapped = mapHealthAutoExport({
      data: {
        metrics: [
          {
            name: "dietary_energy",
            units: "kJ",
            data: [
              { date: "2026-10-30 08:00:00 -0500", qty: 4184 },
              { date: "2026-10-30 12:00:00 -0500", qty: 2092 },
              { date: "2026-10-31 08:00:00 -0500", qty: 418.4 },
            ],
          },
          {
            name: "protein",
            units: "g",
            data: [
              { date: "2026-10-30 08:00:00 -0500", qty: 50.5 },
              { date: "2026-10-30 12:00:00 -0500", qty: 60 },
            ],
          },
          {
            name: "carbohydrates",
            units: "g",
            data: [{ date: "2026-10-30 12:00:00 -0500", qty: 120 }],
          },
          {
            name: "total_fat",
            units: "g",
            data: [{ date: "2026-10-30 12:00:00 -0500", qty: 40 }],
          },
          {
            name: "fiber",
            units: "mg",
            data: [{ date: "2026-10-30 12:00:00 -0500", qty: 15000 }],
          },
        ],
      },
    });

    expect(mapped.nutrition).toEqual([
      {
        date: "2026-10-30",
        calories: 1500,
        protein_g: 110.5,
        carbs_g: 120,
        fat_g: 40,
        fiber_g: 15,
      },
      { date: "2026-10-31", calories: 100 },
    ]);
    // Dietary metrics feed nothing else.
    expect(mapped.dailyMetrics).toEqual([]);
    expect(mapped.sleep).toEqual([]);
  });

  it("returns no nutrition when the export has no dietary metrics", () => {
    const mapped = mapHealthAutoExport({
      data: {
        metrics: [
          {
            name: "step_count",
            units: "count",
            data: [{ date: "2026-10-30 00:00:00 -0500", qty: 9000 }],
          },
        ],
      },
    });
    expect(mapped.nutrition).toEqual([]);
    expect(mapped.dailyMetrics).toEqual([{ date: "2026-10-30", steps: 9000 }]);
  });

  it("keeps kcal as is and drops points in an unknown unit", () => {
    const mapped = mapHealthAutoExport({
      data: {
        metrics: [
          {
            name: "dietary_energy",
            units: "kcal",
            data: [{ date: "2026-10-30", qty: 2400 }],
          },
          {
            name: "protein",
            units: "cups",
            data: [{ date: "2026-10-30", qty: 3 }],
          },
        ],
      },
    });
    expect(mapped.nutrition).toEqual([{ date: "2026-10-30", calories: 2400 }]);
  });
});

describe("walking", () => {
  const day = (d: number) => `2026-11-0${d} 08:00:00 -0600`;

  it("maps each day to the mean of its samples, 0% kept", () => {
    const days = mapWalkingDays([
      {
        name: "walking_asymmetry_percentage",
        units: "%",
        data: [
          { date: day(5), qty: 4 },
          { date: day(5), qty: 0 },
          { date: day(6), qty: 3 },
        ],
      },
      {
        name: "walking_speed",
        units: "km/hr",
        data: [{ date: day(6), qty: 3.6 }],
      },
      { name: "step_count", data: [{ date: day(6), qty: 9000 }] },
    ]);
    expect(days).toEqual([
      { date: "2026-11-05", asymmetryPct: 2, speedMps: null },
      { date: "2026-11-06", asymmetryPct: 3, speedMps: 1 },
    ]);
  });

  it("reads fractions as percent", () => {
    const days = mapWalkingDays([
      {
        name: "walking_asymmetry_percentage",
        data: [{ date: day(5), qty: 0.04 }],
      },
    ]);
    expect(days).toEqual([
      { date: "2026-11-05", asymmetryPct: 4, speedMps: null },
    ]);
  });

  it("builds the 7-day mean from stored days, one-day payloads included", () => {
    const stored = [1, 2, 3, 4, 5, 6].map((d) => ({
      date: `2026-11-0${d}`,
      asymmetryPct: d,
      speedMps: 1,
    }));
    // A one-day payload for 11/6 still gets a reading from the stored week.
    expect(walkingWindows(stored, ["2026-11-06"])).toEqual([
      { date: "2026-11-06", asymmetryPct: 3.5, speedMps: 1, days: 6 },
    ]);
    // 11/4 has only 4 days in its window: not written.
    expect(walkingWindows(stored, ["2026-11-04"])).toEqual([]);
  });

  it("prefers apple_health over imported days on the same date", () => {
    const days = walkingDaysFromTests([
      {
        testDate: "2026-11-01",
        testType: "walking_asymmetry_daily",
        value: 9,
        source: "pt_tracker_import",
      },
      {
        testDate: "2026-11-01",
        testType: "walking_asymmetry_daily",
        value: 2,
        source: "apple_health",
      },
      {
        testDate: "2026-11-01",
        testType: "walking_speed_daily",
        value: 1.1,
        source: "apple_health",
      },
      {
        testDate: "2026-10-31",
        testType: "walking_speed_daily",
        value: 0.9,
        source: "pt_tracker_import",
      },
      {
        testDate: "2026-10-31",
        testType: "walking_asymmetry",
        value: 5,
        source: "apple_health",
      },
    ]);
    expect(days).toEqual([
      { date: "2026-10-31", asymmetryPct: null, speedMps: 0.9 },
      { date: "2026-11-01", asymmetryPct: 2, speedMps: 1.1 },
    ]);
  });
});

describe("resting heart rate", () => {
  it("averages a day's hourly readings instead of keeping the last", () => {
    const mapped = mapHealthAutoExport({
      data: {
        metrics: [
          {
            name: "resting_heart_rate",
            units: "count/min",
            data: [
              { date: "2026-11-02 03:00:00 -0600", qty: 50 },
              { date: "2026-11-02 09:00:00 -0600", qty: 58 },
              { date: "2026-11-02 18:00:00 -0600", qty: 73 },
              { date: "2026-11-03 04:00:00 -0600", qty: 60 },
            ],
          },
        ],
      },
    });
    const rhr = (date: string) =>
      mapped.dailyMetrics.find((d) => d.date === date)?.resting_heart_rate;
    expect(rhr("2026-11-02")).toBe(60.3);
    expect(rhr("2026-11-03")).toBe(60);
    expect(
      mapped.sleep.find((s) => s.date === "2026-11-02")?.resting_heart_rate,
    ).toBe(60.3);
  });
});

describe("VO2 rides from the power series", () => {
  // 36 one-minute readings, the plan's 4 x 3 ride: 10 min warm-up at 80 W,
  // four 3 min intervals with 3 min easy at 70 W between, 5 min cool-down.
  const work = [120, 126, 131, 128];
  const watts = (i: number) => {
    if (i < 10) return 80;
    const k = Math.floor((i - 10) / 6);
    if (k < 4 && (i - 10) % 6 < 3) return work[k]!;
    return i >= 31 ? 60 : 70;
  };
  const at = (i: number) =>
    `2026-11-19 17:${String(i).padStart(2, "0")}:00 -0600`;
  const vo2Ride = {
    id: "vo2-1",
    name: "Indoor Cycling",
    start: at(0),
    end: at(36),
    duration: 36 * 60,
    cyclingPower: Array.from({ length: 36 }, (_, i) => ({
      date: at(i),
      qty: watts(i),
      units: "W",
    })),
  };
  const steady = {
    ...vo2Ride,
    cyclingPower: vo2Ride.cyclingPower.map((p, i) => ({
      ...p,
      qty: 85 + (i % 3),
    })),
  };

  it("finds each work interval's average watts, in order", () => {
    expect(intervalOutputsFromPower(vo2Ride.cyclingPower, 3)).toEqual(work);
  });

  it("finds nothing in a steady ride, a short ride or without power", () => {
    expect(intervalOutputsFromPower(steady.cyclingPower, 3)).toBeNull();
    expect(
      intervalOutputsFromPower(vo2Ride.cyclingPower.slice(0, 14), 3),
    ).toBeNull();
    expect(intervalOutputsFromPower(undefined, 3)).toBeNull();
  });

  it("saves a planned VO2 day's ride as VO2 with interval outputs", () => {
    const out = mapHealthAutoExport(
      { data: { workouts: [vo2Ride] } },
      { vo2IntervalMinutesByDate: { "2026-11-19": 3 } },
    );
    expect(out.workouts[0]).toMatchObject({
      session_kind: "vo2",
      interval_outputs: work,
      interval_structure: "4 x 3 min work / 3 min recovery",
      avg_power_watts: expect.any(Number),
    });
  });

  it("keeps Zone 2 off the VO2 days and for a steady ride on one", () => {
    const other = mapHealthAutoExport(
      { data: { workouts: [vo2Ride] } },
      { vo2IntervalMinutesByDate: { "2026-11-24": 3 } },
    ).workouts[0];
    expect(other?.session_kind).toBe("zone2");
    expect(other).not.toHaveProperty("interval_outputs");
    const easy = mapHealthAutoExport(
      { data: { workouts: [steady] } },
      { vo2IntervalMinutesByDate: { "2026-11-19": 3 } },
    ).workouts[0];
    expect(easy?.session_kind).toBe("zone2");
  });

  it("keeps the intervals when the Watch copy wins the overlap", () => {
    const [mapped] = mapHealthAutoExport(
      { data: { workouts: [vo2Ride] } },
      { vo2IntervalMinutesByDate: { "2026-11-19": 3 } },
    ).workouts;
    const watch = {
      ...mapped!,
      workout_id: "watch",
      session_kind: "zone2" as const,
      interval_outputs: undefined,
      interval_structure: undefined,
      // Longer, so it outscores the copy with the intervals.
      end: undefined,
      duration_minutes: 60,
    };
    const [kept] = dedupeOverlappingRides([mapped!, watch]);
    expect(kept).toMatchObject({
      workout_id: "watch",
      session_kind: "vo2",
      interval_outputs: work,
    });
  });
});

describe("tempo rides and hard minutes (program v2.23)", () => {
  const at = (i: number) =>
    `2026-12-10 17:${String(i).padStart(2, "0")}:00 -0600`;
  // 40 one-minute readings: 10 easy at 120, 25 at 150, 5 at 168.
  const bpm = (i: number) => (i < 10 ? 120 : i < 35 ? 150 : 168);
  const ride = {
    id: "tempo-1",
    name: "Indoor Cycling",
    start: at(0),
    end: at(40),
    duration: 40 * 60,
    heartRateData: Array.from({ length: 40 }, (_, i) => ({
      date: at(i),
      Avg: bpm(i),
      units: "count/min",
    })),
  };

  it("counts minutes at or above the hard threshold", () => {
    expect(hardMinutesFromHeartRate(ride.heartRateData, 163)).toBe(5);
    expect(hardMinutesFromHeartRate(undefined, 163)).toBeNull();
  });

  it("saves a planned tempo day's ride as tempo with hard minutes", () => {
    const [w] = mapHealthAutoExport(
      { data: { workouts: [ride] } },
      { tempoDates: ["2026-12-10"], hardBpm: 163 },
    ).workouts;
    expect(w).toMatchObject({ session_kind: "tempo", hard_minutes: 5 });
  });

  it("stays Zone 2 on other days and without a threshold", () => {
    const [w] = mapHealthAutoExport(
      { data: { workouts: [ride] } },
      { tempoDates: ["2026-12-11"] },
    ).workouts;
    expect(w?.session_kind).toBe("zone2");
    expect(w).not.toHaveProperty("hard_minutes");
  });
});

describe("mapBloodPressure", () => {
  it("keeps plausible readings at their wall-clock time", () => {
    const readings = mapBloodPressure([
      {
        name: "blood_pressure",
        units: "mmHg",
        data: [
          { date: "2026-12-21 07:05:00 -0600", systolic: 122, diastolic: 78 },
          {
            date: "2026-12-21 19:40:00 -0600",
            systolic: 118.4,
            diastolic: 75.6,
          },
          { date: "2026-12-21 20:00:00 -0600", systolic: 70, diastolic: 90 },
          { date: "2026-12-21 21:00:00 -0600", systolic: 300, diastolic: 90 },
        ],
      },
      { name: "step_count", data: [{ date: "2026-12-21", qty: 5000 }] },
    ]);
    expect(readings).toEqual([
      {
        measuredLocal: "2026-12-21T07:05:00",
        systolic: 122,
        diastolic: 78,
        pulse: null,
      },
      {
        measuredLocal: "2026-12-21T19:40:00",
        systolic: 118,
        diastolic: 76,
        pulse: null,
      },
    ]);
  });
});

describe("the 19 metric names the Fitness Metrics automation sends", () => {
  // Synthetic, one metric per request, in Health Auto Export's v2 shape.
  const day = "2026-12-14 00:00:00 -0600";
  const at = (hh: string) => `2026-12-14 ${hh}:00:00 -0600`;
  const cases: {
    name: string;
    units: string;
    data: Record<string, unknown>[];
    lands: (out: ReturnType<typeof mapHealthAutoExport>) => unknown;
  }[] = [
    {
      name: "step_count",
      units: "count",
      data: [{ date: day, qty: 8000 }],
      lands: (o) => o.dailyMetrics[0]?.steps,
    },
    {
      name: "apple_exercise_time",
      units: "min",
      data: [{ date: day, qty: 30 }],
      lands: (o) => o.dailyMetrics[0]?.exercise_minutes,
    },
    {
      name: "active_energy",
      units: "kcal",
      data: [{ date: day, qty: 500 }],
      lands: (o) => o.dailyMetrics[0]?.active_energy_kcal,
    },
    {
      name: "resting_heart_rate",
      units: "count/min",
      data: [{ date: day, qty: 55 }],
      lands: (o) => o.dailyMetrics[0]?.resting_heart_rate,
    },
    {
      name: "time_in_daylight",
      units: "min",
      data: [
        { date: at("07"), qty: 20 },
        { date: at("08"), qty: 10 },
      ],
      lands: (o) => o.morningDaylight[0]?.minutes,
    },
    {
      name: "sleep_analysis",
      units: "hr",
      data: [
        {
          date: day,
          totalSleep: 7,
          core: 4,
          deep: 1,
          rem: 2,
          sleepStart: "2026-12-13 22:00:00 -0600",
          sleepEnd: "2026-12-14 05:30:00 -0600",
        },
      ],
      lands: (o) => o.sleep[0]?.sleep_duration_minutes,
    },
    ...(
      [
        ["heart_rate", "count/min", 52, "heart_rate"],
        ["heart_rate_variability", "ms", 45, "hrv"],
        ["respiratory_rate", "count/min", 14, "respiratory_rate"],
        ["blood_oxygen_saturation", "%", 96, "spo2"],
      ] as const
    ).map(([name, units, qty, metric]) => ({
      name,
      units,
      data: [
        { date: at("02"), qty, Avg: qty },
        { date: at("03"), qty, Avg: qty },
      ],
      lands: (o: ReturnType<typeof mapHealthAutoExport>) =>
        o.overnightSamples.find((x) => x.metric === metric),
    })),
    {
      name: "apple_sleeping_wrist_temperature",
      units: "degC",
      data: [{ date: at("05"), qty: 35.1 }],
      lands: (o) => o.sleep[0]?.sleep_wrist_temp_c,
    },
    ...(
      [
        ["dietary_energy", "kcal", 2400, "calories"],
        ["protein", "g", 180, "protein_g"],
        ["carbohydrates", "g", 250, "carbs_g"],
        ["total_fat", "g", 70, "fat_g"],
        ["fiber", "g", 35, "fiber_g"],
      ] as const
    ).map(([name, units, qty, field]) => ({
      name,
      units,
      data: [{ date: day, qty }],
      lands: (o: ReturnType<typeof mapHealthAutoExport>) =>
        o.nutrition[0]?.[field],
    })),
    {
      name: "walking_speed",
      units: "km/hr",
      data: [{ date: day, qty: 5 }],
      lands: (o) => o.walking[0]?.speedMps,
    },
    {
      name: "walking_asymmetry_percentage",
      units: "%",
      data: [{ date: day, qty: 2 }],
      lands: (o) => o.walking[0]?.asymmetryPct,
    },
    {
      name: "blood_pressure",
      units: "mmHg",
      data: [{ date: at("08"), systolic: 120, diastolic: 78 }],
      lands: (o) => o.bloodPressure[0]?.systolic,
    },
  ];

  it("covers all 19", () => {
    expect(cases).toHaveLength(19);
  });

  it.each(cases)("$name is read", ({ name, units, data, lands }) => {
    const out = mapHealthAutoExport({
      data: { metrics: [{ name, units, data }] },
    });
    expect(lands(out)).toBeTruthy();
  });
});

/** "YYYY-MM-DD HH:MM:00 -0600", `i` minutes after a local start time. */
function clockAt(date: string, hh: number, mm: number, i: number) {
  const total = hh * 60 + mm + i;
  const h = String(Math.floor(total / 60)).padStart(2, "0");
  const m = String(total % 60).padStart(2, "0");
  return `${date} ${h}:${m}:00 -0600`;
}

describe("VO2 tagging without power (the 2026-12-08 ride)", () => {
  // Synthetic Watch-only 4 x 4 ride, 45 one-minute readings: 10 min warm-up
  // at 125, four 4 min reps reaching 170+ (heart rate lags the first
  // minute), 4 min easy at 140 between, cool-down at 130.
  const at = (i: number) => clockAt("2026-12-08", 15, 30, i);
  const bpm = (i: number) => {
    if (i < 10) return 125;
    const k = Math.floor((i - 10) / 8);
    const r = (i - 10) % 8;
    if (k < 4 && r < 4) return r === 0 ? 150 : 172;
    if (k < 4 && r === 4) return 155;
    return i >= 42 ? 130 : 140;
  };
  const ride = {
    id: "watch-vo2",
    name: "Indoor Cycling",
    start: at(0),
    end: at(45),
    duration: 45 * 60,
    heartRateData: Array.from({ length: 45 }, (_, i) => ({
      date: at(i),
      Avg: bpm(i),
      source: "Apple Watch",
    })),
  };
  const options = {
    vo2IntervalMinutesByDate: { "2026-12-08": 4 },
    hardBpm: 163,
  };

  it("is VO2 with the plan's structure, no outputs, and HR recovery", () => {
    const [w] = mapHealthAutoExport(
      { data: { workouts: [ride] } },
      options,
    ).workouts;
    expect(w).toMatchObject({
      session_kind: "vo2",
      hard_minutes: 12,
      interval_structure: "4 x 4 min work / 4 min recovery",
      // The last rep's hard minutes end at 16:08 (i = 38). +60 s falls
      // halfway between the 16:08 (155) and 16:09 (140) minute means;
      // +120 s between two 140s.
      hr_plus_1min: 148,
      hr_plus_2min: 140,
    });
    expect(w).not.toHaveProperty("interval_outputs");
  });

  it("stays Zone 2 for an easy ride on the same day", () => {
    const easy = {
      ...ride,
      heartRateData: ride.heartRateData.map((p) => ({ ...p, Avg: 128 })),
    };
    const [w] = mapHealthAutoExport(
      { data: { workouts: [easy] } },
      options,
    ).workouts;
    expect(w?.session_kind).toBe("zone2");
    expect(w).not.toHaveProperty("hr_plus_1min");
  });

  it("stays Zone 2 off the VO2 days and without a hard threshold", () => {
    expect(
      mapHealthAutoExport(
        { data: { workouts: [ride] } },
        { vo2IntervalMinutesByDate: { "2026-12-09": 4 }, hardBpm: 163 },
      ).workouts[0]?.session_kind,
    ).toBe("zone2");
    expect(
      mapHealthAutoExport(
        { data: { workouts: [ride] } },
        { vo2IntervalMinutesByDate: { "2026-12-08": 4 } },
      ).workouts[0]?.session_kind,
    ).toBe("zone2");
  });
});

describe("power to interval outputs, recovery and the stored series", () => {
  // Synthetic Peloton 4 x 4 copy (power, no heart rate) and a Watch copy
  // (heart rate) of the same ride, one-minute grouping.
  const at = (i: number) => clockAt("2026-12-15", 15, 30, i);
  const work = [205, 210, 214, 208];
  const watts = (i: number) => {
    if (i < 10) return 110;
    const k = Math.floor((i - 10) / 8);
    if (k < 4 && (i - 10) % 8 < 4) return work[k]!;
    return 100;
  };
  const bpm = (i: number) => {
    if (i < 10) return 125;
    const k = Math.floor((i - 10) / 8);
    const r = (i - 10) % 8;
    if (k < 4 && r < 4) return 168;
    return k < 4 && r === 4 ? 150 : 135;
  };
  const peloton = {
    id: "peloton",
    name: "Indoor Cycling",
    start: at(0),
    end: at(45),
    duration: 45 * 60,
    cyclingPower: Array.from({ length: 45 }, (_, i) => ({
      date: at(i),
      qty: watts(i),
      units: "W",
      source: "Peloton",
    })),
    cyclingCadence: Array.from({ length: 45 }, (_, i) => ({
      date: at(i),
      qty: 85,
      units: "count/min",
      source: "Peloton",
    })),
  };
  const watch = {
    id: "watch",
    name: "Indoor Cycling",
    start: at(0),
    end: at(44),
    duration: 44 * 60,
    heartRateData: Array.from({ length: 45 }, (_, i) => ({
      date: at(i),
      Avg: bpm(i),
      source: "Apple Watch",
    })),
  };
  const options = {
    vo2IntervalMinutesByDate: { "2026-12-15": 4 },
    hardBpm: 163,
  };

  it("finds the four reps and their times", () => {
    const found = detectVo2Intervals(peloton.cyclingPower, 4);
    expect(found?.outputs).toEqual(work);
    expect(found?.windows).toHaveLength(4);
    expect(new Date(found!.windows[3]!.end).toISOString()).toBe(
      "2026-12-15T22:08:00.000Z",
    );
  });

  it("saves one VO2 ride with outputs, power and recovery from the Watch", () => {
    const out = mapHealthAutoExport(
      { data: { workouts: [peloton, watch] } },
      options,
    );
    expect(out.workouts).toHaveLength(1);
    expect(out.workouts[0]).toMatchObject({
      workout_id: "peloton",
      session_kind: "vo2",
      interval_outputs: work,
      // Last rep ends 16:08. +60 s: halfway between 150 and 135 (142.5);
      // +120 s: between two 135s.
      hr_plus_1min: 143,
      hr_plus_2min: 135,
    });
  });

  it("keeps heart rate, power and cadence series for the kept ride", () => {
    const out = mapHealthAutoExport(
      { data: { workouts: [peloton, watch] } },
      options,
    );
    expect(out.workoutSeries).toHaveLength(1);
    const { workoutId, series } = out.workoutSeries[0]!;
    expect(workoutId).toBe("peloton");
    const byMetric = Object.fromEntries(series.map((s) => [s.metric, s]));
    expect(Object.keys(byMetric).sort()).toEqual([
      "cadence",
      "heart_rate",
      "power",
    ]);
    expect(byMetric.power).toMatchObject({
      bucketSeconds: 60,
      sources: ["Peloton"],
      startedAt: "2026-12-15T21:30:00.000Z",
    });
    expect(byMetric.power!.points).toHaveLength(45);
    expect(byMetric.power!.points[10]).toEqual([600, 205]);
    expect(byMetric.heart_rate!.sources).toEqual(["Apple Watch"]);
  });
});

describe("heartRateAfter", () => {
  const at = (m: number) =>
    `2026-12-15 16:${String(m).padStart(2, "0")}:00 -0600`;
  const series = [
    { date: at(0), Avg: 170 },
    { date: at(1), Avg: 150 },
    { date: at(2), Avg: 130 },
  ];
  const ms = (iso: string) => Date.parse(iso);

  it("interpolates between minute midpoints", () => {
    // 16:01:00 sits halfway between 16:00:30 (170) and 16:01:30 (150).
    expect(heartRateAfter(series, ms("2026-12-15T22:01:00Z"))).toBe(160);
  });

  it("takes the nearest minute within 60 s past the series' end, else null", () => {
    expect(heartRateAfter(series, ms("2026-12-15T22:03:00Z"))).toBe(130);
    expect(heartRateAfter(series, ms("2026-12-15T22:05:00Z"))).toBeNull();
    expect(heartRateAfter(undefined, ms("2026-12-15T22:01:00Z"))).toBeNull();
  });
});
