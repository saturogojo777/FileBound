import { describe, expect, it } from 'vitest';
import { watermarkPdf } from '../lib/watermark';
import { extractTextByPage } from '../lib/pdfjs';
import { canvasPng, makeTextPdf, TINY_JPEG } from './helpers';

const DOC = () =>
  makeTextPdf([
    { text: 'Body page one', width: 612, height: 792 },
    { text: 'Body page two', width: 612, height: 792 },
  ]);

describe('watermarkPdf — text', () => {
  it('stamps diagonal text on every page (extractable by PDF.js)', async () => {
    const out = await watermarkPdf(await DOC(), { text: 'CONFIDENTIAL', opacity: 0.4 });
    const pages = await extractTextByPage(out);
    expect(pages).toHaveLength(2);
    for (const pageText of pages) expect(pageText).toContain('CONFIDENTIAL');
  });

  it('tiles repeat the stamp and centre layout keeps body text', async () => {
    const tiled = await watermarkPdf(await DOC(), {
      text: 'DRAFT',
      layout: 'tiled',
      rotation: 0,
      fontSize: 24,
    });
    const [first] = await extractTextByPage(tiled);
    expect(first.match(/DRAFT/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(first).toContain('Body page one');

    const centred = await watermarkPdf(await DOC(), {
      text: 'CENTRED',
      layout: 'center',
      rotation: 0,
    });
    const [c] = await extractTextByPage(centred);
    expect(c).toContain('CENTRED');
  });

  it('can restrict stamping to selected pages', async () => {
    const out = await watermarkPdf(await DOC(), { text: 'ONLY1', pageIndices: [0] });
    const pages = await extractTextByPage(out);
    expect(pages[0]).toContain('ONLY1');
    expect(pages[1]).not.toContain('ONLY1');
  });
});

describe('watermarkPdf — non-WinAnsi text', () => {
  it('uses the injected PNG renderer when the font cannot encode the text', async () => {
    const png = canvasPng(400, 100, (ctx) => {
      ctx.fillStyle = '#22505A';
      ctx.fillRect(0, 0, 400, 100);
    });
    const out = await watermarkPdf(await DOC(), {
      text: '社外秘',
      renderTextToPng: async () => png,
    });
    const pages = await extractTextByPage(out);
    expect(pages[0]).toContain('Body page one');
  });

  it('sanitises to encodable text when no renderer is supplied', async () => {
    const out = await watermarkPdf(await DOC(), { text: '秘 SECRET 秘' });
    const [first] = await extractTextByPage(out);
    expect(first).toContain('SECRET');
  });

  it('fails clearly when nothing encodable remains', async () => {
    await expect(watermarkPdf(await DOC(), { text: '秘密' })).rejects.toThrow(
      /can’t print|Latin letters/,
    );
  });
});

describe('watermarkPdf — image + validation', () => {
  it('stamps a PNG/JPEG image', async () => {
    const png = canvasPng(120, 60, (ctx) => {
      ctx.fillStyle = '#A33B2E';
      ctx.fillRect(0, 0, 120, 60);
    });
    const out = await watermarkPdf(await DOC(), { imageBytes: png, opacity: 0.5 });
    const pages = await extractTextByPage(out);
    expect(pages[0]).toContain('Body page one');

    const outJpg = await watermarkPdf(await DOC(), { imageBytes: TINY_JPEG });
    expect((await extractTextByPage(outJpg))[0]).toContain('Body page one');
  });

  it('requires text or an image', async () => {
    await expect(watermarkPdf(await DOC(), {})).rejects.toThrow(/text or choose an image/);
    await expect(watermarkPdf(await DOC(), { text: '   ' })).rejects.toThrow(/text or choose/);
  });
});
