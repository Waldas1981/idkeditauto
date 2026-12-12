import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";

export type BrowserMeta = {
  duration: number;
  width: number;
  height: number;
  fps: number;
  has_audio: boolean;
  size: number;
};
export type BrowserClip = {
  start: number;
  end: number;
  duration: number;
  score: number;
  scene_changes: number;
  silence_ratio: number;
  reason: string;
  description: string;
};
export type BrowserAnalysis = {
  duration: number;
  scene_changes: number[];
  silences: { start: number; end: number }[];
  highlights: BrowserClip[];
  signals: string[];
  note: string;
  style: string;
  has_audio: boolean;
};
export type RenderSettings = {
  aspect: string;
  quality: string;
  fps: number;
};

const ffmpeg = new FFmpeg();
let loading: Promise<void> | undefined;
const logBuffer: string[] = [];
ffmpeg.on("log", ({ message }) => {
  if (
    !message.includes("pts_time:") &&
    !message.includes("silence_start:") &&
    !message.includes("silence_end:")
  )
    return;
  if (logBuffer.length >= 50_000) logBuffer.splice(0, 25_000);
  logBuffer.push(message);
});

function coreAsset(name: string): string {
  return new URL(
    `${import.meta.env.BASE_URL}ffmpeg/${name}`,
    window.location.origin,
  ).href;
}

export async function loadBrowserEngine(
  onStatus: (message: string) => void = () => {},
) {
  if (ffmpeg.loaded) return;
  if (!loading) {
    loading = (async () => {
      onStatus("Loading the FFmpeg WebAssembly engine from this site…");
      await ffmpeg.load({
        coreURL: coreAsset("ffmpeg-core.js"),
        wasmURL: coreAsset("ffmpeg-core.wasm"),
      });
    })().catch((error) => {
      loading = undefined;
      throw error;
    });
  }
  await loading;
}

function parseSignals(text: string, duration = 0) {
  const sceneChanges = [...text.matchAll(/pts_time:([0-9.]+)/g)]
    .map((match) => Number(match[1]))
    .filter(Number.isFinite);
  const starts = [...text.matchAll(/silence_start: ([0-9.]+)/g)].map((m) =>
    Number(m[1]),
  );
  const ends = [...text.matchAll(/silence_end: ([0-9.]+)/g)].map((m) =>
    Number(m[1]),
  );
  const silences = starts
    .map((start, i) => ({ start, end: ends[i] ?? duration }))
    .filter((span) => span.end > span.start);
  return { sceneChanges, silences };
}

function chooseHighlights(
  duration: number,
  sceneChanges: number[],
  silences: { start: number; end: number }[],
  hasAudio: boolean,
  intensity: number,
  style: string,
): BrowserClip[] {
  const window = Math.max(7, Math.min(18, 12 - intensity * 5));
  const hop = Math.max(4, window * 0.58);
  const candidates: BrowserClip[] = [];
  for (let start = 0; start < duration; start += hop) {
    const end = Math.min(duration, start + window);
    if (end - start < Math.min(4, duration)) continue;
    const cuts = sceneChanges.filter((t) => t >= start && t <= end).length;
    const silent = silences.reduce(
      (sum, span) =>
        sum +
        Math.max(0, Math.min(end, span.end) - Math.max(start, span.start)),
      0,
    );
    const silenceRatio = Math.min(1, silent / Math.max(0.01, end - start));
    if (silenceRatio >= 0.72) continue;
    const cutSignal = Math.min(1, cuts / Math.max(1, (end - start) / 5));
    const continuity = 1 - silenceRatio;
    const score = Math.max(
      0.02,
      Math.min(
        0.99,
        0.18 + 0.42 * cutSignal + 0.25 * continuity + (hasAudio ? 0.15 : 0),
      ),
    );
    const reasons: string[] = [];
    if (cuts)
      reasons.push(`${cuts} visual scene change${cuts === 1 ? "" : "s"}`);
    if (hasAudio && silenceRatio < 0.2) reasons.push("continuous audio");
    else if (hasAudio && silenceRatio < 0.5)
      reasons.push("mostly active audio");
    if (!reasons.length) reasons.push("usable continuous footage");
    candidates.push({
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      duration: Number((end - start).toFixed(2)),
      score: Number(score.toFixed(2)),
      scene_changes: cuts,
      silence_ratio: Number(silenceRatio.toFixed(2)),
      reason: `Selected for ${reasons.join(" and ")}.`,
      description: `${cuts} scene change${cuts === 1 ? "" : "s"}; ${Math.round((1 - silenceRatio) * 100)}% active-audio window`,
    });
  }
  const styleLimits: Record<string, number> = {
    "Viral TikTok": 6,
    YouTube: 6,
    "Gaming Montage": 8,
    Cinematic: 4,
    Documentary: 5,
    Podcast: 6,
    "Fast-Paced": 9,
    Minimalist: 4,
    Storytelling: 5,
  };
  const selected: BrowserClip[] = [];
  for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
    if (
      selected.every(
        (clip) => candidate.end <= clip.start || candidate.start >= clip.end,
      )
    ) {
      selected.push(candidate);
    }
    if (selected.length >= (styleLimits[style] ?? 6)) break;
  }
  return selected.sort((a, b) => a.start - b.start);
}

