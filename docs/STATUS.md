# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-18 (merge train
8: B11 and B11w Drive sync, B8 audio, 2026-12-08) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed
to `origin`) · **Target:** feature-complete ≈ 2026-12-09 evening, tested PWA ≈ 2026-12-10 midday (± 1 day each)

## Paused for the VM shutdown (2026-12-09 ≈ 03:50 UTC) — resume list

Kavin is shutting the server VM down (relayed by Elilarasi at 03:45 UTC): every task committed its work and paused.
**Do not resume until Kavin says so (through Elilarasi).** Each live task's branch was pushed to `origin` as a backup
(plain push) at the head below. Each worker's note in `docs/notes/` ends with a "Wind-down state" section.
Screenshots stay in the gitignored `.shots/` folders on the VM disk. Nothing below is merged into this branch yet.

| Task | Model, dispatch | Worktree / branch | Head at pause | Step | First after restart |
|---|---|---|---|---|---|
| Train 9 → CP-19 | coordinator | `train9` / `Kav1n/train-9-stage`; candidate `Kav1n/cp19-candidate` | `50038de`; candidate `3e87139` | final full CI (queue ticket 239, port 5941, from 03:19) cut off in `test:coverage` | requeue the final CI on `50038de` (below) |
| Q1 perf HUD and bench | claude-opus-5-5 `ctx_cd72695fb4f8` | `q1-perf` / `Kav-1n/q1-perf` (base `3e87139`) | `a0761e8` (WIP) | HUD core half written (diagnostics rewrite, `diagnostics.prediction`, perf projects behind `NEN_PERF=1`); does not typecheck yet; scope answered 03:45 (trace ring, `engine.ts` wiring, HUD keys in an `editor.ts` Q1 region) | re-open by handoff: resume from its note's wind-down state; then gemini-4-neon review |
| S1 security review | claude-opus-5-5 `ctx_f0efebea17cd` | `s1-security` / `Kav-1n/s1-security` (base `3e87139`) | `1068e9a` (WIP) | step 2 of 8 done (COOP header, `check:dist` S1 gates, 38 tests pass); next the `check-deps` licence parity; `dist/` stale | re-open by handoff; then gemini-4-carbon review and a gemini-4-neon UI check |
| B7f PDF size | claude-opus-5-5 `ctx_cc97809c9af6` | `b7-pdf` / `Kav-1n/b7f-pdf-size` (base `3e87139`; `Kav-1n/b7-pdf` stays `412baa3`) | `53cce83` (WIP) | step 3 of 9: centreline export, `OUTLINE_EPSILON_PT` 0.3 and the parity metric written, not yet tested | re-open by handoff; then gemini-4-neon review; the coordinator then amends PRD §5.8 PDF-2 |
| D4a follow-up | gemini-4-neon `ctx_6a92632d1885` | `d4a-tokens` / `Kav-1n/d4a-tokens` | `d7ba0fc` | steps 1–6 done; the queued gate (step 7; queue ticket 241 was waiting) and the note (step 8) left | re-open by handoff; then claude-opus-5-5 re-check `ctx_8f29d1f20161`; then D4b and D4c start from its head |
| Q3 fix round 1 | claude-opus-5-5 `ctx_95d160c836ff` | `q3-faults` / `Kav-1n/q3-faults` | `5430a70` (WIP) | issues 1–7 and 9–15 fixed with mutation proof; issue 8 half done (WebKit runs, two mutations); the `test:faults` gate (ticket 240 was waiting) and the note left | re-open by handoff; then gemini-4-neon re-check; train 10 |

Idle, nothing to do: `Kav-1n/b10-search` `896c898`, `Kav-1n/b7-pdf` `412baa3`, `Kav-1n/b3e-elements` `f14cafa`,
`Kav-1n/b8-uifix` `351ffc0` and `Kav-1n/b7-int` `82e617b` (all merged in train 9 except their review notes).

