import { PDFDocument } from '@cantoo/pdf-lib';
import { FileBoundError } from './errors';
import { loadPdf, probePdfWithDoc } from './pdf';

export const GS_QUALITIES = ['screen', 'ebook', 'printer', 'prepress'] as const;
export type GsQuality = (typeof GS_QUALITIES)[number];

export const GS_QUALITY_INFO: Record<
  GsQuality,
  { label: string; dpi: number; description: string }
> = {
  screen: {
    label: 'Screen',
    dpi: 72,
    description: '72 dpi · smallest file, best for email/screens',
  },
  ebook: { label: 'eBook', dpi: 150, description: '150 dpi · balanced size and readability' },
  printer: { label: 'Print', dpi: 300, description: '300 dpi · high quality, larger file' },
  prepress: {
    label: 'Prepress',
    dpi: 300,
    description: '300+ dpi · maximum quality, largest file',
  },
};

/**
 * A compression rung: either a named Ghostscript preset, or an explicit
 * downsample resolution + JPEG quality (used by target-size mode to go
 * below what the presets offer).
 */
export type GsVariant =
  { kind: 'preset'; quality: GsQuality } | { kind: 'custom'; dpi: number; jpegQuality: number };

export function variantLabel(variant: GsVariant): string {
  if (variant.kind === 'preset') {
    const info = GS_QUALITY_INFO[variant.quality];
    return `${info.label} · ${info.dpi} dpi`;
  }
  return `${variant.dpi} dpi · JPEG ${variant.jpegQuality}`;
}

/**
 * Scanned-document fast-path parameters per named preset: explicit
 * (dpi, JPEG quality) pairs approximating the Ghostscript presets, for
 * use when pages are re-encoded as JPEGs instead of going through the
 * Ghostscript interpreter (see ImageOnlyRenderer below).
 */
export const PRESET_FAST_VARIANTS: Record<GsQuality, { dpi: number; jpegQuality: number }> = {
  screen: { dpi: 72, jpegQuality: 50 },
  ebook: { dpi: 150, jpegQuality: 78 },
  printer: { dpi: 300, jpegQuality: 88 },
  prepress: { dpi: 300, jpegQuality: 95 },
};

/** Effective (dpi, JPEG quality) of any rung for the fast path. */
function fastVariantParams(variant: GsVariant): { dpi: number; jpegQuality: number } {
  return variant.kind === 'preset'
    ? PRESET_FAST_VARIANTS[variant.quality]
    : { dpi: variant.dpi, jpegQuality: variant.jpegQuality };
}

/**
 * Target-size ladder, best quality first: the first rung whose output is
 * at/under the target wins, so quality is as high as the target allows.
 * Rungs below /screen are explicit downsample + JPEG-quality settings.
 */
export const TARGET_LADDER: GsVariant[] = [
  { kind: 'preset', quality: 'ebook' },
  { kind: 'preset', quality: 'screen' },
  { kind: 'custom', dpi: 60, jpegQuality: 40 },
  { kind: 'custom', dpi: 45, jpegQuality: 28 },
  { kind: 'custom', dpi: 32, jpegQuality: 18 },
  { kind: 'custom', dpi: 24, jpegQuality: 12 },
];

/**
 * Ladder for scanned, image-only documents (probe.isImageOnly): a
 * high-resolution first rung (200 dpi at JPEG 70 — near the eBook
 * preset's JPEG quality) so a generous target still meets a scan at
 * readable resolution, then the standard ladder unchanged.
 */
export const IMAGE_ONLY_TARGET_LADDER: GsVariant[] = [
  { kind: 'custom', dpi: 200, jpegQuality: 70 },
  ...TARGET_LADDER,
];

/** The ladder a document actually walks, chosen by its content type. */
export function ladderFor(isImageOnly: boolean): GsVariant[] {
  return isImageOnly ? IMAGE_ONLY_TARGET_LADDER : TARGET_LADDER;
}

/** Effective resolution of a rung in dpi (preset dpi for named presets). */
export function effectiveDpi(variant: GsVariant): number {
  return variant.kind === 'preset' ? GS_QUALITY_INFO[variant.quality].dpi : variant.dpi;
}

/**
 * Sample-based rung selection (target mode, large documents only).
 * Walking the whole ladder on a 300-page file means up to seven full
 * Ghostscript passes; instead, ≤5 evenly-spaced pages are compressed
 * at every rung (cheap), the sizes are scaled to the full document,
 * and the real run starts at the first rung predicted to fit. If the
 * prediction undershoots, the walk simply continues down the ladder.
 */
export const SAMPLE_MAX_PAGES = 5;
/** Sampling only pays off above this many pages; smaller docs walk directly. */
export const SAMPLE_MIN_TOTAL_PAGES = 8;

/** Evenly-spaced sample indices (includes first and last page), ascending. */
export function pickSamplePages(pageCount: number, maxSample = SAMPLE_MAX_PAGES): number[] {
  if (pageCount <= 0) return [];
  if (pageCount <= maxSample) return Array.from({ length: pageCount }, (_, i) => i);
  const picks = new Set<number>();
  for (let i = 0; i < maxSample; i++) {
    picks.add(Math.round((i * (pageCount - 1)) / (maxSample - 1)));
  }
  return [...picks].sort((a, b) => a - b);
}

/**
 * Scale a sample output size up to the full document. Linear in pages
 * (embedded images dominate); the sample's fixed overhead is scaled
 * too, which errs slightly conservative — a safe direction here.
 */
export function estimateFullSize(
  sampleBytes: number,
  samplePages: number,
  totalPages: number,
): number {
  if (samplePages <= 0 || totalPages <= 0 || sampleBytes <= 0) return Number.POSITIVE_INFINITY;
  return Math.ceil((sampleBytes / samplePages) * totalPages);
}

/**
 * First rung whose estimate fits the target; if none fits, the last
 * (smallest) rung — starting there avoids burning full passes on
 * rungs already known to overshoot.
 */
