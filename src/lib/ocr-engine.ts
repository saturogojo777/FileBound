import { normalizeTesseractResult } from './ocr';
import type { OcrPageResult, OcrRecognizer } from './ocr';

/** Coarse OCR engine stage, for progress telemetry (BUG-19). */
export type OcrStage = 'starting-engine' | 'loading-language' | 'recognizing';

export interface OcrStageInfo {
  stage: OcrStage;
  /** Stage-local progress 0..1 when the engine reports it, else null. */
  progress: number | null;
}

/** Map a raw tesseract.js logger status to a UI stage. */
export function mapOcrStage(status: string): OcrStage {
  switch (status) {
    case 'loading tesseract core':
    case 'initializing tesseract':
      return 'starting-engine';
    case 'loading language traineddata':
    case 'initializing api':
      return 'loading-language';
    default:
      return 'recognizing';
  }
}

/** Urdu traineddata files are a few MB; anything huge is not one. */
export const MAX_TRAINEDDATA_BYTES = 32 * 1024 * 1024;

/**
 * Validate a user-picked language-data file. Returns a user-facing
 * error message, or null when the file looks usable.
 */
export function validateTrainedDataFile(file: { name: string; size: number }): string | null {
  if (!/\.traineddata(\.gz)?$/i.test(file.name)) {
    return 'That doesn’t look like a language data file — pick a .traineddata file (e.g. urd.traineddata).';
  }
  if (file.size === 0) return 'That file is empty — pick a different language data file.';
  if (file.size > MAX_TRAINEDDATA_BYTES) {
    return 'That file is unusually large for language data — double-check it is a .traineddata file.';
  }
  return null;
}

export interface BrowserOcrEngine {
  recognize: OcrRecognizer;
  terminate: () => Promise<void>;
  /** Stage telemetry hook; the UI sets it before a run and clears after. */
  onStage: ((info: OcrStageInfo) => void) | null;
}

export interface OcrEngineOptions {
  /**
   * User-supplied Urdu language data (O1a picker). When present the
   * engine recognises English + Urdu; tesseract.js accepts the raw
   * bytes (a gzipped file also works — gzip is auto-detected).
   */
  urduTrainedData?: Blob | ArrayBuffer | Uint8Array | null;
  /** Stage telemetry listener, attached before engine creation starts. */
  onStage?: ((info: OcrStageInfo) => void) | null;
}

async function toBytes(data: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(await data.arrayBuffer());
}

function engineCacheKey(options: OcrEngineOptions): string {
  const urdu = options.urduTrainedData;
  if (!urdu) return 'eng';
  const size = urdu instanceof Blob ? urdu.size : urdu.byteLength;
  return `eng+urd:${size}`;
}

async function createEngine(options: OcrEngineOptions): Promise<BrowserOcrEngine> {
  const { createWorker } = await import('tesseract.js');
  const langs: Array<string | { code: string; data: Uint8Array }> = ['eng'];
  if (options.urduTrainedData) {
    langs.push({ code: 'urd', data: await toBytes(options.urduTrainedData) });
  }
  const engine: BrowserOcrEngine = {
    onStage: options.onStage ?? null,
    recognize: async () => {
      throw new Error('OCR engine is not ready yet.');
    },
    terminate: async () => undefined,
  };
  const worker = await createWorker(langs as never, undefined, {
    workerPath: '/tesseract/worker.min.js',
    corePath: '/tesseract/core',
    langPath: '/tesseract',
    cacheMethod: 'write',
    logger: (message: { status: string; progress?: number }) => {
      engine.onStage?.({
        stage: mapOcrStage(message.status),
        progress: typeof message.progress === 'number' ? message.progress : null,
      });
    },
  });
  engine.recognize = async (imageBytes) => {
    const { data } = await worker.recognize(imageBytes as never, {}, { text: true, blocks: true });
    return normalizeTesseractResult(data as never) satisfies OcrPageResult;
  };
  engine.terminate = async () => {
    await worker.terminate();
  };
  return engine;
}

let cachedPromise: Promise<BrowserOcrEngine> | null = null;
let cachedKey = '';

/**
 * Persistent engine (BUG-19): the tesseract worker and its language
 * data are created once and reused across OCR runs, instead of paying
 * engine startup (core load + traineddata read) on every run. A
 * different Urdu file starts a fresh engine and retires the old one.
 * The engine intentionally survives tool unmounts — module-level
 * caching is what makes reuse across visits work.
 */
export function getBrowserOcrEngine(options: OcrEngineOptions = {}): Promise<BrowserOcrEngine> {
  const key = engineCacheKey(options);
  if (!cachedPromise || cachedKey !== key) {
    const previous = cachedPromise;
    cachedKey = key;
    cachedPromise = createEngine(options).catch((err: unknown) => {
      cachedPromise = null;
      cachedKey = '';
      throw err;
    });
    if (previous) {
      void previous.then((engine) => engine.terminate()).catch(() => undefined);
    }
  }
  // Reused engine: (re)attach the caller's stage listener.
  if (options.onStage) {
    const listener = options.onStage;
    void cachedPromise
      .then((engine) => {
        engine.onStage = listener;
      })
      .catch(() => undefined);
  }
  return cachedPromise;
}

/** Terminate the cached engine (long-press/recovery path; not called per run). */
export async function terminateBrowserOcrEngine(): Promise<void> {
  const pending = cachedPromise;
  cachedPromise = null;
  cachedKey = '';
  if (!pending) return;
  try {
    await (await pending).terminate();
  } catch {
    /* already gone */
  }
}
