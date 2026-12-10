# C4 review: alignment guides while moving a selection

- **Task:** C4-review (Orca `task_d4dedc08c55a`). Reviewer: Opus (other model family than the Neon builder).
  Date: 2026-12-10.
- **Branch:** `Kav-1n/c4-align-guides`, head `d4a4988a`, base `d75cc221` (train 13 with C8, HF8, HF4e and the
  C4/C3/C6 regions commit). Range reviewed: `d75cc221..d4a4988a` (33 files).
- **Contract:** `/tmp/coordmsg/train12/brief-C4.md`, `docs/task-specs/C4.md` (rulings 1-14), builder note
  `docs/notes/C4.md`.
- **Merge-tree:** `git merge-tree --write-tree Kav-1n/train-13 d4a4988a` (train 13 head `e0c3ef22`, merge base
  `d75cc221`): exit 0, clean, tree `000d78538aacaaeb6a0c216816fc2a1fce488920`.
- **Line numbers** are at the head `d4a4988a` unless noted.

## Verdict: FIX NEEDED (0 blocker, 3 major, 4 minor, 3 nit)

The feature is well built: the off switch is fully off, Shift and Option suspend as ruled, C8's duplicate lands at the
snapped delta, guides clear on every exit path, the Settings row, copy, V1 baselines, shots and owner sheet are right,
and every new test fails on the base. Three things block a PASS: a plain tap on a selection (or on a handle) now moves
or resizes it by up to the snap threshold and adds an Undo step (1); every pointerdown on a selection spends 60-125 ms
recomputing stroke bounds the stroke index already caches (2); and the editor chunk grows by +3.9 KB gz against
ruling 11's +1.5 KB gz cap (3).

## Findings

### 1. Major: a tap (or sub-slop jitter) on a selection or a handle commits a snapped move or resize

- **Where:** `src/engine/selection/transform.ts:380-401` (`onPointerUp` runs `computeStep(q)` whether or not the
  pointer `moved`, and commits whenever the matrix is not identity); `:371-379` (`onPointerMove` publishes guides, and
  can fire the haptic, before `PAN_SLOP_PT`); `computeStep` `:290-369` snaps from the very first event.
- **Why it matters:** `claims.ts:42-53` sends every pen or mouse down and every one-finger touch inside the selection
  box or on a handle to `startTransformClaim`. On the base (`d75cc221`, `transform.ts` `onPointerUp`) a tap gives
  `dragMatrix(handle, bounds, start, start)` = identity, so nothing is written. With C4, `snapBoxMove`,
  `snapBoxEdgeResize` and `snapBoxCornerResize` snap the untouched box to any line within the threshold (5 pt at
  zoom 1, up to 12 pt when zoomed out), so a tap silently moves or resizes content and adds a history entry. This breaks
  check 1 ("snapping moves only what the user drags") and AGENTS.md's UI/UX and reliability priorities.
- **Proof (temporary probe tests in a `/tmp` copy of `selection.test.ts`, removed afterwards):** item
  `{x 247, y 377, w 100, h 40}` on a 600 x 800 page (its centre 3 pt off the page centre):
  `startTransformClaim(..., 'move', ptr(297, 397))` then `onPointerUp(ptr(297, 397))` with no move: the frame became
  `{x 250, y 380}` and was committed. A tap on the `se` handle of `{x 100, y 100, w 197, h 100}`: committed
  `w 200, h 101.52`. A 0.5 pt jitter (below the slop) published guides at x 300 and y 400.
- **Fix:** in `computeStep`, return the raw step with `guides: []` while `!moved` (before the move, edge and corner
  branches), so taps and sub-slop jitter behave exactly as on the base; the duplicate path already returns when
  `!moved`. B5's grips already gate on `DRAG_SLOP_PX` (`handles.ts:262`) and commit only when active (`:277`).
  Add tests: a down and up at one point on a selection 3 pt off the page centre leaves the bytes and frame unchanged,
  adds no history entry and publishes no guide and no haptic; the same for a corner-handle tap; a move below
  `PAN_SLOP_PT` publishes no guides.

