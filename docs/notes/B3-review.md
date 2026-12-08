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

## Re-check (2026-12-08)

RE-CHECK: FIX NEEDED

- **Commit re-checked:** `def66bb` on `Kav-1n/b3-tools`. The fix round has seven commits:
  - `b2fcd41`: merge of integration `b1ce956`
  - `4659b3a`: code
  - `02d0753`: tests
  - `efe38f4`: E2E and the dark preview CSS
  - `1777b20`: note
  - `819b8bc`: merge of integration `9d186bd`
  - `def66bb`: note for CI ticket 68

  Integration has since moved to `b67ecaa` (CP-9). B1b-fix Stage B (`Kav-1n/b1b-fix`, `0348c39`) is still not on it.
- **Reviewer:** Antigravity claude-opus-5-5; the fixer was gemini-4-neon. Date: 2026-12-08.
- **Method:**
  - I read the fix diff, the "Review fixes" section of `docs/notes/B3.md` and every ruling in `docs/task-specs/reviews/B3-fix.md`. Every line reference below is at `def66bb`.
  - Probes P1–P8 ran against the real modules in a temporary copy of `tools.test.ts` (`src/engine/tools/__probe__b3rc.test.ts`, now deleted).
  - 39 mutation runs: 36 mutations, one check of a proposed fix, and two re-runs against probe P7.
    - Each edit was applied on its own and run against the named test files with `--maxWorkers=2`, or through `tsc` or ESLint where stated.
    - Each edit was then restored with `git restore`.
  - `npm run build` and `check-bundle` at `1cd6d5e` (the same `src/` as the merged `9d186bd`) and at `def66bb`.
  - Single-spec Playwright runs on port 5906, with 2 workers under `nice -n 10`. The variant builds ran in a scratch worktree, since removed.
  - I ran no full CI; the CI section uses the fixer's queued run.
- **Counts:** blocker 0, major 1, minor 6, nit 5.

**Summary:**
- **The core fixes hold.**
  - The adjust is relative (P2, P3).
  - The gesture prefs are live and engine-private (P8). R2a, R2b, R2c and R2e are red.
  - The morph is drawn and ends on the committed geometry (P4).
  - `palette.radial` uses the point (R8 is red).
  - The "no whole-map write" tests now fail on a whole-map write (M1 and M2 are red).
  - The author's tests kill 22 of 36 mutations.
- **Finding 1 (major) is about never losing a stroke.**
  - The pen's hover `renderOverlay` keeps the overlay canvas at viewport size × DPR for the whole session.
  - On webkit-landscape, that raises the redo-then-reload loss in `editor-core.spec.ts:7` (B1b-fix ruling 15) from 1 failure in 12 runs to 12 in 15 (p ≈ 0.0003).
  - Removing either `renderOverlay` or the resize brings it back to the base rate.
  - The loss itself predates B3, and Stage B should fix it. Even so, B3 should not merge until `:7` passes on both WebKit projects with Stage B.
  - This corrects my first review. After one run, I wrote that B3 does not widen the window (line 48 above). The hover ring was already in `29c6d52`.
- **The six minors:**
  - Ruling 5 is missed: +2.5 KB gz against a 2 KB limit.
  - Ruling 10's type check cannot fail.
  - Moving back into the dead zone after an adjust leaves the shape 4.5–5 pt off.
  - Several E2E tests still check less than `B3.md` asks.
  - The puck-corner radio groups ignore arrow keys.
  - The drift test passes even when a move of exactly `snapDriftPt` resets the hold timer.
- **`shell.spec.ts:29` in ticket 68 is not B3.** Axe sampled the theme transition halfway, and integration already fixes that.

### CI (ticket 68; I ran none)

From `~/.local/state/NotEnoughNotes/ci-logs/b3-tools-20261208-025108.log`, lines 1815-1824 (separator lines left out). The run was on `819b8bc`, which has the same code as `def66bb`.

```
  [1/9] format:check   PASS     8.62s  Prettier format check
  [2/9] lint           PASS    43.35s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    13.60s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     0.59s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS   174.58s  Vitest unit tests & coverage thresholds
         projects: node: 753 ran, 0 skipped · jsdom: 146 ran, 0 skipped
  [6/9] build          PASS     3.61s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            FAIL   719.61s  E2E build & Playwright (8 WebKit/Chromium projects)
  Result: FAILED at stage 7 (e2e) · Total duration: 963.97s
```

- **Stage 7:** 317 passed, 6 skipped and 3 failed in 11.9 min (log lines 1805-1810). The first review's run also skipped 6.
- **Failures 1 and 2:** `editor-core.spec.ts:7` "[INK-1][INK-2][HIST-1] commits Pencil ink, undoes, redoes and reloads".
  - They ran on webkit-landscape (log line 1711) and webkit-portrait (log line 1740).
  - Both fail at line 27, right after the reload, with "Expected: 1, Received: 0" after the 5 s poll.
  - That is B1b-fix ruling 15. `B3-fix.md:126-127` exempts it, but B3 makes it much more frequent (finding 1).
- **Failure 3:** `shell.spec.ts:29` "[APP-1] passes WCAG 2.2 AA axe checks …" on chromium-landscape (log line 1769). Axe reports `color-contrast` on `._pill_1wlxb_93 > span` and on the empty-state primary button.
  - The trace measures `#3d3c43` on `#b098e9`: 4.42:1 at 10.5 pt.
  - On every channel, both colours sit about 84 % of the way from the light pair (`#ffffff` on `#7151b8`) to the dark pair (`#191820` on `#bca5f2`). So axe ran mid-transition.
  - B3 does not touch these elements. `shell.spec.ts` ×3 on chromium-landscape passed 18/18 at `def66bb` and 18/18 at `1cd6d5e`. `:29` alone ×3 at `def66bb` passed 3/3.
  - Integration fixes it. `66a293d` (B9-fix2 ruling 9) and `6d726dd` (B9-fix3), merged as `d063374`, make `expectNoAxeViolations` call `settleTransitions` first (`e2e/support/axe.ts`).
  - The brief's `673787e` is B9's docs commit, not this fix.
- **Stages 8–9:** the fixer ran `npm run ci -- --from 8` directly, and both passed (note lines 129-131).
  - `B3-fix.md:127-128` allows that only when the `editor-core` failures are the only ones, and `shell:29` was a third.
  - It makes no difference here: B3 changes neither `package.json` nor `package-lock.json`.

### E2E isolation runs (`editor-core.spec.ts:7`, webkit-landscape, `--repeat-each`)

`editor-core.spec.ts` and its helpers are identical at `1cd6d5e` and `def66bb`. Each E variant makes one change to `def66bb`. Every failure is at line 27, after the reload, as in CI.

| Run | Code | `:7` failed |
|---|---|---|
| HEAD | `def66bb` | 12 of 15 (2/3, 4/6, 6/6) |
| INT | `1cd6d5e` | 1 of 12 (0/6, 1/6); a traced run 0/2 |
| E1 | HEAD without B3's UI overlay slots (`installs.ts`) | 6/6 |
| E2 | HEAD with B1b's built-in ballpoint instead of B3's | 1/6 |
| E3 | HEAD, pen without `onHover`, `renderOverlay` and `hoverRadiusPt` | 0/6 |
| E4a | HEAD, pen without `renderOverlay` only | 0/6 |
| E5 | HEAD, pen unchanged, resize removed from `overlay.ts` | 1/6 |

- **Significance (one-sided Fisher exact test):** HEAD against INT gives p = 0.00028. E1 against E3, and E1 against E4a, each give p ≈ 0.001.
- **Reading:** the trigger is the canvas size, not the drawing and not the React overlay. With `renderOverlay` kept but the resize removed (E5), the rate is back at the base rate. The chain is:
  1. B3's pen is active on load.
  2. `engine.ts:571` requests an overlay frame on tool activation.
  3. `overlay.ts:48-52` sizes the canvas because the tool has a `renderOverlay`.

  How that changes WebKit's reload is not proven. Memory pressure and `pagehide` timing are guesses.
- **Corroboration:** B9b's note (`ba53b95`) shows the loss without B3. Its CI failed `:7` on webkit-portrait only, and one solo run failed `:7` once on webkit-portrait.

### Bundle (`npm run build`, `check-bundle`)

| Metric | `1cd6d5e` | `def66bb` |
|---|---|---|
| Initial JS, gz | 182.8 KB | 185.3 KB (+2.5) |
| `index` chunk, raw / gz | 559.32 kB / 172.45 KB | 567.77 kB / 174.97 KB |
| Editor chunk per `check-bundle`, gz | 50.4 KB | 72.3 KB |
| `editor` chunk, raw / gz | 152.55 kB / 52.18 KB | 227.13 kB / 74.84 KB |
| Precache | 4.62 MB | 4.70 MB |

- The ink barrel has left the initial chunk, and 21.7 KB gz came back. `#1D5EC4`, `taperStart`, `pressureMode` and `push after finish` now appear only in `editor-*.js`.
- `#191820FF` (the default pen colour) and `chevron-up` appear in both chunks.
- +2.5 KB is over ruling 5's 2 KB limit (finding 4).
- The note splits it into B3's `en.ts` strings, the validator and the icon (note line 48). That is plausible, but it was not measured.
- My `def66bb` numbers match the note's, which were taken at `efe38f4`.

### Probes (temporary file, deleted)

| # | Property | Probe | Result |
|---|---|---|---|
| P1 | Back into the dead zone after an adjust (ruling 1) | Ballpoint rectangle 140×90 at (220, 200), closed mid-right edge; hold; drag out to +20 pt and back | 1 pt steps ending at +0.3: `[222.5,200,145,90,0]`. 0.5 pt steps ending at 0: `[222.25,200,144.5,90,0]`. The snapped width was 140. **DEFECT** (finding 2) |
| P2 | Corner drag (ruling 1) | Rectangle closed at the top-right corner, drag (+20, −20); circle r60 closed at −45°, same drag | Rectangle: right 290 → 310, top 155 → 135, left 150 and bottom 245 kept. Circle box: right 260.03 → 280.03, top 139.96 → 119.96, left and bottom kept. OK |
| P3 | Edge drag applies only the normal (ruling 1) | Mid-edge drag (+20, +15) | `[220,200,140,90,0]` → `[230,200,160,90,0]`. OK |
| P4 | The morph ends on the committed shape (ruling 7) | Pen rectangle and highlighter line, `reducedMotion: false` | 8 frames after the snap frame. The last wet bounding box equals the committed one (pen 149.2, 154.2, 141.6×91.6; highlighter 20, 91.84, 160×16.32). OK |
| P5 | `tools.state` debounce (nit 17) | Change a width, read the device store | Unset at 149 ms, the new value (4.5) at 150 ms. OK |
| P6 | Morph pressure (ruling 7) | Fountain, pressure 0.15 → 0.95 | Outline height 1.58 at p = 0 and 1.41 from p = 0.01. Pressure takes the target's values from the first frame (`drawHold.ts:169`, `:191`); only positions blend. Fine for feel, but the note says "linear blend" (nit 12) |
| P7 | A move of exactly the drift keeps the timer (ruling 6) | Advance `delay − 50` ms, move exactly `snapDriftPt`, advance 60 ms | 1 gesture. OK. Red under R6a and R6d |
| P8 | The highlighter reads the live delay (ruling 2) | `snap.delayMs` 300 through prefs | 0 gestures at 299 ms, 1 at 300 ms. OK |

