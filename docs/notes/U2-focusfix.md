# U2-focusfix — preset focus hand-off race

Branch `Kav-1n/u2-focusfix`, base `91a0e66`. Date 2026-12-08.

## Cause (confirmed in jsdom, WebKit run not reproducible here)

`focusAfterPresetSave` / `focusAfterPresetRemove` queried the toolbar once, in one `requestAnimationFrame`, right after
`deletePreset` / `setPreset`. If the frame runs before React commits the prefs update, the query finds the **stale**
slot. For "remove last preset" that is the old filled `preset3`; it gets focus, React then replaces that button with the
add slot, and focus drops to `<body>`. For "save" the new filled slot does not exist yet, so the fallback focuses a
neighbour/pen.

How confirmed: new unit tests defer the prefs/toolbar re-render until after the first animation frame (fake rAF queue,
deferred `prefs.accessor.observe` and action-registry notifications). On `91a0e66` the add-slot and save tests fail
(remove-last: `document.activeElement` is `<body>`, i.e. focus was dropped when React replaced the stale node; see
below). Candidate 2 (ContextMenu focus return, `overlayStack.registerOverlay` cleanup → `returnFocusTo.focus()`) is
refuted as the cause: it runs synchronously in the effect cleanup when the menu unmounts, before the frame, and skips
disconnected nodes. `ContextMenu.tsx` was not touched.

The "remove an earlier preset" case passes on the old code in jsdom (React reuses the button node, so the stale focus
survives); the test is kept as a regression guard.

## Change (`src/app/editor/tools/ui/ToolsOverlay.tsx`)

- `presetDomSignature()` snapshots the toolbar's filled/add slot kinds and accessible names before the prefs change.
- `requestPresetFocus` runs a bounded rAF loop (max 10 frames): it hands focus on only once the signature differs
  (the DOM shows the change), otherwise falls back after 10 frames to today's behaviour. One loop at a time; a newer
  request replaces the pending one.
- The pending request and the frame are cancelled on unmount (`cancelAnimationFrame`), so nothing runs afterwards.
- Applies to both save (bar-initiated) and remove. The apply functions are unchanged.

## Tests (`src/app/editor/tools/presets.test.tsx`, new describe "U2 ruling 3 …")

1. remove last preset → add slot focused although the update lands after the first frame.
2. remove an earlier preset → replacement focused.
3. save from the bar → new slot focused.
4. no update ever → falls back within 10 frames, leaves no frame queued; unmount cancels a pending frame.

## Failure proof on `91a0e66`

`ToolsOverlay.tsx` restored from `91a0e66`, same test file: `Tests 2 failed | 10 passed (12)`.
- `focuses the add slot after removing the last preset …`: `AssertionError: expected <body>…(1)</body> to be <button type="button" …>`
- `focuses the new slot after a save from the bar …`: `AssertionError: expected <button …> to be <button …>` (focus on the wrong slot).
New code restored afterwards: 12 passed.

## Commands

| Command | Result |
|---|---|
| `check-changed.sh` (absolute path) | Prettier, ESLint, vitest related passed; its tsc step flagged 2 test type errors, fixed; the same files then passed `eslint --max-warnings 0` and `prettier --check` directly |
| `npm run typecheck` | all 4 projects pass |
| `npx vitest run src/app/editor/tools --maxWorkers=2` | 3 files, 29 tests pass |
| `npm run build:e2e` | ok |
| `playwright e2e/u2-presets.spec.ts --project=chromium-landscape` (port 5939) | 4 passed |
| `playwright e2e/u2-presets.spec.ts:57 --project=webkit-landscape --repeat-each=3` | 3 passed |

Not run: `e2e/u2-presets.spec.ts:202` is inside the CI-only failing flow; the WebKit load race is not reproducible solo.

## Open issues

- The WebKit CI failure itself (`e2e/u2-presets.spec.ts:202`) was not reproduced locally; the fix addresses the
  stale-DOM hand-off, which matches the symptom (add slot never focused).
- Saves beyond the bar capacity never change the DOM signature, so that hand-off waits 10 frames (~160 ms) and then
  uses the unchanged fallback.