### 2. Major: the pointerdown candidate search costs 60-125 ms on a dense page

- **Where:** `src/engine/selection/guides.ts:207-224` (`collectSnapCandidates` calls `strokeBounds(stroke)` at `:221`
  for every stroke `strokesInRect` returns within 240 pt), run synchronously on every pointerdown on a selection or
  handle (`transform.ts:226-238`) and on every B5 grip pointerdown (`handles.ts:236-246`), taps included.
- **Measured (a `/tmp` test on `guides.bench.ts`'s own 3,000-stroke fixture, phases timed separately, medians of 15
  runs, this server under load):** 2,000 strokes within the radius: total 61.9 ms, of which `strokeBounds` 54.9 ms,
  `strokesInRect` 0.25 ms, `mergeStrokeClusters` 1.4 ms. The same layout with 60-sample strokes (real handwriting has
  dozens of samples per stroke): total 125.9 ms, `strokeBounds` 120.7 ms. `strokeBounds` runs `strokeSpine`
  (`src/ink/hit.ts:17-31`), so its cost grows with the sample count. The bench header cites the PRD §7.1 4 ms
  per-pointer-event budget; the pointerdown blows it by 15-30x, and the first frames of every drag on a dense page
  stall. C4.md:80 attributes the 77 ms mean to "Vitest SSR module-runner getter overhead"; the profile shows it is the
  bounds work.
- **Fix:** the stroke index already caches each stroke's exact bounds (`src/engine/spatial/strokeIndex.ts:107-112`,
  `IndexedStroke.bounds`). Add an optional `HitTestApi.strokeBounds?(pageId, strokeId): Rect | null`
  (`src/engine/types.ts:261`) backed by `views.get(id)?.index.get(strokeId)?.bounds` in
  `src/engine/core/engine.ts:349-359`, use it in `collectSnapCandidates`, and keep `strokeBounds` only as the fallback
  when the method is absent (fixtures). Both files are already in C4's scope. Extend `guides.bench.ts` to supply cached
  bounds and assert collect p99 well under the budget (for example < 8 ms), and correct the note's attribution. With
  finding 1 fixed, the search could also move to the first move past the slop so taps never pay it.

### 3. Major: editor chunk +3.9 KB gz against ruling 11's +1.5 KB gz cap

- **Where:** `node scripts/bundle-report.ts --base d75cc221`: editor chunk 244,458 -> 248,374 B gz (238.7 -> 242.6 KB,
  **+3,916 B**). Ruling 11 (spec :277, :190; brief :103-104) caps it at +1.5 KB gz; C4.md:100 and :128 call the cap
  an "estimate". The library entry is fine: 200,234 -> 200,351 B (+0.11 KB, cap 0.2).
- **Composition (estimated gz per module):** `guides.ts` +1,582 (new); `transform.ts` +367; `state.ts` +305;
  `handles.ts` +276; `TransformOverlay.tsx` +185; unmapped glue +320; `touchDetails.ts` +184 and `scribbleFilter.ts`
  +186 with no source change: `src/features/text/handles.ts:2-10` imports values from the `@/engine` barrel, which
  splits the base's engine chunk into `engine-*.js` plus a two-module `touchDetails-*.js` and adds wrapper cost; the
  rest (`engine.ts`, `config.ts`, `deviceSettingsAdapter.ts`) under +40 each.
- **What is reachable (measured on `/tmp` copies of head, same report):** deep import `@/engine/selection/guides` in
  `handles.ts`: 248,188 B (+3.73 KB; a separate 2.7 KB guides chunk appears). No engine value import in `handles.ts`
  (snap helpers injected through the ctx): 247,575 B (**+3.12 KB**; the chunk split goes away). That plus trims (the
  engine margin copy returns only `{ active, baseWidthPt }`, drop the `page.stroke`/`decodeStroke` fallback at
  `guides.ts:214-219` since `HitTestApi.stroke` is required, compact `sameGuides`, render the guide `<line>` list
  once in `TransformOverlay.tsx`): 247,399 B (**+2.94 KB**).
