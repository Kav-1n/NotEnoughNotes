You are fixing the review findings of task **B14, the PWA shell**, on NotEnoughNotes (Linux server). You run on
Antigravity claude-sonnet-5-5, the builder's model family; a Gemini model will re-check your work. Today is
2026-12-07.

Your worktree is `~/orca/workspaces/NotEnoughNotes/b14-pwa`, branch `Kav-1n/b14-pwa` (head `8085508`, which adds the
review). The previous builder session is gone; you continue its work.

1. `git fetch origin` and merge `origin/Kav1n/feat-notenoughnotes-ipad-app` (a normal merge commit; it brings only docs,
   including your rulings).
2. Read `AGENTS.md` (Linux/bash: `. scripts/env.sh` first in every shell; `npm ci` only if `node_modules` is missing),
   then `docs/task-specs/reviews/B14-fix.md` (your rulings: binding), `docs/notes/B14-review.md`,
   `docs/task-specs/B14.md` and `docs/notes/B14.md`.
3. Fix every ruling in `B14-fix.md`, inside B14's allowed paths. Add the tests the rulings ask for.

Rules:
- `E2E_PORT=5875`, `E2E_WORKERS=2`, `timeout` on every command. Develop with single test files and single specs.
- Run the full CI once at the end, only through the queue:
  `NEN_CI_SLOTS=2 scripts/ci-slot.sh -p 5875 -c 'timeout 2700 npm run ci'`. If a Playwright worker hangs on teardown
  after the last test, kill only that process (never `pkill -f` with a pattern that matches your own shell).
- Commit small and often on the branch; never push; never edit coordinator-owned docs (`docs/STATUS.md`,
  `docs/TASKS.md`, `docs/CHECKPOINTS.md`, `docs/MODEL_ROUTING.md`, `docs/task-specs/reviews/*-fix.md`).
- If you must stop for any reason (including quota), commit, leave a precise "Wind-down state" section in
  `docs/notes/B14.md`, then send worker_done.

Finish with worker_done: branch head, CI result (pass count and duration), and anything not fixed.
