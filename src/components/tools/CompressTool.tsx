import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  GS_QUALITIES,
  GS_QUALITY_INFO,
  SCANNED_WARNING_TEXT,
  SCREEN_SCANNED_NOTE,
  formatFileSize,
  isBorderlineScreenRung,
  ladderFor,
  needsScannedWarning,
  outputPdfName,
  toFriendlyError,
  defaultTargetBytes,
} from '../../lib';
import type { GsQuality, RungInfo, SmallerResult, TargetAttempt } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { downloadBytes, makePdfEntry, zipFiles } from '../../ui/files';
import { saveBytesNativeBytes } from '../../ui/save';
import { addPersistentFile } from '../../lib/persistent-files';
import { setKeepScreenOn } from '../../ui/native-chrome';
import {
  DropArea,
  EntryRow,
  ErrorBox,
  Eyebrow,
  Notice,
  ProcessingProgressPage,
  ProcessingScreen,
  ResultSummaryPage,
  SizeNotice,
  btnGhost,
  btnPrimary,
  hintClass,
  inputClass,
  isSizeBlocked,
  labelClass,
  panelClass,
} from './shared';

// Vite ?worker: builds src/workers/compress.worker.ts into a separate
// chunk, loaded only when compression actually runs. The 16 MB
// The compression engine ships inside the app — nothing downloads.
import CompressWorker from '../../workers/compress.worker.ts?worker';

interface FileResult {
  entryId: string;
  picked: SmallerResult;
  outName: string;
  /** Target-size mode only: whether the target was actually met. */
  targetReached?: boolean;
  targetBytes?: number;
  /** Target-size mode only: every rung actually tried, in order. */
  attempts?: TargetAttempt[];
  /** True when the source file is a scanned, image-only document. */
  isImageOnly?: boolean;
  /** Engine fallback notes from the worker (diagnostics). */
  notes?: string[];
}

interface WorkerOutcome {
  bytes: Uint8Array;
  reached?: boolean;
  engine?: SmallerResult['engine'];
  attempts?: TargetAttempt[];
  isImageOnly?: boolean;
  notes?: string[];
}

/** Shared empty buffer used to release an entry's input bytes after its run. */
const EMPTY_BYTES = new Uint8Array(0);

/** Native saves above this size skip the IndexedDB vault copy (the
 *  Documents/FileBound folder listing already surfaces them). */
const NATIVE_VAULT_MAX_BYTES = 32 * 1024 * 1024;

