import type {
  IsoDate,
  KneeCheck,
  FitnessTest,
  KneeTest,
  ProgramSessionCheckoff,
  ProgramMakeUp,
  ProgramSessionOutcome,
  ProgramWeeklyCheckin,
  TrainingProgram,
  TrainingSetting,
  UserId,
} from "@fitness-app/domain";
import { z } from "zod";
import { isoDateSchema, uuidSchema } from "../../shared/primitives";

export const setGateClearedSchema = z.object({
  userId: uuidSchema,
  gateKey: z.string().regex(/^[a-z0-9_]{1,40}$/),
  clearedOn: isoDateSchema.nullable(),
  clearedBy: z.enum(["pt", "ortho", "self_criteria"]).nullable().optional(),
});

export type SetGateClearedInput = z.infer<typeof setGateClearedSchema>;

export const saveKneeCheckSchema = z.object({
  userId: uuidSchema,
  checkinDate: isoDateSchema,
  swelling: z.enum(["none", "trace", "1+", "2+"]),
  graftPain: z.number().int().min(0).max(10),
  extensionFull: z.boolean(),
  /** v2.26 front-of-knee pain sites; null = not answered. */
  painAbove: z.number().int().min(0).max(10).nullable().optional(),
  painAt: z.number().int().min(0).max(10).nullable().optional(),
  painWorse: z.boolean().nullable().optional(),
});

export type SaveKneeCheckInput = z.infer<typeof saveKneeCheckSchema>;

/** Morning soreness tap (muscles other than the knee), 0-10. */
export const saveSorenessSchema = z.object({
  userId: uuidSchema,
  checkinDate: isoDateSchema,
  sorenessLevel: z.number().int().min(0).max(10),
});

export type SaveSorenessInput = z.infer<typeof saveSorenessSchema>;

/** Morning cold plunge tap (recovery_checkins.cold_plunge_completed). */
export const saveColdPlungeSchema = z.object({
  userId: uuidSchema,
  checkinDate: isoDateSchema,
  done: z.boolean(),
});

export type SaveColdPlungeInput = z.infer<typeof saveColdPlungeSchema>;

/** Mark a session done on a date, or take the check back. */
export const setCheckoffSchema = z.object({
  userId: uuidSchema,
  programSessionId: uuidSchema,
  date: isoDateSchema,
  done: z.boolean(),
  /** Walk-jog only: minutes running and walking. */
  runMinutes: z.number().min(0).max(600).nullable().optional(),
  walkMinutes: z.number().min(0).max(600).nullable().optional(),
});

export type SetCheckoffInput = z.infer<typeof setCheckoffSchema>;

export type DatedKneeCheck = KneeCheck & { date: IsoDate };

export const SKIP_REASONS = [
  "time",
  "knee",
  "sick",
  "travel",
  "other",
] as const;
export const RED_FLAG_REASONS = [
  "giving_way",
  "locking",
  "sharp_pain",
] as const;

export const saveOutcomeSchema = z.discriminatedUnion("outcome", [
  z.object({
    userId: uuidSchema,
    programSessionId: uuidSchema,
    date: isoDateSchema,
    outcome: z.literal("skipped"),
    reason: z.enum(SKIP_REASONS),
    notes: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    userId: uuidSchema,
    programSessionId: uuidSchema,
    date: isoDateSchema,
    outcome: z.literal("stopped"),
    reason: z.enum(RED_FLAG_REASONS),
    notes: z.string().trim().max(500).nullable().optional(),
  }),
]);

export type SaveOutcomeInput = z.infer<typeof saveOutcomeSchema>;

export const clearOutcomeSchema = z.object({
  userId: uuidSchema,
  programSessionId: uuidSchema,
  date: isoDateSchema,
});

export type ClearOutcomeInput = z.infer<typeof clearOutcomeSchema>;

export const updateSettingSchema = z.object({
  userId: uuidSchema,
  key: z.string().regex(/^[a-z0-9_]{1,60}$/),
  value: z.number().min(-100000).max(100000).nullable(),
  textValue: z.string().trim().max(200).nullable(),
});

export type UpdateSettingInput = z.infer<typeof updateSettingSchema>;

export const saveWeeklyCheckinSchema = z
  .object({
    userId: uuidSchema,
    weekStart: isoDateSchema,
    ptVisitsScheduled: z.number().int().min(0).max(14).nullable(),
    ptVisitsAttended: z.number().int().min(0).max(14).nullable(),
    quadLsiPct: z.number().min(0).max(200).nullable(),
    walkingAsymmetryPct: z.number().min(0).max(100).nullable(),
    notes: z.string().trim().max(1000).nullable(),
  })
  .refine(
    (v) =>
      v.ptVisitsAttended == null ||
      v.ptVisitsScheduled == null ||
      v.ptVisitsAttended <= v.ptVisitsScheduled,
    {
      message: "Attended can't be more than scheduled.",
      path: ["ptVisitsAttended"],
    },
  );

