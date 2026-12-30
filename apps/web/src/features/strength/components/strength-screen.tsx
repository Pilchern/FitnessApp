import { getStrengthPageData } from "../server";
import { ClassifyExerciseCard } from "./classify-exercise-card";
import { MuscleGroupBalanceCard } from "./muscle-group-balance-card";
import { StrengthProgressionSummarySection } from "./strength-progression-summary";
import { StrengthSessionList } from "./strength-session-list";
import { StrengthPageClient } from "./strength-page-client";
import { PageHeader } from "@/components/shared/page-header";

type StrengthScreenProps = {
  editSessionId?: string;
  /** Set by delete/archive/schedule actions when they fail. */
  error?: string;
  /** Load this missed program lift instead of today's. */
  makeUp?: { sessionId: string; date: string } | null;
  /** Load this arms block instead of today's lift. */
  block?: { sessionId: string; date: string } | null;
};

export async function StrengthScreen({
  editSessionId,
  error,
  makeUp = null,
  block = null,
}: StrengthScreenProps) {
  const data = await getStrengthPageData(editSessionId, makeUp, block);

  return (
    <div className="space-y-4 lg:space-y-6">
      <PageHeader title="Strength" />

      {error ? (
        <div
          role="alert"
          className="rounded-2xl border border-ember/20 bg-ember/10 px-4 py-3 text-sm text-ember"
        >
          {error}
        </div>
      ) : null}

      <StrengthPageClient
        mode={data.editingSession ? "edit" : "create"}
        session={data.editingSession}
        formError={data.formError}
        knownExercises={data.knownExercises}
        lastSession={data.lastSession}
        strengthTemplates={data.strengthTemplates}
        todaysScheduledTemplate={data.todaysScheduledTemplate}
        programPlan={data.programPlan}
        editPlan={data.editPlan}
        lastByExercise={data.lastByExercise}
        latestCreatedAt={data.latestCreatedAt}
      />

      <StrengthSessionList sessions={data.sessions} />

      {/* Reference cards, folded to one row each. */}
      <StrengthProgressionSummarySection
        summaries={data.progressionSummaries}
        collapsible
      />

      <MuscleGroupBalanceCard summary={data.muscleGroupVolume} />

      <ClassifyExerciseCard
        unclassifiedExerciseNames={data.unclassifiedExerciseNames}
        overrides={data.exerciseOverrides}
      />
    </div>
  );
}
