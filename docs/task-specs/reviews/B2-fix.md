# B2-fix — coordinator rulings on the B2 review (2026-12-07)

Source: `docs/notes/B2-review.md` (commit `2485293` on `Kav1n/b2-model-storage`). Verdict: FIX NEEDED, with 0
blockers, 3 major, 5 minor and 5 nits. **I accept every finding** except where a ruling below changes it, and I add
one gap of my own to Issue 6 (the recovery copy). The review's Reviewer line names gemini-4-carbon; the reviewer was
claude-opus-5-5, and the re-check corrects that line.

Fix everything in the B2 worktree, on branch `Kav1n/b2-model-storage`, inside B2's allowed paths. First merge
`Kav1n/feat-notenoughnotes-ipad-app` into your branch (U1 code and docs; this file arrives with it). Never lose a
change: when a fix trades speed or tidiness against keeping data, keeping data wins.

## Required fixes

1. **Issue 1 (major, API): `applyRemote` waits behind the text guard.**
   - The per-doc chain keeps only: wait for an in-flight `open`, the `['ops','sync']` transaction, then the `update`
     and `committed` posts, the `committed` event and the compaction check. `applyRemote` resolves after those.
   - The in-memory apply to a loaded doc is queued, not awaited: FIFO per doc, shared with `tab` updates, behind
     `gateRemoteApply`, re-checked every frame and forced 2 s after each update was queued. N updates that arrive
     while the gate holds are all applied within 2 s of the first, never N × 2 s. A new update never applies ahead of
     updates already queued for its doc.
   - An apply that throws is caught, never an unhandled rejection: report `storage.corruptDoc` (`docId`, `reason`),
     make the doc read-only and non-compactable as the load path does for an undecodable record (D3), and go on with
     the next queued update.
   - ADR-0004 §7.3 (commit first, then apply) and §7.8 (the `ops` append never waits) are unchanged. I amend
     ARCH §6.3 today: the promise resolves after the commit and the posts.
   - Tests: with the gate held, 3 concurrent `applyRemote` calls on one loaded doc all resolve, and all 3 ops are
     stored, while the gate still holds; the applies then run in order when the gate opens, or all by 2 s after the
     first was queued when it never opens. A throwing apply reports, blocks nothing and leaves no unhandled rejection.
