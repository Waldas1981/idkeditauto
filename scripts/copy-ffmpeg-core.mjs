import { copyFile, mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const source = resolve("node_modules/@ffmpeg/core/dist/esm");
const destination = resolve("public/ffmpeg");
await mkdir(destination, { recursive: true });
const coreScript = await readFile(resolve(source, "ffmpeg-core.js"), "utf8");
if (!coreScript.includes("export default createFFmpegCore")) {
  throw new Error(
    "Expected the ES module FFmpeg core for browser worker loading.",
  );
}
for (const file of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) {
  await copyFile(resolve(source, file), resolve(destination, file));
}
console.log(
  "Copied the single-thread FFmpeg WebAssembly core into public/ffmpeg.",
);
