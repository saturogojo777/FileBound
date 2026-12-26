import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import { FileBoundError, isPasswordErrorMessage, toFriendlyError } from './errors';

export interface PdfInfo {
  pageCount: number | null;
  /** True when the document carries encryption (even owner-only). */
  isEncrypted: boolean;
  /** True when a password is required just to open it. */
  needsPassword: boolean;
  size: number;
}

export interface LoadOptions {
  password?: string;
}

/**
 * Load a PDF with @cantoo/pdf-lib. Unlike stock pdf-lib, the cantoo fork
 * genuinely decrypts when a password is supplied (Phase 2 spike verified
 * against PDF.js + Ghostscript). We never use `ignoreEncryption` to fake
 * decryption — encrypted input without the password fails loudly.
 */
export async function loadPdf(bytes: Uint8Array, options: LoadOptions = {}): Promise<PDFDocument> {
  const attempt = (password?: string) =>
    PDFDocument.load(bytes, {
      ...(password !== undefined ? { password } : {}),
      updateMetadata: false,
    });
  const checked = async (promise: Promise<PDFDocument>): Promise<PDFDocument> => {
    const doc = await promise;
    if (doc.getPageCount() === 0) {
      // pdf-lib's tolerant parser can "recover" a severely truncated
      // file into a 0-page zombie. No real producer emits those —
      // treat as damaged rather than letting tools emit empty PDFs.
      throw new FileBoundError(
        'INVALID_PDF',
        'That file doesn’t contain any readable pages — it is probably damaged or truncated.',
      );
    }
    return doc;
  };
  try {
    return await checked(attempt(options.password));
  } catch (err) {
    if (err instanceof FileBoundError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    // Owner-password-only files have an EMPTY user password: every real
    // reader opens them without asking. @cantoo's loader does not try
    // the empty password implicitly, so retry once with '' (Phase 2
    // security tests cover this). Only when the caller supplied no
    // explicit password.
    if (options.password === undefined && isPasswordErrorMessage(message)) {
      try {
        return await checked(attempt(''));
      } catch (retryErr) {
        if (retryErr instanceof FileBoundError) throw retryErr;
        // genuinely needs a password — reported below
      }
    }
    if (isPasswordErrorMessage(message)) {
      throw new FileBoundError(
        'PASSWORD_INCORRECT',
        'This PDF is password-protected, or the password is incorrect.',
      );
    }
    throw toFriendlyError(err);
  }
}

/** Probe a file without needing its password (page count may be unknown). */
export async function probePdf(bytes: Uint8Array, size?: number): Promise<PdfInfo> {
  const byteSize = size ?? bytes.byteLength;
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    if (doc.getPageCount() === 0) {
      throw new FileBoundError(
        'INVALID_PDF',
        'That file doesn’t contain any readable pages — it is probably damaged or truncated.',
      );
    }
    return {
      pageCount: doc.getPageCount(),
      isEncrypted: doc.isEncrypted,
      needsPassword: false,
      size: byteSize,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!isPasswordErrorMessage(message)) {
      throw toFriendlyError(err);
    }
    // Retry with the empty user password: owner-only-protected files
    // open freely in every reader (incl. PDF.js), so they must report
    // needsPassword=false with a real page count — but isEncrypted=true.
    let doc: PDFDocument;
    try {
      doc = await PDFDocument.load(bytes, { password: '', updateMetadata: false });
    } catch {
      return { pageCount: null, isEncrypted: true, needsPassword: true, size: byteSize };
    }
    if (doc.getPageCount() === 0) {
      throw new FileBoundError(
        'INVALID_PDF',
        'That file doesn’t contain any readable pages — it is probably damaged or truncated.',
      );
    }
    return {
      pageCount: doc.getPageCount(),
      isEncrypted: true,
      needsPassword: false,
      size: byteSize,
    };
  }
}

export async function getPdfInfo(
  bytes: Uint8Array,
  options: LoadOptions & { size?: number } = {},
): Promise<PdfInfo> {
  const doc = await loadPdf(bytes, options);
  return {
    pageCount: doc.getPageCount(),
    isEncrypted: doc.isEncrypted,
    needsPassword: false,
    size: options.size ?? bytes.byteLength,
  };
}

