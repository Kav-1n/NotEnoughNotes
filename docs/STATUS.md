# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build (wave 1 running) · **Last checkpoint:** CP-4 (2026-12-07 04:40)
· **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` · **Target:** feature-complete, tested PWA ≈ 2026-12-09 midday

## Where we are
- Research R1–R6, ADRs 0001–0007, the PRD, `docs/ARCHITECTURE.md` and design (D1, D2, D2f) are done and accepted.
  Build rules: `docs/task-specs/_build-common.md` + `_feature-common.md`. Binding toolbar source:
  `docs/design/toolbar-rows.json`.
- **Merged:** B0 scaffold + quality gate (`f53cfa6`), B0t post-D2f token generator (`f17051b`). `npm run ci` is green
  after both merges (9/9 stages, 267 s, `E2E_WORKERS=2`).
- **Wave 1 building**, each in its own worktree: B1a ink math (`b1a-ink-math`, ctx_c42edf23bf92), B2 model, storage
  and history (`b2-model-storage`, ctx_c63a177ab751), U1 UI kit and app shell (`u1-ui-shell`, ctx_11b03eeec34f; spec
  amended `e4b274d`).
- **Specs ready** (coordinator rulings + `reviews/<ID>-review.md`): B2w (wave 1.5); B1b, B9, B11, B14 (wave 2).
- **Wave-3a specs:** B11w drafted, rulings being applied by ctx_0afcfc69ddef (which also amends U1, B9, B2w, B14,
  B1b, ARCHITECTURE, PRD and ADR-0004; do not edit those files until it reports); B3 + B3s drafted, rulings next;
  B12 drafted (ctx_748c4e81cb33, report pending); B4 and B5 drafts next.

## Exact next steps
1. B12 report → joint B3/B3s/B12 rulings (WritingHandRows owner, arrow-key fall-through, `config.ts` snap entries,
   Settings row groups assembled by B13) → dispatch to the drafter sessions with review specs (ports 5881–5883).
2. B11w rulings report → review the diffs → commit B11w.md, its review spec and every amended spec.
3. One consolidated amendment pass: B1b (installs, tool/selection stubs, owner blocks, slots, snap config), B2w keys
   blocks, `_build-common.md` shared files, ARCH §6.4/§6.5/§11/§12, PRD §5.4/§5.5/§5.13, ADR-0002 §8 (no hand tool),
   ADR-0003 §9 (toolbar layout is synced), ADR-0006 §5 (new action ids). One batched additive message to U1.
4. Builders report → other-family review per `reviews/<ID>-review.md` → fix loop → `--no-ff` merge after green
   `npm run ci` (**always pass `--base-branch Kav1n/feat-notenoughnotes-ipad-app`** when starting workers).
5. Then B2w → wave 2 (B1b, B9, B11, B14) → 3a (B3, B3s, B4, B5, B12, B11w) → 3b (B3x, B6, B7, B8, B10, B13, B9b,
   B11v) → 4 (Q1, Q2, Q3, S1, V1) → H1. Draft B4 and B5 specs while wave 1 builds.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
