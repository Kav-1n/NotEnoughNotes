# HF3 — Shape snap only for real shapes, a tip pulse, and steady pressure at the lift (hotfix)

Date: 2026-12-09 (UTC). Branch `Kav-1n/ipad-hotfix-3` (base `68f6943` = live release `4c226b7` + HF2 test fix `32be880`).
Worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/hf3`, port 5946. Built by Opus; Neon reviews.

## Outcome

Kavin's "the ink changes when I lift" is fixed at its cause. The draw-and-hold snap now replaces a stroke only when the
recognised shape is clearly bigger than handwriting, measured on screen, so letters, digits and capitals at every
handwriting size and zoom stay as written, also after a pause inside a letter. Lines, boxes, circles, triangles and the
ellipse around a word, drawn on purpose, still snap. On the web, where there are no haptics, a snap shows one small
lavender ring at the Pencil tip that grows and fades in 280 ms. A pen lift that reports pressure 0 no longer thins the
end of a stroke whose pressure is measured (option D).

- Nothing changed in the recogniser (`recognizeShape`, `SHAPE_CONFIG`), the Shapes tool, `snap.delayMs`,
  `snapDriftPt`, `snapMorphMs`, pens, pressure curves, smoothing, outlines or any copy. No `INK_ALGORITHM_VERSION`
  bump; the freeze and golden suites pass unchanged.
- The HF3 corpus: on the base, 3,572 of 3,792 held handwriting runs snapped; on this branch, none do, and every
  deliberate shape in the corpus still snaps.
- Checks at `121fa3d`, one queued run (ticket 150, 20:17–20:33 UTC): Prettier, ESLint (0 warnings) and the four
  TypeScript projects pass; Vitest 388 files, 4,946 passed and 2 expected fails; Playwright 90 of 90 passed
  (chromium-landscape, webkit-landscape and webkit-portrait 30 each, none flaky or skipped) over the HF3 spec, every
  spec with holds, onboarding and the Settings test pad. Details under "Specs with holds" below.
- The tip pulse needs Kavin's OK on its look from the shots (`.shots/HF3/pulse-all-1to1.png`) before it ships.

## 1. Snap gate on the hold path

`src/engine/tools/holdGate.ts` (new, pure) holds `HOLD_SNAP_GATE` (frozen) and `holdSnapAllowed(fit, points, zoom,
mode)`. `src/engine/tools/drawHold.ts` calls it in the hold timer right after `isValidShape(fit)`, before the builder
is finished, so a refused fit leaves the stroke exactly as it was (no morph, no haptic, no `holdShape` event, no
history step). Pen and highlighter pass `screenScale: () => ctx.camera.zoom()`; it is read when the timer fires.

Sizes are on-screen CSS px = page pt × zoom (about 0.19 mm per px on a 264 ppi iPad). Handwriting size belongs to the
hand, so a letter drawn at 18 px on screen is the same letter at zoom 0.5 or 2.5.

| Constant | Value | Rule | Why this number |
|---|---|---|---|
| `lineMinPx` | 64 | A line fit must be at least this long. | The tallest single letter stroke in the corpus is a capital or ascender at 2 × the largest x-height (26 px): 52 px, about 55 px with a 20° slant. 64 clears it by 16 % and stays under the 80 px of the shortest deliberate line. |
| `polylineMaxSegments` | 3 | An open polyline with more segments never snaps on hold. | W, M, w, z, s, cursive loops and scribbles have 4 or more corners. |
| `polylineMinSegmentPx` | 64 | Every segment of a snapped polyline is at least this long. | The line floor, so no letter part counts: N (52 px uprights, 63 px diagonal), Z (36 px bars), V and A (about 55 px strokes), L (52 + 32 px) stay; an L-corner or arrow with long arms snaps. |
| `closedMinLongPx` | 60 | Closed shapes (triangle, rectangle, polygon, ellipse): long side of the smallest enclosing rectangle. | A capital O or D is 52 px tall; a 70 px circle or square must snap. |
| `closedMinShortPx` | 34 | ... and its short side. | Above the largest x-height (26 px), so a loop of word height does not snap; below the 50 px of a box or ellipse around a word (100 × 50, 120 × 50), which still snap. |
| `straightMinChordRatio` | 0.9 | Highlighter straight mode: chord / path length. | ShortStraw's line test uses 0.95 on a smoothed path; the raw path carries hand jitter. A held circle (about 0.1), zigzag (about 0.6) and check mark (about 0.8) fail it. |
| `straightPathStepPx` | 4 | Path length counts only moves of at least 4 px. | The hold's own drift (under `snapDriftPt`) and sub-pixel tremor are not path. |
| `straightMaxDeviationPx` / `straightMaxDeviationRatio` | 4 / 0.06 | Largest distance of a raw point from the chord: at most max(4 px, 6 % of the chord). | 0.06 is the recogniser's own `lineDeviation`; 4 px lets a 120 px stroke with 0.5 px jitter pass. |

- Closed extent: rectangles and ellipses from their parameters (ellipse = 2 × radii); triangles and polygons by the
  minimum-area enclosing rectangle over their vertices (exact for convex vertices, a safe bound otherwise).
- The highlighter always fits a first-to-last line (`straightLine`, `src/ink/shapes/index.ts:874`), so its gate looks
  at the raw stroke (`nearlyStraight`) as well as the fit length.
- The pen gates lines by the fit length only: a hand-drawn line that bends a little still snaps, as before.

### Corpus and its decisions

`src/test/ink/handwritingCorpus.ts` is the generator from part (c) of the O1 investigation model script
(`/home/kav1nraavii/.gemini/antigravity-cli/brain/d4b39bf1-080e-441f-a295-8f5722781a55/scratch/dotted/o1.test.ts`,
lines 461-542), copied with its source named, plus digits 1, 4, 7 and capitals A, D, L, M, N, O, V, W, Z as single
strokes, the deliberate shapes and the highlighter cases. `src/engine/tools/holdSnapCorpus.test.ts` runs the real
`createDrawHold` with the real recogniser on a fake clock.

- Every handwriting case runs at zooms 0.5, 1, 1.79 and 2.5, at on-screen x-heights 12, 18 and 26 px (capitals and
  ascenders twice that), clean and with 0.1 and 0.2 px tremor, held at the end and in the middle: 3,792 runs.
- The table (c) underline is 40 units = 5 x-heights: 60, 90 and 130 px at x-heights 12, 18 and 26. At 12 px (60 px)
  it never snaps; at 18 and 26 px (90 and 130 px) it is a deliberate line by size and the test asserts that it snaps.
- "Hold in the middle" is applied to the never-snap cases; the still-snap cases hold at the end (a shape is finished
  when the hand rests).
- Tremor amplitude is in on-screen px.
- Corpus holds last 1,000 ms: with tremor, the 4 pt drift anchor can reset once early in a hold, so the 450 ms timer
  can start late; 1 s makes every case fire.

## 2. Tip pulse when a shape snaps

- `src/engine/overlay/tipPulse.ts` (new): `createTipPulse({ host, clock, reducedMotion })` appends one absolutely
  positioned `div.nen-tip-pulse` to the engine's screen-space `.overlay`, centred on the tip
  (`translate(-50%, -50%)`), with `aria-hidden="true"` and `pointer-events: none`. It is removed when its animation
  finishes (Web Animations API); where WAAPI is missing (jsdom) a clock timer removes a static ring after the same
  time. The resting style is opacity 0, so a late removal (hidden tab) never leaves a visible ring.
- `src/engine/core/engine.ts`: the tool context's `haptic(kind, at, pageId?)` still calls
  `bridge.triggerCanvasHaptic(kind, at)`; when `kind` is `'alignment'`, a page is given and `bridge.caps.haptics` is
  false, it also shows the pulse at `toSnappedViewport(pageId, at)` (the same page-to-screen mapping as the overlay).
  The engine destroys the pulse with itself. Pen and highlighter snap callbacks pass `p.pageId` and the last raw
  point; nothing else passes a page, so other alignment haptics are unchanged.
- Look (`TIP_PULSE`): 280 ms; diameter 16 → 52 CSS px (about 3 → 10 mm, so it clears the Pencil's 9 mm barrel);
  ring 2.5 px (5 device px) in `var(--border-accent)` = `#9373D1` in the light theme, `#BCA5F2` in the dark theme.
  The curve (`TIP_PULSE.curve`, keyframes joined linearly, linear timing) grows fast and then slows (34 px at 70 ms,
  44 px at 140 ms, 49.5 px at 210 ms) and keeps full strength (0.95) while the ring grows out from under the nib,
  then fades (0.76 at 140 ms, 0.40 at 210 ms, 0 at 280 ms). My first version eased the whole effect with
  `cubic-bezier(0.2, 0.7, 0.3, 1)`: the shots showed it at 0.12 opacity by the time it was 49 px across, so most of
  the visible pulse was hidden under the Pencil; I changed the curve and re-took the shots. A 1 px hairline
  `rgba(25, 24, 32, 0.32)` inside and outside the ring keeps the light lavender visible on white and cream paper
  (`#BCA5F2` on white is about 2.2:1 alone); on dark paper the lavender carries the contrast (`#9373D1` on `#222129`
  about 4.2:1, `#BCA5F2` about 7.6:1).
