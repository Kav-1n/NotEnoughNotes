VERDICT: PASS

# T11a review: fixes for T10b review issues 1, 2, 4, 5 and 6 (Elements popover)

- **Reviewer:** Antigravity (Claude Opus 5.5), Orca task `task_70c545c7433d`, 2026-12-09, 08:50 to 09:35 UTC.
- **Branch:** `Kav-1n/t11a-elements` at `fa6985f`, base `0d364a2` (train 10 head). Port 5948, `E2E_WORKERS=2`.
- **Builder commits:**
  - Issues 1 and 4 `acdb282`, issue 5 `055df41`, E2E split and new E2E coverage `4fdb07e`.
  - Paired `mousedown` `preventDefault` `24ac66b`, E2E reload before the 320 pt tap `19e4a3f`, hand-off note `fa6985f`.
- **Inputs:** the coordinator's dispatch message and hand-off file, `docs/task-specs/_review-template.md`, my T10b
  review (`aebe04d:docs/notes/T10b-review.md`) and the builder's note `docs/notes/T11a.md`.
- **Result:** 0 blocker, 0 major, 1 minor, 3 nits.
  - All five items are fixed at head in Chromium and WebKit. In 30 of 30 probe cases the tap that closed the card
    menu did nothing else, and focus never fell to `body`.
  - The minor is a test gap. Two of the five ways the click suppressor is cleared have no test that fails without
    them, and a third is caught only through test order. The behaviour itself is right in both engines.
  - None of the four needs to hold merge train 11.
- **`npm run ci`:** not run. The coordinator asked for light checks only, with no queued or heavy runs. My focused
  checks are below; the builder's are in `docs/notes/T11a.md:62-73`.

## Light checks and results

All runs used head `fa6985f`, started with `. scripts/env.sh` and ran under `nice -n 10` with a `timeout`.
Prettier, ESLint, tsc, Vitest, the build and the three E2E runs in the table ran in this worktree, which changed no
tracked file. The probes ran in a `/tmp` copy of head; the mutations and the two probes on the M06 build ran in a
second `/tmp` copy. Vitest ran with at most two workers and Playwright with `--workers=2` on port 5948, one spec and
one project at a time. There was no full CI run and no queued run.

| Check | Command | Result |
|---|---|---|
| Format | `npx prettier --check` on the five changed files | exit 0 (4 s) |
| Lint | `npx eslint --max-warnings 0 --no-warn-ignored` on the four changed code files | exit 0, 0 warnings (51 s) |
| Typecheck | `tsc --noEmit -p tsconfig.app.json` (src) | exit 0 (73 s) |
| Typecheck | `tsc --noEmit -p tsconfig.node.json` (e2e, scripts, configs) | exit 0 (22 s) |
| Unit | `npx vitest run src/app/editor/elements src/ui/overlays --maxWorkers=2` | exit 0, 3 files, 41 tests (5 s) |
| Build | `npm run build:e2e` | exit 0 (9 s) |
| E2E | `e2e/b3e-elements.spec.ts`, chromium-landscape | 10 passed (1.1 m) |
| E2E | `e2e/b3e-elements.spec.ts`, webkit-landscape | 10 passed (1.7 m) |
| E2E | `e2e/b3e-elements.spec.ts`, webkit-portrait | 10 passed (1.5 m) |
| Probe | my temporary spec (F7, FS, C1), chromium-landscape | F7 and FS passed; C1 passed alone on a third run (see below) |
| Probe | the same spec, webkit-landscape | 3 passed (1.0 m) |
| Probe | the T11a Issue 2 E2E cut down to its toast step, chromium-landscape, head and M06 | passed on both (issue 3) |
| Probe | the full T11a Issue 2 E2E on the M06 build, logging what the failed hit test hit, chromium-landscape | failed at card 3; the save toast covered the field's centre (issue 3) |
| Mutations | 10 one-line mutations, unit suite each; 5 E2E runs | see the mutation table |

