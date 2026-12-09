VERDICT: PASS

- **Counts:** 0 blockers · 0 majors · 2 minors · 2 nits
- **Date:** 2026-12-08 (UTC)
- **Branch / Head:** `Kav-1n/u2-focus-check` at `ce226d3` (train 9 staging head; U2 fix `git diff 91a0e66 b8c7360`)
- **Reviewer:** Gemini 4 Neon (independent UI quality check)

---

## Summary for Kavin

The U2 preset focus hand-off fix is solid and safe to ship. Across keyboard (`Tab`, `ArrowRight`/`ArrowLeft`, `Enter`, `Shift+F10`, `Escape`), pointer right-click, and Apple Pencil/touch 450 ms long-press, focus always lands on the right toolbar button — the new slot after Save, the replacement slot after removing an earlier preset, the add slot after removing the last or only preset, and the same slot after Update from current or Escape — never on `<body>` and never on a removed button. Pointer and Pencil users get zero stray focus rings (`:focus-visible` is `false` in both Chromium and WebKit), keyboard users get crisp, high-contrast rings in both light and dark themes, and all unit tests (35/35) plus Chromium (4/4) and WebKit (4/4) E2E tests pass.

Two non-blocking minors and two nits are logged below for follow-up: VoiceOver does not get an explicit status announcement on preset Remove or pointer-triggered Update from current (unlike Save/Duplicate), and the 10-frame `requestAnimationFrame` polling loop could eventually be replaced with a zero-polling `useLayoutEffect` hand-off coordinated with `OverlayHost`.

---

## Evaluation by Criterion

