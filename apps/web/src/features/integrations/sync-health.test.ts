import { describe, expect, it } from "vitest";
import {
  buildSyncHealth,
  type SyncHealthFacts,
  type SyncHealthStream,
} from "./sync-health";

const NOW = new Date("2026-12-15T18:00:00Z"); // 12:00 in Chicago
const TZ = "America/Chicago";
const hoursAgo = (h: number) =>
  new Date(NOW.getTime() - h * 3_600_000).toISOString();
const fresh: SyncHealthFacts = {
  lastReceivedAt: hoursAgo(2),
  lastMappedAt: hoursAgo(2),
  failures7d: 0,
};
const facts = (
  over: Partial<Record<SyncHealthStream, SyncHealthFacts>> = {},
): Record<SyncHealthStream, SyncHealthFacts> => ({
  workouts: fresh,
  rides_with_power: fresh,
  daily: fresh,
  sleep: fresh,
  overnight: fresh,
  nutrition: fresh,
  walking: fresh,
  blood_pressure: fresh,
  ...over,
});
const row = (rows: ReturnType<typeof buildSyncHealth>, key: string) =>
  rows.find((r) => r.key === key)!;

describe("buildSyncHealth", () => {
  it("reads every stream fresh when data arrived recently", () => {
    const rows = buildSyncHealth(facts(), {
      now: NOW,
      timeZone: TZ,
      plannedRideDates: ["2026-12-15"],
    });
    expect(rows).toHaveLength(8);
    expect(rows.every((r) => !r.stale)).toBe(true);
  });

  it("flags rides only after 3 days with a ride planned since", () => {
    const old = { ...fresh, lastReceivedAt: hoursAgo(4 * 24) };
    const missed = buildSyncHealth(facts({ workouts: old }), {
      now: NOW,
      timeZone: TZ,
      plannedRideDates: ["2026-12-12", "2026-12-15"],
    });
    expect(row(missed, "workouts")).toMatchObject({ stale: true });
    expect(row(missed, "workouts").note).toContain("2026-12-12, 2026-12-15");
    const none = buildSyncHealth(facts({ workouts: old }), {
      now: NOW,
      timeZone: TZ,
      plannedRideDates: [],
    });
    expect(row(none, "workouts").stale).toBe(false);
  });

  it("flags sleep and daily after 1 day, nutrition after 2", () => {
    const rows = buildSyncHealth(
      facts({
        sleep: { ...fresh, lastReceivedAt: hoursAgo(30) },
        daily: { ...fresh, lastReceivedAt: hoursAgo(20) },
        nutrition: { ...fresh, lastReceivedAt: hoursAgo(40) },
      }),
      { now: NOW, timeZone: TZ, plannedRideDates: [] },
    );
    expect(row(rows, "sleep").stale).toBe(true);
    expect(row(rows, "daily").stale).toBe(false);
    expect(row(rows, "nutrition").stale).toBe(false);
    const stale = buildSyncHealth(
      facts({ nutrition: { ...fresh, lastReceivedAt: hoursAgo(25 * 24) } }),
      { now: NOW, timeZone: TZ, plannedRideDates: [] },
    );
    expect(row(stale, "nutrition")).toMatchObject({
      stale: true,
      note: "Last received 25 days ago",
    });
  });

  it("never flags walking, blood pressure or power, and flags nothing received", () => {
    const none: SyncHealthFacts = {
      lastReceivedAt: null,
      lastMappedAt: null,
      failures7d: 0,
    };
    const rows = buildSyncHealth(
      facts({
        walking: none,
        blood_pressure: none,
        rides_with_power: none,
        daily: none,
      }),
      { now: NOW, timeZone: TZ, plannedRideDates: [] },
    );
    expect(row(rows, "walking").stale).toBe(false);
    expect(row(rows, "blood_pressure").stale).toBe(false);
    expect(row(rows, "rides_with_power").stale).toBe(false);
    expect(row(rows, "daily")).toMatchObject({
      stale: true,
      note: "Nothing received yet",
    });
  });
});
