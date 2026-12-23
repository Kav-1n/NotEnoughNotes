# HF4c — finger gestures and palm rejection inside notes vs Test Pad (hotfix)

Date: 2026-12-09 (UTC). Branch `Kav-1n/ipad-hotfix-4c`, base `bd8e848` (HF4b built head).
Not pushed, not merged.

## Findings

### Ranked root causes

Why gestures worked 5/5 on the Settings › Gestures Test Pad (fingers only, no Pencil, no resting palm, no text
boxes) while failing in real notes, why raising Contact size to 112 pt helped partially, and why palm rejection and
pinch both felt broken in notes:

1. **Accepted resting / small-landing palm acts as finger 1, killing pinches and scrolling the page**
   - **Where:** `src/engine/palm/shield.ts:383, 401-406`, `src/engine/gestures/recognizer.ts:518-531, 581-587`.
   - **Mechanism:** Whenever a palm is accepted as finger 1 — either because Kavin raised Contact size to **112 pt**
     (passing palms up to 104.2–112 pt on down) or because a palm landed small (52–83 pt) and settled past 100 pt
     after 150 ms (HF4b review finding 1) — it sits in `recognizer.ts` as `d.tracks[0]`. When the user then pinches
     with two fingers, finger A pairs with the palm (`n = 2`) and finger B becomes a **third finger** (`n = 3`),
     hitting `recognizer.ts:518-531` (`panPinch` → `done`) or `:581-587` (`enterMulti`, `n >= 3 && d.late` → `done`).
     The pinch is completely dead (`zoom 1.834 → 1.834` in probe). If the palm drifts > 8 pt before the Pencil lands,
     it scrolls the page; a Pencil landing within 750 ms snaps it back (visible jump), later leaves it scrolled.
   - **HF4b coverage:** HF4b's fix round (88 pt default + late move cap `+21 pt` = 109 pt after 150 ms) addresses
     slow-growing palms at default 88 pt, and resetting Kavin from 112 pt back to 88 pt closes the 93.8–104.2 pt palm
     hole. No extra palm-cutoff change needed here.

2. **Router's `penDownCount` has no stale-pen timeout — a lost pen `pointerup` permanently blocks all touch gestures**
   - **Where:** `src/engine/input/router.ts:295, 413, 620, 627` vs `src/engine/palm/shield.ts:153, 292-297`.
   - **Mechanism:** `shield.ts` clears a pen whose `pointerup` never arrived after `PEN_STALE_MS` (2000 ms) and passes
     touches through. `router.ts:627` still checks `if (penDownCount > 0 || e.t < penBusyUntil) return c;` with **no
     stale timeout**. After any lost pen `pointerup`, every touch in the note is silently routed to `'ignored'` (not
     even a `palm` event) until window `blur`, `visibilitychange`, or tool switch. Never happens on the Test Pad
     when tested with fingers only.
   - **Probe:** `stale-pen | lost-pen-up+2500ms:pinchOut` **FAIL** (`zoom 1.834 → 1.834`) on both `webkit-landscape`
     and `chromium-landscape`.
   - **HF4b coverage:** Not fixed by HF4b.
   - **Smallest safe fix:** Track `lastPenEventT` in `router.ts` (updated on pen `down`/`move`/`up`/`cancel`/`hover`).
     On touch `down`, if `penDownCount > 0 && e.t - lastPenEventT >= PEN_STALE_MS` (2000 ms), end stale pen contacts
     via `endContact(c, 'lifecycle', e.t)` (committing visible ink cleanly and decrementing `penDownCount` to 0) so
     touch gestures resume.

3. **Down-rejected finger (`size`) is invisible to the recogniser, inverting 3-finger redo into undo and turning a pinch into a 1-finger scroll (HF4b Review Finding 5)**
   - **Where:** `src/engine/input/router.ts:832-836`, `src/engine/palm/shield.ts:383`,
     `src/engine/gestures/recognizer.ts:764-775`.
   - **Mechanism:** When one finger of a 3-finger tap lands at 93.8 pt (at Contact size 88; or 83.4 pt at 80),
     `shield.ts` rejects it and `router.ts` routes it to `'ignored'` without telling the recogniser. The surviving 2
     fingers fire **`undo2`** (opposite of redo). A 2-finger tap with one rejected finger fires **`tap1`**; a pinch
     with a 93.8 pt thumb becomes a **1-finger scroll**.
   - **Probe:** `finding-5 | tap3-with-93.8-no-undo` **FAIL** (`strokes 12 → 11`, `last = undo2`) on both
     `webkit-landscape` and `chromium-landscape`.
   - **HF4b coverage:** Not fixed by HF4b (rarer at 88 than 80, still present).
   - **Smallest safe fix:** In `shield.ts`, when a touch is rejected for `'size'` with no pen busy, if there is a live
     or held touch sequence whose oldest touch started within `multiFingerArrivalMs` (75 ms) of `e.t`, cancel those
     touches (`reject` held / `reclassifyAsPalm` live) — and also remember the size-reject timestamp for
     `multiFingerArrivalMs` so a finger landing *after* a simultaneous size-rejected finger (within 75 ms) is also
     cancelled rather than firing a fewer-finger tap/scroll. A palm landing > 75 ms into an active pan/pinch still
     leaves the pan/pinch running untouched.

