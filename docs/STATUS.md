# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 3/4 — design fixes, B0 review, wave-1 specs · **Last checkpoint:** CP-3 (2026-12-06 20:05) ·
**Branch:** `Kav1n/feat-notenoughnotes-ipad-app`

## Where we are
- Research R1–R6, all seven ADRs (0001–0007), the PRD, `docs/ARCHITECTURE.md` and the design work D1 + D2 are
  done, accepted and committed. Build rules: `docs/task-specs/_build-common.md` + `_feature-common.md`.
- **A4 + A4x done and committed** (`e281f38`): every A4 finding (F1–F16 + 3 extra items) is applied in place to
  ADR-0001…0007, ARCHITECTURE and PRD, with amendment logs. Coordinator rulings on A4x's open questions and two
  extra clarifications (compaction `throughOpId` guard in ADR-0003 §4; typing-burst rule in ADR-0005 §4) are in
  `docs/notes/A4x.md`. Its "Follow-ups for build specs" list feeds every build spec.
- **D3** design review done: FIX NEEDED, 7.5/10 (`docs/notes/D3.md`). **D2f** is applying the rulings
  (`docs/task-specs/D2f.md`; gemini-4-neon-high, worktree `../d2f-design-fixes`, dispatch `ctx_4888cf24ad00`).
  After it merges, D3 re-checks (`dispatch:ctx_e4e89ed20768`, note `docs/notes/D3-recheck.md`).
- **B0** (scaffold + 9-stage `npm run ci` gate) author done at `861808a` in `../b0-scaffold`, with the A4 F6
  tsconfig fix, worker import boundaries and referrer meta folded in; clean clone `npm ci` + `npm run ci` green.
  **B0 review running** (claude-sonnet-5-5-high, dispatch `ctx_d23260f46dfb`, note `docs/notes/B0-review.md`).
- Wave-1 specs (`B1a.md`, `B2.md`, `U1.md`) are being drafted against the amended ADRs; U1 gets a coordinator
  "D3 guidance" section.

## Exact next steps
1. B0 review reports → send findings to the author (`dispatch:ctx_ebe75f4be9c5`), fix loop, then merge
   `Kav1n/b0-scaffold` `--no-ff` (expect README/.gitignore conflicts: keep D2's File Map and B0's `## Develop`),
   `npm ci`, `npm run ci` green on the feature branch; CP-4.
2. D2f reports → review note, shots and gates, merge `--no-ff`, run `npm run tokens` (and `npm run icons` if glyphs
   changed) once B0 is merged, then send D3 the re-check.
3. Drafters report → review the wave-1 specs against the amended ADRs and the A4x follow-ups, write their review
   specs, commit; launch B1a and B2 after B0 merges, U1 after B0 + D2f.
   **New worktrees: always pass `--base-branch Kav1n/feat-notenoughnotes-ipad-app`** (otherwise Orca branches from
   the empty `master`).
4. Then waves 2 → 3a → 3b → 4 (Q1, Q2, Q3, S1, V1) → H1, with other-family reviews and `--no-ff` merges.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth client for Drive (needs the user's login) — at B11 / SP1 spike.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
