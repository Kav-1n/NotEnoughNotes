# D4a — D4 apply part A: tokens, Inter and design docs

- **Branch:** `Kav-1n/d4a-tokens` (base `63cc156`, `Kav1n/train-9-stage`)
- **Date:** 2026-12-08 (UTC)
- **Builder:** Antigravity (Gemini 4 Neon)
- **Status:** Complete (ready for review; CP-19 follow-up pending feature-complete merge)

## Outcome

Applied direction 3 "Tldraw Ink" with the lavender accent (`tldraw-ink-lavender`) at the token layer (`docs/design/tokens.json` v1.1.0), regenerated `src/design/tokens.{css,ts}`, pinned paper-bound UI tokens and the NotEnoughNotes brand mark to their pre-D4 values, put `Inter Variable` first in `--font-ui` with zero added precache bytes, expanded `contrast.py` to 320/320 passing checks, added `frozenPalette.test.ts`, `cssVars.test.ts`, `e2e/d4-shots.spec.ts`, and `e2e/d4a-tokens.spec.ts`, updated old palette literals in HTML/manifest/E2E, and updated the design docs with the binding **D4 Chrome** component decisions for D4b and D4c.

Chrome panel material (`--glass-*`) is now opaque (`#FCFCFC` / `#202025`, `backdrop-filter: none`), which removes backdrop blur across all floating chrome (relevant for Q1 performance notes).

## Files Changed

All 27 files are inside `docs/task-specs/D4a.md` Allowed paths:

- **Commit 1 (`1c629d1`, before any token edit):**
  - `e2e/d4-shots.spec.ts` (new, self-contained 11-shot harness, `D4_SHOTS=<label>`)
  - `src/design/frozenPalette.fixture.json` (new, generated at `63cc156`)
  - `src/design/frozenPalette.test.ts` (new)
- **Commit 2 (`e727525`):**
  - `docs/design/tokens.json` (v1.0.0 → v1.1.0, token deltas + paper pins + 4 brand mark keys)
  - `src/design/tokens.css`, `src/design/tokens.ts` (regenerated via `npm run tokens`)
  - `docs/design/specimen/tokens.css` (synced with `src/design/tokens.css`)
  - `docs/design/tools/contrast.py` (+26 checks → 320/320; `adapt_custom_ink` & helpers untouched)
  - `src/ui/brand/Wordmark.module.css` (brand mark radii & colour pins only)
  - `scripts/tokens.test.ts` (updated `bg.app`/`status.danger` expectations + 4 new D4a tests)
  - `src/design/cssVars.test.ts` (new)
  - `index.html`, `harness.html`, `vite.config.ts` (theme-color metas, pre-JS splash colours, PWA manifest colours)
  - `e2e/shell.spec.ts`, `e2e/pwa-shell.spec.ts`, `e2e/u1-a11y-and-shell.spec.ts` (old `#F8F7FC` / `#191820` literals updated)
  - `THIRD_PARTY_LICENSES.md` (`@fontsource-variable/inter` "where used" cell updated)
- **Commit 3 (`7349b3f`) + Commit 5 (`460c017`) + Commit 6 (`4046bc8`):**
  - `e2e/d4a-tokens.spec.ts` (new 5-test E2E suite for tokens, RT/HC, Inter, brand mark, axe light/dark)
- **Commit 4 (`7d51fa7`):**
  - `docs/design/README.md`, `docs/design/tokens.md` (including regenerated §7), `docs/design/components.md` (new "D4 Chrome" section + updated §1–3), `docs/design/ia.md` (outside §8 only), `docs/design/screens/01-library.md`, `docs/design/screens/02-editor.md`, `docs/design/screens/03-tool-options.md`
- **Commit 7:**
  - `docs/notes/D4a.md` (this note)

## Token Table as Applied & Deviations

Every row in `docs/task-specs/D4a.md` Deliverable 2 and Coordinator Rulings 1–3 was applied verbatim with **zero deviations** from the token table:
- Light `border.control`: `#848A93` (Ruling 1: `3.04:1` on `#EDF0F2`, `3.39:1` on `#FCFCFC`, `3.33:1` on `#F9FAFB`).
- `reducedTransparency` & `highContrast`: neutral mapping applied (Ruling 2).
- Paper-bound UI tokens (`paper.*.surfaceSubtle`, `paper.*.borderControl`) repointed to `color.primitive.neutral.{100,400}` (light) and `{900,650}` (dark); `frozenPalette.test.ts` confirms zero drift in `paper.*`, `ink.*`, `PAPER_TOKENS`, `INK_TOKENS`, `color.primitive.*`, `accent.*`, `focus.*`, `bg.selected`, `border.accent`, `space`, `size`, `motion`, `zIndex`, `breakpoint`, `typography.fontWeight`, `typography.scale`, and brand metadata.
- Brand mark pin (Deliverable 4, Ruling 3): pinned `.mark` (`12px`), `.compact .mark` (`8px`), `.hero .mark` (`20px`) and repointed `.markContainer`, `.markSheet`, `.markFold`, and `.markRule` in `src/ui/brand/Wordmark.module.css` to `--bg-brand-mark-sheet`, `--bg-brand-mark-fold`, `--border-brand-mark`, and `--border-brand-mark-container` (including `.markRule` so the page lines inside the SVG mark also stay pinned to `#D6D2E3` / `#322F3F`).