- **Fix:** (a) stop importing values from `@/engine` in `handles.ts`: give B5 an optional snap service on its ctx,
  for example `ctx.selection.beginSnap?(pageId, startBox, excludeItemIds)` returning `{ snap(frame, kind, mods),
  end() }`, which also keeps the threshold, guide publishing and haptic in one place; (b) the trims above; (c) share
  one best-line search between `snapBoxMove`, `snapBoxEdgeResize` and `snapBoxCornerResize` (`guides.ts:313-431`).
  Even all of this lands near +2.6-2.9 KB, so the coordinator must either raise the cap for C4 or cut scope (for
  example defer resize snapping or the B5 path). Train headroom: 238.7 + 3.9 (C4) + 3.0 (C3 cap) + 4.0 (C6 cap) =
  249.6 KB of the 250.0 KB ceiling (planned 247.2); with (a) and (b) about 248.6.

### 4. Minor: the B5 off switch has no test

- **Where:** `src/features/text/handles.ts:184` and `:237` (`o.ctx.device?.smartGuides` gates). Mutant M5 (both gates
  ignored) passes every unit test (94/94 across guides, selection, TransformOverlay, handles and integration tests),
  and the E2E turns the switch off only for a lasso drag.
- **Fix:** a `handles.test.ts` case with `device: { smartGuides: false }` that drags the move grip past the slop near
  a candidate line and asserts the raw (unsnapped) committed frame, no `setExternalGuides` call with guides, and no
  candidate search at pointerdown (`hit.strokesInRect` and `items` not called).

### 5. Minor: two snapshot computes and up to two emits per pointermove while snapped

- **Where:** `transform.ts:377-378` calls `ctrl.setGuides(pageId, step.guides)` and then `publish()`;
  `state.ts:332-364` (`applyGuides`) publishes whenever guides are present (an equal set still replaces the array and
  runs `compute()`), and `setPreview` (`state.ts:438-441`) publishes again. `compute()` (`state.ts:160-284`) decodes
  every selected stroke, so a snapped drag of a large selection does that work twice per move (base: once), and a
  guide change emits twice (first with the old preview).
- **Fix:** carry the guides with the preview in one publish (for example `setPreview(preview, guides?)`, with
  `applyGuides` storing without publishing when a preview publish follows), and skip the publish when the incoming
  guides equal the current ones; B5's `setExternalGuides` keeps its own publish.

### 6. Minor: the haptic point is a guide midpoint, not the snapped point

- **Where:** `state.ts:350-359`: with one guide it passes `(at, (from + to) / 2)`; page guides span the whole page
  (`guides.ts:177-188`, `:306-307`), so a page-centre snap reports the page centre wherever the selection is. The
  brief (:45-47) asks for "the snapped point" in page pt.
- **Fix:** let the callers pass the snapped pointer point (`q.at` plus the snap delta in `transform.ts`, the snapped
  grip point in `handles.ts`) as an optional argument of `setGuides`/`setExternalGuides`, use it for the haptic, and
  assert it in the existing haptic test.

### 7. Minor: a rotated B5 box's grip move snaps its unrotated frame

- **Where:** `src/features/text/handles.ts:190-199` snaps `{ x, y, w, h }` of the raw frame and ignores `rot`;
  `:237` collects candidates for a move at any rotation. For `rot !== 0` the edge guides sit on the unrotated frame's
  edges, not on the visible box, so the box does not land where its guide shows (check 1). Found by reading the code.
- **Fix:** for `start.rot !== 0`, snap the rotated frame's axis-aligned bounds and apply the delta to `x`/`y` (or
  snap only the centre lines), and add a test with `rot = Math.PI / 6`.

