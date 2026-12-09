/**
 * Score movement-screen clips from pose JSON (see extract_landmarks.py).
 *
 * Usage (Node 22.18+ runs TypeScript directly):
 *   node tools/movement-screen/score.mts squat side:squat_side.json front:squat_front.json
 *   node tools/movement-screen/score.mts hinge side:hinge.json --pain
 *
 * Limits are MOVEMENT_SCREEN_THRESHOLDS in movement-screen.ts (approved 2026-12-09).
 * Prints a report; writes nothing and touches no database.
 */
import { readFileSync } from "node:fs";
import {
  analyzeMovementClip,
  movementScore,
  type MovementPatternKey,
  type MovementView,
} from "../../packages/application/src/modules/program/movement-screen.ts";

const args = process.argv.slice(2);
const pattern = args[0] as MovementPatternKey;
const pain = args.includes("--pain");
const clips = args.slice(1).filter((a) => !a.startsWith("--"));
if (
  !["hinge", "push", "pull", "squat"].includes(pattern) ||
  clips.length === 0
) {
  console.error(
    "usage: score.mts <hinge|push|pull|squat> side:FILE.json [front:FILE.json] [--pain]",
  );
  process.exit(1);
}

const analyses = clips.map((spec) => {
  const [view, file] = spec.split(/:(.*)/s) as [MovementView, string];
  if (view !== "side" && view !== "front") {
    console.error(`Bad clip "${spec}": use side:FILE or front:FILE`);
    process.exit(1);
  }
  const raw = JSON.parse(readFileSync(file, "utf8"));
  return analyzeMovementClip({ ...raw, pattern, view });
});

for (const a of analyses) {
  const side = a.sideFilmed ? `, ${a.sideFilmed} side to camera` : "";
  console.log(`\n${a.pattern} (${a.view} view${side}): ${a.reps} reps`);
  if (a.unscorable) {
    console.log(`  Not scored: ${a.unscorable}`);
    continue;
  }
  for (const c of a.checks) {
    const op = c.kind === "max" ? "<=" : ">=";
    const reps = c.perRep.join(", ");
    console.log(
      `  ${c.pass ? "ok  " : "FAIL"} ${c.label}: ${c.value} ${c.unit} (limit ${op} ${c.limit}; reps ${reps})`,
    );
  }
}
const score = movementScore(analyses, pain);
console.log(
  `\nScore: ${score ?? "not scored"}${pain ? " (pain reported)" : ""}`,
);
