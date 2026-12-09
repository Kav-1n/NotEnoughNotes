# T9a — triage and fix: the false "updated in another tab" banner in the B11w quarantine test (webkit-portrait)

Task `task_eef80dabdb0c` (2026-12-09). Investigator: Antigravity (Claude Opus 5.5). Branch `Kav-1n/t9a-anothertab`
at `3e87139`, the CP-19 candidate. Its non-docs tree equals train 9's head `50038de`. The triage was debugging only.
Its diagnostics in `e2e/b11w-sync-status.spec.ts` and `e2e/b11w-sync-layout.spec.ts` were temporary and have been
reverted, and its commit holds only this note. Main at `6091088` (CP-19) was merged afterwards; it changes only docs
and four other spec files, so the findings hold. `docs/KNOWN_ISSUES.md` line numbers below are after that merge. The
fix you ruled on afterwards is described in "Fix (train 10)", right after the executive summary. The triage sections
that follow it describe the code at `3e87139`.

## Executive summary

- **Fixed for train 10.** P1b, P2 and T3 are in `6b22573`, `809dad5` and `c6e77b9`. Every check passes on the final
  tree. The one failure during verification was the keymap's offline log, which the P1 test now allows (`6b22573`).
  The library's initial JS is 192.9 KB gzip (+0.15 KB). "Fix (train 10)" gives the changes, the test results and the
  bundle numbers.
- **Root cause.** On the second device's fresh boot after sign-in, the library's idle sheet warm-up fired inside the
  test's offline window, which is about 0.5 s long. The warm-up is `warmLibrarySheetsWhenIdle` from P1 slice B. On
  WebKit it is a 1.5 s `setTimeout`, because WebKit has no `requestIdleCallback`. The test blocks service workers, so
  nothing served the chunks and the sheet imports failed. Each failure fired `vite:preloadError`, and B14 turns that
  event into `anotherTab = true`.
- **Why the test hung.** The banner reads "NotEnoughNotes was updated in another tab". It offers only Reload and
  cannot be dismissed. At portrait width it covers the library header's sync chip, so `openSyncPanel` waited on the
  click until the test's 720 s timeout.
- **"Offline and back" shows the same false banner every time.** That test, in the same spec, ends with the banner
  visible in 6 of 6 runs (webkit-portrait 4, chromium-landscape 2) and passes only because it never taps under it.
  There the trigger is not a race: the account starts empty, so the first notebook card, and with it the lazy cover
  chunk, appears while the page is offline. The `[SYNC-3]` layout test in `b11w-sync-layout.spec.ts` follows the same
  path and shows the banner too (checked once).
- **It is also a product bug, in two ways:**
  1. **False banner.** Any lazy chunk that fails to load while offline, on a page that no service worker controls,
     shows a false update banner. With `clientsClaim: false`, that is the whole first session.
  2. **Blank app.** B14's `event.preventDefault()` makes Vite's wrapped `import()` resolve to `undefined` instead of
     rejecting. The lazy sheet caches `undefined`. The next tap on New notebook, Rename, Move, Tags or a smart view
     throws React error #130 and blanks the whole app (verified in WebKit; only a reload recovers).
- **Partly known already.** `docs/KNOWN_ISSUES.md:421-436` (from sync-train round 2) lists both effects in general.
  T9a adds the evidence and one correction: `docs/notes/sync-train.md` round 2 §D calls the lazy sheets "already
  safe", but in the built code `.then((m) => m.X)` sits inside Vite's preload callback, so nothing throws and the
  `undefined` sticks.
- **More than one chunk can trigger it.** Once the sheets have loaded, a longer offline hold raises the same banner
  from two later loads, both verified:
  - B10's search runtime: its in-thread fallback chunk, about 2.3 s after boot.
  - B7's PDF text job: about 4.6 s after boot.

  So a test-only wait for the sheets just moves the race to B10 (also verified).
- **Classification: both.** It is a product bug, and the test exposes it because its second device never has a
  service worker.
- **Proposal** (needs your ruling, because P1 changes B14 §2):
  - **P1:** a `vite:preloadError` while offline no longer claims an update, and the import is allowed to reject.
    Emulated in the tests without a rebuild, this removed the banner in 6 of 6 runs, and the callers recovered: the
    sheet opened after reconnecting, and the cover loaded again.
  - **P2:** the lazy sheets treat an `undefined` module as a failure and load again on `online`.
  - **T:** a fail-fast banner check in the offline tests. The checks in "offline and back" and in the layout test
    fail today, so they land with P1. A wait for every lazy boot load is needed only if P1 is refused.
  - **P3:** a design ruling on the banner covering the header in portrait.
  - **P4:** follow-ups.

## Fix (train 10)

Built from your ruling `msg_7baf2440d338` (P1b, P2 with the close-and-toast addition, and T3) on
`Kav-1n/t9a-anothertab`, starting at `61c1a99`. Each fix is its own commit and comes with its tests. Nothing is
pushed.

| Commit    | Message                                                                  |
| --------- | ------------------------------------------------------------------------ |
| `6b22573` | `fix(pwa): do not report an offline chunk failure as an update (T9a)`    |
| `809dad5` | `fix(library): lazy sheets recover from a failed load (T9a)`             |
| `c6e77b9` | `test(e2e): fail fast on the another-tab banner in the B11w tests (T9a)` |
| this note | `docs(notes): T9a fix`                                                   |

### P1b: offline, `vite:preloadError` claims no update (`6b22573`)

- **`src/app/pwaEvents.ts:133-146`.** `notifyPreloadError()` now returns a `boolean`:
  - While `navigator.onLine` is false, it reports nothing and returns `false`.
  - Otherwise it reports `preloadError` as before and returns `true`.
  - A `navigator` without `onLine` counts as online, the same rule as `src/features/images/runtime.ts`.
- **`src/main.tsx:24-28`.** The listener is now `if (pwaStatus.notifyPreloadError()) event.preventDefault();`. Offline,
  the event is not prevented, so the import rejects to its caller instead of resolving `undefined`.
- **Online behaviour is unchanged.** The existing test (`e2e/pwa-shell.spec.ts:526`) still expects `[true, true]` at
  `:537`.
- **Not changed.** `src/app/pwa/e2e.ts` did not need to change: its `preloadError()` already dispatches a real event
  and returns `defaultPrevented`. `docs/task-specs/B14.md` is left for you to amend.
- **Unit tests: `src/app/pwaEvents.test.ts` (new, 6 cases).**
  - Offline: no report, the call returns `false`, and nothing is buffered before composition.
  - Online: a report, the call returns `true`, and the report is buffered and replayed once the controller binds.
  - No `onLine` counts as online.
  - A report after reconnecting still raises the banner.
- **E2E test: `e2e/pwa-shell.spec.ts:548` (new).**
  - Offline, two `preloadError()` calls return `[false, false]`, and no banner appears within 1 s.
  - Online again, the call returns `true`, the banner shows, and nothing reloads.
- **Error allowance, `OFFLINE_LOAD_ERROR` (`e2e/pwa-shell.spec.ts:51-56`).** It allows the browser's failed-fetch
  line, and the keymap's own log of a failed load (see the verification finding below).

### P2: lazy sheets recover from a failed load (`809dad5`)

