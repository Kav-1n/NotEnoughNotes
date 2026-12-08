# D4a — D4 apply part A: tokens, Inter and design docs

- **Agent/model:** `gemini-4-neon` (high; owner UI rule, 2026-12-08)
- **Worktree:** `d4a-tokens`, a new child branch of `Kav1n/feat-notenoughnotes-ipad-app`
- **Reviewer:** `claude-opus-5-5` (high), review file `reviews/D4a-review.md`
- **E2E port:** `5910` (`E2E_PORT=5910`, `E2E_WORKERS=2`)
- **Date:** 2026-12-08
- **Depends on:** feature-complete: every wave-3 task merged (`B3e` may still run; it owns no file listed here)
- **Blocks:** `D4b` and `D4c` (and through them `D4d`, `Q2` and `V1`)
- **Runs alongside:** `Q1`, `Q3`, `S1` and `B3e` (STATUS "Exact next steps"; file overlaps in Seams). Never alongside
  `Q2` or `V1`: they audit and document the look this task sets.

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal

Apply the owner's pick from task D4, direction 3 "Tldraw Ink" with the lavender accent (`tldraw-ink-lavender`), at
the token layer: neutral greys (`#F9FAFB` / `#101011`), opaque surfaces (`#FCFCFC` / `#202025`) with hairline borders,
a 6/8/10 px radius scale, flatter shadows and Inter first in the UI font stack. Update the design docs and the tests
that read them, record the component decisions D4b and D4c build, and capture the before shots. Paper, ink, page
templates, the brand mark, icons and features stay as they are; the only component CSS touched is the brand-mark pin.

## Read

1. The direction, read-only (`git show f991e42:<path>`; never check it out, merge it or copy it wholesale):
   `docs/design/directions/README.md` §1–2, §7 Part A, §8; `tldraw-ink-lavender/direction.css` (the only source of
   the shadow values); `inventory.md`; `verify_contrast.py`; `docs/notes/D4.md`; `e2e/d4-shots.spec.ts`. Approved
   shots: `~/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/{tldraw-ink-lavender,before}/`.
2. `docs/design/tokens.json`, `tokens.md` (material, §5, §7), `components.md`, `screens/01-03`, `iconography.md` §0,
   `scripts/tokens.ts` (`formatSemanticCssColor`, `semanticGroups`, the reduced-transparency and high-contrast
   hooks), `scripts/check-bundle.ts`, `scripts/csp.ts`, `src/design/fonts.css` and every file in Allowed paths.
3. ADR-0002 §7 and §10, ADR-0005 §1 and §9, ADR-0007 §7; PRD §7.1, §7.3, §8, §10; ARCHITECTURE §9; KNOWN_ISSUES.

## Allowed paths

- `docs/design/tokens.json`, then the generated `src/design/tokens.css` and `src/design/tokens.ts` (`npm run tokens`;
  never hand-edit); `src/design/global.css` only if it holds an old palette literal (expect no diff).
- `scripts/tokens.test.ts`; `docs/design/tools/contrast.py` (new `Audit.check` rows); `docs/design/specimen/tokens.css`.
- `docs/design/README.md`, `tokens.md`, `components.md`, `ia.md` (sentences naming the old material or colours; never
  §8) and `docs/design/screens/{01-library,02-editor,03-tool-options}.md`.
- Old palette literals only: `index.html` (theme-color metas, `<style id="nen-prejs-splash-style">`), `harness.html`
  (metas), `vite.config.ts` (manifest colours) and the E2E lines of Deliverable 7.
- Named exception: the mark rules of `src/ui/brand/Wordmark.module.css` (Deliverable 4).
- New: `src/design/frozenPalette.test.ts`, `src/design/frozenPalette.fixture.json`, `src/design/cssVars.test.ts`,
  `e2e/d4-shots.spec.ts`, `e2e/d4a-tokens.spec.ts`. Also `THIRD_PARTY_LICENSES.md` (the Inter "where used" cells
  only) and `docs/notes/D4a.md`.

