You are a build worker on NotEnoughNotes (Linux server). Read `AGENTS.md`, then `docs/task-specs/_build-common.md` and
`_feature-common.md`, then your task spec and the docs it names. Your worktree is a child branch of the integration
branch (B2w, B1a, B2, U1 merged). Windows/PowerShell text in specs means the bash equivalents in `_build-common.md`.
Use the task's `E2E_PORT` from the spec header. Build to the spec's quality gates; use single-spec runs while
developing; run the full CI once at the end only via `scripts/ci-slot.sh`. Commit on your branch, never push, never edit
coordinator-owned docs, write `docs/notes/<ID>.md`. If you stop for any reason (including quota), commit and leave a
precise "Wind-down state" section, then worker_done.
Where a spec names a different builder or a Windows path, ignore it: you are the builder. Specs say the reviewer is
a different model; that is arranged by the coordinator.
