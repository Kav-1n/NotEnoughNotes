You are fixing the review findings of task **B9, the Library**, on NotEnoughNotes (Linux server). You run on
Antigravity gemini-4-neon; a Claude model will re-check your work. Today is 2026-12-07.

Your worktree is `~/orca/workspaces/NotEnoughNotes/b9-library`, branch `Kav-1n/b9-library` (head `cff7465`, which adds
the review on top of the coordinator's merge `fcae510`). The previous builder sessions are gone; you continue their
work. `node_modules` is installed.

1. `git fetch origin` and merge `origin/Kav1n/feat-notenoughnotes-ipad-app` (a normal merge commit; it brings only
   docs, including your rulings).
2. Read `AGENTS.md` (Linux/bash: `. scripts/env.sh` first in every shell), then
   `docs/task-specs/reviews/B9-fix.md` (your rulings: binding), `docs/notes/B9-review.md`, `docs/task-specs/B9.md`
   and `docs/notes/B9.md`. Design sources: `docs/design/screens/01-library.md`, `docs/design/ia.md`,
   `docs/design/components.md`.
3. Fix every ruling in `B9-fix.md`, inside B9's allowed paths plus the two coordinator exceptions it names
   (rulings 5 and 9). Add the tests the rulings ask for.

Rules:
- `E2E_PORT=5877`, `E2E_WORKERS=2`, `timeout` on every command. Develop with single test files and single specs.
  Playwright serves `dist-e2e/`: run `npm run build:e2e` after source changes, before any Playwright run.
- Run long commands in the foreground with a `timeout`, never as a detached `( … ) &` job: background jobs can die
  when your command session ends, and you would wait on a log that never fills.
- Run the full CI once at the end, only through the queue:
  `NEN_CI_SLOTS=2 scripts/ci-slot.sh -p 5877 -c 'timeout 2700 npm run ci'`. If a Playwright worker hangs on teardown
  after the last test, kill only that process (never `pkill -f` with a pattern that matches your own shell).
- Commit small and often on the branch; never push; never edit coordinator-owned docs (`docs/STATUS.md`,
  `docs/TASKS.md`, `docs/CHECKPOINTS.md`, `docs/MODEL_ROUTING.md`, `docs/task-specs/reviews/*-fix.md`).
- If you must stop for any reason (including quota), commit, leave a precise "Wind-down state" section in
  `docs/notes/B9.md`, then send worker_done.

Finish with worker_done: branch head, CI result (pass count and duration), and anything not fixed.
