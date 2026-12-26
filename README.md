# FileBound

Free, open-source PDF tools that run **entirely in your browser**. Compress, merge, split,
convert images, watermark, protect, rearrange and OCR PDFs — your files are processed in memory
on your own device and are never uploaded anywhere. No accounts, no ads, no daily limits.

Licensed under **AGPL-3.0**. See `PLAN.md` for the full build plan and
`COMPETITIVE-STRATEGY.md` for the market analysis.

## Status

- **Phase 1 — complete.** Project setup, paper/desk design system, shell pages.
- **Phase 2 — complete.** Core PDF library (`src/lib/`) plus the three verification
  spikes: AES-256 encryption that opens in independent readers (PDF.js, Ghostscript),
  Ghostscript-WASM compression in Node + browser Worker, and fully self-hosted
  Tesseract.js OCR (no CDN). 71 tests pass, including real-engine runs.
- **Phase 3 — complete.** All eight tool UIs are built and wired to the core library
  (drag-and-drop intake, password flows, thumbnails, worker-based compression/OCR).
  Remaining: in-browser smoke pass (Phase 4 hardening) and the Astro 7 upgrade.

## Develop

```bash
npm install
npm run dev       # dev server on http://localhost:4321 (OCR assets prepared automatically)
npm run build     # static production build into dist/
npm run preview   # preview the production build
npm run typecheck # astro check
npm test          # vitest — 71 tests incl. real Ghostscript-WASM + Tesseract runs
npm run lint
```

## Privacy

There is no backend. Files are read into browser memory, processed with JavaScript/WebAssembly
libraries bundled with the site, and downloaded again. The service worker caches only the site's
own code for offline use — never your files. See the Privacy page on the site for details and a
60-second way to verify it yourself in your browser's Network tab.