export function chooseRungIndex(estimates: number[], targetBytes: number): number {
  const fit = estimates.findIndex((e) => e <= targetBytes);
  return fit === -1 ? estimates.length - 1 : fit;
}

/**
 * Default target for target-size mode: half the input size. For a
 * batch (the target applies per file) this is half the average file.
 */
export function defaultTargetBytes(totalBytes: number, fileCount: number): number {
  const count = Math.max(1, fileCount);
  return Math.max(1, Math.floor(totalBytes / (2 * count)));
}

/** Shown on the processing and success screens for scanned documents
 * once the ladder reaches the Screen rung or below. */
export const SCANNED_WARNING_TEXT =
  'This is a scanned document. Text may become hard to read at this size.';

/** How the Screen rung is labelled for scanned documents: usable, but
 * borderline — never presented as plainly "readable". */
export const SCREEN_SCANNED_NOTE = 'borderline, usable';

/**
 * The scanned-document warning applies only to image-only files and
 * only at the Screen rung or lower (dpi at or below Screen's 72): the
 * 200 dpi and eBook rungs of a scan do not warn, and text PDFs never do.
 */
export function needsScannedWarning(isImageOnly: boolean, dpi: number): boolean {
  return isImageOnly && dpi <= GS_QUALITY_INFO.screen.dpi;
}

/** True for the Screen rung of a scanned document (see SCREEN_SCANNED_NOTE). */
export function isBorderlineScreenRung(isImageOnly: boolean, dpi: number): boolean {
  return isImageOnly && dpi === GS_QUALITY_INFO.screen.dpi;
}

/** Minimal Emscripten Ghostscript module surface we depend on. */
export interface GsModuleLike {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    unlink?(path: string): void;
  };
  callMain(args: string[]): void;
  /** Optional: invoked with each `Page N` line Ghostscript prints. */
  onProgressPage?: (page: number) => void;
}

export type GsInitFactory = () => Promise<GsModuleLike>;

/** Pure argument builder (unit-tested without loading the 16 MB engine). */
export function buildGhostscriptArgs(
  quality: GsQuality | GsVariant,
  inputPath = '/input.pdf',
  outputPath = '/output.pdf',
): string[] {
  const variant: GsVariant = typeof quality === 'string' ? { kind: 'preset', quality } : quality;
  if (variant.kind === 'preset') {
    return [
      '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.5',
      '-dNOPAUSE',
      '-dBATCH',
      '-dQUIET',
      `-dPDFSETTINGS=/${variant.quality}`,
      `-sOutputFile=${outputPath}`,
      inputPath,
    ];
  }
  // Explicit rung: start from the /screen profile, then force lower
  // downsample resolutions and JPEG quality. Later -d options override
  // the preset's resolution settings in Ghostscript.
  const { dpi, jpegQuality } = variant;
  return [
    '-sDEVICE=pdfwrite',
    '-dCompatibilityLevel=1.5',
    '-dNOPAUSE',
    '-dBATCH',
    '-dQUIET',
    '-dPDFSETTINGS=/screen',
    '-dDownsampleColorImages=true',
    '-dDownsampleGrayImages=true',
    '-dDownsampleMonoImages=true',
    `-dColorImageResolution=${dpi}`,
    `-dGrayImageResolution=${dpi}`,
    `-dMonoImageResolution=${dpi * 4}`,
    `-dJPEGQ=${jpegQuality}`,
    `-sOutputFile=${outputPath}`,
    inputPath,
  ];
}

const PASSWORD_FIRST_MESSAGE =
  'This PDF is password-protected. Unlock it with its password first, then compress the unlocked copy.';

/** Run one Ghostscript pass with an already-initialised engine module. */
async function runGhostscriptWithModule(
  gs: GsModuleLike,
  bytes: Uint8Array,
  variant: GsVariant,
  expectedPages: number | null,
  opts: { onPage?: (page: number) => void } = {},
): Promise<Uint8Array> {
  gs.FS.writeFile('/input.pdf', new Uint8Array(bytes));
  const args = buildGhostscriptArgs(variant);
  if (opts.onPage) {
    // -dQUIET suppresses the "Page N" lines; with a hook, let them print
    // and translate each into a progress event. Pure-stdout path only.
    const prev = gs.onProgressPage;
    gs.onProgressPage = opts.onPage;
    try {
      gs.callMain(args.filter((a) => a !== '-dQUIET'));
    } finally {
      gs.onProgressPage = prev;
    }
  } else {
    gs.callMain(args);
  }
  const out = gs.FS.readFile('/output.pdf');
  if (!out || out.byteLength === 0) {
    throw new Error('Ghostscript produced no output.');
  }
  // Validate before handing back: never return corrupt bytes as a result.
  const check = await PDFDocument.load(out.slice(0), { updateMetadata: false });
  if (expectedPages !== null && check.getPageCount() !== expectedPages) {
    throw new Error('Ghostscript changed the page count.');
  }
  return new Uint8Array(out);
}

/**
 * Compress via Ghostscript-WASM. The engine factory is injected because
 * initialisation differs by environment: the browser Worker passes a
 * `locateFile` URL for the streamed .wasm (pdftools pattern); Node tests
 * pass an `instantiateWasm` byte loader (the Emscripten glue otherwise
 * tries fetch() on a filesystem path). Engine code is AGPL-3.0 — see
 * THIRD_PARTY_NOTICES.md; FileBound is AGPL-3.0 accordingly.
 *
 * Encrypted inputs are rejected up front with a pointer to Unlock:
 * password-protected PDFs must be unlocked (with their password) before
 * compression, in every implementation from Stirling to pdftools.
 */
export interface PresetResult {
  bytes: Uint8Array;
  engine: SmallerResult['engine'];
  /**
   * Human-readable engine notes (why a faster lane was skipped or
   * failed). Surfaced in the UI under the engine label so a device
   * run explains itself instead of failing silently to Ghostscript.
   */
  notes?: string[];
}

/** Stage tag attached to parallel-pool errors (drives fail-fast). */
type StageError = Error & { stage?: 'sampling' | 'render' | 'merge' };

