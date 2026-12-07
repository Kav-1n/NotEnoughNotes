You are the builder of task **B11, the headless Drive sync core**, on NotEnoughNotes (Linux server). You run on
Antigravity claude-opus-5-5; the reviewer will be gemini-4-carbon. Today is 2026-12-07.

Read `AGENTS.md`, then `docs/task-specs/_build-common.md` and `_feature-common.md`, then `docs/task-specs/B11.md` (binding,
including its "Coordinator rulings") and only the docs it names. `docs/notes/rulings-B2w-B11.md` explains rulings.
Your worktree is a new child branch of the integration branch `Kav1n/feat-notenoughnotes-ipad-app`, which holds the
merged B0, B0t, U1, B1a, B2, B2w and B1b. Windows/PowerShell text in specs means the bash equivalents in
`_build-common.md`. Ignore Windows paths and the spec's worktree name.

Rules:
- `. scripts/env.sh` first in every shell; `npm ci` once. `E2E_PORT=5874`. Wrap every test command in `timeout`.
- Zero data loss outranks everything. Stay inside the files B11 owns (`src/sync/**` plus what the spec allows).
- Develop with single test files. Run the full CI once at the end, only through the queue:
  `NEN_CI_SLOTS=2 scripts/ci-slot.sh -p 5874 -c 'timeout 2700 npm run ci'`. If a Playwright worker hangs on teardown
  after the last test, kill only that process (never `pkill -f` with a pattern matching your own shell).
- Commit small and often on your branch with clear messages; never push; never edit coordinator-owned docs
  (`docs/STATUS.md`, `docs/TASKS.md`, `docs/CHECKPOINTS.md`, `docs/MODEL_ROUTING.md`). Write `docs/notes/B11.md`
  (outcome, files, commands and results, decisions, open issues).
- No live Google, no OAuth, no paid services. If anything needs a login, stop and ask the coordinator.
- If you must stop for any reason (including quota), commit, leave a precise "Wind-down state" section in
  `docs/notes/B11.md`, then send worker_done.

Finish with worker_done: branch head, CI result (pass count and duration), and open issues.
