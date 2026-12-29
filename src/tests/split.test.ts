import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { loadPdf, splitPdf } from '../lib/pdf';
import { splitPdfWithQpdf } from '../lib/qpdf-split';
import { groupsFromEveryN } from '../lib/ranges';
import { canvasPng } from './helpers';

/**
 * BUG-14 regression: pdf-lib copyPages used to drag the whole source
 * object graph into every part, so splitting out pages that never
 * drew a huge shared image still produced parts nearly as large as
 * the source. These fixtures put a big incompressible image on page
 * 1 only; parts without that page must stay small.
 */
async function makeSourceWithBigFirstPage(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const png = canvasPng(600, 800, (ctx) => {
    const imageData = ctx.createImageData(600, 800);
    imageData.data.set(randomBytes(600 * 800 * 4));
    ctx.putImageData(imageData, 0, 0);
  });
  const img = await doc.embedPng(png);
  for (let p = 0; p < 4; p++) {
    const page = doc.addPage([300, 400]);
    if (p === 0) page.drawImage(img, { x: 0, y: 0, width: 300, height: 400 });
  }
  return doc.save();
}

async function pageCounts(parts: Uint8Array[]): Promise<number[]> {
  const counts: number[] = [];
  for (const part of parts) counts.push((await loadPdf(part)).getPageCount());
  return counts;
}

describe('splitPdf (qpdf path + integrity)', () => {
  it('keeps the big image out of parts that never drew it', async () => {
    const src = await makeSourceWithBigFirstPage();
    const parts = await splitPdf(src, [[0], [1, 2, 3]]);
    expect(await pageCounts(parts)).toEqual([1, 3]);
    // Page 1 legitimately carries the image; pages 2-4 must not.
    expect(parts[0].byteLength).toBeGreaterThan(500_000);
    expect(parts[1].byteLength).toBeLessThan(parts[0].byteLength / 4);
    expect(parts[1].byteLength).toBeLessThan(200_000);
  }, 60_000);

  it('runs the qpdf splitter directly in this environment', async () => {
    const src = await makeSourceWithBigFirstPage();
    const parts = await splitPdfWithQpdf(src, [[0], [1, 2, 3]], { pageCount: 4 });
    expect(parts).not.toBeNull();
    expect(await pageCounts(parts ?? [])).toEqual([1, 3]);
    expect(parts?.[1].byteLength ?? Infinity).toBeLessThan(200_000);
  }, 60_000);

  it('every-page split yields one verified page per part', async () => {
    const src = await makeSourceWithBigFirstPage();
    const parts = await splitPdf(src, [[0], [1], [2], [3]]);
    expect(parts).toHaveLength(4);
    expect(await pageCounts(parts)).toEqual([1, 1, 1, 1]);
    expect(parts[1].byteLength).toBeLessThan(200_000);
    expect(parts[2].byteLength).toBeLessThan(200_000);
    expect(parts[3].byteLength).toBeLessThan(200_000);
  }, 60_000);

  it('chunked split covers every page exactly once', async () => {
    const src = await makeSourceWithBigFirstPage();
    const parts = await splitPdf(src, groupsFromEveryN(4, 3));
    expect(await pageCounts(parts)).toEqual([3, 1]);
    const total = (await pageCounts(parts)).reduce((a, b) => a + b, 0);
    expect(total).toBe(4);
  }, 60_000);

  it('rejects out-of-range page indices before writing anything', async () => {
    const src = await makeSourceWithBigFirstPage();
    await expect(splitPdf(src, [[0], [9]])).rejects.toThrow(/between 1 and 4/);
    // Sanity: the source itself really has four pages.
    expect((await PDFDocument.load(src)).getPageCount()).toBe(4);
  });
});
