# D4c-review — Independent review of task D4c

- **Task:** D4c, D4 apply part C: Editor chrome, toolbar and primitives (`docs/task-specs/D4c.md`)
- **Worktree and branch:** `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4c-editor`, `Kav-1n/d4c-editor`
- **Head:** `fbe65d6` (2026-12-09 08:07 UTC; last code commit `dc1239b`, 07:05) · **Base:** `9a13438` (head of
  `Kav-1n/d4a-tokens` after D4a's post-CP-19 follow-up; D4a has since merged into `Kav-1n/train-10`)
- **Author:** `gemini-4-neon` (high) · **Reviewer:** `claude-opus-5-5` (high)
- **E2E port:** `5912` (`E2E_PORT=5912`, `E2E_WORKERS=2`) · **Date:** 2026-12-09 · **Due:** about 11:15 UTC
- **Output:** `docs/notes/D4c-review.md`, committed alone on `Kav-1n/d4c-editor` as `docs(review): D4c review`

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA; the
author was gemini-4-neon, a different model family on purpose. If you have not reviewed a D4 part, read the D4 rulings
first (Read, item 2). Review as the student who must see at a glance which tool is active, never mistaking a pressed
Record button for one, in dark mode with Increase Contrast or in a 320 pt Split View; and as the engineer who merges it.

D4c applies the owner's D4 pick (`tldraw-ink-lavender`) to the editor chrome, the toolbar and the shared primitives
in CSS, on D4a's tokens: 10 px islands and bars, 8 px icon buttons, a solid accent tile for the active tool, opaque
editor panels, the 15 `KNOWN_UNDEFINED` names in its files and the wave-3 modules. Its only TS or TSX edits are the
`toolSelected` class hook in `ToolButton.tsx`, its unit case and the one-line colour square fix in `ColorPicker.tsx`
(brief :111–113). No token, string, icon, `toolbar-rows.json`, model, storage or sync change is allowed.

## Where you are

- You run in the author's worktree (the author is idle). `git merge-base HEAD Kav-1n/train-10` must print `9a13438`,
  and with main (`Kav1n/feat-notenoughnotes-ipad-app`) `6091088`; if either differs, say so at the top of the review.
- The change (`git diff 9a13438...HEAD`): 6 commits, 17 files, +939 / −49. `5ffab00`, `5e6940d` and `a523b57` restyle
  the CSS, fix the undefined names and the colour square and add the unit case; `84badf8` adds the 12-test
  `e2e/d4c-editor.spec.ts`; `dc1239b` adds one line to `e2e/b3-toolbar.spec.ts`; `fbe65d6` adds only the note.
- First record `git log --oneline -1` and `git status --short` (clean when drafted). The git-ignored `dist/`,
  `dist-e2e/`, `test-results/` and `.shots/` are the author's: leave them. Report uncommitted files; never touch them.
- `node_modules` is installed (a hard-linked copy): never `npm ci` or `npm install`, never a symlink. Start every shell
  with `. scripts/env.sh` from the worktree root and wrap every test command in `timeout`.
- The author's queued gate passed on `dc1239b`: ticket 17 ran all 11 pre-E2E stages (tokens 320/320, coverage 368
  files and 4360 tests, bundle) and the whole `chromium-landscape` project: 327 passed, 16 skipped, 0 failed in 15.2
  min. Log: `~/.local/state/NotEnoughNotes/ci-logs/d4c-editor-20261209-071203.log`.
- **Light checks only:** `check-changed.sh`, targeted Vitest, `build:e2e`, `check:bundle`, axe and single-spec
  Playwright runs, one at a time, in the foreground, under `nice -n 10`, with `--workers=2` at most, on
  `chromium-landscape` by default. Use `webkit-landscape` or `webkit-portrait` only where Safari behaviour matters.
- **No full CI and no multi-spec runs.** Anything heavier (two or more spec files, a repeat loop, coverage) goes only
  through `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5912 -r "$PWD" -c 'timeout <s> <cmd>'`
  (that absolute path, `timeout` inside `-c`, never wrapped in `heavy.sh`, never detached). It should not be needed.
- **Port 5912.** Before every Playwright command, `ss -ltnp | grep -w 5912` must print nothing (Playwright starts its
  own `vite preview` with `--strictPort`). Stop any `vite preview` you started (your own PIDs only) before you finish.

