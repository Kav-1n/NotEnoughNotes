# HF4b — finger scroll, pan, pinch and taps work every time on a real iPad (hotfix)

Date: 2026-12-09 (UTC). Branch `Kav-1n/ipad-hotfix-4b`, based on `68f6943` (live release `4c226b7` + HF2 test fix).
Not pushed, not merged.

## Outcome

Fixed. Under the iPad UIKit ~10.42 pt diameter step model (**unverified** on-device), finger scroll, two-finger pan,
pinch, two-finger hold, and two-/three-finger undo and redo taps now survive contact-size quantization and mid-gesture
fingertip flattening (within the finger limits below), while palms on down (≥ 93.8 pt), palms that land small and
grow past `contactSizePt + 12 pt` within 150 ms (e.g. 52.1 → 104.2 pt), slow palms that pass `contactSizePt + 21 pt`
after 150 ms (e.g. 114.6 pt, rolled back while `< penArrivalMs`), and resting palms while the Apple Pencil writes
remain rejected. Caveats: an 83.4 pt lander that flattens two steps to 104.2 pt within 150 ms is still dropped as a
palm, and a slow palm staying ≤ 109 pt after 150 ms is not rejected by size alone; on-device calibration (H1) is
needed to confirm the step size and tune the constants.

The Contact size slider keeps its existing range (**64–112 pt**) with its default moved from **80 pt** to **88 pt**
(exact midpoint of the range and between UIKit diameter steps 8 and 9). Legacy pre-HF1 stored rows (`< 64`) are
dropped on load so default **88 pt** applies (coordinator decision, reversing HF1's no-migration rule for that one
case); all other stored values (`64–112`, including `112`) are kept unchanged. No UI copy changed (checked
`src/ui/strings/en.ts` and `src/app/keyboard/SettingsRows.tsx`: no hint misleads). The Settings › Gestures live test
pad mounts the same engine and palm shield (`src/app/keyboard/testPad.ts:285-305`), so it uses the exact same rules
automatically.

## Root cause and full audit

### Most likely cause (unverified on device): Rule 1 contact-size cutoff (80 pt) + unconditional per-move re-check

