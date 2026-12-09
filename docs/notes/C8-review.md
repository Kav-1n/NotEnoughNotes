# C8 review: tool lock and Option-drag duplicate

| | |
|---|---|
| Reviewer | Opus, Orca worker (task `task_42add75bd20c`, dispatch `ctx_630039485d81`). Review only: no code changed. |
| Date | 2026-12-09 (UTC) |
| Branch | `Kav-1n/c8-tool-lock`, `d57f646..9a5f022` (one commit, 36 files, +1476/−34) |
| Judged against | `docs/task-specs/C8.md` (rulings 1-8 at :264-290 win over the body), `docs/notes/C8.md`, `AGENTS.md`, and the coordinator's path grants and owner decisions in the dispatch |

## Verdict

**FIX NEEDED: 0 blocker, 2 major, 6 minor, 7 nit.**

Most of C8 is solid and well tested:
- Stored settings from before C8 migrate correctly.
- The eraser lockstep holds both ways through the UI and across a reload, with no new IndexedDB key.
- The menu opens only on the three lockable tools.
- Names and announcements are right, and axe is clean.
- The Option-drag write path works with a real Alt+drag: one undo step, fresh ids, later HLCs, cloned assets, an unclamped delta and the clones selected.
- The queued gate (ticket 152) is green: 8 unit files, and 7 specs on 4 projects.

Two problems must be fixed before merge:

1. **F1:** unlocked Text goes back to the previous tool inside the capture-phase `pointerdown` that ends the edit. Three things go wrong:
   - the same tap then reaches the pen and draws a dot;
   - the next Text tap is swallowed;
   - touching chrome while editing switches the tool away. This covers the active Text button (so Text options no longer opens), More and a right-click on Text.
2. **F2:** the *Keep tool selected* menu is positioned with a hard-coded 232 px width, so it is clipped by 17 px at 320 pt and with the right dock. The branch's own `@layout` test fails on `webkit-slim`. `npm run ci` runs that project, but neither gate did.

## Findings

### F1 (major): the Text return runs inside the capture-phase pointerdown, so the tap that ends the edit leaks into the pen and chrome breaks

**Where**
- `src/features/text/controller.ts:201-218`: the new return block in `stopEditing`. It runs for `'action'`, `'escape'`, `'pointer'` and `'focus'` when Text is unlocked.
- `controller.ts:396-416` (registered with capture at `:431`): a pointerdown outside the text UI sets `endedEdit = true` and calls `stopEditing('pointer')`. Touch returns early at `:412`.
- `controller.ts:350-357`: a blur calls `stopEditing('focus')` unless focus moved into the text UI.
- `controller.ts:143-147`: `insideUi` counts only the text UI (`UI_ATTR`) and the box host as inside. The toolbar, popovers and menus count as outside.
- `src/features/text/tool.ts:17` is the only consumer of `consumeEndedEdit()`, and it is called from the Text tool's own `onPointerDown`.

**Mechanism**
- The tool switches before the router delivers that same pointerdown, so the previous tool (the pen) receives the gesture.
- The Text tool never sees the pointerdown that would consume `endedEdit`. The flag stays set and swallows the first tap after Text is selected again.
- Chrome counts as outside, so a pointerdown on a toolbar button ends the edit and switches the tool before the button's click handler runs.

**Evidence** (probes with real Playwright input, run in /tmp copies)
- Head was run on `chromium-landscape` and `webkit-landscape`, with the same results on both. Base was run on `chromium-landscape`.

| Case | Base `d57f646` | Head `9a5f022` |
|---|---|---|
| A: mouse or Pencil tap on empty paper while editing | edit ends, tool Text, strokes 0 | edit ends, tool Ballpoint, **strokes 0→1 (a pen dot)** |
| A: first tap after selecting Text again | places a box | **swallowed** (stale `endedEdit`); the next tap places a box |
| A: finger tap outside while editing | places a new box, tool stays Text | same: the return never runs for a finger (N4) |
| C1: click the active Text button while editing | edit ends, Text options opens | tool flips Ballpoint→Text, **no popover** |
| C2: next tap on the paper | closes the popover | **swallowed** |
| C4/C5: a format-bar button while editing | edit kept | edit kept (OK) |
| C6: More while editing | tool stays Text | **tool Ballpoint** |
| C8: right-click Text while editing | no menu on base | menu opens, **tool Ballpoint** |

