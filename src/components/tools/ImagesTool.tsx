import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { formatFileSize, imagesToPdf, outputPdfName, sniffImageFormat } from '../../lib';
import type { ImageOrientation, ImagePageSize } from '../../lib';
import { uid } from '../../ui/files';
import {
  DropArea,
  ErrorBox,
  Eyebrow,
  ProcessingProgressPage,
  ResultSummaryPage,
  SizeNotice,
  btnPrimary,
  btnSmall,
  hintClass,
  inputClass,
  isSizeBlocked,
  labelClass,
  panelClass,
  useObjectUrl,
} from './shared';

interface ImageEntry {
  id: string;
  name: string;
  file: File;
  bytes: Uint8Array;
  thumbUrl: string;
  width: number;
  height: number;
  rotation: number; // 0 | 90 | 180 | 270 (clockwise)
  error?: string;
}

/** Decode any browser-supported image into a bitmap (WebP/GIF/HEIC-in-Safari transcoding path). */
async function decodeImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file);
  } catch {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  }
}

function bitmapSize(img: ImageBitmap | HTMLImageElement): { w: number; h: number } {
  return 'width' in img ? { w: img.width, h: img.height } : { w: 0, h: 0 };
}

/**
 * Render an image (optionally rotated by 90° steps) to PNG bytes via
 * Canvas. Only used when the source isn't directly embeddable PNG/JPEG
 * or the user rotated it — untouched JPEGs stay byte-identical.
 */
