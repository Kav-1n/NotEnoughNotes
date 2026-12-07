Task: integrate B2w with the reviewed B2 and run its full CI. Read `AGENTS.md` (Linux/bash: `. scripts/env.sh`, `npm ci`),
then `docs/notes/server-handoff.md` section 3 (B2w) and `docs/task-specs/B2w.md`. Your worktree is on branch
`Kav1n/b2w-storage-wiring` (head 7a9d304), which was built early on B2 `a9433bf` and U1 `bd7c9a3`.

1. `git fetch origin` then merge `origin/Kav1n/feat-notenoughnotes-ipad-app` into your branch (merge commit, no rebase,
   no force). The integration branch now has the reviewed B2 (fixes `8ca3345..b52c695`, retry fix `6ac5349`), B1a, U1 P5.
   B2's fixes changed APIs (see `docs/notes/B2.md` "API changes" and `docs/task-specs/reviews/B2-fix.md`); adapt B2w's
   code and tests to them. Keep B2 semantics; do not edit files B2w does not own except to adapt call sites.
2. Fix typecheck, lint, unit tests and `e2e/b2w-boot.spec.ts` until green on the 3 projects it targets.
3. Run the FULL CI only through the queue (it waits for a free slot; this may take a while):
   `scripts/ci-slot.sh -p 5873 -c 'timeout 2700 npm run ci'`. If a Playwright worker hangs on teardown after the last test,
   kill only that process. Fix every failure you own; report failures that belong to other code.
4. Update `docs/notes/B2w.md` (add an "Integration (server)" section: merge result, changes, CI per stage with times).
Commit on the branch (`feat(app): ...` / `fix(...)`); never push, never touch coordinator-owned docs. worker_done with
the CI result.
