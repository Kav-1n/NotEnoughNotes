# SETTING-ORDER: a late retry must not replace a newer device setting

Branched from `d758ac5c`. Findings 1, 2 and 4 and the PDF path of `TEMPLATE-SAVE-review.md`.

## Cause
`LocalStore.tx` retries a write refused for lack of space. The device settings store issued each write on its own,
with the value of that moment, so an older write retrying late overwrote a newer one on disk.

## Change
- `src/app/services/device/store.ts`: one write at a time for each key. The value is read from memory inside the
  transaction, so a waiting write and every retry store the newest value. `reset()` uses the same queue.
- A key with a write still to land ignores another tab's announcement for it: reading disk then would put the older
  value in memory, and the waiting write would store that.
- `addCustomTemplate` (`src/features/templates/custom.ts`) holds the strict write and rollback; the picture and PDF
  importers both use it. The KNOWN_ISSUES entry is removed.
- `PaperTemplateSheet.tsx` applies the template after the `try`.
- The full-disk sentence in `TEMPLATE-SAVE.md` is corrected.

No change of look or text, storage format or the retry in `localStore.ts`.

## Behaviour to know
- A second write of the same key waits for the first. On a full disk it lands with the first one's next retry (up to
  about 6 s after space is freed) instead of at once.
- While a key's write is waiting, a change made to it in another tab is not read; this tab's value is written over it.
- If a tab is closed while one write of a key is running, a second one still waiting is not issued.

## Checks
- New tests on the old source: 3 of the 5 new store tests fail (late `set` over `set`, late `set` over `reset`,
  another tab's announcement while waiting), and the new PDF importer test fails. The other 2 store tests (keys do
  not wait for each other; a failure rejects only its own write) pass on both, as guards.
- `format:check`, `typecheck`, `lint`: pass. All unit tests: 5,931 passed, 2 expected failures, 3 skipped.
- `build`, `check:bundle` (library entry 195.9 of 200 KB, editor 232.6 of 250 KB), `check:deps`: pass.
- `b4-pages`, `b7-pdf`, `q2-a11y-audit`, `t14-reflow`, `c4-align-guides`, `b2w-boot`, `storage`, all their projects:
  177 passed, 35 skipped. The `Settings` cases of `d4b-library`, `d4d-geometry`, `b10-search` and
  `v1-visual-baselines`: 12 passed, 3 skipped. No spec is named for settings; these are the ones chosen for it.

## Unproven
No iPad and no real full disk: the failures are forced, in unit tests only. The `applyNow` move (finding 4) has no
test.