- D1 (chromium, CDP touch): a finger tap on the Text button while editing leaves the Text options popover open while the tool is Ballpoint. This comes from the `'focus'` return.

**Why it is major**
- Ruling 1 (owner option A) is "after typing in a text box, return to the previous pen or tool".
- Instead, ending the edit by tapping the page also writes a stroke the user did not make, and the next placement fails silently.
- The Text options button (font, size, colour) cannot be opened while a box is being edited. The dispatch (check 2) asked for exactly that interaction to be protected.
- Only Escape is tested: `integration.test.ts:1107` and the E2E.

**Fix**
1. Do not switch tools inside the capture-phase pointerdown. Two options:
   - mark a pending return there, and run it when that pointer ends (a one-shot capture `pointerup`/`pointercancel` for the same `pointerId`), after the Text tool has swallowed the gesture through `consumeEndedEdit()`;
   - or run the return from `tool.ts` when `consumeEndedEdit()` is true and Text is unlocked.
2. End the edit but skip the return when the pointerdown target, or for `'focus'` the newly focused element, is chrome: inside `[data-nen-toolbar]`, a `[role="dialog"]`, a `[role="menu"]` or an overlay root.
   - For `'focus'`, return only when focus went to the body or the canvas.
   - The active Text button must open Text options, as on base.
3. Clear `endedEdit` when the active tool changes (and in `deactivate`), so it can never swallow a later tap.
4. Add E2E tests on chromium and one WebKit project:
   - a tap outside makes no new stroke and returns to the previous pen;
   - after selecting Text again, the first tap places a box;
   - clicking the active Text button while editing opens Text options and keeps Text;
   - More and a right-click while editing keep Text.
5. Add `'pointer'` and `'focus'` cases to `integration.test.ts`.

### F2 (major): the menu position uses a hard-coded width, so the menu is clipped at 320 pt and with the right dock, and `webkit-slim` fails

**Where:** `src/app/editor/tools/ui/ToolsOverlay.tsx:659-678`.
- `left = max(12, min(innerWidth − 232, anchor.left))`. But the rendered menu is 242 px wide, and the ContextMenu sits about 7 px to the right of the wrapper (menu x = anchor.left + 7 at 1180). The right clamp is therefore 17 px short.
- `top` uses magic 120 and 112 offsets (the menu is 88 px high) and never clamps the bottom edge.
- The side docks are ignored: the menu always opens below the anchor.
- The `typeof window` guards at `:666` and `:674` are dead code, because this overlay only renders in the browser.

**Evidence**
- Probe H (chromium): the menu (242×88, 44 pt items) fits at 1180, 820 and 507, but not in two cases:
  - at 320×800, the Eraser menu spans x 95..337;
  - with the right dock at 1180×820, it spans x 955..1197.
  - Shots: `menu-eraser-320x800-light.png` and `menu-text-dock-right-1180x820-light.png` (the menu is cut at the right edge).
- Direct run of `npx playwright test e2e/c8-tool-lock.spec.ts --project=webkit-slim --grep @layout --workers=1`: **1 failed**.
  - The failure is at `c8-tool-lock.spec.ts:258`: "Expected: <= 321, Received: 337".
  - `webkit-slim` (320×800, `grep: /@layout/`, `playwright.config.ts:178-184`) is listed in `scripts/ci.ts:21`, so `npm run ci` fails on this branch.
- Gates 149 and 152 ran only `chromium-landscape`, `webkit-landscape`, `webkit-portrait` and `webkit-split`. The note says the menu is "clamped to the viewport (fits at 507 pt `webkit-split`)" (`docs/notes/C8.md:19`), but that was never tested at 320.

**Fix**
- Measure the rendered menu (a ref plus `useLayoutEffect`), then clamp `left` to `[12, innerWidth − width − 12]` and `top` to `[12, innerHeight − height − 12]`.
- For the left and right docks, place the menu beside the anchor: to the left of it for the right dock.
- Check whether `computePopoverPosition` (`src/ui/overlays/Popover.tsx:68`) or `placeBeside` (`src/app/editor/selection/placeSelectionBar.ts:202`) already does this, and reuse one instead of adding a third placement rule.
- Re-run the `@layout` test on `webkit-slim`, and add a right-dock case to it.

