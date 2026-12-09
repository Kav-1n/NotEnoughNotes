# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, feature-complete (CP-19), on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity
claude-opus-5-5 (Orca dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-19 (merge
train 9, Phase 4 feature-complete, 2026-12-09) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) ·
**Target:** tested PWA ≈ 2026-12-10 midday (± 1 day)

## Server state (2026-12-09 ≈ 06:19 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`) with B9-fix3 (`d063374`, CP-8), B9i
  (`37f14da`), OB3b (`1151d02`), B9b (`4c23e46`, CP-9), B1b-fix Stage B (`66ef1c6`, CP-10), B1p (`eaff126`, CP-11), B5
  (`8c0a706`, CP-12), B3s and B3 (merge train 1 `1b34f28`, CP-13), P1 stage 1 and slice A, B3-fix3 and B3-fix4, the B3s
  lasso-options E2E and T1 (merge trains 2 and 3 `a626251`, CP-14), B14p (merge train 4 `03e8e0e`, CP-15), B4, B6, P1
  slice B and B12 (merge trains 5 and 6 `4447ad2`, CP-16), G1, U2 and B12's lift of B14p's four `test.fixme` E2E cases
  (merge train 7 `c2946d0`, CP-17), B11, B11w, B8, the LIB-4 purge fix (merge train 8 `0eed99d`, CP-18), B3x, B13, B11v,
  C6a, the U2 focus re-fix, B3e, B10, B7, the B8 audio UI fixes (merge train 9 `3e87139`, CP-19) with five E2E test
  fixes from its final CI (`f50f847` and `ad1a7a1` and `968a877`), `d6c083e` (property-test timeouts under load) and
  `9d186bd` (node Vitest files isolated). Research R7 merged (`82857c2`).
- **Queue policy (2026-12-09; 16 vCPU since the 04:05 UTC restart, 8 before; fitnessAppAttempt usually holds one of the
  two heavy slots):** merge trains are the only full CIs (all 8 Playwright projects). A task's pre-review gate is one
  queued run of the CI stages without E2E (format, lint, typecheck, tokens, coverage, build with the dist and bundle
  checks, deps, audit) plus its own E2E specs on the three full-suite projects (`webkit-landscape`, `webkit-portrait`,
  `chromium-landscape`: two B3e tests that assumed landscape first failed in train 9's final CI); D4a, D4b and D4c add
  the whole `chromium-landscape` project. Light checks while building (`scripts/check-changed.sh`); after a review's fix
  round, targeted checks only.
- **Bundle:** the library entry is 192.7 KB gz on the integration branch after train 9 (`3e87139`; budget 200; editor
  chunk 223.3 KB, budget 250; after train 8: 186.5 and 166.6).
- **Google Drive:** B11 (sync core) and B11w (sign-in, wiring, UI) merged with train 8 (`0eed99d`, CP-18), B11v (version
  history and library backup) with train 9 (`3e87139`, CP-19); B7 adds R8's PDF backups to B11w's sync (during a Drive
  Reconnect they save on the device) and the SYNC-3 E2E check. Kavin's OAuth web client exists (External, Testing,
  origin `http://localhost:5878`); the client id stays out of git. SP1a passed on Kavin's laptop (06:04 UTC); the
  secretless PKCE exchange fails, so ADR-0004 §13.1 (token response plus `prompt=none` renewal) stays (amendment in
  §13.3).
- **Owner picks (2026-12-08):** UI direction 3 (Tldraw Ink) with the lavender accent, applied after feature-complete
  and before V1 Phase B (D4a–D4d, specs `a420001`, rulings `0baf023`). R7: laser pointer and presentation mode as B14p
  before Dec 9; selection export, tool lock and Option-drag duplicate, alignment guides, ink-native arrows and shape
  fill with dashed strokes after feature-complete, in that order. No importers beyond PDF (B7) and images (IMG-1), no
  page rotation. The eraser's *Return to previous tool* is on by default. G1 icons approved (15:06 UTC): Apple Pencil
  only uses Lucide `pointer-off`, Ballpoint gets the new glyph, Fineliner `pen`, Graphite Pencil `pencil-line`, Focus
  mode `maximize` to enter and `minimize` on the exit puck. U2 presets approved (15:19 UTC) with the highlighter add
  label and the add row first in More. B8 audio check (22:00 UTC): a one-time notice after a reload or crash
  mid-recording (Resume recording, Dismiss), and the Recordings pill ships now, not in V1, in the recording pill's
  place above the page pill (B8 spec amendment). PDF export and handwriting picks (2026-12-09 00:08 UTC): 1A, after
  CP-19 a follow-up (B7f) writes the constant-width pens as stroked centrelines and simplifies outlines more
  (RDP ε 0.15 → 0.3 pt), then the PRD §5.8 PDF-2 budget is set to the measured sizes; 2A, the pencil exports as a
  solid soft stroke by default (grain later, no UI); 3A, keep TrOCR, record the IAM licence question and decide
  before any public release using Q1's comparison. Recorded in the PRD and ADR-0005 (`a9ceae6`), where the
  handwriting download is now 83 MB.