**Not yours:** every other `*.module.css` (D4b, D4c); `scripts/tokens.ts` (stop and ask if the generator must change);
`src/design/fonts.css`; `src/app/theme/theme.css` (B13); `scripts/prejs-splash.test.ts`, `scripts/check-dist.test.ts`,
`src/app/shell.test.tsx` (pass unedited); `src/ink/**`, `src/ui/paper/**`, `src/test/ink/adaptiveGolden.ts`,
`scripts/ink-adaptive-golden.py`; icons and brand art (`src/ui/icons/**`, `docs/design/brand/**`, `public/icons/**`,
`iconography.md`); `toolbar-rows.json`, `docs/design/mockups/**`, `docs/design/reference/**`; `package.json` and the
lockfile; `playwright.config.ts` (Q1, V1 R6); `e2e/support/**` (T1); `docs/KNOWN_ISSUES.md` (Q3, then the
coordinator); `AGENTS.md`, `docs/PRD.md` and the other coordinator files (propose changes in your note).

## Deliverables

1. **Before set and frozen fixture first** (commit 1, before any token edit). Port the direction harness as
   `e2e/d4-shots.spec.ts`: no CSS injection, no `bypassCSP`; `test.skip` unless `D4_SHOTS=<label>` is set and the
   project is `chromium-landscape`; output `.shots/D4/<label>/`; the direction's seed (folders "Fall 2026" and "Work &
   Projects", notebook "MATH 204 — Lecture 14"); `settleTransitions` after every theme switch. Eleven shots: the
   direction's `library-light-1180x820`, `library-light-820x1180`, `sheet-light-1180x820`, `editor-light-1180x820`,
   `tool-options-light-1180x820`, `editor-dark-1180x820`, plus `library-dark-1180x820`, `library-light-1024x768`,
   `library-drawer-light-820x1180`, `editor-light-320x800`, `sheet-dark-1180x820`. Run `D4_SHOTS=before` on the merge
   base and generate Deliverable 3's fixture there.
2. **Token deltas** in `docs/design/tokens.json` (README §8; shadows from `direction.css`). New colours are literal
   hexes in `color.semantic.*`, as `icon.primary` and `border.glass` already are; never change `color.primitive.*` and
   add no ramp (`formatSemanticCssColor` emits `var(--nen-*)` only for aliases).

