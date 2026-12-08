# V1-review — Independent review of task V1

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **claude-sonnet-5-5 (high)**; you are
**gemini-4-neon (high)**, a different model family on purpose. Today is the date in your brief. Review as the student
who opens the app on an iPad in portrait, in landscape and in a 320 pt Slide Over, in light and in dark, and wants the
page to be almost all canvas, and as the engineer who will maintain the visual baselines. V1 owns the visual
refinement loop: the string-catalog fold into `docs/design/ia.md` §8, the design-doc reconciliation, the UI polish
items, the PRD §10 Visual Craft assertions, and the committed WebKit `toHaveScreenshot` baselines.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/v1-visual` (branch
  `Kav-1n/v1-visual`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. WebKit only
  where Safari behaviour matters, under `nice -n 10`.

## Hard rules

- **Read-only** except one file: `docs/notes/V1-review.md`. Do not edit source, tests, baselines or configs; do not
  stash, reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): V1 review`.
- Probe scripts and your own screenshots go in `/tmp/nen-v1r/`. **Exception for probes:** to run your own tests
  against the real modules, you may create temporary test files inside the worktree (name them
  `src/ui/strings/__probe__*.test.ts`), run them with `npx vitest run <file>`, and delete them immediately. Before
  you commit, `git status --short` must show nothing but your review file (a spec run must not leave changed PNGs:
  run it without `--update-snapshots`, and `git status` afterwards).
