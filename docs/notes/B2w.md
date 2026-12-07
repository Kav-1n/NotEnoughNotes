# B2w — Storage boot and composition wiring (hand-off note)

- **Task:** `B2w` (`docs/task-specs/B2w.md`)
- **Branch:** `Kav1n/b2w-storage-wiring`
- **Date:** 2026-12-07

## Outcome

Wired B2's headless model/storage layer (`LocalStore`, `loadDevice`, `DocStore`, `BlobStore`, `DocBroadcast`, `requestPersistence`, `reconcilePurges`, `runBlobGc`) into U1's application shell:

1. **Boot (`src/main.tsx`, `src/app/services/boot.tsx`, `src/app/services/BootFailureScreen.tsx`):** executes ARCH §5 step 1 (`openLocalStore`), binds `onBlocked` and pre-close `onVersionChange` (`await docStore.flush()` → `anotherTab`), executes steps 3–4 (`loadDevice` without `loadSeed`, left as `// Seam [B13]: loadSeed`), awaits `compose()` once per page load outside React, wraps `<App />` in `<ServicesProvider>`, and replaces cold-boot `<Splash />` with `<BootFailureScreen />` + `Reload` on non-retryable storage errors (`StorageUnavailableError`, `SecurityError`, `VersionError`).
2. **Composition & `AppServices` (`src/app/compose.ts`, `src/app/services/*`):** stages composition steps 1 (`scheduler`), 2 (`origins`, `nen-docs` `DocBroadcast`, `docStore`, `blobStore`, single `ModelContext`, `blobPins`), and 7 (`docStore.open('lib')`, `docStore.open('prefs')`, `openDeviceSettings`), with owner-marked seams for `B14`, `B1b`, `B4..B10`, `B12`, `B8`, `B11w`, and `B9`. `dispose()` unsubscribes listeners, awaits `docStore.flush()`, releases/destroys `docStore`, closes both broadcasts, and closes `LocalStore`.
3. **Status feeds & `storageActions` (`src/app/services/statusFeeds.ts`, `src/app/services/storageActions.ts`):** feeds `statusStore` slices `save` (`DocStore.status()` directly with no second timer), `storageFull` (`onProblem({ code: 'storage.full' })`), `storageAlmostFull` (`freeBytes / quota < ALMOST_FULL_FREE_RATIO` where `ALMOST_FULL_FREE_RATIO = 0.1`, checked after first render and on `visible`), and `anotherTab` (`onBlocked` and `onVersionChange`). Dynamically sets `handlers.onExportNotebook` whenever `resolveExportTarget` finds a notebook and omits it when the library has none. Exposes `storageActions.register(kind, run)` for `'emptyTrash'` and `'removeModel'`.
4. **Post-first-render lifecycle (`src/app/services/createAppServices.ts`, `src/app/services/blobPins.ts`, `src/app/services/session.ts`):** calls `requestPersistence` immediately on `onFirstRender` without blocking paint; awaits `scheduler.quiet()` once per session before running `reconcilePurges` then `runBlobGc` (reading `services.canCollect` at run time and passing `pinned: () => blobPins.collect()`); flushes `docStore.flush()` directly on both `hidden` and `pagehide` (running `onBeforeFlush` callbacks first); tracks `session.currentNotebookId` and `session.lastNotebookId` from router changes.
5. **Device-only settings (`src/app/services/device/*`):** typed `DeviceSettingsStore` over the IDB `prefs` object store and `nen-device` broadcast channel, holding the 13 B2w keys with ADR-0006 `[min, max]` clamping on read, never writing defaults, and carrying the 11 empty per-task owner blocks.
6. **Export notebook from memory & lazy `.nen` writer (`src/app/services/exportNotebook.ts`, `src/features/export/*`):** `exportNotebook(id?)` reads open docs from memory (`docStore.exportState`), races unloaded page/blob reads against a 2 s clock timeout (`omitted` manifest list), dynamically loads `writeNen` via `loadNenWriter()`, and saves via `bridge.saveFile`.
7. **Test seams (`src/test/services.ts`, `src/app/services/e2e.ts`):** structural `TestServices` + `createTestServices` verified by mutual-assignability assertions against `AppServices`, plus E2E-only `window.__nen.services` (`seedNotebook`, `snapshot`, `failNextTx`, `clearFaults`, `persistence`, `problems`) absent from production `dist/`.

## Files Changed

