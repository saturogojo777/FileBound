import { useMemo, useState } from 'react';
import {
  coverageWarning,
  describeRanges,
  extractPages,
  formatFileSize,
  groupsFromAfter,
  groupsFromCuts,
  groupsFromEveryN,
  outputPdfName,
  parsePageRanges,
  parseSplitGroups,
  slugifyBaseName,
  splitPdf,
} from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { downloadBytes, makePdfEntry, unlockEntry, zipFiles } from '../../ui/files';
import { setKeepScreenOn } from '../../ui/native-chrome';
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

type Mode = 'ranges' | 'chips' | 'after' | 'every-n' | 'every-page' | 'extract';

interface PartResult {
  name: string;
  bytes: Uint8Array;
}

interface Validation {
  ok: boolean;
  summary: string;
  warning?: string;
}

/** True when the typed ranges mention pages past the end of the document. */
function hasOverflow(text: string, maxPages: number): boolean {
  return (text.match(/\d+/g) ?? []).some((n) => parseInt(n, 10) > maxPages);
}

/**
 * Split: page-range groups → separate PDFs (ZIP), tap-to-split chips,
 * split-after / every-N chunking, every-page mode, or a single
 * extracted selection. The range parser validates inline so mistakes
 * are caught before any processing starts.
 */
