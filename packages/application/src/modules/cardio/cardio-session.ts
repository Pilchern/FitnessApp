import type {
  CardioSession,
  CardioSessionCompletion,
  CardioSessionKind,
  EntityId,
  UserId,
} from "@fitness-app/domain";
import { z } from "zod";
import {
  dateRangeQuerySchema,
  defaultManualSource,
  ensureAtLeastOneDefined,
  isoDateSchema,
  isoDateTimeSchema,
  manualOrImportedRecordSourceSchema,
  optionalTrimmedStringSchema,
  uuidSchema,
} from "../../shared/primitives";
import {
  type CrossProviderDecision,
  decideCardioCrossProvider,
  findSameProviderCardioTwin,
} from "../integrations/cross-provider-dedup";

/**
 * Shifts a `YYYY-MM-DD` string by whole days. Anchored at midday UTC so a
 * daylight-saving transition can't push the result onto the wrong date.
 */
function shiftIsoDate(isoDate: string, days: number): string {
  const anchored = new Date(`${isoDate}T12:00:00.000Z`);
  anchored.setUTCDate(anchored.getUTCDate() + days);
  return anchored.toISOString().slice(0, 10);
}

/**
 * Measured fields a re-pushed import may refresh: power, the power-derived
 * markers, and Zone 2 minutes. A Zone 2 or VO2 ride without interval
 * outputs (e.g. set to VO2 by hand with the watts left blank) takes the VO2
 * kind and the outputs a re-push found; outputs already on the row (typed
 * in, or from an earlier push) are never replaced.
 * Zone 2 measured by power is never replaced by a heart rate value, so a
 * Watch copy without power can't undo what the Peloton copy recorded.
 */
type MeasuredRideFields = {
  avgOutput?: number;
  zone2Minutes?: number;
  best5MinWatts?: number | null;
  best20MinWatts?: number | null;
  zone2HeartRate?: number | null;
  sessionKind?: "vo2" | "tempo";
  intervalOutputs?: number[];
  intervalStructure?: string | null;
  hardMinutes?: number;
  hrPlus1Min?: number;
  hrPlus2Min?: number;
};

const POWER_DERIVED_FIELDS = [
  "best5MinWatts",
  "best20MinWatts",
  "zone2HeartRate",
] as const;

