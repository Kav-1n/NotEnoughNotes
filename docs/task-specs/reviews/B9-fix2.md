# B9-fix2 — coordinator rulings on the B9 re-check (2026-12-08)

Re-check: section "Re-check (2026-12-07)" of `docs/notes/B9-review.md` on `Kav-1n/b9-library` (`b03dc07`), by
claude-opus-5-5. Verdict FIX NEEDED: the CI blocker is fixed and 10 of the 13 B9-fix rulings are met; new findings are
0 blocker, 1 major (N1), 3 minor (N2 to N4) and 4 nits. The coordinator accepts every finding.

The coordinator merged B9 into `Kav1n/feat-notenoughnotes-ipad-app` on 2026-12-08 with these findings tracked as a
must-fix before wave 4: there is no blocker, the CI is green apart from the B1b-fix WebKit cases in
`e2e/editor-core.spec.ts`, every fix is local UI work that changes no API, and B4, B9b, B12 and B11w wait on B9.

The fixer is gemini-4-neon, on `Kav-1n/b9-library`; claude-opus-5-5 re-checks. First merge
`Kav1n/feat-notenoughnotes-ipad-app` into the branch (it now holds B9, B9i's per-kind import seam and OB3b's owner
blocks) and work on top. Paths: B9's allowed paths (`docs/task-specs/B9.md`) plus the coordinator exceptions in
rulings 1 and 4: `src/ui/overlays/Popover.tsx`, the scrim handler in `src/ui/overlays/Sheet.tsx`, the popover rules
in `src/ui/overlays/Overlays.module.css` and `src/ui/overlays/overlays.test.tsx`.

## Rulings

1. **N1 major, flipped popovers (U1 exception).** Fix `computePopoverPosition` in U1's `Popover.tsx`, not with a
   B9-only header. When the popover opens above its anchor, pin its bottom edge (`insetBlockEnd: vh − anchor.top + 8`)
   and cap `maxBlockSize` at the space between `minTop` and that edge; when it opens below, cap `maxBlockSize` at the
   space between `anchor.bottom + 8` and the bottom safe area. Content scrolls inside the cap. Placement without an
   anchor, inline placement, handedness and the compact sheet stay as they are. Unit-test both directions, both caps
   and a short window. E2E in `e2e/library-core.spec.ts` at 1180 × 820: a bottom-row card's menu and the quarantine
   popover each have their near edge within 8 ± 2 pt of the trigger.
2. **N2 minor, the tree disclosure.** In `Library.module.css`, scope the label rule so it no longer matches the
   disclosure (for example `.navLink > span:not(.treeDisclosure)`) and pin the disclosure at
   `flex: 0 0 var(--size-touch-min)` with inline and block size `var(--size-touch-min)`. Parent and leaf rows are
   both 44 pt tall (no 52 pt rows), and chevrons line up within a level: the indent step is the only horizontal
   offset between levels. E2E: for a folder whose name has 40 or more characters, at 1180 (pinned sidebar) and at
   320 (drawer), the disclosure box is at least 44 × 44, every tree row is 44 ± 1 pt tall, and a tap at the
   disclosure's centre toggles `aria-expanded` without changing the hash.
3. **N3 minor, ruling 8 tests that prove the fix.** Extend `Library.test.tsx:432` and `library-core.spec.ts:436`.
   At medium width and up, assert `aria-modal="false"` and no `data-sheet-detent`; in the unit test also assert the
   inline position against a stubbed `getBoundingClientRect`, and in E2E the near edge within 8 ± 2 pt of the chip.
   At compact width, assert `data-sheet-detent="medium"`.
4. **N4 minor, focus after an outside tap (U1 exception).** Call `event.preventDefault()` before `onClose()` in the
   `mousedown` handlers of the `Popover` backdrop and the `Sheet` scrim, so the browser's default action no longer
   blurs the trigger that the overlay stack has just focused. Nothing else in `Sheet.tsx` changes. Unit-test both
   (focus ends on the trigger after a backdrop or scrim `mousedown`). E2E: after an outside tap on the `…` menu at
   1180 and at 320, `document.activeElement` is the trigger; run that test once on webkit-portrait for the touch path.
5. **Nit 1, colour transitions.** Remove `.shell button { transition-property: transform; }` from
   `Library.module.css:10`, so Library buttons keep U1's colour transitions. If buttons then lag behind the shell
   during a theme switch, describe it in the note: suppressing transitions during a theme switch is app-wide work for
   B13, which owns theme switching.
6. **Nit 2.** Remove `library.expandFolder` and `library.collapseFolder` from `en.ts` once nothing references them.
7. **Nit 3.** Accepted: the comment line at `e2e/u1-a11y-and-shell.spec.ts:288` stays.
8. **Nit 4, the note.** Fix `docs/notes/B9.md` lines 108, 109, 130, 143–144 and 147. Retake the `.shots/B9/`
   screenshots after the fixes (light and dark, 1180 and 320, the tree, an open menu and the quarantine popover),
   inspect them and list them (they stay uncommitted). Add a section "Review fixes 2 (2026-12-08)" that maps each
   ruling to its commits and tests.

## Coordinator decisions

- `preloadScreen('library')` in `src/app/compose.ts` stays. If `editor-core.spec.ts:7` still fails on WebKit after
  B1b-fix ruling 15 lands, the coordinator rules a follow-up that preloads only the initial route's screen.
- B3's `DockPopover` and `ToolOptionsPopover` and the dev gallery also use `Popover`. Whichever of B3 and this fix
  merges second runs its full CI on the combined code, which covers them.

## Done means

- Each ruling is met. The tests for rulings 1 to 4 fail on the code at `b03dc07`; the note shows each failing run.
- Playwright serves `dist-e2e/`: run `npm run build:e2e` after every source change before a single-spec run.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`.
- Typecheck, ESLint, `src/ui/overlays` and `src/app/library` unit tests, and single-spec runs of
  `e2e/library-core.spec.ts`, `e2e/library-layout.spec.ts` and `e2e/u1-a11y-and-shell.spec.ts` on chromium-landscape
  are green.
- The full CI passes once at the end, through the queue only:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5877 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  Failures in `e2e/editor-core.spec.ts` on WebKit belong to B1b-fix; name them in the note and do not chase them.
- The note section "Review fixes 2 (2026-12-08)" maps each ruling to commits and tests.
