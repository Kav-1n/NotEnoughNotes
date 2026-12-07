DISPATCH NOTE (coordinator, 2026-12-07): this is a focused re-check, not a fresh review. The author fixed your B1a
review findings on `Kav1n/b1a-ink-math`; the final commit is {COMMIT}. You run in the author's worktree
`C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b1a-ink-math`. The author is idle.

# B1a re-check — verify the review fixes

You reviewed B1a at `d7732c9` and wrote `docs/notes/B1a-review.md` (verdict FIX NEEDED: 0 blockers, 3 major,
3 minor, 2 nits). The coordinator accepted your findings, added one major finding (C1: fountain taps and short
strokes vanish) and wrote the rulings in `docs/task-specs/reviews/B1a-fix.md` (it is on the branch). The author's
account is the section "Review fixes" in `docs/notes/B1a.md`. Check that each ruling is met, that each new test
really proves its fix, and that nothing regressed. Handwriting feel comes first: when a fix trades accuracy against
how ink looks, the look wins, but the trade must be documented.

## Setup and rules

- Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows PowerShell 5.1: no `&&`/`||`, no
  heredocs. Python 3.12 is `python`. The machine is shared and loaded: `$env:E2E_WORKERS = 2`,
  `$env:E2E_PORT = 5870`; run each bench once.
- The change to check: `git diff d7732c9..{COMMIT}` and `git log --oneline d7732c9..{COMMIT}` (ignore the merged
  docs-only commits from the feature branch).
- **Read-only** except `docs/notes/B1a-review.md`. Do not stash, reset, switch branches or commit anything else.
- **Probes:** temporary test files may go in `src/ink/__probe__*.test.ts` or `src/test/ink/__probe__*.ts`; run them
  with `npx vitest run <file>` and delete them. **Mutation probes** are allowed: overwrite one source file with its
  `d7732c9` version (byte-exact), run only the relevant test, then `git restore <path>`. Before you commit,
  `git status --short` must show nothing but your review file.

## Check

1. **Per ruling (C1 and fixes 2–8 in `B1a-fix.md`):** met in full? Cite file:line. For C1 and fixes 2, 3 and 4, run
   a mutation probe and record that the new test fails on the old code and passes on the new.
2. **C1 with your own probe.** Re-run the coordinator's table (all four pens, widths 2, 4 and 8, L = 0, 0.5, 1, 2,
   3 and 6 pt, pressure 0.5, 5 samples) with your own filled-area measurement under `OUTLINE_FILL_RULE` (rasterise
   the traced path; do not use the vertex shoelace). Then sample the full sweep from rule (a) yourself (pressures
   0.2/0.5/1.0, widths 0.5–16 and 24 for the highlighter, 2–8 samples, L from 0 to 40 pt): area never below 0.7 × the
   L = 0 area; neighbouring outlines within the step plus the equivariance bound; taps at L = 0 unchanged from
   `d7732c9`. Look at a few short fountain strokes as images (write PNGs to `$env:TEMP\nen-b1ar\`) and say whether
   they look like natural pen marks: no blobs, no notches, no sudden width jumps.
3. **Your repros for Issues 1–5** re-run, each now passing; the property tests the rulings ask for exist and can
   fail (weak generators count as NOT MET).
4. **Stability:** E1 streaming = batch bit for bit (random stabiliser settings, chunkings and `peek` calls),
   `OUTLINE_GOLDEN`, the codec golden vectors and `python scripts/ink-adaptive-golden.py --check` unchanged, or the
   change justified in the note. `dirtyBounds` covers every changed quadratic segment of the traced path, including
   the start cap and the peeked tail, without B1b's 1 device px pad.
5. **Licences:** the fdlibm notice is verbatim with source URLs and commit; `THIRD_PARTY_LICENSES.md` §4 lists
   it; the vendored perfect-freehand header change list matches the actual diff to upstream 1.2.3.
6. **Regressions:** run `npm run ci` once at {COMMIT}; record every stage, wall time and coverage. Run the builder
   push + peek and `outlineStroke` benches once and compare with the numbers in your review.
7. **New issues** the fixes introduced, with the same severity scale as your review.

## Output

Append a section `## Re-check (2026-12-07)` to `docs/notes/B1a-review.md`:

- first line of the section: `RE-CHECK: PASS` or `RE-CHECK: FIX NEEDED`;
- a table: issue → ruling → fix evidence (file:line) → test → mutation probe result → OK or NOT MET;
- your C1 table (before and after) and a one-paragraph judgement on how short fountain strokes look;
- the CI result and the bench comparison;
- new issues, most severe first (severity, file:line, what, evidence, suggested fix);
- anything you could not verify, marked **unverified** (real-iPad behaviour always is).

Commit only that file as `docs(notes): B1a re-check`. Time box: 60 minutes plus the CI run. Report with
`worker_done`: the re-check verdict, counts of rulings met and not met, new issues by severity, and the commit hash.
