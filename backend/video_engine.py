"""Local FFmpeg-powered analysis and rendering primitives for EDITMATE AI.

The default analyser uses deterministic audiovisual signals only. It does not claim
semantic understanding; optional speech transcription is provided separately.
"""

from __future__ import annotations
import json, math, os, re, shutil, subprocess
from pathlib import Path
from typing import Any


def binary(name: str) -> str:
    found = shutil.which(name)
    if not found:
        raise RuntimeError(f"{name} was not found. Install FFmpeg and make sure {name} is on PATH.")
    return found


def run(args: list[str], timeout: int = 180) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout, check=True)


def probe(path: Path) -> dict[str, Any]:
    raw = run(
        [
            binary("ffprobe"),
            "-v",
            "error",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
            str(path),
        ]
    )
    data = json.loads(raw.stdout)
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not video:
        raise ValueError("This file does not contain a video stream.")
    fmt = data.get("format", {})
    size_value = fmt.get("size")
    if size_value is None:
        size_value = path.stat().st_size
    return {
        "duration": float(fmt.get("duration", 0)),
        "width": int(video.get("width", 0)),
        "height": int(video.get("height", 0)),
        "fps": _fps(video.get("avg_frame_rate", "0/1")),
        "video_codec": video.get("codec_name", "unknown"),
        "has_audio": audio is not None,
        "audio_codec": audio.get("codec_name") if audio else None,
        "size": int(size_value),
    }


def _fps(value: str) -> float:
    try:
        a, b = value.split("/")
        return round(float(a) / float(b), 3) if float(b) else 0
    except (ValueError, ZeroDivisionError):
        return 0


def analyze(path: Path, meta: dict[str, Any], intensity: float = 0.5) -> dict[str, Any]:
    """Find shot boundaries and silence intervals; rank viable moments using explainable signals."""
    duration = meta["duration"]
    scene_times: list[float] = []
    try:
        p = run(
            [
                binary("ffmpeg"),
                "-hide_banner",
                "-i",
                str(path),
                "-vf",
                "select='gt(scene,0.32)',showinfo",
                "-an",
                "-f",
                "null",
                "-",
            ],
            timeout=600,
        )
        scene_times = [
            float(x) for x in re.findall(r"pts_time:([0-9.]+)", p.stderr) if 0 < float(x) < duration
        ]
    except subprocess.CalledProcessError as exc:
        scene_times = [
            float(x)
            for x in re.findall(r"pts_time:([0-9.]+)", exc.stderr)
            if 0 < float(x) < duration
        ]
    silence: list[tuple[float, float]] = []
    if meta["has_audio"]:
        try:
            p = run(
                [
                    binary("ffmpeg"),
                    "-hide_banner",
                    "-i",
                    str(path),
                    "-af",
                    "silencedetect=noise=-34dB:d=0.45",
                    "-vn",
                    "-f",
                    "null",
                    "-",
                ],
                timeout=600,
            )
            text = p.stderr
        except subprocess.CalledProcessError as exc:
            text = exc.stderr
        starts = re.findall(r"silence_start: ([0-9.]+)", text)
        ends = re.findall(r"silence_end: ([0-9.]+)", text)
        for i, start in enumerate(starts):
            a = float(start)
            b = float(ends[i]) if i < len(ends) else duration
            if b > a:
                silence.append((a, b))
    # Divide the source into overlapping windows; a single loudness spike is never enough.
    # Score combines scene-change density, speech/audio availability and silence penalty.
    window = max(7.0, min(18.0, 12.0 - intensity * 5))
    hop = max(4.0, window * 0.58)
    candidates = []
    start = 0.0
    while start < duration:
        end = min(duration, start + window)
        if end - start >= min(4.0, duration):
            cuts = sum(start <= t <= end for t in scene_times)
            silent = sum(max(0.0, min(end, b) - max(start, a)) for a, b in silence)
            silence_ratio = min(1.0, silent / max(0.01, end - start))
            cut_signal = min(1.0, cuts / max(1.0, (end - start) / 5.0))
            sound_signal = 0.55 if meta["has_audio"] else 0.0
            continuity = 1.0 - silence_ratio
            score = max(
                0.02, min(0.99, 0.18 + 0.42 * cut_signal + 0.25 * continuity + 0.15 * sound_signal)
            )
            # Avoid mostly silent candidates. Scores represent heuristic suitability, not viral certainty.
            if silence_ratio < 0.72:
                candidates.append(
                    {
                        "start": round(start, 2),
                        "end": round(end, 2),
                        "duration": round(end - start, 2),
                        "score": round(score, 2),
                        "scene_changes": cuts,
                        "silence_ratio": round(silence_ratio, 2),
                        "reason": _reason(cuts, silence_ratio, meta["has_audio"]),
                        "description": f"{cuts} scene change{'s' if cuts != 1 else ''}; {round((1-silence_ratio)*100)}% active-audio window",
                    }
                )
        start += hop
    # Keep highest scoring non-overlapping windows; then restore timeline order.
    selected = []
    for candidate in sorted(candidates, key=lambda c: c["score"], reverse=True):
        if all(candidate["end"] <= x["start"] or candidate["start"] >= x["end"] for x in selected):
            selected.append(candidate)
        if len(selected) >= 12:
            break
    selected.sort(key=lambda c: c["start"])
    return {
        "duration": duration,
        "scene_changes": scene_times[:500],
        "silences": [{"start": a, "end": b} for a, b in silence],
        "highlights": selected,
        "signals": [
            "FFmpeg scene-change detection",
            "FFmpeg silence detection" if meta["has_audio"] else "No audio stream detected",
            "Windowed, explainable heuristic ranking",
        ],
        "note": "Heuristic suggestions use scene changes and silence; they do not understand events, emotions or meaning. Review before export.",
    }