- **`src/app/library/lazySheets.tsx`:**
  - **`:19-23` `ClosableSheetProps`.** Every library sheet closes through `close` or `onClose`.
  - **`:25-34` `isComponent`.** A function, or an object with `$$typeof` (`memo`, `forwardRef`).
  - **`:49-67` `warm()`.** It returns `Promise<boolean>`. A rejection, or a result that is not a component, resets
    `pending` and leaves `loaded` at `null`, so the next call loads again.
  - **`:69-97` `LazySheet`.** A cold open whose load fails, while the sheet is still mounted, shows
    `library.operationFailed` (danger), then calls `close ?? onClose`. A ref that a layout effect refreshes holds the
    handler, so the latest one runs. A sheet unmounted before its load fails does nothing.
  - **`:128-149` `warmLibrarySheetsWhenIdle`.** It also warms again on every `window` `online` event (a no-op once the
    sheets are loaded). The cancel function removes that listener along with the idle callback or timer.
- **`src/app/library/index.tsx:246-248`.** The warm-up effect's code is unchanged; its comment now mentions the
  `online` re-warm.
- **KNOWN_ISSUES (P1, Q2).** The entry at `docs/KNOWN_ISSUES.md:291-295` matched the base code, so I made the
  close-and-toast change rather than skipping it.
- **No new strings.** `library.operationFailed` is the existing "Couldn’t complete the library action. Try again."
- **Unit tests: `src/app/library/lazySheets.test.tsx` (new, 11 cases).**
  - A warm-up that fails (`undefined` or a rejection) leaves the sheet cold, and the next warm-up loads it.
  - A cold open renders nothing while loading, then the sheet.
  - A failed cold open, in 4 combinations of failure mode and close prop, closes its panel and shows the toast once.
    A later warm-up does not reopen it, and the next tap shows the sheet at once.
  - A sheet unmounted before its load fails shows nothing.
  - Timing: the 1.5 s timer without `requestIdleCallback`, idle with a 4 s timeout, the `online` re-warm until the
    sheets are loaded, and that cancel removes everything.
  - Every case also checks for no page error and no `console.error`.
- **E2E test: `e2e/pwa-shell.spec.ts:660-749` (new describe, service workers blocked).**
  - The three sheet chunk requests are held until the context is offline, then failed with `internetdisconnected`.
  - It expects at least 5 `vite:preloadError` events, all offline and none prevented.
  - A cold open of New notebook while still offline shows the toast and no dialog, and adds at least one more event.
  - Back online, the Library fetches `NewNotebookSheet-` again within 15 s. No event happens online, and no dialog
    opens by itself.
  - New notebook then opens, Escape closes it, and there is no banner.

### T3: fail fast on the banner (`c6e77b9`)

`await expect(<page>.locator('[data-safety-banner="anotherTab"]')).toHaveCount(0)` at three points:

- `e2e/b11w-sync-status.spec.ts:200-201`, at the end of "offline and back";
- `e2e/b11w-sync-status.spec.ts:429-430`, before the quarantine test's `openSyncPanel(device.page)`;
- `e2e/b11w-sync-layout.spec.ts:203-204`, after the `library-offline` checks of `[SYNC-3]`.

### Found while verifying: the keymap's offline log (fixed in `6b22573`)

- **What failed.** The full `pwa-shell.spec.ts` run on webkit-portrait at 06:58 (load about 70) failed the new P1
  test once. Going offline right after boot made the keymap's idle chunk load fail, and `lazyKeymap.ts:174` logged
  `[keymap] load failed TypeError: Importing a module script failed.` The error guard flagged that line.
- **Not new with P1b.** Before, the prevented import resolved `undefined`, destructuring it threw a `TypeError`, and
  the same `catch` logged it (checked in `dist-e2e/assets/main-*.js`).
- **Fix.** `OFFLINE_LOAD_ERROR` now also allows that one log line, with both engines' messages. I folded the change
  into the P1b commit (`503bdba` became `6b22573`; neither was pushed).
- **Open point.** The B11w specs' `EXPECTED_OFFLINE_ERRORS` (`e2e/sync/app.ts:80`) does not allow the line either.
  T9a does not change that, and the file is outside my paths.

### Commands and results

Every command ran after `. scripts/env.sh`, under `nice -n 10` and `timeout`, outside the queue. Playwright used port
5946 and `--workers=2`, with one spec file per command and never two runs at once. The server load was about 40 to 70
on 16 vCPUs. The runs cover every test that "Proposed fixes" lists for P1 and P2, including T3's check at the end of
"offline and back", which is P1's natural-path regression test.

- **Changed-file checks** on the final tree, 07:07 to 07:10: the project's `check-changed.sh` → **PASS**.
  - It covered the 10 files changed since `6091088`.
  - Prettier, ESLint (`--cache`) and the incremental `tsc` on the 4 projects were clean.
  - `vitest related` passed 46 files and 395 tests.
- **Unit tests:** `npx vitest run src/app/pwaEvents.test.ts src/app/library/lazySheets.test.tsx --maxWorkers=2` →
  **17 of 17 passed** (6 + 11). An earlier run that also included `src/app/pwa/updateController.test.tsx` passed 40
  of 40.
- **Unit mutation check.** I made temporary edits to the source and restored them after each run; `git diff` was clean
  afterwards. Every mutation failed at least one test:

  | Mutation                                              | Tests that failed |
  | ----------------------------------------------------- | ----------------- |
  | M1: a result that is not a component counts as loaded | 3                 |
  | M2: a failed cold open does not close the panel       | 4                 |
  | M3: a failed cold open shows no toast                 | 4                 |
  | M4: no warm-up on `online`                            | 1                 |
  | M5: the sheet still acts after it has unmounted       | 1                 |
  | M6: `notifyPreloadError()` reports while offline      | 3                 |

- **E2E build:** `npm run build:e2e` → passed at 06:48:57 (408 precache entries). `src/` has not changed since, so
  every E2E run below used that build.
- **E2E, each spec file on its own** (06:56 to 07:07):
  `npx playwright test e2e/<spec>.spec.ts --project=<project> --workers=2`.

  | Spec file          | Project                                 | Result                                         |
  | ------------------ | --------------------------------------- | ---------------------------------------------- |
  | `pwa-shell`        | chromium-landscape                      | 19 passed                                      |
  | `pwa-shell`        | webkit-landscape                        | 18 passed, 1 skipped                           |
  | `pwa-shell`        | webkit-portrait, 06:58                  | 17 passed, **1 failed**, 1 skipped (see above) |
  | `pwa-shell`        | webkit-portrait, 07:06, after the fix   | 18 passed, 1 skipped                           |
  | `b11w-sync-status` | chromium-landscape                      | 10 passed                                      |
  | `b11w-sync-status` | webkit-landscape                        | 10 passed                                      |
  | `b11w-sync-status` | webkit-portrait                         | 10 passed                                      |
  | `b11w-sync-layout` | the 7 projects that run it, one command | 14 passed (2 tests on each)                    |

  - The skipped `pwa-shell` test needs a real service worker and runs on Chromium only.
  - `--list` shows `b11w-sync-layout` on webkit-landscape, webkit-portrait, chromium-landscape, webkit-pro13,
    webkit-1024, webkit-split and webkit-slim. chromium-desktop runs only `@desktop` tests.

