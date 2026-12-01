import type {
  DexaScan,
  FitnessTest,
  IsoDate,
  KneeTest,
} from "@fitness-app/domain";
import { latestTest } from "./fitness-tests";
import {
  bestBySide,
  legExtensionSymmetry,
  lsiPct,
  quadLsiByDate,
} from "./knee-tests";

/**
 * Left vs right in one place (program v2.23). L is the operated leg.
 *
 * LSI = L / R x 100 (for a timed test, where lower is better, R / L).
 * Asymmetry % = |L - R| / the larger side x 100.
 *
 * Galpin's bands [fact]: morphology (muscle size: DEXA lean, girth) under 5%
 * green, 5-10% yellow, over 10% red; function (strength, power, hops) under
 * 10% green, 10-20% yellow, over 20% red. ACL return to sport needs LSI 90%
 * or more on quad strength and the hop battery [fact]. LSI can overstate
 * recovery when the right leg detrains, so the crane row also shows force
 * per kg of body weight and the left against the right's best to date.
 */

export type SymmetryKind = "morphology" | "function";
export type SymmetryBand = "green" | "yellow" | "red";

/** Asymmetry % limits: under `green` is green, over `red` is red. */
export const SYMMETRY_BANDS: Record<
  SymmetryKind,
  { green: number; red: number }
> = {
  morphology: { green: 5, red: 10 },
  function: { green: 10, red: 20 },
};

/** Return-to-sport line, LSI %. */
export const RTS_LSI = 90;