## Contrast Total

- `python3 docs/design/tools/contrast.py`: **`SUMMARY: 320/320 checks PASSED, 0 FAILED`** (up from 294/294; +26 new checks across light and dark — 13 new pairs per theme, since `icon.onAccent on accent.solid` was already present in `contrast.py`).
- Every new ratio matches `D4a.md` Deliverable 6 to two decimal places. `docs/design/tokens.md` §7 was regenerated verbatim from this output.

## Precache & Bundle Budgets (Before vs. After)

Measured via `npm run build` + `scripts/check-bundle.ts` (`checkBundleBudgets('dist')`):

| Metric | Before (`63cc156`) | After (`4046bc8`) | Delta | Limit | Status |
|---|---:|---:|---:|---:|---|
| Precache raw total (318 files) | `6,423,878 B` (6.13 MB) | `6,423,530 B` (6.13 MB) | `-348 B` | `<= 12.00 MB` | PASS |
| Initial JS (library entry, gzip) | `194,061 B` (189.5 KB) | `194,128 B` (189.6 KB) | `+67 B` | `<= 200.0 KB` | PASS |
| Editor chunk JS (gzip) | `188,058 B` (183.7 KB) | `188,022 B` (183.6 KB) | `-36 B` | `<= 250.0 KB` | PASS |

Zero new dependencies, zero `src/design/fonts.css` changes, zero CSP changes, and zero added font bytes (`@fontsource-variable/inter` 5.3.1 WOFF2 files were already bundled and precached).

## `KNOWN_UNDEFINED` List (Base `63cc156`)

Recorded in `src/design/cssVars.test.ts` (6 files, 22 undefined CSS custom properties at `63cc156`; no staleness check so D4b/D4c can fix them without editing the test):

- `src/app/editor/inkExtras/ZoomBoxPane.module.css` (1): `--z-base`
- `src/app/editor/tools/ui/ToolsUi.module.css` (10): `--accent-soft`, `--duration-snappy`, `--ease-snappy`, `--font-mono`, `--glass-blur`, `--surface-canvas`, `--surface-elevated`, `--text-sm`, `--text-xs`, `--z-overlay`
- `src/app/library/smartViews/SmartViews.module.css` (7): `--border-default`, `--dur-fast`, `--ease-standard`, `--radius-pill`, `--text-footnote`, `--text-subheadline`, `--weight-medium`
- `src/features/audio/ui/Audio.module.css` (1): `--accent-highlight`
- `src/features/text/text.module.css` (1): `--surface-raised`
- `src/features/text/ui/FormatBar.module.css` (2): `--surface-glass`, `--surface-raised`

`RUNTIME_SET_VARS` (10 names, each commented with its TS setter): `--nen-zoom`, `--nen-box-light`, `--nen-box-dark`, `--nen-hl-light`, `--nen-hl-dark`, `--nen-text-light`, `--nen-text-dark`, `--vv-height`, `--vv-offset-top`, `--popover-space`.

## E2E Assertions Updated (Ruling 12)