- **E2E repeats of the changed tests:** `--repeat-each=5`, one command per spec file and project (9 commands).

  | Tests                               | chromium-landscape | webkit-landscape | webkit-portrait |
  | ----------------------------------- | ------------------ | ---------------- | --------------- |
  | `pwa-shell.spec.ts:548 :664`        | 10 passed          | 10 passed        | 10 passed       |
  | `b11w-sync-status.spec.ts:171 :352` | 10 passed          | 10 passed        | 10 passed       |
  | `b11w-sync-layout.spec.ts:143`      | 5 passed           | 5 passed         | 5 passed        |

  The 9 commands ran from 07:07 to 07:16, after the webkit-portrait rerun of the whole `pwa-shell` spec.

- **Forced hold** (a temporary edit of the quarantine test, never committed):
  - Device 2's `NewNotebookSheet`, `OperationSheet`, `SmartViewSheet` and `FolderPicker` chunk requests were held
    until the device went offline, then aborted. Back online, the test opened New notebook before `openSyncPanel`.
  - `e2e/b11w-sync-status.spec.ts:352` on webkit-portrait with `--repeat-each=3` → **3 of 3 passed**.
  - Offline, all 4 chunks failed in each run, with 5 to 6 `vite:preloadError` events, every one with `onLine` false
    and none prevented.
  - Back online, New notebook opened every time, with no new event, no banner and no device error.
- **Production build and bundle:** see "Bundle".
- **The 06:20:08 kill** stopped no run in this section; see "Open points".

### Bundle

`npm run build` → passed (Vite 8.4.1, 3,033 modules), then `npm run check:bundle` → **PASS** on all three budgets:

| Budget                           | Measured     | Limit    |
| -------------------------------- | ------------ | -------- |
| Initial JS (library entry, gzip) | **192.9 KB** | 200.0 KB |
| Editor chunk JS (gzip)           | 223.3 KB     | 250.0 KB |
| Precache raw total (383 files)   | 9.89 MB      | 12.00 MB |

`node scripts/bundle-report.ts --base 6091088` builds both trees in a temporary directory, which it removes afterwards:

- **The library's initial JS** goes from 192.7 KB to **192.9 KB gzip (+0.15 KB real)**.
- **All of the growth is `src/app/library/lazySheets.tsx`** (+0.14 KB estimated), which `src/app/library/index.tsx`
  imports statically.
- **P1b's change** to `pwaEvents.ts` and `main.tsx` is below the report's 48 B per-module threshold.
- **The editor chunk** stays at 223.3 KB.
- **No package or Lucide icon was added** (61 icons before and after).

### Open points

- **P1b residual risk.** Behind a captive portal or on Wi-Fi without internet, `navigator.onLine` stays true, so the
  false banner can still appear there. So can a load that fails in the instant before `onLine` turns true again. P1d,
  which you are logging, closes both.
- **Production exposure is narrower than in CI.** With a service worker in control, the sheet chunks come from the
  precache, both offline and online. A warm-up can fail offline only on a page no worker controls: the first session,
  given `clientsClaim: false`, or after the storage is cleared.
- **The `online` re-warm runs at once.** If the network is not usable yet at that moment, a failing load reports an
  update. Any lazy load at that moment does the same, and P1d would cover it too.
- **External browser kill.** At 06:20:08 UTC, three `chrome-headless-shell` processes stopped from outside, and my two
  WebKit pages closed in the same second. The only run of mine that failed then was the triage's P1b emulation of
  "offline and back" on webkit-portrait (see "P1b, emulated without a rebuild"). Its rerun passed 2 of 2. No run in
  this section was going at that time.
- **Comments in `src/app/compose.ts:215,449`.** They say a failed chunk resolves `undefined`. That is still true
  online, and both call sites have a `catch`, so I left them (outside my paths).
- **P4 follow-ups**, which you are logging:
  - retries in B10 (`client.ts`) and B7 (`lateBoot.ts`) after a failed lazy load;
  - a root error boundary (design and copy);
  - optionally, a global Playwright `actionTimeout`, so that a covered control fails fast.

### Suggested `docs/KNOWN_ISSUES.md` lines (I did not edit the file)