export default function SplitTool() {
  const [entry, setEntry] = useState<PdfEntry | null>(null);
  const [mode, setMode] = useState<Mode>('ranges');
  const [rangesText, setRangesText] = useState('1-3, 4-6');
  const [afterText, setAfterText] = useState('1');
  const [everyNText, setEveryNText] = useState('5');
  const [cuts, setCuts] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [parts, setParts] = useState<PartResult[]>([]);
  const [single, setSingle] = useState<Uint8Array | null>(null);
  const singleUrl = useObjectUrl(single);

  const clearResults = () => {
    setParts([]);
    setSingle(null);
    setError(null);
  };

  const reset = () => {
    setCuts([]);
    clearResults();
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

  const toggleCut = (page: number) => {
    clearResults();
    setCuts((prev) =>
      prev.includes(page) ? prev.filter((c) => c !== page) : [...prev, page].sort((a, b) => a - b),
    );
  };

  const ready = entry !== null && !entry.error && !entry.needsPassword && entry.pageCount !== null;
  const maxPages = entry?.pageCount ?? 0;

  const groupsForMode = (pageCount: number): number[][] => {
    switch (mode) {
      case 'every-page':
        return Array.from({ length: pageCount }, (_, i) => [i]);
      case 'chips':
        return groupsFromCuts(pageCount, new Set(cuts));
      case 'after':
        return groupsFromAfter(pageCount, parseInt(afterText, 10));
      case 'every-n':
        return groupsFromEveryN(pageCount, parseInt(everyNText, 10));
      default:
        return parseSplitGroups(rangesText, pageCount, { clamp: true });
    }
  };

  // Inline validation mirrors the parser the button will use.
  const validation: Validation | null = useMemo(() => {
    if (!ready) return null;
    try {
      if (mode === 'every-page') {
        return { ok: true, summary: `${maxPages} files — one per page` };
      }
      if (mode === 'chips') {
        if (cuts.length === 0) {
          return { ok: false, summary: 'Tap a page to mark where a file ends.' };
        }
        const groups = groupsFromCuts(maxPages, new Set(cuts));
        return {
          ok: true,
          summary: `${groups.length} files: ${groups.map((g) => describeRanges(g)).join(' · ')}`,
        };
      }
      if (mode === 'after') {
        const n = parseInt(afterText, 10);
        if (!Number.isInteger(n)) {
          return { ok: false, summary: 'Type the page number to split after.' };
        }
        const groups = groupsFromAfter(maxPages, n);
        return {
          ok: true,
          summary: `2 files: pages ${describeRanges(groups[0])} · ${describeRanges(groups[1])}`,
        };
      }
      if (mode === 'every-n') {
        const n = parseInt(everyNText, 10);
        if (!Number.isInteger(n)) {
          return { ok: false, summary: 'Type how many pages each file should hold.' };
        }
        const groups = groupsFromEveryN(maxPages, n);
        return {
          ok: true,
          summary: `${groups.length} ${groups.length === 1 ? 'file' : 'files'} of up to ${n} pages`,
        };
      }
      if (mode === 'ranges') {
        const groups = parseSplitGroups(rangesText, maxPages, { clamp: true });
        const summary = groups.map((g) => describeRanges(g)).join(' · ');
        const warnings = [
          coverageWarning(groups, maxPages),
          hasOverflow(rangesText, maxPages)
            ? `Ranges past page ${maxPages} were trimmed to page ${maxPages}`
            : null,
        ].filter(Boolean);
        return {
          ok: true,
          summary: `${groups.length} ${groups.length === 1 ? 'file' : 'files'}: ${summary}`,
          warning: warnings.length ? warnings.join(' · ') : undefined,
        };
      }
      const picked = parsePageRanges(rangesText, maxPages, { preserveOrder: true, clamp: true });
      return {
        ok: true,
        summary: picked.length ? `Extracting ${describeRanges(picked)}` : 'No pages selected',
        warning: hasOverflow(rangesText, maxPages)
          ? `Ranges past page ${maxPages} were trimmed to page ${maxPages}`
          : undefined,
      };
    } catch (err) {
      return { ok: false, summary: err instanceof Error ? err.message : 'Invalid ranges' };
    }
  }, [ready, mode, rangesText, afterText, everyNText, cuts, maxPages]);

  const canRun = ready && validation?.ok && !isSizeBlocked(entry?.size ?? 0) && !busy;

  const run = async () => {
    if (!entry || entry.pageCount === null) return;
    setBusy(true);
    setError(null);
    setParts([]);
    setSingle(null);
    void setKeepScreenOn(true);
    try {
      const password = entry.password;
      if (mode === 'extract') {
        const picked = parsePageRanges(rangesText, entry.pageCount, {
          preserveOrder: true,
          clamp: true,
        });
        setSingle(await extractPages(entry.bytes, picked, password ? { password } : {}));
      } else {
        const groups = groupsForMode(entry.pageCount);
        const outs = await splitPdf(
          entry.bytes,
          groups.filter((g) => g.length > 0),
          password ? { password } : {},
        );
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
      void setKeepScreenOn(false);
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
          caveat="Pages keep their original quality — nothing is re-compressed."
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
          caveat="Pages keep their original quality — nothing is re-compressed."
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
                      ['chips', 'Tap pages to split'],
                      ['after', 'Split after page…'],
                      ['every-n', 'Every N pages'],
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

              {(mode === 'ranges' || mode === 'extract') && (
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
                      clearResults();
                    }}
                    className={inputClass}
                    placeholder={mode === 'ranges' ? '1-3, 4-6, 9' : '2, 5-7'}
                  />
                  <p className={hintClass}>
                    {mode === 'ranges'
                      ? 'Comma-separated groups become separate files. Example: 1-3, 4-6 makes two PDFs. Ranges past the last page are trimmed automatically.'
                      : 'All selected pages go into a single new PDF, in the order typed.'}{' '}
                    This document has {maxPages} {maxPages === 1 ? 'page' : 'pages'}.
                  </p>
                </div>
              )}

              {mode === 'chips' && (
                <div>
                  <span className={labelClass}>Tap a page to end a file there</span>
                  <div
                    className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto pr-1"
                    role="group"
                    aria-label="Split points"
                  >
                    {Array.from({ length: maxPages }, (_, i) => i).map((p) => {
                      const isCut = cuts.includes(p);
                      const isLast = p === maxPages - 1;
                      return (
                        <button
                          key={p}
                          type="button"
                          disabled={isLast}
                          aria-pressed={isCut}
                          aria-label={`Split after page ${p + 1}`}
                          onClick={() => toggleCut(p)}
                          className={`h-11 min-w-11 rounded-lg border px-2 text-sm font-medium transition ${
                            isCut
                              ? 'border-accent bg-accent text-paper'
                              : 'border-rule bg-card text-ink hover:border-accent hover:text-accent'
                          } ${isLast ? 'opacity-40 hover:border-rule hover:text-ink' : ''}`}
                        >
                          {p + 1}
                        </button>
                      );
                    })}
                  </div>
                  <p className={hintClass}>
                    Dark pages end a file — the next page starts a new one. The last page never
                    needs a mark.
                  </p>
                </div>
              )}

              {mode === 'after' && (
                <div>
                  <label className={labelClass} htmlFor="split-after">
                    Split after page
                  </label>
                  <input
                    id="split-after"
                    type="text"
                    inputMode="numeric"
                    value={afterText}
                    onChange={(e) => {
                      setAfterText(e.target.value.replace(/[^\d]/g, ''));
                      clearResults();
                    }}
                    className={inputClass}
                    placeholder="1"
                  />
                  <p className={hintClass}>
                    Makes two files: pages 1 up to the page you pick, and everything after. This
                    document has {maxPages} {maxPages === 1 ? 'page' : 'pages'}.
                  </p>
                </div>
              )}

              {mode === 'every-n' && (
                <div>
                  <label className={labelClass} htmlFor="split-every-n">
                    Pages per file
                  </label>
                  <input
                    id="split-every-n"
                    type="text"
                    inputMode="numeric"
                    value={everyNText}
                    onChange={(e) => {
                      setEveryNText(e.target.value.replace(/[^\d]/g, ''));
                      clearResults();
                    }}
                    className={inputClass}
                    placeholder="5"
                  />
                  <p className={hintClass}>
                    Chops the document into consecutive files of this many pages. The last file may
                    be shorter.
                  </p>
                </div>
              )}

              {validation &&
                (validation.ok ? (
                  <>
                    <p className={hintClass}>→ {validation.summary}</p>
                    {validation.warning && (
                      <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                        {validation.warning}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-xs font-medium text-brick">{validation.summary}</p>
                ))}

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
