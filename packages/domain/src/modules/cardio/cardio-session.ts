import type { EntityId, IsoDate, IsoDateTime, UserId } from "../../shared/ids";
import type { ManualOrImportedRecordSource } from "../../shared/source";

export type CardioSessionKind =
  | "zone2"
  | "vo2"
  | "recovery"
  | "other"
  /** Steady moderately hard ride, talking difficult (program v2.23). */
  | "tempo";
export type CardioSessionCompletion =
  | "planned"
  | "completed"
  | "partial"
  | "skipped";

export type CardioSession = {
  id: EntityId;
  userId: UserId;
  trainingTemplateId: EntityId | null;
  sessionDate: IsoDate;
  startedAt: IsoDateTime | null;
  endedAt: IsoDateTime | null;
  sessionKind: CardioSessionKind;
  plannedVsCompleted: CardioSessionCompletion;
  durationMinutes: number | null;
  zone2Minutes: number | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  avgOutput: number | null;
  /** VO2 rides: average watts of each work interval, in order. */
  intervalOutputs?: number[] | null;
  /** Total output as the bike shows it, kJ. Absent on rows before 2026-10-19. */
  totalOutputKj?: number | null;
  /** Walk-jog: total minutes running and walking. */
  runMinutes?: number | null;
  walkMinutes?: number | null;
  /** Best rolling 5 min average power, watts (VO2 trend proxy). */
  best5MinWatts: number | null;
  /** Best rolling 20 min average power, watts. */
  best20MinWatts: number | null;
  /** Median heart rate while in the Zone 2 power band, after warm-up. */
  zone2HeartRate: number | null;
  cadenceMin: number | null;
  cadenceMax: number | null;
  resistanceMin: number | null;
  resistanceMax: number | null;
  intervalStructure: string | null;
  rpe: number | null;
  /** Heart rate 1 and 2 min after the hard effort (bike test, HR recovery). */
  hrPlus1Min?: number | null;
  /** Minutes at or above 85% of max heart rate (from the HR series). */
  hardMinutes?: number | null;
  hrPlus2Min?: number | null;
  /** Monthly nasal-only ride: held nasal the whole ride (pass) or not. */
  nasalOnly?: boolean | null;
  /** Minutes held nasal-only. */
  nasalMinutes?: number | null;
  distanceMeters: number | null;
  notes: string | null;
  sportType: string | null;
  source: ManualOrImportedRecordSource;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  deletedAt: IsoDateTime | null;
};
