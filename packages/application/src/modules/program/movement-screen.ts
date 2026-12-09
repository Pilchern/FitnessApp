/**
 * Movement screen from pose landmarks (hinge, push, pull, squat).
 *
 * Input is MediaPipe Pose Landmarker output: 33 points per frame, x and y
 * normalized to the frame (y down), plus a visibility score. Angles are taken
 * in pixel space so a non-square frame does not skew them.
 *
 * STATUS: protocol and limits approved by the owner 2026-12-09 (plan unlock for
 * the movement screen protocol; see docs/fitness-health-plan.md section 18).
 * They are plan content now: change them only with an owner unlock. Scoring
 * runs offline (tools/movement-screen); /program/tests shows the protocol and
 * takes the 0/1/3 by hand. The limits are still untested on real clips
 * [hypothesis] and do not feed any gate.
 *
 * Single 2D camera limits [inferred]: joint angles carry roughly 5-10 degrees
 * of error, so every limit is set wide of the line it guards. Pain cannot be
 * seen on video; it stays a manual input and forces a 0.
 */

export type PosePoint = { x: number; y: number; visibility?: number };
/** One video frame; `points` is empty when no body was found. */
export type PoseFrame = { tMs: number; points: PosePoint[] };
export type MovementPatternKey = "hinge" | "push" | "pull" | "squat";
export type MovementView = "side" | "front";
export type MovementClip = {
  pattern: MovementPatternKey;
  view: MovementView;
  width: number;
  height: number;
  frames: PoseFrame[];
};

/** MediaPipe Pose landmark indices. L/R are the person's own sides. */
export const LM = {
  nose: 0,
  shoulder: { L: 11, R: 12 },
  elbow: { L: 13, R: 14 },
  wrist: { L: 15, R: 16 },
  hip: { L: 23, R: 24 },
  knee: { L: 25, R: 26 },
  ankle: { L: 27, R: 28 },
  heel: { L: 29, R: 30 },
  toe: { L: 31, R: 32 },
} as const;
type Side = "L" | "R";

/** Approved limits 2026-12-09 [hypothesis until real clips]; see above. */
export const MOVEMENT_SCREEN_THRESHOLDS = {
  minVisibility: 0.5,
  /** Share of frames that must show every point a pattern needs. */
  minUsableShare: 0.8,
  squat: {
    /** Box at knee height: the bottom should reach about 90 degrees. */
    maxKneeAngleAtBottom: 100,
    /** Torso no more than this far ahead of the shin (FMS-style). */
    maxTorsoMinusShin: 15,
    /** Heel rise as a share of leg length (hip to ankle). */
    maxHeelRise: 0.03,
    /** Front view: knee drift inward from the hip-ankle line, degrees. */
    maxKneeIn: 10,
    maxKneeInDiff: 5,
  },
  hinge: {
    minTorsoLeanAtBottom: 45,
    /** Soft knee, not a squat: at most ~35 degrees of knee bend. */
    minKneeAngleAtBottom: 145,
    maxShinLeanAtBottom: 10,
  },
  push: {
    maxElbowAtBottom: 90,
    minElbowAtTop: 160,
    /** Shoulder-hip-ankle angle; sag or pike both drop it below 180. */
    minBodyLine: 165,
  },
  pull: {
    minElbowAtBottom: 160,
    /** Hip sway across the set as a share of torso length. */
    maxHipSway: 0.15,
  },
};
export type MovementThresholds = typeof MOVEMENT_SCREEN_THRESHOLDS;

/** Filming setup and movements (approved 2026-12-09). Shown on /program/tests. */
export const MOVEMENT_SCREEN_PROTOCOL: {
  setup: string[];
  patterns: { pattern: MovementPatternKey; movement: string; film: string }[];
  scoring: string;
} = {
  setup: [
    "Phone on a tripod at hip height, about 3 m away, landscape, 60 fps if available.",
    "Whole body plus about 30 cm of floor in frame. Same spot and light every test week.",
    "Side views: left (operated) side to the camera. Bodyweight only.",
    "5 reps per clip, 2 sets per pattern so the numbers can be checked for repeatability.",
  ],
  patterns: [
    {
      pattern: "squat",
      movement: "Bodyweight squat to a knee-height box, arms forward.",
      film: "Side and front.",
    },
    {
      pattern: "hinge",
      movement: "Bodyweight hip hinge, dowel along the back.",
      film: "Side.",
    },
    {
      pattern: "push",
      movement: "Push-up from the toes (no kneeling).",
      film: "Side.",
    },
    {
      pattern: "pull",
      movement:
        "Chin-up. Reach the bar from the bench; step down with the right leg.",
      film: "Side.",
    },
  ],
  scoring:
    "0 = pain. 1 = any check out of range. 3 = all checks in range. Squat: knee at the bottom 100° or less, torso lean no more than 15° past the shin, heel rise 3% of leg length or less, each knee drifts in 10° or less, left minus right 5° or less. Hinge: torso 45° or more forward, knee 145° or more, shin within 10° of vertical. Push: elbow 90° or less at the bottom and 160° or more at the top, shoulder-hip-ankle line 165° or more. Pull: nose at or above the hands at the top, elbow 160° or more in the hang, hip sway 15% of torso length or less.",
};

