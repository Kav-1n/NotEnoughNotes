# HF1 — iPad hotfix: finger touches rejected as palms (one-finger scroll does nothing)

Date: 2026-12-09 (UTC). Branch `Kav-1n/ipad-hotfix`, made from `8f1a050` (live on `release`). Not pushed, not merged.

## Outcome

Fixed. The palm shield's contact-size cutoff is now **80 pt (range 64–112)** instead of 40 pt (32–56), still compared
with the contact **diameter** `max(width, height)`. A real iPad fingertip (about 42–63 pt wide in WebKit) is a finger
again. One-finger scroll and two-finger pan and pinch work at real sizes (the new E2E guards check all three). The
other finger gestures (two-finger undo tap, one-finger select, long-press) pass the same shield check again, but they
were not tested at real sizes. A palm (above about 83 pt) is still rejected on touch-down, and through the unchanged
per-move re-check when it lands small and grows past 80 pt. The crop overlay and the zoom box pane follow the new
value without code changes.

## Root cause

- WebKit on iOS sets `PointerEvent.width/height` to **2 × the touch radius**:
  [`Source/WebCore/dom/ios/PointerEventIOS.cpp`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/dom/ios/PointerEventIOS.cpp)
  lines 114-115, `m_width(2 * event.radiusXAtIndex(index))`. The radius is `UITouch.majorRadius`:
  [`Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm`](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm)
  line 267.
- A fingertip's `majorRadius` is about 20.8–31.3 pt (UIKit steps of about 5.21 pt; **unverified**, from developer
  reports), so a finger reports `width` about 41.7–62.5.
- `src/engine/input/config.ts` had `contactSizePt: entry(40, 32, 56)`; `src/engine/palm/shield.ts:365` rejects a
  touch-down with `max(width, height) > contactSizePt` (reason `size`) and `shield.ts:383` re-checks every move. On a
  real iPad every finger was a palm. ADR-0006 §2's "fingertips about 16–32 pt, palms 40–100+ pt" are radius figures.
  The tests never used real sizes (`fingers.ts` default 22, CDP `radiusX` 8), so desktop runs passed.

## Files changed

| File | Change |
|---|---|
| `src/engine/input/config.ts` | `contactSizePt: entry(80, 64, 112)`; doc comment (a diameter, 2 × majorRadius) |
| `src/app/services/device/keys.ts` | `palm.contactSizePt` → `{ defaultValue: 80, min: 64, max: 112 }` |
| `src/test/services.ts` | test device rule → `testClampedRule(80, 64, 112)` (keeps the fake in step) |
| `src/engine/palm/shield.test.ts` | new block "rule 1 at real iPad contact sizes (HF1)"; old 40/32 boundaries doubled |
| `src/engine/input/config.test.ts`, `src/app/services/device/device.test.ts` | ranges and clamps 80/64/112 |
| `src/engine/gestures/index.test.ts`, `src/engine/palm/routerInvariants.test.ts` | palm sizes doubled |
| `src/engine/palm/shieldEngine.test.ts` | P5b: the palm size on the move 45 → 90 pt |
| `src/app/keyboard/testPad.test.ts`, `src/app/settings/SettingsScreen.test.tsx` | palm sizes and slider values |
| `src/app/editor/inkExtras/inkExtras.test.tsx` | zoom box: palm 48 → 104.2 pt; a 41.7 pt tap now moves the frame |
| `e2e/support/fingers.ts` | `IPAD_FINGERTIP_PT = 41.7`; `width`/`height` options for the pinch helpers (default 22) |
| `e2e/gestures-touch.spec.ts` | `drag2` helper; HF1 guard (1-finger scroll at 41.7, 2-finger pan and pinch at 52) |
| `e2e/b13/settings.spec.ts` | HF1 guard: slider shows 80; a 41.7 pt Test Pad drag is 1-Finger Scroll, no palm |
| `docs/adr/0006-input-gestures-platform-bridge.md` | §2 contact-size row (80 pt, 64–112) and rationale bullet (below) |

What each updated test proves is unchanged; only the numbers moved (40 → 80, 40.01 → 80.01, override 32 → 64,
41 → 81, palm-sized 45–80 → 90–120, clamp 31.99 → 63.99).

