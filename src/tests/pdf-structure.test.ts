import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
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

describe('split pruning with annotations/links', () => {
  function annotsOf(page: PDFPage): PDFDict[] {
    const arr = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!arr) return [];
    const ctx = page.node.context;
    return arr.asArray().map((item) => {
      const resolved = ctx.lookup(item as never);
      if (!(resolved instanceof PDFDict)) throw new Error('annotation is not a dict');
      return resolved;
    });
  }

  function linkUri(annot: PDFDict): string | undefined {
    const action = annot.lookupMaybe(PDFName.of('A'), PDFDict);
    return action?.lookupMaybe(PDFName.of('URI'), PDFString)?.decodeText();
  }

  it('prunes other pages images but keeps the annotation appearance image and link', async () => {
    // Shared-/Resources donor (as in the split-pruning test above) PLUS:
    // page 0 carries a Link annotation whose appearance stream draws a
    // fourth image (/ApImg) found ONLY through the annotation; page 2
    // carries a plain Link (no appearance stream). Pruning must keep
    // both annotations intact while dropping unused images.
    const doc = await PDFDocument.create();
    const pages: PDFPage[] = [];
    for (let i = 0; i < 3; i += 1) {
      const embedded = await doc.embedPng(noisePng(850, 1100));
      const page = doc.addPage([612, 792]);
      page.drawImage(embedded, { x: 0, y: 0, width: 612, height: 792 });
      pages.push(page);
    }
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

    // Appearance-stream-only image, registered in the shared dict.
    const apImage = await doc.embedPng(noisePng(850, 1100));
    sharedXObjects.set(PDFName.of('ApImg'), apImage.ref);
    const apStreamRef = doc.context.flateStream('q 200 0 0 50 0 0 cm /ApImg Do Q');
    const apStream = doc.context.lookup(apStreamRef);
    if (!apStream || typeof apStream !== 'object' || !('dict' in apStream)) {
      throw new Error('appearance stream not found');
    }
    const apDict = (apStream as { dict: PDFDict }).dict;
    apDict.set(PDFName.of('Type'), PDFName.of('XObject'));
    apDict.set(PDFName.of('Subtype'), PDFName.of('Form'));
    apDict.set(PDFName.of('BBox'), doc.context.obj([0, 0, 200, 50]));
    apDict.set(PDFName.of('Resources'), sharedResources);

    const annotWithAp = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [0, 700, 200, 750],
        Border: [0, 0, 0],
        A: (() => {
          const a = doc.context.obj({});
          a.set(PDFName.of('S'), PDFName.of('URI'));
          a.set(PDFName.of('URI'), PDFString.of('https://example.org/filebound'));
          return a;
        })(),
        AP: { N: apStreamRef },
      }),
    );
    pages[0].node.set(PDFName.of('Annots'), doc.context.obj([annotWithAp]));

    const annotPlain = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [0, 700, 200, 750],
        Border: [0, 0, 0],
        A: (() => {
          const a = doc.context.obj({});
          a.set(PDFName.of('S'), PDFName.of('URI'));
          a.set(PDFName.of('URI'), PDFString.of('https://example.org/other'));
          return a;
        })(),
      }),
    );
    pages[2].node.set(PDFName.of('Annots'), doc.context.obj([annotPlain]));

    const source = await doc.save();
    const parts = await splitPdf(source, [[0], [2]]);
    expect(parts).toHaveLength(2);

    // Page 0 part: content image + /ApImg kept, other pages' images
    // dropped; annotation and its link survive intact.
    const part0 = await loadPdf(parts[0]);
    expect(part0.getPageCount()).toBe(1);
    const page0 = part0.getPage(0);
    const annots0 = annotsOf(page0);
    expect(annots0).toHaveLength(1);
    expect(linkUri(annots0[0])).toBe('https://example.org/filebound');
    const keys0 = xobjectsOf(page0)
      .keys()
      .map((k) => k.toString());
    expect(keys0).toContain('/ApImg');
    expect(keys0).toHaveLength(2);
    expect(parts[0].byteLength).toBeLessThan(source.byteLength * 0.6);

    // Page 2 part: plain link (no AP) — only its own image remains.
    const part2 = await loadPdf(parts[1]);
    expect(part2.getPageCount()).toBe(1);
    const annots2 = annotsOf(part2.getPage(0));
    expect(annots2).toHaveLength(1);
    expect(linkUri(annots2[0])).toBe('https://example.org/other');
    expect(xobjectsOf(part2.getPage(0)).keys()).toHaveLength(1);
    expect(parts[1].byteLength).toBeLessThan(source.byteLength * 0.45);
  }, 120_000);
});
