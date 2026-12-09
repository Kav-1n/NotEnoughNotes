/**
 * PDF errors. Messages are fixed codes: they never carry file content, a password or a pdf.js message.
 */
export type PdfErrorCode =
  /** Not a PDF, damaged, or pdf.js could not parse it. */
  | 'invalid'
  /** More than `PDF_MAX_PAGES` pages, or none. */
  | 'too-many-pages'
  /** The user dismissed the password dialog. */
  | 'password-cancelled'
  /** Encrypted and no (correct) password is known. */
  | 'locked'
  /** The blob is not stored on this device. */
  | 'missing'
  /** Reading the picked file failed. */
  | 'read-failed'
  /** Storage refused a write. */
  | 'storage'
  /** The operation was cancelled. */
  | 'cancelled';

export class PdfError extends Error {
  readonly code: PdfErrorCode;

  constructor(code: PdfErrorCode) {
    super(`pdf:${code}`);
    this.name = 'PdfError';
    this.code = code;
  }
}

export function isPdfError(error: unknown, code?: PdfErrorCode): error is PdfError {
  return error instanceof PdfError && (code === undefined || error.code === code);
}

/** Maps anything pdf.js or storage throws to a `PdfError` without keeping its message. */
export function toPdfError(error: unknown, fallback: PdfErrorCode = 'invalid'): PdfError {
  if (error instanceof PdfError) return error;
  const name =
    typeof error === 'object' && error !== null && 'name' in error
      ? String((error as { readonly name: unknown }).name)
      : '';
  if (name === 'PasswordException') return new PdfError('locked');
  if (name === 'AbortError' || name === 'RenderingCancelledException') {
    return new PdfError('cancelled');
  }
  if (name === 'QuotaExceededError') return new PdfError('storage');
  return new PdfError(fallback);
}
