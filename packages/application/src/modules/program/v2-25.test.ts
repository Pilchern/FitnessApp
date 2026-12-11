import { describe, expect, it } from "vitest";
import type { KneeSwelling } from "@fitness-app/domain";
import {
  kneeFlagLines,
  kneeFlags,
  NO_KNEE_FLAGS,
  rehabRulesFromNotes,
} from "./knee-readiness";
import { buildDayPlan, planExercise, type PlanContext } from "./program-plan";
import { DEFAULT_PROGRAM_SETTINGS } from "./program-settings";
import {
  block,
  exercise,
  gate,
  session,
  testProgram,
} from "./program-fixtures.test-helpers";
import { mergeWalkJogRuns, runMinutesBetween, walkJogAdvice } from "./walk-jog";

const check = (
  date: string,
  graftPain: number,
  swelling: KneeSwelling = "none",
) => ({ date, graftPain, swelling, extensionFull: true });

describe("tendon flag (v2.25)", () => {
  it("flags any morning above 3", () => {
    expect(kneeFlags([check("2026-12-07", 4)], "2026-12-07").tendon).toEqual({
      since: "2026-12-07",
      reason: "above",
    });
    expect(kneeFlags([check("2026-12-07", 3)], "2026-12-07").tendon).toBeNull();
  });

  it("three rising mornings raise the rising-pain flag (v2.26), not the tendon flag", () => {
    const rising = [
      check("2026-12-05", 1),
      check("2026-12-06", 2),
      check("2026-12-07", 3),
    ];
    const flags = kneeFlags(rising, "2026-12-07");
    expect(flags.tendon).toBeNull();
    expect(flags.painRising).toEqual({ since: "2026-12-07", sites: ["below"] });
    const low = [
      check("2026-12-05", 0),
      check("2026-12-06", 1),
      check("2026-12-07", 2),
    ];
    expect(kneeFlags(low, "2026-12-07").painRising).toBeNull();
  });

  it("holds until three mornings in a row at 2 or under; a gap restarts", () => {
    const checks = [
      check("2026-12-01", 4),
      check("2026-12-02", 2),
      check("2026-12-03", 2),
      // 12-04 missing
      check("2026-12-05", 1),
      check("2026-12-06", 2),
      check("2026-12-07", 2),
    ];
    expect(kneeFlags(checks, "2026-12-03").tendon).not.toBeNull();
    expect(kneeFlags(checks, "2026-12-06").tendon).not.toBeNull();
    expect(kneeFlags(checks, "2026-12-07").tendon).toBeNull();
  });

  it("uses the Settings thresholds", () => {
    const settings = { ...DEFAULT_PROGRAM_SETTINGS, tendonPainFlagAbove: 4 };
    expect(
      kneeFlags([check("2026-12-07", 4)], "2026-12-07", settings).tendon,
    ).toBeNull();
  });
});