- **Owner rules (2026-12-08):** anything UI related (design, front-end work, UI fix rounds, UI reviews) uses only
  claude-opus-5-5 or gemini-4-neon, one family authoring and the other reviewing; gemini-4-carbon may also do UI
  design, paired with claude-opus-5-5 (20:51 and 21:13 UTC, `MODEL_ROUTING.md`). Every icon or glyph we draw follows
  `iconography.md` §0, and Kavin sees a real-size sheet before it merges.
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| D4a tokens, Inter, design docs (early start) | gemini-4-neon `ctx_c89122652fc9` (fix round `ctx_d83b82fc176a`, follow-up `ctx_f712f8e00f1e`); review claude-opus-5-5 `ctx_2d36eb387a5e` (re-check `ctx_8f29d1f20161`) | `d4a-tokens` / 5910 | started 23:10 on train 9 (`63cc156`) → built (`28801fe`) → review FIX NEEDED (`80617fe`: 0 blockers, 1 major (two E2E specs that D4a breaks, neither updated nor listed), 6 minors, 4 nits) → fix round 1 done (`5b28d67`) → re-check 1 PASS (`83533b2`: 0 blockers, 0 majors, 0 minors, 1 nit) → follow-up on the CP-19 tree (merges `3e87139`; the CSS variable lists, the frozen fixture, the chrome assertions the merge breaks, the before set re-taken on the CP-19 tree, one queued gate run (ticket 5 on `d7ba0fc`: the 11 stages before E2E green, 312 of 316 `chromium-landscape` tests; one D4a fault fixed in `a49d1ef`, one B10 locator bug to fix, two load flakes), then the CP-19 main merged and the changed specs alone on the 3 full-suite projects; due about 09:30) → claude-opus-5-5 re-check → train 10; D4b and D4c start from its head |
| Q3 fault-injection audit (early start) | gemini-4-hydrogen `ctx_3e0f9f45608e`; review claude-opus-5-5 `ctx_b78e8b96f759`; fix round 1 claude-opus-5-5 `ctx_95d160c836ff` (after the VM restart `ctx_d68c449e8f51`); re-check gemini-4-neon `ctx_50607c841751` | `q3-faults` / 5897 | started on train 9 (`5e0bc0d`) → built early (`82d0997`: the D1–D11 and S1–S10 suites, audio and backup interruption, `e2e/q3-faults.spec.ts`, the R2 orphan-page repair sweep; the author reported the 1,000-run gate passed) → claude-opus-5-5 review `ctx_b78e8b96f759` FIX NEEDED (`664271c`: 1 blocker (the E2E suite loaded 0 tests), 11 majors (among them a recovery-copy loop that resurrects purged pages, checks that pass with the invariant broken, and gate metrics hard-coded from an old run), 3 minors) → out of train 9 → fix round 1 by the reviewer, claude-opus-5-5 `ctx_95d160c836ff`, resumed as `ctx_d68c449e8f51` after the VM restart (done at `a0fb8bf`: every review issue fixed or verified; also fixes two base D8 losses, review issue 3 and Q3-F4, ruled 00:27; Q3-F5 stays open with two `it.fails` tests, ruling option 2; its `test:faults` gate lost 0 of 9,608 strokes in 1,000 S10 and 1,000 D6 runs, and its E2E spec passed 6/6 on the three full-suite projects) → gemini-4-neon re-check 1 `ctx_50607c841751` PASS (`e6bee1e`: 0 new issues, all 15 fixed, 14 mutations red) → train 10; the B10, B7 and B3e cases follow on the CP-19 tree |
| B7f PDF export size (owner decision 1A) | claude-opus-5-5 `ctx_6d2f76ad710f` (B7's fix-round worker `ctx_82318feda40d`, handed off); review gemini-4-neon | `b7-pdf` (branch `Kav-1n/b7f-pdf-size`) / 5944 | started about 03:25 on the CP-19 candidate (`3e87139`): the constant-width pens as stroked centrelines, RDP ε 0.15 → 0.3 pt, measured (due about 09:00) → gemini-4-neon review → the PRD §5.8 PDF-2 budget set to the measured sizes → train 10 |
| Q1 ink latency and frame-time benchmarks, HUD | claude-opus-5-5 `ctx_611afd8bbaeb`; review gemini-4-neon (owner UI rule: the HUD is UI) | `q1-perf` / 5895 | started about 03:20 on the CP-19 candidate (`3e87139`; due about 13:00) → gemini-4-neon review → train 11 |
| S1 security review | claude-opus-5-5 `ctx_7c6217e1eb0b`; review gemini-4-carbon, and gemini-4-neon checks any UI change (owner UI rule) | `s1-security` / 5898 | started about 03:20 on the CP-19 candidate (`3e87139`; due about 12:00) → gemini-4-carbon review → train 11 |
| T9a triage of train 9 CI failure #350 | claude-opus-5-5 `ctx_ca595e14842d`; a product fix gets a Gemini review (other family), UI copy changes need Kavin | `t9a-anothertab` / 5946 | started 05:25 on the CP-19 candidate (`3e87139`): `e2e/b11w-sync-status.spec.ts:350` timed out once on `webkit-portrait` because the "updated in another tab" banner blocked the device page's sync-chip click for 12 min; phase 1 is evidence, cause and a fix proposal (due about 08:00) → coordinator ruling → any fix in train 10 |

- **Specs ruled, waiting on dependencies:** wave 4's Q2, V1 and H1 (ports 5896, 5899 and 5900), D4b and D4c (after the
  D4a follow-up; ports 5911 and 5912) and D4d. B7f, Q1 and S1 run (table above); Q3 started early. Models, reviewers and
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
- Disk (standing rule, owner 2026-12-09 01:14 UTC: storage decisions are Elilarasi's; full text in `AGENTS.md`): workers
  delete only their own `/tmp` copies; the coordinator deletes regenerable output (`node_modules`, `dist`, `dist-e2e`,
  `coverage`, `test-results`, caches) in workspaces whose task merged, and `/tmp` copies of merged work, after checking
  each is merged, idle and unused by any CI ticket, queued run or live worker, and reports the space freed (Kavin's
  one-off OK of 2026-12-09 00:09 UTC freed 2.47 GB in 11 merged, idle workspaces); worktrees, branches, unmerged work
  and unseen `.shots` stay, and anything else needs Elilarasi's OK. Check `df -h /` before each new workspace; under
  10 GB free start no new workspace, install or heavy run; push with `git push --no-verify origin <branch>`; never
  delete branches or force-push the feature branch.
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

1. D4a: its follow-up on the CP-19 tree runs (gemini-4-neon `ctx_f712f8e00f1e`, `d4a-tokens`, port 5910; due about
   09:30). Its queued gate (ticket 5 on `d7ba0fc`) passed the 11 stages before E2E and 312 of 316 `chromium-landscape`
   tests (one D4a fault, fixed in `a49d1ef`; one B10 locator bug it fixes; two load flakes). Next: merge the CP-19
   main and run the changed specs alone on the 3 full-suite projects → claude-opus-5-5 re-check (`ctx_8f29d1f20161`)
   → train 10. D4b and D4c (gemini-4-neon builds, claude-opus-5-5 reviews, in parallel; ports 5911 and 5912) start
   from its head.
2. B7f (owner decision 1A) runs (claude-opus-5-5 `ctx_6d2f76ad710f`, worktree `b7-pdf`, branch `Kav-1n/b7f-pdf-size`,
   port 5944; due about 09:00): the constant-width pens as stroked centrelines and outlines simplified more (RDP
   ε 0.15 → 0.3 pt), measured → gemini-4-neon review → the coordinator sets the PRD §5.8 PDF-2 budget to the measured
   sizes → train 10.
3. Wave 4 runs on the CP-19 candidate (`3e87139`): Q1 (claude-opus-5-5 `ctx_611afd8bbaeb`, reviewer gemini-4-neon, port
   5895; due about 13:00) and S1 (claude-opus-5-5 `ctx_7c6217e1eb0b`, reviewer gemini-4-carbon and a gemini-4-neon check
   of any UI change, port 5898; due about 12:00).
4. T9a (claude-opus-5-5 `ctx_ca595e14842d`, worktree `t9a-anothertab`, port 5946; phase 1 due about 08:00): why the
   "updated in another tab" banner showed on the device page in train 9's final CI (#350, `webkit-portrait`); then the
   coordinator rules on a fix for train 10, reviewed by a Gemini model.
5. Train 10 (states in the table above): Q3 (claude-opus-5-5 fix round 1 `ctx_d68c449e8f51`, then its gemini-4-neon
   re-check), the D4a follow-up, B7f and any T9a fix; one full CI, then merge. It may also take small follow-ups: B11w
   disabling "Export PDF backups" during a Drive Reconnect, one `createLateRequestBlob` shared by B8 and B11w, the
   colour square's undefined `--surface-canvas` token, a landmark for the toast host (B13's tips now raise axe `region`
   in unrelated tests), and review leftovers from `docs/KNOWN_ISSUES.md` (B3e RC4-1, RC4-3 and RC3-3; B8 Ru3).
6. Train 11: Q1, S1, D4b and D4c. Then D4d, Q2, V1 Phase B and H1.
7. Then the R7 picks: C2, C8, C4, then C3 with C6 (specs, rulings and models on main since `c2d9813`; C6a, the codec
   flag bits C6 needs, merged with train 9).

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: SP1b (iPad Safari and the Home Screen app) needs his iPad later. Still needed from Kavin: H1's
  HTTPS origin added to the client, and the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
