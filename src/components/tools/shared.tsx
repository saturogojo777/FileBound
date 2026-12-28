import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { ReactNode } from 'react';
import { assessTotalSize, formatFileSize, toFriendlyError } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { bytesToObjectUrl } from '../../ui/files';
import { setBackGuard } from '../../ui/back-guard';

/* Shared classes (paper/desk tokens from src/styles/global.css). */
export const panelClass = 'rounded-2xl border border-rule bg-card p-5 sm:p-6';
export const labelClass = 'mb-1.5 block text-sm font-semibold text-ink';
export const hintClass = 'mt-1.5 text-xs leading-relaxed text-ink/60';
export const inputClass =
  'w-full rounded-lg border border-rule bg-paper px-3 py-2.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none';
export const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-semibold text-paper transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50';
export const btnGhost =
  'inline-flex items-center justify-center gap-2 rounded-full border border-rule bg-card px-4 py-2 text-sm font-medium text-ink transition hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50';
export const btnSmall =
  'inline-flex items-center justify-center gap-1 rounded-full border border-rule bg-card px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50';

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs font-semibold tracking-[0.18em] text-accent uppercase">{children}</p>
  );
}

export function Notice({
  tone,
  children,
}: {
  tone: 'error' | 'warn' | 'info';
  children: ReactNode;
}) {
  const styles =
    tone === 'error'
      ? 'border-brick/40 bg-brick/10 text-brick'
      : tone === 'warn'
        ? 'border-rule bg-accent-tint text-ink'
        : 'border-success/40 bg-success/10 text-ink';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${styles}`}
    >
      {children}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return <Notice tone="error">{toFriendlyError(error).message}</Notice>;
}

/** 100 MB warn / 250 MB block guardrail banner for the current selection. */
export function SizeNotice({ totalBytes }: { totalBytes: number }) {
  if (totalBytes <= 0) return null;
  const assessment = assessTotalSize(totalBytes);
  if (assessment.level === 'block') return <Notice tone="error">{assessment.message}</Notice>;
  if (assessment.level === 'warn') return <Notice tone="warn">{assessment.message}</Notice>;
  return null;
}

export function isSizeBlocked(totalBytes: number): boolean {
  return assessTotalSize(totalBytes).level === 'block';
}

/** Object URL for preview/download links, revoked automatically on change/unmount. */
export function useObjectUrl(bytes: Uint8Array | null, mime = 'application/pdf'): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!bytes) {
      setUrl(null);
      return;
    }
    const created = bytesToObjectUrl(bytes, mime);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [bytes, mime]);
  return url;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-sm font-medium text-ink/75">
      <span
        aria-hidden="true"
        className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-rule border-t-accent"
      />
      {label ?? 'Working…'}
    </span>
  );
}

/**
 * Drag-and-drop + click-to-browse intake. Files go straight into memory;
 * nothing is uploaded (there is no server to upload to).
 */
export function DropArea({
  accept,
  multiple = false,
  onFiles,
  title,
  hint,
  disabled = false,
}: {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title: string;
  hint?: string;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const pick = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    onFiles(Array.from(list));
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={title}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!disabled) pick(e.dataTransfer.files);
      }}
      className={`cursor-pointer rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
        dragging ? 'border-accent bg-accent-tint' : 'border-rule bg-card hover:border-accent/60'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <div
        aria-hidden="true"
        className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-accent-tint text-xl text-accent"
      >
        ↓
      </div>
      <p className="font-display text-lg font-semibold text-ink">{title}</p>
      {hint && <p className="mt-1 text-sm text-ink/60">{hint}</p>}
      <p className="mt-3 text-xs font-medium text-muted">
        {Capacitor.isNativePlatform() ? (
          <>
            or{' '}
            <span className="font-semibold text-accent underline underline-offset-2">
              choose from this device
            </span>{' '}
            — files never leave your phone
          </>
        ) : (
          <>
            or{' '}
            <span className="font-semibold text-accent underline underline-offset-2">
              browse your files
            </span>{' '}
            — they never leave this device
          </>
        )}
      </p>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/**
 * Inline password prompt for a locked entry. `onUnlock` should throw a
 * friendly error on a wrong password (shown inline under the field).
 */
export function PasswordInline({
  entry,
  onUnlock,
}: {
  entry: PdfEntry;
  onUnlock: (entry: PdfEntry, password: string) => Promise<void>;
}) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onUnlock(entry, value);
    } catch (err) {
      setError(toFriendlyError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1 basis-48">
        <label className={`${labelClass} break-words`} htmlFor={`pw-${entry.id}`}>
          Password to open “{entry.name}”
        </label>
        <input
          id={`pw-${entry.id}`}
          type="password"
          autoComplete="current-password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && value && void submit()}
          className={inputClass}
          placeholder="File password"
        />
      </div>
      <button
        type="button"
        className={btnGhost}
        disabled={!value || busy}
        onClick={() => void submit()}
      >
        {busy ? 'Checking…' : 'Unlock'}
      </button>
      {error && <p className="w-full text-xs font-medium text-brick">{error}</p>}
    </div>
  );
}

