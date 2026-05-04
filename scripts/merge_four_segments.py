#!/usr/bin/env python3
"""
Merge four WAV segments with librosa (tempo / beats / downbeats) + numpy + pydub.

Rules (MVP implementation):
- Estimate per-file tempo with librosa; report average BPM (JSON stderr optional).
- Cut previous segment at last downbeat in the final ~25% of audio.
- Start next segment at first downbeat (4/4: every 4th beat from beat_track).
- Overlap 3s crossfade with logarithmic curves between previous body+tail mix and next main.
- 50ms logarithmic micro-fade on the overlap mix chunk edges to reduce clicks.
- Tail: add previous tail samples onto next segment's pre-downbeat region (additive, length-limited).
- Energy: scale start of next segment (pre+early main) if RMS in overlap region is much higher than previous tail region.

Usage:
  python scripts/merge_four_segments.py in1.wav in2.wav in3.wav in4.wav out.wav
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import librosa
import numpy as np
from pydub import AudioSegment


SR = 44100
HOP = 512
OVERLAP_SEC = 3.0
MICRO_MS = 50


def load_mono(path: str) -> np.ndarray:
    y, _sr = librosa.load(path, sr=SR, mono=True)
    return y.astype(np.float32)


def tempo_bpm(y: np.ndarray) -> float:
    tempo, _ = librosa.beat.beat_track(y=y, sr=SR, hop_length=HOP)
    arr = np.asarray(tempo, dtype=np.float64).ravel()
    if arr.size == 0:
        return 120.0
    return float(np.mean(arr))


def beat_samples(y: np.ndarray) -> np.ndarray:
    _, beats = librosa.beat.beat_track(y=y, sr=SR, hop_length=HOP)
    return librosa.frames_to_samples(beats, hop_length=HOP).astype(int)


def downbeat_samples(beats_samp: np.ndarray) -> np.ndarray:
    if beats_samp.size == 0:
        return beats_samp
    return beats_samp[::4]


def last_downbeat_sample(y: np.ndarray) -> int:
    n = len(y)
    beats = beat_samples(y)
    dbs = downbeat_samples(beats)
    if dbs.size == 0:
        return int(n * 0.85)
    start_region = int(0.75 * n)
    cand = dbs[dbs >= start_region]
    if cand.size == 0:
        return int(dbs[-1])
    return int(cand[-1])


def first_downbeat_sample(y: np.ndarray) -> int:
    dbs = downbeat_samples(beat_samples(y))
    if dbs.size == 0:
        return 0
    return int(max(0, dbs[0]))


def rms(x: np.ndarray) -> float:
    if x.size == 0:
        return 1e-8
    return float(np.sqrt(np.mean(np.square(x), dtype=np.float64) + 1e-12))


def log_fade_out(n: int) -> np.ndarray:
    t = np.linspace(0.0, 1.0, n, dtype=np.float64)
    return (1.0 - (np.log1p(t * (np.e - 1.0)) / np.log(np.e))).astype(np.float32)


def log_fade_in(n: int) -> np.ndarray:
    return log_fade_out(n)[::-1].astype(np.float32)


def micro_fade_edges(chunk: np.ndarray, sr: int, ms: float = MICRO_MS) -> np.ndarray:
    n = max(2, int(ms * sr / 1000.0))
    n = min(n, len(chunk) // 2)
    if n <= 1:
        return chunk
    out = chunk.astype(np.float64, copy=True)
    fi = log_fade_in(n).astype(np.float64)
    fo = log_fade_out(n).astype(np.float64)
    out[:n] *= fi
    out[-n:] *= fo
    return out.astype(np.float32)


def crossfade_log(left: np.ndarray, right: np.ndarray, sr: int, overlap_sec: float) -> np.ndarray:
    ol = int(overlap_sec * sr)
    if len(left) < ol + 2 or len(right) < ol + 2:
        return np.concatenate([left, right])
    a = left[-ol:].astype(np.float64)
    b = right[:ol].astype(np.float64)
    ra = rms(a)
    rb = rms(b)
    g = ra / (rb + 1e-12)
    g = float(np.clip(g, 0.25, 4.0))
    b = b * g
    fo = log_fade_out(ol).astype(np.float64)
    fi = log_fade_in(ol).astype(np.float64)
    mixed = (a * fo + b * fi).astype(np.float32)
    mixed = micro_fade_edges(mixed, sr)
    return np.concatenate([left[:-ol], mixed, right[ol:]]).astype(np.float32)


def merge_pair(prev_y: np.ndarray, next_y: np.ndarray, sr: int) -> np.ndarray:
    win = min(sr, len(prev_y), len(next_y))
    if win > 64:
        r_prev = rms(prev_y[-win:])
        r_next = rms(next_y[:win])
        if r_next > r_prev * 1.15:
            g = float(np.clip(r_prev / (r_next + 1e-12), 0.25, 4.0))
            next_y = np.clip(next_y.astype(np.float64) * g, -1.0, 1.0).astype(np.float32)

    cut = last_downbeat_sample(prev_y)
    cut = int(np.clip(cut, 1, len(prev_y) - 2))
    db0 = first_downbeat_sample(next_y)
    db0 = int(np.clip(db0, 0, len(next_y) - 2))

    prev_body = prev_y[:cut]
    prev_tail = prev_y[cut:]
    next_pre = next_y[:db0]
    next_main = next_y[db0:]

    lim = min(len(prev_tail), len(next_pre))
    if lim > 0:
        mixed_pre = next_pre.astype(np.float64, copy=True)
        mixed_pre[:lim] += prev_tail[:lim].astype(np.float64)
        mixed_pre = np.clip(mixed_pre, -1.0, 1.0).astype(np.float32)
        tail_rest = prev_tail[lim:]
    else:
        mixed_pre = next_pre
        tail_rest = prev_tail

    left_all = np.concatenate([prev_body, mixed_pre]).astype(np.float32)
    if tail_rest.size > 0:
        left_all = np.concatenate([left_all, tail_rest]).astype(np.float32)

    return crossfade_log(left_all, next_main, sr, OVERLAP_SEC)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("inputs", nargs=4, help="Four WAV inputs in order")
    ap.add_argument("output", help="Output WAV path")
    args = ap.parse_args()

    paths = [Path(p).resolve() for p in args.inputs]
    out_path = Path(args.output).resolve()

    ys = [load_mono(str(p)) for p in paths]
    bpms = [tempo_bpm(y) for y in ys]
    meta = {"avg_bpm": float(np.mean(bpms)), "per_segment_bpm": bpms}
    print(json.dumps({"merge_meta": meta}), file=sys.stderr)

    acc = ys[0]
    for nxt in ys[1:]:
        acc = merge_pair(acc, nxt, SR)

    acc = np.clip(acc.astype(np.float64), -1.0, 1.0).astype(np.float32)
    pcm = (acc * 32767.0).astype(np.int16)
    audio = AudioSegment(
        pcm.tobytes(),
        frame_rate=SR,
        sample_width=2,
        channels=1,
    )
    audio.export(str(out_path), format="wav")

    return 0


if __name__ == "__main__":
    sys.exit(main())
