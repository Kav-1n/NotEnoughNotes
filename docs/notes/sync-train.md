# sync-train: two E4 integration failures (B11 fix round × B11w)

Task `task_fad417cb61f4` (dispatch `ctx_b52bcd99bf1b`), 2026-12-08. Worktree `train3`, branch
`Kav1n/sync-train-stage`, base `f499b87`. E2E port 5931. The fix is commit `6140d6f`; this note is committed
on top of it.

## Outcome

- **Failure 2** ("pushes the ink written during a contact once the contact ends"): **product bug, fixed in
  the engine.** For the whole contact, and for up to 1 s after any local commit, the sync status showed
  0 pending and `synced` while the new stroke was only on the device. The push itself already ran after the
  contact without a manual sync. The test failed because its `pending() === 0` wait passed before the push.
- **Failure 1** ("silent renewal never navigates during contact and waits for 60 s of idle after it"):
  **the assertion is outdated under ruling 17.** It checked a side effect of a cycle that hit the expired
  token during the contact. Ruling 17 forbids that cycle, so nothing needs the token, or notices that it has
  expired, until the contact ends. The assertion is replaced by checks of the real requirement, and new
  checks are added (below).
- **purge.test.ts:652**: passed 3 of 3 solo runs. Recorded as a load flake (seed 4106, below).
- **b11w e2e:** sign-in 4 of 4 passed. Status (9 of 10) and layout (1 of 2) each fail one offline test.
  Both failures come from train 6 × B11w, not from this fix: train 6's lazy Library cover thumbnail chunk is
  first fetched while the test is offline, the import resolves `undefined`, and the Library crashes. The
  status test fails the same way without this fix (I did not re-run the layout test at that baseline). The
  fix belongs in `src/app/library` or `e2e/`, outside my allowed paths, so it is not made (details and
  options below).

## Failure 2: root cause (product)

Line numbers are those at `f499b87`.

- `src/sync/engine/factory.ts:1324-1328` (`onCommitted`): a local commit only called
  `scheduleCountsRefresh()`.
- `src/sync/engine/factory.ts:643-649` (`refreshWhenQuiet`): the counts read is put off by another
  `STATUS_REFRESH_MS` (1 s) for as long as `scheduler.inContact` holds. This follows B11-fix ruling 9: no
  whole-store read during contact.
- `src/sync/engine/factory.ts:516-575` (`computeStatus`): `pendingChanges` (and therefore the `synced`
  state) came only from the last `readLocalCounts` (`src/sync/engine/status.ts:320`).

So a stroke written during a contact was missing from `status().pendingChanges` for the whole contact and
for up to 1 s after it. A debug run of the test showed:

| Moment | What A's status showed |
|---|---|
| After the stroke in the contact | `synced`, 0 pending |
| After 2 min of contact | `synced`, 0 pending |
| Right after release | 0 pending, so `until(pending === 0, 'A pushed after the contact')` passed at once, before A pushed |
| About 1 s later | A's cycle started: `syncing`, 1 pending |
| About 5 s after release | A's upload landed |

B's `syncNow` had already pulled before A's upload. B's next poll (every 15 s when active, 60 s when idle)
came after the test's 60 s `eventually` window ended, which gave "eventually: B has contact-1 did not hold".

Why it appears only now: ruling 9's contact gate on the refresh came with B11's fix round. B11w's tests were
written against B11 before that round, when the 1 s refresh still ran during a contact and the count caught
up within 1 s. That explains why the probe merge of only `a0c4ece` + `8a3dd30` fails too. This is my inference
from the ruling text; I did not bisect it.

## Failure 2: fix

