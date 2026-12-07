# B9-fix — coordinator rulings on the B9 review (2026-12-07)

Review: `docs/notes/B9-review.md` on `Kav-1n/b9-library` (`cff7465`), by gemini-4-carbon. Verdict FIX NEEDED:
1 blocker, 4 major, 5 minor, 3 nits. The coordinator's full CI on the merge `fcae510` failed only in
`e2e/library-layout.spec.ts` (7 of 7 projects), which is blocker 1. The coordinator accepts every finding.

The fixer is gemini-4-neon (UI work, `docs/MODEL_ROUTING.md`); the builders were Codex and Claude Sonnet, so a
Claude model re-checks the fixes. Stay inside B9's allowed paths (`docs/task-specs/B9.md`) plus the two coordinator
exceptions in rulings 5 and 9.

## Rulings

1. **Blocker 1, window controls (the CI failure).** No interactive element in `[0, 72) × [0, 44)` at any width
   (`ia.md` §2 "Hard Spatial Invariants", item 3).
   1. Pinned sidebar (≥ 1024 pt) is the inset Lavender Glass panel of `01-library.md` §2: `top: 52 pt`,
      `left: 20 pt`, `bottom: 24 pt`, `radius.xl`, width 268 pt (expanded) or 288 pt (wide), with the brand lockup at
      its top (§3 item 1). Use tokens (`--size-window-controls-h` and friends), no raw numbers where a token exists.
   2. Overlay drawer (< 1024 pt): its top row clears the zone; for example, content starts at y ≥ 52 pt or the
      `Close sidebar` button sits at the drawer's inline end. The lockup at the top of the drawer stays (`ia.md` §1.2).
   3. Fix `border-inline-end` in `Library.module.css`: `--glass-border` is already a full shorthand.
   4. Never weaken the gate (`e2e/support/geometry.ts`, the `library-layout` assertions).
2. **Major 2, menus.** Host every Library `ContextMenu` (`+ New`, `…`, Sort, card and folder Options, and any other
   menu in `src/app/library`) the way U1's `src/ui/toolbar/MoreMenu.tsx` does: U1 `Popover` anchored to the invoking
   control's rect from medium up, a medium-detent `Sheet` at compact. Outside tap and `Escape` close it, and focus
   returns to the invoking control. Opening a menu never changes `.shell` or `.content` layout, and the open menu
   passes the R10 gate (20 pt edge bands) at every layout width. Group the `…` menu with `ContextMenuGroup` into
   labelled groups (Sort, View, Select and actions; `01-library.md` §2 compact row). Test: content width is
   unchanged with a menu open at 320 and 1180, plus the R10 gate and axe with a menu open.
3. **Major 3, the folder tree.** Keep the WAI-ARIA tree (`01-library.md` §3 item 4, R5). `role="tree"` owns only
   `treeitem`s. The disclosure chevron becomes a non-focusable `aria-hidden` part of its treeitem with a ≥ 44 × 44 pt
   pointer hit zone that toggles without navigating. Keyboard: one Tab stop (roving tabindex), Up/Down, Home/End,
   Right/Left expand, collapse or move to the parent, Enter/Space activate. iPad VoiceOver touch users cannot press
   arrow keys, so activating a collapsed folder that has children also expands it (activation never collapses).
   Seed a nested folder (3 levels) in `e2e/library-layout.spec.ts` so axe and the R10 gate cover it; unit-test the
   keyboard model and the chevron.
