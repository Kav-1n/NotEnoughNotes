# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, feature-complete (CP-19), on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity
claude-opus-5-5 (Orca dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-22 (merge
train 12, 2026-12-10) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) ·
**Release:** `release`, live at https://notenoughnotes.pages.dev · **Target:** tested PWA ≈ 2026-12-10 midday (± 1 day)

## Server state (2026-12-10 ≈ 02:00 UTC)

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
  with its fix round 1, D4c and S1 (merge train 11 `2d7fa0b`, CP-21). V1 Phase A and Phase B part 1, D4b, T12a, B7g, Q2
  with its fix rounds A and B, HF1, H1, T12b, D4d with its follow-up, HF2 with its O1 test fix, H2, the C2 pre-commit
  (`d57f646`), Q1 follow-up 2, Q2b, the `SelectionActionBar` test fix `bb9e71b`, the second full CI's test fixes
  `89acd71` and the menu landmark fix `8d02531` (merge train 12 `a19b1be`,
  CP-22). Release 1 (HF3, HF4b and HF6) merged into the integration branch before train 12 (`51097191`, then HF4b's
  re-check notes `41321cd1` and the ADR-0002 and ADR-0006 amendments `45864585`). Release 2 (HF4a and HF4d) merged after
  train 12 (`86967420`, then the refit byte-share re-measure `44c14b08`, test only, HF4d's review notes `4794cca0` and
  the ADR-0002, ADR-0003 and ADR-0006 amendments `7de5092e`). Research R7 merged (`82857c2`).
- **Release (Kavin's option A, 2026-12-09 14:32 UTC):** the `release` branch (made 14:33 at `8f1a050`) deploys to
  Cloudflare Pages Free at https://notenoughnotes.pages.dev and moves only on Kavin's say-so, after a green RC CI (a
  full CI on the candidate branch). It holds H2 and HF1 (`b2a3992`, pushed 18:45; the Cloudflare build failed at 18:47
  for an unknown reason while the same build passes locally, and the same-tree empty commit `280d8d6` deployed at
  18:57), HF2 (`4c226b7`, tree equal to the RC2-tested `cbad769`, deployed 19:01), release 1 (HF3, HF4b and HF6:
  `061e84c` from `Kav-1n/release-hf4`, pushed 23:58:53, deployed 23:59:50, preview `e205d133`; the live bundle carries
  HF3's "Draw a big circle" string) and release 2 (HF4a and HF4d: `4323cc33` from `Kav-1n/release-hf5`, pushed
  2026-12-10 01:04, deployed 01:05:47, live since 01:05 UTC, 20:05 EST on Dec 9; the live entry equals the commit's
  preview entry). `/about`, `/privacy` and `/terms` answer 200 with their own titles, `/privacy.html` redirects (308) to
  `/privacy`, and `/` is sent with `Cache-Control: no-cache`. The rest of train 12 is on the integration branch only;
  the next release move is release 3 below.