- `src/sync/engine/factory.ts` (+35/−2):
  - New state `uncounted: Map<docId, seq>` and `commitSeq`.
  - `onCommitted` handles every local commit, on the leader and on followers. It records each doc with a new
    sequence number and publishes the status at once. This is in-memory work only: no IndexedDB read and no
    Drive request, so ruling 9 and ruling 17 still hold. On the leader it also posts to the
    `nen-sync-status` BroadcastChannel; the DocStore save status already re-renders during a contact the
    same way.
  - `loadCounts` notes `commitSeq` before `readLocalCounts`. When the read succeeds, it drops the docs whose
    sequence number is at or below that value. A `committed` event fires after its transaction commits
    (`src/storage/docStore.ts:619-620`), so a read that starts after the event sees that commit.
  - `pendingChangeCount()` returns the size of `counts.pendingDocs ∪ uncounted` and feeds both `computeState`
    and the reported `pendingChanges`.
- `src/sync/engine/status.ts` (+4): `LocalCounts.pendingDocs`, which is the set the read already builds.
  `EMPTY_COUNTS.pendingDocs` is an empty set.
- **Never too few:** a doc leaves `uncounted` only when a read that started after its commit succeeds. A
  failed read keeps it.
- **Never counted twice:** the union is by doc id.
- `hiddenPush` reads `counts` right after its own `loadCounts`, so it is unchanged.
- After this fix, failure 2 passes without any test change. The test was still made stricter (below).

## Failure 1: root cause (outdated assertion)

- **The old check** (`src/app/sync/integration.test.ts:931` at `f499b87`): after a 17 min contact, with a
  token that expired at minute 6, `c.auth.state().status` must not be `verified`.
- **No expiry timer:** `webTokenAuth` leaves `verified` only when something asks for a token. The chain is:
  1. `getAccessToken()` returns `null` for an expired token (`src/sync/auth/webTokenAuth.ts:616-640`).
  2. The Drive client throws `AuthError('noToken')` (`src/sync/drive/client.ts:384-386`).
  3. The engine's `handleFailure` calls `renew()` (`factory.ts:1012` at `f499b87`), which calls
     `renewSilently()`.
  4. `runRenew` finds no safe moment (`webTokenAuth.ts:567-577`) and calls `toReconnect()`, so the state
     becomes `reconnect`.
- **Before ruling 17**, a poll cycle ran during the contact and set off that chain. **Under ruling 17**
  (`docs/task-specs/reviews/B11-fix.md:138`), no cycle, poll or Drive request starts during contact, so
  nothing needs the token. The first cycle after the contact (after the 150 ms cooldown) notices the expiry.
- **What a debug run measured:**
  - The device sent no request of any kind during the contact.
  - The auth state stayed `verified` during the contact.
  - The state became `reconnect` 1.5 s after release.
  - The silent renewal (`nav.assign` with `prompt=none`) ran exactly 60 s after release, when the idle gate
    flipped. The rest of the test passed.
- **Why the rulings no longer require the old check:**
  - ADR-0004 §13.1 requires silent renewal only at a safe moment (no contact, at least 60 s idle), and
    Reconnect only "if renewal is not possible". It does not require the expiry to be noticed during a
    contact.
  - §14's `reconnect` means a token is needed and cannot be renewed silently right now. During a contact no
    token is needed.
  - Passing the old check would need a token request during the contact, which ruling 17 forbids.

## Failure 1: test change

Removed: `expect(c.auth.state().status).not.toBe('verified')` during the contact.

Kept or added, all in `src/app/sync/integration.test.ts`:

- **During the contact:**
  - `d.platform.assigned` stays empty (kept).
  - **New:** `d.platform.requested` gains no entry from contact start to contact end. There is no Drive,
    userinfo or revoke request, so nothing can need, notice or renew the token, and nothing can navigate.
  - **New:** `pending(c.engine) > 0`: the new ink counts as waiting. This fails without the failure-2 fix.