### F3 (minor): *Keep tool selected* has no visible checked state

**Where**
- `ToolsOverlay.tsx:702-706` passes `checked`.
- `src/ui/overlays/ContextMenu.tsx:168-169` renders `role="menuitemcheckbox"` with `aria-checked`. But its only visual state is `item.active`, which applies `.menuItemActive` (`:179`), and `Overlays.module.css` has no rule for `[aria-checked]`.
- As a result the item looks the same whether the tool is locked or not. Spec :119 says the item is "checked when locked".

**Impact:** screen readers get the state (axe passes), but sighted users can only infer it from the badge on the toolbar.

**Fix**
- Render a trailing check (or a switch-like) glyph in ContextMenu when `checked === true`. Every checkable menu then gains it. Passing `active: checked` is a cheaper alternative.
- Add an E2E assertion on `aria-checked` going from false to true. No such assertion exists today.

### F4 (minor): focus does not return to the anchor after a long-press menu

**Where**
- `ContextMenu.tsx:76-82` calls `useOverlayBehavior` without `returnFocusTo`.
- `src/ui/overlays/OverlayHost.tsx:113-150` supports `returnFocusTo`. Without it, `resolveReturnTarget` (`:80-95`) falls back to the element that was focused when the menu opened, or to a recent external trigger.
- A long-press with a finger or Pencil does not focus the button, and WebKit never focuses buttons on tap.

**Evidence**
- Probe G2 (CDP touch long-press, then Escape): after the Shapes menu and after the Eraser menu, focus went to the Text button, which had been focused earlier, instead of to the anchor.
- After a mouse right-click (probe N), focus did return to the anchor, because the click had focused it.
- After *Keep tool selected* is chosen with Enter (G4), focus also lands on the right button.
- Dispatch check 4 requires focus to return to the button when the menu closes.

**Fix:** add a `returnFocusTo` prop to ContextMenu, pass it on to `useOverlayBehavior`, and have ToolsOverlay pass the anchor button (store the element, or look it up by `data-item-id` when the menu opens).

### F5 (minor): the badge covers the right end of the "T" crossbar and touches the Eraser glyph, and its disc is invisible on unselected buttons

**Where**
- `src/ui/primitives/Button.module.css:211-223`: `.lockBadge` (inset 4 px, a 14×14 disc in `--bg-selected`).
- `Button.module.css:168-172`: `.toolSelected .lockBadge` (a `--bg-surface` disc with a 1 px ring).
- `src/ui/primitives/ToolButton.tsx:64-68`: the 10 px pin, `aria-hidden`.

**Evidence** (probe I: chromium at 2×, measured from the DOM boxes and the pixels)
- **Overlap.** The badge box is (25,5)-(39,19) inside the 44 pt button; the icon box is (12,12)-(32,32).
  - The "T" crossbar spans x 15.3-28.6, y 15.3-17.8, so the disc covers its right ~3.5 pt: 37-39 device px of ink lie inside the badge in every state and theme.
  - The Eraser glyph has 13 px inside the badge and touches the ring. Shapes has 0.
  - **This refutes the note's "no overlap"** (`docs/notes/C8.md:129`). The clipped crossbar is visible in:
    - the builder's own `.shots/C8/badge-crops-4x-light.png` and `toolbar-badges-landscape-dark.png`;
    - my `webkit-toolbar-1180-light-all-locked-text-selected.png` and `btn-text-*-locked.png`.
- **Contrast.**
  - Pin against disc: 4.76:1 (light, unselected), 5.73:1 (light, selected), 8.98:1 (dark, unselected), 10.1:1 (dark, selected). Every state passes 3:1 for non-text contrast.
  - Disc against an unselected button: only 1.2:1 (light) and 1.12:1 (dark). The pin carries the meaning, so SC 1.4.11 is met, but on unselected buttons the disc adds nothing. In dark it is effectively a floating pin (`webkit-toolbar-820-dark-locked.png`).
- **Forced colours:** the unselected disc becomes Canvas with a 21:1 pin, and the selected one keeps the HighlightText ring (`btn-*-forced-colors.png`, `toolbar-forced-colors-1180.png`).
- **Requirements met:** the badge sits inside the 44 pt target, is `aria-hidden` and has pointer-events none.