/** Merge several PDFs (already in the desired order) into one. */
export async function mergePdfs(
  sources: Uint8Array[],
  options: LoadOptions = {},
): Promise<Uint8Array> {
  if (sources.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'Add at least one PDF to merge.');
  }
  const merged = await PDFDocument.create();
  for (const sourceBytes of sources) {
    const donor = await loadPdf(sourceBytes, options);
    const pages = await merged.copyPages(donor, donor.getPageIndices());
    for (const page of pages) merged.addPage(page);
  }
  return merged.save();
}

/** Split into one output per group of 0-based page indices. */
export async function splitPdf(
  bytes: Uint8Array,
  groups: number[][],
  options: LoadOptions = {},
): Promise<Uint8Array[]> {
  const source = await loadPdf(bytes, options);
  const results: Uint8Array[] = [];
  for (const group of groups) {
    if (group.length === 0) continue;
    const doc = await PDFDocument.create();
    const pages = await doc.copyPages(source, group);
    for (const page of pages) doc.addPage(page);
    results.push(await doc.save());
  }
  if (results.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'No pages were selected to split.');
  }
  return results;
}

/** Extract the given 0-based pages (in the given order) into a new PDF. */
export async function extractPages(
  bytes: Uint8Array,
  indices: number[],
  options: LoadOptions = {},
): Promise<Uint8Array> {
  const source = await loadPdf(bytes, options);
  if (indices.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'Select at least one page to extract.');
  }
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(source, indices);
  for (const page of pages) doc.addPage(page);
  return doc.save();
}

/** Delete pages in place (keeps the rest of the document structure). */
export async function deletePdfPages(
  bytes: Uint8Array,
  indicesToDelete: number[],
  options: LoadOptions = {},
): Promise<Uint8Array> {
  const source = await loadPdf(bytes, options);
  const all = source.getPageIndices();
  const drop = new Set(indicesToDelete);
  const keep = all.filter((i) => !drop.has(i));
  if (keep.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'Cannot delete every page.');
  }
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(source, keep);
  for (const page of pages) doc.addPage(page);
  return doc.save();
}

/** Rotate individual pages by delta degrees (90/180/270), in place. */
export async function rotatePdfPages(
  bytes: Uint8Array,
  rotations: ReadonlyMap<number, number>,
  options: LoadOptions = {},
): Promise<Uint8Array> {
  const doc = await loadPdf(bytes, options);
  const pages = doc.getPages();
  for (const [index, delta] of rotations) {
    if (index < 0 || index >= pages.length) continue;
    const current = pages[index].getRotation().angle;
    pages[index].setRotation(degrees((((current + delta) % 360) + 360) % 360));
  }
  return doc.save();
}

export interface OrganizeOptions extends LoadOptions {
  /** New order as 0-based source indices. Defaults to natural order. */
  order?: number[];
  /** Source indices to remove entirely. */
  deleteIndices?: number[];
  /** Per-source-index rotation deltas in degrees. */
  rotations?: ReadonlyMap<number, number>;
}

/**
 * The Rotate & Reorder tool's single operation: reorder + delete + rotate
 * in one pass into a fresh document (rotation composes with each page's
 * existing rotation and is lossless metadata).
 */
export async function organizePdf(bytes: Uint8Array, opts: OrganizeOptions): Promise<Uint8Array> {
  const source = await loadPdf(bytes, opts);
  const all = source.getPageIndices();
  const drop = new Set(opts.deleteIndices ?? []);
  const order = (opts.order ?? all).filter((i) => i >= 0 && i < all.length && !drop.has(i));
  if (order.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'Cannot delete every page.');
  }
  const rotations = opts.rotations ?? new Map<number, number>();
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(source, order);
  pages.forEach((page, position) => {
    const sourceIndex = order[position];
    const delta = rotations.get(sourceIndex) ?? 0;
    if (delta !== 0) {
      const original = source.getPage(sourceIndex).getRotation().angle;
      page.setRotation(degrees((((original + delta) % 360) + 360) % 360));
    }
    doc.addPage(page);
  });
  return doc.save();
}

/** Reorder pages only (convenience wrapper over organizePdf). */
export async function reorderPdfPages(
  bytes: Uint8Array,
  newOrder: number[],
  options: LoadOptions = {},
): Promise<Uint8Array> {
  return organizePdf(bytes, { ...options, order: newOrder });
}
