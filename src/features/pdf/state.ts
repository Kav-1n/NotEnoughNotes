/**
 * What the `b7.pdf` editor overlay shows (B7 items 4 and 6), one store per engine like B5's `textStateOf`: labels on
 * PDF pages whose document cannot draw yet (ARCH §8) and the external link chip.
 */
import type { Engine } from '@/engine';

/** A client rectangle (`DOMRect`'s fields; the link chip's `Popover` anchor). */
export interface PdfClientRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export type PdfBadgeKind = 'downloading' | 'unavailable' | 'notUploaded' | 'locked';

/** A visible PDF page whose document is not drawable: a label, or the unlock placeholder when `locked`. */
export interface PdfBadge {
  readonly pageId: string;
  readonly hash: string;
  readonly kind: PdfBadgeKind;
  /** The uploading device's name for `notUploaded`, when known. */
  readonly device: string | null;
  /** The page's visible part, in client px. */
  readonly rect: PdfClientRect;
}

export interface PdfLinkPrompt {
  readonly href: string;
  /** What the chip names: the host, or the address of a `mailto:` link. */
  readonly label: string;
  readonly anchor: PdfClientRect;
}

export interface PdfSnapshot {
  readonly badges: readonly PdfBadge[];
  readonly linkPrompt: PdfLinkPrompt | null;
}

export interface PdfEditorState {
  subscribe(listener: () => void): () => void;
  getSnapshot(): PdfSnapshot;
  closeLinkPrompt(): void;
  /** Asks for the document's password (S17); `false` when cancelled or not openable. */
  unlock(hash: string): Promise<boolean>;
}

export interface MutablePdfEditorState extends PdfEditorState {
  setBadges(badges: readonly PdfBadge[]): void;
  setLinkPrompt(prompt: PdfLinkPrompt | null): void;
}

export const EMPTY_PDF_SNAPSHOT: PdfSnapshot = Object.freeze({
  badges: Object.freeze([]),
  linkPrompt: null,
});

function sameRect(a: PdfClientRect, b: PdfClientRect): boolean {
  return (
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

function sameBadges(a: readonly PdfBadge[], b: readonly PdfBadge[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((badge, i) => {
    const other = b[i];
    return (
      other?.pageId === badge.pageId &&
      badge.hash === other.hash &&
      badge.kind === other.kind &&
      badge.device === other.device &&
      sameRect(badge.rect, other.rect)
    );
  });
}

export function createPdfEditorState(
  unlock: (hash: string) => Promise<boolean>,
): MutablePdfEditorState {
  let snapshot = EMPTY_PDF_SNAPSHOT;
  const listeners = new Set<() => void>();
  const set = (next: PdfSnapshot): void => {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    closeLinkPrompt() {
      if (snapshot.linkPrompt !== null) set({ ...snapshot, linkPrompt: null });
    },
    unlock,
    setBadges(badges) {
      if (!sameBadges(snapshot.badges, badges)) set({ ...snapshot, badges });
    },
    setLinkPrompt(prompt) {
      if (prompt !== snapshot.linkPrompt) set({ ...snapshot, linkPrompt: prompt });
    },
  };
}

const states = new WeakMap<Engine, PdfEditorState>();

export function bindPdfState(engine: Engine, state: PdfEditorState): () => void {
  states.set(engine, state);
  return () => {
    if (states.get(engine) === state) states.delete(engine);
  };
}

/** `null` before the `b7.pdf` extension runs and after it is destroyed. */
export function pdfStateOf(engine: Engine): PdfEditorState | null {
  return states.get(engine) ?? null;
}