| tokens.json path (`*` = light and dark) | Light: old → new | Dark: old → new |
|---|---|---|
| `typography.fontFamily.ui` | `-apple-system, BlinkMacSystemFont, Inter Variable, Inter, Segoe UI, sans-serif` → `Inter Variable, Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif` | same (one value) |
| `color.semantic.*.bg.app` | `#F8F7FC` → `#F9FAFB` | `#191820` → `#101011` |
| `bg.surface` / `bg.surfaceElevated` | `#FFFFFF` / `#FCFBFE` → `#FCFCFC` | `#222129` / `#2B2936` → `#202025` |
| `bg.surfaceSubtle` | `#F0EEF7` → `#EDF0F2` | `#1D1C24` → `#2A2A32` |
| `bg.hover` / `bg.pressed` | `#F5F2FD` / `#EBE4FA` → `#EDF0F2` / `#E1E6EA` | `#332E45` / `#2E234A` → `#2C2C35` / `#363642` |
| `bg.scrim` | `#19182052` → `#11111433` | `#08070DA6` → `#00000085` |
| `text.primary` / `icon.primary` | `#191820` / `#2D2A3A` → `#111114` / `#232529` | `#F5F3FA` / `#EAE6F5` → `#F4F4F6` / `#ECEEF2` |
| `text.secondary`, `icon.secondary` | `#565169` → `#4E545C` | `#BEB8CF` → `#B8BBC4` |
| `text.tertiary` | `#6D6882` → `#636A73` | `#9A93B0` → `#9498A3` |
| `text.onAccent`, `icon.onAccent` | `#FFFFFF` (kept) | `#191820` → `#101011` |
| `border.subtle` / `border.glass` | `#D6D2E3` / `#9373D138` → `#E5E7EB` | `#322F3F` / `#BCA5F22E` → `#2E2E36` |
| `border.control` | `#8C85A3` → `#848A93` (see below) | `#7A748F` → `#747885` |
| `status.danger` / `status.dangerBg` | `#B5263B` / `#FCEAEF` → `#B81414` / `#FDECEC` | `#F77A8D` / `#3A1C23` → `#FF7B7B` / `#3B181A` |
| `material.glass.*.background` / `.backdropFilter` | `linear-gradient(180deg, rgba(252, 251, 254, 0.93) 0%, rgba(240, 235, 252, 0.90) 100%)` → `#FCFCFC`; `blur(20px) saturate(160%)` → `none` | `linear-gradient(180deg, rgba(44, 39, 60, 0.90) 0%, rgba(32, 30, 42, 0.87) 100%)` → `#202025`; `blur(22px) saturate(170%)` → `none` |
| `material.glass.*.border` / `.baseColor` / `.alpha` | `1px solid rgba(147, 115, 209, 0.24)` → `1px solid #DFE3E8`; `#F7F5FD` / `0.91` → `#FCFCFC` / `1` | `1px solid rgba(188, 165, 242, 0.20)` → `1px solid #32323C`; `#242130` / `0.88` → `#202025` / `1` |
| `material.glass.reducedTransparency` | `lightBg` `#F2EFFA` → `#FCFCFC`; `lightBorder` `#CFC7E3` → `#DFE3E8`; `lightScrim` `#E5E2F0` → `#E1E6EA` | `darkBg` `#2A2736` → `#202025`; `darkBorder` `#4B4561` → `#32323C`; `darkScrim` `#111017` → `#101011` |
| `material.glass.highContrast` | `lightBg` `#FFFFFF` kept; `lightBorder` `#191820` → `#111114`; `lightFocusRing` `#5E40A3` kept | `darkBg` `#191820` → `#101011`; `darkBorder` `#F5F3FA` → `#F4F4F6`; `darkFocusRing` `#D4C4FA` kept |
| `shadow.*.glass` | `0 8px 28px rgba(42, 31, 76, 0.10), 0 1px 3px rgba(25, 24, 32, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.85)` → `0 1px 3px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.03)` | `0 12px 32px rgba(0, 0, 0, 0.48), 0 2px 6px rgba(0, 0, 0, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.09)` → `0 2px 8px rgba(0, 0, 0, 0.42)` |
| `shadow.*.sm` | `0 1px 2px rgba(25, 24, 32, 0.05), 0 1px 3px rgba(25, 24, 32, 0.04)` → `0 1px 1px rgba(0, 0, 0, 0.04)` | `0 1px 3px rgba(0, 0, 0, 0.32)` → `0 1px 2px rgba(0, 0, 0, 0.30)` |
| `shadow.*.md` | `0 6px 20px rgba(25, 24, 32, 0.08), 0 1px 3px rgba(25, 24, 32, 0.05)` → `0 2px 6px rgba(0, 0, 0, 0.08)` | `0 8px 24px rgba(0, 0, 0, 0.44), 0 2px 6px rgba(0, 0, 0, 0.28)` → `0 4px 12px rgba(0, 0, 0, 0.36)` |
| `shadow.*.lg` | `0 16px 40px rgba(25, 24, 32, 0.12), 0 3px 8px rgba(25, 24, 32, 0.06)` → `0 8px 24px rgba(0, 0, 0, 0.12)` | `0 20px 48px rgba(0, 0, 0, 0.58), 0 4px 12px rgba(0, 0, 0, 0.36)` → `0 12px 28px rgba(0, 0, 0, 0.48)` |
| `radius.sm`, `.md`, `.lg`, `.xl`, `.2xl` | `8px`, `12px`, `16px`, `20px`, `26px` → `6px`, `8px`, `10px`, `10px`, `10px` | same (one value) |

   - Unchanged: `color.primitive.*`, `bg.selected`, `text.accent*`, `icon.accent*`, `accent.*`, `border.accent`,
     `focus.*`, `text.disabled`, `icon.disabled`, other `status.*`, `radius.xs` (6px) and `.full`, `shadow.*.page`,
     `material.glass.*.innerHighlight` (D4b drops it from the one shadow list using it), paper, ink, `space`,
     `size`, `motion`, `zIndex`, `breakpoint` and the other `typography` values.
   - `border.control` light: README §8's `#858B94` is 2.999:1 on the new `bg.surfaceSubtle`; use `#848A93` (3.04:1 on
     surfaceSubtle, 3.39:1 on surface, 3.33:1 on app) **(confirmed)**. The `reducedTransparency` and
     `highContrast` rows are not in README §8; they apply the same neutral mapping **(confirmed)**.
   - Update every `$description` citing an old hex or ratio; `meta.version` 1.0.0 → 1.1.0, `meta.date` → the build
     date. Keep the `--glass-*` names (docs: "chrome panel material, formerly Lavender Glass") and the hooks' selectors.
