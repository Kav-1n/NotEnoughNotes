# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-6 (B14 merged) ·
**Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) · **Target:** feature-complete, tested PWA
≈ 2026-12-09 evening (± 1 day)

## Server state (2026-12-07 ≈ 21:20 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`).
- **In flight** (no fixed worker cap; heavy runs via `scripts/ci-slot.sh` in the shared queue, see the CPU rules):
  - **B9 Library** (`Kav-1n/b9-library`): merged with the feature branch at `fcae510`; its full CI failed only in
    `e2e/library-layout.spec.ts` (window-controls zone). Review FIX NEEDED (`docs/notes/B9-review.md`: 1 blocker,
    4 major) → rulings `docs/task-specs/reviews/B9-fix.md` → fixer gemini-4-neon (`ctx_e6bf2cd6e1c6`, port 5877) →
    Claude re-check → merge.
  - **AM3b amendment pass**: claude-opus-5-5 (`ctx_c228a3dbe420`, worktree `am3b`, docs only) → coordinator
    review → merge (no CI).
  - **B11 sync core**: builder claude-opus-5-5 (`ctx_970310f7de56`, worktree `b11-drive-sync`, port 5874) → review
    by gemini-4-carbon (`docs/task-specs/reviews/B11-review.md`).
- **Queued** (briefs ready in `docs/notes/server-handoff/`): B5 build (may start now: B1b and B14 merged, AM3b does
  not touch `B5.md`; fill `brief-build-template-linux.md`), B1b cross-family re-review (`brief-rereview-B1b.md`),
  review of the Codex fixes LX1 and the B2 flaky-test fix (`brief-review-codex-fixes.md`), B9 re-check
  (`brief-recheck-B9.md`, claude-opus-5-5, when the fixer reports).
- **Re-review rule (owner):** work after 13:05 on 2026-12-07 that one model family both built and reviewed gets a
  re-review by the other family (B1b, LX1, the B2 flaky fix); findings are fixed as normal tasks.
- **Specs:** wave 3a ready (B3, B3s, B4, B5, B11w, B12; AM3a landed). Wave 3b ruled: B1p, B3x, B6, B8. Still to
  draft: B13, B9b + B11v, B7, B10 (drafter rules `docs/notes/server-handoff/brief-w3b-drafter-common.txt`).

## Rules on the server

- `--agent antigravity` only (the claude and codex agents are the owner's backup). The reviewer's model family
  (Gemini or Claude) differs from the builder's. If Antigravity hits a usage limit, stop dispatching and report the
  reset time.
- **No fixed worker cap (owner, 2026-12-07 16:25 EST):** add a worker whenever the schedule needs it, including
  docs-only drafters; prefer workers that run no browsers (specs, reviews, unit-only fixes) when the queue is long.
- **Server CPU rules (owner, 2026-12-07 21:42 UTC; they replace the load-12 rule; full text in `AGENTS.md`):**
  heavy runs (full CI, full or multi-spec Playwright suites, coverage, repeat loops) only through the main
  checkout's `scripts/ci-slot.sh` (by absolute path from every worktree, `-r "$PWD"`), which queues them in the
  shared server queue `/home/kav1nraavii/orca/shared/heavy.sh` (live since 2026-12-07 21:58 UTC; at most 2 heavy
  runs server-wide for both projects); Playwright `--workers=2`, Vitest `--maxWorkers` at most 2; changed-file
  checks while building (`scripts/check-changed.sh`); `nice -n 10` for loops and WebKit; WebKit only for Safari
  behaviour; E2E on one `build:e2e` output with `vite preview`.
- Keep `df -h /home` above 10 GB; release each settled worker; push with `git push --no-verify origin <branch>`;
  never delete branches or force-push the feature branch.
- Briefs live in `docs/notes/server-handoff/brief-*.md`; launch pattern in `docs/notes/server-handoff.md` §10.
- Merge: `--no-ff`, full CI on the merge unless its non-docs tree equals the tested commit, checkpoint, push.

## Exact next steps

1. B9: when the fixer reports, Claude re-check (`brief-recheck-B9.md`) → merge; B9 and B14 both edit `keys.ts`,
   `device.test.ts`, `src/test/services.ts`, `compose.ts` and `en.ts`, so the B9 merge resolves conflicts and runs a
   full CI → CP → push.
2. AM3b: when it reports, review `docs/notes/amend-w3b.md` → merge (docs only) → V1 backlog additions into TASKS.
3. As slots free: B5 (now), B3 and B3s (after AM3b), the B1b re-review, then the Codex-fixes review.
4. Wave 3a: B12 and B4 after B9; B11w after B11 and B9.
5. After B9 and B14 merge: wave-3b owner blocks (server-handoff §5 item 5), drafts of B13, B9b + B11v, B7, B10, then
   wave 3b (B1p, B3x, B6, B7, B8, B10, B13, B9b, B11v) → wave 4 (Q1, Q2, Q3, S1, V1) → H1.

## Blockers / questions for the user (ask only when work reaches them)

- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
