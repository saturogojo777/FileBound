import { useEffect, useRef, useState } from 'react';
import {
  buildSearchablePdf,
  formatFileSize,
  getBrowserOcrEngine,
  outputPdfName,
  pdfHasExtractableText,
  slugifyBaseName,
  validateTrainedDataFile,
} from '../../lib';
import type { BrowserOcrEngine, OcrStageInfo } from '../../lib';
import { setKeepScreenOn } from '../../ui/native-chrome';
import type { OcrPageImage, PreparedOcrPage } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { downloadBytes, makePdfEntry, unlockEntry } from '../../ui/files';
import { renderPageForOcr } from '../../ui/render';
import {
  DropArea,
  EntryRow,
  ErrorBox,
  Notice,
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

type Phase = 'idle' | 'checking' | 'ready' | 'running' | 'done' | 'error';

/**
 * OCR: 300-DPI render → Tesseract.js (self-hosted; English built in,
 * Urdu via a user-picked urd.traineddata) with per-page progress,
 * engine stage telemetry, cancel, and a persistent worker reused
 * across runs. Output is a searchable PDF (page
 * images + invisible text layer) plus a .txt — the honest browser
 * trade-off: pages are rasterised, so already-digital PDFs should
 * keep their original (we detect an existing text layer and warn).
 */
export default function OcrTool() {
  const [entry, setEntry] = useState<PdfEntry | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [hasText, setHasText] = useState<boolean | null>(null);
  const [force, setForce] = useState(false);
  const [langMode, setLangMode] = useState<'en' | 'en-ur'>('en');
  const [urduFile, setUrduFile] = useState<File | null>(null);
  const [urduError, setUrduError] = useState<string | null>(null);
  const [stageInfo, setStageInfo] = useState<OcrStageInfo | null>(null);
  const withUrdu = langMode === 'en-ur';
  const [pageTotal, setPageTotal] = useState(0);
  const [pageDone, setPageDone] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [resultPdf, setResultPdf] = useState<Uint8Array | null>(null);
  const [resultText, setResultText] = useState('');
  const resultUrl = useObjectUrl(resultPdf);
  const engineRef = useRef<BrowserOcrEngine | null>(null);
  const cancelRef = useRef(false);

  // The engine is cached module-wide (persistent worker reuse, BUG-19):
  // unmounting only detaches the stage listener — the worker stays
  // warm for the next visit instead of paying engine startup again.
  useEffect(() => {
    return () => {
      if (engineRef.current) engineRef.current.onStage = null;
    };
  }, []);

  const reset = () => {
    cancelRef.current = true;
    setStageInfo(null);
    setPhase('idle');
    setHasText(null);
    setForce(false);
    setPageDone(0);
    setResultPdf(null);
    setResultText('');
    setError(null);
  };

  const checkTextLayer = async (e: PdfEntry) => {
    if (e.error || e.needsPassword || e.pageCount === null) return;
    setPhase('checking');
    try {
      const found = await pdfHasExtractableText(
        e.bytes,
        e.password ? { password: e.password } : {},
      );
      setHasText(found);
      setPhase('ready');
    } catch {
      // If the check itself fails, OCR can still proceed — treat as no text.
      setHasText(false);
      setPhase('ready');
    }
  };

  const onFiles = async (files: File[]) => {
    const first = files[0];
    if (!first) return;
    reset();
    const made = await makePdfEntry(first);
    setEntry(made);
    void checkTextLayer(made);
  };

  const onUnlock = async (e: PdfEntry, password: string) => {
    const updated = await unlockEntry(e, password);
    setEntry(updated);
    reset();
    void checkTextLayer(updated);
  };

  const remove = () => {
    reset();
    setEntry(null);
  };

  const busy = phase === 'running' || phase === 'checking';
  const canRun =
    entry !== null &&
    !entry.error &&
    !entry.needsPassword &&
    entry.pageCount !== null &&
    hasText !== null &&
    (!hasText || force) &&
    (!withUrdu || urduFile !== null) &&
    !isSizeBlocked(entry.size) &&
    !busy;

  const run = async () => {
    if (!entry || entry.pageCount === null) return;
    cancelRef.current = false;
    setPhase('running');
    setError(null);
    setResultPdf(null);
    setResultText('');
    setPageTotal(entry.pageCount);
    setPageDone(0);
    setStageInfo(null);
    void setKeepScreenOn(true);
    try {
      const engine = await getBrowserOcrEngine({
        ...(withUrdu && urduFile ? { urduTrainedData: urduFile } : {}),
        onStage: (info) => setStageInfo(info),
      });
      engineRef.current = engine;
      const prepared: PreparedOcrPage[] = [];
      const texts: string[] = [];
      for (let page = 1; page <= entry.pageCount; page++) {
        if (cancelRef.current) throw new Error('cancelled');
        const image: OcrPageImage = await renderPageForOcr(entry.bytes, page, {
          password: entry.password,
        });
        const recognised = await engine.recognize(image.jpegBytes);
        texts.push(recognised.text);
        prepared.push({ ...image, words: recognised.words });
        setPageDone(page);
      }
      if (cancelRef.current) throw new Error('cancelled');
      const pdf = await buildSearchablePdf(prepared);
      setResultPdf(pdf);
      setResultText(texts.join('\n\n').trim());
      setPhase('done');
    } catch (err) {
      if (err instanceof Error && err.message === 'cancelled') {
        setPhase('ready');
      } else {
        setError(err);
        setPhase('error');
      }
    } finally {
      if (engineRef.current) engineRef.current.onStage = null;
      setStageInfo(null);
      void setKeepScreenOn(false);
    }
  };

  const cancel = () => {
    cancelRef.current = true;
  };

  return (
    <div className="space-y-6">
      <DropArea
        accept=".pdf,application/pdf"
        onFiles={(f) => void onFiles(f)}
        title="Tap to select PDF"
        hint="English built in; Urdu available with its language file. Pages are processed one by one, on this device."
        disabled={busy}
      />

      {entry && (
        <section className={panelClass} aria-label="OCR options">
          <div className="space-y-2.5">
            <EntryRow entry={entry} onRemove={remove} onUnlock={onUnlock} />
          </div>

          {entry.error && (
            <div className="mt-4">
              <Notice tone="error">{entry.error}</Notice>
            </div>
          )}

          {entry.password && phase !== 'running' && (
            <p className={hintClass}>
              Note: the searchable copy will not be password-protected — it’s a new file.
            </p>
          )}

          {phase === 'checking' && entry && (
            <ProcessingProgressPage
              fileName={entry.name}
              stages={['Checking', 'Recognising text', 'Building PDF']}
              stageIndex={0}
              subStage="Checking whether this PDF already has a text layer…"
              totalBytes={entry.size}
            />
          )}

          {hasText && phase !== 'running' && phase !== 'done' && (
            <div className="mt-4 space-y-2">
              <Notice tone="warn">
                This PDF already has selectable text, so OCR probably isn’t needed. Running it
                anyway replaces every page with a picture of the page plus a new text layer —
                original text selection, links and quality can be lost.
              </Notice>
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
                <input
                  type="checkbox"
                  checked={force}
                  onChange={(e) => setForce(e.target.checked)}
                  className="h-4 w-4 accent-[#22505a]"
                />
                OCR anyway (rasterise pages)
              </label>
            </div>
          )}

          {phase !== 'running' && (
            <div className="mt-5">
              <span className={labelClass}>Recognition language</span>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="OCR language">
                {(
                  [
                    ['en', 'English only'],
                    ['en-ur', 'English + Urdu'],
                  ] as ['en' | 'en-ur', string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={langMode === value}
                    disabled={busy}
                    onClick={() => setLangMode(value)}
                    className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                      langMode === value
                        ? 'bg-accent text-paper'
                        : 'border border-rule bg-card text-ink hover:border-accent hover:text-accent'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {withUrdu && (
                <div className="mt-3">
                  <label className={labelClass} htmlFor="ocr-urdu-file">
                    Urdu language data file
                  </label>
                  <input
                    id="ocr-urdu-file"
                    type="file"
                    accept=".traineddata,.traineddata.gz"
                    disabled={busy}
                    className={inputClass}
                    onChange={(e) => {
                      const picked = e.target.files?.[0] ?? null;
                      if (!picked) {
                        setUrduFile(null);
                        setUrduError(null);
                        return;
                      }
                      const problem = validateTrainedDataFile(picked);
                      setUrduError(problem);
                      setUrduFile(problem ? null : picked);
                    }}
                  />
                  <p className={hintClass}>
                    Pick <strong className="text-ink">urd.traineddata</strong> from the Tesseract
                    tessdata collection. It is read once, on this device, and never uploaded.
                  </p>
                  {urduFile && (
                    <p className={hintClass}>
                      Selected: {urduFile.name} · {formatFileSize(urduFile.size)}
                    </p>
                  )}
                  {urduError && <p className="mt-1 text-xs font-medium text-brick">{urduError}</p>}
                </div>
              )}
            </div>
          )}

          {phase === 'running' && (
            <ProcessingProgressPage
              fileName={entry.name}
              stages={['Checking', 'Recognising text', 'Building PDF']}
              stageIndex={1}
              subStage={
                stageInfo?.stage === 'starting-engine'
                  ? 'Starting the OCR engine…'
                  : stageInfo?.stage === 'loading-language'
                    ? withUrdu
                      ? 'Loading English and Urdu language data…'
                      : 'Loading the English language data…'
                    : pageTotal > 0
                      ? `Recognising page ${Math.min(pageDone + 1, pageTotal)} of ${pageTotal}${stageInfo?.stage === 'recognizing' && stageInfo.progress !== null ? ` · ${Math.round(stageInfo.progress * 100)}%` : ''}`
                      : 'Recognising text…'
              }
              fraction={pageTotal > 0 ? pageDone / pageTotal : null}
              pageCurrent={pageDone}
              pageTotal={pageTotal}
              totalBytes={entry.size}
              hint="The OCR engine and English data live on this device — nothing downloads. Urdu uses the file you picked."
              onCancel={cancel}
            />
          )}

          <div className="mt-5 space-y-3">
            <SizeNotice totalBytes={entry.size} />
            <ErrorBox error={error} />
            {phase !== 'running' && (
              <button
                type="button"
                className={btnPrimary}
                disabled={!canRun}
                onClick={() => void run()}
              >
                Make searchable (OCR)
              </button>
            )}

            {phase === 'done' && resultPdf && entry && (
              <ResultSummaryPage
                heading="OCR complete"
                detail={`${formatFileSize(resultPdf.byteLength)} searchable PDF · ${resultText.length.toLocaleString()} characters recognised`}
                beforeBytes={entry.size}
                afterBytes={resultPdf.byteLength}
                pageCount={entry.pageCount ?? undefined}
                caveat="Pages are pictures with a hidden text layer, so keep your original for perfect fidelity."
                openHref={resultUrl ?? undefined}
                openName={outputPdfName(entry.name, 'ocr')}
                openLabel="Download searchable PDF"
                secondaryAction={
                  resultText
                    ? {
                        label: 'Plain text (.txt)',
                        onClick: () =>
                          downloadBytes(
                            new TextEncoder().encode(resultText),
                            `${slugifyBaseName(entry.name)}.txt`,
                            'text/plain',
                            'ocr',
                          ),
                      }
                    : undefined
                }
                onClose={() => setPhase('ready')}
              />
            )}
          </div>
        </section>
      )}
    </div>
  );
}
