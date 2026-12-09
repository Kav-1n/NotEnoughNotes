# HF4b review — finger scroll, pan, pinch and taps on a real iPad (hotfix review)

Date: 2026-12-09 (UTC). Reviewer: Opus (review only, no code changed). Branch `Kav-1n/ipad-hotfix-4b`, range
`68f6943..bd8e848` (`0e3e906` fix, `2833385` tests, `bd8e848` note). Port 5955. Builder brief
`/tmp/coordmsg/train12/brief-HF4b.md`, builder note `docs/notes/HF4b.md`.

## Verdict

**FIX NEEDED: 0 blockers, 1 major, 5 minors, 4 nits.**

The 88 pt default and the +12 pt move margin fix the reported failure under the step model. The unit and E2E
fail-first proofs hold, palms that land above the cutoff are still rejected, and the pen rules are byte-identical.
The major is a palm regression. The 150 ms window removes the size check for the rest of a contact's life, so a palm
that lands small and settles past 100 pt after 150 ms now scrolls the page. 68f6943 caught that palm (probe a1: head
+257 pt and no palm; base palm at 75 ms and rolled back). Only a Pencil landing within 750 ms of the scroll's start
undoes it, and it does so with a visible jump. The fix is small (finding 1). If the coordinator ships bd8e848 tonight
anyway, Kavin should be told to watch for the page moving when he rests his hand before writing (retest step 3).

## Findings

### 1. MAJOR: a palm that settles after 150 ms is never re-checked and moves the page (regression from 68f6943)

- **Where:** `src/engine/palm/shield.ts:401-406` (`e.t - k.startT > PALM_GROWTH_WINDOW_MS` returns `pass` for any size),
  `shield.ts:143` (150 ms). The base comment read "rule 1 is re-checked on every move"; base caught any growth past
  80 pt at any time (`68f6943:shield.ts:383`).
- **Evidence (probes, real engine: router + shield + recogniser, `oneFingerMode: 'scroll'`, the default at
  `keys.ts:96`):** a palm lands at 62.5. It grows to 72.9 at 50 ms, 83.4 at 75, 93.8 from 100 to 150 ms (all within the
  100 pt limit), then 104.2 at 175, 114.6 at 200 and 125 at 250, while drifting.
  - Head: the page scrolls 257 pt, with no `palm` event (`scroll1`, `drag1`).
  - Base: palm at 75 ms; the camera eases back to 0.
  - Same input, the Pencil lands at 400 ms with the palm still down. Head: the page sits at +257 pt, then jumps back
    to 0 (pen arrival, instant rollback). Pencil at 900 ms: the page stays at +257 pt; only a `palm` (pen) is reported.
  - Nothing else stops it. There is no lockout (no pen in the 300 ms before its down). The edge guard covers only the
    24 pt bands. The recogniser treats it as a one-finger scroll. If the palm lifts before the Pencil lands, nothing
    undoes the scroll. With Draw with finger on, the same palm draws a stray stroke.
- **Why major:** this reaches Kavin directly as page jumps while he writes, and it removes protection the live build
  has. ADR-0006 §2 re-checks size on every move "because palms often land small and grow"
  (`docs/adr/0006-input-gestures-platform-bridge.md:111-112`). The literature on palm rejection (Schwarz et al., CHI
  2014) classifies touches iteratively over windows of up to 500 ms because palm features unfold over time. The
  150 ms value has no source. The brief's first-N-ms option needs a guard after N.
- **Fix:** keep a size check with no time limit at a higher cap, and roll back late only while the claim is young:
  ```ts
  const PALM_LATE_MARGIN_PT = 21; // ~two steps: 109 pt at 88, midway between 104.2 and 114.6
  // touchMove, replacing :400-406
  const k = touches.get(id);
  if (k === undefined) return 'pass';
  const early = e.t - k.startT <= PALM_GROWTH_WINDOW_MS;
  const limit = cfg.contactSizePt + (early ? PALM_GROWTH_MARGIN_PT : PALM_LATE_MARGIN_PT);
  if (Math.max(e.width, e.height) <= limit) return 'pass';
  // after the window: reclassify, and roll back only if e.t - c.since < cfg.penArrivalMs, as arrive() does
  ```
  After 150 ms a 104.2 contact (a 72.9 lander flattened three steps, or an 83.4 lander flattened two) stays a finger,
  and `shield.test.ts:288` (52.1 → 104.2 at 160 ms) passes unchanged. A palm is caught once it reaches 114.6. Tests:
  the a1 input rejected and rolled back at 200 ms; an 83.4 finger reaching 104.2 at 400 ms stays a finger; one E2E
  palm case that grows after 150 ms in real time. A simpler alternative is to delete the window (mutant c1): every
  finger in the brief's range (≤ 93.8) still passes, a 104.2 contact is then a palm at any time, and only
  `shield.test.ts:288` changes.

### 2. MINOR: Kavin's stored Contact size may not be 88; the retest step is conditional (check 2b)

- **Where:** `src/app/services/device/store.ts:70-80` (load + parse), `:142-177` (`set` deletes the row when the value
  equals the default), `:179-200` (`reset` deletes it), `:134-140` (`get` falls back to the code default);
  `keys.ts:66-78` (clamp to 64–112), `keys.ts:85`; builder note `HF4b.md:171-172`.
- **Evidence:** each key has its own row, so saving another gesture setting never pins Contact size. Outcomes:

  | Device history | Contact size after this update |
  |---|---|
  | Never moved the slider, or set it to exactly 80 under HF1 (row deleted) | **88** |
  | Any other value under HF1, e.g. 112 after the 20:12 request | kept; at 112, 93.8 and 104.2 palms pass at the down |
  | Moved under the pre-HF1 scale (32–56) | clamps to **64**: 72.9 and 83.4 landers are palms at the down |

  The pre-HF1 scale shipped from `a2920dc` to `08bc308`. At 64 every 72.9 or 83.4 landing is still a palm, so HF4b
  barely helps that device, and a legacy row would itself produce "gestures fail most of the time" on 4c226b7.
  HF1's no-migration decision assumed that fingertips stay below 63 pt (`HF1.md:120-125`); HF4b's step model says
  otherwise.
