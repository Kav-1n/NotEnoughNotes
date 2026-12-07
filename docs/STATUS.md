# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build (wave 1 finishing) · **Last checkpoint:** CP-4 (2026-12-07 04:40)
· **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` · **Target:** feature-complete, tested PWA ≈ 2026-12-09 midday

## Where we are
- Research R1–R6, ADRs 0001–0007, the PRD, `docs/ARCHITECTURE.md` and design (D1, D2, D2f) are done and accepted.
  Build rules: `docs/task-specs/_build-common.md` + `_feature-common.md`. Binding toolbar source:
  `docs/design/toolbar-rows.json`.
- **Merged:** B0 scaffold + quality gate (`f53cfa6`), B0t post-D2f token generator (`f17051b`). `npm run ci` is green
  after both merges (9/9 stages, 267 s, `E2E_WORKERS=2`).
- **Wave 1:** B1a ink math is built (`Kav1n/b1a-ink-math` at `d7732c9`, CI green); its review is running
  (ctx_86a3043ea52c, gemini-4-carbon). Still building: B2 model, storage and history (`b2-model-storage`,
  ctx_c63a177ab751) and U1 UI kit and app shell (`u1-ui-shell`, ctx_11b03eeec34f; amendments A1–A8 built at
  `80cb968`, final E2E in progress).
- **Specs ready** (coordinator rulings + `reviews/<ID>-review.md`): B2w (wave 1.5); B1b, B9, B11, B14 (wave 2);
  B3, B3s, B11w, B12 (wave 3a).
- **Wave-3a drafts in progress:** B4 (ctx_4379481b1cf4, gemini-4-argon) and B5 (ctx_f644d6776651, claude-opus-5-5).

## Exact next steps
1. B1a review → fix loop in the author's session (ctx_c42edf23bf92) → `--no-ff` merge after a green
   `npm run ci` (`E2E_WORKERS=2`) → CP-5.
2. B2 and U1 reports → other-family reviews (B2 by claude-opus-5-5, U1 by claude-sonnet-5-5 including A1–A8) → fix
   → merge. Check that B2 exports `GESTURE_RANGES` and `GESTURE_ACTION_KEYS` from `src/model/index.ts`.
3. B4 and B5 drafts → rulings → review specs.
4. One consolidated amendment pass before B1b builds:
   - B1b: install blocks and stubs for tools, selection (pointer interceptor) and gestures, slots, the
     `toolbarItems.ts` row table, `INPUT_CONFIG`, EngineStrings blocks, device settings, shortcuts;
   - B2w `keys.ts` blocks; `_build-common.md` shared-file blocks;
   - ARCH §6.4, §6.5, §11, §12, §13; PRD §5.4, §5.5, §5.13;
   - ADR-0002 §8 and ADR-0006 §3 (no hand tool; Space held = `view.panHold`), ADR-0005 (links open on a finger tap,
     never the Pencil), ADR-0003 §9, ADR-0006 §5 and §11;
   - B12 item 9 wording: X is B3's `tool.previous` chord; B12 binds only the Pencil double-tap.
5. After B2 and U1 merge: B2w → wave 2 (B1b, B9, B11, B14) → 3a (B3, B3s, B4, B5, B12, B11w) → 3b (B1p, B3x, B6,
   B7, B8, B10, B13, B9b, B11v) → 4 (Q1, Q2, Q3, S1, V1) → H1.
   Builders: `--worktree new-child --base-branch Kav1n/feat-notenoughnotes-ipad-app`. Drafters in chinook:
   `--worktree current` (no `--base-branch`). Reuse idle sessions with `--terminal` when the machine is loaded.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
