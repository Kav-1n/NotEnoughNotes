# U2-fix — coordinator rulings on the U2 review (2026-12-08)

Review: `docs/notes/U2-review.md` (`642a389` on `Kav-1n/u2-presets`), by claude-opus-5-5, of the code at `9dbe0b4`
and the note `e7da91d`. Verdict FIX NEEDED: 0 blocker, 2 majors (findings 1 and 2), 8 minors (3 to 10) and 3 nits
(11 to 13). Ticket 115 (stages 7 to 9 on `9dbe0b4`) passed, so there is nothing to classify. The coordinator accepts
every finding, with the rulings below.

The fixer is gemini-4-neon, the U2 builder, in its worktree on `Kav-1n/u2-presets` (port 5908); claude-opus-5-5
re-checks. Paths: U2's allowed paths (`docs/task-specs/U2.md`) plus the exceptions named in rulings 2 and 6 and the
string catalogue rule in "Merge first". Do not change the add slot's label: the coordinator asks the owner about a
highlighter variant ("Save current highlighter as preset") when the final sheet goes out.

## Merge first

Before any fix, merge in this order and keep both sides of every region block:

1. `Kav1n/feat-notenoughnotes-ipad-app` (B3 and B3s merged by train 1; CP-13 at `1d6470d` or later).
2. `a8536a2`, the head of merge train 2 without B4: P1 (`fcc5788`), B3-fix3 (`f66a0f3`) and the 60-minute E2E
   `globalTimeout` (`01f0d6e`). Merge this commit, not the `Kav1n/train-2` branch, which may gain B4 later.
