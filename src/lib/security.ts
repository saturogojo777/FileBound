import { PDFDocument } from '@cantoo/pdf-lib';
import { FileBoundError } from './errors';
import { loadPdf } from './pdf';

export interface PdfPermissions {
  printing?: boolean | 'lowResolution' | 'highResolution';
  copying?: boolean;
  modifying?: boolean;
}

export interface ProtectOptions {
  /** Password required to open the file. May be empty only when an owner password is set. */
  userPassword?: string;
  /** Permissions/owner password. Defaults to the user password in the UI layer. */
  ownerPassword?: string;
  permissions?: PdfPermissions;
}

/**
 * Password-protect a PDF with AES-256 (PDF 2.0 handler, /V5 /R6 /AESV3)
 * via @cantoo/pdf-lib. Phase 2 spike verified interoperability: files
 * produced here open in PDF.js and Ghostscript with user *and* owner
 * passwords, and wrong passwords are rejected by all three readers.
 *
 * Permission flags are advisory metadata in every PDF reader — they are
 * not DRM. If content must be unreadable without the password, remove
 * the content; do not merely restrict permissions.
 */
export async function protectPdf(bytes: Uint8Array, options: ProtectOptions): Promise<Uint8Array> {
  const userPassword = options.userPassword ?? '';
  const ownerPassword = options.ownerPassword ?? userPassword;
  if (!userPassword && !ownerPassword) {
    throw new FileBoundError('PASSWORD_REQUIRED', 'Enter a password to protect this PDF with.');
  }
  const doc = await loadPdf(bytes);
  if (doc.isEncrypted && !options.userPassword) {
    // Input already needs a password to open; protectPdf's loadPdf above
    // would have thrown PASSWORD_INCORRECT, so this is unreachable in
    // practice — kept as a guard if load semantics change.
    throw new FileBoundError(
      'PASSWORD_REQUIRED',
      'This PDF is already password-protected. Unlock it first, then protect the copy.',
    );
  }
  doc.encrypt({
    userPassword,
    ownerPassword,
    algorithm: 'AES-256',
    ...(options.permissions ? { permissions: options.permissions } : {}),
  });
  // NOTE: save without object streams — encrypted files that use object
  // streams are the known interop trap for pdf-lib-based decrypters.
  return doc.save({ useObjectStreams: false });
}

/**
 * Remove password protection when the caller knows a valid password
 * (user or owner). The result is a fresh, unencrypted document with the
 * same pages. A wrong password throws — it never emits a corrupt
 * "unlocked" file.
 */
export async function unlockPdf(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const source = await loadPdf(bytes, { password });
  const fresh = await PDFDocument.create();
  const pages = await fresh.copyPages(source, source.getPageIndices());
  for (const page of pages) fresh.addPage(page);
  return fresh.save();
}
