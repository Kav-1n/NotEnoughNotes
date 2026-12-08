# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-17 (merge train
7: G1 glyphs, U2 preset slots, 2026-12-08) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed
to `origin`) · **Target:** feature-complete ≈ 2026-12-09 evening, tested PWA ≈ 2026-12-10 midday (± 1 day each)

## Server state (2026-12-08 ≈ 18:40 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`) with B9-fix3 (`d063374`, CP-8),
  B9i (`37f14da`), OB3b (`1151d02`), B9b (`4c23e46`, CP-9), B1b-fix Stage B (`66ef1c6`, CP-10), B1p (`eaff126`,
  CP-11), B5 (`8c0a706`, CP-12), B3s and B3 (merge train 1 `1b34f28`, CP-13), P1 stage 1 and slice A, B3-fix3 and
  B3-fix4, the B3s lasso-options E2E and T1 (merge trains 2 and 3 `a626251`, CP-14), B14p (merge train 4 `03e8e0e`,
  CP-15), B4, B6, P1 slice B and B12 (merge trains 5 and 6 `4447ad2`, CP-16), G1, U2 and B12's lift of B14p's four
  `test.fixme` E2E cases (merge train 7 `c2946d0`, CP-17), `d6c083e` (property-test timeouts under load) and `9d186bd`
  (node Vitest files isolated). Research R7 merged (`82857c2`).
- **Sync train** (`Kav1n/sync-train-stage` at `41a339c`, worktree `train3`, port 5931): train 7, B11 (re-check PASS
  `178a477`) and B11w with the integration commit `f499b87`, the E4 fix `6140d6f`, the cover fix `48de910`, its
  gemini-4-carbon review PASS (`7d6737f`), the editor-chunk fix `49b733e` and the 90-minute E2E timeout `41a339c`.
  Full CI ticket 162 running since 17:17 UTC; LIB-4 fails there on WebKit (a Trash purge race, fix in progress), so
  it lands as train 8 (`Kav1n/train-8-stage`, worktree `train`, port 5926) with the fix, B8 and the U2 focus fix.
  B11v follows in a later train.
- **Queue policy (13:10, load 25–45 on 8 vCPU):** merge trains are the only full CIs. Feature workers run light
  checks and small targeted heavy runs (coverage of a few directories, a short multi-spec E2E) through
  `scripts/ci-slot.sh`; a train is every feature's merge CI.
- **Bundle:** the library entry is 184.6 KB gz on the integration branch after train 7 (budget 200; editor chunk
  163.1 KB). Still to come: B8 +1.0, B13 about +1.0 and B11w +1.9 KB, then B10, B7 and B11v.
