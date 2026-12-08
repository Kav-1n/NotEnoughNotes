# U2-fix2 — coordinator rulings on the U2 re-check (2026-12-08, last U2 round)

Re-check: the "Re-check" section of `docs/notes/U2-review.md` (`877ab5c` on `Kav-1n/u2-presets`), by
claude-opus-5-5, of the fix round at `f40a7a7`. Verdict FIX NEEDED: 0 blocker, 0 major, 4 minors (findings 1 to 4)
and 5 nits (5 to 9). The coordinator accepts every finding, with the rulings below. **This is U2's last round:**
after it, findings below major go to `docs/KNOWN_ISSUES.md`, and U2 joins the next merge train.

The fixer is gemini-4-neon, the U2 builder, in its worktree on `Kav-1n/u2-presets` (port 5908); claude-opus-5-5
re-checks. Paths: U2's allowed paths (`docs/task-specs/U2.md`, which include `src/ui/toolbar/**`), the
`ContextMenu` exception of `U2-fix.md` ruling 2 (additive only) and the editor catalogue for `toolOptions.preset*`
keys. Nothing needs merging first: `Kav-1n/b3-tools` gained only docs since `91b5016`.

Two things stay as they are: the add slot's label (the coordinator asks the owner about a highlighter variant) and
every PNG on the sheet (the sheet goes to the owner as captured at `ed8c198`; ruling 6 changes captions only).

## Rulings

1. **Finding 1 minor, high contrast on the media path.** In the `@media (prefers-contrast: more)` block of
   `src/ui/toolbar/Toolbar.module.css`, add the idle-face rule with the dark override's selector chain
   (`.presetSlot:not(.presetSlotSelected, .presetSlotHighlight) .presetFace`, `border-color:
   var(--glass-hc-border)`), so equal specificity and later source order win. Keep the attribute-form rule.
   E2E: `page.emulateMedia({ colorScheme: 'dark', contrast: 'more' })` with no `data-theme` or `data-contrast`
   attribute; idle faces compute `rgb(245, 243, 250)`. Keep the existing light and attribute cases green.
2. **Finding 2 minor, Focus Mode hides the bar.** The preset bar capacity is 0 whenever no toolbar renders; today
   that is Focus Mode (`toolsUiStore.getSnapshot().focusMode`). Put the check inside the capacity function, not in
   its callers, so presentation mode (B14p) can add itself in the same place. A save or duplicate in Focus Mode
   then shows the toast of `U2-fix.md` ruling 1. Tests: a unit test of the capacity in Focus Mode, and an E2E or
   component test that turns Focus Mode on, runs `preset.saveCurrent` from source `radial` and sees one toast.
3. **Finding 3 minor, the 375 pt rename (restates `U2-fix.md` ruling 8).** With no bar slot, the only rename in the
   UI is in Settings (`src/app/editor/tools/settings/index.tsx`). The 375 pt sequence renames there with real
   clicks and typing, then checks that the More row shows the new name. Correct the comment. U2 adds no rename UI;
   the coordinator records the product gap (a preset in More cannot be renamed or updated where the student sees
   it) in `docs/KNOWN_ISSUES.md`.
4. **Finding 4 minor, large text in the compact More sheet.**
   - Truncate only rows that have a `detail` (drop the `inline && fillWidth` arm). Other rows wrap, as before U2.
   - On a row with a detail, the label keeps a minimum width (for example `min-width: 6ch`) and the trail and the
     detail shrink and ellipsize after it, so a preset's name never collapses to 0 px.
   - A caller that sets none of the new fields still renders exactly as before (`U2-fix.md` ruling 2).
   - E2E at 375 pt, three presets, coarse pointer, 200% root font size: every preset label is wider than 0, no
     non-preset row truncates (`scrollWidth <= clientWidth`), and every row is at least 44 pt tall.
5. **Nit 5, note residues.** Fix the three items in `docs/notes/U2.md`. Point the `// src:` line at
   `src/ui/strings/editor.ts:216` to `docs/task-specs/reviews/U2-fix.md` ruling 2.
6. **Nit 6, captions.** In `docs/design/brand/sheets/U2/index.html`, caption the look-alike sets 661 p1/p3/p4, 776
   p3/p4 and 1000 p3/p4 ("the rest live in More"). HTML only; no PNG changes.
7. **Nit 7, one dock rule.** Export one helper for the vertical-dock rule (`left` or `right` dock at a width of
   744 pt or more) and use it in `src/ui/toolbar/EditorChrome.tsx:220` and `src/app/editor/tools/presets.ts:137`.
   Change nothing else in `EditorChrome.tsx`; B14p also edits that file.
8. **Nit 8, reachability.** At `e2e/u2-presets.spec.ts:251-252`, after scrolling, assert that the row's bounding
   box lies inside its scroller's bounding box; `toBeVisible()` alone also passes for a clipped row.
9. **Nit 9, empty trail.** Render `.menuItemTrail` only when the row has a `detail`; a shortcut-only row renders
   the bare shortcut span, as before U2.

## Done means

- Each ruling is met. The new checks fail without the fixes: show in the note that the checks for rulings 1, 2 and
  4 fail when the rule, the Focus Mode check or the truncation change is removed.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Run
  `npm run build:e2e` after source changes, before a single-spec run.
- Green before worker_done:
  - typecheck and ESLint;
  - Vitest at `--maxWorkers=2` of `src/app/editor`, `src/ui/toolbar`, `src/ui/overlays`, `src/ui/strings` and
    `scripts/catalogue-guards.test.ts`;
  - `npm run build` and `check:bundle`: library initial JS within +0.5 KB gz of the `a8536a2` build;
  - single-spec Playwright at `--workers=2`: `u2-presets` and `b3-toolbar` on `chromium-landscape` and
    `webkit-portrait`, and on `chromium-landscape` every other spec that opens a `ContextMenu` (find them with
    `grep`; the library, gallery and smart-view menus must not change).
- No full CI and no ticket: the next merge train is U2's merge CI.
- Add a "Fix round 2" section to `docs/notes/U2.md`: the rulings with commits, the commands with results and the
  failure evidence. Commit with clear messages, do not push, then send worker_done with the head.
