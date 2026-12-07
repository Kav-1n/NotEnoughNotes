# Rulings B12 — hand-off note

Task `task_a4e4c6cbf3ba` (2026-12-07): apply the coordinator's 18 B12 rulings (`J1`–`J18`) to `docs/task-specs/B12.md`
and write `docs/task-specs/reviews/B12-review.md`. Docs only; no code, no commits (shared worktree).

## Outcome
- **B12.md:** rulings 1-18 applied (`J1`-`J18`), all `(coordinator: confirm)` and `(proposal ...)` marks removed, and
  `## Coordinator rulings (2026-12-07)` added at the end:
  - **J1 (`config.ts` & synced ranges):** `B1b` creates `src/engine/input/config.ts` with all ADR-0006 and ADR-0002 §6
    entries except `holdDelayMs` and `snapDelayMs` (which live only in B2's `src/model/prefs.ts`: `DEFAULT_GESTURES`,
    `GESTURE_RANGES`, `GESTURE_ACTION_KEYS`), and with `angleLockToleranceDeg: 5` replacing `highlighterLockDeg`. B12
    owns `config.ts` and `config.test.ts` afterwards, tests synced range boundaries (`399`/`400`/`1200`/`1201` on
    `hold.delayMs`, `299`/`300`/`1000`/`1001` on `snap.delayMs`) through `prefs.setGesture` then `prefs.get` on
    `createTestServices()`, and asserts the 8 `palm.*` entries in `config.ts` equal B2w's `keys.ts`.
  - **J2 (No snap members on `ToolSettingsApi`):** Dropped `snapEnabled`, `snapDelayMs`, and `setSnapEnabled` from
    `ToolSettingsApi`. B3 reads `snap.enabled` and `snap.delayMs` from `prefs.get('gestures')` and writes `snap.enabled`
    via `prefs.setGesture`; B12's `GestureSettingsSection` writes `snap.enabled` and `snap.delayMs` via
    `prefs.setGesture`.
  - **J3 (One pointer interceptor seam):** `B1b`'s `SelectionEnv.setPointerInterceptor(fn: (p: ToolPointer) =>
    PointerClaim | null): Unsubscribe` (`PointerClaim = { onPointerMove, onPointerUp, onPointerCancel(p, reason:
    'system' | 'palm' | 'lifecycle') }`) is installed by B3s and queried first after `grazingMs` for 1-finger touches;
    `reclassifyAsPalm` calls `claim.onPointerCancel(p, 'palm')`; Rule 8 treats an active 1-finger `PointerClaim` like a
    provisional finger stroke; `SelectionApi` stays `{ get, set, clear, toMeta, restore }`.
  - **J4 (Single gesture/palm install):** `B1b` ships `src/engine/gestures/index.ts` with `installGestures(env:
    GesturesEnv): GesturesInstall | null` returning `null`. B12 replaces it and creates `src/engine/palm/**` from inside
    `installGestures` (no `src/engine/palm/index.ts` stub in B1b). Additive `// B12` blocks in
    `src/engine/input/{router,gesture,contacts}.ts` are allowed if needed.
  - **J5 (`view.panHold` action):** Registered by `installGestures` (`group: 'view'`, `title: t('editor.panHold')`,
    `shortcuts: [{ key: 'Space' }]`, `displayOnly: true`, args `{ active: boolean }`) calling
    `env.router.setSpacePanActive(active)`; keymap's dedicated hold path invokes it when focus is not on a button, link,
    form control, widget role, or editable.
  - **J6 (Edge deferral is B1b's):** B1b subscribes `device.edgeProtection` to `bridge.setEdgeDeferral`; B12 never calls
    `setEdgeDeferral` and owns only the Settings toggle row in `OneFingerDragRowGroup`.
  - **J7 (Gesture validation in B2):** Dropped `readGesturePrefs` (B2's `readGestures` already validates ranges); B12
    exports `resolveGestureAction(settings, key, actions)` (falling back to `DEFAULT_GESTURES[key]` when an action ID is
    unregistered), `readPencilPrefs(raw)`, and choice helpers writing via `prefs.setGesture`.
  - **J8 (`'gesture'` topic):** B1b implements `EngineTopic` `'gesture'` (`GestureSnapshot`, `GestureEvent`,
    `emitGesture` on `GesturesEnv` and `ToolContext`); B12 adds `subscribeGestureEvents(engine, cb)` in
    `src/engine/gestures/events.ts` for the 7 Test Pad chips (`undo2`, `redo3`, `scroll1`, `longPress1`, `palm`,
    `scribbleErase`, `holdShape`).
  - **J9 (`editor.overlay` slot):** Declared in B1b's `SlotMap` block (`{ engine, notebookId, widthClass, hand }`);
    B12's HUD fills it from `src/app/editor/installs.ts`.
  - **J10 & J11 (Positional actions & 1-finger tap/double-tap):** Positional actions read `ActionContext.point` (never
    `args`). 1-finger tap immediately invokes `text.insertAt` (when Text tool active) else `selection.selectAt` with
    `ctx.point` and `source: 'gesture'`; double tap on empty canvas (`env.hit` null at both taps, not `draw` or Text
    tool) toggles `fitWidth` ↔ previous zoom.
  - **J12 (Keymap rules):** Chord uniqueness test + dev `console.error`; disabled match returns without
    `preventDefault()`; Escape chain (`closeTopOverlay` -> `selection.cancel` -> `text.stopEditing` ->
    `selection.clear` -> `view.focusToggle`); bare navigation keys skipped in composite widgets and native inputs;
    `Cmd+Z`/`Shift+Cmd+Z` skipped in native `input`/`textarea` while canvas `contenteditable` boxes run notebook undo;
    B12 registers 6 actions (`help.shortcuts`, `find.open`, `view.sidebarToggle`, `notebook.new`,
    `view.toggleDiagnosticsHud`, `view.panHold`).
  - **J13-J18 (HUD, Tip, Test Pad, Settings split, Smaller items, Citations):** `diagnostics.hud` device key (`false`),
    `?hud=1` forces HUD on without writing the key, `window.__nen.hud` e2e-only; `registerTipDispatcher` falls back to
    U1 `showToast` when `services.idle.isIdle()` and `view.focusToggle` is not `checked`; `createTestPadSession` in
    `src/app/keyboard/testPad.ts` over an in-memory B2 notebook and private `createActionRegistry()`; B12 exports
    `OneFingerDragRowGroup`, `GestureSettingsSection`, and `PencilActionRows` from `src/app/keyboard/` with zero imports
    between B3, B3s, and B12; `export * from './scribble';` in `src/ink/index.ts`; 17 `en.ts` keys in B12's block; zero
    line-number citations or confirm/proposal marks; all lines `<= 120` chars with a blank line before every heading.
- **B12-review.md:** Created `docs/task-specs/reviews/B12-review.md` (`gemini-4-carbon` (high) reviewing
  `claude-opus-5-5` (high) in `..\b12-gestures`, branch `Kav1n/b12-gestures`, E2E port `5883`) covering all 10 required
  probe areas.

## Open issues / follow-ups
- None blocking B12 after the coordinator's one-pass companion amendments to `B1b.md`, `B2` (`B2w.md`), `U1.md`,
  `ARCHITECTURE.md`, and `ADR-0006` §5/§11 described in `J1`–`J17`.
- **Other-doc discrepancy already noted in `J1`:** `docs/design/screens/11-settings.md` §2.3 lists `300–1500 ms` for
  the Hold duration slider, whereas `ADR-0006` §5 (`hold.delayMs` `400–1200 ms`, default `500 ms`) and B2w's
  `GESTURE_RANGES['hold.delayMs']` are authoritative; V1 will update `11-settings.md` §2.3 to `400–1200 ms`.