- Never ink: the ring is a DOM element in the overlay, not a canvas draw, so it is not in tiles, exports, thumbnails or
  the undo history and causes no tile render (the real-engine test compares canvas calls, strokes and history with a
  haptics platform, where no ring shows).
- Reduced motion (`ctx.camera.reducedMotion` or `prefers-reduced-motion`): a ring of fixed 36 px that only fades
  (`TIP_PULSE.reducedCurve`: in to 0.95 by 56 ms, held to 154 ms, out by 280 ms). I chose an opacity-only cue over
  none because on the web the ring is the only
  sign that a snap replaced the stroke, and an opacity change is not motion (WCAG 2.3.3 is about motion animation;
  Apple's Reduce Motion guidance replaces movement with dissolves). This needs the ADR-0006 §9 line below.

## 3. Steady pressure at the lift (option D)

- `src/engine/tools/pen.ts`: `steadyLiftReadings(readings, pointerType, source, lastPressure)` (exported, pure).
  In `onPointerUp`, for a pen stroke whose pressure source is `'measured'`, a lift reading with pressure 0 (or a
  non-finite pressure) takes the last measured pressure above 0 (`PenContact.lastPressure`, tracked as readings are
  pushed on down and move). Readings are copied, never changed in place.
- Unchanged by construction: touch and mouse, a pen without pressure (`'simulated'`, USB-C Pencil), a stroke whose
  source is still `'pending'` at the lift (the probe decides on the raw readings, and counts a `buttons 0` reading
  as measured, as before), and every reading before the lift. A two-reading stroke (down 0.5, lift 0) is stored as
  measured `[0.5, 0.5]`.
- Input level only: the builder, stabiliser, outline and codec are untouched, so the freeze and golden tests are
  bit-identical and there is no algorithm version bump.
- Table (a) of the O1 investigation, re-run on a head copy with the investigation's probe (pixels that change between
  wet and committed at the stroke end, 5 timings each): Ballpoint stabiliser 0, pen: 152 px before, 0 after, the
  committed outline bit-equal to the wet one in all 5 timings. Fountain stabiliser 0: 0 → 0. Ballpoint stabiliser 10:
  566 → 638, 208 → 217, 431 → 477, 32 → 22, 60 → 53; this residue is the stabiliser catching up on the lift sample's
  time step (investigation item 2, out of scope here); with D the tail keeps its width, so the changed-pixel counts
  move both ways. Ballpoint stabiliser 0, touch: unchanged (110 / 0 / 109 / 7 / 70).