- **After the contact:**
  - **New:** the engine state becomes `reconnect` before the silent renewal's `assign`. The expiry is
    noticed by the first cycle after the contact and shown as Reconnect, with no navigation at that point.
  - **New:** `pending()` never reads 0 between release and the renewal.
  - Kept: the wait from the idle flip is at least `IDLE_FOR_MS` and less than `IDLE_FOR_MS + 5 s`.
  - Kept: the URL has `prompt=none` and `login_hint`.
  - Kept: only one silent attempt in the next 2 min.

## Other test changes (all fail without the fix)

- `src/app/sync/integration.test.ts`, "pushes the ink written during a contact once the contact ends":
  - Pending is above 0 right after the stroke and after 2 min of contact.
  - The state is not `synced`.
  - No new page log reaches Drive during the contact.
  - When pending first reads 0 after the contact, with no Sync now on A, a new page log is already on Drive.
  - The rest of the test is unchanged.
- `src/sync/engine/contact.test.ts`, "starts no Drive request while a contact is held, then pushes once when
  it ends": `pendingChanges > 0` right after the stroke, after `PAST_EVERY_INTERVAL_MS` of contact (state
  `syncing`), and inside the cooldown.
- `src/sync/engine/marks.test.ts`, "the 1 s status refresh reads no op payload and never runs during
  contact; …":
  - **What the old line 315 checked:** `expect(a.status().pendingChanges).toBe(1)` during the contact. It
    used the stale count as evidence that the refresh had not run.
  - **Why it changed:** with the fix the status counts the commit at once, so it now shows 2, which is the
    right number.
  - **What replaces it:** a direct check with a new helper, `spyOnCountsReads` in
    `src/test/sync/opsReads.ts`. It counts `blobSync.getAll`, which only `readLocalCounts` calls. The test
    now requires zero counts reads during the contact and at least one within 1 s after it. The status shows
    2 during and after the contact.

## Commands and results

Every shell first ran `. scripts/env.sh`.

| Command | Result |
|---|---|
| `npx vitest run --maxWorkers=2 src/app/sync/integration.test.ts -t "E4"` at `f499b87` | 2 failed (lines 931 and 1020), 1 passed (reproduced) |
| The same, after the engine fix and before any test change | failure 2 passes; failure 1 still fails at line 931 |
| `npx vitest run --maxWorkers=1 src/sync/engine/purge.test.ts`, 3 solo runs under `nice` | 16/16 each time |
| `npx vitest run --maxWorkers=2 src/app/sync/integration.test.ts src/sync/engine/{contact,status,marks,factory}.test.ts` | 95 passed, 1 failed (the old marks line 315, explained above) |
| `npm run typecheck` | all 4 TypeScript projects passed |
| `npx eslint` on the 6 changed files | clean |
| `npx prettier --check` on the 6 changed files | clean, after `--write` on `marks.test.ts` |
| `npx vitest run --maxWorkers=2 src/sync src/app/sync src/storage src/app/status src/features/images scripts/catalogue-guards.test.ts scripts/csp-sync.test.ts` | 75 files, 922 tests, all passed (3 min 54 s) |
| `npm run build` | passed |
| `npm run check:bundle` | PASS (figures below) |
| `npm run build:e2e` | passed |
| `E2E_PORT=5931 npx playwright test e2e/b11w-sync-sign-in.spec.ts --project=chromium-landscape --workers=2` | 4 passed (32.6 s) |
| `E2E_PORT=5931 npx playwright test e2e/b11w-sync-status.spec.ts --project=chromium-landscape --workers=2` | 9 passed, 1 failed (1.2 min): `:171` "offline and back" fails at line 196 with the `LibraryCoverThumbnail` page error (below) |
| `E2E_PORT=5931 npx playwright test e2e/b11w-sync-layout.spec.ts --project=chromium-landscape --workers=2` | 1 passed, 1 failed (2.3 min): `:143` (Library control) times out at line 201, same page error |
| Baseline: `git checkout f499b87 -- src/sync/engine/factory.ts src/sync/engine/status.ts`, `npm run build:e2e`, then `E2E_PORT=5931 npx playwright test e2e/b11w-sync-status.spec.ts:171 --project=chromium-landscape --workers=2 --output=<scratch>` | 1 failed, at line 187, same page error. So the failure is there without this fix |
| Restore: `git checkout HEAD -- src/sync/engine/factory.ts src/sync/engine/status.ts`, `npm run build:e2e` | `git diff HEAD` empty; `dist-e2e` rebuilt from `6140d6f` |

