# D4c — D4 apply part C: editor chrome, toolbar and primitives

- **Agent/model:** `gemini-4-neon` (high; owner UI rule, 2026-12-08)
- **Worktree:** `d4c-editor`, a new child branch of `Kav1n/feat-notenoughnotes-ipad-app`
- **Reviewer:** `claude-opus-5-5` (high), review file `reviews/D4c-review.md`
- **E2E port:** `5912` (`E2E_PORT=5912`, `E2E_WORKERS=2`)
- **Date:** 2026-12-08
- **Depends on:** `D4a` merged (tokens, components.md "D4 chrome", `src/design/cssVars.test.ts`, the before set)
- **Blocks:** `D4d`
- **Runs alongside:** `D4b` (disjoint files, see Allowed paths) and whichever of `Q1`, `Q3`, `S1` and `B3e` are still
  open. Never alongside `Q2` or V1 Phase B (see Seams).

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal

Build direction 3 ("Tldraw Ink", lavender accent) on the editor chrome and the shared primitives: crisp 10px islands
and panels, 8px icon buttons, a solid lavender tile for the active tool, opaque editor menus and bars, and every
editor and feature module reading only declared tokens. Canvas chrome is restyled in place: every surface in
`inventory.md` §4 keeps its position, controls and breakpoints. Ink, pages, paper, icons, strings and features do not
change.

## Read

1. `docs/notes/D4a.md` and the merged `docs/design/components.md` "D4 chrome" table and §1.1–1.2 (binding),
   `tokens.md` (§5 and its concentric exception, §7), `screens/02-editor.md`, `03-tool-options.md`.
2. The direction, read-only: `git show f991e42:docs/design/directions/README.md` §7 (Part C) and §8 (main risk:
   the solid tile under high contrast and reduced transparency); `direction.css` (islands, tiles, solid tile);
   `inventory.md` §3–4.
3. The approved shots `~/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/tldraw-ink-lavender/`
   (`editor-light-1180x820`, `editor-dark-1180x820`, `tool-options-light-1180x820`) and the before set
   `~/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/before/`.
4. `src/ui/primitives/{Button,Forms}.module.css`, `ToolButton.tsx`, `src/ui/toolbar/Toolbar.module.css`,
   `src/app/editor/tools/ui/ToolsUi.module.css`, `src/features/text/ui/FormatBar.module.css`, the generated
   high-contrast and reduced-transparency hooks in `src/design/tokens.css`.
5. `docs/KNOWN_ISSUES.md` items "(U1, D4)" (glass menus) and "(U1, Q2)" (SegmentedControl hover).

## Allowed paths

- Every `*.module.css` under `src/app/editor/**` except `src/app/editor/hud/**` (Q1). At `d700294`:
  `EditorScreen`, `selection/{CanvasContextMenu,LassoOptionsPanel,SelectionActionBar,TransformOverlay}`,
  `tools/ui/ToolsUi`; from wave 3: `inkExtras/**` (B3x), `images/**` (B6), `pdf/**` (B7), `audio/**` (B8),
  `search/**` (B10), `present/**` (B14p), U2's preset files, and `elements/**` (B3e) only once B3e has merged.
- `src/app/gallery/**/*.css`.
- Every `*.module.css` under `src/features/**` except `templates/ui/LibraryCoverThumbnail.module.css` (D4b). At
  `d700294`: `text/text`, `text/ui/{FaceRadio,FormatBar,LinkChip}`; from wave 3: B4 `templates/ui/Pages`.
- `src/ui/**/*.css` except `src/ui/{overlays,brand,paper,icons}/**`: `primitives/{Button,Forms,Indicators}`,
  `toolbar/Toolbar`, `status/Status`, `a11y/LiveRegion`.
- `src/ui/primitives/ToolButton.tsx` (the `toolSelected` class hook only) and the ToolButton case in
  `src/ui/primitives/primitives.test.tsx`.