## Proposed ADR amendments (for the coordinator; I did not edit the ADRs)

**ADR-0002 §7, Shapes** — after "Triggered by hold-still ≥ 450 ms with < 4 pt drift at the end of a stroke
(ADR-0006) or by the Shape tool.", add:

> Amended 2026-12-09 (HF3): on the hold path a recognised fit replaces the stroke only when it is clearly bigger than
> handwriting, measured on screen (page pt × camera zoom, CSS px): lines ≥ 64 px; open polylines with at most 3
> segments, each ≥ 64 px; closed shapes (triangle, rectangle, polygon, ellipse) with a smallest enclosing rectangle of
> at least 60 × 34 px. The highlighter straightens only a raw stroke that is already nearly straight (chord ≥ 0.9 ×
> path, every point within max(4 px, 6 % of the chord) of the chord) and ≥ 64 px long. Constants in
> `engine/tools/holdGate.ts` (`HOLD_SNAP_GATE`). The Shape tool is not gated.

**ADR-0002 §7, Pressure quirks** — add:

> Amended 2026-12-09 (HF3, option D): when a pen stroke's pressure is measured, a lift reading (`pointerup`) with
> pressure 0 takes the last measured pressure, so the committed end matches the wet ink. Touch, mouse, simulated and
> still-pending strokes keep their readings.

**ADR-0006 §4, Draw-and-hold** — replace "If a shape is recognised, the stroke morphs" with "If a shape is recognised
and passes the size gate (ADR-0002 §7), the stroke morphs", and after "If nothing is recognised, nothing happens." add
"Letters and words never snap; a stroke whose fit is too small stays as drawn."

**ADR-0006 §4, Haptics** — replace "on the web, a 120 ms opacity pulse at the point." with:

> where `capabilities.haptics` is false (the web), an `'alignment'` haptic from a draw-and-hold snap shows a lavender
> ring at the tip in the screen-space overlay (`engine/overlay/tipPulse.ts`): 16 → 52 px, 280 ms, `--border-accent`
> with a hairline, `aria-hidden`, `pointer-events: none`, removed when done; under reduced motion a fixed 36 px ring
> that only fades. It is never ink, history or a tile render.

**ADR-0006 §8, `PlatformBridge`** — on `triggerCanvasHaptic(...): void; // web: no-op`, add the note:

> The bridge method stays a no-op on the web; the engine shows the visual tip pulse itself when `caps.haptics` is
> false (HF3). `point` is in page pt (unchanged; the native shell must convert it to view coordinates).

**ADR-0006 §9, Accessibility** — after "Reduced motion: no momentum, springs, morphs or fades (instant).", add:

> Exception (HF3): the web tip pulse keeps a fixed size and only fades in and out, because it is the only sign of a
> snap without haptics and an opacity change is not motion.

## Files changed

| File | Change |
|---|---|
| `src/engine/tools/holdGate.ts` | New: `HOLD_SNAP_GATE`, `holdSnapAllowed`, `closedExtent`, `strokeStraightness`, `nearlyStraight`. |
| `src/engine/tools/drawHold.ts` | `screenScale` option; the gate after `isValidShape` in the hold timer. |
| `src/engine/tools/pen.ts` | `screenScale`; `steadyLiftReadings` and `lastPressure` (option D); the snap haptic passes the page. |
| `src/engine/tools/highlighter.ts` | `screenScale`; the snap haptic passes the page. |
| `src/engine/types.ts` | `ToolContext.haptic(kind, at, pageId?)`. |
| `src/engine/overlay/tipPulse.ts` | New: the tip pulse. |
| `src/engine/core/engine.ts` | Creates and destroys the pulse; shows it from `haptic` when the platform has no haptics. |
| `src/test/ink/handwritingCorpus.ts` | New: the corpus generator (source named in its header). |
| `src/engine/tools/holdSnapCorpus.test.ts` | New: the acceptance corpus. |
| `src/engine/tools/holdGate.test.ts` | New: gate unit tests. |
| `src/engine/overlay/tipPulse.test.ts` | New: pulse helper tests. |
| `src/engine/tools/tools.test.ts` | Rig: `zoom` option and `hapticCalls`; HF3 describe (13 tests). |
| `src/engine/tools/engineIntegration.test.ts` | `mountRealEngine(bridgeOptions)`, `canvasCalls()`; HF3 real-engine pulse describe (4 tests). |
| `e2e/hf3-hold-snap.spec.ts` | New: HF3-1/2/3. |
| `e2e/b3x-ink-extras.spec.ts` | HF2 snap guard on the wet-equals-committed test (R1). |

