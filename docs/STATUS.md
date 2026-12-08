# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-13 (B3s and B3
merged by merge train 1, 2026-12-08) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed
to `origin`) · **Target:** feature-complete ≈ 2026-12-09 evening, tested PWA ≈ 2026-12-10 midday (± 1 day each)

## Server state (2026-12-08 ≈ 13:55 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`) with B9-fix3 (`d063374`, CP-8),
  B9i (`37f14da`), OB3b (`1151d02`), B9b (`4c23e46`, CP-9), B1b-fix Stage B (`66ef1c6`, CP-10), B1p (`eaff126`,
  CP-11), B5 (`8c0a706`, CP-12), B3s and B3 (merge train 1 `1b34f28`, CP-13), `d6c083e`
  (property-test timeouts under load) and `9d186bd` (node Vitest files isolated). Research R7 merged (`82857c2`).
- **Merge train 3** (`Kav1n/train-3` at `9a66952`, worktree `train3`, port 5916; it contains train 2, whose ticket 123
  failed on WebKit load flakes): P1 stage 1 and slice A (library entry 193.9 → 188.0 KB), B3-fix3 and B3-fix4, the
  B3s lasso-options E2E, T1 E2E load hardening (review PASS `c42c8d2`), the 60 min Playwright `globalTimeout` and a
  15 s web-first `expect`. Full CI ticket 132 running (stages 1–6 passed, E2E at 13:42).
- **Merge train 4** (`Kav1n/train-4` from `9a66952`, worktree `train4`, port 5923, CI ticket 140 in line) takes
  whichever of B14p, U2, B4, B6, B12's fix and G1 are ready before its slot.
- **Queue policy (13:10, load 25–45 on 8 vCPU):** merge trains are the only full CIs. Feature workers run light
  checks and small targeted heavy runs (coverage of a few directories, a short multi-spec E2E) through
  `scripts/ci-slot.sh`; a train is every feature's merge CI.
- **Bundle:** the library entry is 188.0 KB gz on `9a66952` (budget 200). The next branches add about 7 KB and B13,
  the sync train, B10 and B7 would cross 200 KB, so P1 slice B (rulings `cdb84fb`) takes at least 8 KB out first.
- **Google Drive:** B11 (sync core) fix round on 17 rulings (seed loop in ticket 135), B11w (sign-in, wiring, UI)
  last fix round, B11v (versions) building; the three merge as one sync train. Kavin's OAuth web client exists
  (External, Testing, origin `http://localhost:5878`); the client id stays out of git. SP1a passed on Kavin's laptop
  (06:04 UTC); the secretless PKCE exchange fails, so ADR-0004 §13.1 (token response plus `prompt=none` renewal)
  stays (amendment in §13.3).
- **Owner picks (2026-12-08):** UI direction 3 (Tldraw Ink) with the lavender accent, applied after feature-complete
  and before V1 Phase B (D4a–D4d, specs `a420001`, rulings `0baf023`). R7: laser pointer and presentation mode as B14p
  before Dec 9; selection export, tool lock and Option-drag duplicate, alignment guides, ink-native arrows and shape
  fill with dashed strokes after feature-complete, in that order. No importers beyond PDF (B7) and images (IMG-1), no
  page rotation. The eraser's *Return to previous tool* is on by default.