The ADR's rationale bullet now cites the two WebKit source lines and reads the R3 and R4a figures as radii (fingertips
about 42–63 pt wide, palms more than about 83 pt). The old **unverified** sentence about whether `width` is the full
diameter is replaced; the exact radius steps are marked **unverified**. The sentence comparing R3's 24 pt and R4a's
36 px cutoffs is dropped, because it compared radius figures. The H1 calibration sentence and the per-move sentence
are kept.

## Fail-first proof (on the unfixed `8f1a050` source, new tests only)

The new tests were written first and run against the unfixed source (`contactSizePt` 40, 32–56).

- **Vitest**, `npx vitest run src/engine/palm/shield.test.ts --maxWorkers=2 -t "HF1"`: **6 failed | 2 passed | 61
  skipped**. Failed: the 41.7, 52.1, 62.5 and 73 pt touch-downs (`reject` instead of `hold`), "keeps a live finger
  that grows from 41.7 to 62.5 pt mid-drag, and its camera claim" and "reclassifies a live finger that grows to 90 pt
  mid-drag and rolls its camera claim back" (in both, the 41.7 pt finger is a palm on touch-down, so it never goes
  live). Passed, as expected either way: 83.4 and 104.2 pt are palms.
- **E2E**, `npm run build:e2e` then `E2E_PORT=5953 nice -n 10 npx playwright test e2e/gestures-touch.spec.ts -g HF1
  --project=chromium-landscape --project=webkit-landscape --workers=2`: **2 failed** (both projects) at the one-finger
  scroll assertion (`gestures-touch.spec.ts:510` in that run, line 516 after Prettier),
  `expect(received).toBeGreaterThan(expected) Expected: > 100 Received: 0`. The
  one-finger drag at 41.7 pt does not scroll the page, which is the owner's bug.
- **E2E, Test Pad guard**, `e2e/b13/settings.spec.ts -g HF1` on both projects, run later the same way (`config.ts`
  and `keys.ts` checked out from `8f1a050`, `npm run build:e2e`, then both restored from `HEAD` and rebuilt): **2
  failed** at `settings.spec.ts:361`, `toHaveAttribute('data-active', 'true')` received `"false"`. The 41.7 pt
  drag does not light 1-Finger Scroll. On the rebuilt fixed output: **2 passed**.
- After the fix, four existing tests failed because they used a size between 40 and 80 pt as a palm, or 40 as a
  slider value: `gestures/index.test.ts` "reports a palm with its reason" (41 pt), `SettingsScreen.test.tsx` Ruling 16
  (slider 40 now clamps to 64), `shieldEngine.test.ts` P5b (45 pt), and the zoom box test in `inkExtras.test.tsx`
  (48 pt, see below). Each now uses a value that proves the same thing in the new range.

## Passing runs (with the fix)

- **Vitest, HF1 block:** `npx vitest run src/engine/palm/shield.test.ts --maxWorkers=2 -t "HF1"`: **8 passed**
  (61 skipped).
- **`check-changed.sh`** (Prettier, ESLint `--cache`, incremental `tsc` for the four tsconfigs, `vitest related` on
  the 15 changed files): **PASS**. `vitest related` ran 150 files: **2317 passed | 2 expected fail**. The two
  expected fails are the existing `it.fails` cases in `src/test/faults/audio-and-archives.test.ts`.
- **E2E through the queue** (ticket 92, slot 2, started 16:16:07 UTC):
  `ci-slot.sh -p 5953 -r "$PWD" -c 'timeout 1500 bash /tmp/hf1/verify2.sh'`. The script ran `npm run build:e2e`, then
  `npx playwright test e2e/gestures-touch.spec.ts e2e/b13/settings.spec.ts e2e/b3x-ink-extras.spec.ts
  e2e/b6-images.spec.ts e2e/harness.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2`.
  Those specs cover finger scrolling, pan, pinch and palms, the Test Pad and palm settings, the zoom box, the crop
  overlay and the touch helpers.
  - Result: **118 passed, 4 skipped, 0 failed** (3.4 min).
  - The 4 skips come from the specs' own project conditions, not from this change: `gestures-touch.spec.ts:583`
    (@layout) on both projects, and on WebKit `gestures-touch.spec.ts:775` and `harness.spec.ts:142` (CDP,
    Chromium only).
  - An earlier run of the same command gave 117 passed and 1 failed: the first version of the new settings test, on
    WebKit ("Element is not attached to the DOM"). A viewport or theme change remounts the Test Pad canvas on WebKit,
    so the test now does the Test Pad drag before it opens the palm section and resizes.
