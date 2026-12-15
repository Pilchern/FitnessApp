import "server-only";

import {
  buildBodyFatTrend,
  buildBodyMetricSummary,
  buildBodyWaistTrend,
  buildBodyWeightTrend,
  buildWeeklyWeightTrend,
  dexaAdjustedBodyFat,
  dexaCalibrations,
  getZonedDate,
  summarizeBloodPressure,
  withoutBodyFatOutliers,
} from "@fitness-app/application";
import { createBloodPressureRepository } from "@/lib/server/integrations";
import { requireCurrentUser } from "@/lib/server/auth";
import {
  createCoreServices,
  getCachedUserProfile,
} from "@/lib/server/services";
import type { BodyPageData } from "./types";

function shiftIso(isoDate: string, days: number) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function getBodyPageData(
  editMetricId?: string,
): Promise<BodyPageData> {
  const user = await requireCurrentUser();
  const { bodyMetricService, dexaScanService } = await createCoreServices();
  const [rawMetrics, profile, scans] = await Promise.all([
    bodyMetricService.listByDateRange({ userId: user.id }),
    getCachedUserProfile(user.id),
    dexaScanService.list(user.id),
  ]);
  // Bad scale (BIA) body-fat reads are hidden from summaries and trends.
  const metrics = withoutBodyFatOutliers(rawMetrics);
  // getZonedDate's UTC fields hold the user's local date (see dashboard).
  const today = getZonedDate(profile?.timezone || "UTC")
    .toISOString()
    .slice(0, 10);
  const chartWindow = metrics.slice(0, 12);
  const editingMetric = editMetricId
    ? await bodyMetricService.getById(user.id, editMetricId)
    : null;

  const calibrations = dexaCalibrations(scans, metrics);
  const bloodPressure = summarizeBloodPressure(
    await createBloodPressureRepository().listBetween(
      user.id,
      `${shiftIso(today, -6)}T00:00:00`,
      `${shiftIso(today, 1)}T00:00:00`,
    ),
    today,
  );

  return {
    metrics: rawMetrics,
    bloodPressure,
    latestDexa: scans.at(-1) ?? null,
    adjustedBodyFat: dexaAdjustedBodyFat(calibrations, metrics, today),
    summary: buildBodyMetricSummary(metrics),
    weeklyWeight: buildWeeklyWeightTrend(metrics, today),
    weightTrend: buildBodyWeightTrend(chartWindow),
    waistTrend: buildBodyWaistTrend(chartWindow),
    bodyFatTrend: buildBodyFatTrend(chartWindow),
    editingMetric,
    formError:
      editMetricId && !editingMetric
        ? "The body metric entry you tried to edit could not be found."
        : undefined,
  };
}
