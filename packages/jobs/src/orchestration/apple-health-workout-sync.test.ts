import { describe, expect, it, vi } from "vitest";
import type { IntegrationConnection } from "@fitness-app/domain";
import { AppleHealthWorkoutSyncOrchestrator } from "./apple-health-workout-sync";

function createConnection(): IntegrationConnection {
  return {
    id: "00000000-0000-0000-0000-000000000030",
    userId: "00000000-0000-0000-0000-000000000001",
    provider: "apple_health",
    status: "active",
    accountLabel: "Apple Health",
    providerUserId: null,
    scopes: [],
    capabilities: ["workouts"],
    lastSyncedAt: null,
    lastCursor: null,
    lastSuccessfulBatchId: null,
    lastError: null,
    lastFailedAt: null,
    lastFailureCode: null,
    lastFailureMessage: null,
    metadata: { autoCreated: true },
    connectedAt: null,
    disconnectedAt: null,
    createdAt: "2026-07-25T00:00:00.000Z",
    updatedAt: "2026-07-25T00:00:00.000Z",
    deletedAt: null,
  };
}

function createStores(connection: IntegrationConnection) {
  const connectionStore = {
    getByUserAndProvider: vi.fn().mockResolvedValue(connection),
    saveConnection: vi.fn().mockResolvedValue(connection),
    recordSyncSuccess: vi.fn().mockResolvedValue(connection),
    recordSyncFailure: vi.fn().mockResolvedValue(connection),
    disconnect: vi.fn(),
  };
  const syncJobRunStore = {
    create: vi.fn().mockResolvedValue({ id: "run-1" }),
    markRunning: vi.fn(),
    markSucceeded: vi.fn(),
    markFailed: vi.fn(),
  };
  const importBatchStore = {
    create: vi.fn().mockResolvedValue({ id: "batch-1" }),
    markProcessing: vi.fn(),
    markProcessed: vi.fn(),
    markFailed: vi.fn(),
  };

  return { connectionStore, syncJobRunStore, importBatchStore };
}

