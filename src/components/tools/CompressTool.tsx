import { useEffect, useRef, useState } from 'react';
import {
  GS_QUALITIES,
  GS_QUALITY_INFO,
  formatFileSize,
  outputPdfName,
  pickSmaller,
  repackLossless,
} from '../../lib';
import type { GsQuality, SmallerResult } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { downloadBytes, makePdfEntry, zipFiles } from '../../ui/files';
import {
  DropArea,
  EntryRow,
  ErrorBox,
  Eyebrow,
  SizeNotice,
  Spinner,
  btnGhost,
  btnPrimary,
  hintClass,
  isSizeBlocked,
  labelClass,
  panelClass,
} from './shared';

// Vite ?worker: builds src/workers/compress.worker.ts into a separate
// chunk, loaded only when compression actually runs. The 16 MB
// Ghostscript engine inside it downloads once, on first use.
import CompressWorker from '../../workers/compress.worker.ts?worker';

interface FileResult {
  entryId: string;
  picked: SmallerResult;
  outName: string;
}

const ENGINE_LABEL: Record<SmallerResult['engine'], string> = {
  original: 'Already optimal — keeping your original file',
  ghostscript: 'Recompressed with Ghostscript',
  repack: 'Losslessly repacked',
};

function pctOf(original: number, result: number): string {
  if (original <= 0) return '';
  const pct = ((original - result) / original) * 100;
  if (pct <= 0) return 'no smaller';
  return `${pct.toFixed(1)}% smaller`;
}

/**
 * Compress: batch-capable, Ghostscript-WASM in a Web Worker (16 MB
 * engine, lazy), lossless repack as a first tier, and Stirling's rule —
 * if nothing shrank, the original is what you download.
 */
