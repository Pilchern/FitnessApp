import { describe, expect, it } from "vitest";
import type { FitnessTest, KneeTest } from "@fitness-app/domain";
import { isColdPlungeLiftDay } from "./cold-plunge";
import { rideGoals, tempoTarget, type RideHistoryEntry } from "./cardio-plan";
import { evaluateFitnessTests, weakestTest } from "./fitness-tests";
import { DEFAULT_PROGRAM_SETTINGS } from "./program-settings";
import {
  asymmetryPct,
  buildSymmetryRows,
  craneRelative,
  symmetryBand,
} from "./symmetry";
import { galpinWeek, type GalpinRide } from "./weekly-galpin";

const k = (
  testDate: string,
  testType: string,
  side: "L" | "R" | null,
  value: number,
  repIndex = 1,
): KneeTest =>
  ({
    testDate,
    testType,
    side,
    value,
    unit: "x",
    repIndex,
    source: "manual",
    notes: null,
  }) as KneeTest;

describe("cold plunge rule", () => {
  it("blocks Mon/Wed/Fri and any day with a logged lift", () => {
    expect(isColdPlungeLiftDay("2026-11-30")).toBe(true); // Mon
    expect(isColdPlungeLiftDay("2026-12-01")).toBe(false); // Tue
    expect(isColdPlungeLiftDay("2026-12-02")).toBe(true); // Wed
    expect(isColdPlungeLiftDay("2026-12-05")).toBe(false); // Sat
    expect(isColdPlungeLiftDay("2026-12-06")).toBe(false); // Sun
    expect(isColdPlungeLiftDay("2026-12-01", true)).toBe(true); // make-up lift
  });
});

describe("symmetry bands", () => {
  it("uses Galpin's morphology and function limits", () => {
    expect(symmetryBand("morphology", 4.9)).toBe("green");
    expect(symmetryBand("morphology", 9.9)).toBe("yellow");
    expect(symmetryBand("morphology", 10.1)).toBe("red");
    expect(symmetryBand("function", 9.2)).toBe("green");
    expect(symmetryBand("function", 11.8)).toBe("yellow");
    expect(symmetryBand("function", 20.5)).toBe("red");
  });

  it("measures the gap against the larger side", () => {
    expect(asymmetryPct(19.1, 21.2)).toBe(9.9);
    expect(asymmetryPct(21.2, 19.1)).toBe(9.9);
    expect(asymmetryPct(0, 0)).toBeNull();
  });
});

describe("buildSymmetryRows", () => {
  const kneeTests: KneeTest[] = [
    k("2026-11-08", "thigh_girth", "L", 43),
    k("2026-11-08", "thigh_girth", "R", 47),
    k("2026-11-22", "quad_iso_90", "L", 521),
    k("2026-11-22", "quad_iso_90", "R", 574),
    k("2026-11-22", "sl_leg_ext_load", "L", 35),
    k("2026-11-22", "sl_leg_ext_load", "R", 35),
    k("2026-11-22", "sl_leg_ext_reps", "L", 26),
    k("2026-11-22", "sl_leg_ext_reps", "R", 27),
    // Timed hop: lower is better, fastest trial counts.
    k("2026-12-20", "hop_6m_timed", "L", 2.4, 1),
    k("2026-12-20", "hop_6m_timed", "L", 2.2, 2),
    k("2026-12-20", "hop_6m_timed", "R", 2.0, 1),
  ];
  const fitnessTests = [
    { testDate: "2026-12-21", testType: "grip_kg", side: "L", value: 50 },
    { testDate: "2026-12-21", testType: "grip_kg", side: "R", value: 56 },
  ] as FitnessTest[];

  const rows = buildSymmetryRows({
    kneeTests,
    fitnessTests,
    dexa: {
      scanDate: "2026-10-24",
      leftLegLeanLb: 19.1,
      rightLegLeanLb: 21.2,
    },
  });
  const byKey = new Map(rows.map((r) => [r.key, r]));

  it("lists every measure with both sides, size first", () => {
    expect(rows.map((r) => r.key)).toEqual([
      "dexa_leg_lean",
      "thigh_girth",
      "quad_iso_90",
      "sl_leg_ext",
      "grip",
      "hop_6m_timed",
    ]);
  });

  it("scores the live numbers", () => {
    expect(byKey.get("dexa_leg_lean")).toMatchObject({
      lsi: 90.1,
      asymmetryPct: 9.9,
      band: "yellow",
      meetsRts: true,
    });
    expect(byKey.get("thigh_girth")).toMatchObject({
      lsi: 91.5,
      band: "yellow",
    });
    expect(byKey.get("quad_iso_90")).toMatchObject({
      lsi: 90.8,
      band: "green",
    });
    expect(byKey.get("sl_leg_ext")).toMatchObject({ lsi: 96.3 });
    expect(byKey.get("grip")).toMatchObject({ lsi: 89.3, meetsRts: false });
  });

  it("inverts the timed hop and uses the fastest trial", () => {
    expect(byKey.get("hop_6m_timed")).toMatchObject({
      left: 2.2,
      right: 2,
      lsi: 90.9,
    });
  });

  it("prefers a newer body-metric thigh girth", () => {
    const r = buildSymmetryRows({
      kneeTests,
      fitnessTests: [],
      dexa: null,
      thighFromBody: { date: "2026-11-30", left: 17, right: 18, unit: "in" },
    }).find((x) => x.key === "thigh_girth");
    expect(r).toMatchObject({ unit: "in", left: 17, date: "2026-11-30" });
  });
});

