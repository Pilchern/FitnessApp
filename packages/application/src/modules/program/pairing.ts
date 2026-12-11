import type { LoadKind, ProgramStation } from "@fitness-app/domain";
import { groupItems } from "./session-budget";

/** What the pairing check reads from one planned row. */
export type PairingItem = {
  name: string;
  supersetGroup: string | null;
  supersetOrder: number | null;
  /** Load kind as planned today (a substitute's own kind when it runs). */
  loadKind: LoadKind;
  station: ProgramStation | null;
};

/** Stations that tie up the bench. */
const BENCH_STATIONS = new Set<ProgramStation>(["bench", "leg_attachment"]);

/**
 * Program rules for supersets, as warnings:
 * - never two barbell lifts in one superset (one bar);
 * - never two bench lifts in one superset (one bench). The leg extension /
 *   leg curl attachment sits on the bench, so it counts as bench work, but
 *   two attachment lifts pair fine (same attachment, alternate).
 * Items run in order; only groups with two or more items are checked.
 */
export function pairingWarnings(items: PairingItem[]): string[] {
  const warnings: string[] = [];
  const groups = groupItems(
    items.map((i) => ({
      ...i,
      // groupItems reads only the superset fields of a BudgetItem.
      sets: 1,
      measure: "reps" as const,
      sideMode: "bilateral" as const,
      category: null,
      secondsTarget: null,
    })),
  );
  for (const group of groups) {
    if (group.length < 2) continue;
    const letter = group[0]?.supersetGroup ?? "";
    const barbells = group.filter((i) => i.loadKind === "barbell");
    if (barbells.length >= 2) {
      warnings.push(
        `Pair ${letter}: two barbell lifts (${barbells.map((i) => i.name).join(" + ")}). One bar: split them.`,
      );
    }
    const bench = group.filter(
      (i) => i.station != null && BENCH_STATIONS.has(i.station),
    );
    const allAttachment = bench.every((i) => i.station === "leg_attachment");
    if (bench.length >= 2 && !allAttachment) {
      warnings.push(
        `Pair ${letter}: both use the bench (${bench.map((i) => i.name).join(" + ")}). One bench: split them.`,
      );
    }
  }
  return warnings;
}
