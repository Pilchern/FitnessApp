/**
 * Service-level coverage for TD-019: proves the cross-provider decision is
 * actually wired into the two persistence paths, not just correct in
 * isolation. `cross-provider-dedup.test.ts` covers the decision logic itself.
 */
import { describe, expect, it, vi } from "vitest";
import type { BodyMetric, CardioSession } from "@fitness-app/domain";
import { BodyMetricService } from "../body-metrics/body-metric";
import { CardioSessionService } from "../cardio/cardio-session";

const userId = "11111111-1111-4111-8111-111111111111";

function storedCardio(
  overrides: Partial<CardioSession> & Pick<CardioSession, "id">,
): CardioSession {
  return {
    userId,
    trainingTemplateId: null,
    sessionDate: "2026-08-10",
    startedAt: "2026-08-10T14:00:00.000Z",
    endedAt: null,
    sessionKind: "zone2",
    plannedVsCompleted: "completed",
    durationMinutes: 45,
    zone2Minutes: null,
    avgHeartRate: null,
    maxHeartRate: null,
    avgOutput: null,
    best5MinWatts: null,
    best20MinWatts: null,
    zone2HeartRate: null,
    cadenceMin: null,
    cadenceMax: null,
    resistanceMin: null,
    resistanceMax: null,
    intervalStructure: null,
    rpe: null,
    distanceMeters: null,
    notes: null,
    sportType: "Ride",
    source: {
      sourceType: "imported",
      sourceProvider: "strava",
      sourceExternalId: "strava-1",
      importBatchId: null,
      rawImportEventId: null,
    },
    createdAt: "2026-08-10T15:00:00.000Z",
    updatedAt: "2026-08-10T15:00:00.000Z",
    deletedAt: null,
    ...overrides,
  } as CardioSession;
}

function storedMetric(
  overrides: Partial<BodyMetric> & Pick<BodyMetric, "id">,
): BodyMetric {
  return {
    userId,
    measuredOn: "2026-08-10",
    weightLb: 182.4,
    weightKg: null,
    waistIn: null,
    waistCm: null,
    waistHipIn: null,
    waistGutIn: null,
    bodyFatPct: null,
    muscleMassLb: null,
    muscleMassKg: null,
    boneMassKg: null,
    boneMassLb: null,
    fatFreeMassKg: null,
    fatFreeMassLb: null,
    hydrationPct: null,
    visceralFatIndex: null,
    notes: null,
    source: {
      sourceType: "imported",
      sourceProvider: "withings",
      sourceExternalId: "withings-1",
      importBatchId: null,
      rawImportEventId: null,
    },
    createdAt: "2026-08-10T15:00:00.000Z",
    updatedAt: "2026-08-10T15:00:00.000Z",
    deletedAt: null,
    ...overrides,
  } as BodyMetric;
}

function createCardioRepository(sameDay: CardioSession[]) {
  return {
    create: vi
      .fn()
      .mockImplementation(async () => storedCardio({ id: "created-1" })),
    update: vi.fn(),
    archive: vi.fn(),
    findById: vi.fn(),
    findByExternalId: vi.fn().mockResolvedValue(null),
    findArchivedByExternalId: vi.fn().mockResolvedValue(null),
    listByDateRange: vi.fn().mockResolvedValue(sameDay),
  };
}

function createBodyMetricRepository(sameDay: BodyMetric[]) {
  return {
    create: vi.fn(),
    upsertImported: vi
      .fn()
      .mockImplementation(async () => storedMetric({ id: "created-1" })),
    update: vi.fn(),
    archive: vi.fn(),
    findById: vi.fn(),
    listByDateRange: vi.fn().mockResolvedValue(sameDay),
  };
}

const importedAppleHealthRide = {
  sessionDate: "2026-08-10",
  startedAt: "2026-08-10T14:01:00.000Z",
  durationMinutes: 45,
  sessionKind: "zone2" as const,
  plannedVsCompleted: "completed" as const,
  sportType: "Cycling",
  source: {
    sourceType: "imported" as const,
    sourceProvider: "apple_health",
    sourceExternalId: "ah-1",
    importBatchId: null,
    rawImportEventId: null,
  },
};

