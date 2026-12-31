# FileBound v1.3.4 — Device Sign-Off Checklist (Oppo)

> **Purpose.** Everything in v1.3.4 (PRs 1–5, the Astro 7 upgrade, the compress
> fast path, chunked builds, the parallel chunk pool, device-feedback
> diagnostics and the wizard flow) is proven by unit tests, CI and the
> Android emulator — but **not** by a human on a real phone. This checklist is
> the remaining gate before the release is called good. Tick each item on the
> actual device, in **both Light and Dark** mode where noted, and note anything
> wrong with a screenshot.
>
> **Install:** the v1.3.4 APK from the GitHub release (`app-v1.3.4`).
> **Emulator evidence already exists** for Compress/Merge/Split core flows —
> this list is only what an emulator cannot prove (real rendering, real
> readability, real timings, real storage behaviour).

---

## A. Launch & chrome (PR 1)

- [ ] Cold start: the native splash shows the FileBound lockup — no white
      flash, no "Opening FileBound…" text, no double-flash into the app.
- [ ] Status-bar icons are readable from the very first frame (light theme →
      dark icons; dark theme → light icons). No inverted frame-0.
- [ ] Safe-area: header area under the notch/punch-hole is opaque — content
      never scrolls underneath it or collides with the camera cutout.
- [ ] TabBar is hidden inside every tool screen, back after closing the tool.
- [ ] Scroll position: scroll Home/Files, switch tabs and back — position kept.

## B. Readability — THE release gate (PR 1 + all)

- [ ] Smallest text (hints, file meta, timestamps) readable at arm's length in
      Light mode — especially secondary/muted text on cards.
- [ ] Same in Dark mode — muted text must not sink into the background.
- [ ] Long file names (spaces, dashes, Urdu/emoji names) truncate on their own
      line everywhere: tool entry rows, Files rows, result cards. Nothing
      overflows or pushes buttons off-screen.
- [ ] Buttons/labels at 390pt-wide layout: Compress quality cards, OCR/Merge
      other tools — no overlapping or clipped controls.

## C. Files vault & persistence (PR 2)

- [ ] Compress any PDF → **Open** (saves on device) → kill the app completely
      → reopen → the file is still in the **Files** tab (vault persistence).
- [ ] Files → download again → works; remove → gone after restart too.
- [ ] Files → Share works from the vault copy.
- [ ] Search in Files: type fast — list filters smoothly, scroll doesn't jump.
- [ ] Open a deliberately corrupt/renamed file from a tool → friendly error
      card (tool error boundary), **not** a blank screen or crash. App stays
      usable afterwards.
- [ ] Disk files saved by older versions still show in Files (Documents/FileBound).

## D. Progress & result pages (PR 2)

- [ ] Compress a photo PDF: dedicated progress page shows stage stepper,
      percent, page X of Y, elapsed time; ETA appears after a few seconds.
- [ ] **Cancel** mid-run actually stops the work and returns to the tool.
- [ ] Result page: before → after sizes and % saved are correct; "Done" returns.
- [ ] Repeat the progress-page check in **Split** and **Merge** (shared pages).

## E. Split (PR 3)

- [ ] Open a 10+ page PDF → **Tap pages to split**: tap pages 3 and 7 → 3 files
      with 3 / 4 / rest pages.
- [ ] **Split after page…** and **Every N pages** modes produce the expected
      file counts.
- [ ] Ranges clamp: type `1-999` on a 12-page doc → works, note says trimmed.
- [ ] Coverage warning: ranges `1-3, 5-9` on 12 pages → warning names the
      missing pages before you run.
- [ ] Part sizes sanity: no part is dramatically larger than its share of the
      source (the old ~2× bloat must be gone). Open a part — pages render fine.
- [ ] Password-protected PDF: unlock on entry, then split completes.

## F. Compress (PR 4)

- [ ] Add a ~10 MB file in Target mode: default target shows ≈ half its size.
      Edit the target manually → add another file → your value stays.
- [ ] 9+ page PDF in Target mode: progress shows **"Estimating from sample
      pages… · 5 of N pages"** first, then the chosen rung runs.
- [ ] A file that cannot shrink (already tiny/optimized): result says the
      original is unchanged and offers **no Open/Share/Download** — and no
      `name (2).pdf` duplicate appears in Documents or Files.
- [ ] Benchmark (optional but valuable): the 138.9 MB / 347-page file —
      note total time in target mode vs the old ~7.7 min projection.
- [ ] ZIP download with a mixed batch excludes unchanged files.

- [ ] **Fast path check:** the 347-page scan's result screen says
      "Scanned images re-encoded" and finishes far faster than the old
      ~7.7 min (target: under a minute). If it says "Images
      recompressed" instead, the Ghostscript fallback ran — note that
      down and report it.
- [ ] **Parallel pool check (same 347-page file):** progress advances
      in larger bursts than a one-page-at-a-time run (two 50-page chunks
      render concurrently). Any pool failure must only slow the job
      down (sequential/Ghostscript fallback) — never crash or lose
      the file. Note the total time vs the sequential fast path.

## G. Wake lock (PR 4/5)

- [ ] Start a long Compress (or Split/Merge/OCR): screen stays awake for the
      whole run; no screen-off mid-job.
- [ ] Switch to another app and back during a run: job still progressing.

## H. OCR + Urdu O1a (PR 5)

- [ ] English OCR on a scanned page: stage line changes "Starting the OCR
      engine…" → "Loading the English language data…" → "Recognising page
      X of Y · N%".
- [ ] Run OCR **twice**: second run starts recognising almost immediately
      (worker reuse — no long engine startup).
- [ ] Second run's result `.txt` downloads and opens correctly.
- [ ] Urdu: enable **English + Urdu**, pick a real `urd.traineddata`, OCR an
      Urdu page → `.txt` contains recognisable Urdu text (copy a line into
      any editor to check shaping/selection).
- [ ] Picker rejects a random `.txt`: friendly error, run stays disabled.

## I. Quick smoke — remaining tools at 390pt wide

- [ ] **Merge**: reorder with compact ↑/↓ buttons; result page sane.
- [ ] **Watermark**: Diagonal/Centre/Tiled toggle; preview keeps page aspect,
      text never spills outside the page box.
- [ ] **Images to PDF**: photo in, PDF out; native hint text makes sense.
- [ ] **Organize**: thumbnails render, reorder/rotate/extract work; screen
      stays awake during Apply.
- [ ] **Protect**: lock + unlock round-trip opens in another reader.

## J. Offline guarantee

- [ ] Airplane mode ON → **first-ever Split** still works (qpdf loads locally).
- [ ] Airplane mode ON → Compress, Merge, OCR (English) all still work.
- [ ] No tool shows a network/download spinner for engines or models.

---

## Sign-off

| Field        | Value |
| ------------ | ----- |
| Device       |       |
| Android ver. |       |
| App version  | 1.3.4 |
| Date         |       |
| Checked by   |       |

**Verdict:** ☐ Pass · ☐ Pass with notes (below) · ☐ Fail (list blockers)

Notes / failures (with screenshots):

-
