from __future__ import annotations
import json, os, sqlite3, threading, uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from fastapi import BackgroundTasks, FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

try:
    from .video_engine import analyze, binary, probe, render, run
except ImportError:  # Also supports running `uvicorn app:app` from backend/.
    from video_engine import analyze, binary, probe, render, run

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("EDITMATE_DATA", ROOT / "data")).resolve()
UPLOADS = DATA / "uploads"
EXPORTS = DATA / "exports"
THUMBNAILS = DATA / "thumbnails"
UPLOADS.mkdir(parents=True, exist_ok=True)
EXPORTS.mkdir(parents=True, exist_ok=True)
THUMBNAILS.mkdir(parents=True, exist_ok=True)
DB = DATA / "projects.sqlite3"
app = FastAPI(title="EDITMATE AI", version="0.1.0", description="Local-first video editing API")
JOBS: dict[str, dict[str, Any]] = {}
LOCK = threading.Lock()


def db():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    con.execute(
        "CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, source TEXT NOT NULL, meta TEXT NOT NULL, analysis TEXT, created TEXT NOT NULL, last_export TEXT)"
    )
    con.commit()
    return con


@app.on_event("startup")
def startup():
    con = db()
    con.close()


@app.get("/api/health")
def health():
    import shutil

    return {
        "status": "ok",
        "ffmpeg": bool(shutil.which("ffmpeg")),
        "ffprobe": bool(shutil.which("ffprobe")),
        "storage": "local",
        "ai": "Deterministic audiovisual heuristics; optional transcription not installed",
    }


def row_project(row):
    return {
        "id": row["id"],
        "name": row["name"],
        "meta": json.loads(row["meta"]),
        "analysis": json.loads(row["analysis"]) if row["analysis"] else None,
        "created": row["created"],
        "has_export": bool(row["last_export"]),
    }


@app.get("/api/projects")
def projects():
    con = db()
    rows = con.execute("SELECT * FROM projects ORDER BY created DESC").fetchall()
    con.close()
    return [row_project(r) for r in rows]


@app.post("/api/projects")
def upload_project(file: UploadFile = File(...)):
    allowed = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".mpeg", ".mpg"}
    suffix = Path(file.filename or "video.mp4").suffix.lower()
    if suffix not in allowed:
        raise HTTPException(
            415, "Unsupported video extension. Use MP4, MOV, MKV, WebM, AVI or M4V."
        )
    project_id = uuid.uuid4().hex[:12]
    target = UPLOADS / f"{project_id}{suffix}"
    total = 0
    try:
        with target.open("wb") as out:
            while chunk := file.file.read(1024 * 1024):
                total += len(chunk)
                if total > 20 * 1024**3:
                    raise HTTPException(413, "Maximum upload size is 20 GB.")
                out.write(chunk)
        meta = probe(target)
        if meta["duration"] <= 0:
            raise ValueError("Video duration could not be read.")
        # A thumbnail is a convenience, not a dependency; never fail a valid upload for it.
        try:
            run(
                [
                    binary("ffmpeg"),
                    "-y",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-ss",
                    str(min(1.0, meta["duration"] * 0.08)),
                    "-i",
                    str(target),
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=480:-2",
                    "-q:v",
                    "3",
                    str(THUMBNAILS / f"{project_id}.jpg"),
                ],
                timeout=60,
            )
        except Exception:
            pass
    except HTTPException:
        target.unlink(missing_ok=True)
        raise
    except Exception as exc:
        target.unlink(missing_ok=True)
        raise HTTPException(422, f"Could not read this video: {exc}")
    name = Path(file.filename or "Untitled video").stem[:120]
    created = datetime.now(timezone.utc).isoformat()
    con = db()
    con.execute(
        "INSERT INTO projects VALUES (?, ?, ?, ?, NULL, ?, NULL)",
        (project_id, name, str(target), json.dumps(meta), created),
    )
    con.commit()
    con.close()
    return {"id": project_id, "name": name, "meta": meta, "created": created}


@app.get("/api/projects/{project_id}")
def project(project_id: str):
    con = db()
    row = con.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
    con.close()
    if not row:
        raise HTTPException(404, "Project not found")
    return row_project(row)


@app.get("/api/projects/{project_id}/thumbnail")
def project_thumbnail(project_id: str):
    get_row(project_id)
    image = THUMBNAILS / f"{project_id}.jpg"
    if not image.is_file():
        raise HTTPException(404, "Thumbnail unavailable")
    return FileResponse(image, media_type="image/jpeg")


@app.get("/api/projects/{project_id}/frames/{index}")
def highlight_frame(project_id: str, index: int):
    row = get_row(project_id)
    analysis = json.loads(row["analysis"]) if row["analysis"] else None
    highlights = (analysis or {}).get("highlights", [])
    if index < 0 or index >= len(highlights):
        raise HTTPException(404, "Highlight frame not found")
    clip = highlights[index]
    target = THUMBNAILS / f"{project_id}-highlight-{float(clip['start']):.2f}.jpg"
    if not target.is_file():
        timestamp = float(clip["start"]) + min(
            2.0, float(clip["duration"]) * 0.3
        )
        try:
            run(
                [
                    binary("ffmpeg"),
                    "-y",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-ss",
                    f"{timestamp:.3f}",
                    "-i",
                    row["source"],
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=480:-2",
                    "-q:v",
                    "4",
                    str(target),
                ],
                timeout=60,
            )
        except Exception as exc:
            target.unlink(missing_ok=True)
            raise HTTPException(422, f"Could not create a frame preview: {exc}")
    return FileResponse(target, media_type="image/jpeg")


