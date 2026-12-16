import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { KneeReadinessStatus, LoadKind } from "@fitness-app/domain";
import {
  MAX_EFFORT_JUMP,
  progressionSets,
  suggestLoad,
  type ProgressionSet,
  type SuggestLoadInput,
} from "./program-progression";
import { DEFAULT_PROGRAM_SETTINGS } from "./program-settings";
import { SYMMETRY_BANDS, asymmetryPct, symmetryBand } from "./symmetry";

/*
 * Property tests: rules that must hold for every input, not just the cases
 * someone thought to write down. fast-check generates a few hundred random
 * inputs per rule and, on a failure, shrinks it to the smallest input that
 * breaks the rule and prints it.
 *
 * These guard the safety side of the progression engine. The example tests
 * in program.test.ts and the v2-xx files pin what each rule *does*; these pin
 * what the engine must *never* do, whatever combination of knee check, pain,
 * sleep, deload, crane drop, rep-range change and weekly cap it sees. A future
 * rule that opens a gap (e.g. a new early return above the lock checks)
 * fails here even if nobody thought to test that combination.
 *
 * Do not loosen a property to make a failure go away. A failure here is
 * either a real bug or a deliberate plan change, and a plan change needs the
 * owner (CLAUDE.md "Plan lock").
 */

const settings = DEFAULT_PROGRAM_SETTINGS;

const LOAD_KINDS: LoadKind[] = [
  "barbell",
  "dumbbell",
  "cuff",
  "bodyweight",
  "band",
  "plate",
];
const READINESS: (KneeReadinessStatus | null)[] = [
  "normal",
  "hold",
  "knee_off",
  null,
];

// Loads on a 2.5 lb grid, the finest step any equipment here uses.
const load = fc.integer({ min: 0, max: 160 }).map((n) => n * 2.5);

const isoDate = fc
  .integer({ min: 0, max: 400 })
  .map((d) =>
    new Date(Date.UTC(2026, 9, 1) + d * 86_400_000).toISOString().slice(0, 10),
  );

const set: fc.Arbitrary<ProgressionSet> = fc.record({
  weight: fc.option(load, { nil: null }),
  reps: fc.option(fc.integer({ min: 0, max: 25 }), { nil: null }),
  rir: fc.option(fc.integer({ min: 0, max: 6 }), { nil: null }),
  isWarmup: fc.boolean(),
  side: fc.constantFrom<"left" | "right" | null>("left", "right", null),
  painDuring: fc.option(fc.integer({ min: 0, max: 10 }), { nil: null }),
});

const scheme = fc
  .tuple(
    fc.integer({ min: 1, max: 15 }),
    fc.integer({ min: 0, max: 10 }),
    fc.option(fc.integer({ min: 0, max: 4 }), { nil: null }),
  )
  .map(([repsMin, extra, rirTarget]) => ({
    setsMin: 2,
    setsMax: 4,
    repsMin,
    repsMax: repsMin + extra,
    rirTarget,
  }));

const input: fc.Arbitrary<SuggestLoadInput> = fc.record({
  loadKind: fc.constantFrom(...LOAD_KINDS),
  scheme,
  lastSets: fc.array(set, { minLength: 0, maxLength: 6 }),
  priorBlockSets: fc.option(fc.array(set, { maxLength: 6 }), {
    nil: undefined,
  }),
  lastRepsMax: fc.option(fc.integer({ min: 1, max: 25 }), { nil: null }),
  repLadder: fc.constantFrom([], [20, 15, 12, 8, 5], [12, 8, 5]),
  readiness: fc.constantFrom(...READINESS),
  isDeload: fc.boolean(),
  sleepAverageHours: fc.option(fc.double({ min: 3, max: 10, noNaN: true }), {
    nil: null,
  }),
  quadDrop: fc.option(
    fc.record({
      date: isoDate,
      previousDate: isoDate,
      left: fc.integer({ min: 100, max: 600 }),
      previousLeft: fc.integer({ min: 100, max: 600 }),
      dropN: fc.integer({ min: 0, max: 200 }),
    }),
    { nil: null },
  ),
  part: fc.constantFrom<"legs" | "upper">("legs", "upper"),
  painRising: fc.boolean(),
  increaseBlockedUntil: fc.option(isoDate, { nil: null }),
  today: fc.option(isoDate, { nil: null }),
});

