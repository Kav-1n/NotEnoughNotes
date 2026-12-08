# B3x-fix2 — coordinator rulings on the B3x re-check (2026-12-08)

Re-check: the "Re-check (2026-12-08)" section of `docs/notes/B3x-review.md` (`aa68276` on `Kav-1n/b3x-ink-extras`),
by claude-opus-5-5, of the code at `36c2b75`. Verdict FIX NEEDED (re-check): 0 blockers, 1 major (R1, test-only),
5 minors (m1 to m5) and 8 nits (n1 to n8). The coordinator accepts the product code at `36c2b75` and every finding,
with the rulings below. This is the last round: claude-opus-5-5 verifies only the items below, then B3x rides
train 8. Everything not ruled here goes to `docs/KNOWN_ISSUES.md` at the merge. Line references are the re-check's,
at `36c2b75`.

The fixer is gemini-4-neon, the B3x builder, in its worktree on `Kav-1n/b3x-ink-extras` (port 5887). The verifier
uses port 5922. Time box: 100 minutes.

## Allowed paths

- `e2e/b3x-ink-extras.spec.ts` (rulings 1, 4 and 5).
- For ruling 2 only: `src/engine/zoomBox/overviewRenderer.ts`, `src/app/editor/inkExtras/ZoomBoxPane.tsx`,
  `src/engine/zoomBox/zoomBox.test.ts` and `src/app/editor/inkExtras/inkExtras.test.tsx`.
- For ruling 3 only: `src/engine/tape/tape.test.ts`. No change to `src/engine/tape/shield.ts` or
  `src/engine/tools/eraser.ts`.
- The merge in "Merge first", resolved as stated there.
- `docs/notes/B3x.md`: a new section "Fix round 2", and the proof line numbers of n2.
- Nothing else. `e2e/support/**` is not yours: build the axe runs inside the spec with `AxeBuilder` from
  `@axe-core/playwright` and `NEN_AXE_TAGS` from `e2e/support/axe.ts`.

## Merge first

- `git merge --no-ff Kav1n/sync-train-stage` (`41a339c`, the sync train, which contains train 7). It conflicts in
  `src/app/editor/toolbarItems.ts` and `src/ui/strings/editor.ts`. Keep both sides: B3x's region stays whole and
  unchanged, and the sync train's lines stay whole and unchanged. Do not merge anything else in this round; the
  coordinator merges B8 and B3x together in train 8.

## Rulings

