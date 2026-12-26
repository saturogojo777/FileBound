/* eslint-disable @typescript-eslint/no-explicit-any */
// PDF.js accessor layer.
//
// We import specifiers from the *legacy* build: the modern v6 build calls
// Promise.try (unavailable in Node 22 and older Safari), while the legacy
// build runs everywhere — browser and Node alike (Phase 2 spike verified
// text extraction + password decryption under Node with only a DOMMatrix
// polyfill, which the browser provides natively).
// The legacy subpath ships types, but we deliberately use the minimal
// structural interfaces below instead of pdf.js's full API types.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface PdfJsTextItemLike {
  str: string;
  hasEOL?: boolean;
}

export interface PdfJsPageLike {
  getTextContent(): Promise<{ items: PdfJsTextItemLike[] }>;
  getViewport(options: { scale: number }): { width: number; height: number };
  render(params: Record<string, unknown>): { promise: Promise<void> };
}

export interface PdfJsDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfJsPageLike>;
}

export interface LoadPdfJsOptions {
  password?: string;
  /** Worker script URL (browser). Set once by the host app via Phase 3 UI. */
  workerSrc?: string;
}

// Cache parsed documents per ArrayBuffer so thumbnail grids don't re-parse
// the same file for every page (pdftools pattern). Password loads are not
// cached: the same buffer with different passwords must not collide.
const docCache = new WeakMap<ArrayBuffer, Promise<PdfJsDocumentLike>>();

export function setPdfJsWorkerSrc(workerSrc: string): void {
  (pdfjsLib as any).GlobalWorkerOptions.workerSrc = workerSrc;
}

// Self-hosted standard-font directory URL (browser). Without it pdf.js
// falls back to a substitute font for the 14 non-embedded PDF fonts,
// which skews rendering metrics; with it, rendering is faithful and
// fully offline. Assets are copied by scripts/prepare-assets.mjs.
let standardFontDataUrl: string | undefined;

export function setPdfJsStandardFontDataUrl(url: string): void {
  standardFontDataUrl = url;
}

/** Load with PDF.js. Bytes are sliced so pdf.js/its worker can never detach the caller's copy. */
export function loadPdfJsDocument(
  data: Uint8Array,
  options: LoadPdfJsOptions = {},
): Promise<PdfJsDocumentLike> {
  const isUncached = options.password !== undefined;
  if (!isUncached) {
    const cached = docCache.get(data.buffer as ArrayBuffer);
    if (cached) return cached;
  }
  const copy = data.slice(0);
  const promise = (pdfjsLib as any).getDocument({
    data: copy,
    useSystemFonts: true,
    isEvalSupported: false,
    ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
    ...(options.password !== undefined ? { password: options.password } : {}),
  }).promise as Promise<PdfJsDocumentLike>;
  if (!isUncached) docCache.set(data.buffer as ArrayBuffer, promise);
  return promise;
}

/** Extract text per page (1 string per page, lines joined with \n). */
export async function extractTextByPage(
  data: Uint8Array,
  options: LoadPdfJsOptions = {},
): Promise<string[]> {
  const doc = await loadPdfJsDocument(data, options);
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items) {
      if (typeof item.str !== 'string') continue;
      text += item.str;
      text += item.hasEOL ? '\n' : ' ';
    }
    pages.push(text.trim());
  }
  return pages;
}

/** True when the document already has a useful amount of real text. */
export async function pdfHasExtractableText(
  data: Uint8Array,
  options: LoadPdfJsOptions = {},
  minCharsPerPage = 20,
): Promise<boolean> {
  const pages = await extractTextByPage(data, options);
  if (pages.length === 0) return false;
  const total = pages.reduce((sum, t) => sum + t.length, 0);
  return total / pages.length >= minCharsPerPage;
}
