# D4a — D4 apply part A: tokens, Inter and design docs

- **Agent/model:** `gemini-4-neon` (high; owner UI rule, 2026-12-08)
- **Worktree:** `d4a-tokens`, a new child branch of `Kav1n/feat-notenoughnotes-ipad-app`
- **Reviewer:** `claude-opus-5-5` (high), review file `reviews/D4a-review.md`
- **E2E port:** `5910` (`E2E_PORT=5910`, `E2E_WORKERS=2`)
- **Date:** 2026-12-08
- **Depends on:** feature-complete: every wave-3 task merged (`B3e` may still run; it owns no file listed here)
- **Blocks:** `D4b` and `D4c` (and through them `D4d`, `Q2` and `V1`)
- **Runs alongside:** `Q1`, `Q3`, `S1` and `B3e` (STATUS "Exact next steps" item 6). Shared with `S1`:
  `scripts/tokens.test.ts` (its `scripts/*.test.ts` glob) and one cell of `THIRD_PARTY_LICENSES.md`; the second to
  merge resolves the conflict.

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal

Apply the owner's pick from task D4, direction 3 "Tldraw Ink" with the lavender accent (`tldraw-ink-lavender`), at
the token layer: neutral greys (`#F9FAFB` / `#101011`), opaque surfaces (`#FCFCFC` / `#202025`) with hairline borders,
a 6/8/10 px radius scale, flatter shadows and Inter first in the UI font stack. Update the design docs and the tests
that read them, write down the component decisions that D4b and D4c build, and capture the before shots. Paper, ink,
page templates, the brand mark, icons and features stay exactly as they are. The only component CSS this task
touches is the brand-mark pin (Deliverable 4).

## Read

1. The direction, read-only (`git show f991e42:<path>`; never check it out, merge it or copy it wholesale):
   `docs/design/directions/README.md` §1–2, §7 (Part A) and §8 (token deltas, contrast table, main risk);
   `docs/design/directions/tldraw-ink-lavender/direction.css` (the shadow values exist only here); `inventory.md`;
   `verify_contrast.py`; `docs/notes/D4.md`; `e2e/d4-shots.spec.ts`.
2. The approved shots (the visual target): `~/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/` folders
   `tldraw-ink-lavender/` and `before/`.
3. `docs/design/tokens.json`, `tokens.md` (material, §5 radius, §7 contrast), `components.md`, `README.md`,
   `screens/01-library.md`, `02-editor.md`, `03-tool-options.md`, `iconography.md` §0.
4. `scripts/tokens.ts` (`formatSemanticCssColor`, `semanticGroups`, the reduced-transparency and high-contrast
   hooks), `scripts/tokens.test.ts`, `docs/design/tools/contrast.py`, `docs/design/specimen/tokens.css`,
   `scripts/prejs-splash.test.ts`, `scripts/check-bundle.ts`, `scripts/csp.ts`, `src/design/fonts.css`,
   `src/ui/brand/Wordmark.module.css`.
5. ADR-0002 §7 and §10, ADR-0005 §1 and §9, ADR-0007 §7; PRD §7.1, §7.3, §8 and §10; ARCHITECTURE §9.
6. `docs/KNOWN_ISSUES.md` (the items in Deliverable 11) and the Allowed paths of `Q1`, `Q2`, `Q3`, `S1`, `V1`, `H1`.

## Allowed paths

- `docs/design/tokens.json`, then the generated `src/design/tokens.css` and `src/design/tokens.ts` (`npm run tokens`;
  never hand-edit them). `src/design/global.css` only if it holds an old palette literal (expect no diff).
- `scripts/tokens.test.ts`; `docs/design/tools/contrast.py` (new `Audit.check` rows only);
  `docs/design/specimen/tokens.css`.
- `docs/design/README.md`, `tokens.md`, `components.md`, `ia.md` (only sentences that name the old material or
  colours; never §8) and `docs/design/screens/{01-library,02-editor,03-tool-options}.md`.
- Old palette literals only: `index.html` (theme-color metas, `<style id="nen-prejs-splash-style">`), `harness.html`
  (metas), `vite.config.ts` (manifest colours), and the assertions named in Deliverable 7.
