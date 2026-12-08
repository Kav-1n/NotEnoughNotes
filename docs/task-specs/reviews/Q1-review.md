# Q1-review — Independent review of task Q1

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-neon (high)**, a different model family on purpose (owner UI rule, 2026-12-08: the HUD is UI).
Today is the date in your brief. Review as the
student who writes fast cursive on a 3,000-stroke page and opens a 500-page PDF on a real iPad, and as the owner who
will trust these numbers to decide whether the app ships, and as the engineer who will maintain them. Q1 owns the
PRD §10 **Ink & Perf** gate: the `npm run bench` runner, deterministic fixture generators, the benchmark matrix
`P-WET`..`P-AUD`, the Perf HUD and trace export (`INK-9`), `docs/perf/ipad-protocol.md`, and the few pre-approved
hot-path fixes.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/q1-perf` (branch
  `Kav-1n/q1-perf`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`, `5895`), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, `npm run bench`, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. Vitest at
  most `--maxWorkers=2`, Playwright at most `--workers=2`. WebKit only where Safari behaviour matters, under
  `nice -n 10`. No full CI from you.

## Hard rules

- **Read-only** except one file: `docs/notes/Q1-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): Q1 review`.
- Probe scripts go in `/tmp/nen-q1r/`. **Exception for probes:** to run your own tests against the real modules, you
  may create temporary files inside the worktree, named `__probe__*.test.ts` or `__probe__*.bench.ts` and placed in
  `src/test/bench/`, `src/engine/diagnostics/` or `scripts/`, run them with `npx vitest run <file>` or
  `npx vitest bench <file> --run --project "node*"`, and delete them immediately. Before you commit,
  `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/Q1.md` (the contract, including "Coordinator rulings (2026-12-08)" `R1`..`R8`; the
   rulings override the text above them) and the author's note `docs/notes/Q1.md`.
3. The sections the spec names: PRD §5.3 (`INK-1`..`INK-9`), §7.1, §7.2, §10 (Ink & Perf), §11.2 and §11.4;
   ARCHITECTURE §4, §5.1..§5.4, §6.1..§6.3, §6.7, §11 and §13 (`R4a`, WebKit Bug 284852, Jetsam); ADR-0002 §6, §8,
   §11; ADR-0003 §4; ADR-0005 §3, §5, §6; ADR-0006 §2 and §10; ADR-0007 §9; `B1a-review.md` (`--project "node*"`),
   `B1b-fix.md` ruling 4, `B12.md` item 8, `B14.md`. Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file, tests included. Also read `docs/perf/bench-baseline.json` and
   `docs/perf/ipad-protocol.md` in full.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result and queued `npm run bench`
   result from `docs/notes/Q1.md`, check that they ran on the head you review (or on a head whose non-docs tree is
   identical), and record both. If either is missing or stale, say so; the coordinator queues one.
2. **Deliverables:** check every numbered deliverable (matrix, `npm run bench`, fixtures, HUD and trace export), every
   acceptance checkbox, every ruling `R1`..`R8`, every row `P-WET`..`P-AUD`, every catalog key and device key in
   "Names used", and every listed test in `Q1.md`: done, partly done or missing, with file:line evidence. Confirm no
   file outside the allowed paths changed, `package.json` gaining only the `"bench"` script (`R1`).
3. **Defects, highest value first:**
   - a benchmark that does not measure what its name claims (warm-up counted, setup inside the timed region, a stub
     or mock standing in for the real module, a fixture smaller than the stated size, dead-code elimination);
   - numbers recorded without machine and load context, or measured on a dev server instead of the built preview;
   - a hot-path fix that changes the `algorithmVersion = 1` output, a persisted format or the worker topology (`R4`),
     or has no before/after number and no pinning test;
   - a flaky wall-clock assertion in `npm run ci`; an `@perf` spec that runs in a default project (`R5`);
   - the HUD or its toggles costing anything when off, or intercepting pointer events; `?predict=` working without
     `?hud=1` or persisting (`R7`); trace export leaving the device (`R8`);
   - a new dependency, download or committed binary (`R3`, spec "Deliverables 3").