function stageOf(err: unknown): StageError['stage'] {
  return err instanceof Error ? (err as StageError).stage : undefined;
}

function tagStage(err: unknown, stage: NonNullable<StageError['stage']>): unknown {
  if (err instanceof Error) (err as StageError).stage = stage;
  return err;
}

function shortMessage(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.length > 140 ? `${text.slice(0, 137)}…` : text;
}

/** Above this size the worker-side lossless repack tier is skipped:
 *  a 100 MB+ parse+save costs minutes of memory churn to save ~nothing
 *  on scans (Ghostscript/fast-path output dominates it anyway). */
const REPACK_TIER_MAX_BYTES = 64 * 1024 * 1024;

/**
 * Single-pass preset compression. Image-only documents take the fast
 * path when a renderer factory is supplied (same contract as
 * compressToTarget); everything else — and every fast-path failure —
 * uses Ghostscript exactly as before.
 */
export async function compressPreset(
  bytes: Uint8Array,
  quality: GsQuality | GsVariant,
  initGs: GsInitFactory,
  opts: {
    onPage?: (page: number) => void;
    totalPages?: number;
    imageOnlyRenderer?: ImageOnlyRendererFactory;
    parallelImageOnly?: {
      createChunkProcessor: ChunkProcessorFactory;
      concurrency?: number;
    };
    /**
     * Include the lossless-repack tier in the Ghostscript branch
     * (worker preset path). compressWithGhostscript opts out to keep
     * its exact "this engine's raw output" semantics.
     */
    includeRepackTier?: boolean;
  } = {},
): Promise<PresetResult> {
  const { info: probe, doc: probedDoc } = await probePdfWithDoc(bytes);
  if (probe.needsPassword) {
    throw new FileBoundError('PASSWORD_REQUIRED', PASSWORD_FIRST_MESSAGE);
  }
  const notes: string[] = [];
  console.log(
    `[filebound] preset probe: imageOnly=${probe.isImageOnly} pages=${probe.pageCount ?? '?'} bytes=${bytes.byteLength}`,
  );
  const variant: GsVariant = typeof quality === 'string' ? { kind: 'preset', quality } : quality;
  let skipSequential = false;
  if (
    probe.isImageOnly &&
    opts.parallelImageOnly &&
    probedDoc &&
    probe.pageCount !== null &&
    probe.pageCount > IMAGE_PARALLEL_MIN_PAGES
  ) {
    try {
      const out = await compressImageOnlyParallelPreset(
        probedDoc,
        variant,
        opts.parallelImageOnly,
        opts,
      );
      // Never-larger rule (Stirling): a re-encode can exceed the input
      // for already-tight scans — the original wins then.
      const picked = pickSmaller(bytes, [{ bytes: out, engine: 'image' }]);
      return {
        bytes: picked.bytes,
        engine: picked.engine,
        notes: notes.length ? notes : undefined,
      };
    } catch (err) {
      notes.push(`Parallel chunk workers failed (${shortMessage(err)}).`);
      if (stageOf(err) === 'merge') {
        // Re-rendering every page sequentially would hit the same merge.
        skipSequential = true;
        notes.push(
          'Sequential retry skipped: the failure happened while merging chunks, so re-rendering would waste minutes on the same error.',
        );
      }
      console.log(
        `[filebound] parallel preset failed stage=${stageOf(err) ?? 'pool'}: ${shortMessage(err)}`,
      );
    }
  }
  if (probe.isImageOnly && opts.imageOnlyRenderer && !skipSequential) {
    let rendererError: unknown = null;
    const renderer = await opts.imageOnlyRenderer(bytes).catch((err: unknown) => {
      rendererError = err;
      return null;
    });
    if (!renderer) {
      notes.push(
        `Fast renderer could not start (${shortMessage(rendererError)}); Ghostscript used instead.`,
      );
    } else {
      try {
        if (renderer.pageCount <= 0) {
          throw new Error('The renderer found no pages in this document.');
        }
        const { dpi, jpegQuality } = fastVariantParams(variant);
        const indices = Array.from({ length: renderer.pageCount }, (_, i) => i);
        const out = await buildImagePdfChunked(renderer, indices, dpi, jpegQuality, {
          onPage: opts.onPage,
        });
        const picked = pickSmaller(bytes, [{ bytes: out, engine: 'image' }]);
        return {
          bytes: picked.bytes,
          engine: picked.engine,
          notes: notes.length ? notes : undefined,
        };
      } catch (err) {
        notes.push(`Fast renderer failed (${shortMessage(err)}); Ghostscript used instead.`);
        console.log(`[filebound] sequential preset failed: ${shortMessage(err)}`);
      } finally {
        try {
          await renderer.destroy();
        } catch {
          // destroying must never mask the real result/error
        }
      }
    }
  }
  if (!probe.isImageOnly) {
    notes.push(
      'Fast path skipped: this document is not image-only (it has text/fonts, or pages that could not be verified as pure images), so Ghostscript is used.',
    );
  }
  let gs: GsModuleLike;
  try {
    gs = await initGs();
  } catch (err) {
    throw new FileBoundError(
      'COMPRESSION_FAILED',
      `The compression engine couldn’t start. (${err instanceof Error ? err.message : String(err)})`,
    );
  }
  let gsOut: Uint8Array;
  try {
    gsOut = await runGhostscriptWithModule(gs, bytes, variant, probe.pageCount, opts);
  } catch (err) {
    if (err instanceof FileBoundError) throw err;
    throw new FileBoundError(
      'COMPRESSION_FAILED',
      `Compression failed. (${err instanceof Error ? err.message : String(err)})`,
    );
  }
  if (opts.includeRepackTier === false || bytes.byteLength > REPACK_TIER_MAX_BYTES) {
    return { bytes: gsOut, engine: 'ghostscript', notes: notes.length ? notes : undefined };
  }
  // Lossless-repack tier, computed here in the worker (the bytes are
  // already here — parsing a huge file again on the main thread was
  // pure wasted minutes and UI freeze). Never-larger rule via
  // pickSmaller: original wins when nothing shrinks.
  const candidates: { bytes: Uint8Array; engine: SmallerResult['engine'] }[] = [
    { bytes: gsOut, engine: 'ghostscript' },
  ];
  try {
    candidates.push({ bytes: await repackLossless(bytes), engine: 'repack' });
  } catch {
    // Repack is best-effort; the Ghostscript candidate still stands.
  }
  const picked = pickSmaller(bytes, candidates);
  return { bytes: picked.bytes, engine: picked.engine, notes: notes.length ? notes : undefined };
}

