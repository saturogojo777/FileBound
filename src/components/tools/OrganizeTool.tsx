import { useCallback, useEffect, useRef, useState } from 'react';
import { extractPages, loadPdf, organizePdf, outputPdfName } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { downloadBytes, makePdfEntry, unlockEntry } from '../../ui/files';
import { renderPageThumbnail } from '../../ui/render';
import { setKeepScreenOn } from '../../ui/native-chrome';
import {
  DropArea,
  EntryRow,
  ErrorBox,
  Eyebrow,
  Notice,
  ProcessingProgressPage,
  ResultSummaryPage,
  SizeNotice,
  btnPrimary,
  btnSmall,
  hintClass,
  isSizeBlocked,
  panelClass,
  useObjectUrl,
} from './shared';

interface PageTile {
  sourceIndex: number;
  /** User rotation delta in degrees (0/90/180/270), composed with the page's own rotation by the lib. */
  delta: number;
  baseRotation: number;
  widthPt: number;
  heightPt: number;
  deleted: boolean;
}

const STAGE_W = 230;
const STAGE_H = 190;

function norm(delta: number): number {
  return ((delta % 360) + 360) % 360;
}

/** Lazily-rendered thumbnail (IntersectionObserver) with rotate-aware fit. */
function Thumb({ entry, tile }: { entry: PdfEntry; tile: PageTile }) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((r) => r.isIntersecting)) {
          observer.disconnect();
          renderPageThumbnail(entry.bytes, tile.sourceIndex + 1, {
            password: entry.password,
            targetWidth: 360,
          })
            .then((url) => {
              if (!cancelled) setSrc(url);
            })
            .catch(() => {
              if (!cancelled) setFailed(true);
            });
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(node);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [entry, tile.sourceIndex]);

  const swapped = norm(tile.delta) % 180 !== 0;
  const ew = swapped ? tile.heightPt : tile.widthPt;
  const eh = swapped ? tile.widthPt : tile.heightPt;
  const scale = Math.min(STAGE_W / Math.max(1, ew), STAGE_H / Math.max(1, eh));
  const fitW = Math.max(24, ew * scale);
  const fitH = Math.max(24, eh * scale);

  return (
    <div
      ref={ref}
      className="relative mx-auto overflow-hidden rounded bg-white"
      style={{ width: STAGE_W, height: STAGE_H }}
      aria-hidden="true"
    >
      {src && !tile.deleted ? (
        <img
          src={src}
          alt=""
          className="absolute top-1/2 left-1/2 shadow-sm"
          style={{
            // Box is sized to the *swapped* footprint, then rotated into
            // place — the visual result is a correctly rotated page.
            width: fitH,
            height: fitW,
            transform: `translate(-50%, -50%) rotate(${norm(tile.delta)}deg)`,
            objectFit: 'fill',
          }}
        />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-xs font-medium text-muted">
          {failed ? 'Preview unavailable' : tile.deleted ? 'Deleted' : 'Loading preview…'}
        </span>
      )}
    </div>
  );
}

/**
 * Rotate & Reorder: thumbnail PageGrid with drag reorder, per-page and
 * multi-select rotate/delete, and extract-selected. One organizePdf
 * pass applies everything losslessly.
 */