### Created
- `src/app/services/BootFailureScreen.module.css`
- `src/app/services/BootFailureScreen.tsx`
- `src/app/services/blobPins.ts`
- `src/app/services/boot.tsx`
- `src/app/services/context.tsx`
- `src/app/services/createAppServices.ts`
- `src/app/services/device/broadcast.ts`
- `src/app/services/device/device.test.ts`
- `src/app/services/device/index.ts`
- `src/app/services/device/keys.ts`
- `src/app/services/device/store.ts`
- `src/app/services/e2e.ts`
- `src/app/services/exportNotebook.ts`
- `src/app/services/fallbackLocalStore.ts`
- `src/app/services/index.ts`
- `src/app/services/invariants.test.ts`
- `src/app/services/services.test.tsx`
- `src/app/services/session.ts`
- `src/app/services/statusFeeds.ts`
- `src/app/services/storageActions.ts`
- `src/app/services/types.ts`
- `src/features/export/index.ts`
- `src/features/export/nen/nen.test.ts`
- `src/features/export/nen/types.ts`
- `src/features/export/nen/writer.ts`
- `src/test/services.ts`
- `e2e/b2w-boot.spec.ts`
- `docs/notes/B2w.md`

### Modified (marked `// B2w` / `// region B2w` seams only)
- `src/main.tsx` — boot steps 1, 3–4, `<BootFailureScreen />`, E2E services hook, `<ServicesProvider>`, `notifyServicesFirstRender`
- `src/app/compose.ts` — composition steps 1, 2, 7, `services`, `bindRouter`, `dispose`, and wave-2/3 seam comments
- `src/app/App.tsx` — replaced `// Seam [B2w]` in `AppBoot` with `readonly store?: LocalStore; readonly device?: DeviceInfo;` (`type`-only imports from `@/storage`)
- `src/ui/strings/en.ts` — added `state.storageUnavailableTitle` and `state.storageUnavailableBody` inside `// region B2w`

`package.json`, `package-lock.json`, and `src/vite-env.d.ts` are untouched.

## Exported Names & Contract Tables

### Wave-2 Imports Summary
- From `@/app/services`: `AppServices`, `ServicesProvider`, `useServices`, `ALMOST_FULL_FREE_RATIO`, `EXPORT_READ_TIMEOUT_MS`, `formatNenFileName`, `resolveExportTarget`, `exportNotebookFromMemory`, `createBlobPins`, `BlobPins`, `BlobPinProvider`, `StorageActions`, `StorageActionKind`, `AppSession`, `DeviceSettingsStore`, `DeviceSettingKey`, `DeviceSettingValue`, `DeviceSettingValueMap`, `DEVICE_KEY_SPECS`, `PALM_KEY_RANGES`, `openDeviceSettings`, `createDeviceBroadcast`
- From `@/app/services/device`: `openDeviceSettings`, `createDeviceBroadcast`, `DEVICE_KEY_SPECS`, `PALM_KEY_RANGES`, `DeviceSettingsStore`, `DeviceSettingKey`, `DeviceSettingValue`, `DeviceSettingValueMap`, `OneFingerMode`, `EdgeProtectionMode`, `Handedness`
- From `@/features/export`: `loadNenWriter` (only runtime export) + types `WriteNenFn`, `WriteNenInput`, `NenManifest`, `NenDocInput`, `NenBlobInput`, `NenOmittedEntry`
- From `@/test/services`: `createTestServices`, `TestServices`, `TestServicesHandle`, `CreateTestServicesOptions`, `inspectDecodedNenDoc`, `unzipNenForTest`
- **Renames from U1's seam comments:** U1's `AppBoot` comment wrote `DeviceIdentity`; B2's exported return type from `loadDevice` is `DeviceInfo` (`src/storage/boot.ts`), so `AppBoot.device` and `ComposeInput.device` use `DeviceInfo` per Coordinator ruling #2. No other renames.

### `AppServices` Members (`src/app/services/types.ts`)

