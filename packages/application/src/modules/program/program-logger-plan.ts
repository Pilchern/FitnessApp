import type {
  ExerciseMeasure,
  ProgramExerciseCategory,
  KneeReadinessStatus,
  SideMode,
  StrengthSession,
  TrainingProgram,
} from "@fitness-app/domain";
import { KNEE_STATUS_COPY } from "./knee-readiness";
import {
  programWeekInfo,
  weekDateRange,
  type ProgramWeekInfo,
} from "./program-calendar";
import {
  isPlannedToday,
  KNEE_OFF_BLOCK,
  prescribedRepsMaxOn,
  type PlannedExercise,
  type PlannedSession,
} from "./program-plan";
import {
  DEFAULT_PROGRAM_SETTINGS,
  type ProgramSettings,
} from "./program-settings";
import { restAfterSet, type BudgetItem, type RestCall } from "./session-budget";
import {
  FIND_LOAD_REASON,
  programExerciseKey,
  pullUpLoadCue,
  suggestHoldSeconds,
  suggestLoad,
  type LoadSuggestion,
  type ProgressionSet,
} from "./program-progression";
import type { QuadDrop } from "./knee-tests";

/** One exercise for the lift logger; the template shape plus program extras. */
export type LoggerPlanExercise = {
  exerciseName: string;
  exerciseOrder: number;
  targetSets: number;
  /** Per-leg program work: extra left-leg sets after the L/R pairs. */
  leftExtraSets?: number;
  targetReps: number | null;
  targetWeight: number | null;
  targetRir: number | null;
  notes: string | null;
  sideMode?: SideMode;
  measure?: ExerciseMeasure;
  targetSeconds?: number | null;
  targetDistanceMeters?: number | null;
  /** Program work: the logger uses `targetWeight` as is. */
  program?: boolean;
  suggestion?: LoadSuggestion;
  /** Superset letter and position ("A", 1); null = straight sets. */
  supersetGroup?: string | null;
  supersetOrder?: number | null;
  /** Floor on rest between sets (s); null = the Settings rest. */
  restSecondsMin?: number | null;
  category?: ProgramExerciseCategory | null;
  /** legs: knee work, so the logger offers the optional pain-during-set field. */
  part?: "legs" | "upper";
  /**
   * Program rows: the exercise's own name and its substitute's, so a set
   * logged under either counts for this row.
   */
  aliases?: string[];
};

export type LoggerPlan = {
  name: string;
  notes: string | null;
  exercises: LoggerPlanExercise[];
};

export type ExerciseHistory = {
  sessionDate: string;
  sets: (ProgressionSet & { peakForceNewtons?: number | null })[];
  /** Newest session whose top working load beat the session before it. */
  lastIncreaseOn?: string | null;
};

function addDaysIso(isoDate: string, days: number) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** v2.28: leg extension load goes up at most once a week. */
const WEEKLY_CAP_PATTERN = /leg extension/i;
const WEEKLY_CAP_DAYS = 7;

function topWorkingLoad(sets: ExerciseHistory["sets"]) {
  return Math.max(
    0,
    ...sets.filter((s) => !s.isWarmup).map((s) => s.weight ?? 0),
  );
}