**Owner view** (my real-size shots: 1180×820 light, 820×1180 dark, 320×800 light)
- The pin reads as "pinned", matches the menu icon, and three badges do not clutter the capsule.
- On first launch the only badge is on Shapes, and nothing explains it. At a glance it reads like a notification badge.
- On the selected Text tile, the white disc bites into the T. The owner will notice.

**Fix**
- Move the badge off the glyph. For example, a 12 px disc at inset 2 px (box x 29-41, y 3-15) clears the crossbar (x ≤ 28.6, y ≥ 15.3). Keep the 10 px pin, or use 9 px.
- Re-measure the Eraser, and re-shoot the 4× crops for all three tools in both themes and states.
- Optional (an owner call, because it needs a new string): a one-time hint on the first Shapes return or the first long-press, explaining the pin.

### F6 (minor): an undo, page change or cancel during the `prepareClone` await is not detected

**Where**
- The chain is `transform.ts:283-295` → `ops.ts:268-287` → `clipboard.ts:413-437` (`duplicateSelectionAtDelta`) → `pasteClip` (`clipboard.ts:297-369`).
  - At the lift (`transform.ts:283-295`), the claim is already `done` and calls `void commitDuplicateAtDelta(...)`.
  - The await is at `clipboard.ts:318`, and the only re-check after it is `:336-338` (`readOnly || history.busy`).
- Spec :156 asks for `!cancelled && !env.status.readOnly()` after the await. Nothing can cancel the window after the lift.

**Evidence** (probe L5, chromium: the selection is 1 stroke plus 1 image, and `history.undo` is invoked right after the lift)
1. The undo hit the step before: it removed the image insertion (`5NkJBk`).
2. The duplicate then committed (the stroke clone and the image clone `_5L_SL`).
3. A second undo removed the duplicate, leaving 0 images.
4. Redo restored only the duplicate. The original insertion could no longer be redone, because the commit had cleared the redo stack.

- With strokes only (L6), nothing is awaited and the behaviour is correct.
- From reading the code: a page change during the await still writes to the original page, which is the right place, but then selects clones on a page that is not shown. A tool change re-creates a selection after the switch. A second Option-drag during the await starts from the originals and makes a separate duplicate with its own undo step. That second case is acceptable.
- The same window already exists for paste and the Duplicate button (pre-existing). Option-drag makes it easy to hit, because the lift and an undo (Ctrl+Z or a two-finger tap) naturally come back to back.

**Fix**
- Before the await, record a history revision (or the last step id) and the current page id.
- After the await, abort with an announcement if either changed, or if the selection was cleared or cancelled (the `!cancelled` of spec :156).
- Alternatively, hold undo and redo while a duplicate is pending.
- Add a unit test with a deferred `prepareClone` and an undo in the gap.

### F7 (minor): the new post-await re-check drops writes silently

**Where:** `clipboard.ts:336-338` (new in C8) returns `null` without an announcement when the notebook became read-only, or `history.busy` was set, during the await.
- Before C8, the read-only case reached `pages.edit`, which returns `null`, and `pasteFailed` was announced (`:359-361`).
- The check also covers paste and the Duplicate button.
- Mutant M6, which deletes the re-check, survives.

**Fix:** announce `strings.pasteFailed` (or the read-only message) before returning. Add a unit test that flips read-only during a deferred `prepareClone` and asserts that nothing is written and one announcement is made.

### F8 (minor): test gaps

1. M6 survives (F7).
2. M1a survives: when `setEraser` does not mirror `toolLocks.eraser` (`settings.ts:235`), nothing fails.
   - It is near-equivalent, because `isToolLocked` reads `eraser.autoDeselect` (`:240`), and the only check (`tools.test.ts:1888`) asserts the default `false`.
   - Either drop the mirror (N1), or add `expect(rt.settings.snapshot().toolLocks?.eraser).toBe(true)` after `tools.test.ts:1876`.
3. No test asserts the menu item's `aria-checked` (F3).
4. No test covers a tap outside, a focus change or chrome while unlocked Text is being edited (F1).
5. The menu at 320 pt is covered only by the failing `@layout` test, and the side docks not at all (F2).
6. No test covers an undo while a duplicate is pending (F6).

**Fix:** as listed under each finding.

### Nits