- **Fix:** make the retest step unconditional (retest step 1 below). Migrating an untouched 80 is moot because no row
  exists. A legacy row is detectable, since the current UI cannot store a value below 64. Optional (coordinator
  decision, because it reverses HF1's no-migration rule): on load, drop a `palm.contactSizePt` row whose raw value is
  below 64. "Reset gestures to defaults" also resets the synced gesture and Pencil actions and all 8 palm sliders
  (`src/app/keyboard/settingsRows.ts:57-65`), so the instruction says so.

### 3. MINOR: the cause is called "Confirmed" without device evidence; two audit items are unproven

- **Where:** `HF4b.md:21` ("Confirmed cause"), `:31-33` ("from developer reports", no URL), `:64-65`, `:8-11`.
- **Evidence:**
  - The WebKit chain is real. I re-checked it on WebKit `main`: `PointerEventIOS.cpp:114-115`, width = 2 × radiusX;
    `WKTouchEventsGestureRecognizer.mm:267,352` takes the radius from `majorRadius`; `NativeWebTouchEventIOS.mm:93-114`
    sets radiusX = radiusY = `majorRadiusInWindowCoordinates`. The fixed 12.1 radius applies only under
    `FIXED_IOS_TOUCH_POINT_RADIUS`, which is visionOS-only (`PlatformEnableCocoa.h:382-383`).
  - The 5.21 pt step is unverified: I found no developer report. Page-zoom scaling of the radius is also unverified;
    Kavin is at 100%.
  - Kavin's numbers and trace were never received. So the mechanism reproduces the symptom, but it is not proven to
    occur on his iPad.
  - The iPadOS three-finger HUD claim ("only with a focused editable") has no source. Whether iPadOS sends
    `pointercancel` on a three-finger tap in a Safari tab is unmeasured, and that would be a second cause for the
    redo tap.
- **Fix:** retitle the section to "Most likely cause (unverified on device)", cite or drop "developer reports", mark the
  system-gesture item unverified, and ask for the trace's `pointercancel` count on a failed three-finger tap.

### 4. MINOR: the E2E never exercises the new move rule; four of five mutants survive it

- **Where:** `e2e/gestures-touch.spec.ts:557` (widths stop at 83.4, below the 88 cutoff), `:548-720`.
  `fingerSequence` dispatches synchronously, so each gesture sits in the 50 ms grazing buffer. Palm case 6 therefore
  tests only the held-drop path, never a live rollback.
- **Evidence:** E2E mutants a, b, c1 and d pass both HF4b specs; only c2 is caught (`:718`, `drag1` instead of `palm`).
  The unit suites catch all five. Mutant c1 is caught by a single test, and the shieldEngine HF4b tests catch none of
  a, b or c1 (mutation table below).
- **Fix:** in the scroll and pinch loops, step 72.9 → 93.8 (it must stay a finger: 93.8 is above the 88 cutoff, so
  mutants a and b fail). Add one real-time case (`page.waitForTimeout` between steps) where a released contact grows
  and is rolled back. Add a second post-window unit test, e.g. 83.4 → 104.2 at 200 ms is a finger.

### 5. MINOR (pre-existing): a finger rejected at the down is invisible to the recogniser, so taps invert

- **Where:** `src/engine/input/router.ts:834-838` (`onDownIgnored`); `recognizer.ts:770` (multi-tap counts the fingers
  it saw).
- **Evidence (probes, identical at base):**
  - A three-finger tap with one finger at 93.8 fires **undo2**, the opposite of redo.
  - A two-finger tap fires `tap1`.
  - A pinch with a 93.8 thumb becomes a one-finger scroll (x +52.5 pt, no zoom).

  At 88 this needs a 93.8 contact (it needed 83.4 at 80), so it is rarer, not gone.
- **Fix (follow-up):** a size reject within `multiFingerArrivalMs` of a live sequence (no pen) cancels the sequence, so
  no fewer-finger action fires.

### 6. MINOR (pre-existing): the stagger corner case (check 2c)

- **Evidence (probe grid, identical at base):** a two-finger tap fails (`tap1` × 2, no undo) exactly when finger 2
  lands 51–75 ms after finger 1 **and** finger 1 lifts before finger 2's buffer ends (its down + 50 ms):

  | Stagger (ms) | Finger-1 contact giving undo2 | Giving tap1 × 2 |
  |---|---|---|
  | 30, 45 | 80–160 ms (all) | none |
  | 55, 60 | ≥ 110 ms | 80, 100 ms |
  | 70 | ≥ 120 ms | 80–110 ms |
  | 75 | ≥ 130 ms | 80–120 ms |
  | 80 (above 75 by design) | none | 80–120 ms |

- **How often:** natural chord landings are mostly within 30–50 ms (Westerman 1999, via search summary,
  **unverified**), and taps last about 80–150 ms (**unverified**). That gives an estimated 2–10% of two-finger taps
  (more for a sloppy tapper). This cannot explain "fails most of the time" (the size rule and a legacy stored value,
  finding 2, can), so it is graded minor.
- **Fix (follow-up):** when finger 1 lifts while a touch that landed within `multiFingerArrivalMs` of its down is still
  held, defer `tap1` until that group is released.

### 7. NIT: ADR amendment text (check 8)

- `HF4b.md:83`, the proposed table row, is 181 characters; check 8 asks for at most 120, and HF1 kept the same ADR row
  at 116. The prose lines `:86-95` fit. The row also says "within the first 150 ms of moves", but the window counts
  from the down (`shield.ts:403`). Suggested row (114 characters; add "or > limit + 21 later" if finding 1 lands):
  ```text
  | **Contact size:** palm if max(w, h) > limit on down, or > limit + 12 pt within 150 ms of down | 88 pt | 64–112 |
  ```
- `:90-91` states "palms land at 93.8 pt and above" as fact: mark it as the working assumption that H1 calibrates.
- `HF4b.md:75-76` cite `shield.ts:135` and `:142`; the constants are at `:136` and `:143`.
- The ADR files are unchanged in the range. When the amendment lands, a `> Amended 2026-12-09 (HF4b)` line under §2
  and an Amendment log entry would match the ADR's other amendments (HF1's `638ebcb` added neither).

### 8. NIT: stale references the diff left behind

- `e2e/support/README.md:13` still says `palmContact (68×84 px)`; it is now 96 × 104.2.
- `src/engine/palm/routerInvariants.test.ts:784-788` says "larger than contactSizePt (80)", and its palm sizes are
  {81, 120}. 81 is now a finger, so the property test's palm branch is only 120: use 89 or 94.