### 8. Nit: the E2E never checks that the selection lands on its guide

- **Where:** `e2e/c4-align-guides.spec.ts:188-194`: the comment says the lift lands "at A's x and C's y", but
  `snappedBounds` is only compared with later drags (`:214`, `:237`).
- **Fix:** assert `snappedBounds.x` equals A's left and `snappedBounds.y` C's top (within 0.5 pt), or compare with the
  page coordinate of the mid-drag `line[data-guide-axis]`.

### 9. Nit: dead export

- **Where:** `EMPTY_SNAP_CANDIDATES` (`src/engine/selection/guides.ts:88-91`, re-exported at
  `src/engine/index.ts:13`) is used nowhere.
- **Fix:** drop it.

### 10. Nit: C4.md evidence and wording

- **Where:** the fail-first section (`docs/notes/C4.md:63-66`) shows only `guides.test.ts` and
  `SettingsRows.test.tsx`; `:100` and `:128` call ruling 11's cap an "estimate"; `:80` misattributes the bench cost
  (finding 2).
- **Fix:** list every new test's fail-first result (I re-ran them all on `d75cc221`; see below), call the cap a cap
  and put the ruling request in Open issues.

## Checks 1-13

1. **Snapping moves only what is dragged: fails on taps (finding 1), otherwise holds.** Candidates exclude the
   selection (`transform.ts:234-235`), deleted items (`guides.ts:198`) and template lines (only strokes, items and
   the page lines of spec item 93); strokes come from `inflate(startBox, 240)`, items page-wide as the spec's body
   says. Overlay, stored bytes and C8's duplicate use one `computeStep` result. Threshold probes: zoom 0.5, offset
   9 pt snaps (threshold 10); zoom 1, 9 pt no and 4.9 pt yes; zoom 4, 1.5 pt no and 1.2 pt yes (1.25); zoom 0.25,
   11.9 pt yes and 12.5 pt no (clamp 12). Self-move and deleted-item probes: no guides. One Undo restores the start
   (selection and integration tests). A rotated B5 box is the exception noted in finding 7.
2. **Off is fully off: holds.** `smartGuides === false` gives `candidates = null` (no `collectSnapCandidates`),
   `computeStep` returns raw with `guides: []`, `applyGuides` returns early, so no guide and no haptic
   (`transform.ts:226-238`, `:302`; `handles.ts:184`, `:237`). The key is per device (`keys.ts:406-407`, default
   true), read at drag start. Row `c4-row-smart-guides` follows tap4Focus, last in the Canvas & pen card
   (`SettingsRows.tsx:510-518`), resets in `resetGestureDefaults` (`settingsRows.ts:64-76`); the doc comment
   (`SettingsRows.tsx:361-362`) and UI text no longer call the card synced. The B5 off path is untested (finding 4).
3. **Input kinds and modifiers: hold.** Pen, finger and mouse share the claim path (`claims.ts:24-59`); the E2E
   drags with the pen and a finger. Shift suspends moves, Option corners and edges (`transform.ts:305`,
   `handles.ts:187`); the duplicate keeps guides unless Shift is held and commits `step.dx/dy` with the original as a
   candidate (`:236`, `:386-396`). Keyboard nudges and B5 Arrow moves (`handles.ts:308-318`) never snap. Ruling 14:
   moves unclamped; corners keep the uniform scale and snap on the smaller-delta axis (`guides.ts:373-431`); edges
   snap the moving side (`:341-370`); rotation keeps B3s's 0/90/180/270 snapping and gets no candidates; a rotated
   B5 box gets no width-pill snap (`handles.ts:201`, `:237`); a mixed selection snaps its union box.
