# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build (wave-1 fix loops) · **Last checkpoint:** CP-4 (2026-12-07 04:40)
· **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` · **Target:** feature-complete, tested PWA ≈ 2026-12-09 midday

## Where we are
- Research R1–R6, ADRs 0001–0007, the PRD, `docs/ARCHITECTURE.md` and design (D1, D2, D2f) are done and accepted.
  Build rules: `docs/task-specs/_build-common.md` + `_feature-common.md`. Binding toolbar source:
  `docs/design/toolbar-rows.json`.
- **Merged:** B0 scaffold + quality gate (`f53cfa6`), B0t post-D2f token generator (`f17051b`).
- **Wave 1:**
  - B1a ink math: built (`d7732c9`); review FIX NEEDED (3 major) → fix loop ctx_003f4c7056d0 running (rulings
    `docs/task-specs/reviews/B1a-fix.md`).
  - U1 UI kit and app shell: built (`bef6b17`, A1–A9, CI green); review FIX NEEDED (4 major, all focus and ARIA) →
    fix loop ctx_afe4075f31f4 running (rulings F1–F8 against `docs/notes/U1-review.md`).
  - B2 model, storage and history: building (ctx_c63a177ab751) with build amendments 1–7.
- **Specs ready:** B2w (wave 1.5); B1b, B9, B11, B14 (wave 2); B3, B3s, B5, B11w, B12 (wave 3a). B4's rulings are
  being applied (ctx_1a72e98b1499).
- **Companion amendment pass** AM3a (ctx_a51cdccb56ba) is writing the B1b, B2w, ARCH, PRD and ADR seams that the
  wave-3a specs import. It must land before B2w and B1b build.

## Exact next steps
1. U1 fixes → focused re-check by the reviewer session (890f7303) → CI on the merge → `--no-ff` merge.
2. B1a fixes → focused re-check (308278fa) → CI on the merge → `--no-ff` merge → CP-5.
3. B2 report → review by claude-opus-5-5 → fix → merge. Verify amendments 1–7 (`GESTURE_RANGES`,
   `GESTURE_ACTION_KEYS`, `textDefaults`, `content?`, `top`/`discardTop`, template GC + `pinned`, `bookmarkLabel`,
   `onBeforeFlush`).
4. B4 rulings and AM3a → spot-check → commit the B4 and B5 specs and the amendments → update this file, TASKS and
   CHECKPOINTS.
5. After B2 and U1 merge: B2w → wave 2 (B1b, B9, B11, B14) → 3a (B3, B3s, B4, B5, B12, B11w) → 3b (B1p, B3x, B6,
   B7, B8, B10, B13, B9b, B11v) → 4 (Q1, Q2, Q3, S1, V1) → H1.
   Builders: `--worktree new-child --base-branch Kav1n/feat-notenoughnotes-ipad-app`. Drafters in chinook:
   `--worktree current` (no `--base-branch`). Reuse idle sessions with `--terminal` when the machine is loaded.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
