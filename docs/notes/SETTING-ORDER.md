# SETTING-ORDER: a late retry must not replace a newer device setting

Branched from `d758ac5c`. Findings 1, 2 and 4 and the PDF path of `TEMPLATE-SAVE-review.md`.

## Cause
`LocalStore.tx` retries a write refused for lack of space. The device settings store issued each write on its own,
with the value of that moment, so an older write retrying late overwrote a newer one on disk.

## Change
- `src/app/services/device/store.ts`: the value is read from memory inside the transaction, so every retry stores
  the newest value. Each `set()` and `reset()` issues its write at once. The first version also queued writes for each
  key; the follow-up removed the queue (review finding 1): it was not needed and delayed the newer value's write.
- A key with a write still to land does not read another tab's announcement: reading disk then would put the older
  value in memory, and the retry would store that. If the last own write is then refused, the key is read from disk
  once (review finding 3).
- `addCustomTemplate` (`src/features/templates/custom.ts`) holds the strict write and rollback; the picture and PDF
  importers both use it. The KNOWN_ISSUES entry is removed.
- `PaperTemplateSheet.tsx` applies the template after the `try`.
- The full-disk sentence in `TEMPLATE-SAVE.md` is corrected.

No change of look or text, storage format or the retry in `localStore.ts`.

## Behaviour to know
- While a key's write is still to land, another tab's change to it is not read; if this tab's write then lands, it
  replaces that change.
- A refused template save removes its record from this tab's list and writes that list at once. That can replace
  another tab's entry: the rollback runs before the re-read above lands.
- `strict` follows its own transaction, not the value (review finding 2, left as is).

## Checks
First version (`64328ebd`):

- New tests on the old source: 3 of the 5 store tests failed, and the PDF importer test failed. The other 2 store
  tests pass on both, as guards.
- `b4-pages`, `b7-pdf`, `q2-a11y-audit`, `t14-reflow`, `c4-align-guides`, `b2w-boot`, `storage`: 177 passed, 35
  skipped. The `Settings` cases of `d4b-library`, `d4d-geometry`, `b10-search` and `v1-visual-baselines`: 12 passed,
  3 skipped.

Follow-up without the queue (`29ead386`):

- The 2 new store tests (second write issued and on disk before the first one's retry; another tab's value read after
  a refused write) fail on `64328ebd` and pass now.
- `format:check`, `typecheck`, `lint`: pass. All unit tests: 5,933 passed, 2 expected failures, 3 skipped.
- `build`, `check:bundle` (library entry 195.9 of 200 KB, editor 232.6 of 250 KB), `check:deps`: pass.
- `b4-pages`, `b7-pdf`, `b2w-boot`, `storage`, all their projects: 106 passed, 35 skipped.

## Unproven
No iPad and no real full disk: every failure is forced. The `applyNow` move (finding 4) has no
test.
