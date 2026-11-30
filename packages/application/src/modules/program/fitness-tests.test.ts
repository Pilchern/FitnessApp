import { describe, expect, it } from "vitest";
import type { FitnessTest, TrainingProgram } from "@fitness-app/domain";
import {
  evaluateFitnessTests,
  ffmiFromScan,
  gatedPlaceholders,
  isMonthlyRetestWindow,
  parseTestWeeks,
  pushupTarget,
  testWeekStep,
  weakestTest,
  withPushupTarget,
} from "./fitness-tests";

const t = (
  testDate: string,
  testType: string,
  value: number,
  side: "L" | "R" | null = null,
  notes: string | null = null,
): FitnessTest => ({
  testDate,
  testType,
  side,
  value,
  unit: "x",
  repIndex: 1,
  notes,
});

describe("fitness test scoring", () => {
  const rows = evaluateFitnessTests({
    tests: [
      t("2026-12-22", "grip_kg", 48, "L"),
      t("2026-12-22", "grip_kg", 56, "R"),
      t("2026-12-22", "dead_hang_s", 62),
      t("2026-12-23", "pushups_max", 8),
      t("2026-12-23", "side_plank_s", 40, "L"),
      t("2026-12-24", "bike_10min_max_hr", 172),
      t("2026-12-24", "bike_10min_hr_plus_1min", 145),
      t("2026-12-24", "bike_10min_hr_plus_2min", 120),
      t("2026-12-21", "movement_squat", 1, null, "https://example.com/v"),
    ],
    scan: { scanDate: "2026-10-24", leanLb: 135.2, bmcLb: 7.2, heightIn: 72 },
  });
  const row = (k: string) => rows.find((r) => r.key === k);

  it("scores the weaker grip side and flags L/R asymmetry over 10%", () => {
    expect(row("grip_kg")).toMatchObject({
      display: "L 48 / R 56",
      value: 48,
      tone: "amber",
    });
    expect(row("grip_kg")?.flag).toContain("14%");
  });

  it("green at target, red under the floor with the push-up red flag", () => {
    expect(row("dead_hang_s")?.tone).toBe("green");
    expect(row("pushups_max")).toMatchObject({ tone: "red" });
    expect(row("pushups_max")?.flag).toContain("under 10");
    expect(row("front_plank_s")).toMatchObject({ display: null, tone: "none" });
  });

  it("computes HR recovery from the bike test's max HR", () => {
    expect(row("hr_recovery_1min")).toMatchObject({ value: 27, tone: "amber" });
    expect(row("hr_recovery_2min")).toMatchObject({ value: 52, tone: "amber" });
  });

  it("FFMI uses lean + BMC over height²: the 10/24 scan is 19.31", () => {
    expect(row("ffmi")).toMatchObject({ value: 19.31, tone: "amber" });
    expect(
      ffmiFromScan({ scanDate: "x", leanLb: null, bmcLb: 1, heightIn: 72 }),
    ).toBeNull();
  });

  it("keeps the movement video link and picks the weakest tested area", () => {
    expect(row("movement_squat")?.flag).toContain("example.com");
    // Push-ups 8 of 25 (32%) beat the squat screen 1 of 3 (33%).
    expect(weakestTest(rows)?.key).toBe("pushups_max");
  });
});

describe("push-up target", () => {
  const tests = [t("2026-12-23", "pushups_max", 20)];

  it("starts at max - 2, adds 1 a week, caps at max + 10", () => {
    expect(pushupTarget(tests, "2026-12-22")).toBeNull();
    expect(pushupTarget(tests, "2026-12-23")).toBe(18);
    expect(pushupTarget(tests, "2026-12-30")).toBe(19);
    expect(pushupTarget(tests, "2027-06-01")).toBe(30);
  });

  it("sets only the Push-Up rows of the program", () => {
    const program = {
      sessions: [
        {
          id: "s",
          exercises: [
            { name: "Push-Up", repsMin: 10, repsMax: 10 },
            { name: "Dead Bug", repsMin: 10, repsMax: 10 },
          ],
        },
      ],
    } as unknown as TrainingProgram;
    const out = withPushupTarget(program, tests, "2027-01-06");
    expect(out.sessions[0]?.exercises.map((e) => e.repsMax)).toEqual([20, 10]);
    expect(withPushupTarget(program, [], "2027-01-06")).toBe(program);
  });
});

describe("test week", () => {
  const weeks = parseTestWeeks("2026-12-21, 2027-06-21, junk");

  it("gives the day's battery step in a test week only", () => {
    expect(weeks).toEqual(["2026-12-21", "2027-06-21"]);
    expect(testWeekStep(weeks, "2026-12-22")?.label).toContain("Grip");
    expect(testWeekStep(weeks, "2026-12-24")?.label).toContain("Bike test");
    expect(testWeekStep(weeks, "2026-12-26")).toMatchObject({ label: null });
    expect(testWeekStep(weeks, "2026-12-28")).toBeNull();
  });

  it("monthly retest window: days 1-7, not in a test week", () => {
    expect(isMonthlyRetestWindow(weeks, "2027-01-05")).toBe(true);
    expect(isMonthlyRetestWindow(weeks, "2027-01-08")).toBe(false);
  });
});

describe("gated placeholders", () => {
  it("follow the live gate", () => {
    const out = gatedPlaceholders(
      [
        { gateKey: "rts", clearedOn: null, label: "Return to sport" },
        { gateKey: "plyo_double", clearedOn: "2026-11-23", label: "Plyo" },
      ],
      "2026-11-30",
    );
    expect(out.find((p) => p.key === "leg_ext_1rm")?.gateCleared).toBe(false);
    expect(out.find((p) => p.key === "broad_jump")?.gateCleared).toBe(true);
  });
});

describe("soreness guidance", async () => {
  const { sorenessCall, sorenessGuidance } = await import("./soreness");
  it("<=3 as written, 4-6 minus 10%, >6 skip the group", () => {
    expect([0, 3, 4, 6, 7, 10].map(sorenessCall)).toEqual([
      "as_written",
      "as_written",
      "reduce",
      "reduce",
      "skip_group",
      "skip_group",
    ]);
    expect(sorenessGuidance(null)).toBeNull();
    expect(sorenessGuidance(5)).toContain("10%");
  });
});

describe("fitness test entry rows", async () => {
  const { fitnessTestEntryRows } = await import("./fitness-tests");
  it("keeps filled fields only and validates ranges and movement scores", () => {
    const out = fitnessTestEntryRows({
      testDate: "2026-12-22",
      values: {
        grip_kg_L: 50,
        grip_kg_R: null,
        dead_hang_s: 45,
        movement_hinge: 3,
        movement_push: 2,
        pushups_max: 12.5,
      },
      movementVideo: " https://example.com/v ",
    });
    expect(out.rows.map((r) => [r.testType, r.side, r.value])).toEqual([
      ["grip_kg", "L", 50],
      ["dead_hang_s", null, 45],
      ["movement_hinge", null, 3],
    ]);
    expect(out.rows[2]?.notes).toBe("https://example.com/v");
    expect(out.replaceTypes).toEqual([
      "grip_kg",
      "dead_hang_s",
      "movement_hinge",
    ]);
    expect(out.errors).toHaveLength(2);
  });
});
