# B3s-fix2 — final round rulings (2026-12-08)

Inputs: the app half's note `docs/notes/B3s-ui.md` on `Kav-1n/b3s-ui` (`5a810c6`, open issues 1 to 15) and the
engine half's note `docs/notes/B3s.md` on `Kav-1n/b3s-selection` (`1dc0145`). Every ruling in
`docs/task-specs/reviews/B3s-fix.md` stays binding. Two parts:

- **Part A, the app half** (claude-opus-5-5, worktree `b3s-ui`, port 5902): rulings 1 to 7.
- **Part B, the engine half** (claude-sonnet-5-5, worktree `b3s-selection`, port 5882): ruling 8 now, ruling 9 after
  part A reports and the coordinator says go.
- **Re-check:** gemini-4-carbon, the B3s reviewer, after part B, of B3s-fix and this file together.

Paths: each half's allowed paths, the exceptions B3s already holds and the named exceptions below.

## Rulings

1. **Stroke width moves to the recolour row** (open issues 5 and 6). 04 §1 item 4 wins over D2.1: the coordinator
   amends D2.1 and `B3s.md`.
   - The row holds the swatches, then a divider and the U1 `Stepper` "Stroke width" under today's conditions (`hasPen`,
     `penWidth` not null, `selection.reweight` registered), with today's stepping and one `selection.reweight` per
     step. More has no Stroke width row; Size and Rotate 90° stay in More.
   - Keyboard: the swatches are one tab stop with roving focus (arrow keys move, Home and End jump, Enter or Space
     picks; open issue 12); Tab moves on to the Stepper. Keep one pressed-state model (`aria-pressed`, or radios with
     `aria-checked`) and test it.
   - Narrow widths: at 375 pt (Split View) every swatch and the Stepper stay reachable as 44 × 44 pt targets. The row
     wraps to a second line or scrolls sideways with the D2.2 edge fade; the Stepper stays visible. Test at 375, 820
     and 1180 pt.
2. **Placement** (open issues 6, 7 and 9).
   - The recolour row, More and the picker stay inside the bar's safe rectangle (D2.1: at least 20 pt inside every
     viewport edge and below the top chrome), so none covers the top tool pill. When a popup fits on neither side,
     decision 5 of the note still applies (away from the box while that side shows half of it, capped, scrolling).
   - While the bar is above the box, the open row never covers the rotate pill, a handle zone or the box, and the bar
     does not move when the row opens or closes. One way: reserve the row's height (one row plus `space.2`) in the
     bar's flip test whenever Recolor is shown. A fast-check property over box positions at 1180 × 820 and 820 × 1180,
     including box tops in the 185 to 197 pt band, checks both.
   - The Move to page picker opens on the side of the bar away from the box. **Named exception:** add
     `side?: 'auto' | 'above' | 'below'` to `src/ui/overlays/Popover.tsx`, default `'auto'` (today's behaviour, so no
     other caller changes), with tests in `src/ui/overlays/overlays.test.tsx`.
3. **Recolor shows the current ink** (open issue 4; 04 §1 item 4, "active ink swatch circle"). The Recolor dot fills
   with the snapshot's `inkColor` (ruling 8) and stays the conic dot when it is null. When the row opens, the swatch
   equal to `inkColor` is pressed. Do this ruling last: merge `Kav-1n/b3s-selection` once the ruling 8 commit is on it
   (`git log Kav-1n/b3s-selection`). If it is not there when you reach this ruling, message the coordinator and wait.
4. **Escape** (open issue 11). The bar is already right: it returns when `event.defaultPrevented` is set or the
   overlay stack is not empty. B12's keymap, a capture-phase `window` listener that runs first, must call
   `preventDefault()` on every Escape it handles, so one Escape does one thing; the coordinator tells B12. Add a unit
   test that a pre-prevented Escape neither closes a popup nor clears the selection, if none exists.
5. **The recolour and re-weight E2E** (open issue 3). **Named exception:** in `e2e/b3s-selection-fix.spec.ts`, replace
   the `test.fixme` at line 131 with a real test through the UI: select seeded pen strokes, open Recolor, pick a
   swatch, step the width in the row; check the stored colours and widths and one undo per step; a highlighter-only
   selection shows the highlighter palette; axe on the open row in light and dark.
