VERDICT: FIX NEEDED

# D4c review: editor chrome, toolbar and primitives

- **Head reviewed:** `fbe65d6` on `Kav-1n/d4c-editor` (2026-12-09 08:07 UTC, adds only the note; last code commit
  `dc1239b`, 07:05). **Base:** `9a13438`.
- **Merge-base checks:** `git merge-base HEAD Kav-1n/train-10` printed `9a13438703f190847b09f98a2e7de000597e8491` and
  `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app` printed `6091088159c7db2fcb82722665dc44c25eb60f28`. Both
  are as expected.
- **`git status --short` at the start:** empty, and still empty before this file was written (09:58). The author's
  git-ignored `dist/`, `dist-e2e/`, `test-results/` and `.shots/` were left alone. Nothing of mine is in
  `.shots/D4/after-d4c/` (15 author files, last written 07:10).
- **Reviewer:** Antigravity worker, task `task_48840f886b7a`, dispatch `ctx_6a64af6711f7`. The review spec names
  `claude-opus-5-5`, but this worker did the review. **Date:** 2026-12-09, received 08:54 UTC. **Port:** 5912.
- **Change (`git diff --stat 9a13438...HEAD`):** 6 commits, 17 files, +939 / −49.

## Summary

D4c does what the brief asks, in CSS:

- 10 px islands and bars and 8 px icon buttons.
- A solid lavender tile for the active tool, with a legible icon in every state (5.88 to 11.05:1).
- Opaque editor panels, the 15 `KNOWN_UNDEFINED` names gone and a colour square that renders.

Scope is clean: 17 files, all allowed. No existing assertion is loosened, no new axe violation appears, the bundle
does not move, and the branch merges cleanly with every live branch.

Two majors stand in the way of a PASS:

1. **Pressed toggles get the solid tile.** Record and Page navigator, when pressed, show the same tile as the active
   tool, against Ruling 6. The clean fix needs one line in `ToolbarCapsule.tsx`, outside D4c's paths, so it **needs a
   coordinator ruling**.
2. **The focus-ring test cannot fail.** It accepts the `0px` offset it should forbid; failure-proof row 7 stayed
   green.

**Counts:** 0 blockers, 2 majors, 9 minors, 6 nits.

## Runs

### The gate (ticket 17, head `dc1239b`; `fbe65d6` adds only the note)

Log: `~/.local/state/NotEnoughNotes/ci-logs/d4c-editor-20261209-071203.log`.

- **Pre-E2E stages:** all 11 passed.
  - tokens 320/320; coverage 368 files and 4360 tests; `check:dist` 387; deps 597; audit 0.
  - bundle 192.8 / 223.4 KB gz; precache 9.89 MB.
- **`chromium-landscape`:** 327 passed, 16 skipped, 0 failed (15.2 min).
- **The specs D4c.md:173–175 names** all passed there, unedited except `b3-toolbar.spec.ts:401`:
  - `d4c-editor` 11, `b3-toolbar` 7, `b3-tools` 5, `b3s-*` 34, `editor-layout` 1;
  - `b5-text` 12 (plus 2 `@layout` skips, :53 and :58), U2's 5, `u1-*` 18.
- **Also green:** `b3x-ink` 5, `b10-search` 11, `b8-audio` 7 and `gestures-keyboard.spec.ts:208` (item 15).

### My light runs on HEAD `fbe65d6`

Every shell: `. scripts/env.sh && export E2E_PORT=5912 E2E_WORKERS=2`, from the worktree root. Port 5912 was free
before every Playwright command. Logs are in `/tmp/nen-d4cr/*.log` (deleted at the end). The probe spec, its config
and its 169 results (one JSON line each: `p` project, `key` probe, `value`) are kept in `.shots/D4c-review/probe/`
(git-ignored), so every "probe `item…`" reference below can be looked up there.

For Playwright: `P='nice -n 10 timeout 900 npx playwright test --workers=2'`. The spec's `--project <name>` form
fails ("Project(s) "e2e/d4c-editor.spec.ts" not found", because `--project` is variadic), so I used
`--project=<name>`.

| # | Command | Exit | Tail |
|---|---|---|---|
| 1 | `git log --oneline -1; git status --short; git merge-base HEAD Kav-1n/train-10` | 0 | `fbe65d6 (HEAD -> Kav-1n/d4c-editor) docs(notes): add D4c hand-off note`; empty; `9a13438703f1…` |
| 2 | `git log --format='%h %cI %s' 9a13438..HEAD; git diff --stat 9a13438...HEAD` | 0 | `5ffab00`, `5e6940d`, `a523b57` (06:43:59), `84badf8` (07:01:37), `dc1239b` (07:05:15), `fbe65d6` (08:07:46); `17 files changed, 939 insertions(+), 49 deletions(-)` |
| 3 | `git diff --name-only 9a13438...HEAD` | 0 | the 17 files listed under item 1 |
| 4 | `git diff --numstat --diff-filter=MDR 9a13438...HEAD -- e2e/` | 0 | `1 0 e2e/b3-toolbar.spec.ts`, nothing else |
| 5 | CSS `git grep` of the review spec (:206–208) | 1 | no output |
| 6 | unfiltered `git grep` (:209) | 0 | `src/features/audio/replay.test.ts:180` (`setProperty`), `src/features/audio/replay.ts:644` and `:728` (comments only) |
| 7 | `nice -n 10 timeout 1200 …/scripts/check-changed.sh -b 9a13438` | 1 | Prettier, ESLint and 4× `tsc` pass; Vitest `Test Files 1 failed \| 151 passed (152)`, `Tests 1 failed \| 1763 passed (1764)`: `src/sync/engine/downloads.test.ts` "eager download order…", `expected ['uploaded'…] to deeply equal ['remote'…]`, load about 70 |
| 7b | `nice -n 10 timeout 900 npx vitest run --maxWorkers=2 src/sync/engine/downloads.test.ts` | 0 | 4 passed: a load flake in sync, outside D4c's files |
| 8 | `nice -n 10 timeout 900 npx vitest run --maxWorkers=2 src/design src/ui/primitives/primitives.test.tsx` | 0 | 3 files, 11 tests passed |
| 9 | `nice -n 10 timeout 900 npm run build && npm run check:bundle` | 0 | library 192.8 KB ≤ 200; editor chunk 223.4 KB ≤ 250; precache 9.89 MB (383 files) ≤ 12 |
| 10 | `nice -n 10 timeout 900 npm run build:e2e` | 0 | precache 408 entries (10165.82 KiB) |
| r1 | `$P --project=chromium-landscape e2e/d4c-editor.spec.ts` | 0 | 11 passed (2.2m) |
| r2 | `$P --project=chromium-desktop e2e/d4c-editor.spec.ts` | 0 | 1 passed (:509 `@desktop`, 7.6s) |
| r3 | `$P --project=webkit-landscape e2e/d4c-editor.spec.ts` | 0 | 11 passed (2.2m) |
| r4 | `$P --project=chromium-landscape e2e/b3-toolbar.spec.ts` | 0 | 7 passed (1.1m) |
| r5 | `$P --project=webkit-landscape e2e/b3-toolbar.spec.ts -g 'radial palette entry point'` | 0 | 1 passed (:319, 12.7s) |
| r6 | `$P --project=chromium-landscape e2e/b5-text.spec.ts` | 0 | 12 passed, 2 skipped (50.3s) |
| r7 | `$P --project=chromium-landscape e2e/b3x-ink-extras.spec.ts -g 'Zoom Box'` | 0 | 2 passed (:718 and :979 `@layout`, 41.0s) |
| r8 | `$P --project=chromium-landscape e2e/b10-search.spec.ts -g 'Find bar'` | 0 | 1 passed (:1026, 26.3s) |
| r9 | `$P --project=webkit-split e2e/b8-audio.spec.ts -g 'B8g'` | 0 | 1 passed (:760, 48.1s) |
| r10 | `$P --project=webkit-slim e2e/b8-audio.spec.ts -g 'B8g'` | 0 | 1 passed (1.0m) |
| r11 | `$P --project=chromium-landscape e2e/u1-a11y-and-shell.spec.ts` | 0 | 13 passed (1.7m) |
| r12 | `D4_SHOTS=review-d4c $P --project=chromium-landscape e2e/d4-shots.spec.ts` | not run | no shot was disputed; my own shots are in `.shots/D4c-review/` |
| m | `git merge-tree --write-tree --name-only <b> Kav-1n/d4c-editor` for train-10, d4b-library, main and the 3 T10 branches (09:55) | 0 ×6 | a tree id each, no conflicted files (composition table) |

**Extra runs:**

