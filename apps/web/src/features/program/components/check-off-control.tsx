"use client";

import { useActionState } from "react";
import { setSessionCheckoffAction } from "../actions";

/**
 * One tap to mark a session with no log of its own (PT HEP, fast drills,
 * core + push-ups + neck, evening mobs, walk-jog) done for the day; Undo
 * takes it back. Big targets for the wall-mounted iPad; margins, not flex
 * gap, so spacing holds on Safari 12.
 */
export function CheckOffControl({
  sessionId,
  date,
  checked,
}: {
  sessionId: string;
  date: string;
  checked: boolean;
}) {
  const [state, action, pending] = useActionState(setSessionCheckoffAction, {});
  return (
    <form action={action} className="inline-flex items-center">
      <input type="hidden" name="programSessionId" value={sessionId} />
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="done" value={checked ? "no" : "yes"} />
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