- Named exception: the mark rules of `src/ui/brand/Wordmark.module.css` (Deliverable 4).
- New: `src/design/frozenPalette.test.ts`, `src/design/frozenPalette.fixture.json`, `src/design/cssVars.test.ts`,
  `e2e/d4-shots.spec.ts`, `e2e/d4a-tokens.spec.ts`.
- `THIRD_PARTY_LICENSES.md`: the "where used" cells of the Inter rows only. `docs/notes/D4a.md`.

**Not yours:** every other `*.module.css` (D4b, D4c); `scripts/tokens.ts` (stop and ask if the generator must
change); `src/design/fonts.css` (B0, unchanged); `src/app/theme/theme.css` (B13); `scripts/prejs-splash.test.ts`,
`scripts/check-dist.test.ts` and `src/app/shell.test.tsx` (they must pass unedited); `src/ink/**`,
`src/test/ink/adaptiveGolden.ts`, `scripts/ink-adaptive-golden.py`, `src/ui/paper/**`; icons and brand art
(`src/ui/icons/**`, `docs/design/brand/**`, `public/icons/**`, `docs/design/iconography.md`);
`docs/design/toolbar-rows.json`, `docs/design/mockups/**`, `docs/design/reference/**`; `package.json` and the lockfile
(no dependency change); `playwright.config.ts` (Q1, V1 R6); `e2e/support/**` (T1); `docs/KNOWN_ISSUES.md` (Q3, then
the coordinator); `AGENTS.md`, `docs/PRD.md` and the other coordinator files (propose changes in your note).

## Deliverables

1. **Before set and frozen fixture first** (commit 1, before any token edit):
   - Port the direction harness as `e2e/d4-shots.spec.ts`: no CSS injection and no `bypassCSP`; `test.skip` unless
     `D4_SHOTS=<label>` is set and the project is `chromium-landscape`; output `.shots/D4/<label>/`; the same seed
     (folders "Fall 2026" and "Work & Projects", notebook "MATH 204 — Lecture 14"); `settleTransitions` after every
     theme switch. Shots: the direction's six (`library-light-1180x820`, `library-light-820x1180`,
     `sheet-light-1180x820`, `editor-light-1180x820`, `tool-options-light-1180x820`, `editor-dark-1180x820`) plus
     `library-dark-1180x820`, `library-light-1024x768`, `library-drawer-light-820x1180`, `editor-light-320x800` and
     `sheet-dark-1180x820`.
   - Run it with `D4_SHOTS=before` on the merge base, then generate the fixture of Deliverable 3 there.
2. **Token deltas** in `docs/design/tokens.json` (README §8, shadows from `direction.css`). Write new colours as
   literal hexes in `color.semantic.*`, as `icon.primary` and `border.glass` already are. Never change
   `color.primitive.*` and add no ramp (`formatSemanticCssColor` emits `var(--nen-*)` only for aliases).