1. **R1, ruling 9's Playwright bullets.** Each bullet in `e2e/b3x-ink-extras.spec.ts` asserts its effect:
   - **Lasso filters** (`spec:451-465`): with Study Tape off, draw a lasso around both ink and a tape strip, and
     assert that the selection holds the ink's ids and not the strip's. With Handwriting off, the same lasso selects
     the strip and not the ink. Read the ids through `__nen`.
   - **Pencil, wet equals committed** (`spec:177`): hold the Pencil down after the last move, read the wet layer at
     sample points on the stroke (`__nen.editor.probe(x, y)`, as in `e2e/editor-ink.spec.ts:25-33`), lift, and
     compare the committed pixels at the same points. State the tolerance in the test and in the note.
   - **Grain hole** (`spec:216-244`): sample pixels on the stroke's body, away from its ends, and assert that at
     least one matches the paper colour sampled beside the stroke (state the tolerance) while most are ink. Add a
     control: the same sampling on a Ballpoint stroke finds no paper pixel. Drop the alpha count.
   - **Return** (`spec:577-580`): assert that each of two Returns moves the frame down one line. Then, in a 2-page
     notebook, press Return in a bounded loop until the frame leaves page 1, and assert that the frame is on page 2
     at its first line.
   - **Tab 2** (new): with the pane open in tab 1, draw a stroke in tab 2 on the same page and assert that tab 1's
     overview redraws (an overview pixel at the stroke's place turns ink). Then hold a pointer down on tab 1's page
     (or use `palmContact`) while tab 2 draws again: no redraw while it is held, and one redraw after the lift.
   - **Close** (`spec:601-603`): compare every `CameraState` field before opening and after Close with
     `__nen.engine.getSnapshot`, exactly, for the case where the last frame is inside the viewport.
   - **Erase** (`spec:415`, `:444-446`): record the ink's ids before each erase and assert the same ids afterwards,
     with the strip's id gone.
   - **Reveal** (`spec:313-314`): compare the ink sample after the reveal with the sample taken at `:276` (state the
     tolerance), not just that ink is present.
   - **Reduced motion** (`spec:612-621`): B3x defines no animation or transition. Replace the claim with a check of
     the effect: under reduced motion, `getAnimations({ subtree: true })` on the open pane and on the Study Tape
     options is empty. Say in a comment that this guards future animations.
   - **Axe** (`spec:582-591`): replace the comment and both `disableRules` calls with:
     - a pane-scoped run with nothing disabled, `include('[data-testid="zoom-box-pane"]')`, light and dark: zero
       violations;
     - the full-page runs, light and dark, with nothing disabled and only B4's pill excluded
       (`exclude('[data-testid="page-indicator-wrap"]')`): zero violations. The comment names KNOWN_ISSUES `B4PILL`
       and the cause, the zoom suffix (n1). When B4 fixes the pill, the exclude goes.
2. **m1, the overview is stale after close and reopen.** Opening the box always starts a fresh overview job for the
   current page: reset the renderer on close, or force `setPage` on open. A stroke added and a stroke removed while
   the box was closed show correctly on reopen. Opening stays sliced as ruling 8 requires. Add a unit test (close,
   add one stroke and remove another, reopen) and show that it fails without the fix: quote the assertion.
3. **m3, the shield test gaps (tests only).** In `tape.test.ts`:
   - add a thick-candidate edge case that kills M-R3b (`pad = radius` at `shield.ts:178`): an eraser passing just
     outside a strip, within its radius plus the half-width of a thick stroke under the strip's edge;
   - randomise strip position, angle and width in the session property (`:1415-1468`).
   - Apply M-R3b and M-R1b, run, quote the failing assertions, and restore `shield.ts` with `git restore`.
4. **n7, the Study Tape options shot** (`spec:281-285`): the toolbar button "Study Tape" never exists, so the branch
   skips silently. Open the options as a user does (More, then Study Tape while tape is the active tool), assert the
   panel is visible with no `if`, and take `tape-options-light` and `tape-options-dark` shots.
5. **n6, Tab:** in the E2E for rulings 4 and 17, reach at least one pane control with Tab from the focused pane
   instead of `focus()`, and assert the focus.

## Coordinator decisions (no change in this round)

At the merge the coordinator records in `docs/KNOWN_ISSUES.md`:
- m2, with the tape concurrency limit (X4).
- m4: the overview slice budget miss (p95 27 ms, max 49 ms under load ≈ 39) is accepted for now. Follow-up: draw a
  chunk's strokes in deadline-sized sub-batches if B1b's `appendInk` composes additively, otherwise a B1b ruling,
  with a device measurement in the performance pass.
- m5: re-measure the X8 numbers on a device.
- n3, n4, n5 and n8; n1 is fixed by ruling 1's comment, n2 by the note.
- `B4PILL` updated with the cause (the zoom suffix) and the fix the re-check names; then remove the exclude.
- Lazy-load the Zoom Box (≈ 6 KB gz) and `TapeOptionsPanel` (≈ 0.5 KB gz) on first use.
- The B3x-fix "Coordinator decisions" items and the re-check's unverified items.

## Done means

- Each ruling is met with its assertion. For rulings 2 and 3 the note quotes the failing assertions without the fix
  and with each mutant.
- Every shell starts with `. scripts/env.sh`. While building, use
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Run `npm run build:e2e` after the merge
  and after the ruling 2 change, before a spec run.
- Green before worker_done (light runs, no queue ticket):
  - `npx vitest run --maxWorkers=2 src/engine/tape src/engine/zoomBox src/app/editor/inkExtras src/engine/tools
    src/engine/selection src/app/editor/tools src/app/keyboard src/ui/toolbar src/ui/strings
    scripts/catalogue-guards.test.ts`;
  - `npm run typecheck` and `npm run lint`;
  - `npm run build`, `check:bundle` and `check:dist`; record the initial and editor deltas against `41a339c`
    (`node scripts/bundle-report.ts --base 41a339c`); the initial JS may grow at most 1.0 KB gz;
  - `E2E_PORT=5887 E2E_WORKERS=2 npx playwright test e2e/b3x-ink-extras.spec.ts --project=chromium-landscape`, and
    the same with `--project=webkit-portrait` under `nice -n 10`, each green twice in a row.
- Commit with clear messages, add "Fix round 2" to `docs/notes/B3x.md` (commands, results, tolerances, proofs),
  and report the head.