## Hard rules

- **Read-only** except one file: `docs/notes/D4c-review.md`. Do not edit source, tests, configs or docs; do not stash,
  reset, checkout or switch branches. You fix nothing: every fix goes back to the author through your issues. When the
  review is written, commit **only that file** as `docs(review): D4c review`. Never push.
- Probe specs, probe Playwright configs, merged-tree extracts and mutant trees go under `/tmp/nen-d4cr/`. A probe config
  may import `playwright.config.ts` and change only `testDir`, `testMatch`, `outputDir` and `webServer`.
- **Failure proofs run in a /tmp copy, never in the worktree** (setup under "Failure proofs"). Never write into
  `node_modules`, `dist/` or `dist-e2e/` of the worktree from a mutated tree.
- Never write into `.shots/D4/after-d4c/`. Harness shots use `D4_SHOTS=review-d4c` (it writes `.shots/D4/review-d4c/`);
  probe shots go to `.shots/D4c-review/`. Delete nothing of the author's.
- No logins, no deploys, no network services that need accounts, no paid APIs. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` and `_feature-common.md`: the bar the author had to meet.
2. **The D4 rulings:** `docs/task-specs/D4a.md:270–299` (Rulings 1–17; `docs/task-specs/D4.md` holds the owner's pick
   and the apply split, not the rulings). 4–7, 12 and 16 matter most here: Ruling 6 (:281) says the solid accent tile
   marks only the active tool and pressed toggles do not use it; Ruling 12 (:289–290) lets each part edit only the E2E
   assertions its own restyle breaks and loosen, skip or delete none. Ruling 13 is D4b's (item 11).
3. `docs/task-specs/D4c.md`: Allowed paths :38–63, Deliverables :65–124 (the tile :76–89, round items :90–92,
   undefined names :93–106, chrome map :114–117, accessibility :118–123), Tests :152–175, Acceptance :183–194.
   `docs/design/components.md:40` (worktree copy) repeats Ruling 6 and ties the tile to `ToolButton` `selected`.
4. The build brief `/tmp/coordmsg/train10/brief-build-D4c.md` (read-only). Its "Coordinator rulings for this start"
   (:68 on) bind D4c and amend the spec: base (:70–72), CSS list at CP-19 (:77–87), Deliverable 5 and the colour
   square (:88–108), TSX (:111–113), Ruling 12 at CP-19 (:114–118), D4a review items and KNOWN_ISSUES lines to dispose
   of (:119–134), evidence (:135–143), bundle (:144–145), one queued gate for two full CIs (:146–153), train 10 (:154).
5. The note `docs/notes/D4c.md`: selectors :49–98, `KNOWN_UNDEFINED` :100–110, colour square :112–114, wave 3
   :116–119, Ruling 12 :121–124, bundle :126–132, dispositions :134–148, tests :150–161, shots :163–168, runs :170–216.
6. Background: `git show Kav-1n/train-10:docs/notes/T10b-review.md` issue 3 (:167–181); the KNOWN_ISSUES lines
   tagged D4c (`git show Kav-1n/train-10:docs/KNOWN_ISSUES.md | grep -n D4c`); the direction's CSS
   (`git show f991e42:docs/design/directions/tldraw-ink-lavender/direction.css`); `docs/design/toolbar-rows.json`.
7. The diff: every changed file, the new spec included.

## What to check

1. **Scope and CI.** `git diff --name-only 9a13438...HEAD` lists only files inside Allowed paths (D4c.md:38–63) plus
   `ColorPicker.tsx` (brief :111–113), and the only `ToolButton.tsx` change is the class hook (:35). A missing
   per-branch full CI is **not a finding** (brief :146–153): record ticket 17 with its head (`dc1239b`; `fbe65d6` adds
   only the note) and add your light runs on HEAD. Confirm from its log that the specs D4c.md:173–175 names passed
   (`b3-toolbar`, `b3-tools`, `b3s-*`, `editor-layout`, `b5-text`, U2's, `u1-*`), unedited but for item 2's line.
2. **Ruling 12 and the radial wait.** `git diff --numstat --diff-filter=MDR 9a13438...HEAD -- e2e/` must print only
   `1 0 e2e/b3-toolbar.spec.ts`: `dc1239b` adds `await settleTransitions(page);` at :401 of [TOOL-3] (:319), before
   `boundingBox()` (:403). The assertions (:404–413, the radial at (20 ± 1, 44 ± 1)) are unchanged and the spec is
   allowed (D4c.md:50–51), so nothing is loosened. The cause is real: `.radialHalo` named the undefined
   `--duration-snappy` / `--ease-snappy`, so no animation ran; with D4c.md:98's `--motion-snappy-*` (348 ms and a
   `linear()` spring, `tokens.css:248–249`) the `scale(0.82 → 1)` bloom (`ToolsUi.module.css:262–274`) runs, and
   reduced motion removes it (:276–280). But `settleTransitions` (`e2e/support/media.ts:14–24`) ignores CSS
   animations, so the wait may hold only by timing. Log `document.getAnimations()` right after it in a /tmp copy, on
   `chromium-landscape` and `webkit-landscape` (the author ran `b3-toolbar` on WebKit only as `webkit-slim` `@layout`,
   note :187). If the bloom can still run: **minor**, use `waitForAnimations` (`e2e/support/settle.ts:9`). The note's
   "previously completed in 0ms" (:124) should say "did not run" (nit).
3. **Ruling 6: no other button gets the tile.** `ToolButton.tsx:35` adds `.toolSelected` whenever `selected === true`;
   `src/ui/toolbar/ToolbarCapsule.tsx:206–211` passes `selected={item.pressed}` to every non-preset slot, and `pressed`
   is the action's `checked` (`src/app/editor/toolbarItems.ts:144`). Three slots (:23–38) are toggles with a `checked`:
   `record` (`audio.recordToggle`, `src/features/audio/extensionRuntime.ts:150`), `pageNavigator`
   (`page.navigatorToggle`, `src/features/templates/actions.ts:265`) and `focus` (`view.focusToggle`,
   `src/app/editor/tools/ui/ToolsOverlay.tsx:346`). Hypothesis from code, not seen in a browser: each, pressed and on
   screen, shows the solid tile, against Ruling 6 and "Only tools get the tile" (D4c.md:88, :188–189). Show each
   pressed, light and dark, where its slot is in an island or the utility pill (`toolbar-rows.json`; `b8-audio`
   starts a recording); say so if Focus mode hides its own button. If confirmed it is **major**, but D4c.md:77–79
   names this very `selected={item.pressed}` and a clean fix needs `ToolbarCapsule.tsx` or `toolbarItems.ts`, outside
   D4c's paths (D4c.md:58–60): propose the smallest fix (say, only `tool.select:*` slots get `.toolSelected`) and mark
   it **needs a coordinator ruling**. The unit case (`primitives.test.tsx:69`) and the E2E check only tools.
4. **The solid tile (`src/ui/primitives/Button.module.css`).** `.iconBtn` :97–116 (44 px, 8 px `--radius-md`), hover
   :118–120, pressed :122–125, `.selected` :141–145, `.toolSelected` :147–151, its hover and pressed :153–157, the
   1.5 px `--icon-on-accent` ring on `.inkBar` and `.badgeDot` :159–162, high contrast :205–215 (media) and :217–225
   (attribute). Against Deliverable 3 (D4c.md:76–89) and Rulings 4–6:
   - Contrast (3:1 for the glyph and for the tile against the island, 4.5:1 for text), from the token hexes and the
     computed colours in every state (force hover, pressed and `:focus-visible` with CDP `CSS.forcePseudoState`):
     icon on tile 5.88 / 8.88, on hover 7.67 / 11.05, tile on island 5.73 / 7.57 (light / dark, D4c.md:118–119). A
     pressed tool must keep the tile (its rule follows the generic `:active` rule at equal specificity).
   - Focus ring (`src/design/global.css:64–68`: 2.5 px at a 2 px offset plus a 5 px halo): `--focus-ring` has the
     tile's colour in both themes (`tokens.css:90`, :387, :465). It must reach 3:1 against the island and the halo,
     read as separate from the tile and not be clipped; the island pads 4 px (`Toolbar.module.css:43`) and
     `.islandCompact` 2 px (:61), so the ring reaches past the island edge.
   - Forced colours (Chromium) and `prefers-contrast: more`: the selected tool stays distinguishable. The app never
     sets `data-contrast` (`src/app/theme/applyTheme.ts:7`), so an iPad runs only the media branch, but [TOOL-1] high
     contrast (spec :242) drives only the attribute, as u1 [SET-1] does: probe `emulateMedia({ contrast: 'more' })`.
   - An ink equal to the tile (`#9373D1` light, `#BCA5F2` dark) keeps a visible ink bar through its ring.
   - `.accentSubtle` (:164–166) follows `.toolSelected` at equal specificity and would void the tile (no caller; nit).
