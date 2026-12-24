# PULL-ADD-PAGE review (`f4aded21..1f601228`)

Date: 2026-12-24. Branch `Kav-1n/pull-add-review`, from `1f601228`. No app code changed.

## Verdict: FIX NEEDED

The wiring is sound: same action as the button, one undo step, and every interruption I tried clears the sign and adds
nothing. The gesture rule is too loose: ordinary quick swipes at the end of a note add pages.

## Findings

### 1. High: a normal quick swipe at the end adds a page, and repeated swipes add several
`src/engine/gestures/pull.ts:15-16,52-56`. The flick guard only refuses more than 100 pt in the last 100 ms (above
about 1 pt/ms). Measured in the real app, same result on `chromium-landscape` and `webkit-portrait`, starting at the
scroll limit:

| Gesture | Pages added |
|---|---|
| 150 pt in 160 ms, lift at speed | 1 |
| 250 pt in 260 ms, lift at speed | 1 |
| **4 swipes of 220 pt in 230 ms, one after another** | **4** |
| 300 pt at 2 pt/ms, still for 70 ms, lift | 1 |
| 300 pt in 100 ms (hard fling) | 0 |

In the unit probe the 2 pt/ms flick is refused with a 50 ms rest and adds with 60 ms. Brief rule 1 asks for a
deliberate pull only, and the author's note says a habitual fast swipe at the bottom must not add pages.

Suggested fix: add only after the sign has shown "Release to add page" for a short dwell (for example 150 to 250 ms)
with the finger nearly still, or lower the travel limit a lot. Test with the swipes in the table. A scroll that starts
above the limit (room about 35 % of the screen) is harder to trigger: up to 250 pt added nothing, 400 pt in 420 ms added.

### 2. Medium: a mostly sideways pan adds a page
`src/engine/gestures/recognizer.ts:328-332` and `pull.ts:37-41` use only `dy`; sideways travel is ignored. Zoomed in,
with the end in view, a pan of 80 % of the screen width sideways and 150 pt up added a page (all sizes, both projects).
This is the natural move to reach the other side of the page while writing near the bottom. Suggested fix: drop the pull
unless vertical travel is clearly the larger.

### 3. Medium (reduced motion only): pulling back does not always cancel
With reduced motion `dragBy` hard-clamps the camera (`src/engine/camera/camera.ts`, `if (reduced) clampPrecise()`),
while the pull keeps counting finger travel past the limit. Camera model plus pull rule: finger 400 pt up, then 220 pt
back down. The view ends 220 pt above the end of the note, the sign still says Release, and the lift adds. Without
reduced motion the view stays past the end, so sign and view agree. Suggested fix: under reduced motion, cancel on a
pull-back from the farthest point (or cap the counted travel).

### 4. Medium (tests): the "end already in view" rule has no test
I removed `|| (end - py) * zoom > vp.height + 0.5` at `camera.ts:285`. All 340 gesture and camera unit tests (2
skipped) and all 9 `pull-add-page` tests (`chromium-landscape`) still passed. Without the guard, one slow long scroll from
above the end can add a page. Add a `roomBelow()` unit test and a browser test with a slow long scroll from above.

### 5. Low (tests): a system cancel during a two-finger pan has no test
Changing `!cancel && liftPull(x, t)` to `liftPull(x, t)` (`recognizer.ts:960`) leaves every unit test green. The
behaviour itself is right (browser probe: 0 pages).

## Guard mutations (each restored)

| Guard removed | Caught by |
|---|---|
| Flick guard | 2 unit tests |
| Pull-back (travel made monotonic) | 2 unit tests |
| Zoom drops the pull (pinch) | 1 unit test |
| Text box, presentation, read-only (`index.ts`) | 1 unit test each |
| Bottom in view (`camera.ts`) | **nothing** (finding 4) |
| Two-finger system cancel | **nothing** (finding 5) |

## The brief's points

1. **By accident:** findings 1 to 3. Nothing added for: hard fling, blur, app hidden, leaving the note mid-pull, Pencil
   hover or stroke during a two-finger pan, two fingers system-cancelled (browser probe); Pencil pull, wide palm, pinch,
   text editing, presentation (the branch's e2e); third finger (unit). A slow drag starting on **Add new page** adds
   one page, which is the intended pull. A two-finger lift adds one. "Pull while a page is still being added" was not
   tested; by code each extra page needs another full drag and lift.
2. **On purpose:** yes. A slow 150 pt pull from the end added one page in every case: landscape (820 high), portrait
   (1180 high, note shorter than the screen), 375 and 320 pt wide, at fit and zoomed in. The distance is in screen
   points, so zoom does not change it. My zoom-out steps did not give a clean low-zoom case on the narrow widths. Two
   fingers in Draw mode is covered by the branch's e2e.
3. **Normal scroll, glide, rubber band, pinch:** the diff only reads the pan effects; camera effects change only on a
   lift that adds (glide replaced by spring back). `minimalPanPinch` and jump to fit are untouched.
4. **Same action:** `page.insertAfter` with the last page's id, as the button; e2e shows one undo step and the view on
   the new page. Read-only, presentation and text editing are guarded and tested.
5. **Sign:** end room is read once per gesture; the sign re-renders only per 5 % step; it is absolutely positioned (no
   card shift), `aria-hidden`, with no animation. Cleared on every end I tried.
6. **Tests:** on `f4aded21` sources the new spec gives 4 failed, 5 passed, as the author says. Gaps: findings 4 and 5;
   no test for medium-speed swipes or sideways pans.

## Checks at `1f601228`

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests (`--maxWorkers=2`) | 445 files passed, 1 skipped; 5948 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass; editor 233.2 of 250 KB, library entry 195.9 of 200 KB |
| `pull-add-page`, `gestures-touch`, `hf7-add-page-card`, `b4-pages`, `editor-camera` on `chromium-landscape`, `webkit-landscape`, `webkit-portrait` | 130 passed, 26 skipped by project guards |
| Visual baselines (`e2e:baselines`) | 19 passed, 15 skipped; none changed |

The last browser turn built `f4aded21` sources into `dist-e2e` (sources restored afterwards). Rebuild with
`npm run build:e2e` before reusing that folder; Playwright does not rebuild it.

Not done: I did not look at the pictures of the sign, and did not check the sign's placement when zoomed far in or out.

## What only a real iPad can show

- Real swipe speeds against whatever rule replaces finding 1.
- Two fingers in Draw mode: one zoom step drops the pull for the rest of the gesture, and real fingers drift apart by
  more than the 8 pt pinch slop easily. The scripted fingers keep an exact distance, so this may be hard on a device.
- Real Safari event rate, fingertip contact sizes, and a resting palm with the Pencil near the end of a note.
- How the rubber band and sign feel together, and Split View or Stage Manager heights.
