import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import type { PDFPage } from '@cantoo/pdf-lib';
import { assessPdfStructure, loadPdf, probePdf, splitPdf, structureWarning } from '../lib/pdf';
import { canvasPng, makeTextPdf } from './helpers';

function noisePng(width: number, height: number): Uint8Array {
  return canvasPng(width, height, (ctx) => {
    const img = ctx.createImageData(width, height);
    img.data.set(randomBytes(img.data.length));
    ctx.putImageData(img, 0, 0);
  });
}

function resourcesOf(page: PDFPage): PDFDict {
  const res = page.node.lookupMaybe(PDFName.of('Resources'), PDFDict);
  if (!res) throw new Error('page has no Resources');
  return res;
}

function xobjectsOf(page: PDFPage): PDFDict {
  const xo = resourcesOf(page).lookupMaybe(PDFName.of('XObject'), PDFDict);
  if (!xo) throw new Error('page has no XObject resources');
  return xo;
}

describe('assessPdfStructure', () => {
  it('reports no issues for a structurally sound PDF', async () => {
    const bytes = await makeTextPdf([{ text: 'sound' }]);
    expect(assessPdfStructure(bytes)).toEqual([]);
    expect(structureWarning(bytes)).toBeUndefined();
  });

  it('ignores trailing junk after %%EOF (valid writers differ)', async () => {
    const good = await makeTextPdf([{ text: 'sound' }]);
    const junk = new TextEncoder().encode('TRAILING-JUNK'.repeat(20));
    const bytes = new Uint8Array([...good, ...junk]);
    expect(assessPdfStructure(bytes)).toEqual([]);
  });

  it('flags a truncated file (no EOF marker, dangling startxref)', async () => {
    const full = await makeTextPdf([
      { text: 'P1' },
      { text: 'P2' },
      { text: 'P3' },
      { text: 'P4' },
      { text: 'P5' },
      { text: 'P6' },
    ]);
    const truncated = full.slice(0, Math.floor(full.length * 0.3));
    const issues = assessPdfStructure(truncated);
    expect(issues.length).toBeGreaterThan(0);
    expect(structureWarning(truncated)).toContain('damaged');
  });

  it('probePdf surfaces the warning instead of silently dropping pages', async () => {
    const full = await makeTextPdf([
      { text: 'P1' },
      { text: 'P2' },
      { text: 'P3' },
      { text: 'P4' },
      { text: 'P5' },
      { text: 'P6' },
    ]);
    const truncated = full.slice(0, Math.floor(full.length * 0.3));
    const info = await probePdf(truncated);
    // pdf-lib's tolerant parser recovers only some pages (2 of 6 in the
    // 2026-12-26 bench) — the point is the user is told, not trapped.
    expect(info.pageCount).not.toBeNull();
    expect(info.pageCount as number).toBeLessThan(6);
    expect(info.warning).toContain('damaged');
  });

  it('probePdf leaves warning undefined for sound files', async () => {
    const bytes = await makeTextPdf([{ text: 'sound' }]);
    const info = await probePdf(bytes);
    expect(info.warning).toBeUndefined();
    expect(info.pageCount).toBe(1);
  });
});

describe('split pruning (shared /Resources)', () => {
  it('drops images used only by other pages from split parts', async () => {
    // Donor shaped like many real producers: ONE shared /Resources dict
    // listing every page's (distinct, incompressible) image, while each
    // page's content stream references only its own.
    const doc = await PDFDocument.create();
    const pages: PDFPage[] = [];
    for (let i = 0; i < 3; i += 1) {
      const embedded = await doc.embedPng(noisePng(850, 1100));
      const page = doc.addPage([612, 792]);
      page.drawImage(embedded, { x: 0, y: 0, width: 612, height: 792 });
      pages.push(page);
    }
    // Merge all XObject entries into page 0's dict and share that single
    // Resources object across all three leaves.
    const sharedXObjects = xobjectsOf(pages[0]);
    for (const page of pages.slice(1)) {
      for (const key of xobjectsOf(page).keys()) {
        const value = xobjectsOf(page).get(key);
        if (value) sharedXObjects.set(key, value);
      }
    }
    const sharedResources = pages[0].node.get(PDFName.of('Resources'));
    if (!sharedResources) throw new Error('page 0 has no Resources entry to share');
    for (const page of pages.slice(1)) {
      page.node.set(PDFName.of('Resources'), sharedResources);
    }
    const source = await doc.save();

    const parts = await splitPdf(source, [[0], [2]]);
    expect(parts).toHaveLength(2);
    // Each single-page part must now be far below the 3-image source:
    // before pruning, the shared dict kept all three images alive in
    // every part (parts measured ~the full source size).
    expect(parts[0].byteLength).toBeLessThan(source.byteLength * 0.55);
    expect(parts[1].byteLength).toBeLessThan(source.byteLength * 0.55);

    // The kept image is the right one: exactly one XObject remains and
    // the part still loads with its page.
    const part0 = await loadPdf(parts[0]);
    expect(part0.getPageCount()).toBe(1);
    expect(xobjectsOf(part0.getPage(0)).keys()).toHaveLength(1);
    const part1 = await loadPdf(parts[1]);
    expect(part1.getPageCount()).toBe(1);
    expect(xobjectsOf(part1.getPage(0)).keys()).toHaveLength(1);
  }, 120_000);
});
