# B1p-review — Independent review of task B1p

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who
shades a diagram with the pencil and expects every dot to stay visible, and as the engineer who must never see a
stored stroke change its look. B1p owns the pure pencil pen model (codec tool 5: pressure and tilt width,
coverage, page-anchored grain as reverse-wound hole contours) and the plain tape strip geometry (codec tool 6),
all inside `src/ink/`, with no renderer change and no version bump.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b1p-pencil`
  (branch `Kav1n/b1p-pencil`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- B1p runs no E2E; port 5886 is reserved for it if you need a browser probe (`$env:E2E_PORT = 5886`).

## Hard rules
- **Read-only** except one file: `docs/notes/B1p-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B1p review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b1pr\`). **Exception for probes:** you may create temporary
  test files named `src/test/ink/__probe__*.test.ts`, run them with `npx vitest run <file>`, and delete them
  immediately. Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` and `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B1p.md` (the contract, including "Coordinator rulings (2026-12-07)") and the
   author's note `docs/notes/B1p.md`.
3. The sections the spec names: `src/ink/README.md` at B1a's head (E1, D3, golden rule); `docs/notes/B1a.md` §3,
   §4, §7–§9; `reviews/B1a-fix.md` C1; ADR-0002 §6, §7, §11; ADR-0003 §2, §3; ARCHITECTURE §9 (`E1`, `D3`), §11;
   PRD §5.3 INK-1, INK-2, INK-4; tokens.md §1.4, §2.2; B1b.md items 5, 6, 23 and B1b's
   `src/engine/render/path2dCache.ts` (as amended 2026-12-07). Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox and every listed test in `B1p.md`:
   done, partly done or missing, with file:line evidence. Confirm that no file outside the spec's Allowed paths
   changed (`src/ink/scribble.ts` and `src/engine/**` untouched) and that `package.json` is unchanged.
3. **Defects, highest value first:** any change to tools 1–4 output; E1 breaks (wet ≠ committed); holes outside the
   body or outside `strokeBounds`; vanishing taps or i-dots; non-determinism (float hashing, `Math.random`, time);
   NaN or infinity; test quality (tests that cannot fail, fakes hiding real behaviour, missing negative cases).
4. **Focus for B1p.** Prove each claim with your own probe, not only by reading the author's tests:
   - **E1 under any batch split:** random pencil strokes (pressure modes, tilt, stabiliser) split into random
     `push` batches with `peek` and `current` between; `finish().outline` is bit-identical to
     `outlineStroke(finish().stroke)`, holes included. Also for tape strokes.
   - **Old golden unchanged:** `git diff <base>...HEAD -- src/test/ink/outlineGolden.ts` is empty and the golden
     test passes; tools 1–4 outlines are bit-identical on `goldenStrokes()`.
   - **Versions:** `INK_ALGORITHM_VERSION` is 1, `SUPPORTED_ALGORITHM_VERSIONS` is `[1]`, the codec is unchanged;
     README and note state the rule (retune before H1 with re-frozen goldens, version 2 from H1 on).
   - **`canRender`:** true for 1–6, false for 0, 7 and non-integers; D3 decode failures still give empty outlines.
   - **Holes inside the body and `strokeBounds`:** every hole vertex inside the body polygon (`pointInPolygon`) and
     inside `strokeBounds`, at widths 0.5–16 pt, strong tilt and taps.
   - **Tile-split raster equality:** a stroke rastered whole equals the union of 2–4 tile rects that split it, with
     `src/test/ink/raster.ts`, at several zooms.
   - **Erase-piece hole stability:** after `preciseErase`, holes farther than the documented distance from each cut
     equal the original's; pieces keep `createdAt` (ADR-0003 §2).
   - **Monotonicity:** mean coverage non-decreasing in constant pressure and in altitude; half-width non-decreasing
     in pressure and non-increasing in altitude, capped by `PENCIL_MAX_TILT_WIDEN`.
   - **Ink fraction and the C1 table (P4):** rastered hole area never exceeds half the body area at any coverage;
     tool 5 rows exist for a tap and 0.5–3 pt strokes at widths 1, 2, 4 and 8 pt, with body area ≥ 0.7 × the tap's
     and filled area ≥ 0.5 × body. Re-run the table yourself.
   - **Vertex budget and dense fixture (P3):** holes are quads (or the note justifies more corners from bench data);
     at the lowest coverage, vertices per 100 pt ≤ 2,000 at 0.5, 1, 2, 4, 8 and 16 pt; the `grainCell(width)` rule
     is documented, depends only on the style width, and stays page-anchored per width; `pencilShadingFixture()`
     (300 × 300 pt, 8 pt strokes, 50 % overlap) is exported from `src/test/ink/fixtures.ts` and its counts are in
     the note.
   - **`TAPE_REVEALED_ALPHA` table (P5):** the value is one hex pair in `40`–`66` (25–40 % opacity); recompute the
     note's table (each `ink.pen.*` colour as tape, revealed blend, Obsidian contrast after `resolveInkColor`) on
     every paper of tokens §1.4 and compare with the author's numbers and test.
   - **Grain determinism:** `toothAt` uses integer ops only and matches its frozen reference table; no per-stroke
     seed; the same stroke at the same page position gives the same holes on every run.
   - **Hit-testing:** `strokeTouches` with a point inside a hole returns true; lasso, erase and transforms stay
     spine-based.
   - **Bench rows next to B1a's:** run `npx vitest bench --run src/test/ink/ink.bench.ts`; pencil push + peek per
     event and `outlineStroke` at 100 and 1,000 pt are recorded with B1a's numbers and the machine.
   - **Imports:** `src/ink/**` imports only `src/ink` and `src/lib/pure` (`git grep` the import lines).
   - **README:** lists every constant (`PENCIL_*`, `TAPE_REVEALED_ALPHA`, `grainCell` rule), the E1 argument, the
     equivariance exception, self-overlap behaviour, `bodyOnly`, role `'pen'` for tools 5 and 6, the bench command.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B1p-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (iPad bench numbers and the look of grain on a real Retina
  screen always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
