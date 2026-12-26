# FOCUS-CLEAR: a control focused with Tab is not left under the bars

Date: 2026-12-25. Branch `Kav-1n/focus-clear` from `87cd1436`.

## Cause

The camera's focus reveal (`src/engine/core/engine.ts`, `revealFocused`) moves the page only when the focused control is
wholly outside the canvas box. The toolbar, page number and banners lie over that box, so a control under one of them
counted as shown.

## Fix

As of fix 1 (below).

- `src/engine/core/clearOfBars.ts`: walks the DOM outside the canvas box once and takes the outermost elements that
  take pointer events and lie over it (one hit test each to see that they are on top, at most 200). The engine needs no
  list of bars. The pan is worked out from those rectangles: the smallest move up or down (up first) that puts the
  control, with 6 px round it for the focus ring, clear of all of them. Where the end of the note stops every such pan
  short, the one that leaves the control least covered is kept; if none covers it less, the page stays.
- What is placed from the page's content is marked `data-nen-follows-page` and does not count, since it moves with the
  page: the text format bar (not when docked over the on-screen keyboard), the selection bar, the transform overlay and
  the crop controls. The link chip is placed once where the link was tapped and does not follow, so it counts.
- `engine.ts`: runs after the existing reveal, only for focus moved by Tab or Shift+Tab, and never while a Pencil or
  mouse contact holds the page (`camera.held()`, new). A Tab whose keyup is lost is forgotten on the next key, a pointer
  contact, the window's blur or a change of visibility.
- Unchanged: touch, Pencil, pinch, glide, jump to fit, focus given by the app, and the look.

## Limits

- Only Tab and Shift+Tab. A bar that appears or grows afterwards, a rotation or resize, and VoiceOver or Switch Control
  without a Tab key can still leave a control covered.
