import { CardioSessionService } from "@fitness-app/application";
import type {
  CardioSessionKind,
  EntityId,
  ImportBatch,
  IntegrationConnection,
  SyncJobRunTriggerType,
  UserId,
} from "@fitness-app/domain";
import type {
  ImportBatchStore,
  IntegrationConnectionStore,
  RawImportEventStore,
  SyncJobRunStore,
} from "./shared-types";

export type AppleHealthWorkoutPayload = {
  workout_id: string;
  workout_type: string;
  session_kind?: CardioSessionKind;
  start: string; // ISO datetime
  end?: string; // ISO datetime
  duration_minutes?: number;
  avg_heart_rate?: number;
  max_heart_rate?: number;
  distance_meters?: number;
  source_name?: string;
  /**
   * Minutes inside the Zone 2 band: by power when the ride has it, else by
   * per-interval workout heart rate.
   */
  zone2_minutes?: number;
  /** Average power in watts from the ride's power samples (Peloton). */
  avg_power_watts?: number;
  /** Best rolling 5 and 20 minute average power, watts. */
  best_5min_watts?: number;
  best_20min_watts?: number;
  /** Median heart rate in the Zone 2 power band after the warm-up. */
  zone2_heart_rate?: number;
  /** Minutes at or above 85% of max heart rate. */
  hard_minutes?: number;
  /** VO2 rides: average watts of each work interval, in order. */
  interval_outputs?: number[];
  /** VO2 rides: "4 x 3 min work / 3 min recovery". */
  interval_structure?: string;
  /** Apple Health sources of the heart rate and power samples (diagnostic). */
  heart_rate_sources?: string[];
  power_sources?: string[];
  /**
   * VO2 rides: heart rate 60 and 120 s after the last work interval ends,
   * from the per-minute series (about +/-1 min and 5-15 bpm at Minutes
   * grouping).
   */
  hr_plus_1min?: number;
  hr_plus_2min?: number;
};

function roundedOrNull(value: number | undefined): number | null {
  return value != null ? Math.round(value) : null;
}

export type SyncAppleHealthWorkoutsInput = {
  userId: UserId;
  triggerType: SyncJobRunTriggerType;
  items: AppleHealthWorkoutPayload[];
};

export type SyncAppleHealthWorkoutsResult = {
  connection: IntegrationConnection;
  syncJobRunId: EntityId;
  importBatchId: EntityId;
  rawItemCount: number;
  processedItemCount: number;
  failedItemCount: number;
  /** Incoming workouts dropped because a higher-priority provider already had them (TD-019). */
  skippedCrossProviderCount: number;
  /** Stored workouts archived because Apple Health outranked their source (TD-019). */
  supersededCrossProviderCount: number;
  /**
   * The live cardio session each workout landed on (its own row, or the
   * higher-priority row it was skipped in favour of), by workout_id. Used to
   * attach the ride's sample series.
   */
  sessionIdsByWorkoutId: Record<string, EntityId>;
};

function toError(error: unknown) {
  if (error instanceof Error) {
    return error;
  }

  return new Error("Unexpected sync error.");
}

function dedupeKey(userId: UserId) {
  return `apple_health:${userId}:workout_sync`;
}

function toIsoDate(value: string): string {
  return value.slice(0, 10);
}

function durationMinutesOf(payload: AppleHealthWorkoutPayload): number | null {
  if (payload.duration_minutes != null) {
    return Math.round(payload.duration_minutes);
  }

  if (payload.end) {
    const startMs = new Date(payload.start).getTime();
    const endMs = new Date(payload.end).getTime();
    if (
      Number.isFinite(startMs) &&
      Number.isFinite(endMs) &&
      endMs >= startMs
    ) {
      return Math.round((endMs - startMs) / 60000);
    }
  }

  return null;
}

export class AppleHealthWorkoutSyncOrchestrator {
  constructor(
    private readonly cardioService: CardioSessionService,
    private readonly connectionStore: IntegrationConnectionStore,
    private readonly syncJobRunStore: SyncJobRunStore,
    private readonly importBatchStore: ImportBatchStore,
    private readonly rawImportEventStore: RawImportEventStore,
  ) {}