| tokens.json path (`*` = light and dark) | Light: old → new | Dark: old → new |
|---|---|---|
| `typography.fontFamily.ui` | `-apple-system, BlinkMacSystemFont, Inter Variable, Inter, Segoe UI, sans-serif` → `Inter Variable, Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif` | same (one value) |
| `color.semantic.*.bg.app` | `#F8F7FC` → `#F9FAFB` | `#191820` → `#101011` |
| `bg.surface` | `#FFFFFF` → `#FCFCFC` | `#222129` → `#202025` |
| `bg.surfaceSubtle` | `#F0EEF7` → `#EDF0F2` | `#1D1C24` → `#2A2A32` |
| `bg.surfaceElevated` | `#FCFBFE` → `#FCFCFC` | `#2B2936` → `#202025` |
| `bg.hover` | `#F5F2FD` → `#EDF0F2` | `#332E45` → `#2C2C35` |
| `bg.pressed` | `#EBE4FA` → `#E1E6EA` | `#2E234A` → `#363642` |
| `bg.scrim` | `#19182052` → `#11111433` | `#08070DA6` → `#00000085` |
| `text.primary` | `#191820` → `#111114` | `#F5F3FA` → `#F4F4F6` |
| `text.secondary`, `icon.secondary` | `#565169` → `#4E545C` | `#BEB8CF` → `#B8BBC4` |
| `text.tertiary` | `#6D6882` → `#636A73` | `#9A93B0` → `#9498A3` |
| `text.onAccent`, `icon.onAccent` | `#FFFFFF` (kept) | `#191820` → `#101011` |
| `icon.primary` | `#2D2A3A` → `#232529` | `#EAE6F5` → `#ECEEF2` |
| `border.subtle` | `#D6D2E3` → `#E5E7EB` | `#322F3F` → `#2E2E36` |
| `border.control` | `#8C85A3` → `#848A93` (see below) | `#7A748F` → `#747885` |
| `border.glass` | `#9373D138` → `#E5E7EB` | `#BCA5F22E` → `#2E2E36` |
| `status.danger` / `status.dangerBg` | `#B5263B` → `#B81414` / `#FCEAEF` → `#FDECEC` | `#F77A8D` → `#FF7B7B` / `#3A1C23` → `#3B181A` |
| `material.glass.*.background` | `linear-gradient(180deg, rgba(252, 251, 254, 0.93) 0%, rgba(240, 235, 252, 0.90) 100%)` → `#FCFCFC` | `linear-gradient(180deg, rgba(44, 39, 60, 0.90) 0%, rgba(32, 30, 42, 0.87) 100%)` → `#202025` |
| `material.glass.*.backdropFilter` | `blur(20px) saturate(160%)` → `none` | `blur(22px) saturate(170%)` → `none` |
| `material.glass.*.border` | `1px solid rgba(147, 115, 209, 0.24)` → `1px solid #DFE3E8` | `1px solid rgba(188, 165, 242, 0.20)` → `1px solid #32323C` |
| `material.glass.*.baseColor` / `.alpha` | `#F7F5FD` / `0.91` → `#FCFCFC` / `1` | `#242130` / `0.88` → `#202025` / `1` |
| `material.glass.reducedTransparency` | `lightBg` `#F2EFFA` → `#FCFCFC`; `lightBorder` `#CFC7E3` → `#DFE3E8`; `lightScrim` `#E5E2F0` → `#E1E6EA` | `darkBg` `#2A2736` → `#202025`; `darkBorder` `#4B4561` → `#32323C`; `darkScrim` `#111017` → `#101011` |
| `material.glass.highContrast` | `lightBg` `#FFFFFF` kept; `lightBorder` `#191820` → `#111114`; `lightFocusRing` `#5E40A3` kept | `darkBg` `#191820` → `#101011`; `darkBorder` `#F5F3FA` → `#F4F4F6`; `darkFocusRing` `#D4C4FA` kept |
| `shadow.*.glass` | `0 8px 28px rgba(42, 31, 76, 0.10), 0 1px 3px rgba(25, 24, 32, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.85)` → `0 1px 3px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.03)` | `0 12px 32px rgba(0, 0, 0, 0.48), 0 2px 6px rgba(0, 0, 0, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.09)` → `0 2px 8px rgba(0, 0, 0, 0.42)` |
| `shadow.*.sm` | `0 1px 2px rgba(25, 24, 32, 0.05), 0 1px 3px rgba(25, 24, 32, 0.04)` → `0 1px 1px rgba(0, 0, 0, 0.04)` | `0 1px 3px rgba(0, 0, 0, 0.32)` → `0 1px 2px rgba(0, 0, 0, 0.30)` |
| `shadow.*.md` | `0 6px 20px rgba(25, 24, 32, 0.08), 0 1px 3px rgba(25, 24, 32, 0.05)` → `0 2px 6px rgba(0, 0, 0, 0.08)` | `0 8px 24px rgba(0, 0, 0, 0.44), 0 2px 6px rgba(0, 0, 0, 0.28)` → `0 4px 12px rgba(0, 0, 0, 0.36)` |
| `shadow.*.lg` | `0 16px 40px rgba(25, 24, 32, 0.12), 0 3px 8px rgba(25, 24, 32, 0.06)` → `0 8px 24px rgba(0, 0, 0, 0.12)` | `0 20px 48px rgba(0, 0, 0, 0.58), 0 4px 12px rgba(0, 0, 0, 0.36)` → `0 12px 28px rgba(0, 0, 0, 0.48)` |
| `radius.sm`, `.md`, `.lg`, `.xl`, `.2xl` | `8px`, `12px`, `16px`, `20px`, `26px` → `6px`, `8px`, `10px`, `10px`, `10px` | same (one value) |

   - Unchanged: every `color.primitive.*`, `bg.selected`, `text.accent*`, `icon.accent*`, `accent.*`,
     `border.accent`, `focus.*`, `text.disabled`, `icon.disabled`, the other `status.*`, `radius.xs` (6px),
     `radius.full`, `shadow.*.page`, `material.glass.*.innerHighlight`, all paper and ink values, and
     `typography.fontFamily.{wordmark,note*}`. Never put `none` inside a shadow list.
   - `border.control` light: README §8 gives `#858B94`, which is 2.999:1 on the new `bg.surfaceSubtle`; use
     `#848A93` (3.04:1 on surfaceSubtle, 3.39:1 on surface, 3.33:1 on app) **(coordinator: confirm)**.
   - The `reducedTransparency` and `highContrast` rows are not in README §8; they apply the same neutral mapping so
     both modes stay variants of the base material **(coordinator: confirm)**.
   - Update every `$description` that cites an old hex or ratio (for example `darkFocusRing`, "11.49:1 on #191820").
     `meta.version` 1.0.0 → 1.1.0 and `meta.date` → the build date.
   - Keep the `--glass-*` names; the docs call it the "chrome panel material (formerly Lavender Glass)". The
     generated reduced-transparency and high-contrast hooks keep their logic and their selectors.
