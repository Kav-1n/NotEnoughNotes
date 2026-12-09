VERDICT: PASS (sync-train E4 review)

## Summary & Severity Counts

Reviewed `git diff f499b87 1088b34 -- src` on `Kav1n/synctrain-review` (the E4 contact/pending-count fix in `6140d6f` / `d5dfd29`, plus the round-2 Library cover lazy-chunk fix in `48de910` / `1088b34` merged from `1088b34`) against B11-fix rulings 9 and 17 (`docs/task-specs/reviews/B11-fix.md`), ADR-0004 §6.1 / §10 / §13.1, and the E4 contract.

| Severity | Count | Summary |
| --- | ---: | --- |
| Blocker | 0 | — |
| Major | 0 | — |
| Minor | 3 | Missing `seenUpTo` race test (Mutation b); missing subscriber/broadcast contact test (Mutation c); editor chunk pulls `_sync` + `_purge` + `_blobGc` (+39.1 KB gz) via `@/sync` barrel import in `lateRequestBlob.ts` |
| Nit | 2 | Follower fresh-message window & post-`dispose()` `uncounted` cleanup; `coverThumbnail.tsx` keeps no-op `online` listener attached after chunk loads |

Both production fixes (`6140d6f` and `48de910`) are sound, adhere strictly to Rulings 9 and 17, weaken no test assertions, and introduce no data-loss risks.

---

## Findings

### Minors

1. **`src/sync/engine/factory.ts:649-656` (`loadCounts`) — `seenUpTo` sequence guard has no regression test (Mutation b survived).**
   - The production logic is right: `seenUpTo = commitSeq` is captured before `await readLocalCounts(ctx)`, so a commit arriving while `readLocalCounts` is suspended (either waiting on its IndexedDB `readonly` transaction at `src/sync/engine/status.ts:325` or resolving `notebookOf` for problem badges after that transaction closes at `src/sync/engine/status.ts:369`) gets `seq > seenUpTo` and stays in `uncounted`.
   - However, replacing the `if (seq <= seenUpTo)` loop with unconditional `uncounted.clear()` passed all 55 test files (696 tests) in `src/sync` and `src/app/sync`, because no test triggers `onCommitted` while `readLocalCounts` is mid-await.

2. **`src/sync/engine/factory.ts:1360` (`onCommitted`) & `src/app/sync/integration.test.ts:201,935,1035` — `publish(false)` during contact has no subscriber-driven regression test (Mutation c survived).**
   - Dropping `publish(false)` in `onCommitted` passed all 55 test files (696 tests) in `src/sync` and `src/app/sync`.
   - Every E4/contact assertion (`integration.test.ts:935,1035`, `contact.test.ts:157,165`, `marks.test.ts:319`) calls `engine.status()` directly, which recomputes `pendingChangeCount()` synchronously even if `publish(false)` never ran, and `integration.test.ts:201` composes with `installUi: false`. In production, `bindSyncView` (`src/app/sync/store.ts:183`), `RenewalScheduler` (`src/app/sync/compose.ts:238`), and follower tabs (`statusChannel.postMessage`) depend on `publish(false)` to update `syncViewStore` (`chipPendingCount` and `state`) during Pencil contact.

3. **`src/app/sync/lateRequestBlob.ts:1` & `src/app/editor/installs.ts:4` — `@/sync` barrel import pulls sync core, `purge`, and `blobGc` (+39.1 KB gz) into the editor route's static closure.**
   - `src/app/editor/installs.ts:4` statically imports `createLateRequestBlob`, and `src/app/sync/lateRequestBlob.ts:1` imports the runtime class `BlobUnavailableError` from `@/sync` (`src/sync/index.ts`) rather than `@/sync/engine/types`. Because both dynamic entries (`src/app/sync/compose.ts` and `src/app/editor/index.tsx`) statically import `src/sync/index.ts`, Rolldown places the entire sync core into a shared chunk (`assets/sync-*.js`, 31.3 KB gz) plus `assets/purge-*.js` (4.7 KB gz) and `assets/blobGc-*.js` (3.1 KB gz) inside the editor route's static `imports` list (`160.6 KB -> 199.7 KB` gz, still under the 250 KB budget). Importing `BlobUnavailableError` directly from `@/sync/engine/types` breaks that static barrel edge (details in Check 5 below).

### Nits

