# D4c — D4 apply part C: editor chrome, toolbar and primitives

- **Branch:** `Kav-1n/d4c-editor` (base `9a13438`, `Kav-1n/d4a-tokens` post-CP-19)
- **Date:** 2026-12-09 (UTC)
- **Builder:** Antigravity (Gemini 4 Neon)
- **Reviewer:** Claude Opus 5.5 (`reviews/D4c-review.md`)
- **Status:** Complete (ready for review)

## Outcome

Applied direction 3 ("Tldraw Ink", lavender accent) across the editor chrome, floating bars, and shared primitives:
- Crisp `10px` (`--radius-xl`) toolbar islands, dock drop zones, selection action bar, recolor palette, text FormatBar, and in-note FindBar (while vertical rails, page drawer, end card, and player bar take `10px` from D4a tokens).
- `8px` (`--radius-md`) icon buttons globally (`.iconBtn`) and on module-local icon-only buttons (`SelectionActionBar` `.control`, `Audio` `.iconBtn`, `Status` `.syncIconBtn`), with transparent rest, `--bg-hover` on hover, `--bg-pressed` on press, and `44×44 pt` targets preserved.
- Solid lavender active tool tile (`.toolSelected`) on `ToolButton` when `selected === true`, with `--accent-solid` fill, `--icon-on-accent` icon, `--accent-solid-hover` hover/active fill, `1.5px` `--icon-on-accent` ring on `.inkBar` and `.badgeDot`, and `2px solid var(--glass-hc-border)` in high contrast. Pressed non-tool `IconButton` toggles and U2 preset slots keep their existing styles.
- Pills, swatches, preset slots, Focus puck, page indicator, return pill, recording pill, radial halo/slots, `.radialPill`, switches, and chips stay `--radius-full`.
- Fixed all 15 D4c `KNOWN_UNDEFINED` CSS custom properties across 5 modules (`ToolsUi.module.css`, `FormatBar.module.css`, `text.module.css`, `ZoomBoxPane.module.css`, `Audio.module.css`), fixed `.radialHalo` hairline border and `.hexInput` `--border-control` (WCAG 1.4.11), fixed the `ColorPicker.tsx:321` custom colour square gradient bug, fixed `SegmentedControl` selected-hover colour (`Forms.module.css`), and updated the stale dark preset ring comment in `Toolbar.module.css`.
- Added unit test `[TOOL-1] ToolButton adds the solid-tile class only when selected` in `src/ui/primitives/primitives.test.tsx` and the 12-case E2E suite `e2e/d4c-editor.spec.ts`.

All 11 pre-E2E CI stages and all 327 `chromium-landscape` E2E tests passed in the queued gate run with zero failures and `+0.0 KB` gz bundle delta.

## Commits & Files Changed

All 17 files (16 code/CSS/test files + this note) are strictly inside D4c's Allowed paths and coordinator TSX rulings:

- `5ffab00` — `style(ui): square icon buttons, add ToolButton solid active tile, and fix SegmentedControl hover`
  - `src/ui/primitives/Button.module.css`
  - `src/ui/primitives/ToolButton.tsx`
  - `src/ui/primitives/Forms.module.css`
  - `src/ui/primitives/primitives.test.tsx`
  - `src/ui/status/Status.module.css`
- `5e6940d` — `style(editor): apply D4 10px islands and bars and update dark preset ring comment`
  - `src/ui/toolbar/Toolbar.module.css`
  - `src/app/editor/selection/SelectionActionBar.module.css`
  - `src/features/text/ui/FormatBar.module.css`
  - `src/features/search/ui/FindBar.module.css`
- `a523b57` — `fix(editor): resolve undefined CSS vars and custom ColorPicker square gradient`
  - `src/app/editor/tools/ui/ToolsUi.module.css`
  - `src/app/editor/tools/ui/ColorPicker.tsx`
  - `src/app/editor/inkExtras/ZoomBoxPane.module.css`
  - `src/features/text/text.module.css`
  - `src/features/audio/ui/Audio.module.css`
