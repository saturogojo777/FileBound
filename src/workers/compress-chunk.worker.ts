/**
 * Parallel chunk worker (browser only, Phase 2).
 *
 * One lane of the pool the dispatcher worker (compress.worker.ts)
 * fans large image-only documents out to: each job is a page-range
 * subset PDF (≤50 pages, cut by the dispatcher from the probed
 * document), rendered and re-encoded at a single uniform rung and
 * returned as a rebuilt subset PDF. The dispatcher merges the chunk
 * PDFs in order. Keeping subsets per-lane means a pool worker never
 * holds more than one chunk of input plus one chunk of output.
 *
 * Protocol:
 *   request  { id, pdfData, dpi, jpegQuality }
 *   response { id, type: 'page', pageInChunk }   (progress, optional)
 *   response { id, type: 'result', result }      (result transferred)
 *   response { id, type: 'error', error }
 */
import { buildImagePdfChunked } from '../lib/compress';
import { createImageOnlyRenderer } from './image-renderer';

interface ChunkRequest {
  id: string;
  pdfData: ArrayBuffer;
  dpi: number;
  jpegQuality: number;
}

interface ChunkResponse {
  id: string;
  type?: 'result' | 'error' | 'page';
  result?: ArrayBuffer;
  error?: string;
  /** 1-based pages completed inside this chunk's subset. */
  pageInChunk?: number;
}

self.onmessage = async (event: MessageEvent<ChunkRequest>) => {
  const { id, pdfData, dpi, jpegQuality } = event.data;
  const reply = (msg: ChunkResponse, transfer?: Transferable[]) =>
    (self as unknown as Worker).postMessage(msg, transfer ?? []);
  let renderer: Awaited<ReturnType<typeof createImageOnlyRenderer>> | null = null;
  try {
    renderer = await createImageOnlyRenderer(new Uint8Array(pdfData));
    if (renderer.pageCount <= 0) {
      throw new Error('The chunk subset has no pages.');
    }
    const indices = Array.from({ length: renderer.pageCount }, (_, i) => i);
    const out = await buildImagePdfChunked(renderer, indices, dpi, jpegQuality, {
      onPage: (pageInChunk) => reply({ id, type: 'page', pageInChunk }),
    });
    // slice(0): transfer a private copy, never a view into a larger buffer.
    const buffer = out.slice(0).buffer as ArrayBuffer;
    reply({ id, type: 'result', result: buffer }, [buffer]);
  } catch (err) {
    reply({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    if (renderer) {
      try {
        await renderer.destroy();
      } catch {
        // destroying must never mask the real result/error
      }
    }
  }
};
