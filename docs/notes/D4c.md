# D4c — D4 apply part C: editor chrome, toolbar and primitives

- **Branch:** `Kav-1n/d4c-editor` (base `9a13438`, `Kav-1n/d4a-tokens` post-CP-19)
- **Date:** 2026-12-09 (UTC)
- **Builder:** Antigravity (Gemini 4 Neon)
- **Reviewer:** Claude Opus 5.5 (`docs/notes/D4c-review.md`)
- **Status:** Complete (Fix round 1 ready for re-check)

## Outcome

Applied direction 3 ("Tldraw Ink", lavender accent) across the editor chrome, floating bars, and shared
primitives:
- Crisp `10px` (`--radius-xl`) toolbar islands, dock drop zones, selection action bar, recolor palette, text
  FormatBar, and in-note FindBar (while vertical rails, page drawer, end card, and player bar take `10px`
  from D4a tokens).
- `8px` (`--radius-md`) icon buttons globally (`.iconBtn`) and on module-local icon-only buttons
  (`SelectionActionBar` `.control`, `Audio` `.iconBtn`, `Status` `.syncIconBtn`), with transparent rest,
  `--bg-hover` on hover, `--bg-pressed` on press, and `44×44 pt` targets preserved.
- Solid lavender active tool tile (`.toolSelected`) on `ToolButton` when `selected === true && tile`, with
  `--accent-solid` fill, `--icon-on-accent` icon, `--accent-solid-hover` hover/active fill, `1.5px`
  `--icon-on-accent` ring on `.inkBar` and `.badgeDot`, and `2px solid var(--glass-hc-border)` in high
  contrast. Pressed non-tool toggles (`Record`, `Page navigator`, `Focus`, `IconButton`) and U2 preset slots
  keep their existing styles (Ruling 6).
- Pills, swatches, preset slots, Focus puck, page indicator, return pill, recording pill, radial halo/slots,
  `.radialPill`, switches, and chips stay `--radius-full`.
- Fixed all 15 D4c `KNOWN_UNDEFINED` CSS custom properties across 5 modules (`ToolsUi.module.css`,
  `FormatBar.module.css`, `text.module.css`, `ZoomBoxPane.module.css`, `Audio.module.css`), fixed
  `.radialHalo` hairline border and `.hexInput` `--border-control` (WCAG 1.4.11), fixed the
  `ColorPicker.tsx:321` custom colour square gradient bug, fixed `SegmentedControl` selected-hover colour
  (`Forms.module.css`), and updated the stale dark preset ring comment in `Toolbar.module.css`.
- Added unit test `[TOOL-1] ToolButton adds the solid-tile class only when selected` in
  `src/ui/primitives/primitives.test.tsx` and the E2E suite `e2e/d4c-editor.spec.ts`.

## Commits & Files Changed (Initial Build, `9a13438..fbe65d6`)

All 17 files are strictly inside D4c's Allowed paths and coordinator TSX rulings:
- `5ffab00` — `style(ui): square icon buttons, add ToolButton solid active tile, and fix SegmentedControl hover`
  - `src/ui/primitives/Button.module.css`, `src/ui/primitives/ToolButton.tsx`,
    `src/ui/primitives/Forms.module.css`, `src/ui/primitives/primitives.test.tsx`,
    `src/ui/status/Status.module.css`
- `5e6940d` — `style(editor): apply D4 10px islands and bars and update dark preset ring comment`
  - `src/ui/toolbar/Toolbar.module.css`, `src/app/editor/selection/SelectionActionBar.module.css`,
    `src/features/text/ui/FormatBar.module.css`, `src/features/search/ui/FindBar.module.css`
- `a523b57` — `fix(editor): resolve undefined CSS vars and custom ColorPicker square gradient`
  - `src/app/editor/tools/ui/ToolsUi.module.css`, `src/app/editor/tools/ui/ColorPicker.tsx`,
    `src/app/editor/inkExtras/ZoomBoxPane.module.css`, `src/features/text/text.module.css`,
    `src/features/audio/ui/Audio.module.css`