### Mutations (39 runs)

"Red" names the first failing line; "green" means every test still passed.

| Ruling | Red (killed) | Green (survived) |
|---|---|---|
| 1 (`tools.test.ts`) | R1a adjust off (`:1113`); R1b no dead zone (`:1084`); R1g polygon scale fixed at 1 (`:1137`); R1i edge drag translates instead of anchoring (`:1122`) | R1e corner branch off; R1f a vertical-edge drag also applies dy; R1h `snapDist < 1` guard removed (an edge case, expected) |
| 2 (`engineIntegration.test.ts`, `tools.test.ts`) | R2a `readGesturePrefs` always returns `DEFAULT_GESTURES`, R2b no bind, R2c no live refresh: each red at EI `:309` and the `tools.test.ts:458` test; R2e pen ignores `snap.enabled` (EI `:325`) | R2d highlighter reads unbound prefs (54 tests; P8 covers it) |
| 4 (`toolsUi.test.tsx`) | M1 Settings whole-map write (`:251`); M2 overlay whole-map write (`:799`) | — |
| 5 | R5b `DEFAULT_PEN_COLOR` off by one (`prefs.test.ts:149`) | R5a runtime `PEN_PALETTE` import in `toolsState.ts`: ESLint exit 0, 11/11 tests; only the stage-6 budget would catch it (not built) |
| 6 (`tools.test.ts`) | R6b angle tolerance ×1.5 (`:1212`); R6c confirm at `>= 20` (the `:1258` test) | R6a drift reset at `>=`; R6d drift halved (both red against P7) |
| 7 (`tools.test.ts`) | R7a target at any progress (`:1334`); R7a2 raw until progress 1 (`:1336`); R7c2 blend by progress² (`:1336`); R7b ticks stop after one frame (`:1361`); R7b1 ticks never stop (`:1363`, 15 frames at p = 1); R7b2 reduced motion ignored (`:1366`, 8 ticks) | R7c no start or direction alignment; R7d pen `onAdjust` draws no wet ink; R7e the same for the highlighter |
| 8 (`toolsUi.test.tsx`) | R8 pre-fix radial point rule (`:696`) | — |
| 10 (`tsc`) | R10b, a check of the fix and not a mutation: R10a plus the const in finding 3 gives `tsc` exit 2, TS2322 at `toolsState.ts(20,14)` | R10a `'fineliner'` dropped from `PEN_TOOL_IDS`: `tsc` exit 0 |
| 13 (`tools.test.ts`, persistence tests) | n13b enabled rule ignores the hook (`:1285`); n17 destroy does not flush (`:1381`) | n13a inner guard flipped (expected: the enabled rule stops it first); n17b debounce 150 000 ms (7 persistence test files); n18 `canSnap` always true |

Tally: 22 of 36 mutations are killed. Of the 14 survivors:
- R1h and n13a are expected.
- R10a is finding 3.
- R6a and R6d are finding 7.
- The other nine are nit 8.

### Rulings 1–14

| # | Evidence at `def66bb` | Tests, mutations, probes | Verdict |
|---|---|---|---|
| 1 | [drawHold.ts:492-513](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L492-L513): dead zone `:495-499`, adjust, morph cancel. Box adjust in the local frame at `:214` (corner at `:248`); polygon scale in `adjustFit` at `:295` (`snapDist < 1` at `:368`) | `tools.test.ts:1030` covers four shapes, 0.3 pt and pressure-only moves, 20 pt drags, and undo 1 and 2. Note line 89 shows it red on `29c6d52`. R1a, b, g and i red; P2 and P3 OK | **Met, except finding 2** (P1) |
| 2 | `gesturePrefs.ts:1-21`, not re-exported. Bound at `settings.ts:296`; read at `pen.ts:204`, `:226-227` and `highlighter.ts:130`. Snap members gone from `ToolSettingsApi`; no snap `?? true` or `?? 450` left in `pen.ts` or `highlighter.ts` | `engineIntegration.test.ts:298`; `tools.test.ts:1152` compares with `DEFAULT_GESTURES`. R2a, b, c and e red; R2d green; P8 OK | **Met.** The note's pre-fix account is wrong (nit 12) |
| 3 | `e2e/b3-ink.spec.ts`, `b3-shapes.spec.ts` and `b3-toolbar.spec.ts` added; `b3-tools.spec.ts` retitled | All passed in ticket 68 | **Partly** (finding 5) |
| 4 | Spy tests for Settings and for the overlay in `toolsUi.test.tsx`. E1 is point by point plus a snapped case (`tools.test.ts:808`, `:832`); E2 is at `engineIntegration.test.ts:331-385` | M1 red at `:251`, M2 red at `:799` | **Met** (E2 is loose, nit 8) |
| 5 | `toolsState.ts` (type-only imports at `:8-9`), imported by `keys.ts` | Bundle table: +2.5 KB gz | **Not met** (finding 4) |
| 6 | Tests at `tools.test.ts:458` (thresholds), `:1157` (drift), `:1175` (highlighter lock), `:1215` (eraser) and `:1258` (`page.clear`), plus the UI tests | R6b and R6c red; R6a and R6d green | **Mostly** (findings 7 and 9) |
| 7 | `resampleByArcLength` (`drawHold.ts:70`), `morphStroke` (`:120-208`); ticks stop at 1; reduced motion draws once | `tools.test.ts:1308`; six of nine mutations red; P4 OK | **Met** (R7c, d and e survive, nit 8) |
| 8 | `ToolsOverlay.tsx:472-479` uses `ctx.point ?? centre` for every source | `toolsUi.test.tsx:686` (`source: 'menu'` with a point); R8 red at `:696` | **Met** |
| 9 | Listed at note lines 18-24 | — | **Met**, but two edits are listed under it without a ruling (nit 11) |
| 10 | Types are defined once, in the B3 region of `types.ts`. `PEN_TOOL_IDS … satisfies` at `toolsState.ts:11-17`; the check at `:19-20` | R10a: `tsc` passes | **Partly** (finding 3) |
| 11 | Note lines 50-54: method, fountain p95 2.4 ms, highlighter p95 0.8 ms, marked "Chromium on the server, not an iPad number" | — | **Met** |
| 12 | `ToolsUi.module.css:222-225` | — | **Met** |
| 13 | See "Verified correct" | n13b and n17 red; n17b and n18 green | **Mostly:** nit 15 not done (nit 9); nit 27 partly done (finding 6) |
| 14 | "Review fixes" section and ruling map (note lines 63-86); `moreOpen` recorded as an accepted deviation (line 57) | — | **Partly** (nit 12) |

### Findings

