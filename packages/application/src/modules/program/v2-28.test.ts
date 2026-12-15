import { describe, expect, it } from "vitest";
import type { BodyMetric, KneeTest } from "@fitness-app/domain";
import { withoutBodyFatOutliers } from "../body-metrics/body-metric-helpers";
import { monthlyBatteryDue } from "./knee-tests";
import { suggestLoad, type SuggestLoadInput } from "./program-progression";

describe("leg extension weekly cap (v2.28)", () => {
  const base: SuggestLoadInput = {
    loadKind: "plate",
    scheme: { setsMin: 3, setsMax: 3, repsMin: 12, repsMax: 20, rirTarget: 2 },
    lastSets: [1, 2, 3].map(() => ({
      weight: 40,
      reps: 20,
      rir: 2,
      side: "left" as const,
    })),
    lastRepsMax: 20,
    readiness: "normal",
    isDeload: false,
    part: "legs",
  };

  it("holds an earned increase until a week after the last one", () => {
    const held = suggestLoad({
      ...base,
      increaseBlockedUntil: "2026-12-18",
      today: "2026-12-16",
    });
    expect(held).toMatchObject({ load: 40, kind: "same", held: true });
    expect(held.reason).toMatch(/once a week: next increase from 2026-12-18/);
  });

  it("increases once the week has passed", () => {
    const next = suggestLoad({
      ...base,
      increaseBlockedUntil: "2026-12-18",
      today: "2026-12-18",
    });
    expect(next.kind).toBe("increase");
  });
});

describe("monthly knee battery (v2.28)", () => {
  const test = (testDate: string, testType: string): KneeTest => ({
    testDate,
    testType,
    side: "L",
    value: 1,
    unit: "N",
    repIndex: 1,
    source: "manual",
    notes: null,
  });

  it("lists items not tested in the last 30 days", () => {
    const due = monthlyBatteryDue(
      [
        test("2026-12-10", "quad_iso_90"),
        test("2026-11-01", "thigh_girth"),
        test("2026-12-12", "acl_rsi"),
      ],
      "2026-12-15",
    );
    expect(due).not.toContain("Crane");
    expect(due).not.toContain("ACL-RSI");
    expect(due).toContain("Thigh girth");
    expect(due).toContain("Single-leg sit-to-stand");
  });
});

describe("scale body fat outliers (v2.28)", () => {
  const metric = (measuredOn: string, bodyFatPct: number): BodyMetric =>
    ({
      id: measuredOn,
      userId: "u",
      measuredOn,
      weightLb: 186,
      bodyFatPct,
      waistIn: null,
      source: { sourceType: "withings" },
    }) as unknown as BodyMetric;

  it("blanks a reading more than 3 points off the 14-day median", () => {
    const out = withoutBodyFatOutliers([
      metric("2026-11-08", 22.5),
      metric("2026-11-09", 22.8),
      metric("2026-11-10", 8.98),
      metric("2026-11-11", 22.6),
    ]);
    expect(out.map((m) => m.bodyFatPct)).toEqual([22.5, 22.8, null, 22.6]);
  });

  it("keeps readings when there are too few to judge", () => {
    const out = withoutBodyFatOutliers([
      metric("2026-11-08", 22.5),
      metric("2026-11-10", 8.98),
    ]);
    expect(out[1]?.bodyFatPct).toBe(8.98);
  });
});