/** For each exercise, every set from the newest session that has it. */
export function lastSetsByExercise(
  sessions: Pick<StrengthSession, "sessionDate" | "sets">[],
): Record<string, ExerciseHistory> {
  const result: Record<
    string,
    ExerciseHistory & { _newerTop?: number; _newerDate?: string }
  > = {};
  const newestFirst = [...sessions].sort((a, b) =>
    b.sessionDate.localeCompare(a.sessionDate),
  );
  for (const session of newestFirst) {
    const byKey = new Map<string, ExerciseHistory["sets"]>();
    for (const set of session.sets) {
      const key = programExerciseKey(set.exerciseName);
      byKey.set(key, [
        ...(byKey.get(key) ?? []),
        {
          weight: set.weight,
          reps: set.reps,
          rir: set.rir,
          isWarmup: set.isWarmup,
          side: set.side ?? null,
          durationSeconds: set.durationSeconds ?? null,
          peakForceNewtons: set.peakForceNewtons ?? null,
          painDuring: set.painDuring ?? null,
          loadHeldReason: set.loadHeldReason ?? null,
        },
      ]);
    }
    for (const [key, sets] of byKey) {
      if (!result[key]) {
        result[key] = { sessionDate: session.sessionDate, sets };
        continue;
      }
      // Older sessions, newest first: find the latest load increase.
      const entry = result[key]!;
      if (entry.lastIncreaseOn !== undefined) continue;
      const newerTop = entry._newerTop ?? topWorkingLoad(entry.sets);
      const newerDate = entry._newerDate ?? entry.sessionDate;
      const top = topWorkingLoad(sets);
      if (newerTop > top && top > 0) entry.lastIncreaseOn = newerDate;
      else {
        entry._newerTop = top;
        entry._newerDate = session.sessionDate;
      }
    }
  }
  for (const entry of Object.values(result)) {
    delete entry._newerTop;
    delete entry._newerDate;
    if (entry.lastIncreaseOn === undefined) entry.lastIncreaseOn = null;
  }
  return result as Record<string, ExerciseHistory>;
}

/** Weeks at the end of the prior block that set a new block's starting load. */
export const PRIOR_BLOCK_WEEKS = 2;

/**
 * Every set per exercise from the last 2 weeks of the block before the one
 * running on `date`: the latest earlier block that runs its own sessions
 * (deloads repeat a block's sessions and are skipped). Empty when there is
 * no earlier block.
 */
export function priorBlockSetsByExercise(
  program: Pick<
    TrainingProgram,
    "weekAnchorDate" | "blocks" | "weeks" | "gates"
  >,
  date: string,
  sessions: Pick<StrengthSession, "sessionDate" | "sets">[],
): Record<string, ExerciseHistory> {
  const current = programWeekInfo(program, date).block;
  if (!current) return {};
  const prior = program.blocks
    .filter(
      (b) =>
        b.activation !== "manual" &&
        !b.sessionsFromBlockId &&
        b.endWeek < current.startWeek,
    )
    .sort((a, b) => b.endWeek - a.endWeek)[0];
  if (!prior) return {};
  const firstWeek = Math.max(
    prior.startWeek,
    prior.endWeek - PRIOR_BLOCK_WEEKS + 1,
  );
  const start = weekDateRange(program.weekAnchorDate, firstWeek).start;
  const end = weekDateRange(program.weekAnchorDate, prior.endWeek).end;
  const result: Record<string, ExerciseHistory> = {};
  for (const session of [...sessions].sort((a, b) =>
    a.sessionDate.localeCompare(b.sessionDate),
  )) {
    if (session.sessionDate < start || session.sessionDate > end) continue;
    for (const set of session.sets) {
      const key = programExerciseKey(set.exerciseName);
      const entry = (result[key] ??= {
        sessionDate: session.sessionDate,
        sets: [],
      });
      entry.sessionDate = session.sessionDate;
      entry.sets.push({
        weight: set.weight,
        reps: set.reps,
        rir: set.rir,
        isWarmup: set.isWarmup,
        side: set.side ?? null,
        durationSeconds: set.durationSeconds ?? null,
      });
    }
  }
  return result;
}

function suggestionCue(s: LoadSuggestion) {
  if (s.load == null) return s.reason;
  const tag =
    s.kind === "increase"
      ? "Up"
      : s.kind === "new_block"
        ? "Suggested"
        : "Same";
  return `${tag}: ${s.load} lb. ${s.reason}`;
}

export type UpperTemplateExercise = Omit<
  LoggerPlanExercise,
  | "sideMode"
  | "measure"
  | "targetSeconds"
  | "targetDistanceMeters"
  | "program"
  | "suggestion"
>;

export type BuildLiftPlanInput = {
  program: TrainingProgram;
  planned: PlannedSession;
  info: ProgramWeekInfo;
  readiness: KneeReadinessStatus | null;
  history: Record<string, ExerciseHistory>;
  /** Sets from the last 2 weeks of the prior block (priorBlockSetsByExercise). */
  priorBlock?: Record<string, ExerciseHistory>;
  /** A linked upper-body template, run after the program rows unchanged. */
  upper: { notes: string | null; exercises: UpperTemplateExercise[] } | null;
  sleepAverageHours?: number | null;
  /** Left quad crane-test drop past the setting: holds every leg increase. */
  quadDrop?: QuadDrop | null;
  /** v2.26 rising-pain knee flag on today: holds every leg load. */
  painRising?: boolean;
  /** The plan's date; enables the v2.28 weekly leg extension cap. */
  today?: string;
  settings?: ProgramSettings;
};