- **`:756-760` (#350).** Mark it fixed in T9a: the library sheet warm-up failed inside the offline window. P1b, P2 and
  T3 are in `6b22573`, `809dad5` and `c6e77b9`.
- **`:291-295` (P1, Q2).** P2 resolves it; remove the entry.
- **`:421-427` (B14, U1).** Add "online" to "A lazy chunk that fails to load resolves `undefined`": offline it rejects
  since T9a, and the lazy sheets treat `undefined` as a failure. The screen loaders and `preloadScreen` are still
  exposed online, so the rest of the entry stays.
- **`:434-436` (B14).** The first sentence is fixed by P1b: offline, a missing chunk raises no banner and rejects to
  its caller. Keep the second sentence (no retry without an `online` event) for loaders other than the sheets.
- **`:545-549` (B13, B14).** Add "online" to "every failed dynamic import in the app resolves `undefined`".
- **New (optional, test).** `EXPECTED_OFFLINE_ERRORS` (`e2e/sync/app.ts:80`) does not allow the keymap's
  `[keymap] load failed …` line. A B11w device that goes offline before its keymap chunk loads fails on the error
  guard. This was the same before T9a, with a different message; I have not seen it happen.

## Root cause: the chain, with file and line at `3e87139`

1. **Fresh boot.** The test's second device (`newDevice`, `e2e/sync/app.ts:352` sets `serviceWorkers: 'block'`) signs
   in. The OAuth redirect gives it a fresh document, and the library mounts.
2. **Warm-up scheduled.** The library calls `warmLibrarySheetsWhenIdle()` (`src/app/library/index.tsx:247`). WebKit
   has no `requestIdleCallback` (probe: Playwright WebKit 27.2 gives `undefined`, Chromium 159 gives `function`). It
   therefore takes the fallback, `setTimeout(warmLibrarySheets, 1500)` (`src/app/library/lazySheets.tsx:102-104`).
   Chromium uses `requestIdleCallback` with a 4 s timeout (lines 91-97).
3. **The test goes offline.** Base line 377 (`device.context.setOffline(true)`) runs about 0.8–1.6 s after the
   library mounts. The window closes at line 399 (`setOffline(false)`).
4. **The imports fail.** The timer fires inside the window. `warmLibrarySheets()` (lines 85-87) calls five
   `warm()`s, one for each of the imports at lines 62-76. Each goes through Vite's preload helper, built into
   `library-BcHMji6d.js` as `l(()=>import('./NewNotebookSheet-DhfQdgdM.js').then(e=>e.NewNotebookSheet), deps)`.
   - Requests that failed: `NewNotebookSheet-DhfQdgdM.js`, `OperationSheet-BircaoMQ.js` (shared by the Name, Move
     and Tags sheets), `SmartViewSheet-CfcTlnAH.js`, and their shared preload dependency `FolderPicker-C4CLXxlm.js`.
   - All failed with "WebKit encountered an internal error".
5. **Each failure dispatches `vite:preloadError`.** Vite 8.4.1's helper, as built into `global-BqMUz-nb.js`:

   ```js
   function i(e){let t=new Event(`vite:preloadError`,{cancelable:!0});
     if(t.payload=e,window.dispatchEvent(t),!t.defaultPrevented)throw e}
   … return e().catch(i)
   ```

6. **B14's listener reports the page as outdated.** `src/main.tsx:24-27` calls `event.preventDefault()` and then
   `pwaStatus.notifyPreloadError()`. That runs `src/app/pwaEvents.ts:134-136` → `reportOutdated` (198-204) →
   `src/app/pwa/updateController.ts:97-101` `onOutdated` → `flush().then(() => setAnotherTab(true))`.
   - Stack captured in the page: `setAnotherTab@main-6Hnk8Wjd.js:2:109550` ←
     `@main-6Hnk8Wjd.js:2:127266`.
   - The second frame is `t.setOutdatedHandler(e=>{l().then(()=>{i.getState().setAnotherTab(!0)})})`.
7. **The banner covers the chip.** The `anotherTab` SafetyBanner (`src/ui/status/SafetyBanner.tsx:124-131, 202-206`;
   copy in `src/ui/strings/en.ts:224-225`) has Reload and no dismiss. It sits in the fixed status host:
   - **Position:** top = `--size-toolbar-height` 52 + `--space-8` 32 = 84 px (`src/app/status/StatusHost.module.css`
     `.host`), centred.
   - **Width:** `min(680px, 100vw - 40px)` (`src/ui/status/Status.module.css:24`).

   At 820 pt portrait, the banner box `{x 70, y 84, w 680, h 63}` covers the header's sync chip
   `{x 565.9, y 72.6, w 85.6, h 44}`, and `elementFromPoint(chip centre)` returns the banner. In the CI run,
   `openSyncPanel(device.page)` (base line 427) retried the click from 9.2 s until the 720 s timeout. The project has
   no action timeout.

**Ruled out:**

- **`controllerchange`.** The page has no controller. The console shows "Service Worker registration blocked by
  Playwright", and `notifyControllerChange` returns early without `hadController` (`src/app/pwaEvents.ts:127`).
- **IndexedDB `versionchange` / `blocked`.** Both were instrumented and never fired.
- **Boot `VersionError`.** The app was fully booted, and the stack above is the outdated handler.

## Relation to earlier findings

- **The offline banner is a known open issue.** `docs/KNOWN_ISSUES.md:434-436` (B14, from `docs/notes/sync-train.md`
  round 2, open issue 1) says a chunk that fails offline raises the outdated banner, and that "whether it shows only
  once is unverified". It shows once and stays: one banner after 7 events ("offline and back" below), because
  `anotherTab` is a boolean and the banner has no dismiss.
- **The `undefined` resolve is known too.** `docs/KNOWN_ISSUES.md:421-433` (B14, U1) lists the loaders it breaks and
  suggests a helper that turns `undefined` into a rejection in every loader, plus a screen error boundary. P1b and P1c
  below remove the `undefined` at its source instead (offline, or always).
- **Correction: the lazy sheets are not safe.** `docs/notes/sync-train.md` round 2 §D ("Already safe") says of
  `src/app/library/lazySheets.tsx:29-36` that "the `TypeError` from `m.X` rejects `load()`". In the built code,
  `.then((m) => m.X)` sits inside the preload callback (`library-BcHMji6d.js`:
  `l(()=>import('./NewNotebookSheet-DhfQdgdM.js').then(e=>e.NewNotebookSheet),deps)`). The failed import never
  reaches `m.X`, `load()` resolves `undefined`, and the sheet renders React #130 (verified, run 4). The sheets belong
  in the KNOWN_ISSUES group that crashes the page.
- **The cover was already hardened** for `undefined` and for a rejection (`48de910`, in `c8ac422`). The banner it
  raises is the part still open.
- **A neighbouring sheet issue.** `docs/KNOWN_ISSUES.md:291-295` (P1, Q2): a cold sheet open whose chunk is rejected
  leaves an empty panel. Its suggested fix (close, and toast the existing `library.operationFailed` copy) could ride
  with P2.
- **One more loader of the same family.** `docs/KNOWN_ISSUES.md:545-549` (B13, B14): when the `install` chunk fails,
  a theme change in that session is not saved. It already points at the lazy-loader follow-up (P4).
- **This failure's own entry.** `docs/KNOWN_ISSUES.md:756-760` (T9a, B14, B11w) records #350 with "a lazy chunk
  failing while the device is offline" as the leading guess. This note verifies it and names the chunks.

## Evidence

### The CI failure's own trace (train 9, `50038de`, test #350)

`trace.zip` **does contain the second device's context** (`1-trace.trace`, `1-trace.network`). The brief said it
covered the first context only; that is not the case. I read it with Python `zipfile`. Times are seconds from that
context's start:

| t (s) | Event |
| --- | --- |
| 0.266 | `goto` |
| 4.257 | `setOffline(true)` |
| 4.731–4.734 | `NewNotebookSheet-DhfQdgdM.js`, `FolderPicker-C4CLXxlm.js`, `OperationSheet-BircaoMQ.js` and `SmartViewSheet-CfcTlnAH.js` fail: "WebKit encountered an internal error" |
| 4.767 | 4 × console "Failed to load resource" |
| 4.819 | `setOffline(false)` |
| 5.48 | `search-CEd5Pvwr.js` (B10 search worker script) 200 |
| 7.92 | `text-Dm6KNZPV.js`, `pdfjs-DP3U9cqF.js` (B7 PDF text job) 200 |
| 8.973 / 9.168 | click "Sync issue" / Escape |
| 9.198 → end | click `button[data-sync-state]`: blocked by `#nen-overlay-host` until the timeout |

### Local diagnostics (temporary, uncommitted, now reverted)

The diagnostics, all on the second device, were:

- an init script that logs `vite:preloadError` (with `navigator.onLine`), `offline` / `online`, IndexedDB `blocked` /
  `versionchange`, and every `anotherTab` flip with a stack;
- Node-side `console`, `pageerror`, `request` and `requestfailed` listeners, plus step marks;
- before `openSyncPanel`, the chip and banner boxes, an `elementFromPoint` check, a list of the controls under the
  banner, an attempt to open the New notebook sheet, and a re-import of each failed URL.

A **force mode** holds the second device offline until a sheet chunk request fails (10 s cap) and turns a
reproduction into an immediate failure. Natural run r0 (the failing run), in ms from the test's start:

```text
   3289 status store ready (library boot)        4858 MARK setOffline(true) begin
   4924 request script …/NewNotebookSheet-DhfQdgdM.js   (+ FolderPicker, OperationSheet, SmartViewSheet)
   4957 requestfailed …/NewNotebookSheet-DhfQdgdM.js WebKit encountered an internal error
   4958 [T9a] vite:preloadError onLine=false msg=Importing a module script failed.
   4958 [T9a] anotherTab=true  (stack: setAnotherTab ← main-6Hnk8Wjd.js:2:127266, the outdated handler)
   4988 4 more vite:preloadError, onLine=false      5214 window online / MARK setOffline(false) done
   7554 banner box {"x":70,"y":84,"width":680,"height":63}   7565 elementFromPoint(chip centre) -> anotherTab
```

Forced run (portrait, with the extra checks):

```text
  10591 controls covered by the banner: ["Open sidebar @80,73","Synced, sync details @566,73","Library options @660,73"]
  10796 pageerror Error: Minified React error #130; …args[]=undefined…   (after tapping New → New notebook)
  25853 re-import after online …/NewNotebookSheet-DhfQdgdM.js -> ok        (a direct import() works again)
```

The screencast frame at 11.18 s is a blank white page. The frame at 10.95 s shows the library with the banner, and
the one at 11.16 s shows the New menu.

### "Offline and back" shows the banner too, and passes

Same spec, "goes offline with the count of saved changes, then syncs them when the network returns" (base line 171).
It runs on the `page` fixture, also with service workers blocked, and goes offline right after `signedInWorld`. I
logged the same events on its page and read the banner after its last assertion:

| Runs | Failed while offline | `vite:preloadError` | Banner at the end |
| --- | --- | --- | --- |
| webkit-portrait r0, r1 | the cover chunk `LibraryCoverThumbnail-V4dyzWbz.js` (twice) and its CSS | not logged | count 1 |
| webkit-portrait r0, r1 | the 4 sheet chunks, then the cover chunk (twice) and its CSS | 7 per run, all `onLine=false` | visible, count 1 |
| chromium-landscape r0, r1 | the cover chunk (twice) and its CSS | 2 per run, `onLine=false` | visible, count 1 |

- The banner text read back was "NotEnoughNotes was updated in another tab", "Reload this tab so your notes stay up
  to date.", Reload. The flip has the same stack as in the quarantine test (`setAnotherTab` ←
  `main-6Hnk8Wjd.js:2:127266`).
