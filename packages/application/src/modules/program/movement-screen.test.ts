import { describe, expect, it } from "vitest";
import {
  analyzeMovementClip,
  detectReps,
  MOVEMENT_SCREEN_THRESHOLDS,
  jointAngle,
  kneeInDegrees,
  LM,
  MOVEMENT_SCREEN_PROTOCOL,
  movementScore,
  tiltFromVertical,
  type MovementClip,
  type MovementPatternKey,
  type MovementView,
  type PosePoint,
} from "./movement-screen";

// Synthetic stick figures on a 1000 x 1000 frame (y down).
type P = { x: number; y: number };
const rad = (d: number) => (d * Math.PI) / 180;

function frameFrom(
  pts: Partial<Record<number, P>>,
  visL = 0.9,
  visR = 0.9,
): PosePoint[] {
  const right = new Set<number>(
    Object.values(LM).flatMap((v) => (typeof v === "number" ? [] : [v.R])),
  );
  return Array.from({ length: 33 }, (_, i) => {
    const p = pts[i] ?? { x: 500, y: 500 };
    return {
      x: p.x / 1000,
      y: p.y / 1000,
      visibility: right.has(i) ? visR : visL,
    };
  });
}

/** Same point on both sides (side view: far side hidden behind near side). */
function both(pts: Record<string, P>): Partial<Record<number, P>> {
  const out: Partial<Record<number, P>> = {};
  for (const [name, p] of Object.entries(pts)) {
    const v = LM[name as keyof typeof LM];
    if (typeof v === "number") out[v] = p;
    else {
      out[v.L] = p;
      out[v.R] = p;
    }
  }
  return out;
}

function clip(
  pattern: MovementPatternKey,
  view: MovementView,
  pose: (depth: number) => PosePoint[],
  reps = 3,
  perRep = 30,
): MovementClip {
  const frames = [];
  for (let i = 0; i < reps * perRep + 10; i++) {
    const k = i < reps * perRep ? i % perRep : 0;
    const depth = Math.sin((Math.PI * k) / perRep) ** 2;
    frames.push({ tMs: i * 33, points: pose(depth) });
  }
  return { pattern, view, width: 1000, height: 1000, frames };
}

/** Side-view leg and torso: shin/thigh/torso tilts in degrees. */
function sideBody(
  shin: number,
  thigh: number,
  torso: number,
  heelRise = 0,
  visR = 0.3,
) {
  const ankle = { x: 500, y: 900 };
  const knee = {
    x: ankle.x + 250 * Math.sin(rad(shin)),
    y: ankle.y - 250 * Math.cos(rad(shin)),
  };
  const hip = {
    x: knee.x - 250 * Math.sin(rad(thigh)),
    y: knee.y - 250 * Math.cos(rad(thigh)),
  };
  const shoulder = {
    x: hip.x + 300 * Math.sin(rad(torso)),
    y: hip.y - 300 * Math.cos(rad(torso)),
  };
  return frameFrom(
    both({
      ankle,
      knee,
      hip,
      shoulder,
      heel: { x: 480, y: 905 - heelRise },
      toe: { x: 580, y: 905 },
      elbow: shoulder,
      wrist: shoulder,
    }),
    0.9,
    visR,
  );
}

const squat =
  (torsoAtBottom: number, heelRise = 0) =>
  (d: number) =>
    sideBody(20 * d, 70 * d, torsoAtBottom * d, heelRise * d);

describe("geometry", () => {
  it("measures joint angles and tilt from vertical", () => {
    expect(
      jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }),
    ).toBeCloseTo(90);
    expect(
      jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }),
    ).toBeCloseTo(180);
    expect(tiltFromVertical({ x: 0, y: 10 }, { x: 0, y: 0 })).toBeCloseTo(0);
    expect(tiltFromVertical({ x: 0, y: 10 }, { x: 10, y: 0 })).toBeCloseTo(45);
  });

  it("signs knee drift inward as positive", () => {
    const hip = { x: 550, y: 500 };
    const ankle = { x: 570, y: 900 };
    expect(kneeInDegrees(hip, { x: 530, y: 700 }, ankle, 500)).toBeGreaterThan(
      0,
    );
    expect(kneeInDegrees(hip, { x: 600, y: 700 }, ankle, 500)).toBeLessThan(0);
  });
});

