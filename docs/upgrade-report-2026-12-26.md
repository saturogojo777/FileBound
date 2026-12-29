# FileBound — Upgrade Report for the Other 7 Tools

**Date:** 2026-12-26 · **Branch:** `arena/8b3dda08-filebound` · **Codebase:** HEAD `861a8f3`
**Scope:** Merge, Split, Images to PDF, Watermark, Protect & Unlock, Rotate & Reorder, OCR.
Compress is excluded (separate track). **Research only — no code was changed for this report.**

## How to read this report

- **Current flow / limits** are taken from the code at HEAD (file + function cited) and the existing test suites. Nothing here is guessed.
- **Competitor facts** come from web research done on 2026-12-26 (sources linked per tool). They were **not** re-verified by running those products.
- **NOT TESTED** = the claim has not been verified on a real phone/browser. Treat every such item as a hypothesis until the device check in its test plan is done.
- **Effort:** S = ≤ half a day · M = 1–3 days · L = more than 3 days (including tests).
- **Priority:** must = do next · should = high value, schedule after musts · later = nice to have.
- Every proposal keeps the UI **English-only** and keeps processing **fully on-device** (no uploads, no network calls added).
- **Release note:** v1.3.1 remains blocked pending human readability sign-off. Nothing in this report changes that.

## Cross-cutting constraints (apply to every tool)

1. **Phone RAM is the hard ceiling.** Every tool loads whole PDFs into memory with pdf-lib. A published client-side merge guide estimates a 3–5× memory multiplier over file size at peak. The app's existing guard (`src/lib/limits.ts` — warn at 100 MB total, block at 250 MB) is the last line of defence; proposals below never remove it.
2. **pdf-lib copies pages, not document structure.** `copyPages` moves page dictionaries and content streams. Document-level structures — outlines/bookmarks, page labels, AcroForm field dictionaries, named destinations, attachments, the tagged-PDF structure tree — live in the catalog and are **not** carried over. This is silent: outputs open fine and look correct, but are quietly poorer than inputs. It affects Merge, Split, Extract, Organize, and Unlock equally.
3. **Privacy is the product.** No proposal may send a file, a password, or OCR text anywhere. Competitors that process on servers are compared on features only — their upload model is itself a gap FileBound already wins on.
4. **StandardFonts are WinAnsi-only.** Any invisible text layer or stamp using `StandardFonts.Helvetica` drops characters outside Latin-1 (see OCR). Non-Latin scripts need an embedded font or a rasterised stamp.

## Summary — the "must" list

| #   | Tool          | Proposal                                                                         | Effort |
| --- | ------------- | -------------------------------------------------------------------------------- | ------ |
| M1  | Merge         | One bookmark per source file in the merged PDF                                   | M      |
| S1  | Split         | "Split after pages…" + "every N pages" modes                                     | S      |
| S4  | Split         | Warn about uncovered/duplicated pages in the range summary                       | S      |
| I1  | Images to PDF | Fix EXIF orientation on the direct-embed path                                    | M      |
| W1  | Watermark     | Behind-content layer option                                                      | M      |
| P1  | Protect       | Minimum password length + strength hint                                          | S      |
| O1  | OCR           | Urdu language pack + picker (staged: recognition first, searchable layer second) | L      |

---

## 1. Merge

### Current flow (code-verified)

`src/components/tools/MergeTool.tsx` → `mergePdfs()` in `src/lib/pdf.ts:778`.

1. User adds PDFs (multi-select). Each becomes a `PdfEntry` via `makePdfEntry` (probe: page count, encryption, password need).
2. First-page thumbnail rendered at 168 px wide (`renderPageThumbnail`) — failures are ignored, never blocking.
3. Reorder by drag handle or ↑/↓ buttons; **Sort by name A–Z** (`localeCompare`).
4. Locked files are unlocked in-memory one by one (`unlockPdf(bytes, password)` → plain bytes) — each keeps its own password.
5. `mergePdfs`: creates a fresh `PDFDocument`, `copyPages` from each source in order, `pruneUnusedPageResources` + `pruneUnreachableObjects`, `save()`.
6. Download as `<first-file-name>-merged.pdf`.

English UI strings today: "Tap to select PDFs", "Sort by name A–Z", "Merge PDFs", "Download merged PDF".

### Current limits / known weaknesses (code-verified)

- **Bookmarks, page labels, form-field dictionaries, named destinations, attachments are dropped** for every input — an inherent `copyPages` behaviour (see comparables). The output has **no outline at all**, not even per-file entries.
- **Metadata is lost.** `PDFDocument.create()` starts blank; nothing copies Title/Author from any source, and no Title is set on the output.
- **One file is accepted.** `canMerge` needs only ≥1 usable entry, and `mergePdfs` throws only on an empty array. A single-file "merge" silently produces a copy — useful as an accidental unlock, confusing as a merge.
- **No per-file page selection.** All pages of every file are always included; trimming must be a separate Split/Organize step.
- **Memory:** all sources stay resident as bytes plus parsed graphs; the 100 MB warn / 250 MB block (`limits.ts`) is the only guard. No streaming is possible with pdf-lib.
- **Sort is name-only** (no date, no reverse).

### Gaps vs well-known tools

Bookmarks preserved or generated on merge; printed contents page; sort by date; metadata carried; page-range selection per file; portfolio mode (files kept separate inside one PDF).

