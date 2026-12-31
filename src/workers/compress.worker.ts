/**
 * Ghostscript-WASM compression worker (browser only).
 *
 * Runs the 16 MB engine off the main thread so the UI stays responsive.
 * The wasm binary is imported with Vite's ?url and streamed via
 * locateFile — the pattern proven by jere-mie's pdftools. The engine
 * module is initialised once and cached: target-size mode reuses it
 * across ladder rungs instead of paying startup per attempt.
 *
 * Protocol:
 *   request  { id, kind: 'preset', pdfData, quality }
 *   request  { id, kind: 'target', pdfData, targetBytes }
 *   response { id, type: 'attempt', label, size }            (target progress)
 *   response { id, type: 'sample', samplePages, total }      (estimation started)
 *   response { id, type: 'page', page, total }               (real page progress)
 *   response { id, type: 'result', result, reached?, engine?, attempts? }
 *   response { id, type: 'error', error }
 */
// @ts-expect-error -- @jspawn/ghostscript-wasm ships no types
import initGhostscript from '@jspawn/ghostscript-wasm/gs.js';
// (Vite ?url import: emits the gs.wasm URL for locateFile to stream.)
import gsWasmUrl from '@jspawn/ghostscript-wasm/gs.wasm?url';
// Parallel pool lanes for large scanned documents (Phase 2): each
// lane renders one ≤50-page subset at a time in its own thread.
import CompressChunkWorker from './compress-chunk.worker.ts?worker';
import { createImageOnlyRenderer } from './image-renderer';
import { compressPreset, compressToTarget } from '../lib/compress';
import type {
  ChunkProcessor,
  GsModuleLike,
  GsQuality,
  SmallerResult,
  TargetAttempt,
} from '../lib/compress';

interface CompressRequest {
  id: string;
  kind?: 'preset' | 'target';
  pdfData: ArrayBuffer;
  quality?: GsQuality;
  targetBytes?: number;
  /** Page count when the caller knows it (for real progress fractions). */
  totalPages?: number | null;
}

interface CompressResponse {
  id: string;
  type?: 'attempt' | 'result' | 'error' | 'page' | 'rung' | 'sample';
  samplePages?: number;
  label?: string;
  size?: number;
  dpi?: number;
  isImageOnly?: boolean;
  scannedWarning?: boolean;
  page?: number;
  total?: number | null;
  index?: number;
  result?: ArrayBuffer;
  error?: string;
  reached?: boolean;
  engine?: SmallerResult['engine'];
  attempts?: TargetAttempt[];
  /** Engine fallback notes (diagnostics) — shown under the result. */
  notes?: string[];
}

let gsPromise: Promise<GsModuleLike> | null = null;
let gsModule: GsModuleLike | null = null;
function initGs(): Promise<GsModuleLike> {
  // The Emscripten glue binds its stdout sink once, at factory call time:
  // `w = console.log.bind(console)`. A `print` init option is therefore
  // ignored (verified against gs.js). Patch console.log BEFORE invoking
  // the factory so the sink is ours: Ghostscript prints one "Page N"
  // line per page (with -dQUIET off, see compress.ts) — that is the real
  // progress signal, forwarded to whichever run set onProgressPage.
  const originalLog = console.log;
  console.log = (...args: unknown[]) => {
    const text = args.map(String).join(' ');
    const m = /^Page (\d+)$/.exec(text.trim());
    if (m) gsModule?.onProgressPage?.(Number(m[1]));
    originalLog.apply(console, args);
  };
  gsPromise ??= (
    initGhostscript({
      locateFile: (file: string) => (file === 'gs.wasm' ? gsWasmUrl : file),
    }) as Promise<GsModuleLike>
  ).then(
    (mod) => {
      gsModule = mod;
      console.log = originalLog;
      return mod;
    },
    (err: unknown) => {
      console.log = originalLog;
      throw err;
    },
  );
  return gsPromise;
}

/* The PDF.js renderer lives in ./image-renderer.ts, shared with the
 * parallel chunk workers (./compress-chunk.worker.ts). */

function postTransfer(out: Uint8Array): ArrayBuffer {
  // slice(0): never transfer the engine's backing buffer directly —
  // `out` may be a view with a byteOffset into a larger HEAP buffer.
  return out.slice(0).buffer as ArrayBuffer;
}

/* ---------------- parallel chunk pool (Phase 2) ---------------- */

/**
 * Number of chunk lanes. Two is the mobile sweet spot: it roughly
 * halves wall-clock time on the (CPU-bound, embarrassingly parallel)
 * render/encode fast path — ~1.7–1.9× once merge/copy overhead is
 * counted — without doubling peak memory the way 3–4 lanes on a
 * 4 GB phone would.
 */
const PARALLEL_CONCURRENCY = 2;

interface ChunkResponse {
  id: string;
  type?: 'result' | 'error' | 'page';
  result?: ArrayBuffer;
  error?: string;
  /** 1-based pages completed inside this chunk's subset. */
  pageInChunk?: number;
}

interface ChunkJob {
  subset: Uint8Array;
  dpi: number;
  jpegQuality: number;
  onPage?: (pageInChunk: number) => void;
  resolve: (bytes: Uint8Array) => void;
  reject: (err: unknown) => void;
}

interface ChunkLane {
  worker: Worker;
  busy: boolean;
  current: ChunkJob | null;
}

/**
 * Create the ChunkProcessor compress.ts drives for large image-only
 * documents: a small pool of chunk workers fed by a FIFO queue. Each
 * processChunk call copies its subset before transfer (the caller
 * keeps ownership — the sampling loop reuses one subset across
 * rungs) and resolves with that chunk's rebuilt PDF. A crashed lane
 * rejects its job, which aborts the whole parallel attempt upstream
 * (compress.ts then falls through to the sequential renderer), so
 * lanes are never respawned — respawning into an OOM would just loop.
 * dispose() terminates every lane and rejects anything still queued
 * or in flight, so teardown can never hang the job.
 */
