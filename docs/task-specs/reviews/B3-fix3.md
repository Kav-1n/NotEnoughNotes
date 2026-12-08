# B3-fix3 — coordinator rulings on B3 re-check 2 (2026-12-08)

Re-check 2: section "Re-check 2 (2026-12-08)" of `docs/notes/B3-review.md` (`be5be6d` on `Kav-1n/b3-tools`), by
claude-opus-5-5, of the code at `16c9787`. Verdict FIX NEEDED: 0 blocker, 0 major, 3 minor (findings 1 to 3) and
6 nits (4 to 9), none blocking the merge. The coordinator accepts every finding. B3 at `16c9787` merges with B3s
through merge train 1 (ticket 114); this round is a follow-up on top of it.

The fixer is gemini-4-neon, the B3 builder, in its worktree on `Kav-1n/b3-tools` (port 5881); claude-opus-5-5
re-checks. Paths: B3's allowed paths (`docs/task-specs/B3.md`), the exceptions in `B3-fix.md` and `B3-fix2.md`, and
the named exception in ruling 1.

**Integration merge.** Start the fixes now on the current head. Before you send worker_done, check whether
integration (`Kav1n/feat-notenoughnotes-ipad-app`) contains the train-1 merge (its log has a commit whose subject
starts with "Merge Kav1n/train-1"). If it does, run `git merge Kav1n/feat-notenoughnotes-ipad-app` and keep both
sides of every owner block. B3s's region follows B3's in `installs.ts`, `keys.ts`, `device.test.ts` and
`src/test/services.ts`, and B3s added `PagesApi.hold()`. The train already fixed the stubs in `tools.test.ts` and
`toolsUi.test.tsx`, so keep those lines. If integration does not contain it yet, do not merge; say so in worker_done.

## Rulings

1. **Finding 1 minor, the toolbar pops in at mount.**
   - Restore the early return in `src/app/editor/toolbarItems.ts`: no tool buttons, and no stub Pen, until the engine
     reports mounted (B3 spec, "no pop-in"; B1b Stage A).
   - Named exception: `src/app/editor/EditorScreen.integration.test.tsx` (B1b's file), one line only. In Stage B's
     read-only test, wait for the Pen button before the disabled checks:
     `await until(() => button(t('editor.toolPen')) !== null);`. Change nothing else in that file.
   - Add a unit test: no tool buttons while `mounted` is false, and all of them in one render once it is true.
2. **Finding 2 minor, ruling 1 tests use only stub tools.** Add an overlay test that runs the real tools, as a table
   over ballpoint, highlighter, eraser and shape. For each tool:
   - activating it makes no width writes;
   - `onHover(p)` sizes the canvas;
   - `onHover(null)` clears it;
   - the release comes after `OVERLAY_RELEASE_IDLE_MS`.
   The reviewer's mutation M1f (the real pen's `overlayActive` always returns true) must fail it; show that in the
   note.
3. **Finding 3 minor, TOOL-3 does not check where the radial opens.** For the top-left puck, assert the radial box
   at x = 20 ± 1 and y = 44 ± 1. A build that opens the radial at the viewport centre must fail TOOL-3; show that in
   the note.
4. **Nit 4, bundle numbers at the head.** Add the line +0.97 KB at `16c9787` against `3a7b639` to the note. Measure
   again at this round's head (initial JS and the editor chunk, KB gz), and again after the integration merge if you
   make one.
5. **Nit 5, no version in the `tools.state` check.** Keep it without a version. In the note, record the contract:
   - `tools.state` is parsed field by field with defaults (`settings.ts`), so an added field needs no version;
   - a breaking change uses a new key name (for example `tools.state.v2`) and migrates from the old key.
6. **Nit 6, two E2E details.**
   - TOOL-1 also checks the 20 pt band for the top dock.
   - The layout loops wait two animation frames after `setViewportSize` before they read `scrollWidth`.
7. **Nit 7, `shapeAngleLock ?? true`.**
   - Make `shapeAngleLock` required in the snapshot type (`types.ts`) and set it where the snapshot is built.
   - If code outside B3 builds snapshots, use the named default constant instead.
   - Either way, no literal `true` in `pen.ts` or `shape.ts`.
8. **Nit 8, a test title and an untested cap.**
   - Add the anchor check that the R1e and R1f test title promises (the opposite corner stays put, ± 0.5).
   - Add unit tests for the pens' own snap rule, `builder.sampleCount <= MAX_SAMPLES`, for the pen and the
     highlighter: at the cap the shape snaps, one sample over it does not.
9. **Nit 9, integration-merge edits no ruling listed.** Accepted as they are:
   - `src/features/text/integration.test.ts` (+15 lines, the B3 `EngineStrings` members);
   - `src/app/editor/EditorScreen.integration.test.tsx` (the one import line that follows the ballpoint's move).
   `e2e/support/text.ts` going back to a pointer click is the hand-over B5 asked for. No action.

## Done means

- Each ruling is met. The tests for rulings 1, 2, 3 and 8 fail on `16c9787` (or on the named mutation); the note
  shows how.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Playwright serves
  `dist-e2e/`: run `npm run build:e2e` after source changes, before a single-spec run.
- Green before worker_done:
  - typecheck and ESLint;
  - the `src/engine/tools`, `src/engine/overlay`, `src/app/editor` and `src/app/services/device` unit tests;
  - single-spec runs of `b3-toolbar.spec.ts` and `b3-tools.spec.ts` on chromium-landscape;
  - one run of `b3-toolbar.spec.ts` on webkit-portrait.
- No full CI: B3's next merge CI is a merge train. Do not queue a ticket.
- Add a "Fix round 3" section to `docs/notes/B3.md`: the rulings with commits, the commands with results, and the
  bundle numbers. Commit with clear messages, do not push, then send worker_done with the head.
