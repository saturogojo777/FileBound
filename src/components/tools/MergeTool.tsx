import { useCallback, useEffect, useRef, useState } from 'react';
import { formatFileSize, mergePdfs, outputPdfName, unlockPdf } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { downloadBytes, makePdfEntry, unlockEntry } from '../../ui/files';
import { renderPageThumbnail } from '../../ui/render';
import { setKeepScreenOn } from '../../ui/native-chrome';
import {
  DropArea,
  EntryRow,
  ErrorBox,
  Eyebrow,
  ProcessingProgressPage,
  ResultSummaryPage,
  SizeNotice,
  btnGhost,
  btnPrimary,
  hintClass,
  isSizeBlocked,
  panelClass,
  useObjectUrl,
} from './shared';

/**
 * Merge: multi-file intake with first-page thumbnails, drag/arrows
 * reorder, sort-by-name. Locked files are unlocked in-memory first
 * (unlockPdf → plain bytes) so each keeps its own password.
 */
export default function MergeTool() {
  const [entries, setEntries] = useState<PdfEntry[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Uint8Array | null>(null);
  const resultUrl = useObjectUrl(result);
  const dragFrom = useRef<number | null>(null);

  const totalBytes = entries.reduce((s, e) => s + e.size, 0);
  const usable = entries.filter((e) => !e.error);
  const blockedByPassword = usable.some((e) => e.needsPassword);
  const canMerge = usable.length >= 1 && !blockedByPassword && !isSizeBlocked(totalBytes) && !busy;

  const loadThumb = useCallback(async (entry: PdfEntry) => {
    if (entry.error || entry.needsPassword || entry.pageCount === null) return;
    try {
      const url = await renderPageThumbnail(entry.bytes, 1, {
        password: entry.password,
        targetWidth: 168,
      });
      setThumbs((t) => ({ ...t, [entry.id]: url }));
    } catch {
      // Thumbnail is decorative — a failure never blocks merging.
    }
  }, []);

  const onFiles = async (files: File[]) => {
    setError(null);
    setResult(null);
    const made = await Promise.all(files.map((f) => makePdfEntry(f)));
    setEntries((prev) => [...prev, ...made]);
    for (const entry of made) void loadThumb(entry);
  };

  const onUnlock = async (entry: PdfEntry, password: string) => {
    const updated = await unlockEntry(entry, password);
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? updated : e)));
    void loadThumb(updated);
  };

  const remove = (id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
    setResult(null);
  };

  const move = (from: number, to: number) => {
    setEntries((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
    setResult(null);
  };

  const sortByName = () => {
    setEntries((prev) => [...prev].sort((a, b) => a.name.localeCompare(b.name)));
    setResult(null);
  };

  const merge = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    void setKeepScreenOn(true);
    try {
      const plains: Uint8Array[] = [];
      for (const entry of entries) {
        if (entry.error) continue;
        plains.push(entry.password ? await unlockPdf(entry.bytes, entry.password) : entry.bytes);
      }
      const out = await mergePdfs(plains);
      setResult(out);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      void setKeepScreenOn(false);
    }
  };

  useEffect(() => {
    return () => setThumbs({});
  }, []);

  return (
    <div className="space-y-6">
      {busy && (
        <ProcessingProgressPage
          fileName={entries[0]?.name}
          stages={['Reading files', 'Merging', 'Finishing']}
          stageIndex={1}
          subStage="Merging PDFs on this device…"
          totalBytes={totalBytes}
        />
      )}

      {result && resultUrl && (
        <ResultSummaryPage
          heading="Merge complete"
          detail={`${entries.length} ${entries.length === 1 ? 'file' : 'files'} combined`}
          beforeBytes={totalBytes}
          afterBytes={result.byteLength}
          pageCount={entries.reduce((s, e) => s + (e.pageCount ?? 0), 0) || undefined}
          caveat="Bookmarks and form fields aren't carried over when pages are copied into a new file."
          openHref={resultUrl}
          openName={outputPdfName(entries[0]?.name ?? 'document.pdf', 'merged')}
          openLabel="Download merged PDF"
          primaryAction={{
            label: 'Save a copy',
            onClick: () =>
              downloadBytes(
                result,
                outputPdfName(entries[0]?.name ?? 'document.pdf', 'merged'),
                'application/pdf',
                'merge',
              ),
          }}
          onClose={() => setResult(null)}
        />
      )}

      <DropArea
        accept=".pdf,application/pdf"
        multiple
        onFiles={(f) => void onFiles(f)}
        title="Tap to select PDFs"
        hint="Add as many as you like — the order below is the order in the merged file."
        disabled={busy}
      />

      {entries.length > 0 && (
        <section className={panelClass} aria-label="Files to merge">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Eyebrow>
              {entries.length} {entries.length === 1 ? 'file' : 'files'} ·{' '}
              {formatFileSize(totalBytes)}
            </Eyebrow>
            <button type="button" className={btnGhost} onClick={sortByName} disabled={busy}>
              Sort by name A–Z
            </button>
          </div>

          <div className="space-y-2.5">
            {entries.map((entry, i) => (
              <div
                key={entry.id}
                draggable={!busy}
                onDragStart={() => {
                  dragFrom.current = i;
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragFrom.current !== null && dragFrom.current !== i)
                    move(dragFrom.current, i);
                  dragFrom.current = null;
                }}
                className="list-none"
              >
                <div className="flex gap-2 sm:gap-3">
                  <div
                    aria-hidden="true"
                    title="Drag to reorder"
                    className="flex w-6 shrink-0 cursor-grab items-center justify-center text-muted select-none"
                  >
                    ⠿
                  </div>
                  {thumbs[entry.id] ? (
                    <img
                      src={thumbs[entry.id]}
                      alt=""
                      className="h-16 w-11 shrink-0 rounded border border-rule bg-white object-cover object-top sm:h-20 sm:w-14"
                    />
                  ) : (
                    <div className="flex h-16 w-11 shrink-0 items-center justify-center rounded border border-dashed border-rule bg-paper text-[10px] font-semibold text-muted sm:h-20 sm:w-14">
                      PDF
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <EntryRow entry={entry} onRemove={remove} onUnlock={onUnlock} />
                    <div className="mt-1.5 flex gap-1.5">
                      <button
                        type="button"
                        className="grid h-9 w-10 place-items-center rounded-lg border border-rule bg-card text-base leading-none text-ink transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={i === 0 || busy}
                        onClick={() => move(i, i - 1)}
                        aria-label={`Move ${entry.name} up`}
                        title="Move up"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="grid h-9 w-10 place-items-center rounded-lg border border-rule bg-card text-base leading-none text-ink transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={i === entries.length - 1 || busy}
                        onClick={() => move(i, i + 1)}
                        aria-label={`Move ${entry.name} down`}
                        title="Move down"
                      >
                        ↓
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 space-y-3">
            <SizeNotice totalBytes={totalBytes} />
            {blockedByPassword && (
              <p className={hintClass}>
                One or more PDFs need their password above before they can be merged.
              </p>
            )}
            <ErrorBox error={error} />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className={btnPrimary}
                disabled={!canMerge}
                onClick={() => void merge()}
              >
                Merge PDFs
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