5. **Custom colour square (`ColorPicker.tsx:321`).** Before, the undefined `var(--surface-canvas)` voided the whole
   inline `background` (`background-image: none`, `colorsquare-before-*.png`). Now both ends are hex from
   `oklchToHexClamped` (L 0.15 at the bottom, 0.93 at the top left, chroma 0), as the brief asked (:98–108); the
   browser never sees `oklch()`, so engine support is not in question (iPadOS floor 18.4, ADR 0001 :47). In Chromium
   and WebKit, light, dark and an OLED paper, for three hues: the gradient shows, and a tap at the top left and at the
   bottom picks the colour shown (`handleSquarePointer`, :134–143). The right end `(0.65, 0.24)` predates D4c and does
   not match a top-right tap (L 0.93, C 0.28): a follow-up. `.strokePreview` (`ToolsUi.module.css:176–181`) is now
   `--bg-surface`. [TOOL-2] (spec :362) checks only that `background-image` is not `none`, as the brief asked. Say
   whether the colour-square KNOWN_ISSUES entries can close (train 10 :739–744; main :719–723 and :761–764).
6. **The 15 `KNOWN_UNDEFINED` names (D4c.md:93–106; note :100–110).** `ToolsUi.module.css` (10): `--surface-elevated`,
   `--accent-soft`, `--surface-canvas`, `--text-xs`, `--text-sm`, `--font-mono`, `--glass-blur`, `--duration-snappy`,
   `--ease-snappy`, `--z-overlay`; `FormatBar.module.css` (2): `--surface-glass`, `--surface-raised`; `text.module.css`
   (1): `--surface-raised`; `ZoomBoxPane.module.css` (1): `var(--z-base, 1)` → `1`; `Audio.module.css` (1):
   `--accent-highlight` → `--accent-brand`. The CSS grep below prints nothing; unfiltered it finds only
   `src/features/audio/replay.ts` and its test, which stay by ruling (brief :96–97); `cssVars.test.ts` is unedited.
   Check each replacement exists in `src/design/tokens.css` and follows D4c.md:94–105. A void declaration that now
   applies changes what shows, so check each newly rendering surface: the FormatBar is an opaque `--glass-bg` panel
   (it was transparent), `.handle::before` gets its fill, `.radialHalo` its hairline, the pipette banner
   (`ToolsUi.module.css:361–366`) stacks at `--z-popover` 50 (toolbar 40, toast 70, `tokens.css:220–223`), and
   `.hexInput` takes the UI font with tabular figures and `--border-control` (Ruling 16: 3:1 on its real background).
