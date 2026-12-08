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

Only exact background/theme-color literals replaced by the new neutral `bg.app` pair (`#F9FAFB` / `#101011`):
- `e2e/shell.spec.ts:46`: `rgb(248, 247, 252)` → `rgb(249, 250, 251)` (light `bg.app`)
- `e2e/shell.spec.ts:57`: `rgb(25, 24, 32)` → `rgb(16, 16, 17)` (dark `bg.app`)
- `e2e/shell.spec.ts:75`: `rgb(248, 247, 252)` → `rgb(249, 250, 251)` (forced light `bg.app`)
- `e2e/pwa-shell.spec.ts:93`: `rgb(248, 247, 252)` / `rgb(25, 24, 32)` → `rgb(249, 250, 251)` / `rgb(16, 16, 17)` (pre-JS splash `expectedBg`; 22px mark radius check untouched)
- `e2e/pwa-shell.spec.ts:119`: `#F8F7FC` / `#191820` → `#F9FAFB` / `#101011` (`theme-color` meta)
- `e2e/u1-a11y-and-shell.spec.ts:121,125,139,143`: `#191820` → `#101011`, `#F8F7FC` → `#F9FAFB` (`theme-color` meta in theme-mode test)

## Commands & Verification Results

All checks run sequentially in the foreground under `nice -n 10` (no queued heavy runs per early-start ruling):

1. `npm run tokens && git diff --exit-code src/design/tokens.css src/design/tokens.ts` → **PASS** (0 diff)
2. `python3 docs/design/tools/contrast.py` → **PASS** (`SUMMARY: 320/320 checks PASSED, 0 FAILED`)
3. `npm run typecheck` → **PASS** (`All 4 TypeScript projects passed.`)
4. `npm run lint` → **PASS** (`eslint . --max-warnings 0`, 0 errors, 0 warnings)
5. `npx vitest run src/design/ scripts/tokens.test.ts scripts/prejs-splash.test.ts scripts/check-dist.test.ts src/app/shell.test.tsx src/features/text/pure.test.ts src/ink/color.test.ts src/ui/strings/strings.test.ts --maxWorkers=2` → **PASS** (`9 passed (9)`, `77 passed (77)` in 6.48s)
6. `npm run build` → **PASS**
7. `npm run check:bundle` → **PASS** (all 3 budgets green)
8. `npm run check:dist` → **PASS**
9. `npm run build:e2e` → **PASS**
10. Playwright (`E2E_PORT=5910 E2E_WORKERS=2`, `--project chromium-landscape`, one spec per command):
    - `e2e/d4a-tokens.spec.ts` → **PASS** (`5 passed`, 12.3s)
    - `e2e/shell.spec.ts` → **PASS** (`6 passed`, 13.2s)
    - `e2e/pwa-shell.spec.ts` → **PASS** (`17 passed`, 31.1s)
    - `e2e/u1-a11y-and-shell.spec.ts` → **PASS** (`13 passed`, 1.1m)
    - `e2e/b5-text.spec.ts` → **PASS** (`12 passed, 2 skipped (@layout)`, 35.9s)
    - `e2e/b3s-selection-fix.spec.ts` → **PASS** (`21 passed`, 56.1s)
    - `D4_SHOTS=before` on `e2e/d4-shots.spec.ts` (at `63cc156`) → **PASS** (`1 passed`, 8.4s; 11 PNGs)
    - `D4_SHOTS=after-d4a` on `e2e/d4-shots.spec.ts` (at `4046bc8`) → **PASS** (`1 passed`, 9.7s; 11 PNGs)

## Screenshots Inspected

Inspected all 22 PNGs in full:
- Before (`63cc156`): `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/before/` (11 PNGs: `library-light-1180x820`, `library-dark-1180x820`, `library-light-1024x768`, `library-light-820x1180`, `library-drawer-light-820x1180`, `sheet-light-1180x820`, `sheet-dark-1180x820`, `editor-light-1180x820`, `editor-dark-1180x820`, `editor-light-320x800`, `tool-options-light-1180x820`)
- After D4a (`4046bc8`): `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/after-d4a/` (same 11 PNGs)

**What changed in `after-d4a`:** neutral `#F9FAFB`/`#FCFCFC` (light) and `#101011`/`#202025` (dark) chrome surfaces, opaque panels with crisp `1px` hairlines and zero backdrop blur/bleed-through, `6/8/10 px` radii on token-driven surfaces/inputs/cards/sheets, flatter shadows, Inter Variable UI typography, and pinned pre-D4 brand mark + untouched paper/ink.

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

- None blocking. Per the early-start coordinator ruling, after CP-19 (feature-complete) merges B3e, B10, B7, and the B8 fixes: merge the integration branch, add any new undefined CSS custom properties they introduce to `KNOWN_UNDEFINED`, confirm `frozenPalette.fixture.json` still matches unchanged, and re-run the checks.