- The cover chunk is requested by the first notebook card, which `seedNotebook` creates while offline
  (`src/app/library/coverThumbnail.tsx:27` → `loadLibraryCoverThumbnail`, `src/features/templates/boot.ts:175`).
  That makes this path deterministic. The sheet warm-up joined in only when the test reached the offline step early.
- Chromium's error names the URL ("Failed to fetch dynamically imported module: …"); WebKit's does not ("Importing a
  module script failed.").
- The test passed in all 6 runs: it never taps a control under the banner.

### What the caller gets when `preventDefault()` swallows the error

- **The import resolves `undefined`.** In Vite's helper, when the event is prevented, `i()` returns instead of
  throwing, so `e().catch(i)` resolves `undefined`. The `.then(e=>e.NewNotebookSheet)` sits inside the wrapped arrow,
  so `load()` resolves `undefined` too; it does not reject.
- **The lazy sheet is poisoned for the page's life** (`lazySheets.tsx:23-58`):
  - `warm()` sets `loaded = undefined` (lines 29-32).
  - The reset path for a rejected import (lines 33-35) never runs, despite the docstring's "A rejected import resets
    so the next open retries" (line 21).
  - Because `undefined !== null` (line 28), the sheet never retries.
  - `LazySheet` renders `createElement(undefined, props)` (lines 52-57), which is React #130.
  - All five sheets are affected: New notebook, Rename, Move, Tags and Smart view.
- **The whole app goes blank.** `src/main.tsx:88` creates the root with a plain `createRoot(rootElement)`, with no
  `onUncaughtError`. The only error boundary is `FillErrorBoundary` (`src/app/slots/index.tsx:218`), around slot
  fills. React 19 therefore unmounts the root; the evidence is the blank frame above.
- **The browsers do not cache the failure.** A standalone probe in Playwright WebKit 27.2 and Chromium 159 imported a
  module offline (it failed), reconnected, and imported it again. It loaded, with a fresh request, in both engines. The
  in-test re-imports above agree. So only the lazy sheet's caching makes the failure permanent.
- **Other callers with the same `undefined` exposure.** I read these in the code and the build but did not run them:
  - **B10 search runtime, `src/features/search/client.ts:46-70`.** It is built as
    `()=>i(()=>import('./runtime-Bi7Wb_7O.js'), deps)`. On `undefined`, the destructure in the fulfilled branch
    throws inside `.then`. The reset in the rejected branch (lines 65-68) only covers a rejected `load()`, so
    `loading` stays rejected and search is dead for the page's life. The file's line 4 says "A failed chunk load is
    retried on the next call".
  - **B10 in-thread worker fallback, `src/features/search/runtime.ts:67`.** It is built as
    `t(()=>import('./worker--ehkAowC.js').then(e=>e.createSearchRequestHandler()), deps)` and resolves `undefined`
    offline.
  - **B7 PDF text job, `src/features/pdf/lateBoot.ts:148`.** It is built as
    `await r(async()=>{let{createPdfTextJob:e}=await import('./text-Dm6KNZPV.js');…}, deps)`. Destructuring
    `undefined` throws; lines 163-166 rethrow it, and `src/features/pdf/boot.ts:72-74` logs `[b7.pdf] the PDF text
    job did not start`. Nothing restarts the job in that page life.
  - **Screens and settings sections use `React.lazy`:** `src/app/router/screenRegistry.tsx:53`
    `lazy(registration.load)` (the editor at `compose.ts:413`, settings at :420, the gallery at :430) and
    `src/app/settings/SettingsScreen.tsx:16-23`. An `undefined` module throws during render, which with no boundary
    blanks the app.
  - **Scale.** The e2e build has 70 main-thread `x(()=>import(…))` sites wrapped by the helper (grep of
    `dist-e2e/assets`).
- **`preventDefault()` does not stop a reload.** Vite never reloads on this event. Preventing it only turns the
  rejection into an `undefined` resolve; not preventing it lets each caller's reject or retry path run.

### Other chunks raise the same banner (forced offline hold with the sheets already loaded)

| Run (webkit-portrait, forced 10 s hold) | Result |
| --- | --- |
| T1: wait for the 4 sheet chunks, then go offline (repeat 2) | **2/2 still reproduced.** 355 ms after going offline, the search worker script `search-CEd5Pvwr.js` failed. The B10 runtime then fell back to `import('./worker--ehkAowC.js')`, which failed → `vite:preloadError` → `anotherTab`. At about +2.7 s, B7's `text-Dm6KNZPV.js` (and `pdfjs-`, `hostStore-`, `errors-`, `matrix-`) failed → another `vite:preloadError`. |
| T2: wait for every lazy boot load, then go offline (repeat 2, poll condition too strict so it waited the full 30 s) | **2/2 passed.** No failed request and no banner during the 10 s hold. |
| T2 with the corrected condition (4 sheet chunks + `search-*` + `text-*` + `pdfjs-*`) (repeat 3) | **3/3 passed.** Every lazy boot load was seen 0.2–2.0 s after the first sync, at load 40–60. No failed request and no banner during the 10 s hold. |

From the status store being ready, the sheets load at about +1.5 s, B10's search at about +2.3 s and B7's text job at
about +4.6 s. In the CI trace the gaps were the same: sheets 4.73 s, search 5.48 s, B7 7.92 s. With T1, the window
(0.3–0.6 s) would start at about sheets + 0.4 s and B10 loads at about sheets + 0.78 s, so T1 only moves the race.

### P1b, emulated without a rebuild

**Method.** No `src/` change and no rebuild. A temporary init script on the tested page adds a `vite:preloadError`
listener before `src/main.tsx` adds its own. While `navigator.onLine` is false, it calls
`event.stopImmediatePropagation()`, so main.tsx's listener does not run: nothing reports the page as outdated, and
nothing calls `preventDefault()`. Vite's helper then throws and the import rejects, as it would with P1b. Online events
pass through unchanged.

| Run (temporary diagnostics) | Result |
| --- | --- |
| Quarantine test, forced hold, webkit-portrait, repeat 2 | **2/2 passed.** The 5 sheet imports failed offline (5 events, all `onLine=false`). No banner before `openSyncPanel` or at the end, no page error, `device.errors()` empty. After reconnecting, New notebook opened its sheet in both runs. |
| "Offline and back", webkit-portrait, repeat 2 | **2/2 passed.** The cover chunk failed offline (one event, `onLine=false`). No banner at the end. The cover chunk and its CSS loaded again within 40 ms of reconnecting (the `online` retry in `coverThumbnail.tsx`). |
| "Offline and back", chromium-landscape, repeat 2 | **2/2 passed**, the same. |

- The error guard (`e2e/support/test.ts:110-123`) fails a test on any console error or page error it does not
  expect. It found none in the four "offline and back" runs (Chromium reports an unhandled rejection as a page
  error). In the quarantine runs, `device.errors()` was empty.
- Two earlier WebKit attempts failed for reasons outside P1b:
  - In the first, my end-of-test read of the banner text (`locator.textContent()`) waited for a banner that no longer
    existed, until the 240 s timeout. The test's own assertions had all passed by then.
  - In the second, both WebKit pages closed at 06:20:08 UTC. In the same second, the kernel log shows three
    `chrome-headless-shell` processes that were not mine ending with `trap int3`. So something outside this task
    stopped browser processes on the server. The rerun, with nothing changed, passed 2/2.
- This checks P1b's premise: no banner offline, and the callers recover when the import rejects. It does not test
  the final code.

## Reproduction

| Run | Project | Mode | Result |
| --- | --- | --- | --- |
| 1 | webkit-portrait | natural, `--repeat-each=3`, load 21–32 | **1 of 3 failed.** Banner over the chip, same chain. |
| 2 | webkit-portrait | forced, repeat 3 | **3 of 3 reproduced** |
| 3 | webkit-landscape | forced, repeat 2 | **2 of 2 passed** with the false banner visible for the rest of the test |
| 4 | webkit-portrait | forced + covered controls + New-notebook check, repeat 1 | **Reproduced.** React #130, blank page. |
| 5–7 | webkit-portrait | forced + candidate test fixes T1 / T2 | see the table above |
| 8 | webkit-portrait | "offline and back", banner read at its end, repeat 2, run twice | **4 of 4 passed with the false banner** |
| 9 | chromium-landscape | the same, repeat 2 | **2 of 2 passed with the false banner** |
| 10 | webkit-portrait | quarantine test, forced, P1b emulated, repeat 2 | **2 of 2 passed**, no banner, the sheet opens after reconnecting |
| 11 | webkit-portrait, chromium-landscape | "offline and back", P1b emulated, repeat 2 each | **4 of 4 passed**, no banner, the cover loads again on reconnecting |
| 12 | webkit-portrait | `b11w-sync-layout.spec.ts:143`, natural, repeat 1 | **1 of 1 passed with the false banner** |
| probe | WebKit 27.2, Chromium 159 | import offline → reconnect → import | both fetch again and load (no cached failure) |

**CI history.** The test passed on webkit-portrait in `t9-snap-20261209-004613` (`c8ac422`, 40.7 s),
`train-20261208-184859` and `train3-20261208-171408`, and failed only in `train9-20261209-042728` (12.1 min).

## Why only portrait, and why under load

- **Portrait.** The banner is centred at y 84 and is up to 680 pt wide. At 820 pt portrait, the sync control is the
  header chip, under the banner. In landscape the sync control is the sidebar row `{x 37, y 683, w 234, h 44}`, which
  the banner (x ≥ 250, y 84–147) does not reach. So the landscape test passes even with the false banner showing
  (run 3). That is why only webkit-portrait failed.
- **WebKit.** On WebKit the warm-up is a fixed 1.5 s timer. On Chromium it is `requestIdleCallback` (4 s cap), which
  fires at a different, usually earlier, point, and the Chromium projects passed.
- **Load.** The race needs the timer to fire inside the window: "library mount → `setOffline(true)`" must be just
  under 1.5 s plus timer lag, and the window must cover the gap. Local natural runs:

  | Run | Mount → offline | Window | Warm-up request at | Result |
  | --- | --- | --- | --- | --- |
  | r0 | 1569 ms | 4858–5214 ms | 4924 ms | inside → **fail** |
  | r1 | 1084 ms | 3916–4259 ms | 4404 ms | after → pass |
  | r2 | 760 ms | 3262–3594 ms | 4014 ms | after → pass |

  - Load stretches both numbers. The steps before going offline (sign-in, first sync) take longer, and the window
    holds device 1's `addStrokes` + `syncNow` + Drive poll + fault injection: about 0.35 s locally, 0.56 s in CI at
    load 27–35.
  - Load also delays timers. It is not required, though: it reproduced at load 20–30.

## Which merges

| What | Commit | Merge | In `c8ac422`? |
| --- | --- | --- | --- |
| Lazy library sheets with idle warm-up (P1 slice B, train 6) | `240ffce` | `d076255` | yes |
| `vite:preloadError` → `anotherTab` (B14) | `e04db6d`, `437cd9f` | `3ae30bc` | yes |
| The test and `serviceWorkers: 'block'` (B11w) | `20f0a36` | `646b432` | yes |
| Lazy cover chunk (B4 pages) and its `undefined`-safe loader (sync train): the "offline and back" trigger | `e268955`, `48de910` | — | yes |
| B10 search runtime boot load (second trigger) | — | `c77b2c8` (train 9) | no |
| B7 PDF late boot text job (third trigger) | — | `fef1738` (train 9) | no |

- **The CI failure's race predates train 9's late merges.** All three ingredients are ancestors of `c8ac422`, so that
  earlier pass was the race going the other way.
- **B7 and B10 widened the exposure.** They added two more boot-time lazy loads that raise the same banner when the
  device is offline at that moment (verified, T1 run). Whether they also shifted the timing so the sheet warm-up lands
  in the window more often is **unverified** but plausible: they add CPU work on the second device before it goes
  offline.

## Classification: both

### Product bug

- **Who.** A user on any page that no service worker controls. With `clientsClaim: false` (ruling R1) that covers:
  - the whole first session after the first visit or install;
  - the first launch of a home-screen copy, if iPadOS gives it its own storage (**unverified**);
  - after site data is cleared or evicted;
  - wherever service-worker registration fails.

  Controlled pages are safe: every JS chunk is precached (`vite.config.ts:248`, 5 MiB cap; the largest chunk is
  1.38 MB).
- **Trigger.** There is no network when a lazy chunk is fetched for the first time:
  - the sheet warm-up, about 1.5 s after the first library render on Safari;
  - the first notebook card's cover thumbnail, when that card appears offline (deterministic: "offline and back");
  - B10's search runtime at the first quiet moment;
  - B7's text job, a few seconds after idle;
  - the first open of any lazy screen or feature: the editor, settings sections, PDF import and export.

  The HTTP cache may serve chunks fetched earlier while offline on a real device (**unverified**).
- **What they see:**
  - a false "NotEnoughNotes was updated in another tab" banner with only Reload, which in portrait covers the sync
    chip, Open sidebar and Library options;
  - the failed feature broken for that page's life: New notebook, Rename, Move, Tags or a smart view blanks the app
    (React #130, verified); search stops; the PDF text job does not start;
  - pressing Reload while still offline works only if the service worker has finished installing. Otherwise Safari
    shows its offline error page (**unverified on a device**).
- **What is not lost.** Notes are safe in IndexedDB, and the handler flushes before it raises the banner.
- **Likelihood: uncommon, but not a narrow race.** It needs a page that no service worker controls (the first
  session) and no network when a chunk is first needed. On that path it is deterministic: creating the first notebook
  offline raises the banner every time ("offline and back", 6/6, both engines). Many features are lazy, and the
  consequence (a false update claim, and a blank app if a sheet is then opened) is severe.

### Test exposure

- `test.use({ serviceWorkers: 'block' })` (base line 45) and `e2e/sync/app.ts:352` keep the second device
  uncontrolled for its whole life.
- Its fresh boot after sign-in puts the boot-time lazy loads right next to the test's offline window (base lines
  377–399).
- `e2e/p1-lazy-chunks.spec.ts:145-147` already waits 1500 ms "for the idle warm-up" before going offline, but on a
  controlled page.
- Other specs that go offline with service workers blocked:
  - `b11w-sync-status.spec.ts:181` ("offline and back"): the false banner shows at its end in 6 of 6 runs (verified,
    above). It passes because it never taps under the banner.
  - `b11w-sync-layout.spec.ts:143`, the `[SYNC-3]` test "the Library sync control fits off, synced, offline and in
    Reconnect": it goes offline at line 194 and seeds its first notebook at line 196, the same cover path.
    - Checked once on webkit-portrait: it passed, with the banner visible from the offline checks to the end.
    - Failed while offline: the cover chunk, and B7's text job chunks (`text-`, `pdfjs-`, `errors-`, `hostStore-`,
      `matrix-`).
    - It passes because nothing taps under the banner, and the R10 geometry gate and axe both pass with it.
    - With `SHOTS=1`, its `library-offline` and `library-reconnect` screenshots would show the false banner (by
      reading; not captured).
    - The test runs in 7 projects: the three main ones and the four `@layout` ones (`playwright.config.ts`).

