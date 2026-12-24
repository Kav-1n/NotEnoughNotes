# TEMPLATE-SAVE review (PARTIAL: stopped on the disk limit)

Reviewed `5a2b215b..06999a78`. Stopped on 2026-12-24 because free disk read 9.8 GB (task limit: 10.3 GB).
**No verdict yet.** No app code changed.

## Checks run
- New tests with the old `store.ts`, `custom.ts`, `PaperTemplateSheet.tsx`: 3 fail, 8 pass (the unreadable-picture test
  passes on both, as the author says). Files restored afterwards.
- `format:check`, `typecheck`, `lint`, `check:deps`: pass.
- All unit tests: 443 files passed, 1 skipped; 5,925 passed, 2 expected failures, 3 skipped.

## Not run
`build`, `check:bundle`, `b4-pages`, `b6-images`, `b7-pdf`, the new browser test on the old source, the 10x + 10x
`[SEC-2]` webkit-portrait runs, the forced `QuotaExceededError` probe, and any probe of the rollback or the sheet.

## Findings so far (from reading the code only; none is proven by a run)
1. **Low, `strict` (item 1).** `importImageTemplate` (`src/features/templates/custom.ts:270`) is the only caller that
   passes it, and the sheet catches its rejection. Other callers behave as before. A failed write posts nothing to other
   tabs; a rollback write that works does.
2. **Low, rollback (item 2), `custom.ts:271-279`.** It filters the list as it is at that moment, so a template added in
   this tab meanwhile is kept. If another tab wrote and its broadcast has not been handled yet, the rollback writes this
   tab's older list over it (the first write has the same race, as every `set` did before). If the rollback write also
   fails for a reason other than a full disk, memory has no record and the disk keeps the old list.
3. **Low, orphan picture.** The blob stays after a failed list write. `src/storage/blobGc.ts` should delete it in a
   later session: nothing references it, the record is no longer pinned, and the grace time is 24 h.
4. **Low, wider `try` (item 3), `PaperTemplateSheet.tsx:310-344`.** `applyNow` (lines 319 and 340) is inside it, so a
   throw while applying would say "couldn't be saved" after the template was saved. Before, it showed nothing.
5. **Full disk (item 4): the author's note looks wrong, to be proven.** `localStore.ts:422` reports `storage.full` on
   every retry; `boot.tsx:164` and `:203` pass it to `statusFeeds.ts:141`, which opens the "iPad storage is full" sheet.
   So the user should see that sheet, not nothing. The import should stay pending, and the sheet should reopen after
   Done at the next retry. For a failed list write the template should be listed while pending.
6. **Possible older fault to test, not from this change.** Two list writes retrying on a full disk can finish out of
   order (`localStore.ts:423`), so an older list could overwrite a newer one.
7. **PDF path (item 5), `src/features/pdf/templateImporter.ts:140`.** The same `strict` write and rollback looks safe:
   `deps.device.set` already has the option type, and the sheet's new `catch` would show the message. Not tried.
