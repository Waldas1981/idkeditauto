import type { BrowserMeta } from "./browserVideo";

export function inspectVideo(file: File): Promise<BrowserMeta> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const meta: BrowserMeta = {
        duration: video.duration,
        width: video.videoWidth,
        height: video.videoHeight,
        fps: 30,
        has_audio: false,
        size: file.size,
      };
      URL.revokeObjectURL(url);
      if (
        !Number.isFinite(meta.duration) ||
        meta.duration <= 0 ||
        !meta.width ||
        !meta.height
      ) {
        reject(
          new Error("This file does not contain a readable video stream."),
        );
        return;
      }
      resolve(meta);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new Error(
          "This browser could not read the video. Try MP4 (H.264) or WebM.",
        ),
      );
    };
    video.src = url;
  });
}
