# B2w — Storage boot and composition wiring

- **Agent/model:** Antigravity `gemini-4-carbon` (high). **Reviewer:** `claude-sonnet-5-5` (high), review file
  `reviews/B2w-review.md`.
- **Worktree:** new child branch `b2w-storage-wiring` of `Kav1n/feat-notenoughnotes-ipad-app`. **Date:** 2026-12-06
  (coordinator rulings applied 2026-12-07; wave-3a amendments 2026-12-07, see the end).
- **Depends on:** B2 and U1 merged (U1 itself after B0t). **Blocks:** B1b, B9, B11, B14 (all of wave 2).
- **PRD:** `SYNC-1` (launch half: reload persistence, persistence request); ARCH §8 rows Save status, Quota and
  Another tab.

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full,
including "Shared files several tasks extend" (en.ts blocks, `keys.ts`, `AppServices` owner blocks, e2e hooks).

## Goal
Turn B2's headless storage and U1's shell into a running app: the real boot opens IndexedDB, loads the device, seeds a
first run, builds the services every screen reads through `useServices()`, keeps the user's work safe when storage
fails (D7: the error is visible, writing continues, Export notebook works from memory) and proves `SYNC-1` end to end
on the real app, not the harness page. B2w adds no new storage behaviour: every rule lives in B2's API.

## Read (exact sections)
1. ARCH §2 rows `main.tsx`, `app/services/**`, `app/settings/**`; §4 lanes; §5 boot and composition (all of it, as
   amended 2026-12-07); §6.2 `ModelContext`; §7.6 (as amended 2026-12-07: sweep timing); §8 rows Save status, Quota,
   Another tab; §9 D1, D7, D8, E4; §12 wave 1.5.
2. B2.md Deliverables 1, 2, 4–7 and its B2w bullet in "Seams with parallel and later tasks". U1.md §1, §5 (status
   surfaces, `statusStore`), §10–§13 (App, splash, compose.ts, main.tsx), §14, and its B2w seam bullet.
3. ADR-0003 §5, §9 (device-only state), §10 (the `.nen` bullet, as amended 2026-12-07), §11.7; ADR-0006 §2 Rules
   table, §8 (`PlatformBridge`), §10 Settings ownership; ADR-0002 §1–§3; ADR-0007 §4–§5.
4. `docs/design/screens/08-sync-storage.md` §2 and §4; `ia.md` §4.2 rows S3, S4, S11, S14 and §8 keys `state.*`,
   `export.formatNen`, `library.recovered*`. PRD §5.11 `SYNC-1` and §7.2 (the Resilience criterion).
