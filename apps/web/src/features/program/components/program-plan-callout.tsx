"use client";

import Link from "next/link";
import type { LoggerPlan } from "@fitness-app/application";
import type { StrengthProgramPlan } from "../types";
import { KneeCheckPanel } from "./knee-check-panel";
import { formatShortDate } from "../helpers";
import { ProgramHeaderLine } from "./program-today-card";
import { RedFlagControl, SkipControl } from "./session-outcome-controls";
import { SessionTimeLine, WarmUpBlock } from "./warm-up-block";

type ProgramPlanCalloutProps = {
  programPlan: StrengthProgramPlan;
  onStart: (plan: LoggerPlan) => void;
};

/**
 * Today's program lift on /strength. The knee check comes first; Start loads
 * the leg block (with suggested loads) and the upper template into the logger.
 */
export function ProgramPlanCallout({
  programPlan,
  onStart,
}: ProgramPlanCalloutProps) {
  const { today, plan, makeUp, block } = programPlan;

  // An arms block: no knee check, no warm-up, just the sets.
  if (block && plan) {
    return (
      <section className="space-y-3 rounded-[1.75rem] border border-pine/30 bg-pine/5 p-4 shadow-panel sm:p-6">
        <div>
          <ProgramHeaderLine today={today} compact />
          <h2 className="mt-1 font-display text-2xl text-ink">{block.name}</h2>
          <p className="text-sm text-ink/65">
            {block.date === today.today
              ? "Today."
              : `From ${formatShortDate(block.date)}. Logging it marks that day done.`}{" "}
            <Link href="/strength" className="font-semibold text-pine">
              Cancel
            </Link>
          </p>
        </div>
        <p className="text-sm text-ink/70">
          {plan.exercises.map((ex) => ex.exerciseName).join(" · ")}
        </p>
        <button
          type="button"
          onClick={() => onStart(plan)}
          className="inline-flex h-12 w-full items-center justify-center rounded-full bg-pine px-5 text-sm font-semibold text-white transition hover:bg-pine/90 sm:w-auto"
        >
          Start workout
        </button>
      </section>
    );
  }

  // A make-up loads a missed lift from earlier this week; otherwise today's.
  const lift = makeUp
    ? today.week
        .find((d) => d.date === makeUp.date)
        ?.sessions.find((s) => s.id === programPlan.sessionId)
    : today.sessions.find((s) => s.type === "lift" && s.visible);

  // Logged: say so and get out of the way. The logger below still works for
  // an extra session.
  if (lift?.completion === "done") {
    return (
      <section className="flex items-center justify-between gap-3 rounded-[1.75rem] border border-pine/30 bg-pine/5 p-4 shadow-panel sm:p-6">
        <div className="min-w-0">
          <ProgramHeaderLine today={today} compact />
          <h2 className="mt-1 font-display text-xl text-ink">
            {lift.name}: done
          </h2>
        </div>
        {today.loggedLiftId ? (
          <Link
            href={`/strength/${today.loggedLiftId}`}
            className="shrink-0 text-sm font-semibold text-pine"
          >
            View →
          </Link>
        ) : null}
      </section>
    );
  }

  return (
    <section className="space-y-3 rounded-[1.75rem] border border-pine/30 bg-pine/5 p-4 shadow-panel sm:p-6">
      <div>
        <ProgramHeaderLine today={today} compact />
        <h2 className="mt-1 font-display text-2xl text-ink">
          {makeUp ? `Make up: ${makeUp.name}` : (lift?.name ?? "Today's lift")}
        </h2>
        {makeUp ? (
          <p className="text-sm text-ink/65">
            Missed {formatShortDate(makeUp.date)}. Logging it links it to that
            day.{" "}
            <Link href="/strength" className="font-semibold text-pine">
              Cancel
            </Link>
          </p>
        ) : null}
        {makeUp?.warning ? (
          <p className="mt-1 rounded-2xl border border-ember/30 bg-ember/10 px-3 py-2 text-sm text-ember">
            {makeUp.warning}
          </p>
        ) : null}
        {lift?.upperTemplateName ? (
          <p className="text-sm text-ink/65">then {lift.upperTemplateName}</p>
        ) : null}
      </div>

      {today.showGoBackWeek ? (
        <p
          role="alert"
          className="rounded-2xl border border-ember/40 bg-ember/15 px-4 py-3 text-sm font-semibold text-ember"
        >
          {today.kneeOffStreak} knee-off days in a row: go back one week on leg
          loads; tell PT.
        </p>
      ) : null}

      <KneeCheckPanel
        date={today.today}
        check={today.kneeCheck}
        status={today.kneeStatus}
        required
      />

      {lift?.estimatedMinutes != null ? (
        <SessionTimeLine
          minutes={lift.estimatedMinutes}
          overBudget={lift.overBudget}
          calibrated={lift.estimateCalibrated}
          targetMinutes={today.liftTargetMinutes}
        />
      ) : null}
      {lift?.pairingWarnings?.map((w) => (
        <p key={w} className="text-xs font-medium text-ember">
          {w}
        </p>
      ))}

      <WarmUpBlock today={today} className="text-xs text-ink/70" />

      {lift && !makeUp ? (
        <div className="flex flex-wrap items-center gap-2">
          <SkipControl session={lift} date={today.today} />
          {!lift.outcome ? (
            <RedFlagControl
              sessionId={programPlan.sessionId}
              date={today.today}
              contact={today.redFlag}
            />
          ) : null}
        </div>
      ) : null}

      {plan ? (
        <>
          <p className="text-sm text-ink/70">
            {plan.exercises.map((ex) => ex.exerciseName).join(" · ")}
          </p>
          <button
            type="button"
            onClick={() => onStart(plan)}
            className="inline-flex h-12 w-full items-center justify-center rounded-full bg-pine px-5 text-sm font-semibold text-white transition hover:bg-pine/90 sm:w-auto"
          >
            Start workout
          </button>
        </>
      ) : (
        <p className="text-sm text-ink/60">
          Answer the knee check to load{" "}
          {makeUp ? "the make-up" : "today's session"}.
        </p>
      )}
    </section>
  );
}