export async function compressWithGhostscript(
  bytes: Uint8Array,
  quality: GsQuality | GsVariant,
  initGs: GsInitFactory,
  opts: {
    onPage?: (page: number) => void;
    totalPages?: number;
    imageOnlyRenderer?: ImageOnlyRendererFactory;
    parallelImageOnly?: {
      createChunkProcessor: ChunkProcessorFactory;
      concurrency?: number;
    };
  } = {},
): Promise<Uint8Array> {
  return (await compressPreset(bytes, quality, initGs, { ...opts, includeRepackTier: false }))
    .bytes;
}

/**
 * Lossless first tier: repack object streams with pdf-lib. This cannot
 * re-encode embedded images, so image-heavy files barely shrink — it is
 * the honest fallback when the Ghostscript engine is unavailable, and
 * the "before" baseline the UI compares against.
 */
export async function repackLossless(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  return doc.save({ useObjectStreams: true });
}

/** Tiny PDF holding only the sampled pages, for rung estimation. */
async function buildSamplePdf(src: PDFDocument, indices: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(src, indices);
  for (const page of pages) doc.addPage(page);
  return doc.save();
}

export interface SmallerResult {
  bytes: Uint8Array;
  /**
   * 'ghostscript' — full-document Ghostscript pass; 'image' — the
   * scanned-document fast path (pages rendered via PDF.js and
   * re-encoded as JPEG, no Ghostscript interpreter involved).
   */
  engine: 'original' | 'ghostscript' | 'repack' | 'image';
  /** Negative when the chosen result is smaller than the original. */
  savingsBytes: number;
}

/**
 * Stirling's rule, adopted verbatim in spirit: if compression didn't
 * shrink the file, return the original and say so. Callers compare the
 * `engine` field to tell the user which happened.
 */
export function pickSmaller(
  original: Uint8Array,
  candidates: { bytes: Uint8Array; engine: SmallerResult['engine'] }[],
): SmallerResult {
  let best: SmallerResult = { bytes: original, engine: 'original', savingsBytes: 0 };
  for (const candidate of candidates) {
    if (candidate.bytes.byteLength < best.bytes.byteLength) {
      best = {
        bytes: candidate.bytes,
        engine: candidate.engine,
        savingsBytes: candidate.bytes.byteLength - original.byteLength,
      };
    }
  }
  return best;
}

export interface TargetAttempt {
  label: string;
  size: number;
  /** Effective resolution of the rung that produced this attempt. */
  dpi: number;
}

export interface TargetResult {
  bytes: Uint8Array;
  /** True when `bytes` is at/under the requested target. */
  reached: boolean;
  engine: SmallerResult['engine'];
  /** Every rung actually tried, in order (for progress UI). */
  attempts: TargetAttempt[];
  /** True when the input was an image-only (scanned) document. */
  isImageOnly: boolean;
  /** Engine notes (fallback reasons) — see PresetResult.notes. */
  notes?: string[];
}

/** A ladder rung the engine is about to execute (progress UI). */
export interface RungInfo {
  /** Index into the ladder being walked (ladderFor(probe.isImageOnly)). */
  index: number;
  /** Total rungs in that ladder. */
  total: number;
  label: string;
  /** Effective resolution of this rung. */
  dpi: number;
  /** True when the input is image-only (drives the scanned warning). */
  isImageOnly: boolean;
  /** True when the scanned-document warning applies to this rung. */
  scannedWarning: boolean;
}

/* ---------------- scanned-document fast path ---------------- */

/** One page rasterised by an ImageOnlyRenderer, ready to embed. */
export interface RenderedPageImage {
  jpeg: Uint8Array;
  /** Page size in points at scale 1 (rotation applied by the renderer). */
  widthPt: number;
  heightPt: number;
}

/**
 * Page renderer for the scanned-document fast path. The browser worker
 * implements this with PDF.js painting into a single reused
 * OffscreenCanvas (native JPEG decode/encode — several times faster
 * than the Ghostscript interpreter on image-only files, and the
 * approach every serious client-side compressor uses for scans).
 * Implementations must release each page's pixels (canvas reset +
 * page.cleanup()) before returning, so exactly one page raster exists
 * at a time however long the document is.
 */
export interface ImageOnlyRenderer {
  readonly pageCount: number;
  renderPage(index: number, dpi: number, jpegQuality: number): Promise<RenderedPageImage>;
  destroy(): void | Promise<void>;
}

export type ImageOnlyRendererFactory = (bytes: Uint8Array) => Promise<ImageOnlyRenderer>;

/** Assemble a PDF of rendered page JPEGs, each page at its original point size. */
async function buildImagePdf(
  renderer: ImageOnlyRenderer,
  indices: number[],
  dpi: number,
  jpegQuality: number,
  opts: {
    onPage?: (page: number) => void;
    isCancelled?: () => boolean;
    /** False for estimation samples (page events would mislead the UI). */
    reportProgress?: boolean;
  } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  let position = 0;
  for (const index of indices) {
    if (opts.isCancelled?.()) {
      throw new FileBoundError('CANCELLED', 'Compression cancelled.');
    }
    const { jpeg, widthPt, heightPt } = await renderer.renderPage(index, dpi, jpegQuality);
    const image = await doc.embedJpg(jpeg);
    const page = doc.addPage([widthPt, heightPt]);
    page.drawImage(image, { x: 0, y: 0, width: widthPt, height: heightPt });
    position += 1;
    if (opts.reportProgress !== false) opts.onPage?.(position);
  }
  return doc.save();
}

