import type {
  IsoDate,
  KneeCheck,
  KneeReadinessStatus,
  KneeSwelling,
} from "@fitness-app/domain";
import { addDays } from "./program-calendar";
import {
  DEFAULT_PROGRAM_SETTINGS,
  type ProgramSettings,
} from "./program-settings";

export const KNEE_SWELLING_OPTIONS: { value: KneeSwelling; label: string }[] = [
  { value: "none", label: "0" },
  { value: "trace", label: "Trace" },
  { value: "1+", label: "1+" },
  { value: "2+", label: "2+" },
];

/**
 * Session call from the morning knee check; null until all three answers exist.
 *
 * With the seeded thresholds (normal pain 2 or less, knee-off pain above 3):
 * - knee_off: swelling 1+ or more, OR graft pain above 3, OR extension not full.
 * - normal: swelling 0 or trace, AND pain 2 or less, AND extension full.
 * - hold (repeat loads): everything in between, i.e. pain exactly 3 with
 *   swelling 0 or trace and full extension. The plan names "trace swelling
 *   with pain 3"; pain 3 with no swelling is treated the same, since it is
 *   neither normal (pain 2 or less) nor a day off (pain above 3).
 */
export function kneeReadinessStatus(
  check: KneeCheck | null | undefined,
  settings: Pick<
    ProgramSettings,
    "readinessNormalMaxPain" | "readinessKneeOffAbovePain"
  > = DEFAULT_PROGRAM_SETTINGS,
): KneeReadinessStatus | null {
  if (
    !check ||
    check.swelling == null ||
    check.graftPain == null ||
    check.extensionFull == null
  ) {
    return null;
  }
  const swellingHigh = check.swelling === "1+" || check.swelling === "2+";
  if (
    swellingHigh ||
    check.graftPain > settings.readinessKneeOffAbovePain ||
    !check.extensionFull
  ) {
    return "knee_off";
  }
  if (check.graftPain <= settings.readinessNormalMaxPain) return "normal";
  return "hold";
}

/**
 * Knee-off days in a row, counting back from today (or from yesterday when
 * today has no check yet). A day without a check ends the run.
 */
