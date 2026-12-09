# HF2 review: sharp saved ink on iPad

- **Reviewer:** Opus (review only; no code changed). **Date:** 2026-12-09 (UTC).
- **Range:** `Kav-1n/ipad-hotfix-2`, `8f1a050` (live release) → `f939233` (HF2).
- **Inputs:** `/tmp/coordmsg/train12/brief-HF2.md`, `docs/notes/HF2.md`, the full diff, ADR-0002 §5–6.
- **Port:** 5956. Mutations and probes ran in `/tmp/hf2r-*` copies (`cp -al` node_modules), now deleted.

## VERDICT: FIX NEEDED

**0 blockers, 1 major, 5 minors, 3 nits.**

The product fix is right. Settled tiles now render at the exact zoom. Each page's tile origin is snapped to a whole
device pixel. Tiles and `.page` are placed by CSS `transform`. The wet layer and the overlay use the same scale and
snapped origin. At fit width, at 1180×820 and 820×1180, dpr 2, every visible tile now maps 1:1 to device pixels (width
error ≤ 1e-4, whole-pixel left and top). The soft halo and the tile seams are gone in Chromium and WebKit, on light and
dark paper. A pen stroke no longer moves or blurs when it goes from the wet layer to a tile: 93–100 % of ink pixels
match at HEAD, against 62–78 % at `8f1a050`. Each settle re-renders the visible tiles at most once, with no loop. The
pool cap, `TILE_PX`, stroke geometry, saved data, hit testing and the zoom labels did not change. All merges are clean.

The one major is in the test, not in the product. The new pixel test fails about half the time on `webkit-portrait`
(4 of 7 runs at HEAD). Full CI runs that project with `retries: 0`, so the merge gate would go red at random. The cause
is a bimodal commit geometry that already exists at `8f1a050`.

If the coordinator needs the hotfix tonight, the engine change can ship as it is. Fix F1 in the spec before this
branch goes through the full-CI gate. F2 should be fixed before the next `npm run bench`.

## Findings

### F1 — major — the new wet-versus-committed pixel test is flaky on `webkit-portrait`

- **Where:** `e2e/hf2-ink-sharpness.spec.ts:241-399` (test 2), with the gate in `playwright.config.ts:84`
  (`retries: 0`) and `scripts/ci.ts:14-23` (full CI runs `webkit-portrait`).
- **Evidence:**
  - At HEAD, `webkit-portrait` failed 4 of 7 runs, each time at 96.72 % (0.9671875): 2 of 2 runs in the worktree,
    1 of 2 in a `/tmp` copy of HEAD with its own build, and 1 of 3 in a debug copy that only adds image dumps. The
    builder's ticket 112 passed it once.
  - `chromium-landscape` and `webkit-landscape` passed in every run I made.
- **Cause (verified on images):**
  - The wet stroke is the same smooth curve in every run.
  - In the failing runs, the committed tile stroke is a straight-segment polyline with sharp corners. In the passing
    runs it is a smooth curve. The polyline stays: the shot 800 ms later is identical.
  - The tiles are perfectly aligned when the shot is taken (width error 0, left/top 61/61).
  - `8f1a050` behaves the same way: its debug committed images are polyline in one run and smooth in the next, so this
    is not caused by HF2. The test sends its 5 samples in one task (`spec:268-302`), so their browser timestamps are
    a fraction of a millisecond apart; unlike `drawPenStroke` (`e2e/support/pen.ts:66-79`), it sets no deterministic
    `timeStamp`. My guess is that the commit rebuilds the outline from these near-0 ms gaps; see the `MIN_DT_MS` clamp
    in `src/ink/stabilizer.ts:83` **(unverified)**.
