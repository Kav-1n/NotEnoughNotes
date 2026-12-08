VERDICT: FIX NEEDED (wiring)

# G1-wcheck: independent check of the G1 glyph wiring

- **Checker:** claude-opus-5-5 (independent; the wiring is by gemini-4-neon). **Date:** 2026-12-08, 15:38 to 16:00 UTC.
- **Branch:** `Kav-1n/g1-glyphs` at `c424b9d` (`0a7d9ca` merges integration `0c13940`, `355b8fd` wires the glyphs,
  `c424b9d` is the note). Port 5907. No source edited; nothing deleted. Screenshots and logs are in `.shots/G1c/`
  (gitignored, not committed).
- **Decisions checked (Kavin, 2026-12-08 15:06 UTC):** (1) custom icons as on the sheet; (2) "Apple Pencil only" =
  Lucide `pointer-off`, PencilOnlyGlyph goes; (3) new Ballpoint glyph at every Ballpoint call site, Fineliner `pen`,
  Graphite Pencil `pencil-line`, Rename `pencil`; (4) `maximize` to enter Focus mode, `minimize` on the FocusPuck exit
  button, FocusModeGlyph goes.

**Counts:** 0 blocker, 2 major, 3 minor, 4 nit (plus 2 pre-existing observations outside G1). Decisions 1 and 2 are
wired correctly. Decision 3 is right on every toolbar, popover, puck and gallery site but not in the radial palette
(minor). Decision 4 is not met where users see it: the editor's Enter-focus control still shows `eye`, and the real puck
never shows `minimize`.

## Major

### M1. Enter Focus mode shows Lucide `eye`, not `maximize` (decision 4)
- `src/app/editor/tools/ui/ToolsOverlay.tsx:121` registers `view.focusToggle` with `icon: 'eye'` (from B3, unchanged
  since `0c13940`). The toolbar takes the icon from the action (`src/app/editor/toolbarItems.ts:32` maps slot
  `focus` → `view.focusToggle`; `:124` uses `action.icon`), so both real Enter-focus controls show `eye`: the Focus
  button in the right pill at ≥ 1180 pt and the "Focus mode" row in the More menu below that width.
- Evidence: `.shots/G1c/1-toolbar-light-land1180.png` (eye in the right pill); `.shots/G1c/dom-slim320.txt`
  ("Focus mode … M2.062 12.348 …", the Lucide `eye` path).
- Only the E2E-only gallery uses the `focus-mode` role (`src/app/gallery/GalleryScreen.tsx:154`). The builder's claim
  "All Enter-focus controls keep `focus-mode`" (`docs/notes/G1.md:116`) is wrong. `eye` is also the documented
  Show/Hide Tape icon (`docs/design/iconography.md:101`), so two functions share one glyph, and
  `docs/design/screens/02-editor.md:28` specifies `focus-mode` for this button.
- **Fix:** `ToolsOverlay.tsx:121` → `icon: 'focus-mode'` (the role already renders Lucide `Maximize` from
  `editorIcons.ts:130`). Pin it in a unit test (the toolbar `focus` item icon is `focus-mode`). Correct `G1.md:116`.

### M2. `minimize` never appears on the real FocusPuck (decision 4; ruling needed on 02-editor §3.3)
- `src/ui/toolbar/EditorChrome.tsx:263` passes `icon={activeToolIcon}` (computed at
  `src/app/editor/EditorScreen.tsx:195-212`, passed at `:322`). So the new default `icon = 'minimize'`
  (`src/ui/toolbar/FocusPuck.tsx:77`) applies only to callers with no icon, which in practice means tests
  (`toolbar.test.tsx`). In the app the puck shows the active tool glyph and ink dot. Evidence:
  `.shots/G1c/4-focus-puck-crop-{light,dark}-{land1180,slim320}.png` (the Ballpoint glyph) and `dom-*.txt` (the puck's
  SVG is the two Ballpoint paths).
- The sheet Kavin approved showed the puck with the exit icon: decision (c) in `scripts/icon-sheet.ts:169-187`, "Lucide
  minimize on FocusPuck ('Exit focus')", rendered as `.focus-puck` at `:644`. The older screen spec says "active tool
  glyph + tiny active ink dot" (`docs/design/screens/02-editor.md:79`). `docs/design/iconography.md:105` ("Default
  `FocusPuck` exit icon") hides the gap.
- **Fix (needs a coordinator ruling):** (a) follow decision 4 as written: stop passing the tool icon at
  `EditorChrome.tsx:263` so the puck shows `minimize`, decide whether the ink dot stays, amend `02-editor.md:79`, and
  check the presentation puck ("Exit presentation", `EditorScreen.tsx:314`), which uses the same component; or (b) ask
  Kavin to keep the tool glyph, and record `minimize` as a fallback only in decision 4 and `iconography.md:105`. I
  recommend (a), because it matches what Kavin approved. Either way, add a test on the `EditorChrome` puck icon.

