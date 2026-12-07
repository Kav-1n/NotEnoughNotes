VERDICT: FIX NEEDED

# B14 review: PWA shell (independent reviewer)

- **Commit reviewed:** `e04db6d` on `Kav-1n/b14-pwa`. Merge-base with `origin/Kav1n/feat-notenoughnotes-ipad-app` is `81f5534`. Change: 31 files, +2,707/−21 lines.
- **Reviewer:** Antigravity Gemini 4 Neon (different model family from the author, Claude Sonnet 5.5). Review date: 2026-12-07.
- **Scope:** B14 spec deliverables (`docs/task-specs/B14.md`, coordinator rulings 1–14, B11w amendment), `docs/notes/B14.md`, and the four decisions the author asked the coordinator to confirm.
- **Method:** Read every changed file and relevant contracts (`vite-plugin-pwa` 2.0.0 `register.js`, `StatusHost`, `statusStore`, `Splash`, `web.ts`, `10-onboarding.md`, `ia.md`). Ran targeted Vitest suites, `check:dist`, `check:bundle`, and `e2e/pwa-shell.spec.ts` (`E2E_PORT=5875 E2E_WORKERS=2`, no full CI per instructions). Wrote and ran temporary probe tests (`src/app/pwa/__probe__*.test.ts(x)`) against real modules and `dist/sw.js`, then deleted them.

**Summary:** The Stage A PWA shell architecture is clean, well-scoped, and meets nearly all safety invariants (`D1`, `D7`, `D9`, `E2`, `E4`). `dist/_headers`, single-source CSP, Workbox precache (218 files, 4.55 MB raw), Google-origin bypass, pre-JS splash, and flush-before-`SKIP_WAITING` all work as specified. One **major** CI-stability defect blocks `PASS`: `e2e/pwa-shell.spec.ts` flaked in 2 of 4 runs on `webkit-portrait` (axe `color-contrast` sampling the `.primary` Reload button mid-CSS-transition after `setColorScheme(page, 'dark')`). Three **minor** issues (Node-env `clearQuiet()` timer leak in `idleGate.ts`, double-tap `applyUpdate()` race in `pwaEvents.ts`, and E2E test gaps on `Another tab` `@layout` and `InstallCoachMark`) and five **nits** should also be addressed or triaged.

## Targeted test & audit runs (no full CI per instructions)

- `npm run check:dist`: **PASS** — `222 files checked; CSP verified in index.html`.
- `npm run check:bundle`: **PASS** — Initial JS `163.4 KB` gz (≤ 200 KB), Editor chunk `51.8 KB` gz (≤ 250 KB), Precache `4.55 MB` raw / 218 files (≤ 12 MB).
- `npx vitest run src/app/pwa scripts/csp.test.ts scripts/prejs-splash.test.ts scripts/check-dist.test.ts src/app/services/services.test.tsx src/app/services/device/device.test.ts src/platform/platform.test.ts`: **PASS** — 9 files, 83/83 tests passed in 6.78 s.
- `E2E_PORT=5875 E2E_WORKERS=2 npx playwright test e2e/pwa-shell.spec.ts --reporter=list`: **1 FAILED**, 2 skipped, 46 passed (52.4 s). Failure: `[webkit-portrait]` `e2e/pwa-shell.spec.ts:346` (`[serious] color-contrast` on `._primary_1wlxb_44 > span`).
- Repeat check (`--project=webkit-portrait -g "Update ready waits for pen contact" --repeat-each=3`): **1 failed, 2 passed** (same `color-contrast` failure on run 1/3; overall **2/4 = 50% flake rate**).
- Chromium offline cold-start timing (`--project=chromium-landscape -g "offline cold start" --reporter=json`): **PASS**, annotation `offline-cold-start-ms = 193`.

## Probe table