@app.get("/api/projects/{project_id}/source")
def source_video(project_id: str):
    import mimetypes

    row = get_row(project_id)
    source = Path(row["source"])
    if not source.is_file():
        raise HTTPException(404, "Original video is missing")
    return FileResponse(
        source, media_type=mimetypes.guess_type(source.name)[0] or "video/mp4", filename=source.name
    )


class AutoEdit(BaseModel):
    style: str = "Viral TikTok"
    intensity: float = Field(0.5, ge=0, le=1)
    aspect: str = "16:9"
    quality: str = "1080p"


class RenderRequest(BaseModel):
    clips: list[dict[str, float]]
    aspect: str = "16:9"
    quality: str = "1080p"
    fps: int = 30


class AnalysisSave(BaseModel):
    analysis: dict[str, Any]


def get_row(project_id):
    if len(project_id) != 12 or any(ch not in "0123456789abcdef" for ch in project_id):
        raise HTTPException(404, "Project not found")
    con = db()
    row = con.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
    con.close()
    if not row:
        raise HTTPException(404, "Project not found")
    return row


@app.put("/api/projects/{project_id}/analysis")
def save_analysis(project_id: str, body: AnalysisSave):
    get_row(project_id)
    con = db()
    con.execute(
        "UPDATE projects SET analysis=? WHERE id=?", (json.dumps(body.analysis), project_id)
    )
    con.commit()
    con.close()
    return {"saved": True, "project_id": project_id}


def set_job(job_id, **updates):
    with LOCK:
        JOBS[job_id].update(updates)


def run_auto(job_id, project_id, style, intensity, aspect, quality):
    out = None
    try:
        set_job(
            job_id, status="processing", progress=8, message="Reading video and mapping scenes…"
        )
        row = get_row(project_id)
        source = Path(row["source"])
        meta = json.loads(row["meta"])
        result = analyze(source, meta, intensity)
        style_limits = {
            "Viral TikTok": 6,
            "Gaming Montage": 8,
            "Cinematic": 4,
            "Documentary": 5,
            "Podcast": 6,
            "Fast-Paced": 9,
            "Minimalist": 4,
            "YouTube": 6,
            "Storytelling": 5,
        }
        max_clips = style_limits.get(style, 6)
        highlights = sorted(result["highlights"], key=lambda h: h["score"], reverse=True)[
            :max_clips
        ]
        highlights.sort(key=lambda h: h["start"])
        result["highlights"] = highlights
        result["style"] = style
        con = db()
        con.execute("UPDATE projects SET analysis=? WHERE id=?", (json.dumps(result), project_id))
        con.commit()
        con.close()
        set_job(
            job_id,
            progress=50,
            message="Building an edit from the strongest usable moments…",
            analysis=result,
        )
        out = EXPORTS / f"{project_id}-{job_id}.mp4"
        rendered = (
            render(
                source,
                out,
                [{"start": h["start"], "end": h["end"]} for h in highlights],
                aspect,
                quality,
                int(meta.get("fps") or 30),
            )
            if highlights
            else None
        )
        con = db()
        con.execute(
            "UPDATE projects SET analysis=?,last_export=? WHERE id=?",
            (json.dumps(result), str(out) if rendered else None, project_id),
        )
        con.commit()
        con.close()
        set_job(
            job_id,
            status="completed",
            progress=100,
            message="Analysis complete. Review your selections before sharing.",
            analysis=result,
            export={**rendered, "url": f"/api/exports/{project_id}/{job_id}"} if rendered else None,
        )
    except Exception as exc:
        if out is not None:
            out.unlink(missing_ok=True)
        set_job(
            job_id,
            status="failed",
            progress=0,
            error=str(exc),
            message="Processing stopped. Your original upload is unchanged.",
        )


@app.post("/api/projects/{project_id}/auto-edit", status_code=202)
def auto_edit(project_id: str, body: AutoEdit, tasks: BackgroundTasks):
    get_row(project_id)
    job_id = uuid.uuid4().hex[:12]
    with LOCK:
        JOBS[job_id] = {
            "id": job_id,
            "project_id": project_id,
            "status": "queued",
            "progress": 0,
            "message": "Queued for local processing…",
        }
    tasks.add_task(
        run_auto, job_id, project_id, body.style, body.intensity, body.aspect, body.quality
    )
    return {"job_id": job_id, "status": "queued"}


@app.get("/api/jobs/{job_id}")
def job(job_id: str):
    with LOCK:
        result = JOBS.get(job_id)
    if not result:
        raise HTTPException(404, "Job not found")
    return result


@app.post("/api/projects/{project_id}/render")
def render_project(project_id: str, body: RenderRequest):
    row = get_row(project_id)
    source = Path(row["source"])
    export_id = uuid.uuid4().hex[:12]
    target = EXPORTS / f"{project_id}-{export_id}.mp4"
    try:
        result = render(source, target, body.clips, body.aspect, body.quality, body.fps)
    except Exception as exc:
        target.unlink(missing_ok=True)
        raise HTTPException(422, str(exc))
    con = db()
    con.execute("UPDATE projects SET last_export=? WHERE id=?", (str(target), project_id))
    con.commit()
    con.close()
    return {**result, "url": f"/api/exports/{project_id}/{export_id}"}


@app.get("/api/exports/{project_id}/{export_id}")
def download(project_id: str, export_id: str):
    get_row(project_id)
    if len(export_id) != 12 or any(ch not in "0123456789abcdef" for ch in export_id):
        raise HTTPException(404, "Export not found")
    target = EXPORTS / f"{project_id}-{export_id}.mp4"
    if not target.is_file():
        raise HTTPException(404, "Export not found")
    return FileResponse(target, media_type="video/mp4", filename=f"editmate-{project_id}.mp4")