5. Scaffold: `src/main.tsx`, `src/vite-env.d.ts` (read only: U1's hooks interface), `e2e/support/{test.ts,README.md}`,
   `scripts/eslint-plugin-nen` folder table (`app`, `test`, `features/export` rows), `playwright.config.ts`,
   `scripts/port.ts`.

## Allowed paths
- `src/app/services/**` (new), `src/test/services.ts` (new), `e2e/b2w-boot.spec.ts`, `docs/notes/B2w.md`.
- The B2w seam lines in `src/main.tsx` (boot steps 1, 3, 4; the `store`/`device` boot members; the
  `ServicesProvider` around App; the e2e hook import) and `src/app/compose.ts` (steps 1, 2, 7, the `services`
  result and the owner seam lines of Deliverable 2), each marked `// B2w`.
- `.nen` writer: `src/features/export/nen/**` and a new thin `src/features/export/index.ts` exporting only
  `loadNenWriter` (§6).
- `src/ui/strings/en.ts`: B2w's marked block only, for `state.storageUnavailableTitle` and
  `state.storageUnavailableBody`, each with a `// src: <doc> §<section>` comment on the line above.
- **Not B2w's:** library UI and EmptyLibrary (B9); editor, engine, `app/editor/**`, composition step 3 (B1b); sync
  core (B11) and boot step 2, composition step 6, sign-in (B11w); service worker, pre-JS splash (B14); Settings UI
  and `loadSeed` content (B13); `src/storage/**`, `src/model/**`, `src/lib/**` (B2); the rest of `src/ui/**`,
  `src/app/status/**`, `App.tsx`, `src/vite-env.d.ts`, `e2eHooks.ts` (U1, B0). A bug found there goes in the note,
  never a silent fix.

## Deliverables

### 1. Boot steps 1, 3, 4 in `main.tsx` (ARCH §5, `main.tsx` steps 1–7)
- Step 1: `openLocalStore({ indexedDB?, onBlocked, onProblem })` (B2 accepts an injected `IDBFactory`; e2e builds
  pass the fault wrapper of §7). `onBlocked` and `store.onVersionChange` set the `anotherTab` slice (copy
  `state.anotherTabUpdated`, `state.anotherTabUpdatedBody`, action `state.reload` → `location.reload()`). The
  version-change callback first awaits `docStore.flush()` once services exist (B2 Deliverable 4 allows ≤ 1 s).
- Steps 3–4: `loadDevice(store, { clock: systemClock, ids: createIdFactory() })`; `loadSeed` stays absent until
  B13 adds it in its own marked line.
- Step 7 (ARCH §5): `const composition = await compose(…)` once per page load, outside React and under the splash;
  then mount `<App boot={{ store, device, bridge, pwa, onFirstRender }} composition={composition} />` inside
  `<ServicesProvider services={composition.services}>` inside StrictMode. `AppBoot` gains `store` and `device` (the
  `loadDevice` result). App never calls `compose()` (U1 §10).
- Boot failure: a non-retryable rejection of step 1 or 3 (no IndexedDB, `VersionError`, `SecurityError`) replaces
  the splash with a full-screen message and Reload. `VersionError` uses the another-tab keys; the rest use
  `state.storageUnavailableTitle` / `state.storageUnavailableBody`, added in B2w's block of `en.ts` (proposed copy,
  provenance `// src: docs/task-specs/B2w.md §1`; V1 folds them into `ia.md` §8). B2's retry loop for transient
  errors keeps the U1 splash; no doc gives a hang timeout, so B2w adds none (gap, note it).
- StrictMode-safe: boot and `compose()` run once per page load, outside React; `__nen.ready` still resolves from
  `onFirstRender`.

### 2. Composition steps 1, 2, 7 and `AppServices` (`src/app/services/`; ARCH §5, composition root)
- `createAppServices({ store, device, bridge, frames?, broadcast?, onProblem })` → `Promise<AppServices>`:
  step 1 `createScheduler({ clock, frames: createFrameSource() })`; step 2 `createOriginRegistry()`,
  `createDocBroadcast('nen-docs')`, `createDocStore({ store, scheduler, hlc, clock, broadcast, origins, onProblem })`,
  `createBlobStore({ store, clock })`; step 7 opens `lib` and `prefs` through `docStore.open` and builds
  `libraryOf`/`prefsOf` with the one `ModelContext` `{ origins, hlc, clock, ids, deviceId, isReadOnly }`
  (`isReadOnly` = `docStore.isReadOnly`). Step 7 and the device settings load finish before the router starts.
- `AppServices` (readonly members, exactly): `store`, `deviceId`, `clock`, `ids`, `hlc`, `scheduler`, `origins`,
  `docStore`, `blobStore`, `broadcast`, `model` (the `ModelContext`), `library: { doc, accessor }`,
  `prefs: { doc, accessor }`, `device` (§5), `session` (§4), `storageActions` (§3), `blobPins` (§4),
  `exportNotebook(id?)` (§6), `dispose()`. Doc types come from `DocStore` signatures (`app` may not import `yjs`,
  lint table `app` row).
