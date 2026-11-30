import "server-only";

import {
  evaluateFitnessTests,
  FITNESS_TEST_FIELDS,
  fitnessTestLookbackStart,
  gatedPlaceholders,
  getZonedDate,
  parseTestWeeks,
  programSettingsFromRows,
} from "@fitness-app/application";
import { requireCurrentUser } from "@/lib/server/auth";
import {
  createCoreServices,
  getCachedUserProfile,
} from "@/lib/server/services";
import type { FitnessTestsPageData } from "./types";

const HISTORY_ROWS = 30;

export async function getFitnessTestsPageData(): Promise<FitnessTestsPageData> {
  const user = await requireCurrentUser();
  const profile = await getCachedUserProfile(user.id);
  const today = getZonedDate(profile?.timezone || "UTC")
    .toISOString()
    .slice(0, 10);
  const { programService, dexaScanService } = await createCoreServices();
  const [tests, scans, program, settingRows] = await Promise.all([
    programService.listFitnessTests(
      user.id,
      fitnessTestLookbackStart(today),
      today,
    ),
    dexaScanService.list(user.id),
    programService.getActiveProgram(user.id),
    programService.listSettings(user.id),
  ]);
  const latestScan =
    [...scans].sort((a, b) => b.scanDate.localeCompare(a.scanDate))[0] ?? null;
  const settings = programSettingsFromRows(settingRows);
  const labelFor = new Map(
    FITNESS_TEST_FIELDS.map((f) => [`${f.testType}:${f.side ?? ""}`, f.label]),
  );
  return {
    today,
    rows: evaluateFitnessTests({
      tests,
      scan: latestScan
        ? {
            scanDate: latestScan.scanDate,
            leanLb: latestScan.leanLb ?? null,
            bmcLb: latestScan.bmcLb ?? null,
            heightIn: latestScan.heightIn ?? null,
          }
        : null,
    }),
    placeholders: gatedPlaceholders(program?.gates ?? [], today),
    nextTestWeek:
      parseTestWeeks(settings.fitnessTestWeeks)
        .filter((d) => d >= today)
        .sort()[0] ?? null,
    history: [...tests]
      .sort((a, b) => b.testDate.localeCompare(a.testDate))
      .slice(0, HISTORY_ROWS)
      .map((t) => ({
        date: t.testDate,
        label: labelFor.get(`${t.testType}:${t.side ?? ""}`) ?? t.testType,
        value: `${Number(t.value.toFixed(1))} ${t.unit}`,
      })),
  };
}
