import type {
  CardioSeries,
  CardioSeriesRepository,
} from "@fitness-app/application";
import { type AppSupabaseClient, throwOnError } from "./shared";

export class SupabaseCardioSeriesRepository implements CardioSeriesRepository {
  constructor(private readonly client: AppSupabaseClient) {}

  async upsertForSession(input: {
    userId: string;
    cardioSessionId: string;
    sourceExternalId: string | null;
    series: CardioSeries[];
  }) {
    const rows = input.series
      .filter((s) => s.points.length > 0)
      .map((s) => ({
        user_id: input.userId,
        cardio_session_id: input.cardioSessionId,
        metric: s.metric,
        started_at: s.startedAt,
        bucket_seconds: s.bucketSeconds,
        points: s.points,
        sources: s.sources,
        source_provider: "apple_health",
        source_external_id: input.sourceExternalId,
        deleted_at: null,
      }));
    if (rows.length === 0) return;
    const response = await this.client
      .from("cardio_session_series")
      .upsert(rows, { onConflict: "cardio_session_id,metric" });
    throwOnError(response.error, "Upsert cardio session series");
  }
}
