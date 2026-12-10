# C8 review: tool lock and Option-drag duplicate

| | |
|---|---|
| Reviewer | Opus, Orca worker (task `task_42add75bd20c`, dispatch `ctx_630039485d81`). Review only: no code changed. |
| Date | 2026-12-09 (UTC) |
| Branch | `Kav-1n/c8-tool-lock`, `d57f646..9a5f022` (one commit, 36 files, +1476/−34) |
| Judged against | `docs/task-specs/C8.md` (rulings 1-8 at :264-290 win over the body), `docs/notes/C8.md`, `AGENTS.md`, and the coordinator's path grants and owner decisions in the dispatch |

> Fix round 1 (`206ae808`) was re-checked on 2026-12-10: see "Re-check (fad9bd7..206ae808)" near the end. Fix round 2
> (`92754630`) was re-checked the same day: see "Re-check 2 (4e53a5f2..92754630)". Fix round 3 (`d1a9ec66`) was
> re-checked the same day too: see "Re-check 3 (db9faddc..d1a9ec66)". Fix round 4 (`2b3a344a`) was re-checked the
> same day as well: see "Re-check 4 (e46b8b72..2b3a344a)". Fix round 5 (`64c68829`) was re-checked the same day: see
> "Re-check 5 (eb188bc7..64c68829)". Fix round 6 (`ec20ddf0`) was re-checked the same day too: see
> "Re-check 6 (9b75cb79..ec20ddf0)" at the very end. The verdict below is the original review of `9a5f022` and is
> left unchanged.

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

## Re-check (fad9bd7..206ae808)

| | |
|---|---|
| Reviewer | Opus, Orca worker (task `task_5bdb7d0eaf24`, dispatch `ctx_91946b24249c`). Review only: no code changed. |
| Date | 2026-12-10 (UTC) |
| Range | `fad9bd7..206ae808`: one commit, "fix(tools): C8 fix round 1 (F1-F8, N1-N7)", 18 files, +581/−128. The code before it is `9a5f022` (`fad9bd7` only adds this review). |
| Judged against | My findings above; the builder's "Fix round 1" section in `docs/notes/C8.md`; the spec rulings; and ruling 10 as the builder words it at `C8.md:179`. I found no written copy of ruling 10. |

### Re-check verdict

**FIX NEEDED (small): 0 blocker, 0 major, 2 minor, 6 nit.** No product code has to change unless ruling 10 says a finger tap must also return (see R1).

Both majors are fixed on Chromium and WebKit.
- **F1:** with a mouse or Pencil, a tap outside unlocked Text returns to the previous tool with 0 strokes, and the next Text tap places a box at once. A tap on the active Text button opens Text options and keeps Text, with the mouse or a finger. More, Undo and a right-click on Text also keep Text.
- **F2:** the menu is measured (242×88). It fits with at least 27 pt to spare at 1180, 820, 507 and 320, and with the top, bottom, left and right docks. The webkit-slim `@layout` test passes.
- F3 to F7 are fixed. N1, N2, N3 and N6 are fixed.
- No old assertion was weakened. The regression specs that the gate skipped (b5-text, b3s-selection, b6-images) pass.

Two small things are left:
- **R1 (minor):** the N4 row and owner step 1 say a tap outside returns to the Pen. With a finger it does not: the tap places a new box and Text stays. The owner's first check on the iPad will fail as written.
- **R2 (minor):** nothing tests the blur path that keeps Text when a finger touches chrome. When that path is mutated to always return, a finger tap on the active Text button, More or Undo switches to the Pen again (the old F1 bug, for touch). All unit tests and the whole C8 E2E spec still pass.

The six nits are R3 to R8.

### Status of F1-F8 and N1-N7

| ID | Status | Evidence |
|---|---|---|
| F1 | **Fixed** (for a finger tap outside, see N4 and R1) | Probe on chromium-landscape and webkit-landscape. Mouse and Pencil tap outside: Ballpoint, 0 strokes, no new box. The first tap after choosing Text again places a box, and a second round returns again. While editing: clicking the active Text button opens Text options and Text stays (C1). More (C6) and a right-click on Text (C8) keep Text; after Escape, focus is on More. Eraser counts as a real choice (C10). A Playwright finger `tap` on the active Text button, More or Undo keeps Text on both engines (D1-D3). A Pencil drag that starts on paper while editing is swallowed like a tap, and the next drag draws (P1, P2). The new `integration.test.ts` F1 test fails on `fad9bd7` ("expected 'ballpoint' to be 'text'"). |
| F2 | **Fixed** | Same numbers on both engines. The menu is 242×88; the wrapper is 256×102 because the shadow adds 7 px on each side. Top dock: smallest margin 83 pt at 1180×820 and 820×1180, 27 pt at 507 and 320, never over the anchor. Bottom dock: the menu sits above the anchor (margin ≥ 86). Left dock: x = 83, next to the anchor. Right dock: x = 855 at 1180 and 495 at 820, to the left of the anchor. webkit-slim `@layout` passes (my run and gate 184). Shots: `recheck-menu-eraser-320x800-light.png`, `recheck-menu-text-dock-{left,right}-{1180x820,820x1180}-light.png`. |
| F3 | **Fixed** | When checked, a trailing `.menuItemCheck` span with the check icon is drawn (`ContextMenu.tsx:241-244`), in #7151B8 (5.73:1 on the light menu). It is absent when unchecked. Seen on both engines. An `aria-checked` false → true E2E exists (`c8-tool-lock.spec.ts:211-224`). Shot `recheck-menu-text-checked-1180-light.png`. |
| F4 | **Fixed** | Escape after a touch long-press puts focus on the anchor. Shift+F10 → Tool options moves focus into the dialog, and Escape then returns it to the Text button (both engines). Choosing Tool options with the mouse leaves focus in the dialog: closing the menu does not take it back. E2E asserts the focus return (`c8-tool-lock.spec.ts:224`, `:247`). |
| F5 | **Fixed** | The badge is 12×12 at [29,3] inside the 44 pt button, for all three tools. 0 ink pixels inside it and 0 within 1 pt of it, in both themes, selected or not, on both engines. Contrast is under "The badge, as the owner sees it". |
| F6 | **Fixed** | `clipboard.ts:310-311` records the history top and page before the await, and `:339-353` aborts with an announcement if either changed, or if an Option-drag selection was cleared. Probe, chromium: a real Alt-drag, then `history.undo` at the lift. Announced "Undid image.insert" and then "Couldn't paste"; no clone was written. The new unit test (`selection.test.ts:463`) fails on `fad9bd7` ("expected 1 to be +0"). The page and selection branches are untested (R3). |
| F7 | **Fixed** | The read-only or busy re-check after the await now announces `pasteFailed` (`clipboard.ts:343-353`). M6 is caught by `selection.test.ts:537`. |
| F8 | **Mostly fixed** | Of my six test gaps, four are closed: M6 is caught, M1a is caught (`tools.test.ts:1876`), `aria-checked` has an E2E, and undo while a duplicate is pending has a unit test. Two are partly closed. F1 tests exist (`integration.test.ts:1135-1221`, `c8-tool-lock.spec.ts:261-306`), but they all use a mouse, and the focus case calls `stopEditing('focus')` directly (`integration.test.ts:1214`), so the blur path is untested (R2). `@layout` now checks a 12 pt margin and the right dock, but not the left or bottom dock (my probe covers those). The note's F8 row describes code, not these tests (R7). |
| N1 | **Fixed** | `settings.ts:87` derives `toolLocks.eraser` in the snapshot, and `isToolLocked('eraser')` reads `autoDeselect` (`:239`). The mirror is gone. M1a is caught. |
| N2 | **Fixed** | `closeToolMenu` now runs only through `onClose` (`ToolsOverlay.tsx:726-728`). |
| N3 | **Fixed** | `ToolbarCapsule.tsx:144`. After a right-click and Escape, Enter activates Eraser, Shapes and Text on both engines. The E2E covers Eraser (`c8-tool-lock.spec.ts:241-249`). |
| N4 | **Kept, but described wrongly** | See R1. |
| N5 | **Not done** | The N5 row lists E2E assertions. The note still does not say that, with Shapes unlocked, a Pencil tap commits a dot and returns: `grep -n "dot\|hadSamples" docs/notes/C8.md` finds nothing (R5). |
| N6 | **Fixed** | `ia.md:508-511`, next to `editor.previousTool`. |
| N7 | **Partly fixed** | The engine fallbacks are trimmed (`index.ts`, `shape.ts:170`). The triple `locked` fallback and the label ternary remain (`ToolsOverlay.tsx:706-717`). See "Bundle" below. |

### New findings

#### R1 (minor): the N4 row and owner step 1 promise a return that a finger tap does not give

**Where**
- `docs/notes/C8.md:179` (N4): "finger tap outside an active Text box continues to end editing (and return to previous tool when unlocked)".
- `C8.md:148` (owner step 1): "Tap **Text box**, type a word, tap outside — verify the active tool returns to **Pen**."
- Code: `controller.ts:437` (`if (e.pointerType === 'touch') return;`), unchanged since B5.

**Evidence:** probe "owner script with a finger", on chromium-landscape and webkit-landscape.
1. A finger tap on Text, then a finger tap on paper: one box, being edited.
2. A finger tap outside: a second box is placed and Text stays (2 boxes, 1 being edited).
3. Every further finger tap moves the new box. The tool never returns.

Mouse and Pencil do return (see the F1 row). On an iPad the owner will tap with a finger, so step 1 fails as written.

**Fix**
- If ruling 10 keeps B5's finger behaviour (my reading of the builder's wording), correct both lines:
  - N4: "a finger tap outside ends the edit and places a new box, and Text stays active. The return happens with Pencil, a mouse, Escape, or by choosing another tool."
  - Owner step 1: "tap outside with Apple Pencil".
- If ruling 10 asks for a finger tap to return as well, that is not implemented.

#### R2 (minor): no test guards the blur path that keeps Text when a finger touches chrome

**Where:** the editor's blur handler at `controller.ts:367-382` calls `stopEditing('focus', false, !focusToPaper || insideChrome(active))`. A touch pointerdown returns early (`:437`), so for a finger on chrome this check is the only guard.

**Evidence**
- Mutants MB1 (the blur always returns), MB2 (never returns) and MB3 (ignores chrome) all survive the four unit files (120 tests).
- I built MB1. A finger tap on the active Text button, More or Undo while editing then switches to Ballpoint (probe D1-D3, chromium: Text options still opens, but the tool is `ballpoint`). That is the old F1 symptom, for touch.
- On that same MB1 build, `e2e/c8-tool-lock.spec.ts` still passes on chromium-landscape (4 of 4).

**Why the tests miss it**
- `integration.test.ts:1214` calls `stopEditing('focus')` directly.
- Every pointer in the unit and E2E F1 tests is a mouse. With a mouse, the pointerdown path ends the edit before the blur fires.
- Steps 3-5 of the E2E F1 test sit behind `if (textBtnVisible)` (`c8-tool-lock.spec.ts:283-302`). On projects where Text is in More, they do nothing and pass anyway.

**Fix:** add either of these.
- A unit test: while editing, move focus to a toolbar button (and, in a second case, to `document.body`), fire the editor's blur and flush rAF. Expect Text to stay in the first case and to return in the second.
- An E2E test: a `locator.tap()` on the active Text button while editing, expecting Tool options to open and Text to stay. My D1 probe can serve as the template.

#### R3 (nit): the page-change and selection-cleared aborts are untested

Mutants MP (ignore `pageChanged`) and MS (ignore `selectionCleared`) survive. Fix: add two cases to the F6/F7 unit test, a page switch and a cleared selection during the deferred `prepareClone`.

#### R4 (nit): two fix-round UI details are untested

- MG (the check icon is not drawn) survives: tests assert `aria-checked`, not the icon. Fix: a test in `src/ui/overlays/overlays.test.tsx` that renders a checked `menuitemcheckbox` and expects the icon.
- MF (`returnFocusTo` not passed) survives the unit files. The E2E focus assertions at `c8-tool-lock.spec.ts:224` and `:247` probably catch it **(unverified: not run against MF)**.

#### R5 (nit): N5 is not done

The Shapes rule is still undocumented (see the table). Fix: add one sentence to the note.

#### R6 (nit): a failed Option-drag duplicate announces "Couldn't paste"

The user did not paste anything. A "Couldn't duplicate" string would need the owner's approval; otherwise keep it.
- Aside (pre-existing, not C8): the undo announcement reads the raw label, "Undid image.insert".

#### R7 (nit): note bookkeeping

- The F8 row describes the chrome hardening, which is part of F1, not the six test gaps.
- The F5 row gives 4.76:1 and 8.98:1, the old pin-on-disc numbers. I measured 5.73:1 and 10.1:1 for the new transparent badge.
- The N4 row: see R1.

#### R8 (nit): dead guards in `pasteClip`

`typeof env.pages.currentId === 'function'` at `clipboard.ts:311` and `:339` can never be false: `currentId()` is required by `src/engine/types.ts:222`. Drop the guards, after checking that no test mock omits `currentId`.

#### Asides (not findings)

- **The F6 abort applies to every paste, not only Option-drag.** If a stroke is committed while an image paste awaits `prepareClone`, that paste is now cancelled with "Couldn't paste". This is the safe direction: nothing is half-written, and the cancel is announced. The window is short.
- **Long-press after a mouse click.** In Chromium, after a mouse `click()` no CDP touch long-press opens the menu. This happens on `fad9bd7` too (probe LP "penclick": 0 menus on both). It is pre-existing and most likely an artifact of mixing CDP mouse and touch input, not C8's.
- **The banner.** `[role="banner"]` covers the whole viewport (0,0,1180,820), but `closest()` matches only its descendants. A click at (590,6) still counted as paper and returned to Ballpoint (C9). This is harmless.
- **`returnFocusTo` is looked up during render.** It uses `document.querySelector` (`ToolsOverlay.tsx:703-705`). It works, and it is `null` when the slot is in More.

### N4 under ruling 10

I agree with keeping it if ruling 10 means "keep B5's finger behaviour": in B5 a finger tap is how you place a box, and Pencil, a mouse, Escape or choosing another tool still end the edit and return. But the builder's wording claims a finger return that does not happen, so the N4 row and owner step 1 must be corrected (R1); if ruling 10 does require a finger return, it is missing.

### The badge, as the owner sees it