describe("CardioSessionService.upsertImported cross-provider handling", () => {
  it("skips a ride the higher-priority provider already imported", async () => {
    const repository = createCardioRepository([
      storedCardio({ id: "strava-1" }),
    ]);
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(
      userId,
      importedAppleHealthRide,
    );

    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.archive).not.toHaveBeenCalled();
    expect(result.created).toBe(false);
    expect(result.session.id).toBe("strava-1");
    expect(result.crossProvider?.outcome).toBe("skip_incoming");
  });

  it("archives the lower-priority record when a better one arrives", async () => {
    const repository = createCardioRepository([
      storedCardio({
        id: "apple-1",
        source: {
          sourceType: "imported",
          sourceProvider: "apple_health",
          sourceExternalId: "ah-1",
          importBatchId: null,
          rawImportEventId: null,
        },
      }),
    ]);
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      source: {
        ...importedAppleHealthRide.source,
        sourceProvider: "peloton",
        sourceExternalId: "peloton-1",
      },
    });

    expect(repository.create).toHaveBeenCalledTimes(1);
    expect(repository.archive).toHaveBeenCalledWith(userId, "apple-1");
    expect(result.created).toBe(true);
    expect(result.crossProvider?.outcome).toBe("supersede_existing");
  });

  it("inserts normally when the day holds an unrelated workout", async () => {
    const repository = createCardioRepository([
      storedCardio({ id: "strava-1", startedAt: "2026-08-10T06:00:00.000Z" }),
    ]);
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(
      userId,
      importedAppleHealthRide,
    );

    expect(repository.create).toHaveBeenCalledTimes(1);
    expect(repository.archive).not.toHaveBeenCalled();
    expect(result.crossProvider?.outcome).toBe("insert");
  });

  it("still short-circuits a same-provider re-import before any dedup query", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({ id: "existing-1" }),
    );
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(
      userId,
      importedAppleHealthRide,
    );

    expect(result.created).toBe(false);
    expect(result.session.id).toBe("existing-1");
    expect(repository.listByDateRange).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it("refreshes Zone 2 on a re-imported ride when the measured value differs", async () => {
    const rideId = "22222222-2222-4222-8222-222222222222";
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({ id: rideId, zone2Minutes: null }),
    );
    repository.update.mockResolvedValue(
      storedCardio({ id: rideId, zone2Minutes: 8 }),
    );
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      zone2Minutes: 8,
    });

    expect(repository.update).toHaveBeenCalledWith({
      id: rideId,
      userId,
      zone2Minutes: 8,
    });
    expect(repository.create).not.toHaveBeenCalled();
    expect(result.created).toBe(false);
    expect(result.session.zone2Minutes).toBe(8);
  });

  it("leaves a re-imported ride alone when Zone 2 is unchanged", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({ id: "existing-1", zone2Minutes: 16 }),
    );
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      zone2Minutes: 16,
    });

    expect(repository.update).not.toHaveBeenCalled();
  });

  it("refreshes power and power Zone 2 on a re-imported ride", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({
        id: "33333333-3333-4333-8333-333333333333",
        zone2Minutes: 16,
        avgOutput: null,
      }),
    );
    repository.update.mockResolvedValue(
      storedCardio({
        id: "33333333-3333-4333-8333-333333333333",
        zone2Minutes: 27,
        avgOutput: 118,
      }),
    );
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      zone2Minutes: 27,
      avgOutput: 118,
    });

    expect(repository.update).toHaveBeenCalledWith({
      id: "33333333-3333-4333-8333-333333333333",
      userId,
      avgOutput: 118,
      zone2Minutes: 27,
    });
  });

  it("refreshes the power-derived ride markers on re-push", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({
        id: "44444444-4444-4444-8444-444444444444",
        avgOutput: 118,
        zone2Minutes: 27,
      }),
    );
    repository.update.mockResolvedValue(
      storedCardio({ id: "44444444-4444-4444-8444-444444444444" }),
    );
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      avgOutput: 118,
      zone2Minutes: 27,
      best5MinWatts: 152,
      best20MinWatts: 131,
      zone2HeartRate: 126,
    });

    expect(repository.update).toHaveBeenCalledWith({
      id: "44444444-4444-4444-8444-444444444444",
      userId,
      best5MinWatts: 152,
      best20MinWatts: 131,
      zone2HeartRate: 126,
    });
  });

  it("upgrades a Zone 2 ride to VO2 when a re-push finds the intervals", async () => {
    const id = "55555555-5555-4555-8555-555555555555";
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({ id, avgOutput: 86 }),
    );
    repository.update.mockResolvedValue(storedCardio({ id }));
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      sessionKind: "vo2",
      avgOutput: 86,
      intervalOutputs: [120, 126, 131, 128],
      intervalStructure: "4 x 3 min work / 3 min recovery",
    });

    expect(repository.update).toHaveBeenCalledWith({
      id,
      userId,
      sessionKind: "vo2",
      intervalOutputs: [120, 126, 131, 128],
      intervalStructure: "4 x 3 min work / 3 min recovery",
    });
  });

  it("fills the outputs on a ride set to VO2 by hand with blank watts", async () => {
    const id = "77777777-7777-4777-8777-777777777777";
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({ id, sessionKind: "vo2", avgOutput: 86 }),
    );
    repository.update.mockResolvedValue(storedCardio({ id }));
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      sessionKind: "vo2",
      avgOutput: 86,
      intervalOutputs: [161, 162, 172, 168],
      intervalStructure: "4 x 3 min work / 3 min recovery",
    });

    expect(repository.update).toHaveBeenCalledWith({
      id,
      userId,
      intervalOutputs: [161, 162, 172, 168],
      intervalStructure: "4 x 3 min work / 3 min recovery",
    });
  });

  it("never replaces interval outputs already on the ride", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({
        id: "66666666-6666-4666-8666-666666666666",
        sessionKind: "vo2",
        avgOutput: 86,
        intervalOutputs: [118, 124, 130, 127],
      }),
    );
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      sessionKind: "vo2",
      avgOutput: 86,
      intervalOutputs: [120, 126, 131, 128],
    });

    expect(repository.update).not.toHaveBeenCalled();
  });

  it("keeps power-measured Zone 2 when a re-push has only heart rate", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({ id: "existing-1", zone2Minutes: 27, avgOutput: 118 }),
    );
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      zone2Minutes: 16,
      avgOutput: null,
    });

    expect(repository.update).not.toHaveBeenCalled();
  });

  it("widens the duplicate lookup to the adjacent days", async () => {
    const repository = createCardioRepository([]);
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, importedAppleHealthRide);

    expect(repository.listByDateRange).toHaveBeenCalledWith({
      userId,
      startDate: "2026-08-09",
      endDate: "2026-08-11",
    });
  });
  it("returns an archived same-provider row instead of re-creating it", async () => {
    // `cardio_sessions_external_id_dedup_idx` has no `deleted_at is null`
    // predicate, so a tombstone still holds its slot. Falling through to
    // create here would violate that constraint on every sync, forever —
    // and for Apple Health, which re-posts whatever the bridge sends with no
    // cursor, "forever" is literal.
    const repository = createCardioRepository([]);
    repository.findArchivedByExternalId.mockResolvedValue(
      storedCardio({ id: "archived-1" }),
    );
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(
      userId,
      importedAppleHealthRide,
    );

    expect(repository.create).not.toHaveBeenCalled();
    expect(result.created).toBe(false);
    expect(result.session.id).toBe("archived-1");
  });
});

