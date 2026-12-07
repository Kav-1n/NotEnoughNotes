DISPATCH NOTE (coordinator, 2026-12-07): this is a focused re-check, not a fresh review. The fixer finished the B9
review fixes on `Kav-1n/b9-library`; the final commit is {COMMIT}. You run in its worktree
`~/orca/workspaces/NotEnoughNotes/b9-library`; the fixer is idle. You are claude-opus-5-5; the reviewer was
gemini-4-carbon and the fixer gemini-4-neon.

# B9 re-check — verify the review fixes

gemini-4-carbon reviewed B9 at `fcae510` and wrote `docs/notes/B9-review.md` (verdict FIX NEEDED: 1 blocker, 4 major,
5 minor, 3 nits). The coordinator accepted every finding and wrote 13 rulings in `docs/task-specs/reviews/B9-fix.md`
(on the branch). The fixer's account is the section "Review fixes (2026-12-07)" in `docs/notes/B9.md`. Check that each
ruling is met, that each new test really proves its fix, and that nothing regressed. UI quality is the product's first
priority: judge what the user sees, not only what the tests assert.

## Setup and rules

- Linux, bash: start every shell with `. scripts/env.sh` from the worktree root. `E2E_PORT=5879`, `E2E_WORKERS=2`,
  `timeout` on every command. Run long commands in the foreground, never as a detached `( … ) &` job.
- Playwright serves `dist-e2e/`: run `npm run build:e2e` at {COMMIT} before any Playwright run.
- The change to check: `git diff cff7465..{COMMIT}` and `git log --oneline cff7465..{COMMIT}` (ignore the merged
  commits from the integration branch).
- **Read-only** except `docs/notes/B9-review.md`. Do not stash, reset, switch branches or commit anything else.
- **Probes:** temporary tests go in `src/app/library/__probe__*.test.ts(x)` or `e2e/__probe__*.spec.ts`; delete them
  after. **Mutation probes** are allowed: overwrite the source file of a fix with its `cff7465` version (byte-exact),
  run only the relevant test, then `git restore <path>`. If the old file no longer compiles against the new code,
  revert only the fix's hunk by hand and say so. Before you commit, `git status --short` must show nothing but your
  review file.
- Do not run the full CI: the fixer ran it at the end, on the branch merged with the integration branch (the last log
  under `~/.local/state/NotEnoughNotes/ci-logs/b9-library-*`); read that log and record the stage results. The
  layout spec on all projects is a heavy run (owner CPU rules), so it goes through the wrapper of the shared server
  queue, which allows 2 heavy runs server-wide and adds `nice -n 10` (one command line, with
  `NEN_MAIN=/home/kav1nraavii/orca/projects/NotEnoughNotes`):
  `$NEN_MAIN/scripts/ci-slot.sh -p 5879 -r "$PWD" -c 'timeout 1800 npx playwright test e2e/library-layout.spec.ts'`.
  Other focused runs: one spec,
  `E2E_PORT=5879 E2E_WORKERS=2`, on `chromium-landscape` unless the check needs Safari behaviour. If a Playwright
  worker hangs on teardown after the last test, kill only that process.

## Check

1. **Per ruling (1–13 in `B9-fix.md`):** met in full? Cite file and symbol. For rulings 1 to 6 and 8 run a mutation
   probe and record that the new test fails on the old code and passes on the new.
2. **Ruling 1, the CI blocker.** `e2e/library-layout.spec.ts` on all projects (focused run above). Confirm the gate in
   `e2e/support/geometry.ts` and the `library-layout` assertions were not weakened (`git diff cff7465..{COMMIT} --
   e2e/support`), that the pinned sidebar matches `01-library.md` §2 (inset panel, tokens instead of raw numbers) and
   that the drawer's top row clears the window-controls zone.
3. **Coordinator exceptions stay minimal.** `git diff cff7465..{COMMIT} -- src/app/editor e2e/u1-a11y-and-shell.spec.ts`
   must show only the `back` branch of `activate` changed to `router.back()` and the two restored hashes. List any
   other file changed outside B9's allowed paths (`docs/task-specs/B9.md`).
4. **The merge with B14.** The fixer merged the integration branch (with B14, CP-6) into the branch. Check the two
   conflict resolutions: `src/test/services.ts` keeps the B9 block and the B14 region in `keys.ts` order, and
   `src/app/services/device/device.test.ts` names B1b, B9 and B14 as filled owner blocks. Check that B14's banners
   still fit over the new Library header (`e2e/pwa-shell.spec.ts` `@layout` tests in the fixer's last CI).
5. **Look at it.** Inspect the screenshots the layout tests write (or take your own in an `e2e/__probe__*` spec) of
   the pinned sidebar, the drawer, an open menu at 320 and 1180 pt, the nested tree, `#/trash` and the New Notebook
   sheet, light and dark. Judge them against `docs/design/screens/01-library.md` §2–§4,
   `docs/design/reference/visual-direction.png` and 44 × 44 pt targets. Record what you looked at.
6. **The review's repros** re-run, each now passing.
7. **Regressions:** the touched unit tests; typecheck and ESLint; `npm run check:dist` and `npm run check:bundle`;
   the fixer's full CI log (all 9 stages).
8. **New issues** the fixes introduced, with the same severity scale as the review.

## Output

Append a section `## Re-check (2026-12-07)` to `docs/notes/B9-review.md`:

- first line of the section: `RE-CHECK: PASS` or `RE-CHECK: FIX NEEDED`;
- a table: issue → ruling → fix evidence (file, symbol) → test → mutation probe result → OK or NOT MET;
- the layout-spec result, the fixer's CI result, the exception diffs and your targeted runs;
- what you looked at and what you saw;
- new issues, most severe first (severity, file, what, evidence, suggested fix);
- anything you could not verify, marked **unverified** (real-iPad behaviour always is).

Commit only that file (`docs(review): B9 re-check`), never push, then send worker_done with the verdict and counts.
