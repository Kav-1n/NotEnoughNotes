# HF4e — HF4d/HF4c review follow-ups and palm config constants

Date: 2026-12-10 (UTC). Branch `Kav-1n/ipad-hotfix-4e`, base `96feb899` (train 13 head). Not pushed.

## Outcome

Completed all 19 review follow-up items from `docs/notes/HF4d-review.md` and `docs/notes/HF4c-review.md` (findings
15–18 and 20), plus moved the four hard-coded palm/clock constants into `INPUT_CONFIG`:

- **Behaviour change (item 17, HF4c finding 17):** in `src/engine/palm/shield.ts`, chord cancellation now skips
  lifted held touches (`if (!k.ended) palms.add(k.id)`), matching `rejectRelaxed`. Nothing visible on the iPad
  changes. No owner retest steps are needed.
- **Config refactor (item 14, ADR-0006 §11):** moved `PALM_GROWTH_MARGIN_PT` (12), `PALM_GROWTH_WINDOW_MS` (150),
  `PALM_LATE_MARGIN_PT` (21), and `EVENT_CLOCK_REANCHOR_MS` (10_000) into `INPUT_CONFIG` as fixed entries
  (`palmGrowthMarginPt`, `palmGrowthWindowMs`, `palmLateMarginPt`, `eventClockReanchorMs`), read from
  `cfg` / `deps.config()` in `shield.ts` and `host.config()` in `router.ts`, and kept out of `PALM_CONFIG_NAMES`.
