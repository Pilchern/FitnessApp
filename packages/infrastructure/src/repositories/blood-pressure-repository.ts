import type {
  BloodPressureReading,
  BloodPressureRepository,
} from "@fitness-app/application";
import { z } from "zod";
import { type AppSupabaseClient, throwOnError } from "./shared";

const rowSchema = z.object({
  measured_local: z.string(),
  systolic: z.coerce.number(),
  diastolic: z.coerce.number(),
  pulse: z.coerce.number().nullable(),
});

const UPSERT_CHUNK = 500;

export class SupabaseBloodPressureRepository implements BloodPressureRepository {
  constructor(private readonly client: AppSupabaseClient) {}

  async upsertMany(
    userId: string,
    source: string,
    readings: BloodPressureReading[],
  ) {
    for (let i = 0; i < readings.length; i += UPSERT_CHUNK) {
      const rows = readings.slice(i, i + UPSERT_CHUNK).map((r) => ({
        user_id: userId,
        measured_local: r.measuredLocal,
        systolic: r.systolic,
        diastolic: r.diastolic,
        pulse: r.pulse,
        source,
        deleted_at: null,
      }));
      const response = await this.client
        .from("blood_pressure_readings")
        .upsert(rows, { onConflict: "user_id,measured_local,source" });
      throwOnError(response.error, "Upsert blood pressure readings");
    }
  }

  async listBetween(userId: string, fromLocal: string, toLocal: string) {
    const response = await this.client
      .from("blood_pressure_readings")
      .select("measured_local, systolic, diastolic, pulse")
      .eq("user_id", userId)
      .gte("measured_local", fromLocal)
      .lt("measured_local", toLocal)
      .is("deleted_at", null)
      .order("measured_local", { ascending: true })
      .limit(1000);
    throwOnError(response.error, "List blood pressure readings");

    return (response.data ?? []).map((raw) => {
      const row = rowSchema.parse(raw);
      return {
        measuredLocal: row.measured_local.replace(" ", "T").slice(0, 19),
        systolic: row.systolic,
        diastolic: row.diastolic,
        pulse: row.pulse,
      };
    });
  }
}
