# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, feature-complete (CP-19), on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity
claude-opus-5-5 (Orca dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-20 (merge
train 10, 2026-12-09) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) · **Target:** tested PWA ≈
2026-12-10 midday (± 1 day)

## Server state (2026-12-09 ≈ 10:40 UTC)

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
  the CI triage test fix `9f1ca45` (merge train 10 `ec2518b`, CP-20). Research R7 merged (`82857c2`).
- **Queue policy (2026-12-09; 16 vCPU since the 04:05 UTC restart, 8 before; fitnessAppAttempt usually holds one of the
  two heavy slots):** merge trains are the only full CIs (all 8 Playwright projects). A task's pre-review gate is one
  queued run of the CI stages without E2E (format, lint, typecheck, tokens, coverage, build with the dist and bundle
  checks, deps, audit) plus its own E2E specs on the three full-suite projects (`webkit-landscape`, `webkit-portrait`,
  `chromium-landscape`: two B3e tests that assumed landscape first failed in train 9's final CI); D4a, D4b and D4c add
  the whole `chromium-landscape` project. Light checks while building (`scripts/check-changed.sh`); after a review's fix
  round, targeted checks only.
- **Bundle:** the library entry is 193.0 KB gz on the integration branch after train 10 (`ec2518b`; budget 200; editor
  chunk 223.4 KB, budget 250; after train 9: 192.7 and 223.3).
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
| D4a tokens, Inter, design docs (early start) | gemini-4-neon `ctx_c89122652fc9` (fix round `ctx_d83b82fc176a`, follow-up `ctx_f712f8e00f1e`, review #13 fix `ctx_cc569dc1a8ec`); review claude-opus-5-5 `ctx_2d36eb387a5e` (re-check 1 `ctx_8f29d1f20161`, re-check 2 `ctx_d56311d1d336`) | `d4a-tokens` / 5910 | started 23:10 on train 9 (`63cc156`) → built (`28801fe`) → review FIX NEEDED (`80617fe`: 0 blockers, 1 major (two E2E specs that D4a breaks, neither updated nor listed), 6 minors, 4 nits) → fix round 1 done (`5b28d67`) → re-check 1 PASS (`83533b2`: 0 blockers, 0 majors, 0 minors, 1 nit) → follow-up on the CP-19 tree done (`9a13438`: merges `3e87139` and main `6091088`; the CSS variable lists, the frozen fixture, the chrome assertions the merge broke, B10's locator bug (`7de2698`), the before and after sets on the CP-19 tree; gate ticket 5 on `d7ba0fc`: the 11 stages before E2E green and 312 of 316 `chromium-landscape` tests, the 4 failures fixed or load flakes that pass alone; the changed specs pass alone on the 3 full-suite projects; library entry 192.8 KB, editor chunk 223.4 KB) → claude-opus-5-5 re-check 2 `ctx_d56311d1d336` PASS (`aa7bf2a`: 0 blockers, 0 majors, 1 minor: the Reduce Transparency half of b10's Find bar test could no longer fail) → its two assertions added (`dafdd55`) → merged into train 10 (`d567e7e`) → merged in CP-20 (`ec2518b`); D4b and D4c started from `9a13438` |
| Q3 fault-injection audit (early start) | gemini-4-hydrogen `ctx_3e0f9f45608e`; review claude-opus-5-5 `ctx_b78e8b96f759`; fix round 1 claude-opus-5-5 `ctx_95d160c836ff` (after the VM restart `ctx_d68c449e8f51`); re-check gemini-4-neon `ctx_50607c841751` | `q3-faults` / 5897 | started on train 9 (`5e0bc0d`) → built early (`82d0997`: the D1–D11 and S1–S10 suites, audio and backup interruption, `e2e/q3-faults.spec.ts`, the R2 orphan-page repair sweep; the author reported the 1,000-run gate passed) → claude-opus-5-5 review `ctx_b78e8b96f759` FIX NEEDED (`664271c`: 1 blocker (the E2E suite loaded 0 tests), 11 majors (among them a recovery-copy loop that resurrects purged pages, checks that pass with the invariant broken, and gate metrics hard-coded from an old run), 3 minors) → out of train 9 → fix round 1 by the reviewer, claude-opus-5-5 `ctx_95d160c836ff`, resumed as `ctx_d68c449e8f51` after the VM restart (done at `a0fb8bf`: every review issue fixed or verified; also fixes two base D8 losses, review issue 3 and Q3-F4, ruled 00:27; Q3-F5 stays open with two `it.fails` tests, ruling option 2; its `test:faults` gate lost 0 of 9,608 strokes in 1,000 S10 and 1,000 D6 runs, and its E2E spec passed 6/6 on the three full-suite projects) → gemini-4-neon re-check 1 `ctx_50607c841751` PASS (`e6bee1e`: 0 new issues, all 15 fixed, 14 mutations red) → merged into train 10 (`5ebc95c`) → merged in CP-20 (`ec2518b`); the B10, B7 and B3e cases follow on the CP-19 tree |
| B7f PDF export size (owner decision 1A) | claude-opus-5-5 `ctx_6d2f76ad710f` (B7's fix-round worker `ctx_82318feda40d`, handed off); review gemini-4-neon `ctx_b1a49bfc3232` | `b7-pdf` (branch `Kav-1n/b7f-pdf-size`) / 5944 | started about 03:25 on the CP-19 candidate (`3e87139`): the constant-width pens as stroked centrelines, RDP ε 0.15 → 0.3 pt, measured; the parity shots showed the polyline centrelines faceted at 200 % (small loops as octagons), so ruled 06:48: smooth C1 cubic centrelines that keep sharp corners, inside ε 0.3 and the 0.4 pt parity bound (if the fit misses, the polyline output stays and smooth centrelines become a follow-up) → head `85a0abf`; its gate runs in the heavy queue (ticket 26, since 10:26) → gemini-4-neon review → the PRD §5.8 PDF-2 budget set to the measured sizes → train 11 |
| Q1 ink latency and frame-time benchmarks, HUD | claude-opus-5-5 `ctx_611afd8bbaeb`; review gemini-4-neon `ctx_1adb63c9a1bc` (owner UI rule: the HUD is UI) | `q1-perf` / 5895 | started about 03:20 on the CP-19 candidate (`3e87139`; due about 13:00); P-MEM ruled 07:05: open page docs ≤ visible pages + 12, the ADR-0002 §11 rule (13 with one page visible, 14 with two; the Q1 spec row amended); its first queued bench measured only the Vitest rows (a leftover preview server held its port), re-queued 07:36 → done 08:33 (`034a27c`: `npm run bench` with a bench for each of the 12 PRD §10 rows and a committed baseline, the perf HUD, Stroke prediction and Export ink trace in Settings, a 60 s memory-only trace ring and `docs/perf/ipad-protocol.md`; no hot-path fix; misses on this server: pan frame rate, pinch settle, transform, PDF size, one-character search and TrOCR time; gate exit 0 on `2305214`, every stage but E2E) → gemini-4-neon review `ctx_1adb63c9a1bc` PASS (`8d91bde`: 0 blockers, 0 majors, 2 minors, 3 nits) → the builder's fix round `ctx_ff1c73cb2e94` done (`9bf662f`: Stroke prediction and Export ink trace shown when `?hud=1` forces the HUD) → gemini-4-neon re-check `ctx_53eb012c9189` PASS (`35d7867`, no new findings) → ready for train 11 |
| S1 security review | claude-opus-5-5 `ctx_7c6217e1eb0b`; review gemini-4-carbon, and gemini-4-neon checks any UI change (owner UI rule) | `s1-security` / 5898 | started about 03:20 on the CP-19 candidate (`3e87139`) → done 10:07 (`c52c6ee`, contains main `e55f9e2`): the PRD §10 security gate passes on all 7 criteria, five Low or Informational findings fixed, 122 unit tests over the 12 surfaces, no UI change → gemini-4-carbon review `ctx_9dc59b86514a` (due about 11:45) → train 11 |
| T9a fix for train 9 CI failure #350 | claude-opus-5-5 `ctx_ca595e14842d`; review gemini-4-neon `ctx_e48d87573002` (reopened `ctx_50607c841751`); UI copy changes need Kavin | `t9a-anothertab` / 5946 | started 05:25 on the CP-19 candidate (`3e87139`) → phase 1 done (`61c1a99`): on a freshly signed-in second device the library's idle sheet warm-up (a 1.5 s timer on WebKit) fires inside the test's offline window, four sheet chunks fail to load, and each `vite:preloadError` set the "updated in another tab" banner, which covers the header sync chip at portrait width → ruled about 06:25: while offline a preload error is neither reported nor prevented (B14 §2 amended), a failed cold open closes the panel with a toast and the sheets warm again on `online`, and the tests check the banner count; the banner placement goes to D4b → fix done 07:19 (`dde945b`: `6b22573`, `809dad5`, `c6e77b9`) → gemini-4-neon review PASS (`0dec81d`: 0 issues; the failure reproduced on `61c1a99` and is gone on `dde945b`) → merged into train 10 (`a41b586`) → merged in CP-20 (`ec2518b`) |
| D4b Library shell and sidebar restyle (direction 3) | gemini-4-neon `ctx_56a34133fc13`; review claude-opus-5-5 `ctx_6c6c891f31c0` | `d4b-library` / 5911 | started 06:36 from D4a `9a13438` (due about 11:30); also places the status banners so that none covers a library header control at any width (T9a P3) → done 07:53 (`7d0a11f`: 16 selectors in 5 CSS modules: the flush pinned sidebar, the 7 Smart Views undefined tokens, the dark pressed shortcut contrast, and the Library status banner docked at the bottom, clear of the header and the pinned sidebar; gate: the 11 stages before E2E passed (ticket 14), `chromium-landscape` 322 passed with one failure, the `gestures-keyboard` flake that train 10 fixes) → claude-opus-5-5 review `ctx_6c6c891f31c0` FIX NEEDED (`c3fe0b4`: 0 blockers, 1 major, 8 minors, 7 nits; the major: the docked banner covers the bottom 86 to 154 pt of the Library while the list reserves 40 pt, so keyboard focus can hide behind it) → the builder's fix round `ctx_b2cc6c54da2e` (due about 11:15) → claude-opus-5-5 re-check → train 11 |
| D4c editor chrome, toolbar and primitives restyle | gemini-4-neon `ctx_4df609538236`; review claude-opus-5-5 `ctx_6a64af6711f7` | `d4c-editor` / 5912 | started 06:36 from D4a `9a13438` (due about 12:30); also fixes the colour square's undefined `--surface-canvas` (`a523b57`) → done 08:08 (`fbe65d6`: 39 selectors in 11 CSS modules, the 15 undefined variables, the solid selected tool tile, the OKLCH colour square that was blank, the Zoom box, audio and Find bar modules; gate ticket 17 passed, `chromium-landscape` 327 passed, 0 failed) → claude-opus-5-5 review `ctx_6a64af6711f7` FIX NEEDED (`6f696c6`: 0 blockers, 2 majors, 9 minors, 6 nits; the majors: the pressed Record and Page navigator toggles get the solid tool tile against Ruling 6, ruled: a `tile` prop on `ToolButton` that only the tool picks (`tool.select:*`) set, one line in `ToolbarCapsule.tsx`; and the focus-ring guard cannot fail) → the builder's fix round `ctx_b54753cfa9d8` (due about 13:15) → claude-opus-5-5 re-check → train 11 |
| T10a Notifications landmark | gemini-4-neon `ctx_1cd1018a989c`; review claude-opus-5-5 `ctx_602df51877b4` | `t10a-toasts` / 5947 | started 06:41 from main `6091088`: one "Notifications" region, rendered only while it has content, around the toasts, the safety banners and the PDF import and backup pills (a shared `NotificationsRegion` in `src/ui/overlays/`, approved 06:48); the axe `region` exception in `e2e/gestures-touch.spec.ts` removed → done 07:34 (`4dc0d78`; the toast, PDF import and backup pills keep their positions to the pixel at three widths) → claude-opus-5-5 review FIX NEEDED (`f66a33c`: 0 blockers, 1 major, 3 minors, 4 nits, all in the tests and the note; the product change is correct) → the builder's fix round `ctx_d22ce45cdba4` done (`ccf1af2`) → re-check `ctx_9b50a45ce37b` FIX NEEDED (`f9739c5`: 1 minor, 1 nit: test 3 left the PDF pill's 8 s timer running, and the note said the pills cover the toast only outside the editor) → fix round 2 `ctx_ccf2e7e02d8a` done (`11f15a7`; diff checked by the coordinator) → ready for train 11 |
| T10b Elements popover leftovers (B3e RC3-3, RC4-1 to RC4-4) | gemini-4-neon `ctx_a159f607f208` (B3e's fix round 4 worker `ctx_456d58742582`, handed off); review claude-opus-5-5 `ctx_10f7caabefa2` (reopened `ctx_0eae2b752a1b`) | `b3e-elements` (branch `Kav-1n/t10b-elements`) / 5948 | started 06:42 from main `6091088` → done 07:14 (`f350ce4`: one commit per item; `Popover` takes the measured width, the other 11 popovers stay where they were; no CSS) → claude-opus-5-5 review PASS (`aebe04d`: 0 blockers, 0 majors, 2 minors, 5 nits; the follow-ups go to train 11 and the rename field's focus ring to D4c) → merged into train 10 (`3f631e5`) → merged in CP-20 (`ec2518b`) |
| T10c test and small fixes (the CSP unit test stops scanning `dist/`; B8 Ru1, Ru3 and Ru4; one late request blob in `compose.ts`) | gemini-4-neon `ctx_b2ad5e29701a` (B8's fix round 3 worker `ctx_7274c1e9cab2`, handed off); review claude-opus-5-5 `ctx_e6f318693736` (reopened `ctx_f531c482a7fc`) | `b8-audio` (branch `Kav-1n/t10c-tests`) / 5949 | started 06:42 from main `6091088` → done 07:07 (`6365784`: one commit per item) → claude-opus-5-5 review PASS (`2bb8c17`: 0 blockers, 0 majors, 1 minor: the Ru1 unit test does not check which capsule carries the marker; 5 nits) → the builder's test-only fix of review issues 1, 2 and 5 (`8d6de9d`, checked by the coordinator) → merged into train 10 (`07840c8`) → merged in CP-20 (`ec2518b`) |
| T11a Elements popover follow-ups (T10b review issues 1, 2, 4, 5 and 6) | gemini-4-neon `ctx_2def8a9a5bb8` (T10b's builder `ctx_a159f607f208`, handed off); review claude-opus-5-5 (T10b's reviewer `ctx_10f7caabefa2`) | `b3e-elements` (branch `Kav-1n/t11a-elements`) / 5948 | started 08:29 from the train 10 head `0d364a2`, done 08:48 (`fa6985f`): the tap that closes a card's menu no longer stamps or closes what it lands on, an RC4-1 E2E that fails without the WebKit scroll fix, one Popover width mechanism, and the E2E gaps; review issue 3 (the rename field's focus ring) goes to D4c → claude-opus-5-5 review `ctx_79310d9af691` PASS (`6e4aca7`: 0 blockers, 0 majors, 1 minor, 3 nits) → fix round 1 `ctx_3eb86b70d002` → re-check 1 `ctx_d4c415295468` PASS (`fdda447`: 2 nits) → fix round 2 `ctx_122e4462dcdd` done (`c3069b6`; diff checked by the coordinator) → ready for train 11 |
| T11c Tips wait for a quiet live region; opening the shortcut overlay counts as the shortcuts tip | claude-opus-5-5 `ctx_8b71b23098be` (T9a's builder `ctx_ca595e14842d`, handed off); review gemini-4-neon (T9a's reviewer `ctx_e48d87573002`) | `t9a-anothertab` (branch `Kav-1n/t11c-tips`) / 5946 | started 08:32 from the train 10 head `0d364a2`: a tip no longer replaces the announcement of the action that triggered it ("Undid stroke"), and the shortcuts tip no longer shows over the overlay it advertises; the three `gestures-keyboard` tests that turned tips off turn them back on → done (`5f2b044`) → gemini-4-neon review `ctx_a66175a9057f` PASS (`998af8a`: 1 minor, in the note) → fix round 1 `ctx_e3dfc6017209` done (`5a28441`; wording only, checked by the coordinator) → ready for train 11 |

- **Specs ruled, waiting on dependencies:** wave 4's Q2, V1 and H1 (ports 5896, 5899 and 5900) and D4d (after D4b
  and D4c). T10a, T11a, T11c and Q1 are ready for train 11; S1, D4b, D4c and B7f run (table above).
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

**Train 10 merged (CP-20, 10:40 UTC):** `ec2518b` merges `Kav-1n/train-10` at `9cca23d` (worktree `train10`, from main
`bf3bb0d`) into the feature branch. It brings Q3 (`5ebc95c`), D4a (`d567e7e`), T9a (`a41b586`), T10c (`07840c8`) and
T10b (`3f631e5`), a test-only fix of the `gestures-keyboard` undo flake (`39c21b5`) and the train's
`docs/KNOWN_ISSUES.md` update (`0d364a2`). The full CI (queue ticket 25 on `0d364a2`) passed stages 1–6 and stopped at
stage 7: 1,022 Playwright tests passed, 4 failed and 143 were skipped (no flaky). [SET-1] and [SET-2]
(`e2e/b13/settings.spec.ts:54` and `:340`) on webkit-landscape and [ONB-1] (`e2e/b13/onboarding.spec.ts:356`) on
chromium-landscape were load flakes that passed 2 of 2 alone; `e2e/b11w-sync-status.spec.ts:274` on webkit-landscape was
a navigation-cancel race in the page-error check, which `9f1ca45` allows test-only, after which that describe passed 6
of 6 on webkit-landscape, webkit-portrait and chromium-landscape. Stages 8 and 9 did not run, so `npm run check:deps`
and `npm run audit` ran by hand on the train branch and passed (0 production vulnerabilities); no second CI ran. After
the CI, the train branch took the test-only triage fix `9f1ca45` and the triage's `docs/KNOWN_ISSUES.md` entries
(`9cca23d`).

1. Train 11 assembly: a train 11 worktree and branch from main at CP-20 (`node_modules` by `cp -al` from `train10`),
   then a `--no-ff` merge of each item once it is ready: T10a, T11a, T11c, Q1, S1, D4b, D4c and B7f (states in the table
   above). A dry merge chain of the eight items on train 10 (`0d364a2`) was textually clean at 10:10 (the heads of that
   time). Seams to check: `StatusHost` (T10a changes `StatusHost.tsx`, D4b `StatusHost.module.css`); T10a's E2E test 3
   against T11c's 1.5 s tip quiet window; Q1's changes to `engine.ts`, `playwright.config.ts`, `package.json` and the
   string files (T10a also changes `en.ts`). Then one full CI, CP-21 and the merge.
2. B7f (smooth centrelines, head `85a0abf`; its gate runs as queue ticket 26 since 10:26) → gemini-4-neon
   review → the PRD §5.8 PDF-2 budget → train 11.
3. Disk: clean the regenerable output in `train10`, `q3-faults`, `d4a-tokens` and `b8-audio` once no registered worker
   is live there (the Q1 and D4b reviewers are registered in `d4a-tokens`, the T11c reviewer in `q3-faults`, the D4c
   reviewer in `b8-audio`) and train 11 has copied `node_modules` from `train10`.
4. After train 11: D4d, Q2, V1 Phase B and H1.
5. Then the R7 picks: C2, C8, C4, then C3 with C6 (specs, rulings and models on main since `c2d9813`; C6a, the codec
   flag bits C6 needs, merged with train 9).

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: SP1b (iPad Safari and the Home Screen app) needs his iPad later. Still needed from Kavin: H1's
  HTTPS origin added to the client, and the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
