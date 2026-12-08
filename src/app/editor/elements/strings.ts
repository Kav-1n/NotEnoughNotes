import { formatString, registerStrings, type ExtractPlaceholders } from '@/ui/strings';

/**
 * Lazy-chunk strings for the Elements popover and sheet (B3e, P1 catalogue rules).
 *
 * Registered via `registerStrings()` when the lazy Elements UI chunk loads, so these keys cost
 * nothing in the library entry or eager editor chunk.
 */
export const elementsStrings = {
  // src: docs/task-specs/B3e.md §10
  'elements.title': 'Elements',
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