export async function analyseVideo(
  file: File,
  meta: BrowserMeta,
  intensity: number,
  style: string,
  onProgress: (message: string, progress: number) => void,
): Promise<BrowserAnalysis> {
  await loadBrowserEngine((message) => onProgress(message, 2));
  const extension =
    file.name
      .split(".")
      .pop()
      ?.toLowerCase()
      .replace(/[^a-z0-9]/g, "") || "mp4";
  const input = `input.${extension}`;
  const probeFile = "probe.json";
  try {
    onProgress("Copying the selected video into private browser memory…", 8);
    await ffmpeg.writeFile(input, await fetchFile(file));
    onProgress("Reading video streams and technical metadata…", 15);
    const probeCode = await ffmpeg.ffprobe([
      "-v",
      "error",
      "-show_entries",
      "format=duration:stream=codec_type,width,height,avg_frame_rate",
      "-of",
      "json",
      input,
      "-o",
      probeFile,
    ]);
    if (probeCode !== 0)
      throw new Error("This video could not be probed in the browser.");
    const probeText = await ffmpeg.readFile(probeFile, "utf8");
    const probe = JSON.parse(String(probeText));
    const hasAudio =
      probe.streams?.some(
        (stream: { codec_type?: string }) => stream.codec_type === "audio",
      ) ?? false;
    const duration = Number(probe.format?.duration || meta.duration);
    logBuffer.length = 0;

    onProgress("Scanning video for visual scene changes…", 22);
    logBuffer.length = 0;
    const sceneProgress = ({ progress }: { progress: number }) =>
      onProgress(
        "Scanning video for visual scene changes…",
        Math.min(49, 22 + Math.round(progress * 27)),
      );
    ffmpeg.on("progress", sceneProgress);
    let sceneCode: number;
    try {
      sceneCode = await ffmpeg.exec([
        "-i",
        input,
        "-vf",
        "select='gt(scene,0.32)',showinfo",
        "-an",
        "-f",
        "null",
        "-",
      ]);
    } finally {
      ffmpeg.off("progress", sceneProgress);
    }
    if (sceneCode !== 0)
      throw new Error(
        "Scene analysis failed. Try a browser-supported MP4 or WebM.",
      );
    const sceneLog = logBuffer.join("\n");
    let silenceLog = "";
    onProgress("Checking the audio for silence…", 53);
    if (hasAudio) {
      logBuffer.length = 0;
      const silenceProgress = ({ progress }: { progress: number }) =>
        onProgress(
          "Checking the audio for silence…",
          Math.min(79, 53 + Math.round(progress * 26)),
        );
      ffmpeg.on("progress", silenceProgress);
      let silenceCode: number;
      try {
        silenceCode = await ffmpeg.exec([
          "-i",
          input,
          "-af",
          "silencedetect=noise=-34dB:d=0.45",
          "-vn",
          "-f",
          "null",
          "-",
        ]);
      } finally {
        ffmpeg.off("progress", silenceProgress);
      }
      if (silenceCode !== 0)
        throw new Error("Audio analysis failed while scanning this video.");
      silenceLog = logBuffer.join("\n");
    }
    const sceneSignals = parseSignals(sceneLog, duration);
    const silenceSignals = parseSignals(silenceLog, duration);
    const highlights = chooseHighlights(
      duration,
      sceneSignals.sceneChanges,
      silenceSignals.silences,
      hasAudio,
      intensity,
      style,
    );
    return {
      duration,
      scene_changes: sceneSignals.sceneChanges,
      silences: silenceSignals.silences,
      highlights,
      signals: [
        "FFmpeg WebAssembly scene-change detection",
        hasAudio
          ? "FFmpeg WebAssembly silence detection"
          : "No audio stream detected",
        "Windowed, explainable heuristic ranking",
      ],
      note: "Heuristic suggestions use scene changes and silence; they do not understand events, emotions or meaning. Review before export. Processing ran in this browser.",
      style,
      has_audio: hasAudio,
    };
  } finally {
    await Promise.all(
      [input, probeFile].map((path) =>
        ffmpeg.deleteFile(path).catch(() => false),
      ),
    );
  }
}

