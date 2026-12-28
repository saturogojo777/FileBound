import { PDFDocument } from '@cantoo/pdf-lib';
import { FileBoundError } from './errors';

export interface ImageInput {
  bytes: Uint8Array;
  name?: string;
  /** Hint only — the lib sniffs the real format from magic bytes. */
  mimeType?: string;
}

export type ImagePageSize = 'A4' | 'Letter' | 'Fit';
export type ImageOrientation = 'auto' | 'portrait' | 'landscape';

export interface ImagesToPdfOptions {
  pageSize?: ImagePageSize;
  orientation?: ImageOrientation;
  margin?: number;
}

export const PAGE_DIMENSIONS: Record<Exclude<ImagePageSize, 'Fit'>, [number, number]> = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
};

export interface ImagePageLayout {
  pageWidth: number;
  pageHeight: number;
  drawX: number;
  drawY: number;
  drawWidth: number;
  drawHeight: number;
}

/** Compute how one image sits on its page (fit-inside the margins, centred). */
export function computeImagePageLayout(
  imageWidth: number,
  imageHeight: number,
  options: ImagesToPdfOptions = {},
): ImagePageLayout {
  if (!(imageWidth > 0) || !(imageHeight > 0)) {
    throw new FileBoundError('UNSUPPORTED_IMAGE', 'Image dimensions must be positive numbers.');
  }
  const pageSize = options.pageSize ?? 'A4';
  const orientation = options.orientation ?? 'auto';
  const rawMargin = options.margin ?? (pageSize === 'Fit' ? 0 : 24);
  const margin = Math.max(0, rawMargin);

  if (pageSize === 'Fit') {
    return {
      pageWidth: imageWidth + margin * 2,
      pageHeight: imageHeight + margin * 2,
      drawX: margin,
      drawY: margin,
      drawWidth: imageWidth,
      drawHeight: imageHeight,
    };
  }

  const [shortSide, longSide] = PAGE_DIMENSIONS[pageSize];
  const useLandscape =
    orientation === 'landscape' || (orientation === 'auto' && imageWidth > imageHeight);
  const pageWidth = useLandscape ? longSide : shortSide;
  const pageHeight = useLandscape ? shortSide : longSide;

  const maxMargin = Math.max(0, Math.min(pageWidth, pageHeight) / 2 - 1);
  const safeMargin = Math.min(margin, maxMargin);
  const availWidth = Math.max(1, pageWidth - safeMargin * 2);
  const availHeight = Math.max(1, pageHeight - safeMargin * 2);

  const scale = Math.min(availWidth / imageWidth, availHeight / imageHeight);
  const drawWidth = imageWidth * scale;
  const drawHeight = imageHeight * scale;

  return {
    pageWidth,
    pageHeight,
    drawX: (pageWidth - drawWidth) / 2,
    drawY: (pageHeight - drawHeight) / 2,
    drawWidth,
    drawHeight,
  };
}

export type SniffedImageFormat = 'png' | 'jpeg' | 'unknown';

/** Sniff PNG/JPEG from magic bytes (never trust the filename/MIME alone). */
export function sniffImageFormat(bytes: Uint8Array): SniffedImageFormat {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  return 'unknown';
}

/**
 * Convert PNG/JPEG images to a PDF (one image per page). Other formats
 * (WebP, HEIC, GIF, …) must be transcoded to PNG/JPEG by the caller first
 * (the browser UI does this with Canvas — see PLAN.md Phase 3).
 */
export async function imagesToPdf(
  images: ImageInput[],
  options: ImagesToPdfOptions = {},
): Promise<Uint8Array> {
  if (images.length === 0) {
    throw new FileBoundError(
      'UNSUPPORTED_IMAGE',
      'At least one image is required to create a PDF.',
    );
  }
  const pdfDoc = await PDFDocument.create();
  for (const image of images) {
    const label = image.name ? `“${image.name}”` : 'That image';
    if (image.bytes.byteLength === 0) {
      throw new FileBoundError('UNSUPPORTED_IMAGE', `${label} is empty.`);
    }
    const format = sniffImageFormat(image.bytes);
    let embedded;
    if (format === 'png') {
      embedded = await pdfDoc.embedPng(image.bytes);
    } else if (format === 'jpeg') {
      embedded = await pdfDoc.embedJpg(image.bytes);
    } else {
      throw new FileBoundError(
        'UNSUPPORTED_IMAGE',
        `${label} isn’t a PNG or JPEG this tool can embed directly. Convert it to PNG/JPG first.`,
      );
    }
    const layout = computeImagePageLayout(embedded.width, embedded.height, options);
    const page = pdfDoc.addPage([layout.pageWidth, layout.pageHeight]);
    page.drawImage(embedded, {
      x: layout.drawX,
      y: layout.drawY,
      width: layout.drawWidth,
      height: layout.drawHeight,
    });
  }
  return pdfDoc.save();
}