- **Queue policy (2026-12-09; 16 vCPU since the 04:05 UTC restart, 8 before; fitnessAppAttempt usually holds one of the
  two heavy slots):** merge trains and release candidates are the only full CIs (all 8 Playwright projects), run under
  `dbus-run-session` (CPU rules below). A task's pre-review gate is one queued run of the CI stages without E2E (format,
  lint, typecheck, tokens, coverage, build with the dist and bundle checks, deps, audit) plus its own E2E specs on the
  three full-suite projects (`webkit-landscape`, `webkit-portrait`, `chromium-landscape`: two B3e tests that assumed
  landscape first failed in train 9's final CI); D4a, D4b and D4c add the whole `chromium-landscape` project, and a
  brief that changes an `@layout` test adds `webkit-split`, `webkit-1024` and `webkit-pro13` (Q2b). Light checks while
  building (`scripts/check-changed.sh`); after a review's fix round, targeted checks only.
- **Bundle:** Initial JS 194.3 KB gz, editor chunk 226.5 KB gz on the integration branch after train 12
  (`a19b1be`; budgets 200 and 250 KB gz; after train 11: 193.6 and 225.8).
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
  only uses Lucide `pointer-off`, Ballpoint gets the new glyph, Fineliner `pen` (Lucide `pen-tool` since 2026-12-09),
  Graphite Pencil `pencil-line`, Focus mode `maximize` to enter and `minimize` on the exit puck. U2 presets approved
  (15:19 UTC) with the highlighter add label and the add row first in More. B8 audio check (22:00 UTC): a one-time
  notice after a reload or crash mid-recording (Resume recording, Dismiss), and the Recordings pill ships now, not in
  V1, in the recording pill's place above the page pill (B8 spec amendment). PDF export and handwriting picks
  (2026-12-09 00:08 UTC): 1A, after CP-19 a follow-up (B7f) writes the constant-width pens as stroked centrelines and
  simplifies outlines more (RDP ε 0.15 → 0.3 pt), then the PRD §5.8 PDF-2 budget is set to the measured sizes (the PRD
  §5.8 pins it to a named reference corpus per mix, `e5c11fe`; since B7g refits the filled outlines as closed cubics,
  `PDF-2` passes there: 463.13 and 328.94 B per stroke against 520 and 360, from 674.4 and 452.08 at CP-21, and 500.5
  and 319.2 with HF4a's outlines in release 2); 2A, the pencil exports as a solid soft stroke by default (grain later,
  no UI); 3A, keep TrOCR, record the IAM licence question and decide before any public release using Q1's comparison.
  Recorded in the PRD and ADR-0005 (`a9ceae6`), where the handwriting download is now 83 MB.
- **Owner picks (2026-12-09):** D4d's 11 after shots approved (13:58 UTC); they are the app chrome reference (D4a ruling
  10). The Fineliner glyph is Lucide `pen-tool` (13:58). Host: Cloudflare Pages Free with a `release` branch (option A,
  14:32). The library search hint is "Notes, ink, PDFs…" (option 1, 15:12). The crop zoom buttons use Lucide `minus` and
  `plus` (15:49). H2's legal-page wording approved before the 18:45 release push. Pen snap only for clear shapes bigger
  than handwriting (option a), with a tip pulse (HF3); the pulse look and the onboarding Exercise 4 title and hint
  approved at 21:11 (through Elilarasi). Scribble to erase (HF5): real data first, so the timing stays until he has
  recorded traces after release 1. Palms (HF4d, his proposal): outside a 1.5 s pen window, finger touches are judged as
  if Contact size were 112 pt, and One finger = Draw keeps today's rules. Tonight's hotfixes go out as soon as they pass
  review and CI.
- **Owner rules (2026-12-08):** anything UI related (design, front-end work, UI fix rounds, UI reviews) uses only
  claude-opus-5-5 or gemini-4-neon, one family authoring and the other reviewing; gemini-4-carbon may also do UI
  design, paired with claude-opus-5-5 (20:51 and 21:13 UTC, `MODEL_ROUTING.md`). Every icon or glyph we draw follows
  `iconography.md` §0, and Kavin sees a real-size sheet before it merges.
- **In flight** (states at 2026-12-10 02:00 UTC; no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see
  the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| V1 visual refinement and baselines (train 13) | gemini-4-neon `ctx_954b04be4d0a` (Phase B); fix round 3 `ctx_f1825fc434bc` (task `task_6ac915d8244e`) on the V1 builder's terminal `structworker_c9331cb7` (gemini-4-neon, as for Phase A and fix round 2); re-check claude-opus-5-5 `ctx_e8012b8a02af` (task `task_41120c6eab24`) | `v1-visual` / 5899 (now the HF4c review's) | moved to train 13 at 21:05: the fix round 2 re-check (claude-opus-5-5 `ctx_ed3e9e2c7657`, `f756ceb`) found FIX NEEDED (1 major: the 14.5em container query meant for 200 % text also matches at 100 % text in the 320 pt tool sheet; 3 minors, among them regenerating `settings-general-light-webkit-slim` after Q2b; 4 nits); fix round 3 merged train 12 `6f6fd12` into `v1-visual` (`c63d782`), then fixed them (`77533de`: the query is 13.75em (R1), 4 PNGs regenerated (R2, R4), the RV-A and RV-B tests (R3); tickets 156 and 158, 3 of 3 zero-diff) → re-check PASS (`268b308`, 22:05: 0 blockers, 0 majors; 1 minor, S1: the 320 pt sheet stacks from about 102 % text, not from 120 % as its CSS comment and the note say; 1 nit, S2, in the note) → train 13 (`4943bf36`, 00:32; S1 and S2 fixed in `8e4b539f`, 00:35) |