- `src/app/keyboard/testPad.test.ts:276` comment "(80 pt)".

### 9. NIT: the builder note leaves out three facts

- Ticket 153 failed twice (`gestures-touch.spec.ts:801`, "palm-sized contacts are rejected", webkit-landscape and
  chromium-landscape) because the old 68 × 84 palm is now a finger at 88. That failure led to the `palmContact` change.
- The finger limit (an 83.4 lander that flattens two steps within 150 ms is dropped: see the margins) is not stated.
- The slow-palm limit (finding 1) is not stated. The Outcome's "reliably" (`:8-11`) should carry these caveats.

### 10. NIT: the test pad rounds `w:`

`GestureTestPad.tsx:184` shows `Math.round` (83.4 reads 83, 93.8 reads 94); the HUD shows one decimal
(`DiagnosticsHud.tsx:95-97`). For calibrating the step size, ask Kavin to use the HUD's touch details (retest step 4).

## Check 1: the cause audit

| Rule | Evidence checked | Second cause left open? |
|---|---|---|
| Size cutoff 80, re-checked on every move | WebKit source (finding 3), base code, fail-first tests, probes | Most likely cause; step size unverified |
| Stored Contact size | `store.ts`, `keys.ts`; defaults 40 (32–56) → 80 → 88 | **Yes** on a legacy row (64, finding 2); not audited |
| Pen lockout, `PEN_STALE_MS` 2000 | `shield.ts:292-297, 382`; no pen events in finger-only use | No for finger-only use |
| Grazing buffer and groups | `shield.ts:245-287`, probe grid | Small: the stagger case (finding 6) |
| 24 pt edge guard (Safari tab) | `shield.ts:300-305` | No, away from the left and right edges |
| Pen arrival 750 ms | `shield.ts:329-351` (pen down or hover only) | No |
| `pointercancel`, `cancelShortMs` | `touch-action: none` (`dom.ts:26`), `preventDefault` (`router.ts:1110-1125`) | Unmeasured (finding 3) |
| Recogniser timings 75, 240, 12, 8 | `recognizer.ts:436, 741-746, 770`, probes | Inverted taps (finding 5) |
| iPadOS three-finger gestures | the builder's claim has no source | Possible for the redo tap; unverified |
| Playwright emulation | `fingers.ts` used constant widths before HF4b | Fixed by the new step widths |

The router's own pen lockout (`router.ts:627`) has no stale timeout; that is pre-existing and noted only.

## Check 2: the rule and its numbers

Step model (diameter n × 10.42; **unverified**): 41.7, 52.1, 62.5, 72.9, 83.4, 93.8, 104.2, 114.6, 125.0.

| C | Accepts at down (spare) | Rejects at down (spare) | Move limit, ≤ 150 ms | 72.9 lander grows to | 83.4 lander |
|---|---|---|---|---|---|
| 64 (min) | 62.5 (1.5) | 72.9 (8.9) | 76 | palm at the down | palm at the down |
| 80, HF1 rule (base) | 72.9 (7.1) | 83.4 (3.4) | 80, at any time | no step (83.4 is a palm) | palm at the down |
| 80 kept, HF4b rule | 72.9 (7.1) | 83.4 (3.4) | 92 | 83.4 only (93.8 dropped) | palm at the down |
| **88 (new)** | 83.4 (4.6) | 93.8 (5.8) | 100 | 93.8, two steps (6.2 spare) | 93.8; 104.2 is dropped (−4.2) |
| 112 (max) | 104.2 (7.8) | 114.6 (2.6) | 124 | 114.6 | 114.6; 125 is dropped |

Under the HF4b rule at every C, nothing checks size after 150 ms (finding 1).

- **A 93.8 flat thumb or finger at the down** is a palm (93.8 > 88). It turns redo3 into undo2 and a pinch into a
  scroll (finding 5).
- **An 83.4 finger reaching 104.2 inside 150 ms** is dropped. Probe e: the zoom reaches 1.338×, a palm is reported at
  100 ms, and the camera is restored exactly (topPt, xPt, zoom, fitWidth). The other finger stays dead until it lifts.
  This is outside the brief's finger range (land ≤ 72.9, up to two steps), so I treat it as an accepted tradeoff.
- **Palms that now pass:** an 83.4 palm at the down (rejected at 80); a palm that creeps to ≤ 100 within 150 ms; a palm
  that grows past 100 after 150 ms (finding 1).
- **Robustness to the real step size s:** 88 separates step 8 from step 9 for s in (9.78, 11.0]. The 100 pt limit
  separates step 9 from step 10 only for s in (10.0, 11.1]; at s ≤ 10.0 a palm at step 10 passes the move check.
- **Recommendation: keep 88.** Any value from 84 to 93 accepts 83.4 landers and rejects 93.8 landers; 88 sits near
  the middle of that gap (88.6), with about half a step of spare on each side. 80 fails the brief: a 72.9 lander
  cannot flatten two steps, and a flat 83.4 landing is a palm. From 94 up, 93.8 palms pass at the down, and from 105
  up, 104.2 palms pass too.
- **Only Kavin's on-device numbers can settle:** the real step size; the landing and flattened widths of a fingertip,
  a flat finger and a thumb in a scroll and a pinch; palm landing widths and how fast they pass 100 and 109; and
  whether failed three-finger taps show `pointercancel`.

**State-machine edges (probes; head vs base):**

| Edge | Head (bd8e848) | Base (68f6943) |
|---|---|---|
| 72.9 → 104.2 at 150 ms; at 151 ms | 150: palm, rolled back (window inclusive); 151: finger | palm in both |
| 72.9 → 100 / 100.1 at 100 ms | 100: finger; 100.1: palm | palm in both |
| Pan; finger 2 lifts at 200 ms, finger 1 → 104.2 at 300 | +150 pt kept; lone finger idle; no palm | palm at 300; pan eased back to 0 |
| Pinch; one finger grows (≤ 150 ms; later) | ≤ 150 ms: pinch rolled back exactly; later: nothing | 83.4 finger a palm at the down; other scrolls +70.8 |
| Palm lands at 93.8 during a two-finger pan | palm at the down; the pan continues (+332 pt) | same |
| Palm lands at 52.1 in a pan, 104.2 at 277 ms | joins at 250 as a third finger, ending the pan (+182 kept); palm at 277; no resume | same |
| Rollback exactness | eased restore lands on `c.before` exactly (JSON-equal camera, probe e) | same code (`shield.ts:213-224`) |