No dependency, font, icon or asset was added.

Commits on `68f6943`, in order: `3633aff` fix(engine): snap on draw-and-hold only shapes bigger than handwriting;
`1b65f44` fix(ink): keep the measured pressure when the pen lifts (option D); `23d5825` feat(engine): lavender tip
pulse when a shape snaps without haptics; `5c5bbb0` test(engine): HF3 tool tests for the hold gate, the lift pressure
and the Shapes tool (it needs the `haptic` page argument from the pulse commit); `121fa3d` test(e2e): HF3 hold-snap
spec and the HF2 snap guard in b3x; then this note.

## Tests and fail-first proofs

Fail-first runs used a copy of the base (`git archive 68f6943` in `/tmp/hf3-base`, node_modules hard-linked) with the
new tests copied in. Logs: `/home/kav1nraavii/.gemini/antigravity-cli/brain/4f0b62af-a50f-483a-a330-35ccc452032e/scratch/hf3/`.

| Suite | Head | Base 68f6943 |
|---|---|---|
| `holdSnapCorpus.test.ts` (78) | 78 pass | 59 fail, 19 pass; 3,572 of 3,792 handwriting runs snapped. The 19 that pass are the still-snap cases, which snap on the base too. |
| `holdGate.test.ts` (9) | 9 pass | fails to import (`holdGate.ts` is new) |
| `tipPulse.test.ts` (6) | 6 pass | fails to import (`tipPulse.ts` is new) |
| `tools.test.ts` HF3 describe (13) | 13 pass | 8 fail, 5 pass. The 5 are invariance checks that must pass on both: Shapes tool on small shapes, Shapes tool on the shape corpus at zooms 0.5 and 2.5, the touch stroke, the simulated stroke. |
| `engineIntegration.test.ts` HF3 describe (4) | 4 pass (3 runs in a row) | 4 fail (no ring; on the base a held handwriting-size stroke snaps) |
| `e2e/hf3-hold-snap.spec.ts` (3) | 3/3 on chromium-landscape, webkit-landscape and webkit-portrait (queued run; also direct runs on the two landscape projects) | chromium-landscape 3/3 fail at the expected asserts: "l (ascender) at x-height 18 px, held at the end: no holdShape event" expected 0, got 1; "line 200 px at 30°: one pulse" length 0 |

What they cover:

- **Never snaps** (pen, shape mode, and highlighter, straight mode): every table (c) stroke, digits 1, 4, 7 and
  capitals A, D, L, M, N, O, V, W, Z, at x-heights 12, 18 and 26 px, zooms 0.5 / 1 / 1.79 / 2.5, clean and with
  0.1 and 0.2 px tremor, held at the end and in the middle.
- **Still snaps** (held at the end, every zoom, clean and with tremor): lines of 80, 120 and 160 px at 0°, 5°, 30°,
  45° and 90°; a 100 × 50 rectangle; a 70 × 70 square; a 70 px circle; a 120 × 50 ellipse; a triangle with 80 px
  sides; the underline at 90 and 130 px; a highlighter stroke of 120 px with 0.5 px jitter.
- **Highlighter never snaps:** a held circle, a zigzag scribble, a check mark, a stroke under the line floor.
- **Shapes tool unchanged:** for 28 items of the existing shape corpus (`shapeCorpus(7, 2)`, all 14 categories) at
  full size and at 0.15 × (handwriting size, far below the gate floors), at zooms 0.5 and 2.5, the stored shape kind
  (and, except for angle-locked lines, its parameters) equals what `recognizeShape` + `shapeSamples` make of the same
  samples; no haptic, no `holdShape`. The Shapes tool does not import the gate.
- **Option D:** the helper (last pressure reused for 0 and NaN; touch, mouse, simulated, pending and no-pressure-yet
  untouched; inputs not mutated); a measured stroke keeps 0.6 at its end with the lift at the last position and
  0.5 pt further; a two-reading stroke stores `[0.5, 0.5]` as measured; a pending stroke keeps its zeros; a touch
  stroke is stored exactly as the builder makes of its raw readings; a stroke without pressure stays simulated.
- **Pulse helper:** position (centre at the point), one element per show, `aria-hidden`, `pointer-events: none`,
  removal after the duration (timer fallback) and on destroy, reduced-motion fixed size, non-finite points ignored.
- **Real engine:** a held 200 px line shows exactly one ring at the tip in the overlay, removed after 280 ms; the
  ring adds no ink, canvas work or undo step compared with a run on a platform with haptics (no ring there); no ring
  for a held handwriting-size stroke; engine destroy removes a ring still showing.
- **E2E** (`e2e/hf3-hold-snap.spec.ts`, chromium-landscape, webkit-landscape, webkit-portrait): HF3-1 draws 20
  single-stroke glyphs at x-heights 18 and 26 px held past the delay at the end, and 4 held in the middle: each adds
  one stroke, no `holdShape` event, no pulse; then one undo per stroke empties the page (a snapped stroke would need
  two). HF3-2: a 200 px line at 30°, a 140 × 80 box and a 100 px circle each snap with exactly one pulse, centred
  within 2 px of the tip, removed within 600 ms, `aria-hidden`, `pointer-events: none`, none left over; the
  highlighter straightens a 120 px stroke with 0.5 px jitter (with a pulse) and leaves a held 70 px circle, a zigzag,
  a check mark and a 56 px stroke as drawn. HF3-3 pinches to a second zoom (ratio > 1.2, settled, recorded as an
  annotation) and repeats glyphs, line, box, circle and the highlighter cases.