- In Chromium, Shift+Tab back into a text box is checked only sometimes: the box can take focus a frame after the key,
  so it counts as given back by the app and the page stays, as before this change. It depends on timing (it moved in 19
  of 24 rounds of the check's probe).
- Where no place within reach is clear (a control taller than the space between the bars, or at the end of the note)
  the control stays covered, wholly or in part.
- A new floating element that follows the page must carry `data-nen-follows-page`, or the page is moved to get out from
  under it.
- The pan is vertical only, and happens at once, as the existing reveal does. During a glide it stops the glide, as the
  existing reveal does for a control off screen; so does a pan that is tried and taken back.
- A finger drag does not count as holding the page: Tab during one can move it.
- The existing reveal of an off-screen control is as before, also during a Pencil contact.
- Not tried on an iPad. All input in the tests is synthetic.

## Tests

- `e2e/focus-clear.spec.ts` (43 tests): 320 × 800, 320 pt with 200 % text, iPad portrait and landscape; both end-card
  buttons and a link on the last page; Tab and Shift+Tab; under the page number, the toolbar and a banner (the banner
  and the link are placed by the test). Three guards: an uncovered control does not move the page; `focus()` without Tab
  does not; Tab while the mouse holds the page does not. The wheel moves the page before each key press, so no covered
  position is waited for.
- On `87cd1436` engine sources, chromium-landscape and webkit-landscape: 80 failed, all at "under no bar"; the 6 guard
  runs passed.
- Unit: `clearOfBars.test.ts` (7), `camera.test.ts` (`held`).

## Checks

| Check | Result |
|---|---|
| format:check, typecheck, lint | pass |
| Unit (all, `--maxWorkers=2`) | 446 files passed, 1 skipped; 5,959 passed, 2 expected failures, 3 skipped |
| build, check:bundle, check:deps | pass; library entry 196.0 of 200 KB, editor 233.2 of 250 KB, precache 10.15 of 12 MB |
| focus-clear, editor-camera, gestures-touch, type-scroll, pen-stop, b4-pages, gestures-keyboard, q2-a11y-audit, u1-a11y-and-shell, v1-visual-baselines, all their projects | 481 tests: 438 passed, 39 skipped, **4 failed** (below). No baseline changed |
| 10 repeats of focus-clear, chromium-landscape | 430 passed |
| 10 repeats of focus-clear, webkit-landscape (two turns of 5) | 430 passed (215 + 215) |

The 481 ran in two turns: the first reached its 40-minute limit after 466 (`specs.log`), and the other 15 ran in the
next (`rest.log`, all passed). The limit left this worktree's preview server on port 5665; it was stopped by PID after
checking its working directory.

The 4 failures (followed up below):

- `type-scroll.spec.ts:569` on chromium-landscape, webkit-landscape and webkit-portrait. **It fails the same way on
  `87cd1436`** (`fails-base.log`). It expects the page jump still to be moving after the pen is down; by reading,
  PEN-STOP (which did not run this spec) now stops it. Not changed here; the test needs updating before a full CI run.
- `q2-a11y-audit.spec.ts:754`, webkit-landscape, once in the long run. It passed on the rerun on this branch and on the
  base (`fails-fix.log`, `fails-base.log`). Its error text was lost when the run was cut off.

## Follow-up: the two failures (same day)

No app code changed.

### `type-scroll.spec.ts`: stale since PEN-STOP, fixed in the test

- Cause confirmed: "ink begun during a page jump" passes on `b580fb64` and fails on `00c40473`, 3 projects each
  (`cause-*.log`).
- `scrollMidJump` now reports that the jump was running before the pen landed and that the page did not move between
  pen-down and the scroll. The ink check under the pen is unchanged. The glide test beside it gets the same standstill
  check, and its comment no longer says the pen does not stop a glide.
- On `b580fb64` app code the 6 runs of those two tests fail at the standstill check (`ts-old.log`); here they pass.
- 10 repeats of the whole spec on its 3 projects: 720 passed (chromium-landscape in one turn; each WebKit project as
  two turns of 5, `rep-ts-*.log`). A first WebKit turn of 10 reached the 13-minute limit with no failure
  (`rep-ts-webkit-landscape.log`).
- Other specs with a stroke near a jump or wheel move that neither task had run: `b13/onboarding`, `b3e-elements`,
  `editor-core`, `gestures-hud`, `hf4d-pen-window`: 96 passed, 1 skipped, 1 failed (below). No other outdated
  expectation found.

### `q2-a11y-audit.spec.ts:754`: cause unknown

| App code, webkit-landscape | 1 worker | 2 workers (two copies at once) |
|---|---|---|
| this branch (`98418ec1`) | 0 of 20 failed | 0 of 20 failed |
| `87cd1436` | 0 of 20 failed | 0 of 20 failed |

The test presses no key, and the new code runs only for focus moved by Tab, so it cannot have run in it. The one
failure came after 6.4 s (a pass takes about 10 to 16 s); its error text was lost when that run was cut off.

### `b13/onboarding.spec.ts:490`: cause unknown

In the five-spec run the keyboard-only test failed once on webkit-landscape at its last step: no welcome overlay after
"Reopen Welcome" (`others.log`). It then passed 5 of 5 on this branch and 5 of 5 on `87cd1436` (`onb-*.log`). It
presses no Tab, so the new code did not run in it either.

## Fix 1 (after the review, `docs/notes/FOCUS-CLEAR-review.md`)

Branch `Kav-1n/focus-clear-fix1` from `4b7b9ce3`.

- **Finding 1** (format bar counted as a bar): marked as following the page. Shift+Tab from it into a text box near the
  top now makes one small move (under 40 px) for 2 and 11 lines.
- **Finding 2** (unbounded search): replaced, as above. The whole focus settle callback, 1180 × 820, p95 / max in ms
  (`timing.log`, probe `zz-timing.spec.ts.txt`; one worker, 40 Tabs per link, 8 to 25 per text box), 4 hit tests
  per Tab in every case:

  | Case | webkit p95 / max | chromium p95 / max | Before (review, frame times) |
  |---|---|---|---|
  | link 900 × 660 (moved) | 2 / 3 | 1.1 / 1.6 | 1,908 and 893 |
  | link 900 × 700 (no place) | 1 / 3 | 0.9 / 2.2 | 1,167 and 428 |
  | link 240 × 44 (moved) | 2 / 3 | 0.6 / 0.8 | 116 and 31 |
  | text box, 2 lines | 1 / 2 | 1.0 / 1.0 | 115 (webkit) |
  | text box, 11 lines | 1 / 2 | 0.9 / 0.9 | 1,081 (webkit) |

  WebKit's clock steps by 1 ms. In Chromium the text box rows are from the Tab to the format bar (15 and 8 samples),
  since Shift+Tab into the box is not checked there.
- **Finding 3** (top of the note): a pan stopped short is kept when the control is then less covered.
- **Finding 4** (lost keyup): cleared as above.
- **Finding 5 and the nits**: notes only, in Limits above.

### Fix 1 checks

| Check | Result |
|---|---|
| New tests (format bar with a real text box, selection bar, hit test cap, lost keyup, top of page 1) on fix 1 | chromium-landscape and webkit-landscape: 16 passed, 2 skipped (format bar is WebKit only) |
| The same on `46881612` app code | all 16 failed |
| 10 repeats of `focus-clear.spec.ts`, old and new tests | chromium-landscape 500 passed, 10 skipped; webkit-landscape 520 passed; 0 failed |
| format:check, typecheck, lint | pass |
| Unit (all, `--maxWorkers=2`) | 446 files passed, 1 skipped; 5,962 passed, 2 expected failures, 3 skipped |
| build, check:bundle, check:deps | pass; library entry 196.0 of 200 KB, editor 233.5 of 250 KB, precache 10.15 of 12 MB |
| editor-camera, gestures-touch, gestures-keyboard, pen-stop, type-scroll, b4-pages, q2-a11y-audit, u1-a11y-and-shell, b5-text, c2b-text-canvas, visual baselines, on their projects; focus-clear on webkit-portrait | 425 passed, 43 skipped, 0 failed; no baseline changed |

Each heavy turn was under 15 minutes. Two background shells reached their 2-hour limit while waiting in the shared
queue; only turns that had not started were queued again. Logs: `.shots/focus-clear-fix1/`.

## Also in this branch

`docs/KNOWN_ISSUES.md` (entry moved to Resolved; PEN-STOP review findings, the 50 ms preview budget, TRAIN-15 check
finding 5, the two unexplained failures) and the iPad list in `docs/notes/TRAIN-15.md` (check findings 2 to 4).

## Logs

`.shots/focus-clear/` (ignored by git): run scripts, logs and JSON reports, to keep until another worker has checked
them. `.shots/pull-add/` and `.shots/pen-stop/` are untouched.
