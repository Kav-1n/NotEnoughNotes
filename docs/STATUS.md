# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 3/4 — design fixes, B0 fix loop, wave-1 and wave-2 specs · **Last checkpoint:** CP-3 (2026-12-06 20:05)
· **Branch:** `Kav1n/feat-notenoughnotes-ipad-app`

## Where we are
- Research R1–R6, all seven ADRs (0001–0007), the PRD, `docs/ARCHITECTURE.md` and the design work D1 + D2 are
  done, accepted and committed. A4 + A4x amendments are applied (`e281f38`). Build rules:
  `docs/task-specs/_build-common.md` + `_feature-common.md`.
- **D3** review (7.5/10) → **D2f** round 1 (`f75028f`) → D3 re-check (`docs/notes/D3-recheck.md`: FIX NEEDED, small,
  8.2/10) → **D2f round 2 running** (gemini-4-neon-high, worktree `../d2f-design-fixes`, dispatch
  `ctx_8b47f83b2499`): toolbar clipping 860–1179 pt via `docs/design/toolbar-rows.json`, 320 pt overflow, minors.
- **B0** review FIX NEEDED (0 blocker, 4 major) → **fix loop running** (dispatch `ctx_f9ebc9e57693`, worktree
  `../b0-scaffold`, fixes committed `9d1a350..1b888d4`; final verification run in progress).
- Wave-1 specs are ready: `B1a.md`, `B2.md` (coordinator rulings applied), `U1.md`, `B0t.md`, each with
  `reviews/<ID>-review.md`. The rulings for B2 and the new wave-1.5 task **B2w** (storage boot and composition
  wiring, `app/services`, device-only settings store) are amendments in ARCHITECTURE §2, §5, §6.2, §6.3, §7.4, §8,
  §12 (amendment log, 2026-12-06 coordinator entries).

## Exact next steps
1. B0 fix loop reports → check its evidence, merge `Kav1n/b0-scaffold` `--no-ff` (expect README/.gitignore
   conflicts: keep D2's File Map and B0's `## Develop`), `npm ci`, `npm run ci` green; CP-4.
2. D2f round 2 reports → review note, shots and gates, merge `--no-ff`; after B0 is merged run `npm run tokens`
   (and `npm run icons` if glyphs changed).
3. Launch **B1a** and **B2** after B0 merges; **B0t** after B0 + D2f merge; **U1** after B0t merges. Each in its own
   worktree — **always pass `--base-branch Kav1n/feat-notenoughnotes-ipad-app`** (otherwise Orca branches from the
   empty `master`) — with an other-family review and a `--no-ff` merge after green `npm run ci`.
4. Meanwhile draft the wave-1.5/2 specs (**B2w**, **B1b**, **B9**, **B11**, **B14**) from
   `spec-brief-common-w2` (coordinator scratch) and the D3-recheck routing; review them, write their review specs.
5. B2w after B2 + U1 merge; then wave 2 → 3a → 3b → 4 (Q1, Q2, Q3, S1, V1) → H1.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth client for Drive (needs the user's login) — at B11 / SP1 spike.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
