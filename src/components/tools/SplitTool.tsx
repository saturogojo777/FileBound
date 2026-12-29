import { useMemo, useState } from 'react';
import {
  describeRanges,
  extractPages,
  formatFileSize,
  outputPdfName,
  parsePageRanges,
  parseSplitGroups,
  slugifyBaseName,
  splitPdf,
} from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { downloadBytes, makePdfEntry, unlockEntry, zipFiles } from '../../ui/files';
import {
  DropArea,
  EntryRow,
  ErrorBox,
  ProcessingProgressPage,
  ResultSummaryPage,
  SizeNotice,
  btnPrimary,
  hintClass,
  inputClass,
  isSizeBlocked,
  labelClass,
  panelClass,
  useObjectUrl,
} from './shared';

type Mode = 'ranges' | 'every-page' | 'extract';

interface PartResult {
  name: string;
  bytes: Uint8Array;
}

/**
 * Split: page-range groups → separate PDFs (ZIP), every-page mode, or a
 * single extracted selection. The range parser validates inline so
 * mistakes are caught before any processing starts.
 */
export default function SplitTool() {
  const [entry, setEntry] = useState<PdfEntry | null>(null);
  const [mode, setMode] = useState<Mode>('ranges');
  const [rangesText, setRangesText] = useState('1-3, 4-6');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [parts, setParts] = useState<PartResult[]>([]);
  const [single, setSingle] = useState<Uint8Array | null>(null);
  const singleUrl = useObjectUrl(single);

  const reset = () => {
    setParts([]);
    setSingle(null);
    setError(null);
  };

  const onFiles = async (files: File[]) => {
    const first = files[0];
    if (!first) return;
    reset();
    setEntry(await makePdfEntry(first));
  };

  const onUnlock = async (e: PdfEntry, password: string) => {
    setEntry(await unlockEntry(e, password));
    reset();
  };

  const ready = entry !== null && !entry.error && !entry.needsPassword && entry.pageCount !== null;
  const maxPages = entry?.pageCount ?? 0;

  // Inline validation mirrors the parser the button will use.
  const validation = useMemo(() => {
    if (!ready) return null;
    try {
      if (mode === 'every-page') {
        return { ok: true as const, summary: `${maxPages} files — one per page` };
      }
      if (mode === 'ranges') {
        const groups = parseSplitGroups(rangesText, maxPages);
        const summary = groups.map((g) => describeRanges(g)).join(' · ');
        return {
          ok: true as const,
          summary: `${groups.length} ${groups.length === 1 ? 'file' : 'files'}: ${summary}`,
        };
      }
      const picked = parsePageRanges(rangesText, maxPages);
      return {
        ok: true as const,
        summary: picked.length ? `Extracting ${describeRanges(picked)}` : 'No pages selected',
      };
    } catch (err) {
      return { ok: false as const, summary: err instanceof Error ? err.message : 'Invalid ranges' };
    }
  }, [ready, mode, rangesText, maxPages]);

  const canRun = ready && validation?.ok && !isSizeBlocked(entry?.size ?? 0) && !busy;

  const run = async () => {
    if (!entry || entry.pageCount === null) return;
    setBusy(true);
    setError(null);
    setParts([]);
    setSingle(null);
    try {
      const password = entry.password;
      if (mode === 'extract') {
        const picked = parsePageRanges(rangesText, entry.pageCount, { preserveOrder: true });
        setSingle(await extractPages(entry.bytes, picked, password ? { password } : {}));
      } else {
        const groups =
          mode === 'every-page'
            ? entry.pageCount > 0
              ? Array.from({ length: entry.pageCount }, (_, i) => [i])
              : []
            : parseSplitGroups(rangesText, entry.pageCount);
        const outs = await splitPdf(entry.bytes, groups, password ? { password } : {});
        setParts(
          outs.map((bytes, i) => ({
            name: outputPdfName(entry.name, `part-${String(i + 1).padStart(2, '0')}`),
            bytes,
          })),
        );
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const downloadZip = async () => {
    if (!entry || parts.length === 0) return;
    const zip = await zipFiles(parts);
    downloadBytes(zip, `${slugifyBaseName(entry.name)}-split.zip`, 'application/zip', 'split');
  };

  return (
    <div className="space-y-6">
      {busy && (
        <ProcessingProgressPage
          fileName={entry?.name}
          stages={['Reading', 'Splitting', 'Packing up']}
          stageIndex={1}
          subStage={
            mode === 'extract'
              ? 'Extracting the selected pages…'
              : mode === 'every-page'
                ? 'Splitting every page into its own file…'
                : 'Splitting into separate files…'
          }
          totalBytes={entry?.size}
        />
      )}

      {single && singleUrl && entry && (
        <ResultSummaryPage
          heading="Split complete"
          detail="Extracted pages in one new file"
          beforeBytes={entry.size}
          afterBytes={single.byteLength}
          caveat="Bookmarks and form fields aren't carried over when pages are copied into a new file."
          openHref={singleUrl}
          openName={outputPdfName(entry.name, 'extracted')}
          openLabel="Download extracted PDF"
          onClose={() => setSingle(null)}
        />
      )}

      {parts.length > 0 && entry && (
        <ResultSummaryPage
          heading="Split complete"
          detail={`${parts.length} ${parts.length === 1 ? 'file' : 'files'} created`}
          beforeBytes={entry.size}
          afterBytes={parts.reduce((s, p) => s + p.bytes.byteLength, 0)}
          pageCount={entry.pageCount ?? undefined}
          caveat="Bookmarks and form fields aren't carried over when pages are copied into new files."
          primaryAction={{
            label: `Download all as ZIP (${formatFileSize(parts.reduce((s, p) => s + p.bytes.byteLength, 0))})`,
            onClick: () => void downloadZip(),
          }}
          onClose={() => setParts([])}
        >
          <ul className="space-y-1.5 text-sm text-ink/75">
            {parts.map((p) => (
              <li key={p.name} className="flex justify-between gap-4">
                <span className="truncate">{p.name}</span>
                <span className="text-muted">{formatFileSize(p.bytes.byteLength)}</span>
              </li>
            ))}
          </ul>
        </ResultSummaryPage>
      )}

      <DropArea
        accept=".pdf,application/pdf"
        onFiles={(f) => void onFiles(f)}
        title="Tap to select PDF"
        hint="One file at a time here — split it into as many pieces as you need."
        disabled={busy}
      />

      {entry && (
        <section className={panelClass} aria-label="Split options">
          <div className="space-y-2.5">
            <EntryRow
              entry={entry}
              onRemove={() => {
                setEntry(null);
                reset();
              }}
              onUnlock={onUnlock}
            />
          </div>

          {ready && (
            <div className="mt-6 space-y-5">
              <div>
                <span className={labelClass}>How to split</span>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Split mode">
                  {(
                    [
                      ['ranges', 'Ranges → separate files'],
                      ['every-page', 'Every page as its own file'],
                      ['extract', 'Extract pages (one file)'],
                    ] as [Mode, string][]
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={mode === value}
                      onClick={() => {
                        setMode(value);
                        reset();
                      }}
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

              {mode !== 'every-page' && (
                <div>
                  <label className={labelClass} htmlFor="split-ranges">
                    {mode === 'ranges' ? 'Page ranges (one group per file)' : 'Pages to extract'}
                  </label>
                  <input
                    id="split-ranges"
                    type="text"
                    value={rangesText}
                    onChange={(e) => {
                      setRangesText(e.target.value);
                      reset();
                    }}
                    className={inputClass}
                    placeholder={mode === 'ranges' ? '1-3, 4-6, 9' : '2, 5-7'}
                  />
                  <p className={hintClass}>
                    {mode === 'ranges'
                      ? 'Comma-separated groups become separate files. Example: 1-3, 4-6 makes two PDFs.'
                      : 'All selected pages go into a single new PDF, in the order typed.'}{' '}
                    This document has {maxPages} {maxPages === 1 ? 'page' : 'pages'}.
                  </p>
                </div>
              )}

              {validation && (
                <p className={validation.ok ? hintClass : 'mt-1 text-xs font-medium text-brick'}>
                  {validation.ok ? `→ ${validation.summary}` : validation.summary}
                </p>
              )}

              <SizeNotice totalBytes={entry.size} />
              <ErrorBox error={error} />

              <button
                type="button"
                className={btnPrimary}
                disabled={!canRun}
                onClick={() => void run()}
              >
                {mode === 'extract' ? 'Extract pages' : 'Split PDF'}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