describe("craneRelative", () => {
  it("divides by the weigh-in on or before the test", () => {
    const tests = [
      k("2026-11-08", "quad_iso_90", "L", 447),
      k("2026-11-08", "quad_iso_90", "R", 591),
      k("2026-11-22", "quad_iso_90", "L", 521),
      k("2026-11-22", "quad_iso_90", "R", 574),
    ];
    const r = craneRelative(tests, [
      { date: "2026-11-20", kg: 83 },
      { date: "2026-11-25", kg: 90 },
    ]);
    expect(r).toMatchObject({
      date: "2026-11-22",
      weightKg: 83,
      leftNPerKg: 6.3,
      rightBestN: 591,
      leftVsRightBestPct: 88.2,
    });
  });
});

describe("tempo ride", () => {
  const settings = DEFAULT_PROGRAM_SETTINGS;
  it("gives the tempo heart rate band", () => {
    expect(tempoTarget(settings)).toBe(
      "HR 140-155 bpm: talking is hard, steady through the main block.",
    );
  });

  const ride = (sessionDate: string, avgHeartRate: number): RideHistoryEntry =>
    ({
      sessionDate,
      sessionKind: "tempo",
      plannedVsCompleted: "completed",
      durationMinutes: 35,
      avgOutput: 120,
      avgHeartRate,
      resistanceMin: null,
      resistanceMax: null,
      intervalOutputs: null,
    }) as RideHistoryEntry;

  it("adds 5 W when the last tempo ride sat under the band", () => {
    const g = rideGoals(
      { kind: "tempo", minutesMax: 35 },
      [ride("2026-12-03", 135)],
      settings,
      "2026-12-10",
    );
    expect(g?.watts).toBe(125);
  });

  it("backs off 5 W when it ran over, holds inside", () => {
    expect(
      rideGoals(
        { kind: "tempo", minutesMax: 35 },
        [ride("2026-12-03", 160)],
        settings,
        "2026-12-10",
      )?.watts,
    ).toBe(115);
    expect(
      rideGoals(
        { kind: "tempo", minutesMax: 35 },
        [ride("2026-12-03", 148)],
        settings,
        "2026-12-10",
      )?.watts,
    ).toBe(120);
  });
});

describe("fitness tests: synced rows", () => {
  const daily = [
    { date: "2026-11-25", restingHeartRate: 70, vo2Max: null },
    { date: "2026-11-26", restingHeartRate: 66, vo2Max: 41.2 },
    { date: "2026-11-27", restingHeartRate: 64, vo2Max: null },
    { date: "2026-11-28", restingHeartRate: 68, vo2Max: null },
  ];
  const rows = evaluateFitnessTests({ tests: [], scan: null, daily });

  it("adds resting HR (median, lower is better) and Watch VO2max", () => {
    expect(rows.find((r) => r.key === "resting_hr")).toMatchObject({
      value: 67,
      tone: "amber",
      testDate: "2026-11-28",
    });
    expect(rows.find((r) => r.key === "vo2max_watch")).toMatchObject({
      value: 41.2,
      tone: "amber",
    });
  });

  it("keeps synced rows out of the weakest-test pick", () => {
    expect(weakestTest(rows)).toBeNull();
  });

  it("leaves them out when no daily data is passed", () => {
    const keys = evaluateFitnessTests({ tests: [], scan: null }).map(
      (r) => r.key,
    );
    expect(keys).not.toContain("resting_hr");
  });
});

describe("galpinWeek", () => {
  // Week of Mon 2026-12-07.
  const dates = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.UTC(2026, 11, 7 + i)).toISOString().slice(0, 10),
  );
  const r = (
    sessionDate: string,
    sessionKind: GalpinRide["sessionKind"],
    durationMinutes: number,
    extra: Partial<GalpinRide> = {},
  ): GalpinRide => ({
    sessionDate,
    sessionKind,
    plannedVsCompleted: "completed",
    durationMinutes,
    zone2Minutes: null,
    hardMinutes: null,
    hrPlus1Min: null,
    hrPlus2Min: null,
    maxHeartRate: null,
    ...extra,
  });
  const week = galpinWeek({
    dates,
    rides: [
      r("2026-12-08", "vo2", 43, {
        hardMinutes: 14,
        maxHeartRate: 178,
        hrPlus1Min: 150,
        hrPlus2Min: 120,
      }),
      r("2026-12-10", "tempo", 35),
      r("2026-12-12", "zone2", 60, { zone2Minutes: 50 }),
      r("2026-12-13", "zone2", 15, { plannedVsCompleted: "skipped" }),
    ],
    liftDates: new Set(["2026-12-07", "2026-12-09", "2026-12-11"]),
    stepsByDate: new Map([["2026-12-13", 9000]]),
    snackDates: new Set(["2026-12-07", "2026-12-10"]),
  });

  it("counts 5-4-3-2-1 days", () => {
    expect(week.counts).toEqual({
      active: 7,
      train: 6,
      sweat: 3,
      veryHard: 2,
      long: 1,
    });
  });

  it("totals conditioning and hard minutes, skipping skipped rides", () => {
    expect(week.conditioning).toEqual({
      minutes: 138,
      zone2Minutes: 50,
      hardMinutes: 14,
      ridesWithoutHard: 2,
    });
  });

  it("reads HR recovery and office-day snacks", () => {
    expect(week.hrRecovery).toEqual({
      date: "2026-12-08",
      oneMin: 28,
      twoMin: 58,
    });
    expect(week.snacks).toEqual({ days: 2, officeDays: 3 });
  });
});