6. **Kept as built.**
   - The rotate stem stays 23 pt (`ROTATE_HANDLE_OFFSET_PX` 36, open issue 2). A 16 pt stem would push the rotate hit
     zone 15 pt into the top edge handle's zone instead of 8 pt, and `hitHandle` gives rotate the overlap, which would
     shrink the `n` handle's reachable zone to 29 pt. The coordinator amends 04 §1.1.
   - `BAR_MAX_WIDTH` 460 stays a literal with a comment citing D2.1 (open issue 8).
   - Native `disabled` in U1 rows and Steppers is allowed by ruling 8. The coordinator records it for Q2 with the
     Stepper's silent value and the hidden vertex `<title>` (open issues 10, 12 and 13).
   - Share as image and Convert render once B7 and B10 register their actions (open issue 15).
   - The lasso panel's host is B3's `ToolOptionsPopover` (`<Slot name="editor.toolOptionsPanel">` on
     `Kav-1n/b3-tools`). Whichever of B3 and B3s merges second adds an E2E that opens the lasso options from the
     toolbar (open issue 14).
7. **Part A done means.**
   - Shots: retake the 24 in `.shots/B3s/` and add the open row at 375 pt in light and dark; inspect and list them in
     the note (not committed).
   - `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`; Vitest on `src/app/editor`,
     `src/ui/overlays` and `src/ui/strings`; `npm run build:e2e`; single-spec runs of `e2e/b3s-anatomy.spec.ts` and
     `e2e/b3s-selection-fix.spec.ts` on chromium-landscape. No full CI and no WebKit: part B runs them.
   - Library JS (`check-bundle` "Initial JS") does not grow: the selection UI is in the editor chunk.
     *Amended 2026-12-08, coordinator:* part A's +242 B, all from the Popover named exception, is accepted (option
     a in `docs/notes/B3s-ui.md`); part B reports stage 6 against `a2d9329` (194943 B).
   - A section "Final round (B3s-fix2)" in `docs/notes/B3s-ui.md` maps rulings 1 to 5 to commits and tests. Commit
     on `Kav-1n/b3s-ui`; no push. Report with `worker_done`.
8. **Part B now: the canvas focus target and `inkColor`** (open issues 1 and 4).
   - **Named exception**, `src/engine/core/dom.ts`: set `viewport.dataset.nenCanvas = ''` on the viewport (already
     `tabIndex = -1`), so `selection/extension.ts:165` and the bar's focus return land on the canvas. Unit test in
     `src/engine/core`. If the browser's default focus ring is drawn around the whole canvas after a keyboard return,
     leave it (it meets WCAG 2.4.7) and name it in the note for D4.
   - `inkColor: string | null` on the selection snapshot: the colour shared by every stroke `selection.recolor` would
     change (the pen strokes when any pen stroke is selected, else the highlighter strokes), in the stored form
     `selection.recolor` writes; null when they differ or there are none. Unit tests: all the same, mixed colours,
     pen plus highlighter, highlighter only, no strokes, after a recolour and after its undo. **Named exceptions:**
     `SelectionSnapshot` in `src/engine/types.ts`, its default in `src/engine/core/defaults.ts` and the snapshot
     literal in `src/engine/core/engine.test.ts`.
   - Commit both as `feat(selection): canvas focus target and inkColor snapshot field (B3s-fix2 ruling 8)` on
     `Kav-1n/b3s-selection`, run check-changed and the `src/engine/selection` and `src/engine/core` tests, then
     report with a `status` message and wait for the go. Do not touch `src/app/**` or `e2e/**` in this step.
9. **Part B after the go** (part A reported; B1b-fix Stage B on integration).
   - Merge `Kav-1n/b3s-ui`, then `git merge Kav1n/feat-notenoughnotes-ipad-app`. Keep both sides of owner blocks.
   - B3s-fix's checks: single-spec runs of each B3s E2E file on chromium-landscape; the finger-lasso and transform
     files once each on webkit-portrait, with the transform timings (server WebKit numbers, with the method).
   - One full CI through the queue:
     `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5882 -r "$PWD" -c 'timeout 2700 npm run ci'`.
     A WebKit failure of `e2e/editor-core.spec.ts:7` alone: name it in the note, do not chase it, and tell the
     coordinator.
   - A section "Final round (B3s-fix2)" in `docs/notes/B3s.md` with the merges, the CI log path and its result
     (initial JS from stage 6). Report with `worker_done`.

## Coordinator actions

- Amend D2.1 in `docs/design/components.md` and `B3s.md` (Stroke width in the Recolor row), and 04 §1.1 (the 23 pt
  stem and why).
- Tell B12 ruling 4 now.
- At the merge, KNOWN_ISSUES: native `disabled` in U1 rows and Steppers, the Stepper's silent value, the hidden vertex
  `<title>` (all for Q2), and the lasso-options E2E owed by whichever of B3 and B3s merges second.