4. **2-finger pinch starting on a focused text box is completely swallowed (`router.ts:1014-1018`)**
   - **Where:** `src/engine/input/router.ts:1014-1018`.
   - **Mechanism:** `const editable = (type !== 'touch' || touchCount() === 0) && inFocusedEditable(e.target);` puts
     finger 1 into `editableIds` without adding it to `contacts`. Because `touchCount()` remains `0`, finger 2 landing
     inside the focused text box is **also** swallowed into `editableIds` (pinch does nothing); if finger 2 lands
     outside the box, it enters the router alone as a 1-finger scroll. Violates ADR-0006 §3 ("2-finger touches go to
     the recogniser as usual"). Only happens in notes (Test Pad has no text boxes).
   - **Probe:** `surface(C=88) | focused-text-target:pinchOut` **FAIL** (`zoom 1.834 → 1.834`) on both
     `webkit-landscape` and `chromium-landscape`.
   - **HF4b coverage:** Not fixed by HF4b.
   - **Smallest safe fix:** In `router.ts`, store the first editable touch's `RawPointerEvent` in `editableTouches`
     (keyed by `pointerId`). When a second touch lands while an editable touch is down, promote the first touch out of
     `editableTouches` into `handle(first, false)` and route the second touch normally so 2-finger pan/pinch/tap works
     over a focused text box while 1-finger caret/selection stays native.

5. **`pointercancel` on one finger of a held multi-touch group drops only that finger, inverting 3-finger tap to `undo2`**
   - **Where:** `src/engine/palm/shield.ts:433-446` (`touchCancel`), `src/engine/input/router.ts:1324-1331`.
   - **Mechanism:** If iPadOS sends `pointercancel` to one finger of a 3-finger tap (or 2-finger pinch) during the
     50 ms grazing buffer (modeled for HF4b review finding 3), `touchCancel` discards only the cancelled finger; the
     remaining 2 fingers still release and fire `undo2` (whereas after release, `recognizer.ts:721-728` sets
     `d.cancelled = true` and cancels the whole sequence).
   - **Probe:** `pointercancel | tap3-cancel-1-while-held-no-undo` **FAIL** (`strokes 12 → 11`, `last = undo2`) on
     both `webkit-landscape` and `chromium-landscape`.
   - **HF4b coverage:** Not fixed by HF4b.
   - **Smallest safe fix:** In `shield.ts:touchCancel`, when a cancelled held touch belongs to a group with other
     members, discard the remaining members of that group as well so no fewer-finger tap or scroll fires from the
     surviving subset.

6. **Grazing-buffer stagger corner case turns a 2-finger undo tap into `tap1 × 2` (HF4b Review Finding 6)**
   - **Where:** `src/engine/palm/shield.ts:252-269`, `src/engine/gestures/recognizer.ts:738-746`.
   - **Mechanism:** When finger 2 lands 51–75 ms after finger 1 (after finger 1's 50 ms grazing buffer released, still
     within `multiFingerArrivalMs = 75 ms`) and finger 1 lifts before finger 2's 50 ms grazing buffer ends, finger 1's
     `tap` timer fires `tap1` at `t0 + 75` while finger 2 is still held; finger 2 then releases alone and fires `tap1`.
   - **Probe:** `finding-6 | stagger-60ms-tap2-undo` **FAIL** (`strokes 12 → 12`, `last = tap1`) on both
     `webkit-landscape` and `chromium-landscape`.
   - **HF4b coverage:** Not fixed by HF4b (explicitly assigned to HF4c).
   - **Smallest safe fix:** Expose `hasHeldWithin(sinceT: number, windowMs: number): boolean` on `PalmShieldControl`
     and `RecognizerEnv`. When finger 1 lifts (`recognizer.ts:744-746`) or `fireTap` runs at `fireAt`, if a touch
     landing within `multiFingerArrivalMs` of `tap.downT` is still held in the grazing buffer, defer `tap1` until the
     held group releases (at `grazingMs` after the held touch's down). When finger 2 releases, it joins the pending
     tap as a 2-finger sequence and fires `undo2` on lift!

---

### Task A — Test Pad vs Editor touch-path audit

| Area | File:line | Finding |
|---|---|---|
| **1. Pencil** | `shield.ts:382`, `router.ts:414-415, 627` | `penLockoutMs` (300 ms) blocks touches 0–299 ms after pen lift; ≥ 300 ms passes. |
| | `shield.ts:329-351` | `penArrivalMs` (750 ms): a Pencil landing cancels and rolls back any active scroll/pinch started < 750 ms ago (instant on pen-down). |
| | `shield.ts:153, 292-297` vs `router.ts:627` | **Bug (Rank 2):** `shield.ts` clears stale pen after 2000 ms; `router.ts` `penDownCount` never expires. |
| **2. Resting palm** | `router.ts:631-633, 997-1001`, `shield.ts:383, 401-406` | Rejected palms (`route = 'ignored'`) do not block or join later gestures. Accepted palms (at 112 pt, or small-landing palms settling > 150 ms) become finger 1, scrolling the page and killing 2-finger pinches (Rank 1). |
| **3. `pointercancel`** | `router.ts:456-475, 742-744`, `recognizer.ts:721-728, 776-794`, `shield.ts:433-446` | `cancelShortMs` (80 ms) applies only to tool/claim contacts. Live gesture cancel sets `d.cancelled = true` and ends pan/pinch cleanly. **Bug (Rank 5):** held-group cancel drops only the cancelled finger. |
| **4. DOM layers** | `dom.ts:26, 56-62`, `pageView.ts:84-86`, `text.module.css:10, 19-20, 154-155`, `router.ts:1014-1018, 1110-1125` | Blank paper, ink, unfocused text box, images (canvas tiles), page gaps, `AddPageEndCard` footer: all inside `.viewport` (`isCanvasTarget = true`), `touch-action: none` + `preventDefault()` on `touchstart`/`touchmove`. **Bug (Rank 4):** focused text box (`[contenteditable="true"]`) swallows both fingers of a pinch in `editableIds`. Selection handles (`TransformOverlay`) are `pointer-events: none`; selection bar, page navigator, HUD (`pointer-events: none`), Zoom Box (`touch-action: none`), audio bar, tool palettes are outside `.viewport`. Coach marks exist only in Settings › Sync. |
| **5. Camera limits** | `camera.ts:142-159, 260-266`, `gestures/index.ts:206-213` | `fitWidth` (~1.79 on 1180 px landscape) is well above `minZoom` (0.25). Horizontal pan locks at `fitWidth` (`limitsX`), vertical scroll and zoom work normally. Fast pinch-in below 0.9 × fit snaps back to fit width by design. |
| **6. Main-thread work & clocks** | `engine.ts:808-813`, `mountEngine.ts:67-83, 104`, `router.ts:223, 273, 897, 1210-1216`, `shield.ts:246` | Tile re-renders and `editor.lastView` IDB save run after `SETTLE_MS = 120 ms` and pause during contact tokens. Event time (`e.timeStamp`) drives lockout, arrival, grazing, tap duration, momentum; handling time (`host.now()`) drives timers and ease. 80 ms artificial long task during pinch passed. |
| **7. Tool state** | `router.ts:631-647, 1233-1273`, `selection/claims.ts:23-59`, `tape/tool.ts` | Pen, highlighter, eraser, shape, Study Tape route identically in `scroll` mode. Lasso and active selection claim finger 1 via `interceptor`; finger 2 within `handoverMs` (250 ms) hands over to pan/pinch (> 250 ms ignored). Text tool 1-finger tap inserts box. |
| **8. Multi-page** | `dom.ts:25, 28-32`, `router.ts:1024, 1075-1094` | Single `.viewport` (`overflow: hidden`) with CSS-transformed `.world`; touches never use `setPointerCapture` and use window capture fallback across page gaps and viewport edges. |
| **9. Review findings 5 & 6** | `router.ts:832-836`, `shield.ts:252-269`, `recognizer.ts:738-775` | Both confirmed in real-note probes (Ranks 3 and 6 above). |

---

### Task B — Real-note Playwright probe matrix (base `bd8e848`)

Run against one `npm run build:e2e` on `webkit-landscape` and `chromium-landscape` (step-model fingers `72.9 → 83.4 → 93.8 pt`, real multi-page note with ink, text box, image, and page gaps). Playwright cannot reproduce iPadOS hardware palm cancels or OS-level long tasks exactly; both were modeled explicitly (`pointercancel` dispatch and an 80 ms main-thread busy loop).

| Category | Case | webkit-landscape (base) | chromium-landscape (base) | Notes |
|---|---|---|---|---|
| Surfaces (C=88 & 112) | Blank paper: scroll1 / pan2 / pinchOut / pinchIn / tap2 / tap3 | PASS | PASS | All 6 gestures work on blank paper |
| Surfaces (C=88 & 112) | Ink: scroll1 / pan2 / pinchOut / pinchIn / tap2 / tap3 | PASS | PASS | All 6 gestures work over ink |
| Surfaces (C=88 & 112) | Unfocused text box: scroll1 / pan2 / pinchOut / pinchIn / tap2 / tap3 | PASS | PASS | Host div inside `.viewport` |
| Surfaces (C=88 & 112) | Image: scroll1 / pan2 / pinchOut / pinchIn / tap2 / tap3 | PASS | PASS | Canvas-rendered tile item |
| Surfaces (C=88) | Across page gap: pinchOut | PASS | PASS | `ownerAt` null does not block gestures |
| Surfaces (C=88) | **Focused text box target: pinchOut** | **FAIL** (`1.834 → 1.834`) | **FAIL** (`1.834 → 1.834`) | Rank 4 (`router.ts:1014-1018`) |
| Post-Pencil | Delay 0, 100 ms: pinchOut blocked (lockout) | PASS | PASS | Expected by `penLockoutMs = 300` |
| Post-Pencil | Delay 300, 500, 1000, 2500 ms: pinchOut | PASS | PASS | All zoom `1.834 → 3.168` |
| Stale pen | **Lost pen `pointerup` + 2500 ms: pinchOut** | **FAIL** (`1.834 → 1.834`) | **FAIL** (`1.834 → 1.834`) | Rank 2 (`router.ts:627`) |
| Resting palm | 104.2 pt palm down + pinchOut at C=88 | PASS (`1.834 → 2.599`) | PASS (`1.834 → 2.599`) | Rejected palm does not block |
| Resting palm | **104.2 pt palm down + pinchOut at C=112** | **FAIL** (`1.834 → 1.834`) | **FAIL** (`1.834 → 1.834`) | Rank 1 (palm as finger 1 → 3-finger `done`) |
| Finding 5 | **3-finger tap with one 93.8 pt finger (C=88)** | **FAIL** (`undo2`, 12→11) | **FAIL** (`undo2`, 12→11) | Rank 3 (taps invert!) |
| Finding 6 | **2-finger tap with 60 ms stagger (f1 lifts at 85 ms)** | **FAIL** (`tap1`, 12→12) | **FAIL** (`tap1`, 12→12) | Rank 6 (stagger corner case) |
| `pointercancel` | **3-finger tap with 1 finger cancelled while held** | **FAIL** (`undo2`, 12→11) | **FAIL** (`undo2`, 12→11) | Rank 5 (held partial cancel) |
| HUD + settle | PinchOut with HUD on, then pinchIn after 120 ms settle | PASS | PASS | HUD is `pointer-events: none` |
| Long task | 80 ms busy-wait during pinchOut | PASS (`1.834 → 3.465`) | PASS (`1.834 → 3.465`) | Event timestamps preserved |

---

### Planned fixes (all within `src/engine/input/**`, `src/engine/palm/**`, `src/engine/gestures/**`)

1. **Stale pen timeout in `router.ts` (Rank 2):** expire `penDownCount` after `PEN_STALE_MS` (2000 ms) of pen silence,
   ending stale pen contacts via `endContact(..., 'lifecycle', e.t)` so touch gestures never permanently wedge.
2. **Cancel live/held sequence on simultaneous size reject (Rank 3 / Finding 5):** in `shield.ts`, a `'size'` reject
   (no pen busy) within `multiFingerArrivalMs` (75 ms) of a live or held sequence cancels that sequence (and blocks
   trailing touches within 75 ms of the size reject), preventing 3→2 tap inversion and pinch-to-scroll fallback while
   leaving mid-pan/mid-pinch late palms (> 75 ms) non-disruptive.
3. **2-finger handover out of focused text box in `router.ts` (Rank 4):** when a second touch lands while a first
   touch is in `editableIds`, promote the first touch out of `editableIds` into the router and route both touches to
   the gesture recogniser (restoring ADR-0006 §3 parity over focused text boxes).
4. **Discard whole held group on `pointercancel` (Rank 5):** in `shield.ts:touchCancel`, cancelling a held touch
   discards the remaining members of its grazing group so a partial iPadOS cancel cannot invert a 3-finger tap into
   `undo2` or a pinch into a 1-finger scroll.
5. **Defer `tap1` when a finger landed within `multiFingerArrivalMs` and is still held (Rank 6 / Finding 6):**
   expose `hasHeldWithin(sinceT, windowMs)` from `shield.ts` through `RecognizerEnv`; defer `tap1` until the held
   group releases so staggered 2-finger taps (51–75 ms) fire `undo2` instead of `tap1 × 2`.

All 5 fixes stayed strictly inside `src/engine/input/**`, `src/engine/palm/**`, and `src/engine/gestures/**` — no
editor DOM layer edits and no default changes. (Update in Fix round 1 below: rank 2 was dropped per review finding 1,
rank 3 was narrowed to held-only touches with chained suppression per finding 3, and ADR-0006 amendment text is
proposed below.)

## Fixes

Implemented in the requested order (one commit per cause on `bd8e848`, before the HF4b fix-round merge):

| Commit | Cause | Files changed | Summary |
|---|---|---|---|
| `b72bfd0` | Rank 2 (stale pen in router) | `src/engine/input/router.ts`, `src/engine/palm/shieldEngine.test.ts` | Added `PEN_STALE_MS = 2000` and `expireStalePens(t)` in `router.ts`: commits stale pen strokes whole via `onPointerUp(endPointer(c, c.lastT))` (never discarded even if `< cancelShortMs`), clears `penDownCount` and `data-pen-active`, and unlocks touches. Tested both lost-`pointerup` recovery and a pen held still for `< 2000 ms` (1500 ms) keeping its stroke whole. |
| `4464462` | Rank 5 (held-group `pointercancel`) | `src/engine/palm/shield.ts`, `src/engine/palm/shield.test.ts`, `src/engine/palm/shieldEngine.test.ts` | `touchCancel` now discards all members of a cancelled touch's grazing group so a partial iPadOS cancel never inverts a 3-finger tap to `undo2` or a pinch to a 1-finger scroll. |
| `441543a` | Rank 3 / Finding 5 (simultaneous size reject) | `src/engine/palm/shield.ts`, `src/engine/palm/shieldEngine.test.ts`, `src/engine/gestures/index.test.ts` | Down-time `'size'` reject cancels any live/held sequence whose oldest touch started within `multiFingerArrivalMs` (75 ms) and suppresses trailing touches landing within 75 ms while a size-rejected palm is down. Proven with tests that a palm resting `> 75 ms` before a pinch or landing `> 75 ms` into an active pan never cancels it. |
| `2aa1f7f` | Rank 4 (focused text box handover) | `src/engine/input/router.ts`, `src/engine/input/router.test.ts` | Tracked active single-touch downs inside a focused editable with their latest move coordinates (`editableTouches`); a second touch promotes the first touch at its **latest position** into the gesture recogniser while 1-finger taps/drags remain native. |
| `f498db4` + `902ea86` | Rank 6 / Finding 6 (stagger corner case) | `src/engine/palm/shield.ts`, `src/engine/gestures/index.ts`, `src/engine/gestures/recognizer.ts`, `src/engine/palm/shieldEngine.test.ts` | Exposed `heldDeadlineWithin(sinceT, windowMs)` from `shield.ts` through `RecognizerEnv`; deferred `tap1` to `heldUntil + 1` while a finger that landed within 75 ms is still in the grazing buffer, and joined concurrent (`t <= tap.liftT`) staggered finger 2 into `phase = 'multi'` (`maxFingers = 2`). |
| `5286c60` + `902ea86` | E2E proofs | `e2e/hf4c-notes-gestures.spec.ts` | Added real-note E2E proofs for all 5 fixes, including caret/selection stability on `webkit-landscape` during focused-text-box pinch. |

### Changed existing tests and why

- `src/engine/palm/shield.test.ts:541`: updated `pointercancel on a held touch` multi-member expectation from releasing the surviving member `[2]` to discarding `[1, 2]` (directly implements Rank 5).
- `src/engine/gestures/index.test.ts:810`: spaced the 4 independent `contactSizePt` clamping probes by 100 ms (`at(0, 100, 200, 300)`) instead of 10 ms so they test threshold clamping rather than triggering Rank 3's 75 ms simultaneous-chord cancellation.

### Verification (pre-HF4b-merge)

- **Fail-first unit run on base `bd8e848`:** `-t "HF4c"` on `shieldEngine.test.ts` and `router.test.ts` gave
  **9 failed | 1 guard passed | 61 skipped**; the wider 4-file base run gave **13 failed | 472 passed** (every new
  behaviour test plus the changed `shield.test.ts:541`).
- **Passing unit run:** `npx vitest run src/engine/palm src/engine/gestures src/engine/input --maxWorkers=2` → **13 files, 485 passed, 0 failed**.
- **Prettier, ESLint `--cache`, incremental `tsc` (`tsconfig.app.json`, `tsconfig.node.json`):** clean, 0 errors.
- **E2E (`e2e/hf4c-notes-gestures.spec.ts` on `chromium-landscape`, `webkit-landscape`, `webkit-portrait`):** **12 passed, 0 failed** (41.8 s).
- **Pending:** `--no-ff` merge of `refs/heads/Kav-1n/ipad-hotfix-4b` once HF4b's fix round lands, followed by the final queued gate (`ci-slot.sh`).

## Lasting wedge probe

Probed in an isolated `/tmp/hf4c-wedge` copy (built from `349c3fa` with `npm run build:e2e`, port 5954, `webkit-landscape` and `chromium-landscape`) to find any state that keeps finger gestures broken across tool switches and app switches (`blur` / `visibilitychange`).

### Results (each case checked `document.elementFromPoint` at a 3×3 grid over `.viewport`, 2-finger pinch zoom, and 1-finger scroll)

| Case | webkit-landscape | chromium-landscape | Notes |
|---|---|---|---|
| More menu (open & close) | PASS | PASS | `hit9=ok`, pinch `1.83→2.91`, scroll `+57 pt` |
| Elements popover (open & close) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Page Navigator (open & close) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Find bar (open & close) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Tool options & colour picker (open & close) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Lasso selection (bar & More menu, active & cleared) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Text box edit → tap away | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Text box edit → switch tool | PASS | PASS | `hit9=ok`, pinch & scroll work |
| **Text box edit → hide & show page (`visibilitychange` + `blur` + `focus`)** | PASS (`stillFocused=true`) | PASS (`stillFocused=true`) | **Confirmed lasting wedge on `4c226b7`:** the text box stays focused across app switches, so without Rank 4 every 2-finger pinch on it stays swallowed across app switches (switching tools blurs it). |
| Image inserted (selected) / Crop overlay (open & close) | PASS after clear | PASS after clear | While selected, floating `SelectionActionBar` sits at `(50%,25%)` by design; pinch/scroll still work; `hit9=ok` once cleared. |
| Export sheet (open & close) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Radial menu (open & close) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Toast reset (`fingerDrawTipShown`) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Toolbar undo & redo | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Add a page | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Zoom Box (open & closed) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Audio bar (open & close) | PASS | PASS | `hit9=ok`, pinch & scroll work |
| Persistent settings: Contact size 112 / 80 | PASS | PASS | Both pass with `62.5→83.4 pt` probe fingers |
| Persistent settings: `oneFingerMode` `'draw'` / `'nothing'` / `'scroll'` | PASS | PASS | `'draw'` and `'nothing'` disable 1-finger scroll persistently (by design); 2-finger pinch still works. |

### Additional lasting-wedge hypothesis found by static audit (unverified on device)

No DOM overlay or UI state remained stuck over `.viewport` in any of the 25 probed cases. However, static audit of `router.ts` and `shield.ts` found **clock mixing between `PointerEvent.timeStamp` (`e.t`) and `performance.now()` (`host.now()` / `deps.now()`)**:

- **`shield.ts:246` (`scheduleGroup`):** computes timer delay as `g.deadline - deps.now()` where `g.deadline = e.t + cfg.grazingMs`. If iPadOS WebKit's `PointerEvent.timeStamp` is ahead of `performance.now()` by `Δ` (e.g., after iPad sleep / app backgrounding — **unverified** on device), every touch is held in the grazing buffer for `Δ + 50 ms`, surviving both tool switches and app switches.
- **`router.ts:415, 1396` (`endAll` → `noteEnd`) & `shield.ts:523` (`reset`):** write `host.now()` / `deps.now()` (`performance.now()`) into `penBusyUntil` and `lastPenT`, which are later compared against `e.t` (`e.timeStamp`). If `performance.now()` is ahead of `e.timeStamp` by `Δ`, every touch is locked out for `Δ + 300 ms`, also surviving tool and app switches.
- **`router.ts:1210` (`scheduleGestureTimer`):** computes `Math.max(0, at - host.now())` mixing `e.timeStamp`-derived `at` with `performance.now()`.

**Smallest safe fix (implemented in `b42c6ef`, strictly on the clock lines in `src/engine/palm/shield.ts` and `src/engine/input/router.ts` so HF4d's size-rule changes merge cleanly):**
1. Clamped `scheduleGroup` delay to `[0, cfg.grazingMs]` (`Math.min(cfg.grazingMs, Math.max(0, g.deadline - deps.now()))`), so clock skew can never hold a touch past `grazingMs` while preserving late-event arrival timing.
2. Tracked the latest monotonic event-clock sample `(lastEventT, lastEventWallT)` and derived `eventNow()` in both `shield.ts` and `router.ts` so `shield.reset()`, `router.endAll()`, `reclassifyAsPalm()`, `scheduleGestureTimer()`, and `onGestureTimer()` stay on the event clock and never stamp `performance.now()` into event-time lockouts or timers.
3. **Fail-first proof (`src/engine/palm/shieldEngine.test.ts`):** two unit tests placing event `timeStamp` 10 minutes behind and 10 minutes ahead of `performance.now()` across `endAll()`, `reset()`, and a `hidden → visible` cycle failed **2 failed | 36 skipped** before `b42c6ef` and passed **2 passed | 36 skipped** after (full `src/engine/{palm,gestures,input}` suite: **13 files, 494 passed, 0 failed**). Note: whether iPadOS Safari actually exhibits `timeStamp` vs `performance.now()` drift after sleep or app switch remains **unverified on device** until a real trace arrives.

## Queued gate (pre-merge, ticket 172)

- **Command:** `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5895 -r /home/kav1nraavii/orca/workspaces/NotEnoughNotes/hf4c-notes -F -c 'timeout 3600 dbus-run-session -- sh -c "npm run typecheck && npm run lint && npx vitest run src/engine --maxWorkers=2 && npm run build:e2e && npx playwright test e2e/hf4c-notes-gestures.spec.ts e2e/gestures-touch.spec.ts e2e/gestures-hud.spec.ts e2e/gestures-keyboard.spec.ts e2e/harness.spec.ts e2e/b13/settings.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2"'`
- **Ticket / log:** ticket **172** (slot 1, started 2026-12-09 22:39:44 UTC), log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/hf4c-notes-20261209-222427.log`.
- **Result on `323d655` (before `b42c6ef`):**
  - `npm run typecheck`: all 4 TypeScript projects passed.
  - `npm run lint`: 0 errors, 0 warnings.
  - `npx vitest run src/engine --maxWorkers=2`: **47 files, 907 passed, 0 failed**.
  - Playwright (6 specs × 3 projects): **118 passed, 31 skipped, 1 failed** (6.6 m). The single failure was
    `[chromium-landscape] e2e/hf4c-notes-gestures.spec.ts:549` (Rank 6 stagger test). Its exact root cause is
    **(unverified)** — real `setTimeout` lateness under load (finding 7) is as likely as clock mixing (finding 12).
    Fix round 1 makes the stagger test clock-driven via `page.clock`.

## Merge with the HF4b fix round

- **Merged ref:** `refs/heads/Kav-1n/ipad-hotfix-4b` at `eee8c87` into `323d655` via `--no-ff` (`e09e100`), followed by the event-clock fix (`b42c6ef`).
- **Conflicts:** **0 conflicts.** `git merge-tree --write-tree 323d655 eee8c87` exited 0 (`a3293dff7fcd86ae65b5636048e9bc25ffc2bece`); `shield.ts`, `shield.test.ts`, and `shieldEngine.test.ts` auto-merged cleanly, keeping both HF4b's 109 pt late cap / legacy migration and all HF4c fixes intact.
- **Post-merge verification (on `b42c6ef`):**
  - `scripts/check-changed.sh -b 323d655 -V`: **PASS** (Prettier, ESLint `--cache`, all 4 `tsc` projects).
  - `npx vitest run src/engine/palm src/engine/gestures src/engine/input --maxWorkers=2`: **13 files, 494 passed, 0 failed**.
  - Fresh `npm run build:e2e`, followed by direct single-spec runs (`E2E_PORT=5895 nice -n 10 dbus-run-session -- ... --workers=2`) across `chromium-landscape`, `webkit-landscape`, and `webkit-portrait`:
    - `e2e/hf4c-notes-gestures.spec.ts`: **12 passed, 0 failed** (32.9 s) — including Rank 6 on `chromium-landscape` and caret/selection stability on `webkit-landscape`.
    - `e2e/gestures-touch.spec.ts`: **38 passed, 22 skipped, 0 failed** (2.8 m) — including HF4b's 72.9 → 93.8 pt and real-time late-palm rollback proofs.

## Fix round 1

Addressed every must-fix and should-fix finding from `docs/notes/HF4c-review.md` (`00cbc7d` and addendum `19361da`),
merged `refs/heads/Kav-1n/ipad-hotfix-4d-solo` (`ecd5e991`), and added the held-Pencil > 2 s backstop test from
`docs/notes/HF4d-review.md` (`6547b0cb`).

### Commits (one per item on `9236e97`)

| Finding | Commit | Summary & tests |
|---|---|---|
| Finding 1 (BLOCKER, drop rank 2) | `607e858c` | Reverted `b72bfd0` in `src/engine/input/router.ts` (preserving `lastEventT`/`noteEventClock`) and removed the rank 2 unit and E2E tests. The router's `penDownCount > 0` lockout remains unbounded so a still Pencil never cuts ink or lets a palm scroll. |
| Finding 2 (MAJOR, rank 4 ghost finger) | `17467df9` | Added `clearEditable(id)` in `src/engine/input/router.ts`, kept `syncWindowListeners()` active while `editableTouches.size > 0`, and cleared editable touches on outside-viewport `pointerup`/`pointercancel` in `onWindowPointer` (after the viewport early return). Fail-first unit test in `router.test.ts` failed `expected 2 to be 0` before fix, passed after. |
| Findings 3 & 9 (MAJOR/NIT, rank 3) | `6956d039` | Narrowed down-time size-reject cancellation in `src/engine/palm/shield.ts` to `held` touches only (never `live` gestures), chained `lastSizeRejectT = e.t` on suppressed touches, and reported both cancelled held touches and suppressed touches via `deps.onPalm('size', id)`. Fail-first tests in `shieldEngine.test.ts` for P2 (Scroll & Draw), P2b, P2c, and Finding 9: 5 failed before fix, 5 passed after. |
| Finding 5 (MINOR, rank 6 tap deferral) | `5b396aa6` | Bounded `heldDeadlineWithin` in `src/engine/gestures/recognizer.ts` (`fireTap` and `onLift`) to `Math.min(config.multiFingerArrivalMs, liftT - downT)` so `tap1` defers only for held touches that landed before finger 1's lift. Fail-first P3b test failed `expected 0 to be 1` before fix, passed after; added 76 ms (`m9c`) and 111 ms (`m9d`) bound tests. |
| Finding 4 (MINOR, rank 4 promotion) | `0e4988aa`, `4aa84b4d` | Promoted `editableTouches` in `src/engine/input/router.ts` with `t: e.timeStamp` and `samples` at the latest position (`tiltX/tiltY/twist: 0`). Added full-engine DOM-path tests in `shieldEngine.test.ts`: 600 ms still finger in Draw mode pinches with 0 strokes, and pre-moved finger 1 zoom factor catches mutant `m7`. |
| Findings 11, 12, 13 (clock) | `d94c5a29`, `97f926de` | Added `EVENT_CLOCK_REANCHOR_MS = 10_000` backward re-anchor in both `noteEventClock`s (`router.ts`, `shield.ts`), documented why `scheduleGroup` intentionally stays on handling clock `deps.now()` clamped to `[0, grazingMs]`, and added tests for 10-min early stamps (2 failed before fix, passed after), 10-min ahead `tap1` (`m10d`), and 10-min behind late reclassification. |
| Finding 7 (MINOR, E2E) | `c34fdf58`, `4aa84b4d`, `f5f7584e` | Made rank 6 E2E clock-driven via `page.clock.install()` + `pauseAt(Date.now() + 500)` + `runFor()`, pre-moved finger 1 in rank 4 E2E, and added a 2-page gap pinch test in `e2e/hf4c-notes-gestures.spec.ts`. |
| Finding 6 (MINOR, rank 5 partial cancel) | Accepted | Stationary-only group discard would require a new router route state (`discarded-until-move`) and exceeds a small safe guard. Proposed 1-line `docs/KNOWN_ISSUES.md` entry: *"If iPadOS cancels a third contact while two pinch fingers are still in the 50 ms grazing buffer, the held group is discarded and the user must lift and pinch again."* |
| Finding 10 (NIT, note accuracy) | `04699fac` | Corrected overstatements at `:165`, `:187`, and `:242` (marking ticket 172's root cause **(unverified)**) and added the ADR-0006 amendment text below. |
| HF4d standalone merge + held-Pencil backstop | `a114b21e` | Merged `refs/heads/Kav-1n/ipad-hotfix-4d-solo` (`ecd5e991`) with `--no-ff`. Kept HF4d's 1500 ms pen window and 112 pt camera-only relaxed touches; resolved 5 conflicts (`gestures/index.ts`, `gestures/index.test.ts`, `gestures/recognizer.ts`, `palm/shield.ts`, `palm/shieldEngine.test.ts`). Adjusted 3 HF4d boundary tests in `shield.test.ts` (fresh `rig()` so `-1` does not suppress `+1`), opened the pen window in 8 HF4c strict-size tests in `shieldEngine.test.ts`, updated rank 3 E2E resting palm to `114.6 pt` (`> 112 pt`), and added the HF4d-review held-Pencil backstop test (`Pencil held still > 2 s keeps stroke whole and blocks a 100 pt touch drag from scrolling`, verifying `r.penEvents` is `['down', 'move', 'move', 'up']` and `topPt` unchanged). |
| Finding 14 (MAJOR, timer order) | `97f926de` | Updated `runDeadlines` to pass tick time `t` into `fireTap(x, next.at, t)` and kept `tap1` deferred while `heldUntil !== null && now <= heldUntil + config.grazingMs` (`fireAt: Math.max(now, heldUntil) + 1`). Added 9 fail-first engine tests in `shieldEngine.test.ts` (grazing timer 2 ms and 10 ms late across staggers 55/60/70/75 ms -> `undo2`; 60 ms late > `grazingMs` -> `tap1` by design: 8 failed before fix, all 9 passed after) and recorded gesture sequence in rank 6 E2E failure messages. |

### Mutant checks (in isolated `/tmp` copies, deleted after run)

| Mutant | Result | Caught by |
|---|---|---|
| `m7` (promote editable touch at down point) | **CAUGHT** | `shieldEngine.test.ts` ("zoom factor of a pre-moved finger 1 matches final spread / spread at promotion") |
| `m9c` (unbounded `heldDeadlineWithin` window) | **CAUGHT** | `shieldEngine.test.ts` (P3b + "fires tap1 at lift (85 ms) when touch 2 lands at 76 ms") |
| `m9d` (tap defer `heldUntil + 500`) | **CAUGHT** | `shieldEngine.test.ts` ("fires tap1 at heldUntil + 1 (111 ms) after a held touch at 60 ms is rejected at 80 ms") |
| `m10d` (router gesture timer + tick back to `host.now()`) | **CAUGHT** | `shieldEngine.test.ts` ("fires tap1 promptly when event stamps are 10 minutes ahead of performance.now()") |
| `m10e` (`reclassifyAsPalm` back to `host.now()`) | Survived (near-equivalent on `gesture` cancel; `recognizer.ts:onLift` ignores `t` on `cancel = true`) | Noted honestly; `reclassifyAsPalm` stays on `eventNow()` for tool-cancel timestamp consistency |
| `m-clock-reanchor` (drop 10 s backward re-anchor) | **CAUGHT** | `shieldEngine.test.ts` (both Finding 11 10-minute early-timestamp tests) |
| `m-rank3-no-chain` (drop trailing suppression chaining) | **CAUGHT** | `shieldEngine.test.ts` (P2 Scroll and P2 Draw tests) |
| `m-f14` (revert `fireTap` bound to `at <= heldUntil`) | **CAUGHT** | `shieldEngine.test.ts` (all 8 late-grazing-timer Finding 14 stagger tests) |

### Verification gates (on `f5f7584e` / `97f926de`)

- `scripts/check-changed.sh -b 9236e97 -V`: **PASS** (Prettier, ESLint `--cache`, `tsc` on `ink`, `worker`, `app`, `node`).
- `npx vitest run src/engine src/app/keyboard --maxWorkers=2`: **58 files, 1217 passed, 0 failed** (26.85 s).
- `npx vitest run src/engine/palm/routerInvariants.test.ts --maxWorkers=2`: **5/5 runs passed** (18/18 each) +
  a sixth run with `NEN_PROP_SEED=1791488126` set, 18/18 (T14t correction: no code reads `NEN_PROP_SEED`, so that run used a random seed like the other five; HF4c review, finding 21).
- **Queued E2E gate (`ci-slot.sh`, ticket 199, slot 2, log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/hf4c-notes-20261210-010402.log`):**
  - `npm run build:e2e`: **PASS**
  - `e2e/hf4c-notes-gestures.spec.ts` + `e2e/hf4d-pen-window.spec.ts` + `e2e/gestures-touch.spec.ts` across
    `chromium-landscape`, `webkit-landscape`, `webkit-portrait`: **56 passed, 22 skipped, 0 failed** (5.7 m).
  - `e2e/hf4c-notes-gestures.spec.ts -g "staggered 2-finger tap" --repeat-each=10 --project=chromium-landscape`:
    **10 passed, 0 failed** (17.0 s).

### Proposed ADR-0006 amendment (HF4c, updated for Fix round 1)

Apply to `docs/adr/0006-input-gestures-platform-bridge.md` (bottom-up; rank 2 omitted since `b72bfd0` was reverted;
reflects findings 3, 5, and 14). T14t: the line numbers below are those of the integration head `7de5092e` (HF4c review,
finding 21); the first draft cited the release 1 blob (`bdf55093`). The amendment has since been applied, so the ADR
itself holds the review's R7 revision of this text (`docs/notes/HF4c-review.md`):

1. **§1, insert after line 39:**
   > Amended 2026-12-09 (HF4c): input times are event timestamps (`PointerEvent.timeStamp`). Gesture timers, late palm
   > reclassification and lifecycle ends (blur, hidden page) take the current time as the latest event timestamp plus
   > the time elapsed since it was handled (re-anchored on backward jumps > 10 s). The grazing buffer ends when
   > `performance.now()` reaches the touch's timestamp plus the buffer, so a touch handled late waits less, never more
   > than the buffer.
2. **§2, insert after line 91:**
   > Amended 2026-12-09 (HF4c rank 3): a touch that is palm by size at its down drops the touches still in the grazing
   > buffer that landed at most 75 ms before it. A touch landing within 75 ms after a size palm or after a touch
   > dropped this way, while any palm is down, is dropped too and counts as palm.
   > Amended 2026-12-09 (HF4c rank 5): when a touch still in the grazing buffer gets `pointercancel`, the touches
   > buffered with it are dropped too; none of them is palm.
3. **§3, insert after line 156:**
   > Amended 2026-12-09 (HF4c rank 6): a 1-finger tap waits while a touch that landed before its lift, within 75 ms
   > after its down, is still in the grazing buffer (§2), and fires once that touch leaves the buffer, not before 75 ms
   > and at most one buffer length after the buffer was due to end. If that touch survives and landed before the lift,
   > the two make one 2-finger gesture, so a staggered 2-finger tap undoes once.
   > Amended 2026-12-09 (HF4c rank 4): while a text box is edited, a second touch hands a 1-finger touch that started
   > in the editor to the palm shield and the recogniser, as if it had started on the canvas, so the two can pinch, pan
   > or 2-finger tap.
4. **§3, replace line 183:**
   `Draw mode or with the Text tool; the first tap is never delayed. No delay beyond the 75 ms arrival window, unless a touch that landed before its lift within it is still in the grazing buffer (§2); then the tap waits until that buffer ends (at most one extra buffer length).`
5. **§3, replace lines 190–191 (line 192 stays):**
   `- 1-finger touches that start inside the editor are not preventDefault()ed and reach the recogniser only when a second touch lands (the two then form a 2-finger gesture), so WebKit places the caret and shows selection handles and the loupe. The editor element gets`
6. **Amendment log, append after line 564:**
   `- 2026-12-09 · HF4c · §1, §2, §3 · input times are event timestamps (10 s backward re-anchor); a size palm drops buffered touches of a chord that began within 75 ms and chains 75 ms suppression while a palm is down; a system cancel drops the whole grazing group; a 1-finger tap waits for a buffered touch that landed before its lift within 75 ms (bounded to one extra buffer length); a second touch hands a text-box touch to the recogniser.`

### Kavin iPad retest steps

Native WebKit caret/selection/text-menu stability during a focused-text-box pinch and real iPadOS `timeStamp` vs
`performance.now()` clock drift remain **(unverified)** without a physical iPad. To verify on device:

1. **Focused text box pinch:** tap a text box so the caret and keyboard appear, rest 1 finger inside the box (try both
   immediate and ~1 s pause, in both Scroll and Draw modes), land a second finger and pinch-zoom. Confirm the page
   zooms smoothly, no stray stroke is drawn, and the caret/selection handles stay put; then tap/drag with 1 finger
   inside the box and confirm native caret placement still works, and drag 1 finger out to the top toolbar and lift
   to confirm no ghost finger remains.
2. **Switch tools / apps / sleep:** write with Apple Pencil, switch to another tool and back, switch to another iPad
   app (or lock/unlock the iPad) and back, then scroll, pinch, and 2-finger tap to undo. Confirm gestures still respond
   immediately without closing Safari.
3. **Held Pencil + palm:** put the Apple Pencil on the glass, pause motionless for > 2 seconds, rest your palm and try
   to drag, then continue drawing and lift. Confirm the page did not scroll and the stroke is one unbroken line.
4. **Staggered 2-finger undo:** draw a stroke, then 2-finger tap casually (slightly staggered). Confirm it undoes
   reliably without turning into two single taps.