| Run | Exit | Tail |
|---|---|---|
| Probe spec `/tmp/nen-d4cr/probe/probe-d4c.spec.ts` (own config, `--project=chromium-landscape`, then `webkit-landscape`) | 0, 0 | 5 passed each; 169 result lines; 93 shots in `.shots/D4c-review/` |
| Failure-proof control in `/tmp/nen-d4cr/tree` (`npm run build:e2e`, then `d4c-editor` on `chromium-landscape`, then Vitest `primitives.test.tsx`) | 0, 0, 0 | build ok; 11 passed (1.6m); 9 passed |
| Base `9a13438` axe probe (extract in `/tmp/nen-d4cr/base`) | 0 | 1 passed: the Zoom Box pill and toast-region items exist at base |
| Base `9a13438` `npm run build && npm run check:bundle` | 0, 0 | library 192.8 KB, editor chunk 223.3 KB, precache 9.89 MB (383 files) |
| train-10 merge tree `41e5016` (extract): `d4c-editor` on `chromium-landscape` | 0 | 11 passed (1.2m) |
| d4b merge tree `05b1f7f` (d4b head `df819c3`, extract): `npm run build:e2e`, then `d4c-editor` on `chromium-landscape` | 0, 0 | 11 passed (1.7m) |

No count differs from the author's runs (note :172–189). The author ran `b3-toolbar` on WebKit only as `webkit-slim`
`@layout`; r5 adds `webkit-landscape`, which is green.

## Conclusions on items 1–15

1. **Scope and CI: fine.**
   - The 17 files are all inside Allowed paths (D4c.md:38–56), plus `ColorPicker.tsx` (brief :111–113):
     - `docs/notes/D4c.md`; `e2e/b3-toolbar.spec.ts`, `e2e/d4c-editor.spec.ts`;
     - `src/app/editor/inkExtras/ZoomBoxPane.module.css`, `src/app/editor/selection/SelectionActionBar.module.css`;
     - `src/app/editor/tools/ui/{ColorPicker.tsx,ToolsUi.module.css}`;
     - `src/features/audio/ui/Audio.module.css`, `src/features/search/ui/FindBar.module.css`;
     - `src/features/text/text.module.css`, `src/features/text/ui/FormatBar.module.css`;
     - `src/ui/primitives/{Button.module.css,Forms.module.css,ToolButton.tsx,primitives.test.tsx}`;
     - `src/ui/status/Status.module.css`, `src/ui/toolbar/Toolbar.module.css`.
   - TS and TSX:
     - `ToolButton.tsx` adds one line, the class hook at :35.
     - `ColorPicker.tsx` changes one line (:321).
     - `primitives.test.tsx` adds 32 lines (the unit case).
   - No token, string, icon, `toolbar-rows.json`, model, storage or sync file is touched.
   - Ticket 17 and the named specs are recorded above.
2. **Ruling 12 holds; the radial wait holds by timing (issue 3, minor).**
   - The numstat prints only `1 0 e2e/b3-toolbar.spec.ts`, and the assertions at :404–413 are unchanged.
   - The cause is real: the bloom now runs (348 ms).
   - But `settleTransitions` skips CSS animations (`e2e/support/media.ts:14–24`). My Chromium probe found
     `radialBloom` still `running` right after it (t = 167 of 348 ms in light, 217 in dark). WebKit had finished.
   - Row 19 (delete :401) fails at :411/:412 with `Math.abs(x − 20)` = 1.037. That is a nearly finished bloom, not
     the note's x ≈ 40.26: the result depends on load.
   - At rest the menu sits at (21, 45), so the ±1 check has no margin left (issue 3).
   - The note's "previously completed in 0ms" (:124) should say "did not run" (issue 15).
3. **Ruling 6 is broken: MAJOR, needs a coordinator ruling (issue 1).**
   - Record and Page navigator show the solid tile when pressed, in light and dark, in both engines (toggle table).
   - Focus mode hides its own button, so the Focus toggle cannot show it.
   - The proposed fix needs one line in `ToolbarCapsule.tsx:211`, outside D4c's paths.
4. **The tile renders as specified, but its tests have gaps.**
   - Contrast passes in every state (contrast table).
   - The focus ring is solid, takes the tile colour, sits at a 2 px offset and is not clipped.
   - A pressed tool keeps the tile: `.toolSelected:active` (:153–157) follows `.iconBtn:active` (:122–125). With CDP
     `:active` the tile is #5E40A3 / #CEBCFA at scale 0.95.
   - A lavender ink stays visible through its ring.
   - Both high-contrast branches render a 2 px border.
   - Defects:
     - the focus guard cannot fail (issue 2, major);
     - the media branch is untested (issue 4) and so is the pressed state (issue 5);
     - forced colours lose the selected state (issue 9, pre-existing);
     - `.accentSubtle` comes after the tile in the cascade (issue 12).
5. **The colour square renders; the pick model does not match it everywhere (issue 10).**
   - The gradient shows in Chromium and WebKit, in light, dark and an OLED paper, for hues 30, 140 and 260.
   - Taps at the top left and the bottom left pick the colour shown (channel differences 1–4).
   - Taps at the bottom centre and the top right do not. The top-right end predates D4c.
   - `.strokePreview` renders `--bg-surface` (`ToolsUi.module.css:181`).
   - [TOOL-2] checks only that `background-image` is not `none`, as the brief asked.
   - The colour-square KNOWN_ISSUES entries can close, replaced by the narrower follow-ups for issues 10 and 11.
6. **The 15 `KNOWN_UNDEFINED` names: fine.**
   - The CSS grep prints nothing. Unfiltered, it finds only `replay.ts` (comments) and `replay.test.ts`
     (`setProperty`), which stay by ruling. `cssVars.test.ts` is unedited.
   - Every replacement exists in `tokens.css` and follows D4c.md:94–105.
   - The newly rendering surfaces are right:
     - the FormatBar is an opaque `--glass-bg` panel;
     - `.handle::before` has its fill;
     - the halo has its hairline;
     - the pipette banner stacks at `--z-popover` 50, under the toast at 70 (read from the CSS, not probed);
     - `.hexInput` uses Inter Variable with tabular figures and a 3.39 / 3.68:1 boundary.
   - Note :110 is inaccurate (issue 15).
7. **Wave-3 modules and the SegmentedControl: fine.**
   - ZoomBoxPane's z-index is now `1`; Audio `.iconBtn` is 8 px; FindBar `.bar` is 10 px.
   - Audio's 13 remaining `--radius-full` are round items or text pills under D4c.md:90–92 (`.notebookLinkBtn` :224,
     `.selectorBtn` :522, `.speedBtn` :755).
   - `Forms.module.css:38` reads `.segBtn:not(.segBtnActive):hover:not(:disabled)`, and row 17 guards it.
   - Zoom Box (:718, :979 `@layout`), the Find bar (:1026) and B8g (:760) on `webkit-split` and `webkit-slim` pass.
   - The note's "already compliant" spot checks (:116–119) are true: Pages `.drawer` and `.endCard` are 10 px with
     round pills, and Images `.bar` is 10 px.
8. **Chrome map: fine. Opaque-panel claim: overstated (issue 8).**
   - No surface moves and no control is added or removed. Positions match between the author's `after-d4c` and D4a's
     `after-d4a-cp19` shots.
   - `toolbar-rows.json` and the 8 pt undo/redo gap are untouched. `Toolbar.module.css` changes only two radii and the
     comment at :514.
   - Radii are 10 px everywhere I measured:
     - every island at all four dock edges, at 1180 and 320, in light, in both engines;
     - `.islandCompact` (inherits 10 px), `.islandVertical` and `.dockDropZone`;
     - in dark, the islands at 1366, 1180, 820 and 720.
   - No test reads the editor More menu or the Pen options popover. Both are opaque in my probe (1 px border, 10 px, no
     backdrop, rgb(252, 252, 252) / rgb(32, 32, 37)).
9. **The new tests match D4c.md:152–172 in coverage, with gaps.**
   - Failure proofs: 16 of 20 rows fail as expected. Row 5 is an equivalent mutant (variant r5b proves the guard).
     Rows 6, 7 and 10 are gaps. Of my mutants, m3 fails and m1 and m2 are gaps.
   - :238 accepts `'0px'`: **confirmed** (issue 2).
   - The RT block cannot tell RT on from off while the tokens are equal (light `#fcfcfc` at `tokens.css:105` and
     :109; dark `#202025` at :400/:404 and :478/:482): **confirmed**. Row 18 proves the block reads the token
     (issue 13).
   - :213 finds the ink bar as the first `span[aria-hidden="true"]`: **confirmed**. `Icon` renders an `<svg>`, and the
     ink-bar span (`ToolButton.tsx:56`) comes before the badge (:58). Row 4 fails at :216.
   - The colours at :33–56 are hard-coded: **confirmed** (issue 14).
   - [SEL-1], [PAGE-1], the [TOOL-3] halo and the [TOOL-2] round checks run in light only: **confirmed** (issue 6).
   - `@desktop` (:509) runs only on `chromium-desktop`: **confirmed**. The gate did not run it; r2 and the author did,
     and train 11's 8-project CI includes that project.
