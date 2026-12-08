# B3-fix4 — coordinator rulings on B3 re-check 3 (2026-12-08)

Re-check 3: section "Re-check 3 (2026-12-08)" of `docs/notes/B3-review.md` (`f66a0f3` on `Kav-1n/b3-tools`), by
claude-opus-5-5, of the code at `1bb9298`. Verdict FIX NEEDED: 0 blocker, 0 major, 1 minor (finding 1) and 4 nits
(2 to 5), none blocking the merge. The coordinator accepts every finding. `f66a0f3` is in merge train 2 as it is;
this round is a small follow-up on top of it for the next train, and **B3's last fix round**: anything new that
re-check 4 finds below major goes to `docs/KNOWN_ISSUES.md`, not to another round.

The fixer is gemini-4-neon, the B3 builder, in its worktree on `Kav-1n/b3-tools` (port 5881); claude-opus-5-5
re-checks. Paths: B3's allowed paths (`docs/task-specs/B3.md`) and the exceptions in `B3-fix.md` to `B3-fix3.md`.
Do not merge integration in this round; the next merge train tests the merged head.

## Rulings

1. **Finding 1 minor, ruling 8's cap tests pass when the snap rule ignores the cap.** Apply the reviewer's change in
   `tools.test.ts`: record `rig.haptics` once the hold delay has passed, before pointer up, and expect
   `['alignment']` at `MAX_SAMPLES` and `[]` at `MAX_SAMPLES + 1`. The mutations R8-cap-pen and R8-cap-hl (the pen's
   or the highlighter's `canSnap` always returns `true`) must fail it; show both in the note.
2. **Nit 2, the screen's `mounted` wiring is untested.** In `chromeBinding.test.tsx`, which already renders
   `EditorScreen` with `mountEngine` mocked: start the mocked status with `mounted: false` and flip it through
   `subscribe`. Expect only `back` and `more` in the captured `items` first, then every tool button in the first
   render after the flip. The mutation R1-screen (`EditorScreen.tsx` always passes `mounted: true`) must fail it;
   show that in the note.
3. **Nit 3, ruling 8's failure evidence.** The note shows R8-anchor failing (`tools.test.ts`, the opposite-corner
   check) next to ruling 1's two mutations.
4. **Nit 4, the other literal `true` fallbacks.** Ruling 7 covers them: a default lives in one named place, not in
   literals spread over the tools.
   - `highlighterStraight ?? true` (`highlighter.ts`, `ToolOptionsPopover.tsx`): use
     `DEFAULT_TOOLS_STATE.highlighterStraight`, as ruling 7 did for `shapeAngleLock`.
   - `ctx.settings.hoverPreview?.() ?? true` (`pen.ts`, `shape.ts`, `eraser.ts`, `highlighter.ts`): add one named
     engine default for hover preview next to `DEFAULT_TOOLS_STATE` and use it in all four tools. Keep
     `hoverPreview?()` optional on the settings channel (`src/engine/types.ts` and its implementers stay as they
     are). The value stays `true`, as the device default (`keys.ts`, `hoverPreview: booleanSpec(true)`).
   - After this, no literal `true` default for these flags remains in `src/engine/tools` or
     `ToolOptionsPopover.tsx`. Behaviour does not change.
5. **Nit 5, two small details.**
   - One helper for the two-frame wait in `e2e/b3-toolbar.spec.ts`, used by both layout loops.
   - Restore the comment above the guard in `toolbarItems.ts`: "No stub tool buttons before the engine reports
     mounted (no pop-in; B1b Stage A ruling)."

## Done means

- Each ruling is met. The tests for rulings 1 and 2 fail on the named mutations; the note shows how.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Playwright serves
  `dist-e2e/`: run `npm run build:e2e` after source changes, before a single-spec run.
- Green before worker_done:
  - typecheck and ESLint;
  - the `src/engine/tools`, `src/engine/overlay`, `src/app/editor` and `src/app/services/device` unit tests;
  - one single-spec run of `b3-toolbar.spec.ts` on chromium-landscape;
  - `npm run build` and `check:bundle`: initial JS within +0.2 KB gz of `1bb9298` (193.1 KB).
- No full CI and no ticket: the next merge train is B3's merge CI.
- Add a "Fix round 4" section to `docs/notes/B3.md`: the rulings with commits, the commands with results, the
  mutation evidence and the bundle numbers. Commit with clear messages, do not push, then send worker_done with the
  head.
