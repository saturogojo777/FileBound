import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import {
  buildGhostscriptArgs,
  buildImagePdfChunked,
  compressImageOnlyToTarget,
  compressPreset,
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
  pickSamplePages,
  estimateFullSize,
  chooseRungIndex,
  defaultTargetBytes,
} from '../lib/compress';
import type {
  ChunkProcessorFactory,
  GsModuleLike,
  ImageOnlyRenderer,
  ImageOnlyRendererFactory,
} from '../lib/compress';
import { protectPdf } from '../lib/security';
import {
  canvasPng,
  makeFakeJpeg,
  makeNoiseImagePdf,
  makeTextPdf,
  initGhostscriptNode,
} from './helpers';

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

describe('sampling helpers (pure)', () => {
  it('pickSamplePages returns all pages when there are few', () => {
    expect(pickSamplePages(3)).toEqual([0, 1, 2]);
    expect(pickSamplePages(5)).toEqual([0, 1, 2, 3, 4]);
    expect(pickSamplePages(0)).toEqual([]);
  });

  it('pickSamplePages spreads evenly including first and last page', () => {
    expect(pickSamplePages(9)).toEqual([0, 2, 4, 6, 8]);
    const picks = pickSamplePages(347);
    expect(picks).toHaveLength(5);
    expect(picks[0]).toBe(0);
    expect(picks[picks.length - 1]).toBe(346);
    expect(new Set(picks).size).toBe(5);
  });

  it('estimateFullSize scales linearly with pages', () => {
    expect(estimateFullSize(1000, 5, 10)).toBe(2000);
    expect(estimateFullSize(1000, 5, 5)).toBe(1000);
    expect(estimateFullSize(333, 5, 12)).toBe(Math.ceil((333 / 5) * 12));
    expect(estimateFullSize(1000, 0, 10)).toBe(Number.POSITIVE_INFINITY);
  });

  it('chooseRungIndex picks the first fitting rung, else the last', () => {
    const estimates = [900, 500, 200, 80];
    expect(chooseRungIndex(estimates, 1000)).toBe(0);
    expect(chooseRungIndex(estimates, 500)).toBe(1);
    expect(chooseRungIndex(estimates, 199)).toBe(3);
    expect(chooseRungIndex(estimates, 10)).toBe(3);
  });

  it('defaultTargetBytes is half the (per-file) input size', () => {
    expect(defaultTargetBytes(1000, 1)).toBe(500);
    expect(defaultTargetBytes(1000, 2)).toBe(250);
    expect(defaultTargetBytes(999, 1)).toBe(499);
    expect(defaultTargetBytes(1, 1)).toBe(1);
  });
});

describe('compressToTarget sampling (real Ghostscript-WASM)', () => {
  it('estimates from a 5-page sample on documents over 8 pages', async () => {
    // Measured on this fixture: 200/150 dpi rungs grow the file, Screen
    // (72 dpi) lands at ~57% of input, 60 dpi at ~40%. A 60% target is
    // therefore reached at the Screen or 60 dpi rung — and sampling
    // should jump straight there (one full pass) instead of walking
    // the whole ladder.
    const input = await makeNoiseImagePdf(10, 1200, 1200);
    const target = Math.floor(input.byteLength * 0.6);
    const samples: { samplePages: number; totalPages: number }[] = [];
    const events: string[] = [];
    const res = await compressToTarget(input, target, initGhostscriptNode, {
      onSample: (info) => {
        samples.push(info);
        events.push('sample');
      },
      onRung: (r) => events.push(`rung:${r.index}`),
    });
    expect(samples).toEqual([{ samplePages: 5, totalPages: 10 }]);
    expect(events[0]).toBe('sample');
    expect(res.reached).toBe(true);
    expect(res.bytes.byteLength).toBeLessThanOrEqual(target);
    expect(res.attempts).toHaveLength(1);
    expect([72, 60]).toContain(res.attempts[0].dpi);
    expect(await pageCount(res.bytes)).toBe(10);
  }, 300_000);
});

/* ---------------- scanned-document fast path (fake renderer) ---------------- */

