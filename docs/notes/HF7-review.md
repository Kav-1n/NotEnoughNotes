# HF7 Review — "Add new page" end card tap fix

Date: 2026-12-10. Reviewer: Neon.
Branch: `Kav-1n/ipad-hotfix-7`, reviewed head `f09c09f4fc322ec7d16e003f90ad68b756b1282a`, base `e66ba015`.

## Verdict

**PASS** — 0 blocker, 0 major, 2 minor, 1 nit.

The fix is minimal, well-scoped, keeps all HF4c/HF4d palm-safety layers intact, passes all unit, static, bundle and HF7 E2E gates across Chromium and WebKit (landscape and portrait), and merges cleanly into `release-hf6` (`72bd569d`).

## Findings

1. **[minor]** `docs/notes/HF7.md:38-39` — Inaccurate cause description for Pencil on `e66ba015`.
   - The note states that on `e66ba015` "The router prevents and captures every pen `pointerdown` to the viewport and hands it to the tool, so no button ever sees the lift."
   - In `e66ba015:src/engine/input/router.ts:616,693,1100-1101`, because the end card sits outside every page (`owner === null`, as Decision 2 at `docs/notes/HF7.md:197` itself notes), a Pencil `pointerdown` on the card stayed on route `'ignored'`, was never captured to the viewport, and was never handed to the tool; it was only `preventDefault()`'d. Only a pen down over a page was captured and handed to the tool.
   - **Fix:** Replace `docs/notes/HF7.md:38-39` with:
     > The Pencil fails for a second reason. On `e66ba015`, the router calls `preventDefault()` on every pen `pointerdown` in the viewport (`src/engine/input/router.ts:1100`); on the card (which has no page under it) the contact stays `'ignored'` (never captured or handed to the tool), while a canvas control placed over a page would also be captured and handed to the tool.

2. **[minor]** `src/engine/input/router.ts:785-801` and `src/engine/gestures/recognizer.ts:373-377,834` — A tap that starts inside a canvas control and ends outside the button (within `tapSlopPt` = 12 pt) still presses it, and `docs/notes/HF7.md` does not explain why.
   - For the Pencil, `onUp` checks `drift <= cfg.tapSlopPt && e.t - c.startT < cfg.longPressMs` and calls `controls.press(control)` without verifying that `canvasControlAt(viewport, e.x, e.y) === control`.
   - For a finger, `onLift` stores the down point `{ x: k.x0, y: k.y0 }` in `d.tap`, and `fireTap` / router `press` hit-test `tap.point` (the down point) rather than the lift point `{ x: k.x, y: k.y }`.
   - Unlike a native `<button>`, lifting up to 12 pt outside the button edge still activates it (any drag > 12 pt already cancels).
   - **Fix:** Either verify lift-point containment (`canvasControlAt(viewport, e.x, e.y) === control` on pen `onUp`, and `x.env.controlAt?.({ x: k.x, y: k.y }) === true` on finger `onLift`) or document in `docs/notes/HF7.md` under Decisions that the 12 pt `tapSlopPt` bound is intentionally used in place of a lift-point hit-test.

3. **[nit]** `docs/notes/HF7.md:263` (and `docs/notes/HF7.md:197-199`) — Future page-overlapping controls caveat for Draw mode.
   - The follow-up note says "Any future button placed inside the canvas must carry `data-nen-canvas-control`, or it will fail the same way." Because Decision 2 leaves the Draw-mode branch unchanged (relying on the end card sitting outside every page so `ownerAt` returns `null`), a future `data-nen-canvas-control` button placed *over a page* would still claim the drawing tool on a Draw-mode finger down.
   - **Fix:** Add a brief caveat to `docs/notes/HF7.md:263` noting that page-overlapping canvas controls will also need a `controlAt` guard before Draw-mode `claimTool` in `src/engine/gestures/recognizer.ts`.

## Checklist verification