describe("CardioSessionService.upsertImported VO2 by heart rate", () => {
  const id = "66666666-6666-4666-8666-666666666666";

  it("upgrades a Zone 2 ride to VO2 without outputs and fills HR recovery", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({ id, hardMinutes: 12 }),
    );
    repository.update.mockResolvedValue(storedCardio({ id }));
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      sessionKind: "vo2",
      intervalStructure: "4 x 4 min work / 4 min recovery",
      hardMinutes: 12,
      hrPlus1Min: 148,
      hrPlus2Min: 140,
    });

    expect(repository.update).toHaveBeenCalledWith({
      id,
      userId,
      sessionKind: "vo2",
      intervalStructure: "4 x 4 min work / 4 min recovery",
      hrPlus1Min: 148,
      hrPlus2Min: 140,
    });
  });

  it("never overwrites recovery already on the row", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({
        id,
        sessionKind: "vo2",
        intervalStructure: "4 x 4 min work / 4 min recovery",
        hrPlus1Min: 150,
        hrPlus2Min: 135,
      }),
    );
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      sessionKind: "vo2",
      hrPlus1Min: 148,
      hrPlus2Min: 140,
    });

    expect(repository.update).not.toHaveBeenCalled();
  });

  it("replaces the heart rate estimate when the power-timed reps arrive", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({
        id,
        sessionKind: "vo2",
        intervalStructure: "4 x 4 min work / 4 min recovery",
        hrPlus1Min: 142,
        hrPlus2Min: 127,
        source: importedAppleHealthRide.source,
      }),
    );
    repository.update.mockResolvedValue(storedCardio({ id }));
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      sessionKind: "vo2",
      avgOutput: 120,
      intervalOutputs: [200, 205, 198, 201],
      hrPlus1Min: 152,
      hrPlus2Min: 132,
    });

    expect(repository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        id,
        intervalOutputs: [200, 205, 198, 201],
        hrPlus1Min: 152,
        hrPlus2Min: 132,
      }),
    );
  });

  it("keeps recovery once the reps are already on the row", async () => {
    const repository = createCardioRepository([]);
    repository.findByExternalId.mockResolvedValue(
      storedCardio({
        id,
        sessionKind: "vo2",
        avgOutput: 120,
        intervalOutputs: [200, 205, 198, 201],
        hrPlus1Min: 150,
        hrPlus2Min: 130,
        source: importedAppleHealthRide.source,
      }),
    );
    repository.update.mockResolvedValue(storedCardio({ id }));
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      sessionKind: "vo2",
      avgOutput: 120,
      intervalOutputs: [200, 205, 198, 201],
      hrPlus1Min: 152,
      hrPlus2Min: 132,
    });

    const calls = repository.update.mock.calls as unknown as Array<
      [Record<string, unknown>]
    >;
    for (const [arg] of calls) {
      expect(arg).not.toHaveProperty("hrPlus1Min");
      expect(arg).not.toHaveProperty("hrPlus2Min");
    }
  });
});

