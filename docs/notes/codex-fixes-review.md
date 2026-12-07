VERDICT: PASS

Review of Codex fixes `7fc942d` (LX1) and `6ac5349` (B2 flush-vs-retry race) on branch `Kav-1n/codex-fixes-review`.

## Summary

- **LX1 (`7fc942d`)**: Verified. `e2e/u1-a11y-and-shell.spec.ts` (`[TOOL-1] F3`) now sets the viewport before navigating to a fresh document (`./?case=${cfgIdx}${cfg.hash}`), awaits `waitForAppReady(page)`, and asserts `[aria-label="Writing tools"]` visibility without any `waitForTimeout` sleep. All original roving-tabindex, keyboard-traversal, sync-slot, and Tab/Shift+Tab assertions remain intact. Passed 10/10 on `webkit-landscape` and 1/1 on `webkit-portrait` (load > 12, single-project runs).
- **B2 flush-vs-retry (`6ac5349`)**: Verified. In `src/storage/docStore.ts`, `flushInternal()` increments `flushRequestCount` when `commitLoopRunning` is `true`, and `runCommitLoop()` snapshots `flushRequestsAtAttemptStart` before `store.tx(...)` and retries immediately (`continue`) if a flush arrived during a failed attempt. `commitLoopRunning` remains a single-runner mutex and `pendingOps.unshift(...batch)` preserves order without losing or duplicating writes. Mutation probe against `6ac5349^` failed deterministically (`expected 'saving' to be 'saved'`). Passed 20/20 on `docStore.test.ts` (`recovers from P2` and `retries without advancing the clock`).
- **Blob GC / crash-point timeouts (`docs/notes/B2-flaky-fix.md`)**: Root-caused as a **test-harness fragility** in `src/storage/gcPurgeAndTorture.test.ts`, not a production bug in `src/storage/blobGc.ts` or `src/storage/docStore.ts`. Passed 10/10 in focused runs.

## Findings

### Blocker

None.

### Major

None.

### Minor

1. **Remaining `setViewportSize` + `goHash` (40 ms sleep) resize pattern in F4**
   - **File & symbol**: `e2e/u1-a11y-and-shell.spec.ts`, test `[APP-1][TOOL-1] F4: More menu and item context menu pass WCAG 2.2 AA axe with zero violations` (lines 493–494, 507–508) and `goHash` (lines 6–14).
   - **Evidence**: F4 still calls `await page.setViewportSize(...)` followed by `await goHash(page, ...)` (which only waits `page.waitForTimeout(40)`) across 8 width/theme pairs on `chromium-landscape` and resizes to `820x1180` before the item context menu check (which is a viewport change from the default landscape size on `webkit-landscape`). While F4 only runs 1 matrix entry on non-Chromium projects today, it retains the same resize-vs-hash race pattern that caused LX1.
   - **Suggested fix**: Boot each F4 case at its target viewport with `page.goto(\`./?case=f4-\${String(entryIdx)}#/__gallery/toolbar?sync=synced\`)` + `waitForAppReady(page)`, matching F3.

2. **Fixed-iteration `pumpScheduler()` and unseeded `random` in `gcPurgeAndTorture.test.ts` (cause of open timeout note)**
   - **File & symbol**: `src/storage/gcPurgeAndTorture.test.ts`, `createFullRig` / `pumpScheduler` (lines 91–99, 120–129), D5 blob GC test `protects live items...` (line 238), and `survives aborts/drops across all 9 spec crash points` (lines 676, 696, 710, 722, 802).
   - **Evidence**: `pumpScheduler()` runs a fixed 24-iteration loop of `tickMacrotask()` + `frames.flushAll(...)`. Both the D5 blob GC test and the 9-crash-point test call `await rig.pumpScheduler(); await somePromise;` instead of pumping until `somePromise` settles. If `bootCompactionCheck` plus `runBlobGc` or `compactNow` ever require more than 24 ticks/slices, `pumpScheduler()` returns early and `await somePromise` hangs until Vitest times out. Additionally, `createFullRig` omits `random` in `createDocStore(...)` (using `Math.random` for backoff jitter), and `Crash point 1` (line 676) uses `onNthRequest(reqBeforeOp + 1, ...)` which is sensitive to background `bootCompactionCheck` requests.
   - **Suggested fix**: Replace `await rig.pumpScheduler(); await p;` with `await rig.drive(p);` (which pumps until `p` settles), and pass a deterministic `random: () => 0.5` to `createDocStore` inside `createFullRig`.

### Nit

1. **`setViewportAndFlush` relies on a single `requestAnimationFrame` after `setViewportSize`**
   - **File & symbol**: `e2e/u1-geometry.spec.ts`, `setViewportAndFlush` (lines 34–47).
   - **Evidence**: Awaits `page.setViewportSize` followed by one `requestAnimationFrame` rather than a full document boot or a layout-width assertion. No sleep is used, and all 59 tests in `u1-geometry.spec.ts` + `u1-a11y-and-shell.spec.ts` passed in LX1's run, so this is low risk.
   - **Suggested fix**: Leave as-is unless WebKit geometry flakiness appears; if it does, wait for the expected toolbar/layout breakpoint attribute or `window.innerWidth` match after `setViewportSize`.

## Verification Log

- `npm ci` and `npm run build:e2e`: passed.
- `E2E_PORT=5871 E2E_WORKERS=1 timeout 300 npx playwright test e2e/u1-a11y-and-shell.spec.ts -g F3 --project=webkit-landscape --workers=1 --repeat-each=10`: 10/10 passed (2.6m).
- `E2E_PORT=5871 E2E_WORKERS=1 timeout 120 npx playwright test e2e/u1-a11y-and-shell.spec.ts -g F3 --project=webkit-portrait --workers=1`: 1/1 passed (5.4s).
- `npx vitest run src/storage/docStore.test.ts -t "recovers from P2|retries without advancing the clock"` (20-iteration loop): 20/20 passed.
- Mutation probe (`git show 6ac5349^:src/storage/docStore.ts > src/storage/docStore.ts`, then `retries without advancing the clock` with `--testTimeout=2000`, then `git restore src/storage/docStore.ts`): failed as expected (`AssertionError: expected 'saving' to be 'saved'`, exit code 1).
- `npx vitest run src/storage/gcPurgeAndTorture.test.ts`: 13/13 passed (7.23s).
- `npx vitest run src/storage/gcPurgeAndTorture.test.ts -t "protects live items|survives aborts/drops across all 9 spec crash points"` (10-iteration loop): 10/10 passed.
