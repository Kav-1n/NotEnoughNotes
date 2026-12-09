# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-18 (merge train
8: B11 and B11w Drive sync, B8 audio, 2026-12-08) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed
to `origin`) · **Target:** feature-complete ≈ 2026-12-09 evening, tested PWA ≈ 2026-12-10 midday (± 1 day each)

## Server state (2026-12-08 ≈ 21:14 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`) with B9-fix3 (`d063374`, CP-8),
  B9i (`37f14da`), OB3b (`1151d02`), B9b (`4c23e46`, CP-9), B1b-fix Stage B (`66ef1c6`, CP-10), B1p (`eaff126`,
  CP-11), B5 (`8c0a706`, CP-12), B3s and B3 (merge train 1 `1b34f28`, CP-13), P1 stage 1 and slice A, B3-fix3 and
  B3-fix4, the B3s lasso-options E2E and T1 (merge trains 2 and 3 `a626251`, CP-14), B14p (merge train 4 `03e8e0e`,
  CP-15), B4, B6, P1 slice B and B12 (merge trains 5 and 6 `4447ad2`, CP-16), G1, U2 and B12's lift of B14p's four
  `test.fixme` E2E cases (merge train 7 `c2946d0`, CP-17), B11, B11w, B8, the LIB-4 purge fix (merge train 8 `0eed99d`,
  CP-18), `d6c083e` (property-test timeouts under load) and `9d186bd` (node Vitest files isolated). Research R7 merged
  (`82857c2`).
- **Queue policy (13:10, load 25–45 on 8 vCPU):** merge trains are the only full CIs. Feature workers run light
  checks and small targeted heavy runs (coverage of a few directories, a short multi-spec E2E) through
  `scripts/ci-slot.sh`; a train is every feature's merge CI.
- **Bundle:** the library entry is 186.5 KB gz on the integration branch after train 8 (`0eed99d`; budget 200; editor
  chunk 166.6 KB). Still to come: B13 about +1.0 KB, then B10, B7 and B11v.
- **Google Drive:** B11 (sync core) and B11w (sign-in, wiring, UI) merged with train 8 (`0eed99d`, CP-18); B11v
  (versions) is building and rides train 9. Kavin's OAuth web client exists (External, Testing, origin
  `http://localhost:5878`); the client id stays out of git. SP1a passed on Kavin's laptop (06:04 UTC); the secretless
  PKCE exchange fails, so ADR-0004 §13.1 (token response plus `prompt=none` renewal) stays (amendment in §13.3).
- **Owner picks (2026-12-08):** UI direction 3 (Tldraw Ink) with the lavender accent, applied after feature-complete
  and before V1 Phase B (D4a–D4d, specs `a420001`, rulings `0baf023`). R7: laser pointer and presentation mode as B14p
  before Dec 9; selection export, tool lock and Option-drag duplicate, alignment guides, ink-native arrows and shape
  fill with dashed strokes after feature-complete, in that order. No importers beyond PDF (B7) and images (IMG-1), no
  page rotation. The eraser's *Return to previous tool* is on by default. G1 icons approved (15:06 UTC): Apple Pencil
  only uses Lucide `pointer-off`, Ballpoint gets the new glyph, Fineliner `pen`, Graphite Pencil `pencil-line`, Focus
  mode `maximize` to enter and `minimize` on the exit puck. U2 presets approved (15:19 UTC) with the highlighter add
  label and the add row first in More.
