import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { setPdfJsStandardFontDataUrl, setPdfJsWorkerSrc } from '../lib/pdfjs';

/**
 * Point PDF.js at the self-hosted worker + standard fonts (both bundled
 * locally — no CDN, works offline). Idempotent; called lazily by every
 * render path in src/ui/render.ts so SSR builds never touch it at import
 * time. The worker URL is a Vite ?url asset, emitted into dist/_astro/.
 */
let configured = false;

export function ensurePdfJsWorker(): void {
  if (configured) return;
  configured = true;
  setPdfJsWorkerSrc(workerUrl);
  setPdfJsStandardFontDataUrl('/pdfjs/standard_fonts/');
}