- **Weaknesses that make it worse:**
  - The ratio divides by the whole 300×96 device-px clip (28,800 px), not by the ink, which is about 2,050 px
    (`spec:369`, `spec:394`). The 1 % allowance is 288 px, or 14 % of the ink, so paper pixels pad the score. A
    failing run differs in 945 px, a passing one in about 104.
  - On `webkit-portrait` a failing HEAD run (96.72 %) scores about the same as `8f1a050` (96.43 %), so there the test
    does not tell the fixed tree from the broken one.
  - It checks only one pen stroke, only at fit width, and no highlighter.
  - Test 2 does not assert `dpr === 2`; only test 1 does (`spec:201`).
- **Fix:**
  - Time the samples as `drawPenStroke` does: a deterministic `timeStamp` about 8 ms apart and a real wait between
    moves (`delayMs: 8`, as in `e2e/b3-ink.spec.ts:156`). The helper always lifts the pen, so copy its timing rather
    than call it. Use 12–15 samples rather than 5. That this makes the commit deterministic is **(unverified)**; the
    10 runs below are the proof.
  - Then compute the ratio over the union of ink pixels in either image, with a 1-device-px edge tolerance, and leave
    the end cap that `pointerup` adds out of the clip. This is stricter than today's ratio.
  - Assert `dpr === 2` in test 2 as well.
  - Add a highlighter case on light paper. Dark paper must wait for O2.
  - Run it 10 times on `webkit-portrait` through the queue before relying on it.

### F2 — minor — the perf bench still reads `.page` and tile `left`/`top`/`width`, so P-PAN settle never completes

- **Where:** `e2e/perf/drivers.ts:472-506` (`coverage()`), used by the settle loop at `drivers.ts:781-790`.
  - It reads `.page` and `canvas.tile.base` inline `style.left/top/width/height`.
  - It takes tile scale to be backing width ÷ CSS width.
  - It expects the target to be `round(zoom×64)/64 × dpr` (line 480).
- **Evidence:**
  - I ran the driver's own code verbatim in a probe, at fit width, after a full settle, on `chromium-landscape`.
  - At `8f1a050`: 20 visible tiles, 0 stale, 0 px² uncovered.
  - At HEAD: 25 of 25 visible tiles counted stale and 967,600 px² uncovered. The page is placed at x = 590 against a
    real 44.02, because `style.left` is now `0px` and the CSS width is now the backing width.
  - The settle loop waits for 0 stale tiles and 0 uncovered px, so every P-PAN gesture in `npm run bench`
    (`ink-and-app.perf.spec.ts:368`) runs to `maxSettleMs` 8000 (line 410), and the settle metric becomes meaningless.
  - This is not in CI (`playwright.config.ts:30-37`) and has no user impact.
- **Fix:**
  - Take page and tile rectangles from `getBoundingClientRect()`, or parse `transform`.
  - Count a tile as current when `tile.width / (rect.width × dpr)` is within 1 % of 1. That ratio is the tile's render
    scale over `cam.zoom × dpr`.
  - Update the doc comment at lines 472-477.

### F3 — minor — the unit tests do not catch a revert to the rounded zoom (mutant m1)

- **Where:** `src/engine/core/tileAlignment.test.ts:120-249` and `:388-478`.
- **Evidence:**
  - The first describe block builds its own `createTileManager` (line 173) and passes it the exact zoom itself, so
    "scale equals zoom × dpr" (line 219) is true by construction.
  - The second block mounts the real engine (`mountEngine`, line 251) and settles it, but asserts only on the wet
    layer. The tile context it records (`tileRecorder`, line 271) is never checked. So the zoom the engine passes to
    `tiles.update` (`src/engine/core/engine.ts:776-781`) is never asserted.
  - Mutant m1 (`engine.ts:777` back to `Math.round(camera.zoom() * 64) / 64`) passes 24 of 24 unit tests. Only the E2E
    spec catches it.
- **Fix:** In the second block, after `settleView()`, also assert that the recorded tile transform (or each
  `canvas.tile` backing width against its CSS transform) gives `zoom × dpr`.