def _reason(cuts: int, silence: float, has_audio: bool) -> str:
    reasons = []
    if cuts:
        reasons.append(f"{cuts} visual scene change{'s' if cuts != 1 else ''}")
    if silence < 0.2 and has_audio:
        reasons.append("continuous audio")
    elif silence < 0.5 and has_audio:
        reasons.append("mostly active audio")
    if not reasons:
        reasons.append("usable continuous footage")
    return "Selected for " + " and ".join(reasons) + "."


def render(
    source: Path,
    destination: Path,
    clips: list[dict[str, float]],
    aspect: str = "16:9",
    quality: str = "1080p",
    fps: int | None = None,
) -> dict[str, Any]:
    if not clips:
        raise ValueError("Choose at least one clip before exporting.")
    source_meta = probe(source)
    duration = source_meta["duration"]
    clean = []
    for clip in clips:
        a = max(0.0, float(clip["start"]))
        b = min(duration, float(clip["end"]))
        if b - a < 0.25:
            continue
        clean.append((a, b))
    if not clean:
        raise ValueError("No valid clips remain in the edit.")
    dimensions = {
        "16:9": (1920, 1080),
        "9:16": (1080, 1920),
        "1:1": (1080, 1080),
        "4:5": (1080, 1350),
    }
    if aspect not in dimensions:
        raise ValueError("Aspect ratio must be 16:9, 9:16, 1:1 or 4:5.")
    w, h = dimensions[aspect]
    if quality == "720p":
        w, h = {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (720, 720), "4:5": (720, 900)}[
            aspect
        ]
    elif quality == "source":
        p = source_meta
        sw, sh = p["width"], p["height"]
        target_ratio = w / h
        # Create an even-sized canvas in the requested aspect without enlarging source pixels.
        w = max(2, min(sw, int(sh * target_ratio)) // 2 * 2)
        h = max(2, min(sh, int(sw / target_ratio)) // 2 * 2)
    elif quality not in ("1080p", "720p"):
        raise ValueError("Quality must be 720p, 1080p or source.")
    fps = max(1, min(120, int(fps or 30)))
    args = [binary("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error"]
    for a, b in clean:
        args += ["-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", str(source)]
    chains = []
    for i, (a, b) in enumerate(clean):
        chains.append(
            f"[{i}:v]setpts=PTS-STARTPTS,scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black,fps={fps},setsar=1[v{i}]"
        )
        # Generate silent audio when the source is silent, preserving concat compatibility.
        if source_meta["has_audio"]:
            chains.append(f"[{i}:a]asetpts=PTS-STARTPTS[a{i}]")
        else:
            chains.append(
                f"anullsrc=r=48000:cl=stereo,atrim=duration={b-a:.3f},asetpts=PTS-STARTPTS[a{i}]"
            )
    inputs = "".join(f"[v{i}][a{i}]" for i in range(len(clean)))
    chains.append(f"{inputs}concat=n={len(clean)}:v=1:a=1[outv][outa]")
    args += [
        "-filter_complex",
        ";".join(chains),
        "-map",
        "[outv]",
        "-map",
        "[outa]",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        str(destination),
    ]
    run(args, timeout=3600)
    return {
        "path": str(destination),
        "duration": round(sum(b - a for a, b in clean), 2),
        "width": w,
        "height": h,
        "fps": fps,
        "clips": len(clean),
        "bytes": destination.stat().st_size,
    }
