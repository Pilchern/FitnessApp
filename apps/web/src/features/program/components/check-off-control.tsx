"use client";

import { useActionState } from "react";
import { setSessionCheckoffAction } from "../actions";

/**
 * One tap to mark a session with no log of its own (PT HEP, fast drills,
 * core + push-ups + neck, evening mobs, walk-jog) done for the day; Undo
 * takes it back. Big targets for the wall-mounted iPad; margins, not flex
 * gap, so spacing holds on Safari 12.
 *
 * Walk-jog passes `run`: an optional run-minutes box, pre-filled from the
 * stage, logged with the check (weekly run minutes and the stage ladder).
 */
export function CheckOffControl({
  sessionId,
  date,
  checked,
  run,
}: {
  sessionId: string;
  date: string;
  checked: boolean;
  run?: { runMinutes: number | null; walkMinutes: number | null } | null;
}) {
  const [state, action, pending] = useActionState(setSessionCheckoffAction, {});
  return (
    <form action={action} className="inline-flex items-center">
      <input type="hidden" name="programSessionId" value={sessionId} />
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="done" value={checked ? "no" : "yes"} />
      {!checked && run ? (
        <>
          <label className="mr-2 inline-flex items-center text-xs text-ink/70">
            <input
              type="number"
              name="runMinutes"
              inputMode="decimal"
              min={0}
              max={600}
              step={0.5}
              defaultValue={run.runMinutes ?? ""}
              aria-label="Minutes run"
              className="mr-1 h-11 w-16 rounded-xl border border-ink/15 bg-white px-2 text-sm tabular-nums text-ink"
            />
            min run
          </label>
          <input
            type="hidden"
            name="walkMinutes"
            value={run.walkMinutes ?? ""}
          />
        </>
      ) : null}
      {checked ? (
        <>
          <span className="rounded-full bg-pine/10 px-3 py-1 text-xs font-semibold text-pine">
            ✓ Done
          </span>
          <button
            type="submit"
            disabled={pending}
            className="ml-2 h-11 rounded-full border border-ink/15 px-4 text-xs font-semibold text-ink/70 disabled:opacity-60"
          >
            {pending ? "..." : "Undo"}
          </button>
        </>
      ) : (
        <button
          type="submit"
          disabled={pending}
          className="h-11 min-w-[6.5rem] rounded-full bg-pine px-5 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Saving..." : "✓ Done"}
        </button>
      )}
      {state.error ? (
        <span role="alert" className="ml-2 text-xs text-ember">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