## Bundle (`npm run check:bundle`, with this fix)

| Metric | Measured | Limit |
|---|---|---|
| Initial JS (library entry, gzip) | **185.3 KB** | 200 KB |
| Editor chunk JS (gzip) | **199.7 KB** | 250 KB |
| Precache raw total (255 files) | 5.70 MB | 12 MB |

Expected initial JS: train 6's 184.5 KB, plus about 1.9 KB for B11w, minus about 1 KB for `f499b87`'s two
bundle moves, which is about 185.4 KB. The measured 185.3 KB matches.

## b11w e2e: one offline test each in status and layout fails (train 6 × B11w, not this fix)

- **The failures:** `e2e/b11w-sync-status.spec.ts:171` ("offline and back") and
  `e2e/b11w-sync-layout.spec.ts:143` ([SYNC-3] the Library sync control) each record the page error
  `TypeError: Cannot read properties of undefined (reading 'LibraryCoverThumbnail')`. After it the Library is
  gone, so `button[data-sync-state]` is not found. The status test fails at line 196; the layout test times
  out at line 201 (`expectOnScreen`, `boundingBox`).
- **The chain:**
  1. Both tests call `context.setOffline(true)` and then `seedNotebook(page, 'Offline notes')`. It is the
     first notebook in the test, so the Library first renders a cover thumbnail while offline.
  2. `src/app/library/coverThumbnail.tsx:4-6` loads the thumbnail with
     `lazy(() => loadLibraryCoverThumbnail().then((m) => ({ default: m.LibraryCoverThumbnail })))`.
     `loadLibraryCoverThumbnail` is `import('./ui/LibraryCoverThumbnail')`
     (`src/features/templates/boot.ts:171-173`). Offline, the chunk fetch fails.
  3. B14's `vite:preloadError` listener (`src/main.tsx:24-27`) calls `event.preventDefault()` (line 25).
     Vite's preload helper then swallows the error: `baseModule().catch(handlePreloadError)`, and
     `handlePreloadError` throws only when the event is not prevented (Vite 8.4.1,
     `node_modules/vite/dist/node/chunks/node.js:28269-28280`). The import resolves `undefined`.
  4. `m.LibraryCoverThumbnail` throws, the lazy component rejects, and the Library unmounts.
  - The specs block service workers (`test.use({ serviceWorkers: 'block' })`), so no precache serves the
    chunk.
- **Not caused by this fix:** with the two engine files put back to `f499b87` and `dist-e2e` rebuilt,
  `b11w-sync-status.spec.ts:171` fails with the same page error, earlier, at line 187. Without the fix the
  offline count appears only after the 1 s refresh, and by then the Library has crashed. With the fix the
  count shows at once, so line 187 passes and the test fails later, at line 196. The files were restored
  and `dist-e2e` rebuilt (commands table).
