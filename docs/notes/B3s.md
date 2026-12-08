# B3s hand-off note: Selection and objects

## Outcome
All 18 deliverables have code. Engine in `src/engine/selection/**`, UI in `src/app/editor/selection/**`, plus
`// region B3s` edits in `installs.ts`, `slots/index.tsx`, `types.ts`, `engineStrings.ts`, `en.ts`, `keys.ts`,
`deviceSettingsAdapter.ts`. Minimal test-support edits: `src/test/services.ts`, `src/app/services/device/device.test.ts`.

## Tests
- Vitest: selection engine (23), placeSelectionBar (2), device settings key list. Includes E2, E3, D3, D4, D5,
  shape edit, fast-check bake round trip and undo/redo.
- Playwright `e2e/b3s-selection.spec.ts`: 5/5 chromium-landscape; 10/10 webkit-landscape + webkit-portrait.
- Inspected screenshot: `.shots/B3s/chromium-landscape-sel-bar.png` (light). Others not inspected.

## Decisions
- Selection state split into `SelectionInput`/`SelectionSnapshot`; `EngineStrings.selection` optional.
- Actions registered through the engine extension; `SelectionEnv.tools` typed inline as
  `ToolRegistry & { activeId(); select(id) }` (switch to `EngineToolRegistry` after B1b Stage A).
- `DeviceSettings.lassoFilters?`/`setLassoFilters?` optional; action `selection.setLassoFilters`.
- Handle zones clamp to `min(22, side/3)` so small boxes keep a move zone (real bug found in e2e).
- Phase union widened with `shape`, `moveHere`. Text items without `prepareClone` are not cloned or moved.
- Preview assumes a whole-page `renderSelection`; recheck after Stage A (own-page render).

## Open issues / proposed KNOWN_ISSUES
- Read-only: router disables the interceptor, so lasso/box claims do not work read-only (B1b limitation).
- WebKit `ClipboardItem` PNG write unverified.
- Foreign text/HTML paste unused in v1.
- No e2e for `[SHP-2]` (no shape tool yet), Chromium clipboard, context menu, 2.5.7 paths.
- Nudge key-repeat produces one history run per nudge (no coalescing yet).
- Some spec unit tests (paste order 1-5 with synthetic ClipboardEvents, tap handler order, Move-to-page undo/redo,
  fake-router claims test) not written. Transform timing on local WebKit not recorded.
- Stage A not merged at time of writing.

## Merge of B1b Stage A (1f4e771)
- `src/engine/selection/index.ts`: kept mine; `SelectionEnv.tools` is now `EngineToolRegistry`. `tool.select:lasso` selects through `ctx.tools.select('lasso')` (`EngineExtensionContext.tools` is `ActiveToolApi`).
- `src/engine/core/defaults.ts`: auto-merged; Stage A's tool defaults kept and my new empty-snapshot fields kept (named exception, limited to that snapshot).
- `src/engine/types.ts`: both sides kept. `SelectionStrings` moved into the B3s region here (re-exported from `selection/strings.ts`) because the registries import-graph guard allows `types.ts` only sibling imports.
- `installSelection` returns `SelectionInstall | null` (stub contract the core tests mock); `createSelection` is the non-null entry my tests use.
- One test edit in `src/engine/core/engine.test.ts` line ~865: the literal selection snapshot spreads `emptySelection.get()` because `SelectionSnapshot` gained fields.
- After merge: tsc clean, eslint clean, `vitest run src/engine src/app/editor`: 260/260.

## CI
Full CI on the merged head (Stage A merged, d6c083e cherry-picked): all 9 stages passed, 832.55 s total. Vitest 723 node + 112 jsdom;
Playwright across 8 projects. Earlier runs failed on Prettier and on a coverage branch threshold (fixed with
`selection.actions.test.ts`) and one B1a timeout flake (fixed upstream by d6c083e).

## B3s-fix round (summary)
Rulings 1-18 of `docs/task-specs/reviews/B3s-fix.md` landed in two halves: engine (this branch, `src/engine/selection/**`, e.g. `1dc0145` PagesApi.hold and the `move.ts` rewrite, `f779e1b` canvas focus target and `inkColor` on `SelectionSnapshot`) and app (`Kav-1n/b3s-ui`, `75d7f45`, note `docs/notes/B3s-ui.md`). `e2e/b3s-selection-fix.spec.ts` (21 tests) has no `fixme` left.

**Server WebKit timing for the transform (ruling 16).** Not an iPad number. Measured on this Linux server, `webkit-portrait`, `nice -n 10`, `--workers=1`, `-g "finger selection|transform"` on `e2e/b3s-selection-fix.spec.ts`, load about 30. The figures are Playwright list-reporter wall times per whole test (setup, drag and assertions), not a pointer-to-frame latency:

| Test | Wall time |
|---|---|
| finger lasso | 8.5 s |
| scale handle grows the box | 16.5 s |
| rotate handle badge | 7.8 s |
| Escape during a drag | 7.9 s |

