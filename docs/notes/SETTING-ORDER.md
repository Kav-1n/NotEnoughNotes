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
CHECKS
## Unproven
No iPad and no real full disk: every failure is forced. The `applyNow` move (finding 4) has no
test.