export type SymmetryRow = {
  key: string;
  label: string;
  kind: SymmetryKind;
  unit: string;
  left: number;
  right: number;
  date: IsoDate;
  /** L / R x 100 (R / L for timed), one decimal. */
  lsi: number;
  /** |L - R| / larger x 100, one decimal. */
  asymmetryPct: number;
  band: SymmetryBand;
  /** LSI at or over 90%. */
  meetsRts: boolean;
  note: string | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function asymmetryPct(left: number, right: number): number | null {
  const larger = Math.max(left, right);
  if (!(larger > 0)) return null;
  return round1((Math.abs(left - right) / larger) * 100);
}

export function symmetryBand(
  kind: SymmetryKind,
  asymmetry: number,
): SymmetryBand {
  const b = SYMMETRY_BANDS[kind];
  if (asymmetry < b.green) return "green";
  return asymmetry > b.red ? "red" : "yellow";
}

function row(input: {
  key: string;
  label: string;
  kind: SymmetryKind;
  unit: string;
  left: number | null;
  right: number | null;
  date: IsoDate;
  lowerIsBetter?: boolean;
  lsi?: number | null;
  note?: string | null;
}): SymmetryRow | null {
  const { left, right } = input;
  if (left == null || right == null || !(left > 0) || !(right > 0)) {
    return null;
  }
  const lsi =
    input.lsi ??
    (input.lowerIsBetter ? lsiPct(right, left) : lsiPct(left, right));
  const asym = asymmetryPct(left, right);
  if (lsi == null || asym == null) return null;
  return {
    key: input.key,
    label: input.label,
    kind: input.kind,
    unit: input.unit,
    left,
    right,
    date: input.date,
    lsi,
    asymmetryPct: asym,
    band: symmetryBand(input.kind, asym),
    meetsRts: lsi >= RTS_LSI,
    note: input.note ?? null,
  };
}

/** Newest date's pair of a sided knee test (best per side that day). */
function latestPair(tests: KneeTest[], type: string) {
  const pairs = bestBySide(tests, type).filter(
    (p) => p.left != null && p.right != null,
  );
  return pairs[pairs.length - 1] ?? null;
}

/** Fastest trial per side on the newest date with both sides (timed hop). */
function latestFastestPair(tests: KneeTest[], type: string) {
  const dates = [
    ...new Set(
      tests
        .filter((t) => t.testType === type && t.value > 0)
        .map((t) => t.testDate),
    ),
  ].sort();
  for (const date of dates.reverse()) {
    const side = (s: "L" | "R") => {
      const v = tests
        .filter(
          (t) =>
            t.testType === type &&
            t.testDate === date &&
            t.side === s &&
            t.value > 0,
        )
        .map((t) => t.value);
      return v.length > 0 ? Math.min(...v) : null;
    };
    const left = side("L");
    const right = side("R");
    if (left != null && right != null) return { date, left, right };
  }
  return null;
}

export const HOP_TESTS = [
  { type: "hop_single", label: "Single hop", unit: "cm", timed: false },
  { type: "hop_triple", label: "Triple hop", unit: "cm", timed: false },
  { type: "hop_crossover", label: "Crossover hop", unit: "cm", timed: false },
  { type: "hop_6m_timed", label: "6 m timed hop", unit: "s", timed: true },
] as const;

export type ThighGirthReading = {
  date: IsoDate;
  left: number;
  right: number;
  unit: string;
};

/**
 * Every L/R measure with a reading, morphology first. Rows without both
 * sides are left out. The crane row uses the same LSI denominator as the
 * knee gates (`quadLsiByDate`).
 */
export function buildSymmetryRows(input: {
  kneeTests: KneeTest[];
  fitnessTests: FitnessTest[];
  dexa: Pick<DexaScan, "scanDate" | "leftLegLeanLb" | "rightLegLeanLb"> | null;
  /** Thigh girth from body metrics, when newer than the knee test one. */
  thighFromBody?: ThighGirthReading | null;
}): SymmetryRow[] {
  const rows: (SymmetryRow | null)[] = [];
  const { kneeTests } = input;

  if (input.dexa) {
    rows.push(
      row({
        key: "dexa_leg_lean",
        label: "DEXA leg lean",
        kind: "morphology",
        unit: "lb",
        left: input.dexa.leftLegLeanLb ?? null,
        right: input.dexa.rightLegLeanLb ?? null,
        date: input.dexa.scanDate,
      }),
    );
  }

  const thighKnee = latestPair(kneeTests, "thigh_girth");
  const thighBody = input.thighFromBody ?? null;
  const thigh =
    thighBody && (!thighKnee || thighBody.date > thighKnee.date)
      ? thighBody
      : thighKnee
        ? {
            date: thighKnee.date,
            left: thighKnee.left,
            right: thighKnee.right,
            unit: "cm",
          }
        : null;
  if (thigh) {
    rows.push(
      row({
        key: "thigh_girth",
        label: "Thigh girth",
        kind: "morphology",
        unit: thigh.unit,
        left: thigh.left,
        right: thigh.right,
        date: thigh.date,
      }),
    );
  }

  const quad = quadLsiByDate(kneeTests).filter(
    (p) => p.left != null && p.right != null && p.lsi != null,
  );
  const crane = quad[quad.length - 1];
  if (crane) {
    rows.push(
      row({
        key: "quad_iso_90",
        label: "Quad, crane 90°",
        kind: "function",
        unit: "N",
        left: crane.left,
        // Same denominator as the knee gates: the right's best to date
        // while the right side is unsettled, else that day's right.
        right: crane.denominator ?? crane.right,
        date: crane.date,
        note: crane.basis === "right_best" ? "R = right's best to date" : null,
      }),
    );
  }

  const ext = legExtensionSymmetry(kneeTests).filter((r) => r.symmetry != null);
  const lastExt = ext[ext.length - 1];
  if (lastExt) {
    rows.push(
      row({
        key: "sl_leg_ext",
        label: `Leg extension reps${lastExt.loadL != null ? ` @ ${lastExt.loadL} lb` : ""}`,
        kind: "function",
        unit: "reps",
        left: lastExt.repsL,
        right: lastExt.repsR,
        date: lastExt.date,
      }),
    );
  }

  const gripL = latestTest(input.fitnessTests, "grip_kg", "L");
  const gripR = latestTest(input.fitnessTests, "grip_kg", "R");
  if (gripL && gripR) {
    rows.push(
      row({
        key: "grip",
        label: "Grip",
        kind: "function",
        unit: "kg",
        left: gripL.value,
        right: gripR.value,
        date: gripL.testDate > gripR.testDate ? gripL.testDate : gripR.testDate,
      }),
    );
  }

  for (const hop of HOP_TESTS) {
    const pair = hop.timed
      ? latestFastestPair(kneeTests, hop.type)
      : latestPair(kneeTests, hop.type);
    if (!pair) continue;
    rows.push(
      row({
        key: hop.type,
        label: hop.label,
        kind: "function",
        unit: hop.unit,
        left: pair.left,
        right: pair.right,
        date: pair.date,
        lowerIsBetter: hop.timed,
      }),
    );
  }

  return rows.filter((r): r is SymmetryRow => r != null);
}

export type CraneRelative = {
  date: IsoDate;
  weightKg: number;
  weightDate: IsoDate;
  leftNPerKg: number;
  rightNPerKg: number;
  /** Left as a % of the right's best crane reading to date. */
  leftVsRightBestPct: number | null;
  rightBestN: number | null;
};

/**
 * Latest crane reading per kg of body weight (newest weigh-in on or before
 * the test, else the newest one), and the left against the right's best.
 * Absolute numbers catch what LSI hides when the right leg detrains.
 */
export function craneRelative(
  kneeTests: KneeTest[],
  weights: { date: IsoDate; kg: number }[],
): CraneRelative | null {
  const quad = quadLsiByDate(kneeTests).filter(
    (p) => p.left != null && p.right != null,
  );
  const last = quad[quad.length - 1];
  if (!last || last.left == null || last.right == null) return null;
  const sorted = weights
    .filter((w) => w.kg > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const onOrBefore = sorted.filter((w) => w.date <= last.date);
  const weight = onOrBefore[onOrBefore.length - 1] ?? sorted[sorted.length - 1];
  if (!weight) return null;
  const rightBest = quad.reduce<number | null>(
    (best, p) =>
      p.right != null && (best == null || p.right > best) ? p.right : best,
    null,
  );
  return {
    date: last.date,
    weightKg: round1(weight.kg),
    weightDate: weight.date,
    leftNPerKg: round1(last.left / weight.kg),
    rightNPerKg: round1(last.right / weight.kg),
    leftVsRightBestPct: lsiPct(last.left, rightBest),
    rightBestN: rightBest,
  };
}
