# Third-party notices

FileBound itself is licensed under **AGPL-3.0** (see `LICENSE`). This file
records the third-party components it uses, their licences, and the role
each plays. Nothing listed here is a paid API, paid SDK, or paid service —
every engine runs locally in the visitor's browser.

## Runtime (bundled into the built site)

| Component                                            | Licence                                                  | Role                                                                  |
| ---------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------- |
| Astro                                                | MIT                                                      | Static site framework                                                 |
| @astrojs/react                                       | MIT                                                      | React islands integration                                             |
| React / ReactDOM                                     | MIT                                                      | Tool-page interactivity (Phase 3+)                                    |
| Tailwind CSS (`tailwindcss`, `@tailwindcss/postcss`) | MIT                                                      | Utility styling via PostCSS (see note in `astro.config.mjs`)          |
| @fontsource-variable/fraunces                        | SIL OFL 1.1                                              | Self-hosted Fraunces variable font (display serif)                    |
| @fontsource-variable/inter                           | SIL OFL 1.1                                              | Self-hosted Inter variable font (body/UI)                             |
| @cantoo/pdf-lib                                      | MIT                                                      | PDF editing + AES-256 protect/unlock (fork of pdf-lib)                |
| pdfjs-dist (PDF.js)                                  | Apache-2.0                                               | Text extraction, rendering, cross-checking encrypted files            |
| @jspawn/ghostscript-wasm                             | **AGPL-3.0**                                             | Compression engine (lazy-loaded in a Worker, ~16 MB, never precached) |
| tesseract.js                                         | Apache-2.0                                               | OCR engine (lazy-loaded in a Worker)                                  |
| tesseract.js-core                                    | Apache-2.0                                               | OCR LSTM cores (WASM), copied to `public/tesseract/core/` at build    |
| eng.traineddata (tesseract-ocr/tessdata_fast)        | Apache-2.0                                               | English OCR language data, self-hosted (gzipped)                      |
| jszip                                                | MIT (we use the MIT branch of its MIT OR GPL-3.0 option) | ZIP packaging for multi-file outputs (Phase 3)                        |

### A note on the AGPL components

Ghostscript-WASM is **AGPL-3.0**, which is why this whole project is
AGPL-3.0 (approved by the project owner, 26 Dec 2026). Because the site
serves that code to browsers, the corresponding source is made available:
FileBound's own source is this repository, and the Ghostscript-WASM build
comes from the open-source `ghostscript-wasm` project (jsscheller) /
`@jspawn/ghostscript-wasm` on npm, itself built from the open-source
Ghostscript interpreter (Artifex). In-process browser use (the engine
reading a user-supplied PDF in the user's own browser) is the use case
AGPL is designed for; no user's files ever leave their device to reach it.

### Self-hosted OCR assets

OCR must never phone home: `scripts/prepare-tesseract.mjs` copies the
Tesseract.js worker bundle and LSTM core files from `node_modules` into
`public/tesseract/` (gitignored, regenerated on `predev`/`prebuild`). The
gzipped English language data is committed. No CDN is contacted at any
point — see `src/lib/ocr-engine.ts`.

## Development only (not distributed in the build output)

TypeScript (Apache-2.0); Vitest, ESLint, Prettier and their plugins,
@astrojs/check, @types/\*, @napi-rs/canvas (MIT — rasterises test fixtures
under Node only; never bundled).

Full licence texts for npm components ship inside `node_modules/<pkg>/`
(`LICENSE` files) in development and are available from the npm registry;
font OFL texts ship with the @fontsource packages.
