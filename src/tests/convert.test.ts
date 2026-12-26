import { describe, expect, it } from 'vitest';
import { computeImagePageLayout, imagesToPdf, sniffImageFormat } from '../lib/convert';
import { TINY_JPEG, canvasPng, pageShapes } from './helpers';

describe('computeImagePageLayout', () => {
  it('fits landscape images onto landscape A4 in auto orientation', () => {
    const l = computeImagePageLayout(1200, 800, {
      pageSize: 'A4',
      orientation: 'auto',
      margin: 24,
    });
    expect(l.pageWidth).toBeGreaterThan(l.pageHeight);
    expect(l.drawWidth).toBeLessThanOrEqual(l.pageWidth - 48 + 0.001);
    expect(l.drawX).toBeCloseTo((l.pageWidth - l.drawWidth) / 2, 1);
  });

  it('keeps portrait images portrait on Letter', () => {
    const l = computeImagePageLayout(800, 1200, { pageSize: 'Letter' });
    expect(l.pageWidth).toBe(612);
    expect(l.pageHeight).toBe(792);
  });

  it('Fit mode sizes the page to the image plus margins', () => {
    const l = computeImagePageLayout(100, 50, { pageSize: 'Fit', margin: 10 });
    expect(l).toMatchObject({ pageWidth: 120, pageHeight: 70, drawX: 10, drawY: 10 });
  });

  it('clamps absurd margins instead of producing negative space', () => {
    const l = computeImagePageLayout(100, 100, { margin: 100000 });
    expect(l.drawWidth).toBeGreaterThan(0);
    expect(l.drawHeight).toBeGreaterThan(0);
  });

  it('rejects non-positive dimensions', () => {
    expect(() => computeImagePageLayout(0, 100)).toThrow(/positive/);
  });
});

describe('sniffImageFormat + imagesToPdf', () => {
  const png = () =>
    canvasPng(200, 100, (ctx) => {
      ctx.fillStyle = '#22505A';
      ctx.fillRect(0, 0, 200, 100);
    });

  it('sniffs formats from magic bytes', () => {
    expect(sniffImageFormat(png())).toBe('png');
    expect(sniffImageFormat(TINY_JPEG)).toBe('jpeg');
    expect(sniffImageFormat(new TextEncoder().encode('GIF89a....'))).toBe('unknown');
  });

  it('builds a PDF with one fitted page per image', async () => {
    const bytes = await imagesToPdf([{ bytes: png() }, { bytes: TINY_JPEG }], { pageSize: 'A4' });
    const shapes = await pageShapes(bytes);
    expect(shapes).toHaveLength(2);
    expect(shapes[0].width).toBeCloseTo(841.89, 1); // landscape auto for 200x100
  });

  it('rejects unsupported formats with guidance', async () => {
    await expect(
      imagesToPdf([{ bytes: new TextEncoder().encode('GIF89a....'), name: 'anim.gif' }]),
    ).rejects.toThrow(/PNG or JPEG/);
    await expect(imagesToPdf([])).rejects.toThrow(/At least one image/);
  });
});
