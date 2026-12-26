# FileBound — Build Plan

> **Status:** DRAFT for owner review. **No code is to be written until this plan is
> explicitly approved.** Research snapshot: 26 December 2026.
> Companion document: `COMPETITIVE-STRATEGY.md`.

---

## 0. What FileBound is

A free, **100% client-side** PDF toolkit that runs entirely in the browser.
Files are read into browser memory, processed on the user's own device, and
downloaded back as new files. Nothing is uploaded to any server — ever.

There is no backend, no account, no database, no analytics on file contents,
and no paid API, paid SDK, or paid cloud service at any point in this plan.
The only runtime is a static site plus WebAssembly/JS libraries bundled with
the page itself.

### v1 tools (the whole scope of v1 — nothing else ships)

| # | Tool | One-line job |
|---|------|--------------|
| 1 | **Compress** | Make a PDF smaller (real image recompression, not just re-saving) |
| 2 | **Merge** | Combine several PDFs into one, in a user-chosen order |
| 3 | **Split** | Extract pages/ranges into one or more new PDFs |
| 4 | **Images to PDF** | Turn JPG/PNG/WebP/etc. images into a PDF |
| 5 | **Watermark** | Stamp text (or an image) across pages |
| 6 | **Protect / Unlock** | Add an open password (AES-256) / remove one when you know it |
| 7 | **Rotate & Reorder** | Visually rotate, reorder, delete and extract pages |
| 8 | **OCR** | Recognise text in scanned/image PDFs → text layer + `.txt` |

Everything else (edit text, sign, redact, PDF↔Word, forms, compare, etc.)
is explicitly **out of v1**.

---

## 1. Prior-art research — what we actually learned from the source code

This section is deliberately based on reading real implementations, not
README feature lists. Repos studied in depth (cloned and read, 26 Dec 2026):

- **Stirling-PDF** (`Stirling-Tools/Stirling-PDF`) — the large self-hosted
  Java platform. Server-side, but the reference for *how each operation
  should behave* and what edge cases matter.
- **jere-mie's pdftools** (`jere-mie/pdftools`) — the closest model for us:
  a purely client-side Astro + React + pdf-lib + pdfjs-dist +
  `@jspawn/ghostscript-wasm` site. Its `src/lib/pdf.ts` is only ~260 lines
  and implements merge/split/rotate/delete/reorder/compress/resize.
- **LocalPDF** (`shin9625/localpdf`) — client-side Vite + React + PWA,
  with notably careful watermark and images-to-PDF cores.
- **My Type PDF** (`meerrahil167-creator/my-type-pdf`) — client-side,
  notable because it actually ships AES-256 protect/unlock in-browser via
  `@cantoo/pdf-lib` (see §1.6 — this solved our hardest v1 problem).
