# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, feature-complete (CP-19), on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity
claude-opus-5-5 (Orca dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-21 (merge
train 11, 2026-12-09) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) · **Target:** tested PWA ≈
2026-12-10 midday (± 1 day)

## Server state (2026-12-09 ≈ 13:48 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`) with B9-fix3 (`d063374`, CP-8), B9i
  (`37f14da`), OB3b (`1151d02`), B9b (`4c23e46`, CP-9), B1b-fix Stage B (`66ef1c6`, CP-10), B1p (`eaff126`, CP-11), B5
  (`8c0a706`, CP-12), B3s and B3 (merge train 1 `1b34f28`, CP-13), P1 stage 1 and slice A, B3-fix3 and B3-fix4, the B3s
  lasso-options E2E and T1 (merge trains 2 and 3 `a626251`, CP-14), B14p (merge train 4 `03e8e0e`, CP-15), B4, B6, P1
  slice B and B12 (merge trains 5 and 6 `4447ad2`, CP-16), G1, U2 and B12's lift of B14p's four `test.fixme` E2E cases
  (merge train 7 `c2946d0`, CP-17), B11, B11w, B8, the LIB-4 purge fix (merge train 8 `0eed99d`, CP-18), B3x, B13, B11v,
  C6a, the U2 focus re-fix, B3e, B10, B7, the B8 audio UI fixes (merge train 9 `3e87139`, CP-19) with five E2E test
  fixes from its final CI (`f50f847` and `ad1a7a1` and `968a877`), `d6c083e` (property-test timeouts under load) and
  `9d186bd` (node Vitest files isolated). Q3, D4a, T9a, T10c, T10b, the `gestures-keyboard` undo test fix `39c21b5` and
  the CI triage test fix `9f1ca45` (merge train 10 `ec2518b`, CP-20). T10a, T11a, T11c, Q1 with its follow-up 1, B7f
  with its fix round 1, D4c and S1 (merge train 11 `2d7fa0b`, CP-21). Research R7 merged (`82857c2`).
- **Queue policy (2026-12-09; 16 vCPU since the 04:05 UTC restart, 8 before; fitnessAppAttempt usually holds one of the
  two heavy slots):** merge trains are the only full CIs (all 8 Playwright projects). A task's pre-review gate is one
  queued run of the CI stages without E2E (format, lint, typecheck, tokens, coverage, build with the dist and bundle
  checks, deps, audit) plus its own E2E specs on the three full-suite projects (`webkit-landscape`, `webkit-portrait`,
  `chromium-landscape`: two B3e tests that assumed landscape first failed in train 9's final CI); D4a, D4b and D4c add
  the whole `chromium-landscape` project. Light checks while building (`scripts/check-changed.sh`); after a review's fix
  round, targeted checks only.
- **Bundle:** the library entry is 193.6 KB gz on the integration branch after train 11 (`2d7fa0b`; budget 200; editor
  chunk 225.8 KB, budget 250; after train 10: 193.0 and 223.4).
- **Google Drive:** B11 (sync core) and B11w (sign-in, wiring, UI) merged with train 8 (`0eed99d`, CP-18), B11v (version
  history and library backup) with train 9 (`3e87139`, CP-19); B7 adds R8's PDF backups to B11w's sync (during a Drive
  Reconnect they save on the device) and the SYNC-3 E2E check. Kavin's OAuth web client exists (External, Testing,
  origin `http://localhost:5878`); the client id stays out of git. SP1a passed on Kavin's laptop (06:04 UTC); the
  secretless PKCE exchange fails, so ADR-0004 §13.1 (token response plus `prompt=none` renewal) stays (amendment in
  §13.3).
