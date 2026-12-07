# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 3/4 — design review and build wave 0 · **Last checkpoint:** CP-3 (2026-12-06 20:05) ·
**Branch:** `Kav1n/feat-notenoughnotes-ipad-app`

## Where we are
- Research R1–R6, all seven ADRs (0001–0007), the PRD, `docs/ARCHITECTURE.md` and the design work D1 + D2 are
  done, accepted and committed. Build rules: `docs/task-specs/_build-common.md` + `_feature-common.md`.
- **B0** (scaffold + `npm run ci` gate) is running in worktree `../b0-scaffold` (dispatch `ctx_ebe75f4be9c5`,
  4 commits so far); it finishes ci, writes `docs/notes/B0.md` and reports.
- Reviews next: **A4** (architecture, gemini-4-carbon-high) and **D3** (design, claude-sonnet-5-5-high).

## Exact next steps
1. Write `docs/task-specs/A4.md` and `docs/task-specs/D3.md`; launch both in the shared worktree (notes only).
2. When B0 reports: write `docs/task-specs/reviews/B0-review.md`, launch the review (claude-sonnet-5-5-high in
   `../b0-scaffold`), fix-loop, merge `--no-ff`, re-run `npm run ci` on the feature branch.
3. Apply A4 amendments to the ADRs/ARCHITECTURE; apply D3 fixes (mockups/specs) or route them to U1.
4. Write wave-1 specs (`B1a.md`, `B2.md`, `U1.md`) and launch them in `new-child` worktrees (ARCHITECTURE §12).
5. Then waves 2 → 3a → 3b → 4 (Q1, Q2, Q3, S1, V1) → H1, with other-family reviews and `--no-ff` merges.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth client for Drive (needs the user's login) — at B11 / SP1 spike.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