  async syncWorkouts(
    input: SyncAppleHealthWorkoutsInput,
  ): Promise<SyncAppleHealthWorkoutsResult> {
    let connection = await this.connectionStore.getByUserAndProvider(
      input.userId,
      "apple_health",
    );

    if (!connection) {
      connection = await this.connectionStore.saveConnection({
        userId: input.userId,
        provider: "apple_health",
        accountLabel: "Apple Health",
        providerUserId: null,
        scopes: [],
        capabilities: ["workouts"],
        metadata: { autoCreated: true },
        status: "active",
      });
    }

    const syncRun = await this.syncJobRunStore.create({
      userId: input.userId,
      integrationConnectionId: connection.id,
      jobType: "apple_health_workout_sync",
      triggerType: input.triggerType,
      dedupeKey: dedupeKey(input.userId),
      payload: {
        provider: "apple_health",
        itemCount: input.items.length,
      },
    });

    let importBatch: ImportBatch | null = null;
    let rawItemCount = 0;
    let processedItemCount = 0;
    let failedItemCount = 0;
    let skippedCrossProviderCount = 0;
    let supersededCrossProviderCount = 0;
    const sessionIdsByWorkoutId: Record<string, EntityId> = {};

    try {
      await this.syncJobRunStore.markRunning(syncRun.id);

      importBatch = await this.importBatchStore.create({
        userId: input.userId,
        integrationConnectionId: connection.id,
        provider: "apple_health",
        batchType: "workout",
        providerCursor: null,
        metadata: {
          itemCount: input.items.length,
        },
      });
      const currentImportBatch = importBatch;

      await this.importBatchStore.markProcessing(currentImportBatch.id);

      rawItemCount = input.items.length;

      const storedRawEvents = await this.rawImportEventStore.createMany(
        input.items.map((item) => ({
          userId: input.userId,
          importBatchId: currentImportBatch.id,
          integrationConnectionId: connection.id,
          provider: "apple_health" as const,
          providerEventType: "workout",
          providerExternalId: item.workout_id,
          eventOccurredAt: item.start,
          payload: item as unknown as Record<string, unknown>,
        })),
      );

      for (const event of storedRawEvents) {
        try {
          const payload = event.payload as AppleHealthWorkoutPayload;

          const { session, crossProvider } =
            await this.cardioService.upsertImported(input.userId, {
              sessionDate: toIsoDate(payload.start),
              startedAt: payload.start,
              endedAt: payload.end ?? null,
              sessionKind: payload.session_kind ?? "zone2",
              plannedVsCompleted: "completed",
              durationMinutes: durationMinutesOf(payload),
              ...(payload.zone2_minutes != null
                ? {
                    zone2Minutes: Math.min(
                      Math.round(payload.zone2_minutes),
                      durationMinutesOf(payload) ?? payload.zone2_minutes,
                    ),
                  }
                : {}),
              avgHeartRate:
                payload.avg_heart_rate != null
                  ? Math.round(payload.avg_heart_rate)
                  : null,
              maxHeartRate:
                payload.max_heart_rate != null
                  ? Math.round(payload.max_heart_rate)
                  : null,
              distanceMeters: payload.distance_meters ?? null,
              avgOutput: roundedOrNull(payload.avg_power_watts),
              best5MinWatts: roundedOrNull(payload.best_5min_watts),
              best20MinWatts: roundedOrNull(payload.best_20min_watts),
              zone2HeartRate: roundedOrNull(payload.zone2_heart_rate),
              ...(payload.hr_plus_1min != null
                ? { hrPlus1Min: Math.round(payload.hr_plus_1min) }
                : {}),
              ...(payload.hr_plus_2min != null
                ? { hrPlus2Min: Math.round(payload.hr_plus_2min) }
                : {}),
              ...(payload.hard_minutes != null
                ? {
                    hardMinutes: Math.min(
                      Math.round(payload.hard_minutes),
                      durationMinutesOf(payload) ?? payload.hard_minutes,
                    ),
                  }
                : {}),
              ...(payload.interval_outputs?.length
                ? {
                    intervalOutputs: payload.interval_outputs.map((w) =>
                      Math.round(w),
                    ),
                  }
                : {}),
              // A VO2 ride tagged from heart rate has a structure but no
              // outputs; it keeps the structure too.
              ...(payload.interval_structure
                ? { intervalStructure: payload.interval_structure }
                : {}),
              sportType: payload.workout_type,
              notes: payload.source_name
                ? `Synced via Apple Health (${payload.source_name})`
                : "Synced via Apple Health",
              source: {
                sourceType: "imported",
                sourceProvider: "apple_health",
                sourceExternalId: payload.workout_id,
                importBatchId: currentImportBatch.id,
                rawImportEventId: event.id,
              },
            });

          // A cross-provider duplicate (TD-019). Apple Health sits lowest in
          // the cardio source priority, so a ride that also reached the app
          // via Peloton direct sync or the Strava relay lands here and is
          // dropped rather than double-counted.
          if (session.deletedAt == null) {
            sessionIdsByWorkoutId[payload.workout_id] = session.id;
          }

          if (crossProvider?.outcome === "skip_incoming") {
            skippedCrossProviderCount += 1;
            await this.rawImportEventStore.markSkipped(event.id);
            continue;
          }

          if (crossProvider?.outcome === "supersede_existing") {
            supersededCrossProviderCount += 1;
          }

          processedItemCount += 1;

          await this.rawImportEventStore.markMapped(event.id, {
            canonicalTargetTable: "cardio_sessions",
            canonicalTargetId: session.id,
          });
        } catch (error) {
          failedItemCount += 1;
          await this.rawImportEventStore.markFailed(
            event.id,
            toError(error).message,
          );
        }
      }

      await this.importBatchStore.markProcessed(currentImportBatch.id, {
        nextCursor: null,
        rawItemCount,
        processedItemCount,
        failedItemCount,
        metadata: { itemCount: input.items.length },
      });

      const updatedConnection = await this.connectionStore.recordSyncSuccess({
        id: connection.id,
        lastSyncedAt: new Date().toISOString(),
        lastCursor: null,
        lastSuccessfulBatchId: currentImportBatch.id,
      });

      await this.syncJobRunStore.markSucceeded(syncRun.id, {
        importBatchId: currentImportBatch.id,
        rawItemCount,
        processedItemCount,
        failedItemCount,
        skippedCrossProviderCount,
        supersededCrossProviderCount,
      });

      return {
        connection: updatedConnection,
        syncJobRunId: syncRun.id,
        importBatchId: currentImportBatch.id,
        rawItemCount,
        processedItemCount,
        failedItemCount,
        skippedCrossProviderCount,
        supersededCrossProviderCount,
        sessionIdsByWorkoutId,
      };
    } catch (error) {
      const syncError = toError(error);

      if (importBatch) {
        await this.importBatchStore.markFailed(
          importBatch.id,
          syncError.message,
          {
            rawItemCount,
            processedItemCount,
            failedItemCount,
          },
        );
      }

      await this.connectionStore.recordSyncFailure({
        id: connection.id,
        errorCode: "sync_failed",
        errorMessage: syncError.message,
      });

      await this.syncJobRunStore.markFailed(syncRun.id, {
        code: "sync_failed",
        message: syncError.message,
      });

      throw syncError;
    }
  }
}