- `84badf8` — `test(e2e): add d4c-editor chrome, solid tile, opaque panels, and a11y suite`
  - `e2e/d4c-editor.spec.ts`
- `dc1239b` — `test(e2e): wait for radialBloom animation to settle before reading radial boundingBox`
  - `e2e/b3-toolbar.spec.ts`
- `fbe65d6` — `docs(notes): add D4c hand-off note`
  - `docs/notes/D4c.md`

## Changed Selectors (Initial Build: 39 Selectors Across 11 CSS Modules)

| File | Selector | Old → New |
|---|---|---|
| `Button.module.css` | `.iconBtn` | `border-radius: var(--radius-full)` → `var(--radius-md)` |
| `Button.module.css` | `.iconBtn:active:not(...)` | added `background: var(--bg-pressed)` |
| `Button.module.css` | `.toolSelected` | *(new)* `--accent-solid` bg, `--icon-on-accent` color, transparent border |
| `Button.module.css` | `.toolSelected:hover / :active` | *(new)* `--accent-solid-hover` bg, `--icon-on-accent` color |
| `Button.module.css` | `.toolSelected .inkBar, .badgeDot` | *(new)* `box-shadow: 0 0 0 1.5px var(--icon-on-accent)` |
| `Button.module.css` | HC media & `[data-contrast]` | added `.toolSelected` (`2px solid var(--glass-hc-border)`) |
| `Forms.module.css` | `.segBtn:hover:not(:disabled)` | → `.segBtn:not(.segBtnActive):hover:not(:disabled)` |
| `Toolbar.module.css` | `.island` | `border-radius: var(--radius-full)` → `var(--radius-xl)` |
| `Toolbar.module.css` | `.dockDropZone` | `border-radius: var(--radius-full)` → `var(--radius-xl)` |
| `Status.module.css` | `.syncIconBtn` | `border-radius: var(--radius-full)` → `var(--radius-md)` |
| `SelectionActionBar.module.css` | `.bar`, `.palette` | `border-radius: var(--radius-full)` → `var(--radius-xl)` |
| `SelectionActionBar.module.css` | `.control` | `border-radius: var(--radius-full)` → `var(--radius-md)` |
| `SelectionActionBar.module.css` | `.control:active:not(...)` | added `background: var(--bg-pressed)` |
| `ToolsUi.module.css` | `.sectionTitle`, `.caption`, `.previewHalf*`, `.radialHub`, `.puckCornerBtn` | `--text-xs` → `--text-caption-size` |
| `ToolsUi.module.css` | `.colorSquareThumb`, `.quickWidthBtn`, `.radialSlot`, `.radialHub`, `.puckCornerBtn`, `.pipetteBanner` | `--surface-elevated` → `--bg-surface-elevated` |
| `ToolsUi.module.css` | `.hexInput` | `--border-subtle` → `--border-control`, `--surface-elevated` → `--bg-surface-elevated`, `--font-mono` → `--font-ui` + `tabular-nums`, `--text-sm` → `--text-footnote-size` |
| `ToolsUi.module.css` | `.quickWidthBtn[aria-pressed='true']`, `.puckCornerBtn[aria-checked='true']` | `--accent-soft` → `--accent-subtle` |
| `ToolsUi.module.css` | `.strokePreview` | `--surface-canvas` → `--bg-surface` |
| `ToolsUi.module.css` | `.rowLabel`, `.presetRowName`, `.dangerBtn`, `.pipetteBanner` | `--text-sm` → `--text-footnote-size` |
| `ToolsUi.module.css` | `.radialHalo` | `--glass-blur` → `var(--glass-backdrop)` + `-webkit-`, `border: 1px solid var(--glass-border)` → `var(--glass-border)`, `--duration-snappy`/`--ease-snappy` → `--motion-snappy-duration`/`--motion-snappy-ease` |
| `ToolsUi.module.css` | RT `.radialHalo` | `--surface-elevated` → `--glass-rt-bg` + `-webkit-backdrop-filter: none` |
| `ToolsUi.module.css` | `.pipetteBanner` | `--z-overlay` → `--z-popover` |
| `ZoomBoxPane.module.css` | `.pane` | `z-index: var(--z-base, 1)` → `1` |
| `FormatBar.module.css` | `.bar` | `--surface-glass`/`--surface-raised` → `--glass-bg`, added `--glass-backdrop`, `--glass-border`, `--radius-xl`, `--shadow-glass` |
| `text.module.css` | `.handle::before` | `--surface-raised` → `--bg-surface-elevated` |
| `Audio.module.css` | `.iconBtn` | `border-radius: var(--radius-full)` → `var(--radius-md)` |
| `Audio.module.css` | `.strokeTick` | `var(--accent-highlight, var(--accent-brand))` → `var(--accent-brand)` |
| `FindBar.module.css` | `.bar` | `border-radius: var(--radius-full)` → `var(--radius-xl)` |

