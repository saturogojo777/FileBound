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

/** Minimal Emscripten Ghostscript module surface we depend on. */
export interface GsModuleLike {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    unlink?(path: string): void;
  };
  callMain(args: string[]): void;
}

export type GsInitFactory = () => Promise<GsModuleLike>;

/** Pure argument builder (unit-tested without loading the 16 MB engine). */
export function buildGhostscriptArgs(
  quality: GsQuality,
  inputPath = '/input.pdf',
  outputPath = '/output.pdf',
): string[] {
  return [
    '-sDEVICE=pdfwrite',
    '-dCompatibilityLevel=1.5',
    '-dNOPAUSE',
    '-dBATCH',
    '-dQUIET',
    `-dPDFSETTINGS=/${quality}`,
    `-sOutputFile=${outputPath}`,
    inputPath,
  ];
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
  quality: GsQuality,
  initGs: GsInitFactory,
): Promise<Uint8Array> {
  const probe = await probePdf(bytes);
  if (probe.needsPassword) {
    throw new FileBoundError(
      'PASSWORD_REQUIRED',
      'This PDF is password-protected. Unlock it with its password first, then compress the unlocked copy.',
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
  try {
    gs.FS.writeFile('/input.pdf', new Uint8Array(bytes));
    gs.callMain(buildGhostscriptArgs(quality));
    const out = gs.FS.readFile('/output.pdf');
    if (!out || out.byteLength === 0) {
      throw new Error('Ghostscript produced no output.');
    }
    // Validate before handing back: never return corrupt bytes as a result.
    const check = await PDFDocument.load(out.slice(0), { updateMetadata: false });
    if (probe.pageCount !== null && check.getPageCount() !== probe.pageCount) {
      throw new Error('Ghostscript changed the page count.');
    }
    return new Uint8Array(out);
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