## Changed existing tests

- No existing test needed its input sizes changed: every existing hold-snap test already drew shapes above the floors
  (SHP-1 in `e2e/b3-shapes.spec.ts`: a 160 px line, 120 × 80 rectangle, 110 px circle, 86 px triangle;
  `e2e/b3-ink.spec.ts:238`: a 260 px straight highlighter hold; the unit tests in `tools.test.ts` and
  `pencil.test.ts`).
- `src/engine/tools/tools.test.ts`: the rig gained a `zoom` option and a `hapticCalls` record (kind, point, page);
  existing tests are unchanged.
- `src/engine/tools/engineIntegration.test.ts`: `mountRealEngine` takes fake-bridge options and returns
  `canvasCalls()`; existing tests are unchanged.
- `e2e/b3x-ink-extras.spec.ts` R1 (lines 315-368, wet equals committed): the HF2 snap guard, copied from
  `e2e/hf2-ink-sharpness.spec.ts:119/130` (`gestureSnapshot`, `disablePenSnap`): the test turns the pen snap off and
  asserts the gesture counter did not move, because a stall of 450 ms or more under load could fire a snap and make
  wet differ from committed. A direct chromium-landscape run of that test (`-g INK-1`) passed (6.8 s); the queued run
  covers all three projects.

## Specs with holds or `holdShape`, and the queued run

