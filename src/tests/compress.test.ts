import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import {
  buildGhostscriptArgs,
  compressToTarget,
  compressWithGhostscript,
  pickSmaller,
  effectiveDpi,
  isBorderlineScreenRung,
  ladderFor,
  needsScannedWarning,
  variantLabel,
  GS_QUALITY_INFO,
  IMAGE_ONLY_TARGET_LADDER,
  SCANNED_WARNING_TEXT,
  SCREEN_SCANNED_NOTE,
  TARGET_LADDER,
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

describe('ladderFor + scanned-warning helpers (pure)', () => {
  it('keeps the standard ladder unchanged for text PDFs', () => {
    expect(ladderFor(false)).toBe(TARGET_LADDER);
    expect(ladderFor(false)[0]).toEqual({ kind: 'preset', quality: 'ebook' });
    expect(ladderFor(false).some((v) => v.kind === 'custom' && v.dpi === 200)).toBe(false);
  });

  it('puts the 200 dpi rung first only for image-only files', () => {
    const ladder = ladderFor(true);
    expect(ladder).toBe(IMAGE_ONLY_TARGET_LADDER);
    expect(ladder[0]).toEqual({ kind: 'custom', dpi: 200, jpegQuality: 70 });
    expect(ladder.slice(1)).toEqual(TARGET_LADDER);
    expect(ladder.map(effectiveDpi)).toEqual([200, 150, 72, 60, 45, 32, 24]);
  });

  it('warns only for image-only files at Screen rung or lower', () => {
    // 200 dpi and eBook results never warn; Screen and below do.
    expect(needsScannedWarning(true, 200)).toBe(false);
    expect(needsScannedWarning(true, 150)).toBe(false);
    expect(needsScannedWarning(true, 72)).toBe(true);
    expect(needsScannedWarning(true, 60)).toBe(true);
    expect(needsScannedWarning(true, 24)).toBe(true);
    // Text PDFs never warn, at any rung.
    expect(needsScannedWarning(false, 72)).toBe(false);
    expect(needsScannedWarning(false, 24)).toBe(false);
  });

  it('labels Screen borderline (usable) only for scanned documents', () => {
    expect(isBorderlineScreenRung(true, 72)).toBe(true);
    expect(isBorderlineScreenRung(true, 60)).toBe(false);
    expect(isBorderlineScreenRung(false, 72)).toBe(false);
    expect(SCREEN_SCANNED_NOTE).toBe('borderline, usable');
    expect(SCANNED_WARNING_TEXT).toBe(
      'This is a scanned document. Text may become hard to read at this size.',
    );
  });
});

describe('onRung progress + full sequential ladder (real Ghostscript-WASM)', () => {
  it('reports rung 0 (200 dpi for scans) and stops when the first rung reaches', async () => {
    // Noise-image input is image-only, so the ladder starts at 200 dpi.
    // A 4 MB target is below the input size (no early return) but above
    // the first rung's output.
    const input = await makeNoiseImagePdf(2, 1150, 1150);
    const rungs: { index: number; total: number; label: string; scannedWarning: boolean }[] = [];
    const res = await compressToTarget(input, 4 * 1024 * 1024, initGhostscriptNode, {
      onRung: (r) => rungs.push(r),
    });
    expect(res.reached).toBe(true);
    expect(res.isImageOnly).toBe(true);
    expect(rungs).toEqual([
      {
        index: 0,
        total: 7,
        label: '200 dpi \u00b7 JPEG 70',
        dpi: 200,
        isImageOnly: true,
        scannedWarning: false,
      },
    ]);
    expect(res.attempts).toHaveLength(1);
  }, 180_000);

  it('attempts every rung in order for a very small target (no jump)', async () => {
    const input = await makeNoiseImagePdf(2, 512, 512);
    const rungs: number[] = [];
    const res = await compressToTarget(input, 5 * 1024, initGhostscriptNode, {
      onRung: (r) => rungs.push(r.index),
    });
    expect(res.reached).toBe(false);
    expect(res.isImageOnly).toBe(true);
    // Full image-only ladder, strictly in order — no rung skipped.
    expect(rungs).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(res.attempts.map((a) => a.label)).toEqual(ladderFor(true).map(variantLabel));
    expect(res.attempts.map((a) => a.dpi)).toEqual([200, 150, 72, 60, 45, 32, 24]);
  }, 300_000);

  it('scanned warning fires only from the Screen rung down', async () => {
    const input = await makeNoiseImagePdf(2, 512, 512);
    const warnings: boolean[] = [];
    const res = await compressToTarget(input, 5 * 1024, initGhostscriptNode, {
      onRung: (r) => warnings.push(r.scannedWarning),
    });
    expect(res.isImageOnly).toBe(true);
    // 200 dpi + eBook: no warning. Screen and every rung below: warning.
    expect(warnings).toEqual([false, false, true, true, true, true, true]);
  }, 300_000);

  it('text PDFs keep the eBook-first ladder and never warn', async () => {
    const input = await makeTextPdf([{ text: 'ladder text', width: 612, height: 792 }]);
    const rungs: { index: number; total: number; label: string; scannedWarning: boolean }[] = [];
    const res = await compressToTarget(input, 100, initGhostscriptNode, {
      onRung: (r) => rungs.push(r),
    });
    expect(res.reached).toBe(false);
    expect(res.isImageOnly).toBe(false);
    expect(rungs.map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(rungs[0]).toMatchObject({ total: 6, label: 'eBook \u00b7 150 dpi' });
    expect(rungs.every((r) => r.scannedWarning === false)).toBe(true);
    expect(res.attempts.map((a) => a.label)).toEqual(ladderFor(false).map(variantLabel));
  }, 300_000);
});