## Minor

### m1. The radial palette and the action registry still give Ballpoint the Fineliner `pen` (decision 3)
- `src/app/editor/tools/ui/RadialQuickMenu.tsx:63` renders `action.icon`. Default radial slot 1 is `tool.select:pen`
  (`src/engine/tools/prefs.ts:110`), whose icon is `'pen'` (`src/engine/tools/index.ts:278`). With the default Ballpoint
  pen type, the radial shows the Fineliner glyph while the toolbar shows `ballpoint-pen` for the same action.
  `tool.select:ballpoint` (`src/engine/core/registerActions.ts:56`) and `preset.apply:N`
  (`src/engine/tools/index.ts:392`) also carry `'pen'`. The toolbar overrides these icons; the radial, which shows
  whatever action a user assigns, does not.
- This predates G1 (B3), but it is a Ballpoint call site under decision 3. **Fix:** resolve `tool.select:pen` by pen
  type in the radial the same way as `toolbarItems.ts:125-127` (one shared helper); set `registerActions.ts:56` to
  `'ballpoint-pen'`; use `presetIcon` for `preset.apply:N`.

### m2. The Text box tool shows the Fineliner glyph
- `tool.select:text` (`src/features/text/extension.ts:47-54`) registers no icon, so `toolbarItems.ts:123` falls back
  to `'pen'`. The toolbar (`.shots/G1c/1-toolbar-crop-*-land1180.png`, sixth button) and the More menu
  (`2-more-menu-*-slim320.png`) show Lucide `pen` for Text box. The gallery (`GalleryScreen.tsx:104`) and the puck
  (`EditorScreen.tsx:207`) use `type`.
- This predates G1, but decision 3 makes `pen` the Fineliner glyph, so two tools now share it (owner rule). **Fix:**
  `icon: 'type'` on `tool.select:text`.

### m3. The new tests do not pin the call sites that matter
- `Icon.test.tsx` pins the maps, and `toolbar.test.tsx` pins only the FocusPuck default. Nothing pins the icon of
  `view.focusToggle`, the `EditorChrome` puck icon or the radial pen icon, which is why M1 and M2 pass CI. Add these
  pins with the fixes.

## Nit
1. `docs/notes/G1.md:124` leaves out a Rename call site: `src/app/library/index.tsx:1440` (it correctly keeps
   `pencil`).
2. `THIRD_PARTY_LICENSES.md:63` still says "8 custom note-taking tool glyphs". 7 ship now; the 2 withdrawn masters are
   design records.
3. The `pencil-only` role (`PointerOff`, `src/ui/icons/editorIcons.ts:127`) has no rendering call site yet; only the
   string `editor.pencilOnly` exists (`src/ui/strings/editor.ts:38`). The lazy editor catalogue is right for editor
   surfaces. A future library-side Settings row needs it in `CORE_ICON_MAP`, and the catalogue guard test will flag
   that.
4. An empty, untracked `docs/design/brand/glyphs/proposed/` folder is left in this worktree, and `scripts/icon-sheet.ts`
   still reads `PROPOSED_DIR` (`:13`, `:409`; it falls back to `withdrawn/` and `glyphs/` at `:370`). Harmless.

## Observations outside G1 (pre-existing; for KNOWN_ISSUES via the coordinator)
- Dark theme: the Obsidian ink dot (`rgb(25, 24, 32)`) on the active Pen slot and on the puck is almost invisible
  (`1-toolbar-crop-dark-land1180.png`, `4-focus-puck-crop-dark-land1180.png`).
- 320 pt: the Pen options segmented controls are cramped. "Ballpoint" touches the Fountain glyph, and
  "Curated | Color-blind safe | Custom" run together (`3-pen-options-crop-*-slim320.png`). The B3 overflow and axe
  tests still pass.

## Verified correct
- **Ballpoint call sites:** `toolbarItems.ts:85` (preset icon) and `:125-127` (pen slot), `EditorScreen.tsx:211` (puck
  tool icon), `ToolOptionsPopover.tsx:136` (Ballpoint segment), `GalleryScreen.tsx:121`. In the browser, the toolbar
  Pen slot, the Pen options Ballpoint segment and the puck all draw the two approved paths (`dom-*.txt`).
- **Fineliner** keeps `pen` (`ToolOptionsPopover.tsx:139`, `tool.select:fineliner` at `src/engine/tools/index.ts:303`).
  **Graphite Pencil** is not on this branch; it arrives with B3x (see the merge table).
