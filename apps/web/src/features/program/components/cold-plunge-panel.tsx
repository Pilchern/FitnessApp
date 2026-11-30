"use client";

import { useActionState } from "react";
import { logColdPlungeAction } from "../actions";

/**
 * Morning cold plunge, one tap. Saved on the day's recovery row (the same
 * field as the Recovery check-in). Margins, not flex gap, for Safari 12.
 */
export function ColdPlungePanel({
  date,
  done,
}: {
  date: string;
  done: boolean;
}) {
  const [state, action, pending] = useActionState(logColdPlungeAction, {});
  return (
    <form
      action={action}
      className="flex items-center justify-between rounded-2xl border border-ink/10 bg-sand/40 px-4 py-2"
    >
      <input type="hidden" name="checkinDate" value={date} />
      <input type="hidden" name="done" value={done ? "no" : "yes"} />
      <p className="mr-3 text-xs text-ink/75">
        <span className="font-semibold text-ink">
          {done ? "✓ Cold plunge done. " : "Cold plunge: "}
        </span>
        {done
          ? "Then 10-20 min of sunlight."
          : "Mornings without PT. 55°F, 5 min, then sunlight. Never within 4 h after a lift."}
        {state.error ? (
          <span role="alert" className="block text-ember">
            {state.error}
          </span>
        ) : null}
      </p>
      <button
        type="submit"
        disabled={pending}
        className={`h-11 shrink-0 rounded-full px-4 text-xs font-semibold disabled:opacity-60 ${
          done
            ? "border border-ink/15 bg-white/70 text-ink/70"
            : "bg-pine text-white"
        }`}
      >
        {pending ? "..." : done ? "Undo" : "✓ Done"}
      </button>
    </form>
  );
}
