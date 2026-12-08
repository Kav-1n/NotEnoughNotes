VERDICT: FIX NEEDED

# B3 review: tools and toolbar (independent reviewer)

- **Commit reviewed:** `29c6d52` on `Kav-1n/b3-tools`. It adds only `docs/notes/B3.md` to `f038ae5`, the head of the builder's queued full CI, so the reviewed code is the CI code. The merge base with `Kav1n/feat-notenoughnotes-ipad-app` is `1f4e771`; the integration branch (now `20f9d57`) has only docs commits since. The change is 41 files, +7,467/−196 lines, in 7 commits: `6dedd77` engine tools, `5e5e5ef` UI, `19c7de1` lint, `29d9f5f` merge of B1b-fix Stage A, `7d70705` inline types in `engine/types.ts`, `f038ae5` CSS token vars and `device.test.ts` keys, `29c6d52` note.
- **Reviewer:** Antigravity claude-opus-5-5 (a different model family from the builder, gemini-4-neon). Review date: 2026-12-07.
- **Scope:** B3 deliverables 1–18, the acceptance checklist, the coordinator rulings in `B3.md` (S1, S2, the J and B3-n rulings, the wave-3b amendment), the Stage A merge resolutions, the `engine/types.ts` scope question, and the deviations in the builder's note.
- **Method:**
  - I read every changed file, tests included.
  - I ran no full CI, per the owner's CPU rules; the CI section uses the builder's queued run.
  - My own probes ran against the real modules, in temporary files (`src/engine/tools/__probe__b3review.test.ts`, `src/app/editor/tools/__probe__b3review.test.tsx`), with `npx vitest run <file> --maxWorkers=2`. Both files are deleted.
  - Mutations M1–M3 were applied one at a time, run against the author's tests and restored with `git restore`.
  - `npm run build` and `node scripts/check-bundle.ts` at the base and at the head.
  - Two single-spec Playwright runs on port 5881 (E1, E2).
- **Counts:** blocker 0, major 3, minor 9, nit 15.

**Summary:** the pens, the highlighter, the erasers and their history are solid; the draw-and-hold adjust and the test suite are not.
- In my probes no ink was lost or duplicated. Each gesture leaves exactly the history entries the spec asks for (P2–P4), the chord table matches item 13 (P6), and every preset and colour write is per entry (P9).
- **Issue 1 hurts handwriting the most.** After a draw-and-hold snap, the first pointermove before lift, even 0.3 pt or a pressure-only change, collapses a circle closed at the top to a sliver (rx 2 pt) and a rectangle closed mid-edge to 4 pt wide, and halves a triangle closed mid-side. That is what gets committed. Undo still restores the raw stroke, so nothing is lost.
- **Issue 2 is tagged API.** `ToolSettingsApi` has two snap members and the pens repeat gesture defaults as literals, against item 6 and ruling S2/J2. The note does not mention it.
- **Issue 3:** most of the E2E that B3.md lists is missing, and the note claims coverage that does not exist. Together with issue 4 (the "no whole-map write" tests cannot fail), nothing in the suite would catch issue 1 or a line that wipes every preset.
- **Issue 5:** the initial chunk grew by 24.2 KB gz, because a device-key module pulls the ink barrel into it.
- The 2 CI failures are the known WebKit reload bug (B1b-fix ruling 15), not B3.

## CI (builder's queued run; I ran none)

From `docs/notes/B3.md` and the log `~/.local/state/NotEnoughNotes/ci-logs/b3-tools-20261207-231807.log`, on `f038ae5`:

```
  [1/9] format:check   PASS    11.95s  Prettier format check
  [2/9] lint           PASS    57.29s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    21.16s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     1.53s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS   171.24s  Vitest unit tests & coverage thresholds
         projects: node: 717 ran, 0 skipped · jsdom: 119 ran, 0 skipped
  [6/9] build          PASS     4.76s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            FAIL   544.23s  E2E build & Playwright (8 WebKit/Chromium projects)
         215 passed, 6 skipped, 2 failed
  Result: FAILED at stage 7 (e2e) · Total duration: 812.16s
```