function measuredRidePatch(
  existing: CardioSession,
  incoming: {
    avgOutput?: number | null;
    zone2Minutes?: number | null;
    best5MinWatts?: number | null;
    best20MinWatts?: number | null;
    zone2HeartRate?: number | null;
    sessionKind?: string;
    intervalOutputs?: number[] | null;
    intervalStructure?: string | null;
    hardMinutes?: number | null;
    hrPlus1Min?: number | null;
    hrPlus2Min?: number | null;
  },
): MeasuredRideFields | null {
  const patch: MeasuredRideFields = {};
  const avgOutput = incoming.avgOutput;
  const incomingHasPower = avgOutput != null;
  // The power copy is authoritative for the power markers, so a value it no
  // longer reports (e.g. under a new band) is cleared rather than left stale.
  if (incomingHasPower) {
    for (const field of POWER_DERIVED_FIELDS) {
      const value = incoming[field] ?? null;
      if (value !== existing[field]) patch[field] = value;
    }
  }
  if (avgOutput != null && avgOutput !== existing.avgOutput) {
    patch.avgOutput = avgOutput;
  }
  if (
    incoming.zone2Minutes != null &&
    incoming.zone2Minutes !== existing.zone2Minutes &&
    (incomingHasPower || existing.avgOutput == null)
  ) {
    patch.zone2Minutes = incoming.zone2Minutes;
  }
  if (
    incoming.sessionKind === "vo2" &&
    incoming.intervalOutputs?.length &&
    (existing.sessionKind === "zone2" || existing.sessionKind === "vo2") &&
    !existing.intervalOutputs?.length
  ) {
    if (existing.sessionKind !== "vo2") patch.sessionKind = "vo2";
    patch.intervalOutputs = incoming.intervalOutputs;
    patch.intervalStructure =
      existing.intervalStructure ?? incoming.intervalStructure ?? null;
  }
  // A planned VO2 day's ride without power, tagged VO2 from heart rate
  // (minutes at or above 85% of max): a Zone 2 row from an earlier push
  // takes the kind and structure; outputs stay empty (no power to measure).
  if (
    incoming.sessionKind === "vo2" &&
    !incoming.intervalOutputs?.length &&
    existing.sessionKind === "zone2" &&
    !existing.intervalOutputs?.length
  ) {
    patch.sessionKind = "vo2";
    patch.intervalStructure =
      existing.intervalStructure ?? incoming.intervalStructure ?? null;
  }
  // Heart rate recovery fills in only where none is recorded (typed in by
  // hand wins over the per-minute estimate). The one exception: when this
  // push is the one that brings the power-detected reps, its recovery is
  // timed from the last rep's real end, so it replaces the earlier estimate
  // a synced copy without power made from heart rate alone.
  const powerTimed =
    patch.intervalOutputs != null && existing.source.sourceType === "imported";
  if (
    incoming.hrPlus1Min != null &&
    incoming.hrPlus1Min !== existing.hrPlus1Min &&
    (existing.hrPlus1Min == null || powerTimed)
  ) {
    patch.hrPlus1Min = incoming.hrPlus1Min;
  }
  if (
    incoming.hrPlus2Min != null &&
    incoming.hrPlus2Min !== existing.hrPlus2Min &&
    (existing.hrPlus2Min == null || powerTimed)
  ) {
    patch.hrPlus2Min = incoming.hrPlus2Min;
  }
  // Program v2.23: a planned tempo day's ride synced as Zone 2 earlier
  // becomes tempo; hard minutes fill in from the heart rate series.
  if (
    incoming.sessionKind === "tempo" &&
    existing.sessionKind === "zone2" &&
    !existing.intervalOutputs?.length
  ) {
    patch.sessionKind = "tempo";
  }
  if (
    incoming.hardMinutes != null &&
    incoming.hardMinutes !== (existing.hardMinutes ?? null)
  ) {
    patch.hardMinutes = incoming.hardMinutes;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * What a twin copy without power may add to the stored row: only what the
 * row is missing. Heart rate recovery, the VO2 or tempo kind a planned day
 * earns from heart rate, and hard or Zone 2 minutes fill in when empty;
 * nothing measured is replaced, so two copies can't overwrite each other on
 * every re-push.
 */
function noPowerTwinPatch(
  existing: CardioSession,
  incoming: Parameters<typeof measuredRidePatch>[1],
): MeasuredRideFields {
  const patch = measuredRidePatch(existing, incoming);
  if (!patch) return {};
  const fill: MeasuredRideFields = {};
  if (patch.sessionKind) {
    fill.sessionKind = patch.sessionKind;
    if (patch.intervalStructure !== undefined) {
      fill.intervalStructure = patch.intervalStructure;
    }
  }
  if (patch.hrPlus1Min != null) fill.hrPlus1Min = patch.hrPlus1Min;
  if (patch.hrPlus2Min != null) fill.hrPlus2Min = patch.hrPlus2Min;
  if (patch.hardMinutes != null && existing.hardMinutes == null) {
    fill.hardMinutes = patch.hardMinutes;
  }
  if (patch.zone2Minutes != null && existing.zone2Minutes == null) {
    fill.zone2Minutes = patch.zone2Minutes;
  }
  return fill;
}

const cardioSessionKindSchema = z.enum([
  "zone2",
  "vo2",
  "recovery",
  "other",
  "tempo",
]);
const cardioSessionCompletionSchema = z.enum([
  "planned",
  "completed",
  "partial",
  "skipped",
]);

const cardioSessionFields = {
  trainingTemplateId: uuidSchema.nullable().optional(),
  sessionDate: isoDateSchema,
  startedAt: isoDateTimeSchema.nullable().optional(),
  endedAt: isoDateTimeSchema.nullable().optional(),
  sessionKind: cardioSessionKindSchema,
  plannedVsCompleted: cardioSessionCompletionSchema.default("completed"),
  durationMinutes: z.number().int().min(0).nullable().optional(),
  zone2Minutes: z.number().int().min(0).nullable().optional(),
  // Upper bound is a data-entry sanity check (well above any real human heart
  // rate, including extreme training outliers), not a physiological limit.
  avgHeartRate: z.number().int().min(0).max(250).nullable().optional(),
  maxHeartRate: z.number().int().min(0).max(250).nullable().optional(),
  avgOutput: z.number().nonnegative().nullable().optional(),
  totalOutputKj: z.number().min(0).max(5000).nullable().optional(),
  intervalOutputs: z
    .array(z.number().int().min(0).max(2000))
    .max(8)
    .nullable()
    .optional(),
  runMinutes: z.number().min(0).max(600).nullable().optional(),
  walkMinutes: z.number().min(0).max(600).nullable().optional(),
  best5MinWatts: z.number().int().min(0).max(2000).nullable().optional(),
  best20MinWatts: z.number().int().min(0).max(2000).nullable().optional(),
  zone2HeartRate: z.number().int().min(20).max(250).nullable().optional(),
  cadenceMin: z.number().int().min(0).nullable().optional(),
  cadenceMax: z.number().int().min(0).nullable().optional(),
  resistanceMin: z.number().nonnegative().nullable().optional(),
  resistanceMax: z.number().nonnegative().nullable().optional(),
  intervalStructure: optionalTrimmedStringSchema,
  rpe: z.number().min(1).max(10).nullable().optional(),
  hrPlus1Min: z.number().int().min(30).max(230).nullable().optional(),
  hardMinutes: z.number().int().min(0).max(600).nullable().optional(),
  hrPlus2Min: z.number().int().min(30).max(230).nullable().optional(),
  nasalOnly: z.boolean().nullable().optional(),
  nasalMinutes: z.number().int().min(0).max(600).nullable().optional(),
  distanceMeters: z.number().nonnegative().nullable().optional(),
  notes: optionalTrimmedStringSchema,
  source: manualOrImportedRecordSourceSchema.default(defaultManualSource),
} satisfies z.ZodRawShape;

function withCardioSessionRules<T extends z.ZodTypeAny>(schema: T) {
  return schema
    .refine(
      (value: z.infer<T>) =>
        !value.startedAt ||
        !value.endedAt ||
        new Date(value.startedAt).getTime() <=
          new Date(value.endedAt).getTime(),
      {
        message: "endedAt must be after startedAt",
        path: ["endedAt"],
      },
    )
    .refine(
      (value: z.infer<T>) =>
        value.durationMinutes == null ||
        value.zone2Minutes == null ||
        value.zone2Minutes <= value.durationMinutes,
      {
        message: "zone2Minutes cannot exceed durationMinutes",
        path: ["zone2Minutes"],
      },
    )
    .refine(
      (value: z.infer<T>) =>
        value.cadenceMin == null ||
        value.cadenceMax == null ||
        value.cadenceMin <= value.cadenceMax,
      {
        message: "cadenceMin cannot exceed cadenceMax",
        path: ["cadenceMax"],
      },
    )
    .refine(
      (value: z.infer<T>) =>
        value.resistanceMin == null ||
        value.resistanceMax == null ||
        value.resistanceMin <= value.resistanceMax,
      {
        message: "resistanceMin cannot exceed resistanceMax",
        path: ["resistanceMax"],
      },
    );
}

export const createCardioSessionSchema = withCardioSessionRules(
  z.object({
    userId: uuidSchema,
    ...cardioSessionFields,
    sportType: z.string().nullable().optional(),
  }),
);

export const updateCardioSessionSchema = withCardioSessionRules(
  z
    .object({
      id: uuidSchema,
      userId: uuidSchema,
      trainingTemplateId: uuidSchema.nullable().optional(),
      sessionDate: isoDateSchema.optional(),
      startedAt: isoDateTimeSchema.nullable().optional(),
      endedAt: isoDateTimeSchema.nullable().optional(),
      sessionKind: cardioSessionKindSchema.optional(),
      plannedVsCompleted: cardioSessionCompletionSchema.optional(),
      durationMinutes: z.number().int().min(0).nullable().optional(),
      zone2Minutes: z.number().int().min(0).nullable().optional(),
      avgHeartRate: z.number().int().min(0).max(250).nullable().optional(),
      maxHeartRate: z.number().int().min(0).max(250).nullable().optional(),
      avgOutput: z.number().nonnegative().nullable().optional(),
      totalOutputKj: z.number().min(0).max(5000).nullable().optional(),
      intervalOutputs: z
        .array(z.number().int().min(0).max(2000))
        .max(8)
        .nullable()
        .optional(),
      runMinutes: z.number().min(0).max(600).nullable().optional(),
      walkMinutes: z.number().min(0).max(600).nullable().optional(),
      best5MinWatts: z.number().int().min(0).max(2000).nullable().optional(),
      best20MinWatts: z.number().int().min(0).max(2000).nullable().optional(),
      zone2HeartRate: z.number().int().min(20).max(250).nullable().optional(),
      cadenceMin: z.number().int().min(0).nullable().optional(),
      cadenceMax: z.number().int().min(0).nullable().optional(),
      resistanceMin: z.number().nonnegative().nullable().optional(),
      resistanceMax: z.number().nonnegative().nullable().optional(),
      intervalStructure: optionalTrimmedStringSchema,
      rpe: z.number().min(1).max(10).nullable().optional(),
      hrPlus1Min: z.number().int().min(30).max(230).nullable().optional(),
      hardMinutes: z.number().int().min(0).max(600).nullable().optional(),
      hrPlus2Min: z.number().int().min(30).max(230).nullable().optional(),
      nasalOnly: z.boolean().nullable().optional(),
      nasalMinutes: z.number().int().min(0).max(600).nullable().optional(),
      distanceMeters: z.number().nonnegative().nullable().optional(),
      notes: optionalTrimmedStringSchema,
      source: manualOrImportedRecordSourceSchema.optional(),
    })
    .refine(
      (value) =>
        ensureAtLeastOneDefined(value, [
          "trainingTemplateId",
          "sessionDate",
          "startedAt",
          "endedAt",
          "sessionKind",
          "plannedVsCompleted",
          "durationMinutes",
          "zone2Minutes",
          "avgHeartRate",
          "maxHeartRate",
          "avgOutput",
          "totalOutputKj",
          "intervalOutputs",
          "runMinutes",
          "walkMinutes",
          "best5MinWatts",
          "best20MinWatts",
          "zone2HeartRate",
          "cadenceMin",
          "cadenceMax",
          "resistanceMin",
          "resistanceMax",
          "intervalStructure",
          "rpe",
          "hrPlus1Min",
          "hardMinutes",
          "hrPlus2Min",
          "nasalOnly",
          "nasalMinutes",
          "distanceMeters",
          "notes",
          "source",
        ]),
      {
        message: "At least one field must be provided for update",
      },
    ),
);

export const cardioSessionDateRangeQuerySchema = dateRangeQuerySchema;

export type CreateCardioSessionInput = z.infer<
  typeof createCardioSessionSchema
>;
export type UpdateCardioSessionInput = z.infer<
  typeof updateCardioSessionSchema
>;
export type CardioSessionDateRangeQuery = z.infer<
  typeof cardioSessionDateRangeQuerySchema
>;

export type CardioSessionListItemDto = {
  id: EntityId;
  sessionDate: string;
  sessionKind: CardioSessionKind;
  plannedVsCompleted: CardioSessionCompletion;
  durationMinutes: number | null;
  avgHeartRate: number | null;
  notes: string | null;
};

export interface CardioSessionRepository {
  create(input: CreateCardioSessionInput): Promise<CardioSession>;
  update(input: UpdateCardioSessionInput): Promise<CardioSession>;
  archive(userId: UserId, id: EntityId): Promise<void>;
  findById(userId: UserId, id: EntityId): Promise<CardioSession | null>;
  findByExternalId(
    userId: UserId,
    sourceProvider: string,
    sourceExternalId: string,
  ): Promise<CardioSession | null>;
  /**
   * Same lookup as `findByExternalId`, but for soft-deleted rows only.
   *
   * Needed because `cardio_sessions_external_id_dedup_idx` is NOT predicated
   * on `deleted_at is null` (unlike its sibling
   * `cardio_sessions_provider_external_unique_idx`), so a tombstone still
   * occupies its slot in that index. Without this check, re-importing an
   * external id that cross-provider dedup previously archived would fall
   * through to `create` and hit a unique-constraint violation on every sync.
   */
  findArchivedByExternalId(
    userId: UserId,
    sourceProvider: string,
    sourceExternalId: string,
  ): Promise<CardioSession | null>;
  listByDateRange(query: CardioSessionDateRangeQuery): Promise<CardioSession[]>;
}

export class CardioSessionService {
  constructor(private readonly repository: CardioSessionRepository) {}

  async create(input: unknown) {
    return this.repository.create(createCardioSessionSchema.parse(input));
  }

  async update(input: unknown) {
    return this.repository.update(updateCardioSessionSchema.parse(input));
  }

  async archive(userId: string, id: string) {
    return this.repository.archive(userId, id);
  }

  async getById(userId: string, id: string) {
    return this.repository.findById(userId, id);
  }

  async listByDateRange(input: unknown) {
    return this.repository.listByDateRange(
      cardioSessionDateRangeQuerySchema.parse(input),
    );
  }

  /**
   * Inserts an imported cardio session, skipping it when the same real-world
   * workout is already stored.
   *
   * Three checks run, in order:
   *
   * 1. **Same provider** — a row with the same
   *    `(userId, sourceProvider, sourceExternalId)` is a straight re-import;
   *    the existing row is returned untouched.
   * 2. **Same-provider twin** — Apple Health can hold one ride under two
   *    ids (one per writing app). A near-identical start and duration on the
   *    same provider keeps the stored row. See `findSameProviderCardioTwin`.
   * 3. **Cross-provider (TD-019)** — the same ride can arrive from two
   *    different providers with different external ids, so neither the unique
   *    index nor check 1 catches it. Every session already stored for that
   *    calendar day is compared against the incoming one; on a match the
   *    higher-priority source wins. See `cross-provider-dedup.ts` for the
   *    matching rules and the priority order.
   *
   * When the incoming session wins, the superseded row is archived — a soft
   * delete, so nothing is unrecoverable if the heuristic ever gets it wrong.
   */
  async upsertImported(
    userId: string,
    session: Omit<CreateCardioSessionInput, "userId">,
  ): Promise<{
    created: boolean;
    session: CardioSession;
    crossProvider?: CrossProviderDecision;
  }> {
    const source = session.source as
      | { sourceProvider?: string; sourceExternalId?: string }
      | undefined;
    const sourceProvider = source?.sourceProvider ?? null;
    const sourceExternalId = source?.sourceExternalId ?? null;

    if (sourceProvider && sourceExternalId) {
      const existing = await this.repository.findByExternalId(
        userId,
        sourceProvider,
        sourceExternalId,
      );
      if (existing) {
        // Apple Health re-posts the last week of rides, so a re-push can carry
        // measured Zone 2 or power the first import lacked, or a value from a
        // changed band. Refresh just those; everything else stays as stored.
        const patch = measuredRidePatch(existing, session);
        if (patch) {
          const updated = await this.update({
            id: existing.id,
            userId,
            ...patch,
          });
          return { created: false, session: updated };
        }
        return { created: false, session: existing };
      }

      // A tombstone for this external id still occupies a slot in
      // `cardio_sessions_external_id_dedup_idx`, which has no `deleted_at`
      // predicate. Falling through to `create` here would violate that
      // constraint on every sync, forever. Returning the tombstone also
      // preserves the user's intent when they deleted the row themselves,
      // matching how the body-metric repository already behaves.
      const archived = await this.repository.findArchivedByExternalId(
        userId,
        sourceProvider,
        sourceExternalId,
      );
      if (archived) {
        return { created: false, session: archived };
      }
    }

    const parsed = createCardioSessionSchema.parse({ userId, ...session });

    // Deliberately +/- one day rather than the session's own date. The three
    // cardio importers derive sessionDate in different timezones (Strava and
    // Peloton from UTC, the Apple Health bridge from a local timestamp), so
    // the same ride can be filed under two adjacent dates -- and a workout
    // that straddles midnight lands on two dates for any single provider.
    // Matching then happens on `startedAt`, which is an absolute instant.
    const nearbyExisting = await this.repository.listByDateRange({
      userId,
      startDate: shiftIsoDate(parsed.sessionDate, -1),
      endDate: shiftIsoDate(parsed.sessionDate, 1),
    });
    const incoming = {
      sessionDate: parsed.sessionDate,
      startedAt: parsed.startedAt ?? null,
      durationMinutes: parsed.durationMinutes ?? null,
      sportType: parsed.sportType ?? null,
      source: parsed.source,
    };

    // Same ride, same provider, new external id (Apple Health keeps one
    // workout per writing app). Keep the stored row; borrow the distance it
    // lacks, and take power, Zone 2 and the power markers from the copy that
    // has power (refreshed on every re-push, so a changed band recomputes).
    const twin = findSameProviderCardioTwin(incoming, nearbyExisting);
    if (twin) {
      const patch = {
        ...(twin.distanceMeters == null && parsed.distanceMeters != null
          ? { distanceMeters: parsed.distanceMeters }
          : {}),
        ...(parsed.avgOutput != null
          ? measuredRidePatch(twin, parsed)
          : noPowerTwinPatch(twin, parsed)),
      };
      if (Object.keys(patch).length > 0) {
        const updated = await this.update({ id: twin.id, userId, ...patch });
        return { created: false, session: updated };
      }
      return { created: false, session: twin };
    }

    const decision = decideCardioCrossProvider(incoming, nearbyExisting);

    if (decision.outcome === "skip_incoming") {
      const winner = nearbyExisting.find(
        (candidate) => candidate.id === decision.duplicateOf,
      );
      // `duplicateOf` always names a member of the list the decision was made
      // from, so this fallback is unreachable in practice — it exists so a
      // future refactor of the lookup can't turn a miss into a crash.
      if (winner) {
        return { created: false, session: winner, crossProvider: decision };
      }
    }

    const created = await this.repository.create(parsed);

    if (decision.outcome === "supersede_existing") {
      await this.repository.archive(userId, decision.duplicateOf);
    }

    return { created: true, session: created, crossProvider: decision };
  }

  async listListItemsByDateRange(
    input: unknown,
  ): Promise<CardioSessionListItemDto[]> {
    const sessions = await this.listByDateRange(input);

    return sessions.map((session) => ({
      id: session.id,
      sessionDate: session.sessionDate,
      sessionKind: session.sessionKind,
      plannedVsCompleted: session.plannedVsCompleted,
      durationMinutes: session.durationMinutes,
      avgHeartRate: session.avgHeartRate,
      notes: session.notes,
    }));
  }
}