- `84badf8` — `test(e2e): add d4c-editor chrome, solid tile, opaque panels, and a11y suite`
  - `e2e/d4c-editor.spec.ts`
- `dc1239b` — `test(e2e): wait for radialBloom animation to settle before reading radial boundingBox`
  - `e2e/b3-toolbar.spec.ts`
- Final commit — `docs(notes): add D4c hand-off note`
  - `docs/notes/D4c.md`

## Changed Selectors (39 Selectors Across 11 CSS Modules)

| File | Selector | Old → New |
|---|---|---|
| `src/ui/primitives/Button.module.css` | `.iconBtn` | `border-radius: var(--radius-full)` → `var(--radius-md)` |
| `src/ui/primitives/Button.module.css` | `.iconBtn:active:not(:disabled, [aria-disabled='true'])` | added `background: var(--bg-pressed)` |
| `src/ui/primitives/Button.module.css` | `.toolSelected` | *(new)* `background: var(--accent-solid); color: var(--icon-on-accent); border-color: transparent` |
| `src/ui/primitives/Button.module.css` | `.toolSelected:hover:not(:disabled, [aria-disabled='true'])` | *(new)* `background: var(--accent-solid-hover); color: var(--icon-on-accent)` |
| `src/ui/primitives/Button.module.css` | `.toolSelected:active:not(:disabled, [aria-disabled='true'])` | *(new)* `background: var(--accent-solid-hover); color: var(--icon-on-accent)` |
| `src/ui/primitives/Button.module.css` | `.toolSelected .inkBar, .toolSelected .badgeDot` | *(new)* `box-shadow: 0 0 0 1.5px var(--icon-on-accent)` |
| `src/ui/primitives/Button.module.css` | `@media (prefers-contrast: more)` `.toolSelected` | added `.toolSelected` to `border: 2px solid var(--glass-hc-border)` |
| `src/ui/primitives/Button.module.css` | `:root[data-contrast='more'] .toolSelected` | added `.toolSelected` to `border: 2px solid var(--glass-hc-border)` |
| `src/ui/primitives/Forms.module.css` | `.segBtn:hover:not(:disabled)` | selector → `.segBtn:not(.segBtnActive):hover:not(:disabled)` |
| `src/ui/toolbar/Toolbar.module.css` | `.island` | `border-radius: var(--radius-full)` → `var(--radius-xl)` |
| `src/ui/toolbar/Toolbar.module.css` | `.dockDropZone` | `border-radius: var(--radius-full)` → `var(--radius-xl)` |
| `src/ui/status/Status.module.css` | `.syncIconBtn` | `border-radius: var(--radius-full)` → `var(--radius-md)` |
| `src/app/editor/selection/SelectionActionBar.module.css` | `.bar` | `border-radius: var(--radius-full)` → `var(--radius-xl)` |
| `src/app/editor/selection/SelectionActionBar.module.css` | `.control` | `border-radius: var(--radius-full)` → `var(--radius-md)` |
| `src/app/editor/selection/SelectionActionBar.module.css` | `.control:active:not([aria-disabled='true'])` | added `background: var(--bg-pressed)` |
| `src/app/editor/selection/SelectionActionBar.module.css` | `.palette` | `border-radius: var(--radius-full)` → `var(--radius-xl)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.sectionTitle` | `font-size: var(--text-xs)` → `var(--text-caption-size)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.caption` | `font-size: var(--text-xs)` → `var(--text-caption-size)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.previewHalfLight` | `font-size: var(--text-xs)` → `var(--text-caption-size)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.previewHalfDark` | `font-size: var(--text-xs)` → `var(--text-caption-size)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.colorSquareThumb` | `border: 2px solid var(--surface-elevated)` → `var(--bg-surface-elevated)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.hexInput` | `--border-subtle` → `--border-control`; `--surface-elevated` → `--bg-surface-elevated`; `--font-mono` → `--font-ui` + `font-variant-numeric: tabular-nums`; `--text-sm` → `--text-footnote-size` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.quickWidthBtn` | `background: var(--surface-elevated)` → `var(--bg-surface-elevated)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.quickWidthBtn[aria-pressed='true']` | `background: var(--accent-soft)` → `var(--accent-subtle)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.strokePreview` | `background: var(--surface-canvas)` → `var(--bg-surface)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.rowLabel` | `font-size: var(--text-sm)` → `var(--text-footnote-size)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.presetRowName` | `font-size: var(--text-sm)` → `var(--text-footnote-size)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.dangerBtn` | `font-size: var(--text-sm)` → `var(--text-footnote-size)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.radialHalo` | `backdrop-filter: blur(var(--glass-blur))` → `-webkit-backdrop-filter: var(--glass-backdrop); backdrop-filter: var(--glass-backdrop)`; `border: 1px solid var(--glass-border)` → `border: var(--glass-border)`; `--duration-snappy` / `--ease-snappy` → `--motion-snappy-duration` / `--motion-snappy-ease` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `@media (prefers-reduced-transparency: reduce)` `.radialHalo` | `background: var(--surface-elevated)` → `var(--glass-rt-bg)`; added `-webkit-backdrop-filter: none` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.radialSlot` | `background: var(--surface-elevated)` → `var(--bg-surface-elevated)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.radialHub` | `--surface-elevated` → `--bg-surface-elevated`; `--text-xs` → `--text-caption-size` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.puckCornerBtn` | `--surface-elevated` → `--bg-surface-elevated`; `--text-xs` → `--text-caption-size` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.puckCornerBtn[aria-checked='true']` | `background: var(--accent-soft)` → `var(--accent-subtle)` |
| `src/app/editor/tools/ui/ToolsUi.module.css` | `.pipetteBanner` | `--z-overlay` → `--z-popover`; `--surface-elevated` → `--bg-surface-elevated`; `--text-sm` → `--text-footnote-size` |
| `src/app/editor/inkExtras/ZoomBoxPane.module.css` | `.pane` | `z-index: var(--z-base, 1)` → `z-index: 1` |
| `src/features/text/ui/FormatBar.module.css` | `.bar` | `background: var(--surface-glass, var(--surface-raised))` → `var(--glass-bg)`; added `-webkit-backdrop-filter` / `backdrop-filter: var(--glass-backdrop)`; `border: 1px solid var(--border-subtle)` → `var(--glass-border)`; `border-radius: var(--radius-full)` → `var(--radius-xl)`; `box-shadow: var(--shadow-md)` → `var(--shadow-glass)` |
| `src/features/text/text.module.css` | `.handle::before` | `background: var(--surface-raised)` → `var(--bg-surface-elevated)` |
| `src/features/audio/ui/Audio.module.css` | `.iconBtn` | `border-radius: var(--radius-full)` → `var(--radius-md)` |
| `src/features/audio/ui/Audio.module.css` | `.strokeTick` | `background: var(--accent-highlight, var(--accent-brand))` → `var(--accent-brand)` |
| `src/features/search/ui/FindBar.module.css` | `.bar` | `border-radius: var(--radius-full)` → `var(--radius-xl)` |

