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
}

export interface TargetResult {
  bytes: Uint8Array;
  /** True when `bytes` is at/under the requested target. */
  reached: boolean;
  engine: SmallerResult['engine'];
  /** Every rung actually tried, in order (for progress UI). */
  attempts: TargetAttempt[];
}

/** A ladder rung the engine is about to execute (progress UI). */
export interface RungInfo {
  /** Index into TARGET_LADDER. */
  index: number;
  /** Total rungs in the ladder. */
  total: number;
  label: string;
}

/**
 * Best-case output size of each rung relative to the first (eBook) rung,
 * measured on 1/5/20 MB noise-image PDFs (six files, real Ghostscript):
 * even in the most favourable observed case a rung never shrank below
 * these fractions of the eBook size. After the first rung is measured,
 * any later rung whose BEST case still exceeds the target cannot
 * possibly fit, so the ladder may jump straight to the first rung that
 * could fit. Measured sizes are non-monotonic across rungs (the 45dpi
 * rung often produces the largest output), which is exactly why the jump uses
 * best-case bounds rather than averages.
 */
const RUNG_BEST_CASE_RATIO = [1, 0.07, 0.077, 0.19, 0.095, 0.054];

/**
 * Next rung index to execute after measuring rung `fromIndex` at
 * `measuredSize` bytes against `targetBytes`. Returns the first later
 * rung that could fit even in its best observed case; if none could,
 * goes straight to the strongest rung (the smallest candidate decides
 * the result either way, so intermediate rungs add only time).
 */
export function planNextRung(fromIndex: number, measuredSize: number, targetBytes: number): number {
  for (let j = fromIndex + 1; j < TARGET_LADDER.length; j++) {
    if (RUNG_BEST_CASE_RATIO[j] * measuredSize <= targetBytes) return j;
  }
  return TARGET_LADDER.length - 1;
}

/**
 * Compress toward a target byte size: walk TARGET_LADDER from best
 * quality down and stop at the first rung that fits. If no rung fits,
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
    isCancelled?: () => boolean;
  } = {},
): Promise<TargetResult> {
  const probe = await probePdf(bytes);
  if (probe.needsPassword) {
    throw new FileBoundError('PASSWORD_REQUIRED', PASSWORD_FIRST_MESSAGE);
  }
  if (bytes.byteLength <= targetBytes) {
    return { bytes, reached: true, engine: 'original', attempts: [] };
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
  const attempts: TargetAttempt[] = [];
  const candidates: { bytes: Uint8Array; engine: SmallerResult['engine'] }[] = [];
  let nextIndex = 0;
  let planned = false;
  while (nextIndex < TARGET_LADDER.length) {
    const index = nextIndex;
    const variant = TARGET_LADDER[index];
    if (opts.isCancelled?.()) {
      throw new FileBoundError('CANCELLED', 'Compression cancelled.');
    }
    opts.onRung?.({
      index,
      total: TARGET_LADDER.length,
      label: variantLabel(variant),
    });
    let out: Uint8Array;
    try {
      out = await runGhostscriptWithModule(gs, bytes, variant, probe.pageCount, opts);
    } catch {
      // A failed rung (exotic input) must not abort the whole ladder.
      nextIndex = index + 1;
      continue;
    }
    const attempt: TargetAttempt = { label: variantLabel(variant), size: out.byteLength };
    attempts.push(attempt);
    candidates.push({ bytes: out, engine: 'ghostscript' });
    opts.onAttempt?.(attempt);
    if (out.byteLength <= targetBytes) {
      return { bytes: out, reached: true, engine: 'ghostscript', attempts };
    }
    if (!planned) {
      // First measurement in hand: jump past rungs that cannot fit even
      // in their best observed case (see planNextRung). One-shot — after
      // the jump the ladder walks sequentially again.
      planned = true;
      nextIndex = planNextRung(index, out.byteLength, targetBytes);
    } else {
      nextIndex = index + 1;
    }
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
  };
}