After Kavin's go, in order:
1. `df -h /` (at least 10 GB free) and `git worktree prune` (`/tmp` may be empty after the reboot). The coordinator's
   drafts (D4b and D4c briefs, hand-offs, `make-candidate.sh`) are backed up in its scratch folder
   `~/.gemini/antigravity-cli/brain/d4b39bf1-080e-441f-a295-8f5722781a55/scratch/tmp-backup-0350/`.
2. Requeue train 9's final CI in `train9` at `50038de`:
   `scripts/ci-slot.sh -F -p 5941 -r "$PWD" -c 'git log --oneline -1; timeout 25200 npm run ci'`.
3. Re-open the five paused workers above by handoff (each reopens under a new dispatch), one at a time, watching
   the load.
4. On a green CI: this pause commit moved the integration branch, so re-make the candidate (merge of the new head
   and `50038de`; its non-docs diff against `50038de` stays empty, so the CI result holds), fast-forward to it, record
   CP-19 (restore this file's pre-pause text first: `git show 089574c:docs/STATUS.md`) and push. Tell Q1, S1, B7f
   and D4a what to merge.

## Server state (2026-12-09 ≈ 00:55 UTC)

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
  chunk 166.6 KB). Train 9 (`3c97491`: B3x, B13, B11v, the U2 re-fix, C6a) is at 189.5 KB (editor 183.7 KB).
  Still to come: B3e (190.5 KB, editor 187.0 KB on its branch), the B8 UI fixes (189.6 KB, editor 186.5 KB on their
  branch), then B10 (+0.8 KB initial JS) and B7 (190.5 KB, editor 203.1 KB on `b7-int`; editor budget 250).