### Comparables (researched 2026-12-26)

- **Stirling-PDF** — optional table of contents in the merged file (bookmarks named after each original file; newer versions can also prepend a printed contents page), Sort By file name or date modified, option to strip digital signatures (merging breaks them anyway). Server/self-hosted deployment: files leave the device unless self-hosted. Source: https://docs.stirlingpdf.com/Tools/Guides/Page-Operations/
- **PDFNavigator (browser, pdf-lib)** — proves bookmark-preserving merge is possible client-side with the same library FileBound uses: reads each source outline, shifts targets onto the merged pages, writes a fresh outline; "one entry per file" or "flat" mode; optional clickable printed contents page; files without bookmarks still get one entry named after the file. No uploads. Source: https://www.pdfnavigator.com/merge-pdf-with-bookmarks
- **pdf-lib merge behaviour (multiple independent write-ups)** — `copyPages` drops outlines, page labels, AcroForm dictionaries, embedded files, structure tree; encrypted inputs must be refused explicitly rather than loaded with `ignoreEncryption` (which copies ciphertext and produces garbage); ~3–5× memory multiplier. Sources: https://dev.to/bitearcade/merging-pdfs-in-the-browser-what-pdf-lib-copies-and-what-it-quietly-drops-53d3 · https://dev.to/technolobia/merging-pdfs-with-pdf-lib-the-page-level-model-and-where-it-stops-1m5i

### Proposals (ranked by value ÷ effort)

| ID  | Proposal                                                                                                                                                                                                    | Pri    | Effort | Notes                                                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ | ---------------------------------------------------------------------------------------------------------------- |
| M1  | **Bookmark per file**: after copying, build an outline with one top-level entry per source file (title = file name without extension, target = its first page). Reuse the same outline writer later for S3. | should | M      | pdf-lib has no outline API; write `/Outlines` via low-level objects. PDFNavigator shows it is doable in-browser. |
| M2  | **Set output metadata**: Title from the first file's name (or "Merged document"), carry explicit metadata where sensible.                                                                                   | should | S      | `doc.setTitle(...)` etc. Cheap trust/clarity win.                                                                |
| M3  | **Sort by date + reverse** next to Sort by name.                                                                                                                                                            | later  | S      | `File.lastModified` is already available per entry.                                                              |
| M4  | **Printed contents page** (optional first page listing files + starting pages, clickable).                                                                                                                  | later  | L      | Needs text layout + link annotations; Stirling-class feature. Only after M1 proves outline code.                 |
| M5  | **Single-file guard**: if only one usable file, show "Only one file — merging makes a copy." and require confirmation (or 2+ files).                                                                        | should | S      | Removes a silent footgun in `canMerge`.                                                                          |

### Risks

- Outline writing is the trickiest pdf-lib low-level work in this report: malformed `/Outlines` chains make some viewers ignore the whole file. Unit tests must re-open outputs and walk the outline.
- Memory unchanged (M1 adds a small tree walk per source).

### Test plan

- **Unit:** merge two fixture PDFs (2 pp + 3 pp), assert outline has 2 top-level entries targeting pages 1 and 3; merge a bookmark-less file, assert it still gets one entry; assert metadata Title. (Extends `src/tests/pdf-core.test.ts`.)
- **Device:** open merged output in a phone viewer, check the bookmarks/sidebar panel lists both files and jumps correctly. **NOT TESTED** until done.

---

## 2. Split

### Current flow (code-verified)

`src/components/tools/SplitTool.tsx` → `splitPdf()` / `extractPages()` in `src/lib/pdf.ts:797/820`; parsing in `src/lib/ranges.ts`.

1. One file at a time. Inline validation mirrors the parser before any processing.
2. **Ranges mode:** `parseSplitGroups(rangesText, maxPages)` splits on commas; each group becomes one file via `splitPdf` (fresh doc + `copyPages` per group, pruned, saved). Default text "1-3, 4-6". Descending tokens ("5-3") expand in descending order; duplicates inside a group are de-duplicated (order preserved).
3. **Every-page mode:** one single-page group per page.
4. **Extract mode:** `parsePageRanges(..., { preserveOrder: true })` → one PDF with the picked pages in typed order.
5. Multi-file results download as a ZIP (`zipFiles`); parts named `part-01`, `part-02`, …

### Current limits / known weaknesses (code-verified)

- **No split-by-size, no split-by-bookmarks, no "every N pages", no odd/even** — the three modes above are all.
- **Ranges don't "fill the rest".** To split after pages 3 and 7 the user must type the full partition ("1-3, 4-7, 8-20") with correct end numbers.
- **Gaps and overlaps are silent.** Pages in no group are dropped without comment; a page in two groups is duplicated without comment. The validation summary only echoes the groups it was given.
- **Every-page mode holds everything in memory**: all parts (`parts` state) plus the ZIP are built resident. On a 500-page document this is the RAM risk case for this tool.
- **Bookmarks/metadata dropped** per output (same `copyPages` root cause as Merge).
- Extract mode **removes duplicate page picks** (`[...new Set(out)]`) — typing "5, 5" yields one page 5, with no notice.

### Gaps vs well-known tools

Split by file size; split by bookmarks/chapters; fixed page-count chunks; odd/even (duplex scans); split-after-pages shorthand; QR divider-sheet splitting (scanned batches).

### Comparables (researched 2026-12-26)