10. **Accessibility: fine for D4c's changes.**
    - 44×44 pt: no small target at any of the six widths (buttons checked: 1366 18, 1180 17, 1024 13, 820 12, 507 7,
      320 6; light = dark).
    - The focus ring is 5.73 / 7.57:1 against the island and 4.32 / 4.51:1 against its halo. It is not clipped at
      1180, 820, 507 or 320 (at 320 it extends 2 px past the compact island; no clipping ancestor cuts it).
    - Field boundaries reach 3:1 (`.hexInput`).
    - High contrast is legible in both branches.
    - Reduced motion adds no motion: Chromium has no animation after opening the radial; WebKit shows only a finished
      150 ms colour transition.
    - `DockPopover`, names, roles and `aria-pressed` are unchanged: the only TSX changes are `ToolButton.tsx:35` and
      `ColorPicker.tsx:321`.
    - axe where the suite does not run it:
      - clean: dark at 320, high contrast (media) light and dark, the radial in light, the Find bar light and dark,
        the audio bar while recording, light and dark;
      - two existing KNOWN_ISSUES items, both present at base `9a13438`, so not new:
        - the Zoom Box `label-content-name-mismatch` on the page pill (train 10 :240–244);
        - the transient toast `region` item (train 10 :274–279), seen when a toast was on screen (audio after stop,
          the radial in dark).
    - Forced colours: issue 9.
11. **Shots: fine.** See the shot table.
    - The editor and tool-options shots match the direction: 10 px islands, 8 px buttons, the solid Pen tile, opaque
      panels.
    - The `library-*` and `sheet-*` shots match `after-d4a-cp19`.
    - Ruling 13 and card order are not assessed (rulings).
    - My own shots (93 files, for items 3, 4, 5, 8 and 10) are in `.shots/D4c-review/`.
12. **T10b issue 3: requested (issue 17, nit).** See "Requested for the fix round".
13. **Bundle: fine.**
    - Against base `9a13438`: +0.0 KB for the library entry and +0.1 KB for the editor chunk (223.3 → 223.4).
    - Precache is unchanged.
    - The note compares with `d7ba0fc` (issue 15).
14. **Composition: clean.**
    - No conflict on any of the six branches, and none of them changes D4c's 17 files.
    - `d4c-editor` passes on the train-10 and d4b merge trees.
    - The seams and their resolutions are in the composition table.
15. **`gestures-keyboard.spec.ts:208`:** passed in the gate. Not chased.

## Probe table

The probes ran on `chromium-landscape` and `webkit-landscape`. The results are the same in both engines unless the
row says otherwise.

| Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|
| Active tool classes | Pen at 1180×820, light and dark | `.selected .toolSelected`, `aria-pressed="true"` | `_iconBtn _selected _toolSelected`, `aria-pressed="true"` | OK |
| Tile fill at rest | computed `background-color` | #7151B8 / #BCA5F2 | #7151B8 / #BCA5F2 | OK |
| Icon on tile | computed `color` | `--icon-on-accent` | #FFFFFF / #101011 (5.88 / 8.88) | OK |
| Hover | CDP `forcePseudoState(:hover)` | darker or lighter tile, no tint | #5E40A3 / #CEBCFA (7.67 / 11.05) | OK |
| Pressed tool | CDP `:active` and `:hover+:active` | keeps the tile | #5E40A3 / #CEBCFA, scale 0.95 | OK |
| Focus ring | CDP `:focus` + `:focus-visible` | tile colour, 2 px offset, halo | Chromium: solid 2 px (2.5 px at DPR 1), offset 2 px, tile colour, 5 px halo at alpha 0.2 / 0.25. WebKit: 2.5 px, offset 2 px | OK |
| Ring not clipped | ring box vs island and clipping ancestors at 1180, 820, 507, 320 | not cut | not cut; at 320 the ring extends 2 px past the compact island, which no ancestor clips. WebKit at 507: not focused (roving tab stop), so not measured | OK |
| Ink equal to the tile | Pen ink #9373D1 (light) / #BCA5F2 (dark) | visible bar | white ring 5.88:1 against bar and tile; dark ring #101011 8.88 against the tile and 3.23 against the ink | OK |
| HC, attribute | test :284–291 | 2 px border on the tile | passes (r1, r3) | OK |
| HC, media | `emulateMedia({ contrast: 'more' })` | tile plus a strong border | tile, 2 px #111114 / #F4F4F6 border (18.85 / 17.31 against the island); capsule #FFFFFF / #101011 with a 2 px border | OK, untested (issue 4) |
| Forced colours | Chromium `forcedColors: 'active'` | the selected tool stays distinct | Pen: white fill, black icon, 1 px black border; Highlighter: transparent fill on white Canvas, same icon and border | DEFECT, pre-existing (issue 9) |
| Pressed toggles | Record, Page navigator, Focus pressed | no tile (Ruling 6) | Record and Page navigator get the tile (toggle table) | DEFECT (issue 1) |
| Island radii | four dock edges at 1180 and 320 (light); islands in dark at 1366, 1180, 820, 720 | 10 px | 10 px everywhere; `.islandVertical` 10 px, `.dockDropZone` 10 px, `.islandCompact` inherits 10 px | OK |
| Opaque panels, light | editor More menu, Pen options popover | opaque, 10 px, no backdrop | rgb(252, 252, 252), 1 px border, 10 px, `backdrop-filter: none` | OK, untested (issue 8) |
| Opaque panels, dark | [SEL-1]'s five surfaces (selection bar, recolor palette, selection More, lasso options, canvas menu), More menu, Pen options | opaque, 10 px | rgb(32, 32, 37), 10 px, no backdrop, all of them | OK, partly untested (issues 6, 8) |
| 44×44 pt targets | every visible button at 1366, 1180, 1024, 820, 507 and 320, light and dark | ≥ 44×44 | none smaller | OK |
| Colour square renders | hues 30, 140 and 260; light, dark, OLED paper | gradient | `background-image` is the two-layer gradient; the ends are fixed hex | OK |
| Pick = shown, top left and bottom left | tap, then compare the picked hex with the pixel shown | equal | channel differences 1–4 | OK |
| Pick = shown, bottom centre | same | equal | off by 26 / 14 / 33 (Chromium) and 26 / 15 / 34 (WebKit) for hues 30 / 140 / 260, e.g. shown [18, 15, 15], picked #2C0100 | DEFECT (issue 10) |
| Pick = shown, top right | same | equal (predates D4c) | off by 162 / 95 / 133 and 165 / 110 / 137, e.g. picked #FFD0C7 | DEFECT, pre-existing (issue 10) |
| `.hexInput` | border and text colours, font | ≥ 3:1 boundary, UI font, tabular figures | 3.39 / 3.68; text 18.37 / 14.77; Inter Variable, `tabular-nums` | OK |
| Hex value fits | `#191820` in the field, author's `colorsquare-after-*` shots (not measured by the probe) | whole value | "#19182": one character clipped (before D4c: "#1918") | nit, pre-existing (issue 16) |
| Colour-square thumb | default ink at the bottom left, dark | ≥ 3:1 | ring #202025 on rgb(11, 11, 11) 1.21; fill 1.12 | DEFECT, not introduced (issue 11) |
| Radial wait | `document.getAnimations()` right after `settleTransitions` (radial opened via More) | none running | Chromium: `radialBloom` running (t 167 / 217 of 348 ms); WebKit: finished | DEFECT (issue 3) |
| Radial at rest | menu box after the animation finishes | (20, 44) ± 1 | (21, 45), 214×214: the halo's 1 px border insets the `inset: 0` menu | zero margin (issue 3) |
| Reduced motion | animations after opening the radial | none | Chromium none; WebKit one finished 150 ms colour transition | OK |
| axe on HEAD | `expectNoAxeViolations` in 13 states, Chromium and WebKit | no violations | 8 states clean; the Zoom Box (light, dark), audio after stop (light, dark) and the radial in dark hit two existing items, both present at base `9a13438` | OK (not new) |

## Toggle table (item 3)

The same in Chromium and WebKit unless the cell says otherwise. Every on-screen row has the class
`_iconBtn _selected _toolSelected` and `aria-pressed="true"`. "Hovered" means the pointer was still over the button
after the click.