/*
 * Random inputs above are almost always locked (three of four knee checks,
 * pain, deload, sleep and crane drops all block), so increases are rare in
 * them. This one is unlocked and every working set hit the top of the range
 * at the target RIR or better: the case where the engine *does* go up, which
 * is where an over-sized jump would hide.
 */
const earningInput: fc.Arbitrary<SuggestLoadInput> = fc
  .record({
    base: input,
    weight: fc.integer({ min: 1, max: 160 }).map((n) => n * 2.5),
    extraRir: fc.integer({ min: 0, max: 6 }),
    extraReps: fc.integer({ min: 0, max: 8 }),
    setCount: fc.integer({ min: 1, max: 5 }),
    sameRange: fc.boolean(),
  })
  .map(({ base, weight, extraRir, extraReps, setCount, sameRange }) => {
    const target = base.scheme.rirTarget ?? settings.progressionMinRir;
    const sets: ProgressionSet[] = Array.from({ length: setCount }, () => ({
      weight,
      reps: (base.scheme.repsMax ?? 0) + extraReps,
      rir: target + extraRir,
      painDuring: null,
    }));
    return {
      ...base,
      lastSets: sets,
      lastRepsMax: sameRange ? base.scheme.repsMax : null,
      readiness: "normal",
      isDeload: false,
      sleepAverageHours: null,
      quadDrop: null,
      painRising: false,
      increaseBlockedUntil: null,
    };
  });

/** The load the engine treats as "last time": top working set, left leg for per-leg lifts. */
const lastLoadOf = (i: SuggestLoadInput) =>
  Math.max(0, ...progressionSets(i.lastSets).map((s) => s.weight ?? 0));

/*
 * When the plan says loads must not go up, worked out from the inputs alone.
 * Deliberately not `progressionLock(i) != null`: a property that asks the
 * engine whether it is locked would pass even if a lock were deleted from
 * the engine, because the deleted case would simply stop being tested.
 */
const shouldHold = (i: SuggestLoadInput) =>
  i.readiness !== "normal" ||
  i.isDeload ||
  (i.sleepAverageHours != null &&
    i.sleepAverageHours < settings.sleepMinHoursForIncrease) ||
  (i.quadDrop != null && i.quadDrop.dropN > settings.quadDropHoldN) ||
  (i.painRising === true && i.part === "legs") ||
  i.lastSets.some(
    (s) =>
      !s.isWarmup &&
      s.painDuring != null &&
      s.painDuring > settings.painSetHoldAbove,
  );