- The probe spec was `zz-t11a-probe.spec.ts`, run from a `/tmp` copy of head, never from the worktree. My first two
  Chromium runs failed on bugs in the probe, not in the app: an undo through a wrong action id (`edit.undo`; the
  app's is `history.undo`), a missing header point at 320 pt and Element 3 not yet scrolled into view. After the
  fixes, F7 and FS passed on the second run and C1 passed alone on a third. The WebKit run came after the fixes.
- A copy of the probe, the mutation scripts and the logs is in my scratch folder,
  `~/.gemini/antigravity-cli/brain/5438e852-40ab-4b9d-a4f1-bb9245a0d1c1/scratch/t11a-review/`.
- The 10 probe screenshots are in the gitignored `.shots/T11a-review/`. I opened every one.

## Probe results at head

**F7: tap outside the open card menu (menu of Element 1 open, then one tap elsewhere in the dialog).**

| Input | Engines | Targets, at 320 and 1024 pt | Cases | Strokes | Menu | Dialog | Focus after | Next tap |
|---|---|---|---|---|---|---|---|---|
| mouse | Chromium, WebKit | card 2, empty body, header | 12 | 1 → 1 | 0 | 1 | "Options for Element 1" | acted |
| touch | Chromium, WebKit | card 2, empty body, header | 12 | 1 → 1 | 0 | 1 | "Options for Element 1" | acted |
| pen | Chromium (CDP `pointerType: 'pen'`) | card 2, empty body, header | 6 | 1 → 1 | 0 | 1 | "Options for Element 1" | acted |

- "Next tap" is a tap on the colour switch right after the closing tap. It toggled the switch in 30 of 30 cases, so
  the suppressor is one-shot.
- Event records for the closing tap, the same in every case:
  - Window capture listeners saw `pointerdown`, `pointerup` and `click`, and no `mousedown` or `mouseup`.
  - Document bubble listeners saw only `pointerdown` (default prevented) and `pointerup`, so the `click` stopped at
    the capture listener.
- The next tap, whose `pointerdown` is not cancelled, showed `mousedown` and `mouseup` as usual, and nothing was
  prevented. WebKit reports the click of a touch tap as `pointerType` `mouse`.
- Targets:
  - At 320 pt the empty body was `.sheetBody` at (25, 771); at 1024 pt it was `.body` at (642, 387).
  - At 320 pt the open menu covers the Sheet title, so the header tap landed on the head band left of it, at
    (35, 433) on `.sheetHead`. At 1024 pt it hit the `h2` at (666, 85).
- Shots `head-{chromium,webkit}-F7-{320,1024}-{mouse,touch,pen}-card.png` (pen in Chromium only):
  - Each shows the menu closed, Elements still open and only the one test stroke on the page.
  - Element 2 keeps the lavender hover border (see "Outside scope").

**FS: the same taps with the menu opened by `element.click()`, so "…" never had focus.** This is meant to model a
touch tap in Safari, which does not focus a button (**unverified**).

- Card 2 and header taps at 320 and 1024 pt, in both engines: no new stroke, menu closed, dialog open.
- Focus went back to the control that had it before the menu opened: Close at 320 pt and "Close Elements" at
  1024 pt. It never fell to `body`.

**C1: clearing the suppressor, at 320 pt, in both engines, with identical results.** Chromium cancels with a CDP
touch drag that scrolled the card list from `scrollTop` 0 to 81. WebKit cancels with a synthetic touch `pointerdown`
plus `pointercancel`.

| Step | Result |
|---|---|
| 1. Outside `pointerdown`, then cancel, then `element.click()` on Element 3 | acted (stamped) |
| 2. Outside `pointerdown`, then cancel, then Enter on Element 3 | acted |
| 3. Outside `pointerdown` only, then Enter on Element 3 | acted (`keydown` clears) |
| 4. Outside `pointerdown` only, then `element.click()` on Element 3 | swallowed (issue 4) |
| 5. Outside `pointerdown` only, then a real tap on Element 3 | acted (the next `pointerdown` clears) |
| 6. After a real outside tap, a synthetic `mousedown` and `click` on `body` | neither prevented; the click reached `document` |

## Issues

### 1. minor: no test catches the loss of two of the five suppressor clears, and a third only through test order

- **Where:** `src/app/editor/elements/elements.test.tsx:1163-1207`, against the clears in
  `src/app/editor/elements/ElementsPopover.tsx`: `pointercancel` (`:351`), the next `pointerdown` (`:352`) and
  unmount (`:303`).
- **What is wrong:**
  - The test is named "… and clears on keydown/pointercancel (T11a Issue 1)", but it sends no `pointercancel`. It
    checks the swallowed click (`:1188-1193`) and the `keydown` clear (`:1196-1200`) only.
  - With the `pointercancel` clear removed (X1) or the next-`pointerdown` clear removed (X2), all 41 unit tests
    pass. The issue 1 E2E cannot see them either: `page.mouse.click` always ends in a click, which clears the arm.
  - With the unmount clear removed (X3), `:1187` fails, but only through test order. The RC4-4 test before it
    unmounts while armed (`:1146-1156`), and the stale listener eats the next test's first click. Run alone
    (`-t "T11a Issue 1"`), the issue 1 test passes with X3.
  - These three clears stop an armed suppressor from eating a later, unrelated tap. That happens after a finger drag
    that scrolls the Sheet (the browser sends `pointercancel`) and after Elements closes while armed.
- **Evidence:** mutation rows X1, X2 and X3 below. The behaviour at head is right: probe C1 steps 1, 2 and 5.
- **Suggested fix:** fix the test name and add three cases (reopen the menu before each, and Elements after a stamp,
  because a stamp closes it):
  - `pointerDown(heading)`, `pointerCancel(heading)`, `click(cardTwoBtn)`: expect `['elements.stamp']`.
  - `pointerDown(heading)`, `pointerDown(cardTwoBtn)`, `click(cardTwoBtn)`: expect `['elements.stamp']`.
  - `pointerDown(heading)`, `unmount()`, then a cancelable `click` dispatched on `document.body`: expect
    `defaultPrevented` to be `false`.

### 2. nit: the `24ac66b` `mousedown` guard never ran in my tests, and the note credits it with the focus fix

- **Where:** `ElementsPopover.tsx:337-339` and `:349`; `docs/notes/T11a.md:12` and `:20`; the subject line of
  `24ac66b`.
- **What is wrong:**
  - Once `pointerdown` is cancelled (`:324`), browsers do not send the compatibility `mousedown`, `mousemove` and
    `mouseup` for that press; `click` still fires. See Pointer Events Level 3, "Compatibility mapping with mouse
    events": https://www.w3.org/TR/pointerevents3/#compatibility-mapping-with-mouse-events. So
    `suppressMouseDown` never runs.
  - The note says the paired `mousedown` keeps focus off the dialog container and other cards (`:20`), and
    `24ac66b`'s subject says the same. What keeps focus on "…" is the cancelled `pointerdown` (M17 turns the RC4-4
    unit test red at `elements.test.tsx:1150`), plus ContextMenu's overlay-stack restore.