## `KNOWN_UNDEFINED` Entries Fixed (15 CSS Names + 1 TSX Inline Bug)

All 15 D4c CSS entries in `src/design/cssVars.test.ts` (left unedited; test passes) are resolved:
- `src/app/editor/tools/ui/ToolsUi.module.css` (10): `--surface-elevated`, `--accent-soft`,
  `--surface-canvas`, `--text-xs`, `--text-sm`, `--font-mono`, `--glass-blur`, `--duration-snappy`,
  `--ease-snappy`, `--z-overlay`
- `src/features/text/ui/FormatBar.module.css` (2): `--surface-glass`, `--surface-raised`
- `src/features/text/text.module.css` (1): `--surface-raised`
- `src/app/editor/inkExtras/ZoomBoxPane.module.css` (1): `--z-base`
- `src/features/audio/ui/Audio.module.css` (1): `--accent-highlight` (kept runtime variable
  `var(--nen-audio-banner-top, 0px)`)

Acceptance grep across `src/app/editor`, `src/features`, and `src/ui` CSS prints nothing.
Left untouched per coordinator ruling: `src/features/audio/replay.ts` (names `--accent-highlight` only in
comments at `:644` and `:728`) and `src/features/audio/replay.test.ts:180` (`setProperty`).

### ColorPicker Square Before/After Findings
- **Before (`9a13438`, `colorsquare-before-{light,dark}.png`):** computed `background-image` was `none` in
  both themes because `var(--surface-canvas)` was undefined with no fallback, causing the browser to drop the
  entire inline `background` declaration. The square rendered completely blank, and the thumb's border was
  void in both themes (`--surface-elevated` was undefined everywhere).
- **After (`a523b57`, `colorsquare-after-{light,dark}.png`):** computed `background-image` is
  `linear-gradient(to top, rgb(11, 11, 11), rgba(0, 0, 0, 0)), linear-gradient(to right, rgb(232, 232, 232),
  rgb(147, 113, 255))` in both themes, matching `handleSquarePointer`'s OKLCH endpoints at the left edge.

## Wave-3 Modules Restyled & Audited

- **Restyled:** `ZoomBoxPane.module.css` (B3x), `Audio.module.css` (B8), `FindBar.module.css` (B10), and
  `ElementsPopover.module.css` (B3e, Fix round 1 Nit 17).
- **Audited (already D4-compliant via tokens):** `Pages.module.css` (B4), `Images.module.css` (B6),
  `PdfHost.module.css` & `PdfOverlay.module.css` (B7), `ExportSheet.module.css` (B7),
  `ConvertSheet.module.css` & `RecognitionCard.module.css` (B10), `TapeOptionsPanel.module.css` (B3x).

## Existing E2E Assertions Edited (Ruling 12)