/**
 * Pages per output chunk on the fast path. 50 matches the batch size
 * Stirling-PDF itself recommends for large documents: big enough that
 * per-chunk overhead (document headers, merge step) stays negligible,
 * small enough that no single intermediate document — or serialization
 * copy of one — ever approaches the size of the whole output.
 */
export const IMAGE_CHUNK_PAGES = 50;

/**
 * Progressively merge chunk PDFs into one document. Each chunk's bytes
 * are released (slot nulled) before its pages are copied in and the
 * next chunk loaded, so peak memory during the merge stays around one
 * full output (the merged document) instead of output + all chunks +
 * a second full copy. Cancellation is polled between chunks.
 */
async function mergePdfChunks(
  chunks: Array<Uint8Array | null>,
  opts: { isCancelled?: () => boolean } = {},
): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (let i = 0; i < chunks.length; i += 1) {
    if (opts.isCancelled?.()) {
      throw new FileBoundError('CANCELLED', 'Compression cancelled.');
    }
    const chunkBytes = chunks[i];
    chunks[i] = null;
    if (!chunkBytes) continue;
    const src = await PDFDocument.load(chunkBytes, { updateMetadata: false });
    const pages = await merged.copyPages(src, src.getPageIndices());
    for (const page of pages) merged.addPage(page);
  }
  return merged.save();
}

/**
 * Chunked buildImagePdf: renders the document in batches of
 * `chunkPages`, serializing each batch separately (so the transient
 * document + save-copy pair never exceeds one chunk), then merges the
 * chunk PDFs. Documents within one chunk take the plain single-build
 * path unchanged. Page progress is reported in full-document positions,
 * exactly as the unchunked build reports it.
 */
export async function buildImagePdfChunked(
  renderer: ImageOnlyRenderer,
  indices: number[],
  dpi: number,
  jpegQuality: number,
  opts: {
    onPage?: (page: number) => void;
    isCancelled?: () => boolean;
    reportProgress?: boolean;
    chunkPages?: number;
  } = {},
): Promise<Uint8Array> {
  const chunkPages = Math.max(1, opts.chunkPages ?? IMAGE_CHUNK_PAGES);
  if (indices.length <= chunkPages) {
    return buildImagePdf(renderer, indices, dpi, jpegQuality, opts);
  }
  const chunks: Array<Uint8Array | null> = [];
  let reported = 0;
  for (let start = 0; start < indices.length; start += chunkPages) {
    if (opts.isCancelled?.()) {
      throw new FileBoundError('CANCELLED', 'Compression cancelled.');
    }
    const batch = indices.slice(start, start + chunkPages);
    const bytes = await buildImagePdf(renderer, batch, dpi, jpegQuality, {
      isCancelled: opts.isCancelled,
      onPage: (p) => {
        if (opts.reportProgress !== false) opts.onPage?.(reported + p);
      },
    });
    chunks.push(bytes);
    reported += batch.length;
  }
  return mergePdfChunks(chunks, { isCancelled: opts.isCancelled });
}

function imageRungInfo(index: number, total: number, variant: GsVariant): RungInfo {
  const dpi = effectiveDpi(variant);
  return {
    index,
    total,
    label: variantLabel(variant),
    dpi,
    isImageOnly: true,
    scannedWarning: needsScannedWarning(true, dpi),
  };
}

/**
 * Target-size compression for image-only (scanned) documents via the
 * fast path: sample ≤5 pages per rung (early-exit at the first rung
 * predicted to fit), then render the full document once at the chosen
 * rung. Same ladder, sampling and progress contract as the Ghostscript
 * walk — only the per-page engine differs. The renderer is always
 * destroyed, including on cancellation.
 */
export async function compressImageOnlyToTarget(
  bytes: Uint8Array,
  targetBytes: number,
  createRenderer: ImageOnlyRendererFactory,
  opts: {
    onAttempt?: (attempt: TargetAttempt) => void;
    onPage?: (page: number) => void;
    onRung?: (rung: RungInfo) => void;
    onSample?: (info: { samplePages: number; totalPages: number }) => void;
    isCancelled?: () => boolean;
  } = {},
): Promise<TargetResult> {
  const renderer = await createRenderer(bytes);
  try {
    const totalPages = renderer.pageCount;
    if (totalPages <= 0) {
      throw new Error('The renderer found no pages in this document.');
    }
    const ladder = ladderFor(true);
    const allPages = Array.from({ length: totalPages }, (_, i) => i);

    let startIndex = 0;
    if (totalPages > SAMPLE_MIN_TOTAL_PAGES) {
      const picks = pickSamplePages(totalPages);
      opts.onSample?.({ samplePages: picks.length, totalPages });
      let fitted = false;
      for (let i = 0; i < ladder.length; i += 1) {
        if (opts.isCancelled?.()) {
          throw new FileBoundError('CANCELLED', 'Compression cancelled.');
        }
        const { dpi, jpegQuality } = fastVariantParams(ladder[i]);
        const sample = await buildImagePdf(renderer, picks, dpi, jpegQuality, {
          isCancelled: opts.isCancelled,
          reportProgress: false,
        });
        const estimate = estimateFullSize(sample.byteLength, picks.length, totalPages);
        if (estimate <= targetBytes) {
          startIndex = i;
          fitted = true;
          break;
        }
      }
      if (!fitted) {
        startIndex = ladder.length - 1;
      }
    }

    const attempts: TargetAttempt[] = [];
    const candidates: { bytes: Uint8Array; engine: SmallerResult['engine'] }[] = [];
    for (let index = startIndex; index < ladder.length; index += 1) {
      if (opts.isCancelled?.()) {
        throw new FileBoundError('CANCELLED', 'Compression cancelled.');
      }
      const variant = ladder[index];
      opts.onRung?.(imageRungInfo(index, ladder.length, variant));
      const { dpi, jpegQuality } = fastVariantParams(variant);
      const out = await buildImagePdfChunked(renderer, allPages, dpi, jpegQuality, {
        onPage: opts.onPage,
        isCancelled: opts.isCancelled,
      });
      const attempt: TargetAttempt = {
        label: variantLabel(variant),
        size: out.byteLength,
        dpi: effectiveDpi(variant),
      };
      attempts.push(attempt);
      candidates.push({ bytes: out, engine: 'image' });
      opts.onAttempt?.(attempt);
      if (out.byteLength <= targetBytes) {
        return { bytes: out, reached: true, engine: 'image', attempts, isImageOnly: true };
      }
    }
    const picked = pickSmaller(bytes, candidates);
    return {
      bytes: picked.bytes,
      reached: picked.bytes.byteLength <= targetBytes,
      engine: picked.engine,
      attempts,
      isImageOnly: true,
    };
  } finally {
    try {
      await renderer.destroy();
    } catch {
      // destroying must never mask the real result/error
    }
  }
}