2. **Issue 2 (major): a non-transient error stops the commit loop.**
   - `LocalStore.tx`: an `AbortError` whose `tx.error` is null or itself an `AbortError` is transient (reopen and
     retry, like `UnknownError`). `fn` may have no outside side effects, so the retry is safe. Code in `fn` never
     calls `tx.abort()`: to cancel, it throws a typed error, which is rethrown and not retried. Say so in the TSDoc.
   - `runCommitLoop` never rethrows. On any error except `StoreClosedError` it puts the batch back at the front in
     order and reschedules with `computeRetryBackoffMs` on the injected clock (the attempt count resets after a
     commit). It reports once per failure streak with a new problem
     `{ code: 'storage.writeFailed'; docIds: readonly string[]; error?: unknown }` (API, additive: B2w records it
     and shows nothing more, because the save status already drives Can't save). `QuotaExceededError` keeps the
     existing `storage.full` path.
   - While retries fail, status escalates to `error` after 2 s (the existing watchdog), `flush()` stays pending and
     never rejects, writing stays possible, and `exportState` includes every queued change. A public `flush()`
     during a backoff wait cancels the wait and retries at once (B2w's Retry button). After a successful retry the
     status returns to `saved` and the waiters resolve.
   - No storage background task (commit loop, compaction, GC, purge sweep, queued applies) may end in an unhandled
     rejection: each one catches, reports, then reschedules or stops as its spec says.
   - Tests: the reviewer's P2 (`ConstraintError`), P3 (`AbortError` without a cause) and P4 (hung, then aborted)
     join the D7 suite. Each ends with the stroke stored, `flush()` resolved, status `saved` and no unhandled
     rejection. Add a persistent failure that later recovers: status `error`, `flush()` pending, `exportState` has
     the stroke, exactly one `storage.writeFailed`, then `saved` once the fault clears.
3. **Issue 3 (major): the purge sweep re-scans everything for each tombstone.**
   - For each tombstone, first check with key-only reads whether `nb:<id>` has stored data (a `docs` row or any op).
     If it has none, skip the tombstone: no decode and no op scan. A purge deletes a notebook's docs in one
     transaction, and B11 never applies late files of a purged notebook, so a page of it can outlive `nb:<id>` only
     when its `nb:` doc never reached this device. That leftover is hidden, not lost; I log it in KNOWN_ISSUES.
   - When a tombstone remains, build the orphan index (`pg:` doc → `meta.notebookId`) at most once per sweep: doc ids
     from a key cursor over `docs` and a `nextunique` key cursor over `byDoc` (no `ops.getAll`, no op values);
     decode each stored `nb:` doc once for its page list; decode only the `pg:` docs that no stored `nb:` doc lists.
     `purgeLocal` builds the index once per call; a sweep passes its index to the purges it runs (an internal
     parameter), so a sweep builds it once.
   - The sweep runs in the `compaction` lane (there is no `background` lane) when `deps.scheduler` is given,
     yielding between docs; without a scheduler it yields a macrotask between docs.
   - Test, counting decodes and `getAll` calls: 30 tombstones whose notebooks are gone plus 200 stored pages give 0
     decodes and 0 `getAll` on `ops`. With one of those notebooks still stored, each `nb:` doc is decoded at most
     once and only unlisted `pg:` docs are decoded, whatever the tombstone count.
4. **Issue 4 (minor): whole-store `getAll()` reads.**
   - GC walks `docs` with a cursor, one record at a time, and reads ops per doc through `byDoc` key ranges, yielding
     between docs. It never holds every record at once.
   - GC reads blob metadata without blob data: a key cursor over an index whose keys carry what GC needs. You may add
     that index to the v1 schema (nothing has shipped, so `DB_VERSION` stays 1); say so in the note.
   - `loadDevice` stays exact: a cursor over `ops`, one value at a time, never `getAll`. Compaction and purge already
     raise `meta.hlc`, so few ops are left to read. This also settles nit 13.
5. **Issue 5 (minor): leftover ops after a reload.**
   - `open()` with 1–49 stored ops calls `scheduleCompactionCheck(id, 0)`, so the idle timer starts.
   - For "loaded or not" (B2 §5), `createDocStore` also queues one `compaction`-lane task per session. It finds every
     doc with stored ops (a `nextunique` key cursor on `byDoc`) and runs the same check for each, yielding between
     docs. No new API.
6. **Issue 6 (minor): a purge races a sibling tab that is writing.**
   - When the recovery copy is taken, or when `purgeLocal` validates its target, record the newest op key of each
     target doc (a reverse key cursor on `byDoc`). Op keys come from IndexedDB in commit order, so they order writes
     across tabs; HLC values do not. Inside the purge transaction, read them again. If any grew, throw
     `DocInUseError(docId)` from `fn` (never `tx.abort()`), so nothing is deleted. `reconcilePurges` counts it in
     `skippedInUse` and retries on the next sweep; B9 already handles `DocInUseError` from `purgeLocal`.
   - Coordinator gap: on that retry, `findRecoveredFrom` finds the first copy, so the sweep would skip copying and the
     stroke written after the copy would be purged. Fix: persist in device `meta` (a typed key) which copy was taken
     for which target and the newest op key it covered. When a target doc has an op newer than that, take a new copy
     even though `findRecoveredFrom` finds one. Two recovered notebooks are better than one lost stroke; never delete
     or merge the first copy.
   - Test: a sibling tab (a second `DocStore` on the same database) writes to a target page between the copy and the
     purge. Its stroke survives the purge attempt; the next sweep makes a second copy that contains it, then purges.
7. **Issue 7 (minor): `destroy()` drops queued changes.**
   - `destroy()` keeps its signature. Before it tears down docs and listeners, it drains every text buffer into the
     queue and starts the commit loop at once (no frame wait). The loop commits everything queued at that moment,
     with the Issue 2 retries, and then stops. After `destroy()` nothing is opened or compacted.
   - Flush waiters keep today's rules: they resolve when their changes commit, or when the store closes first (the
     changes then stay in `unsavedAfterClose`, as on `versionchange`). `flush()` still never rejects.
   - TSDoc and the note's API table say: "`destroy()` commits what is queued but does not wait for it; `await
     flush()` first when you need to know it is saved." With that, Issue 7 needs no API change (B2w's `dispose()`
     already awaits `flush()` first).
   - Tests: a stroke and a text edit inside the 250 ms window, then `destroy()` without `flush()`; a new `DocStore`
     on the same database reads both. A `flush()` pending at `destroy()` resolves only after the commit.
8. **Issue 8 (minor): test gaps.** Every gap the review lists gets a test (rulings 1, 2, 3 and 6 name them). Add a
   helper, imported by every `src/storage` and `src/model` test file, that fails the test during which an unhandled
   rejection happens (`vitest.config.ts` is outside B2's paths, and Vitest's run-level report does not name the
   test). Re-run the `[SYNC-1]` torture property with it.
9. **Nits 9–13.**
   - 9: remove discarded items from the redo stack so that their keep flags clear, using an API that the installed
     yjs 13.6.33 exports. If none exists, keep the truncation and add a comment that names the leak and its bound.
   - 10: a comment at the overflow branch (year 10889; `observe` rejects values past the cap).
   - 11: truncate `bookmarkLabel` to `MAX_BOOKMARK_LABEL_LENGTH` on read, with a test.
   - 12: add `reservedClientIds` and `onCallbackError` to the note's API table.
   - 13: settled by ruling 4.

## Not required now

- Web Locks or a BroadcastChannel "open anywhere" query for purge (Issue 6, optional): the op-key check covers it.
- Splitting a failing batch to isolate one bad op (Issue 2): ops are plain bytes and fields, so a persistent
  non-transient error is not expected. Q3's fault injection will tell.
- Real-iPad timings for the sweep, GC and boot reads: Q1.
- All 7 coordinator amendments and both author additions stand, as the review found.

## Proof required

Add a `## Review fixes` section to `docs/notes/B2.md` with all of the following:

- A table: issue → fix → files → test → result.
- The reviewer's probes P2, P3, P4 and P5 re-run, each passing, with zero unhandled rejections.
- The Issue 3 counts before and after (decodes and `getAll` calls for the test's tombstones).
- One list of the API changes, for B2w and B11: `storage.writeFailed`; when `applyRemote` resolves; `destroy()`
  commits; the `AbortError` retry and the no-`tx.abort()` rule; the v1 index, if you add one.
- A full, clean `npm run ci` at the final commit (all 9 stages; `E2E_WORKERS=2`, `E2E_PORT=5872`), tail pasted.

Commit on `Kav1n/b2-model-storage` with clear messages, then send `worker_done` with the final commit hash. The
reviewer re-checks the fixes afterwards.