- **Evidence:**
  - In all 30 F7 cases (Chromium mouse, touch and pen; WebKit mouse and touch), the closing tap produced no
    `mousedown` or `mouseup` at all, even at window capture. The next tap, not cancelled, produced both.
  - With the listener removed (N2), all 41 unit tests pass. The issue 1 E2E also passes on chromium-landscape and
    webkit-landscape, focus checks `e2e/b3e-elements.spec.ts:946` and `:955` included.
- **Suggested fix:** either drop the listener, or keep it as a cheap guard and say why in a comment: some browser
  may still send a compatibility `mousedown` after a cancelled touch `pointerdown` (iPadOS Safari, **unverified**).
  Then correct the note. It does no harm either way.

### 3. nit: the toast step of the issue 2 E2E passes without the dismissal

- **Where:** `e2e/b3e-elements.spec.ts:1119-1126`.
- **What is wrong:**
  - `:1119` now proves that a save toast is up before Rename…, which fixes that half of my T10b issue 6.
  - But `toHaveCount(0)` at `:1126` retries for the 15 s expect timeout (`playwright.config.ts:39`). An action toast
    goes away by itself after 8 s (`ACTION_TOAST_MIN_MS`, `src/ui/overlays/ToastPill.tsx:28`). So the step passes
    whether the rename dismissed the toast or the toast timed out.
  - Today the whole test still fails without the dismissal (M06), but at card 3's hit test (`:1098`), not at the
    toast step. Toasts show one at a time from an app-wide FIFO queue (`src/app/status/toasts.ts:60`, `:109`), for
    at least 8 s each, so the third of the three save toasts from `:1014-1016` was still over card 3's field. That
    catch comes from the test's earlier saves and its speed, not from the step meant to check the dismissal.
