#!/usr/bin/env python3
"""Regression: four synthetic WAVs -> merge_four_segments.py -> validate output + merge_meta."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

REPO = Path(__file__).resolve().parents[1]
MERGE = REPO / "scripts" / "merge_four_segments.py"
SR = 44100
DUR = 5.0


def write_tone_wav(path: Path, hz: float, seed: int) -> None:
    n = int(SR * DUR)
    t = np.linspace(0.0, DUR, n, endpoint=False, dtype=np.float64)
    rng = np.random.default_rng(seed)
    noise = rng.standard_normal(n).astype(np.float64) * 0.02
    y = (0.18 * np.sin(2.0 * np.pi * hz * t) + noise).astype(np.float32)
    y = np.clip(y, -1.0, 1.0)
    sf.write(str(path), y, SR, subtype="PCM_16")


def main() -> int:
    if not MERGE.is_file():
        print("missing merge_four_segments.py", file=sys.stderr)
        return 2

    freqs = (440.0, 523.25, 659.25, 783.99)
    with tempfile.TemporaryDirectory(prefix="merge_reg_") as td:
        tmp = Path(td)
        ins = []
        for i, f in enumerate(freqs):
            p = tmp / f"seg{i}.wav"
            write_tone_wav(p, f, seed=100 + i)
            ins.append(p)
        out_wav = tmp / "merged.wav"
        cmd = [sys.executable, str(MERGE), *[str(p) for p in ins], str(out_wav)]
        proc = subprocess.run(
            cmd,
            cwd=str(REPO),
            capture_output=True,
            text=True,
            timeout=300,
        )
        if proc.returncode != 0:
            print("merge failed", proc.returncode, file=sys.stderr)
            print(proc.stderr, file=sys.stderr)
            print(proc.stdout, file=sys.stderr)
            return 1
        if not out_wav.is_file() or out_wav.stat().st_size < 1000:
            print("output missing or tiny", file=sys.stderr)
            return 1
        y_out, sr = sf.read(str(out_wav), always_2d=False)
        if sr != SR:
            print("bad sr", sr, file=sys.stderr)
            return 1
        if y_out.size < SR:
            print("output too short", file=sys.stderr)
            return 1
        if not np.all(np.isfinite(y_out)):
            print("non-finite samples", file=sys.stderr)
            return 1

        meta_line = None
        for line in proc.stderr.splitlines():
            line = line.strip()
            if '"merge_meta"' in line:
                meta_line = line
        if not meta_line:
            print("no merge_meta in stderr", file=sys.stderr)
            print(proc.stderr[:2000], file=sys.stderr)
            return 1
        try:
            obj = json.loads(meta_line)
        except json.JSONDecodeError as e:
            print("bad json", e, meta_line[:200], file=sys.stderr)
            return 1
        if "merge_meta" not in obj:
            print("unexpected json shape", file=sys.stderr)
            return 1
        mm = obj["merge_meta"]
        if "median_bpm" not in mm or "chroma_shifts_semitones" not in mm:
            print("merge_meta incomplete", file=sys.stderr)
            return 1

    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
