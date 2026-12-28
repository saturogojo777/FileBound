import { useEffect, useMemo, useState } from 'react';
import {
  loadPdf,
  outputPdfName,
  parsePageRanges,
  sniffImageFormat,
  watermarkPdf,
} from '../../lib';
import type { WatermarkLayout } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { makePdfEntry } from '../../ui/files';
import { renderPageThumbnail } from '../../ui/render';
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

/**
 * Browser Canvas fallback for watermark text the standard PDF font
 * cannot encode (CJK, emoji, …): render to a transparent PNG at 4×
 * supersample and stamp that instead (LocalPDF pattern).
 */
async function renderTextToPng(
  text: string,
  opts: { fontSize: number; colorHex: string },
): Promise<Uint8Array | null> {
  try {
    const scale = 4;
    const fontPx = Math.max(16, opts.fontSize * scale);
    const measurer = document.createElement('canvas').getContext('2d');
    if (!measurer) return null;
    measurer.font = `600 ${fontPx}px Inter, sans-serif`;
    const textW = Math.ceil(measurer.measureText(text).width);
    const pad = Math.ceil(fontPx * 0.35);
    const canvas = document.createElement('canvas');
    canvas.width = textW + pad * 2;
    canvas.height = Math.ceil(fontPx * 1.5) + pad;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.font = `600 ${fontPx}px Inter, sans-serif`;
    ctx.fillStyle = opts.colorHex;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, pad, canvas.height / 2);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Watermark: text or image stamp, diagonal/centre/tiled, live preview
 * on page 1. Encrypted files must be unlocked first (the lib loads
 * without a password here by design — Protect & Unlock tool).
 */
export default function WatermarkTool() {
  const [entry, setEntry] = useState<PdfEntry | null>(null);
  const [mode, setMode] = useState<'text' | 'image'>('text');
  const [text, setText] = useState('CONFIDENTIAL');
  const [layout, setLayout] = useState<WatermarkLayout>('diagonal');
  const [rotation, setRotation] = useState(-30);
  const [opacityPct, setOpacityPct] = useState(35);
  const [fontSize, setFontSize] = useState(48);
  const [color, setColor] = useState('#22505A');
  const [pageMode, setPageMode] = useState<'all' | 'custom'>('all');
  const [pageText, setPageText] = useState('1-2');
  const [imageBytes, setImageBytes] = useState<Uint8Array | null>(null);
  const [imageName, setImageName] = useState('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewAspect, setPreviewAspect] = useState<number | null>(null);
  const [pageWidthPt, setPageWidthPt] = useState(612);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Uint8Array | null>(null);
  const resultUrl = useObjectUrl(result);
  const imageMime =
    imageBytes && sniffImageFormat(imageBytes) === 'jpeg' ? 'image/jpeg' : 'image/png';
  const imageUrl = useObjectUrl(imageBytes, imageMime);

  const reset = () => {
    setResult(null);
    setError(null);
  };

  const onFiles = async (files: File[]) => {
    const first = files[0];
    if (!first) return;
    reset();
    setPreview(null);
    const made = await makePdfEntry(first);
    setEntry(made);
  };

  // Page-1 preview + page width (for scale-accurate overlay).
  useEffect(() => {
    if (!entry || entry.error || entry.needsPassword || entry.pageCount === null) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const doc = await loadPdf(entry.bytes);
        const w = doc.getPages()[0]?.getSize().width ?? 612;
        if (!cancelled) setPageWidthPt(w);
        const url = await renderPageThumbnail(entry.bytes, 1, { targetWidth: 720 });
        if (!cancelled) setPreview(url);
      } catch {
        if (!cancelled) setPreview(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [entry]);

  const onWatermarkImage = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setImageError(null);
    reset();
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (sniffImageFormat(bytes) === 'unknown') {
      setImageError('That isn’t a PNG or JPEG. Convert it to PNG/JPG first.');
      setImageBytes(null);
      return;
    }
    setImageBytes(bytes);
    setImageName(file.name);
  };

  const locked = entry?.needsPassword ?? false;
  const ready = entry !== null && !entry.error && !locked;

  const pageIndices = useMemo(() => {
    if (!ready || pageMode === 'all' || entry?.pageCount === null) return undefined;
    try {
      return parsePageRanges(pageText, entry.pageCount);
    } catch {
      return undefined;
    }
  }, [ready, pageMode, pageText, entry?.pageCount]);

  const pageError = useMemo(() => {
    if (pageMode !== 'custom' || !ready || entry?.pageCount === null) return null;
    try {
      parsePageRanges(pageText, entry.pageCount);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Invalid page range';
    }
  }, [pageMode, pageText, ready, entry?.pageCount]);

  const canRun =
    ready &&
    !busy &&
    !isSizeBlocked(entry?.size ?? 0) &&
    !pageError &&
    (mode === 'text' ? text.trim().length > 0 : imageBytes !== null);

  const apply = async () => {
    if (!entry) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const out = await watermarkPdf(entry.bytes, {
        ...(mode === 'text'
          ? { text: text.trim(), fontSize, color, renderTextToPng }
          : { imageBytes: imageBytes! }),
        layout,
        rotation,
        opacity: opacityPct / 100,
        ...(pageIndices ? { pageIndices } : {}),
      });
      setResult(out);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  // Preview overlay font size: scale points → preview pixels.
  const previewFontPx = Math.max(8, fontSize * (720 / Math.max(1, pageWidthPt)));

  return (
    <div className="space-y-6">
      {busy && entry && (
        <ProcessingProgressPage
          fileName={entry.name}
          stages={['Reading', 'Stamping', 'Finishing']}
          stageIndex={1}
          subStage="Adding the watermark on this device…"
          totalBytes={entry.size}
        />
      )}

      {result && resultUrl && entry && (
        <ResultSummaryPage
          heading="Watermark added"
          beforeBytes={entry.size}
          afterBytes={result.byteLength}
          pageCount={entry.pageCount ?? undefined}
          openHref={resultUrl}
          openName={outputPdfName(entry.name, 'watermarked')}
          openLabel="Download watermarked PDF"
          onClose={() => setResult(null)}
        />
      )}

      <DropArea
        accept=".pdf,application/pdf"
        onFiles={(f) => void onFiles(f)}
        title="Tap to select PDF"
        hint="The stamp goes on every page unless you choose otherwise."
        disabled={busy}
      />

      {entry && (
        <section className={panelClass} aria-label="Watermark options">
          <div className="space-y-2.5">
            <EntryRow
              entry={entry}
              onRemove={() => {
                setEntry(null);
                reset();
              }}
            />
          </div>

          {entry.error && (
            <div className="mt-4">
              <Notice tone="error">{entry.error}</Notice>
            </div>
          )}
          {locked && (
            <div className="mt-4 space-y-2">
              <Notice tone="warn">
                This PDF needs its password to open. Unlock it first with the{' '}
                <a
                  className="font-semibold text-accent underline underline-offset-2"
                  href="/protect/"
                >
                  Protect &amp; Unlock tool
                </a>
                , then come back to add your watermark.
              </Notice>
            </div>
          )}

          {ready && (
            <div className="mt-6 space-y-5">
              <div>
                <span className={labelClass}>Stamp</span>
                <div className="flex gap-2" role="radiogroup" aria-label="Watermark type">
                  {(['text', 'image'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={mode === m}
                      onClick={() => {
                        setMode(m);
                        reset();
                      }}
                      className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                        mode === m
                          ? 'bg-accent text-paper'
                          : 'border border-rule bg-card text-ink hover:border-accent hover:text-accent'
                      }`}
                    >
                      {m === 'text' ? 'Text' : 'Image'}
                    </button>
                  ))}
                </div>
              </div>

              {mode === 'text' ? (
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label className={labelClass} htmlFor="wm-text">
                      Text
                    </label>
                    <input
                      id="wm-text"
                      type="text"
                      className={inputClass}
                      value={text}
                      maxLength={80}
                      onChange={(e) => {
                        setText(e.target.value);
                        reset();
                      }}
                      placeholder="CONFIDENTIAL"
                    />
                    <p className={hintClass}>
                      Any characters are fine — unusual scripts are rendered as an image stamp.
                    </p>
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="wm-color">
                      Colour
                    </label>
                    <div className="flex items-center gap-3">
                      <input
                        id="wm-color"
                        type="color"
                        value={color}
                        onChange={(e) => {
                          setColor(e.target.value);
                          reset();
                        }}
                        className="h-11 w-16 cursor-pointer rounded-lg border border-rule bg-paper"
                      />
                      <span className="text-sm text-ink/70">{color.toUpperCase()}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <label className={labelClass} htmlFor="wm-image-file">
                    PNG/JPEG image
                  </label>
                  <input
                    id="wm-image-file"
                    type="file"
                    accept="image/png,image/jpeg"
                    className="block w-full text-sm text-ink/70 file:mr-3 file:rounded-full file:border file:border-rule file:bg-card file:px-4 file:py-2 file:text-sm file:font-medium file:text-ink hover:file:border-accent"
                    onChange={(e) => {
                      void onWatermarkImage(e.target.files ? Array.from(e.target.files) : []);
                      e.target.value = '';
                    }}
                  />
                  {imageName && imageBytes && (
                    <p className={hintClass}>Stamping “{imageName}” (fitted to each page).</p>
                  )}
                  {imageError && (
                    <p className="mt-1.5 text-xs font-medium text-brick">{imageError}</p>
                  )}
                </div>
              )}

              <div className="grid gap-5 sm:grid-cols-4">
                <div>
                  <span className={labelClass} id="wm-layout-label">
                    Layout
                  </span>
                  <div
                    role="group"
                    aria-labelledby="wm-layout-label"
                    className="flex gap-1 rounded-lg border border-rule bg-paper p-1"
                  >
                    {(
                      [
                        ['diagonal', 'Diagonal'],
                        ['center', 'Centre'],
                        ['tiled', 'Tiled'],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={layout === value}
                        onClick={() => {
                          setLayout(value);
                          reset();
                        }}
                        className={`flex-1 rounded-md px-2 py-2 text-sm font-medium transition ${
                          layout === value
                            ? 'bg-accent text-paper shadow-sm'
                            : 'text-ink/70 hover:text-accent'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className={labelClass} htmlFor="wm-rotation">
                    Angle: {rotation}°
                  </label>
                  <input
                    id="wm-rotation"
                    type="range"
                    min={-90}
                    max={90}
                    step={5}
                    value={rotation}
                    onChange={(e) => {
                      setRotation(Number(e.target.value));
                      reset();
                    }}
                    className="w-full accent-[#22505a]"
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="wm-opacity">
                    Opacity: {opacityPct}%
                  </label>
                  <input
                    id="wm-opacity"
                    type="range"
                    min={5}
                    max={100}
                    step={5}
                    value={opacityPct}
                    onChange={(e) => {
                      setOpacityPct(Number(e.target.value));
                      reset();
                    }}
                    className="w-full accent-[#22505a]"
                  />
                </div>
                {mode === 'text' ? (
                  <div>
                    <label className={labelClass} htmlFor="wm-size">
                      Size: {fontSize} pt
                    </label>
                    <input
                      id="wm-size"
                      type="range"
                      min={12}
                      max={160}
                      step={2}
                      value={fontSize}
                      onChange={(e) => {
                        setFontSize(Number(e.target.value));
                        reset();
                      }}
                      className="w-full accent-[#22505a]"
                    />
                  </div>
                ) : (
                  <div>
                    <span className={labelClass}>Pages</span>
                    <p className={hintClass}>
                      Image is centred and scaled to fit within 80% of the page.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <span className={labelClass}>Apply to</span>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex gap-2" role="radiogroup" aria-label="Pages">
                    {(
                      [
                        ['all', 'All pages'],
                        ['custom', 'Specific pages'],
                      ] as const
                    ).map(([v, l]) => (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={pageMode === v}
                        onClick={() => {
                          setPageMode(v);
                          reset();
                        }}
                        className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                          pageMode === v
                            ? 'bg-accent text-paper'
                            : 'border border-rule bg-card text-ink hover:border-accent hover:text-accent'
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                  {pageMode === 'custom' && (
                    <input
                      type="text"
                      value={pageText}
                      onChange={(e) => {
                        setPageText(e.target.value);
                        reset();
                      }}
                      className={`${inputClass} max-w-44`}
                      placeholder="1-3, 5"
                      aria-label="Page ranges to stamp"
                    />
                  )}
                </div>
                {pageError && <p className="mt-1.5 text-xs font-medium text-brick">{pageError}</p>}
              </div>

              {preview && (
                <div>
                  <span className={labelClass}>Preview — page 1</span>
                  <div
                    className="relative mx-auto max-w-md isolate overflow-hidden rounded-lg border border-rule bg-white"
                    style={previewAspect ? { aspectRatio: String(previewAspect) } : undefined}
                  >
                    <img
                      src={preview}
                      alt="First page preview"
                      className="block h-full w-full object-contain"
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                          setPreviewAspect(img.naturalWidth / img.naturalHeight);
                        }
                      }}
                    />
                    <div
                      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
                      aria-hidden="true"
                    >
                      {mode === 'text' && layout === 'tiled' ? (
                        <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-10 px-6">
                          {Array.from({ length: 9 }).map((_, i) => (
                            <span
                              key={i}
                              className="font-semibold whitespace-nowrap"
                              style={{
                                fontSize: previewFontPx,
                                color,
                                opacity: opacityPct / 100,
                                transform: `rotate(${rotation}deg)`,
                              }}
                            >
                              {text.trim() || 'WATERMARK'}
                            </span>
                          ))}
                        </div>
                      ) : mode === 'text' ? (
                        <span
                          className="font-semibold whitespace-nowrap"
                          style={{
                            fontSize: previewFontPx,
                            color,
                            opacity: opacityPct / 100,
                            transform: `rotate(${rotation}deg)`,
                          }}
                        >
                          {text.trim() || 'WATERMARK'}
                        </span>
                      ) : imageUrl ? (
                        <img
                          src={imageUrl}
                          alt=""
                          className="max-h-[70%] max-w-[70%] object-contain"
                          style={{ opacity: opacityPct / 100, transform: `rotate(${rotation}deg)` }}
                        />
                      ) : null}
                    </div>
                  </div>
                  <p className={hintClass}>
                    Approximation only — the stamp is drawn by the PDF engine itself.
                  </p>
                </div>
              )}

              <SizeNotice totalBytes={entry.size} />
              <ErrorBox error={error} />
              <button
                type="button"
                className={btnPrimary}
                disabled={!canRun}
                onClick={() => void apply()}
              >
                Add watermark
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