1. **`src/sync/engine/factory.ts:530-557` & `:1955-1980` — Follower fresh-message window and `dispose()` cleanup for `uncounted`.**
   - In a follower tab while `freshLeaderMessage()` is non-null (`:530-557`), `computeStatus()` returns `fresh.pendingChanges` directly instead of unioning local `uncounted` keys during the few-millisecond BroadcastChannel round-trip (`nen-docs` -> leader `onCommitted` -> `nen-sync-status`).
   - `dispose()` (`:1955-1980`) cancels `countsTimer` (`:1971`) without calling `uncounted.clear()`, so a post-dispose `engine.status()` call would retain uncounted keys; user-facing UI is unaffected because `bindSyncView`'s unbind resets `syncViewStore` to `INITIAL_SYNC_VIEW` (`src/app/sync/store.ts:195`).

2. **`src/app/library/coverThumbnail.tsx:44,50-56` — `online` listener stays attached while cards are mounted even after `thumbnail` has loaded.**
   - Once `thumbnail` is populated, `load()` is a fast no-op (`if (thumbnail !== undefined || loading) return;`), so functionality is unaffected, but skipping `window.addEventListener('online', load)` when `thumbnail !== undefined` and removing the listener once `thumbnail` resolves would avoid keeping a no-op window listener for the rest of the session.

---

## Detailed Checks (1–6 & Cover Fix)

### Check 1: Correctness & Lifecycle (`src/sync/engine/factory.ts`, `src/sync/engine/status.ts`)

- **Clears only through a counts read started after commit; failed read keeps it:**
  - `DocStore` emits `committed` only after its IndexedDB write transaction commits to `ops`.
  - `loadCounts()` (`src/sync/engine/factory.ts:647-660`) snapshots `const seenUpTo = commitSeq;` *before* `await readLocalCounts(ctx)` opens its `readonly` transaction (`src/sync/engine/status.ts:325`). Only entries with `seq <= seenUpTo` are deleted (`:652-656`); commits occurring while `readLocalCounts` is in flight get `seq > seenUpTo` and survive. If `readLocalCounts` throws, execution jumps to `catch` (`:657-659`) and `uncounted` is untouched.
- **Non-local commits unaffected:**
  - `onCommitted` (`src/sync/engine/factory.ts:1352-1355`) guards `if (disposed || !event.local) return;`, so `SEED_ORIGIN` and `applyRemote` commits never touch `uncounted` or `commitSeq`.
- **Deduplication across `counts.pendingDocs` and `uncounted`:**
  - `readLocalCounts` exposes `pendingDocs: pending` (`src/sync/engine/status.ts:292,386`, `EMPTY_COUNTS.pendingDocs` at `:301`).
  - `pendingChangeCount()` (`src/sync/engine/factory.ts:587-596`) returns `counts.pendingChanges` on the fast path (`uncounted.size === 0`) and `new Set([...counts.pendingDocs, ...uncounted.keys()]).size` otherwise, feeding both `computeState(...)` (`:559,567`) and `SyncStatus.pendingChanges` (`:578`). A doc present in both sets is counted once; never `0` or `'synced'` while `uncounted.size > 0`.
- **Lifecycle (`signOut`, `adoptAccount`, `dispose`):**
  - **`signOut` (`factory.ts:1945-1952`) — should NOT clear `uncounted`:** Under ADR-0004 §10, signing out keeps local notebooks, `ops`, and `sync` marks so signing back in to the same account still uploads local edits. While signed out (`state === 'off'`), every sync UI surface hides pending counts (`SyncChipFill.tsx:21` and `SyncStatusRowFill.tsx:17` render `null`; `LibrarySyncFill.tsx:48` renders only `"Turn on sync"` in the sidebar; `SyncSettingsSection.tsx:52` renders only the `"Sync is off"` card). Meanwhile `subscribeCommitted` and `scheduleCountsRefresh` stay live until `dispose()`, folding `uncounted` into `counts.pendingDocs` within 1 s once out of contact; keeping `uncounted` avoids a transient `0 pending` gap if the user signs back in before that 1 s refresh runs.
  - **`adoptAccount` / account switch (`factory.ts:1544-1579`, `src/app/sync/ui/controls.ts:78-93`) — should NOT clear `uncounted` eagerly:** S7 Merge keeps all local data and resets `sync` (`uploadedOpId = 0`, `folders.reseed`) so every local doc uploads to the adopted Drive account. Keeping `uncounted` preserves accurate `chipPendingCount` during the switch, and both `waitCycle()`'s `finally { await loadCounts(); }` (`factory.ts:992`) and `engine.start()`'s `refreshWhenQuiet()` (`factory.ts:1925`) reconcile `counts.pendingDocs` and clear `uncounted` entries up to `seenUpTo`.
  - **`dispose` (`factory.ts:1955-1980`) — clearing is optional hygiene (Nit 1):** `dispose()` cancels `countsTimer` (`:1971`) and unsubscribes `onCommitted` (`:1961`). In the app, `compose.ts:278` unbinds `syncViewStore` back to `INITIAL_SYNC_VIEW` (`chipPendingCount: 0`, `state: 'off'`) and drops the engine, so the user sees nothing; adding `uncounted.clear()` in `dispose()` is a minor cleanliness nit for post-dispose `engine.status()` callers.