- **Rename** keeps `pencil`: `ToolsOverlay.tsx:380`, `tools/settings/index.tsx:325`, `GalleryScreen.tsx:798`,
  `SmartViewsSidebarSection.tsx:188`, `src/app/library/index.tsx:1440`.
- **Settings rows:** none of them renders an icon from the four decisions. `tools/settings/index.tsx:325` is Rename;
  train 6's `src/app/keyboard/SettingsRows.tsx` uses only `info` and `chevron-down`.
- **Approved master:** the paths at `src/ui/icons/customGlyphs.tsx:35-36` are byte-identical to
  `docs/design/brand/glyphs/ballpoint-pen.svg:2-3`. That file is a 100 % rename of
  `7863e40:docs/design/brand/glyphs/proposed/ballpoint-pen.svg`, and its paths are the ones in the approved
  `docs/design/brand/sheets/G1-glyphs.html` (unchanged since `ff01b73`).
- **Withdrawn masters:** `focus-mode.svg` and `pencil-only.svg` were moved (R100) to `docs/design/brand/glyphs/withdrawn/`,
  not deleted. `node scripts/icon-sheet.ts --out .shots/G1c/sheet-check` still writes the HTML and four PNGs, and the
  committed sheet and `git status` stay clean.
- **No other glyph changed:** since `7863e40`, `customGlyphs.tsx` only adds `BallpointPenGlyph` and drops
  `PencilOnlyGlyph` and `FocusModeGlyph`. Under `docs/design/brand/` the only changes are the three renames; the sheets
  are untouched.
- **Docs:** `iconography.md:51-53` (`pencil` Rename, `pen` Fineliner, `pencil-line` Graphite), `:103-105`
  (`pointer-off`, `maximize`, `minimize`), §3 `:149-160` (7 glyphs, `withdrawn/` noted) and `src/ui/README.md:6`
  (7 glyphs) are correct as text. Rows 104 and 105 describe what decision 4 asks for, not what ships (M1, M2).
- **Puck accessibility:** the button is labelled "Show toolbar" by `aria-label` and `title` (`FocusPuck.tsx:287-288`;
  "Exit presentation" when presenting); the icon and dot are `aria-hidden`. It measures 44×44 at 1180 and at 320 pt
  (tokens `--size-focus-puck` and `--size-touch-min` = 44px, `src/design/tokens.css:198,204`;
  `Toolbar.module.css:235-238`). The B3 TOOL-1 ≥ 44 pt and axe checks pass in both browsers.
- **Where the icons live:** `PointerOff`, `Maximize`, `Minimize` and `BallpointPenGlyph` are only in the lazy
  `EDITOR_ICON_MAP` (`editorIcons.ts:122-131`); none was added to `CORE_ICON_MAP`. Each renders on an editor surface
  (toolbar, popover, puck, radial) or in the lazy E2E gallery, which loads `registerEditor`. That placement is right,
  and the initial Lucide set does not change.

## Bundle (`node scripts/bundle-report.ts --base 0c13940`)
| Metric | 0c13940 | c424b9d | Delta | Limit |
|---|---|---|---|---|
| Initial JS, library entry (gzip) | 189.0 KB | 188.7 KB | **−0.24 KB** (real) | +1.0 KB cap; 200 KB budget: PASS |
| Editor route chunk (gzip) | 117.0 KB | 117.3 KB | +0.3 KB | 250 KB: PASS |
| Lucide icons in the initial set | 61 | 61 | none added or removed | — |
| Lucide modules in the editor chunk | — | 52 | — | — |

`customGlyphs.tsx` in the initial set: estimated 0.7 → 0.6 KB gzip (−0.17 KB). `check:bundle`: 188.7 KB / 117.3 KB /
5.28 MB precache (225 files): PASS. The builder's −0.24 KB is confirmed.

## Commands (load 23 to 30 on 8 vCPU; each under `timeout`; no timeouts, no re-runs; no queue tickets)
| Command | Result |
|---|---|
| `npm run typecheck` | PASS, all 4 projects (29 s) |
| `npm run lint` | PASS, 0 warnings (103 s) |
| `npx vitest run --maxWorkers=2 src/ui/icons src/ui/toolbar src/app/editor/tools src/app/gallery` | PASS, 6 files, 41/41 (toolsUi 12, toolbar 12, Icon 4, customGlyphs 4, overflow 5, chromeBinding 4); `src/app/gallery` has no unit tests |
| `npm run build` | PASS (5 s) |
| `npm run check:bundle` | PASS (numbers above) |
| `npm run check:dist` | PASS (229 files, CSP verified) |
| `npm run build:e2e` | PASS (5 s) |
| `E2E_PORT=5907 E2E_WORKERS=2 npx playwright test e2e/b3-toolbar.spec.ts --project=chromium-landscape --workers=2` | 7/7 passed (30.5 s) |
| same, under `nice -n 10`, `--project=webkit-portrait` | 7/7 passed (1.3 min) |
| `node scripts/bundle-report.ts --base 0c13940 --json .shots/G1c/bundle-report.json` | numbers above (14 s) |
| `node scripts/icon-sheet.ts --out .shots/G1c/sheet-check` | PASS (HTML and four PNGs; committed sheet untouched) |
| Screenshot spec `.shots/G1c/shots.spec.ts` (Chromium, DPR 2, 1180×820 and 320×800, light and dark) | 2/2 passed; 32 PNGs and `dom-{land1180,slim320}.txt` |