- **Evidence:**
  - M06 (the dismiss calls at `ElementsPopover.tsx:237-240` removed), full test, chromium-landscape: red at
    `:1069`, called from `:1098`.
  - The same M06 build with a log added to the hit test: when the 15 s poll gave up, the field's centre (105, 714)
    hit the toast `Saved "Element 3" to Elements` with its Rename action. Both bottom corners hit the field.
  - The same M06 build with the test cut down to its toast step: 1 passed. I removed steps 1 and 2 and waited for
    the earlier toasts to go first. The field opened 970 ms after the toast showed, and the toast went 6549 ms later,
    by timing out.
  - The same cut-down test at head: the toast went 53 ms after the field opened.
  - The unit test does catch M06 (`elements.test.tsx:992`).
- **Suggested fix:** give `:1126` a timeout well under the toast's own life, for example
  `toHaveCount(0, { timeout: 2_000 })`, and check that M06 turns that step red.

### 4. nit: an armed suppressor that no click reaches eats the next click that comes without a `pointerdown`

- **Where:** `ElementsPopover.tsx:327-354`.
- **What is wrong:**
  - The arm is cleared by the swallowed click, `pointercancel`, the next `pointerdown`, `keydown` or unmount.
  - If the closing press ends with no click, the arm stays. The next activation that has no `pointerdown` before
    its `click` is then swallowed once. Examples are `element.click()` from code, or an assistive technology that
    sends only a `click`.
  - Enter and Space are not affected (`keydown` clears first), nor is a real tap (its `pointerdown` clears first).
    The RC4-4 unit test leaves exactly this armed state when it unmounts (`elements.test.tsx:1146-1156`).
- **Evidence:** probe C1 step 4. After an outside `pointerdown` with no click, `element.click()` on Element 3 did
  nothing: no stamp, and Elements stayed open. Steps 3 (Enter) and 5 (a real tap) acted.
- **Suggested fix (optional):** also clear about 1 s after the arming pointer's `pointerup` (match on `pointerId`),
  with a fake-timer unit test. Whether VoiceOver or Switch Control on iPadOS send pointer events before their click
  is **unverified**, so the real risk is unknown but small.

## Mutation table

Each mutation is one literal change in a `/tmp` copy of head, restored before the next one. Unit runs used the
41-test suite above. Each E2E run rebuilt `dist-e2e` and ran one test with `--grep`.

| ID | Change | Unit (41 tests) | E2E |
|---|---|---|---|
| N1 | remove the `click` suppressor listener (`ElementsPopover.tsx:350`) | red, issue 1 test `:1192` | red, chromium-landscape: `:944`, dialog gone (Element 2 stamped) |
| N2 | remove the paired `mousedown` listener (`:349`) | green | green, chromium-landscape (23.5 s) and webkit-landscape (27.1 s) |
| N3 | remove the `keydown` clear (`:353`) | red, `:1200` | not run |
| X1 | remove the `pointercancel` clear (`:351`) | green (issue 1) | not run: a real click always clears |
| X2 | remove the next-`pointerdown` clear (`:352`) | green (issue 1) | not run: a real click always clears |
| X3 | remove the unmount clear (`:303`) | red at `:1187` only through test order; green alone | not run |
| M17 | remove `ev.preventDefault()` (`:324`) | red, RC4-4 test `:1150` | not run |
| M02 | remove `width={340}` (`:626`) | red, issue 5 test `:1225` | not run |
| M07 | remove the `scrollIntoView` call (`:246-248`) | red, RC4-1 test `:1000` | red, webkit-landscape: `:1069` from card 3's check `:1098` |
| M06 | remove the toast dismiss calls (`:237-240`) | red, RC4-1 test `:992` | red, chromium-landscape: `:1069` from `:1098`, the Element 3 save toast over the field; toast step alone green (issue 3) |

