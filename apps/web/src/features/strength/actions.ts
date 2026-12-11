"use server";

import {
  detectPersonalRecords,
  isWatchOnlySession,
  strengthTemplateExerciseSchema,
} from "@fitness-app/application";
import { z } from "zod";
import { redirect } from "next/navigation";
import { requireCurrentUser } from "@/lib/server/auth";
import { parseActionError } from "@/lib/server/parse-action-error";
import { createCoreServices } from "@/lib/server/services";
import { strengthSessionFormSchema } from "./form-schema";
import { exerciseKey, programLinkOnEdit, shiftIsoDate } from "./helpers";
import type { StrengthActionState } from "./types";

const templateExercisesSchema = z
  .array(strengthTemplateExerciseSchema)
  .min(1)
  .max(50);

function parseScheduledDayOfWeek(
  formData: FormData,
): 0 | 1 | 2 | 3 | 4 | 5 | 6 | null {
  const raw = formData.get("scheduledDayOfWeek");
  if (typeof raw !== "string" || raw === "") return null;
  const parsed = Number(raw);
  return parsed >= 0 && parsed <= 6
    ? (parsed as 0 | 1 | 2 | 3 | 4 | 5 | 6)
    : null;
}

function buildStrengthPayload(userId: string, formData: FormData) {
  const parsed = strengthSessionFormSchema.parse({
    id: formData.get("id"),
    sessionDate: formData.get("sessionDate"),
    sessionName: formData.get("sessionName"),
    notes: formData.get("notes"),
    durationMinutes: formData.get("durationMinutes"),
    readinessPre: formData.get("readinessPre"),
    energyPost: formData.get("energyPost"),
    completedAsPlanned: formData.get("completedAsPlanned"),
    programSessionId: formData.get("programSessionId"),
    setsPayload: formData.get("setsPayload"),
  });

  return {
    id: parsed.id || undefined,
    userId,
    sessionDate: parsed.sessionDate,
    sessionName: parsed.sessionName || null,
    notes: parsed.notes || null,
    durationMinutes: parsed.durationMinutes,
    readinessPre: parsed.readinessPre,
    energyPost: parsed.energyPost,
    completedAsPlanned: parsed.completedAsPlanned,
    programSessionId: parsed.programSessionId,
    source: {
      sourceType: "manual" as const,
      sourceProvider: null,
      sourceExternalId: null,
      importBatchId: null,
      rawImportEventId: null,
    },
    sets: parsed.setsPayload.map((set, index) => ({
      exerciseName: set.exerciseName,
      exerciseOrder: index,
      setNumber: set.setNumber,
      reps: set.reps,
      weight: set.weight,
      rir: set.rir,
      isWarmup: set.isWarmup,
      durationSeconds: set.durationSeconds,
      distanceMeters: set.distanceMeters,
      side: set.side ?? null,
      peakForceNewtons: set.peakForceNewtons,
      completedAt: set.completedAt ?? null,
      painDuring: set.painDuring ?? null,
      loadHeldReason: set.loadHeldReason ?? null,
      notes: set.notes || null,
    })),
  };
}

export async function createStrengthSessionAction(
  _previousState: StrengthActionState,
  formData: FormData,
): Promise<StrengthActionState> {
  try {
    const user = await requireCurrentUser();
    const { strengthService: service, insightRepository } =
      await createCoreServices();
    const payload = buildStrengthPayload(user.id, formData);

    // The Watch got there first: its session for the day takes these sets
    // instead of a second session starting. Its measured duration and source
    // stay; heart rate and energy are untouched by an update.
    const sameDay = await service.listByDateRange({
      userId: user.id,
      startDate: payload.sessionDate,
      endDate: payload.sessionDate,
    });
    const watchOnly = sameDay.find(isWatchOnlySession);
    const session = watchOnly
      ? await service.update({
          ...payload,
          id: watchOnly.id,
          sessionName: payload.sessionName ?? watchOnly.sessionName,
          durationMinutes: watchOnly.durationMinutes ?? payload.durationMinutes,
          source: watchOnly.source,
        })
      : await service.create(payload);

    // One entry per exercise, matched the way the logger matches names
    // (trimmed, case-insensitive), keeping the spelling just logged.
    const exercisesByKey = new Map<string, string>();
    session.sets.forEach((s) => {
      const key = exerciseKey(s.exerciseName);
      if (!exercisesByKey.has(key)) exercisesByKey.set(key, s.exerciseName);
    });

    // The window is anchored on the session's own calendar date, so it is
    // right for back-dated sessions and immune to the server's UTC clock.
    const historical = await service.listByDateRange({
      userId: user.id,
      startDate: shiftIsoDate(session.sessionDate, -90),
      endDate: session.sessionDate,
    });

    const allPrs = [...exercisesByKey].flatMap(([key, exerciseName]) => {
      const newSets = session.sets.filter(
        (s) => exerciseKey(s.exerciseName) === key && !s.isWarmup,
      );
      const historicalSets = historical
        .filter((s) => s.id !== session.id)
        .flatMap((s) =>
          s.sets.filter(
            (set) => exerciseKey(set.exerciseName) === key && !set.isWarmup,
          ),
        );
      return detectPersonalRecords(exerciseName, newSets, historicalSets);
    });

    if (allPrs.length > 0) {
      await insightRepository.upsertMany(
        allPrs.map((pr) => ({
          userId: user.id,
          insightType: `personal_record_${pr.prType}_${exerciseKey(pr.exerciseName).replace(/\s+/g, "_")}`,
          title: `New ${pr.prType === "weight" ? "Weight" : "Volume"} PR: ${pr.exerciseName}`,
          body:
            pr.prType === "weight"
              ? `You lifted ${pr.newValue}lb on ${pr.exerciseName}${pr.previousBest != null ? `, beating your previous best of ${pr.previousBest}lb` : ""}.`
              : `You hit a volume of ${pr.newValue}lb on ${pr.exerciseName}${pr.previousBest != null ? `, beating your previous best of ${pr.previousBest}lb` : ""}.`,
          evidence: {
            exerciseName: pr.exerciseName,
            prType: pr.prType,
            newValue: pr.newValue,
            previousBest: pr.previousBest,
            sessionDate: session.sessionDate,
          },
          sourceKind: "rule",
          insightDate: session.sessionDate,
        })),
      );
    }

    redirect("/strength");
  } catch (error) {
    return parseActionError(error);
  }
}