- **Tests and mutants:** all new and tightened unit and E2E tests pass and catch their target mutants, including
  `T1`, `M3`, `M1`, `B1`/`B2` (via `config.ts`), `M5b`, `m10e`, and `dE`. `m10e` is now caught by a real-engine
  test (updating `docs/notes/HF4c.md`'s `m10e` explanation is HF4c finding 21, out of scope here).
- **Notes:** corrected `docs/notes/HF4d.md` (items 3, 4, 7, 9), marking each fixed section `(corrected in HF4e)`.

## Item anchors on base `96feb899`

| # | Ref | Base `96feb899` anchor | Change |
|---|---|---|---|
| 1 | HF4d #2 | `gestures-touch.spec.ts:820-833` (`:828`) | `waitBeforeMs: 30` (~105 ms); wrapped comment |
| 2 | HF4d #3 | `router.ts:660-666`, `Engine:1631` | Armed Move here relaxed-tap test (`selectionActions`) |
| 3 | HF4d #4 | `docs/notes/HF4d.md:161-167` | Replaced draft known-issue entry word for word |
| 4 | HF4d #5 | `docs/notes/HF4d.md:169-181` | Updated retest steps 1, 3, 4, 5 for hover iPads |
| 5 | HF4d #7 | `shieldEngine.test.ts:1477` | Switched 104.2 pt to 95 pt and updated title |
| 6 | HF4d #8 | `gestures-touch.spec.ts:703,717,816,831` | Polled `detail` `{ reason: 'size', pointerId: N }` |
| 7 | HF4d #9 | `docs/notes/HF4d.md:116-134` | Fixed counts (922/923, M1 22 failures) and `-V` note |
| 8 | HF4d #10 | `shield.ts:5` | Wrapped 126-char header when rewriting for item 14 |
| 9 | HF4d #11 | `HF4d.md:79-105`, `text/controller.ts:378-407` | Named armed text-box placement gap in audit |
| 10 | HF4d #12 | `testPad.test.ts:256, 276-289` | Added pen tap + 100 pt contact 500 ms later -> Palm |
| 11 | HF4d #13 | `testPad.test.ts:357, 369-380` | Moved `contactSizePt = 112` check after Draw drag |
| 12 | HF4d #14 | `shield.test.ts:268,310,365`; `Engine:591,651` | Opened pen window in five HF4b keep-a-finger tests |
| 13 | HF4d #15 | `testPad.test.ts:494` | Wrapped 129-char comment ≤ 120 chars |
| 14 | ADR §11 | `config.ts:39`; `shield.ts:154-215`; `router.ts:409` | Moved 4 constants to `INPUT_CONFIG` + tests |
| 15 | HF4c #15 | `recognizer.ts:813-818`, `Engine:1000` | Added (a) 300 ms rest and (b) 90 ms lift probe tests |
| 16 | HF4c #16 | `router.ts:921-924`, `shieldEngine.test.ts:1241` | Added `menu.context` growing-palm test + control |
| 17 | HF4c #17 | `shield.ts:463-470` (`:465`) | Guarded `if (!k.ended) palms.add(k.id)` + unit test |
| 18 | HF4c #18 | `shield.test.ts:1132`, `shield.ts:475` | Single-rig 2519/2521 ms boundary trailing-rule test |
| 19 | HF4c #20 | `hf4c-notes-gestures.spec.ts:654-718` | Added unselected-image 2-finger pinch E2E test |

## Files changed

- `src/engine/palm/shield.ts` (items 8, 14, 17)
- `src/engine/input/config.ts` and `src/engine/input/config.test.ts` (item 14)
- `src/engine/input/router.ts` (item 14: re-anchor constant only)
- `src/engine/palm/shield.test.ts` (items 12, 17, 18)
- `src/engine/palm/shieldEngine.test.ts` (items 2, 5, 12, 15, 16)
- `src/app/keyboard/testPad.test.ts` (items 10, 11, 13)
- `e2e/gestures-touch.spec.ts` (items 1, 6)
- `e2e/hf4c-notes-gestures.spec.ts` (item 19)
- `docs/notes/HF4d.md` (items 3, 4, 7, 9)
- `docs/notes/HF4e.md` (this note)

## Fail-first mutant table (run in `/tmp/hf4e-mut`, deleted after)

| Mutant | Item | Change | Result | Caught by |
|---|---|---|---|---|
| `T1` | 2 | `router.ts` skips `isRelaxed` check | **CAUGHT** | `shieldEngine.test.ts` Move here tap (1 failed) |
| `M3` | 5 | `shield.ts` Draw guard removed | **CAUGHT** | `shieldEngine.test.ts` Draw 95 pt (1 failed) |
| `M1` | 10 | `shield.ts` pen window ignored | **CAUGHT** | `testPad.test.ts` test 1 (1 failed) |
| no `device.set` | 11 | Remove `palm.contactSizePt = 112` | **CAUGHT** | `testPad.test.ts` live settings (1 failed) |
| `B1` (config) | 12,14 | `palmLateMarginPt: entry(12)` | **CAUGHT** | `shield.test.ts` (3) + `Engine` (1) = 4 failed |
| `B2` (config) | 12,14 | `palmGrowth`/`LateMarginPt` → 0 | **CAUGHT** | `shield` (5) + `Engine` (3) = 8 failed |
| `window=100` | 14 | `palmGrowthWindowMs: entry(100)` | **CAUGHT** | `shield.test.ts` 72.9→104.2 (1 failed) |
| `reanchor=1e9` | 14 | `eventClockReanchorMs: entry(1e9)` | **CAUGHT** | `shieldEngine.test.ts` Finding 11 (2 failed) |
| `M5b` | 15 | `recognizer.ts:814` → `multiFingerArrivalMs` | **CAUGHT** | `Engine` Finding 15 (2 failed) |
| `m10e` | 16 | `router.ts:922` `eventNow()` → `host.now()` | **CAUGHT** | `Engine` Finding 16 (1 failed) |
| item 17 base | 17 | `shield.ts` drops `!k.ended` guard | **CAUGHT** | `shield.test.ts` Finding 17 (1 failed) |
| item 18 gate | 18 | Gate trailing rule on `!outsideWindow` | **CAUGHT** | `shield.test.ts` Finding 18 (1 failed) |
| `dE` | 1 | `shield.ts` skips rollback when `early` | **CAUGHT** | `gestures-touch.spec.ts` case 9 (85.33 pt) |
| break-pinch | 19 | `recognizer.ts` `'panPinch'` → `'done'` | **CAUGHT** | `hf4c-notes-gestures` (1.834 vs >2.11) |

- **Note on item 19 image-claim mutant:** a mutant in `src/engine/selection/claims.ts` that claims a 1-finger touch on
  an unselected image survived because `router.ts` rule 8 (`handover`) cancels any 1-finger `'claim'` and hands both
  fingers to the recogniser when finger 2 lands within `handoverMs` (250 ms), and `fingerPinchTimed` lands both
  fingers together. Breaking `panPinch` in `recognizer.ts` cleanly failed the test (`zoom` stayed `1.834`).

## Commands and results

- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 96feb899` (no `-V`): **PASS**
  (Prettier, ESLint `--cache`, all 4 `tsc` projects, 84 related Vitest files / 1,701 passed, 2 skipped).
- `nice -n 10 npm run typecheck`: **PASS** (all 4 TypeScript projects).
- `nice -n 10 npm run lint`: **PASS** (0 errors, 0 warnings).
- `nice -n 10 npm run format:check`: **PASS**.
- `nice -n 10 npx vitest run src/engine src/app/keyboard/testPad.test.ts --maxWorkers=2`: **54 passed (54),
  1,168 passed | 2 skipped (1,170)** (35.12 s).
- `nice -n 10 npm run build:e2e`: **PASS** (2.59 s).
- Single-spec Playwright runs (`E2E_PORT=5958 nice -n 10 dbus-run-session -- npx playwright test <spec>
  --project=<project> --workers=2`):

| Spec | `chromium-landscape` | `webkit-landscape` |
|---|---|---|
| `e2e/hf4d-pen-window.spec.ts` | 2 passed (1.6 m) | 2 passed (1.1 m) |
| `e2e/hf4c-notes-gestures.spec.ts` | 5 passed (15.7 s) | 5 passed (14.8 s) |
| `e2e/gestures-touch.spec.ts` | 19 passed (1.6 m) | 18 passed, 1 skipped (58.3 s) |

## Decisions and open issues

- **Item 17 (`arrive()` follow-up):** `shield.ts:380` (`arrive()`, `:372-394`, pre-HF4c) also adds every touch in
  `touches` to `palms` without checking `k.ended`. Left untouched per scope; consider applying
  `if (!k.ended) palms.add(k.id)` in a future cleanup if a pen-arrival trace ever hits lifted held touches.
- **Item 2 (`selectionActions` option):** `shieldEngine.test.ts`'s `rig()` does not install `selectionExtension` by
  default; added an opt-in `selectionActions?: boolean` option so `selection.moveHere` and `selection.moveTo` are
  live for the Finding 3 test without altering existing engine tests.

## Coordinator hand-offs

### 1. Known-issue entry (`docs/KNOWN_ISSUES.md`, item 3)

> **A resting hand can leave a small scroll (HF4d).** Outside the 1.5 s pen window in Scroll mode, a hand contact up
> to 112 pt can scroll or zoom the page (never ink, tap, hold, undo or move a selection). If it starts moving the page
> more than 0.75 s before Apple Pencil touches down or hovers, it becomes a palm when the Pencil arrives, but the page
> is not moved back.

### 2. Proposed ADR-0006 §11 sentence (item 14)

Replace the final sentence of `docs/adr/0006-input-gestures-platform-bridge.md` §11 (`:468-469`) with:

> Amended 2026-12-10 (HF4e): HF4b's `+12 pt` (`palmGrowthMarginPt`), `150 ms` (`palmGrowthWindowMs`) and `+21 pt`
> (`palmLateMarginPt`) move limits and HF4c's `10_000 ms` (`eventClockReanchorMs`) backward re-anchor threshold now
> live in `engine/input/config.ts` as fixed `{ value, min, max }` entries (`min = max = value`, outside
> `PALM_CONFIG_NAMES`).

### 3. Follow-up for armed text-box placement (`src/features/text/controller.ts`, item 9)

`src/features/text/controller.ts:378-407` attaches capture-phase document `pointerdown`/`pointerup` listeners that
call `session.handles?.consumeTap(e)` (`:407`) for a quick primary touch while a handle is armed, bypassing the palm
shield. Proposed follow-up: route armed text-box placement through the palm verdict (rejecting or ignoring touches
classified as palm or relaxed) so a resting hand cannot place an armed text box.

### 4. Docs that still name the old constants (not edited here)

- `docs/TASKS.md:83` (`PALM_LATE_MARGIN_PT`)
- `docs/notes/HF4b.md:82-84, 113, 197-199, 233` (`PALM_GROWTH_MARGIN_PT`, `PALM_GROWTH_WINDOW_MS`,
  `PALM_LATE_MARGIN_PT`)
- `docs/notes/HF4b-review.md:23, 43, 47-48` (`PALM_GROWTH_MARGIN_PT`, `PALM_GROWTH_WINDOW_MS`, `PALM_LATE_MARGIN_PT`)
- `docs/notes/HF4c.md:277` (`EVENT_CLOCK_REANCHOR_MS`)
- `docs/notes/HF4c-review.md:539` (`PALM_LATE_MARGIN_PT`)

## HF4f — HF4e review follow-ups and case 8 investigation

Date: 2026-12-10 (UTC). Same branch `Kav-1n/ipad-hotfix-4e`, starting from `e142df24` (`docs/notes/HF4e-review.md`).

### Phase 1 (commit `7697372a`)

- **Finding 2 (`src/engine/palm/shield.test.ts:1187-1226`):** added the three chord-cancel tests after the finding 17
  test.
- **Finding 7 (`src/engine/palm/shield.test.ts:1228-1248`):** added the two boundary tests (`palmGrowthWindowMs`
  150/151 ms and relaxed late cap 125/134 pt).
- **Finding 4 (`src/engine/input/config.ts:41-60`):** restored the rationale comments for `palmGrowthMarginPt`,
  `palmGrowthWindowMs`, `palmLateMarginPt`, and `eventClockReanchorMs` (all ≤ 120 chars; no value changes).
- **Finding 3 (`docs/notes/HF4d.md:184-189`):** updated retest steps 4 and 5 with the review's wording so Apple Pencil
  is put away after drawing/selecting, not before.
- **Finding 6 (`docs/notes/HF4e.md:68, 72, 104`):** fixed the B2 counts (`shield` 5 + `Engine` 3 = 8) and updated the
  head line citations (`router.ts:922`, `shield.ts:380`).

**Phase 1 mutant runs (in `/tmp/hf4f-p1-mut`, deleted after; `src/engine/palm/shield.test.ts`, 100 tests):**

| Mutant | Change | Result | Failed tests |
|---|---|---|---|
| none (head) | — | PASS | 0 failed (100 passed) |
| `O1` | delete `if (!k.ended) palms.add(k.id);` | **CAUGHT** | 1: finding 2 test 1 only |
| `O2` | `if (k.ended) continue;` first in loop | **CAUGHT** | 2: finding 2 tests 2 & 3 only |
| `O4` | `e.t - k.startT < cfg.palmGrowthWindowMs` | **CAUGHT** | 1: finding 7 test 1 only |
| `O7` | relaxed late cap uses `palmGrowthMarginPt` | **CAUGHT** | 1: finding 7 test 2 only |
| `17base` | `palms.add(k.id);` without `!k.ended` | **CAUGHT** | 1: original finding 17 test only |

- `check-changed.sh -b e142df24`: **PASS** (Prettier, ESLint `--cache`, all 4 `tsc` projects, 84 related Vitest files
  / 1,706 passed, 2 skipped).

### Phase 2 — Case 8 investigation (HF4e review finding 1)

**Result: test-timing artifact in `e2e/gestures-touch.spec.ts` (`settledTopPt`), not a product bug.**

1. **Instrumented 20× WebKit loop (ticket 218, `/tmp/hf4f-case8`, deleted after):**
   - `ci-slot.sh -p 5958 -r /tmp/hf4f-case8` with `--project=webkit-landscape --workers=2 --repeat-each=20 -g "HF4b"`:
     **19 passed, 1 failed** (repeat 10, `85.33 pt`, 6.4 m).
   - Temporary diagnostics in `shield.ts` (`releaseGroup`, `noteCameraClaim`, `liveReject`, `rollback`, `touchEnd`)
     logged on repeat 10:
     - `noteCameraClaim`: `ids: [730]`, `before.topPt: 112.53` (`world.y = 136.53`).
     - `liveReject`: `id: 730`, `eT: 54549`, `startT: 54356` (193 ms < 750 ms), `camNow.topPt: 197.86`.
     - `rollback`: `eased: true`, `reducedMotion: false`, `ms: 120`, `nonEased: false`, `from: 197.86 → before: 112.53`.
   - Inspecting repeat 10's `trace.zip` (`1-trace.trace`) proved the visual camera **already rolled back**:
     `dom.world.style.transform` moved from `translate(590px, -260px)` at `dnfe@1341` back to `translate(590px, -160px)`
     by `dnfe@1346`, yet `snapshot('viewport')` at `dnfe@1348` still returned `221.86` (the pre-rollback position).
   - Checking the reviewer's original trace (`hf4e-palm/test-results/.../trace.zip`) showed the exact same sequence:
     `dom.world.style.transform` moved `translate(590px, -799px)` (`vhfu@1377` before) → `translate(590px, -760.5px)`
     (`vhfu@1377` after, mid-ease) → `translate(590px, -699px)` (`vhfu@1382` after, fully rolled back), while
     `snapshot('viewport')` at `vhfu@1384` still held the stale `681.80`.
2. **Mechanism:**
   - `src/engine/core/engine.ts:824-829` debounces `emit('viewport')` by `SETTLE_MS = 120 ms` after the last camera
     frame. During `rollback(c, true)`, `easeFrame` updates the camera for `120 ms`, cancelling and rescheduling
     `SETTLE_MS` on each frame, so `snapshot('viewport')` does not update until `120 ms (ease) + 120 ms (SETTLE_MS)`
     `>= 240 ms` (longer under WebKit load).
   - `settledTopPt()` (`e2e/gestures-touch.spec.ts:798-807` at `e142df24`, `798-810` at `29267e42`) read `prev` immediately (~10 ms after reject) and waited
     only `250 ms`. Whenever `ease + SETTLE_MS` exceeded ~260 ms, `cur` read the same pre-settle cached snapshot as
     `prev`, `|cur - prev| === 0 < 0.01` matched early, and the helper returned the stale pre-rollback `topPt`.
   - No product race exists; the coordinator can drop the temporary KNOWN_ISSUES entry proposed in finding 1.
3. **Fix (`e2e/gestures-touch.spec.ts:798-831`):**
   - Added `await page.waitForTimeout(450)` at the start of `settledTopPt()` so the 120 ms ease + 120 ms `SETTLE_MS`
     debounce completes before the first sample is taken.
   - Included `lastGesture(page)` in the case 8 assertion failure message (`:827-831`).
4. **Verification:**
   - Queued 20× WebKit loop (ticket 219, `ci-slot.sh -p 5958`, `--project=webkit-landscape --workers=2 --repeat-each=20`
     `-g "HF4b"`): **20 passed, 0 failed** (8.5 m).
   - `nice -n 10 npm run typecheck`: **PASS** (all 4 TypeScript projects).
   - `nice -n 10 npm run lint`: **PASS** (0 errors, 0 warnings).
   - `nice -n 10 npm run format:check`: **PASS**.
   - `nice -n 10 npx vitest run src/engine --maxWorkers=2`: **53 passed (53), 1,162 passed | 2 skipped (1,164)**
     (28.90 s).
   - `nice -n 10 npm run build:e2e`: **PASS**.
   - Direct single-spec E2E (`E2E_PORT=5958 nice -n 10`, `--workers=2`):
     - `e2e/gestures-touch.spec.ts`: `chromium-landscape` **19 passed** (1.4 m), `webkit-landscape` **18 passed,
       1 skipped** (58.1 s).
     - `e2e/hf4d-pen-window.spec.ts`: `chromium-landscape` **2 passed** (1.5 m), `webkit-landscape` **2 passed**
       (1.5 m).
