import { describe, expect, it } from 'vitest';
import { createWorker } from 'tesseract.js';
import {
  buildSearchablePdf,
  flattenTesseractBlocks,
  normalizeTesseractResult,
  ocrImagesToSearchablePdf,
} from '../lib/ocr';
import type { OcrPageImage } from '../lib/ocr';
import { mapOcrStage, validateTrainedDataFile, MAX_TRAINEDDATA_BYTES } from '../lib/ocr-engine';
import { extractTextByPage } from '../lib/pdfjs';
import { textImagePng } from './helpers';

const STUB_PAGE: OcrPageImage = {
  jpegBytes: new Uint8Array([0xff, 0xd8, 0xff]),
  widthPx: 1700,
  heightPx: 2200,
  pageWidthPt: 612,
  pageHeightPt: 792,
};

// 1x1 valid JPEG, standing in for rendered pages in the unit tests.
const ONE_PX_WHITE_JPEG = new Uint8Array(
  Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAADH/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==',
    'base64',
  ),
);

function stubWords(): { text: string; x0: number; y0: number; x1: number; y1: number }[] {
  return [
    { text: 'Hello', x0: 100, y0: 100, x1: 300, y1: 150 },
    { text: 'OCR', x0: 320, y0: 100, x1: 460, y1: 150 },
  ];
}

describe('buildSearchablePdf (invisible text layer)', () => {
  it('embeds invisible, extractable text over the page image', async () => {
    const pdf = await buildSearchablePdf([
      { ...STUB_PAGE, jpegBytes: ONE_PX_WHITE_JPEG, words: stubWords() },
    ]);
    const pages = await extractTextByPage(pdf);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain('Hello');
    expect(pages[0]).toContain('OCR');
  });

  it('rejects an empty page list', async () => {
    await expect(buildSearchablePdf([])).rejects.toThrow(/No pages/);
  });
});

describe('ocrImagesToSearchablePdf with an injected recogniser', () => {
  it('pipelines recognition into a searchable PDF', async () => {
    const { pdf, text } = await ocrImagesToSearchablePdf(
      [{ ...STUB_PAGE, jpegBytes: ONE_PX_WHITE_JPEG }],
      async () => ({ text: 'Hello OCR', words: stubWords() }),
    );
    expect(text).toBe('Hello OCR');
    const pages = await extractTextByPage(pdf);
    expect(pages[0]).toContain('Hello OCR'.split(' ')[0]);
  });
});

describe('flattenTesseractBlocks / normalizeTesseractResult', () => {
  it('flattens blocks→paragraphs→lines→words', () => {
    const words = flattenTesseractBlocks([
      {
        paragraphs: [
          {
            lines: [
              {
                words: [
                  { text: 'alpha', bbox: { x0: 1, y0: 2, x1: 3, y1: 4 } },
                  { text: 'beta', bbox: { x0: 0, y0: 0, x1: 9, y1: 9 } },
                ],
              },
            ],
          },
        ],
      },
    ]);
    expect(words).toHaveLength(2);
    expect(words[0]).toEqual({ text: 'alpha', x0: 1, y0: 2, x1: 3, y1: 4 });
  });

  it('handles missing blocks gracefully', () => {
    expect(flattenTesseractBlocks(null)).toEqual([]);
    expect(flattenTesseractBlocks(undefined)).toEqual([]);
    expect(normalizeTesseractResult({})).toEqual({ text: '', words: [] });
  });
});

describe('real Tesseract.js (self-hosted, Node path)', () => {
  it('recognises text from a rendered page image', async () => {
    const png = textImagePng(['Hello FileBound OCR', 'The quick brown fox 12345']);
    const worker = await createWorker('eng', undefined, {
      langPath: 'public/tesseract',
      cacheMethod: 'none',
    });
    try {
      const { data } = await worker.recognize(png as never, {}, { text: true, blocks: true });
      const result = normalizeTesseractResult(data as never);
      expect(result.text).toContain('Hello FileBound OCR');
      expect(result.words.map((w) => w.text).join(' ')).toContain('quick');
    } finally {
      await worker.terminate();
    }
  }, 120_000);
});

describe('mapOcrStage (BUG-19 telemetry)', () => {
  it('maps engine-startup statuses', () => {
    expect(mapOcrStage('loading tesseract core')).toBe('starting-engine');
    expect(mapOcrStage('initializing tesseract')).toBe('starting-engine');
  });

  it('maps language-loading statuses', () => {
    expect(mapOcrStage('loading language traineddata')).toBe('loading-language');
    expect(mapOcrStage('initializing api')).toBe('loading-language');
  });

  it('treats everything else as recognising', () => {
    expect(mapOcrStage('recognizing text')).toBe('recognizing');
    expect(mapOcrStage('something unexpected')).toBe('recognizing');
  });
});

describe('validateTrainedDataFile (Urdu O1a picker)', () => {
  it('accepts urd.traineddata and gzipped variants', () => {
    expect(validateTrainedDataFile({ name: 'urd.traineddata', size: 2_500_000 })).toBeNull();
    expect(validateTrainedDataFile({ name: 'URD.TRAINEDDATA.GZ', size: 900_000 })).toBeNull();
  });

  it('rejects wrong extensions, empty and oversized files', () => {
    expect(validateTrainedDataFile({ name: 'urdu.txt', size: 1000 })).toMatch(/traineddata/);
    expect(validateTrainedDataFile({ name: 'urd.traineddata', size: 0 })).toMatch(/empty/);
    expect(
      validateTrainedDataFile({ name: 'urd.traineddata', size: MAX_TRAINEDDATA_BYTES + 1 }),
    ).toMatch(/unusually large/);
  });
});
