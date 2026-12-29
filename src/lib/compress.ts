import { PDFDocument } from '@cantoo/pdf-lib';
import { FileBoundError } from './errors';
import { loadPdf, probePdf } from './pdf';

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
export async function compressWithGhostscript(
  bytes: Uint8Array,
  quality: GsQuality | GsVariant,
  initGs: GsInitFactory,
  opts: { onPage?: (page: number) => void; totalPages?: number } = {},
): Promise<Uint8Array> {
  const probe = await probePdf(bytes);
  if (probe.needsPassword) {
    throw new FileBoundError('PASSWORD_REQUIRED', PASSWORD_FIRST_MESSAGE);
  }
  const variant: GsVariant = typeof quality === 'string' ? { kind: 'preset', quality } : quality;
  let gs: GsModuleLike;
  try {
    gs = await initGs();
  } catch (err) {
    throw new FileBoundError(
      'COMPRESSION_FAILED',
      `The compression engine couldn’t start. (${err instanceof Error ? err.message : String(err)})`,
    );
  }
  try {
    return await runGhostscriptWithModule(gs, bytes, variant, probe.pageCount, opts);
  } catch (err) {
    if (err instanceof FileBoundError) throw err;
    throw new FileBoundError(
      'COMPRESSION_FAILED',
      `Compression failed. (${err instanceof Error ? err.message : String(err)})`,
    );
  }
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
async function buildSamplePdf(bytes: Uint8Array, indices: number[]): Promise<Uint8Array> {
  const src = await loadPdf(bytes);
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(src, indices);
  for (const page of pages) doc.addPage(page);
  return doc.save();
}

export interface SmallerResult {
  bytes: Uint8Array;
  engine: 'original' | 'ghostscript' | 'repack';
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
  } = {},
): Promise<TargetResult> {
  const probe = await probePdf(bytes);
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
      const sample = await buildSamplePdf(bytes, picks);
      const estimates: number[] = [];
      for (const variant of ladder) {
        if (opts.isCancelled?.()) {
          throw new FileBoundError('CANCELLED', 'Compression cancelled.');
        }
        const out = await runGhostscriptWithModule(gs, sample, variant, picks.length, {});
        estimates.push(estimateFullSize(out.byteLength, picks.length, probe.pageCount));
      }
      startIndex = chooseRungIndex(estimates, targetBytes);
    } catch (err) {
      if (err instanceof FileBoundError && err.code === 'CANCELLED') throw err;
      // Sampling is best-effort: any failure falls back to the full walk.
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
  };
}