/* ---------------- parallel chunk processing (Phase 2) ---------------- */

/**
 * A page-range subset processor: renders one subset PDF (already cut
 * to its page range by the dispatcher) at the given rung and returns
 * the rebuilt subset PDF. Implementations run in worker threads;
 * `subsetBytes` stays the caller's property — an implementation that
 * transfers the buffer to another thread must copy it first.
 * `onPage` reports pages completed *within this subset*.
 */
export interface ChunkProcessor {
  processChunk(
    subsetBytes: Uint8Array,
    dpi: number,
    jpegQuality: number,
    onPage?: (pageInChunk: number) => void,
  ): Promise<Uint8Array>;
  dispose(): void | Promise<void>;
}

export type ChunkProcessorFactory = () => Promise<ChunkProcessor>;

/**
 * Above this many pages the fast path parallelizes chunk rendering
 * across the pool; smaller documents stay on the sequential in-worker
 * renderer, where pool startup would cost more than it saves.
 */
export const IMAGE_PARALLEL_MIN_PAGES = 100;

/** Run `fn` over items with at most `limit` in flight; results keep input order. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  const lanes = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (!failed) {
      const i = next;
      next += 1;
      if (i >= items.length) return;
      try {
        results[i] = await fn(items[i], i);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  });
  await Promise.all(lanes);
  return results;
}

/**
 * Build a full-document image PDF by cutting the source into
 * IMAGE_CHUNK_PAGES subsets (lazily, only when a lane frees up) and
 * rendering them through the parallel chunk processor, then merging.
 * Page progress is the monotonic sum of per-chunk completions.
 */
async function buildParallelImagePdf(
  sourceDoc: PDFDocument,
  totalPages: number,
  dpi: number,
  jpegQuality: number,
  processor: ChunkProcessor,
  opts: {
    onPage?: (page: number) => void;
    isCancelled?: () => boolean;
    concurrency: number;
  },
): Promise<Uint8Array> {
  const ranges: number[][] = [];
  for (let start = 0; start < totalPages; start += IMAGE_CHUNK_PAGES) {
    const end = Math.min(totalPages, start + IMAGE_CHUNK_PAGES);
    ranges.push(Array.from({ length: end - start }, (_, i) => start + i));
  }
  const perChunk = ranges.map(() => 0);
  let outputs: Uint8Array[];
  try {
    outputs = await mapWithConcurrency(ranges, opts.concurrency, async (indices, ci) => {
      if (opts.isCancelled?.()) {
        throw new FileBoundError('CANCELLED', 'Compression cancelled.');
      }
      const subset = await buildSamplePdf(sourceDoc, indices);
      return processor.processChunk(subset, dpi, jpegQuality, (p) => {
        perChunk[ci] = p;
        opts.onPage?.(perChunk.reduce((sum, n) => sum + n, 0));
      });
    });
  } catch (err) {
    throw tagStage(err, 'render');
  }
  try {
    return await mergePdfChunks(outputs, { isCancelled: opts.isCancelled });
  } catch (err) {
    throw tagStage(err, 'merge');
  }
}

/**
 * Parallel target-size compression for image-only documents. The rung
 * is chosen ONCE by sampling (so every chunk renders at identical
 * quality — no patchwork), then chunks render concurrently through
 * the pool and merge. Same ladder/progress/cancel contract as the
 * sequential fast path; the processor is always disposed.
 */