| Member | Type | Notes |
|---|---|---|
| `store` | `LocalStore` | Opened IndexedDB `notenoughnotes` handle |
| `deviceId` | `string` | Persistent device identifier from `loadDevice` |
| `clock` | `Clock` | Shared wall/monotonic/timer clock (`systemClock` in prod) |
| `ids` | `IdFactory` | Shared ID generator (`createIdFactory()`) |
| `hlc` | `Hlc` | Device HLC instance from `loadDevice` |
| `scheduler` | `Scheduler` | Ink-first cooperative frame scheduler (step 1) |
| `origins` | `OriginRegistry` | Yjs transaction origin registry (step 2) |
| `docStore` | `DocStore` | Open-doc cache, `ops` persistence, compaction (step 2) |
| `blobStore` | `BlobStore` | Content-addressed SHA-256 blob store (step 2) |
| `broadcast` | `DocBroadcast` | Cross-tab `nen-docs` channel (step 2) |
| `model` | `ModelContext` | Single app-wide `ModelContext` shared by all accessors |
| `library` | `{ readonly doc: ManagedDoc; readonly accessor: LibraryAccessor }` | Retained `lib` doc + `libraryOf(doc, model)` (step 7) |
| `prefs` | `{ readonly doc: ManagedDoc; readonly accessor: PrefsAccessor }` | Retained `prefs` doc + `prefsOf(doc, model)` (step 7) |
| `device` | `DeviceSettingsStore` | Device-only settings over IDB `prefs` + `nen-device` (step 7) |
| `session` | `AppSession` | `{ currentNotebookId, lastNotebookId, subscribe }` |
| `storageActions` | `StorageActions` | `{ register(kind: 'emptyTrash' \| 'removeModel', run) }` |
| `blobPins` | `BlobPins` | `{ register(provider): Unsubscribe; collect(): Promise<Set<string>> }` |
| `exportNotebook` | `(id?: string) => Promise<void>` | Exports notebook from memory to `.nen` via `bridge.saveFile` |
| `dispose` | `() => Promise<void>` | Unsubscribes → awaits `docStore.flush()` → closes broadcasts → closes `store` |
| `canCollect?` *(B11w block)* | `Parameters<typeof runBlobGc>[0]['canCollect']` | Optional writable property inside `// region B11w`; unassigned in B2w |

### `DeviceSettings` Keys (`src/app/services/device/keys.ts`)

| Key | Type | Default | Range / Allowed Values | Source |
|---|---|---|---|---|
| `oneFingerMode` | `'scroll' \| 'draw' \| 'nothing'` | `'scroll'` | `'scroll'`, `'draw'`, `'nothing'` | ADR-0006 §2, §10 |
| `palm.contactSizePt` | `number` | `40` | `[32, 56]` (clamped) | ADR-0006 §2 |
| `palm.penLockoutMs` | `number` | `300` | `[100, 600]` (clamped) | ADR-0006 §2 |
| `palm.grazingMs` | `number` | `50` | `[0, 120]` (clamped) | ADR-0006 §2 |
| `palm.penArrivalMs` | `number` | `750` | `[300, 1500]` (clamped) | ADR-0006 §2 |
| `palm.cancelShortMs` | `number` | `80` | `[40, 200]` (clamped) | ADR-0006 §2 |
| `palm.cornerPt` | `number` | `48` | `[24, 96]` (clamped) | ADR-0006 §2 |
| `palm.edgeGuardPt` | `number` | `24` | `[16, 32]` (clamped) | ADR-0006 §2 |
| `palm.handoverMs` | `number` | `250` | `[150, 400]` (clamped) | ADR-0006 §2 |
| `hoverPreview` | `boolean` | `true` | `boolean` | ADR-0006 §10 |
| `edgeProtection` | `'none' \| 'bottom' \| 'all'` | `'bottom'` | `'none'`, `'bottom'`, `'all'` | ADR-0006 §6, §10 |
| `handedness` | `'left' \| 'right'` | `'right'` | `'left'`, `'right'` | ADR-0006 §10 |
| `penSeen` | `boolean` | `false` | `boolean` | ADR-0006 §2 |

### Seam Lines & Owner Blocks Left for Wave 2 / Wave 3 Tasks

