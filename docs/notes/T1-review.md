VERDICT: PASS

# T1 review: E2E load hardening (independent reviewer)

- **Commit reviewed:** `ac26765` on `Kav-1n/t1-e2e-load` (reviewed on child branch `Kav-1n/t1-review`). Diff base: `1d6470d` (`git diff 1d6470d...ac26765 -- e2e docs/notes/T1.md`: 8 files).
- **Reviewer:** Antigravity Gemini 4 Carbon (different model family from the builder, `claude-sonnet-5-5`). Review date: 2026-12-08 (UTC).
- **Scope:** `docs/task-specs/T1.md` Rules, Deliverables, Allowed paths, and coordinator rulings (merge-train CI replacement, LIB-5 best-of-3, `b2w-boot.spec.ts:465` `VersionError` write-up).

**Summary:** Every hunk complies with `T1.md` Rules. Zero assertions, expected values, or budgets were weakened; no `test.skip`, `test.fixme`, `test.slow`, retries, or fixed sleeps were added; all test titles and PRD/project tags are intact; every timeout increase is ≤ 15 s on a genuine readiness/settle condition with an explanatory comment; and the builder's non-merge commits (`15bcc02`, `ca4a916`, `48d91de`, `291989e`) touch only allowed paths. All five hardened specs passed on `webkit-landscape` and `shell.spec.ts` passed on `chromium-landscape` under live 8-vCPU load 44.6–58.5.

**Counts:** 0 blocker, 0 major, 1 minor, 3 nits.

## Hunk audit (`git diff 1d6470d...ac26765 -- e2e docs/notes/T1.md`)

