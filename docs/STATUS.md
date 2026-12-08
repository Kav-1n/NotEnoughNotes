# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-12 (B5 merged; P1 fix
round, 2026-12-08) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed
to `origin`) · **Target:** feature-complete ≈ 2026-12-09 evening, tested PWA ≈ 2026-12-10 midday (± 1 day each)

## Server state (2026-12-08 ≈ 09:50 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`) with B9-fix3 (`d063374`, CP-8),
  B9i (`37f14da`), OB3b (`1151d02`), B9b (`4c23e46`, CP-9), B1b-fix Stage B (`66ef1c6`, CP-10), B1p (`eaff126`,
  CP-11), B5 (`8c0a706`, CP-12), `d6c083e`
  (property-test timeouts under load) and `9d186bd` (node Vitest files isolated). Research R7 merged (`82857c2`).
- **WebKit unload data loss:** fixed on integration by Stage B (`66ef1c6`): uncommitted ops are stashed in
  localStorage at `pagehide` and recovered at the next start. Branches that have not merged it still fail
  `e2e/editor-core.spec.ts:7` on WebKit.
- **Google Drive:** B11 (sync core) review FIX NEEDED: two blockers, both cross-device data loss in purge recovery;
  the 15 rulings in `reviews/B11-fix.md` (`5eab0ed`) are being fixed. B11w (sign-in, wiring, UI) builds on B11's
  unchanged API. Kavin's OAuth web client exists (External, Testing, origin `http://localhost:5878`); the client id
  stays out of git (B11w's uncommitted `.env.local`). SP1a, the live sign-in check, ran on Kavin's laptop through his
  laptop bot at 06:02–06:04 UTC (commit `60f34aa`): 19 passed, 1 failed, 2 skipped, 1 info. The secretless PKCE
  exchange fails ("client_secret is missing"), so ADR-0004 §13.3 is not adopted and §13.1 (token response plus
  `prompt=none` renewal) stays; every §13.1 and Drive check passed (amendment in ADR-0004 §13.3).
- **Owner picks (2026-12-08):** UI direction 3 (Tldraw Ink) with the lavender accent, applied after feature-complete
  and before V1 Phase B (D4a–D4d; `Kav-1n/ui-directions` `f991e42` README §7, never merged). R7: laser pointer and
  presentation mode as B14p before Dec 9 (spec `f1188d7`); selection export, tool lock and Option-drag duplicate,
  alignment guides, ink-native arrows and shape fill with dashed strokes after feature-complete, in that order. No
  importers beyond PDF (B7) and images (IMG-1), and no page rotation (04:33 UTC).
- **Owner rules (2026-12-08):** UI design work (directions, themes and tokens, icons and glyphs, screen restyles, UI
  reviews) uses Antigravity gemini-4-neon and claude-opus-5-5 together, one authoring and the other reviewing
  (`MODEL_ROUTING.md`). Every icon or glyph we draw follows `iconography.md` §0 (the grid, stroke, caps and radius of
  the Lucide icons beside it, checked at 1x and 2x in light and dark), and Kavin sees a real-size sheet before it
  merges.
- **Queue:** 2 server slots shared with fitnessAppAttempt; 7–8 tickets in line, waits of 1–3 h; load 19–40 on 8 vCPU.
  Ready branches merge in batches (one train CI, see Merge below). Critical path:
  Stage B2 → B12 → B3x → B3e and wave 4 → H1.
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| B3 tools | gemini-4-neon `ctx_d0214f4ae85d` (B3-fix2); re-check 2 claude-opus-5-5 | `b3-tools` / 5881 | fix round 2 done (`64d5967`), `editor-core:7` 20/20 on WebKit; merging integration `3a7b639` (B1p, B5; restores the pointer tap on *Text box*) before full CI ticket 111; then re-check 2 → merge; U2 next |
| B3s selection | app half claude-opus-5-5 `ctx_6e2c93d1856b`; engine half claude-sonnet-5-5 `ctx_fa0eada6716a` | `b3s-ui` / 5902, `b3s-selection` / 5882 | final round done (part A `ea821d2`; part B `f779e1b`, merged integration `cf583ca`, `26e329a`); ticket 98: LIB-5 load flake only; re-check gemini-4-carbon PASS (`369b1e1`, 3 nits); merge CI ticket 113 queued; then merge |
| B11 sync core | claude-opus-5-5 `ctx_f577cf05b2cc`; re-check gemini-4-carbon | `b11-drive-sync` / 5874 | fix round (16 rulings): ruling 9 option A (`uploadedOpId` moves past remote and seed ops) in progress |
| B11w sync UI | claude-opus-5-5 `ctx_7262fd746ec7`; review gemini-4-neon | `b11w-sync-ui` / 5878 | building D3–D8 (`8cbc8d2`: status view, slot fills, dialogs, settings, e2e hook) |
| B4 pages | gemini-4-neon `ctx_4c004a447df9`; re-check claude-opus-5-5 | `b4-pages` / 5884 | fix round done (`6dbc911`); ticket 106 failed at typecheck; fixed, full CI ticket 116 queued; then the re-check |
| B12 gestures | claude-opus-5-5 `ctx_97e9e940d0c9`; review gemini-4-carbon | `b12-gestures` / 5883 | building; merged integration `3a7b639` (`81bc174`) |
| U2 preset slots | gemini-4-neon `ctx_35e7615d6b9c`; review claude-opus-5-5 | `u2-presets` / 5908 | ticket 103 failed one WebKit test (`u2-presets.spec.ts:63`, 44×44); fixed, ticket 115 queued; then the review; sheet to Kavin before merge (after B3) |
| G1 glyphs | gemini-4-neon `ctx_5bbb831ce2da`; re-check claude-opus-5-5 `ctx_c35ed896c09c` | `g1-glyphs` / 5907 | re-check (`c466bfd`): ballpoint PASS, eight glyphs FIX NEEDED (pencil-only still reads as a question mark); fix round 2 (`reviews/G1-fix2.md`: pencil-only becomes Lucide `pointer-off`), light re-check, then Kavin's sheet; wired after B3 |
| T1 E2E load hardening | claude-sonnet-5-5 `ctx_cea88eae6729`; review gemini-4-carbon | `t1-e2e-load` / 5903 | hardening committed (`15bcc02`); repeat run ticket 110 first in line (11 tests × 2 WebKit projects × 10) |
| P1 initial JS | claude-sonnet-5-5 `ctx_f72b9d8195b6`; review gemini-4-carbon | `p1-headroom` / 5893 | fix round done (`e7f6419`); ticket 105 stages 1–7 green, stages 8–9 green after its `node_modules` symlink became a hard-linked copy; merges integration cleanly (coordinator probe: guards 15/15, B1p and B5 tests 302/302, Initial JS 186.3 KB, editor 72.0 KB); review gemini-4-carbon `ctx_2f4275c6c401` running |
| D4a–D4d specs | claude-opus-5-5 `ctx_4dd8eff59089` | `draft-d4` | drafting the four apply specs from `f991e42` README §7–§8 (ports 5910–5913); then coordinator rulings |

- **Specs ruled, waiting on dependencies:** B14p (after B3 and Stage B), B6, B8, B3x, B13, B11v, B7 (after B4 and
  B3s; rulings 2026-12-08), B10 (after B3s and B4; rulings 2026-12-08), B3e and wave 4 (Q1, Q2, Q3, S1, V1, H1).
  Models, reviewers and ports in `docs/TASKS.md`.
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
- Disk (owner, 06:25 and 06:26 UTC): workers delete nothing; the coordinator cleans up only with the owner's OK,
  only regenerable output, only in merged, stopped, unused workspaces (first clean-up 06:30: 11 workspaces,
  0.15 GB; 27 GB free after); check `df -h /` before each new workspace; under 10 GB free start no new workspace,
  install or heavy run; release each settled worker; push with `git push --no-verify origin <branch>`; never delete
  branches or force-push the feature branch.
- Briefs live in `docs/notes/server-handoff/brief-*.md`; launch pattern in `docs/notes/server-handoff.md` §10.
- A worktree's `node_modules` must be a hard-linked copy of the main checkout's (`cp -al`), never a symlink:
  `npm ls` reports false extraneous and missing packages through a symlink, so `check:deps` (CI stage 8) fails.
- Merge: `--no-ff`, full CI on the merge unless its non-docs tree equals the tested commit, checkpoint, push. Docs
  that tests read count as code: `docs/design/ia.md` §8 (`src/ui/strings/strings.test.ts` parity with `en.ts`),
  `docs/design/tokens.json`, `docs/design/specimen/`, `docs/design/tools/` and `docs/design/brand/` (`4ffbc94` broke
  the parity test; fixed in `3a7b639`). While the queue is long, ready branches merge as a train: `--no-ff` merges on
  a separate train branch and worktree, one full CI there, then the feature branch fast-forwards to the train.

## Exact next steps

1. Integration `3a7b639` holds B1p, B5 and the strings-table fix: every branch merges it before its next full CI
   (done: B12, B3s; B3 now; P1 merges cleanly).
2. Reports due: P1 carbon review, G1 fix round 2 (then a light re-check and the sheet to Kavin: pointer-off, pen
   family, focus mode), U2 CI 115 (then the review), B4 CI 116 (then the re-check), T1 ticket 110 (then the carbon
   review), B3 CI 111 (then re-check 2), B3s merge CI 113 (re-check passed), D4 specs.
3. Merge train 1 when reviews pass: P1 (before the last of B4 and B12), B4, G1 (after Kavin), B3s, B3, U2 (after B3),
   T1. At B3's merge: B14p (port 5904); after B3 and B3s: B6 (5888) and B8 (5890); after B4 and B3s: B7 (5889) and
   B10 (5891).
4. B11 fix round → re-check → merge (ADR-0004 §6, §6.1 invariant of ruling 9A, §9 and §10 amendments) → B11w merges
   the integration branch, CI, review by gemini-4-neon.
5. B12 → review by gemini-4-carbon → merge. Then B3x (5887), B13 (5892), B11v (5894), then B3e → feature-complete.
6. After feature-complete: the D4 apply (D4a–D4d; gemini-4-neon authors, claude-opus-5-5 reviews) with Q1, Q3 and
   S1, then Q2, V1 Phase B and H1; then the R7 picks C2, C8, C4, C3 and C6.

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: the web client exists (2026-12-08); SP1a passed on Kavin's laptop (06:04 UTC); SP1b (iPad
  Safari and the Home Screen app) needs his iPad later. Still needed from Kavin: H1's HTTPS origin added to the
  client, and the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