## Proposed fixes (as written before your ruling)

Your ruling (`msg_7baf2440d338`) approved P1b, P2 with the close-and-toast addition, and T3. P1a and P1c were refused
for train 10, and P1c and P1d are logged as follow-ups. P3 goes to D4b, and T2 is not needed. What was built is in
"Fix (train 10)".

### P1 — an offline `vite:preloadError` claims no update (product; changes B14 §2, so it needs your ruling)

**Change.** In `src/app/pwaEvents.ts` `notifyPreloadError()`:

- Report outdated only when `navigator.onLine !== false`. The module already reads `navigator.onLine` in
  `checkForUpdate`, line 187.
- Return whether the caller should prevent the event.

`src/main.tsx:24-27` then becomes `if (pwaStatus.notifyPreloadError()) event.preventDefault();`. The e2e hook
(`src/app/pwa/e2e.ts:53-57`) dispatches a real event, so it goes through the same path.

**Variants:**

- **P1a.** Keep `preventDefault()` always and only skip the banner offline. Imports still resolve `undefined` offline,
  so P2 and the P4 caller fixes become mandatory.
- **P1b (recommended).** Offline, skip the banner **and** do not prevent: the import rejects with the browser's error,
  and each caller's existing reject path runs:
  - the lazy sheet resets and retries on the next open;
  - the cover keeps its plain fill and retries on `online` (already handled, `48de910`);
  - B10's `client.ts` resets `loading`;
  - B7 logs.

  Online behaviour is unchanged, so `e2e/pwa-shell.spec.ts:519` (`prevented` equal to `[true, true]`, in the test at
  :508) stays.
