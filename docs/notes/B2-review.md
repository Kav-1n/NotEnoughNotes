VERDICT: FIX NEEDED

# B2 review: model, storage, history (independent reviewer)

- **Commit reviewed:** `a9433bf` on `Kav1n/b2-model-storage`. The merge-base with `Kav1n/feat-notenoughnotes-ipad-app` is `6795767`. The change is 52 files, +20,081/−3 lines.
- **Reviewer:** claude-opus-5-5 (a different model family from the author, gemini-4-carbon). Focused re-check on 2026-12-07: claude-sonnet-5-5. Review date: 2026-12-07.
- **Scope:** the B2 spec deliverables, the seven coordinator amendments, and the author's two additions: the BASE62 hardening and the `Uint8Array` blob fallback.
- **Method:** I read the code. I ran `npm run ci` once. I wrote my own probe tests against the real modules; they were temporary `src/**/__probe__*.test.ts` files and are deleted now. Copies are in `%TEMP%\nen-b2r\`.

**Summary:** the data core is mostly solid.
- In my own torture runs (two `DocStore`s on one database, compaction, reloads, `UnknownError`/`InvalidStateError`/`QuotaExceededError`/forced-close faults), no acknowledged stroke was lost or duplicated.
- Fixes needed: two defects on the write and sync paths break spec promises, and the purge sweep has a cost problem that grows with the user's history.
- **Issue 2 can lose the last stroke.** A transaction that ends in a non-transient error such as a plain `AbortError` stops the commit loop for good.
- **Issue 1 changes when `applyRemote` resolves.** It is tagged **API** because B11 and B2w build on it.

## `npm run ci` (one run, `E2E_WORKERS=2`, `E2E_PORT=5872`)

Wall time: **568.4 s** (CI's own total is 566.82 s). Exit 0.

```
  [1/9] format:check   PASS    21.48s  Prettier format check
  [2/9] lint           PASS   226.57s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    15.36s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     1.86s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS    75.58s  Vitest unit tests & coverage thresholds
         projects: node: 136 ran, 0 skipped · jsdom: 3 ran, 0 skipped
  [6/9] build          PASS    72.70s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            PASS   142.37s  E2E build & Playwright (8 WebKit/Chromium projects)
         projects: webkit-landscape: 10 ran, 2 skipped · webkit-portrait: 10 ran, 2 skipped · chromium-landscape: 12 ran, 0 skipped · ...
  [8/9] check:deps     PASS     6.94s  Licences, singletons & exclusions
  [9/9] audit          PASS     3.94s  Security vulnerability audit
  Result: ALL STAGES PASSED · Total duration: 566.82s
