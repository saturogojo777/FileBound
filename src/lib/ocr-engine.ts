import { normalizeTesseractResult } from './ocr';
import type { OcrPageResult, OcrRecognizer } from './ocr';

export interface BrowserOcrEngine {
  recognize: OcrRecognizer;
  terminate: () => Promise<void>;
}

/**
 * Create the browser OCR recogniser backed by Tesseract.js with fully
 * self-hosted assets (worker, LSTM cores, eng.traineddata under
 * /tesseract/ — prepared by scripts/prepare-tesseract.mjs). No CDN is
 * contacted at any point. `tesseract.js` is dynamically imported so the
 * engine code only loads when the OCR tool is actually opened.
 */
export async function createBrowserOcrRecognizer(): Promise<BrowserOcrEngine> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', undefined, {
    workerPath: '/tesseract/worker.min.js',
    corePath: '/tesseract/core',
    langPath: '/tesseract',
    cacheMethod: 'write',
  });
  const recognize: OcrRecognizer = async (imageBytes) => {
    const { data } = await worker.recognize(imageBytes as never, {}, { text: true, blocks: true });
    return normalizeTesseractResult(data as never) satisfies OcrPageResult;
  };
  return {
    recognize,
    terminate: async () => {
      await worker.terminate();
    },
  };
}