- Unit lines are in `elements.test.tsx`; E2E lines are in `e2e/b3e-elements.spec.ts`.
- The builder's four mutation rows (`docs/notes/T11a.md:54-60`) reproduce, with one difference. For M07 the builder
  saw the failure from card 1's check (`:1081`); in my run card 1's check passed and card 3's failed. The test
  catches M07 either way, but card 1's check alone may not catch it on every run.

## The builder's note: deviations and claims

- The outcome, files, commits and check results in `docs/notes/T11a.md` match what I found, apart from three claims.
  - `:12` and `:20`, and `24ac66b`'s subject: the paired `mousedown` does not keep focus (issue 2).
  - `:14`: the unit test's name promises a `pointercancel` case that it does not have (issue 1).
  - `:28`: "then dismissed to `0`" is not proven by the E2E (issue 3).
- **Dropping `trigger.focus()`** (my T10b issue 4 offered dropping it or commenting it): I agree. Focus never fell
  to `body` in F7 or FS, and M17 now fails a unit test.
- **Dropping the measured width and keeping `width={340}`** (the first option in my T10b issue 5): I agree.
  `Popover.tsx` now differs from `6091088` only by the `width` prop: `:45`, default 320 at `:151`, used at `:199`.
  The layout effect (`:178-183`) is back to `[open, isCompact, side, children]`.
- **Splitting the T10b E2E into four tests** (`:859`, `:894`, `:963`, `:999`): I agree. A failure early on no
  longer hides the later items.
- **The reload in `19e4a3f`** (`e2e/b3e-elements.spec.ts:913-916`): fine as test hygiene. It works around save
  toasts that cover card 2 at 320 pt, which predates T11a (see "Outside scope").

## Checked and fine

- **Scope:** `git diff --stat 0d364a2..HEAD` shows the five expected files.
- **Arming:**
  - It happens only when the `pointerdown` is inside the trigger's dialog (`ElementsPopover.tsx:321-323`).
  - Presses inside the menu (`:318`) or on its own "…" (`:320`) never arm.
  - At 320 pt the menu is portalled into the dialog (`:719-720`), so its own items are inside the menu check.
- **Clearing:**
  - `clear` (`:327-336`) removes all five listeners and is safe to call twice.
  - The ref check (`:333-335`) stops an old `clear` from wiping a newer arm.
  - A new arm clears any earlier one first (`:325`).
- **Side effects:**
  - A finger drag still scrolls the card list with `pointerdown` cancelled (C1, Chromium: `scrollTop` 0 to 81).
  - Only the closing `pointerdown` and its `click` are touched (F7 records; C1 step 6).
- **Issue 4:** `trigger.focus()` is gone (`acdb282`). Focus returns to "…" when it had focus (F7, 30 of 30) and to
  the previously focused control when it did not (FS). The new `defaultPrevented` assertion
  (`elements.test.tsx:1146-1150`) catches M17.
- **Issue 5:**
  - Of the 12 `<Popover` call sites, only `ElementsPopover.tsx:626` passes `width`, so every other popover keeps
    320 pt.
  - The new 507 pt unit test (`elements.test.tsx:1209-1233`) catches M02.
- **Issue 2:**
  - The E2E follows my RN5 flow: three elements, Elements opened fresh at 320×800, first card and last card.
  - It compares the field with the scroller as well as the dialog, and hit-tests the centre and both bottom corners
    (`e2e/b3e-elements.spec.ts:1026-1070`).
  - M07 turns it red on webkit-landscape.
- **Issue 6:**
  - The outside tap runs at 320, 506 and 1024 pt (`:918-922`), with a header tap at 1024 pt (`:949-956`).
  - The Escape owner's release on unmount is covered (`:1128-1133`).
  - A toast is shown before Rename… (`:1119`); the other half is issue 3.

## Unverified

- Real iPad touch and Apple Pencil. Playwright's WebKit has no pen input, so pen ran only in Chromium, through CDP
  `Input.dispatchMouseEvent` with `pointerType: 'pen'`.
- Whether iPadOS Safari sends compatibility mouse events after a cancelled touch `pointerdown` (issue 2). Whether
  VoiceOver or Switch Control send pointer events before their click (issue 4).
