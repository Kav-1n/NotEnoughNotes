# HF4d — pen-window palm policy with camera-only relaxed touches (hotfix)

Date: 2026-12-09 (23:17 UTC). Branch `Kav-1n/ipad-hotfix-4d`, based on `eee8c87` (HF4b fix round 1). Not pushed.

## Outcome

Implemented the 1500 ms pen-window palm policy (`penWindowMs`, default `1500`, clamped `500–5000`, not a Settings
control) with camera-only relaxed touches (coordinator ruling `msg_f969a43f534c`):

- **Inside the pen window** (while a pen is down or hovering, and for `penWindowMs` after `lastPenT` on event time
  `e.t`) — or anywhere when One finger is **Draw** — today's HF4b limits apply unchanged for the touch's whole life
  (`contactSizePt` at down, `+12 pt` within `150 ms`, `+21 pt` later, plus HF4b rollback gates).
- **Outside the pen window** when One finger is **Scroll** or **Nothing**, the size cap relaxes to the slider maximum
  (**112 pt** at down, **124 pt** within `150 ms`, **133 pt** later), catching whole hands while letting flat fingers
  at `93.8` and `104.2 pt` scroll and pinch reliably.
- **Relaxed touches move the page only:** any touch that survived only because of the relaxed limits (at down or by
  growing past strict limits on move) may drive 1-finger scroll and 2-finger pan/pinch only. Any tap, double tap, long
  press, or 2-/3-/4-finger tap or hold with a relaxed member does nothing. If a relaxed touch would be claimed by a
  pointer interceptor or tool (selection transform, shape vertex, `moveHere`, lasso), the claim is cancelled cleanly
  and the touch is rejected as a `'size'` palm without scrolling. A strict touch growing past strict limits while in a
  tool/interceptor claim is reclassified as a `'size'` palm and reverted.
- **Unchanged:** pen lockout (`penLockoutMs`), pen arrival with camera rollback (`penArrivalMs`), Safari-tab edge
  guard, grazing buffer, cancel rules, draw-mode handover, and all strict-finger behavior.

## Standalone head

- Code + tests: `e95b345` (`feat(palm)`), `8da733b` (`test(palm)`), `c8393fd` (`fix(palm)` R1), `b8eb6ba` (`test(palm)` R2) on base `eee8c87`.
- Standalone head (including the `docs(notes)` commit): recorded in the **Merge with HF4c** section below.

### HF4b re-check additions (R1 & R2)

- **R1 (age guard on early rollback, `c8393fd`):**
  - `src/engine/palm/shield.ts`: changed `if (c !== null && (early || e.t - c.since < cfg.penArrivalMs))` to
    `if (c !== null && e.t - c.since < cfg.penArrivalMs)` so a palm joining a running scroll (`> 750 ms`) and growing
    past the cap within 150 ms ends in place instead of undoing the entire scroll.
  - **Interaction with relaxed-touch rule:** inside the pen window (or in Draw mode), a joining contact at `62.5 →
    104.2 pt` within 150 ms exceeds the strict `100 pt` cap, is rejected as `'size'`, and R1's age guard keeps the
    running scroll. Outside the pen window in Scroll/Nothing mode, `104.2 pt` is within the `124 pt` relaxed early cap,
    so the relaxed-touch rule decides first: the contact becomes relaxed and keeps driving the camera gesture; only
    growth past `124 pt` (e.g. `125 pt`) triggers palm rejection, where R1's age guard then keeps the running scroll.
  - **Fail-first (probe G1 in `shieldEngine.test.ts`):** failed before R1 (`expected -24 to be greater than 126`, whole
    1000 ms scroll undone); passed after R1 (`123 passed` in `shield.test.ts` + `shieldEngine.test.ts`).
- **R2 (E2E case 8 settle + early ~140 ms rollback case, `b8eb6ba`):**
  - `e2e/gestures-touch.spec.ts`: added `settledTopPt()` (two viewport snapshots 250 ms apart within `0.01 pt`) before
    reading `topBeforeSlowPalm` and after case 8, replacing the blind `expect.poll` with a single assertion, and added
    case 9 (`62.5 → 104.2 pt` at ~140 ms inside the 150 ms window, checked the same way).
  - **Fail-first (mutant `d` — no rollback in `touchMove`, run in `/tmp/hf4d-r2-mut`, deleted after):**
    `e2e/gestures-touch.spec.ts -g "HF4b"` on `chromium-landscape` **caught** mutant `d` at case 8
    (`Expected: < 2, Received: 85.33130194676133`). Passes with rollback enabled (`1 passed`, 1.3 m).