3. **Paper, ink and template guard.** Repoint the paper group's `surfaceSubtle` and `borderControl` (aliases of
   `bg.surfaceSubtle` and `border.control` today) to the primitives holding today's values: light `neutral.100`
   (`#F0EEF7`) and `neutral.400` (`#8C85A3`), dark `neutral.900` (`#1D1C24`) and `neutral.650` (`#7A748F`).
   `frozenPalette.test.ts` compares against `frozenPalette.fixture.json` (made at the merge base): resolved values of
   `paper.*`, `ink.*`, `PAPER_TOKENS` and `INK_TOKENS` (B14p's `laser` included); raw `color.primitive.*`, `accent.*`,
   `focus.*`, `bg.selected`, `border.accent`, `space`, `size` (`touchMin` 44px, sidebar widths), `motion`, `zIndex`,
   `breakpoint`, `typography.fontWeight`, `typography.scale`, `meta.brandName` and `meta.brandSubtitle`. ADR-0002 §7
   ink parity keeps guarding `src/ink/color.ts`.
4. **Brand mark pinned** (`Wordmark.module.css`, mark rules only). It reads chrome tokens: `.mark` `--radius-md`,
   `.compact .mark` `--radius-sm`, `.hero .mark` `--radius-xl`; the `.markContainer`, `.markSheet` and `.markFold`
   colours come from `--border-glass`, `--bg-surface`, `--bg-surface-subtle` and `--border-subtle` (the new dark fold
   `#2A2A32` would be lighter than the sheet `#202025`). Pin the radii to `12px`, `8px` and `20px` (comment citing
   this spec) and repoint the colours to four new keys in existing semantic groups, which `semanticGroups` emits
   unchanged: `bg.brandMarkSheet` (`#FFFFFF` / `#222129`), `bg.brandMarkFold` (`#F0EEF7` / `#1D1C24`),
   `border.brandMark` (`#D6D2E3` / `#322F3F`), `border.brandMarkContainer` (`#9373D138` / `#BCA5F22E`); the hero
   `--shadow-md` follows the tokens. Brand art (`public/icons/**`, `docs/design/brand/**`, the splash SVG,
   `Wordmark.tsx` paths) is untouched **(confirmed: ruling 3)**.
5. **Generated outputs and token tests.** Run `npm run tokens`. In `scripts/tokens.test.ts`, update the
   `resolveTokenValue` `bg.app` and any `--font-ui` expectations (keep the `formatCssColorValue` `#19182052` case) and
   add the Tests below. Hand-update `docs/design/specimen/tokens.css` so "covers 100% of specimen CSS custom
   properties" passes.
6. **Contrast.** Add `Audit.check(section, label, fg, bg, min_ratio)` rows to `contrast.py` (light / dark ratios):
   text.primary on hover 16.47 / 12.59 and pressed 15.00 / 10.84; icon.primary on hover 13.41 / 11.90 and pressed
   12.21 / 10.25; text.secondary on pressed 6.08 / 6.21; text.tertiary and text.accent on surfaceSubtle 4.78 / 4.93
   and 5.14 / 6.64; icon.onAccent on accent.solid 5.88 / 8.88 and accent.solidHover 7.67 / 11.05; accent.solid at 3:1
   (the solid tile) on surface 5.73 / 7.57, app 5.63 / 8.88, RT background 5.73 / 7.57, HC background 5.88 / 8.88;
   border.control on surfaceSubtle 3.04 / 3.23. Existing rows keep passing; `adapt_custom_ink` and the colour helpers
   stay byte-identical (they feed `scripts/ink-adaptive-golden.py`). Regenerate tokens.md §7 from the output; the note
   gives the new "SUMMARY: n/m checks PASSED" total (294 today) for the Q2 amendment.
7. **Old palette literals**, in the token commit so CI never sees a mix: `index.html` theme-color metas and pre-JS
   splash style (background, text and secondary colours → the new `bg.app`, `text.primary` and `text.secondary`, lower
   case, as `prejs-splash.test.ts` requires equality with `THEME_COLORS`; the system font stack and the 88×88 mark
   with its 22px radius stay); `vite.config.ts` `background_color` and `theme_color` → `#F9FAFB`; the `harness.html`
   metas. E2E literals: `shell.spec.ts` (`rgb(248, 247, 252)` → `rgb(249, 250, 251)`, `rgb(25, 24, 32)` →
   `rgb(16, 16, 17)`), `pwa-shell.spec.ts` (`expectedBg` and the theme-color pair; the 22px check stays) and
   `u1-a11y-and-shell.spec.ts` "[SET-1] supports theme modes, …" (`#191820`, `#F8F7FC`). Ink and paper literals stay
   (`src/ink/color.ts`, `DEFAULT_TEXT_STYLE`, `DEFAULT_DARK_PAPER`, the ink, b3-ink, u2-sheet and preset tests).
8. **Inter as the UI face, zero added bytes.** Only the `typography.fontFamily.ui` order changes.
   - Files: the four variable WOFF2 that `src/design/fonts.css` already declares as `'Inter Variable'` from
     `@fontsource-variable/inter` 5.3.1 (OFL-1.1; ADR-0005 §1, §9): `inter-latin-wght-normal.woff2` 48,256 B,
     `inter-latin-ext-wght-normal.woff2` 85,068 B, `inter-latin-wght-italic.woff2` 51,832 B and
     `inter-latin-ext-wght-italic.woff2` 91,900 B (277,056 B); weight axis 100–900, `font-display: swap`,
     Fontsource's latin and latin-ext `unicode-range` subsets. Vite hashes them into `dist/assets/` and Workbox
     already precaches them. No opsz axis, static weights, preload or extra subsetting; weights 400/500/600/700
     (`typography.fontWeight`) sit on the axis; fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
   - Budgets unchanged (`scripts/check-bundle.ts` `PRECACHE_RAW_BUDGET_BYTES` 12 MB and the JS gzip budgets; PRD
     §7.1, ADR-0007 §7): the note records precache bytes before and after (expect equal). CSP `font-src 'self' data:`
     (`scripts/csp.ts`, ADR-0002 §10) is unchanged.
   - Unaffected: B5's `typography.fontFamily.note*`, `--font-note-*`, `fontFileKey` and font set (`pure.test.ts`
     "font loading names (B5-fix ruling 8)" passes unedited), `--font-wordmark`, and the static `@fontsource/inter`
     files PDF export embeds.
   - Licence: the `@fontsource-variable/inter` "where used" cell in `THIRD_PARTY_LICENSES.md` becomes "primary UI
     chrome face (`typography.fontFamily.ui`) and `noteSans`"; the package `LICENSE` carries the OFL text;
     `src/app/settings/licenses.json` already lists it.
   - Release (checked 2026-12-08): Inter 4.1 (https://github.com/rsms/inter/releases/tag/v4.1, https://rsms.me/inter/);
     Fontsource ships wght 100–900 and opsz 14–32 (https://fontsource.org/fonts/inter). The upstream release inside
     5.3.1 and the cold-boot swap on an iPad are **(unverified)**; H1 checks the swap.
9. **`src/design/cssVars.test.ts`** (vitest node project) scans `src/**/*.css` and fails on any `var(--name)` with no
   `--name:` declaration, except `RUNTIME_SET_VARS` (names set from TS, each commented with its setter: today
   `--nen-zoom`, `--nen-box-light`, `--nen-box-dark`, `--vv-height`, `--vv-offset-top`, `--popover-space`) and
   `KNOWN_UNDEFINED` (file → names, built at the merge base; no staleness check). At `d700294`: `SmartViews.module.css`
   7 names, `ToolsUi.module.css` 10, `FormatBar.module.css` 2, `text.module.css` 1. D4b and D4c fix them without
   editing the test; D4d empties the map.
10. **Component decisions** in a new components.md section "D4 chrome", with the older passages corrected (§1.2's
    Selected state becomes the solid tile; the 12×3 pt ink bar stays). D4b and D4c build exactly this:

| Element | Decision | Part |
|---|---|---|
| Toolbar islands, selection bar, recolor palette, FormatBar, page drawer | `--radius-xl` (10px), hairline `var(--glass-border)`, `--shadow-glass` | D4c |
| Icon buttons (`.iconBtn` and module-local icon-only buttons) | `--radius-md` (8px) everywhere, transparent at rest, `--bg-hover` / `--bg-pressed` **(confirmed)** | D4c |
| Active tool (`ToolButton` `selected`) | solid `--accent-solid` tile, `--icon-on-accent` icon, ink bar ringed; 8px in a 10px island | D4c |
| Pills, chips, badges, dots, swatches, preset slots, puck, page indicator | stay `--radius-full` | D4b, D4c |
| Pinned sidebar (≥ 1024 pt) | flush, full height, 1px `--border-subtle` inline-end divider; drawer unchanged | D4b |
| Overlays | sheet and dialog 10px, menus and popovers opaque, 60vh cap kept, toast round | D4b |

    The 8px tile in a 10px island breaks the concentric rule (6px); follow the approved shots and record the exception
    in tokens.md §5 **(confirmed)**. direction.css squared only `[data-toolbar-row] button`; the global
    `.iconBtn` choice matches the approved library shot.
11. **KNOWN_ISSUES dispositions** (in the note; do not edit the file): "(U1, D4) Text under an open menu shows faintly
    through the glass material" is a deliverable (the opaque material removes the cause; D4b and D4c assert it, D4d
    proposes Resolved, Q2's contrast pass is the final check). The B3s "8 pt gap … (V1 or D4)" item: out of scope,
    owner V1 (placement, not style) **(confirmed)**. "(U1, Q2)" SegmentedControl hover: D4c
    **(confirmed)**. Out of scope: WebKit reduced transparency on iPadOS (H1), the `shell.spec.ts:29` axe
    flake (Q2; the new pairs must pass), the 175 ms theme-switch lag (B13), the 60vh popover-cap case (Q3).
12. **Design docs:** tokens.md (palette, renamed material, §5 with the exception, shadows, Inter first, §7);
    components.md (Deliverable 10); screens 01 (flush sidebar, cards, opaque menus), 02 (islands, solid tile, opaque
    panels), 03 (opaque 10px tool options, 8px option tiles); README (summary and approved shot paths); ia.md wording.

## Owner steps

None. D4a changes no icon or glyph (iconography.md §0), so no sheet goes to Kavin; if one must change, stop and ask
the coordinator. The Hand-off extras proposals reach Kavin through the coordinator after merge; nobody waits on them.

## Heavy-run budget

Two full CI runs, one before review and one after the fix round:
`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5910 -r "$PWD" -c 'timeout 2700 npm run ci'`.
While building: `check-changed.sh`, `npm run tokens`, `python3 docs/design/tools/contrast.py`, and single-spec runs on
`chromium-landscape` at `--workers=2` under `nice -n 10` (`e2e/d4a-tokens.spec.ts`; the harness with
`D4_SHOTS=before`, then `after-d4a`). No WebKit runs.

## Seams with parallel and later tasks

- **Q1, Q3, B3e:** no shared file; the note says the chrome lost its backdrop blur (for Q1's perf notes); Q3 owns
  KNOWN_ISSUES while it runs; B3e's CSS takes the new tokens.
- **S1:** `scripts/tokens.test.ts` and one licence cell; CSP stays as S1 audits it. **T1**, if open: only the
  Deliverable 7 lines of `shell.spec.ts` and `pwa-shell.spec.ts` overlap; the second to merge resolves them.
- **D4b, D4c** build from `tokens.json` and "D4 chrome" and never edit them. **D4d** takes over `e2e/d4-shots.spec.ts`
  and `KNOWN_UNDEFINED` and reads `~/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/before/`.
- **Q2:** its gate total (294) changes; later hex changes are proposals (Q2 R3). **V1:** Phase A (after D4d, alongside
  Q2) edits components.md and the screens on top of D4a; V1 Deliverable 4 comes after Q2 (V1 R1). **H1:** its
  Session 1 splash colours become `#F9FAFB` / `#101011` (the coordinator amends H1).
- Invariant D4 (ARCHITECTURE §9) is untouched: no model, storage, sync or schema code changes.

## Tests

- `src/design/frozenPalette.test.ts`: "[SET-1] paper, ink, primitive, size and brand tokens stay frozen through D4".
- `scripts/tokens.test.ts`: "[SET-1] chrome material is opaque with no backdrop in light and dark"; "[SET-1] radius
  scale is 6/8/10/10/10 px with xs and full unchanged"; "[SET-1] --font-ui starts with Inter Variable and keeps the
  system fallback"; "[SET-1] brand mark keys hold the pre-D4 values".
- `src/design/cssVars.test.ts`: "[APP-1] every var() in src CSS is declared, runtime-set or a listed D4 offender".
- `e2e/d4a-tokens.spec.ts` (`chromium-landscape`): "[SET-1] app and surface colours are neutral in light and dark";
  "[SET-1] reduced transparency and high contrast still override the chrome material"; "[SET-1] UI chrome computes
  Inter Variable and note fonts are unchanged"; "[APP-1] the brand mark keeps its radii and colours in light and dark";
  "[APP-1] library, editor and tool options pass axe WCAG 2.2 AA in light and dark".
- `contrast.py` passes every row. Green and unedited: `prejs-splash.test.ts`, `check-dist.test.ts`, `pure.test.ts`,
  ink parity, `adaptiveGolden.ts`, the `[SET-1]` RT, HC and reduced-motion checks, the b5-text and b3s style checks.

## Out of scope

Component CSS (D4b, D4c); geometry, the after set and the contrast re-check (D4d); the full audit (Q2); baselines (V1
Deliverable 4); icons (stop and ask); real-iPad checks (H1); the Not yours files and Deliverable 11's other owners.

## Acceptance checklist

- [ ] Commit 1 holds the harness and the fixture; `.shots/D4/before/` has 11 PNGs taken before any token edit.
- [ ] Every token-table row is applied and the `npm run tokens` output committed; nothing else in tokens changed.
- [ ] `frozenPalette.test.ts` passes; `adaptiveGolden.ts`, `src/ink/**` and paper literals show no diff; the brand
      mark computes its old radii and colours in light and dark.
- [ ] `contrast.py` passes every row; tokens.md §7 matches its output; the note gives the new total.
- [ ] The splash, metas, manifest and three E2E specs use the new background pair; the 22px checks pass unedited.
- [ ] `--font-ui` starts with Inter Variable; no dependency, `fonts.css` or CSP change; precache bytes unchanged.
- [ ] `cssVars.test.ts` passes with `KNOWN_UNDEFINED` listing exactly the hits found at the merge base.
- [ ] "D4 chrome", tokens.md, screens 01–03, README and ia.md updated; `git diff --name-only` inside Allowed paths.
- [ ] axe WCAG 2.2 AA passes in light and dark; both CI runs green; `.shots/D4/after-d4a/` captured.

## Hand-off extras

The note gives the token table as applied (deviations with reasons), the contrast total, precache bytes before and
after, the `KNOWN_UNDEFINED` list, the `.shots/D4/before/` and `after-d4a/` paths, the Deliverable 11 dispositions, and
three proposals for the coordinator: the AGENTS.md line "Lavender-purple accent (`#9373D1`, light `#BCA5F2`) on neutral
greys: light theme on `#F9FAFB` with `#FCFCFC` surfaces, dark theme on `#101011` with `#202025` surfaces, hairline
borders, Inter for UI text"; the PRD §7.3 accent ranges (light `#7151B8` 5.63–5.88:1, dark `#BCA5F2` 7.57–8.88:1) and
every PRD §8 or §10 sentence naming the old backgrounds or the glass; and `docs/design/reference/visual-direction.png`
staying the brand and accent reference while D4d's approved after set becomes the chrome reference
**(confirmed)**.

## Names used

`D4_SHOTS`, `.shots/D4/<label>/`, `frozenPalette.fixture.json`, `RUNTIME_SET_VARS`, `KNOWN_UNDEFINED` (new here);
`PAPER_TOKENS`, `INK_TOKENS`, `THEME_COLORS`, `BRAND_META` (`src/design/tokens.ts`); `bg.brandMarkSheet`,
`bg.brandMarkFold`, `border.brandMark`, `border.brandMarkContainer` (new; CSS names as `semanticGroups` makes them);
`--glass-{bg,backdrop,border,inner-highlight,rt-bg,rt-border,rt-scrim,hc-bg,hc-border}`, `--radius-*`,
`--shadow-{sm,md,lg,glass,page}`, `--font-ui`, `--font-wordmark`, `--font-note-*`, `--accent-{solid,solid-hover}`,
`--icon-on-accent` (`src/design/tokens.css`); "chrome panel material", "D4 chrome" (new doc terms).

## Coordinator rulings

Rulings of 2026-12-08 on the drafter's points marked "coordinator: confirm". They bind D4a, D4b, D4c and D4d.

1. Light `border.control` is `#848A93` (3.04:1 on `bg.surfaceSubtle`), not README §8's `#858B94` (2.999:1).
2. The `reducedTransparency` and `highContrast` material rows follow the same neutral mapping.
3. The brand mark stays pinned with the four new keys (Deliverable 4). Brand identity does not follow a chrome
   restyle, and changing the mark is a brand-art change that needs Kavin's real-size sheet first. D4d's hand-off
   names the pinned mark as a difference from the approved shot.
4. `.iconBtn` and module-local icon-only buttons are 8px everywhere.
5. The 8px tile in a 10px island is accepted and recorded as a concentric-rule exception in tokens.md §5.
6. The solid accent tile marks only the active tool (`ToolButton` `selected`); pressed toggles do not use it.
7. The SegmentedControl hover fix moves from Q2 to D4c (KNOWN_ISSUES now says "(U1, D4c)").
8. The B3s 8 pt selection-menu gap stays with V1 (placement, not style).
9. For a file shared with T1 or S1, the second task to merge resolves the conflict and says so in its note.
10. `visual-direction.png` stays the brand and accent reference. D4d's approved after set becomes the chrome
    reference only after Kavin approves it; the AGENTS.md line and the PRD sentences change only after his answer,
    through the coordinator.
11. D4d makes no V1 baselines; V1 Deliverable 4 makes them (TASKS.md is corrected).
12. Each part fixes only the E2E assertions its own restyle breaks. Its note lists each one (file:line, old → new,
    reason). An exact value may become the new exact value; no assertion is loosened, skipped or deleted.
13. The pinned sidebar's nav takes the drawer's padding so the lockup clears the window controls (R10). The lockup
    sitting about 52 pt lower than in the approved shot is a deliberate deviation: D4b's note and D4d's hand-off
    name it.
14. The sidebar widths stay 268 and 288 (`size.sidebarRegular`, `size.sidebarWide`).
15. The high-contrast sidebar divider is 2px.
16. SmartViews `.dateInput` and ToolsUi `.hexInput` use `--border-control` (WCAG 1.4.11).
17. Coordinator follow-ups, not part of any D4 part: H1.md's splash colours and V1.md's reference image are amended
    after D4a merges, and Q2.md's 294/294 total after D4a's note gives the new one. The undefined CSS variables,
    the installHint shadow and `.hexInput` are listed in KNOWN_ISSUES now.
