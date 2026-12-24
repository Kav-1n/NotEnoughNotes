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

## Check 1

Re-checked `0477b2f4..f974f614` on 2026-12-24 (the queue is gone). No app code changed.

### Verdict: READY

Finding 1 is closed, and every check below passes. One new low finding (6).

### What was asked

- **The pending-write count** (`src/app/services/device/store.ts:181-209`): up before `store.tx`, down in `finally`.
  After success, 30 quick writes, one refusal, three refusals, `set`/`reset` mixed, a subscriber calling `set`, a
  throwing `broadcast.post`, a late retry and both missed-announcement cases, a later announcement from another tab
  was read. With the store closed and disposed while two writes waited, both settled; no re-read runs then. The count
  stays up only while a write has not settled (a full disk retries without end), which is intended.
- **Earlier probes:** 42 quick writes gave 42 transactions and announcements, all resolved, last value on disk;
  `set`/`reset` in both orders correct; a late retry left the newer value (72) on disk; three strict writes refused
  for good all rejected with three reports; a subscriber's nested `set` held.
- **Finding 1 closed:** two `set`s in one task open two transactions before either commits. The 2 new tests fail on
  the `64328ebd` store (13 others pass) and pass now.
- **Template rollback:** a strict add refused with an announcement missed left no record in memory or on disk. The
  rollback's own `set` discards the re-read (generation check). With the rollback refused too, memory did not get the
  record back.

### Findings

6. **Low. The re-read can put an older value over a newer one in memory** (`store.ts:206`). Forced in a unit
   test: a write waits on a full disk; another tab stores 72 and announces it; this tab then sets 80; both of this
   tab's writes are refused for good. Memory goes from 80 back to 72, which is what disk holds and a reload would
   show. It breaks "a failed write keeps the value in memory" (`store.ts:19`). It needs a full disk and then a
   permanent refusal. Possible fix, not tried: `missedAnnouncements.delete(key)` in `set()` and `reset()`, so only an
   announcement newer than the last local change is re-read.

Earlier findings: 1 closed. 2 and 5 unchanged. 3 is now partly closed (re-read after a refused last write); a
rollback still writes over the other tab's entry, as the author's note says (seen in the probe). 4 is replaced: there
is no queue; on a full disk each write retries on its own, as before `d758ac5c`.

### Checks

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests | 5,933 passed, 2 expected failures, 3 skipped |
| `build:e2e`; `b4-pages`, `b7-pdf`, `storage`, all their projects, one queue turn | 85 passed, 35 skipped, none failed |

Probes were temporary specs, removed.

### Unproven

No iPad, no real full or broken disk. A tab killed between two writes was not tried in a browser; finding 1 is closed
by the transaction count. A record coming back after a rollback through another of this tab's writes was not tried
(by reading it would only mirror what disk already holds). `build`, `check:bundle` and `check:deps` were not asked for
and not re-run here.