### F4 — minor — the wet-origin check repeats the code's own formula, and the E2E test misses mutant m3

- **Where:** `tileAlignment.test.ts:388-478`. It builds the expected wet origin at lines 411-416 with the same
  expression as `engine.ts:1137-1138`.
- **Evidence:**
  - Mutant m3 puts the wet origin back to the unsnapped `dpr * placement.x/y`. The unit test catches it only because it
    repeats the formula.
  - The E2E test passes m3 on `chromium-landscape`. With the A4 layout at fit width, the snap there is only 0.049
    device px.
  - On `webkit-portrait` the snap is 0.186 px. m3 failed there at 96.65 %, but HEAD fails the same way (F1), so that run
    tells nothing.
- **Fix:**
  - In the unit test, compare the wet placement with the tile rectangle that `createTileManager` actually places for
    the same page.
  - In E2E, also run the wet-versus-committed check after test 1's non-grid zoom (choose one where the page snap is
    ≥ 0.3 device px), with the ink-pixel ratio from F1.

### F5 — minor — the note's fail-first record does not match a rerun

- **Where:** `docs/notes/HF2.md:43-46`.
- **Evidence:**
  - I ran the HEAD test file on `8f1a050` and got **24 of 24 failed**, not "12 failed / 12".
  - Describe 1 fails on the fractional left/top. For example, 1180 Letter gives "expected 0.18181818181824383 < 1e-6",
    and the values range from 0.087 to 0.47. It does not fail on width (the note gives 1.9043 / 3.1030 / 1.9662).
  - Describe 2 fails with `TypeError: pageSnapOffsetPx is not a function`. That is a missing export, not a failed
    assertion.
  - The note and the brief speak of Letter, but the E2E seed pages are **A4** (`.page` `translate(-297.64px, 24px)`).
- **Fix:** Correct the record. It probably comes from an earlier version of the test.

### F6 — minor (not a regression) — the audio replay canvas is not snapped like the tiles

- **Where:** `src/features/audio/replay.ts:551` (`camera.toClient`) and `:576-618`
  (`setTransform(zoom×dpr, …, origin×dpr)`).
- **Evidence:**
  - The replay overlay redraws matched strokes at `zoom × dpr` from the unsnapped page origin, so it can sit up to 0.5
    device px off the now-snapped tiles. Strokes can look doubled or soft during replay and shift when it ends.
  - It was misaligned at `8f1a050` too. HF2's rule (every canvas that composites with the tiles uses the same scale and
    origin) now makes it the odd one out.
- **Fix:** Add `pageSnapOffsetPx(page.rect.x|y, zoom × dpr)` to the origin, as `toSnappedViewport` does
  (`engine.ts:184-195`), or expose that helper. This can be a follow-up.

### F7 — nit — the proposed ADR-0002 §6 wording is one line of 895 characters

