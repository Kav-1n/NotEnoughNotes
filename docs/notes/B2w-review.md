VERDICT: FIX NEEDED

# B2w review (claude-sonnet-5-5), branch `Kav-1n/b2w-int` @ d9bd2c0

Scope note: the coordinator's dispatch overrode the review spec's "run `npm run ci`": I did **not** run the full CI
(it already passed 9/9 in 394 s per the dispatch). I ran single specs only: `vitest run src/app/services src/features/export src/test`
(24 tests pass), `playwright test e2e/b2w-boot.spec.ts` on port 5873 (21 passed in 31 s, 0 skipped: webkit-landscape,
webkit-portrait, chromium-landscape), `npm run build` and `npm run check:bundle`. Probes were temporary files, deleted;
mutations restored with `git restore`; `git status` is clean apart from this file.

Counts: blocker 0, major 1, minor 4, nit 2.

## Issues

### 1. MAJOR — a stalled hide-flush silently swallows every later `hidden`/`pagehide` flush
`src/app/services/createAppServices.ts:199-216` (`activeHideFlush` dedupe).
The dedupe was added so `createWebBridge`'s pagehide→hidden forwarding plus the explicit `pagehide` listener call
`docStore.flush()` once. But the guard lasts until the flush *promise settles*, and B2's flush only settles when its
`targetSeq` commits (`src/storage/docStore.ts:1268-1303`). When storage is failing (the exact D7 situation) the first
flush stays pending, so every later hide/pagehide is dropped: no `onBeforeFlush` callbacks run (B5's typing stamp,
B11w's push seam), and no `flushRequestCount` bump (`docStore.ts:966`), which is the only thing that makes B2 retry
*immediately* instead of waiting out the backoff. `pagehide` is the last chance to persist before iPadOS kills the tab.
Wave-3a amendment 2 says "`hidden` and `pagehide` each call `docStore.flush()` once, directly".
Evidence (probe): faulty IDB, `failNextTx('UnknownError', 50)`, create notebook A, emit `hidden` (flush #1 pending),
create notebook B, fire `pagehide`. Expected `flush` spy calls = 2; actual = **1** (`expected 1 to be 2`).
The shipped test (`invariants.test.ts:361`) waits for the first flush to commit before firing `pagehide`, so it cannot
see this.
Fix: dedupe only the synchronous double dispatch of one event, not the in-flight promise (e.g. a flag cleared in a
`queueMicrotask`/same-task reset, or compare `event.timeStamp`), and add a test with a hung first flush.

### 2. MINOR — boot-order, StrictMode and failure-screen unit tests exercise a copy of the boot, not `main.tsx`
`src/app/services/boot.tsx:134` (`runAppBoot`) is only imported by `services.test.tsx`; `src/main.tsx` has its own
inline boot and never calls it. The two already differ (`runAppBoot` sets `onReload`, wraps nothing for e2e;
`main.tsx` does not). So the unit proofs of "steps 1, 3, 4 then 1, 2, 7", "splash stays", the three failure screens and
"compose once under StrictMode" test the copy; a regression in `main.tsx` (e.g. dropping `ServicesProvider`, reordering
steps) passes unit tests and is caught only by the e2e spec. Transient-error-keeps-splash is not covered in e2e.
Fix: make `main.tsx` call `runAppBoot` (it is already parameterised), or delete the copy and test `main.tsx` through
a Playwright spec.

### 3. MINOR — Export under total storage failure is O(pages × 2 s)
`src/app/services/exportNotebook.ts:245-262` (pages) and `:263` (blobs) await one 2 s race per unloaded page/blob,
sequentially. With every transaction failing and an N-page notebook whose pages are not in memory, Export takes up to
N×2 s (200 pages ≈ 400 s) before saving, with no progress UI. In-memory docs are fast, so the data-loss-critical case
(open page with unsaved strokes) is fine. **(read-verified, not timed.)**
Fix: after the first timeout, short-circuit remaining IndexedDB-backed reads (mark them `timeout`), or race them in parallel.

### 4. MINOR — `compose()`/boot rejection after step 3 leaves an eternal splash
`src/main.tsx:128-135` has no `try/catch` around `compose()` (and `createPlatformBridge`). If step 7 rejects
(`StoreClosedError`, `openDeviceSettings` read throwing), the splash stays forever, the store stays open and
`compose()`'s layout/viewport cleanups leak (`compose.ts` pushes cleanups before any await). The spec only requires
the failure screen for steps 1 and 3, so this is a gap rather than a deviation. Fix: catch, close the store, render
`BootFailureScreen` (`storageUnavailable`).

### 5. MINOR — production bundle carries an ephemeral memory `LocalStore` used by `compose()` when `store` is omitted
`src/app/compose.ts:77` (`input.store ?? createFallbackMemoryLocalStore()`), `src/app/services/fallbackLocalStore.ts`
(269 lines, note deviation #8). It exists for U1's shell tests, but any future caller that forgets `store` would
silently run on a store that loses everything on reload, with a "Saved" indicator. Fix: make `store` required in
`ComposeInput` and move the fake into the test files (or `src/test`), or at least throw outside tests.

### 6. NIT — `DeviceSettings.set(key, default)` deletes the row
`src/app/services/device/store.ts:145-165`. Matches "defaults are never written", but a user's explicit choice of the
current default is forgotten if a later release changes the default. Acceptable; record it as a decision.

### 7. NIT — `resolveExportTarget` is inconsistent about trashed notebooks
`src/app/services/exportNotebook.ts:~108-120`: the current-route and explicit branches allow a trashed notebook, the
`lastNotebookId` branch excludes it. Defensible (route = user is looking at it), just undocumented.

## Probe table

| Property | Probe | Expected | Actual | |
|---|---|---|---|---|
| Hide/pagehide flush once each, also while stalled | temp test: failing tx, hidden, edit, pagehide | 2 flush calls | 1 | **DEFECT** (#1) |
| StrictMode compose once; App gets `composition` | read `main.tsx:128-155`; unit test `services.test.tsx:178` + mutation reasoning | once | OK in code; unit test runs the copy | OK / see #2 |
| Boot order, splash, failure screens | read `main.tsx`; e2e `b2w-boot.spec.ts` "boot failure screens" (no IDB, VersionError) pass ×3 projects | per spec | OK in e2e; unit covers copy | OK / see #2 |
| `blobPins` reaches GC | mutation: delete `pinned:` line | a test fails | `invariants.test.ts` D8&E4 fails | OK |
| Reconcile/GC wait for first `quiet()` | mutation: remove `scheduler.quiet` | a test fails | D8&E4 fails | OK |
| `ALMOST_FULL_FREE_RATIO` boundary | mutation 0.1→0.2 | a test fails | `services.test.tsx` feeds test fails | OK |
| versionchange flushes before `anotherTab` | mutation: drop flush in handler | a test fails | fails | OK |
| dispose flushes before close | mutation: drop flush | a test fails | order test fails | OK |
| `canCollect` read at run time | covered by D8&E4 test (passes); B11w block holds only `canCollect?` (types.ts:66-69), never assigned in B2w code | OK | OK | OK |
| Can't save keeps Export reachable | D7 unit test passes + e2e "failNextTx escalates… Export downloads a .nen… clearFaults recovers" passes ×3 | `.nen` has unsaved strokes, `omitted` lists timed-out reads, Retry→flush | OK | OK |
| `__nen.services` not in production | `npm run build`; grep `dist` for `__nen.services`, `failNextTx`, `seedNotebook`, `prepareServicesE2e` | 0 | 0 each (property names survive minification, so the grep is meaningful) | OK |
| `src/vite-env.d.ts` unchanged | `git diff base...HEAD --stat` | unchanged | not in diff | OK |
| `check:bundle` | `npm run check:bundle` | initial ≤ 200 KB gz | **156.3 KB gz**; `fflate` and manifest writer live in separate `writer-*.js` (10.5 KB raw); `index-*.js` has no "manifest" string. Before-size **(unverified: no baseline build run)** | OK |
| Boundaries | grep | no `yjs` in `src/app`; no `src/test`→`app` import; `fflate` only in `features/export` (+ a comment in `src/test/services.ts`); no dependency change | all true | OK |
| `keys.ts` owner blocks | count `// region` | 11 (B1b,B3,B3s,B4,B5,B8,B9,B10,B12,B13,B14), empty, keys noted | 11, empty | OK |
| `AppServices` owner blocks | read `types.ts:58-76` | B1b (+`extensions`), B8, B11w, B12, B14 | present | OK |
| E2E spec | playwright, port 5873 | 3 projects pass | 21 passed, 0 skipped | OK |
| `en.ts` | `git diff` | only B2w block, each key with `// src:` | 2 keys, both annotated | OK |
| Files outside Allowed paths | `git diff --stat` | none | `App.tsx` (AppBoot `store?`/`device?`, explicitly allowed by §1) and `compose.ts` only | OK |

## Missing deliverables
None found. Every `AppServices` member, device key, owner block and listed test exists; the note's `AppServices` and
`DeviceSettings` tables match the code (extra `ComposeInput` fields and `fallbackLocalStore.ts` are in the note).

## View on the author's deviations
- Fallback memory store (#8 in the note): works but see #5; prefer moving it to tests.
- `.nen` filename fallback and reserved-name handling: fine.
- Extra `runAppBoot` exported from production code: see #2.

## Checked and fine
- D1: `save` becomes `saved` only after the `ops` commit (hung-request probe in the shipped test passes and its mutation-sensitivity looks genuine).
- Persistence request, reconcile and GC are launched from `onFirstRender`, guarded to once, abortable on dispose, never awaited by render.
- `storageActions` replace/unsubscribe semantics, `blobPins` union and per-provider unsubscribe (read + tests).
- Early problems buffered before services exist and replayed (`createBootProblemBuffer`, `pendingEarlyProblems`); no `console.error` for expected faults.
- Device settings: validate/clamp on read, in-memory-first `set`, generation guard against stale cross-tab reloads, strict durability, separate `nen-device` channel because B2's validator rejects `{key}` messages.
- `dispose()` order and idempotence.

## Unverified
- Real-iPad behaviour: quota estimates, Safari `persist()` answer, storage eviction, real `pagehide` timing on iPadOS.
- Export duration under failure (#3) was read, not timed.
- Initial-chunk size before B2w.

## Re-check

RE-CHECK: PASS

Re-checked `858e2d1` (fix `fc8b682`). No full CI. Ran: `vitest run src/app src/features/export src/test` (49 pass),
`playwright test e2e/b2w-boot.spec.ts` on port 5873 (21 pass, 0 skipped, now through `runAppBoot`), `npm run build`,
`npm run check:bundle` (initial chunk 155.4 KB gz, was 156.3). Probe file and mutations removed/restored; tree clean.

| # | Ruling | Result |
|---|---|---|
| 1 major, hide-flush dedupe | Fixed. `createAppServices.ts:~204-230`: the in-flight guard is gone; a capture-phase `pagehide` marker suppresses only the web bridge's forwarded `hidden`, `onPageHide` resets it and flushes. My original probe (stalled flush, edit, pagehide) now gives 2 flush calls (was 1). The reworked test (`invariants.test.ts:367`, hangs the first request) fails under three mutations: re-adding an in-flight guard, removing the pagehide-forward suppression (double flush), and removing the `onPageHide` flush. | met |
| 2 minor, boot copy | Fixed. `main.tsx` now calls `runAppBoot`; the unit boot tests exercise the real path. | met |
| 3 minor, sequential export | Fixed. `exportNotebook.ts:~245-290` starts all cold page/blob reads together; the D7 test asserts all three reads start before any clock advance and lists both cold pages and the blob in `omitted`. | met |
| 4 minor, compose rejection | Fixed. `runAppBoot` wraps steps 3-7 in the try; the catch disposes a composition, closes the store, shows the `storageUnavailable` screen and resolves ready. New test covers it. `compose()` now binds layout/theme observers after step 7 so a rejection leaks nothing, and `finishStep7` destroys the DocStore and broadcast on failure. | met |
| 5 minor, fallback store | Fixed. `compose.ts:~71-74` allows the fallback only when `MODE === 'test'`, otherwise throws. Production dist has no `__nen.services`, `failNextTx` or `seedNotebook`. | met |
| 6, 7 nits | In `docs/KNOWN_ISSUES.md` (V1). | deferred as ruled |

Regressions looked for (none blocking):
- **Nit:** `flushDirectlyOnHide` now does `void docStore.flush()` with no `.catch`. B2's flush does not reject in practice (the Retry handler already does the same), but a rejection would surface as an unhandled rejection. Consider a trailing `.catch(() => {})`.
- **Nit:** theme/viewport observers now start after step 7 instead of before it, so the splash is unthemed for the (normally short) step-7 window; it was already unthemed during steps 1-4 before. Cosmetic.
- Parallel blob reads hold every asset in memory at once; the `.nen` writer needs them all anyway, so peak memory is unchanged in practice. **(unverified on a real iPad)**
- The pagehide marker relies on capture listeners firing before bubble listeners on `window` (modern spec behaviour); the worst case if a browser ordered them the other way is one extra flush, never a missed one. **(unverified on iPadOS Safari)**