## Rule table at 64, 80, 88 and 112 pt

| Slider (`contactSizePt`) | Inside pen window / Draw mode (down / ≤ 150 ms / > 150 ms) | Outside pen window in Scroll/Nothing (down / ≤ 150 ms / > 150 ms) | Relaxed band (camera-only, no taps/holds/claims) |
|---|---|---|---|
| **64 pt** (min) | 64 / 76 / 85 pt | 112 / 124 / 133 pt | > 64–112 at down, > 76–124 (≤ 150 ms), > 85–133 (> 150 ms) |
| **80 pt** (HF1) | 80 / 92 / 101 pt | 112 / 124 / 133 pt | > 80–112 at down, > 92–124 (≤ 150 ms), > 101–133 (> 150 ms) |
| **88 pt** (default) | 88 / 100 / 109 pt | 112 / 124 / 133 pt | > 88–112 at down, > 100–124 (≤ 150 ms), > 109–133 (> 150 ms) |
| **112 pt** (max) | 112 / 124 / 133 pt | 112 / 124 / 133 pt | none (both rules are identical at 112 pt) |

## Files changed (standalone)

| File | Change |
|---|---|
| `src/engine/input/config.ts` | Added `penWindowMs: entry(1500, 500, 5000)` (not in `PALM_CONFIG_NAMES`) |
| `src/engine/input/gesture.ts` | Added optional `PalmHooks.isClaimed`, `PalmShield.isRelaxed`, `PalmShield.rejectRelaxed` |
| `src/engine/palm/shield.ts` | Added pen window (`inPenWindow`, `canRelax`), `oneFingerMode` dep, per-touch `outsideWindow` and `relaxed` tracking, `isRelaxed`, `rejectRelaxed`, and claimed-growth palm reclassification |
| `src/engine/input/router.ts` | Wired `isClaimed` in `palm.connect`; in `onDown`, cancels interceptor claims for relaxed touches and calls `palm.rejectRelaxed` without falling through to scroll |
| `src/engine/gestures/recognizer.ts` | Added `RecognizerEnv.relaxed?` and sequence `relaxed` latch (`noteRelaxed` on down/move); suppresses taps, double taps, long press, and 2/3/4-finger taps and holds when any member is relaxed |
| `src/engine/gestures/index.ts` | Wired `oneFingerMode` into `createPalmShield` and `relaxed` into `recognizerEnv` |
| `src/engine/input/config.test.ts` | Updated ranged-key assertion and added `penWindowMs` default/clamp test |
| `src/engine/gestures/index.test.ts` | Updated palm size `94 → 115` (outside window) and set `oneFingerMode: 'draw'` for live `contactSizePt` clamp test |
| `src/engine/palm/shield.test.ts` | Opened pen window for strict Rule 1 tests, updated Rule 3/4 growing-palm size `104.2 → 125`, added HF4d pen-window, boundary, hover, Draw-mode, `isRelaxed`, and `isClaimed` tests |
| `src/engine/palm/shieldEngine.test.ts` | Opened pen window for HF4b strict-palm tests; added HF4d real-engine tests for scroll/pinch, rollback on pen arrival, Draw mode, `text.insertAt`, `selection.selectAt`/long-press/double-tap, 2-/3-finger taps/holds + growing-into-relaxed hold, and real selection interceptor claim/growth |
| `e2e/hf4d-pen-window.spec.ts` | New E2E spec: 10× scroll and pinch at `104.2` and `93.8 → 104.2 pt`, strict rejection inside pen window, palm-before-pen rollback, 2-finger `104.2 pt` hold leaving history unchanged, and `104.2 pt` touch on selection leaving it in place |
| `e2e/gestures-touch.spec.ts` | Opened pen window before HF4b strict-palm cases 5/6 and 8 |
| `e2e/b13/settings.spec.ts` | Updated HF4b Test Pad outside-window palm size `93.8 → 114.6 pt` |
| `e2e/support/fingers.ts`, `e2e/support/README.md` | Updated `palmContact` default `96×104.2 → 115×125 px` (> 112 pt relaxed cap) |

## Content audit (Rule 6)

Audited every path a touch can take in Scroll and Nothing modes across all tools, interceptors, and gesture actions:

1. **Text tool active — 1-finger tap on empty canvas (`text.insertAt`, `src/features/text/controller.ts:456`):**
   Creates a new text item and history entry. **Handled:** `recognizer.ts` suppresses `fireTap` whenever `d.relaxed` is
   true; relaxed touches never invoke `text.insertAt`.
2. **Selection interceptor (`src/engine/input/router.ts:635`, `src/engine/selection/claims.ts:24-58`):**
   Runs before the gesture recogniser on any 1-finger touch regardless of `oneFingerMode`, claiming selection transforms
   (move/scale/rotate), shape vertex drags, `armedVertex`, `moveHere`, and lasso. **Handled:** in `router.ts`, if
   `palm.isRelaxed(c.id)` is true when `intercept(p)` returns a claim, the claim is cancelled (`onPointerCancel(p,
   'palm')`), `palm.rejectRelaxed(c.id)` emits a `'size'` palm, and the touch stays `'ignored'` (does not scroll). If a
   strict touch grows past strict limits while in a claim (`hooks.isClaimed(id)`), `shield.ts` reclassifies it as a
   `'size'` palm and reverts the claim.
3. **Text box & task checkbox (`selection.selectAt` → `tapText`, `src/features/text/kind.ts:238`):**
   A 1-finger tap on a task checkbox toggles the checkbox with a `'text.check'` history entry; tapping an already
   selected text box starts editing; tapping Study Tape toggles reveal (`src/engine/selection/tap.ts:43-54`).
   **Handled:** `recognizer.ts` suppresses `fireTap` when `d.relaxed` is true, so `selection.selectAt` never runs for a
   relaxed touch.
4. **2- and 3-finger taps/holds (`history.undo` / `history.redo`, `recognizer.ts:383,806`):**
   A resting hand with two contacts could trigger a 2-finger hold repeating undo and wipe the redo stack after a new
   stroke. **Handled:** `recognizer.ts` latches `d.relaxed = true` on `down` and `move` if any member is relaxed, and
   blocks `fireMultiTap`, `fireHold`, `fireLongPress`, and `fireTap` (including 1-finger empty-canvas double-tap zoom
   and `menu.context`).
5. **All other tools (ink tools, eraser, shape, laser, tape) with nothing selected:**
   1-finger drags only pan the camera (Scroll mode) or do nothing (Nothing mode); long-press only opens `menu.context`
   (blocked for relaxed touches too). Never draws ink or erases.
6. **Known gap — armed text-box placement (`src/features/text/controller.ts:378-407`) (corrected in HF4e):**
   Raw document `pointerdown`/`pointerup` listeners call `consumeTap` (`:407`) for a quick primary touch while the
   handle is armed, with no palm-shield check. This predates HF4d (which did not change it); a follow-up to route
   armed placement through the palm verdict is proposed in `docs/notes/HF4e.md`.

## Fail-first evidence and mutant table

### Fail-first on `eee8c87` (before production edits)

- `npx vitest run src/engine/palm/shield.test.ts src/engine/palm/shieldEngine.test.ts --maxWorkers=2 -t "HF4d"`:
  **6 failed | 1 passed | 107 skipped** (`shield.test.ts`: 93.8/104.2 rejected outside window, 72.9→104.2 rejected,
  `penWindowMs + 1` rejected, hover `+1501 ms` rejected; `shieldEngine.test.ts`: 104.2 scroll `topPt` stayed `-24`,
  palm-before-pen scroll `topPt` stayed `-24`).

### 5-mutant verification (run in `/tmp/hf4d-mut`, deleted after completion) (corrected in HF4e)

| Mutant | Result (`shield.test.ts` + `shieldEngine.test.ts`) | Failures |
|---|---|---|
| M1: window ignored (always relaxed) | **CAUGHT** | 22 failed at `31088df` (was 21 before R1/R2) |
| M2: never relaxed (window always open) | **CAUGHT** | 7 failed, 115 passed |
| M3: Draw guard removed | **CAUGHT** | 2 failed, 120 passed |
| M4: outside cap removed (`Infinity`) | **CAUGHT** | 7 failed, 115 passed |
| M5: relaxed members allowed in taps and holds | **CAUGHT** | 3 failed, 119 passed |

## Commands and results (standalone) (corrected in HF4e)

- `scripts/check-changed.sh -b eee8c87 -V`: **PASS** (Prettier, ESLint `--cache`, `tsc` on `ink`, `worker`, `app`,
  `node`; `-V` skipped Vitest, which hid two stale Test Pad tests later fixed in `ecd5e99`).
