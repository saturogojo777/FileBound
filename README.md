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
- **Phase 3 — complete.** All eight tool UIs are built and wired to the core library.
- **Phase 4 — complete.** Testing & hardening: corpus edge-case tests (80+ passing),
  a static privacy gate over the built assets (`npm run privacy:check`), a Playwright
  privacy suite intercepting every request per tool (runs in CI), keyboard reorder
  paths, performance budgets verified (landing page ships zero JS; engines lazy).
  Remaining before launch: the Astro 7 upgrade (one command on Node ≥ 22.23.4 —
  CI smoke-verifies it continuously), a human browser-matrix click-through, and the
  Phase 5 launch itself.

## Develop

```bash
npm install
npm run dev       # dev server on http://localhost:4321 (OCR assets prepared automatically)
npm run build     # static production build into dist/
npm run preview   # preview the production build
npm run typecheck # astro check
npm test          # vitest — 80 tests incl. real Ghostscript-WASM + Tesseract runs
npm run privacy:check # static gate: no external endpoints in dist/
npx playwright test # runtime privacy gate (needs a one-time browser install)
npm run lint
```

## Privacy

There is no backend. Files are read into browser memory, processed with JavaScript/WebAssembly
libraries bundled with the site, and downloaded again. The service worker caches only the site's
own code for offline use — never your files. See the Privacy page on the site for details and a
60-second way to verify it yourself in your browser's Network tab.
