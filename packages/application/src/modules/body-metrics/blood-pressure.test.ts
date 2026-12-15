import { describe, expect, it } from "vitest";
import { summarizeBloodPressure, type BloodPressureReading } from "../../index";

const r = (
  measuredLocal: string,
  systolic: number,
  diastolic: number,
): BloodPressureReading => ({
  measuredLocal,
  systolic,
  diastolic,
  pulse: null,
});

describe("summarizeBloodPressure", () => {
  it("averages the last 7 days and splits morning from evening", () => {
    const s = summarizeBloodPressure(
      [
        r("2026-12-30T07:00:00", 140, 90), // outside the 7 days
        r("2027-01-05T07:00:00", 124, 78),
        r("2027-01-05T19:30:00", 118, 74),
        r("2027-01-06T06:45:00", 128, 80),
        r("2027-01-06T20:00:00", 120, 76),
      ],
      "2027-01-06",
    );
    expect(s.week).toEqual({ systolic: 123, diastolic: 77, count: 4 });
    expect(s.morning).toEqual({ systolic: 126, diastolic: 79, count: 2 });
    expect(s.evening).toEqual({ systolic: 119, diastolic: 75, count: 2 });
    expect(s.latest?.measuredLocal).toBe("2027-01-06T20:00:00");
    expect(s.flagged).toBe(false);
  });

  it("flags a 7-day average at 130 systolic or 80 diastolic", () => {
    expect(
      summarizeBloodPressure([r("2027-01-06T07:00:00", 126, 80)], "2027-01-06")
        .flagged,
    ).toBe(true);
    expect(
      summarizeBloodPressure([r("2027-01-06T07:00:00", 130, 70)], "2027-01-06")
        .flagged,
    ).toBe(true);
  });

  it("returns empty averages with no readings", () => {
    const s = summarizeBloodPressure([], "2027-01-06");
    expect(s.week).toBeNull();
    expect(s.flagged).toBe(false);
  });
});
