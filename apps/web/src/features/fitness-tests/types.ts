import type {
  FitnessTestRow,
  GatedPlaceholder,
} from "@fitness-app/application";

export type FitnessTestsPageData = {
  today: string;
  rows: FitnessTestRow[];
  placeholders: GatedPlaceholder[];
  /** Next battery week Monday, if one is set ahead. */
  nextTestWeek: string | null;
  history: { date: string; label: string; value: string }[];
};

export type FitnessTestActionState = {
  saved?: { date: string; rows: number };
  error?: string;
};