- **Stirling-PDF** — Split methods: Page Numbers ("3,7 gives 1-3, 4-7 and 8 to the end"), Chapters (at bookmarks, with bookmark level), Sections (grid), **File Size** ("parts under a maximum size, e.g. 10 MB"), Page Count, Document Count, Page Divider (QR sheets), Printable Chunks. Source: https://docs.stirlingpdf.com/Tools/Guides/Page-Operations/
- **Sejda** — five split tools: by pages, **by bookmarks**, **by size**, by changing text, and in-half (A3→2×A4 scans); free web tier is server-side with auto-deletion. Sources: https://www.sejda.com/ · https://sejda.org/
- **iLovePDF** — split by page count / extract ranges; third-party guides note it does **not** split by file size (estimate manually). Official app listings confirm split/extract/rotate feature set. Sources: https://play.google.com/store/apps/details?id=com.ilovepdf.www · https://apps.microsoft.com/detail/9nlvzbz2wz28

### Proposals

| ID  | Proposal                                                                                                          | Pri    | Effort | Notes                                                                                                                                                           |
| --- | ----------------------------------------------------------------------------------------------------------------- | ------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | **"Split after pages" + "Every N pages" modes.** "After 3, 7" → 1-3, 4-7, 8-end. "Every 10 pages" → fixed chunks. | must   | S      | Pure parser/UI work on top of `ranges.ts`; `splitPdf` unchanged.                                                                                                |
| S4  | **Coverage warning in the live summary**: "Pages not included: 8–9" / "Page 3 appears in 2 files".                | must   | S      | Set arithmetic over parsed groups; validation already runs live.                                                                                                |
| S2  | **Split by size** (target MB per part).                                                                           | should | M      | pdf-lib cannot predict compressed size exactly: grow groups and trial-save. Label results "approximately". Expensive on big files — gate behind the size guard. |
| S3  | **Split by bookmarks** (top-level outline entries → one file each).                                               | should | M      | Depends on the same outline reader as M1. Disabled with a clear message when the PDF has no bookmarks.                                                          |
| S5  | **Odd/even split** (duplex front/back scans → interleaved or two files).                                          | later  | S      | Parser trivial; mode button only.                                                                                                                               |

### Risks

- S2 trial-saves multiply CPU/memory on large inputs; cap attempts and show progress.
- Every-page mode memory (existing) — worth a streaming ZIP later; out of scope here, flagged in §8.

### Test plan

- **Unit:** extend `src/tests/ranges.test.ts` (13 tests today): "after" shorthand, every-N chunks, coverage-warning strings; `splitPdf` on fixtures for group integrity (page counts per part).
- **Device:** split a 20-page PDF by size ≈1 MB; confirm each part opens and page counts match the estimate. **NOT TESTED** until done.

---

## 3. Images to PDF

### Current flow (code-verified)

`src/components/tools/ImagesTool.tsx` → `imagesToPdf()` in `src/lib/convert.ts`.

1. User picks images. Each is decoded up front (`createImageBitmap`, fallback `<img>.decode()`) to learn real dimensions; undecodable formats get an immediate error ("HEIC photos need conversion first in most browsers").
2. Per image: rotate in 90° steps, move earlier/later (buttons), remove. Grid thumbnails.
3. Build: if the bytes sniff as PNG/JPEG **and** rotation is 0, the original bytes are embedded **byte-identical**. Otherwise the image is decoded and re-rendered through Canvas to PNG (WebP/GIF/HEIC-in-Safari path, rotated path).
4. `imagesToPdf`: **one image per page**, fit-inside + centred, page size A4 / Letter / Fit-to-image, orientation auto/portrait/landscape per page, uniform margin (default 24 pt; 0 for Fit).

### Current limits / known weaknesses (code-verified)

- **No EXIF orientation handling anywhere in `src/`** (grep-verified). The direct-embed path embeds raw JPEG bytes, so a phone photo stored sideways with an EXIF rotation flag stays sideways in the PDF. The Canvas path's behaviour depends on each browser's bitmap orientation handling — **NOT TESTED** per browser/device.
- **No EXIF stripping decision**: nothing documents whether camera metadata (including GPS) survives the direct-embed path. Privacy-relevant — **NOT TESTED**.
- **One image per page only.** No 2-up/4-up grid, no contact sheet — the common "4 photos on one A4" and receipt-pair cases need a second tool trip.
- **Huge photos stay huge.** A 50 MP JPEG embeds at full pixels even when it will print at A4/4 — FileBound's Compress tool can shrink the result afterwards, but the intermediate PDF can be tens of MB.
- **Canvas transcode memory**: a full-size decoded bitmap + PNG encode per non-direct image; big GIFs/HEICs are the risk case (size guard limits total input, not decoded size).
- Reorder is button-only (no drag) — slow for 30+ images on touch.

### Gaps vs well-known tools

EXIF upright correction; multiple-images-per-page grids; print-DPI downscaling (300 dpi at print size); margin presets; more page sizes (A5, Legal, photo sizes); metadata stripping.

### Comparables (researched 2026-12-26)

