VERDICT: FIX NEEDED

- **Date:** 2026-12-08 (UTC)
- **Branch:** `Kav-1n/fix-review` (base `e4d4b4d`, merged `Kav-1n/synctrain-lib4` at `bf5bba5` as `24870bd` and `Kav-1n/u2-focusfix` at `a5e2af4` / fix `4ee42af` as `a93a034`)
- **Reviewer model:** Gemini 4 Carbon (independent review of two Claude-built fixes)
- **Per-fix verdicts:**
  - **LIB-4 (`bf5bba5`):** **PASS** (0 blockers, 0 majors, 2 minors, 1 nit)
  - **U2 (`4ee42af` / `a5e2af4`):** **FIX NEEDED** (1 blocker, 0 majors, 1 minor, 1 nit — `e2e/u2-presets.spec.ts:202` still fails on `webkit-landscape`, 1 of 3 runs, and trace analysis revealed a late-`requestAnimationFrame` focus hijack that deletes the wrong preset)

---

## 1. LIB-4 (`Kav-1n/synctrain-lib4` at `bf5bba5`) — **VERDICT: PASS**

### Check results and evidence

1. **Root cause & race-safety verification:** **PASS**
   - **Cause accuracy:** Confirmed. On `41a339c`, `runTrashExpirySweep` (`src/app/library/index.tsx:267`), `sweepOnMount` (`index.tsx:264`), `deleteFromTrash`, and `emptyTrash` all route through `purgeItems` (`src/app/library/trash.ts`), which marks the entry purged (`accessor.markPurged(item)`), flushes `docStore`, and calls `purgeLocal`. Meanwhile `LibraryCoverThumbnailFill` triggers `requestNotebookCover` → `revalidatePage` (`src/features/templates/thumbnails.ts:925-998`), holding `pg:<firstPage>` open across async hashing and worker rendering. `purgeLocal` (`src/storage/purge.ts:584`) throws `DocInUseError`, leaving the notebook ID only in `trash.ts`'s in-memory `pending` set with nothing re-invoking `purgeItems` in that session (and in the LIB-4 E2E, hash navigation `#/` → `#/trash` happens after boot-time `reconcilePurges` has already run once).
   - **Two purges of the same ID:** Prevented. `deleteFromTrash`, `emptyTrash`, `runTrashExpirySweep`, and `retryOnRelease` all funnel through `serialize(services, …)` (`src/app/library/trash.ts:29-34`), strictly serializing every `purgeItems` call per `AppServices`. Once a notebook purges, `retry.delete(notebookId)` (`trash.ts:103`) removes it, so any queued second `whenReleased` callback sees `retry.size === 0` (`trash.ts:95`) and exits without importing `@/storage/purge` or touching IndexedDB. Re-marking is also prevented because `isTrashed(current)` (`src/model/trash.ts:50`) returns `false` once `isPurgeValid(current)` is `true`.
   - **Retry after dispose:** `DocStore.destroy()` (`src/storage/docStore.ts:2421-2426`) clears and rejects every pending `whenReleased` waiter with `StoreClosedError`, and `whenReleased` called after `destroy()` immediately rejects (`docStore.ts:2018-2020`). `retryOnRelease`'s rejection handler (`trash.ts:53`) only deletes `docId` from `awaitingRelease`, and `purgeItems` exits at line 76 when `services.model.isReadOnly('lib')` (`store.closed`) is `true`. See Minor L1 below for the narrow async window *during* `compose.ts` / `services.dispose()` before `docStore.destroy()` runs.
   - **Retry while editor or another tab holds the doc:**
     - *In-tab holder (open editor or multi-holder):* `whenReleased` resolves only when both `loaded` and `opening` refCounts are `0` (`isDocOpenInternal`, `docStore.ts:793-800`), and `awaitingRelease` deduplicates to at most one waiter per `(services, docId)` (`trash.ts:43-46`) with zero timers or polling.
     - *Holder released between throw and catch, or sibling tab writing ops (`purge.ts:601`):* When `services.docStore.isOpen(error.docId)` is `false`, `attemptPurge` (`trash.ts:58-73`) avoids registering an already-resolved `whenReleased` waiter (no microtask loop) and bounds immediate retries to `PURGE_ATTEMPTS = 2`, leaving persistent cross-tab contention in `pending` for the next sweep or launch.
   - **Entry restored or removed before retry:** Safe. `retryOnRelease` calls `purgeItems(services, [])`, which re-reads `accessor.notebooks.get(notebookId)` from the live `lib` doc and checks `entry !== null && isPurgeValid(entry)` (`trash.ts:98-99`) before calling `purgeLocal`, dropping restored, re-trashed (void marker), or deleted entries from `retry`. Inside its transaction/read, `purgeLocal` (`src/storage/purge.ts:570-571`) enforces `isPurgeValid` a second time (`PurgeInvalidError`).
   - **Boot-time `reconcilePurges` running concurrently:** Safe for synced notebooks (`readwrite` transactions on `['docs', 'ops', 'sync', 'meta']` serialize in IndexedDB and are idempotent on already-deleted records and watermarks), and `whenReleased` actually *reduces* next-launch exposure where a skipped local purge of an unuploaded notebook would otherwise meet boot `reconcilePurges` (see Nit L3).
   - **Allowed paths:** Only `src/app/library/trash.ts`, `src/app/library/trash.test.ts`, `src/storage/docStore.ts`, `src/storage/docStore.test.ts`, and `docs/notes/synctrain-lib4.md` were touched.