7. **Wave-3 modules and the SegmentedControl.** ZoomBoxPane (`--z-base`), Audio (`.iconBtn` 8 px; check its 13
   remaining `--radius-full` against the round list of D4c.md:90–92), FindBar (`.bar` 10 px) and `Forms.module.css:38`
   (`.segBtn:not(.segBtnActive):hover:not(:disabled)`, Ruling 7, "(U1, D4c)" in KNOWN_ISSUES). No layout shift and no
   regression: run "[INK-8] Zoom Box" (`e2e/b3x-ink-extras.spec.ts:718`, `@layout` :979, 320 to 1366), the Find bar
   (`e2e/b10-search.spec.ts:1026`) and B8g (`e2e/b8-audio.spec.ts:760`). Spot-check note :116–119 ("already compliant").
8. **Chrome map and opaque panels (D4c.md:114–117).** No surface moves, no control is added or removed, nothing
   under `[data-paper]` changes, `toolbar-rows.json` and the 8 pt undo/redo gap stay. Measure `.island`
   (`Toolbar.module.css:41–57`), `.islandCompact` (:59–62), `.islandVertical` (:64–74) and the drop zones (:281–324)
   at every dock edge and at 320: all 10 px. Note :142 says six menus and panels are asserted opaque: confirm or refute
   (the editor More menu and the Pen options popover seemed unread) and read each in light and dark.