- **Owner rules (2026-12-08):** UI design work uses gemini-4-neon and claude-opus-5-5 together, one authoring and the
  other reviewing (`MODEL_ROUTING.md`). Every icon or glyph we draw follows `iconography.md` §0, and Kavin sees a
  real-size sheet before it merges.
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| B12 gestures | claude-opus-5-5 `ctx_220729017b32`; re-check gemini-4-carbon `ctx_1d215f12fe7f` | `b12-gestures` / 5883 | built (`0c1d1e7`); review FIX NEEDED (2 majors: palm-shield grazing group, cancel replay; `reviews/B12-fix.md`); fix round → re-check → train |
| B3x Pencil, Study Tape, Zoom Box | gemini-4-neon `ctx_5fc1d472f8dd`; review claude-opus-5-5 `ctx_e002a2fac53b` | `b3x-ink-extras` / 5887 (review 5922) | built (`4b29836`); review running → fix round (merges B12's fix head) → train → B3e |
| B13 Settings, onboarding, Welcome, themes | gemini-4-neon `ctx_9e50d0dc4e16`; review claude-opus-5-5 `ctx_cb1c708f1bcc` | `b13-settings` / 5892 (review 5924) | built (`af5853e`); review running; merges after B4, B11w and B12's fix |
| B14p presentation and laser | gemini-4-neon `ctx_63bc376a963f`; review claude-opus-5-5 `ctx_543fc5c1ce22` | `b14p-laser` / 5904 (review 5919) | fix round done (`d3382b6`); confirmation running → train 4 |
| U2 preset slots | gemini-4-neon `ctx_eaefbe249168`; re-check claude-opus-5-5 `ctx_74161c0835be` | `u2-presets` / 5908 | last round done (`c68444f`); re-check 2 running; Kavin's sheet (Elilarasi item 8) → train 4 |
| B4 pages | gemini-4-neon `ctx_3ed6be16ed66`; re-check claude-opus-5-5 `ctx_1124c71b7571` | `b4-pages` / 5884 | last round B4-fix2 (`e5ef1e7`); targeted E2E ticket 136 → re-check 2 → train 4 |
| B6 images | claude-sonnet-5-5 `ctx_6172f13a271b`; re-check gemini-4-carbon `ctx_c0e35918a216` | `b6-images` / 5888 | fix round (2 blockers, 7 majors; `reviews/B6-fix.md`); coverage ticket 138 → re-check → train |
| B8 audio | gemini-4-carbon `ctx_d30f596e32a2`; review claude-sonnet-5-5 | `b8-audio` / 5890 | building; coverage ticket 139 |
| B11 sync core | claude-opus-5-5 `ctx_f577cf05b2cc`; re-check gemini-4-carbon `ctx_987f3b647845` | `b11-drive-sync` / 5874 | fix round (17 rulings); seed loop ticket 135 → re-check (with ruling 17) → sync train |
| B11w sync UI | claude-opus-5-5 `ctx_7262fd746ec7`; re-check gemini-4-neon `ctx_7a0ddd18b785` | `b11w-sync-ui` / 5878 | last round B11w-fix (`53a9f56` and on) → re-check → sync train after B11 |
| B11v versions | claude-opus-5-5 `ctx_fa892e01d806`; review gemini-4-carbon | `b11v-versions` / 5894 | building (`bbc07a1`) → review → sync train |
| B10 search | claude-opus-5-5 `ctx_c2927fb0e25a`; review gemini-4-neon | `b10-search` / 5891 | building (`93d0898`) |
| B7 PDF | claude-opus-5-5 `ctx_c2eccec4c7df`; review gemini-4-neon | `b7-pdf` / 5889 | building (`149c7fa`) |
| P1 slice B | claude-sonnet-5-5 `ctx_5478fabc285d`; review gemini-4-carbon | `p1-headroom` / 5893 | at least 8 KB off the library entry (rulings `cdb84fb`), due ≈ 17:00 |
| G1 glyphs | gemini-4-neon `ctx_5c505686fab4`; re-check claude-opus-5-5 | `g1-glyphs` / 5907 | re-check 2 PASS (`7863e40`); Kavin's sheet (Elilarasi item 2) → ruling 9 wiring → train |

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

1. Train 3 (ticket 132) → merge, CP-14, `KNOWN_ISSUES.md`, the T1 review notes (`c42c8d2`) as docs; every branch
   merges the integration branch.
2. Train 4 (ticket 140): B14p after its confirmation, U2 after re-check 2 and Kavin's answers (item 8), B4 after
   re-check 2, B6 after its re-check, B12's fix after its re-check, G1 after Kavin (item 2).
3. P1 slice B → gemini-4-carbon review → the next train, before B13, the sync train, B10 and B7 merge.
4. B12's fix → B3x and B13 fix rounds merge it → a train → B3e (5901).
5. Sync train: B11 (re-check with ruling 17; ADR-0004 §6, §6.1, §9, §10 amendments), B11w (re-check), B11v (review).
6. B10, B7 and B8 finish → reviews (gemini-4-neon, gemini-4-neon, claude-sonnet-5-5) → trains → feature-complete.
7. After feature-complete: D4a–D4d with Q1, Q3 and S1; then Q2, V1 Phase B and H1; then the R7 picks C2, C8, C4,
   then C3 with C6 (both need an ADR-0003 §3 amendment). Their specs are drafted from the evening of Dec 8.

## Blockers / questions for the user (ask only when work reaches them)

- G1 glyphs (Elilarasi item 2) and U2 preset slots (item 8): Kavin's answers on the real-size sheets.
- Google Drive OAuth: SP1b (iPad Safari and the Home Screen app) needs his iPad later. Still needed from Kavin: H1's
  HTTPS origin added to the client, and the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
