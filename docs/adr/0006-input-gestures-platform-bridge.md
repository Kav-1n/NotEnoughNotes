# ADR-0006: Input, gestures, layout classes and platform bridge

- **Status:** accepted (A4 review may amend; H1 calibrates the palm thresholds on real iPads) · Amended 2026-12-06 (A4)
- **Amended:** 2026-12-06 (coordinator, after D2): bare `R` runs `palette.radial` in the editor outside editable
  elements (at the pointer when known, else the canvas centre); PRD §6.3 lists it with the other bare keys
- **Date:** 2026-12-06
- **Deciders:** coordinator
- **Inputs:** `docs/research/ipad-ux-gestures.md` (R3 §3 Pencil rules, §4 gesture inventory, §5 system conflicts and
  thresholds); `docs/research/web-pencil-platform.md` (R4a §1 Pointer Events, §4 latency, §5 Scribble and browser
  interference, §6 palm rejection); `docs/research/native-hybrid-delivery.md` (R4b §2 shell, `PencilShellPlugin`);
  PRD §5.13 `TOOL`, §5.14 `GEST`, `INK-2`, `INK-3`, `INK-6`, `HIST-1`, §6 gesture and shortcut map; ADR-0001 §5
  (the shell seam); ADR-0002 §1–§3, §5–§9; ADR-0003 §1 (defaults), §2 `prefs`, §9 device-only state; ADR-0004 §12–§13
  (flush on hide, native auth); ADR-0005 §4 (TipTap); ADR-0007 §4 (property tests, `pen`/`fingers` helpers); D2
  width classes (`docs/task-specs/D2.md`, `docs/design/ia.md`)

## Context
- Writing feel and "never a stray mark" depend more on how the app arbitrates pen, fingers, palms and the system
  than on rendering. WebKit gives us Pointer Events with pressure and tilt, coalesced and predicted samples, pen
  hover on supported iPads, and `touch-action`/`preventDefault()` to own touches (R4a §1). It does not give web
  content UIKit's palm rejection for touches, Pencil double-tap or squeeze, haptics, or edge-gesture deferral
  (R4a §6, R4b).
- iPadOS reserves system gestures: Home and the app switcher from the bottom edge, Control Centre and Notification
  Centre at the top, Slide Over and Stage Manager, the bottom-corner Quick Note and screenshot swipes, 3-finger text
  editing gestures, 4/5-finger multitasking gestures, and the window controls in the top-left 72×44 pt (R3 §5).
  Safari tabs add edge back/forward swipes, page pinch-zoom, text selection, callouts and Scribble on editable
  elements (R4a §5).
- R3 and R4a disagree on two palm thresholds (contact-size limit, pen cooldown). The PRD fixed the visible gesture
  map (§6) and left the palm thresholds to this ADR.
- Everything must be testable without an iPad (ADR-0007): Playwright can synthesise pen and multi-touch input, and
  real-device behaviour comes back as recorded traces from H1.

**Units.** In this ADR **pt means screen points** (iPad points = CSS px) unless written **page pt** (PDF points,
ADR-0002 §5). Times are in ms. Every number is a tunable default with a range (§11).

## Decision

### 1. Input pipeline (`engine/input`)
> Amended 2026-12-06 (A4 F10): each non-palm contact holds one scheduler contact token, released idempotently.
> Amended 2026-12-06 (A4 F15): one-finger selection drags and taps pass through the palm shield first.
> Amended 2026-12-09 (HF4c): gesture timers, late palm reclassification and the ends on blur, hidden page or tool
> switch use the event clock: the latest event timestamp plus the time since it was handled (a timestamp more than
> 10 s older than the latest restarts it). A grazing buffer ends when `performance.now()` reaches its latest touch's
> timestamp plus the buffer, and never more than one buffer length after that touch is handled.
> Amended 2026-12-10 (HF7): the engine presses a button inside the viewport marked `data-nen-canvas-control` on a finger
> or Pencil tap and drops the platform click that may follow (Canvas controls, below).

- One `InputRouter` per editor engine, attached to `.viewport` (ADR-0002 §6):
  - `pointerdown/move/up/cancel`, `pointerover/out/leave` (hover) and `lostpointercapture`; pointer capture on
    down for pen and mouse;
  - non-passive `touchstart/touchmove/touchend/touchcancel` on the ink surface, used only to call
    `preventDefault()` (stops native scrolling, page zoom, callouts, text selection, Scribble and edge swipes);
  - WebKit `gesturestart/gesturechange/gestureend` on `.viewport`, always `preventDefault()`ed; their `scale` is
    used only for trackpad pinch while no touch is down;
  - non-passive `wheel`: scroll; with `ctrlKey` or `metaKey` (trackpad pinch arrives this way too): zoom around the
    pointer;
  - `contextmenu`, `selectstart` and `dragstart` are prevented on the surface; a `contextmenu` from a mouse or
    trackpad opens our context menu at the pointer.
- Every contact gets a record (`pointerId`, `pointerType`, times, positions, `width`/`height`) and a **claim**:
  `pending → tool | gesture | palm | cancelled`. Claims change only as §2–§3 define. **When a contact is
  reclassified as palm, everything it did is rolled back** (provisional ink discarded, pan/zoom reverted).
  Amended 2026-12-09 (HF4d): since HF4b, a palm caught by size after the 150 ms growth window (§2) rolls back pan/zoom
  only while its claim is younger than `penArrivalMs` and otherwise ends an older scroll in place; HF4b-review R1
  extends that guard to palms caught within the window. Relaxed touches (§2, HF4d) only drive camera scroll, pan and
  pinch.
- Coordinates: client → viewport (rect cached, refreshed by `ResizeObserver` and on visual-viewport changes) →
  page-local page pt through the camera (ADR-0002 §5). Samples follow ADR-0002 §7 (coalesced events with the
  `[event]` fallback, float angles, `twist` only once non-zero values are seen, the USB-C `pressure: 0` rule).
- **Routing by pointer type:**
  - **Pen** → always the active tool, except on a canvas control (below). A pen-down ends every touch gesture at once
    (no momentum, no tap fires), and touches that are down at that moment become palm (§2). New touches are ignored
    while the pen is down or hovering and during the cooldown after.
  - **Touch** → palm shield (§2), then the gesture recogniser (§3), or the active tool in Draw mode.
  - **Mouse/trackpad** → left button = active tool, except on a canvas control (below); middle button, or left drag
    while Space is held = pan; wheel = scroll; ctrl/⌘ + wheel and trackpad pinch = zoom; right click = context menu.