async function compressImageOnlyParallelToTarget(
  bytes: Uint8Array,
  targetBytes: number,
  sourceDoc: PDFDocument,
  deps: { createChunkProcessor: ChunkProcessorFactory; concurrency?: number },
  opts: {
    onAttempt?: (attempt: TargetAttempt) => void;
    onPage?: (page: number) => void;
    onRung?: (rung: RungInfo) => void;
    onSample?: (info: { samplePages: number; totalPages: number }) => void;
    isCancelled?: () => boolean;
  } = {},
): Promise<TargetResult> {
  const processor = await deps.createChunkProcessor();
  try {
    const totalPages = sourceDoc.getPageCount();
    if (totalPages <= 0) {
      throw new Error('The source document has no pages.');
    }
    const concurrency = Math.max(1, deps.concurrency ?? 2);
    const ladder = ladderFor(true);

    let startIndex = 0;
    if (totalPages > SAMPLE_MIN_TOTAL_PAGES) {
      const picks = pickSamplePages(totalPages);
      opts.onSample?.({ samplePages: picks.length, totalPages });
      try {
        const sampleSubset = await buildSamplePdf(sourceDoc, picks);
        let fitted = false;
        for (let i = 0; i < ladder.length; i += 1) {
          if (opts.isCancelled?.()) {
            throw new FileBoundError('CANCELLED', 'Compression cancelled.');
          }
          const { dpi, jpegQuality } = fastVariantParams(ladder[i]);
          const out = await processor.processChunk(sampleSubset, dpi, jpegQuality);
          const estimate = estimateFullSize(out.byteLength, picks.length, totalPages);
          if (estimate <= targetBytes) {
            startIndex = i;
            fitted = true;
            break;
          }
        }
        if (!fitted) {
          startIndex = ladder.length - 1;
        }
      } catch (err) {
        throw tagStage(err, 'sampling');
      }
    }

    const attempts: TargetAttempt[] = [];
    const candidates: { bytes: Uint8Array; engine: SmallerResult['engine'] }[] = [];
    for (let index = startIndex; index < ladder.length; index += 1) {
      if (opts.isCancelled?.()) {
        throw new FileBoundError('CANCELLED', 'Compression cancelled.');
      }
      const variant = ladder[index];
      opts.onRung?.(imageRungInfo(index, ladder.length, variant));
      const { dpi, jpegQuality } = fastVariantParams(variant);
      const out = await buildParallelImagePdf(sourceDoc, totalPages, dpi, jpegQuality, processor, {
        onPage: opts.onPage,
        isCancelled: opts.isCancelled,
        concurrency,
      });
      const attempt: TargetAttempt = {
        label: variantLabel(variant),
        size: out.byteLength,
        dpi: effectiveDpi(variant),
      };
      attempts.push(attempt);
      candidates.push({ bytes: out, engine: 'image' });
      opts.onAttempt?.(attempt);
      if (out.byteLength <= targetBytes) {
        return { bytes: out, reached: true, engine: 'image', attempts, isImageOnly: true };
      }
    }
    const picked = pickSmaller(bytes, candidates);
    return {
      bytes: picked.bytes,
      reached: picked.bytes.byteLength <= targetBytes,
      engine: picked.engine,
      attempts,
      isImageOnly: true,
    };
  } finally {
    try {
      await processor.dispose();
    } catch {
      // disposing must never mask the real result/error
    }
  }
}

/** Parallel single-pass preset compression for image-only documents. */
async function compressImageOnlyParallelPreset(
  sourceDoc: PDFDocument,
  variant: GsVariant,
  deps: { createChunkProcessor: ChunkProcessorFactory; concurrency?: number },
  opts: { onPage?: (page: number) => void; isCancelled?: () => boolean } = {},
): Promise<Uint8Array> {
  const processor = await deps.createChunkProcessor();
  try {
    const totalPages = sourceDoc.getPageCount();
    if (totalPages <= 0) {
      throw new Error('The source document has no pages.');
    }
    const { dpi, jpegQuality } = fastVariantParams(variant);
    return await buildParallelImagePdf(sourceDoc, totalPages, dpi, jpegQuality, processor, {
      onPage: opts.onPage,
      isCancelled: opts.isCancelled,
      concurrency: Math.max(1, deps.concurrency ?? 2),
    });
  } finally {
    try {
      await processor.dispose();
    } catch {
      // disposing must never mask the real result/error
    }
  }
}

/**
 * Compress toward a target byte size: walk the ladder (ladderFor —
 * the image-only ladder for scanned documents, the standard ladder
 * otherwise) from best quality down, in order, stopping at the first
 * rung that fits. The walk never skips a rung (the image-only ladder
 * for large documents instead picks its starting rung by estimating
 * ≤5 sample pages first — see pickSamplePages). If no rung fits,
 * the smallest result (vs the lossless repack and the original, via
 * pickSmaller) is returned with `reached: false` so the UI can say so
 * plainly. The engine is initialised once and reused across rungs.
 * `isCancelled` is polled between rungs; cancellation throws
 * FileBoundError('CANCELLED').
 */