/** One intake row: name, size/pages, remove, and (if locked) the password prompt. */
export function EntryRow({
  entry,
  onRemove,
  onUnlock,
  extra,
}: {
  entry: PdfEntry;
  onRemove?: (id: string) => void;
  onUnlock?: (entry: PdfEntry, password: string) => Promise<void>;
  extra?: ReactNode;
}) {
  return (
    <div className="w-full min-w-0 rounded-xl border border-rule bg-paper px-4 py-3">
      <span className="block truncate text-sm font-medium text-ink" title={entry.name}>
        {entry.name}
      </span>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-xs text-muted">{formatFileSize(entry.size)}</span>
        {entry.pageCount !== null && (
          <span className="text-xs text-muted">
            {entry.pageCount} {entry.pageCount === 1 ? 'page' : 'pages'}
          </span>
        )}
        {entry.isEncrypted && !entry.needsPassword && (
          <span className="rounded-full bg-accent-tint px-2 py-0.5 text-[11px] font-semibold text-accent">
            protected
          </span>
        )}
        {onRemove && (
          <button
            type="button"
            aria-label={`Remove ${entry.name}`}
            className="text-xs font-medium text-muted transition hover:text-brick"
            onClick={() => onRemove(entry.id)}
          >
            Remove
          </button>
        )}
      </div>
      {entry.error && <p className="mt-1.5 text-xs font-medium text-brick">{entry.error}</p>}
      {entry.warning && (
        <p className="mt-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
          {entry.warning}
        </p>
      )}
      {entry.needsPassword && onUnlock && <PasswordInline entry={entry} onUnlock={onUnlock} />}
      {extra}
    </div>
  );
}

/**
 * Full-screen processing shell (Steps 5–8 of the v1.3.0 plan): covers the
 * tool while a long task runs, then hosts its success/failure content.
 * Solid paper background, centred column, scrolls internally on small
 * screens so the action buttons are always reachable.
 */
export function ProcessingScreen({
  heading,
  children,
  footer,
}: {
  heading: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-paper"
      role="dialog"
      aria-modal="true"
      aria-label={heading}
    >
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center px-5 py-8">
        <h2 className="text-center font-display text-2xl font-semibold text-ink">{heading}</h2>
        <div className="mt-6">{children}</div>
        {footer && (
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">{footer}</div>
        )}
      </div>
    </div>
  );
}

function formatElapsed(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`;
}

/**
 * The "working" view: file name + size, a light animation, a progress bar
 * that is REAL when the engine reports pages done (fraction 0..1), and an
 * honest indeterminate slide when it can't be measured — never a fake
 * percentage. One clear Cancel button with an inline confirmation; the
 * Android Back button routes to the same confirmation via the back guard.
 */
export function ProcessingProgress({
  fileName,
  fileSize,
  stepLabel,
  fraction,
  detail,
  warning,
  onCancel,
}: {
  fileName: string;
  /** Pre-formatted size, e.g. "4.2 MB". */
  fileSize: string;
  /** What is happening right now, e.g. "Compressing — page 3 of 12". */
  stepLabel: string;
  /** Real measured progress 0..1, or null when unmeasurable. */
  fraction: number | null;
  /** Optional secondary line (target-mode ladder detail). */
  detail?: string | null;
  /** Optional warning shown under the step label (e.g. scanned-document notice). */
  warning?: string | null;
  onCancel: () => void;
}) {
  const [seconds, setSeconds] = useState(0);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const t = window.setInterval(() => setSeconds((v) => v + 1), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    setBackGuard(() => setConfirming(true));
    return () => setBackGuard(null);
  }, []);

  const pct = fraction !== null ? Math.round(Math.min(1, Math.max(0, fraction)) * 100) : null;

  return (
    <ProcessingScreen heading="Working…">
      <div className="text-center">
        <div
          aria-hidden="true"
          className="mx-auto mb-4 flex h-16 w-16 animate-pulse items-center justify-center rounded-full bg-accent-tint text-2xl text-accent"
        >
          ↓
        </div>
        <p className="font-display text-lg font-semibold truncate text-ink" title={fileName}>
          {fileName}
        </p>
        <p className="mt-1 text-sm text-ink/60">
          {fileSize}
          {detail ? ` · ${detail}` : ''}
        </p>
      </div>

      <div
        className="mt-8 h-2.5 overflow-hidden rounded-full bg-rule"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct ?? undefined}
        aria-label={stepLabel}
      >
        {pct !== null ? (
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${pct}%` }}
          />
        ) : (
          <div className="fb-indeterminate-fill h-full w-1/3 rounded-full bg-accent" />
        )}
      </div>
      <div className="mt-3 flex items-baseline justify-between text-sm">
        <p className="min-w-0 flex-1 text-ink/75">{stepLabel}</p>
        <p
          className="ml-3 shrink-0 text-muted tabular-nums"
          aria-label={`Elapsed ${formatElapsed(seconds)}`}
        >
          {formatElapsed(seconds)}
        </p>
      </div>
      {pct !== null && <p className="mt-1 text-right text-xs text-muted tabular-nums">{pct}%</p>}

      {warning && (
        <div className="mt-4 text-left">
          <Notice tone="warn">{warning}</Notice>
        </div>
      )}

      <div className="mt-10">
        {confirming ? (
          <div className="rounded-2xl border border-rule bg-card p-5 text-center">
            <p className="font-medium text-ink">Cancel this?</p>
            <p className="mt-1 text-sm text-ink/60">
              The file you&apos;re processing won&apos;t be saved.
            </p>
            <div className="mt-4 flex items-center justify-center gap-3">
              <button type="button" className={btnGhost} onClick={() => setConfirming(false)}>
                Keep going
              </button>
              <button
                type="button"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-brick px-6 py-3 text-sm font-semibold text-white transition hover:opacity-90"
                onClick={onCancel}
              >
                Yes, cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="text-center">
            <button type="button" className={btnGhost} onClick={() => setConfirming(true)}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </ProcessingScreen>
  );
}