export type MovementCheck = {
  key: string;
  label: string;
  unit: "deg" | "ratio";
  /** One value per rep (or one for whole-set checks). */
  perRep: number[];
  /** Median of `perRep`; the value judged against the limit. */
  value: number;
  limit: number;
  /** "max": value must be at or under the limit; "min": at or over. */
  kind: "max" | "min";
  pass: boolean;
};

export type MovementAnalysis = {
  pattern: MovementPatternKey;
  view: MovementView;
  /** Side view: the side nearer the camera. Null for front view. */
  sideFilmed: Side | null;
  reps: number;
  checks: MovementCheck[];
  /** Set when the clip cannot be scored; checks are then empty. */
  unscorable: string | null;
};

// Geometry ---------------------------------------------------------------------------

type Pt = { x: number; y: number };

/** Angle at b between b->a and b->c, degrees 0-180. */
export function jointAngle(a: Pt, b: Pt, c: Pt): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (n === 0) return 0;
  const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y) / n));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Tilt of the segment lower->upper away from straight up, degrees 0-180. */
export function tiltFromVertical(lower: Pt, upper: Pt): number {
  return jointAngle({ x: lower.x, y: lower.y - 1 }, lower, upper);
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function percentile(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
}

function smooth(xs: number[], w = 5): number[] {
  const h = Math.floor(w / 2);
  return xs.map((_, i) => {
    const lo = Math.max(0, i - h);
    const hi = Math.min(xs.length, i + h + 1);
    let sum = 0;
    for (let j = lo; j < hi; j++) sum += xs[j];
    return sum / (hi - lo);
  });
}

// Reps -------------------------------------------------------------------------------

export type Rep = { start: number; peak: number; end: number };

/**
 * Reps from a signal that rises during each rep (deeper = higher). A rep is a
 * run of frames above the midpoint between the signal's 10th and 90th
 * percentiles; its peak is the highest frame in the run.
 */
export function detectReps(
  signal: number[],
  minRange: number,
  minFrames = 3,
): Rep[] {
  if (signal.length < minFrames) return [];
  const s = smooth(signal);
  const lo = percentile(s, 0.1);
  const hi = percentile(s, 0.9);
  if (hi - lo < minRange) return [];
  const mid = lo + (hi - lo) / 2;
  const reps: Rep[] = [];
  let start = -1;
  for (let i = 0; i <= s.length; i++) {
    const above = i < s.length && s[i] > mid;
    if (above && start < 0) start = i;
    if (!above && start >= 0) {
      if (i - start >= minFrames) {
        let peak = start;
        for (let j = start; j < i; j++) if (s[j] > s[peak]) peak = j;
        reps.push({ start, peak, end: i - 1 });
      }
      start = -1;
    }
  }
  return reps;
}

// Analysis ---------------------------------------------------------------------------

const REQUIRED: Record<MovementPatternKey, (keyof typeof LM)[]> = {
  squat: ["shoulder", "hip", "knee", "ankle", "heel"],
  hinge: ["shoulder", "hip", "knee", "ankle"],
  push: ["shoulder", "elbow", "wrist", "hip", "ankle"],
  pull: ["shoulder", "elbow", "wrist", "hip"],
};

function idx(name: keyof typeof LM, side: Side): number {
  const v = LM[name];
  return typeof v === "number" ? v : v[side];
}

function check(
  key: string,
  label: string,
  unit: MovementCheck["unit"],
  perRep: number[],
  limit: number,
  kind: MovementCheck["kind"],
): MovementCheck {
  const value = median(perRep);
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return {
    key,
    label,
    unit,
    perRep: perRep.map(r),
    value: r(value),
    limit,
    kind,
    pass: kind === "max" ? value <= limit : value >= limit,
  };
}

/** Knee drift toward the midline from the hip-ankle line, degrees (+ = in). */
export function kneeInDegrees(hip: Pt, knee: Pt, ankle: Pt, midX: number) {
  const dev = 180 - jointAngle(hip, knee, ankle);
  const t = ankle.y === hip.y ? 0 : (knee.y - hip.y) / (ankle.y - hip.y);
  const lineX = hip.x + t * (ankle.x - hip.x);
  return Math.abs(knee.x - midX) < Math.abs(lineX - midX) ? dev : -dev;
}

export function analyzeMovementClip(
  clip: MovementClip,
  th: MovementThresholds = MOVEMENT_SCREEN_THRESHOLDS,
): MovementAnalysis {
  const { pattern, view } = clip;
  const base = { pattern, view, reps: 0, checks: [] as MovementCheck[] };
  if (view === "front" && pattern !== "squat") {
    return {
      ...base,
      sideFilmed: null,
      unscorable: "Front view is only scored for the squat.",
    };
  }

  const px = (p: PosePoint): Pt => ({
    x: p.x * clip.width,
    y: p.y * clip.height,
  });
  const vis = (p: PosePoint | undefined) => p?.visibility ?? 1;

  let sideFilmed: Side | null = null;
  if (view === "side") {
    const score = (s: Side) =>
      median(
        clip.frames
          .filter((f) => f.points.length > 0)
          .map((f) =>
            median(REQUIRED[pattern].map((n) => vis(f.points[idx(n, s)]))),
          ),
      );
    sideFilmed = score("L") >= score("R") ? "L" : "R";
  }
  const needSides: Side[] = sideFilmed ? [sideFilmed] : ["L", "R"];
  const needIdx = needSides.flatMap((s) =>
    REQUIRED[pattern].map((n) => idx(n, s)),
  );
  const frames = clip.frames.filter(
    (f) =>
      f.points.length > 0 &&
      needIdx.every((i) => vis(f.points[i]) >= th.minVisibility),
  );
  if (
    clip.frames.length === 0 ||
    frames.length / clip.frames.length < th.minUsableShare
  ) {
    return {
      ...base,
      sideFilmed,
      unscorable: `Body not clearly visible: ${frames.length} of ${clip.frames.length} frames usable. Keep the whole body, feet included, in frame.`,
    };
  }

  const P = (f: PoseFrame, n: keyof typeof LM, s: Side) =>
    px(f.points[idx(n, s)]);
  const s = sideFilmed ?? "L";
  const legLen = median(
    frames.map((f) => dist(P(f, "hip", s), P(f, "ankle", s))),
  );
  const torsoLen = median(
    frames.map((f) => dist(P(f, "hip", s), P(f, "shoulder", s))),
  );

  // Signal that rises into each rep.
  const hipY = (f: PoseFrame) =>
    view === "front"
      ? (P(f, "hip", "L").y + P(f, "hip", "R").y) / 2
      : P(f, "hip", s).y;
  const signal = frames.map((f) => {
    switch (pattern) {
      case "squat":
        return hipY(f) / legLen;
      case "hinge":
        return tiltFromVertical(P(f, "hip", s), P(f, "shoulder", s)) / 90;
      case "push":
        return P(f, "shoulder", s).y / torsoLen;
      case "pull":
        return -P(f, "shoulder", s).y / torsoLen;
    }
  });
  const reps = detectReps(signal, 0.1);
  if (reps.length === 0) {
    return {
      ...base,
      sideFilmed,
      unscorable: "No reps found. Film at least 3 full reps.",
    };
  }
  const at = (r: Rep) => frames[r.peak];
  const during = (r: Rep) => frames.slice(r.start, r.end + 1);
  /** Frames between the previous rep (or clip start) and this one. */
  const before = (i: number) =>
    frames.slice(i === 0 ? 0 : reps[i - 1].end + 1, reps[i].start + 1);

  const checks: MovementCheck[] = [];
  const kneeAng = (f: PoseFrame) =>
    jointAngle(P(f, "hip", s), P(f, "knee", s), P(f, "ankle", s));
  const torsoLean = (f: PoseFrame) =>
    tiltFromVertical(P(f, "hip", s), P(f, "shoulder", s));
  const shinLean = (f: PoseFrame) =>
    tiltFromVertical(P(f, "ankle", s), P(f, "knee", s));
  const elbowAng = (f: PoseFrame) =>
    jointAngle(P(f, "shoulder", s), P(f, "elbow", s), P(f, "wrist", s));

  if (pattern === "squat" && view === "side") {
    const t = th.squat;
    const heel0 = median(frames.slice(0, 5).map((f) => P(f, "heel", s).y));
    checks.push(
      check(
        "knee_at_bottom",
        "Knee angle at the bottom",
        "deg",
        reps.map((r) => kneeAng(at(r))),
        t.maxKneeAngleAtBottom,
        "max",
      ),
      check(
        "torso_minus_shin",
        "Torso lean minus shin lean at the bottom",
        "deg",
        reps.map((r) => torsoLean(at(r)) - shinLean(at(r))),
        t.maxTorsoMinusShin,
        "max",
      ),
      check(
        "heel_rise",
        "Heel rise (share of leg length)",
        "ratio",
        reps.map((r) =>
          Math.max(
            0,
            ...during(r).map((f) => (heel0 - P(f, "heel", s).y) / legLen),
          ),
        ),
        t.maxHeelRise,
        "max",
      ),
    );
  } else if (pattern === "squat") {
    const t = th.squat;
    const kin = (f: PoseFrame, side: Side) => {
      const midX = (P(f, "hip", "L").x + P(f, "hip", "R").x) / 2;
      return kneeInDegrees(
        P(f, "hip", side),
        P(f, "knee", side),
        P(f, "ankle", side),
        midX,
      );
    };
    const maxIn = (r: Rep, side: Side) =>
      Math.max(...during(r).map((f) => kin(f, side)));
    const l = reps.map((r) => maxIn(r, "L"));
    const rr = reps.map((r) => maxIn(r, "R"));
    checks.push(
      check(
        "knee_in_L",
        "Left knee drift inward (max per rep)",
        "deg",
        l,
        t.maxKneeIn,
        "max",
      ),
      check(
        "knee_in_R",
        "Right knee drift inward (max per rep)",
        "deg",
        rr,
        t.maxKneeIn,
        "max",
      ),
      check(
        "knee_in_diff",
        "Left minus right knee drift",
        "deg",
        l.map((x, i) => Math.abs(x - rr[i])),
        t.maxKneeInDiff,
        "max",
      ),
    );
  } else if (pattern === "hinge") {
    const t = th.hinge;
    checks.push(
      check(
        "torso_at_bottom",
        "Torso lean at the bottom",
        "deg",
        reps.map((r) => torsoLean(at(r))),
        t.minTorsoLeanAtBottom,
        "min",
      ),
      check(
        "knee_at_bottom",
        "Knee angle at the bottom",
        "deg",
        reps.map((r) => kneeAng(at(r))),
        t.minKneeAngleAtBottom,
        "min",
      ),
      check(
        "shin_at_bottom",
        "Shin lean at the bottom",
        "deg",
        reps.map((r) => shinLean(at(r))),
        t.maxShinLeanAtBottom,
        "max",
      ),
    );
  } else if (pattern === "push") {
    const t = th.push;
    const line = (f: PoseFrame) =>
      jointAngle(P(f, "shoulder", s), P(f, "hip", s), P(f, "ankle", s));
    checks.push(
      check(
        "elbow_at_bottom",
        "Elbow angle at the bottom",
        "deg",
        reps.map((r) => elbowAng(at(r))),
        t.maxElbowAtBottom,
        "max",
      ),
      check(
        "elbow_at_top",
        "Elbow angle at the top",
        "deg",
        reps.map((_, i) => Math.max(...before(i).map(elbowAng))),
        t.minElbowAtTop,
        "min",
      ),
      check(
        "body_line",
        "Shoulder-hip-ankle line (lowest in rep)",
        "deg",
        reps.map((r) => Math.min(...during(r).map(line))),
        t.minBodyLine,
        "min",
      ),
    );
  } else {
    const t = th.pull;
    const hipX = frames.map((f) => P(f, "hip", s).x);
    checks.push(
      check(
        "nose_over_hands",
        "Nose above the hands at the top (share of torso)",
        "ratio",
        reps.map(
          (r) =>
            (P(at(r), "wrist", s).y - px(at(r).points[LM.nose]).y) / torsoLen,
        ),
        0,
        "min",
      ),
      check(
        "elbow_at_bottom",
        "Elbow angle in the hang",
        "deg",
        reps.map((_, i) => Math.max(...before(i).map(elbowAng))),
        t.minElbowAtBottom,
        "min",
      ),
      check(
        "hip_sway",
        "Hip sway across the set (share of torso)",
        "ratio",
        [(Math.max(...hipX) - Math.min(...hipX)) / torsoLen],
        t.maxHipSway,
        "max",
      ),
    );
  }

  return { ...base, sideFilmed, reps: reps.length, checks, unscorable: null };
}

/**
 * 0/1/3 (approved 2026-12-09): pain = 0; any check out of range = 1; all in = 3.
 * Null when any clip could not be scored.
 */
export function movementScore(
  analyses: MovementAnalysis[],
  pain: boolean,
): 0 | 1 | 3 | null {
  if (pain) return 0;
  if (analyses.length === 0 || analyses.some((a) => a.unscorable)) return null;
  return analyses.every((a) => a.checks.every((c) => c.pass)) ? 3 : 1;
}