| # | File & lines (`ac26765`) | Change | Verdict |
|---|---|---|---|
| H1 | `e2e/support/settle.ts:1-45` | New module exporting `waitForAnimations(page, timeoutMs = 10_000)` and `waitForEditorReady(page, timeoutMs = 15_000)` | PASS (nit 3) |
| H2 | `e2e/support/README.md:15` | Documents `settle.ts` (`waitForAnimations`, `waitForEditorReady`) | PASS |
| H3 | `e2e/editor-core.spec.ts:2` | Imports `waitForAnimations` and `waitForEditorReady` | PASS |
| H4 | `e2e/editor-core.spec.ts:28-29` | `[INK-1][INK-2][HIST-1]` (`:8`): adds `waitForEditorReady(page)` after `page.reload()`, raises `strokeCount` poll timeout to `15_000` with comment; expected `1` unchanged | PASS |
| H5 | `e2e/editor-core.spec.ts:60-63` | `[GEST-1][PAGE-1]` (`:45`): adds `waitForEditorReady(page)` after `page.goto('./#/n/...')`, raises `editorViewport` zoom poll timeout to `15_000` with comment; `toBeCloseTo(zoom, 2)` unchanged | PASS |
| H6 | `e2e/editor-core.spec.ts:87,90` | `[APP-1][PAGE-1] @layout` (`:66`): adds `waitForAnimations(page)` before light and dark `expectNoAxeViolations(page)` | PASS |
| H7 | `e2e/library-core.spec.ts:31-70` | `[LIB-5]` (`:30`): fastest of 3 fresh-document runs (`about:blank` -> `open(page)`) `< 300` ms, every run asserts `#/n/<id>` in `readNavLog` and `dialog` count `0`, ruling comment at `:31-34` | PASS |
| H8 | `e2e/library-core.spec.ts:375-396` | `[LIB-3]` 1,000-notebook scroll (`:360`): polls `[scrollY, main.scrollTop]` until moved from `0:0` and stable (`timeout: 15_000`), then asserts `/^Bulk 09\d\d/` visible (`timeout: 15_000`); wheel `200_000`, `< 400` rendered count, and card navigation unchanged | PASS (nit 4) |
| H9 | `e2e/shell.spec.ts:3` | Imports `waitForAnimations` | PASS |
| H10 | `e2e/shell.spec.ts:36,58,85` | `[APP-1]` axe light/dark/reduced-motion (`:30`): adds `waitForAnimations(page)` before all 3 `expectNoAxeViolations(page)` calls; computed RGB checks unchanged | PASS |
| H11 | `e2e/shell.spec.ts:248,253` | `[APP-1] @layout` (`:213`): adds `waitForAnimations(page)` before light and dark `expectNoAxeViolations(page)` | PASS |
| H12 | `e2e/shell.spec.ts:319` | `[APP-1] @desktop` focus ring (`:259`): adds `waitForAnimations(page)` before `expectNoAxeViolations(page)` | PASS |
| H13 | `e2e/pwa-shell.spec.ts:4` | Imports `waitForAnimations` | PASS |
| H14 | `e2e/pwa-shell.spec.ts:367,373` | `[APP-1] Update ready waits for pen contact...` (`:349`): adds `waitForAnimations(page)` before light and dark `expectNoAxeViolations(page)`; existing `waitForTimeout(300)` at `:358` kept | PASS (nit 4) |
| H15 | `e2e/pwa-shell.spec.ts:449-454,465-475` | `[APP-1][D7]` (`:427`): bounds `Reload.click({ timeout: 5_000 }).catch(() => undefined)` with comment; wraps guarded `Retry` click (`alert.count() > 0`, `3_000` ms) + `'Update ready'` visibility (`10_000` ms) in `toPass({ timeout: 15_000 })`; alert, Export, `skipWaitingSent === 0`, `reloads === 0` unchanged | PASS (minor 1, nit 2) |
| H16 | `e2e/pwa-shell.spec.ts:496` | `[APP-1]` sibling-tab banner (`:478`): adds `waitForAnimations(sibling)` before `expectNoAxeViolations(sibling)` | PASS |
| H17 | `e2e/pwa-shell.spec.ts:541,555` | `[APP-1] @layout` banners (`:530`): adds `waitForAnimations(page)` before both `expectNoAxeViolations(page)` calls | PASS |
| H18 | `e2e/pwa-shell.spec.ts:594` | `[APP-1] @layout InstallCoachMark` (`:561`): adds `waitForAnimations(page)` before `expectNoAxeViolations(page)` | PASS |
| H19 | `e2e/b2w-boot.spec.ts:4` | Imports `waitForAnimations` | PASS |
| H20 | `e2e/b2w-boot.spec.ts:318,323` | `[APP-1][SYNC-1]` another-tab upgrade (`:271`): adds `waitForAnimations(page1)` before light and dark `expectNoAxeViolations(page1)` | PASS |
| H21 | `e2e/b2w-boot.spec.ts:357,362` | `[SYNC-1]` `failNextTx` Can't-save (`:332`, axe): adds `waitForAnimations(page)` before light and dark `expectNoAxeViolations(page)` | PASS |
| H22 | `e2e/b2w-boot.spec.ts:402-410` | `[SYNC-1]` `failNextTx` Can't-save (`:332`, Retry): wraps guarded `Retry` click (`alertBanner.count() > 0`, `3_000` ms) + `expect(alertBanner).toHaveCount(0, { timeout: 10_000 })` in `toPass({ timeout: 15_000 })`; post-reload stroke snapshot check unchanged | PASS (minor 1) |
| H23 | `e2e/b2w-boot.spec.ts:449,454` | `[SYNC-1][APP-1]` Storage full sheet (`:429`): adds `waitForAnimations(page)` before light and dark `expectNoAxeViolations(page)` | PASS |
| H24 | `e2e/b2w-boot.spec.ts:489,494` | `[APP-1][SYNC-1]` boot failure (`:465`, missing IndexedDB): adds `waitForAnimations(pageNoIdb)` before light and dark `expectNoAxeViolations(pageNoIdb)` | PASS |
| H25 | `e2e/b2w-boot.spec.ts:530,534` | `[APP-1][SYNC-1]` boot failure (`:465`, `VersionError`): adds `waitForAnimations(pageVer)` before light and dark `expectNoAxeViolations(pageVer)`; `VersionError` injection left as is per `T1.md` §7 | PASS |
| H26 | `docs/notes/T1.md:1-38` | Builder hand-off note covering per-test causes, changes, helpers, `Reload` `.catch` and `waitForTimeout(300)` rationale, `VersionError` write-up, and 10x WebKit repeat results | PASS |

### Specific protocol checks (Items 1–3)