Only exact chrome-token assertions replaced by the new neutral tokens (`bg.app` `#F9FAFB` / `#101011`, `--glass-hc-border` `#111114` / `#F4F4F6`; comments updated for `--glass-rt-border` `#32323c` and `--glass-hc-border`):
- `e2e/shell.spec.ts:46`: `rgb(248, 247, 252)` → `rgb(249, 250, 251)` (light `--bg-app` `#F9FAFB`)
- `e2e/shell.spec.ts:57`: `rgb(25, 24, 32)` → `rgb(16, 16, 17)` (dark `--bg-app` `#101011`)
- `e2e/shell.spec.ts:75`: `rgb(248, 247, 252)` → `rgb(249, 250, 251)` (forced light `--bg-app` `#F9FAFB`)
- `e2e/pwa-shell.spec.ts:93`: `rgb(248, 247, 252)` / `rgb(25, 24, 32)` → `rgb(249, 250, 251)` / `rgb(16, 16, 17)` (pre-JS splash `expectedBg`; 22px mark radius check untouched)
- `e2e/pwa-shell.spec.ts:119`: `#F8F7FC` / `#191820` → `#F9FAFB` / `#101011` (`theme-color` meta, `--bg-app`)
- `e2e/u1-a11y-and-shell.spec.ts:121,125,139,143`: `#191820` → `#101011`, `#F8F7FC` → `#F9FAFB` (`theme-color` meta in theme-mode test, `--bg-app`)
- `e2e/b13/settings.spec.ts:141`: `'#191820'` → `'#101011'` (dark `theme-color` meta, `--bg-app`; fix round 1, `61fdb14`)
- `e2e/b13/settings.spec.ts:170`: `'rgb(25, 24, 32)'` → `'rgb(16, 16, 17)'` (first-rAF dark `<html>` background, `--bg-app`; fix round 1, `61fdb14`)
- `e2e/u2-presets.spec.ts:664,665,722,723`: `'rgb(245, 243, 250)'` → `'rgb(244, 244, 246)'` (dark high-contrast unselected preset face & add-well border, dark `--glass-hc-border` `#f4f4f6`; fix round 1, `61fdb14`)
- `e2e/u2-presets.spec.ts:747`: `'rgb(25, 24, 32)'` → `'rgb(17, 17, 20)'` (light high-contrast unselected preset face border, light `--glass-hc-border` `#111114`; fix round 1, `61fdb14`)
- `e2e/u2-presets.spec.ts:615,701,725`: stale comments updated (`#4b4561` → `#32323c` dark `--glass-rt-border`; `#f5f3fa` → `#f4f4f6` dark `--glass-hc-border`; `#191820` → `#111114` light `--glass-hc-border`; fix round 1, `61fdb14`)
- `e2e/b7-pdf.spec.ts:825`: `'rgb(25, 24, 32)'` → `'rgb(16, 16, 17)'` (dark `body` `background-color`, dark `--bg-app` `#101011`; post-CP-19 follow-up, `fd15041`)

## Commands & Verification Results

Initial build checks (all run sequentially in the foreground under `nice -n 10`; no queued heavy runs per early-start ruling):

1. `npm run tokens && git diff --exit-code src/design/tokens.css src/design/tokens.ts` (on `7d51fa7`) → **PASS** (0 diff)
2. `python3 docs/design/tools/contrast.py` (on `7d51fa7`) → **PASS** (`SUMMARY: 320/320 checks PASSED, 0 FAILED`)
3. `npm run typecheck` (on `460c017` pre-commit / `460c017`) → **PASS** (`All 4 TypeScript projects passed.`)
4. `npm run lint` (on `460c017`) → **PASS** (`eslint . --max-warnings 0`, 0 errors, 0 warnings)
5. `npx vitest run src/design/ scripts/tokens.test.ts scripts/prejs-splash.test.ts scripts/check-dist.test.ts src/app/shell.test.tsx src/features/text/pure.test.ts src/ink/color.test.ts src/ui/strings/strings.test.ts --maxWorkers=2` (on `460c017`) → **PASS** (`9 passed (9)`, `77 passed (77)` in 6.48s)
6. `npm run build` (on `460c017`) → **PASS**
7. `npm run check:bundle` (on `460c017`) → **PASS** (all 3 budgets green)
8. `npm run check:dist` (on `460c017`) → **PASS**
9. `npm run build:e2e` (on `460c017`) → **PASS**
10. Playwright (`E2E_PORT=5910 E2E_WORKERS=2`, `--project chromium-landscape`, one spec per command):
    - `e2e/d4a-tokens.spec.ts` (on `4046bc8`) → **PASS** (`5 passed`, 12.3s)
    - `e2e/shell.spec.ts` (on `4046bc8`) → **PASS** (`6 passed`, 13.2s)
    - `e2e/pwa-shell.spec.ts` (on `4046bc8`) → **PASS** (`17 passed`, 31.1s)
    - `e2e/u1-a11y-and-shell.spec.ts` (on `4046bc8`) → **PASS** (`13 passed`, 1.1m)
    - `e2e/b5-text.spec.ts` (on `4046bc8`) → **PASS** (`12 passed, 2 skipped (@layout)`, 35.9s)
    - `e2e/b3s-selection-fix.spec.ts` (on `4046bc8`) → **PASS** (`21 passed`, 56.1s)
    - `D4_SHOTS=before` on `e2e/d4-shots.spec.ts` (on `63cc156` + harness before Commit 1) → **PASS** (`1 passed`, 8.4s; 11 PNGs)
    - `D4_SHOTS=after-d4a` on `e2e/d4-shots.spec.ts` (on `4046bc8`) → **PASS** (`1 passed`, 9.7s; 11 PNGs)

## Screenshots Inspected

Inspected all 22 PNGs in full:
- Before (`63cc156`): `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/before/` (11 PNGs: `library-light-1180x820`, `library-dark-1180x820`, `library-light-1024x768`, `library-light-820x1180`, `library-drawer-light-820x1180`, `sheet-light-1180x820`, `sheet-dark-1180x820`, `editor-light-1180x820`, `editor-dark-1180x820`, `editor-light-320x800`, `tool-options-light-1180x820`)
- After D4a (`4046bc8`): `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/after-d4a/` (same 11 PNGs)

