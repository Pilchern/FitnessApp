import type { AppleHealthSyncHealth } from "../types";

type SyncHealthCardProps = {
  health: AppleHealthSyncHealth | null;
};

const VIA_LABEL: Record<string, string> = {
  relay: "through the relay",
  relay_upload: "through the relay (stored upload)",
  direct: "straight to the app, not the relay",
};

/** Apple Health (Health Auto Export) sync health, one row per data stream. */
export function SyncHealthCard({ health }: SyncHealthCardProps) {
  const staleCount = health?.rows.filter((r) => r.stale).length ?? 0;

  return (
    <section className="rounded-[1.75rem] border border-ink/10 bg-white/80 p-6 shadow-panel">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-pine">
          Apple Health
        </p>
        <h2 className="mt-3 font-display text-2xl text-ink">Sync health</h2>
      </div>

      {!health ? (
        <p className="mt-4 text-sm leading-6 text-ink/75">
          Sync health could not be read right now.
        </p>
      ) : (
        <>
          {staleCount > 0 || health.rejected7d > 0 ? (
            <div className="mt-4 rounded-xl border border-ember/20 bg-ember/10 px-4 py-3 text-sm text-ember">
              {staleCount > 0
                ? `${staleCount} ${staleCount === 1 ? "stream is" : "streams are"} stale. `
                : ""}
              {health.rejected7d > 0
                ? `${health.rejected7d} Health Auto Export ${
                    health.rejected7d === 1 ? "request was" : "requests were"
                  } rejected in the last 7 days${
                    health.lastRejected
                      ? ` (latest ${health.lastRejected.at}${
                          health.lastRejected.reason
                            ? `: ${health.lastRejected.reason}`
                            : ""
                        })`
                      : ""
                  }.`
                : ""}
            </div>
          ) : null}

          {health.lastRequest ? (
            <p className="mt-4 text-sm leading-6 text-ink/75">
              Last request {health.lastRequest.lastAtLabel},{" "}
              {VIA_LABEL[health.lastRequest.lastVia ?? ""] ?? "route unknown"}:{" "}
              {health.lastRequest.lastMetrics} metrics,{" "}
              {health.lastRequest.lastWorkouts} workouts.{" "}
              {health.lastRequest.requests7d} requests in 7 days.
            </p>
          ) : (
            <p className="mt-4 text-sm leading-6 text-ink/75">
              No Health Auto Export request recorded in the last 7 days.
            </p>
          )}
          {health.lastRequest?.ignoredMetrics.length ? (
            <p className="mt-2 text-sm leading-6 text-ember">
              Sent but not read (7 days):{" "}
              {health.lastRequest.ignoredMetrics.join(", ")}. Remove them from
              the automation, or a metric was renamed.
            </p>
          ) : null}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-[0.14em] text-ink/60">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Stream</th>
                  <th className="py-2 pr-3 font-semibold">Last received</th>
                  <th className="py-2 pr-3 font-semibold">Last mapped</th>
                  <th className="py-2 pr-3 font-semibold">Failures (7d)</th>
                  <th className="py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {health.rows.map((row) => (
                  <tr key={row.key} className="border-t border-ink/10">
                    <td className="py-2 pr-3 font-medium text-ink">
                      {row.label}
                    </td>
                    <td className="py-2 pr-3 text-ink/80">
                      {row.lastReceivedLabel}
                    </td>
                    <td className="py-2 pr-3 text-ink/80">
                      {row.lastMappedLabel}
                    </td>
                    <td
                      className={`py-2 pr-3 ${
                        row.failures7d > 0 ? "text-ember" : "text-ink/80"
                      }`}
                    >
                      {row.failures7d}
                    </td>
                    <td className="py-2">
                      <span
                        className={row.stale ? "text-ember" : "text-pine"}
                        title={row.note}
                      >
                        {row.stale ? "Stale" : "OK"}
                      </span>
                      {row.stale ? (
                        <p className="text-xs text-ink/60">{row.note}</p>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