- **Existing `waitForTimeout(300)` in `e2e/pwa-shell.spec.ts:358`:** Sound and pre-existing. The test (`[APP-1] Update ready waits for pen contact and the 150 ms quiet window`) holds an active pen contact via `scheduler.beginContact()`, triggers `needRefresh()`, and asserts that `Update ready` stays absent (`toHaveCount(0)`) across 300 ms (> 150 ms quiet window) before ending contact and asserting visibility. Proving a negative wall-clock invariant without fake timers requires waiting past the window. T1 added zero `waitForTimeout` or fixed sleeps.
- **`waitForAnimations` (`e2e/support/settle.ts:9-33`):** Filters `document.getAnimations()` by `a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().iterations ?? 1)`. CSS transitions (`iterations === 1`), finite CSS animations, and null-effect animations (`?? 1`) are all waited on; only animations with non-finite `iterations` (`Infinity`, i.e. infinite spinners/pulses) are ignored. Neither `waitForAnimations` nor any of its 20 callers catches errors: **when `timeoutMs` (default 10 s) expires, `page.waitForFunction` throws a `TimeoutError` and fails the test**. It cannot hide a stuck animation or silently let axe sample mid-transition state (unlike `axe.ts:27`'s internal `settleTransitions(page, 2_000).catch(() => undefined)`, whose 2 s swallow allowed mid-transition contrast failures under heavy load).
- **`waitForEditorReady` (`e2e/support/settle.ts:39-45`) and existing helpers:** Waits for `window.__nen.editor`, which `EditorScreen.tsx:113-123` installs only after `mountEngine(...).ready` resolves (after IndexedDB notebook/page hydration and viewport restoration) and deletes on unmount (`:136`). Zero existing files in `e2e/support/` were modified (`settle.ts` is new; `README.md` gained one doc line), so all existing callers keep identical behaviour.
- **Detaching-button clicks (`pwa-shell.spec.ts:448-475`, `b2w-boot.spec.ts:404-410`):** Both `Retry` blocks check `count() > 0` before clicking so a `toPass` retry after a slow-clearing banner does not fail searching for an already-dismissed `Retry` button, and then assert the effect (`alertBanner` count `0` or `'Update ready'` visible). On `pwa-shell.spec.ts:453`, adding `{ timeout: 5_000 }` to the pre-existing `.click().catch(() => undefined)` has a sound reason: `playwright.config.ts` sets no `actionTimeout`, so if `StatusHost` replaces `Update ready` with `Can't save` (after the 2 s save-error escalation) before `.click()` resolves `Reload`, an unbounded `.click()` hangs until the 120 s test timeout (the 116 s hang in the builder's trace). Subsequent assertions (`alert` text, `Export notebook` visible, `skipWaitingSent === 0`, `reloads === 0`, and `Update ready` returning after recovery) still prove D7 (see Nit 2).

## Playwright runs (`E2E_PORT=5921`, `E2E_WORKERS=2`, `nice -n 10`, 1 file per command)

Built once before the suite with `npm run build:e2e` (15 s, exit 0; `/` had 14 GB free).

| # | Spec file | Project | Result | Playwright duration (wall) | `uptime` 1m / 5m / 15m load (start -> end) | Notes |
|---|---|---|---|---|---|---|
| R1 | `e2e/editor-core.spec.ts` | `webkit-landscape` | **4 passed**, 0 failed | 1.2m (1m 22s) | `56.43, 50.78, 45.56` -> `56.01, 52.39, 46.59` | `@desktop` test filtered by `grepInvert` |
| R2 | `e2e/library-core.spec.ts` | `webkit-landscape` | **18 passed**, 0 failed | 3.1m (3m 21s) | `53.61, 52.98, 47.60` -> `44.75, 49.91, 47.50` | Both `LIB-5` (`:30`) and `LIB-3` (`:360`) green |
| R3 | `e2e/shell.spec.ts` | `webkit-landscape` | **5 passed**, 1 skipped | 55.5s (1m 02s) | `44.62, 49.21, 47.34` -> `51.67, 50.39, 47.87` | Pre-existing B0 WebKit offline-reload skip |
| R4 | `e2e/pwa-shell.spec.ts` | `webkit-landscape` | **16 passed**, 1 skipped | 2.0m (2m 05s) | `51.73, 50.49, 47.95` -> `56.09, 52.32, 48.93` | Pre-existing Chromium-only waiting-SW skip |
| R5 | `e2e/b2w-boot.spec.ts` | `webkit-landscape` | **7 passed**, 0 failed | 1.5m (1m 39s) | `56.16, 52.40, 48.97` -> `58.52, 54.28, 50.00` | Known unfixed `VersionError` test (`:465`) **did not fail** on this run |
| R6 | `e2e/shell.spec.ts` | `chromium-landscape` | **6 passed**, 0 failed | 24.5s (31s) | `55.97, 53.89, 49.92` -> `49.53, 52.53, 49.59` | Includes offline SW reload |

## Mutation probes (app code mutated, rebuilt, tested on `chromium-landscape`, restored with `git restore src/`)

| Probe | App mutation | Target spec | Outcome & failing line |
|---|---|---|---|
| M1a | `src/ui/status/SafetyBanner.tsx:160`: `Retry` button `onClick={() => undefined}` alone | `e2e/b2w-boot.spec.ts:332` & `e2e/pwa-shell.spec.ts:427` | **Both passed** (8.4 s and 4.9 s). Not caused by T1: after `clearFaults()`, `LocalStore.tx` (`src/storage/localStore.ts:447`) auto-retries `UnknownError` every ≤ 6.25 s (`RETRY_MAX_BACKOFF_MS = 5_000` ± 25%) without any `Retry` click (see Minor 1). |
| M1b | Same `SafetyBanner.tsx:160` no-op `Retry`, plus `src/app/services/statusFeeds.ts:57,99` holding `save === 'error'` until `onRetrySave` runs (isolating the `Retry` button + `toPass` loop from background auto-clear) | `e2e/b2w-boot.spec.ts:332` & `e2e/pwa-shell.spec.ts:427` | **Both failed as expected:** `e2e/b2w-boot.spec.ts:410:6` (`toPass` -> `:409` `expect(alertBanner).toHaveCount(0)`, received `1`) and `e2e/pwa-shell.spec.ts:475:8` (`toPass` -> `:472` `expect(...getByText('Update ready')).toBeVisible()`, element not found). Confirms T1's `if (count > 0)` `toPass` guard never passes vacuously. |
| M2 | `src/app/library/index.tsx:466-468`: `quickNote()` delayed by `window.setTimeout(..., 320)` | `e2e/library-core.spec.ts:30` (`[LIB-5]`) | **Failed as expected** at `e2e/library-core.spec.ts:68:87` (`expect(Math.min(...elapsed)).toBeLessThan(300)` — `Quick note open times (ms): 382.6, 339.2, 334.4`, received `334.4`). |
| M3 | `src/storage/docStore.ts:1403`: skip `opsStore.add` when `op.docId.startsWith('pg:') && op.userEdit` (stroke works in memory, lost across reload) | `e2e/editor-core.spec.ts:8` (`[INK-1][INK-2][HIST-1]`) | **Failed as expected** at `e2e/editor-core.spec.ts:29:67` (`expect.poll(() => strokeCount(page), { timeout: 15_000 }).toBe(1)` — `Expected: 1, Received: 0`). |

After M3, `git restore src/` restored every app file and `npm run build:e2e` regenerated the clean `dist-e2e/` bundle with identical chunk hashes.

## `VersionError` boot lead (`e2e/b2w-boot.spec.ts:465`, read-only analysis)

1. **How boot opens IndexedDB:** `src/main.tsx:68-73` (in `MODE === 'e2e'`) dynamically `await import(...)`s `@/app/e2eHooks` and `@/app/services/e2e`, then calls `prepareServicesE2e()` (`src/app/services/e2e.ts:166-178`). `prepareServicesE2e()` reads `globalThis.indexedDB` (`e2e.ts:173-174`), wraps it in `wrapBrowserIdbFactory`, and passes `{ indexedDB: servicesE2e.indexedDB }` into `runAppBoot` (`src/main.tsx:75-78` -> `src/app/services/boot.tsx:155-161` -> `openLocalStore` at `src/storage/localStore.ts:139-147`). `openLocalStore` calls `idbFactory.open('notenoughnotes', 1)` (`localStore.ts:244`). If `open` throws or rejects with `VersionError`, `ensureConnection` (`localStore.ts:301`) does **not** retry it (`VersionError` is neither `AbortError` nor in `isTransientConnectionError` at `localStore.ts:91-100`); `runAppBoot` catches it while `openingStorage === true` (`boot.tsx:231-244`), `classifyBootFailure` (`boot.tsx:39-41`) maps `error.name === 'VersionError'` to `'anotherTab'`, and `<BootFailureScreen reason="anotherTab" />` renders `"NotEnoughNotes was updated in another tab"`. App code has no retry or swallow bug on `VersionError`.
2. **Why the test's instance-level override likely vanishes in WebKit — (unverified):** In `e2e/b2w-boot.spec.ts:504-517`, `addInitScript` mutates an **own expando property** (`g.indexedDB.open = ...`) on the transient JS wrapper returned by WebKit's native `Window.prototype.indexedDB` WebIDL getter, without rooting that wrapper on `globalThis`: `origOpen` binds `g.indexedDB` and `g.indexedDB.open` closes over `origOpen`, forming an unrooted JS reference cycle. Between `addInitScript` (document start) and `prepareServicesE2e()` (`e2e.ts:173`), `boot()` awaits two dynamic module imports while JavaScriptCore parses ~600 KB of E2E chunks (`src/main.tsx:69-72`). **(unverified)** If WebKit's `JSIDBFactory` wrapper lacks custom-property reachability marking (`GenerateIsReachable`) in `DOMObjectWrapperMap`, an Eden/Full JSC garbage collection during module loading under heavy server load collects the unrooted `JSIDBFactory` wrapper; when `e2e.ts:173` later evaluates `globalThis.indexedDB`, WebKit allocates a fresh `JSIDBFactory` wrapper inheriting the unmodified `IDBFactory.prototype.open`, so `open('notenoughnotes', 1)` succeeds and boots to Library — even while a `window.__marker = true` property set in the same `addInitScript` (on the permanently rooted `JSGlobalObject`) remains `true`, and while Part 1 right above (`b2w-boot.spec.ts:471-475`, which redefines the descriptor on `globalThis` via `Object.defineProperty(globalThis, 'indexedDB', ...)`) never flakes.
3. **Proposed fix site (test-only, for Q3 — no app change needed):** At `e2e/b2w-boot.spec.ts:504-517`, replace the unrooted `g.indexedDB.open = ...` expando with `Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new Proxy(origIdb, { get(t, p) { ... } }) })` (rooting the proxy on `globalThis`, matching `:472`) or patch `IDBFactory.prototype.open` directly (or pre-seed `'notenoughnotes'` at version `2` before `pageVer.goto` so native IndexedDB emits a real `VersionError`).

## Findings

### 1. [minor] `b2w-boot` and `pwa-shell` Can't-save `Retry` E2Es pass even if `SafetyBanner`'s `Retry` `onClick` is a no-op (pre-existing)

- **Where:** [b2w-boot.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/e2e/b2w-boot.spec.ts#L399-L410), [pwa-shell.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/e2e/pwa-shell.spec.ts#L463-L475), interacting with [localStore.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/src/storage/localStore.ts#L431-L450) and [statusFeeds.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/src/app/services/statusFeeds.ts#L57-L59).
- **Evidence:** Probe M1a replaced `onClick={variant.onRetry}` with `onClick={() => undefined}` in `SafetyBanner.tsx:160`; both `b2w-boot.spec.ts:332` (8.4 s) and `pwa-shell.spec.ts:427` (4.9 s) still passed. Both tests inject `failNextTx('UnknownError', 10_000)` and call `clearFaults()` before clicking `Retry`. Because `UnknownError` is retried inside `LocalStore.tx`'s own `sleepOrAbort` loop (capped at `5,000 ms ± 25%` = ≤ 6.25 s) — and `onRetrySave` (`docStore.flush()`) only cancels `DocStore`'s non-transient `cancelCommitRetryTimer` (`docStore.ts:1767-1771`), not `LocalStore.tx`'s sleep — `LocalStore.tx` automatically commits within ≤ 6.25 s of `clearFaults()` regardless of `Retry`. (That background auto-commit right after `clearFaults()` is also why the alert was detaching mid-click in CI.) This is **not** a T1 weakening: `b2w-boot.spec.ts` already had `{ timeout: 10_000 }` in `1d6470d`, `SafetyBanner`'s `onRetry -> onRetrySave` wiring is unit-tested in `src/app/status/status.test.tsx:106-142`, and Probe M1b proved T1's `toPass` loop fails when `save === 'error'` requires `onRetrySave`.
- **Suggested fix:** Optional Q3 / B2w follow-up: if E2E should prove the `Retry` click itself triggered recovery rather than background auto-retry, inject a non-transient fault (e.g. `ConstraintError`) with a longer backoff or record an E2E counter on `onRetrySave` (and optionally let `DocStore.flush()` wake `LocalStore.tx`'s backoff sleep).

### 2. [nit] Under > 2 s load lag before `.click({ timeout: 5_000 })`, `pwa-shell.spec.ts:453` exercises banner preemption rather than `onReload()`'s flush abort

- **Where:** [pwa-shell.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/e2e/pwa-shell.spec.ts#L441-L461) and [StatusHost.tsx](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/src/app/status/StatusHost.tsx#L23).
- **Evidence:** `seedNotebook` with `failNextTx` starts `DocStore`'s 2 s `'saving' -> 'error'` watchdog at `:444`. Under normal timing (< 2 s to `:453`), `Reload` is still mounted and clicking it runs `pwa.applyUpdate()` -> `flushBeforeReload` -> `'aborted'`, verified by `skipWaitingSent === 0` and `reloads === 0`. Under heavy load (> 2 s between `:444` and `:453`), `StatusHost` has already replaced `Update ready` with `Can't save` (which has no `Reload` button), causing the pre-T1 unbounded `.click()` to hang 116 s. T1's `{ timeout: 5_000 }` fixes that hang without weakening `1d6470d`, though on those > 2 s runs `onReload()` itself is not called because the UI already hid `Reload` (`flushBeforeReload` is covered deterministically in unit tests).
- **Suggested fix:** Optional Q3 follow-up: arm the failing write inside `docStore.onBeforeFlush` right before clicking `Reload` so `Reload` is guaranteed visible at click time regardless of CPU load.

### 3. [nit] `waitForEditorReady` JSDoc states `page.goto()` generally, though direct `#/n/a` -> `#/n/b` hash switches could see the prior editor hook

- **Where:** [settle.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/e2e/support/settle.ts#L35-L45) and [EditorScreen.tsx](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/src/app/editor/EditorScreen.tsx#L120-L136).
- **Evidence:** Both T1 callers (`editor-core.spec.ts:28` after `page.reload()`, and `:60` after `Back to Library` + `expect(page.locator('.viewport')).toHaveCount(0)`) ensure `window.__nen.editor` is cleared before `waitForEditorReady` runs. A future caller navigating directly from `#/n/a` to `#/n/b` via `page.goto()` without leaving the editor first could briefly observe `#/n/a`'s `window.__nen.editor` before React commits the `notebookId` cleanup.
- **Suggested fix:** Clarify in `settle.ts`'s JSDoc that `page.goto()` callers must start from outside an open editor (or compare a `notebookId` field on `__nen.editor` if added later).

### 4. [nit] Redundant `settleTransitions` before `waitForAnimations` in `pwa-shell.spec.ts:372-373` and shared timeout comment in `library-core.spec.ts:394-396`

- **Where:** [pwa-shell.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/e2e/pwa-shell.spec.ts#L372-L373), [library-core.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/t1-review/e2e/library-core.spec.ts#L394-L396).
- **Evidence:** `waitForAnimations(page)` (10 s, all finite animations and transitions) subsumes `settleTransitions(page)` (3 s, `CSSTransition` only) on the line immediately above it (`pwa-shell.spec.ts:372`). In `library-core.spec.ts:394-396`, `{ timeout: 15_000 }` relies on the reason comments at `:375` and `:391` rather than repeating a comment on `:395`.
- **Suggested fix:** Optional cleanup next time those files are edited.

## Branch hygiene & `check-changed.sh`

- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` passed (`prettier --check`, `eslint --cache`, incremental `tsc` on all 4 projects, `vitest related`).
- `src/` restored clean via `git restore src/`; only `docs/notes/T1-review.md` committed on `Kav-1n/t1-review`.
