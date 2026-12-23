# C6b — the More menu uses its room, the selection bar fits at 320 pt, dashed arrows keep solid heads (hand-off note)

- **Task:** C6b (TASKS T14o, T14p, T14m), the coordinator's brief of 2026-12-10 10:33 UTC, with the 10:35 correction
  (add a kit static-import guard; none existed) and the 11:04 correction (the fullest More menus that can appear).
- **Branch:** `Kav-1n/c6b-menu-arrows`, from train 14's head `1590bcc3` (train 13 `c60d8fea` plus C6). Never pushed, no
  rebase, no merge. `Kav-1n/c6-fill-dash` stays at `ca8a127b`.
- **Builder:** Antigravity claude-opus (Orca worker). **Date:** 2026-12-10 (UTC).
- **Review range:** `1590bcc3..HEAD` (HEAD = this note's commit).

## 1. Outcome

- **T14o, the More menu.** More no longer has the menus' shared cap (`max-height: min(60vh, …)`,
  `src/ui/overlays/Overlays.module.css:150`, 492 pt on an 820 pt screen). It takes the whole room that `placeBeside`
  gives its anchor. The fullest menu that can appear (one Ballpoint line or polyline: Size, Arrowheads, Line style;
  551.5 pt) now shows every row at 1180×820, where 1590bcc3 cut it at 492 pt. The selection puts the bar where the e2e
  places it, at 820×1180 too. Where the room is still too short (320×800, a selection low on the screen, the keyboard
  up), More scrolls, and a fade of the menu's own surface colour covers each edge that hides rows (`data-fade`).
  Arrow keys, Home and End rove through every enabled row, and Tab reaches the size and style rows below them. The
  focused row scrolls clear of the fades. No other menu changes: the change is scoped to `.menuAnchor > .moreMenu`.
- **T14p, the bar at 320 pt.** The cause was the controls, not the placement. An ink selection shows 7 controls,
  320 pt in a row, and the bar's content room at 320 pt is 274 pt. On 1590bcc3 the bar's scroll width was 322 against
  a client width of 278, so More sat 44 pt past the bar's edge. Under the coordinator's ruling, `barOverflow`
  (barModel.ts) moves Add to Elements (the `saveElement` control; commit `0801caf4` calls it Save as Element) and then
  Duplicate, only while the rest do not fit, to a first group at the top of More. They keep their labels, icons and
  actions. At 320 pt only Add to Elements moves. With Increase Contrast (2 pt border) Duplicate moves too. From 366 pt
  nothing moves (from 368 pt with Increase Contrast). No control is below 44 pt, and roving skips the moved controls.
- **T14m, arrow heads.** A dashed or dotted arrow draws each head whole, as one contour from its tip to both barb ends.
  The shaft keeps its dashes or dots. `styledOutline` (dash.ts:689) is the one place that reads the head spans
  (`arrowKit()?.arrowHeadRanges(fit)`, only for a dashed or dotted polyline, `needsArrowKit`), so every renderer that
  draws a dashed outline agrees. Until the arrow kit loads, the heads draw dashed. When it lands, the tiles and
  cached paths that hold such an arrow redraw. Thumbnails wait for it, and the workers load it themselves. The saved
  bytes never change. A fold fix in `arc()` gives each barb end a round cap; before it, the cap had a notch.
- **Kit guard.** `scripts/catalogue-guards.test.ts`, describe `kit guard (C6b)`: the test fails when `src/ink/dash.ts`
  or `src/ink/shapes/arrow.ts` joins the static import closure of the library entry or of the editor route chunk. It
  was shown to fail first, once for each file (§6).

## 2. Commits (`1590bcc3..HEAD`)

| Commit | What |
| --- | --- |
| `0801caf4` | fix(ui): More menu takes the room it has, with edge fades; a narrow bar moves Save as Element and Duplicate into More (T14o, T14p) |
| `1c126cf5` | fix(ink): dashed and dotted arrows draw whole heads; folds get a round cap (T14m) |
| `025729ca` | test(guards): keep the dash and arrow geometry out of the library entry and the editor chunk |
| `a407f557` | chore: mark C6b code with `region C6b` blocks (comments only) |
| `10a5181c` | test(e2e): C6b menu room, 320 pt bar and solid arrow heads |
| `fac00bf0` | test(e2e): a dashed arrow keeps whole heads through Arrowheads toggles, Undo, Redo, a recolour and a move |
| `1f83fee7` | fix(ui): the More menu's edge fades take their z-index from a token (§7.5) |
| (this note) | docs(notes): C6b hand-off |

## 3. Files

**New:** `src/ink/dashHeads.ts` (`needsArrowKit`), `src/ink/dashHeads.test.ts`,
`src/engine/render/arrowHeadsLate.test.ts`, `e2e/c6b-menu-arrows.spec.ts`, this note.

**Changed** (all C6b code sits in `// region C6b` blocks, §9):