4. **Guide clearing and drawing: holds.** `cleanup()` clears on up, cancel, Escape (`setActiveCancel`) and a system
   touch cancel (`transform.ts:267-280`, `:403-405`); `api.clear()` resets guides (`state.ts:369-375`); B5 clears on
   up, cancel and destroy (`handles.ts:275`, `:285`, `:351`). `TransformOverlay` draws guides before its null return
   with `guidesPageId ?? pageId` and the B3 `.guide` class (dark and high contrast in its module CSS); its
   `boundaries.test.ts` is unchanged and passes. Light, dark and high-contrast shots look right.
5. **Code facts: hold, except the haptic point (finding 6).** One `computeStep` feeds the preview matrix, the commit
   and the duplicate delta; `selectionSnapPt` has its Source line and sits in `config.test.ts`'s ranged list and
   title; `SelectionEnv.device`/`haptic`, `SelectionApi.setExternalGuides`, the handles ctx additions and the new
   snapshot fields are optional; `core/defaults.ts` is untouched; `EMPTY`, the full snapshot and `same()` carry
   guides (an equal set does not emit, mutant M2 is caught); the haptic is a no-op without `env.haptic`; the margin
   copy uses `baseWidthPt` and `guidesMargin.test.ts` covers every preset, both orientations, margin on and off and
   both sides of the 0.5 pt tolerance; `'C4'` is in `FILLED_OWNER_BLOCKS`.
6. **Cost: per-move cost is fine, pointerdown is not (finding 2).** Clusters (8 pt), the 48-box cap and nearest-first
   order are as ruled. Bench: see Commands.
7. **Tests: hold, with one gap (finding 4).** The spec's tests (without property test 3) and the brief's extras are
   present; every new test fails on `d75cc221`; my mutants M1-M4 are caught, M5 survives. Seams: the only edits to
   existing tests are `device: { smartGuides: false }` in `selection.test.ts`'s `makeOptionEnv` and one inline
   `device.set` in `e2e/c2b-text-canvas.spec.ts:882-893`, both listed in C4.md; all other test changes are additions.
8. **Scope: holds.** All 33 files are in the brief's Edit only list or the note; `src/test/services.ts` adds
   `'selection.smartGuides'` in two `// region C4` blocks right after `// endregion B7` and `// endregion B13` as
   ruled; the C3 and C6 blocks and HF8's hint are untouched and C4 code keeps a line away from them.
9. **Copy: holds.** "Alignment guides" and "Snap selections to nearby content and the page's margins and center while
   dragging" sit in `en.ts`'s C4 block under `// src:` lines, with the two `ia.md` §8 rows after
   `settings.tap4FocusSub`. No other UI string changed.
10. **V1: holds.** Only `settings-gestures-{light,dark}-webkit-landscape.png` changed; both show the new row with its
    sub line, switch on.
11. **Shots: hold.** `.shots/C4/` has the guides shots in light, dark and high contrast (64-73 KB) and the 320 pt at
    200 % Settings shots (151-155 KB). The sheet has 2 pairs (1180 x 820 at 2x, 68-264 KB) and a valid
    `sheet.json` (title "Alignment guides"); it rendered with exit 0 and its captions match the pictures (a drag with
    guides; the Settings card with the new row). The befores show the base behaviour (the same drag with no guides; the
    card ending at the 4-finger tap row); `sheet.json` names no `before_source`, so I judged that from the pictures.
12. **Bundle and merge: fails the editor cap (finding 3).** The library entry is within its cap; `check:bundle`
    (hard ceilings) passes; the merge into train 13 is clean.
13. **C4.md: complete apart from finding 10.** Name map, decisions, Seams, bench, bundle report, gate stages, shots,
    open issues, H1 row and owner retest steps are there.

## Commands run (results)

All in `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/c4-align-guides` at `d4a4988a` unless noted, after
`. scripts/env.sh`, Vitest at most 2 workers, Playwright 2 workers, long runs under `nice -n 10`.