| Task | Seam / Owner Block Locations |
|---|---|
| `B1b` | `src/app/services/types.ts` & `src/test/services.ts` (`// region B1b`: `actions, tools, backgrounds, items, strokeFilters, extensions`); `src/app/compose.ts:103` (`Seam [B1b]: step 3`); `src/app/services/device/keys.ts` (`// region B1b`: `editor.lastView`) |
| `B3` | `src/app/services/device/keys.ts` & `src/test/services.ts` (`// region B3`: `tools.state, toolbar.puckCorner`); `src/app/compose.ts:104` (`Seam [B4..B10]: step 4`) |
| `B3s` | `src/app/services/device/keys.ts` & `src/test/services.ts` (`// region B3s`: `selection.lassoFilters`) |
| `B4` | `src/app/services/device/keys.ts` & `src/test/services.ts` (`// region B4`: `pages.navigatorTab, pages.customTemplates`); `src/app/compose.ts:104` (`servicesFoundation.blobPins.register(...)`) |
| `B5` | `src/app/services/device/keys.ts` & `src/test/services.ts` (`// region B5`: empty) |
| `B7` | `src/features/export/index.ts` (adds full export modal, PDF/PNG/SVG exporters, `.nenbackup` writer, and importers alongside `loadNenWriter`) |
| `B8` | `src/app/services/types.ts` & `src/test/services.ts` (`// region B8`: `audio`); `src/app/compose.ts:112` (`Seam [B8]: step 6`); `src/app/services/device/keys.ts` (`// region B8`) |
| `B9` | `src/app/compose.ts:114` (`Seam [B9]: registerScreen('library', ...), router.setFolderParentLookup(...), and lazy services.storageActions.register('emptyTrash', ...)`); `src/app/services/device/keys.ts` (`// region B9`: `library.view, library.sort, library.sidebarCollapsed, library.recents, library.recoveredDismissed`) |
| `B10` | `src/app/compose.ts:104` (`services.storageActions.register('removeModel', ...)`); `src/app/services/device/keys.ts` (`// region B10`) |
| `B11w` | `src/main.tsx:88` (`Boot step 2 [B11w]: await completeAuthRedirect(localStore)`); `src/app/App.tsx:29` (`Seam [B11w]: readonly sync?`); `src/app/services/types.ts` & `src/test/services.ts` (`// region B11w`: `auth, sync` comments + pre-declared `canCollect?`); `src/app/compose.ts:113` (`Seam [B11w]: step 6 — AuthProvider + SyncEngine, services.canCollect = createCanCollect(services.store), pushOnHide, sync slot fills`) |
| `B12` | `src/app/services/types.ts` & `src/test/services.ts` (`// region B12`: `keymap`); `src/app/compose.ts:105` (`Seam [B12]: step 5`); `src/app/services/device/keys.ts` (`// region B12`: `palm.fingerDrawTipShown, diagnostics.hud`) |
| `B13` | `src/main.tsx:95` (`Seam [B13]: loadSeed` in `createBootLoadDeviceOptions`); `src/app/services/device/keys.ts` (`// region B13`) |
| `B14` | `src/app/services/types.ts` & `src/test/services.ts` (`// region B14`: `idle`); `src/app/compose.ts:102` (`Seam [B14]: right after step 2`) and `src/app/compose.ts:111` (`Seam [B14]: after step 7`); `src/app/services/device/keys.ts` (`// region B14`: `pwa.installDismissed, pwa.installRemindAfter`) |

## String Keys Added (`src/ui/strings/en.ts`)

Inside `// region B2w` (`src/ui/strings/en.ts:521-527`):
```ts
  // region B2w
  // src: docs/task-specs/B2w.md §1
  'state.storageUnavailableTitle': "NotEnoughNotes can't open local storage",
  // src: docs/task-specs/B2w.md §1
  'state.storageUnavailableBody':
    'Browser storage is blocked or unavailable in this window. Turn off Private Browsing or check browser settings, then reload.',
  // endregion B2w
```

## Bundle & Cold-Boot (`window.__nen.ready`) Measurements

| Metric | Pre-B2w Baseline | After B2w | Budget / Check |
|---|---|---|---|
| Initial JS (library entry, gzip) | `98.8 KB` (U1) / `99.0 KB` (B2+U1 merge) | **`153.6 KB`** | `<= 200.0 KB` (**PASS**) |
| Lazy `.nen` writer chunk (`dist/assets/writer-*.js`, gzip) | — | **`5.22 KB`** (`10.48 KB` raw) | Absent from initial Library chunk (**PASS**) |
| Precache raw total | `4.15 MB` (213 files) | **`4.35 MB`** (215 files) | `<= 12.00 MB` (**PASS**) |
| `__nen.services` / `failNextTx` / `seedNotebook` in `dist/` | `0` | **`0`** | Absent from production build (**PASS**) |
| Cold boot to `window.__nen.ready` (`chromium-landscape`) | `154 ms` (U1, no IDB boot) | **`194–266 ms`** (real IDB + `loadDevice` + `lib`/`prefs`/`DeviceSettings`) | `< 1000 ms` target (**PASS**) |
| Cold boot to `window.__nen.ready` (`webkit-portrait` / `webkit-landscape`) | — | **`597–619 ms`** | `< 1000 ms` target (**PASS**) |