#### 1. [major] B3's hover overlay makes the WebKit redo-then-reload loss far more frequent
- **Where:**
  - [overlay.ts:48-52](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/overlay/overlay.ts#L48-L52) sizes the canvas to the viewport × DPR whenever the active tool has a `renderOverlay`.
  - B3's pen has one at [pen.ts:304-312](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L304-L312).
  - [engine.ts:571](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/core/engine.ts#L571) requests an overlay frame on every tool activation.
- **What is wrong:**
  - With B3's pen active, the overlay canvas stays full size for the whole session.
  - `editor-core.spec.ts:7` then loses the redone stroke on reload in 12 of 15 webkit-landscape runs, instead of 1 of 12.
  - The loss is B1b-fix ruling 15 ([B1b-fix.md:161-192](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/reviews/B1b-fix.md#L161-L192)), but B3 makes it the common case.
  - The full-size canvas also costs about 16 MB on an 11-inch iPad and about 22 MB on a 13-inch one, kept even when nothing is drawn (unverified on a device).
- **Evidence:** the isolation table above. The exemption at `B3-fix.md:126-127` predates this evidence, and the fixer followed it correctly.
- **Fix:**
  1. Bring Stage B and B3 together, by merging Stage B into B3 or merging B3 after Stage B. Then run `editor-core.spec.ts:7 --repeat-each=10` on webkit-landscape and webkit-portrait, and keep the test strict.
  2. Do not keep a sized canvas when nothing is drawn. Either let `renderOverlay` report whether it drew, so that `flush` can shrink the canvas to 0×0 when nothing was drawn, or draw the hover ring with a small positioned element. `overlay.ts` is B1b's file, so the coordinator assigns this change.
  3. If Stage B alone gives 10/10 on both projects, fix 2 drops to minor (memory only).

#### 2. [minor] Moving back into the dead zone after an adjust leaves the shape off by the last move
- **Where:** [drawHold.ts:495-499](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L495-L499).
- **What is wrong:**
  - The dead-zone check runs on every move, not only before the first adjust.
  - Once the pointer has left the zone and comes back, moves inside the zone are ignored, so the shape keeps the last adjust made outside it.
  - In P1, a rectangle dragged out and back ended 5 pt and 4.5 pt wider than snapped.
  - Ruling 1 says moves within the drift "leave the fit exactly as snapped".
- **Fix:** choose one of these, then add an out-and-back test that expects the snapped parameters within 0.01.
  - Latch: once the pointer has left the zone, keep applying the delta, so returning to the snap point gives the snapped fit with no jump. This needs the coordinator's OK.
  - Reset: inside the zone, go back to `snapFit` and call `onAdjust`. This is the literal ruling, with a jump of up to the drift.

#### 3. [minor] Ruling 10's compile-time check cannot fail
- **Where:** [toolsState.ts:19-20](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/toolsState.ts#L19-L20).
- **What is wrong:** `AssertEqual` gives `never` on a mismatch, and an unused type alias that resolves to `never` is not an error. R10a (drop `'fineliner'` from `PEN_TOOL_IDS`) passes `tsc`.
- **Fix:** `export const _penToolIdsCheck: AssertEqual<(typeof PEN_TOOL_IDS)[number], PenToolId> = true;`. With this line, R10b shows `tsc` failing with TS2322.

#### 4. [minor] Ruling 5 is missed: the initial chunk is 2.5 KB gz over the base, against a 2 KB limit
- **Where:**
  - Note lines 45 and 139 say PASS, but that refers to the 200 KB budget, not to ruling 5's limit ([B3-fix.md:55-59](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/reviews/B3-fix.md#L55-L59)).
- **What is wrong:** the initial chunk is 185.3 KB against 182.8 KB at the merged base. The main fix worked: the ink barrel is gone from the initial chunk, and 21.7 KB came back.
- **Fix:**
  1. Measure the split: build once with B3's `en.ts` region emptied, and once with `keys.ts` not importing `toolsState.ts`.
  2. Move what can move, for example a cheap shape check in `keys.ts` with the full parse in the editor chunk, or ask the coordinator for a waiver.
  3. After merging `b67ecaa`, re-measure against that base (B9b adds to `en.ts`).
  4. Correct the note either way.

#### 5. [minor] The E2E tests still check less than [B3.md:320-330](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L320-L330) and ruling 3 ask
- **SHP-1** (`b3-shapes.spec.ts:105`): the adjusts at `:143` and `:164` are never checked, so the collapse from the first review's issue 1 would still pass.
- **TOOL-1** (`b3-toolbar.spec.ts:53`):
  - The toolbar is never docked by drag.
  - The 20 pt bands are not checked; only the 72×44 zone is, at `:76-82`.
  - No seeded order or hidden set is checked.
- **TOOL-2** (`:106`):
  - Presets are not edited through the pen popover or the item menus, and the order is not checked.
  - The puck corner is clicked at `:181`, but it is never checked or dragged.
- **TOOL-3** (`:198`): the radial is not opened by long press, so the clamp at the pointer is untested.
- **INK-1** (`b3-ink.spec.ts:75`): `toBeGreaterThanOrEqual` at `:125` passes when the widths are equal, and there is no pressure-0 caption check.
- **INK-3** (`:199`): no lock check. It uses `?? 450` at `:224`, and so does `b3-shapes.spec.ts:30`.
- **INK-5** (`:348`): no size check.
- **Layout** (`b3-toolbar.spec.ts:299`): only widths 744 and 834 (`:304`) and 375 (`:318`). `B3.md` lists 320, 507, 744, 834, 1024 and 1366 in both orientations.
- **`@layout` tag:** `b3-tools.spec.ts:145` mixes non-layout checks into an `@layout` test, which ruling 3 rules out.
- **Dark axe** at `b3-tools.spec.ts:165-166` runs right after `emulateMedia`. Until integration's `settleTransitions` is merged, it can race the same way `shell:29` did.
- **Fix:**
  - Add the missing assertions.
  - Open the radial by long press near an edge.
  - Read the pref value instead of using `?? 450`.
  - Split the test at `b3-tools.spec.ts:145`.
  - Merge `b67ecaa`.

#### 6. [minor] The puck-corner radio groups ignore arrow keys
- **Where:** [DockPopover.tsx:67-94](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/DockPopover.tsx#L67-L94) and [settings/index.tsx:258-285](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/settings/index.tsx#L258-L285).
- **What is wrong:**
  - Both use `role="radiogroup"` with `role="radio"` buttons, but they have no roving `tabIndex` and no `onKeyDown`. Each corner is its own Tab stop, and arrow keys do nothing.
  - Tab and Space still reach every corner, so this is not a WCAG 2.1.1 failure. It does break the APG radio-group pattern that screen-reader and keyboard users expect.
  - `SegmentedControl` already does this (`src/ui/primitives/SegmentedControl.tsx:39-42`, `:78`, `:88`), and `DockPopover.tsx:52` uses it.
- **Test gaps (nit 27):**
  - The test at `toolsUi.test.tsx:450-477` checks only roles and count, not the 44 pt targets.
  - It sets `window.innerWidth` at `:451` (and again at `:687`) without restoring it in the `afterEach` at `:47`.
- **Fix:**
  - Use `SegmentedControl`, with icons and accessible names if five segments crowd at 320 pt, or add roving tabindex and arrow keys.
  - Restore `innerWidth` after the test.
  - Check the target size in the `@layout` E2E.

#### 7. [minor] The drift test cannot fail on a wrong comparison or a halved drift
- **Where:** [tools.test.ts:1157-1173](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L1157-L1173).
- **What is wrong:**
  - The test moves exactly the drift before advancing the clock at all, so a move that resets the hold timer still snaps after `delay + 20`.
  - R6a (reset at `>=`) and R6d (half the drift) stay green, and both fail against P7.
  - The title says "above resets", but that is never asserted.
- **Fix:** write it like P7: advance `delay − 50`, move exactly the drift, advance 60 and expect a snap. Add a `drift + 0.01` case that expects no snap.

#### 8. [nit] Mutation survivors and untested paths
- **Ruling 1:** R1e (corner branch) and R1f (edge normal) survive; P2 and P3 show the code is right. The check at `tools.test.ts:1137` is loose (`newDist > baseDist + 5`).
- **Ruling 2:** R2d (highlighter) survives; P8 covers it.
- **Ruling 7:** R7c (alignment) and R7d and R7e (wet ink drawn on adjust) survive.
- **Nits 17 and 18:** n17b (debounce 150 000 ms) and n18 (`canSnap` always true) survive. The `pagehide`, hidden and popover-close flushes are untested.
- **E2:** the test at `engineIntegration.test.ts:331-385` counts `clearRect` calls on one recorder shared by every canvas (`:146-149`). So it does not prove the wet layer ends empty.
- **R5a:** an ESLint `no-restricted-imports` rule on `toolsState.ts` would catch a runtime import of `@/ink` before the bundle stage does.

#### 9. [nit] Nit 15 not done, and a literal 20
- **Nit 15:**
  - `pen.ts:205-207`, `:222` and `:229` still cast `ctx.settings` and `ctx` to `Partial<…>` and check members that always exist.
  - `EditorScreen.tsx:98` still tests `typeof current.engine.subscribe === 'function'`.
  - The note's row for ruling 13 (line 85) leaves nit 15 out.
- **Literal 20:** `src/engine/tools/index.ts:244` and `:452`, and the test at `tools.test.ts:1258`, use a literal 20 for the `page.clear` threshold. Ruling 6 asks for "the named constant, never a literal".

#### 10. [nit] Two `// src:` comments cite sources that do not say that
- `hover.ts:11` cites "ADR-0006 §4 (hover preview visual geometry & contrast rings)", but ADR-0006 §4 only names the hover preview.
- `ToolsOverlay.tsx:30` cites `03-tool-options.md` §2.1 for a 12 pt pipette tolerance, but §2.1 only mentions the pipette.
- **Fix:** say "B3 choice", or add the values to the design docs.

#### 11. [nit] Two edits are listed under ruling 9 without a ruling
- `src/engine/core/engine.test.ts` (+15 lines) and `src/harness/engine.ts` (+17 lines) add the now-required B3 `EngineStrings` members (note line 23).
- They follow from nit 14, but ruling 9 does not list them, and the first is under `src/engine/core/**`.
- The coordinator should accept them explicitly.

#### 12. [nit] Note corrections
- **Line 90:**
  - At `29c6d52`, `engine.ts:887` swapped in `tools.settings` and `settings.ts:238-239` had `snapEnabled`/`snapDelayMs`, so the live prefs did reach the pens.
  - "Probe P4" is my `page.clear` probe. The live-prefs probe was P5 (line 58), and it passed.
  - No failing run of ruling 2's tests on `29c6d52` is shown.
- **Line 79:** "linear blend" is true for positions only; pressure is not blended (P6).
- **Lines 125 and 142:** "all 8 Playwright projects" is wrong (`playwright.config.ts:57-132`).
  - Untagged tests run on the three default projects.
  - `@layout` tests run on those three and on the four layout projects.
  - No B3 test runs on `chromium-desktop`.
- **Line 140:** 320–1366 pt is not covered (finding 5).
- **Line 48:** "solely" is unmeasured (see Bundle).
- **Stages 8–9:** they were run directly despite a third failure (see CI).

### Verified correct

- **Rulings:** 2, 4, 7, 8, 11 and 12, and the core of ruling 1.
  - P2 and P3 pass.
  - The four shapes keep exact parameters on 0.3 pt and pressure-only moves.
  - Undo 1 restores the raw stroke, and undo 2 removes it.
- **The morph:**
  - Positions follow the arc-length resample.
  - The last frame equals the committed shape (P4).
  - Reduced motion draws once with no ticks.
  - The commit path is unchanged.
- **Nits:** 13, 14, 16, 17 (P5: 150 ms debounce; destroy flushes), 18, 21, 22, 23, 25, 26, and the CSS for 27 (44 pt minimum at `ToolsUi.module.css:321-323`).
- **Other:** the guarded `runtimes.delete` (`index.ts:502-503`) and `.dangerBtn:disabled` (`ToolsUi.module.css:222-225`).
- **Trial merge:** `git merge-tree --write-tree def66bb b67ecaa` reports no conflicts.

### Unverified

- Real iPad and Apple Pencil behaviour: hover, Safari timing and the canvas memory figures.
- The WebKit mechanism behind finding 1. It is inferred from the variants, not traced.
- WebKit-portrait isolation runs (not run). B9b shows a non-zero portrait rate without B3.
- The per-module split of the +2.5 KB.
- R5a's effect on the bundle (not built).
- Machine load during the runs. The samples are small: 6 to 15 runs per variant.

### For the coordinator

- Bring Stage B and B3 together, by merging Stage B into B3 or merging B3 after Stage B. Then run `editor-core.spec.ts:7 --repeat-each=10` on both WebKit projects before B3 merges.
- Decide who changes `overlay.ts` (B1b's file) for fix 2 of finding 1.
- B3 should merge integration `b67ecaa` (the trial merge is clean). That brings in `settleTransitions` and the B9-fix2 and B9-fix3 `Popover.tsx` changes (`d063374`). Then re-run B3's popover E2E.
- Accept or reject the two unlisted edits in nit 11. One of them is under `src/engine/core/**`.
- Rule on ruling 5: a fix or a waiver.
- Choose latch or reset for finding 2.
- The decision at `B3-fix.md:110-111` held: B9-fix2 and B9-fix3 landed on integration with `d063374` at 04:06, after the 02:51 CI.

## Re-check 2 (2026-12-08)

RE-CHECK 2 VERDICT: FIX NEEDED

- **Commit re-checked:** `16c9787` on `Kav-1n/b3-tools`. The commit after it, `a598a4a`, changes one line of `docs/notes/B3.md` to name train ticket 114 as the merge CI. The fix round, on the first-parent line:
  - `1eb196b`: merge of integration `32398e3`
  - `6c4a5a4`: code
  - `3f189ba`: merge of integration `a2d9329` (B1b-fix Stage B)
  - `383d7d2`: Stage B compatibility
  - `4fe4289`: tests
  - `64d5967`: E2E, plus the `activePenId` fix in `ToolOptionsPopover.tsx`
  - `adc99a9` and `7a4d00e`: merges of integration `4d0331c` (B1p, B5) and `3a7b639`
  - `16c9787`: note

  Integration is at `184e705` now. Everything after `3a7b639` is docs only, and `git merge-tree --write-tree 16c9787 184e705` reports no conflicts. B3 merges together with B3s in the train `Kav1n/train-1`.
- **Reviewer:** Antigravity claude-opus-5-5; the fixer was gemini-4-neon. Date: 2026-12-08.
- **Method:**
  - I read:
    - the fix diff `def66bb..16c9787`;
    - the "Re-check fixes" and "Integration Merge" sections of `docs/notes/B3.md`;
    - every ruling in `docs/task-specs/reviews/B3-fix2.md`.

    Every line reference below is at `16c9787`.
  - All builds, probes, mutations and Playwright runs used clean detached checkouts of `16c9787` and `3a7b639` in my scratch directory. In b3-tools I only read files until this commit.
  - 23 mutation runs: 22 mutations and one check of the fix for finding 1.
    - Each edit was applied on its own and run against the named Vitest files with `--maxWorkers=2`, or through `tsc`.
    - Each edit was then restored with `git restore`.
  - Probes:
    - G1 and G2 ran in a temporary test file, `src/app/editor/__probe__guard.test.tsx`, since deleted.
    - T3 and W1 were temporary edits, since restored. T3 also needed an e2e rebuild.
  - `npm run build` and `check-bundle` at `3a7b639` and `16c9787`.
  - Vitest at `16c9787` for `src/engine/tools`, `src/engine/overlay`, `src/app/editor` and `src/app/services/device`: 12 files and 103 tests, all passed.
  - Single-spec Playwright runs on port 5906, with 2 workers under `nice -n 10`.
  - I ran no full CI (see the CI section below).
- **Counts:** blocker 0, major 0, minor 3, nit 6. **None of them blocks the merge.**

**Summary:**
- **Re-check 1's major is fixed.**
  - The overlay no longer keeps a sized canvas when nothing is drawn.
  - The Stage B gate passed 20 of 20 on both WebKit projects (ticket 102).
- **The other rulings hold.**
  - These are correct: the latch (ruling 2), the compile-time check (3), the drift test (7) and the eraser default (13).
  - Their tests fail on the faults they guard against: M2, M3, M7a and b, and M13a to c.
- **Ruling 4 is met.** The initial JS is 0.97 KB gz over `3a7b639`, and `keys.ts` imports only a type.
- **There are three minors:**
  - **Finding 1:** `383d7d2` removed the guard that hides stub tool buttons until the engine mounts.
    - The toolbar now opens with an enabled stub Pen, and eight buttons pop in at mount (G1).
    - B3's spec rules this out.
  - **Finding 2:** ruling 1's unit tests use stub tools only. If the real pen's `overlayActive` always returns true, every overlay, tools and editor test still passes (M1f).
  - **Finding 3:** TOOL-3 does not check where the radial opens. Moved to the viewport centre, the radial still passes TOOL-3 (T3).
- **B5's More menu now accepts a pointer click on WebKit (W1).** That confirms the change to `e2e/support/text.ts`.

### CI (none for this re-check)

- **Ticket 111** (`timeout 2700 npm run ci`, queued at 09:09:49) was first in line when it was cancelled on purpose, between 10:19 and 10:22. It never started, so its log `b3-tools-20261208-090942.log` holds only queue lines.
- **B3's merge CI is the train's ticket 114** (B3 with B3s on `Kav1n/train-1`).
  - The `editor-core.spec.ts` exemption of `B3-fix.md` no longer applies (B3-fix2, "Done means"). A failure there needs a fix, or a named cause backed by a solo re-run.
  - The other known load flakes need one solo re-run each to count as flakes:
    - `library-core.spec.ts:30` and `:348`
    - `shell.spec.ts:29`
    - `pwa-shell.spec.ts:424`
- **Ruling 1's gate:** ticket 102 ran on `64d5967` from 09:08:16 (log `b3-tools-20261208-072916.log`). `editor-core.spec.ts:7 --repeat-each=10` gave 20 passed: 10 on webkit-landscape and 10 on webkit-portrait.
  - The later merges (`adc99a9` and `7a4d00e`) change nothing under `src/engine/overlay`, `src/engine/core` or `src/engine/tools`, and nothing in `e2e/editor-core.spec.ts`.
  - They bring in:
    - B1p: `src/ink` and `src/test/ink`;
    - B5: `src/features/text`, `installs.ts` and `en.ts`;
    - two lines in `src/engine/types.ts`, which add `page` to the export context.
  - So the gate carries over to `16c9787`. Ticket 114 re-runs `:7` on both WebKit projects.

### E2E (single spec, `dist-e2e` built from `16c9787`)

| Spec | Project | Result |
|---|---|---|
| `b3-tools` | chromium-landscape | 5 passed |
| `b3-ink` | chromium-landscape | 5 passed |
| `b3-shapes` | chromium-landscape | 2 passed |
| `b3-toolbar` | chromium-landscape | 7 passed |
| `b3-toolbar` | webkit-portrait | 7 passed |
| `b3-ink` | webkit-portrait | 5 passed |
| `b5-text` (W1) | webkit-portrait | 12 passed, 2 skipped (`@layout`) |
| `b5-text` (W1) | webkit-split | 2 passed |
| `b5-text` (W1) | webkit-slim | 2 passed |

### Bundle (`npm run build`, `check-bundle`)

| Metric | `3a7b639` | `16c9787` | Change |
|---|---|---|---|
| Initial JS (library entry), gz | 196,742 B (192.1 KB) | 197,736 B (193.1 KB) | +994 B (+0.97 KB) |
| Editor chunk per `check-bundle`, gz | 66,692 B (65.1 KB) | 89,982 B (87.9 KB) | +23,290 B (budget 250 KB) |
| Precache, raw (225 files) | 5,359,715 B | 5,447,637 B | +87,922 B (budget 12 MB) |

- **Initial set, chunk by chunk:**

  | Chunk | `3a7b639` | `16c9787` |
  |---|---|---|
  | `index` | 175,453 B | 176,455 B |
  | `library` | 17,832 B | 17,820 B |
  | `history` | 2,081 B | 2,082 B |
  | `trash` | 928 B | 931 B |
- **`keys.ts` imports `ToolsState` with `import type` only.** The initial `index-*.js` contains no `#191820FF`, `#FCE87AFF`, `autoDeselect` or `fineliner`.
- So ruling 4's 2 KB limit holds without the waiver.

### Probes (temporary files and edits, deleted or restored)

| # | Property | Probe | Result |
|---|---|---|---|
| G1 | No stub tool buttons before mount ([B3.md:401-402](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L401-L402)) | Render `EditorScreen` on a normal store, with `mountEngine` mocked to capture the session. List the toolbar buttons before and after `status.mounted` | Before: Back to Library, **Pen (enabled)**, Undo and Redo (both disabled), More options. After, eight more: Highlighter, Eraser, Shapes, Text box, Switch back to previous tool, and Pin current pen to preset 1, 2 and 3. **DEFECT** (finding 1) |
| G2 | The same on a read-only store (`store.close()`) | As G1 | Before: Back to Library, Pen (disabled), Undo, Redo, More options, Check for update. After: the full set, all disabled. The engine does mount on a read-only store, so a test can wait for the Pen button |
| T3 | TOOL-3 checks the clamp at the pointer (ruling 5) | Log the radial's box in TOOL-3 on chromium-landscape (1180×820). Then rebuild with `handleOpenFocusMenu` sending the viewport centre | From the top-left puck, the box is at (20, 44), 216×216, as `placeRadial` gives. In the centre build it is at (482, 302), and TOOL-3 still passes. **GAP** (finding 3) |
| W1 | B5's `selectTextTool` pointer click on WebKit | Add a log line in `e2e/support/text.ts`, then run `b5-text` on webkit-portrait, webkit-split and webkit-slim | All 16 tests (12 + 2 + 2) chose Text box from the More menu by pointer, and all passed. The hit-test failure at [B5.md:65](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/notes/B5.md#L65) is gone. OK |

### Mutations (23 runs)

"Red" names the failing tests. "Green" means every test in the named files still passed.

| Ruling | Red (killed) | Green (survived) |
|---|---|---|
| 1 (`overlay.test.ts`) | M1a, overlay ignores `overlayActive`: both ruling-1 tests (`:115`, `:164`). M1b, inactive path never schedules the release: both ruling-1 tests. M1c, release at `OVERLAY_RELEASE_IDLE_MS − 1`: `:115`. M1d, active path keeps a pending release: `:115`. M1e, `destroy` keeps a pending release: `:164` | M1f, pen `overlayActive: () => true`: 11 files and 97 tests in `src/engine/overlay`, `src/engine/tools` and `src/app/editor` (finding 2) |
| 2 (`tools.test.ts`) | M2, latch never set: `:1403` | — |
| 3 (`tsc`) | M3, `'fineliner'` dropped from `PEN_TOOL_IDS`: exit 2, TS2322 at `toolsState.ts(19,14)` | — |
| 6 (`toolsUi.test.tsx`) | M6a, every radio at `tabIndex` 0: the presets-section test and the 320 pt puck-corner test. M6b, Home goes to the last radio: the 320 pt puck-corner test | — |
| 7 (`tools.test.ts`) | M7a, reset at `>=`: `:1164`. M7b, drift halved: `:1164` | — |
| 8 (`tools.test.ts`) | `:1469`: R1e, corner branch off; R1f, edge drag also applies dy. `:1626`: n17b, debounce ×1000; n17b, debounce −2 ms; n18, `drawHold` ignores `canSnap`. `:1670`: R5a, runtime `@/ink` import kept in `toolsState.ts` | n18, pen `canSnap` always true: 6 files and 73 tests in `src/engine/tools` and `src/app/editor/tools` (nit 8) |
| 13 (`tools.test.ts`) | M13a, default off; M13b, no fallback to the pen; M13c, eraser ignores `autoDeselect: false`. All red at `:1679` | — |
| Finding 1 (`src/app/editor`) | Mguard, the `!mounted` early return put back. One test goes red: Stage B's read-only test (`EditorScreen.integration.test.tsx:99`). The other 23 stay green | — |

**Tally:** 20 of the 22 mutations are killed.
- M1f is finding 2.
- The surviving pen `canSnap` mutation is nit 8.
- Mguard shows the test change that finding 1's fix needs.

### Rulings 1–13

| # | Evidence at `16c9787` | Tests, mutations, probes | Verdict |
|---|---|---|---|
| 1 | The gate: ticket 102, 20 of 20 (see CI). `overlayActive?()` at [types.ts:152](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L152). In [overlay.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/overlay/overlay.ts#L49-L130): `OVERLAY_RELEASE_IDLE_MS` at `:9`; `cancelRelease` at `:49-54`; `scheduleRelease` at `:56-66`, whose timer checks `destroyed` and skips a canvas that was never sized; the inactive path clears once and schedules the release (`:77-89`); the active path cancels it (`:91`); `destroy` at `:123-130`. Pen, highlighter, eraser and shape return `hover.active() && (hoverPreview ?? true)` (`pen.ts:298`, `highlighter.ts:219`, `eraser.ts:144`, `shape.ts:175`). Hover `clear()` asks for an overlay frame (`hover.ts:50-55`) | `overlay.test.ts:115` and `:164`, both with stub tools. M1a to e red; M1f green | **Met in code and gate. The tests miss a real tool** (finding 2) |
| 2 | The latch is at [drawHold.ts:498-504](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L498-L504); its flag is declared at `:401` and reset at `:451` | `tools.test.ts:1403`: a rectangle and an ellipse return to within 0.01. M2 red | **Met** |
| 3 | [toolsState.ts:19-20](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/toolsState.ts#L19-L20) | M3: TS2322 | **Met** |
| 4 | The cheap check is at [keys.ts:146-162](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/services/device/keys.ts#L146-L162), with `ToolsState` imported as a type. The full parse runs at `settings.ts:64`, in the editor chunk | Bundle: +0.97 KB gz over `3a7b639` | **Met** (nits 4 and 5) |
| 5 | SHP-1: adjust geometry. TOOL-1: drag-to-dock, bands, seeded order and hidden set. TOOL-2: puck checks and drag. TOOL-3: long press. INK-1: strict width and caption. INK-3: lock and pref value. INK-5: size. The untagged layout loop is at `b3-toolbar.spec.ts:459`. The `@layout` tests are split (`b3-tools.spec.ts:207`, `b3-toolbar.spec.ts:488`) | E2E table; T3 | **Mostly** (finding 3, nit 6) |
| 6 | A shared `PuckCornerRadioGroup` with roving `tabIndex`, arrow keys, Home and End ([DockPopover.tsx:36-97](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/DockPopover.tsx#L36-L97)), also used in Settings (`settings/index.tsx:259`). `innerWidth` is restored (`toolsUi.test.tsx:47`, `:52`). The 44 pt check is in the `@layout` test (`b3-toolbar.spec.ts:488`) | M6a and M6b red | **Met** |
| 7 | — | `tools.test.ts:1164`, written like P7, with a `drift + 0.01` case. M7a and M7b red | **Met** |
| 8 | Tests at `tools.test.ts:1469` (R1e, R1f), `:1546` (R2d), `:1564` (R7c to e), `:1626` (n17b, n18) and `:1670` (R5a). One recorder per canvas (`engineIntegration.test.ts:147-159`). The `pagehide`, hidden and popover-close flushes (`toolsUi.test.tsx:833-860`) | Six of the seven ruling-8 mutations red | **Met** (nit 8) |
| 9 | The nit-15 cleanups. `CLEAR_PAGE_CONFIRM_THRESHOLD` is defined at `index.ts:75` and used at `:251` and `:462` | — | **Met** |
| 10 | `hover.ts:11` and `ToolsOverlay.tsx:30` say "B3 choice" | — | **Met** |
| 11 | Listed in the note with the accepted edits | — | **Met** |
| 12 | The corrections, and the "Re-check fixes" section with its ruling map (note lines 140-174) | — | **Met** |
| 13 | `autoDeselect: true` at [toolsState.ts:69](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/toolsState.ts#L69). With no previous tool, it falls back to the pen (`index.ts:164-171`). INK-5 E2E | `tools.test.ts:1679`. M13a to c red | **Met** |

### Findings

#### 1. [minor] The guard against stub tool buttons before mount is gone, so the toolbar pops in
- **Where:**
  - `383d7d2` deleted this early return from `src/app/editor/toolbarItems.ts`: `if (!mounted) return { items, more: [] };`. Its comment read "No stub tool buttons before the engine reports mounted (no pop-in; B1b Stage A ruling)".
  - Nothing reads the option now. It is still declared at [toolbarItems.ts:70](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/toolbarItems.ts#L70) and still passed at [EditorScreen.tsx:183](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx#L183).
- **What is wrong:**
  - B3's spec says "The chrome shows no stub tool buttons before the engine reports mounted (no pop-in)" ([B3.md:401-402](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L401-L402)). B1b-fix leaves this to B3 ([B1b-fix.md:135](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/reviews/B1b-fix.md#L135)).
  - G1 shows the toolbar before mount: the core stub Pen is there and enabled, and eight buttons appear at mount.
  - **Why the stub Pen is enabled:**
    - Its rule at [registerActions.ts:57](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/core/registerActions.ts#L57) checks only three things: the engine is not destroyed, not read-only, and has the default tool.
    - The core factories register before `createEngine`.
    - B3's actions arrive only in `install()` (`engine.ts:1166`), and `mounted` is set at `engine.ts:1180`.
  - The note lists the removal (note line 145) but gives no reason. Mguard shows it: with the guard back, Stage B's read-only test fails at [EditorScreen.integration.test.tsx:99](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.integration.test.tsx#L99), because it reads the Pen button before mount.
- **Merge:** this does not block. Nothing is lost. The cost is a toolbar that rearranges itself each time the editor opens, for as long as the mount takes. The length on an iPad is unverified.
- **Fix:**
  1. Restore the early return in `toolbarItems.ts`.
  2. In Stage B's test, wait for the Pen button before the disabled checks: `await until(() => button(t('editor.toolPen')) !== null);`.
     - G2 shows the engine mounts on a read-only store, so the test keeps its intent.
     - The file is B1b's, so this change needs a named one-line exception.
  3. Add a unit test: no tool buttons while `mounted` is false.

#### 2. [minor] Ruling 1's unit tests never run a real B3 tool's `overlayActive`
- **Where:**
  - Both ruling-1 tests in [overlay.test.ts:115-180](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/overlay/overlay.test.ts#L115-L180) drive stub tools (`Partial<Tool>`).
  - Ruling 1 asks for a test that "activating a B3 tool with no hover allocates no backing store".
- **What is wrong:**
  - M1f makes the real pen's `overlayActive` always return true, which brings back re-check 1's always-sized canvas. Yet the overlay, tools and editor tests all still pass.
  - Only the WebKit run of `editor-core.spec.ts:7` would catch it, and only statistically.
- **Merge:** this does not block. The code is correct (see the ruling table), and the gate passed.
- **Fix:** add an overlay test that uses the real tools: ballpoint at least, or better, a table over ballpoint, highlighter, eraser and shape. It should check that:
  - activating the tool makes no width writes;
  - `onHover(p)` sizes the canvas;
  - `onHover(null)` clears it;
  - the release comes after `OVERLAY_RELEASE_IDLE_MS`.

#### 3. [minor] TOOL-3 does not check where the radial opens
- **Where:** [b3-toolbar.spec.ts:383-392](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/e2e/b3-toolbar.spec.ts#L383-L392) checks only the 20 pt bands and the 72×44 zone.
- **What is wrong:**
  - Ruling 5 asks the test to "check the clamp at the pointer".
  - In T3, the radial opened from the top-left puck sits at (20, 44).
  - A build that opens it at the viewport centre puts it at (482, 302), and TOOL-3 still passes.
- **Merge:** this does not block (test only).
- **Fix:** do one of these:
  - compare the box with `placeRadial` for the point that `handleOpenFocusMenu` sends ([EditorScreen.tsx:270-280](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx#L270-L280));
  - check x = 20 ± 1 and y = 44 ± 1 for the top-left puck.

#### 4. [nit] The note's ruling-4 numbers stop before the head
- The note measures at `383d7d2`: +1.2 KB against `32398e3` and against `a2d9329` (note lines 53-55 and 155).
- B3-fix2 asks for two things:
  - a re-measure after each integration merge;
  - the numbers at the head commit ("Done means").
- At `16c9787` against `3a7b639`, it is +0.97 KB (see Bundle). Add that line to the note.

#### 5. [nit] The cheap check in `keys.ts` has no version
- [keys.ts:149-161](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/services/device/keys.ts#L149-L161) checks for an object with a string `activeId`, a string `penType` and an object `styles`.
- Ruling 4 asked for "the expected version and top-level keys", but `ToolsState` has no version field.
- This is safe for data, because the full parse at `settings.ts:64` runs anyway.
- Nothing has shipped, so a version costs nothing to add now. Otherwise, record the choice in the note.

#### 6. [nit] Two E2E details
- **TOOL-1** checks the 20 pt band only for the left, right and bottom docks ([b3-toolbar.spec.ts:121-126](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/e2e/b3-toolbar.spec.ts#L121-L126)). The top dock is not checked.
- **The layout loops** (`:459`, `:488`) read `scrollWidth` right after `setViewportSize`.
  - They could miss overflow that appears only after a `ResizeObserver` callback or a React render.
  - Waiting two animation frames before the read closes that gap.

#### 7. [nit] `shapeAngleLock ?? true`
- [pen.ts:204](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L204) and [shape.ts:98](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/shape.ts#L98) default the angle lock to a literal `true`, because the snapshot field is optional ([types.ts:285](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L285)).
- Fix: make the field required, or use the named default.

#### 8. [nit] A test title and an untested cap
- **The R1e and R1f test title** ([tools.test.ts:1469](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L1469)) says the opposite corner stays anchored, but the test checks only the width and height (± 0.5).
  - Add the anchor check. Re-check 1's P2 shows the code is right.
- **The n18 test drives `drawHold` with `canSnap: () => false`.** The pens' own rule, `builder.sampleCount <= MAX_SAMPLES` (`pen.ts:226`, `highlighter.ts:140`), is untested.
  - With the pen's rule always true, `src/engine/tools` and `src/app/editor/tools` still pass.

#### 9. [nit] Edits from the integration merge that no ruling lists
- **`src/features/text/integration.test.ts` (+15 lines)** adds the B3 `EngineStrings` members. It is the same kind of edit as ruling 11's.
- **`src/app/editor/EditorScreen.integration.test.tsx` (one import line)** follows the ballpoint's move (B3-15).
- **`e2e/support/text.ts`** goes back to a pointer click.
  - This is the hand-over that B5's note asks for ([B5.md:67](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/notes/B5.md#L67)), also recorded in `B5-fix.md:78`.
  - W1 shows it works on WebKit.
- The coordinator should accept the first two explicitly.

### Verified correct

- **Ruling 1's code:**
  - The inactive path never sizes the canvas.
  - The release timer checks `destroyed` and skips a canvas that was never sized.
  - The active path cancels a pending release, and so does `destroy`.
  - A tool without `overlayActive` behaves as before, since absent means active (`overlay.ts:77`).
  - Hover end clears the canvas.
- **Other rulings:** 2, 3, 6, 7 and 9 to 13, as in the table.
- **The `activePenId` fix** in `ToolOptionsPopover.tsx` (`64d5967`): the popover now follows `snapshot.penType`. INK-1 passes on chromium-landscape and webkit-portrait.
- **No runtime import in the library entry:** `keys.ts` imports only a type, and the ink constants are not in the initial chunk.
- **`e2e/support/text.ts`** works on WebKit (W1).
- **Trial merge:** `git merge-tree --write-tree 16c9787 184e705` reports no conflicts.

### Unverified

- Real iPad and Apple Pencil behaviour: the hover ring, how long finding 1's pop-in lasts, and the overlay's memory.
- Why the WebKit loss of re-check 1's finding 1 is gone. The 20 of 20 gate shows the effect, not the mechanism.
- Machine load during the runs: a load average of 37 to 40 on 8 cores.

### For the coordinator

- **No finding blocks the merge.** Findings 1–3 fit one short follow-up on B3, or on the train after the merge: about four lines of code and one test line, plus three tests. Nits 4–9 can go with it.
- **Finding 1** needs a named one-line exception in `src/app/editor/EditorScreen.integration.test.tsx` (B1b's file).
- **Nit 9:** accept or reject the first two edits it lists.
- **Ticket 114 is B3's merge CI.**
  - A failure of `editor-core.spec.ts:7` needs a named cause backed by a solo re-run.
  - Each other known load flake needs one solo re-run.
- **Clean-up:** under the disk rule, I deleted none of my scratch outputs. Under `/home/kav1nraavii/.gemini/antigravity-cli/brain/f85dfcb7-1b11-485a-bf38-89de27da1116/scratch/`:
  - `head-16c9787` and `base-3a7b639` are registered git worktrees with hard-linked `node_modules` plus `dist` and `dist-e2e`. Remove them with `git worktree remove`.
  - `dist-e2e-probe-centre` is T3's build.

## Re-check 3 (2026-12-08)

RE-CHECK 3 VERDICT: FIX NEEDED

- **Commits re-checked:** `1bb9298` (code and tests) and `336e6d1` (the note's "Fix round 3" section) on `Kav-1n/b3-tools`, against the rulings in `docs/task-specs/reviews/B3-fix3.md` (integration `79c00f6`).
  - The fix diff `be5be6d..1bb9298` has 8 files, +239/−6. All of them are inside B3's allowed paths ([B3.md:35-55](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L35-L55)), except the line that ruling 1 names: [EditorScreen.integration.test.tsx:98](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.integration.test.tsx#L98). That line is the only change in the file.
  - Integration has no "Merge Kav1n/train-1" commit yet, so no integration merge was due (ruling 4: "after the integration merge if you make one").
- **Reviewer:** Antigravity claude-opus-5-5; the fixer was gemini-4-neon. Date: 2026-12-08.
- **Method:**
  - I read the rulings, the fix diff and the note's "Fix round 3" section ([B3.md:196-237](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/notes/B3.md#L196-L237)). Every line reference below is at `1bb9298`, or at `336e6d1` for the note.
  - Light checks ran on the clean head in b3-tools (see below).
  - 8 mutation runs, plus one check of the fix that I suggest for finding 1, all in b3-tools.
    - Each edit was applied on its own and run against the named tests. Each was then restored with `git restore`.
    - The TOOL-3 probe needed an e2e rebuild. I rebuilt `dist-e2e` from the clean head before the E2E runs.
  - No full CI and no CI ticket (B3-fix3, "Done means").
- **Counts:** blocker 0, major 0, minor 1, nit 4. **None of them blocks the merge.**

**Summary:**
- **Rulings 1 to 7 and 9 are met, and so is ruling 8's anchor check.**
  - The tests for rulings 1, 2 and 3 fail on the faults they guard against:
    - R1-guard: the guard is deleted;
    - R2-M1f: re-check 2's M1f;
    - R3-centre: the radial opens at the viewport centre (Received 462).
  - The anchor check fails when a corner drag resizes about the centre (R8-anchor).
- **Finding 1 (minor): ruling 8's cap tests pass when the snap rule ignores the cap.**
  - Both cap tests still pass with `canSnap: () => true` in the pen or the highlighter. That is re-check 2's n18 mutation, the one ruling 8 was written for.
  - One sample over the cap, `commit()` drops the shape on its own, because the raw stroke splits into two pieces. So the test's "does not snap" half holds whatever `canSnap` returns.
  - A four-line test change fixes it. F1 and F2 show it kills both mutations.
- **Bundle:** −4 B gz of initial JS against `16c9787`, within the +0.2 KB limit.
- All light checks and the three E2E runs pass.

### Light checks (clean head)

| Check | Result |
|---|---|
| `npm run typecheck` (4 projects) | Pass |
| `check-changed.sh -T -V`: Prettier and ESLint on the 56 files changed since `3a7b639` (tsc and Vitest ran on their own) | Pass |
| Vitest on `src/engine/tools`, `src/engine/overlay`, `src/app/editor` and `src/app/services/device`, `--maxWorkers=2` | 12 files and 110 tests passed (103 at `16c9787`) |
| `npm run build` and `check-bundle` | Initial JS 193.1 KB, editor chunk 87.9 KB, precache 5.20 MB: all pass |

### E2E (single spec, `dist-e2e` built from `336e6d1`)

| Spec | Project | Result |
|---|---|---|
| `b3-toolbar` | chromium-landscape | 7 passed |
| `b3-tools` | chromium-landscape | 5 passed |
| `b3-toolbar` | webkit-portrait | 7 passed |

### Bundle (`npm run build`, `check-bundle`)

| Metric | `16c9787` | `1bb9298` | Change |
|---|---|---|---|
| Initial JS (library entry), gz | 197,736 B (193.1 KB) | 197,732 B (193.1 KB) | −4 B |
| Editor chunk per `check-bundle`, gz | 89,982 B (87.9 KB) | 90,005 B (87.9 KB) | +23 B (budget 250 KB) |
| Precache, raw (225 files) | 5,447,637 B | 5,447,729 B | +92 B (budget 12 MB) |

- **The initial set at `1bb9298`:** `index` 176,453 B, `library` 17,819 B, `history` 2,082 B, `rolldown-runtime` 448 B and `trash` 930 B.
- **Against `3a7b639`,** the initial JS is still +990 B (+0.97 KB), within ruling 4's 2 KB limit.

### Probes (temporary edits, each restored)

"Killed" names the failing test. "Survived" means every test in the run still passed.

| # | Ruling | Mutation | Run | Result |
|---|---|---|---|---|
| R1-guard | 1 | Delete the early return at [toolbarItems.ts:104-106](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/toolbarItems.ts#L104-L106) | `src/app/editor` | **Killed** at `chromeBinding.test.tsx:110`: "expected [ 'back', 'more', 'pen', …(8) ] to deeply equal [ 'back', 'more' ]". 1 failed, 32 passed |
| R1-screen | 1 (extra) | Make [EditorScreen.tsx:183](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx#L183) always pass `mounted: true` | `src/app/editor` | **Survived:** 33 of 33 passed (nit 2) |
| R2-M1f | 2 | Make the real pen's `overlayActive` return `true` (`pen.ts:299`) | `tools.test.ts -t "ruling 2: real"` | **Killed:** the ballpoint row fails at `tools.test.ts:1822`, "expected 1 to be +0" (a width write on activation). The other three rows pass, as they should |
| R3-centre | 3 | Make `handleOpenFocusMenu` send the viewport centre ([EditorScreen.tsx:278](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx#L278)), then run `npm run build:e2e` | `b3-toolbar.spec.ts -g "TOOL-3"`, chromium-landscape | **Killed** at `b3-toolbar.spec.ts:395`: "Expected: <= 1, Received: 462" |
| R8-anchor | 8 | Make the corner branch of `adjustBoxInLocalFrame` (`drawHold.ts`) resize about the centre | `tools.test.ts -t "R1e & R1f"` | **Killed** at `tools.test.ts:1534`: "expected 10 to be less than or equal to 0.5" |
| R8-cap-pen | 8 | Make the pen's `canSnap` return `true` ([pen.ts:227](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L227)) | `tools.test.ts -t "ruling 8: "` | **Survived:** 2 passed (finding 1) |
| R8-cap-hl | 8 | Make the highlighter's `canSnap` return `true` ([highlighter.ts:140](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/highlighter.ts#L140)) | As above | **Survived:** 2 passed (finding 1) |
| R8-cap-lt | 8 (extra) | Use `<` instead of `<=` in the pen's rule | As above | **Killed** at `tools.test.ts:1889`: "expected undefined to be 1" |
| F0 to F2 | 8 (fix check) | Apply finding 1's suggested test change: on clean code (F0), with R8-cap-pen (F1) and with R8-cap-hl (F2) | As above | **F0:** 2 passed. **F1 and F2: killed.** The mutated tool's row fails at the new line (`:1894` in the patched file): "haptics at MAX_SAMPLES + 1: expected [ 'alignment' ] to deeply equal []". The patched file passes Prettier, ESLint and `npm run typecheck` |

**Tally:**
- 5 of the 8 mutations are killed.
- R8-cap-pen and R8-cap-hl are finding 1.
- R1-screen is nit 2.

### Rulings 1–9

| # | Evidence at `1bb9298` | Tests, mutations, probes | Verdict |
|---|---|---|---|
| 1 | The early return is back at [toolbarItems.ts:104-106](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/toolbarItems.ts#L104-L106), with `mounted = true` as the default (`:93`). `EditorScreen.tsx:183` passes `status?.mounted === true`. The named line, `EditorScreen.integration.test.tsx:98`, matches the ruling word for word | [chromeBinding.test.tsx:92-120](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/chromeBinding.test.tsx#L92-L120): with `mounted: false`, `toolbarItems` gives only `back` and `more`; with `mounted: true`, it gives the pen, highlighter, eraser, shapes and undo slots. Note line 224. R1-guard red; R1-screen green | **Met** (nit 2) |
| 2 | A table over the real ballpoint, highlighter, eraser and shape at [tools.test.ts:1752-1852](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L1752-L1852). For each tool: no width write on activation (`:1822`); `onHover(p)` sizes the canvas (200×100 at dpr 2); `onHover(null)` clears it once; the canvas is still sized at `OVERLAY_RELEASE_IDLE_MS − 1` (`:1841`) and released at the threshold | Note line 225. R2-M1f red | **Met** |
| 3 | [b3-toolbar.spec.ts:394-396](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/e2e/b3-toolbar.spec.ts#L394-L396) | Note line 226. R3-centre red | **Met** |
| 4 | Note lines 217-220: +0.97 KB at `16c9787` against `3a7b639`, and 193.1 KB and 87.9 KB at `1bb9298` | Bundle table | **Met** |
| 5 | Note lines 213-214. `tools.state` is parsed field by field with defaults. A breaking change takes a new key, such as `tools.state.v2`, and migrates from the old one | — | **Met** |
| 6 | The top band at [b3-toolbar.spec.ts:127-128](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/e2e/b3-toolbar.spec.ts#L127-L128); `'Top'` is in the dock loop at `:106`. Both layout loops wait two animation frames after `setViewportSize` (`:481-494` and `:514-526`) | E2E table | **Met** (nit 5) |
| 7 | `DEFAULT_TOOLS_STATE.shapeAngleLock` is used at [pen.ts:204-205](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L204-L205), [shape.ts:98](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/shape.ts#L98) and `ToolOptionsPopover.tsx:115`. The field stays optional ([types.ts:285](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L285)). The ruling allows that, because `src/engine/core/defaults.ts:53` builds a snapshot without the field, and that file is outside B3 | Typecheck; tools tests | **Met for `shapeAngleLock`** (nit 4) |
| 8 | The anchor check is at [tools.test.ts:1529-1535](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L1529-L1535). The cap table is at [tools.test.ts:1854-1892](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L1854-L1892) | R8-anchor and R8-cap-lt red. R8-cap-pen and R8-cap-hl green | **Anchor check met. Cap tests not met** (finding 1, nit 3) |
| 9 | Note line 210 | — | **Met** (no action) |

### Findings

#### 1. [minor] Ruling 8's cap tests pass when the snap rule ignores the cap
- **Where:**
  - **The tests:** [tools.test.ts:1854-1892](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L1854-L1892), "ruling 8: %s snaps at MAX_SAMPLES and does not snap at MAX_SAMPLES + 1".
  - **The rule:** `canSnap: () => builder.sampleCount <= MAX_SAMPLES` at [pen.ts:227](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L227) and [highlighter.ts:140](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/highlighter.ts#L140). `drawHold` reads it when the hold timer fires ([drawHold.ts:443](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L443)).
- **What is wrong:**
  - **What was asked:** ruling 8 asks for tests of "the pens' own snap rule", and "Done means" asks that they fail on the named mutation. That mutation is re-check 2's n18, the pen's rule always true (re-check 2's mutation table and nit 8).
  - **What happens:** both tests still pass with `canSnap: () => true` in the pen (R8-cap-pen) or in the highlighter (R8-cap-hl).
  - **Why:**
    - The test reads only the stored stroke after pointer up (`rig.storedStrokes()[0]?.shape?.kind`, `:1883`).
    - One sample over the cap, the raw stroke splits into two pieces. `commit()` then stores the raw pieces and drops the shape, whether or not the hold snapped ([pen.ts:133-142](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L133-L142), [highlighter.ts:84-93](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/highlighter.ts#L84-L93)).
    - So the "does not snap" half holds whatever `canSnap` returns.
  - **The note's evidence** (note line 227) is the `<` mutant, which the at-cap half catches (R8-cap-lt). Nothing shows the over-cap half failing.
  - **What `canSnap` guards:** without the cap, a stroke over 20,000 samples snaps during the hold, then goes back to raw ink on lift. Nothing is lost. During the hold:
    - the wet layer morphs into the shape;
    - the `alignment` haptic fires (F1 and F2 show it);
    - `holdShape` is emitted ([pen.ts:236-243](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L236-L243), [highlighter.ts:149-156](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/highlighter.ts#L149-L156)).
- **Merge:** this does not block. The gap is in a test only, the code is right, and strokes that long are rare.
- **Fix:** record the haptics once the hold delay has passed, before pointer up. F0 to F2 checked this change:

  ```ts
  // In the ruling 8 test, before runWithCount:
  let hapticsAtHold: string[] = [];
  // In runWithCount, right after rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50):
  hapticsAtHold = [...rig.haptics];
  // After the MAX_SAMPLES expect, then after the MAX_SAMPLES + 1 expect:
  expect(hapticsAtHold, 'haptics at MAX_SAMPLES').toEqual(['alignment']);
  expect(hapticsAtHold, 'haptics at MAX_SAMPLES + 1').toEqual([]);
  ```

  Then show R8-cap-pen and R8-cap-hl failing in the note.

#### 2. [nit] Ruling 1's unit test calls `toolbarItems` directly, so the screen's wiring is untested
- **Where:** [chromeBinding.test.tsx:92-120](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/chromeBinding.test.tsx#L92-L120) registers five actions and calls `toolbarItems(actions, { mounted })`. The screen passes `mounted: status?.mounted === true` at [EditorScreen.tsx:183](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx#L183).
- **What is wrong:**
  - If that line always passes `true` (R1-screen), all 33 tests in `src/app/editor` still pass, and re-check 2's pop-in is back.
  - The Stage B line (`EditorScreen.integration.test.tsx:98`) only waits for the Pen button, which would then be there at once.
  - The ruling's "all of them in one render" is checked as one function call.
- **Fix (optional):** the same file already renders `EditorScreen` with `mountEngine` mocked, and captures `EditorChrome`'s props ([chromeBinding.test.tsx:14-37](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/chromeBinding.test.tsx#L14-L37)).
  - Let the mocked status snapshot start with `mounted: false` and flip it through `subscribe`.
  - Expect only `back` and `more` in the captured `items` first, then the full set in the first render after the flip.

#### 3. [nit] The note shows no failure for ruling 8's anchor check or its over-cap half
- Note line 227 shows only the `<` mutant, which fails the at-cap half.
- "Done means" asks the note to show how ruling 8's tests fail. Add:
  - R8-anchor (red at `tools.test.ts:1534`);
  - after finding 1's fix, R8-cap-pen and R8-cap-hl.

#### 4. [nit] Ruling 7, read word for word: four literal `true`s remain in `pen.ts` and `shape.ts`
- Ruling 7 ends: "Either way, no literal `true` in `pen.ts` or `shape.ts`."
  - The `shapeAngleLock` fallbacks are gone.
  - `ctx.settings.hoverPreview?.() ?? true` remains at [pen.ts:299](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L299) and `:302`, and at [shape.ts:175](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/shape.ts#L175) and `:178`. It was already there at `16c9787`.
  - The same `hoverPreview` fallback is at `eraser.ts:144` and `:147`, and at `highlighter.ts:219` and `:222`.
  - `highlighterStraight ?? true` is at `highlighter.ts:129` and `ToolOptionsPopover.tsx:114`.
- The device default is `hoverPreview: booleanSpec(true)` ([keys.ts:137](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/services/device/keys.ts#L137)). The settings channel's `hoverPreview?()` is optional ([types.ts:338](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/types.ts#L338)).
- The coordinator should say whether ruling 7 covers these. If it does, either make `hoverPreview()` required on the channel, or add one named engine default for both flags.

#### 5. [nit] Two small details (optional)
- The two-frame wait is written out twice ([b3-toolbar.spec.ts:481-494](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/e2e/b3-toolbar.spec.ts#L481-L494) and `:514-526`). One helper would do.
- The restored guard lost its comment, which read "No stub tool buttons before the engine reports mounted (no pop-in; B1b Stage A ruling)". With the comment back, a later refactor is less likely to delete the guard again, as `383d7d2` did.

### Verified correct

- **Scope:** every changed file is inside B3's allowed paths, and the named exception is the ruled line and nothing else.
- **Rulings:** 1 to 6, 7 (for `shapeAngleLock`), 8 (the anchor check) and 9, as in the table.
- **The tests for rulings 1, 2 and 3 fail on the named faults,** as the note says (note lines 224-226).
  - The centre build fails ruling 3's test in my probe too.
  - My probe moved the point in `handleOpenFocusMenu`; the note used a `ToolsOverlay.tsx` mutant.
- **No integration merge was due:** integration `79c00f6` has no train-1 merge.
- **The tree is clean** after every probe, and `dist-e2e` is built from the clean head.

### Unverified

- Real iPad and Apple Pencil behaviour: the radial's position on a device, and the snap preview for very long strokes.
- Machine load during the runs: a load average of 34 to 45.

### For the coordinator

- **No finding blocks the merge.** If the head goes into merge train 2 as it is, finding 1 can follow as a test-only change.
- **Finding 1's fix is the four-line test change above.**
  - F0 to F2 show it passes on the head and fails on both mutations.
  - The patched file passes Prettier, ESLint and the typecheck.
  - Nits 2, 3 and 5 can go with it.
- **Nit 4:** say whether ruling 7 covers the `hoverPreview` and `highlighterStraight` fallbacks.
- **Clean-up:** I deleted none of my scratch outputs. Under `/home/kav1nraavii/.gemini/antigravity-cli/brain/f85dfcb7-1b11-485a-bf38-89de27da1116/scratch/`:
  - `head-16c9787` and `base-3a7b639` are registered git worktrees, with hard-linked `node_modules` plus `dist` and `dist-e2e`. Remove them with `git worktree remove`.
  - `dist-e2e-probe-centre` is re-check 2's T3 build.
  - This round's scripts and logs are the `rc3-*` files.

## Re-check 4 (2026-12-08)

RE-CHECK 4 VERDICT: PASS

- **Commits re-checked:** `b6d9272` (code and tests) and `91b5016` (the note's "Fix round 4" section) on `Kav-1n/b3-tools`, on top of `f66a0f3`, against the rulings in `docs/task-specs/reviews/B3-fix4.md` (integration `0ad19b4`).
  - The fix diff `f66a0f3..b6d9272` has 11 files, +112/−46.
  - All of them are inside B3's allowed paths ([B3.md:35-55](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/task-specs/B3.md#L35-L55)): `src/engine/tools/**`, `src/app/editor/tools/**`, `src/app/editor/toolbarItems.ts` and `e2e/b3-toolbar.spec.ts`. No exception was needed.
  - `src/engine/types.ts` is unchanged, and no integration merge was made, as the rulings ask.
- **Reviewer:** Antigravity claude-opus-5-5; the fixer was gemini-4-neon. Date: 2026-12-08.
- **Method:**
  - I read the rulings, the fix diff and the note's "Fix round 4" section ([B3.md:238-264](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/docs/notes/B3.md#L238-L264)). Every line reference below is at `b6d9272`, or at `91b5016` for the note.
  - Light checks ran on the clean head in b3-tools (see below).
  - 8 mutation runs, plus a check of the fix that I suggest for finding 1, all in b3-tools:
    - the 4 named mutations, 3 extras, and E1, a probe of ruling 2's test;
    - each edit was applied on its own and run against the named tests, then undone with `git restore`.
  - Then a clean `npm run build:e2e` and three single-spec runs on port 5881 with 2 workers.
  - No full CI and no CI ticket (B3-fix4, "Done means").
- **Counts:** blocker 0, major 0, minor 0, nit 1. **Nothing blocks the merge.**

**Summary:**
- **All five rulings are met.**
  - **Ruling 1:** the cap test now fails on R8-cap-pen and on R8-cap-hl, each in its own row, at `tools.test.ts:1898`.
  - **Ruling 2:** the new screen test fails on R1-screen at `chromeBinding.test.tsx:161`.
  - **Ruling 3:** the note shows R8-anchor failing next to the other three. My run of the named form fails at `tools.test.ts:1534`.
  - **Ruling 4:** no literal `true` default for either flag is left in the shipped code of `src/engine/tools` or in `ToolOptionsPopover.tsx`. Both named values are `true`, so behaviour is unchanged.
  - **Ruling 5:** one helper serves both layout loops, and the guard's comment is back word for word.
- **Finding 1 (nit): ruling 2's test reads only the last render before the flip.**
  - The screen renders three times before the flip, and the first render comes before the engine exists.
  - If the screen treated an unknown status as mounted (E1), that first render would show every tool, and the test would still pass.
  - A five-line test change fixes it. F0 to F2 check it.
- **Bundle:** initial JS is 197,731 B gz, −1 B against `1bb9298`, within the +0.2 KB limit.
- All light checks and the three E2E runs pass.

### Light checks (clean head)

| Check | Result |
|---|---|
| `npm run typecheck` (4 projects) | Pass |
| `check-changed.sh -T -V`: Prettier and ESLint on the 14 files changed since `be5be6d` (tsc and Vitest ran on their own) | Pass |
| Vitest on `src/engine/tools`, `src/engine/overlay`, `src/app/editor` and `src/app/services/device`, `--maxWorkers=2` | 12 files and 111 tests passed (110 at `1bb9298`; the new one is ruling 2's) |
| `npm run build` and `check-bundle` | Initial JS 193.1 KB, editor chunk 87.9 KB, precache 5.20 MB: all pass |

### E2E (single spec, `dist-e2e` built from `91b5016`)

| Spec | Project | Result |
|---|---|---|
| `b3-toolbar` | chromium-landscape | 7 passed (53.1 s) |
| `b3-tools` | chromium-landscape | 5 passed (21.6 s) |
| `b3-toolbar` | webkit-portrait | 7 passed (2.1 min) |

The JSON reports show no retry and no flaky test.

### Bundle (`npm run build`, `check-bundle`)

| Metric | `1bb9298` | `b6d9272` | Change |
|---|---|---|---|
| Initial JS (library entry), gz | 197,732 B (193.1 KB) | 197,731 B (193.1 KB) | −1 B (limit +0.2 KB) |
| Editor chunk per `check-bundle`, gz | 90,005 B (87.9 KB) | 90,004 B (87.9 KB) | −1 B (budget 250 KB) |
| Precache, raw (225 files) | 5,447,729 B | 5,447,769 B | +40 B (budget 12 MB) |

- **The initial set at `b6d9272`:** `index` 176,454 B, `library` 17,819 B, `history` 2,080 B, `rolldown-runtime` 448 B and `trash` 930 B.
- **Against `3a7b639`,** the initial JS is +989 B (+0.97 KB), within B3-fix3 ruling 4's 2 KB limit.

### Probes (temporary edits, each restored)

"Killed" names the failing test. "Survived" means every test in the run still passed.

| # | Ruling | Mutation | Run | Result |
|---|---|---|---|---|
| R8-cap-pen | 1 (named) | Make the pen's `canSnap` return `true` ([pen.ts:227](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L227)) | `tools.test.ts -t "ruling 8: "` | **Killed:** the ballpoint row fails at `tools.test.ts:1898`, "expected [ 'alignment' ] to deeply equal []". The highlighter row passes |
| R8-cap-hl | 1 (named) | Make the highlighter's `canSnap` return `true` ([highlighter.ts:142](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/highlighter.ts#L142)) | As above | **Killed:** the highlighter row fails at `:1898` with the same message. The ballpoint row passes |
| R1-screen | 2 (named) | Make [EditorScreen.tsx:183](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx#L183) always pass `mounted: true` | `src/app/editor` | **Killed** at `chromeBinding.test.tsx:161`: "expected [ 'back', 'more', 'undo', …(8) ] to deeply equal [ 'back', 'more' ]". 1 failed, 33 passed |
| R8-anchor | 3 (named) | Make the corner branch of `adjustBoxInLocalFrame` resize about the centre ([drawHold.ts:249-259](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L249-L259)) | `tools.test.ts -t "R1e & R1f"` | **Killed** at `tools.test.ts:1534`: "expected 10 to be less than or equal to 0.5" |
| R1-guard | 2 (extra) | Delete the early return at [toolbarItems.ts:105-107](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/toolbarItems.ts#L105-L107) | `src/app/editor` | **Killed:** B3-fix3 ruling 1's test fails at `chromeBinding.test.tsx:124` and the new test at `:161`. 2 failed, 32 passed |
| R8-cap-lt-hl | 1 (extra) | Use `<` instead of `<=` in the highlighter's rule | `tools.test.ts -t "ruling 8: "` | **Killed:** the highlighter row fails at `:1893`, "expected undefined to be 1" |
| R8-no-haptic | 1 (extra) | Delete the pen's `alignment` haptic ([pen.ts:241](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/pen.ts#L241)) | As above | **Killed:** the ballpoint row fails at `:1894`, "expected [] to deeply equal [ 'alignment' ]" |
| E1 | 2 (extra) | Make `EditorScreen.tsx:183` pass `status?.mounted !== false`, so an unknown status counts as mounted | `chromeBinding.test.tsx` | **Survived:** 3 of 3 passed (finding 1). A render log shows all 11 items in the first render, before the engine exists |
| F0 to F2 | 2 (fix check) | Apply finding 1's suggested test change: on clean code (F0), with E1 (F1) and with R1-screen (F2) | As above | **F0:** 3 passed. **F1 and F2: killed** in the new loop (`:163` in the patched file). The patched file passes Prettier, ESLint and `npm run typecheck` |

**Tally:**
- 7 of the 8 mutations are killed, including all four named ones.
- E1 is finding 1.
- The render log on clean code (P0) shows three renders with only `back` and `more` before the flip. The first render after it has all 11 items: `back`, `more`, `undo`, `preset1` to `preset4`, `pen`, `highlighter`, `eraser` and `shapes`.

### Rulings 1–5

| # | Evidence at `b6d9272` | Tests, mutations, probes | Verdict |
|---|---|---|---|
| 1 | `runWithCount` copies `rig.haptics` once the hold delay has passed, before pointer up ([tools.test.ts:1883-1885](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L1883-L1885)). It expects `['alignment']` at `MAX_SAMPLES` (`:1894`) and `[]` at `MAX_SAMPLES + 1` (`:1898`), next to the shape checks (`:1893` and `:1897`) | Note lines 244 and 251-252. R8-cap-pen, R8-cap-hl, R8-cap-lt-hl and R8-no-haptic red | **Met** |
| 2 | [chromeBinding.test.tsx:136-177](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/chromeBinding.test.tsx#L136-L177). The mocked status starts with `mounted: false` (`:137`), and `subscribe` keeps the listeners (`:30-35`). The flip runs in `act` (`:164-167`). Before it, the last captured render has only `back` and `more` (`:160-161`). The first render after it has the pen, highlighter, eraser, shapes and undo slots (`:169-176`) | Note lines 245 and 253. R1-screen and R1-guard red. E1 green | **Met** (finding 1) |
| 3 | Note line 254 shows R8-anchor failing at the opposite-corner check, with its message, next to lines 251-253 | My run of the named form is red at `tools.test.ts:1534`, with the same message | **Met** |
| 4 | `DEFAULT_TOOLS_STATE.highlighterStraight` at [highlighter.ts:130-131](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/highlighter.ts#L130-L131) and [ToolOptionsPopover.tsx:114-115](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/ui/ToolOptionsPopover.tsx#L114-L115). `DEFAULT_HOVER_PREVIEW = true` sits next to `DEFAULT_TOOLS_STATE` ([toolsState.ts:72-73](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/toolsState.ts#L72-L73)) and is re-exported at `prefs.ts:14` and `:37`. `overlayActive` and `renderOverlay` use it in `pen.ts:299-303`, `shape.ts:175-178`, `eraser.ts:144-147` and `highlighter.ts:221-224`. `hoverPreview?()` stays optional, and `types.ts` is unchanged | A grep finds no literal `true` fallback for either flag in shipped code. Typecheck and the tools tests pass | **Met** |
| 5 | `waitTwoFrames(page)` at [b3-toolbar.spec.ts:56-70](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/e2e/b3-toolbar.spec.ts#L56-L70), used at `:497` and `:517`; no inline copy is left. The comment is back at [toolbarItems.ts:104](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/toolbarItems.ts#L104), word for word | E2E table | **Met** |

### Findings

#### 1. [nit] Ruling 2's test reads only the last render before the flip
- **Where:** [chromeBinding.test.tsx:160-161](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/tools/chromeBinding.test.tsx#L160-L161) reads `capturedProps.at(-1)`.
- **What is wrong:**
  - The screen renders three times before the flip (render log, P0). The first time, there is no engine yet: `editor` starts as `null` ([EditorScreen.tsx:40](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/app/editor/EditorScreen.tsx#L40)), so `status` is `undefined` (`:173`).
  - If `:183` treated an unknown status as mounted (`status?.mounted !== false`, E1), the first render would show all 11 items before the engine exists. That is the pop-in the guard's comment forbids.
  - The next two renders drop back to `back` and `more`, so the test still passes.
  - The ruling asks for "only `back` and `more` in the captured `items` first". The test checks the last render before the flip, not all of them.
- **Merge:** this does not block. The code is right (`=== true`), and the named mutation, R1-screen, fails the test.
- **Fix (optional):** check every render before the flip. F0 to F2 checked this change:

  ```ts
  // Replaces chromeBinding.test.tsx:160-161:
  expect(capturedProps.length).toBeGreaterThan(0);
  for (const props of capturedProps) {
    const items = props.items as readonly { slot: string }[] | undefined;
    expect(items?.map((i) => i.slot)).toEqual(['back', 'more']);
  }
  ```

  - The after-flip check could also use `toEqual` on the full list. Today it checks 5 of the 9 tool slots with `toContain`, and `preset1` to `preset4` are not checked.
- **Suggested KNOWN_ISSUES entry:** "B3 test gap (nit): the B3-fix4 ruling 2 test in `chromeBinding.test.tsx` checks only the last render before mount, so a screen that treats an unknown engine status as mounted would show the tools before the engine exists and still pass; check every render before the flip (B3-review, re-check 4, finding 1)."

### Not counted

- **The test rig's `opts.hoverPreview ?? true`** ([tools.test.ts:189](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/tools.test.ts#L189)) is the one literal `true` left for these flags in `src/engine/tools`.
  - It stands in for the device setting (`keys.ts`, `hoverPreview: booleanSpec(true)`), not for the engine fallback, so I read ruling 4 as met.
  - It needs no KNOWN_ISSUES entry.
- **The note's R8-anchor is a different edit with the same effect.**
  - It keeps the old centre in the rectangle case: `[cx, cy]` instead of `[next.cx, next.cy]` ([drawHold.ts:333](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/drawHold.ts#L333)). So the box resizes about its centre.
  - My edit of the corner branch fails at the same line, with the same message.

### Verified correct

- **Scope:** every changed file is inside B3's allowed paths. No exception was used, `types.ts` is unchanged, and no integration merge was made.
- **Rulings 1 to 5**, as in the table. Each named mutation fails the test the note names, with the message it shows (note lines 251-254).
- **Behaviour is unchanged:** both named values are `true` ([toolsState.ts:73](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3-tools/src/engine/tools/toolsState.ts#L73) and `:81`). The only changes in the tools are the `??` fallbacks and their imports.
- **Bundle:** nothing new entered the initial chunk (−1 B).
- **The note's numbers match mine:** 111 tests; 193.1 KB, 87.9 KB and 5.20 MB; 7 passed for `b3-toolbar` on chromium-landscape.
- **The tree is clean** after every probe, and `dist-e2e` is built from the clean head.

### Unverified

- Real iPad and Apple Pencil behaviour: hover preview with a real Pencil hovering, and the snap feedback on very long strokes.
- Machine load during the runs: a load average of 30 to 49.

### For the coordinator

- **PASS: nothing blocks the merge.** `91b5016` (code at `b6d9272`) can go into the next merge train. This commit adds only this section.
- **Finding 1 goes to `docs/KNOWN_ISSUES.md`,** with the entry above.
  - The suggested change is the five-line test edit above.
  - F0 to F2 show it passes on the head and fails on E1 and R1-screen.
  - The patched file passes Prettier, ESLint and the typecheck.
- **Clean-up:** I deleted none of my scratch outputs. Under `/home/kav1nraavii/.gemini/antigravity-cli/brain/f85dfcb7-1b11-485a-bf38-89de27da1116/scratch/`:
  - `head-16c9787` and `base-3a7b639` are registered git worktrees, with hard-linked `node_modules` plus `dist` and `dist-e2e`. Remove them with `git worktree remove`.
  - `dist-e2e-probe-centre` is re-check 2's T3 build.
  - The scripts and logs are the `rc3-*` and `rc4-*` files.
