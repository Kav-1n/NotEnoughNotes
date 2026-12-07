# B1a-review — Independent review of task B1a

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are a different
model family on purpose. Today is 2026-12-06. Review as the student who will rely on this app in every lecture, and
as the engineer who will maintain it. B1a is the pure ink math that every stroke on every device goes through:
a codec bug loses notes, and a renderer that differs between devices or between wet and committed ink is visible
in every lecture.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b1a-ink-math`
  (branch `Kav1n/b1a-ink-math`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If a port is taken, set your own (`$env:E2E_PORT = 5870`).

## Hard rules
- **Read-only** except one file: `docs/notes/B1a-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B1a review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b1ar\`). **Exception for probes:** to run your own property
  tests against the real modules, you may create temporary test files inside the worktree (name them
  `src/ink/__probe__*.test.ts` or `src/test/ink/__probe__*.ts`), run them with `npx vitest run <file>`, and delete
  them immediately. Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts (reading public GitHub source is fine). Never use
  ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B1a.md` (the contract, including the coordinator's B1a review rulings) and the
   author's note `docs/notes/B1a.md`.
3. The sections the spec names: ADR-0002 §2, §6, §7, §8, §11 (as amended, see its amendment log), ADR-0003 §1–§3,
   ADR-0005 §1, ADR-0006 §1, §4, §8, ADR-0007 §4, PRD INK-1–INK-5, SEL-1, SHP-1, SHP-2, `docs/design/tokens.md`
   §2.1–§2.5 and `docs/design/tools/contrast.py`. Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, every binding public name and every listed test in B1a.md:
   done, partly done or missing, with file:line evidence. Check the note's public API table against
   `src/ink/index.ts` and `src/lib/pure/geometry.ts`.
3. **Defects, highest value first:** correctness and edge cases (NaN/infinity, empty, one sample, duplicate samples,
   zero-length strokes, 20,000 samples, extreme pressure and angles); data safety (can any input make the codec lose,
   rewrite or misread a stroke?); ADR-0002 §2 import rules and edits outside the allowed paths; test quality
   (tests that cannot fail, weak generators, missing negative cases, coverage gaps on risky branches).
4. **Focus for B1a.** Prove each claim with your own probe, not only by reading the author's tests:
   - **E1 bit-exactness:** streaming = batch for random stabiliser settings and chunkings; `finish().outline` equals
     `outlineStroke(decodeStroke(encodeStroke(stroke)))` bit for bit, with random `peek` calls between pushes;
     `peek` mutates nothing; geometry older than the tail window never changes; `dirtyBounds` covers every change.
   - **D3 totality:** fuzz `decodeStroke` with random bytes, every truncation, overlong varints, huge `count`
     values, reserved and conflicting flags, unknown tools, versions and algorithm versions. It must never throw,
     never allocate from an unchecked `count`, never mutate or alias its input, and must return a typed failure.
   - **Codec byte rules (spec §6):** hand-encode at least two records (one with every optional plane, one with a
     shape and audio) from the spec text alone and compare with `encodeStroke`; check zigzag arithmetic, minimal
     varints, the wrapped azimuth/twist deltas, canonical `encode(decode(b)) = b`, and the ADR-0003 §3 error bounds.
   - **Nib angle and equivariance:** with a right-handed grip (cap pointing down-right on screen, azimuth about
     45–60°) the auto fountain edge rises to the right; the smoothing runs in doubled-angle space, weighted by tilt,
     with no fixed prior; `bakeTransform` rotates the term that carries the nib direction for each pen; run your
     own random rigid motions **with reflections** and compare outlines (Hausdorff) within the documented bound;
     check that the stabiliser uses one speed-magnitude cutoff for both axes.
   - **Lasso by length:** a stroke with dense samples outside and sparse samples inside is judged by length; both
     sides of 60% and of 5 samples; nonzero rule for a lasso drawn twice round.
   - **Precise eraser:** pieces keep tool, style, `createdAt` and correct audio offsets; kept ink moves at most
     1/128 pt outside the documented window; no zero-length pieces.
   - **Shapes:** every kind on your own seeded noisy inputs; noisy circles and ellipses do not read as polygons;
     the square and circle rules; the corpus numbers in the note are reproducible.
   - **Colour:** run `python scripts/ink-adaptive-golden.py --check`; compare the TypeScript port with
     `contrast.py` on your own sample of inputs (half-to-even rounding, floored `%`, bisection count, gamut epsilon);
     the F11 parity test really fails when a token changes (probe a copy, not the real file).
   - **Vendored perfect-freehand:** compare `src/ink/freehand/` with upstream 1.2.3 at gitHead
     `f56f097e0e211fffa1601b93883e4d9f9dccf122`; the MIT header, provenance and change list are complete and true;
     it imports nothing; `THIRD_PARTY_LICENSES.md` lists it.
   - **Purity:** no DOM, Node or package imports in non-test `src/ink/**`; no clock, randomness or id minting;
     no module-level mutable state (the node test project runs `isolate: false`); no per-sample allocation in the
     builder's hot path.
   - **Benches:** run the bench command from the note and compare with ADR-0002 §11 (desktop numbers only; the
     iPad is **unverified**).
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B1a-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad behaviour and Pencil Pro twist always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
