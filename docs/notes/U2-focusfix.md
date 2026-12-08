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

## Round 2 (2026-12-08, review blocker U1 + minor U2)

### Change (`ToolsOverlay.tsx`)
- U1: `requestPresetFocus` arms a capturing `focusin` listener with every request. It cancels the request (frame
  cancelled, pending ref cleared, listener removed) when focus lands on anything except `document.body`,
  `document.documentElement`, an element inside `[role="menu"]` (the closing menu), or the exact invoker element(s)
  captured at request time (the element focused outside the menu, plus for Remove the `preset<slot+1>` element the
  menu returns focus to). Another preset slot cancels. The tick settles (`cancelPresetFocus()`) before it calls
  `focus()`, so its own focus cannot trip the listener. Listener is also removed on settle, on a new request, and on
  unmount (the layout-effect cleanup is `cancelPresetFocus`).
- Away-and-back: the first unexpected `focusin` cancels permanently, so a later return to the invoker does not
  revive the hand-off; nothing is stolen afterwards.
- Minor U2: the frame counter is a ref reset per request; a new request cancels the old one and gets a fresh 10 frames.
- Nit U3 (`presetDomSignature` ignores non-label fields such as `nibAngle`/`stabiliser`, so two otherwise equal
  unnamed presets cause a 10-frame wait before the unchanged fallback focus): for `docs/KNOWN_ISSUES.md`; not edited
  here because the file is outside my allowed paths. Coordinator please add it.

### Tests (3 new, plus the frame mock now honours `cancelAnimationFrame`)
1. "does not steal focus a user moved to another slot before a late frame fires (U1)".
2. "gives a second request inside the wait window a fresh 10-frame budget (U2)" (second request after 8 frames, 9 more frames still pending, then slot 2 add slot wins).
3. "drops the hand-off when focus moves away and back before the frames drain (U1)" (design case: cancelled on the first away move; `focus()` is never called afterwards).

Failure on `a5e2af4` (`ToolsOverlay.tsx` restored from it, same tests): `Tests 3 failed | 12 passed (15)`
- 1: `AssertionError: expected <button type="button" …(9)…> to be <button type="button" …(7)…>` (focus yanked back from slot 3 to slot 1)
- 2: `AssertionError: expected +0 to be 1` (old shared counter gave up early, nothing pending)
- 3: `AssertionError: expected "focus" to not be called at all, but actually been called 1 times`
After the fix: `src/app/editor/tools` 3 files, 32 tests pass.

### Commands
| Command | Result |
|---|---|
| `npm run typecheck` | all 4 projects pass |
| eslint `--max-warnings 0` + `prettier --check` on the 2 files | clean |
| `vitest run src/app/editor/tools --maxWorkers=2` | 32 passed |
| `npm run build:e2e` | ok |
| `playwright e2e/u2-presets.spec.ts:57 --project=webkit-landscape --repeat-each=5` | 5 passed |
| `playwright e2e/u2-presets.spec.ts --project=chromium-landscape` | 4 passed |

## Round 3 (2026-12-08, re-check major R2-1)

### Cause
A pointer-opened preset menu (450 ms touch/Pencil long-press, WebKit right-click) made `OverlayHost` record the
previously focused element (for example `preset4` or Pen) as the menu's `returnFocusTo`. The Remove request's expected
set held only `preset<slot+1>`, so the menu's own single focus return fired `focusin` on an unexpected element and
cancelled the hand-off. Focus stayed on the old element; with prior focus on `preset4` (removed) it dropped to `<body>`.

### Fix (`ToolsOverlay.tsx`)
For a Remove request, `requestPresetFocus` reads `getOverlayStack().at(-1)?.returnFocusTo` while the menu is still
mounted. `onFocusIn` accepts that element once (the variable is cleared on first use), so the menu's single return
never cancels the hand-off; any later move elsewhere still cancels. If the recorded element was removed, the menu skips
its return (not connected) and the hand-off proceeds. Result: focus goes to the replacement or the add slot.

### Tests (3 new in `presets.test.tsx`; `removeVia` gained an optional prior-focus argument)
1. pointer-opened menu on preset 1, 4 presets, prior focus on slot 4: ends on the replacement slot 1.
2. pointer-opened menu on preset 3, 3 presets, prior focus on Pen: ends on the add slot.
3. single use: after the menu's return the hand-off is still pending (1 frame); a second move to slot 2 cancels it and
   focus stays there.

Failure on `f236723` (`ToolsOverlay.tsx` restored from it): `Tests 3 failed | 15 passed (18)`
- 1: `AssertionError: expected <body>…(1)</div></body> to be <button …>` (focus lost to body)
- 2: `AssertionError: expected <button …(2)…> to be <button …(1)…>` (focus left on Pen)
- 3: `AssertionError: expected +0 to be 1` (hand-off already cancelled by the menu's return)
After the fix: `src/app/editor/tools` 35 passed (all round 1 and 2 tests included).

### Commands
| Command | Result |
|---|---|
| `npm run typecheck` | all 4 projects pass |
| eslint `--max-warnings 0` + `prettier --check` on the 2 files | clean |
| `vitest run src/app/editor/tools --maxWorkers=2` | 35 passed |
| `npm run build:e2e` | ok |
| `playwright e2e/u2-presets.spec.ts --project=chromium-landscape` | 4 passed |
| `playwright e2e/u2-presets.spec.ts:57 --project=webkit-landscape --repeat-each=3` (`nice -n 10`) | 3 passed |
