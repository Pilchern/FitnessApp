import { describe, expect, it } from "vitest";
import type { RecoveryCheckin } from "@fitness-app/domain";
import { readinessTrend } from "./readiness-trend";

const TODAY = "2026-12-01";

function shift(isoDate: string, days: number) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function row(
  checkinDate: string,
  values: Partial<RecoveryCheckin>,
): RecoveryCheckin {
  return {
    checkinDate,
    restingHeartRate: null,
    hrv: null,
    sleepHrvAvg: null,
    energyLevel: null,
    sorenessLevel: null,
    stressLevel: null,
    ...values,
  } as RecoveryCheckin;
}

/** 30 baseline days ending 9 days ago (HRV 50/54, RHR 60/62), then the given last 8. */
function history(last8: Partial<RecoveryCheckin>[]) {
  const rows: RecoveryCheckin[] = [];
  for (let i = 38; i >= 8; i--) {
    rows.push(
      row(shift(TODAY, -i), {
        hrv: i % 2 ? 50 : 54,
        restingHeartRate: i % 2 ? 60 : 62,
        energyLevel: 7,
        sorenessLevel: 3,
      }),
    );
  }
  last8.forEach((v, idx) => {
    rows.push(
      row(shift(TODAY, -(7 - idx)), {
        hrv: 52,
        restingHeartRate: 61,
        energyLevel: 7,
        sorenessLevel: 3,
        ...v,
      }),
    );
  });
  return rows;
}

const off = { hrv: 40 };
const normal = {};

describe("readinessTrend", () => {
  it("says train when everything is in range", () => {
    const t = readinessTrend(history(Array(8).fill(normal)), TODAY);
    expect(t.call).toBe("train");
    expect(t.streak).toBe(0);
  });

  it("ignores a single off morning", () => {
    const t = readinessTrend(history([...Array(7).fill(normal), off]), TODAY);
    expect(t.call).toBe("train");
    expect(t.streak).toBe(1);
    expect(t.message).toMatch(/Ignore it/);
  });

  it("reduces after 3 off mornings in a row", () => {
    const t = readinessTrend(
      history([...Array(5).fill(normal), off, off, off]),
      TODAY,
    );
    expect(t.call).toBe("reduce");
    expect(t.streak).toBe(3);
  });

  it("reduces on 4 of the last 6, not in a row", () => {
    const t = readinessTrend(
      history([normal, normal, off, normal, off, off, normal, off]),
      TODAY,
    );
    expect(t.streak).toBe(1);
    expect(t.offOfLastSix).toBe(4);
    expect(t.call).toBe("reduce");
  });

  it("restores after 7 off mornings in a row", () => {
    const t = readinessTrend(history([normal, ...Array(7).fill(off)]), TODAY);
    expect(t.call).toBe("restore");
  });

  it("restores when HRV, resting HR and how you feel all drop for 3 mornings", () => {
    const bad = { hrv: 40, restingHeartRate: 70, energyLevel: 4 };
    const t = readinessTrend(
      history([...Array(5).fill(normal), bad, bad, bad]),
      TODAY,
    );
    expect(t.call).toBe("restore");
  });

  it("needs a baseline before it calls anything", () => {
    const t = readinessTrend([row(TODAY, { hrv: 40 })], TODAY);
    expect(t.call).toBe("train");
    expect(t.days).toHaveLength(0);
  });
});