9. **The new tests.** The unit case (`primitives.test.tsx:69`) and the 12 E2E tests (spec :130, :188, :242, :302, :337,
   :362, :394, :416, :475, :509, :538, :556) match D4c.md:152–172; the failure proofs show each fails without its rule.
   Confirm or refute: :238 accepts an `outlineOffset` of `'0px'` as well as `'2px'` (D4c.md:87 wants 2 px); the RT
   block (:257–268) cannot tell RT on from off while `--glass-rt-bg` equals `--glass-bg` (`#fcfcfc` in light,
   `tokens.css:105`, :109; check dark); :213 must find the ink bar as the first `span[aria-hidden="true"]`; the colours
   (:33–56) are hard-coded; [SEL-1], [PAGE-1], [TOOL-3] and the [TOOL-2] round checks run in light only; `@desktop`
   (:509) runs only on `chromium-desktop`, which the gate never ran.
10. **Accessibility.** At 1366×1024, 1180×820, 1024×768, 820×1180, 507×1180 and 320×800 (D4c.md:123), light and dark:
    44×44 pt targets; focus rings at 3:1 against the islands and not clipped by an island or a scroller; field
    boundaries 3:1; islands, menus and the tile legible under high contrast (both branches) and reduced transparency;
    reduced motion adds no motion; `DockPopover` stays the single-pointer and keyboard path (2.5.7); names, roles and
    `aria-pressed` (`ToolButton.tsx:47`) unchanged. Run axe yourself (`expectNoAxeViolations`) where the suite does
    not: dark at 320, high contrast, the radial palette, the Find bar, the Zoom Box and the audio bar.
11. **Shots and Ruling 13.** Compare the author's 15 PNGs in `.shots/D4/after-d4c/` with D4a's `after-d4a-cp19/` (D4c's
    base looks like it) and `before/` in `~/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/`, and with the
    approved `editor-{light,dark}-1180x820` and `tool-options-light-1180x820` in
    `~/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/tldraw-ink-lavender/`. Expected: 10 px islands, 8 px
    buttons, the solid Pen tile, opaque panels; `library-*` and `sheet-*` as in `after-d4a-cp19`. Ruling 13
    (D4a.md:291–293, the lockup) is D4b's: not a D4c finding; nor is card order (D4d fixes the seed). Take your own
    shots for disputes and for item 3, light and dark, at 1180×820, 820×1180, 507×1180 and 320×800.
12. **T10b review issue 3 (a requested addition).** `git show Kav-1n/train-10:docs/notes/T10b-review.md` (:167–181)
    asks for `scroll-margin-block: 4px` on `.renameInput` (`src/app/editor/elements/ElementsPopover.module.css:190`,
    ring :204–207), so that the rename field's focus ring is not cut off at 320 pt. D4c owns the file (brief :78) and
    did not touch it; the `scrollIntoView` that exposes it (`ElementsPopover.tsx:246–248`) is only on train 10. List it
    under "Requested for the fix round" as a **nit**, with that evidence and KNOWN_ISSUES "(B3e, D4c)" (train 10 :699).
13. **Bundle.** `npm run build && npm run check:bundle` on HEAD. The note gives 192.8 KB gz for the library entry and
    223.4 KB for the editor chunk (precache 9.89 MB, 383 files), +0.0 KB against D4a after CP-19 (`d7ba0fc`); caps
    200 KB (library delta at most 1.0 KB, `_feature-common.md` P1) and 250 KB. CSS and a class hook barely move JS.
14. **Composition and merge risk.** At 08:28 UTC, `git merge-tree --write-tree --name-only` printed only a tree id for
    `Kav-1n/d4c-editor` with `Kav-1n/train-10` (`0d364a2`), `Kav-1n/d4b-library` (`7d0a11f`), main (`4e1413d`) and
    the three T10 branches: none changes D4c's 17 files, so the overlaps expected earlier (the `Overlays`,
    `StatusHost`, `ElementsPopover` and `Forms` modules) do not appear. Re-run on the current heads; give a resolution
    for anything you find. Seams: train 10's `ToolbarCapsule.tsx` (adds `data-nen-toolbar`; item 3's `selected` is
    untouched), `ElementsPopover.tsx` (item 12), `e2e/b8-audio.spec.ts` and `e2e/b10-search.spec.ts` (audio bar, Find
    bar), D4b's menus in `Overlays.module.css` ([SEL-1] reads their opacity). If cheap, run `e2e/d4c-editor.spec.ts`
    on a /tmp extract of the train 10 merge. D4c goes into train 11 after it merges main once train 10 lands.