### Check 2: Ruling 17 Compliance (`src/sync/engine/factory.ts:1352-1379`)

During an active Pencil contact (`deps.scheduler.inContact === true`), `onCommitted` executes only:
1. `uncounted.set(docId, ++commitSeq)` — in-memory `Map` update.
2. `publish(false)` — synchronous in-memory `computeStatus()`, `queueMicrotask` listener notification, and (on leader) `statusChannel.postMessage` (in-memory IPC).
3. `scheduleCountsRefresh()` — arms a 1 s timer; when it fires during contact, `refreshWhenQuiet()` (`:667-673`) sees `deps.scheduler.inContact`, reschedules the timer, and returns before touching IndexedDB.
4. `pushTimers` (leader only) — arms the 4 s push debounce; when it fires during contact, `trigger()` (`:1335-1340`) sees `deps.scheduler.inContact`, defers to `scheduler.quiet()`, and starts no cycle.

Zero cycles, pushes, polls, IndexedDB reads/writes, Drive network calls, or device-file writes occur during contact.

### Check 3: Test Assertions Audit

Every changed test assertion is **stricter** (or unchanged at `:981`) and directly justified by Rulings 9 & 17, ADR-0004 §6.1 / §13.1, and E4:

- **`src/app/sync/integration.test.ts:931-965` (E4 test 1, silent renewal during contact):**
  - Removed `expect(c.auth.state().status).not.toBe('verified')` inside the contact block, which previously passed only because an illegal push cycle ran during contact and hit the expired token (forbidden by Ruling 17).
  - Replaced it with **four stricter assertions**: `expect(d.platform.requested.slice(requestsAtContact)).toEqual([])` (`:934`, zero network requests of any kind during contact), `expect(pending(c.engine)).toBeGreaterThan(0)` (`:935`, ink counted immediately during contact), `expect(required(reconnectTimes[0], 'reconnect time')).toBeLessThan(assignAt)` (`:963`, expiry is noticed on the first post-contact cycle and surfaces `reconnect` without navigating until 60 s idle), and `expect(minPending).toBeGreaterThan(0)` (`:964`, pending never drops to 0 before renewal). **Stricter; justified by Ruling 17 + ADR-0004 §13.1 + E4.**
- **`src/app/sync/integration.test.ts:981` (E4 test 2, no Drive write while contact held):**
  - Unchanged between `f499b87` and `1088b34` (**equal**).
- **`src/app/sync/integration.test.ts:1034-1048` (E4 test 3, pushes ink after contact ends):**
  - Kept all existing assertions and **added five stricter assertions**: `pending(ca.engine) > 0` right after the stroke (`:1035`), `pending > 0`, `state !== 'synced'`, and `pageLogs() === logsBefore` after 2 min of contact (`:1037-1039`), and `pageLogs() > logsBefore` once `pending === 0` after contact (`:1047`). **Strictly stronger; justified by E4.**
- **`src/sync/engine/contact.test.ts:156-176`:**
  - Kept every existing Drive-request and convergence assertion and **added four stricter assertions**: `pendingChanges > 0` right after `addStroke` (`:157`), `pendingChanges > 0` and `state === 'syncing'` after `PAST_EVERY_INTERVAL_MS` of contact (`:165-166`), and `pendingChanges > 0` during the post-contact cooldown (`:175`). **Strictly stronger; justified by Ruling 17 + E4.**
