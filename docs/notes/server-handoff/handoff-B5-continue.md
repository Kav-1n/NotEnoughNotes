B5 is not done yet, so it does not go to review. Please continue on Kav-1n/b5-text (port 5885) until every
Deliverable and every Acceptance checklist item in docs/task-specs/B5.md is met. The Wind-down list in
docs/notes/B5.md (items 1 to 7) is the minimum, in that order: handles (item 11), link chip (item 12), measured size
written back to frame and setEditable(false) while history.busy, the Escape/J12 chain, Tab into the format bar and
keyboard-aware placement, the keybinding audit with MARK_ORDER pinned by a property test, the missing unit, property
and E2E tests, and the chunk sizes against PRD §7.1.

Coordinator rulings (2026-12-08):

1. Merge Kav1n/feat-notenoughnotes-ipad-app into your branch first. It has engine code you do not have (B1b Stage A,
   including 30631b4 "active-tool seam: one EngineToolRegistry, default tool after the installs" and 1cc0980). Keep
   both sides in shared files (en.ts, installs.ts, compose.ts). I will tell you when B9, B9i and OB3b land there
   (within the hour); merge it again before your final CI.
2. ExportEnv exception. You may add one member to ExportEnv in src/engine/types.ts and change nothing else in that
   file: `readonly page: PageAccessor;` with a one-line doc comment (the page being exported). exportPart then returns
   `{ kind: 'text', frame, runs: await measureText(item, env.page.textFragment(item.id)) }`, and `runs: []` when the
   fragment is missing. Unit-test it. I will amend ARCHITECTURE.md §6.5 and tell the B7 spec drafter.
3. The T shortcut: find out why it does not switch tools (check it again after the merge in ruling 1). Fix it if the
   cause is inside your allowed paths; otherwise record the cause, the file and the owning task in the note.
4. No portrait skips. [TXT-1] and [TXT-2] must run on every B0 project: reach the Text box tool through the toolbar
   overflow menu on portrait (or through an existing e2e hook), as a real user would.
5. Finger taps creating boxes stay with B12's tap routing (item 10, J11). Do not add touch handling to the tool.
6. While building, use /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh and single-spec
   Playwright runs. Run one full CI at the end, after the second merge, through
   /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5885 -r "$PWD" -c 'timeout 2700 npm run ci'
7. Update docs/notes/B5.md: the Outcome says Complete only when every item is met, every ruling above maps to its
   commits and tests, and the Wind-down section lists only what is genuinely left. Send worker_done after that CI,
   with the head SHA and the CI result.