- `npx vitest run src/engine src/app/services/device --maxWorkers=2`: **48 passed (48), 922 passed (922)** at 23:17 UTC
  (**923 passed** at `31088df` after G1 in `c8393fd`) (14.92 s).
- `npm run build:e2e`: **PASS** (2.88 s).
- `E2E_PORT=5957 nice -n 10 dbus-run-session -- npx playwright test e2e/hf4d-pen-window.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2`: **6 passed, 0 failed** (2.6 m).
- `E2E_PORT=5957 nice -n 10 dbus-run-session -- npx playwright test e2e/gestures-touch.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2`: **38 passed, 22 skipped, 0 failed** (3.1 m).
- `E2E_PORT=5957 nice -n 10 dbus-run-session -- npx playwright test e2e/b13/settings.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2`: **27 passed, 0 failed** (1.3 m).
- `E2E_PORT=5957 nice -n 10 dbus-run-session -- npx playwright test e2e/harness.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2`: **4 passed, 2 skipped, 0 failed** (4.7 s).

## Proposed ADR-0006 §2 amendment text (lines ≤ 120 chars)

```markdown
> Amended 2026-12-09 (HF4d): outside the 1500 ms pen window in Scroll/Nothing modes, size relaxes to 112/124/133 pt
> for camera scroll/pan/pinch only; relaxed touches never tap, hold, or claim tools/interceptors.

| **Pen window:** strict contact size applies while the pen is active and for this long after | 1500 ms | 500–5000 |

- **Pen window and relaxed touches (HF4d).** Under the iPad UIKit ~10.42 pt diameter step model (**unverified**
  on-device), flat fingertips and palms overlap at 93.8–104.2 pt. While the pen is down or hovering and for
  `penWindowMs` (1500 ms) after the last pen event — or anywhere in Draw mode — strict `contactSizePt` limits apply
  for the touch's whole life. Outside the pen window in Scroll or Nothing mode, the cap relaxes to the slider maximum
  (112 pt at down, 124 pt within 150 ms, 133 pt later) so flat fingers scroll and pinch reliably while whole hands are
  still rejected. Any touch that survives only under the relaxed cap is marked relaxed and may drive camera scroll,
  pan, and pinch only: taps, double taps, long presses, and 2-/3-/4-finger taps or holds with a relaxed member do
  nothing, and interceptor or tool claims reject the touch as a `'size'` palm without scrolling.
```

## Proposed Settings copy for the Contact size slider (not changed in code)

- Label: **Contact size** (unchanged)
- Proposed helper/subtitle copy:
  > Strict limit while writing with Apple Pencil or in Draw mode. When scrolling or pinching without the Pencil, flat
  > fingers up to 112 pt are allowed for moving the page only.

## Draft known-issue entry (`docs/KNOWN_ISSUES.md`, not edited here) (corrected in HF4e)

- **A resting hand can leave a small scroll (HF4d).** Outside the 1.5 s pen window in Scroll mode, a hand contact up
  to 112 pt can scroll or zoom the page (never ink, tap, hold, undo or move a selection). If it starts moving the page
  more than 0.75 s before Apple Pencil touches down or hovers, it becomes a palm when the Pencil arrives, but the page
  is not moved back.

## Retest steps for Kavin (iPad Safari tab & Home Screen app) (corrected in HF4e)

1. Put Apple Pencil down on the table, or hold it well away from the screen. Wait 2 seconds, then in a multi-page note
   do 10 one-finger scrolls and 10 two-finger pinches using a flat finger or thumb. Every scroll and pinch should
   move/zoom smoothly without jumping back.
2. Draw a stroke with the Apple Pencil, then immediately (within 1 second) rest your palm on the glass — it must be
   rejected with no page movement.
3. Put Apple Pencil down on the table, or hold it well away from the screen. Wait 2 seconds, rest your palm on the
   glass and drag slightly, then bring the Apple Pencil down within half a second — passes if the page does not move,
   or it moves and snaps back.
4. Draw two strokes with Apple Pencil, then put it down on the table, or hold it well away from the screen. Wait 2
   seconds, then rest two broad contacts (or your palm + flat thumb) still on the glass for a full second — it must
   NOT trigger Undo or wipe your strokes.
5. Select a stroke, then put Apple Pencil down on the table, or hold it well away from the screen. Wait 2 seconds,
   then try to drag the selection with a broad palm contact — the selection must stay in place and the page must not
   scroll.