describe("CardioSessionService.upsertImported same-provider twins", () => {
  const twinId = "33333333-3333-4333-8333-333333333333";
  const storedAppleHealthRide = (overrides: Partial<CardioSession> = {}) =>
    storedCardio({
      id: twinId,
      startedAt: "2026-08-10T14:00:53.000Z",
      sportType: "Indoor Cycling",
      source: {
        sourceType: "imported",
        sourceProvider: "apple_health",
        sourceExternalId: "ah-watch",
        importBatchId: null,
        rawImportEventId: null,
      },
      ...overrides,
    });

  it("skips the second Apple Health copy of the same ride", async () => {
    const repository = createCardioRepository([
      storedAppleHealthRide({ distanceMeters: 8271 }),
    ]);
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      distanceMeters: 8271,
    });

    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.archive).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
    expect(result.created).toBe(false);
    expect(result.session.id).toBe(twinId);
  });

  it("copies distance onto the stored copy when only the twin has it", async () => {
    const repository = createCardioRepository([storedAppleHealthRide()]);
    repository.update.mockResolvedValue(
      storedAppleHealthRide({ distanceMeters: 8271 }),
    );
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      distanceMeters: 8271,
    });

    expect(repository.update).toHaveBeenCalledWith({
      id: twinId,
      userId,
      distanceMeters: 8271,
    });
    expect(repository.create).not.toHaveBeenCalled();
    expect(result.session.distanceMeters).toBe(8271);
  });

  it("copies power and power Zone 2 onto the stored copy from the twin", async () => {
    const repository = createCardioRepository([
      storedAppleHealthRide({ zone2Minutes: 16 }),
    ]);
    repository.update.mockResolvedValue(
      storedAppleHealthRide({ zone2Minutes: 41, avgOutput: 116 }),
    );
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      avgOutput: 116,
      zone2Minutes: 41,
    });

    expect(repository.update).toHaveBeenCalledWith({
      id: twinId,
      userId,
      avgOutput: 116,
      zone2Minutes: 41,
    });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("refreshes Zone 2 on a twin that already has power when the power copy re-pushes", async () => {
    const repository = createCardioRepository([
      storedAppleHealthRide({ zone2Minutes: 1, avgOutput: 50 }),
    ]);
    repository.update.mockResolvedValue(
      storedAppleHealthRide({ zone2Minutes: 3, avgOutput: 50 }),
    );
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      avgOutput: 50,
      zone2Minutes: 3,
    });

    expect(repository.update).toHaveBeenCalledWith({
      id: twinId,
      userId,
      zone2Minutes: 3,
    });
  });

  it("keeps a second ride that starts minutes later", async () => {
    const repository = createCardioRepository([
      storedAppleHealthRide({ startedAt: "2026-08-10T13:55:00.000Z" }),
    ]);
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(
      userId,
      importedAppleHealthRide,
    );

    expect(repository.create).toHaveBeenCalled();
    expect(result.created).toBe(true);
  });

  it("matches twin copies a couple of minutes apart in length on a long ride", async () => {
    // Imported ride is 45 min; the stored Watch copy ran 3 min longer.
    const repository = createCardioRepository([
      storedAppleHealthRide({ durationMinutes: 48 }),
    ]);
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(
      userId,
      importedAppleHealthRide,
    );

    expect(repository.create).not.toHaveBeenCalled();
    expect(result.session.id).toBe(twinId);
  });

  it("clears a stale Zone 2 heart rate when the power copy no longer reports one", async () => {
    const repository = createCardioRepository([
      storedAppleHealthRide({ avgOutput: 110, zone2HeartRate: 131 }),
    ]);
    repository.update.mockResolvedValue(storedAppleHealthRide());
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      avgOutput: 110,
      zone2HeartRate: null,
    });

    expect(repository.update).toHaveBeenCalledWith({
      id: twinId,
      userId,
      zone2HeartRate: null,
    });
  });

  it("fills heart rate recovery and the VO2 kind from a twin without power", async () => {
    const repository = createCardioRepository([
      storedAppleHealthRide({ hardMinutes: 10 }),
    ]);
    repository.update.mockResolvedValue(storedAppleHealthRide());
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      sessionKind: "vo2",
      intervalStructure: "4 x 4 min",
      hardMinutes: 12,
      hrPlus1Min: 150,
      hrPlus2Min: 135,
    });

    expect(repository.update).toHaveBeenCalledWith({
      id: twinId,
      userId,
      sessionKind: "vo2",
      intervalStructure: "4 x 4 min",
      hrPlus1Min: 150,
      hrPlus2Min: 135,
    });
  });

  it("never replaces recorded recovery or minutes from a twin without power", async () => {
    const repository = createCardioRepository([
      storedAppleHealthRide({
        sessionKind: "vo2",
        hrPlus1Min: 152,
        hrPlus2Min: 132,
        hardMinutes: 12,
        zone2Minutes: 5,
      }),
    ]);
    const service = new CardioSessionService(repository as never);

    await service.upsertImported(userId, {
      ...importedAppleHealthRide,
      sessionKind: "vo2",
      hardMinutes: 9,
      zone2Minutes: 7,
      hrPlus1Min: 142,
      hrPlus2Min: 127,
    });

    expect(repository.update).not.toHaveBeenCalled();
  });

  it("keeps a same-start ride of a different length", async () => {
    const repository = createCardioRepository([
      storedAppleHealthRide({ durationMinutes: 20 }),
    ]);
    const service = new CardioSessionService(repository as never);

    const result = await service.upsertImported(
      userId,
      importedAppleHealthRide,
    );

    expect(repository.create).toHaveBeenCalled();
    expect(result.created).toBe(true);
  });
});

