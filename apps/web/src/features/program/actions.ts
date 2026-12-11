"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  COLD_PLUNGE_LIFT_DAY,
  isColdPlungeLiftDay,
} from "@fitness-app/application";
import { requireCurrentUser } from "@/lib/server/auth";
import { parseActionError } from "@/lib/server/parse-action-error";
import { createCoreServices } from "@/lib/server/services";
import { getProgramToday } from "./server";
import type { ProgramActionState } from "./types";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const optionalPain = z
  .union([z.literal(""), z.null(), z.coerce.number().int().min(0).max(10)])
  .transform((v) => (v === "" || v == null ? null : v));

const kneeCheckSchema = z.object({
  checkinDate: isoDate,
  swelling: z.enum(["none", "trace", "1+", "2+"]),
  graftPain: z.coerce.number().int().min(0).max(10),
  extensionFull: z.enum(["yes", "no"]).transform((v) => v === "yes"),
  // v2.26 pain sites: blank = not answered.
  painAbove: optionalPain,
  painAt: optionalPain,
  painWorse: z
    .enum(["yes", "no", ""])
    .nullable()
    .transform((v) => (v === "yes" ? true : v === "no" ? false : null)),
});

function revalidateProgramViews() {
  revalidatePath("/dashboard");
  revalidatePath("/program");
  revalidatePath("/program/knee");
  revalidatePath("/strength");
}

/** Morning knee check: three taps, saved into the day's recovery row. */
export async function logKneeCheckAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = kneeCheckSchema.parse({
      checkinDate: formData.get("checkinDate"),
      swelling: formData.get("swelling"),
      graftPain: formData.get("graftPain"),
      extensionFull: formData.get("extensionFull"),
      painAbove: formData.get("painAbove"),
      painAt: formData.get("painAt"),
      painWorse: formData.get("painWorse"),
    });
    const { programService } = await createCoreServices();
    await programService.saveKneeCheck({ userId: user.id, ...parsed });
    revalidateProgramViews();
    return {};
  } catch (error) {
    return parseActionError(error);
  }
}

const sorenessSchema = z.object({
  checkinDate: isoDate,
  sorenessLevel: z.coerce.number().int().min(0).max(10),
});

/** Morning soreness tap (0-10), saved into the day's recovery row. */
export async function logSorenessAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = sorenessSchema.parse({
      checkinDate: formData.get("checkinDate"),
      sorenessLevel: formData.get("sorenessLevel"),
    });
    const { programService } = await createCoreServices();
    await programService.saveSoreness({ userId: user.id, ...parsed });
    revalidateProgramViews();
    revalidatePath("/recovery");
    return { saved: true };
  } catch (error) {
    return parseActionError(error);
  }
}

const coldPlungeSchema = z.object({
  checkinDate: isoDate,
  done: z.enum(["yes", "no"]).transform((v) => v === "yes"),
});

/** Morning cold plunge tap, saved into the day's recovery row. */
export async function logColdPlungeAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = coldPlungeSchema.parse({
      checkinDate: formData.get("checkinDate"),
      done: formData.get("done"),
    });
    const { programService } = await createCoreServices();
    await programService.saveColdPlunge({ userId: user.id, ...parsed });
    revalidateProgramViews();
    revalidatePath("/recovery");
    return parsed.done && isColdPlungeLiftDay(parsed.checkinDate)
      ? { saved: true, warning: COLD_PLUNGE_LIFT_DAY }
      : { saved: true };
  } catch (error) {
    return parseActionError(error);
  }
}

/** Blank or missing = null; else a number of minutes (walk-jog check-off). */
const optionalMinutes = z.preprocess(
  (v) => (v == null || (typeof v === "string" && v.trim() === "") ? null : v),
  z.coerce
    .number({ message: "Minutes must be a number." })
    .min(0, "Minutes can't be negative.")
    .max(600, "Minutes must be 600 or less.")
    .nullable(),
);

const checkoffSchema = z.object({
  programSessionId: z.string().uuid(),
  date: isoDate,
  done: z.enum(["yes", "no"]).transform((v) => v === "yes"),
  runMinutes: optionalMinutes,
  walkMinutes: optionalMinutes,
});

/** Mark a session with no log of its own (PT HEP, core, mobs...) done, or undo. */
export async function setSessionCheckoffAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = checkoffSchema.parse({
      programSessionId: formData.get("programSessionId"),
      date: formData.get("date"),
      done: formData.get("done"),
      runMinutes: formData.get("runMinutes"),
      walkMinutes: formData.get("walkMinutes"),
    });
    const { programService } = await createCoreServices();
    await programService.setCheckoff({ userId: user.id, ...parsed });
    revalidateProgramViews();
    return { saved: true };
  } catch (error) {
    return parseActionError(error);
  }
}