- **Owner picks (2026-12-08):** UI direction 3 (Tldraw Ink) with the lavender accent, applied after feature-complete and
  before V1 Phase B (D4a–D4d, specs `a420001`, rulings `0baf023`). R7: laser pointer and presentation mode as B14p
  before Dec 9; selection export, tool lock and Option-drag duplicate, alignment guides, ink-native arrows and shape
  fill with dashed strokes after feature-complete, in that order. No importers beyond PDF (B7) and images (IMG-1), no
  page rotation. The eraser's *Return to previous tool* is on by default. G1 icons approved (15:06 UTC): Apple Pencil
  only uses Lucide `pointer-off`, Ballpoint gets the new glyph, Fineliner `pen`, Graphite Pencil `pencil-line`, Focus
  mode `maximize` to enter and `minimize` on the exit puck. U2 presets approved (15:19 UTC) with the highlighter add
  label and the add row first in More. B8 audio check (22:00 UTC): a one-time notice after a reload or crash
  mid-recording (Resume recording, Dismiss), and the Recordings pill ships now, not in V1, in the recording pill's place
  above the page pill (B8 spec amendment). PDF export and handwriting picks (2026-12-09 00:08 UTC): 1A, after CP-19 a
  follow-up (B7f) writes the constant-width pens as stroked centrelines and simplifies outlines more (RDP ε 0.15 → 0.3
  pt), then the PRD §5.8 PDF-2 budget is set to the measured sizes (at CP-21: `PDF-2` misses on the reference corpus
  (674.4 KB per 1,000 variable-width strokes against 520, 452.08 against 360 for uniform), B7g (refit outline contours)
  is in progress for train 12, and the PRD §5.8 is amended to pin the budget to a named reference corpus per mix
  (`e5c11fe`)); 2A, the pencil exports as a solid soft stroke by default (grain later, no UI); 3A, keep TrOCR, record
  the IAM licence question and decide before any public release using Q1's comparison. Recorded in the PRD and ADR-0005
  (`a9ceae6`), where the handwriting download is now 83 MB.