| # | Property | Probe (my own) | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | Google origins bypass SW precache, navigation, and `runtimeCaching`; forbidden files absent from precache | Inspected generated `dist/sw.js` and tested route matcher against `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com` (including `/models/`), `lh3.googleusercontent.com`; checked precache manifest for `editor-*.js`, `_headers`, `harness`, `models/`, `ort/`, `.vite/` | 0 Google URLs match (`sameOrigin` is false); lazy `editor-*.js` precached; forbidden paths absent | 218 precache URLs, `assets/editor-*.js` present, 0 forbidden paths, 0 Google matches | **OK** |
| P2 | Real `Scheduler.beginContact()` feeds `createIdleGate` + 150 ms quiet window | Wired real `createScheduler` (`src/lib/scheduler`) into `createIdleGate`; called `beginContact()`, ended it, checked `isIdle()` at 0 ms, 149 ms, 150 ms | `false` during contact and at 149 ms; `true` at 150 ms | Exact match | **OK** |
| P3 | `clearQuiet()` cancels prior timer in Node env (`win === undefined`) | Deleted `globalThis.window`, called `createIdleGate({ scheduler, docStore })`; toggled `inContact` `true -> false` (t=10), then `true -> false` (t=100..120); checked `isIdle()` at t=160 (40 ms after 2nd contact) | `false` (still inside 150 ms quiet window of 2nd contact) | **`true`** at 40 ms — `win?.clearTimeout(quietTimer)` was a no-op when `win` is `undefined`, so timer T1 fired early | **DEFECT** (issue 2) |
| P4 | Single-flight `applyUpdate()` when `Reload` is tapped twice during an in-flight `flush()` | Called `pwa.applyUpdate()` twice while `docStore.flush()` was pending, then resolved both | `SKIP_WAITING` sent once, single fallback timer | `flush()` called twice, `SKIP_WAITING` sent **2** times, 1st `fallbackTimer` overwritten | **DEFECT** (issue 3) |
| P5 | `anotherTab` Reload aborts when `flush()` hangs > 2 s | Triggered `notifyControllerChange()` with `hadControllerAtBoot = true` and a never-resolving `flush()`; invoked `statusStore.handlers.onReload()`, advanced 2.1 s | `reloads === 0` | `reloads === 0` | **OK** |
| P6 | `webkit-portrait` dark-mode axe check after `setColorScheme(page, 'dark')` | Ran `e2e/pwa-shell.spec.ts` + 3× repeat on `webkit-portrait` | 4/4 pass | **2/4 failed** with `[serious] color-contrast` on `._primary_1wlxb_44 > span` mid-transition | **DEFECT** (issue 1) |
| P7 | Boundaries & production hygiene | `grep -rn "__nen" dist/`; `git grep -E "virtual:pwa-register\|workbox-window" src/`; `git diff` on `package.json`, `package-lock.json`, `src/vite-env.d.ts`, `public/`; verified `dist/_headers` | No `__nen` in `dist/`; SW imports only in `src/main.tsx`; no dep/env/`public/_headers` changes; `dist/_headers` matches `formatHeadersFile()` | All clean | **OK** |
| P8 | `AppServices` / `TestServices` mutual assignability & `PlatformBridge` surface | Inspected `src/app/services/services.test.tsx:90-115` and `src/platform/types.ts` + `src/platform/web.ts:102-104` | Mutual `AssertAssignable` green with `idle`; no new `PlatformBridge` methods; both `standalone` signals checked | All exact | **OK** |

## Issues (most severe first)