- Owner blocks: the `AppServices` interface ends with commented, empty blocks for members later tasks add, each
  naming its owner: B1b `actions`, `tools`, `backgrounds`, `items`, `strokeFilters`, `extensions` (filled at
  composition step 3);
  B8 `audio`; B11w `auth`, `sync`; B12 `keymap`; B14 `idle` (the app's one shared idle gate). `compose.ts` gets the
  matching marked seam lines: B14 right after step 2 (`idle`) and after step 7 (binding its update controller), B1b
  at step 3 (after step 2), B8 and B11w at step 6 (after step 7), B12 at step 5, and B9's lazy
  `storageActions.register('emptyTrash', …)`.
- B11w block (B11w rulings): B2w writes exactly one member there, the optional, writable `canCollect?`, typed from
  B2's `runBlobGc` option (`Parameters<typeof runBlobGc>[0]['canCollect']`), in both `AppServices` and
  `TestServices`. B2w never assigns it; B11w assigns it in its step-6 seam line. `auth` and `sync` stay comments.
- `compose()` resolves to U1's `{ router, screens, announce, status, theme, dispose }` plus `services` (ARCH §5,
  as amended 2026-12-07); U1's `compose()` is already async.
- `ServicesProvider` and `useServices()` (throws outside the provider) in `src/app/services/context.tsx`; `main.tsx`
  wraps `<App>` in the provider (§1, step 7).
- `dispose()`: unsubscribe feeds and listeners → `await docStore.flush()` → close the broadcasts → `store.close()`;
  idempotent. `compose().dispose()` calls it last.

### 3. Status feeds, handlers and storage actions (ARCH §8; U1 §5 `statusStore`)
- `save` ← `docStore.status()` and `subscribe` (B2 escalates to `error` after 2 s; no second timer). Can't save
  shows `state.cantSaveTitle`, `state.cantSaveBody`, **Export notebook** (`state.exportFromMemory` → §6) and
  **Retry** (`state.retry` → `docStore.flush()`); writing stays possible and Export stays reachable.
- `storageFull` ← `onProblem({ code: 'storage.full' })` from LocalStore and DocStore → StorageFullSheet
  (`state.storageFullTitle`, `state.storageFullBody`; 08-sync-storage §4 item 2) with Export always.
- `storageActions.register(kind: 'emptyTrash' | 'removeModel', run: () => Promise<void>): Unsubscribe`. The sheet
  shows a button only for kinds registered at the time it opens; a second registration of a kind replaces the first,
  and the returned `Unsubscribe` removes only its own. B9 registers `emptyTrash` lazily from its compose seam line;
  B10 registers `removeModel`. B2w registers neither.
- `storageAlmostFull` ← `bridge.storageEstimate()` after first render and on each return to `visible`; shows
  `state.storageAlmostFull` with `{free}` = `formatBytes(quota − usage)` when free space is below
  `ALMOST_FULL_FREE_RATIO = 0.1` of quota (provisional constant; Q1 or V1 may tune it). A `null` estimate shows
  nothing.
- Other problem codes get no UI here (B9 and B11 map theirs); e2e builds record them in `__nen.services.problems`.
  Nothing calls `console.error` for an expected storage fault.