4. **Focus for Q1.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Measurement validity (first):**
     - for every row `P-WET`..`P-AUD`, read the benchmark body and answer "does it time the thing in the `Target`
       column?" in the probe table (for example `P-XFORM` must call `bakeTransform` and `encodeStroke` directly on
       `transformMeasureFixture(1000)`, not through a wrapper that adds module-getter cost; `P-OPEN` must navigate from
       Library to the seeded 100-page notebook, not render a page directly);
     - warm-up `≥ 3`, `N ≥ 7` browser runs, `p50` and `p95` computed from raw samples (recompute one from
       `bench-baseline.json` if it stores samples), seed `0x5101`, and a second run with the same seed produces the
       same fixture bytes (hash the generator output twice);
     - `docs/perf/bench-baseline.json` is under 32 KB, valid against the schema `scripts/bench.test.ts` checks, and
       every row carries machine model, core count, Node and browser versions, git SHA and `os.loadavg()` at start
       and end;
     - **load context:** record `uptime` before and after your own probe runs. Re-run one Vitest bench file
       (`npx vitest bench <file> --run --project "node*"`) and compare with the baseline; a difference beyond the
       recorded noise needs an explanation, not a failure. Say whether the baseline was taken while the 2-slot queue
       was busy;
     - **no dev server:** every browser number comes from `npm run build:e2e` output served by `vite preview`
       (`AGENTS.md` Environment rule 5). Grep the `e2e/perf/**` helpers and `playwright.config.ts` for `vite dev`,
       `npm run dev` and `webServer.command` and quote it;
     - hard assertions on this server cover **structural and memory invariants only** (same-frame wet ink, 0 mid-stroke
       layout reads, `tileMB ≤ 250`, page-doc count `≤ 13`, PDF byte-size formula, fixture counts); wall-clock targets
       are recorded, never asserted in `npm run ci`.
   - **Fixtures (deliverable 3):** `generate3000StrokePage` yields exactly 3,000 decodable strokes across pen, fountain,
     marker, pencil, highlighter and tape; `generate100PageNotebook` is 1 `nb:` plus 100 `pg:` docs at 50 strokes each;
     `generate10000PageSearchCorpus` has 10,000 pages; `generateSyntheticPdf(100 | 500)` yields a PDF that B7's reader
     opens with the right page count, built with B7's writer (`R6`); `git ls-files` shows no binary fixture and no file
     above 100 KB.
   - **HUD (`INK-9`, `R7`, deliverable 4):**
     - the overlay root is `pointer-events: none`, a probe tap on top of it reaches the canvas;
     - the 120-frame ring buffer reports `frameMsP50`, `frameMsP95`, `frameMsMax`, `over20MsCount`, `rafHz` and the
       `60Hz` or `120Hz` bucket; feed synthetic frame times at 16.7 ms and 8.3 ms and check the bucket;
     - **zero cost when off:** with `diagnostics.enabled === false` and trace off, no `requestAnimationFrame` loop is
       scheduled (spy), `recordMove` and `recordWetDraw` return on a boolean check with no allocation, and
       `<DiagnosticsHud />` renders `null`;
     - reachable three ways: Settings → Gestures & Pencil → Advanced, `?hud=1`, and `⌥⇧⌘D`
       (`view.toggleDiagnosticsHud`);
     - **`?predict=0|1|2` works only together with `?hud=1`, is never persisted:** load `?predict=2` alone (no effect),
       `?hud=1&predict=2` (effect), then reload without parameters (back to the default, device key
       `diagnostics.prediction` unchanged); out-of-range values (`?predict=9`, `?predict=-1`, `?predict=x`) are
       ignored; the HUD line reads `predict: on (<maxSamples>/<maxMs>ms)` or `predict: off`.
   - **Trace export (`R8`):** the button appears only with `diagnostics.hud` on, downloads the last 60 s ring buffer as
     `.nentrace.json` through an `<a download>` blob link, the object URL is revoked, and nothing is written to a
     network call (`page.on('request')` shows none), `lib`, `prefs` or the sync queue; a probe confirms the file replays
     through `src/engine/traces/trace.ts`.
   - **Hot-path fixes (`R4`):** for every changed file in `src/ink/**`, `src/engine/**` and `src/features/**`, find the
     before/after numbers in the note and the pinning test; run the `algorithmVersion = 1` goldens
     (`B1a`'s and `B1p`'s, whichever apply) and confirm they pass unmodified (`git diff` shows no golden changed; if a
     `B1p` constant changed, goldens may be re-frozen only with a recorded reason). Confirm no schema, container or
     worker-topology change; a constant-tuning change needs the benchmark record that justifies it.
   - **`@perf` isolation (`R5`):** the 8 default projects carry `testIgnore: '**/perf/**'` and `grepInvert: /@perf/`;
     list the default projects with `npx playwright test --list` and confirm no `@perf` test appears; `perf-chromium`
     and `perf-webkit` exist and `npm run bench` uses them. Note that `playwright.config.ts` may need a merge with V1.
   - **Dependencies and downloads (`R3`):** `git diff <base>...HEAD -- package.json package-lock.json` shows only the
     `"bench"` script; no `fetch:models` run, no model file, no new dependency. The TrOCR-small versus PP-OCRv5 table is
     either measured from models both fetchable by `fetch:models` or says "not measured" with a follow-up.
   - **Real iPad is unverified:** `docs/perf/ipad-protocol.md` has the five owner steps (240 fps tip-to-ink, `R4a`
     120 Hz versus 60 Hz, 500-page PDF and HWR, 30-minute audio battery delta, clipboard PNG), each with a fill-in
     table; every iPad figure in the note and the JSON is marked **unverified** or absent. Flag any iPad number the
     author could not have measured on Linux.
   - **Accessibility and layout** (the HUD toggles and Settings controls are UI): axe clean in light and dark themes at
     `320`, `507`, `1024` and `1366 pt` for Settings → Gestures & Pencil with `diagnostics.hud` on; 44×44 pt targets for
     the **Stroke prediction** switch and **Export ink trace** button; VoiceOver names from the string catalog
     (`settings.diagnosticsPrediction`, `settings.diagnosticsPredictionHint`, `settings.diagnosticsExportTrace`, every
     key preceded by `// src:`); zero horizontal overflow at 320 pt; the HUD does not cover the toolbar or hide
     the writing area beyond its small corner.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/Q1-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result and `npm run bench` result, each with head SHA.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT. Include one row per `P-*` benchmark
  with the question "measures what its name claims?" and the load average at your run.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note, including each
  architectural bottleneck deferred to the coordinator.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (every real-iPad figure, 240 fps video lag, ProMotion cadence,
  Jetsam and battery behaviour always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.

## Coordinator rulings for this review (2026-12-08)

- Spec ruling R9: the synthetic PDF uses `@cantoo/pdf-lib` from B7. The only allowed change to
  `scripts/eslint-plugin-nen/index.js` adds `'@cantoo/pdf-lib'` to the `test` entry's `allowedPackages`; any other
  boundary edit is a defect. Check with `npm run check:bundle` output (the author's, or one direct run) that no
  pdf-lib code reaches the startup chunks.
- Spec ruling R10: you may rerun one bench file or one Vitest file directly with `--maxWorkers=2` or fewer under `nice
  -n 10`. `npm run bench`, loops and coverage are queue-only; take them from the author's note.
