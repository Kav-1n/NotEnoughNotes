# HF7 — the "Add new page" end card does nothing on iPad (hotfix)

Date: 2026-12-10. Branch `Kav-1n/ipad-hotfix-7`, based on `e66ba015` (HF4c fix round 1). Not pushed, not merged.
Commits: `f6046daf` (fix and unit tests), `c8624e23` (E2E spec), then this note.
Ruling: coordinator message `msg_8b615768a763` (option A, with the Pencil and every One-finger mode in scope).

## Outcome

A deliberate tap on the end card's **Add new page** or **Choose template…** button now presses it in the Safari tab
and in the Home Screen app:

- with a finger, in One finger = **Scroll**, **Draw** and **Nothing** (in Draw it presses the card and draws nothing);
- with the **Apple Pencil** (a lift within tap slop and before the long-press time);
- exactly **once** per press. A mouse click, Enter, Space, a VoiceOver activation and a script `element.click()` each
  still add exactly one page.

What does not change:

- A drag that starts on the card keeps today's behaviour. In Scroll mode one finger scrolls, two fingers pan and pinch.
  In Draw mode, or with the Pencil, a drag from the card draws nothing and presses nothing.
- Palm safety stays with the existing layers. A shield palm, an HF4d relaxed touch, a touch in the pen lockout, a touch
  a tap owner holds and a system-cancelled touch never press the card. A Pencil lift past tap slop or after the
  long-press time presses nothing.
- No new UI strings, no visual change, no Settings change.

## Cause

`touchGuard` in `src/engine/input/router.ts` calls `preventDefault()` on every `touchstart` in the viewport (except a
focused editable and the Safari-tab edge band). The end card is portalled into `.column-footer` inside the viewport,
so its buttons get this treatment too. A prevented `touchstart` cancels the click that would follow it:

