/**
 * Morning soreness (0-10, muscles other than the knee) and what it means for
 * today's lift (program v2.22). Guidance only: loads are never changed
 * automatically, and the knee readiness call still decides the left leg.
 */
export type SorenessCall = "as_written" | "reduce" | "skip_group";

export const SORENESS_REDUCE_FROM = 4;
export const SORENESS_SKIP_ABOVE = 6;

export function sorenessCall(level: number | null): SorenessCall | null {
  if (level == null || !Number.isFinite(level)) return null;
  if (level > SORENESS_SKIP_ABOVE) return "skip_group";
  if (level >= SORENESS_REDUCE_FROM) return "reduce";
  return "as_written";
}

export function sorenessGuidance(level: number | null): string | null {
  switch (sorenessCall(level)) {
    case "as_written":
      return "Soreness 0-3: train as written.";
    case "reduce":
      return "Soreness 4-6: take about 10% off the load for the sore muscle group.";
    case "skip_group":
      return "Soreness 7+: skip work for the sore muscle group today.";
    default:
      return null;
  }
}
