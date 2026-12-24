# SETTING-ORDER review

Reviewed `d758ac5c..64328ebd` on 2026-12-24. No app code changed.

## Verdict: READY

The stale late retry is fixed, the new tests fail on the old source, and every gate passes. Nothing found is high
severity. Finding 1 is a small new loss window that a follow-up can close.

## Findings

1. **Low. A second write of a key is not issued until the first has committed** (`src/app/services/device/store.ts:193`).
   The old store issued each at once. If the page dies in between, the newer value is lost.
   - Normal disk: the window is one commit. Full disk after space is freed: up to about 6 s (one retry delay), where
     the old store wrote the newer value at once. So both are worse than before, as the author's note partly says.
   - `LocalStore.tx` calls the callback again on every retry, and the callback reads memory (`store.ts:181`). A late
     retry therefore stores the newest value **without any queue**. Tried on a temporary copy of the store with
     `write()` called at once and only the pending marker kept: all 13 tests in `device.test.ts` passed. A real change
     needs a pending *count* for the other-tab check (`store.ts:128`). The task spec asked for one write at a time, so
     this is the coordinator's choice.
2. **Low. `strict` follows the transaction, not the value** (`store.ts:176-189, 236-240`). Only with a permanent
   refusal (not a full disk):
   - A (strict) is refused and a waiting B lands: A rejects, although a newer value was stored. The existing test
     "rejects and reports only the write that failed" asserts this, and the spec asked for it.
   - A lands already holding B's value, then B's own write is refused: B (strict) rejects although its value **is**
     stored. For a template, the rollback then removes it; if the rollback is refused too, the template returns after a
     reload despite "couldn't be saved".
3. **Low. Another tab's announcement is dropped, not deferred** (`store.ts:128`).
   - While a write waits, this tab then overwrites the other tab's value. For a list
     (`pages.customTemplates`) the other tab's new entry is gone. The author's note says so.
   - If this tab's write is then refused for good, memory keeps this tab's value and disk the other's until the next
     announcement or reload.
4. **Low. The queue has no limit on a full disk** (`store.ts:192-200`). Every `set` adds a waiting write
   (`editor.lastView` is saved often, `src/app/editor/mountEngine.ts:65`). After space is freed they run one by one,
   each rewriting the newest value and each announcing to other tabs. Still better than the old parallel retry loops.
5. **Nit. An error in `applyNow` now only reaches the console** as an uncaught promise rejection
   (`src/features/templates/ui/PaperTemplateSheet.tsx:344`, called through `void handleFileImport`). The app has no
   `unhandledrejection` handler. The sheet stays usable: the selection and name are set before the call and there is no
   busy state. Read only; no error was forced.

## The other questions

- **Many quick writes (42 in one task):** all resolved, 42 transactions and 42 announcements (one per write, as
  before), memory and disk on the last value.
- **`set` then `reset`, and the reverse:** memory and disk correct in both.
- **Refused for good:** three strict writes all rejected, three reports, no announcement, none left pending.
- **Store closed while one waits:** both strict writes rejected with `StoreClosedError`, each reported.
- **No write is skipped:** every caller gets the result of its own transaction.
- **Pending or unhandled promises:** none found; the queue tail swallows only its own copy of a failure.
- **Subscriber calling `set`:** its write queues first; both resolve, memory and disk hold the subscriber's value.
- **Single write:** the same path as before (`write()` is called directly when nothing is queued). Not timed.
- **Tab closed or hidden:** by `location.reload()` probe on both engines, 5 runs each, old and new store alike: one
  write kept, two writes in one task kept the second. A write made **inside `pagehide`** was lost 5 of 5 on both, so
  that is older than this change (cause not examined). The reload keeps the page alive long enough for finding 1's
  second write to be issued, so the probe does not show the window.
- **Templates:** picture and PDF share `addCustomTemplate`; the rollback is the reviewed one. A PDF whose list write
  was refused showed "couldn't be saved" and listed nothing, on chromium-landscape and webkit-landscape.

## Checks

| Check | Result |
|---|---|
| New tests on the old `store.ts`, `templateImporter.ts`, `custom.ts`, `index.ts`, sheet | 3 store + 1 PDF fail, as claimed |
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests | 5,931 passed, 2 expected failures, 3 skipped |
| `build`, `check:bundle` (entry 195.9 of 200 KB, editor 232.6 of 250 KB), `check:deps` | pass |
| `b4-pages`, `b7-pdf`, `b2w-boot`, `storage`, all their projects | 106 passed, 35 skipped, none failed |

Probes were temporary specs, removed afterwards.

## Unproven

No iPad, no real full or broken disk: every failure was forced. Finding 1's window was not reproduced in a browser (a
killed tab was not tried). Findings 2 and 4 are only partly run: the "B rejects" case was forced in a unit test, its
template consequence and the queue growth are by reading.
