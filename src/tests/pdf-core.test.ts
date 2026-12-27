import { describe, expect, it } from 'vitest';
import {
  mergePdfs,
  splitPdf,
  extractPages,
  deletePdfPages,
  rotatePdfPages,
  organizePdf,
  probePdf,
  reorderPdfPages,
  loadPdf,
  isImageOnlyPdf,
} from '../lib/pdf';
import {
  makeFormWrappedImagePdf,
  makeMixedPdf,
  makeNoiseImagePdf,
  makeTextPdf,
  pageShapes,
} from './helpers';

// Distinct widths identify pages after structural operations.
const SPEC = [
  { text: 'Page alpha', width: 300, height: 400 },
  { text: 'Page bravo', width: 400, height: 500 },
  { text: 'Page charlie', width: 500, height: 600 },
  { text: 'Page delta', width: 600, height: 700 },
];

describe('probePdf', () => {
  it('reports page count for a plain PDF', async () => {
    const bytes = await makeTextPdf(SPEC);
    const info = await probePdf(bytes);
    expect(info).toMatchObject({
      pageCount: 4,
      isEncrypted: false,
      needsPassword: false,
      isImageOnly: false,
    });
  });

  it('rejects non-PDF bytes with a friendly error', async () => {
    await expect(probePdf(new TextEncoder().encode('not a pdf at all'))).rejects.toThrow(
      /valid PDF|damaged/i,
    );
  });
});

describe('isImageOnlyPdf', () => {
  it('true for an image-only synthetic fixture (also via probePdf)', async () => {
    const bytes = await makeNoiseImagePdf(2, 400, 500);
    expect(isImageOnlyPdf(await loadPdf(bytes))).toBe(true);
    expect((await probePdf(bytes)).isImageOnly).toBe(true);
  });

  it('true when images are drawn through Form XObjects (challan-like)', async () => {
    const bytes = await makeFormWrappedImagePdf();
    expect(isImageOnlyPdf(await loadPdf(bytes))).toBe(true);
    expect((await probePdf(bytes)).isImageOnly).toBe(true);
  });

  it('false for a text PDF', async () => {
    const bytes = await makeTextPdf([{ text: 'real text', width: 612, height: 792 }]);
    expect(isImageOnlyPdf(await loadPdf(bytes))).toBe(false);
    expect((await probePdf(bytes)).isImageOnly).toBe(false);
  });

  it('false for a mixed image + text PDF', async () => {
    const bytes = await makeMixedPdf();
    expect(isImageOnlyPdf(await loadPdf(bytes))).toBe(false);
    expect((await probePdf(bytes)).isImageOnly).toBe(false);
  });
});

describe('mergePdfs', () => {
  it('merges in order, preserving page sizes', async () => {
    const a = await makeTextPdf(SPEC.slice(0, 2));
    const b = await makeTextPdf(SPEC.slice(2));
    const merged = await mergePdfs([a, b]);
    const shapes = await pageShapes(merged);
    expect(shapes.map((s) => s.width)).toEqual([300, 400, 500, 600]);
  });

  it('rejects an empty file list', async () => {
    await expect(mergePdfs([])).rejects.toThrow(/at least one PDF/);
  });
});

describe('split / extract / delete', () => {
  it('splits into range groups', async () => {
    const bytes = await makeTextPdf(SPEC);
    const parts = await splitPdf(bytes, [
      [0, 1],
      [2, 3],
    ]);
    expect(parts).toHaveLength(2);
    expect((await pageShapes(parts[0])).map((s) => s.width)).toEqual([300, 400]);
    expect((await pageShapes(parts[1])).map((s) => s.width)).toEqual([500, 600]);
  });

  it('extracts selected pages in the requested order', async () => {
    const bytes = await makeTextPdf(SPEC);
    const out = await extractPages(bytes, [3, 1]);
    expect((await pageShapes(out)).map((s) => s.width)).toEqual([600, 400]);
  });

  it('deletes pages and refuses to delete everything', async () => {
    const bytes = await makeTextPdf(SPEC);
    const out = await deletePdfPages(bytes, [1, 3]);
    expect((await pageShapes(out)).map((s) => s.width)).toEqual([300, 500]);
    await expect(deletePdfPages(bytes, [0, 1, 2, 3])).rejects.toThrow(/every page/);
  });
});

describe('rotate', () => {
  it('rotates individual pages by composing with existing rotation', async () => {
    const bytes = await makeTextPdf([
      { text: 'one', width: 300, height: 400, rotation: 90 },
      { text: 'two', width: 400, height: 500 },
    ]);
    const out = await rotatePdfPages(
      bytes,
      new Map([
        [0, 90],
        [1, 270],
      ]),
    );
    const shapes = await pageShapes(out);
    expect(shapes.map((s) => s.rotation)).toEqual([180, 270]);
  });
});

describe('organize (rotate & reorder combined)', () => {
  it('reorders, deletes and rotates in one pass', async () => {
    const bytes = await makeTextPdf(SPEC);
    const out = await organizePdf(bytes, {
      order: [2, 0, 1, 3],
      deleteIndices: [1],
      rotations: new Map([[2, 90]]),
    });
    const shapes = await pageShapes(out);
    expect(shapes.map((s) => s.width)).toEqual([500, 300, 600]);
    expect(shapes[0].rotation).toBe(90);
  });

  it('reorderPdfPages permutes pages', async () => {
    const bytes = await makeTextPdf(SPEC);
    const out = await reorderPdfPages(bytes, [3, 2, 1, 0]);
    expect((await pageShapes(out)).map((s) => s.width)).toEqual([600, 500, 400, 300]);
  });
});