- **Why it appears only on the train:** the lazy cover fill comes from `6112af3` ("split editorRuntime &
  cover fill"). That commit is in train 6 (`47f36c1`) but not in B11w (`a0c4ece`), whose offline steps ran
  with the thumbnail in the Library bundle.
- **Options (outside my allowed paths, `src/app/library/**` and `e2e/**`, so not made):**
  1. **Product (recommended):** the loader in `src/app/library/coverThumbnail.tsx` handles a failed or
     `undefined` import. It renders the plain cover (the Suspense fallback) and tries the import again when
     the device is back online. An offline-first app should not lose its Library because one decorative
     chunk is missing. In production the service-worker precache normally serves the chunk offline, so the
     user-facing window is narrower (unverified): an offline session before the precache has finished, or
     a chunk removed by an update.
  2. **Shared guard:** while B14's listener prevents the default, every dynamic import that goes through
     Vite's preload helper resolves `undefined` when its chunk fails. Other `lazy(() => load().then((m) =>
     ...))` loaders can crash the same way (not checked one by one). A small helper that turns `undefined`
     into a rejected promise, plus an error boundary with a retry, would cover them all.
  3. **Test only:** the two specs render a notebook card before `setOffline(true)`, so the chunk is already
     loaded. On its own this hides the product gap, so I would only add it together with option 1.

## purge.test.ts:652 (load flake)

- **Runs:** three solo runs of `src/sync/engine/purge.test.ts` (under `nice`, `--maxWorkers=1`) at
  16:23:50, 16:24:02 and 16:24:12 UTC passed 16/16 each time. The test took 753 ms, about 450 ms and
  1261 ms.
- **The test:** "3 devices, Drive trash expired: two holders, one with a stale view, keep every stroke
  everywhere", seed **4106**, prefix `purge-void-three`.
- **The failing check:** `(await entryOf(b, notebookId))?.purgedAt` was defined at line 652. That means b had
  pulled a's purge before it restored the notebook.
- **Likely mechanism (unverified):** b stays online through `purgeNotebook(sim, a, …)`, `sim.sync(0)` and
  the two `sim.sync(2)` calls. Those drains move the fake clock while real async work finishes (WebCrypto,
  CompressionStream on the thread pool). Under load more fake time passes, so one of b's polls can fall due
  and pull the purge. That breaks the test's premise that "b has not pulled since the trash". The header of
  `src/sync/engine/contact.test.ts` describes the same kind of race, and how that file avoids it by draining
  with the clock frozen.
- **Suggested fix (not made, because it passed 3 of 3 and the cause is unverified):** take b offline, or
  freeze the clock, between the trash round (line 642) and the restore (line 653).

## Files changed

- `src/sync/engine/factory.ts`, `src/sync/engine/status.ts`: the product fix.
- `src/app/sync/integration.test.ts`, `src/sync/engine/contact.test.ts`, `src/sync/engine/marks.test.ts`,
  `src/test/sync/opsReads.ts`: tests.
- `docs/notes/sync-train.md`: this note.

## Open issues and follow-ups

1. **b11w status and layout e2e (blocks a green train):** one offline test in each fails on train 6's lazy
   cover thumbnail chunk (section above). It needs a fix in `src/app/library/coverThumbnail.tsx` (option 1),
   which is outside this task's allowed paths.
2. **Follower tabs** show the leader's posted status. A local commit in a follower appears in its chip after
   the round trip through the leader: the `committed` broadcast, the leader's `onCommitted`, then a status
   post. That takes milliseconds, and the path is unchanged.
3. **Reconnect after a long contact:** if the token expired during a long contact, the chip shows Reconnect
   for about 60 s after the contact, until the silent renewal at the next safe moment. This is existing
   ADR-0004 §13.1 behaviour.
4. **`syncing` during the contact:** in failure 1's test the engine reads `syncing` during the contact. A
   cycle that was in flight when the contact began waits at its next request (ruling 17). This is expected.
5. **Proposed ADR-0004 wording** (the ADR is not edited):
   - **§14:** "Pending counts include a local change at once, before the status refresh reads it (the refresh
     never runs during Pencil contact, B11-fix ruling 9), so the status never shows nothing pending while a
     local change is not on Drive."
   - **§13.1:** "An expired token is noticed when sync next needs one. During Pencil contact sync makes no
     request (B11-fix ruling 17), so Reconnect can first appear after the contact."
6. **purge.test.ts:652** load flake: see above.
