# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build (wave-1 reviews, early starts of B2w and B1b) · **Last checkpoint:** CP-4c (2026-12-07 07:30)
· **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` · **Target:** feature-complete, tested PWA ≈ 2026-12-09 midday

## Where we are
- Research R1–R6, ADRs 0001–0007, the PRD, `docs/ARCHITECTURE.md` and design (D1, D2, D2f) are done and accepted.
  Build rules: `docs/task-specs/_build-common.md` + `_feature-common.md`. Binding toolbar source:
  `docs/design/toolbar-rows.json`.
- **Merged:** B0 scaffold + quality gate (`f53cfa6`), B0t post-D2f token generator (`f17051b`), U1 UI kit and app
  shell (`d0deb93`, re-check PASS) plus its re-check follow-ups P1–P3 (`a48b6b4`; P4 → V1).
- **Wave 1 (all built, CI green):**
  - B1a ink math: review fixes (incl. coordinator finding C1, short fountain strokes) at `b05e76b` → focused
    re-check ctx_bd2b67fbcd9b running (reviewer session 308278fa).
  - B2 model, storage and history: built `a9433bf`; review FIX NEEDED (3 major, 5 minor, 5 nits; no data lost in
    the torture probes) → rulings `docs/task-specs/reviews/B2-fix.md` → fix loop by the author session 604cbb5b,
    then a focused re-check by session 52922a0e. The API changes went to B2w (also in B2w.md's amendments).
- **Early starts (on unmerged, reviewed-in-parallel bases):**
  - B2w ctx_5f2da81099b1 (gemini-4-carbon, worktree `b2w-storage-wiring`) merges B2 `a9433bf` + U1 `bd7c9a3`.
  - B1b ctx_9b5f3387ab28 (claude-opus-5-5, worktree `b1b-engine`) merges B1a `b05e76b` + B2 + U1; builds the
    engine against `EngineDeps` first and leaves everything that needs `@/app/services` until B2w lands.
  - Both hold their final `npm run ci` until the coordinator says the reviewed versions merged. Send them: (1) any
    **API** finding from the B2 review at once; (2) B1b: "B2w built, merge `Kav1n/b2w-storage-wiring`"; (3) both:
    "reviewed versions merged, merge the feature branch".
- **Specs ready:** B9, B11, B14 (wave 2); B3, B3s, B4, B5, B11w, B12 (wave 3a). AM3a companion amendments landed
  (`docs/notes/amend-w3a.md`).
- **Wave-3b spec drafting** (brief: common rules in the coordinator scratch `w3b-common.txt`): B1p + B3x
  ctx_d352e0f5ea5b (session 09656660), B6 + B8 ctx_5c9b7b52cf9b (session e9e45add). Next batches: B9b + B11v, then
  B7, B10, B13. Before wave 3b builds, the coordinator pre-creates empty wave-3b owner blocks in shared files.

## Exact next steps
1. B1a re-check → if PASS: merge `Kav1n/b1a-ink-math` `--no-ff`, CI on the merge (U1 code landed since) → CP-5.
2. B2 fix loop → re-check → merge after green CI → tell B2w and B1b "reviewed versions merged".
3. Wave-3b drafters report → rulings → apply + review files; then the drafts of B9b + B11v, B7, B10, B13.
4. When B2w's build is green (before its review): start B9, B11, B14 the same early way on top of B2w; B2w review
   by claude-sonnet-5-5.
5. Then wave 3a (B3, B3s, B4, B5, B12, B11w) on B1b → 3b (B1p, B3x, B6, B7, B8, B10, B13, B9b, B11v) → 4 (Q1, Q2,
   Q3, S1, V1) → H1. Builders: `--worktree new-child --base-branch Kav1n/feat-notenoughnotes-ipad-app`. Reuse idle
   sessions with `--terminal` (add `--worktree path:<dir>` to move them) when fresh starts fail under load.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