async function toPngBytes(
  img: ImageBitmap | HTMLImageElement,
  rotationDeg: number,
): Promise<Uint8Array> {
  const { w, h } = bitmapSize(img);
  const swapped = rotationDeg % 180 !== 0;
  const canvas = document.createElement('canvas');
  canvas.width = swapped ? h : w;
  canvas.height = swapped ? w : h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotationDeg * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('Could not convert that image.');
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Images to PDF: JPG/PNG embed natively; WebP/GIF (and HEIC where the
 * browser can decode it) are transcoded through Canvas. Per-image
 * rotate + reorder, A4/Letter/Fit layout with margins.
 */
export default function ImagesTool() {
  const [images, setImages] = useState<ImageEntry[]>([]);
  const [pageSize, setPageSize] = useState<ImagePageSize>('A4');
  const [orientation, setOrientation] = useState<ImageOrientation>('auto');
  const [margin, setMargin] = useState(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Uint8Array | null>(null);
  const resultUrl = useObjectUrl(result);

  const totalBytes = images.reduce((s, i) => s + i.file.size, 0);
  const hasErrors = images.some((i) => i.error);
  const canBuild = images.length > 0 && !hasErrors && !isSizeBlocked(totalBytes) && !busy;

  useEffect(() => {
    return () => {
      images.forEach((i) => URL.revokeObjectURL(i.thumbUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetResult = () => {
    setResult(null);
    setError(null);
  };

  const onFiles = async (files: File[]) => {
    resetResult();
    const made: ImageEntry[] = [];
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const entry: ImageEntry = {
        id: uid(),
        name: file.name,
        file,
        bytes,
        thumbUrl: URL.createObjectURL(file),
        width: 0,
        height: 0,
        rotation: 0,
      };
      // Learn real dimensions (and whether the browser can decode it)
      // up front so format problems surface immediately, not at build.
      try {
        const decoded = await decodeImage(file);
        const { w, h } = bitmapSize(decoded);
        entry.width = w;
        entry.height = h;
        if (decoded instanceof ImageBitmap) decoded.close();
      } catch {
        entry.error = Capacitor.isNativePlatform()
          ? 'This image format can’t be read on this device. Try a PNG or JPEG (HEIC needs conversion first).'
          : 'This browser can’t read that image format. Try a PNG or JPEG (HEIC photos need conversion first in most browsers).';
      }
      made.push(entry);
    }
    setImages((prev) => [...prev, ...made]);
  };

  const remove = (id: string) => {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.thumbUrl);
      return prev.filter((i) => i.id !== id);
    });
    resetResult();
  };

  const move = (from: number, to: number) => {
    setImages((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
    resetResult();
  };

  const rotate = (id: string) => {
    setImages((prev) =>
      prev.map((i) => (i.id === id ? { ...i, rotation: (i.rotation + 90) % 360 } : i)),
    );
    resetResult();
  };

  const build = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const prepared: { bytes: Uint8Array; name: string }[] = [];
      for (const img of images) {
        const direct = sniffImageFormat(img.bytes) !== 'unknown';
        if (direct && img.rotation === 0) {
          prepared.push({ bytes: img.bytes, name: img.name });
        } else {
          const decoded = await decodeImage(img.file);
          try {
            prepared.push({ bytes: await toPngBytes(decoded, img.rotation), name: img.name });
          } finally {
            if (decoded instanceof ImageBitmap) decoded.close();
          }
        }
      }
      const out = await imagesToPdf(prepared, {
        pageSize,
        orientation: pageSize === 'Fit' ? 'auto' : orientation,
        margin,
      });
      setResult(out);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {busy && (
        <ProcessingProgressPage
          fileName={images[0]?.name}
          stages={['Reading images', 'Building PDF', 'Finishing']}
          stageIndex={1}
          subStage="Building the PDF on this device…"
          totalBytes={totalBytes}
        />
      )}

      {result && resultUrl && (
        <ResultSummaryPage
          heading="PDF created"
          detail={`${images.length} ${images.length === 1 ? 'image' : 'images'}`}
          beforeBytes={totalBytes}
          afterBytes={result.byteLength}
          pageCount={images.length}
          openHref={resultUrl}
          openName={outputPdfName(images[0]?.name ?? 'images.pdf', 'images')}
          openLabel="Download PDF"
          onClose={() => setResult(null)}
        />
      )}

      <DropArea
        accept="image/png,image/jpeg,image/webp,image/gif,image/*"
        multiple
        onFiles={(f) => void onFiles(f)}
        title="Tap to select images"
        hint={
          Capacitor.isNativePlatform()
            ? 'JPG and PNG embed at full quality. WebP/GIF are converted on this device first.'
            : 'JPG and PNG embed at full quality. WebP/GIF are converted in your browser first.'
        }
        disabled={busy}
      />

      {images.length > 0 && (
        <section className={panelClass} aria-label="Images">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Eyebrow>
              {images.length} {images.length === 1 ? 'image' : 'images'} ·{' '}
              {formatFileSize(totalBytes)}
            </Eyebrow>
          </div>

          <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {images.map((img, i) => {
              const swapped = img.rotation % 180 !== 0;
              const ew = swapped ? img.height : img.width;
              const eh = swapped ? img.width : img.height;
              const known = ew > 0 && eh > 0;
              const scale = known ? Math.min(150 / ew, 110 / eh) : 0;
              return (
                <li key={img.id} className="rounded-xl border border-rule bg-paper p-3">
                  <div className="relative mx-auto h-28 w-full overflow-hidden rounded bg-white">
                    <img
                      src={img.thumbUrl}
                      alt={img.name}
                      className="absolute top-1/2 left-1/2"
                      style={
                        known
                          ? {
                              width: eh * scale,
                              height: ew * scale,
                              transform: `translate(-50%, -50%) rotate(${img.rotation}deg)`,
                              objectFit: 'fill',
                            }
                          : { display: 'none' }
                      }
                    />
                    {!known && !img.error && (
                      <span className="absolute inset-0 flex items-center justify-center text-xs text-muted">
                        …
                      </span>
                    )}
                  </div>
                  <p className="mt-2 truncate text-xs font-medium text-ink" title={img.name}>
                    {i + 1}. {img.name}
                  </p>
                  {img.error ? (
                    <p className="mt-1 text-xs font-medium text-brick">{img.error}</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className={btnSmall}
                        disabled={busy}
                        onClick={() => rotate(img.id)}
                        aria-label={`Rotate ${img.name}`}
                      >
                        ⟳ {img.rotation}°
                      </button>
                      <button
                        type="button"
                        className={btnSmall}
                        disabled={i === 0 || busy}
                        onClick={() => move(i, i - 1)}
                        aria-label={`Move ${img.name} earlier`}
                      >
                        ↑ Earlier
                      </button>
                      <button
                        type="button"
                        className={btnSmall}
                        disabled={i === images.length - 1 || busy}
                        onClick={() => move(i, i + 1)}
                        aria-label={`Move ${img.name} later`}
                      >
                        ↓ Later
                      </button>
                      <button
                        type="button"
                        className={btnSmall}
                        disabled={busy}
                        onClick={() => remove(img.id)}
                        aria-label={`Remove ${img.name}`}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>

          <div className="mt-6 grid gap-5 sm:grid-cols-3">
            <div>
              <label className={labelClass} htmlFor="img-pagesize">
                Page size
              </label>
              <select
                id="img-pagesize"
                className={inputClass}
                value={pageSize}
                onChange={(e) => {
                  const v = e.target.value as ImagePageSize;
                  setPageSize(v);
                  if (v === 'Fit') setMargin(0);
                  resetResult();
                }}
              >
                <option value="A4">A4</option>
                <option value="Letter">Letter</option>
                <option value="Fit">Fit to image</option>
              </select>
              <p className={hintClass}>“Fit” makes each page exactly the image size.</p>
            </div>
            <div>
              <label className={labelClass} htmlFor="img-orient">
                Orientation
              </label>
              <select
                id="img-orient"
                className={inputClass}
                value={orientation}
                disabled={pageSize === 'Fit'}
                onChange={(e) => {
                  setOrientation(e.target.value as ImageOrientation);
                  resetResult();
                }}
              >
                <option value="auto">Auto (match each image)</option>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
              <p className={hintClass}>Auto turns the page sideways for wide images.</p>
            </div>
            <div>
              <label className={labelClass} htmlFor="img-margin">
                Margin (points)
              </label>
              <input
                id="img-margin"
                type="number"
                min={0}
                max={288}
                step={6}
                className={inputClass}
                value={margin}
                onChange={(e) => {
                  setMargin(Number(e.target.value) || 0);
                  resetResult();
                }}
              />
              <p className={hintClass}>72 points = 1 inch. Default 24 (≈ 8 mm).</p>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            <SizeNotice totalBytes={totalBytes} />
            <ErrorBox error={error} />
            <button
              type="button"
              className={btnPrimary}
              disabled={!canBuild}
              onClick={() => void build()}
            >
              Create PDF
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
