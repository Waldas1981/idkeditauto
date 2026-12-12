import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Aperture,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  AudioLines,
  BadgeCheck,
  Bell,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  Clock3,
  CloudUpload,
  Command,
  Download,
  Film,
  FolderOpen,
  Gauge,
  HardDrive,
  Image,
  Layers3,
  LoaderCircle,
  Menu,
  MessageSquareText,
  Mic2,
  Music2,
  Pause,
  Play,
  Plus,
  Scissors,
  Search,
  Settings2,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  WandSparkles,
  X,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { analyseVideo, renderVideo } from "../lib/browserVideo";
import type { BrowserAnalysis } from "../lib/browserVideo";
import { inspectVideo } from "../lib/inspectVideo";
import { loadLocalProjects, saveLocalProject } from "../lib/localProjects";

type Project = {
  id: string;
  name: string;
  meta: {
    duration: number;
    width: number;
    height: number;
    fps: number;
    has_audio: boolean;
    size: number;
  };
  analysis?: Analysis | null;
  created: string;
  has_export?: boolean;
  browser?: boolean;
  file?: File;
  previewUrl?: string;
};
type Clip = {
  start: number;
  end: number;
  duration: number;
  score: number;
  scene_changes: number;
  silence_ratio: number;
  reason: string;
  description: string;
};
type Analysis = {
  duration: number;
  scene_changes: number[];
  silences: { start: number; end: number }[];
  highlights: Clip[];
  signals: string[];
  note: string;
  style?: string;
};
type Job = {
  id: string;
  status: string;
  progress: number;
  message: string;
  analysis?: Analysis;
  export?: { url: string; duration: number; bytes: number };
  error?: string;
};
type Export = { url: string; duration: number; bytes: number };
const nav: { id: string; label: string; icon: LucideIcon; group?: string }[] = [
  { id: "home", label: "Home", icon: Layers3 },
  { id: "projects", label: "My projects", icon: FolderOpen },
  { id: "editor", label: "Auto editor", icon: WandSparkles },
  { id: "highlights", label: "Highlights", icon: Zap },
  { id: "shorts", label: "Shorts generator", icon: Clapperboard },
  { id: "timeline", label: "Timeline editor", icon: Film },
  { id: "effects", label: "Effects library", icon: Sparkles },
  { id: "templates", label: "Style presets", icon: Image },
];
const styles = [
  "Viral TikTok",
  "YouTube",
  "Gaming Montage",
  "Cinematic",
  "Documentary",
  "Podcast",
  "Fast-Paced",
  "Minimalist",
  "Storytelling",
];
const API = "/api";
const fmt = (s: number) => {
  if (!Number.isFinite(s)) return "0:00";
  const m = Math.floor(s / 60),
    sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};
const size = (n: number) =>
  n < 1024 * 1024
    ? `${Math.round(n / 1024)} KB`
    : `${(n / 1024 / 1024).toFixed(1)} MB`;