- WebKit on iOS reports `PointerEvent.width` and `height` as **2 × `UITouch.majorRadius`**:
  - [`Source/WebCore/dom/ios/PointerEventIOS.cpp`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/dom/ios/PointerEventIOS.cpp)
    lines 114–115 (`m_width(2 * event.radiusXAtIndex(index))`, `m_height(2 * event.radiusYAtIndex(index))`).
  - [`Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm`](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm)
    lines 267 and 352 (`touchPoint.majorRadiusInWindowCoordinates = touch.majorRadius;`).
  - Apple UIKit documentation: [`UITouch.majorRadius`](https://developer.apple.com/documentation/uikit/uitouch/majorradius)
    and [`UITouch.majorRadiusTolerance`](https://developer.apple.com/documentation/uikit/uitouch/majorradiustolerance)
    note that `majorRadius` is an approximation that varies by `majorRadiusTolerance`.
- Working step model (**unverified** on-device; no public source found for the exact hardware step): on 132 pt/in
  (264 ppi) iPads such as iPad Air 5th gen, `majorRadius` steps by about **5.21 pt**, so `PointerEvent.width/height`
  arrives in discrete steps of about **10.42 pt**: `41.7, 52.1, 62.5, 72.9, 83.4, 93.8, 104.2, 114.6, ...`.
- Under HF1 (`contactSizePt = 80 pt` on down and on every `pointermove` in `src/engine/palm/shield.ts:365,383`):
  1. **Mid-gesture flattening killed scrolls, pans, pinches and holds:** a fingertip landing at `41.7–72.9 pt` flattens
     by 1–2 steps during a drag or pinch. Crossing a single step to **83.4 pt** exceeded `80 pt` in `touchMove`,
     reclassifying the live finger as a palm (`hooks.reclassifyAsPalm(id)`) and calling `rollback(c, true)`, which
     snapped the camera back to `c.before` — looking like "the scroll/pan/pinch did not work". For two-finger gestures
     either finger hitting `83.4 pt` on any single frame cancelled the whole gesture.
  2. **Multi-finger taps dropped one finger:** during a 2- or 3-finger tap, fingers land flatter than a single fingertip;
     if any finger landed at **83.4 pt** (or landed at `62.5–72.9 pt` and hit `83.4 pt` inside the 50 ms grazing
     buffer), that finger was rejected, turning a 2-finger undo tap into a 1-finger tap and a 3-finger redo tap into
     undo.

### What the audit checked and ruled out

- **Pen lockout (`penLockoutMs` 300, `PEN_STALE_MS` 2000, `router.ts` `penDownCount`):** `shield.ts:274-279` clears
  stale pens after 2000 ms; `router.ts` releases pen contacts on `pointerup`, `pointercancel`, `lostpointercapture`,
  window fallback listeners, `blur` and `visibilitychange`. iPad Air 5th gen (M1) has no Apple Pencil Hover, and
  finger-only gestures never trigger pen events. Ruled out as the primary cause.
- **Grazing buffer (`grazingMs` 50) and groups (`shield.ts:234-269`, `router.ts:1275-1318`):** held touches landing
  together join one group and replay merged in timestamp order (`down` before `move` before `up`). Ruled out for
  1-finger scroll, 2-finger pan/pinch and simultaneous taps. (One narrow edge case noted under Open issues: a second
  finger landing 51–75 ms after finger 1 while finger 1 lifts before finger 2's grazing window ends.)
- **24 pt Safari-tab edge guard (`shield.ts:281-287`, `router.ts:1113-1116`):** only affects touches within 24 pt of
  the left/right viewport edges (4% of 1180 pt landscape width). Ruled out for normal canvas gestures.
- **Pen arrival (`penArrivalMs` 750, `shield.ts:311-333`):** only fires on `pointerType === 'pen'` down/hover. Ruled out.
- **`pointercancel` (`cancelShortMs` 80, `router.ts` `endByCancel`, `shield.ts:410-423`):** `.viewport` sets
  `touch-action: none` (`src/engine/core/dom.ts:26`), `GestureTestPad.module.css:42` sets `touch-action: none`, and
  `router.ts:1110-1143` attaches non-passive `touchstart`, `touchmove`, `gesturestart`, `gesturechange`, `gestureend`
  calling `preventDefault()`. `isCanvasTarget` checks `dom.viewport.contains(target)`. Ruled out.
- **Recogniser timings (`multiFingerArrivalMs` 75, `tapMaxDurationMs` 240, `tapSlopPt` 12, `panSlopPt` 8,
  `pinchSlopPt` 8):** all generous for real touch input; `tapMaxDurationMs` is measured from `lastDownT`. Ruled out.
- **iPadOS system gestures (**unverified**):** `router.ts:1120` and `recognizer.ts:581` yield 3-finger touches when
  `textBoxFocused()` is true, but whether iPadOS sends `pointercancel` on a 3-finger tap in a Safari tab outside a
  focused editable is unmeasured on-device. Check the trace's `pointercancel` count on any failed 3-finger tap.
- **What Playwright WebKit emulation hid:** `e2e/support/fingers.ts` previously dispatched constant `width`/`height`
  across every event of a gesture (default `22 pt`, HF1 `41.7`/`52 pt`), never modelling UIKit's ~10.42 pt step
  quantization or mid-gesture flattening to `83.4 pt`.

## Rule and constants (with step-model justification)

| Constant | Value | Location | Rationale (UIKit ~10.42 pt diameter step model, **unverified** on-device) |
|---|---|---|---|
| `contactSizePt` | **88 pt** (range **64–112** unchanged) | `src/engine/input/config.ts:28`, `src/app/services/device/keys.ts:85` | Midpoint between step 8 (`83.4 pt`, +4.6 pt margin — flat finger/thumb on down, e.g. 2/3-finger taps) and step 9 (`93.8 pt`, −5.8 pt margin — palm on down). Exact midpoint of the 64–112 slider range. |
| `PALM_GROWTH_MARGIN_PT` | **+12 pt** (grown limit = `contactSizePt + 12`, **100 pt** at default) | `src/engine/palm/shield.ts:138` | Just over one 10.42 pt UIKit step above `contactSizePt`. At default 88 pt, `100 pt` sits between step 9 (`93.8 pt`, allowing a 72.9 pt fingertip to flatten by two full steps during a gesture) and step 10 (`104.2 pt`, catching a palm that lands small and settles past finger size). |
| `PALM_GROWTH_WINDOW_MS` | **150 ms** (from `Touch.startT`) | `src/engine/palm/shield.ts:145` | Covers the 50 ms grazing buffer plus 100 ms of initial gesture/camera claim — when a palm that lands small settles onto the glass. After 150 ms, `PALM_LATE_MARGIN_PT` applies (and pen rules 2 and 4 still apply). |
| `PALM_LATE_MARGIN_PT` | **+21 pt** (late cap = `contactSizePt + 21`, **109 pt** at default) | `src/engine/palm/shield.ts:152` | ~2 UIKit steps above `contactSizePt` (midway between 104.2 and 114.6 pt): keeps a flat finger reaching 104.2 pt mid-scroll while rejecting slow palms once they reach 114.6 pt. Rolls back only while `e.t - c.since < penArrivalMs` (750 ms); older scrolls end in place without a camera jump. |

## Proposed ADR-0006 §1–§2 amendment text

In `docs/adr/0006-input-gestures-platform-bridge.md` §2 (rule table row 1 and rationale bullet 1):

> **Rule table row 1 (111 characters, ≤ 120):**
> `| **Contact size:** palm if max(w,h) > limit on down, > limit+12 in 150 ms, > limit+21 later | 88 pt | 64–112 |`
>
> **Rationale bullet 1 (Contact size):**
> The limit is a diameter. WebKit on iOS sets `PointerEvent.width` and `height` to 2 × the touch radius
> (`m_width(2 * event.radiusXAtIndex(index))`, `Source/WebCore/dom/ios/PointerEventIOS.cpp` lines 114–115), and that
> radius is `UITouch.majorRadius` (`Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm` lines 267 and 352;
> https://github.com/WebKit/WebKit, `main`). Under our working step model (~5.21 pt radius / ~10.42 pt diameter steps;
> **unverified** on-device), fingertips arrive at 41.7–83.4 pt and flatten by 1–2 steps during a drag or pinch, while
> palms are assumed to land at 93.8 pt and above (H1 calibrates). 88 pt sits between step 8 (83.4 pt) and step 9
> (93.8 pt) at the midpoint of the 64–112 range. On move, size is re-checked against `limit + 12 pt` (100 pt at
> default) for 150 ms from down — keeping a 72.9 pt fingertip that flattens two steps to 93.8 pt while rejecting and
> rolling back a palm that lands small (e.g. 52.1 pt) and grows to 104.2 pt — and against `limit + 21 pt` (109 pt at
> default) thereafter so slow-settling palms reaching 114.6 pt are still caught, rolling back only while the claim is
> younger than `penArrivalMs` (750 ms) and ending older scrolls in place (HF4b).

## Files changed

| File | Change |
|---|---|
| `src/engine/input/config.ts` | `contactSizePt: entry(88, 64, 112)`; updated doc comment |
| `src/app/services/device/keys.ts` | `'palm.contactSizePt'` default `80 → 88` (range `64–112` unchanged) |
| `src/test/services.ts` | test device rule `testClampedRule(88, 64, 112)` |
| `src/engine/palm/shield.ts` | `PALM_GROWTH_MARGIN_PT = 12`, `PALM_GROWTH_WINDOW_MS = 150`; `touchMove` checks size only within 150 ms against `contactSizePt + 12` |
| `src/engine/palm/shield.test.ts` | New HF4b block (12 tests); updated down/move boundary assertions |
| `src/engine/palm/shieldEngine.test.ts` | New HF4b block (12 full-engine router+shield+recogniser tests); updated P5b palm size |
| `src/engine/input/config.test.ts` | Default `80 → 88` |
| `src/app/services/device/device.test.ts` | Default `80 → 88` |
| `src/app/keyboard/testPad.test.ts` | Reset-defaults assertion `80 → 88` |
| `src/engine/gestures/index.test.ts` | Palm size `81 → 94` |
| `e2e/support/fingers.ts` | Per-step `width`/`height` on `TimedTouchStep`, `widths` on `FingerDragOptions` & `FingerPinchTimedOptions`; `palmContact` default `96 × 104.2` |
| `e2e/gestures-touch.spec.ts` | New HF4b E2E test (10× growing-finger scroll/pan/pinch/undo/redo + palm rejection on all 3 projects); updated pre-existing 84 pt palm test to `96 × 104.2` |
| `e2e/b13/settings.spec.ts` | New HF4b Test Pad E2E test; updated HF1 slider default assertion `80 → 88` |

## Tests and fail-first proofs

### Fail-first on unfixed `68f6943` (new tests added before production edits)

- **Unit** (`npx vitest run src/engine/palm/shield.test.ts src/engine/palm/shieldEngine.test.ts --maxWorkers=2 -t "HF4b"`):
  **10 failed | 14 passed | 75 skipped**.
  - `shield.test.ts` (4 failed): 83.4 pt touch-down rejected (`expected 'reject' to be 'hold'`), live finger stepping
    41.7 → 83.4 → 93.8 rejected, held finger stepping 62.5 → 83.4 rejected, live finger after 150 ms rejected.
  - `shieldEngine.test.ts` (6 failed): growing-finger 1-finger scroll rolled back (`topPt` −24), 2-finger pan rolled
    back (−24), 2-finger pinch rolled back (zoom 0.93), 2-finger hold never fired `undo2`, 2-finger tap with 83.4 pt
    finger never fired `undo2`, 3-finger tap with 83.4 pt finger never fired `redo3`.
- **E2E gestures** (`E2E_PORT=5944 nice -n 10 npx playwright test e2e/gestures-touch.spec.ts -g "HF4b" --project=chromium-landscape --workers=2`):
  **1 failed** at line 611 (`topPt` expected `> 40`, received `0`).
- **E2E Settings Test Pad** (`E2E_PORT=5944 nice -n 10 npx playwright test e2e/b13/settings.spec.ts -g "HF4b" --project=chromium-landscape --workers=2`):
  **1 failed** at line 401 (`test-pad-chip-scroll1` `data-active="false"`, expected `"true"`).

### Passing runs after the fix

- **HF4b unit tests** (`npx vitest run src/engine/palm/shield.test.ts src/engine/palm/shieldEngine.test.ts --maxWorkers=2 -t "HF4b"`):
  **24 passed | 75 skipped (0 failed)**.
- **`check-changed.sh`** (ESLint `--cache`, incremental `tsc` on all 4 tsconfigs, `vitest related` on 151 affected
  test files): **2366 passed | 2 expected fail (0 failed)**; Prettier formatted `shieldEngine.test.ts` and re-verified
  clean across all 13 changed files.
- **Queued E2E run (initial pass):**
  - Ticket **153** failed on 2 tests (`e2e/gestures-touch.spec.ts:801`, "palm-sized contacts are rejected", on
    `webkit-landscape` and `chromium-landscape`) because the pre-existing `68 × 84` palm contact is now within the
    88 pt flat-finger band; updating it to `96 × 104.2` (matching `palmContact`) resolved both.
  - Ticket **154** (slot 2, started 2026-12-09 20:53:01 UTC): **69 passed, 24 skipped, 0 failed** (4.3 m).
  - The 24 skips are pre-existing project guards (`touchProjects` skipping `webkit-portrait` on older tests, `@layout`
    on full projects, and Chromium-only CDP tests on WebKit). The new HF4b tests ran and passed on all three projects
    (`chromium-landscape`, `webkit-landscape`, `webkit-portrait`).

### Changed existing tests and why

Every updated existing test preserves its original invariant; only the threshold / palm-size literals moved to match the
new 88 pt down cutoff and 100 pt grown-palm move cutoff:
- `src/engine/input/config.test.ts:38`, `src/app/services/device/device.test.ts:116`, `src/app/keyboard/testPad.test.ts:525`,
  `e2e/b13/settings.spec.ts:372-379`: default Contact size `80 → 88`.
- `src/engine/gestures/index.test.ts:790`: down palm size `81 → 94` (above 88 pt).
- `src/engine/palm/shield.test.ts`: Rule 1 down boundary `80/80.01 → 88/88.01`; move growth boundary `80/80.01 → 100/100.01`,
  `81 → 101`; HF1 block `83.4` is now `hold` (flat finger) with `93.8` added as `reject`, live growth palm `90 → 104.2`;
  P5a, timer-cancel, and Rule 4 easing-rollback growing palms `90`/`100` → `104.2`.
- `src/engine/palm/shieldEngine.test.ts:287`: P5b growing palm `90 → 104.2`.
- `e2e/support/fingers.ts:484-485` and `e2e/gestures-touch.spec.ts:811`: `palmContact` / palm tap `68 × 84 → 96 × 104.2`
  (84 pt is now in the flat-finger band ≤ 88 pt).

## Open issues

- **On-device calibration pending:** Kavin's Test Pad `w:` numbers and `.nentrace.json` trace were not yet forwarded
  when this hotfix completed. Once received, replay the trace through `router.inject` to confirm the ~10.42 pt step
  model and tune `88 pt` / `+12 pt` / `150 ms` if real hardware values differ.
- **Narrow grazing-buffer stagger corner case (audit finding):** if finger 2 lands 51–75 ms after finger 1 (after
  finger 1's 50 ms grazing buffer has already released, while still inside `multiFingerArrivalMs = 75 ms`) and finger 1
  lifts before finger 2's 50 ms grazing buffer finishes, finger 1 can fire `tap1` before finger 2 is released. Not
  changed in this hotfix to keep scope minimal; worth tracking if real traces ever hit it.

## What Kavin should retest on the iPad (Safari tab, landscape, then Home Screen app)

1. Open **Settings › Gestures**: Contact size must read **88 pt**. If it reads anything else, tap **Reset gestures to
   defaults** (this also resets the gesture and Pencil actions and all 8 palm sliders) or drag the slider to **88 pt**.
2. In a multi-page note, do each of these 10 times: one-finger scroll with a flat finger, two-finger pan, and pinch in
   and out. Then do a two-finger tap (undo) and a three-finger tap (redo) 10 times each. All should work.
3. Write for a minute with your hand resting on the glass. Also rest your hand first, wait two seconds, then write. The
   page must not move or jump, and there must be no stray marks.
4. If anything fails, repeat it on the Live gesture test pad and send the chip that lit, the HUD touch-details `w:`
   values (one decimal) for the finger, thumb and palm (at landing and when settled), and any `.nentrace.json` trace
   (especially `pointercancel` counts on failed 3-finger taps).
5. Repeat steps 2–3 in the **Home Screen app** (standalone mode).

## Fix round 1 (addressing `docs/notes/HF4b-review.md`)

### Changes

1. **Finding 1 (major) — late cap (`PALM_LATE_MARGIN_PT = 21`):**
   - `src/engine/palm/shield.ts`: after `PALM_GROWTH_WINDOW_MS` (150 ms), `touchMove` now enforces
     `cfg.contactSizePt + PALM_LATE_MARGIN_PT` (109 pt at default 88 pt, midway between 104.2 and 114.6 pt). Late
     reclassifications roll back the camera only while `e.t - c.since < cfg.penArrivalMs` (750 ms, matching `arrive()`);
     older scrolls end in place without a camera jump. `shield.test.ts:288` (52.1 → 104.2 at 160 ms) passes unchanged.
2. **Finding 2 (minor, coordinator decision) — legacy `< 64` migration:**
   - `src/app/services/device/store.ts`: on initial load (and cross-tab reload), a stored `palm.contactSizePt` row whose
     raw value is below `64` (the pre-HF1 32–56 scale) is dropped from IndexedDB so the code default (**88 pt**) applies.
     All values in `64–112` (including `112`) are kept unchanged. This reverses HF1's no-migration rule for that one
     case because HF4b's step model shows clamping a legacy row to `64 pt` rejects 72.9 and 83.4 pt fingers at down.
3. **Finding 4 (minor) — E2E & engine move-rule coverage:**
   - `e2e/gestures-touch.spec.ts`: scroll, pan and pinch 10× loops now step `72.9 → 83.4 → 93.8 pt`; added real-time
     in-page `setTimeout` cases for a post-window finger (`83.4 → 104.2 pt` after 150 ms stays a finger) and a slow palm
     (`62.5 → 114.6 pt` after 150 ms is rejected and rolled back).
   - `src/engine/palm/shield.test.ts` and `src/engine/palm/shieldEngine.test.ts`: added reviewer probe `a1` (62.5 → 72.9
     → 83.4 → 93.8 → 104.2 → 114.6 → 125 pt rejected and rolled back by 200 ms), `83.4 → 104.2 pt` at 400 ms staying a
     finger, palm passing 109 pt after > 750 ms ending scroll without a camera jump, and `72.9 → 93.8 pt` scroll/pinch.
4. **Finding 3 & Nits 7, 8, 9:**
   - Updated this note (unverified cause heading, dropped unverified "developer reports", marked 3-finger system
     gestures unverified, 111-char ADR table row with late cap, ticket 153 failures, finger/slow-palm caveats, updated
     retest steps).
   - Fixed stale references in `e2e/support/README.md:13` (`96×104.2 px`), `src/engine/palm/routerInvariants.test.ts:784-788`
     (`88`, `{94, 120}`), and `src/app/keyboard/testPad.test.ts:276` (`88 pt`).

### Fail-first proofs on `bd8e848` (before Fix round 1 production edits)

- `npx vitest run src/engine/palm/shield.test.ts src/engine/palm/shieldEngine.test.ts src/app/services/device/device.test.ts --maxWorkers=2 -t "HF4b"`:
  - `shield.test.ts`: **2 failed** (`a1` slow palm at 200 ms returned `'pass'`; >750 ms palm at 800 ms returned `'pass'`).
  - `shieldEngine.test.ts`: **2 failed** (`a1` slow palm by 200 ms produced `palms = []`; >750 ms palm produced `palms = []`).
  - `device.test.ts`: **failed** (legacy `< 64` `palm.contactSizePt` returned `64` instead of `88`).

### Mutation table (run in `/tmp/hf4b-mut`, deleted after completion)

| Mutant | Unit (`shield`, `shieldEngine`, `gestures`, `testPad`) | `shieldEngine.test.ts` | E2E `gestures-touch.spec.ts -g HF4b` (`chromium-landscape`) |
|---|---|---|---|
| a. `touchMove` back to `<= contactSizePt` | **caught** (8 failed) | **caught** (3 failed) | **caught** (`:611`, topPt 0) |
| b. `PALM_GROWTH_MARGIN_PT = 0` | **caught** (6 failed) | **caught** (3 failed) | **caught** (`:611`, topPt 0) |
| c1. window removed (`early = true`) | **caught** (6 failed) | **caught** (2 failed) | **caught** (`:792`, `palm` on late finger) |
| c2. no move check (`return 'pass'`) | **caught** (14 failed) | **caught** (4 failed) | **caught** (`:718`, `drag1` instead of `palm`) |
| d. no camera rollback on move palm | **caught** (7 failed) | **caught** (2 failed) | survived (caught by `shieldEngine` & `shield`) |
| e. late cap removed (`bd8e848` behaviour) | **caught** (4 failed) | **caught** (2 failed) | **caught** (`:803`, `drag1` instead of `palm`) |

Every mutant is caught by at least `shieldEngine.test.ts` (2–4 failures each), and 5 of 6 are also caught directly by
the HF4b E2E spec.

### Queued gate (Fix round 1)

- **Ticket 170** (slot 1, started 2026-12-09 22:24:34 UTC):
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5944 -r "$PWD" -c 'timeout 2700 dbus-run-session -- sh -c "npx vitest run src/engine/palm src/engine/gestures src/engine/input src/app/services/device src/app/keyboard/testPad.test.ts --maxWorkers=2 && npm run typecheck && npm run lint && npm run build:e2e && npx playwright test e2e/gestures-touch.spec.ts e2e/b13/settings.spec.ts e2e/harness.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2"'`
  - Unit (15 files): **493 passed, 0 failed** (7.05 s)
  - Typecheck (all 4 tsconfigs): **PASS**
  - Lint (`eslint . --max-warnings 0`): **PASS**
  - E2E (`chromium-landscape`, `webkit-landscape`, `webkit-portrait`): **69 passed, 24 skipped, 0 failed** (4.5 m)
- Note: earlier ticket 167 caught a `tsconfig.node.json` `dispatchEvent` cast in `e2e/gestures-touch.spec.ts`, and
  local ESLint caught an `@typescript-eslint/no-unnecessary-condition` narrowing on `dropLegacyContactSize` in
  `store.ts`; both were fixed before ticket 170.