export default function OrganizeTool() {
  const [entry, setEntry] = useState<PdfEntry | null>(null);
  const [tiles, setTiles] = useState<PageTile[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Uint8Array | null>(null);
  const resultUrl = useObjectUrl(result);
  const dragFrom = useRef<number | null>(null);

  const reset = () => {
    setResult(null);
    setError(null);
  };

  const initPages = useCallback(async (e: PdfEntry) => {
    const doc = await loadPdf(e.bytes, e.password ? { password: e.password } : {});
    const built: PageTile[] = doc.getPages().map((page, i) => {
      const { width, height } = page.getSize();
      return {
        sourceIndex: i,
        delta: 0,
        baseRotation: page.getRotation().angle,
        widthPt: width,
        heightPt: height,
        deleted: false,
      };
    });
    setTiles(built);
    setSelected(new Set());
  }, []);

  const onFiles = async (files: File[]) => {
    const first = files[0];
    if (!first) return;
    reset();
    const made = await makePdfEntry(first);
    setEntry(made);
    setTiles([]);
    if (!made.error && !made.needsPassword && made.pageCount !== null) {
      try {
        await initPages(made);
      } catch (err) {
        setError(err);
      }
    }
  };

  const onUnlock = async (e: PdfEntry, password: string) => {
    const updated = await unlockEntry(e, password);
    setEntry(updated);
    reset();
    await initPages(updated);
  };

  const ready = entry !== null && tiles.length > 0;
  const kept = tiles.filter((t) => !t.deleted);
  const deletedCount = tiles.length - kept.length;
  const rotatedCount = tiles.filter((t) => norm(t.delta) !== 0).length;
  const movedCount = tiles.filter((t, pos) => t.sourceIndex !== pos).length;
  const hasChanges = deletedCount > 0 || rotatedCount > 0 || movedCount > 0;

  const patchTiles = (sourceIndices: Set<number>, patch: (t: PageTile) => PageTile) => {
    setTiles((prev) => prev.map((t) => (sourceIndices.has(t.sourceIndex) ? patch(t) : t)));
    reset();
  };

  const toggleSelect = (sourceIndex: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(sourceIndex)) next.delete(sourceIndex);
      else next.add(sourceIndex);
      return next;
    });
  };

  const applyToSelected = (patch: (t: PageTile) => PageTile) => {
    if (selected.size === 0) return;
    patchTiles(selected, patch);
  };

  const moveTile = (fromPos: number, toPos: number) => {
    setTiles((prev) => {
      const next = [...prev];
      const [item] = next.splice(fromPos, 1);
      next.splice(toPos, 0, item);
      return next;
    });
    reset();
  };

  const apply = async () => {
    if (!entry || kept.length === 0) return;
    setBusy(true);
    setError(null);
    setResult(null);
    void setKeepScreenOn(true);
    try {
      const rotations = new Map<number, number>();
      for (const t of kept) if (norm(t.delta) !== 0) rotations.set(t.sourceIndex, t.delta);
      const out = await organizePdf(entry.bytes, {
        order: kept.map((t) => t.sourceIndex),
        deleteIndices: tiles.filter((t) => t.deleted).map((t) => t.sourceIndex),
        rotations,
        ...(entry.password ? { password: entry.password } : {}),
      });
      setResult(out);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      void setKeepScreenOn(false);
    }
  };

  const extractSelected = async () => {
    if (!entry) return;
    setBusy(true);
    setError(null);
    void setKeepScreenOn(true);
    try {
      const picked = tiles
        .filter((t) => selected.has(t.sourceIndex) && !t.deleted)
        .map((t) => t.sourceIndex);
      const out = await extractPages(
        entry.bytes,
        picked,
        entry.password ? { password: entry.password } : {},
      );
      downloadBytes(out, outputPdfName(entry.name, 'extracted'), 'application/pdf', 'organize');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      void setKeepScreenOn(false);
    }
  };

  const canApply = ready && kept.length > 0 && !isSizeBlocked(entry?.size ?? 0) && !busy;

  return (
    <div className="space-y-6">
      {busy && (
        <ProcessingProgressPage
          fileName={entry?.name}
          stages={['Reading', 'Applying changes', 'Finishing']}
          stageIndex={1}
          subStage="Building your rearranged PDF…"
          totalBytes={entry?.size}
        />
      )}

      {result && resultUrl && entry && (
        <ResultSummaryPage
          heading="Changes applied"
          detail={`${kept.length} ${kept.length === 1 ? 'page' : 'pages'} in the new file`}
          beforeBytes={entry.size}
          afterBytes={result.byteLength}
          pageCount={kept.length}
          caveat="Bookmarks and form fields aren't carried over when pages are copied into a new file."
          openHref={resultUrl}
          openName={outputPdfName(entry.name, 'reordered')}
          openLabel="Download rearranged PDF"
          primaryAction={{
            label: 'Save a copy',
            onClick: () =>
              downloadBytes(
                result,
                outputPdfName(entry.name, 'reordered'),
                'application/pdf',
                'organize',
              ),
          }}
          onClose={() => setResult(null)}
        />
      )}

      <DropArea
        accept=".pdf,application/pdf"
        onFiles={(f) => void onFiles(f)}
        title="Tap to select PDF"
        hint="Drag tiles to reorder. Rotate the strays, delete the blanks, extract a selection."
        disabled={busy}
      />

      {entry && (
        <section className={panelClass} aria-label="Page arrangement">
          <div className="space-y-2.5">
            <EntryRow
              entry={entry}
              onRemove={() => {
                setEntry(null);
                setTiles([]);
                setSelected(new Set());
                reset();
              }}
              onUnlock={onUnlock}
            />
          </div>

          {ready && (
            <>
              <div className="mt-6 flex flex-wrap items-center gap-2">
                <Eyebrow>
                  {tiles.length} {tiles.length === 1 ? 'page' : 'pages'}
                  {deletedCount > 0 ? ` · ${deletedCount} deleted` : ''}
                  {rotatedCount > 0 ? ` · ${rotatedCount} rotated` : ''}
                  {movedCount > 0 ? ` · ${movedCount} moved` : ''}
                  {selected.size > 0 ? ` · ${selected.size} selected` : ''}
                </Eyebrow>
                <span className="mx-1 text-muted">|</span>
                <button
                  type="button"
                  className={btnSmall}
                  disabled={selected.size === 0 || busy}
                  onClick={() => applyToSelected((t) => ({ ...t, delta: norm(t.delta + 90) }))}
                >
                  ⟳ Rotate selected 90°
                </button>
                <button
                  type="button"
                  className={btnSmall}
                  disabled={selected.size === 0 || busy}
                  onClick={() => applyToSelected((t) => ({ ...t, delta: norm(t.delta - 90) }))}
                >
                  ⟲ Rotate selected −90°
                </button>
                <button
                  type="button"
                  className={btnSmall}
                  disabled={selected.size === 0 || busy}
                  onClick={() => applyToSelected((t) => ({ ...t, deleted: !t.deleted }))}
                >
                  Delete / restore selected
                </button>
                <button
                  type="button"
                  className={btnSmall}
                  disabled={selected.size === 0 || busy}
                  onClick={() => void extractSelected()}
                >
                  Extract selected →
                </button>
              </div>
              <p className={hintClass}>
                Tip: tick several pages, then rotate or delete them all at once. Drag a tile to move
                it. Nothing changes in your file until you apply.
              </p>

              <ol className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {tiles.map((tile, pos) => {
                  const isSel = selected.has(tile.sourceIndex);
                  return (
                    <li
                      key={tile.sourceIndex}
                      draggable={!busy}
                      onDragStart={() => {
                        dragFrom.current = pos;
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragFrom.current !== null && dragFrom.current !== pos)
                          moveTile(dragFrom.current, pos);
                        dragFrom.current = null;
                      }}
                      className={`rounded-xl border bg-paper p-3 transition ${
                        isSel ? 'border-accent ring-1 ring-accent' : 'border-rule'
                      } ${tile.deleted ? 'opacity-55' : ''}`}
                    >
                      <div className="mb-2 flex items-center gap-2">
                        <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink/70">
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => toggleSelect(tile.sourceIndex)}
                            className="h-4 w-4 accent-[#22505a]"
                          />
                          Page {tile.sourceIndex + 1}
                        </label>
                        <span className="ml-auto flex items-center gap-1.5">
                          {norm(tile.delta) !== 0 && (
                            <span className="rounded-full bg-accent-tint px-2 py-0.5 text-[11px] font-semibold text-accent">
                              ⟳ {norm(tile.delta)}°
                            </span>
                          )}
                          <button
                            type="button"
                            className={btnSmall}
                            aria-label={`Move page ${tile.sourceIndex + 1} earlier`}
                            disabled={busy || pos === 0}
                            onClick={() => moveTile(pos, pos - 1)}
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            className={btnSmall}
                            aria-label={`Move page ${tile.sourceIndex + 1} later`}
                            disabled={busy || pos === tiles.length - 1}
                            onClick={() => moveTile(pos, pos + 1)}
                          >
                            →
                          </button>
                          <button
                            type="button"
                            className={btnSmall}
                            aria-label={`Rotate page ${tile.sourceIndex + 1} clockwise`}
                            disabled={busy}
                            onClick={() =>
                              patchTiles(new Set([tile.sourceIndex]), (t) => ({
                                ...t,
                                delta: norm(t.delta + 90),
                              }))
                            }
                          >
                            ⟳
                          </button>
                          <button
                            type="button"
                            className={btnSmall}
                            aria-label={`Rotate page ${tile.sourceIndex + 1} counter-clockwise`}
                            disabled={busy}
                            onClick={() =>
                              patchTiles(new Set([tile.sourceIndex]), (t) => ({
                                ...t,
                                delta: norm(t.delta - 90),
                              }))
                            }
                          >
                            ⟲
                          </button>
                          <button
                            type="button"
                            className={btnSmall}
                            aria-label={`${tile.deleted ? 'Restore' : 'Delete'} page ${tile.sourceIndex + 1}`}
                            disabled={busy}
                            onClick={() =>
                              patchTiles(new Set([tile.sourceIndex]), (t) => ({
                                ...t,
                                deleted: !t.deleted,
                              }))
                            }
                          >
                            {tile.deleted ? 'Restore' : 'Delete'}
                          </button>
                        </span>
                      </div>
                      <Thumb entry={entry} tile={tile} />
                    </li>
                  );
                })}
              </ol>

              {kept.length === 0 && (
                <div className="mt-5">
                  <Notice tone="warn">
                    Every page is marked deleted — restore at least one page to continue.
                  </Notice>
                </div>
              )}

              <div className="mt-6 space-y-3">
                <SizeNotice totalBytes={entry.size} />
                <ErrorBox error={error} />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className={btnPrimary}
                    disabled={!canApply}
                    onClick={() => void apply()}
                  >
                    Apply changes
                  </button>
                </div>
                {hasChanges && !result && (
                  <p className={hintClass}>
                    Your arrangement isn’t saved into the file yet — Apply creates a new PDF with{' '}
                    {kept.length} {kept.length === 1 ? 'page' : 'pages'}.
                  </p>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