15. **Known failure, not D4c's.** `e2e/gestures-keyboard.spec.ts:208` ([GEST-4][HIST-1], waiting for "Undid stroke")
    was flaky in the D4a and D4b gates: B13's one-time shortcuts tip replaces that text in the single polite live
    region. The coordinator fixed it test-only on train 10 (`39c21b5`); it passed in D4c's gate. Do not chase it.

## Checks to run

Run these on the head you review, one at a time, in the foreground:

```bash
. scripts/env.sh && export E2E_PORT=5912 E2E_WORKERS=2 && mkdir -p /tmp/nen-d4cr
git log --oneline -1; git status --short; git merge-base HEAD Kav-1n/train-10       # 9a13438
git log --format='%h %cI %s' 9a13438..HEAD; git diff --stat 9a13438...HEAD
git diff --name-only 9a13438...HEAD                                 # item 1: all inside Allowed paths
git diff --numstat --diff-filter=MDR 9a13438...HEAD -- e2e/         # only: 1 0 e2e/b3-toolbar.spec.ts
N='surface-(elevated|canvas|glass|raised)|accent-(soft|highlight)|text-(xs|sm)|font-mono|glass-blur'
N="--($N|duration-snappy|ease-snappy|z-overlay|z-base)([^a-z0-9-]|\$)"
git grep -nE -e "$N" -- 'src/app/editor/**/*.css' 'src/features/**/*.css' 'src/ui/**/*.css'   # nothing
git grep -nE -e "$N" -- src/app/editor src/features src/ui      # only src/features/audio/replay{,.test}.ts
nice -n 10 timeout 1200 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 9a13438
nice -n 10 timeout 900 npx vitest run --maxWorkers=2 src/design src/ui/primitives/primitives.test.tsx
nice -n 10 timeout 900 npm run build && npm run check:bundle
nice -n 10 timeout 900 npm run build:e2e
ss -ltnp | grep -w 5912                                    # before every Playwright command: must print nothing
P='nice -n 10 timeout 900 npx playwright test --workers=2 --project'
$P chromium-landscape e2e/d4c-editor.spec.ts
$P chromium-desktop e2e/d4c-editor.spec.ts                 # the @desktop case only
$P webkit-landscape e2e/d4c-editor.spec.ts
$P chromium-landscape e2e/b3-toolbar.spec.ts
$P webkit-landscape e2e/b3-toolbar.spec.ts -g 'radial palette entry point'
$P chromium-landscape e2e/b5-text.spec.ts
$P chromium-landscape e2e/b3x-ink-extras.spec.ts -g 'Zoom Box'
$P chromium-landscape e2e/b10-search.spec.ts -g 'Find bar'
$P webkit-split e2e/b8-audio.spec.ts -g 'B8g'; $P webkit-slim e2e/b8-audio.spec.ts -g 'B8g'
$P chromium-landscape e2e/u1-a11y-and-shell.spec.ts
D4_SHOTS=review-d4c $P chromium-landscape e2e/d4-shots.spec.ts      # only to re-take a disputed shot
for b in Kav-1n/train-10 Kav-1n/d4b-library Kav1n/feat-notenoughnotes-ipad-app; do
  echo "== $b"; git merge-tree --write-tree --name-only "$b" Kav-1n/d4c-editor
done
```

- The author's runs (note :172–189): `d4c-editor` 11/11 on `chromium-landscape` and `webkit-landscape`, `@desktop`
  1/1 on `chromium-desktop`, `b3-toolbar` 7/7 on `chromium-landscape`. Explain any difference. `git merge-tree`
  prints the tree id, then conflicted files and messages, and exits 1 on conflict.
- Items 3, 4, 5, 8 and 10 go in one or two probe specs under `/tmp/nen-d4cr/probe/`, run through a probe config, one
  project per command (`chromium-landscape`, then `webkit-landscape`; the probes size the page themselves).

**Failure proofs.** Set up the copy once, check it, and run the unmutated targeted tests there once as the control:

