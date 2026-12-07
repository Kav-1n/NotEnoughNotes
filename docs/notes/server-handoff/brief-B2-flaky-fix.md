Task: fix a flaky test on branch `Kav1n/b2-model-storage` (your worktree). Read `AGENTS.md` first (Linux/bash:
`. scripts/env.sh`; `npm ci`). Do not run the full CI.

The B2 re-check (`docs/notes/B2-review.md`, section "Re-check (2026-12-07)", commit 69d85b1) found every ruling in
`docs/task-specs/reviews/B2-fix.md` implemented, but the Ruling 2 test ("recovers from P2 ...") is flaky: it fails with a
20 s timeout in ~3 of 4 full runs of the focused suite and 5 of 12 isolated runs. Suspected causes: non-injectable
`Math.random` backoff jitter near `src/storage/docStore.ts:962`, and `flush()` not cancelling a retry when an attempt is
already in flight. Reproduce first (run the test repeatedly, e.g. `npx vitest run <file> -t "recovers from P2" ` 10x),
find the true cause, and fix it: make jitter/clock injectable or deterministic in tests (fake timers / seeded random) and
fix any real flush-vs-retry race in the source (a real race is a data-safety bug: say so in the note). Keep Ruling 2's
behaviour intact. Verify: the test passes 30 of 30 consecutive runs, and the full `src/model`, `src/storage`, `src/lib`
suites (node and jsdom projects), eslint, prettier and `npm run typecheck` pass.
Write `docs/notes/B2-flaky-fix.md`; commit on the branch (`fix(storage): ...`); never push. Finish with worker_done.