export function kneeOffStreak(
  statuses: { date: IsoDate; status: KneeReadinessStatus | null }[],
  today: IsoDate,
): number {
  const byDate = new Map(statuses.map((s) => [s.date, s.status]));
  let day = byDate.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (byDate.get(day) === "knee_off") {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

/**
 * Back-off flags from the v2.25 rehab rules, read from the same morning
 * check as the day's status. They never change the status itself:
 * - swelling: a 1+ or 2+ morning in the last `swellingFlagDays` days. Cut
 *   the week's volume (~30%) and keep `swellingPlyoVolumePct` of plyo sets.
 *   Lifting is not blocked; that morning is a knee day off anyway.
 * - tendon: patellar tendon pain (the "pain below the kneecap" tap; with a
 *   BTB graft that is the tendon) above `tendonPainFlagAbove`. Jump and
 *   landing work is off; heavy slow strength stays. It clears after
 *   `tendonPainClearDays` mornings in a row at or under the clear level; a
 *   day without a check restarts that count.
 * - painRising (v2.26, replaces v2.25's "rising 3 days" tendon path): pain
 *   above or below the kneecap rising `painRisingDays` mornings in a row,
 *   ending above `tendonPainClearAtOrUnder`. Leg loads hold and plyo sets
 *   drop to `painRisingPlyoVolumePct`; slow heavy strength stays. It clears
 *   the same way as the tendon flag, with both sites at or under the clear
 *   level (no above-kneecap answer counts as clear).
 */
export type KneeFlags = {
  swelling: { on: IsoDate; until: IsoDate } | null;
  tendon: { since: IsoDate; reason: "above" } | null;
  painRising?: { since: IsoDate; sites: ("above" | "below")[] } | null;
};

export const NO_KNEE_FLAGS: KneeFlags = {
  swelling: null,
  tendon: null,
  painRising: null,
};

type FlagSettings = Pick<
  ProgramSettings,
  | "tendonPainFlagAbove"
  | "tendonPainClearAtOrUnder"
  | "tendonPainClearDays"
  | "swellingFlagDays"
> &
  Partial<Pick<ProgramSettings, "painRisingDays">>;

export function kneeFlags(
  checks: (Pick<KneeCheck, "swelling" | "graftPain"> &
    Partial<Pick<KneeCheck, "painAbove">> & { date: IsoDate })[],
  date: IsoDate,
  settings: FlagSettings = DEFAULT_PROGRAM_SETTINGS,
): KneeFlags {
  const past = checks
    .filter((c) => c.date <= date)
    .sort((a, b) => a.date.localeCompare(b.date));

  const swollen = [...past]
    .reverse()
    .find((c) => c.swelling === "1+" || c.swelling === "2+");
  const until = swollen
    ? addDays(swollen.date, Math.max(1, settings.swellingFlagDays) - 1)
    : null;
  const swelling =
    swollen && until && date <= until ? { on: swollen.date, until } : null;

  const pain = new Map(
    past
      .filter((c) => c.graftPain != null)
      .map((c) => [c.date, c.graftPain as number]),
  );
  const above = new Map(
    past
      .filter((c) => c.painAbove != null)
      .map((c) => [c.date, c.painAbove as number]),
  );
  const clearAt = settings.tendonPainClearAtOrUnder;
  const risingDays = Math.max(
    2,
    settings.painRisingDays ?? DEFAULT_PROGRAM_SETTINGS.painRisingDays,
  );
  const rising = (series: Map<IsoDate, number>, day: IsoDate) => {
    const values: number[] = [];
    for (let i = risingDays - 1; i >= 0; i -= 1) {
      const v = series.get(addDays(day, -i));
      if (v == null) return false;
      values.push(v);
    }
    return (
      values.every((v, i) => i === 0 || values[i - 1]! < v) &&
      values[values.length - 1]! > clearAt
    );
  };

  let tendon: KneeFlags["tendon"] = null;
  let painRising: KneeFlags["painRising"] = null;
  let clearRun = 0;
  let risingClearRun = 0;
  const first = past[0]?.date;
  for (let day = first ?? date; first && day <= date; day = addDays(day, 1)) {
    const v = pain.get(day);
    const checked = pain.has(day) || above.has(day);
    if (painRising == null) {
      const sites: ("above" | "below")[] = [];
      if (rising(above, day)) sites.push("above");
      if (rising(pain, day)) sites.push("below");
      if (sites.length > 0) {
        painRising = { since: day, sites };
        risingClearRun = 0;
      }
    } else if (checked) {
      const a = above.get(day);
      const clear = v != null && v <= clearAt && (a == null || a <= clearAt);
      risingClearRun = clear ? risingClearRun + 1 : 0;
      if (risingClearRun >= settings.tendonPainClearDays) {
        painRising = null;
        risingClearRun = 0;
      }
    } else {
      risingClearRun = 0;
    }

    if (tendon == null) {
      if (v == null) continue;
      if (v > settings.tendonPainFlagAbove) {
        tendon = { since: day, reason: "above" };
      }
      clearRun = 0;
      continue;
    }
    clearRun = v != null && v <= clearAt ? clearRun + 1 : 0;
    if (clearRun >= settings.tendonPainClearDays) {
      tendon = null;
      clearRun = 0;
    }
  }
  return { swelling, tendon, painRising };
}

/** One line per active flag, for the knee check card and the today card. */
export function kneeFlagLines(
  flags: KneeFlags,
  settings: Pick<
    ProgramSettings,
    | "swellingVolumeCutPct"
    | "swellingPlyoVolumePct"
    | "tendonPainClearAtOrUnder"
    | "tendonPainClearDays"
  > &
    Partial<
      Pick<ProgramSettings, "painRisingDays" | "painRisingPlyoVolumePct">
    > = DEFAULT_PROGRAM_SETTINGS,
): string[] {
  const lines: string[] = [];
  if (flags.swelling) {
    lines.push(
      `Swelling flag (to ${flags.swelling.until}): cut this week's volume ~${settings.swellingVolumeCutPct}%. Plyo sets at ${settings.swellingPlyoVolumePct}%, walk-jog one stage back. Lifting still runs.`,
    );
  }
  if (flags.tendon) {
    lines.push(
      `Tendon flag: jumps, pogos and landings off; heavy slow strength stays. Clears after ${settings.tendonPainClearDays} mornings in a row at ${settings.tendonPainClearAtOrUnder} or under.`,
    );
  }
  if (flags.painRising) {
    const where = flags.painRising.sites
      .map((s) => (s === "above" ? "above" : "below"))
      .join(" and ");
    const days =
      settings.painRisingDays ?? DEFAULT_PROGRAM_SETTINGS.painRisingDays;
    const pct =
      settings.painRisingPlyoVolumePct ??
      DEFAULT_PROGRAM_SETTINGS.painRisingPlyoVolumePct;
    lines.push(
      `Knee pain rising ${days} mornings (${where} the kneecap): leg loads hold, jump sets at ${pct}%; slow heavy strength stays. Clears after ${settings.tendonPainClearDays} mornings in a row at ${settings.tendonPainClearAtOrUnder} or under.`,
    );
  }
  return lines;
}

export const KNEE_STATUS_COPY: Record<
  KneeReadinessStatus,
  { label: string; detail: string }
> = {
  normal: {
    label: "Normal",
    detail: "Full session. Load increases allowed.",
  },
  hold: {
    label: "Repeat loads",
    detail:
      "Same loads as last time. Landing prep and gated work are off today.",
  },
  knee_off: {
    label: "Knee day off",
    detail:
      "Leg block becomes 15 min of ROM and an easy walk. Upper body still runs. Interval rides become Zone 2.",
  },
};

/**
 * The "Rehab rules" section of the program notes (v2.25): its heading line
 * and the "- " bullets under it, up to the next blank line. Null when the
 * notes have no such section.
 */
export function rehabRulesFromNotes(
  notes: string | null | undefined,
): { heading: string; rules: string[] } | null {
  const lines = (notes ?? "").split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*rehab rules\b/i.test(l));
  if (start < 0) return null;
  const rules: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const text = line.trim();
    if (text === "") {
      if (rules.length > 0) break;
      continue;
    }
    if (text.startsWith("- ")) rules.push(text.slice(2).trim());
    else if (rules.length > 0) rules[rules.length - 1] += ` ${text}`;
    else break;
  }
  return {
    heading: lines[start]!.trim().replace(/:$/, ""),
    rules,
  };
}
