# D4b — D4 apply part B: Library shell and flush sidebar

- **Agent/model:** `gemini-4-neon` (high; owner UI rule, 2026-12-08)
- **Worktree:** `d4b-library`, a new child branch of `Kav1n/feat-notenoughnotes-ipad-app`
- **Reviewer:** `claude-opus-5-5` (high), review file `reviews/D4b-review.md`
- **E2E port:** `5911` (`E2E_PORT=5911`, `E2E_WORKERS=2`)
- **Date:** 2026-12-08
- **Depends on:** `D4a` merged (tokens, components.md "D4 chrome", `src/design/cssVars.test.ts`, the before set)
- **Blocks:** `D4d`
- **Runs alongside:** `D4c` (disjoint files, see Allowed paths) and whichever of `Q1`, `Q3`, `S1` and `B3e` are still
  open (no shared file). Never alongside `Q2` or V1 Phase B (see Seams).

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal

Build direction 3 ("Tldraw Ink", lavender accent) on the Library side of the app: the pinned sidebar becomes a flush,
full-height panel with a hairline divider, menus and popovers read as opaque panels, and every Library, overlay,
sync, keyboard and settings module reads only declared tokens. Most of the look arrives through D4a's tokens; this
part changes the few rules the tokens cannot reach and proves the result in light, dark, high contrast and reduced
transparency. No icon, string, behaviour or layout logic changes.

## Read

1. `docs/notes/D4a.md` and the merged `docs/design/components.md` "D4 chrome" table (binding), `tokens.md`
   (material, §5, §7), `screens/01-library.md`.
2. The direction, read-only: `git show f991e42:docs/design/directions/README.md` §7 (Part B) and §8 (main risk);
   `git show f991e42:docs/design/directions/tldraw-ink-lavender/direction.css` (the flush-sidebar block).
3. The approved shots `~/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/tldraw-ink-lavender/` and the before
   set `~/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/before/`.
4. `src/app/library/Library.module.css` (sidebar, drawer and menu rules), `src/ui/overlays/Overlays.module.css`, the
   generated high-contrast and reduced-transparency hooks in `src/design/tokens.css`, `e2e/support/geometry.ts`
   (`auditPageGeometry`, `expectGeometryPass`).
5. `docs/KNOWN_ISSUES.md` item "(U1, D4) Text under an open menu shows faintly through the glass material".

## Allowed paths

- Every `*.module.css` under `src/app/**` except `src/app/editor/**` and `src/app/gallery/**`. At `d700294`:
  `src/app/App.module.css`, `src/app/library/{Library,LibraryRootHeader}.module.css`,
  `src/app/library/smartViews/SmartViews.module.css`, `src/app/pwa/installHint.module.css`,
  `src/app/services/BootFailureScreen.module.css`, `src/app/splash/Splash.module.css`,
  `src/app/status/StatusHost.module.css`; from wave 3: B12 `src/app/keyboard/**`, B11w `src/app/sync/**` (B11v
  `src/app/sync/versions/**` included), B13 `src/app/settings/**` and `src/app/onboarding/**`, B8 `src/app/audio/**`.
- `src/ui/overlays/**/*.css`; `src/ui/brand/**/*.css` except the mark rules D4a pinned in `Wordmark.module.css`.
- `src/features/templates/ui/LibraryCoverThumbnail.module.css` (B4).
- `src/app/library/Sidebar.tsx` and `src/app/library/index.tsx`: class or data hooks only, if a rule needs one
  (expect none).
- New `e2e/d4b-library.spec.ts`. In `e2e/library-layout.spec.ts`, `e2e/library-core.spec.ts` and
  `e2e/b9b-smart-views.spec.ts`: only assertions the restyle breaks (expect none; each edit named in the note).
- `docs/notes/D4b.md`.
- **Rule for CSS that does not exist yet:** a new `*.module.css` anywhere under `src/app/**` outside `src/app/editor/**`
  and `src/app/gallery/**`, or under `src/ui/overlays/**` or `src/ui/brand/**`, is D4b's. Everything under
  `src/app/editor/**`, `src/app/gallery/**`, `src/features/**` (except the file above) and the rest of `src/ui/**` is
  D4c's.

