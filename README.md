# EDITMATE AI

**A free, local-first automatic video editor you can use in a normal web browser.** No desktop app, command-line tools, account, subscription, credits, paid AI API or watermark are required. Choose a video, let Auto Edit find candidate moments, adjust the cut and export an MP4. Video processing runs on your device in FFmpeg WebAssembly; the file is not uploaded to EDITMATE or GitHub.

**Use the website:** [waldas1981.github.io/idkeditauto](https://waldas1981.github.io/idkeditauto/)

> **Honest capability note:** Auto Edit combines FFmpeg scene-change detection, silence detection and explainable window scoring. It does **not** understand jokes, emotions, speech meaning, gameplay events, faces or “viral” potential. Short-form output fits the complete source image inside the chosen canvas with letterboxing; it does not track or centre subjects. Captions, animated effects, transitions, music beat matching, drag-and-drop editing and frame-accurate trims are not implemented. The interface describes these limitations instead of implying those features work.

## Using the website — no installation

1. Open the website in a current desktop browser.
2. Add an MP4 or another format your browser can decode.
3. Select a style and press **Auto Edit my video**.
4. Review the suggested timestamps, choose the moments you want and export the MP4.

The first edit loads the bundled FFmpeg WebAssembly core (about 31 MB) from this site. It may take a little while on a slow connection. After that, analysis and rendering run locally in the browser tab. Keep the tab open during processing. Video decoding and encoding use CPU and browser memory; performance depends on the computer, browser, source length, resolution and codec. There is no artificial export-duration or credit limit, but browsers and available RAM impose practical limits on very large projects. Try a short 720p/1080p H.264 MP4 first if a format fails.

Projects and source files are kept in this browser's IndexedDB on this device. Clearing site data, changing browser/profile, or using private browsing can remove them. Use the download link to keep an export elsewhere. No account or cloud storage is involved.

## What works today

- Responsive React + TypeScript project library and editor interface.
- Browser video metadata and preview, private IndexedDB project persistence and local frame/source handling.
- FFmpeg WebAssembly scene-change analysis, silence detection, explainable highlight windows and progress updates.
- Nine editing personalities that change selection pace/clip count; intensity changes analysis window length.
- Highlight selection, timestamps/reasons, 16:9, 9:16, 1:1 and 4:5 export canvases, editable clip list, local rule-based assistant and saved timeline.
- In-browser MP4 rendering with H.264/AAC (or silent audio), 720p, 1080p or source-sized output, chosen aspect ratio and frame rate. The source is left unchanged.
- Optional local FastAPI backend for people who want disk-backed projects or processing larger files outside browser memory. It is **not required** for the hosted website.

## GitHub Pages

The static site and its single-thread FFmpeg WebAssembly core are deployed at [https://waldas1981.github.io/idkeditauto/](https://waldas1981.github.io/idkeditauto/). GitHub Pages itself runs no application server: all editing in the hosted version is performed inside the visitor's browser. The deployment workflow builds the React app and copies the core from npm into the Pages artifact; users do not download developer tools or install FFmpeg.

## Developer setup (optional)

The website is already usable without this section. For local development you need Node.js 20.19+ and npm. Python and system FFmpeg are only needed if you want to run the optional local API backend.

```bash
npm ci
npm run dev
```

Open the Vite URL (normally `http://localhost:5173`). The app uses the in-browser renderer whenever the local API is unavailable. `npm run dev` automatically copies the FFmpeg WebAssembly core from the installed npm dependency into `public/ffmpeg/`; `npm run build` does the same for production.

### Optional disk-backed local API

To run the FastAPI backend as an alternative to browser processing, install Python 3.10+ and system FFmpeg/FFprobe:

```bash
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux:
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

On macOS, `brew install ffmpeg`; on Debian/Ubuntu, `sudo apt install ffmpeg`. On Windows, install a trusted FFmpeg build and add its `bin` directory to `PATH`. Verify with `ffmpeg -version` and `ffprobe -version`. The API stores its projects in `backend/data/` by default; `EDITMATE_DATA` can point it elsewhere (`.env.example` shows the optional variable). Do not expose this unauthenticated local API to an untrusted network.

### Docker (optional backend)

```bash
docker compose up --build
```

Open `http://localhost:8080`. This starts the static frontend and optional local API; project data is kept in the `editmate-data` volume. Docker, host compute and storage may have costs. The hosted browser-only site does not need Docker or paid hosting from the user.

## Processing, privacy and limits

- The browser loads a same-origin, single-thread FFmpeg WebAssembly core. Media files are selected locally, copied into browser memory for processing, then released; source files are not sent to an EDITMATE service. Browser project persistence uses IndexedDB and is subject to the browser's own storage quota.
- Scene changes come from FFmpeg's `select=gt(scene,0.32)` filter. Silence intervals use `silencedetect` at −34 dB for 0.45 seconds. Overlapping windows are ranked with scene-change density, audio presence and silence ratio. Scores are heuristic suggestions, not model confidence.
- The analysis does not classify meaning, people, gameplay, humour, emotion or viral potential. Review the suggested moments before export.
- Output uses MP4/H.264/AAC. The complete source image is fitted into the chosen canvas to avoid cutting off content, so black bars may appear. “Source” output avoids upscaling; 4K is not a separate promised quality preset. WebM/H.265 output, subtitle rendering, transitions, music, colour filters, motion effects, face tracking and subject-aware cropping are not implemented.
- The timeline saves and renders a selected clip list but is not a full non-linear multitrack editor; drag/drop and frame-accurate trims are not implemented. The assistant is a deterministic local command parser, not an LLM.
- Optional `faster-whisper` requirements are listed for experimentation, but the app does not currently generate transcripts or captions. No AI API key is needed.

## License notes

EDITMATE AI source code is MIT-licensed (`LICENSE`). The browser renderer includes the upstream `@ffmpeg/core` WebAssembly package, which is **GPL-2.0-or-later**; `@ffmpeg/ffmpeg` and `@ffmpeg/util` are MIT-licensed. The deployed build contains that separately distributed WebAssembly core. See `THIRD_PARTY_NOTICES.md` and the package lockfile for dependency versions and upstream source. Review third-party terms before redistributing modified builds. FFmpeg builds and optional model weights retain their own licenses; model licenses vary.

## Tests and build

```bash
npm run build
npm run build -- --base=/idkeditauto/
python -m unittest discover -s backend/tests -v
```

Backend unit tests mock external FFmpeg commands. The sandbox used for development does not include a browser automation runtime or system FFmpeg, so the WebAssembly workflow and real video encode could not be exercised end-to-end here. Test with a short browser-supported local video before relying on a long export.

## Optional API overview

- `GET /api/health` — local backend and FFmpeg availability.
- `GET /api/projects`, `POST /api/projects` — disk-backed projects and uploads.
- `GET /api/projects/{id}`, `/source`, `/thumbnail`, `/frames/{index}` — metadata and local media.
- `POST /api/projects/{id}/auto-edit`, `GET /api/jobs/{job_id}` — background analysis and progress.
- `PUT /api/projects/{id}/analysis` — save a manually adjusted clip list.
- `POST /api/projects/{id}/render`, `GET /api/exports/{project_id}/{export_id}` — render and download MP4.
- Interactive API docs: `http://127.0.0.1:8000/docs` when the optional backend is running.