- No logins, no deploys, no network services that need accounts. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/V1.md` (the contract, including "Coordinator rulings (2026-12-08)" `R1`..`R7`; the
   rulings override the text above them) and the author's note `docs/notes/V1.md`.
3. The sections the spec names: PRD §3.2, §5.2 (`TOOL-1`, `TOOL-2`), §7.2, §10 (Visual Craft row); ADR-0007 §5;
   `docs/design/README.md`, `tokens.md`, `ia.md` §8, `components.md`, `iconography.md`, `toolbar-rows.json`,
   `screens/01-library.md` through `12-help-splash.md`; `docs/design/reference/visual-direction.png` and
   `docs/design/mockups/*.png`; `docs/KNOWN_ISSUES.md`. Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file, tests included. Open the reference image and the mockups before the code.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result from `docs/notes/V1.md`,
   check that it ran on the head you review (or on a head whose non-docs tree is identical) **and after** B3e, Q1, Q3
   and S1 had merged (`R1`), and record it. If it is missing or stale, say so; the coordinator queues one.
2. **Deliverables:** check every numbered deliverable (D1 to D4 and the 13 items of D2), every acceptance checkbox,
   every ruling `R1`..`R7`, and every listed test in `V1.md`: done, partly done or missing, with file:line evidence.
3. **Defects, highest value first:** a screen that looks wrong in a screenshot you took (clipped, overlapping,
   unreadable, off-palette, cluttered chrome); canvas share below the PRD §10 gate; clipping or horizontal overflow
   between 320 and 1366 pt; placeholder or lorem text in the UI; a non-deterministic baseline (two runs differ); a PNG
   over its size limit; CI able to update snapshots; an edit to `docs/PRD.md`, `src/storage/**`, `src/sync/**`,
   `src/ink/**` or `src/engine/**`; a token hex change or icon swap that was not proposed and approved (`R3`); a
   `src/ui/strings/en.ts` key not folded into `ia.md` §8.
4. **Focus for V1.** Prove each claim with your own probe, and **look**: take your own screenshots and view them, do
   not rely on the author's assertions or `.shots/V1/` contact sheets alone.
   - **The look (AGENTS.md visual identity, PRD §3.2, §7.2, `visual-direction.png`):** run the app (`npm run
     build:e2e`, then Playwright against `vite preview`; never a dev server) and screenshot Library, Editor resting,
     Focus Mode, Tool Options, Settings and the Smart View sheet in light and dark at `1180×820`, `820×1180` and
     `320×800`. Compare each with the reference and the screen specs. Judge: lavender accent `#9373D1` (light `#BCA5F2`)
     used sparingly; light surface `#F8F7FC`; dark surfaces `#222129` and `#191820`; a calm minimal editor with
     maximum writing space and no cluttered toolbars; consistent radii, spacing and type; nothing that looks like a
     clone of Notability or Goodnotes. Save the images in `/tmp/nen-v1r/` and name each defect by screen, theme and
     width. Taste is subjective: report what is objectively off (misaligned, clipped, low contrast, inconsistent with
     the tokens or the screen spec) as defects, and anything else as a question, not a defect.
   - **PRD §10 Visual Craft gate (D3):** canvas share `>= 90%` at `744–1366 pt` and `>= 85%` at `320–743 pt` resting
     (spec D3 item 1; `R1` leaves it unchanged), and `>= 95%` in Focus Mode at every width. Re-measure with your own
     probe (union of painted chrome outside `main, [data-paper], .nen-skip-link` over `innerWidth * innerHeight`) at
     `320, 375, 507, 744, 820, 1024, 1180, 1366` and compare with the author's numbers. Zero clipping and zero
     horizontal overflow at the 15 widths listed in D3 item 2, light and dark: `scrollWidth <= innerWidth`, zero
     `clippedInteractive`, `smallTargets`, `edgeViolations` and `windowControlViolations`, and the truncation check on
     buttons, pills, tabs and segmented controls. Mutation-check: widen a label in a scratch copy and the check must
     fail.
   - **Phases (`R1`):** Phase A (D1, D2 items 1–9 and 13, D3 scaffolding) edits no UI files and leaves
     `// region Q2` in `en.ts` untouched; Phase B (D2 items 10–12, D3 assertions) starts only after Q2 and V1's merge of
     the integration branch; the D4 baseline shoot and final CI come after B3e, Q1, Q3 and S1. Check `git log` order
     and the commit that first touches a baseline PNG against those merges. A UI edit in a Phase A commit is a defect.
   - **D1 catalog fold:** every `en.ts` key has its exact copy in `ia.md` §8 and vice versa. Write a probe that
     parses both and diffs keys *and* copy; confirm `strings.test.ts` fails when one key is removed from either side
     (scratch copy). `// src:` comments point to `docs/design/ia.md §8`; key counts quoted in the spec (`U1` 29, `B1b`
     36, `B9` 56, and so on) match the note.
   - **Item 13 rejections (`R2`):** the three rejections stand and nothing in the diff implements them: the B2w
     default-deletion rule stays ADR-0003 §1 behaviour (device-setting rows deleted at default), explicit export of a
     trashed notebook stays a D7 path, and `ALMOST_FULL_FREE_RATIO = 0.1` is unchanged (`grep`).
   - **Icon policy and `chevron-up` (`R3`):** every icon swap (D2 item 10) uses a Lucide (ISC) glyph, was proposed in
     the note and approved by the coordinator; a custom SVG appears only where Lucide has nothing suitable and says
     why; the licence of each new glyph is recorded; `chevron-up` (a U1 exception from the B3 fix round) is recorded
     in `docs/design/iconography.md`, together with `square`, `crop` and `pencil-line` (item 8). Open the 4-segment
     Pen Type control in your screenshot at 20×20 pt and judge whether `pencil` and `pencil-line` are
     distinguishable. No token hex change appears in the diff; any proposal is only in the note.
   - **D2 doc items 1–9 and 11–12:** diff each named doc against its source of truth: hold-delay `400–1200 ms`, step
     `50 ms`, default `500 ms` against `GESTURE_RANGES['hold.delayMs']` and ADR-0006 §5; Page Navigator `320 pt`
     against `tokens.json` `size.sidebarWidth`; the unshipped `Rotate page` and `Move to another notebook` rows
     removed; no pinned Radial button; `SelectionActionBar` offset `14 pt`; `H1 / H2 / H3 / Body`; install title
     `Add to your Home Screen` exactly as `onboarding.installTitle`; future-stroke opacity `0.25`; `MoreMenu`
     grouping consistent across `MoreMenu.tsx`, `toolbar-rows.json` and `02-editor.md` §3. Splash wordmark CLS below
     `0.001` on Library handover (measure with a `PerformanceObserver` probe on WebKit or Chromium and say which).
   - **R4 baselines:**
     - **Config values:** `playwright.config.ts` `expect.toHaveScreenshot` is exactly `scale: 'css'`,
       `animations: 'disabled'`, `caret: 'hide'`, `maxDiffPixelRatio: 0.002`, `threshold: 0.2`, with no larger
       per-case override except a flaky case that carries its own threshold and a note.
     - **Sizes:** `find e2e/v1-visual-baselines.spec.ts-snapshots -name '*.png' -size +250k` is empty (each PNG under
       250 KB; hard limit 1 MB); `du -sc` total at most 15 MB; about 50 PNGs; if over budget, the dark 320 pt variants
       were dropped first. Record the count, the largest file and the total.
     - **Determinism:** run the baseline spec **twice** on one WebKit project (for example `webkit-landscape`, under
       `nice -n 10`, one spec file so no queue is needed) without `--update-snapshots`; both runs pass with zero
       diffs and `git status --short` shows no changed PNG afterwards. The cases freeze the clock
       (`2026-12-06T14:30:00Z`), seed fixed IDs and timestamps, await `document.fonts.ready` and call
       `settleTransitions`. Also screenshot the same state twice in a probe and compare the bytes.
     - **WebKit only:** the baseline spec is excluded from Chromium projects with `testIgnore`, each case is pinned to
       one project, and the four WebKit projects are `webkit-landscape`, `webkit-portrait`, `webkit-split` and
       `webkit-slim`. `grep` shows `--update-snapshots` only in `e2e:baselines:update`, never in `ci`, `ci-slot.sh` or
       `.github`. The two scripts `e2e:baselines` and `e2e:baselines:update` exist as written.
     - **Matrix:** every baseline in the D4 item 3 list exists for the stated themes and sizes. Open at least eight
       PNGs, light and dark, and judge them as the look probe above; a baseline that captures a spinner, a caret, a
       toast mid-animation or the wrong screen locks a bug in (defect).
   - **`R5` PRD untouched:** `git diff <base>...HEAD -- docs/PRD.md` is empty; the Amendment Log order fix is a
     proposal in the note.
   - **`R6` config limits:** the `playwright.config.ts` diff touches only `expect.toHaveScreenshot`,
     `snapshotPathTemplate` and `testIgnore`; Q1's `@perf` exclusions survive if Q1 merged first.
   - **`R7` placeholder scan:** the test scans string values only (catalog values and rendered text), whole-word and
     case-insensitive; `To-do` passes; a key name or code comment never fails it. Probe it with a catalog value
     `"Lorem ipsum"`, `"TBD"`, `"Coming soon"`, `"To-do"` and an input `placeholder="Search"` attribute: only the
     first three fail. Run the scan over rendered text on every route, not only the catalog.
   - **Accessibility and layout:** axe clean in light and dark themes at `320`, `507`, `1024` and `1366 pt`; all
     targets `>= 44×44 pt`; VoiceOver names from the string catalog (V1's polish must not drop an `aria-label` that Q2
     added; diff Q2's `// region Q2` keys against the end state); zero horizontal overflow at 320 pt; every new `en.ts`
     key carries a `// src:` comment; no package added to `package.json`.
5. Where you claim a bug, prove it: a failing input, a quoted line, a screenshot path, or a short script you ran.

## Output: `docs/notes/V1-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The CI result you took, with the head it ran on.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line** or
  screenshot path, **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad rendering, Safari font metrics on hardware and
  Retina scaling differences from Linux WebKit always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.

## Coordinator rulings for this review (2026-12-08)

- Spec ruling R8 (RT4b question 5): the canvas-share gates are `>= 90%` at 744–1366 pt, `>= 85%` below 744 pt
  (reported honestly) and `>= 95%` in Focus Mode; PRD §10 was amended to match, so a share between 85% and 90% below
  744 pt is not a defect.
- Spec ruling R9 (RT4b question 3): you may run the baseline spec directly on one WebKit project under `nice -n 10`
  with `--workers=2`, at most twice in a row (the determinism check). Anything more goes through the queue.
