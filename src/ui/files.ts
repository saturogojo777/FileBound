import { Capacitor } from '@capacitor/core';
import { getPdfInfo, probePdf, toFriendlyError } from '../lib';
import { saveBytesNativeBytes } from './save';
import { addPersistentFile } from '../lib/persistent-files';

/**
 * File-intake helpers shared by every tool UI: read a File into memory,
 * probe it (page count / password state), and handle the "locked file —
 * ask for its password" flow uniformly so locked files fail kindly in
 * every tool (PLAN Phase 3 item 6).
 */

export interface PdfEntry {
  id: string;
  name: string;
  bytes: Uint8Array;
  size: number;
  pageCount: number | null;
  isEncrypted: boolean;
  needsPassword: boolean;
  /** Scanned, image-only document (see probePdf.isImageOnly). */
  isImageOnly: boolean;
  /** Verified password, kept only in memory for this session. */
  password?: string;
  /** Intake error (not a PDF, damaged, …) — entry is unusable. */
  error?: string;
  /** Non-blocking damage warning (truncated/incomplete structure). */
  warning?: string;
}

let counter = 0;
export function uid(): string {
  counter += 1;
  return `f${Date.now().toString(36)}-${counter}`;
}

/** Read + probe a picked/dropped PDF file. Never throws. */
export async function makePdfEntry(file: File): Promise<PdfEntry> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const base: PdfEntry = {
    id: uid(),
    name: file.name,
    bytes,
    size: file.size,
    pageCount: null,
    isEncrypted: false,
    needsPassword: false,
    isImageOnly: false,
  };
  try {
    const info = await probePdf(bytes, file.size);
    return {
      ...base,
      pageCount: info.pageCount,
      isEncrypted: info.isEncrypted,
      needsPassword: info.needsPassword,
      isImageOnly: info.isImageOnly,
      warning: info.warning,
    };
  } catch (err) {
    return { ...base, error: toFriendlyError(err).message };
  }
}

/**
 * Verify (and remember) a password for a locked entry. Resolves with the
 * updated entry on success; throws a friendly FileBoundError otherwise
 * so the caller can show "that password didn’t work" inline.
 */
export async function unlockEntry(entry: PdfEntry, password: string): Promise<PdfEntry> {
  const info = await getPdfInfo(entry.bytes, { password, size: entry.size });
  return {
    ...entry,
    pageCount: info.pageCount,
    isEncrypted: info.isEncrypted,
    needsPassword: false,
    isImageOnly: info.isImageOnly,
    password,
    error: undefined,
  };
}

/** Trigger a browser download for in-memory bytes. */
export function downloadBytes(
  bytes: Uint8Array,
  filename: string,
  mime = 'application/pdf',
  tool?: string,
): void {
  // Native (Capacitor WebView) silently drops blob-anchor downloads —
  // there is no download listener — so route through the same native
  // save the Compress tool uses (Documents/FileBound + share sheet).
  // Falls back to the anchor download if the native save fails.
  // On the web the anchor click is captured by the app shell, which
  // vaults the file for the persistent Files tab (BUG-04); on native
  // we vault a private copy here once the Documents save succeeds.
  if (Capacitor.isNativePlatform()) {
    // Chunked writer: whole-file base64 OOMs the bridge above ~26 MB.
    saveBytesNativeBytes(bytes, filename)
      .then((saved) => {
        // Skip the IndexedDB vault copy for large native saves: the
        // file already lives in Documents/FileBound (surfaced in the
        // Files tab from the folder listing), and duplicating a
        // 100 MB+ buffer into IDB is pure memory/disk pressure.
        if (bytes.byteLength <= 32 * 1024 * 1024) {
          void addPersistentFile({ name: saved.name, type: mime, bytes, tool });
        }
      })
      .catch(() => {
        anchorDownload(bytes, filename, mime);
      });
    return;
  }
  anchorDownload(bytes, filename, mime);
}

function anchorDownload(bytes: Uint8Array, filename: string, mime: string): void {
  const copy = bytes.slice(0);
  const url = URL.createObjectURL(new Blob([copy.buffer as ArrayBuffer], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Object URL for <img>/link previews; caller owns revocation via useObjectUrl. */
export function bytesToObjectUrl(bytes: Uint8Array, mime = 'application/pdf'): string {
  return URL.createObjectURL(new Blob([bytes.slice(0).buffer as ArrayBuffer], { type: mime }));
}

/** Zip in-memory files (JSZip is dynamic-imported: only multi-output tools pay for it). */
export async function zipFiles(files: { name: string; bytes: Uint8Array }[]): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.bytes.slice(0));
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return data;
}