- Where focus lands on iPadOS after the menu closes. If a tap does not focus "…", focus returns to the control
  focused before (FS: Close at 320 pt, "Close Elements" at 1024 pt), never to `body`. If the design wants "…", pass
  the trigger to the menu as its return-focus target.
- `width={340}` matches the CSS `inline-size: min(21.25rem, calc(100vw - 2.5rem))`
  (`ElementsPopover.module.css:4`) only while 1 rem is 16 px. `src/design/global.css:13` sets `font-size: 100%`, so a
  larger default font size in the browser would make the box wider than the position maths assumes. This predates
  T11a: `width={340}` came in T10b.

## Outside scope (not counted)

- `.card:hover` (`ElementsPopover.module.css:77`) is not inside `@media (hover: hover)`. So after a touch tap the
  card keeps its lavender hover border, as Element 2 does in my touch shots. Whether iPadOS Safari keeps it too is
  **unverified**. The CSS belongs to D4c.
- At 320 pt, save toasts sit over the Sheet's lower cards, one after another, for at least 8 s each. This is why
  `19e4a3f` reloads, and why M06 fails at card 3's hit test. It predates T11a; RC4-1 dismisses those toasts only
  when a rename starts.

## Re-check 1

VERDICT: PASS

- **Reviewer:** Antigravity (Claude Opus 5.5), Orca task `task_168f6407b0ba`, 2026-12-09, 09:46 to 10:05 UTC.
- **Re-checked:** branch `Kav-1n/t11a-elements` at `a529dd1`, against my review at `6e4aca7`. Port 5948,
  `E2E_WORKERS=2`. Server load was 54 to 71 during the runs.
- **Fix commits:** the timer and the `mousedown` comment `31564d0`, unit tests X1, X2, X3 and the timer test
  `79d9558`, the 2 s bound at `e2e/b3e-elements.spec.ts:1126` `b1fa048`, and the note `a529dd1`.
- **Result:** 0 blocker, 0 major, 0 minor, 2 nits. My review's minor and its three nits are fixed. The two new nits
  are a missing test and a stale test name in the hand-off note; neither needs to hold merge train 11.
- **`npm run ci`:** not run. This was a light re-check with no queued run; train 11's full CI is the merge gate.

### The four points

1. **Timer: fixed, and it starts on the arming pointer's `pointerup`.**
   - `onPointerUp` (`src/app/editor/elements/ElementsPopover.tsx:358-362`) ignores other pointers (`:359`). It
     removes itself, and only then starts the 1 s timer (`:361`). A click that follows a touch tap is still
     swallowed. In WebKit, my review's probe F7 (kept in a `/tmp` copy only) tapped by touch
     (`page.touchscreen.tap`) with Element 1's menu open: on Element 2, on empty space and on the header, at 320 and
     1024 pt. Each of the 6 taps closed the menu and did nothing else: strokes stayed at 1, the dialog stayed open and
     focus returned to "Options for Element 1". The events were `pointerdown` (prevented), `pointerup` and `click`
     (swallowed in the capture phase), with no `mousedown` or `mouseup`. Each next tap, on the colour switch, acted.
     A 1.5 s mouse press on Element 2 (probe LP, Chromium, 320 and 1024 pt) was swallowed the same way.
   - `clear()` (`:332-346`) clears the timer and removes all six listeners, `pointerup` included. Every exit calls
     it: the swallowed click (`:356`), `pointercancel` (`:370`), the next `pointerdown` (`:365`), `keydown`
     (`:372`), a new arm (`:328`), unmount (`:306`) and the timer itself (`:361`).
   - Nothing is left when the menu closes another way. Only a `pointerdown` inside the dialog, outside the menu and
     its trigger, arms (`:321-327`). Escape, a menu item, the trigger, a tap outside the dialog, a resize and the
     Popover/Sheet switch close the menu without arming.
   - Two mutants are equivalent by reading, so I did not run them. Without `clearTimeout` in `clear`, a stale timer
     calls an old `clear`, which removes listeners that are already gone and leaves a newer arm alone (`:343`).
     Without the `pointerup` removal in `clear`, a leftover listener can only start a timer for an old `clear`.
