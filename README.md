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
  CI smoke-verifies it continuously) and a human browser-matrix click-through.
- **Phase 5 — launch prep complete.** Per-tool SEO/Open Graph meta + generated OG
  images, canonical URLs, build-time `robots.txt`, sitemap (with `ASTRO_SITE`),
  offline-after-first-load proven by the e2e suite, and Cloudflare Pages deploy
  instructions under "Deploy" below. The deploy itself is a five-minute dashboard
  step on the owner's Cloudflare account.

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

### Verify nothing is uploaded (60 seconds, by hand)

1. Serve the production build (`npm run build && npm run preview`) and open any tool.
2. Open DevTools → **Network**. Filter by `Fetch/XHR` (or watch all requests).
3. Process a file end-to-end (merge, compress, OCR…).
4. You should see only same-origin `GET` requests for the site's own JS/CSS/images — no file
   bytes, no POSTs, nothing to a third party. Disconnect Wi-Fi and reload: the tool still works
   (the shell is precached; your documents never are).

The automated versions of this check run in CI on every push: `npm run privacy:check`
(static scan of `dist/`) and `npx playwright test` (intercepts every request per tool).

## Deploy (Cloudflare Pages, free tier)

The approved launch host is Cloudflare Pages via Git integration — no server, no uploads
pipeline to build, because there is nothing to deploy but static files. Steps:

1. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → this repo.
2. Production branch: the branch you want live (`main` after merge of the phase branches).
3. Build settings: build command `npm run build`, output directory `dist`.
   Node 22 is pinned by `.nvmrc`.
4. Environment variable: `ASTRO_SITE=https://<your-domain>` — used for canonical URLs,
   Open Graph URLs, `robots.txt`, and the sitemap. Without it the build still works
   (relative URLs, no sitemap).
5. Deploy. Then run `npx playwright test` against the live URL
   (`PLAYWRIGHT_BASE_URL=https://<your-domain> npx playwright test`) as the
   pre-launch privacy + offline check.

## Android app (APK)

The web app at `/app` is also packaged as a native Android app
(Capacitor shell in `android/`, loading the fully bundled offline build —
no server is contacted at runtime). GitHub Actions builds it on
`arena/8b3dda08-filebound` changes (`.github/workflows/android.yml`).

Latest APK: https://github.com/saturogojo777/FileBound/releases/download/app-v1.1.1/FileBound.apk

It is a debug-signed build, so Android will ask you to allow installs
from this source the first time — that is expected for sideloaded APKs.
A signed release build (for Play Store) can be cut later from the same
project. The repository is currently private, so the download link
requires a GitHub login with repo access.
