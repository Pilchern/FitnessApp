import { describe, expect, it } from "vitest";
import { kneeFlagLines, kneeFlags } from "./knee-readiness";
import { planExercise, type PlanContext } from "./program-plan";
import { suggestLoad, type SuggestLoadInput } from "./program-progression";
import { exercise } from "./program-fixtures.test-helpers";
import { pairingWarnings, type PairingItem } from "./pairing";
import {
  calibrateSetTimes,
  estimateSessionMinutes,
  projectedFinish,
  setKindLookup,
  type BudgetItem,
} from "./session-budget";
import { liftWeekOverWeek } from "./weekly-review";
import { detectRepeatedStall } from "../strength/strength-progression";

const morning = (date: string, below: number, above: number | null = null) => ({
  date,
  graftPain: below,
  painAbove: above,
  swelling: "none" as const,
  extensionFull: true,
});

describe("rising knee pain flag (v2.26)", () => {
  it("rises on three climbing mornings above the kneecap", () => {
    const checks = [
      morning("2026-12-05", 0, 1),
      morning("2026-12-06", 0, 2),
      morning("2026-12-07", 0, 3),
    ];
    expect(kneeFlags(checks, "2026-12-07").painRising).toEqual({
      since: "2026-12-07",
      sites: ["above"],
    });
    expect(kneeFlags(checks, "2026-12-06").painRising).toBeNull();
  });

  it("needs the last morning above 2 and consecutive days", () => {
    expect(
      kneeFlags(
        [
          morning("2026-12-05", 0),
          morning("2026-12-06", 1),
          morning("2026-12-07", 2),
        ],
        "2026-12-07",
      ).painRising,
    ).toBeNull();
    expect(
      kneeFlags(
        [
          morning("2026-12-04", 1),
          morning("2026-12-06", 2),
          morning("2026-12-07", 3),
        ],
        "2026-12-07",
      ).painRising,
    ).toBeNull();
  });

  it("clears after three mornings with both sites at 2 or under", () => {
    const checks = [
      morning("2026-12-01", 1),
      morning("2026-12-02", 2),
      morning("2026-12-03", 3),
      morning("2026-12-04", 2, 3),
      morning("2026-12-05", 2, 1),
      morning("2026-12-06", 1, 1),
      morning("2026-12-07", 0, 0),
    ];
    expect(kneeFlags(checks, "2026-12-04").painRising).not.toBeNull();
    expect(kneeFlags(checks, "2026-12-06").painRising).not.toBeNull();
    expect(kneeFlags(checks, "2026-12-07").painRising).toBeNull();
  });

  it("explains itself on the knee card", () => {
    const flags = kneeFlags(
      [
        morning("2026-12-05", 1),
        morning("2026-12-06", 2),
        morning("2026-12-07", 3),
      ],
      "2026-12-07",
    );
    expect(kneeFlagLines(flags).join(" ")).toMatch(
      /Knee pain rising 3 mornings \(below the kneecap\): leg loads hold, jump sets at 50%/,
    );
  });

  it("halves plyo sets while on", () => {
    const ctx: PlanContext = {
      gates: [],
      week: 19,
      date: "2026-12-28",
      readiness: "normal",
      block: null,
      sourceBlock: null,
      weekIndexInBlock: 0,
      isDeload: false,
      plyoSetsPct: 50,
    };
    const pogo = exercise({
      name: "Double-Leg Pogo",
      category: "plyo",
      setsMin: 4,
      setsMax: 4,
    });
    expect(planExercise(pogo, ctx).sets).toBe(2);
  });
});

describe("knee pain hold in the engine (v2.26)", () => {
  const base: SuggestLoadInput = {
    loadKind: "dumbbell",
    scheme: { setsMin: 3, setsMax: 3, repsMin: 6, repsMax: 8, rirTarget: 2 },
    lastSets: [1, 2, 3].map(() => ({
      weight: 10,
      reps: 8,
      rir: 2,
      side: "left" as const,
    })),
    lastRepsMax: 8,
    readiness: "normal",
    isDeload: false,
    part: "legs",
  };

  it("increases with no pain (the 12/09 split squat case)", () => {
    expect(suggestLoad(base)).toMatchObject({ load: 12.5, kind: "increase" });
  });

  it("holds when a set last time hurt above 3, earned or not", () => {
    const hurt = {
      ...base,
      lastSets: base.lastSets.map((s, i) => ({
        ...s,
        painDuring: i === 1 ? 4 : 1,
      })),
    };
    expect(suggestLoad(hurt)).toMatchObject({
      load: 10,
      kind: "same",
      held: true,
      heldFor: "knee_pain",
    });
    expect(suggestLoad(hurt).reason).toMatch(/4\/10 during a set/);
    const missed = {
      ...hurt,
      lastSets: hurt.lastSets.map((s) => ({ ...s, reps: 6 })),
    };
    expect(suggestLoad(missed).heldFor).toBe("knee_pain");
  });

  it("pain of 3 does not hold", () => {
    const three = {
      ...base,
      lastSets: base.lastSets.map((s) => ({ ...s, painDuring: 3 })),
    };
    expect(suggestLoad(three).kind).toBe("increase");
  });

  it("rising morning pain holds leg loads only", () => {
    expect(suggestLoad({ ...base, painRising: true })).toMatchObject({
      kind: "same",
      heldFor: "knee_pain",
    });
    expect(suggestLoad({ ...base, painRising: true, part: "upper" }).kind).toBe(
      "increase",
    );
  });
});