- **P1c.** Never prevent, online included, and gate only the banner. This is the cleanest (no `undefined` anywhere),
  but it is a wider B14 change, and the `pwa-shell.spec.ts:519` assertion flips to `[false, false]`.

**What the user gets instead (P1b + P2).** No banner while offline. A lazy feature that could not load does nothing
for that tap, as with the sheet's documented cold-open path, and works on the next tap once online. No new copy.

- Telling the user "this needs a connection the first time" would need owner copy. I do not propose it; the sync
  chip already shows Offline.
- A genuine update cannot arrive while offline. The multi-tab case, where another tab activates a new worker and this
  tab's chunks vanish, still raises `anotherTab` through `controllerchange` (`src/app/pwaEvents.ts:122-131`).

**Residual risk.** `navigator.onLine` stays true behind captive portals and on Wi-Fi without internet, so the false
banner can still appear there; so can a load that fails in the last instant before `onLine` turns true again (not seen
in these runs). A stronger option, **P1d**, raises the banner only after confirming that a new build is live. One way
is to fetch `index.html` with `cache: 'no-store'` and compare the entry script hash; the URL-based check is not
portable, because WebKit's error carries no URL. P1d is more code and a design decision; I suggest it as a follow-up
only.

**Files:**

- `src/app/pwaEvents.ts`
- `src/main.tsx`
- `src/app/pwaEvents.test.ts`
- `e2e/pwa-shell.spec.ts` (a new offline case next to the test at :508)
- `docs/task-specs/B14.md` §2 wording, if you want the spec updated

**Risk:** low. The change is small and gated on `onLine`, and online behaviour is identical. With P1b, a caller that
copes with `undefined` but leaves a rejection unhandled would now raise an unhandled rejection offline. The callers
read here handle it (the sheets, the cover, B10's `.catch`, B7's warning), and the e2e error guard
(`e2e/support/test.ts:118`) would report any other one in the offline specs.

**Tests:**

- **Unit:** offline → no outdated report and `false` (do not prevent); online → report and `true`. Stub
  `navigator.onLine`.
- **E2E (`pwa-shell.spec.ts`, Chromium + WebKit):** `context.setOffline(true)`, then `__nen.pwa.preloadError()`
  returns `false` and no banner appears within 1 s. Online, the existing case is kept.
- **E2E, natural path:** T3's banner check at the end of "offline and back" fails today in 6 of 6 runs on both
  engines, so it is P1's regression test. With P1b emulated, the banner count there was 0 in 4 of 4 runs.

### P2 — lazy sheets cannot be poisoned (product; P1 slice B code; no B14 change)

**Change.** In `src/app/library/lazySheets.tsx`, treat a `load()` result that is not a component as a failure: reset
`pending` and keep `loaded = null`. Then warm again on `window` `online`: either inside `warmLibrarySheetsWhenIdle`,
which already returns the cleanup used at `index.tsx:247`, or in that effect. This removes the React #130 blank screen
in both cases, offline and a genuine outdated tab, whatever is ruled for P1.

**Files:**

- `src/app/library/lazySheets.tsx`
- a new `src/app/library/lazySheets.test.tsx`
- possibly `src/app/library/index.tsx:247`

**Risk:** low and local.

**Tests:**

- **Unit:** `load` resolves `undefined` and then a component. The first open renders nothing, `warm()` retries, and
  the second open renders the sheet. A rejection still resets. An `online` event re-warms.
- **E2E (`webkit-portrait` and `chromium-landscape`):** with service workers blocked, go offline before the warm-up
  and wait for a sheet chunk `requestfailed`. Reconnect, open New notebook: the sheet opens and there is no
  `pageerror`.

### T — test changes (`e2e/b11w-sync-status.spec.ts`)

