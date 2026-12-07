DISPATCH NOTE (coordinator, 2026-12-07 12:06): a second focused re-check, not a fresh review. A new author session
fixed your first re-check findings on `Kav1n/b1a-ink-math`; the final commit is 28cd986. You run in the author's
worktree `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b1a-ink-math`. The author has finished and makes no more
edits.

# B1a second re-check: verify R1, R2 and R3

Your re-check at 8290804 said FIX NEEDED: Ruling 6 not met (Issue R1, minor) plus nits R2 and R3. I ruled them in
`docs/task-specs/reviews/B1a-fix.md` § "Re-check rulings (2026-12-07, second round)" (R1 items 1–7, R2, R3, and
"Proof required (second round)"). The author's account is § "Re-check fixes" in `docs/notes/B1a.md`. Check that each
item is met in full, that each new test really proves its fix, and that nothing regressed.

## Setup and rules

- Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows PowerShell 5.1: no `&&`/`||`, no
  heredocs. Python 3.12 is `python`.
- The change to check: `git log --oneline 8290804..28cd986` and `git diff 8290804..28cd986 -- src
  THIRD_PARTY_LICENSES.md` (a7564b2 merged the feature branch; ignore its docs-only changes).
- **Read-only** except `docs/notes/B1a-review.md`. Do not stash, reset, switch branches or commit anything else.
- **Probes:** temporary files in `src/ink/__probe__*.test.ts` or `src/test/ink/__probe__*.ts`, run with
  `npx vitest run <file>`, then delete them. **Mutation probes:** overwrite one source file with its `b05e76b`
  version (for R2: `d7732c9`'s `core.ts`, or the bound with `width × smoothing` removed), run only the relevant test,
  then `git restore <path>`. Before you commit, `git status --short` must show nothing but your review file (the
  generated `docs/design/tools/__pycache__/` folder may stay untracked).
- **Do not run the full CI.** The machine allows at most 2 full CI/E2E runs at once, and the author's full
  `npm run ci` on 131ed2a passed through the queue: verify its log
  `C:\Users\kav1n\AppData\Local\NotEnoughNotes\ci-logs\b1a-ink-math-20261207-115357.log` (header names 131ed2a; all
  9 stages passed) and that `131ed2a..28cd986` changes only `docs/notes/B1a.md`. Run yourself: the `src/ink` and
  `src/test/ink` Vitest files with coverage for `src/ink/**`, `npm run typecheck`, and `npx eslint src/ink`. The
  coordinator runs the full CI on the merge.

## Check

1. **Per item (R1.1–R1.7, R2, R3):** met in full? Cite file:line. For every new test, record a mutation probe: it
   fails on `b05e76b` (R2: on `d7732c9`'s `core.ts`; the bend case with `width × smoothing` removed), fails fast, and
   never hangs.
2. **Your repros:** the 1e20 circle, ellipse `[0, 0, 1e308, 1e308, 0]` and line `[-1e308, 0, 1e308, 0]` now give
   `null` or a fit that `isValidShape` rejects, and `shapeVertices` with spacing `0`, `-1`, `NaN`, `Infinity` and
   `1e-300` finishes with at most `MAX_SAMPLES - 1` vertices. Try to break the five shapes functions once more with
   your own extreme inputs; weak generators count as NOT MET.
3. **Stability:** `OUTLINE_GOLDEN`, the codec vectors and `python scripts/ink-adaptive-golden.py --check` unchanged;
   for in-range fits, `shapeVertices` and `shapeSamples` outputs are bit-identical to `b05e76b` (probe a varied set,
   since `clampPosition` must be a no-op in range); no import cycle from moving `MAX_ABS_POSITION`.
4. **The author's open point:** a finite matrix such as `[1e300, 0, 1e300, 1e-300, 0, 0]` can give a NaN baked
   position (Infinity minus Infinity), which `clampPosition` cannot fix. Confirm it, judge the severity (a stroke
   that cannot encode reaches the save path), and propose the smallest fix with a test. My default ruling, unless you
   show a better one: `bakeTransform` returns the input stroke unchanged when any baked position or shape parameter
   would be non-finite, and documents it.
5. **New issues** the fixes introduced, on your usual severity scale.

## Output

Append `## Second re-check (2026-12-07)` to `docs/notes/B1a-review.md`:

- first line: `RE-CHECK 2: PASS` or `RE-CHECK 2: FIX NEEDED`;
- a table: item → fix evidence (file:line) → test → mutation probe result → OK or NOT MET;
- the open point's finding with your suggested fix;
- the CI-log check and your targeted runs (tests, coverage, typecheck, lint);
- new issues, most severe first (severity, file:line, what, evidence, suggested fix);
- anything you could not verify, marked **unverified**.

Commit only that file as `docs(notes): B1a second re-check`. Time box: 45 minutes. Report with `worker_done`: the
verdict, items met and not met, new issues by severity, and the commit hash.
