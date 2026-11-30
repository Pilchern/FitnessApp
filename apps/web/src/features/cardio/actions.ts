"use server";

import { redirect } from "next/navigation";
import { requireCurrentUser } from "@/lib/server/auth";
import { parseActionError } from "@/lib/server/parse-action-error";
import { createCoreServices } from "@/lib/server/services";
import { cardioSessionFormSchema } from "./form-schema";
import type { CardioActionState } from "./types";

function buildCardioPayload(userId: string, formData: FormData) {
  const parsed = cardioSessionFormSchema.parse({
    id: formData.get("id"),
    trainingTemplateId: formData.get("trainingTemplateId"),
    sessionDate: formData.get("sessionDate"),
    sessionKind: formData.get("sessionKind"),
    plannedVsCompleted: formData.get("plannedVsCompleted"),
    durationMinutes: formData.get("durationMinutes"),
    avgHeartRate: formData.get("avgHeartRate"),
    maxHeartRate: formData.get("maxHeartRate"),
    avgOutput: formData.get("avgOutput"),
    intervalOutput1: formData.get("intervalOutput1"),
    intervalOutput2: formData.get("intervalOutput2"),
    intervalOutput3: formData.get("intervalOutput3"),
    intervalOutput4: formData.get("intervalOutput4"),
    totalOutputKj: formData.get("totalOutputKj"),
    runMinutes: formData.get("runMinutes"),
    walkMinutes: formData.get("walkMinutes"),
    cadenceMin: formData.get("cadenceMin"),
    cadenceMax: formData.get("cadenceMax"),
    resistanceMin: formData.get("resistanceMin"),
    resistanceMax: formData.get("resistanceMax"),
    intervalStructure: formData.get("intervalStructure"),
    rpe: formData.get("rpe"),
    hrPlus1Min: formData.get("hrPlus1Min"),
    hrPlus2Min: formData.get("hrPlus2Min"),
    nasalOnly: formData.get("nasalOnly") ?? undefined,
    nasalMinutes: formData.get("nasalMinutes"),
    notes: formData.get("notes"),
  });

  const zone2Minutes =
    parsed.sessionKind === "zone2" ? (parsed.durationMinutes ?? null) : null;
  // Interval watts in order; blanks drop out. Only VO2 rides keep them.
  const intervalOutputs = [
    parsed.intervalOutput1,
    parsed.intervalOutput2,
    parsed.intervalOutput3,
    parsed.intervalOutput4,
  ].filter((w): w is number => w != null);

  return {
    id: parsed.id || undefined,
    userId,
    trainingTemplateId: parsed.trainingTemplateId || null,
    sessionDate: parsed.sessionDate,
    sessionKind: parsed.sessionKind,
    plannedVsCompleted: parsed.plannedVsCompleted,
    durationMinutes: parsed.durationMinutes,
    zone2Minutes,
    avgHeartRate: parsed.avgHeartRate,
    maxHeartRate: parsed.maxHeartRate,
    avgOutput: parsed.avgOutput,
    intervalOutputs:
      parsed.sessionKind === "vo2" && intervalOutputs.length > 0
        ? intervalOutputs
        : null,
    totalOutputKj: parsed.totalOutputKj,
    runMinutes: parsed.runMinutes,
    walkMinutes: parsed.walkMinutes,
    cadenceMin: parsed.cadenceMin,
    cadenceMax: parsed.cadenceMax,
    resistanceMin: parsed.resistanceMin,
    resistanceMax: parsed.resistanceMax,
    intervalStructure: parsed.intervalStructure || null,
    rpe: parsed.rpe,
    hrPlus1Min: parsed.hrPlus1Min,
    hrPlus2Min: parsed.hrPlus2Min,
    nasalOnly: parsed.nasalOnly,
    nasalMinutes: parsed.nasalMinutes,
    notes: parsed.notes || null,
  };
}

const manualSource = {
  sourceType: "manual" as const,
  sourceProvider: null,
  sourceExternalId: null,
  importBatchId: null,
  rawImportEventId: null,
};

export async function createCardioSessionAction(
  _previousState: CardioActionState,
  formData: FormData,
): Promise<CardioActionState> {
  try {
    const user = await requireCurrentUser();
    const { cardioService } = await createCoreServices();
    const payload = buildCardioPayload(user.id, formData);
    await cardioService.create({ ...payload, source: manualSource });
    redirect("/cardio");
  } catch (error) {
    return parseActionError(error);
  }
}

export async function updateCardioSessionAction(
  _previousState: CardioActionState,
  formData: FormData,
): Promise<CardioActionState> {
  try {
    const user = await requireCurrentUser();
    const { cardioService } = await createCoreServices();
    const payload = buildCardioPayload(user.id, formData);
    if (!payload.id) {
      return {
        error: "A session id is required to update a ride.",
      };
    }

    // No `source` on update: an edited synced ride keeps its provider and
    // external id, so the next sync still dedupes against it.
    await cardioService.update(payload);
    redirect("/cardio");
  } catch (error) {
    return parseActionError(error);
  }
}

export async function deleteCardioSessionAction(formData: FormData) {
  const id = formData.get("id");
  if (typeof id !== "string" || !id) {
    redirect("/cardio");
  }

  let url = "/cardio?deleted=1";
  try {
    const user = await requireCurrentUser();
    const { cardioService } = await createCoreServices();
    await cardioService.archive(user.id, id);
  } catch (error) {
    url = `/cardio?error=${encodeURIComponent(error instanceof Error ? error.message : "Delete failed.")}`;
  }
  redirect(url);
}