3. **Paper, ink and template guard.**
   - In the paper group, repoint `surfaceSubtle` and `borderControl` (today aliases of `bg.surfaceSubtle` and
     `border.control`) to the primitives that hold today's values: light `neutral.100` (`#F0EEF7`) and `neutral.400`
     (`#8C85A3`), dark `neutral.900` (`#1D1C24`) and `neutral.650` (`#7A748F`). Rule: every paper or ink value that
     resolves through a semantic token this task changes is repointed to its current primitive.
   - `src/design/frozenPalette.test.ts` deep-equals `src/design/frozenPalette.fixture.json`, generated at the merge
     base: `PAPER_TOKENS` and `INK_TOKENS` from `src/design/tokens.ts` (B14p `laser` included), every resolved paper
     and ink value of `tokens.json`, every `color.primitive.*`, `accent.*`, `focus.*`, `bg.selected`, `border.accent`
     and `BRAND_META.brandName` / `brandSubtitle`. The paper literals in `scripts/tokens.test.ts` stay as they are.
   - ADR-0002 §7 ink parity keeps guarding `src/ink/color.ts`; `src/test/ink/adaptiveGolden.ts` shows no diff.
4. **Brand mark pinned** (`Wordmark.module.css`, mark rules only). The lockup mark reads chrome tokens this task
   changes: `.mark` `--radius-md`, `.compact .mark` `--radius-sm`, `.hero .mark` `--radius-xl`, and the
   `.markContainer`, `.markSheet` and `.markFold` fills and strokes (`--border-glass`, `--bg-surface`,
   `--bg-surface-subtle`, `--border-subtle`; in dark the new fold `#2A2A32` would turn lighter than the sheet
   `#202025`). Pin the radii to today's `12px`, `8px` and `20px` with a comment citing this spec, and repoint the
   mark colours to four new keys that hold today's values, added inside existing semantic groups so `semanticGroups`
   emits them without a generator change: `bg.brandMarkSheet` (`#FFFFFF` / `#222129`), `bg.brandMarkFold`
   (`#F0EEF7` / `#1D1C24`), `border.brandMark` (`#D6D2E3` / `#322F3F`), `border.brandMarkContainer` (`#9373D138` /
   `#BCA5F22E`). The hero mark's `--shadow-md` follows the tokens (elevation, not artwork). The static brand art
   (`public/icons/**`, `docs/design/brand/**`, the `index.html` splash SVG and its 22px radius, the `Wordmark.tsx`
   paths) is untouched **(coordinator: confirm; the alternative is to let the lockup follow the chrome tokens, as in
   the approved library-light shot)**.
5. **Generated outputs and token tests.** Run `npm run tokens`. In `scripts/tokens.test.ts`, update the
   `resolveTokenValue` `bg.app` expectations and any `--font-ui` expectation (keep the `formatCssColorValue`
   `#19182052` formatter case) and add the tests listed under Tests. Hand-update `docs/design/specimen/tokens.css` so
   "covers 100% of specimen CSS custom properties" passes (`node scripts/tokens.ts --compare-specimen` only informs).
