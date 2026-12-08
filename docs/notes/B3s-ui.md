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
14. No host renders `editor.toolOptionsPanel` yet, so the lasso panel is reachable only in tests. The Study Tape row
    is deferred; the lasso toolbar dot is B3's.
15. Share as image (`selection.shareImage`) and Convert (`selection.convertToText`) are not registered on this
    branch, so their rows and buttons do not show. The UI renders them once their owners register them.