| Command | Result |
|---|---|
| `check-changed.sh -b d75cc221` | Prettier, ESLint (cache), `tsc` on 4 projects pass; `vitest related` 76 files: only the known `noLiterals` failure |
| `npx vitest run --maxWorkers=2 src/engine/{selection,input,core} src/features/text src/ui/strings src/app/keyboard src/app/editor/{selection,deviceSettingsAdapter.test.ts} src/app/services/device` | 48/49 files, 899/900 tests; the one failure is the known `noLiterals` (`installHint.module.css`) |
| `npx vitest run src/ui/strings/noLiterals.test.ts src/design scripts/tokens.test.ts --maxWorkers=2` | 18/19; the same known failure only |
| `npm run tokens:check` | 320/320 pass |
| `npm run typecheck` | all 4 projects pass |
| `npm run lint` | exit 0 (`eslint . --max-warnings 0`) |
| `npx vitest bench --run src/engine/selection/guides.bench.ts --project "node*"` | collect mean 69.98 ms, p99 106.23 ms; `snapBoxMove` mean 0.0005 ms, p99 0.0009 ms; `snapBoxCornerResize` mean 0.0004 ms, p99 0.0008 ms. The note's 77.30 / 123.93, 0.0003 / 0.0005 and 0.0004 / 0.0008 ms tell the same story |
| `npm run build`, `npm run check:bundle` | both exit 0; library 195.7 <= 200.0 KB, editor 242.6 <= 250.0 KB, precache 10.03 <= 12.00 MB: all PASS |
| `node scripts/bundle-report.ts --base d75cc221` | library 195.5 -> 195.7 KB (+0.11), editor 238.7 -> 242.6 KB (+3.9, cap 1.5) |
| Same report on `/tmp` copies (finding 3) | deep import 248,188 B; no barrel import 247,575 B; plus trims 247,399 B |
| `npm run build:e2e`, then Playwright (`E2E_PORT=5935`, `--workers=2`) | `c4-align-guides` 1/1 on chromium-landscape, webkit-landscape and webkit-portrait; `b13/settings` 9/9 on all three; `b3s-selection` 6/6, `b3s-anatomy` 3/3, `b5-text` 12/12, `c8-tool-lock` 8/8 on chromium-landscape and webkit-landscape; all passed on the first run |
| Fail-first: the head's new tests run on a `/tmp` copy of `d75cc221` | all fail: SettingsRows 1, TransformOverlay 1, deviceSettingsAdapter 1, config 2, selection 3, handles 1, integration 1, device 2; `guides.test.ts` and `guidesMargin.test.ts` fail on the missing module |
| Mutants on a `/tmp` copy (guides, selection, TransformOverlay, handles, integration tests; baseline 94/94) | M1 threshold not divided by zoom: caught; M2 `same()` ignores guides: caught; M3 switch ignored in `transform.ts`: caught (4 tests); M4 Shift not suspending: caught; M5 switch ignored in `handles.ts`: **survives** (finding 4) |
| Probes in a `/tmp` copy of `selection.test.ts` | tap and handle-tap commits (finding 1); zoom thresholds and self/deleted exclusion as in check 1 |
| Phase profile of `collectSnapCandidates` on the bench fixture (`/tmp` test) | 2-sample strokes 61.9 ms (bounds 54.9); 60-sample strokes 125.9 ms (bounds 120.7) |
| `git merge-tree --write-tree Kav-1n/train-13 d4a4988a` | exit 0, tree `000d78538aacaaeb6a0c216816fc2a1fce488920` |
| `node $M/make_sheet.mjs .shots/C4/sheet/sheet.json /tmp/C4-sheet.jpg` | exit 0, 1600 x 5558, viewed, then deleted |

## Retest after the fix round

1. A tap, and a jitter under the slop, on a selection 1-4 pt off a candidate line, and on each handle: no change, no
   Undo step, no guide; then a real drag still snaps.
2. Collect on the 3,000-stroke bench fixture with cached bounds: p99 well under 8 ms.
3. Bundle report against the cap the coordinator rules.
4. B5 with the switch off: no guides, no snap, no candidate search.