2. **The minor: fixed.** The four new tests do what their names say, and each fails alone when its own clear goes:
   X1 at `elements.test.tsx:1236`, X2 at `:1272`, X3 at `:1304` and the timer test at `:1356`. The builder's rows in
   `docs/notes/T11a.md` reproduce. X3 also turns the issue 1 test red at `:1187`: the RC4-4 test before it unmounts
   with the suppressor armed, so the leak eats the next test's first click. That is the test-order catch from my
   review, now backed by a test of its own. The renamed test at `:1163` names only `keydown`, which is what it
   tests.
3. **The three nits: fixed.**
   - `:1126` now fails while a toast shows. With the toast dismissal removed (MB, my M06) and the issue 2 E2E cut to
     its toast step, chromium-landscape fails at `:1126` (Expected 0, Received 1, timeout 2000 ms). The same cut test
     passes at head: the rename field opened 475 ms after the toast showed, and the toast was gone 13 ms later. An
     action toast stays at least 8 s (`ACTION_TOAST_MIN_MS`, `src/ui/overlays/ToastPill.tsx:28`), so its own
     auto-dismiss cannot meet 2 s.
   - The `mousedown` attribution is right now. `docs/notes/T11a.md:12`, `:20` and `:87` and the comment at
     `ElementsPopover.tsx:347-349` credit the cancelled `pointerdown` and `ContextMenu`'s restore with keeping focus,
     and call the `mousedown` listener an unverified guard for iPadOS. That matches my records: no `mousedown`
     followed the cancelled `pointerdown` in WebKit (touch, point 1) or Chromium (mouse, LP).
   - "unverified; H1 checks it on an iPad" (`ElementsPopover.tsx:349`, worded much the same at `T11a.md:12`, `:20`
     and `:87`) is truthful about "unverified". "H1 checks it" is still a plan: H1 takes its iPad items from
     `docs/KNOWN_ISSUES.md` entries tagged `(H1)` (`docs/task-specs/H1.md:37`), and no entry names this guard yet. See
     the follow-up below.
4. **Zero-timer probe: caught.** With `CLICK_SUPPRESS_AFTER_UP_MS = 0` (P0), the timer test fails at step 1
   (`elements.test.tsx:1344`): the zero timer fires inside `advanceTimersByTime(200)`, so the click acts. The browsers
   here do not notice P0. On a P0 build (`oe=0` in the built `ElementsPopover` chunk), the issue 1 E2E (mouse) passed
   on webkit-landscape, and the clicks of all 6 F7 touch taps were still swallowed: Playwright's WebKit dispatches the
   tap's click before a zero timer can run. So the 1 s is margin for iPadOS, where the click may come later. Whether
   it comes within 1 s there is **unverified** (follow-up below). No nit: the unit test catches a zero timer.

### Light checks

All runs started with `. scripts/env.sh` and ran one at a time, under `nice -n 10` and a `timeout`. The first four
ran in this worktree, which changed no tracked file. The rest ran in a `/tmp` copy of head (`git archive`), whose
`node_modules` links to this worktree's packages but keeps its own caches.

| Check | Command | Result |
|---|---|---|
| Changed files | `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 6e4aca7 -V` | PASS: 4 files, 3 of them code; Prettier, ESLint `--cache`, `tsc` on 4 configs (36 s) |
| Unit | `npx vitest run src/app/editor/elements --maxWorkers=2` | PASS: 2 files, 25/25 (5.8 s) |
| Build | `npm run build:e2e` | PASS (5.8 s) |
| E2E | `E2E_PORT=5948 E2E_WORKERS=2 npx playwright test e2e/b3e-elements.spec.ts --project webkit-landscape --workers=2` | PASS: 10/10 (1.9 min) |
| Touch probe | F7, touch only, 320 and 1024 pt, webkit-landscape, head build in the copy | PASS: each of 6 closing taps only closed the menu; 6/6 next taps acted (26 s) |
| Slow press and toast control | LP and the cut issue 2 E2E, chromium-landscape, head build | PASS: 2/2 (37 s) |

### Mutation table

Each mutation is one literal change in the `/tmp` copy, restored from `HEAD` before the next one. Unit runs used the
25-test suite above. Each E2E run rebuilt `dist-e2e` and ran with `--grep`.