- W3C Touch Events, touchstart: "If the preventDefault method is called on this event, it should prevent any default
  actions caused by any touch events associated with the same active touch point, including mouse events or scrolls"
  (https://www.w3.org/TR/touch-events/#the-touchstart-event).
- iOS WebKit defers its synthetic tap until `touchstart` is handled and drops it when `touchstart` was prevented
  (`WKContentViewInteraction.mm`, https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/ios/WKContentViewInteraction.mm)
  **(unverified on a device)**.
- The Pencil also meets a second guard. On `e66ba015` the router calls `preventDefault()` on every pen `pointerdown` in
  the viewport (`src/engine/input/router.ts:1100`). On the card, which has no page under it, the contact stays
  `'ignored'`: it is never captured or handed to the tool. A canvas control placed over a page would also be captured
  and handed to the tool. (Corrected after `docs/notes/HF7-review.md` finding 1.)

Phase 1 probes (not committed) on `e66ba015`, with standalone off and forced on:

- A finger tap adds no page on chromium-landscape, webkit-landscape and webkit-portrait. The events are `pointerdown`,
  `touchstart` (prevented), `pointerup`, `touchend`, and no `click`.
- A mouse click works everywhere. A Chromium CDP pen tap works (Chromium still clicks). A palm adds nothing.
- Nothing covers the card (`elementFromPoint` hits the buttons). A stale lazy chunk is ruled out: `operations.ts` is
  also imported statically.

**Why the Safari tab works for the owner is still unknown (unverified).** No standalone-only code reaches the card.
The only standalone differences (the shield's edge guard and the install hint) never touch it. It may be a WebKit
difference between the tab and the Home Screen web app, another input or setting (the app has its own storage), or an
older build cached in the tab. The fix does not depend on this: the engine presses the button itself, so it behaves
the same in both.

## How the fix works

`data-nen-canvas-control` marks a button inside the canvas that the engine presses. In HF7 only the card's two buttons
carry it.

| Input on a canvas control | Path | Result |
|---|---|---|
| Finger tap (≤ `tapMaxDurationMs` 240 ms, or a slower deliberate tap < `longPressMs` 450 ms) in Scroll, Draw or Nothing | Recogniser `fireTap` sees `controlAt(point)`: emits `press`, clears `lastTap`, blurs a text box being edited | Router `press` effect: `elementFromPoint` → `control.click()` once |
| Finger drag, two-finger pan or pinch from the card | Unchanged recogniser gestures | Camera moves, no press |
| Palm, relaxed touch, lockout touch, tap-owner touch, cancel | Unchanged shield and recogniser rejections (they never reach `fireTap`'s press) | Nothing |
| Pencil down | New router route `control`: no tool, no pointer capture | — |
| Pencil lift, drift ≤ `tapSlopPt` (12) and held < `longPressMs` | Router `control` route on `up` | `control.click()` once |
| Pencil drag past slop, Pencil held past 450 ms, Pencil cancel or lifecycle exit | Router `control` route | Nothing, and no stroke |
| Mouse down | Route `control`: no tool, no capture, no `contactDown` | The platform click presses it (one page) |
| Platform `click` on a control while a touch or pen contact on it is down, or within 700 ms after that contact ended or the engine pressed it | Capture-phase `click` listener on the viewport: `filterClick` | Dropped (`preventDefault` + `stopImmediatePropagation`) |
| Keyboard Enter/Space, VoiceOver activation, script `click()` (no contact before it) | `filterClick` passes it | One page |

Details:

- `src/engine/input/canvasControls.ts` (new):
  - `canvasControlOf(viewport, target)` and `canvasControlAt(viewport, x, y)` find the marked control inside the
    viewport.
  - `createCanvasControls(viewport, now)` returns `contactDown`, `contactEnd`, `press`, `filterClick` and `endAll`.
  - It keeps a map of live touch and pen pointers on a control, and a per-control "drop platform clicks until" time
    (`CONTROL_CLICK_WINDOW_MS` = 700).
  - The engine's own `click()` passes the filter.
  - A contact still "down" after `CONTROL_HOLD_MAX_MS` (10 s) stops owning clicks, so a lift that never reached the
    router cannot block the keyboard for long.
  - `press` never clicks a detached control.
- `src/engine/input/router.ts`:
  - New `control` route (reported as `ignored` by `contacts()`, so the public type is unchanged).
  - `contactDown` for touch and pen downs on a control, including palms and lockout touches.
  - `contactEnd` on `pointerup` and `pointercancel`, in both the viewport and window listeners.
  - The `press` effect, the pen tap on lift, and the capture-phase click filter.
  - `endAll` also ends the control contacts.
- `src/engine/gestures/recognizer.ts`: `RecognizerEnv.controlAt?`, the press in `fireTap` (after the relaxed,
  held-deadline and pen-landing checks), and the slower-tap allowance on a control in the one-finger lift.
- `src/engine/gestures/index.ts`: wires `controlAt` and passes `press` through to the router.
- `src/engine/input/gesture.ts`: `GestureEffect` gains `{ kind: 'press'; point }`.
- `src/engine/index.ts`: exports `CANVAS_CONTROL_ATTRIBUTE`.
- `src/features/templates/ui/AddPageEndCard.tsx`: both buttons carry `data-nen-canvas-control=""`.

## Files changed

- `src/engine/input/canvasControls.ts` (new), `src/engine/input/canvasControls.test.ts` (new, 10 tests)
- `src/engine/input/router.ts`, `src/engine/input/router.test.ts` (HF7 block, 9 tests)
- `src/engine/gestures/recognizer.ts`, `src/engine/gestures/recognizer.test.ts` (HF7 block, 7 tests)
- `src/engine/gestures/index.ts`, `src/engine/input/gesture.ts`, `src/engine/index.ts`
- `src/features/templates/ui/AddPageEndCard.tsx`, `src/features/templates/ui/PagesUi.test.tsx` (attribute assertion)
- `e2e/hf7-add-page-card.spec.ts` (new, 9 tests)
- `docs/notes/HF7.md` (this note)

## Ruling test list → tests

| Ruling item 5 | Test |
|---|---|
| Draw- and Nothing-mode finger taps add one page | E2E 1 (Scroll, Draw, Nothing; no strokes) |
| A Pencil tap adds one page; a Pencil drag from the card adds none and leaves no stroke | E2E 5 (also a Draw-mode finger drag from the card), E2E 3 (Home Screen app); router unit tests |
| Palm, relaxed flat finger outside the pen window, touch in the pen lockout add nothing | E2E 6; recogniser and router unit tests |
| A scroll and a pinch that start on the card still move the camera | E2E 7; recogniser unit tests |
| Mouse click, Enter, plain `element.click()` each add exactly one page | E2E 8 (also Space) |
| A synthetic platform click right after an engine press is dropped | E2E 9; canvasControls and router unit tests |
| Fail-first on `e66ba015` and on a mutant | See below |

Extra E2E: a real `page.touchscreen.tap` on both buttons (E2E 2, Choose template… opens the dialog), the Home Screen
app emulated with `navigator.standalone = true` (E2E 3), and a 300 ms tap presses while a 460 ms hold does not (E2E 4).

## Commands and results

Every shell first ran `. scripts/env.sh`. Playwright used `E2E_PORT=5950 nice -n 10 … --workers=2`, one spec file
per run, against one `npm run build:e2e` output.

### Unit tests

- `npx vitest run src/engine/input/canvasControls.test.ts src/engine/input/router.test.ts src/engine/gestures/recognizer.test.ts src/engine/gestures/index.test.ts src/features/templates/ui/PagesUi.test.tsx`
  → **223 passed**.
- `npx vitest run src/engine/gestures` (after the slower-tap change) → **225 passed**.
- Final gate: `npx vitest run src/engine src/features/templates src/app/editor --maxWorkers=2` → **82 files, 1370
  passed**.
- After the lint fix below: `npx vitest run src/engine/gestures src/engine/input --maxWorkers=2` → **11 files, 386
  passed**.

### Fail-first on `e66ba015`

`git archive e66ba015` copy in `/tmp/hf7-ff` (deleted after) with only the new spec added, `build:e2e`,
chromium-landscape, `--retries=0`: **7 failed, 2 passed**.

- Failed (page total stayed at 1): E2E 1, 2, 3, 4, 5, 6 (at its final fingertip press) and 9.
- Passed, as expected on base: E2E 7 (scroll and pinch already moved the camera) and E2E 8 (mouse, keyboard and
  `element.click()` already worked).

### Mutants (copy of this branch in `/tmp/hf7-mut`, deleted after)

- **Mutant A**, `filterClick` never drops (`|| true`):
  - `vitest` canvasControls + router: **10 failed, 56 passed** (5 canvasControls and 5 router HF7 tests).
  - E2E 9 on chromium-landscape: **failed**, `Expected: 2, Received: 3` (the platform click added a second page).
- **Mutant B**, the router's `press` effect never clicks:
  - `vitest` router + gestures/index: **1 failed, 102 passed** ("a recogniser 'press' clicks the control under the
    point once and drops the touch's platform click").

### E2E (this branch)

| Spec | chromium-landscape | webkit-landscape | webkit-portrait |
|---|---|---|---|
| `e2e/hf7-add-page-card.spec.ts` (gate run) | 9 passed (28.1 s) | 9 passed (33.5 s) | 9 passed (31.8 s) |
| `e2e/hf7-add-page-card.spec.ts` (final, rebuilt) | 9 passed (27.1 s) | 9 passed (28.5 s) | 9 passed (30.0 s) |
| `e2e/gestures-touch.spec.ts` | 19 passed, 1 skipped (1.5 m) | 18 passed, 2 skipped (1.1 m) | 1 passed, 19 skipped (35.6 s) |
| `e2e/hf4d-pen-window.spec.ts` | 2 passed (1.6 m) | 2 passed (40.7 s) | 2 passed (1.2 m) |
| `e2e/b4-pages.spec.ts` | 11 passed (57.8 s) | 11 passed (1.8 m) | 11 passed (1.1 m) |

The skips are the specs' own project guards (most of `gestures-touch` runs in landscape only), not HF7 changes.

Order of events: the gate runs above used a `build:e2e` made before the lint fix (inlining one `const`, no behaviour
change). After the fix I added a Draw-mode finger drag to E2E 5, rebuilt `dist-e2e` and reran the new spec on all three
projects (the "final, rebuilt" row).

**Release 3 merge tree.** `git archive` of the `merge-tree` result below (release 2 + HF4c + HF7) in `/tmp/hf7-r3`
(deleted after), `build:e2e`, the new spec: **9 passed** on chromium-landscape (28.1 s) and **9 passed** on
webkit-landscape (35.2 s).

### Static gates

- `npm run typecheck` → **all 4 TypeScript projects passed** (before and after the lint fix)
- `npm run lint` → the first run found 1 error, `no-case-declarations` at `src/engine/gestures/recognizer.ts:820` (a
  `const` inside a `case`). I inlined it. ESLint on every changed file then exited 0. Full rerun: **exit 0, no
  problems**.
- `npm run format:check` → **all matched files use Prettier code style** (before and after the lint fix; `docs/` and
  `*.md` are in `.prettierignore`)

### Merge check

`git merge-tree --write-tree 040deca8 c8624e23` (release 3 candidate = release 2 `4323cc33` + HF4c `e66ba015`, against
the HF7 code head) → clean, tree `673caa474dabfae16d3a5d800d11bacf3ab20a29`, no conflicts. Release 2's changes since
`e66ba015` touch none of the HF7 files. The result for the final head (this note added) is in the worker_done message.

## Decisions (and why)

1. **The press lives in the recogniser's `fireTap`, not in `gestures/index.ts`'s action runner as the phase 1 sketch
   said.** There it can clear `lastTap`, so a press never pairs with a canvas tap into a double-tap zoom. It can blur a
   text box being edited first. It runs after every existing rejection (relaxed touch, held deadline, pen landing).
   The router looks up the control with `elementFromPoint` only for a recognised press, so no `engine.ts` host change
   was needed.
2. **The Draw branch is unchanged.** The card sits outside every page, so a Draw-mode finger on it already acts like
   Nothing (no page owner, no stroke). Its tap reaches `fireTap` like the other modes. This avoids an
   `elementFromPoint` call on every touch down.
3. **Slower deliberate taps (up to `longPressMs`, 450 ms) press a control.** A recognised tap ends at 240 ms, and the
   click filter drops the platform click that the tab may still send after a slower tap. Without this, a 240–450 ms
   tap would press nothing anywhere, even in the tab where it works today. A hold to 450 ms or longer never presses,
   as for the Pencil.
4. **The click filter is a little broader than the ruling's wording.** It drops a platform click on a control while
   any touch or pen contact on that control is down and for 700 ms after it ends, not only after contacts the engine
   pressed or rejected. The only extra case is a drag or long hold that starts on the card. iOS sends no click for
   those anyway, and pressing the card at the end of a scroll would be wrong.
5. **The mouse keeps its own platform click.** It gets the `control` route (no tool, no capture) but no
   `contactDown`, so one click is one page and keyboard focus behaves as before.
6. **A 10 s hold cap** (`CONTROL_HOLD_MAX_MS`) stops a contact whose lift never reached the router from blocking
   keyboard presses for long.
7. **No visual press flash.** The card already shows the new page; a pressed state would be new UI and is out of
   scope for a hotfix.
8. **A tap is judged by the engine's tap slop, not by a lift-point hit test.** The press hit-tests the down point, so a
   lift up to `tapSlopPt` (12 pt) outside the button edge still presses it, and any drag past 12 pt cancels. Every
   engine tap uses this rule, and being a little forgiving at the edge suits a finger on a 44 pt target. (Added after
   `docs/notes/HF7-review.md` finding 2.)

## Other interactive elements inside the viewport (ruling item 4)

Only the `editor.columnFooter` slot is portalled into engine DOM (`EditorScreen.tsx:390`, fill `b4.columnFooter` from
`src/app/editor/installs.ts`). Not fixed in HF7.

| Element | Where | Same failure? |
|---|---|---|
| **Add new page**, **Choose template…** | `AddPageEndCard` in `.column-footer` | Yes, **fixed in HF7** |
| Text box link chips (`a[href]`) and checkboxes, box not being edited | DOM item (`src/features/text/kind.ts`); the root has `pointer-events: none` | **No.** The engine tap runs the kind's `onTap` (`tapText`, kind.ts:207–261; never for the Pencil); they never relied on a platform click |
| Links and checkboxes inside a box being edited (`contenteditable`) | Same | **Unverified.** `touchGuard` lets touches on a focused editable through, so native taps probably work |
| Text box handles (move, start, end `<button>`s) | `src/features/text/handles.ts` | **No.** Their own `pointerdown`/`pointerup` listeners arm them, `click` is prevented, the keyboard goes through `keydown` |
| Search highlights, wet and overlay canvases, tiles | `.overlay`, canvases | Not interactive (`pointer-events: none`, `aria-hidden`) |
| The viewport itself | `role="group"`, `tabIndex = -1` | No click handler |

PDF, audio, image, page navigator and pill controls render outside the viewport (React slots and overlays), so
`touchGuard` never sees them.

## Open issues

- Why the owner's Safari tab works on release 2 is unexplained **(unverified)**. The fix works without that answer.
- VoiceOver on iPad: a VoiceOver double-tap should reach the button as a click with no contact before it, which the
  filter passes **(unverified on a device)**. If iPadOS instead simulates touch events for it, that is a separate,
  older issue for every element inside the viewport.
- Links and checkboxes inside a text box being edited were not tested.
- The engine press shows no pressed state (`:active` does not apply after a prevented `touchstart`).

## Owner retest steps (release 3, iPad)

Do each step in the **Home Screen app** (fully close it from the app switcher after updating, then reopen it) and in
a **Safari tab**. Open a note and scroll to the end card. After each step, count the pages in the page navigator.

1. One finger = **Scroll**: tap **Add new page** once → exactly one new page.
2. One finger = **Draw**: tap it once → one new page, and no ink on the card or the page above.
3. One finger = **Nothing**: tap it once → one new page.
4. **Pencil**: tap it once → one new page, no ink. Then put the Pencil on the card and drag up onto the page → no page,
   no ink.
5. Tap **Choose template…** with a finger, then with the Pencil → the template sheet opens each time.
6. Rest your palm flat over the card for a second, then lift it → no page.
7. One finger = **Scroll**: put a finger on the card and scroll up and down → the note scrolls, no page. Pinch with
   both fingers starting on the card → it zooms, no page.
8. Hardware keyboard, if you have one: move focus to **Add new page** with Tab and press Return, then Space → one page
   each. Skip this step if Tab does not reach the button.
9. VoiceOver on: select **Add new page** and double-tap → one page.

## Recommended follow-ups

- Confirm on a device why the tab and the app differed on release 2 (a short Web Inspector trace of the card tap in
  each).
- Any future button placed inside the canvas must carry `data-nen-canvas-control`, or it will fail the same way. A
  control placed over a page also needs a `controlAt` guard before the Draw-mode `claimTool` in
  `src/engine/gestures/recognizer.ts`, because Decision 2 relies on the card sitting outside every page (review nit 3).
- Consider a pressed-state style for engine presses in a later design pass.
