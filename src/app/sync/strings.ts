import { formatString, registerStrings, type ExtractPlaceholders } from '@/ui/strings';

/**
 * B11w's sync strings that only lazy chunks render (B11w-fix ruling 1): the activity and pending lines
 * (`viewText.ts`), the merge announcements (`ui/controls.ts`), the Settings → Sync off body
 * (`settings/SyncSettingsSection.tsx`) and the reconnect detail (`ui/problems.ts`). They live here, not in `en.ts`,
 * so the library's initial chunk does not carry them; `en.ts`'s B11w region keeps only `sync.signInOffline`
 * (U1's `showToast` takes a typed `StringKey`).
 *
 * Importing this module registers them with `registerStrings()`, and the only way to read them is `syncText()` or
 * `syncPlural()` from this same module, so nothing can render one before it is registered. They are not
 * `StringKey`s, so `t()` cannot name them; `strings.test.ts` keeps the keys out of `en.ts` and `editor.ts`.
 */
export const syncStrings = {
  // src: coordinator (B11w rulings)
  'sync.pendingChangesOne': '1 change waiting to back up',
  // src: coordinator (B11w rulings)
  'sync.pendingChangesMany': '{count} changes waiting to back up',
  // src: coordinator (B11w rulings)
  'sync.pendingFilesOne': '1 file waiting to back up',
  // src: coordinator (B11w rulings)
  'sync.pendingFilesMany': '{count} files waiting to back up',
  // src: coordinator (B11w rulings)
  'sync.activityUploading': 'Backing up · {done} of {total}',
  // src: coordinator (B11w rulings)
  'sync.activityDownloading': 'Downloading changes · {done} of {total}',
  // src: coordinator (B11w rulings)
  'sync.activityReconciling': 'Checking Google Drive…',
  // src: coordinator (B11w rulings)
  'sync.activityCompacting': 'Tidying up backups…',
  // src: coordinator (S7)
  'sync.announceMergeConfirmed': "Syncing with {email}'s Google Drive. Nothing was deleted.",
  // src: coordinator (S7)
  'sync.announceMergeCancelled': 'Sync is off. Your notes stay on this iPad.',
  // src: docs/design/screens/11-settings.md §2.5
  'sync.offBody':
    'Your notebooks are saved on this iPad. Sign in with Google Drive to back them up and sync across iPads.',
  // src: docs/design/screens/08-sync-storage.md §2
  'sync.reconnectDetailBody':
    "Google Drive needs you to sign in again. Your notes stay saved on this iPad — tap below whenever you're ready to resume backup.",
} as const;

registerStrings(syncStrings);

type SyncStrings = typeof syncStrings;

/** A key of {@link syncStrings}. */
export type SyncStringKey = keyof SyncStrings;

type Placeholders<K extends SyncStringKey> = ExtractPlaceholders<SyncStrings[K]>;

type KeysWithoutParams = {
  [K in SyncStringKey]: [Placeholders<K>] extends [never] ? K : never;
}[SyncStringKey];

type KeysWithParams = Exclude<SyncStringKey, KeysWithoutParams>;

/** Keys a plural form may use: no placeholder, or only `{count}`. */
type PluralFormKey = {
  [K in SyncStringKey]: [Placeholders<K>] extends ['count'] ? K : never;
}[SyncStringKey];

/**
 * `formatString` with its key widened to `string`: sync keys are not `StringKey`s, and `registerStrings` above has
 * put every one of them in the live catalogue that `formatString` reads.
 */
const format = formatString as (
  key: string,
  params?: Readonly<Record<string, string | number>>,
) => string;

/** `t()` for {@link syncStrings}, with the same compile-time placeholder check (a missing or extra param fails). */
export function syncText(key: KeysWithoutParams): string;
export function syncText<K extends KeysWithParams>(
  key: K,
  params: Readonly<Record<Placeholders<K>, string | number>>,
): string;
export function syncText(
  key: SyncStringKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  return format(key, params);
}

const pluralRules = new Intl.PluralRules('en-US');

/** `tPlural()` for {@link syncStrings}: `Intl.PluralRules('en-US')` picks `one` or `other`, given `{count}`. */
export function syncPlural(
  count: number,
  forms: { readonly one: PluralFormKey; readonly other: PluralFormKey },
): string {
  return format(pluralRules.select(count) === 'one' ? forms.one : forms.other, { count });
}