describe("swelling flag (v2.25)", () => {
  it("lasts 7 days from a 1+ morning; trace does not flag", () => {
    const checks = [check("2026-12-01", 1, "1+")];
    expect(kneeFlags(checks, "2026-12-07").swelling).toEqual({
      on: "2026-12-01",
      until: "2026-12-07",
    });
    expect(kneeFlags(checks, "2026-12-08").swelling).toBeNull();
    expect(
      kneeFlags([check("2026-12-07", 1, "trace")], "2026-12-07").swelling,
    ).toBeNull();
  });

  it("writes one line per flag", () => {
    const lines = kneeFlagLines(
      kneeFlags([check("2026-12-07", 5, "1+")], "2026-12-07"),
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("~30%");
    expect(lines[1]).toContain("Tendon flag");
  });
});

describe("plan with flags", () => {
  const ctx: PlanContext = {
    week: 16,
    gates: [gate("pogo", "2026-11-10")],
    date: "2026-12-11",
    readiness: "normal",
    block: block("b2", "Block 2", 14, 17, { setsMin: 4, setsMax: 4 }),
    sourceBlock: null,
    weekIndexInBlock: 2,
    isDeload: false,
  };
  const pogo = exercise({
    name: "Double-Leg Pogo",
    category: "plyo",
    readinessRequirement: "normal",
    gateKey: "pogo",
  });
  const jumpSquat = exercise({
    name: "Jump Squat",
    category: "plyo",
    readinessRequirement: "normal",
    substituteName: "Box Squat (fast concentric)",
  });
  const fastDrill = exercise({ name: "Fast Mini March", category: "plyo" });
  const squat = exercise({ name: "Front Squat", category: "main" });

  it("tendon flag: jumps off or swapped, slow strength and fast drills stay", () => {
    const flagged = { ...ctx, tendonFlag: true };
    expect(planExercise(pogo, flagged)).toMatchObject({
      status: "readiness_hidden",
      lockedReason: "Off: tendon pain flag",
    });
    expect(planExercise(jumpSquat, flagged)).toMatchObject({
      status: "substitute",
      name: "Box Squat (fast concentric)",
    });
    expect(planExercise(squat, flagged).status).toBe("active");
    expect(planExercise(fastDrill, flagged).status).toBe("active");
    expect(planExercise(pogo, ctx).status).toBe("active");
  });

  it("swelling flag: plyo sets halved, strength sets untouched", () => {
    const cut = { ...ctx, plyoSetsPct: 50 };
    expect(planExercise(pogo, ctx).sets).toBe(4);
    expect(planExercise(pogo, cut).sets).toBe(2);
    expect(planExercise(squat, cut).sets).toBe(4);
  });
});

describe("Thursday walk-jog before the tempo ride", () => {
  const base = testProgram();
  const program = {
    ...base,
    gates: base.gates.map((g) =>
      g.gateKey === "jog" ? { ...g, clearedOn: "2026-11-23" } : g,
    ),
    sessions: [
      ...base.sessions.filter(
        (s) => !(s.blockId === "b2" && s.dayOfWeek === 4),
      ),
      session({
        id: "b2-thu-walkjog",
        blockId: "b2",
        dayOfWeek: 4,
        sessionType: "walk_jog",
        gateKey: "jog",
      }),
      session({
        id: "b2-thu-tempo",
        blockId: "b2",
        dayOfWeek: 4,
        sortOrder: 1,
        sessionType: "peloton",
        rideKind: "tempo",
        minutesMin: 35,
        minutesMax: 40,
        structure: "8 min easy, then tempo",
      }),
    ],
  };

  it("keeps the tempo ride after the run, as its warm-up", () => {
    const plan = buildDayPlan(
      program,
      "2026-12-10",
      "normal",
      DEFAULT_PROGRAM_SETTINGS,
      NO_KNEE_FLAGS,
    );
    const ride = plan.sessions.find((s) => s.session.id === "b2-thu-tempo");
    expect(ride?.name).toBe("b2-thu-tempo");
    expect(ride?.ride).toMatchObject({
      kind: "tempo",
      structure: "8 min easy, then tempo",
    });
    expect(ride?.ride?.note).toContain("warm-up");
  });
});

describe("walk-jog with check-offs and flags", () => {
  const checks = (dates: string[]) =>
    dates.map((date) => ({ date, status: "normal" as const }));

  it("counts a checked-off run on the shared ladder and in weekly minutes", () => {
    const runs = mergeWalkJogRuns(
      [{ date: "2026-12-06", runMinutes: 6, walkMinutes: 6 }],
      [
        { date: "2026-12-06", runMinutes: 99, walkMinutes: 0 },
        { date: "2026-12-10", runMinutes: 12, walkMinutes: 6 },
      ],
    );
    // A cardio row wins over a check-off on the same date.
    expect(runs).toEqual([
      { date: "2026-12-06", runMinutes: 6, walkMinutes: 6 },
      { date: "2026-12-10", runMinutes: 12, walkMinutes: 6 },
    ]);
    expect(runMinutesBetween(runs, "2026-12-07", "2026-12-13")).toBe(12);
    expect(
      walkJogAdvice({
        runs,
        checks: checks(["2026-12-11"]),
        today: "2026-12-13",
      }),
    ).toMatchObject({ stage: 2, structure: "3 min jog / 1 min walk x 5" });
  });

  it("tendon flag repeats the stage instead of stepping up", () => {
    const runs = [{ date: "2026-12-06", runMinutes: 12, walkMinutes: 6 }];
    const advice = walkJogAdvice({
      runs,
      checks: checks(["2026-12-07"]),
      today: "2026-12-10",
      flags: {
        swelling: null,
        tendon: { since: "2026-12-09", reason: "above" },
      },
    });
    expect(advice).toMatchObject({ action: "run", stage: 1 });
  });

  it("swelling flag sets one stage back from the run before it, once", () => {
    const runs = [
      { date: "2026-12-06", runMinutes: 15, walkMinutes: 5 },
      { date: "2026-12-10", runMinutes: 12, walkMinutes: 6 },
    ];
    const advice = walkJogAdvice({
      runs,
      checks: checks(["2026-12-11"]),
      today: "2026-12-13",
      flags: {
        swelling: { on: "2026-12-08", until: "2026-12-14" },
        tendon: null,
      },
    });
    // Stage 2 (3:1 x5) before the swollen morning: back to stage 1, held.
    expect(advice).toMatchObject({ stage: 1 });
  });
});

describe("rehab rules from the program notes", () => {
  it("reads the heading and its bullets", () => {
    const notes =
      "Left ACL reconstruction.\n\nRehab rules (added 2026-12-06, v2.25):\n- One.\n- Two\n  continued.\n\nOther.";
    expect(rehabRulesFromNotes(notes)).toEqual({
      heading: "Rehab rules (added 2026-12-06, v2.25)",
      rules: ["One.", "Two continued."],
    });
    expect(rehabRulesFromNotes("No section")).toBeNull();
    expect(rehabRulesFromNotes(null)).toBeNull();
  });
});