- **`src/sync/engine/marks.test.ts:309-325` & `src/test/sync/opsReads.ts:41-59`:**
  - Previously asserted `expect(a.status().pendingChanges).toBe(1)` (`:317` before) — using a *stale, undercounted* pending count as indirect proof that `readLocalCounts` had not run during contact, which contradicted E4.
  - Added `spyOnCountsReads` (`src/test/sync/opsReads.ts:41-59`, counting `readonly` transactions opening `['ops', 'sync', 'blobSync', 'meta']`) to prove directly that `countsReads.count() === 0` during 2 s of contact (`marks.test.ts:318`) and `> 0` after contact ends (`:324`), while asserting the accurate E4 count `expect(a.status().pendingChanges).toBe(2)` both during (`:319`) and after (`:325`) contact, and still asserting `expect(reads()).toEqual([])` (`:322`, zero op payload reads). **Strictly stronger; justified by Ruling 9 + E4.**

### Check 4: Mutation Results (in `synctrain-review`, each reverted)

| Mutation | Change in `src/sync/engine/factory.ts` | Suite Run | Result |
| --- | --- | --- | --- |
| **(a)** Drop `uncounted.set` | Removed `uncounted.set(docId, ++commitSeq)` loop in `onCommitted` (`:1357-1359`) | `integration.test.ts`, `contact.test.ts`, `marks.test.ts` | **KILLED (4 failures across all 3 files):** `integration.test.ts:935`, `integration.test.ts:1035`, `contact.test.ts:157`, `marks.test.ts:319` |
| **(b)** Unconditional clear | Replaced `if (seq <= seenUpTo)` loop with `uncounted.clear()` in `loadCounts` (`:652-656`) | All 55 files in `src/sync` & `src/app/sync` (696 tests) | **SURVIVED (0 failures)** — logged as **Minor 1** |
| **(c)** Drop `publish(false)` | Removed `publish(false)` in `onCommitted` (`:1360`) | All 55 files in `src/sync` & `src/app/sync` (696 tests) | **SURVIVED (0 failures)** — logged as **Minor 2** |

### Check 5: Bundle Report (`node scripts/bundle-report.ts --base 47f36c1`)

- **Top-line budgets (`npm run check:bundle`):**
  - Initial JS (library entry, gzip): `184.5 KB -> 185.3 KB` (`+0.78 KB` real gzip: `bootRedirect.ts` `+0.30 KB`, `lazy.ts` `+0.27 KB`, bundler glue `+0.15 KB`; limit `<= 200.0 KB`, **PASS**).
  - Editor route static closure (gzip): `160.6 KB -> 199.7 KB` (`+39.1 KB` real gzip; limit `<= 250.0 KB`, **PASS**).
  - Precache raw total: `5.70 MB` across 255 files (limit `<= 12.00 MB`, **PASS**).

- **Where the +39.1 KB gz in the editor route closure comes from:**

| Editor Closure Chunk (`head`) | `47f36c1` gz | `head` gz | Delta gz | Contents |
| --- | ---: | ---: | ---: | --- |
| `assets/sync-BUslcw8r.js` | 0.0 KB | 31.3 KB | **+31.3 KB** | 30 sync-core modules (`src/sync/engine/*` 23.06 KB, `src/sync/drive/*` 3.89 KB, `src/sync/format/*` 2.83 KB, `src/sync/index.ts` 0.17 KB, `src/ui/status/*` 0.93 KB, glue) |
| `assets/purge-CySmkjYs.js` | 0.0 KB | 4.7 KB | **+4.7 KB** | `src/storage/purge.ts` (4.42 KB) + glue, statically imported by `src/sync/engine/purge.ts` |
| `assets/blobGc-Dzy3iSlT.js` | 0.0 KB | 3.1 KB | **+3.1 KB** | `src/storage/blobGc.ts` (2.90 KB) + glue, statically imported by `purge` / `src/sync/engine/blobs.ts` |
| `assets/editor-CYXRwTsB.js` | 106.8 KB | 106.9 KB | **+0.1 KB** | `src/app/sync/lateRequestBlob.ts` (+0.08 KB) |
| Other 6 editor chunks (`ink`, `registerEditor`, `extension`, `thumbnails`, `procedural`, `useLiveSettings`) | 53.7 KB | 53.7 KB | **0.0 KB** | Unchanged |
| **Total editor static closure** | **160.6 KB** | **199.7 KB** | **+39.1 KB** | |

