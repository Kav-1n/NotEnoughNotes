You are resuming the **B1b** build (engine core) on NotEnoughNotes, now on the Linux server. Your worktree is on branch
`Kav1n/b1b-engine` (head 0d5a529). The original brief is `docs/notes/server-handoff/brief-build-B1b.md` (on the
integration branch; `git show origin/Kav1n/feat-notenoughnotes-ipad-app:docs/notes/server-handoff/brief-build-B1b.md`):
read it and the "Wind-down state (2026-12-07)" section of `docs/notes/B1b.md`, plus
`docs/notes/server-handoff/b1b-seams-2026-12-07.md`. Environment changed: Linux/bash, `. scripts/env.sh`, `npm ci`;
every `.ps1` instruction means its bash equivalent (see `AGENTS.md` Environment). Ignore Windows paths and timings.

1. `git fetch origin`, then merge `origin/Kav1n/feat-notenoughnotes-ipad-app` (normal merge commit, no rebase). It holds
   the reviewed B1a, B2 (with API changes: see `docs/notes/B2.md` and `docs/task-specs/reviews/B2-fix.md`) and U1 P5.
   Adapt your engine code and tests to them; do not edit their files.
2. Continue: finish `createEngine`, the harness, seams 2, 3 and 5, then (once B2w has merged into the integration
   branch; the coordinator will message you) `src/app/editor`, E2E specs, README. Until then nothing imports
   `@/app/services`.
3. Quality gates are unchanged. Run single specs while developing, not the full CI. The final full CI goes only through
   the queue: `scripts/ci-slot.sh -p 5876 -c 'timeout 2700 npm run ci'` and only after the coordinator's second
   message (B2w merged). A hung Playwright worker on teardown: kill only that process.
4. Commit small and often on the branch; never push; do not edit coordinator-owned docs. Update `docs/notes/B1b.md`.
   If you run low on quota or must stop, commit and leave a precise "Wind-down state" section, then worker_done.