const ENGINE_LABEL: Record<SmallerResult['engine'], string> = {
  original: 'Already optimal — keeping your original file',
  ghostscript: 'Images recompressed',
  image: 'Scanned images re-encoded',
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
  const [mode, setMode] = useState<'quality' | 'target'>('quality');
  const [targetValue, setTargetValue] = useState('10');
  const [targetUnit, setTargetUnit] = useState<'MB' | 'KB'>('MB');
  const cancelledRef = useRef(false);
  /** True once the user edits the target fields (default then stops tracking file size). */
  const targetTouchedRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [runPhase, setRunPhase] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  /** Wizard step while idle: pick files first, configure separately. */
  const [step, setStep] = useState<'pick' | 'configure'>('pick');
  /** Original File handles, so an entry's in-memory bytes can be freed
   *  after its run and re-read on demand (retry) instead of holding
   *  100 MB+ of input resident next to the output. */
  const fileHandlesRef = useRef(new Map<string, File>());
  const [runId, setRunId] = useState(0);
  const [runProgress, setRunProgress] = useState<{
    fileName: string;
    fileSize: number;
    stepLabel: string;
    fraction: number | null;
    detail: string | null;
    warning: string | null;
  } | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [results, setResults] = useState<Record<string, FileResult>>({});
  const workerRef = useRef<Worker | null>(null);
  const pendingRef = useRef(
    new Map<
      string,
      {
        resolve: (o: WorkerOutcome) => void;
        reject: (e: Error) => void;
        onAttempt?: (a: TargetAttempt) => void;
        onPage?: (page: number, total: number | null) => void;
        onRung?: (r: RungInfo) => void;
        onSample?: (info: { samplePages: number; totalPages: number | null }) => void;
      }
    >(),
  );

  const totalBytes = entries.reduce((s, e) => s + e.size, 0);
  const compressible = entries.filter((e) => !e.error && !e.needsPassword);
  const skippedLocked = entries.filter((e) => e.needsPassword).length;
  /** Results that actually produced a new file (unchanged originals excluded). */
  const savableCount = Object.values(results).filter((r) => r.picked.engine !== 'original').length;
  const parsedTarget = Number.parseFloat(targetValue);
  const targetBytes =
    Number.isFinite(parsedTarget) && parsedTarget > 0
      ? Math.round(parsedTarget * (targetUnit === 'MB' ? 1024 * 1024 : 1024))
      : null;
  const canRun =
    compressible.length > 0 &&
    !isSizeBlocked(totalBytes) &&
    !busy &&
    (mode === 'quality' || targetBytes !== null);
  const underTarget = targetBytes !== null ? compressible.filter((e) => e.size <= targetBytes) : [];

  const getWorker = (): Worker => {
    if (!workerRef.current) {
      const worker = new CompressWorker();
      worker.onmessage = (
        event: MessageEvent<{
          id: string;
          type?: 'attempt' | 'result' | 'error' | 'page' | 'rung' | 'sample';
          samplePages?: number;
          result?: ArrayBuffer;
          error?: string;
          label?: string;
          size?: number;
          dpi?: number;
          isImageOnly?: boolean;
          scannedWarning?: boolean;
          page?: number;
          index?: number;
          total?: number | null;
          reached?: boolean;
          engine?: SmallerResult['engine'];
          attempts?: TargetAttempt[];
          notes?: string[];
        }>,
      ) => {
        const {
          id,
          type,
          samplePages,
          result,
          error: msg,
          label,
          size,
          dpi,
          isImageOnly,
          scannedWarning,
          page,
          index,
          total,
          reached,
          engine,
          attempts,
          notes,
        } = event.data;
        const pending = pendingRef.current.get(id);
        if (!pending) return;
        if (type === 'attempt') {
          pending.onAttempt?.({ label: label ?? '', size: size ?? 0, dpi: dpi ?? 0 });
          return;
        }
        if (type === 'sample') {
          pending.onSample?.({ samplePages: samplePages ?? 0, totalPages: total ?? null });
          return;
        }
        if (type === 'page') {
          pending.onPage?.(page ?? 0, total ?? null);
          return;
        }
        if (type === 'rung') {
          pending.onRung?.({
            index: index ?? 0,
            total: total ?? 0,
            label: label ?? '',
            dpi: dpi ?? 0,
            isImageOnly: isImageOnly ?? false,
            scannedWarning: scannedWarning ?? false,
          });
          return;
        }
        pendingRef.current.delete(id);
        if (result)
          pending.resolve({
            bytes: new Uint8Array(result),
            reached,
            engine,
            attempts,
            isImageOnly,
            notes,
          });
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

  /** Entry bytes, re-read from the original File handle when they were
   *  freed after a previous run (see freeEntryBytes). */
  const loadEntryBytes = async (entry: PdfEntry): Promise<Uint8Array> => {
    if (entry.bytes.byteLength > 0) return entry.bytes;
    const file = fileHandlesRef.current.get(entry.id);
    if (!file) throw new Error('This file is no longer in memory — please pick it again.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, bytes } : e)));
    return bytes;
  };

  /** Release an entry's input bytes once its result exists. The File
   *  handle stays in fileHandlesRef, so a retry re-reads on demand —
   *  holding input (139 MB) next to the result (131 MB) during
   *  Open/Share is what OOM-crashed the WebView on device. */
  const freeEntryBytes = (entryId: string) =>
    setEntries((prev) => prev.map((e) => (e.id === entryId ? { ...e, bytes: EMPTY_BYTES } : e)));

  const callWorker = (
    entry: PdfEntry,
    bytes: Uint8Array,
    request: { kind: 'preset'; quality: GsQuality } | { kind: 'target'; targetBytes: number },
    onAttempt?: (a: TargetAttempt) => void,
    onPage?: (page: number, total: number | null) => void,
    onRung?: (r: RungInfo) => void,
    onSample?: (info: { samplePages: number; totalPages: number | null }) => void,
  ): Promise<WorkerOutcome> => {
    const worker = getWorker();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // Transfer a copy: the caller's buffer must stay alive for download.
    const copy = bytes.slice(0);
    const promise = new Promise<WorkerOutcome>((resolve, reject) => {
      pendingRef.current.set(id, { resolve, reject, onAttempt, onPage, onRung, onSample });
    });
    worker.postMessage({ id, ...request, pdfData: copy.buffer, totalPages: entry.pageCount }, [
      copy.buffer as ArrayBuffer,
    ]);
    return promise;
  };

  /** Stop everything: reject in-flight calls and kill the worker. */
  const cancelRun = () => {
    cancelledRef.current = true;
    for (const [, pending] of pendingRef.current) {
      pending.reject(new Error('__cancelled__'));
    }
    pendingRef.current.clear();
    workerRef.current?.terminate();
    workerRef.current = null;
  };

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  /** Until the user edits the target fields, the default target tracks half the input size. */
  const syncDefaultTarget = (list: PdfEntry[]) => {
    if (targetTouchedRef.current) return;
    const usable = list.filter((e) => !e.error && !e.needsPassword);
    if (usable.length === 0) return;
    const total = usable.reduce((s, e) => s + e.size, 0);
    const bytes = defaultTargetBytes(total, usable.length);
    // KB keeps small-file defaults exact (no "0.5 MB" rounding surprises).
    if (bytes >= 5 * 1024 * 1024) {
      setTargetUnit('MB');
      setTargetValue((bytes / (1024 * 1024)).toFixed(1));
    } else {
      setTargetUnit('KB');
      setTargetValue(String(Math.max(1, Math.round(bytes / 1024))));
    }
  };

  const onFiles = async (files: File[]) => {
    setError(null);
    setResults({});
    const made = await Promise.all(files.map((f) => makePdfEntry(f)));
    made.forEach((e, i) => fileHandlesRef.current.set(e.id, files[i]));
    syncDefaultTarget([...entries, ...made]);
    setEntries((prev) => [...prev, ...made]);
    // Wizard flow: picking advances straight to Configure (Back returns).
    if (made.some((e) => !e.error && !e.needsPassword)) setStep('configure');
  };

  const remove = (id: string) => {
    const next = entries.filter((e) => e.id !== id);
    fileHandlesRef.current.delete(id);
    setEntries(next);
    if (next.length === 0) setStep('pick');
    syncDefaultTarget(next);
    setResults((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const run = async () => {
    cancelledRef.current = false;
    setBusy(true);
    setError(null);
    setResults({});
    setRunError(null);
    setActionNote(null);
    setActionError(null);
    setRunId((v) => v + 1);
    setRunPhase('working');
    void setKeepScreenOn(true);
    let completed = 0;
    try {
      let index = 0;
      for (const entry of compressible) {
        if (cancelledRef.current) break;
        index += 1;
        const batch = compressible.length > 1 ? `File ${index} of ${compressible.length} · ` : '';
        const prog = {
          label: mode === 'target' ? 'Compressing toward target size…' : 'Repacking losslessly…',
          fraction: null as number | null,
          detail: null as string | null,
          warning: null as string | null,
          rungIndex: 0,
          rungTotal: mode === 'target' ? ladderFor(entry.isImageOnly).length : 1,
          attemptLine: null as string | null,
          lastPage: 0,
          totalPages: entry.pageCount,
        };
        const push = () =>
          setRunProgress({
            fileName: entry.name,
            fileSize: entry.size,
            stepLabel: `${batch}${prog.label}`,
            fraction: prog.fraction,
            detail: prog.detail,
            warning: prog.warning,
          });
        push();
        const onRung = (r: RungInfo) => {
          prog.rungIndex = r.index;
          prog.rungTotal = r.total;
          prog.lastPage = 0;
          prog.warning = r.scannedWarning ? SCANNED_WARNING_TEXT : null;
          prog.label = `Trying ${r.label} (${r.index + 1}/${r.total})`;
          // Overall fraction advances rung by rung and never sits at 100%:
          // completed rungs plus this rung's page progress, over all rungs.
          prog.fraction = r.total > 0 ? r.index / r.total : null;
          push();
        };
        const onPage = (page: number, total: number | null) => {
          prog.lastPage = page;
          if (total) prog.totalPages = total;
          if (mode === 'target') {
            const pageFrac = total && total > 0 ? page / total : 0;
            prog.fraction =
              prog.rungTotal > 0 ? (prog.rungIndex + pageFrac) / prog.rungTotal : null;
            prog.detail = [prog.attemptLine, total ? `page ${page} of ${total}` : `page ${page}`]
              .filter(Boolean)
              .join(' · ');
          } else {
            prog.label = total
              ? `Compressing — page ${page} of ${total}`
              : `Compressing — page ${page}`;
            // Cap below 100% while the engine is still finishing the file.
            prog.fraction = total && total > 0 ? Math.min(0.99, page / total) : null;
          }
          push();
        };
        const onAttempt = (a: TargetAttempt) => {
          const reached = a.size <= (targetBytes ?? Number.POSITIVE_INFINITY);
          const note = isBorderlineScreenRung(entry.isImageOnly, a.dpi)
            ? ` · ${SCREEN_SCANNED_NOTE}`
            : '';
          prog.attemptLine = `${a.label}: ${formatFileSize(a.size)}, ${reached ? 'reached ✓' : 'not enough'}${note}`;
          prog.detail = [
            prog.attemptLine,
            prog.totalPages && prog.lastPage > 0
              ? `page ${prog.lastPage} of ${prog.totalPages}`
              : null,
          ]
            .filter(Boolean)
            .join(' · ');
          push();
        };
        const onSample = (info: { samplePages: number; totalPages: number | null }) => {
          prog.label = 'Estimating from sample pages…';
          prog.fraction = null;
          prog.detail = info.totalPages ? `${info.samplePages} of ${info.totalPages} pages` : null;
          push();
        };
        const finishing = () => {
          prog.label = 'Finishing…';
          prog.fraction = null;
          prog.detail = null;
          prog.warning = null;
          push();
        };
        if (mode === 'target') {
          // Ladder runs inside the worker; each rung reports progress.
          const inputBytes = await loadEntryBytes(entry);
          const outcome = await callWorker(
            entry,
            inputBytes,
            { kind: 'target', targetBytes: targetBytes ?? 0 },
            onAttempt,
            onPage,
            onRung,
            onSample,
          );
          finishing();
          const picked: SmallerResult = {
            bytes: outcome.bytes,
            engine: outcome.engine ?? 'ghostscript',
            savingsBytes: outcome.bytes.byteLength - entry.size,
          };
          const outName =
            picked.engine === 'original' ? entry.name : outputPdfName(entry.name, 'target');
          setResults((prev) => ({
            ...prev,
            [entry.id]: {
              entryId: entry.id,
              picked,
              outName,
              targetReached: outcome.reached ?? true,
              targetBytes: targetBytes ?? undefined,
              attempts: outcome.attempts,
              isImageOnly: outcome.isImageOnly ?? entry.isImageOnly,
              notes: outcome.notes,
            },
          }));
          if (picked.engine !== 'original') freeEntryBytes(entry.id);
          completed += 1;
          continue;
        }
        // One worker call: fast path → Ghostscript (+ worker-side lossless
        // repack tier) inside compressPreset, never-larger rule applied
        // there. (The repack tier used to run here on the main thread —
        // a full parse+save of the whole file on the UI thread before
        // any real work started; on a 139 MB scan that alone cost
        // minutes of freeze + memory churn.)
        const inputBytes = await loadEntryBytes(entry);
        const outcome = await callWorker(
          entry,
          inputBytes,
          { kind: 'preset', quality },
          undefined,
          onPage,
        );
        finishing();
        const picked: SmallerResult = {
          bytes: outcome.bytes,
          engine: outcome.engine ?? 'ghostscript',
          savingsBytes: outcome.bytes.byteLength - entry.size,
        };
        const outName =
          picked.engine === 'original' ? entry.name : outputPdfName(entry.name, quality);
        setResults((prev) => ({
          ...prev,
          [entry.id]: {
            entryId: entry.id,
            picked,
            outName,
            isImageOnly: entry.isImageOnly,
            notes: outcome.notes,
          },
        }));
        if (picked.engine !== 'original') freeEntryBytes(entry.id);
        completed += 1;
      }
      if (!cancelledRef.current && completed > 0) setRunPhase('done');
    } catch (err) {
      if (!cancelledRef.current) {
        setRunError(toFriendlyError(err).message);
        setRunPhase('error');
      }
    } finally {
      setBusy(false);
      void setKeepScreenOn(false);
      if (cancelledRef.current) setRunPhase('idle');
    }
  };

  const cancelFromOverlay = () => {
    cancelRun();
    setRunPhase('idle');
  };

  /** Open a result: save on-device (native) or download (web). */
  const openResult = async (r: FileResult) => {
    setActionError(null);
    setActionNote(null);
    setSavingId(r.entryId);
    try {
      if (Capacitor.isNativePlatform()) {
        const saved = await saveBytesNativeBytes(r.picked.bytes, r.outName);
        if (r.picked.bytes.byteLength <= NATIVE_VAULT_MAX_BYTES) {
          void addPersistentFile({ name: saved.name, bytes: r.picked.bytes, tool: 'compress' });
        }
        setActionNote(
          saved.directory === 'Documents'
            ? `Saved to Documents/FileBound as ${saved.name}`
            : `Saved in app storage (${saved.folderPath}) as ${saved.name}`,
        );
      } else {
        downloadBytes(r.picked.bytes, r.outName, 'application/pdf', 'compress');
      }
    } catch (err) {
      setActionError(toFriendlyError(err).message);
    } finally {
      setSavingId(null);
    }
  };

  /** Share a result via the OS sheet (native save+share, or Web Share). */
  const shareResult = async (r: FileResult) => {
    setActionError(null);
    setActionNote(null);
    setSavingId(r.entryId);
    try {
      if (Capacitor.isNativePlatform()) {
        const saved = await saveBytesNativeBytes(r.picked.bytes, r.outName);
        if (r.picked.bytes.byteLength <= NATIVE_VAULT_MAX_BYTES) {
          void addPersistentFile({ name: saved.name, bytes: r.picked.bytes, tool: 'compress' });
        }
        return;
      }
      const blob = new Blob([r.picked.bytes.slice(0).buffer as ArrayBuffer], {
        type: 'application/pdf',
      });
      const file = new File([blob], r.outName, { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: r.outName });
      } else {
        downloadBytes(r.picked.bytes, r.outName, 'application/pdf', 'compress');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') setActionError(toFriendlyError(err).message);
    } finally {
      setSavingId(null);
    }
  };

  const downloadAllZip = async () => {
    const files = entries
      .map((e) => results[e.id])
      .filter((r): r is FileResult => Boolean(r))
      // Unchanged originals are excluded — zipping them would only add
      // duplicate copies of files the user already has.
      .filter((r) => r.picked.engine !== 'original')
      .map((r) => ({ name: r.outName, bytes: r.picked.bytes }));
    if (files.length === 0) return;
    const zip = await zipFiles(files);
    downloadBytes(zip, 'filebound-compressed.zip', 'application/zip', 'compress');
  };

  return (
    <div className="space-y-6">
      {step === 'pick' && (
        <DropArea
          accept=".pdf,application/pdf"
          multiple
          onFiles={(f) => void onFiles(f)}
          title="Tap to select PDF"
          hint="Real image recompression, 100% on this device."
          disabled={busy}
        />
      )}

      {entries.length > 0 && (
        <section className={panelClass} aria-label="Compression options">
          <div className="mb-4">
            <Eyebrow>
              {entries.length} {entries.length === 1 ? 'file' : 'files'} ·{' '}
              {formatFileSize(totalBytes)}
            </Eyebrow>
          </div>

          <div className="space-y-2.5">
            {entries.map((entry) => {
              const r = results[entry.id];
              return (
                <div key={entry.id}>
                  <EntryRow entry={entry} onRemove={remove} />
                  {entry.needsPassword && (
                    <p className="mt-1 text-xs font-medium text-brick">
                      Password-protected files can’t be compressed until unlocked — use Protect
                      &amp; Unlock first.
                    </p>
                  )}
                  {r && (
                    <div
                      className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm ${
                        r.targetReached === false
                          ? 'border-amber-500/50 bg-amber-500/10'
                          : 'border-success/40 bg-success/10'
                      }`}
                    >
                      <span className="font-medium text-ink">{r.outName}</span>
                      <span className="text-ink/65">
                        {formatFileSize(entry.size)} → {formatFileSize(r.picked.bytes.byteLength)} (
                        {pctOf(entry.size, r.picked.bytes.byteLength)})
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          r.targetReached === false
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-success'
                        }`}
                      >
                        {r.targetReached === false
                          ? `Target ${formatFileSize(r.targetBytes ?? 0)} not reached — smallest possible is ${formatFileSize(r.picked.bytes.byteLength)}`
                          : r.targetReached && r.targetBytes
                            ? `Target reached · ${ENGINE_LABEL[r.picked.engine]}`
                            : ENGINE_LABEL[r.picked.engine]}
                      </span>
                      {r.notes && r.notes.length > 0 && (
                        <span className="w-full text-xs leading-relaxed text-ink/55">
                          {r.notes.join(' ')}
                        </span>
                      )}
                      {/* Unchanged results get no save action: saving would only
                          write a second copy of the identical file (" (2).pdf"). */}
                      {r.picked.engine !== 'original' && (
                        <button
                          type="button"
                          className={btnGhost}
                          onClick={() =>
                            downloadBytes(r.picked.bytes, r.outName, 'application/pdf', 'compress')
                          }
                        >
                          ↓ Download
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {step === 'pick' && (
            <div className="mt-6 space-y-3">
              <ErrorBox error={error} />
              <button
                type="button"
                className={btnPrimary}
                disabled={compressible.length === 0 || busy}
                onClick={() => setStep('configure')}
              >
                Continue
              </button>
            </div>
          )}

          {step === 'configure' && (
            <div className="mt-6 space-y-5">
              <div>
                <span className={labelClass}>How to compress</span>
                <div
                  className="flex flex-wrap gap-2"
                  role="radiogroup"
                  aria-label="Compression mode"
                >
                  {(
                    [
                      ['quality', 'Quality preset'],
                      ['target', 'Target size'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={mode === value}
                      disabled={busy}
                      onClick={() => setMode(value)}
                      className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                        mode === value
                          ? 'bg-accent text-paper'
                          : 'border border-rule bg-card text-ink hover:border-accent hover:text-accent'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                {mode === 'target' ? (
                  <div>
                    <label className={labelClass} htmlFor="cmp-target">
                      Target size (per file)
                    </label>
                    <div className="flex min-w-0 items-stretch gap-2">
                      <input
                        id="cmp-target"
                        type="number"
                        min="1"
                        step="any"
                        inputMode="decimal"
                        className={`${inputClass} min-w-0 flex-1 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                        value={targetValue}
                        disabled={busy}
                        onChange={(e) => {
                          targetTouchedRef.current = true;
                          setTargetValue(e.target.value);
                        }}
                        placeholder="10"
                      />
                      <select
                        className="w-20 shrink-0 rounded-lg border border-rule bg-paper px-2 py-2.5 text-sm text-ink focus:border-accent focus:outline-none"
                        value={targetUnit}
                        disabled={busy}
                        aria-label="Target unit"
                        onChange={(e) => {
                          targetTouchedRef.current = true;
                          setTargetUnit(e.target.value === 'KB' ? 'KB' : 'MB');
                        }}
                      >
                        <option value="MB">MB</option>
                        <option value="KB">KB</option>
                      </select>
                    </div>
                    <p className={hintClass}>
                      FileBound tries progressively lower image resolutions until the file fits — or
                      tells you the smallest size it can reach. The default target is half the
                      original size; you can change it above.
                      {targetBytes !== null && (
                        <>
                          {' '}
                          Target:{' '}
                          <strong className="text-ink">{formatFileSize(targetBytes)}</strong> per
                          file.
                        </>
                      )}
                      {targetBytes !== null && underTarget.length > 0 && (
                        <>
                          {' '}
                          {underTarget.length === compressible.length
                            ? `All selected ${compressible.length === 1 ? 'file is' : 'files are'} already under ${formatFileSize(targetBytes)} — no compression needed, ${compressible.length === 1 ? 'it stays' : 'they stay'} as-is.`
                            : `${underTarget.length} of ${compressible.length} files already under ${formatFileSize(targetBytes)} — those stay as-is.`}
                        </>
                      )}
                    </p>
                  </div>
                ) : (
                  <>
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
                            <span className="block text-sm font-semibold text-ink">
                              {info.label}
                            </span>
                            <span className="mt-0.5 block text-xs leading-relaxed text-ink/60">
                              {info.description}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className={hintClass}>
                      Everything runs on this device — nothing downloads and nothing is uploaded.
                      Large files may take a minute — the page stays responsive meanwhile.
                      {skippedLocked > 0 &&
                        ` ${skippedLocked} password-protected ${skippedLocked === 1 ? 'file was' : 'files were'} skipped.`}
                    </p>
                  </>
                )}
              </div>

              <SizeNotice totalBytes={totalBytes} />
              <ErrorBox error={error} />

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className={btnGhost}
                  disabled={busy}
                  onClick={() => setStep('pick')}
                >
                  ← Files
                </button>
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={!canRun}
                  onClick={() => void run()}
                >
                  Compress
                </button>
                {savableCount >= 2 && !busy && (
                  <button type="button" className={btnGhost} onClick={() => void downloadAllZip()}>
                    ↓ Download all (.zip)
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {runPhase === 'working' && runProgress && (
        <ProcessingProgressPage
          key={runId}
          fileName={runProgress.fileName}
          fileSizeLabel={formatFileSize(runProgress.fileSize)}
          stages={['Reading', 'Compressing', 'Finishing']}
          stageIndex={1}
          subStage={
            runProgress.detail
              ? `${runProgress.stepLabel} · ${runProgress.detail}`
              : runProgress.stepLabel
          }
          fraction={runProgress.fraction}
          totalBytes={runProgress.fileSize}
          warning={runProgress.warning}
          onCancel={cancelFromOverlay}
        />
      )}

      {runPhase === 'done' && (
        <ResultSummaryPage
          heading={entries.length === 1 ? 'Compression complete' : 'All done'}
          footer={
            <>
              {savableCount >= 2 && (
                <button type="button" className={btnGhost} onClick={() => void downloadAllZip()}>
                  ↓ Download all (.zip)
                </button>
              )}
              <button
                type="button"
                className={btnPrimary}
                onClick={() => {
                  // Wizard reset: back to a clean Pick step (results were
                  // already offered Open/Share/Download on this screen).
                  setRunPhase('idle');
                  setResults({});
                  setEntries([]);
                  fileHandlesRef.current.clear();
                  setStep('pick');
                }}
              >
                Done
              </button>
            </>
          }
        >
          <div className="space-y-3">
            {entries.map((entry) => {
              const r = results[entry.id];
              if (!r) return null;
              const after = r.picked.bytes.byteLength;
              const unchanged = r.picked.engine === 'original';
              return (
                <div key={entry.id} className="rounded-2xl border border-rule bg-card p-4">
                  <p className="truncate font-medium text-ink" title={r.outName}>
                    {r.outName}
                  </p>
                  <p className="mt-1.5 text-sm text-ink/70">
                    {formatFileSize(entry.size)} →{' '}
                    <strong className="text-ink">{formatFileSize(after)}</strong>
                    {!unchanged && <> · {pctOf(entry.size, after)} saved</>}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-ink/60">
                    {unchanged
                      ? "Couldn't make this file any smaller — the original is unchanged."
                      : r.targetReached === false
                        ? `Target ${formatFileSize(r.targetBytes ?? 0)} not reached — smallest possible is ${formatFileSize(after)}. ${ENGINE_LABEL[r.picked.engine]}.`
                        : `${ENGINE_LABEL[r.picked.engine]}.${r.targetReached ? ` Target reached (${formatFileSize(r.targetBytes ?? 0)}).` : ''}`}
                  </p>
                  {r.notes && r.notes.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5 text-xs leading-relaxed text-ink/55">
                      {r.notes.map((n, i) => (
                        <li key={i}>· {n}</li>
                      ))}
                    </ul>
                  )}
                  {r.attempts && r.attempts.length > 0 && (
                    <ul className="mt-2 space-y-0.5 text-xs leading-relaxed text-ink/65">
                      {r.attempts.map((a, i) => (
                        <li key={i}>
                          {a.label}: {formatFileSize(a.size)},{' '}
                          {a.size <= (r.targetBytes ?? Number.POSITIVE_INFINITY)
                            ? 'reached ✓'
                            : 'not enough'}
                          {isBorderlineScreenRung(r.isImageOnly ?? false, a.dpi)
                            ? ` · ${SCREEN_SCANNED_NOTE}`
                            : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                  {r.attempts &&
                    r.attempts.length > 0 &&
                    needsScannedWarning(
                      r.isImageOnly ?? false,
                      r.attempts[r.attempts.length - 1].dpi,
                    ) && (
                      <div className="mt-2">
                        <Notice tone="warn">{SCANNED_WARNING_TEXT}</Notice>
                      </div>
                    )}
                  {/* Unchanged files: nothing new to save — offering Open/Share
                      here would write a duplicate copy (" (2).pdf") of the
                      original. The text above already says so plainly. */}
                  {!unchanged && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={btnPrimary}
                        disabled={savingId === r.entryId}
                        onClick={() => void openResult(r)}
                      >
                        {savingId === r.entryId ? 'Saving…' : 'Open'}
                      </button>
                      <button
                        type="button"
                        className={btnGhost}
                        disabled={savingId === r.entryId}
                        onClick={() => void shareResult(r)}
                      >
                        {savingId === r.entryId ? 'Saving…' : 'Share'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {actionNote && <p className="mt-4 text-center text-sm text-success">{actionNote}</p>}
          {actionError && (
            <p className="mt-4 text-center text-sm font-medium text-brick">{actionError}</p>
          )}
        </ResultSummaryPage>
      )}

      {runPhase === 'error' && (
        <ProcessingScreen
          heading="Compression failed"
          footer={
            <>
              <button type="button" className={btnPrimary} onClick={() => void run()}>
                Retry
              </button>
              <button type="button" className={btnGhost} onClick={() => setRunPhase('idle')}>
                Close
              </button>
            </>
          }
        >
          <p className="text-center text-[15px] leading-relaxed text-ink/75">
            {runError ?? 'Something went wrong while compressing.'}
          </p>
        </ProcessingScreen>
      )}
    </div>
  );
}
