/**
 * Apple Health (Health Auto Export) sync health, per data stream: when data
 * last arrived, when it last mapped onto an app table, failures in the last
 * seven days, and whether it has gone stale. Pure, so the rules are tested
 * without a database.
 */

export type SyncHealthStream =
  | "workouts"
  | "rides_with_power"
  | "daily"
  | "sleep"
  | "overnight"
  | "walking"
  | "blood_pressure";

export type SyncHealthFacts = {
  lastReceivedAt: string | null;
  lastMappedAt: string | null;
  failures7d: number;
};

export type SyncHealthRow = SyncHealthFacts & {
  key: SyncHealthStream;
  label: string;
  stale: boolean;
  /** Why the row reads stale, or what its freshness rule is. */
  note: string;
};

type StreamRule = {
  key: SyncHealthStream;
  label: string;
  /** Days without new data before the stream reads stale; null: never. */
  staleAfterDays: number | null;
  rule: string;
};

export const SYNC_HEALTH_STREAMS: StreamRule[] = [
  {
    key: "workouts",
    label: "Rides",
    staleAfterDays: 3,
    rule: "Stale after 3 days when a ride was planned since",
  },
  {
    key: "rides_with_power",
    label: "Rides with power",
    staleAfterDays: null,
    rule: "Peloton power in Apple Health; no freshness rule",
  },
  {
    key: "daily",
    label: "Steps and activity",
    staleAfterDays: 1,
    rule: "Stale after 1 day",
  },
  {
    key: "sleep",
    label: "Sleep",
    staleAfterDays: 1,
    rule: "Stale after 1 day",
  },
  {
    key: "overnight",
    label: "Overnight vitals",
    staleAfterDays: 1,
    rule: "Stale after 1 day",
  },
  {
    key: "walking",
    label: "Walking speed and asymmetry",
    staleAfterDays: null,
    rule: "No freshness rule",
  },
  {
    key: "blood_pressure",
    label: "Blood pressure",
    staleAfterDays: null,
    rule: "Only when a reading is entered",
  },
];

const DAY_MS = 86_400_000;

/** The calendar date of an instant in a time zone (YYYY-MM-DD). */
export function localDateOf(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone });
}

export function buildSyncHealth(
  facts: Record<SyncHealthStream, SyncHealthFacts>,
  options: {
    now: Date;
    timeZone: string;
    /** Local dates with a planned ride, up to today. */
    plannedRideDates: string[];
  },
): SyncHealthRow[] {
  const today = localDateOf(options.now.toISOString(), options.timeZone);
  return SYNC_HEALTH_STREAMS.map((stream) => {
    const f = facts[stream.key];
    const ageDays = f.lastReceivedAt
      ? (options.now.getTime() - Date.parse(f.lastReceivedAt)) / DAY_MS
      : null;
    let stale = false;
    let note = stream.rule;
    if (stream.staleAfterDays != null) {
      const tooOld = ageDays == null || ageDays > stream.staleAfterDays;
      if (stream.key === "workouts") {
        const since = f.lastReceivedAt
          ? localDateOf(f.lastReceivedAt, options.timeZone)
          : "";
        const missed = options.plannedRideDates.filter(
          (d) => d > since && d <= today,
        );
        stale = tooOld && missed.length > 0;
        if (stale) {
          note = `No ride received since ${missed.length} planned ${
            missed.length === 1 ? "ride" : "rides"
          } (${missed.join(", ")})`;
        }
      } else {
        stale = tooOld;
        if (stale) {
          note =
            ageDays == null
              ? "Nothing received yet"
              : `Last received ${Math.floor(ageDays)} days ago`;
        }
      }
    }
    return { key: stream.key, label: stream.label, ...f, stale, note };
  });
}

/** A Health Auto Export receipt row (sync_job_runs, one per synced request). */
export type ReceiptRow = {
  createdAt: string;
  payload: {
    via?: string;
    metrics?: Record<string, unknown>;
    ignoredMetrics?: string[];
    workouts?: unknown[];
  } | null;
};

export type ReceiptSummary = {
  lastAt: string;
  lastVia: string | null;
  lastMetrics: number;
  lastWorkouts: number;
  requests7d: number;
  /** Metric names requests carried that the mapper does not read. */
  ignoredMetrics: string[];
};

/** Latest request and the union of ignored metric names; rows newest first. */
export function summarizeReceipts(rows: ReceiptRow[]): ReceiptSummary | null {
  const last = rows[0];
  if (!last) return null;
  const ignored = new Set<string>();
  for (const row of rows) {
    for (const name of row.payload?.ignoredMetrics ?? []) ignored.add(name);
  }
  return {
    lastAt: last.createdAt,
    lastVia: last.payload?.via ?? null,
    lastMetrics: Object.keys(last.payload?.metrics ?? {}).length,
    lastWorkouts: last.payload?.workouts?.length ?? 0,
    requests7d: rows.length,
    ignoredMetrics: [...ignored].sort(),
  };
}
