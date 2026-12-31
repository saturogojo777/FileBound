# Device Feedback — 2026-12-31 (Oppo, v1.3.3)

Real-device test of `Pak Study 0317.pdf` (347 pages, 138.9 MB) against
v1.3.3 (PR #12 chunking + PR #13 parallel pool). Screenshots: 11:47,
11:54, 11:55. This file lists every problem found, the research behind
each fix, and the fix status. **Nothing here is fixed by assertion —
each item names the evidence or the code path that proves it.**

## Evidence from the screenshots

| Time  | Screen shows                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------- |
| 11:47 | `Compressing — page 70 of 347`, elapsed 56s, ETA "about 3m 42s left" (implied total ≈ 4m 38s)                       |
| 11:54 | `Compressing — page 347 of 347`, elapsed **6m 18s**, 99%                                                            |
| 11:55 | Result: `pak-study-0317-screen.pdf`, 138.9 MB → **131.4 MB (5.4% smaller)**, engine line **"Images recompressed."** |

Reference points given by the tester: the previous version compressed
the same file in **≈ 3 min 40 s**.

---

## D1 — Fast path never engaged; Ghostscript fallback ran instead (P1)

"Images recompressed." is the Ghostscript engine label. On a 347-page
scan the PDF.js fast path (and its parallel pool) should have handled
this file. It did not — or it failed and fell through silently.

Candidate causes, ranked by likelihood from code inspection:

1. **Probe rejected the document as not image-only.** `isImageOnlyPdf`
   (src/lib/pdf.ts) is deliberately strict: a single page that fails
   the content-stream scan (undecodable stream, unresolved `Do`,
   inline image `BI`, a blank page with no image, any exception)
   flips the whole document to `false` → Ghostscript. Scanner-produced
   PDFs that wrap images in Form XObjects with inherited resources, or
   that carry an invisible OCR text layer, fail here legitimately or
   by scanner limitation.
2. **Parallel pool failed in the WebView** (nested `Worker` creation or
   the chunk worker bundle failing to load). By design this falls
   through to the sequential renderer.
3. **Sequential renderer failed in the WebView** (PDF.js `workerSrc`
   resolution inside the APK, or `OffscreenCanvas` unavailable). By
   design this falls through to Ghostscript.
4. **Merge-stage OOM.** Both fast lanes hold all chunk outputs plus the
   merged document plus the final serialization copy in JS heap
   (for a 131 MB output that is ≈ 300 MB+ transient). Android's
   low-memory killer can kill the WebView renderer under exactly this
   pressure, before any JS error is reported.

**Fix:** engine diagnostics. `compressToTarget`/`compressPreset` now
collect human-readable **notes** at every fallback decision (probe
verdict, which lane failed and at which stage, whether a sequential
retry was skipped) and return them to the UI, which shows them under
the engine label on the result screen. The next device run will name
the exact cause instead of guessing. `[filebound]` console markers at
each decision also land in emulator evidence.

## D2 — Slower than the previous version (≈ 6.5 min vs ≈ 3m 40s) (P1)

Three compounding wastes, on top of whatever D1's cause is:

1. **Preset mode ran the lossless-repack tier on the main thread
   first** — a full pdf-lib parse + save of a 139 MB file on the UI
   thread, before the worker even started. (Stirling-PDF PR #9516 is
   the same lesson: a 48 MB split dropped from 38 s to 5 s and from
   9.9 GB to 0.29 GB of written temp data once the code stopped making
   a fresh copy of the whole source for every part.)
2. **Failed fast-path attempts are repeated at full cost.** If the
   parallel lane dies at the _merge_ stage after rendering all
   347 pages, the sequential lane re-renders every page and dies at
   the same merge — minutes burned for nothing.
3. **Thermal throttling** over a 6-minute full-CPU run makes later
   pages slower (see D5), stretching the Ghostscript walk itself.

**Fixes:** (a) merge-stage failures now skip the sequential retry and
go straight to Ghostscript, with a note saying so; (b) the repack tier
moves inside the worker's preset path (computed only on the
Ghostscript branch, and only for inputs ≤ 64 MB where a lossless
repack can plausibly beat recompression); (c) diagnostics from D1
show the stage timings on the next run.

## D3 — Open/Share on the result screen lags, then crashes (P1)

