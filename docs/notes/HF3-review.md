# HF3 Review — Shape snap only for real shapes, tip pulse, steady pressure at the lift

Date: 2026-12-09 (UTC). Reviewer: Gemini 4 Neon.
Branch: `Kav-1n/ipad-hotfix-3` (`68f6943..90b8631`), worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/hf3`, port 5948.

## VERDICT: PASS

**Counts:** 0 blockers, 0 majors, 0 minors, 1 nit.

HF3 is clean, minimal, well-tested, and safe to ship to Kavin's iPad once he approves the tip pulse look from `.shots/HF3/pulse-all-1to1.png`. All 11 review checks pass: the gate is strictly isolated to the draw-and-hold path, all 624 independent handwriting runs stayed freehand while all 36 deliberate shapes and highlighter straight strokes snapped, all 6 mutants were caught, 90/90 E2E tests passed across Chromium landscape and WebKit landscape/portrait, and `git merge-tree` is clean against `Kav-1n/train-12`, `Kav-1n/ipad-hotfix-4a`, and `Kav-1n/ipad-hotfix-4b`.

---

## Findings

1. **[nit]** `src/engine/tools/holdGate.ts:78-108` (`minAreaRect`): For non-convex polygons (`SHAPE_KIND.polygon` with 4–8 vertices), testing only polygon edges rather than convex-hull edges can slightly overestimate the minimum enclosing rectangle if the optimal bounding box aligns with a hull bridge. The comment already notes this as a safe bound, and ShortStraw closed polygons are nearly convex in practice, so the impact is negligible.
   - **Evidence:** `minAreaRect` iterates `for (let i = 0; i < vs.length; i++)` over raw vertex edges without computing the convex hull first.
   - **Concrete fix (optional, post-hotfix):** Compute a 2D monotone-chain convex hull on `vs` (at most 8 vertices) before testing edge directions, or leave as-is since the overestimation is tiny and only affects rare concave polygons.

---

## Check-by-check audit

### 1. Gate placement
- **Verified.** `git diff --stat 68f6943 90b8631 -- src/ink src/engine/tools/shape.ts src/engine/input/config.ts src/model/prefs.ts` is completely empty. `recognizeShape`, `SHAPE_CONFIG`, `src/engine/tools/shape.ts`, `snap.delayMs`, `snapDriftPt`, and `snapMorphMs` are untouched.
- `holdSnapAllowed` is called only in `src/engine/tools/drawHold.ts:453`, immediately after `isValidShape(fit)` and before `getRawStroke()` / `shapeSamples()`, so a rejected fit leaves the builder unfinished and the stroke completely untouched.
- **Shapes tool equivalence:** Ran `createShapeTool` on `shapeCorpus(42, 3)` (42 items across all 14 categories) on both `68f6943` and `90b8631` in `/tmp` copies and diffed the serialized encoded stroke bytes — `diff -u` returned **0 differences** (byte-for-byte identical).

### 2. Gate rules, numbers, and independent corpus
- **On-screen sizing:** Pen (`src/engine/tools/pen.ts:278`) and highlighter (`src/engine/tools/highlighter.ts:143`) pass `screenScale: () => ctx.camera.zoom()`, and `holdGate.ts` multiplies page-pt extents by `zoom` (with non-finite/non-positive fallback to 1).
- **Margins:**
  - `lineMinPx = 64`: largest single letter stroke is a 20°-slanted ascender/capital at 2 × 26 px ≈ 55 px; shortest deliberate line is 80 px. Margin: +9 px (+16%) above handwriting, −16 px below deliberate lines.
  - `polylineMaxSegments = 3`, `polylineMinSegmentPx = 64`: blocks multi-stroke-like single letters (W, M, w, z, s, cursive loops) and capital corners (N diagonal ≈ 63 px at x-height 26 px, V/A ≈ 55 px, L = 52 + 32 px).
  - `closedMinLongPx = 60`, `closedMinShortPx = 34`: clears capital O/D (52 px) and x-height loops (26 px), while staying cleanly below a 70 px circle/square and 100×50 / 120×50 boxes and ellipses.
  - `straightMinChordRatio = 0.9`, `straightPathStepPx = 4`, `straightMaxDeviationPx = 4`, `straightMaxDeviationRatio = 0.06`: cleanly separates near-straight highlights from circles, zigzags, and check marks while ignoring sub-4 px hold drift.
- **Independent reviewer corpus** (built from scratch in `/tmp/hf3-rev-head/src/engine/tools/reviewCorpus.test.ts`, not using `src/test/ink/handwritingCorpus.ts`):
  - **Handwriting (624 runs):** 26 strokes (`l, t, f, k, v, w, z, o, c, e, s, u, 1, 4, 7, A, D, L, M, N, O, O-circle, V, W, Z`, cursive `"hello"`) × 3 x-heights (12, 18, 26 px; capitals/ascenders 2×) × 4 zooms (0.5, 1, 1.79, 2.5) × 2 hold positions (end and mid-letter) → **0 / 624 snapped**.
  - **Deliberate shapes (36 runs):** lines (80 px at 0°, 30°, 90°; 140 px at 45°), 100×50 rectangle, 70×70 square, 70 px circle, 120×50 ellipse, 80 px equilateral triangle × 4 zooms → **36 / 36 snapped (0 missed)**.
  - **Highlighter straight mode (16 runs):** 100 px near-straight stroke (±1.5 px wave) snapped at all 4 zooms (4/4); 90 px circle, 120 px zigzag, and 95 px check mark never snapped at any zoom (0/12).

### 3. Tip pulse
- **Placement & lifecycle (`src/engine/overlay/tipPulse.ts`, `src/engine/core/engine.ts:281-285, 580-585, 1247`):**
  - Fires only when `kind === 'alignment'`, `pageId !== undefined` (passed only by pen/highlighter snap callbacks), and `bridge.caps.haptics` is `false`.
  - Positioned at `toSnappedViewport(pageId, at)` inside `dom.overlay` with `translate(-50%, -50%)`, `pointer-events: none`, `aria-hidden="true"`, and resting `opacity: 0`.
  - Removed on `animation.finished` (both resolve and reject paths) or after `280 ms` via `scheduleClockTimer` when WAAPI is absent; `e2e/hf3-hold-snap.spec.ts` verifies removal within 600 ms and centre within 2 px.
  - Never enters ink, exports, thumbnails, undo history, or tile renders (verified in `engineIntegration.test.ts` comparing `canvasCalls()`, stored strokes, and undo steps against a haptics-enabled bridge).
  - Follows reduced motion via `cameraModel.reducedMotion() || (motion?.matches ?? false)` (`engine.ts:284`), rendering a fixed 36 px opacity-only fade (`TIP_PULSE.reducedCurve`).
  - **No-leak check:** `onPointerCancel` and `deactivate()` in `pen.ts` and `highlighter.ts` cancel the hold timer so no pulse can fire after cancel or tool switch mid-hold; `engine.destroy()` calls `tipPulse.destroy()`, cancelling active animations and removing live DOM nodes.
  - **Colours:** `var(--border-accent, #9373d1)` (`#9373D1` light / `#BCA5F2` dark) with `1 px` inner+outer hairline `rgba(25, 24, 32, 0.32)`. Visible and tasteful on white, ivory/cream, and dark slate paper in both themes.

### 4. Option D (steady pressure at lift)
- Implemented strictly at input level in `src/engine/tools/pen.ts:86-106, 333-336` (`steadyLiftReadings`), never in `coreAdd` or `feedStroke`.
- Only rewrites `<= 0` or non-finite lift readings when `pointerType === 'pen'`, `source === 'measured'`, and `lastPressure !== null`. Touch, mouse, `'simulated'` (USB-C Pencil), and `'pending'` strokes are unchanged.
- `src/ink/sample.ts` is completely untouched; the `buttons 0` measured-pressure probe is intact.
- 1- and 2-reading strokes work cleanly (verified: down 0.5 + lift 0 stores `[0.5, 0.5]` as measured; pending 0 + 0 stays `[0, 0]`; empty lift samples return `[]`).
- No `INK_ALGORITHM_VERSION` change; `src/ink/outline.test.ts` (15/15) passes unchanged.

### 5. Tests, fail-first proofs, and mutations
- **Fail-first on `68f6943`:**
  - Unit suites (`holdSnapCorpus.test.ts`, `holdGate.test.ts`, `tipPulse.test.ts`, `tools.test.ts`, `engineIntegration.test.ts`) copied into `/tmp/hf3-rev-base`: **72 failures** (import failures on new modules, 59 corpus failures, 8 `tools.test.ts` failures, 4 `engineIntegration.test.ts` failures).
  - E2E (`e2e/hf3-hold-snap.spec.ts` on `chromium-landscape` against `/tmp/hf3-rev-base` `dist-e2e`): **3/3 failed** at the exact expected assertions (`HF3-1` and `HF3-3` snapped `l (ascender)` with `holdShape` seq 1 vs 0; `HF3-2` found 0 pulses on the 200 px line).
- **Changed existing tests:** No existing test input sizes were altered. `tools.test.ts` only added optional `zoom` and `hapticCalls` to `createRig`; `engineIntegration.test.ts` only added optional `bridgeOptions` and `canvasCalls()`; `e2e/b3x-ink-extras.spec.ts` added the HF2 snap guard (`disablePenSnap` + `gestureSnapshot` assertion) to R1 (`wet === committed`), preserving what R1 proves without snap-timer flakes.
- **Mutation table (all 6 mutants run in `/tmp/hf3-rev-head`):**

| # | Mutant | File | Status | Caught by |
|---|---|---|---|---|
| M1 | Remove gate call | `src/engine/tools/drawHold.ts` | **CAUGHT** | 62 failures (`holdSnapCorpus.test.ts`, `tools.test.ts`) |
| M2 | Lower `lineMinPx` to `6` | `src/engine/tools/holdGate.ts` | **CAUGHT** | 50 failures (`holdGate.test.ts`, `holdSnapCorpus.test.ts`) |
| M3 | Raise `polylineMaxSegments` to `5` | `src/engine/tools/holdGate.ts` | **CAUGHT** | 2 failures (`holdGate.test.ts`) |
| M4 | Skip `nearlyStraight` in straight mode | `src/engine/tools/holdGate.ts` | **CAUGHT** | 4 failures (`holdGate.test.ts`, `holdSnapCorpus.test.ts`) |
| M5 | Drop `tipPulse.show(p)` | `src/engine/core/engine.ts` | **CAUGHT** | 3 failures (`engineIntegration.test.ts`) |
| M6 | Push raw `p.samples` on pen `pointerup` | `src/engine/tools/pen.ts` | **CAUGHT** | 2 failures (`tools.test.ts`) |

### 6. Onboarding and Settings
- Exercise 4 (`welcomeLayout.ts:49`: `499 × 184 pt`, ~890 × 330 px landscape and ~650 × 240 px portrait) and Settings Gesture Test Pad (`GestureTestPad.module.css:30`: `min-height: 196px`, mounted on a real `createEngine` via `src/app/keyboard/testPad.ts:17`) both have ample room for deliberate shapes above the gate floors and render the tip pulse via the engine's `.overlay`. Both `e2e/b13/onboarding.spec.ts` (15/15) and `e2e/b13/settings.spec.ts` (24/24) pass in landscape and portrait.
- **Copy review (no copy was edited by the builder):**
  - `onboarding.ex4Title` (`src/ui/strings/en.ts:261`): `"Draw a rough circle and pause briefly"` now misleads a user who draws a small circle (< 60 px). **Agree** with the note's proposal: `"Draw a big circle and pause briefly"`.
  - `onboarding.ex4Hint` (`src/ui/strings/en.ts:262-263`): `"Hold your tip still for half a second to snap clean lines, rectangles, and circles — or use the Shapes tool."` Still accurate; if updated, a slightly tighter phrasing than the note's optional proposal is: `"Hold your tip still for half a second to snap lines, rectangles, and circles bigger than your writing — or use the Shapes tool."`

### 7. E2E runs and builder's queued ticket
- Verified builder's queued ticket 150 log (`/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/hf3-20261209-201221.log`): matches the note (`90 passed (6.2m)`, `unit gate exit 0, e2e exit 0`).
- Ran all 7 specs independently, one spec file per direct command under `nice -n 10`, `--workers=2`, `E2E_PORT=5948`, against the single `dist-e2e` build across `chromium-landscape`, `webkit-landscape`, and `webkit-portrait`:

| Spec | Projects | Result | Duration |
|---|---|---|---|
| `e2e/hf3-hold-snap.spec.ts` | chromium-L, webkit-L, webkit-P | 9/9 passed | 1.9m |
| `e2e/b3-shapes.spec.ts` | chromium-L, webkit-L, webkit-P | 6/6 passed | 22.5s |
| `e2e/b3-ink.spec.ts` | chromium-L, webkit-L, webkit-P | 15/15 passed | 52.2s |
| `e2e/b3x-ink-extras.spec.ts` | chromium-L, webkit-L, webkit-P | 15/15 passed | 1.5m |
| `e2e/hf2-ink-sharpness.spec.ts` | chromium-L, webkit-L, webkit-P | 6/6 passed | 18.8s |
| `e2e/b13/onboarding.spec.ts` | chromium-L, webkit-L, webkit-P | 15/15 passed | 59.5s |
| `e2e/b13/settings.spec.ts` | chromium-L, webkit-L, webkit-P | 24/24 passed | 1.5m |
| **Total** | | **90/90 passed** | |

### 8. Look at the pulse (visual inspection)
- **Opened every shot in `.shots/HF3/`** (all 17 PNGs):
  - `pulse-all-1to1.png` and `pulse-all-4x.png`, plus all 12 individual theme/paper/reduced-motion 1:1 and 4× strips (`light-theme-white-paper`, `light-theme-ivory-paper`, `light-theme-slate-paper`, `dark-theme-white-paper`, `dark-theme-slate-paper`, `light-theme-white-paper-reduced-motion`).
  - `handwriting-held-base.png` vs `handwriting-held-head.png`: base visibly breaks `s`, `D`, and mid-held `o` and `w`; head preserves every letter smoothly and completely.
  - `deliberate-shapes-head.png`: line, rectangle, circle, triangle, square, word-circling ellipse, and straight highlight all snap cleanly while the held highlighter circle stays freehand.
- **Independent real-size WebKit captures** (captured in `/tmp/hf3-rev-shots/`, deleted after review):
  - `1180×820` light theme (white paper): full-viewport at 100 ms + 1:1 tip crops at 70 ms and 140 ms.
  - `820×1180` dark theme (white paper with dark chrome): full-viewport at 100 ms + 1:1 tip crops at 70 ms and 140 ms.
- **Visual assessment:** At real iPad scale, the pulse is crisp, understated, and unmistakably tied to the NotEnoughNotes lavender accent. Growing from 16 → 52 CSS px (~3 → 10 mm) at 2.5 px stroke weight lets it clear the ~9 mm Apple Pencil barrel while staying small enough not to pull focus away from the page. The 1 px `rgba(25, 24, 32, 0.32)` inner/outer hairline makes even the weakest pair (dark theme `#BCA5F2` on white paper) clearly readable at 70–140 ms, while disappearing seamlessly on dark slate paper. The 280 ms ease-out curve (holding 0.95 opacity through 70 ms, 0.76 at 140 ms, 0.40 at 210 ms, 0 at 280 ms) gives Kavin a clear, calm cue that a snap fired without being distracting.

### 9. Scope and merges
- `git diff --stat 68f6943 90b8631`: 16 files changed — only the hold gate, tip pulse, pen lift pressure, their unit/E2E tests, the `b3x` snap guard, and `docs/notes/HF3.md`. Zero copy changes, zero secrets, largest changed file is 89 KB (`tools.test.ts`, well under 1 MB).
- `git merge-tree --write-tree` results:
  - `refs/heads/Kav-1n/train-12` (`6f6fd12`, 153 commits past `68f6943`): **clean merge** (`bd274ec5`).
  - `refs/heads/Kav-1n/ipad-hotfix-4a` (`68f6943`, 0 commits past `68f6943` at review time): **clean merge**.
  - `refs/heads/Kav-1n/ipad-hotfix-4b` (`68f6943`, 0 commits past `68f6943` at review time): **clean merge**.
  - **Common files:** none at review time. (Watch item once HF4b commits: HF3 touched `src/engine/core/engine.ts` in 3 small hunks; HF4a is in `src/ink/`, which HF3 did not touch.)

### 10. ADR text
- Verified all 6 proposed amendments in `docs/notes/HF3.md` (ADR-0002 §7 Shapes & Pressure quirks; ADR-0006 §4 Draw-and-hold & Haptics, §8 `PlatformBridge`, §9 Accessibility) against `docs/adr/0002-app-architecture-and-ink-engine.md` and `docs/adr/0006-input-gestures-platform-bridge.md`.
- Every amendment is accurate, concise, matches the implementation and constants, and every line is **≤ 118 characters** (within the 120-char limit). `docs/adr/` itself has 0 diff.

### 11. Retest steps for Kavin (iPad)
With **Draw & hold shape snap** and the highlighter's **Straight** option both turned on:
1. Write a few lines of normal handwriting with Ballpoint — include letters like `l`, `o`, `s`, `w`, `D`, `O` and pause for a second at the end or middle of a letter. Nothing should snap or change when you lift the Pencil.
2. Draw a deliberate long line, a box around a word, and a large circle, pausing briefly at the end of each. Each should snap cleanly and show a small lavender ring pulse right around the Pencil tip.
3. Switch to the Highlighter, drag straight across a word, and pause: it should snap to a straight band with the same tip pulse.
4. With the Highlighter, draw a circle or zigzag and pause: it should stay as drawn (no snap, no pulse).

---

## Commands run

- `git status`, `git log --oneline 68f6943..HEAD`, `git diff --stat 68f6943 90b8631`: clean tree, 6 commits, 16 files.
- `git diff --stat 68f6943 90b8631 -- src/ink src/engine/tools/shape.ts src/engine/input/config.ts src/model/prefs.ts src/ui/strings docs/adr`: empty.
- Independent corpus + Shapes tool diff (`/tmp/hf3-rev-head` & `/tmp/hf3-rev-base`): 624 handwriting (0 snapped), 36 deliberate shapes (36 snapped), 16 highlighter (0 failures); `diff -u` on `shapeCorpus(42, 3)` base vs head: identical.
- Head unit + freeze suites (`/tmp/hf3-rev-head`): `npx vitest run --maxWorkers=2 src/ink/outline.test.ts src/engine/tools/holdGate.test.ts src/engine/tools/holdSnapCorpus.test.ts src/engine/overlay/tipPulse.test.ts src/engine/tools/tools.test.ts src/engine/tools/engineIntegration.test.ts` → 6 files, 180/180 passed.
- Fail-first unit (`/tmp/hf3-rev-base`): 72 failures across the 5 suites.
- Fail-first E2E (`/tmp/hf3-rev-base`, `chromium-landscape`, port 5948): 3/3 failed at expected assertions.
- 6 mutations (`/tmp/hf3-rev-head`): 6/6 caught.
- 7 E2E specs on `chromium-landscape`, `webkit-landscape`, `webkit-portrait` (port 5948, `nice -n 10`, `--workers=2`): 90/90 passed.
- `git merge-tree --write-tree HEAD refs/heads/Kav-1n/{train-12,ipad-hotfix-4a,ipad-hotfix-4b}`: all clean.

---

## Copy round re-check (2026-12-09)

Commit reviewed: `3226153` on `Kav-1n/ipad-hotfix-3` (`git diff 59794dc 3226153`), port 5948.

### VERDICT: PASS

**Counts:** 0 blockers, 0 majors, 1 minor, 1 nit.

### Findings

- **C1 [minor]** `docs/design/ia.md:259`: The added amendment blockquote (`> Amended 2026-12-09 (HF3): ...`) is
  293 characters on a single unwrapped line, exceeding the 120-character doc line limit (the blockquote immediately
  above it on lines 255–257 is wrapped to ≤ 120 chars). Concrete fix: wrap `docs/design/ia.md:259` across 3 lines
  of ≤ 120 chars each. *(The markdown table row at `ia.md:607` is 168 chars because table cells cannot wrap;
  `docs/design/screens/10-onboarding.md:24` is 124 chars, down from 126 chars before the edit.)*
- **C2 [nit]** `.shots/HF3/copy-ex4-*`: The builder's shots covered light theme only (no dark-theme card shots).
  Verified dark theme independently with real-size WebKit captures at 1180×820, 820×1180, and 320×800 — all render
  cleanly with no overlap, clipping, or new scroll.

### Checks (1–6)

1. **Approved & frozen strings:** `src/ui/strings/en.ts:261-263` carries the exact owner-approved Exercise 4 title
   (`"Draw a big circle and pause briefly"`) and hint (`"Hold your tip still for half a second to snap clean lines,
   rectangles, and circles drawn bigger than your writing — or use the Shapes tool."`), em dash and spaces intact.
   `src/app/onboarding/strings.ts:28-31` (`onboarding.seedV1Ex4Title`, `onboarding.seedV1Ex4Hint`) matches the v1
   wording byte-for-byte, em dash and spaces intact.
2. **Seed isolation:** `src/app/onboarding/welcomeContent.ts:372` reads only `tOnboarding('onboarding.seedV1Ex4Title')`
   and `tOnboarding('onboarding.seedV1Ex4Hint')`. Grep across `src/app/onboarding/` confirms no other seed code reads
   `ex4Title` or `ex4Hint` (only `WelcomeOverlay.tsx:63-64` for the card, plus tests).
3. **Golden SHA-256 & mutant:** `EXPECTED_WELCOME_SEED_SHA256` (`5cb56f5c...060ad44`) in
   `src/app/onboarding/welcomeSeed.test.ts` is unchanged and passes (10/10). Mutated `welcomeContent.ts` in
   `/tmp/hf3-copy-mut` to point back at `t('onboarding.ex4Title')`: **CAUGHT** — `welcomeSeed.test.ts` failed with 2
   failures (golden SHA-256 mismatch `e5f85571...` vs `5cb56f5c...`, plus the new ADR-0003 §1 wording assertion).
4. **Card layout (light & dark):** Inspected builder's light-theme WebKit shots in `.shots/HF3/copy-ex4-compare-*`
   (`1180x820`, `820x1180`, `320x800`, `320x800-ex4row`, `note-page2-1180x820-ex4`) and captured independent real-size
   WebKit dark-theme shots at `1180x820`, `820x1180`, and `320x800` (`/tmp/hf3-copy-dark-shots`, deleted after review).
   In all 6 viewport/theme combinations, Exercise 4 shows the approved title and hint with no overlap, clipping, or new
   scroll; Welcome page 2 is pixel-identical before and after.
5. **Parity & docs:** `src/ui/strings/strings.test.ts` passes (7/7), confirming `docs/design/ia.md:606-607` matches
   `en.ts` verbatim. `docs/design/screens/10-onboarding.md:24` matches (`"Draw a big circle and pause briefly..."`).
   See C1 for the unwrapped amendment line at `docs/design/ia.md:259`.
6. **Merges (`git merge-tree --write-tree`):**
   - `refs/heads/Kav-1n/ipad-hotfix-4b` (`3edf40c`): **clean merge** (`72f416e0`).
   - `refs/heads/Kav-1n/ipad-hotfix-4a` (`68f6943`): **clean merge** (`dd4a5fa7`).
   - `refs/heads/Kav-1n/ipad-hotfix-6` (`68f6943`): **clean merge** (`dd4a5fa7`).

### Direct runs

- `npx vitest run --maxWorkers=2 src/app/onboarding/welcomeSeed.test.ts src/app/onboarding/WelcomeOverlay.test.tsx src/ui/strings/strings.test.ts`: 3 files, **22/22 passed** (3.20 s).
- Mutant in `/tmp/hf3-copy-mut` (`welcomeContent.ts` → `t('onboarding.ex4Title')`): **CAUGHT** (2/10 failed in `welcomeSeed.test.ts`).
- `npm run build:e2e` (3.33 s), then `E2E_PORT=5948 nice -n 10 dbus-run-session -- npx playwright test e2e/b13/onboarding.spec.ts --project=webkit-landscape --workers=2 --reporter=list`: **5/5 passed** (29.6 s).
- Independent dark-theme WebKit shot spec (`/tmp/hf3-copy-mut/e2e/review-copy-dark.spec.ts`, `webkit-landscape`, port 5948): **1/1 passed** (9.9 s).
