/**
 * The wasm binary, resolved through Vite's `new URL` asset pipeline —
 * the same pipeline the Emscripten glue uses internally, so the binary
 * is emitted once (a `?url` import here emitted a second, unreferenced
 * copy into dist). Lazily fetched by the loader on first split only.
 */
const wasmUrl = new URL(
  '../../node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm',
  import.meta.url,
).href;

/**
 * qpdf-backed splitting (BUG-14). pdf-lib's `copyPages` can drag a
 * donor document's whole object graph into every part — measured
 * parts as large as the entire source. qpdf `--pages` copies only
 * what the selected pages reference, so each part stays proportional
 * to its own pages.
 *
 * The wasm (~1.3 MB) is lazy-loaded: the module instance is created
 * on first use only, and this file is itself dynamically imported by
 * `splitPdf`, so the home screen never pays for it. Returns null
 * whenever qpdf cannot run (wasm failure, unreadable input, wrong
 * password...) so the caller can fall back to the pdf-lib path.
 */

interface QpdfFs {
  writeFile(path: string, data: Uint8Array): void;
  readFile(path: string): Uint8Array;
  readdir?: (path: string) => Array<string | { name: string }>;
  unlink?: (path: string) => void;
}

interface QpdfInstance {
  callMain(args: string[]): number;
  FS: QpdfFs;
}

let instancePromise: Promise<QpdfInstance> | null = null;

function locateWasm(): string {
  // Browsers (and the Capacitor WebView) use the bundled asset URL
  // as-is. Under Node/Vitest the asset URL comes back root-relative
  // ("/node_modules/...") or as a file URL — neither is readable by
  // Emscripten's Node loader as-is, so normalise to a real fs path.
  if (typeof window === 'undefined') {
    if (wasmUrl.startsWith('file://')) return fileURLToPath(wasmUrl);
    if (wasmUrl.startsWith('/')) {
      const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.();
      if (cwd) return `${cwd}${wasmUrl}`;
    }
  }
  return wasmUrl;
}

function fileURLToPath(url: string): string {
  try {
    return decodeURIComponent(url.replace(/^file:\/\//, ''));
  } catch {
    return url;
  }
}

async function loadQpdf(): Promise<QpdfInstance> {
  const createModule = (await import('@neslinesli93/qpdf-wasm')).default;
  return createModule({ locateFile: locateWasm }) as unknown as QpdfInstance;
}

/** 0-based indices → qpdf page spec ("1-3,5,9-10"), preserving order. */
function toQpdfRange(group: number[]): string {
  const parts: string[] = [];
  let start = group[0];
  let prev = group[0];
  for (const idx of group.slice(1)) {
    if (idx === prev + 1) {
      prev = idx;
      continue;
    }
    parts.push(start === prev ? `${start + 1}` : `${start + 1}-${prev + 1}`);
    start = idx;
    prev = idx;
  }
  parts.push(start === prev ? `${start + 1}` : `${start + 1}-${prev + 1}`);
  return parts.join(',');
}

function pageNumberOf(name: string): number {
  const match = name.match(/(\d+)\.pdf$/);
  return match ? parseInt(match[1], 10) : Number.MAX_SAFE_INTEGER;
}

/**
 * Split `bytes` into one PDF per group via qpdf. `pageCount` is the
 * caller's known count (used to pick the single-pass `--split-pages`
 * fast path for every-page splits, so a 300-page document isn't read
 * from the in-memory FS hundreds of times). Null on any failure.
 */
export async function splitPdfWithQpdf(
  bytes: Uint8Array,
  groups: number[][],
  options: { password?: string; pageCount: number },
): Promise<Uint8Array[] | null> {
  if (groups.length === 0) return null;
  let qpdf: QpdfInstance;
  try {
    instancePromise ??= loadQpdf();
    qpdf = await instancePromise;
  } catch {
    instancePromise = null;
    return null;
  }
  const { FS } = qpdf;
  // `--remove-unreferenced-resources=yes` matters for files whose pages
  // share one /Resources dict listing every page's images: without it
  // qpdf keeps the shared dict whole and every part carries every
  // image (the exact bloat this module exists to fix).
  const pre: string[] = ['--remove-unreferenced-resources=yes'];
  if (options.password) pre.push(`--password=${options.password}`);
  const written: string[] = [];
  try {
    FS.writeFile('/fb-split-in.pdf', bytes);
    written.push('/fb-split-in.pdf');

    const isEveryPage =
      options.pageCount > 1 &&
      groups.length === options.pageCount &&
      groups.every((g, i) => g.length === 1 && g[0] === i);

    if (isEveryPage) {
      const rc = qpdf.callMain([...pre, '/fb-split-in.pdf', '--split-pages', '/fb-split-p-%d.pdf']);
      if (rc !== 0) return null;
      const names = (FS.readdir?.('/') ?? [])
        .map((e) => (typeof e === 'string' ? e : e.name))
        .filter((n) => /^fb-split-p-\d+\.pdf$/.test(n))
        .sort((a, b) => pageNumberOf(a) - pageNumberOf(b));
      if (names.length !== groups.length) return null;
      written.push(...names.map((n) => `/${n}`));
      return names.map((n) => FS.readFile(`/${n}`));
    }

    const results: Uint8Array[] = [];
    for (let i = 0; i < groups.length; i++) {
      const out = `/fb-split-out-${i}.pdf`;
      const rc = qpdf.callMain([
        ...pre,
        '/fb-split-in.pdf',
        '--pages',
        '.',
        toQpdfRange(groups[i]),
        '--',
        out,
      ]);
      if (rc !== 0) return null;
      written.push(out);
      results.push(FS.readFile(out));
    }
    return results;
  } catch {
    return null;
  } finally {
    // Best-effort cleanup so repeated splits don't grow the in-memory FS.
    if (FS.unlink) {
      for (const path of written) {
        try {
          FS.unlink(path);
        } catch {
          /* already gone */
        }
      }
    }
  }
}