1. **Ruling items 1–6:** All implemented and verified on `chromium-landscape`, `webkit-landscape`, and `webkit-portrait` (27/27 tests in `e2e/hf7-add-page-card.spec.ts`).
2. **Palm safety (HF4c / HF4d):** Verified in `src/engine/palm/shield.ts`, `src/engine/gestures/recognizer.ts`, and `src/engine/input/router.ts`. Shield palms, HF4d relaxed touches (`d.relaxed`), pen-lockout touches (`penDownCount > 0 || e.t < penBusyUntil` and `lastPenAt()` in `fireTap`), tap-owner touches (`d.owned`), and system-cancelled touches never reach `press`. Pencil lifts beyond `tapSlopPt` or `>= longPressMs` press nothing. Draw-mode finger taps on the card leave no stroke, dot, or ink undo entry.
3. **One page per press:** Finger tap, Pencil tap, mouse click, Enter, Space, and `element.click()` each add 1 page; two quick deliberate taps add 2 pages (`recognizer.test.ts:1385`, `controls.press` sets `pressing = control` so engine clicks pass `filterClick`). `filterClick` is per-control (`WeakMap` + `live` map), drops nothing without a prior touch/pen contact or engine press on that control, and cleans up via viewport/window `pointerup`/`pointercancel`, `endAll`, and the 10 s `CONTROL_HOLD_MAX_MS` cap. A native `disabled` `<button>` stays unpressed (`HTMLElement.click()` is a no-op on disabled buttons).
4. **Gestures from the card:** One-finger scroll (Scroll mode), two-finger pan and pinch, and long press keep working as on `e66ba015`. See Finding 2 for taps lifting outside the button within 12 pt.
5. **Viewport isolation & inventory:** `git grep` confirms only `AddPageEndCard.tsx`'s two buttons carry `data-nen-canvas-control`. The in-viewport element inventory in `docs/notes/HF7.md:215-230` matches `src/engine/core/dom.ts`, `src/app/editor/EditorScreen.tsx`, `src/features/text/handles.ts`, and `src/features/text/kind.ts`.
6. **Tests & mutants:** All 3 reviewer mutants in `/tmp/hf7-rev-mut` (deleted after) were caught (details below).
7. **Scope, size, bundle, merge-tree:** 13 files changed matching `docs/notes/HF7.md`; no new UI strings; `npm run check:bundle` passed after `npm run build`; clean merge-tree against `72bd569d` (`release-hf6`).
8. **Owner retest steps:** `docs/notes/HF7.md:241-258` is concise, accurate, and covers finger (Scroll/Draw/Nothing), Pencil (tap and drag), Choose template…, palm rest, scroll/pinch, keyboard, and VoiceOver in both Home Screen app and Safari tab.

## Merge-tree check

```sh
git merge-tree --write-tree 72bd569d f09c09f4
```

Clean merge, no conflicts. Tree ID: **`ae16fb99c75b024936a461b2c68960f4a4becdd1`**.

## Commands and results

Every Node/npm command ran `. scripts/env.sh` first, directly under `nice -n 10` (no queue), with `E2E_PORT=5950`.

### Unit, static, and bundle checks

- `nice -n 10 npx vitest run src/engine src/features/templates src/app/editor --maxWorkers=2` → **82 files passed, 1370 passed** (50.3 s)
- `nice -n 10 npm run typecheck` → **All 4 TypeScript projects passed**
- `nice -n 10 npm run lint` → **exit 0** (`eslint . --max-warnings 0`)
- `nice -n 10 npm run build && nice -n 10 npm run check:bundle` → **PASS**:
  - Initial JS (library entry, gzip): `193.7 KB <= 200.0 KB` (PASS)
  - Editor chunk JS (gzip): `227.8 KB <= 250.0 KB` (PASS)
  - Precache raw total (389 files): `9.96 MB <= 12.00 MB` (PASS)
- `nice -n 10 npm run build:e2e` → **built in 2.52 s** (`dist-e2e/assets/engine-DNvlySYU.js` 166.67 kB / gzip 56.45 kB)

### E2E runs (`--project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2`, one spec per run)

| Spec | Result | Notes |
|---|---|---|
| `e2e/hf7-add-page-card.spec.ts` | **27 passed** (1.3 m) | 9/9 on each of chromium-landscape, webkit-landscape, webkit-portrait |
| `e2e/b4-pages.spec.ts` | **33 passed** | 11/11 on all three projects |
| `e2e/hf4c-notes-gestures.spec.ts` | **12 passed** (27.4 s) | 4/4 on all three projects |
| `e2e/gestures-touch.spec.ts` | 37 passed, 22 skipped, 1 failed (2.9 m) | `webkit-landscape` HF4b real-time growth test (`e2e/gestures-touch.spec.ts:548`) missed wall-clock 150 ms / 200 ms thresholds under WebKit load (line 834 in suite; line 821 in `--workers=1` rerun). Unrelated to HF7 (no canvas controls involved). |
| `e2e/hf4d-pen-window.spec.ts` | 5 passed, 1 failed (2.5 m) | `webkit-portrait` test 1 (`e2e/hf4d-pen-window.spec.ts:228`) had `strokeCount` 0 on `penLine` dispatched to `.viewport` after 20 scrolls + 20 pinches (reproduced on rerun). Unrelated to HF7 (`canvasControlOf(viewport, viewport)` is `null`, so HF7's `control` route is never entered). |

### Mutants (run in `/tmp/hf7-rev-mut`, deleted after)

1. **Mutant 1 — duplicate-click filter disabled** (`filterClick` returns `false` in `src/engine/input/canvasControls.ts`):
   - `npx vitest run src/engine/input/canvasControls.test.ts src/engine/input/router.test.ts --maxWorkers=2` → **CAUGHT**: 10 failed, 56 passed (5 in `canvasControls.test.ts`, 5 in `router.test.ts`).
2. **Mutant 2 — `control` route skipped for pen** (`e.pointerType !== 'pen'` added to `if (left && control !== null)` in `src/engine/input/router.ts`):
   - `npx vitest run src/engine/input/router.test.ts --maxWorkers=2` → **CAUGHT**: 2 failed, 54 passed (`router.test.ts` pen-on-control tests).
3. **Mutant 3 — HF4d relaxed-touch check bypassed on controls** (`recognizer.ts` allows `d.relaxed` when `controlAt` is true):
   - `npx vitest run src/engine/gestures/recognizer.test.ts --maxWorkers=2` → **CAUGHT**: 1 failed, 104 passed (`recognizer.test.ts:1457`).