describe("suggestLoad safety properties", () => {
  it("never suggests more than last time while any progression lock holds", () => {
    // Bad knee check, knee pain, deload, short sleep or a crane-test drop
    // means repeat or go lighter, never heavier. This is the rule that keeps
    // the program from loading an irritated knee.
    fc.assert(
      fc.property(input, (i) => {
        fc.pre(shouldHold(i));
        const out = suggestLoad(i);
        expect(out.kind).not.toBe("increase");
        if (out.load != null && lastLoadOf(i) > 0) {
          expect(out.load).toBeLessThanOrEqual(lastLoadOf(i));
        }
      }),
      { numRuns: 500 },
    );
  });

  it("each lock on its own is enough to stop an earned increase", () => {
    // The test above mostly sees several locks at once, so deleting any one
    // lock from the engine would go unnoticed there. Here an earned increase
    // gets exactly one lock.
    const locks: ((i: SuggestLoadInput) => SuggestLoadInput)[] = [
      (i) => ({ ...i, readiness: "hold" }),
      (i) => ({ ...i, readiness: "knee_off" }),
      (i) => ({ ...i, readiness: null }),
      (i) => ({ ...i, isDeload: true }),
      (i) => ({
        ...i,
        sleepAverageHours: settings.sleepMinHoursForIncrease - 0.5,
      }),
      (i) => ({
        ...i,
        quadDrop: {
          date: "2026-12-14",
          previousDate: "2026-12-07",
          left: 300,
          previousLeft: 300 + settings.quadDropHoldN + 1,
          dropN: settings.quadDropHoldN + 1,
        },
      }),
      (i) => ({ ...i, part: "legs", painRising: true }),
      (i) => ({
        ...i,
        lastSets: i.lastSets.map((s, n) =>
          n === 0 ? { ...s, painDuring: settings.painSetHoldAbove + 1 } : s,
        ),
      }),
    ];
    fc.assert(
      fc.property(
        earningInput,
        fc.integer({ min: 0, max: locks.length - 1 }),
        (base, n) => {
          const i = locks[n](base);
          const out = suggestLoad(i);
          expect(out.kind).not.toBe("increase");
          if (out.load != null) {
            expect(out.load).toBeLessThanOrEqual(lastLoadOf(i));
          }
        },
      ),
      { numRuns: 800 },
    );
  });

  it("never increases before the weekly cap date", () => {
    fc.assert(
      fc.property(
        earningInput,
        isoDate,
        fc.integer({ min: 1, max: 6 }),
        (base, today, daysLeft) => {
          // An earned increase, inside the week after the last one.
          const until = new Date(
            Date.parse(`${today}T00:00:00Z`) + daysLeft * 86_400_000,
          )
            .toISOString()
            .slice(0, 10);
          const i = { ...base, today, increaseBlockedUntil: until };
          expect(suggestLoad(i).kind).not.toBe("increase");
        },
      ),
      { numRuns: 500 },
    );
  });

  it("an increase is always a real increase and never more than one jump", () => {
    // The largest single step is the leg barbell fast step; anything bigger
    // has to come from the effort estimate, which is capped at
    // MAX_EFFORT_JUMP x last load.
    const maxStep = Math.max(
      settings.legBarbellFastStepLb,
      settings.barbellStepLb,
      settings.dumbbellCoarseStepLb,
      settings.cuffStepLb,
      settings.legDeveloperStepLb,
    );
    fc.assert(
      fc.property(earningInput, (i) => {
        const out = suggestLoad(i);
        fc.pre(out.kind === "increase");
        const last = lastLoadOf(i);
        expect(out.load).not.toBeNull();
        expect(out.load as number).toBeGreaterThan(last);
        expect(out.load as number).toBeLessThanOrEqual(
          Math.max(last * MAX_EFFORT_JUMP, last + maxStep),
        );
      }),
      { numRuns: 1000 },
    );
  });

  it("never suggests a dumbbell above the rack's heaviest pair", () => {
    fc.assert(
      fc.property(fc.oneof(input, earningInput), (i) => {
        fc.pre(i.loadKind === "dumbbell");
        const out = suggestLoad(i);
        fc.pre(out.kind === "increase" || out.kind === "new_block");
        expect(out.load as number).toBeLessThanOrEqual(settings.dumbbellMaxLb);
      }),
      { numRuns: 500 },
    );
  });

  it("always returns a finite, non-negative load or none", () => {
    fc.assert(
      fc.property(fc.oneof(input, earningInput), (i) => {
        const { load: l } = suggestLoad(i);
        if (l != null) {
          expect(Number.isFinite(l)).toBe(true);
          expect(l).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: 1000 },
    );
  });
});

describe("symmetry properties", () => {
  const positive = fc.double({ min: 0.1, max: 2000, noNaN: true });

  it("asymmetry is the same whichever leg is passed first, and stays 0-100%", () => {
    fc.assert(
      fc.property(positive, positive, (l, r) => {
        const a = asymmetryPct(l, r);
        expect(a).toBe(asymmetryPct(r, l));
        expect(a as number).toBeGreaterThanOrEqual(0);
        expect(a as number).toBeLessThanOrEqual(100);
      }),
    );
  });

  it("a worse asymmetry never gets a better band", () => {
    const rank = { green: 0, yellow: 1, red: 2 } as const;
    const kind = fc.constantFrom(
      ...(Object.keys(SYMMETRY_BANDS) as (keyof typeof SYMMETRY_BANDS)[]),
    );
    const pct = fc.double({ min: 0, max: 100, noNaN: true });
    fc.assert(
      fc.property(kind, pct, pct, (k, a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(rank[symmetryBand(k, hi)]).toBeGreaterThanOrEqual(
          rank[symmetryBand(k, lo)],
        );
      }),
    );
  });
});
