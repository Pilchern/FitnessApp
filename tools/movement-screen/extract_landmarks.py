"""Video -> pose landmarks JSON for the movement screen scorer.

Usage:
  python -m venv .venv && .venv/bin/pip install -r requirements.txt
  .venv/bin/python extract_landmarks.py squat_side.mov squat_side.json

Runs MediaPipe Pose Landmarker (heavy) on every frame, locally. The model
(~30 MB) is downloaded once to ~/.cache/fitness-app/. Output shape matches
MovementClip minus pattern/view, which score.mts adds:
  {"width", "height", "fps", "frames": [{"tMs", "points": [{x, y, visibility}]}]}
"""

import json
import sys
import urllib.request
from pathlib import Path

import cv2
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision

MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
    "pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task"
)
MODEL_PATH = Path.home() / ".cache" / "fitness-app" / "pose_landmarker_heavy.task"


def model_path() -> str:
    if not MODEL_PATH.exists():
        MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
        print(f"Downloading pose model to {MODEL_PATH} ...", file=sys.stderr)
        urllib.request.urlretrieve(MODEL_URL, MODEL_PATH)
    return str(MODEL_PATH)


def extract(video: str) -> dict:
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise SystemExit(f"Cannot open {video}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    opts = vision.PoseLandmarkerOptions(
        base_options=mpt.BaseOptions(model_asset_path=model_path()),
        running_mode=vision.RunningMode.VIDEO,
        num_poses=1,
    )
    frames = []
    width = height = 0
    last_ts = -1
    with vision.PoseLandmarker.create_from_options(opts) as landmarker:
        i = 0
        while True:
            ok, bgr = cap.read()
            if not ok:
                break
            height, width = bgr.shape[:2]
            # Timestamps must strictly increase; fall back to the frame count.
            ts = int(cap.get(cv2.CAP_PROP_POS_MSEC)) or int(i * 1000 / fps)
            ts = max(ts, last_ts + 1)
            last_ts = ts
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            res = landmarker.detect_for_video(
                mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), ts
            )
            points = []
            if res.pose_landmarks:
                points = [
                    {
                        "x": round(p.x, 5),
                        "y": round(p.y, 5),
                        "visibility": round(p.visibility or 0.0, 3),
                    }
                    for p in res.pose_landmarks[0]
                ]
            frames.append({"tMs": ts, "points": points})
            i += 1
    cap.release()
    found = sum(1 for f in frames if f["points"])
    print(f"{video}: body found in {found} of {len(frames)} frames", file=sys.stderr)
    return {"width": width, "height": height, "fps": fps, "frames": frames}


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: extract_landmarks.py VIDEO OUT.json")
    Path(sys.argv[2]).write_text(json.dumps(extract(sys.argv[1])))
