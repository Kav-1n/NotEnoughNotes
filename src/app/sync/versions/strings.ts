import { showToast } from '@/app/status'; // B3e (E6)
import type { ToastTone } from '@/ui/overlays'; // B3e (E6)
import {
  formatString,
  registerStrings,
  type ExtractPlaceholders,
  type StringKey, // B3e (E6)
} from '@/ui/strings';

/**
 * B11v's strings that only lazy chunks render (P1 string rules; B11w-fix ruling 1): the version history sheet, the
 * backup card and sheet, and the popover footer's Export backup. They live here, not in `en.ts`, so the library's
 * initial chunk does not carry them; `en.ts`'s B11v region keeps the B11v toasts.
 *
 * B3e (E6): backup import summaries that include element counts also live here and are shown via `showVersionsToast`
 * so `en.ts` and the `StringKey` union stay lean.
 *
 * Importing this module registers them with `registerStrings()`, and the only way to read them is `versionsText()`
 * (or `showVersionsToast()` for lazy toasts) from this same module, so nothing can render one before it is registered.
 * They are not `StringKey`s, so `t()` cannot name them; `strings.test.ts` keeps the keys out of `en.ts` and `editor.ts`.
 */
export const versionsStrings = {
  // src: docs/task-specs/B11v.md V10 (docs/design/screens/08-sync-storage.md §3)
  'sync.restoredNotebookTitle': '{title} (restored {date})',
  // src: coordinator (B11v D4, popover footer)
  'sync.exportBackup': 'Export backup',
  // src: coordinator (B11v D2, notebook selector)
  'sync.versionsNotebookLabel': 'Notebook',
  // src: coordinator (B11v D2)
  'sync.versionsNoNotebooks': 'Versions appear here once you have a notebook.',
  // src: docs/design/screens/08-sync-storage.md §3
  'sync.versionsOnIpadHint': 'The last 20 versions, plus one a day for a week. Works offline.',
  // src: docs/design/screens/08-sync-storage.md §3
  'sync.versionsOnDriveHint':
    'One a day for a week, one a week for 8 weeks, and one a month for a year.',
  // src: coordinator (B11v D2)
  'sync.versionsLocalEmpty':
    'No versions yet. One is saved after you edit this notebook and close it.',
  // src: coordinator (B11v D2)
  'sync.versionsLocalError': "Couldn't read the versions on this iPad.",
  // src: coordinator (B11v D2)
  'sync.versionsDriveOffline':
    "You're offline. Versions on Google Drive show here when you're connected.",
  // src: coordinator (B11v D2)
  'sync.versionsDriveReconnect': 'Sign in to Google Drive again to see the versions saved there.',
  // src: coordinator (B11v D2)
  'sync.versionsDriveLoading': 'Loading versions from Google Drive…',
  // src: coordinator (B11v D2)
  'sync.versionsDriveEmpty':
    'No versions on Google Drive yet. One is saved on each day you edit this notebook.',
  // src: coordinator (B11v D2)
  'sync.versionsDriveError': "Couldn't load the versions on Google Drive.",
  // src: coordinator (B11v D2)
  'sync.versionsRestoring': 'Restoring…',
  // src: coordinator (B11v D4, Settings)
  'sync.versionsSettingsBody': 'Restore an earlier version of a notebook as a copy.',
  // src: coordinator (B11v D3)
  'settings.backupExporting': 'Exporting the library backup…',
  // src: coordinator (B11v D3)
  'settings.backupImporting': 'Importing…',
  // src: B11v fix round 1 (review issue 4: the live region hears an export cancel, which shows no toast)
  'settings.backupExportCancelled': 'Export cancelled. Nothing was saved.',
  // B3e (E6)
  // src: docs/notes/B3e-review.md R3, RC2-2 (E6 item 8)
  'settings.backupImportedOneWithOneElement': 'Imported 1 notebook and 1 element.',
  // src: docs/notes/B3e-review.md R3, RC2-2 (E6 item 8)
  'settings.backupImportedOneWithManyElements': 'Imported 1 notebook and {elements} elements.',
  // src: docs/notes/B3e-review.md R3, RC2-2 (E6 item 8)
  'settings.backupImportedManyWithOneElement': 'Imported {notebooks} notebooks and 1 element.',
  // src: docs/notes/B3e-review.md R3, RC2-2 (E6 item 8)
  'settings.backupImportedManyWithManyElements':
    'Imported {notebooks} notebooks and {elements} elements.',
  // src: docs/notes/B3e-review.md R3, RC2-2, RC3-5 (E6 item 8)
  'settings.backupImportedOneWithOneElementSkipped':
    'Imported 1 notebook and 1 element ({skipped}\u00A0skipped).',
  // src: docs/notes/B3e-review.md R3, RC2-2, RC3-5 (E6 item 8)
  'settings.backupImportedOneWithManyElementsSkipped':
    'Imported 1 notebook and {elements} elements ({skipped}\u00A0skipped).',
  // src: docs/notes/B3e-review.md R3, RC2-2, RC3-5 (E6 item 8)
  'settings.backupImportedManyWithOneElementSkipped':
    'Imported {notebooks} notebooks and 1 element ({skipped}\u00A0skipped).',
  // src: docs/notes/B3e-review.md R3, RC2-2, RC3-5 (E6 item 8)
  'settings.backupImportedManyWithManyElementsSkipped':
    'Imported {notebooks} notebooks and {elements} elements ({skipped}\u00A0skipped).',
  // src: docs/notes/B3e-review.md R3, RC2-2 (E6 item 8)
  'settings.backupImportedOneWithOneElementSkippedOnly': 'Imported 1 notebook. 1 element skipped.',
  // src: docs/notes/B3e-review.md R3, RC2-2 (E6 item 8)
  'settings.backupImportedOneWithManyElementsSkippedOnly':
    'Imported 1 notebook. {skipped} elements skipped.',
  // src: docs/notes/B3e-review.md R3, RC2-2 (E6 item 8)
  'settings.backupImportedManyWithOneElementSkippedOnly':
    'Imported {notebooks} notebooks. 1 element skipped.',
  // src: docs/notes/B3e-review.md R3, RC2-2 (E6 item 8)
  'settings.backupImportedManyWithManyElementsSkippedOnly':
    'Imported {notebooks} notebooks. {skipped} elements skipped.',
  // end B3e (E6)
} as const;