Specs that hold the pen or read `holdShape`: `e2e/hf3-hold-snap.spec.ts`, `e2e/b3-shapes.spec.ts`,
`e2e/b3-ink.spec.ts`, `e2e/b3x-ink-extras.spec.ts`, `e2e/hf2-ink-sharpness.spec.ts`, `e2e/b13/onboarding.spec.ts`
(Exercise 4: circle of radius 0.28 × the zone's short side, 550 ms hold), `e2e/b13/settings.spec.ts` (test pad).
`e2e/gestures-touch.spec.ts` and `e2e/gestures-hud.spec.ts` use touch long-presses, not the pen snap. Unit files that
reference `holdShape`: `src/app/keyboard/testPad.test.ts`, `src/app/settings/SettingsScreen.test.tsx`,
`src/engine/gestures/pencil.test.ts`, `src/engine/tools/tools.test.ts`, `src/test/fixturePen.ts`.

Queued run on `121fa3d`: ticket 150 in the shared queue, waited 20:12–20:17 UTC, finished 20:33 UTC (21 min in all);
log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/hf3-20261209-201221.log`. Command:

```sh
/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5946 -r /home/kav1nraavii/orca/workspaces/NotEnoughNotes/hf3 \
  -c 'timeout 1500 sh -c "npm run format:check && npm run lint && npm run typecheck && npx vitest run --maxWorkers=2"; u=$?;
      timeout 2700 sh -c "npm run build:e2e && npx playwright test e2e/hf3-hold-snap.spec.ts e2e/b3-shapes.spec.ts e2e/b3-ink.spec.ts e2e/b3x-ink-extras.spec.ts e2e/hf2-ink-sharpness.spec.ts e2e/b13/onboarding.spec.ts e2e/b13/settings.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2 --reporter=list"; e=$?;
      echo "HF3 queued run: unit gate exit $u, e2e exit $e"; [ "$u" -eq 0 ] && [ "$e" -eq 0 ]'
```

| Step | Result |
|---|---|
| `format:check`, `lint` (`--max-warnings 0`), `typecheck` (4 projects) | pass |
| Vitest, whole suite, 2 workers | 388 files; 4,946 passed, 2 expected fail (4,948); 273 s |
| Playwright, 90 tests, 2 workers, 6.2 min | chromium-landscape 30/30, webkit-landscape 30/30, webkit-portrait 30/30; 0 failed, 0 flaky, 0 skipped |

Per spec, on each of the three projects: `hf3-hold-snap` 3, `b3-shapes` 2, `b3-ink` 5, `b3x-ink-extras` 5,
`hf2-ink-sharpness` 2, `b13/onboarding` 5, `b13/settings` 8. The full `npm run ci` (every spec on all 8 projects) was
not run here; it is left for the pre-release gate.

## Shots (`.shots/HF3/`, WebKit landscape, DPR 2)

Taken with a throwaway spec (not committed) against `npm run build:e2e` output of a head copy, and of a `68f6943` copy
for the base shot. All are PNG under 200 KB and git-ignored. I opened every one; what each shows:

| File | What it shows |
|---|---|
| `pulse-all-1to1.png` | Contact sheet of the six rows below: 80 × 80 CSS px around the tip at device pixels 1:1, frames at 0, 70, 140, 210 and 280 ms, each labelled with the ring's measured diameter and opacity. The frames are exact: the ring's own animation is paused and set to each time (`Animation.currentTime`). |
| `pulse-all-4x.png` | The same frames as 4× nearest-neighbour crops of the 32 × 32 CSS px up and to the right of the tip (a quarter of the ring; the stroke end shows in the bottom-left corner). Clean anti-aliased ring, the hairline on both sides, no seams. |
| `pulse-light-theme-white-paper-{1to1,4x}.png` | `#9373D1` ring with its grey hairline: clear at 0 ms (16 px round the nib), 70 ms (34 px, 0.95) and 140 ms (44 px, 0.76); fainter but visible at 210 ms (49 px, 0.40); gone at 280 ms, leaving only the stroke. |
| `pulse-light-theme-ivory-paper-{1to1,4x}.png` | The same on cream paper, equally clear; the hairline separates the ring from the paper and its rule line. |
| `pulse-light-theme-slate-paper-{1to1,4x}.png` | `#9373D1` on `#222129`: clear from 0 to 140 ms, dim at 210 ms; the dark hairline vanishes on dark paper, as intended. |
| `pulse-dark-theme-white-paper-{1to1,4x}.png` | The light `#BCA5F2` ring on white, carried by the hairline: visible from 0 to 140 ms, faint at 210 ms. The weakest pair (dark theme with white paper), still readable while the ring grows. |
| `pulse-dark-theme-slate-paper-{1to1,4x}.png` | `#BCA5F2` on `#222129`: the most visible pair at every frame up to 210 ms. |
| `pulse-light-theme-white-paper-reduced-motion-{1to1,4x}.png` | Reduced motion: a fixed 36 px ring; nothing at 0 ms (fading in), full at 70 and 140 ms (0.95), 0.53 at 210 ms, gone at 280 ms. No growth. |
| `handwriting-held-base.png` / `handwriting-held-head.png` | 520 × 520 CSS px of a ruled page: l, o, v, w, z, s, 4, D, N, O as single strokes at x-heights 18 and 26 px, each held 700 ms at the end, then l, o, w, O at 26 px held in the middle. Base: 23 of 24 snapped (`.txt`): the l's ruled dead straight, each s turned into an angular polyline, each D into a trapezoid, and the middle-held o and w cut at the pause and replaced by a small D-like polygon and a V (the rest of each letter is lost). Head: 0 of 24 snapped; every letter as written (slanted l, round s and D, whole o and w). Glyphs that are already straight segments (v, w, z, N, 4) look alike in both. |
| `deliberate-shapes-head.png` | 520 × 360 CSS px; 7 `holdShape` events of 7 expected (`.txt`): a 200 px line at 30°, a 140 × 80 box, a 100 px circle, a triangle with 80 px sides, a 70 × 70 square and a 120 × 50 ellipse round the word "wow" (written at a 14 px x-height without a hold, still as written) all became clean shapes; the highlighter's 120 px stroke with 0.5 px jitter became a straight band; the highlighter's held 70 px circle stayed as drawn. |

Kavin approves the pulse look from `pulse-all-1to1.png` (real size) and `pulse-all-4x.png` before it ships. The shot
spec is kept for re-takes at
`/home/kav1nraavii/.gemini/antigravity-cli/brain/4f0b62af-a50f-483a-a330-35ccc452032e/scratch/hf3/hf3-shots.spec.ts`
(copy it into `e2e/` of a built copy; `HF3_SHOTS_DIR` sets the output folder, `HF3_BUILD_LABEL` is `head` or `base`).

## Onboarding Exercise 4 and the Settings test pad

- Exercise 4 (`WelcomeOverlay.tsx`, zone `welcomeLayout.ts:45`): the e2e draws a circle of radius 0.28 × the zone's
  short side, well above 60 px in both orientations, and it still snaps; `e2e/b13/onboarding.spec.ts` is in the queued
  run. A user who draws a small circle (under about 60 px across, 11 mm) now sees nothing happen.
- Settings test pad (`GestureTestPad.tsx`): it routes through the same pen tools, so the same gate applies; its
  existing tests draw shapes above the floors; `e2e/b13/settings.spec.ts` is in the queued run.

## Proposed copy (not edited)

- `onboarding.ex4Title` (`src/ui/strings/en.ts:261`): "Draw a rough circle and pause briefly" now invites any size,
  and a small circle no longer snaps. Proposed: **"Draw a big circle and pause briefly"**.
- `onboarding.ex4Hint` (en.ts:262-263): "Hold your tip still for half a second to snap clean lines, rectangles, and
  circles — or use the Shapes tool." Still true; optional: "...to snap clean lines, rectangles, and circles drawn
  bigger than your writing — or use the Shapes tool."
- `toolOptions.highlighterStraight` (`src/ui/strings/editor.ts:67`) "Hold to snap straight line",
  `toolOptions.shapeHoldSnap` (en.ts:456) "Hold to snap with any pen" and `shortcuts.pencilHoldAction`
  (editor.ts:697) "Snap to a shape or straight line": still accurate; no change proposed.

## Open issues and follow-ups

1. `bridge.triggerCanvasHaptic` receives page pt (unchanged). A native shell would want view coordinates; convert in
   the shell or pass both when the native shell is built.
2. `INPUT_CONFIG.webHapticPulseMs` (120) was already unused before HF3 and stays unused; the pulse has its own
   `TIP_PULSE.durationMs`. Remove or point it at the pulse in a later cleanup.
3. Stabiliser > 0: the committed end still differs a little from the wet ink because the stabiliser catches up on the
   lift sample's time step (O1 investigation item 2). Out of scope here.
4. The ring is drawn with `--border-accent`; if the theme tokens change, the pulse follows them.
5. A user who relied on snapping small shapes by holding (for example a small checkbox) now needs the Shapes tool,
   which still fits any size. Watch for feedback; the floors are constants in one file.

## Copy round (2026-12-09)

Kavin approved both items on 2026-12-09 at 21:11 UTC, through Elilarasi: "pulse OK, the ring stays as shown" and
"title and hint OK". This round puts the approved Exercise 4 copy in the app. HF3 ships in the first hotfix release
after HF2 (branch `Kav-1n/release-hf4`); HF4a follows in a later one.

### What changed

- **Exercises card** (`src/ui/strings/en.ts:261-263`), word for word, em dash included:
  - `onboarding.ex4Title`: "Draw a big circle and pause briefly"
  - `onboarding.ex4Hint`: "Hold your tip still for half a second to snap clean lines, rectangles, and circles drawn
    bigger than your writing — or use the Shapes tool."
- **Seeded Welcome note: keeps the v1 text** (coordinator's decision, option B). `welcomeContent.ts` used to build the
  Exercise 4 text box on page 2 from the same two en.ts keys, so changing the copy would have changed the shipped
  `welcome-v1` seed. It now builds that text from two frozen strings that only the seed uses, in
  `src/app/onboarding/strings.ts:20-31` (`onboarding.seedV1Ex4Title`, `onboarding.seedV1Ex4Hint`, the v1 wording word
  for word). They sit next to `typoWord` and `secretNote`, with a comment that cites ADR-0003 §1 and the golden hash.
  The golden-hash test is unchanged and passes.
- **Docs:**
  - `docs/design/ia.md:606-607`: the two rows, word for word, so the parity test holds.
  - `ia.md:259`: one amendment line saying the seeded Welcome note keeps the v1 Exercise 4 wording until a Welcome v2
    seed.
  - `docs/design/screens/10-onboarding.md:24`: "rough circle" becomes "big circle".
- **Tests:** no existing test checked the old wording (`git grep` for it finds only the frozen strings, the new tests,
  the mockup, one research doc and older notes). Two tests are new:
  - `welcomeSeed.test.ts`, "HF3 copy round / ADR-0003 §1: …". It checks that the frozen strings equal the v1 wording,
    and that the Exercise 4 text on the built seed's page 2 is exactly the v1 title and hint, not the en.ts copy.
  - `WelcomeOverlay.test.tsx`, "HF3 copy round: the Exercise 4 card shows the approved title and hint".

### Why option B: the seed would diverge

ADR-0003 §1 says a shipped seed never changes. Every device builds the Welcome notebook from the same seed bytes under
a reserved client id, so seeded devices merge into one document. If the seed text changed, devices on the same account
would hold two different updates that both claim to be the seed. I tested this in a merge experiment (a scratch test,
not committed): the v1 seed went on one device, the edited seed on another, and the two then exchanged updates.

- Only `pg:WelcomePage00002` changed (9,406 → 9,435 bytes).
- After a full exchange the state vectors matched but the page texts did not (no convergence).
- After a user edited the text on the device with the old seed, the other device showed corrupted text such as
  "4. Draw a rcle and pause briefly" and lost "— or use the Shapes tool.".
- The golden SHA-256 in `welcomeSeed.test.ts` (`5cb56f5c…ad44`) fails.

So the note keeps the v1 text for now. The card reads en.ts live, so it shows the approved copy on every install. The
coordinator tells Kavin about the note text in the release message.

### Existing installs (from the seeding code)

- `loadDevice` (`src/storage/boot.ts:138-223`) returns early when `meta.device` exists (`firstRun: false`) and never
  calls `loadSeed`.
- The seed is applied only inside the strict transaction that creates the device record. `applySeedInTx` skips when the
  marker `meta['seed.welcome-v1']` exists.
- Seed operations are `local: false, userEdit: false` and are never pushed.
- Reopen (`src/app/onboarding/reopen.ts`) tries four paths, in order:
  1. open the live Welcome notebook;
  2. restore it from Trash;
  3. open the newest copy listed in `onboarding.welcomeCopies`;
  4. build a fresh copy with new random ids through `populateWelcomeNotebook`.

  It never re-seeds, and fresh copies also get the frozen v1 text.
- **Result:** an existing Welcome note keeps its text and ink, and nothing is re-seeded, migrated or lost.

### Layout check

All shots were taken in WebKit (landscape project) at DPR 2. The card was checked at 100 % and 200 % text. Pass means:
no clipping, no overlap with the next exercise, and no new scroll.

| Config | Card hint lines, before → after | Panel content / visible height, before → after |
|---|---|---|
| 1180×820 | 3 → 3 | 715 / 628 → same (already scrolled) |
| 820×1180 | 3 → 3 | 715 / 715 → same (no scroll) |
| 320×800 | 3 → 4 | 780 → 796 of 608 (already scrolled); the 8 px gap to row 5 stays |
| 1180×820, 200 % text | 5 → 6 | 1585 → 1616 of 628 |
| 820×1180, 200 % text | 5 → 6 | 1585 → 1616 of 988 |
| 320×800, 200 % text | 6 → 8 | 1858 → 1920 of 608 |

- **Card: pass in all six configs.**
  - The title wraps the same as before.
  - Exercise 4 never overlaps Exercise 5, and nothing is clipped.
  - The page never scrolls, and every panel scrolls exactly as before (the same five configs scrolled before the
    change).
- **Seeded note, page 2: pixel-identical before and after** in landscape and portrait, 0 of 3,870,400 pixels
  different, and 0 in the Exercise 4 clips.
- **Pre-existing and unchanged, in the card:**
  - At 200 % text the bottom of the panel is below the viewport (869 > 820 and 1229 > 1180).
  - At 320 pt with 200 % text the panel scrolls sideways (332 vs 302 px).
  - At 320 pt the open panel covers the lower half of the top toolbar.
- **Pre-existing in the v1 seed, and unchanged** (flagged for the coordinator; I changed no layout):
  - On page 2 the Exercise 4 text (Inter 14 pt, three lines) runs from y 292 to 352.9 pt. That is past its 48 pt frame
    (292-340) and 6.9 pt into the drawing zone, which starts at 346 pt.
  - So the last line, "circles — or use the Shapes tool.", sits on the zone's top border (see the `*-note-page2-*`
    shots).
  - Exercise 3's two lines fit (48-88.6 pt in a 48-96 frame).
  - A fix needs a new text frame, which would change the seed, so it belongs with the Welcome v2 seed.
  - Measured in WebKit on Linux; not checked on iPad (unverified).

### Runs

| Check | Result |
|---|---|
| `check-changed.sh -b HEAD -V` on the 8 changed files: Prettier `--check`, ESLint (`--max-warnings 0`), incremental `tsc` for all four projects | pass |
| `npx vitest related --run --maxWorkers=2` on `strings.ts`, `welcomeContent.ts` and the two test files | 44 files, 389 tests passed (golden hash included) |
| `npx vitest run --maxWorkers=2 src/ui/strings/strings.test.ts` (ia.md ↔ en.ts parity) | 7/7 passed |

- I left `en.ts` out of `vitest related` on purpose. Nearly every UI test imports the catalogue, so its related set is
  close to the full suite, which the release-candidate CI runs.
- E2E: one fresh `npm run build:e2e` at 21:28:44 UTC, then `e2e/b13/onboarding.spec.ts` against it, one project per
  direct command (`--workers=2`, `nice -n 10`, `dbus-run-session`, port 5948):

| Project | Result |
|---|---|
| chromium-landscape | 5/5 passed (17.7 s) |
| webkit-landscape | 5/5 passed (20.7 s) |
| webkit-portrait | 5/5 passed (21.5 s) |

### Shots

All in `.shots/HF3/`, WebKit landscape project, DPR 2.

- **Configs:** `<cfg>` is `1180x820`, `820x1180` or `320x800`, each also with `-text200`.
- **Builds:** the "before" shots come from a build of HEAD 59794dc, and the "after" shots from the working tree.

| Files | What they show |
|---|---|
| `copy-ex4-{before,after}-<cfg>-full.png` | The whole screen on Welcome page 1 with the exercises panel open. In 1180×820, row 4 reads "Draw a big circle and pause / briefly" with a three-line hint ending "…drawn bigger than your / writing — or use the Shapes tool."; row 5 is cut off by the panel's own scroll edge, as before. In 320×800 the panel covers the lower half of the toolbar in both shots; after the change, row 4's hint takes four lines and row 5 moves below the panel's fold. |
| `copy-ex4-{before,after}-<cfg>-card.png`, `copy-ex4-compare-<cfg>.png` | The panel, and before \| after sheets of it. In 820×1180 rows 1-5 fit with no scroll and the same height. In 1180×820 the hint is three lines in both. |
| `copy-ex4-{before,after}-<cfg>-ex4row.png`, `copy-ex4-compare-<cfg>-ex4row.png` | The panel scrolled so Exercise 4 is in view, for the five configs where the panel scrolls. The title and "Snap circle" button sit inside the card, with a clear gap before row 5. Hint lines go 3 → 3 (1180×820), 3 → 4 (320×800), 5 → 6 (1180×820 and 820×1180 at 200 %), and 6 → 8 (320×800 at 200 %, title four lines in both). |
| `copy-ex4-{before,after}-note-page2-{1180x820,820x1180}.png` and `…-ex4.png`, `copy-ex4-compare-note-page2-<tag>-ex4.png` | The Welcome note at page 2 (navigator "2 of 3"), the Exercise 4 clip, and before \| after sheets of the clip. The note shows "4. Draw a rough circle and pause briefly" and the v1 hint above the zone with the lavender ring. Before and after are byte-identical. |
| `copy-ex4-note-page2-compare.json` | 0 differing pixels for all four note shots. |
| `copy-ex4-{before,after}-metrics.json`, `copy-ex4-{before,after}-note-positions.json` | The card metrics, and the page box, scale and text positions in page pt. Only the after file has the text positions. |

### Follow-ups from this round

1. **Welcome v2 seed (option A), to show the approved wording in the note too:**
   - It needs a new seed id, a new reserved client id (v1's stays reserved), and new notebook and page ids.
   - First run, Reopen, `isWelcomeNotebookId` and the overlay must recognise both seeds.
   - An account with both v1 and v2 devices would list two Welcome notebooks.
   - The Exercise 4 text frame needs more height and the zone must move down. The approved hint would probably wrap
     to three lines at 499 pt (four with the title, about 81 pt; estimate) against the 48 pt frame. This also fixes the
     pre-existing overlap above.
2. `docs/design/mockups/onboarding.html:382,387` still shows the v1 wording. It was not in this round's file list.
3. `docs/KNOWN_ISSUES.md` (coordinator's call): record the v1 seed's Exercise 4 text running into its zone.