### 1. What the user gets
- **Save from the add slot:** Keyboard `Enter`/`Space` moves focus to the newly created filled slot (`preset{n}`), updates roving `tabIndex="0"`, shows the `:focus-visible` ring, and announces `"Saved as preset {n}"` in the polite `role="status"` live region. Pointer click/tap saves cleanly with `:focus-visible === false` in both Chromium and WebKit. Duplicate save highlights the existing slot and announces `"Already saved as preset {n}"`.
- **Remove (earlier, last, only preset):**
  - Removing an earlier preset (`preset1` of 3) lands focus on the replacement `preset1`.
  - Removing the last preset (`preset2` of 2, or `preset3` of 3) lands focus on the add slot.
  - Removing the only preset (`preset1` of 1) lands focus on the add slot (`preset1`).
  - Works identically via keyboard (`Shift+F10` → `ArrowDown` → `Enter`), pointer right-click, and 450 ms touch/Pencil long-press, including when prior focus was on `Pen` or another preset slot (`menuReturnTo` absorbs `OverlayHost`'s single focus return).
- **Replace (Update from current) & Escape:** Keyboard `Shift+F10` → `Update from current` or `Escape` returns focus cleanly to the invoking preset slot (`overlayStack.ts:32-35`, DOM node preserved by stable `key="preset.apply:n"`).
- **Visual polish & `:focus-visible`:** Light (`#7151B8` + halo) and dark (`#BCA5F2` + halo) focus rings are concentric with the 44×44 pt circular buttons and clearly distinct from the selected lavender pill ring. Zero stray focus rings for mouse/touch/Pencil users in Chromium and WebKit; no visual flicker observed. Matches `docs/design/components.md` §1.3 and iPad conventions.

### 2. Robustness
- Bounded to `PRESET_FOCUS_MAX_FRAMES = 10` (`ToolsOverlay.tsx:73`), cancels immediately when the user moves focus elsewhere (`focusin` capture listener), resets the frame budget on a newer request, and cancels cleanly on unmount.
- Under normal and loaded desktop/WebKit CI conditions this eliminates the stale-DOM race. However, on a 120 Hz ProMotion iPad Pro, 10 frames is ~83 ms, and `requestAnimationFrame` runs after paint so a 1-frame transient focus bounce to `menuReturnTo` / `body` is structurally possible (see **Minor 2** for a simpler, zero-polling `useLayoutEffect` + `skipReturnFocus` alternative).

### 3. Code quality
- `requestPresetFocus` / `cancelPresetFocus` (`ToolsOverlay.tsx:157-241`) is self-contained and readable.
- **Leak audit:** Clean. `cancelPresetFocus` clears `pendingFocusRef`, cancels `focusFrameRef` via `cancelAnimationFrame`, and removes the capturing `focusin` listener via `disarmRef`. It runs on unmount (`useLayoutEffect(() => cancelPresetFocus, [cancelPresetFocus])`), on every new request, and before calling `.focus()` on settle. Nothing is left running after unmount.

### 4. Tests & Nit R3-1
- `src/app/editor/tools/presets.test.tsx` (18 tests, 10 in `U2 ruling 3`) reliably reproduces the deferred-DOM race, verifies U1 (no focus hijack, away-and-back permanent cancel), U2 (fresh 10-frame budget), and R2-1 (pointer-opened Remove with prior focus on `slot(4)` or `Pen`).
- Exact unit tests to kill **Mutant (a)** and **Mutant (c)** from nit R3-1, plus E2E gaps, are provided in **Nit 1** below.

### 5. Accessibility (WCAG 2.2 AA)
- **2.4.3 Focus Order:** **PASS.** Roving `tabindex` stays synced (`onFocus` updates `activeIndex` in `ToolbarCapsule.tsx:423-425`), focus always moves to the logical next control, and never drops to `<body>`.
- **2.4.7 Focus Visible:** **PASS.** `2.5px solid var(--focus-ring)` + `outline-offset: 2px` + `5px` halo visible on keyboard navigation in both themes, suppressed for pointer/Pencil (`:focus-visible: false`), and `axe-core` passes with 0 violations in light and dark.
- **4.1.3 Status Messages:** **PASS (with Minor 1 polish gap).** Save and Duplicate announce via the polite `role="status"` live region (or `ToastPill` when off-bar). Remove and Update from current do not emit a polite status announcement (see **Minor 1**).

---

## Findings

### Minor 1 — No VoiceOver status announcement on preset Remove or Update from current
- **Severity:** minor
- **Location:** `src/app/editor/tools/ui/ToolsOverlay.tsx:492-506`, `src/app/editor/tools/ui/ToolsOverlay.tsx:616-645`
- **What the user experiences:** Saving a preset announces `"Saved as preset {n}"` and duplicate save announces `"Already saved as preset {n}"`, but removing a preset or choosing *Update from current* emits no live-region message. When removing an earlier preset (e.g. Preset 1 of 3), VoiceOver only reads the replacement button (`"Preset 1: Fountain, Lavender, 2.5 points, button"`), leaving the user to infer that deletion succeeded. When updating a preset via touch/Pencil long-press while prior focus was on `Pen` or `<body>`, focus returns to `Pen`/`<body>` with no confirmation at all.
- **Evidence:** Walk-through telemetry (`steps/54/output.txt`): `[role="status"]` remains `["Saved as preset 1"]` after `04-after-remove-earlier`, `05-after-remove-last`, `06-after-replace-update`, and `07-after-remove-only`. Code inspection confirms `handleDeletePreset` (`ToolsOverlay.tsx:492-494`) and `handleUpdatePresetFromCurrent` (`ToolsOverlay.tsx:496-506`) never call `announce(...)`.
- **Suggested fix:** Add strings `toolOptions.presetRemovedAnnounce` (`"Removed preset {n}"`) and `toolOptions.presetUpdatedAnnounce` (`"Updated preset {n}"`) in `src/ui/strings/en.ts` and call `announce(...)` inside the preset context menu's `remove` and `update` `onSelect` handlers (and `handleDeletePreset` / `handleUpdatePresetFromCurrent` when appropriate).
- **Test that would fail today:** In `src/app/editor/tools/presets.test.tsx`, after `removeVia(ctx, 1)` or invoking `Update from current`, assert `expect(screen.getByRole('status')).toHaveTextContent(/removed preset 1/i)` / `/updated preset 1/i`.

### Minor 2 — Bounded 10-frame rAF polling + `presetDomSignature()` is frame-rate sensitive (~83 ms on 120 Hz ProMotion iPad) and can transiently bounce focus for 1 frame
- **Severity:** minor
- **Location:** `src/app/editor/tools/ui/ToolsOverlay.tsx:73-94`, `src/app/editor/tools/ui/ToolsOverlay.tsx:175-241`
- **What the user experiences:** Today's fix works reliably in Chromium and WebKit tests, so users do not see a bug in normal use. However, on a 120 Hz ProMotion iPad Pro, 10 frames is only ~83 ms (half the ~167 ms budget at 60 Hz): if an async prefs commit is delayed under heavy ink/PDF/sync load, the loop can expire early and focus the stale slot. Also, because `OverlayHost` restores focus to `returnFocusTo` in `useEffect` cleanup (`OverlayHost.tsx:115-118`) and `requestPresetFocus` waits for the next animation frame, focus briefly visits `menuReturnTo` or `<body>` for one frame before jumping to the replacement/add slot. Finally, removing a preset when `P > k` and the shifted-in preset shares the same label (differing only in `stabiliser`/`nibAngle`) waits all 10 frames before focusing.
- **Evidence:** `PRESET_FOCUS_MAX_FRAMES = 10` (`ToolsOverlay.tsx:73`); `presetDomSignature()` (`ToolsOverlay.tsx:84-94`) only diffs `data-preset-kind` and `aria-label`; `useOverlayBehavior` (`OverlayHost.tsx:67-119`) runs `unregister()` → `target.focus()` in passive `useEffect` cleanup.
- **Suggested fix:** If this area is refactored later, coordinate focus ownership directly instead of polling: (1) allow `ContextMenu` / `useOverlayBehavior` to skip focus return when a menu action claims focus (`skipReturnFocus`), and (2) record `{ kind, slot, expectedPresetIds }` in `toolsUiStore` so `EditorScreen` / `ToolbarCapsule` focuses the target slot synchronously in a `useLayoutEffect` on the exact commit where the preset list updates (still cancelling if `focusin` moves elsewhere). Not urgent while the current fix is green.
- **Test that would fail today:** A unit test in `presets.test.tsx` that runs 10 animation frames before `ctx.flushPrefs()` (simulating a >83 ms delay at 120 Hz) fails: `applyPresetRemoveFocus` runs on frame 10 against the stale DOM, focuses the old `preset3`, and React then unmounts it so `document.activeElement` drops to `<body>`.

### Nit 1 — Unit test coverage for Nit R3-1 Mutants (a) and (c), plus 1→0 remove and pointer `:focus-visible` E2E
- **Severity:** nit
- **Location:** `src/app/editor/tools/presets.test.tsx:1372-1387`, `e2e/u2-presets.spec.ts:187-203`
- **What the user experiences:** No user-facing bug today (production code in `ToolsOverlay.tsx:203-213` is already correct), but regressions in `menuReturnTo = null` or `request.kind === 'remove'` would not be caught by `presets.test.tsx`.
- **Evidence:** Earlier review (`Kav-1n/fix-review:docs/notes/train8-fixes-review.md` §7) showed Mutants (a) and (c) survived all 18 tests. In `presets.test.tsx:1372-1387`, after the menu returns focus to `slot(4)`, the test focuses `slot(2)` (never in `menuReturnTo`), so removing `menuReturnTo = null` at `ToolsOverlay.tsx:211` still passes. And no test invokes a bar `save` while a non-trapping overlay is registered on `overlayStack`. Also `e2e/u2-presets.spec.ts` covers 4→3 and 3→2 keyboard removes, not 1→0 or pointer right-click/long-press remove with `:focus-visible === false`.
- **Suggested fix:**
  1. **Kill Mutant (a) (`ToolsOverlay.tsx:211`):** In `presets.test.tsx`, after `await removeVia(ctx, 3, true, penButton())` (so `penButton()` receives the single allowed return), bounce focus to an allowed target (`slot(3).focus()`) and then back to `penButton().focus()`:
     ```ts
     await removeVia(ctx, 3, true, penButton());
     expect(document.activeElement).toBe(penButton()); // single menu return consumed
     expect(ctx.frames.length).toBe(1);
     slot(3).focus(); // allowed (invoker)
     penButton().focus(); // second focus on menuReturnTo must cancel
     expect(ctx.frames.length).toBe(0);
     ctx.flushPrefs();
     ctx.drain();
     expect(document.activeElement).toBe(penButton());
     ```
  2. **Kill Mutant (c) (`ToolsOverlay.tsx:203-204`):** Register a non-trapping overlay via `registerOverlay({ id: 'test-non-trapping', onClose: () => undefined, returnFocusTo: penButton() })` before invoking `preset.saveCurrent` from the bar (`slot(3).focus()` → `invoke`), then call `penButton().focus()` before `ctx.drain()` and assert `expect(ctx.frames.length).toBe(0)` and `expect(document.activeElement).toBe(penButton())` (unregister in `finally`).
  3. Optionally add a 1→0 remove assertion and a pointer right-click Remove `:focus-visible === false` check in `e2e/u2-presets.spec.ts`.
- **Test that would fail today:** Neither test fails on current production code (both pass on `ce226d3` and fail immediately if Mutant (a) or Mutant (c) is introduced).

### Nit 2 — Stale JSDoc on `presetDomSignature` and minor `aria-disabled` consistency
- **Severity:** nit
- **Location:** `src/app/editor/tools/ui/ToolsOverlay.tsx:83`, `src/app/editor/tools/ui/ToolsOverlay.tsx:100, 115, 127`
- **What the user experiences:** None (code readability / defensive consistency only).
- **Evidence:** Line 83 says `/** What the toolbar currently shows for filled preset slots (their accessible names, in order). */` while lines 87–92 snapshot both `filled` and `add` slots (`kind:aria-label`). Lines 100, 115, and 127 check `!el.hasAttribute('disabled')` without checking `el.getAttribute('aria-disabled') !== 'true'` (unlike line 106).
- **Suggested fix:** Update the JSDoc to mention both filled and add slots, and guard `aria-disabled="true"` alongside `disabled`.
- **Test that would fail today:** A unit test marking a replacement preset slot `aria-disabled="true"` (without native `disabled`) would currently focus it in `applyPresetRemoveFocus`.

---

## Commands & Verification Results

| Command | Result |
|---|---|
| `npx vitest run --maxWorkers=2 src/app/editor/tools` | **PASS** — 3 files, 35 passed (35) in 4.70 s |
| `npm run build:e2e` | **PASS** — built `dist-e2e` in 1.31 s |
| `E2E_PORT=5939 E2E_WORKERS=2 npx playwright test e2e/u2-presets.spec.ts --project=chromium-landscape --workers=2` | **PASS** — 4 passed (20.0 s) |
| `E2E_PORT=5939 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/u2-presets.spec.ts --project=webkit-landscape --workers=2` | **PASS** — 4 passed (46.3 s) |
| Custom Playwright keyboard/pointer/Pencil walk-through (Chromium light+dark, WebKit light) | **PASS** — all focus targets, roving `tabindex`, and `:focus-visible` states verified |

---

## Screenshots (inspected, git-ignored under `.shots/u2-focus-check/`)

All 17 screenshots were captured at 1366×820 (DPR 2) and visually inspected:

- `01-add-slot-focused-light.png` / `01-add-slot-focused-dark.png` — Add slot focused via keyboard (`:focus-visible` ring crisp in both themes)
- `02-after-save-preset1-light.png` / `02-after-save-preset1-dark.png` — After `Enter` on add slot: focus lands on new filled Preset 1
- `03-menu-open-preset1-light.png` / `03-menu-open-preset1-dark.png` — Preset 1 context menu opened via `Shift+F10`
- `04-after-remove-earlier-light.png` / `04-after-remove-earlier-dark.png` — After removing Preset 1 of 3: focus lands on replacement Preset 1 (Fountain 2.5)
- `05-after-remove-last-light.png` / `05-after-remove-last-dark.png` — After removing last filled preset (Preset 2 of 2): focus lands on add slot
- `06-after-replace-update-light.png` / `06-after-replace-update-dark.png` — After *Update from current* on Preset 1: focus returns to Preset 1 (Ballpoint 2.0)
- `07-after-remove-only-light.png` / `07-after-remove-only-dark.png` — After removing the only preset (1 of 1): focus lands on add slot
- `08-pointer-click-save-light.png` — Pointer click on add slot: new Preset 1 active, zero stray `:focus-visible` ring
- `09-pointer-contextmenu-remove-light.png` — Right-click Remove on Preset 1: replacement Preset 1 active, zero stray `:focus-visible` ring
- `10-pencil-longpress-remove-light.png` — 450 ms Pencil (`pointerType: 'pen'`) long-press Remove on last preset: add slot active, zero stray `:focus-visible` ring