export type SaveWeeklyCheckinInput = z.infer<typeof saveWeeklyCheckinSchema>;

export const saveMakeUpSchema = z
  .object({
    userId: uuidSchema,
    programSessionId: uuidSchema,
    scheduledDate: isoDateSchema,
    madeUpOn: isoDateSchema,
  })
  .refine((v) => v.madeUpOn > v.scheduledDate, {
    message: "A make-up must be after the scheduled day.",
    path: ["madeUpOn"],
  });

export type SaveMakeUpInput = z.infer<typeof saveMakeUpSchema>;

const kneeTestRowInputSchema = z.object({
  testDate: isoDateSchema,
  testType: z.string().regex(/^[a-z0-9_]{1,40}$/),
  side: z.enum(["L", "R"]).nullable(),
  value: z.number().finite(),
  unit: z.string().min(1).max(20),
  repIndex: z.number().int().min(1).max(20),
  notes: z.string().max(500).nullable(),
});

/**
 * One knee test entry from this app: the rows to write and the test types it
 * replaces on that date (rows of those types the entry no longer has are
 * soft-deleted). Only rows of `source` are touched, never the PT Tracker's.
 */
export const replaceKneeTestsSchema = z
  .object({
    userId: uuidSchema,
    source: z.string().regex(/^[a-z0-9_]{1,40}$/),
    testDate: isoDateSchema,
    replaceTypes: z.array(z.string().regex(/^[a-z0-9_]{1,40}$/)).max(40),
    rows: z.array(kneeTestRowInputSchema).max(200),
  })
  .refine((v) => v.rows.every((r) => r.testDate === v.testDate), {
    message: "Every row must be on the entry date.",
    path: ["rows"],
  })
  .refine((v) => v.rows.every((r) => v.replaceTypes.includes(r.testType)), {
    message: "Every row's test type must be in replaceTypes.",
    path: ["rows"],
  });

export type ReplaceKneeTestsInput = z.infer<typeof replaceKneeTestsSchema>;

/**
 * One fitness test entry (a day's grip, planks, bike test...): the rows to
 * write and the test types they replace on that date. Same rules as knee
 * test entries; a separate table, so knee tests are never touched.
 */
export const saveFitnessTestsSchema = z
  .object({
    userId: uuidSchema,
    testDate: isoDateSchema,
    replaceTypes: z
      .array(z.string().regex(/^[a-z0-9_]{1,40}$/))
      .min(1)
      .max(40),
    rows: z.array(kneeTestRowInputSchema).max(60),
  })
  .refine((v) => v.rows.every((r) => r.testDate === v.testDate), {
    message: "Every row must be on the entry date.",
    path: ["rows"],
  })
  .refine((v) => v.rows.every((r) => v.replaceTypes.includes(r.testType)), {
    message: "Every row's test type must be in replaceTypes.",
    path: ["rows"],
  });

export type SaveFitnessTestsInput = z.infer<typeof saveFitnessTestsSchema>;

export const cancelMakeUpSchema = z.object({
  userId: uuidSchema,
  programSessionId: uuidSchema,
  scheduledDate: isoDateSchema,
});

export type CancelMakeUpInput = z.infer<typeof cancelMakeUpSchema>;

export interface ProgramRepository {
  /** The active program with blocks, weeks, sessions, exercises and gates. */
  getActiveProgram(userId: UserId): Promise<TrainingProgram | null>;
  setGateCleared(input: SetGateClearedInput): Promise<void>;
  /** Knee checks saved on recovery rows between two dates (inclusive). */
  listKneeChecks(
    userId: UserId,
    startDate: IsoDate,
    endDate: IsoDate,
  ): Promise<DatedKneeCheck[]>;
  /** Saves into the day's recovery row, creating it when missing. */
  saveKneeCheck(input: SaveKneeCheckInput): Promise<void>;
  /** Saves soreness into the day's recovery row, creating it when missing. */
  saveSoreness(input: SaveSorenessInput): Promise<void>;
  /** Saves the cold plunge tick into the day's recovery row. */
  saveColdPlunge(input: SaveColdPlungeInput): Promise<void>;
  /** Live check-offs whose date is in the range. */
  listCheckoffs(
    userId: UserId,
    startDate: IsoDate,
    endDate: IsoDate,
  ): Promise<ProgramSessionCheckoff[]>;
  /** One live check-off per session and date; done = false takes it back. */
  setCheckoff(input: SetCheckoffInput): Promise<void>;
  listOutcomes(
    userId: UserId,
    startDate: IsoDate,
    endDate: IsoDate,
  ): Promise<ProgramSessionOutcome[]>;
  /** One outcome per session and date; saving again replaces it. */
  saveOutcome(input: SaveOutcomeInput): Promise<void>;
  clearOutcome(input: ClearOutcomeInput): Promise<void>;
  listSettings(userId: UserId): Promise<TrainingSetting[]>;
  updateSetting(input: UpdateSettingInput): Promise<void>;
  listWeeklyCheckins(
    userId: UserId,
    fromWeekStart: IsoDate,
    toWeekStart: IsoDate,
  ): Promise<ProgramWeeklyCheckin[]>;
  saveWeeklyCheckin(input: SaveWeeklyCheckinInput): Promise<void>;
  /** Live knee_tests rows (PT Tracker sync) between two dates, oldest first. */
  listKneeTests(
    userId: UserId,
    startDate: IsoDate,
    endDate: IsoDate,
  ): Promise<KneeTest[]>;
  replaceKneeTests(input: ReplaceKneeTestsInput): Promise<void>;
  /** Live fitness_tests rows between two dates, oldest first. */
  listFitnessTests(
    userId: UserId,
    startDate: IsoDate,
    endDate: IsoDate,
  ): Promise<FitnessTest[]>;
  saveFitnessTests(input: SaveFitnessTestsInput): Promise<void>;
  /** Live make-ups whose scheduled date is in the range. */
  listMakeUps(
    userId: UserId,
    startDate: IsoDate,
    endDate: IsoDate,
  ): Promise<ProgramMakeUp[]>;
  /** One live make-up per session occurrence; saving again replaces it. */
  saveMakeUp(input: SaveMakeUpInput): Promise<void>;
  cancelMakeUp(input: CancelMakeUpInput): Promise<void>;
}