**Not yours:** D4c's files (`src/app/editor/**` and `src/app/gallery/**` CSS, `src/features/**` CSS,
`src/ui/{primitives,toolbar,status,a11y,icons}/**`, `src/ui/primitives/ToolButton.tsx`); `docs/design/**`,
`tokens.json` and the generated tokens (D4a; ask the coordinator for a token change); `src/design/**` including
`cssVars.test.ts` (D4a, then D4d); `src/app/theme/theme.css` (B13); `src/ui/paper/**`; `src/app/editor/hud/**` (Q1);
icons and brand art; `playwright.config.ts` (Q1, V1 R6); `e2e/support/**` (T1); `e2e/d4-shots.spec.ts` and
`e2e/u1-*.spec.ts` (D4d); `docs/KNOWN_ISSUES.md` (Q3, then the coordinator); coordinator files.

## Deliverables

1. **Flush pinned sidebar** (`Library.module.css`; the base `.sidebar` rule is the pinned panel, the drawer overrides
   it under `.drawerScrim .sidebar`):
   - `.sidebar`: `inset-block-start: 0`, `block-size: 100dvh`, `margin: 0`, `border-radius: 0`, `border: 0` then
     `border-inline-end: 1px solid var(--border-subtle)`, `box-shadow: none`. Keep `background: var(--glass-bg)` and
     both `backdrop-filter` declarations (the generated hooks still swap the material), `z-index: var(--z-sidebar)`,
     `overflow`, `position: sticky` and the widths `--size-sidebar-regular` / `--size-sidebar-wide` (README §7 says
     260 px; the approved shot measures about 267 pt, so the tokens stay).
   - `.sidebarNav` takes the drawer's padding for both states (top `calc(var(--size-window-controls-h) +
     var(--space-2))`, bottom `var(--size-bottom-safe-min)`, inline `var(--size-edge-band)`) so the lockup and the
     first row clear the 72×44 window controls and the edge bands (R10). The lockup therefore sits about 35 pt lower
     than in the approved shot; record it as a deliberate deviation.
   - High contrast: in `@media (prefers-contrast: more)` and `:root[data-contrast='more']` (the pattern of
     `Overlays.module.css`) the divider is `2px solid var(--glass-hc-border)`. The divider is decorative in the base
     look (a panel edge, not a control boundary, so WCAG 1.4.11 does not apply); the text and controls carry contrast.
   - The drawer below 1024 pt is unchanged (radius 0, `--bg-surface-elevated`, `--shadow-lg`). Add no global
     `[role='dialog']` radius rule: the direction's would round the drawer.
2. **Library content:** the selected nav row (`.navLink[aria-current='page']`, `.navLink[aria-selected='true']`) keeps
   `--accent-subtle` with `--text-accent-strong` (D4a audits the pair). Cards, folder tiles, trash rows and the batch
   bar take 10px, previews 8px, through the tokens; `.star`, `.chipButton`, `.folderPill` and other pills, chips,
   badges and dots stay `--radius-full`. A module-local icon-only button with `--radius-full` (none at `d700294`;
   check what wave 3 adds) takes `--radius-md`. The shared `.iconBtn` is D4c's; never compensate for it here.
3. **Overlays** (`Overlays.module.css`): sheet and dialog compute 10px and menus and popovers 10px from the tokens;
   menus and popovers compute an opaque background and `backdrop-filter: none`; the toast, grabber, progress and
   spinner stay round; the 60vh popover cap and `.menuInPopover` stay. Expect no diff; edit only a rule that bypasses
   the tokens and list it in the note.
4. **`installHint.module.css` `.card`:** `box-shadow: var(--shadow-lg)` (drop `var(--glass-inner-highlight)`: the flat
   material has no inner highlight, and a `none` inside a shadow list voids the whole declaration).
5. **Undefined variables** in your files (D4a's `KNOWN_UNDEFINED`; do not edit the test). At `d700294`, SmartViews:
   `.rowLink` `--dur-fast` / `--ease-standard` → `--motion-micro-duration` / `--motion-micro-ease`; `.groupLabel`
   `--text-subheadline` → `--text-subhead-size` and `--weight-medium` → `--font-weight-medium`; `.hint`, `.error`
   and `.footerCount` `--text-footnote` → `--text-footnote-size`; `.filterPill` `--radius-pill` → `--radius-full`
   (today it computes square); `.dateInput` `--border-default` → `--border-control` (a field boundary needs 3:1,
   WCAG 1.4.11; today the declaration is void and the field has no border). Fix any entry wave 3 added the same way.
6. **Other modules:** replace any colour, radius or shadow literal that duplicates an old token with the token (none
   at `d700294`; check the wave-3 modules). Keep layout literals (the drawer's 304 px, sheet widths, the splash rail).
7. **"(U1, D4)" menus:** with D4a's opaque material the cause is gone; prove it for the notebook card menu and the
   Library options menu (Deliverable 3 covers the rest). The disposition goes in the note; D4d proposes Resolved.
8. **Accessibility:** text 4.5:1 and non-text 3:1 hold in light, dark, high contrast and reduced transparency (field
   and control boundaries, focus rings against the flush panel and the app background); reduced motion removes no
   state; every target stays 44×44 pt; VoiceOver names, roles, focus order and the drawer's focus trap are unchanged;
   the drawer keeps its button and Escape as single-pointer and keyboard paths (2.5.7). Check 1366×1024, 1180×820,
   1024×768 (pinned) and 820×1180, 507×1180, 320×800 (drawer).
9. **Evidence:** `D4_SHOTS=after-d4b` with `e2e/d4-shots.spec.ts` (read-only use) writes `.shots/D4/after-d4b/`.

## Owner steps

None. D4b changes no icon or glyph (iconography.md §0). If any icon or glyph must change, stop and ask the coordinator;
a real-size sheet goes to Kavin before D4b merges.

## Heavy-run budget

Two full CI runs, one before review and one after the fix round:
`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5911 -r "$PWD" -c 'timeout 2700 npm run ci'`.
While building: `check-changed.sh`; single-spec runs at `--workers=2` under `nice -n 10`, on `chromium-landscape`
(`e2e/d4b-library.spec.ts`, then each of the three Library specs on its own). One single-spec WebKit run of
`e2e/d4b-library.spec.ts --project=webkit-1024` checks the flush sidebar where Safari renders it; the `@layout` WebKit
projects run in CI.

## Seams with parallel and later tasks

- **D4c** runs at the same time on disjoint files. Shared look, separate owners: `.iconBtn`, `Forms.module.css`, the
  segmented control and `ToolButton` are D4c's even where the Library uses them. Neither part edits tokens.
- **Q1, Q3, S1, B3e:** no shared file (Q1 HUD and perf files, Q3 fault harness and KNOWN_ISSUES, S1 scripts and
  licences, B3e `src/app/editor/elements/**`).
- **Q2** must not run alongside: it remediates the same modules and audits contrast on a stable look (Q2 R1, R3).
- **V1:** Phase A starts after D4d; Phase B baselines (V1 Deliverable 4) would capture a half-applied look, so they
  wait for D4d (V1 R1). **D4d** re-measures geometry and contrast on the merged D4b and D4c and owns the after set.
- Invariant D4 (ARCHITECTURE §9) is untouched: no model, storage or sync code changes.

## Tests

`e2e/d4b-library.spec.ts` (`chromium-landscape`, sized with `page.setViewportSize`; helpers from `e2e/support/**`):
- "[LIB-1] pinned sidebar is flush and full height at 1366, 1180 and 1024 pt in light and dark": radius 0, no shadow,
  top 0, height equals the viewport, 1px inline-end divider, opaque background, `expectGeometryPass` (R10).
- "[LIB-1] below 1024 pt the sidebar is the unchanged drawer at 820, 507 and 320 pt": opens from its button, radius 0,
  closes with Escape, R10 passes.
- "[LIB-2] notebook card menu and Library options menu are opaque with no backdrop in light and dark" (KNOWN_ISSUES
  "(U1, D4)"): background alpha 1, `backdrop-filter: none`, 10px radius.
- "[LIB-5] smart-view rows, date field and filter pills compute declared tokens": date field border is the
  `--border-control` colour, pill radius is round, footnote size equals `--text-footnote-size`.
- "[SET-1] high contrast and reduced transparency keep the flush divider and opaque menus": drive both modes the way
  `e2e/u1-a11y-and-shell.spec.ts` "[SET-1] supports theme modes, reduced transparency, high contrast, and reduced
  motion" does; HC divider 2px in the HC border colour; RT background equals `--glass-rt-bg`.
- "[APP-1][SET-2] Library, sheet, menus and sync settings pass axe WCAG 2.2 AA in light and dark at 1180×820 and
  820×1180" (`expectNoAxeViolations`).
- `src/design/cssVars.test.ts` passes unedited (its map has no staleness check; D4d empties it).
Green and unedited (unless named in the note): `library-layout`, `library-core`, `b9b-smart-views`, `shell`,
`pwa-shell`, `u1-a11y-and-shell`, `u1-geometry`.

## Out of scope

Tokens and design docs (D4a); editor chrome, `.iconBtn`, forms and the solid tile (D4c); `@layout` WebKit geometry,
the after set, the contrast re-check and emptying `KNOWN_UNDEFINED` (D4d); the full audit (Q2); baselines (V1
Deliverable 4); icons (stop and ask); RT on a real iPad (H1); theme switching and its 175 ms lag (B13).

## Acceptance checklist

- [ ] At ≥ 1024 pt the pinned sidebar is flush, full height, square, unshadowed, with a 1px `--border-subtle` divider
      (2px HC border in high contrast); below 1024 pt the drawer is unchanged.
- [ ] R10 passes at 1366, 1180, 1024, 820, 507 and 320 pt in light and dark; targets 44×44 pt.
- [ ] Notebook card and Library options menus are opaque with `backdrop-filter: none` in light and dark.
- [ ] `git grep` finds none of the Deliverable 5 old names under `src/app`, `src/ui/overlays` or `src/ui/brand`, and
      no `--glass-inner-highlight` inside a shadow list.
- [ ] axe WCAG 2.2 AA passes on Library, sheet, menus and sync settings in light and dark, landscape and portrait.
- [ ] `git diff --name-only` stays inside Allowed paths; no icon, string, token or TSX logic change; both CI runs
      green; `.shots/D4/after-d4b/` captured.

## Hand-off extras

The note lists every changed selector (file, selector, old → new), the lockup offset against the approved shot, any
existing E2E assertion edited and why, the `KNOWN_UNDEFINED` entries fixed, and the path of `.shots/D4/after-d4b/`.

## Names used

`.sidebar`, `.sidebarNav`, `.drawerScrim`, `.shell[data-sidebar='pinned']`, `:root[data-width='wide']`, `.navLink`,
`.star`, `.chipButton`, `.folderPill`, `.menuPopover`, `.menuInPopover` (`Library.module.css`); `.sheet`, `.dialog`,
`.popover`, `.menu`, `.toast`, `.grabber` (`Overlays.module.css`); `.rowLink`, `.groupLabel`, `.hint`, `.error`,
`.footerCount`, `.filterPill`, `.dateInput` (`SmartViews.module.css`); `--size-sidebar-{regular,wide}`,
`--size-window-controls-h`, `--size-bottom-safe-min`, `--size-edge-band`, `--z-sidebar`, `--glass-{bg,backdrop,
hc-border,rt-bg,inner-highlight}`, `--border-{subtle,control}`, `--accent-subtle`, `--text-accent-strong`,
`--motion-micro-{duration,ease}`, `--text-{subhead,footnote}-size`, `--font-weight-medium`, `--radius-{md,xl,full}`,
`data-contrast` (generated hooks in `src/design/tokens.css`); `KNOWN_UNDEFINED`; `expectGeometryPass`,
`expectNoAxeViolations`, `setColorScheme`, `settleTransitions` (`e2e/support/**`); `D4_SHOTS`.

## Coordinator rulings

The rulings of 2026-12-08 for all four parts are in `D4a.md` § Coordinator rulings; they bind this part too.
