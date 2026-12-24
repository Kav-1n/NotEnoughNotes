# TEMPLATE-SAVE review

Reviewed `5a2b215b..06999a78` on 2026-12-24. No app code changed.

## Verdict: READY

The change does what it was asked to: a refused write now gives a message and leaves no template listed. Nothing found
below is a high-severity fault introduced by it. The author's note is wrong about a full disk (finding 1); correct that
sentence when next touched.

## Findings

1. **Low (docs). A full disk does show a message** (`docs/notes/TEMPLATE-SAVE.md`, "Unproven" list: "shows no message
   here"). `src/storage/localStore.ts:422` reports `storage.full`, which reaches `src/app/services/statusFeeds.ts:141`,
   and the "iPad storage is full" sheet opens over the paper sheet. Seen with a forced `QuotaExceededError` on
   chromium-landscape and webkit-landscape.
   - The paper sheet itself shows nothing, and the import stays pending (9 refused writes in about 12 s).
   - After Done, the storage sheet comes back at a later retry.
   - Once writes work again, the template is listed, with no "couldn't be saved" message.
   - If only the list write is full, the template is **listed while pending** (`custom.ts:270`); a reload then would
     lose it. A truly full disk would normally stop at the picture write first, where nothing is listed.
   - **It does not miss the goal.** No code fix is needed for it; the smallest fix is correcting the note.
2. **Medium, older than this change (by reading: the retry and the written value are unchanged). A saved template can
   vanish after reload on a full disk.** Pick picture A while list writes are refused, wait about 16 s, free space, and
   pick B at once: both are listed, but after a reload only A is. A's late retry (`localStore.ts:423`) writes its older
   list over B's newer one (`src/app/services/device/store.ts:202-213`). Reproduced on both projects above. It can
   affect any device setting written twice during a full disk. Follow-up: have the retry write the current value, or
   queue writes for each key.
3. **Low. The rollback can overwrite another tab's template** (`src/features/templates/custom.ts:271-279`). With a
   second settings store writing between the failed write and the rollback, before its broadcast was handled, the other
   template was gone from disk. The old code wrote nothing after the failure. The window is very small.
4. **Low. The wider `try` can give the wrong message** (`PaperTemplateSheet.tsx:310-344`, `applyNow` at 319 and 340).
   When applying was forced to throw, the sheet said "couldn't be saved" although the template was saved and listed.
   Smallest fix: call `applyNow` after the `try`. I did not find a real way for applying to throw.
5. **Low. Sheet closed during the wait:** a later failure only reaches the console. By reading, a later success still
   applies the template to the page it was picked for, as before this change.

## The six other questions

- **`strict` (1):** only `importImageTemplate` passes it and the sheet catches the rejection. A failed write posts
  nothing to other tabs. Subscribers hear the add, then the removal.
- **Rollback (2):** with one failed write, or with both writes failing, memory and disk ended on the old list. A
  template added in the same tab meanwhile was kept. The stored picture was not collected at once and was collected by
  `runBlobGc` 25 h later.
- **PDF path (5):** the same `strict` write and rollback at `src/features/pdf/templateImporter.ts:140` looks safe:
  `deps.device.set` already has the option type and the sheet's new `catch` shows the message. It would share findings
  2 and 3. Read only, not built or run.
- **`[SEC-2]` webkit-portrait (6):** this branch 9 of 10, `5a2b215b` 10 of 10, in one queue turn. The failure was
  "Failed to load resource" for a `blob:` URL: a library cover thumbnail image (`_coverThumbImg_`). The changed code
  is not on that path. Why the URL failed (likely revoked while loading) is not proven, nor is that the old source
  never fails this way.

## Checks

| Check | Result |
|---|---|
| New unit tests on the old `store.ts`, `custom.ts`, `PaperTemplateSheet.tsx` | 3 fail, 8 pass, as expected |
| New browser test on the old source | fails on all 3 projects (unhandled `DataError`) |
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests | 5,925 passed, 2 expected failures, 3 skipped |
| `build`, `check:bundle` (entry 195.9 of 200 KB, editor 232.6 of 250 KB), `check:deps` | pass |
| `b4-pages`, `b6-images`, `b7-pdf`, all their projects | 157 passed, 35 skipped |
| `[SEC-2]` webkit-portrait, 10x here and 10x old | 1 failed here (above), 0 on old |

The probes for findings 1 to 5 were temporary specs, removed afterwards.

## Unproven

No iPad, no real full or broken disk: every failure was forced. Findings 2 to 4 were not run on the old source. Failed
test output is in `/tmp/nen-ts-review/fail-sec-new` until `/tmp` is cleared.
