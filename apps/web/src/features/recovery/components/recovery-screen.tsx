import {
  createRecoveryCheckinAction,
  updateRecoveryCheckinAction,
} from "../actions";
import { PageHeader } from "@/components/shared/page-header";
import { getRecoveryPageData } from "../server";
import { RecoveryCheckinList } from "./recovery-checkin-list";
import { RecoveryQuickForm } from "./recovery-quick-form";
import { RecoverySummaryCards } from "./recovery-summary-cards";
import { RecoveryTrendSection } from "./recovery-trend-section";

type RecoveryScreenProps = {
  editCheckinId?: string;
  error?: string;
};

export async function RecoveryScreen({
  editCheckinId,
  error,
}: RecoveryScreenProps) {
  const data = await getRecoveryPageData(editCheckinId);

  return (
    <div className="space-y-4 lg:space-y-6">
      <PageHeader title="Recovery" />

      {error ? (
        <div
          role="alert"
          className="rounded-2xl border border-ember/20 bg-ember/10 px-4 py-3 text-sm text-ember"
        >
          {error}
        </div>
      ) : null}

      {/* Today's row, when the sleep sync already made one, opens prefilled
          so a check-in adds to it instead of starting a second row. */}
      <RecoveryQuickForm
        mode={data.editingCheckin ? "edit" : "create"}
        checkin={data.editingCheckin ?? data.todaysCheckin}
        action={
          (data.editingCheckin ?? data.todaysCheckin)
            ? updateRecoveryCheckinAction
            : createRecoveryCheckinAction
        }
        formError={data.formError}
      />

      <RecoverySummaryCards summary={data.summary} />

      {/* v2.28: supplements are a reference list, not daily ticks. */}
      <section className="rounded-2xl border border-black/5 bg-white p-4">
        <h2 className="text-sm font-semibold">Supplement stack</h2>
        {data.activeSupplements.length === 0 ? (
          <p className="mt-2 text-sm text-black/60">No supplements listed.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {data.activeSupplements.map((supplement) => (
              <li key={supplement.id}>{supplement.name}</li>
            ))}
          </ul>
        )}
      </section>

      <RecoveryTrendSection
        sleepTrend={data.sleepTrend}
        restingHeartRateTrend={data.restingHeartRateTrend}
        hrvTrend={data.hrvTrend}
      />

      <RecoveryCheckinList checkins={data.checkins} />
    </div>
  );
}