describe("AppleHealthWorkoutSyncOrchestrator", () => {
  it("maps a workout payload into a cardio session via upsertImported", async () => {
    const connection = createConnection();
    const { connectionStore, syncJobRunStore, importBatchStore } =
      createStores(connection);

    const rawImportEventStore = {
      createMany: vi.fn().mockResolvedValue([
        {
          id: "raw-1",
          providerExternalId: "workout-abc",
          eventOccurredAt: "2026-07-25T14:00:00Z",
          payload: {
            workout_id: "workout-abc",
            workout_type: "Cycling",
            start: "2026-07-25T14:00:00Z",
            end: "2026-07-25T14:45:00Z",
            avg_heart_rate: 142.4,
            max_heart_rate: 168,
            distance_meters: 18000,
            source_name: "Peloton",
          },
        },
      ]),
      markMapped: vi.fn(),
      markSkipped: vi.fn(),
      markFailed: vi.fn(),
    };

    const cardioService = {
      upsertImported: vi
        .fn()
        .mockResolvedValue({ created: true, session: { id: "session-1" } }),
    };

    const orchestrator = new AppleHealthWorkoutSyncOrchestrator(
      cardioService as never,
      connectionStore,
      syncJobRunStore as never,
      importBatchStore as never,
      rawImportEventStore,
    );

    const result = await orchestrator.syncWorkouts({
      userId: connection.userId,
      triggerType: "webhook",
      items: [
        {
          workout_id: "workout-abc",
          workout_type: "Cycling",
          start: "2026-07-25T14:00:00Z",
          end: "2026-07-25T14:45:00Z",
          avg_heart_rate: 142.4,
          max_heart_rate: 168,
          distance_meters: 18000,
          source_name: "Peloton",
        },
      ],
    });

    expect(cardioService.upsertImported).toHaveBeenCalledWith(
      connection.userId,
      expect.objectContaining({
        sessionDate: "2026-07-25",
        startedAt: "2026-07-25T14:00:00Z",
        endedAt: "2026-07-25T14:45:00Z",
        sessionKind: "zone2",
        durationMinutes: 45,
        avgHeartRate: 142,
        maxHeartRate: 168,
        distanceMeters: 18000,
        sportType: "Cycling",
        notes: "Synced via Apple Health (Peloton)",
        source: expect.objectContaining({
          sourceType: "imported",
          sourceProvider: "apple_health",
          sourceExternalId: "workout-abc",
          importBatchId: "batch-1",
          rawImportEventId: "raw-1",
        }),
      }),
    );
    expect(rawImportEventStore.markMapped).toHaveBeenCalledWith("raw-1", {
      canonicalTargetTable: "cardio_sessions",
      canonicalTargetId: "session-1",
    });
    expect(result).toMatchObject({
      importBatchId: "batch-1",
      rawItemCount: 1,
      processedItemCount: 1,
      failedItemCount: 0,
    });
  });

  it("derives durationMinutes from start/end when duration_minutes is absent", async () => {
    const connection = createConnection();
    const { connectionStore, syncJobRunStore, importBatchStore } =
      createStores(connection);

    const rawImportEventStore = {
      createMany: vi.fn().mockResolvedValue([
        {
          id: "raw-2",
          providerExternalId: "workout-xyz",
          eventOccurredAt: "2026-07-25T09:00:00Z",
          payload: {
            workout_id: "workout-xyz",
            workout_type: "Cycling",
            start: "2026-07-25T09:00:00Z",
            end: "2026-07-25T09:30:00Z",
          },
        },
      ]),
      markMapped: vi.fn(),
      markSkipped: vi.fn(),
      markFailed: vi.fn(),
    };

    const cardioService = {
      upsertImported: vi
        .fn()
        .mockResolvedValue({ created: true, session: { id: "session-2" } }),
    };

    const orchestrator = new AppleHealthWorkoutSyncOrchestrator(
      cardioService as never,
      connectionStore,
      syncJobRunStore as never,
      importBatchStore as never,
      rawImportEventStore,
    );

    await orchestrator.syncWorkouts({
      userId: connection.userId,
      triggerType: "webhook",
      items: [
        {
          workout_id: "workout-xyz",
          workout_type: "Cycling",
          start: "2026-07-25T09:00:00Z",
          end: "2026-07-25T09:30:00Z",
        },
      ],
    });

    expect(cardioService.upsertImported).toHaveBeenCalledWith(
      connection.userId,
      expect.objectContaining({ durationMinutes: 30 }),
    );
  });

  it("respects an explicit session_kind override", async () => {
    const connection = createConnection();
    const { connectionStore, syncJobRunStore, importBatchStore } =
      createStores(connection);

    const rawImportEventStore = {
      createMany: vi.fn().mockResolvedValue([
        {
          id: "raw-3",
          providerExternalId: "workout-hiit",
          eventOccurredAt: "2026-07-25T09:00:00Z",
          payload: {
            workout_id: "workout-hiit",
            workout_type: "HIIT",
            session_kind: "vo2",
            start: "2026-07-25T09:00:00Z",
            duration_minutes: 20,
          },
        },
      ]),
      markMapped: vi.fn(),
      markSkipped: vi.fn(),
      markFailed: vi.fn(),
    };

    const cardioService = {
      upsertImported: vi
        .fn()
        .mockResolvedValue({ created: true, session: { id: "session-3" } }),
    };

    const orchestrator = new AppleHealthWorkoutSyncOrchestrator(
      cardioService as never,
      connectionStore,
      syncJobRunStore as never,
      importBatchStore as never,
      rawImportEventStore,
    );

    await orchestrator.syncWorkouts({
      userId: connection.userId,
      triggerType: "webhook",
      items: [
        {
          workout_id: "workout-hiit",
          workout_type: "HIIT",
          session_kind: "vo2",
          start: "2026-07-25T09:00:00Z",
          duration_minutes: 20,
        },
      ],
    });

    expect(cardioService.upsertImported).toHaveBeenCalledWith(
      connection.userId,
      expect.objectContaining({ sessionKind: "vo2", durationMinutes: 20 }),
    );
  });

  it("keeps the structure and HR recovery of a VO2 ride tagged from heart rate", async () => {
    const connection = createConnection();
    const { connectionStore, syncJobRunStore, importBatchStore } =
      createStores(connection);
    const payload = {
      workout_id: "ride-hr-vo2",
      workout_type: "Indoor Cycling",
      session_kind: "vo2",
      start: "2026-12-15T21:30:00Z",
      duration_minutes: 45,
      hard_minutes: 12,
      interval_structure: "4 x 4 min work / 4 min recovery",
      hr_plus_1min: 142,
      hr_plus_2min: 127,
    };
    const rawImportEventStore = {
      createMany: vi.fn().mockResolvedValue([
        {
          id: "raw-9",
          providerExternalId: payload.workout_id,
          eventOccurredAt: payload.start,
          payload,
        },
      ]),
      markMapped: vi.fn(),
      markSkipped: vi.fn(),
      markFailed: vi.fn(),
    };
    const cardioService = {
      upsertImported: vi
        .fn()
        .mockResolvedValue({ created: true, session: { id: "session-9" } }),
    };
    const orchestrator = new AppleHealthWorkoutSyncOrchestrator(
      cardioService as never,
      connectionStore,
      syncJobRunStore as never,
      importBatchStore as never,
      rawImportEventStore,
    );

    const result = await orchestrator.syncWorkouts({
      userId: connection.userId,
      triggerType: "webhook",
      items: [payload as never],
    });

    const input = cardioService.upsertImported.mock.calls[0]![1];
    expect(input).toMatchObject({
      sessionKind: "vo2",
      intervalStructure: "4 x 4 min work / 4 min recovery",
      hrPlus1Min: 142,
      hrPlus2Min: 127,
    });
    expect(input).not.toHaveProperty("intervalOutputs");
    expect(result.sessionIdsByWorkoutId).toEqual({
      "ride-hr-vo2": "session-9",
    });
  });

  it("records failures per item and continues processing", async () => {
    const connection = createConnection();
    const { connectionStore, syncJobRunStore, importBatchStore } =
      createStores(connection);

    const rawImportEventStore = {
      createMany: vi.fn().mockResolvedValue([
        {
          id: "raw-4",
          providerExternalId: "workout-fail",
          eventOccurredAt: "2026-07-25T09:00:00Z",
          payload: {
            workout_id: "workout-fail",
            workout_type: "Cycling",
            start: "2026-07-25T09:00:00Z",
          },
        },
      ]),
      markMapped: vi.fn(),
      markSkipped: vi.fn(),
      markFailed: vi.fn(),
    };

    const cardioService = {
      upsertImported: vi.fn().mockRejectedValue(new Error("db unavailable")),
    };

    const orchestrator = new AppleHealthWorkoutSyncOrchestrator(
      cardioService as never,
      connectionStore,
      syncJobRunStore as never,
      importBatchStore as never,
      rawImportEventStore,
    );

    const result = await orchestrator.syncWorkouts({
      userId: connection.userId,
      triggerType: "webhook",
      items: [
        {
          workout_id: "workout-fail",
          workout_type: "Cycling",
          start: "2026-07-25T09:00:00Z",
        },
      ],
    });

    expect(rawImportEventStore.markFailed).toHaveBeenCalledWith(
      "raw-4",
      "db unavailable",
    );
    expect(result).toMatchObject({
      processedItemCount: 0,
      failedItemCount: 1,
    });
    expect(importBatchStore.markProcessed).toHaveBeenCalled();
  });
  it("records a cross-provider duplicate as skipped instead of mapped (TD-019)", async () => {
    // The live TD-019 path: the same Peloton ride reaches the app once through
    // the Strava relay and again through an Apple Health bridge. Apple Health
    // is the lower-priority cardio source, so the service reports the ride as
    // already stored and this orchestrator must not count it as processed.
    const connection = createConnection();
    const { connectionStore, syncJobRunStore, importBatchStore } =
      createStores(connection);

    const rawImportEventStore = {
      createMany: vi.fn().mockResolvedValue([
        {
          id: "raw-dup",
          providerExternalId: "workout-dup",
          eventOccurredAt: "2026-07-25T14:00:00Z",
          payload: {
            workout_id: "workout-dup",
            workout_type: "Cycling",
            start: "2026-07-25T14:00:00Z",
            end: "2026-07-25T14:45:00Z",
          },
        },
      ]),
      markMapped: vi.fn(),
      markSkipped: vi.fn(),
      markFailed: vi.fn(),
    };

    const cardioService = {
      upsertImported: vi.fn().mockResolvedValue({
        created: false,
        session: { id: "existing-strava-session" },
        crossProvider: {
          outcome: "skip_incoming",
          duplicateOf: "existing-strava-session",
          reason: "already recorded from strava",
        },
      }),
    };

    const orchestrator = new AppleHealthWorkoutSyncOrchestrator(
      cardioService as never,
      connectionStore,
      syncJobRunStore as never,
      importBatchStore as never,
      rawImportEventStore,
    );

    const result = await orchestrator.syncWorkouts({
      userId: connection.userId,
      triggerType: "webhook",
      items: [
        {
          workout_id: "workout-dup",
          workout_type: "Cycling",
          start: "2026-07-25T14:00:00Z",
          end: "2026-07-25T14:45:00Z",
        },
      ],
    });

    expect(rawImportEventStore.markSkipped).toHaveBeenCalledWith("raw-dup");
    expect(rawImportEventStore.markMapped).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      processedItemCount: 0,
      failedItemCount: 0,
      skippedCrossProviderCount: 1,
      supersededCrossProviderCount: 0,
    });
  });

  it("counts a superseded record and still stores the incoming workout (TD-019)", async () => {
    const connection = createConnection();
    const { connectionStore, syncJobRunStore, importBatchStore } =
      createStores(connection);

    const rawImportEventStore = {
      createMany: vi.fn().mockResolvedValue([
        {
          id: "raw-sup",
          providerExternalId: "workout-sup",
          eventOccurredAt: "2026-07-25T14:00:00Z",
          payload: {
            workout_id: "workout-sup",
            workout_type: "Cycling",
            start: "2026-07-25T14:00:00Z",
          },
        },
      ]),
      markMapped: vi.fn(),
      markSkipped: vi.fn(),
      markFailed: vi.fn(),
    };

    const cardioService = {
      upsertImported: vi.fn().mockResolvedValue({
        created: true,
        session: { id: "session-sup" },
        crossProvider: {
          outcome: "supersede_existing",
          duplicateOf: "older-row",
          reason: "replaces a lower-fidelity record",
        },
      }),
    };

    const orchestrator = new AppleHealthWorkoutSyncOrchestrator(
      cardioService as never,
      connectionStore,
      syncJobRunStore as never,
      importBatchStore as never,
      rawImportEventStore,
    );

    const result = await orchestrator.syncWorkouts({
      userId: connection.userId,
      triggerType: "webhook",
      items: [
        {
          workout_id: "workout-sup",
          workout_type: "Cycling",
          start: "2026-07-25T14:00:00Z",
        },
      ],
    });

    expect(rawImportEventStore.markMapped).toHaveBeenCalledWith("raw-sup", {
      canonicalTargetTable: "cardio_sessions",
      canonicalTargetId: "session-sup",
    });
    expect(result).toMatchObject({
      processedItemCount: 1,
      skippedCrossProviderCount: 0,
      supersededCrossProviderCount: 1,
    });
  });
});