## Feature → Test Table

| PRD / Spec ID | Unit / Invariant Tests | E2E Tests (`e2e/b2w-boot.spec.ts`) | Screenshots (`.shots/B2w/`) |
|---|---|---|---|
| `APP-1` (boot, splash, terminal failure screens, Another tab, a11y) | `src/app/services/services.test.tsx` (StrictMode single `compose()`, boot order 1→3/4→5→6→7, transient retry keeps `<Splash />`, `StorageUnavailableError` / `SecurityError` / `VersionError` → `<BootFailureScreen />`, `onBlocked` → `anotherTab`); `src/app/services/invariants.test.ts` (`onVersionChange` flushes before `anotherTab`, `dispose()` order) | `[APP-1][SYNC-1] another-tab banner with Reload...`; `[APP-1][SYNC-1] boot failure screens (missing IndexedDB and VersionError) render Reload and pass axe in light and dark` | `*-boot-failure-{light,dark}.png`, `*-another-tab-{light,dark}.png` |
| `SYNC-1` (local IndexedDB durability, cross-tab sync, quota/error safety, persistence, GC/purge) | `src/app/services/invariants.test.ts` (`D1`, `D7`, `D8`, `E4`, `hidden` + `pagehide` direct flush + `onBeforeFlush`, `blobPins`, runtime `services.canCollect`); `src/app/services/services.test.tsx` (`save`, `Can't save`, `Retry`, dynamic `Export` gating, `QuotaExceededError` → `StorageFullSheet`, `storageActions`, `ALMOST_FULL_FREE_RATIO = 0.1`); `src/app/services/device/device.test.ts`; `src/features/export/nen/nen.test.ts` | `[SYNC-1] seedNotebook persists across reload...`; `[SYNC-1] two tabs of one context converge...`; `[SYNC-1] persistence() record is written after window.__nen.ready`; `[SYNC-1] failNextTx escalates to Can’t save after 2 s, Export downloads a .nen from memory, and clearFaults recovers across reload`; `[SYNC-1][APP-1] Storage full sheet opens from real QuotaExceededError and passes axe in light and dark` | `*-cant-save-{light,dark}.png`, `*-storage-full-{light,dark}.png` |

### Screenshots Inspected (`.shots/B2w/`, 24 files, gitignored)
- `webkit-landscape-boot-failure-light.png`, `webkit-landscape-boot-failure-dark.png`
- `webkit-portrait-boot-failure-light.png`, `webkit-portrait-boot-failure-dark.png`
- `chromium-landscape-boot-failure-light.png`, `chromium-landscape-boot-failure-dark.png`
- `webkit-landscape-cant-save-light.png`, `webkit-landscape-cant-save-dark.png`
- `webkit-portrait-cant-save-light.png`, `webkit-portrait-cant-save-dark.png`
- `chromium-landscape-cant-save-light.png`, `chromium-landscape-cant-save-dark.png`
- `webkit-landscape-storage-full-light.png`, `webkit-landscape-storage-full-dark.png`
- `webkit-portrait-storage-full-light.png`, `webkit-portrait-storage-full-dark.png`
- `chromium-landscape-storage-full-light.png`, `chromium-landscape-storage-full-dark.png`
- `webkit-landscape-another-tab-light.png`, `webkit-landscape-another-tab-dark.png`
- `webkit-portrait-another-tab-light.png`, `webkit-portrait-another-tab-dark.png`
- `chromium-landscape-another-tab-light.png`, `chromium-landscape-another-tab-dark.png`

## Decisions, Rulings & Notes