export class ProgramService {
  constructor(private readonly repository: ProgramRepository) {}

  async getActiveProgram(userId: UserId) {
    return this.repository.getActiveProgram(uuidSchema.parse(userId));
  }

  async setGateCleared(input: unknown) {
    return this.repository.setGateCleared(setGateClearedSchema.parse(input));
  }

  async listKneeChecks(userId: UserId, startDate: IsoDate, endDate: IsoDate) {
    return this.repository.listKneeChecks(userId, startDate, endDate);
  }

  async saveKneeCheck(input: unknown) {
    return this.repository.saveKneeCheck(saveKneeCheckSchema.parse(input));
  }

  async saveSoreness(input: unknown) {
    return this.repository.saveSoreness(saveSorenessSchema.parse(input));
  }

  async saveColdPlunge(input: unknown) {
    return this.repository.saveColdPlunge(saveColdPlungeSchema.parse(input));
  }

  async listCheckoffs(userId: UserId, startDate: IsoDate, endDate: IsoDate) {
    return this.repository.listCheckoffs(userId, startDate, endDate);
  }

  async setCheckoff(input: unknown) {
    return this.repository.setCheckoff(setCheckoffSchema.parse(input));
  }

  async listOutcomes(userId: UserId, startDate: IsoDate, endDate: IsoDate) {
    return this.repository.listOutcomes(userId, startDate, endDate);
  }

  async saveOutcome(input: unknown) {
    return this.repository.saveOutcome(saveOutcomeSchema.parse(input));
  }

  async clearOutcome(input: unknown) {
    return this.repository.clearOutcome(clearOutcomeSchema.parse(input));
  }

  async listSettings(userId: UserId) {
    return this.repository.listSettings(userId);
  }

  async updateSetting(input: unknown) {
    return this.repository.updateSetting(updateSettingSchema.parse(input));
  }

  async listWeeklyCheckins(
    userId: UserId,
    fromWeekStart: IsoDate,
    toWeekStart: IsoDate,
  ) {
    return this.repository.listWeeklyCheckins(
      userId,
      fromWeekStart,
      toWeekStart,
    );
  }

  async saveWeeklyCheckin(input: unknown) {
    return this.repository.saveWeeklyCheckin(
      saveWeeklyCheckinSchema.parse(input),
    );
  }

  async listKneeTests(userId: UserId, startDate: IsoDate, endDate: IsoDate) {
    return this.repository.listKneeTests(userId, startDate, endDate);
  }

  async replaceKneeTests(input: unknown) {
    return this.repository.replaceKneeTests(
      replaceKneeTestsSchema.parse(input),
    );
  }

  async listMakeUps(userId: UserId, startDate: IsoDate, endDate: IsoDate) {
    return this.repository.listMakeUps(userId, startDate, endDate);
  }

  async saveMakeUp(input: unknown) {
    return this.repository.saveMakeUp(saveMakeUpSchema.parse(input));
  }

  async cancelMakeUp(input: unknown) {
    return this.repository.cancelMakeUp(cancelMakeUpSchema.parse(input));
  }

  async listFitnessTests(userId: UserId, startDate: IsoDate, endDate: IsoDate) {
    return this.repository.listFitnessTests(userId, startDate, endDate);
  }

  async saveFitnessTests(input: unknown) {
    return this.repository.saveFitnessTests(
      saveFitnessTestsSchema.parse(input),
    );
  }
}
