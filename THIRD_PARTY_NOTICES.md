# Third-party notices

The application bundles and/or depends on the following third-party packages. Package versions are pinned by `package-lock.json`; their license terms apply in addition to the EDITMATE AI license.

| Package                                                                     | Version | License                   | Upstream                                  |
| --------------------------------------------------------------------------- | ------- | ------------------------- | ----------------------------------------- |
| `@ffmpeg/core` (single-thread WebAssembly core, copied into the site build) | 0.12.10 | GPL-2.0-or-later          | https://github.com/ffmpegwasm/ffmpeg.wasm |
| `@ffmpeg/ffmpeg`                                                            | 0.12.15 | MIT                       | https://github.com/ffmpegwasm/ffmpeg.wasm |
| `@ffmpeg/util`                                                              | 0.12.2  | MIT                       | https://github.com/ffmpegwasm/ffmpeg.wasm |
| `@fontsource/dm-sans`                                                       | 5.3.1   | SIL Open Font License 1.1 | https://github.com/fontsource/font-files  |
| `@fontsource/space-grotesk`                                                 | 5.3.1   | SIL Open Font License 1.1 | https://github.com/fontsource/font-files  |

The FFmpeg WebAssembly core is copied from the published npm package into the generated `dist/ffmpeg/` deployment artifact by `scripts/copy-ffmpeg-core.mjs`. Its corresponding upstream source and license are available from the linked repository and the exact package version in the lockfile. See the upstream projects for complete license texts and notices. The website does not bundle separately downloaded model weights.