- Plus published engineering write-ups on client-side PDF processing
  (OxygenPDF's WASM architecture notes; DEV articles on pdf-lib limits).

### 1.1 Merge

- **Stirling (`MergeController.java`):** server-side with Apache PDFBox 3.0.8
  (`PDDocument.addPage` per page), plus niceties we should copy in spirit:
  sort modes (by filename, by date created/modified, by PDF title metadata,
  or explicit user order) and an **auto-generated table of contents /
  bookmarks** in the merged file (one outline entry per source file,
  pointing at its first page). Lesson: *merge order metadata and bookmarks
  are expected by power users*, but they are enhancement, not core.
- **pdftools (`mergePdfs` in `src/lib/pdf.ts`):** the minimal correct
  browser version — create a new `PDFDocument`, `copyPages` every donor in
  order, `addPage` each, `save()`. Its `MergeTool.tsx` adds the UX pattern
  worth copying: first-page thumbnails rendered with pdf.js at low scale,
  HTML5 drag-to-reorder **and** ↑/↓ arrow buttons as a fallback (drag alone
  fails on touch/keyboard), remove-per-file, clear-all.
- **Pitfall:** stock `pdf-lib` page copying does not preserve source
  outlines/bookmarks reliably. v1 merge will be page-perfect but will not
  promise bookmark preservation (flagged as a v1.1 investigation, §4).

### 1.2 Split

- **pdftools (`splitPdf`):** loads once, then per range creates a fresh
  document and `copyPages(source, indices)`. Ranges parsed from text like
  `1-3, 5, 8-10` with bounds validation against page count.
  Weakness we will fix: it downloads N files via repeated anchor clicks
  (`downloadMultiple`). Browsers throttle/mess that up. **FileBound will
  ZIP multiple outputs with JSZip** (single download), which is what
  Stirling does server-side (`ZipOutputStream`) and what LocalPDF does
  client-side.
- **Stirling** additionally splits by chapters/bookmarks, by sections, and
  by size/count. We'll ship ranges + "every page a separate file" in v1;
  by-size is a clean v1.1 add because it's just "accumulate pages until
  size budget".

### 1.3 Compress — the hardest tool, and where prior art disagrees most

Three genuinely different strategies exist; we must pick consciously:

1. **`pdf-lib` re-save only** (what most small client-side tools do):
   `save({ useObjectStreams: true })` repacks object streams. Honest
   result: small savings, **zero savings on image-heavy files**, because
   pdf-lib cannot decode/re-encode embedded images at all. Several
   projects document this trap explicitly ("compress" buttons that barely
   compress). Shipping only this would be misleading.
2. **Ghostscript WASM, in a Web Worker** (pdftools'
   `src/workers/ghostscript.worker.ts`): writes the PDF into an
   Emscripten virtual FS, runs
   `gs -sDEVICE=pdfwrite -dPDFSETTINGS=/ebook` (presets: `/screen` 72dpi,
   `/ebook` 150dpi, `/printer` 300dpi, `/prepress`), reads back
   `/output.pdf`. This does real work: image downsampling/re-encoding,
   font subsetting, stream optimisation — while keeping text as text.
   Cost: multi-megabyte WASM download, seconds of CPU per file (hence the
   Worker), and a **licence consequence** (§1.7).
3. **Canvas re-rasterisation** (iKnowAPDF-style, using pdf.js): render each
   page to `<canvas>` at a target DPI, re-embed as JPEG. Big savings on
   scans, but pages become pictures — selectable text, vectors and
   bookmarks are destroyed. Acceptable only as an explicitly-labelled
   "scanned/photo PDFs" mode, never as the silent default.

- **Stirling (`CompressController.java`)** is the cautionary tale in
  complexity: a 1–9 optimisation-level ladder, a custom in-process Java
  `PdfOptimizer`, `qpdf` CLI fallback (levels mapped to
  `--recompress-flate`, `--jpeg-quality=78…34`, `--object-streams=generate`,
  optional zopfli at the top levels), grayscale/line-art preprocessing,
  and a **target-size auto mode** that retries from the *original* input
  at higher levels until the target is met — plus the key behaviour:
  *"if compression didn't shrink the file, return the original and tell
  the user."* We will copy that behaviour and the retry-from-original
  rule; we will not copy the 9-level complexity. Four presets is enough.
- **Decision (needs your approval, §7):** Compress ships with presets
  Screen / eBook / Print / Prepress. The engine is Ghostscript-WASM
  **only if** you approve the AGPL implication in §1.7; otherwise the
  same UI runs a canvas-recompression engine with honest "image-heavy
  PDFs only" labelling, plus the pdf-lib repack as a lossless first pass.
  Either way: show before/after sizes, and if the result is not smaller,
  offer the original instead of silently downloading a bigger file.

### 1.4 Rotate & reorder (organise pages)

- **pdftools:** rotate = `page.setRotation(degrees((current + delta) % 360))`
  per page — a metadata change, lossless, instant. Reorder/delete =
  `copyPages` with a permuted/filtered index list into a fresh document.
  Thumbnails show rotation via CSS `transform: rotate(...)`.
- **LocalPDF (`OrganizeTool`)** goes further and is the better UX model:
  **one grid** where you drag to reorder, click to select, rotate
  selected/all-left/all-right, delete selected, and extract selected —
  with a live "N deleted, N rotated" change summary before committing.
- **FileBound v1:** adopt LocalPDF's single-grid "Rotate & Reorder"
  tool. Also adopt pdftools' `WeakMap` thumbnail cache keyed by the
  file's `ArrayBuffer` so pdf.js doesn't re-parse the same document for
  every thumbnail, and lazy-render thumbnails (IntersectionObserver or
  chunked batches) so a 300-page PDF doesn't freeze the tab on open.
- Stirling additionally has *auto-rotate* (content-based skew/orientation
  detection). Out of v1 — it's server ML territory.

### 1.5 Watermark

- **Stirling (`WatermarkController.java`):** PDFBox
  `PDPageContentStream` in APPEND mode per page, transparency via
  `PDExtendedGraphicsState.setNonStrokingAlphaConstant(opacity)`,
  text **or** image, rotation + width/height spacing (i.e. tiled), custom
  colour, and an optional `convertPdfToImage` mode that rasterises pages
  so the watermark is baked in and can't be lifted off as text.
  One performance lesson in their code comments: load/embed the watermark
  font **once per document** — re-embedding per page held a full ~10 MB
  CJK font copy per page in memory.
- **LocalPDF (`src/core/transform.ts`)** solves the browser-specific trap:
  pdf-lib's built-in `StandardFonts` (Helvetica etc.) only encode WinAnsi
  text — Japanese/CJK/emoji watermark text would crash or mojibake. Their
  fix: try `font.encodeText(text)`; if it fails, render the text to a
  transparent PNG with Canvas 2D (system fonts, any Unicode) and stamp
  the PNG instead, falling back to a WinAnsi-sanitised string only when
  Canvas is unavailable. They also cap tiles per page (200) and support
  diagonal/centre/tiled layouts with a live CSS preview.
- **FileBound v1:** text watermark (diagonal/centre/tiled, angle,
  opacity, size, colour) + image watermark (PNG/JPG/WebP stamp, opacity,
  scale, position). Use the Canvas-PNG trick for any text the standard
  font can't encode. Be honest in UI copy: an overlay watermark sits *on*
  the page; the rasterise-to-bake option is a possible v1.1 (it destroys
  text selectability, so it must be opt-in).

### 1.6 Protect / Unlock — stock pdf-lib cannot do this. Plan accordingly.

This is the one tool where "just use pdf-lib" is false:

- Stock `pdf-lib@1.17.1` (MIT) has **no encryption support**: it cannot
  write a password-protected PDF, and it cannot truly decrypt one.
  Its `ignoreEncryption: true` load option does **not** decrypt anything —
  it merely suppresses the error, and pages copied from an
  encrypted-with-user-password file come out blank/corrupt. Multiple
  prior-art projects call this out as their #1 footgun. **We will never
  use `ignoreEncryption` to fake it.**
- **Stirling (server-side)** uses PDFBox `StandardProtectionPolicy`
  (256-bit), with a sophisticated split between *user/open* password and
  *owner/permissions* password, selective removal, and a server policy on
  whether owner passwords are honoured. That's the behaviour spec, not
  the implementation we'll copy.
- **The verified browser path:** `@cantoo/pdf-lib` (MIT, v2.11.1 via npm —
  a maintained fork of pdf-lib) adds `doc.encrypt({ userPassword,
  ownerPassword, algorithm: "AES-256", permissions })` and
  `PDFDocument.load(bytes, { password })`. This is exactly what
  My Type PDF ships client-side today (its `security.js`: "Encrypt with
  AES-256 & Download" / load-with-password → copy pages to a fresh doc →
  save unencrypted), and Stirling's own frontend depends on
  `@cantoo/pdf-lib` too. A separate thin wrapper ecosystem
  (`pdf-lib-encrypt`, Web Crypto based, `/V5 /R6 /AESV3`) also exists.
- **FileBound v1 plan:** use `@cantoo/pdf-lib` for this tool only
  (merge/split/etc. can use the same fork for consistency — it's a
  drop-in superset; final call in Phase 2 spike, §3). Protect = set an
  open password (+ optional separate owner/permissions password and
  print/copy/modify permission toggles). Unlock = user supplies the
  password they are authorised to use; we load with it (wrong password
  must fail loudly — never emit a "successfully unlocked" corrupt file),
  copy pages into a fresh unencrypted document, save. pdf.js renders
  protected files for thumbnails via `getDocument({ data, password })`
  after prompting — so a locked file dropped into Merge can be handled
  gracefully instead of erroring.
- **Explicit limits to state in the UI/docs:** permission flags
  (no-print etc.) are advisory in every PDF reader, not DRM; a forgotten
  password is unrecoverable by design; we only remove protection when
  the user provides the correct password (no "crack/remove without
  password" claim — note many PDFs carry only an *owner* password with an
  empty user password and open freely; those *can* be re-saved without
  protection legitimately, and we'll handle that case via the normal
  load path rather than special-casing).

### 1.7 Libraries, licences, and the one real legal decision

| Library | Role | Licence | Cost | Notes |
|---------|------|---------|------|-------|
| `pdf-lib` 1.17.1 | Structural edits | MIT | Free | No encryption, no image re-encoding |
| `@cantoo/pdf-lib` 2.11.1 | Same + AES-256 encrypt/decrypt | MIT | Free | Verified current fork; Phase-2 spike must re-verify Acrobat/Preview interop |
| `pdfjs-dist` 5.x | Rendering thumbnails/previews, OCR rasterisation | Apache-2.0 (Mozilla PDF.js) | Free | Bundle the worker locally (`?url`), never a CDN — privacy/offline |
| `@jspawn/ghostscript-wasm` 0.0.2 | Compress engine (Worker) | **AGPL-3.0** | Free, copyleft | Ghostscript itself is AGPL. Using it in a network-served app triggers AGPL source-provision duties for the combined work. **Needs your explicit licence decision (§7).** pdftools ships MIT for its own code while depending on this — we should not copy that ambiguity blindly. |
| `tesseract.js` 7.x | OCR engine (Worker) | Apache-2.0 | Free | Self-host core WASM + `eng.traineddata`; lazy-load per tool |
| `jszip` 3.10.1 | Multi-file output ZIP | MIT | Free | Split/compress batches, OCR sidecar |
| Astro / React / Tailwind | Site + tool islands | MIT / MIT / MIT | Free | §2 |
| Fontsource (Fraunces, Inter) | Self-hosted fonts | OFL / OFL | Free | No Google Fonts CDN at runtime (offline/privacy) |

Alternatives considered and set aside:

- **`qpdf` compiled to WASM** (used by OxygenPDF for decrypt-then-edit):
  qpdf is Apache-2.0, which would sidestep the AGPL question for
  *decryption*, but a maintained, npm-ready qpdf-wasm build still needs
  verification (size, freshness, API). Listed as a Phase-2 spike
  candidate, not a day-one commitment. qpdf does not do Ghostscript-style
  image downsampling, so it doesn't replace the compress engine anyway.
- **Server-side anything** (Stirling-style Java/Python + Ghostscript CLI):
  rejected — it breaks the core promise (files never leave the device)
  and adds hosting cost/complexity. Stirling is our behaviour reference,
  not our architecture.
- **Paid SDKs/APIs** (Adobe PDF Embed/Extract, PDF.co, ConvertAPI, etc.):
  rejected outright per your constraint.

### 1.8 OCR — what the browser can and cannot honestly do

- **Stirling (`OCRController.java`):** tries OCRmyPDF first (which keeps
  original pages/fonts and *adds* a hidden text layer, with deskew/clean/
  rotate preprocessing), falls back to in-process native Tesseract
  (JavaCPP bindings), then to the Tesseract CLI (which rasterises every
  page). Renders at **300 DPI** ("Tesseract's recommended minimum").
  Optional sidecar `.txt` in a ZIP.
- **Browser reality (Tesseract.js):** Tesseract compiled to WASM,
  typically 3–8 s/page for a balanced preset. It returns text + word
  bounding boxes; it does not deskew/clean like OCRmyPDF. Building a
  *searchable PDF* in-browser means: render page at 300 DPI via pdf.js →
  OCR → create a new PDF page with the rendered image **plus** invisible
  text positioned from the word boxes (pdf-lib text render-mode 3), or
  export plain `.txt`. The rasterised-image + hidden-text result is
  genuinely searchable/selectable but is not identical to OCRmyPDF's
  surgical text-layer-over-original. **We will say so plainly in-product.**
- **FileBound v1:** English (`eng`) only at launch, self-hosted trained
  data + core variants (SIMD/relaxed-SIMD/plain picked by capability,
  as lunnar211's `pdf-tools-hub` does), lazy-loaded only when the OCR
  tool is opened. Outputs: searchable PDF **and** copy/download `.txt`
  (plus ZIP sidecar option). Per-page progress with a working cancel.
  Detect "this page already has real text" via pdf.js text extraction
  and warn/skip instead of OCR-ing over good text (Stirling handles this
  via OCRmyPDF's `PriorOcrFoundError` — same idea, cheaper check).
  Additional languages (incl. Urdu/Arabic-script traineddata, relevant
  to our region) are a v1.1 fast-follow: language files are lazy
  downloads, so adding a language is data, not architecture.

### 1.9 Cross-cutting tricks worth stealing (all verified in source)

- **Slice before you hand off.** pdf.js and Workers *detach* transferred
  buffers. pdftools does `data.slice(0)` when posting to the Ghostscript
  worker; LocalPDF/My-Type-PDF clone bytes before `getDocument`. Rule for
  FileBound: never give a library the caller's only copy.
- **Transfer, don't clone, in Workers** (`postMessage(msg, [buffer])`) —
  and process files one at a time, dropping references as you go.
  `PDFDocument.load` keeps the whole parsed graph in memory; a 200 MB
  batch held twice will OOM a mobile tab. FileBound will warn early
  (file-size sum + `navigator.deviceMemory` where available) instead of
  dying silently.
- **Revoke object URLs** after downloads (`URL.revokeObjectURL`), or every
  operation leaks a blob for the life of the page.
- **Thumbnail scale discipline:** 0.35–0.5 for grids (pdftools),
  render only what's visible. Full-page renders happen only in
  Watermark preview / OCR / canvas-compress, one page at a time.
- **If it didn't shrink, say so** (Stirling compress): never download a
  larger "compressed" file without telling the user.
- **Errors in human language:** map pdf-lib/pdf.js errors (password,
  WinAnsi encode, invalid header) to plain sentences (My Type PDF's
  `friendlyError` pattern). No raw stack traces in the UI, ever.
- **PWA/offline is proven, not speculative:** LocalPDF precaches the app
  shell **and** `pdf.worker.min.mjs` via a service worker (Workbox), so
  the toolkit works offline after first visit. FileBound will do the
  same; the heavy compress/OCR engines stay lazy (not precached) but
  become available offline once loaded once.

---

## 2. Tech stack — choices and reasons

| Layer | Choice | Why |
|-------|--------|-----|
| Site framework | **Astro (static) + React islands** (`client:only="react"` for tool pages) | pdftools proves this exact shape. Static HTML per tool = a real, indexable, keyword-titled page per tool (our SEO lifeline vs. iLovePDF/Smallpdf), while each tool hydrates as a React island so the landing page ships almost no JS. File-based routing matches our one-route-per-tool structure. |
| Language | **TypeScript everywhere** | pdf-lib/pdf.js APIs are typo-prone; types catch buffer/option mistakes at build time. Strict mode on. |
| Styling | **Tailwind CSS v4** (`@tailwindcss/vite`) + small hand-written CSS for paper texture/motion | Fast to build consistent tool UIs; theme tokens map 1:1 to the design system (§5). |
| PDF editing | **`@cantoo/pdf-lib`** (fallback: stock `pdf-lib` + separate encrypt wrapper — decided in Phase 2 spike) | Only MIT-licensed browser path that covers merge/split/rotate/watermark/images **and** AES-256 protect/unlock. |
| PDF rendering | **`pdfjs-dist`** with locally bundled worker | Thumbnails, previews, OCR rasterisation, text-layer detection. No CDN worker = no third-party code touching user files, works offline. |
| Compress engine | **Ghostscript-WASM in a Web Worker** *if AGPL approved* (§1.7/§7), else canvas/pdf-lib engines | Only client-side engine that truly downsamples images + subsets fonts while preserving text. Worker keeps UI alive during 2–30 s jobs. |
| OCR engine | **Tesseract.js** in a Web Worker, self-hosted | Apache-2.0, no API keys, no per-page cost. Lazy core + language data. |
| ZIP output | **JSZip** | Batch split/compress downloads as one file (browser-friendly). |
| Icons | Inline SVG set (Lucide-style paths, MIT) | No icon-font CDN; matches pdftools' hand-drawn SVG approach. |
| Fonts | **Fraunces + Inter via Fontsource** (self-hosted woff2) | OFL-licensed; zero runtime requests to Google; offline-safe. |
| PWA | Service worker precache (Workbox via `vite-plugin-pwa` pattern within Astro, or a small hand-rolled SW) | "Install it, use it on a plane" is a headline differentiator (§6 in strategy doc). Precise mechanism decided in Phase 1; requirement is fixed: app shell + pdf.js worker precached, WASM engines lazy. |
| Testing | **Vitest** (core-logic unit tests with pdf-lib-generated fixtures) + **Playwright** (tool-page smoke tests) | LocalPDF's suite shows the pattern: generate PDFs in-test, assert page counts/sizes/rotations. Playwright asserts the privacy invariant (no network upload) with request interception. |
| Hosting (launch) | Static files on a **free static host** — exact host needs your approval (§7) | The build output is pure static files; any static host works. No server = no hosting bill, no file-processing liability. *Not* committing to a vendor in this plan. |
| CI | GitHub Actions (build + test on push) | Free for public repos; standard. |

### Deliberately not chosen

- **Next.js / SPA-only React:** renders tool pages client-side, weakening
  per-tool SEO — our main acquisition channel. Static Astro pages avoid
  that entirely. (Next static export would also work; Astro is lighter
  for a mostly-static site with a few interactive islands.)
- **A backend of any kind:** breaks the privacy promise, adds cost.
- **Electron/Tauri desktop app for v1:** Stirling already covers desktop;
  a browser PWA that works everywhere is the sharper v1 wedge. Desktop
  packaging can wrap the same static build later if users ask.

### Repo layout (target)

```
src/
  lib/pdf.ts            # core ops: load, merge, split, rotate, watermark, images, protect…
  lib/thumbnails.ts     # pdf.js rendering + WeakMap cache + lazy grid hook
  lib/download.ts       # slugify names, blob download, ZIP packaging, size formatting
  lib/errors.ts         # friendly-error mapping
  lib/ranges.ts         # "1-3, 5" parsing/validation (shared by Split/OCR/extract)
  workers/compress.worker.ts   # Ghostscript WASM (if approved)
  workers/ocr.worker.ts        # Tesseract.js
  components/tools/*.tsx       # one React island per tool
  components/DropZone.tsx      # shared drag-and-drop intake (accept-filterable)
  components/PageGrid.tsx      # shared thumbnail grid (reorder/rotate/select)
  pages/*.astro         # one static page per tool + home + privacy/about
  styles/global.css     # Tailwind v4 theme tokens (§5) + paper texture
public/tesseract/       # self-hosted OCR core + eng.traineddata (lazy)
public/manifest.webmanifest, icons
```

All PDF logic lives in `lib/` as pure `ArrayBuffer → ArrayBuffer`
functions (pdftools' structure, hardened). Tool components only handle
files, state and presentation — which is what makes the unit tests and
the Phase-3 tool-by-tool rollout possible.

---

## 3. Build phases — with a definition of done for each

> Timings are relative order-of-work, not calendar promises. No phase
> starts until the previous phase's "done" is met *and* you've approved
> the plan (§7). Code writing starts only on your explicit go-ahead.

### Phase 0 — Research *(complete — this document is its output)*

**Done when:** prior art read at source level (§1), competitor pricing
captured (`COMPETITIVE-STRATEGY.md`), stack + licences decided, open
decisions listed for approval (§7). ✅ Pending your review.

### Phase 1 — Project setup & design system

- Scaffold Astro + React + TS + Tailwind v4; strict TS; ESLint/Prettier.
- Paper/desk design system (§5): tokens, Fraunces/Inter self-hosted,
  grain texture, buttons/dropzone/page-shell components.
- Static pages (no tools yet): home (editorial tool index), privacy page
  ("your files never leave this device" — written to be screenshot-
  verifiable), about/open-source page.
- PWA shell: manifest + service worker precaching app shell + pdf.js
  worker; verify offline reload works with an empty cache-disabled path.
- CI: build + typecheck + test.

**Done when:** `npm run build` produces a deployable static site; home
and privacy pages match §5 (you'd recognise the paper theme without the
logo); offline reload after first visit works; Lighthouse a11y/contrast
checks pass on the shell.

### Phase 2 — Core PDF library + verification spikes

Build `src/lib/*` (no UI): load/info, merge, split (+ranges), rotate,
reorder/delete/extract, images-to-PDF, watermark (text + image), protect/
unlock, compress wrappers, OCR pipeline functions. Pure functions,
fully unit-tested with generated fixtures.

**Spikes (time-boxed, results reported before committing):**

1. **`@cantoo/pdf-lib` encryption interop:** encrypt a fixture → open in
   pdf.js, browser PDF viewers, and (via a test file you can check)
   Acrobat/Preview-equivalent readers; wrong-password must throw;
   owner-password-only files must behave. *Fail → fallback: stock
   pdf-lib + `pdf-lib-encrypt`-style wrapper, re-spike.*
2. **Ghostscript-WASM:** bundle size, first-load time on mid-tier
   hardware, correctness on text/vector/image PDFs at `/ebook`, Worker
   transfer behaviour. *Only if AGPL approved; else spike the canvas
   engine's quality/size trade-off on the same fixtures.*
3. **Tesseract.js self-hosting:** worker + core variant selection +
   `eng.traineddata` from `/public`, zero CDN requests (assert in test),
   300-DPI page OCR timing, invisible-text-layer construction in pdf-lib.
4. **Memory guardrails:** 100 MB+ file behaviour on desktop; set the
   warn/block thresholds from evidence, not guesses.

**Done when:** every v1 operation works headlessly on fixtures (page
counts, rotations, sizes, encryption round-trip, OCR text contains
expected words); spike outcomes written into `PLAN.md` results; the
compress-engine and pdf-lib-fork decisions are locked with your sign-off.

### Phase 3 — Tools, one at a time (each independently shippable)

Order is deliberate: structural tools first (they share the PageGrid),
then content tools, then the heavy engines last.

1. **Merge** — multi-file intake, first-page thumbnails, drag + arrows
   reorder, sort-by-name helper, output name slug. *(Stirling TOC/
   bookmarks: investigate in-spike; ship only if pdf-lib fork supports
   it cleanly.)*
2. **Split** — ranges parser UI with inline validation, every-page mode,
   ZIP download.
3. **Rotate & Reorder** — PageGrid: drag reorder, per-page ±90°,
   select-multi rotate/delete/extract, change summary, thumbnails lazy.
4. **Images to PDF** — JPG/PNG native embed; WebP/GIF/HEIC via
   Canvas/`createImageBitmap` transcode; A4/Letter/Fit, auto-orientation,
   margins, order + rotate per image.
5. **Watermark** — text (diagonal/centre/tiled, angle, opacity, size,
   colour, Canvas-PNG fallback for non-WinAnsi) + image stamp; live
   preview on page 1.
6. **Protect / Unlock** — password fields (show/hide), confirm-password,
   permission toggles (print/copy/modify), wrong-password errors,
   pdf.js password prompt integrated into shared intake so locked files
   fail kindly everywhere else.
7. **Compress** — preset picker with plain-English DPI descriptions,
   Worker progress (per-file in batch), before/after sizes, "didn't
   shrink → original offered" rule, batch ZIP.
8. **OCR** — language picker (English at launch), 300-DPI render → Worker
   OCR with per-page progress + cancel, outputs: searchable PDF and/or
   `.txt`; already-has-text detection.

**Done per tool when:** happy path + at least its top-3 error paths
(wrong file type, corrupt file, password/empty input) work; output
re-opens correctly in pdf.js *and* a second reader; unit tests cover the
core function, Playwright smoke covers the page; copy states limits
honestly (e.g. OCR rasterisation note). **Phase done when** all 8 tools
meet that bar.

### Phase 4 — Testing & hardening

- **Privacy test (the important one):** Playwright request interception
  across every tool asserts zero requests carrying file bytes / zero
  POSTs to anywhere except (in dev) localhost. This test is a release
  gate.
- **Browser matrix:** Chrome/Edge/Firefox/Safari desktop + mobile
  Safari/Chrome Android smoke per tool (esp. drag-drop, Worker, WASM,
  `createImageBitmap` fallbacks).
- **Corpus:** text PDFs, scanned PDFs, photo-heavy, 500-page docs,
  owner-password-only files, AES-256 files from Acrobat-class producers,
  non-PDF files renamed `.pdf`, truncated files.
- **Performance budgets:** landing page JS minimal (islands only);
  pdf.js worker from cache; compress/OCR engines fetched only on demand;
  thumbnail grids stay responsive at 300 pages (measure + lazy-render).
- **Accessibility:** keyboard paths for drag operations (arrow-move
  buttons + PageGrid keyboard reorder), focus states in teal, contrast
  verified (teal `#22505A` on `#F3F1EC` passes for large/UI text; body
  text uses ink, not teal), `prefers-reduced-motion` respected.
- **i18n readiness:** strings centralised; v1 ships English. (Urdu/
  Arabic OCR languages are data additions, §1.8.)

**Done when:** matrix passes, privacy gate green, no P0/P1 defects open,
performance budgets met on a mid-tier Android profile.

### Phase 5 — Launch

- Production static build → your approved free static host (§7);
  custom domain only if you choose one.
- Per-tool SEO meta (title/description/OpenGraph/canonical) — the
  pdftools Layout pattern, written in FileBound's voice.
- `robots.txt`, sitemap, privacy + about pages live; README with
  "how to verify nothing is uploaded" instructions.
- Licence decision executed: repo licence + third-party notices
  (incl. AGPL notices *iff* Ghostscript ships).
- Announce-ready assets: OG image in paper theme.

**Done when:** the deployed site passes the Phase-4 privacy test against
the *production* build, works offline after first load, and all 8 tools
complete their smoke paths on the live URL. Launch ≠ done tinkering:
post-launch backlog (§4) is triaged with you.

---

## 4. Post-v1 backlog (explicitly *not* v1 — for later approval)

- Merge bookmarks/TOC preservation; split-by-size/chapters.
- OCR languages beyond English (incl. Urdu, Arabic, French, Spanish…);
  OCR deskew/clean (needs a preprocessing step Tesseract.js lacks —
  investigate, don't promise).
- Watermark "bake-in" (rasterise) mode; page numbers/headers-footers
  (LocalPDF proves these are cheap once PageGrid exists).
- PDF→images export (pdftools already proves the pdf.js canvas path);
  metadata view/scrub; delete-pages as its own SEO page.
- qpdf-WASM decrypt path if the `@cantoo/pdf-lib` spike disappoints.
- Desktop wrapper (Tauri) reusing the same static build — only if users
  pull for it.

---

## 5. Design direction — "paper on a desk"

**Concept:** the site looks like a well-kept desk in a print shop — warm
paper, ruled index lines, a serif masthead — not a SaaS dashboard.
No gradients-as-decoration, no glassmorphism, no purple/blue anything.

| Token | Value | Use |
|-------|-------|-----|
| Paper | `#F3F1EC` | Page background (warm ivory, matched in tests) |
| Ink | `#1B1E22` (exact value from owner's design artboard — corrected 26 Dec 2026) | Body text, headlines |
| Teal accent | `#22505A` | Primary actions, dropzone border, selection, links |
| Teal deep | `#193E46` (hover) | Button hover / pressed |
| Paper card | `#FBFAF6` | Tool sheets, dropzone interior |
| Rule line | `#D9D2C4` | Index rows, dividers |
| Danger/success | muted brick `#A33B2E` / desk-green `#2F6B4F` | Errors/results only |

- **Type:** Fraunces (serif, headlines + tool names + big numerals),
  Inter (body/UI). File sizes/page counts in tabular Inter or system
  mono — sparingly. Self-hosted via Fontsource.
- **Texture:** a whisper of SVG.fs grain over the paper (pdftools does
  this on dark; we do it at ~3% opacity on ivory) + soft, short shadows
  under "sheets". Nothing else decorative.
- **Landing page:** masthead ("FileBound — PDFs, bound again." — copy
  TBD with you), then an **editorial index**: numbered tool rows on
  ruled lines (`01 Compress …`), teal on hover, serif numerals.
  Deliberately *not* a card grid.
- **Tool pages:** the dropzone is a paper tray (dashed teal rule,
  centred serif instruction); selected files/pages become a neat stack
  of paper thumbnails with soft shadow; the primary button is solid
  teal, serif label ("Merge PDFs", "Split & Download"). Progress is a
  thin teal rule filling, like ink.
- **Home-tool affordance map:** every tool page carries the same trust
  line under the dropzone: *"Processed on your device. Nothing uploads."*
- **Responsive:** index rows stack; PageGrid goes 2-up on phones;
  touch targets ≥44px; drag alternatives (arrows/long-press move) always
  present.
- **Motion:** short fade/rise on tool state changes (150–300ms),
  `prefers-reduced-motion` disables. No scroll-jacking, no parallax.

---

## 6. Risks & honest limitations (v1)

| Risk | Mitigation in plan |
|------|--------------------|
| AGPL Ghostscript forces whole-app copyleft/network-source duties | §7 decision gate before Phase 2; canvas-engine fallback keeps v1 shippable MIT-clean |
| `@cantoo/pdf-lib` encryption interop surprises (object streams, R6 edge cases) | Phase-2 spike with cross-reader fixtures; fallback wrapper path scoped |
| Browser memory ceilings on huge files (esp. mobile Safari) | Early size warnings, one-file-at-a-time processing, slice/transfer discipline, threshold evidence from spike |
| OCR quality/ speed (3–8 s/page; rasterised output) | Honest labelling, cancel + progress, 10-page soft guidance, `.txt` export always available |
| Watermark text limited to WinAnsi in pdf-lib | Canvas-PNG stamp fallback (LocalPDF pattern) |
| Images formats beyond PNG/JPG (WebP/HEIC/GIF) | Canvas transcode path in Images-to-PDF |
| Competitor SEO dominance | Per-tool static pages + editorial index; privacy wedge instead of head-on feature race (strategy doc) |

---

## 7. Decisions needed from you before any code

1. **Ghostscript-WASM licence:** (a) approve AGPL-3.0 for the compress
   engine → we'd licence FileBound AGPL-3.0 (or keep engine isolated
   with full source provision + notices) for true compression; or
   (b) stay MIT-clean → compress via canvas/pdf-lib engines with
   honest labelling (weaker on text PDFs). *Recommendation: decide
   after the Phase-2 spike shows both engines' numbers — but the
   licence posture must be chosen before Compress is built.*
2. **Protect engine:** approve `@cantoo/pdf-lib` (MIT fork) as the
   encryption path, subject to the Phase-2 interop spike.
3. **Framework:** approve Astro + React islands + Tailwind v4 (§2).
4. **OCR v1 scope:** English-only at launch (architecture ready for
   more languages), searchable-PDF + `.txt` outputs.
5. **Protect scope:** open-password + optional owner password +
   print/copy/modify toggles in v1; selective/staged removal is post-v1.
6. **Repo licence (if not settled by #1):** MIT (recommended default)
   vs AGPL-3.0 (required if #1a).
7. **Launch host:** which free static host (e.g. GitHub Pages,
   Cloudflare Pages, Vercel free tier) — all $0 for static output,
   but the choice is yours; no deploy happens before you pick.

**Next step:** your corrections/approval on this document and on
`COMPETITIVE-STRATEGY.md`. On your explicit go-ahead, Phase 1 starts.
Until then: no code.

### Decision record — approved by owner, 26 December 2026

1. **Ghostscript-WASM (AGPL-3.0): APPROVED.** FileBound's model is
   free/open-source anyway, so AGPL fits rather than conflicts.
2. **`@cantoo/pdf-lib` (MIT) for encryption: APPROVED** (subject to the
   Phase-2 interop spike).
3. **Astro + React islands + Tailwind v4: APPROVED.**
4. **OCR English-only at v1 launch: APPROVED.**
5. **Protect scope (open + owner password, permission toggles;
   selective removal post-v1): APPROVED.**
6. **Repo licence: AGPL-3.0** (consistent with decision 1).
7. **Launch host: Cloudflare Pages** (free tier, unlimited bandwidth,
   easy custom domain).
8. **Design token correction:** Ink is `#1B1E22` per the owner's design
   artboard (supersedes the `#22302F` draft in §5).

Phase 1 approved to start. One phase at a time; each phase tested and
committed with proof before moving on.

### Phase 3 completion record — 26 December 2026

All eight tools shipped as React islands on the Phase 1 shell pages:
Merge (thumbnails, drag + arrows, sort-by-name), Split (ranges /
every-page / extract, ZIP output), Rotate & Reorder (lazy thumbnail
grid, drag, multi-select rotate/delete/extract), Images to PDF
(PNG/JPEG native, WebP/GIF transcoded via Canvas, per-image rotate),
Watermark (text/image, live page-1 preview, Canvas-PNG fallback),
Protect & Unlock (AES-256, permission toggles, show/hide passwords),
Compress (Ghostscript worker, batch + ZIP, didn't-shrink rule), OCR
(300-DPI render, progress + cancel, text-layer detection, searchable
PDF + .txt). Core-library outputs were already cross-verified in
Phase 2 (PDF.js + Ghostscript second readers). In-browser click-through
verification is diarised into Phase 4 (no browser in the build sandbox);
the Astro 7 upgrade (fixes the 7 audit advisories in the build
toolchain) is likewise queued for Phase 4.

### Phase 4 completion record — 26 December 2026

- **Privacy gate (release gate):** two halves. Static — `scripts/privacy-check.mjs`
  scans `dist/` for external URLs/channels against a classified allowlist (library
  namespace identifiers, doc comments, Tesseract's unused CDN defaults) and asserts
  the local OCR overrides shipped; runs in CI after build and as a vitest case.
  Runtime — Playwright suite (`tests/e2e/privacy.spec.ts`) intercepts every request
  while each tool intakes real fixtures and asserts same-origin GETs only, zero
  bodies, engines lazy (no GS wasm / tessdata on page load). Runs in CI against the
  production build; the same suite is the Phase 5 pre-launch check on the live URL.
  (Local sandbox has no browser and its egress allowlist blocks the Playwright CDN,
  so the runtime half executes in CI. First executed 26 Dec 2026: 12/12 green in
  Chromium against the production build — every tool intaked real fixtures with
  zero foreign requests, zero non-GETs, zero bodies; engines proven lazy.)
- **Corpus:** empty/png-renamed/text-renamed/header-only files, deep-truncated PDFs.
  Found + fixed: pdf-lib "recovers" severely truncated files into 0-page zombie
  documents; `loadPdf`/`probePdf` now reject page-less parses as damaged. Also:
  300-page organise correctness, wrong-password error codes.
- **Performance budgets (verified in dist/):** landing page loads zero JS; tool
  pages load only their own island chunk; Ghostscript (16 MB) and Tesseract assets
  fetch strictly on demand; thumbnails IntersectionObserver-lazy.
- **Accessibility:** skip link, arrow-button keyboard reorder in Merge/Images and
  new ←/→ move buttons in the PageGrid, teal focus states, contrast re-verified.
- **Astro 7:** attempted — 7.5.3 hard-gates Node < 22.23.4 at runtime (sandbox:
  22.22.3), so the upgrade is not committed; a CI `astro7-smoke` job installs
  latest Astro 7 + React plugin and builds on every push, keeping the upgrade a
  one-command follow-up on any current Node. Verified green 26 Dec 2026. The 7 audit advisories remain
  build-toolchain-only (production output is static, zero-JS landing).
- **Browser matrix:** no browser exists in the build sandbox; the matrix is
  covered by (a) CI Chromium privacy suite, (b) a human click-through checklist
  handed to the owner with the Phase 4 report, (c) Phase 5 live-URL smoke.
- **i18n readiness:** v1 ships English; strings live in the tool components
  (noted honestly — full string centralisation deferred to post-v1 if pursued).

### Phase 5 completion record (launch prep) — 26 December 2026

Code-side launch prep is complete; the deploy itself is a five-minute dashboard
step on the owner's Cloudflare account (exact settings in README → Deploy), since
the build sandbox has no Cloudflare access and must not hold credentials.

- **SEO/social meta:** Layout emits canonical, Open Graph, Twitter cards, theme
  colour, robots control, and JSON-LD WebSite data for every page; each tool gets
  its own OG image. Absolute URLs come from `ASTRO_SITE` at deploy time; local
  builds degrade to relative URLs gracefully.
- **OG art:** `scripts/gen-og.mjs` renders `public/og/default.png` + 8 per-tool
  1200×630 images in the paper theme (Fraunces/Inter, tilted sheet card, teal seal)
  with @napi-rs/canvas — visually verified.
- **Sitemap/robots:** `@astrojs/sitemap` gated on `ASTRO_SITE`; `robots.txt` is a
  build-time endpoint adding the Sitemap line only when a site origin exists.
  CI builds with a placeholder origin so both paths are exercised per push.
- **Offline:** e2e gained a service-worker test (load Merge, go offline, reload —
  tool still works), executed in CI against the production build.
- **Done criteria status:** production build on the approved host = pending the
  owner's Cloudflare Pages git connection (instructions in README, verified
  settings: build `npm run build`, output `dist`, `.nvmrc` pins Node 22,
  `ASTRO_SITE=https://<domain>`); privacy suite against the live URL =
  `PLAYWRIGHT_BASE_URL=… npx playwright test` (same suite, one env var);
  offline after first load = proven in CI; 8-tool live smoke = owner's
  click-through on the deployed URL (checklist in the Phase 5 report).
- **Licence:** executed in Phase 2 (AGPL-3.0 repo licence, THIRD_PARTY_NOTICES
  including the Ghostscript-WASM AGPL note + tessdata attribution).