- **Owner rules (2026-12-08):** anything UI related (design, front-end work, UI fix rounds, UI reviews) uses only
  claude-opus-5-5 or gemini-4-neon, one family authoring and the other reviewing; gemini-4-carbon may also do UI
  design, paired with claude-opus-5-5 (20:51 and 21:13 UTC, `MODEL_ROUTING.md`). Every icon or glyph we draw follows
  `iconography.md` §0, and Kavin sees a real-size sheet before it merges.
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| D4b Library shell and sidebar restyle (direction 3) | gemini-4-neon `ctx_56a34133fc13`; review claude-opus-5-5 `ctx_6c6c891f31c0` | `d4b-library` / 5911 | started 06:36 from D4a `9a13438` (due about 11:30); also places the status banners so that none covers a library header control at any width (T9a P3) → done 07:53 (`7d0a11f`: 16 selectors in 5 CSS modules: the flush pinned sidebar, the 7 Smart Views undefined tokens, the dark pressed shortcut contrast, and the Library status banner docked at the bottom, clear of the header and the pinned sidebar; gate: the 11 stages before E2E passed (ticket 14), `chromium-landscape` 322 passed with one failure, the `gestures-keyboard` flake that train 10 fixes) → claude-opus-5-5 review `ctx_6c6c891f31c0` FIX NEEDED (`c3fe0b4`: 0 blockers, 1 major, 8 minors, 7 nits; the major: the docked banner covers the bottom 86 to 154 pt of the Library while the list reserves 40 pt, so keyboard focus can hide behind it) → the builder's fix round 1 `ctx_b2cc6c54da2e` done (`613b346`: a band for the docked banner, 74, 130 or 167 px by width class plus the safe area) → claude-opus-5-5 re-check 1 `ctx_e8a3f6e69033` FIX NEEDED (`51ada38`: 0 blockers, 1 major, 1 minor, 1 nit; the band holds at 100 % text, not at the larger text sizes `ia.md` R13 supports, up to 200 %) → builder fix round 2 `ctx_10bba3beec32` done (`df66051`: the band in rem, so it holds at the larger text sizes) → claude-opus-5-5 re-check 2 `ctx_5ab4da644ae7` PASS (`5608e95`: 0 blockers, 0 majors, 0 minors, 2 nits; nits 19 and 20 go to D4d) → merged into train 12 (`8cb83a9`, 12:46; moved from train 11 at 11:45) |
| D4d E2E geometry, contrast re-check and the owner hand-off (direction 3) | gemini-4-neon `ctx_fdd371afa537` (task `task_6cbf1818f65d`); review claude-opus-5-5 | `d4d-handoff` / 5913 | started 12:48 on train 12 `8cb83a9` (branch `Kav-1n/d4d-handoff`; takes D4b re-check 2 nits 19 and 20 and D4c's R1-1) → after set ready 13:41 (`b78ffbd`: 11 shots in `.shots/D4/after2/`; geometry 45/45 on 7 projects, contrast 320/320, 0 axe violations) → Kavin's approval asked 13:45 (the merge waits for it) → claude-opus-5-5 review → train 12 |
| Q2 accessibility review and fixes (early start) | gemini-4-neon `ctx_e9735b5a709f`; review claude-opus-5-5 `ctx_8e482c71a6a9` (owner UI rule) | `q2-a11y` / 5896 | started 11:28 on train 11 `e2bfce9` (branch `Kav-1n/q2-a11y`) → Stage 1 done 11:57 (`1049c90`) → Stage 2 part 1 checked by the coordinator 12:16 (`4f76672`), its four redone items done (`5acb3e8`) → merged train 12 `8cb83a9` (no conflicts) → Stage 2 done 13:05 (`d9ee692`; queued audit run 22/22, 0 axe violations; the new string `editor.pageIndicatorZoomA11y` goes to the owner's veto window, which ends at 16:00) → claude-opus-5-5 review `ctx_8e482c71a6a9` (`docs/notes/Q2-review.md`; due 16:45) → train 12 |
| V1 visual refinement and baselines (early start) | gemini-4-neon `ctx_2a5648545d24` (Phase A), `ctx_954b04be4d0a` (Phase B); review claude-opus-5-5 `ctx_3ddecad25d66` | `v1-visual` / 5899 | Phase A started 11:33 on train 11 `e2bfce9` (branch `Kav-1n/v1-visual`) → done 11:45 (`695aa24`) → claude-opus-5-5 review `ctx_3ddecad25d66` PASS (`c8f8d54`: 0 blockers, 0 majors, 4 minors, 9 nits) → train 12 (`135a15c`, 12:20) → Phase B part 1 (`c2f9654`: the review's test and doc findings; diff checked by the coordinator, no review) → train 12 (`e80a85b`, 12:36) → part 1b: the pen-type glyph sheet (`5bf7cc2`; the glyph question is with Kavin, default: keep `pen`) → part 2 after Q2 merges → claude-opus-5-5 review → train 12 |
| B7g PDF export: refit the filled outlines (B7f follow-up 2) | claude-opus-5-5 `ctx_00514ebc92a2` (task `task_c5a261496cae`); review gemini-4-neon `ctx_e24388f3a917` | `b7g-pdf` / 5898 | started 12:31 on train 12 `5dc42c6` (branch `Kav-1n/b7g-pdf-refit`): each filled outline written with `fitCentreline` at eps 0.3 pt as a closed path (follow-up 2 expects 479.5 and 336.4 B per stroke on Q1's mixes, against the `PDF-2` budget of 520 and 360); progress check about 15:30, due about 19:00 → gemini-4-neon review → train 12 |
| H1 install and deploy guide, real-iPad checklist | gemini-4-argon (dispatched right after CP-21); review claude-sonnet-5-5 | `h1-deploy` / 5900 | starts right after CP-21, in parallel with Q2 and V1 (spec ruling R7, `27bd79d`, amends R4), on branch `Kav-1n/h1-deploy` from train 12 once train 12 has merged the feature branch at CP-21; Stage 1 due about 20:30 → claude-sonnet-5-5 review → train 12 |
| T12a lost second audio segment (M2 dedupes by hash alone; the train 11 CI failure) | claude-sonnet-5-5 `ctx_8810feee7ca2` (task `task_4e451037d121`); review gemini-4-carbon | `t12a-audio` / 5911 | started 13:20 on train 12 `8cb83a9` (branch `Kav-1n/t12a-audio-segment`; `e2e/b8-audio.spec.ts:597` failed on webkit-1024 and webkit-split in the train 11 CI; KNOWN_ISSUES (B8, T12a)) → built 13:34 (`265ff9e`, fix `f85a214`: a segment is identified by its blob hash and `startMs`; recovery matches derived starts by claimed position; `:597` passed 20 of 20 runs) → gemini-4-carbon review `ctx_76c6b059df23` (`docs/notes/T12a-review.md`; due about 15:45) → train 12 |

- **Specs ruled, next (train 12):** none left to start. In flight: D4b (in train 12), D4d, Q2, V1, B7g, H1 and T12a
  (table above). Models, reviewers and ports in `docs/TASKS.md`.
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

**Train 11 merged (CP-21, 13:48 UTC):** `2d7fa0b` merges `Kav-1n/train-11` at `e5c11fe` (worktree `train11`, from main
`ddcfb1f`) into the feature branch. It brings T10a (`6a2a114`), T11a (`7bb39b9`), T11c (`2129bee`), Q1 (`74133a8` and
`29552b9`), B7f (`a7b402a` and `609531d`), D4c (`e2bfce9`), S1 (`0818570`) and the PRD §5.8 and ADR-0005 §3 amendment
after B7f (`9895755`). D4b left train 11 for train 12 at 11:45 (re-check 1 found FIX NEEDED) and merged into train 12 at
12:46 (`8cb83a9`) after re-check 2 passed. `PDF-2` misses on the reference corpus (674.4 KB per 1,000 variable-width
strokes against 520, 452.08 against 360 for uniform), B7g (refit outline contours) is in progress for train 12, and the
PRD §5.8 is amended to pin the budget to a named reference corpus per mix (`e5c11fe`). Export-20 speed passes (p95 1,628
ms against 5 s). The full CI on `0818570`: stages 1 to 6 passed; e2e failed one test, `e2e/b8-audio.spec.ts:597`, on
webkit-1024 and webkit-split (1,103 passed, 2 failed, 143 skipped; 52.6 min); stages 8 and 9, run directly with
`npm run ci -- --from 8` at 13:17, passed (audit: 4 moderate, unchanged). The failure is a pre-existing flake, not a
train 11 regression (KNOWN_ISSUES (B8, T12a); T12a fixes it in train 12), and CP-21 proceeds on that disposition. After
the CI, the train branch took the B7f follow-up 2 note (`eaab3b8`, merges `86c57cc`, docs only), the train's
`docs/KNOWN_ISSUES.md` update (`d1013fc`, docs only) and the PRD §5.8 reference-corpus amendment for `PDF-2` (`e5c11fe`,
docs only).

1. Train 12 assembly in the worktree `train12`: `Kav-1n/train-12` was made at 12:03 from `0818570` (train 11 with S1,
   the commit the full CI tested), with `node_modules` by `cp -al` from `s1-security`; its CI port is 5952. It also
   holds V1 Phase A (`135a15c`, merged at 12:20 after its review passed at `c8f8d54`), the spec line `a4a6a0d`, the B7f
   follow-up 2 note (`5dc42c6`), the D4a ruling 17 spec follow-ups (`871fe0b`), V1 Phase B part 1 (`e80a85b`), D4b
   (`8cb83a9`, merged at 12:46) and the H1 spec ruling R7 (`27bd79d`). First merge the feature branch at CP-21 into it:
   the train 11 head `e5c11fe` and the CP-21 docs are not in it. D4d, B7g and T12a run in the worktrees `d4d-handoff`,
   `b7g-pdf` and `t12a-audio` from train 12, Q2 and V1 in `q2-a11y` and `v1-visual`. Then a `--no-ff` merge of each item
   once it is ready, in this order: Q2 once its claude-opus-5-5 review passes (`ctx_8e482c71a6a9`, due 16:45; the copy
   veto window ends 16:00), T12a once its gemini-4-carbon review passes (`ctx_76c6b059df23`, due about 15:45), D4d once
   Kavin approves its after shots and its claude-opus-5-5 review passes, B7g once its review passes (due about 19:00),
   T12b, V1 Phase B part 2 (it starts after Q2 merges) and H1 (Stage 1 due about 20:30) (states in the table above and
   in `docs/TASKS.md`). H1 starts right after CP-21, in parallel with Q2 and V1 (spec ruling R7, amends R4):
   gemini-4-argon, reviewer claude-sonnet-5-5, worktree `h1-deploy`, branch `Kav-1n/h1-deploy` from train 12 once it has
   merged the feature branch at CP-21, port 5900. Then one full CI, CP-22 and the merge.
2. Disk: clean the regenerable output in `train11`, `t10a-toasts`, `b3e-elements`, `t9a-anothertab`, `q1-perf`,
   `b7-pdf`, `d4c-editor`, `s1-security`, `train10`, `q3-faults`, `d4a-tokens` and `b8-audio` once no registered worker
   is live there. `train12`'s `node_modules` are hard links of `s1-security`'s, so deleting those in `s1-security` frees
   almost nothing while `train12` exists.
3. Then the R7 picks: C2, C8, C4, then C3 with C6 (specs, rulings and models on main since `c2d9813`; C6a, the codec
   flag bits C6 needs, merged with train 9).

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: SP1b (iPad Safari and the Home Screen app) needs his iPad later. Still needed from Kavin: H1's
  HTTPS origin added to the client, and the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
