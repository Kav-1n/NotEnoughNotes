# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 2 — Decide, with Phase 4 started (B0) · **Last checkpoint:** CP-2 (2026-12-06 17:25) ·
**Branch:** `Kav1n/feat-notenoughnotes-ipad-app`

## Where we are
- Research R1–R6 and the D1 design system are done and committed.
- Accepted ADRs: 0001 platform (PWA first), 0002 app architecture + ink engine, 0005 content libraries (exact
  dependency table), 0007 testing + the `npm run ci` gate.
- PRD (A2) is written; the coordinator's review edits are being applied (`docs/PRD.md`, `docs/notes/A2.md`,
  not yet committed).
- **B0** (scaffold + quality gate) is running in worktree `../b0-scaffold` (dispatch `ctx_ebe75f4be9c5`).

## Exact next steps
1. Commit the edited PRD and `docs/notes/A2.md` after review.
2. Write ADR-0003 (model, storage, history), ADR-0004 (Drive sync, auth), ADR-0006 (input, gestures, platform
   bridge), then `docs/ARCHITECTURE.md`, `_feature-common.md` and the feature review template; commit.
3. When B0 reports: launch its review (`reviews/B0-review.md`, claude-sonnet-5-5-high, in `../b0-scaffold`),
   fix-loop, merge `--no-ff`, re-run `npm run ci`.
4. Start A4 (architecture review) and D2 (screens/mockups); then wave 1: B1 ∥ B2 ∥ U1.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth client for Drive (needs the user's login) — at B11 / OAuth spike.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
