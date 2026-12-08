# B3-fix2 — coordinator rulings on the B3 re-check (2026-12-08)

Re-check: section "Re-check (2026-12-08)" of `docs/notes/B3-review.md` (`c595f0f` on `Kav-1n/b3-tools`), by
claude-opus-5-5, of the code at `def66bb`. Verdict FIX NEEDED: 0 blocker, 1 major (finding 1), 6 minor (2 to 7) and
5 nits (8 to 12). The coordinator accepts every finding, assigns the overlay change in finding 1 to this round,
chooses the latch for finding 2, rules on finding 4, accepts the two edits in nit 11, and adds the owner's eraser
decision (ruling 13).

The fixer is gemini-4-neon, the B3 builder, in its worktree on `Kav-1n/b3-tools` (port 5881); claude-opus-5-5
re-checks. First run `git merge Kav1n/feat-notenoughnotes-ipad-app`: integration now holds B9b, `settleTransitions`
and the B9-fix2 and B9-fix3 `Popover.tsx` changes (`d063374`); the reviewer's trial merge was clean. Keep both sides of
every owner block. Then re-run the B3 popover E2E tests. Paths: B3's allowed paths (`docs/task-specs/B3.md`), the
exceptions in `B3-fix.md`, and the named exceptions in rulings 1, 11 and 13.

Integration's initial JS is 188.4 KB against the 200 KB budget, and several branches still have to merge, so every
kilobyte in the library entry counts (ruling 4).

## Rulings