### 4. After first render, visibility and session (ARCH §5 "Per notebook", §7.6; A4x F12)
- In `onFirstRender`: `requestPersistence({ store, persist: bridge.persistStorage, clock })`, never awaited by
  rendering. Then, after the first `scheduler.quiet()`: `reconcilePurges(deps, { recoveredTitle: (title) =>
  t('library.recoveredNotebookTitle', { title }) })`, then `runBlobGc(...)` once per session. The GC call reads
  `services.canCollect` when it runs (not when `createAppServices` returns); absent means B2's default. Every GC
  run gets `pinned: () => blobPins.collect()` (B2's `RunBlobGcOptions.pinned`). First
  render never waits for either (APP-1; E4; ARCH §7.6 as amended 2026-12-07).
- `blobPins` (N5): `{ register(provider: () => Iterable<string> | Promise<Iterable<string>>): Unsubscribe;
  collect(): Promise<Set<string>> }`. `collect()` awaits every registered provider and returns the union of their
  hashes; the returned `Unsubscribe` removes only its own provider. B4 registers one for its device-local custom
  templates; B2w registers none.
- `bridge.onVisibility('hidden')` and the window `pagehide` event → `docStore.flush()` directly, not through the
  scheduler (ARCH §5 "Per notebook"). That `flush()` first runs the `DocStore.onBeforeFlush` callbacks (B2
  Amendment 7), so B5's pending typing stamp is part of it; B11w adds its push in its own seam line beside it.
- `session`: `currentNotebookId` (from `#/n/<id>` via the router's `subscribe`) and `lastNotebookId` (last opened
  in this tab this session), for Export.

### 5. Device-only settings store (`src/app/services/device/`; ADR-0003 §9, ADR-0006 §10)
- `DeviceSettings`: `get(key)` (sync, from memory), `set(key, value)`, `reset(key)` (deletes the row, ADR-0006
  §10), `subscribe(key, cb)`. All rows of the IDB `prefs` store load once in step 7; every value is validated on
  read (invalid or out of range → default, clamped to the ADR-0006 range); defaults are never written.
- `keys.ts` holds B2w's keys: `oneFingerMode` (`scroll` | `draw` | `nothing`, default `scroll`); the eight ADR-0006
  §2 Rules as `palm.contactSizePt`, `palm.penLockoutMs`, `palm.grazingMs`, `palm.penArrivalMs`,
  `palm.cancelShortMs`, `palm.cornerPt`, `palm.edgeGuardPt`, `palm.handoverMs` (defaults and ranges from the §2
  Rules table); `hoverPreview` (`true`); `edgeProtection` (`none` | `bottom` | `all`, `bottom`); `handedness`
  (`left` | `right`, `right`); `penSeen` (`false`).
- Below them, `keys.ts` has commented, empty owner blocks for B1b, B3, B3s, B4, B5, B8, B9, B10, B12, B13 and B14,
  each saying what will go there where known: B9 `library.view`, `library.sort`, `library.sidebarCollapsed`,
  `library.recents` (max 50) and `library.recoveredDismissed`; B1b `editor.lastView`; B3 `tools.state` and
  `toolbar.puckCorner` (`'auto' | PuckCorner`, default `'auto'`); B3s `selection.lassoFilters` (default all true);
  B4 `pages.navigatorTab` and `pages.customTemplates`; B5 none yet; B12 `palm.fingerDrawTipShown` (`false`) and
  `diagnostics.hud` (`false`); B14 `pwa.installDismissed` and `pwa.installRemindAfter`. B2w writes no key into
  them; later tasks add keys only inside their block.
- `set` updates memory and subscribers first, then one `strict` `prefs` transaction; a failure goes to `onProblem`
  and the value stays in memory. Cross-tab: changes post `{ key }` on a `nen-device` channel built on B2's broadcast
  abstraction (the injectable `{ post, subscribe, close }` shape of `createDocBroadcast`, so tests pass
  `memoryBroadcast`), and other tabs re-read that row. If B2's validator accepts only doc messages, B2w wraps a
  `BroadcastChannel` in the same shape inside `device/` and notes it. Persistence status stays in `meta` (B2's
  `requestPersistence`).

### 6. Export notebook from memory and the `.nen` writer (D7; ADR-0003 §10 as amended 2026-12-07)
- Which notebook: `session.currentNotebookId` (the current route's), else `lastNotebookId` (last opened in this
  tab), else the most recently modified `lib` notebook; with no notebook at all the action is not offered.
- Contents: the `nb:` doc and every `pg:` doc of its `pages` (trashed too) via `docStore.exportState` (a loaded doc
  never touches IndexedDB; B2 Deliverable 5), and every registered asset via `blobStore.get`. Because LocalStore
  retries forever, each IndexedDB-backed read races a 2 s timeout (ARCH §8's 2 s); a missed doc or blob is left out
  and listed in the manifest's `omitted` array.
- `loadNenWriter()` → `writeNen({ entry, docs, blobs, appVersion, exportedAt })` → `Blob`, a ZIP built with `fflate`
  (allowed only in `features/export` and `workers`): `manifest.json` with `format: 'nen'`, `version: 1`, app
  version, `exportedAt`, the notebook entry, the doc list, the blob list with SHA-256 and sizes, `totalBytes` (the
  total uncompressed size import checks, ADR-0003 §10) and `omitted`; `docs/<docId>.ybin`; `blobs/<sha256>`. The
  index loads the writer with `import()`, so `fflate` stays out of the Library's initial chunk (≤ 200 KB gz). B7
  extends it.
- Saved through `bridge.saveFile(blob, '<title>.nen')`, with the title made filename-safe and
  `NotEnoughNotes-<yyyy-mm-dd>.nen` when it is empty (no catalog key exists; note it).

### 7. Test seams
- `src/test/services.ts`: `createTestServices(opts?)` → `{ services, dispose }` over fake-indexeddb, `fakeClock`,
  `manualFrames`, `memoryBroadcast` and an in-memory `DeviceSettings`, with B2's same calls. Lint forbids
  `src/test` → `app`, so it returns a structural `TestServices` type, and an app-side test asserts that
  `TestServices` and `AppServices` are mutually assignable. No lint change. `TestServices` carries the same
  commented owner blocks as `AppServices`; each owner fills both (a real implementation from a non-`app` folder, or
  a structural fake in `src/test/` when the implementation lives in `app`), so the assignability test stays green.
- `window.__nen.services` in e2e builds only: a `declare global` augmentation of U1's hooks interface in
  `src/app/services/e2e.ts`, loaded by a dynamic import when `import.meta.env.MODE === 'e2e'` (nobody edits
  `src/vite-env.d.ts` after U1). Members: `services`, `seedNotebook({ pages, strokesPerPage })` → ids, `snapshot()`
  → notebook, page and stroke ids read through the accessors, `failNextTx(name, count?)` over its own `IDBFactory`
  wrapper passed to step 1 as `indexedDB`, `clearFaults()`, `persistence()`, `problems`.

## Seams with parallel and later tasks
- **U1 (merged):** B2w only feeds `statusStore`, passes callbacks and wraps App; components and copy stay U1's.
- **B1b:** composition step 3 after step 2, filling its `AppServices` owner block (`actions`, `tools`,
  `backgrounds`, `items`, `strokeFilters`, `extensions`); opens notebook and page docs through `services.docStore`;
  reads palm and `edgeProtection` keys from `services.device`; adds `editor.lastView` in its `keys.ts` block; never
  opens its own `LocalStore`.
- **B3, B3s, B4, B5, B12 (wave 3a):** add their device keys only in their `keys.ts` blocks (§5). B4 registers its
  `blobPins` provider at composition step 4. B5 registers `docStore.onBeforeFlush` per engine for its typing stamp.
- **B9:** reads `library` and `session`; registers `emptyTrash` through `storageActions` from its compose seam line;
  adds its `library.*` keys in its `keys.ts` block; owns `markPurged` → `flush` → `purgeLocal`.
- **B11 / B11w:** B11 is headless over `AppServices` types; B11w adds boot step 2 between steps 1 and 3, composition
  step 6 (`auth`, `sync` owner block), push on hide, and assigns `services.canCollect` in its step-6 seam. B11's
  engine runs `reconcilePurges` after each pull (B11 Deliverable 9); B11w adds none.
- **B13:** `loadSeed` in boot steps 3–4; Settings over `DeviceSettings` and `requestPersistence` (`SET-2`).
- **B14:** boot step 6 (service worker) and its update flow; fills the `idle` owner blocks of `AppServices` and
  `TestServices` from its compose seam line right after step 2, binds its update controller after step 7, and adds
  `pwa.installDismissed` and `pwa.installRemindAfter` in its `keys.ts` block. **B7:** extends
  `features/export/index.ts`.
- **B8:** `audio` owner block. **B10:** registers `removeModel`. **B12:** `keymap` owner block.
  **Q3:** may reuse `createTestServices`.

## Tests
- **Unit (Vitest, `createTestServices` and FakeBridge):** boot order and failure paths (no IndexedDB, `VersionError`
  → the right screen); `AppServices` members exactly; StrictMode double mount builds services and runs `compose()`
  once; `dispose` order; every feed (save, Can't save with both actions, storage full sheet, almost full with a `null`
  and a fake estimate on both sides of 0.1, another tab from `onBlocked` and `onVersionChange`); `storageActions`
  with zero, one and two registered kinds (buttons match, unsubscribe removes only its own); Retry calls `flush`;
  flush on `hidden` and on `pagehide`; `requestPersistence` only after first render; `reconcilePurges` then
  `runBlobGc` only after first render and `quiet()`; `blobPins` (zero, one and two providers, a sync and an async
  provider, union of hashes, unsubscribe removes only its own; every GC run receives `pinned` and a pinned hash is
  never collected); `DeviceSettings` validation, clamping, reset, no default writes, cross-tab re-read over
  `memoryBroadcast`; `keys.ts` has the eleven owner blocks; export target order; the `TestServices` assignability
  test;
  `runBlobGc` gets B2's default when `services.canCollect` is absent and the assigned function when it is set before
  the GC runs.
- **Invariants:** `D1` the save slice is never `saved` before the `ops` commit; `D7` with every transaction failing,
  Export still yields a `.nen` holding the unsaved strokes, and a stroke written meanwhile is in memory; `D8` boot
  reconcile purges only through B2's `reconcilePurges`; `E4` boot's background work waits for `quiet()`.
- **`.nen` writer (`src/features/export/nen/*.test.ts`):** round trip through `fflate` unzip and `Y.applyUpdateV2`;
  manifest fields (`version: 1`, hashes, sizes, `totalBytes`, `omitted`); entry paths only the three ADR-0003 §10
  forms.
- **E2E `e2e/b2w-boot.spec.ts`** (`test`/`expect` from `e2e/support/test.ts`, untagged so the three full-suite
  projects run it, port from `scripts/port.ts`): `[SYNC-1]` `seedNotebook` → reload → `snapshot()` identical;
  `[SYNC-1]` two tabs of one context converge on a stroke written in either; `[SYNC-1]` `persistence()` is written
  after `__nen.ready`; another-tab banner with Reload after a second page opens `notenoughnotes` at a higher version
  (no reload afterwards); `[SYNC-1]` `failNextTx('UnknownError', many)` → Can't save after 2 s, Export downloads a
  `.nen`, `clearFaults()` → banner clears → reload keeps every stroke (expected errors via `errorGuard`); axe light
  and dark on the Can't save and boot failure states. B2's `e2e/storage.spec.ts` drives the harness page; this spec
  drives the real app boot, so both stay.
- Coverage meets the `src/app/**` threshold (60 % lines, 50 % branches); `src/test/**` and `main.tsx` are excluded.

## Out of scope
New storage behaviour or B2 API changes; status components and copy changes beyond the two proposed keys; Settings
UI; sign-in, sync and the purge sweep after pulls; `.nen` and `.nenbackup` import; the library and editor; service
worker and pre-JS splash.

## Acceptance checklist
1. Boot runs ARCH §5 steps 1, 3, 4 and composition steps 1, 2, 7 exactly, with owner-marked seams for 2, 3, 5, 6
   and B14's two `compose.ts` lines (§2).
2. `compose()` runs once per page load outside React; App receives `composition` and never calls it; App sits inside
   `ServicesProvider`.
3. `AppServices` has exactly the §2 members plus the commented owner blocks and B11w's pre-declared `canCollect?`;
   `useServices()` works in every screen; one `ModelContext` per app.
4. Can't save, Storage full, Storage almost full and Another tab show from real storage events with catalog copy;
   Export notebook and Retry work while IndexedDB fails (D7); the sheet shows only registered storage actions.
5. Persistence request, `reconcilePurges` and `runBlobGc` never delay first render; flush runs on every `hidden` and
   `pagehide`; every GC run receives `pinned: () => blobPins.collect()`.
6. `DeviceSettings` holds the §5 keys, validated, never writing defaults; `keys.ts` has the eleven owner blocks.
7. `fflate` is absent from the initial chunk (`check:bundle`); `__nen.services` is absent from `dist/`
   (`check:dist`); `app` imports no `yjs`; lint, typecheck, unit, coverage and E2E green on all three projects.
8. No new dependencies; `package.json` and lockfile unchanged; no file outside Allowed paths changed; `en.ts`
   changed only inside B2w's block, each key with its `// src:` comment.

## Hand-off extras
- The `AppServices` and `DeviceSettings` key tables with types and defaults; the seam lines and owner blocks left for
  B1b, B3, B3s, B4, B5, B8, B9, B10, B11w, B12, B13, B14 and B7; the two added catalog keys with their provenance.
- Whether `nen-device` reused `createDocBroadcast` directly or a same-shape wrapper (§5), and why.
- Time to `__nen.ready` before and after B2w (B0/U1 baseline vs now) and the initial JS gz.
- Screenshots in `.shots/B2w/` (`SHOTS=1`, `NEN_TASK=B2w`): Can't save, Storage full sheet, Another tab, boot
  failure, each light and dark, portrait and landscape.

## Coordinator rulings (2026-12-07)
1. `compose()` is async and resolves to U1's composition plus `services`; main.tsx awaits it once per page load
   outside React; App receives it as `composition` and never calls it; B2w wraps App in `ServicesProvider`.
2. `src/test/services.ts` returns a structural `TestServices` type, checked by an app-side mutual-assignability test;
   no lint change.
3. The `.nen` writer lives in `src/features/export/nen/**` behind a lazy `loadNenWriter` in a thin
   `src/features/export/index.ts`; manifest `version: 1`, `totalBytes`, `omitted` (ADR-0003 §10 amended).
4. Export target order (current route, last opened in this tab, most recently modified); `ALMOST_FULL_FREE_RATIO =
   0.1` (provisional); the 2 s read-timeout race; the two `state.storageUnavailable*` keys in B2w's `en.ts` block;
   `nen-device` on B2's broadcast abstraction; `AppBoot` gains `store` and `device`.
5. `reconcilePurges`, then `runBlobGc`, run after the first render and the first `scheduler.quiet()` (ARCH §7.6).
6. `keys.ts` and `AppServices` carry commented owner blocks for later tasks, with matching compose seam lines.
7. `storageActions.register(kind, run)` replaces optional sheet callbacks; buttons only for registered kinds.
8. Every `window.__nen.*` hook is a `declare global` augmentation in the owner's own file, e2e builds only.
9. B2's `openLocalStore` accepts an injected `indexedDB` factory, so the `failNextTx` wrapper goes through it.
10. (B14 rulings) `AppServices` and `TestServices` get a B14 `idle` owner block (the one shared idle gate);
    `compose.ts` gets B14's seam lines after steps 2 and 7; owners fill both owner blocks (ARCH §5 amended).
11. (Wave-3a rulings) B1b's owner block also holds `strokeFilters`, the fourth engine registry (ARCH §6.5 amended).
12. 2026-12-07 (wave-3a amendments, N5, B2 Amendment 7, T1, S1, J13, J14, N11): `blobPins`, flush on `pagehide`
    through `onBeforeFlush`, the B1b `extensions` member and the B3, B3s, B4, B5 and B12 `keys.ts` blocks.

## Wave-1 names used
- B2 Deliverable 1: `createScheduler`, `createFrameSource`, `quiet`, `systemClock`, `createIdFactory`. Deliverable 2:
  `createOriginRegistry`, `libraryOf`, `prefsOf`, `ModelContext`. Deliverable 4: `openLocalStore` (with
  `indexedDB?`), `StoreClosedError`, `onVersionChange`. Deliverable 5: `createDocStore`, `exportState`, `status`,
  `flush`, `isReadOnly`, `createDocBroadcast`, and as amended `onBeforeFlush` (Amendment 7). Deliverable 6:
  `loadDevice`, `requestPersistence`, `createBlobStore`, `runBlobGc` (`RunBlobGcOptions.pinned`). Deliverable 7:
  `reconcilePurges`. Deliverable 8 and Tests: `src/test/data/*` (`memoryBroadcast`,
  `fakeClock`, `manualFrames`) and `__nen.storage`.
- U1 §10: `App({ boot, composition })`, `AppBoot`, `onFirstRender`. U1 §5: `statusStore` slices `save`,
  `storageFull`, `anotherTab`, `storageAlmostFull`; StorageFullSheet. U1 §12: the `compose()` result. U1 §1: `t`,
  `formatBytes`. U1 §9: router `subscribe`. U1 §13: the `window.__nen` hooks interface. ADR-0006 §8:
  `PlatformBridge` `onVisibility`, `persistStorage`, `storageEstimate`, `saveFile`.

## Coordinator amendments (2026-12-07, B11w rulings)
1. In the B11w owner block of `AppServices` and `TestServices`, B2w writes exactly one member: `canCollect?`, typed
   from B2's `runBlobGc` option. B11w assigns it in its step-6 seam (§2).
2. The GC call reads `services.canCollect` when it runs; absent means B2's default (§4, with a unit test).
3. Seams: B11's engine runs `reconcilePurges` after each pull (B11 Deliverable 9); B11w adds none, and it assigns
   `services.canCollect` in its step-6 seam.

## Coordinator amendments (2026-12-07, wave-3a)
1. N5: `AppServices` and `TestServices` gain `blobPins { register(provider): Unsubscribe; collect():
   Promise<Set<string>> }`; every GC run gets `pinned: () => blobPins.collect()` (§2, §4, Tests).
2. B2 Amendment 7: `docStore.flush()` runs on `hidden` and on `pagehide`, and runs the `onBeforeFlush` callbacks
   first (§4).
3. T1: B1b's `AppServices` owner block also lists `extensions` (§2, Seams).
4. S1, B3-4, B3s-8, N11, J13, J14: `keys.ts` gains empty owner blocks for B3 (`tools.state`,
   `toolbar.puckCorner`), B3s (`selection.lassoFilters`), B4 (`pages.navigatorTab`, `pages.customTemplates`) and B5,
   and the B12 block names `palm.fingerDrawTipShown` and `diagnostics.hud`; eleven blocks in all (§5, Tests,
   Acceptance). B12's `keymap` block is unchanged.

## Coordinator amendments (2026-12-07, B2 review and B2w questions)
1. Export availability (§3, §6): `handlers.onExportNotebook` is set only while §6's target resolution finds a
   notebook, and it is re-evaluated when the session or the `lib` doc changes. With no target it is omitted, on
   both surfaces. "With Export always" (§3) means a full or failing store never hides Export. A click resolves the
   target again with the same function.
2. `App.tsx` (Allowed paths): B2w replaces U1's `// Seam [B2w]` comment in `AppBoot` with `readonly store?:
   LocalStore; readonly device?: DeviceInfo;` (B2's `loadDevice` result type; type-only imports), marked `// B2w`.
   It makes no other change to `App.tsx` and uses no module augmentation.
3. From `reviews/B2-fix.md`, landing with the fixed B2: a new problem `{ code: 'storage.writeFailed'; docIds;
   error? }`, recorded like the other codes and shown nowhere (the save status drives Can't save), so keep a
   default branch; `applyRemote` resolves after its commit; `destroy()` commits what is queued without waiting
   (`dispose()` still awaits `flush()` first); `purgeLocal` may throw `DocInUseError` after a sibling tab's write.