- **Where:** `docs/notes/HF2.md:37`.
- **Evidence:** The content is accurate. The problems are form: it is a single line far over the 120-character limit,
  and it carries implementation detail that belongs in the code (`camera.zoom()`, "`translate` + `scale` from integer
  backing dimensions"). The wrapped text in "ADR-0002 §6" below says the same in 7 lines. `docs/adr/` is unchanged on
  the branch (`git diff --quiet 8f1a050 f939233 -- docs/adr/`).

### F8 — nit — `ZOOM_QUANTUM` is now dead in `src`

- **Where:** `src/engine/camera/constants.ts:41-42`. Nothing imports it. The only other mention is the perf driver's
  doc comment (`e2e/perf/drivers.ts:473`), whose code hard-codes 64 (line 480, F2).
- **Fix:** Remove it together with F2, or keep it with the comment and say why.

### F9 — nit — any change of viewport width now re-renders the visible tiles once

- **Evidence:** Exact zoom means a 1-px width change moves the fit zoom (1.8343 → 1.8328), so all 50 visible tiles
  re-render once. The 1/64 rounding used to absorb this. It happens once per settle, and the next 1.5 s showed 0
  renders in every case (table below). This is acceptable. Mention it in the ADR if Split View resizing is ever
  profiled.

## Observations for the follow-ups (not graded against HF2)

- **O1. The committed stroke can differ from the wet stroke (pre-existing).** With fast synthetic input, the committed
  outline is sometimes a polyline while the wet stroke is smooth (F1). It is the same at `8f1a050`. This fits Kavin's
  "ink changes when I lift" and may bear on the "dotted strokes" bug. Lead: `src/ink/stabilizer.ts:83` **(unverified)**.
- **O2. The highlighter on dark paper changes colour when the Pencil lifts (pre-existing).**
  - The wet layer sets `screen` at α 0.42 on its own transparent canvas (`src/engine/wet/wetLayer.ts:137-142`). With no
    backdrop, `screen` behaves like plain alpha. The tiles apply `screen` against the paper
    (`src/engine/render/highlighterScratch.ts:46-57`).
  - Measured on Slate paper, 820×1180: only 12–14 % of highlighter ink pixels within 8/255, max 23/255 at HEAD. At
    `8f1a050` the maximum was 67–72, because misalignment came on top.
  - The ruled line is hidden under the wet highlighter and shows through after the commit.
  - On light paper (`multiply`) the difference is small: max 15–18/255, only over the ruled line.
  - Fix idea: give `canvas.wet` a CSS `mix-blend-mode` that matches the tone while a highlighter stroke is wet.
- **O3. Slivers and stray dots in `.shots/HF2/`.** They come from the spec's input: 5 sparse samples 30 px apart,
  pressure 0.45–0.6, sent at once. The ballpoint's speed and pressure thinning makes them. HF2 does not change stroke
  geometry: there is no ink code in the diff, and the before and after shots have identical shapes. The "dotted
  strokes" bug itself still waits for Kavin's trace.

## Check by check

### 1. Root cause: confirmed

At `8f1a050`:

- `engine.ts:764` passed `Math.round(camera.zoom() * ZOOM_QUANTUM) / ZOOM_QUANTUM` to `tiles.update`, while `.world`
  is scaled by the exact zoom.
- Page origins sit at x = −w/2 and y = 24 (`layout.ts:45`). The camera snaps only its own translation
  (`camera.ts:190-194`), so page origins land on fractional device pixels.
- The wet layer drew at the exact zoom from the unsnapped origin (old `engine.ts:1123-1124`).

Letter, computed (fit width = viewport ÷ 660 pt):

| | 1180×820 @2 | 820×1180 @2 |
|---|---|---|
| exact zoom / tile zoom (1/64) | 1.787879 / 1.781250 | 1.242424 / 1.250000 |
| 512 backing px shown as (device px) | 513.905 (+0.37 %) | 508.897 (−0.61 %) |
| page left / top (device px) at `8f1a050` | 85.818 / 85.818 | 59.636 / 59.636 |
| at HEAD: tile width / snapped left, top | 512.000 / 86, 86 (snap +0.182) | 512.000 / 60, 60 (snap +0.364) |

A4, measured in the browser (the E2E seed):

| | 1180×820 @2 | 820×1180 @2 |
|---|---|---|
| fit zoom → tile zoom at `8f1a050` | 1.834349 → 117/64 | 1.274717 → 82/64 |
| `8f1a050`: tile width error (device px) | 1.7324 | 2.6310 |
| `8f1a050`: worst fractional left / top over visible tiles | 0.431 / 0.487 | 0.406 / 0.445 |
| HEAD: width error / fractional left, top | ≤ 1e-4 / 0.000, 0.000 | ≤ 1e-4 / 0.000, 0.000 |
| HEAD: page 0 origin (device px) → tile origin | 88.049 → 88 | 61.186 → 61 |

The wet canvas is 2360×1640 (or 1640×2360) at (0,0) in both trees, which is 1:1.

The transform placement is needed as well, not only nice to have. At `8f1a050`, Chromium laid out `.page` with
`left: -297.64px` at 44.0519 CSS px, against an exact 44.0241. Layout units round `left`/`top`/`width`; transforms do
not.

### 2. Approach B: correct and complete for the shipped ink path

- **Placement.**
  - `pageSnapOffsetPx` (`tiles.ts:27-30`) depends only on the page's world origin and the scale, so integer pans never
    flip it.
  - `cover()` snaps once per generation (`tiles.ts:391-392`), and a changed snap re-places the tile without
    re-rendering it (`tiles.ts:425-432`).
  - `dom.ts` sets `translate(x, y) scale(rect.w / canvas.width)` on each tile, and `translate` on `.page`.
- **Every canvas over the tiles.**
  - Wet layer: scale `dpr × zoom`, origin `round(dpr × placement + snap)` (`engine.ts:1128-1143`). This equals the tile
    origin exactly.
  - Overlay (selection, lasso, eraser preview): `toSnappedViewport` (`engine.ts:184-195`).
  - Highlighter scratch: it is composited inside the base tile, so it is aligned by construction.
  - Only the audio replay canvas is left out (F6).
- **DOM.**
  - Text boxes and the text layer sit inside `.page` at the unsnapped origin. Selection handles, the crop UI and the
    lifted-selection preview (`selection/transform.ts:179-180`) use the unsnapped `camera.toClient`. All of them stay
    within 0.5 device px of the ink.
  - Images are drawn in the base tiles.
- **Gestures.**
  - Probed: pinch, ctrl-wheel, wheel scroll, double-tap to zoom, double-tap back to fit, rotation, a 1-px resize.
  - `editor-camera` (pinch, pan, fling) and `gestures-touch` pass (see 6).
  - The zoom stepper was not reachable in my probe layout. It calls the same settle path (`EditorScreen.tsx:265`,
    `view.zoomIn`).
- **Re-renders, counted by `clearRect` on `canvas.tile*`.** Each settle renders each visible tile at most once, and
  the next 1.5 s show 0 renders, so there is no loop. Rotation and double-tap return to exactly 1.834349, so float noise
  causes no re-renders.

| step (fit 1.8343 unless noted) | Chromium: tile renders / tiles | WebKit: tile renders / tiles | next 1.5 s |
|---|---|---|---|
| idle | 0 / 50 | 0 / 50 | 0 |
| rotate to portrait (1.2747) | 12 / 48 (+ new canvases) | 12 / 48 (+ new canvases) | 0 |
| rotate back to landscape | 50 / 50 | 50 / 50 | 0 |
| resize to 1179 (1.8328) and back | 50 / 50, 50 / 50 | 50 / 50, 50 / 50 | 0 |
| pinch to 2.35 | 72 / 72 | 72 / 72 | 0 |
| double-tap to fit, to 2.35, to fit | 38 / 50, 72 / 72, 52 / 60 | 38 / 50, 72 / 72, 52 / 60 | 0 |
| ctrl-wheel zoom | 104 / 112 (3.02) | 104 / 140 (4.99) | 0 |
| wheel scroll | 0 / 112 | 0 / 160 | 0 |

- **Unchanged:** `TILE_PX`, the 250 MB pool cap, the 120 ms settle delay and the 8 ms slices (no diff lines touch
  them). There is no ink, model, storage, hit-test or camera code in the diff, and the zoom label still reads
  `camera.zoom()`.
- **Stacking and containing blocks.**
  - The transform on `.page` makes it a stacking context and a containing block. Its children are the `.page-ink`
    tiles (z 0/1) and `.text-layer` (z 2), clipped by `overflow: hidden`. None is `position: fixed` (the text measure
    root lives on `body`).
  - `.world` was already transformed at `8f1a050`, so the text layer already lived under a transform.
  - No CSS targets `.page`, `.tile` or `.world` positions.
  - `canvas.wet`, `.overlay` and the editor chrome are siblings outside `.world`, so their order is unchanged.
  - `b5-text`, `b6-images` (crop) and `b3s-selection` pass on WebKit (see 6). I did not check the caret by eye on a
    device.
- **Readers of `left`/`top`.**
  - No app code reads `.page` `style.left/top` or `offsetLeft/Top`.
  - Search uses `[data-page-id][data-paper]` (`search/highlights.ts:136`).
  - `e2e/support/pdf.ts:212-214` uses `getBoundingClientRect()`, which includes transforms, so it is fine.
  - `b4-pages` (page navigator, paper sheet at zoom, add and move pages) and `gestures-touch` pass on WebKit (see 6).
  - The perf driver is the exception (F2).

### 3. ADR-0002 §6

The note's wording is accurate but long (F7). I would replace lines 174-178 with the text below (every line ≤ 120
characters):

