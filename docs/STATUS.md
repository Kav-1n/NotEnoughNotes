# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-8 (B9-fix3 merged; owner picks
for the UI direction and the tldraw features, 2026-12-08) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app`
(pushed to `origin`) · **Target:** feature-complete ≈ 2026-12-09 evening, tested PWA ≈ 2026-12-10 midday (± 1 day
each)

## Server state (2026-12-08 ≈ 04:15 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`) with B9-fix3 (`d063374`, CP-8),
  B9i (`37f14da`), OB3b (`1151d02`), `d6c083e` (property-test timeouts under load) and `9d186bd` (node Vitest files
  isolated). Research R7 merged (`82857c2`).
- **WebKit unload data loss:** B1b-fix ruling 15 (a localStorage stash of uncommitted ops) is built in Stage B; its
  re-check found that a stale stash recovered after a purge resurrects the purged document, so Stage B2 (rulings
  16–17, `f51d0d0`) is being fixed. Until Stage B merges, a reload right after an edit can lose that edit in Safari.
- **Google Drive:** B11 (sync core) is built, green and in review; B11w (sign-in, wiring, UI) builds on it, SP1a
  first. Kavin's OAuth web client exists (External, Testing, origin `http://localhost:5878`); the client id stays out
  of git (B11w's uncommitted `.env.local`). SP1a, the live sign-in check, runs overnight on Kavin's laptop: his
  laptop bot drives his signed-in Chrome (owner, 03:46 UTC), may click the consents and the unverified-app Continue
  and create and delete Drive test files, and stops at any password, code, verify or CAPTCHA screen.
- **Owner picks (2026-12-08):** UI direction 3 (Tldraw Ink) with the lavender accent, applied after feature-complete
  and before V1 Phase B (D4a–D4d; `Kav-1n/ui-directions` `f991e42` README §7, never merged). R7: laser pointer and
  presentation mode as B14p before Dec 9 (spec `f1188d7`); selection export, tool lock and Option-drag duplicate,
  alignment guides, ink-native arrows and shape fill with dashed strokes after feature-complete, in that order.
- **Queue:** 2 server slots shared with fitnessAppAttempt; waits of 30–60 min; load 20–40 on 8 vCPU. Critical path:
  Stage B2 → B12 → B3x → B3e and wave 4 → H1.
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| B1b-fix Stage B2 | claude-opus-5-5 `ctx_da5bdb76387d`; re-check gemini-4-carbon | `b1b-fix` / 5880 | rulings 16–17 (stale stash after a purge, `claimTool` `ownerAt`) |
| B3 tools | B3-fix gemini-4-neon (`def66bb`); re-check claude-opus-5-5 `ctx_3e132f7ed971` | `b3-tools` / 5906 | full CI stages 1–6 and 8–9 pass, E2E 317/320 (3 failures outside B3); re-check running |
| B3s selection | engine half claude-sonnet-5-5 (`b3s-selection`, `1dc0145`); app half claude-opus-5-5 `ctx_35b197327531` | `b3s-ui` / 5902 | fix round (`reviews/B3s-fix.md`): app half building, then the final merge, CI and re-check by gemini-4-carbon |
| B1p pencil + tape | claude-opus-5-5 (`aa7d261`, full CI 9/9); review gemini-4-carbon | `b1p-pencil` / 5886 | review FIX NEEDED (1 major: a grain loop hangs on huge widths); fix round |
| B11 sync core | claude-opus-5-5 (`2e01742`, full CI 9/9); review gemini-4-carbon `ctx_987f3b647845` | `b11-drive-sync` / 5874 | in review |
| B11w sync UI | claude-opus-5-5 `ctx_7262fd746ec7` | `b11w-sync-ui` / 5878 | building the SP1a check page first |
| B9b Smart Views | gemini-4-hydrogen `ctx_b86c52b5ff50` | `b9b-smart-views` / 5893 | re-check PASS; final round (2 nits, combined full CI), then merge |
| B5 text boxes | claude-sonnet-5-5 `ctx_397143601da9` | `b5-text` / 5885 | full CI running (ticket 72); review gemini-4-carbon next |
| B4 pages | gemini-4-neon `ctx_cb9ef737745f` | `b4-pages` / 5884 | full CI next in line (ticket 73); review claude-opus-5-5 next |
| B12 gestures | claude-opus-5-5 `ctx_97e9e940d0c9` | `b12-gestures` / 5883 | building; review gemini-4-carbon next |
| B7 + B10 specs | claude-opus-5-5 `ctx_33a9fa18b6ee` | `draft-b7-b10` | `B7.md` done, `B10.md` in progress |

- **Specs ruled, waiting on dependencies:** B14p (after B3 and Stage B), B6, B8, B3x, B13, B11v, B3e and wave 4
  (Q1, Q2, Q3, S1, V1, H1); models, reviewers and ports in `docs/TASKS.md`.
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

1. Stage B2 → re-check by gemini-4-carbon (rulings 16–17) → merge `Kav-1n/b1b-fix` → tell B12, B4, B5, B9b, B3, both
   B3s halves and B11w to merge the integration branch.
2. B3 re-check → merge `Kav-1n/b3-tools`; launch B14p (claude-sonnet-5-5, port 5904) once B3 and Stage B are in.
3. B1p fix round → re-check → merge. B11 review → fix round or merge → B11w merges the integration branch.
4. B11w: send its SP1a package to Kavin's laptop bot through bot:Elilarasi the moment it asks and pass the report
   back; then Deliverables 3–8, CI, review by gemini-4-carbon.
5. B9b final round → merge. B5 (ticket 72) and B4 (ticket 73): a review after each CI (gemini-4-carbon,
   claude-opus-5-5), fixes, re-check, merge.
6. B3s: the engine half merges the app half and runs the final E2E and CI → re-check by gemini-4-carbon → merge.
   Then B8 (port 5890, after B3 and B3s) and B6 (port 5888, after B3, B3s and B5).
7. B12 review → merge. B7 + B10 specs: rule and merge; B7 (port 5889) after B4, B5 and B9; B10 (port 5891) after
   B3s, B5 and B9.
8. Wave 3b as dependencies land (B3x 5887, B13 5892, B11v 5894), then B3e → feature-complete.
9. After feature-complete: the D4 apply (D4a–D4d) with Q1, Q3 and S1, then Q2, V1 Phase B and H1; then the R7
   picks C2, C8, C4, C3 and C6.

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: the web client exists (2026-12-08); SP1a runs overnight on Kavin's laptop through his laptop
  bot (owner, 03:46 UTC). Still needed from Kavin: H1's HTTPS origin added to the client, and the consent screen
  moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