**What changed in `after-d4a`:** neutral `#F9FAFB`/`#FCFCFC` (light) and `#101011`/`#202025` (dark) chrome surfaces, opaque panels with crisp `1px` hairlines and zero backdrop blur/bleed-through, `6/8/10 px` radii on token-driven surfaces/inputs/cards/sheets, flatter shadows, and pinned pre-D4 brand mark + untouched paper/ink. (The Linux before/after shots cannot visually show the `Inter Variable` UI font change because the pre-D4 stack `-apple-system, BlinkMacSystemFont, Inter Variable, ...` already fell through to Inter on Linux; the font stack change is verified by `scripts/tokens.test.ts` `--font-ui` order, `e2e/d4a-tokens.spec.ts` computed `fontFamily`, and the review's Chromium/WebKit `FontFace.status === 'loaded'` precache/offline probes.)

**Differences remaining for D4b and D4c (component CSS intentionally untouched in D4a):**
- **D4b closes:** converting the pinned Library sidebar at `≥ 1024 pt` from a floating inset card to a flush full-height docked column (`100dvh`, `1px` inline-end `--border-subtle` hairline, `2px` in HC), removing `--glass-inner-highlight` from shadow lists, and fixing the 7 undefined CSS variables in `SmartViews.module.css`.
- **D4c closes:** changing editor toolbar islands from `--radius-full` pills to `10px` (`--radius-xl`) islands, styling active `ToolButton` as a solid `--accent-solid` `8px` tile with `--icon-on-accent` icon and ringed ink bar, squaring `.iconBtn` and toolbar icon buttons to `8px` (`--radius-md`), SegmentedControl hover polish, and fixing the undefined CSS variables in `ToolsUi.module.css` (10), `FormatBar.module.css` (2), `text.module.css` (1), `ZoomBoxPane.module.css` (1), and `Audio.module.css` (1).

## `KNOWN_ISSUES` Dispositions (Deliverable 11; file not edited)

- **"(U1, D4) Text under an open menu shows faintly through the glass material":** Addressed at the token layer by opaque `--glass-bg` (`alpha: 1`, `backdrop-filter: none`). D4b/D4c assert it; D4d proposes Resolved; Q2's contrast pass is the final check.
- **B3s "8 pt gap … (V1 or D4)":** Out of scope; stays with **V1** (placement, not style; Ruling 8).
- **"(U1, D4c)" SegmentedControl hover:** Owned by **D4c** (Ruling 7).
- **Out of scope:** WebKit reduced transparency on iPadOS (H1), `shell.spec.ts:29` axe flake (Q2; all new pairs pass), 175 ms theme-switch lag (B13), 60vh popover-cap case (Q3).

## Proposals for the Coordinator (Post-Merge / Owner Approval)

1. **`AGENTS.md` visual identity line:** Update to *"Lavender-purple accent (`#9373D1`, light `#BCA5F2`) on neutral greys: light theme on `#F9FAFB` with `#FCFCFC` surfaces, dark theme on `#101011` with `#202025` surfaces, hairline borders, Inter for UI text."* (Pending Kavin's approval per Ruling 10.)
2. **`docs/PRD.md` §7.3, §8, §10:** Update §7.3 accent contrast ranges to light `#7151B8` `5.63–5.88:1`, dark `#BCA5F2` `7.57–8.88:1`, and update §8 / §10 sentences citing the old `#F8F7FC`/`#191820` chrome backgrounds or translucent Lavender Glass.
3. **Visual reference split:** Keep `docs/design/reference/visual-direction.png` as the brand and accent reference, and promote D4d's approved after set to the chrome reference once Kavin approves it (Ruling 10).

## Open Issues & CP-19 Follow-Up

- None blocking. Per the early-start coordinator ruling, after CP-19 (feature-complete) merges B3e, B10, B7, and the B8 fixes: merge the integration branch, add any new undefined CSS custom properties they introduce to `KNOWN_UNDEFINED` (and B8's two runtime vars `--nen-audio-banner-top` / `--nen-editor-bottom-clearance` to `RUNTIME_SET_VARS`), confirm `frozenPalette.fixture.json` still matches unchanged, and re-run the checks.

---

## Fix round 1 (2026-12-09)

Addressed `docs/notes/D4a-review.md` (`80617fe`): fixed **1 major** (Issue 1), **1 minor** (Issue 2), and **2 nits** (Nit 8, Nit 11). Issues 3–7, 9, and 10 are deferred to `KNOWN_ISSUES` / D4b, D4c, D4d, and Q2 per review §12 (none of their files edited).

### Items Fixed, Tests, and Quoted Failures on `80617fe`

1. **Issue 1 (major, Ruling 12) — `61fdb14` (`e2e/b13/settings.spec.ts`, `e2e/u2-presets.spec.ts`):**
   - Updated chrome-token assertions from `src/design/tokens.css` (`--bg-app` `#101011`, dark `--glass-hc-border` `#f4f4f6`, light `--glass-hc-border` `#111114`, dark `--glass-rt-border` `#32323c`); listed line-by-line in the Ruling 12 section above.
   - **Quoted failure 1 (`e2e/b13/settings.spec.ts` on `80617fe`):**
     `1) [chromium-landscape] › e2e/b13/settings.spec.ts:54:3 › ... › [SET-1] System/Light/Dark persists with theme-color, zero transition animations, first-rAF R6 no-flash, and computed token styles (Rulings 1, 8)` — `e2e/b13/settings.spec.ts:141:53`: `Expected: true / Received: false` (`expect(darkMetas.every((c) => c === '#191820')).toBe(true);`).
   - **Quoted failure 2 (`e2e/u2-presets.spec.ts` on `80617fe`):**
     `1) [chromium-landscape] › e2e/u2-presets.spec.ts:536:1 › [TOOL-2] large text badge cap (150% and 200%) and dark/high-contrast ring specificity` — `e2e/u2-presets.spec.ts:664:35`: `Expected: "rgb(245, 243, 250)" / Received: "rgb(244, 244, 246)"` (`expect(mediaDarkHcBorders.face).toBe('rgb(245, 243, 250)');`).
   - **Old chrome-value grep audit (`e2e/` and `src/**/*.test.*` for `#191820`, `#F8F7FC`, `#222129`, `#4b4561`, `#2c273c`, `#322f3f`, `#f5f3fa` and their `rgb(...)` forms):**
     - `src/app/settings/themePersistence.test.ts:238,245` → **Changed** in Issue 2 (`#191820` / `#F8F7FC` → `#101011` / `#F9FAFB`).
     - `e2e/d4a-tokens.spec.ts:323,325–327` → **Stays** (pinned pre-D4 brand mark dark sheet `rgb(34, 33, 41)` and border `rgb(50, 47, 63)`, Ruling 3).
     - `e2e/b3-ink.spec.ts:339,369,388`, `e2e/u2-presets.spec.ts:495,545`, `e2e/u2-sheet.spec.ts:50`, `e2e/b3x-ink-extras.spec.ts:527` → **Stays** (frozen Obsidian pen ink `#191820FF`/`#191820` and Night Slate dark paper `[34, 33, 41, 255]`).
     - `src/ink/*.test.ts`, `src/engine/**/*.test.ts`, `src/features/**/*.test.ts`, `src/model/accessors.test.ts:589`, `src/ui/overlays/overlays.test.tsx:809`, `src/app/editor/**/*.test.*`, `src/app/onboarding/**/*.test.*` → **Stays** (frozen Obsidian ink `#191820`/`#191820FF`, Night Slate paper `#222129`, or sample text-box defaults).
     - Zero other stale chrome literals remain.

2. **Issue 2 (minor) — `a0d2474` (`public/theme-hint.js`, `src/app/settings/themePersistence.test.ts`):**
   - Updated `public/theme-hint.js:6` to `'#101011' : '#F9FAFB'`, updated `themePersistence.test.ts:238,245`, and added a new test case reading `public/theme-hint.js` via `@/test/nodeFs` and asserting its two literals equal `THEME_COLORS.dark.bg.app` and `THEME_COLORS.light.bg.app`.
   - **Quoted failure (new test against old `public/theme-hint.js` on `61fdb14`):**
     `FAIL |node| src/app/settings/themePersistence.test.ts > ... > public/theme-hint.js theme-color literals match THEME_COLORS.dark.bg.app and THEME_COLORS.light.bg.app` — `src/app/settings/themePersistence.test.ts:274:39`: `AssertionError: expected '#191820' to be '#101011' // Object.is equality`.

3. **Nit 8 (nit) — `0e692c6` (`docs/design/tokens.json`, `docs/design/components.md`):**
   - Recomputed all four ratios via `docs/design/tools/contrast.py`'s `contrast_ratio`: `darkFocusRing` `#D4C4FA` on `#101011` = `11.8414` → `11.84:1` (`tokens.json:434`); `text.secondary` `#4E545C` on `#F9FAFB` = `7.3164` → `7.32:1` (`tokens.json:87`); `icon.primary` `#232529` on `#F9FAFB` = `14.6883` → `14.69:1` (`tokens.json:96`); `SearchField` placeholder (`text.tertiary` `#636A73`) = `4.7783` → `4.78:1` on `bg.surfaceSubtle` `#EDF0F2` and `5.3309` → `5.33:1` on `bg.surface` `#FCFCFC` (`components.md:170`).
   - Ran `npm run tokens` (0 diff in `src/design/tokens.{css,ts}`) and `npm run tokens:check` (320/320 PASS).

4. **Nit 11 (nit) — this note commit (`docs/notes/D4a.md`):**
   - Named the exact head for every initial run above and qualified the Linux shot `Inter Variable` statement.

### Fix Round 1 Files Changed (Since `80617fe`)

- `e2e/b13/settings.spec.ts` (`61fdb14`)
- `e2e/u2-presets.spec.ts` (`61fdb14`)
- `public/theme-hint.js` (`a0d2474`)
- `src/app/settings/themePersistence.test.ts` (`a0d2474`)
- `docs/design/tokens.json` (`0e692c6`)
- `docs/design/components.md` (`0e692c6`)
- `docs/notes/D4a.md` (note commit)

### Fix Round 1 Verification Results (All Run on Head `0e692c6`)

1. `npm run tokens && npm run tokens:check` → **PASS** (`Token files match docs/design/tokens.json.`, `SUMMARY: 320/320 checks PASSED, 0 FAILED`)
2. `npm run typecheck` → **PASS** (`All 4 TypeScript projects passed.`)
3. `npm run lint` → **PASS** (`eslint . --max-warnings 0`, 0 errors, 0 warnings)
4. `npx vitest run src/design src/app/settings src/app/theme scripts/tokens.test.ts scripts/prejs-splash.test.ts --maxWorkers=2` → **PASS** (`11 passed (11)`, `40 passed (40)` in 17.48s)
5. `npm run build && npm run check:bundle && npm run check:dist` → **PASS**:
   - Initial JS (library entry, gzip): `194,128 B` (`189.6 KB`, unchanged vs `4046bc8`)
   - Editor chunk JS (gzip): `188,022 B` (`183.6 KB`, unchanged vs `4046bc8`)
   - Precache raw total (318 files): `6,423,530 B` (`6.13 MB`, unchanged vs `4046bc8`)
   - `check:dist passed (322 files checked; CSP verified in index.html).`
6. `npm run build:e2e` → **PASS** (`precache 343 entries (6310.37 KiB)`)
7. Playwright (`E2E_PORT=5910 E2E_WORKERS=2`, `--project chromium-landscape`, one spec per command):
   - `e2e/b13/settings.spec.ts` → **PASS** (`7 passed`, 39.5s)
   - `e2e/u2-presets.spec.ts` → **PASS** (`4 passed`, 37.5s)
   - `e2e/d4a-tokens.spec.ts` → **PASS** (`5 passed`, 27.3s)


---

## Post-CP-19 Follow-Up (2026-12-09 — Complete)

### Summary of Merges & Changes (Since `0e692c6`)

1. **Step 1 — Merge CP-19 candidate (`b844aab`):** `git merge --no-ff 3e87139` into `Kav-1n/d4a-tokens`. Only conflict was `docs/design/ia.md` (lines 172–179), resolved by keeping D4a's S12 row ("Quiet opaque chrome `SafetyBanner`") plus B8's S13 and S13b rows. `THIRD_PARTY_LICENSES.md` (Inter + B10 TrOCR/ORT/minisearch) and `vite.config.ts` (`#F9FAFB` manifest colours) auto-merged cleanly. `npm run typecheck` passed across all 4 projects on `b844aab`.
2. **Step 2 — CSS variable lists (`953dc6d`):** Updated `src/design/cssVars.test.ts` — added B8's `--nen-audio-banner-top` and `--nen-editor-bottom-clearance` to `RUNTIME_SET_VARS` (12 total; comment `src/features/audio/ui/bottomClearance.ts`). Verified by full CSS scan that `KNOWN_UNDEFINED` is exact at `3e87139` (unchanged: same 6 files / 22 names). `npx vitest run src/design/cssVars.test.ts --maxWorkers=1` passed (1/1).
3. **Step 3 — Frozen fixture:** `npx vitest run src/design/frozenPalette.test.ts --maxWorkers=1` passed unedited (1/1) against `src/design/frozenPalette.fixture.json` unedited on `b844aab`.
4. **Step 4 — Ruling 12 on merged tree (`fd15041`, `a49d1ef`) & `b10-search` heading locator fix (`7de2698`):**
   - `fd15041` (`e2e/b7-pdf.spec.ts:825`): updated dark `--bg-app` assertion from `rgb(25, 24, 32)` to `rgb(16, 16, 17)` (`#101011`). Full grep audit of `e2e/` and `src/**/*.test.*` confirmed all remaining hits (12 in `e2e/`, including `e2e/support/handwriting.ts:121`, plus `src/app/editor/elements/elements.test.tsx` and `src/engine/elements/elements.test.ts`) are frozen Obsidian ink (`#191820` / `#191820FF`), Night Slate paper (`#222129`), or pinned brand-mark assertions.
   - `a49d1ef` (`e2e/b10-search.spec.ts:1105`, Ruling 12): replaced `expect(findBar(page)).not.toHaveCSS('backdrop-filter', 'none')` (which failed because D4a sets `--glass-backdrop: none` on opaque chrome) with asserting `data-reduce-transparency` removed, `backdrop-filter: none`, and `background-color: rgb(252, 252, 252)`.
   - `7de2698` (`e2e/b10-search.spec.ts:1212` and `:1267`): updated both `page.getByText('No matches for "…"')` assertions (`"qzxjv"` in `[SRCH-1] @layout` and `"world"` in `[SRCH-2] [SEL-3]`) to `page.getByRole('heading', { name: 'No matches for "…"' })` so they target the empty-state heading unambiguously alongside the identical `role="status"` live-region announcement.
5. **Step 5 — Before set re-taken on CP-19 (`3e87139`):** Built and captured 11 PNGs in detached `/tmp/nen-d4a-before`, inspected all 11 PNGs, archived original before set to `.shots/D4/before-63cc156/`, installed CP-19 before set into `.shots/D4/before/`, and removed `/tmp/nen-d4a-before` cleanly.
6. **Step 6 — Focused checks (all passed on `fd15041`):**
   - `check-changed.sh -b 3e87139 -V` → **PASS** (Prettier, ESLint `--cache`, all 4 incremental `tsc` projects).
   - `npm run tokens:check` → **PASS** (`Token files match docs/design/tokens.json.`, `320/320 checks PASSED, 0 FAILED`).
   - `npx vitest run src/design scripts/tokens.test.ts scripts/prejs-splash.test.ts src/app/settings/themePersistence.test.ts src/app/shell.test.tsx --maxWorkers=2` → **PASS** (6 files, 35 tests).
   - `npm run build:e2e` → **PASS** (`precache 408 entries (10165.07 KiB)`).
   - Playwright `chromium-landscape` (`E2E_PORT=5910`, `E2E_WORKERS=2`, one spec per command):
     - `e2e/b7-pdf.spec.ts -g "the dark theme leaves PDF pages uninverted"` → **PASS** (`1 passed`, 14.0s)
     - `e2e/d4a-tokens.spec.ts` → **PASS** (`5 passed`, 26.7s)
     - `e2e/shell.spec.ts` → **PASS** (`6 passed`, 23.9s)
     - `e2e/pwa-shell.spec.ts` → **PASS** (`17 passed`, 49.2s)
     - `e2e/b13/settings.spec.ts` → **PASS** (`7 passed`, 48.0s)
     - `e2e/u2-presets.spec.ts` → **PASS** (`4 passed`, 35.5s)
     - `D4_SHOTS=after-d4a-cp19` on `e2e/d4-shots.spec.ts` → **PASS** (`1 passed`, 17.3s; all 11 PNGs inspected — against `after-d4a/`, CP-19 adds the Export/Share `↑` button to the right editor toolbar island in `editor-light-1180x820`, `editor-dark-1180x820`, and `tool-options-light-1180x820`, with zero visual regressions).
7. **Step 7 — Queued Gate Run (head `d7ba0fc`, post-VM-restart):**
   - *Ticket 2 (superseded):* `src/features/pdf/csp.test.ts:113` failed (`expected [] to have a length of 1`) only because `dist/` on disk was stale from pre-CP-19 `0e692c6` (before B7 added the export worker) and `test:coverage` ran before `npm run build`. Running `npm run build` refreshed `dist/` (`csp.test.ts` passed 6/6) and the gate was requeued as ticket 5.
   - *Ticket 5 (`d7ba0fc`, log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/d4a-tokens-20261209-044546.log`):*
     - **All 11 pre-E2E stages PASSED:**
       1. `npm run format:check` → **PASS**
       2. `npm run lint` (`eslint . --max-warnings 0`) → **PASS**
       3. `npm run typecheck` (4/4 projects) → **PASS**
       4. `npm run tokens:check` (`320/320 checks PASSED, 0 FAILED`) → **PASS**
       5. `npm run test:coverage` (`368 passed (368)`, `4359 passed (4359)`) → **PASS**
       6. `npm run build` → **PASS**
       7. `npm run check:dist` (`387 files checked; CSP verified in index.html`) → **PASS**
       8. `npm run check:bundle` → **PASS**:
          - **Initial JS (library entry, gzip):** `192.8 KB` (`<= 200.0 KB`; vs `189.6 KB` on `63cc156`)
          - **Editor chunk JS (gzip):** `223.4 KB` (`<= 250.0 KB`; vs `183.6 KB` on `63cc156`)
          - **Precache raw total (383 files):** `9.89 MB` (`<= 12.00 MB`; vs `6.13 MB` across 318 files on `63cc156`)
       9. `npm run check:deps` (597 packages, 105 runtime) → **PASS**
       10. `npm run audit` → **PASS**
       11. `npm run build:e2e` (`precache 408 entries (10165.07 KiB)`) → **PASS**
     - **Playwright `--project=chromium-landscape`:** `312 passed, 16 skipped, 4 failed` (13.2m). Dispositions of the 4 failures:
       1. `e2e/b10-search.spec.ts:1105` — FindBar `not.toHaveCSS('backdrop-filter', 'none')` (Ruling 12); fixed in `a49d1ef` (passed alone 1/1 in 9.4s).
       2. `e2e/b10-search.spec.ts:1264` — strict-mode violation on `getByText('No matches for "world"')` matching both empty-state heading and `role="status"` live region; fixed in `7de2698` (both `:1212` and `:1267` targeted to `getByRole('heading', ...)`).
       3. `e2e/gestures-keyboard.spec.ts:220` — `Undid stroke` toast timed out at 15s under server load (`uptime` load average `9.71, 22.69, 26.85`; 15-min load ~26.85). Passed alone in 2.2s on `d7ba0fc`; recorded as a flake under load per coordinator.
       4. `e2e/u2-presets.spec.ts:209` — Axe `[moderate] region` on B13 tip toast (`._toastMessage_1tdcb_426`) outside landmarks (train 9 CI failure #974); fixed test-only in `ad1a7a1` and pulled in via the `6091088` merge below.
   - Coordinator confirmed no second heavy gate run is needed (all 11 pre-E2E stages passed on `d7ba0fc`, everything after is test-only, and train 10's full CI is the merge gate).
8. **Merge CP-19 recorded `main` (`a2797f6`):** `git merge --no-ff Kav1n/feat-notenoughnotes-ipad-app` (`6091088`). Clean merge with zero conflicts; brought in only coordinator docs and test-only changes in 4 spec files (`e2e/b13/settings.spec.ts`, `e2e/b3e-elements.spec.ts`, `e2e/gestures-keyboard.spec.ts`, `e2e/u2-presets.spec.ts`), zero `src/` changes.

### Post-Gate & Post-Merge Verification Results

- **On `7de2698`:**
  - `check-changed.sh -b 3e87139 -V` → **PASS**
  - `e2e/b10-search.spec.ts` (`E2E_PORT=5910 E2E_WORKERS=2`):
    - `chromium-landscape` → **PASS** (`5 passed, 6 skipped`, 28.6s)
    - `webkit-landscape` (`nice -n 10`) → **PASS** (`1 passed, 10 skipped`, 15.3s)
    - `webkit-portrait` (`nice -n 10`) → **PASS** (`0 passed, 11 skipped`)
- **On `a2797f6` (after merging `main` `6091088`, one spec per command, `E2E_PORT=5910 E2E_WORKERS=2`, WebKit under `nice -n 10`):**
  - `e2e/b13/settings.spec.ts`:
    - `chromium-landscape` → **PASS** (`7 passed`, 24.5s)
    - `webkit-landscape` → **PASS** (`7 passed`, 39.0s)
    - `webkit-portrait` → **PASS** (`7 passed`, 35.0s)
  - `e2e/u2-presets.spec.ts`:
    - `chromium-landscape` → **PASS** (`4 passed`, 16.7s)
    - `webkit-landscape` → **PASS** (`4 passed`, 24.0s)
    - `webkit-portrait` → **PASS** (`4 passed`, 24.8s)
  - `e2e/b10-search.spec.ts`:
    - `chromium-landscape` → **PASS** (`5 passed, 6 skipped`, 27.3s)
    - `webkit-landscape` → **PASS** (`1 passed, 10 skipped`, 14.6s)
    - `webkit-portrait` → **PASS** (`0 passed, 11 skipped`)
- **Re-check 2 minor #13 (commit `test(e2e): assert data-reduce-transparency in the Find bar RT loop (D4a review #13)`):** asserted `data-reduce-transparency="true"` on `<html>` after `setReduceTransparency(page, true)` and inside the dark/light theme loop in `e2e/b10-search.spec.ts` (with updated comment); `check-changed.sh -V` PASS, `e2e/b10-search.spec.ts -g 'Find bar'` `1 passed` (13.5s) on `chromium-landscape` and `1 skipped` (exit 0) on `webkit-landscape`.

### `.shots/` Folders on VM Disk (Gitignored, Needed for D4b/D4c/D4d)

- `.shots/D4/before/` — 11 PNGs re-taken on CP-19 candidate `3e87139`
- `.shots/D4/before-63cc156/` — 11 PNGs from original base `63cc156`
- `.shots/D4/after-d4a/` — 11 PNGs on `4046bc8` (pre-CP-19)
- `.shots/D4/after-d4a-cp19/` — 11 PNGs on `fd15041` (post-CP-19)