2. **Failure proof (base restore) and reviewer mutant:** **PASS**
   - **Base restore (`41a339c`):** Restored `src/app/library/trash.ts` and `src/storage/docStore.ts` from `41a339c` (`git restore --source=41a339c -- src/app/library/trash.ts src/storage/docStore.ts`) and ran `npx vitest run src/app/library/trash.test.ts src/storage/docStore.test.ts --maxWorkers=2`. Result: **12 failed | 45 passed (57)** (exit 1):
     - `src/storage/docStore.test.ts` (4 failed):
       > `TypeError: docStore.whenReleased is not a function` (`src/storage/docStore.test.ts:2381:27`, `2393:31`, `2416:31`, `2428:31`)
     - `src/app/library/trash.test.ts` (8 failed; only the negative post-dispose guard passed because `41a339c` never retried at all):
       - Expiry sweep / Delete now / Empty Trash (3 cases):
         > `AssertionError: expected true to be false // Object.is equality` at `src/app/library/trash.test.ts:104:64` (`for (const id of ids) expect(await docExists(store, id)).toBe(false);` timed out after 5,000 ms)
       - No-storm / race-release / nobody-holds (3 cases):
         > `Error: The property "whenReleased" is not defined on the object.` at `src/app/library/trash.test.ts:275:29`, `310:29`, `330:29`
       - Current-library safety (`restored` and `gone from the library`, 2 cases):
         > `AssertionError: expected "get" to be called with arguments: [ '1-9XPqeBg-5NrctZ' ]` (`Number of calls: 0`) at `src/app/library/trash.test.ts:396:24`
     - Restored `HEAD` (`git restore -- src/app/library/trash.ts src/storage/docStore.ts`): **57 passed (57)**.
   - **Reviewer mutant (drop "still purged" gate in `trash.ts:99`):** Replaced `if (entry !== null && isPurgeValid(entry))` with `if (Boolean(notebookId))` (keeping `accessor.notebooks.get(notebookId)` so the spy sees the lookup) and ran `npx vitest run src/app/library/trash.test.ts --maxWorkers=2`. Result: **2 failed | 18 passed (20)** (exit 1):
     > `FAIL src/app/library/trash.test.ts > ... > the retry reads the current library and deletes nothing when the entry is restored before the release`
     > `FAIL src/app/library/trash.test.ts > ... > the retry reads the current library and deletes nothing when the entry is gone from the library before the release`
     > `AssertionError: expected 2 to be 1 // Object.is equality` at `src/app/library/trash.test.ts:402:32` (`expect(purgeHooks.calls).toBe(1);`)
     - Restored `src/app/library/trash.ts` and re-verified **20 passed (20)**.

### Findings (LIB-4)

- **Blockers / Majors:** None.
- **Minor L1 — Holder release during async teardown starts one redundant `purgeItems` call (`src/app/library/trash.ts:47-55`, `src/app/compose.ts:341-349`, `src/app/services/createAppServices.ts:321-348`):** In `compose.ts`, `cleanups` (including `bootTemplates` → `ThumbnailService.destroy()` at `src/features/templates/thumbnails.ts:1190`, which rejects active worker renders and releases `pg:<id>` in `finally`) run *before* `services.dispose()`, and `services.dispose()` awaits `audioService.dispose()` and `docStore.flush()` before calling `docStore.destroy()` at line 348. A `release()` inside that window resolves `whenReleased` instead of rejecting with `StoreClosedError`, queueing one `purgeItems(services, [])` call during teardown. Data remains safe (`isPurgeValid` holds, `purgeLocal` uses an atomic strict transaction, and any `StoreClosedError` is caught at `trash.ts:51`), while `trash.test.ts:347` only exercises `release()` *after* `await handle.dispose()`.
- **Minor L2 — Non-`DocInUseError` on one pending notebook aborts the remaining `retry` set (`src/app/library/trash.ts:65, 97-104`):** If two notebooks are in `retry` and the first throws `PurgeInvalidError` inside `purgeLocal` (e.g., restored remotely during `await services.docStore.flush()` at line 60 after passing line 99), `attemptPurge` rethrows it (`!(error instanceof DocInUseError)`), exiting the `for (const notebookId of retry)` loop before attempting the second notebook until the next release, sweep, or launch.
- **Nit L3 — Pre-existing uncoordinated `purgeItems` vs `reconcilePurges` window (`src/app/library/trash.ts:96-104`, `src/app/services/createAppServices.ts:433`, `src/storage/purge.ts:795-846`):** `purgeItems` and `reconcilePurges` do not share a queue. Synced purges are idempotent across both, whereas if boot `reconcilePurges` entered `copyNotebookWithNewIdsInternal` on an unuploaded locally-expired notebook while `purgeLocal` deleted `pg:` between `purge.ts:795` and `purge.ts:846`, an empty `"Recovered …"` shell could be written (with no user data lost because the notebook was validly purged). `bf5bba5` reduces this exposure by completing skipped purges before the next boot.

---

## 2. U2 (`Kav-1n/u2-focusfix` at `a5e2af4`, fix `4ee42af`) — **VERDICT: FIX NEEDED**

### Check results and evidence