```markdown
- **Tiles.** Each layer is split into **512×512 device-px canvases** covering only the visible area plus a margin of
  half a viewport in the scroll direction. Settled tiles are rendered at the exact settled zoom × dpr, and each page's
  tile origin is snapped to a whole device pixel (a shift of at most 0.5 device px), so tiles map 1:1 to device
  pixels. `.page` and `canvas.tile` are placed with CSS `transform` (layout units would round `left`/`top`/`width`);
  `canvas.wet` and `.overlay` use the same scale and snapped origin. During pinch/pan the `.world` transform changes
  on the compositor and existing tiles are scaled; about 120 ms after the gesture settles, visible tiles re-render at
  the new zoom, visible first, then margin, time-sliced (≤ 8 ms per frame). Translation is rounded to device pixels.
```

### 4. Tests, proofs and mutants

- **Unit test** (`npx vitest run src/engine/core/tileAlignment.test.ts --maxWorkers=2`, under `nice -n 10`):
  - HEAD: 24 of 24 pass.
  - `8f1a050` with the HEAD test file: 24 of 24 fail (F5).
  - Engine tests on the merged tree HF2 + train-12 at `58055a3` (`vitest run src/engine`): 48 files and 866 tests pass.
    The newer tip `6ee8bf9` changes nothing in `src/engine`.
