"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import type { RecoveryCheckin } from "@fitness-app/domain";
import {
  COLD_PLUNGE_LIFT_DAY,
  isColdPlungeLiftDay,
} from "@fitness-app/application";
import { AuthSubmitButton } from "@/components/shared/auth-submit-button";
import { toRecoveryFormValues } from "../helpers";
import type { RecoveryActionState, RecoveryFormValues } from "../types";

type RecoveryQuickFormProps = {
  mode: "create" | "edit";
  checkin: RecoveryCheckin | null;
  action: (
    state: RecoveryActionState,
    formData: FormData,
  ) => Promise<RecoveryActionState>;
  formError?: string;
};

const initialState: RecoveryActionState = {};

function fieldClassName() {
  return "h-11 rounded-2xl border border-ink/10 bg-white px-4 text-sm text-ink outline-none transition focus:border-pine focus:ring-2 focus:ring-pine/20";
}

function textAreaClassName() {
  return "min-h-24 rounded-2xl border border-ink/10 bg-white px-4 py-3 text-sm text-ink outline-none transition focus:border-pine focus:ring-2 focus:ring-pine/20";
}

function checkboxClassName() {
  return "h-4 w-4 rounded border-ink/20 text-pine focus:ring-pine";
}

const scoreOptions = Array.from({ length: 10 }, (_, index) => `${index + 1}`);
const sleepQualityOptions = ["1", "2", "3", "4", "5"];

type ScoreButtonRowProps = {
  name: string;
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
};

