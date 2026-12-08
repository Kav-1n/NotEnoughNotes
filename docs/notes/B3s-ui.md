# B3s-ui — B3s-fix, app half: hand-off note

Branch `Kav-1n/b3s-ui`, a child of `Kav-1n/b3s-selection` at `1dc0145`. That commit contains `c2e4100`, the snapshot
fields (`fb8a7ae`) and the engine half (`82f9610`), so no further merge was needed. Rulings (binding):
`docs/task-specs/reviews/B3s-fix.md`, app parts of 5, 6, 7, 8, 11, 12, 13, 14, 15, 16 and 17 (nits 18 and 19). Brief:
`docs/notes/server-handoff/brief-B3s-ui.md`. Builder: Antigravity worker. Date: 2026-12-08.

## Outcome

Every app-half ruling is done and covered by tests. The ruling 5, 7 and 8 tests fail on the `c2e4100` UI (see
[Old-code proof](#old-code-proof-rulings-5-7-and-8)). Nothing in `src/engine/**`, `src/ui/**` (other than the B3s
block of `en.ts`), `e2e/support/**` or `src/app/editor/engineStrings.ts` changed. No push.

| Commit | What |
|---|---|
| `75d7f45` | Rulings 5–8 and 11–17: bar, recolour row, More menu, page picker, transform overlay, context menu, lasso panel, strings, component tests |
| `e82f2e2` | The More menu never covers the bar or the box (capped, scrolls); `e2e/b3s-anatomy.spec.ts`; stronger placement tests |
| this note | `docs(notes): B3s-ui hand-off note` |

**For the engine half's merge.** `Kav-1n/b3s-ui` is a fast-forward of `Kav-1n/b3s-selection` at `1dc0145`. If the
engine branch has moved on, expect conflicts only in the B3s block of `src/ui/strings/en.ts`; keep both sides.

## Files changed (against `1dc0145`)

- `src/app/editor/deviceSettingsAdapter.ts` (+ `.test.ts`), `src/app/editor/installs.ts`.
- `src/app/editor/selection/`:
  - rewritten: `SelectionActionBar.tsx`, `TransformOverlay.tsx`, `CanvasContextMenu.tsx`, `LassoOptionsPanel.tsx`,
    `SelectionOverlay.tsx`, `placeSelectionBar.ts`, and the CSS modules `SelectionActionBar.module.css`,
    `TransformOverlay.module.css` and `LassoOptionsPanel.module.css`;
  - new: `RecolorPalette.tsx`, `SelectionMoreMenu.tsx`, `MoveToPagePicker.tsx`, `barModel.ts`, `hooks.ts`,
    `CanvasContextMenu.module.css`, `__fixtures__/engine.ts`;
  - tests: `SelectionActionBar.test.tsx`, `TransformOverlay.test.tsx`, `CanvasContextMenu.test.tsx`,
    `LassoOptionsPanel.test.tsx`, `barModel.test.ts`, `boundaries.test.ts` (new); `placeSelectionBar.test.ts`
    (extended).
- `src/ui/strings/en.ts` (B3s block only).
- `e2e/b3s-anatomy.spec.ts` (new; it uses the existing `e2e/support/` helpers unchanged).

## Rulings: what changed and the tests that cover it

Test files are in `src/app/editor/selection/` unless a path is given. Counts in brackets are test cases.

- **5 (app part), recolour and stroke width.**
  - **Change.** Recolor opens `RecolorPalette`, a `role="group"` row named "Recolor". It is a sibling of the toolbar,
    never inline in it. `placeBeside` puts it one row (8 pt, `space.2`) above or below the bar, on the side away from
    the box. It shows `HIGHLIGHTER_PALETTE` for a highlighter-only selection and the pen palette otherwise
    (`paletteFor`). A pick runs `selection.recolor` once, and the row stays open with that swatch pressed.
  - **Change.** Stroke width is a U1 `Stepper` in the More menu's control group. It steps by index over
    `QUICK_WIDTHS_PT` and sends `selection.reweight { index }` once per step. It shows the quick width nearest
    `penWidth` (a tie goes to the thinner width). It is hidden unless `hasPen` is true, `penWidth` is not null and
    `selection.reweight` is registered.
  - **Tests.** `SelectionActionBar.test.tsx` › "recolour row and width Stepper (ruling 5)" [10];
    `barModel.test.ts` › `paletteFor` [3] and the Stroke width Stepper model [2]; `placeSelectionBar.test.ts` ›
    `placeBeside` [7]; E2E `paletteState` and `moreState`.
- **6 (app part), boundaries.**
  - **Change.** Only `SelectionActionBar.tsx` and `TransformOverlay.tsx` import `engineRuntime`. Each assigns it to
    `RuntimeView` (`hooks.ts`: `camera.toClient`, `camera.subscribe`, `pages.list()`), so reading anything else fails
    to compile. The page picker's count is `getSnapshot('page').total`.
  - **Tests.** `boundaries.test.ts` › "ruling 6" [3]: the import allow-list, the `RuntimeView` members, and the page
    count source.
- **7 (app part), bar placement, fade and vertex nodes.**
  - **Change.** `placeSelectionBar` takes `handles` (default true).
    - Above the box, the bar bottom is the rotate pill top − 14 pt: `BAR_ABOVE_OFFSET` =
      `ROTATE_HANDLE_OFFSET_PX` + max(13 + 14, 22) = 63 pt above the box.
    - Below the box, the bar top is 22 pt (`HANDLE_ZONE_PT / 2`) under it.
    - In read-only, the bar sits 14 pt from the box either way.
    - The flip and the safe-area clamp follow 04 §1.
  - **Change.** The bar fades (`opacity: 0`, `pointer-events: none`, `motion.micro`, instant under reduced motion)
    while `phase` is `lasso`, `transform` or `shape`, and closes its popups. `TransformOverlay` draws vertex nodes at
    `NODE_SIZE_PT` (12 pt) and none in read-only; the 44 pt hit zones are the engine's.
  - **Tests.**
    - `placeSelectionBar.test.ts` › "with handles drawn" [6], "in read-only" [3] and "safe area" [3], including a
      fast-check property that no handle zone is covered.
    - `SelectionActionBar.test.tsx` › "placement and fade (ruling 7)" [8].
    - `TransformOverlay.test.tsx` › "vertex nodes (ruling 7)" [2].
    - `boundaries.test.ts` › the fade style.
    - E2E `barState` (the bar clears the box and all nine handle zones) and `rotateState` (the bar fades during a
      rotate drag; `selection.cancel` writes nothing).
- **8 (app part), read-only and reactivity.**
  - **Change.** `TransformOverlay` and the bar read the `status` topic. In read-only the overlay draws no handles,
    rotate pill or nodes; the box stays.
  - **Change.** `useActionsVersion` (`hooks.ts`) bumps a counter in the `subscribe` listener, so `enabled` is re-read
    on every `changed()` with no change in registrations; the bar, the More menu and `CanvasContextMenu` all use it.
    Every writing control (Recolor, Move to page…, both Steppers, Cut, Duplicate, Delete, Convert and the picker's
    Move) is disabled from its action's `enabled` and stays visible:
    - `aria-disabled` on the bar's buttons and the picker's Move, which stay focusable;
    - native `disabled` on the More rows, both Steppers and the picker's page Stepper (U1 `ContextMenu` and
      `Stepper`).

    A disabled Recolor does not open.
  - **Tests.** `SelectionActionBar.test.tsx` › "enabled state and read-only (ruling 8)" [4];
    `TransformOverlay.test.tsx` › "read-only (ruling 8)" [2]; `CanvasContextMenu.test.tsx` › "enabled state
    (ruling 8)" [1].
