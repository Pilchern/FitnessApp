import { describe, expect, it } from "vitest";
import { blockProgressionSets, isLoggableBlock } from "./program-logger-plan";
import { suggestLoad } from "./program-progression";

const set = (weight: number, reps: number, rir: number) => ({
  weight,
  reps,
  rir,
});

describe("loggable blocks (arms + shoulders)", () => {
  const upper = { blockPart: "upper", measure: "reps" };

  it("is an accessory session of upper-body rep work only", () => {
    const block = (exercises: (typeof upper)[], sessionType = "accessory") =>
      isLoggableBlock({ sessionType, exercises });
    expect(block([upper, upper])).toBe(true);
    expect(block([upper], "lift")).toBe(false);
    expect(block([])).toBe(false);
    expect(block([upper, { blockPart: "legs", measure: "reps" }])).toBe(false);
    expect(block([{ blockPart: "upper", measure: "time" }])).toBe(false);
  });

  const suggest = (sets: ReturnType<typeof set>[]) =>
    suggestLoad({
      loadKind: "dumbbell",
      scheme: {
        setsMin: 5,
        setsMax: 5,
        repsMin: 10,
        repsMax: 15,
        rirTarget: 1,
      },
      lastSets: blockProgressionSets(sets, 1),
      lastRepsMax: 15,
      readiness: "normal",
      isDeload: false,
    } as Parameters<typeof suggestLoad>[0]);

  it("adds 2.5 lb once all five rounds hit 15, despite the failure round and drop set", () => {
    const rounds = [1, 1, 1, 1, 0].map((rir) => set(17.5, 15, rir));
    expect(suggest([...rounds, set(12.5, 8, 0)])).toMatchObject({
      kind: "increase",
      load: 20,
    });
  });

  it("holds when a round misses the top of the range or an early round fails", () => {
    const short = [15, 15, 15, 14, 13].map((r) => set(17.5, r, 1));
    expect(suggest([...short, set(12.5, 8, 0)]).load).toBe(17.5);
    const early = [1, 0, 1, 1, 0].map((rir) => set(17.5, 15, rir));
    expect(suggest(early).load).toBe(17.5);
  });
});