## Check 3: palms and the Pencil

- `git diff 68f6943 bd8e848 -- src/engine/palm/shield.ts` touches only `touchMove`, the two constants and comments.
  `config.ts` changes only the default. Pen lockout, `PEN_STALE_MS`, grazing, edge band, pen arrival, cancel and
  rollback code are byte-identical.
- The resting-palm-while-writing tests pass (lockout palm, stroke committed, camera unchanged).
- Existing palm tests changed only boundary literals: down 80 → 88, move 80 → 100 and 81 → 101, growing palms 90/100 →
  104.2, P5b 90 → 104.2, `index.test.ts` 81 → 94, defaults 80 → 88, and `palmContact` 96 × 104.2. Each one follows from
  the new rule and is listed in `HF4b.md:145-157`.

## Check 4: the test pad and the HUD

The pad mounts the same engine (`testPad.ts:285-297`: `createEngine`, device settings through
`createEngineDeviceSettings`), and its chips come from the same gesture events. `settings.spec.ts:383` passes on all
three projects. `w:` reads the same `PointerEvent.width` that the router hands the shield (`router.ts:276, 806`;
`touchDetails.ts:237-270`). It shows the latest width, not the landing width, and the pad rounds it (finding 10). None
of these files changed.

## Check 5: tests, fail-first and mutants

Fail-first on 68f6943 with the new tests (`/tmp` copy):
- Unit `-t HF4b`: **10 failed, 14 passed** (as in the note).
- E2E (chromium-landscape): gestures fail at `:611` (topPt) and settings at `:401` (chip); both as in the note.

Head:
- `npx vitest run src/engine/palm src/engine/gestures src/engine/input src/app/services/device
  src/app/keyboard/testPad.test.ts --maxWorkers=2`: **15 files, 485 passed**.

| Mutant (in a /tmp copy of bd8e848) | Unit (palm, gestures, testPad) | E2E HF4b gestures | E2E HF4b settings |
|---|---|---|---|
| a. `touchMove` back to `<= contactSizePt` | caught: 3 failed (shield.test only) | survived | survived |
| b. grown limit = cutoff (margin 0) | caught: 2 failed | survived | survived |
| c1. window removed (re-check forever) | caught: 1 failed (one test) | survived | survived |
| c2. window = −1 (no move check at all) | caught: 10 failed | **caught** (`:718`, `drag1`) | survived |
| d. no camera rollback on a late palm | caught: 5 failed | survived | survived |

- Each 10× loop changes the width per move on real DOM PointerEvents (router → shield), but only up to 83.4 and inside
  the hold (finding 4).
- Palm case 6 fails when palms get through (c2).
- Palm case 5 would fail at any cutoff ≥ 93.8 (by reading the code; not run).

## Check 6: E2E runs

Command per spec: `E2E_PORT=5955 nice -n 10 dbus-run-session -- npx playwright test <spec> --project=chromium-landscape
--project=webkit-landscape --project=webkit-portrait --workers=2`, against one `npm run build:e2e` at the head.

- `e2e/gestures-touch.spec.ts`: **38 passed, 22 skipped, 0 failed** (2.8 m). HF4b `:548` passed on all three projects.
- `e2e/b13/settings.spec.ts`: **27 passed, 0 failed** (1.4 m). HF4b `:383` passed on all three projects.
- Builder tickets:
  - **154:** 69 passed, 24 skipped, 0 failed (4.3 m; gestures, settings and harness). This matches the note and my
    65 passed + 22 skipped, plus harness.
  - **153:** 2 failed, 67 passed (finding 9).

## Check 7: scope and merges

- `git diff --stat 68f6943 bd8e848`: 14 files, +779/−56. Only palm and gesture code (`shield.ts`, `config.ts`,
  `keys.ts`), their tests and E2E helpers, `src/test/services.ts` and the note changed.
- Nothing changed in ink, snap, pen tool, router, recogniser, `src/ui` or `docs/adr`. No copy changed.
- Secrets grep: none. The largest file is 42,943 bytes; no binaries.
- `git merge-tree --write-tree bd8e848 refs/heads/<branch>`: all exit 0, no conflicts.
  - train-12 `6f6fd12`: tree `a1f2f40`. Its only overlap, `gestures-touch.spec.ts:81-87, 580-586`, is disjoint, and
    it adds no new test pinned to 80.
  - ipad-hotfix-3 `59794dc`: tree `3f1bfad`.
  - ipad-hotfix-4a `68f6943`, the base: tree `93624be`.

## Check 8: ADR text