- **Does the sync core sit in the editor chunk, and could it load lazily?**
  - **Yes, it sits in the editor route's static chunk closure** (`_sync-BUslcw8r.js` + `_purge-CySmkjYs.js` + `_blobGc-Dzy3iSlT.js` in `.vite/manifest.json` `imports` of `src/app/editor/index.tsx`), pulled in through one static chain:
    `src/app/editor/index.tsx -> EditorScreen.tsx -> mountEngine.ts -> installs.ts -> src/app/sync/lateRequestBlob.ts -> src/sync/index.ts -> src/sync/engine/factory.ts -> src/sync/engine/purge.ts -> src/storage/purge.ts`.
  - **Yes, it can stay completely lazy relative to the editor route:** `lateRequestBlob.ts` only needs the 8-line `BlobUnavailableError` class (`src/sync/engine/types.ts:119-128`) and the `SyncHandle` type. Changing `src/app/sync/lateRequestBlob.ts:1` from `import { BlobUnavailableError, type SyncHandle } from '@/sync'` to `import { BlobUnavailableError, type SyncHandle } from '@/sync/engine/types'` severs the editor's static link to the `@/sync` barrel, removing `_sync`, `_purge`, and `_blobGc` (~39.0 KB gz) from the editor route's static closure while `composeSyncLazily` continues loading `src/app/sync/compose.ts` lazily at step 6 (**Minor 3**).

### Cover Fix Review (`48de910` / `1088b34`) & Lazy-Loader Data-Loss Audit