- **Canvas controls.** The `preventDefault()` on `touchstart` (above) also cancels the platform click that would follow
  a finger or Pencil tap, so the end card's buttons in `.column-footer` did nothing in the iPad Home Screen app. The
  engine presses a button inside the viewport marked `data-nen-canvas-control` (`engine/input/canvasControls.ts`)
  instead, with one `click()` on the control under the contact's down point, so a lift up to `tapSlopPt` outside the
  control still presses it.
  - A 1-finger tap presses it in Scroll, Draw and Nothing modes (§3). A pen down on it takes the `control` route (no
    tool, no pointer capture, no ink) and presses it on a lift within `tapSlopPt` (12 pt) and before `longPressMs`
    (450 ms); a drag past slop, a longer hold or a cancel presses nothing. A primary mouse down takes the same route and
    keeps its own platform click.
  - A capture-phase `click` listener on `.viewport` drops any click on the control other than the engine's own while a
    touch or pen contact on it is down (at most 10 s) and for 700 ms after that contact ends or the engine presses it,
    so a tap clicks once even where the platform still sends its own click.
  - Unchanged: the touch listeners above (`touchGuard` in `engine/input/router.ts`); finger drags, pans and pinches that
    start on a control keep their behaviour and press nothing; a shield palm, a relaxed touch (§2, HF4d), a touch in the
    pen lockout, a touch whose tap another feature owns (B5's armed text-box handle) and a system-cancelled touch never
    press; keyboard, VoiceOver (not yet checked on a device), mouse and script clicks pass the filter at any other time.
  - Only the end card's two buttons (`features/templates/ui/AddPageEndCard.tsx`) carry the attribute; a future button
    inside the viewport needs it too. A control placed over a page also needs a `controlAt` guard before the selection
    interceptor (`engine/input/router.ts`) and Draw mode's `claimTool` (`engine/gestures/recognizer.ts`): the card
    avoids both only because no page lies under it (`docs/notes/HF7.md` decision 2).
- **Selections are direct.** In every 1-finger mode, a touch that starts on the current selection (inside its
  bounds or on a handle) moves or transforms it, and a tap on it opens its action bar. Such touches still pass
  through the palm shield (§2) first: they wait out the grazing buffer like any touch, and a move or transform is
  reverted if the contact is reclassified as palm.
- Finger drawing (Draw mode) and mouse drawing use velocity-simulated pressure (ADR-0002 §7).
- **Lifecycle safety.** If the page is hidden, the window blurs or pointer capture is lost mid-stroke, the stroke
  ends exactly as on `pointercancel` (§2), so visible ink is never silently dropped.
- **Contact tokens.** Every contact that is not palm takes one token from the scheduler,
  `const release = scheduler.beginContact()` (ADR-0002 §3), so background lanes pause while a pen or finger is down.
  `release` is idempotent and is called on palm reclassification (§2), `pointerup` or `pointercancel`, and for every
  open token on `engine.destroy()`, window `blur` and `visibilitychange → hidden`. A lost `pointerup` can therefore
  never leave the scheduler paused. Amended 2026-12-10 (HF7b): a pen or mouse contact on a canvas control (above) takes
  no token, like an ignored one.
- Budgets (INK-2): ≤ 4 ms p95 per input event including wet ink; no per-sample allocations beyond the sample
  buffers (pooled). With the diagnostics flag on, the router records input traces (ADR-0002 §1) that replay
  deterministically.

### 2. Palm shield (`engine/palm`)
> Amended 2026-12-06 (A4 F10): palm reclassification releases the contact's scheduler token.
> Amended 2026-12-06 (A4 F15): selection touches are classified like any other touch.
> Amended 2026-12-09 (HF4b): Contact size 88 pt; on move, size is checked against limit + 12 pt for 150 ms from the
> down, then limit + 21 pt; stored values below 64 are dropped (§11).
> Amended 2026-12-09 (HF4d): outside the 1500 ms pen window in Scroll/Nothing modes, size relaxes to 112/124/133 pt
> for camera scroll/pan/pinch only; relaxed touches never tap, hold, or claim tools/interceptors.
> Amended 2026-12-09 (HF4c): a touch that is palm by size when it lands also drops as palm every touch still in the
> grazing buffer if the oldest of them landed at most 75 ms (`multiFingerArrivalMs`) before it; live touches stay.
> While a palm is down, a touch landing at most 75 ms after the last touch made palm by size when it landed is made
> palm by size too. When the system cancels a touch still in the grazing buffer, the touches buffered with it are
> dropped too, not as palm.

**1-finger mode** (device-only, ADR-0003 §9): `scroll` (default) | `draw` | `nothing`. Two-finger pan and pinch and
multi-finger taps work in every mode. On a device where no pen has ever been seen (`penSeen` false), the first
1-finger drag on the canvas with an ink tool shows a one-time tip, "Drawing with your finger? Turn on Draw with
finger", with a button that switches the mode (ONB-2). The first pen event sets `penSeen` for good.

**Rules** (device-only tunables; the Test Pad shows each contact's live classification, §10):

| Rule | Default | Range |
|---|---|---|
| **Contact size:** palm if max(w,h) > limit on down, > limit+12 in 150 ms, > limit+21 later | 88 pt | 64–112 |
| **Pen window:** strict contact size applies while the pen is active and for this long after | 1500 ms | 500–5000 |
| **Pen lockout:** touches that start while the pen is down or hovering, or within the cooldown after it lifts or leaves hover range, are palm | 300 ms | 100–600 |
| **Grazing buffer:** a new touch stays `pending` this long; it cannot pan, draw or tap until it survives | 50 ms | 0–120 |
| **Pen arrival:** touches still down when the pen touches down or starts hovering become palm; pan/zoom from those that started less than this long ago is rolled back (120 ms ease, instant with reduced motion) | 750 ms | 300–1500 |
| **Cancelled strokes:** on `pointercancel`, discard a stroke shorter than | 80 ms | 40–200 |
| **Corner swipes:** on `pointercancel`, discard a stroke that started this close to a bottom corner | 48 pt | 24–96 |
| **Edge guard** (Safari tab only): `touchstart` this close to the left or right edge is `preventDefault()`ed | 24 pt | 16–32 |
| **Draw-mode handover:** a second finger within this time of the first finger's down cancels the provisional finger stroke and starts a 2-finger gesture; later second fingers are ignored until the first lifts | 250 ms | 150–400 |

Rationale:
- **Contact size.** The limit is a diameter. WebKit on iOS sets `PointerEvent.width` and `height` to 2 × the touch
  radius (`m_width(2 * event.radiusXAtIndex(index))`, `Source/WebCore/dom/ios/PointerEventIOS.cpp` lines 114-115),
  and that radius is `UITouch.majorRadius` (`Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm`
  lines 267 and 352; https://github.com/WebKit/WebKit, `main`). Under our working step model (about 5.21 pt radius /
  about 10.42 pt diameter steps; **unverified** on-device), fingertips arrive at 41.7–83.4 pt and flatten by 1–2 steps
  during a drag or pinch, while palms are assumed to land at 93.8 pt and above. 88 pt sits between step 8 (83.4 pt) and
  step 9 (93.8 pt) at the midpoint of the 64–112 range. On move, size is re-checked against `limit + 12 pt` (100 pt at
  default) for 150 ms from down — keeping a 72.9 pt fingertip that flattens two steps to 93.8 pt while rejecting and
  rolling back a palm that lands small (e.g. 52.1 pt) and grows to 104.2 pt — and against `limit + 21 pt` (109 pt at
  default) thereafter so slow-settling palms reaching 114.6 pt are still caught, rolling back only while the claim is
  younger than `penArrivalMs` (750 ms) and ending older scrolls in place (HF4b). The first default, 40 pt, rejected
  every fingertip on a real iPad (HF1). H1 calibrates with the Test Pad and traces and may move the default within the
  range.
- **Pen window and relaxed touches (HF4d).** Under the iPad UIKit about 10.42 pt diameter step model (**unverified**
  on-device), flat fingertips and palms overlap at 93.8–104.2 pt. While the pen is down or hovering and for
  `penWindowMs` (1500 ms) after the last pen event — or anywhere in Draw mode — strict `contactSizePt` limits apply
  for the touch's whole life. Outside the pen window in Scroll or Nothing mode, the cap relaxes to the slider maximum
  (112 pt at down, 124 pt within 150 ms, 133 pt later) so flat fingers scroll and pinch reliably while whole hands are
  still rejected. Any touch that survives only under the relaxed cap is marked relaxed and may drive camera scroll,
  pan, and pinch only: taps, double taps, long presses, and 2-, 3- and 4-finger taps and 2- and 3-finger holds with a
  relaxed member do nothing, and interceptor or tool claims reject the touch as a `'size'` palm without scrolling.
  `penWindowMs` is not one of the eight `palm.*` device overrides (§11) and has no Settings control.
- **Pen lockout.** 300 ms (R4a) over 180 ms (R3): a palm-triggered undo is worse than a missed deliberate 2-finger
  tap right after writing, which the user simply repeats.
- **Grazing buffer.** 50 ms is imperceptible at pan start but lets a palm grow past the limit or the pen arrive
  first. Movement during the buffer is applied when the touch survives, so no scroll distance is lost.
- **`pointercancel`** means iPadOS took the touch for a system gesture or WebKit gave up. Short strokes and strokes
  that start near a bottom corner are Quick Note or screenshot swipes and are discarded; any other stroke commits
  its visible ink up to the last sample, so deliberate writing is never lost.
- **WebKit Bug 284852** (coalesced events lost after a palm contact): the `[event]` fallback keeps strokes
  continuous; Q1 measures the effect.
- The **20 pt perimeter band** holds no controls or app triggers (PRD §6), so edge system gestures never collide
  with ours.
- **Reclassification** as palm rolls back what the contact did (§1), including a selection move or transform, and
  releases its scheduler contact token (§1). Amended 2026-12-09 (HF4d): since HF4b, pan/zoom of a palm caught by size
  after the 150 ms growth window is rolled back only while its claim is younger than `penArrivalMs`, as on pen arrival;
  an older scroll ends in place without a jump. HF4b-review R1 applies the same guard within the window, where a palm
  that lands small during a running one-finger scroll joins that scroll's claim and inherits its start time and rollback
  point: once the scroll is `penArrivalMs` old, the palm ends it in place instead of undoing the whole scroll. Relaxed
  touches (HF4d) only drive camera scroll, pan and pinch.

### 3. Gesture recogniser (`engine/gestures`)
> Amended 2026-12-07 (wave 3a, B12 J11): the 1-finger tap invokes an action at `ctx.point`; owners handle what
> lies under it through `ItemKind.onTap?` (ARCHITECTURE §6.5).
> Amended 2026-12-09 (HF4c): a 1-finger tap waits while a touch that landed after its down, before its lift and
> within 75 ms is still in the grazing buffer (§2). If that touch is let through, the two make one 2-finger gesture
> (a staggered 2-finger tap undoes once, unless either touch is relaxed, §2 HF4d); if not, the tap fires just after that
> buffer was due to end, not before 75 ms and at most one buffer length late. A second touch hands a 1-finger touch that
> started in an edited text box to the shield and the recogniser, at its latest point and the second touch's time.

A pure state machine, `(state, event, config) → (state, effects)`, with no DOM access, fed with surviving touch
contacts by the palm shield. Effects are camera changes, action invocations (§5), hit-test requests and HUD text.

| Gesture | Recognised when | Default (gesture-map key → action) |
|---|---|---|
| 1-finger drag (Scroll mode) | moves > 8 pt (pan slop) after the grazing buffer | pan, momentum on release |
| 2-finger drag / pinch | 2 contacts; either moves > 8 pt or their distance changes > 8 pt | pan + zoom around the midpoint, no rotation, range per ADR-0002 §5 |
| 2-finger tap | contacts arrive within 75 ms, all lift within 240 ms of the first down, none moves > 12 pt, `maxConcurrentFingers === 2` | `touch.tap2` → `history.undo` |
| 3-finger tap | the same with 3 contacts | `touch.tap3` → `history.redo` |
| 2/3-finger double tap | the same tap again, starting within 300 ms of the first lift | `touch.doubleTap2/3` → `none` |
| 2/3-finger hold | contacts stay within 12 pt for 600 ms | `touch.hold2/3` → undo/redo, repeated every 120 ms while held; HUD "Undo ×3" |
| 4-finger tap (P1) | 4 contacts, stationary, same timing | `touch.tap4` → `none` (`view.focusToggle` when enabled) |
| 1-finger long-press | < 10 pt drift for 450 ms; no pen down, hovering or in cooldown | `touch.longPress1` → `menu.context` |
| 1-finger tap | ≤ 240 ms (< 450 ms on a canvas control), ≤ 12 pt, no second contact within 75 ms | tap action (below) |
| 1-finger double tap on empty canvas | second tap within 300 ms and 24 pt; not in Draw mode | fit-width ↔ previous zoom (ADR-0002 §5) |

- `maxConcurrentFingers` (most contacts down at once) decides the tap kind. A contact that arrives more than 75 ms
  after the first makes the gesture a pan/pinch candidate, never a tap. A palm reclassification, any pen event or
  movement past slop cancels pending taps, holds and long-presses.
- When the undo/redo variant is **Double**, the single-tap key maps to `none` and the double-tap key to the action,
  so a single tap waits for nothing; **Single** fires on lift.
- **1-finger tap:** B12 invokes `text.insertAt` when the active tool is Text, otherwise `selection.selectAt`, with
  `ctx.point`; a missing action does nothing. Opening a link (finger only, `rel="noopener"`, http/https/mailto),
  selecting an item, starting text editing and clearing the selection belong to those actions' owners (B3s, B5)
  through `ItemKind.onTap?`. The 1-finger double tap toggles zoom only when both taps hit empty canvas, never in
  Draw mode or with the Text tool; the first tap is never delayed. No delay beyond the 75 ms arrival window, unless
  a touch that landed within it, before the lift, is still in the grazing buffer (§2); then the tap waits for it.
  Amended 2026-12-10 (HF7): a tap on a canvas control (§1) presses it instead of invoking `text.insertAt` or
  `selection.selectAt`, in every 1-finger mode (in Draw mode only where no page lies under it), as does a slower tap
  within `tapSlopPt` that lifts before `longPressMs` (450 ms); a press never pairs into a double tap and blurs an edited
  text box first.
- **Momentum** when the release velocity over the last 80 ms exceeds 0.05 pt/ms: `v *= 0.998^dt`, rubber-band
  overscroll 0.55 and a 300 ms spring back (ADR-0002 §5). Reduced motion: none of these. **Pinch snap (P1):** a fast
  pinch-in ending below 90% of fit-width snaps to fit-width (synced, default on).
- Each hold repeat is one undo step; every undo and redo is announced through the live region (§9), the same as
  from the toolbar or keyboard (`HIST-1`).
- **While a text box is being edited** (ADR-0005 §4):
  - 1-finger touches that start inside the editor are not `preventDefault()`ed and reach the recogniser only when
    a second touch lands (the two then form a 2-finger gesture), so WebKit places the caret and shows selection
    handles and the loupe. The editor element gets
    `touch-action: manipulation`; B5 verifies caret and selection under `.viewport { touch-action: none }`.
  - 3-finger touches are yielded to iPadOS (its undo/redo/clipboard gestures and HUD); the recogniser ignores them.
  - 2-finger touches go to the recogniser as usual (pinch, pan, 2-finger tap undo). Amended 2026-12-09 (HF4c): if either
    touch is relaxed (§2, HF4d), they only pinch or pan.
  - A touch outside the editor blurs it first and is then handled normally.
  - **Undo stays notebook-wide:** the text feature intercepts `beforeinput` with `inputType` `historyUndo` or
    `historyRedo` (3-finger swipe, the HUD, shake, the software keyboard's undo key, the Edit menu), calls
    `preventDefault()` and runs `history.undo`/`history.redo`. ⌘Z and ⇧⌘Z are taken by the keymap (§5) before
    ProseMirror sees them. B5 verifies the events in WebKit; H1 on a device.

### 4. Apple Pencil
> Amended 2026-12-06 (A4 F7): a draw-and-hold snap is two `history.run` calls, so undo takes two steps.

- **Telemetry** per ADR-0002 §7. **Hover** (`pointermove` with `buttons === 0` on hover-capable iPads) drives the
  hover preview (nib footprint at the current width and colour, eraser ring at the eraser size; device setting,
  default on), tool cursors, the pen lockout (§2) and the last pen position for palettes.
- **Scribble-to-erase** (`INK-6`; ballpoint, fountain, fineliner and pencil, not the highlighter; synced, default on;
  detector in `ink/scribble.ts`). When a pen stroke ends it is a scribble only if **all** hold: ≥ 3 direction
  reversals (turning angle > 150° on the filtered path) within some 700 ms window; path length ≥ 4 × its bounding-box
  diagonal; and it crosses existing strokes whose own bounding boxes lie ≥ 50% inside the scribble's box inflated by
  4 pt. Then the scribble is not committed, those strokes are erased with stroke-eraser semantics as **one undo
  step**, and a 150 ms fade shows what went (instant with reduced motion). Otherwise it is ink (a scribble over
  nothing is shading). A handwriting corpus (`m`, `w`, `M`, `W`, `N`, `z`, cursive words, `t`-crosses, underlines,
  hatching) must produce zero erases.
- **Draw-and-hold** (synced: on, 450 ms, range 300–1000): when the pen stays within 4 pt for the delay before
  lifting, pen tools run shape recognition (ADR-0002 §7) on the stroke so far. If a shape is recognised and passes
  the size gate (ADR-0002 §7, amended 2026-12-09 by HF3), the stroke morphs into it over 120 ms (instant with reduced
  motion) and the native shell fires `triggerCanvasHaptic('alignment')`; moving on before lifting adjusts the shape
  (line end, rectangle corner, ellipse corner). If nothing is recognised, nothing happens. Letters and words never
  snap; a stroke whose fit is too small stays as drawn. The highlighter snaps to a straight line, locking to
  0°/90° within ±5° (`INK-3`). Erasers and lasso ignore holds. Circle-to-lasso is not in v1. **History:** when a
  stroke snaps, the raw stroke commits in one `history.run`, then the shape replaces it under the same `strokeId` in
  a second `history.run` (ADR-0003 §7). Undo therefore first restores the raw stroke, then removes it (`SHP-1`).
- **Double-tap and squeeze** (native shell only, `GEST-5`): the shell forwards `UIPencilInteraction` events through
  the bridge (§8) with the user's iPadOS preferred action. The synced override `prefs.pencil.doubleTap` /
  `squeeze` is `system` (default) | `eraserToggle` | `previousTool` | `colorPalette` | `radialPalette` | `off`.
  `system` maps the preferred action: switch eraser → `tool.toggleEraser`; switch previous → `tool.previous`; show
  colour palette → `palette.colors`; show ink attributes → `tool.options`; show contextual palette →
  `palette.radial` at `hoverPose` (else at the last pen position); run system shortcut and ignore → nothing (B15
  checks the enum names against the SDK).
- **Web equivalents** (`TOOL-3`): the toolbar's Previous-tool button and the `X` key run `tool.previous`; the
  **radial palette** (6 slots, contents defined by B3, clamped inside the safe area) opens from a long-press on the
  Previous-tool button, from a 1-finger canvas long-press when `touch.longPress1 = palette.radial`, and from squeeze
  in the native shell.
- **Haptics:** `bridge.triggerCanvasHaptic('alignment' | 'pathCompleted', point)` in the native shell (Pencil Pro
  `UICanvasFeedbackGenerator`). Amended 2026-12-09 (HF3): where `capabilities.haptics` is false (the web), an
  `'alignment'` haptic from a draw-and-hold snap shows a lavender ring at the tip in the screen-space overlay
  (`engine/overlay/tipPulse.ts`): 16 → 52 px over 280 ms, `--border-accent` with a hairline, `aria-hidden`,
  `pointer-events: none`, removed when done; under reduced motion a fixed 36 px ring that only fades. It is never
  ink, history or a tile render.
- **Barrel roll:** `twist` steers the fountain and highlighter nib once non-zero values are observed (the WebKit
  flag is off by default, Bug 298276). The shell does not stream per-sample native touch data in v1 (the bridge is
  too slow for 240 Hz); B15 checks whether WKWebView exposes `twist`.

### 5. Action registry and keyboard (`engine/actions`, `app/keyboard`)
> Amended 2026-12-06 (A4 F15): `Action.icon` is a `string`, so `engine` never imports `ui/`.
> Amended 2026-12-07 (wave 3a; B12 J5, J10, J12; B5 T17; B4 N2): `point` is in client coordinates; added ids;
> Space-held pan is `view.panHold`; Escape chain and keymap rules.
> Amended 2026-12-07 (wave 3b; B3x X9; B6 I2, I5, I9; B8 A9, A13; C1 rule 7): added ids; clipboard chords.
> Amended 2026-12-08 (B3s-fix ruling 11): added `selection.moveHere`.

Every command is an action, invoked the same way from the toolbar, menus, the radial palette, gestures, the Pencil
bridge, the keymap and the cheat sheet, so labels, disabled states and announcements match everywhere (`HIST-1`).

```ts
interface Action<A = void> {
  id: ActionId;                       // 'history.undo', 'tool.select:pen', 'preset.apply:3', …
  title: string;                      // label for buttons, menus, cheat sheet, aria-label
  icon?: string;                      // icon name; `ui` maps it to a Lucide icon, so `engine` never imports `ui/`
  group: 'history' | 'tools' | 'presets' | 'edit' | 'view' | 'pages' | 'find' | 'notebook' | 'app' | 'text';
  shortcuts?: Shortcut[];             // PRD §6.3 defaults
  inEditable?: boolean;               // also runs while focus is in an editable element
  displayOnly?: boolean;              // shortcut shown, handled natively (⌘B/⌘I/⌘U in a text box)
  enabled(ctx: ActionContext): boolean;
  checked?(ctx: ActionContext): boolean;
  run(ctx: ActionContext, args: A): void | Promise<void>;
}
interface ActionContext {
  screen: 'library' | 'editor' | 'settings' | 'onboarding';
  source: 'toolbar' | 'menu' | 'radial' | 'gesture' | 'pencil' | 'keyboard' | 'palette';
  point?: { x: number; y: number };   // client coordinates (clientX/clientY): positional actions, menus, palettes
}
```
- `engine/actions` defines `Action`, `ActionContext` and `ActionRegistry` (no engine instance needed). `app/` creates
  **one registry** at start-up and registers app and feature actions; each editor engine registers its own
  (history, tools, presets, width, zoom, pages, edit, palettes) on creation and removes them on destroy.
- **Initial ids:** `history.undo`, `history.redo`; `tool.select:<toolId>`, `tool.previous`, `tool.toggleEraser`,
  `tool.options`; `preset.apply:<1–9>`; `width.decrease`, `width.increase`; `view.zoomIn`, `view.zoomOut`,
  `view.zoomFit`, `view.zoom100`, `view.focusToggle`, `view.sidebarToggle`; `page.next`, `page.prev`,
  `page.insertAfter`, `page.delete`; `edit.cut`, `edit.copy`, `edit.paste`, `edit.duplicate`, `edit.delete`,
  `edit.selectAll`; `find.open`, `find.next`, `find.prev`; `notebook.new`; `menu.context`, `palette.radial`,
  `palette.colors`; `help.shortcuts`; `text.bold`, `text.italic`, `text.underline` (display-only shortcuts); `none`.
- **Added ids (wave 3a; each owner's spec holds the full table):** B3 `preset.next`, `page.clear`,
  `toolbar.dockOptions`; B3s `selection.cancel`, `selection.clear`, `selection.selectAt`, `selection.nudge:<dir>`,
  `selection.nudgeFar:<dir>`, `selection.recolor`, `selection.reweight`, `selection.moveTo`, `selection.moveHere`,
  `selection.moveToPage`, `selection.rotate90`, `selection.scale`; B4 `page.insertBefore`, `page.paperTemplate`,
  `page.duplicate`, `page.moveUp`, `page.moveDown`, `page.reorder`, `page.goTo`, `page.toggleBookmark`,
  `page.navigatorToggle`, `page.toggleRightMargin`; B5 `text.insertAt`, `text.stopEditing`, `text.strike`,
  `text.blockStyle`, `text.list`, `text.face`, `text.size`, `text.color`; B12 `view.panHold`,
  `view.toggleDiagnosticsHud`. Later blocks register `selection.convertToText` (B10) and `selection.shareImage` (B7).
- **Added ids (wave 3b; each owner's spec holds the full table):** B3x `tool.select:pencil`, `tool.select:tape`,
  `tape.toggleAt`, `tape.revealAll`, `tape.hideAll`, `zoomBox.toggle`, `zoomBox.newLine` (Return, a bare navigation
  key under the keymap rules below; not `inEditable`), `zoomBox.previousLine` (no shortcut), `zoomBox.back`,
  `zoomBox.advance`; B6 `image.insert`,
  `image.crop`, `image.resetCrop`, `image.bringForward`, `image.sendBackward` (no shortcuts: `[` and `]` are B3's
  width keys); B8 `audio.recordToggle`, `audio.openPlayer`, `audio.pauseResume`, `audio.stop`, `audio.playPause`,
  `audio.skipBack`, `audio.skipForward`.
- **Added ids (wave 3c; B3e's spec holds the full table):** B3e `elements.open` (group `tools`),
  `selection.saveAsElement` and `elements.stamp` (args `{ elementId }`; stamps at `ctx.point` when invoked from
  `menu.context`, else at the viewport centre; not offered in the Radial); no shortcuts.
- **Added ids (B14p, owner decision 2026-12-08; `docs/task-specs/B14p.md`):** `tool.select:laser` (group `tools`,
  `K`, a bare key) and `view.presentToggle` (group `view`, no shortcut, checked while presenting). The laser is a
  transient tool: it is never stored as the active or previous tool (`isTransientToolId`). Presentation ends whenever
  focus mode ends, so the Escape chain and `touch.tap4` end it through `view.focusToggle`.
- **Added ids (C3 and C6; each owner's spec holds the full table):** C3 `selection.arrowStart`, `selection.arrowEnd`
  (toggles); C6 `selection.fill` (toggle) and `selection.lineStyle:solid`, `selection.lineStyle:dashed`,
  `selection.lineStyle:dotted`; group `edit`, no shortcuts.
- **Added ids (C8, owner rulings 2026-12-09; `docs/task-specs/C8.md`):** `tool.toggleLock` (group `tools`, no
  shortcut, args `{ toolId? }`, checked while the active tool is locked) turns *Keep tool selected* on or off for a
  lockable tool (Eraser, Shapes, Text, Elements), selects the args' tool first when it is not active, and announces
  "{tool} locked" or "{tool} unlocked" in a polite live region. Unlocked, the Eraser, Shapes and Text return to the
  previous tool after one use (only Shapes is locked by default); Elements exposes its lock for B3e's stamp.
- **Positional actions** (`selection.selectAt`, `selection.moveTo`, `edit.paste`, `text.insertAt`, `menu.context`,
  `palette.radial`, `page.insertAfter`) read `ctx.point`, never args. Gesture and Pencil invocations pass
  `source: 'gesture'` or `'pencil'` and the point.
- **Gesture map** (synced `prefs.gestures`, ADR-0003 §2): keys `touch.tap2`, `touch.tap3`, `touch.doubleTap2`,
  `touch.doubleTap3`, `touch.hold2`, `touch.hold3`, `touch.longPress1`, `touch.tap4` hold action ids; parameter keys
  `hold.delayMs` (600, 400–1200), `snap.enabled` (true), `snap.delayMs` (450, 300–1000), `scribbleErase.enabled`
  (true) and `pinch.snapFit` (true, P1) hold values. Settings offers constrained choices (Single / Double / Off for
  the undo and redo taps, Context / Radial / Off for long-press, delays, toggles); storage is the general map.
  Missing keys, unknown action ids and out-of-range values read as the defaults and are never written back
  (ADR-0003 §1).
- **Keymap** (`app/keyboard`, PRD §6.3): one capture-phase `keydown` listener on `window`, active on every screen.
  - Match on `event.key` (layout-aware: ⌘Z follows the printed Z on AZERTY or Dvorak), with `mod` = ⌘ on Apple
    platforms (iPadOS reports `MacIntel` with touch points) and Ctrl elsewhere. `⌘=` and `⌘+` both zoom in.
  - While focus is in an editable element (input, textarea, contenteditable), during IME composition
    (`isComposing` or key `Process`) and while a dialog, menu or popover has focus, only actions marked
    `inEditable` run (⌘Z, ⇧⌘Z, ⌘F, ⌘G, ⇧⌘G, ⌘/, ⌘., ⌘\); Escape follows the chain below; everything else (bare
    keys, Backspace, Space, ⌘X/C/V/A, ⌘B/I/U) reaches the element. Display-only shortcuts never run from the
    keymap, so nothing runs twice.
  - Native text inputs keep native undo: in an `input` or `textarea` the keymap skips ⌘Z and ⇧⌘Z (no action, no
    `preventDefault`). Canvas text boxes (`contenteditable`) still run the notebook's undo (ADR-0005 §4).
  - **Clipboard chords** (C1 rule 7): the keymap keeps ⌘C, ⌘X and ⌘V (cheat sheet, `aria-keyshortcuts`) and runs
    `edit.copy`, `edit.cut` and `edit.paste` with `source: 'keyboard'`, but never calls `preventDefault` on them, so
    the native `copy`, `cut` or `paste` event can follow (WebKit may not fire it when nothing editable is focused).
    B3s performs one operation per keystroke. The three are not `inEditable`: inside an editable element the native
    events belong to the editor.
  - Each chord is declared by at most one action (B12 tests the composed registry; a dev build logs duplicates).
    A disabled match does nothing, does not call `preventDefault` and never falls through to another action.
  - Bare navigation keys (arrows, Home, End, PageUp, PageDown, Space, Enter) never run while focus is inside a
    composite widget (`toolbar`, `menu`, `menubar`, `listbox`, `grid`, `tree`, `tablist`, `radiogroup`, `slider`,
    `spinbutton`) or a native `input`, `textarea` or `select`.
  - Never registered: ⌘W, ⌘T, ⌘Q, ⌘H (static test). Also avoided: ⌘Space, ⌘Tab, ⌘⇧3/4/5 and Globe combinations.
    In a Safari tab, Safari may take ⌘N and similar keys; they work in the Home Screen app (PRD §6.3).
  - **Space held** runs `view.panHold` (B12, `displayOnly`, args `{ active }`): Space `keydown` (not repeat) →
    active; `keyup`, window `blur` or hidden → inactive. Pen, mouse and 1-finger drags pan while it is active; the
    active tool never changes, so there is no hand tool. Never while focus is on a button, link, form control,
    widget role or editable.
  - **Escape order:** no action declares Escape. The chain is `closeTopOverlay()` → `selection.cancel` →
    `text.stopEditing` (the box stays selected) → `selection.clear` → `view.focusToggle` (only while checked).
- The `⌘/` cheat sheet is generated from the registry (searchable, grouped); toolbar buttons get
  `aria-keyshortcuts` from it; the toolbar is `role="toolbar"` with roving tabindex.

### 6. Width classes and safe areas
- **Width classes** by window width in pt (D2): **compact** 320–506, **medium** 507–743, **regular** 744–1023,
  **expanded** 1024–1365, **wide** ≥ 1366. `app/layout/widthClass.ts` exposes them as a hook and as `data-width` on
  the root. The minimum supported width is 320 pt (narrow Split View and Slide Over; ADR-0001).
- Rules input depends on, in every class: no controls in the 20 pt perimeter band or in the top-left 72×44 pt
  window-controls zone; the toolbar overflows into a More menu below 507 pt; popovers become sheets at compact; the
  sidebar is a navigation stack at compact. Visual details live in `docs/design/ia.md`.
- Classes update on resize (Split View, Stage Manager, rotation) without remounting the engine. If the zoom was
  fit-width it stays fit-width; otherwise the zoom is kept and the page point at the top of the viewport stays put.

### 7. Browser interference and Scribble
- App root: `position: fixed; inset: 0; overflow: hidden; overscroll-behavior: none; user-select: none;
  -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent`. Selection is
  re-enabled in inputs, textareas and the focused editor.
- `.viewport { touch-action: none }` (ADR-0002 §6). Page zoom is prevented only on the editor surface; library and
  settings screens keep browser zoom as an accessibility fallback (WCAG 1.4.4). Viewport meta:
  `width=device-width, initial-scale=1, viewport-fit=cover` (no `user-scalable=no`).
- **Scribble:** only the focused text box is `contenteditable`. Unfocused boxes are static DOM with
  `pointer-events: none`; finger and pen hits on them go through the engine's hit-test, so Scribble never turns
  ink near a box into text (R4a §5). Scribble is welcome in real inputs (titles, search, rename) and in the focused
  box when the Text tool is active. With an ink tool active, a pen-down inside the focused editor blurs it and draws
  ink (the router `preventDefault()`s that touch).
- Not used: `isTextInteractionEnabled = false` in the native shell (it would break text boxes), canvas
  `desynchronized` (ADR-0001), `-webkit-user-modify`.

### 8. `PlatformBridge` (`platform/`)
The only seam between the core and native code (ADR-0001 §5). `createPlatformBridge()` runs in `main.tsx` and
returns the web bridge, or dynamically imports `platform/capacitor` only when
`window.Capacitor?.isNativePlatform?.()` is true. The engine, sync and app receive the bridge by injection. Tests
use `FakeBridge` (`platform/testing`); the e2e harness exposes `window.__nen.bridge` to emit native events.

```ts
type Unsubscribe = () => void;
interface PencilEvent {
  preferredAction: 'ignore' | 'switchEraser' | 'switchPrevious' | 'showColorPalette' | 'showInkAttributes'
    | 'showContextualPalette' | 'runSystemShortcut';
  hoverPose?: { x: number; y: number; altitude: number; azimuth: number; roll: number; zOffset: number }; // CSS px, rad
}
interface PlatformBridge {
  readonly kind: 'web' | 'capacitor';
  readonly caps: Readonly<{
    coalescedEvents: boolean; predictedEvents: boolean; offscreenCanvas: boolean; wakeLock: boolean;
    persist: boolean; share: boolean; standalone: boolean; pencilInteraction: boolean; haptics: boolean;
    edgeDeferral: boolean;
    hoverSeen: boolean; twistSeen: boolean;                  // flip to true on first observation
  }>;
  onVisibility(cb: (state: 'visible' | 'hidden') => void): Unsubscribe;   // visibilitychange/pagehide/pageshow; app state
  onOnline(cb: (online: boolean) => void): Unsubscribe;
  runInBackground<T>(name: string, task: () => Promise<T>): Promise<T>;   // native: beginBackgroundTask
  persistStorage(): Promise<boolean>;
  storageEstimate(): Promise<{ usage: number; quota: number } | null>;
  acquireWakeLock(reason: 'recording' | 'presenting'): Promise<() => void>; // re-acquired when visible again
  pickFiles(opts: { accept: string[]; multiple: boolean }): Promise<File[]>; // needs user activation
  share(data: { files?: File[]; title?: string; url?: string }): Promise<'shared' | 'cancelled' | 'unsupported'>;
  saveFile(blob: Blob, name: string): Promise<void>;
  onPencilTap(cb: (e: PencilEvent) => void): Unsubscribe;                 // never fires on the web
  onPencilSqueeze(cb: (e: PencilEvent & { phase: 'began' | 'changed' | 'ended' | 'cancelled' }) => void): Unsubscribe;
  triggerCanvasHaptic(kind: 'alignment' | 'pathCompleted', point: { x: number; y: number }): void; // web: no-op;
  // HF3: the engine shows the visual tip pulse itself when caps.haptics is false; point is in page pt (the native
  // shell converts it to view coordinates)
  setEdgeDeferral(edges: 'none' | 'bottom' | 'all'): void;                // web: no-op
  readonly nativeAuth?: {                                                  // ADR-0004 §13.2
    signIn(): Promise<{ accessToken: string; expiresAt: number; email: string; sub: string }>;
    getAccessToken(opts: { minValidityMs: number }): Promise<string | null>; // silent Keychain refresh
    signOut(): Promise<void>;                                               // revoke + delete
  };
  readonly nativeHttp?: (req: { url: string; method: string; headers: Record<string, string>; body?: BodyInit })
    => Promise<{ status: number; headers: Record<string, string>; body: ArrayBuffer }>; // only if SP1 needs it
}
```
- Optional members are absent, never throwing stubs; callers fall back (Previous-tool button and radial palette for
  `TOOL-3`, web auth for ADR-0004). Native handwriting recognition (P2, ADR-0005) will be another optional member.
- The editor (B1b) applies the device setting `edgeProtection` (Off / Bottom / All edges, default Bottom, native
  only) with `setEdgeDeferral` when a notebook opens and on every change, and resets to `none` on destroy (amended
  2026-12-07, B12 J6).
- Native events and calls go through one Capacitor plugin (`PencilShellPlugin`, R4b) with the same names; the shell
  holds no business logic (ADR-0001). R4b's `oauthSignIn` / `oauthRefreshToken` / `flushOnBackground` became
  `nativeAuth.signIn` / `nativeAuth.getAccessToken` / `runInBackground`.

### 9. Accessibility
- Every gesture has a visible single-pointer equivalent (WCAG 2.2 SC 2.5.1, 2.5.7): undo and redo buttons; zoom
  out / percentage / zoom in / fit in the view menu; page previous/next and thumbnails; the Previous-tool button;
  context-menu commands in the selection bar's More menu. Freehand drawing is essential path-based input (exempt
  under 2.5.1); lasso has "Select all on page".
- Keyboard: every action is reachable through the registry; visible focus (D1 focus ring); roving toolbar; no traps;
  Escape order (§5).
- VoiceOver: page containers per PRD §7.3 (`role="group"`, ink in a `role="img"` element, text beside it; amended
  2026-12-07, B5 T11); action results are announced through one polite live region. Reduced motion: no momentum,
  springs, morphs or fades (instant). Exception (HF3, 2026-12-09): the web tip pulse keeps a fixed size and only
  fades in and out, because it is the only sign of a snap without haptics and an opacity change is not motion. Mouse
  and trackpad get tool cursors (`Tool.cursor`, ADR-0002 §8).

### 10. Settings ownership
| Setting | Stored | Default |
|---|---|---|
| 1-finger mode | device | Scroll |
| Palm thresholds (advanced, with Test Pad) | device | §2 |
| Hover preview | device | on |
| Edge protection (native) | device | Bottom |
| Alignment guides (`selection.smartGuides`, C4) | device | on |
| Handedness (P1) | device | right |
| `penSeen` (internal) | device | false |
| Gesture map and parameters (taps, holds, long-press, 4-finger, snap, scribble-to-erase, pinch snap) | synced `prefs.gestures` | §5 |
| Pencil double-tap and squeeze | synced `prefs.pencil` | `system` |
| Presets, toolbar layout | synced `prefs.presets`, `prefs.toolbar` | B3 |

- Settings → Pencil & touch and → Gestures (D2/B13). "Reset to defaults" deletes the keys.
- **Test Pad** (`GEST-3`): a scratch engine in Settings on an in-memory page doc (never persisted) with the live
  configuration; "Show touch details" overlays each contact's claim, size and timing and the recognised gesture.
  The same overlay is available in the editor from the diagnostics HUD (`INK-9`).

### 11. Thresholds in code
> Amended 2026-12-07 (wave 3a, B12 J1): synced gesture values live in `model/prefs.ts`; palm overrides mirrored.
> Amended 2026-12-10 (HF7): the canvas-control click window (700 ms, `CONTROL_CLICK_WINDOW_MS`) and hold cap (10 s,
> `CONTROL_HOLD_MAX_MS`) are constants in `engine/input/canvasControls.ts`, not in `config.ts`; canvas-control taps
> reuse `tapMaxDurationMs`, `tapSlopPt` and `longPressMs`.

Every number in this ADR lives once in `engine/input/config.ts` as `{ value, min, max }`, except the synced gesture
parameters, which live once in `model/prefs.ts` (`DEFAULT_GESTURES`, `GESTURE_RANGES`). The eight `palm.*` device
overrides are mirrored in B2w's `keys.ts` (it builds first) and tested equal to `config.ts` (B1b, B12). Device
overrides (IDB) and synced parameters are clamped to the range on read. Tests import the same constants and cover
both sides of every boundary (for example 240/241 ms, 12/12.01 pt). Amended 2026-12-09 (HF4b): a stored
`palm.contactSizePt` below 64 (the pre-HF1 32–56 scale) is dropped on load, so the default applies; stored values of
64–112 are kept. Amended 2026-12-10 (HF4e): HF4b's +12 pt (`palmGrowthMarginPt`) and +21 pt (`palmLateMarginPt`) move
margins and 150 ms (`palmGrowthWindowMs`) growth window and HF4c's 10 s (`eventClockReanchorMs`) backward re-anchor
threshold now live in `engine/input/config.ts` as fixed `{ value, min, max }` entries (`min = max = value`, outside
`PALM_CONFIG_NAMES`).

## Options considered
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **1-finger Scroll by default + palm shield; Draw/Nothing settings** | Safe with or without a pen; matches PRD | Finger-only drawers change one setting (tip offered) | **Chosen** |
| Auto "Pencil only" once a pen is seen | No setting | Surprising mode flips; untestable state | Rejected (tip instead) |
| Always draw with fingers | Simple | Palms and scrolling write ink | Rejected |
| **Contact size + pen lockout + grazing buffer** | Simple, deterministic, tunable per device | Thresholds unverified on WebKit | **Chosen** (H1 calibrates) |
| ML palm classifier | Possibly better | Needs labelled data; opaque; hard to test | Rejected |
| Timing-only lockout | Simplest | Fails on iPads without hover and for palms that land first | Rejected |
| Cooldown 180 ms (R3) | Quicker deliberate gestures after writing | More palm undos | Rejected for 300 ms (R4a) |
| Native browser scrolling for pan | Compositor momentum | Breaks palm arbitration, rollback and pinch (ADR-0002) | Rejected |
| Hammer.js / `@use-gesture` | Ready-made | No pen/palm arbitration; DOM-bound; not pure-testable; Hammer unmaintained | Rejected |
| **One action registry** | Same behaviour, labels and a11y from every trigger; generated cheat sheet | Small up-front cost | **Chosen** |
| Ad-hoc handlers per surface | Quick | Divergent behaviour; untestable maps | Rejected |
| **Match `event.key`** | Follows the user's keyboard layout | Shifted symbols differ (`+`/`=`) | **Chosen** (aliases) |
| Match `event.code` | Position-stable | Wrong letters on non-QWERTY layouts | Rejected |
| **General gesture map, constrained Settings UI** | Future remapping without a migration | Newer versions can store unknown ids | **Chosen** (unknowns read as defaults) |

## Consequences
> Amended 2026-12-06 (A4 F8): follow-ups split the retired single ink owner's work between B1b, B3 and B12.

- **Positive:** the pen never competes with touches; in the default mode palms cannot scroll, draw or undo; every
  command behaves the same from any trigger; every threshold is tested and tunable; the native shell adds abilities
  without touching the core.
- **Negative / risks:** palm thresholds are unverified on WebKit until H1; deliberate taps within 300 ms of lifting
  the pen, and touches while the pen hovers, are ignored; the PWA lacks Pencil double-tap, squeeze and haptics
  (Previous-tool button, radial palette and a visual pulse instead); the canvas context menu waits 450 ms.
- **Amendments:** ADR-0005 §4 (the text feature intercepts `beforeinput` `historyUndo`/`historyRedo` and runs the
  notebook's undo and redo) and ADR-0003 §2 (`prefs.gestures` holds action ids and the parameters of §5, validated
  on read) are updated with this ADR.
- **Follow-ups:** B1b builds the input router, the pen path and contact tokens; B3 the hover preview and
  draw-and-hold; B12 scribble-to-erase (`ink/scribble.ts`), the palm shield, recogniser, gesture settings, Test Pad,
  keymap and cheat sheet; B3 the toolbar, Previous-tool button
  and radial palette; B5 the text-box interplay (§3, §7); B13 onboarding exercises and Settings; B14 the viewport
  meta and root CSS; B15 the native bridge; Q1 input latency and Bug 284852; H1 calibration on real iPads.

## Verification
- **Pure state machines** (palm shield, recogniser, scribble and hold detectors, keymap matcher): table-driven tests
  on both sides of every threshold (±1 ms, ±0.01 pt) from synthetic contact timelines.
- **Property tests** (fast-check, ADR-0007 §4) over random interleavings of pen, finger and palm contacts (sizes,
  timings, cancels, hover): a touch never draws in Scroll mode; undo/redo never fires from a contact over the size
  limit or inside the pen lockout; a committed stroke is never lost; every contact ends classified once all lift;
  after a rollback the camera equals its pre-contact state.
- **Trace replay:** input traces recorded on real iPads (pointer and touch events with timestamps) become fixtures —
  palm landing before the pen, writing with hover, Quick Note swipe, fast 2-finger taps after writing — and must
  replay to identical classifications and output.
- **Playwright** (WebKit and Chromium, ADR-0007 `pen`/`fingers` helpers): 2/3-finger taps (single and double
  variants), holds with repeat, pinch and pan, momentum with and without reduced motion, long-press variants,
  1-finger Scroll/Draw/Nothing, palm-sized contacts, pen lockout, `pointercancel` rules, the focused text box (caret,
  3-finger yield, `beforeinput` undo), every PRD §6.3 shortcut with suspension in inputs, IME and dialogs, Escape
  order, the radial palette (opening points and clamping), Previous tool, and bridge events via
  `window.__nen.bridge`.
- **Static tests:** ⌘W/⌘T/⌘Q/⌘H never appear in the registry; every gesture-bound action also has a visible control;
  every threshold in `config.ts` is covered by a boundary test.
- **H1 (real iPads):** resting palm while writing on hover and non-hover models; palm landing before the pen;
  contact-size readings for fingertips and palms; cooldown tuning; USB-C Pencil pressure 0; Bug 284852; Safari tab vs
  Home Screen frame rate; bottom-corner Quick Note and screenshot swipes; Safari edge swipes; 3-finger HUD and undo in
  a text box; Scribble only in inputs and the focused box; hover preview; draw-and-hold; scribble-to-erase; and in
  Stage B double-tap, squeeze, haptics and edge deferral.

## Amendment log
- 2026-12-06 · A4 F7 · §4 · draw-and-hold snap commits raw stroke and shape in two `history.run` calls (two-step
  undo).
- 2026-12-06 · A4 F8 · Consequences · follow-ups name B1b (router, pen path), B3 (hover preview, draw-and-hold) and
  B12 (scribble-to-erase) instead of the retired single ink owner.
- 2026-12-06 · A4 F10 · §1, §2 · `scheduler.beginContact()` token per non-palm contact; idempotent release on palm,
  `pointerup`/`pointercancel`, `engine.destroy()`, blur and hidden.
- 2026-12-06 · A4 F15 · §1, §2, §5 · one-finger selection touches pass through the palm shield (reverted on palm);
  `Action.icon?: string`.
- 2026-12-07 · wave 3a (B12 J1, J5, J6, J10, J11, J12; B5 T11, T17; B4 N2) · §3, §5, §8, §9, §11 · 1-finger tap
  invokes `text.insertAt` or `selection.selectAt` (owners use `ItemKind.onTap?`); `ActionContext.point` in
  client coordinates; added ids; positional actions; Space held is `view.panHold` (no hand tool); Escape chain;
  keymap rules; B1b applies `edgeProtection`; page `role="group"`; synced gesture values live in `model/prefs.ts`,
  palm overrides mirrored and tested.
- 2026-12-07 · wave 3b (B3x X9; B6 I2, I5, I9; B8 A9, A13; C1 rule 7) · §5 · added B3x, B6 and B8 ids (`image.insert`
  and `image.crop` leave the later-blocks list); ⌘C, ⌘X and ⌘V run with `source: 'keyboard'`, never call
  `preventDefault` and are not `inEditable`.
- 2026-12-08 · wave 3c (B3e E4) · §5 · added B3e ids `elements.open`, `selection.saveAsElement` and `elements.stamp`.
- 2026-12-08 · B3s-fix ruling 11 · §5 · added B3s id `selection.moveHere` (arms the one-shot Move here claim).
- 2026-12-08 · owner decision (R7 C1, B14p) · §5 · added `tool.select:laser` (`K`) and `view.presentToggle`; the
  laser is a transient tool.
- 2026-12-08 · B3x fix round 2 (train 9) · §5 · added B3x id `zoomBox.previousLine` (group `view`, no shortcut;
  steps the Zoom Box frame back one line, wrapping to the previous page).
- 2026-12-08 · coordinator (C3/C6 rulings) · §5 · added C3 `selection.arrowStart`, `selection.arrowEnd` and C6
  `selection.fill`, `selection.lineStyle:<solid|dashed|dotted>`.
- 2026-12-09 · HF3 · §4, §8, §9 · the hold snap passes the size gate (ADR-0002 §7); on the web an alignment
  haptic shows the tip pulse (`engine/overlay/tipPulse.ts`; fixed-size fade under reduced motion).
- 2026-12-09 · HF4b · §2, §11 · Contact size default 88 pt (was 80); on move a touch is palm above limit + 12 pt within
  150 ms of its down and above limit + 21 pt later; a late palm rolls back only while its claim is younger than
  `penArrivalMs` (older scrolls end in place); a stored `palm.contactSizePt` below 64 is dropped on load.
- 2026-12-09 · HF4d · §1, §2 · outside the 1500 ms pen window (`penWindowMs`, not a device override) in Scroll/Nothing
  mode the size cap relaxes to 112/124/133 pt; relaxed touches only scroll, pan and pinch (no taps, holds or
  tool/interceptor claims); a palm caught by size rolls back pan/zoom only while its claim is younger than
  `penArrivalMs`, within the 150 ms growth window too (HF4b-review R1).
- 2026-12-09 · HF4c · §1, §2, §3 · gesture timers, late palm reclassification and blur/hidden/tool-switch ends use
  the event clock (latest stamp plus elapsed time; a stamp over 10 s older restarts it); a size palm at a touch's
  down drops the buffered touches if the oldest landed at most 75 ms before it, and makes palm the touches landing
  within 75 ms of the last such palm while a palm is down; a system cancel drops the whole buffered group; a 1-finger
  tap waits for a buffered touch that landed before its lift within 75 ms (at most one buffer length late); a second
  touch hands a text-box touch to the shield and the recogniser.
- 2026-12-10 · HF7 · §1, §3, §11 · a finger tap (in Scroll or Nothing mode, or in Draw mode off the pages) or a Pencil
  tap, within 12 pt and under 450 ms, on a button marked `data-nen-canvas-control` is pressed by the engine
  (`engine/input/canvasControls.ts`; `touchGuard` unchanged); a capture-phase filter drops the platform click while a
  contact on it is down and for 700 ms after; only the end card's two buttons carry it; a control over a page needs a
  Draw-mode `controlAt` guard.
- 2026-12-10 · C8 (ruling 8) · §5 · added `tool.toggleLock` (*Keep tool selected* for Eraser, Shapes, Text and
  Elements).
- 2026-12-10 · HF7b · §1, §3 · a pen or mouse contact on a canvas control takes no scheduler token, like an ignored one;
  a control over a page also needs a `controlAt` guard before the selection interceptor; the 1-finger tap row notes the
  slower tap (< 450 ms) on a canvas control.
- 2026-12-10 · HF4e · §11 · HF4b's +12/+21 pt move margins and 150 ms growth window and HF4c's 10 s event-clock
  re-anchor are fixed `config.ts` entries (`palmGrowthMarginPt`, `palmGrowthWindowMs`, `palmLateMarginPt`,
  `eventClockReanchorMs`; min = max), not device overrides.
- 2026-12-10 · C4 (ruling 9) · §10 · added the device setting Alignment guides (`selection.smartGuides`,
  default on; Settings → Gestures, Canvas & pen card), like `selection.lassoFilters`.