- **N1.** The `toolLocks.eraser` mirror in `setEraser` (`settings.ts:235`) duplicates `isToolLocked` (`:240`) and is untested. Drop it, or make it the single source and test it.
- **N2.** `closeToolMenu` runs twice: in each item's `onSelect` (`ToolsOverlay.tsx:709`, `:723`) and again through ContextMenu's `onClose` (`:682-684`). It is harmless; remove one call.
- **N3.** After a mouse right-click closed with Escape, the next Enter on that button is swallowed (probe N: the tool stays Ballpoint).
  - Cause: `suppressClickRef` (`src/ui/toolbar/ToolbarCapsule.tsx:93`) is set at `:139` and reset only by a pointerdown (`:109`) or a click (`:157-158`).
  - This is pre-existing for Previous tool and the presets; C8 extends it to three more buttons.
  - Fix: reset the flag when the menu closes, or on keydown.
- **N4.** A finger tap outside places a new box and keeps Text (pre-existing, `controller.ts:412`). The unlocked-Text return therefore happens only with Pencil, mouse, Escape and the focus path. Decide whether that is intended and document it; the note does not mention it.
- **N5.** With Shapes unlocked, a Pencil tap without a drag commits a dot and returns to the pen (S4), because of the pre-existing `hadSamples` rule (`shape.ts:169`). That is acceptable, but the note should say so.
- **N6.** The four `docs/design/ia.md` rows (`:1368-1371`) were added after the `common.*` rows instead of with the `editor.*` rows (around `:500-540`).
- **N7. Bundle (check 9).**
  - Measured here with `npm run build` and the `scripts/check-bundle.ts` method (exact bytes):
    - editor chunk 231,963 → 233,607 B gz: **+1,644 B = +1.61 KB**, not +1.7 KB;
    - library entry +41 B (+0.04 KB), which is within the +0.0 KB cap at the reported precision.
  - The simple trims, measured together in a /tmp copy, save only 63 B (→ +1.54 KB):
    - the menu's `checked` reads `snapshot.toolLocks[toolId]` instead of re-deriving the eraser lock;
    - drop the dead English fallbacks at `src/engine/tools/index.ts:386-387`, `:394` and `:408-409`;
    - drop the triple fallback at `shape.ts:170-173`;
    - inline `ops.commitDuplicateAtDelta`, whose explicit label is also the default.
  - The label ternary at `ToolsOverlay.tsx:685-693`, which duplicates `lockableToolLabel`, is a readability clean-up, not a size win.
  - No eager import can be made lazy: ContextMenu was already in the chunk.
  - **No simple trim reaches +1.5 KB**, and the F1-F4 fixes will add a little. I recommend accepting the overage, as the coordinator offered; the trims are optional clean-up.

## Checks 1-10

| # | Check | Result |
|---|---|---|
| 1 | Stored settings and lockstep | **Pass.** Detail below the table. |
| 2 | Text return rule | **Fail (F1).** The format bar keeps the edit. A locked Text keeps the tool: a tap outside ends the edit and the next tap places a box (same as base). Shapes: locked keeps the tool and unlocked returns after one shape. The return lives only in `shape.ts:169-177` `onPointerUp`, so the pen's draw-and-hold snap is untouched (b3-shapes is green). |
| 3 | Option-drag duplicate | **Pass, with F6 and F7.** Detail below the table. |
| 4 | Long-press and the menu | **Pass for behaviour; F2 (fit), F3 (checked state) and F4 (focus) fail.** Detail below the table. |
| 5 | Badge | **F5.** 10 pt pin, `aria-hidden`, inside the 44 pt target, forced colours OK, pin contrast ≥ 4.76:1 in every state. Overlaps the T crossbar, touches the Eraser glyph. |
| 6 | Accessibility | **Pass, except F3 and F4.** Names keep the base name first ("Eraser, locked", "Shapes, locked", "Text box, locked"; probe P); `aria-pressed` unchanged; one polite announcement per toggle ("Text box locked", G4); axe passes in light and dark with each lockable tool's popover and menu open (probe K, whole-page scans that include the toolbar). |
| 7 | Tests and proofs | **Fail-first holds** for every new unit and E2E test. **Mutants:** 5 of 7 caught; M1a (near-equivalent) and M6 survive (F8). The four changed E2E locators use an anchored `^Shapes(, locked)?$`, so they stay exact; the b3-toolbar `toHaveCount(0)` is still meaningful. |
| 8 | Runs | **Gate 152 green** (142 E2E passed, including `b5-text.spec.ts:215` on webkit-landscape, which failed in ticket 149, so I treat it as a flake there). **webkit-slim `@layout` fails (F2)**, and that failure is C8's. b7-pdf passes on chromium. |
| 9 | Bundle | **No simple trim reaches the cap** (N7): measured +1.61 KB, the trims bring it to +1.54 KB. |
| 10 | Scope and merges | **Scope OK.** 36 files, all inside the spec's allowed paths (`C8.md:48-65`) or the coordinator's grants. No file over 1 MB, no secrets. The 4 strings are in `// region C8` and match spec :191-195. **Merges:** 2 conflicts on each target, listed below. |