### 1. [major, test] `e2e/pwa-shell.spec.ts` flakes ~50% on `webkit-portrait` (axe `color-contrast` mid-transition)
- **Where:** [e2e/pwa-shell.spec.ts:345-346](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/e2e/pwa-shell.spec.ts#L345-L346) (`[APP-1] Update ready waits for pen contact and the 150 ms quiet window`).
- **What is wrong:** The test switches colour scheme via `await setColorScheme(page, 'dark')` and immediately calls `await expectNoAxeViolations(page)`. `Button` has a `120 ms` CSS transition on `background-color` and `color` ([Button.module.css:21-25](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/ui/primitives/Button.module.css#L21-L25)). Because `.primary` flips between white-on-purple (light) and dark-on-lavender (dark), axe samples the `Reload` button mid-interpolation and fails `color-contrast` (`._primary_1wlxb_44 > span`).
- **Evidence:** Failed on the first full run of `e2e/pwa-shell.spec.ts` and on 1 of 3 repeat runs (`--project=webkit-portrait --repeat-each=3`), i.e. 2 of 4 runs failed. This puts `npm run ci` at risk on merge and downstream branches.
- **Suggested fix:** Either call `await setReducedMotion(page, 'reduce')` before switching colour scheme for the dark-mode axe check, or wait for the transition to complete (e.g., `expect.poll` on the button's computed `backgroundColor` or `getAnimations()` finishing) before calling `expectNoAxeViolations(page)`.

### 2. [minor] `createIdleGate` `clearQuiet()` fails to cancel timers in Node environments (`win === undefined`)
- **Where:** [idleGate.ts:61-66](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/app/pwa/idleGate.ts#L61-L66) (`clearQuiet`) vs [:90](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/app/pwa/idleGate.ts#L90) (`touch`).
- **What is wrong:** `touch()` schedules the 150 ms quiet timer with `(win ?? globalThis).setTimeout(...)`, but `clearQuiet()` calls `win?.clearTimeout(quietTimer)`. When `win` is `undefined` (which `idleGate.ts:49` explicitly supports for Node tests, and [createAppServices.ts:154](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/app/services/createAppServices.ts#L154) relies on as its fallback), `clearTimeout` is never called. A second contact within 150 ms does not cancel the first timer, so the stale timer fires early and clears `quietTimer`, making `isIdle()` return `true` before 150 ms of quiet have elapsed. `dispose()` also leaks the pending timer in Node.
- **Evidence:** Probe P3 — `gate.isIdle()` returned `true` only 40 ms after the second contact ended (`expected true to be false`).
- **Suggested fix:** Use `(win ?? globalThis).clearTimeout(quietTimer)` in `clearQuiet()`, and add a Node-environment test covering consecutive contacts within `IDLE_QUIET_MS`.

### 3. [minor] Double-tapping `Reload` while `docStore.flush()` is in-flight sends `SKIP_WAITING` twice
- **Where:** [pwaEvents.ts:138-157](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/app/pwaEvents.ts#L138-L157) (`PwaStatusStore.applyUpdate`).
- **What is wrong:** `this.selfInitiated` is checked before `await this.preflight()` but only set to `true` after `preflight()` resolves. Two rapid taps on `Reload` while `flush()` is pending both run `preflight()`, both call `this.updateCallback(false)`, and the second call overwrites `this.fallbackTimer` without clearing the first timer. `reloadOnce()` still prevents a double reload, so impact is low, but it violates single-flight semantics.
- **Evidence:** Probe P4 — two concurrent `pwa.applyUpdate()` calls produced `skipCount === 2` (`expected 2 to be 1`).
- **Suggested fix:** Add a `private applying = false` (or `inFlightApply: Promise<PwaApplyResult> | null`) guard set before `await this.preflight()` and cleared in `finally` on abort/catch; call `this.clearFallback()` before setting `this.fallbackTimer`.

### 4. [minor, test] E2E test gaps vs `B14.md` §Tests
- **Where:** [e2e/pwa-shell.spec.ts:488-509](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/e2e/pwa-shell.spec.ts#L488-L509) (`@layout`) and [:215-262](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/e2e/pwa-shell.spec.ts#L215-L262) (Google bypass).
- **What is wrong:**
  1. The `@layout` test is titled `Update ready and Another tab banners fit every width`, yet it only triggers `needRefresh()` and never renders the `Another tab` banner across the layout-matrix widths.
  2. `B14.md` §Tests specifies that `InstallCoachMark` also pass the R10 geometry gate and `expectNoAxeViolations` (light/dark, 320–1366 pt) with `shot()` to `.shots/B14/` (via a test/gallery mount until B13 mounts it in the app). Currently `InstallCoachMark` has only jsdom unit tests.
  3. The Google-origin E2E test fetches `www.googleapis.com` and `oauth2.googleapis.com` only, omitting `accounts.google.com` and `*.googleusercontent.com` (though Probe P1 confirms `dist/sw.js` cannot match them).
- **Suggested fix:** Exercise `siblingControllerChange()` inside the `@layout` test as well; either add a gallery fixture for `InstallCoachMark` geometry/axe checks or get coordinator sign-off to defer its Playwright geometry/axe check to B13; optionally add `accounts.google.com` and `lh3.googleusercontent.com` to the Cache Storage E2E test.

### 5. [nit] `InstallCoachMark` anchors bottom-right instead of top-right on regular/expanded widths
- **Where:** [installHint.module.css:1-24](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/app/pwa/installHint.module.css#L1-L24) vs `docs/design/screens/10-onboarding.md` §4 ("anchored top-right below Safari's Share button in portrait/landscape, or bottom card on compact").
- **Suggested fix:** Anchor with `inset-block-start` (plus `env(safe-area-inset-top, 0px)`) on default/expanded widths and switch to `inset-block-end` under `:root[data-width='compact']` (or let B13 adjust when mounting).

### 6. [nit] `createIdleGate.whenIdle()` resolves immediately on a disposed gate
- **Where:** [idleGate.ts:153-155](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/app/pwa/idleGate.ts#L153-L155). `isIdle()` checks `!disposed && compute()`, whereas `whenIdle()` checks `if (compute()) return Promise.resolve()` without checking `disposed`.

### 7. [nit] `createAppServices.ts` `finishStep7()` catch block does not dispose `idle`
- **Where:** [createAppServices.ts:154,167-171](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/app/services/createAppServices.ts#L154-L171). If opening `lib`/`prefs`/`device` throws, `docStore.destroy()` and `broadcast.close()` run, but `idle.dispose()` does not, leaving listeners attached on failed boot.

### 8. [nit] `bindUpdateController` leaves `status.handlers.onReload` on `unbind()`; `vite-plugin-pwa` `onNeedReload` caveat
- **Where:** [updateController.ts:117](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/app/pwa/updateController.ts#L117) and [src/main.tsx:37-39](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/main.tsx#L37-L39).
- In `compose().dispose()`, `resetStatusStore()` clears handlers so in-app teardown is unaffected. Separately, in `vite-plugin-pwa` 2.0.0 (`dist/client/build/register.js:55-66`), `wb.addEventListener("controlling", ...)` is only attached inside `showSkipWaitingPrompt()` (after `waiting` fires). If a sibling tab never observed `waiting` before Tab A sent `SKIP_WAITING`, `onNeedReload` will not fire in that sibling tab (though `vite:preloadError` still catches stale lazy chunks). The implementation matches `B14.md` as written; adding a direct `navigator.serviceWorker.addEventListener('controllerchange', ...)` fallback in `main.tsx` is an optional hardening.

### 9. [nit] Hand-off note minor omissions
- **Where:** [docs/notes/B14.md:3,93-94](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/docs/notes/B14.md#L3). Lists "Reviewer: Codex" and omits the measured Chromium `offline-cold-start-ms` value (measured **193 ms** in this review) and `src/app/README.md` was not updated to list `src/app/pwa/`.

**Counts:** 0 blocker, 1 major, 3 minor, 5 nits.

## Reviewer's view on the four decisions for coordinator confirmation

1. **`"Update ready"` stays visible once shown (idle-gated on appearance only):** **Confirm / Agree.** Tapping `Reload` or `Later` fires `pointerdown`, which immediately sets `idle.isIdle() === false`. Hiding the banner on `!idle` would yank the `Reload` button out from under the user's finger. Gating appearance on `idle.isIdle()` satisfies `D9`/`E2`/`E4` (never interrupts a stroke, text edit, or blocker), and keeping it visible until acted upon (or preempted by `Can't save`) is the right UX.
2. **U1 wordmark font-swap CLS of `0.0002`:** **Accept for B14; track in U1/Q1.** The pre-JS splash → React `<Splash />` handover itself shifts nothing; the `0.0002` comes from U1's `<Splash />` `<Wordmark>` re-measuring when its web font swaps (`250 → 260 px`). `src/app/splash/` is out of B14's scope, and `0.0002` is visually imperceptible (500× below the 0.1 Core Web Vitals threshold). Asserting `< 0.001` in `e2e/pwa-shell.spec.ts` is pragmatic; Q1/U1 can preload or use `font-display: optional` if strict `0` is desired.
3. **Two added `en.ts` strings (`onboarding.installBenefitStorageBody`, `onboarding.installBenefitFullBody`):** **Confirm / Agree for V1.** Both are inside B14's `// region B14` block in [en.ts:650-655](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/ui/strings/en.ts#L650-L655), each has a `// src:` comment pointing to `10-onboarding.md` §4, and `ia.md` §8 only had the lead-in titles. The wording is R8 plain language and avoids unverified iPadOS eviction day counts. Fold into `ia.md` §8 in V1.
4. **`10-onboarding.md` §4 vs `ia.md` §8 title mismatch:** **Confirm / Agree for V1.** `B14.md` Deliverable 5 and Coordinator Ruling 9 explicitly specified that catalog `onboarding.installTitle` (`"Add to your Home Screen"`) wins over `10-onboarding.md` §4 (`"Add NotEnoughNotes to your Home Screen"`). The builder followed the ruling and recorded the mismatch for V1.

## Deliverables & allowed paths

- **Deliverable 1 (SW strategy, precache, Google bypass):** Done (`vite.config.ts:196-274`; `generateSW`, `skipWaiting: false`, `clientsClaim: false`, `cleanupOutdatedCaches: true`, `_headers` in `globIgnores`, `/^\/__/` in `navigateFallbackDenylist` explained in note, `runtimeCaching` restricted to `sameOrigin` `/models/` & `/ort/`).
- **Deliverable 2 (`services.idle`, update flow, multi-tab, `vite:preloadError`, cadence):** Done, with minor issues 2 and 3 (`idleGate.ts`, `updateController.ts`, `updateCadence.ts`, `pwaEvents.ts`, `main.tsx`, `compose.ts`, `src/test/idle.ts`, `src/test/services.ts`).
- **Deliverable 3 (Pre-JS splash & tokens test):** Done (`index.html`, `scripts/prejs-splash.test.ts`; 88×88 / 22 px squircle, child `role="status"`, no inline script, no `<filter>`, reduced motion, light/dark colours verified against `THEME_COLORS` and `BRAND_META`).
- **Deliverable 4 (Metas, manifest, single CSP source, `dist/_headers`):** Done (`scripts/csp.ts`, `vite.config.ts:93-101`, `scripts/check-dist.ts:222-241`, `scripts/csp.test.ts`, `scripts/check-dist.test.ts`; no `public/_headers`; host notes for Cloudflare Pages, Netlify, and GitHub Pages in `docs/notes/B14.md`).
- **Deliverable 5 (`caps.standalone` & `InstallCoachMark`):** Done (`src/platform/web.ts:102-104`, `src/platform/platform.test.ts:377-386`, `src/app/pwa/installHint.tsx`, `src/app/services/device/keys.ts:173-179`; no new `PlatformBridge` methods; not mounted in app by B14; minor E2E gap in issue 4, nit 5).
- **Allowed paths:** All 31 changed files are within `B14.md` Allowed paths, with one transparent minimal exception: `src/app/services/createAppServices.ts` (+13 lines for `attachIdle()` + `idle.dispose()`), which is strictly required to populate and dispose the `readonly idle: IdleGate` owner block on `AppServices`. `public/_headers`, `package.json`, `package-lock.json`, and `src/vite-env.d.ts` are untouched.

## Checked and fine

- **Pre-reload flush & R5 abort (`D1`, `D7`):** `flushBeforeReload()` races `docStore.flush()` against `2_000 ms`; rejection or timeout returns `false`, `applyUpdate()` returns `'aborted'` without sending `SKIP_WAITING` or reloading, `Update ready` remains in `statusStore`, and `Can't save` + `Export notebook` preempts and recovers cleanly on `Retry` (verified in unit tests and Chromium/WebKit E2E).
- **Multi-tab `controllerchange` & `vite:preloadError`:** `src/main.tsx` buffers early events before `compose()`, passes `onNeedReload` to `registerSW`, and calls `event.preventDefault()` on `vite:preloadError`. First-time SW install (`hadController === false`) sets neither banner; sibling tabs flush and show `anotherTab` without auto-reloading.
- **Real SW `SKIP_WAITING` → `controlling` E2E test:** Passed on Chromium (`e2e/pwa-shell.spec.ts:512-568`), restoring `dist-e2e/sw.js` cleanly in `finally`.
- **Update cadence:** `SW_UPDATE_CHECK_INTERVAL_MS = 3_600_000` (1 h), checks hourly while visible and online plus on `visibilitychange`/`online` when ≥ 1 h has elapsed, swallowing offline errors.
- **Import boundaries & production hygiene:** `'virtual:pwa-register'` is imported only in `src/main.tsx`; `window.__nen.pwa` is declared via `declare global` in `src/app/pwa/e2e.ts` and dynamically imported only in `MODE === 'e2e'`; zero `__nen` occurrences in `dist/`; `check:dist` and `check:bundle` pass.

## Unverified

- **Real-iPad offline cold start (≤ 1.5 s)**, **iPadOS Safari `navigator.standalone` home-screen launch**, and **iPadOS Safari 7-day storage eviction** (no Mac/iPad on this Linux server; deferred to Q1/H1).
- **Live static host HTTP response headers** (`dist/_headers` on Cloudflare Pages / Netlify; nothing deployed per rules, deferred to H1).
- **Full 9-stage `npm run ci`** (not run per review task instructions; ran targeted Vitest suites, `check:dist`, `check:bundle`, and `e2e/pwa-shell.spec.ts`).
- **Visual inspection of `.shots/B14/` screenshots** (only automated geometry/axe checks were run).

---

## Re-check (2026-12-07)

RE-CHECK: PASS

- **Commits verified:** `cf1089b..fd70984` (`437cd9f`, `a4ed792`, `fd70984`) on `Kav-1n/b14-pwa` against baseline `8085508` (ignoring merged docs-only commits from the integration branch). 14 files changed, +411/−26 lines.
- **Reviewer:** Antigravity Gemini 4 Neon (different model family from the fixer, Claude Sonnet 5.5).
- **Summary:** All 9 rulings from `docs/task-specs/reviews/B14-fix.md` are met in production code, all review repros (P3, P4, P6) now pass, the WebKit dark-mode flake passed **10/10**, `dist/` contains zero `e2e.ts`/`__nen` leaks, and `e2e/pwa-shell.spec.ts` (61 passed, 2 skipped), touched unit tests (89/89), typecheck, ESLint, `check:dist`, and `check:bundle` are all green. One non-blocking **nit** was found in a new unit test's timing arithmetic (`idleGate.node.test.ts:45`, detailed below); the production fix itself is proven by the sibling `dispose()` test in the same file and by our P3 repro probe.

### Ruling verification & mutation probes

| Issue | Ruling | Fix evidence (file, symbol) | Test | Mutation probe (`8085508` -> `fd70984`) | Status |
|---|---|---|---|---|---|
| 1 (major) | WebKit dark-mode axe flake: add-only `settleTransitions(page)` ignoring CSS animations, bounded; call after every `setColorScheme` in `e2e/pwa-*.spec.ts`; 10/10 repeat | `e2e/support/media.ts` (`settleTransitions`, `timeoutMs = 3_000`, checks `CSSTransition` + `playState === 'running'`; existing helpers unchanged); `e2e/pwa-shell.spec.ts:80,370,549,555` | `e2e/pwa-shell.spec.ts` (`Update ready waits for pen contact`) | n/a (flake repeat: **10/10 passed** on `webkit-portrait`) | **OK** |
| 2 (minor) | `idleGate.ts` `clearQuiet()` uses `(win ?? globalThis)` including in `dispose()`; Node-env unit test | `src/app/pwa/idleGate.ts:67` (`clearQuiet`) | `src/app/pwa/idleGate.node.test.ts` (`dispose() clears the pending quiet timer`; `two contacts inside IDLE_QUIET_MS...`) | `idleGate.ts` @ `8085508`: `dispose()` test **FAILED** (`expected 1 to be +0`) -> **PASSED** on `fd70984`. *(Note: the two-contacts test passed on `8085508` due to nit #1 below; our P3 repro probe passed on `fd70984`.)* | **OK** (see nit #1) |
| 3 (minor) | Single-flight `applyUpdate()` sharing in-flight promise, clearing guard on abort/error, `clearFallback()` before timer | `src/app/pwaEvents.ts:47,142-174` (`PwaStatusStore.applying`, `applyUpdate`, `runApply`) | `src/app/pwa/updateController.test.tsx:247-300` (double tap, abort retry, failing worker message) | `pwaEvents.ts` @ `8085508`: double-tap test **FAILED** (5000 ms timeout from 2nd `preflight()` overwriting `release`) -> **PASSED** on `fd70984`. Repro P4 **PASSED**. | **OK** |
| 4 (minor) | E2E gaps: `Another tab` at every `@layout` width; `InstallCoachMark` R10 + axe light/dark via `e2e.ts` (`MODE === 'e2e'` only, nothing in `dist/`); Cache Storage bypass list | `e2e/pwa-shell.spec.ts:224-273,527-579`; `src/app/pwa/e2e.ts:29-30,72-87` (`mountCoachMark`); `src/main.tsx:49-53` | `e2e/pwa-shell.spec.ts` (`@layout` tests across 7 projects; Google bypass test with 4 URLs) | n/a; verified `npm run build` + `grep` on `dist/`: **0 matches** for `__nen`, `mountCoachMark`, `nen-coach-host`, `installPwaE2eHook`, `nen-install-coach`; U1 gallery untouched | **OK** |
| 5 (nit) | `InstallCoachMark` top-right with `safe-area-inset-top` on regular/expanded, bottom card on compact | `src/app/pwa/installHint.module.css:1-26` (`.card`, `:root[data-width='compact'] .card`) | `e2e/pwa-shell.spec.ts:558-573` (bounding-box position assertion across all 7 projects) | n/a; passed across all 7 projects (light + dark) | **OK** |
| 6 (nit) | `whenIdle()` on disposed gate never resolves; pending waiters stay pending; JSDoc updated | `src/app/pwa/idleGate.ts:21-25,159-168` (`IdleGate.whenIdle`) | `src/app/pwa/idleGate.node.test.ts:62-82` (`whenIdle() on a disposed gate...`, `waiters pending at dispose...`) | `idleGate.ts` @ `8085508`: `whenIdle()` on disposed gate **FAILED** (`spy` called 1 time) -> **PASSED** on `fd70984` | **OK** |
| 7 (nit) | Failed boot disposes `idle` in `finishStep7()` catch | `src/app/services/createAppServices.ts:168` (`beginAppServices` -> `finishStep7`) | `src/app/services/services.test.tsx:412-431` (`disposes the idle gate when finishStep7 fails`) | `createAppServices.ts` @ `8085508`: **FAILED** (`dispose` called 0 times) -> **PASSED** on `fd70984` | **OK** |
| 8 (nit) | Raw `controllerchange` listener in `src/main.tsx` (guarded by controller at boot); idempotent `notifyControllerChange()`; `unbind` clears `onReload` it set | `src/main.tsx:43-48` (`initServiceWorker`); `src/app/pwaEvents.ts:46,128-129` (`controllerChangeNotified`, `notifyControllerChange`); `src/app/pwa/updateController.ts:118-126` (`bindUpdateController`) | `src/app/pwa/updateController.test.tsx:302-337` (idempotence, first install, unbind) | `pwaEvents.ts` @ `8085508`: idempotence **FAILED** (called 2 times) -> **PASSED**. `updateController.ts` @ `8085508`: unbind **FAILED** (`onReload` still defined) -> **PASSED**. | **OK** |
| 9 (nit) | Hand-off note: reviewer name, Chromium `offline-cold-start-ms`, `src/app/README.md` lists `pwa/` | `docs/notes/B14.md:3,120`; `src/app/README.md:16` | n/a | n/a | **OK** |

### Flake repeat, fixer's CI log, and targeted runs

- **Flake repeat (re-check):** `E2E_PORT=5876 E2E_WORKERS=2 npx playwright test e2e/pwa-shell.spec.ts --project=webkit-portrait -g "Update ready waits for pen contact" --repeat-each=10 --reporter=list` → **10/10 passed** (47.3 s).
- **Fixer's final CI log (`~/.local/state/NotEnoughNotes/ci-logs/b14-pwa-20261207-205001.log`):** **ALL 9/9 STAGES PASSED** in 873.14 s:
  1. `format:check` PASS (8.26 s)
  2. `lint` PASS (37.46 s)
  3. `typecheck` PASS (12.62 s)
  4. `tokens:check` PASS (0.57 s)
  5. `test:coverage` PASS (175.17 s; node 672 / jsdom 112, 0 skipped)
  6. `build` PASS (8.60 s)
  7. `e2e` PASS (623.90 s; 201 passed, 6 skipped across 8 projects)
  8. `check:deps` PASS (3.55 s; 597 packages, 105 runtime)
  9. `audit` PASS (3.00 s; 0 production high/critical vulnerabilities)
- **Targeted re-check runs at `fd70984`:**
  - `npm run build` + `npm run check:dist`: **PASS** (`222 files checked; CSP verified in index.html`).
  - `npm run check:bundle`: **PASS** (Initial JS `163.4 KB` gz ≤ 200 KB; Editor `51.8 KB` gz ≤ 250 KB; Precache `4.55 MB` raw / 218 files ≤ 12 MB).
  - Production `dist/` hygiene grep (`__nen|mountCoachMark|nen-coach-host|installPwaE2eHook|nen-install-coach`): **0 matches**.
  - `npx vitest run src/app/pwa src/app/services/services.test.tsx scripts/csp.test.ts scripts/prejs-splash.test.ts scripts/check-dist.test.ts src/platform/platform.test.ts`: **PASS** — 9 files, 89/89 tests (19.78 s).
  - Temporary repro probe (`P3` Node `clearQuiet` two-contacts + `P4` concurrent `applyUpdate`): **PASS** — 2/2 tests, probe deleted.
  - `npm run typecheck`: **PASS** — all 4 TypeScript projects.
  - `npm run lint`: **PASS** — 0 errors, 0 warnings.
  - `E2E_WORKERS=2 NEN_CI_SLOTS=2 scripts/ci-slot.sh -p 5876 -c 'timeout 1500 npx playwright test e2e/pwa-shell.spec.ts'`: **PASS** — **61 passed**, 2 skipped (Chromium-only real-SW test skipped on WebKit) across all 7 projects (2.6 m).

### New issues introduced by the fixes

1. **[nit, test] `idleGate.node.test.ts` two-contacts test advances to `t = 115 ms` (before Timer 1 fires at `t = 150 ms`)**
   - **File:** [src/app/pwa/idleGate.node.test.ts:35-50](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b14-pwa/src/app/pwa/idleGate.node.test.ts#L35-L50).
   - **What:** Contact 1 ends at `t = 0` (Timer 1 due at `t = 150`). Contact 2 runs `t = 50..60` (Timer 2 due at `t = 210`). Line 45 advances by `IDLE_QUIET_MS / 3 + 5` (`55 ms`) to `t = 115`, which is 35 ms *before* stale Timer 1 would fire on the old code.
   - **Evidence:** During the mutation probe (`idleGate.ts` reverted to `8085508`), `two contacts inside IDLE_QUIET_MS keep the gate busy for a full quiet window after the second` still passed, while `dispose() clears the pending quiet timer` in the same file failed (`expected 1 to be +0`) and caught the old bug. Our own P3 repro (checking at `t = 160`) confirms the production fix in `idleGate.ts:67` works.
   - **Suggested fix:** Advance past `t = 150` while staying before `t = 210` (e.g., `vi.advanceTimersByTime(IDLE_QUIET_MS - 50)` -> `t = 160`) in a follow-up cleanup.

**New issue counts:** 0 blocker, 0 major, 0 minor, 1 nit.

### Unverified

- **Real-iPad behaviour** (offline cold start ≤ 1.5 s, iPadOS Safari `navigator.standalone`, 7-day storage eviction, Safari Share-button alignment for `InstallCoachMark`) — **unverified** (no Mac/iPad on this Linux server; deferred to Q1/H1).
- **Live static host HTTP response headers** (`dist/_headers` on Cloudflare Pages / Netlify) — **unverified** (nothing deployed; deferred to H1).
- **Visual inspection of `.shots/B14/` screenshots** — **unverified** (automated geometry and axe checks passed).