EXIT 0 SECONDS 568.4236788
```

- **WebKit skips:** two per WebKit project. They are `test.skip` calls guarded on capabilities (`hasIndexedDb`, `hasBroadcastChannel`) with stated reasons ([storage.spec.ts](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/e2e/storage.spec.ts#L97-L101)). The skips are reasoned, and they fall within acceptance item 7.
- **Audit:** it reports 4 moderate advisories but passes under the project's audit policy. They are pre-existing, not from B2, because `package.json` and the lockfile are unchanged.

## Probe table

| # | Property | Probe (my own) | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | The `applyRemote` ops append never waits on the text guard (ADR-0004 §7.3 step 8, §7.8; B2 §5) | Gate held (`gateRemoteApply(() => true)`) on a loaded page. Fire 3 `applyRemote` calls at once. Count `local:false` ops without advancing the clock. | 3 committed at once | **1** committed and 0 settled. After +2 s: 2 committed, 1 settled. After +4 s: 3 committed, 2 settled. | **DEFECT** (issue 1) |
| P2 | `flush()` resolves and the stroke is saved after a non-transient tx error | `failNextTx('ConstraintError')`, then a stroke, then `flush()`, pumping 25 s of fake time | Stroke saved and flush resolves, or a problem is reported and retried | Flush **never resolves**. 0 ops stored. Status stays `error`. 1 unhandled rejection. | **DEFECT** (issue 2) |
| P3 | Same, with a plain `AbortError` (no underlying `tx.error`) | `failNextTx('AbortError')` | Same as P2 | Flush times out (200 rounds). Status `error`. Unhandled `AbortError`. | **DEFECT** (issue 2) |
| P4 | Status reaches `error` after 2 s on a hung tx and recovers | Hang the next request. Status at 1.9 s and 2.1 s. Then `releaseHungRequests('abort')`, then `flush()`. | `saving`, then `error`, then `saved` | `saving`, then `error` as expected, but it **never recovers** (flush unresolved after 200 s of fake time) | **DEFECT** (issue 2). The 2 s escalation is fine. |
| P5 | No lost or duplicated stroke | 3 seeds × 260 strokes from two tabs on one DB. Random `UnknownError`×1–3, `InvalidStateError`, `QuotaExceededError`×2, forced close on request n+1..4, hang then release (complete or abort), +11 s idle compaction, tab reloads (flush, destroy, re-boot). Final check from a fresh tab. | 260/260 strokes, 0 extra, flush never rejects | 260/260, 0 missing, 0 extra, 0 rejections, 0 timeouts (3, 7 and 15 reloads). Both statuses `saved`. | OK, but the hang-abort cases produced unhandled `AbortError`s (issue 2). The run survived only because the next edit restarted the loop. |
| P6 | `onBeforeFlush` (amendment 7) | 3 callbacks: a writes a stroke, b throws, c calls `flush()` | Order a, b, c. The write is part of the flush. The throw is isolated. The nested `flush()` returns the same promise. `destroy()` clears. | Order `abc`. Nested promise is the same one. Flush resolved with the stroke op committed (1 op). No callbacks after `destroy()`. | OK |
| P7 | HLC monotonic, u16 overflow, 24 h cap | 70,000 `now()` calls in one ms. `observe` at now+24 h+10⁷ ms and at exactly now+24 h. | Strictly increasing. Overflow rolls into ms+1. Beyond-cap value ignored, at-cap value accepted, next `now()` greater. | `{10001, 4464}` after the overflow. Beyond-cap ignored. At-cap `{86410000, 5}` accepted, next `{…, 6}`. | OK |
| P8 | Order keys are total (BASE62 hardening) | fast-check, 3,000 runs: random strings, null, valid keys, equal and inverted bounds, n = 1..5 | Never throws. Result is a valid key. `ordersBetween` strictly ascending. Strictly between distinct valid bounds. | All held | OK |
| P9 | Undo never reverts remote or tab changes | 2-doc entry, then a remote stroke on doc A and a tab stroke on doc B, then undo, then redo | Undo leaves `r1`/`t1`. Redo restores `l1,r1`/`l2,t1`. | As expected | OK |
| P10 | Undo of a local stroke a remote later overwrote | Local `x=[1]`, then remote `x=[7]`, then undo | Remote value kept | `[7]` | OK |
| P11 | `discardTop` (amendment 5) | `discardTop(notTop)`, then `discardTop(top)` | `false`, then `true`, the entry reverted, nothing left to redo | Matches the spec's semantics: it reverts the entry and strips the new redo items. (My first expectation that content stays was wrong; the spec says it reverts.) | OK |
| P12 | Bookmark label 120/121; `IntegratedFragmentError` (amendments 4 and 6) | Create with 120 chars, update with 121, clear with `null`. Text item with an integrated fragment, then with a preliminary one. | 120 kept, 121 throws, `null` clears. Integrated throws `IntegratedFragmentError`; preliminary is kept. | As expected (preliminary content reads back `hello`) | OK |
| P13 | Boundaries | `git grep` for `@/ink`, `@/ui`, `@/features`, `@/sync`, `@tiptap`, `react` in `src/{lib,model,storage}`. DOM globals in `ids`/`sha256`/`clock`. Top-level `let`. | none | none (only a doc comment mentions `crypto.subtle`) | OK |
| P14 | No dependency changes | `git diff 6795767...HEAD -- package.json package-lock.json` | empty | empty | OK |

## Issues (most severe first)

### 1. [major] [API] `applyRemote` on a guarded doc holds back later remote ops by up to 2 s each
- **Where:** [docStore.ts:1334-1402](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L1334-L1402), together with `enqueueOrApplyInMemory` at [docStore.ts:401-442](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L401-L442).
- **What is wrong:** the per-doc chain `await`s `enqueueOrApplyInMemory(...)` (line 1382) before the next `applyRemote` for that doc can run its `['ops','sync']` transaction.
  - While B5's text guard holds (the student is typing in a text box on that page), N queued remote updates take about 2N s to reach IndexedDB.
  - Each `applyRemote` promise also resolves only after the in-memory apply.
  - The `update` and `committed` broadcasts and the compaction check are delayed the same way.
- **Contract broken:** B2 §5 says "the `ops` append never waits (§7.8, last sentence)". ADR-0004 §7.3 step 8 says the same: "the deferral is capped at 2 s, so sync never stalls. The `ops` append is not deferred".
- **Effect on B11:** if B11 `await`s each `applyRemote` (the natural pattern for "the page token is persisted only after every change committed"), a pull of 30 log files for an open page stalls for about a minute while the user types. A crash in that window re-downloads everything.
- **Evidence:** probe P1, 1/3 ops committed at once, then 2/3 at +2 s, then 3/3 at +4 s. No author test covers more than one `applyRemote` under a held gate.
- **Fix:**
  - Keep only the IDB commit, the broadcasts and the compaction check inside the per-doc chain.
  - Start the in-memory apply without awaiting it: `void enqueueOrApplyInMemory(...)`. The deferred queue is already FIFO per doc, and Yjs tolerates out-of-order application anyway.
  - Resolve `applyRemote` when the commit is done.
  - Add a test: 3 concurrent `applyRemote` calls with the gate held commit 3 ops at once, and the doc applies all 3 at the latest 2 s later.
- **Why API:** this changes when `applyRemote` resolves (after the commit, not after the in-memory apply). B11 (and B2w if it wires the guard) should be told. If some caller really needs "applied in memory", add an explicit `whenApplied(docId)` or say so in the note.

### 2. [major] A non-transient error on the ops transaction stops the commit loop: `flush()` hangs, status stays `error`, and the last stroke is not saved
- **Where:** [docStore.ts:850-853](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L850-L853). The loop is started fire-and-forget at [docStore.ts:760](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L760) and [:1067](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L1067). Error classification is at [localStore.ts:89-98](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/localStore.ts#L89-L98) and [:442-446](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/localStore.ts#L442-L446).
- **What is wrong:** `LocalStore.tx` retries only `UnknownError`, `InvalidStateError`, a dropped connection and quota errors. Everything else is rethrown, including an `AbortError` whose `tx.error` is null and an aborted hung transaction. In `runCommitLoop`:
  - The batch is put back (`pendingOps.unshift`) and the error is rethrown out of `void runCommitLoop()`, which is an unhandled rejection.
  - Nothing reschedules the loop and no `onProblem` is sent.
  - `flush()` never settles, the 2 s watchdog shows `error` forever, and the strokes sit only in memory until another edit happens to restart the loop.
  - If the student closes the app after their last stroke, that stroke is lost. This contradicts PRD **Stroke durability**, B2 §5 ("`flush()` never rejects on transient errors; writing stays possible") and ARCH §9 D7.
- **How plausible:** an `AbortError` with no underlying error is what IndexedDB reports when the browser aborts a transaction. WebKit does this, for example, when it tears down a backgrounded page's connections (unverified on iPad; see Unverified). P4 shows a hung transaction that ends in abort is never recovered.
- **Evidence:** probes P2, P3 and P4. In P5, every hang-then-abort fault produced an unhandled `AbortError` (stack in faultyIdb `createHungRequest`). The torture run passed only because later strokes restarted the loop.
- **Test gap:** no storage test injects `AbortError` or `releaseHungRequests('abort')` on the commit path (`git grep "AbortError|releaseHungRequests('abort')" src/**/*.test.ts` finds only scheduler tests).
- **Fix:**
  - In `LocalStore.tx`, treat `AbortError` with a null or `AbortError` `tx.error` as transient (retry with backoff).
  - In `runCommitLoop`, never rethrow. On any error, keep the batch, report `onProblem` (for example a new `storage.writeFailed` code, or reuse an existing one), and reschedule with `computeRetryBackoffMs`. A persistent `DataCloneError` must still keep the stroke in memory and in `exportState`.
  - Add the P2–P4 cases to the D7 suite.
- **API:** the problem code would be a small addition to `StorageProblemCode` if added (B2w maps the codes). Tag it API only if a new code is chosen.

### 3. [major] `reconcilePurges` re-scans the whole database and decodes every page doc once per purged notebook, on every pull and at boot
- **Where:** [purge.ts:91-150](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/purge.ts#L91-L150) (`collectNotebookOwnedDocIds`), called from [purge.ts:627-628](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/purge.ts#L627-L628) and [:190](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/purge.ts#L190).
- **What is wrong:** for **every** validly purged notebook tombstone, the sweep calls `collectNotebookOwnedDocIds` *before* it checks `anyStored`. Each call:
  - runs `ops.getAll()` over the whole store;
  - loads all `docs` keys;
  - fully decodes (`decodeDocFromStore`) every stored `pg:` doc not listed in that notebook, just to read `meta.notebookId`.
- **Cost:** tombstones are kept forever (ADR-0003 §10), so after a term of use the cost is purged notebooks × all pages. Example: 30 × 2,000 = 60,000 full Yjs decodes, on the main thread and outside any scheduler lane, after every B11 pull (ADR-0004 §7.3 step 9) and at boot. That means visible jank and battery drain while writing. The cost scales with history, so CI will never see it.
- **Fix:**
  - First check whether `nb:<id>` or any of its listed pages has stored data, and skip at once when none does (the common case: long purged).
  - Build the orphan index (`pg:` doc → `meta.notebookId`) **once per sweep**, not once per tombstone. Use a key cursor over `docs` and the `byDoc` index's unique keys instead of `ops.getAll()`.
  - Run the sweep in a `background` scheduler lane, yielding between docs.
  - Add a test that counts decodes or `getAll` calls for N purged tombstones.

### 4. [minor] Whole-store `getAll()` loads in GC, boot and purge risk memory spikes on iPad
- **Where:** [blobGc.ts:136-137](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/blobGc.ts#L136-L137) (all `docs` and all `ops`), [:557](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/blobGc.ts#L557) (all `blobs`, **with their data**), [:646](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/blobGc.ts#L646), and [boot.ts:63](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/boot.ts#L63) (all ops, just to find the newest `at`).
- **What is wrong:** with native Blobs, `getAll` on `blobs` returns file-backed handles, which is cheap. With the author's `Uint8Array` fallback it materialises **every image, PDF and audio byte** at once.
- **Fix:**
  - For `blobs`, use a cursor that reads only `hash`/`touchedAt`/`createdAt`, or keep a separate metadata index.
  - For ops, iterate `byDoc` per doc.
  - For boot, use a reverse cursor on `ops`, or keep the `meta.hlc` already raised by compaction and purge.

### 5. [minor] Leftover ops (1–49) are never compacted after a reload
- **Where:** the `open()` path at [docStore.ts:1185-1192](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L1185-L1192).
- **What is wrong:** compaction is triggered at ≥ 50 ops on open, or by an idle timer that only starts after a commit or `applyRemote` in this session. A doc that was closed less than 10 s after its last edit (the app killed, the iPad locked) keeps its 1–49 ops until it is next written. The spec says "≥ 50 ops or 10 s after the last op, loaded or not".
- **Evidence:** P5 ended with 5–44 leftover ops per run.
- **Effect:** not a data risk, but load time and B11 upload batching stay on the slow path.
- **Fix:** on `open()` with 1–49 ops, call `scheduleCompactionCheck(id, 0)`, so the idle timer starts. Optionally run a background sweep at boot over docs that have ops older than 10 s.

### 6. [minor] Purge and recovery can delete strokes another tab writes between copy and purge
- **Where:** [purge.ts:190-220](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/purge.ts#L190-L220) and [:640-666](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/purge.ts#L640-L666).
- **What is wrong:** `docStore.isOpen()` is per tab, and it is checked before the async transaction. When tab B has the notebook open and keeps writing:
  - Tab A's sweep copies the content (`recoveredFrom`), flushes, then `purgeLocal` deletes **all** ops of those docs, including tab B's strokes written after the copy.
  - Tab B keeps writing orphan ops, so after a reload the page holds only a fragment.
- **How likely:** rare on an iPad PWA (one window), but Safari tabs make it possible.
- **Fix:** inside the purge transaction, compare each doc's newest op key with the one recorded when the copy was taken. If it grew, skip the purge and retry on the next sweep. Optionally coordinate with a BroadcastChannel "isOpen anywhere" query or Web Locks.

### 7. [minor] [API] `destroy()` drops unsaved ops and text buffers and still resolves pending `flush()` waiters
- **Where:** [docStore.ts:1506-1553](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L1506-L1553).
- **What is wrong:** the batch frame is cancelled and `textBuffers` is cleared without draining it (up to 250 ms of typing). `settleFlushWaiters()` then *resolves* any caller already awaiting `flush()`, so that caller believes the data is saved.
- **Fix:** either drain text buffers and run one last commit before tearing down, or document "callers must `await flush()` before `destroy()`" and make waiters settled by `destroy()` reject with `StoreClosedError`.
- **Why API:** B2w owns teardown, so the contract must be explicit.

### 8. [minor] Test gaps on the riskiest branches
- No test aborts a hung or ops transaction (issue 2).
- No test runs more than one `applyRemote` under a held gate (issue 1).
- No test measures the purge sweep's cost (issue 3).
- No test puts a sibling tab writing during `reconcilePurges` (issue 6).
- The author's `[SYNC-1]` torture property passes while unhandled rejections are possible (P5).
- **Suggestion:** have the test setup fail on `unhandledRejection` in storage tests.

### 9. [nit] `discardTop` truncates `UndoManager.redoStack` directly
[history.ts:597-604](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/history.ts#L597-L604): `manager.redoStack.length = lenBefore` skips Yjs's `clearUndoManagerStackItem`, so the keep flags on the discarded items' deletions stay set. That is a small leak per discard. Use `stack.splice` and clear the keep flags, or accept it and say so in a comment.

### 10. [nit] HLC overflow at `MAX_HLC_MS` breaks monotonicity
[hlc.ts:108-111](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/hlc.ts#L108-L111): at `ms = 2^48 − 1` with `counter = 65535`, the next value is `{MAX, 0}`, which goes backwards. This can only happen in the year 10889, and `observe` rejects values beyond the cap. A comment is enough.

### 11. [nit] `PageEntry.bookmarkLabel` is not capped on read
[notebook.ts:286-290](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/notebook.ts#L286-L290): writes are validated (≤ 120), but a remote or old peer can store a longer label and readers get it unchanged. Truncate to `MAX_BOOKMARK_LABEL_LENGTH` on read, so UI layout can rely on the bound.

### 12. [nit] The note's API table omits `CreateDocStoreOptions.reservedClientIds`
It is exported at [docStore.ts:90](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L90). `onCallbackError` is listed in amendment 7's text but not in the table. Add both.

### 13. [nit] `loadDevice` reads every op to find the newest `at`
[boot.ts:59-70](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/boot.ts#L59-L70). See issue 4: a reverse cursor is enough.

**Counts:** 3 major (one tagged API), 5 minor (one tagged API), 5 nits.

## Coordinator amendments

| # | Amendment | Evidence | Status |
|---|---|---|---|
| 1 | Meta keys `sync.purgeTrashed` and `auth.redirect` | [types.ts:145](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/types.ts#L145), [:153](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/types.ts#L153) (`KnownMetaValueMap`) | Done |
| 2 | `GESTURE_RANGES`, `GESTURE_ACTION_KEYS`, `GestureActionKey` | [prefs.ts:81-97](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/prefs.ts#L81-L97). Readers fall back to the default when a value is out of range ([:136-141](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/prefs.ts#L136-L141)). | Done |
| 3 | `textDefaults` | `PREFS_KEYS` [prefs.ts:27](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/prefs.ts#L27), read and write at `:219-246`, `:384`, `:407` | Done |
| 4 | `CreateTextItemInput.content` and `IntegratedFragmentError` | [page.ts:109-128](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/page.ts#L109-L128), [:636-645](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/page.ts#L636-L645); probe P12 | Done |
| 5 | `NotebookHistory.top` and `discardTop()` | [history.ts:560-621](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/history.ts#L560-L621); probe P11 (nit 9) | Done |
| 6 | `runBlobGc` template refs and `pinned`; `bookmarkLabel` with `MAX_BOOKMARK_LABEL_LENGTH = 120` | CI tests "keeps 64-hex custom template blobs on live and trashed pages…" and "respects RunBlobGcOptions.pinned … blocks deletion when pinned() throws or rejects" pass. [notebook.ts:41](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/notebook.ts#L41), `:230-235`; probe P12 (nit 11) | Done |
| 7 | `DocStore.onBeforeFlush` | [docStore.ts:1253-1312](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L1253-L1312). Callbacks run only from public `flush()`. Versionchange uses `flushInternal`. `destroy()` clears them (`:1551`). Probe P6. | Done, matches every clause |

## Author's additions

- **BASE62 hardening ([order.ts](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/order.ts)):** good.
  - `isValidOrderKey` adds a `^[0-9A-Za-z]+$` pre-check and then lets `fractional-indexing` validate both bounds. Equal bounds use `${a}1`, which is always a valid key above `a`. Inverted bounds are swapped.
  - P8 (3,000 fast-check runs, including garbage strings) found no throw and no ordering violation.
  - One caveat: the last-resort fallback `generateKeyBetween(null, null)` (head overflow) may land outside `(lo, hi)`. It cannot throw, and it is unreachable with sane keys. I accept it.
- **`Uint8Array` `BlobRecord` fallback ([blobStore.ts:68-83](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/blobStore.ts#L68-L83), [localStore.ts:82-98](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/localStore.ts#L82-L98)):** safe on real Safari.
  - The default path stores native `Blob`s. The fallback triggers only on `UnknownError` whose message matches WebKit's "Error preparing Blob/File data…". That error is excluded from the transient retry, so it cannot loop.
  - Where Blobs in IndexedDB work (current iPadOS Safari), it never triggers. Where real WebKit does throw that message (reported in private or broken-storage states; unverified on current iPadOS), storing bytes is the better outcome.
  - `get()` returns a `Blob` for both record shapes, so `BlobStore` consumers are unaffected. Only raw `LocalStore` readers of `blobs` (B11's `blobSync`, GC) see the widened `Blob | Uint8Array` type, and the note lists it.
  - Costs: `arrayBuffer()` holds the whole blob in memory once per put, and GC's `blobs.getAll()` then materialises every byte (issue 4). The sticky `preferBytesFallback` flag is per session, which is fine.
  - Verdict: keep it, and fix issue 4.

## Deliverables (B2 §1–§8, tests, acceptance)

- **§1 lib (ids, sha256, clock, emitter, scheduler):** present. CI tests pass (E4 is in `scheduler.test.ts:187`). No DOM globals in `ids`/`sha256`/`clock` (P13). Done.
- **§2 model:**
  - HLC (P7), origins, hardened order (P8), trash predicates, `ModelContext`, migrations, seed and accessors are present.
  - Causal item tombstones: `isItemCausallyDeleted` [page.ts:275-289](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/page.ts#L275-L289). Edit stamps go in a separate `system` transaction ([page.ts:413-423](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/page.ts#L413-L423)), so undo never lowers `edits`.
  - Done.
- **§3 history:**
  - ≥ 500 entries: `history.test.ts:192`.
  - Remote and tab changes are not reverted (P9, P10). `top`/`discardTop` (P11).
  - Done.
- **§4 LocalStore:** 11 stores plus `byDoc`, with a strict-durability spy (`localStore.test.ts:98-166`). Retry and quota behaviour as specified, except that `AbortError` is not handled (issue 2). **Partly done.**
- **§5 DocStore:**
  - D1–D10 suites present (`docStore.test.ts`; D3/D9 also in model tests; D5/D8 in `gcPurgeAndTorture.test.ts`).
  - Compaction step 3 guard and monotonic `sync` fields: checked by reading.
  - Two gaps: the text-guard contract (issue 1) and flush or recovery after non-transient errors (issue 2).
  - **Partly done.**
- **§6 boot, persistence, blobs, GC:** present. `loadDevice` and `applySeed` run in one strict transaction and are idempotent. GC template and pinned behaviour pass in CI. **Done**, with performance notes (issues 4 and 13).
- **§7 purge, sweep, copy:**
  - Present. The copy writes page docs first, then the notebook, then flushes, then writes the library entry last. `findRecoveredFrom` dedupes.
  - Gaps: cost (issue 3) and cross-tab race (issue 6).
  - **Done**, with defects.
- **§8 harness and E2E:** `src/harness/storage.ts` and `e2e/storage.spec.ts`, with reasoned WebKit skips. Done.
- **Tests:** the listed property and crash-point tests exist and pass. Gaps are in issue 8.
- **Acceptance:**
  - 1 green: done.
  - 2 stores: done.
  - 3 API table: done, minus nit 12.
  - 4 suites: done.
  - 5 HIST-1: done.
  - 6 boundaries: done.
  - 7 E2E: done.
  - 8 no new dependencies, `check:dist` clean: done.
- **Allowed paths:** the diff touches only `src/lib`, `src/model`, `src/storage`, `src/test/data`, `src/harness/{storage.ts,main.tsx}` (+2 lines in `main.tsx`), `e2e/storage.spec.ts` and `docs/notes/B2.md`. All are allowed.

## Proposals and deviations in the author's note

- **`Clock.monotonic?()` and `setTimer?()` widening:** agree. It lets every timer run deterministically without global fake timers.
- **`undo()`/`redo()` return `HistoryEntry | null`:** agree (a B2 ruling).
- **`exportState`, `gateRemoteApply`, `isOpen`, `compactNow`, `destroy` on `DocStore`; `onCallbackError`:**
  - Agree.
  - `gateRemoteApply` needs the issue 1 fix before B5 relies on it.
  - `destroy` needs its contract stated (issue 7).
- **`BlobRecord.data: Blob | Uint8Array`:** agree (see above).
- **`OpenLocalStoreOptions` injection points (`indexedDB`, `clock`, `random`, `onBlocked`, `onProblem`):** agree.
- **`encodeIdBytes` and `RandomSource`, exported scheduler constants, `originPolicy`, `compareOrderAndId`, `isTrashExpired`:** agree. They are small and pure.

## Checked and fine

- **Compaction (D10):**
  - Step 3 checks `throughOpId` and that the minimum op key still exists.
  - The delete range is bounded by `maxOpId`, so ops appended during step 2 survive (also seen in P5).
  - `compactedLocalThrough` and `lastLocalAt` are only raised (`Math.max`/`maxHlc`), and `applyRemote` clamps the output of `mutate` the same way ([docStore.ts:1366-1374](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/storage/docStore.ts#L1366-L1374)).
  - `meta.hlc` is raised in a strict transaction before step 3.
  - Read-only, corrupt and unknown-kind docs are skipped.
- **Error recovery:** `LocalStore` retry backoff is 100 ms doubling to 5 s with ±25 % jitter. Quota handling clears `derived`/`search` once, then reports `storage.full` and keeps retrying. Versionchange flushes within 1 s, then closes.
- **Two DocStores on one database:** compaction interleaved with reloads and transient faults loses nothing (P5).
- **Escalation and callbacks:** `status()` escalates to `error` at 2 s (P4, first half). `onBeforeFlush` semantics hold (P6).
- **Undo:** keeps remote/tab changes and remote overwrites (P9, P10). Groups, busy state and the 24-pinned-doc limit are covered by the author's tests.
- **Ids and blobs:** `deepCloneYValue` copies `Uint8Array` ([yHelpers.ts:186-187](file:///C:/Users/kav1n/orca/workspaces/NotEnoughNotes/b2-model-storage/src/model/yHelpers.ts#L186-L187)), so copies do not alias stroke bytes. The copy keeps `recordingId`s and clears `unrefAt` on copied assets.
- **Hygiene:** import boundaries clean, no module-level mutable state beyond a `WeakMap` keyed by doc (`page.ts:337`), no new dependencies.

## Unverified

- **WebKit `strict` durability** and real-iPad storage eviction or `persist()` behaviour: no Mac or iPad; fake-indexeddb and WinCairo WebKit only.
- **When real iPadOS Safari raises a plain `AbortError` on IDB transactions** (backgrounding, memory pressure): this bears on how often issue 2 triggers.
- **Whether real iPadOS Safari still throws "Error preparing Blob/File data"** in any state.
- **The actual main-thread cost of issue 3 on an iPad:** estimated from code, not measured.
- **Fake-indexeddb Blob round-trip** in Node: CI E2E covers blob bytes in Chromium and WebKit.

## Re-check (2026-12-07)

RE-CHECK: FIX NEEDED

Reviewer of the re-check: claude-sonnet-5-5. Code under check: `b52c695` (head `ce32159`), base `e6db58b`. Every ruling is implemented, and each of the three majors has a test that fails on the pre-fix source. One problem blocks a PASS: the Ruling 2 test is **flaky**. It failed in 3 of 4 full runs of the focused suite and in 5 of 12 isolated runs on this machine (8 cores), each time as a 20 s timeout. The coordinator's `npm run ci` would be at risk. The author's CI run was green, so the test passes only part of the time.

### Ruling table

Mutation = restore the `e6db58b` file byte-exact, run only the named test, then `git restore`.

| Ruling | Evidence (code) | Test | Mutation result | Verdict |
|---|---|---|---|---|
| 1 `applyRemote` resolves after commit and posts; apply queued FIFO behind the gate, forced at 2 s; throwing apply caught | `docStore.ts:392-440` (drain), `:455-500` (`enqueueOrApplyInMemory`: FIFO, forced timer at `TEXT_GUARD_MAX_WAIT_MS`), `:1567-1598` (commit, then queue, never awaited), corrupt report `:605-640` | `docStore.test.ts` "commits 3 concurrent applyRemote calls while gate holds…" | `docStore.ts` pre-fix: **fails** (timeout) | OK |
| 2 `AbortError` transient; commit loop never rethrows; `storage.writeFailed` once per streak; flush stays pending; retry at once on flush | `localStore.ts:301,411-432` (plain `AbortError` retried), TSDoc `:23-25`; `docStore.ts:884-1033` (batch back at front, backoff, one report `:954-960`), `types.ts` (`storage.writeFailed`); flush cancels wait `docStore.ts:1265-1270` | "recovers from P2…P4…persistent failure streaks (Ruling 2)" | `docStore.ts` pre-fix: **fails** (timeout + unhandled `ConstraintError`). `localStore.ts` pre-fix alone: **fails** (`storage.writeFailed` count differs, because plain `AbortError` is no longer retried inside the store) | **Mostly met. Test is flaky** (see issue R1). One clause is not met when an attempt is in flight (R2) |
| 3 purge sweep skips gone tombstones, builds the orphan index once, `compaction` lane | `purge.ts:97-104` (yield in `compaction`), `:295-360` (key cursors only), `:385-401`, `:985-1000` (`docHasStoredData` first, one `sweepIndex`) | "skips 30 gone tombstones with 0 decodes and 0 ops.getAll…" | `purge.ts` pre-fix: **fails** (`expected 30 to be 0`) | OK |
| 4 GC and `loadDevice` with cursors, no whole-store `getAll` | `blobGc.ts:184-203,564,646-689` (cursors, `byTouchedAt` key cursor); `boot.ts:63` (`openCursor` over `ops`); new v1 index `byTouchedAt` `localStore.ts` (schema, `DB_VERSION` unchanged) | "never calls getAll() on docs/ops/blobs … during runBlobGc and loadDevice" | not mutated (minor) | OK |
| 5 leftover ops compacted after reload | `docStore.ts:1244` (`scheduleCompactionCheck(id, 0)` on session scan using a `nextunique` key cursor `:1201`), `:1409` (on `open()`) | "compacts 1..49 leftover ops after reload for both opened and unloaded docs" | not mutated (minor) | OK |
| 6 purge vs sibling tab, newest-op-key watermark, second copy | `purge.ts:459-476,527-548` (`DocInUseError` thrown from `fn`), `:644-686,855-871` (snapshot, persisted entry `purge.recoveries` in device meta, `types.ts`), `:1020-1060` (`hasNewerOpsThanRecovery` forces a new copy) | "aborts purge when a sibling tab writes between recovery copy and purge, then makes a second copy…" | not mutated (minor) | OK |
| 7 `destroy()` commits queued changes | `docStore.ts:1808` (drain, then commit loop at once), TSDoc `:82-85` | "drains text buffers and commits queued changes on destroy() without flush()…" | not mutated (minor) | OK |
| 8 test gaps; unhandled-rejection guard; SYNC-1 re-run | `src/test/data/unhandledRejection.ts` (guard installed in every `src/storage` and `src/model` test file: `grep -L` finds none without it); P5 suite | "[SYNC-1] Probe P5…" | n/a | OK |
| 9 nits 9-13 | `history.ts:118-129` (`clear(false, true)` on the dropped items, then restore kept ones), `hlc.ts:109-110` comment, `notebook.ts:289` slice | `history.test.ts` Nit 9, `accessors.test.ts` Nit 11 | not mutated | OK (nit 12 is in `docs/notes/B2.md`; I did not re-read the API table) |

### Probes P1-P5 (my own re-run, temporary file deleted)

| Probe | Result |
|---|---|
| P1 gate held, 3 concurrent `applyRemote` | All 3 resolve with the clock not advanced; all 3 ops are stored; the 3rd stroke is in the doc after +2.1 s. **Pass** |
| P2 `ConstraintError` | 6 of 6 saved, `flush()` resolved, status `saved`, no unhandled rejection (my driver advances 500 ms per round up to 400 rounds). **Pass** |
| P3 plain `AbortError` | 6 of 6, same. **Pass** |
| P4 hang, `error` at 2.1 s, release with abort | 6 of 6 recover to `saved`. **Pass** |
| P5 two tabs, 3 seeds × 260 strokes, faults and reloads | Author's test, 5 runs of 5 pass (0 lost, 0 extra, 0 unhandled rejections). **Pass** |

### Regression run

`npx vitest run --project node --project jsdom src/model src/storage src/lib`: 96 tests. Run 1: **1 failed**, 95 passed. Run 2: 96 passed. Runs 3 and 4: **1 failed each**. The failing test every time is "recovers from P2 …" (Ruling 2). Every other test is stable. I did not run `npm run ci`, as instructed.

### New issues

**R1. [minor, test] The Ruling 2 test is flaky (fails about 40-70 % of runs here).**
- The test hangs at its last step, `await Promise.all([persistFlush, retryFlush])` (the temporary stage markers showed the run always reached the "Clear fault" stage and never left it). Between the stages the hung state depends on `computeRetryBackoffMs(commitFailureAttempt++, Math.random())` at `docStore.ts:962`: the jitter is not injectable, while `openLocalStore` in the same test gets `random: () => 0.5`. The failing step does not advance the fake clock, so a retry that the state machine schedules behind a backoff timer never fires.
- Fix: add `random` to `CreateDocStoreOptions` (same type as `LocalStore`'s) and pass it in the test env, and make the final step drive the clock (as `driveFlush` already does) or assert R2.
- The test is also slow when it hangs (20 s per failure).

**R2. [minor] "A public `flush()` during a backoff wait cancels the wait and retries at once" holds only while no attempt is in flight (`docStore.ts:1265-1270` vs `:960-966`).** If `flush()` is called while a failing attempt is still in progress, the cancel finds no timer, the attempt then fails and schedules a fresh backoff (up to 5 s). Data is never lost, and a real timer fires. B2w's Retry button may therefore wait a few seconds after one click. My reading of the code is that this race is the likely cause of R1, but I did not prove it with a deterministic reproduction. Suggested fix: on failure, if a `flush()` request arrived during the attempt, retry at once with attempt count 0, or skip one backoff.

**R3. [nit] Fixed `Math.random()` in `docStore.ts:962` makes the retry delays untestable and is the only unseeded randomness in the storage layer (see R1).**

No other regressions or data-loss paths found in the fixes. Ruling 6's retry works for a first copy only when device meta has an entry; a copy taken before this fix (no entry) is never refreshed, which is fine because nothing has shipped.

### Unverified

- I did not mutate-test Rulings 4-7 and 9; I read their code and ran their tests green.
- I did not read the `## Review fixes` section of `docs/notes/B2.md` line by line, nor re-check the API table or the CI tail it quotes.
- Cause of R1 is inferred from the stage markers and code, not from a deterministic reproduction.
- WebKit and real-iPad behaviour: same limits as in the first review.