- **1234Apps Image to PDF (browser)** — 2×2 / 3×3 grids or one-per-page, A4 with auto-landscape for wide images, EXIF upright, images scaled to 300 dpi at print size with already-correct JPEGs copied byte-for-byte, one-at-a-time processing for memory. Source: https://1234apps.com/image-to-pdf-converter/
- **PDF-AI-Tools Image to PDF (browser)** — EXIF orientation parsed and applied before embedding, 1-up / 2-up / 4-up / 20-per-page contact sheet, per-image fit modes, HEIC via transcoding, no uploads. Source: https://pdfaitools.net/image-to-pdf
- **hidekazu-konishi image-to-PDF tool (browser)** — copy-byte-identical at 100% but **EXIF/GPS/XMP metadata stripped** from embedded JPEGs; quality slider, margin presets, optional page numbers, clipboard paste. Source: https://hidekazu-konishi.com/tools/image_to_pdf_converter_tool.html

### Proposals

| ID  | Proposal                                                                                                                                                                                                                                                                                                            | Pri    | Effort | Notes                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ | ----------------------------------------------------------------- |
| I1  | **EXIF orientation fix**: read the orientation tag (first ~128 KB of JPEG) and apply it — rotate pixels via the existing Canvas path only when needed, so untouched upright JPEGs stay byte-identical. Also **strip EXIF/GPS** segments when transcoding (already free), and decide+document direct-path stripping. | must   | M      | The classic sideways-photo bug; directly verifiable.              |
| I2  | **Images per page**: 1-up (today), 2-up, 4-up grid, contact sheet. Layout maths in `convert.ts`; images of mixed orientation each fit their cell.                                                                                                                                                                   | should | M      | Grid cell computation + one dropdown.                             |
| I3  | **Margin presets** (None / Small / Medium / Large) replacing raw points, + **A5/Legal** page sizes.                                                                                                                                                                                                                 | should | S      | UI string mapping only.                                           |
| I4  | **Print-size downscale option**: "Reduce large images to print quality (300 dpi)" — Canvas re-encode only when the image greatly exceeds print size.                                                                                                                                                                | later  | M      | Big file-size win for photo batches; reuses transcode path.       |
| I5  | **Drag reorder** on the thumbnail grid.                                                                                                                                                                                                                                                                             | later  | S      | Touch drag follows the Merge/Organize pattern already in the app. |

### Risks

- Canvas paths are the RAM hotspot: decode one image at a time and `close()` bitmaps (already done — keep it).
- EXIF parsing must never throw on malformed files: fall back to current behaviour.

### Test plan

- **Unit:** extend `src/tests/convert.test.ts` (8 tests today): EXIF fixtures (orientation 1/3/6/8) → effective dimensions swap correctly; grid layout math (2-up/4-up cell rects); margin presets map to points.
- **Device:** phone photos taken in portrait (stored rotated) → PDF pages upright in a phone viewer; check a photo's GPS is absent from the output (inspect with any EXIF viewer). **NOT TESTED** until done.

---

## 4. Watermark

### Current flow (code-verified)

`src/components/tools/WatermarkTool.tsx` → `watermarkPdf()` in `src/lib/watermark.ts`.

1. One PDF in. Encrypted files are blocked (lib loads without a password by design — user must Unlock first).
2. Text mode (default "CONFIDENTIAL") or image mode (PNG/JPEG sniffed; anything else rejected with a message).
3. Layouts: diagonal (default −30°), centre, tiled (capped at 200 tiles/page). Opacity default 0.35, font size 48 pt, colour picker.
4. Pages: all, or a custom range (`parsePageRanges`).
5. Text encoding: WinAnsi via StandardFonts Helvetica; text Helvetica cannot encode falls back to a Canvas-rendered PNG stamp (4× supersample, in the component), else ASCII-sanitised, else a clear error.
6. Image stamp: centred, auto-scaled to fit the page. Stamp operators are **appended** — always on top.
7. Live page-1 preview: 720 px thumbnail with a CSS overlay scaled from the page width.

### Current limits / known weaknesses (code-verified)