**Check 1 in detail**
- `parseToolsState` (`toolsState.ts:239-262`) takes the eraser lock from the stored `eraser.autoDeselect`, for both `true` and `false`. A stored `toolLocks.eraser` is used only when `autoDeselect` is absent.
- Corrupt or partial `toolLocks` fall back key by key to `DEFAULT_TOOL_LOCKS`.
- Through the UI, the long-press *Keep tool selected* and the Eraser popover's *Return to previous tool after lifting* always show opposite states in both directions, and survive a reload (probe F).
- No new IndexedDB key: everything stays in `tools.state`.

**Check 3 in detail**
- `duplicating` is fixed at pointerdown (`transform.ts:216`, including the read-only check).
- `excludeFromTiles` is skipped (`:237-239`), so the originals stay visible.
- The preview moves unclamped (`clipboard.ts:265-267`).
- A lift past the slop (`transform.ts:259-267`, `:284`) makes one `pages.edit` step.
- Fresh ids and `createdAt = hlc.now()` (`clipboard.ts:341-357`); the clones are selected.
- The `done` guard prevents a double commit.
- `altKey` is filled for pen, touch and mouse (pre-existing, `router.ts:280`, `:367`).
- Palm cancel, Escape, a sub-slop lift and read-only write nothing (`selection.test.ts`, E2E).
- With a real Alt+mouse drag (probe L), the clones moved +52/+35, the originals stayed, and one Ctrl+Z undid it.
- The Duplicate button and paste offsets are unchanged: Option-drag uses a fresh `capture`, so the clipboard's `pastes` counter is untouched.

**Check 4 in detail**
- The 450 ms long-press (finger and Pencil only), right-click, Shift+F10 and the ContextMenu key open the menu on Eraser, Shapes and Text only (`toolbarItems.ts:200`). Opening it neither changes the tool nor fires the tap.
- Highlighter and lasso are unchanged (G).
- Items are 44 pt.
- At 820 portrait Text is in More, and at 507 and 320 both Text and Shapes are.
  - Lock works there through the tool's options popover: the first choice in More selects the tool, and a second choice opens the popover with the *Keep tool selected* switch (H2).
  - A right-click in More gives only the More menu.
  - The More row reads "Shapes, locked" as visible text, which is a fair stand-in for the badge.

**Correct and passing, in short:**
- the lock model and `DEFAULT_TOOL_LOCKS` (ruling 3);
- `tool.toggleLock` (`index.ts:391-412`, selects the tool when given a `toolId`, as spec :112 allows);
- no new Escape step (ruling 6);
- `handle === 'move'`, `excludeFromTiles` skipped only, no clamp (ruling 7);
- the Elements lock is API-only, as spec :92-94 says. No UI can lock Elements yet: a follow-up for B3e.

## Commands and results

All direct runs were made in /tmp copies (`git archive` plus `cp -al node_modules`), with `nice -n 10`, `E2E_PORT=5934` and `--workers=1`.

### Queued gate (my one heavy run)

Ticket 152, slot 2, from 20:34:41 UTC. Log: `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/c8-tool-lock-20261209-202612.log`.

Command:

```
/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5934 -r /home/kav1nraavii/orca/workspaces/NotEnoughNotes/c8-tool-lock -c 'timeout 3000 dbus-run-session -- sh -c "npm run format:check && npm run typecheck && npm run lint && npx vitest run --maxWorkers=2 src/app/editor/tools/toolsUi.test.tsx src/engine/tools/tools.test.ts src/engine/selection/selection.actions.test.ts src/engine/selection/selection.test.ts src/ui/strings/strings.test.ts src/engine/tools/prefs.test.ts src/app/editor/toolbarItems.a11y.test.ts src/features/text/integration.test.ts && npm run build:e2e && npx playwright test e2e/c8-tool-lock.spec.ts e2e/b3-tools.spec.ts e2e/b3-shapes.spec.ts e2e/b3-toolbar.spec.ts e2e/b3s-selection.spec.ts e2e/b5-text.spec.ts e2e/b3e-elements.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --project=webkit-split --workers=2 --reporter=line"'
```

Result: **EXIT 0.**
- format:check, typecheck (4 projects) and lint: OK.
- Vitest: 8 files, 194 passed.
- build:e2e: OK.
- Playwright: **142 passed (8.0 m)**, including `b5-text.spec.ts:215` on webkit-landscape.

### Direct runs

| Run | Result |
|---|---|
| `npx playwright test e2e/c8-tool-lock.spec.ts --project=webkit-slim --grep @layout` (head) | **1 failed**: `:258`, 337 > 321 (F2) |
| `npx playwright test e2e/b7-pdf.spec.ts --project=chromium-landscape` (head; its Shapes locator changed) | 21 passed (1.4 m) |
| E2E fail-first: `e2e/c8-tool-lock.spec.ts` on base `d57f646` (chromium) | all 3 C8 tests fail (at `:142`, `:239`, `:265`) |
| Unit fail-first: the new C8 tests on base | every one fails: `tools.test` `[INK-5][SHP-2]`, `selection.test` ×4, `prefs.test:234`, `toolbarItems.a11y.test:61`, `integration.test:1107` |
| `npm run build` on base, head and head plus trims, measured with the `check-bundle.ts` method | editor 231,963 / 233,607 / 233,544 B gz; library 198,904 / 198,945 / 198,957 B gz (N7) |

### Probes

Throw-away Playwright specs, run in /tmp copies and deleted afterwards:

| Probe | Ran on | What it covered |
|---|---|---|
| A, C | chromium-landscape and webkit-landscape (head), chromium-landscape (base) | tap outside and chrome while editing (F1) |
| D | chromium | finger tap on the Text button while editing |
| E | chromium | locked Text |
| S | chromium | Shapes return |
| F | chromium | eraser lockstep and reload |
| G | chromium | long-press, Shift+F10, ContextMenu key, focus, announcements |
| H | chromium | menu fit at 4 widths and 3 docks |
| H2 | chromium | lock in the More overflow |
| I | chromium at 2× | badge geometry, pixels and contrast |
| K | chromium | axe in both themes |
| L4-L6 | chromium | Option-drag, undo race |
| N | chromium | Enter after right-click and Escape |
| P | WebKit | real-size shots and accessible names |

### Mutants

Run in `/tmp/c8r-mut`, against the 8 unit files with `--maxWorkers=2`.

| Mutant | Change | Result |
|---|---|---|
| M1a | Eraser lockstep, one direction: `setEraser` stops mirroring `toolLocks.eraser` (`settings.ts:235`) | **survived** (near-equivalent; see F8 and N1) |
| M1b | Eraser lockstep, other direction: `setToolLocked('eraser')` writes `toolLocks` only and leaves `autoDeselect` | caught by `tools.test` `[INK-5][SHP-2]` |
| M2 | `parseToolsState` ignores the stored `autoDeselect` when `toolLocks` is missing | caught by `prefs.test` |
| M3 | skip the Text return in `stopEditing` | caught by `integration.test:1107` |
| M4 | call `excludeFromTiles` in duplicate mode | caught by 3 `selection.test` tests |
| M5 | commit a duplicate on a sub-slop lift | caught by `selection.test:409` |
| M6 | drop the post-await read-only re-check (`clipboard.ts:336-338`) | **survived** (F7, F8) |

## Merge conflicts (not resolved here)

`git merge-tree --write-tree` against both targets gives the same 2 conflicts:
- `refs/heads/Kav-1n/train-12` at `6f6fd12`;
- `refs/heads/Kav-1n/v1-visual` at `c63d782`, which already contains train-12 `6f6fd12`.

Resolutions:

1. **`src/app/editor/toolbarItems.ts`, the import block at lines 7-13.** Keep the lines from both sides:
   ```ts
   import { DEFAULT_PEN_STYLE, DEFAULT_TOOL_LOCKS, type ToolbarPrefs } from '@/engine/tools/prefs';
   import type { LockableToolId } from '@/engine/types';
   import { contrastRatio } from '@/ink';
   ```