6. **Contrast.** Add `Audit.check(section, label, fg, bg, min_ratio)` rows to `docs/design/tools/contrast.py` (light /
   dark ratios with the new values): text.primary on hover 16.47 / 12.59 and on pressed 15.00 / 10.84; icon.primary
   on hover 13.41 / 11.90 and on pressed 12.21 / 10.25; text.secondary on pressed 6.08 / 6.21; text.tertiary on
   surfaceSubtle 4.78 / 4.93; text.accent on surfaceSubtle 5.14 / 6.64; icon.onAccent on accent.solid 5.88 / 8.88
   and on accent.solidHover 7.67 / 11.05; accent.solid at 3:1 (the solid tile) on surface 5.73 / 7.57, on app
   5.63 / 8.88, on the reduced-transparency background 5.73 / 7.57 and on the high-contrast background 5.88 / 8.88;
   border.control on surfaceSubtle 3.04 / 3.23. Every existing row keeps passing. `adapt_custom_ink` and the colour
   helpers stay byte-identical (they feed `scripts/ink-adaptive-golden.py`). Regenerate tokens.md §7 verbatim from
   the output and give the new "SUMMARY: n/m checks PASSED" total (294 today) in the note for the Q2 amendment.
7. **Old palette literals**, in the same commit as the token edit so CI never sees a mix:
   - `index.html`: theme-color metas `#F8F7FC` / `#191820` → `#F9FAFB` / `#101011`; the pre-JS splash style, light
     `#f8f7fc` / `#191820` / `#565169` → `#f9fafb` / `#111114` / `#4e545c`, dark `#191820` / `#f5f3fa` / `#beb8cf` →
     `#101011` / `#f4f4f6` / `#b8bbc4` (`scripts/prejs-splash.test.ts` requires equality with `THEME_COLORS`). The
     splash keeps the system font stack and the 88×88 mark with its 22px radius.
   - `vite.config.ts` manifest `background_color` and `theme_color` → `#F9FAFB`; the `harness.html` metas.
   - `e2e/shell.spec.ts` "[APP-1] passes WCAG 2.2 AA axe checks in light, dark, and reduced-motion modes":
     `rgb(248, 247, 252)` → `rgb(249, 250, 251)` (light and forced light), `rgb(25, 24, 32)` → `rgb(16, 16, 17)`.
   - `e2e/pwa-shell.spec.ts` "[APP-1] pre-JS splash matches theme-color with a lavender 88x88 mark": `expectedBg` and
     the theme-color pair; its `22px` check stays.
   - `e2e/u1-a11y-and-shell.spec.ts` "[SET-1] supports theme modes, reduced transparency, high contrast, and reduced
     motion": `#191820` (twice) and `#F8F7FC` (twice).
   - Ink and paper literals stay (`src/ink/color.ts`, `DEFAULT_TEXT_STYLE`, `DEFAULT_DARK_PAPER`, and the ink,
     b3-ink, u2-sheet, preset and accessor tests).