- **No behind-content layer.** The stamp is always drawn over everything. A light "DRAFT" behind the text — the textbook watermark — is impossible. (Every comparable below offers it.)
- **Image stamp is centre-only**: no position choice, no size control; auto-scale only.
- **Text positions limited** to the three layouts; no corner/side placement, no drag.
- **No page-number placeholders** (%p/%P) and no odd/even page presets (custom ranges exist, presets don't).
- **One font**: Helvetica (plus the PNG fallback). No Times/Courier/bold choice.
- **Behind-content watermark on a scanned page would be invisible anyway** (the scan is one opaque image) — any future layer option needs that honest warning, same as competitors carry.

### Gaps vs well-known tools

Above/behind layer choice; 9-position placement or drag; odd/even/custom pages with counters; multi-font text; PDF-page stamps; saved templates.

### Comparables (researched 2026-12-26)

- **Canbari Watermark PDF (browser)** — text/image/**PDF stamp**, explicit **Over content (stamp) vs Behind content (watermark)** layer choice with the scanned-page caveat called out, position/opacity/rotation, `%p`/`%P` placeholders, multi-line text. Source: https://canbari.com/pdf-watermark/
- **10.tools Add watermark (browser, pdf-lib)** — the same library stack as FileBound: 9 positions or tiled, **above or behind content**, odd/even/custom pages, Helvetica/Times/Courier bold/regular, runs in a worker with no upload. Source: https://10.tools/pdf/add-watermark-to-pdf/
- **Visual PDF (browser)** — layer cycles front → blended → behind; drag to move/resize/rotate; behind is auto-skipped on solid-background pages. Source: https://www.visualpdf.com/add-pdf-watermark

### Proposals

| ID  | Proposal                                                                                                                                                                                                                                | Pri    | Effort | Notes                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ | ----------------------------------------------------------------------- |
| W1  | **Layer choice: "Over content" / "Behind content"** (default stays Over). Behind = prepend operators to the page content stream before existing content. Disabled-with-explanation on image-only pages (isImageOnlyPdf already exists). | must   | M      | The single most-requested watermark shape; competitors all have it.     |
| W2  | **Position grid** (9 spots) for image and centre text stamps.                                                                                                                                                                           | should | S      | Buttons, not drag — small-screen friendly.                              |
| W3  | **Odd / Even page presets** + `%p` / `%P` placeholders in text.                                                                                                                                                                         | should | S      | `pageIndices` plumbing exists; placeholder substitution is string work. |
| W4  | **Font choice** (Helvetica / Times / Courier, bold where pdf-lib offers it).                                                                                                                                                            | later  | S      | StandardFonts switch only.                                              |
| W5  | **PDF-page stamp** (use one page of another PDF as the stamp asset).                                                                                                                                                                    | later  | M      | Needs stamp XObject embedding; Nice-to-have after W1.                   |

### Risks

- Prepending to content streams must preserve existing resources/transparency groups — unit tests must render-compare a stamped fixture against the original (text still selectable, nothing shifted).
- Tiled cap (200/page) already guards output size; keep.

### Test plan

- **Unit:** extend `src/tests/watermark.test.ts` (8 tests today): behind-layer output re-opens, page count/size unchanged, stamp present in content stream before original operators; image-only page → layer option disabled; %p/%P substitution.
- **Device:** stamp a text PDF both ways; confirm behind-stamp keeps body text fully legible and over-stamp reads clearly; confirm scanned page behaviour matches the UI warning. **NOT TESTED** until done.

---

## 5. Protect & Unlock

### Current flow (code-verified)

`src/components/tools/ProtectTool.tsx` → `protectPdf()` / `unlockPdf()` in `src/lib/security.ts`.

1. **Protect:** open password + repeat (validation: non-empty, match), optional separate owner password (defaults to the open password), show/hide toggle. Permissions exposed: printing (high / low / none), allow copying (bool), allow modifying (bool). `protectPdf` encrypts AES-256 (PDF 2.0, `/V5/R6/AESV3`), owner password defaults to user password, saves with `useObjectStreams: false`.
2. **Unlock:** enter the file's password (open or owner). `unlockPdf` loads with the password, copies all pages into a fresh document, saves unencrypted. A wrong password simply fails — no output.
3. The UI already carries the honest note: permission flags are advisory, not DRM; the open password is what locks the file.

### Current limits / known weaknesses (code-verified)

- **No minimum password length or strength guidance.** Any 1-character open password passes validation.
- **Only 3 of the permission switches exist.** The PDF permission model has more (modifying annotations, filling forms, assembling/extracting pages as separate operations). Users who need "allow form filling but nothing else" cannot express it.
- **No owner-only mode.** pikepdf/qpdf guidance recommends: strong owner password + empty user password = anyone can open, viewers honour restrictions, owner can prove/control. FileBound always requires an open password, so "restrict without locking" is impossible.
- **Unlock rebuilds the document via `copyPages`** — outlines/forms/attachments are dropped silently (same root cause as Merge). The unlocked file is _less_ than the original minus encryption.
- **Re-saving drops protection elsewhere**: e.g. an OCR'd or merged copy of a protected file is unprotected (the OCR tool already warns about this; Merge/others unlock in-memory by design). This is inherent to the pipeline; it should stay documented, not hidden.
- Permissions are per-file, never per-page (PDF spec) — worth stating in UI copy when users ask.

### Gaps vs well-known tools

Full permission matrix; owner-only (empty user password) files; password-strength feedback; metadata-encryption choice; AES-128 legacy option (deliberately not wanted here).

### Comparables (researched 2026-12-26)

- **pikepdf/qpdf documentation** — the full permission-bit table (print low/high, modify, extract, annotations, fill forms, assemble); either password decrypts the file; permissions are honoured only by cooperating viewers; owner-only/empty-user-password pattern is the documented best practice; R=6 AES-256 (CBC) is the strongest portable option (newer AES-GCM standards exist but qpdf/pikepdf cannot produce them). Sources: https://pikepdf.readthedocs.io/en/latest/topics/security.html · https://qpdf.readthedocs.io/en/stable/encryption.html
- **Sejda Protect** — AES 256/128 with restriction choices (modifying, printing, copying…), server-side processing with auto-deletion. Source: https://sejda.org/
- **OCRmyPDF security notes** — passwords/permission interplay when re-saving (any re-save without explicit encryption settings writes an unencrypted file) — the same caveat FileBound's unlock-in-memory flows rely on. Source: https://ocrmypdf.readthedocs.io/en/latest/pdfsecurity.html

### Proposals

| ID  | Proposal                                                                                                                                                                                                          | Pri    | Effort | Notes                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ | -------------------------------------------------------------------------------------------------- |
| P1  | **Minimum length 8 characters** for the open password + inline strength hint ("Use at least 8 characters; a phrase works well"). Block empty (already), warn under 8.                                             | must   | S      | Pure UI validation in `ProtectTool`. Highest value-per-line in this tool.                          |
| P2  | **Full permission set**: add "allow annotations", "allow form filling", "allow rearranging pages" toggles mapped to the remaining bits. Verify @cantoo/pdf-lib's `encrypt` options accept them (API check first). | should | M      | If the library can't express a bit, drop that toggle — never fake it.                              |
| P3  | **Owner-only mode**: checkbox "Anyone can open; restrict what they can do" → empty open password + owner password required.                                                                                       | should | S      | Documented best practice (pikepdf). UI copy must explain viewers differ.                           |
| P4  | **Post-protect self-check line**: after encrypting, reload the output with the open password in-memory and show "Verified: this file opens with your password."                                                   | later  | S      | Cheap trust builder; catches encoder regressions.                                                  |
| P5  | **Structure-preserving unlock** (keep outlines/forms): much harder with pdf-lib — likely needs keeping the source document and clearing encryption on save, which pdf-lib does not offer cleanly.                 | later  | L      | Document the limitation in Unlock UI copy now (S); solve properly only if a better engine appears. |

### Risks

- Permission flags are advisory — more toggles must not imply stronger security. Keep the existing honest note verbatim in spirit.
- R6/AES-256 needs a reasonably modern viewer (**NOT TESTED** on the oldest target devices; mainstream viewers support it).

### Test plan

- **Unit:** extend `src/tests/security.test.ts` (9 tests today): short password rejected by validation helper; permission bits round-trip (load protected output, read back flags); owner-only file opens with empty user password and with owner password.
- **Device:** protect → open in phone viewer (password prompt), try print/copy according to flags, unlock → confirm clean copy. **NOT TESTED** until done.

---

## 6. Rotate & Reorder (Organize)

### Current flow (code-verified)

`src/components/tools/OrganizeTool.tsx` → `organizePdf()` in `src/lib/pdf.ts:888`.

1. Load: `loadPdf` gives every page's size + base rotation → tiles (`sourceIndex`, rotation delta 0, not deleted). Thumbnails render lazily via IntersectionObserver (230×190 stage).
2. Rotate selected/all in 90° steps (delta composes with the page's existing rotation); drag tiles to reorder; select + delete; multi-select supported.
3. Apply: one pass — `organizePdf({ order, deleteIndices, rotations })` copies pages in the new order into a fresh doc, sets rotations, prunes, saves. Rotation is lossless metadata (`page.setRotation`).
4. "Extract selected" bypasses Apply and downloads the selection via `extractPages` immediately.

### Current limits / known weaknesses (code-verified)

- **90° steps only.** `setRotation` accepts multiples of 90; a page scanned at 85° or 95° can be made cardinal-upright but never straightened. (True deskew belongs to OCR's image pipeline, §7 — arbitrary-angle page rotation would need content-stream transforms.)
- **No page duplication in the UI**, although the library already allows it: `organizePdf` filters `order` without de-duplicating, so repeated indices pass through to `copyPages`. The UI keys tiles by `sourceIndex` and simply cannot express "page 3 twice".
- **No auto-rotate detection** — a 100-page scan with mixed orientations is manual work per stray page.
- **No blank-page removal**, no reverse-order one-tap, no odd/even or duplex-sort presets (fronts-then-backs scans are a classic need).
- **Whole document resident**: tiles for every page + the full parsed graph; lazy thumbnails limit _rendering_ cost, not memory. Very large page counts on low-RAM phones remain the risk case (size guard mitigates bytes, not page count).

### Gaps vs well-known tools

Duplicate pages; reverse order; duplex sort / odd-even split-merge; auto-rotate by text detection; remove blank pages; custom order strings ("1,3,2,4-6").

### Comparables (researched 2026-12-26)

- **Stirling-PDF Reorganize** — Custom Page Order, Reverse, **Duplex Sort** (fronts-then-backs scans), Odd-Even Split/Merge, **Duplicate all pages**; **Auto Rotate** detects orientation by text or OCR with a change report and low-confidence matching; **Remove Blank Pages** (with optional PDF of the removed pages to check). Source: https://docs.stirlingpdf.com/Tools/Guides/Page-Operations/
- **Sejda Organize/Rotate/Deskew** — reorganize, rotate, and a dedicated automatic deskew tool for crooked scans (server-side). Source: https://www.sejda.com/
- **iLovePDF (official app listings)** — Organize (reorder/add/remove pages), Rotate specific pages. Sources: https://play.google.com/store/apps/details?id=com.ilovepdf.www · https://apps.microsoft.com/detail/9nlvzbz2wz28

### Proposals

| ID  | Proposal                                                                                                                                                           | Pri    | Effort | Notes                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | **Duplicate page** action (selected tiles + "Duplicate all pages" preset). Library already tolerates repeated indices — this is mostly UI + tile identity changes. | should | M      | Unlocks a Stirling headline feature at low risk.                                                                                          |
| R2  | **Reverse order** one-tap + **Duplex sort** preset (odds then evens, interleaved).                                                                                 | should | S      | Pure order-array transforms in the component.                                                                                             |
| R3  | **Auto-rotate (text method)**: render small thumbnails, measure text direction with pdf.js text items, propose 90° corrections with a review list before applying. | later  | M      | Accuracy varies; must stay a _proposal_ the user confirms, never silent. OCR-based detection is out of scope for phones (slow).           |
| R4  | **Remove blank pages**: variance check on small renders, show candidates, user confirms.                                                                           | later  | M      | False positives ruin trust — conservative thresholds + confirm step mandatory.                                                            |
| R5  | **Arbitrary-angle rotate** (fine straighten): transform content matrix.                                                                                            | later  | L      | pdf-lib rotation is 90°-only; this is real geometry work with rendering risks. Deskew-in-OCR (O2) is the cheaper honest answer for scans. |

### Risks

- R3/R4 false positives: both must be advisory with visible before/after; never auto-apply.
- Extremely-many-pages documents: consider a page-count soft warning alongside the byte guard (later, S).

### Test plan

- **Unit:** extend `src/tests/pdf-core.test.ts`: duplicate index in `organizePdf` order yields the page twice; reversed/duplex transforms on fixture orders; rotation composes with base rotation (existing coverage pattern).
- **Device:** duplicate + reverse a 6-page PDF on a phone; confirm order/rotations in a viewer. **NOT TESTED** until done.

---

## 7. OCR

### Current flow (code-verified)

`src/components/tools/OcrTool.tsx` → `buildSearchablePdf()` in `src/lib/ocr.ts`; engine in `src/lib/ocr-engine.ts`; rendering in `src/ui/render.ts:62`.

1. Load one PDF. **Text-layer check first**: `pdfHasExtractableText` — if the PDF already has selectable text, OCR is blocked behind a warning + "OCR anyway (rasterise pages)" checkbox, because output pages become pictures of pages.
2. Per page: `renderPageForOcr` at **300 dpi** JPEG (longest edge capped at 5500 px), recognised by a Tesseract.js worker (`createWorker('eng', …)`, fully self-hosted assets under `/tesseract/`, `cacheMethod: 'write'`). **English only.**
3. Progress per page with Cancel (worker terminated on cancel/reset/unmount).
4. `buildSearchablePdf`: each output page = the rendered JPEG full-bleed + an invisible (render-mode 3) text layer positioned from word boxes (font size ∝ word height, clamped 6–72 pt). Words are run through `sanitiseForStandardFont`, which **drops every glyph Helvetica cannot encode**.
5. Output: searchable PDF (rasterised pages — original text/links/quality lost when forced) + plain-text `.txt` download.

### Current limits / known weaknesses (code-verified)

- **English only.** `createWorker('eng', …)` is hard-coded; only `eng.traineddata` is bundled. For this app's home audience, Urdu OCR is the single largest gap — and it is also the largest effort (see O1).
- **Urdu would be recognised-but-dropped even if the pack existed**: the invisible layer uses WinAnsi Helvetica, and `sanitiseForStandardFont` silently deletes Arabic-script glyphs. The `.txt` sidecar (raw Tesseract text) would still carry Urdu — the searchable PDF would not. Any Urdu work must solve the embedded-font layer, not just add a language pack.
- **No deskew / no auto-orientation.** Crooked phone photos of paper OCR at whatever angle they arrive. Tesseract's word boxes on a skewed page also skew the invisible layer.
- **Fixed 300 dpi.** `renderPageForOcr` already accepts a `dpi` option, but the tool never exposes it — clean scans pay full 300 dpi time/memory.
- **Force-OCR trades fidelity for searchability** (pages become images). There is no "add text layer, keep original pages" mode.
- **No confidence feedback** — users can't tell a good page from garbage without opening the result.
- Long jobs hold every page's JPEG + word boxes in `prepared[]` until the PDF is built — memory grows with page count (size guard bounds file bytes, not rendered pixels).

### Gaps vs well-known tools

Multi-language packs (incl. Urdu/Arabic-script); deskew; auto page orientation; clean/remove-background preprocessing; keep-original-pages overlay; PDF/A output; confidence reporting.

### Comparables (researched 2026-12-26)

- **OCRmyPDF (open-source, desktop)** — the reference implementation of exactly this pipeline: multi-language (`-l eng+fra`, 100+ Tesseract packs incl. `urd` class Arabic-script models via plugins), `--deskew` (Leptonica Postl algorithm), `--rotate-pages` (orientation detection), `--clean`/`--remove-background`, PDF/A output, skips existing text layers, plugins for Apple Vision/PaddleOCR/RapidOCR. Desktop/Python only — not a phone/browser option, but the feature checklist to steal from. Sources: https://github.com/ocrmypdf/OCRmyPDF · https://ocrmypdf.readthedocs.io/en/latest/cookbook.html
- **Sejda OCR + Deskew (server)** — "Convert PDF scans to searchable text and PDFs" plus a standalone automatic deskew tool; files upload to their servers (auto-deleted). Source: https://www.sejda.com/
- **Tesseract language data (tessdata_best)** — `urd.traineddata` exists upstream (float LSTM models); bundling it is a packaging decision, and its Nastaliq quality on real scans is **NOT TESTED** for FileBound's cases. Source: https://github.com/tesseract-ocr/tessdata_best (referenced via OCRmyPDF docs above)

### Proposals

| ID  | Proposal                                                                                                                                                                                                                            | Pri            | Effort | Notes                                                                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1a | **Urdu recognition stage**: bundle `urd.traineddata.gz` beside `eng`; language picker (English / Urdu / English + Urdu) in the OCR tool; worker created with the chosen languages. `.txt` output already carries Unicode correctly. | must (stage 1) | S–M    | Proves recognition quality first (honest CER check on consented samples) before investing in the font layer. Download-on-first-use is already the pattern (≈2 MB eng today; urd size **NOT TESTED**). |
| O1b | **Urdu searchable layer**: embed a Unicode font (subsetted) for the invisible layer when Urdu is active; route Arabic-script words to it, Latin to Helvetica. Font licensing/size must be verified first.                           | must (stage 2) | M      | Without this, O1a's PDF layer silently drops Urdu words (current sanitiser behaviour).                                                                                                                |
| O2  | **Deskew**: estimate skew angle on a downscaled render (projection-profile search over small angles), rotate the render before recognition; word boxes then map back through the same rotation.                                     | should         | M      | Browser-feasible simplification of OCRmyPDF's approach; angle clamp ±10° with "no change" fallback.                                                                                                   |
| O3  | **Auto-orient**: try Tesseract OSD (`osd.traineddata`) or 4-way confidence trial on page 1 to detect sideways pages; suggest rotation before running.                                                                               | should         | M      | Pairs with O2; keep advisory (user confirms).                                                                                                                                                         |
| O4  | **DPI choice** (200 / 300) in the OCR options.                                                                                                                                                                                      | later          | S      | `renderPageForOcr` already accepts `dpi` — UI only. 200 dpi ≈ 55% fewer pixels on clean scans.                                                                                                        |
| O5  | **"Keep original pages" mode**: append the invisible layer onto copied original pages instead of rasterising (for files that already have a text layer or vector content).                                                          | later          | M      | Removes the destructive force-OCR trade-off; needs word-box → original-page coordinate mapping (page size known, no render needed for geometry — but recognition still needs a render).               |
| O6  | **Confidence summary**: mean word confidence per page shown after the run ("Page 3: low confidence — try again").                                                                                                                   | later          | S–M    | Tesseract `blocks` carry confidence-adjacent data; may need TSV output. Probe first.                                                                                                                  |

### Risks

- **Memory/time on low-end phones** is the binding constraint: 300 dpi A4 ≈ 2480×3508 px per page JPEG plus worker RAM. The 5500 px edge cap exists; per-page disposal (don't retain all JPEGs) is the follow-up if long documents stall. **NOT TESTED** on low-RAM hardware.
- **Font embedding (O1b)** can bloat output PDFs if subsetting is wrong; budget a size check in tests.
- Urdu Nastaliq recognition quality is **NOT MEASURED** anywhere in this project yet — O1a's gate is a human-read sample check before O1b investment. (Earlier measurement work in this repo deliberately stopped before any Urdu OCR measurement; nothing here assumes numbers.)

### Test plan

- **Unit:** extend `src/tests/ocr.test.ts` (7 tests today): word-box→point scaling unchanged for Latin; Arabic-script words routed to the embedded font (no silent drops — assert encoded glyphs present); deskew angle estimator on synthetic rotated fixtures (±2°, ±7° → within 0.5°); DPI option passthrough.
- **Device:** (1) English scan → searchable PDF, tap-select text in a phone viewer. (2) Urdu sample page (consented, synthetic) → `.txt` readable Urdu + searchable layer highlights correct words. (3) 5°-crooked photo → deskewed output text upright. **NOT TESTED** until done — especially (2).

---

## 8. Cross-cutting follow-ups (not tied to one tool)

| ID  | Proposal                                                                                                                                                       | Pri    | Effort | Notes                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ | ------------------------------------------------------------ |
| X1  | **Document the `copyPages` structure loss in-app**: one honest line in Merge/Split/Organize/Unlock results ("Bookmarks and form fields are not carried over"). | should | S      | Mirrors the existing honest-note pattern in Protect and OCR. |
| X2  | **Streaming ZIP for Split every-page mode** (write parts to the archive as generated instead of holding all + ZIP resident).                                   | later  | M      | RAM risk case identified in §2.                              |
| X3  | **Per-page disposal in OCR** (release each page JPEG after its words are captured; rebuild from words + re-render only if needed).                             | later  | M      | Only if device checks show long-document stalls.             |
| X4  | **Page-count soft warning** beside the byte guard (e.g. >300 pages: "may be slow on this device").                                                             | later  | S      | Bytes ≠ pages for RAM/time.                                  |

---

## 9. Suggested order of implementation

1. **Quick wins (all S):** P1 password minimum · S1 split modes · S4 coverage warning · M5 single-file guard · X1 honest structure-loss notes.
2. **Next tier:** I1 EXIF fix (must, M) · W1 behind-content watermark (must, M) · M1 merge bookmarks (should, M) · P3 owner-only mode (should, S).
3. **OCR programme:** O1a Urdu recognition proof → O1b embedded-font layer → O2 deskew → O3 auto-orient. This is the largest single investment and the one most aligned with the app's home audience.
4. **Later tier:** S2 split-by-size · S3 split-by-bookmarks (after M1's outline reader) · I2 image grids · R1 page duplication · R3/R4 advisory automation.

Every item above ships only with its unit tests **and** a human device check recorded against it — automated success is never presented as readability proof (the v1.3.1 rule, applied everywhere).

---

_Report prepared 2026-12-26 at HEAD `861a8f3`. Code changed by this report: none. Competitor claims: from linked sources, not independently re-tested. Items marked NOT TESTED require a human on a real device before any release claim._