const gateSchema = z.object({
  gateKey: z.string().regex(/^[a-z0-9_]{1,40}$/),
  clearedOn: z
    .string()
    .optional()
    .transform((v) => (v ? v : null))
    .pipe(isoDate.nullable()),
  clearedBy: z
    .string()
    .optional()
    .transform((v) => (v ? v : null))
    .pipe(z.enum(["pt", "ortho", "self_criteria"]).nullable()),
});

/** Settings: mark a gate cleared from a date, or clear it again. */
export async function setGateAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const intent = formData.get("intent");
    const parsed = gateSchema.parse({
      gateKey: formData.get("gateKey"),
      clearedOn:
        intent === "reset" ? "" : (formData.get("clearedOn") ?? undefined),
      clearedBy:
        intent === "reset" ? "" : (formData.get("clearedBy") ?? undefined),
    });
    const { programService } = await createCoreServices();
    await programService.setGateCleared({ userId: user.id, ...parsed });
    revalidateProgramViews();
    revalidatePath("/settings");
    return {};
  } catch (error) {
    return parseActionError(error);
  }
}

const outcomeSchema = z.object({
  programSessionId: z.string().uuid(),
  date: isoDate,
  outcome: z.enum(["skipped", "stopped"]),
  reason: z.string(),
});

/** An explicit skip (with a reason) or a red-flag stop for a planned session. */
export async function logSessionOutcomeAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = outcomeSchema.parse({
      programSessionId: formData.get("programSessionId"),
      date: formData.get("date"),
      outcome: formData.get("outcome"),
      reason: formData.get("reason"),
    });
    const { programService } = await createCoreServices();
    await programService.saveOutcome({ userId: user.id, ...parsed });
    revalidateProgramViews();
    return { saved: true };
  } catch (error) {
    return parseActionError(error);
  }
}

/** Undo a skip or stop logged by mistake. */
export async function clearSessionOutcomeAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = outcomeSchema
      .pick({ programSessionId: true, date: true })
      .parse({
        programSessionId: formData.get("programSessionId"),
        date: formData.get("date"),
      });
    const { programService } = await createCoreServices();
    await programService.clearOutcome({ userId: user.id, ...parsed });
    revalidateProgramViews();
    return {};
  } catch (error) {
    return parseActionError(error);
  }
}

const settingSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,60}$/),
  kind: z.enum(["number", "text"]),
  value: z.string().optional(),
});

/** Settings: one target or threshold. Blank clears it (the default applies). */
export async function updateTrainingSettingAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = settingSchema.parse({
      key: formData.get("key"),
      kind: formData.get("kind"),
      value: formData.get("value") ?? undefined,
    });
    const raw = (parsed.value ?? "").trim();
    let value: number | null = null;
    let textValue: string | null = null;
    if (parsed.kind === "number") {
      if (raw !== "") {
        value = Number(raw);
        if (!Number.isFinite(value)) {
          return { fieldErrors: { value: "Enter a number." } };
        }
      }
    } else {
      textValue = raw === "" ? null : raw;
    }
    const { programService } = await createCoreServices();
    await programService.updateSetting({
      userId: user.id,
      key: parsed.key,
      value,
      textValue,
    });
    revalidateProgramViews();
    revalidatePath("/settings");
    return { saved: true };
  } catch (error) {
    return parseActionError(error);
  }
}

const makeUpSchema = z.object({
  programSessionId: z.string().uuid(),
  date: isoDate,
});

/**
 * Make up a missed ride today: the ride logged or synced today counts for
 * the missed day. Checked against the same rule as the "Make up" link
 * (makeUpCall), so a stale page cannot set an ineligible one.
 */
export async function setRideMakeUpAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = makeUpSchema.parse({
      programSessionId: formData.get("programSessionId"),
      date: formData.get("date"),
    });
    const today = await getProgramToday();
    const eligible = today?.week
      .find((d) => d.date === parsed.date)
      ?.sessions.find(
        (s) => s.id === parsed.programSessionId && s.makeUp?.kind === "ride",
      );
    if (!today || !eligible) {
      return { error: "That ride can't be made up today." };
    }
    const { programService } = await createCoreServices();
    await programService.saveMakeUp({
      userId: user.id,
      programSessionId: parsed.programSessionId,
      scheduledDate: parsed.date,
      madeUpOn: today.today,
    });
    revalidateProgramViews();
    return { saved: true };
  } catch (error) {
    return parseActionError(error);
  }
}

/** Undo a ride make-up. */
export async function cancelRideMakeUpAction(
  _previous: ProgramActionState,
  formData: FormData,
): Promise<ProgramActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = makeUpSchema.parse({
      programSessionId: formData.get("programSessionId"),
      date: formData.get("date"),
    });
    const { programService } = await createCoreServices();
    await programService.cancelMakeUp({
      userId: user.id,
      programSessionId: parsed.programSessionId,
      scheduledDate: parsed.date,
    });
    revalidateProgramViews();
    return {};
  } catch (error) {
    return parseActionError(error);
  }
}
