DISPATCH NOTE (coordinator, 2026-12-07): this is a focused re-check, not a fresh review. The fixer finished the B14
review fixes on `Kav-1n/b14-pwa`; the final commit is {COMMIT}. You run in its worktree
`~/orca/workspaces/NotEnoughNotes/b14-pwa`; the fixer is idle. You are gemini-4-neon, the reviewer's model; the
fixer was claude-sonnet-5-5.

# B14 re-check — verify the review fixes

gemini-4-neon reviewed B14 at `e04db6d` and wrote `docs/notes/B14-review.md` (verdict FIX NEEDED: 0 blocker, 1 major,
3 minor, 5 nits). The coordinator accepted every finding and wrote the rulings in
`docs/task-specs/reviews/B14-fix.md` (on the branch). The fixer's account is the section "Review fixes (2026-12-07)"
in `docs/notes/B14.md`. Check that each ruling is met, that each new test really proves its fix, and that nothing
regressed.

## Setup and rules

- Linux, bash: start every shell with `. scripts/env.sh` from the worktree root. `E2E_PORT=5876`, `E2E_WORKERS=2`,
  `timeout` on every command. Run long commands in the foreground, never as a detached `( … ) &` job.
- Playwright serves `dist-e2e/`: run `npm run build:e2e` at {COMMIT} before any Playwright run.
- The change to check: `git diff 8085508..{COMMIT}` and `git log --oneline 8085508..{COMMIT}` (ignore the merged
  docs-only commits from the feature branch).
- **Read-only** except `docs/notes/B14-review.md`. Do not stash, reset, switch branches or commit anything else.
- **Probes:** temporary tests go in `src/app/pwa/__probe__*.test.ts(x)` or `e2e/__probe__*.spec.ts`; delete them
  after. **Mutation probes** are allowed: overwrite one source file with its `8085508` version (byte-exact), run only
  the relevant test, then `git restore <path>`. Before you commit, `git status --short` must show nothing but your
  review file.
- Do not run the full CI: the fixer ran it at the end (log under `~/.local/state/NotEnoughNotes/ci-logs/b14-pwa-*`);
  read that log and record the stage results. A multi-project Playwright run goes through the queue only:
  `NEN_CI_SLOTS=2 scripts/ci-slot.sh -p 5876 -c 'timeout 1500 npx playwright test e2e/pwa-shell.spec.ts'`. If a
  Playwright worker hangs on teardown after the last test, kill only that process.

## Check

1. **Per ruling (1–9 in `B14-fix.md`):** met in full? Cite file and symbol. For rulings 2, 3, 6, 7 and 8 run a
   mutation probe and record that the new test fails on the old code and passes on the new.
2. **Ruling 1, the flake.** Run the affected test with `--project=webkit-portrait --repeat-each=10` yourself (record
   the pass count). Check that `settleTransitions` ignores CSS animations, is bounded, and that existing helpers did
   not change behaviour.
3. **Your repros** for the review's issues re-run, each now passing.
4. **E2E gaps (ruling 4):** the `Another tab` banner at every layout width; `InstallCoachMark` through the R10 gate
   and axe in light and dark, mounted only in e2e mode (confirm nothing of `src/app/pwa/e2e.ts` reaches `dist/`:
   `npm run build` then search `dist/`); the Cache Storage bypass list.
5. **Regressions:** `e2e/pwa-shell.spec.ts` on all projects through the queue; the touched unit tests; typecheck and
   ESLint; `npm run check:dist` and `npm run check:bundle`.
6. **New issues** the fixes introduced, with the same severity scale as your review.

## Output

Append a section `## Re-check (2026-12-07)` to `docs/notes/B14-review.md`:

- first line of the section: `RE-CHECK: PASS` or `RE-CHECK: FIX NEEDED`;
- a table: issue → ruling → fix evidence (file, symbol) → test → mutation probe result → OK or NOT MET;
- the flake repeat result, the fixer's CI result and your targeted runs;
- new issues, most severe first (severity, file, what, evidence, suggested fix);
- anything you could not verify, marked **unverified** (real-iPad behaviour always is).

Commit only that file (`docs(review): B14 re-check`), never push, then send worker_done with the verdict and counts.
