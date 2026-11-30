import type { TestTone } from "@fitness-app/application";
import { PageHeader } from "@/components/shared/page-header";
import { formatShortDate } from "@/features/program/helpers";
import { getFitnessTestsPageData } from "../server";
import { FitnessTestForm } from "./fitness-test-form";

const panel =
  "rounded-[1.75rem] border border-ink/10 bg-white/80 p-5 shadow-panel";

const TONE: Record<TestTone, string> = {
  green: "bg-pine/15 text-pine",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-ember/15 text-ember",
  none: "bg-ink/5 text-ink/50",
};

export async function FitnessTestsScreen() {
  const data = await getFitnessTestsPageData();
  return (
    <div className="space-y-5">
      <PageHeader
        title="Fitness tests"
        subtitle={
          data.nextTestWeek
            ? `Next battery week starts ${formatShortDate(data.nextTestWeek)}: Mon body comp + movement film, Tue grip + hang, Wed push-ups + planks, Thu bike test.`
            : "Battery weeks are set in Settings › Tests."
        }
      />

      <section className={panel}>
        <h2 className="font-display text-lg text-ink">Latest vs target</h2>
        <ul className="mt-3 divide-y divide-ink/5">
          {data.rows.map((r) => (
            <li
              key={r.key}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium text-ink">{r.label}</p>
                <p className="text-xs text-ink/55">
                  {r.target != null
                    ? `Target ${r.target}${r.floor != null ? `, floor ${r.floor}` : ""} ${r.unit}`
                    : `Baseline (${r.unit})`}
                  {r.testDate ? ` · ${formatShortDate(r.testDate)}` : ""}
                </p>
                {r.flag ? <p className="text-xs text-ember">{r.flag}</p> : null}
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${TONE[r.tone]}`}
              >
                {r.display ?? "Not tested"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className={panel}>
        <h2 className="font-display text-lg text-ink">Gated tests</h2>
        <ul className="mt-2 space-y-1 text-sm text-ink/70">
          {data.placeholders.map((p) => (
            <li key={p.key}>
              <span className="font-medium text-ink">{p.label}</span> (target{" "}
              {p.target}):{" "}
              {p.gateCleared
                ? `gate "${p.gateLabel}" is marked cleared; not scheduled. Test only with PT's OK.`
                : `locked by gate "${p.gateLabel}".`}
            </li>
          ))}
        </ul>
      </section>

      <section className={panel}>
        <h2 className="font-display text-lg text-ink">Log tests</h2>
        <div className="mt-3">
          <FitnessTestForm today={data.today} />
        </div>
      </section>

      {data.history.length > 0 ? (
        <section className={panel}>
          <h2 className="font-display text-lg text-ink">Recent entries</h2>
          <ul className="mt-2 space-y-1 text-xs text-ink/70">
            {data.history.map((h, i) => (
              <li
                key={`${h.date}-${h.label}-${i}`}
                className="flex justify-between gap-2"
              >
                <span>
                  {formatShortDate(h.date)} · {h.label}
                </span>
                <span className="tabular-nums">{h.value}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