- **11 (app part), lasso filters.**
  - **Change.** `LassoOptionsPanel` reads and writes `selection.lassoFilters` through `services.device` (`get`,
    `set`, `subscribe`) with `useSyncExternalStore`; the removed `selection.setLassoFilters` action is gone from the
    app. `deviceSettingsAdapter.ts` lists `selection.lassoFilters` in its subscribed keys, so the engine follows the
    panel.
  - **Tests.** `LassoOptionsPanel.test.tsx` [5]; `deviceSettingsAdapter.test.ts` › "notifies the engine when the
    lasso filters change".
- **12, context menu.**
  - **Change.** `CanvasContextMenu` registers `menu.context` in a `useEffect` and unregisters it on unmount. Its
    open state lives in the component, with no module-level state; `installs.ts` no longer registers a module-level
    `canvasMenuAction`. The `topSlot` radial pill has a 44 pt minimum height and accent tokens and is disabled from
    `palette.radial`'s `enabled`. For the hosted deliverables, see [Fill hosts](#fill-hosts-ruling-12).
  - **Tests.** `CanvasContextMenu.test.tsx` › "menu.context (ruling 12)" [3] (mount and unmount, StrictMode,
    per-instance state) and "radial pill (ruling 12)" [1]; `boundaries.test.ts` › the radial pill style.
- **13, shared constants.**
  - **Change.** The UI imports `SIZE_STEP_PCT` and `QUICK_WIDTHS_PT` (`engine/selection/constants`), `NODE_SIZE_PT`
    (`shapeEdit`), and `HANDLE_ZONE_PT` and `ROTATE_HANDLE_OFFSET_PX` (`transform`). No `[1, 2, 4]` literal is left.
    The `INPUT_CONFIG` reads are engine-side.
  - **Tests.** `boundaries.test.ts` › "ruling 13"; `SelectionActionBar.test.tsx` › "scales by SIZE_STEP_PCT steps
    relative to the size when More opened".
