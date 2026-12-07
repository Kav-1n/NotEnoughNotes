# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-5d (hand-over) ·
**Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) · **Target:** feature-complete, tested PWA
≈ 2026-12-09 evening (± 1 day)

## Server state (2026-12-07 ≈ 21:00 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b. Wave 1 is complete.
- **In flight** (at most 3 workers; at most 2 full CI runs, through `scripts/ci-slot.sh` with `NEN_CI_SLOTS=2`):
  - **B9 Library** (`Kav-1n/b9-library`): merged with the feature branch at `fcae510`; its full CI failed only in
    `e2e/library-layout.spec.ts` (window-controls zone). Review FIX NEEDED (`docs/notes/B9-review.md`: 1 blocker,
    4 major) → rulings `docs/task-specs/reviews/B9-fix.md` → fixer gemini-4-neon (`ctx_e6bf2cd6e1c6`, port 5877) →
    Claude re-check → merge.
  - **B14 PWA shell** (`Kav-1n/b14-pwa`): review FIX NEEDED (`docs/notes/B14-review.md`: 1 major) → rulings
    `docs/task-specs/reviews/B14-fix.md` → fixer claude-sonnet-5-5 (`ctx_f5390d211cf1`, port 5875), final CI
    running → Gemini re-check → merge.
  - **B11 sync core**: builder claude-opus-5-5 (`ctx_970310f7de56`, worktree `b11-drive-sync`, port 5874) → review
    by gemini-4-carbon (`docs/task-specs/reviews/B11-review.md`).
- **Queued** (briefs ready in `docs/notes/server-handoff/`): AM3b amendment pass (`brief-AM3b-amendment-pass.md`;
  must land before B3, B3s, B12 and B11w start), B1b cross-family re-review (`brief-rereview-B1b.md`), review of the
  Codex fixes LX1 and the B2 flaky-test fix (`brief-review-codex-fixes.md`).
- **Re-review rule (owner):** work after 13:05 on 2026-12-07 that one model family both built and reviewed gets a
  re-review by the other family (B1b, LX1, the B2 flaky fix); findings are fixed as normal tasks.
- **Specs:** wave 3a ready (B3, B3s, B4, B5, B11w, B12; AM3a landed). Wave 3b ruled: B1p, B3x, B6, B8. Still to
  draft: B13, B9b + B11v, B7, B10 (drafter rules `docs/notes/server-handoff/brief-w3b-drafter-common.txt`).

## Rules on the server

- `--agent antigravity` only (the claude and codex agents are the owner's backup). The reviewer's model family
  (Gemini or Claude) differs from the builder's. If Antigravity hits a usage limit, stop dispatching and report the
  reset time.
- At most 3 workers at once, at most 2 on full CI or E2E; keep `df -h /home` above 10 GB; release each settled
  worker; push with `git push --no-verify origin <branch>`; never delete branches or force-push the feature branch.
- Briefs live in `docs/notes/server-handoff/brief-*.md`; launch pattern in `docs/notes/server-handoff.md` §10.
- Merge: `--no-ff`, full CI on the merge unless its non-docs tree equals the tested commit, checkpoint, push.

## Exact next steps

1. B14: when the fixer reports, Gemini re-check (gemini-4-neon) against `B14-fix.md` → merge → CI on the merge →
   CP-6 → push.
2. B9: when the fixer reports, Claude re-check against `B9-fix.md` → merge; B9 and B14 both edit `keys.ts`,
   `device.test.ts`, `src/test/services.ts`, `compose.ts` and `en.ts`, so the second merge resolves conflicts and runs
   a full CI → CP → push.
3. As slots free: AM3b, then the B1b re-review, then the Codex-fixes review.
4. Wave 3a after AM3b: B3 and B3s first; B12 and B4 after B9; B5 after B14; B11w after B11, B9 and B14.
5. After B9 and B14 merge: wave-3b owner blocks (server-handoff §5 item 5), drafts of B13, B9b + B11v, B7, B10, then
   wave 3b (B1p, B3x, B6, B7, B8, B10, B13, B9b, B11v) → wave 4 (Q1, Q2, Q3, S1, V1) → H1.

## Blockers / questions for the user (ask only when work reaches them)

- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