- New `e2e/d4c-editor.spec.ts`. In `e2e/{b3-toolbar,b3-tools,b3s-anatomy,editor-layout,u2-presets}.spec.ts`: only
  assertions the restyle breaks (expect none; each edit named in the note).
- `docs/notes/D4c.md`.
- **Rule for CSS that does not exist yet:** a new `*.module.css` under `src/app/editor/**` (not `hud/**`),
  `src/app/gallery/**`, `src/features/**` (not the file above) or `src/ui/**` (not overlays, brand, paper, icons) is
  D4c's; anywhere else under `src/app/**`, or under `src/ui/overlays/**` or `src/ui/brand/**`, it is D4b's.

**Not yours:** D4b's files (all other `src/app/**` CSS, `src/ui/overlays/**`, `src/ui/brand/**`, the Library cover
thumbnail); `docs/design/**`, `tokens.json` and the generated tokens (D4a; ask the coordinator for a token change);
`src/design/**` (D4a, then D4d); `docs/design/toolbar-rows.json`, `src/app/editor/toolbarItems.ts` and every TS or TSX
file except `ToolButton.tsx`; `src/app/editor/hud/**` (Q1); `src/ink/**`, `src/engine/**`, `src/ui/paper/**`,
`src/test/ink/adaptiveGolden.ts`; icons and brand art (`src/ui/icons/**`); `playwright.config.ts` (Q1, V1 R6);
`e2e/support/**` (T1); `e2e/d4-shots.spec.ts` and `e2e/u1-*.spec.ts` (D4d); `docs/KNOWN_ISSUES.md`; coordinator files.

## Deliverables

1. **Islands and bars → `--radius-xl` (10px):** `Toolbar.module.css` `.island` (DocumentPill, ToolbarCapsule and its
   other users) in every dock position and in `.islandCompact`; `.dockDropZone` (today `--radius-full`).
   `.islandVertical` and `.dockDropZoneLeft` / `.dockDropZoneRight` keep `--radius-2xl` (10px through the token).
   `SelectionActionBar.module.css` `.bar` and `.palette`; `FormatBar.module.css` `.bar`. B4 `Pages.module.css`
   `.drawer` and `.endCard` take 10px from the tokens. Hairline `var(--glass-border)` and `--shadow-glass` stay.
2. **Icon buttons → `--radius-md` (8px):** `Button.module.css` `.iconBtn` globally, transparent at rest, `--bg-hover`
   on hover, `--bg-pressed` when pressed, 44×44 pt kept; module-local icon-only buttons follow it
   (`SelectionActionBar.module.css` `.control`, tile-like option buttons in `ToolsUi.module.css`, any wave-3 module).
   This applies D4a's ruling on the global `.iconBtn`; if the merged components.md says otherwise, follow it.
3. **Solid tile for the active tool:**
   - Add `.toolSelected` to `Button.module.css` and apply it in `ToolButton.tsx` next to `styles.selected` when
     `selected === true`; `aria-pressed` and the accessible name are unchanged. Users: `ToolbarCapsule`
     (`selected={item.pressed}`), the `EditorChrome` ToolButton and `GalleryScreen`.
   - `.toolSelected`: `background: var(--accent-solid)`, `color: var(--icon-on-accent)`, `border-color: transparent`;
     hover `var(--accent-solid-hover)`. Declare it after `.selected` and `.iconBtn:hover`, with hover and active
     selectors at least as specific as `.iconBtn:hover:not(:disabled, [aria-disabled='true'])`, so hover never
     repaints the tile with `--bg-hover`.
   - `.toolSelected .inkBar` and `.toolSelected .badgeDot`: `box-shadow: 0 0 0 1.5px var(--icon-on-accent)` so a
     lavender ink colour stays visible on the tile (12×3 pt bar, components.md §1.2).
   - High contrast (`@media (prefers-contrast: more)` and `:root[data-contrast='more']`): the tile keeps its fill and
     takes `2px solid var(--glass-hc-border)`; the focus ring keeps its 2px offset, so it sits on the island.
   - Only tools get the tile: pressed `IconButton` toggles keep `.selected`, U2 preset slots keep their selected
     style. The tile is 8px inside a 10px island (the recorded concentric exception).