export default function CompressTool() {
  const [entries, setEntries] = useState<PdfEntry[]>([]);
  const [quality, setQuality] = useState<GsQuality>('ebook');
  const [busy, setBusy] = useState(false);
  const [currentName, setCurrentName] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [results, setResults] = useState<Record<string, FileResult>>({});
  const workerRef = useRef<Worker | null>(null);
  const pendingRef = useRef(
    new Map<string, { resolve: (b: Uint8Array) => void; reject: (e: Error) => void }>(),
  );

  const totalBytes = entries.reduce((s, e) => s + e.size, 0);
  const compressible = entries.filter((e) => !e.error && !e.needsPassword);
  const skippedLocked = entries.filter((e) => e.needsPassword).length;
  const doneCount = Object.keys(results).length;
  const canRun = compressible.length > 0 && !isSizeBlocked(totalBytes) && !busy;

  const getWorker = (): Worker => {
    if (!workerRef.current) {
      const worker = new CompressWorker();
      worker.onmessage = (
        event: MessageEvent<{ id: string; result?: ArrayBuffer; error?: string }>,
      ) => {
        const { id, result, error: msg } = event.data;
        const pending = pendingRef.current.get(id);
        if (!pending) return;
        pendingRef.current.delete(id);
        if (result) pending.resolve(new Uint8Array(result));
        else pending.reject(new Error(msg ?? 'Compression worker failed.'));
      };
      worker.onerror = () => {
        for (const [, pending] of pendingRef.current) {
          pending.reject(
            new Error('The compression worker crashed. Try again, or a smaller file.'),
          );
        }
        pendingRef.current.clear();
        workerRef.current = null;
      };
      workerRef.current = worker;
    }
    return workerRef.current;
  };

  const compressOne = (entry: PdfEntry, q: GsQuality): Promise<Uint8Array> => {
    const worker = getWorker();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // Transfer a copy: the caller's buffer must stay alive for download.
    const copy = entry.bytes.slice(0);
    const promise = new Promise<Uint8Array>((resolve, reject) => {
      pendingRef.current.set(id, { resolve, reject });
    });
    worker.postMessage({ id, pdfData: copy.buffer, quality: q }, [copy.buffer as ArrayBuffer]);
    return promise;
  };

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const onFiles = async (files: File[]) => {
    setError(null);
    setResults({});
    const made = await Promise.all(files.map((f) => makePdfEntry(f)));
    setEntries((prev) => [...prev, ...made]);
  };

  const remove = (id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
    setResults((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    setResults({});
    try {
      for (const entry of compressible) {
        setCurrentName(entry.name);
        // Tier 1: lossless repack (main thread, fast). Tier 2: Ghostscript.
        const candidates: { bytes: Uint8Array; engine: SmallerResult['engine'] }[] = [];
        try {
          candidates.push({ bytes: await repackLossless(entry.bytes), engine: 'repack' });
        } catch {
          // Repack can fail on odd files — Ghostscript may still work.
        }
        candidates.push({ bytes: await compressOne(entry, quality), engine: 'ghostscript' });
        const picked = pickSmaller(entry.bytes, candidates);
        const outName =
          picked.engine === 'original' ? entry.name : outputPdfName(entry.name, quality);
        setResults((prev) => ({ ...prev, [entry.id]: { entryId: entry.id, picked, outName } }));
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      setCurrentName(null);
    }
  };

  const downloadAllZip = async () => {
    const files = entries
      .map((e) => results[e.id])
      .filter((r): r is FileResult => Boolean(r))
      .map((r) => ({ name: r.outName, bytes: r.picked.bytes }));
    if (files.length === 0) return;
    const zip = await zipFiles(files);
    downloadBytes(zip, 'filebound-compressed.zip', 'application/zip');
  };

  return (
    <div className="space-y-6">
      <DropArea
        accept=".pdf,application/pdf"
        multiple
        onFiles={(f) => void onFiles(f)}
        title="Drop PDFs to compress"
        hint="Real image recompression (Ghostscript), running locally in a background worker."
        disabled={busy}
      />

      {entries.length > 0 && (
        <section className={panelClass} aria-label="Compression options">
          <div className="mb-4">
            <Eyebrow>
              {entries.length} {entries.length === 1 ? 'file' : 'files'} ·{' '}
              {formatFileSize(totalBytes)}
            </Eyebrow>
          </div>

          <ul className="space-y-2.5">
            {entries.map((entry) => {
              const r = results[entry.id];
              return (
                <span key={entry.id} className="block">
                  <EntryRow entry={entry} onRemove={remove} />
                  {entry.needsPassword && (
                    <p className="mt-1 text-xs font-medium text-brick">
                      Password-protected files can’t be compressed until unlocked — use Protect
                      &amp; Unlock first.
                    </p>
                  )}
                  {r && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm">
                      <span className="font-medium text-ink">{r.outName}</span>
                      <span className="text-ink/65">
                        {formatFileSize(entry.size)} → {formatFileSize(r.picked.bytes.byteLength)} (
                        {pctOf(entry.size, r.picked.bytes.byteLength)})
                      </span>
                      <span className="text-xs font-medium text-success">
                        {ENGINE_LABEL[r.picked.engine]}
                      </span>
                      <button
                        type="button"
                        className={btnGhost}
                        onClick={() => downloadBytes(r.picked.bytes, r.outName)}
                      >
                        ↓ Download
                      </button>
                    </div>
                  )}
                </span>
              );
            })}
          </ul>

          <div className="mt-6 space-y-5">
            <div>
              <span className={labelClass}>Quality</span>
              <div
                className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
                role="radiogroup"
                aria-label="Compression quality"
              >
                {GS_QUALITIES.map((q) => {
                  const info = GS_QUALITY_INFO[q];
                  const active = quality === q;
                  return (
                    <button
                      key={q}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={busy}
                      onClick={() => setQuality(q)}
                      className={`rounded-xl border px-4 py-3 text-left transition ${
                        active
                          ? 'border-accent bg-accent-tint'
                          : 'border-rule bg-paper hover:border-accent/60'
                      }`}
                    >
                      <span className="block text-sm font-semibold text-ink">{info.label}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-ink/60">
                        {info.description}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className={hintClass}>
                The compression engine (~16 MB) downloads once on first use, then works offline.
                Large files may take a minute — the page stays responsive meanwhile.
                {skippedLocked > 0 &&
                  ` ${skippedLocked} password-protected ${skippedLocked === 1 ? 'file was' : 'files were'} skipped.`}
              </p>
            </div>

            <SizeNotice totalBytes={totalBytes} />
            <ErrorBox error={error} />

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className={btnPrimary}
                disabled={!canRun}
                onClick={() => void run()}
              >
                {busy ? (
                  <Spinner
                    label={`Compressing ${currentName ?? '…'} (${doneCount}/${compressible.length})`}
                  />
                ) : (
                  'Compress'
                )}
              </button>
              {doneCount >= 2 && !busy && (
                <button type="button" className={btnGhost} onClick={() => void downloadAllZip()}>
                  ↓ Download all (.zip)
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