function ScoreButtonRow({
  name,
  value,
  onChange,
  ariaLabel,
}: ScoreButtonRowProps) {
  // Two even rows of five on a phone instead of a 7 + 3 wrap.
  return (
    <div
      className="grid grid-cols-5 gap-1.5 sm:flex sm:flex-wrap"
      role="radiogroup"
      aria-label={ariaLabel}
    >
      <input type="hidden" name={name} value={value} />
      {scoreOptions.map((option) => {
        const isSelected = value === option;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onChange(isSelected ? "" : option)}
            className={`h-11 rounded-xl border text-sm font-semibold transition sm:h-10 sm:w-10 sm:min-w-[2.5rem] sm:rounded-full ${
              isSelected
                ? "border-pine bg-pine text-white ring-2 ring-pine/30"
                : "border-ink/15 bg-white text-ink hover:border-pine/60 hover:text-pine"
            }`}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}

export function RecoveryQuickForm({
  mode,
  checkin,
  action,
  formError,
}: RecoveryQuickFormProps) {
  const [state, formAction] = useActionState(action, initialState);
  const [values, setValues] = useState<RecoveryFormValues>(() =>
    toRecoveryFormValues(checkin),
  );
  const [showAdvanced, setShowAdvanced] = useState(mode === "edit");

  useEffect(() => {
    setValues(toRecoveryFormValues(checkin));
    setShowAdvanced(mode === "edit");
  }, [checkin, mode]);

  const syncedSleep = [
    checkin?.sleepDurationMinutes != null
      ? `${Math.round((checkin.sleepDurationMinutes / 60) * 10) / 10} h asleep`
      : null,
    checkin?.bedtimeLocal ? `bed ${checkin.bedtimeLocal.slice(0, 5)}` : null,
    checkin?.wakeTimeLocal ? `up ${checkin.wakeTimeLocal.slice(0, 5)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section className="rounded-[1.75rem] border border-ink/10 bg-white p-5 shadow-panel sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-lg text-ink">
            {mode === "edit" ? "Edit check-in" : "How do you feel today?"}
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink/65">
            {syncedSleep
              ? `Last night: ${syncedSleep}. Synced from Apple Health.`
              : "Sleep, resting HR and HRV sync from Apple Health overnight."}
          </p>
        </div>

        {mode === "edit" ? (
          <Link
            href="/recovery"
            className="inline-flex h-11 items-center justify-center rounded-full border border-ink/15 px-5 text-sm font-semibold text-ink transition hover:border-pine hover:text-pine"
          >
            Cancel edit
          </Link>
        ) : null}
      </div>

      {formError || state.error ? (
        <div className="mt-5 rounded-2xl border border-ember/20 bg-ember/10 px-4 py-3 text-sm text-ember">
          {formError ?? state.error}
        </div>
      ) : null}

      <form action={formAction} className="mt-5 space-y-5">
        {values.id ? <input type="hidden" name="id" value={values.id} /> : null}

        <div className="grid gap-4">
          <div className="grid gap-2">
            <span className="text-sm font-medium text-ink">
              How ready do you feel? (1-10)
            </span>
            <ScoreButtonRow
              name="readinessLevel"
              value={values.readinessLevel}
              ariaLabel="Readiness 1 to 10"
              onChange={(next) =>
                setValues((current) => ({ ...current, readinessLevel: next }))
              }
            />
            {state.fieldErrors?.readinessLevel ? (
              <p className="text-xs text-ember">
                {state.fieldErrors.readinessLevel}
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <span className="text-sm font-medium text-ink">
              Soreness (1-10)
            </span>
            <ScoreButtonRow
              name="sorenessLevel"
              value={values.sorenessLevel}
              ariaLabel="Soreness 1 to 10"
              onChange={(next) =>
                setValues((current) => ({ ...current, sorenessLevel: next }))
              }
            />
            {state.fieldErrors?.sorenessLevel ? (
              <p className="text-xs text-ember">
                {state.fieldErrors.sorenessLevel}
              </p>
            ) : null}
          </div>
        </div>

        <label className="flex h-11 cursor-pointer items-center gap-3 text-sm font-medium text-ink">
          <input
            type="checkbox"
            className={checkboxClassName()}
            name="coldPlungeCompleted"
            checked={values.coldPlungeCompleted}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                coldPlungeCompleted: event.target.checked,
              }))
            }
          />
          Cold plunge completed
        </label>
        {values.coldPlungeCompleted &&
        values.checkinDate &&
        isColdPlungeLiftDay(values.checkinDate) ? (
          <p role="status" className="-mt-2 text-xs text-ember">
            {COLD_PLUNGE_LIFT_DAY}
          </p>
        ) : null}

        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((value) => !value)}
            className="text-sm font-semibold text-pine underline-offset-4 hover:underline"
          >
            {showAdvanced
              ? "Fewer fields"
              : "More: sleep, energy, stress, drinks, notes"}
          </button>
        </div>

        {/* Collapsed, not unmounted: these fields must still submit, or
            saving over a synced row would blank its resting HR and HRV. */}
        <div
          className={
            showAdvanced
              ? "grid gap-4 rounded-[1.5rem] border border-ink/10 bg-sand/50 p-4 "
              : "hidden"
          }
        >
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <label className="grid gap-2 text-sm font-medium text-ink">
              Date
              <input
                className={fieldClassName()}
                name="checkinDate"
                type="date"
                value={values.checkinDate}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    checkinDate: event.target.value,
                  }))
                }
              />
              {state.fieldErrors?.checkinDate ? (
                <p className="text-xs text-ember">
                  {state.fieldErrors.checkinDate}
                </p>
              ) : null}
            </label>

            <label className="grid gap-2 text-sm font-medium text-ink">
              Sleep hours
              <input
                className={fieldClassName()}
                name="sleepHours"
                inputMode="decimal"
                placeholder="7.5"
                value={values.sleepHours}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    sleepHours: event.target.value,
                  }))
                }
              />
              {state.fieldErrors?.sleepHours ? (
                <p className="text-xs text-ember">
                  {state.fieldErrors.sleepHours}
                </p>
              ) : null}
            </label>

            <label className="grid gap-2 text-sm font-medium text-ink">
              Bedtime
              <input
                className={fieldClassName()}
                name="bedtimeLocal"
                type="time"
                value={values.bedtimeLocal}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    bedtimeLocal: event.target.value,
                  }))
                }
              />
              {state.fieldErrors?.bedtimeLocal ? (
                <p className="text-xs text-ember">
                  {state.fieldErrors.bedtimeLocal}
                </p>
              ) : null}
            </label>

            <label className="grid gap-2 text-sm font-medium text-ink">
              Wake time
              <input
                className={fieldClassName()}
                name="wakeTimeLocal"
                type="time"
                value={values.wakeTimeLocal}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    wakeTimeLocal: event.target.value,
                  }))
                }
              />
              {state.fieldErrors?.wakeTimeLocal ? (
                <p className="text-xs text-ember">
                  {state.fieldErrors.wakeTimeLocal}
                </p>
              ) : null}
            </label>

            <label className="grid gap-2 text-sm font-medium text-ink">
              Alcohol count
              <input
                className={fieldClassName()}
                name="alcoholCount"
                inputMode="numeric"
                value={values.alcoholCount}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    alcoholCount: event.target.value,
                  }))
                }
              />
              {state.fieldErrors?.alcoholCount ? (
                <p className="text-xs text-ember">
                  {state.fieldErrors.alcoholCount}
                </p>
              ) : null}
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium text-ink">
              Sleep quality
              <select
                className={fieldClassName()}
                name="sleepQuality"
                value={values.sleepQuality}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    sleepQuality: event.target.value,
                  }))
                }
              >
                <option value="">Select</option>
                {sleepQualityOptions.map((value) => (
                  <option key={value} value={value}>
                    {value}/5
                  </option>
                ))}
              </select>
              {state.fieldErrors?.sleepQuality ? (
                <p className="text-xs text-ember">
                  {state.fieldErrors.sleepQuality}
                </p>
              ) : null}
            </label>
          </div>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <span className="text-sm font-medium text-ink">
                Energy (1-10)
              </span>
              <ScoreButtonRow
                name="energyLevel"
                value={values.energyLevel}
                ariaLabel="Energy 1 to 10"
                onChange={(next) =>
                  setValues((current) => ({ ...current, energyLevel: next }))
                }
              />
              {state.fieldErrors?.energyLevel ? (
                <p className="text-xs text-ember">
                  {state.fieldErrors.energyLevel}
                </p>
              ) : null}
            </div>

            <div className="grid gap-2">
              <span className="text-sm font-medium text-ink">
                Stress (1-10)
              </span>
              <ScoreButtonRow
                name="stressLevel"
                value={values.stressLevel}
                ariaLabel="Stress 1 to 10"
                onChange={(next) =>
                  setValues((current) => ({ ...current, stressLevel: next }))
                }
              />
              {state.fieldErrors?.stressLevel ? (
                <p className="text-xs text-ember">
                  {state.fieldErrors.stressLevel}
                </p>
              ) : null}
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium text-ink">
              Resting HR
              <input
                className={fieldClassName()}
                name="restingHeartRate"
                inputMode="numeric"
                value={values.restingHeartRate}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    restingHeartRate: event.target.value,
                  }))
                }
              />
              {state.fieldErrors?.restingHeartRate ? (
                <p className="text-xs text-ember">
                  {state.fieldErrors.restingHeartRate}
                </p>
              ) : null}
            </label>

            <label className="grid gap-2 text-sm font-medium text-ink">
              HRV
              <input
                className={fieldClassName()}
                name="hrv"
                inputMode="decimal"
                value={values.hrv}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    hrv: event.target.value,
                  }))
                }
              />
              {state.fieldErrors?.hrv ? (
                <p className="text-xs text-ember">{state.fieldErrors.hrv}</p>
              ) : null}
            </label>

            <label className="grid gap-2 text-sm font-medium text-ink md:col-span-2">
              Notes
              <textarea
                className={textAreaClassName()}
                name="notes"
                placeholder="Anything that explains the day?"
                value={values.notes}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    notes: event.target.value,
                  }))
                }
              />
            </label>
          </div>
        </div>

        <div className="flex justify-end">
          <AuthSubmitButton
            idleLabel={
              mode === "edit" ? "Save recovery check-in" : "Save check-in"
            }
            pendingLabel={
              mode === "edit" ? "Saving recovery..." : "Saving check-in..."
            }
          />
        </div>
      </form>
    </section>
  );
}
