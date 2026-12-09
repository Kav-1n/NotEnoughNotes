# D4a-review — Independent review of task D4a

- **Task:** D4a, D4 apply part A: tokens, Inter and design docs (`docs/task-specs/D4a.md`)
- **Worktree and branch:** `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4a-tokens`, `Kav-1n/d4a-tokens`
- **Head:** `28801fe` (2026-12-08 23:44 UTC) · **Base:** `63cc156` (head of `Kav1n/train-9-stage` when D4a started)
- **Author:** `gemini-4-neon` (high) · **Reviewer:** `claude-opus-5-5` (high)
- **E2E port:** `5910` (`E2E_PORT=5910`, `E2E_WORKERS=2`) · **Date:** 2026-12-09
- **Output:** `docs/notes/D4a-review.md`, committed alone as `docs(notes): D4a review`

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-neon (high)**; you are
**claude-opus-5-5 (high)**, a different model family on purpose. Today is the date in your brief (2026-12-09 UTC).
Review as the student who opens the Library at 7 am in a bright lecture hall and again at
midnight in dark mode, who needs every label, placeholder and focus ring to stay legible, and who expects the paper,
the ink colours and the brand mark to look exactly as before; and as the engineer who will maintain the tokens.

D4a applies the owner's pick from task D4, direction 3 `tldraw-ink-lavender`, at the token layer only:
`docs/design/tokens.json` and its generated `src/design/tokens.{css,ts}`, Inter first in `--font-ui`, the brand-mark
pin in `src/ui/brand/Wordmark.module.css`, two guards (`src/design/frozenPalette.test.ts`,
`src/design/cssVars.test.ts`), the D4 shot harness with its before set, and the design docs D4b and D4c build from.
No model, storage, sync or schema code may change, and no paper, ink, template or brand-art value may move.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4a-tokens` (branch
  `Kav-1n/d4a-tokens`). The author has finished and is idle.
- Base: `63cc156`, the head of the coordinator's staging branch `Kav1n/train-9-stage` when D4a started (the
  integration branch through train 8 plus the staged part of train 9). `git merge-base HEAD Kav1n/train-9-stage` must
  print `63cc156`; if it differs, say so at the top of the review. The change under review is
  `git diff 63cc156...HEAD` plus `git log 63cc156..HEAD` (7 commits and 27 files when drafted). The stage has moved
  on since (`d38dd7e`, 2026-12-09 00:08 UTC: train 9 pre-flight E2E fixes in five files, `e2e/support/test.ts`
  among them); the composition checks use its current head.
- First record `git log --oneline -1` and `git status --short` (clean when drafted). Files the author left
  uncommitted are findings to report; never commit, move or delete them.
- `node_modules` is installed (a hard-linked copy): never `npm ci` or `npm install`, never a symlink. Start every shell
  with `. scripts/env.sh` from the worktree root. Use `E2E_PORT=5910` and `E2E_WORKERS=2`, and wrap every test command
  in `timeout`.
- The shot sets exist on disk only (`.shots/` is git-ignored): `.shots/D4/before/` (11 PNGs, written 23:10 UTC on the
  base plus the harness) and `.shots/D4/after-d4a/` (11 PNGs, written 23:42 UTC on `4046bc8`). The approved direction
  shots are in `~/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/{tldraw-ink-lavender,before}/`; the approved
  set has 6 of the 11 names.
- Server CPU rules (`AGENTS.md` Environment): run typecheck, lint, targeted Vitest files and single-spec Playwright
  runs directly, under `nice -n 10`. Anything heavier (more than one spec file in one command, loops, coverage, full
  CI) goes only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5910 -r "$PWD" -c '<command>'`, with
  `timeout` inside `-c`. Run every long command in the foreground or as a long-running command your tools track; never
  detach it with `nohup`, `&` or `( … ) &`. Playwright runs on `chromium-landscape` with `--workers=2`, except the one
  WebKit run in "Checks to run".
- **Queue no full CI.** D4a merges only after train 9 has landed on main (checkpoint CP-19, feature-complete). It then
  gets a merge-main follow-up, and one full CI after that follow-up (and after any fix round) is its merge gate. That
  single run replaces the spec's "two full CI runs". You run the light checks in "Checks to run".

## Hard rules

- **Read-only** except one file: `docs/notes/D4a-review.md`. Do not edit source, tests, configs or docs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): D4a review`. Never push.
- Probe scripts, probe Playwright configs, screenshots, merged-tree extracts and mutant builds go in `/tmp/nen-d4ar/`.
  A probe Playwright config may import `playwright.config.ts` and change only `testDir`, `testMatch`, `outputDir` and
  `webServer` (to serve a mutant build from the worktree).
- **Exception for probes:** to run your own checks against the real modules, you may create temporary test files
  named `src/design/__probe__*.test.ts`, run them with `npx vitest run --maxWorkers=2 <file>`, and delete them
  immediately.
- **Exception for failure proofs:** you may change one tracked file at a time, and only a file with no uncommitted
  changes. Run the one test file that should fail, then `git restore <file>` and check that `git diff --stat` is empty
  before the next mutation. A token mutation that needs regenerated outputs may change `docs/design/tokens.json` plus
  the two files `npm run tokens` writes (`src/design/tokens.css`, `src/design/tokens.ts`); restore all three together.
  Never commit a mutation. Never build `dist/` or `dist-e2e/` from a mutated tree: a mutant E2E build goes to
  `/tmp/nen-d4ar/dist-e2e-mut` with `npx vite build --mode e2e --outDir /tmp/nen-d4ar/dist-e2e-mut --emptyOutDir`,
  and you restore the file as soon as the build ends.
- Never write into `.shots/D4/before/` or `.shots/D4/after-d4a/`: the coordinator re-takes the before set into the
  first at CP-19, and D4d reads both. If you take shots with the harness, use `D4_SHOTS=review-d4a` (it writes
  `.shots/D4/review-d4a/`, git-ignored). Delete nothing of the author's.
- Before you commit, `git status --short` must show nothing but your review file and the leftovers you recorded first.
- No logins, no deploys, no network services that need accounts, no paid APIs. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` and `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/D4a.md` (the contract, including "Coordinator rulings" 1–17, which bind D4a) and the
   author's note `docs/notes/D4a.md`.
