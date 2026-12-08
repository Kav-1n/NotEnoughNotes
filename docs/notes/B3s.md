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