| Slot | Size | Theme | Pressed fill | Tile? |
|---|---|---|---|---|
| Record (`audio.recordToggle`, `checked` at `extensionRuntime.ts:150`) | 1366×1024 | light | #7151B8, icon #FFFFFF (5.88) | **tile** |
| Record | 1366×1024 | dark | #BCA5F2, icon #101011 (8.88) | **tile** |
| Record | 1180×820 | light | #5E40A3 hovered, icon #FFFFFF (7.67) | **tile** |
| Record | 1180×820 | dark | #CEBCFA hovered, icon #101011 (11.05) | **tile** |
| Record | 820×1180 | light | #7151B8 (Chromium); #5E40A3 hovered (WebKit) | **tile** |
| Record | 820×1180 | dark | #BCA5F2 (Chromium); #CEBCFA hovered (WebKit) | **tile** |
| Record | 720×1024 | light | #7151B8 (5.88) | **tile** |
| Record | 720×1024 | dark | #BCA5F2 (8.88) | **tile** |
| Record | 507×1180 | light | in More, `_menuItemActive`: rgb(235, 228, 250), text #7151B8 (4.76), `role="menuitem"`, no `aria-checked` | tint, no tile |
| Record | 507×1180 | dark | in More: rgb(46, 35, 74), text #BCA5F2 (6.73) | tint, no tile |
| Record | 320×800 | light / dark | as at 507 | tint, no tile |
| Page navigator (`page.navigatorToggle`, `actions.ts:265`) | 1366×1024, the only width with the slot on screen (`toolbar-rows.json` row 17) | light | #7151B8 (5.88) | **tile** |
| Page navigator | 1366×1024 | dark | #BCA5F2 (8.88) | **tile** |
| Focus (`view.focusToggle`, `ToolsOverlay.tsx:346`) | 1180×820 | light | before: on screen, `aria-pressed="false"`; in Focus mode no toolbar button is visible and the puck ("Show toolbar") has no `aria-pressed` | not observable |

Shots, all in `.shots/D4c-review/`, each with a `-chromium-landscape` and a `-webkit-landscape` copy:

- `item3-record-{1366x1024,1180x820,820x1180,720x1024}-{light,dark}-*.png`;
- `item3-record-more-{507x1180,320x800}-{light,dark}-*.png`;
- `item3-navigator-1366-{light,dark}-*.png` (the Pen, Record and Navigator tiles at once);
- `item3-focus-mode-1180x820-light-*.png`.

## Contrast table (items 4, 6 and 10)

