# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-6 (B14 merged; CP-7 comes with
the B9 merge) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) · **Target:** feature-complete,
tested PWA ≈ 2026-12-09 evening (± 1 day)

## Server state (2026-12-07 ≈ 23:10 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`: rulings 1–4; typecheck and 797/797 unit tests on
  the merge, full CI comes with Stage B). Specs ruled since CP-6: B13 (R1–R13), B9b + B11v (`3971bb8`).
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| B9 Library | re-check claude-opus-5-5 `ctx_a34ec3722ca4`; fixer gemini-4-neon `ctx_e6bf2cd6e1c6` | `b9-library` / 5879 | fixes done at `4ed123a` (B14 merged in); re-check Playwright queued |
| OB3b owner blocks | gemini-4-neon `ctx_d8227632c7c9` | `owner-blocks` | accepted at `ff62ca3` (contains B9); merges right after B9 |
| B1b-fix Stage B | claude-opus-5-5 `ctx_2682b82c9110` (follow-up of `ctx_376ceba0186f`) | `b1b-fix` / 5880 | rulings 5–14 of `reviews/B1b-fix.md`; ruling 11 first (WebKit reload shows 0 strokes: possible data loss) |
| B11 sync core | claude-opus-5-5 `ctx_970310f7de56` | `b11-drive-sync` / 5874 | building; review by gemini-4-carbon next |
| B5 text boxes | claude-sonnet-5-5 `ctx_9b9a61f84f3e` | `b5-text` / 5885 | CI queued; review by gemini-4-carbon next |
| B3 tools | gemini-4-neon `ctx_6e05fae27180` | `b3-tools` / 5881 | merging Stage A, then CI; review by claude-opus-5-5 |
| B3s selection | claude-sonnet-5-5 `ctx_483c5dc2e828` | `b3s-selection` / 5882 | merging Stage A, then CI; review by gemini-4-carbon |
| B1p pencil | claude-opus-5-5 `ctx_574662cae41d` | `b1p-pencil` / 5886 | building (no E2E); may edit one test in `src/engine/spatial/strokeIndex.test.ts` |
| B7 + B10 specs | claude-opus-5-5 `ctx_33a9fa18b6ee` | `draft-b7-b10` | drafting |

- **Re-review rule (owner):** work after 13:05 on 2026-12-07 that one model family both built and reviewed gets a
  re-review by the other family; findings are fixed as normal tasks (B1b → B1b-fix).
- **B9's import seam:** before B6, B7 and B11v build, `libraryImportAction` (`src/app/library/extensions.ts`) becomes
  per-kind registration with its own unsubscribe (B11v V6); B11v owns the only `.nen`/`.nenbackup` importer.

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

1. B9 re-check: on PASS, the per-kind import seam (B9 fixer), merge B9, then OB3b, CP-7, push; on FIX NEEDED,
   `reviews/B9-fix2.md` to the fixer.
2. B1b-fix Stage B: when it reports (with its full CI), re-check by gemini-4-carbon (follow-up of `ctx_abf896673af7`),
   merge, then B12 (claude-opus-5-5, port 5883).
3. B5, B3, B3s, B1p, B11: after each builder's CI on the head to review, a cross-family review
   (`docs/task-specs/reviews/<ID>-review.md`), fixes, re-check, merge, checkpoint.
4. After B9 and OB3b: B4 (gemini-4-neon, port 5884) and B9b (gemini-4-hydrogen, port 5893; write
   `reviews/B9b-review.md` first). After B11 and B9: B11w (claude-opus-5-5, port 5878; SP1 asks Kavin for the OAuth
   client at Deliverable 9).
5. Wave 3b as dependencies land (B3x 5887, B6 5888, B7 5889, B8 5890, B10 5891, B13 5892, B11v 5894; write
   `reviews/B11v-review.md` first), then B3e, then wave 4 (Q1, Q2, Q3, S1, V1), then H1.

## Blockers / questions for the user (ask only when work reaches them)

- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