```bash
. scripts/env.sh && W=$PWD && T=/tmp/nen-d4cr/tree && mkdir -p "$T" && git archive HEAD | tar -x -C "$T" \
  && cp -al node_modules "$T/" && rm -rf "$T/node_modules/.vite" "$T/node_modules/.cache" \
  && cd "$T" && nice -n 10 timeout 900 npm run build:e2e
```

Per mutant: change one rule in `$T`, rebuild there (`npm run build:e2e`), run the named test alone there (`npx
playwright test e2e/d4c-editor.spec.ts --project chromium-landscape --workers=2 -g '<title part>'`, or Vitest for the
unit case), record the result and the failing assertion, restore with `cp "$W/<file>" "$T/<file>"` and check that
`diff -r "$W/src" "$T/src"` and `diff -r "$W/e2e" "$T/e2e"` print nothing. One build may carry several mutants only
when each targets a different test and none changes what another reads. Settle "gap" rows (no assertion on the
property) by reading the test, and report each gap with a severity. Add at least two mutants of your own. A "fail"
row that stays green is a defect: at least major when that test exists to guard the rule.

| # | Requirement | Mutation in `$T` | Expected |
|---|---|---|---|
| 1 | Tile class hook | `ToolButton.tsx:35`: delete the `styles.toolSelected` line | fail: unit [TOOL-1] and E2E [TOOL-1] tile |
| 2 | Tile fill | `Button.module.css:147–151` background → `var(--bg-selected)` | fail: [TOOL-1] tile |
| 3 | Tile hover | delete `:153–157` | fail: [TOOL-1] tile (hover fill) |
| 4 | Ink-bar ring | delete `:159–162` | fail: [TOOL-1] tile (ink-bar ring) |
| 5 | HC tile, attribute | drop `.toolSelected` from `:217–225` | fail: [TOOL-1] high contrast |
| 6 | HC tile, media query | drop `.toolSelected` from `:205–215` | gap: the test drives only the attribute |
| 7 | Focus ring outside the tile | add `.toolSelected:focus-visible { outline-offset: 0 }` | gap? :238 accepts `0px` |
| 8 | 10 px island | `Toolbar.module.css:44` → `var(--radius-full)` | fail: [TOOL-1] islands |
| 9 | 8 px icon button | `.iconBtn` radius (`Button.module.css:97–116`) → `var(--radius-full)` | fail: [TOOL-1] islands |
| 10 | Compact island, drop zones | `.islandCompact` → `border-radius: var(--radius-full)`; then `:284` | gap? |
| 11 | Round Focus puck | `.focusPuck` radius → `var(--radius-md)` | fail: [TOOL-2] round |
| 12 | Colour square | restore line 321 of `ColorPicker.tsx` from `9a13438` | fail: [TOOL-2] colour square |
| 13 | `.hexInput` boundary | `.hexInput` border colour → `var(--border-subtle)` | fail: [TOOL-2] colour square |
| 14 | Halo hairline | `.radialHalo` border → `1px solid var(--glass-border)` | fail: [TOOL-3] halo |
| 15 | Opaque FormatBar | `FormatBar.module.css` `.bar` background → `var(--surface-glass, var(--surface-raised))` | fail: [TXT-1] |
| 16 | Selection palette radius | `SelectionActionBar.module.css` `.palette` radius → its `9a13438` value | fail: [SEL-1] |
| 17 | Hovered selected segment | `Forms.module.css:38` → its `9a13438` selector | fail: [TOOL-1] @desktop on `chromium-desktop` |
| 18 | RT can fail | `src/design/tokens.css:109` light `--glass-rt-bg` → `#ffd0d0` | fail: [TOOL-1] RT block |
| 19 | Radial wait | delete `e2e/b3-toolbar.spec.ts:401` | fail: b3-toolbar [TOOL-3] (x ≈ 40) |
| 20 | axe can fail | an island label or `.hexInput` text colour → `var(--border-control)` (about 3.4:1) | fail: [APP-1] axe |

