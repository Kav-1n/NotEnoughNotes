# B9-fix3 — coordinator rulings on the B9 re-check 2 (2026-12-08)

Re-check: section "Re-check 2 (2026-12-08)" of `docs/notes/B9-review.md` on `Kav-1n/b9-library` (`c39608b`), by
claude-opus-5-5, of the code at `66a293d`. Verdict FIX NEEDED: B9-fix2 rulings 2 to 7 and 9 are met, and each test for
rulings 1 to 4 fails on the old code and passes at the head. New findings: 0 blocker, 1 major (N5), 1 minor (N6) and 4
nits (N7 to N10). The coordinator accepts every finding and rules the two questions the re-check leaves open: which cap
fix to use (ruling 1) and the screenshot record (ruling 2).

The fixer is gemini-4-neon, the B9-fix2 fixer, on `Kav-1n/b9-library` (port 5877); claude-opus-5-5 re-checks (port
5879). First run `git merge Kav1n/feat-notenoughnotes-ipad-app` (docs and `ci-slot.sh` only since your last merge).
Paths: the B9-fix2 paths (B9's allowed paths, `src/ui/overlays/Popover.tsx`, the scrim handler in
`src/ui/overlays/Sheet.tsx`, the popover rules in `src/ui/overlays/Overlays.module.css`,
`src/ui/overlays/overlays.test.tsx` and `e2e/support/axe.ts`), plus `settleTransitions` in `e2e/support/media.ts` for
ruling 6 only.

## Rulings

1. **N5 major, keep the 60vh cap.** Use the re-check's option B. The design cap stays in CSS, and the position code
   supplies only the free space.
   - `computePopoverPosition` no longer returns `maxBlockSize`. It returns the custom property `--popover-space` (for
     example `644px`) in both the flipped and the below branch. The no-anchor branch sets nothing.
   - The `.popover` rule in `Overlays.module.css` becomes
     `max-block-size: min(60vh, calc(var(--vv-height, 100dvh) - 96px), var(--popover-space, 100vh))`. A flipped popover
     keeps its bottom edge pinned, so its 8 pt gap holds when 60vh is the smaller cap.
   - Tests:
     - `overlays.test.tsx:110` asserts `--popover-space` (and no inline `max-block-size`) for the below, flipped and
       short-window cases;
     - a new E2E case in `e2e/library-core.spec.ts` repeats the re-check probe: append tall content to the open
       `Library options` popover and check that its height is at most `0.6 × innerHeight` (1 pt tolerance) at
       1180 × 820, and that a below popover from a mid-screen chip still ends at least 24 pt above the window bottom.
   - Show in the note that the new E2E case fails at `66a293d`.
2. **N6 minor, the screenshot record.** Ruling 8's shots are accepted as the 12 inspected shots in
   `.shots/B9-recheck2/` (re-check 2). Nothing to retake. The note lists them by name, with a pointer to the re-check
   section.
3. **N7 nit, the flip rule.** Flip above only when the window is too short below (the existing test at `Popover.tsx:76`)
   and there is more room above than below (`anchor.top − 8 − minTop > vh − 24 − anchor.bottom − 8`). Add the vh 300,
   anchor top 60 case to `overlays.test.tsx:110`: it opens below with 164 pt of space.
4. **N8 nit, three stronger tests.**
   - `library-core.spec.ts:497–499`: a signed gap; the chip opens below, so `popBox.y − chipBottom` is in [6, 10].
   - `library-core.spec.ts:696–703`: on a project with touch, tap with `page.touchscreen.tap` and do not call
     `focus()` first; keep the mouse path elsewhere.
   - `library-core.spec.ts:618`: add a third folder level to the fixture; assert one disclosure x for every row and an
     icon x of `iconX(level 1) + 16 × (level − 1)`.
5. **N9 nit, the note.** Fix `docs/notes/B9.md` at `:100` (four items), `:136` (the ruling 9 commit is `66a293d`),
   `:145` (the ruling 3 proof is the `cff7465` `Sheet` failure; the flipped-distance failure belongs to ruling 1's
   `:520`) and `:92–97` (ruling 2's shot list).
6. **N10 nit, one transition wait.** `expectNoAxeViolations` calls
   `await settleTransitions(page, 2_000).catch(() => undefined)` instead of its own copy of the predicate. If the
   `CSSTransition` feature check matters, move it into `settleTransitions`; that is the only change allowed in
   `e2e/support/media.ts`.

## Coordinator decisions

- **The B3 cross-check replaces the combined full CI.** B9-fix2 said the branch that merges second runs its full CI
  on the code combined with B3. The re-check showed that the combined CI would not catch N5, and B3 does not touch
  `src/ui/overlays`. Re-check 3 instead repeats the B3 cross-check: B3's Pen options on B3 plus this branch's overlay
  files stays at or under 60vh, and `e2e/b3-toolbar.spec.ts` and `e2e/b3-tools.spec.ts` pass on that code. The next
  branch CI that runs after both land on integration covers the rest. B3 and B9 do not wait for each other.
- **Re-check in parallel with the CI.** When your fixes are committed and the focused checks pass, queue the full CI.
  Then send the coordinator a message with the head and the ticket number (not `worker_done`), so re-check 3 can start
  while the ticket waits. Report `worker_done` with the CI result. Do not edit the worktree while the ticket waits or
  runs. The re-checker does all its runs in a scratch worktree at your head, not in `b9-library`.

## Done means

- Each ruling is met. The ruling 1 E2E case fails at `66a293d`; the note shows the failing run.
- Playwright serves `dist-e2e/`: run `npm run build:e2e` after every source change before a single-spec run.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`.
- Typecheck, ESLint, the `src/ui/overlays` and `src/app/library` unit tests, and single-spec runs of
  `e2e/library-core.spec.ts`, `e2e/library-layout.spec.ts` and `e2e/u1-a11y-and-shell.spec.ts` on chromium-landscape
  are green.
- The full CI passes once at the end, through the queue only:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5877 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  Failures in `e2e/editor-core.spec.ts` on WebKit belong to B1b-fix Stage B: name them in the note and do not chase
  them. If those are the only failures, run `npm run ci -- --from 8` directly and record the result.
- The note `docs/notes/B9.md` gets a section "Review fixes 3 (2026-12-08)" that maps each ruling to commits and tests.