- **Overlap: none.** The T crossbar and the Eraser glyph are clear, in my pixel check (0 px, as above) and in the builder's 4× crops.
- **Contrast, light and dark:**

  | State | Light | Dark |
  |---|---|---|
  | Unselected pin on the button (no disc) | 5.73:1 (#7151B8 on #FCFCFC) | 10.1:1 (#D4C4FA on #202025) |
  | Selected disc against the accent button | 5.73:1 | 7.57:1 |
  | Selected pin on the disc (same tokens: `--icon-accent-active` on `--bg-surface`) | 5.73:1 | 10.1:1 |
  | Forced colours | 21:1 (CanvasText pin) | selected: Highlight button with a Canvas disc and a HighlightText ring |

  Everything clears 4.5:1, well above the 3:1 needed for a graphic.
- **At real size:**
  - Shots looked at: the builder's WebKit shots at 1180×820 light, 820×1180 dark and 320×800 light, and my 12 button crops.
  - On a selected tool the disc gives the pin a clear shape, in both themes.
  - On an unselected light button, the 9 pt pin is small and pale. It reads as a mark rather than as "locked" until the user knows it.
  - On first launch only Shapes shows a pin, with no explanation. As in my first review, a first-run hint is the owner's call. Nothing needs to change for C8.

### Bundle

| Build | Editor chunk (B gz) | Library (B gz) |
|---|---|---|
| Base `d57f646` | 231,963 | 198,904 |
| `9a5f022` | 233,607 | 198,945 |
| **`206ae808`** | **234,102 (+2,139)** | **199,001 (+97)** |
| `206ae808` plus 4 trims | 234,080 (+2,117) | 198,995 (+91) |

- Measured with the `check-bundle.ts` method. The builder reports +2,131 and +80; the small difference comes from the method.
- The fix round costs 495 B.
- The four trims, measured together in a /tmp copy:
  - drop the dead `typeof` guards (R8);
  - read `ctrl.api.get()` once;
  - `locked = snapshot.toolLocks?.[tid] === true` (the snapshot now derives every lock);
  - a lookup object instead of the label ternary.
- Together they save only 22 B.
- **No simple trim reaches the soft target.** The chunk stays 69-91 B over +2.00 KB (2,048 B), but 21.4 KB under the 250 KB cap. Accept the overage, or record it as known.

### Re-check commands and results

All runs used /tmp copies (`git archive` plus `cp -al node_modules`), with `nice -n 10`, `E2E_PORT=5934` and `--workers=1`. I made no queued run.

| Run | Result |
|---|---|
| Vitest, head, `--maxWorkers=2`: `integration.test.ts`, `selection.test.ts`, `tools.test.ts`, `toolsUi.test.tsx` | 4 files, 120 passed |
| Fail-first: head's new F1 and F6/F7 unit tests on `fad9bd7` | both fail ("expected 'ballpoint' to be 'text'"; "expected 1 to be +0") |
| Re-check probe, chromium-landscape (head) | 11 passed (1.7 m) |
| Re-check probe, webkit-landscape (head), `--grep "F1\|F2\|F3\|F5"` | 10 passed (2.1 m) |
| Long-press probe, chromium, head and `fad9bd7` | 5 passed on each; "penclick" gives 0 menus on both (pre-existing) |
| MB1 build: probe D1-D3 (chromium) | Text switches to Ballpoint on every chrome tap (R2) |
| MB1 build: `e2e/c8-tool-lock.spec.ts`, chromium-landscape | 4 passed: MB1 survives the E2E (R2) |
| `e2e/c8-tool-lock.spec.ts --project=webkit-slim` (head) | 1 passed (`@layout`) |
| `e2e/b5-text.spec.ts`, chromium-landscape (head) | 12 passed |
| `e2e/b5-text.spec.ts`, webkit-landscape (head) | 12 passed (1.1 m) |
| `e2e/b3s-selection.spec.ts`, chromium-landscape (head) | 6 passed |
| `e2e/b6-images.spec.ts`, chromium-landscape (head) | 27 passed |
| `npm run build`, head and head plus trims | see "Bundle" |

Gate 184 (the builder's log) ran Playwright only on `c8-tool-lock.spec.ts` (14 passed, webkit-slim included). The b5, b3s and b6 rows above fill that gap for the changed `controller.ts`, `pasteClip`, ContextMenu and CSS.

### Re-check mutants

Run in a /tmp copy against the four unit files above. Every source was restored and checked with `cmp`.

| Mutant | Change | Result |
|---|---|---|
| M1a | `buildSnapshot` drops the eraser derivation | caught (`tools.test.ts:1876`) |
| M6 | drop the read-only re-check after the await | caught (`selection.test.ts` F6/F7) |
| MH | ignore `historyChanged` | caught (F6/F7) |
| MA | abort without the announcement | caught (F6/F7) |
| MC | treat a chrome pointerdown as paper | caught (`integration.test.ts` F1) |
| MSync | return inside the pointerdown instead of after pointerup | caught (`integration.test.ts` F1) |
| MP | ignore `pageChanged` | **survived** (R3) |
| MS | ignore `selectionCleared` | **survived** (R3) |
| MB1 | the blur always returns | **survived**, and the E2E spec passes too (R2) |
| MB2 | the blur never returns | **survived** (R2) |
| MB3 | the blur ignores `insideChrome` | **survived** (R2) |
| ME | `endedEdit` is not cleared on a tool change | survived (near-equivalent: the Text pointerdown on the same tap already consumes it) |
| MR | drop the `activeId !== 'text'` guard in `returnIfUnlocked` | survived (equivalent: a tool change clears the pending return and ends the session first) |
| MG | the check icon is not drawn | **survived** (R4) |
| MF | `returnFocusTo` is not passed | survived the unit files (R4) |

Result: 6 caught and 9 survived. Of the survivors, 2 are near-equivalent and 7 are listed above as R2, R3 and R4.

### Re-check shots

- **Builder shots I looked at:** `badge-crops-4x-{selected,unselected}-{light,dark}.png`, `keep-tool-selected-menu-{light,dark}.png`, `owner-webkit-1180x820-light.png`, `owner-webkit-820x1180-dark.png` and `owner-webkit-320x800-light.png`.
- **Shots I took:** 19 PNGs in `.shots/C8-review/` (gitignored):
  - `recheck-btn-{eraser,shapes,text}-{light,dark}-{sel,unsel}-locked.png` (12);
  - `recheck-toolbar-forced-colors-1180.png`;
  - `recheck-menu-eraser-320x800-light.png`;
  - `recheck-menu-text-checked-1180-light.png`;
  - `recheck-menu-text-dock-{left,right}-{1180x820,820x1180}-light.png` (4).

## Re-check 2 (4e53a5f2..92754630)

| | |
|---|---|
| Reviewer | Opus, Orca worker (task `task_84e1daf121cd`, dispatch `ctx_2e45618482d9`). Review only: no code changed. |
| Date | 2026-12-10 (UTC) |
| Range | `4e53a5f2..92754630`: one commit, "fix(text): C8 fix round 2 (Ruling 10 finger return, R1-R8)", 7 files, +387/−11. The product change is about 20 lines in `src/features/text/controller.ts` and `extension.ts`; the rest is tests and the note. |
| Judged against | The coordinator's amended ruling 10 and fix instructions in the dispatch (summarised below), and my R1-R8 above. |

**Amended ruling 10, as the dispatch gives it**
- A finger never ends an edit at pointerdown, so a finger scroll or pinch while editing keeps the edit.
- A completed finger tap on empty paper while editing (recognizer tap, then `text.insertAt` with source `gesture`) ends
  the edit. With Text unlocked, the tool returns to the previous one and no box is placed. With Text locked, a new box
  is placed and Text stays.
- A finger tap on an existing box edits it. The canvas menu's *Insert text box* (source `menu`) still inserts. A finger
  tap with no edit in progress places a box.
- Only `src/features/text` may change. `recognizer.ts` and the router stay as they are (HF4c is changing `fireTap`).

### Re-check 2 verdict

**FIX NEEDED: 0 blocker, 1 major, 0 minor, 1 nit.**

What works:
- Every tap case of the amended ruling works on chromium-landscape and webkit-landscape with Playwright touch taps.
  The order is right: the editor blurs, then `text.insertAt` runs while the edit is still live.
- A pinch keeps the edit on both engines.
- R1 to R8 are done as instructed: R6 is kept, and R8's guards are kept for a reason I confirmed.
- The new tests catch MB1, MB2, MP, MS and MG, plus three new mutants of the round-2 branch. The new R2 E2E catches MB1
  on both engines.
- No assertion was removed or weakened. The webkit-portrait skip gives a true reason. The editor chunk is +2,125 B,
  under the +2,355 B limit.

What is left:
- **R9 (major):** a one-finger scroll while editing ends the edit. With Text unlocked (the default), it also switches
  to the previous pen. The ruling says a scroll keeps the edit, and the note says so twice. The tool switch comes from
  C8 (fix round 1). The end of the edit comes from B5.
- **R10 (nit):** the note's Fix round 2 section has stale line numbers and one wrong count.

### The amended ruling, case by case

I used my probe `c8r3-probe.spec.ts` (not shipped) on head `92754630`. Both engines gave the same results.

| Case | Input | Result on chromium-landscape and webkit-landscape |
|---|---|---|
| Finger tap with no edit in progress | `touchscreen.tap` | A box is placed and edited. ✓ |
| Finger tap on empty paper while editing, Text unlocked, previous tool Fountain | `touchscreen.tap` | The edit ends, the tool is Fountain, and there is still 1 box. The next finger tap adds nothing. ✓ |
| The same tap with Text locked (`tool.toggleLock`) | `touchscreen.tap` | A second box is placed and edited, and Text stays. Typing "Gamma" goes into the new box. ✓ |
| Finger tap on another, existing box while editing | `touchscreen.tap` | That box is edited, Text stays, and no box is added. ✓ |
| Finger long-press on paper while editing, then *Insert text box* | `fingerHold`, then `tap()` on the item | The menu opens and Text stays. `text.insertAt` with source `menu` places a second box, which is edited, and typing works. ✓ |
| Pencil tap outside while editing | pen `PointerEvent`s | The tool returns to Fountain and no box is placed. ✓ |
| Pinch while editing | `fingerPinch`; on Chromium also a real two-finger pinch through CDP | The edit is kept, Text stays and the zoom changes. ✓ |
| One-finger scroll while editing | `fingerDrag`; on Chromium also a real one-finger drag through CDP | **The edit ends and the tool becomes Ballpoint** (R9). ✗ |

On WebKit the scroll was tested only with the synthetic drag, because Playwright has no touch drag on WebKit.

**Order of blur and `text.insertAt`**
- On both engines every finger tap on paper logged the same order: `blur()` on the editor, then `focusout`, then
  `text.insertAt` with source `gesture`. At that point the editor was still in the DOM and Text was active.
- The recognizer's `blurText` effect calls `focusedTextBox()?.blur()` (`src/engine/gestures/index.ts:278-279`).
  `runAction` invokes the tap action with source `gesture` (`:170-174`).
- The editor's blur callback defers its work to `requestAnimationFrame` (`controller.ts:370-386`). So `insertAt` still
  sees the session and ends it with `stopEditing('pointer')`. When the callback runs, it finds `session !== s` and
  does nothing.
- Neither engine sent a native focus change or a mouse event before the tap.
- If a native blur ever did come first, the result would be the same. Unlocked, the blur returns the tool first, and
  the tap then places nothing. Locked, Text stays and the tap places a box.

### R9 (major): a one-finger scroll while editing switches to the pen

**Where**
- `src/engine/gestures/recognizer.ts:665`: when a one-finger scroll starts, the recognizer runs
  `if (!d.owned && x.env.textEditing()) x.effects.push({ kind: 'blurText' })`. Its comment cites ADR-0006 §3: "a
  focused text box blurs first". This line is unchanged since `d57f646`.
- `src/features/text/controller.ts:370-386`: the blur callback finds focus on `<body>` and counts that as paper. It
  then calls `stopEditing('focus', false, false)`, which returns the tool when Text is unlocked. This path came with
  fix round 1, and round 2 did not change it.
- `docs/notes/C8.md:179` (the N4 row) and `:234` (the Ruling 10 row) both say a finger scroll keeps the edit.

**Evidence**

I used two probes:
- E: `fingerDrag`, 220 pt up from (640, 560).
- H: real touch through CDP `Input.dispatchTouchEvent`, 12 moves 16 ms apart.

| Build | One-finger scroll while editing | Pinch while editing |
|---|---|---|
| `d57f646` (base), chromium | The edit ends and **Text stays** (E and H). | The edit is kept. |
| `92754630`, chromium | The edit ends and **the tool becomes Ballpoint** (E and H). | The edit is kept. |
| `92754630`, webkit | The edit ends and **the tool becomes Ballpoint** (E). | The edit is kept. |

The head log for H, the real touch, reads: touch `pointerdown` at 1,138 ms, `blur()` at 1,193, `focusout`, then
`tool.previous` at 1,201. The `pointerup` comes only at 1,781 ms, so the tool switches while the finger is still on
the glass. The page scrolled in every run.

So the end of the edit comes from B5, by design (ADR-0006 §3). The tool switch comes from C8. It was already in
`4e53a5f2`, and I missed it in re-check 1.

**Why it matters:** on an iPad, a user types, scrolls with a finger to read on, and taps to go on writing. With Text
unlocked, the default, that scroll now switches to Ballpoint. The tap then does nothing, and the user has to pick Text
again. This happens on every scroll during an edit.

**Fix**
1. In `src/features/text` (allowed): do not return the tool when the blur comes from a touch gesture. Here is a sketch
   I built in a /tmp copy (not committed):
   ```ts
   const touchPointers = new Set<number>();
   // first line of onPointerDown:
   if (e.pointerType === 'touch') touchPointers.add(e.pointerId);
   // first line of onPointerUp and of onPointerCancel:
   touchPointers.delete(e.pointerId);
   // in the blur callback, before requestAnimationFrame:
   const touchHeld = touchPointers.size > 0;
   // inside the rAF:
   stopEditing('focus', false, touchHeld || !focusToPaper || insideChrome(active));
   ```
   - With the sketch, the real CDP scroll (H) ends the edit and Text stays, as on `d57f646`. Every tap case above and
     the pinch give the same results as before, on both engines.
   - Playwright's `fingerDrag` still switches the tool. It sends the down, all the moves and the up within about
     2 ms, so the blur arrives after the up.
   - So an E2E test needs the real CDP touch of probe H (Chromium only). The alternative is a looser condition, such as
     "a touch is down or went up less than 100 ms ago". The tap paths are safe either way, because `insertAt` or
     `startEditing` ends the session before the callback runs.
   - Cost: +66 B gzip on the editor chunk (234,154 B, +2,191 B over `d57f646`). That is still 164 B under the limit.
2. Keeping the edit through a scroll, as the ruling says, needs the recognizer to stop pushing `blurText` when a
   scroll starts. That is outside the allowed files, goes against ADR-0006 §3, and touches HF4c's file. The coordinator
   has to choose:
   - change the recognizer later; or
   - amend the ruling to "a finger scroll ends the edit (B5) but keeps Text".
3. Either way:
   - correct the N4 and Ruling 10 rows;
   - add a unit test: touch `pointerdown`, blur to `<body>` and flush rAF; the edit ends and Text stays;
   - add an E2E test: a one-finger scroll while editing, expecting the tool to stay `text`.

### Status of R1-R8

| ID | Status | Evidence |
|---|---|---|
| R1 | **Done**, apart from the scroll claim | Owner step 1 (`C8.md:148`) now says a finger tap outside returns to Pen, and that a Pencil tap does too. Both are true on both engines. The N4 row (`:179`) is right for taps, but its scroll claim is wrong (R9). |
| R2 | **Done** | The unit test `integration.test.ts:1339-1402` drives the real blur callback. Focus on a toolbar button keeps Text, and focus on `<body>` returns. It catches MB1 (`:1387`) and MB2 (`:1397`). The E2E (`c8-tool-lock.spec.ts:324-339`) uses `textBtn.tap()`, with no `if (textBtnVisible)`. On an MB1 build it fails at `:337` on chromium-landscape and webkit-landscape ("Expected: text, Received: ballpoint"). MB3 still survives; see the aside. |
| R3 | **Done** | `makeOptionEnv` gains `currentId` and `setCurrentPage`, with a page-switch case and a cleared-selection case. `selection.test.ts:580` catches MP and `:611` catches MS. |
| R4 | **Done** | The test is `overlays.test.tsx:1032-1055`. It catches MG at `:1053`. |
| R5 | **Done** | The N5 row (`C8.md:180`) states that, with Shapes unlocked, a Pencil tap commits a dot and returns. |
| R6 | **Kept, as ruled** | "Couldn't paste" is unchanged. |
| R7 | **Done** | The F5 row gives 5.73:1 and 10.1:1. The F8 row lists the closed gaps. For N4, see R9. |
| R8 | **Guards kept, rightly** | The three mocks (`selection.actions.test.ts:83`, `selection.more.test.ts:70`, `styleBits.test.ts:202`) omit `currentId` and are cast `as unknown as SelectionEnv`. Dropping both guards fails 13 tests in those files (8, 3 and 2). The note says 6 (R10). Keeping the guards follows the instruction. A cleaner later step is to add `currentId` to the three mocks and drop the guards; no behaviour would change. |

### R10 (nit): stale references in the note's Fix round 2 section

- Mutant table: it says the E2E catches MB1 at `c8-tool-lock.spec.ts:356`. That line is inside the `@layout` test; the
  R2 assertion that fails is at `:337`. `controller.ts:380` is now `:383`, and `integration.test.ts:1385` is now
  `:1387`.
- R2 row: `c8-tool-lock.spec.ts:325-340` is now `:324-339`, and `integration.test.ts:1340-1402` is now `:1339-1402`.
- Ruling 10 row: the finger early return is at `controller.ts:440`. Line `:442` is the chrome check.
- R8 row: it says 6 tests failed. I count 13.

### Other checks

- **Assertions:** round 2 removes one test line: `makeOptionEnv`'s one-line `return`, which is now a multi-line
  `return` with more fields. Every other test change is an addition. No `expect` was removed or loosened.
- **webkit-portrait skip** (`c8-tool-lock.spec.ts:328`): the reason is true.
  - At 820×1180 the writing toolbar holds pen, highlighter, eraser, lasso, shapes, previous tool, preset 1, undo and
    redo, and Text is inside More. At 1180 wide the Text button is shown.
  - chromium-desktop has no touch and runs only `@desktop` tests, so no other project skips this test unnoticed.
  - Portrait has no E2E for a finger tap on Text inside More while editing. The unit test covers focus on chrome in
    general.
- **The b5 flake** (`b5-text.spec.ts:324`, "[TXT-2] the caret stays above a simulated soft keyboard"): I could not show
  that it is older than C8, and nothing ties it to C8.
  - The file is unchanged since `a0ea34f1`, which is before `d57f646`. I found no earlier report of it in `docs/`.
  - The test places its box with a mouse click while no edit is in progress, so the round-2 branch does not run. It
    then types and resizes the viewport. If the resize ever blurred the editor, `d57f646` would end the edit in the
    same way; the C8 return changes only the tool, which the test does not read.
  - I ran it once on webkit-landscape at head and once at `d57f646`. Both passed (3.6 s and 3.7 s). A repeat loop must
    go through the heavy queue, which was full (2 running, 2 waiting).

### Aside: MB3 survives

Dropping `|| insideChrome(active)` from the blur callback survives every unit test. In the app it is most likely
equivalent. The toolbars, menus and dialogs live outside `.viewport` (`src/engine/core/dom.ts:16`), so `focusToPaper`
is already false for them **(unverified for every overlay)**. Keeping the term as a guard and dropping it are both fine.

### Re-check 2 bundle

| Build | Editor chunk (B gz) | Library (B gz) |
|---|---|---|
| `d57f646` (base) | 231,963 | 198,904 |
| `206ae808` (round 1) | 234,102 (+2,139) | 199,001 (+97) |
| **`92754630`** | **234,088 (+2,125)** | **199,000 (+96)** |
| `92754630` plus the R9 sketch | 234,154 (+2,191) | 199,003 (+99) |

- I measured with the `check-bundle.ts` method: after `vite build`, the gzip size (level 9) of the editor chunk's
  static imports, minus the library's.
- The limit is +2,355 B, so 230 B are left (164 B with the sketch).
- The builder reports 234,067 (+2,104) and 198,987 (+83). As in re-check 1, the gap of about 20 B comes from the method.

### Re-check 2 commands and results

All runs used /tmp copies (`git archive` plus `cp -al node_modules`), with `nice -n 10`, `E2E_PORT=5934` and at most 2
workers. I made no queued run, because the queue was full.

| Run | Result |
|---|---|
| `npm run build:e2e` and `vite build`, head | both exit 0 |
| Probe, chromium-landscape, head | 9 passed |
| Probe, webkit-landscape, head | 8 passed, 1 skipped (H is Chromium only) |
| Probe P, webkit-portrait, head | 1 passed (the Text button is in More) |
| Probes E, F and H, chromium-landscape, `d57f646` | 3 passed (scroll: Text stays) |
| `e2e/c8-tool-lock.spec.ts`, chromium-landscape, head | 6 passed (18.6 s) |
| `e2e/c8-tool-lock.spec.ts`, webkit-landscape and webkit-portrait, head | 11 passed, 1 skipped (R2 on portrait) (40.7 s) |
| MB1 build: `c8-tool-lock.spec.ts --grep "R2:\|Ruling 10"`, chromium-landscape and webkit-landscape | R2 fails on both at `:337`; Ruling 10 passes |
| R9 sketch build: probes A-H, chromium-landscape and webkit-landscape | 15 passed, 1 skipped; results as in R9 |
| `e2e/b5-text.spec.ts:324`, webkit-landscape, head and `d57f646` | 1 passed each |
| Vitest mutants | see below |

### Re-check 2 mutants

I ran Vitest with `--maxWorkers=2` on `integration.test.ts`, `selection.test.ts` and `overlays.test.tsx`. After each
mutant I restored the source and checked it with `cmp`.

| Mutant | Change | Result |
|---|---|---|
| MB1 | the blur always returns | caught (`integration.test.ts:1387`; E2E `c8-tool-lock.spec.ts:337` on both engines) |
| MB2 | the blur never returns | caught (`integration.test.ts:1397`) |
| MB3 | the blur ignores `insideChrome` | survived (most likely equivalent; see the aside) |
| MP | ignore `pageChanged` | caught (`selection.test.ts:580`) |
| MS | ignore `selectionCleared` | caught (`selection.test.ts:611`) |
| MG | the check icon is not drawn | caught (`overlays.test.tsx:1053`) |
| MR10a | the round-2 branch ignores the lock | caught (`integration.test.ts:1329`) |
| MR10b | the round-2 branch ignores the source | caught (`integration.test.ts:1295`, the menu insert while editing) |
| MR10c | no round-2 branch | caught (`integration.test.ts:1275`) |
| R8 | drop both `typeof` guards | 13 tests fail in the three mock files, which confirms the note's reason |

Result: of the 9 behaviour mutants, 8 are caught. The ninth, MB3, is most likely equivalent.

Cleanup: I removed my /tmp copies and logs (`/tmp/c8r3-*`) and deleted nothing else.

## Re-check 3 (db9faddc..d1a9ec66)

| | |
|---|---|
| Reviewer | Opus, Orca worker (task `task_ce5639c55981`, dispatch `ctx_7aa5bc9c1b56`). Review only: no code changed. |
| Date | 2026-12-10 (UTC) |
| Range | `db9faddc..d1a9ec66`: one commit, "fix(text,ui): C8 fix round 3 (R9 touch-scroll guard, pin-v2 badge, R10)", 5 files, +300/−17. The product change is 18 lines in `src/features/text/controller.ts` and 14 in `src/ui/primitives/Button.module.css`; the rest is tests and the note. |
| Judged against | The coordinator's amended ruling 10 and the owner's pin must-fix, as the dispatch gives them (below), and R9 and R10 above. |

**What the dispatch asks**
- R9, amended ruling 10: a one-finger scroll while editing ends the edit (B5, unchanged) but keeps Text, locked or
  unlocked. A pinch keeps the edit. Every tap case stays as in round 2: `blurText`, then `text.insertAt` with the edit
  still live. Keeping the edit through a scroll is a later recognizer task.
- Pin v2, the owner's must-fix: the pin touches no glyph on Eraser, Shapes or Text box, selected or unselected, light
  and dark, at 1180×820, 820×1180 and 320 pt. Contrast is at least 3:1 in every state. The badge stays out of the
  accessible name, the focus ring is not clipped, the 44 pt hit area is unchanged, and forced colours still show it.
- R10: the note's line numbers and counts are true, and the owner steps include scrolling while typing.

### Re-check 3 verdict

**FIX NEEDED: 0 blocker, 0 major, 1 minor, 2 nit.**

What works:
- R9 is fixed as ruled, on both engines. A one-finger scroll while typing ends the edit and keeps Text, unlocked and
  locked, with no new box and no tool change.
  - This holds for Playwright's quick `fingerDrag`, where the blur comes about 50-60 ms after the up.
  - On Chromium it also holds for a real CDP touch held about 1 s, where the blur comes while the finger is down.
- A pinch keeps the edit. Every tap case of ruling 10 gives the round-2 result on both engines with the default
  one-finger setting. That includes off-page taps, slow taps, taps right after a scroll or a pinch, Pencil taps inside
  the 150 ms window, and the menu's *Insert text box*.
- The new unit test catches 8 of my 9 mutants of the round-3 code, including the 0 ms and always-true windows. The new
  E2E catches the 0 ms window at `c8-tool-lock.spec.ts:352`.
- Pin v2 passes every check:
  - no glyph contact;
  - contrast of at least 4.74:1 in every state and theme;
  - out of the accessible name;
  - focus ring not clipped;
  - 44×44 hit area;
  - visible in forced colours.
- The builder's shots are fit to send to the owner as they are.
- R10 is done. All required runs pass. The editor chunk is +2,248 B, 107 B under the +2,355 B limit.

What is left:
- **R11 (minor):** with the non-default setting "Draw with finger", a finger tap or stroke on paper while editing
  unlocked Text now keeps Text. Round 2 returned to the previous pen, as a Pencil tap still does. The fix is one guard
  in `src/features/text`; the coordinator may instead rule that this is fine.
- **R12 (nit):** no test covers the `pointercancel` stamp of the touch window.
- **R13 (nit):** the note's Fix round 3 rows have small drifts: line numbers, R2 references shifted by the new import,
  and two contrast values.

### R9 and the tap cases, probe by probe

I used my probes `c8r4-probe.spec.ts`, `c8r4-menu.spec.ts` and `c8r4-draw.spec.ts` (not shipped) on head `d1a9ec66`,
with the default one-finger setting (scroll) unless a row says otherwise. Both engines gave the same results unless a
row says otherwise. "Unlocked" means the previous tool is Ballpoint.

| Case | Input | Result on chromium-landscape and webkit-landscape |
|---|---|---|
| One-finger scroll while typing, unlocked and locked | `fingerDrag` | The edit ends, Text stays, 1 box. The blur came about 50-60 ms after the up. ✓ |
| The same with a real touch held about 1 s (Chromium only) | CDP `Input.dispatchTouchEvent` | The blur came 28-67 ms after the down, with the finger still down. The edit ends, Text stays, 1 box. ✓ |
| Pinch while typing | `fingerPinch` | The edit is kept. ✓ |
| Finger tap on empty paper while editing, unlocked | `touchscreen.tap` | Ballpoint, 1 box. Order: `focusout`, then `text.insertAt` 0-1 ms later, then `tool.previous`. ✓ |
| The same, locked | `touchscreen.tap` | A new box is placed and edited; Text stays. ✓ |
| Quick tap whose blur lands 76 ms after the up, inside the window | touch `PointerEvent`s | As the two rows above. ✓ |
| Slow tap (200 ms down), unlocked | touch `PointerEvent`s | Ballpoint. ✓ |
| Hold of 300 ms, over `tapMaxDurationMs` (240, `recognizer.ts:741`) | touch `PointerEvent`s | Nothing happens; the edit and Text are kept. This is B12 ruling 3, unchanged. ✓ |
| Off-page finger tap at (30, 120) after a zoom-out pinch, unlocked | `touchscreen.tap` | Ballpoint, 1 box. ✓ |
| The same, locked | `touchscreen.tap` | The edit ends and Text stays, 1 box. No box is placed, which shows the point was off the page. ✓ |
| Pinch, then a finger tap about 40 ms after the up (165-475 ms on WebKit) | `fingerPinch`, `touchscreen.tap` | Unlocked: Ballpoint, no new box. Locked: a new box. ✓ |
| Pinch, then a Pencil tap 14 ms (Chromium) or 37 ms (WebKit) after the up | pen `PointerEvent`s | Unlocked: Ballpoint after the pen up, no box, no stroke. Locked: the edit ends and Text stays. A pen blur inside the window is not taken for a touch blur. ✓ |
| Pencil tap outside while editing | pen `PointerEvent`s | Unlocked: Ballpoint. Locked: Text. ✓ |
| Finger tap on another box | `touchscreen.tap` | That box is edited, Text stays, 2 boxes. ✓ |
| Long-press while editing, then *Insert text box*, unlocked and locked | `fingerHold`, then a tap on the item | With the menu open the edit has ended and Text stays. The insert adds a second box, which is edited. ✓ |
| Scroll, then a finger tap about 58 ms later | `fingerDrag`, `touchscreen.tap` | The scroll ends the edit and keeps Text, so the tap places a new box, as idle Text does. This follows from the ruling (info only). |
| "Draw with finger" on: finger tap or stroke on paper while editing, unlocked | `touchscreen.tap`, `fingerDrag` | The edit ends but **Text stays**, 1 box, 0 strokes. Round 2 returned to Ballpoint (R11). ✗ |
| The same, locked | `touchscreen.tap`, `fingerDrag` | The edit ends, Text stays, 1 box, 0 strokes. ✓ |

**Why the 150 ms window does not catch taps or the Pencil**
- `touchBlur` is computed when the blur fires (`controller.ts:375`). It matters only when the blur's
  `requestAnimationFrame` callback is what ends the edit (`:376-390`).
- Taps: the recognizer pushes `blurText` and the tap action in the same effect batch (`recognizer.ts:358-364`). So
  `text.insertAt` ends the edit, and returns the tool when unlocked, before the frame runs. The frame then finds
  `session !== s` and does nothing.
- Off-page taps are decided in `insertAt`'s new `!hit` branch (`controller.ts:520-525`). Before round 3 the blur did
  this return, so the branch keeps the round-2 result now that the blur keeps Text.
- Pencil: `onPointerDown` ends the edit for a pen before any blur (`:446-459`), and the return runs on the pen up.
  Touch tracking takes no part, so a resting palm does not change it **(palm not probed)**.
- A long press blurs while the finger is held (`recognizer.ts:375`), and Text stays, as in round 2. A two-finger tap
  (undo) pushes no `blurText`. Chrome taps kept Text before and still do.
- That leaves the scroll (`recognizer.ts:665`) as the case the window is for, with one exception: in draw mode the
  recognizer blurs at a finger's down (`recognizer.ts:495`), and that blur now keeps Text too (R11).
- The keyboard's hide key sends no pointer event to the page, so it still returns the tool when unlocked, as in round
  2.

### R11 (minor): with "Draw with finger" on, a finger tap outside no longer returns the tool

**What happens:** the one-finger setting "Draw with finger" (`oneFingerMode: 'draw'`) is on, and Text is unlocked. The
user types in a box, then taps or strokes the paper with a finger. The edit ends, but Text stays. In round 2 the tool
went back to the previous pen, and a Pencil tap still does that.

| Build, Draw with finger on | Finger tap on paper while editing | Finger stroke on paper while editing |
|---|---|---|
| `92754630` (round 2), unlocked | The edit ends, **Ballpoint**, 1 box, 0 strokes | The edit ends, **Ballpoint**, 1 box, 0 strokes |
| **`d1a9ec66`**, unlocked | The edit ends, **Text stays**, 1 box, 0 strokes | The edit ends, **Text stays**, 1 box, 0 strokes |
| Both builds, locked | The edit ends, Text stays, 1 box, 0 strokes | The same |

Both engines (chromium-landscape and webkit-landscape) gave the same results, with my probe `c8r4-draw.spec.ts`.

**Why:** in draw mode the recognizer does not make a tap. It pushes `blurText` at the finger's down and hands the
finger to the tool (`recognizer.ts:492-496`). The finger is still down when the blur fires, so `touchBlur` is true and
the blur keeps Text (`controller.ts:375, 388`). Round 2 had no touch tracking, so the blur returned the tool.

**Why it matters:** with this setting the finger is the pen, and C8's rule is that an unlocked tool returns after one
use. The dispatch also asks that every tap case stays as in round 2. The people most likely to turn this on are those
without a Pencil, and they would get Text left selected after each box. Nothing is lost; picking the pen again costs
one extra tap. The default setting is not affected.

**Fix:** in `src/features/text` (allowed), do not track touches when the finger draws.
```ts
// controller.ts:430
if (e.pointerType === 'touch' && ctx.device.oneFingerMode !== 'draw') touchPointers.add(e.pointerId);
```
- `ctx.device` is the extension context's `DeviceSettings` (`src/engine/types.ts:795`). Its `oneFingerMode` getter
  reads the live setting (`src/app/editor/deviceSettingsAdapter.ts:23`).
- I built this in a /tmp copy (not committed). `tsc` for the app project is clean, `integration.test.ts` passes (43
  tests), and `c8-tool-lock.spec.ts` passes on chromium-landscape (7). My draw probe then gives the round-2 results on
  both engines. The editor chunk grows by 3 B, to 234,214 B.
- Add a unit test with `oneFingerMode: 'draw'`: a touch down, a blur to `<body>`, then the rAF; expect the previous
  tool. An E2E like my probe can use the `setDevice` helper of `e2e/gestures-touch.spec.ts:117`.
- The coordinator can instead rule that a drawing finger keeps Text, like a scroll. Then only the note needs a line.

### R12 (nit): no test covers the `pointercancel` stamp

- Mutant MCX survives: `pointercancel` removes the pointer from `touchPointers` but does not set `lastTouchUpMs`
  (`controller.ts:477`). No test sends a touch `pointercancel` followed by a blur.
- The viewport sets `touch-action: none` (`src/engine/core/dom.ts:26`), so a scroll does not fire `pointercancel`.
  Only a system cancel does, so the gap is small.
- Fix: in the R9 test, add a touch `pointerdown`, a touch `pointercancel` and a blur 50 ms later, and expect Text.
- Two limits, neither probed **(unverified)**:
  - `touchPointers` is cleared only on destroy (`:641`). If a touch `pointerup` or `pointercancel` were ever lost, every
    later blur would count as a touch blur. Then the keyboard's hide key would keep Text instead of returning. I found
    no path that loses one, and the listeners are on `document` in the capture phase (`:485-487`).
  - A quick flick whose blur lands more than 150 ms after the up, on a busy device, would return the tool. With a real
    finger the blur came while the finger was still down (28-67 ms after the down), so the window is only the
    fallback.

### R13 (nit): small drifts in the note's Fix round 3 rows

- R9 row (`docs/notes/C8.md:288`): `controller.ts:428` is `:430` (`touchPointers.add`), and `:637` is `:641`
  (`touchPointers.clear()`). `372-390` is the blur callback at `:374-391`, and `518-524` is the `!hit` branch at
  `:520-525`. `30-31`, `130-131`, `461` and `477` are right.
- MR9 row (`:301`): the mutated line is `controller.ts:388`, not `:386`.
- The same commit added the `fingerDrag` import at the top of `e2e/c8-tool-lock.spec.ts`. So the R2 references in the
  note (`:237`, `:256` and `:290`) are one line off at head: the R2 test is at `c8-tool-lock.spec.ts:325-340` and its
  failing line is `:338`. Likewise the round-2 `controller.ts:440` and `:383` are now `:446` and `:388`.
- Contrast table (`:309`): dark selected is **8.88:1** (`#101011` on `#BCA5F2`), not 9.02:1. Light selected is 5.88:1,
  not 5.86:1. Both still pass, and my pixel samples agree with the computed values.

### Re-check 3 mutants

I ran Vitest with `--maxWorkers=2` on `src/features/text/integration.test.ts` (43 tests) in a /tmp copy. After each
mutant I restored the source and checked it with `cmp`.

| Mutant | Change in `controller.ts` | Result |
|---|---|---|
| MW0 | window 0 ms | caught: `integration.test.ts:1496` ("touch up 50 ms before blur keeps Text"), and the E2E at `c8-tool-lock.spec.ts:352` on chromium-landscape ("Expected: text, Received: ballpoint") |
| MWT | `touchBlur` always true | caught: `integration.test.ts:1397` (R2, blur to `<body>` returns) and `:1525` (a touch up 300 ms before the blur returns) |
| MWF | `touchBlur` always false (the note's MR9) | caught by the R9 test (`integration.test.ts:1404-1589`) |
| MWH | drop the held check | caught by the R9 test |
| MWU | drop the recent-up check | caught by the R9 test |
| MW1000 | window 1,000 ms | caught by the R9 test |
| MOP | drop the new off-page branch in `insertAt` | caught by the R9 test |
| MDN | no touch tracking on `pointerdown` | caught by the R9 test |
| MCX | `pointercancel` drops the pointer but does not stamp `lastTouchUpMs` | **survived** (R12) |

Result: 8 of 9 caught, including the two the dispatch names (0 ms and always true).

### Pin v2

The change (`src/ui/primitives/Button.module.css:168-171, 210-215` and the forced-colours block): the badge is now
10×10 instead of 12×12, transparent, 2 px from the top-right corner. On a selected button the surface disc and ring are
gone, and the pin is drawn in `--icon-on-accent`, or `HighlightText` in forced colours.

I used my probe `c8r4-pin.spec.ts` (not shipped): 7 passed on chromium-landscape and 7 on webkit-landscape. It samples
pixels in light and dark, selected and unselected.

**Gap between the pin and the glyph** (smallest distance between pin ink and glyph ink)

| Button | Smallest gap |
|---|---|
| Eraser | 8.49 px (8.1 px pressed) |
| Shapes | 10.7 px on Chromium, 10.55 px on WebKit |
| Text box | 6.36 px (5.99 px pressed; 4.95 px selected in forced colours) |

- Nothing touches. The button is 44×44 at every width, so the geometry is the same wherever a button shows.
- At 1180×820 all three buttons are in the toolbar. At 820×1180 Text is in More. At 320×800 only Eraser is; Shapes and
  Text are in More.
- The pin is drawn only by `ToolButton` (`src/ui/primitives/ToolButton.tsx:65`), which the More menu does not use, so
  More rows show no pin (read from the code).

**Contrast of the pin against the button behind it** (smallest ratio over the pin's pixels; WCAG 1.4.11 needs 3:1)

| Theme and state | Normal | Hover | Pressed | Focus-visible |
|---|---|---|---|---|
| Light, unselected | 5.73 | 5.14 | 4.74 | 5.73 |
| Light, selected | 5.88 | 7.67 | 7.67 | 5.88 |
| Dark, unselected | 10.1 | 8.61 | 7.42 | 10.1 |
| Dark, selected | 8.88 | 11.05 | 11.05 | 8.88 |

- Hover, pressed and focus-visible were forced with CDP `CSS.forcePseudoState`, so those columns are Chromium only.
- Forced colours (Chromium emulation): 21:1 unselected (black on white) and 11.31:1 selected (`HighlightText` on
  Highlight `#37336d`).

**Other checks**
- The badge has `aria-hidden="true"`. The accessible names are "Eraser, locked", "Shapes, locked" and "Text box,
  locked"; the pin adds nothing to them.
- Focus ring: solid 2 px, offset 2 px, accent colour. No ancestor's `overflow` clips it, in any state or at any size.
- Hit area: every button is 44×44. Pressed scales it to 41.8 px; that is the existing `:active` transform.
- The badge box is 10×10 at (31, 3) inside the button. The 8 px corner radius does not cut it.

**Shots:** the builder's 11 shots are in `.shots/C8/pin-v2-*`. I looked at `pin-v2-crops-4x-selected-light`,
`pin-v2-crops-4x-unselected-dark`, `pin-v2-toolbar-320x800-light`, `pin-v2-toolbar-1180x820-light` and
`pin-v2-toolbar-820x1180-dark`. They match head and show the pin clear of every glyph. **They are fit to send to the
owner as they are.**

### R10 and the note

| Item | Status |
|---|---|
| MB1 E2E `c8-tool-lock.spec.ts:337`, `controller.ts:383`, `integration.test.ts:1387` | **Fixed.** True at `db9faddc`; the same commit then moved two of them (R13). |
| R2 row: `c8-tool-lock.spec.ts:324-339`, `integration.test.ts:1339-1402` | **Fixed**, with the same caveat for the E2E range (R13). |
| Ruling 10 row: the finger early return at `controller.ts:440` | **Fixed** at `db9faddc`; it is `:446` at head (R13). |
| R8 count: 13 tests (8, 3 and 2) | **Fixed** |
| Owner steps include scrolling while typing | **Done**: step 2 (`docs/notes/C8.md:148`) asks for a one-finger scroll while typing with Text unlocked, and checks that the keyboard closes and Text stays. |
| N4 and Ruling 10 rows follow the amended scroll ruling | **Done** |

### Re-check 3 bundle

| Build | Editor chunk (B gz) | Library (B gz) |
|---|---|---|
| `d57f646` (base) | 231,963 | 198,904 |
| `92754630` (round 2) | 234,088 (+2,125) | 199,000 (+96) |
| **`d1a9ec66`** | **234,211 (+2,248)** | **199,000 (+96)** |

- Same method as before: after `vite build`, the gzip size (level 9) of the editor chunk's static imports, minus the
  library's.
- The limit is +2,355 B, so 107 B are left. Round 3 adds 123 B.
- The builder reports 234,188 (+2,225) and 199,006. As before, the gap of about 20 B comes from the method.

### Re-check 3 commands and results

All runs used /tmp copies (`git archive` plus `cp -al node_modules`) of `d1a9ec66`, or of `92754630` for the round-2
comparison, except `check-changed.sh`, which ran in the worktree. Every run used `nice -n 10`, `E2E_PORT=5934` and at
most 2 workers, one spec file per run.

| Run | Result |
|---|---|
| `npm run build:e2e` and `vite build`, head | both exit 0 |
| `e2e/c8-tool-lock.spec.ts`, chromium-landscape | 7 passed (13.3 s) |
| `e2e/c8-tool-lock.spec.ts`, webkit-landscape | 7 passed (18.0 s) |
| `e2e/b5-text.spec.ts`, webkit-landscape | 12 passed (22.4 s) |
| `npx vitest run src/features/text src/ui --maxWorkers=2` | 24 files, 198 tests passed |
| `scripts/check-changed.sh -b db9faddc` (5 changed files, 3 of them code) | PASS: Prettier clean, ESLint clean, `tsc` clean for the ink, worker, app and node projects, `vitest related` 65 files and 714 tests passed |
| Probe `c8r4-probe.spec.ts` (R9 and tap cases) | chromium-landscape 20 passed; webkit-landscape 19 passed, 1 skipped (CDP touch is Chromium only) |
| Probe `c8r4-menu.spec.ts` (long-press *Insert text box*) | 4 passed, both engines |
| Probe `c8r4-pin.spec.ts` (pin v2) | 7 passed on each engine |
| Probe `c8r4-draw.spec.ts` (Draw with finger), head and `92754630` | 8 passed on each build; results as in R11 |
| MW0 build: `c8-tool-lock.spec.ts --grep "R9:"`, chromium-landscape | fails at `:352` ("Expected: text, Received: ballpoint"), as wanted |
| Vitest mutants | see "Re-check 3 mutants" |
| R11 fix sketch (/tmp only): `tsc -p tsconfig.app.json`, `integration.test.ts`, `c8-tool-lock.spec.ts` on chromium-landscape, draw probe on both engines | `tsc` clean; 43 passed; 7 passed; 8 passed with the round-2 results; editor chunk 234,214 B |

Cleanup: I removed my /tmp copies and logs (`/tmp/c8r4-*`) and deleted nothing else.

## Re-check 4 (e46b8b72..2b3a344a)

| | |
|---|---|
| Reviewer | Opus, Orca worker (task `task_0bc871b0c9f6`, dispatch `ctx_7fbab96d5ab5`). Review only: no code changed. |
| Date | 2026-12-10 (UTC) |
| Range | `Kav-1n/c8-tool-lock`, `e46b8b72..2b3a344a` (one commit, "fix(text): C8 fix round 4 (R11 draw-with-finger guard, R12 visibility cleanup, R13)", 4 files, +218/−10: `src/features/text/controller.ts` (+9), `src/features/text/integration.test.ts`, `e2e/c8-tool-lock.spec.ts`, `docs/notes/C8.md`) |
| Judged against | Re-check 3 findings R11-R13, amended ruling 10 and the owner decisions in the dispatch, the fix round 4 rows and probes in `docs/notes/C8.md`, `AGENTS.md` |

**What the dispatch asks**

1. R11: with Draw with finger on, a one-finger tap or stroke while a box is being edited, with Text unlocked and
   locked, must give the outcome amended ruling 10 gives for a finger stroke in Draw mode (no edit kept that should
   end, no tool change, no stray box). Every Scroll-mode case from re-check 3 must be unchanged, and the guard must
   read the live setting.
2. Nothing mode: confirm the builder's probe with my own (one-finger drag and tap while editing).
3. R12: neither a system pointercancel nor a touch lost when the app goes to the background may leave a stale pointer.
   Kill at least one mutant of the visibilitychange clear.
4. R13 and the note: the numbers and owner steps are true.
5. Required runs: under `nice -n 10`, one spec file per run, at most 2 workers, plus Vitest, `check-changed.sh` and a
   bundle measurement.

How I read "no tool change" in check 1: as no *unexpected* tool change. With Text unlocked, a finger tap or stroke now
returns to the previous pen (Ballpoint). That is the R11 fix the coordinator accepted from re-check 3: with this
setting the finger is the pen, and an unlocked tool returns after one use. With Text locked, Text stays. Under a
literal reading ("the tool never changes") the unlocked rows below would fail; the raw results are in the probe tables.

### Re-check 4 verdict

**FIX NEEDED: 0 blocker, 0 major, 3 minor (R14, R15, R16), 1 nit (R17).** None of them loses data.

What works:

- **R11 is fixed as accepted, on both engines.** With Draw with finger on and Text unlocked, a finger tap or a finger
  stroke while editing ends the edit, returns to Ballpoint, keeps the one box and draws nothing; the next finger
  stroke draws. With Text locked, both end the edit, keep Text and the one box, and draw nothing.
- **The guard reads the live setting** (`ctx.device.oneFingerMode` at each pointerdown, `controller.ts:430-431`).
  Switching Scroll to Draw while a box is being edited, then tapping, returns to Ballpoint. Switching Draw to Scroll,
  then scrolling with one finger, keeps Text.
- **Every Scroll-mode case from re-check 3 is unchanged** on both engines: one-finger drag (unlocked and locked), finger
  tap (unlocked and locked), pinch, and Pencil tap.
- **R12 is fixed and covered.** In the browser, a touch that never gets its up is cleared when the page goes hidden and
  comes back. A pointercancel stamps the time, so a blur at once keeps Text and a later blur returns. The unit tests
  kill MV1, MV2 and MV4 (the visibilitychange clear) and MCX (the pointercancel stamp). On the E2E mutant build
  (MR11+MV1) the R11 test fails, and my browser probe catches MV1.
- **R13:** the contrast values recompute exactly (5.88:1 for `#FFFFFF` on `#7151B8`, 8.88:1 for `#101011` on
  `#BCA5F2`), and owner step 3 describes the right behaviour. Most line numbers in the note are right; the rest are in
  R17.
- `check-changed.sh`, Vitest, `b5-text.spec.ts` and `c8-tool-lock.spec.ts` on Chromium pass. The editor chunk is
  160 B under the limit.

What is left:

- **R14 (minor):** in Draw mode, a two-finger pinch or pan while typing in unlocked Text now ends the edit *and*
  switches to Ballpoint. At `e46b8b72` the edit ended too, but Text stayed.
- **R15 (minor):** the note's Nothing-mode probe used `'none'`, which is not a valid value and silently falls back to
  Scroll. Real Nothing mode behaves differently: a one-finger drag keeps the edit. The behaviour is fine; the note,
  the unit test's cast and the coverage need correcting.
- **R16 (minor):** the new R11 E2E test failed in 1 of 6 WebKit runs, and that was the first required run.
- **R17 (nit):** line numbers that still drift in the note, and the owner-step label.

### Re-check 4 probes

The probes ran in /tmp copies against `npm run build:e2e` output (`vite preview`, port 5934), with Playwright's
`page.touchscreen` and CDP touch, on chromium-landscape and webkit-landscape. **Both engines gave the same results in
every row.** "Edit ends" means no contenteditable box is left. The mode was set through the device settings store
(`set` and `get`), the same store the E2E tests' `setDevice` uses.

| Case | Input | Result |
|---|---|---|
| Draw, unlocked | finger tap on empty paper while editing | Ballpoint, edit ends, 1 box, 0 strokes |
| Draw, unlocked | one-finger stroke on paper while editing | Ballpoint, edit ends, 1 box, 0 strokes; the next finger stroke draws 1 stroke |
| Draw, locked | finger tap | Text, edit ends, 1 box, 0 strokes |
| Draw, locked | one-finger stroke | Text, edit ends, 1 box, 0 strokes |
| Draw, locked | `touchscreen.tap` at once, and right after a mouse re-entry into the box | Text, edit ends (the R16 failure did not reproduce here) |
| Live switch | Scroll to Draw while editing, then finger tap | Ballpoint (`get` returns `'draw'`) |
| Live switch | Scroll to Draw while editing, then one-finger stroke | Ballpoint, 0 strokes |
| Live switch | Draw to Scroll while editing, then one-finger scroll | Text, edit ends, 1 box |
| Scroll, unlocked and locked | one-finger drag while editing | Text, edit ends, 1 box (unchanged) |
| Scroll, unlocked | finger tap | Ballpoint, 1 box (unchanged) |
| Scroll, locked | finger tap | Text, a new box in edit (2 boxes) (unchanged) |
| Scroll, unlocked | pinch while editing | Text, edit kept (unchanged) |
| Scroll | Pencil tap, unlocked and locked | Ballpoint with 0 strokes; Text (unchanged) |
| Nothing | `set('oneFingerMode', 'none')` | no error; `get` returns `'scroll'` |
| `'none'` (really Scroll), unlocked and locked | one-finger drag while editing | Text, edit ends: the builder's table |
| `'nothing'`, unlocked | one-finger drag while editing | Text, **edit kept** |
| `'nothing'`, locked | one-finger drag while editing | Text, **edit kept** |
| `'nothing'`, unlocked | finger tap | Ballpoint, edit ends, 1 box |
| `'nothing'`, locked | finger tap | Text, a new box in edit (2 boxes) |

For R12 I dispatched a touch pointerdown on `document.body` with no up, then blurred with
`document.activeElement.blur()`. I faked a hidden page by defining getters for `document.hidden` and
`visibilityState` and dispatching `visibilitychange`, then deleted the getters and dispatched it again.

| Case | Input | Result |
|---|---|---|
| Control | stale touch, blur at +300 ms | Text kept: the stale pointer sticks, which is what R12 is about |
| Hidden then visible | stale touch, hidden, visible, blur at +300 ms | **Ballpoint** ✓ |
| Window blur while visible | stale touch, `window` blur event, blur at +300 ms | Text kept: the clear runs only when hidden (MV3 below) |
| pointercancel | touch down, pointercancel, blur at once | Text kept ✓ (the stamp) |
| pointercancel | touch down, pointercancel, blur at +300 ms | **Ballpoint** ✓ |

Two-finger gestures while editing, at head and at the base (same results on both engines):

| Case | `2b3a344a` | `e46b8b72` |
|---|---|---|
| Draw, unlocked, pinch | **Ballpoint**, edit ends | Text, edit ends |
| Draw, unlocked, two-finger pan | **Ballpoint**, edit ends | Text, edit ends |
| Draw, locked, pinch or pan | Text, edit ends | Text, edit ends |
| Scroll, unlocked or locked, pinch or pan | Text, edit kept | Text, edit kept |

### R14 (minor): in Draw mode, a pinch or two-finger pan while typing in unlocked Text now switches to Ballpoint

**What happens.** Turn Draw with finger on, leave Text unlocked, place a box and type, then pinch or pan with two
fingers. At `2b3a344a` the edit ends and the tool returns to Ballpoint, on both engines. At `e46b8b72` the edit also
ended, but Text stayed. With Text locked, Text stays in both rounds. In Scroll mode a pinch or pan keeps the edit and
Text in both rounds.

**Why.** In Draw mode the recognizer handles the first finger's down at once: it pushes `blurText` and `claimTool`
(`src/engine/gestures/recognizer.ts:492-496`) before a second finger can arrive. Since R11 that touch is not added
to `touchPointers` (`controller.ts:430-431`). So the blur's rAF calls `stopEditing('focus', false, false)`
(`controller.ts:388`), and an unlocked Text returns, as it does after a stroke.

**Why it matters.** The two fingers did not draw or tap. Settings says "Two fingers always scroll and zoom regardless of
this setting." (`src/ui/strings/en.ts:979`), and amended ruling 10 says a pinch keeps the edit. In Draw mode two
fingers are the usual way to move around the page, so with Text unlocked, every pinch or two-finger scroll while typing
now means picking Text again. No data is lost: the box and its text stay. Losing the *edit* on a pinch in Draw mode
is older (it happened at `e46b8b72` too) and comes from the recognizer. Losing *Text* is new in round 4.

**Fix (a sketch I have not tried, in `src/features/text` only).**

- In Draw mode, track touches in a separate set.
- When a blur arrives while such a touch is down, end the edit but keep Text for now, and mark a pending return.
- Cancel the pending return if a second touch goes down before the last touch's up or cancel. Otherwise return to the
  previous tool on that up or cancel.

With this, a stroke or a tap still returns (the pointer was already claimed while Text was active, so nothing is drawn,
as now), and a pinch or pan keeps Text, as at `e46b8b72`. Add a two-finger case to the R11 unit test and E2E test.

Keeping the *edit* through a pinch in Draw mode needs the recognizer to hold `blurText` until it knows whether a second
finger is coming. Like keeping the edit through a scroll, that is a later recognizer task. The coordinator may rule
whether R14 waits for it.

### R15 (minor): the note's Nothing-mode probe ran in Scroll mode

**What happens.** The note's table "One-finger "Nothing" mode probe (`oneFingerMode: 'none'`)"
(`docs/notes/C8.md:359-370`) reports Scroll-mode results.

- `'none'` is not a valid value. The key is `enumSpec(['scroll', 'draw', 'nothing'] as const, 'scroll')`
  (`src/app/services/device/keys.ts:96`, validated by `keys.ts:45-55` and `store.ts:142-157`), so setting `'none'`
  silently stores the default, `'scroll'`.
- My probe confirms it: after `set('oneFingerMode', 'none')`, `get` returns `'scroll'` with no error, and the rows
  match the builder's table exactly.
- In real `'nothing'` mode, a one-finger drag while editing **keeps the edit and Text**, unlocked and locked. The
  recognizer pushes `blurText` on a one-finger move only in Scroll mode (`recognizer.ts:651-673`). Taps behave as in
  Scroll mode: unlocked returns to Ballpoint, locked places a new box.
- The unit test's cast at `src/features/text/integration.test.ts:1642` also uses `'scroll' | 'draw' | 'none'`.

**Why it matters.** I do not raise the real behaviour. In Nothing mode a one-finger drag does nothing, so keeping the
edit is the least surprising outcome and loses nothing; ruling 10 does not cover this mode. But the note records a
check that did not happen, and the next reader would trust it. No test pins Nothing mode, which is why mutant MR11b
(track touches only in `'scroll'`) survives.

**Fix (note and test only).** Change the value in the note to `'nothing'` and replace the rows with the real results
(or drop the table). Fix the cast at `:1642`. Optionally, add a Nothing-mode step to the R11 unit test: a drag keeps
the edit, and a tap behaves as in Scroll mode.

### R16 (minor): the new R11 E2E test failed once on WebKit

**What happens.** The first required WebKit run of `c8-tool-lock.spec.ts` gave 7 passed and 1 failed: the R11 test at
`e2e/c8-tool-lock.spec.ts:405` (`toHaveCount(0)` on the box in edit: received 1 after the 15 s timeout). The load
average was about 33. A full rerun passed 8 of 8, and `--grep "R11:" --repeat-each=4` passed 4 of 4. That is 1
failure in 6 WebKit runs of the test. Chromium passed.

**Why (unverified).** The trace shows:

- `tool.toggleLock` ended at 19,215 ms;
- the re-entry `page.mouse.click` (`:402`) ran from 19,226 to 19,297 ms;
- `toBeVisible` (`:403`) passed at 19,311 ms;
- `touchscreen.tap` (`:404`) ran at 19,319-19,335 ms, 22 ms after the click.

The box then stayed in edit, holding "DrawTap", with 1 box and Text locked, for 15 s. Most likely the tap lands
before the re-entered edit is fully live (for example before the recognizer sees `env.textEditing()`, or before focus
settles), so no `blurText` is pushed. `toBeVisible` passes as soon as the contenteditable is shown, which can be
before it has focus. My own probe of a locked tap right after a mouse re-entry passed on both engines, so I could not
reproduce the failure. No user taps 22 ms after a click, so this is a test timing problem, not a product one.

**Why it matters.** A flaky test in the merge gate costs reruns and can hide a real failure.

**Fix.** After each re-entry click (`:392-393`, `:402-403`, `:410-411`), wait until the box has focus (for example
`await expect(page.locator('.text-layer [contenteditable="true"]')).toBeFocused()`) before the finger input. Then run
the test 10 times on WebKit through the queue.

### R17 (nit): line numbers that still drift in the note

| Note claim | At `2b3a344a` |
|---|---|
| Ruling 10 row (`C8.md:237`): `controller.ts:38` (the `insertAt` interface) | `:40` |
| Same row: the finger early return at `:440` | `:448` (round 3 fixed the R10 row to 448, but not this row) |
| Same row: `164-165` (`isTextLocked`) | `168-169` |
| Same row: `509-534` | `insertAt` is `518-546`; the ruling 10 branch is `542-545` |
| R12 row: MCX at `integration.test.ts:1615` | `:1614` |
| R11 row: E2E `c8-tool-lock.spec.ts:370-416` | `370-417` |
| Fail-first E2E at `:383` | the first Ballpoint assertion is `:385`, where the MR11 E2E mutant fails |
| R13 row's own list `148-151,237,255-256,…` | mixes numbering from before and after the round 4 edits; at head the R2 row is `238` and the MB1 rows are `256-257` |
| Owner step 3: "Turn **Draw with finger** on" | the Settings control is "One-finger drag on canvas", with the option Draw (`src/ui/strings/en.ts:305-308`); "Draw with finger" appears only in the onboarding tip (`en.ts:272`) |

The fail-first unit run on `e46b8b72` stops at `:1638`, because one `it` holds both the R12 and R11 steps, so it shows
only R12 failing. R11's failure is shown by the MR11 kill at `:1659` and by the E2E mutant at `:385`. That is a gap in
the evidence, not a test defect.

### Re-check 4 mutants

Each unit mutant ran `src/features/text/integration.test.ts` (43 tests) in a /tmp copy. The script restored the file
after each run and checked it against the head copy.

| Mutant | Change | Result |
|---|---|---|
| MV1 | drop the hidden clear in `onVisibility` | killed at `integration.test.ts:1638` |
| MV2 | `!doc().hidden` | killed at `:1638` |
| MV3 | clear with no hidden check | survived; equivalent for the tests. It would also clear on a window blur while visible; I agree with the hidden-only scope |
| MV4 | no `visibilitychange` listener | killed at `:1638` |
| MR11 | drop the Draw-mode guard | killed at `:1659` |
| MR11b | track touches only in `'scroll'` | survived: no test pins Nothing mode (R15) |
| MCX | no stamp on `pointercancel` | killed at `:1614` |
| MR11+MV1, E2E build | `c8-tool-lock.spec.ts --grep "R11:"`, chromium-landscape | fails at `:385` ("Expected: ballpoint, Received: text"), as wanted |
| MR11+MV1, E2E build | my R12 probe, chromium-landscape | "hidden then visible" gives Text instead of Ballpoint: MV1 is caught in the browser |

### Re-check 4 status of R11-R13

| Item | Status |
|---|---|
| R11 (minor) | Fixed as accepted, on both engines; the live setting is read. Side effect on two-finger gestures: R14 |
| R12 (nit) | Fixed and covered (MV1, MV2, MV4 and MCX killed; MV1 also caught in the browser) |
| R13 (nit) | Mostly fixed: the contrast values and the owner step 3 behaviour are true. The rest is in R17 |

### Re-check 4 bundle

| Build | Editor chunk, gzip (B) | Library, gzip (B) |
|---|---|---|
| Base before C8 | 231,963 | 198,904 |
| `e46b8b72` (the same code as `d1a9ec66`) | 234,211 (+2,248) | 199,000 (+96) |
| **`2b3a344a`** | **234,158 (+2,195)** | **198,982 (+78)** |

- Same method as before: after `vite build`, the gzip size (level 9) of the editor chunk's static imports, minus the
  library's. Both builds were measured this round with the same script and the same `node_modules`.
- The limit is +2,355 B, so 160 B are left. Round 4 measures 53 B *smaller* than `e46b8b72` even though it adds code;
  gzip sizes do not add up, and the builder's own figure also fell, by 14 B.
- The builder reports 234,174 (+2,211) and 198,987. As before, the gap of about 20 B comes from the method.

### Re-check 4 commands and results

All runs used /tmp copies (`git archive` plus `cp -al node_modules`) of `2b3a344a`, of `e46b8b72` for the
comparisons, or of a mutant, except `check-changed.sh`, which ran in the worktree. Every run used `nice -n 10`,
`E2E_PORT=5934` and at most 2 workers, one spec file per run.

| Run | Result |
|---|---|
| `npm run build:e2e` and `vite build`, head and `e46b8b72` | all exit 0 |
| `e2e/c8-tool-lock.spec.ts`, chromium-landscape | 8 passed |
| `e2e/c8-tool-lock.spec.ts`, webkit-landscape, first run | **7 passed, 1 failed** (the R11 test at `:405`: R16) |
| `e2e/c8-tool-lock.spec.ts`, webkit-landscape, full rerun | 8 passed |
| `c8-tool-lock.spec.ts --grep "R11:" --repeat-each=4`, webkit-landscape | 4 passed |
| `e2e/b5-text.spec.ts`, webkit-landscape | 12 passed |
| `npx vitest run src/features/text src/ui --maxWorkers=2` | 24 files, 198 tests passed |
| `scripts/check-changed.sh -b e46b8b72` (4 changed files, 3 of them code) | PASS: Prettier clean, ESLint clean, `tsc` clean for the 4 projects, `vitest related` 65 files and 714 tests passed |
| Probe `c8r5-probe.spec.ts` (Draw, live switch, Scroll, Nothing, R12) | 56 passed (both engines in one run); results as in the probe tables |
| Probe `c8r5-pinch.spec.ts`, head and `e46b8b72` | 16 passed on each build (8 cases on each engine); results as in R14 |
| Vitest mutants | see "Re-check 4 mutants" |
| MR11+MV1 E2E build: `c8-tool-lock.spec.ts --grep "R11:"`, chromium-landscape | fails at `:385`, as wanted |
| MR11+MV1 E2E build: probe `--grep "R12"`, chromium-landscape | 5 passed; "hidden then visible" gives Text (MV1 caught) |
| WebKit trace of the failed R11 run, read with Python `zipfile` | timings as in R16 |
| Bundle measurement, head and `e46b8b72` | see "Re-check 4 bundle" |

Cleanup: I removed my /tmp copies and logs (`/tmp/c8r5-*`) and deleted nothing else.

## Re-check 5 (eb188bc7..64c68829)

| | |
|---|---|
| Reviewer | Opus, Orca worker (task `task_33212924c1a3`, dispatch `ctx_d30837cde890`). Review only: no code changed. |
| Date | 2026-12-10 (UTC) |
| Range | `Kav-1n/c8-tool-lock`, `eb188bc7..64c68829` (one commit, "fix(text): C8 fix round 5 (R14 draw-mode pinch/pan, R15-R17)", 4 files, +394/−41: `src/features/text/controller.ts` (67 lines changed), `src/features/text/integration.test.ts` (233), `e2e/c8-tool-lock.spec.ts` (53), `docs/notes/C8.md` (82)) |
| Judged against | Re-check 4 findings R14-R17, amended ruling 10 and the owner decisions in the dispatch, the fix round 5 rows in `docs/notes/C8.md`, `AGENTS.md` |

**What the dispatch asks**

1. R14: in Draw mode, with Text unlocked and a box being typed in, a pinch and a two-finger pan keep Text (1 box, 0
   strokes). A finger tap and a finger stroke still end the edit, return to the previous tool and draw nothing. Locked
   Text stays. Probe the orderings: the second finger before and after the blur, the first finger up before the
   second, a pointercancel in the middle, three fingers, the app hidden mid-gesture, and the mode switched while a
   touch is down. Nothing may leave a stale pending return that later swaps the tool. Kill at least one mutant of my
   own.
2. R15: MR11b is caught, the note's Nothing-mode results are real, and the split `it()` blocks each fail on their own.
3. R16: one queued repeat loop of the R11 and R14 tests with `--repeat-each=10`. All 20 runs must pass.
4. R17 and the note: the numbers, the label "One-finger drag on canvas" and the owner steps are true.
5. Bundle: confirm +2,383 B with the `scripts/check-bundle.ts` method, and that `npm run check:bundle` passes.
6. Direct runs under `nice -n 10`, one spec file per run, at most 2 workers: `c8-tool-lock.spec.ts` on
   chromium-landscape, webkit-landscape and webkit-portrait, `b5-text.spec.ts` on webkit-landscape, Vitest on
   `src/features/text src/ui`, and `check-changed.sh -b eb188bc7`.

How I read check 3: R14 has no E2E test of its own. Its steps sit inside the R11 test (`e2e/c8-tool-lock.spec.ts:370`,
"[TXT-1] R11: Draw with finger on — finger tap and stroke while editing return when unlocked and stay when locked",
R14 steps from `:402`). So the queued loop ran that one test with `--repeat-each=20`, which is the same 20 runs.

### Re-check 5 verdict

**FIX NEEDED: 0 blocker, 0 major, 4 minor (R18, R19, R20, R21), 2 nit (R22, R23).** None of them loses data.

What works:

- **R14 is fixed for the usual gestures, on both engines.** In Draw mode with Text unlocked, these all keep Text, 1 box
  and 0 strokes: a pinch whose second finger lands at once, 100 ms or 400 ms after the first, a two-finger pan, and
  three fingers. A finger tap (held or quick) and a finger stroke still end the edit, return to Ballpoint and draw
  nothing. Locked Text stays for a tap, a stroke and a pinch. A cancelled second finger, a page hidden and shown with a
  finger held, and a switch from Scroll to Draw mid-scroll all behave as they should. After each unlocked case a fresh
  finger tap returned to Ballpoint (except the stale-touch control, the class R12 accepted), so no case left Text
  stuck.
- **R15 is fixed.** MR11b is killed at `integration.test.ts:1821` (the `'nothing'` step). The note's Nothing table
  (`C8.md:362-371`) matches my own re-check 4 probe in real `'nothing'` mode. The split `it()` blocks fail on their
  own: MV1 and MCX fail only the R12 `it` (`:1591`), and MR11, MR11b, MR14a, MR14c and MR14d fail only the
  R11/R14/R15 `it` (`:1686`).
- **R17 is fixed** except one line range (R23). The label "One-finger drag on canvas", the owner steps (including the
  new step 4) and the other line numbers are true.
- **The bundle is as stated:** the editor chunk is +2,383 B with the `check-bundle.ts` method, 217 B under the
  +2,600 B limit, and `npm run check:bundle` passes.
- Every direct run passes: `c8-tool-lock.spec.ts` on chromium-landscape, webkit-landscape and webkit-portrait,
  `b5-text.spec.ts` on webkit-landscape, Vitest (200 tests) and `check-changed.sh` (716 tests).

What is left:

- **R18 (minor, fix now):** a finger held after the blur leaves a pending return. If the user starts a new edit with
  the mouse or the Pencil before lifting that finger, the lift ends the new edit and swaps to Ballpoint. This is the
  case check 1 rules out ("nothing may leave a stale pending return that later swaps the tool").
- **R19 (minor, can follow up):** R14 depends on frame timing. If the second finger lands after the blur and the
  gesture ends before the blur's frame callback runs, the tool returns. I saw it on a loaded WebKit, and every time
  with slow frames on both engines.
- **R20 (minor, fix now):** the queued 20-run WebKit loop gave 19 passed and 1 failed (the R11 test at `:441`), so
  check 3 is not met.
- **R21 (minor, fix with R20):** after the R14 pinch, the test's "re-entry" clicks miss the DrawTap box and create new
  empty boxes, so steps 3b and 4 do not test what they say.
- **R22 (nit, can follow up):** mutants that no unit test kills (MR14b, MR14e, MH1, MRM); MR14b also survives the E2E
  test and my probes.
- **R23 (nit, can follow up):** one line range in the note.

For a PASS: fix R18, R20 and R21, then get a green 20-run queued WebKit loop. R19 is a small change in the same
handler, so it is cheap to do now, but it can wait.

### Re-check 5 probes

The probes ran in a /tmp copy of `64c68829` against `npm run build:e2e` output (`vite preview`, port 5934), on
chromium-landscape and webkit-landscape. I dispatched synthetic touch PointerEvents (`pointerType: 'touch'`) on the
viewport, with real time between the events unless a table says otherwise. Each case first placed a box with the mouse
and typed "Probe", with Draw mode set through the device settings store. The follow-up is a mouse re-entry into the
box and then a fresh finger tap, to show whether anything was left behind. Each cell reads "result / follow-up". "Text"
means Text stayed active; "Ballpoint" means the tool returned. Every case kept 1 box and 0 strokes unless the cell says
otherwise. The probe has 28 cases: the 26 below and the two Scenario D cases further down.

| Case (Draw mode, typing in the box) | Chromium | WebKit |
|---|---|---|
| Unlocked: finger tap held 60 ms | Ballpoint / Ballpoint | same |
| Unlocked: finger tap, up at once | Ballpoint / Ballpoint | same |
| Unlocked: one-finger stroke | Ballpoint / Ballpoint | same |
| Pinch, second finger at once | Text / Ballpoint | same |
| Pinch, second finger +100 ms (after the blur) | Text / Ballpoint | same |
| Pinch, second finger +400 ms | Text / Ballpoint | same |
| Two-finger pan, second finger +50 ms | Text / Ballpoint | same |
| Three fingers, at once and staggered (2 cases) | Text / Ballpoint | same |
| Pinch, second finger cancelled, then the first finger up | Text / Ballpoint | same |
| Single finger cancelled | Ballpoint / Ballpoint | same |
| One finger held, page hidden and shown, then up | Text / Ballpoint | same |
| One finger held, mode switched to Scroll, then up | Ballpoint (the touch began in Draw mode) | same |
| Scroll mode, a scroll started, switched to Draw mid-scroll | Text / Ballpoint | same |
| Two-finger tap | Text / Ballpoint; the typed text is undone (the two-finger tap is the undo gesture) | same |
| Locked: tap, stroke and pinch (3 cases) | Text / Text | same |
| A stale touch on `document.body` (no up), then a tap | Text / Text: the stale pointer keeps Text until the page is hidden, the class R12 accepted | same |
| One finger held, switched to Scroll, a second finger in Scroll, both up | Ballpoint, no text left (most likely the undo gesture, as above) **(unverified)** | same |
| Two fingers overlapping, the first one up first | Text | **Ballpoint** (R19) |
| Pinch, both fingers cancelled | Text / Ballpoint | **Ballpoint** (R19) |
| One finger held, page hidden and shown, no up | Text / Ballpoint | **Ballpoint** (timing, see R19) |
| Two fingers held, page hidden and shown, no ups | Text / Ballpoint | **Ballpoint** (R19) |
| Two fingers down, mode switched to Scroll | Text / Ballpoint | **Ballpoint** (R19) |
| First finger up, a second tap 30 ms later | Ballpoint; the second tap draws a dot with the returned Ballpoint (1 stroke), as expected | Ballpoint, 0 strokes |

The five WebKit-only Ballpoint rows come from late frames. With the load average at about 20, 17 of 20 WebKit frames
took 14 ms or less, and the others took 88, 130 and 168 ms. Chromium frames all took 16 ms or less. Two more probes
pin this down; both gave the same results on both engines.

Slow frames (every `requestAnimationFrame` callback held back by 200 ms, or 600 ms where stated):

| Case | Result | Wanted |
|---|---|---|
| Control: unlocked finger tap | Ballpoint | Ballpoint ✓ |
| Two-finger pan, second finger 50 ms after the first | **Ballpoint** | Text |
| Two fingers overlapping, the first one up first | **Ballpoint** | Text |
| Pinch, second finger at once | Text | Text ✓ |
| Pinch held 300 ms, 600 ms frames | Text | Text ✓ |

Whole gestures dispatched in one task (no frame between the events):

| Case | Result |
|---|---|
| Pinch | Text ✓ |
| Two-finger pan | Text ✓ |
| Two-finger tap | Text ✓ (the undo gesture removed the box: 0 boxes) |
| Control: one-finger tap | Ballpoint ✓ |

Scenario D, a finger held after the blur while a new edit starts (R18):

| Variant | Engine | Before the finger lifts | After the finger lifts |
|---|---|---|---|
| Mouse re-entry into the box, then typing "X" | both | Text, editing, text "XProbe" | **Ballpoint, edit ended**; "XProbe" kept |
| A Pencil tap places a new box, then typing "Y" | Chromium | Text, editing, 2 boxes | **Ballpoint, edit ended**; 2 boxes, "Probe" and "Y" kept |
| Same | WebKit | a late frame left the first edit live, so the Pencil tap took the F1 path: Ballpoint, 1 box | — |

WebKit tap events, 6 runs on each engine, 1 box each time: on WebKit, `page.touchscreen.tap` gives `pointerdown`
(touch), `touchstart`, `pointerup` (touch) and `touchend`, with no compatibility mouse events and no mouse pointer
events. The box's `focusout` comes 40-50 ms after `touchend`. That is the palm shield's grazing buffer
(`grazingMs: 50`, `src/engine/input/config.ts:28`): after it, the recognizer's Draw claim pushes `blurText` and
`claimTool` (`src/engine/gestures/recognizer.ts:490-500`), and the edit ends on the next frame. The Text tool ignores
touch ups (`src/features/text/tool.ts:31`), and the one-finger tap path to `text.insertAt`
(`recognizer.ts:331-364`) is used only outside a Draw claim.

### R18 (minor): a finger held after the blur leaves a pending return that ends a later edit

**What happens.** Draw mode, Text unlocked, typing in a box. Put one finger on the paper and keep it there: the edit
ends and Text stays, waiting for the lift, as designed. Before lifting it, click into a box with the mouse (or tap with
the Pencil to place a new one) and type. When the finger lifts, the new edit ends and the tool swaps to Ballpoint. The
typed text is kept. I saw this on both engines with the mouse, and on Chromium with the Pencil (Scenario D above).

**Why.** The blur's frame sets `pendingDrawReturn` when a draw touch is still down (`controller.ts:396-401`). Nothing
clears it when a new edit starts:

- `onPointerDown` clears it only for touches (`:448-456`);
- its non-touch path returns early while no session is live (`:461`);
- `startEditing` (`:249`) does not touch it.

The lift runs `finishDrawTouch` (`:491-502`), which queues `returnIfUnlocked` (`:175-187`). That function checks only
the active tool and the lock, not whether an edit is live, so it selects the previous pen, and the tool subscription
ends the new edit (`:548-555`).

**Why it matters.** The case is narrow: a finger held on the paper while a new edit starts with another input. But when
it happens, the new edit is cut off by a lift that the user did not mean as a tap, and the tool changes under the
Pencil. No data is lost. The dispatch names this case: "nothing may leave a stale pending return that later swaps the
tool".

**Fix.** Clear `pendingDrawReturn` when a new edit starts (in `startEditing`) or on any non-touch pointerdown, or let
`returnIfUnlocked` skip while a session is live. Add a unit test: touch down, blur, frame, a new `startEditing`, touch
up, then expect Text and a live edit.

### R19 (minor, can follow up): R14 depends on frame timing

**What happens.** In Draw mode with Text unlocked, if the second finger lands after the blur and the gesture ends
before the blur's frame callback runs, a pinch or pan returns the tool to Ballpoint. The same happens when a hide, a
cancel or a mode switch resets the touch state before that frame. On the loaded server, WebKit showed it in four of
the WebKit-only rows of the probe table. The fifth, one finger held through a hide, also depends on timing, but either
result is defensible there. With every frame held back by 200 ms it happens every time on both engines, for a
two-finger pan whose second finger lands 50 ms late and for two overlapping fingers.

**Why.** The blur captures `drawRecentMulti` at blur time (`controller.ts:381-383`), before the second finger exists.
The frame (`:384-406`) reads the live `drawMultiTouch`, which `finishDrawTouch` has already reset (`:493-496`). With
no draw touch left, it calls `returnIfUnlocked` at once (`:399`). The frame never reads `lastDrawMultiTouchUpMs`,
which would show the multi-touch.

**Why it matters.** WebKit frames on this server took 88-168 ms in 3 of 20 samples. An iPad under load (a long page, a
PDF rendering) can miss frames too, so a quick pinch can still drop Text now and then. No data is lost, and the common
case works.

**Fix.** Stamp the blur time, and in the frame treat `drawMultiTouch || lastDrawMultiTouchUpMs >= blurAt` as
multi-touch. Add a unit test with a held-back frame: blur, second finger down, both fingers up, then run the frame and
expect Text.

### R20 (minor): the R11 E2E test failed once in the queued 20-run WebKit loop

**What happens.** Ticket 213 (03:30:42-03:32:15 UTC) ran the R11 test 20 times on webkit-landscape: 19 passed and 1
failed (repeat9). The failure is in step 4, with Text locked: after the finger tap at `:440`,
`expect(liveBox).toHaveCount(0)` at `:441` received 1 for the full 15 s. The trace:

- `tool.toggleLock` at about 6,661 ms;
- the re-entry `page.mouse.click` (`:437`) from 6,694 to 6,903 ms;
- `toBeVisible` and `toBeFocused` (`:438-439`) passed from 6,922 to 6,942 ms;
- `touchscreen.tap` (`:440`) at 6,946-6,960 ms;
- `toHaveCount(0)` failed from 6,965 to 21,971 ms.

At the failure the page snapshot shows a **new, empty box in edit** (with its Move and Resize handles). DrawTap is not
in edit, "Text box, locked" is pressed and Undo is enabled. From 6,586 ms to the end, the DOM snapshots show the same
camera as passing runs (`translate(625.5px, -1282.5px) scale(2.096399)`), so the camera is not what varies. This is a
new failure mode: in re-check 4 (R16) the box in edit held "DrawTap".

**Why (unverified).** The locked finger tap did not end the edit of the box that the click had just created. R16's fix
is in place (`toBeFocused` passed 4 ms before the tap), so focus alone does not explain it. I ruled out the pen lockout
(only pen events feed it) and WebKit compatibility mouse events (there are none). Candidates I could not confirm: a
race between the new box's first focus and the gesture's blur, or the tap arriving while the new session is still
being set up.

**Why it matters.** "All 20 runs must pass" is not met, and a flaky test in the merge gate costs reruns and can hide a
real failure. A locked finger tap right after a click might also fail to end an edit in some timing. I could not
reproduce that outside the test, so I do not raise it as a product bug.

**Fix.** Make the test deterministic first (R21), then rerun the 20-run loop through the queue. If it still fails, find
out why a locked tap can leave a just-created box in edit; logging `blurText` and the blur handler in a trace would
show which side drops it.

### R21 (minor, fix with R20): after the R14 pinch, the test's clicks miss DrawTap

**What happens.** My repro probe (both engines, every run) read the camera and the box positions through the R11 test's
steps. The camera values are WebKit's; Chromium differs only in the x offset, given in parentheses.

| Point in the test | Camera | DrawTap box | What the click at (190, 230) hits |
|---|---|---|---|
| Before the pinch | `translate(590px) scale(1.834349)` (fit width) | under the click | DrawTap, so the box is re-entered |
| After the pinch (`:407`) | `translate(677px, -180px) scale(2.620499)` (667.5 px) | at (91, 102), 184 × 66 | paper: the click at `:418` creates a new empty box at about (190, 198) |
| After the two-finger pan (`:421`) | `translate(625.5px, -1282.5px) scale(2.096399)` (618 px) | at (157, −1057), off screen | paper: the click at `:437` creates a new empty box at about (190, 204), and so does the one at `:446` |

So the two-finger pan (step 3b) and both parts of step 4 (the locked tap and the locked stroke) run on a fresh, empty
box, not on the box that holds "DrawTap". "1 box" holds only because each empty box is dropped when its edit ends. In
passing runs, step 4's finger tap at (420, 420) lands on `div.page-ink` and ends the edit.

**Why it matters.** The test passes for a reason other than the one it states, and an empty new box takes a different
path when its edit ends (it is dropped). R20's failure happened on such a box.

**Fix.** Re-enter DrawTap through its locator or bounding box (or reset the camera after the R14 steps), assert that
the re-entered box holds "DrawTap", and put the finger input on known empty paper.

### R22 (nit, can follow up): mutants no test kills

- MR14b (the frame ignores the live `drawMultiTouch`) survives the unit tests, the R11 E2E test on both engines and my
  probes. Its window, a second finger between the blur and its frame, is a few ms. A unit test with a held-back frame
  (second finger after the blur, frame, both fingers up, expect Text) would kill it; R19's test could do both.
- MR14e (a pointercancel does not finish the draw touch) and MH1 (the hidden clear keeps the draw pointers) survive the
  unit tests. Only my probes catch them.
- MRM (the recent multi-touch window turned off) survives the unit tests. The R11 E2E test catches it at `:414`, by
  inference (see the mutants table).
- MH2 (the hidden clear keeps the pending return) is likely equivalent.

### R23 (nit, can follow up): one line range in the note

The R15 row cites `docs/notes/C8.md:361-373` for the Nothing table; at `64c68829` the section is at `:362-371`. Every
other number I checked is right (see "Re-check 5 status of R14-R17").

### Re-check 5 mutants

Each unit mutant ran `src/features/text/integration.test.ts` (45 tests) in a /tmp copy. The script restored the file
after each run and compared it with the head copy.

| Mutant | Change | Unit tests | Browser |
|---|---|---|---|
| MR14a | no pending-return clear on a second touch | killed at `integration.test.ts:1801` (R11/R14/R15 `it`, step 2) | — |
| MR14c | no pending return on the last up | killed at `:1752` (step 1) | — |
| MR14d | the frame returns even with a touch down | killed at `:1772` (step 2) | — |
| MR11 | drop the Draw-mode guard | killed at `:1752` (R11/R14/R15 `it`) | — |
| MR11b | track touches only in `'scroll'` | killed at `:1821` (the R15 `'nothing'` step) | — |
| MV1 | drop the hidden clear | killed at `:1679` (R12 `it` only) | — |
| MCX | no stamp on `pointercancel` | killed at `:1656` (R12 `it` only) | — |
| MR14b | the frame ignores the live `drawMultiTouch` | survived | E2E build: the R11 test passes on chromium-landscape and webkit-landscape, and my probes pass too (R22) |
| MR14e | a pointercancel does not finish the draw touch | survived | my probe catches it: a single cancelled finger gives Text / Text (head: Ballpoint / Ballpoint) |
| MH1 | the hidden clear keeps the draw pointers | survived | my probe catches it: one finger held, hidden and shown, no up, gives Text / Text (head: Text / Ballpoint) |
| MRM | the recent multi-touch window turned off | survived | the R11 E2E test fails at `:414` ("Expected: text, Received: ballpoint"); my probes give Ballpoint for the whole-gesture pinch, pan and two-finger tap, and for a pinch with the second finger at once (head: Text) |
| MH2 | the hidden clear keeps the pending return | survived; likely equivalent | — |

MH1, MR14e and MRM were built together in one E2E build. I attribute the R11 test's failure at `:414` to MRM: the test
has no hidden page (MH1) and no pointercancel (MR14e), and because of the grazing buffer the pinch has ended by the
time of the blur. That is inference; I did not build MRM alone.

### Re-check 5 status of R14-R17

| Item | Status |
|---|---|
| R14 (minor) | Fixed for the usual gestures on both engines. Left: a stale pending return (R18) and frame timing (R19) |
| R15 (minor) | Fixed: MR11b is killed, the Nothing table is real, and the split `it()` blocks fail on their own |
| R16 (minor) | Not met: 19 of 20 queued WebKit runs passed (R20), and the test's clicks miss their box (R21) |
| R17 (nit) | Fixed except one range (R23). True: the controller references `:131-135,380-405,446-462,491-508,522-542,699`, MR14 at `:453-456` and MR11b at `:458`; the unit test references (R12 `it` at `:1591`, R11/R14/R15 `it` at `:1686`, fail-first at `:1772`, the MR14 kill at `:1801`, the MR11b kill at `:1821`); the E2E references (R14 steps at `:402-432`, `:414`, and `toBeFocused` after every re-entry click at `:395`, `:406`, `:420`, `:439` and `:448`); the ruling 10 row (`controller.ts:40,172-173,571-599` and the early return at `:476`); owner step 3, "Settings › Gestures → One-finger drag on canvas = Draw" (`en.ts:289`, `:305`, `:307`); and the new owner step 4 (a Draw-mode pinch keeps Text) |

### Re-check 5 bundle

| Build | Editor chunk, gzip (B) | Library, gzip (B) |
|---|---|---|
| Base before C8 (`d57f646`) | 231,963 | 198,904 |
| **`64c68829`, built in the worktree** | **234,346 (+2,383)** | **199,002 (+98)** |
| `64c68829`, built in a /tmp copy | 234,354 (+2,391) | 198,990 (+86) |

- Method: `checkBundleBudgets` from `scripts/check-bundle.ts`, called on the `vite build` output. The table gives its
  `editorJsGzipBytes` and `initialJsGzipBytes` (the library entry). The worktree build matches the builder's figures
  exactly; the /tmp copy differs by a few bytes because of the build location.
- The limit is +2,600 B, so 217 B are left.
- `npm run check:bundle` passes: editor 228.9 KB of 250 KB, library 194.3 KB of 200 KB, precache 9.98 MB of 12 MB.

### Re-check 5 commands and results

The queued loop, the bundle measurement and `check-changed.sh` ran in the worktree. Every other run used a /tmp copy
(`git archive` plus `cp -al node_modules`) of `64c68829` or of a mutant. Every run used `nice -n 10`,
`E2E_PORT=5934` and at most 2 workers, one spec file per run.

| Run | Result |
|---|---|
| Queued loop, ticket 213, 03:30:42-03:32:15: `ci-slot.sh -p 5934 -r <worktree> -c 'timeout 1800 dbus-run-session -- npx playwright test e2e/c8-tool-lock.spec.ts --project=webkit-landscape --workers=2 --repeat-each=20 -g "R11: Draw with finger on"'` | **19 passed, 1 failed** (repeat9 at `:441`: R20); queue exit 1. Log: `~/.local/state/NotEnoughNotes/ci-logs/c8-tool-lock-20261210-031411.log` |
| `e2e/c8-tool-lock.spec.ts`, chromium-landscape | 8 passed (21.2 s) |
| `e2e/c8-tool-lock.spec.ts`, webkit-landscape | 8 passed (28.1 s) |
| `e2e/c8-tool-lock.spec.ts`, webkit-portrait | 7 passed, 1 skipped (23.9 s) |
| `e2e/b5-text.spec.ts`, webkit-landscape | 12 passed (27.9 s) |
| `npx vitest run src/features/text src/ui --maxWorkers=2` | 24 files, 200 tests passed |
| `scripts/check-changed.sh -b eb188bc7` (4 changed files, 3 of them code) | PASS: Prettier and ESLint clean, `vitest related` 65 files and 716 tests passed |
| `check-bundle.ts` measurement and `npm run check:bundle` | see "Re-check 5 bundle" |
| Probe `c8r6-probe.spec.ts` (28 cases on each engine) | results as in the probe tables |
| Probes for slow frames, whole gestures in one task, WebKit tap events and the R11 test's camera, both engines | results as in the probe tables and R21 |
| Vitest mutants (12) | see "Re-check 5 mutants" |
| MR14b E2E build: the R11 test, chromium-landscape and webkit-landscape | passes on both (the mutant survives) |
| MH1 + MR14e + MRM E2E build: the R11 test, chromium-landscape | fails at `:414` ("Expected: text, Received: ballpoint") |
| MH1 + MR14e + MRM E2E build: my probes | as in the mutants table |
| WebKit trace of the failed repeat9 run, read with Python `zipfile` | timings and snapshot as in R20 |

Cleanup: I removed my /tmp copies and logs (`/tmp/c8r6-*`) and deleted nothing else.

## Re-check 6 (9b75cb79..ec20ddf0)

| | |
|---|---|
| Reviewer | Opus, Orca worker (task `task_b1f8990ea429`, dispatch `ctx_d41b081acd47`). Review only: no code changed. |
| Date | 2026-12-10 (UTC) |
| Range | `Kav-1n/c8-tool-lock`, `9b75cb79..ec20ddf0` (one commit, "fix(text): C8 fix round 6 (R18-R23, deterministic R11 E2E 20/20)", 4 files, +474/−27: `src/features/text/controller.ts` (+10/−3), `src/features/text/integration.test.ts` (+370), `e2e/c8-tool-lock.spec.ts` (+42/−23), `docs/notes/C8.md` (+52/−1)) |
| Judged against | Re-check 5 findings R18-R23, amended ruling 10 and the owner decisions in the dispatch, the fix round 6 rows in `docs/notes/C8.md`, `AGENTS.md`. The dispatch makes this the final round: a PASS may carry minors and nits that can follow up. |

**What the dispatch asks**

1. R18: a finger held after the blur, then a mouse edit and a Pencil edit (in the same box and in a new box), then the
   finger lifts: the later edit stays, the tool stays Text and nothing is drawn. Also a held finger with the app hidden
   and shown, then an edit, and a held finger with a mode switch. No path may leave a pending return that fires later.
2. R19: the slow-frame and one-task probes from re-check 5 (second finger before, at and after the blur, inside and
   across the blur frame): a pinch or pan keeps Text, and a single finger still ends the edit and returns.
3. R20 and R21: the R11 test still proves R11 (it fails with the R11 guard removed, in a `build:e2e` of a /tmp copy),
   the re-entry clicks hit DrawTap and no new box appears. One queued repeat loop; all 20 runs must pass.
4. R22: MR14b, MR14e, MH1 and MRM each fail a new unit test for the right reason, and at least one mutant of my own on
   the R18 or R19 code is killed.
5. R23 and the note: the line numbers and owner steps in `docs/notes/C8.md` are true at `ec20ddf0`.
6. Bundle: confirm +2,411 B with the `scripts/check-bundle.ts` method, and that `npm run check:bundle` passes.
7. Direct runs under `nice -n 10`, one spec file per run, 2 workers: `c8-tool-lock.spec.ts` on chromium-landscape,
   webkit-landscape and webkit-portrait, `b5-text.spec.ts` on webkit-landscape, Vitest on `src/features/text src/ui`,
   and `check-changed.sh -b 9b75cb79`.
8. Merge: `git merge-tree --write-tree 8d79b73b <review head>` is clean.

How I read check 3: as in re-check 5, R14 has no E2E test of its own. Its steps are inside the R11 test
(`e2e/c8-tool-lock.spec.ts:370`, R14 steps at `:424-451`), so the queued loop ran that one test with
`--repeat-each=20`, which is the same 20 runs.

### Re-check 6 verdict

**PASS: 0 blocker, 0 major, 0 minor, 4 nit (R24, R25, R26, R27).** All four can follow up after the merge, and none of
them loses data.

What works:

- **R18 is fixed on both engines.** With a finger held after the blur, a mouse edit or a Pencil edit, in the same box
  or in a new box, stays live when the finger lifts. Text stays and nothing is drawn. The same holds after the app is
  hidden and shown, and after a switch to Scroll mode. A fresh finger tap afterwards returns to Ballpoint, so nothing
  is left behind. Picking another tool while the finger is held cancels the return too.
- **R19 is fixed.** With every frame held back by 200 or 600 ms, a pinch, a two-finger pan, two overlapping fingers,
  three fingers, a pinch with both fingers cancelled, and a second finger before, at or after the blur all keep Text.
  That includes the two re-check 5 cases that returned (the pan with the second finger 50 ms late, and the overlapping
  fingers). A single-finger tap, hold or cancel still ends the edit and returns, and a locked tap keeps Text. Whole
  gestures sent in one task behave as in re-check 5.
- **R20 and R21 are fixed.** The queued loop (ticket 217) gave 20 of 20 on webkit-landscape. Every re-entry now
  asserts `toHaveText('DrawTap')`. My instrumented copy shows each re-entry on DrawTap, 1 box throughout and every
  empty-paper point on the page. With the R11 guard removed, the test fails at `:385` on both engines.
- **R22 is fixed.** MR14b, MR14e, MH1 and MRM each fail only their own step of the new unit test, with the expected
  message. My own mutants MR18c, MR19a and MR19b are killed, and the `9b75cb79` controller fails both new tests.
- **R23 is fixed**, and every other line number and owner step I checked is true, apart from the drift in R27.
- **The bundle is as stated:** the editor chunk is +2,411 B, 189 B under the +2,600 B limit, and the library entry is
  +96 B. `npm run check:bundle` passes.
- Every direct run passes (8, 8, 7 + 1 skipped and 12 E2E tests; Vitest 202 tests; `check-changed.sh` 718 tests), and
  the delta merges cleanly into train 13.

What is left (all four can follow up):

- **R24 (nit):** R18's two guards are not each pinned by a unit test. MR18a and MR18b survive; my browser probe kills
  MR18a.
- **R25 (nit, arguable):** a mouse click on the toolbar does not cancel a held finger's pending return.
- **R26 (nit):** two synthetic slow-frame edges still return: a mode switch, or a hide, between the blur and its frame.
- **R27 (nit):** some line numbers and one bundle figure in `docs/notes/C8.md` have drifted.

Outside C8, for the coordinator: in Draw mode, two fingers held still for 600 ms or more trigger the two-finger hold
undo (HIST-1) after the first finger has already ended the edit, so a slow start to a pinch can undo the last typing.
Redo brings it back. Details at the end of "Re-check 6 probes".

### Re-check 6 probes

The probes ran in a /tmp copy of `ec20ddf0` against `npm run build:e2e` output (`vite preview`, port 5934), on
chromium-landscape and webkit-landscape, the same way as in re-check 5: synthetic touch PointerEvents on the viewport,
with real time between the events unless a table says otherwise. Each case set Draw mode, placed a box with the mouse
at (180, 220) and typed "Probe". The follow-up re-entered the box with the mouse where needed and tapped once with a
fresh finger: Ballpoint after it means nothing was left behind. "Text" means Text stayed active; "Ballpoint" means the
tool returned. Every case kept 0 strokes, and 1 box unless a cell says otherwise. Both engines gave the same results
unless stated. While a box is in edit, the probe's `textContent` read gives its text twice ("XProbeXProbe"); the tables
give it once.

R18, one finger held 400 ms (so the blur's frame has run), then:

| Case | After the finger lifts | Follow-up |
|---|---|---|
| Mouse re-enters the box and types "X" | Text, editing, "XProbe" | Ballpoint |
| Mouse places a new box at (640, 260) and types "X" | Text, editing, 2 boxes | Ballpoint |
| Pencil tap re-enters the box and types "Y" | Text, editing, "YProbe" | Ballpoint |
| Pencil tap places a new box and types "Y" | Text, editing, 2 boxes | Ballpoint |
| App hidden and shown, then mouse re-entry and "X" | Text, editing | Ballpoint |
| Mode switched to Scroll, then mouse re-entry and "X" | Text, editing | Ballpoint |
| Mode switched to Scroll, then a Pencil new box and "Y" | Text, editing, 2 boxes | Ballpoint |
| Mouse re-entry and "X", then the edit ended with the Text box button | Text (before the lift: Text, not editing, "XProbe") | — |
| Control: no other input | Ballpoint | Ballpoint |
| Control: mode switched to Scroll | Ballpoint (the touch began in Draw mode) | Ballpoint |
| Eraser picked in the toolbar | Eraser before and after the lift | — |
| Text box button clicked, no edit live | **Ballpoint** (R25) | — |

Slow frames (every `requestAnimationFrame` callback held back by 200 ms, or 600 ms where stated):

| Case | Result / follow-up | Wanted |
|---|---|---|
| Control: one-finger tap | Ballpoint / Ballpoint | Ballpoint ✓ |
| Control: one finger held across the frame | Ballpoint / Ballpoint | Ballpoint ✓ |
| Control, 600 ms: one-finger tap, up before the frame | Ballpoint / Ballpoint (but see below) | Ballpoint ✓ |
| Control, 600 ms: single finger cancelled before the frame | Ballpoint / Ballpoint | Ballpoint ✓ |
| Pinch, second finger at once | Text / Ballpoint | Text ✓ |
| Two-finger pan, second finger +50 ms (re-check 5: Ballpoint) | Text / Ballpoint | Text ✓ |
| Two fingers overlapping, first up first (re-check 5: Ballpoint) | Text / Ballpoint | Text ✓ |
| 600 ms: second finger after the blur, both up before the frame (the R19 case) | Text / Ballpoint | Text ✓ |
| 600 ms: second finger after the blur, held across the frame (the MR14b case) | Text / Ballpoint | Text ✓ |
| Second finger after the frame | Text / Ballpoint | Text ✓ |
| 600 ms: pinch, both fingers cancelled before the frame | Text / Ballpoint | Text ✓ |
| Three fingers, staggered | Text / Ballpoint | Text ✓ |
| 600 ms: second finger before the frame, both fingers held 600 ms | Text, but the typing is undone (the two-finger hold, below) | Text ✓ |
| 600 ms: two fingers down, mode switched to Scroll, ups before the frame | **Ballpoint** / Ballpoint (R26) | either |
| 600 ms: two fingers held, app hidden and shown before the frame, no ups | **Ballpoint** / Ballpoint (R26) | either |
| 600 ms, locked: one-finger tap | Text / Text | Text ✓ |

In one WebKit run of the 600 ms tap control, the follow-up tap left the re-entered box in edit. Three more runs on each
engine were clean, and the load average was about 35 at the time, so I put it down to load **(unverified)**.

Whole gestures sent in one task (no frame between the events): a pinch and a two-finger pan keep Text, a two-finger tap
keeps Text and undoes the box (the undo gesture: 0 boxes), and a one-finger tap returns to Ballpoint, all as in re-check
5. On WebKit the pan moves the page, so I read its result before the follow-up.

The two-finger hold (outside C8). `touch.hold2` is bound to `history.undo` (`src/model/prefs.ts:65`), with
`hold.delayMs` 600 (`prefs.ts:69`), and the recognizer arms it when two fingers stay down without moving
(`src/engine/gestures/recognizer.ts:382-441`, armed at `:598-600`). In Draw mode the first finger ends the edit, so
two fingers held still for 600 ms undo the typing, and a 900 ms hold undoes the box as well. Redo brings both back,
one step at a time (redo 1 the empty box, redo 2 "Probe"), on both engines. After a 600 ms hold, one redo restored
"Probe" in all 12 runs of probe 4 (both engines, normal and 600 ms frames, 3 runs each). In one earlier WebKit run
with 600 ms frames (probe 2), the hold removed the box too, and the single redo that probe ran brought nothing back.
Three WebKit reruns with 600 ms frames did not repeat it, and I could not tell whether more redos would have restored
it **(unverified)**. In Scroll mode the same touches keep the edit and undo nothing. This is designed recognizer
behaviour, not C8 code, and the edit already ended on a Draw-mode finger before C8; but in Draw mode a slow start to a
pinch can undo the last typing. The coordinator may want to weigh it with the later recognizer task in amended ruling
10.

### R24 (nit, can follow up): R18's two guards are not pinned one at a time

**What happens.** Removing only the new `pendingDrawReturn = false` in `startEditing` (MR18a, `controller.ts:256`), or
only the new `if (session) return;` in `returnIfUnlocked` (MR18b, `:176`), leaves every unit test green. Only removing
both (MR18c) fails the R18 test, at `integration.test.ts:1969`.

**Why.** The R18 test lifts the finger while the later edit is still live, so either guard alone is enough. MR18a
shows only when the later edit starts and then ends, keeping Text, before the lift. My probe did that (a mouse
re-entry, then the Text box button), and in the MR18a build the lift returned to Ballpoint on both engines (head:
Text). MR18b shows only if `returnIfUnlocked` runs while an edit is live. The blur frame calls it right after
`stopEditing`, and the finger-lift return (`:505-506`) runs in a microtask of the same pointer event, before anything
else can start an edit. The one way I see is the F1 return (`:515-517`, `:533-535`): a second input starts a new edit
while the pointer that ended the old one is still down, for example a finger tap in Scroll mode while a mouse button or
the Pencil is held on the paper. I did not probe it, and the palm shield's pen lockout probably blocks the Pencil
variant **(unverified)**. So the guard is defence in depth for a rare case.

**Why it matters.** A later change could drop either guard without a failing test. The code is right today.

**Fix.** Add a unit step: touch down, blur, frame, a mouse `startEditing`, a chrome `stopEditing` that keeps Text, then
touch up and expect Text. That kills MR18a. For MR18b: a mouse down on the paper while editing, a second
`startEditing` from another pointer, then the mouse up, and expect Text and a live edit.

### R25 (nit, can follow up, arguable): a toolbar click does not cancel a held finger's pending return

**What happens.** Draw mode, Text unlocked, typing. Hold one finger on the paper (the edit ends and the return waits for
the lift), click the Text box button with the mouse, then lift the finger: the tool returns to Ballpoint.

**Why.** With no edit live, the non-touch path of `onPointerDown` returns at `if (!session) return;` (`:468`), before
the chrome branch, so nothing clears `pendingDrawReturn`. Picking another tool does clear it (the tool subscription,
`:555-561`).

**Why it matters.** Little. The finger alone returns the tool when it lifts, and no edit is cut off, which was the
point of R18. A user who clicks Text while a finger rests on the paper may still expect Text to stay. I did not check
what the click opened.

**Fix (if wanted).** Clear `pendingDrawReturn` on any non-touch pointerdown, before the `!session` return.

### R26 (nit, can follow up or accept): two slow-frame edges still return

**What happens.** With 600 ms frames, two cases return to Ballpoint where a pinch otherwise keeps Text: (a) two fingers
down, the mode switched to Scroll, both up before the blur's frame; (b) two fingers held, the app hidden and shown
before the frame, with no ups.

**Why.** (a) The new late check (`controller.ts:404`) reads the live mode, which is Scroll by the time the frame runs.
MR19c, the late check without the mode test, survives every test and would keep Text here. (b) `clearTouches`
(`:539-544`) resets `drawMultiTouch` without stamping `lastDrawMultiTouchUpMs`, so the frame sees no multi-touch.

**Why it matters.** Hardly at all. Both cases need a frame hundreds of ms late. A mode switch needs Settings, which does
not fit between a blur and its frame with two fingers on the paper. When the app goes to the background, iPadOS is
expected to cancel the touches, which takes the cancel path that keeps Text **(unverified)**. Both results are
defensible.

**Fix (optional).** For (a), drop the mode test from the late check, or capture the mode at the blur. For (b), stamp
`lastDrawMultiTouchUpMs` in `clearTouches` when `drawMultiTouch` is set. Accepting both as they are is also fine.

### R27 (nit, can follow up): drift in `docs/notes/C8.md`

- The round 6 mutant table gives MR14e at `controller.ts:524` and MH1 at `:534`. Those are `9b75cb79` lines; at
  `ec20ddf0` they are `:531` and `:541`. MR14b (`:402`) and MRM (`:386`) are right.
- The R19 row gives `integration.test.ts:2016-2110` and the R22 row `:2112-2255`. Both are one `it` (`:2016-2258`):
  the R19 step runs to `:2106`, and the R22 steps are `:2108-2253`.
- "Open issues" item 1 (`C8.md:156`) still gives round 1's editor delta (+1.7 KB gz, 21.8 KB under the cap). The
  round 6 bundle section gives +2,411 B and 21.1 KB.

### Re-check 6 mutants

Each unit mutant ran `src/features/text/integration.test.ts` (47 tests) in a /tmp copy. The script restored the file
after each run and compared it with the head copy (all restored). Each killed mutant failed one test and passed 46;
the old controller failed two.

| Mutant | Change | Unit tests | Browser |
|---|---|---|---|
| MR14b | the frame ignores the live `drawMultiTouch` (`controller.ts:402`) | killed at `integration.test.ts:2154` (R19 & R22 `it`, step 2: expected text, got ballpoint) | — |
| MR14e | a pointercancel does not finish the draw touch (`:531`) | killed at `:2182` (step 3: expected ballpoint, got text) | — |
| MH1 | the hidden clear keeps the draw pointers (`:541`) | killed at `:2205` (step 4: expected ballpoint, got text) | — |
| MRM | the recent multi-touch window turned off (`:384-386`) | killed at `:2253` (step 5: expected text, got ballpoint) | — |
| MR18a | no `pendingDrawReturn = false` in `startEditing` (`:256`) | survived (R24) | E2E build: my probe kills it. An edit ended with the Text box button before the lift gives Ballpoint on both engines (head: Text) |
| MR18b | no `if (session) return;` in `returnIfUnlocked` (`:176`) | survived (R24) | — |
| MR18c | both R18 guards removed | killed at `:1969` (R18 `it`) | — |
| MR19a | no late multi-touch check in the frame (`:404`) | killed at `:2106` (R19 & R22 `it`, step 1) | — |
| MR19b | the late check compares with the frame time instead of `blurAt` | killed at `:2106` | — |
| MR19c | the late check without the mode test | survived (R26) | — |
| MH2 | the hidden clear keeps the pending return | survived; equivalent, because a new finger down or `startEditing` clears it before any lift can use it | — |
| OLD | the `9b75cb79` controller (fail-first) | the R18 `it` fails at `:1969` and the R19 & R22 `it` at `:2106`; 45 passed | — |
| MR11 | touches never tracked as draw touches (`onPointerDown`'s `=== 'draw'` test made `=== 'never'`) | not run this round | E2E build: the R11 test fails at `e2e/c8-tool-lock.spec.ts:385` ("Expected: ballpoint, Received: text") on chromium-landscape and webkit-landscape |

### Re-check 6 status of R18-R23

| Item | Status |
|---|---|
| R18 (minor) | Fixed on both engines. Left: R24 (the guards are not pinned one at a time) and R25 (a toolbar click) |
| R19 (minor) | Fixed for every ordering in check 2. Left: two synthetic edges (R26) |
| R20 (minor) | Fixed: ticket 217 gave 20 of 20 on webkit-landscape, and the builder's ticket 215 log also says 20 passed |
| R21 (minor) | Fixed: each re-entry runs `view.zoomFit`, clicks DrawTap's centre and asserts `toBeVisible`, `toBeFocused` and `toHaveText('DrawTap')`. My instrumented copy (three projects) shows DrawTap at x = 180 at each of the 5 re-entries, 1 box throughout, and every empty-paper point at (420, 420) on `div.page-ink`, inside the page. The test checks the box's vertical position only and does not assert the points itself, but the 1-box, 0-stroke and edit-ended checks after each step would most likely show a miss |
| R22 (nit) | Fixed: MR14b, MR14e, MH1 and MRM each fail their own step with the stated message |
| R23 (nit) | Fixed: the R15 row (`C8.md:414`) cites `:362-371`, the Nothing heading through its last row. Also true: the R18 row (`controller.ts:176,256`, unit test `:1890-2014`), the R19 row (`:381-410`), the R20 + R21 row (`e2e/c8-tool-lock.spec.ts:393-470`; the helper is `:393-409`, and the test ends at `:473`), the kill lines `:2154`, `:2182`, `:2205` and `:2253`, the fail-first lines `:1969` and `:2106`, the builder's run list, and owner steps 1-5 (`C8.md:148-152`, unchanged this round; step 4, a Draw-mode pinch keeps Text, matches the R11 test and my probes). Drift: R27 |

### Re-check 6 bundle

| Build | Editor chunk, gzip (B) | Library, gzip (B) |
|---|---|---|
| Base before C8 (`d57f646`) | 231,963 | 198,904 |
| **`ec20ddf0`, built in the worktree** | **234,374 (+2,411)** | **199,000 (+96)** |

- Method: `checkBundleBudgets` from `scripts/check-bundle.ts` on the `vite build` output in the worktree, as in
  re-check 5. Both figures match the builder's exactly.
- The limit is +2,600 B, so 189 B are left.
- `npm run check:bundle` passes: editor 228.9 KB of 250 KB, library 194.3 KB of 200 KB, precache 9.98 MB of 12 MB (389
  files).

### Re-check 6 merge

- `git merge-tree --write-tree 8d79b73b ec20ddf0`: clean (tree `61f2c463b397013f85096818051e747532f3eac0`, exit 0).
- Train 13 has moved on since the dispatch (`5a437d7c` at 04:34 UTC) and already contains `ec20ddf0` (merge
  `05be929d`). `docs/notes/C8-review.md` is the same there as at `ec20ddf0`, so this note adds on top without a
  conflict. The `git merge-tree` results for the review commit are in my worker_done report.

### Re-check 6 commands and results

The queued loop, the bundle measurement and `check-changed.sh` ran in the worktree. Every other run used a /tmp copy
(`git archive` plus `cp -al node_modules`) of `ec20ddf0` or of a mutant. The direct runs used `nice -n 10`,
`E2E_PORT=5934` and at most 2 workers, one spec file per run; the queue adds `nice` itself.

| Run | Result |
|---|---|
| `npm run build:e2e` in the worktree, then the queued loop, ticket 217, 04:09:33-04:10:41: `ci-slot.sh -p 5934 -r <worktree> -c 'timeout 1800 dbus-run-session -- npx playwright test e2e/c8-tool-lock.spec.ts --project=webkit-landscape --workers=2 --repeat-each=20 -g "R11: Draw with finger on"'` | **20 passed** (1.1 min, 5.1-6.9 s each); queue exit 0. Log: `~/.local/state/NotEnoughNotes/ci-logs/c8-tool-lock-20261210-040933.log` |
| `e2e/c8-tool-lock.spec.ts`, chromium-landscape | 8 passed (22.2 s) |
| `e2e/c8-tool-lock.spec.ts`, webkit-landscape | 8 passed (30.6 s) |
| `e2e/c8-tool-lock.spec.ts`, webkit-portrait | 7 passed, 1 skipped (31.0 s) |
| `e2e/b5-text.spec.ts`, webkit-landscape | 12 passed (36.8 s) |
| `npx vitest run src/features/text src/ui --maxWorkers=2` | 24 files, 202 tests passed (28.4 s) |
| `scripts/check-changed.sh -b 9b75cb79` (4 changed files, 3 of them code) | PASS: Prettier and ESLint clean, `tsc` on 4 projects, `vitest related` 65 files and 718 tests passed |
| `check-bundle.ts` measurement and `npm run check:bundle` | see "Re-check 6 bundle" |
| Probe `c8r7-probe.spec.ts` (30 cases on each engine) | 57 passed, 3 failed, all probe faults: the Text box button locator matched 4 buttons (2 runs; rerun with `exact: true` in probe 2), and on WebKit the one-task pan moved the page, so the follow-up click found no box (rerun in probe 2, read before any follow-up) |
| Probe `c8r7-probe2.spec.ts` (10 cases on each engine: three R18 toolbar cases, the one-task pan, three two-finger holds with a redo, the 600 ms tap control three times) | 20 passed |
| Probe `c8r7-probe3.spec.ts` (a 900 ms two-finger hold, then 3 redos, in Draw and Scroll mode) | 4 passed |
| Probe `c8r7-probe4.spec.ts` (a 600 ms two-finger hold, then 3 redos, normal and 600 ms frames, `--repeat-each=3`) | 12 passed; one redo restored "Probe" in every run |
| Instrumented copy of the R11 test (box, point and hit target at each re-entry), chromium-landscape, webkit-landscape and webkit-portrait | 3 passed; results in "Re-check 6 status of R18-R23" |
| Vitest mutants (11, plus the old controller) | see "Re-check 6 mutants" |
| MR11 E2E build: the R11 test, chromium-landscape and webkit-landscape | fails at `:385` on both |
| MR18a E2E build: probe 2's three R18 toolbar cases, both engines | 6 passed; the edit ended with the Text box button gives Ballpoint (head: Text) |
| `git merge-tree` | see "Re-check 6 merge" |

Cleanup: I removed my /tmp copies and logs (`/tmp/c8r7-*`) and deleted nothing else.