- **14, strings.**
  - **Change.** The lasso description is the 03 §2.4 copy, and every B3s key has an exact `// src:` line.
    `selection.bringForward`, `selection.sendBackward` and `selection.strokeWidth` are dropped (the width label is
    `toolOptions.width`). The z-order rows render only when B6's actions exist, titled from
    `services.actions.get(id)?.title`. For the keys with no design copy, see
    [Keys with no design copy](#keys-with-no-design-copy-ruling-14-for-v1).
  - **Tests.** `SelectionActionBar.test.tsx` › "lists the rows in design order, the image rows titled by their
    owners" and "leaves out the image rows for ink and when their actions are not registered"; the
    `LassoOptionsPanel.test.tsx` copy test; `src/ui/strings` tests (no literals, key checks).
- **15, anatomy.**
  - **Change, overlay.** The box is a solid 1.5 px `border.accent` line over a 14% `bg.selected` fill; the lasso loop
    stays dashed. Handles are 10 pt circles with a 2 px `border.accent` ring. The rotate pill is 26 pt with
    `rotate-cw` on its stem, and the degree badge replaces it while a rotation previews.
  - **Change, bar.** A Lavender Glass pill (`material.glass.*`, `shadow.*.glass`, `radius.full`, `--z-popover`),
    52 pt tall (48 pt compact). Its buttons: Cut (`scissors`), Copy, Duplicate | Recolor (swatch), Convert
    (`sparkles` + "Text") | More (`ellipsis`). Rotate 90° and Delete are in More only.
  - **Change, fallbacks and tokens.** Reduced-transparency and high-contrast fallbacks are in the CSS modules. Only
    tokens are used, with no literal z-index, colour or inline px apart from the computed placement. `hand` is
    forwarded to `Popover`.
  - **Tests.** `TransformOverlay.test.tsx` › "anatomy (ruling 15)" [5]; `SelectionActionBar.test.tsx` › "anatomy"
    [3]; `boundaries.test.ts` › tokens and the inline-style allow-list (`left`, `top`, the More menu's `maxHeight`);
    the screenshots.
- **16 (app part), tests and shots.**
  - **Change.** jsdom component tests for the bar, the overlay, the panel and the menu (above). They use a fake engine
    (`__fixtures__/engine.ts`), independent constants and a mocked layout.
  - **Change.** `e2e/b3s-anatomy.spec.ts` runs at landscape 1180 × 820 and portrait 820 × 1180, in light and dark. It
    runs axe (`expectNoAxeViolations`) on the bar, the recolour row, the More menu, the Move to page picker and the
    canvas menu, and checks their geometry. Escape closes only the open popup and the selection stays. For the shots,
    see [Screenshots](#screenshots-ruling-16).
- **17 (app part), nits 18 and 19.**
  - **Change.** `bottomSlotLabel` is dropped, so U1's `ContextMenu` names the control group with `a11y.menuControls`.
    The lasso switch rows are one `role="group"` with `aria-labelledby={titleId}`, and each switch is named by its
    label through `labelledBy`.
  - **Tests.** `SelectionActionBar.test.tsx` › "puts the Steppers in the menu's control group under the ContextMenu
    default name (ruling 17)"; `LassoOptionsPanel.test.tsx` › "shows the 03 §2.4 copy and three named switches in one
    group titled 'Include in selection'".

## Old-code proof (rulings 5, 7 and 8)

The run is repeatable from `e82f2e2`:

1. `git checkout c2e4100 --` the 11 rewritten files:
   - `SelectionActionBar.tsx`, `TransformOverlay.tsx`, `CanvasContextMenu.tsx`, `LassoOptionsPanel.tsx`,
     `SelectionOverlay.tsx`, `placeSelectionBar.ts`;
   - `SelectionActionBar.module.css`, `TransformOverlay.module.css`, `LassoOptionsPanel.module.css`;
   - `installs.ts`, `deviceSettingsAdapter.ts`.
2. `git checkout 1dc0145 -- src/ui/strings/en.ts`.
3. Keep the new modules. The old UI does not import them, and some tests do.
4. Add one temporary test, `CanvasContextMenu.oldproof.test.tsx`; it was never committed. At `c2e4100` the menu
   opened only through the module-level `canvasMenuAction`, so the committed menu test fails there first on the
   ruling 12 registration. The temporary test registers that legacy action by hand to reach the ruling 8 re-read.
5. `npx vitest run src/app/editor/selection src/app/editor/deviceSettingsAdapter.test.ts --maxWorkers=2
   --reporter=verbose`.
6. Restore with `git checkout HEAD -- <files>`, delete the temporary test, and check that `git status` is clean.

**Result: 81 failed, 26 passed (107).** All 33 committed ruling 5, 7 and 8 tests in the table below fail, and so
does the temporary one. The read-only and safe-area placement tests pass on old code, as they should (see the list
after the table).

| Ruling | Describe | Failed on `c2e4100` | Example reason |
|---|---|---|---|
| 5 | Bar › recolour row and width Stepper | 10 / 10 | `Unable to find an accessible element with the role "group" and name "Recolor"`; `Found multiple elements with the role "group" and name "Stroke width"`; for an image: `expected <div role="group" …> to be null` |
| 7 | Bar › placement and fade | 8 / 8 | `expected 186 to be 137` (the bar sat over the rotate pill's zone); `expected '_bar_42b455' to match /faded/` |
| 7 | placeSelectionBar › with handles drawn | 6 / 6 | `expected 386 to be less than or equal to 337`; `Property failed after 1 tests` |
| 7 | Overlay › vertex nodes | 2 / 2 | `expected [ SVGElement… ] to have a length of +0 but got 3` (nodes drawn in read-only) |
| 8 | Bar › enabled state and read-only | 4 / 4 | `Cut: expected null to be 'true'` (no `aria-disabled`) |
| 8 | Overlay › read-only | 2 / 2 | `… to have a length of +0 but got 8` (handles drawn in read-only) |
| 8 | Menu › enabled state, plus the temporary test | 2 / 2 | `expected false to be true` at `paste().disabled` after `changed()` |

The other failures are in the More menu [9], keyboard [4], bar anatomy [2], overlay anatomy [2], the menu's
registration [3], radial pill [1] and rows [5], the lasso panel [4], the device adapter [1], boundaries [6],
`placeBeside` [7] and `placeAtPoint` [3].

The 26 that pass on old code:

- `placeSelectionBar` "in read-only" [3] and "safe area" [3]: the old placement already sat 14 pt from the box and
  clamped to the safe area. These are regression guards.
- `barModel` [11]: the new module was kept.
- Overlay badge, preview and empty [3]; bar empty [1]; lasso "other tool" [1].
- Device adapter palm and camera [2].
- Boundaries [2]: these hold trivially on old code.

## Checks run

| Command (after `. scripts/env.sh`) | Result |
|---|---|
| `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b Kav-1n/b3s-selection` | PASS: Prettier, ESLint `--cache`, incremental tsc, `vitest related` 27 files, 268 tests |
| `npm run typecheck` | All 4 TypeScript projects passed |
| `npx vitest run src/app/editor src/ui/strings --maxWorkers=2` | 13 files, 134 tests passed (bar 38, menu 10, overlay 9, placement 22, barModel 11, boundaries 8, lasso 5, adapter 3, EditorScreen 12, mountEngine 6, strings 10) |
| `npm run build:e2e` | OK |
| `SHOTS=1 NEN_TASK=B3s E2E_PORT=5902 timeout 900 nice -n 10 npx playwright test e2e/b3s-anatomy.spec.ts --project=chromium-landscape --workers=2 --reporter=list` | 2 passed in 32.1 s (portrait 29.2 s, landscape 29.6 s); 24 shots |
| The old-code proof above | 81 failed and 26 passed, as intended |

Per the brief, I did not run the full CI, WebKit or full-repo lint; the engine half's final round runs them. All
checks ran on the tree committed as `e82f2e2`.

## Fill hosts (ruling 12)

The single `editor.overlay` fill `b3s.selectionOverlay` (`SelectionOverlay.tsx`) hosts three B3s deliverables:

- item 4, the transform UI (`TransformOverlay`: box, handles, rotate pill, degree badge, shape nodes and draft,
  preview);
- item 7, the floating action bar (`SelectionActionBar`, with its recolour row, More menu and Move to page picker);
- item 11, the canvas context menu (`CanvasContextMenu`) and the `menu.context` action it registers while mounted.

`b3s.lassoOptions` (the `editor.toolOptionsPanel` fill) hosts `LassoOptionsPanel` (item 14).

## Keys with no design copy (ruling 14, for V1)

There are 23 keys, each marked "no design copy; V1 to confirm" in its `// src:` line:

- `selection.selectAll`, `selection.cancel`, `selection.clear`, `selection.select`, `selection.nudge`;
- `selection.moveHere`, `selection.rotateLeft`, `selection.rotateRight`, `selection.size`, `selection.sizeValue`;
- `editor.contextMenu`;
- `selection.editShape`, `selection.shapeEditFailed`, `selection.nodeLabel`;
- `selection.more`, `selection.region`, `selection.page`, `selection.moveToPageConfirm`, `selection.moveHerePrompt`;
- `selection.pasteSkipped`, `selection.pasteFailed`, `selection.nothingToPaste`;
- `selection.vertexPrompt` (the engine half's key).

The other keys cite design copy:

- `selection.paste`, `editor.insertTextBox` and `editor.insertImage` (03 §3.2);
- `selection.widthValue` (03 §2.1);
- `selection.barLabel` (D2.1);
- `selection.convertToTextLabel`, `selection.moveToPageTitle` and `selection.degrees` (04 §1.1);
- `selection.cleared` (04 §5);
- the five `toolOptions.lasso*` keys (03 §2.4).

## Screenshots (ruling 16)

There are 24 shots in `.shots/B3s/`, which is git-ignored, at 2× (2360 × 1640 for landscape). Each name is
`chromium-landscape-<size>-<scheme>-<state>.png`:

- size `landscape` or `portrait`;
- scheme `light` or `dark`;
- state `bar`, `rotate`, `palette`, `more` or `move-to-page`, plus `context-menu` per size and scheme.

**Against `docs/design/shots/D2-editor-lasso-light-1180x820.png`.** The anatomy matches:

- the glass pill floats above the box, clear of the rotate pill and handles;
- the box is a solid accent line over a faint fill, with eight ringed handles and the rotate pill on its stem;
- the recolour row is one row above the bar;
- dark mode uses the same shapes on the dark glass.

Differences:

- **Convert is missing from the bar.** `selection.convertToText` is not registered on this branch.
- **No Delete in the bar.** D2 shows Delete there; ruling 15 and D2.1 put it in More, which is what I built.
- **Convert's label.** D2 labels Convert "Convert to text"; ruling 15 says `sparkles` + "Text", which is what I
  built.

Landscape:

- **More.** The menu is capped above the bar and scrolls. It covers the top tool pill (see open issues).
- **Move to page.** The U1 `Popover` opens below the bar, over the box.

Portrait: More fits above the bar with no scroll.

## Decisions

1. **Width Stepper in More.** The Stroke width Stepper sits in More (D2.1, `B3s.md` item 7 and the fixme E2E), not
   beside the palette as 04 §1 item 4 says. This is flagged below.
2. **Size Stepper.** Size starts at 100% each time More opens and scales by `(next × 100) / prev`, so each step is
   one `SIZE_STEP_PCT` step of the current size.
3. **Popups.** The recolour row, More and the picker are siblings of the toolbar, so the toolbar's roving focus holds
   only its buttons.
   - Popups reset at render time when the selection, the fade, Move here or read-only changes.
   - Choosing Move to page… closes More and opens the picker.
   - Outside presses dismiss in the capture phase and are not prevented, so the press still reaches the canvas.
4. **Disabled controls.** The bar's buttons and the picker's Move use `aria-disabled`: they stay focusable and
   visible but inert. U1 `ContextMenu` rows, the U1 Steppers and the radial pill use native `disabled`.
5. **More menu placement.** The menu never covers the bar or, while possible, the box (`placeBeside` with
   `maxHeight`, `SATELLITE_MIN_SHOWN = 0.5`). When it fits on neither side, it stays away from the box while that
   side shows at least half of it, and is capped and scrolls. Otherwise it takes the roomier side, capped.
   - The cap height is measured uncapped (`useNaturalSize`), so the menu does not oscillate.
   - Why: the plain roomier-side rule put the landscape menu over the box, which hides the Stroke width and Size
     previews. Components.md §2.1 also says "the page remains visible".
6. **Recolor dot.** It is a conic multicolour dot, because there is no current-colour field. The pill ring is 1.5 px
   and the handle rings 2 px. High contrast uses `--text-accent-strong`.
7. **Canvas menu direction.** It extends away from the writing hand and opens upward near the bottom edge.
8. **Bar size.** Block padding is 0, and the width is the content width capped at `BAR_MAX_WIDTH` (460).

## Open issues and follow-ups

**Engine (not edited, for the engine half or the coordinator)**

1. Nothing sets `data-nen-canvas`. Two places query `[data-nen-canvas]`: `src/engine/selection/extension.ts:165`,
   and the bar's focus return when it goes away with focus inside it (Cut, Delete, a remote change). Focus therefore
   never returns to the canvas. Fix: set `viewport.dataset.nenCanvas = ''` in `src/engine/core/dom.ts`.
2. The rotate stem is 23 pt, not 16 pt. `ROTATE_HANDLE_OFFSET_PX` is 36, so the stem is 36 − 13. I draw from the
   engine constant so the pill sits where `hitHandle` tests. Changing it to 29 gives 04 §1.1's 16 pt stem; keep
   `hitHandle` and `handleZones` in step.
3. The recolour and re-weight E2E (the fixme in the B3s specs) can now drive the real UI: the "Recolor" group and the
   "Stroke width" Stepper in More.
4. A `penColor` snapshot field would let the Recolor dot show the current colour and the row mark its swatch on open.

**Design calls**

5. Width Stepper placement: 04 §1 item 4 (with the palette) against D2.1 and `B3s.md` (in More).
6. Landscape More: at 1180 × 820 the natural menu is about 425 pt tall. It is capped above the bar, so the Steppers
   need a scroll, and the menu covers the top tool pill (both at `--z-popover`). Moving the Steppers to the palette
   row (04 §1 item 4) would solve both.
7. The palette flips below the bar, over the rotate pill, for box tops in a band of about 12 pt (about 185 to
   197 pt): there the bar is above the box but the row has no room above the bar.
8. `BAR_MAX_WIDTH` 460 is a CSS literal with no token.

**U1 and other owners**

9. U1 `Popover` has no side prop and always prefers below, so the Move to page picker covers the box when the bar is
   above it. A `preferAbove` prop would fix it.
10. U1 `ContextMenu` rows and Steppers use native `disabled`, which takes them out of the focus order, while the
    bar uses `aria-disabled`. Ruling 8 allows either; aligning them is U1's call.
11. B12 keymap: the bar handles Escape itself (close the popup, else clear). When B12 mounts its keymap, one Escape
    must do one thing.
12. Every swatch is a tab stop (12 in the pen palette); a roving tabindex would be kinder. The U1 Stepper does not
    announce its value live.
13. The vertex node `<title>` (`selection.nodeLabel`) sits in the aria-hidden overlay layer, so it is not exposed.
    Keyboard vertex editing is deferred to Q2 (ruling 7).
14. ~~No host renders `editor.toolOptionsPanel` yet, so the lasso panel is reachable only in tests. The Study Tape row
    is deferred; the lasso toolbar dot is B3's.~~ Closed: B3's `ToolOptionsPopover` renders the slot, and
    `e2e/b3s-lasso-options.spec.ts` (commit `47f901a`, note `docs/notes/B3s-lasso-e2e.md`) opens the lasso options
    from the toolbar. The Study Tape row stays deferred.
15. Share as image (`selection.shareImage`) and Convert (`selection.convertToText`) are not registered on this
    branch, so their rows and buttons do not show. The UI renders them once their owners register them.

## Final round (B3s-fix2)

Part A of `docs/task-specs/reviews/B3s-fix2.md` (rulings 1 to 7), on `Kav-1n/b3s-ui` after merging
`Kav-1n/b3s-selection` at `f779e1b` (merge `7749fc2`: the `inkColor` snapshot field and `data-nen-canvas`). The
integration branch is not merged here. Commits: `0e15739` (code and tests), then the commit that adds this note.

### Rulings, changes and tests

| Ruling | Change | Tests |
|---|---|---|
| 1. Stroke width in the recolour row | `RecolorPalette.tsx` is one `role=group` "Recolor": a `.swatches` scroller, an `aria-hidden` divider, then the U1 `Stepper` "Stroke width" (`toolOptions.width`). The Stepper shows when `hasPen`, `penWidth !== null` and `selection.reweight` is registered (`showsWidthStepper` in `barModel.ts`); each step sends one `selection.reweight` `{ index }` from the toolbar context. More keeps Size and the 90° turns. The swatches are one tab stop: the last focused swatch, else the pressed one, else the first enabled one; arrows rove (RTL aware), Home and End jump, Enter and Space are the buttons' own; Tab goes on to the Stepper's two buttons. At narrow widths the swatches scroll (`overflow-x: auto`, no scrollbar) under a D2.2 edge fade (`data-fade` left, right or both, a token-length mask) while the Stepper stays at the row's end. | `SelectionActionBar.test.tsx`: "holds the swatches, a divider and the Stroke width Stepper in that order…", "makes the swatches one tab stop with roving focus, then the Stepper, with one pressed swatch", "steps the stroke width by index … in the row", "shows the quick width nearest…", "hides the width Stepper for … and keeps Size in More", "hides the width Stepper when selection.reweight is not registered", the viewport cases at 375, 820 × 1180 and 1180 × 820. `boundaries.test.ts` ruling 13 (the row imports `QUICK_WIDTHS_PT`, More imports `SIZE_STEP_PCT`, no `[1, 2, 4]` copy). E2E: `b3s-anatomy.spec.ts` (Stepper in the row, not in More; every swatch and Stepper button 44 × 44; the 375 pt state with the scroller fade and every swatch reachable). |
| 2. Placement | `placeSelectionBar.ts`: the safe top is the top chrome's bottom, `TOP_CHROME_BOTTOM` 72 (edge band + tool pill) or 96 compact, for the bar and for `placeBeside` (row, More). When Recolor shows, the bar is placed with a 60 pt reserve (`RECOLOR_ROW_RESERVE`: the 52 pt row and its 8 pt gap) on the side away from the box, so the row opens without moving the bar and never over the pill, a handle zone or the box; when no side has room for bar and row, the bar falls back to the unreserved placement (and the row to decision 5 through `placeBeside`). The bar never moves when the row opens or closes (the reserve depends on whether Recolor shows, not on the row). `Popover.tsx` gets `side?: 'auto' \| 'above' \| 'below'` (default `'auto'`, output unchanged): a named side is kept while its room shows at least half of the popover (whole when it fits), else the roomier side, capped to its room and never above the top chrome. `placeBeside` (row and More) follows the same rule: away from the box while that side shows half, even when the satellite would fit whole over the box (decision 7). `MoveToPagePicker` passes `side` away from the box. | `placeSelectionBar.test.ts`: "the recolour row beside the bar (B3s-fix2 ruling 2)" — a fast-check property at 1180 × 820 and 820 × 1180 (boxes near the top and in the 185–197 band): the row is on the side away from the box, whole, inside the safe area, and neither the row nor the bar overlaps the box, the rotate pill or a handle zone; the 185–197 sweep; the bar's stability; `reserve: 0` equal to the old placement; "stays away from the box, capped, even when it would fit whole on the box side (decision 5)". The safe-area property now includes the reserve and the compact top. `overlays.test.tsx` "Popover side (B3s-fix2 ruling 2)": `'auto'` byte-identical, `'above'` and `'below'` positions and caps, decision 5, the top chrome, and the rendered style. `SelectionActionBar.test.tsx`: "keeps the bar still while the row opens and closes…", the three viewport cases. E2E `b3s-anatomy.spec.ts`: the row, More and the picker at least 20 pt inside the window and clear of the top toolbar; the row and the picker clear of the box; the bar unmoved when the row opens and closes. |
| 3. Recolor dot = `inkColor` | The dot's `background-color` is the palette swatch token when `inkColor` matches a swatch (case-insensitive `#rrggbb`), the stored colour otherwise, and the conic ring when `inkColor` is null. The pressed swatch is the one equal to `inkColor` (`inkSwatchFor`); the local `applied` state is gone. | `SelectionActionBar.test.tsx`: "shows the selection ink on the dot…", "makes the swatches one tab stop … with one pressed swatch", "recolours with the picked swatch once and keeps the row open with the swatch pressed" (pressed only once the snapshot reports the colour). `barModel.test.ts` unchanged. |
| 4. Pre-prevented Escape | No source change: `OverlayHost` and the bar's `onKeyDown` already skip `defaultPrevented`. | `SelectionActionBar.test.tsx` "leaves a pre-prevented Escape alone: the row stays open and the selection stays (ruling 4)" (a window capture listener prevents Escape; the same Escape without it clears). |
| 5. E2E | The `test.fixme` in `e2e/b3s-selection-fix.spec.ts` is replaced by three real UI tests. The app installs no highlighter tool yet (only the ballpoint and the lasso; `tool.select:highlighter` is not registered), so the highlighter test seeds one highlighter stroke (codec tool 4, Sunbeam Yellow) with the app's own `encodeStroke`, the way `e2e/support/shape.ts` seeds its triangle, and selects it with `edit.selectAll`. | "the bar Recolor row recolours and steps the stroke width, one undo step each" (Cobalt Blue stored as `#1d5ec4`, pressed; two width steps; three undos: width, width, colour), "a highlighter-only selection opens the highlighter palette, with no Stroke width" (Mint Leaf shown, Cobalt Blue and the Stepper absent, Sunbeam Yellow pressed, Mint Leaf recolours and is pressed, one undo restores the yellow), "the open row passes axe in light and in dark". |
| 6. Stem and `BAR_MAX_WIDTH` | The 23 pt stem stays. `BAR_MAX_WIDTH` 460 stays a literal with a D2.1 comment in `placeSelectionBar.ts` and `SelectionActionBar.module.css`. | — |
| 7. Done | See the checks, shots and bundle below. | — |

### Checks run

All after `. scripts/env.sh`, on the final code, at 06:33–06:46 UTC (single-spec E2E runs directly, two workers,
`nice -n 10`; no full CI, no WebKit):

| Command | Result |
|---|---|
| `scripts/check-changed.sh -V` (Prettier, ESLint `--cache`, incremental `tsc` on the four projects) | PASS |
| `npx vitest run src/app/editor src/ui/overlays src/ui/strings --maxWorkers=2` | 14 files, 162 tests passed |
| `npx vitest related <the changed selection files and Popover.tsx> --run --maxWorkers=2` | 19 files, 236 tests passed |
| `npm run build:e2e` | OK |
| `SHOTS=1 NEN_TASK=B3s E2E_PORT=5902 npx playwright test e2e/b3s-anatomy.spec.ts --project=chromium-landscape --workers=2` | 3 passed (1.5 min) |
| `E2E_PORT=5902 npx playwright test e2e/b3s-selection-fix.spec.ts --project=chromium-landscape --workers=2` | 21 passed (1.6 min) |
| `npm run build && npm run check:bundle` | PASS on every budget; Initial JS 185.4 KB (see Bundle) |

The first anatomy run on this code failed 2 of 3, and both are fixed above: landscape More opened whole below the bar,
over the box (decision 7), and the 375 pt test wrote its second stroke off the short fitted first page (it now writes
at 0.4 of the viewport height instead of 0.6).

### Screenshots

Retaken at 06:39–06:41 UTC with `SHOTS=1 NEN_TASK=B3s` into `.shots/B3s/` (not committed), all
`chromium-landscape-*.png`, and inspected:

- Portrait 820 × 1180 and landscape 1180 × 820, each in light and dark (24): `{portrait,landscape}-{light,dark}-`
  `bar`, `-rotate`, `-palette`, `-more`, `-move-to-page` and `-context-menu`.
- The open recolour row at 375 × 820 (2): `narrow-light-palette` and `narrow-dark-palette`.

What they show: the row opens one row above the bar (swatches, divider, `− 2 pt +`) with the bar unmoved and the box,
handles and rotate pill clear; at 375 pt three swatches show with the fourth under the edge fade and the Stepper whole
at the row's end, 20 pt from both edges and under the compact tool bar. The picker opens whole above the bar, away
from the box. Portrait More opens whole above the bar with Size showing; landscape More is capped above the bar, flush
under the top tool pill, and Size is below its scroll (see open issues).

### Decisions

1. **Safe top.** The bar's own safe top is now the top chrome (72 pt, 96 compact) instead of the 20 pt edge band, so
   it flips under the box for box tops under 187 pt with handles (138 pt read-only) instead of 185/136.
2. **Reserve, then fall back.** The bar reserves room for the row whenever Recolor shows (not only while the row is
   open), so opening the row never moves the bar. With no room for both on either side, it falls back to the old
   placement and the row takes decision 5. Images (no Recolor) reserve nothing.
3. **Popover side semantics.** `'auto'` is unchanged for every other caller. A named side is kept while its room
   shows at least half of the popover (whole when it fits), else the roomier side wins (ties go to the named side);
   it is capped to its room and to `.popover`'s own cap and never starts above the top tool pill.
4. **Toolbar context.** `selection.reweight` now comes from the toolbar context (it used to be the menu's).
5. **No visible Stepper label.** The row has no room for a "Stroke width" caption at 375 pt; the Stepper group is
   named "Stroke width" for assistive tech, its value reads "2 pt", and the stepper buttons say Increase and Decrease.
6. **Dot colour.** The dot uses `background-color` (not the shorthand), like `ColorSwatch`.
7. **Away from the box first (decision 5, tightened).** `placeBeside` (row and More) and the Popover's named side
   keep the side away from the box while that room shows half of the popup, even when the popup would fit whole on
   the box side; below half they take the roomier side. Why: ruling 1 made More shorter (no Stroke width row), so in
   landscape it fitted whole only below the bar and opened over the box, hiding the Size preview, which decision 5
   ("never covers the box while possible") rules out; the anatomy E2E caught it. Cost: in the rare fallback where the
   bar has no room for the row on either side, the row is capped on the side away from the box instead of opening
   over it.

### Bundle

`npm run build && npm run check:bundle` (exact gzip level 9 bytes from the manifest walk that check-bundle uses):

| Metric | Before (HEAD `7749fc2`, built from a clean `git archive` copy) | After | Limit |
|---|---|---|---|
| Initial JS (library entry, gzip) | 185.2 KB (189 604 B) | **185.4 KB (189 846 B, +242 B)** | 200.0 KB |
| Editor chunk JS (gzip) | 72.4 KB | 73.0 KB | 250.0 KB |

**Ruling 7's "Initial JS does not grow" is not met: it grows by 242 B.** No selection code is in the initial chunk
(the bar, row, More, picker and `placeSelectionBar` are all in the editor chunk). All of the growth is the ruling 2
named exception in `src/ui/overlays/Popover.tsx`, a shared U1 primitive that the library already loads: the `side`
prop, the named-side branch of `computePopoverPosition` and the layout effect that measures the popover's natural
height for decision 5. I golfed it once (from +305 B). The remaining options are a follow-up for the coordinator to
choose: (a) accept it as the cost of the named exception; (b) move the height measurement and the side choice into
`MoveToPagePicker` (editor chunk), leaving Popover a hook-free "open on this side, capped" branch (estimate, unbuilt:
about half the growth, so still about 185.3 KB); (c) avoid Popover entirely with a picker-local position, which drops
the named exception the ruling asked for.

### Open issues

- **Initial JS +242 B** (185.4 KB against 185.2 KB): see Bundle; options (a) to (c) are for the coordinator.
- **Landscape More hides Size below its scroll.** At 1180 × 820 with the box mid-page, More (about 348 pt) is capped
  to about 270 pt above the bar, so the Size Stepper, the reason to keep the box in view, needs a scroll. It was
  already capped there before this round (when More also held Stroke width). Follow-up: put Size first in More, or
  let More widen into two columns when it is capped.
- **A capped popup sits flush under the top tool pill** (the safe top is the pill's bottom, 72 pt). An 8 pt gap
  (`space.2`) below the pill would read better; it changes the bar's flip point too, so it needs a ruling.
- **Dark Ink swatch check mark.** In dark, the pressed Ink swatch shows its ring, but its check mark is hard to see
  (U1 `ColorSwatch`, outside this task).
- **No highlighter tool yet.** The highlighter E2E seeds its stroke through the codec; when a highlighter tool lands,
  switch the test to draw with it.
- **U1 Stepper live value.** The Stroke width Stepper's value change is not announced live (U1 Stepper, as before).
- Old open issues: 3, 4, 5, 7, 9 and 12 are resolved (12 except the Stepper's live value, above); 6 is resolved in
  part (More no longer covers the top tool pill and Stroke width has left it, but Size still scrolls in landscape);
  8 and 2 stay as ruling 6 decided; 1 is fixed on the engine half (`data-nen-canvas`, merged at `f779e1b`).
