# HF1 Review — iPad finger touches rejected as palms (hotfix review)

Date: 2026-12-09 (UTC). Reviewer: Neon.
Branch: `Kav-1n/ipad-hotfix`, reviewed range `8f1a050..7a05ebd` (4 commits).

## VERDICT: PASS

- **Blocker:** 0
- **Major:** 0
- **Minor:** 1
- **Nit:** 1

Ready to merge and ship with H2.

---

## Findings

### 1. [Minor] `CropOverlay` reads static default `INPUT_CONFIG.contactSizePt.value` instead of the user's slider setting
- **Location:** `src/features/images/ui/CropOverlay.tsx:42-48`
- **Evidence:** `isPalmContact` checks `Math.max(event.width, event.height) >= INPUT_CONFIG.contactSizePt.value` (now `80`), whereas `src/engine/palm/shield.ts:365,383` and `src/app/editor/inkExtras/ZoomBoxPane.tsx:455` read the clamped device setting `palm.contactSizePt`.
- **Impact:** Does not block HF1 — `CropOverlay` automatically moves from `40` to `80`, fixing real iPad fingertips during image crop. Only matters if a user later adjusts the Contact size slider away from `80` (e.g., to `96–112` for larger fingers or `64` for stricter rejection) and expects crop handles to follow.
- **Concrete fix (post-HF1 follow-up):** Pass or read `clampConfig('contactSizePt', services.device.get('palm.contactSizePt'))` in `CropOverlay` (matching `ZoomBoxPane.tsx:455`), and add a unit test in `CropOverlay.test.tsx` at real iPad contact sizes (41.7 pt passes, 104.2 pt rejected).

### 2. [Nit] `WKTouchEventsGestureRecognizer.mm` assigns `touch.majorRadius` at both line 267 and line 352
- **Location:** `docs/adr/0006-input-gestures-platform-bridge.md:106`, `docs/notes/HF1.md:20-21`
- **Evidence:** On WebKit `main`, line 267 is inside `_touchEventForChildTouch:withParent:` (`touchPoint.majorRadiusInWindowCoordinates = touch.majorRadius;`), while the primary touch-recording loop performs the same assignment at line 352.
- **Concrete fix (optional):** When next touching ADR-0006 (e.g., during H1 calibration), cite lines 267 and 352.

---

## Check-by-check review

### 1. Root cause
Confirmed directly against raw GitHub WebKit `main` and Apple's official UIKit documentation:
- [`Source/WebCore/dom/ios/PointerEventIOS.cpp`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/dom/ios/PointerEventIOS.cpp):
  - Line 114: `, m_width(2 * event.radiusXAtIndex(index))`
  - Line 115: `, m_height(2 * event.radiusYAtIndex(index))`
- [`Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm`](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm):
  - Line 267 (`_touchEventForChildTouch:withParent:`): `touchPoint.majorRadiusInWindowCoordinates = touch.majorRadius;`
  - Line 352 (primary touch loop): `touchPoint.majorRadiusInWindowCoordinates = touch.majorRadius;`