3. The coordinator's build brief `/tmp/coordmsg/brief-build-D4a.md`. Its "Coordinator rulings for this early start"
   bind D4a and amend the spec's "Depends on", Deliverable 1, Deliverable 9, the heavy-run budget and the acceptance
   checklist: "merge base" means `63cc156`; commit 1 holds the harness and the fixture; `e2e/d4-shots.spec.ts` stays
   self-contained; `KNOWN_UNDEFINED` lists exactly the hits at `63cc156`; no queued run and no `npm run ci`; code that
   is not D4a's and fails on the base is listed in the note, not fixed.
4. The direction, read-only with `git show f991e42:<path>` (never check it out or merge it):
   `docs/design/directions/README.md` §1–2, §7 Part A and §8; `docs/design/directions/tldraw-ink-lavender/direction.css`
   (the only source of the shadow values); `docs/design/directions/inventory.md`;
   `docs/design/directions/verify_contrast.py`; `docs/notes/D4.md`; `e2e/d4-shots.spec.ts` (the harness D4a ported).
5. The sections the spec names: ADR-0002 §7 (ink parity) and §10 (CSP); ADR-0005 §1 and §9 (fonts, licences);
   ADR-0007 §7 (budgets); PRD §7.1, §7.3, §8 and §10; ARCHITECTURE §9 (invariant D4); `docs/design/tokens.md`
   (material, §5, §7), `components.md`, `screens/01-03`, `iconography.md` §0; `scripts/tokens.ts`,
   `scripts/check-bundle.ts`, `scripts/csp.ts` and `src/design/fonts.css`. Read `docs/task-specs/D4b.md` and `D4c.md`
   (their Allowed paths and Deliverable 5; D4b's sidebar divider at lines 76–77 when drafted) only to judge who owns
   each `KNOWN_UNDEFINED` entry and where "D4 chrome" stops.
6. The diff. Read every changed file, tests included.

## What to check

1. **CI:** do not run the full CI. A missing per-branch full CI, or the note's line that it ran no queued run, is
   **not a finding** (early-start ruling; the single post-CP-19 run is the gate). Record the runs the note lists with
   the head each ran on (the last code commit is `4046bc8`; `28801fe` adds only the note), and add your own light runs
   on the head you review.
2. **Deliverables and acceptance:** check every deliverable (1–12), every acceptance checkbox, every ruling 1–17 and
   every early-start ruling: done, partly done or missing, with file:line evidence.
   - **Before set and fixture (Deliverable 1, early-start ruling):** commit `1c629d1` holds the harness, the fixture
     and `frozenPalette.test.ts` and nothing else; `git diff 1c629d1 HEAD -- src/design/frozenPalette.fixture.json` is
     empty; the before PNGs were written before the first token commit `e727525` (23:19:59 UTC; read the PNG times
     with `ls -l --time-style=+%FT%T .shots/D4/before/`). The harness uses no CSS injection and no `bypassCSP`; it
     skips unless `D4_SHOTS` is set and the project is `chromium-landscape`; it seeds the direction's data ("Fall
     2026", "Work & Projects", "MATH 204 — Lecture 14"); it calls `settleTransitions` after every theme switch; it
     writes the eleven named shots. It imports only helpers that `e2e/support/` exports on `Kav1n/train-9-stage`
     (`git show Kav1n/train-9-stage:e2e/support/<file>`), so the coordinator's copy onto the feature-complete tree at
     CP-19 works.
   - **Token deltas (Deliverable 2, rulings 1–2):** write a probe in `/tmp/nen-d4ar/` that flattens every `$value` of
     `git show 63cc156:docs/design/tokens.json` and of HEAD's file and prints the changed paths. The changed set must be
     exactly the table rows, the paper repoint (Deliverable 3), the four brand-mark keys (Deliverable 4),
     `meta.version` `1.1.0` and `meta.date`; changed `$description` text cites only new values. No
     `color.primitive.*` change and no new ramp; new colours are literal hexes in `color.semantic.*`. Light
     `border.control` is `#848A93` (ruling 1); recompute its three ratios (3.04, 3.39 and 3.33 to 1). The
     `reducedTransparency` and `highContrast` rows follow the neutral mapping (ruling 2). The `--glass-*` names and the
     hooks' selectors are kept.
   - **Generated outputs and token tests (Deliverable 5):** `npm run tokens` followed by `git diff --exit-code` prints
     nothing (the generator also runs `contrast.py` and fails when it fails); `docs/design/specimen/tokens.css` keeps
     "covers 100% of specimen CSS custom properties" green; the `formatCssColorValue` `#19182052` case is still in
     `scripts/tokens.test.ts`; the four new `[SET-1]` tests exist with the spec's titles and read the committed
     `src/design/tokens.css`.
   - **Paper, ink and brand mark (Deliverables 3 and 4):** focus items (c) and (f).
   - **Contrast (Deliverable 6):** the spec lists 14 pairs per theme; the diff adds 13 `audit.check` rows per theme
     because `icon.onAccent on accent.solid` already existed (`contrast.py:298`), so 294 + 26 = 320. Confirm every new
     row's ratio against the spec's numbers, that the diff only adds lines (existing rows, `adapt_custom_ink` and the
     colour helpers byte-identical), and that tokens.md §7 matches a fresh run of the script.
   - **Old palette literals (Deliverable 7, ruling 12):** `index.html` theme-color metas and pre-JS splash style (lower
     case and equal to `THEME_COLORS`; the system font stack, the 88×88 mark and its 22px radius unchanged),
     `harness.html` metas and the `vite.config.ts` manifest colours. The E2E edits are exact-value swaps and nothing
     else: `pwa-shell.spec.ts:93,119`, `shell.spec.ts:46,57,75` and `u1-a11y-and-shell.spec.ts:121,125,139,143`; the
     22px checks are unedited. Then grep the old palette, case-insensitive, in `index.html`, `harness.html`,
     `vite.config.ts`, `public/`, `src/` and `e2e/`. Take the list from your token-delta probe: the base value of every
     changed `color.semantic.*`, `material.*` and `shadow.*` path, minus `#FFFFFF` and the seven values the brand-mark
     keys keep (31 hexes when drafted), plus `rgb(248, 247, 252)` and `rgb(25, 24, 32)`. Every hit must be a paper or
     ink literal the spec keeps (Deliverable 7 names them), the frozen fixture, a primitive or a `$description`; report
     any other hit with the screen that renders it.
   - **Inter (Deliverable 8):** focus item (b).
   - **`cssVars.test.ts` (Deliverable 9, early-start ruling):** focus item (d).
   - **Docs (Deliverables 10–12):** focus item (h).
   - **Allowed paths:** the `grep -vxE` line in "Checks to run" must print nothing. The "Not yours" files show no diff
     (the `git diff --stat` line there): `scripts/tokens.ts`, `src/design/fonts.css`, `src/app/theme/theme.css`,
     `scripts/prejs-splash.test.ts`, `scripts/check-dist.test.ts`, `src/app/shell.test.tsx`, `src/ink/**`,
     `src/ui/paper/**`, `src/test/ink/adaptiveGolden.ts`, `scripts/ink-adaptive-golden.py`, icons and brand art,
     `package.json` and the lockfile, `playwright.config.ts`, `e2e/support/**` and `docs/KNOWN_ISSUES.md`. In
     `Wordmark.module.css` only mark rules change; `src/design/global.css` shows no diff.
   - **Hand-off extras:** the note gives the token table as applied, the contrast total, the precache bytes before and
     after, the `KNOWN_UNDEFINED` list, both shot paths, the Deliverable 11 dispositions and the three proposals. Check
     each disposition against Deliverable 11 and rulings 7–8, and each proposal against the spec's wording.
3. **Defects, highest value first:**
   - any changed paper, ink, template, brand-art or note value, or any change to model, storage, sync or schema code
     (ARCHITECTURE §9 invariant D4);
   - a text pair under 4.5:1, or a control boundary, focus ring or solid tile under 3:1, that shipped UI renders in
     light, dark, reduced transparency or high contrast;
   - Inter that does not load on Chromium or WebKit, a CSP violation, a font request to another origin, or font bytes
     outside the precache;
   - a guard that cannot fail (`frozenPalette.test.ts`, `cssVars.test.ts`, the new `[SET-1]` token tests,
     `e2e/d4a-tokens.spec.ts`);
   - a legibility or layout regression in a shot pair: clipped or overlapping text, a lost boundary or divider, a
     control that merges into its background;
   - an E2E assertion loosened, skipped or deleted (ruling 12), or an edit outside the allowed paths;
   - a docs decision that contradicts a ruling, or that decides something D4b, D4c or D4d own.
4. **Coordinator rulings (one line each in the review):** 1 `#848A93`; 2 the RT and HC mapping; 3 the mark pinned with
   the four keys and brand art untouched; 4 `.iconBtn` and module-local icon-only buttons 8px in "D4 chrome"; 5 the
   concentric-rule exception recorded in tokens.md §5; 6 the solid tile only for `ToolButton` `selected`; 7 the
   SegmentedControl hover with D4c; 8 the B3s 8 pt gap with V1; 9 no T1 or S1 overlap left to resolve (say if one
   appeared); 10 `visual-direction.png` stays the brand and accent reference, and the AGENTS.md and PRD lines are
   proposals only; 11 no V1 baselines; 12 exact-value E2E edits only; 13–15 the sidebar row of "D4 chrome" (drawer
   padding, 268 and 288, 2px HC divider); 16 `.dateInput` and `.hexInput` on `--border-control`; 17 the H1, V1 and Q2
   follow-ups appear as proposals or open items, never as edits to those specs.
5. **Focus for D4a.** Prove each claim with your own probe, not only by reading the author's tests.
   - **(a) Shot pairs.** Open every pair in `.shots/D4/before/` and `.shots/D4/after-d4a/` at full size, and compare
     with the approved `tldraw-ink-lavender` shots. For each of the 11 pairs record: the expected changes (neutral
     greys, opaque panels, flatter shadows, smaller radii); any regression (clipped or overlapping text, a boundary or
     divider that vanished, a focus ring or selected state that no longer reads, a control that merges into its
     background); and legibility in light and dark (`library-dark`, `sheet-dark`, `editor-dark`). Component CSS stays
     old until D4b and D4c, so a mismatch with the approved shots is expected: judge whether the interim look is usable,
     and check the note's list of the differences D4b and D4c close. On Linux the old stack already fell through
     `-apple-system` and `BlinkMacSystemFont` to `Inter Variable`, so the pairs cannot show the font change; say so. If
     a pair looks wrong, re-take that shot with `D4_SHOTS=review-d4a` before you report it.
   - **(b) Inter self-hosted and served (Deliverable 8).**
     - `src/design/fonts.css` is unchanged and imported at boot by `src/main.tsx:9`. It declares four
       `'Inter Variable'` faces from `@fontsource-variable/inter` 5.3.1 with `format('woff2-variations')`,
       `font-weight: 100 900`, `font-display: swap` and the latin and latin-ext ranges. "0 added font bytes" holds
       because these files were already precached for B5's `noteSans`. Confirm that `dist/assets/` holds four hashed
       `inter-latin*-wght-*.woff2` files of 48,256, 85,068, 51,832 and 91,900 B, that each is in the precache list
       (`extractPrecacheUrlsFromSw` in `scripts/check-bundle.ts` on `dist/sw.js`), and that the note's totals
       (6,423,878 B before, 6,423,530 B after, 318 files) agree with your build. The −348 B should come from the CSS
       asset alone; a base build is not required.
     - The face loads. In a probe on `chromium-landscape`, after `document.fonts.ready` in the Library and in the
       editor: `document.fonts.check('400 16px "Inter Variable"')` is true; the latin normal `FontFace` has
       `status === 'loaded'`; the request log shows the WOFF2 from the same origin; the `cspViolations` fixture of
       `e2e/support/test.ts` stays empty. After one reload under the service worker the WOFF2 comes from the precache,
       and an offline reload still renders Inter. The CSP keeps `font-src 'self' data:` (`scripts/csp.ts:20`, no diff)
       in the built meta tag and in `dist/_headers`.
     - WebKit and `format('woff2-variations')`: if WebKit ignored that format hint, Safari would skip the face and fall
       back silently. Answer it in the one WebKit run ("Checks to run"). The cold-boot swap on an iPad and the SF Pro to
       Inter width change (truncation at 320 pt and in Split View) stay **unverified** for H1.
     - `e2e/d4a-tokens.spec.ts` "[SET-1] UI chrome computes Inter Variable and note fonts are unchanged" checks computed
       `font-family` strings only, so it passes when the face fails to load. Rate that gap; a `document.fonts.check`
       assertion would close it.
     - Licence: the `@fontsource-variable/inter` row of `THIRD_PARTY_LICENSES.md` says "primary UI chrome face
       (`typography.fontFamily.ui`) and `noteSans`"; the package `LICENSE` carries the OFL-1.1 text;
       `src/app/settings/licenses.json` lists the package; no dependency or lockfile change.
     - B5's fonts are unaffected: `--font-note-*`, `fontFileKey`, `--font-wordmark` and the static `@fontsource/inter`
       files PDF export embeds; `pure.test.ts` "font loading names (B5-fix ruling 8)" passes unedited.
   - **(c) Paper and ink unchanged; the frozen fixture.**
     - `git diff 63cc156...HEAD -- src/ink src/ui/paper src/test/ink scripts/ink-adaptive-golden.py` is empty, and
       the kept literals are unchanged: `src/ink/color.ts` (with `DEFAULT_DARK_PAPER` `#222129`, line 125) and
       `DEFAULT_TEXT_STYLE` in `src/features/text/style.ts:22` (`#191820`). `src/ink/color.test.ts` (with the
       8,192-entry adaptive golden) passes.
     - The paper group's `surfaceSubtle` and `borderControl` now alias `neutral.100` and `neutral.400` (white, ivory,
       lavenderMist) and `neutral.900` and `neutral.650` (dark, oled), and resolve to their base values (`#F0EEF7`,
       `#8C85A3`, `#1D1C24`, `#7A748F`).
     - The fixture's role: it freezes what no D4 part may move: resolved `paper.*`, `ink.*`, `PAPER_TOKENS` and
       `INK_TOKENS` (B14p's `laser` included); raw `color.primitive.*`, `accent.*`, `focus.*`, `bg.selected`,
       `border.accent`, `space`, `size`, `motion`, `zIndex`, `breakpoint`, `typography.fontWeight`, `typography.scale`,
       `meta.brandName` and `meta.brandSubtitle`; the test also pins `size.sidebarRegular` 268px and
       `size.sidebarWide` 288px. Prove the fixture was made at the base: in a `src/design/__probe__frozen.test.ts`,
       call the test's exported `buildFrozenSnapshot` on the base JSON (`git show 63cc156:docs/design/tokens.json`,
       saved under `/tmp/nen-d4ar/`) and compare the result with the fixture. The function takes `PAPER_TOKENS` and
       `INK_TOKENS` from HEAD's module, so compare those two with `git show 63cc156:src/design/tokens.ts` separately.
       Check that every group the spec lists is present and that no group the table changes on purpose is frozen.
     - D4b, D4c and D4d run this test unchanged, and the post-CP-19 follow-up must confirm the fixture still matches.
       Say whether any train 9 branch still to land (B3e, B10, B7, B8 fixes, Q3) changes `docs/design/tokens.json`.
   - **(d) The `cssVars.test.ts` guard.**
     - Scope: it scans `src/**/*.css` with comments stripped, collects declarations across all files, and flags every
       `var(--name)` (with or without a fallback) that has no declaration, is not in `RUNTIME_SET_VARS` and is not
       listed in `KNOWN_UNDEFINED` for that file. Say whether that scope is right: a name declared in one module counts
       as declared everywhere; `var()` in TS or TSX inline styles and in `index.html` is not scanned; there is no
       staleness check (by design, Deliverable 9).
     - `RUNTIME_SET_VARS` holds 10 names where the spec listed 6; the four added are `--nen-hl-light`, `--nen-hl-dark`,
       `--nen-text-light` and `--nen-text-dark`. Confirm each name's setter in TS (the comments name
       `src/features/text/static/render.ts` and `src/features/text/editor/schema.ts`) and that a CSS file reads it. A
       name listed without a real setter hides a void declaration.
     - `KNOWN_UNDEFINED` lists 6 files and 22 names at the base, where the spec (written at `d700294`) listed 4 files.
       The two extra files are `src/app/editor/inkExtras/ZoomBoxPane.module.css` (`--z-base`) and
       `src/features/audio/ui/Audio.module.css` (`--accent-highlight`), both in D4c's Allowed paths. Prove the map is
       exact: run the same regex scan over `git archive 63cc156 src` in `/tmp/nen-d4ar/base/` and compare file by file
       and name by name.
     - Failure proofs (rows below): a new undefined name fails, a removed `KNOWN_UNDEFINED` entry fails, a removed
       `RUNTIME_SET_VARS` name fails, and each failure message names the file and the variable.
   - **(e) Composition with the rest of train 9.**
     - Conflicts: run `git merge-tree --write-tree --name-only Kav1n/train-9-stage HEAD`, and for each of
       `Kav-1n/b3e-elements`, `Kav-1n/b7-pdf`, `Kav-1n/b8-uifix`, `Kav-1n/b10-search` and `Kav-1n/q3-faults` run it with
       `HEAD <branch>` and with `Kav1n/train-9-stage <branch>`, so you can tell which conflicts D4a causes. List the
       conflicted files; never resolve them. When drafted (stage at `d38dd7e`): the stage and HEAD merged clean;
       `docs/design/ia.md` conflicted with `Kav-1n/b8-uifix` (D4a's S12 wording against B8's S13 edit and new S13b
       row); `Kav-1n/b10-search` conflicted in `package.json`, `src/app/compose.ts`,
       `src/app/services/device/device.test.ts`, `src/app/services/types.ts` and `src/features/README.md`, which all
       conflict without D4a too; the other three merged clean.
     - Names: `src/design/tokens.css` must not drop or rename a custom property. Compare the sorted declared names at
       the base and at HEAD (when drafted: 4 added, none removed). For each branch, list the `var(--…)` names its CSS
       reads that HEAD's `tokens.css` no longer declares or renames (expected: none). Then run the guard's regex over
       each merged tree (`git merge-tree --write-tree HEAD <branch>`, then
       `git archive <tree> src | tar -x -C /tmp/nen-d4ar/<branch>`) and list the names that would be undefined there:
       each one is a `KNOWN_UNDEFINED` addition for the post-CP-19 follow-up, not a D4a defect. A quick probe found none
       when drafted.
     - Shared files: B10 also edits `THIRD_PARTY_LICENSES.md`, `vite.config.ts` and `ia.md`, and B8 edits `ia.md`. Say
       whether each auto-merge keeps both sides.
   - **(f) Accessibility, WCAG 2.2 AA, in light and dark.**
     - Run `e2e/d4a-tokens.spec.ts`; its axe test covers the Library, the editor and tool options in both themes with
       the `wcag2a` to `wcag22aa` tags and no disabled rule. Then run your own axe probe, in light and dark, on the
       Library with the drawer open at 820×1180, a sheet, a menu or popover and the editor at 320×800, plus once each
       with `data-contrast='more'` and with reduced transparency. Report axe's `incomplete` colour-contrast results too.
     - A contrast matrix (python, with `contrast.py`'s helpers) of every `text.*` token against every chrome background
       (`bg.app`, `bg.surface`, `bg.surfaceElevated`, `bg.surfaceSubtle`, `bg.hover`, `bg.pressed`, `bg.selected`, and
       the RT and HC backgrounds) at 4.5:1, and of every `icon.*`, `border.control`, `focus.ring` and `accent.solid`
       value at 3:1. For each pair under its threshold, say whether shipped UI renders it (grep the CSS) and whether
       the state persists. By the drafter's arithmetic (unverified), `text.tertiary` on `bg.pressed` is about 4.35:1
       light and 4.13:1 dark. Verify the components.md claims "≥ 5.23:1 on light chrome" (placeholder) and "≥ 5.63:1"
       / "≥ 7.57:1" (focus ring) on every chrome background, not only app and surface.
     - Focus rings: tab through the Library and the editor toolbar in both themes. The ring shows on every new surface
       (app, surface, subtle, hover, pressed) and the smaller radii do not clip it.
     - Brand mark (Deliverable 4, ruling 3): computed values in light and dark for every lockup variant: `.mark` 12px,
       `.compact .mark` 8px, `.hero .mark` 20px with `--shadow-md`; sheet `rgb(255, 255, 255)` / `rgb(34, 33, 41)`,
       fold `rgb(240, 238, 247)` / `rgb(29, 28, 36)`, strokes `rgb(214, 210, 227)` / `rgb(50, 47, 63)`, container
       `rgba(147, 115, 209, 0.22)` / `rgba(188, 165, 242, 0.18)`. The author's E2E checks only the Library lockup; the
       hero renders in `src/app/splash/Splash.tsx:51` and `src/app/gallery/GalleryScreen.tsx:853`, so probe whichever
       the e2e build reaches. `.markRule` also moved to `--border-brand-mark`, a rule the spec did not name: say whether
       it keeps its pre-D4 value (within ruling 3) or is a deviation.
   - **(g) The identity colours of `AGENTS.md`.** AGENTS.md still says light theme on `#F8F7FC` and dark theme on
     `#222129` / `#191820`, with the accent `#9373D1` (light `#BCA5F2`). D4a moves the app background to `#F9FAFB` /
     `#101011` and the surfaces to `#FCFCFC` / `#202025` (the owner's pick in D4) and proposes a new AGENTS.md line
     through the coordinator (ruling 10). The mismatch is expected until Kavin answers: **not a finding**. Check
     instead that the accent is untouched (`color.primitive.*` and `accent.*` are frozen; `accent.solid` light
     `#7151B8` is the text-safe step and does not change), that the old backgrounds survive only where the spec keeps
     them (brand-mark keys, paper, ink), and that the note's proposal text matches the spec's Hand-off extras.
   - **(h) "D4 chrome" and the other docs (Deliverables 10–12).** The components.md section matches Deliverable 10's
     table row for row and every ruling it cites. Judge what it adds beyond the table: the HC sidebar divider
     `2px solid --glass-hc-border` (ruling 15 gives only the width; D4b.md already names that colour); the `.dateInput`
     and `.hexInput` rule (ruling 16); the ToolButton anatomy in §1.2, which drops the old "or 6 pt dot" alternative
     and rings the ink bar; the toolbar capsule radius `var(--radius-xl)`. A passage that decides a question the spec
     left to D4b, D4c or D4d is a finding (minor unless it contradicts a ruling). tokens.md: the renamed material
     ("chrome panel material, formerly Lavender Glass"), §5 with the exception, the shadows, Inter first and §7.
     Screens 01–03 and README (with the approved shot paths) match the spec. ia.md changes only sentences naming the
     old material or colours, never §8.
6. Where you claim a bug, prove it: a failing input, a quoted line, a screenshot path, or a short script you ran.

## Checks to run

Run these on the head you review, one at a time, in the foreground:

```bash
. scripts/env.sh && export E2E_PORT=5910 E2E_WORKERS=2 && mkdir -p /tmp/nen-d4ar
git log --oneline -1; git status --short; git merge-base HEAD Kav1n/train-9-stage
git log --format='%h %cI %s' 63cc156..HEAD; git log --merges --oneline 63cc156..HEAD
A='THIRD_PARTY_LICENSES\.md|index\.html|harness\.html|vite\.config\.ts|docs/notes/D4a\.md'
A="$A|docs/design/((README|components|ia|tokens)\.md|tokens\.json|specimen/tokens\.css|tools/contrast\.py)"
A="$A|docs/design/screens/0[1-3]-[a-z-]+\.md|scripts/tokens\.test\.ts|src/ui/brand/Wordmark\.module\.css"
A="$A|src/design/(tokens\.(css|ts)|global\.css|frozenPalette\.(test\.ts|fixture\.json)|cssVars\.test\.ts)"
A="$A|e2e/(d4-shots|d4a-tokens|shell|pwa-shell|u1-a11y-and-shell)\.spec\.ts"
git diff --name-only 63cc156...HEAD | grep -vxE "$A"
git diff --stat 63cc156...HEAD -- scripts/tokens.ts src/design/fonts.css scripts/csp.ts package.json \
  package-lock.json src/ink src/ui/paper src/test/ink scripts/ink-adaptive-golden.py src/app/theme e2e/support \
  playwright.config.ts docs/KNOWN_ISSUES.md src/design/global.css
nice -n 10 timeout 900 npm run typecheck
nice -n 10 timeout 900 npm run lint
nice -n 10 timeout 600 npx prettier --check --ignore-unknown $(git diff --name-only --diff-filter=ACMR 63cc156...HEAD)
nice -n 10 timeout 600 npm run tokens && git diff --exit-code
nice -n 10 timeout 300 python3 docs/design/tools/contrast.py | tail -n 5
nice -n 10 timeout 1200 npx vitest run --maxWorkers=2 src/design scripts/tokens.test.ts scripts/prejs-splash.test.ts \
  scripts/check-dist.test.ts src/app/shell.test.tsx src/features/text/pure.test.ts src/ink/color.test.ts \
  src/ui/strings/strings.test.ts
nice -n 10 timeout 900 npm run build && npm run check:dist && npm run check:bundle
nice -n 10 timeout 900 npm run build:e2e
P='nice -n 10 timeout 900 npx playwright test --project chromium-landscape --workers=2'
$P e2e/d4a-tokens.spec.ts
$P e2e/shell.spec.ts
$P e2e/pwa-shell.spec.ts
$P e2e/u1-a11y-and-shell.spec.ts
$P e2e/b5-text.spec.ts
$P e2e/b3s-selection-fix.spec.ts
$P e2e/d4-shots.spec.ts                          # without D4_SHOTS: 1 skipped
D4_SHOTS=review-d4a $P e2e/d4-shots.spec.ts      # only to re-take a shot that looks wrong
nice -n 10 timeout 1800 npx playwright test e2e/d4a-tokens.spec.ts --project webkit-landscape --workers=2
git merge-tree --write-tree --name-only Kav1n/train-9-stage HEAD
for b in Kav-1n/b3e-elements Kav-1n/b7-pdf Kav-1n/b8-uifix Kav-1n/b10-search Kav-1n/q3-faults; do
  echo "== $b with D4a"; git merge-tree --write-tree --name-only HEAD "$b"
  echo "== $b without D4a"; git merge-tree --write-tree --name-only Kav1n/train-9-stage "$b"
done
```

- The author's runs give the expected counts: Vitest 9 files and 77 tests (the same eight paths); `d4a-tokens` 5/5,
  `shell` 6/6, `pwa-shell` 17/17, `u1-a11y-and-shell` 13/13, `b5-text` 12 passed and 2 `@layout` skipped,
  `b3s-selection-fix` 21/21; `contrast.py` 320/320. Explain any difference.
- `e2e/shell.spec.ts:29` has a known intermittent axe colour-contrast failure on the library pill and the empty-state
  button (`docs/KNOWN_ISSUES.md`, `(CI)` entry, Q2). If it fails, record the colours axe names, then re-run that one
  file once. A repeat failure, or a failing pair that uses a D4a token value, is a finding.
- `git merge-tree --write-tree --name-only` prints the tree id, then the conflicted files, then messages; it exits 1
  when there are conflicts. Record the files only.
- **WebKit:** one run in total, under `nice -n 10` (coordinator ruling): `e2e/d4a-tokens.spec.ts` on
  `webkit-landscape`. To get the face-load answer of focus item (b) from that same run, you may run it through a probe
  config whose `testDir` is `/tmp/nen-d4ar/webkit`, holding a copy of the spec with its imports pointed at the
  worktree's `e2e/support/` plus your face-load test. Record which form you ran.
- **Bundle:** from `check:bundle` on HEAD, report the initial library JS and the editor chunk in KB gzip against the
  base, which is train 9 at `63cc156`: 189.5 KB and 183.7 KB, caps 200 KB and 250 KB (the note gives 194,061 →
  194,128 B and 188,058 → 188,022 B). A token-only change should move JS by bytes, not kilobytes: explain any growth
  over 0.5 KB. Do not run `bundle-report` (it builds the base too) unless your head figures are more than 1 KB away
  from the note's.
- Anything heavier than these commands (two or more spec files in one command, a repeat loop, coverage) goes through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5910 -r "$PWD" -c 'timeout <s> <command>'`,
  in the foreground or as a long-running command your tools track. You should not need it.

**Failure proofs.** For each row, mutate as described, run the named test alone (for an E2E row, build a mutant into
`/tmp/nen-d4ar/dist-e2e-mut` and serve it with a probe config), record that it fails, then restore and check that
`git diff --stat` is empty. Rows on generated values change `tokens.json` and run `npm run tokens` (restore all three
files). Add at least two mutants of your own. A row that stays green is a defect: at least major for the guard rows
(the first seven).

| Requirement | Mutation | Test that must fail |
|---|---|---|
| Paper frozen | change one `paper.*` value or alias target in `tokens.json` | `src/design/frozenPalette.test.ts` |
| Ink frozen | change one `ink.*` value in `tokens.json` | `src/design/frozenPalette.test.ts` |
| Accent and primitives frozen | change `accent.solid` light, or one `color.primitive.*` hex | `src/design/frozenPalette.test.ts` |
| Size frozen | `size.touchMin` `44px` → `40px` | `src/design/frozenPalette.test.ts` |
| No new undefined var | add `color: var(--nen-review-undefined);` to a module CSS not in the map | `src/design/cssVars.test.ts` |
| `KNOWN_UNDEFINED` exact | remove one name from one entry | `src/design/cssVars.test.ts` |
| `RUNTIME_SET_VARS` needed | remove `--vv-height` from the set | `src/design/cssVars.test.ts` |
| Inter first | the old `typography.fontFamily.ui` order, then `npm run tokens` | `scripts/tokens.test.ts`; `e2e/d4a-tokens.spec.ts` on a mutant build |
| Opaque material | `material.glass.light.backdropFilter` back to `blur(20px) saturate(160%)` | `scripts/tokens.test.ts` |
| Radius scale | `radius.md` `8px` → `12px` | `scripts/tokens.test.ts` |
| Brand keys pre-D4 | `bg.brandMarkFold` dark → `#2A2A32` | `scripts/tokens.test.ts` |
| Brand radius pinned | `.mark` back to `var(--radius-md)` and `.compact .mark` back to `var(--radius-sm)` in `Wordmark.module.css` (the test reads the first lockup, inline or compact) | `e2e/d4a-tokens.spec.ts` on a mutant build |
| Splash equals `THEME_COLORS` | one light splash `background: #f9fafb` in `index.html` back to `#f8f7fc` | `scripts/prejs-splash.test.ts` |
| Contrast gate | `border.control` light → `#8A9099` (about 2.81:1 on `bg.surfaceSubtle`) | `python3 docs/design/tools/contrast.py` exits 1 |

## Output: `docs/notes/D4a-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`. Any blocker or major means FIX NEEDED.
- The head you reviewed, the base and its merge-base check, and the `git status --short` you found at the start.
- The runs the note lists, with the head each ran on, and your light runs: each command, its exit code and the tail
  of its output.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- A **shot table**, one row per pair (11): shot -> expected changes seen -> regressions -> legibility in its theme ->
  closed by D4b, D4c or neither -> OK or DEFECT.
- A **composition table**: branch -> conflicted files with D4a -> conflicted files without D4a -> conflicts D4a causes
  -> names undefined in the merged tree -> follow-up.
- A **bundle table**: initial library JS and editor chunk, base -> head -> delta (KB gzip) against the 200 and 250 KB
  caps; precache raw bytes; the four Inter files in the precache with their sizes.
- The contrast total, and every matrix pair under its threshold with what renders it (or "not rendered").
- The **failure-proof table** with a result for every row, and your own mutants.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**. Blockers: a changed paper, ink, template, brand-art or note value; a change
  to model, storage, sync or schema code; a text pair under 4.5:1 or a control boundary or focus ring under 3:1 that
  D4a introduces in a lasting state; an axe violation on a covered screen; a CSP violation or a font request to
  another origin. At least major: a guard that cannot fail; Inter that does not load on Chromium or WebKit;
  `KNOWN_UNDEFINED` not exact; a loosened, skipped or deleted E2E assertion; a source or test edit outside the allowed
  paths; a docs decision that contradicts a ruling; a legibility regression in a shot pair.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note, including: the
  `.markRule` pin; `RUNTIME_SET_VARS` with 10 names; `KNOWN_UNDEFINED` with 6 files; 13 new contrast rows per theme
  against the spec's 14 pairs; the high-contrast check in `e2e/d4a-tokens.spec.ts` that accepts `#FFF` or `#FFFFFF`
  (commit `4046bc8`); the three proposals.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- "Follow-ups for KNOWN_ISSUES": every finding below major as one entry in the file's format
  (`- (D4a) <what is wrong and where>. <who fixes it>.`, wrapped at 120 characters), ready to paste, each with a
  proposed owner. Likely candidates: a face-load assertion (D4d), an E2E check of the hero mark (D4d), a `var()` scan
  of TS and TSX (D4d), `text.tertiary` on `bg.pressed` if shipped UI renders it (D4c or Q2), the `KNOWN_UNDEFINED`
  additions after CP-19 (the D4a follow-up), the iPad font swap and the SF Pro to Inter widths (H1). Add your own.
- Mark anything you could not verify as **unverified** (real-iPad behaviour always is: the cold-boot font swap, text
  widths with Inter instead of SF Pro, glare and contrast on the device, VoiceOver).
- Keep every line of the review at most 120 characters (table rows excepted).

## Done means

- `docs/notes/D4a-review.md` is committed alone as `docs(notes): D4a review`. After the commit, `git status --short`
  shows only the leftovers you recorded at the start, `git diff --stat` is empty, no `__probe__` file or mutation
  remains, and nothing new is in `.shots/D4/before/` or `.shots/D4/after-d4a/`.
- Every command in "Checks to run" is recorded with its exit code on the head you reviewed, including the merge-tree
  results for all five branches and `Kav1n/train-9-stage`.
- Every shot pair has a row; every probe row has an actual result or is marked unverified.
- Every failure-proof row has a result, and at least two mutants of your own are recorded.
- The bundle figures come from `check:bundle`, not from estimates.

Time box: 90–120 minutes of review work. Then report with `worker_done`: the verdict, issue counts by severity, the
top 3 issues in one line each, and the commit hash of the review.

## Coordinator rulings for this review (2026-12-08)

- No full CI on this branch now. D4a merges after train 9 lands on main (CP-19); a merge-main follow-up comes next,
  and one full CI after that follow-up (and any fix round) is its merge gate. It replaces the spec's two CI runs.
- Light checks only, as listed. Heavy runs only through `ci-slot.sh` with its absolute path and `timeout` inside `-c`,
  never detached.
- WebKit: one `webkit-landscape` run of `e2e/d4a-tokens.spec.ts` (optionally with your face-load probe, as described),
  under `nice -n 10`. No other WebKit run.
- Bundle: report the library entry and the editor chunk in KB gzip against train 9's 189.5 and 183.7 KB (caps 200 and
  250 KB).
- Composition: list conflicted files and the undefined names per branch; resolve nothing. Conflicts that exist without
  D4a, and new `KNOWN_UNDEFINED` names from other branches, are train 9 or follow-up items, not D4a defects.
- The AGENTS.md identity hexes (`#F8F7FC`, `#222129`, `#191820`) are superseded by the owner's D4 pick and change only
  after Kavin answers (ruling 10): not a finding.
