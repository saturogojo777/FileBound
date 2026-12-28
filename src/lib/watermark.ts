import { StandardFonts, degrees, rgb } from '@cantoo/pdf-lib';
import type { PDFPage } from '@cantoo/pdf-lib';
import { FileBoundError } from './errors';
import { loadPdf } from './pdf';
import { sniffImageFormat } from './convert';

export type WatermarkLayout = 'diagonal' | 'center' | 'tiled';

export interface WatermarkOptions {
  text?: string;
  /** Stamp image bytes (PNG/JPEG, sniffed). */
  imageBytes?: Uint8Array;
  layout?: WatermarkLayout;
  /** Degrees. Diagonal defaults to -30, others to 0. */
  rotation?: number;
  /** 0..1 */
  opacity?: number;
  fontSize?: number;
  /** Hex like "#22505A". */
  color?: string;
  /** 0-based page indices; defaults to all pages. */
  pageIndices?: number[];
  /**
   * Injected fallback for text the standard font cannot encode (CJK etc.):
   * render the text to a transparent PNG (browser Canvas in the UI layer).
   * When it returns PNG bytes, the PNG is stamped instead of text. Return
   * null to fall back to a sanitised ASCII string.
   */
  renderTextToPng?: (
    text: string,
    opts: { fontSize: number; colorHex: string },
  ) => Promise<Uint8Array | null>;
}

const MAX_TILES_PER_PAGE = 200;
const DEFAULT_COLOR: [number, number, number] = [0.13, 0.31, 0.35]; // ~#22505A