1. **Root cause & race-safety verification:** **FAIL (Blocker U1)**
   - **What `4ee42af` fixed:** When React has *not yet committed* the toolbar update by the first `requestAnimationFrame` (e.g., removing the last filled preset replaces `<Fragment key="preset.apply:3">` with `<Fragment key="preset.saveCurrent">` in `src/ui/toolbar/ToolbarCapsule.tsx:416`, unmounting the button so `overlayStack`'s `returnFocusTo` drops or misses and a 1-frame query focuses the stale node before unmount; or saving a preset before the new `filled` slot renders), polling `presetDomSignature() !== pending.before` for up to 10 frames fixes that half of the race.
   - **Why the bug STILL happens (`e2e/u2-presets.spec.ts:202` failed 1 of 3 on `webkit-landscape`):** `4ee42af` missed the **second half** of the WebKit load race — **late `requestAnimationFrame` focus hijacking across consecutive actions**. Preserved Playwright trace (`/home/kav1nraavii/.gemini/antigravity-cli/brain/9c3fd3b0-da57-4c33-818e-910a35f70399/scratch/u2-trace/trace.zip`, `1-trace.trace` snapshots `229–243`) proves the exact millisecond timeline:
     1. **`t = 47995..48988 ms` (`yreq@259`, `e2e/u2-presets.spec.ts:191`, first `Remove` on slot 1):** Clicking `Remove` deletes Preset 1 (`Cobalt Blue`), closes `presetMenu`, and calls `requestPresetFocus({ kind: 'remove', slot: 0, before })`, queueing `window.requestAnimationFrame(tick)`. Because `preset.apply:1` keeps the same React `key` in `ToolbarCapsule.tsx:416`, the `<button data-item-id="preset1">` node stays connected (`Lecture Ink` shifts into slot 1), and `ContextMenu`'s unmount effect (`src/ui/overlays/OverlayHost.tsx:117` → `src/ui/overlays/overlayStack.ts:34`) **synchronously** restores focus to `preset1` (`SNAP 229`: `preset1` has `tabindex="0"`).
     2. **`t = 49123..49135 ms` (`yreq@265`, line 194):** `expect(preset1).toBeFocused()` passes immediately via `returnFocusTo`, **before** WebKit has fired the throttled/loaded `requestAnimationFrame` from `Remove` #1 (screencast frame intervals under load are 150–900 ms).
     3. **`t = 49142..49167 ms` (`yreq@267`, line 198):** `await lastFilled.focus()` focuses `preset3` (`SNAP 234` at `t = 49180.269 ms`: `preset1` has `tabindex="-1"`, `preset3` has `tabindex="0"`).
     4. **`t = 49180.3..49181.3 ms` (13 ms gap before `Shift+F10`):** `Remove` #1's still-pending `requestAnimationFrame(tick)` (`slot: 0`) finally fires! Seeing `presetDomSignature() !== pending.before` (`true`) and checking neither whether focus was already moved by the user/caller nor whether `returnFocusTo` already satisfied it, `tick()` executes `applyPresetRemoveFocus(0)` → `preset1.focus()`, **yanking focus away from `preset3` back to `preset1`**.
     5. **`t = 49181..49272 ms` (`yreq@269`, line 199):** `await page.keyboard.press('Shift+F10')` dispatches to `preset1` instead of `preset3`, opening `"Preset 1"`'s context menu (`SNAP 236` & `SNAP 238`: `["DIV", {"role": "region", "aria-label": "Preset 1"}]`).
     6. **`t = 49287..50442 ms` (`yreq@271`, line 200):** Clicking `Remove` **deletes Preset 1 (`Lecture Ink`) instead of Preset 3 (`Fineliner, Crimson`)** and hands focus to `preset1` (`SNAP 239..242`: `preset1` is `Preset 1: Fountain, Lavender, 2.0 points` with `tabindex="0"`, `preset2` is `Preset 2: Fineliner, Crimson, 1.0 points`), leaving `preset3` (`Save current pen as preset` add slot) unfocused (`tabindex="-1"`) until the 15 s assertion timeout (`t = 65465 ms`).

2. **Failure proof (base restore) and reviewer mutant:** **PASS (for the stale-DOM half; missing test for late-rAF hijack)**
   - **Base restore (`91a0e66`):** Restored `src/app/editor/tools/ui/ToolsOverlay.tsx` from `91a0e66` (`git restore --source=91a0e66 -- src/app/editor/tools/ui/ToolsOverlay.tsx`) and ran `npx vitest run src/app/editor/tools/presets.test.tsx --maxWorkers=2`. Result: **2 failed | 10 passed (12)** (exit 1):
     - `focuses the add slot after removing the last preset when the update lands after the first frame`:
       > `AssertionError: expected <body><div>…(1)</div></body> to be <button type="button" …(7)>…(1)</button> // Object.is equality` at `src/app/editor/tools/presets.test.tsx:1190:38`
     - `focuses the new slot after a save from the bar when the update lands after the first frame`:
       > `AssertionError: expected <button type="button" …(9)>…(1)</button> to be <button type="button" …(9)>…(1)</button> // Object.is equality` (`data-item-id="preset2"` focused instead of `data-item-id="preset3"`) at `src/app/editor/tools/presets.test.tsx:1226:38`
     - Restored `HEAD` (`git restore -- src/app/editor/tools/ui/ToolsOverlay.tsx`): **12 passed (12)**.
   - **Reviewer mutant (revert `PRESET_FOCUS_MAX_FRAMES` from `10` to `1` at `ToolsOverlay.tsx:67`):** Ran `npx vitest run src/app/editor/tools/presets.test.tsx --maxWorkers=2`. Result: **2 failed | 10 passed (12)** (exit 1) with the exact same two `AssertionError`s at `presets.test.tsx:1190:38` (`<body>` instead of `slot(3)`) and `1226:38` (`preset2` instead of `preset3`). Restored `ToolsOverlay.tsx` cleanly.

3. **U2 specific checks (fallback on unchanged signature, second request in wait window, menu focus return, unmount):**
   - **10-frame fallback when signature never changes (collapsed slots / Focus mode / off-bar save):** Safe against `<body>` focus. In `ToolsOverlay.tsx:337-341`, `fromBar` is `true` only when `ctx.source === 'toolbar'` and `document.activeElement?.closest('[role="toolbar"]') !== null`. In Focus mode (`src/ui/toolbar/EditorChrome.tsx:252`, renders `<FocusPuck>` with no `role="toolbar"`), in the compact `More` menu (`#nen-overlay-host`, `source: 'menu'`), and in `ToolOptionsPopover` (`handleSavePreset` passes `false`), `requestPresetFocus` is not called at all. Even if `preset.saveCurrent` is invoked programmatically with `source: 'toolbar'` while focus is inside `[role="toolbar"]` at/above capacity, after 10 frames `applyPresetSaveFocus` (`ToolsOverlay.tsx:90-115`) falls back to `prevPreset` → `penBtn` (`[role="toolbar"] [data-item-id="pen"]`, guaranteed present by `src/app/editor/tools/toolbarOrder.ts:79-83`) → `roving[0]`, never `<body>`.
   - **Second save or remove inside the wait window:** `pendingFocusRef.current = request` (`ToolsOverlay.tsx:168`) overwrites the target with the latest request so when `prefsDoc` commits both changes together, the latest request's slot is focused — **however**, `let frames = 0` (`ToolsOverlay.tsx:176`) is not reset when `focusFrameRef.current !== null` (see Minor U2).
   - **Menu focus return & unmount cleanup:** `ContextMenu` unmounts synchronously in discrete `click`, so `overlayStack`'s `returnFocusTo.focus()` runs in `useEffect` cleanup before the first `rAF`. Unmount cleanup (`ToolsOverlay.tsx:155-165`) sets `unmountedRef.current = true`, clears `pendingFocusRef`, and calls `window.cancelAnimationFrame(focusFrameRef.current)`, leaving nothing running after unmount.

### Findings (U2)

- **Blocker U1 — Pending `requestPresetFocus` `rAF` clobbers subsequent focus navigation under WebKit load, opening the wrong preset menu and deleting the wrong preset (`src/app/editor/tools/ui/ToolsOverlay.tsx:167-192, 590-596`; `e2e/u2-presets.spec.ts:188-202`):**
  - *Impact:* Both a **lost/hijacked focus** and **wrong user data deletion** in keyboard preset workflows; `e2e/u2-presets.spec.ts:202` still fails on `webkit-landscape` (1/3 runs).
  - *Recommended fix:*
    1. When arming `requestPresetFocus`, attach a `document.addEventListener('focusin', …)` listener (cleaned up on settle and unmount) that cancels the pending hand-off (`cancelAnimationFrame`, `pendingFocusRef.current = null`) whenever focus moves to any element other than the active menu item, `document.body`/`document.documentElement`, or the invoker slot (`[role="toolbar"] [data-item-id="preset…"]` that `overlayStack`'s `returnFocusTo` restores to). Thus if the user (or E2E test) moves focus to another button before a delayed `rAF` ticks, `requestPresetFocus` never steals focus back.
    2. Optionally also check in a `useEffect` (after `OverlayHost`'s `useEffect` cleanup has run) whether `presetDomSignature() !== pending.before` is *already* true on commit, applying focus immediately and cancelling the `rAF` so normal synchronous commits wait 0 frames.
    3. Add a regression test in `src/app/editor/tools/presets.test.tsx`: flush `prefs` on `removeVia(ctx, 1)` without draining `rAF`, call `slot(3).focus()`, then call `ctx.drain()` and assert `expect(document.activeElement).toBe(slot(3))` (fails on `4ee42af`, passes once cancelled on external `focusin`).
- **Minor U2 — Overlapping `requestPresetFocus` calls do not reset the 10-frame counter (`src/app/editor/tools/ui/ToolsOverlay.tsx:168-176`):** `let frames = 0` lives in the first call's closure; if a second save/remove arrives at frame `k` while `focusFrameRef.current !== null`, it gets only `10 - k` frames instead of a fresh 10-frame budget (move `frames` into a `useRef` and reset `framesRef.current = 0` on every `requestPresetFocus` call, and add a unit test for back-to-back requests inside the wait window).
- **Nit U3 — `presetDomSignature()` omits preset identity for non-label fields (`src/app/editor/tools/ui/ToolsOverlay.tsx:78-88`, `src/app/editor/tools/presets.ts:166-172`):** Two unnamed Fountain presets at indices 3 and 4 differing only in `nibAngle` or `stabiliser` produce identical `aria-label` strings after removing slot 4 (`P = 5`, `k = 4`), waiting 10 frames before focusing `preset4` via fallback (focus still lands on `preset4`, never `<body>`).

---

## 3. Commands and results

Every shell first ran `. scripts/env.sh` from `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/fix-review`.

| Command | Result |
| --- | --- |
| `git merge --no-ff --no-edit Kav-1n/synctrain-lib4` (`bf5bba5`) | Clean merge (`24870bd`) |
| `git merge --no-ff --no-edit Kav-1n/u2-focusfix` (`a5e2af4`) | Clean merge (`a93a034`) |
| LIB-4 base restore (`41a339c`) + `npx vitest run src/app/library/trash.test.ts src/storage/docStore.test.ts --maxWorkers=2` + restore | **12 failed \| 45 passed (57)** (exit 1); restored cleanly |
| LIB-4 mutant (drop `isPurgeValid(entry)` in `trash.ts:99`) + `npx vitest run src/app/library/trash.test.ts --maxWorkers=2` + restore | **2 failed \| 18 passed (20)** (exit 1); restored cleanly |
| U2 base restore (`91a0e66`) + `npx vitest run src/app/editor/tools/presets.test.tsx --maxWorkers=2` + restore | **2 failed \| 10 passed (12)** (exit 1); restored cleanly |
| U2 mutant (`PRESET_FOCUS_MAX_FRAMES = 1` in `ToolsOverlay.tsx:67`) + `npx vitest run src/app/editor/tools/presets.test.tsx --maxWorkers=2` + restore | **2 failed \| 10 passed (12)** (exit 1); restored cleanly |
| `timeout 300 npx vitest run src/app/library/trash.test.ts src/storage/docStore.test.ts src/app/editor/tools/presets.test.tsx src/app/editor/tools/toolsUi.test.tsx src/app/editor/tools/chromeBinding.test.tsx --maxWorkers=2` | **5 files, 86 passed (86)** (7.31 s) |
| `timeout 300 npm run typecheck` | **PASS** — all 4 TypeScript projects passed |
| `timeout 1200 npm run lint` | **PASS** — exit 0, 0 warnings (~3 min) |
| `timeout 300 npm run build` | **PASS** — built in 2.70 s |
| `timeout 120 npm run check:bundle` | **PASS** — Initial JS `186.5 KB` (<= `200.0 KB`), Editor `166.9 KB` (<= `250.0 KB`), Precache `5.80 MB` (<= `12.00 MB`) |
| `timeout 120 node scripts/bundle-report.ts --base e4d4b4d` | **PASS** — Initial JS gzip `186.3 KB -> 186.5 KB` (**`+0.22 KB` real**, budget `<= +0.30 KB`); Editor `166.6 -> 166.9 KB` |
| `timeout 300 npm run build:e2e` | **PASS** — built once after all mutations were restored (1.97 s) |
| `timeout 600 env E2E_PORT=5940 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/library-core.spec.ts:432 --project=webkit-landscape --repeat-each=5` | **PASS — 5 of 5 passed** (24.4 s: 5.2 s, 5.2 s, 5.5 s, 5.7 s, 4.3 s) |
| `timeout 600 env E2E_PORT=5940 E2E_WORKERS=2 npx playwright test e2e/library-core.spec.ts --project=chromium-landscape` | **PASS — 18 of 18 passed** (30.5 s) |
| `timeout 600 env E2E_PORT=5940 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/u2-presets.spec.ts:57 --project=webkit-landscape --repeat-each=3` | **FAIL — 1 failed, 2 passed** (1.6 m): failed at `e2e/u2-presets.spec.ts:202:34` (`expect(addSlots.first()).toBeFocused()`, 15 s assertion failure, not a runner timeout; trace analysed above) |
| `timeout 600 env E2E_PORT=5940 E2E_WORKERS=2 npx playwright test e2e/u2-presets.spec.ts --project=chromium-landscape` | **PASS — 4 of 4 passed** (21.8 s) |

---

## 4. Bundle numbers (`node scripts/bundle-report.ts --base e4d4b4d`)

- **Initial JS (library entry, real gzip):** `186.3 KB -> 186.5 KB` (**`+0.22 KB` real**, within the **`<= +0.30 KB`** combined cap)
  - `src/app/library/trash.ts`: `0.6 KB -> 0.7 KB` (`+0.11 KB` est gz)
  - `src/storage/docStore.ts`: `5.7 KB -> 5.8 KB` (`+0.09 KB` est gz)
  - U2 (`src/app/editor/tools/ui/ToolsOverlay.tsx`): `+0.00 KB` on initial JS (lives in lazy editor chunk)
- **Editor chunk (gzip):** `166.6 KB -> 166.9 KB` (`+0.3 KB`, budget `<= 250.0 KB`)
- **Precache raw total:** `5.80 MB` (`265` files, budget `<= 12.00 MB`)
- **Lucide icons in initial set:** `61 -> 61` (no icons or packages added)

---

## 5. Follow-ups for `KNOWN_ISSUES.md` & unverified items

### Follow-ups for `KNOWN_ISSUES.md` (non-blocking minors & nits)
1. **LIB-4 Minor L1 (`src/app/library/trash.ts:47-55`, `src/app/compose.ts:341-349`):** Gate `retryOnRelease` / `purgeItems` on a lightweight `services` disposed flag (or destroy `docStore` release waiters at the start of `services.dispose()`) so holders releasing during feature teardown cleanups do not start a redundant `purgeItems` run before `store.close()`.
2. **LIB-4 Minor L2 (`src/app/library/trash.ts:65, 97-104`):** Catch `PurgeInvalidError` inside `attemptPurge` (treating it as already invalidated and deleting the ID from `retry`) so a concurrent remote restore during `docStore.flush()` cannot abort retries for subsequent pending notebooks in the same pass.
3. **LIB-4 Nit L3 (`src/features/templates/thumbnails.ts:925-998`, `src/app/services/createAppServices.ts:433`):** Optional early abort of in-flight cover renders for purged notebooks, and optional shared serialization between `trash.ts` `purgeItems` and boot/sync `reconcilePurges`.
4. **U2 Minor U2 & Nit U3 (`src/app/editor/tools/ui/ToolsOverlay.tsx:78-88, 168-176`):** Reset the 10-frame counter (`framesRef.current = 0`) when a newer `requestPresetFocus` arrives mid-loop (should be folded into the Blocker U1 fix), and optionally include preset IDs on toolbar preset buttons (`data-preset-id`) in `presetDomSignature()`.

### Unverified items
- **Real physical iPadOS Safari / VoiceOver focus timing **(unverified)**:** Verified on Linux `webkit-landscape` and `chromium-landscape` Playwright builds (no Mac/Xcode or physical iPad on this server).
- **Full Playwright E2E suite & coverage **(unverified)**:** Skipped per binding server CPU rules for this review task; reserved for the queued merge-train gate.


---

## 6. Re-check (U2 round 2)

VERDICT: FIX NEEDED (re-check) — 0 blockers, 1 major, 0 minors, 0 nits

- **Date:** 2026-12-08 (UTC)
- **Commits re-checked:** `Kav-1n/u2-focusfix` at `f236723` (fix commit `b7ffc7d`, merged into `Kav-1n/fix-review` on top of `f480c43` as `5963d7b`). Touches only `src/app/editor/tools/ui/ToolsOverlay.tsx`, `src/app/editor/tools/presets.test.tsx`, and `docs/notes/U2-focusfix.md`.
- **Prior findings status:**
  - **Blocker U1 (`4ee42af` late-rAF focus hijack):** **RESOLVED.** `requestPresetFocus` (`src/app/editor/tools/ui/ToolsOverlay.tsx:169-226`) arms a capturing `focusin` listener (`onFocusIn`), cancels permanently (`cancelPresetFocus`) on an unexpected `focusin`, settles before its own `focus()` (`ToolsOverlay.tsx:219`), and cleans up on unmount (`useLayoutEffect(() => cancelPresetFocus, [cancelPresetFocus])`, `ToolsOverlay.tsx:167`). `e2e/u2-presets.spec.ts:57` now passes **5 of 5** on `webkit-landscape`.
  - **Minor U2 (`4ee42af` shared frame counter):** **RESOLVED.** Each `requestPresetFocus` call cancels any previous request (`cancelPresetFocus()`, line 171) and resets `framesRef.current = 0` (line 207) for a fresh 10-frame budget.
  - *(Nit U3 handled separately by coordinator in `docs/KNOWN_ISSUES.md` per brief.)*
- **Why `FIX NEEDED (re-check)` (1 Major):** Auditing Check 3 and Check 4 uncovered **Major R2-1**: when `Remove` is opened **by pointer** (iPad touch/Apple Pencil 450 ms long-press in `src/ui/toolbar/ToolbarCapsule.tsx:72-86` or right-click `contextmenu` in `ToolbarCapsule.tsx:100-106` on WebKit) while any other element (`Pen`, `preset2`, or `preset4`) had focus beforehand, `ContextMenu`'s own unmount focus return (`returnFocusTo.focus()`) focuses that prior element, tripping `onFocusIn` and **cancelling the Remove hand-off** — and when 4 presets exist with prior focus on `preset4` (`key="preset.apply:4"`) under deferred commit, `preset4` unmounts on the next frame and **drops `document.activeElement` permanently onto `<body>`**.

### Check 1 — Failure proofs on `a5e2af4`

Restored `src/app/editor/tools/ui/ToolsOverlay.tsx` from `a5e2af4` (`git restore --source=a5e2af4 -- src/app/editor/tools/ui/ToolsOverlay.tsx`), ran `npx vitest run src/app/editor/tools/presets.test.tsx --maxWorkers=2`, and restored `HEAD`. Result: **3 failed | 12 passed (15)** (exit 1):

1. `does not steal focus a user moved to another slot before a late frame fires (U1)`:
   > `AssertionError: expected <button type="button" …(9)>…(1)</button> to be <button type="button" …(7)>…(1)</button> // Object.is equality` (`data-item-id="preset1"` received instead of `data-item-id="preset3"`) at `src/app/editor/tools/presets.test.tsx:1279:38`
2. `gives a second request inside the wait window a fresh 10-frame budget (U2)`:
   > `AssertionError: expected +0 to be 1 // Object.is equality` at `src/app/editor/tools/presets.test.tsx:1293:33` (`expect(ctx.frames.length).toBe(1);`)
3. `drops the hand-off when focus moves away and back before the frames drain (U1)`:
   > `AssertionError: expected "focus" to not be called at all, but actually been called 1 times` at `src/app/editor/tools/presets.test.tsx:1314:28` (`expect(focusSpy).not.toHaveBeenCalled();`)

Restored `ToolsOverlay.tsx`: **15 passed (15)**.

### Check 2 — Reviewer mutants

All three required mutants were applied one at a time to `src/app/editor/tools/ui/ToolsOverlay.tsx`, run against `npx vitest run src/app/editor/tools/presets.test.tsx --maxWorkers=2`, and cleanly restored:

1. **Mutant M1 — Accept any `[data-item-id^="preset"]` element as an invoker (`ToolsOverlay.tsx:199` → `if (invokers.has(target) || target.matches('[data-item-id^="preset"]')) return;`):** **KILLED** (`2 failed | 13 passed (15)`):
   - Killed by `does not steal focus a user moved to another slot before a late frame fires (U1)` (`AssertionError: expected <button … data-item-id="preset1"> to be <button … data-item-id="preset3">` at `presets.test.tsx:1279:38`) and `drops the hand-off when focus moves away and back before the frames drain (U1)` (`AssertionError: expected "focus" to not be called at all, but actually been called 1 times` at `presets.test.tsx:1314:28`).
2. **Mutant M2 — Drop listener removal from `cancelPresetFocus` (`ToolsOverlay.tsx:163`, removed `disarmRef.current?.();`):** **KILLED** (`2 failed | 13 passed (15)`):
   - Leaking the first request's `onFocusIn` listener (`invokers = { slot(3) }`) causes `ContextMenu`'s `returnFocusTo.focus()` on a subsequent `removeVia(ctx, 1)` / `removeVia(ctx, 2, false)` to hit the stale listener and immediately cancel the second request's frame.
   - Killed by `falls back after at most 10 frames and leaves no frame running after unmount` (`AssertionError: expected 0 to be greater than 0` at `presets.test.tsx:1262:33`) and `gives a second request inside the wait window a fresh 10-frame budget (U2)` (`AssertionError: expected +0 to be 1` at `presets.test.tsx:1293:33`).
3. **Mutant M3 — Drop per-request `framesRef.current = 0` reset (`ToolsOverlay.tsx:207`):** **KILLED** (`1 failed | 14 passed (15)`):
   - Killed by `gives a second request inside the wait window a fresh 10-frame budget (U2)` (`AssertionError: expected +0 to be 1 // Object.is equality` at `presets.test.tsx:1293:33`).

### Check 3 & Check 4 — Focus-return, pointer vs keyboard, and post-cancel `body` audit

1. **Remove by `Shift+F10` (last preset, earlier preset, only preset):** **PASS**
   - Pressing `Shift+F10` dispatches `onKeyDown` on `<button data-item-id="preset<slot+1>">` (`ToolbarCapsule.tsx:108-115`), so `document.activeElement` when `OverlayHost.tsx:70` registers `ContextMenu` is guaranteed to be `preset<slot+1>` — the exact `slotEl` that `requestPresetFocus` adds to `invokers` (`ToolsOverlay.tsx:189-192`).
   - *Earlier preset (slot 1 of 3):* `<Fragment key="preset.apply:1">` (`ToolbarCapsule.tsx:416`) stays mounted; `returnFocusTo.focus()` targets `slotEl` (in `invokers`, not cancelled), and `tick()` focuses replacement `preset1`.
   - *Last preset (slot 3 of 3) & only preset (slot 1 of 1):* If `ContextMenu` unmounts before `ToolbarCapsule` commits, `returnFocusTo.focus()` targets the still-connected `slotEl` (in `invokers`, not cancelled); when `ToolbarCapsule` commits, `<Fragment key="preset.apply:3">` / `"preset.apply:1"` is replaced by `<Fragment key="preset.saveCurrent">` (dropping `activeElement` temporarily to `document.body`, which `onFocusIn` allows at line 197), and on the next frame `applyPresetRemoveFocus` falls through from `replacement` (`null`) to `[role="toolbar"] [data-preset-kind="add"]:not([disabled])` (`preset3` or `preset1` add slot). If both commit together, `slotEl.isConnected` is already `false` (`overlayStack.ts:33` skips `focus()`), and `tick()` focuses the add slot.
2. **Remove by pointer (450 ms touch/Pencil long-press or right-click `contextmenu`) for last, earlier, and only preset:** **FAIL — Major R2-1 (`ToolsOverlay.tsx:183-201`, `ToolbarCapsule.tsx:72-86, 100-106`, `OverlayHost.tsx:70`)**
   - *When no element was focused beforehand (`activeElement === document.body`), or on desktop Chromium right-click (`mousedown` focuses `<button>` before `contextmenu`):* `returnFocusTo` is `document.body` or `slotEl`, both allowed by `onFocusIn`, so all three cases (earlier, last, only) focus the replacement or add slot cleanly.
   - *When ANY other element had focus beforehand on iPad touch/Apple Pencil long-press (`ToolbarCapsule.tsx:81-85`) or WebKit right-click (`ToolbarCapsule.tsx:100-106`, where WebKit does not focus `<button>` on pointer events):* Neither handler focuses `preset<slot+1>` before calling `onItemMenu` → `openPresetMenu`. `OverlayHost.tsx:70` captures `returnFocusTo = document.activeElement` (the previously focused element, e.g. `Pen`, `preset2`, or `preset4`). Inside `Remove`'s `onSelect` (`ToolsOverlay.tsx:628-634`), `document.activeElement` is inside `[role="menu"]`, so `requestPresetFocus` puts only `slotEl` (`preset<slot+1>`) into `invokers` — **not** `returnFocusTo`.
     - **Check 3 violation (100% deterministic, even without load race):** When `ContextMenu` unmounts, `overlayStack.ts:34` calls `returnFocusTo.focus()` on that prior element (`Pen`, `preset2`, etc.). `onFocusIn` sees `ev.target` is not in `invokers` and **cancels `requestPresetFocus` via the context menu's own focus return**, leaving focus on the prior element instead of the replacement or add slot (for all three: earlier, last, and only preset when e.g. `Pen` was focused).
     - **Check 4 violation (leaves focus on `document.body` after cancel — empirically reproduced in Vitest):** With 4 filled presets and focus on `preset4` (`<Fragment key="preset.apply:4">`, e.g. right after saving preset 4 with keyboard `Enter`), opening `preset1`'s menu by pointer without focusing `preset1` records `returnFocusTo = slot(4)`. Clicking `Remove` unmounts `ContextMenu` (`slot(4).focus()` fires `focusin`, cancelling `requestPresetFocus` because `slot(4)` is not in `invokers = { slot(1) }`). When `ToolbarCapsule` commits `4 -> 3` presets on the next frame, `<Fragment key="preset.apply:4">` unmounts (replaced by `<Fragment key="preset.saveCurrent"`), **dropping `document.activeElement` permanently onto `<body>`**. Temporary Vitest probe in `presets.test.tsx` (`setup(4)`, `slot(4).focus()`, `openPresetMenu(0, 'p-1', …)`, click `Remove`, `runFrame()`, `flushPrefs()`, `drain()`, then restored) reproduced:
       > `AssertionError: expected <body><div>…(1)</div></body> to be <button type="button" …(9)>…(1)</button> // Object.is equality`
   - **Recommended fix for Major R2-1 (stays inside `ToolsOverlay.tsx` + `presets.test.tsx`):** Import `getOverlayStack` from `@/ui/overlays` in `ToolsOverlay.tsx` (already imported at line 32). When `request.kind === 'remove'`, capture `let menuReturn: Element | null = getOverlayStack().at(-1)?.returnFocusTo ?? null;` (the `ContextMenu` is still mounted until React commits `closePresetMenu()`) and in `onFocusIn` allow `menuReturn` **at most once**:
     ```ts
     if (menuReturn !== null && target === menuReturn) {
       menuReturn = null;
       return;
     }
     ```
     This lets `ContextMenu`'s single synchronous `returnFocusTo.focus()` pass without cancelling the Remove hand-off, hands focus on to the replacement or add slot once `ToolbarCapsule` commits (never leaving focus on an unmounting `preset4` / `<body>`), and still cancels if focus moves again afterward. Add a unit test in `presets.test.tsx` covering pointer-opened `openPresetMenu(0, 'p-1', …)` while `slot(4)` (4 presets) and `Pen` (3 presets, removing slot 3) had prior focus.
3. **Bar save by keyboard and by pointer, save beyond bar capacity, and save from menu (`fromBar` false):** **PASS**
   - *Bar save by keyboard (`Enter`/`Space` on add slot):* `document.activeElement` is the add slot inside `[role="toolbar"]` (`fromBar === true`); `invokers` captures `active` (the add slot); no menu closes; once `ToolbarCapsule` commits the new filled slot, `tick()` focuses `preset<nextNum>`.
   - *Bar save by pointer:* On Chromium mouse click, `mousedown` focuses the add slot (`fromBar === true`), focusing `preset<nextNum>`. On WebKit/touch tap with `activeElement === document.body`, `fromBar` is `false` (no hand-off requested, preserving ring-free tap); if focus was already inside `[role="toolbar"]`, `fromBar` is `true`, `invokers` captures `active`, and `tick()` focuses `preset<nextNum>`.
   - *Save beyond bar capacity (signature unchanged) & save from menu (`fromBar` false):* Beyond capacity with `fromBar === true`, `framesRef.current` runs 10 frames and calls `applyPresetSaveFocus`, falling back to `prevPreset` → `penBtn` → `roving[0]` (never `<body>`). Saves from `More` (`source: 'menu'`) or `ToolOptionsPopover` (`saveCurrentPreset(false)`) have `fromBar === false` and request no hand-off.

### Check 5 — Commands, results, and bundle deltas (vs `f480c43`)

| Command | Result |
| --- | --- |
| `git merge --no-ff --no-edit Kav-1n/u2-focusfix` (`f236723`) | Clean merge (`5963d7b`) |
| `a5e2af4` restore of `ToolsOverlay.tsx` + `npx vitest run src/app/editor/tools/presets.test.tsx --maxWorkers=2` + restore | **3 failed \| 12 passed (15)** (exit 1); restored cleanly |
| Mutants M1, M2, M3 on `ToolsOverlay.tsx` + `presets.test.tsx` + restore after each | **All 3 killed** (M1: 2 failed; M2: 2 failed; M3: 1 failed); restored cleanly |
| `timeout 180 npx vitest run src/app/editor/tools --maxWorkers=2` | **3 files, 32 passed (32)** (4.81 s) |
| `timeout 300 npm run typecheck` | **PASS** — all 4 TypeScript projects passed |
| `timeout 1200 npm run lint` | **PASS** — exit 0, 0 warnings |
| `timeout 300 npm run build` & `timeout 120 npm run check:bundle` | **PASS** — Initial JS `186.5 KB` (`<= 200.0 KB`), Editor `167.0 KB` (`<= 250.0 KB`), Precache `5.80 MB` (`<= 12.00 MB`) |
| `timeout 120 node scripts/bundle-report.ts --base f480c43` | **Initial JS:** `186.5 KB -> 186.5 KB` (**`+0.02 KB` real**; `+0.24 KB` vs `e4d4b4d`, within `<= +0.30 KB`); **Editor chunk:** `166.9 KB -> 167.0 KB` (**`+0.1 KB`**) |
| `timeout 300 npm run build:e2e` | **PASS** — built once after all mutations were restored (1.98 s) |
| `timeout 600 env E2E_PORT=5940 nice -n 10 npx playwright test e2e/u2-presets.spec.ts:57 --project=webkit-landscape --workers=2 --repeat-each=5` | **PASS — 5 of 5 passed** (3.4 m: 1.1 m, 1.1 m, 58.6 s, 1.0 m, 1.2 m) |
| `timeout 600 env E2E_PORT=5940 E2E_WORKERS=2 npx playwright test e2e/u2-presets.spec.ts --project=chromium-landscape` | **PASS — 4 of 4 passed** (34.6 s) |


---

## 7. Re-check (U2 round 3)

VERDICT: PASS (re-check) — 0 blockers, 0 majors, 0 minors, 1 nit

- **Date:** 2026-12-08 (UTC)
- **Commits re-checked:** `Kav-1n/u2-focusfix` at `b8c7360` (fix commit `a859879`, merged into `Kav-1n/fix-review` on top of `4cdba53` as `b0eee54`). Touches only `src/app/editor/tools/ui/ToolsOverlay.tsx`, `src/app/editor/tools/presets.test.tsx`, and `docs/notes/U2-focusfix.md`.
- **Prior finding status:**
  - **Major R2-1 (`f236723` pointer-opened Remove cancelled by `ContextMenu`'s own focus return):** **RESOLVED.** For `request.kind === 'remove'`, `requestPresetFocus` (`src/app/editor/tools/ui/ToolsOverlay.tsx:203-213`) reads `getOverlayStack().at(-1)?.returnFocusTo ?? null` at request time (while `ContextMenu` is still mounted) into `let menuReturnTo` and lets `target === menuReturnTo` pass `onFocusIn` once (`menuReturnTo = null`).

### Failure proofs on `f236723`

Restored `src/app/editor/tools/ui/ToolsOverlay.tsx` from `f236723` (`git restore --source=f236723 -- src/app/editor/tools/ui/ToolsOverlay.tsx`), ran `npx vitest run src/app/editor/tools/presets.test.tsx --maxWorkers=2`, and restored `HEAD`. Result: **3 failed | 15 passed (18)** (exit 1):

1. `hands focus to the replacement after a pointer-opened Remove with prior focus on slot 4 (R2-1)` (4 presets, prior focus on `slot(4)`):
   > `AssertionError: expected <body><div>…(1)</div></body> to be <button type="button" …(9)>…(1)</button> // Object.is equality` at `src/app/editor/tools/presets.test.tsx:1338:38`
2. `hands focus to the add slot after a pointer-opened Remove of the last preset with prior focus on Pen (R2-1)` (3 presets, prior focus on `Pen`):
   > `AssertionError: expected <button type="button" …(9)>…(2)</button> to be <button type="button" …(7)>…(1)</button> // Object.is equality` (`data-item-id="pen"` received instead of `data-item-id="preset3"`) at `src/app/editor/tools/presets.test.tsx:1352:38`
3. `lets the menu focus return pass only once; a later move elsewhere still cancels (R2-1)` (single-use allowance):
   > `AssertionError: expected +0 to be 1 // Object.is equality` at `src/app/editor/tools/presets.test.tsx:1364:33` (`expect(ctx.frames.length).toBe(1);`)

Restored `ToolsOverlay.tsx`: **18 passed (18)**.

### Mutants

1. **Mutant (a) — Never reset `menuReturnTo` after its first use (`ToolsOverlay.tsx:211`, removed `menuReturnTo = null;`):** **SURVIVED** (`18 passed (18)`).
   - *Why & whether it matters for users:* Right after `ContextMenu` unmounts and calls `returnFocusTo.focus()`, `document.activeElement` is already `menuReturnTo`, so focusing it again is a DOM no-op unless focus first moves to another allowed target (`document.body` via `.blur()`, `[role="menu"]`, or `slotEl` in `invokers`) and bounces back to `menuReturnTo` within `<10` frames; moving directly to any other control (like `slot(2).focus()` in `presets.test.tsx:1366`) cancels immediately regardless of the reset. **Does not harm users** because the shipped production code (`ToolsOverlay.tsx:211`) does reset `menuReturnTo = null`; logged below as **Nit R3-1** (test coverage only).
2. **Mutant (b) — Read `returnFocusTo` inside `onFocusIn` instead of at request time (`ToolsOverlay.tsx:203-213`):** **KILLED** (`3 failed | 15 passed (18)`).
   - Killed by all three R2-1 tests (`presets.test.tsx:1338:38`, `1352:38`, `1364:33`) because `src/ui/overlays/overlayStack.ts:30-35` filters the entry out of `stack` *before* calling `target.focus()`, so `getOverlayStack().at(-1)` is already `undefined` inside `onFocusIn`.
3. **Mutant (c) — Capture `returnFocusTo` for `save` requests too (`ToolsOverlay.tsx:203-204`, dropped `request.kind === 'remove' ? … : null`):** **SURVIVED** (`18 passed (18)`).
   - *Why & whether it matters for users:* `save` requests only arm `requestPresetFocus` when `fromBar === true` (`ctx.source === 'toolbar'` and `document.activeElement?.closest('[role="toolbar"]') !== null`, `ToolsOverlay.tsx:273, 385-389`), when in normal toolbar saves `overlayStack` is empty (`getOverlayStack().at(-1)` is `undefined`) unless a non-trapping popover remained mounted while keyboard focus was in `[role="toolbar"]`. **Does not harm users** because the shipped `request.kind === 'remove'` guard is already in place as defensive hygiene (covered under **Nit R3-1**).

### Check 4 — Full Remove (`pointer` & `Shift+F10`) and Save audit

- **Remove by `Shift+F10` (last, earlier, and only preset; prior focus is necessarily the removed slot `slot(k)`):** `returnFocusTo === slot(k)` matches `menuReturnTo` (`menuReturnTo` cleared to `null`) and `invokers = { slot(k) }`. Under both same-turn and deferred `ToolbarCapsule` commits, focus lands on replacement `preset1` (earlier) or add slot `preset3`/`preset1` (last/only), never `<body>` or a detached node, and any real move elsewhere cancels.
- **Remove by pointer (450 ms touch/Pencil long-press or right-click `contextmenu`; last, earlier, and only preset):**
  - *Prior focus on `document.body`:* `returnFocusTo` is `document.body`; line 208 ignores `body`; `tick()` focuses the replacement or add slot; any move to a live control cancels.
  - *Prior focus on `Pen`:* `menuReturnTo = penBtn` absorbs `ContextMenu`'s single `penBtn.focus()` return (`menuReturnTo = null`); `tick()` focuses replacement `preset1` (earlier) or add slot `preset3`/`preset1` (last/only); any subsequent move elsewhere cancels.
  - *Prior focus on another preset (`slot(m)`, `m !== k`):* Whether `slot(m)` stays mounted (e.g. `slot(2)` when removing `slot(3)`) or unmounts on commit (e.g. `slot(4)` with 4 presets or `slot(3)` with 3 presets when removing `slot(1)`), `menuReturnTo = slot(m)` absorbs `ContextMenu`'s single `slot(m).focus()` return (`menuReturnTo = null`). If `slot(m)` then unmounts on `ToolbarCapsule` commit, focus transiently hits `document.body` (allowed at line 208), and `tick()` focuses replacement `preset1` or the add slot — never `<body>` or a detached element. Any real move elsewhere cancels.
  - *Prior focus on the removed slot (`slot(k)`):* Identical to `Shift+F10`; ends on the replacement or add slot.
- **Save:** Unchanged (`request.kind === 'save'` sets `menuReturnTo = null` at `ToolsOverlay.tsx:203-204`).

### Findings (U2 round 3)

- **Blockers / Majors / Minors:** None.
- **Nit R3-1 — Unit test coverage for Mutants (a) and (c) (`src/app/editor/tools/presets.test.tsx:1359-1373`):** Optional follow-up for `KNOWN_ISSUES.md`: bounce `slot(1).focus()` → `slot(4).focus()` (or `penButton().focus()`) in the single-use test so Mutant (a) is killed directly, and optionally test a bar `save` while a non-trapping overlay is on `overlayStack` to pin down Mutant (c). Production behavior in `ToolsOverlay.tsx:203-213` is already right.

### Commands and results (Round 3)

| Command | Result |
| --- | --- |
| `git merge --no-ff --no-edit Kav-1n/u2-focusfix` (`b8c7360`) | Clean merge (`b0eee54`) |
| `f236723` restore of `ToolsOverlay.tsx` + `npx vitest run src/app/editor/tools/presets.test.tsx --maxWorkers=2` + restore | **3 failed \| 15 passed (18)** (exit 1); restored cleanly |
| Mutants `(a)`, `(b)`, `(c)` on `ToolsOverlay.tsx` + `presets.test.tsx` + restore after each | **`(b)` killed** (`3 failed \| 15 passed`); `(a)` and `(c)` survived (test-only Nit R3-1, no user impact); restored cleanly |
| `timeout 180 npx vitest run src/app/editor/tools --maxWorkers=2` | **3 files, 35 passed (35)** (4.43 s) |
| `timeout 300 npm run typecheck` | **PASS** — all 4 TypeScript projects passed |
| `timeout 1200 npm run lint` | **PASS** — exit 0, 0 warnings |
| `timeout 300 npm run build` & `timeout 120 npm run check:bundle` | **PASS** — Initial JS `186.5 KB` (`<= 200.0 KB`), Editor `167.0 KB` (`<= 250.0 KB`), Precache `5.80 MB` (`<= 12.00 MB`) |
| `timeout 120 node scripts/bundle-report.ts --base 4cdba53` | **Initial JS:** `186.5 KB -> 186.5 KB` (**`+0.00 KB` real**; `+0.24 KB` vs `e4d4b4d`); **Editor chunk:** `167.0 KB -> 167.0 KB` (**`+0.0 KB`**) |
| `timeout 300 npm run build:e2e` | **PASS** — built once after all mutations were restored (1.15 s) |
| `timeout 600 env E2E_PORT=5940 E2E_WORKERS=2 npx playwright test e2e/u2-presets.spec.ts --project=chromium-landscape` | **PASS — 4 of 4 passed** (20.2 s) |
| `timeout 600 env E2E_PORT=5940 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/u2-presets.spec.ts:57 --project=webkit-landscape --repeat-each=3` | **PASS — 3 of 3 passed** (1.1 m: 32.0 s, 31.6 s, 28.7 s) |