- `e2e/b3-toolbar.spec.ts:401–406` (`dc1239b`, updated in `1d478b3`): added `await settleTransitions(page);`
  and `await waitForAnimations(page);` after `await expect(radial).toBeVisible({ timeout: 2000 });`, and read
  the box of the halo (`radial.locator('xpath=..')`) instead of the inner `inset: 0` menu (coordinator ruling
  for Issue 3; all numbers and ±1 tolerances kept unchanged).
  - **Reason:** Fixing undefined `--duration-snappy`/`--ease-snappy` → `--motion-snappy-duration`/
    `--motion-snappy-ease` in `ToolsUi.module.css` enabled the `348ms` `radialBloom` animation (which
    previously did not run because its duration and easing were undefined), and the new 1 px hairline border
    on `.radialHalo` insets the inner menu by 1 px (2 px under high contrast).

## Bundle Budgets (vs. Base `9a13438`)

| Metric | Base `9a13438` | D4c (`0391ccd`) | Delta vs Base | Limit | Status |
|---|---:|---:|---:|---:|---|
| Initial JS (library entry, gzip) | `192.8 KB` | `192.8 KB` | `+0.0 KB` | `<= 200.0 KB` (`<= +1.0 KB` P1) | PASS |
| Editor chunk JS (gzip) | `223.3 KB` | `223.4 KB` | `+0.1 KB` | `<= 250.0 KB` | PASS |
| Precache raw total (383 files) | `9.89 MB` | `9.89 MB` | `+0.00 MB` | `<= 12.00 MB` | PASS |

## Review Items & `KNOWN_ISSUES` Dispositions (File Not Edited)

- **D4a review Issue 7 (`Toolbar.module.css:514`):** Comment rewritten; idle preset ring kept at
  `--glass-rt-border` (`#32323c` on `#202025`, `1.28:1`) for Q2 to decide.
- **D4a review Issue 6 second half (`Button.module.css`, `Forms.module.css`) & light TagChip count
  (`Indicators.module.css`, `4.43:1`):** Left untouched for Q2.