export async function updateStrengthSessionAction(
  _previousState: StrengthActionState,
  formData: FormData,
): Promise<StrengthActionState> {
  try {
    const user = await requireCurrentUser();
    const { strengthService: service } = await createCoreServices();
    const payload = buildStrengthPayload(user.id, formData);

    if (!payload.id) {
      return {
        error: "A strength session id is required to update a session.",
      };
    }

    // A date change drops the program link; the lift then matches by date.
    const stored = await service.getById(user.id, payload.id);
    await service.update({
      ...payload,
      programSessionId: programLinkOnEdit(stored, payload.sessionDate),
    });
    redirect(`/strength/${payload.id}`);
  } catch (error) {
    return parseActionError(error);
  }
}

export async function deleteStrengthSessionAction(formData: FormData) {
  const id = formData.get("id");
  if (typeof id !== "string" || !id) {
    redirect("/strength");
  }

  let url = "/strength";
  try {
    const user = await requireCurrentUser();
    const { strengthService: service } = await createCoreServices();
    await service.archive(user.id, id);
  } catch (error) {
    url = `/strength?error=${encodeURIComponent(error instanceof Error ? error.message : "Delete failed.")}`;
  }
  redirect(url);
}

export async function createStrengthTemplateAction(
  _prevState: StrengthActionState,
  formData: FormData,
): Promise<StrengthActionState> {
  try {
    const user = await requireCurrentUser();
    const { trainingTemplateService: service } = await createCoreServices();

    const name = formData.get("name");
    const exercisesPayload = formData.get("exercisesPayload");

    if (typeof name !== "string" || !name.trim()) {
      return { error: "Template name is required." };
    }

    let rawExercises: unknown;
    try {
      rawExercises = JSON.parse(
        typeof exercisesPayload === "string" ? exercisesPayload : "[]",
      );
    } catch {
      return { error: "Exercise data could not be read. Please try again." };
    }

    const exercisesResult = templateExercisesSchema.safeParse(rawExercises);
    if (!exercisesResult.success) {
      return { error: "Invalid exercise data. Please check your template." };
    }

    await service.createStrengthTemplate({
      userId: user.id,
      name: name.trim(),
      definition: {
        exercises: exercisesResult.data,
        notes: null,
      },
      scheduledDayOfWeek: parseScheduledDayOfWeek(formData),
    });

    redirect("/strength");
  } catch (error) {
    return parseActionError(error);
  }
}

export async function setTemplateScheduleAction(formData: FormData) {
  const id = formData.get("id");
  if (typeof id !== "string" || !id) {
    redirect("/strength");
  }

  let url = "/strength";
  try {
    const user = await requireCurrentUser();
    const { trainingTemplateService: service } = await createCoreServices();
    await service.setTemplateSchedule({
      userId: user.id,
      id,
      scheduledDayOfWeek: parseScheduledDayOfWeek(formData),
    });
  } catch (error) {
    url = `/strength?error=${encodeURIComponent(error instanceof Error ? error.message : "Could not update schedule.")}`;
  }
  redirect(url);
}

export async function archiveStrengthTemplateAction(formData: FormData) {
  const id = formData.get("id");
  if (typeof id !== "string" || !id) {
    redirect("/strength");
  }

  let url = "/strength";
  try {
    const user = await requireCurrentUser();
    const { trainingTemplateService: service } = await createCoreServices();
    await service.archiveTemplate(user.id, id);
  } catch (error) {
    url = `/strength?error=${encodeURIComponent(error instanceof Error ? error.message : "Archive failed.")}`;
  }
  redirect(url);
}

export async function classifyExerciseAction(
  _previousState: StrengthActionState,
  formData: FormData,
): Promise<StrengthActionState> {
  try {
    const user = await requireCurrentUser();
    const { exerciseOverrideService } = await createCoreServices();

    await exerciseOverrideService.classify({
      userId: user.id,
      exerciseName: formData.get("exerciseName"),
      muscleGroup: formData.get("muscleGroup"),
      movementPattern: formData.get("movementPattern"),
      category: formData.get("category"),
    });

    redirect("/strength");
  } catch (error) {
    return parseActionError(error);
  }
}

export async function archiveExerciseOverrideAction(formData: FormData) {
  const id = formData.get("id");
  if (typeof id !== "string" || !id) {
    redirect("/strength");
  }

  let url = "/strength";
  try {
    const user = await requireCurrentUser();
    const { exerciseOverrideService } = await createCoreServices();
    await exerciseOverrideService.archive(user.id, id);
  } catch (error) {
    url = `/strength?error=${encodeURIComponent(error instanceof Error ? error.message : "Archive failed.")}`;
  }
  redirect(url);
}
