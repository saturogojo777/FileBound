export type FileBoundErrorCode =
  | 'INVALID_PDF'
  | 'PASSWORD_REQUIRED'
  | 'PASSWORD_INCORRECT'
  | 'UNSUPPORTED_IMAGE'
  | 'INVALID_RANGE'
  | 'EMPTY_SELECTION'
  | 'WATERMARK_TEXT_UNSUPPORTED'
  | 'NOT_ENCRYPTED'
  | 'SPLIT_FAILED'
  | 'COMPRESSION_FAILED'
  | 'CANCELLED';

/** Error with a stable machine-readable code; `message` is already user-safe. */
export class FileBoundError extends Error {
  readonly code: FileBoundErrorCode;

  constructor(code: FileBoundErrorCode, message: string) {
    super(message);
    this.name = 'FileBoundError';
    this.code = code;
  }
}

/** Map library errors to plain-language messages (no stack traces in the UI). */
export function toFriendlyError(err: unknown): FileBoundError {
  if (err instanceof FileBoundError) return err;
  const raw = err instanceof Error ? err.message : String(err);
  if (/password|encrypt/i.test(raw)) {
    return new FileBoundError(
      'PASSWORD_INCORRECT',
      'This PDF is password-protected, or the password is incorrect. If it needs a password to open, enter it and try again.',
    );
  }
  if (/invalid pdf|no pdf header|corrupt|failed to parse|parse/i.test(raw)) {
    return new FileBoundError(
      'INVALID_PDF',
      'That file doesn’t look like a valid PDF (or it is damaged). Try a different file.',
    );
  }
  if (/cannot encode|winansi|encode/i.test(raw)) {
    return new FileBoundError(
      'WATERMARK_TEXT_UNSUPPORTED',
      'Some characters can’t be printed in the standard PDF font. Try plain letters and numbers for that text.',
    );
  }
  return new FileBoundError(
    'INVALID_PDF',
    raw || 'Something went wrong while processing that file.',
  );
}

export function isPasswordErrorMessage(message: string): boolean {
  return /password|encrypt/i.test(message);
}