1. **Finding 1 major, the hover overlay and the WebKit redo-then-reload loss.** Two parts; both are required.
   - **Stage B gate.** B3 merges only after B1b-fix Stage B is on integration (Stage B fixes the unload loss itself,
     B1b-fix ruling 15). The coordinator tells you when it lands. Then merge integration, run `npm run build:e2e`,
     and run this once through the queue (one line):
     `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5881 -r "$PWD" -c 'timeout 1200 npx playwright test e2e/editor-core.spec.ts:7 --project=webkit-landscape --project=webkit-portrait --repeat-each=10 --workers=2'`
     It must pass 20 of 20. Keep the test strict and unchanged. If it does not pass, stop and report the counts per
     project; do not loosen the test.
   - **No sized canvas when nothing is drawn.** Named exception: `src/engine/overlay/overlay.ts` and
     `overlay.test.ts` (B1b's files; no other open branch edits them).
     - Add `overlayActive?(): boolean` to `Tool` in `src/engine/types.ts`: true while the tool has something to draw
       on the overlay; cheap, no allocation. Absent means always active, so tools without it (B3s lasso, B14p laser)
       keep today's behaviour.
     - In `flush`: when the tool has no `renderOverlay` or `overlayActive` returns false, clear a dirty canvas once
       (keeping its size), schedule a release and return, without sizing the canvas or calling `renderOverlay`.
       When it is active, cancel a pending release, then size, clear and draw as today.
     - Release: after `OVERLAY_RELEASE_IDLE_MS` (exported, 1500) with no active flush, set the canvas width and
       height to 0, as `destroy` does. The delay keeps the canvas between strokes, so it is not reallocated on every
       Pencil lift. `destroy` cancels a pending release. Take the timers as optional `setTimer` and `clearTimer` in
       `OverlayDeps`, defaulting to `globalThis.setTimeout` and `clearTimeout`, so `engine.ts` does not change.
     - Add `active()` to `HoverPreview` in `hover.ts`. Pen, highlighter, shape and eraser implement `overlayActive` as
       "the hover preview is enabled and has a point".
     - Unit tests in `overlay.test.ts`: activating a B3 tool with no hover allocates no backing store; a hover sizes
       the canvas and draws; hover end clears it; the release happens after the idle constant and not before; two
       strokes inside the window do not reallocate (count the width writes); a tool without `overlayActive` behaves
       as today; `destroy` cancels the release.
2. **Finding 2 minor, the dead zone: latch.** The dead zone applies only until the pointer first leaves it. From then
   on, every move of that hold applies the delta since the snap, so returning to the snap point gives the snapped fit
   with no jump. Before the first exit, ruling 1 of `B3-fix.md` is unchanged: moves within the drift and
   pressure-only or tilt-only moves leave the fit exactly as snapped. Unit tests: a rectangle and an ellipse dragged
   20 pt out and back to the snap point end within 0.01 of the snapped parameters. Record the latch in the note.
3. **Finding 3 minor, ruling 10's check.** Use the reviewer's line:
   `export const _penToolIdsCheck: AssertEqual<(typeof PEN_TOOL_IDS)[number], PenToolId> = true;`
   Show in the note that dropping `'fineliner'` from `PEN_TOOL_IDS` now fails `tsc` (TS2322).
4. **Finding 4 minor, ruling 5's 2 KB limit.**
   - Measure the split as the reviewer suggests: one build with B3's `en.ts` region emptied, one with `keys.ts` not
     importing `toolsState.ts`. Record both numbers.
   - `keys.ts` must not import `toolsState.ts` at runtime. Keep a cheap shape check in `keys.ts` (an object, the
     expected version and top-level keys) and run the full parse in the editor chunk, where `toolsState.ts` loads.
   - After the integration merge, re-measure against that merge base, built the same way.
   - If what is left above +2 KB is only B3's strings and the icons the library shell needs, the coordinator waives
     it up to +2.5 KB (a later task splits `en.ts`). Anything else must move to the editor chunk. Correct the note.
5. **Finding 5 minor, the E2E gaps.** Add the missing assertions:
   - SHP-1: check the adjusts at `b3-shapes.spec.ts:143` and `:164` (the shape after the adjust, not only that a
     shape exists).
   - TOOL-1: dock the toolbar by drag; check the 20 pt bands; check the seeded order and hidden set.
   - TOOL-2: check the puck corner after the click at `:181`, and drag the puck. The preset editing and order E2E
     move to U2, which redesigns the preset slots; do not write them here.
   - TOOL-3: open the radial by long press near an edge and check the clamp at the pointer.
   - INK-1: a strict width comparison at `b3-ink.spec.ts:125` and the pressure-0 caption.
   - INK-3: the lock check; read the pref value instead of `?? 450` (`b3-ink.spec.ts:224`, `b3-shapes.spec.ts:30`).
   - INK-5: the size check.
   - Layout: one untagged test that loops `setViewportSize` over widths 320, 507, 744, 834, 1024 and 1366 in both
     orientations, on the default projects only.
   - Split the `@layout` test at `b3-tools.spec.ts:145` so it holds only layout checks.
   - The dark axe check at `b3-tools.spec.ts:165-166` uses integration's `settleTransitions` after the merge.
6. **Finding 6 minor, the puck-corner radio groups** (`DockPopover.tsx:67-94`, `settings/index.tsx:258-285`). Use
   `SegmentedControl`, with icons and accessible names if five segments crowd at 320 pt; or add a roving `tabIndex`
   and arrow keys per the APG radio-group pattern. Restore `window.innerWidth` in `toolsUi.test.tsx` after the tests
   that set it (`:451`, `:687`). Check the 44 pt targets in the `@layout` E2E.
7. **Finding 7 minor, the drift test** (`tools.test.ts:1157-1173`). Write it like P7: advance `delay − 50`, move
   exactly the drift, advance 60 and expect a snap. Add a `drift + 0.01` case that expects no snap. The test titles
   say what the tests assert.
8. **Nit 8, mutation survivors and untested paths.** Add tests that kill R1e and R1f (replace the loose check at
   `tools.test.ts:1137` with the 20 ± 0.5 pt expectation), R2d (a highlighter case), R7c, R7d and R7e (the wet layer
   shows the adjusted shape), n17b (no write at 149 ms, a write at 151 ms) and n18 (no snap when `canSnap` is false).
   Test the `pagehide`, hidden and popover-close flushes. Give E2 a recorder per canvas, so the test proves the wet
   layer ends empty. For R5a, add a source-scan unit test that `toolsState.ts` imports only types from `@/ink`
   (`eslint.config` is shared, so not there).
9. **Nit 9.** Do nit 15: drop the `Partial<…>` casts and always-true checks at `pen.ts:205-207`, `:222` and `:229`,
   and the `typeof current.engine.subscribe === 'function'` test at `EditorScreen.tsx:98`. Replace the literal 20 at
   `src/engine/tools/index.ts:244` and `:452` and `tools.test.ts:1258` with ruling 6's named constant.
10. **Nit 10.** The comments at `hover.ts:11` and `ToolsOverlay.tsx:30` say "B3 choice".
11. **Nit 11.** The coordinator accepts the edits to `src/engine/core/engine.test.ts` (+15 lines) and
    `src/harness/engine.ts` (+17 lines). List them in the note with the other accepted out-of-block edits.
12. **Nit 12, the note.** Make the reviewer's corrections (lines 48, 79, 90, 125, 140 and 142, and stages 8 and 9).
    Add a section "Re-check fixes (2026-12-08)" that maps each ruling here to its commits and tests.
13. **Owner decision: the eraser returns to the previous tool by default.** Kavin chose to turn "Return to previous
    tool after lifting" on by default (PRD INK-5 and `03-tool-options.md` already say so, `976c674`). Do not build a
    long-press one-shot eraser.
    - Set `autoDeselect: true` in `DEFAULT_ERASER_OPTIONS` (`toolsState.ts`). Nothing has shipped, so no migration.
    - Unit tests: the default is on; one erase stroke returns to the previous tool, or to the pen when there is none;
      with the setting off, the eraser stays active.
    - E2E: at `b3-ink.spec.ts:401-405`, do not click the switch; assert it is on, erase once and assert the previous
      tool is active again; then turn it off and assert the eraser stays after a stroke.
    - Named exception: any other unit or E2E test that the new default breaks (for example, one that erases twice in
      a row), only to select the eraser again or turn the setting off, whichever keeps the test's intent.
    - Record the change in the note.

## Coordinator decisions

- If everything else is done before Stage B lands, send worker_done with the state and what is left; the coordinator
  follows up with the merge step of ruling 1.
- U2 is a separate task stacked on `Kav-1n/b3-tools`. It owns the preset slots: `components.md` §1.3,
  `PRESET_SLOTS`, `presetIcon()`, `PresetSlot` and the TOOL-2 preset E2E. Do not change them beyond what these
  rulings need.
- At the merge, the coordinator records `chevron-up` in `docs/design/iconography.md` and the `EditorChrome`
  `moreOpen` follow-up in `docs/KNOWN_ISSUES.md`, tells B3x about `PEN_TOOL_IDS`, and tells B12, B3s and B3x about
  the eraser default.

## Done means

- Each ruling is met. The tests for rulings 1 (the overlay part), 2, 3, 7 and 13 fail on `def66bb`; the note shows
  how.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Playwright serves
  `dist-e2e/`: run `npm run build:e2e` after source changes before a single-spec run.
- Typecheck, ESLint, the `src/engine/tools`, `src/engine/overlay`, `src/app/editor` and `src/app/services/device`
  unit tests, and single-spec runs of the four B3 E2E files on chromium-landscape are green. Run
  `b3-toolbar.spec.ts` and `b3-ink.spec.ts` once each on webkit-portrait; no other WebKit runs before the gate.
- After Stage B is merged in: the 20 of 20 check of ruling 1, then one full CI through the queue only:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5881 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  The `editor-core.spec.ts` exemption of `B3-fix.md` no longer applies. Any failure needs a fix, or a named cause
  backed by a solo re-run.
- The note records the initial-JS numbers of ruling 4 and the head commit.