Also updated:
- `src/ui/toolbar/Toolbar.module.css:514`: rewrote stale comment above dark idle preset ring (Issue 7) to reference dark `#202025` chrome and `--glass-rt-border` (`#32323c`, `1.28:1`; Q2 decides on a visible idle boundary).
- `src/ui/primitives/ToolButton.tsx:35`: added `selected === true ? styles.toolSelected : ''` next to `styles.selected`.
- `src/app/editor/tools/ui/ColorPicker.tsx:321`: replaced `var(--ink-obsidian)` and `var(--surface-canvas)` in the custom colour square inline gradient with `${oklchToHexClamped(0.15, 0, hue)}` and `${oklchToHexClamped(0.93, 0, hue)}`.

## `KNOWN_UNDEFINED` Entries Fixed (15 CSS Names + 1 TSX Inline Bug)

All 15 D4c CSS entries in `src/design/cssVars.test.ts` (left unedited; test passes) are resolved:
- `src/app/editor/tools/ui/ToolsUi.module.css` (10): `--surface-elevated`, `--accent-soft`, `--surface-canvas`, `--text-xs`, `--text-sm`, `--font-mono`, `--glass-blur`, `--duration-snappy`, `--ease-snappy`, `--z-overlay`
- `src/features/text/ui/FormatBar.module.css` (2): `--surface-glass`, `--surface-raised`
- `src/features/text/text.module.css` (1): `--surface-raised`
- `src/app/editor/inkExtras/ZoomBoxPane.module.css` (1): `--z-base`
- `src/features/audio/ui/Audio.module.css` (1): `--accent-highlight` (kept runtime variable `var(--nen-audio-banner-top, 0px)`)

