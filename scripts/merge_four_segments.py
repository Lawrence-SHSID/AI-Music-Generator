#!/usr/bin/env python3
"""
Merge four WAV segments with librosa (tempo / beats / downbeats) + numpy + pydub.

Rules (MVP implementation):
- Estimate per-file tempo with librosa; report average/median BPM (JSON stderr).
- Global 4/4 bar length from median BPM; snap tail cut and next start to this bar grid.
- Chroma continuity: optional pitch-shift on next segment (capped).
- Crossfade overlap, micro-fades, and energy matching (configurable via CLI / env).
- On failure, fall back to short linear crossfades between full segments and still emit WAV.

Usage:
  python scripts/merge_four_segments.py in1.wav in2.wav in3.wav in4.wav out.wav
  python scripts/merge_four_segments.py ... out.wav --overlap-sec 2.5 --micro-ms 40

Env (defaults if CLI omitted): MERGE_OVERLAP_SEC, MERGE_MICRO_MS, MERGE_ENERGY_RATIO,
  MERGE_CHROMA_MAX_SEMI
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import traceback
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional, Tuple

import librosa
import numpy as np
from pydub import AudioSegment


SR = 44100
HOP = 512
DEFAULT_OVERLAP_SEC = 3.0
DEFAULT_MICRO_MS = 50.0
DEFAULT_ENERGY_RATIO = 1.15
DEFAULT_ENERGY_GAIN_MIN = 0.25
DEFAULT_ENERGY_GAIN_MAX = 4.0
DEFAULT_CHROMA_CTX_SEC = 4.5
DEFAULT_CHROMA_MAX_SEMITONES = 3


def log_event(obj: dict) -> None:
    print(json.dumps(obj, ensure_ascii=False), file=sys.stderr, flush=True)


def env_float(name: str, default: float) -> float:
    raw = os.environ.get(name)
    if raw is None or not str(raw).strip():
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def env_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None or not str(raw).strip():
        return default
    try:
        return int(round(float(raw)))
    except ValueError:
        return default


@dataclass
class MergeConfig:
    overlap_sec: float
    micro_ms: float
    energy_ratio: float
    energy_gain_min: float
    energy_gain_max: float
    chroma_ctx_sec: float
    chroma_max_semitones: int

    @staticmethod
    def from_cli_and_env(args: argparse.Namespace) -> "MergeConfig":
        ov = args.overlap_sec
        if ov is None:
            ov = env_float("MERGE_OVERLAP_SEC", DEFAULT_OVERLAP_SEC)
        micro = args.micro_ms
        if micro is None:
            micro = env_float("MERGE_MICRO_MS", DEFAULT_MICRO_MS)
        er = args.energy_ratio
        if er is None:
            er = env_float("MERGE_ENERGY_RATIO", DEFAULT_ENERGY_RATIO)
        cms = args.chroma_max_semi
        if cms is None:
            cms = env_int("MERGE_CHROMA_MAX_SEMI", DEFAULT_CHROMA_MAX_SEMITONES)
        ov = float(np.clip(ov, 0.25, 12.0))
        micro = float(np.clip(micro, 5.0, 500.0))
        er = float(np.clip(er, 1.01, 3.0))
        cms = int(np.clip(cms, 0, 12))
        return MergeConfig(
            overlap_sec=ov,
            micro_ms=micro,
            energy_ratio=er,
            energy_gain_min=DEFAULT_ENERGY_GAIN_MIN,
            energy_gain_max=DEFAULT_ENERGY_GAIN_MAX,
            chroma_ctx_sec=DEFAULT_CHROMA_CTX_SEC,
            chroma_max_semitones=cms,
        )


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


def bar_length_samples_from_bpm(bpm: float, sr: int) -> int:
    bpm = float(np.clip(bpm, 40.0, 240.0))
    quarter = (60.0 / bpm) * sr
    return int(max(1, round(4.0 * quarter)))


def snap_to_bar_grid(sample: int, anchor: int, bar_len: int, lo: int, hi: int) -> int:
    if bar_len <= 0 or hi <= lo:
        return int(np.clip(sample, lo, hi))
    k = round((sample - anchor) / float(bar_len))
    snapped = int(anchor + k * bar_len)
    return int(np.clip(snapped, lo, hi))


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


def last_downbeat_sample_snapped(
    y: np.ndarray, bar_len: int, anchor: int
) -> Tuple[int, int, int]:
    n = len(y)
    cut_lib = last_downbeat_sample(y)
    lo = max(1, int(0.75 * n))
    hi = max(lo + 1, n - 2)
    cut = snap_to_bar_grid(cut_lib, anchor, bar_len, lo, hi)
    return cut, cut_lib, anchor


def first_downbeat_sample_snapped(
    y: np.ndarray, bar_len: int
) -> Tuple[int, int]:
    db_lib = first_downbeat_sample(y)
    anchor = db_lib
    hi = max(0, len(y) - 2)
    db0 = snap_to_bar_grid(db_lib, anchor, bar_len, 0, hi)
    return db0, db_lib


def rms(x: np.ndarray) -> float:
    if x.size == 0:
        return 1e-8
    return float(np.sqrt(np.mean(np.square(x), dtype=np.float64) + 1e-12))


def mean_chroma_unit(y: np.ndarray, sr: int) -> np.ndarray:
    if y.size < max(HOP * 4, sr // 16):
        return np.ones(12, dtype=np.float64) / np.sqrt(12.0)
    chroma = librosa.feature.chroma_cqt(y=y.astype(np.float32), sr=sr, hop_length=HOP)
    v = np.mean(chroma, axis=1, dtype=np.float64)
    n = float(np.linalg.norm(v) + 1e-12)
    return (v / n).astype(np.float64)


def best_chroma_shift_semitones(c_prev: np.ndarray, c_next: np.ndarray) -> int:
    best_k = 0
    best_score = -1.0
    for k in range(12):
        rolled = np.roll(c_next, k)
        score = float(np.dot(c_prev, rolled))
        if score > best_score:
            best_score = score
            best_k = k
    if best_k > 6:
        best_k -= 12
    return int(best_k)


def apply_chroma_continuity_shift(
    prev_y: np.ndarray,
    next_y: np.ndarray,
    cut: int,
    db0: int,
    sr: int,
    cfg: MergeConfig,
) -> Tuple[np.ndarray, int]:
    ctx = int(cfg.chroma_ctx_sec * sr)
    i0 = max(0, cut - ctx)
    tail = prev_y[i0:cut]
    j1 = min(len(next_y), db0 + ctx)
    head = next_y[db0:j1]
    if tail.size < HOP * 2 or head.size < HOP * 2:
        return next_y, 0
    try:
        c_prev = mean_chroma_unit(tail, sr)
        c_next = mean_chroma_unit(head, sr)
        raw = best_chroma_shift_semitones(c_prev, c_next)
        shift = int(np.clip(raw, -cfg.chroma_max_semitones, cfg.chroma_max_semitones))
        if shift == 0:
            return next_y, 0
        shifted = librosa.effects.pitch_shift(
            next_y.astype(np.float64),
            sr=sr,
            n_steps=float(shift),
        ).astype(np.float32)
        shifted = np.clip(shifted, -1.0, 1.0).astype(np.float32)
        return shifted, shift
    except Exception as e:
        log_event(
            {
                "merge_log": {
                    "event": "chroma_shift_skipped",
                    "reason": str(e),
                }
            }
        )
        return next_y, 0


def log_fade_out(n: int) -> np.ndarray:
    t = np.linspace(0.0, 1.0, n, dtype=np.float64)
    return (1.0 - (np.log1p(t * (np.e - 1.0)) / np.log(np.e))).astype(np.float32)


def log_fade_in(n: int) -> np.ndarray:
    return log_fade_out(n)[::-1].astype(np.float32)


def micro_fade_edges(chunk: np.ndarray, sr: int, ms: float) -> np.ndarray:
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


def crossfade_log(
    left: np.ndarray,
    right: np.ndarray,
    sr: int,
    overlap_sec: float,
    micro_ms: float,
) -> np.ndarray:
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
    mixed = micro_fade_edges(mixed, sr, micro_ms)
    return np.concatenate([left[:-ol], mixed, right[ol:]]).astype(np.float32)


def merge_pair(
    prev_y: np.ndarray,
    next_y: np.ndarray,
    sr: int,
    bar_len: int,
    chroma_shifts: Optional[List[int]],
    cfg: MergeConfig,
) -> np.ndarray:
    anchor_prev = first_downbeat_sample(prev_y)
    cut, _, _ = last_downbeat_sample_snapped(prev_y, bar_len, anchor_prev)
    cut = int(np.clip(cut, 1, len(prev_y) - 2))
    db0, _ = first_downbeat_sample_snapped(next_y, bar_len)
    db0 = int(np.clip(db0, 0, len(next_y) - 2))

    next_y, ch_shift = apply_chroma_continuity_shift(prev_y, next_y, cut, db0, sr, cfg)
    if chroma_shifts is not None:
        chroma_shifts.append(ch_shift)

    win = min(sr, len(prev_y), len(next_y))
    if win > 64:
        r_prev = rms(prev_y[-win:])
        r_next = rms(next_y[:win])
        if r_next > r_prev * cfg.energy_ratio:
            g = float(
                np.clip(
                    r_prev / (r_next + 1e-12),
                    cfg.energy_gain_min,
                    cfg.energy_gain_max,
                )
            )
            next_y = np.clip(next_y.astype(np.float64) * g, -1.0, 1.0).astype(np.float32)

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

    return crossfade_log(left_all, next_main, sr, cfg.overlap_sec, cfg.micro_ms)


def fallback_concat(ys: List[np.ndarray], sr: int, micro_ms: float) -> np.ndarray:
    """Linear micro-crossfade at each boundary if main merge fails."""
    if not ys:
        return np.zeros(0, dtype=np.float32)
    acc = ys[0].astype(np.float32)
    ramp = max(2, int(micro_ms * sr / 1000.0))
    ramp = min(ramp, len(acc) // 4, 4096)
    for nxt in ys[1:]:
        nxt = nxt.astype(np.float32)
        if len(acc) < ramp + 2 or len(nxt) < ramp + 2:
            acc = np.concatenate([acc, nxt])
            continue
        a = acc[-ramp:].astype(np.float64)
        b = nxt[:ramp].astype(np.float64)
        t = np.linspace(0.0, 1.0, ramp, endpoint=False, dtype=np.float64)
        fo = (1.0 - t).astype(np.float64)
        fi = t.astype(np.float64)
        mixed = (a * fo + b * fi).astype(np.float32)
        acc = np.concatenate([acc[:-ramp], mixed, nxt[ramp:]]).astype(np.float32)
    return acc


def run_merge_core(
    ys: List[np.ndarray],
    bar_len: int,
    chroma_shifts: List[int],
    cfg: MergeConfig,
) -> np.ndarray:
    acc = ys[0]
    for nxt in ys[1:]:
        acc = merge_pair(acc, nxt, SR, bar_len, chroma_shifts, cfg)
    return acc


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("inputs", nargs=4, help="Four WAV inputs in order")
    ap.add_argument("output", help="Output WAV path")
    ap.add_argument("--overlap-sec", type=float, default=None, help="Crossfade seconds")
    ap.add_argument("--micro-ms", type=float, default=None, help="Micro-fade on overlap chunk (ms)")
    ap.add_argument(
        "--energy-ratio",
        type=float,
        default=None,
        help="Scale next head if RMS exceeds prev tail by this factor",
    )
    ap.add_argument(
        "--chroma-max-semi",
        type=int,
        default=None,
        help="Max semitone shift for chroma alignment",
    )
    args = ap.parse_args()
    cfg = MergeConfig.from_cli_and_env(args)

    paths = [Path(p).resolve() for p in args.inputs]
    out_path = Path(args.output).resolve()

    ys = [load_mono(str(p)) for p in paths]
    bpms = [tempo_bpm(y) for y in ys]
    global_bpm = float(np.median(np.asarray(bpms, dtype=np.float64)))
    bar_len = bar_length_samples_from_bpm(global_bpm, SR)
    chroma_shifts: List[int] = []
    meta: dict = {
        "avg_bpm": float(np.mean(bpms)),
        "median_bpm": global_bpm,
        "per_segment_bpm": bpms,
        "global_bar_len_samples": bar_len,
        "beat_grid": "4_4_median_bpm_snap",
        "chroma_shifts_semitones": chroma_shifts,
        "chroma_strategy": "cqt_mean_dot_max_roll_cap3",
        "transition": {
            "overlap_sec": cfg.overlap_sec,
            "micro_ms": cfg.micro_ms,
            "energy_ratio": cfg.energy_ratio,
            "chroma_max_semitones": cfg.chroma_max_semitones,
        },
    }

    try:
        acc = run_merge_core(ys, bar_len, chroma_shifts, cfg)
        meta["fallback_concat"] = False
    except Exception as e:
        tb = traceback.format_exc()
        log_event(
            {
                "merge_log": {
                    "event": "fallback_concat",
                    "error": str(e),
                    "trace_tail": tb[-1800:],
                }
            }
        )
        acc = fallback_concat(ys, SR, cfg.micro_ms)
        meta["fallback_concat"] = True
        meta["fallback_error"] = str(e)

    meta["chroma_shifts_semitones"] = list(chroma_shifts)
    log_event({"merge_meta": meta})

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