/** "Per side." for per-side work (logged as one row per set). */
function sideNote(p: PlannedExercise) {
  return p.exercise.sideMode === "per_side" ? "Per side." : null;
}

/** Holds that progress by +5 s: not gait drills, balance or conditioning. */
function progressesByTime(p: PlannedExercise) {
  return (
    p.exercise.measure === "time" &&
    p.exercise.category !== "mobility" &&
    p.exercise.category !== "conditioning"
  );
}

function programRow(
  p: PlannedExercise,
  input: BuildLiftPlanInput,
  settings: ProgramSettings,
): LoggerPlanExercise {
  const tempo = p.exercise.tempo ? `Tempo ${p.exercise.tempo}.` : null;
  const cue = p.exercise.cue;
  const base = {
    exerciseName: p.name,
    exerciseOrder: 0,
    targetSets: p.sets,
    leftExtraSets: p.leftExtraSets ?? 0,
    targetRir: p.scheme.rirTarget,
    sideMode: p.exercise.sideMode,
    measure: p.exercise.measure,
    program: true as const,
    supersetGroup: p.exercise.supersetGroup ?? null,
    supersetOrder: p.exercise.supersetOrder ?? null,
    restSecondsMin: p.exercise.restSecondsMin ?? null,
    category: p.exercise.category ?? null,
    part: p.part,
    aliases: [p.exercise.name, p.exercise.substituteName].filter(
      (n): n is string => n != null,
    ),
  };
  const history = input.history[programExerciseKey(p.name)];
  if (p.exercise.measure === "distance") {
    return {
      ...base,
      targetReps: null,
      targetWeight: null,
      targetRir: null,
      targetSeconds: null,
      targetDistanceMeters: p.exercise.distanceMetersTarget,
      notes:
        [sideNote(p), cue, p.exercise.notes].filter(Boolean).join(" ") || null,
    };
  }
  if (p.exercise.measure !== "reps") {
    const hold = progressesByTime(p)
      ? suggestHoldSeconds({
          targetSeconds: p.exercise.secondsTarget,
          lastSets: history?.sets ?? [],
          readiness: input.readiness,
          isDeload: input.info.isDeload,
          sleepAverageHours: input.sleepAverageHours ?? null,
          quadDrop: p.part === "legs" ? (input.quadDrop ?? null) : null,
          settings,
        })
      : null;
    return {
      ...base,
      targetReps: null,
      targetWeight: null,
      targetRir: null,
      targetSeconds: hold?.seconds ?? p.exercise.secondsTarget,
      notes:
        [
          hold && hold.kind !== "start" ? hold.reason : null,
          sideNote(p),
          tempo,
          cue,
          p.exercise.notes,
        ]
          .filter(Boolean)
          .join(" ") || null,
    };
  }
  const suggestion = suggestLoad({
    loadKind: p.loadKind,
    scheme: p.scheme,
    lastSets: history?.sets ?? [],
    priorBlockSets: input.priorBlock?.[programExerciseKey(p.name)]?.sets,
    lastRepsMax: history
      ? prescribedRepsMaxOn(input.program, p.name, history.sessionDate)
      : null,
    repLadder: repLadder(input.program),
    readiness: input.readiness,
    isDeload: input.info.isDeload,
    sleepAverageHours: input.sleepAverageHours ?? null,
    quadDrop: p.part === "legs" ? (input.quadDrop ?? null) : null,
    part: p.part,
    painRising: input.painRising ?? false,
    increaseBlockedUntil:
      WEEKLY_CAP_PATTERN.test(p.name) && history?.lastIncreaseOn
        ? addDaysIso(history.lastIncreaseOn, WEEKLY_CAP_DAYS)
        : null,
    today: input.today ?? null,
    settings,
  });
  const pullUp = pullUpLoadCue(p.name, history?.sets ?? [], settings);
  const { repsMin, repsMax } = p.scheme;
  const range =
    repsMin != null && repsMax != null && repsMin !== repsMax
      ? `${repsMin}-${repsMax} reps.`
      : null;
  return {
    ...base,
    targetReps: p.scheme.repsMax,
    targetWeight: suggestion.load,
    targetSeconds: null,
    suggestion,
    notes: [
      suggestionCue(suggestion),
      pullUp,
      range,
      sideNote(p),
      tempo,
      cue,
      p.exercise.notes,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/** Rep tops of every block, for counting steps between rep ranges. */
function repLadder(program: TrainingProgram) {
  return program.blocks
    .map((b) => b.repsMax)
    .filter((v): v is number => v != null);
}

/**
 * Today's lift for the logger, in prescription order (supersets keep their
 * letters): every row through the progression engine. On a knee day off
 * every leg row is swapped for one ROM + walk block (upper still runs, its
 * superset partners now straight sets). A linked upper template, if any,
 * follows unchanged.
 */
export function buildLiftLoggerPlan(input: BuildLiftPlanInput): LoggerPlan {
  const { planned, info, readiness } = input;
  const settings = input.settings ?? DEFAULT_PROGRAM_SETTINGS;
  const rows: LoggerPlanExercise[] = [];
  if (planned.legBlockReplaced) {
    rows.push({
      exerciseName: KNEE_OFF_BLOCK.name,
      exerciseOrder: 0,
      targetSets: 1,
      targetReps: null,
      targetWeight: null,
      targetRir: null,
      notes: `${KNEE_OFF_BLOCK.notes} ${settings.kneeOffBlockMinutes} min.`,
      measure: "time",
      targetSeconds: settings.kneeOffBlockMinutes * 60,
      sideMode: "bilateral",
      program: true,
    });
  }
  for (const p of planned.exercises.filter(isPlannedToday)) {
    if (p.part === "legs" && planned.legBlockReplaced) continue;
    rows.push(programRow(p, input, settings));
  }
  const legs = rows;
  const upper = (input.upper?.exercises ?? []).map((ex) => ({ ...ex }));

  const status = readiness ? KNEE_STATUS_COPY[readiness] : null;
  const notes = [
    `Post-op week ${info.week}${info.block ? ` · ${info.block.name}` : ""}${
      info.isDeload ? " · Deload: one set fewer, no load increases." : "."
    }`,
    status ? `Knee check: ${status.label}. ${status.detail}` : null,
    settings.warmUp
      ? `Warm-up (${settings.sessionWarmUpMinutes} min): ${settings.warmUp}.`
      : null,
    settings.gaitDrill && settings.sessionGaitDrillMinutes > 0
      ? `Gait drill (${settings.sessionGaitDrillMinutes} min): ${settings.gaitDrill}`
      : null,
    planned.session.notes,
    input.upper?.notes ?? null,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    name: `${planned.session.name} · Wk ${info.week}`,
    notes,
    exercises: [...legs, ...upper].map((ex, i) => ({
      ...ex,
      exerciseOrder: i,
    })),
  };
}

/**
 * An accessory session logged set by set (arms + shoulders): upper-body rep
 * work only, so it needs no knee check. Leg blocks, mobs and drills keep
 * the one-tap check-off.
 */
export function isLoggableBlock(session: {
  sessionType: string;
  exercises: { blockPart: string; measure: string }[];
}): boolean {
  return (
    session.sessionType === "accessory" &&
    session.exercises.length > 0 &&
    session.exercises.every(
      (e) => e.blockPart === "upper" && e.measure === "reps",
    )
  );
}

/**
 * Block history as the progression engine should read it. The last round
 * goes to failure with a lighter drop set by design, so drop sets are left
 * out and that round's RIR reads as the target; otherwise neither could
 * ever earn an increase.
 */
export function blockProgressionSets(
  sets: ExerciseHistory["sets"],
  rirTarget: number | null,
): ExerciseHistory["sets"] {
  const working = sets.filter((s) => !s.isWarmup);
  const top = topWorkingLoad(working);
  const rounds = working.filter((s) => (s.weight ?? 0) >= top);
  return rounds.map((s, i) =>
    i > 0 &&
    i === rounds.length - 1 &&
    rirTarget != null &&
    s.rir != null &&
    s.rir < rirTarget
      ? { ...s, rir: rirTarget }
      : s,
  );
}

/**
 * The logger plan for a loggable block. `sessions` are past logs of blocks
 * only: the same exercise done for other sets and reps in a lift does not
 * set the load here.
 */
export function buildBlockLoggerPlan(input: {
  program: TrainingProgram;
  planned: PlannedSession;
  info: ProgramWeekInfo;
  sessions: Pick<StrengthSession, "sessionDate" | "sets">[];
  sleepAverageHours?: number | null;
  today?: string;
  settings?: ProgramSettings;
}): LoggerPlan {
  const history = lastSetsByExercise(input.sessions);
  for (const p of input.planned.exercises) {
    const key = programExerciseKey(p.name);
    const entry = history[key];
    if (entry) {
      history[key] = {
        ...entry,
        sets: blockProgressionSets(entry.sets, p.scheme.rirTarget),
      };
    }
  }
  const plan = buildLiftLoggerPlan({
    program: input.program,
    planned: input.planned,
    info: input.info,
    // Upper body only: the knee check does not gate it.
    readiness: "normal",
    history,
    upper: null,
    sleepAverageHours: input.sleepAverageHours ?? null,
    today: input.today,
    settings: input.settings,
  });
  const { structure, notes } = input.planned.session;
  return {
    ...plan,
    notes: [structure, notes].filter(Boolean).join("\n\n"),
  };
}

/** Program rows' rest rules by exercise key; other rows keep the manual timer. */
export type RestMeta = Record<string, BudgetItem>;

export function restMetaFromPlan(exercises: LoggerPlanExercise[]): RestMeta {
  return Object.fromEntries(
    exercises
      .filter((ex) => ex.program)
      .map((ex): [string, BudgetItem] => [
        programExerciseKey(ex.exerciseName),
        {
          name: ex.exerciseName,
          sets: ex.targetSets,
          leftExtraSets: ex.leftExtraSets ?? 0,
          measure: ex.measure ?? "reps",
          sideMode: ex.sideMode ?? "bilateral",
          category: ex.category ?? null,
          secondsTarget: ex.targetSeconds ?? null,
          supersetGroup: ex.supersetGroup ?? null,
          supersetOrder: ex.supersetOrder ?? null,
          rirTarget: ex.targetRir,
          restSecondsMin: ex.restSecondsMin ?? null,
          ...(ex.part ? { part: ex.part } : {}),
        },
      ]),
  );
}

/**
 * Rest after ticking set `index` in the logger (sets as they were before
 * the tick), or null for a row with no program rest rule. Superset partners
 * count only while they still have an unticked set, so the last round of an
 * uneven pair rests like a straight set.
 */
export function restForTick(
  sets: { exerciseName: string; side?: string | null; done?: boolean }[],
  index: number,
  meta: RestMeta,
): RestCall | null {
  const set = sets[index];
  if (!set) return null;
  const item = meta[programExerciseKey(set.exerciseName)];
  if (!item) return null;
  // A left set with no right set after it (an extra left-leg set) rests
  // like the end of the pair, not "Right leg" next.
  const trailingLeft =
    set.side === "left" &&
    !sets.some(
      (s, i) =>
        i > index &&
        s.side === "right" &&
        programExerciseKey(s.exerciseName) ===
          programExerciseKey(set.exerciseName),
    );
  const side = trailingLeft
    ? null
    : set.side === "left" || set.side === "right"
      ? set.side
      : null;
  const hasOpenSet = (name: string) =>
    sets.some(
      (s, i) =>
        i !== index &&
        !s.done &&
        programExerciseKey(s.exerciseName) === programExerciseKey(name),
    );
  const group = item.supersetGroup
    ? Object.values(meta).filter(
        (m) =>
          m.supersetGroup === item.supersetGroup &&
          (m.name === item.name || hasOpenSet(m.name)),
      )
    : [item];
  return restAfterSet({ item, side, group });
}