export default function App() {
  const [page, setPage] = useState("home"),
    [projects, setProjects] = useState<Project[]>([]),
    [project, setProject] = useState<Project | null>(null),
    [server, setServer] = useState<
      "checking" | "ok" | "offline" | "missing-ffmpeg"
    >("checking"),
    [busy, setBusy] = useState(""),
    [job, setJob] = useState<Job | null>(null),
    [style, setStyle] = useState(styles[0]),
    [intensity, setIntensity] = useState(0.48),
    [aspect, setAspect] = useState("16:9"),
    [quality, setQuality] = useState("1080p"),
    [exported, setExported] = useState<Export | null>(null),
    [message, setMessage] = useState(""),
    [assistant, setAssistant] = useState(""),
    [toast, setToast] = useState(""),
    [menuOpen, setMenuOpen] = useState(false),
    [playing, setPlaying] = useState(false),
    [uploadProgress, setUploadProgress] = useState(0);
  const isGitHubPages = window.location.hostname.endsWith("github.io");
  const browserMode = isGitHubPages || server !== "ok";
  const inputRef = useRef<HTMLInputElement>(null),
    videoRef = useRef<HTMLVideoElement>(null),
    pollRef = useRef<number | undefined>(undefined);
  const ping = useCallback(async () => {
    try {
      const r = await fetch(`${API}/health`);
      if (!r.ok) throw Error();
      const health = await r.json();
      if (!health.ffmpeg || !health.ffprobe) {
        setServer("missing-ffmpeg");
        return;
      }
      setServer("ok");
      const p = await fetch(`${API}/projects`);
      if (p.ok) {
        const remote: Project[] = await p.json();
        setProjects((current) => [
          ...current.filter((item) => item.browser),
          ...remote,
        ]);
      }
    } catch {
      setServer("offline");
    }
  }, []);
  useEffect(() => {
    ping();
  }, [ping]);
  useEffect(() => {
    let cancelled = false;
    let urls: string[] = [];
    loadLocalProjects()
      .then((records) => {
        if (cancelled) return;
        const restored = records.map((record) => {
          const previewUrl = URL.createObjectURL(record.file);
          urls.push(previewUrl);
          return {
            ...record,
            analysis: record.analysis as Analysis | null,
            browser: true,
            previewUrl,
          } as Project;
        });
        setProjects((current) => [
          ...restored,
          ...current.filter((item) => !item.browser),
        ]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3600);
    return () => clearTimeout(t);
  }, [toast]);
  const refreshProjects = async () => {
    try {
      const r = await fetch(`${API}/projects`);
      if (r.ok) {
        const remote: Project[] = await r.json();
        setProjects((current) => [
          ...current.filter((item) => item.browser),
          ...remote,
        ]);
      }
    } catch {}
  };
  const notify = (text: string) => setToast(text);
  const openFile = () => inputRef.current?.click();
  const persistBrowserProject = async (value: Project) => {
    if (!value.browser || !value.file) return;
    await saveLocalProject({
      id: value.id,
      name: value.name,
      file: value.file,
      meta: value.meta,
      analysis: value.analysis,
      created: value.created,
    });
  };
  const uploadInBrowser = async (file: File) => {
    setBusy("upload");
    setUploadProgress(15);
    setMessage("Opening your video locally in this browser…");
    try {
      const meta = await inspectVideo(file);
      const previewUrl = URL.createObjectURL(file);
      const next: Project = {
        id: `local-${crypto.randomUUID()}`,
        name:
          file.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Untitled video",
        file,
        previewUrl,
        meta,
        browser: true,
        created: new Date().toISOString(),
        analysis: null,
      };
      setUploadProgress(100);
      setProject(next);
      setProjects((current) => [
        next,
        ...current.filter((item) => item.id !== next.id),
      ]);
      setExported(null);
      setJob(null);
      setPage("editor");
      setMessage(
        "Video ready. Choose a style and run Auto Edit in your browser.",
      );
      try {
        await persistBrowserProject(next);
        notify(
          "Video stored privately in this browser. No install or account needed.",
        );
      } catch {
        notify(
          "Video ready in this tab. Browser storage is full, so it could not be saved for later.",
        );
      }
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "This browser could not open the video.",
      );
    } finally {
      setBusy("");
    }
  };
  const upload = async (file?: File) => {
    if (!file) return;
    if (
      !file.type.startsWith("video/") &&
      !/\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(file.name)
    ) {
      notify("Choose a video file (MP4, MOV, MKV, WebM, AVI or M4V).");
      return;
    }
    if (server !== "ok") {
      await uploadInBrowser(file);
      return;
    }
    setBusy("upload");
    setUploadProgress(0);
    setMessage("Copying video to your local project library…");
    try {
      const form = new FormData();
      form.append("file", file);
      const data: Project = await new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", `${API}/projects`);
        request.upload.onprogress = (e) => {
          if (e.lengthComputable)
            setUploadProgress(Math.round((e.loaded / e.total) * 100));
        };
        request.onload = () => {
          let body: any;
          try {
            body = JSON.parse(request.responseText);
          } catch {
            reject(Error("The local API returned an invalid response."));
            return;
          }
          if (request.status >= 200 && request.status < 300) resolve(body);
          else
            reject(Error(body.detail || `Upload failed (${request.status})`));
        };
        request.onerror = () =>
          reject(Error("Upload connection failed. Check the local API."));
        request.send(form);
      });
      const next: Project = { ...data };
      setProject(next);
      setExported(null);
      setJob(null);
      setPage("editor");
      setMessage("Video ready. Choose a style and run Auto Edit.");
      await refreshProjects();
      notify("Video added to your local project library.");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy("");
    }
  };
  const runEdit = async () => {
    if (!project) {
      openFile();
      return;
    }
    if (project.browser) {
      if (!project.file) {
        notify(
          "This browser no longer has the original file. Re-select the video to continue.",
        );
        return;
      }
      setBusy("analysis");
      setExported(null);
      const browserJob = `browser-${Date.now()}`;
      setJob({
        id: browserJob,
        status: "processing",
        progress: 1,
        message: "Starting browser engine…",
      });
      try {
        const analysis = await analyseVideo(
          project.file,
          project.meta,
          intensity,
          style,
          (message, progress) => {
            setMessage(message);
            setJob({ id: browserJob, status: "processing", progress, message });
          },
        );
        const analyzedProject: Project = {
          ...project,
          meta: { ...project.meta, has_audio: analysis.has_audio },
          analysis: analysis as Analysis,
        };
        setProject(analyzedProject);
        setProjects((current) =>
          current.map((item) =>
            item.id === project.id ? analyzedProject : item,
          ),
        );
        await persistBrowserProject(analyzedProject).catch(() => {});
        if (analysis.highlights.length) {
          const exportResult = await renderVideo(
            project.file,
            analyzedProject.meta,
            analysis.highlights,
            { aspect, quality, fps: Math.round(project.meta.fps || 30) },
            (message, progress) => {
              setMessage(message);
              setJob({
                id: browserJob,
                status: "processing",
                progress: Math.max(55, progress),
                message,
              });
            },
          );
          setExported(exportResult);
        }
        setJob({
          id: browserJob,
          status: "completed",
          progress: 100,
          message: "First cut ready. Everything stayed in your browser.",
        });
        setMessage(
          "First cut ready. Review the moments and download your export.",
        );
        notify(
          analysis.highlights.length
            ? `Browser edit ready · ${analysis.highlights.length} moments selected`
            : "Analysis complete — no suitable moments found. Try another style or intensity.",
        );
      } catch (error) {
        const errorMessage =
          error instanceof Error
            ? error.message
            : "Browser video processing failed.";
        setJob({
          id: browserJob,
          status: "failed",
          progress: 0,
          message: errorMessage,
          error: errorMessage,
        });
        notify(errorMessage);
      } finally {
        setBusy("");
      }
      return;
    }
    if (server !== "ok") {
      notify("Re-select the source video to process it in this browser.");
      return;
    }
    setBusy("analysis");
    setExported(null);
    setMessage("Starting local analysis…");
    try {
      const r = await fetch(`${API}/projects/${project.id}/auto-edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ style, intensity, aspect, quality }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.detail || "Could not start edit");
      setJob({
        id: d.job_id,
        status: "queued",
        progress: 0,
        message: "Queued for local processing…",
      });
      setMessage("Analysing the full video locally…");
      window.clearInterval(pollRef.current);
      pollRef.current = window.setInterval(async () => {
        try {
          const jr = await fetch(`${API}/jobs/${d.job_id}`);
          const j: Job = await jr.json();
          setJob(j);
          setMessage(j.message);
          if (j.analysis) {
            setProject((v) => (v ? { ...v, analysis: j.analysis } : v));
          }
          if (j.export) setExported(j.export);
          if (j.status === "completed" || j.status === "failed") {
            window.clearInterval(pollRef.current);
            setBusy("");
            if (j.status === "failed") notify(j.error || "Processing failed");
            else {
              notify(
                j.analysis?.highlights.length
                  ? `Edit ready · ${j.analysis.highlights.length} moments selected`
                  : "Analysis complete — no suitable clips found. Try a higher intensity.",
              );
              await refreshProjects();
            }
          }
        } catch {
          window.clearInterval(pollRef.current);
          setBusy("");
          notify("Lost connection to the local processing service.");
        }
      }, 850);
    } catch (e) {
      setBusy("");
      notify(e instanceof Error ? e.message : "Could not start edit");
    }
  };
  const renderSelected = async (clips: Clip[]) => {
    if (!project || !clips.length) {
      notify("Select at least one clip to export.");
      return;
    }
    setBusy("render");
    setMessage(
      project.browser
        ? "Loading browser renderer…"
        : "Rendering locally with FFmpeg…",
    );
    if (project.browser) {
      if (!project.file) {
        setBusy("");
        notify("The source file is no longer available in this browser.");
        return;
      }
      try {
        const result = await renderVideo(
          project.file,
          project.meta,
          clips,
          { aspect, quality, fps: Math.round(project.meta.fps || 30) },
          (message) => setMessage(message),
        );
        setExported(result);
        setMessage("Export ready. Download the MP4 below.");
        notify(
          "Your video was rendered in this browser. It was never uploaded.",
        );
      } catch (error) {
        notify(
          error instanceof Error ? error.message : "Browser render failed.",
        );
      } finally {
        setBusy("");
      }
      return;
    }
    try {
      const r = await fetch(`${API}/projects/${project.id}/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clips: clips.map(({ start, end }) => ({ start, end })),
          aspect,
          quality,
          fps: Math.round(project.meta.fps || 30),
        }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.detail || "Render failed");
      setExported(d);
      setMessage("Export ready. Download the MP4 below.");
      notify("Your video has been rendered on this device.");
      await refreshProjects();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Render failed");
    } finally {
      setBusy("");
    }
  };
  const saveTimeline = async (clips: Clip[]) => {
    if (!project?.analysis) return;
    const analysis = { ...project.analysis, highlights: clips };
    if (project.browser) {
      const updated = { ...project, analysis };
      setProject(updated);
      setProjects((current) =>
        current.map((item) => (item.id === project.id ? updated : item)),
      );
      try {
        await persistBrowserProject(updated);
        notify("Timeline saved in this browser.");
      } catch {
        notify(
          "Changes are active for this session but could not be saved to browser storage.",
        );
      }
      return;
    }
    try {
      const r = await fetch(`${API}/projects/${project.id}/analysis`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analysis }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.detail || "Could not save the edit");
      setProject({ ...project, analysis });
      notify("Timeline saved to your local project.");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not save timeline");
    }
  };
  const selectProject = async (p: Project) => {
    if (p.browser) {
      setProject(p);
      setExported(null);
      setJob(null);
      setPage("editor");
      return;
    }
    setProject(p);
    setExported(null);
    setJob(null);
    setPage("editor");
    try {
      const r = await fetch(`${API}/projects/${p.id}`);
      if (r.ok) setProject(await r.json());
    } catch {}
  };
  const command = () => {
    const q = assistant.trim().toLowerCase();
    if (!q) return;
    if (!project?.analysis?.highlights.length) {
      notify("Run Auto Edit first so there is a timeline to adjust.");
      return;
    }
    let clips = [...project.analysis.highlights];
    let note = "";
    if (/shorter|quick|30.second|fast/.test(q)) {
      clips = clips.map((c) => ({
        ...c,
        end: Math.min(c.end, c.start + Math.max(5, c.duration * 0.58)),
        duration: Math.min(c.duration, Math.max(5, c.duration * 0.58)),
      }));
      setStyle("Fast-Paced");
      note = "Shortened each selected moment and switched to a faster style.";
    } else if (/funny|laugh/.test(q)) {
      clips = clips.filter(
        (c) => c.score >= Math.max(0.35, ...clips.map((x) => x.score)) - 0.12,
      );
      setStyle("Viral TikTok");
      note =
        "Prioritised the strongest-scoring moments. Humour itself is not recognised by this local heuristic.";
    } else if (/cinema|dramatic/.test(q)) {
      setStyle("Cinematic");
      setAspect("16:9");
      note =
        "Changed the export style and format. No generated cinematic effects are applied.";
    } else if (/five|5 shorts|shorts|vertical|tiktok|reel/.test(q)) {
      setAspect("9:16");
      clips = clips.slice(0, 5);
      note = "Set vertical output and kept up to five selected moments.";
    } else if (/remove|boring|tight|pause|silence/.test(q)) {
      clips = clips.filter((c) => c.silence_ratio < 0.35);
      note = "Removed windows with more than 35% detected silence.";
    } else if (/exciting|best|highlight/.test(q)) {
      clips.sort((a, b) => b.score - a.score);
      clips = clips.slice(0, 4).sort((a, b) => a.start - b.start);
      note = "Kept the four highest-scoring heuristic moments.";
    } else {
      notify(
        "Try: “make it shorter”, “make a vertical montage”, “remove silent sections” or “make it cinematic”.",
      );
      return;
    }
    const updated: Project = {
      ...project,
      analysis: { ...project.analysis, highlights: clips },
    };
    setProject(updated);
    if (updated.browser) {
      setProjects((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      void persistBrowserProject(updated).catch(() =>
        notify("This edit could not be saved to browser storage."),
      );
    }
    setAssistant("");
    notify(note);
  };
  const changePage = (id: string) => {
    setPage(id);
    setMenuOpen(false);
  };
  const currentName = nav.find((n) => n.id === page)?.label || "Home";
  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
            <Aperture size={21} />
          </div>
          <span>
            editmate<span className="brand-ai">.ai</span>
          </span>
          <button
            className="mobile-close icon-btn"
            onClick={() => setMenuOpen(false)}
          >
            <X size={18} />
          </button>
        </div>
        <div className="workspace-select">
          <div className="workspace-avatar">M</div>
          <div className="workspace-txt">
            <b>My workspace</b>
            <small>Local library</small>
          </div>
          <ChevronDown size={15} />
        </div>
        <button className="new-project" onClick={openFile}>
          <Plus size={17} />
          New project
        </button>
        <div className="nav-section">WORKSPACE</div>
        <nav>
          {nav.slice(0, 6).map((item) => (
            <NavButton
              key={item.id}
              item={item}
              active={page === item.id}
              click={() => changePage(item.id)}
              badge={
                item.id === "projects" && projects.length
                  ? String(projects.length)
                  : undefined
              }
            />
          ))}
        </nav>
        <div className="nav-section nav-gap">DISCOVER</div>
        <nav>
          {nav.slice(6).map((item) => (
            <NavButton
              key={item.id}
              item={item}
              active={page === item.id}
              click={() => changePage(item.id)}
            />
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-card">
            <div className="local-icon">
              <HardDrive size={16} />
            </div>
            <div>
              <b>Private by design</b>
              <p>Your media stays on this device.</p>
            </div>
            <BadgeCheck size={15} className="check-icon" />
          </div>
          <button
            className={`health-row ${browserMode ? "browser-ready" : server}`}
            onClick={ping}
          >
            <span className="health-dot" />
            <span>
              {server === "ok"
                ? "Local engine connected"
                : server === "checking" && !isGitHubPages
                  ? "Checking local engine…"
                  : "Browser editing · no install"}
            </span>
            <CircleHelp size={14} />
          </button>
          <button
            className="profile-row"
            onClick={() => changePage("settings")}
          >
            <div className="avatar">E</div>
            <div>
              <b>Editor</b>
              <small>No account required</small>
            </div>
            <ChevronRight size={18} />
          </button>
        </div>
      </aside>
      {menuOpen && (
        <div className="mobile-scrim" onClick={() => setMenuOpen(false)} />
      )}
      <main className="main-area">
        <header className="topbar">
          <div className="crumb">
            <button
              className="menu-trigger icon-btn"
              onClick={() => setMenuOpen(true)}
            >
              <Menu size={19} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <b>{currentName}</b>
          </div>
          <div className="top-actions">
            <div
              className={`engine-pill ${browserMode ? "browser-ready" : server}`}
            >
              <span className="health-dot" />
              {server === "ok" ? "Local engine ready" : "Browser mode"}
            </div>
            <button
              className="icon-btn"
              title="Search projects"
              onClick={() => changePage("projects")}
            >
              <Search size={18} />
            </button>
            <button
              className="icon-btn notification"
              title="Notifications"
              onClick={() => notify("You’re all caught up.")}
            >
              <Bell size={18} />
            </button>
            <div className="top-avatar">E</div>
          </div>
        </header>
        {isGitHubPages && (
          <div className="pages-notice">
            <HardDrive size={16} />
            <span>
              <b>Runs right in this website.</b> Video processing happens on
              your device — no software install or account. The first edit loads
              the bundled browser engine.
            </span>
            <a href="https://github.com/Waldas1981/idkeditauto/blob/main/README.md">
              How it works <ArrowRight size={14} />
            </a>
          </div>
        )}
        <div className="content-wrap">
          {page === "home" && (
            <Dashboard
              projects={projects}
              server={server}
              browserMode={browserMode}
              onUpload={openFile}
              onEditor={() => changePage("editor")}
              onSelect={selectProject}
            />
          )}
          {page === "editor" && (
            <Editor
              project={project}
              busy={busy}
              message={message}
              job={job}
              exported={exported}
              style={style}
              setStyle={setStyle}
              intensity={intensity}
              setIntensity={setIntensity}
              aspect={aspect}
              setAspect={setAspect}
              quality={quality}
              setQuality={setQuality}
              onUpload={(f) => (f ? upload(f) : openFile())}
              onRun={runEdit}
              onRender={renderSelected}
              onPage={changePage}
              videoRef={videoRef}
              playing={playing}
              setPlaying={setPlaying}
            />
          )}
          {page === "projects" && (
            <Projects
              projects={projects}
              onUpload={openFile}
              onSelect={selectProject}
              onRefresh={refreshProjects}
            />
          )}
          {page === "highlights" && (
            <Highlights
              project={project}
              onUpload={openFile}
              onEdit={() => changePage("editor")}
              onRender={renderSelected}
              busy={busy}
            />
          )}
          {page === "shorts" && (
            <Shorts
              project={project}
              aspect={aspect}
              setAspect={setAspect}
              onUpload={openFile}
              onEdit={() => changePage("editor")}
              onRender={renderSelected}
              busy={busy}
            />
          )}
          {page === "timeline" && (
            <Timeline
              project={project}
              aspect={aspect}
              setAspect={setAspect}
              quality={quality}
              setQuality={setQuality}
              exported={exported}
              busy={busy}
              assistant={assistant}
              setAssistant={setAssistant}
              onCommand={command}
              onRender={renderSelected}
              onSave={saveTimeline}
              onEdit={() => changePage("editor")}
            />
          )}
          {page === "effects" && (
            <Effects onEdit={() => changePage("editor")} />
          )}
          {page === "templates" && (
            <Presets setStyle={setStyle} onEdit={() => changePage("editor")} />
          )}
          {page === "settings" && (
            <Settings server={server} browserMode={browserMode} ping={ping} />
          )}
        </div>
      </main>
      <input
        ref={inputRef}
        type="file"
        accept="video/*,.mkv,.avi,.m4v"
        hidden
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.currentTarget.value = "";
        }}
      />
      {busy === "upload" && (
        <div className="upload-curtain">
          <div className="upload-modal">
            <div className="orbit">
              <LoaderCircle size={32} />
            </div>
            <h3>
              {browserMode ? "Opening your video" : "Bringing your video in"}
            </h3>
            <p>
              {browserMode
                ? "Reading the source locally — nothing is uploaded."
                : "Saving a private copy in your local project library…"}
            </p>
            <div className="progress-line">
              {browserMode ? (
                <i className="indeterminate" />
              ) : (
                <i style={{ width: `${uploadProgress}%` }} />
              )}
            </div>
            <small>
              {browserMode
                ? "Your video stays on this device."
                : uploadProgress === 100
                  ? "Upload complete · validating video…"
                  : `${uploadProgress}% uploaded · large videos take longer.`}
            </small>
          </div>
        </div>
      )}
      {toast && (
        <div className="toast">
          <span className="toast-check">
            <Check size={14} />
          </span>
          {toast}
          <button onClick={() => setToast("")}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
function NavButton({
  item,
  active,
  click,
  badge,
}: {
  item: { label: string; icon: LucideIcon };
  active: boolean;
  click: () => void;
  badge?: string;
}) {
  const Icon = item.icon;
  return (
    <button className={`nav-link ${active ? "active" : ""}`} onClick={click}>
      <Icon size={17} strokeWidth={active ? 2 : 1.8} />
      <span>{item.label}</span>
      {badge && <small className="nav-badge">{badge}</small>}
    </button>
  );
}
function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
function Dashboard({
  projects,
  server,
  browserMode,
  onUpload,
  onEditor,
  onSelect,
}: {
  projects: Project[];
  server: string;
  browserMode: boolean;
  onUpload: () => void;
  onEditor: () => void;
  onSelect: (p: Project) => void;
}) {
  const total = projects.reduce((a, p) => a + p.meta.duration, 0);
  return (
    <>
      <section className="hero-card">
        <div className="hero-grid" />
        <div className="hero-content">
          <div className="hero-badge">
            <span className="hero-spark">
              <Sparkles size={13} />
            </span>
            YOUR CREATIVE SIDEKICK{" "}
            <span className="hero-beta">LOCAL · FREE</span>
          </div>
          <h1>
            Make something
            <br />
            <em>worth watching.</em>
          </h1>
          <p>
            Skip the busywork. Find the moments, shape the story, and make a cut
            that feels like you.
          </p>
          <button className="hero-cta" onClick={onUpload}>
            <span className="cta-icon">
              <Sparkles size={18} />
            </span>
            <span>
              <b>Auto edit my video</b>
              <small>One video in. A first cut out.</small>
            </span>
            <ArrowRight size={19} />
          </button>
          <div className="hero-footnote">
            <span className="tiny-pulse" /> Works locally on your computer{" "}
            <span className="dot-sep">·</span> No account, no watermark
          </div>
        </div>
        <div className="hero-art">
          <div className="hero-orbit orbit-a" />
          <div className="hero-orbit orbit-b" />
          <div className="hero-orbit orbit-c" />
          <div className="art-core">
            <Aperture size={55} />
          </div>
          <div className="art-tag tag-scene">
            <span className="tag-point" /> SCENE FOUND <b>00:18</b>
          </div>
          <div className="art-tag tag-sound">
            <AudioLines size={15} /> AUDIO MAP <b>02:46</b>
          </div>
          <div className="art-tag tag-score">
            <Zap size={14} fill="currentColor" /> MOMENT <b>92</b>
          </div>
          <div className="art-wave">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
      </section>
      <div className="section-head">
        <div>
          <span className="section-kicker">YOUR CREATIVE SPACE</span>
          <h2>Pick up where you left off</h2>
        </div>
        <button className="text-link" onClick={onEditor}>
          Open editor <ArrowRight size={15} />
        </button>
      </div>
      {projects.length === 0 ? (
        <div className="empty-projects">
          <div className="empty-stack">
            <Film size={25} />
            <span>
              <Plus size={13} />
            </span>
          </div>
          <div>
            <h3>Your next favourite edit starts here</h3>
            <p>
              Bring in a video and EDITMATE will build a first cut you can
              actually shape.
            </p>
          </div>
          <button className="button-secondary" onClick={onUpload}>
            <Upload size={15} /> Add a video
          </button>
        </div>
      ) : (
        <div className="project-grid">
          {projects.slice(0, 3).map((p, i) => (
            <button
              className="project-card"
              key={p.id}
              onClick={() => onSelect(p)}
            >
              <div className={`project-thumb thumb-${i % 3}`}>
                <img
                  className="project-thumbnail"
                  src={`${API}/projects/${p.id}/thumbnail`}
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
                <div className="thumb-noise" />
                <div className="thumb-play">
                  <Play size={18} fill="currentColor" />
                </div>
                <div className="thumb-duration">{fmt(p.meta.duration)}</div>
                <span className="thumb-label">
                  {p.meta.width} × {p.meta.height}
                </span>
              </div>
              <div className="project-card-info">
                <div>
                  <b>{p.name}</b>
                  <small>Source footage · {size(p.meta.size)}</small>
                </div>
                <ChevronRight size={18} />
              </div>
            </button>
          ))}
          <button className="add-project-card" onClick={onUpload}>
            <span>
              <Plus size={21} />
            </span>
            <b>Start a new project</b>
            <small>Drop a video into your next story</small>
          </button>
        </div>
      )}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon violet">
            <FolderOpen size={17} />
          </div>
          <div>
            <small>Projects in library</small>
            <b>{String(projects.length).padStart(2, "0")}</b>
          </div>
          <span className="stat-trend">on this device</span>
        </div>
        <div className="stat-card">
          <div className="stat-icon mint">
            <Clock3 size={17} />
          </div>
          <div>
            <small>Footage imported</small>
            <b>
              {total >= 3600
                ? `${(total / 3600).toFixed(1)}h`
                : `${Math.round(total / 60)}m`}
            </b>
          </div>
          <span className="stat-trend">locally stored</span>
        </div>
        <div className="stat-card">
          <div className="stat-icon amber">
            <Zap size={17} />
          </div>
          <div>
            <small>Processing engine</small>
            <b className="stat-status">
              {server === "ok" ? "Local engine" : "Browser mode"}
            </b>
          </div>
          <span className="stat-trend">
            {browserMode ? "runs on this device" : "FFmpeg powered"}
          </span>
        </div>
      </div>
      <div className="bottom-note">
        <div className="note-lock">
          <HardDrive size={15} />
        </div>
        <span>
          <b>Made for your machine, not our servers.</b> Your footage never
          leaves your computer. No subscriptions, no credits, no watermark.
        </span>
        <ArrowRight size={15} />
      </div>
    </>
  );
}
function Editor({
  project,
  busy,
  message,
  job,
  exported,
  style,
  setStyle,
  intensity,
  setIntensity,
  aspect,
  setAspect,
  quality,
  setQuality,
  onUpload,
  onRun,
  onRender,
  onPage,
  videoRef,
  playing,
  setPlaying,
}: {
  project: Project | null;
  busy: string;
  message: string;
  job: Job | null;
  exported: Export | null;
  style: string;
  setStyle: (v: string) => void;
  intensity: number;
  setIntensity: (v: number) => void;
  aspect: string;
  setAspect: (v: string) => void;
  quality: string;
  setQuality: (v: string) => void;
  onUpload: (file?: File) => void;
  onRun: () => void;
  onRender: (c: Clip[]) => void;
  onPage: (p: string) => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  playing: boolean;
  setPlaying: (v: boolean) => void;
}) {
  const [selected, setSelected] = useState<number[]>([]),
    [drag, setDrag] = useState(false);
  const analysis = project?.analysis;
  useEffect(() => {
    if (analysis) setSelected(analysis.highlights.map((_, i) => i));
  }, [analysis?.highlights.length, project?.id]);
  const [src, setSrc] = useState(""),
    [now, setNow] = useState(0);
  useEffect(() => {
    setSrc(
      project
        ? project.browser
          ? project.previewUrl || ""
          : `${API}/projects/${project.id}/source`
        : "",
    );
    setNow(0);
    setPlaying(false);
  }, [project?.id]);
  const clips = (analysis?.highlights || []).filter((_, i) =>
    selected.includes(i),
  );
  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video
        .play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    } else {
      video.pause();
      setPlaying(false);
    }
  };
  const seek = (value: number) => {
    const video = videoRef.current;
    if (video && Number.isFinite(video.duration)) {
      video.currentTime = value;
      setNow(value);
    }
  };
  return (
    <div className="editor-page">
      <div className="editor-topline">
        <div>
          <button className="back-link" onClick={() => onPage("home")}>
            <ArrowLeft size={15} /> All projects
          </button>
          <h1>
            {project?.name || "Auto editor"}{" "}
            <span className="local-chip">
              <span />
              LOCAL
            </span>
          </h1>
          <p>
            {project
              ? `${project.meta.width} × ${project.meta.height} · ${fmt(project.meta.duration)} · ${project.meta.fps || "—"} fps`
              : "Bring in a video and let the first cut take shape."}
          </p>
        </div>
        <div className="editor-top-buttons">
          <button className="button-secondary" onClick={() => onUpload()}>
            <Upload size={15} />
            {project ? "Replace video" : "Upload video"}
          </button>
          <button
            className="button-primary"
            onClick={() => onRender(clips)}
            disabled={!clips.length || busy === "render"}
          >
            {busy === "render" ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <Download size={15} />
            )}{" "}
            Export cut
          </button>
        </div>
      </div>
      <div className="editor-workspace">
        <div className="tool-panel">
          <div className="panel-label">
            FIRST CUT{" "}
            <span className="ai-pill">
              <Sparkles size={11} /> LOCAL SIGNALS
            </span>
          </div>
          <button
            className={`massive-auto ${busy === "analysis" ? "is-running" : ""}`}
            onClick={onRun}
            disabled={busy === "analysis" || busy === "upload"}
          >
            <span className="auto-stars">
              <Sparkles size={18} />
            </span>
            <span>
              <b>
                {busy === "analysis"
                  ? "Analysing your video…"
                  : "Auto edit my video"}
              </b>
              <small>
                {busy === "analysis"
                  ? "Finding the story in your footage"
                  : "Build a thoughtful first cut"}
              </small>
            </span>
            {busy === "analysis" ? (
              <LoaderCircle size={17} className="spin" />
            ) : (
              <ArrowRight size={17} />
            )}
          </button>
          {busy === "analysis" && (
            <div className="job-status">
              <div className="job-status-top">
                <span>
                  {message || job?.message || "Listening and looking…"}
                </span>
                <b>{job?.progress || 4}%</b>
              </div>
              <div className="job-progress">
                <i style={{ width: `${job?.progress || 4}%` }} />
              </div>
              <small>
                Runs on your computer. Longer videos take longer to analyse.
              </small>
            </div>
          )}
          <div className="control-block">
            <div className="control-title">
              <span>Editing personality</span>
              <span
                className="quiet-help"
                title="Editing personality affects the number and pace of moments selected."
              >
                <CircleHelp size={14} />
              </span>
            </div>
            <div className="style-select-wrap">
              <WandSparkles size={15} />
              <select value={style} onChange={(e) => setStyle(e.target.value)}>
                {styles.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <ChevronDown size={14} />
            </div>
            <small className="control-help">
              Changes pacing and how many moments are selected.
            </small>
          </div>
          <div className="control-block intensity-block">
            <div className="control-title">
              <span>Editing intensity</span>
              <b>
                {intensity < 0.34
                  ? "Gentle"
                  : intensity > 0.68
                    ? "Punchy"
                    : "Balanced"}
              </b>
            </div>
            <input
              className="range"
              type="range"
              min="0"
              max="1"
              step=".01"
              value={intensity}
              onChange={(e) => setIntensity(Number(e.target.value))}
            />
            <div className="range-labels">
              <span>Preserve the story</span>
              <span>Make it punchier</span>
            </div>
          </div>
          <div className="control-block">
            <div className="control-title">
              <span>Output shape</span>
            </div>
            <div className="aspect-row">
              {["16:9", "9:16", "1:1", "4:5"].map((a) => (
                <button
                  key={a}
                  onClick={() => setAspect(a)}
                  className={aspect === a ? "selected" : ""}
                >
                  <span className={`aspect-icon ar-${a.replace(":", "")}`} />
                  {a}
                </button>
              ))}
            </div>
          </div>
          <div className="control-block compact-control">
            <span>Export resolution</span>
            <select
              value={quality}
              onChange={(e) => setQuality(e.target.value)}
            >
              <option>1080p</option>
              <option>720p</option>
              <option>source</option>
            </select>
          </div>
          <div className="trust-callout">
            <HardDrive size={15} />
            <span>
              <b>Private processing</b>
              <small>Originals stay in your local library.</small>
            </span>
            <BadgeCheck size={14} />
          </div>
        </div>
        <div className="preview-column">
          <div className="preview-shell">
            <div className="preview-toolbar">
              <span>
                <span className="live-dot" /> PREVIEW
              </span>
              <span>{project ? "SOURCE FOOTAGE" : "YOUR CANVAS"}</span>
              <button
                className="quiet-icon"
                onClick={() => onPage("timeline")}
                title="Open timeline"
              >
                <Layers3 size={15} />
              </button>
            </div>
            <div
              className={`video-stage ${aspect === "9:16" ? "stage-vertical" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                const f = e.dataTransfer.files[0];
                if (f) onUpload(f);
              }}
            >
              {project ? (
                <div className="video-empty">
                  <div className="video-player">
                    <video
                      ref={videoRef}
                      src={src}
                      preload="metadata"
                      playsInline
                      onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
                      onPlay={() => setPlaying(true)}
                      onPause={() => setPlaying(false)}
                      onEnded={() => setPlaying(false)}
                      onClick={togglePlayback}
                    />
                    {!playing && (
                      <button
                        className="play-button"
                        onClick={togglePlayback}
                        aria-label="Play video"
                      >
                        <Play size={21} fill="currentColor" />
                      </button>
                    )}
                  </div>
                  <div className="placeholder-notice">
                    <span className="notice-symbol">
                      <Film size={15} />
                    </span>
                    <span>
                      Source preview · {project.meta.width} ×{" "}
                      {project.meta.height}
                      <small>
                        Original video saved locally ·{" "}
                        {fmt(project.meta.duration)}
                      </small>
                    </span>
                  </div>
                </div>
              ) : (
                <button
                  className={`drop-canvas ${drag ? "dragging" : ""}`}
                  onClick={() => onUpload()}
                >
                  <span className="drop-icon">
                    <CloudUpload size={25} />
                  </span>
                  <b>Drop a video to get started</b>
                  <small>or click to browse your files</small>
                  <span className="drop-formats">MP4 · MOV · MKV · WEBM</span>
                </button>
              )}
            </div>
            <div className="preview-controls">
              <button
                className="quiet-icon"
                onClick={togglePlayback}
                disabled={!project}
              >
                {playing ? (
                  <Pause size={17} />
                ) : (
                  <Play size={17} fill="currentColor" />
                )}
              </button>
              <span className="time-readout">
                {fmt(now)} <i>/</i> {fmt(project?.meta.duration || 0)}
              </span>
              <input
                className="video-scrubber"
                aria-label="Seek video"
                type="range"
                min="0"
                max={project?.meta.duration || 1}
                step=".05"
                value={now}
                onChange={(e) => seek(Number(e.target.value))}
                disabled={!project}
              />
              <button
                className="quiet-icon"
                onClick={() => {
                  if (videoRef.current) videoRef.current.currentTime = 0;
                  setNow(0);
                }}
                disabled={!project}
              >
                <ArrowLeft size={15} />
              </button>
              <button className="quiet-icon" onClick={() => onPage("timeline")}>
                <Layers3 size={16} />
              </button>
            </div>
          </div>
          <div className="analysis-head">
            <div>
              <div className="section-kicker">YOUR MOMENTS</div>
              <h2>
                {analysis
                  ? `${analysis.highlights.length} moments worth a look`
                  : "The interesting bits, found"}
              </h2>
            </div>
            {analysis && (
              <button
                className="small-outline"
                onClick={() => onPage("highlights")}
              >
                See all <ArrowRight size={13} />
              </button>
            )}
          </div>
          {!analysis ? (
            <div className="moments-empty">
              <div className="moment-empty-icon">
                <Activity size={19} />
              </div>
              <div>
                <b>Your highlights will land here</b>
                <p>
                  We’ll scan scene changes and quiet patches to suggest moments.
                  You stay in control.
                </p>
              </div>
            </div>
          ) : analysis.highlights.length === 0 ? (
            <div className="moments-empty">
              <div className="moment-empty-icon">
                <Search size={19} />
              </div>
              <div>
                <b>No highlight windows found</b>
                <p>
                  Try a higher editing intensity or use the full video in your
                  timeline.
                </p>
              </div>
            </div>
          ) : (
            <div className="moment-list">
              {analysis.highlights.slice(0, 3).map((c, i) => (
                <MomentCard
                  key={`${c.start}-${i}`}
                  clip={c}
                  selected={selected.includes(i)}
                  toggle={() =>
                    setSelected((v) =>
                      v.includes(i) ? v.filter((x) => x !== i) : [...v, i],
                    )
                  }
                  index={i}
                  projectId={project.id}
                />
              ))}
            </div>
          )}
          {exported && (
            <div className="export-ready">
              <div className="export-mark">
                <Check size={16} />
              </div>
              <div>
                <b>Your cut is ready</b>
                <small>
                  {fmt(exported.duration)} · {size(exported.bytes)} · MP4 H.264
                </small>
              </div>
              <a href={exported.url} download>
                <ArrowDownToLine size={15} /> Download
              </a>
            </div>
          )}
          {analysis && (
            <div className="honesty-note">
              <CircleHelp size={14} />
              {analysis.note}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
function MomentCard({
  clip,
  selected,
  toggle,
  index,
  projectId,
}: {
  clip: Clip;
  selected: boolean;
  toggle: () => void;
  index: number;
  projectId?: string;
}) {
  return (
    <div className={`moment-card ${selected ? "moment-active" : ""}`}>
      <button
        className={`moment-check ${selected ? "checked" : ""}`}
        onClick={toggle}
        aria-label={selected ? "Deselect moment" : "Select moment"}
      >
        {selected && <Check size={12} />}
      </button>
      <div className={`moment-thumb mt-${index % 3}`}>
        {projectId && (
          <img
            className="highlight-frame"
            src={`${API}/projects/${projectId}/frames/${index}`}
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
        )}
        <span className="moment-time">{fmt(clip.start)}</span>
      </div>
      <div className="moment-details">
        <div className="moment-title">{clip.description}</div>
        <div className="moment-meta">
          <span>
            {fmt(clip.start)} – {fmt(clip.end)}
          </span>
          <i /> <span>{Math.round(clip.score * 100)} score</span>
        </div>
        <small>{clip.reason}</small>
      </div>
      <div
        className="score-ring"
        style={{ "--score": `${clip.score * 100}%` } as React.CSSProperties}
      >
        {Math.round(clip.score * 100)}
      </div>
    </div>
  );
}
function Projects({
  projects,
  onUpload,
  onSelect,
  onRefresh,
}: {
  projects: Project[];
  onUpload: () => void;
  onSelect: (p: Project) => void;
  onRefresh: () => void;
}) {
  return (
    <>
      <PageHeading
        eyebrow="YOUR LIBRARY"
        title="My projects"
        description="A local home for every story you’re shaping."
        action={
          <button className="button-primary" onClick={onUpload}>
            <Plus size={16} /> New project
          </button>
        }
      />
      {projects.length === 0 ? (
        <div className="empty-large">
          <div className="empty-stack">
            <FolderOpen size={26} />
            <span>
              <Plus size={13} />
            </span>
          </div>
          <h3>A tidy shelf, waiting for a story.</h3>
          <p>
            Upload a video to start your first local project. Originals are kept
            on this computer.
          </p>
          <button className="button-primary" onClick={onUpload}>
            <Upload size={15} /> Upload a video
          </button>
        </div>
      ) : (
        <>
          <div className="library-toolbar">
            <span>
              {projects.length} {projects.length === 1 ? "project" : "projects"}{" "}
              · stored on this device
            </span>
            <button className="small-outline" onClick={onRefresh}>
              <Activity size={13} /> Refresh
            </button>
          </div>
          <div className="project-grid library-grid">
            {projects.map((p, i) => (
              <button
                className="project-card"
                key={p.id}
                onClick={() => onSelect(p)}
              >
                <div className={`project-thumb thumb-${i % 3}`}>
                  <img
                    className="project-thumbnail"
                    src={`${API}/projects/${p.id}/thumbnail`}
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                  <div className="thumb-noise" />
                  <div className="thumb-play">
                    <Play size={18} fill="currentColor" />
                  </div>
                  <div className="thumb-duration">{fmt(p.meta.duration)}</div>
                  <span className="thumb-label">
                    {p.meta.width} × {p.meta.height}
                  </span>
                </div>
                <div className="project-card-info">
                  <div>
                    <b>{p.name}</b>
                    <small>
                      {new Date(p.created).toLocaleDateString()} ·{" "}
                      {size(p.meta.size)}
                    </small>
                  </div>
                  <ChevronRight size={17} />
                </div>
              </button>
            ))}
            <button className="add-project-card" onClick={onUpload}>
              <span>
                <Plus size={21} />
              </span>
              <b>Add another project</b>
              <small>Local formats: MP4, MOV, MKV</small>
            </button>
          </div>
        </>
      )}
    </>
  );
}
function Highlights({
  project,
  onUpload,
  onEdit,
  onRender,
  busy,
}: {
  project: Project | null;
  onUpload: () => void;
  onEdit: () => void;
  onRender: (c: Clip[]) => void;
  busy: string;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const clips = project?.analysis?.highlights || [];
  useEffect(
    () => setPicked(clips.map((_, i) => i)),
    [project?.id, clips.length],
  );
  return (
    <>
      <PageHeading
        eyebrow="THE GOOD BITS"
        title="Highlights"
        description="Review the moments your local analysis surfaced."
        action={
          project ? (
            <button
              className="button-primary"
              onClick={() =>
                onRender(clips.filter((_, i) => picked.includes(i)))
              }
              disabled={!picked.length || busy === "render"}
            >
              <Download size={15} /> Export {picked.length} selected
            </button>
          ) : undefined
        }
      />
      {!project ? (
        <div className="empty-large">
          <div className="moment-empty-icon">
            <Zap size={21} />
          </div>
          <h3>Moments start with a video.</h3>
          <p>
            Choose a project in Auto editor and run a local analysis to reveal
            suggested moments.
          </p>
          <button className="button-primary" onClick={onUpload}>
            <Upload size={15} /> Add a video
          </button>
        </div>
      ) : !clips.length ? (
        <div className="empty-large">
          <div className="moment-empty-icon">
            <Activity size={21} />
          </div>
          <h3>No analysis yet.</h3>
          <p>
            Run Auto Edit to map scene changes, silence and candidate highlight
            windows.
          </p>
          <button className="button-primary" onClick={onEdit}>
            <Sparkles size={15} /> Open auto editor
          </button>
        </div>
      ) : (
        <>
          <div className="highlights-summary">
            <div>
              <b>{clips.length}</b>
              <span>candidate moments</span>
            </div>
            <div>
              <b>{clips.reduce((sum, c) => sum + c.duration, 0).toFixed(0)}s</b>
              <span>suggested edit length</span>
            </div>
            <div>
              <b>Local</b>
              <span>heuristic analysis</span>
            </div>
            <button
              className="text-link"
              onClick={() =>
                setPicked(
                  picked.length === clips.length ? [] : clips.map((_, i) => i),
                )
              }
            >
              {picked.length === clips.length ? "Deselect all" : "Select all"}
            </button>
          </div>
          <div className="highlight-list">
            {clips.map((c, i) => (
              <div className="highlight-row" key={i}>
                <MomentCard
                  clip={c}
                  selected={picked.includes(i)}
                  toggle={() =>
                    setPicked((v) =>
                      v.includes(i) ? v.filter((x) => x !== i) : [...v, i],
                    )
                  }
                  index={i}
                  projectId={project.id}
                />
                <div className="highlight-explain">
                  <span className="highlight-index">
                    MOMENT {String(i + 1).padStart(2, "0")}
                  </span>
                  <p>
                    {c.reason}{" "}
                    <span>
                      {c.scene_changes} detected scene changes ·{" "}
                      {Math.round(c.silence_ratio * 100)}% silence
                    </span>
                  </p>
                </div>
              </div>
            ))}
          </div>
          <div className="honesty-note">
            <CircleHelp size={14} />
            {project.analysis?.note}
          </div>
        </>
      )}
    </>
  );
}
function Shorts({
  project,
  aspect,
  setAspect,
  onUpload,
  onEdit,
  onRender,
  busy,
}: {
  project: Project | null;
  aspect: string;
  setAspect: (v: string) => void;
  onUpload: () => void;
  onEdit: () => void;
  onRender: (c: Clip[]) => void;
  busy: string;
}) {
  const clips = project?.analysis?.highlights || [];
  return (
    <>
      <PageHeading
        eyebrow="ONE VIDEO, NEW SHAPE"
        title="Shorts generator"
        description="Make a vertical, square or portrait cut from selected moments. Crops are centred; subject tracking is not currently included."
        action={
          project && clips.length > 0 ? (
            <button
              className="button-primary"
              onClick={() => onRender(clips.slice(0, 5))}
              disabled={busy === "render"}
            >
              <Clapperboard size={15} /> Export a {Math.min(5, clips.length)}
              -moment montage
            </button>
          ) : undefined
        }
      />
      {!project ? (
        <div className="empty-large">
          <div className="moment-empty-icon">
            <Clapperboard size={21} />
          </div>
          <h3>Start with your long-form video.</h3>
          <p>
            Upload footage, run Auto Edit, then create a vertical export from
            your suggested moments.
          </p>
          <button className="button-primary" onClick={onUpload}>
            <Upload size={15} /> Upload a video
          </button>
        </div>
      ) : (
        <>
          <div className="shorts-layout">
            <div className="shorts-config">
              <div className="config-eyebrow">01 · FRAME YOUR STORY</div>
              <h2>Every platform, one local export.</h2>
              <p>
                Choose an output canvas. The current renderer fits your full
                image with letterboxing; intelligent face tracking is not
                enabled.
              </p>
              <div className="shorts-ratios">
                {[
                  {
                    ratio: "9:16",
                    name: "Vertical",
                    sub: "Shorts · Reels · TikTok",
                  },
                  { ratio: "1:1", name: "Square", sub: "Social feed" },
                  { ratio: "4:5", name: "Portrait", sub: "Instagram feed" },
                  { ratio: "16:9", name: "Landscape", sub: "YouTube" },
                ].map((a) => (
                  <button
                    key={a.ratio}
                    className={aspect === a.ratio ? "ratio-selected" : ""}
                    onClick={() => setAspect(a.ratio)}
                  >
                    <span
                      className={`aspect-icon ar-${a.ratio.replace(":", "")}`}
                    />
                    <span>
                      <b>{a.name}</b>
                      <small>{a.sub}</small>
                    </span>
                    {aspect === a.ratio && <Check size={15} />}
                  </button>
                ))}
              </div>
              <div className="shorts-hint">
                <Sparkles size={16} />
                <span>
                  <b>Local highlights, ready for a new shape</b>
                  <small>
                    {clips.length
                      ? `${clips.length} analysed moments available`
                      : "Run Auto Edit first to create highlight moments."}
                  </small>
                </span>
              </div>
            </div>
            <div className="short-preview">
              <div className={`phone-frame phone-${aspect.replace(":", "")}`}>
                <div className="phone-screen">
                  <div className="phone-gradient">
                    <div className="phone-sun" />
                    <div className="phone-hills" />
                  </div>
                  <div className="phone-caption">
                    Your story,
                    <br />
                    <em>in the frame.</em>
                  </div>
                  <div className="phone-ui">
                    <span>♥</span>
                    <span>◉</span>
                    <span>➤</span>
                  </div>
                  <div className="phone-progress" />
                </div>
              </div>
              <span className="phone-caption-label">
                CANVAS GUIDE · {aspect}
              </span>
            </div>
          </div>
          <div className="honesty-note">
            <CircleHelp size={14} />
            Smart subject tracking and face-centred cropping are not included;
            this export safely letterboxes the complete frame to prevent cutting
            content.
          </div>
          {!clips.length && (
            <button className="button-secondary" onClick={onEdit}>
              <Sparkles size={15} /> Run Auto Edit first
            </button>
          )}
        </>
      )}
    </>
  );
}
function Timeline({
  project,
  aspect,
  setAspect,
  quality,
  setQuality,
  exported,
  busy,
  assistant,
  setAssistant,
  onCommand,
  onRender,
  onSave,
  onEdit,
}: {
  project: Project | null;
  aspect: string;
  setAspect: (v: string) => void;
  quality: string;
  setQuality: (v: string) => void;
  exported: Export | null;
  busy: string;
  assistant: string;
  setAssistant: (v: string) => void;
  onCommand: () => void;
  onRender: (c: Clip[]) => void;
  onSave: (c: Clip[]) => void;
  onEdit: () => void;
}) {
  const [clips, setClips] = useState<Clip[]>([]),
    [zoom, setZoom] = useState(1);
  useEffect(
    () => setClips(project?.analysis?.highlights || []),
    [project?.id, project?.analysis?.highlights],
  );
  return (
    <>
      <PageHeading
        eyebrow="MAKE IT YOURS"
        title="Timeline editor"
        description="Arrange, trim and export the moments from your first cut."
        action={
          project && (
            <button
              className="button-primary"
              disabled={!clips.length || busy === "render"}
              onClick={() => onRender(clips)}
            >
              <Download size={15} /> Export timeline
            </button>
          )
        }
      />
      {!project ? (
        <div className="empty-large">
          <div className="moment-empty-icon">
            <Film size={21} />
          </div>
          <h3>Your timeline is ready when you are.</h3>
          <p>
            Open a project and build a first cut before shaping the clip order.
          </p>
          <button className="button-primary" onClick={onEdit}>
            <Sparkles size={15} /> Open auto editor
          </button>
        </div>
      ) : !clips.length ? (
        <div className="empty-large">
          <div className="moment-empty-icon">
            <Scissors size={21} />
          </div>
          <h3>Nothing on the timeline yet.</h3>
          <p>
            Auto Edit analyses your footage and gives you a set of candidate
            clips to refine.
          </p>
          <button className="button-primary" onClick={onEdit}>
            <Sparkles size={15} /> Create a first cut
          </button>
        </div>
      ) : (
        <>
          <div className="timeline-toolbar">
            <div className="timeline-project">
              <div className="timeline-project-icon">
                <Film size={16} />
              </div>
              <span>
                <b>{project.name}</b>
                <small>
                  {clips.length} clips ·{" "}
                  {fmt(clips.reduce((x, c) => x + c.duration, 0))} total
                </small>
              </span>
            </div>
            <div className="timeline-actions">
              <button className="small-outline" onClick={() => onSave(clips)}>
                <Check size={13} /> Save timeline
              </button>
              <button
                className="small-outline"
                onClick={() => setClips(project.analysis?.highlights || [])}
              >
                <Activity size={13} /> Reset first cut
              </button>
              <span className="toolbar-divider" />
              <label>
                Format{" "}
                <select
                  value={aspect}
                  onChange={(e) => setAspect(e.target.value)}
                >
                  <option>16:9</option>
                  <option>9:16</option>
                  <option>1:1</option>
                  <option>4:5</option>
                </select>
              </label>
              <label>
                Size{" "}
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value)}
                >
                  <option>1080p</option>
                  <option>720p</option>
                  <option>source</option>
                </select>
              </label>
            </div>
          </div>
          <div className="timeline-canvas">
            <div className="timeline-ruler">
              <span>00:00</span>
              {Array.from({ length: 7 }, (_, i) => (
                <span key={i}>
                  {fmt(
                    (i + 1) *
                      Math.max(
                        3,
                        Math.round(
                          clips.reduce((x, c) => x + c.duration, 0) / 7,
                        ),
                      ),
                  )}
                </span>
              ))}
            </div>
            <div className="track-row">
              <div className="track-label">
                <Film size={14} /> Video <small>V1</small>
              </div>
              <div className="track-content">
                {clips.map((clip, i) => (
                  <div
                    key={i}
                    className={`timeline-clip clip-${i % 5}`}
                    style={{
                      width: `${
                        Math.max(
                          9,
                          Math.min(
                            34,
                            (clip.duration /
                              Math.max(
                                1,
                                clips.reduce((x, c) => x + c.duration, 0),
                              )) *
                              100,
                          ),
                        ) * zoom
                      }%`,
                    }}
                  >
                    <span className="clip-grip" />
                    <b>
                      {fmt(clip.start)} · {fmt(clip.end)}
                    </b>
                    <button
                      title="Remove clip"
                      onClick={() =>
                        setClips((v) => v.filter((_, j) => i !== j))
                      }
                    >
                      <X size={12} />
                    </button>
                    <span className="clip-grip right" />
                  </div>
                ))}
              </div>
            </div>
            <div className="track-row audio-row">
              <div className="track-label">
                <AudioLines size={14} /> Audio <small>A1</small>
              </div>
              <div className="track-content">
                <div className="audio-clip">
                  <span>
                    {project.name} ·{" "}
                    {project.meta.has_audio
                      ? "source audio"
                      : "no audio stream"}
                  </span>
                </div>
              </div>
            </div>
            <div className="track-row">
              <div className="track-label">
                <Subtitles size={14} /> Captions <small>T1</small>
              </div>
              <div className="track-content">
                <div className="caption-empty">
                  <Mic2 size={13} /> Optional local transcription · not
                  installed
                </div>
              </div>
            </div>
            <div className="track-row">
              <div className="track-label">
                <Sparkles size={14} /> Effects <small>FX</small>
              </div>
              <div className="track-content">
                <div className="caption-empty">
                  <Plus size={13} /> No effects added
                </div>
              </div>
            </div>
          </div>
          <div className="timeline-caption">
            <span>
              <CircleHelp size={14} /> Drag-and-drop and frame-level trimming
              are not yet implemented. Remove clips to refine this cut.
            </span>
            <div>
              <div className="zoom-btn">
                <button
                  aria-label="Zoom out"
                  onClick={() => setZoom((v) => Math.max(0.7, v - 0.15))}
                >
                  −
                </button>{" "}
                {Math.round(zoom * 100)}%{" "}
                <button
                  aria-label="Zoom in"
                  onClick={() => setZoom((v) => Math.min(2, v + 0.15))}
                >
                  +
                </button>
              </div>
            </div>
          </div>
          <div className="timeline-assistant">
            <div className="assistant-avatar">
              <Sparkles size={16} />
            </div>
            <div className="assistant-copy">
              <b>Quick edit assistant</b>
              <small>
                Local rule-based commands change your selected clip list.
              </small>
              <div className="assistant-input">
                <input
                  value={assistant}
                  onChange={(e) => setAssistant(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && onCommand()}
                  placeholder="Try “make this shorter” or “create five Shorts”…"
                />
                <button onClick={onCommand}>
                  <ArrowRight size={16} />
                </button>
              </div>
              <div className="suggestion-chips">
                <button onClick={() => setAssistant("Make this shorter")}>
                  Make it shorter
                </button>
                <button onClick={() => setAssistant("Remove silent sections")}>
                  Remove silent sections
                </button>
                <button
                  onClick={() =>
                    setAssistant("Make a five-moment vertical montage")
                  }
                >
                  Make a vertical montage
                </button>
              </div>
            </div>
          </div>
          {exported && (
            <div className="export-ready">
              <div className="export-mark">
                <Check size={16} />
              </div>
              <div>
                <b>Export ready</b>
                <small>{size(exported.bytes)} · MP4 H.264</small>
              </div>
              <a href={exported.url} download>
                <ArrowDownToLine size={15} /> Download
              </a>
            </div>
          )}
        </>
      )}
    </>
  );
}
function Effects({ onEdit }: { onEdit: () => void }) {
  const effects = [
    {
      icon: Gauge,
      name: "Speed & pacing",
      desc: "Select moments and tune the pace of your first cut.",
      status: "Available",
      ready: true,
    },
    {
      icon: Subtitles,
      name: "Burn-in subtitles",
      desc: "Subtitles need a locally installed Whisper transcription model.",
      status: "Not installed",
      ready: false,
    },
    {
      icon: AudioLines,
      name: "Silence detection",
      desc: "FFmpeg silencedetect is used in the highlight analysis.",
      status: "Available",
      ready: true,
    },
    {
      icon: Layers3,
      name: "Scene mapping",
      desc: "FFmpeg scene-change detection suggests visual cut points.",
      status: "Available",
      ready: true,
    },
    {
      icon: Mic2,
      name: "Voice enhancement",
      desc: "Speech isolation is not currently part of the renderer.",
      status: "Not available",
      ready: false,
    },
    {
      icon: Sparkles,
      name: "Transitions & motion",
      desc: "Animated transitions, tracking and compositing are not implemented.",
      status: "Not available",
      ready: false,
    },
    {
      icon: Music2,
      name: "Beat synchronisation",
      desc: "Beat detection and licensed music library are not included.",
      status: "Not available",
      ready: false,
    },
    {
      icon: Image,
      name: "Colour treatment",
      desc: "Source colour is preserved; no grading filters are applied.",
      status: "Not available",
      ready: false,
    },
  ];
  return (
    <>
      <PageHeading
        eyebrow="THE TOOLBOX"
        title="Effects library"
        description="A clear look at what the local engine can do today — and what it cannot."
        action={
          <button className="button-secondary" onClick={onEdit}>
            <WandSparkles size={15} /> Open editor
          </button>
        }
      />
      <div className="effect-grid">
        {effects.map(({ icon: Icon, name, desc, status, ready }) => (
          <div className="effect-card" key={name}>
            <div className={`effect-icon ${ready ? "effect-ready" : ""}`}>
              <Icon size={18} />
            </div>
            <div className="effect-card-head">
              <h3>{name}</h3>
              <span className={ready ? "available-tag" : "unavailable-tag"}>
                <i />
                {status}
              </span>
            </div>
            <p>{desc}</p>
            {ready && (
              <div className="effect-used">
                <Check size={12} /> In local analysis
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="integrity-banner">
        <div className="integrity-icon">
          <BadgeCheck size={19} />
        </div>
        <div>
          <b>Honest tools, better edits.</b>
          <p>
            Every control here reflects an actual capability. No pretend AI,
            paid APIs, or features hidden behind a paywall.
          </p>
        </div>
      </div>
    </>
  );
}
function Presets({
  setStyle,
  onEdit,
}: {
  setStyle: (v: string) => void;
  onEdit: () => void;
}) {
  const presets = [
    ["Viral TikTok", "Punchier windows, short-form pacing.", "Violet", "✦"],
    ["YouTube", "A balanced first cut for a longer story.", "Blue", "▶"],
    [
      "Gaming Montage",
      "More candidate moments for busy gameplay.",
      "Orange",
      "◈",
    ],
    ["Cinematic", "Fewer, longer moments.", "Gold", "◉"],
    ["Documentary", "A calmer, restrained selection.", "Green", "▤"],
    [
      "Podcast",
      "Conversational pacing; audio silence is considered.",
      "Pink",
      "◖",
    ],
    ["Fast-Paced", "More concise moment windows.", "Red", "ϟ"],
    ["Minimalist", "A shorter, less aggressive edit.", "Slate", "○"],
    ["Storytelling", "Prioritise continuity across moments.", "Aqua", "↗"],
  ];
  return (
    <>
      <PageHeading
        eyebrow="A STARTING POINT"
        title="Editing personalities"
        description="Each preset changes how many moments the heuristic selects and the window pace. They do not apply effects or understand meaning."
      />
      <div className="preset-grid">
        {presets.map(([name, desc, color, mark]) => (
          <button
            className="preset-card"
            key={name}
            onClick={() => {
              setStyle(name);
              onEdit();
            }}
          >
            <div className={`preset-art preset-${color}`}>
              <div className="preset-frame">
                <span>{mark}</span>
                <i />
                <i />
                <i />
              </div>
              <div className="preset-mark">
                {name
                  .split(" ")
                  .map((x) => x[0])
                  .join("")
                  .slice(0, 2)}
              </div>
            </div>
            <div className="preset-info">
              <b>{name}</b>
              <small>{desc}</small>
              <span>
                Choose personality <ArrowRight size={13} />
              </span>
            </div>
          </button>
        ))}
      </div>
      <div className="presets-note">
        <CircleHelp size={14} /> Cinematic presentation, music syncing and
        style-specific effects are not generated. These are honest selection
        presets for a first cut.
      </div>
    </>
  );
}
function Settings({
  server,
  browserMode,
  ping,
}: {
  server: string;
  browserMode: boolean;
  ping: () => void;
}) {
  return (
    <>
      <PageHeading
        eyebrow="YOUR WORKSPACE"
        title="Settings"
        description="Your private, local-first editing setup."
      />
      <div className="settings-stack">
        <div className="settings-card">
          <div className="settings-card-icon">
            <HardDrive size={18} />
          </div>
          <div className="settings-card-body">
            <b>Video processing engine</b>
            <p>
              EDITMATE can process video in this browser using a bundled
              WebAssembly engine. No app, command line, account, or server
              install is required. Files stay on this device.
            </p>
            <div className="settings-engine-status">
              <span
                className={`health-dot ${browserMode ? "browser-ready" : server}`}
              />
              {browserMode
                ? "Browser mode · engine loads from this site when you first edit"
                : "Local API connected · browser processing is also available"}
            </div>
          </div>
          <button className="small-outline" onClick={ping}>
            <Activity size={13} /> Test connection
          </button>
        </div>
        <div className="settings-card">
          <div className="settings-card-icon">
            <BadgeCheck size={18} />
          </div>
          <div className="settings-card-body">
            <b>Free. Open source. No account required.</b>
            <p>
              No subscriptions, watermarks, credits or paid AI services.
              Processing is limited only by your hardware and free disk space.
            </p>
          </div>
          <span className="settings-badge">ALWAYS FREE</span>
        </div>
        <div className="settings-card">
          <div className="settings-card-icon">
            <Mic2 size={18} />
          </div>
          <div className="settings-card-body">
            <b>Optional speech transcription</b>
            <p>
              Not installed. To add offline transcription, install
              faster-whisper and download a model; see README for hardware and
              model details.
            </p>
            <span className="settings-mono">
              pip install -r backend/requirements-optional.txt
            </span>
          </div>
          <span className="unavailable-tag">
            <i /> OPTIONAL
          </span>
        </div>
        <div className="settings-card">
          <div className="settings-card-icon">
            <CircleHelp size={18} />
          </div>
          <div className="settings-card-body">
            <b>About analysis</b>
            <p>
              Current highlight scoring combines FFmpeg scene changes, silence
              ratio, continuous audio and window duration. It does not recognise
              emotion, jokes, gameplay events, people or semantic content.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