2. **`src/app/editor/toolbarItems.a11y.test.ts`, lines 58-184.** Keep both test blocks:
   - train-12's `it('computes preset lowContrastLight and lowContrastDark via @/ink contrastRatio … (Minor 8 & Nit 14)')`, closed with its own `  });`;
   - then C8's `it('[INK-5] C8 lockable toolbar slots expose menu=true, locked badge flag, and "{label}, locked" WCAG 2.5.3 name')`, closed by the shared `  });`.

These files auto-merge cleanly: `EditorScreen.tsx`, `ToolbarCapsule.tsx`, `src/ui/toolbar/types.ts`, `docs/design/ia.md`, `ToolOptionsPopover.tsx` and `src/engine/tools/index.ts`.
- In `ToolOptionsPopover.tsx`, V1 changed only an icon and a className.
- In `src/engine/tools/index.ts`, V1's changes at `:313` and `:415` rename icons (`'pen'` → `'pen-tool'`), with no semantic clash.
- The `pin` and `sliders-horizontal` icons exist on v1-visual.

## V1 baseline PNGs expected to change

The Shapes pin badge shows from first launch in the toolbar at 1180 and 820, so these baselines will change:
- `editor-resting` light and dark (landscape and portrait), `editor-left-rail` ×2, `tool-options-pen` ×2, `radial-quick-menu` ×2;
- `selection-action-bar-light`, `text-format-bar-light`;
- `page-navigator` ×2, `paper-template-sheet` ×2, `study-tape-zoom-box` ×2;
- `audio-recording-pill` ×2, `audio-player-bar` ×2, `onboarding-welcome-light`;
- `a11y-rt-paper-sheet` ×2, `a11y-rt-zoom-box` ×2, `a11y-high-contrast` ×2;
- probably `version-history-sheet` ×2.

These should not change:
- `editor-resting` split and slim, because Shapes and Text sit in overflow there;
- `editor-focus-*`, `sync-popover-*`, `library-*` and `settings-*`.

No V1 baseline shows the Text, Shapes or Eraser popovers, so the new switch rows change no PNG. If the F5 fix moves the badge, these PNGs change once more.

## Shots

### Builder shots I looked at

- `.shots/C8/badge-crops-4x-light.png` and `toolbar-badges-landscape-dark.png`: they show the crossbar overlap (F5).
- `keep-tool-selected-menu-light.png`.
- `text-options-switch-light.png`.

### Shots I took

51 PNGs in `.shots/C8-review/` (gitignored):

| Group | Files |
|---|---|
| Real-size WebKit | `webkit-1180x820-light-{default,eraser-locked-selected}.png`, `webkit-820x1180-dark-locked.png`, `webkit-320x800-light-eraser-locked.png` |
| WebKit toolbar crops | `webkit-toolbar-{1180-light-default,1180-light-eraser-locked-selected,1180-light-all-locked-text-selected,820-dark-locked,320-light-eraser-locked}.png` |
| Chromium | `chromium-1180x820-light-{default,text-locked-selected}.png`, `chromium-820x1180-dark-text-locked-selected.png`, and the matching `chromium-toolbar-*.png` crops |
| Buttons, every state | `btn-{eraser,shapes,text}-{light,dark}-{sel,unsel}-{locked,unlocked}.png` |
| Forced colours | `btn-{text,shapes}-forced-colors.png`, `toolbar-forced-colors-1180.png` |
| Menus | `menu-text-1180x820-light.png`, `menu-text-dock-{bottom,left,right}-1180x820-light.png`, `menu-eraser-320x800-light.png`, `more-menu-320x800-light.png` |
| Popovers | `popover-shapes-light.png`, `popover-text-820x1180-dark.png` |
| Option-drag | `option-drag-mid-1180x820-light.png` (mid-drag: the originals stay visible under the moving preview) |

## Recommended follow-ups (not blocking once F1 and F2 are fixed)

- Wire the Elements lock UI (B3e).
- A first-run hint for the Shapes pin (owner call; F5).
- An ADR-0006 §5 entry for `tool.toggleLock` at merge (ruling 8).
- Re-shoot the V1 baselines after the badge fix.