Screenshots (`.shots/G1c/`, not committed): `1-toolbar`, `2-more-menu`, `3-pen-options` and `4-focus-puck`, each full
frame and cropped (`-crop-`), light and dark, at `land1180` and `slim320`.

## Merge-tree (`git merge-tree --write-tree --name-only c424b9d <branch>`; G1 lands in train 7 on top of train 6)
All three branch heads moved after the task was written. Each was checked at the sha the task gave and at its current
head; the results are the same.

| Branch | Head (task → now) | Merge base | Result | Conflicts | Problems git does not flag | Right resolution |
|---|---|---|---|---|---|---|
| `Kav1n/train-6` | `8e0b9ed` → `65e502b` (adds the B4 add-page fix and notes) | `9a66111` | **Clean** (trees `ef60693`, then `7fa361d`) | none | None. The merged tree has no reference to the removed glyph exports and no new call site of the four decisions. M1 is still there after the merge (`ToolsOverlay.tsx:121` `eye`). | Take as is. |
| `Kav-1n/u2-presets` | `abd75f0` → `21a9cae` | `0c13940` | **1 conflict** (tree `26b347e`) | `src/app/editor/toolbarItems.ts:82-93`: G1's local `presetIcon` (Ballpoint → `ballpoint-pen`) against U2's new `presetFeedback` prop. U2 moved `presetIcon` to `tools/presets.ts`. `EditorScreen.tsx`, `toolsUi.test.tsx` and `editorIcons.ts` (U2 adds `ArrowUp`/`ArrowDown`) merge on their own. | U2's `src/app/editor/tools/presets.ts:35` has `ballpoint: { icon: 'pencil' }`, so Ballpoint presets would show the Rename glyph, and G1's chromeBinding pin (preset 1 → `ballpoint-pen`) should fail. | Take U2's side of the hunk: keep `presetFeedback`, drop G1's local `presetIcon` and use U2's import. Keep G1's pen-slot line (merges cleanly). Set `presets.ts:35` to `'ballpoint-pen'`. |
| `Kav-1n/b3x-ink-extras` | `a065490` → `8af80a7` | `0c13940` | **1 file, 2 hunks** (tree `1c6eef1`) | `toolbarItems.ts`, preset icon (G1 `ballpoint-pen` against B3x `pencil`, plus B3x `pencil → pencil-line`), and the pen slot (G1's one-liner against B3x's nested ternary). `ToolOptionsPopover.tsx` merges on its own, correctly (Ballpoint `ballpoint-pen`, Pencil `pencil-line`). | `EditorScreen.tsx:195-212` `activeToolIcon` has no case for `pencil` (`PENCIL_ID = 'pencil'`), so the puck would show `pen` (Fineliner) for Graphite Pencil. | Preset icon: `ballpoint → 'ballpoint-pen'`, keep `pencil → 'pencil-line'`. Pen slot: fountain → `fountain-pen`, ballpoint → `ballpoint-pen`, pencil → `pencil-line`, otherwise `pen`. Add `activeToolId === 'pencil' ? 'pencil-line'` in `EditorScreen`. If U2 lands too, put `pencil: { icon: 'pencil-line', nameKey: 'editor.toolPencil' }` into U2's `PRESET_TOOL_META`, not into `toolbarItems.ts`. |

## Recommended fix round (small; only `src/` and docs)
1. M1: `ToolsOverlay.tsx:121` → `'focus-mode'`, with a unit pin; correct `G1.md:116` and `:124`.
2. M2: after the ruling, either the puck shows `minimize` (`EditorChrome.tsx:263`, `02-editor.md:79`) or decision 4
   and `iconography.md:105` are amended; add a unit pin.
3. m1 and m2: the radial pen icon follows the pen type; `registerActions.ts:56` → `'ballpoint-pen'`; `tool.select:text`
   gets `icon: 'type'`.
4. Nit 2: `THIRD_PARTY_LICENSES.md:63` → 7 glyphs.
5. Then re-run the light set above. A WebKit run of `e2e/b3-toolbar.spec.ts` is enough for E2E.