function parseHexColor(
  hex: string | undefined,
  fallback: [number, number, number],
): [number, number, number] {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  const full = /^[0-9a-fA-F]{3}$/.test(cleaned)
    ? cleaned
        .split('')
        .map((c) => c + c)
        .join('')
    : cleaned;
  if (/^[0-9a-fA-F]{6}$/.test(full)) {
    return [
      parseInt(full.slice(0, 2), 16) / 255,
      parseInt(full.slice(2, 4), 16) / 255,
      parseInt(full.slice(4, 6), 16) / 255,
    ];
  }
  return fallback;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

// pdf-lib's WinAnsi encoder never throws: unencodable characters are
// silently mapped to '?' (byte 0x3F). A character is truly encodable only
// when its encoded byte is not the '?' replacement (unless it IS '?').
// Verified against @cantoo/pdf-lib: encodeText('秘').asString() === '3F'.
function isEncodableChar(
  font: { encodeText(text: string): { asString(): string } },
  ch: string,
): boolean {
  try {
    const hex = font.encodeText(ch).asString();
    return hex.length === 2 && hex !== '3F' ? true : ch === '?' && hex === '3F';
  } catch {
    return false;
  }
}

function canEncode(
  font: { encodeText(text: string): { asString(): string } },
  text: string,
): boolean {
  for (const ch of text) {
    if (!isEncodableChar(font, ch)) return false;
  }
  return true;
}

/** Drop characters the standard (WinAnsi) font cannot represent. */
function toWinAnsiFallback(
  font: { encodeText(text: string): { asString(): string } },
  text: string,
): string {
  let kept = '';
  for (const ch of text) {
    if (isEncodableChar(font, ch)) kept += ch;
  }
  return kept.replace(/\s+/g, ' ').trim();
}

interface Placement {
  x: number;
  y: number;
}

function placementsFor(
  page: PDFPage,
  layout: WatermarkLayout,
  rotationDeg: number,
  textWidth: number,
  fontSize: number,
): Placement[] {
  const { width, height } = page.getSize();
  if (layout === 'center') {
    return [{ x: width / 2 - textWidth / 2, y: height / 2 - fontSize / 3 }];
  }
  if (layout === 'tiled') {
    const stepX = Math.max(textWidth * 1.4, 120);
    const stepY = Math.max(fontSize * 6, 120);
    const out: Placement[] = [];
    for (let y = stepY / 2; y < height && out.length < MAX_TILES_PER_PAGE; y += stepY) {
      for (let x = 20; x < width && out.length < MAX_TILES_PER_PAGE; x += stepX) {
        out.push({ x, y });
      }
    }
    return out;
  }
  // Diagonal: start point is the page centre shifted back along the rotated
  // baseline by half the text width, so the stamp passes through the centre.
  const rad = (rotationDeg * Math.PI) / 180;
  return [
    {
      x: width / 2 - (textWidth / 2) * Math.cos(rad),
      y: height / 2 - (textWidth / 2) * Math.sin(rad) - fontSize / 3,
    },
  ];
}

/**
 * Add a text or image watermark to a PDF. The standard font is embedded
 * ONCE for the whole document (never per page). Non-WinAnsi text is routed
 * through the injected Canvas-PNG renderer when available (LocalPDF
 * pattern), else sanitised, else a clear error.
 */
export async function watermarkPdf(
  bytes: Uint8Array,
  options: WatermarkOptions,
): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  const pages = doc.getPages();
  const targets = new Set(options.pageIndices ?? pages.map((_, i) => i));
  const opacity = clamp01(options.opacity ?? 0.35);
  const fontSize = options.fontSize ?? 48;
  const layout: WatermarkLayout = options.layout ?? 'diagonal';
  const rotation = options.rotation ?? (layout === 'diagonal' ? -30 : 0);
  const [r, g, b] = parseHexColor(options.color, DEFAULT_COLOR);
  const pagesToStamp = pages.filter((_, i) => targets.has(i));

  const hasText = typeof options.text === 'string' && options.text.trim().length > 0;
  const hasImage = !!options.imageBytes && options.imageBytes.byteLength > 0;
  if (!hasText && !hasImage) {
    throw new FileBoundError(
      'WATERMARK_TEXT_UNSUPPORTED',
      'Enter watermark text or choose an image first.',
    );
  }

  if (hasImage) {
    const format = sniffImageFormat(options.imageBytes!);
    if (format === 'unknown') {
      throw new FileBoundError(
        'UNSUPPORTED_IMAGE',
        'That watermark image isn’t a PNG or JPEG. Convert it to PNG/JPG first.',
      );
    }
    const embedded =
      format === 'png'
        ? await doc.embedPng(options.imageBytes!)
        : await doc.embedJpg(options.imageBytes!);
    for (const page of pagesToStamp) {
      const { width, height } = page.getSize();
      const scale = Math.min(width / embedded.width, height / embedded.height, 0.8);
      const w = embedded.width * scale;
      const h = embedded.height * scale;
      page.drawImage(embedded, {
        x: (width - w) / 2,
        y: (height - h) / 2,
        width: w,
        height: h,
        opacity,
        rotate: degrees(rotation),
      });
    }
    return doc.save();
  }

  // Embed the standard font once for the whole document.
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const text = options.text!;
  let drawTextValue = text;
  let pngStamp: Uint8Array | null = null;

  if (!canEncode(font, text)) {
    if (options.renderTextToPng) {
      pngStamp = await options.renderTextToPng(text, {
        fontSize,
        colorHex: options.color ?? '#22505A',
      });
    }
    if (!pngStamp) {
      drawTextValue = toWinAnsiFallback(font, text);
      if (!drawTextValue) {
        throw new FileBoundError(
          'WATERMARK_TEXT_UNSUPPORTED',
          'That watermark text uses characters the built-in PDF font can’t print. Try Latin letters, or stamp the text as an image.',
        );
      }
    }
  }

  for (const page of pagesToStamp) {
    if (pngStamp) {
      const embedded = await doc.embedPng(pngStamp);
      const { width, height } = page.getSize();
      const scale = Math.min(1, (width * 0.8) / embedded.width);
      const w = embedded.width * scale;
      const h = embedded.height * scale;
      page.drawImage(embedded, {
        x: (width - w) / 2,
        y: (height - h) / 2,
        width: w,
        height: h,
        opacity,
        rotate: degrees(rotation),
      });
      continue;
    }
    const textWidth = font.widthOfTextAtSize(drawTextValue, fontSize);
    for (const p of placementsFor(page, layout, rotation, textWidth, fontSize)) {
      page.drawText(drawTextValue, {
        x: p.x,
        y: p.y,
        size: fontSize,
        font,
        color: rgb(r, g, b),
        opacity,
        rotate: degrees(rotation),
      });
    }
  }

  return doc.save();
}