export async function renderVideo(
  file: File,
  meta: BrowserMeta,
  clips: BrowserClip[],
  settings: RenderSettings,
  onProgress: (message: string, progress: number) => void,
): Promise<{ url: string; duration: number; bytes: number }> {
  if (!clips.length)
    throw new Error("Choose at least one moment before exporting.");
  await loadBrowserEngine((message) => onProgress(message, 2));
  const dimensions: Record<string, [number, number]> = {
    "16:9": [1920, 1080],
    "9:16": [1080, 1920],
    "1:1": [1080, 1080],
    "4:5": [1080, 1350],
  };
  let [width, height] = dimensions[settings.aspect] || dimensions["16:9"];
  if (settings.quality === "720p") {
    const small: Record<string, [number, number]> = {
      "16:9": [1280, 720],
      "9:16": [720, 1280],
      "1:1": [720, 720],
      "4:5": [720, 900],
    };
    [width, height] = small[settings.aspect] || small["16:9"];
  } else if (settings.quality === "source") {
    const ratio = width / height;
    width = Math.max(
      2,
      Math.min(meta.width, Math.floor(meta.height * ratio)) & ~1,
    );
    height = Math.max(
      2,
      Math.min(meta.height, Math.floor(meta.width / ratio)) & ~1,
    );
  }
  const extension =
    file.name
      .split(".")
      .pop()
      ?.toLowerCase()
      .replace(/[^a-z0-9]/g, "") || "mp4";
  const input = `input.${extension}`;
  const output = "editmate-export.mp4";
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  const bounded = clips
    .map((clip) => ({
      start: Math.max(0, clip.start),
      end: Math.min(meta.duration, clip.end),
    }))
    .filter((clip) => clip.end - clip.start >= 0.25);
  if (!bounded.length) throw new Error("No valid moments remain in the edit.");
  const hasAudio = meta.has_audio;
  onProgress("Loading the selected source into the browser renderer…", 5);
  await ffmpeg.writeFile(input, await fetchFile(file));
  try {
    for (const clip of bounded) {
      args.push(
        "-ss",
        clip.start.toFixed(3),
        "-t",
        (clip.end - clip.start).toFixed(3),
        "-i",
        input,
      );
    }
    const filters: string[] = [];
    for (let i = 0; i < bounded.length; i++) {
      filters.push(
        `[${i}:v]setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${Math.max(1, Math.min(60, settings.fps || 30))},setsar=1[v${i}]`,
      );
      if (hasAudio) filters.push(`[${i}:a]asetpts=PTS-STARTPTS[a${i}]`);
      else
        filters.push(
          `anullsrc=r=48000:cl=stereo,atrim=duration=${bounded[i].end - bounded[i].start},asetpts=PTS-STARTPTS[a${i}]`,
        );
    }
    const inputs = bounded.map((_, i) => `[v${i}][a${i}]`).join("");
    filters.push(`${inputs}concat=n=${bounded.length}:v=1:a=1[outv][outa]`);
    args.push(
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[outv]",
      "-map",
      "[outa]",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "22",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-movflags",
      "+faststart",
      output,
    );
    const onProgressEvent = ({ progress }: { progress: number }) => {
      onProgress(
        "Rendering locally in your browser…",
        Math.min(98, Math.max(8, Math.round(progress * 90))),
      );
    };
    ffmpeg.on("progress", onProgressEvent);
    try {
      const code = await ffmpeg.exec(args);
      if (code !== 0)
        throw new Error(
          "FFmpeg could not render this edit. Try fewer clips or a lower output size.",
        );
    } finally {
      ffmpeg.off("progress", onProgressEvent);
    }
    const data = await ffmpeg.readFile(output);
    if (typeof data === "string")
      throw new Error("Renderer returned an invalid video file.");
    const bytes = new Uint8Array(data);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "video/mp4" });
    onProgress("Export ready — nothing was uploaded.", 100);
    return {
      url: URL.createObjectURL(blob),
      duration: Number(
        bounded
          .reduce((sum, clip) => sum + clip.end - clip.start, 0)
          .toFixed(2),
      ),
      bytes: blob.size,
    };
  } finally {
    await Promise.all(
      [input, output].map((path) => ffmpeg.deleteFile(path).catch(() => false)),
    );
  }
}
