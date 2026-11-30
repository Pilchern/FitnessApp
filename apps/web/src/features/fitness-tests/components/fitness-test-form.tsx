"use client";

import { useActionState } from "react";
import { FITNESS_TEST_FIELDS } from "@fitness-app/application";
import { saveFitnessTestsAction } from "../actions";

const GROUPS: { title: string; prefixes: string[] }[] = [
  { title: "Grip and hang", prefixes: ["grip_kg", "dead_hang_s"] },
  {
    title: "Push-ups and planks",
    prefixes: ["pushups_max", "front_plank_s", "side_plank_s"],
  },
  {
    title: "Bike test and nasal",
    prefixes: ["bike_10min", "nasal_steady_state_min"],
  },
  { title: "Movement screen", prefixes: ["movement_"] },
];

const input =
  "h-11 w-full rounded-xl border border-ink/15 bg-white px-3 text-base text-ink";

/** One entry: fill any fields; each filled test replaces that test on the date. */
export function FitnessTestForm({ today }: { today: string }) {
  const [state, action, pending] = useActionState(saveFitnessTestsAction, {});
  return (
    <form action={action} className="space-y-4">
      <label className="block text-xs text-ink/65">
        Date
        <input
          type="date"
          name="testDate"
          defaultValue={today}
          required
          className={`mt-1 ${input}`}
        />
      </label>
      {GROUPS.map((g) => (
        <fieldset key={g.title}>
          <legend className="text-sm font-semibold text-ink">{g.title}</legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {FITNESS_TEST_FIELDS.filter((f) =>
              g.prefixes.some((p) => f.testType.startsWith(p)),
            ).map((f) => (
              <label key={f.name} className="block text-xs text-ink/65">
                {f.label}
                <input
                  name={f.name}
                  inputMode="decimal"
                  type="number"
                  step={f.integer ? 1 : "any"}
                  min={f.min}
                  max={f.max}
                  className={`mt-1 ${input}`}
                />
              </label>
            ))}
          </div>
          {g.title === "Movement screen" ? (
            <label className="mt-2 block text-xs text-ink/65">
              Video link (optional)
              <input
                name="movementVideo"
                type="url"
                className={`mt-1 ${input}`}
              />
            </label>
          ) : null}
        </fieldset>
      ))}
      <button
        type="submit"
        disabled={pending}
        className="h-11 w-full rounded-full bg-pine text-sm font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Saving..." : "Save tests"}
      </button>
      {state.saved ? (
        <p className="text-sm text-pine">
          Saved {state.saved.rows} value{state.saved.rows === 1 ? "" : "s"} for{" "}
          {state.saved.date}.
        </p>
      ) : null}
      {state.error ? (
        <p role="alert" className="text-sm text-ember">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