export async function compressToTarget(
  bytes: Uint8Array,
  targetBytes: number,
  initGs: GsInitFactory,
  opts: {
    onAttempt?: (attempt: TargetAttempt) => void;
    onPage?: (page: number) => void;
    onRung?: (rung: RungInfo) => void;
    /** Fires once when a large document's estimation sample starts. */
    onSample?: (info: { samplePages: number; totalPages: number }) => void;
    isCancelled?: () => boolean;
    /**
     * Optional scanned-document fast path (browser worker supplies a
     * PDF.js renderer). When present and the document is image-only,
     * it runs first; any non-cancellation failure falls back to the
     * Ghostscript walk below.
     */
    imageOnlyRenderer?: ImageOnlyRendererFactory;
    /**
     * Optional parallel chunk pool for large image-only documents
     * (Phase 2): above IMAGE_PARALLEL_MIN_PAGES the fast path renders
     * chunks concurrently in worker threads. Tried before the
     * sequential renderer; any non-cancellation failure falls through
     * the chain to the next engine.
     */
    parallelImageOnly?: {
      createChunkProcessor: ChunkProcessorFactory;
      concurrency?: number;
    };
  } = {},
): Promise<TargetResult> {
  const { info: probe, doc: probedDoc } = await probePdfWithDoc(bytes);
  if (probe.needsPassword) {
    throw new FileBoundError('PASSWORD_REQUIRED', PASSWORD_FIRST_MESSAGE);
  }
  if (bytes.byteLength <= targetBytes) {
    return {
      bytes,
      reached: true,
      engine: 'original',
      attempts: [],
      isImageOnly: probe.isImageOnly,
    };
  }
  const notes: string[] = [];
  let skipSequential = false;
  console.log(
    `[filebound] target probe: imageOnly=${probe.isImageOnly} pages=${probe.pageCount ?? '?'} bytes=${bytes.byteLength} target=${targetBytes}`,
  );
  // Large scanned documents go first to the parallel chunk pool:
  // page-range subsets are cut from the already-probed document and
  // rendered concurrently, so neither the input nor the output ever
  // exists whole inside a pool worker. Cancellation propagates;
  // every other failure falls through the chain.
  if (
    probe.isImageOnly &&
    opts.parallelImageOnly &&
    probedDoc &&
    probe.pageCount !== null &&
    probe.pageCount > IMAGE_PARALLEL_MIN_PAGES
  ) {
    try {
      return await compressImageOnlyParallelToTarget(
        bytes,
        targetBytes,
        probedDoc,
        opts.parallelImageOnly,
        opts,
      );
    } catch (err) {
      if (err instanceof FileBoundError && err.code === 'CANCELLED') throw err;
      notes.push(`Parallel chunk workers failed (${shortMessage(err)}).`);
      if (stageOf(err) === 'merge') {
        // Re-rendering every page sequentially would hit the same merge —
        // go straight to Ghostscript instead of burning minutes twice.
        skipSequential = true;
        notes.push(
          'Sequential retry skipped: the failure happened while merging chunks, so re-rendering would waste minutes on the same error.',
        );
      }
      console.log(
        `[filebound] parallel target failed stage=${stageOf(err) ?? 'pool'}: ${shortMessage(err)}`,
      );
    }
  }

  // Scanned documents take the fast path when a renderer is available:
  // native JPEG decode/encode beats the Ghostscript interpreter by a
  // wide margin on image-only files, and skipping initGs entirely
  // saves the 16 MB engine's wasm startup too. Cancellation propagates;
  // every other failure falls through to the Ghostscript walk.
  if (probe.isImageOnly && opts.imageOnlyRenderer && !skipSequential) {
    try {
      const res = await compressImageOnlyToTarget(bytes, targetBytes, opts.imageOnlyRenderer, opts);
      return notes.length ? { ...res, notes: [...notes, ...(res.notes ?? [])] } : res;
    } catch (err) {
      if (err instanceof FileBoundError && err.code === 'CANCELLED') throw err;
      notes.push(`Fast renderer failed (${shortMessage(err)}); Ghostscript used instead.`);
      console.log(`[filebound] sequential target failed: ${shortMessage(err)}`);
    }
  }
  if (!probe.isImageOnly) {
    notes.push(
      'Fast path skipped: this document is not image-only (it has text/fonts, or pages that could not be verified as pure images), so Ghostscript is used.',
    );
  }

  let gs: GsModuleLike;
  try {
    gs = await initGs();
  } catch (err) {
    throw new FileBoundError(
      'COMPRESSION_FAILED',
      `The compression engine couldn’t start. (${err instanceof Error ? err.message : String(err)})`,
    );
  }
  const ladder = ladderFor(probe.isImageOnly);

  // Large documents: estimate every rung on a ≤5-page sample first and
  // start the real walk at the predicted rung, instead of paying for
  // up to seven full-document passes. Small documents skip sampling
  // and walk from the top exactly as before.
  let startIndex = 0;
  if (probe.pageCount !== null && probe.pageCount > SAMPLE_MIN_TOTAL_PAGES) {
    const picks = pickSamplePages(probe.pageCount);
    opts.onSample?.({ samplePages: picks.length, totalPages: probe.pageCount });
    try {
      // Reuse the document probePdf already parsed — re-loading a
      // 100 MB+ file just to copy five pages out of it is seconds of
      // pure waste on a phone CPU.
      const sampleSource = probedDoc ?? (await loadPdf(bytes));
      const sample = await buildSamplePdf(sampleSource, picks);
      const estimates: number[] = [];
      let fitted = false;
      for (const variant of ladder) {
        if (opts.isCancelled?.()) {
          throw new FileBoundError('CANCELLED', 'Compression cancelled.');
        }
        const out = await runGhostscriptWithModule(gs, sample, variant, picks.length, {});
        const estimate = estimateFullSize(out.byteLength, picks.length, probe.pageCount);
        estimates.push(estimate);
        // First fitting rung wins (chooseRungIndex semantics) — stop
        // sampling there instead of paying for the remaining rungs.
        if (estimate <= targetBytes) {
          startIndex = estimates.length - 1;
          fitted = true;
          break;
        }
      }
      if (!fitted) {
        startIndex = chooseRungIndex(estimates, targetBytes);
      }
    } catch (err) {
      if (err instanceof FileBoundError && err.code === 'CANCELLED') throw err;
      // Sampling is best-effort: any failure falls back to the full walk.
      notes.push(`Sample estimation failed (${shortMessage(err)}); walking the full ladder.`);
      startIndex = 0;
    }
  }

  const attempts: TargetAttempt[] = [];
  const candidates: { bytes: Uint8Array; engine: SmallerResult['engine'] }[] = [];
  let nextIndex = startIndex;
  while (nextIndex < ladder.length) {
    const index = nextIndex;
    const variant = ladder[index];
    const dpi = effectiveDpi(variant);
    if (opts.isCancelled?.()) {
      throw new FileBoundError('CANCELLED', 'Compression cancelled.');
    }
    opts.onRung?.({
      index,
      total: ladder.length,
      label: variantLabel(variant),
      dpi,
      isImageOnly: probe.isImageOnly,
      scannedWarning: needsScannedWarning(probe.isImageOnly, dpi),
    });
    let out: Uint8Array;
    try {
      out = await runGhostscriptWithModule(gs, bytes, variant, probe.pageCount, opts);
    } catch {
      // A failed rung (exotic input) must not abort the whole ladder.
      nextIndex = index + 1;
      continue;
    }
    const attempt: TargetAttempt = { label: variantLabel(variant), size: out.byteLength, dpi };
    attempts.push(attempt);
    candidates.push({ bytes: out, engine: 'ghostscript' });
    opts.onAttempt?.(attempt);
    if (out.byteLength <= targetBytes) {
      return {
        bytes: out,
        reached: true,
        engine: 'ghostscript',
        attempts,
        isImageOnly: probe.isImageOnly,
        notes: notes.length ? notes : undefined,
      };
    }
    // Always advance in order — the ladder never jumps or skips a rung.
    nextIndex = index + 1;
  }
  try {
    candidates.push({ bytes: await repackLossless(bytes), engine: 'repack' });
  } catch {
    // Repack is best-effort here; the ladder candidates still stand.
  }
  const picked = pickSmaller(bytes, candidates);
  return {
    bytes: picked.bytes,
    reached: picked.bytes.byteLength <= targetBytes,
    engine: picked.engine,
    attempts,
    isImageOnly: probe.isImageOnly,
    notes: notes.length ? notes : undefined,
  };
}