- **Screenshots** (`.shots/HF1/`, WebKit, @2x), from the last step of the earlier queued run (the queue sets
  `E2E_PORT=5953` and `nice`), after the reorder: `SHOTS=1 NEN_TASK=HF1 npx playwright test e2e/b13/settings.spec.ts
  -g "HF1" --project=webkit-landscape --workers=1`, 1 passed. I opened and checked each one:
  - `webkit-landscape-hf1-palm-contact-80-light-landscape.png`: Settings › Gestures › Palm rejection (advanced) open,
    Contact size 80 pt, light, 1180×820.
  - `webkit-landscape-hf1-palm-contact-80-dark-portrait.png`: the same, dark, 820×1180.
  - `webkit-landscape-hf1-testpad-fingertip-scroll1.png`: Live gesture test pad after a 41.7 pt one-finger drag,
    with 1-Finger Scroll lit and no Palm Ignored chip.

## Crop overlay and zoom box

- **Zoom box** (`ZoomBoxPane.tsx:454-455`, `clampConfig('contactSizePt', device value)`): an existing test covered the
  cutoff. `inkExtras.test.tsx` "filters palm-sized touches on overview" used a 48 pt "palm" and failed after the fix
  (the camera moved). It now uses 104.2 pt, and the same test adds a 41.7 pt tap that must move the frame.
- **Crop overlay** (`CropOverlay.tsx:42-46`, `INPUT_CONFIG.contactSizePt.value`, the default only): no test covers the
  cutoff (its tests use 200 pt palms and 1 pt fingers, both unaffected). Checked by reading the code: it reads the
  config value, so it moves to 80 with the shield; a 200 pt palm is still ignored and a 41.7 pt finger can now start
  crop gestures. `CropOverlay.test.tsx` passes (in `vitest related`) and `e2e/b6-images.spec.ts` passes.
- Pre-existing boundary difference, unchanged: the shield rejects `> cutoff`, the crop overlay and the zoom box reject
  `>= cutoff`. Only a contact of exactly 80.0 pt differs.

## Stored device values (no migration, by decision)

A user who moved the Contact size slider before this fix stored a value from 32 to 56. It now clamps to the new minimum,
**64 pt**, which still lets every fingertip through (fingertips are at most about 63 pt) but treats a flat or large
finger above 64 pt as a palm. Reset gestures to defaults (or the Test Pad's reset) gives 80. Untouched sliders store
nothing and get 80.

## Known-issues proposal (text only; not edited)

> **KI (HF1): palm contact size not yet calibrated on a device.** The 80 pt cutoff (64–112) is derived from WebKit's
> source (width = 2 × `UITouch.majorRadius`) and developer reports of `majorRadius` steps; it has not been measured on
> an iPad. A user who moved the Contact size slider before HF1 now has 64 pt, which can reject large flat fingers.
> Next: read the HUD touch details on an iPad (finger, flat finger, palm, hand edge) and tune the default (H1).

## What Kavin should retest on the iPad (Safari tab, then the Home Screen app)

1. Inside a note, drag one finger: the page scrolls, and a quick flick keeps it gliding after release.
2. Two fingers: dragging pans the page; pinching zooms in and out.
3. Two-finger tap undoes; three-finger tap redoes.
4. One-finger tap on an item selects it; one-finger double tap on empty canvas toggles fit width; one-finger
   long-press opens the context menu (the default).
5. Write with the Pencil while resting the palm on the screen: no scrolling, no stray ink, no undo.
6. Settings › Gestures › Palm rejection (advanced): Contact size shows **80 pt** (if it shows 64, the slider was moved
   before; tap Reset gestures to defaults).
7. Settings › Gestures › Live gesture test pad: a one-finger drag lights **1-Finger Scroll**, not **Palm Ignored**.
8. With Show touch details on, a fingertip should read about 42–63 pt wide and a palm above about 83 pt; please send
   the numbers you see, which will calibrate the default.

## Commits

On `Kav-1n/ipad-hotfix`, on top of `8f1a050`, not pushed:

1. `08bc308` fix(input): palm contact size 80 pt (64–112) for iPad's 2 × radius contact width
2. `6edab18` test(input): real iPad contact sizes in shield, touch and Test Pad tests
3. `638ebcb` docs(adr): ADR-0006 §2 contact size is a diameter (80 pt, 64–112)
4. this note: docs(notes): HF1 hand-off