4. **Major 4, `Delete now` name.** `library.deleteNowA11y` becomes `'Delete now, {title}'` (U1's comma pattern).
   Check every B9 control whose `aria-label` differs from its visible text: the name starts with the visible text
   (D2f R6). Add `#/trash` with at least one trashed notebook and folder to the axe (light and dark) and R10 suites.
5. **Major 5, Editor Back (coordinator exception).** The fixer may change only the `back` branch of `activate` in
   `src/app/editor/EditorScreen.tsx` (B1b's file) from `router.navigate({ kind: 'library' })` to `router.back()`.
   Nothing else in `src/app/editor/` changes; the sibling-purge `navigate(..., { replace: true })` stays. E2E in
   `e2e/library-core.spec.ts`: nested folder → open notebook → Back returns to that `#/?folder=<id>` view;
   `#/starred` → notebook → Back returns to `#/starred`; a cold deep link `#/n/<id>` → Back lands on `#/`. Run
   `e2e/editor-*.spec.ts` as well.
6. **Minor 6, New Notebook choices.** Each choice is a ≥ 44 × 44 pt target that passes the R10 gate: the whole choice
   is the hit area, the native radio stays focusable (visually hidden, never `display: none`) and the selected
   state and focus ring are visible. Keep `role="radiogroup"` (design R5) and name it with `aria-labelledby` pointing
   at the legend. Run the R10 gate and axe with the sheet open at every layout width.
7. **Minor 7, read-only library.** When `services.model.isReadOnly('lib')`, render U1 `SafetyBanner` with
   `kind: 'notice'` (informational tone, `lock` icon, `role` status) titled `t('library.readOnlyLibrary')` instead of
   the plain `<p>`. Keep that library-specific string (`state.readOnlyBanner` says "this notebook"); record the
   deviation from `B9.md` §3 in the note for V1. Unit-test it.
8. **Minor 8, quarantine.** The `Sync issue` chip opens U1 `Popover` anchored to the chip (`sync.quarantinedTitle`,
   `sync.quarantinedBody`, `sync.retryNow`); `Popover` becomes a sheet at compact by itself. Test it.
9. **Minor 9, U1 deep links (coordinator exception).** In `e2e/u1-a11y-and-shell.spec.ts` restore `'#/folder/f-1'`
   and `'#/search?q=calc'` in the redirect loop; only `'#/trash'` stays removed. No other edit in that file.
10. **Minor 10, missing tests.** Add all of them:
    1. `library.sync` header presentations (`chipFull` at ≥ 744 pt with the sidebar collapsed, `icon` below 744 pt)
       and a `null` fill leaving no wrapper or gap.
    2. Sibling-tab purge with two `createTestServices` sharing IDB and broadcast; a `DocInUseError` skip finished by
       a second `runTrashExpirySweep`.
    3. Duplicate keeps `recordingId` and edits stay isolated (unit); E2E `[LIB-2]` rename, move and duplicate,
       `[LIB-3]` tag add, remove and filter, `[SYNC-3]` the three problem badges.
    4. Layout and axe in light and dark for nested folders, `#/trash`, the New Notebook sheet, the Rename, Tags and
       Delete dialogs and an open menu. Keep E2E time reasonable: one test per surface, looping widths inside it like
       the existing `@layout` tests.
11. **Nit 11.** `COVERS.ivory` carries `paper: 'ivory'` in its type and `CoverPreview` reads it from there.
12. **Nit 12.** List rows in cross-folder collections (All notebooks, Starred, Recent, Tag, search results) show the
    folder pill (`01-library.md` §4.1). The `square` icon stays (it is in U1's icon map); V1 adds it to
    `iconography.md`.
13. **Nit 13, note.** `docs/notes/B9.md` lists the inspected `.shots/B9/` files, every added `en.ts` key and the R8
    `check-bundle` diff, and gains a section "Review fixes (2026-12-07)".

## Coordinator decisions

- Keep `preloadScreen('library')` in `src/app/router/screenRegistry.tsx` and `src/app/compose.ts` (outside B9's
  paths; the reviewer verified it and recommends keeping it).
- The merge resolution in `fcae510` (`device.test.ts`, `src/test/services.ts`) stands.

## Done means

- Each ruling is met; rulings 1 to 6 and 8 each have a test that fails on the old code.
- Playwright serves `dist-e2e/`: run `npm run build:e2e` after every source change before a single-spec run.
- Typecheck, ESLint, the touched unit tests and `e2e/library-*.spec.ts`, `e2e/u1-*.spec.ts`,
  `e2e/editor-*.spec.ts` and `e2e/shell.spec.ts` on all projects are green.
- The full CI passes 9/9 once at the end, through the queue only:
  `NEN_CI_SLOTS=2 scripts/ci-slot.sh -p 5877 -c 'timeout 2700 npm run ci'`.
- The note section "Review fixes (2026-12-07)" maps each ruling to commits and tests.
