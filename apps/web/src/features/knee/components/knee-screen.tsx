import Link from "next/link";
import {
  ACL_RSI_EVERY_DAYS,
  aclRsiDue,
  bestBySide,
  CRANE_EVERY_DAYS,
  type GateBoard,
  type GateCriterion,
  type LegExtensionReading,
  latestHq,
  latestValue,
  lsiPct,
  RTS_LSI,
  SYMMETRY_BANDS,
  type CraneRelative,
  type SidePair,
  type SymmetryBand,
  type SymmetryRow,
} from "@fitness-app/application";
import type { KneeTest } from "@fitness-app/domain";
import { PageHeader } from "@/components/shared/page-header";
import { formatShortDate } from "@/features/program/helpers";
import { getKneePageData } from "../server";
import { ClinicVisitForm } from "./clinic-visit-form";
import { KneeTestForm } from "./knee-test-form";

const panel =
  "rounded-[1.75rem] border border-ink/10 bg-white/80 p-5 shadow-panel";

/** Quad LSI per test date against the lsi_target lines. */
function LsiTrend({
  points,
  targets,
}: {
  points: { date: string; lsi: number }[];
  targets: number[];
}) {
  if (points.length === 0) {
    return <p className="mt-2 text-sm text-ink/55">No crane tests yet.</p>;
  }
  const min = 40;
  const max = 110;
  const height = 120;
  const width = 320;
  const pad = 24;
  const y = (v: number) =>
    height - ((Math.min(Math.max(v, min), max) - min) / (max - min)) * height;
  const x = (i: number) =>
    points.length <= 1
      ? width / 2
      : (i / (points.length - 1)) * (width - 2 * pad) + pad;
  return (
    <svg
      viewBox={`0 0 ${width} ${height + 16}`}
      className="mt-2 h-auto w-full"
      role="img"
      aria-label={`Quad LSI: ${points.map((p) => `${p.date} ${p.lsi}%`).join(", ")}`}
    >
      {targets.map((t) => (
        <g key={t}>
          <line
            x1={0}
            x2={width}
            y1={y(t)}
            y2={y(t)}
            stroke="currentColor"
            className="text-ink/20"
            strokeDasharray="4 4"
          />
          <text
            x={width - 2}
            y={y(t) - 2}
            textAnchor="end"
            className="fill-ink/45 text-[10px]"
          >
            {t}%
          </text>
        </g>
      ))}
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        className="text-pine"
        points={points.map((p, i) => `${x(i)},${y(p.lsi)}`).join(" ")}
      />
      {points.map((p, i) => (
        <g key={p.date}>
          <circle cx={x(i)} cy={y(p.lsi)} r={3} className="fill-pine" />
          <text
            x={x(i)}
            y={y(p.lsi) - 6}
            textAnchor="middle"
            className="fill-ink/70 text-[9px]"
          >
            {p.lsi}
          </text>
          {i === 0 || i === points.length - 1 || points.length <= 6 ? (
            <text
              x={x(i)}
              y={height + 13}
              textAnchor="middle"
              className="fill-ink/50 text-[10px]"
            >
              {formatShortDate(p.date)}
            </text>
          ) : null}
        </g>
      ))}
    </svg>
  );
}

const DOT: Record<GateCriterion["state"], string> = {
  pass: "bg-pine",
  fail: "bg-ember",
  missing: "bg-ink/20",
  stale: "bg-ink/20",
};

const STATUS: Record<GateBoard["status"], [string, string]> = {
  cleared: ["Cleared", "text-pine"],
  ready: ["Criteria met: ask PT", "text-pine"],
  not_yet: ["Not yet", "text-ink/55"],
};

