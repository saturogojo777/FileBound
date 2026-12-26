import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { assessTotalSize, formatFileSize, toFriendlyError } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { bytesToObjectUrl } from '../../ui/files';

/* Shared classes (paper/desk tokens from src/styles/global.css). */
export const panelClass = 'rounded-2xl border border-rule bg-card p-5 sm:p-6';
export const labelClass = 'mb-1.5 block text-sm font-semibold text-ink';
export const hintClass = 'mt-1.5 text-xs leading-relaxed text-ink/60';
export const inputClass =
  'w-full rounded-lg border border-rule bg-paper px-3 py-2.5 text-sm text-ink placeholder:text-ink/35 focus:border-accent focus:outline-none';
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
      <p className="mt-3 text-xs font-medium text-ink/50">
        or{' '}
        <span className="font-semibold text-accent underline underline-offset-2">
          browse your files
        </span>{' '}
        — they never leave this device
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
        <label className={`${labelClass} [overflow-wrap:anywhere]`} htmlFor={`pw-${entry.id}`}>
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
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={entry.name}>
          {entry.name}
        </span>
        <span className="text-xs text-ink/55">{formatFileSize(entry.size)}</span>
        {entry.pageCount !== null && (
          <span className="text-xs text-ink/55">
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
            className="text-xs font-medium text-ink/50 transition hover:text-brick"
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