describe("detectReps", () => {
  it("counts reps and ignores a flat signal", () => {
    const sig = Array.from(
      { length: 90 },
      (_, i) => Math.sin((Math.PI * (i % 30)) / 30) ** 2,
    );
    expect(detectReps(sig, 0.15)).toHaveLength(3);
    expect(detectReps(Array(90).fill(0.5), 0.15)).toEqual([]);
  });
});

describe("analyzeMovementClip", () => {
  it("passes a clean side-view squat and picks the near side", () => {
    const a = analyzeMovementClip(clip("squat", "side", squat(30)));
    expect(a.unscorable).toBeNull();
    expect(a.sideFilmed).toBe("L");
    expect(a.reps).toBe(3);
    const knee = a.checks.find((c) => c.key === "knee_at_bottom");
    expect(knee?.value).toBeCloseTo(90, 0);
    expect(a.checks.every((c) => c.pass)).toBe(true);
    expect(movementScore([a], false)).toBe(3);
  });

  it("flags forward torso and heel rise", () => {
    const lean = analyzeMovementClip(clip("squat", "side", squat(45)));
    expect(lean.checks.find((c) => c.key === "torso_minus_shin")?.pass).toBe(
      false,
    );
    expect(movementScore([lean], false)).toBe(1);
    const heel = analyzeMovementClip(clip("squat", "side", squat(30, 40)));
    expect(heel.checks.find((c) => c.key === "heel_rise")?.pass).toBe(false);
  });

  it("finds a left knee drifting in on the front view", () => {
    // Facing the camera: the person's left is on the image right.
    const pose = (d: number) => {
      const hipY = 500 + 150 * d;
      const hipL = { x: 550, y: hipY };
      const hipR = { x: 450, y: hipY };
      const ankL = { x: 570, y: 900 };
      const ankR = { x: 430, y: 900 };
      const lineX = (h: P, a: P, y: number) =>
        h.x + ((y - h.y) / (a.y - h.y)) * (a.x - h.x);
      const kneeY = 720;
      const kneeL = { x: lineX(hipL, ankL, kneeY) - 60 * d, y: kneeY };
      const kneeR = { x: lineX(hipR, ankR, kneeY), y: kneeY };
      return frameFrom({
        [LM.shoulder.L]: { x: 560, y: hipY - 300 },
        [LM.shoulder.R]: { x: 440, y: hipY - 300 },
        [LM.hip.L]: hipL,
        [LM.hip.R]: hipR,
        [LM.knee.L]: kneeL,
        [LM.knee.R]: kneeR,
        [LM.ankle.L]: ankL,
        [LM.ankle.R]: ankR,
        [LM.heel.L]: ankL,
        [LM.heel.R]: ankR,
      });
    };
    const a = analyzeMovementClip(clip("squat", "front", pose));
    const by = (k: string) => a.checks.find((c) => c.key === k);
    expect(a.sideFilmed).toBeNull();
    expect(by("knee_in_L")?.pass).toBe(false);
    expect(by("knee_in_R")?.pass).toBe(true);
    expect(by("knee_in_diff")?.pass).toBe(false);
  });

  it("scores the hinge on torso reach and soft knees", () => {
    const good = analyzeMovementClip(
      clip("hinge", "side", (d) => sideBody(5 * d, 15 * d, 60 * d)),
    );
    expect(good.checks.every((c) => c.pass)).toBe(true);
    const squatty = analyzeMovementClip(
      clip("hinge", "side", (d) => sideBody(20 * d, 40 * d, 60 * d)),
    );
    expect(squatty.checks.find((c) => c.key === "knee_at_bottom")?.pass).toBe(
      false,
    );
  });

  const pushup = (bottomElbow: number, sag: number) => (d: number) => {
    const e = 175 - (175 - bottomElbow) * d;
    const wrist = { x: 300, y: 850 };
    const half = 150 * Math.sin(rad(e / 2));
    const shoulder = { x: 300, y: 850 - 2 * half };
    const elbow = {
      x: 300 + 150 * Math.cos(rad(e / 2)),
      y: 850 - half,
    };
    const ankle = { x: 900, y: 840 };
    const hip = {
      x: (shoulder.x + ankle.x) / 2,
      y: (shoulder.y + ankle.y) / 2 + sag,
    };
    return frameFrom(both({ wrist, elbow, shoulder, hip, ankle }), 0.9, 0.3);
  };

  it("scores push-up depth, lockout and body line", () => {
    const good = analyzeMovementClip(clip("push", "side", pushup(80, 0)));
    expect(good.checks.every((c) => c.pass)).toBe(true);
    const sag = analyzeMovementClip(clip("push", "side", pushup(80, 80)));
    expect(sag.checks.find((c) => c.key === "body_line")?.pass).toBe(false);
    const shallow = analyzeMovementClip(clip("push", "side", pushup(120, 0)));
    expect(shallow.checks.find((c) => c.key === "elbow_at_bottom")?.pass).toBe(
      false,
    );
  });

  const chinup = (hangElbow: number) => (d: number) => {
    const e = hangElbow - (hangElbow - 20) * d;
    const wrist = { x: 500, y: 200 };
    const half = 150 * Math.sin(rad(e / 2));
    const shoulder = { x: 500, y: 200 + 2 * half };
    const elbow = { x: 500 + 150 * Math.cos(rad(e / 2)), y: 200 + half };
    const hip = { x: 500, y: shoulder.y + 300 };
    return frameFrom(
      {
        ...both({ wrist, elbow, shoulder, hip }),
        [LM.nose]: { x: 510, y: shoulder.y - 140 },
      },
      0.9,
      0.3,
    );
  };

  it("scores the chin-up on the top, the hang and sway", () => {
    const good = analyzeMovementClip(clip("pull", "side", chinup(175)));
    expect(good.checks.every((c) => c.pass)).toBe(true);
    const short = analyzeMovementClip(clip("pull", "side", chinup(140)));
    expect(short.checks.find((c) => c.key === "elbow_at_bottom")?.pass).toBe(
      false,
    );
  });

  it("refuses clips it cannot score", () => {
    const hidden = analyzeMovementClip(
      clip("squat", "side", (d) => sideBody(20 * d, 70 * d, 30 * d, 0, 0.3)),
      { ...MOVEMENT_SCREEN_THRESHOLDS, minVisibility: 0.95 },
    );
    expect(hidden.unscorable).toMatch(/not clearly visible/);
    expect(movementScore([hidden], false)).toBeNull();

    const still = analyzeMovementClip(
      clip("squat", "side", () => squat(30)(0)),
    );
    expect(still.unscorable).toMatch(/No reps/);

    const front = analyzeMovementClip(clip("push", "front", pushup(80, 0)));
    expect(front.unscorable).toMatch(/only scored for the squat/);
  });

  it("scores pain as 0 whatever the video shows", () => {
    const a = analyzeMovementClip(clip("squat", "side", squat(30)));
    expect(movementScore([a], true)).toBe(0);
  });
});

describe("MOVEMENT_SCREEN_PROTOCOL", () => {
  it("covers every pattern once", () => {
    expect(
      MOVEMENT_SCREEN_PROTOCOL.patterns.map((p) => p.pattern).sort(),
    ).toEqual(["hinge", "pull", "push", "squat"]);
  });
});
