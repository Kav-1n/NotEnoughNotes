/**
 * PDF passwords for this page session only (`S17`, B7 item 3). They live in this module's `Map` and nowhere else:
 * never IndexedDB, prefs, device keys, `derived`, sync, URLs, logs or errors. A reload or another device asks again.
 */
import { pdfHostStore } from './hostStore';

export interface PasswordRequest {
  /** File name for the dialog, or `null` for a page already in a notebook. */
  readonly filename: string | null;
  /** The previous attempt was wrong (pdf.js `INCORRECT_PASSWORD`). */
  readonly wrong: boolean;
  readonly signal?: AbortSignal;
}

/** Shows the password dialog; resolves the typed password, or `null` when the user cancels. */
export type PasswordPrompter = (request: PasswordRequest) => Promise<string | null>;

const passwords = new Map<string, string>();
const listeners = new Set<(blobHash: string) => void>();
let prompter: PasswordPrompter | null = null;

/** Keeps the password that opened `blobHash` for this session and tells waiting backgrounds. */
export function rememberPassword(blobHash: string, password: string): void {
  passwords.set(blobHash, password);
  for (const listener of [...listeners]) listener(blobHash);
}

export function sessionPassword(blobHash: string): string | null {
  return passwords.get(blobHash) ?? null;
}

export function hasSessionPassword(blobHash: string): boolean {
  return passwords.has(blobHash);
}

/** Called after `rememberPassword` so locked pages re-render. */
export function onPasswordRemembered(listener: (blobHash: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Replaces the dialog that asks for passwords (default: the PDF host's `PasswordDialog`). Returns the uninstall. */
export function setPasswordPrompter(next: PasswordPrompter): () => void {
  prompter = next;
  return () => {
    if (prompter === next) prompter = null;
  };
}

/** Asks the prompter (the PDF host unless replaced); `null` when the user cancels. */
export async function requestPassword(request: PasswordRequest): Promise<string | null> {
  if (request.signal?.aborted === true) return null;
  const ask = prompter ?? ((next: PasswordRequest) => pdfHostStore.askPassword(next));
  try {
    return await ask(request);
  } catch {
    return null;
  }
}

/** Test helper: forgets every password and listener and restores the default prompter. */
export function resetPasswordsForTests(): void {
  passwords.clear();
  listeners.clear();
  prompter = null;
}
