import type {
  CardioWeeklyTotals,
  SparseTrendPoint,
} from "@fitness-app/application";
import type {
  CardioSession,
  CardioSessionCompletion,
} from "@fitness-app/domain";

export type CardioTemplatePreset = {
  id: string;
  name: string;
  sessionKind: CardioSession["sessionKind"];
  targetDurationMinutes: number | null;
  intervalStructure: string | null;
  helperText: string | null;
};

export type CardioPageData = {
  templates: CardioTemplatePreset[];
  sessions: CardioSession[];
  weeklyTotals: CardioWeeklyTotals;
  /** Sum of targetZone2Minutes over scheduled cardio templates; null if unset. */
  zone2TargetMinutes: number | null;
  /** Settings Zone 2 band, "130-145". */
  zone2Band: string;
  /** Progress metrics: Zone 2 avg output and mean VO2 interval output. */
  zone2OutputTrend: SparseTrendPoint[];
  intervalOutputTrend: SparseTrendPoint[];
  editingSession: CardioSession | null;
  formError?: string;
};

export type CardioActionState = {
  error?: string;
  fieldErrors?: Record<string, string>;
};

export type CardioFormValues = {
  id?: string;
  trainingTemplateId: string;
  sessionDate: string;
  sessionKind: CardioSession["sessionKind"];
  plannedVsCompleted: CardioSessionCompletion;
  durationMinutes: string;
  avgHeartRate: string;
  maxHeartRate: string;
  avgOutput: string;
  /** VO2 rides: average watts per work interval (4 inputs). */
  intervalOutputs: [string, string, string, string];
  totalOutputKj: string;
  runMinutes: string;
  walkMinutes: string;
  cadenceMin: string;
  cadenceMax: string;
  resistanceMin: string;
  resistanceMax: string;
  intervalStructure: string;
  rpe: string;
  /** Bike test / HR recovery: HR 1 and 2 min after the effort. */
  hrPlus1Min: string;
  hrPlus2Min: string;
  /** Monthly nasal-only ride: "" (not one), "pass" or "fail". */
  nasalOnly: "" | "pass" | "fail";
  nasalMinutes: string;
  notes: string;
};