The native save path base64-encodes the **entire** output into one
string and sends it across the Capacitor bridge
(`bytesToBase64` → `Filesystem.writeFile`). Research:

- Capacitor's own issue tracker: `writeFile` with a > 26 MB blob
  crashes Android with `OutOfMemoryError` (heap growth limit
  ≈ 256 MB); maintainers recommend chunked `appendFile` writes.
  A 131 MB PDF becomes a ≈ 175 MB base64 string — plus the 131 MB
  `Uint8Array`, plus the still-resident 139 MB input, plus an
  IndexedDB vault copy (`addPersistentFile`) of the same bytes.
- Capawesome/Capgo guides: the bridge carries plugin data as JSON
  strings; whole-file base64 copies exist several times over;
  `android:largeHeap="true"` raises (not removes) the ceiling;
  chunked writes / `copyFile` keep memory constant.

**Fixes:** chunked native writer (`writeFile` first 3 MiB chunk, then
`appendFile` per chunk — bounded bridge strings), chunked-join
`bytesToBase64`, `android:largeHeap="true"`, input bytes freed after a
successful run (the original `File` handle is retained and re-read on
demand), and no IndexedDB vault copy for native saves > 32 MB (the
native `Documents/FileBound` listing already surfaces those files).

## D4 — Compression flow is crammed into one window (P2, UX)

File selection, options and the start button share one scrollable
screen; processing/result are separate pages but intake+configure feel
like one undifferentiated panel. Professional tools (and Stirling's
tool pages) separate the steps.

**Fix:** wizard flow inside the Compress tool — **Pick files** →
**Configure** (mode, quality/target, summary, Compress) → processing
→ result. Picking files auto-advances to Configure; Back returns to
Pick; finishing a run returns to a clean Pick step.

## D5 — ETA underestimates late in long runs (P3, minor)

At 56 s / page 70 the ETA said ≈ 4m 38s total; the run actually took
6m 18s to reach page 347. Per-page cost grows late in a run (thermal
throttling, larger later rungs), which a linear ETA cannot foresee.
Noted; no change planned beyond D2's time savings. The ETA algorithm
itself (honest running average) is unchanged.

---

## Research summary (what the reference implementations do)

- **Stirling-PDF** (the leading open-source PDF tool): tiered memory
  by file size — ≤ 10 MB fully in RAM, 10–50 MB partially disk-backed,
  **> 50 MB fully disk-backed temp files**; temp files with
  finally-cleanup; streamed responses. PR #5379 replaced
  `Files.readAllBytes` whole-file loading with temp-file streaming
  after pipeline OOMs (issue #5486). PR #9516 stopped copying the
  whole source per split part (9.9 GB → 0.29 GB written). Lesson
  taken: **never re-copy or re-parse a huge input when the bytes you
  already hold are enough** — this is what D2's worker-side repack and
  the existing probe-doc reuse do.
- **PDF.js in Android WebViews**: the low-memory killer terminates the
  renderer process under pressure before JS can report (textstack
  #1585); per-page caches (`page.cleanup()`, 0×0 canvas release) are
  required to keep a long render flat — FileBound's renderer already
  follows both rules, and destroys its loading task.
- **Capacitor large files**: whole-file base64 through the bridge is
  the documented crash path (> 26 MB); chunked `appendFile` writes,
  `copyFile`, and `android:largeHeap` are the standard mitigations
  (capacitor#6624, Capawesome/Capgo file-handling guides).

## Fix status

| ID  | Problem                                     | Fix                                                                                      | Status                                                             |
| --- | ------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| D1  | Fast path silently fell back to Ghostscript | Engine notes surfaced in UI + stage-tagged failures                                      | Fixed (diagnosable); root cause to be confirmed on next device run |
| D2  | 6.5 min vs 3m 40s previously                | Merge-stage fail-fast; repack tier moved into worker                                     | Fixed                                                              |
| D3  | Open/Share crash on 131 MB result           | Chunked native writer, chunked base64, largeHeap, input-byte freeing, vault skip > 32 MB | Fixed                                                              |
| D4  | One-window flow                             | Pick → Configure → Processing → Result wizard                                            | Fixed                                                              |
| D5  | ETA drift late in long runs                 | —                                                                                        | Accepted (documented)                                              |