Acceptance grep across `src/app/editor`, `src/features`, and `src/ui` CSS prints nothing (`GREP_CLEAN`).
Left untouched per coordinator ruling: `src/features/audio/replay.ts` and `src/features/audio/replay.test.ts` (read `--accent-highlight` with `--accent-brand` fallback in TS).

### ColorPicker Square Before/After Findings
- **Before (`9a13438`, `colorsquare-before-{light,dark}.png`):** computed `background-image` was `none` in both light and dark themes because `var(--surface-canvas)` was undefined with no fallback, causing the browser to drop the entire inline `background` declaration. The square rendered completely blank (flat panel background with only the thumb dot in the bottom-left, which also lacked its border in dark mode due to undefined `--surface-elevated`).
- **After (`a523b57`, `colorsquare-after-{light,dark}.png`):** computed `background-image` is `linear-gradient(to top, rgb(11, 11, 11), rgba(0, 0, 0, 0)), linear-gradient(to right, rgb(232, 232, 232), rgb(147, 113, 255))` in both light and dark themes, matching `handleSquarePointer`'s OKLCH bounds (`L: 0.15..0.93`, `C: 0..0.28`). Guarded by `e2e/d4c-editor.spec.ts` `[TOOL-2] custom colour square computes a gradient in light and dark`.

## Wave-3 Modules Restyled & Audited

- **Restyled:** `ZoomBoxPane.module.css` (B3x: removed `--z-base`), `Audio.module.css` (B8: `.iconBtn` → `8px`, removed `--accent-highlight`, kept `--nen-audio-banner-top`), `FindBar.module.css` (B10: `.bar` → `10px` `--radius-xl`).
- **Audited (already D4-compliant via tokens):** `ElementsPopover.module.css` (B3e), `Pages.module.css` (B4: `.drawer` `10px`, `.endCard` `10px`, `.indicatorPill`/`.returnPill` round), `Images.module.css` (B6: `.bar` `10px`), `PdfHost.module.css` & `PdfOverlay.module.css` (B7), `ExportSheet.module.css` (B7), `ConvertSheet.module.css` & `RecognitionCard.module.css` (B10), `TapeOptionsPanel.module.css` (B3x).

## Existing E2E Assertions Edited (Ruling 12)

- `e2e/b3-toolbar.spec.ts:401` (`dc1239b`): added `await settleTransitions(page);` immediately after `await expect(radial).toBeVisible({ timeout: 2000 });` and before `radial.boundingBox()`.
  - **Reason:** Fixing undefined `--duration-snappy`/`--ease-snappy` → `--motion-snappy-duration`/`--motion-snappy-ease` in `ToolsUi.module.css` enabled the `348ms` `radialBloom` `scale(0.82 → 1)` animation (which previously completed in `0ms`). Without waiting for the animation to settle, `boundingBox()` measured the halo mid-scale (`x ≈ 40.26` instead of `20 ± 1`). No assertion was changed, loosened, skipped, or deleted.

