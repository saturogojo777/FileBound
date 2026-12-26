import {
  PDFDocument,
  StandardFonts,
  beginText,
  endText,
  moveText,
  setFontAndSize,
  setTextRenderingMode,
  TextRenderingMode,
  showText,
} from '@cantoo/pdf-lib';
import type { PDFFont } from '@cantoo/pdf-lib';

export interface OcrWordBox {
  text: string;
  /** Pixel coordinates in the rendered page image, origin top-left. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrPageImage {
  /** JPEG of the rendered page (what the recogniser sees). */
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  /** PDF page size in points the image fills. */
  pageWidthPt: number;
  pageHeightPt: number;
}

export interface OcrPageResult {
  text: string;
  words: OcrWordBox[];
}

/** Recogniser adapter: browser = Tesseract.js worker, tests = injected fake/Node Tesseract. */
export type OcrRecognizer = (imageBytes: Uint8Array) => Promise<OcrPageResult>;

interface TesseractLikeWord {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}
interface TesseractLikeBlock {
  paragraphs: { lines: { words: TesseractLikeWord[] }[] }[];
}

/** Flatten Tesseract `blocks` output (recognise with output {blocks:true}). */
export function flattenTesseractBlocks(
  blocks: TesseractLikeBlock[] | null | undefined,
): OcrWordBox[] {
  if (!blocks) return [];
  const words: OcrWordBox[] = [];
  for (const block of blocks) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          if (word?.bbox && typeof word.text === 'string') {
            words.push({
              text: word.text,
              x0: word.bbox.x0,
              y0: word.bbox.y0,
              x1: word.bbox.x1,
              y1: word.bbox.y1,
            });
          }
        }
      }
    }
  }
  return words;
}

/** Normalise a Tesseract.js result ({text, blocks}) into our page result. */
export function normalizeTesseractResult(data: {
  text?: string;
  blocks?: TesseractLikeBlock[] | null;
}): OcrPageResult {
  return {
    text: data.text ?? '',
    words: flattenTesseractBlocks(data.blocks ?? undefined),
  };
}

function sanitiseForStandardFont(font: PDFFont, text: string): string {
  // pdf-lib silently maps unencodable chars to '?' (0x3F) instead of
  // throwing, so test the encoded byte (see watermark.ts canEncode).
  let kept = '';
  for (const ch of text) {
    try {
      const hex = font.encodeText(ch).asString();
      if (hex.length === 2 && (hex !== '3F' || ch === '?')) kept += ch;
    } catch {
      // drop unencodable glyphs (OCR output is overwhelmingly latin text)
    }
  }
  return kept.replace(/\s+/g, ' ').trim();
}

export interface PreparedOcrPage extends OcrPageImage {
  words: OcrWordBox[];
}

/**
 * Build a searchable PDF: each page is the rendered image with an
 * invisible (render-mode 3) text layer positioned from word boxes —
 * the same technique OCRmyPDF uses, over a rasterised page image
 * (the honest browser-OCR trade-off documented in PLAN.md §1.8).
 */
export async function buildSearchablePdf(pages: PreparedOcrPage[]): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('No pages to build a searchable PDF from.');
  }
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const page of pages) {
    const image = await doc.embedJpg(page.jpegBytes);
    const pdfPage = doc.addPage([page.pageWidthPt, page.pageHeightPt]);
    pdfPage.drawImage(image, { x: 0, y: 0, width: page.pageWidthPt, height: page.pageHeightPt });

    const sx = page.pageWidthPt / page.widthPx;
    const sy = page.pageHeightPt / page.heightPx;
    for (const word of page.words) {
      const text = sanitiseForStandardFont(font, word.text);
      if (!text) continue;
      const heightPt = Math.max(0, (word.y1 - word.y0) * sy);
      const fontSize = Math.min(72, Math.max(6, heightPt * 0.9));
      const x = Math.max(0, word.x0 * sx);
      const y = Math.max(0, page.pageHeightPt - word.y1 * sy);
      pdfPage.pushOperators(
        beginText(),
        setFontAndSize(font.name, fontSize),
        setTextRenderingMode(TextRenderingMode.Invisible),
        moveText(x, y),
        showText(font.encodeText(text)),
        endText(),
      );
    }
  }
  return doc.save();
}

/**
 * Full pipeline with an injected recogniser: OCR every page image, then
 * build the searchable PDF. Returns the PDF bytes plus the plain text of
 * all pages (for the .txt sidecar/download).
 */
export async function ocrImagesToSearchablePdf(
  pages: OcrPageImage[],
  recognize: OcrRecognizer,
): Promise<{ pdf: Uint8Array; text: string }> {
  const prepared: PreparedOcrPage[] = [];
  const texts: string[] = [];
  for (const page of pages) {
    const result = await recognize(page.jpegBytes);
    texts.push(result.text);
    prepared.push({ ...page, words: result.words });
  }
  const pdf = await buildSearchablePdf(prepared);
  return { pdf, text: texts.join('\n\n').trim() };
}