| File | Change |
| --- | --- |
| `src/app/editor/selection/barModel.ts` | `BAR_OVERFLOW_ORDER`, `barControlsWidth`, `barControlsRoom`, `barOverflow`, `verticalFade` |
| `src/app/editor/selection/SelectionActionBar.tsx` | computes `overflow` from the bar's controls and room, drops the moved controls from the bar and the roving keys, shows More when anything moved |
| `src/app/editor/selection/SelectionMoreMenu.tsx` | the `overflow` prop and its first group; `className={styles.moreMenu}`; `syncFade` (layout effect, scroll listener, ResizeObserver); `revealFocused` on focus |
| `src/app/editor/selection/SelectionActionBar.module.css` | `.menuAnchor > .moreMenu` lifts the cap; sticky fade bands, their z-index from a token |
| `src/app/editor/selection/hooks.ts` | `useBorderWidth` (the bar's border follows Increase Contrast) |
| `src/ink/dash.ts` | `vertexArcs` and `fitToSpine` (fit arc length → spine arc length), `strokeMarks(…, solid)`, `styledOutline` passes the head spans, the `arc()` fold rule |
| `src/ink/index.ts`, `src/ink/index.test.ts` | export `needsArrowKit` |
| `src/engine/render/path2dCache.ts` | `headFallbacks` marks paths traced before the arrow kit; `dropMarked` drops them when it lands |
| `src/engine/render/tiles.ts` | `redrawInk(needs)`; when the arrow kit lands, it redraws the tiles holding a `needsArrowKit` stroke |
| `src/features/audio/replay.ts` | `headFallbacks`: replay paths traced before the arrow kit are rebuilt once it is in |
| `src/features/templates/thumbnails.ts` | waits for both kits; a page drawn without a kit it needed is not cached (`sawPending`) |
| `src/features/templates/worker.ts` | loads the arrow kit itself; throws `Arrow kit unavailable` when a page needs it and it cannot load |
| `src/features/export/worker.ts` | awaits `loadArrowKit()` before it exports |
| `src/features/export/pdf/strokes.ts` | PDF and SVG outlines through `styledOutline` |
| Tests | `barModel.test.ts`, `SelectionActionBar.test.tsx`, `dash.test.ts`, `thumbnails.test.ts`, `replay.test.ts`, `centreline.test.ts`, `scripts/catalogue-guards.test.ts` |

Not touched: `src/ui/overlays/` (the More scope lives in the selection CSS), `placeSelectionBar.ts`, strings, icons,
`e2e/support/*`, KNOWN_ISSUES, IPAD_CHECKLIST, ADRs. No new dependency, string, icon or aria text.

## 4. T14o — the More menu

### 4.1 Measurements (WebKit, DPR 2; the probe seeds a dashed Fineliner rectangle at page (300, 260), 240×160, and a dotted Ballpoint arrow with both heads from (160, y) to (420, y))

Following the 11:04 correction, the two fullest menus that can appear are measured: (a) one Ballpoint line or
polyline: Size, Arrowheads, Line style; 6 rows in 3 groups plus the slot; 551.5 pt tall. (b) One closed Fineliner
shape: Size, Fill shape, Line style; 528.7 pt tall. "Room" is the anchor's inline `max-height` from `placeBeside`. The
1180×820 and 820×1180 rows at y = 480 match the base probe. The e2e seeds the arrow at y = 700 in portrait.

| Viewport | Menu | Room | 1590bcc3: cap → shown | 1590bcc3 scrolls? | Head: shown | Head scrolls? (`data-fade`) |
| --- | --- | --- | --- | --- | --- | --- |
| 1180×820 | (a) arrow, y 480 | 664.0 | 492 → **492.0** | yes, cut by the cap, no cue | **551.5** | no (`''`) |
| 1180×820 | (b) shape | 479.6 | 492 → 479.6 | yes, room-limited, no cue | 479.6 | yes (`bottom`) |
| 820×1180 | (a) arrow, y 480 | 435.6 | 708 → 435.6 | yes, no cue | 435.6 | yes (`bottom`) |
| 820×1180 | (a) arrow, y 700 (e2e) | 716.1 | 708 → 551.5 | no | 551.5 | no (`''`) |
| 820×1180 | (b) shape | 952.9 | 708 → 528.7 | no | 528.7 | no (`''`) |
| 320×800 | (a) arrow | 442.7 | 480 → 442.7 | yes, no cue | 442.7 (rows 607 with the moved row) | yes (`bottom`) |
| 320×800 | (b) shape | 516.2 | 480 → **480.0** | yes, no cue | 516.2 (rows 584) | yes (`bottom`) |
| 507×1180 | (a) arrow | 821.1 | 708 → 551.5 | no | 551.5 | no |
| 507×1180 | (b) shape | 785.9 | 708 → 528.7 | no | 528.7 | no |

At 1180×820 the fullest menu (a) gains 59.5 pt and shows its Line style row. On 1590bcc3 that row sat under the cap
(the fail-first test: the Solid radio's bottom 779.5 against the menu's 735.5). At 320×800 the shape menu gains 36 pt.
Every head row uses the full room.

### 4.2 Decisions

- **Scope.** `.menu` is shared by every ContextMenu (CanvasContextMenu, PageNavigator, the library menus), so
  `Overlays.module.css:150` stays as it is. More's ContextMenu gets `className={styles.moreMenu}`, and only
  `.menuAnchor > .moreMenu` sets `max-height: none; min-height: 0`. The anchor's inline `max-height` from
  `placeBeside` (the room on its side) then bounds it, because the menu is a flex column child of the anchor. Unit
  tests pin the class (`SelectionActionBar.test.tsx`) and the CSS rule (`barModel.test.ts`).
  `e2e/c6b-menu-arrows.spec.ts` verifies the uncapped rendered height.
- **The cue.** The swatch fade masks its scroller (`mask-image`). More is its own glass, with a border and a shadow,
  so a mask would fade them too. Instead, a sticky band of the menu's own surface colour, `var(--more-surface)` fading to
  transparent and `--space-6` (24 pt) high, sits on each edge that hides rows. `data-fade` is `top`, `bottom`,
  `both` or `''`, from `verticalFade` with 1 px of slack. The bands use tokens only, their z-index included
  (`calc(var(--z-canvas) + 1)`, one layer above the rows' positioned parts, as `boundaries.test.ts` requires). They
  have negative margins, so they add no height, and `pointer-events: none`, so taps pass through. The bands use
  `--glass-bg` by default and switch directly to `--glass-hc-bg` for either system or app Increase Contrast,
  just as the overlay menu does. The bands do not animate, so Reduce Motion has nothing to stop.
- **Focus and the 44 pt targets.** `scroll-padding-block: var(--space-6)` and `scrollIntoView({ block: 'nearest' })`
  on focus (`revealFocused`) keep a focused row clear of the bands. The e2e checks this for End, Home, ArrowDown and
  Tab into the Line style radios at 320×800. A band covers at most the outer 24 pt of a row that is scrolled partly
  out of view, and taps pass through it.
- **Keyboard.** ContextMenu (`ContextMenu.tsx:111-131`) roves with the arrows, Home and End over enabled menu items.
  The slot (Size, Arrowheads, Line style, Fill shape) is a sibling `role="group"` that Tab reaches. A disabled item
  ("Move to page…" in a one-page notebook) is skipped, as before. **VoiceOver is unverified** (no Mac or iPad). Every
  row stays in the DOM and in the accessibility tree; only the scroll position changes.

## 5. T14p — the selection bar at 320 pt

### 5.1 Measurements (WebKit; an ink selection: Cut, Copy, Duplicate, Recolor, Convert to text, Add to Elements, More)

| Width | 1590bcc3: bar width, scrollWidth / clientWidth | Head: bar width, scrollWidth / clientWidth | Head: controls on the bar |
| --- | --- | --- | --- |
| 320 | 280, **322 / 278** (More 44 pt past the bar's edge) | 280, 278 / 278 | 6 (Add to Elements in More) |
| 507 | 385.3, fits | 385.3, 383 / 383 | 7 |
| 820, 1180 | 385.3, fits | 385.3, 383 / 383 | 7 |

The cause was the controls, not the placement: `placeSelectionBar` already clamps the bar inside the window. The
compact bar (under 507 pt) has 44 pt controls with 2 pt gaps, so 7 controls take 320 pt, against
`min(460, 320 − 40) − 2 × (2 + 1) = 274` pt of room. Selections without Recolor or Convert to text (images only, text
only) have 5 controls or fewer and fit on 1590bcc3 too. From 366 pt every control fits the compact bar (from 368 pt
with Increase Contrast). At 507 pt the room is 450 pt against the full bar's 385.3 pt.

### 5.2 Decisions

- `barOverflow(controls, hasMore, room)` is pure. It moves `BAR_OVERFLOW_ORDER = ['saveElement', 'edit.duplicate']`
  in that order, each only when the bar shows it, until `barControlsWidth(count) ≤ room`. More counts once it shows.
  `barControlsRoom(vw, compact, border) = min(460, vw − 40) − 2 × ((compact ? 2 : 4) + border)`. Unit tests cover
  320, 507 and 1180 pt, every width from 300 to 520 pt, the order, and controls the bar does not show.
- `useBorderWidth` reads the bar's computed border width after each render, because Increase Contrast makes it 2 pt
  without resizing anything. With a 2 pt border the room is 272 pt, so Duplicate moves too.
- The moved controls are the first group of More, with the bar's own labels ("Add to Elements", "Duplicate"), icons
  (`sticker`, `layers`) and actions (`selection.saveAsElement`, `edit.duplicate`; neither reads `ctx.source`). The
  bar's roving keys drop them, so there is one tab stop and the arrows skip nothing visible. Move here keeps its
  single Cancel control.

## 6. T14m — arrow heads, and the kit guard

### 6.1 The head-span helper

- `styledOutline(stroke)` (dash.ts:689) is the one helper. For a dashed or dotted stroke for which `needsArrowKit`
  holds (dashHeads.ts: a non-solid polyline drawn with a tool that C6 dashes), it asks
  `arrowKit()?.arrowHeadRanges(fit)` for the head spans and passes them to `dashOutline(stroke, { solid })`. The spans
  are arc length along the fit. `strokeMarks` maps them onto the stroke's spine at the fit's corners (`vertexArcs`,
  `fitToSpine`) and merges them with the pattern through `withSolid`, so each head is one contour that ends exactly on
  its corners. A head-free fit or a null kit gives exactly the old outline (tested).
- Every path that draws a dashed outline goes through `styledOutline`: the wet layer (`pen.ts:152`, the snapped
  preview and the tip-handle adjust), the builder (`builder.ts:501`), `path2dCache.ts:167` (tiles, C2's PNG and the
  clipboard image), `scribbleFilter.ts:143`, audio replay, the thumbnails and their worker, and the export worker's
  PDF and SVG (`pdf/strokes.ts`).
- **The fold fix.** An arrow's centreline turns straight back at each barb end, so the join's two normals are exact
  opposites. `atan2(+0, −1)` turned the join's arc round the back of the fold and cut a notch into the cap (winding 0
  at all 6 probe points). `arc()` now turns a fold round its front (`φ = −π`). Solid strokes go through `arc()` too,
  so a solid arrow's barb ends lose the same notch. A mutant without the rule fails `dash.test.ts`.

### 6.2 Who gets the arrow kit, and where the redraw lives

| Consumer | How it gets the kit |
| --- | --- |
| Editor (`installs.ts`) | starts `loadArrowKit()` and `loadDashKit()` when the editor opens, never awaited (unchanged) |
| Tiles (`tiles.ts`) | if the kit is not in, `loadArrowKit().then(kit => kit && redrawInk(needsArrowKit))`: each tile holding a dashed or dotted polyline redraws its ink once, visible tiles first |
| Path cache (`path2dCache.ts`) | a path traced before the kit is marked (`headFallbacks`); when the kit lands the marked paths are dropped, so the redraw traces whole heads (C2's PNG and the clipboard image use this cache) |
| Audio replay (`replay.ts`) | marks such paths and rebuilds them on the next frame after the kit is in |
| Wet layer, builder, scribble filter | read `arrowKit()` on every call through `styledOutline` |
| Library thumbnails (main thread) | awaits both kits; a page drawn while a kit it needed was missing is not cached (`sawPending`) |
| Thumbnail worker (`templates/worker.ts`) | awaits `loadArrowKit()` itself; when a page needs it and it fails, throws `Arrow kit unavailable`, as C6 does for the dash kit, so the main thread draws instead |
| Export worker (`export/worker.ts`) | awaits `loadArrowKit()` before every export; PDF and SVG go through `styledOutline` in `pdf/strokes.ts` |

A failed arrow-kit import resolves to null (C3's loader). Dashes keep working, heads stay dashed, nothing shows an
error, and the next editor open retries. Toggling Arrowheads, Undo and Redo, a recolour and a move write a new stroke,
and the path cache traces it again (e2e, §7.4). The stored stroke stays a codec v1 polyline with its line style bits
(`dash.test.ts`, `dashHeads.test.ts` and the e2e).

### 6.3 The kit guard

`scripts/catalogue-guards.test.ts`, describe `kit guard (C6b)`, reuses `entryChains` with a `where` label:
`KIT_GEOMETRY = ['src/ink/dash.ts', 'src/ink/shapes/arrow.ts']` must not be in the static closure of `INITIAL_ROOTS`
(the library entry) or of `EDITOR_ROOTS = ['src/app/editor/index.tsx', 'src/app/editor/installs.ts']` (`compose.ts:413`
and `:151` import them dynamically). `import()` and type-only imports pass, and the export chunk (only
`src/workers/export.ts` reaches `pdf/strokes.ts`) may import `dash.ts`. A fourth test plants a static import in a
fixture and checks the reported chain. Fail-first, with a static import of each file added to `tiles.ts` in a
`/tmp` copy:

- `dash.ts`: `src/ink/dash.ts is in the editor chunk: src/app/editor/installs.ts -> src/app/editor/hud/HudOverlay.tsx
  -> src/engine/core/engine.ts -> src/engine/render/tiles.ts -> src/ink/dash.ts` (1 failed, 3 passed)
- `arrow.ts`: the same chain ending in `src/ink/shapes/arrow.ts` (1 failed, 3 passed)
- Restored: 4 passed. The library-entry test passed throughout, because `tiles.ts` is not in the library closure.

## 7. Checks run and results

### 7.1 While building

- `check-changed.sh -b 1590bcc3` passed three times (Prettier, ESLint, incremental `tsc` on the ink, worker, app and
  node projects; `vitest related` in the first run, `-V` with targeted Vitest lists after that).
- Targeted Vitest: `src/ink src/engine/render src/features/templates src/features/export src/features/audio
  scripts/catalogue-guards.test.ts` gave 80 files and 1,095 tests passed, 1 file and 1 test skipped.
- `NEN_FC_RUNS=1000 npx vitest run src/ink/dash.test.ts --maxWorkers=2`: 49 of 49 passed (70 s), fast-check
  properties at 1,000 runs.

### 7.2 Fail-first on a `/tmp` copy of 1590bcc3 (the spec copied in)

| Test | Project | Failure on 1590bcc3 |
| --- | --- | --- |
| [T14o] fullest menu | webkit-landscape | `Solid`: expected ≤ 735.5, received 779.53 (the Line style row is under the 492 pt cap) |
| [T14o] short window | webkit-slim | `data-fade`: expected `bottom`, received unset (no cue) |
| [T14p] bar at 320 | webkit-slim | bar `scrollWidth`: expected ≤ 279, received 322 |
| [T14m] whole heads | webkit-landscape | `arrow-dashed` barb ink: expected > 120, received 0 |

At 820×1180 the fullest menu fits on 1590bcc3 too (551.5 under the 708 pt cap), so that check passes there.

### 7.3 Mutants (each in a `/tmp` copy; every one fails a test)

| Mutant | Failing tests |
| --- | --- |
| 1. `styledOutline` drops the head spans | 7: three in `dash.test.ts`, `arrowHeadsLate.test.ts`, `replay.test.ts`, `thumbnails.test.ts` (worker), `centreline.test.ts` (PDF and SVG) |
| 2. No redraw when the arrow kit lands (`path2dCache`, `tiles`, `replay`) | 2: `arrowHeadsLate.test.ts`, `replay.test.ts` |
| 3. `arc()` without the fold rule | 1: `dash.test.ts` (the barb-end cap) |

### 7.4 E2E (`e2e/c6b-menu-arrows.spec.ts`, direct, port 5938, `--workers=2`)

Five tests: [T14o] fullest menu (webkit-landscape, webkit-portrait, chromium-landscape); [T14o] short window and
[T14p] bar (`@layout @slim-only`, webkit-slim); [T14m] whole heads with a cold reload, and [T14m] toggles, Undo,
Redo, recolour and move (chromium-landscape, webkit-landscape).

Every run below is one spec file on one project, run directly with `E2E_PORT=5938`, `--workers=2` and `nice -n 10`,
against one `npm run build:e2e` output. Root: "worktree" is this worktree at `fac00bf0`; `/tmp/c6b-head` and
`/tmp/c6b-v1` are worktrees of `fac00bf0`; `/tmp/c6b-fix` holds the tree of the fix commit (§2), built on its own.

| Spec | Project | Result | Root |
| --- | --- | --- | --- |
| `c6b-menu-arrows` | chromium-landscape | 3 passed (15.5 s) | worktree |
| `c6b-menu-arrows` | webkit-landscape | 3 passed (21.2 s) | worktree |
| `c6b-menu-arrows` | webkit-portrait | 1 passed, 2 skipped (`@slim-only`) (7.9 s) | worktree |
| `c6b-menu-arrows` | webkit-slim | 2 passed (7.3 s) | worktree |
| `c6b-menu-arrows` | webkit-slim | 2 passed (4.6 s) | `/tmp/c6b-fix` |
| `c6b-menu-arrows` | webkit-landscape | 3 passed (10.3 s) | `/tmp/c6b-fix` |
| `c6-fill-dash` | webkit-landscape / chromium-landscape | 2 passed, 3 skipped / 5 passed | worktree |
| `c3-arrows` | webkit-landscape / chromium-landscape | 6 passed / 6 passed | worktree |
| `b3s-anatomy` | webkit-landscape / chromium-landscape | 3 passed / 3 passed | worktree |
| `b3s-selection-fix` | webkit-landscape / chromium-landscape | 20 passed, 1 skipped / 21 passed | worktree |
| `b3s-selection` | webkit-landscape | 6 passed (rerun; see below) | `/tmp/c6b-head` |
| `b3s-selection` | chromium-landscape | 6 passed | worktree |
| `c2-selection-export` | webkit-landscape / chromium-landscape | 3 passed, 3 skipped / 6 passed | worktree / `/tmp/c6b-head` |
| `q2-a11y-audit` | webkit-landscape / chromium-landscape | 7 passed / 7 passed | `/tmp/c6b-head` |
| `b3e-elements` | webkit-landscape / chromium-landscape | 11 passed / 11 passed | `/tmp/c6b-head` |
| `u1-geometry` | webkit-landscape / chromium-landscape | 5 passed / 5 passed | `/tmp/c6b-head` |
| `d4d-geometry` | webkit-landscape / chromium-landscape | 8 passed / 8 passed | `/tmp/c6b-head` |
| `v1-layout` | webkit-landscape | 4 passed (44.6 s) | `/tmp/c6b-v1` |

- **`b3s-selection` on webkit-landscape, first run (12:05): 2 failed, 4 passed, not a product failure.** Both failures
  (the axe check in light and dark, `:99`, and "bar in viewport", `:111`) were `ENOENT …
  test-results/.playwright-artifacts-*/traces/…`. My queued V1 (ticket 282) had started in the same worktree at the
  same moment: it cleared `test-results/` under the direct run and itself stopped on "Found another Vite preview
  process for this project at http://localhost:5938/". I stopped the direct chain and ran every later direct spec
  from `/tmp` worktrees. The rerun passed 6 of 6.
- **`v1-layout` on webkit-slim and webkit-split** reports "No tests found": those projects run only `@layout` tests
  (`playwright.config.ts:178-193`), and no v1-layout test has the tag. On webkit-landscape its sweep sets each of
  `V1_SWEEP_WIDTHS` (`e2e/support/geometry.ts:857`) and 320, 507, 744, 1024, 1180 and 1366 pt, and its popover test
  runs at 320×800; 4 of 4 passed.
- The fix commit changes one CSS value to a token with the same computed value (§7.5), so the runs at `fac00bf0`
  stand for it; the c6b spec was run again at the fix to show it.

### 7.5 Direct checks at the end (`nice -n 10`, no queue)

At `fac00bf0`, in this worktree unless marked:

| Check | Result |
| --- | --- |
| `npm run typecheck` | 0 (11:59) |
| `npm run lint` | 0 (12:06) |
| `npm run format:check` | 0 |
| `npm run tokens:check` | 0, 320 of 320 checks passed |
| `npx vitest bench --run src/test/ink/ink.bench.ts --project "node*"`, once (12:04-12:05, load about 62 on 16 CPUs) | P-MOVE p95 against solid, cap 1.25×: dashed **1.004×** (0.0372 / 0.0370 ms), dotted **0.907×** (0.0336 / 0.0370 ms) |
| `npx vitest run --maxWorkers=2 src/ink src/engine src/app/editor src/ui src/features/templates src/features/export src/features/audio src/design` (from `/tmp/c6b-v1`, 12:13-12:17) | 185 files passed, **1 failed**, 1 skipped; 2,870 tests passed, 1 failed, 3 skipped |

**The one failure was mine, and the fix commit (`1f83fee7`) corrects it.** `src/app/editor/selection/boundaries.test.ts`
› "rulings 7, 12 and 15: styles" › "uses tokens for every z-index and colour" matches `/z-index:\s*-?\d/` and found
the fade bands' literal `z-index: 1` (`SelectionActionBar.module.css:269`). The bands need a z-index: the Line style
segments and the Fill switch are positioned (`src/ui/primitives/Forms.module.css`), so without one the top band would
paint under them. The fix writes `z-index: calc(var(--z-canvas) + 1)`, which computes to the same 1 (`--z-canvas: 0`,
`tokens.css:217`), in the form other modules already use (`calc(var(--z-popover) + 1)` in `Pages.module.css:127`,
`calc(var(--z-canvas-overlay) + 1)` in `Images.module.css:136`), and the comment above the rule says why. No pixel
changes, so the E2E, V1 and shots at `fac00bf0` stand; I still re-ran the c6b spec and took the after shots on it.

At the fix (`/tmp/c6b-fix`, a detached worktree whose tree, `0611193`, is the tree of `1f83fee7`):

| Check | Result |
| --- | --- |
| `npx vitest run src/app/editor/selection src/design --maxWorkers=2` | 14 files, 166 tests passed (`boundaries.test.ts` included) |
| `npm run tokens:check` | 320 of 320 passed |
| `npm run format:check`, `typecheck`, `lint` | 0, 0, 0 (12:21-12:25) |
| `npm run build:e2e` | 0; the c6b spec (§7.4) and the after shots (§8) ran on this build |

In this worktree after the fix commit, at `1f83fee7` (12:34): `check-changed.sh -b fac00bf0 -V` passed (two changed
files, the CSS file and this note, neither of them code: Prettier, then incremental `tsc` on the four projects), and
`npx vitest run src/app/editor/selection src/design --maxWorkers=2` passed 14 files and 166 tests.

### 7.6 Bundle (`node scripts/bundle-report.ts --base 1590bcc3`, `npm run check:bundle`)

Head build of 11:57 (`npm run build`, then the report). `npm run check:bundle` passed: initial 195.6 KB gz (budget
200), editor 248.4 KB gz (budget 250), precache 10.13 MB (budget 12). The report's delta line: `Initial JS gzip:
195.6 KB -> 195.6 KB (+0.01 KB real); editor: 247.6 -> 248.4 KB`; Lucide icons 61 → 61, none added.

| Measure | 1590bcc3 | Head | Delta | Cap |
| --- | --- | --- | --- | --- |
| Library entry (initial JS) | 200,312 B gz (195.6 KB) | 200,311 B gz (195.6 KB) | −1 B summed; +0.01 KB by the report's real figure | +0.2 KB |
| Editor route chunks | 253,644 B gz (247.7 KB) | 254,333 B gz (248.4 KB) | **+689 B (+0.67 KB)** | +1.0 KB |
| Precache | 10.09 MB, 393 files | 10.13 MB, 395 files | +2 files (the two worker arrow chunks) | 12 MB budget |

The library entry's raw bytes are unchanged; its gzip moves by a few bytes because the hashed names of the lazy
chunks it references changed. Chunks (raw / gzip bytes, from the report):

| Chunk | 1590bcc3 | Head | Gzip delta |
| --- | --- | --- | --- |
| `installs` (editor) | 209,673 / 64,051 | 211,534 / 64,633 | +582 |
| `ink` (editor) | 83,026 / 31,845 | 83,122 / 31,884 | +39 |
| `touchDetails` (editor) | 196,236 / 65,995 | 196,401 / 66,050 | +55 |
| `thumbnails` (editor) | 14,059 / 5,465 | 14,169 / 5,504 | +39 |
| Dash kit, main (`dash-*`, lazy) | 8,955 / 3,712 | 9,535 / 3,956 | +244 |
| Arrow kit, main (`arrow-*`, lazy) | 9,589 / 3,902 | 9,589 / 3,880 | −22 (raw unchanged) |
| `replay` (lazy) | 9,573 / 3,833 | 9,699 / 3,861 | +28 |
| Thumbnail worker entry (`thumbs-*`) | 49,539 / 18,999 | 60,063 / 22,876 | +3,877 |
| Thumbnail worker dash kit | 9,093 / 3,700 | 9,681 / 3,955 | +255 |
| Thumbnail worker arrow kit | none | 9,591 / 3,876 | new |
| Export worker entry (`export-*`) | 1,423,715 / 624,694 | 1,435,000 / 628,986 | +4,292 |
| Export worker arrow kit | none | 9,586 / 3,870 | new |

The worker entries grow more than the arrow code they call, because each worker imports `@/ink`, whose barrel
re-exports `./shapes`. That puts `src/ink/shapes/index.ts` (the shape recognizer) in each worker entry's static graph.
On 1590bcc3 nothing in a worker used it, so tree-shaking dropped it. Now each worker's arrow chunk imports seven
bindings that `arrow.ts` needs (`recognizeShape`, `shapeVertices`, `snapAngle`, `SHAPE_CONFIG`, `isValidShape`,
`MAX_ABS_POSITION`, `SHAPE_KIND`), and Rollup keeps that code in the entry, not the lazy chunk: `arrow-CLFXYiZI.js`
imports seven names from `./thumbs-B1NOYC1G.js`, and `arrow-BircGh1p.js` from `./export-DkTXoFDX.js`. The main
build takes them from the shared `ink` chunk, so the editor does not pay this. Worker chunks have no budget, and the
export worker loads the arrow kit for every export anyway. Follow-up in §10.

### 7.7 V1 and the queued gate (ticket 282)

**V1.** Ticket 282 began with V1 on webkit-landscape at 12:05 and exited 1 before running a test: its Vite preview
found my direct chain's preview on port 5938 in the same worktree (§7.4). I queued a V1 rerun (ticket 286, 12:08).
Under the coordinator's ruling I ran V1 directly instead, from `/tmp/c6b-v1` (a worktree of `fac00bf0`; its
`node_modules`, `public/models` and `public/ort` linked from this worktree with `cp -al`; its own `npm run build:e2e`):

```bash
E2E_PORT=5938 nice -n 10 dbus-run-session -- timeout 1500 npx playwright test e2e/v1-visual-baselines.spec.ts --project=webkit-landscape --workers=2
```

12:19:31-12:20:19: **13 passed, 2 skipped** (46.3 s). No diff, so no baseline PNG changes, and none is committed. I
withdrew ticket 286. The reviewer runs V1 on the other three WebKit projects, and train 14's CI runs everything.

**Gate.** `ci-slot.sh -p 5937` at `fac00bf0`, 12:05-12:32 (log
`~/.local/state/NotEnoughNotes/ci-logs/c6-fill-dash-20261210-115659.log`):

| Step | Result |
| --- | --- |
| `npm run format:check` | 0 |
| `npm run lint` | 0 |
| `npm run typecheck` | 0, all 4 TypeScript projects |
| `npm run tokens:check` | 0, 320 of 320 checks passed |
| `npm run test:coverage` (from 12:13:40, 1,147.8 s) | 1: 431 files passed, **1 failed**, 1 skipped (433); 5,805 tests passed, 1 failed, 2 expected fail, 3 skipped (5,811). The failure is the `boundaries.test.ts` z-index check of §7.5, which `1f83fee7` fixes |
| `npm run build`, `check:dist`, `check:bundle` | 0. check:dist: 410 files, CSP verified in the four HTML pages. check:bundle: initial 195.6 KB ≤ 200.0, editor 248.4 KB ≤ 250.0, precache 10.13 MB ≤ 12.00 (395 files) |
| `npm run check:deps` | 0: 597 packages verified, 105 runtime; licence notices match for 35 direct production dependencies |
| `npm run audit` | 0: the production gate (`npm audit --audit-level=high --omit=dev`) found 0 vulnerabilities. The informational full audit lists 4 moderate advisories in dev dependencies (glob and minimatch, through workbox-build); C6b changes neither `package.json` nor `package-lock.json` |

**No coverage figures.** When a test fails, Vitest 5.1.2 writes no coverage report and checks no thresholds
(`coverage.reportOnFailure` defaults to false, and `vitest.config.ts` does not set it), so this run printed no coverage
table. A second queued run at `1f83fee7` could not finish by 13:30: at 12:33 both slots were busy (c2b-text-canvas and
t14-lazy), with tickets 285 and 287 in line. The fix changes only CSS, which the thresholds (`src/**/*.ts`, `*.tsx`)
do not measure. Train 14's CI measures coverage at the train SHA.

## 8. Screenshots and the owner sheet

All shots are full-viewport WebKit at deviceScaleFactor 2 (2360×1640, 1640×2360 or 640×1600 px). A temporary spec that
lived only under `/tmp` (never committed) took them in one run on `--project=webkit-landscape`, setting each test's
viewport. The after shots come from `/tmp/c6b-fix` (the fix commit's tree, its own `npm run build:e2e`). The before
shots come from `/tmp/c6b-base` (1590bcc3), with the same seeded page, selection and viewport. Every file is under
200 KB (the largest is 169 KB), and I looked at each one.

In `.shots/C6b/`:

| File | What it shows |
| --- | --- |
| `webkit-landscape-more-menu-1180-light.png`, `-dark.png` | 1180×820, the fullest menu (one dotted Ballpoint arrow): every row down to the Line style choices; no fade, because it fits |
| `webkit-landscape-more-menu-high-contrast-more-light.png` | the same with `data-contrast="more"` |
| `webkit-portrait-more-menu-820-light.png`, `-dark.png` | 820×1180, the arrow at y = 700: every row shows |
| `webkit-slim-more-scroll-bottom-fade-320-light.png`, `-dark.png` | 320×800: More is taller than its room, and its bottom edge fades |
| `webkit-slim-more-scroll-top-fade-320-light.png` | the same after focus moves to the Dotted radio: the menu has scrolled, and its top edge fades |
| `webkit-slim-bar-320-light.png`, `-dark.png` | 320 pt, an ink selection: six controls, More included, fit inside the bar |
| `webkit-slim-bar-more-top-320-light.png` | the same with More open: Add to Elements is its first row |
| `webkit-slim-bar-320-high-contrast-more-light.png` | 320 pt with Increase Contrast: Duplicate moves too, and five controls fit (the bar's scrollWidth 232 = clientWidth 232) |
| `webkit-slim-bar-more-top-320-high-contrast-more-light.png` | the same with More open: Add to Elements, then Duplicate |
| `webkit-landscape-arrows-dashed-dotted-light.png`, `-dark.png` | four arrows with both heads (Ballpoint dashed and dotted in blue, Fineliner dashed and dotted in black): solid heads, dashed and dotted shafts |

**"The bar at 320 pt with each selection kind that overflowed."** The bar's controls depend only on whether the
selection holds ink (`snap.hasInk`, `SelectionActionBar.tsx:135-141`). Every selection with ink, alone or mixed with
images or text boxes, shows the same seven controls, and only those overflowed on 1590bcc3. A selection without ink
shows at most Cut, Copy, Duplicate and More, which fit. So the ink selection above stands for every kind that
overflowed, and the Increase Contrast pair shows the second step (Duplicate).

**Owner sheet:** `.shots/C6b/sheet/` holds `before-01.png` to `after-03.png` and `sheet.json` (3 pairs): 01 the
fullest More menu at 1180×820; 02 the bar at 320×800; 03 the dashed and dotted arrows at 1180×820. Before is
1590bcc3, after is the fix commit's tree, with the same state and viewport. Each image is under 400 KB (the largest is
144 KB). The after images are copies of the matching light shots above. `.shots` is not committed.

## 9. Region markers

C6b code is in `// region C6b` blocks (`/* region C6b */` in the CSS): barModel.ts, hooks.ts, SelectionMoreMenu.tsx
(five blocks), SelectionActionBar.tsx, the CSS, dash.ts (around `vertexArcs` and `fitToSpine`, and `strokeMarks`), and
nested inside the existing C6 regions of path2dCache.ts, tiles.ts, replay.ts, thumbnails.ts, templates/worker.ts,
index.ts and index.test.ts. Every existing marker is where it was. One-line edits to existing lines are not wrapped,
because a block around one changed line would split the existing code: import lists, the `dashOutline` →
`styledOutline` swap in `pdf/strokes.ts`, the `else if` branches that mark fallbacks, the JSX attributes `onFocus` and
`className`, the `overflow` parameter and its destructuring, the B3e `!moved.has('saveElement')` guards, and the
`Promise.all` in thumbnails.ts.

## 10. Open issues and follow-ups

1. **VoiceOver is unverified** (no Mac or iPad). Every More row stays in the accessibility tree; S3-C6b-3 checks it.
2. **The editor route chunks are at 248.4 of 250 KB gz** after C6b's +0.67 KB, so 1.6 KB is left for train 14.
3. **Worker entries:** thumbnail worker +3,877 B gz, export worker +4,292 B gz, from the recognizer being kept in each
   worker entry (§7.6). Follow-up, outside C6b's scope: move `arrowHeadRanges` and the head parsing it needs out of
   `shapes/arrow.ts` into a module that does not import `shapes/index.ts`, or add a worker chunk rule in
   `vite.config.ts` that keeps `src/ink/shapes/` in the arrow chunk.
4. **A failed arrow-kit load** leaves the heads dashed (C6's look) until the next editor open retries; nothing shows
   an error, and the saved bytes do not change. The thumbnail worker then hands the page to the main thread.
5. **Coverage figures for C6b are not measured.** The gate's `test:coverage` ran every test (one failure, fixed in
   `1f83fee7`) but wrote no report because a test failed (§7.7). Train 14's CI measures coverage at the train SHA.
6. The H1 rows in §11 are for the coordinator to copy into `docs/IPAD_CHECKLIST.md`. The KNOWN_ISSUES entries for
   the dashed heads and the menu cap are the coordinator's (added on train 14, moved to Resolved when C6b merges).

## 11. H1 rows (Session 3, owner on a real iPad; C6b claims no result)

| ID | Steps | Expected |
| --- | --- | --- |
| S3-C6b-1 | Landscape and portrait: draw a line with the Ballpoint, add both arrowheads, select it, open More. Then a closed Fineliner shape. Try near the top and the bottom of the screen. | Every row (Size, Arrowheads or Fill shape, Line style) shows without scrolling whenever the screen has the room; otherwise the menu scrolls and the edge hiding rows fades. |
| S3-C6b-2 | Split View at 320 pt: select handwriting. Open More with finger and Pencil, then with Increase Contrast on. | Every bar control is fully on screen; Add to Elements (and Duplicate with Increase Contrast) is at the top of More and works. |
| S3-C6b-3 | VoiceOver on: open More on a selected arrow at 320 pt and swipe through every row and the Line style radios. | VoiceOver reads every row and the list scrolls to each one; nothing hides under the fade. |
| S3-C6b-4 | Draw a dashed and a dotted arrow (Shapes popover). Close the app, reopen it from the Home Screen and in a Safari tab, offline once after an online visit. Check the library thumbnail and a PDF export. | Both heads are solid; the shafts stay dashed and dotted; the thumbnail and the PDF match the page. |

## 12. Owner retest steps

Finger and Pencil, once in the Home Screen app and once in a Safari tab:

1. Landscape: select one Ballpoint arrow (both heads) and open More. Every row shows, down to Line style, with no
   scrolling. Do the same with a dashed rectangle drawn with the Fineliner.
2. Portrait: the same, with the arrow in the lower half of the page.
3. Split View at 320 pt: select handwriting. The bar fits, and Add to Elements is the first row of More and adds the
   selection to Elements. Open More on an arrow: the bottom edge fades, and scrolling shows the top edge fading.
4. Turn on Increase Contrast and repeat 3. Duplicate also moves to More, and the fades match the menu's surface.
5. Turn on Reduce Motion and open More. Nothing animates differently.
6. With a keyboard, open More and use the arrows, Home, End and Tab. Each focused row scrolls clear of the fades.
7. Draw a dashed and a dotted arrow, close the app, reopen it cold: the heads are solid within a moment of the page
   appearing. Toggle a head off and on in More, undo, redo, recolour and move the arrow: the heads stay solid.

## 13. Fix round, 2026-12-22

Reviewed the interrupted commit `4f93b9dd` against all three findings in
`Kav-1n/c6b-review:docs/notes/C6b-review.md`.

1. **Minor 1, padding strip.** The sticky bands now offset the 6 pt menu padding. Their paired margins cancel
   the band height and the flex gap, preserving row positions. The earlier fail-first run recorded in
   `4f93b9dd` measured a 5.98 px gap on `51dc0558`. The new WebKit slim test paints the bands to measure
   both edges at the start, middle and end of scrolling and checks the first and last focus rings.
2. **Nit 2, worker size.** Deferred as the review's optional follow-up (§10.3). Extracting the head parser
   would also require changing how workers obtain head ranges through the lazy arrow kit. That exceeds this
   small CSS fix. Prefer the pure parser extraction over custom chunk rules in a separate change.
3. **Nit 3, coverage wording.** Withdrawn at re-check 1. The first review overlooked the CSS assertion
   in `barModel.test.ts`. Section 4.2 now names both unit tests and the rendered height check.

**Verification on 4f93b9dd** (only this note changed afterwards). Minor 1 passed on WebKit slim, including
both focus rings. No additional production or test changes were needed.

- `npm run format:check`, `npm run typecheck` (four projects) and `npm run lint` passed.
- `npx vitest run --maxWorkers=2` on the ten test files changed since `1590bcc3` passed 204/204.
- Queued `npm run build` and `npm run build:e2e` passed. Vite warned about mixed static and dynamic
  imports of dash and template operations, plus large production chunks. `npm run check:bundle` passed
  with library 195.6 KB gz, editor **248.4 / 250 KB gz**, precache 10.13 MB. Budgets unchanged.
- Queued `E2E_PORT=4971 npx playwright test e2e/{c6b-menu-arrows,c3-arrows,c6-fill-dash}.spec.ts --workers=2 --reporter=list`
  with no project filter. 35 passed, 10 skipped, zero failures. This covers the menu height, edge fades,
  More at 320 pt and whole heads on dashed and dotted arrows. The screenshots in §8 predate this fix.