## Output: `docs/notes/D4c-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The head you reviewed, the base and both merge-base checks, and the `git status --short` you found at the start.
- The gate's runs with their head, and your light runs: each command, its exit code and the tail of its output.
- Tables: a **probe table** (property -> probe -> expected -> actual -> OK or DEFECT); a **toggle table** for item 3
  (slot -> size -> theme -> pressed fill -> tile or not); a **contrast table** for items 4, 6 and 10 (pair -> state ->
  light -> dark, with what renders each pair); a **shot table**, one row per pair (expected changes seen ->
  regressions -> OK or DEFECT); the **failure-proof table** with a result for every row and your own mutants; a
  **composition table** (branch -> head -> conflicted files -> semantic seams -> resolution); a **bundle table**
  (library entry and editor chunk, D4a -> HEAD -> delta in KB gz against the caps; precache).
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **repro** (the probe, command or shot that shows it) and a **suggested fix**.
- "Requested for the fix round": item 12 and any small addition the author should make in its own files.
- Your view on each disposition in the note (:134–148): D4a review Issues 6 and 7 and Nit 12, the SegmentedControl and
  `.hexInput` fixes, the colour square, the opaque-menu claim and the six KNOWN_ISSUES lines left unchanged (lasso
  Done button, lasso dot, `aria-expanded`, badge cap and 320 pt More sheet, Obsidian ink dot, cramped Pen options).
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- "Follow-ups for KNOWN_ISSUES": every finding below major as one entry in the file's format
  (`- (D4c) <what is wrong and where>. <who fixes it>.`, wrapped at 120 characters), ready to paste, with an owner;
  then the existing D4c entries that can close.
- Mark anything you could not verify as **unverified**. Real-iPad behaviour always is: the tile under Pencil hover,
  Increase Contrast, VoiceOver's pressed states, `linear()` easing on old iPadOS, a hardware keyboard in Split View.
- Keep every line of the review at most 120 characters (table rows excepted).

**Severity.**
- **Blocker:** a control on a covered screen that no pointer or keyboard path reaches; a text pair under 4.5:1, or a
  glyph, boundary or focus ring under 3:1, that D4c introduces in a lasting state; a new axe violation; a token,
  string, icon, `toolbar-rows.json`, model, storage or sync change; an edit outside Allowed paths and brief :111–113.
- **Major:** a guard that cannot fail for the rule it names; a pre-existing E2E assertion loosened, skipped or deleted
  (Ruling 12); a decision that contradicts a ruling (such as the tile on a pressed toggle, item 3); a regression in an
  existing spec; a surface that moves, or a control added or removed; a legibility regression in a shot pair.
- **Minor:** a real defect with limited reach or a workaround, such as a wait that holds by timing, a missing test on
  a secondary branch (dark, the media branch of high contrast) or a note claim the spec does not back.
- **Nit:** wording, comments, figures in docs, naming, line length (the note has 75 lines over 120 characters).
- **PASS** means no blocker and no major. Minors and nits ride along: the coordinator decides whether the author fixes
  them in the fix round or they go to KNOWN_ISSUES.

## Done means

- `docs/notes/D4c-review.md` is committed alone on `Kav-1n/d4c-editor` as `docs(review): D4c review`. After the
  commit, `git status --short` shows only the leftovers you recorded at the start, `git diff --stat` is empty, nothing
  new is in `.shots/D4/after-d4c/`, no `vite preview` of yours runs and port 5912 is free.
- Every command in "Checks to run" is recorded with its exit code on the head you reviewed (merge-tree for all three
  branches; bundle figures from `check:bundle`); every focus item 1–15 has a conclusion; every probe and failure-proof
  row has a result or is marked unverified, with at least two mutants of your own.
- When you finish, delete the copies you made under /tmp for this work (probe, mutation or review copies, temporary
  specs, build output) and nothing else.

Time box: about two hours of review work; due about 11:15 UTC. Then send **exactly one** `worker_done` with a
3-sentence body: the verdict, issue counts by severity and the review commit hash; the checks you ran; the top issues.

## Coordinator rulings for this review (2026-12-09)

- No full CI on this branch: the gate (ticket 17) stands; the 8-project suite runs once on train 11's CI.
- WebKit: only the runs in "Checks to run" and your probes (`webkit-portrait` only if a portrait question remains).
- Not D4c findings: Ruling 13 (the lockup), `gestures-keyboard.spec.ts:208` and card order.
- Item 3: report what you see with a proposed fix and say whether it needs files outside D4c's Allowed paths; the
  coordinator rules on it before the fix round. T10b issue 3 is a requested addition (nit), not a defect of D4c.
- Composition: list conflicted files and semantic seams with a resolution for each; resolve nothing.