describe("pairing check (v2.26)", () => {
  const p = (
    name: string,
    group: string | null,
    station: PairingItem["station"],
    loadKind: PairingItem["loadKind"] = "dumbbell",
  ): PairingItem => ({
    name,
    supersetGroup: group,
    supersetOrder: 1,
    loadKind,
    station,
  });

  it("warns on two bench lifts in one pair", () => {
    expect(
      pairingWarnings([
        p("Hip Thrust", "C", "bench", "barbell"),
        p("Incline DB Press", "C", "bench"),
      ]),
    ).toEqual([
      "Pair C: both use the bench (Hip Thrust + Incline DB Press). One bench: split them.",
    ]);
  });

  it("allows extension + curl on the same attachment", () => {
    expect(
      pairingWarnings([
        p("Seated Leg Extension", "B", "leg_attachment", "plate"),
        p("Prone Leg Curl", "B", "leg_attachment", "plate"),
      ]),
    ).toEqual([]);
  });

  it("warns when the attachment pairs with bench work", () => {
    expect(
      pairingWarnings([
        p("Seated Leg Extension", "B", "leg_attachment", "plate"),
        p("Close-Grip Bench", "B", "bench", "barbell"),
      ]),
    ).toHaveLength(1);
  });

  it("keeps the two-barbell rule", () => {
    expect(
      pairingWarnings([
        p("Front Squat", "A", "rack", "barbell"),
        p("Barbell Row", "A", "floor", "barbell"),
      ])[0],
    ).toMatch(/two barbell lifts/);
    expect(
      pairingWarnings([
        p("Front Squat", null, "rack", "barbell"),
        p("Bench", null, "bench", "barbell"),
      ]),
    ).toEqual([]);
  });
});

