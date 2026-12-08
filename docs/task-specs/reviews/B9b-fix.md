# B9b-fix — coordinator rulings on the B9b review (2026-12-08)

Review: `docs/notes/B9b-review.md` on `Kav-1n/b9b-smart-views` (`2b792de`), by claude-sonnet-5-5, of the code at
`55793fe` (code identical to the CI head `adc0a56`). Verdict FIX NEEDED: 0 blockers, 1 major (issue 1), 3 minor (2 to
4) and 2 nits (5 and 6). The coordinator accepts every finding and rules how each is fixed, including the long-press
helper (ruling 2), the unit-level axe (ruling 3) and the `mutate` exception (ruling 4).

The fixer is gemini-4-hydrogen, the B9b builder, in its worktree on `Kav-1n/b9b-smart-views` (port 5893);
claude-sonnet-5-5 re-checks. First run `git merge Kav1n/feat-notenoughnotes-ipad-app` and keep both sides of every
owner block. Paths: B9b's allowed paths (`docs/task-specs/B9b.md`) and the exception named in ruling 4.

## Rulings

1. **Issue 1 major, the Edit sheet overwrites concurrent edits.** A save writes only what the user changed.
   - New pure helper `smartViewEditPatch(before, after): SmartViewPatch` in `src/app/library/smartViews/`. `before` is
     the record the sheet opened with (`panel.view`); `after` is the sheet's value. A field is in the patch only when
     `after` differs from `before`, and the name is compared after `trim()`. Tags are a delta: `tagsAdded` (in `after`,
     not in `before`) and `tagsRemoved` (in `before`, not in `after`), each sorted and without duplicates.
   - `SmartViewPatch` (`src/model/library.ts`, B9b block) drops `tags` and gains `tagsAdded?: readonly string[]` and
     `tagsRemoved?: readonly string[]`. `update` sets or deletes only those keys of the nested tags map, in its one
     transaction, and never deletes a key it was not told to remove. `create` keeps its full `tags` input. Update every
     caller and test that passed `tags` to `update`.
   - `index.tsx` calls `lib.smartViews.update(panel.view.id, patch)` through `mutate` only when the patch is not empty.
     A save with no change closes the sheet, writes nothing and adds no undo step.
   - Tests:
     - helper unit tests: an unchanged value gives `{}`; each field changed alone; a name that differs only in outer
       spaces is unchanged; tags added, removed, and both;
     - the review's probe as a model test with two `Y.Doc`s: A renames the view to `Renamed` and adds `t9`; B saves
       from its stale snapshot with only `starred` changed and `t1` removed; after sync both docs hold `Renamed`, `t9`,
       the new `starred` value and no `t1`;
     - a jsdom test of the sheet-to-update path: open Edit, rename the view through the accessor (as sync would),
       change one other field in the sheet, Save; the rename survives, and so does a tag added the same way.
   - Show in the note that the jsdom sheet test fails on `55793fe` (the two-doc test uses the new patch fields, so it
     cannot run there).
2. **Issue 2 minor, long-press on a sidebar row.** No shared long-press helper exists in `src/ui` (`FocusPuck` and
   `ToolbarCapsule` keep private ones), so build a small hook inside `src/app/library/smartViews/` with its own test
   file.
   - Touch and pen pointers only (a mouse keeps right-click). It fires after 450 ms with less than 10 pt drift: two
     named constants, with a comment citing ADR-0006 §3. Pointer up, pointer cancel, more drift or a scroll cancels it.
   - On firing it opens the same row menu as the ellipsis button, anchored at the press point. The click that ends the
     press does not navigate. If `contextmenu` also fires for the same press, the menu still opens once.
   - The row link gets `-webkit-touch-callout: none` in `SmartViews.module.css`, so the iPad link callout does not
     cover the menu.
   - No menu while `readOnly`, as for right-click. The ellipsis button and `onContextMenu` stay.
   - Tests with fake timers: no menu at 449 ms and a menu at 450 ms; pointer up at 300 ms cancels; 11 pt of drift
     cancels; the click after the menu opens does not navigate; a mouse press never opens it; read-only never opens it.
   - Real-iPad behaviour stays **unverified**; say so in the note.
3. **Issue 3 minor, the missing tests.**
   - R6: library undo and redo of a view's create, edit, move and delete. One undo restores the earlier state, one
     redo re-applies it, and the undo label is the action's `en.ts` key. Put them in a new test file under
     `src/app/library/smartViews/` that renders the library with its real history.
   - R5, with fake timers and a fake `services.clock`: exactly one timer is pending, for the next local midnight; at
     midnight a `today` view's count changes; a `visibilitychange` to visible after the date changed while hidden
     re-evaluates; unmount leaves no pending timer.
   - R1, in `router.test.ts`: Back from `#/view/<id>` goes to `#/`; the Editor's Back from a notebook opened from a
     view returns to `#/view/<id>`.
   - Axe: there is no unit-level axe harness in the repo, so a unit axe test is not required. The E2E axe test
     (`[LIB-5] @layout …`) must scan the open builder sheet and the delete `alertdialog` in light and dark; add the
     dialog scan if it is missing.
4. **Issue 4 minor, Delete navigates after a failed write.** Named exception: B9's `mutate` in
   `src/app/library/index.tsx` (outside the B9b blocks) returns a `boolean`: `false` when `lib` is read-only or the
   write threw (after the toast), `true` otherwise. Other callers may ignore it. The delete dialog navigates to `#/`
   with `replace: true` only on `true`. Test: a delete whose write throws keeps the view route and shows the error
   toast.
5. **Nit 5.** Every `Y.Map` check in the B9b blocks of `library.ts` uses `isYMap`, as the neighbouring code does
   (lines 1364-1367 and `syncSmartViewTagsInTx`).
6. **Nit 6.** `docs/notes/B9b.md` records the builder's CI as "stage 7: 3 unrelated WebKit failures", names the three
   tests, drops any claim that every stage passed, and cites the reviewer's two solo runs of `b2w-boot.spec.ts` on
   webkit-landscape (7/7 both times) as the evidence that `:451` is load flake.

## Coordinator decisions

- B9-fix2 (the B9 fix round, `Kav-1n/b9-library`) is in its re-check. It merges cleanly with this branch (checked with
  `git merge-tree`). If it lands on integration before your final CI, merge integration again before that CI; the
  coordinator messages you when it lands.

## Done means

- Each ruling is met with its tests. The jsdom sheet test of ruling 1 fails on `55793fe`; the note shows how.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`.
- Typecheck, ESLint, the `src/app/library`, `src/model` and `src/app/router` unit tests, and one single-spec run of
  `e2e/b9b-smart-views.spec.ts` on chromium-landscape are green. Playwright serves `dist-e2e/`: run
  `npm run build:e2e` after source changes before the run.
- The full CI passes once at the end, through the queue only:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5893 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  Its pre-flight runs Prettier and ESLint on your changed files and refuses to queue if they fail. Do not edit the
  worktree while the ticket waits. WebKit failures in `e2e/editor-core.spec.ts` belong to B1b-fix Stage B: name them in
  the note and do not chase them. If `b2w-boot.spec.ts:451` fails again, run that spec alone on webkit-landscape and
  record the result. If those are the only failures, run `npm run ci -- --from 8` directly and record the result.
- The note `docs/notes/B9b.md` gets a section "Review fixes (2026-12-08)" that maps each ruling to its commits and
  tests.
- Commit on `Kav-1n/b9b-smart-views` with clear messages; do not push. Report with `worker_done`: the head, the CI log
  path and its result.