8. **Inter as the UI face, zero added bytes.** Only the `typography.fontFamily.ui` order changes.
   - Files: the four variable WOFF2 that `src/design/fonts.css` (B0) already declares as `'Inter Variable'` from
     `@fontsource-variable/inter` 5.3.1 (OFL-1.1; ADR-0005 §1 and §9): `inter-latin-wght-normal.woff2` 48,256 B,
     `inter-latin-ext-wght-normal.woff2` 85,068 B, `inter-latin-wght-italic.woff2` 51,832 B and
     `inter-latin-ext-wght-italic.woff2` 91,900 B (277,056 B in total). Weight axis 100–900, `font-display: swap`,
     Fontsource's latin and latin-ext `unicode-range` subsets. Vite hashes them into `dist/assets/` and Workbox
     already precaches them. No opsz axis, no static weights, no preload, no further subsetting.
   - Weights 400, 500, 600 and 700 (`typography.fontWeight`) sit on the axis. Fallback: `-apple-system,
     BlinkMacSystemFont, "Segoe UI", sans-serif`.
   - Budgets unchanged (`scripts/check-bundle.ts`: `INITIAL_JS_GZIP_BUDGET_BYTES`, `EDITOR_JS_GZIP_BUDGET_BYTES`,
     `PRECACHE_RAW_BUDGET_BYTES` 12 MB; PRD §7.1, ADR-0007 §7). The note records precache bytes before and after
     (expect them identical). CSP `font-src 'self' data:` (`scripts/csp.ts`, ADR-0002 §10) is unchanged.
   - Unaffected: B5's `typography.fontFamily.note*`, `--font-note-*`, `fontFileKey` and its font set
     (`src/features/text/pure.test.ts` "font loading names (B5-fix ruling 8)" passes unedited); `--font-wordmark`
     (Plus Jakarta Sans); the static `@fontsource/inter` that PDF export embeds.
   - Licence: the `@fontsource-variable/inter` "where used" cells in `THIRD_PARTY_LICENSES.md` become "primary UI
     chrome face (`typography.fontFamily.ui`) and `noteSans`". The package `LICENSE` carries the OFL text and
     `src/app/settings/licenses.json` already lists it (no regeneration).
   - Release check (2026-12-08): upstream Inter 4.1 (https://github.com/rsms/inter/releases/tag/v4.1,
     https://rsms.me/inter/); Fontsource serves Inter from google/fonts with axes wght 100–900 and opsz 14–32
     (https://fontsource.org/fonts/inter). Which upstream release 5.3.1 packages is **(unverified)**; a font swap on
     a cold iPad boot is **(unverified)** and H1 checks it.
9. **`src/design/cssVars.test.ts`** (vitest node project): it scans `src/**/*.css` and fails on any `var(--name)`
   with no `--name:` declaration there, except `RUNTIME_SET_VARS` (`--nen-*`, `--vv-height`, `--vv-offset-top`,
   `--popover-space`; extend it only with names set from TS, each with a comment) and `KNOWN_UNDEFINED` (file →
   names, built at the merge base, no staleness check). At `1d6470d` that is SmartViews (7 names), `ToolsUi` (11),
   `FormatBar` (2) and `text.module.css` (1); list them all. D4b and D4c fix them without editing the test, and D4d
   empties the map.
10. **Component decisions** in a new `components.md` section "D4 chrome" (and corrections to older passages); D4b and
    D4c build exactly this:

| Element | Decision | Part |
|---|---|---|
| Toolbar islands, selection bar, Pages bar, FormatBar | `--radius-xl` (10px), hairline `var(--glass-border)`, `--shadow-glass` | D4c |
| Icon buttons (`.iconBtn`) | `--radius-md` (8px) everywhere, transparent at rest, `--bg-hover` / `--bg-pressed` **(coordinator: confirm)** | D4c |
| Active tool (`ToolButton` `selected`) | solid `--accent-solid` tile, `--icon-on-accent` icon, ink bar ringed; 8px in a 10px island | D4c |
| Pills, chips, badges, dots, swatches, preset slots, puck, add-page | stay `--radius-full` | D4b, D4c |
| Pinned sidebar (≥ 1024 pt) | flush, full height, 1px `--border-subtle` inline-end hairline; drawer unchanged | D4b |
| Overlays | sheet and dialog 10px, menus and popovers opaque, 60vh cap kept, toast round | D4b |

    The tile's 8px inside a 10px island breaks the concentric rule (6px); follow the approved shots and record the
    exception in tokens.md §5 **(coordinator: confirm)**. direction.css squared only `[data-toolbar-row] button`; the
    global `.iconBtn` choice matches the approved library shot.
11. **KNOWN_ISSUES dispositions** (record them in the note; do not edit the file):
    - "(U1, D4) Text under an open menu shows faintly through the glass material": a deliverable. The opaque material
      removes the cause; D4b (library menus) and D4c (editor menus) assert it; D4d re-checks and proposes Resolved;
      Q2's contrast pass is the final check.
    - "(B3s) … an 8 pt gap needs a ruling because it moves the bar's flip point (V1 or D4)": out of scope for task D4
      (placement logic, not style); owner V1 **(coordinator: confirm)**.
    - "(U1, Q2) A hovered selected SegmentedControl segment shows primary text": D4c fixes it while it rewrites the
      `Forms.module.css` hover colours **(coordinator: confirm; the item names Q2)**.
    - "(U1) WebKit `prefers-reduced-transparency` unverified on iPadOS": out of scope, owner H1.
    - "(CI) `e2e/shell.spec.ts:29` axe contrast flake": out of scope, owner Q2; the new pairs must still pass.
    - "(B13) 175 ms colour lag on a theme switch": out of scope, owner B13; the harness waits with
      `settleTransitions`. "(B9, Q3) 60vh popover-cap case": out of scope, owner Q3; task D4 keeps the cap.
12. **Design docs:** tokens.md (palette, renamed material, §5 radius with the exception, shadows, Inter first, §7
    regenerated); components.md (Deliverable 10); screens 01 (flush sidebar, cards, opaque menus), 02 (islands,
    solid tile, opaque panels) and 03 (opaque 10px tool options, square tiles); README (direction summary with the
    approved shots' paths); ia.md wording. Commit no images.
13. **Note extras:** the exact AGENTS.md line to propose: "Lavender-purple accent (`#9373D1`, light `#BCA5F2`) on
    neutral greys: light theme on `#F9FAFB` with `#FCFCFC` surfaces, dark theme on `#101011` with `#202025`
    surfaces, hairline borders, Inter for UI text"; PRD §7.3 accent ranges (light `#7151B8` 5.63–5.88:1, dark
    `#BCA5F2` 7.57–8.88:1) and every PRD §8 or §10 sentence that names the old backgrounds or the glass; the fate of
    `docs/design/reference/visual-direction.png` **(coordinator: confirm)**: keep it as the brand and accent
    reference and add the approved D4d after-shots as the chrome reference.

## Owner steps

None while D4a builds. D4a changes no icon or glyph (iconography.md §0), so no sheet goes to Kavin; if a token edit
would change an icon's look, or any icon must change, stop and ask the coordinator. The AGENTS.md line and the visual
reference go to Kavin through the coordinator after D4a merges; the builder does not wait for them.

## Heavy-run budget

Two full CI runs, one before review and one after the fix round:
`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5910 -r "$PWD" -c 'timeout 2700 npm run ci'`
(each can wait 30–120 min for a slot). While building: `check-changed.sh`, `npm run tokens`,
`python3 docs/design/tools/contrast.py`, and single-spec runs on `chromium-landscape` at `--workers=2` under
`nice -n 10` (`e2e/d4a-tokens.spec.ts`, and the harness with `D4_SHOTS=before`, then `after-d4a`). No WebKit runs.

## Seams with parallel and later tasks

- **Q1:** nothing shared (Q1 owns `src/app/editor/hud/**` and `playwright.config.ts`). **Q3:** owns KNOWN_ISSUES.
- **S1:** `scripts/tokens.test.ts` and one `THIRD_PARTY_LICENSES.md` cell; CSP stays as S1 audits it.
- **B3e:** no shared file; its CSS reads tokens and takes the new look. **T1**, if still open: D4a edits only the
  literal lines in `e2e/shell.spec.ts` and `e2e/pwa-shell.spec.ts`; the second to merge resolves **(coordinator:
  confirm)**.
- **D4b, D4c:** they build from `tokens.json` and components.md "D4 chrome" and never edit them; requests go to the
  coordinator. **D4d:** takes over `e2e/d4-shots.spec.ts`, `e2e/u1-a11y-and-shell.spec.ts` and `KNOWN_UNDEFINED`,
  and reads `~/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/before/` (workers delete nothing).
- **Q2:** its contrast gate total changes; later token hex changes are proposals (Q2 R3). **V1:** Phase A (after
  D4d, alongside Q2) edits components.md and screens on top of D4a; V1 Deliverable 4 baselines come after D4d.
- **H1:** its checklist Session 1 splash colours become `#F9FAFB` / `#101011` (coordinator amends H1).
- Invariant D4 (ARCHITECTURE §9) is untouched: no model, storage, sync or schema code changes.

## Tests

- `src/design/frozenPalette.test.ts`: "[SET-1] paper, ink, primitive, accent and brand tokens stay frozen through D4".
- `scripts/tokens.test.ts`: "[SET-1] chrome material is opaque with no backdrop in light and dark"; "[SET-1] radius
  scale is 6/8/10/10/10 px with xs and full unchanged"; "[SET-1] --font-ui starts with Inter Variable and keeps the
  system fallback"; "[SET-1] brand mark keys hold the pre-D4 values".
- `src/design/cssVars.test.ts`: "[APP-1] every var() in src CSS is declared, runtime-set or a listed D4 offender".
- `e2e/d4a-tokens.spec.ts` (`chromium-landscape`): "[SET-1] app and surface colours are neutral in light and dark";
  "[SET-1] reduced transparency and high contrast still override the chrome material"; "[SET-1] UI chrome computes
  Inter Variable and note fonts are unchanged"; "[APP-1] the brand mark keeps its radii and colours in light and
  dark" (find the lockup by role and name in `Wordmark.tsx`); "[APP-1] library, editor and tool options pass axe
  WCAG 2.2 AA in light and dark".
- `contrast.py` passes every row. Green and unedited: `scripts/prejs-splash.test.ts`, `scripts/check-dist.test.ts`,
  `src/features/text/pure.test.ts`, ink parity, `adaptiveGolden.ts`, the `[SET-1]` RT, HC and reduced-motion checks,
  the b5-text frame shadow and the b3s opacity checks.

## Out of scope

Component CSS (D4b, D4c); geometry, the after set and the contrast re-check (D4d); the full accessibility audit
(Q2); committed baselines (V1 Deliverable 4); icon changes (V1, with a sheet to Kavin); Inter and RT on a real iPad
(H1); KNOWN_ISSUES edits (Q3, then the coordinator); the 8 pt selection-menu gap (V1); AGENTS.md and PRD edits
(coordinator).

## Acceptance checklist

- [ ] Commit 1 holds the harness and the fixture; `.shots/D4/before/` has 11 PNGs taken before any token edit.
- [ ] Every row of the token table is applied; `npm run tokens` output is committed; nothing else changed in tokens.
- [ ] `frozenPalette.test.ts` passes against the fixture; `adaptiveGolden.ts`, `src/ink/**` and paper literals show
      no diff; the brand mark computes its old radii and colours in light and dark.
- [ ] `contrast.py` passes every row; tokens.md §7 matches its output; the note gives the new total.
- [ ] `index.html`, `vite.config.ts`, `harness.html` and the three E2E specs use the new background pair; the
      `prejs-splash` and `pwa-shell` 22px checks pass unedited.
- [ ] `--font-ui` starts with Inter Variable; no dependency, `fonts.css` or CSP change; precache bytes unchanged.
- [ ] `cssVars.test.ts` passes with `KNOWN_UNDEFINED` listing exactly the 21 names found at the merge base.
- [ ] components.md "D4 chrome", tokens.md, screens 01–03, README and ia.md updated; `git diff --name-only` stays
      inside Allowed paths.
- [ ] axe WCAG 2.2 AA passes in light and dark; both CI runs green; `.shots/D4/after-d4a/` captured.

## Hand-off extras

The note gives: the token table as applied (any deviation with its reason), the contrast total, the precache bytes
before and after, the `KNOWN_UNDEFINED` list, the paths of `.shots/D4/before/` and `.shots/D4/after-d4a/`, the
proposed AGENTS.md line and PRD amendments, and the KNOWN_ISSUES dispositions of Deliverable 11.

## Names used

`D4_SHOTS`, `.shots/D4/<label>/`, `frozenPalette.fixture.json`, `RUNTIME_SET_VARS`, `KNOWN_UNDEFINED`,
`bg.brandMarkSheet`, `bg.brandMarkFold`, `border.brandMark`, `border.brandMarkContainer` (CSS names as `semanticGroups`
generates them), `--glass-{bg,backdrop,border,inner-highlight,rt-bg,rt-border,rt-scrim,hc-bg,hc-border}`,
`--radius-{xs,sm,md,lg,xl,2xl,full}`, `--shadow-{sm,md,lg,glass,page}`, `--font-ui`, `--font-wordmark`,
`--font-note-*`, `--accent-{solid,solid-hover}`, `--icon-on-accent`, "chrome panel material", "D4 chrome".

## Coordinator rulings

None yet; the coordinator adds rulings here (`docs/notes/rulings-D4a.md`).
