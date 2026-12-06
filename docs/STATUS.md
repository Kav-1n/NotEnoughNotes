# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 2 — Decide (ADRs, PRD, architecture) with Phase 3 design running · **Last checkpoint:** CP-1
(2026-12-06 15:40) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app`

## Where we are
- Research R1–R6 is done and committed (`docs/research/`). Read executive summaries only.
- ADR-0001 is accepted: TypeScript web core, installable PWA first, optional Capacitor shell later (user OK).
- The coordinator is writing ADR-0002..0007, `docs/PRD.md` and `docs/ARCHITECTURE.md`.
- D1 (design system) is running in the shared worktree (dispatch ctx_7a409fac2c2f).

## Exact next steps
1. Finish and commit ADR-0002..0007, PRD and ARCHITECTURE.
2. Review D1 when it reports (shots, `python docs/design/tools/contrast.py` must exit 0), then start D2.
3. Start A4 (independent architecture review, gemini-4-carbon-high) and B0 (scaffold, own worktree).
4. Then build waves B1 (ink engine) ∥ B2 (model/storage/undo) ∥ app shell per `docs/TASKS.md`.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth client for Drive (needs the user's login) — at B11 and for the OAuth spike.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