1. **Why `nen-device` uses a same-shape broadcast wrapper (`src/app/services/device/broadcast.ts`) instead of `createDocBroadcast` directly:** B2's `createDocBroadcast` validates incoming channel payloads with `isValidDocsMessage` (`type: 'update' | 'committed'`, `docId`, `origin`), which rejects `{ key: string }` device-preference notifications. `createDeviceBroadcast('nen-device')` mirrors `createDocBroadcast`'s exact `{ post, subscribe, close }` shape, guards missing `BroadcastChannel` (`typeof BroadcastChannel === 'undefined'`), validates `{ key: string }`, and accepts `memoryBroadcast` peers in unit tests.
2. **Dynamic `handlers.onExportNotebook` gating (Coordinator ruling #1):** `statusFeeds.ts` sets `handlers.onExportNotebook` only when `resolveExportTarget` (`currentNotebookId` → `lastNotebookId` → most recently modified live `lib` notebook) finds a notebook, re-evaluating on `session.subscribe` and `library.observe`. When no target exists, Export is omitted on both `Can't save` and `StorageFullSheet`; when a notebook exists, Export remains reachable even when every IndexedDB transaction fails (`D7`).
3. **`AppBoot` seam in `src/app/App.tsx` (Coordinator ruling #2):** Replaced U1's `// Seam [B2w]` comment with optional `readonly store?: LocalStore; readonly device?: DeviceInfo;` (`import type` from `@/storage`) so U1's standalone `<App />` tests remain valid without module augmentation.
4. **Ensuring single pinned GC run after `reconcilePurges`:** In `src/storage/purge.ts:152`, `purgeLocal` schedules an internal `runBlobGc` *without* `pinned` whenever `deps.scheduler` is provided. `createAppServices.ts` omits `scheduler` from `reconcilePurges` deps and immediately runs one explicit `await runBlobGc({ store, docs: docStore, scheduler, clock, pinned: () => blobPins.collect(), canCollect: services.canCollect })`, guaranteeing GC runs once per session after `quiet()` and always receives `pinned`. *(Recommended follow-up for B11/B9 if calling `purgeLocal` with `scheduler`: thread `pinned?: RunBlobGcOptions['pinned']` onto `PurgeDeps`.)*
5. **Deduplicating `hidden` and `pagehide` direct flushes:** `createWebBridge` (`src/platform/web.ts:182`) forwards `window` `pagehide` to `onVisibility('hidden')`, whereas `FakeBridge` does not listen to `window` `pagehide`. Deduplicating synchronous in-flight `flushDirectlyOnHide()` ensures `docStore.flush()` runs once directly on `hidden` and once directly on `pagehide` under both `createWebBridge` and `FakeBridge`.
6. **Sanitized empty `.nen` filename fallback:** When stripping filesystem-unsafe characters (`/ \ : * ? " < > |`, control chars, leading/trailing dots) or reserved DOS device names (`CON`, `NUL`, etc.) leaves an empty title, `formatNenFileName` falls back to `NotEnoughNotes-<yyyy-mm-dd>.nen`.
7. **Boot hang timeout check:** Checked `docs/ARCHITECTURE.md`, `docs/PRD.md`, `docs/design/ia.md`, and `docs/design/screens/08-sync-storage.md`; none specifies a boot hang timeout (only cold-boot `<Splash />`'s 400 ms progress indicator threshold), so none was invented.
8. **Fallback memory `LocalStore` for U1's `compose()` unit tests:** U1's `src/app/shell.test.tsx` calls `compose({ bridge })` without `store`; `compose.ts` falls back to `createFallbackMemoryLocalStore()` (`src/app/services/fallbackLocalStore.ts`) when `input.store` is omitted so existing shell tests stay green without touching U1's tests.
9. **Unverified items:** Real iPadOS Safari `navigator.storage.persist()` grant heuristic, OS-level storage eviction under memory/disk pressure, and real iPad `navigator.storage.estimate()` quota accuracy are **(unverified)** without physical iPad hardware.

## Done Checklist (`_feature-common.md`)
- [x] PRD acceptance criteria for my features are tests, and they pass
- [x] Plugged in only through registries, actions and `install(deps)`; no forbidden imports
- [x] Every gesture- or shortcut-bound action has a visible control
- [x] All strings in the catalog; no placeholder content
- [x] Writes through accessors/DocStore with origins; one undo step per operation
- [x] Background work on scheduler lanes; nothing during contact; lazy loading keeps bundle budgets
- [x] Light/dark, 320–1366 pt, finger/Pencil/mouse/keyboard checked; screenshots inspected
- [x] axe clean in both themes; reduced motion and transparency respected
- [x] `npm run ci` green on the integrated code (see Integration (server)).

## Commands & Verification Output

Pre-final verification runs on `Kav1n/b2w-storage-wiring` (`cbb281f`):
- `npm run typecheck` — PASS (all 4 TypeScript projects passed)
- `npx eslint --max-warnings 0 ...` — PASS (0 errors, 0 warnings)
- `npm run test:coverage` — PASS (`39 passed (39)`, `244 passed (244)`, coverage `88.07%` stmts / `79.5%` branch / `89.12%` lines; `app/services` `66.24%` lines / `53.84%` branch; `app/services/device` `89.51%` lines / `78.82%` branch; `features/export/nen` `100%` lines / `96.66%` branch)
- `npm run build` / `npm run check:dist` / `npm run check:bundle` / `npm run build:e2e` — PASS (`153.6 KB` gz initial JS, `0` forbidden symbols in `dist/`)
- `ci-slot.ps1 -Port 5873 -Command 'npx playwright test e2e/b2w-boot.spec.ts'` (`SHOTS=1`, `NEN_TASK=B2w`) — PASS (`21 passed (1.2m)` across `webkit-landscape`, `webkit-portrait`, `chromium-landscape`)

The integrated Linux CI result is recorded in Integration (server) below.

## Wind-down state (2026-12-07)

- **Full `npm run ci` status:** **Not run** (held per Launch Brief item 4 awaiting reviewed `B2` merge into `Kav1n/feat-notenoughnotes-ipad-app`, and stopped before starting full CI per coordinator wind-down `msg_0088c8721d7e`). Every individual gate (`npm run typecheck`, targeted `eslint --max-warnings 0`, `npm run test:coverage` 39/39 files & 244/244 tests, `npm run build`, `npm run check:dist`, `npm run check:bundle`, `npm run build:e2e`, and 3-project Playwright `e2e/b2w-boot.spec.ts` 21/21 passed + 24 `.shots/B2w/*.png` screenshots inspected) **passed** on commit `cbb281f`.
- **Deliverables done and committed on `Kav1n/b2w-storage-wiring`:**
  - `5ecae85` `feat(export): add lazy .nen archive writer` — Deliverables 6b (`src/features/export/nen/**`, thin `src/features/export/index.ts` exporting only `loadNenWriter`).
  - `48f0500` `feat(services): add device settings store, keys, and nen-device broadcast` — Deliverable 5 (`src/app/services/device/**`, 13 B2w keys + 11 empty owner blocks, `device.test.ts`).
  - `021a7e8` `feat(services): wire storage boot, AppServices composition, status feeds, and export` — Deliverables 1, 2, 3, 4, 6a, 7b (`src/main.tsx`, `src/app/compose.ts`, `src/app/App.tsx`, `src/ui/strings/en.ts`, `src/app/services/**`).
  - `cbb281f` `test(services): add TestServices seam, storage invariants, .nen round-trip, and E2E boot suite` — Deliverables 7a & Tests (`src/test/services.ts`, `nen.test.ts`, `services.test.tsx`, `invariants.test.ts`, `e2e/b2w-boot.spec.ts`).
- **What remains:**
  - Merging `Kav1n/feat-notenoughnotes-ipad-app` once reviewed `B2` (`B2-fix`) has merged into it (reviewed `U1` P1–P5 is already on `Kav1n/feat-notenoughnotes-ipad-app`).
  - Running one full `npm run ci` pass and pasting its tail output into this note.
- **Exact next steps to finish B2w on the cloud server:**
  1. Confirm reviewed `B2` and `U1` are merged on `Kav1n/feat-notenoughnotes-ipad-app`.
  2. From `Kav1n/b2w-storage-wiring`, run `git merge --no-ff Kav1n/feat-notenoughnotes-ipad-app` (and `npm ci` on the new machine). Note: B2w is already pre-wired for all three `B2-fix` API updates (`storage.writeFailed` falls into the non-exhaustive `default:` branch in `statusFeeds.ts` and is recorded in `problems`; `dispose()` already awaits `docStore.flush()` before `docStore.destroy()`).
  3. Run `npm run ci` (`E2E_PORT=5873`, `E2E_WORKERS=2`), verify green exit, tick the final checkbox in `Done Checklist` above, paste the tail of `npm run ci` under `Commands & Verification Output`, and commit `docs(notes): record final B2w CI output`.
- **Open questions:** None (both questions asked during build — dynamic `onExportNotebook` gating and `AppBoot` optional `store`/`device` seam in `src/app/App.tsx` — were answered by the coordinator in `msg_a6ea28e46cc2` and implemented).

## Integration (server)

- Fetched `origin` and merged `origin/Kav1n/feat-notenoughnotes-ipad-app` at `398cfd1` into the dispatched
  `Kav-1n/b2w-int` branch, which started at the B2w head `7a9d304`. Merge commit `bb52120` completed without
  conflicts and brought in reviewed B2 (including `6ac5349`), B1a, and U1 P5.
- Adapted the B2w fallback store used by the shell tests to B2's boot and scan APIs. It now provides the ops
  cursors, compound index keys and primary keys, and the blob metadata index used by reviewed B2.
- The service test now triggers a real `ConstraintError`, checks that B2w records `storage.writeFailed`, and
  verifies that Retry restores the saved state without advancing the fake clock. B2w's existing disposal path
  awaits `flush()` before `destroy()`. Its boot sweep still runs after `quiet()` without the optional purge
  scheduler so the explicit GC pass can supply the app's blob pins. B2w has no `applyRemote` call site.
- Linux WebKit reported an underscored download filename. The boot spec accepts either observed WebKit spelling
  and checks the exact filename on Chromium. All 21 boot tests passed across the three target projects in 42.0 s.

Linux Node 26.14.0 and npm 11.21.3. Ran `. scripts/env.sh` and `npm ci`, then ran full CI on code commit
`5a3102a` using `scripts/ci-slot.sh -p 5873 -c 'timeout 2700 npm run ci'` with two Playwright workers.

| Stage | Result | Time |
| --- | --- | ---: |
| Prettier | PASS | 8.64 s |
| ESLint | PASS | 41.06 s |
| TypeScript | PASS, four projects | 14.73 s |
| Tokens and contrast | PASS, 294 checks | 0.72 s |
| Vitest and coverage | PASS, 500 tests across 51 files | 143.67 s |
| Production build, dist hygiene, and bundle budgets | PASS, 156.3 KB gzip initial JS | 3.43 s |
| E2E build and Playwright | PASS, 117 passed and 4 expected skips across eight projects | 178.92 s |
| Dependency checks | PASS | 1.69 s |
| Vulnerability audit | PASS, zero production findings | 1.86 s |

```text
Result: ALL STAGES PASSED · Total duration: 394.71s
```

Server log: `~/.local/state/NotEnoughNotes/ci-logs/b2w-int-20261207-183213.log`. The first full attempt stopped
at lint on a non-null assertion in the fallback cursor. The final run includes the correction. The earlier
standalone unit suite reproduced the known B2 crash-point timeout documented in `docs/notes/B2-flaky-fix.md`.
That test passed in the final gate. The informational audit reported four moderate development dependency
findings in the existing Workbox toolchain.

## Review fixes (server)

- **1. Stalled hide flush.** Each hidden or pagehide request reaches B2 immediately, even with a flush pending.
  The window capture and bubble listeners suppress only the web bridge's forwarding of the same pagehide event.
  The regression holds an IndexedDB write open, fires pagehide after hidden, and verifies both callbacks run and
  the second stamp is stored. Restoring the old guard reproduced one flush call where the test expected two.
- **2 and 4. Shared boot and late failure.** Production and unit tests use `runAppBoot`. A terminal failure
  from platform setup or composition shows the existing storage failure screen. Failed step 7 releases its
  document resources before boot closes the store. Composition installs layout and theme observers after
  successful service initialization. The regression injects a transaction error after device load and checks
  that storage closes, the splash disappears, and Reload is available.
- **3. Export under total failure.** Page and blob reads share one concurrent timeout window. The D7 test
  starts two cold-page reads and a blob read, advances the fake clock once by 2 seconds, and checks the omissions
  and preserved in-memory stroke.
- **5. Test store.** Vite's test-mode guard allows the fallback only in unit tests. The production bundle
  excludes it, verified by checking for the fallback store's unique error text. Initial gzip JavaScript is
  155.4 KB.
- **6 and 7. V1 follow-ups.** Recorded the default-setting and trashed-notebook export behavior in
  `docs/KNOWN_ISSUES.md`.

Full lint, TypeScript, and Prettier checks passed. Focused Vitest passed 32 tests and the focused boot
suite passed 21 tests in 31.2 seconds across the three target projects on port 5873.

Full queued CI on `fc8b682` passed 9/9 in 343.13 seconds using
`scripts/ci-slot.sh -p 5873 -c 'timeout 2700 npm run ci'`. The log is
`~/.local/state/NotEnoughNotes/ci-logs/b2w-int-20261207-184724.log`.

| Stage | Time | Result |
| --- | ---: | --- |
| Format | 5.56 s | PASS |
| Lint | 28.02 s | PASS |
| Typecheck | 10.60 s | PASS, all four projects |
| Tokens | 0.55 s | PASS |
| Coverage | 129.36 s | PASS, 501 unit tests |
| Production build | 3.03 s | PASS |
| E2E | 162.81 s | PASS, 117 passed and four expected skips across eight projects |
| Dependencies | 1.55 s | PASS |
| Audit | 1.64 s | PASS, zero production findings and four existing informational dev findings |