- **T3, fail fast (recommended in any case).**
  - Assert `await expect(device.page.locator('[data-safety-banner="anotherTab"]')).toHaveCount(0)` right before
    `openSyncPanel(device.page)` (base line 427).
  - Add the same assertion at the end of "offline and back" (base line 199), and after the `library-offline` checks
    in the `[SYNC-3]` layout test (`e2e/b11w-sync-layout.spec.ts:202`). Both fail today, so they land with P1. If P1
    is refused, leave them out: the banner is then the specified behaviour on those paths.
  - A recurrence then fails in seconds with a clear message, instead of a 12-minute hang.
- **With P1b in place, no timing wait is needed.** The offline window can no longer raise the banner, and failed
  loads retry. I recommend T3 + P1b + P2.
- **Only if P1 is refused, T2: wait for every lazy boot load before `setOffline(true)`.**
  - Poll `performance.getEntriesByType('resource')` until it has the 4 sheet chunks (`NewNotebookSheet-`,
    `OperationSheet-`, `SmartViewSheet-`, `FolderPicker-`), `/search-`, `/text-` and `/pdfjs-`.
  - Verified above with the 10 s forced hold.
  - It cost 0.2–2.0 s per run after the first sync (load 40–60) and depends on chunk names, so any future boot-time
    lazy load reopens the race.
- **T1 (wait for the sheets only) is not enough** (verified: it moves the race to B10).
- **Risk:** T3 none; T2 low but brittle.
- **Tests:** `--repeat-each=5` of each changed test on webkit-portrait, webkit-landscape and chromium-landscape (one
  command per project, outside the queue), plus the forced-hold variant as a temporary local check, plus the full
  train 10 CI through the queue.

### P3 — the banner covers the library header in portrait (design or owner ruling; not for train 10)

The status host is fixed at 84 px and centred. On the library at portrait widths it overlaps the header's sync chip,
Open sidebar and Library options. `anotherTab` has no dismiss, so all three stay unreachable.

The R10 gate (`e2e/support/geometry.ts`, used by `pwa-shell.spec.ts:531`) checks hit sizes, clipping and the
window-control and skip-link overlaps, but not banners covering controls, so it passes.

**Options:**

- move the host below the library header;
- add a dismiss (copy → owner);
- accept it as is: for a real update, Reload is the action.

### P4 — follow-ups (separate tasks)

- **B10** (`client.ts:46-70`, `runtime.ts:67`) and **B7** (`lateBoot.ts:148`): handle a failed lazy load, `undefined`
  included if P1a is chosen, so that search and the PDF text job retry later.
- **A root error boundary** or `createRoot(…, { onUncaughtError })` in `src/main.tsx:88`, so one render error cannot
  blank the app. The fallback UI needs design and copy.
- **Optional:** an `actionTimeout` in `playwright.config.ts`, so that a covered control fails fast in every spec. This
  is a global change, so I am only flagging it.

## Commands run during the triage (all `. scripts/env.sh` first, `nice -n 10`, `timeout`, port 5946, one spec)

- **Natural run:** `E2E_PORT=5946 E2E_WORKERS=2 nice -n 10 timeout 1800 npx playwright test
  e2e/b11w-sync-status.spec.ts:<line> --project=webkit-portrait --repeat-each=3 --workers=2` → 1 failed, 2 passed.
- **Forced runs, same command with `T9A_FORCE=1`:**
  - portrait, repeat 3 → 3 reproduced;
  - landscape, repeat 2 → 2 passed (banner visible);
  - portrait, repeat 1 → reproduced (React #130).
- **Candidate test fixes:**
  - `T9A_FORCE=1 T9A_FIX_T=1` (T1), portrait, repeat 2 → 2 reproduced;
  - `T9A_FIX_T=full` (T2, strict condition), repeat 2 → 2 passed;
  - T2 with the corrected condition, repeat 3 → 3 passed.
- **"Offline and back" check:** a temporary logger and a banner read after the test's last assertion, then
  `E2E_PORT=5946 E2E_WORKERS=2 nice -n 10 timeout 900 npx playwright test e2e/b11w-sync-status.spec.ts:<line>
  --project=webkit-portrait --repeat-each=2 --workers=2` (run twice: 4 passed, banner in all 4) and the same with
  `--project=chromium-landscape` (2 passed, banner in both).
- **P1b emulation (`T9A_P1B=1`, same commands):**
  - `T9A_FORCE=1 T9A_P1B=1`, quarantine test, webkit-portrait, repeat 2 → 2 passed;
  - "offline and back", webkit-portrait, repeat 2 → 2 passed (after the two failed attempts explained above);
  - "offline and back", chromium-landscape, repeat 2 → 2 passed.
- **Layout test:** a temporary logger in `e2e/b11w-sync-layout.spec.ts`, then `E2E_PORT=5946 E2E_WORKERS=2 nice -n 10
  timeout 900 npx playwright test e2e/b11w-sync-layout.spec.ts:143 --project=webkit-portrait --repeat-each=1
  --workers=2` → 1 passed, banner visible.
- **Probes in `/tmp` (deleted):**
  - `requestIdleCallback` in Playwright WebKit / Chromium;
  - module re-fetch after an offline failure (a Node `http` server on 5946 + Playwright) → both engines fetch again.
- **Static analysis:** the CI trace (`1-trace.trace`, `1-trace.network`) parsed with Python `zipfile`, since `unzip`
  is not installed; `dist-e2e/assets` grepped (the preload helper, call sites, mapDeps); `git merge-base
  --is-ancestor` for the merge table.
- **Not run:** no `src/` change and no rebuild, so `dist-e2e/` is untouched; no Vitest; nothing through the queue.

## Files changed by the triage

- `docs/notes/T9a.md` (this note). Nothing else. The spec diagnostics (in the quarantine test, in "offline and
  back" and in the `[SYNC-3]` layout test) were reverted with `git checkout`.
- **Suggested for the coordinator's files** (I did not edit them), in `docs/KNOWN_ISSUES.md`. The suggestions at the
  end of "Fix (train 10)" replace these:
  - line 435: mark "whether it shows only once" as answered (once, and it stays: no dismiss);
  - line 421: add the lazy sheets to the group that crashes the page;
  - lines 756-760: replace the guess with the cause (the sheet warm-up in the offline window; see this note), and add
    the `[SYNC-3]` layout test and "offline and back", which show the same banner and pass.

## Open issues and unverified points

- **Real iPad behaviour** is not checked on a device: Safari's offline page on Reload, the HTTP cache serving chunks
  offline, and home-screen storage.
- **Whether B7 and B10 shifted the warm-up timing** (as opposed to adding triggers) is unverified.
- **The forced run's `error-context.md` page snapshot** shows a library with no banner. It is most likely the first
  device's `page` fixture, because the failure there was my thrown error, not a page action. It does not show the
  second device recovering (**unverified**).
- **Browser processes stopped from outside at 06:20:08 UTC.** The kernel log shows three `chrome-headless-shell`
  processes ending with `trap int3`, and my two WebKit pages closed in the same second. It did not come from this
  task. Runs in other worktrees at that moment may have failed for the same reason.
- **The quarantine test's race on Chromium** was not reproduced (its warm-up uses `requestIdleCallback`). The banner
  itself is reproduced on Chromium in "offline and back" (the cover chunk), and the module re-fetch by the probe.
