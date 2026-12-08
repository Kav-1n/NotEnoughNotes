# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-7 (B9, B9i and OB3b merged,
2026-12-08) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) · **Target:** feature-complete,
tested PWA ≈ 2026-12-09 evening (± 1 day)

## Server state (2026-12-08 ≈ 01:15 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`, B9-fix2 open), B9i (`37f14da`) and
  OB3b (`1151d02`) (CP-7), plus `d6c083e` (property-test timeouts under load). Docs since CP-7: B3-fix rulings
  (`b1ce956`), B3s review brief (`4f988c3`), the wave-4 and B3e specs (merged `a4ff4e5`, `bbfc6f4`, `375d3aa`; ruled
  `9bc62da` with ADR-0003 `lib.elements` and ADR-0006 wave-3c ids).
- **WebKit unload data loss:** B1b-fix ruling 15 (localStorage stash of uncommitted ops, ADR-0003 §11 invariant 11) is
  built in Stage B after ruling 11; until it lands, a reload right after an edit can lose that edit in Safari.
- **Google Drive OAuth:** Kavin created the web client on 2026-12-08 (consent screen External, Testing; origin
  `http://localhost:5878`). The client id stays out of git: the coordinator copies it into B11w's uncommitted
  `.env.local` at launch. SP1a runs on Kavin's Windows laptop (its own checkout at `http://localhost:5878`, his
  signed-in Chrome; if he is away a laptop worker may click through, never typing a password or code) through a
  development-only check page (B11w brief ruling).
- **Queue:** about 45 more NotEnoughNotes full CIs of 15–25 min share 2 server slots with fitnessAppAttempt; waits of
  30–60 min. Critical path: Stage B → B12 → B3x → B3e and wave 4 → H1, for a feature-complete PWA around 2026-12-09
  evening (Dec 10 at risk).
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| B9-fix2 | gemini-4-neon `ctx_b1cd5d841848`; re-check claude-opus-5-5 (follow-up of `ctx_a34ec3722ca4`) | `b9-library` / 5877 | full CI queued (ticket 45, head `030a195`) |
| B1b-fix Stage B | claude-opus-5-5 `ctx_2682b82c9110` | `b1b-fix` / 5880 | rulings 5–10 and 12–14 done (`9ba9fa8`); ruling 11 (deterministic short strokes, E2E), ruling 15, full CI |
| B3 tools | fix round gemini-4-neon `ctx_877f84f8c24f` (`reviews/B3-fix.md`); re-check claude-opus-5-5 | `b3-tools` / 5881 | review FIX NEEDED (0 blocker, 3 major); fixing |
| B3s selection | claude-sonnet-5-5 `ctx_483c5dc2e828` (head `11b2a0d`, full CI 9/9); review gemini-4-carbon `ctx_21e64d70393f` | `b3s-selection` / 5882 | in review |
| B5 text boxes | claude-sonnet-5-5 `ctx_397143601da9` | `b5-text` / 5885 | rulings 1–7 done; full CI queued (ticket 46, head `95ee635`); review gemini-4-carbon next |
| B11 sync core | claude-opus-5-5 `ctx_970310f7de56` | `b11-drive-sync` / 5874 | invariant tests; review gemini-4-carbon next |
| B1p pencil | claude-opus-5-5 `ctx_574662cae41d` | `b1p-pencil` / 5886 | building; review gemini-4-carbon next |
| B4 pages | gemini-4-neon `ctx_cb9ef737745f` | `b4-pages` / 5884 | full CI queued (ticket 50); review claude-opus-5-5 next |
| B9b Smart Views | gemini-4-hydrogen `ctx_9e83c77ade93` | `b9b-smart-views` / 5893 | full CI queued (ticket 47); review claude-sonnet-5-5 next |
| B12 gestures | claude-opus-5-5 `ctx_97e9e940d0c9` | `b12-gestures` / 5883 | building; review gemini-4-carbon next |
| B7 + B10 specs | claude-opus-5-5 `ctx_33a9fa18b6ee` | `draft-b7-b10` | `B7.md` done, `B10.md` in progress |

- **Specs ruled, waiting on dependencies:** B3e (after B3x) and wave 4 (Q1, Q2, Q3, S1, V1, H1); models, reviewers and
  ports in `docs/TASKS.md`.
- **Re-review rule (owner):** work after 13:05 on 2026-12-07 that one model family both built and reviewed gets a
  re-review by the other family; findings are fixed as normal tasks (B1b → B1b-fix).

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

1. B9-fix2: after its CI (ticket 45), re-check by claude-opus-5-5 (follow-up of `ctx_a34ec3722ca4`), merge
   `Kav-1n/b9-library` again, CP-8; tell B9b, B4, B12 and B3-fix to merge the integration branch.
2. B5 (ticket 46), B9b (ticket 47) and B4 (ticket 50): a cross-family review after each CI (B5 gemini-4-carbon, B9b
   claude-sonnet-5-5, B4 claude-opus-5-5), fixes, re-check, merge; each merges the integration branch and passes a
   combined CI first.
3. B3s review → fix round by its builder → Gemini re-check → merge. B3-fix → re-check by claude-opus-5-5 → merge. Then
   B8 (port 5890, after B3 and B3s) and B6 (port 5888, after B3, B3s and B5).
4. Stage B: re-check by gemini-4-carbon (follow-up of `ctx_abf896673af7`), merge, tell B12, B4, B5, B9b and B3-fix.
5. B11: review by gemini-4-carbon; B11w launches from B11's head (claude-opus-5-5, port 5878, `.env.local` from the
   coordinator); SP1a with Kavin (laptop route).
6. B7 + B10 specs: rule and merge; B7 (port 5889) after B4, B5 and B9; B10 (port 5891) after B3s, B5 and B9.
7. Wave 3b as dependencies land (B3x 5887, B13 5892, B11v 5894), then B3e (owner blocks pre-created after B9b), then
   wave 4 (Q1, Q3, S1, and Q2 with V1 Phase A), then V1 Phase B and baselines, then H1.

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: the web client exists (2026-12-08). Still needed from Kavin: the SP1a sign-in (his laptop; a
  laptop worker may do it if he is away) when B11w reaches Deliverable 9, H1's HTTPS origin added to the client, and
  the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
