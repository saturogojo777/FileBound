import { useEffect, useRef, useState } from 'react';
import {
  buildSearchablePdf,
  createBrowserOcrRecognizer,
  formatFileSize,
  outputPdfName,
  pdfHasExtractableText,
  slugifyBaseName,
} from '../../lib';
import type { BrowserOcrEngine } from '../../lib';
import type { OcrPageImage, PreparedOcrPage } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { downloadBytes, makePdfEntry, unlockEntry } from '../../ui/files';
import { renderPageForOcr } from '../../ui/render';
import {
  DropArea,
  EntryRow,
  ErrorBox,
  Notice,
  SizeNotice,
  Spinner,
  btnGhost,
  btnPrimary,
  hintClass,
  isSizeBlocked,
  panelClass,
  useObjectUrl,
} from './shared';

type Phase = 'idle' | 'checking' | 'ready' | 'running' | 'done' | 'error';

/**
 * OCR: 300-DPI render → Tesseract.js (self-hosted, english) with
 * per-page progress and cancel. Output is a searchable PDF (page
 * images + invisible text layer) plus a .txt — the honest browser
 * trade-off: pages are rasterised, so already-digital PDFs should
 * keep their original (we detect an existing text layer and warn).
 */
export default function OcrTool() {
  const [entry, setEntry] = useState<PdfEntry | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [hasText, setHasText] = useState<boolean | null>(null);
  const [force, setForce] = useState(false);
  const [pageTotal, setPageTotal] = useState(0);
  const [pageDone, setPageDone] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [resultPdf, setResultPdf] = useState<Uint8Array | null>(null);
  const [resultText, setResultText] = useState('');
  const resultUrl = useObjectUrl(resultPdf);
  const engineRef = useRef<BrowserOcrEngine | null>(null);
  const cancelRef = useRef(false);

  const stopEngine = async () => {
    const engine = engineRef.current;
    engineRef.current = null;
    if (engine) {
      try {
        await engine.terminate();
      } catch {
        // worker already gone — fine
      }
    }
  };

  useEffect(() => {
    return () => {
      void stopEngine();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reset = () => {
    cancelRef.current = true;
    void stopEngine();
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
    try {
      const engine = await createBrowserOcrRecognizer();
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
      await stopEngine();
    }
  };

  const cancel = () => {
    cancelRef.current = true;
  };

  const pct = pageTotal > 0 ? Math.round((pageDone / pageTotal) * 100) : 0;

  return (
    <div className="space-y-6">
      <DropArea
        accept=".pdf,application/pdf"
        onFiles={(f) => void onFiles(f)}
        title="Drop a scanned PDF to OCR"
        hint="English recognition at launch. Pages are processed one by one, on this device."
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

          {phase === 'checking' && (
            <div className="mt-4">
              <Spinner label="Checking whether this PDF already has a text layer…" />
            </div>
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

          {phase === 'running' && (
            <div className="mt-5 space-y-2.5" aria-live="polite">
              <div className="flex items-center justify-between gap-3">
                <Spinner
                  label={`Recognising page ${Math.min(pageDone + 1, pageTotal)} of ${pageTotal}…`}
                />
                <button type="button" className={btnGhost} onClick={cancel}>
                  Cancel
                </button>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-rule/60">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className={hintClass}>
                First run downloads the English OCR model (≈2 MB) once; after that it works offline.
              </p>
            </div>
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
                {phase === 'checking' ? <Spinner label="Checking…" /> : 'Make searchable (OCR)'}
              </button>
            )}

            {phase === 'done' && resultPdf && entry && (
              <div className="space-y-3">
                <Notice tone="info">
                  Done — {formatFileSize(resultPdf.byteLength)} searchable PDF with{' '}
                  {resultText.length.toLocaleString()} characters of recognised text. Pages are
                  pictures with a hidden text layer, so keep your original for perfect fidelity.
                </Notice>
                <div className="flex flex-wrap gap-3">
                  {resultUrl && (
                    <a
                      className={btnPrimary}
                      href={resultUrl}
                      download={outputPdfName(entry.name, 'ocr')}
                    >
                      ↓ Searchable PDF
                    </a>
                  )}
                  <button
                    type="button"
                    className={btnGhost}
                    disabled={!resultText}
                    onClick={() =>
                      downloadBytes(
                        new TextEncoder().encode(resultText),
                        `${slugifyBaseName(entry.name)}.txt`,
                        'text/plain',
                      )
                    }
                  >
                    ↓ Plain text (.txt)
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
