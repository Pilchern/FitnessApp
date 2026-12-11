"use client";

import { useEffect, useState } from "react";
import { projectedFinish } from "@fitness-app/application";
import type { ProgramToday } from "../types";
import { CheckOffControl } from "./check-off-control";

/** "1) a 2) b" or "a; b" as separate lines. */
export function warmUpSteps(text: string): string[] {
  const numbered = text.split(/\s+(?=\d+\)\s)/).filter((s) => s.trim());
  if (numbered.length > 1) return numbered.map((s) => s.trim());
  return text
    .split(/;\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Lift-day warm-up with its check-off. The tick is today's PT HEP (morning)
 * row, so ticking either one shows both done (v2.26).
 */
export function WarmUpBlock({
  today,
  className = "rounded-2xl bg-pine/5 px-4 py-3 text-xs text-ink/75",
}: {
  today: Pick<
    ProgramToday,
    | "today"
    | "warmUp"
    | "gaitDrill"
    | "warmUpMinutes"
    | "gaitDrillMinutes"
    | "warmUpCheckoff"
  >;
  className?: string;
}) {
  if (!today.warmUp) return null;
  const steps = warmUpSteps(today.warmUp);
  const check = today.warmUpCheckoff;
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink">
          Warm-up
          {today.warmUpMinutes ? `, ${today.warmUpMinutes} min` : ""}
        </p>
        {check ? (
          <CheckOffControl
            sessionId={check.sessionId}
            date={today.today}
            checked={check.checked}
          />
        ) : null}
      </div>
      <ol className="mt-1 space-y-0.5">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {check ? (
        <p className="mt-1 text-ink/55">
          {check.checked
            ? "PT HEP (morning) is checked off for today too."
            : "Ticking this also ticks PT HEP (morning) for today."}
        </p>
      ) : null}
      {today.gaitDrill ? (
        <p className="mt-1">
          <span className="font-semibold text-ink">
            Gait drill
            {today.gaitDrillMinutes ? `, ${today.gaitDrillMinutes} min` : ""}
            :{" "}
          </span>
          {today.gaitDrill}
        </p>
      ) : null}
    </div>
  );
}

/**
 * "About 84 min · done about 19:24 if you start now"; warns past the target.
 * The clock time is worked out in the browser, after hydration.
 */
export function SessionTimeLine({
  minutes,
  overBudget,
  calibrated,
  targetMinutes,
}: {
  minutes: number;
  overBudget: boolean;
  calibrated?: boolean;
  targetMinutes?: number;
}) {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const d = new Date();
    setNow(
      `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`,
    );
  }, []);
  const finish = now ? projectedFinish(now, minutes) : null;
  return (
    <p
      className={`text-xs ${overBudget ? "font-medium text-ember" : "text-ink/60"}`}
    >
      About {minutes} min{calibrated ? " (from your logged set times)" : ""}
      {finish ? ` · done about ${finish} if you start now` : ""}
      {overBudget ? ` · over the ${targetMinutes ?? 85} min target` : ""}
    </p>
  );
}
