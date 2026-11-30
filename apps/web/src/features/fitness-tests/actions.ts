"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  FITNESS_TEST_FIELDS,
  fitnessTestEntryRows,
} from "@fitness-app/application";
import { requireCurrentUser } from "@/lib/server/auth";
import { parseActionError } from "@/lib/server/parse-action-error";
import { createCoreServices } from "@/lib/server/services";
import type { FitnessTestActionState } from "./types";

const entrySchema = z.object({
  testDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  movementVideo: z
    .string()
    .trim()
    .max(400)
    .optional()
    .transform((v) => (v ? v : null))
    .pipe(z.string().url().nullable()),
});

function numberOrNull(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
}

/** Saves the filled fields of one test entry; each replaces its own test on the date. */
export async function saveFitnessTestsAction(
  _previous: FitnessTestActionState,
  formData: FormData,
): Promise<FitnessTestActionState> {
  try {
    const user = await requireCurrentUser();
    const parsed = entrySchema.parse({
      testDate: formData.get("testDate"),
      movementVideo: formData.get("movementVideo") ?? undefined,
    });
    const values = Object.fromEntries(
      FITNESS_TEST_FIELDS.map((f) => [
        f.name,
        numberOrNull(formData.get(f.name)),
      ]),
    );
    const { rows, replaceTypes, errors } = fitnessTestEntryRows({
      testDate: parsed.testDate,
      values,
      movementVideo: parsed.movementVideo,
    });
    if (errors.length > 0) return { error: errors.join(" ") };
    if (rows.length === 0) return { error: "Enter at least one value." };
    const { programService } = await createCoreServices();
    await programService.saveFitnessTests({
      userId: user.id,
      testDate: parsed.testDate,
      replaceTypes,
      rows,
    });
    revalidatePath("/program/tests");
    revalidatePath("/program");
    revalidatePath("/dashboard");
    return { saved: { date: parsed.testDate, rows: rows.length } };
  } catch (error) {
    return parseActionError(error);
  }
}