- **Owner rules (2026-12-08):** UI design work uses gemini-4-neon and claude-opus-5-5 together, one authoring and the
  other reviewing (`MODEL_ROUTING.md`). Every icon or glyph we draw follows `iconography.md` §0, and Kavin sees a
  real-size sheet before it merges.
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| B3x Pencil, Study Tape, Zoom Box | gemini-4-neon `ctx_5fc1d472f8dd` (fix rounds `ctx_61ba4ca88515`, `ctx_69e4001f3561`); re-check claude-opus-5-5 `ctx_30066e2867e9` | `b3x-ink-extras` / 5887 (re-check 5922) | re-check 2 PASS (`b5858a6`: 0 blockers, 0 majors, 3 minors, 4 nits) → staged in train 9 (`Kav1n/train-9-stage`, worktree `train9`, port 5941) |
| B13 Settings, onboarding, Welcome, themes | gemini-4-neon `ctx_9e50d0dc4e16` (fix round `ctx_3fdb6bdb30ca`); re-check claude-opus-5-5 `ctx_8f5d48ae7ce5` | `b13-settings` / 5892 (re-check 5924) | re-check PASS (`dbca804`: 0 blockers, 0 majors, 11 minors, 6 nits) → staged in train 9 |
| B11v versions | claude-opus-5-5 `ctx_fa892e01d806`; review gemini-4-carbon `ctx_4af6487441e9`; fix round `ctx_e3d7b12ba460`; re-check gemini-4-neon `ctx_d41ac2641bfb` | `b11v-versions` / 5894 | built (`cfd0440`) → review FIX NEEDED (`4b6eec2`: 0 blockers, 3 majors, 3 minors, 2 nits) → fix round 1 done (`35ec302`: all 8 items) → gemini-4-neon re-check (owner UI rule; due about 22:45) → train 9 (dry merge clean) |
| B10 search | claude-opus-5-5 `ctx_c2927fb0e25a`; review gemini-4-neon | `b10-search` / 5891 | building → gemini-4-neon review → train 9 |
| B7 PDF | claude-opus-5-5 `ctx_c2eccec4c7df`; review gemini-4-neon | `b7-pdf` / 5889 | building → gemini-4-neon review → train 9 |
| B3e Elements (stickers) | gemini-4-neon `ctx_3f2ef3641aa7`; review claude-opus-5-5 `ctx_bb9efd41be1f` | `b3e-elements` / 5901 | early start on train 9 (`3e76e6a`, B3x staged there) → built (`123c59c`) → review → train 9 if it passes before that CI, otherwise after |
| C2, C8, C4 spec drafts (R7 picks) | gemini-4-argon `ctx_0aa279c8a81d` | `draft-c2-c8-c4` (builds later on 5933–5935) | drafted (`c694acc`, `ff4bc59`, `0d2ac01` on `Kav-1n/draft-c2-c8-c4`) → rulings and models (owner UI rule) on `Kav-1n/cpicks-docs` → main |
| U2 focus hand-off re-fix (WebKit TOOL-2 race) | claude-sonnet-5-5 `ctx_83a57fdf962f` (round 3; rounds 1–2 `ctx_43de016b4b81`, `ctx_1581ba4999b4`); re-check gemini-4-carbon `ctx_ff2b75b7cc77` | `u2-focusfix` / 5939 (re-check `fix-review`) | round 1 (`4ee42af`, note `a5e2af4`) FIX NEEDED in the train 8 fixes review (blocker U1: a late focus frame can lead to deleting the wrong preset) → round 2 (`b7ffc7d`, note `f236723`) FIX NEEDED in its re-check (`4cdba53`: 1 major, R2-1) → round 3 (`a859879`, note `b8c7360`) PASS in its re-check (`a69061f`; nit R3-1) → staged (`ce226d3`) → train 9 |
| U2 focus fix quality check (Kavin, owner UI rule) | gemini-4-neon `ctx_94419bc3e67e` | `u2-focusfix` (branch `Kav-1n/u2-focus-check`) / 5939 | PASS (`9dad891`: 0 blockers, 0 majors, 2 minors, 2 nits: Remove and Update from current are not announced; the 10-frame hand-off poll depends on the frame rate) → note into train 9; minors and nits to KNOWN_ISSUES and a later UI follow-up |
| B8 audio UI quality check (Kavin, owner UI rule) | claude-opus-5-5 `ctx_03fc421222ec` | `b8-audio` (branch `Kav-1n/b8-ui-check`) / 5890 | checking B8 as staged in train 9 (`ce226d3`); train 8 merged without waiting, so fixes, if any, ride train 9 as a follow-up |
| C3, C6 spec drafts and one ADR-0003 §3 codec amendment | claude-opus-5-5 `ctx_f38145acb15a` | `draft-c3-c6` (builds later on 5936–5937) | drafted (`767f9c9`, `38add9a` on `Kav-1n/draft-c3-c6`; the amendment adds codec flag bits 7 filled and 8 dotted, no version bump) → rulings and ADR amendments on `Kav-1n/cpicks-docs` → main |
| C6a codec flag bits (filled, dotted) | claude-opus-5-5 `ctx_5265d25e17a8`; review gemini-4-carbon (codec only, not UI) | `c6a-codec-bits` / 5937 | building → review → train 9 if it passes before that CI, otherwise the next train; it must merge before H1's first iPad build |