describe("set-time calibration (v2.26)", () => {
  const session = (date: string, lift: number, plyo: number, step = 120) => ({
    sessionDate: date,
    sets: [
      ...Array.from({ length: plyo }, (_, i) => ({
        exerciseName: "Pogo",
        isWarmup: false,
        completedAt: new Date(
          Date.UTC(2026, 11, 1, 18, 0, 0) + i * 50_000,
        ).toISOString(),
      })),
      ...Array.from({ length: lift }, (_, i) => ({
        exerciseName: "Squat",
        isWarmup: false,
        completedAt: new Date(
          Date.UTC(2026, 11, 1, 18, 0, 0) +
            plyo * 50_000 +
            (i + 1) * step * 1000,
        ).toISOString(),
      })),
    ],
  });
  const kindOf = setKindLookup([
    {
      exercises: [
        {
          name: "Pogo",
          substituteName: null,
          category: "plyo",
          supersetGroup: null,
        },
        {
          name: "Squat",
          substituteName: null,
          category: "main",
          supersetGroup: "A",
        },
      ],
    },
  ]);

  it("fits seconds per set row from clean sessions", () => {
    const cal = calibrateSetTimes(
      [
        session("2026-11-20", 30, 0),
        session("2026-11-23", 30, 8),
        session("2026-11-25", 25, 4),
        session("2026-11-27", 35, 0),
      ],
      kindOf,
      "2026-12-01",
    );
    expect(cal?.sessions).toBe(4);
    expect(cal?.liftSetSeconds).toBeGreaterThan(110);
    expect(cal?.liftSetSeconds).toBeLessThan(130);
    expect(cal?.medians.superset).toBe(120);
  });

  it("skips sessions stamped by a later edit, and needs enough of them", () => {
    const edited = {
      sessionDate: "2026-11-21",
      sets: Array.from({ length: 20 }, () => ({
        exerciseName: "Squat",
        isWarmup: false,
        completedAt: "2026-11-29T10:00:00Z",
      })),
    };
    expect(
      calibrateSetTimes(
        [edited, session("2026-11-20", 30, 0), session("2026-11-23", 30, 0)],
        kindOf,
        "2026-12-01",
      ),
    ).toBeNull();
  });

  it("counts a lift split over two days by its sittings, without the breaks", () => {
    const at = (iso: string, plusSeconds: number) =>
      new Date(Date.parse(iso) + plusSeconds * 1000).toISOString();
    const split = (date: string) => ({
      sessionDate: date,
      sets: [
        // Evening: 11 sets 100 s apart (1,000 s), a 15-min break, 5 more.
        ...Array.from({ length: 11 }, (_, i) => ({
          exerciseName: "Squat",
          isWarmup: false,
          completedAt: at(`${date}T23:00:00Z`, i * 100),
        })),
        ...Array.from({ length: 5 }, (_, i) => ({
          exerciseName: "Squat",
          isWarmup: false,
          completedAt: at(`${date}T23:00:00Z`, 1000 + 900 + i * 100),
        })),
        // Next morning: 10 sets 100 s apart.
        ...Array.from({ length: 10 }, (_, i) => ({
          exerciseName: "Squat",
          isWarmup: false,
          completedAt: at(`${date}T23:00:00Z`, 15 * 3600 + i * 100),
        })),
        // Two sets stamped together by a later edit: no time, no rows.
        ...Array.from({ length: 2 }, () => ({
          exerciseName: "Squat",
          isWarmup: false,
          completedAt: at(`${date}T23:00:00Z`, 40 * 3600),
        })),
      ],
    });
    const cal = calibrateSetTimes(
      ["2026-11-20", "2026-11-23", "2026-11-25", "2026-11-27"].map(split),
      kindOf,
      "2026-12-01",
    );
    expect(cal?.sessions).toBe(4);
    expect(cal?.liftSetSeconds).toBe(100);
  });

  it("estimates from set rows and warns past the target", () => {
    const item = (over: Partial<BudgetItem>): BudgetItem => ({
      name: "x",
      sets: 4,
      measure: "reps",
      sideMode: "bilateral",
      category: "main",
      secondsTarget: null,
      supersetGroup: null,
      supersetOrder: null,
      ...over,
    });
    const cal = {
      liftSetSeconds: 120,
      plyoSetSeconds: 60,
      sessions: 9,
      medians: { straight: null, superset: null, plyo: null },
    };
    const est = estimateSessionMinutes(
      {
        sessionType: "lift",
        items: [
          item({ name: "Squat" }),
          item({ name: "Split", sideMode: "per_leg", leftExtraSets: 1 }),
          item({ name: "Pogo", category: "plyo" }),
        ],
      },
      undefined,
      cal,
    );
    // rows: 4 + (8 + 1) lift = 13 x 2 min, 4 plyo x 1 min, + warm-up 5, gait 3
    expect(est).toEqual({ minutes: 38, overBudget: false, calibrated: true });
  });

  it("projects a finish time", () => {
    expect(projectedFinish("18:05", 84)).toBe("19:29");
    expect(projectedFinish("23:30", 45)).toBe("00:15");
    expect(projectedFinish("nope", 10)).toBeNull();
  });
});

describe("held for knee pain is not a stall (v2.26)", () => {
  it("weekly review keeps pain holds apart", () => {
    const set = (date: string, weight: number, pain: number | null) => ({
      sessionDate: date,
      sets: [
        {
          exerciseName: "Split Squat",
          weight,
          reps: 8,
          rir: 2,
          isWarmup: false,
          side: "left" as const,
          painDuring: pain,
        },
      ],
    });
    const sessions = [
      set("2026-12-02", 10, null),
      set("2026-12-09", 10, 5),
    ] as unknown as Parameters<typeof liftWeekOverWeek>[0];
    const [row] = liftWeekOverWeek(
      sessions,
      [{ name: "Split Squat", perLeg: true }],
      { start: "2026-12-07", end: "2026-12-13" },
    );
    expect(row?.heldForPain).toEqual({ worstPain: 5 });
    expect(row?.stalled).toBe(false);
  });

  it("stall detection skips a pain-held last session", () => {
    const point = (d: string, w: number, held = false) => ({
      sessionDate: d,
      weight: w,
      reps: 8,
      estimatedOneRepMax: w * 1.27,
      heldForPain: held,
    });
    expect(
      detectRepeatedStall([
        point("2026-11-25", 100),
        point("2026-12-02", 100),
        point("2026-12-09", 100, true),
      ]),
    ).toMatchObject({ stalled: false, heldForPain: true });
  });
});
