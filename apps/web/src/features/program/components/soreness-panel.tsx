"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { requestFormSubmit } from "@/lib/client/request-form-submit";
import { logSorenessAction } from "../actions";

type SorenessPanelProps = {
  date: string;
  level: number | null;
  guidance: string | null;
};

/**
 * Morning soreness, one tap (0-10, muscles other than the knee). Saves on
 * the tap; the knee check above still decides the left leg.
 */
export function SorenessPanel({ date, level, guidance }: SorenessPanelProps) {
  const [state, action, pending] = useActionState(logSorenessAction, {});
  const [value, setValue] = useState<number | null>(level);
  const [editing, setEditing] = useState(level == null);
  const formRef = useRef<HTMLFormElement>(null);

  // Close once the save comes back (state is a new object per submit).
  useEffect(() => {
    if (state.saved) setEditing(false);
  }, [state]);

  if (!editing && level != null) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-sand/40 px-4 py-2">
        <p className="text-xs text-ink/75">
          <span className="font-semibold text-ink">Soreness {level}/10. </span>
          {guidance}
        </p>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="h-11 shrink-0 rounded-full border border-ink/15 bg-white/70 px-4 text-xs font-semibold text-ink"
        >
          Redo
        </button>
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      action={action}
      className="space-y-1.5 rounded-2xl border border-ink/10 bg-sand/40 p-3"
    >
      <input type="hidden" name="checkinDate" value={date} />
      <input type="hidden" name="sorenessLevel" value={value ?? ""} />
      <p className="text-xs text-ink/65">
        Muscle soreness, not the knee (0–10)
      </p>
      <div className="grid grid-cols-6 gap-1.5">
        {Array.from({ length: 11 }, (_, n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            aria-label={`Soreness ${n}`}
            onClick={() => {
              setValue(n);
              // Submit after the hidden input picks up the value.
              setTimeout(() => requestFormSubmit(formRef.current), 0);
            }}
            className={`h-11 rounded-xl border text-sm font-semibold transition ${
              value === n
                ? "border-pine bg-pine text-white"
                : "border-ink/15 bg-white text-ink/75 active:bg-pine/10"
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      {pending ? <p className="text-xs text-ink/60">Saving...</p> : null}
      {state.error ? (
        <p role="alert" className="text-sm text-ember">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
