You are fixing the cross-family re-review findings of task **B1b, the engine core and editor route**, on
NotEnoughNotes (Linux server). You run on Antigravity claude-opus-5-5; gemini-4-carbon will re-check your work.
Today is 2026-12-07.

Your worktree is a new child branch of the integration branch `Kav1n/feat-notenoughnotes-ipad-app` (head
`{BASE}`). That branch holds B0, B0t, U1, B1a, LX1, B2, B2w, B1b, B14, the AM3b wave-3b amendments, the re-review note
and your rulings. B9, B5 and B11 are still in flight. B3 (tools) and B3s (selection) are being built now in their own
worktrees against B1b's seams, which is why this fix runs in two stages.

1. Read `AGENTS.md` (Linux/bash: `. scripts/env.sh` first in every shell; `npm ci` once).
2. Then read `docs/task-specs/reviews/B1b-fix.md` (your rulings, binding), `docs/notes/B1b-rereview.md` (the
   findings, with probes and file references), `docs/task-specs/B1b.md` (allowed paths, deliverables, tests) and
   `docs/notes/B1b.md`. Read other docs only as the rulings name them.
3. **Stage A now:** rulings 1–4 only. Run the Stage A checks, commit, write the Stage A section of
   `docs/notes/B1b-fix.md`, then send worker_done with the branch head. The coordinator merges Stage A and sends
   Stage B (rulings 5–14) to you as a follow-up message in this same worktree.

Rules:
- `E2E_PORT=5880`, `E2E_WORKERS=2`, and wrap every test command in `timeout`. Run long commands in the foreground,
  never as a detached `( … ) &` job: background jobs can die when your command session ends, and you would wait on
  a log that never fills.
- Handwriting feel and zero data loss outrank everything else. Stay inside B1b's allowed paths plus the one named
  exception in ruling 1.2.
- Playwright serves `dist-e2e/`: run `npm run build:e2e` after source changes, before any Playwright run. Develop
  with single test files and single specs.
- Server CPU rules (owner; full text in `AGENTS.md` Environment and `_build-common.md`):
  - While building, check only what changed with
    `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`, plus the test files you are working
    on.
  - Focused Playwright runs use one spec file on `chromium-landscape`, unless the check needs Safari behaviour.
  - WebKit runs and loops run under `nice -n 10`.
- The full CI runs once, at the end of Stage B, and only through the wrapper of the shared server queue. Never wrap
  it in `heavy.sh` yourself, and keep the command on one line:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5880 -r "$PWD" -c 'timeout 3600 npm run ci'`
  - The queue allows at most 2 heavy runs server-wide, so it may wait; the `timeout` inside `-c` starts only when
    the run starts.
  - Multi-spec Playwright runs and repeat or flake loops go through the same queue.
  - If a Playwright worker hangs on teardown after the last test, kill only that process. Never use `pkill -f` with
    a pattern that matches your own shell.
- Commit small and often on your branch with clear messages (`fix(engine): …`). Never push. Never edit
  coordinator-owned docs (`docs/STATUS.md`, `docs/TASKS.md`, `docs/CHECKPOINTS.md`, `docs/MODEL_ROUTING.md`) or
  any spec or ruling file.
- No live Google, no OAuth, no paid services. If a ruling is ambiguous in a way that changes behaviour, or conflicts
  with code that B3 or B3s has landed, ask the coordinator (`orca orchestration ask`) and end your turn.
- If you must stop for any reason (including quota), commit, leave a precise "Wind-down state" section in
  `docs/notes/B1b-fix.md`, then send worker_done.

Finish each stage with worker_done. Report the branch head, the checks you ran with their results (for Stage B,
the CI pass count and duration), and anything not fixed.