4/4 passed in 45.4 s. **Gap:** I did not record a dedicated 1,000-stroke (`transformMeasureFixture(1000)`) per-frame latency against the `< 20 ms` budget on WebKit; that still needs a purpose-built timing probe, and the `< 20 ms` figure on iPad hardware stays hardware-only. `src/ink/transform.test.ts` covers the bake of 1,000 strokes for correctness, not latency.

## Final round (B3s-fix2)
**Merges (no push).**
- `Kav-1n/b3s-ui` (`ea821d2`) merged clean.
- Integration `66ef1c6` (docs to `4a29b29`) merged as `3265081`. One conflict, `src/ui/overlays/Popover.tsx`: kept the `side !== 'auto'` branch (with its `maxHeight` cap) after the handedness/`clampedLeft` code and before integration's `gap/bottomSafe/flipAbove/--popover-space` code. `overlays.test.tsx` "keeps 'auto' as it was" now expects `--popover-space: 344px` (test commit after the merge).
- Integration `d7e2ca2` (B5 `8c0a706`, B1p `eaff126`) merged as `cf583ca`. The merge left a duplicate `registerSlotFill` import in `src/app/editor/installs.ts`; removed in `4e590c4`.
- Integration `3a7b639` (restores three `ia.md` §8 strings so the strings parity test passes) merged as `41c7511`.

**Tests added or fixed after the merges.**
- `4e590c4` `src/app/editor/selection.textTap.test.ts`: with B5's real text kind registered, a `selection.selectAt` tap (`source: 'gesture'`) on the checkbox of an unfocused text box reaches `ItemKind.onTap`, toggles the checkbox, starts no editing and leaves exactly one undo step (one `undo` restores it, box intact). It lives under `src/app` because engine tests may not import `features/*` and app tests may not import `yjs` (the checkbox is read through the fragment's `toJSON()`).
- `26e329a` `selection.actions.test.ts` "skips strokes that fail canRender": every codec tool 1-6 renders now (pencil and tape included) and the codec rejects other tool bytes, so the test mocks `canRender` to reject pencil instead.

**E2E on the merged tree** (`npm run build:e2e`, port 5882, `chromium-landscape`, `--workers=2`, one file per run, wall time):

| Spec | Result | Time |
|---|---|---|
| `b3s-selection.spec.ts` | 5/5 | 11.2 s (wall 13 s) |
| `b3s-selection-fix.spec.ts` | 21/21 | 32.9 s (wall 34 s) |
| `b3s-anatomy.spec.ts` | 3/3 | 25.4 s (wall 26 s) |

An earlier run on the `3265081` merge, under heavier load, gave 5/5 in 22.2 s, 21/21 in 56.7 s and 3/3 in 42.7 s. WebKit portrait timings are in the B3s-fix section above.

**CI.**
- **Ticket 98** (head before `cf583ca`; log `~/.local/state/NotEnoughNotes/ci-logs/b3s-selection-20261208-071253.log`): stages 1-6 passed (format, lint, typecheck, tokens 294/294, coverage 936 node + 230 jsdom = 1166 tests, build). Stage 7: 391 passed, 29 skipped, 1 failed: `[webkit-landscape] e2e/library-core.spec.ts:30 [LIB-5] Quick note opens #/n/<id> within 300 ms`, received 334 ms against a 300 ms limit at load about 36. Library code B3s does not touch; a load-timing flake. Stages 8 and 9 did not run.
- **Merge CI:** ticket 113 (queued on `26e329a`, then `41c7511`) was cancelled on purpose by the coordinator. B3s's merge CI now runs in merge train ticket 114 (branch `Kav1n/train-1`, integration `184e705` plus `Kav-1n/b3s-selection`). Its result is not in this note.
- check-changed on the merged head: before the fixes above it showed the `canRender` test and the strings parity failure (integration's `ia.md`, not B3s); both are fixed (`26e329a`, `3a7b639`).

**Bundle** (`check:bundle`, stage 6 of ticket 98, so before the B5 and B1p merges):

| Metric | B3s ticket 98 | Integration (ticket 97) | Delta |
|---|---|---|---|
| Initial JS (gzip) | 191.5 KB | 192.1 KB | -0.6 KB |
| Editor chunk (gzip) | 73.0 KB | 65.1 KB | +7.9 KB |

Against the older integration `a2d9329` (190.37 KB Initial JS, 194943 B), Initial JS is +1.1 KB. Part A's +242 B in `src/ui/overlays/Popover.tsx` is accepted. The editor chunk grows because it holds the selection engine and UI; budgets are 200 KB and 250 KB, both pass. The numbers for the final merged tree come from train ticket 114.

**Follow-ups from the carbon re-check (`docs/notes/B3s-review.md`, PASS, 0 blockers/majors/minors).** R1 (two engine literals that equal `INPUT_CONFIG`) and R3 (a defensive `canRender` check in `move.ts`) are open; the default focus ring on the canvas after a keyboard return (ruling 8) is left as it is and named for D4.