- **`src/app/library/coverThumbnail.tsx:1-61` & `src/app/library/coverThumbnail.test.tsx:1-176`:**
  - Replaces `React.lazy` + `Suspense` (which permanently cached a rejected import or threw an uncaught render `TypeError` when B14's `vite:preloadError` `preventDefault()` caused `loadLibraryCoverThumbnail()` to resolve `undefined`) with a small `useSyncExternalStore` module loader.
  - Handles all three failure modes (`Promise.reject`, resolved `undefined`, or missing `LibraryCoverThumbnail` export) without throwing or logging `console.error`, renders `null` (the plain cover fill), shares a single in-flight `load()` across all mounted cards, retries on remount and on `window` `'online'` events, and detaches `'online'` when the last card unmounts (only **Nit 2** noted). All 5 new unit tests and all 11 `src/app/library` test files (71 tests) pass.
- **Data-loss check on the round-2 lazy-loader list (`docs/notes/sync-train.md`):**
  - Audited every category in the fixer's round-2 list for data-loss risk: **none is a data-loss risk.**
  - Local ink/stroke/model persistence (`DocStore`, `ModelContext`) lives in the initial chunk with zero lazy imports; `composeSyncLazily` (`src/app/sync/lazy.ts:28-38`) catches `TypeError` on an `undefined` module and sets `services.canCollect = () => false` (fail-closed, retaining all blobs); `createAppServices.ts:422-453` catches `TypeError` before `reconcilePurges` / `runBlobGc` run (fail-closed); `completeBootAuthRedirect` (`src/app/sync/bootRedirect.ts:53-58`) falls back to `NOT_HANDLED` with local notebooks untouched; `loadTextEditor` (`src/features/text/controller.ts:234`), `duplicateNotebooks` (`src/app/library/operations.ts:156`), and `sha256Hex` (`src/lib/sha256.ts:33,43`) fail before mutating user documents.
  - Group A (`src/app/router/screenRegistry.tsx:53,70`, especially navigating to `#/notebook/<id>` offline before the service worker caches `@/app/editor`) is an offline navigation/render crash UX bug (no unsaved editor state exists yet) and belongs at the top of the `KNOWN_ISSUES` entry rather than blocking this train on data loss.

---

## Commands & Results

All commands ran in `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/synctrain-review` with `. scripts/env.sh` sourced first.

| Command | Result |
| --- | --- |
| `npx vitest run --maxWorkers=2 src/app/sync/integration.test.ts src/sync/engine/contact.test.ts src/sync/engine/marks.test.ts` (Mutation a: `uncounted.set` dropped, then reverted) | **EXIT 1** — 4 tests failed across all 3 files (`integration.test.ts:935,1035`, `contact.test.ts:157`, `marks.test.ts:319`) |
| `npx vitest run --maxWorkers=2 src/sync src/app/sync` (Mutation b: `uncounted.clear()` in `loadCounts`, then reverted) | **EXIT 0** — 55 files, 696 tests passed (Minor 1) |
| `npx vitest run --maxWorkers=2 src/sync src/app/sync` (Mutation c: `publish(false)` dropped in `onCommitted`, then reverted) | **EXIT 0** — 55 files, 696 tests passed (Minor 2) |
| `npm run build && npm run check:bundle` | **PASS** — Initial JS `185.3 KB <= 200.0 KB`, Editor JS `199.7 KB <= 250.0 KB`, Precache `5.70 MB <= 12.00 MB` |
| `node scripts/bundle-report.ts --base 47f36c1 --json /tmp/oacp-1001/df644005/run-mgNHyo/cwd/bundle-sync-train.json` | **PASS** — Attributed `+39.1 KB` editor delta (`_sync` 31.3 KB + `_purge` 4.7 KB + `_blobGc` 3.1 KB) |
| `npm run typecheck` (at `d5dfd29` and again after merging `1088b34`) | **PASS** — All 4 TypeScript projects passed |
| `npx eslint src/sync/engine/factory.ts src/sync/engine/status.ts src/sync/engine/contact.test.ts src/sync/engine/marks.test.ts src/app/sync/integration.test.ts src/test/sync/opsReads.ts --max-warnings 0` | **PASS** — 0 warnings, 0 errors |
| `npx prettier --check` on the 6 E4 files | **PASS** — All matched files use Prettier code style |
| `npx vitest run --maxWorkers=2 src/sync src/app/sync src/storage` | **PASS** — 62 files, 777 tests passed (73.7 s) |
| `git merge 1088b34` | **PASS** — Fast-forward `d5dfd29..1088b34` (3 files) |
| `npx eslint src/app/library/coverThumbnail.tsx src/app/library/coverThumbnail.test.tsx --max-warnings 0 && npx prettier --check src/app/library/coverThumbnail.tsx src/app/library/coverThumbnail.test.tsx` | **PASS** — 0 warnings/errors, Prettier clean |
| `npx vitest run --maxWorkers=2 src/app/library/coverThumbnail.test.tsx` | **PASS** — 1 file, 5 tests passed |
| `npx vitest run --maxWorkers=2 src/app/library` | **PASS** — 11 files, 71 tests passed |

---

## For KNOWN_ISSUES

1. **Missing `seenUpTo` concurrent-commit unit test (`src/sync/engine/factory.ts:649-656`, Minor 1):** Add a unit test that holds `readLocalCounts` open (e.g., via a deferred IndexedDB transaction or `notebookOf` read), commits a local op on another doc while `loadCounts` is mid-await, and verifies `pendingChanges` retains the mid-flight doc after `loadCounts` resolves.
2. **Missing subscriber/channel assertion for `publish(false)` during Pencil contact (`src/sync/engine/factory.ts:1360`, Minor 2):** Add an assertion in `contact.test.ts` or `integration.test.ts` (with `bindSyncView` or an `engine.subscribe` spy / follower tab) verifying that a local commit during `scheduler.inContact` pushes `chipPendingCount > 0` and non-`'synced'` state to subscribers without waiting for `engine.status()` polling.
3. **Editor static closure includes `_sync`, `_purge`, and `_blobGc` (+39.1 KB gz) via `@/sync` barrel (`src/app/sync/lateRequestBlob.ts:1`, Minor 3):** Import `BlobUnavailableError` (and `type SyncHandle`) from `@/sync/engine/types` instead of `@/sync` in `src/app/sync/lateRequestBlob.ts` so Rolldown does not link the editor route chunk to `_sync-*.js` (31.3 KB gz), `_purge-*.js` (4.7 KB gz), and `_blobGc-*.js` (3.1 KB gz), reclaiming ~39 KB gz of editor budget headroom for B7/B8/B10.
4. **Follower fresh-message pending lag & post-dispose `uncounted` map (`src/sync/engine/factory.ts:530-557`, `:1955-1980`, Nit 1):** A follower tab reading `engine.status()` synchronously before the leader's `statusChannel` reply arrives sees the prior `fresh.pendingChanges` for a few milliseconds; `dispose()` can also call `uncounted.clear()` for post-dispose snapshot cleanliness.
5. **Cover thumbnail `online` listener after load (`src/app/library/coverThumbnail.tsx:44,50-56`, Nit 2):** Skip attaching `window.addEventListener('online', load)` once `thumbnail !== undefined`, and remove the listener as soon as `thumbnail` loads.
6. **Other lazy loaders under prevented `vite:preloadError` (`docs/notes/sync-train.md` round 2):** Track the fixer's Groups A–C (especially Group A `src/app/router/screenRegistry.tsx:53,70`, where opening `#/notebook/<id>` offline before the SW caches `@/app/editor` resolves `undefined` and throws during render without an error boundary, plus B14's `vite:preloadError -> reportOutdated` showing the update banner on offline chunk misses). Verified zero data-loss risk across all listed loaders.