- **E2E spec** `e2e/hf2-ink-sharpness.spec.ts`:
  - `8f1a050`: 2 of 2 fail on all three projects.
    - Tile errors: Chromium width 1.7324, left 0.1038, top 0.0488; `webkit-portrait` width 2.6310, left 0.2247,
      top 0.1864.
    - Pixel match: 96.73 % (Chromium), 96.84 % (`webkit-landscape`), 96.43 % (`webkit-portrait`).
  - HEAD: passes on the landscape projects; flaky on `webkit-portrait` (F1).
- **Device scale factor 2 is real.**
  - `playwright.config.ts:108,119,130` set `deviceScaleFactor: 2`.
  - The probe read `devicePixelRatio === 2` and wet backing stores of 2360×1640 and 1640×2360.
- **No old tests were edited.** `git diff --name-status` lists only new test files, so nothing that already proved
  something was weakened.

| mutant | change, in a `/tmp` copy | unit test | E2E chromium-landscape | E2E webkit-portrait | caught |
|---|---|---|---|---|---|
| m1 | `engine.ts:777` back to `round(zoom×64)/64` | 24/24 pass | 2/2 fail | 2/2 fail | E2E only (F3) |
| m2 | `tiles.ts:391-392` snap = 0 (tiles only) | 12 fail | 2/2 fail | 2/2 fail | yes |
| m3 | `engine.ts:1137-1138` wet origin unsnapped | 12 fail | 2/2 pass | 1 fail, as at HEAD | unit only (F4) |