describe("BodyMetricService.upsertImported cross-provider handling", () => {
  const importedAppleHealthWeight = {
    userId,
    measuredOn: "2026-08-10",
    weightLb: 182.5,
    source: {
      sourceType: "imported" as const,
      sourceProvider: "apple_health",
      sourceExternalId: "ah-weight-1",
      importBatchId: null,
      rawImportEventId: null,
    },
  };

  it("skips a weigh-in the scale already recorded", async () => {
    const repository = createBodyMetricRepository([
      storedMetric({ id: "withings-1" }),
    ]);
    const service = new BodyMetricService(repository as never);

    const result = await service.upsertImported(importedAppleHealthWeight);

    expect(repository.upsertImported).not.toHaveBeenCalled();
    expect(result.metric.id).toBe("withings-1");
    expect(result.crossProvider.outcome).toBe("skip_incoming");
  });

  it("archives a relayed weight when the scale's own reading arrives", async () => {
    const repository = createBodyMetricRepository([
      storedMetric({
        id: "apple-1",
        source: {
          sourceType: "imported",
          sourceProvider: "apple_health",
          sourceExternalId: "ah-weight-1",
          importBatchId: null,
          rawImportEventId: null,
        },
      }),
    ]);
    const service = new BodyMetricService(repository as never);

    const result = await service.upsertImported({
      ...importedAppleHealthWeight,
      source: {
        ...importedAppleHealthWeight.source,
        sourceProvider: "withings",
        sourceExternalId: "withings-1",
      },
    });

    expect(repository.upsertImported).toHaveBeenCalledTimes(1);
    expect(repository.archive).toHaveBeenCalledWith(userId, "apple-1");
    expect(result.crossProvider.outcome).toBe("supersede_existing");
  });

  it("inserts normally when the day's stored weight is clearly different", async () => {
    const repository = createBodyMetricRepository([
      storedMetric({ id: "withings-1", weightLb: 205 }),
    ]);
    const service = new BodyMetricService(repository as never);

    const result = await service.upsertImported(importedAppleHealthWeight);

    expect(repository.upsertImported).toHaveBeenCalledTimes(1);
    expect(repository.archive).not.toHaveBeenCalled();
    expect(result.crossProvider.outcome).toBe("insert");
  });

  it("stores the scale's weigh-in on a day that already has a manual DEXA entry", async () => {
    // A DEXA result typed into the body form: manual (top priority), body
    // fat and lean mass, no weight. With no weight there is nothing to match
    // on, so the Withings reading must be stored and the DEXA row kept.
    const repository = createBodyMetricRepository([
      storedMetric({
        id: "dexa-1",
        weightLb: null,
        bodyFatPct: 19.2,
        fatFreeMassLb: 144.8,
        fatFreeMassKg: 65.68,
        source: {
          sourceType: "manual",
          sourceProvider: null,
          sourceExternalId: null,
          importBatchId: null,
          rawImportEventId: null,
        },
      }),
    ]);
    const service = new BodyMetricService(repository as never);

    const result = await service.upsertImported({
      ...importedAppleHealthWeight,
      weightLb: 177.6,
      weightKg: 80.56,
      bodyFatPct: 21.1,
      source: {
        ...importedAppleHealthWeight.source,
        sourceProvider: "withings",
        sourceExternalId: "withings-1",
      },
    });

    expect(repository.upsertImported).toHaveBeenCalledTimes(1);
    expect(repository.upsertImported).toHaveBeenCalledWith(
      expect.objectContaining({ weightLb: 177.6, bodyFatPct: 21.1 }),
    );
    expect(repository.archive).not.toHaveBeenCalled();
    expect(result.crossProvider.outcome).toBe("insert");
  });

  it("still rejects a manual source", async () => {
    const repository = createBodyMetricRepository([]);
    const service = new BodyMetricService(repository as never);

    await expect(
      service.upsertImported({
        userId,
        measuredOn: "2026-08-10",
        weightLb: 182.5,
      }),
    ).rejects.toThrow("imported source");
  });
  it("does not archive the loser when the repository refused to write (tombstone)", async () => {
    // The repository has tombstone semantics: if this provider's external id
    // was soft-deleted by the user, it returns the tombstone and writes
    // nothing. Archiving the loser anyway left the day with NO live record —
    // both the row we thought we wrote and the one we superseded gone — and
    // repeated on every sync.
    const repository = createBodyMetricRepository([
      storedMetric({
        id: "apple-1",
        source: {
          sourceType: "imported",
          sourceProvider: "apple_health",
          sourceExternalId: "ah-weight-1",
          importBatchId: null,
          rawImportEventId: null,
        },
      }),
    ]);
    repository.upsertImported.mockResolvedValue(
      storedMetric({
        id: "withings-tombstone",
        deletedAt: "2026-08-11T00:00:00.000Z",
      }),
    );
    const service = new BodyMetricService(repository as never);

    const result = await service.upsertImported({
      ...importedAppleHealthWeight,
      source: {
        ...importedAppleHealthWeight.source,
        sourceProvider: "withings",
        sourceExternalId: "withings-1",
      },
    });

    expect(repository.archive).not.toHaveBeenCalled();
    expect(result.crossProvider.outcome).toBe("skip_incoming");
  });
});