async function createParallelChunkProcessor(): Promise<ChunkProcessor> {
  const lanes: ChunkLane[] = [];
  const queue: ChunkJob[] = [];
  let disposed = false;
  let seq = 0;

  const pump = () => {
    if (disposed) return;
    for (const lane of lanes) {
      if (lane.busy) continue;
      const job = queue.shift();
      if (!job) return;
      lane.busy = true;
      lane.current = job;
      seq += 1;
      const id = `chunk-${seq}`;
      // Copy first: the dispatcher retains `subset` (the estimation
      // sample is re-rendered at several rungs), and transferring the
      // caller's buffer would neuter it for the next call.
      const copy = job.subset.slice(0);
      const buffer = copy.buffer as ArrayBuffer;
      lane.worker.postMessage({ id, pdfData: buffer, dpi: job.dpi, jpegQuality: job.jpegQuality }, [
        buffer,
      ]);
    }
  };

  const spawnLane = (): ChunkLane => {
    const worker = new CompressChunkWorker();
    const lane: ChunkLane = { worker, busy: false, current: null };
    worker.onmessage = (event: MessageEvent<ChunkResponse>) => {
      const msg = event.data;
      const job = lane.current;
      if (msg.type === 'page') {
        job?.onPage?.(msg.pageInChunk ?? 0);
        return;
      }
      lane.busy = false;
      lane.current = null;
      if (!job) return;
      if (msg.type === 'error') {
        job.reject(new Error(msg.error ?? 'A parallel chunk failed.'));
      } else if (msg.result) {
        job.resolve(new Uint8Array(msg.result));
      } else {
        job.reject(new Error('A parallel chunk returned no data.'));
      }
      pump();
    };
    worker.onerror = () => {
      const job = lane.current;
      lane.busy = false;
      lane.current = null;
      try {
        worker.terminate();
      } catch {
        // already gone
      }
      const at = lanes.indexOf(lane);
      if (at >= 0) lanes.splice(at, 1);
      job?.reject(new Error('A parallel chunk worker crashed.'));
    };
    return lane;
  };

  try {
    for (let i = 0; i < PARALLEL_CONCURRENCY; i += 1) lanes.push(spawnLane());
  } catch (err) {
    for (const lane of lanes.splice(0)) {
      try {
        lane.worker.terminate();
      } catch {
        // already gone
      }
    }
    throw err;
  }

  return {
    processChunk(subsetBytes, dpi, jpegQuality, onPage) {
      if (disposed) {
        return Promise.reject(new Error('The parallel chunk processor was disposed.'));
      }
      return new Promise<Uint8Array>((resolve, reject) => {
        queue.push({ subset: subsetBytes, dpi, jpegQuality, onPage, resolve, reject });
        pump();
      });
    },
    dispose() {
      disposed = true;
      const err = new Error('The parallel chunk processor was disposed.');
      for (const job of queue.splice(0)) job.reject(err);
      for (const lane of lanes.splice(0)) {
        lane.current?.reject(err);
        lane.current = null;
        lane.busy = false;
        try {
          lane.worker.terminate();
        } catch {
          // already gone
        }
      }
    },
  };
}

self.onmessage = async (event: MessageEvent<CompressRequest>) => {
  const { id, kind, pdfData, quality, targetBytes, totalPages } = event.data;
  const reply = (msg: CompressResponse, transfer?: Transferable[]) =>
    (self as unknown as Worker).postMessage(msg, transfer ?? []);
  try {
    const bytes = new Uint8Array(pdfData);
    if (kind === 'target') {
      const res = await compressToTarget(bytes, targetBytes ?? 0, initGs, {
        onAttempt: (attempt) =>
          reply({
            id,
            type: 'attempt',
            label: attempt.label,
            size: attempt.size,
            dpi: attempt.dpi,
          }),
        onPage: (page) => reply({ id, type: 'page', page, total: totalPages ?? null }),
        onSample: (info) =>
          reply({
            id,
            type: 'sample',
            samplePages: info.samplePages,
            total: info.totalPages,
          }),
        onRung: (rung) =>
          reply({
            id,
            type: 'rung',
            index: rung.index,
            total: rung.total,
            label: rung.label,
            dpi: rung.dpi,
            isImageOnly: rung.isImageOnly,
            scannedWarning: rung.scannedWarning,
          }),
        imageOnlyRenderer: createImageOnlyRenderer,
        parallelImageOnly: {
          createChunkProcessor: createParallelChunkProcessor,
          concurrency: PARALLEL_CONCURRENCY,
        },
      });
      const buffer = postTransfer(res.bytes);
      reply(
        {
          id,
          type: 'result',
          result: buffer,
          reached: res.reached,
          engine: res.engine,
          attempts: res.attempts,
          isImageOnly: res.isImageOnly,
          notes: res.notes,
        },
        [buffer],
      );
      return;
    }
    const {
      bytes: out,
      engine,
      notes,
    } = await compressPreset(bytes, quality ?? 'ebook', initGs, {
      onPage: (page) => reply({ id, type: 'page', page, total: totalPages ?? null }),
      imageOnlyRenderer: createImageOnlyRenderer,
      parallelImageOnly: {
        createChunkProcessor: createParallelChunkProcessor,
        concurrency: PARALLEL_CONCURRENCY,
      },
    });
    const buffer = postTransfer(out);
    reply({ id, type: 'result', result: buffer, reached: true, engine, notes }, [buffer]);
  } catch (err) {
    reply({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
