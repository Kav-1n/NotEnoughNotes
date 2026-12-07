# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 3/4 — design fixes, architecture review and build wave 0 · **Last checkpoint:** CP-3 (2026-12-06 20:05) ·
**Branch:** `Kav1n/feat-notenoughnotes-ipad-app`

## Where we are
- Research R1–R6, all seven ADRs (0001–0007), the PRD, `docs/ARCHITECTURE.md` and the design work D1 + D2 are
  done, accepted and committed. Build rules: `docs/task-specs/_build-common.md` + `_feature-common.md`.
- **D3** design review done: FIX NEEDED, 7.5/10 (`docs/notes/D3.md`). Coordinator rulings in
  `docs/task-specs/D2f.md`; **D2f** is running (gemini-4-neon-high, worktree `../d2f-design-fixes`, dispatch
  `ctx_4888cf24ad00`). After it merges, D3 re-checks (`dispatch:ctx_e4e89ed20768`, note `docs/notes/D3-recheck.md`).
- **A4** architecture review done: AMEND (6 blocker, 5 major, 4 minor, 1 nit; `docs/notes/A4.md`). All 16 findings
  accepted; coordinator rulings (some modified) in `docs/task-specs/A4x.md`. **A4x** is applying them to the ADRs,
  ARCHITECTURE and PRD in the shared worktree (claude-opus-5-5-high, dispatch `ctx_c1af04f16f3f`); the coordinator
  reviews the diff and commits. F6 (no `composite` tsconfig), the worker import rule and the referrer meta tag were
  sent to B0 to fix inside B0; the two `ia.md` nits were sent to D2f.
- **B0** (scaffold + `npm run ci` gate) is running in `../b0-scaffold` (dispatch `ctx_ebe75f4be9c5`, 5 commits);
  it is fixing a clean-clone E2E failure, then writes `docs/notes/B0.md` and reports. Review spec ready:
  `docs/task-specs/reviews/B0-review.md`.
- Wave-1 specs (`B1a.md`, `B2.md`, `U1.md`) are being drafted; U1 gets a coordinator "D3 guidance" section.

## Exact next steps
1. B0 reports → launch the B0 review (claude-sonnet-5-5-high, `--worktree path:../b0-scaffold`), fix loop, merge
   `--no-ff`, `npm install`, `npm run ci` green on the feature branch.
2. A4x reports → review `git diff` of ADRs/ARCHITECTURE/PRD against `docs/task-specs/A4x.md`, commit; then align
   the wave-1 specs (A4 wave-1 table + A4x rulings).
3. D2f reports → review note and shots, merge `--no-ff`, regenerate `src/design/tokens.css` if tokens changed
   (after B0 is merged), then send D3 the re-check.
4. Review and commit the wave-1 specs; launch B1a and B2 after B0 (B2 also after A4x), U1 after B0 + D2f.
   **New worktrees: always pass `--base-branch Kav1n/feat-notenoughnotes-ipad-app`** (otherwise Orca branches from
   the empty `master`).
5. Then waves 2 → 3a → 3b → 4 (Q1, Q2, Q3, S1, V1) → H1, with other-family reviews and `--no-ff` merges.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth client for Drive (needs the user's login) — at B11 / SP1 spike.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