- **D4a review Nit 12 (`scripts/icon-sheet.ts`):** Out of scope (TS outside D4c's TSX ruling).
- **(U1, D4c) SegmentedControl selected hover:** Fixed in `Forms.module.css`, guarded on `chromium-desktop`.
- **(B3, D4c) `.hexInput` border & custom colour square gradient:** Fixed and guarded (narrower follow-up
  for Issue 10 pick model below).
- **(U1, D4) Glass menu bleed-through:** Asserted opaque (`backdrop-filter: none`, `--glass-bg`) across all
  six panels (editor More menu, Pen options popover, canvas context menu, selection More menu, lasso options,
  and FormatBar) in light and dark in `e2e/d4c-editor.spec.ts`.
- **(B3s/B3/U2/G1, D4c) Six lines left unchanged:** Lasso Done button, lasso active dot, `aria-expanded` on
  tool buttons, 12 px badge cap / 375 pt truncation / 320 pt More sheet, cramped Pen options (also at 1180),
  and Obsidian ink dot (better on the Pen tile, unchanged on the Focus puck).

## Queued CI Gate (Initial Build, `dc1239b`, Ticket 17)

Log: `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/d4c-editor-20261209-071203.log` (exit 0, 52m53s):
All 11 pre-E2E stages passed (`format:check`, `lint`, `typecheck` 4/4, `tokens:check` 320/320, `test:coverage`
368 files / 4360 tests, `build`, `check:dist` 387 files, `check:bundle`, `check:deps` 597 packages, `audit`
0 vulnerabilities, `build:e2e`) plus `chromium-landscape` Playwright (`327 passed, 16 skipped, 0 failed`,
15.2m).

---

## Fix round 1 (2026-12-09)

Addressed `docs/notes/D4c-review.md` (`6f696c6`): fixed both majors (Issues 1–2), minors 3–8 and 11, nits 12,
14, 15, 16, and 17, and added the Nit 13 comment. Deferred Issues 9 and 10 per coordinator ruling.

### Commits (`6f696c6..HEAD`)

- `72478c7` — `fix(ui): restrict solid tool tile to tool actions via ToolButton tile prop and order accentSubtle`
  - `src/ui/primitives/ToolButton.tsx`: added `tile?: boolean` (default `true`); applies `styles.toolSelected`
    only when `selected === true && tile`.
  - `src/ui/toolbar/ToolbarCapsule.tsx`: added one line (`tile={item.id.startsWith('tool.select:')}`) at `:212`
    next to `selected={item.pressed}` (approved coordinator ruling for Issue 1).
  - `src/ui/primitives/Button.module.css`: moved `.accentSubtle` above `.toolSelected` (Nit 12).
  - `src/ui/primitives/primitives.test.tsx`: added `selected` with `tile={false}` (`Record toggle` gets
    `.selected` without `.toolSelected`, while default `Pen selected` keeps both).
- `aabac68` — `fix(editor): add two-tone colour-square thumb, hexInput min-width, and Elements renameInput
  scroll-margin-block`
  - `src/app/editor/tools/ui/ToolsUi.module.css`: two-tone `.colorSquareThumb` (`border: 2px solid
    var(--nen-neutral-0)` + `box-shadow: 0 0 0 1.5px var(--nen-neutral-1000), var(--shadow-sm)` — Issue 11);
    `.hexRow` `flex-wrap: wrap` and `.hexInput` minimum width (Nit 16).
  - `src/app/editor/elements/ElementsPopover.module.css`: added `scroll-margin-block: 4px;` to `.renameInput`
    (Nit 17).
- `1d478b3` — `test(e2e): wait for radialBloom animation and measure halo box in b3-toolbar`
  - `e2e/b3-toolbar.spec.ts`: imported `waitForAnimations`, added `await waitForAnimations(page)` after
    `settleTransitions(page)`, and measured `radial.locator('xpath=..').boundingBox()` with a one-line comment
    (Issue 3, approved Ruling 12 edit).
- `98294cc` — `test(e2e): expand d4c-editor guards for toggles, focus ring, media HC, pressed tile, dark,
  compact, opaque panels, thumb, and hex`
  - `e2e/d4c-editor.spec.ts`: added pressed-Record + Navigator test at 1180 and 1366 (Issue 1); real keyboard
    Tab/Arrow focus-ring check asserting `:focus-visible`, `outline-offset: 2px`, `solid`, `>= 2px`, colour,
    and halo, repeated in HC passes (Issue 2); `emulateMedia({ contrast: 'more' })` pass (Issue 4); pressed
    tile check via CDP `:active` on Chromium and held `Space` on WebKit (Issue 5); `SCHEMES` light+dark loops
    on `[TOOL-2]` round, `[TOOL-3]` halo, `[SEL-1]`, and `[PAGE-1]` (Issue 6); `320×800` compact island and
    drag-to-dock `.dockDropZone` radius checks (Issue 7); editor More menu and Pen options popover opaque
    reads in light and dark (Issue 8); two-tone thumb computed-style check (Issue 11); RT comment (Nit 13);
    `EXPECTED` token-mirror comment (Nit 14); `.hexInput` no-clip and popover no-overflow checks at 1180 and
    320 (Nit 16).
- `0391ccd` — `fix(editor): widen hexInput min-width to 10ch so WebKit never clips #191820`
  - `src/app/editor/tools/ui/ToolsUi.module.css`: widened `.hexInput` `min-width` from `8ch` to `10ch` after
    WebKit caught `scrollWidth 72 > clientWidth 65` at 1180.
- Final commit — `docs(notes): update D4c note for fix round 1` (`docs/notes/D4c.md`, Nit 15).

### Colour-Square Thumb Contrast Figures (Issue 11)

`.colorSquareThumb` uses existing declared tokens `--nen-neutral-0` (`#ffffff`, `2px` inner border) and
`--nen-neutral-1000` (`#000000`, `1.5px` outer ring via `box-shadow`):
- **Default bottom-left in dark** (`oklchToHexClamped(0.15, 0, hue)` = `#0b0b0b`, `rgb(11, 11, 11)`): white
  inner ring `#ffffff` achieves **`19.68:1`** (≥ 3:1 PASS).
- **Top-left in light** (`oklchToHexClamped(0.93, 0, hue)` = `#e8e8e8`, `rgb(232, 232, 232)`): black outer
  ring `#000000` achieves **`17.14:1`** (≥ 3:1 PASS).

### Fix Round 1 Verification Results (All on Head `0391ccd`)

Port 5912 verified free (`ss -ltn`) before Playwright runs; all commands run sequentially in foreground under
`nice -n 10` and `timeout`, `E2E_PORT=5912 E2E_WORKERS=2`:
1. `check-changed.sh -b 6f696c6 -V` → **PASS** (8 changed files; Prettier, ESLint `--cache`, 4/4 `tsc`).
2. `npx vitest run src/ui/primitives src/ui/toolbar src/design --maxWorkers=2` → **PASS** (`5 passed (5)`,
   `28 passed (28)`).
3. `npm run build && npm run check:bundle` → **PASS** (`192.8 KB` initial / `223.4 KB` editor / `9.89 MB`
   precache).
4. `npm run build:e2e` → **PASS** (`precache 408 entries (10165.94 KiB)`).
5. `npx playwright test --workers=2 --project=chromium-landscape e2e/d4c-editor.spec.ts` → **PASS**
   (`12 passed`, 57.9s).
6. `npx playwright test --workers=2 --project=chromium-desktop e2e/d4c-editor.spec.ts` → **PASS**
   (`1 passed`, 4.2s).
7. `npx playwright test --workers=2 --project=webkit-landscape e2e/d4c-editor.spec.ts` → **PASS**
   (`12 passed`, 1.3m).
8. `npx playwright test --workers=2 --project=chromium-landscape e2e/b3-toolbar.spec.ts` → **PASS**
   (`7 passed`, 24.9s).
9. `npx playwright test --workers=2 --project=webkit-landscape e2e/b3-toolbar.spec.ts -g 'radial palette
   entry point'` → **PASS** (`1 passed`, 5.5s).
10. `npx playwright test --workers=2 --project=webkit-slim e2e/b8-audio.spec.ts -g 'B8g'` → **PASS**
    (`1 passed`, 22.9s).

### Failure-Proof Table (All Run in `/tmp/nen-d4cf1-mut`, Deleted After)

| # | Mutation | Targeted Test | Result |
|---|---|---|---|
| Row 6 (r5b) | Drop `.selected` & `.toolSelected` from `@media (prefers-contrast: more)` (`Button.module.css`) | `[TOOL-1] high contrast` | **FAIL** ✓ `light HC media tile border width` (`1px` vs `2px`) |
| Row 7 | `.toolSelected:focus-visible { outline-offset: 0 }` (`Button.module.css`) | `[TOOL-1] solid accent tile` | **FAIL** ✓ `:418` (`0px` vs `2px`) |
| Row 10a | `.islandCompact { border-radius: var(--radius-full) }` (`Toolbar.module.css`) | `[TOOL-1] islands` | **FAIL** ✓ `:362` (`9999px` vs `10px`) |
| Row 10b | `.dockDropZone` `border-radius: var(--radius-full)` (`Toolbar.module.css`) | `[TOOL-1] islands` | **FAIL** ✓ `light dropZone 0` (`9999px` vs `10px`) |
| m1 | Drop `.toolSelected:active` (`Button.module.css`) | `[TOOL-1] solid accent tile` | **FAIL** ✓ `light pressed tile fill` (`rgb(225, 230, 234)` vs `rgb(94, 64, 163)`) |
| m2 | Dark `.bar { background: transparent }` (`SelectionActionBar.module.css`) | `[SEL-1]` | **FAIL** ✓ `:864` (`rgba(0, 0, 0, 0)` vs `rgb(32, 32, 37)`) |
| New 1 | Drop `&& tile` (`ToolButton.tsx:36`) | `primitives.test.tsx` + `[TOOL-1] pressed non-tool toggles` | **FAIL** ✓ unit `:98` (`_toolSelected` present) + E2E `:492` (`rgb(113, 81, 184)` vs `rgb(235, 228, 250)`) |
| New 2 | Remove `tile={item.id.startsWith('tool.select:')}` (`ToolbarCapsule.tsx:212`) | `[TOOL-1] pressed non-tool toggles` | **FAIL** ✓ `:492` (`rgb(113, 81, 184)` vs `rgb(235, 228, 250)`) |
| New 3 | Shift radial `placement.left + 2` (`RadialQuickMenu.tsx`) | `b3-toolbar.spec.ts` radial | **FAIL** ✓ `:415` (`Received: 2`, expected `<= 1`) |
| New 4 | `.menu, .popover { background: transparent !important }` (`Overlays.module.css`) | `[SEL-1]` + `[TOOL-2]` Pen options | **FAIL** ✓ `:839` (`light editor More bg`) + `:665` (`light Pen options bg`) |
| New 5 | Remove `0 0 0 1.5px var(--nen-neutral-1000)` from `.colorSquareThumb` | `[TOOL-2] custom colour square` | **FAIL** ✓ `:760` (`light thumb dark outer ring`) |
| New 6 | Revert `.hexInput` to `flex: 1 1 0; min-width: 0; width: 0` | `[TOOL-2] custom colour square` | **FAIL** ✓ `1180 hexInput does not clip` (`<= 49`) |

### Nit 17 Proof (Merged Tree `HEAD` + `c3069b6` in `/tmp/nen-d4cf1-nit17`, Deleted After)

`git merge-tree --write-tree HEAD c3069b6` succeeded with zero conflicts (`89ec1828fbf17897f30bc53f0974a79539293e04`).
Temporary RN5 probe at `320×800` (3 seeded elements, rename Element 1 then Element 3; rename field rect grown
by `3 px` for `2 px` outline + `1 px` offset vs `.sheetBody` scroller `_body_umfg2_48` `[627, 755]`):
- **Chromium (`chromium-landscape`):**
  - Card 1: field `[706.75, 750.75]`, ring `[703.75, 753.75]`, scroller `[627, 755]` → top `+76.75 px`,
    bottom `+1.25 px` (PASS).
  - Card 3: field `[692.09, 736.09]`, ring `[689.09, 739.09]`, scroller `[627, 755]` → top `+62.09 px`,
    bottom `+15.91 px` (PASS).
- **WebKit (`webkit-landscape`):**
  - Card 1: field `[706.75, 750.75]`, ring `[703.75, 753.75]`, scroller `[627, 755]` → top `+76.75 px`,
    bottom `+1.25 px` (PASS).
  - Card 3: field `[707.09, 751.09]`, ring `[704.09, 754.09]`, scroller `[627, 755]` → top `+77.09 px`,
    bottom `+0.91 px` (PASS).
- **`e2e/b3e-elements.spec.ts` (`chromium-landscape`):** **10 passed (51.7s)**.

### Fix Round 1 Screenshots Inspected (`.shots/D4c-fix1/`, 10 PNGs)

All 10 PNGs opened and visually verified:
- `toggles-1180-{light,dark}.png` & `toggles-1366-{light,dark}.png`: Pen wears the solid lavender tile while
  pressed Record and Page navigator show `.selected` lavender tint + border (no tile).
- `focus-pen-{light,dark}.png`: crisp `2px`-offset solid lavender focus ring + halo outside the Pen tile.
- `color-thumb-hex-1180-{light,dark}.png` & `hex-320-{light,dark}.png`: two-tone thumb reads clearly in dark
  at bottom-left; `#191820` renders whole without clipping at both 1180 and 320 in light and dark.

### Follow-Ups (Not in This Round)

- **Issue 9 (Forced colours, Q2):** Add `@media (forced-colors: active)` rule on `.toolSelected` (no iPadOS
  reach; `aria-pressed` carries the state).
- **Issue 10 (Colour square pick model, ColorPicker TSX follow-up):** Align `ColorPicker.tsx:134–143`
  (`handleSquarePointer`) and `:321` gradient plane so taps at bottom-centre and top-right match rendered
  pixels.
- **Nit 17 committed test (train 11):** Add the 3 px focus-ring clearance assertion inside
  `e2e/b3e-elements.spec.ts` once D4c and T11a land together in train 11.
