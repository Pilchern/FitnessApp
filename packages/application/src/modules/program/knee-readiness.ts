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
 *   BTB graft that is the tendon) above `tendonPainFlagAbove`, or three
 *   rising mornings in a row ending above `tendonPainClearAtOrUnder`. Jump
 *   and landing work is off; heavy slow strength stays. It clears after
 *   `tendonPainClearDays` mornings in a row at or under the clear level; a
 *   day without a check restarts that count.
 */
export type KneeFlags = {
  swelling: { on: IsoDate; until: IsoDate } | null;
  tendon: { since: IsoDate; reason: "above" | "rising" } | null;
};

export const NO_KNEE_FLAGS: KneeFlags = { swelling: null, tendon: null };

type FlagSettings = Pick<
  ProgramSettings,
  | "tendonPainFlagAbove"
  | "tendonPainClearAtOrUnder"
  | "tendonPainClearDays"
  | "swellingFlagDays"
>;

export function kneeFlags(
  checks: (Pick<KneeCheck, "swelling" | "graftPain"> & { date: IsoDate })[],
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
  let tendon: KneeFlags["tendon"] = null;
  let clearRun = 0;
  const first = past[0]?.date;
  for (let day = first ?? date; first && day <= date; day = addDays(day, 1)) {
    const v = pain.get(day);
    if (tendon == null) {
      if (v == null) continue;
      const a = pain.get(addDays(day, -2));
      const b = pain.get(addDays(day, -1));
      if (v > settings.tendonPainFlagAbove) {
        tendon = { since: day, reason: "above" };
      } else if (
        a != null &&
        b != null &&
        a < b &&
        b < v &&
        v > settings.tendonPainClearAtOrUnder
      ) {
        tendon = { since: day, reason: "rising" };
      }
      clearRun = 0;
      continue;
    }
    if (v != null && v > settings.tendonPainFlagAbove) {
      tendon = { since: tendon.since, reason: "above" };
    }
    clearRun =
      v != null && v <= settings.tendonPainClearAtOrUnder ? clearRun + 1 : 0;
    if (clearRun >= settings.tendonPainClearDays) {
      tendon = null;
      clearRun = 0;
    }
  }
  return { swelling, tendon };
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
      `Tendon flag${flags.tendon.reason === "rising" ? " (pain rising 3 days)" : ""}: jumps, pogos and landings off; heavy slow strength stays. Clears after ${settings.tendonPainClearDays} mornings in a row at ${settings.tendonPainClearAtOrUnder} or under.`,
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