4. **Stay round (`--radius-full`):** `.cornerBtn`, `.focusPuck`, `.focusPuckDot`, `.pill`, `.inkBar`, `.badgeDot`,
   swatches and `.swatchDot`, preset slots, the page indicator and `.returnPill` (B4), the recording pill (B8), the
   radial halo and its slots, `.radialPill`, `.grabber`, switches, sync dots and chips.
5. **Undefined variables** in your files (D4a's `KNOWN_UNDEFINED`; do not edit the test). At `d700294`:
   - `ToolsUi.module.css`: `--surface-elevated` → `--bg-surface-elevated`; `--accent-soft` → `--accent-subtle`;
     `--surface-canvas` → `--bg-surface` (unless B3's note names a paper token); `--text-xs` →
     `--text-caption-size`; `--text-sm` → `--text-footnote-size`; `--font-mono` → `--font-ui` with
     `font-variant-numeric: tabular-nums`; `--glass-blur` → `backdrop-filter: var(--glass-backdrop)` (with the
     `-webkit-` twin); `--duration-snappy` / `--ease-snappy` → `--motion-snappy-duration` / `--motion-snappy-ease`;
     `--z-overlay` → `--z-popover`. Also `.radialHalo` `border: 1px solid var(--glass-border)` (void: the token is a
     full shorthand) → `border: var(--glass-border)`, and `.hexInput` border `--border-subtle` → `--border-control`
     (a field boundary needs 3:1, WCAG 1.4.11).
   - `FormatBar.module.css` `.bar`: `var(--surface-glass, var(--surface-raised))` (void, so the bar is transparent
     today) → `background: var(--glass-bg)`, `backdrop-filter: var(--glass-backdrop)` (and `-webkit-`),
     `border: var(--glass-border)`, `box-shadow: var(--shadow-glass)`, `border-radius: var(--radius-xl)`.
   - `text.module.css` `.handle::before`: `--surface-raised` → `--bg-surface-elevated`.
   - Fix any entry wave 3 added in your files the same way.
6. **Segmented control** (`Forms.module.css`): `.segBtn:hover:not(:disabled)` →
   `.segBtn:not(.segBtnActive):hover:not(:disabled)`, so a hovered selected segment keeps its selected colours
   (KNOWN_ISSUES "(U1, Q2)"; D4c takes it because it rewrites these hover colours) **(confirmed)**.
7. **Opaque editor menus and panels:** the More menu, the canvas context menu, the selection More menu, lasso
   options, tool options and the FormatBar compute an opaque background and `backdrop-filter: none` in light and dark
   (KNOWN_ISSUES "(U1, D4)"). The opacity comes from D4a's tokens; the shared popover and menu CSS is D4b's, so
   assert here and fix only your own modules.
8. **Canvas chrome map** (`inventory.md` §4): restyle only. No surface moves, no control is added or removed,
   `toolbar-rows.json` breakpoints and overflow are unchanged, the 8 pt undo/redo gap stays. Transform handles,
   selection outlines, the lasso path and text-box handles keep their geometry, hit areas and colours (token radius
   changes on them are accepted as chrome); nothing under `[data-paper]` changes.
9. **Accessibility:** icon on tile 5.88 / 8.88:1 and on hover 7.67 / 11.05:1, tile against the island 5.73 /
   7.57:1 (light / dark, D4a's contrast rows); focus rings 3:1 against islands; the `.hexInput` and other field
   boundaries 3:1; islands and menus legible under high contrast (2px HC border through `--glass-border`) and
   reduced transparency (`--glass-rt-bg`); reduced motion adds no motion; targets stay 44×44 pt; docking keeps
   `DockPopover` as the single-pointer and keyboard path (2.5.7); VoiceOver names and pressed states unchanged.
   Check 1366×1024, 1180×820, 1024×768, 820×1180, 507×1180 and 320×800.
10. **Evidence:** `D4_SHOTS=after-d4c` with `e2e/d4-shots.spec.ts` (read-only use) writes `.shots/D4/after-d4c/`.

## Owner steps

None. D4c changes no icon or glyph (iconography.md §0): the tile recolours existing glyphs through `currentColor`.
If any icon or glyph must change, stop and ask the coordinator; a real-size sheet goes to Kavin before D4c merges.

## Heavy-run budget

Two full CI runs, one before review and one after the fix round:
`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5912 -r "$PWD" -c 'timeout 2700 npm run ci'`.
While building: `check-changed.sh` (it runs `vitest related` for `primitives.test.tsx`); single-spec runs at
`--workers=2` under `nice -n 10` on `chromium-landscape` (`e2e/d4c-editor.spec.ts`, then `b3-toolbar`,
`editor-layout` and `b3s-anatomy` one at a time); the `@desktop` case on `chromium-desktop`; one single-spec run of
`e2e/d4c-editor.spec.ts --project=webkit-landscape` for Safari's rendering of the tile and islands.

## Seams with parallel and later tasks

- **D4b** runs at the same time on disjoint files: the shared `Overlays.module.css` menus are D4b's, the primitives
  the Library uses (`.iconBtn`, forms, segmented control) are D4c's. Neither part edits tokens.
- **Q1:** shares no file (`src/app/editor/hud/**` is excluded); its pre-approved hot-path fixes in `src/features/**`
  are TS, never CSS. **Q3, S1:** no shared file.
- **B3e:** while open it owns `src/app/editor/elements/**`; it follows components.md "D4 chrome" and D4d checks its
  popover after it merges.
- **Q2** must not run alongside (it remediates the same modules; Q2 R1, R3). **V1** Phase B baselines (V1
  Deliverable 4) wait for D4d (V1 R1). **D4d** re-measures geometry and contrast and owns the after set.
- Invariant D4 (ARCHITECTURE §9) is untouched: no model, storage or sync code changes.

## Tests

- `src/ui/primitives/primitives.test.tsx`: "[TOOL-1] ToolButton adds the solid-tile class only when selected" (the
  class and `aria-pressed="true"` together; an unselected or undefined `selected` gets neither).
- `e2e/d4c-editor.spec.ts` (`chromium-landscape` unless noted; dock the capsule the way `e2e/b3-toolbar.spec.ts`
  does):
  - "[TOOL-1] islands are 10px with 8px icon buttons in every dock position in light and dark".
  - "[TOOL-1] the active tool is a solid accent tile with the on-accent icon in light and dark" (fill, icon colour,
    hover fill, ink-bar ring, focus ring outside the tile).
  - "[TOOL-1] high contrast and reduced transparency keep the tile and islands legible" (drive both modes as
    `e2e/u1-a11y-and-shell.spec.ts` "[SET-1] supports theme modes…" does).
  - "[TOOL-2] pills, swatches, preset slots, the Focus puck and the page indicator stay round".
  - "[TOOL-3] the radial palette halo draws its hairline border".
  - "[TXT-1] the text format bar is an opaque 10px panel in light and dark".
  - "[SEL-1] selection bar, recolor palette, context menu and lasso options are opaque 10px panels".
  - "[PAGE-1] the page drawer and end card are 10px and the page indicator stays round".
  - "[TOOL-1] @desktop a hovered selected segment keeps its selected colours" (`chromium-desktop`).
  - "[GEST-1][TOOL-1] R10 holds with the capsule docked at each edge at 1180×820 and 820×1180"
    (`expectGeometryPass`).
  - "[APP-1] editor, tool options, format bar and selection bar pass axe WCAG 2.2 AA in light and dark at 1180×820
    and 820×1180" (`expectNoAxeViolations`).
- Green and unedited (unless named in the note): `b3-toolbar`, `b3-tools`, `b3s-anatomy`, `b3s-selection`,
  `editor-layout`, `b5-text` (frame shadow), U2's specs, `u1-a11y-and-shell` ([SET-1] RT and HC), `u1-geometry`;
  `src/design/cssVars.test.ts` passes unedited.

## Out of scope

Tokens and design docs (D4a); the Library, overlays and sync modules (D4b); `@layout` WebKit geometry, the after set,
the contrast re-check and emptying `KNOWN_UNDEFINED` (D4d); the full audit (Q2); baselines (V1 Deliverable 4); toolbar
layout, overflow or the 8 pt selection-menu gap (V1); icons (stop and ask); perf numbers (Q1).

## Acceptance checklist

- [ ] Islands, selection bar, recolor palette, FormatBar and the B4 drawer compute 10px; icon buttons 8px; the
      Deliverable 4 items stay round; every dock position checked in light and dark.
- [ ] The active tool shows the solid tile (fill, icon, hover, ink-bar ring) with `aria-pressed` unchanged; the HC
      border and the focus offset are in place; no other button gets the tile.
- [ ] Editor menus, tool options and the FormatBar are opaque with `backdrop-filter: none` in light and dark.
- [ ] `git grep` finds none of the Deliverable 5 old names under `src/app/editor`, `src/features` or `src/ui`.
- [ ] A hovered selected segment keeps its selected colours (`@desktop`).
- [ ] R10 and axe WCAG 2.2 AA pass at 1180×820 and 820×1180 in light and dark; targets 44×44 pt.
- [ ] `git diff --name-only` stays inside Allowed paths; the only TSX diff is the `toolSelected` hook; no icon,
      string, token or `toolbar-rows.json` change; both CI runs green; `.shots/D4/after-d4c/` captured.

## Hand-off extras

The note lists every changed selector (file, selector, old → new), each existing E2E assertion edited and why, the
`KNOWN_UNDEFINED` entries fixed, any wave-3 module restyled, and the path of `.shots/D4/after-d4c/`.

## Names used

`.island`, `.islandCompact`, `.islandVertical`, `.dockDropZone{,Left,Right}`, `.cornerBtn`, `.focusPuck`,
`.focusPuckDot` (`Toolbar.module.css`); `.iconBtn`, `.selected`, `.pill`, `.inkBar`, `.badgeDot`, new `.toolSelected`
(`Button.module.css`); `.segBtn`, `.segBtnActive` (`Forms.module.css`); `ToolButton` `selected`, `styles.selected`
(`ToolButton.tsx`); `.bar`, `.palette`, `.control`, `.swatchDot` (`SelectionActionBar.module.css`); `.radialPill`
(`CanvasContextMenu.module.css`); `.radialHalo`, `.hexInput` (`ToolsUi.module.css`); `.bar` (`FormatBar.module.css`);
`.handle::before` (`text.module.css`); `.drawer`, `.endCard`, `.indicatorPill`, `.returnPill` (B4 `Pages.module.css`);
`--accent-solid{,-hover}`, `--icon-on-accent`, `--glass-{bg,backdrop,border,hc-border,rt-bg}`, `--radius-{md,xl,2xl,
full}`, `--bg-{hover,pressed,surface,surface-elevated}`, `--border-control`, `--motion-snappy-{duration,ease}`,
`--z-popover`, `data-contrast` (`src/design/tokens.css`); `DockPopover`, `KNOWN_UNDEFINED`, `expectGeometryPass`,
`expectNoAxeViolations`, `D4_SHOTS`.

## Coordinator rulings

The rulings of 2026-12-08 for all four parts are in `D4a.md` § Coordinator rulings; they bind this part too.