- **Specs ruled, waiting on dependencies:** wave 4 (Q1, Q3, S1, Q2, V1, H1; ports 5895–5900). Models, reviewers and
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
  shared server queue `/home/kav1nraavii/orca/shared/heavy.sh` (at most 2 heavy runs server-wide for both
  projects); Playwright `--workers=2`, Vitest `--maxWorkers` at most 2; changed-file checks while building
  (`scripts/check-changed.sh`); `nice -n 10` for loops and WebKit; WebKit only for Safari behaviour; E2E on one
  `build:e2e` output with `vite preview`.
- Disk (owner, 06:25 and 06:26 UTC): workers delete nothing; the coordinator cleans up only with the owner's OK,
  only regenerable output, only in merged, stopped, unused workspaces; check `df -h /` before each new workspace;
  under 10 GB free start no new workspace, install or heavy run; push with `git push --no-verify origin <branch>`;
  never delete branches or force-push the feature branch.
- Briefs live in `docs/notes/server-handoff/brief-*.md`; launch pattern in `docs/notes/server-handoff.md` §10.
- A worktree's `node_modules` must be a hard-linked copy of the main checkout's (`cp -al`), never a symlink:
  `npm ls` reports false extraneous and missing packages through a symlink, so `check:deps` (CI stage 8) fails.
- Merge: `--no-ff`, full CI on the merge unless its non-docs tree equals the tested commit, checkpoint, push. Docs
  that tests read count as code: `docs/design/ia.md` §8 (`src/ui/strings/strings.test.ts` parity with `en.ts`),
  `docs/design/tokens.json`, `docs/design/specimen/`, `docs/design/tools/` and `docs/design/brand/`. Ready branches
  merge as a train: `--no-ff` merges on a separate train branch and worktree, one full CI there, then the feature
  branch merges the train.
- **Bundle rule (P1):** a feature branch may add at most its spec's allowance to the library entry over its merge
  base (`node scripts/bundle-report.ts --base $(git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app)`); editor-only
  strings go to `src/ui/strings/editor.ts` and editor-only icons to `src/ui/icons/editorIcons.ts`.

## Exact next steps

1. Train 9 (`Kav1n/train-9-stage`, worktree `train9`, port 5941): B3x (re-check 2 PASS `b5858a6`, staged), B13 (re-check
   PASS `dbca804`, staged), B10 and B7 (building, then gemini-4-neon reviews), B11v (fix round 1, then a gemini-4-neon
   re-check) and the U2 focus re-fix (staged, see the table) → one full CI → feature-complete (target Dec 9 evening
   UTC). Train 9 is based on `2dccf0c`, which carries U2 round 1 (`4ee42af`, blocker U1 in
   `docs/notes/train8-fixes-review.md`), so the re-fix, now staged, rides that CI. Kavin's quality checks: the U2 focus
   fix passed (gemini-4-neon, `9dad891`); the B8 audio UI check (claude-opus-5-5 `ctx_03fc421222ec`, due about 23:00)
   is running, and its fixes, if any, ride train 9.
2. Then wave 4: D4a–D4d with Q1, Q3 and S1; then Q2, V1 Phase B and H1. B3e (5901) started early on train 9 (`3e76e6a`,
   see the table): it joins train 9 if its review passes before that CI, otherwise it merges after.
3. R7 picks: the C2, C8, C4, C3 and C6 specs are drafted (`Kav-1n/draft-c2-c8-c4`, `Kav-1n/draft-c3-c6`); their rulings,
   models (owner UI rule) and the ADR-0002, ADR-0003 §3, ADR-0006 and PRD amendments reach main from
   `Kav-1n/cpicks-docs`. C6a (codec flag bits 7 filled and 8 dotted, no version bump; claude-opus-5-5
   `ctx_5265d25e17a8`, port 5937, gemini-4-carbon review) builds now and must merge before H1's first iPad build. After
   feature-complete: C2, C8, C4, then C3 with C6.

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: SP1b (iPad Safari and the Home Screen app) needs his iPad later. Still needed from Kavin: H1's
  HTTPS origin added to the client, and the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