- m1: width error 1.7432 device px and 97.11 % on Chromium; 2.6106 and 94.62 % on `webkit-portrait`.
- m2: left error 0.0487 and 98.22 % on Chromium; 0.1864 and 96.94 % on `webkit-portrait`.
- m3 is the `8f1a050` wet origin. On `webkit-portrait` the pixel test failed at 96.65 %, which HEAD also does (F1).

### 5. Pixels

**Builder's shots.** I looked at all 8 shots in `.shots/HF2/` (`{before,after}-{light,dark}-{landscape,portrait}`,
4× nearest-neighbour). In the before shots the stroke and the ruled line have a soft resampling halo; in the after shots
both are crisp. The dark shots use Slate paper (#222129) with light ink. Before and after have identical shapes, with
the slivers from O3.

**My own crops.** Each crop is 170×68 CSS px around a 15-sample stroke over a ruled line, scaled 4× nearest-neighbour.
Each picture shows wet | committed | difference ×4. Variants: 1180×820 on light paper and 820×1180 on Slate paper, in
Chromium and WebKit, at `8f1a050` and at HEAD. Below, "match" is the share of ink pixels within 8/255 between wet and
committed, and "max" is the largest channel difference:

| crop | `8f1a050` Chromium | HEAD Chromium | `8f1a050` WebKit | HEAD WebKit |
|---|---|---|---|---|
| 1180×820 light, ballpoint | 0.763 (max 231) | 0.931 (159, end cap) | 0.780 (231) | 0.985 (173, end cap) |
| 1180×820 light, fineliner | 0.709 (197) | 0.954 (53) | 0.697 (207) | **1.000 (0)** |
| 1180×820 light, highlighter | 0.933 (63) | 0.967 (15) | 0.917 (64) | 0.965 (18) |
| 820×1180 Slate, ballpoint | 0.770 (159) | 0.932 (94) | 0.765 (189) | 0.990 (106) |
| 820×1180 Slate, fineliner | 0.625 (176) | 0.937 (52) | 0.664 (191) | **1.000 (0)** |
| 820×1180 Slate, highlighter | 0.120 (67) | 0.122 (23) | 0.121 (72) | 0.144 (23), O2 |

WebKit 820×1180 runs in `webkit-portrait`; Chromium 820×1180 is a resized `chromium-landscape` page.

What the crops show:

- **At `8f1a050`.** The committed stroke shifts and thickens against the wet one: the difference outlines the whole
  stroke. Faint vertical tile seams cross the paper and the stroke; one shows as a kink in the ballpoint stroke and a
  line through the dark highlighter.
- **At HEAD.** Ink and ruled lines are crisp, 1 device px, with no seams. The WebKit fineliner crops are identical
  pixel for pixel. The remaining differences are anti-aliasing at the edges in Chromium and the end cap that
  `pointerup` adds.
- **Highlighter.** On light paper wet and committed are nearly the same. On dark paper there is a colour change at lift
  (O2), which is pre-existing.

The pictures are not in the repo. They are in
`/home/kav1nraavii/.gemini/antigravity-cli/brain/4b9e8100-fb82-446c-9a50-81507e96ac2c/scratch/crops/`
(`{base,head}-<project>-<variant>-<tool>.png` plus JSON), together with F1's debug pairs in `scratch/`
(`dbg-committed-fail-vs-pass.png`, `base-dbg-committed-run1-vs-run2.png`).

### 6. E2E runs

All runs were at HEAD against the worktree's one `npm run build:e2e` output (built 16:45, matching `f939233`), port
5956, `nice -n 10`, `--workers=2`, one spec file per command. The exceptions are 5 of the 7 `webkit-portrait` HF2
runs: 2 in a `/tmp` copy of HEAD with its own build (to rule out a stale build) and 3 in the debug copy (F1).

| spec | projects | result |
|---|---|---|
| `hf2-ink-sharpness` | chromium-landscape, webkit-landscape | 2 passed each |
| `hf2-ink-sharpness` | webkit-portrait | fails 4 of 7 runs at 96.72 % (F1) |
| `editor-ink` | chromium-landscape + webkit-landscape | 4 passed, 2 skipped (chromium-only) |
| `editor-camera` | chromium-landscape + webkit-landscape | 7 passed, 1 skipped |
| `editor-core` | chromium-landscape + webkit-landscape | 8 passed |
| `b3-ink` | chromium-landscape + webkit-landscape | 10 passed |
| `b5-text` | webkit-landscape | 12 passed, 2 skipped |
| `b6-images` | webkit-landscape | 27 passed |
| `b3s-selection` | webkit-landscape | 6 passed |
| `b4-pages` | webkit-landscape | 11 passed |
| `gestures-touch` | webkit-landscape | 16 passed, 2 skipped |

The note's five specs on the landscape projects add up to 33 passed and 3 skipped. That matches ticket 112
(`~/.local/state/NotEnoughNotes/ci-logs/ipad-hotfix2-20261209-164144.log`: 33 passed and 3 skipped in 53.6 s, plus
`webkit-portrait` HF2 2 passed in 4.0 s). Changed-file checks (`check-changed.sh -b 8f1a050 -V`: Prettier, ESLint,
`tsc` ×4) PASS. I ran no full CI.

### 7. Scope and merges

- **Diff.** `git diff --stat 8f1a050 f939233` shows 7 files, +1032/−17: the note, the new spec, the new unit test,
  `tiles.ts`, `dom.ts`, `engine.ts`, and a comment in `camera/constants.ts`. All of it is in scope.
- **Hygiene.** The largest changed file is `engine.ts` at 43,920 bytes. A secret grep found nothing. `.shots/` and
  `dist-e2e/` are ignored (`.gitignore:20`, `:7`), and `docs/adr/` is unchanged.
- **Merges.** `git merge-tree --write-tree` is clean (exit 0) against all of these, each with merge base `8f1a050`:
  - `Kav-1n/h2-legal` (`62f5596`)
  - `Kav-1n/ipad-hotfix` (HF1, `a5d1836`)
  - `Kav-1n/train-12` at `2eb0283`
  - `Kav-1n/train-12` at `58055a3` and at its current tip `6ee8bf9` (it has moved twice; `2eb0283` is an ancestor)

  HF1 and train-12 touch no HF2 file. train-12's `dom.a11y.test.ts` reads no `left`, `top` or `transform`.

## Retest steps for Kavin (iPad, Safari)

1. Open a notebook with ruled paper in landscape at the normal page-width zoom. Write a short word with the Pencil and
   lift. The word should look exactly as sharp after you lift as while you wrote it, and the lines should stay crisp.
2. Turn the iPad to portrait and write another word. Check the same thing.
3. Pinch to zoom in a little, wait a second, write a word and lift. Then double-tap to go back to page width and check
   that everything is still sharp.
4. Scroll the page a little and look again at the words and the ruled lines.
5. Draw one highlighter stroke over a word and lift. On white paper it should not move or blur. On dark paper a small
   colour change at lift is a known, separate issue.

## Commands (main ones, all under `. scripts/env.sh`)

- `git diff --stat 8f1a050 f939233`
- `git diff --name-status 8f1a050 f939233`
- `git merge-tree --write-tree <HF2> <other>` for each branch in section 7
- `nice -n 10 npx vitest run src/engine/core/tileAlignment.test.ts --maxWorkers=2`, run at HEAD, at `8f1a050` and on
  m1–m3
- `nice -n 10 npx vitest run src/engine --maxWorkers=2` on the merged tree
- `E2E_PORT=5956 nice -n 10 npx playwright test e2e/<spec>.spec.ts --project=<p> --workers=2`, one spec per command
- probe specs in the `/tmp` copies (`zz-hf2r-probe`: metrics, crops, render counts; `zz-hf2r-perfcov`: the F2
  driver code; `zz-hf2-dbg`: the F1 flake images)
- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 8f1a050 -V`
