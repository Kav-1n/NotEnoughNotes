# B2 review fixes (2026-12-07)

You take over as the B2 author (the original author's session has ended). Work in the B2 worktree
(`C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b2-model-storage`) on its branch (`Kav1n/b2-model-storage`). The
review (`docs/notes/B2-review.md`, commit `2485293`) says FIX NEEDED: 3 major, 5 minor, 5 nits.

Read first, in this order: `AGENTS.md`; `docs/notes/B2.md` (the author's hand-off: what exists and why);
`docs/notes/B2-review.md`; `docs/task-specs/reviews/B2-fix.md` (after step 1); then only the parts of
`docs/task-specs/B2.md`, `docs/ARCHITECTURE.md` §6.3 and ADR-0004 that a ruling touches. Read the code before you
change it; keep the existing structure and API unless a ruling changes it.

1. Merge the feature branch first: `git merge --no-edit Kav1n/feat-notenoughnotes-ipad-app` (HEAD `7548530`). It
   brings U1's merged code (`src/app`, `src/ui`, `src/platform`, ...) and docs, including the rulings file below. If a
   file outside B2's allowed paths conflicts, take the feature branch's version; in `src/harness/main.tsx` keep the
   feature branch's file plus your ≤ 3 install lines. Run `npm install` only if the lockfile changed (it should not).
2. Read and apply `docs/task-specs/reviews/B2-fix.md` in full (rulings 1–9). Suggested order: the unhandled-rejection
   test helper (ruling 8) first so every new test uses it, then 2 (commit loop and `LocalStore.tx`), 1
   (`applyRemote`), 7 (`destroy()`), 3 and 6 (purge sweep and purge race, including the coordinator gap), 4, 5, 9.
   Keeping data always beats speed or tidiness. Each fix gets the test its ruling names, written so it fails on
   `a9433bf` and passes after.
3. Stay inside B2's allowed paths (`docs/task-specs/B2.md` § Allowed paths). Do not edit `vitest.config.ts`,
   `package.json`, other configs, coordinator-owned docs, ADRs or ARCH (I already amended ARCH §6.3 for ruling 1).
   If a ruling cannot be met as written, ask with `orca orchestration ask` before diverging.
4. Run every PowerShell session with `. .\scripts\env.ps1` first. The machine is shared and loaded: no parallel heavy
   runs. Run the full CI once at the end: `. .\scripts\env.ps1; $env:E2E_WORKERS=2; $env:E2E_PORT=5872; npm run ci`.
   All 9 stages must pass. If a stage fails for a reason outside B2, stop and report it instead of working around it.
5. Proof goes in a `## Review fixes` section of `docs/notes/B2.md`, exactly as the rulings file's "Proof required"
   lists (table, P2–P5 re-runs, Issue 3 counts before and after, the API-change list for B2w and B11, the CI tail).
6. Commit in logical steps (`fix(storage): …`, `test(storage): …`, `docs(notes): …`). Never push. Then send
   `worker_done` with the final commit hash, the CI result and anything unresolved.
