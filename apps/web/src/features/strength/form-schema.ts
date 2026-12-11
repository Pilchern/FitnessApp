import { z } from "zod";
import { optionalString, parseOptionalNumber } from "@/lib/form-utils";

const parsedStrengthSetSchema = z.object({
  exerciseName: z.string().trim().min(1, "Exercise name is required"),
  setNumber: z.number().int().min(1),
  reps: parseOptionalNumber(z.number().int().min(0).max(1000), "Reps"),
  weight: parseOptionalNumber(z.number().min(0).max(2000), "Weight"),
  rir: parseOptionalNumber(z.number().min(0).max(6), "RIR"),
  isWarmup: z.boolean().optional().default(false),
  durationSeconds: parseOptionalNumber(z.number().int().min(0), "Duration"),
  distanceMeters: parseOptionalNumber(z.number().min(0), "Distance"),
  side: z.preprocess(
    (value) => (value === "" ? null : value),
    z.enum(["left", "right"]).nullable().optional(),
  ),
  peakForceNewtons: parseOptionalNumber(
    z.number().min(0).max(5000),
    "Peak force",
  ),
  /** When the set was ticked; absent on sets never ticked. */
  completedAt: z.string().datetime({ offset: true }).nullable().optional(),
  /** v2.26: knee pain during the set (leg work), blank = not asked. */
  painDuring: parseOptionalNumber(z.number().int().min(0).max(10), "Pain"),
  loadHeldReason: z.preprocess(
    (value) => (value === "" ? null : value),
    z.enum(["knee_pain"]).nullable().optional(),
  ),
  notes: optionalString,
});

export const strengthSessionFormSchema = z.object({
  id: optionalString,
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sessionName: optionalString,
  notes: optionalString,
  durationMinutes: parseOptionalNumber(z.number().int().min(0), "Duration"),
  readinessPre: parseOptionalNumber(
    z.number().int().min(1).max(10),
    "Readiness",
  ),
  energyPost: parseOptionalNumber(z.number().int().min(1).max(10), "Energy"),
  /** Set by the program's Start; empty for manual logging. */
  programSessionId: z.preprocess(
    (value) => (value === "" || value == null ? undefined : value),
    z.string().uuid().optional(),
  ),
  completedAsPlanned: z
    .enum(["true", "false"])
    .transform((value) => value === "true"),
  setsPayload: optionalString.transform((value, ctx) => {
    try {
      const parsed = JSON.parse(value || "[]");
      return z
        .array(parsedStrengthSetSchema)
        .min(1, "Add at least one exercise set before saving.")
        .parse(parsed);
    } catch (err) {
      const message =
        err instanceof Error && err.message.includes("at least one")
          ? err.message
          : "Exercise sets could not be read. Please try again.";
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message,
      });
      return z.NEVER;
    }
  }),
});

export type StrengthSessionFormInput = z.infer<
  typeof strengthSessionFormSchema
>;
