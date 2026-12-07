# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 3/4 — B0 fix loop, wave-1.5/2 spec rulings · **Last checkpoint:** CP-3b (2026-12-07 02:35)
· **Branch:** `Kav1n/feat-notenoughnotes-ipad-app`

## Where we are
- Research R1–R6, all seven ADRs (0001–0007), the PRD, `docs/ARCHITECTURE.md` and the design work D1 + D2 are
  done, accepted and committed. A4 + A4x amendments are applied (`e281f38`). Build rules:
  `docs/task-specs/_build-common.md` (now with "Shared files several tasks extend") + `_feature-common.md`.
- **Design is final for building:** D3 → D2f round 1 (`f75028f`) → D3 re-check → D2f round 2 (`294a69a`), merged
  `6bb9d27`. `docs/design/toolbar-rows.json` is the binding toolbar source (U1 ports it; parity-tested).
- **B0** review FIX NEEDED (0 blocker, 4 major) → **fix loop running** (dispatch `ctx_f9ebc9e57693`, worktree
  `../b0-scaffold`, fixes `9d1a350..a668588`; final verification: keyboard ×20 and full Playwright ×3 with
  `--global-timeout=0` on the overloaded machine, then `npm run ci`).
- Wave-1 specs ready: `B1a.md`, `B2.md`, `U1.md` (amended 2026-12-07: `toolbar-rows.json`, async `compose()`, B11w
  ownership, string provenance), `B0t.md`, each with `reviews/<ID>-review.md`.
- Wave-1.5/2 specs drafted: `B2w.md`, `B1b.md`, `B9.md`, `B11.md` (B14 drafting, `ctx_026964cba669`). Coordinator
  rulings are being applied by two kept-open sessions: B2w + B11 (+ ADR-0003/0004, PRD amendments, review specs)
  `ctx_f0f825acc89f`; B1b + B9 (+ review specs) `ctx_4d906fe8aa0f`. ARCH amendments for B2w and B1b are done.

## Exact next steps
1. Rulings sessions report → review diffs (rulings applied, no stray edits, lines ≤ 120), commit specs + reviews.
2. B14 drafter reports → rule on SW strategy, CSP source, idle gate, `connect-src` = B11 `DRIVE_ORIGINS`; review spec.
3. B0 fix loop reports → check evidence (timeouts must not mask flakes), merge `Kav1n/b0-scaffold` `--no-ff`
   (expect README/.gitignore conflicts: keep D2's File Map and B0's `## Develop`), `npm ci`, `npm run ci` green,
   `npm run tokens` (+ `npm run icons` if glyphs changed); CP-4.
4. Launch **B0t** after B0 merges; **B1a** and **B2** after B0 merges; **U1** after B0t merges. Each in its own
   worktree — **always pass `--base-branch Kav1n/feat-notenoughnotes-ipad-app`** — with an other-family review and a
   `--no-ff` merge after green `npm run ci`.
5. B2w after B2 + U1 merge; then wave 2 (B1b, B9, B11, B14) → 3a (B3, B4, B5, B12, B11w) → 3b (B6, B7, B8, B10, B13,
   B9b, B11v) → 4 (Q1, Q2, Q3, S1, V1) → H1.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth client for Drive (needs the user's login) — at B11w / SP1 spike.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