3. `Kav-1n/b3-tools` (B3-fix4, `91b5016` or later; B3's last round).

P1 split the strings: editor-only keys live in the editor catalogue (`src/ui/strings/editor.ts`), and the catalogue
guards (`scripts/catalogue-guards.test.ts`) check it. Put U2's `toolOptions.preset*` keys, old and new, where P1's
rules place them, each with its `// src:` line; that file is allowed for these keys only. The guards and
`src/ui/strings/strings.test.ts` must pass.

## Rulings

1. **Finding 1 major, no visible confirmation from More.** When a save or a duplicate targets a preset that is not a
   rendered bar slot (the toolbar knows this from its overflow data), show a toast with the same message
   (`showToast` from `@/app/status` with `toolOptions.presetSavedAnnounce` or `toolOptions.presetDuplicateAnnounce`
   and `n`), and make no separate `announce` call for it: `ToastPill` announces through the live region. When the
   target is a rendered bar slot, keep the slot feedback (enter or highlight) and the polite announcement as now.
   E2E: a visible confirmation at 375 pt and at 1180×820 with three presets, and for a duplicate of a preset that
   lives in More.
2. **Finding 2 major, More rows wrap at 375 pt.** Named exception: `src/ui/overlays/ContextMenu.tsx`,
   `src/ui/overlays/Overlays.module.css` and the ContextMenu tests, additive only. A caller that sets none of the new
   fields or props renders and behaves exactly as before; the existing ContextMenu tests and specs stay green.
   - `ContextMenuItem` gains optional `ariaLabel` (the row's accessible name when set), `detail` (short secondary
     text after the label, `text.secondary`, tabular figures) and `swatch` (a CSS colour, drawn as the 12×3 ink bar
     under the row's icon, decorative).
   - `ContextMenu` gains an optional prop that makes an inline menu fill its container's width instead of the
     256 pt popover width. `MoreMenu` (`src/ui/toolbar/`) sets it only where it renders inline in the compact
     sheet; the library, gallery and smart-view menus do not change.
   - A preset row in More shows the preset's name (custom name, or "Preset {n}") as its label, "{pen} · {width}" as
     its detail (for example "Ballpoint · 1.5", one new `toolOptions.preset*` key), the pen glyph as its icon and the
     ink colour as its swatch; its `ariaLabel` is the full slot label. Each row is one line: the label truncates
     with an ellipsis rather than wrapping.
   - Keep the spec's order (presets, then the add row). If the add row is still below the fold at 375 pt with three
     presets, report it in the note and leave the order; the coordinator asks the owner.
   - E2E at 375 pt: one-line rows (row height within 44 to 52 pt), accessible names equal the slot labels, and the
     add row is reachable by scrolling at three presets.
3. **Finding 3 minor, focus falls to `<body>`.** After a save from the bar, focus the new preset slot when it is
   rendered, else the previous roving item. After Remove, focus the slot that took its place, else the add slot,
   else the Pen button. Add a `toBeFocused` E2E check for each case.
4. **Finding 4 minor, the badge spills at large text.** Cap the badge at `font-size: min(0.625rem, 12px)`. Check at
   150% and 200% root font size that the badge stays inside the slot's ring (an E2E bounding-box check at 200%).
   The coordinator records in `docs/KNOWN_ISSUES.md` that the badge stops growing at 12 px; the width stays in the
   accessible name.
5. **Finding 5 minor, the dark override wins over highlight and high contrast.** Keep the dark override away from
   the duplicate highlight and from both high-contrast rules (scope it, or restate those rules after it with equal
   specificity). In high contrast the selected slot keeps a distinct ring (`border.accent` at 3 px, or a visible
   inner ring), so selection never shows through fill colour alone. E2E computed-style checks for the three cases in
   the review (dark highlight, dark with more contrast, light with more contrast).
6. **Finding 6 minor, sheet artefacts and gaps.** Recapture both sets with the final `e2e/u2-sheet.spec.ts`:
   - `page.mouse.move(0, 0)` before each capture, so no hover or focus ring shows that U2 did not cause;
   - the before set from `a8536a2` (B3 to fix 3 and P1, no U2): a temporary `git worktree add` under `/tmp` with a
     hard-link copy of `node_modules` (`cp -al`), the final sheet spec copied in, `npm run build:e2e`, then the
     sheet run. That worktree is the exception for this ruling; delete nothing, and list its path in the note for
     the coordinator's clean-up;
   - at 375 pt, scroll the More card to its end (or capture its full scroll height), so the add row shows;
   - a state row at 1366 in both themes: selected, focus-visible, read-only and the duplicate highlight;
   - captions for look-alike pairs ("presets live in More" on the 375 bar captures);
   - `index.html` opens at 1x by default (`srcset` with `2x`, or half the natural width) and keeps fit-to-width as an
     option. Look at every image before you hand off.
7. **Finding 7 minor, ring geometry.** Draw the filled slot's ring and the add slot's dashed well on the same inset
   circle of 40 pt inside the 44 pt hit box, so neighbouring rings no longer touch. Draw the selected state's 2 pt
   inner gap in the glass colour so it shows. This is a matter of taste: the owner sees it on the sheet and may veto.
8. **Finding 8 minor, test gaps.**
   - "Apply by key 1" keeps `actions.invoke` for now with a `// TODO(B12): press '1' once the keymap lands` comment.
   - Add a portrait case at 820×1180 (k = 2) that runs on `webkit-portrait`.
   - At 375 pt add a sequence of apply, duplicate (of a preset in More), rename and remove through More, with the
     44 pt row-height check.
   - `presets.test.tsx:255` asserts the announcement text (or the toast call), or is renamed to what it checks.
9. **Finding 9 minor, duplicated save logic.** One save implementation, used by the registered action and the Pen
   options *Save current* handler (invoke the action, or one shared function). Rulings 1 and 3 live in it once.
10. **Finding 10 minor, note errors.** In `docs/notes/U2.md`: the selected badge contrast is 4.76:1 light and
    6.73:1 dark; the bundle is measured against the merge base (ruling 6's `a8536a2` build, both ends); the line
    references are `b3-toolbar.spec.ts:224`, `toolsUi.test.tsx:666-673` and 7 tests; remove the `toolbar.test.tsx`
    citation; no "Full CI green" (U2's full CI is the merge train's). Flag every divergence from the docs. The ink
    bar becomes 12×3, as `ToolButton` draws it (`Button.module.css` `.inkBar`); the coordinator corrects §1.2's
    "10×3" to match.
11. **Nit 11.** Render the add slot only when the save action exists.
12. **Nit 12.** Use a token wherever one exists (sizes, borders, motion); add no new tokens. Record the dark ring
    token in `components.md` §1.3 (`--glass-rt-border` on dark glass, because `border.subtle` `#322f3f` does not
    show on `#2c273c`).
13. **Nit 13.** Put U2's slot and well hover styles behind `@media (hover: hover)`. The tool buttons shifting by half
    a slot is expected and stays. The coordinator records in `docs/KNOWN_ISSUES.md`: the Obsidian ink bar on dark
    glass (colour-bar pass), sticky hover in other components, and same-pen presets of the same width that differ
    only by colour (an owner decision for later).

## Done means

- Each ruling is met. The new checks fail without the fixes: show in the note that the E2E for rulings 1, 3 and 5
  fails when the toast, the focus hand-off or the specificity fix is removed.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Playwright serves
  `dist-e2e/`: run `npm run build:e2e` after source changes, before a single-spec run.
- Green before worker_done:
  - typecheck and ESLint;
  - Vitest at `--maxWorkers=2` of `src/app/editor`, `src/ui/toolbar`, `src/ui/overlays`, `src/ui/strings` and
    `scripts/catalogue-guards.test.ts`;
  - `npm run build` and `check:bundle`: library initial JS within +0.5 KB gz of the `a8536a2` build;
  - single-spec Playwright at `--workers=2`: `u2-presets` and `b3-toolbar` on `chromium-landscape` and
    `webkit-portrait`.
- No full CI and no ticket: the next merge train is U2's merge CI.
- Add a "Fix round" section to `docs/notes/U2.md`: the rulings with commits, the commands with results, the failure
  evidence, the bundle numbers and the sheet file list. Commit with clear messages, do not push, then send
  worker_done with the head.