- **Google Drive:** B11 (sync core; re-check PASS `178a477`) and B11w (sign-in, wiring, UI; re-check PASS `a0c4ece`)
  form the sync train; B11v (versions) is building and follows in a later train. Kavin's OAuth web client exists
  (External, Testing, origin `http://localhost:5878`); the client id stays out of git. SP1a passed on Kavin's laptop
  (06:04 UTC); the secretless PKCE exchange fails, so ADR-0004 §13.1 (token response plus `prompt=none` renewal)
  stays (amendment in §13.3).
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
| B3x Pencil, Study Tape, Zoom Box | gemini-4-neon `ctx_5fc1d472f8dd` (fix rounds `ctx_61ba4ca88515`, `ctx_69e4001f3561`); re-check claude-opus-5-5 `ctx_30066e2867e9` | `b3x-ink-extras` / 5887 (re-check 5922) | fix round done (`36c2b75`, merges train 6) → re-check FIX NEEDED (`aa68276`: 0 blockers, 1 major, test-only; 5 minors, 8 nits) → fix round 2 (`reviews/B3x-fix2.md`: ruling 9's E2E bullets, the overview reset m1, shield tests m3; merges the sync train) → verification → train 9 → B3e |
| B13 Settings, onboarding, Welcome, themes | gemini-4-neon `ctx_9e50d0dc4e16` (fix round `ctx_3fdb6bdb30ca`); re-check claude-opus-5-5 `ctx_8f5d48ae7ce5` | `b13-settings` / 5892 (re-check 5924) | fix round done (`066f22d`: 26 rulings, merges integration `4447ad2`; library initial JS +2.31 KB gz over D `bce4abe` after every ruling-19 lever, 0.97 KB of it barrel hoisting outside B13) → re-check → train 9 |
| B8 audio | gemini-4-carbon `ctx_d30f596e32a2` (fix round `ctx_35db91034c1c`); re-check claude-sonnet-5-5 `ctx_0e3e09b53124` | `b8-audio` / 5890 | built (`0d2e0e4`); review FIX NEEDED (`3fa6f8c`: 2 majors, 5 minors) → fix round done (`b625b00`, merges integration `4447ad2`) → re-check PASS (`ca47841`: 0 blockers, 0 majors, 1 minor, 2 nits) → sync-train merge and `requestBlob` wiring (`ctx_1e482e00dd91`, `1717528`) → train 8 |
| B11 sync core | claude-opus-5-5 `ctx_f577cf05b2cc`; re-check gemini-4-carbon `ctx_4df8fb38c240` | `b11-drive-sync` / 5874 (re-check 5927) | fix round done (`8a3dd30`, code `e873330`); re-check PASS (`178a477`: 0 blockers, 0 majors, 3 minors, 2 nits); staged in the sync train (`train3`) |
| B11w sync UI | claude-opus-5-5 `ctx_7262fd746ec7`; re-check gemini-4-neon `ctx_9e5646368484` | `b11w-sync-ui` / 5878 | re-check PASS (`a0c4ece`); staged in the sync train with B11 (`f499b87`, worktree `train3`); E4 fix `6140d6f` (claude-opus-5-5 `ctx_b52bcd99bf1b`); cover fix `48de910` and gemini-4-carbon review PASS `7d6737f` → full CI ticket 162 (stacked on train 7) |
| B11v versions | claude-opus-5-5 `ctx_fa892e01d806`; review gemini-4-carbon | `b11v-versions` / 5894 | building (`efd4871`) → review → a later train, after the sync train |
| B10 search | claude-opus-5-5 `ctx_c2927fb0e25a`; review gemini-4-neon | `b10-search` / 5891 | building (`93d0898`) |
| B7 PDF | claude-opus-5-5 `ctx_c2eccec4c7df`; review gemini-4-neon | `b7-pdf` / 5889 | building (`149c7fa`) |
| C2, C8, C4 spec drafts (R7 picks) | gemini-4-argon `ctx_0aa279c8a81d` | `draft-c2-c8-c4` (builds later on 5933–5935) | drafted (`c694acc`, `ff4bc59`, `0d2ac01` on `Kav-1n/draft-c2-c8-c4`) → coordinator rulings |
| Train 8 fixes: LIB-4 Trash purge race; U2 focus hand-off | claude-opus-5-5 `ctx_91b4b58c909f`; claude-sonnet-5-5 `ctx_43de016b4b81`; then one Gemini review | `synctrain-lib4` / 5938; `u2-focusfix` / 5939 | fixing → review → train 8 |
| C3, C6 spec drafts and one ADR-0003 §3 codec amendment | claude-opus-5-5 `ctx_f38145acb15a` | `draft-c3-c6` (builds later on 5936–5937) | drafting, due Dec 9 midday → coordinator rulings |

- **Specs ruled, waiting on dependencies:** B3e (after B3x; port 5901) and wave 4 (Q1, Q3, S1, Q2, V1, H1; ports
  5895–5900). Models, reviewers and ports in `docs/TASKS.md`.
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

1. Train 8 (`Kav1n/train-8-stage`, worktree `train`, port 5926): the sync train (`41a339c`: train 7, B11 and B11w,
   the P1 repoints, B6's `requestBlob` wiring, the E4 and cover fixes, review PASS `7d6737f`; CI ticket 162), the
   LIB-4 Trash purge race fix (claude-opus-5-5 `ctx_91b4b58c909f`, then a Gemini review), B8 (re-check PASS
   `ca47841`, `requestBlob` wiring `44057f4`) and the U2 focus hand-off fix (claude-sonnet-5-5 `ctx_43de016b4b81`)
   → one full CI → merge with the ADR-0004 §6, §6.1, §9, §10 and §13 amendments.
2. B3x: re-check FIX NEEDED (`aa68276`: 1 major, test-only: ruling 9's E2E bullets) → fix round 2 (gemini-4-neon
   `ctx_69e4001f3561`, rulings `reviews/B3x-fix2.md`) → claude-opus-5-5 verification → train 9 → B3e (5901). B13:
   fix round done (`066f22d`) → claude-opus-5-5 re-check `ctx_8f5d48ae7ce5` → train 9.
3. B10 and B7 (gemini-4-neon reviews) and B11v (gemini-4-carbon review) → train 9 → feature-complete.
4. After feature-complete: D4a–D4d with Q1, Q3 and S1; then Q2, V1 Phase B and H1; then the R7 picks C2, C8, C4,
   then C3 with C6 (both need an ADR-0003 §3 amendment). Their specs are drafted from the evening of Dec 8.

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: SP1b (iPad Safari and the Home Screen app) needs his iPad later. Still needed from Kavin: H1's
  HTTPS origin added to the client, and the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