## Bundle Budgets (vs. D4a Post-CP-19)

| Metric | D4a post-CP-19 (`d7ba0fc`) | D4c (`dc1239b`) | Delta | Limit | Status |
|---|---:|---:|---:|---:|---|
| Initial JS (library entry, gzip) | `192.8 KB` | `192.8 KB` | `+0.0 KB` | `<= 200.0 KB` (`<= +1.0 KB` P1) | PASS |
| Editor chunk JS (gzip) | `223.4 KB` | `223.4 KB` | `+0.0 KB` | `<= 250.0 KB` | PASS |
| Precache raw total (383 files) | `9.89 MB` | `9.89 MB` | `+0.00 MB` | `<= 12.00 MB` | PASS |

## Review Items & `KNOWN_ISSUES` Dispositions (File Not Edited)

- **D4a review Issue 7 (`Toolbar.module.css:514`):** Comment rewritten; idle preset ring kept at `--glass-rt-border` (`#32323c` on `#202025`, `1.28:1`) for Q2 to decide on a stronger idle boundary.
- **D4a review Issue 6 second half (`Button.module.css:32–34`, `Forms.module.css:185`):** Dark `border.control` on `bg.pressed` (`2.70:1` inside pressed secondary buttons/steppers, outer boundary `≥ 3.23:1`) left untouched for Q2.
- **D4a review light TagChip count (`Indicators.module.css:63–64,91–94`):** `text.tertiary` on `bg.selected` (`4.43:1`, pre-D4a) left untouched for Q2.
- **D4a review Nit 12 (`scripts/icon-sheet.ts`):** Out of scope (TS outside D4c's TSX ruling).
- **(U1, D4c) SegmentedControl selected hover:** **Fixed** in `Forms.module.css` and guarded by `@desktop` test in `e2e/d4c-editor.spec.ts`.
- **(B3, D4c) `.hexInput` border & custom colour square gradient:** **Fixed** (`--border-control` + OKLCH gradient endpoints) and guarded in `e2e/d4c-editor.spec.ts`.
- **(U1, D4) Glass menu bleed-through:** **Asserted opaque** (`backdrop-filter: none`, opaque `--glass-bg`) across More menu, canvas context menu, selection More menu, lasso options, tool options, and FormatBar in `e2e/d4c-editor.spec.ts`.
- **(B3s, D4c) Compact lasso-options sheet Close vs Done button:** **Unchanged** (needs TSX/strings; out of D4c scope).
- **(B3, D4c) Lasso active dot when filter is off:** **Unchanged** (needs TSX; icon swaps to `lasso-select` on the solid lavender tile when active).
- **(B3, D4c, Q2) `aria-expanded` on toolbar tool buttons:** **Unchanged** (needs TSX; out of D4c scope).
- **(U2, D4c) 12 px badge cap & 375 pt More truncation / 320 pt More sheet scroll area:** **Unchanged** (needs layout/TSX; out of D4c scope).
- **(G1, D4c) Obsidian ink dot on dark glass:** **Better on the active Pen tool** (now sits on the light `#BCA5F2` solid tile with a dark `--icon-on-accent` ring), **unchanged on the Focus puck** (still sits on `#202025` dark chrome).
- **(G1, D4c) Cramped 320 pt Pen options segmented controls:** **Unchanged** (needs layout/strings; out of D4c scope).

## Feature → Test Table

| PRD ID | Unit Test | E2E Test (`e2e/d4c-editor.spec.ts`) | Screenshots (`.shots/D4/after-d4c/`) |
|---|---|---|---|
| `TOOL-1` | `primitives.test.tsx`: `[TOOL-1] ToolButton adds the solid-tile class only when selected` | 10px islands + 8px icon buttons (4 docks, light/dark); solid active tile + hover + ring; HC & RT; `@desktop` hovered selected segment; R10 geometry | `editor-light-1180x820`, `editor-dark-1180x820`, `editor-light-320x800` |
| `TOOL-2` | — | Round pills/swatches/presets/puck/page indicator; custom colour square gradient + `.hexInput` `--border-control` | `tool-options-light-1180x820`, `colorsquare-{before,after}-{light,dark}` |
| `TOOL-3` | — | Radial palette halo hairline border + round slots | — |
| `TXT-1` | — | FormatBar opaque 10px panel in light and dark | — |
| `SEL-1` | — | Selection bar, recolor palette, More menu, lasso options, canvas context menu opaque 10px panels | — |
| `PAGE-1` | — | Page drawer & end card 10px, page indicator round | — |
| `GEST-1` | — | R10 geometry at 4 dock edges (1180×820 & 820×1180) | `editor-light-1180x820`, `editor-light-320x800` |
| `APP-1` | `src/design/cssVars.test.ts` (unedited) | axe WCAG 2.2 AA on editor, tool options, format bar, selection bar (light/dark, 1180×820 & 820×1180) | All 11 harness shots |

## Screenshots Inspected

Path: `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4c-editor/.shots/D4/after-d4c/` (15 PNGs total, all opened and inspected):
- **4 ColorPicker square shots:** `colorsquare-before-light.png`, `colorsquare-before-dark.png` (both blank `background-image: none`), `colorsquare-after-light.png`, `colorsquare-after-dark.png` (both show crisp OKLCH gradient and `--border-control` hex input).
- **11 D4 harness shots:** `editor-light-1180x820.png`, `editor-dark-1180x820.png`, `editor-light-320x800.png`, `tool-options-light-1180x820.png`, `library-light-1180x820.png`, `library-dark-1180x820.png`, `library-light-1024x768.png`, `library-light-820x1180.png`, `library-drawer-light-820x1180.png`, `sheet-light-1180x820.png`, `sheet-dark-1180x820.png`.
- **Visual comparison vs. `after-d4a-cp19/` and approved `tldraw-ink-lavender/`:** Editor islands are crisp 10px panels with 8px icon buttons and a solid lavender 8px active Pen tile with ringed ink bar; `tool-options-light-1180x820` now shows the lavender fill on the selected quick-width tile and `--bg-surface` on the stroke preview strip; library and sheet shots remain clean with zero regressions (sidebar flush conversion belongs to D4b).

## Commands & Verification Results

Focused checks (all run sequentially on `84badf8` / `dc1239b` under `nice -n 10`, `E2E_PORT=5912 E2E_WORKERS=2`):
1. `check-changed.sh -b 9a13438 -V` → **PASS** (Prettier, ESLint `--cache`, 4/4 incremental `tsc`)
2. `npx vitest run src/design src/ui/primitives/primitives.test.tsx --maxWorkers=2` → **PASS** (`3 passed (3)`, `11 passed (11)`)
3. `git grep` Deliverable 5 old CSS variable names → **PASS** (0 matches)
4. Playwright `chromium-landscape`:
   - `e2e/d4c-editor.spec.ts` → **PASS** (`11 passed`, 1.2m)
   - `e2e/b3-toolbar.spec.ts` → **PASS** (`7 passed`, 38.2s)
   - `e2e/editor-layout.spec.ts` → **PASS** (`1 skipped`)
   - `e2e/b3s-anatomy.spec.ts` → **PASS** (`3 passed`, 36.0s)
   - `e2e/u2-presets.spec.ts` → **PASS** (`4 passed`, 24.1s)
   - `e2e/u1-a11y-and-shell.spec.ts` → **PASS** (`13 passed`, 1.0m)
5. Playwright `chromium-desktop`:
   - `e2e/d4c-editor.spec.ts` → **PASS** (`1 passed`, 4.3s)
6. Playwright WebKit:
   - `e2e/d4c-editor.spec.ts --project=webkit-landscape` → **PASS** (`11 passed`, 1.7m)
   - `e2e/b3-toolbar.spec.ts --project=webkit-slim` → **PASS** (`1 passed`, 16.0s)
   - `e2e/editor-layout.spec.ts --project=webkit-slim` → **PASS** (`1 skipped`)
7. `D4_SHOTS=after-d4c npx playwright test e2e/d4-shots.spec.ts --project=chromium-landscape` → **PASS** (`1 passed`, 14.1s; 11 PNGs)

### Queued CI Gate (`dc1239b`, Ticket 17)
Log: `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/d4c-editor-20261209-071203.log` (exit 0, 52m53s including queue wait):
- `npm run format:check` → **PASS**
- `npm run lint` → **PASS**
- `npm run typecheck` (4/4 projects) → **PASS**
- `npm run tokens:check` (`320/320 checks PASSED, 0 FAILED`) → **PASS**
- `npm run test:coverage` (`368 passed (368)`, `4360 passed (4360)`) → **PASS**
- `npm run build` → **PASS**
- `npm run check:dist` (`387 files checked; CSP verified in index.html`) → **PASS**
- `npm run check:bundle` (`192.8 KB` / `223.4 KB` / `9.89 MB`) → **PASS**
- `npm run check:deps` (`597 packages verified, 105 runtime`) → **PASS**
- `npm run audit` (`found 0 vulnerabilities`) → **PASS**
- `npm run build:e2e` → **PASS**
- `npx playwright test --project=chromium-landscape` → **PASS** (`327 passed, 16 skipped, 0 failed`, 15.2m)

Tail of gate log:
```text
  ✓  339 [chromium-landscape] › e2e/u2-presets.spec.ts:70:1 › [TOOL-2] preset slots collapse, save up to 4 with keyboard focus hand-off, reject duplicates, apply, update, rename, remove, reorder, and meet 44x44 + axe (14.2s)
  ✓  340 [chromium-landscape] › e2e/u2-presets.spec.ts:227:1 › [TOOL-2] at 375 pt compact width, one-line More rows, visible toast confirmation, apply/duplicate/rename/remove, and 44-52 pt row heights (12.7s)
  ✓  341 [chromium-landscape] › e2e/u2-presets.spec.ts:501:1 › [TOOL-2] portrait 820x1180 (k = 2) and 1180x820 off-bar toast confirmation for save and duplicate (7.8s)
  -  343 [chromium-landscape] › e2e/u2-sheet.spec.ts:140:3 › U2 real-size toolbar sheets › [TOOL-2] capture toolbar sheets across widths, themes, preset counts, and 1366 states
  ✓  342 [chromium-landscape] › e2e/u2-presets.spec.ts:552:1 › [TOOL-2] large text badge cap (150% and 200%) and dark/high-contrast ring specificity (5.1s)

  16 skipped
  327 passed (15.2m)
```

## Done Checklist
- [x] PRD acceptance criteria for my features are tests, and they pass
- [x] Plugged in only through registries, actions and `install(deps)`; no forbidden imports
- [x] Every gesture- or shortcut-bound action has a visible control
- [x] All strings in the catalog; no placeholder content
- [x] Writes through accessors/DocStore with origins; one undo step per operation (Invariant D4 untouched)
- [x] Background work on scheduler lanes; nothing during contact; lazy loading keeps bundle budgets (`+0.0 KB` gz)
- [x] Light/dark, 320–1366 pt, finger/Pencil/mouse/keyboard checked; screenshots inspected
- [x] axe clean in both themes; reduced motion and transparency respected
- [x] No icon or glyph changed (`iconography.md` §0)
- [x] Queued CI gate green at the final code commit (tail pasted above)
