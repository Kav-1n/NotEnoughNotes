import { showToast } from '@/app/status';
import {
  formatString,
  registerStrings,
  type ExtractPlaceholders,
  type StringKey,
} from '@/ui/strings';
import type { ToastTone } from '@/ui/overlays';

/**
 * Elements-only string catalogue (B3e, P1 catalogue rules).
 *
 * Registered via `registerStrings()` when the editor Elements module loads (`extension.ts` imports
 * this file statically, so these keys ship in the editor chunk — never in the library entry — while
 * keeping the global `StringKey` union lean).
 */
export const elementsStrings = {
  // src: docs/task-specs/B3e.md §10
  'elements.title': 'Elements',
  // src: docs/task-specs/B3e.md §10
  'elements.stamp': 'Stamp',
  // src: docs/task-specs/B3e.md §10
  'elements.defaultName': 'Element {index}',
  // src: docs/task-specs/B3e.md §10
  'elements.stampedAnnounce': 'Stamped "{name}"',
  // src: docs/task-specs/B3e.md §E3 (Nit 11: covers text boxes, images, Study Tape, and undecodable strokes)
  'elements.savedSkippedNonInkNotice':
    'Saved "{name}" to Elements. Ink and shapes only; other items were skipped.',
  // src: docs/task-specs/B3e.md §E2
  'elements.limitReachedNotice': 'Elements is full. Delete an element to save a new one.',
  // src: docs/task-specs/B3e.md §E2
  'elements.tooLargeNotice': 'This selection is too big to save. Select fewer strokes.',
  // src: docs/task-specs/B3e.md §E9
  'elements.renameAction': 'Rename',
  // src: docs/task-specs/B3e.md §10
  'elements.savedAnnounce': 'Saved "{name}" to Elements',
  // src: docs/task-specs/B3e.md §10
  'elements.deletedAnnounce': 'Deleted "{name}" from Elements',
  // src: docs/notes/B3e-review.md Nit 13
  'elements.stampFailedNotice': 'Could not stamp element on this page.',
  // src: docs/task-specs/B3e.md §10
  'elements.saveSelection': 'Save selection',
  // src: docs/task-specs/B3e.md §10
  'elements.emptyTitle': 'No elements yet',
  // src: docs/task-specs/B3e.md §10
  'elements.emptyBody': 'Select handwriting or shapes with the Lasso tool to save reusable stamps.',
  // src: docs/task-specs/B3e.md §10
  'elements.rename': 'Rename…',
  // src: docs/task-specs/B3e.md §10
  'elements.renameTitle': 'Rename Element',
  // src: docs/task-specs/B3e.md §10
  'elements.moveUp': 'Move earlier',
  // src: docs/task-specs/B3e.md §10
  'elements.moveDown': 'Move later',
  // src: docs/task-specs/B3e.md §10
  'elements.delete': 'Delete',
  // src: docs/task-specs/B3e.md §10
  'elements.colorOriginal': 'Original color',
  // src: docs/task-specs/B3e.md §10
  'elements.colorActivePreset': 'Active color',
  // src: docs/task-specs/B3e.md §4 (a11y label for card ellipsis button)
  'elements.cardOptions': 'Options for {name}',
  // src: docs/task-specs/B3e.md §4 (a11y label for stamp color toggle)
  'elements.colorModeLabel': 'Stamp color',
  // src: docs/task-specs/B3e.md §4 (a11y label for popover close button)
  'elements.close': 'Close Elements',
} as const;

registerStrings(elementsStrings);

type ElementsStrings = typeof elementsStrings;
export type ElementsStringKey = keyof ElementsStrings;

type Placeholders<K extends ElementsStringKey> = ExtractPlaceholders<ElementsStrings[K]>;

type KeysWithoutParams = {
  [K in ElementsStringKey]: [Placeholders<K>] extends [never] ? K : never;
}[ElementsStringKey];

type KeysWithParams = Exclude<ElementsStringKey, KeysWithoutParams>;

const format = formatString as (
  key: string,
  params?: Readonly<Record<string, string | number>>,
) => string;

export function elementsText(key: KeysWithoutParams): string;
export function elementsText<K extends KeysWithParams>(
  key: K,
  params: Readonly<Record<Placeholders<K>, string | number>>,
): string;
export function elementsText(
  key: ElementsStringKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  return format(key, params);
}

/**
 * Typed `showToast` wrapper for `elementsStrings` (same `registerStrings` widening pattern as
 * `src/app/sync/strings.ts`, keeping `StringKey` union size below TS2590 after B11v + B3e merge).
 */
const rawShowToast = showToast as (options: {
  readonly key: StringKey;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly tone?: ToastTone;
  readonly action?: { readonly key: StringKey; readonly run: () => void };
}) => () => void;

export function showElementsToast(options: {
  readonly key: KeysWithoutParams;
  readonly tone?: ToastTone;
  readonly action?: { readonly key: KeysWithoutParams | 'editor.undo'; readonly run: () => void };
}): () => void;
export function showElementsToast<K extends KeysWithParams>(options: {
  readonly key: K;
  readonly params: Readonly<Record<Placeholders<K>, string | number>>;
  readonly tone?: ToastTone;
  readonly action?: { readonly key: KeysWithoutParams | 'editor.undo'; readonly run: () => void };
}): () => void;
export function showElementsToast(options: {
  readonly key: ElementsStringKey;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly tone?: ToastTone;
  readonly action?: { readonly key: string; readonly run: () => void };
}): () => void {
  return rawShowToast({
    key: options.key as StringKey,
    ...(options.params !== undefined ? { params: options.params } : {}),
    ...(options.tone !== undefined ? { tone: options.tone } : {}),
    ...(options.action !== undefined
      ? { action: { key: options.action.key as StringKey, run: options.action.run } }
      : {}),
  });
}