registerStrings(versionsStrings);

type VersionsStrings = typeof versionsStrings;

/** A key of {@link versionsStrings}. */
export type VersionsStringKey = keyof VersionsStrings;

type Placeholders<K extends VersionsStringKey> = ExtractPlaceholders<VersionsStrings[K]>;

type KeysWithoutParams = {
  [K in VersionsStringKey]: [Placeholders<K>] extends [never] ? K : never;
}[VersionsStringKey];

type KeysWithParams = Exclude<VersionsStringKey, KeysWithoutParams>;

/**
 * `formatString` with its key widened to `string`: these keys are not `StringKey`s, and `registerStrings` above has
 * put every one of them in the live catalogue that `formatString` reads.
 */
const format = formatString as (
  key: string,
  params?: Readonly<Record<string, string | number>>,
) => string;

/** `t()` for {@link versionsStrings}, with the same compile-time placeholder check (a missing or extra param fails). */
export function versionsText(key: KeysWithoutParams): string;
export function versionsText<K extends KeysWithParams>(
  key: K,
  params: Readonly<Record<Placeholders<K>, string | number>>,
): string;
export function versionsText(
  key: VersionsStringKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  return format(key, params);
}

// B3e (E6): typed toast helper for lazy versionsStrings keys (keeps en.ts and StringKey lean).
const rawShowToast = showToast as (options: {
  readonly key: StringKey;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly tone?: ToastTone;
  readonly action?: { readonly key: StringKey; readonly run: () => void };
}) => () => void;

export function showVersionsToast(options: {
  readonly key: KeysWithoutParams;
  readonly tone?: ToastTone;
  readonly action?: { readonly key: 'sync.openRestored'; readonly run: () => void };
}): () => void;
export function showVersionsToast<K extends KeysWithParams>(options: {
  readonly key: K;
  readonly params: Readonly<Record<Placeholders<K>, string | number>>;
  readonly tone?: ToastTone;
  readonly action?: { readonly key: 'sync.openRestored'; readonly run: () => void };
}): () => void;
export function showVersionsToast(options: {
  readonly key: VersionsStringKey;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly tone?: ToastTone;
  readonly action?: { readonly key: 'sync.openRestored'; readonly run: () => void };
}): () => void {
  return rawShowToast({
    key: options.key as string as StringKey,
    ...(options.params !== undefined ? { params: options.params } : {}),
    ...(options.tone !== undefined ? { tone: options.tone } : {}),
    ...(options.action !== undefined
      ? { action: { key: options.action.key, run: options.action.run } }
      : {}),
  });
}
// end B3e (E6)