- Apple UIKit documentation:
  - [`UITouch.majorRadius`](https://developer.apple.com/documentation/uikit/uitouch/majorradius): *"The radius (in points) of the touch."* Discussion: *"Use the value in this property to determine the size of the touch that was reported by the hardware. This value is an approximation of the size and can vary by the amount specified in the `majorRadiusTolerance` property."*
  - [`UITouch.majorRadiusTolerance`](https://developer.apple.com/documentation/uikit/uitouch/majorradiustolerance): *"The tolerance (in points) of the touch’s radius."* Discussion: *"This value determines the accuracy of the value in the `majorRadius` property. Add this value to the radius to get the maximum touch radius. Subtract the value to get the minimum touch radius."*
- **Unverified:** Apple does not document hardware quantization step sizes or device-specific fingertip/palm `majorRadius` numbers. The ~5.21 pt UIKit step size and typical fingertip (`20.8–31.3 pt` radius → `41.7–62.5 pt` diameter) / palm (`> 41.7 pt` radius → `> 83.4 pt` diameter) values remain **(unverified)** until measured on-device in H1.

### 2. Thresholds (`80 pt`, range `64–112`)
- Verified in `src/engine/input/config.ts:26` (`contactSizePt: entry(80, 64, 112)`) and `src/app/services/device/keys.ts:85` (`'palm.contactSizePt': { defaultValue: 80, min: 64, max: 112 }`). Parity test (`src/app/keyboard/settingsRows.test.ts`) is green.
- **Failure-mode trade-off:**
  - *Large/flat finger or thumb wrongly ignored:* A flat finger or thumb at ~31–42 pt radius reports ~62–83 pt diameter **(unverified)**. At `80 pt`, normal fingertips (41.7–62.5 pt) and moderately flat presses (73.0 pt) pass cleanly; only the flattest thumb press (~83.4 pt) is rejected, and the user can nudge the slider up to 112 pt if needed.
  - *Palm edge (< 80 pt at touch-down) wrongly accepted:* Mitigated by three active layers: (1) the unchanged per-move re-check (`src/engine/palm/shield.ts:383`) reclassifies the contact as palm and rolls back its camera claim as soon as it grows past `80 pt`; (2) the 50 ms grazing buffer holds touches before release; (3) pen lockout (300 ms) and pen arrival (750 ms rollback) catch palms during Pencil writing.
- **Assessment:** `80 pt` (range `64–112`) is the right first hotfix value — it sits cleanly between the upper fingertip/flat-finger band (~63–73 pt) and the lower palm band (~83.4+ pt), without over-relaxing palm rejection before H1 on-device HUD measurements arrive.

### 3. Followers
- `src/engine/palm/shield.ts:365` (touch-down) and `:383` (per-move): follow `cfg.contactSizePt`.
- `src/app/editor/inkExtras/ZoomBoxPane.tsx:454-457`: follows `clampConfig('contactSizePt', services.device.get('palm.contactSizePt'))`.
- `src/features/images/ui/CropOverlay.tsx:42-46`: follows `INPUT_CONFIG.contactSizePt.value` (static default `80`, not the user's slider; see Minor Finding #1). Pre-existing `>=` vs `>` boundary difference with `shield.ts` is unchanged and documented in `HF1.md`.
- `grep -rn "contactSize\|radiusX\|\.width >" src` confirmed no other hard-coded contact-size comparisons anywhere in `src/`.

### 4. Tests, fail-first proofs, and mutations
- **Fail-first (independently reproduced in `/tmp/hf1-review` with `config.ts` and `keys.ts` from `8f1a050`):**
  - Unit (`shield.test.ts -t HF1`): **6 failed | 2 passed | 61 skipped** (41.7, 52.1, 62.5, 73.0 pt touch-downs and both growth cases failed; 83.4 and 104.2 pt palms passed as expected). At `7a05ebd`: **8 passed** (69/69 in `shield.test.ts`).
  - E2E (`e2e/gestures-touch.spec.ts -g HF1`, both `chromium-landscape` and `webkit-landscape`): **2 failed** at line 516 (`topPt` received `0`, expected `> 100`). At `7a05ebd`: **2 passed**.
  - E2E (`e2e/b13/settings.spec.ts -g HF1`, both projects): **2 failed** at line 361 (`test-pad-chip-scroll1` `data-active="false"`). At `7a05ebd`: **2 passed**.
- **Updated existing tests:** Reviewed every changed line in `config.test.ts`, `device.test.ts`, `shield.test.ts`, `shieldEngine.test.ts`, `routerInvariants.test.ts`, `gestures/index.test.ts`, `testPad.test.ts`, `SettingsScreen.test.tsx`, `inkExtras.test.tsx`, and `src/test/services.ts`. Every test preserves its original invariant; only the threshold/contact-size constants were scaled to the 80 / 64–112 range.

#### Mutation table (run in `/tmp/hf1-review`, deleted after completion)

| # | Mutation | Suites run | Result | Verdict |
|---|---|---|---|---|
| 1 | Revert default/range to `entry(40, 32, 56)` in `src/engine/input/config.ts:26` | `shield.test.ts`, `config.test.ts`, `settingsRows.test.ts` | **12 failed** / 178 passed (3/4 files failed) | **CAUGHT** |
| 2 | Remove per-move re-check in `src/engine/palm/shield.ts:383` (`return 'pass'`) | `shield.test.ts`, `shieldEngine.test.ts` | **8 failed** / 67 passed (2/2 files failed) | **CAUGHT** |
| 3 | Change comparison from diameter to radius (`Math.max(e.width, e.height) / 2`) in `src/engine/palm/shield.ts:365,383` | `shield.test.ts` | **13 failed** / 56 passed (1/1 file failed) | **CAUGHT** |

### 5. Settings and stored values
- Opened and visually checked all three screenshots in `.shots/HF1/` (`webkit-landscape-hf1-palm-contact-80-light-landscape.png`, `webkit-landscape-hf1-palm-contact-80-dark-portrait.png`, `webkit-landscape-hf1-testpad-fingertip-scroll1.png`) and captured our own 820×1180 dark portrait screenshot (`.shots/HF1-review/webkit-landscape-hf1-palm-contact-80-dark-portrait.png`): Contact size displays `80 pt`, slider thumb sits at 1/3 of the 64–112 track, Test Pad shows `1-Finger Scroll` active with no `Palm Ignored` chip.
- Stored values `32–56` clamp to `64` via `clampedNumberSpec(80, 64, 112)` (`src/app/services/device/keys.ts:66-78,97-101`), covered by `device.test.ts` and `config.test.ts`.
- "Reset gestures to defaults" calls `resetGestureDefaults` (`src/app/keyboard/settingsRows.ts:62-65`), restoring `palm.contactSizePt` to `80`, covered by `testPad.test.ts` and `settingsRows.test.ts`.
- No UI copy changed.

### 6. ADR-0006 §2
- Verified `git diff 8f1a050 7a05ebd -- docs/adr/0006-input-gestures-platform-bridge.md`: only the Contact size table row (`80 pt | 64–112`) and its rationale bullet changed.
- Rationale accurately cites WebKit `PointerEventIOS.cpp` lines 114–115 and `WKTouchEventsGestureRecognizer.mm` line 267, replaces the old diameter **unverified** sentence, marks the 5.21 pt radius steps **unverified**, and retains both the H1 calibration sentence and the per-move re-check sentence.
- All added/modified lines are ≤ 120 characters (verified with `awk`).

### 7. E2E runs (port 5954, `nice -n 10`, `--workers=2`, single `npm run build:e2e`)
- `e2e/gestures-touch.spec.ts` (`chromium-landscape`, `webkit-landscape`): **35 passed, 3 skipped, 0 failed** (1.2m)
- `e2e/b13/settings.spec.ts` (`chromium-landscape`, `webkit-landscape`, `SHOTS=1 NEN_TASK=HF1-review`): **16 passed, 0 failed** (1.0m)
- `e2e/b3x-ink-extras.spec.ts` (`chromium-landscape`, `webkit-landscape`): **10 passed, 0 failed** (41.5s)
- `e2e/b6-images.spec.ts` (`chromium-landscape`, `webkit-landscape`): **54 passed, 0 failed** (1.1m)
- `e2e/harness.spec.ts` (`chromium-landscape`, `webkit-landscape`): **3 passed, 1 skipped, 0 failed** (3.4s)
- **Total:** **118 passed, 4 skipped, 0 failed** (exact match with `HF1.md`; skips are pre-existing `@layout` and Chromium-only CDP guards).

### 8. Scope and merges
- `git diff --stat 8f1a050 7a05ebd`: 17 files changed, all within brief scope; no coordinator-owned files edited, no secrets, no files over 1 MB (largest touched file is 44.5 KB).
- Clean `git merge-tree --write-tree` (exit 0, zero conflicts) against:
  - `refs/heads/Kav-1n/h2-legal` (`b732563`) → tree `81688d504c243bf2ddfe9e4178b8e2be7a9c8abf`
  - `refs/heads/Kav-1n/ipad-hotfix-2` (`8f1a050`) → tree `4fcb7dd6266c63d9ddbdca7f821b07b17f655331`
  - `refs/heads/Kav-1n/train-12` (`dab7741`) → tree `6ec61187b3b80a107f4b6e86230f03c5e2e9761c`

### 9. Retest steps
- `docs/notes/HF1.md` lines 134–146 ("What Kavin should retest on the iPad") is short, plain, and accurate: covers Safari tab and Home Screen app, 1-finger scroll/flick, 2-finger pan/pinch, 2/3-finger undo/redo, 1-finger tap/double-tap/long-press, Pencil + resting palm, Settings Contact size `80 pt` (explicitly noting to tap **Reset gestures to defaults** if it shows `64`), Live gesture test pad, and Show touch details calibration readout.

---

## Commands run and results

1. WebKit source & Apple docs verification: `curl -sL` on `PointerEventIOS.cpp` (lines 114–115), `WKTouchEventsGestureRecognizer.mm` (lines 267, 352), and Apple `majorradius.json` / `majorradiustolerance.json` — all 200 OK, verified.
2. `grep -rn "contactSize\|radiusX\|\.width >" src` — no stray hard-coded thresholds.
3. `git merge-tree --write-tree HEAD <branch>` on `Kav-1n/h2-legal`, `Kav-1n/ipad-hotfix-2`, `Kav-1n/train-12` — all exit 0.
4. `npx vitest run src/engine/input/config.test.ts src/app/services/device/device.test.ts src/engine/palm/shield.test.ts src/engine/palm/shieldEngine.test.ts src/engine/palm/routerInvariants.test.ts src/engine/gestures/index.test.ts src/app/keyboard/testPad.test.ts src/app/settings/SettingsScreen.test.tsx src/app/editor/inkExtras/inkExtras.test.tsx --maxWorkers=2` — **9 files, 253 passed, 0 failed**.
5. `npx vitest run src/app/keyboard/settingsRows.test.ts src/app/keyboard/SettingsRows.test.tsx src/features/images/ui/CropOverlay.test.tsx --maxWorkers=2` — **3 files, 52 passed, 0 failed**.
6. `npm run build:e2e` — built cleanly in 2.15s.
7. Five Playwright spec runs on port 5954 (`chromium-landscape`, `webkit-landscape`, `nice -n 10`, `--workers=2`) — **118 passed, 4 skipped, 0 failed**.
8. Fail-first & 3-mutant suite in `/tmp/hf1-review` — fail-first reproduced on unit (6 failed) and both E2E guards (2 failed each); all 3 mutants caught; `/tmp/hf1-review` deleted afterwards.
