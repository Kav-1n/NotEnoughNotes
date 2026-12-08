# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-7 (B9, B9i and OB3b merged,
2026-12-08) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) · **Target:** feature-complete,
tested PWA ≈ 2026-12-09 evening (± 1 day)

## Server state (2026-12-08 ≈ 00:30 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`, B9-fix2 open), B9i (`37f14da`) and
  OB3b (`1151d02`) (CP-7: typecheck, 842/842 unit tests, `build:e2e`, library-core and editor-core on
  chromium-landscape).
- **WebKit unload data loss:** B1b-fix ruling 15 (localStorage stash of uncommitted ops, ADR-0003 §11 invariant 11) is
  being built in Stage B; until it lands, a reload right after an edit can lose that edit in Safari.
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| B9-fix2 | fixer gemini-4-neon (follow-up of `ctx_e6bf2cd6e1c6`); re-check claude-opus-5-5 | `b9-library` / 5877 | `reviews/B9-fix2.md`: popover placement, tree disclosure, ruling 8 tests, focus after an outside tap |
| B1b-fix Stage B | claude-opus-5-5 `ctx_2682b82c9110` | `b1b-fix` / 5880 | rulings 5–14, then ruling 15 (unload stash), then one full CI; B12 may branch from its 5–14 head |
| B3 tools | built by gemini-4-neon `ctx_6e05fae27180`; review claude-opus-5-5 `ctx_2647908d55ad` | `b3-tools` / 5881 | review of `29c6d52` |
| B3s selection | claude-sonnet-5-5 `ctx_483c5dc2e828` | `b3s-selection` / 5882 | full CI queued; review by gemini-4-carbon next |
| B5 text boxes | claude-sonnet-5-5 `ctx_397143601da9` (follow-up of `ctx_9b9a61f84f3e`) | `b5-text` / 5885 | partial at `f55d45d`; finishing with rulings 1–7; review by gemini-4-carbon after its final CI |
| B11 sync core | claude-opus-5-5 `ctx_970310f7de56` | `b11-drive-sync` / 5874 | coverage run queued; review by gemini-4-carbon next |
| B1p pencil | claude-opus-5-5 `ctx_574662cae41d` | `b1p-pencil` / 5886 | building; review by gemini-4-carbon next |
| B4 pages | gemini-4-neon (launching) | `b4-pages` / 5884 | building; review by claude-opus-5-5 |
| B9b Smart Views | gemini-4-hydrogen (launching) | `b9b-smart-views` / 5893 | building; review by claude-sonnet-5-5 |
| B7 + B10 specs | claude-opus-5-5 `ctx_33a9fa18b6ee` | `draft-b7-b10` | drafting (`ExportEnv.page` ruling sent) |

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

1. B9-fix2: when the fixer reports (with its full CI on the merged code), re-check by claude-opus-5-5 (follow-up of
   `ctx_a34ec3722ca4`), merge `Kav-1n/b9-library` again, checkpoint.
2. B1b-fix Stage B: when it sends the rulings 5–14 head, launch B12 (claude-opus-5-5, port 5883) from the integration
   branch plus that head. When it reports (ruling 15 and its full CI), re-check by gemini-4-carbon (follow-up of
   `ctx_abf896673af7`), merge, then tell B4 and B12 to merge the integration branch.
3. B3 review: on PASS merge `Kav-1n/b3-tools`; on FIX NEEDED, `reviews/B3-fix.md` to the builder.
4. B3s, B1p, B11 and B5: after each builder's CI on the head to review, a cross-family review
   (`docs/task-specs/reviews/<ID>-review.md`), fixes, re-check, merge, checkpoint.
5. After B3 and B3s: B6 (port 5888); after B3s and B9: B8 (port 5890); both with the relaxed dependency on B12 and B11w
   (coordinator rulings in `B6.md`, `B8.md` and `B11w.md`). After B11: B11w (claude-opus-5-5, port 5878; SP1 asks Kavin
   for the OAuth client at Deliverable 9).
6. Wave 3b as dependencies land (B3x 5887, B7 5889, B10 5891, B13 5892, B11v 5894), then B3e, then wave 4 (Q1, Q2, Q3,
   S1, V1), then H1.

## Blockers / questions for the user (ask only when work reaches them)

- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
