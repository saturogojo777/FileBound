import { loadPdfJsDocument } from '../lib/pdfjs';
import type { OcrPageImage } from '../lib/ocr';
import { ensurePdfJsWorker } from './pdfjs-browser';

/**
 * Browser rendering helpers built on PDF.js (canvas). Used for tool
 * thumbnails/previews and for rasterising pages at OCR resolution.
 * Pages are rendered with PDF.js's own rotation applied, so thumbnails
 * always show the page as a reader would.
 */

interface RenderResult {
  canvas: HTMLCanvasElement;
  /** Page size in points at scale 1 (rotation applied). */
  pageWidthPt: number;
  pageHeightPt: number;
}

async function renderPage(
  bytes: Uint8Array,
  pageNumber: number,
  scaleFor: (baseWidthPt: number, baseHeightPt: number) => number,
  password?: string,
): Promise<RenderResult> {
  ensurePdfJsWorker();
  const doc = await loadPdfJsDocument(bytes, password ? { password } : {});
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: scaleFor(base.width, base.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  // White backing: scanned PDFs are opaque anyway, but transparent
  // pages must not turn black when encoded as JPEG.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return { canvas, pageWidthPt: base.width, pageHeightPt: base.height };
}

/** Small JPEG data-URL thumbnail of one page (1-based). */
export async function renderPageThumbnail(
  bytes: Uint8Array,
  pageNumber: number,
  options: { password?: string; targetWidth?: number } = {},
): Promise<string> {
  const targetWidth = options.targetWidth ?? 320;
  const { canvas } = await renderPage(
    bytes,
    pageNumber,
    (baseWidth) => targetWidth / Math.max(1, baseWidth),
    options.password,
  );
  return canvas.toDataURL('image/jpeg', 0.82);
}

/** Longest edge (px) we’ll ever rasterise for OCR — caps canvas memory on huge pages (A0 posters etc.). */
const OCR_MAX_EDGE_PX = 5500;

/** Full-resolution page image for OCR (300 dpi JPEG by default, edge-capped). */
export async function renderPageForOcr(
  bytes: Uint8Array,
  pageNumber: number,
  options: { password?: string; dpi?: number } = {},
): Promise<OcrPageImage> {
  const dpi = options.dpi ?? 300;
  const { canvas, pageWidthPt, pageHeightPt } = await renderPage(
    bytes,
    pageNumber,
    (baseWidthPt, baseHeightPt) => {
      const atDpi = dpi / 72;
      const longestPt = Math.max(baseWidthPt, baseHeightPt, 1);
      return Math.min(atDpi, OCR_MAX_EDGE_PX / longestPt);
    },
    options.password,
  );
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92),
  );
  if (!blob) throw new Error('Could not encode the rendered page as an image.');
  return {
    jpegBytes: new Uint8Array(await blob.arrayBuffer()),
    widthPx: canvas.width,
    heightPx: canvas.height,
    pageWidthPt,
    pageHeightPt,
  };
}