| Pair | State | Light | Dark | Rendered by |
|---|---|---|---|---|
| Tool icon on tile | rest | 5.88 (#FFFFFF on #7151B8) | 8.88 (#101011 on #BCA5F2) | `.toolSelected`, `Button.module.css:147–151` |
| Tool icon on tile | hover, pressed | 7.67 (on #5E40A3) | 11.05 (on #CEBCFA) | `.toolSelected:hover` / `:active`, :153–157 |
| Tile against island | rest | 5.73 (on #FCFCFC) | 7.57 (on #202025) | :147–151 on `.island`, `Toolbar.module.css:41–57` |
| Tile against island | hover, pressed | 7.48 | 9.42 | :153–157 |
| Unselected icon on island | rest | 14.96 (rgb(35, 37, 41)) | 13.96 | `.iconBtn`, :97–116 |
| Focus ring against island | `:focus-visible` | 5.73 | 7.57 | `global.css:64–68`, `--focus-ring` (#7151B8 / #BCA5F2) |
| Focus ring against its halo | `:focus-visible` | 4.32 | 4.51 | same; halo #7151B833 / #BCA5F240 |
| Ink-bar ring against tile | ink = tile colour | 5.88 (white ring) | 8.88 (#101011 ring) | :159–162 |
| Ink-bar ring against ink | ink = tile colour | 5.88 | 3.23 | :159–162 |
| Ink bar against tile, ring aside | ink = tile colour | 1.00 | 2.74 | inline `backgroundColor` (`ToolButton.tsx:56`) |
| Tile border against island | high contrast (media) | 18.85 (2 px #111114) | 17.31 (2 px #F4F4F6) | :205–215 |
| `.hexInput` boundary on panel | rest | 3.39 (rgb(132, 138, 147) on rgb(252, 252, 252)) | 3.68 (rgb(116, 120, 133) on rgb(32, 32, 37)) | `ToolsUi.module.css:137–150`, `--border-control` |
| `.hexInput` text | rest | 18.37 | 14.77 | same |
| Thumb ring against square | default ink, bottom left | 19.18 (computed) | 1.21 (measured) | `.colorSquareThumb`, `ToolsUi.module.css:118–127` |
| Thumb ring against square | a light colour, top left | 1.19 (computed) | not measured | same |
| Thumb fill against square | default ink, bottom left | not measured | 1.12 | inline fill |
| Record in More (D4b's menu) | pressed | 4.76 | 6.73 | `_menuItemActive` (`Overlays.module.css`) |

## Shot table

The author's `.shots/D4/after-d4c/` against D4a's `after-d4a-cp19/` and, for the editor and tool options, the
approved `tldraw-ink-lavender` shots.

| Pair | Expected changes seen | Regressions | Result |
|---|---|---|---|
| `editor-light-1180x820` | 10 px islands, 8 px buttons, a solid #7151B8 Pen tile with a white icon and a white-ringed ink bar; positions unchanged; matches the direction | none | OK |
| `editor-dark-1180x820` | lavender tile with a dark icon; the ink bar is now visible (it was not in cp19) | none | OK |
| `editor-light-320x800` | 10 px compact island, solid tile, same positions; end card unchanged | none | OK |
| `tool-options-light-1180x820` | opaque 10 px panel; tinted selected-width tile; smaller Light/Dark labels from the mandated `--text-xs`/`--text-sm` mapping (D4c.md:95–96; they inherited about 17 px before) | none from D4c. The cramped pen-type row ("Ballpoi" overlaps the Fountain glyph) and the monospace "2.0 pt" are in cp19 too | OK |
| `library-dark-1180x820` | as cp19 | none (card order is not a finding) | OK |
| `library-drawer-light-820x1180` | as cp19 | none | OK |
| `library-light-1024x768` | as cp19 | none | OK |
| `library-light-1180x820` | as cp19 | none | OK |
| `library-light-820x1180` | as cp19 | none | OK |
| `sheet-light-1180x820` | as cp19; the title field's inner lavender edge bars are in cp19 too (D4b's surface) | none | OK |
| `sheet-dark-1180x820` | as cp19 | none | OK |
| `colorsquare-before/after-light` | before: blank square, black thumb dot, "#1918"; after: the gradient renders | the hex still clips one character ("#19182", issue 16) | OK |
| `colorsquare-before/after-dark` | as light | the thumb is nearly invisible at the bottom left (issue 11; it was as hard to see before) | OK |

## Failure-proof table

Copy: `/tmp/nen-d4cr/tree` (`git archive HEAD` plus a hard-linked `node_modules`). The control run was green (above).
After every mutant the file was restored from the worktree, and `diff -r` of `src/` and `e2e/` printed nothing.

| # | Mutation | Expected | Result |
|---|---|---|---|
| 1 | `ToolButton.tsx:35` deleted | fail: unit and E2E [TOOL-1] tile | **fail** ✓ unit: `expected '_iconBtn _selected' to contain '_toolSelected'`; E2E :206 got rgb(235, 228, 250) |
| 2 | `.toolSelected` background → `var(--bg-selected)` | fail: [TOOL-1] tile | **fail** ✓ :206 (rgb(235, 228, 250), expected rgb(113, 81, 184)) |
| 3 | :153–157 deleted | fail: [TOOL-1] tile (hover) | **fail** ✓ :226 (hover rgb(237, 240, 242)) |
| 4 | :159–162 deleted | fail: [TOOL-1] tile (ink-bar ring) | **fail** ✓ :216 (`box-shadow` "none") |
| 5 | `.toolSelected` dropped from :217–225 | fail: [TOOL-1] high contrast | **pass**: an equivalent mutant (`.selected` in the same rule gives the same 2 px border). Variant r5b drops both `.selected` and `.toolSelected` and **fails** at :290 ("Expected 2px, Received 1px"), so the attribute block is guarded |
| 6 | `.toolSelected` dropped from :205–215 | gap | **pass**: gap; the media branch is never emulated (and equivalent, as row 5). Minor (issue 4) |
| 7 | `.toolSelected:focus-visible { outline-offset: 0 }` | gap? | **pass**: gap, because :238 accepts `0px`. **Major** (issue 2) |
| 8 | `Toolbar.module.css:44` → `var(--radius-full)` | fail: [TOOL-1] islands | **fail** ✓ :148 (9999px) |
| 9 | `.iconBtn` radius → `var(--radius-full)` | fail: [TOOL-1] islands | **fail** ✓ :165 (Back to Library, 9999px) |
| 10a | `.islandCompact { border-radius: var(--radius-full) }` | gap? | **pass**: gap; the test runs at 1180 only. Minor (issue 7) |
| 10b | `Toolbar.module.css:284` → `var(--radius-full)` | gap? | **pass**: gap; no test drags a dock. Minor (issue 7) |
| 11 | `.focusPuck` radius → `var(--radius-md)` | fail: [TOOL-2] round | **fail** ✓ :333 (puck 8px) |
| 12 | `ColorPicker.tsx:321` restored from `9a13438` | fail: [TOOL-2] colour square | **fail** ✓ :385 (`none`) |
| 13 | `.hexInput` border → `var(--border-subtle)` | fail: [TOOL-2] colour square | **fail** ✓ :387 (rgb(229, 231, 235)) |
| 14 | `.radialHalo` border → `1px solid var(--glass-border)` | fail: [TOOL-3] halo | **fail** ✓ :350 (0px) |
| 15 | FormatBar `.bar` background → `var(--surface-glass, var(--surface-raised))` | fail: [TXT-1] | **fail** ✓ :410 (transparent) |
| 16 | `.palette` radius → its `9a13438` value | fail: [SEL-1] | **fail** ✓ :435 (9999px) |
| 17 | `Forms.module.css:38` → its `9a13438` selector | fail: @desktop on `chromium-desktop` | **fail** ✓ :530 (rgb(17, 17, 20), expected the accent) |
| 18 | light `--glass-rt-bg` (`tokens.css:109`) → `#ffd0d0` | fail: RT block | **fail** ✓ :265 (rgb(255, 208, 208)) |
| 19 | `e2e/b3-toolbar.spec.ts:401` deleted | fail (x ≈ 40) | **fail** ✓ :411/:412, `Math.abs(x − 20)` = 1.037 (a nearly finished bloom, not x ≈ 40) |
| 20 | `.indicatorPill` text → `var(--border-control)` (`Pages.module.css:28`) | fail: [APP-1] axe | **fail** ✓ axe, 3 violations |
| m1 | `:active` dropped from `.toolSelected:hover, .toolSelected:active` (:154) | (mine) a pressed tool keeps the tile | **pass**: gap. Partly equivalent: a mouse press also matches `:hover`, whose rule (0,3,0) follows `.iconBtn:active` (:122). Only a press without hover (keyboard Space, CDP) shows it. Minor (issue 5) |
| m2 | dark `.bar { background: transparent }` in `SelectionActionBar.module.css` | (mine) [SEL-1] guards dark | **pass**: gap; [SEL-1] runs in light only. Minor (issue 6) |
| m3 | `.islandVertical` radius (:72) → `var(--radius-full)` | (mine) [TOOL-1] islands | **fail** ✓ :148 |

## Composition table

`git merge-tree --write-tree --name-only <branch> Kav-1n/d4c-editor` at about 09:55 UTC. All exit 0 and print only
a tree id. None of the branches changes D4c's 17 files. D4c goes into train 11 after main merges train 10.

| Branch | Head | Conflicted files | Semantic seams | Resolution |
|---|---|---|---|---|
| `Kav-1n/train-10` | `0d364a2` (53 files since `9a13438`) | none (tree `41e5016ffc18`) | `ToolbarCapsule.tsx`: train 10 changes :259 and :428–440 (`resolvedLabel`, `data-nen-toolbar`); issue 1's fix (a) edits :211. `ElementsPopover.tsx:246–248` adds the `scrollIntoView` that exposes item 12. `b8-audio` and `b10-search` specs exercise D4c's Audio and FindBar CSS. `package.json` adds only `test:faults`. | No textual overlap. Make fix (a) on train 10's `ToolbarCapsule.tsx` (one line at :211, far from its hunks). Add item 12's `scroll-margin-block` in the fix round. `d4c-editor` passed 11/11 on the merge tree. |
| `Kav-1n/d4b-library` | `df819c3` (moved from `7d0a11f` to `c3fe0b4` to `df819c3` during the review) | none (tree `05b1f7fe15b6`) | `Overlays.module.css` styles `ContextMenu` (the canvas menu and the selection More menu, which [SEL-1] reads) and the editor More menu; `StatusHost.module.css` | No overlap. [SEL-1] passed on the merge tree (11/11). A later D4b change to menu opacity or radius would be caught by [SEL-1]; keep both on D4's 10 px opaque menus. |
| main `Kav1n/feat-notenoughnotes-ipad-app` | `e55f9e2` | none (tree `ec7a1f91fe0f`) | docs only since `6091088` | none needed |
| `Kav-1n/t10a-toasts` | `11f15a7` (not in train 10) | none (tree `d846fcb26334`) | `src/app/status/StatusHost.tsx` adds the Notifications landmark that fixes the toast `region` axe item my probes hit (train 10 KNOWN_ISSUES :274–279) | none; lands in train 11 |
| `Kav-1n/t10b-elements` | `aebe04d` (in train 10) | none (tree `bc8176192972`) | `ElementsPopover.tsx` (item 12) | as train 10 |
| `Kav-1n/t10c-tests` | `8d6de9d` (in train 10) | none (tree `14492fe0099e`) | `e2e/b8-audio.spec.ts`, `ToolbarCapsule.tsx` | as train 10 |

## Bundle table

| Metric | D4a after CP-19, `d7ba0fc` (note) | Base `9a13438` (measured) | HEAD `fbe65d6` (measured) | Delta against base | Cap | Result |
|---|---|---|---|---|---|---|
| Library entry JS, gz | 192.8 KB | 192.8 KB | 192.8 KB | +0.0 KB | ≤ 200 KB, delta ≤ 1.0 KB | PASS |
| Editor chunk JS, gz | 223.4 KB | 223.3 KB | 223.4 KB | +0.1 KB | ≤ 250 KB | PASS |
| Precache | 9.89 MB (383 files) | 9.89 MB (383 files) | 9.89 MB (383 files) | +0.00 MB | ≤ 12 MB | PASS |

## Issues

### 1. Pressed toggles get the solid tool tile (major; needs a coordinator ruling)

- **Severity:** major (a decision that contradicts Ruling 6; review spec item 3).
- **File:line:**
  - `src/ui/primitives/ToolButton.tsx:35` adds `.toolSelected` whenever `selected === true`.
  - `src/ui/toolbar/ToolbarCapsule.tsx:211` passes `selected={item.pressed}` to every non-preset slot.
  - `src/app/editor/toolbarItems.ts:144` sets `pressed` from the action's `checked`.
  - That covers `record` (:34), `pageNavigator` (:36) and `focus` (:38).
- **What is wrong:** a pressed Record or Page navigator wears the same solid tile as the active tool. Ruling 6
  (D4a.md:281), "Only tools get the tile" (D4c.md:88–89) and acceptance (D4c.md:187–188) forbid that. With Record on
  and the Pen active, the toolbar shows two equal tiles, and a student can no longer see at a glance which one is the
  tool.
  - Focus mode hides its own button, so it cannot show the tile.
  - In the More menu (507 and 320) Record gets D4b's tint, not the tile.
  - The unit case (`primitives.test.tsx:69–97`) models a toggle as `IconButton pressed` (:75), and the E2E checks
    only tools, so nothing catches it.
  - The brief's own premise is off: D4c.md:88 assumes the toggles are `IconButton`s, but in the toolbar they are
    `ToolButton`s that share `selected={item.pressed}` with the tools (the prop D4c.md:78–79 names).
- **Repro:** probe `item3.*` in `.shots/D4c-review/probe/results.jsonl`; toggle table above.
  - Record pressed at 1366×1024: #7151B8, white icon (light); #BCA5F2, #101011 icon (dark).
  - Class `_iconBtn _selected _toolSelected`, `aria-pressed="true"`, in Chromium and WebKit.
  - Shot `.shots/D4c-review/item3-navigator-1366-light-chromium-landscape.png` shows the Pen, Record and
    Navigator tiles at once.
- **Suggested fix:**
  - **(a), recommended:** add a `tile?: boolean` prop to `ToolButton`, default `true`, and apply `.toolSelected` only
    when `selected === true && tile`.
    - The default keeps the Gallery Pen's tile (`GalleryScreen.tsx:184–189`). `EditorChrome.tsx:530` passes no
      `selected`, so it is unaffected.
    - `ToolbarCapsule.tsx:211` passes `tile={item.id.startsWith('tool.select:')}` (`item.id` is the action id,
      `toolbarItems.ts:139`).
    - Pressed toggles keep `.selected` (the tint, accent icon and border), as D4c.md:88 wants.
    - Add a unit case (`selected` with `tile={false}` gives `.selected` without `.toolSelected`) and an E2E check:
      pressed Record at 1180×820 has no tile, light and dark.
    - The `ToolbarCapsule.tsx` line is outside D4c's paths (D4c.md:58–61), so this **needs a coordinator ruling**.
  - **(b), inside D4c's paths:** `selected === true && hasPopover === true` at :35. It works today (only the six tools
    set `hasPopover`, `toolbarItems.ts:146–150`), but it is a proxy, and it drops the Gallery Pen's tile.
  - **(c)** CSS keyed on `[data-item-id=…]`: brittle, not recommended.

### 2. The focus-ring guard cannot fail (major)

- **Severity:** major (a guard that cannot fail for the rule it names).
- **File:line:** `e2e/d4c-editor.spec.ts:230–238`, the assertion at :238:
  `expect(outlineOffset === '2px' || outlineOffset === '0px').toBe(true)`.
- **What is wrong:** `0px` is the computed `outline-offset` whenever `:focus-visible` does not match (the ring rule is
  in `src/design/global.css:64–68`, and `.iconBtn` sets no offset). It is also the value of the regression the test
  exists to catch: a tile-coloured ring flush on the tile (`--focus-ring` equals `--accent-solid` in both themes). The
  test never reads the outline style, width or colour, and it reaches the Pen by `moreBtn.focus()`, Tab, then
  `penBtn.focus()`, so it cannot tell whether a ring shows at all. D4c.md:86–87 requires the 2 px offset.
- **Repro:** failure-proof row 7 (`.toolSelected:focus-visible { outline-offset: 0 }`) keeps [TOOL-1] green.
- **Suggested fix:** reach the Pen by keyboard (Tab into the toolbar, then the arrow keys), then assert:
  - `matches(':focus-visible')`;
  - `outline-offset` `2px` and `outline-style` `solid`;
  - `parseFloat(outline-width) >= 2`, and the outline colour equal to `exp.accentSolid`;
  - the halo `box-shadow`.

  Optionally repeat the offset check in the high-contrast pass.

### 3. The radial wait holds by timing, with no margin at rest (minor)

- **Severity:** minor (a wait that holds by timing). Ruling 12 holds: the assertions are unchanged.
- **File:line:** `e2e/b3-toolbar.spec.ts:401` (`await settleTransitions(page)`), assertions :404–413; the halo border
  at `src/app/editor/tools/ui/ToolsUi.module.css:259`.
- **What is wrong:**
  - `settleTransitions` ignores CSS animations by design (`e2e/support/media.ts:14–24`), so the 348 ms `radialBloom`
    can still run when `boundingBox()` reads the menu.
  - D4c's new hairline (`border: var(--glass-border)`) insets the `inset: 0` menu (`RadialQuickMenu.tsx:128–138`) by
    1 px. At rest it sits at (21, 45), 214×214, so the ±1 check around (20, 44) has no margin left, and any leftover
    scale fails it.
  - Under high contrast (2 px border, `tokens.css:647`, :660) it would sit at (22, 46) (computed, not run).
- **Repro:**
  - Probe `item2.radialAnimsAfterSettle`: on Chromium the bloom was `running` at t = 167 (light) and 217 (dark) of
    348 ms right after the wait; on WebKit it had finished.
  - Failure-proof row 19 fails at 1.037 rather than at x ≈ 40.
  - Inside the b3 test both engines had finished in my runs (r4, r5).
- **Suggested fix:**
  - Use `waitForAnimations(page)` (`e2e/support/settle.ts:9`) at :401; the spec is in D4c's paths (D4c.md:50–51).
  - To restore the margin, measure the halo (the menu's parent, which placement clamps to (20, 44)) or expect the
    border-inclusive box. That changes what the assertion reads, so under Ruling 12 the coordinator decides; the wait
    alone is the minimal fix.

### 4. The high-contrast media branch is untested (minor)

- **Severity:** minor (a missing test on a secondary branch).
- **File:line:** `e2e/d4c-editor.spec.ts:242` and :284–291 drive only `[data-contrast='more']`. The rule is in
  `src/ui/primitives/Button.module.css:205–215`. The app never sets `data-contrast` (`src/app/theme/applyTheme.ts:7`),
  so an iPad runs only the media branch.
- **What is wrong:** failure-proof row 6 stays green. The branch works today: under
  `emulateMedia({ contrast: 'more' })` the tile gets a 2 px #111114 / #F4F4F6 border (18.85 / 17.31 against the
  island), and the capsule turns #FFFFFF / #101011 with a 2 px border.
- **Repro:** probe `item4.hcMedia.{light,dark}`; row 6.
- **Suggested fix:** add an `emulateMedia({ contrast: 'more' })` pass to the [TOOL-1] high-contrast test.

### 5. The pressed state of the tile is untested (minor)

- **Severity:** minor.
- **File:line:** `src/ui/primitives/Button.module.css:153–157` (`.toolSelected:active`); the tile test at
  `e2e/d4c-editor.spec.ts:188–227` checks rest, hover and unselected only.
- **What is wrong:** my mutant m1 (drop `:active` from :154) stays green. Without that rule, a press without hover
  (keyboard Space) would fall back to the generic `:active` fill `--bg-pressed` (:122–125).
- **Repro:** m1; probe `item4.forced.active.*` (#5E40A3 / #CEBCFA at scale 0.95 with the rule in place).
- **Suggested fix:** hold Space on the focused Pen, or use CDP `CSS.forcePseudoState(['active'])`, and assert the
  hover-tile colour.

### 6. Several checks run in light only (minor)

- **Severity:** minor (a missing test on a secondary branch).
- **File:line:** `e2e/d4c-editor.spec.ts`: [TOOL-2] round :302–333, [TOOL-3] halo :337–359, [SEL-1] :416–473,
  [PAGE-1] :475.
- **What is wrong:** a dark-only regression passes. My mutant m2 (dark `.bar { background: transparent }` in
  `SelectionActionBar.module.css`) stays green.
  - My probe read [SEL-1]'s five surfaces in dark (selection bar, recolor palette, selection More, lasso options,
    canvas menu): rgb(32, 32, 37), 10 px, no backdrop, in both engines.
  - [PAGE-1], the halo and the round items were not probed in dark.
- **Repro:** m2; probe `item8.sel1.dark`.
- **Suggested fix:** loop over `SCHEMES` as [TXT-1] (:394–414) does.

### 7. The compact island and the drop zones are unguarded (minor)

- **Severity:** minor.
- **File:line:** `src/ui/toolbar/Toolbar.module.css:59–62` (`.islandCompact`, inherits 10 px) and :284
  (`.dockDropZone`); the islands test (`e2e/d4c-editor.spec.ts:130`) runs at 1180×820 only and never drags a dock.
- **What is wrong:** rows 10a and 10b stay green.
- **Repro:** failure-proof rows 10a and 10b.
- **Suggested fix:** add a 320×800 pass to the islands test, and read `.dockDropZone`'s radius while a dock is dragged
  (or after the drop zones render).

### 8. Note :142 says six panels are asserted opaque; two are not read (minor)

- **Severity:** minor (a note claim the tests do not back).
- **File:line:** `docs/notes/D4c.md:142`. No test in `e2e/d4c-editor.spec.ts` opens the editor "More options" menu or
  the "Pen options" popover.
- **What is wrong:** the claim lists the More menu and tool options among the asserted panels. Both are opaque
  today: 1 px border, 10 px, no backdrop, rgb(252, 252, 252) / rgb(32, 32, 37).
- **Repro:** read the spec; probe `item8.moreMenu.*` and `item8.penOptions.*`.
- **Suggested fix:** add both to the opaque-panel checks in light and dark, or correct the note.

### 9. Forced colours: the selected tool looks like the others (minor, pre-existing)

- **Severity:** minor (limited reach). There is no forced-colours mode on iPadOS, and `aria-pressed` still carries the
  state.
- **File:line:** `src/ui/primitives/Button.module.css:141–151` (`.selected`, `.toolSelected`); no `forced-colors`
  rule.
- **What is wrong:** in Chromium's forced colours, the selected Pen has a white fill, a black icon and a 1 px black
  border. The Highlighter has a transparent fill on the same white Canvas, the same icon and the same border, so
  they look identical.
  - Base was not probed. `.selected` relies on the same overridden colours, so it is pre-existing (inferred from the
    CSS).
- **Repro:** probe `item4.forcedColors` (Chromium, `forcedColors: 'active'`).
- **Suggested fix:** `@media (forced-colors: active) { .toolSelected { forced-color-adjust: none; background:
  Highlight; color: HighlightText; } }`, or a 2 px `Highlight` border.

### 10. The colour square shows colours a tap does not pick (minor)

- **Severity:** minor.
- **File:line:**
  - `src/app/editor/tools/ui/ColorPicker.tsx:134–143` (`handleSquarePointer`:
    `applyOklch(0.15 + v * 0.78, u * 0.28, hue)`);
  - against :321, the gradient: bottom `oklchToHexClamped(0.15, 0, hue)`, top left `(0.93, 0)`, right
    `(0.65, 0.24)`.
- **What is wrong:**
  - **Bottom centre:** the bottom row shows a neutral near-black (chroma 0, as the brief mandated), but a tap there
    picks chroma `u × 0.28`. For hue 30 it shows [18, 15, 15] and picks #2C0100 / #2E0100 (Chromium / WebKit). The
    channel differences are 26 / 14 / 33 and 26 / 15 / 34 for hues 30 / 140 / 260.
  - **Top right:** it shows a saturated colour but picks a pale one, e.g. #FFD0C7 / #FFD3CB (differences 162 / 95 /
    133 and 165 / 110 / 137). This end predates D4c.
  - The results are the same in light, dark and on an OLED paper. Note :114's "matching `handleSquarePointer`'s OKLCH
    bounds" is true only at the left edge.
- **Repro:** probe `item5.*` (tap at fixed points, compare the picked hex with the pixel shown); shots
  `.shots/D4c-review/item5-square-*`.
- **Suggested fix:** a ColorPicker follow-up in TSX, outside D4c's one-line ruling:
  - draw the plane on a canvas from the same `oklch → hex` function the tap uses; or
  - change the pick model to the plane the gradient draws.

### 11. The colour-square thumb is hard to see at its default position in dark (minor, not introduced)

- **Severity:** minor. D4c does not introduce it: before D4c the ring did not render and the square was blank, so the
  dark thumb was as hard to see.
- **File:line:** `src/app/editor/tools/ui/ToolsUi.module.css:118–127` (`.colorSquareThumb`, `2px solid
  var(--bg-surface-elevated)`), a D4c file.
- **What is wrong:** the thumb sits at the default ink's position, the bottom left. There, in dark:
  - the ring (#202025) is 1.21:1 against the square's rgb(11, 11, 11);
  - the fill (#191820) is 1.12:1.

  In light the ring is 19.18 there, but only 1.19 against a light top-left colour (computed).
- **Repro:** `.shots/D4/after-d4c/colorsquare-after-dark.png`; probe `item5.dark.*`.
- **Suggested fix (optional, D4c's own file):** a two-tone ring, for example `border: 2px solid #fff` with
  `box-shadow: 0 0 0 1px rgb(0 0 0 / 0.6)`, so it reads on any colour.

### 12. `.accentSubtle` would void the tile if combined (nit)

- **Severity:** nit (no caller passes it).
- **File:line:** `src/ui/primitives/Button.module.css:164–166`. It follows `.toolSelected` (:147–151) at equal
  specificity.
- **What is wrong:** a selected `accentSubtle` button would draw a lavender icon on the lavender tile.
- **Repro:** read the CSS. `accentSubtle` is only declared in `ToolButton.tsx`.
- **Suggested fix:** move `.accentSubtle` above `.toolSelected`, or scope it to `:not(.toolSelected)`.

### 13. The RT check cannot tell RT on from off while the tokens are equal (nit)

- **Severity:** nit. Row 18 proves the block reads the token.
- **File:line:** `e2e/d4c-editor.spec.ts:257–268` (capsule `glassBg` at :265); `src/design/tokens.css:105`/:109
  (light `#fcfcfc`), :400/:404 and :478/:482 (dark `#202025`); `--glass-backdrop: none`.
- **What is wrong:** with equal tokens, a broken RT switch would still pass.
- **Repro:** read the tokens; row 18.
- **Suggested fix:** also assert a property RT changes (for example `--glass-rt-border` on the island), or note that
  the check becomes meaningful only when Q2 makes the tokens differ.

### 14. The expected colours are hard-coded (nit)

- **Severity:** nit (maintainability).
- **File:line:** `e2e/d4c-editor.spec.ts:33–56` (`EXPECTED`).
- **What is wrong:** they pin the approved D4 values, which is useful, but any token change needs a spec edit.
- **Suggested fix:** keep them, with a comment that names the tokens they mirror.

### 15. Note wording and figures (nit)

- **File:line:** `docs/notes/D4c.md`:
  - **:110:** "read `--accent-highlight` with `--accent-brand` fallback in TS" is wrong. `replay.ts` names the
    property only in comments (:644, :728) and picks colours by page tone (:220); only `replay.test.ts:180` sets it.
  - **:113:** "lacked its border in dark mode": the thumb's border was void in both themes (`--surface-elevated` was
    undefined everywhere).
  - **:124:** "previously completed in `0ms`" should say "did not run" (the animation's duration and easing were
    undefined).
  - **Bundle (:126–132):** compared with `d7ba0fc`. Against the real base `9a13438`, the editor chunk is +0.1 KB
    (223.3 → 223.4).
  - **Line length:** 75 of 228 lines are over 120 characters (`awk 'length>120'`).
- **Suggested fix:** correct these in the fix round.

### 16. The hex field clips one character (nit, pre-existing, improved by D4c)

- **File:line:** `src/app/editor/tools/ui/ToolsUi.module.css:137–150` (`.hexInput`, `flex: 1 1 0; width: 0`).
- **What is wrong:** `#191820` shows as "#19182" in the author's after shots (it was "#1918" before D4c).
- **Repro:** the author's `.shots/D4/after-d4c/colorsquare-after-{light,dark}.png`.
- **Suggested fix (optional, D4c's own file):** `min-width: 8ch` in place of `min-width: 0` (:139; tabular figures
  make the width exact), or let the stroke preview shrink first.

### 17. T10b review issue 3: the rename field's focus ring at 320 pt (nit, requested addition)

- **File:line:** `src/app/editor/elements/ElementsPopover.module.css:190–202` (`.renameInput`); ring :204–207
  (outline 2 px, offset 1 px).
- **What is wrong:** at 320 pt the field ends flush with the scroller, so the bottom of its ring is cut. The
  `scrollIntoView` that exposes it (`ElementsPopover.tsx:246–248`) exists only on train 10. D4c owns the module
  (brief :78) and did not touch it.
  - Evidence: `git show Kav-1n/train-10:docs/notes/T10b-review.md` issue 3 (:167–181); KNOWN_ISSUES "(B3e, D4c)"
    (train 10 :699–701).
- **Suggested fix:** `scroll-margin-block: 4px` on `.renameInput`.

## Requested for the fix round

1. **Issue 1**, once the coordinator rules: fix (a) (the `tile` prop, plus one line at `ToolbarCapsule.tsx:211`),
   or fix (b) if D4c must stay inside its paths. Either way, add the unit case and the pressed-Record E2E check.
2. **Issue 2:** rewrite the focus-ring check at `e2e/d4c-editor.spec.ts:230–238`.
3. **Issue 3:** `waitForAnimations(page)` at `e2e/b3-toolbar.spec.ts:401`; the coordinator decides on the margin.
4. **Issues 4–8, in `e2e/d4c-editor.spec.ts`:**
   - the media high-contrast pass;
   - the pressed tile;
   - dark loops for [SEL-1], [PAGE-1], [TOOL-3] and [TOOL-2] round;
   - the 320 compact island and a drop zone;
   - reads of the editor More menu and the Pen options popover (or correct note :142).
5. **Item 12 (issue 17):** `scroll-margin-block: 4px` on `.renameInput` (`ElementsPopover.module.css:190`).
6. **Optional, in D4c's own files:**
   - the forced-colours rule (issue 9);
   - the two-tone thumb ring (issue 11);
   - the hex field's minimum width (issue 16);
   - `.accentSubtle` order (issue 12);
   - the note corrections (issue 15).

## My view on the dispositions (note :134–148)

- **D4a review Issue 7** (`Toolbar.module.css:514`): agree. The comment is rewritten, and the 1.28:1 idle ring is
  rightly left for Q2.
- **D4a review Issue 6, second half** (dark `border.control` on `bg.pressed`): agree, for Q2.
- **Light TagChip count (4.43:1):** agree, for Q2; it predates D4a.
- **D4a review Nit 12** (`scripts/icon-sheet.ts`): agree, out of scope (TS outside D4c's ruling).
- **SegmentedControl hover:** fixed at `Forms.module.css:38` and guarded (row 17 fails on `chromium-desktop`). Agree;
  the entry can close.
- **`.hexInput` boundary:** fixed (3.39 / 3.68:1) and guarded (row 13). Agree; the entry can close.
- **Colour square:** fixed as the brief asked and guarded (row 12). Agree it can close, with the narrower follow-ups
  for the pick model (issue 10) and the thumb (issue 11).
- **Opaque menus:** visually true, but the "asserted" claim is overstated (issue 8).
- **The six lines left unchanged** (lasso Done, lasso dot, `aria-expanded`, badge cap / 375 pt truncation / 320 pt
  More sheet, Obsidian dot, cramped Pen options): agree. Each needs TSX, strings or layout outside D4c's ruling.
  - The Obsidian dot entry should say "better on the Pen tile, unchanged on the puck".
  - The cramped Pen options entry should add "also at 1180" (`tool-options-light-1180x820.png` shows "Ballpoi" over
    the Fountain glyph).

## Checked and fine

- Scope: 17 files, all allowed; TS limited to the hook (:35), the unit case and `ColorPicker.tsx:321`.
- Ruling 12: only `1 0 e2e/b3-toolbar.spec.ts`; no assertion changed, skipped or deleted.
- Tokens: no token, string, icon, `toolbar-rows.json`, model, storage or sync change. `cssVars.test.ts` is unedited.
- The tile:
  - contrast in every state;
  - the focus ring's geometry and colour;
  - no clipping at four widths;
  - the lavender-ink ring;
  - both high-contrast branches render;
  - a pressed tool keeps the tile.
- Toolbar CSS: the islands, `.islandVertical` and the drop zones are 10 px; the 8 pt undo/redo gap is unchanged; no
  position moved.
- Accessibility: 44×44 pt targets at six widths, light and dark; reduced motion; no new axe violation (two existing
  items reproduced at base).
- Undefined names: the 15 replaced, each by an existing token as D4c.md:94–105 says. The newly rendering FormatBar,
  handle, halo hairline and pipette banner z-order are right (the banner from CSS only).
- Wave 3: ZoomBox, Audio (13 round items fit the round list), FindBar, and the "already compliant" spot checks.
- Shots: all 15 author shots against cp19 and the direction; my own 93 shots for items 3, 4, 5, 8 and 10.
- Bundle: +0.0 / +0.1 KB against base; caps met.
- Merging: clean on six branches; `d4c-editor` green on the train-10 and d4b merge trees.
- Failure proofs: 16 of 20 rows fail as expected; row 5 is an equivalent mutant (r5b fails); rows 6, 7 and 10 are
  the gaps in issues 4, 2 and 7; m3 fails too.
- The light runs on HEAD: all green except one load flake in sync (`downloads.test.ts`, 4/4 alone).

## Follow-ups for KNOWN_ISSUES

One entry for each finding below major, ready to paste:

- (D4c) The [TOOL-3] radial check waits with `settleTransitions`, which ignores CSS animations
  (`e2e/b3-toolbar.spec.ts:401`, `e2e/support/media.ts:14–24`). The 348 ms bloom can still run when `boundingBox()`
  reads the menu, and the halo's 1 px border leaves the ±1 check no margin at rest (21, 45). D4c fix round
  (`waitForAnimations`); the coordinator rules on the margin.
- (D4c) [TOOL-1] high contrast drives only `[data-contrast='more']` (`e2e/d4c-editor.spec.ts:242`), but an iPad runs
  only the `prefers-contrast: more` branch (`Button.module.css:205–215`). Add an `emulateMedia({ contrast: 'more' })`
  pass. D4c fix round.
- (D4c) No test presses the selected tool: `.toolSelected:active` (`Button.module.css:153–157`) can be dropped with
  [TOOL-1] green. D4c fix round.
- (D4c) [SEL-1], [PAGE-1], the [TOOL-3] halo and the [TOOL-2] round checks run in light only
  (`e2e/d4c-editor.spec.ts:302–475`); a dark-only regression passes. D4c fix round.
- (D4c) The compact island (`Toolbar.module.css:59–62`) and the drop zones (:284) have no radius check: the islands
  test runs at 1180 only and never drags a dock. D4c fix round.
- (D4c) `docs/notes/D4c.md:142` says the editor More menu and tool options are asserted opaque; no test reads the
  More menu or the Pen options popover (both opaque today). D4c fix round.
- (D4c) In Chromium forced colours the selected tool cannot be told from the others: `.toolSelected`
  (`Button.module.css:147–151`) has no `forced-colors` rule. No iPadOS reach; `aria-pressed` carries the state. D4c
  fix round or Q2.
- (D4c) The custom colour square shows a neutral bottom row and a saturated right edge, but a tap picks chroma
  `u × 0.28` at the bottom and a pale colour at the top right (`ColorPicker.tsx:134–143` against :321). Q2 or a
  ColorPicker follow-up (TSX).
- (D4c) The colour-square thumb (`ToolsUi.module.css:118–127`) is 1.21:1 at its default bottom-left position in dark
  (ring #202025 on rgb(11, 11, 11)) and about 1.19:1 on light colours in light. A two-tone ring fixes both. D4c fix
  round (optional) or Q2.
- (D4c) `.accentSubtle` (`Button.module.css:164–166`) follows `.toolSelected` at equal specificity and would void the
  tile if a selected button used it (no caller today). D4c fix round or D4d.
- (D4c) The [TOOL-1] RT check (`e2e/d4c-editor.spec.ts:257–268`) cannot tell RT on from off while `--glass-rt-bg`
  equals `--glass-bg` in light and dark. Q2, when RT gets its own values.
- (D4c) `e2e/d4c-editor.spec.ts:33–56` hard-codes the approved D4 colours; a token change needs a spec edit. D4d.
- (D4c) `docs/notes/D4c.md` :110 (replay claim), :113 (dark only), :124 ("0ms") and the bundle base (`d7ba0fc`, not
  `9a13438`) are inaccurate, and 75 of 228 lines exceed 120 characters. D4c fix round.
- (D4c) The custom-colour hex field (`ToolsUi.module.css:137–150`, `flex: 1 1 0; width: 0`) clips the last digit
  ("#19182"). D4c fix round (optional) or G1.
- (B3e, D4c) The Elements rename-field entry (train 10 :699–701) stays open until the fix round adds
  `scroll-margin-block: 4px` to `.renameInput`.

**Existing entries (train 10 line numbers):**

- **Close:**
  - :113–116 (U1, D4c) SegmentedControl; row 17 guards it.
  - :133–134 (B3, D4c) `.hexInput`.
  - :739–744 (B3, D4c) the colour square, replaced by the pick-model and thumb entries above. Main's copies
    :719–723 and :761–764 likewise; main :719–723 says the ends come "from the colours a tap picks", which is not
    true at the top right.
- **Amend:**
  - :124–129 (`KNOWN_UNDEFINED`): D4c's halves (ToolsUi, FormatBar, text) are done; keep it open until D4d empties
    the map.
  - :807–808 (D4a, D4c): the comment half is fixed (`Toolbar.module.css:514`); rewrite it as (D4a, Q2) for the
    1.28:1 idle ring.
  - :327–328 Obsidian dot: better on the Pen tile, unchanged on the puck.
  - :329–331 cramped Pen options: add "also at 1180".
- **Stay open:** :179–180 lasso Done, :183–184 lasso dot, :185–186 `aria-expanded`, :314–316 preset truncation,
  :321–322 badge cap, :347–348 More sheet, :699–701 rename (item 12), :801–803 `.menuShortcut`, :809–810 TagChip,
  :811–813 `icon-sheet.ts`.

## Unverified

- **Real iPad:**
  - the tile under Pencil hover;
  - Increase Contrast;
  - VoiceOver's pressed states;
  - `linear()` easing of the 348 ms bloom on old iPadOS;
  - a hardware keyboard in Split View.
- The pipette banner's stacking (`--z-popover` 50) was read from the CSS, not probed.
- Forced colours at base `9a13438` were not probed (issue 9 is pre-existing by inference).
- The WebKit focus ring at 507 was not measured: the probe could not focus the Pen there (roving tab stop).
- Some values are computed, not measured:
  - the radial at (22, 46) under high contrast;
  - the light thumb ring against a top-left colour (1.19).
- In dark, the drop zones and the 320 compact island were not measured, only seen in my 320 dark shots. The radii are
  theme-independent tokens.
- The note's `d7ba0fc` bundle figures were not re-measured.
- [PAGE-1], the halo and the round items in dark were not probed.