- **Google Drive:** B11 (sync core) and B11w (sign-in, wiring, UI) merged with train 8 (`0eed99d`, CP-18); B11v
  (versions) passed its re-check (`96f79b3`) and is staged in train 9 (`f4b7b4f`). Kavin's OAuth web client exists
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
| B3x Pencil, Study Tape, Zoom Box | gemini-4-neon `ctx_5fc1d472f8dd` (fix rounds `ctx_61ba4ca88515`, `ctx_69e4001f3561`); re-check claude-opus-5-5 `ctx_30066e2867e9` | `b3x-ink-extras` / 5887 (re-check 5922) | re-check 2 PASS (`b5858a6`: 0 blockers, 0 majors, 3 minors, 4 nits) → staged in train 9 (`Kav1n/train-9-stage`, worktree `train9`, port 5941) |
| B13 Settings, onboarding, Welcome, themes | gemini-4-neon `ctx_9e50d0dc4e16` (fix round `ctx_3fdb6bdb30ca`); re-check claude-opus-5-5 `ctx_8f5d48ae7ce5` | `b13-settings` / 5892 (re-check 5924) | re-check PASS (`dbca804`: 0 blockers, 0 majors, 11 minors, 6 nits) → staged in train 9 |
| B11v versions | claude-opus-5-5 `ctx_fa892e01d806`; review gemini-4-carbon `ctx_4af6487441e9`; fix round `ctx_e3d7b12ba460`; re-check gemini-4-neon `ctx_d41ac2641bfb` | `b11v-versions` / 5894 | built (`cfd0440`) → review FIX NEEDED (`4b6eec2`: 0 blockers, 3 majors, 3 minors, 2 nits) → fix round 1 done (`35ec302`: all 8 items) → re-check PASS (`96f79b3`: 0 blockers, 0 majors, 0 minors, 0 nits) → staged in train 9 (`f4b7b4f`; light checks green) |
| B10 search | claude-opus-5-5 `ctx_c2927fb0e25a` (fix round `ctx_4ff9fcf7ac93`); review gemini-4-neon `ctx_af4c5162e4ae` | `b10-search` / 5891 | built → review gemini-4-neon `ctx_af4c5162e4ae` FIX NEEDED (`3f81934`: 0 blockers, 1 major (B14's service-worker route caches unverified model downloads), 1 minor, 1 nit) → fix round 1 claude-opus-5-5 `ctx_4ff9fcf7ac93` (merged train 9 `d38dd7e` in as `50a80a3`; due about 02:30) → gemini-4-neon re-check → train 9 |
| B7 PDF | claude-opus-5-5 `ctx_c2eccec4c7df` (integration `ctx_e8642f26dabf`, fix round `ctx_82318feda40d`); review gemini-4-neon `ctx_c6097571d0f9` | `b7-pdf` / 5889 (integration `b7-int` / 5942) | built (`80c807e`, code head `a712bb1`; merged up to train 7) → review FIX NEEDED (`1f316fa`: 0 blockers, 1 major, 3 minors, 2 nits) → integration claude-opus-5-5 `ctx_e8642f26dabf` done (`82e617b`: train 9 merged in as `8f06e43`, R8 PDF backups wired into B11w's sync, the SYNC-3 and Study Tape export E2E rows pass; the library entry is 8 B over its +1,024 B allowance) and fix round 1 claude-opus-5-5 `ctx_82318feda40d` (merges `b7-int` and train 9 `c8ac422`; the pencil exports as a solid soft stroke by default, owner decision 2A; rulings 00:56: B7's library-entry allowance is +1,250 B over `63cc156`, and during a Drive Reconnect the PDF backups save on the device; due about 02:30) → gemini-4-neon re-check → train 9 |
| D4a tokens, Inter, design docs (early start) | gemini-4-neon `ctx_c89122652fc9`; review claude-opus-5-5 `ctx_2d36eb387a5e` | `d4a-tokens` / 5910 | started 23:10 on train 9 (`63cc156`; before shots and frozen fixture there, re-taken on the CP-19 tree) → built (`28801fe`, gemini-4-neon `ctx_c89122652fc9`) → claude-opus-5-5 review `ctx_2d36eb387a5e` (review spec `0b2d108`; due about 02:30) → merges only after feature-complete (CP-19) |
| B3e Elements (stickers) | gemini-4-neon `ctx_3f2ef3641aa7` (fix rounds `ctx_0a32ca94cd7e`, `ctx_1dac551977dc`, `ctx_29e830888829`); review claude-opus-5-5 `ctx_bb9efd41be1f` (re-checks `ctx_ce8f3a57fc55`, `ctx_7d6c89e37020`, `ctx_334e7dcb861d`) | `b3e-elements` / 5901 | early start on train 9 (`3e76e6a`) → built (`123c59c`) → review FIX NEEDED (`acb48bb`: 0 blockers, 1 major (stamp position), 7 minors, 6 nits; plus E6, `lib.elements` through `.nenbackup` import) → fix round 1 done (`1f88f31`: all 14 items, E6 and the C6a flag bits; train 9 merged in as `ef39dfc`) → re-check 1 FIX NEEDED (`77c8c12`: 0 blockers, 1 major (dragging a card onto the page never stamps), 2 minors, 7 nits; 13 of 14 items and E6 pass) → fix round 2 gemini-4-neon `ctx_1dac551977dc` done (`e0543a5`: a capture-phase viewport drop with real-drag E2Es on Chromium and WebKit, the options chip, element counts in the import summary, 5 nits) → re-check 2 `ctx_7d6c89e37020` FIX NEEDED (`76dfe0b`: 0 blockers, 1 major (13 undefined design tokens in the Elements popover), 1 minor, 3 nits) → fix round 3 gemini-4-neon `ctx_29e830888829` done (`dbecb6e`: tokens replaced, a token guard, chip-contrast and reduced-transparency E2E checks, whole-sentence plural copy, 4 nits) → claude-opus-5-5 re-check 3 `ctx_334e7dcb861d` (due about 01:45) → train 9, before its CI |
| U2 focus hand-off re-fix (WebKit TOOL-2 race) | claude-sonnet-5-5 `ctx_83a57fdf962f` (round 3; rounds 1–2 `ctx_43de016b4b81`, `ctx_1581ba4999b4`); re-check gemini-4-carbon `ctx_ff2b75b7cc77` | `u2-focusfix` / 5939 (re-check `fix-review`) | round 1 (`4ee42af`, note `a5e2af4`) FIX NEEDED in the train 8 fixes review (blocker U1: a late focus frame can lead to deleting the wrong preset) → round 2 (`b7ffc7d`, note `f236723`) FIX NEEDED in its re-check (`4cdba53`: 1 major, R2-1) → round 3 (`a859879`, note `b8c7360`) PASS in its re-check (`a69061f`; nit R3-1) → staged (`ce226d3`) → train 9 |
| U2 focus fix quality check (Kavin, owner UI rule) | gemini-4-neon `ctx_94419bc3e67e` | `u2-focusfix` (branch `Kav-1n/u2-focus-check`) / 5939 | PASS (`9dad891`: 0 blockers, 0 majors, 2 minors, 2 nits: Remove and Update from current are not announced; the 10-frame hand-off poll depends on the frame rate) → note merged into train 9 (`66c4fbe`); minors and nits to KNOWN_ISSUES and a later UI follow-up (claude-opus-5-5 or gemini-4-neon) |
| B8 audio UI quality check (Kavin, owner UI rule) | claude-opus-5-5 `ctx_03fc421222ec` (re-checks `ctx_93c95b4c9508`, `ctx_3413e0db6137`); fix rounds gemini-4-neon `ctx_7160fbefa48b`, `ctx_092d8e1124f1` | `b8-audio` (branches `Kav-1n/b8-ui-check`, `Kav-1n/b8-uifix`) / 5890 | FIX NEEDED (`358ab5f`: 0 blockers, 6 majors, 8 minors, 9 nits; note merged into train 9 as `3c97491`) → fix round 1 (all majors and minors, 8 nits, the Recordings pill, the shared toast width fix) done (`a6b61a9`) → claude-opus-5-5 re-check 1 `ctx_93c95b4c9508` FIX NEEDED (`48b5571`: 0 blockers, 2 majors (toasts now sit in the recording pill's band and hide Pause and Stop; the Recordings pill covers B8's banners), 2 minors, 8 nits; 22 of 23 items fixed) → fix round 2 gemini-4-neon `ctx_092d8e1124f1` done (`0fcb6c8`: both majors, both minors and six nits fixed; Rn5 and Rn6 left as KNOWN_ISSUES lines) → claude-opus-5-5 re-check 2 `ctx_3413e0db6137` (due about 01:45) → train 9, or train 10 if train 9 is otherwise ready first |
| C6a codec flag bits (filled, dotted) | claude-opus-5-5 `ctx_5265d25e17a8`; review gemini-4-carbon `ctx_590285a9c430` (codec only, not UI) | `c6a-codec-bits` / 5937 | built (`42c5163`: 1,000-run compat pass, 7 hand mutants killed, library entry −2 B) → review PASS (`1e62aa2`: 0 blockers, 0 majors, 0 minors, 3 nits) → staged in train 9 (`5e0bc0d`) |
| Q3 fault-injection audit (early start) | gemini-4-hydrogen `ctx_3e0f9f45608e`; review claude-opus-5-5 `ctx_b78e8b96f759`; fix round 1 claude-opus-5-5 `ctx_95d160c836ff`; re-check gemini-4-neon | `q3-faults` / 5897 | started on train 9 (`5e0bc0d`) → built early (`82d0997`: the D1–D11 and S1–S10 suites, audio and backup interruption, `e2e/q3-faults.spec.ts`, the R2 orphan-page repair sweep; the author reported the 1,000-run gate passed) → claude-opus-5-5 review `ctx_b78e8b96f759` FIX NEEDED (`664271c`: 1 blocker (the E2E suite loaded 0 tests), 11 majors (among them a recovery-copy loop that resurrects purged pages, checks that pass with the invariant broken, and gate metrics hard-coded from an old run), 3 minors) → out of train 9 → fix round 1 by the reviewer, claude-opus-5-5 `ctx_95d160c836ff` (`dba8d33` so far; also fixes two base D8 losses, review issue 3 and Q3-F4, ruled 00:27; due about 06:30) → gemini-4-neon re-check → train 10; the B10, B7 and B3e cases follow once train 9 lands |

- **Specs ruled, waiting on dependencies:** wave 4 (Q1, S1, Q2, V1, H1; Q3 started early; ports 5895–5900).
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
  shared server queue `/home/kav1nraavii/orca/shared/heavy.sh` (at most 2 heavy runs server-wide for both
  projects); Playwright `--workers=2`, Vitest `--maxWorkers` at most 2; changed-file checks while building
  (`scripts/check-changed.sh`); `nice -n 10` for loops and WebKit; WebKit only for Safari behaviour; E2E on one
  `build:e2e` output with `vite preview`.
- Disk (owner, 06:25 and 06:26 UTC): workers delete nothing; the coordinator cleans up only with the owner's OK,
  only regenerable output, only in merged, stopped, unused workspaces (with Kavin's one-off OK of 2026-12-09 00:09 UTC,
  `node_modules` was removed from 11 merged, idle workspaces: 2.47 GB freed, 15 GB free after); check `df -h /` before
  each new workspace; under 10 GB free start no new workspace, install or heavy run; push with
  `git push --no-verify origin <branch>`; never delete branches or force-push the feature branch.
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

1. Train 9 (`Kav1n/train-9-stage`, worktree `train9`, port 5941, head `c8ac422`, main `c2d9813` merged in): B3x, B13,
   the U2 focus re-fix (`ce226d3`) with Kavin's U2 check note (`66c4fbe`), B11v (`f4b7b4f`), C6a (`5e0bc0d`), the B8
   check note (`3c97491`), a test-typing fix (`8264ff1`, TS2590 once the string catalogue grows), a router test fix
   (`63cc156`: `#/settings` is a real route since B13), the pre-flight fixes (`d38dd7e`: ten Chromium E2E failures
   from cross-task interactions, fixed for B13's first run, B13's Sync settings link and B3x's Study Tape switch)
   and a Prettier fix (`c8ac422`) are staged; light checks green on `5e0bc0d` (typecheck, Vitest, build, bundle
   189.5 KB). The interim full CI on a snapshot worktree (`t9-snap`, port 5943) stopped at Prettier on `d38dd7e`
   (ticket 217) and re-runs on `c8ac422` (ticket 223, queued 00:46). Still to join before train 9's final CI: B3e,
   the B8 UI fixes (if timely, else train 10), B10 and B7 (steps 2–5); Q3 moves to train 10.
2. B3e: claude-opus-5-5 re-check 3 (due about 01:45) → merge into train 9.
3. B8 UI fixes: claude-opus-5-5 re-check 2 (due about 01:45) → train 9 if timely, else train 10.
4. B10: claude-opus-5-5 fix round 1 (due about 02:30) → gemini-4-neon re-check → train 9; then `npm run fetch:models` in
   train 9 so B10's model E2E cases run.
5. B7: the integration is done (`b7-int`, `82e617b`); claude-opus-5-5 fix round 1 merges it and train 9 (`c8ac422`)
   (due about 02:30) → gemini-4-neon re-check → train 9.
6. Train 9: one full CI → merge → CP-19 (feature-complete, target Dec 9 evening UTC).
7. D4a (started early on a branch): claude-opus-5-5 review (due about 02:30) → merge after CP-19 with its follow-up and
   one full CI.
8. Train 10: Q3 (claude-opus-5-5 fix round 1, due about 06:30, then a gemini-4-neon re-check) and the follow-ups (B7f,
   KNOWN_ISSUES items).
9. Then wave 4: D4b–D4d with Q1 and S1; then Q2, V1 Phase B and H1.
10. R7 picks: the C2, C8, C4, C3 and C6 specs, their rulings and models (owner UI rule) and the ADR-0002, ADR-0003 §3,
    ADR-0006 and PRD amendments are on main (`c2d9813`). C6a (codec flag bits 7 filled and 8 dotted, no version bump)
    passed its review and is staged in train 9, ahead of H1's first iPad build. After feature-complete: C2, C8, C4,
    then C3 with C6.

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: SP1b (iPad Safari and the Home Screen app) needs his iPad later. Still needed from Kavin: H1's
  HTTPS origin added to the client, and the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