/** One gate: each criterion green, red, or grey (missing or older than 14 days). */
function GateCard({ board }: { board: GateBoard }) {
  const [label, tone] = STATUS[board.status];
  return (
    <div className="rounded-2xl border border-ink/10 bg-white p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold text-ink">{board.title}</h3>
        <span className={`text-xs font-semibold ${tone}`}>
          {label} · {board.met}/{board.total}
        </span>
      </div>
      <ul className="mt-2 space-y-1.5">
        {board.criteria.map((c) => (
          <li key={c.key} className="flex items-start gap-2 text-sm">
            <span
              aria-hidden="true"
              className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[c.state]}`}
            />
            <span className="min-w-0 flex-1 text-ink/80">
              {c.label}
              <span className="sr-only">: {c.state}</span>
            </span>
            <span className="shrink-0 text-right text-xs tabular-nums text-ink/55">
              {c.state === "missing" && !c.detail
                ? "no data"
                : [c.detail, c.state === "stale" ? "old" : null]
                    .filter(Boolean)
                    .join(" · ")}
            </span>
          </li>
        ))}
      </ul>
      {board.gate?.notes ? (
        <p className="mt-2 text-xs leading-5 text-ink/55">{board.gate.notes}</p>
      ) : null}
    </div>
  );
}

/** Weekly single-leg leg extension: newest first, last 6 tests. */
function LegExtensionPanel({ readings }: { readings: LegExtensionReading[] }) {
  const recent = [...readings].reverse().slice(0, 6);
  const newest = recent[0] ?? null;
  return (
    <section className={panel}>
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-pine">
        Leg extension symmetry (weekly)
      </p>
      {newest ? (
        <>
          <p className="mt-2 text-sm text-ink">
            <span className="font-display text-2xl">
              {newest.symmetry != null ? `${newest.symmetry}%` : "–"}
            </span>{" "}
            L {newest.repsL ?? "–"} / R {newest.repsR ?? "–"} reps
            {newest.loadL != null ? ` at ${newest.loadL} lb` : ""} ·{" "}
            {formatShortDate(newest.date)}
          </p>
          {recent.length > 1 ? (
            <ul className="mt-2 divide-y divide-ink/10 text-sm">
              {recent.slice(1).map((r) => (
                <li key={r.date} className="flex justify-between gap-3 py-1">
                  <span className="text-ink/70">{formatShortDate(r.date)}</span>
                  <span className="tabular-nums text-ink">
                    {r.symmetry != null ? `${r.symmetry}%` : "–"} · L{" "}
                    {r.repsL ?? "–"} / R {r.repsR ?? "–"}
                    {r.loadL != null ? ` @ ${r.loadL} lb` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <p className="mt-2 text-sm text-ink/55">
          No leg extension tests yet. Every Sunday: same load each leg, reps to
          RIR 1, left first.
        </p>
      )}
      <p className="mt-1 text-xs text-ink/50">
        Symmetry = L reps / R reps at the same load. Shown beside the crane LSI;
        the gates still use the crane until the 11/16-11/22 cross-calibration.
      </p>
    </section>
  );
}

const BAND_CLASS: Record<SymmetryBand, string> = {
  green: "bg-pine/15 text-pine",
  yellow: "bg-amber-100 text-amber-800",
  red: "bg-ember/15 text-ember",
};

/**
 * Left vs right in one list (program v2.23): LSI, Galpin band and the 90%
 * return-to-sport line, then crane force per kg of body weight.
 */
function SymmetryPanel({
  rows,
  crane,
}: {
  rows: SymmetryRow[];
  crane: CraneRelative | null;
}) {
  const m = SYMMETRY_BANDS.morphology;
  const f = SYMMETRY_BANDS.function;
  return (
    <section className={panel}>
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-pine">
        Left vs right
      </p>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-ink/55">No L/R readings yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-ink/10 text-sm">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center justify-between py-2">
              <span className="mr-3 min-w-0">
                <span className="block text-ink">
                  {r.label}{" "}
                  <span className="text-xs text-ink/50">
                    {r.kind === "morphology" ? "size" : "function"} ·{" "}
                    {formatShortDate(r.date)}
                  </span>
                </span>
                <span className="block text-xs tabular-nums text-ink/60">
                  L {r.left} / R {r.right} {r.unit} · {r.asymmetryPct}% apart
                  {r.note ? ` · ${r.note}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span
                  className={`inline-block rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${BAND_CLASS[r.band]}`}
                >
                  {r.lsi}%
                </span>
                <span
                  className={`block text-[11px] ${r.meetsRts ? "text-pine" : "text-ink/50"}`}
                >
                  {r.meetsRts ? `✓ ${RTS_LSI}% line` : `under ${RTS_LSI}%`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {crane ? (
        <p className="mt-2 text-sm text-ink">
          Crane per kg body weight: L {crane.leftNPerKg} / R {crane.rightNPerKg}{" "}
          N/kg ({crane.weightKg} kg, {formatShortDate(crane.weightDate)}).
          {crane.leftVsRightBestPct != null ? (
            <span className="block text-xs text-ink/60">
              Left is {crane.leftVsRightBestPct}% of the right&apos;s best (
              {crane.rightBestN} N): LSI can flatter a right leg that has
              detrained.
            </span>
          ) : null}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-ink/50">
        LSI = L / R (timed hop R / L). Bands by gap between legs: size green
        under {m.green}%, red over {m.red}%; function green under {f.green}%,
        red over {f.red}%. Return to sport and cutting: {RTS_LSI}% or more on
        quad strength and every hop, plus PT and surgeon OK.
      </p>
    </section>
  );
}

function last(pairs: SidePair[]) {
  return pairs[pairs.length - 1] ?? null;
}

/** H:Q per leg on the newest crane test with hamstring pulls. */
function hqRow(tests: KneeTest[]) {
  const hq = latestHq(tests);
  if (!hq) return null;
  const f = (v: number | null) => (v != null ? v.toFixed(2) : "–");
  return `L ${f(hq.left)} / R ${f(hq.right)} (${formatShortDate(hq.date)})`;
}

/** Newest value of each other reading, with its date. */
function latestRows(tests: KneeTest[]) {
  const value = (type: string, unit: string) => {
    const v = latestValue(
      tests.filter((t) => t.side !== "R"),
      type,
    );
    return v ? `${v.value}${unit} (${formatShortDate(v.date)})` : null;
  };
  const pair = (type: string, unit: string, lsi = false) => {
    const p = last(bestBySide(tests, type));
    if (!p) return null;
    const l = lsi ? lsiPct(p.left, p.right) : null;
    return `L ${p.left ?? "–"} / R ${p.right ?? "–"}${unit}${l != null ? `, LSI ${l}%` : ""} (${formatShortDate(p.date)})`;
  };
  return [
    ["Flexion active", value("flexion_active", "°")],
    ["Flexion passive", value("flexion_passive", "°")],
    ["Extension", value("extension", "°")],
    ["Knee girth", pair("knee_girth", " cm")],
    ["Thigh girth", pair("thigh_girth", " cm")],
    ["Walking asymmetry", value("walking_asymmetry", "%")],
    ["H:Q 90°", hqRow(tests)],
    ["ACL-RSI", value("acl_rsi", "%")],
    ["Single hop", pair("hop_single", " cm", true)],
    // Clinic readings. MMT is a manual grade: shown, never an LSI input.
    ["MMT (manual)", pair("manual_muscle_test", "/5")],
    ["LEFS", value("lefs", "/80")],
    ["LEFS impaired", value("lefs_impaired_pct", "%")],
    ["Pain at rest", value("pain_rest", "/10")],
    ["Pain with activity", value("pain_activity", "/10")],
  ].filter((r): r is [string, string] => r[1] != null);
}

export async function KneeScreen() {
  const data = await getKneePageData();
  const l = data.latest;
  const rows = latestRows(data.tests);
  return (
    <div className="space-y-4 lg:space-y-6">
      <PageHeader
        title="Knee tests"
        subtitle={
          <>
            Weekly leg extension, monthly crane test, ROM, girth and hop tests.
            L = operated knee.{" "}
            <Link href="/program/review" className="font-semibold text-pine">
              Weekly review
            </Link>
          </>
        }
      />

      <SymmetryPanel rows={data.symmetry} crane={data.craneRelative} />

      <section className={panel}>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-pine">
          Quad LSI 90°
        </p>
        {l ? (
          <p className="mt-2 text-sm text-ink">
            <span className="font-display text-2xl">
              {l.lsi != null ? `${l.lsi}%` : "–"}
            </span>{" "}
            L {l.left ?? "–"} / R {l.right ?? "–"} N · {formatShortDate(l.date)}{" "}
            ({l.source.replace(/_/g, " ")})
            {l.lsi != null ? (
              <span className="block text-xs text-ink/60">
                {l.basis === "right_best"
                  ? `Denominator: the right's best to date, ${l.denominator} N.`
                  : `Denominator: same-day R best of 3, ${l.denominator} N.`}
                {l.left != null && l.right != null && l.right > 0
                  ? ` Same-day L/R ${Math.round((l.left / l.right) * 1000) / 10}% (reference only).`
                  : null}
              </span>
            ) : null}
          </p>
        ) : null}
        {l?.legSessionDayBefore ? (
          <p
            role="alert"
            className="mt-2 rounded-xl bg-ember/10 px-3 py-2 text-sm font-semibold text-ember"
          >
            Leg session yesterday: strength numbers may read low.
          </p>
        ) : null}
        {data.quadDrop ? (
          <p
            role="alert"
            className="mt-2 rounded-xl bg-ember/10 px-3 py-2 text-sm font-semibold text-ember"
          >
            Left quad down {data.quadDrop.dropN} N ({data.quadDrop.previousLeft}{" "}
            to {data.quadDrop.left} N): leg loads held.
          </p>
        ) : null}
        <LsiTrend points={data.trend} targets={data.lsiTargets} />
        <p className="mt-1 text-xs text-ink/50">
          Best of 3 per side, both apps. LSI divides by the right&apos;s best to
          date (the right weakens with less use, so same-day overstates
          recovery). Lines: {data.lsiTargets.join(" / ")}%.
        </p>
      </section>

      <LegExtensionPanel readings={data.legExtension} />

      <section className={panel}>
        <h2 className="font-display text-lg text-ink">Gates</h2>
        <p className="mt-1 text-xs text-ink/55">
          Green passes, red fails, grey is missing or over 14 days old. Clearing
          stays a PT or ortho call:{" "}
          <Link href="/settings#gates" className="font-semibold text-pine">
            record it in Settings
          </Link>
          .
        </p>
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          {data.gates.map((b) => (
            <GateCard key={b.key} board={b} />
          ))}
        </div>
      </section>

      <section className={panel}>
        <h2 className="font-display text-lg text-ink">New test</h2>
        {data.craneDue ? (
          <p
            role="alert"
            className="mt-2 rounded-xl bg-sand/70 px-3 py-2 text-sm text-ink"
          >
            Crane test is due (monthly, every {CRANE_EVERY_DAYS} days).
          </p>
        ) : null}
        {aclRsiDue(data.tests, data.today) ? (
          <p
            role="alert"
            className="mt-2 rounded-xl bg-sand/70 px-3 py-2 text-sm text-ink"
          >
            ACL-RSI is due (monthly, every {ACL_RSI_EVERY_DAYS} days): score it
            0-100 in this form.
          </p>
        ) : null}
        <div className="mt-3">
          <KneeTestForm
            today={data.today}
            spreadLimitN={data.spreadLimitN}
            rightBests={data.rightBests}
            hopsOpen={data.hopsOpen}
          />
        </div>
      </section>

      <section className={panel}>
        <h2 className="font-display text-lg text-ink">Clinic visit</h2>
        <p className="mt-1 text-xs text-ink/55">
          What PT or the surgeon measured. Counts as a PT visit in the weekly
          review.
        </p>
        <div className="mt-3">
          <ClinicVisitForm today={data.today} />
        </div>
      </section>

      {rows.length > 0 ? (
        <section className={panel}>
          <h2 className="font-display text-lg text-ink">Latest readings</h2>
          <ul className="mt-2 divide-y divide-ink/10 text-sm">
            {rows.map(([label, value]) => (
              <li key={label} className="flex justify-between gap-3 py-1.5">
                <span className="text-ink/70">{label}</span>
                <span className="text-right tabular-nums text-ink">
                  {value}
                </span>
              </li>
            ))}
          </ul>
          {data.recent.length > 0 ? (
            <p className="mt-2 text-xs text-ink/50">
              Entered here:{" "}
              {data.recent
                .map((r) => `${formatShortDate(r.date)} (${r.count})`)
                .join(", ")}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
