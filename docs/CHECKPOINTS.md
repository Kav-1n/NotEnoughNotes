# Checkpoints (append-only, coordinator-owned)

Newest at the bottom. Each entry: date/time (EST), phase, what landed (commits), decisions, next.

---

## CP-0 — 2026-12-06 15:07 — Phase 0 bootstrap
- Repo: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\chinook`, branch `Kav1n/feat-notenoughnotes-ipad-app`
  (base `master`, no remote — never push without the user's OK).
- Landed: `AGENTS.md`, `CLAUDE.md`, `.gitignore`, `scripts/env.ps1` (Node 26.14.0), docs skeleton
  (STATUS, TASKS, CHECKPOINTS, MODEL_ROUTING, KNOWN_ISSUES), visual reference
  `docs/design/reference/visual-direction.png`, research specs R1–R6 in `docs/task-specs/`.
- Decisions: Orca orchestration with Antigravity workers (Gemini + Claude mix; Codex/Copilot/ChatGPT forbidden;
  Claude Code account last resort). Stack decision deferred to Phase 2 ADR-0001 after research.
- Next: launch research wave 1 (R1, R3, R4a, R5), then wave 2 (R2, R4b, R6).