- **Head:** the CI head `f038ae5` is not the reviewed head `29c6d52`, but the two differ only in `docs/notes/B3.md`, so the code is the same. **No fully passing CI exists on either head:** stage 7 failed, and stages 8–9 (`check:deps`, `audit`) never ran. B3 cannot affect those two stages, because `package.json` and `package-lock.json` are unchanged.
- **The 2 failures** are both `e2e/editor-core.spec.ts:7` "[INK-1][INK-2][HIST-1] commits Pencil ink, undoes, redoes and reloads", on webkit-landscape (7.4 s) and webkit-portrait (11.0 s).
  - Both fail at line 27, right after `page.reload()` on line 26: "Expected 1, Received 0" after the 5 s poll. Every poll before the reload passed (lines 20, 22, 23 and 25).
  - Both traces show goto, goto `#/n/…`, reload, with no console or page errors. After the reload Undo and Redo are disabled and the page has 0 strokes.
  - That is the WebKit reload data-loss bug in the B2/B2w storage code, which B1b-fix ruling 15 fixes (integration `20f9d57` records the ruling; ADR-0003 invariant 11; the code lands with B1b-fix Stage B). **Not a B3 finding.**
  - B3 does not touch the reload path. Its src diff adds no `pagehide`, `beforeunload`, `unload` or `visibilitychange` handler, and its settings setters return early when nothing changed ([settings.ts:143-146](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/settings.ts#L143-L146) for `setStyle`, the same pattern through line 223).
- **My single re-run (E2):** `e2e/editor-core.spec.ts` alone on webkit-portrait under `nice -n 10`, at a load of about 38 on 8 cores. `:7` failed the same way, at line 27. `:30` also failed; that is a pre-existing load flake, not B3 (see Observations). As far as one run can show, B3 does not widen the `:7` window.

## Probe table

| # | Property | Probe (my own) | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | Moving on before lift adjusts the fit (SHP-1; B3.md:82-83; ADR-0006 §5) | Real fineliner factory, `reducedMotion: true`. Draw a closed shape, hold past `snap.delayMs`, then move before lift: no move, +0.3 pt in x, a pressure-only move. Circle r60 closed at the top and started at 45°; rectangle 200×100 closed mid-edge and at a corner; triangle closed mid-base and at a vertex; a line. | Params unchanged after 0.3 pt and after a pressure-only move | Circle, no move: `[200,199.83,59.93,59.93,0]`. +0.3 pt: `[200,199.83,2,59.83,0]` (rx 2). Pressure-only: rx 2. Started at 45°: rx/ry 42.6/42.3 (29 % smaller). Rectangle mid-edge +0.3 pt: w 4. Rectangle at a corner: fine (w 199.4). Triangle mid-base: halved; at a vertex: fine. Line: fine. Undo 1 restores raw. | **DEFECT** (issue 1) |
| P2 | Snap history and events | Snap a shape and lift; undo; undo. Spy on `ctx.emitGesture` and on the strokeEnd filter. Repeat with an unrecognised scribble held past the delay. | Two runs at pointerup with one strokeId; undo 1 raw, undo 2 removes; one `holdShape`; strokeEnd never offered the stroke; an unrecognised hold emits nothing | As expected | OK |
| P3 | One history entry per eraser gesture | Eraser drag over several strokes, in stroke mode and in precise mode; a palm cancel mid-drag | One undo step per drag; the palm cancel leaves 0 entries | As expected | OK |
| P4 | `page.clear` | 20 strokes, then 21, with a confirm spy | No confirm at 20, confirm at 21, one run each | As expected | OK |
| P5 | Config values and live gesture prefs (B3-3/J1) | Drift of exactly `snapDriftPt` (4 pt). Highlighter at 4.9°, 5°, 5.2° and 10°. `snap.delayMs` set to 300, then 1000, without reload. `snap.enabled` false. | Timer kept at 4 pt; lock at ≤ 5° only; snap at exactly 300 and 1000 ms; no snap when disabled | As expected | OK |
| P6 | Chord table (J12) | Dump every B3 action (group, title key, shortcut, `inEditable`, enabled rule) and compose it with B1b's registry | Matches item 13; `P` is `tool.select:pen`; no Escape or Space; no duplicate chord | As expected. `tool.select:ballpoint` (B1b) declares no shortcut. The engine tool actions are disabled in read-only through their enabled rules. | OK |
| P7 | Visible morph (B3.md:80-81; ADR-0006 §5) | Record the wet draws during the `snapMorphMs` window with `reducedMotion: false` | Frames that move from the raw ink to the shape | 9 identical wet draws in 200 ms; `progress` is ignored | **DEFECT** (issue 7) |
| P8 | Two-doc prefs merge (S2) | Doc A adds `pNew` while doc B moves `p2` before `p1`; exchange the updates | Both edits survive on both docs | ids `["p2","p1","pNew"]` on both | OK, but not discriminating: B2's `set` is diff-based |
| P9 | Per-entry writes from Settings | Spy accessor seeded with p1, p2, p3 (orders a0, a1, a2). Move p3 up, rename p1, remove one. | Only per-entry methods; a reorder writes only the moved entry | Move up: one `setPreset('p3', …)` with order `a0V`. Rename: one `setPreset('p1', …)`, order kept. Remove: one `deletePreset`. `set` called 0 times. The overlay paths (ToolsOverlay.tsx:197-236 and 296-301) use per-entry methods too (read, not run). | OK |
| M1 | The author's "no whole-map write" test fails on a whole-map write | Insert `accessor.set('presets', {})` before `deletePreset` at settings/index.tsx:360; run `toolsUi.test.tsx` | Red | Green | **DEFECT** (issue 4) |
| M2 | Same, in the overlay | Insert `set('presets', [])` in `handleSavePreset` (ToolsOverlay.tsx:197-201); run `toolsUi.test.tsx` and `tools.test.ts` | Red | Green | **DEFECT** (issue 4) |
| M3 | The adjust path is tested | Replace the `adjustFit` call at drawHold.ts:260 with `currentFit`; run `tools.test.ts` | Red | 35/35 green | **DEFECT** (issues 1 and 6) |
| G | Greps for S2/J2, B3-3/J1, cross-imports, B3-15 and B3-17 | `git grep` per the review spec | Nothing forbidden | No `set('presets')` or `set('palette')`. `setGesture(` only for `'snap.enabled'` (ToolsOverlay.tsx:288). No `parsePalette`, `readSnapPrefs`, `DrawAndHoldRows` or `settings.drawHold`. No import from `engine/selection`, `app/editor/selection` or `app/keyboard`. `INPUT_CONFIG` read at drawHold.ts:71 and 163-165, shape.ts:103, EditorScreen.tsx:272-273. One ballpoint registration (installs.ts:25) plus the harness exception. The `src/ui` diff is only the `en.ts` B3 region (lines 617-719), every key with `// src:`. `config.ts`, `playwright.config.ts` and `src/engine/core/**` untouched. **But** a literal `450` at pen.ts:197 and highlighter.ts:125. | OK except issue 2 |
| B | Bundle split | `npm run build` and `node scripts/check-bundle.ts` at `1f4e771` and at the head; marker strings grepped in the chunks | Ink builder and palettes stay in the lazy editor chunk | Initial JS 163.5 → 187.7 KB gz (+24.2 KB; 200 KB limit; headroom 36.5 → 12.3 KB). Editor chunk 52.3 → 52.3 KB gz. `#1D5EC4`, `#FCE87A`, `taperStart`, `pressureMode` and `push after finish` move from the editor chunk to the index chunk. | **DEFECT** (issue 5) |
| E1 | B3's own E2E | `e2e/b3-tools.spec.ts`, chromium-landscape, `E2E_PORT=5881 E2E_WORKERS=2` | Pass | 4/4 in 13.2 s | OK |
| E2 | B3 does not widen the WebKit reload window | `e2e/editor-core.spec.ts` alone on webkit-portrait, `nice -n 10`, once | Only pre-existing failures | `:7` failed at line 27, as in CI. `:30` failed at line 38 (pre-existing load flake, also seen on `b9-library`). 2 passed. | OK (not B3) |
| E3 | Cause of the 2 CI failures | CI log and both traces | The known WebKit reload bug | 0 strokes after the reload, no errors | OK (not B3) |

## Issues (most severe first)

### 1. [major] After a draw-and-hold snap, any move before lift collapses or shrinks a closed shape (SHP-1)
- **Where:** after the snap, `onPoint` re-fits on every move with no dead zone ([drawHold.ts:257-275](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L257-L275)), through `adjustFit` ([drawHold.ts:66-160](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L66-L160)):
  - rectangle (lines 94-108): `w` and `h` become `max(4, 2·|local|)` (lines 102-103), twice the pointer's distance from the centre on each axis;
  - ellipse (lines 109-123): `rx` and `ry` become `max(2, |local|)` (lines 117-118);
  - triangle and polygon (lines 131-158): scaled by `nextRadius / baseRadius` about the centroid;
  - polyline (lines 124-130): moves the end point, which is correct.
  - The callers are [pen.ts:265](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L265) and [highlighter.ts:185](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/highlighter.ts#L185). The commit uses `c.hold.fit` ([pen.ts:129-130](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L129-L130)).
- **What is wrong:** the formulas treat the current pointer as a corner of the bounding box (or a vertex), which holds only when the user closed the shape exactly there.
  - A circle is usually closed where it started, on its outline. Closed at the top, the pointer sits on the vertical axis, `|local.x|` is about 0, and `rx` clamps to 2 pt on the first move.
  - A rectangle closed mid-edge collapses the same way, and a polygon closed mid-side shrinks by the ratio of its apothem to its circumradius.
  - The spec says "Moving on before lift adjusts the fit (line end, rectangle or ellipse corner)" ([B3.md:82-83](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L82-L83); ADR-0006 §5, [0006:184-188](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/adr/0006-input-gestures-platform-bridge.md#L184-L188)). An adjust follows the pointer from where it was at the snap; it does not jump.
- **Effect:** the student holds to snap a circle, sees it snap, and lifts. Any pointermove before the lift turns the circle into a vertical sliver, and that sliver is committed. A 0.3 pt tremor is enough, and so is a pressure-only change, because Pointer Events fire pointermove on pressure and tilt changes. On a real iPad the Pencil reports pressure changes while held, so the collapse should be the normal case (unverified on a device). No ink is lost: undo 1 restores the raw stroke.
- **Evidence:** P1 (numbers in the probe table). Mutation M3 (the `adjustFit` call at line 260 replaced by `currentFit`) keeps `tools.test.ts` 35/35 green. The only snap test draws a line ([tools.test.ts:450-524](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L450-L524), `lineReadings`, asserting `SHAPE_KIND.line`), and no test calls `adjustFit` or `onAdjust`.
- **Fix:**
  - Make the adjust relative. Record the pointer and the fit at the snap, and apply only the delta since then. For example, move the bounding-box corner or edge nearest the snap point by the delta and anchor the opposite side (the ellipse works on its bounding box the same way), and scale polygons by the current distance from the centroid over the snap-time distance. A zero delta must return the snap-time fit exactly. Keep the line rule.
  - Optionally ignore moves within `INPUT_CONFIG.snapDriftPt` of the snap point, so a tremor does not wobble the shape.
  - Add tests. A circle closed at the top, a rectangle closed mid-edge and a triangle closed mid-side keep their params after a 0.3 pt move and after a pressure-only move. A 20 pt drag moves the nearest corner by 20 pt. Undo 1 still restores raw.

### 2. [major] [API] `ToolSettingsApi` has snap members, and the pens repeat gesture defaults as literals (item 6, S2/J2)
- **Where:**
  - [types.ts:336-337](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L336-L337) declares `snapEnabled?()` and `snapDelayMs?()` in the B3 block of `ToolSettingsApi`. [settings.ts:238-239](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/settings.ts#L238-L239) implements them by reading `gestures['snap.enabled']` and `gestures['snap.delayMs']`.
  - [pen.ts:196-197](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L196-L197) falls back to `?? true` and `?? 450`; [highlighter.ts:125](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/highlighter.ts#L125) falls back to `?? 450`.
- **What is wrong:** [B3.md:107-108](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L107-L108) says "`ToolSettingsApi` has no snap members: the snap switch and delay are read from `prefs.get('gestures')`", and ruling S2/J2 repeats "no snap members" ([B3.md:359](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L359)). B3.md:300 says the draw-and-hold thresholds come from `INPUT_CONFIG` and prefs, "never literals". The review spec adds that no B3 code clamps or writes a gesture default; `?? 450` and `?? true` copy B2's `GestureSettings` defaults and would drift if B2 changed them.
- **Not flagged:** the note mentions J2 only for the snapshot ("no snap members per J2", note :62, and the region comment at [types.ts:277](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L277) says the same). It never mentions the two `ToolSettingsApi` members, so this deviation is silent (AGENTS.md rule 4).
- **Effect:** none visible today; the values are read live and are correct (P5). The cost is a public engine API that the rulings forbid, which other tasks may start to call.
- **Fair constraint:** `ToolContext` ([types.ts:576-599](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L576-L599)) gives tools no `prefs`, so the builder needed some channel.
- **Fix:** read the gesture values through an engine-private channel inside `src/engine/tools/`, for example a module-level `WeakMap` keyed by the settings object that `settings.ts` fills and the pens read, like the `runtimes` map at [index.ts:117](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/index.ts#L117). Then delete both members and both literals, and let B2's parsed `GestureSettings` supply the defaults. Otherwise ask the coordinator for a ruling that allows the members, and record it in the note.
- **Fine here:** the highlighter's hold-straight uses its own `highlighterStraight` switch, independent of `snap.enabled`, as B3.md:93-94 asks.

### 3. [major] Most of the required E2E list is missing, and the note claims coverage that does not exist
- **Where:** [b3-tools.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/e2e/b3-tools.spec.ts) is B3's only spec, with 4 tests:
  - `:7` covers the pen type, the Colour-blind safe tab, a custom hex saved across reload, the USB-C caption and axe on the pen popover (light theme only).
  - `:63` is titled "stroke & precise modes" but uses only the default stroke mode. It draws with the highlighter, erases, and undoes once. Multiply/screen and hold-straight are not checked.
  - `:108` draws a nearly straight line with Shapes, counts 1 stroke and erases it. It asserts nothing about the shape and never does a draw-and-hold.
  - `:147` (@layout) docks Bottom, then Top, with no assertion. It runs axe on the radial in light and dark, checks that Focus via its button gives at least 95 % writing area, and checks that nothing overflows horizontally. It is titled "presets", but no preset is touched.
- **What is wrong:** [B3.md:320-330](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L320-L330) lists the E2E that B3 must ship. Missing:
  - INK-1 distinct widths; INK-2 smoothing; INK-3 behind ink, multiply/screen and hold-straight; INK-4 at least 4.5:1 on dark paper with the stored hex unchanged; INK-5 precise mode, size and the P1 switches.
  - All of SHP-1 (each kind, adjust before lift, undo 1 raw, undo 2 removes) and SHP-2 (instant snap keeps the style). An SHP-1 adjust test would have caught issue 1.
  - TOOL-1: docks through drag and through the popover, with assertions; the 72×44 and 20 pt bands; widths 744 and 834.
  - TOOL-2: presets saved, edited, reordered and deleted through the popover and the menus; keys 1–9; a seeded `prefs.toolbar` that survives reload; ⌘.; the puck moved by drag and through the popover.
  - TOOL-3: Previous tool; the long-press radial clamped at the pointer; keyboard-only use.
  - The in-context entry points of item 17.
  - Axe on every popover and on the sheet, in both themes.
- **The note overclaims:** its feature table (note :49-58) maps every PRD id to these 4 tests, and its checklist marks line :81 ("PRD acceptance criteria for my features are tests"), line :87 (keyboard use and 320–1366 pt checked) and line :88 (axe clean in both themes) as done. No spec covers keyboard use, those widths, or axe on most surfaces.
- **Fix:** add the missing specs (for example `e2e/b3-ink.spec.ts`, `b3-shapes.spec.ts` and `b3-toolbar.spec.ts`, each runnable alone on port 5881), and correct the note's table and checklist.

### 4. [minor] Tests that cannot fail, and E1/E2 tests that check too little
- **Where and what:**
  - The "no whole-map write" assertions use a 3-argument matcher: [toolsUi.test.tsx:192](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/toolsUi.test.tsx#L192) and [tools.test.ts:747-748](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L747-L748) assert `not.toHaveBeenCalledWith('presets', expect.anything(), expect.anything())`. A whole-map write is `set(key, value)` with 2 arguments, because `origin?` is optional ([prefs.ts:116](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/model/prefs.ts#L116)), so the matcher never matches it.
  - [tools.test.ts:736-752](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L736-L752) calls B2's setters directly, so it tests B2, not B3.
  - [toolsUi.test.tsx:193](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/toolsUi.test.tsx#L193) (`setPresetSpy` was called) is satisfied by the test's own seeding.
  - The overlay's write paths have no spy test at all.
  - The title of the test at `toolsUi.test.tsx:111` claims a preset reorder, but only delete is exercised; line 170 reorders a tool, not a preset.
  - E2 ([tools.test.ts:845-857](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L845-L857)) only does pointerdown, `onPointerCancel('lifecycle')` and `deactivate`, then checks that `history.busy` is false. It never drives blur, hidden or lost capture, and it never checks that the wet ink is cleared or that later events are ignored.
  - E1 ([tools.test.ts:810-831](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L810-L831)) compares only the bounding-box width and height of wet and committed ink. Its shape case uses 2 samples, so it takes the raw path and never snaps.
- **Evidence:** mutations M1 (`set('presets', {})` before `deletePreset` at [settings/index.tsx:360](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/settings/index.tsx#L360)) and M2 (`set('presets', [])` in `handleSavePreset`, [ToolsOverlay.tsx:197-201](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/ToolsOverlay.tsx#L197-L201)) both stay green. Either line would wipe every preset on every synced device.
- **Fix:**
  - After driving every B3 write path (save, rename, reorder and delete a preset; add and delete a custom colour), in both the overlay and Settings, assert that `setSpy.mock.calls.some(([k]) => k === 'presets' || k === 'palette')` is false.
  - E2: after blur, hidden and lost capture, the wet ink is cleared, nothing is committed, and a later move or up for that pointer does nothing.
  - E1: compare the geometry point by point within a tolerance, and add a snapped case.

### 5. [minor] The initial chunk grows by 24.2 KB gz, because a device-key module pulls in the ink barrel
- **Where:** [keys.ts:2](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/services/device/keys.ts#L2) imports `DEFAULT_TOOLS_STATE` and `parseToolsState` from `@/engine/tools/prefs`.
  - [prefs.ts:7-14](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/prefs.ts#L7-L14) imports the `@/ink` barrel, and [prefs.ts:63-64](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/prefs.ts#L63-L64) builds the defaults from the palettes.
  - `keys.ts` is imported by `device/store.ts:9` and `device/index.ts:19`, which are in the initial chunk. Every other importer (`EditorScreen.tsx:4`, `toolbarItems.ts:11`, `settings/index.tsx:18`, and the tools barrel through `installs.ts`) is lazy.
- **Evidence:** bundle probe B. The initial JS went from 163.5 to 187.7 KB gz against the 200 KB limit, so the headroom fell from 36.5 to 12.3 KB for every later task. The ink builder and both palettes (marker strings `#1D5EC4`, `#FCE87A`, `taperStart`, `pressureMode`, `push after finish`) moved from the editor chunk to the index chunk. The budget still passes, and the editor chunk stays far under the 250 KB gz bound of B3.md:331.
- **Note numbers:** "`editor` 12.91 kB gz, `engine` 34.70 kB gz" (note :86) matches no build output; there is no `engine` chunk. Vite reports `index` 616.22 kB (194.36 kB gz) and `editor` 172.96 kB (54.13 kB gz).
- **Fix:** move the device-key default and validator into a dependency-light module that does not import `@/ink` (literal defaults, pinned to `PEN_PALETTE` and `TOOL` by a unit test). Re-measure and correct the note.

### 6. [minor] Several unit tests named in B3.md:299-311 are missing
- **Missing:**
  - The UI action declarations for `palette.radial`, `view.focusToggle`, `toolbar.dockOptions`, `tool.options` and `palette.colors`.
  - The chrome binding's prop mapping.
  - "A reorder writes only the moved entry's order".
  - "`setGesture` is called only with `'snap.enabled'`".
  - "`prefs.toolbar` is written whole".
  - Eraser: the rbush index after a delete and after a split, `HistoryBusyError`, and a gesture over many strokes. Every eraser test erases one stroke, and the fast-check erase is a tap. ("Pieces keep `createdAt`" is tested, at [tools.test.ts:585-601](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L585-L601).)
  - A drift of exactly `snapDriftPt`. Just over is tested ([tools.test.ts:462-465](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L462-L465)).
  - The highlighter lock at the tolerance and just over. The test at [tools.test.ts:526-549](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L526-L549) uses a 3° literal.
  - The morph and reduced motion. The rig sets `reducedMotion: true` ([tools.test.ts:451](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L451)), so no test runs the morph.
  - `page.clear` confirming at 21 items and not at 20. The test at [tools.test.ts:722-730](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L722-L730) uses 1 stroke.
  - The adjust path (issue 1).
- **Evidence:** my probes P3–P6 and P9 show that today's behaviour is right for everything above except the adjust and the morph, but nothing guards it.
- **Fix:** add the named tests, taking every threshold from `INPUT_CONFIG` rather than a literal.

### 7. [minor] The draw-and-hold morph is never drawn
- **Where:** [drawHold.ts:227-240](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L227-L240) calls `onAdjust(fit, stroke, progress)` every 16 ms during `snapMorphMs`, but [pen.ts:230-232](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L230-L232) and [highlighter.ts:151](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/highlighter.ts#L151) ignore `progress` and redraw the final shape each time.
- **What is wrong:** B3.md:80-81 and ADR-0006 §5 (0006:186) ask for a visible morph from the raw ink to the shape, skipped under reduced motion. P7 records 9 identical wet draws in 200 ms. The note does not mention it.
- **Fix:** interpolate the wet drawing from the raw samples to the fitted shape by `progress`. Otherwise record a deviation in the note and stop the ticks, which now only cost redraws.

### 8. [minor] `palette.radial` ignores `ctx.point` when the source is `'menu'` (J10)
- **Where:** [ToolsOverlay.tsx:447-455](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/ToolsOverlay.tsx#L447-L455): `ctx.source === 'menu' || !ctx.point` opens the radial at the window centre.
- **What is wrong:** B3.md:199 and S1/J10 ([B3.md:357](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L357)) say `palette.radial` reads `ctx.point` and falls back to the viewport centre only without one. A context menu that passes a point gets the centre. The puck's Focus menu works only because `handleOpenFocusMenu` passes `source: 'toolbar'` ([EditorScreen.tsx:237-247](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx#L237-L247)).
- **Fix:** use `ctx.point ?? centre` for every source, and add a test with `source: 'menu'` and a point.

### 9. [minor] Edits outside B3's named blocks, including two in `engine/types.ts`
- **`engine/types.ts` (commit `7d70705` and earlier), judged against B3.md's allowed paths ([B3.md:35-53](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L35-L53)):**
  - **In scope:** B3 fills its pre-committed `region B3` blocks: `ToolSettingsSnapshot` ([types.ts:277-287](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L277-L287)), `ToolSettingsApi` (lines 328-340, apart from the snap members of issue 2), `EngineStrings` (lines 512-528) and engine `DeviceSettings` (lines 564-567). B3.md:45-48 allows these.
  - **Out of scope by the letter of the spec:** the new top-level `// region B3` block of inline types ([types.ts:290-321](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L290-L321)) and the `PaletteSwatch` import outside any block ([types.ts:32](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L32)). Both were forced: `registries.test.ts` bans relative imports in `types.ts`, so the B3 blocks could not import their types from `engine/tools`. That is a reasonable call, but the note (:18, :23) presents them as edits inside B3 blocks.
- **Other files:**
  - The `keys` array of [deviceSettingsAdapter.ts:5-12](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/deviceSettingsAdapter.ts#L5-L12) gains `'tools.state'` outside the adapter's B3 block (that block, lines 53-62, is in scope).
  - The import at [keys.ts:2](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/services/device/keys.ts#L2) sits outside the B3 block (lines 146-152, in scope).
  - `src/test/services.ts` and `src/app/services/device/device.test.ts` are not in the allowed paths. `services.ts` gets an import (line 3), a filled B3 placeholder comment (lines 92-93) and a new `region B3` in `TEST_DEVICE_RULES` (lines 281-287). `device.test.ts` adds `'B3'` to `FILLED_OWNER_BLOCKS` (line 31) and the two keys to the expected list (lines 61-62).
  - The import lines of `installs.ts` follow from the named ballpoint move (B3-15) and are fine.
- **Effect:** none on behaviour. The risk is merge conflicts with other tasks that extend the same files.
- **Fix:** ask for a coordinator ruling that accepts these edits (I recommend accepting them: they are small and needed), and list them accurately in the note.

### 10. [minor] Five tool types are defined twice and can drift
- **Where:** `PenToolId`, `EraserMode`, `EraserOptions`, `ToolsState` and `StoredPreset` are defined in [prefs.ts:29, 109, 111, 125 and 158](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/prefs.ts#L29) and again in [types.ts:291, 292, 294, 312 and 301](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L291).
- **What is wrong:** `prefs.ts` derives `PenToolId` from `PEN_TOOL_IDS`, which has a B3x region ([prefs.ts:21-29](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/prefs.ts#L21-L29)), while `types.ts` hard-codes the union. When B3x adds `'pencil'` to one, the other stays behind and nothing fails to compile.
- **Fix:** keep one source (define the types in `types.ts` and import them into `prefs.ts`), or add a compile-time equality assertion in a test.

### 11. [minor] The hand-off lacks the pointermove p95
- **Where:** the note's extras (note :60-75).
- **What is wrong:** B3.md:351-353 (with ADR-0002 §11) asks the note to record the local pointermove p95 for the fountain pen and the highlighter. The note has no such numbers.
- **Fix:** measure (a Chromium number, marked as not an iPad number, is enough) and add it, or say why it could not be measured.

### 12. [minor] The disabled "Clear page" button looks enabled
- **Where:** `.dangerBtn` ([ToolsUi.module.css:206-220](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/ToolsUi.module.css#L206-L220)) has no `:disabled` rule, and the file has no `disabled` selector at all. The button is at [ToolOptionsPopover.tsx:385-396](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/ToolOptionsPopover.tsx#L385-L396) with `disabled={!canClearPage}`, and `canClearPage` follows the action's enabled rule (`ToolsOverlay.tsx:258`).
- **Effect:** visual only. Assistive technology gets the attribute, but a sighted user sees an active-looking danger button that does nothing, for example in read-only.
- **Fix:** add `.dangerBtn:disabled { color: var(--text-disabled); cursor: default; }`; the `--text-disabled` token exists.

### 13. [nit] `page.clear` skips the confirm when no confirm hook is installed
- [index.ts:243](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/index.ts#L243) confirms only when `info.count > 20 && confirmClear !== null`, so without the UI hook a page of 500 strokes clears silently. Fix: refuse above 20 when the hook is absent.

### 14. [nit] English fallback copy in the engine
- [index.ts:247, 266, 279, 291, 303, 316, 332, 345, 358, 392, 422, 433 and 444](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/index.ts#L247) use `env.strings.x ?? 'English'`. All B3 `EngineStrings` members are optional ([types.ts:512-528](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L512-L528)) and `engineStrings.ts` fills every one, so this is harmless today, but it hides a missing key. Fix: make the B3 members required and drop the fallbacks.

### 15. [nit] Defensive checks against members that always exist
- `typeof ctx.settings.snapshot === 'function'` ([pen.ts:199](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L199)), `hasClock` (pen.ts:202, used at line 211), a cast of `ctx.camera` (pen.ts:203-204, while `highlighter.ts:135` reads it directly), and `typeof current.engine.subscribe === 'function'` ([EditorScreen.tsx:98](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx#L98)). The optional calls at `ToolsOverlay.tsx:275-291` follow from the optional API members. Fix: remove them; the types guarantee the members.

### 16. [nit] A latent ordering hazard in `armTimer`
- [drawHold.ts:218-220](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L218-L220) calls `getRawStroke()` before the `shapeSamples(...) === null` check. The pen's `getRawStroke` finishes the builder ([pen.ts:216-222](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L216-L222)). On a null result the hold stays unsnapped with a finished builder, and the next move pushes (pen.ts:258-259) and throws `push after finish` (`src/ink/builder.ts:315`) in the middle of the contact. It is unreachable today, because the recognisers return only valid shapes (`src/ink/shapes/index.ts:772, 842, 872`). Fix: check before finishing, or finish a copy.

### 17. [nit] `tools.state` is written to the device store on every change
- `updateState` writes on every change ([settings.ts:84-90](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/settings.ts#L84-L90)), including every pointermove on the colour square (`ColorPicker.tsx:302-303`) and every slider tick. Fix: coalesce the writes (a trailing debounce, flushed when the popover closes).

### 18. [nit] A snapped stroke whose raw stroke must be split commits only the raw pieces
- When `rawPieces.length > 1`, [pen.ts:132](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L132) and `highlighter.ts:82` commit the raw pieces only, although the wet ink showed the shape. This is an E1 edge case that needs a very long stroke. Fix: do not snap when the raw stroke would split, or commit the shape and keep the pieces for undo 1.

### 19. [nit] Hover ring literals
- [hover.ts:53, 58, 62 and 66](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/hover.ts#L53) use literal colours and sizes instead of tokens.

### 20. [nit] Pipette hit tolerance literal
- `12` at [ToolsOverlay.tsx:155](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/ToolsOverlay.tsx#L155). It belongs in a named constant or `INPUT_CONFIG`.

### 21. [nit] `runtimes.delete(env.actions)` is unconditional
- [index.ts:498](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/index.ts#L498). If a second install replaced the entry before the first one is destroyed, the first teardown deletes the second's runtime. Fix: delete only when the entry is this install's runtime.

### 22. [nit] ColorPicker details
- The button reads "Save" ([ColorPicker.tsx:355](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/ColorPicker.tsx#L355), `common.save`), while the `toolOptions.addCustomColor` key ("Save custom color", `en.ts:712`) is unused.
- Delete is enabled when the current colour is not a saved custom colour, and then does nothing (lines 359-373).
- Typing a hex forces the alpha to FF (line 338).
- An `aria-label` sits on a `div` with no role (line 378), and the tabs have no `tabpanel` roles.
- The colour square takes no pointer capture (lines 302-303) and filters hover with `buttons === 0`, so a drag that leaves the square stops updating.

### 23. [nit] RadialQuickMenu details
- The 44 px `.radialHub` ([ToolsUi.module.css:286-308](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/ToolsUi.module.css#L286-L308), ellipsis at line 305) truncates slot names.
- Tab only toggles between the focused item and the hub; the APG menu pattern expects Tab to leave the menu.

### 24. [nit] The ballpoint uses the `pencil` icon
- [toolbarItems.ts:61 and 103](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/toolbarItems.ts#L61), `ToolOptionsPopover.tsx:131` and `EditorScreen.tsx:173`. B3x's pencil will need that icon, and `pencil` also means Rename (`ToolsOverlay.tsx:351`, `settings/index.tsx:333`). U1 also ships `pencil-line` and `pencil-only`.

### 25. [nit] Move up and Move down use horizontal chevrons
- `chevron-left` and `chevron-right` in vertical lists ([ToolOptionsPopover.tsx:265 and 273](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/ToolOptionsPopover.tsx#L265); `settings/index.tsx:289, 297, 341, 349`). U1 has `chevron-down` and `arrow-up-down` but no `chevron-up`; ask U1 for one, or use another vertical glyph.

### 26. [nit] Radial slot choices that share an action both show as active
- [settings/index.tsx:409](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/settings/index.tsx#L409) compares only `actionId`, so the eraser modes that share `tool.select:eraser` are both marked active.

### 27. [nit] The 5-segment puck-corner control may crowd at 320 pt
- Unverified; I did not render the Settings section at that width.

## Deliverables (B3 items 1–18)

| Item | Status | Evidence and notes |
|---|---|---|
| 1 Pen core | Done | `createPenTool` at [pen.ts:81](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L81), fountain and fineliner factories at pen.ts:310-311, ballpoint moved; test `tools.test.ts:402` |
| 2 Stroke-end order | Done | [pen.ts:124-170](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L124-L170): snapped gives two runs and no strokeEnd, consumed gives nothing, otherwise one run; test `tools.test.ts:419` |
| 3 Draw-and-hold | Partly | Thresholds from `INPUT_CONFIG` and live prefs (P5); history and events right (P2). The adjust collapses shapes (issue 1), there is no morph (issue 7), and snap members and literals (issue 2) |
| 4 Highlighter | Done | Hold-straight on its own switch; literal 450 (issue 2) |
| 5 Erasers | Done | One group per gesture, palm cancel leaves nothing (P3); tests thin (issue 6) |
| 6 Tool settings | Partly | Snap members (issue 2); the rest as specified |
| 7 Shape tool | Done | One run, raw ink when nothing is recognised; test `tools.test.ts:611` |
| 8 Hover preview | Done | Nit 19 |
| 9 Colours | Done | Per-entry writes (P9); nits 20 and 22 |
| 10 Option UI | Done | Minor 12, nit 22 |
| 11 Presets | Done | Per-entry writes (P9); the guarding tests cannot fail (issue 4) |
| 12 Toolbar binding | Done | Details below |
| 13 Actions | Done | Engine actions at [index.ts:260-450](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/index.ts#L260-L450), UI actions in `ToolsOverlay.tsx`; P6. UI action tests missing (issue 6) |
| 14 Radial palette | Done | J10 gap (issue 8); nit 23 |
| 15 Focus Mode | Done | Not persisted, per B3.md:226-227 |
| 16 Persistence | Done | `tools.state` and `toolbar.puckCorner` in B3's `keys.ts` block (lines 146-152). Bundle side effect (issue 5); nit 17 |
| 17 Settings exports | Done | `ToolbarPresetsSection`, `HoverPreviewRows`, `WritingHandRows` at settings/index.tsx:49, 70 and 95; tests `toolsUi.test.tsx:88` and `:111` |
| 18 Strings | Done | `en.ts` B3 region (lines 617-719), every key with `// src:` |

**Item 12 in detail** (all in [EditorScreen.tsx](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx)):
- EditorChrome gets its shipped props as named (lines 264-296). `puckCorner` is omitted for `'auto'` (line 286). Both long-press props come from `INPUT_CONFIG.longPressMs` (lines 272-273).
- The Focus menu opens at the resolved puck corner, with `'auto'` resolving to the non-writing corner (lines 237-247).
- `prefs.toolbar` is written whole on a dock change (lines 226-229 and `ToolsOverlay.tsx:187-188`) and on a reorder (`settings/index.tsx:113-127`).
- `moreExtraItems` (line 296) is built in `toolbarItems.ts`: the Radial palette and Toolbar dock rows and the kept Help row (lines 38-46), and the hidden tools in the Tools group (line 174, from `toolbarOrder.ts:59-87`).
- `puckAccessory` keeps B1b's slot (line 301), as the wave-3b amendment allows (B3.md:394). The review spec's "`puckAccessory` is unset" predates that amendment.
- No FocusPuck `corner`, `badge` or `onDragEnd`, no ToolbarCapsule `orientation` and no ContextMenu `header` is invented. `toolbar.dockOptions` opens the dock popover (`ToolsOverlay.tsx:124-133`), the single-pointer alternative to the drag (WCAG 2.5.7).

## Acceptance checklist (B3.md:340-349)

1. **Deliverables present and CI green:** the deliverables are present, but CI is not green, for the pre-existing WebKit reload reason. `check:bundle`, the fast-check suites and coverage are green.
2. **Ballpoint move:** done (see Checked and fine).
3. **Item 13 actions:** done (P6).
4. **Per-entry writes:** done in code (P9); the tests that should guard it cannot fail (issue 4).
5. **E1–D4 tests named exactly, no placeholders:** the names are there, but E1 and E2 check too little (issue 4). `toolbarItems.ts:99` skips missing actions, so no placeholder control appears.
6. **All E2E pass:** B3's own spec passes on every project, but the required list is incomplete (issue 3), and the 2 pre-existing WebKit failures remain.
7. **Single-pointer alternatives and 44 pt targets:** done in code; widths 744 and 834 are not covered by any E2E.
8. **`// src:` comments, device keys in B3's block, validators:** done.
9. **No cross-imports and no U1 fork:** done (G).

## Deviations in the builder's note

- **Types inlined in `engine/types.ts` (note :18):** reasonable, given the import ban, but it needs a ruling (issue 9) and a single source of truth (issue 10).
- **"No snap members per J2" (note :62):** true for the snapshot only; the `ToolSettingsApi` members are not mentioned (issue 2).
- **Feature table and checklist lines :81, :87 and :88:** they overclaim (issue 3).
- **Bundle numbers (note :86):** wrong (issue 5).
- **No morph:** not mentioned in the note (issue 7).
- **Controlled `moreOpen` with a header `pointer-events` toggle (note :65, `EditorScreen.tsx:261`):** acceptable. It works around an EditorChrome layering detail; worth a U1 follow-up so the chrome handles it itself.
- **U1 icon name mapping (note :64):** acceptable.
- **The CI failures called "B1b-fix Stage B" (note :47, :78):** fine; the ruling is 15 and its code lands in Stage B.
- **Merge resolutions (note :13-17):** verified (see Checked and fine).

## Checked and fine

- **Stage A merge resolutions:**
  - `src/engine/builtin/ballpoint.ts` stays deleted. `src/engine/tools/ballpoint.test.ts` is a 100 % rename that keeps all 9 tests, including Stage A's.
  - `audioAtPenDown` ([pen.ts:60-68](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L60-L68)) takes one recording-clock sample, rounds to whole ms with `Math.max(0, Math.round(...))` and drops refused references through `isValidAudio`. It is re-exported at `ballpoint.ts:15` and used at pointerdown at pen.ts:206, `highlighter.ts:127` and `shape.ts:145`. No raw `recordingClock` read is left in the tools.
  - `src/harness/engine.ts` imports `@/engine/tools/ballpoint` (the named exception).
  - `ToolsEnv.tools` is `EngineToolRegistry` ([index.ts:75](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/index.ts#L75)), and the persisted tool is restored at index.ts:485-491.
  - Nothing under `src/engine/core/**` is edited.
- **Ballpoint move (B3-15):** exactly one ballpoint registration, in B3's `installs.ts` block (line 25). `tool.select:ballpoint` stays in B1b's block with no shortcut.
- **S1 names:** `installTools(env: ToolsEnv): ToolsInstall | null` (index.ts:143); the `toolSettings` topic; `toolsState`/`setToolsState` in the adapter's B3 block; the B3 `EngineStrings` block; `editor.overlay` filled at `installs.ts:33-35`; `editor.toolOptionsPanel` rendered with `toolId` and `close` (`ToolOptionsPopover.tsx:450`). `SlotMap` is unchanged: B3 uses B1b's pre-declared entries.
- **Engine:**
  - The pens' `onPointerCancel` drops the contact for every reason, which is right because the router has already decided.
  - The highlighter, the erasers and the shape tool never call strokeEnd.
  - The eraser uses `history.group`, cancels on palm and catches `HistoryBusyError`.
  - After a snap, `drawWet` draws the snapped stroke (pen.ts:100-108), and later moves stop feeding the builder (pen.ts:258).
- **UI:**
  - The overlay renders outside `<main>`, and the pipette stops propagation.
  - The lasso dot reads `filtersActive` from the `selection` topic snapshot only (`EditorScreen.tsx:143-154`).
  - The `orderBetween` reorder is right (`ToolOptionsPopover.tsx:121-128`, `settings/index.tsx:159-177`), and a reorder never changes slot counts or widths (`toolbarOrder.ts`; test `toolsUi.test.tsx:28`).
  - RadialQuickMenu has menu roles and roving focus; the UI uses tokens and 44 pt targets.
- **Tests that are good:** the `toolbarOrder` slot-count test (`toolsUi.test.tsx:28`), the `placeRadial` fast-check (`:61`), the validator fast-check (`prefs.test.ts`), the undo∘redo fast-check (`tools.test.ts:754-800`) and "pieces keep `createdAt`" (`tools.test.ts:585-601`).
- **Ports and config:** every E2E run here used 5881; `playwright.config.ts` and `src/engine/input/config.ts` are untouched; no new packages.

## Unverified

- Real-iPad Pencil feel, hover on a real Pencil, squeeze and haptics (no iPad, no Mac).
- How often the adjust collapse of issue 1 happens on a real device. I infer "almost always" from the Pointer Events pressure behaviour, not from a device.
- Puck-corner row crowding at 320 pt (nit 27).
- WebKit popover behaviour beyond what CI covers.
- The pointermove p95 (issue 11); I did not measure it.
- That B3 does not widen the WebKit reload window rests on one run under heavy load.

## Observations for the coordinator (not B3 findings)

- **`e2e/editor-core.spec.ts:30` load flake:** the router discards a cancelled contact only if it lasted less than `cancelShortMs`, 80 ms (`src/engine/input/router.ts:419-438`, `src/engine/input/config.ts:26`). Under load the synthetic down, move and cancel take longer than 80 ms, so the stroke is kept. The same failure appears on `Kav-1n/b9-library`, which has no B3 code (`b9-library-20261207-215702.log`). Suggest that the owner of `e2e/support/pen.ts` drive event timestamps rather than wall time.
- **`:7` awaits B1b-fix Stage B.** Re-run B3's WebKit `editor-core.spec.ts` after Stage B merges.
- **Rulings needed:** the out-of-block edits of issue 9, and the gesture-prefs channel of issue 2.
- **Bundle headroom:** after B3 the initial chunk has 12.3 KB gz left under its 200 KB budget. The fix in issue 5 should recover most of the 24.2 KB.