function fakeRendererFactory(config: {
  pageCount: number;
  widthPt?: number;
  heightPt?: number;
  jpegBytesFor: (index: number, dpi: number, jpegQuality: number) => number;
  onDestroy?: () => void;
}): ImageOnlyRendererFactory {
  return async (): Promise<ImageOnlyRenderer> => ({
    pageCount: config.pageCount,
    async renderPage(index, dpi, jpegQuality) {
      return {
        jpeg: makeFakeJpeg(100, 140, config.jpegBytesFor(index, dpi, jpegQuality)),
        widthPt: config.widthPt ?? 612,
        heightPt: config.heightPt ?? 792,
      };
    },
    destroy() {
      config.onDestroy?.();
    },
  });
}

describe('compressImageOnlyToTarget (fake renderer)', () => {
  it('stops at the first rung that fits and destroys the renderer', async () => {
    let destroyed = false;
    const res = await compressImageOnlyToTarget(
      new Uint8Array(1_000_000),
      200_000,
      fakeRendererFactory({
        pageCount: 3,
        jpegBytesFor: () => 20_000,
        onDestroy: () => {
          destroyed = true;
        },
      }),
    );
    expect(res.reached).toBe(true);
    expect(res.engine).toBe('image');
    expect(res.attempts).toHaveLength(1);
    expect(res.attempts[0].label).toBe('200 dpi · JPEG 70');
    expect(await pageCount(res.bytes)).toBe(3);
    const doc = await PDFDocument.load(res.bytes.slice(0), { updateMetadata: false });
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(destroyed).toBe(true);
  });

  it('walks rungs in order until one fits, reporting page progress', async () => {
    const pages: number[] = [];
    const res = await compressImageOnlyToTarget(
      new Uint8Array(1_000_000),
      250_000,
      fakeRendererFactory({
        pageCount: 3,
        jpegBytesFor: (_i, dpi, jpegQuality) =>
          Math.round(90_000 * (dpi / 150) * (jpegQuality / 75)),
      }),
      { onPage: (p) => pages.push(p) },
    );
    expect(res.reached).toBe(true);
    expect(res.engine).toBe('image');
    expect(res.attempts.map((a) => a.label)).toEqual([
      '200 dpi · JPEG 70',
      'eBook · 150 dpi',
      'Screen · 72 dpi',
    ]);
    // Three full builds × 3 pages of real progress events.
    expect(pages).toEqual([1, 2, 3, 1, 2, 3, 1, 2, 3]);
    expect(await pageCount(res.bytes)).toBe(3);
  });

  it('returns the smallest attempt with reached=false when nothing fits', async () => {
    const res = await compressImageOnlyToTarget(
      new Uint8Array(100_000),
      1_000,
      fakeRendererFactory({
        pageCount: 2,
        jpegBytesFor: (_i, dpi, jpegQuality) =>
          Math.round(5_000 * (dpi / 150) * (jpegQuality / 75)),
      }),
    );
    expect(res.reached).toBe(false);
    expect(res.engine).toBe('image');
    expect(res.attempts.map((a) => a.dpi)).toEqual([200, 150, 72, 60, 45, 32, 24]);
    expect(res.bytes.byteLength).toBeLessThan(100_000);
    expect(await pageCount(res.bytes)).toBe(2);
  });

  it('propagates cancellation mid-build and still destroys the renderer', async () => {
    let destroyed = false;
    let checks = 0;
    await expect(
      compressImageOnlyToTarget(
        new Uint8Array(1_000_000),
        10_000_000,
        fakeRendererFactory({
          pageCount: 3,
          jpegBytesFor: () => 20_000,
          onDestroy: () => {
            destroyed = true;
          },
        }),
        { isCancelled: () => (checks += 1) > 1 },
      ),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(destroyed).toBe(true);
  });
});

describe('compressToTarget fast path (fake renderer, image-only input)', () => {
  it('uses the fast path and never initialises Ghostscript', async () => {
    const input = await makeNoiseImagePdf(3, 800, 800);
    let gsCalled = false;
    const pages: number[] = [];
    const res = await compressToTarget(
      input,
      input.byteLength - 1,
      async () => {
        gsCalled = true;
        throw new Error('Ghostscript must not be initialised');
      },
      {
        imageOnlyRenderer: fakeRendererFactory({
          pageCount: 3,
          jpegBytesFor: () => 10_000,
        }),
        onPage: (p) => pages.push(p),
      },
    );
    expect(gsCalled).toBe(false);
    expect(res.engine).toBe('image');
    expect(res.reached).toBe(true);
    expect(pages).toEqual([1, 2, 3]);
    expect(await pageCount(res.bytes)).toBe(3);
  }, 120_000);

  it('falls back to Ghostscript when the renderer cannot be created', async () => {
    const input = await makeNoiseImagePdf(3, 800, 800);
    const { initGs, calls, outputs } = makeFakeGs();
    outputs.set('200:70:3', await paddedBlankPdf(3, 5_000));
    const res = await compressToTarget(input, input.byteLength - 1, initGs, {
      imageOnlyRenderer: async () => {
        throw new Error('OffscreenCanvas unavailable');
      },
    });
    expect(res.engine).toBe('ghostscript');
    expect(res.reached).toBe(true);
    expect(calls).toEqual(['200:70:3']);
  }, 120_000);

  it('preset fast path returns image-engine bytes without Ghostscript', async () => {
    const input = await makeNoiseImagePdf(2, 800, 800);
    let gsCalled = false;
    const res = await compressPreset(
      input,
      'ebook',
      async () => {
        gsCalled = true;
        throw new Error('Ghostscript must not be initialised');
      },
      {
        imageOnlyRenderer: fakeRendererFactory({
          pageCount: 2,
          jpegBytesFor: () => 15_000,
        }),
      },
    );
    expect(gsCalled).toBe(false);
    expect(res.engine).toBe('image');
    expect(await pageCount(res.bytes)).toBe(2);
  }, 120_000);
});

/* ---------------- fake Ghostscript (sampling behaviour) ---------------- */

/** Blank-page PDF padded (comment bytes before %%EOF) to an exact size. */
async function paddedBlankPdf(pages: number, sizeBytes: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([200, 200]);
  let bytes = await doc.save({ useObjectStreams: false });
  if (bytes.byteLength < sizeBytes) {
    let eofAt = -1;
    for (let i = bytes.byteLength - 5; i >= 0; i -= 1) {
      if (
        bytes[i] === 0x25 &&
        bytes[i + 1] === 0x25 &&
        bytes[i + 2] === 0x45 &&
        bytes[i + 3] === 0x4f &&
        bytes[i + 4] === 0x46
      ) {
        eofAt = i;
        break;
      }
    }
    const padLen = sizeBytes - bytes.byteLength;
    const pad = new Uint8Array(padLen).fill(0x25);
    pad[padLen - 1] = 0x0a;
    const out = new Uint8Array(bytes.byteLength + padLen);
    out.set(bytes.subarray(0, eofAt));
    out.set(pad, eofAt);
    out.set(bytes.subarray(eofAt), eofAt + padLen);
    bytes = out;
  }
  return bytes;
}

function countPagesInBytes(bytes: Uint8Array): number {
  const text = new TextDecoder('iso-8859-1').decode(bytes);
  return (text.match(/\/Type\s*\/Page(?![\w])/g) ?? []).length;
}

function fakeRungKey(args: string[]): string {
  const dpi = args.find((a) => a.startsWith('-dColorImageResolution='));
  if (dpi) {
    const q = args.find((a) => a.startsWith('-dJPEGQ='))?.split('=')[1];
    return `${dpi.split('=')[1]}:${q}`;
  }
  return (
    args.find((a) => a.startsWith('-dPDFSETTINGS=/'))?.slice('-dPDFSETTINGS=/'.length) ?? 'unknown'
  );
}

function makeFakeGs() {
  const calls: string[] = [];
  const outputs = new Map<string, Uint8Array>();
  let stored: Uint8Array = new Uint8Array();
  let current: Uint8Array | null = null;
  const initGs = async (): Promise<GsModuleLike> => ({
    FS: {
      writeFile(_path: string, data: Uint8Array) {
        stored = data;
      },
      readFile() {
        return current ?? stored;
      },
    },
    callMain(args: string[]) {
      const key = `${fakeRungKey(args)}:${countPagesInBytes(stored)}`;
      calls.push(key);
      current = outputs.get(key) ?? null;
      if (!current) throw new Error(`fake GS: no canned output for ${key}`);
    },
  });
  return { initGs, calls, outputs };
}

describe('compressToTarget sampling with fake Ghostscript', () => {
  const tenPageText = () =>
    makeTextPdf(Array.from({ length: 10 }, () => ({ text: 'x', width: 612, height: 792 })));

  it('stops sampling at the first rung predicted to fit (early exit)', async () => {
    const input = await tenPageText();
    const target = input.byteLength - 500;
    const { initGs, calls, outputs } = makeFakeGs();
    // Sample = 5 pages; estimate = size/5*10. ebook sample at target/4
    // estimates to target/2 <= target, so only it + one full pass run.
    outputs.set('ebook:5', await paddedBlankPdf(5, Math.floor(target / 4)));
    outputs.set('ebook:10', await paddedBlankPdf(10, Math.floor(target / 2)));
    const samples: { samplePages: number; totalPages: number }[] = [];
    const res = await compressToTarget(input, target, initGs, {
      onSample: (info) => samples.push(info),
    });
    expect(samples).toEqual([{ samplePages: 5, totalPages: 10 }]);
    expect(calls).toEqual(['ebook:5', 'ebook:10']);
    expect(res.attempts).toHaveLength(1);
    expect(res.attempts[0].label).toBe('eBook · 150 dpi');
    expect(res.reached).toBe(true);
    expect(res.engine).toBe('ghostscript');
  });

  it('samples every rung when none fits, then walks from the last rung', async () => {
    const input = await tenPageText();
    const { initGs, calls, outputs } = makeFakeGs();
    for (const key of ['ebook', 'screen', '60:40', '45:28', '32:18', '24:12']) {
      outputs.set(`${key}:5`, await paddedBlankPdf(5, 4_000));
    }
    outputs.set('24:12:10', await paddedBlankPdf(10, 4_000));
    const res = await compressToTarget(input, 500, initGs, {});
    expect(calls).toEqual([
      'ebook:5',
      'screen:5',
      '60:40:5',
      '45:28:5',
      '32:18:5',
      '24:12:5',
      '24:12:10',
    ]);
    expect(res.attempts).toHaveLength(1);
    expect(res.attempts[0].dpi).toBe(24);
    expect(res.reached).toBe(false);
  });
});

/* ---------------- fast path chunking (Phase 1) ---------------- */

describe('compressImageOnlyToTarget chunking (fake renderer)', () => {
  it('builds documents over one chunk in batches and merges in order', async () => {
    const pages: number[] = [];
    // Per-page width encodes the source index (600+i pt) so the merged
    // output's page order can be asserted exactly.
    const factory: ImageOnlyRendererFactory = async () => ({
      pageCount: 120,
      async renderPage(index) {
        return { jpeg: makeFakeJpeg(100, 140, 2_000), widthPt: 600 + index, heightPt: 800 };
      },
      destroy() {},
    });
    const res = await compressImageOnlyToTarget(new Uint8Array(10_000_000), 10_000_000, factory, {
      onPage: (p) => pages.push(p),
    });
    expect(res.reached).toBe(true);
    expect(res.engine).toBe('image');
    expect(res.attempts).toHaveLength(1);
    // Continuous full-document progress across chunk boundaries.
    expect(pages).toHaveLength(120);
    expect(pages[pages.length - 1]).toBe(120);
    const doc = await PDFDocument.load(res.bytes.slice(0), { updateMetadata: false });
    expect(doc.getPageCount()).toBe(120);
    // Page sizes encode the source index (600+i pt): order must survive
    // the chunk merge exactly, including across the 50-page boundary.
    for (const i of [0, 49, 50, 99, 119]) {
      expect(doc.getPage(i).getSize().width).toBe(600 + i);
    }
  });

  it('propagates cancellation raised between chunk builds (merge phase)', async () => {
    let destroyed = false;
    let renders = 0;
    let cancelFlag = false;
    const factory: ImageOnlyRendererFactory = async () => ({
      pageCount: 60,
      async renderPage() {
        renders += 1;
        // 5 sample renders (first rung fits the generous target) + 60
        // full-build renders = 65. Flip the flag after the last render
        // so cancellation lands exactly in the merge step.
        if (renders >= 65) cancelFlag = true;
        return {
          jpeg: makeFakeJpeg(100, 140, 2_000),
          widthPt: 612,
          heightPt: 792,
        };
      },
      destroy() {
        destroyed = true;
      },
    });
    await expect(
      compressImageOnlyToTarget(new Uint8Array(10_000_000), 10_000_000, factory, {
        isCancelled: () => cancelFlag,
      }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(destroyed).toBe(true);
  });

  it('preset fast path with a zero-page renderer falls back to Ghostscript', async () => {
    const input = await makeNoiseImagePdf(2, 800, 800);
    const { initGs, calls, outputs } = makeFakeGs();
    outputs.set('ebook:2', await paddedBlankPdf(2, 5_000));
    const zeroFactory: ImageOnlyRendererFactory = async () => ({
      pageCount: 0,
      async renderPage() {
        throw new Error('must not be called for a zero-page renderer');
      },
      destroy() {},
    });
    const res = await compressPreset(input, 'ebook', initGs, {
      imageOnlyRenderer: zeroFactory,
    });
    expect(res.engine).toBe('ghostscript');
    expect(calls).toEqual(['ebook:2']);
    expect(await pageCount(res.bytes)).toBe(2);
  }, 120_000);
});

/* ---------------- parallel chunk pool (Phase 2) ---------------- */

/**
 * Image-only fixture whose page widths encode the source index
 * (600+i pt), so merged output order can be asserted exactly across
 * chunk boundaries. One large noise image is reused on every page
 * (like a real scan set sharing an encoder), keeping the input
 * multi-megabyte so target maths behaves like a real document.
 */
async function makeWideImagePdf(pages: number): Promise<Uint8Array> {
  const png = canvasPng(1200, 900, (ctx) => {
    const img = ctx.createImageData(1200, 900);
    img.data.set(randomBytes(img.data.length));
    ctx.putImageData(img, 0, 0);
  });
  const doc = await PDFDocument.create();
  const embedded = await doc.embedPng(png);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([600 + i, 800]);
    page.drawImage(embedded, { x: 0, y: 0, width: 600 + i, height: 800 });
  }
  return doc.save();
}

interface FakeProcessorStats {
  created: number;
  disposed: number;
  inFlight: number;
  maxInFlight: number;
  /** Pages per processChunk call, in completion-of-load order. */
  chunkSizes: number[];
}

/**
 * In-process ChunkProcessor double: behaves like the real chunk
 * worker (parse subset → render pages to sized fake JPEGs → rebuild
 * subset PDF) but on this thread, with a per-page async yield so
 * concurrent lanes genuinely overlap and maxInFlight is meaningful.
 * JPEG size scales with dpi/quality like a real encoder.
 */
function fakeChunkProcessorFactory(config: { fail?: boolean; garbageOnFull?: boolean } = {}): {
  factory: ChunkProcessorFactory;
  stats: FakeProcessorStats;
} {
  const stats: FakeProcessorStats = {
    created: 0,
    disposed: 0,
    inFlight: 0,
    maxInFlight: 0,
    chunkSizes: [],
  };
  const factory: ChunkProcessorFactory = async () => {
    stats.created += 1;
    return {
      async processChunk(subsetBytes, dpi, jpegQuality, onPage) {
        stats.inFlight += 1;
        stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
        try {
          if (config.fail) throw new Error('chunk pool boom');
          const src = await PDFDocument.load(subsetBytes.slice(0), { updateMetadata: false });
          const n = src.getPageCount();
          stats.chunkSizes.push(n);
          // Corrupt full-size chunks only: sampling (≤5 pages) succeeds,
          // then the merge of garbage bytes fails — stage 'merge'.
          if (config.garbageOnFull && n > 5) return new Uint8Array([0x25, 0x25, 0x25, 0x25]);
          const sizes = src.getPageIndices().map((i) => src.getPage(i).getSize());
          const renderer: ImageOnlyRenderer = {
            pageCount: n,
            async renderPage(index) {
              await new Promise((r) => setTimeout(r, 0));
              const bytes = Math.max(300, Math.round(20_000 * (dpi / 200) * (jpegQuality / 70)));
              return {
                jpeg: makeFakeJpeg(100, 140, bytes),
                widthPt: sizes[index].width,
                heightPt: sizes[index].height,
              };
            },
            destroy() {},
          };
          const indices = Array.from({ length: n }, (_, i) => i);
          return buildImagePdfChunked(renderer, indices, dpi, jpegQuality, { onPage });
        } finally {
          stats.inFlight -= 1;
        }
      },
      dispose() {
        stats.disposed += 1;
      },
    };
  };
  return { factory, stats };
}

const explodingGs = async (): Promise<never> => {
  throw new Error('Ghostscript must not be initialised');
};

describe('parallel chunk pool (Phase 2)', () => {
  it('renders >100-page documents concurrently, merges in order, disposes once', async () => {
    const input = await makeWideImagePdf(120);
    const { factory, stats } = fakeChunkProcessorFactory();
    const pages: number[] = [];
    const res = await compressToTarget(input, 3_000_000, explodingGs, {
      parallelImageOnly: { createChunkProcessor: factory, concurrency: 2 },
      onPage: (p) => pages.push(p),
    });
    expect(res.engine).toBe('image');
    expect(res.reached).toBe(true);
    expect(res.attempts.map((a) => a.label)).toEqual(['200 dpi · JPEG 70']);
    // One processor for the whole job, lanes really overlapped, and the
    // pool honoured the concurrency cap of 2.
    expect(stats.created).toBe(1);
    expect(stats.disposed).toBe(1);
    expect(stats.maxInFlight).toBe(2);
    // Sampling subset (≤5 pages) + full-build chunks of 50/50/20.
    expect([...stats.chunkSizes].sort((a, b) => a - b)).toEqual([5, 20, 50, 50]);
    // Monotonic full-document progress ending exactly at the total.
    expect(pages.length).toBeGreaterThan(0);
    expect(pages[pages.length - 1]).toBe(120);
    for (let i = 1; i < pages.length; i++) expect(pages[i]).toBeGreaterThanOrEqual(pages[i - 1]);
    // Page widths encode source index: merge order survived intact.
    const doc = await PDFDocument.load(res.bytes.slice(0), { updateMetadata: false });
    expect(doc.getPageCount()).toBe(120);
    for (const i of [0, 49, 50, 99, 119]) {
      expect(doc.getPage(i).getSize().width).toBe(600 + i);
    }
  }, 180_000);

  it('never creates a processor at or below the parallel threshold', async () => {
    const input = await makeWideImagePdf(60);
    const { factory, stats } = fakeChunkProcessorFactory();
    const res = await compressToTarget(input, input.byteLength - 1, explodingGs, {
      parallelImageOnly: { createChunkProcessor: factory, concurrency: 2 },
      imageOnlyRenderer: fakeRendererFactory({ pageCount: 60, jpegBytesFor: () => 2_000 }),
    });
    expect(res.engine).toBe('image');
    expect(stats.created).toBe(0);
  }, 180_000);

  it('falls through to the sequential renderer when the pool fails, and disposes it', async () => {
    const input = await makeWideImagePdf(120);
    const { factory, stats } = fakeChunkProcessorFactory({ fail: true });
    const res = await compressToTarget(input, input.byteLength - 1, explodingGs, {
      parallelImageOnly: { createChunkProcessor: factory, concurrency: 2 },
      imageOnlyRenderer: fakeRendererFactory({ pageCount: 120, jpegBytesFor: () => 2_000 }),
    });
    expect(res.engine).toBe('image');
    expect(res.reached).toBe(true);
    expect(stats.created).toBe(1);
    expect(stats.disposed).toBe(1);
    expect(await pageCount(res.bytes)).toBe(120);
  }, 180_000);

  it('propagates cancellation without trying other engines, and disposes', async () => {
    const input = await makeWideImagePdf(120);
    const { factory, stats } = fakeChunkProcessorFactory();
    let sequentialCreated = false;
    const sequential: ImageOnlyRendererFactory = async () => {
      sequentialCreated = true;
      throw new Error('sequential renderer must not be created');
    };
    // Flip after the sampling chunk + first full chunk have started:
    // the third chunk's lane pickup must then raise CANCELLED.
    await expect(
      compressToTarget(input, 3_000_000, explodingGs, {
        parallelImageOnly: { createChunkProcessor: factory, concurrency: 2 },
        imageOnlyRenderer: sequential,
        isCancelled: () => stats.chunkSizes.length >= 2,
      }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(stats.disposed).toBe(1);
    expect(sequentialCreated).toBe(false);
  }, 180_000);

  it('preset mode renders large documents through the pool as one uniform rung', async () => {
    const input = await makeWideImagePdf(120);
    const { factory, stats } = fakeChunkProcessorFactory();
    const pages: number[] = [];
    const res = await compressPreset(input, 'ebook', explodingGs, {
      parallelImageOnly: { createChunkProcessor: factory, concurrency: 2 },
      onPage: (p) => pages.push(p),
    });
    expect(res.engine).toBe('image');
    expect(stats.created).toBe(1);
    expect(stats.disposed).toBe(1);
    expect(stats.maxInFlight).toBe(2);
    expect([...stats.chunkSizes].sort((a, b) => a - b)).toEqual([20, 50, 50]);
    expect(pages[pages.length - 1]).toBe(120);
    const doc = await PDFDocument.load(res.bytes.slice(0), { updateMetadata: false });
    expect(doc.getPageCount()).toBe(120);
    for (const i of [0, 50, 119]) {
      expect(doc.getPage(i).getSize().width).toBe(600 + i);
    }
  }, 180_000);
});

/* ------------- engine diagnostics + fail-fast (device feedback) ------------- */

describe('engine diagnostics (2026-12-31 device feedback)', () => {
  it('merge-stage parallel failure skips the sequential retry and notes why', async () => {
    const input = await makeWideImagePdf(120);
    const { factory } = fakeChunkProcessorFactory({ garbageOnFull: true });
    let sequentialCreated = false;
    const inner = fakeRendererFactory({ pageCount: 120, jpegBytesFor: () => 2_000 });
    const sequential: ImageOnlyRendererFactory = async (b) => {
      sequentialCreated = true;
      return inner(b);
    };
    const { initGs, calls, outputs } = makeFakeGs();
    outputs.set('200:70:5', await paddedBlankPdf(5, 50_000));
    outputs.set('200:70:120', await paddedBlankPdf(120, 2_000_000));
    const res = await compressToTarget(input, 3_000_000, initGs, {
      parallelImageOnly: { createChunkProcessor: factory, concurrency: 2 },
      imageOnlyRenderer: sequential,
    });
    expect(res.engine).toBe('ghostscript');
    expect(sequentialCreated).toBe(false);
    expect(calls).toContain('200:70:120');
    const notes = (res.notes ?? []).join(' ');
    expect(notes).toContain('Parallel chunk workers failed');
    expect(notes).toContain('Sequential retry skipped');
  }, 180_000);

  it('text documents note why the fast path is skipped (target mode)', async () => {
    const input = await makeTextPdf(
      Array.from({ length: 3 }, () => ({ text: 'x', width: 612, height: 792 })),
    );
    const { initGs, outputs } = makeFakeGs();
    outputs.set('ebook:3', await paddedBlankPdf(3, 1_000));
    const res = await compressToTarget(input, input.byteLength - 1, initGs, {});
    expect(res.engine).toBe('ghostscript');
    expect(res.notes?.join(' ') ?? '').toContain('not image-only');
  }, 120_000);

  it('preset GS branch includes the repack tier and never returns larger output', async () => {
    const input = await makeTextPdf(
      Array.from({ length: 3 }, () => ({ text: 'x', width: 612, height: 792 })),
    );
    const { initGs, outputs } = makeFakeGs();
    // Ghostscript "output" is deliberately far larger than the input:
    // the worker-side repack tier (or the original) must win instead.
    outputs.set('ebook:3', await paddedBlankPdf(3, 100_000));
    const res = await compressPreset(input, 'ebook', initGs, {});
    expect(['repack', 'original']).toContain(res.engine);
    expect(res.bytes.byteLength).toBeLessThanOrEqual(input.byteLength);
    expect(res.notes?.join(' ') ?? '').toContain('not image-only');
  }, 120_000);
});