| C2 Selection export as SVG or PDF (R7 C2) | claude-opus-5-5 `ctx_8410bbc9b6d0` (task `task_23b9dd7824fb`); review gemini-4-neon | `c2-selection-export` / 5933 | from train 12 `d57f646` (the C2 pre-commit: the `SelectionApi.renderSelection` seam, and empty string regions for C2, C8, C3 and C6 in `src/ui/strings/editor.ts`), branch `Kav-1n/c2-selection-export`; coordinator path grant (19:29): C2 may edit `src/workers/export.ts` so the worker routes `'export.buildSvg'` as well as `'export.build'` (spec Deliverable 6); ruling A: the PNG export drops typed text because `renderSelection` draws only the canvas-layer kinds, so the PNG ships on the seam with a KNOWN_ISSUES entry until C2b, which must land before the release that carries C2; built (`7be21c2`, note `33c6ac3`, 22:21; gate ticket 162 green; +0.00 KB gz on the library entry, +3.98 KB gz on the lazy export and worker chunks) → gemini-4-neon review PASS (`293bfa3`, 22:42: 0 blockers, 0 majors; 2 minors: a 134 ms main-thread stall while the PNG of 512 strokes renders, and Cancel does not stop a PNG mid-render; 3 nits) → train 13 (`0a33fe78`, 00:35) |
| C2b typed text in the selection PNG, Copy PNG and the drag preview (C2 ruling A) | claude-opus-5-5 `ctx_251a37214c05`; review gemini-4-neon | `c2b-text-canvas` / 5958 | from C2's `33c6ac3`, branch `Kav-1n/c2b-text-canvas`; built (`5f5e12f8`, 00:32: a canvas draw for the text kind in `renderSelection`, Copy PNG and the move, resize and rotate preview; the C2 review's minor 2, Cancel checked around the selection PNG, and nit 3 fixed; minor 1, drawing only the crop rect, deferred) → gemini-4-neon review PASS (`4781ae17`, 00:51: 0 blockers, 0 majors, 1 minor, 2 nits) → train 13 (`029dd895`, 00:56; the ARCHITECTURE §6.5 amendment `1e34a3d9`); the coordinator cancelled the builder's CI (ticket 196), as train 13's full CI covers C2b |
| C8 Tool lock and Option-drag duplicate (R7 C8) | gemini-4-neon `ctx_be2e43c8a66e` (task `task_fb7e334ef718`), fix round 1 `ctx_5b665c0aebef` (task `task_0c868924b9c1`), fix round 2 `ctx_296ac9e8c7ba`, fix round 3 `ctx_58feb2180b00`; review claude-opus-5-5 `ctx_630039485d81`, re-check `ctx_91946b24249c` (task `task_5bdb7d0eaf24`), re-check 2 claude-opus-5-5 `ctx_2e45618482d9` (task `task_84e1daf121cd`), re-check 3 claude-opus-5-5 `ctx_7aa5bc9c1b56` (task `task_ce5639c55981`) | `c8-tool-lock` / 5934 | built from train 12 `d57f646` (`9a5f022`, 20:22), branch `Kav-1n/c8-tool-lock`; review FIX NEEDED (`fad9bd7`: 0 blockers; 2 majors: F1, unlocked Text goes back to the previous tool inside the capture-phase `pointerdown` that ends the edit, and F2, the *Keep tool selected* menu's hard-coded 232 px width, so the branch's own `@layout` test fails on `webkit-slim`; 6 minors, 7 nits) → fix round 1 done (`206ae808`, 23:56; gate ticket 184: format, typecheck, lint, 705 Vitest tests in 64 files and 14 of 14 Playwright tests on `chromium-landscape` and the four WebKit viewports passed) → re-check FIX NEEDED (`4e53a5f2`, 00:25: 0 blockers, 0 majors, 2 minors, 6 nits; R1, the N4 row and owner step 1 promise a return that a finger tap does not give) → ruling 10 amended (Kavin chose option A): a finger never ends an edit at `pointerdown`, so a finger scroll or pinch keeps it, and a completed finger tap on empty paper ends it; unlocked Text then returns to the previous tool and places no box, and locked Text places a new box (B5) → fix round 2 done (`92754630`, 01:01: the amended ruling 10 and R1 to R8; 708 Vitest tests in 64 files; editor chunk +2,104 B gz over `d57f646`, within the +2.3 KB now accepted; library entry +83 B) → re-check 2 FIX NEEDED (`db9faddc`, 01:23: 0 blockers, 1 major, 0 minors, 1 nit; R9, a one-finger scroll while editing still ends the edit, as B5 does by ADR-0006 §3, and with Text unlocked switches to the previous tool, a return that fix round 1 added; R10, stale lines in the note) → ruling 10 amended again (coordinator, 01:24): a one-finger scroll while editing ends the edit, as B5 does, and the tool stays Text, locked or not; a pinch keeps the edit and every tap case stays as in fix round 2 (keeping the edit through a scroll needs a recognizer change, a later task) → fix round 3 done (`d1a9ec66`, 01:39: R9 in `src/features/text/controller.ts`, where a blur while a touch is down, or less than 150 ms after the last touch lifts, ends the edit and keeps Text; R10 in the note; the pin badge moved off the button glyphs, without its white circle, as Kavin asked when he approved the four phrases (11 shots, `.shots/C8/pin-v2-*`; contrast 5.73:1 or more, as reported); editor chunk +2,225 B gz over `d57f646`, within the +2,355 B limit) → re-check 3 (due 02:30) → train 13; Kavin was asked for his OK on the new pin shots at about 01:40, and C8 reaches the live app only after it; a one-time pin hint comes in a later round |
| HF4c finger gestures and palm rejection that fail in notes but not on the Test Pad (hotfix) | gemini-4-neon `ctx_452768bca10c` (task `task_6cd5bbf74da7`), fix round 1 `ctx_12aef75ae413` (task `task_2225905804d5`); review claude-opus-5-5 `ctx_3595ddeb7c5a` (worktree `hf4c-review`, port 5899); re-check claude-opus-5-5 `ctx_0f32df8b1782` | `hf4c-notes` / 5895 | from Kavin's data (21:17 to 21:29 UTC, `4c226b7` in a Safari tab: Contact size 80 and the Test Pad never failed; in notes, scroll, pinch and the two-finger tap fail, and 112 pt was better but not reliable), plus HF4b review findings 5 and 6; from `bd8e848`, branch `Kav-1n/ipad-hotfix-4c`; findings (`4ad91fc`, 21:55), fixes for ranks 2 to 6 with tests (`b72bfd0` to `902ea86`, note `349c3fa`, 22:19), a lasting-wedge probe and static audit (`323d655`, 22:32: no stuck overlay in 25 cases; mixed clocks in `shield.ts` and `router.ts`), HF4b's fix round merged (`e09e100`, 22:39) and the clock fix (`b42c6ef`, 22:43: the grazing timer and the pen lockout run on the event clock) → review FIX NEEDED (`00cbc7d`, 23:51, at `9236e97`: 1 blocker, `b72bfd0`'s 2 s stale-pen expiry cuts a still Pencil's stroke when a touch lands and makes `routerInvariants` flaky; 2 majors, a ghost finger (rank 4) when a text-box touch lifts outside the viewport, and rank 3's 75 ms size-reject cancel loses pinches; 6 minors, 4 nits; `e09e100` and `b42c6ef` can ship); an addendum (`19361da3`, 00:22) adds finding 14, a major: the rank 6 E2E fails 4 in 10 (6 of 10 passed at `9236e97`, ticket 186), as the tap depends on which of two timers runs first → fix round 1 finished (note `e66ba015`, 01:18: `b72bfd0` reverted in `607e858c`, `Kav-1n/ipad-hotfix-4d-solo` merged as `a114b21e`, finding 14 fixed in `97f926de`; gate ticket 199, 01:11 to 01:17: 56 passed and 22 skipped, then the rank 6 test 10 of 10) → claude-opus-5-5 re-check `ctx_0f32df8b1782` (due 03:15; its queued E2E run, ticket 202, passed at 01:23) → RC CI (an early RC runs on the candidate `Kav-1n/release-hf6`, `040deca8`, since 01:45: tickets 203 and 204) → release 3 (release 2 plus HF4c, with HF7 and HF8 if they pass in time; about 05:30 to 06:00 UTC or in the morning) → the integration branch (HF4c's ADR-0006 text is ready) |
| HF5 scribble to erase at slower speeds (hotfix) | claude-opus-5-5 `ctx_6d1773e5c93a` (task `task_b972bd920264`); review gemini-4-neon | `hf5-scribble` / 5946 (after HF3) | from `59794dc` (HF3's reviewed head), branch `Kav-1n/ipad-hotfix-5`; done with the change held (`8106abe`, a test-only sweep and false-erase corpus; note `1862521`, 22:20): no slower window is safe, because every longer window also lets zigzag handwriting erase the ink under it; Kavin chose real data first, so the timing stays and he records traces after release 1 (its 00:05 message asks him for slow scribble recordings); the proposed ADR-0006 §4 text keeps 700 ms; two older false erases, undone in one step, are in KNOWN_ISSUES since train 12 (a fast narrow w or v, or a joined W or M, over ink erases it: 103 of 3,024 runs; hatching inside an open circle erases the circle: 3 of 420); the sweep and corpus (test and docs only) are in train 13 (`4fd97df3`) → the change waits for Kavin's traces |
| HF7 the "Add new page" card at the end of a note does nothing in the Home Screen app (hotfix) | claude-opus-5-5 `ctx_b64627920420`; review gemini-4-neon | `hf7-addpage` / 5950 | from Kavin's report on release 2 (in the Home Screen app, a tap on the card adds no page and shows no flash; in a Safari tab it works; his answers to five questions are pending and only add retest detail, Blockers), branch `Kav-1n/ipad-hotfix-7` from `e66ba015` (HF4c's fix round 1 head); phase 1 found the cause: the router's touch guard (`src/engine/input/router.ts`) prevents every `touchstart` in the viewport, so a finger tap on the card's buttons gets no click → ruling A (coordinator, 01:47): a deliberate finger tap, in every One-finger drag mode, or a Pencil tap presses the card's two buttons; the palm layers stay as they are, and each press adds exactly one page → phase 2 due 03:15 (latest 03:30) → gemini-4-neon review → release 3 if it passes in time |
| HF8 the helper line under the Contact size slider (hotfix) | gemini-4-neon `ctx_26a800ac5ed3`; review claude-opus-5-5 | `hf8-contact-hint` / 5957 | Kavin approved the proposed line word for word (sent at 01:07 with release 2's retest steps); branch `Kav-1n/ipad-hotfix-8` from `4323cc33` (release 2), under the slider in Settings › Gestures › Palm rejection, no engine file; built (`6e18d7e4`, 01:56: the line is linked to the slider with `aria-describedby`, with unit, copy-drift and E2E tests) → claude-opus-5-5 review (due 02:45) → release 3 on PASS |
| Q2c Q2b re-check follow-ups R1 to R3 (one row or one column for segmented groups at 320 pt, a coach card scroll cue, a redundant test branch), sheet menus clear of toasts (M1; it closes the known issue on action toasts over sheet menus at 320 pt) and the menu landmark review's m1, m2, n1 and n2 (a PageNavigator menu test, one shared landmark helper, two nits) | gemini-4-neon `ctx_dff5a6ae2d96`; re-check claude-opus-5-5 `ctx_03fa2604a2ed` | `q2-a11y` / 5896 | branch `Kav-1n/q2b-audit`; merged train 12 `8d02531` (`f1b8d6ee`) and `v1-visual` at `268b308` (`fce462ac`), both at 23:27; built (`ccd8dd0c`, `f6691d9c` and note `948e3e60`, 01:19: segment groups in one row or one column, sticky coach card actions, toasts drop below a sheet while a menu in it is open, one shared `closestLandmark` helper, PageNavigator menu tests, and the two slim Settings General baselines regenerated); gate ticket 198 (format, typecheck, lint, 85 unit tests, `build:e2e` and the visual baselines) passed but for those two baselines, and ticket 201 regenerated them (01:18: 19 passed, 15 skipped) → claude-opus-5-5 re-check (due 03:00) → train 13 |

- **Hotfix releases (Kavin: push items as soon as they pass review and CI):** release 1 (HF3, HF4b and HF6, `061e84c`)
  went live at 23:59 after RC A (ticket 182: every stage passed) and RC B (ticket 183: `b8-audio:597` on 4 WebKit
  projects, the known failure T12a fixes in train 12, and `hf2-ink-sharpness:497` on `chromium-landscape`, which passed
  on a re-run); Kavin got its retest steps at 2026-12-10 00:05. Release 2 (HF4a and HF4d without HF4c, `4323cc33` from
  `Kav-1n/release-hf5`) went live at 01:05 UTC (20:05 EST on Dec 9) after HF4d's review passed (phase 2, `5b2c7d04`),
  RC2 A (ticket 191: every stage passed; 5,024 unit tests; shard 1: 385 passed) and RC2 B (ticket 192: shard 2, 363
  passed and 1 failed, `s1-security:1022` on `webkit-portrait`, the known thumbs-worker flake, which passed 3 of 3 on a
  re-run; shard 3, 413 passed and 1 failed, `b8-audio:597` on `webkit-split`, the known failure that T12a fixes); Kavin
  got its retest steps and a proposed helper text for the Contact size slider at 01:07. His retest passed at about
  01:19: the white cuts are gone in new and old notes, 10 one-finger scrolls and 10 flat pinches were smooth with the
  Pencil away, the palm tests were clean, and HF3's shape snap and the straight highlighter work; two slow scribble
  traces for HF5 are still to come. He approved the helper text word for word (HF8). Release 3 adds HF4c after its
  re-check, and HF7 and HF8 if they pass in time, about 05:30 to 06:00 UTC or in the morning; its candidate is
  `Kav-1n/release-hf6` (`040deca8`, 01:45: release 2 plus HF4c's `e66ba015`), where an early RC runs (tickets 203 and
  204). HF5's change waits for Kavin's traces. Each release goes out after one RC CI under `dbus-run-session` on a
  candidate branch, then merges into the integration branch with its ADR amendments, as releases 1 and 2 did; HF4c's
  ADR-0006 text is ready for release 3.
- **Train 13 (`Kav-1n/train-13`, worktree `train13`, made 2026-12-10 00:25 from `a19b1beb`):** so far V1 (`4943bf36`; S1
  and S2 fixed in `8e4b539f`), HF5's sweep and corpus (`4fd97df3`), C2 (`0a33fe78`), the release 2 candidate
  (`3509c3dc`; its `budget.test.ts` conflict was resolved by re-measuring on the merged tree: 500.5 B per stroke for the
  variable mix against `PDF-2`'s 520 B, and 319.2 B for the uniform mix against 360 B), the refit byte shares
  re-measured after HF4a (`8b5b50b0`, test only), C2b (`029dd895`) with the ARCHITECTURE §6.5 amendment (`1e34a3d9`) and
  the integration branch at `7de5092e` (`77ad71a4`, 01:15; local, not pushed). Next in it: C8 after its re-check 3, Q2c
  after its re-check, the train 13 KNOWN_ISSUES update (being drafted), then one full CI. C4 starts on train 13 after
  the C8 merge (once re-check 3 passes) and the HF8 merge: its brief is being drafted, gemini-4-neon builds it on port
  5935, and claude-opus-5-5 reviews it. C3 and C6 follow C4 (specs, rulings and models on main since `c2d9813`; C6a, the
  codec flag bits C6 needs, merged with train 9). Planned follow-ups: the HF4d follow-ups task (from its review), T13a,
  T13b, Q1 follow-up 3 and the H1 follow-up. Models, reviewers and ports in `docs/TASKS.md`.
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
- **Full CI and RC CI (since 2026-12-09 19:13 UTC):**
  `ci-slot.sh -p <port> -r <dir> -c 'timeout 5400 dbus-run-session -- npm run ci'`. The E2E browsers abort when the
  owner's last login session closes and takes the user's D-Bus with it (linger is off); a private session bus keeps them
  running.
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

**Train 12 merged (CP-22, 2026-12-10 00:24 UTC):** `a19b1be` merges `Kav-1n/train-12` (worktree
`train12`, made 12:03 from `0818570`; `6f6fd12`, then the test fixes, the menu landmark fix and the KNOWN_ISSUES commit)
into the integration branch; release 2 merged after it (`86967420` to `7de5092e`), and the CP-22 docs commit follows
them there. It brings V1 Phase A and Phase B part 1, D4b, T12a, B7g, Q2, Q2b, HF1, H1, T12b, D4d, HF2, H2, Q1 follow-up
2 and the C2 pre-commit (`docs/CHECKPOINTS.md`, CP-22); HF1, H2 and HF2 were live on `release` (`4c226b7`) before it,
and the integration branch already held release 1 (`45864585`). The rest of V1 moved to train 13 at 21:05, after its fix
round 2 re-check found FIX NEEDED. `PDF-2` now passes on the reference corpus, and `e2e/b8-audio.spec.ts:597` (the train
11 CI failure) is fixed by T12a. The first full CI, on `6f6fd12` (ticket 155, port 5952), failed at stage 5: 6 tests in
`SelectionActionBar.test.tsx` did not expect Q2b's new name for the More menu's control group. After the test-only fix
`bb9e71b`, the second full CI (ticket 160, 21:28 to 22:57) passed stages 1 to 6 and failed at stage 7, E2E: 1,256
passed, 15 failed, 118 skipped (73.9 min), so the queue skipped stages 8 and 9; the coordinator ran them directly on
`89acd71`, and both passed (`check:deps`: 597 packages, 105 runtime, 35 licence notices; the audit exited 0 with 4
moderate advisories, the known `workbox-build` chain, below the gate). The 15 failures, in 7 tests, needed test fixes
`89acd71` plus one small product fix, the menu landmark (`d4d-contrast:427`, `8d02531`),
verified by a targeted re-run of 9 spec files on all 8 projects through the queue (ticket 187):
203 passed, 0 failed, 35 skipped on `8d02531` (23:57 to 00:20 UTC).
The fixes change the tested tree, and the merge combines it with release 1, so this is an exception to the merge rule
(Rules on the server): the coordinator's call, with no third full CI.

1. C8: fix round 3 is done (`d1a9ec66`, 01:39): on the coordinator's 01:24 ruling, a one-finger scroll while editing
   ends the edit and keeps Text, locked or not (keeping the edit is a later recognizer task); R10 is fixed in the note,
   and the pin badge moved off the button glyphs. Re-check 3 (claude-opus-5-5 `ctx_7aa5bc9c1b56`, due 02:30), then train
   13. Kavin was asked for his OK on the new pin shots at about 01:40, and C8 reaches the live app only after it
   (Blockers); a one-time pin hint comes in a later round.
2. HF4c: fix round 1 finished (note `e66ba015`, 01:18; gate ticket 199 passed); claude-opus-5-5 re-checks it
   (`ctx_0f32df8b1782`, due 03:15), then release 3 (release 2 plus HF4c, with HF7 and HF8 if they pass in time) goes out
   after one RC CI, about 05:30 to 06:00 UTC or in the morning, and merges into the integration branch with its ADR
   amendments (HF4c's ADR-0006 text is ready), as releases 1 and 2 did. Its candidate, `Kav-1n/release-hf6`
   (`040deca8`), has an early RC running (tickets 203 and 204). HF5's change waits for Kavin's traces.
3. HF7 and HF8, for release 3: claude-opus-5-5 (`ctx_b64627920420`) found why the Add new page card does nothing (the
   router's touch guard blocks the click a finger tap would give) and builds ruling A (due 03:15, latest 03:30), then
   gemini-4-neon reviews it; Kavin's answers to the five questions only add retest detail. gemini-4-neon
   (`ctx_26a800ac5ed3`) built the Contact size helper line Kavin approved (`6e18d7e4`, 01:56), and claude-opus-5-5
   reviews it (due 02:45). Each joins release 3 if it passes in time.
4. Q2c: built (`948e3e60`, 01:19; gate tickets 198 and 201 passed once the two slim Settings General baselines were
   regenerated); claude-opus-5-5 re-checks it (`ctx_03fa2604a2ed`, due 03:00), then train 13.
5. Train 13 (`77ad71a4` so far): the KNOWN_ISSUES update (being drafted), then one full CI under `dbus-run-session`,
   then the merge into the integration branch.
6. C4 starts on train 13 after the C8 merge (once re-check 3 passes) and the HF8 merge: its brief is being drafted,
   gemini-4-neon builds it on port 5935, and claude-opus-5-5 reviews it; its switch copy waits for Kavin's answer
   (Blockers). C3 and C6 follow C4 (specs, rulings and models on main since `c2d9813`; C6a merged with train 9). The
   HF4d follow-ups task, T13a, T13b, Q1 follow-up 3 and the H1 follow-up join when the schedule has room (rows in
   `docs/TASKS.md`).
7. Dotted strokes: wait for Kavin's trace and his five answers (asked 17:30 UTC through Elilarasi); his two trace
   exports at 21:17 to 21:29 came back empty, so HF6 added an Export ink trace row (live with release 1). The fixes
   follow, beading from tiny backtracks first (the dotted-strokes report).
8. Disk (15 GB free at 01:55): the regenerable output of `b7-pdf`, `d4a-tokens`, `h2-legal`, `ipad-hotfix`,
   `release-hf1` and `release-hf2` went at 23:10 (about 0.5 GB freed; hard links). Next, once no registered worker, CI
   ticket or queued run uses them (heads in the integration branch): `hf3`, `hf6-trace`, `release-hf4`, `ipad-hotfix2`,
   `d4b-library`, `d4d-handoff`, `t12a-audio`, `b7g-pdf`, `t12b-ui`, `h1-deploy`, `q1-perf` and `train12`, and release
   2's `hf4a-ink`, `hf4a-review`, `hf4b-gestures` and `release-hf5` (`v1-visual` stays until train 13 merges, and
   `q2-a11y` for Q2c). Keep `d4d-handoff/.shots/D4/after2/` (the 11 approved D4d shots) unless
   `docs/design/reference/d4-chrome/` holds them.

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: SP1b (iPad Safari and the Home Screen app) needs his iPad later. Kavin does the Google Console
  steps and the Cloudflare variable himself (14:32, `docs/DEPLOY.md` §4.3): check with him that the release origin
  https://notenoughnotes.pages.dev is on the OAuth client and `VITE_GOOGLE_CLIENT_ID` is set in Cloudflare Pages. Now
  that H2's pages are live, Branding and Publish (Production) can follow, before a public release.
- Real-iPad checks with `docs/IPAD_CHECKLIST.md` (H1): Pencil latency and feel, palm rejection, Stage Manager safe
  areas, and a re-check of S3-8 (finger gestures) and S3-9 (ink sharpness) once the hotfix releases are live. On
  `4c226b7`, finger gestures and palm rejection still failed in notes while the Test Pad passed (Kavin, 21:17 to 21:29
  UTC; HF4b, HF4c and HF4d); releases 1 and 2 are live, and Kavin got their retest steps at 2026-12-10 00:05 and 01:07
  UTC. Release 2's retest passed at about 01:19 (no white cuts; 10 one-finger scrolls and 10 flat pinches smooth with
  the Pencil away; palm tests clean).
- Release moves: each needs Kavin's OK (option A); for tonight's hotfix releases he asked us to push as soon as items
  pass review and CI (releases 1 and 2 are live; release 3 follows).
- C8: Kavin's OK on the moved pin badge (he approved the four phrases and asked for the badge to move off the Text box
  T; fix round 3 made 11 new shots, and he was asked for his OK on them at about 01:40); C8 goes into train 13 either
  way, but reaches the live app only after his OK.
- C4: Kavin's answer on its copy, asked at about 01:37: OK for the switch title "Alignment guides", and one of three
  lines under it or his own words (C4 comes in a later train, not release 3).
- HF7: Kavin's answers on the Add new page card, asked through Elilarasi at about 01:30: does a full close and reopen of
  the Home Screen app fix it; do Choose template and the toolbar's Add page work; finger or Pencil; new or old notes;
  and an ink trace if it still fails. The fix (ruling A) is being built anyway, so his answers only add detail to the
  retest.
- Dotted strokes: Kavin's trace and five answers (asked 17:30 UTC); the fixes wait for them.
- Scribble to erase (HF5): Kavin's two slow scribble traces (asked in the release 1 message, 2026-12-10 00:05 UTC) are
  still to come; the change waits for them.
- H2: the copy for an in-app link to the privacy page needs Kavin's OK (`docs/KNOWN_ISSUES.md`).
- `AGENTS.md` mission line: the visual identity still names the old palette; the update to the neutral greys and the
  `docs/design/reference/d4-chrome/` reference waits for Kavin's OK.
- Optional: linger for the server account (a host change, needs Kavin's OK); `dbus-run-session` already keeps the CI
  browsers running.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
