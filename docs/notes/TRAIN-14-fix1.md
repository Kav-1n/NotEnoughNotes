# TRAIN-14-fix1: the three failures from the train 14 full run (2026-12-23)

Branch `Kav-1n/train-14-fix1`, from `75db6f98`. By Claude Sonnet 5.6. Nothing was pushed or deployed. To be reviewed by
another worker.

**Result: all three are fixed, one commit each. Only fix 1 changes app code.**

## 1. Zoom Box frame 114 px off until the first draw (`c463fb89`, app)

- Cause: the frame is placed in % of the overview, and the canvas kept its default 300 px width until the first
  debounced draw.
- Fix (`src/app/editor/inkExtras/ZoomBoxPane.tsx`): a layout effect gives the canvas its CSS size from the page size
  before the first paint. The draw uses the same helper (`fitOverview`). Only the CSS size is set early, not the bitmap,
  so nothing is cleared (no flash), and the pane height is fixed, so nothing else moves.
- New test `[INK-8] Zoom Box: the frame sits on the overview before its first draw` (`e2e/b3x-ink-extras.spec.ts`)
  stretches the 60 ms debounce to 600 ms and compares the frame and canvas before and after the draw.
  Old code, `webkit-portrait`: **fails**, `frame x` off by 113.98 px. New code: passes.
- Unchanged: after a window resize the overview keeps its old size until the redraw (frame and picture stay together).

## 2. `hf8-contact-hint` measured the old Settings sheet (`7f9a4103`, test)

After `setViewportSize` to 320 pt it now waits for `settings-stack`. No assertion changed.

## 3. `b5-text` page error on reload, WebKit (`b5dc402c`, test)

- `search-*.js` is the search **worker** script (`new Worker` in compose), not a lazy `import()`. The index creates the
  worker at its first request, about 2 s after the last change, which in this test is close to the reload.
- Forced on `webkit-slim` with a temporary probe (removed):
  - worker script held so it is still loading at reload: the same page error;
  - a worker started inside `pagehide`: the same page error.
- No app fix: the first case is a load that began while the page was staying, so "start nothing while the page is going
  away" cannot stop it. In the second, the app's own `pagehide` work writes only notebooks already loaded in the worker,
  so it should not start one (read in the code, not tested).
- Test: `reload()` in `e2e/b5-text.spec.ts` allows only this message:
  `Cannot load http: /localhost:<port>/assets/search-<8 chars>.js due to access control checks.`
  It is used for all three reloads in the file (same exposure).
- Proof, with the script held 4 s: without the allowance the test **fails** with that message; with it, it passes.
- The failing test is now at line 67 (was 51).

The wider follow-up in `docs/KNOWN_ISSUES.md` (cancelled lazy loads in other specs) is unchanged.

## Checks (on `b5dc402c`; heavy runs through `~/orca/shared/heavy.sh`, no retries)

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| Unit tests (`--maxWorkers=2`) | 5,920 passed, 2 expected fail, 3 skipped |
| `build` | pass |
| `check:bundle` | editor 232.1 of 250 KB; library entry 195.8 of 200 KB; precache 10.15 of 12 MB |
| `check:deps` | pass |
| The three spec files, every project that runs them | 71 passed |
| `webkit-portrait`, 10x: Zoom Box focus test, new Zoom Box test, HF8 hint test | 30 of 30 passed |
| `webkit-slim`, 10x: `b5-text` layout create and reload | 10 of 10 passed |
| Visual baselines, 4 WebKit projects | 19 passed, 15 skipped; no baseline changed |