| ID | Change | Unit (25 tests) | E2E |
|---|---|---|---|
| X1 | remove the `pointercancel` listener (`ElementsPopover.tsx:370`) | red, X1 only, `:1236` | not run |
| X2 | remove the next-`pointerdown` listener (`:371`) | red, X2 only, `:1272` | not run |
| X3 | remove the unmount clear (`:306`) | red, X3 `:1304` and issue 1 `:1187` | not run |
| T4 | remove the timer in `onPointerUp` (`:361`) | red, timer test only, `:1356` | not run |
| MA | start the timer when the suppressor arms, not on `pointerup` (`:369`) | green | red, chromium-landscape: LP stamped Element 2 after a 1.5 s press at 320 and 1024 pt and closed the dialog; issue 1 E2E (`b3e-elements.spec.ts:894`) green |
| MC | remove the `pointerId` match (`:359`) | green | not run |
| P0 | `CLICK_SUPPRESS_AFTER_UP_MS = 0` (`:50`) | red, timer test step 1, `:1344` | green, webkit-landscape: issue 1 E2E (`b3e-elements.spec.ts:894`), and F7: all 6 closing taps' clicks still swallowed |
| MB | remove the toast dismiss calls (`:240-243`), my M06 | red, RC4-1 test `:992` | red, chromium-landscape, cut to the toast step: `b3e-elements.spec.ts:1126`, Received 1 after 2000 ms |

### New issues

#### N1. nit: no test pins when the timer starts

MA and MC survive all 25 unit tests, and the E2E uses quick mouse clicks, so nothing checks that the timer starts
on the arming pointer's own `pointerup`. The code is right today (point 1, LP). Under MA, a mouse press longer than
1 s on another card stamps it and closes the dialog (LP, Chromium, 320 and 1024 pt). That is the bug T11a issue 1
fixed, back for slow presses, and the issue 1 E2E stays green. One unit case would catch both mutants:

1. With Element 1's menu open, `pointerDown` on Element 2 with `pointerId: 7`, and advance 1500 ms.
2. `pointerUp` with `pointerId: 8` (a finger that was already down lifts), and advance 1050 ms.
3. `pointerUp` with `pointerId: 7`, advance 200 ms, and click Element 2. The click must be swallowed.

MA fails step 3 because its timer ran out during the press. MC fails it because pointer 8's `pointerup` started the
timer, which ran out in step 2. The timer test already passes `pointerId` to `fireEvent` (`elements.test.tsx:1338`
and `:1350`), so the case fits beside it.

#### N2. nit: `docs/notes/T11a.md:14` still quotes the old test name

`:14` quotes the unit test as "…clears on keydown/pointercancel (T11a Issue 1)". The test at
`elements.test.tsx:1163` is now "…clears on keydown (T11a Issue 1)", as the fix round section (`:84`) says, and
`pointercancel` has its own test (X1). A reader searching for the quoted name finds nothing.

### Follow-up for the coordinator (not counted)

- `ElementsPopover.tsx:349` and `docs/notes/T11a.md:12`, `:20` and `:87` say H1 checks the `mousedown` guard on an
  iPad. To make that hold, add a `docs/KNOWN_ISSUES.md` entry tagged `(H1)` when the B3e entry at
  `docs/KNOWN_ISSUES.md:689` is closed. It should ask whether, on iPadOS Safari and the installed PWA, a touch or
  Pencil tap that closes a card menu sends a compatibility `mousedown`, and whether its `click` arrives within 1 s of
  `pointerup`. On the P0 build, Playwright's WebKit swallowed every touch tap's click even with a 0 ms timer, so my
  runs do not show how much of the 1 s margin iPadOS needs.

### Unverified

- Real iPad touch and Apple Pencil, including the event order and timing above. Playwright's WebKit on Linux has
  touch but no pen.
- Whether iPadOS Safari sends a click at all after a long touch press. If it does, LP's result applies to touch too.
- A press whose `pointerup` and `pointercancel` both never arrive still leaves the suppressor armed until the next
  click, `pointerdown` or `keydown`, as before the fix. I know of no real input that does this.
