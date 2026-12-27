import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import {
  buildGhostscriptArgs,
  compressToTarget,
  compressWithGhostscript,
  pickSmaller,
  GS_QUALITY_INFO,
} from '../lib/compress';
import { protectPdf } from '../lib/security';
import { makeNoiseImagePdf, makeTextPdf, initGhostscriptNode } from './helpers';

const pageCount = async (bytes: Uint8Array) =>
  (
    await PDFDocument.load(bytes.slice(0), { ignoreEncryption: true, updateMetadata: false })
  ).getPageCount();

describe('buildGhostscriptArgs (pure)', () => {
  it('builds deterministic, shell-free argv per quality', () => {
    expect(buildGhostscriptArgs('screen', '/in.pdf', '/out.pdf')).toEqual([
      '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.5',
      '-dNOPAUSE',
      '-dBATCH',
      '-dQUIET',
      '-dPDFSETTINGS=/screen',
      '-sOutputFile=/out.pdf',
      '/in.pdf',
    ]);
    expect(buildGhostscriptArgs('printer', '/a', '/b')).toContain('-dPDFSETTINGS=/printer');
    expect(buildGhostscriptArgs('ebook')).toContain('-dPDFSETTINGS=/ebook');
  });

  it('documents all four ladder presets', () => {
    expect(Object.keys(GS_QUALITY_INFO)).toEqual(['screen', 'ebook', 'printer', 'prepress']);
  });
});

describe('compressWithGhostscript (real Ghostscript-WASM)', () => {
  it('shrinks a 2-page noise image PDF at /screen', async () => {
    const input = await makeNoiseImagePdf(2, 1700, 2200);
    const out = await compressWithGhostscript(input, 'screen', initGhostscriptNode);
    console.info(
      `[spike2-regression] ${input.length} -> ${out.length} B (${(((input.length - out.length) / input.length) * 100).toFixed(1)}% smaller)`,
    );
    expect(out.length).toBeLessThan(input.length * 0.4);
    expect(await pageCount(out)).toBe(2);
  }, 120_000);

  it('keeps the original when Ghostscript output is larger', async () => {
    const tiny = await makeTextPdf([{ text: 'small', width: 612, height: 792 }]);
    const out = await compressWithGhostscript(tiny, 'screen', initGhostscriptNode);
    const picked = pickSmaller(tiny, [{ bytes: out, engine: 'ghostscript' }]);
    // Stirling's rule: never ship something bigger than the original.
    expect(picked.bytes.byteLength).toBeLessThanOrEqual(tiny.byteLength);
    if (out.byteLength >= tiny.byteLength) {
      expect(picked.engine).toBe('original');
      expect(picked.bytes).toBe(tiny);
      expect(picked.savingsBytes).toBe(0);
    }
  }, 60_000);

  it('rejects password-protected input before invoking Ghostscript', async () => {
    const plain = await makeTextPdf([{ text: 'x', width: 612, height: 792 }]);
    const enc = await protectPdf(plain, { userPassword: 'open123' });
    await expect(
      compressWithGhostscript(enc, 'screen', async () => {
        throw new Error('factory must not be called for encrypted input');
      }),
    ).rejects.toThrow(/password-protected/);
  });
});

describe('onPage progress (real Ghostscript-WASM)', () => {
  it('reports every page during a preset run', async () => {
    const input = await makeNoiseImagePdf(3, 800, 1000);
    const pages: number[] = [];
    const out = await compressWithGhostscript(input, 'screen', initGhostscriptNode, {
      onPage: (p) => pages.push(p),
    });
    expect(out.byteLength).toBeGreaterThan(0);
    expect(pages).toEqual([1, 2, 3]);
  }, 120_000);

  it('reports pages during target-size ladder runs', async () => {
    const input = await makeNoiseImagePdf(2, 800, 1000);
    const pages: number[] = [];
    const res = await compressToTarget(input, 5 * 1024, initGhostscriptNode, {
      onPage: (p) => pages.push(p),
    });
    expect(res.attempts.length).toBeGreaterThan(0);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...pages)).toBe(2);
  }, 180_000);
});

describe('pickSmaller (pure)', () => {
  it('returns the smaller candidate and the original on ties', () => {
    const original = new Uint8Array(10);
    const smaller = new Uint8Array(5);
    const same = new Uint8Array(10);

    const win = pickSmaller(original, [{ bytes: smaller, engine: 'ghostscript' }]);
    expect(win.bytes).toBe(smaller);
    expect(win.engine).toBe('ghostscript');
    expect(win.savingsBytes).toBe(-5);

    const tie = pickSmaller(original, [{ bytes: same, engine: 'repack' }]);
    expect(tie.bytes).toBe(original);
    expect(tie.engine).toBe('original');
    expect(tie.savingsBytes).toBe(0);

    const none = pickSmaller(original, []);
    expect(none.bytes).toBe(original);
  });
});

describe('buildGhostscriptArgs (custom target rungs)', () => {
  it('builds explicit downsample + JPEG-quality argv for custom variants', () => {
    const args = buildGhostscriptArgs({ kind: 'custom', dpi: 45, jpegQuality: 28 });
    expect(args).toContain('-dPDFSETTINGS=/screen');
    expect(args).toContain('-dDownsampleColorImages=true');
    expect(args).toContain('-dColorImageResolution=45');
    expect(args).toContain('-dGrayImageResolution=45');
    expect(args).toContain('-dMonoImageResolution=180');
    expect(args).toContain('-dJPEGQ=28');
    expect(args).toContain('-sOutputFile=/output.pdf');
    expect(args[args.length - 1]).toBe('/input.pdf');
  });
});

describe('compressToTarget (real Ghostscript-WASM)', () => {
  it('reaches a generous target and stops at the first fitting rung', async () => {
    const input = await makeNoiseImagePdf(2, 1700, 2200);
    const target = Math.floor(input.length * 0.45);
    const res = await compressToTarget(input, target, initGhostscriptNode);
    expect(res.reached).toBe(true);
    expect(res.bytes.byteLength).toBeLessThanOrEqual(target);
    expect(res.engine).toBe('ghostscript');
    expect(res.attempts.length).toBeGreaterThanOrEqual(1);
    expect(await pageCount(res.bytes)).toBe(2);
  }, 180_000);

  it('reports reached=false with the smallest result when the target is impossible', async () => {
    const input = await makeNoiseImagePdf(2, 1700, 2200);
    const res = await compressToTarget(input, 5 * 1024, initGhostscriptNode);
    expect(res.reached).toBe(false);
    expect(res.bytes.byteLength).toBeGreaterThan(5 * 1024);
    expect(res.attempts.length).toBeGreaterThan(1);
    const smallestAttempt = Math.min(...res.attempts.map((a) => a.size));
    expect(res.bytes.byteLength).toBeLessThanOrEqual(smallestAttempt);
    expect(await pageCount(res.bytes)).toBe(2);
  }, 300_000);

  it('returns the original untouched when it already fits the target', async () => {
    const tiny = await makeTextPdf([{ text: 'small', width: 612, height: 792 }]);
    const res = await compressToTarget(tiny, 1024 * 1024, initGhostscriptNode);
    expect(res.reached).toBe(true);
    expect(res.engine).toBe('original');
    expect(res.bytes).toBe(tiny);
    expect(res.attempts).toEqual([]);
  }, 60_000);

  it('honours cancellation between rungs', async () => {
    const input = await makeNoiseImagePdf(1, 850, 1100);
    await expect(
      compressToTarget(input, 1024, initGhostscriptNode, { isCancelled: () => true }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
  }, 120_000);
});