Accurate to the code at bd8e848 and short (10 prose lines, about as long as HF1's bullet). One line is too long, the
row's "of moves" is imprecise, and the palm claim is stated as fact: finding 7. `docs/adr` is unchanged in the range.

## Check 9: retest steps for Kavin (Safari tab, landscape)

1. Settings › Gestures: Contact size must read **88 pt**. If it reads anything else, tap **Reset gestures to defaults**
   (this also resets the gesture and Pencil actions) or drag the slider to 88.
2. In a multi-page note, do each of these 10 times: one-finger scroll with a flat finger, two-finger pan, and pinch in
   and out. Then do a two-finger tap (undo) and a three-finger tap (redo) 10 times each. All should work.
3. Write for a minute with your hand resting on the glass. Also rest your hand first, wait two seconds, then write. The
   page must not move or jump, and there must be no stray marks.
4. If anything fails, repeat it on the Live gesture test pad and send the chip that lit and the HUD touch-details `w:`
   values (one decimal) for the finger, the thumb and the palm, at landing and when settled.
5. Repeat steps 2–3 in the Home Screen app.

## Commands run (all in /tmp copies except the E2E at the head and git)

- `/tmp/hf4b-review-base`: `git archive 68f6943` plus bd8e848's 10 changed test files, `cp -al node_modules`. Unit
  fail-first, E2E fail-first and the base probe ran here.
- `/tmp/hf4b-review-mut` with `run-e2e-mutants.sh a c2 d b c1`: build, then `-g HF4b` per spec on chromium-landscape at
  port 5955. The script restored the original `shield.ts` (`diff -q` clean).
- `/tmp/hf4b-review-probe`: a temporary vitest file reusing the `shieldEngine.test.ts` rig, 57 cases, run at the head
  and at the base (all ran; results above).
- `git diff --stat`, `--numstat`, secrets grep, `merge-tree` ×3; `awk 'length>120'` on `HF4b.md`; WebKit sources
  fetched from GitHub `main`.

## Sources

- WebKit `main`: <https://github.com/WebKit/WebKit/blob/main/Source/WebCore/dom/ios/PointerEventIOS.cpp>,
  <https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm>,
  <https://github.com/WebKit/WebKit/blob/main/Source/WebKit/Shared/ios/NativeWebTouchEventIOS.mm>,
  <https://github.com/WebKit/WebKit/blob/main/Source/WTF/wtf/PlatformEnableCocoa.h>.
- Apple: <https://developer.apple.com/documentation/uikit/uitouch/majorradius>,
  <https://developer.apple.com/documentation/uikit/uitouch/majorradiustolerance>.
- Schwarz, Xiao, Mankoff, Hudson, Harrison, "Probabilistic Palm Rejection Using Spatiotemporal Touch Features and
  Iterative Classification", CHI 2014. Iterative classification up to 500 ms; summary only, PDF not reached
  (**unverified** details).
- Westerman, "Hand Tracking, Finger Identification, and Chordic Manipulation on a Multi-Touch Surface", PhD thesis,
  1999. Chord asynchrony figures come from a search summary (**unverified**).

## Re-check of fix round 1

Date: 2026-12-09 (UTC), 22:38–23:20. Reviewer: Opus (review only, no code changed). Range `3edf40c..eee8c87`
(`6df192a` fix, `614949a` tests, `eee8c87` note). Port 5955. Handoff `/tmp/coordmsg/train12/handoff-HF4b-fix1.md`,
builder note `docs/notes/HF4b.md` § Fix round 1.

### Verdict (re-check)

**PASS: 0 blockers, 0 majors, 2 minors (R1 old behaviour, R2 a test gap), 2 nits.**

The late cap closes finding 1. The a1 palm that ended at +375 pt with no palm at bd8e848 is now a palm and the page
eases back to its start; the +257 pt case is now a unit test that fails on bd8e848. Slow palms that reach 114.6 pt at
400 or 700 ms are rolled back. Past 750 ms they end the scroll in place, with no momentum. At the 88 pt default no
finger in the brief's step model crosses 109 pt. The migration drops only raw values below 64, and the new unit tests
fail on bd8e848 (2 + 2 + 1). The E2E now steps 72.9 → 93.8 pt in all three loops and catches mutants a, b, c1, c2
and e. Its rollback check is blind, though (R2): the poll passes before the scroll shows, so the no-rollback mutants
pass it, as the builder's table says for d. The unit tests catch every mutant. Nothing else in the shield changed,
the three specs pass on all three projects with the gate's counts, and the branch merges cleanly into the five
branches. R1 is old (bd8e848 behaves the same) and R2 is a test gap; neither blocks release 1.

### New findings

#### R1. MINOR (old; bd8e848 the same, 68f6943 by reading): a palm joining a running scroll undoes the whole scroll

- **Where:** `src/engine/palm/shield.ts:425`. The early branch rolls back whatever the claim's age. `shield.ts:503-506`:
  `extendCameraClaim` adds the joining id but keeps the scroll's `since` and `before`.
  `src/engine/gestures/recognizer.ts:571`: `joinScroll` sends `join: true`.
- **Evidence (probe G1, real engine, `oneFingerMode: 'scroll'`):**
  - A finger scrolls 193 pt in 1000 ms.
  - A palm lands as a second contact at 1000 ms at 62.5 pt, drifts with the finger, and reaches 104.2 pt at 1100 ms.
  - Head and bd8e848: a palm (`size`) is reported, and the camera eases from +214 pt back to 0. The finger's whole
    second of scrolling is undone, not only the palm's 100 ms.
  - G2 (same input, but 114.6 pt at 1300 ms, the late branch): the head ends in place at +263 pt, which is right.
  - 68f6943 rolls back on any growth past 80 pt at any time, so this is not a regression.
- **Why minor:** it needs a palm that lands during a one-finger scroll and grows more than 12 pt past the cutoff
  within 150 ms. The cost is a jump back, with no data lost. No finger in the brief's model triggers it. Kavin's
  report that scrolling fails could include it, so HF4c should know about it.
- **Fix:** guard the rollback by the claim's age on both branches:
  `if (c !== null && e.t - c.since < cfg.penArrivalMs) rollback(c, true);`.
  - For a fresh claim, `since` is at or after the down, so `early` already means young.
  - With this change applied as mutant g, all 351 palm, gesture and test-pad tests pass, the E2E passes, probes A, B
    and E are unchanged, and G1 ends in place at +220 pt.
  - The fuller follow-up is to record the camera when a contact joins and roll back a joined contact only to that
    point.
  - Test: G1 as a `shieldEngine` case that expects `palm` and the scroll kept.

#### R2. MINOR: E2E case 8 cannot see the rollback it checks, so the no-rollback mutants pass it

- **Where:** `e2e/gestures-touch.spec.ts:805-807`. The `expect.poll` on `|topPt − topBeforeSlowPalm| < 2` passes
  on its first sample, taken right after the in-page sequence ends. At that moment the viewport snapshot does not yet
  show the scroll.
- **Evidence (browser probe):** a temporary spec on chromium-landscape at port 5955 ran case 8's exact steps, with a
  viewport snapshot before each event, right after the up, and 900 ms later.
  - With or without the mutant, `topPt` keeps its start value from the down until after the up. Case 7 behaves the
    same: its +87.2 pt shows only in the 900 ms snapshot.
  - Code as is, on a settled page: 900 ms later `topPt` is still the start value (rolled back).
  - Mutant d (no rollback): 900 ms later the page is **54.5 pt** further on than with the code as is, both after a
    settled page and straight after case 7. The E2E's first poll sample still reads the start value, so it passes.
  - This is why d and dL pass the HF4b test (check 4); the builder's table records d as surviving.
  - Case 6 is blind in the same way, and more: its palm comes at 85 ms, before any scroll reaches the camera, so even
    with no rollback the page ends where it began (probe: +0 pt at 900 ms).
  - The rollback is covered at engine level (`shieldEngine.test.ts:563` and its 52.1 → 104.2 pt test; `shield.test.ts`
    a1), so every mutant is still caught by some test, as check 4 requires.
- **Why minor:** the core of the fix (a slow palm must not move the page) is checked only at engine level. A
  browser-only failure of the rollback or its ease would pass the E2E, while the note and the case's comment say
  "rejected & rolled back". No product defect.
- **Fix:** in case 8, wait until the camera has settled (for example, poll until two viewport snapshots 250 ms apart
  are equal) both before reading `topBeforeSlowPalm` and after the sequence, then assert
  `Math.abs(topPt - topBeforeSlowPalm) < 2` once, without a poll. The first wait matters: case 7's own scroll can
  land during case 8 (it did in the probe). With mutant d the check then fails by about 54 pt. To catch dE as well,
  add an early case whose growth comes late in the window (about 140 ms) and check it the same way.

#### R3. NIT: the legacy delete can remove a value another tab has just written

- **Where:** `src/app/services/device/store.ts:96-109`. The cleanup deletes `palm.contactSizePt` in a second
  read-write transaction, whatever the row holds by then.
- **Evidence (by reading):** if another tab calls `set('palm.contactSizePt', 96)` between the read-only cursor and
  this delete, the 96 is lost. That needs the first launch after the update, a legacy row, and a write in the same few
  milliseconds. The read path is right: only finite numbers below 64 are skipped (pre-HF1 range 32–56, clamped;
  `08bc308` moved it to 64–112), and `set` clamps to 64–112, so no valid value can be dropped.
- **Fix:** in the read-write transaction, `get` the row and delete it only if `isLegacyContactSize` still holds.

#### R4. NIT: stale line references in the note

- **Where:** `docs/notes/HF4b.md:82-84` cite `shield.ts:138`, `:145` and `:152` for the three constants; at eee8c87
  they are at `:136`, `:143` and `:150`. The mutant table's e row (`HF4b.md:237`) cites `:803`; the failing poll is
  `gestures-touch.spec.ts:804`.
- **Fix:** correct the four numbers.

### Old findings 1–10

| # | Grade | Status | Evidence |
|---|---|---|---|
| 1 | MAJOR | **fixed** | 109 pt late cap with an age-guarded rollback (`shield.ts:150,404-426`). Probes A and B below. The a1 tests fail on bd8e848 |
| 2 | MINOR | **fixed** | Rows below 64 are dropped (`store.ts:71-109,137`); 64 and 112 are kept. The test fails on bd8e848's `store.ts`. Rows of 64–112 still need retest step 1 |
| 3 | MINOR | **fixed** | `HF4b.md:27` "Most likely cause (unverified on device)"; step model unverified (`:37-39`); "developer reports" dropped; system gestures unverified (`:70-72`) |
| 4 | MINOR | **fixed, except the rollback check (R2)** | `STEPS = [72.9, 72.9, 83.4, 83.4, 93.8]` (`gestures-touch.spec.ts:557`) drives the scroll, pan and pinch loops (`:559-654`). Real-time cases 7 and 8 (`:783-807`) run in the page with `setTimeout` (no IPC jitter; the brief said `page.waitForTimeout`). The E2E catches a, b, c1, c2 and e; d, dE and dL pass it (R2) |
| 5 | MINOR | moved to HF4c | not re-checked |
| 6 | MINOR | moved to HF4c | not re-checked |
| 7 | NIT | **fixed** | ADR row 111 characters with the late rule (`HF4b.md:91`); "palms are assumed to land at 93.8 pt and above (H1 calibrates)" (`:99`). The new constants table has stale line numbers (R4) |
| 8 | NIT | **fixed** | `e2e/support/README.md:13` `96×104.2 px` (matches `fingers.ts:487-488`); `routerInvariants.test.ts` arbitrary {94, 120} and comment 88; `testPad.test.ts` comment 88 |
| 9 | NIT | **fixed** | Finger and slow-palm limits in the Outcome (`HF4b.md:12-15`); ticket 153 failures (`:148-150`); "reliably" carries the step-model caveat (`:8`) |
| 10 | NIT | deferred | outside this round, as the coordinator decided |

### Check 1: the late cap and its margins

The +257 pt case (review probe a1, moving to 250 ms) is now `shieldEngine.test.ts:563`: a palm at 200 ms and the
camera back at the start. It fails on bd8e848 (no palm). Probe A below keeps the palm drifting to 350 ms.

`shield.test.ts:288` (52.1 → 104.2 at 160 ms is a finger) is unchanged; the only test hunk starts at `:315`, and it
passes. Margins under the step model (41.7, 52.1, … 135.4), each confirmed by probe F (a finger that lands at the
largest accepted step, +1 step at 100 ms and +2 at 400 ms stays a finger; +3 at 400 ms is a palm and is rolled back):

| Contact size | Early limit (≤ 150 ms) | Late cap | Accepted at down | Early growth OK to | Late growth OK to |
|---|---|---|---|---|---|
| 64 | 76 | 85 | ≤ 62.5 | 72.9 | 83.4 |
| 80 | 92 | 101 | ≤ 72.9 | 83.4 | 93.8 |
| **88** | **100** | **109** | **≤ 83.4** | **93.8** | **104.2** |
| 112 | 124 | 133 | ≤ 104.2 | 114.6 | 125 |

- At 88, a realistic finger does not cross the cap. An 83.4 pt lander that reaches 104.2 pt at 400 ms keeps
  scrolling (D3/F). A thumb that reaches 104.2 pt at 400 ms keeps pinching (E1).
- A contact counts as a palm late only at 114.6 pt, about 22 mm across at 132 pt per inch. A thumb pressed fully
  flat in a pinch might reach that (**unverified**). E2: the pinch is undone (zoom 1.23 → 1.00) when that happens
  within 750 ms. E3: after 750 ms it ends in place. With Draw with finger on, a finger stroke whose contact reaches
  114.6 pt at any time is discarded (H400 and H1000: 0 strokes; bd8e848 kept 1). Both are by design and belong to H1
  calibration.
- The early edge is unchanged: an 83.4 pt lander that flattens two steps to 104.2 pt within 150 ms is a palm (D2,
  same at bd8e848). The builder's caveat says so.
- At 112, palms of 93.8 and 104.2 pt pass at the down, and slow palms pass up to 125 pt. Retest step 1 stays
  essential. At 80 (only a value set after this update), a 72.9 → 93.8 finger is a palm early.

### Probes (real engine: router + shield + recogniser; head eee8c87 vs bd8e848)

A temporary vitest file reused the `shieldEngine.test.ts` rig (`oneFingerMode: 'scroll'`, 3 pages, the Contact size
default of 88 unless stated). Moves come every 50 ms, -10 pt each, unless stated. Camera values are page pt from the
start.

| Probe | Input | Head | bd8e848 |
|---|---|---|---|
| A (a1, still drifting) | 62.5 → 72.9 @50 → 83.4 @75 → 93.8 @100–150 → 104.2 @175 → 114.6 @200 → 125 @250–350; y 580 → 200 by 350 ms | palm; +204 eases back to **0** | no palm; **+375** |
| B400 / B700 | slow palm: 72.9 @60, 83.4 @200, 93.8 @300, 104.2, then 114.6 @T, still moving | palm; +64 / +129 eases back to **0** | no palm; +118 / +182 |
| B800 / B900 / B2000 | as above, 114.6 at 800, 900 or 2000 ms | palm; ends in place at +150 / +172 / +407, **no momentum** after the lift | no palm; +193 / +225 / +461 |
| C400 / C900 | Pencil lands during a 52.1 finger scroll | `pen` palm, back to 0 / `pen` palm, stays +172; stroke kept | identical |
| D1 | 83.4 → 93.8 @100 → 104.2 @160 | finger | finger |
| D2 | 83.4 → 104.2 @140 | palm (early edge, unchanged) | palm |
| D3 | 72.9 → 93.8 @100 → 104.2 @400 | finger, +97 | finger |
| D4 | 83.4 → 104.2 @400 → 114.6 @1000 | finger to 1000 ms, then palm; ends in place at +193 | finger, +225 |
| E1 | pinch, thumb 83.4 → 93.8 @100 → 104.2 @400 | finger; zoom 1.46 | same |
| E2 / E3 | pinch, thumb reaches 114.6 at 400 / 900 ms | palm; zoom back to 1.00 / ends in place at 1.71 | no palm; 1.46 / 1.91 |
| F | margins at 64, 80, 88 and 112 (table above) | as predicted, 8 of 8 | no late palms |
| G1 / G2 | palm joins a long finger scroll (R1) | palm; **+214 → 0** / ends in place at +263 | palm, +214 → 0 / no palm, +311 |
| H400 / H1000 | Draw with finger: a 52.1 → 83.4 stroke reaches 114.6 at T | palm; 0 strokes | 1 stroke |

The B800 row is the B760 case: moves come every 50 ms, so 114.6 arrives at 800 ms. In every late case the scroll
ends with no fling: on cancel the recogniser pushes a plain `release` (`recognizer.ts:752-756`), as does
`minimalPanPinch.ts:189-199`.

### Check 2: the migration

- `src/app/services/device/store.ts:71` `isLegacyContactSize`: true only for the key `palm.contactSizePt` holding a
  finite number below 64. The load cursor skips that row (`:78-94`), so the default 88 applies. A second read-write
  transaction then deletes it, and its errors are swallowed (`:96-109`); a failed delete is skipped again on the next
  load. The reload path treats a legacy value as the default too (`:137`).
- It cannot drop a valid value. HF1 (`08bc308`) moved the range from 32–56 to 64–112, and `set` clamps to 64–112 and
  deletes the row when the value equals the default. So every row written since HF1 is 64 or more, and a user who
  kept HF1's default 80 has no row and now gets 88. Rows of 64 and 112 are kept, as the new test checks.
- Fail-first: head's `device.test.ts` on bd8e848's `store.ts` fails the legacy test (64 instead of 88).
- A row of 64–112 set by hand since HF1 stays as it was. Retest step 1 stays.

### Check 4: mutants (unit and E2E), compared with the builder's table

Each mutant is a runtime switch in `touchMove` (`/tmp/hf4b-recheck-mut`, one build). Unit: `src/engine/palm`,
`src/engine/gestures` and `testPad.test.ts`, 351 tests. E2E: `gestures-touch.spec.ts -g HF4b` on
`chromium-landscape`, `--retries=0`; head line numbers.

| Mutant | Change in `touchMove` | Unit failed (`shield` / `shieldEngine`) | E2E `-g HF4b` | Builder (unit / `shieldEngine` / E2E) |
|---|---|---|---|---|
| none | — | 0 | passed (1.4 m) | — |
| a | `limit = contactSizePt` | 8 (5 / 3) | **caught** `:611`, topPt 0 | 8 / 3 / caught `:611` |
| b | early margin 0 | 6 (3 / 3) | **caught** `:611`, topPt 0 | 6 / 3 / caught `:611` |
| c1 | `early = true` | 6 (4 / 2) | **caught** `:792`, topPt 0 | 6 / 2 / caught `:792` |
| c2 | `return 'pass'` | 14 (10 / 4) | **caught** `:718`, `drag1` | 14 / 4 / caught `:718` |
| d | no rollback | 7 (5 / 2) | survived | 7 / 2 / survived |
| dE | no rollback in the early branch | 5 (4 / 1) | survived | — |
| dL | no rollback in the late branch | 2 (1 / 1) | survived | — |
| e | late cap removed (bd8e848) | 4 (2 / 2) | **caught** `:804`, `drag1` | 4 / 2 / caught `:803` |
| f | roll back at any age | 2 (1 / 1) | survived | — |
| g | R1 fix: age guard on both branches | 0 | passed (1.4 m) | — |

- The unit tests catch all nine mutants; `shieldEngine.test.ts` alone catches each one (1–4 failures). My a, b, c1,
  c2, d and e match the builder's table in every count, and d survives the E2E in both.
- The HF4b E2E catches a, b, c1, c2 and e. d and dL pass it because case 8's poll reads the camera before the scroll
  shows; dE passes because case 6's palm comes before any scroll reaches the camera (R2). f passes because no E2E palm
  is older than 750 ms; `shield.test.ts:354` and `shieldEngine.test.ts:606` catch it.
- g (the R1 fix) changes no test result.
- I did not run the whole spec against the survivors (stopped for time). The probe under R2 shows why they pass.

### Check 6: no regressions; scope

- `git diff 3edf40c eee8c87 -- src/engine/palm/shield.ts` has four hunks: the header comment (`:2-10`), the new
  constant (`:150`) and two in `touchMove` (`:404-426`). `touchDown` (edge band `:388`, lockout `:389`, size at the
  down `:390`), `arrive()` (`:336`, pen arrival), the grazing hold (`:259`) and `rollback` (`:220`) are unchanged.
- A palm resting while the Pencil writes is still ignored. `touchDown` rejects it as `lockout`, and `touchMove`
  returns `reject` for any id in `palms` (`:406`) before the new code runs. `shield.test.ts:301` passes. The E2E pen
  lockout `:909` and edge band `:1002` pass on chromium-landscape and webkit-landscape (portrait skips them, as at
  the base). Probes C400 and C900 match bd8e848.
- Scope: 10 files, +466/−75: `shield.ts` and `store.ts`, their tests, `routerInvariants.test.ts`, `testPad.test.ts`,
  the E2E spec and its README, and the note. The largest file is `e2e/gestures-touch.spec.ts` (46,555 bytes); none is
  over 1 MB. The secrets grep of the added lines finds nothing. Prettier `--check` and ESLint on the 10 files: clean.

### Check 7: runs at eee8c87 and the builder's gate

One `npm run build:e2e` in `/tmp/hf4b-recheck-head`, then one spec per command:
`E2E_PORT=5955 timeout 1200 nice -n 10 dbus-run-session -- npx playwright test <spec> --project=chromium-landscape
--project=webkit-landscape --project=webkit-portrait --workers=2`.

| Spec | Passed | Skipped | Failed | Time |
|---|---|---|---|---|
| `e2e/gestures-touch.spec.ts` | 38 | 22 | 0 | 3.1 m |
| `e2e/b13/settings.spec.ts` | 27 | 0 | 0 | 2.0 m |
| `e2e/harness.spec.ts` | 4 | 2 | 0 | 8.9 s |
| **Total** | **69** | **24** | **0** | |

- The HF4b test (`:548`) passed on webkit-landscape (31.2 s), webkit-portrait (30.5 s) and chromium-landscape
  (1.3 m, with the server load at about 40).
- Ticket 170 ran the same three specs on the same three projects, from 22:24:34 on the builder's uncommitted tree;
  the three commits are at 22:33:36. Its log (`hf4b-gestures-20261209-222336.log`) matches the note
  (`HF4b.md:244-249`): unit 493 passed, typecheck on 4 projects, `eslint . --max-warnings 0`, E2E 69 passed, 24
  skipped, 0 failed (4.5 m). My runs at eee8c87 give the same counts.
- Unit at head: 15 files, 493 passed. Fail-first: head's 5 changed test files on bd8e848 give 5 failed, 138 passed
  (`shield.test.ts` a1 `:319` and > 750 ms `:354`; `shieldEngine.test.ts` a1 `:563` and > 750 ms `:606`;
  `device.test.ts` legacy row `:219`). The two 83.4 → 104.2 at 400 ms tests (`shield.test.ts:342`,
  `shieldEngine.test.ts:588`) pass on bd8e848 as well; they guard against mutant c1.

### Check 8: merges

`git merge-tree --write-tree eee8c87 refs/heads/Kav-1n/<branch>`: all clean (exit 0).

| Branch | Head | Result |
|---|---|---|
| `ipad-hotfix-3` | `7529559` | clean |
| `ipad-hotfix-6` | `6b875f9` | clean |
| `ipad-hotfix-4a` | `bdfc1de` | clean |
| `ipad-hotfix-4c` | `323d655` | clean |
| `train-12` | `bb9e71b` | clean |

### Check 9: retest steps for Kavin (updated)

These replace the earlier check 9 steps. Safari tab first, landscape.

1. Settings › Gestures: Contact size must read **88 pt**. A value saved before HF1 now reads 88 by itself. If it
   reads anything else, drag the slider to 88, or tap **Reset gestures to defaults** (this also resets the gesture
   and Pencil actions).
2. In a multi-page note, do each of these 10 times: one-finger scroll with a flat finger, two-finger pan, and pinch
   in and out. Then do a two-finger tap (undo) and a three-finger tap (redo) 10 times each. All should work.
3. Write for a minute with your hand resting on the glass. Also rest your hand slowly first, wait two seconds, then
   write. There must be no stray marks, and the page must not end up moved. A short move that eases back by itself
   is expected when a palm settles slowly.
4. Pinch 10 times with a relaxed, flat thumb. If a pinch snaps back to the old zoom, report it.
5. Scroll with one finger and rest your palm on the glass while the finger is still moving. If the page jumps back to
   where the scroll began, that is R1: report it.
6. If you use Draw with finger, draw 10 strokes with a flat finger. None should disappear.
7. If anything fails, repeat it on the Live gesture test pad and send the chip that lit and the HUD touch-details `w:`
   values (one decimal) for the finger, the thumb and the palm, at landing and when settled.
8. Repeat steps 2–6 in the Home Screen app.

### Commands run (re-check; all in /tmp copies except git and reading)

- Copies: `/tmp/hf4b-recheck-head` and `/tmp/hf4b-recheck-mut` (`git archive eee8c87`), `/tmp/hf4b-recheck-base`
  (`git archive bd8e848`); `cp -al node_modules`, caches copied. All three are deleted.
- `npx vitest run src/engine/palm src/engine/gestures src/engine/input src/app/services/device
  src/app/keyboard/testPad.test.ts --maxWorkers=2` at head: 15 files, 493 passed.
- The same 5 test files on bd8e848: 5 failed, 138 passed (listed in check 7).
- Probes: a temporary `src/engine/palm/zzProbe.test.ts` in each copy, run with `npx vitest run` at head, at bd8e848
  and with mutant g; results in the probe table.
- Mutants: `HF4B_MUT=<m> npx vitest run src/engine/palm src/engine/gestures src/app/keyboard/testPad.test.ts
  --maxWorkers=2` for each mutant; E2E as in check 4 (`timeout 400 nice -n 10 dbus-run-session`, port 5955).
- Browser probe (R2): a temporary `e2e/zz-probe8.spec.ts` in the mut copy, `HF4B_MUT=none|d E2E_PORT=5955 timeout 240
  nice -n 10 dbus-run-session -- npx playwright test e2e/zz-probe8.spec.ts --project=chromium-landscape --workers=1`:
  1 passed each (11.0 s, 10.5 s), with the snapshots quoted under R2.
- E2E at head: the three specs on three projects (check 7).
- `npx prettier --check` and `npx eslint` on the 10 changed files: exit 0.
- git: `diff --stat` and `diff` of `shield.ts`, the secrets grep, `merge-tree --write-tree` against five branches,
  and line lengths in `HF4b.md`.
