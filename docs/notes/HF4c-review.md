# HF4c review — finger gestures and palm rejection inside real notes (hotfix review)

Date: 2026-12-09 (UTC). Reviewer: Opus (review only, no product code changed). Branch `Kav-1n/ipad-hotfix-4c-review`
(own copy of `Kav-1n/ipad-hotfix-4c`), range `bd8e848..349c3fa`: `b72bfd0` rank 2, `4464462` rank 5, `441543a`
rank 3, `2aa1f7f` rank 4, `f498db4` + `902ea86` rank 6, `5286c60` E2E, `349c3fa` note. Extended to `9236e97` (section
"Delta 349c3fa..9236e97"): `323d655` note, `e09e100` HF4b fix-round merge, `b42c6ef` event-clock fix, `9236e97` note.
Port 5899. Builder brief `/tmp/coordmsg/train12/brief-HF4c.md`, go-ahead
`/tmp/coordmsg/train12/reply-HF4c-findings.md`, builder note `docs/notes/HF4c.md`. Re-checked on 2026-12-10 at
`e66ba015` (section "Re-check (9236e97..e66ba015)").

## Verdict

**Re-check at `e66ba015`: PASS: 0 blockers, 0 majors, 1 minor, 6 nits** (section "Re-check
(9236e97..e66ba015)"). The rest of this section is the verdict at `9236e97`.

**FIX NEEDED: 1 blocker, 3 majors, 6 minors, 4 nits** (the whole branch at `9236e97`).

The five causes are well aimed, the commits are in scope, the new tests fail on `bd8e848` and pass at `349c3fa`, and
every merge-tree is clean. The delta adds no blocker or major. The HF4b merge `e09e100` is clean and keeps HF4b's
fixes, and `b42c6ef` fixes the clock mixes its two tests cover (both fail first at `e09e100`). The delta adds two
minors and a nit (findings 11 to 13): one early event timestamp can hold the new event clock ahead and break timed
gestures, the router half of the clock fix has no test, and the 10× loop contradicts ticket 172's stated cause. Four
things stop the release (finding 14 came with the 10× loop, after the first verdict):

- **Blocker (rank 2, `b72bfd0`):** the router's stale-pen expiry cuts ink. A Pencil pressed and still for 2 s, then
  any touch, even a palm the shield rejects, ends the stroke. Everything the Pencil draws after that is dropped, and the
  resting hand then scrolls the page or draws while the Pencil is on the glass. `bd8e848` kept every point. Kavin's
  answer 1 says the lost lift is not his failure anyway. It also makes the `src/engine` gate fail at random, in about
  1 run in 20 (finding 1). Drop `b72bfd0` from the second hotfix release.
- **Major (rank 4, `2aa1f7f`):** a text-box touch whose lift misses the viewport leaves a ghost finger. The next touch
  promotes it, and from then on one-finger scroll, two-finger taps and caret taps in the box fail until the app is
  switched. The fix is a few lines.
- **Major (rank 3, `441543a`):** the 75 ms size-reject cancel loses pinches next to a palm that lands within 75 ms. In
  one timing it turns a pinch into a one-finger scroll, or a stray stroke in Draw mode, which is the inversion rank 3
  is meant to stop. Fix it as below or drop `441543a`.
- **Major (rank 6, `f498db4`, `902ea86`):** the rank 6 E2E (`hf4c-notes-gestures.spec.ts:549`) passed only 6 of 10
  at `9236e97` (ticket 186) and fails at `:611` as in ticket 172, so `b42c6ef` did not fix it and the gate will fail
  at random. The tap holds only while the shield's grazing timer runs before the router's deferred `tap1` tick: on
  the engine rig, a release that runs after the tick (the grazing timer 2 ms late) splits the tap into `tap1` twice
  (finding 14). Make `fireTap` wait for the held touch whatever the timer order (sketch tested) and make the E2E
  deterministic, or quarantine it before the gate.

Rank 5 can ship; it has a minor trade-off (finding 6). Rank 6 needs finding 14's fix first, and finding 5's one
condition can come with it. `e09e100` and `b42c6ef` can ship too; findings 11 and 12 are small follow-ups (a bounded
re-anchor of the event clock and two tests), best done before release 2.

## Findings

Line numbers in findings 1 to 10 are at `349c3fa`. Findings 11 to 14 and the sections from "Delta" on use `9236e97`.

### 1. BLOCKER: a still Pencil loses the rest of its stroke when any touch lands after 2 s (rank 2, `b72bfd0`)

- **Where:** `src/engine/input/router.ts:199-201` (`PEN_STALE_MS = 2000`), `:430-450` (`expireStalePens` ends every pen
  contact: `endPointer`, `release`, `noteEnd`, `onPointerUp`), called on every down: `:848` (`handle`), `:640` (pen),
  `:655` (touch). After expiry the still-pressed Pencil has no contact, so its moves are `hover` (`:1113-1115`) and its
  `pointerup` finds nothing. The expiry runs before the shield (`:848`), so even a palm the shield rejects triggers it.
- **Evidence (probes on the real engine rig from `shieldEngine.test.ts`: router, shield, recogniser, fixture pen; one
  stroke of 15 samples, 4 before a still pause and 11 after; finger 30 pt, palm 104.2 pt):**

  | Probe | `bd8e848` | `349c3fa` |
  |---|---|---|
  | P1: pen still 2600 ms, a finger lands and rests (Draw), the pen moves on | 1 stroke, 15 points | pen stroke cut at 4 points (11 lost), plus a finger dot |
  | P1b: same, the finger slides (Scroll) | 15 points, page still | pen 4 points; page scrolls 115.8 pt |
  | P1b2: same, the finger slides and lifts (Draw), then the pen moves on | 15 points | pen 4 points plus a 12-point finger stroke |
  | P1d: same, but a 104.2 pt palm lands (size-rejected) | 15 points | pen 4 points: the rejected palm still cuts it |
  | P1c: pen still 2600 ms, no touch | 15 points | 15 points |
  | P1e: pen still 1500 ms, a finger lands | 15 points | 15 points |
  | P5: palm rests and slides while the pen writes | 32 points, palm ignored | same |

- **Real Pencil held still:** Pointer Events require `pointermove` when pressure or tilt changes [1], and UIKit calls
  `touchesMoved` when a touch's location or force changes [2]. A Pencil held without any change sends nothing. Whether
  WebKit on iPadOS 26 sends a force-only `pointermove`, and how long a pressed, still Pencil stays silent, are
  **(unverified)**. Likely real cases: a writer pausing mid-word with the tip down, and HF3's draw-and-hold, which
  snaps on a clock timer while the pen is still (`src/engine/tools/drawHold.ts:436-442`) and then lets the writer
  hold to adjust. `shield.ts:153-157` relies on "the router's own pen-down lockout still guards the rare still pen";
  `b72bfd0` removes that guard.
- **Why the tests pass:** the unit test (shieldEngine "HF4c: stale pen timeout in router (Rank 2)") and the E2E
  (`e2e/hf4c-notes-gestures.spec.ts:96-195`) count strokes and check zoom; neither moves the pen after the expiry or
  counts points.
- **The gate fails at random too:** the fast-check invariant property
  (`src/engine/palm/routerInvariants.test.ts:898-915`, 300 runs, random seed) failed in one of two trio runs at
  `9236e97` (1 failed | 493 passed). A 10,000-run search
  failed after 8,036 cases (seed `1791488126`): a pen down at 0 ms, a finger at 507 ms with moves, then a second finger
  exactly 2,000 ms after the pen's down with no pen event between, and "tool 99 was committed while its contact was
  still down". The seed fails at `349c3fa` and `9236e97`. It holds at `bd8e848` (the replay there trips only the
  coverage check at `:914`, which one replayed case cannot meet) and with `PEN_STALE_MS` set to 1e9. About 1 run of
  the file in 20 fails (2 failures in about 11,600 cases), so the `src/engine` gate stays flaky until `b72bfd0` goes.
- **Fix:** drop `b72bfd0` for release 2. Its revert conflicts only in `shieldEngine.test.ts`: delete the rank 2
  describe and the E2E test at `:96-195`. A later fix should end a stale pen only on a new **pen** down (iPad has one
  Pencil, so a new pen down proves the old one lifted), never on a touch down. It may also let the lockout lapse after
  2 s without ending the stroke, so later moves still extend it. Tests must count points: still for 2.6 s, a palm
  lands, the pen moves on, and all 15 points are kept with no scroll.

### 2. MAJOR: a text-box touch whose lift misses the viewport leaves a ghost finger (rank 4, `2aa1f7f`)

- **Where:** `router.ts:1015` (`editableTouches`), `:1055` (any entry makes the next touch non-editable), `:1065-1071`
  (every entry is promoted into the router), `:1122-1138` (entries are removed only by the viewport's `pointerup` and
  `pointercancel`, or by a new down that reuses the pointer id, `:1049`; WebKit gives each new touch a new id
  **(unverified)**), `:1140-1164` (the window fallback serves `contacts` only, never editable ids). `endAll`
  (`:1427-1432`, blur and hidden page) is the only other cleanup.
- **Precondition:** the router's own comment (`:1140-1144`, B1b-fix ruling 7.1) says a touch's move, up or cancel
  can land outside the viewport, over EditorChrome. That is why the window fallback exists. It also applies to a
  finger that starts in a focused text box (a selection drag that ends over the toolbar, for example). Whether WebKit
  does this for a touch that started in a `contenteditable` is **(unverified)** on a device.
- **Evidence (probes, `pointerup` dispatched on an element outside `.viewport`):**

  | Probe | `bd8e848` | `349c3fa` |
  |---|---|---|
  | Router rig: then a 1-finger tap in the focused box | native, 0 tokens | routed with the ghost: 2 tokens, 1 left forever |
  | Engine (Scroll): then a 1-finger drag on the page | `scroll1`, `drag1`, page moves 94.3 pt | no scroll (`pinchFit` with the ghost) |
  | Engine (Scroll): then a 2-finger tap | `undo2` | nothing |
  | Same, with the lift inside the viewport | as base | as base (no ghost) |

- **Why major:** these are the symptoms Kavin reports (scroll, pinch and taps fail in a note), and they last until a
  blur or hidden page. Caret taps in the box stop being native. The ghost also keeps a scheduler contact token, so
  background lanes (tile re-render, `lastView` save) stay paused (`docs/notes/HF4c.md:114`).
- **Fix:** remove an editable id from `editableIds` and `editableTouches` on its `pointerup` or `pointercancel` wherever
  it lands. Keep the window capture listeners attached while `editableTouches.size > 0` (`syncWindowListeners`) and
  clear editable ids there before the `contacts.has` check. Test: an editable touch lifts outside the viewport, then a
  tap and a drag behave as on base, with 0 live tokens.

### 3. MAJOR: the 75 ms size-reject cancel loses pinches and adds a new inversion (rank 3, `441543a`)

- **Where:** `src/engine/palm/shield.ts:390-419` (a down-time size reject cancels every touch when the oldest started
  ≤ 75 ms earlier, live ones included), `:420-423` (a touch landing within 75 ms of the last size reject, while any palm
  is down, is dropped with no palm event).
- **Evidence (engine probes; palm 104.2 pt, fingers 30 pt, pinch spread 120 → 300 px):**

  | Probe | `bd8e848` | `349c3fa` |
  |---|---|---|
  | P2: palm at 0 ms, pinch fingers at 40 and 100 ms (Scroll) | pinch, zoom 0.933 → 1.614 | finger 1 dropped, finger 2 alone: `scroll1`, `drag1`, page moves 75 pt |
  | P2, Draw mode | pinch, zoom 0.933 → 1.72 | a 10-point stray stroke, no zoom |
  | P2b: palm at 0, fingers at 30 and 35 | zoom 2.021 | no zoom |
  | P2c: pinch fingers at 0 and 20, palm lands at 50 | zoom 2.021 | no zoom (live pinch cancelled) |

  The builder's guards hold: a palm resting more than 75 ms before a pinch, or landing more than 75 ms into a pan, never
  cancels it.
- **Can a real pinch be lost next to a resting palm, and how often?** Yes, when the palm lands within 75 ms of the first
  finger, before or after it: a hand that comes down to pinch heel-first. A palm that was already resting is safe. The
  frequency is **(unverified)**; there is no device trace yet. P2 is the worst case. The suppression ends at 75 ms but
  the pinch's second finger lands later, so a pinch becomes a one-finger scroll, or ink in Draw mode. HF4b zoomed.
- **Fix:** cancel only `held` touches (still in the grazing buffer), not `live` ones, so a running pinch survives (P2c).
  Make the trailing window chain: a suppressed touch extends it to its own down + 75 ms, so P2's finger 2 is
  suppressed too, not scrolled. Report suppressed touches through `deps.onPalm` (finding 9). Add P2, P2b and P2c as
  tests.

### 4. MINOR: a still finger promoted out of a text box keeps its old time and draws in Draw mode (rank 4, `2aa1f7f`)

- **Where:** `router.ts:1061` (down stored), `:1100-1108` (each move updates `x`, `y`, `t`), `:1069-1070` (promoted with
  the stored `t` and the down's `samples`). Draw-mode handover is 250 ms (`src/engine/input/config.ts:35`, ADR-0006 §2).
- **Evidence (DOM-path probe: a focused `contenteditable` in `.text-layer` inside `.viewport`, real router listeners;
  finger 1 in the box, finger 2 at +gap, both spread 96 px; "drift" = one move 10 ms before finger 2):** Scroll mode
  zooms in 6 of 6 cases (gap 30, 120, 600; drift 0, 30). Draw mode zooms in 5 of 6. With finger 1 still for 600 ms it
  draws a 10-point stroke and does not zoom, because its promoted down is 600 ms old, past the handover. On the canvas
  without a box, the same input gives the same stroke, so promotion treats a finger that rested in the text box like
  one that has been drawing since its down. `bd8e848` does nothing in all 12 cases (both fingers native).
- **Test gap:** mutant m7 (promote at the down point) survives units and E2E. The builder's anchor check (`zoomAt` x ≈
  170) holds either way, because the first move puts the fingers at 115 and 225. The E2E pinch has no pre-move.
- **Native caret, selection and text menu during the pinch:** the E2E checks `getSelection()` after synthetic
  `PointerEvent`s, which never drive WebKit's native text interaction, so this is **(unverified)** until Kavin retests.
- **Fix:** promote with the second touch's event time (`t: e.timeStamp`) and samples at the latest position. Tests: a
  still finger 1 for 600 ms in Draw mode pinches with no stroke; a pre-moved finger 1 checks the zoom factor (final
  spread / spread at promotion), which catches m7.

### 5. MINOR: the tap deferral can drop a real one-finger tap and delays some taps (rank 6, `f498db4`, `902ea86`)

- **Where:** `src/engine/gestures/recognizer.ts:341-347` (`fireTap` defers to `heldUntil + 1`), `:491-516` (finger 2
  joins only if its down is at or before finger 1's lift), `:775-781` (`onLift` uses `heldUntil + 1`),
  `shield.ts:571-582` (`heldDeadlineWithin`).
- **Checks:** no double fire: a joined finger 2 makes the sequence `multi`, so `tap1` never fires next to `undo2`.
  No late `tap1` after another gesture: a new sequence clears the pending tap. That also causes the lost tap below.
- **Measured delay (engine probes, finger 1 down 0, up 40):** a lone tap fires at 75 ms on base and head, so 0 ms is
  added. With a second touch at 60 ms that is held and then rejected at 70, head fires at 111 ms (+36 ms). The bound is
  `heldUntil + 1` ≤ down + 75 + `grazingMs` + 1, which is +51 ms at the 50 ms default and +121 ms at the 120 ms maximum.
  ADR-0006 §3 says "No delay beyond the 75 ms arrival window" (check 8).
- **Lost tap (P3b):** finger 1 taps 0–40 ms, and a small second touch lands at 60 ms and rests until 300 ms. Base fires
  finger 1's `tap1` at 75 ms and the second touch's at 300. Head defers finger 1's to 111 ms. The second touch then
  starts a sequence that cannot join (60 > lift 40) and clears it, so finger 1's tap (select or insert text) is lost.
- **Test gaps:** m9a (`heldUntil`, no `+ 1`) survives (near-equivalent: `at <= heldUntil` defers again). m9c (window
  unbounded) survives units and E2E. m9b (`onLift` ignores `heldUntil`) is caught only by a random property test.
  m9d (`heldUntil + 500`) survives the units too (E2E not run), so no test bounds how long a tap waits.
- **Fix:** defer only for held touches that landed before finger 1's lift, since only those can join:
  `heldDeadlineWithin(tap.downT, Math.min(75, tap.liftT - tap.downT))` (same in `onLift`). That removes the lost tap and
  the +36 ms case. Add deterministic tests for P3b, for a held touch at 76 ms (catches m9c) and for a tap that fires at
  111 ms after a held then rejected touch (catches m9d).

### 6. MINOR: a partial system cancel loses a pinch held with a third contact (rank 5, `4464462`)

- **Where:** `shield.ts:477-502`.
- **Checks:** it never discards a finger that drives a live gesture. Only members of the cancelled touch's held group
  are dropped, and the router's `discardHeld` does nothing unless the route is `held` (`router.ts:1394-1401`). It never
  lets a palm through, because the group is discarded, not released.
- **Evidence (P4):** pinch fingers at 0 and 5 ms, and a third contact held and then cancelled at 30 ms. Base zooms
  0.933 → 2.332; head does not zoom, and fingers 1 and 2 are dead for the rest of their contact (route `ignored`).
- **Fix (or accept with a note):** discard the group only while its members are stationary (where a smaller tap could
  fire); survivors that later move past slop start a new gesture. Add P4 as a test.

### 7. MINOR: the E2E proofs are synthetic, miss two surfaces, and one is timing-sensitive (`5286c60`, `902ea86`)

- All four tests run in a real note (`openEditor`, ink, text box), but the input is synthetic `PointerEvent`
  dispatch (`e2e/support/fingers.ts:516-698`), with no touch events and no native text behaviour. There is no image or
  page-gap case (check 5).
- The rank 6 test (`:549-613`) staggers real `setTimeout` waits (60, 25, 40 ms) against timers on the handling clock
  (`shield.ts:253`, `router.ts:1280`). Under a server load of 39 it failed once ("Expected: 0, Received: 1" strokes,
  `:611`) in the m7 run, a mutant that cannot reach this test's path. It passed in the other five runs.
- The builder's queued gate (ticket 172, run on `323d655`) failed the same test the same way on chromium-landscape
  (`:611`, "Expected: 0, Received: 1"); webkit passed. The note blames clock mixing, but the harness can only stamp
  events behind `performance.now()`, by the lateness of these waits, so timer lateness under load is as likely (delta
  check 2). The 10× loop at `9236e97` failed 4 of 10 (ticket 186); finding 14 rates this major.
- Rank 2 counts strokes, not points (finding 1). Rank 4 has no pre-move, and its selection check cannot see native
  behaviour (finding 4).
- **Fix:** make the rank 6 E2E deterministic (finding 14). Count points in rank 2 if it returns. Pre-move finger 1 in
  rank 4. Add an image and a page-gap pinch.

### 8. NIT: dropping one cause needs test edits; `902ea86` mixes causes

- `902ea86` carries rank 6's `+ 1` bound together with lint and format edits to the E2E spec, `router.test.ts`,
  `shieldEngine.test.ts` and `shield.ts`. Reverting `b72bfd0`, `4464462` or `441543a` alone conflicts in
  `shieldEngine.test.ts`, and `2aa1f7f` in `router.test.ts`. Resolve each by deleting that cause's describe block.
  The E2E spec bundles all ranks: the rank 3 and 5 test (`:197-456`) is shared. Source files revert cleanly.

### 9. NIT: suppressed and cancelled touches leave no palm event

- `shield.ts:420-423` returns `'reject'` without `reject(id, …)`, so `deps.onPalm` never fires. The touches cancelled at
  `:400-411` are not reported either. The Test Pad, the HUD and the trace export (HF6) cannot show why a finger did
  nothing. Use `reject(id, 'size')` or a new reason.

### 10. NIT: the builder note overstates and leaves out the ADR text

- `HF4c.md:165` says "palm rejection stays at least as strong as HF4b"; finding 3 contradicts it. Rank 2's row says
  strokes are "never discarded", but the cut (finding 1) is not covered.
- `HF4c.md:187` reports fail-first for `-t "HF4c"` on two files. The wider base run is 13 failed | 472 passed: every
  new behaviour test fails, and the changed `shield.test.ts:541` fails too. No ADR text is proposed (check 8). 38 lines
  are over 120 characters (table rows).
- At `9236e97`, `HF4c.md:242` states clock mixing in `scheduleGestureTimer` as the cause of the ticket 172 failure, on
  the strength of one green run after the fix (`:252`); the 10× loop at `9236e97` failed 4 of 10, which contradicts
  it (findings 12 and 14). Lines `:165` and `:187` read the same as at `349c3fa`.

### 11. MINOR: one early timestamp keeps the event clock ahead and breaks timed gestures (`b42c6ef`)

- **Where:** `router.ts:411-422` and `shield.ts:198-209`. `noteEventClock` takes only stamps at or after the latest,
  and `eventNow()` adds the handling time since that stamp, so one stamp D ms ahead of the rest holds the clock D ms
  ahead until handling time catches up, D ms later. Meanwhile the router's gesture timer (`:1297`) fires at once with
  a tick time D ahead (`:1303`), and `endAll` and the shield's `reset()` start their lockouts D ahead (`:1445`,
  `shield.ts:620`).
- **Evidence (engine rig from `shieldEngine.test.ts`; a finger lifts at 20 ms with its `pointerup` stamped D ahead,
  then normal input: A a 2-finger tap with a 4 ms stagger at 3 s, B the rank 6 stagger 0/60/85/120 ms at 4 s, C a tap
  at 5 s, D a scroll at 6 s, E a pinch at 7 s; "as intended" = A and B `undo2`, C `tap1`, D scrolls 182.3 pt, E zooms
  0.933 → 1.865, no palms):**

  | Early stamp | `e09e100` | `9236e97` | `9236e97` with the re-anchor sketch |
  |---|---|---|---|
  | none | as intended | as intended | — |
  | 100 ms | — | as intended | — |
  | 5 s | as intended | B gives `tap1`, `tap1` (no undo); the rest as intended | B still `tap1`, `tap1` |
  | 10 min | as intended | B gives `tap1`, `tap1`; the rest as intended | as intended |
  | 10 min, then a pen down at 1 s, a blur and a hidden → visible page; a scroll at 3 s, a 2-finger tap at 3.4 s, a scroll at 63 s | scrolls 182.3 pt, `undo2`, scrolls 182.3 pt | no scroll, no `undo2`, no scroll: every touch is a lockout palm | as on `e09e100` |

- **Trigger:** none known on a device. The DOM Standard measures `Event.timeStamp` from the same time origin as
  `performance.now()` [3][4], so in order stamps are expected; WebKit's touch stamps on iPadOS are **(unverified)**. In
  the repo, an unpaced trace replay injects recorded stamps back to back (`src/engine/traces/trace.ts:408-418`, through
  `src/harness/engine.ts:216-225`); the one E2E replay is paced (`e2e/editor-ink.spec.ts:206`). Read, not run.
- **Fix:** re-anchor on a large backward jump in both `noteEventClock`s: `if (eventT >= lastEventT || eventT <
  lastEventT - 10_000)`. With that sketch the two drift tests, the lateness model (192 of 192) and the trio (494
  passed) pass, and the 10-minute rows behave as on `e09e100`. The 5 s row still splits, so the sketch bounds the harm
  to 10 s rather than ending it. A 1 s bound fails `shield.test.ts:1038`, whose fake clock sends the pen 1.05 s behind
  the touches; fix that rig first if a tighter bound is wanted. Add the rows above as tests.

### 12. MINOR: the router half of the clock fix has no test, and ticket 172's stated cause is contradicted (`b42c6ef`)

- **Where:** `router.ts:1297` and `:1303` (gesture timer and its tick) and `:948` (late palm reclassification) moved
  from `host.now()` to `eventNow()`. The two new tests (`shieldEngine.test.ts:853`) drive only the shield's grazing
  hold and `reset()` and the router's `endAll`.
- **Evidence:** m10d (timer and tick back to `host.now()`) and m10e (`reclassifyAsPalm` back to `host.now()`) both
  survive the trio (494 passed). `HF4c.md:242` gives clock mixing as ticket 172's cause after one green run, but the
  harness cannot stamp ahead of `performance.now()`, the lateness model does not reproduce the failure at either
  commit, and the 10× loop at `9236e97` failed 4 of 10 (delta check 2, finding 14).
- **Fix:** add a router drift test: with event stamps 10 minutes behind `performance.now()`, a held, staggered 2-finger
  tap (the rank 6 input) must give `undo2` (catches m10d, by reading). Add a late size reclassification of a gesture
  finger under the same drift (for m10e; its outcome is **(unverified)**). Correct `HF4c.md:242`; the E2E failure is
  finding 14.

### 13. NIT: say why the grazing timer stays on the handling clock (`b42c6ef`)

- `scheduleGroup` (`shield.ts:275-283`) still subtracts `deps.now()` from an event-time deadline, unlike the router's
  timers, although `b42c6ef`'s title says the grazing timer moved to the event clock. That suits late handling: a
  touch handled L ms after its stamp is held `grazingMs − L`, and not at all from `grazingMs` on, so a stall never adds
  a buffer on top. On `eventNow()` every late touch would wait the full buffer after its handling. The new clamp
  (`:278`) only acts on stamps ahead of `performance.now()`, which the E2E harness cannot make; the "10 minutes ahead"
  test covers it (m10c caught). A stamp behind by an offset rather than lateness would skip the buffer, before and
  after `b42c6ef` (by reading); spec clocks rule that out [3][4]. Add a comment at `:278` and say this in the note.

### 14. MAJOR: the rank 6 E2E fails 4 in 10, and the tap depends on which of two timers runs first (rank 6)

Added after ticket 186 finished. Commits `f498db4` and `902ea86`; `b42c6ef` does not change it.

- **Where:** `src/engine/gestures/recognizer.ts:337-347` (`fireTap` defers only while the tick time is at or before
  the held group's deadline), `:775-781` (`onLift` sets `fireAt = heldUntil + 1`), `shield.ts:275-283` (the grazing
  timer that releases the held finger), `:599-610` (`heldDeadlineWithin` still reports a held finger after its
  deadline), `router.ts:1293-1307` (the router's gesture timer) and `e2e/hf4c-notes-gestures.spec.ts:549-613`.
- **Evidence (E2E):** ticket 186 ran `:549` 10 times on chromium-landscape at `9236e97` (delta check 2): 6 passed and
  4 failed (repeats 2, 4, 6 and 7), each at `:611` ("Expected: 0, Received: 1" strokes after the 15 s poll). That is
  the failure of ticket 172 (`323d655`) and of the m7 run (`349c3fa`). Load was 29 to 34 on 16 cores. The failure
  snapshots show that no undo ran (Undo enabled, Redo disabled), and the stagger step took 157 to 174 ms (15 to 24 ms
  of it resolving the locator) for 125 ms of planned waits. The traces hold no app logs, and passing runs keep no
  trace.
- **Evidence (engine rig, `/tmp` copy of `9236e97`, the Rank 6 tests plus a probe that logs the gestures):** the tap
  holds only while the shield releases finger 2 (event time 110 for a 60 ms stagger) before the router's deferred
  `tap1` tick (111). With the grazing timer due 2 ms later (`+ 2` on the delay in `scheduleGroup`), so that it runs
  after the tick, all four stagger tests fail, and staggers 55, 60 and 75 give `tap1`, `tap1`: the tick finds finger 2
  still held past its deadline and fires `tap1`, and the late release then starts a new sequence. With it 10 ms late,
  staggers 60, 70 and 75 fail (finger 2 at 55 then joins finger 1's group, which is still held).
- **Why the browser would run the timers in that order is (unverified).** By due time the release (`base + 110`)
  comes 1 + L1 + L2 ms before the tick (`base + 111 + L1 + L2`, where L1 and L2 are the lateness of the 60 and 25 ms
  waits), and both are page `setTimeout`s. `b42c6ef` widened that gap from 1 ms to 1 + L1 + L2 ms, and the test still
  fails. The traces cannot show which gestures fired, so another path is not ruled out.
- **Why major:** a gate test that fails 4 runs in 10 under the server's usual load blocks the HF4c gate at random.
  If the two timers can swap on a device too **(unverified)**, a staggered 2-finger tap splits into two `tap1`s, the
  defect rank 6 fixes; that is no worse than `bd8e848`, which always splits it.
- **Fix:** let `fireTap` keep the tap while the touch is still held, whatever the timer order, with a bound. Sketch,
  tested on the rig, with the tick time passed from `runDeadlines` (`fireTap(x, next.at, t)`):

  ```ts
  function fireTap(x: Ctx, at: number, now: number = at): void {
    // …
    if (heldUntil !== null && now <= heldUntil + config.grazingMs) {
      d.tap = { ...tap, fireAt: Math.max(now, heldUntil) + 1 };
      return;
    }
  ```

  With it, the Rank 6 tests pass and the probe gives `undo2` with the grazing timer 2 or 10 ms late, and the trio
  passes (494). While the touch stays held past its deadline, the sketch re-checks every millisecond; a release more
  than `grazingMs` late still fires `tap1`, by design of the bound (both by reading). Cleaner still: let the router
  re-run the recogniser's deadlines when the shield releases or drops a group. Add the late timer as a rig test. Make
  the E2E deterministic, for example with Playwright's `page.clock` (in the installed 1.65.2; how it fits this app is
  **(unverified)**), and have it record the gestures it saw, so a failure shows what fired. Until then, quarantine it
  before the gate. Re-run the 10× loop after the fix.

## Check 1: never lose ink (rank 2)

Finding 1. The builder's case (pen still < 2000 ms, finger lands) keeps the stroke whole on base and head (P1e). A
still pen expired at ≥ 2000 ms loses the rest of the stroke silently (not as a new stroke), and a palm then moves the
page or draws while the Pencil is on the glass (P1b, P1b2). `shield.ts`'s own `PEN_STALE_MS` (`:153-158`) only stops
the shield's lockout; it ends nothing. The router's new rule ends the stroke. **Blocker.**

## Check 2: palm rejection at least as strong as HF4b (ranks 3 and 5)

Rank 3: finding 3 (major). Rank 5: finding 6 (minor). A palm resting while the Pencil writes is still ignored and moves
nothing (P5). A palm landing more than 75 ms before or into a gesture behaves as on base.

## Check 3: taps (rank 6)

No double fire and no late `tap1` after another gesture. A lone tap gets 0 ms added. The worst case is +51 ms at
defaults (+36 ms measured), and one case loses the tap (finding 5). The deferral holds only while the shield's
grazing timer runs before the router's tick (finding 14).

## Check 4: focused text box (rank 4)

Promotion works for a second finger inside or outside the box, after 30 to 600 ms, in Scroll mode. Draw mode fails
after a still rest (finding 4), and a missed lift leaves a ghost (finding 2). A one-finger tap or drag in the box stays
native in the router (`router.test.ts`, "keeps 1-finger tap and drag … native"). After promotion, the touch guard
prevents the 2-touch `touchstart`/`touchmove` (`router.ts:1180-1195`, unchanged). Whether WebKit's caret, selection
handles and text menu stay put during the pinch is **(unverified)** without a device.

## Check 5: tests, fail-first and mutants

- **Fail-first (unit):** `/tmp` copy of `bd8e848` with the head's four changed unit test files: **13 failed | 472
  passed (485)**. The 13 are rank 2 commit and unlock; rank 5 ×2 plus the changed `shield.test.ts:541`; rank 3 ×3;
  rank 6 at 55, 60, 70 and 75 ms; and rank 4 promotion ×2. The guards pass on base, as they should: 1-finger tap and
  drag native, pen still < 2000 ms, palm resting > 75 ms, palm 200 ms into a pan, `tap1` with finger 2 at 80 ms.
- **Fail-first (E2E, chromium-landscape):** all 4 tests fail on `bd8e848`: rank 2 at `:193` (strokes 0, expected 1),
  rank 3 and 5 at `:214` (the stroke was undone: inversion), rank 4 at `:543` (zoom unchanged), rank 6 at `:611` (no
  undo). All pass at `349c3fa`.
- **Changed tests:** `shield.test.ts:541` (survivors released → group discarded) is rank 5's intended change.
  `index.test.ts:810` respaces four independent clamping probes to 100 ms so rank 3's 75 ms suppression does not reject
  probe 3. That is justified, and it passes on base too.
- **Real input path:** the E2E runs in a real note with ink and a text box (no image, no page gap) through synthetic
  `PointerEvent`s (finding 7).

**Mutation table** (each in a `/tmp` copy of `349c3fa`, restored and checked byte-identical afterwards; unit =
`npx vitest run src/engine/palm src/engine/input src/engine/gestures --maxWorkers=2`; E2E =
`e2e/hf4c-notes-gestures.spec.ts` on chromium-landscape, run only for unit survivors):

| # | Mutant | Unit | E2E |
|---|---|---|---|
| m1 | no `expireStalePens` (early return) | caught (1) | — |
| m2 | expiry discards the stroke (`onPointerCancel(p, 'palm')`) instead of committing | caught (1) | — |
| m3 | old `touchCancel` that releases the survivors (revert `4464462` in `shield.ts`) | caught (3) | — |
| m4 | no size-reject cancel (cancel block disabled) | caught (3) | — |
| m4b | revert `441543a` in `shield.ts` (no cancel, no suppression) | caught (3) | — |
| m5 | cancel without its 75 ms bound | caught (1) | — |
| m5b | trailing suppression without its 75 ms bound | caught (6) | — |
| m6 | no editable promotion (revert `2aa1f7f` in `router.ts`) | caught (2) | — |
| m7 | promotion at the down point (move update skipped) | **survived** | **survived** |
| m8 | no `tap1` deferral | caught (4) | — |
| m8b | no stagger join | caught (4) | — |
| m9a | deferral to `heldUntil` (no `+ 1`), both sites | **survived** | **survived** |
| m9b | `onLift` ignores `heldUntil` | random property only | — |
| m9c | deferral window unbounded | **survived** | **survived** |
| m9d | deferral to `heldUntil + 500`, both sites | **survived** (500 passed, incl. 15 log-only probes) | not run |

## Check 6: runs

All at `349c3fa` in the review worktree, one `npm run build:e2e` (exit 0), port 5899, one spec file per command, under
`nice -n 10 dbus-run-session`, `--workers=2`, projects chromium-landscape, webkit-landscape and webkit-portrait:

| Run | Result |
|---|---|
| `e2e/hf4c-notes-gestures.spec.ts` | 12 passed (26.2 s) |
| `e2e/gestures-touch.spec.ts` | 38 passed, 22 skipped (2.7 min); skips are per project (`:91`, `:763`, `:954` CDP Chromium only) |
| `e2e/harness.spec.ts` | 4 passed, 2 skipped (5.4 s); CDP pen test is Chromium only (`:146`) |
| `npx vitest run src/engine --maxWorkers=2` | 47 files, 907 passed |

No queued run at `349c3fa`. The builder's gate (ticket 172, on `323d655`) failed one test; see findings 7 and 14 and
delta check 2.

## Check 7: scope and merges

- **Scope:** `git diff --numstat bd8e848..349c3fa` touches only `src/engine/input/router.ts` (+74 −3),
  `router.test.ts` (+159), `src/engine/palm/shield.ts` (+76 −6), `shield.test.ts` (+3 −6), `shieldEngine.test.ts`
  (+222), `src/engine/gestures/recognizer.ts` (+37 −2), `index.ts` (+1), `index.test.ts` (+4 −3), the E2E spec (613)
  and `docs/notes/HF4c.md` (192). There is no default, ADR, DOM-layer or copy change. A secrets grep is empty, and the
  largest file is 50,498 bytes (`router.ts`).
- **Merges** (`git merge-tree --write-tree --name-only 349c3fa <ref>`):

  | Ref | Result | Overlap |
  |---|---|---|
  | `refs/heads/Kav-1n/ipad-hotfix-4b` (`eee8c87`, HF4b fix round) | clean (tree `d9ea34d`) | `shield.ts`, `shield.test.ts`, `shieldEngine.test.ts` |
  | `refs/heads/Kav-1n/release-hf4` (`061e84c`, HF3, HF6, HF4b fix round) | clean (tree `d643db9`) | the same three files |
  | `refs/heads/Kav-1n/ipad-hotfix-4a` (`bdfc1de`, ink only) | clean (tree `a93ef24`) | none |

  There are no conflicts to resolve. Semantically, HF4b's fix round adds a move-time late cap (109 pt), and rank 3 is a
  down-time rule, so they do not collide. Re-run P2, P2b and P2c after the HF4b merge, because the late cap can
  reclassify the fingers that rank 3 lets through. Done at `9236e97` (delta check 3): unchanged.

## Check 8: ADR text

ADR-0006 disagrees with the code at `9236e97` in §2 and §3, and in §1 if `b72bfd0` ships. §3 still says "No delay
beyond the 75 ms arrival window" (`:156`) and that 1-finger touches in an edited text box "never reach the recogniser"
(`:163-164`). The builder proposed no ADR text (`HF4c.md:165`). Ready-to-paste text is in the section "Proposed
ADR-0006 amendment (HF4c)".

## Check 9: retest steps for Kavin (real note, Safari)

1. In Settings, set Contact size to 88 pt, the default in this release. It stays at 80 or 112 until changed. (The
   brief said 80; the code default since HF4b is 88, `src/engine/input/config.ts:28`.)
2. Tap into a text box so the cursor blinks. Pinch with both fingers in the box, then with one in and one out, then
   rest one finger in the box for a second before adding the second. The page should zoom each time, and the cursor
   and any selected text should stay put. Then tap once in the box (the cursor moves) and press and hold (the text
   menu appears).
3. Do a three-finger tap with one finger lying flat. It must never undo.
4. Do a two-finger tap with the second finger landing a moment after the first. It should undo once, and nothing gets
   selected.
5. Write a few lines with your hand resting on the screen. Pause with the Pencil pressed still for 3 seconds in the
   middle of a word, then carry on. The line must stay whole, and the page must not move.

## Delta 349c3fa..9236e97

`323d655` and `9236e97` change only `docs/notes/HF4c.md`, so the code at `9236e97` is the code at `b42c6ef`.
`b42c6ef` changes `router.ts` (+25), `shield.ts` (+35) and `shieldEngine.test.ts` (+83). `e09e100` brings HF4b's fix
round: `shield.ts`, `shield.test.ts`, `shieldEngine.test.ts`, `routerInvariants.test.ts`,
`src/app/services/device/store.ts` (+37), `device.test.ts`, `testPad.test.ts`, `e2e/gestures-touch.spec.ts`,
`e2e/support/README.md` and `docs/notes/HF4b-review.md`. Verdict for the whole branch: see the top.

### Delta check 1: event clock (`b42c6ef`)

- **Derivation:** each half keeps the latest event timestamp and the handling time at which it was seen
  (`shield.ts:194-203`, `router.ts:300-302`, `:411-416`). `eventNow()` is that timestamp plus the handling time since,
  never less, and the handling clock before any event (`shield.ts:205-209`, `router.ts:418-422`). Only stamps at or
  after the latest move it. The router notes every event except replays from the hold (`router.ts:864`); the shield
  notes every event it sees (`shield.ts:546`). This is correct for in-order stamps; finding 11 covers a stamp that runs
  ahead.
- **Clock use at `9236e97`** (grep of `deps.now`, `host.now`, `performance.now` and `now()` in `shield.ts`,
  `router.ts`, `gestures/index.ts` and `recognizer.ts`): one mix remains, on purpose, in `scheduleGroup`.

  | Site | Clock | Verdict |
  |---|---|---|
  | shield lockout (`:416`), size reject (`:420`), late cap and rollback gate (`:470`, `:485`), stale pen (`:325-328`) | event `e.t` only | consistent |
  | shield `reset()` lockout start (`:620`) | `eventNow()` (was `deps.now()`) | fixed, tested |
  | shield grazing timer `scheduleGroup` (`:275-283`) | event deadline minus `deps.now()`, clamped to [0, `grazingMs`] (`:278`) | mixed on purpose (finding 13) |
  | shield camera ease (`:233`, `:252`) | `deps.now()` only | consistent |
  | router `endAll` (`:1445`) | `eventNow()` (was `host.now()`) | fixed, tested |
  | router gesture timer and tick (`:1297`, `:1303`) | `eventNow()` (was `host.now()`) | fixed, untested (m10d) |
  | router `reclassifyAsPalm` (`:948`) | `eventNow()` (was `host.now()`) | fixed, untested (m10e) |
  | router stale pens (`:451`), pen-active timer (`:438`) | event `t`; a duration | consistent |
  | router `performance.now()` (`:1109`, `:1129`, `:1166`, `:1460`) | metrics only | not a clock mix |
  | recogniser (`recognizer.ts:341-347`, `:491-516`, `:775-781`) | no clock; times come in with the events | consistent |
  | gestures `env.clock.now()` (`gestures/index.ts:118`, `:167`) | stamps a result's `at` only | not a clock mix |

- **Clamp:** `scheduleGroup` now waits `min(grazingMs, max(0, deadline − deps.now()))` (`shield.ts:278`). The lower
  bound keeps the delay from going negative. The upper bound acts only for stamps ahead of
  `performance.now()`: the hold is capped at `grazingMs`, where before it lasted as far ahead as the stamp. Correct.
- **Drift tests fail first:** `-t "stay on the event clock"` (`shieldEngine.test.ts:853`, "10 minutes behind" and
  "10 minutes ahead") in a `/tmp` copy of `e09e100` with `b42c6ef`'s test file: **2 failed | 36 skipped** ("expected
  -24 to be greater than 16"). At `9236e97`: **2 passed**.
- **Mutants** (each in a `/tmp` copy of `9236e97`; trio = `npx vitest run src/engine/palm src/engine/input
  src/engine/gestures --maxWorkers=2`):

  | # | Mutant | Result |
  |---|---|---|
  | m10a | shield `reset()` lockout start back to `deps.now()` (the suggested mutant) | caught ("10 minutes behind") |
  | m10b | router `endAll` back to `host.now()` | caught ("10 minutes behind") |
  | m10c | clamp removed (old unclamped delay) | caught ("10 minutes ahead") |
  | m10d | router gesture timer and tick (`:1297`, `:1303`) back to `host.now()` | **survived** (494 passed) |
  | m10e | router `reclassifyAsPalm` (`:948`) back to `host.now()` | **survived** (494 passed) |

### Delta check 2: the ticket 172 failure and the 10× loop

- **Ticket 172** (`~/.local/state/NotEnoughNotes/ci-logs/hf4c-notes-20261209-222427.log`) ran on `323d655`, before
  the merge and the clock fix. `[chromium-landscape] e2e/hf4c-notes-gestures.spec.ts:549` failed at `:611`
  ("Expected: 0, Received: 1"), the same failure as the m7 run (finding 7); webkit passed. `HF4c.md:242` names clock
  mixing in `scheduleGestureTimer` as the cause; `:252` reports one green run after `b42c6ef`.
- **Can the harness stamp an event away from `performance.now()`?** Only behind it. The test takes `base =
  performance.now()` once (`:572`), stamps each event `base` + its planned offset (0, 60, 85 and 120 ms; `:596`) and
  waits with page `setTimeout` (60, 25 and 40 ms; `:599-605`). A late wait dispatches the event later than its stamp,
  so stamps trail `performance.now()` by the waits' lateness L and never lead it. No offset or forward drift can occur.
- **What `b42c6ef` changes for this test:** finger 2 (stamped 60) is held until the shield's timer releases it at
  handling time ≈ `base + 110` (the deadline 110 minus `deps.now()`, the same before and after). The router's deferred
  `tap1` check is due at event time 111 (`heldUntil + 1`). Before `b42c6ef` the router timed it against
  `performance.now()`, so it ran about 1 ms after the release; now it times it against `eventNow()`, which trails by L,
  so it runs about 1 + L ms after. The decision is the same (a tick time of 111 or more against `heldUntil` 110); only
  the real-time gap between the two timers grows.
- **Cause:** so "clock mixing" here can only mean lateness. A lateness model of the rank 6 input on the engine rig
  (192 combinations of wait and timer lateness, with the fake clock running timers in due order) gave `undo2` in all
  192 at both `e09e100` and `9236e97`. Only a grazing timer that runs after the router's tick gives the failure on
  the rig (finding 14).
- **10× loop: 6 passed, 4 failed.** Ticket 186 (`ci-slot.sh -p 5899 -r /tmp/hf4c-review-9236 -F`, a fresh `npm run
  build:e2e` of `9236e97`, then `npx playwright test e2e/hf4c-notes-gestures.spec.ts:549 --project=chromium-landscape
  --repeat-each=10 --workers=2`) was queued at 23:03 UTC and ran from 23:56:30 to 23:57:29 UTC: **6 passed, 4 failed
  (52.5 s)**. Repeats 2, 4, 6 and 7 failed at `:611` ("Expected: 0, Received: 1", 15 s poll timeout), as in ticket
  172. The load average a minute later was 33.7, 28.9 and 29.3 on 16 cores. So `b42c6ef` does not fix the ticket 172
  failure, and `HF4c.md:242` is contradicted (findings 12 and 14).

### Delta check 3: the HF4b merge `e09e100`

- **Clean merge:** `e09e100^{tree}` equals `git merge-tree --write-tree 323d655 eee8c87`
  (`a3293dff7fcd86ae65b5636048e9bc25ffc2bece`), so the merge commit has no hand edits.
- **HF4b kept next to every HF4c change** (at `9236e97`): the late cap `contactSizePt + PALM_LATE_MARGIN_PT`
  (88 + 21 = 109 pt; `shield.ts:155`, `:470`); the late rollback gate, only for claims younger than `penArrivalMs`
  (`:481-485`); the drop of legacy `palm.contactSizePt` rows below 64 pt (`src/app/services/device/store.ts:70-102`);
  and HF4b's test updates (`routerInvariants.test.ts` size range 81 → 94 pt, comments 80 → 88). HF4c's size-reject
  cancel and trailing drop (`shield.ts:417-450`), held-group cancel (`:504-529`), `heldDeadlineWithin` (`:599-610`),
  router promotion (`router.ts:1065-1089`) and recogniser deferral are intact.
- **Probes at `9236e97`** (P1 to P5, 15 cases, log only): identical to `349c3fa`, so HF4b's late cap does not change
  rank 3's cases (check 7). P2 still scrolls 75 pt, P2 in Draw mode still draws 10 points, P2b, P2c and P4 still do not
  zoom, P3 still fires at 75 and 111 ms and still loses finger 1's tap, and P1 to P1e and P5 match finding 1.
- **Runs at `9236e97`** (`/tmp` copy): the trio, run 1 **1 failed | 493 passed** (the random property, finding 1),
  run 2 **494 passed**; `routerInvariants.test.ts` alone 3 × 18 passed; `npx vitest run src/engine
  src/app/services/device src/app/keyboard --maxWorkers=2` → **59 files, 1181 passed**.

### Delta check 4: merge-trees at `9236e97`

`git merge-tree --write-tree --name-only 9236e97 <ref>`, re-run at 23:51 UTC just before this commit ("Overlap" = files
changed on both sides since the merge base):

| Ref | Head | Merge base | Result | Overlap |
|---|---|---|---|---|
| `refs/heads/Kav-1n/release-hf4` | `061e84c` | `eee8c87` | exit 0, tree `5a3fbce4` | none |
| `refs/heads/Kav-1n/ipad-hotfix-4a` | `92dca9b` (was `bdfc1de` in check 7) | `68f6943` | exit 0, tree `6d995df8` | none |
| `refs/heads/Kav-1n/ipad-hotfix-4b` | `f419dab` (since `eee8c87` only `docs/notes/HF4b-review.md`) | `eee8c87` | exit 0, tree `eac51b44` | none |

None of the three refs is an ancestor of `9236e97`. Release 2 takes HF4c by way of the HF4d merge, which is not
reviewed here.

## Proposed ADR-0006 amendment (HF4c)

Superseded: apply the final text in "Re-check (9236e97..e66ba015)", R7, below.

Checked against `9236e97`. `docs/adr/0006-input-gestures-platform-bridge.md` is the same blob (`bdf55093`) on
`bd8e848`, `349c3fa`, `9236e97`, `release-hf4`, `ipad-hotfix-4a` and `ipad-hotfix-4b`, so the line numbers hold on all
of them. Apply the edits from the bottom up (7 first) so the numbers stay valid. Each `> Amended` block goes right
under the section's last `> Amended` line. The text describes the code at `9236e97`; where a fix from findings 3 or 5
would change it, an alternative follows.

**1. §1, insert after line 39 (optional; `b42c6ef`):**

```text
> Amended 2026-12-09 (HF4c): input times are event timestamps (`PointerEvent.timeStamp`). Gesture timers, late palm
> reclassification and lifecycle ends (blur, hidden page) take the current time as the latest event timestamp plus
> the time elapsed since it was handled. The grazing buffer ends when `performance.now()` reaches the touch's
> timestamp plus the buffer, so a touch handled late waits less, never more than the buffer.
```

**2. §1, insert after line 39, only if `b72bfd0` ships (finding 1 says drop it):**

```text
> Amended 2026-12-09 (HF4c rank 2): a pen contact that has sent nothing for 2000 ms ends at the next pointer down,
> pen or touch, as on `pointerup`: its stroke commits up to its last sample and later moves of that pen are hover.
```

**3. §2, insert after line 83:**

```text
> Amended 2026-12-09 (HF4c rank 3): a touch that is palm by size at its down also makes palm every other current
> touch when the oldest of them landed at most 75 ms before it: buffered ones are dropped, live ones are reclassified
> (§1) and what they scrolled or zoomed is rolled back. A touch landing within 75 ms after a size palm, while any palm
> is down, is ignored too.
> Amended 2026-12-09 (HF4c rank 5): when a touch still in the grazing buffer gets `pointercancel`, the touches
> buffered with it are dropped too; none of them is palm.
```

If finding 3's fix lands, use this rank 3 line instead:

```text
> Amended 2026-12-09 (HF4c rank 3): a touch that is palm by size at its down drops the touches still in the grazing
> buffer that landed at most 75 ms before it. A touch landing within 75 ms after a size palm or after a touch dropped
> this way, while any palm is down, is dropped too and counts as palm.
```

**4. §3, insert after line 129:**

```text
> Amended 2026-12-09 (HF4c rank 6): a 1-finger tap waits while a touch that landed within 75 ms after its down is
> still in the grazing buffer (§2), and fires at the later of 75 ms and 1 ms after that buffer ends (126 ms when the
> touch landed at 75 ms, at the default 50 ms buffer). If that touch survives and landed before the lift, the two
> make one 2-finger gesture, so a staggered 2-finger tap undoes once.
> Amended 2026-12-09 (HF4c rank 4): while a text box is edited, a second touch hands a 1-finger touch that started in
> the editor to the palm shield and the recogniser, as if it had started on the canvas, so the two can pinch, pan or
> 2-finger tap.
```

If finding 5's fix lands, write "a touch that landed before its lift, within 75 ms after its down" in the rank 6 line.
If finding 14's fix lands, write "and fires once that touch leaves the buffer, not before 75 ms and at most one buffer
length after the buffer was due to end" instead of "and fires at the later of … default 50 ms buffer)".

**5. §3, replace line 156:**

```text
  Draw mode or with the Text tool; the first tap is never delayed. No delay beyond the 75 ms arrival window, unless
  a touch that landed within it is still in the grazing buffer (§2); then the tap waits until that buffer ends.
```

**6. §3, replace lines 163-164 (line 165 stays):**

```text
  - 1-finger touches that start inside the editor are not `preventDefault()`ed and reach the recogniser only when
    a second touch lands (the two then form a 2-finger gesture), so WebKit places the caret and shows selection
    handles and the loupe. The editor element gets
```

**7. Amendment log, append after line 516:**

```text
- 2026-12-09 · HF4c · §1, §2, §3 · input times are event timestamps; a size palm drops the touches of a chord that
  began within 75 ms and ignores touches for 75 ms after it; a system cancel drops the whole grazing group; a
  1-finger tap waits for a buffered touch that landed within 75 ms; a second touch hands a text-box touch to the
  recogniser.
```

If `b72bfd0` ships, add "; a pen silent for 2000 ms ends at the next pointer down" before the final full stop. Without
edit 1 and without `b72bfd0`, write "§2, §3" and drop the first clause.

Items from the request that get no line of their own:

- **`eventNow()` as worded is half wrong:** the shield's grazing timer stays on `performance.now()` on purpose
  (finding 13), and pen lockouts compared event timestamps before HF4c; `b42c6ef` moves the lockout started by the
  shield's `reset()`, the router's gesture timer and tick, late palm reclassification and `endAll`, which edit 1 covers.
- **The clamp to [0, `grazingMs`]** needs no line: it only enforces §2's "a new touch stays `pending` this long" for
  stamps ahead of `performance.now()`.
- **`PEN_STALE_MS` 2000:** the router's (rank 2) gets edit 2 only if `b72bfd0` ships; the shield's own 2000 ms rule
  dates from `ef8222b` (2026-12-08, before HF4c) and only lapses the shield's lockout, so it is not an HF4c line.
- **Out of HF4c scope:** §2's table (line 94) still says Contact size 80 pt and "exceeds the limit at any moment";
  since HF4b the default is 88 pt (`src/engine/input/config.ts:28`) and a touch may exceed it by 12 pt in its first
  150 ms and by 21 pt later (`shield.ts:141-155`, `:470`), so HF4b's owner should amend it.

## Re-check (9236e97..e66ba015)

Date: 2026-12-10 (UTC). Same reviewer, review only. Range `9236e97..e66ba015` on `Kav-1n/ipad-hotfix-4c` (also the
head of `Kav-1n/ipad-hotfix-7`): `607e858c` (rank 2 revert), `17467df9`, `6956d039`, `5b396aa6`, `0e4988aa`,
`d94c5a29`, `c34fdf58`, `04699fac`, the HF4d merge `a114b21e`, `4aa84b4d`, `97f926de`, `f5f7584e` and the note
`e66ba015` ("Fix round 1", `docs/notes/HF4c.md:262-358`). Judged as release 3 code on top of release 2
(`Kav-1n/release-hf5`, `4323cc33`, which already holds HF4b and HF4d). All runs used detached `/tmp` worktrees of
`e66ba015`, removed afterwards. Line numbers in this section are at `e66ba015`.

### Re-check verdict

**PASS: 0 blockers, 0 majors, 1 minor, 6 nits** (the whole branch at `e66ba015`).

Every must-fix and should-fix finding is fixed as asked, and finding 6 is rightly accepted. Each behaviour commit's
new tests fail on its parent's source and pass at the commit. My mutants: 17 of 21 caught; of the 4 that survive, 2
are likely equivalent and 2 are findings 15 and 16. The HF4d merge keeps HF4d's policy, its test edits hide no
chord-cancel interaction, and the held-Pencil backstop catches the old expiry. The unit gate,
`check-changed.sh -b 9236e97`, one queued E2E run and the merge-trees against release 2 and train 13 are clean.
Nothing here blocks release 3. Findings 15 to 21 can follow it; the ADR text and the KNOWN_ISSUES line below are ready
to apply.

### R1. Finding 1: the revert (`607e858c`)

- The router has no `PEN_STALE_MS` or `expireStalePens` now. The only 2 s rule left is the shield's own
  (`shield.ts:181`, from `ef8222b`, before HF4c), which lapses only the shield's lockout. `noteEventClock` stays,
  and the rank 2 unit and E2E tests are gone. The router's lockout
  `if (penDownCount > 0 || e.t < penBusyUntil) return c;` (`router.ts:646`) has no expiry, as on `bd8e848`.
- `routerInvariants.test.ts` 5 times: 18 of 18 each. No code reads `NEN_PROP_SEED` (finding 21), so I set
  `seed: 1791488126, numRuns: 10000` in a copy: it passes. The recorded counterexample path replays green; only the
  property's coverage check trips ("tool cancel:palm expected 0 > 0"), as expected when one case is replayed.
- Mutant A1 (`b72bfd0`'s expiry put back) is caught by the held-Pencil backstop and by the path replay ("Property
  failed after 1 tests"); a random 300-run property passes it, so only those two see it. A2 (the router's lockout ends
  2 s after the Pencil's last event while it is down) is caught by the backstop.

### R2. The fixes, fail-first and mutants

Fail-first: each commit's tests on its own source, then on its parent's source (historical checkouts, because the
reverse patches no longer apply at `e66ba015`). Mutants are my own, run on the commit's test file, then on the trio
(`src/engine/input`, `src/engine/palm`, `src/engine/gestures`: 13 files, 537 tests) for the survivors.

| Finding | Commit | Fail-first | My mutants | Verdict |
|---|---|---|---|---|
| 2 ghost finger | `17467df9` | 1 fails first ("clears editableTouches when an editable touch lifts outside the viewport") | M2a (no `clearEditable` on the window's up and cancel), M2b (`syncWindowListeners` ignores `editableTouches`): caught | Fixed |
| 3, 9 chord cancel | `6956d039` | 5 fail first (P2 Scroll, P2 Draw, P2b, P2c, finding 9) | M3a (no chain), M3b (live touches cancelled too), M3c (no `onPalm` for cancelled held touches), M3d (suppression not reported): caught | Fixed (see below) |
| 5 tap window | `5b396aa6` | P3b fails first; the 76 ms (m9c) and 111 ms (m9d) tests pass on the parent (guards) | M5a (`fireTap` window back to 75 ms): caught by P3b. M5b (`onLift` window back to 75 ms): survives the trio | Fixed; half untested (finding 15) |
| 4 promotion | `0e4988aa`, `4aa84b4d` | the 600 ms Draw-mode pinch fails first; the zoom-factor test passes on the parent (it targets m7) | M4a (old time kept): caught. M4b (samples at the down point): survives the trio, likely equivalent (the recogniser reads the top-level point, by reading) | Fixed |
| 11, 12, 13 clock | `d94c5a29`, `97f926de` | the 2 finding 11 re-anchor tests fail first; the 2 finding 12 tests pass on the parent (guards) | re-anchor removed in the router, the shield or both: caught. Clamp removed: caught. m10e: survives the trio | Fixed; comment at `shield.ts:295-297`; finding 16 |
| 14 timer order | `97f926de` | the 8 late-timer tests (2 and 10 ms late, staggers 55, 60, 70, 75 ms) fail first; the 60 ms-late test, the 2 finding 12 tests and the m10d test pass on the parent (guards) | revert: caught by 8. Bound `heldUntil + 1`: caught by 4. No bound: caught by the 60 ms-late test. M14c (`fireTap(x, next.at)` without `t`): survives the trio, likely equivalent (by reading, it only re-checks in 1 ms steps from the deadline, not from the call time) | Fixed |
| 7 E2E | `c34fdf58`, `4aa84b4d`, `f5f7584e` | not run fail-first (one queued run) | none | Fixed, except the image pinch (finding 20) |
| 10 note | `04699fac` | — | — | Fixed (`HF4c.md:165`, `:187`, `:242`); see finding 21 |

**Does finding 3's chain drop real fingers?** Only in a heel-first burst. While a palm id is recorded, a touch landing
at most 75 ms after the last touch made palm by size at its down is a size palm too (`shield.ts:475-479`), so each
suppressed touch extends the window. The fingers of a pinch that come down within 75 ms of a palm, each within 75 ms
of the one before, do nothing: no scroll or stray stroke as at `349c3fa`, but no zoom as on HF4b either (P2). Lifting
and pinching again works. A palm resting more than 75 ms before the pinch never suppresses, and a live pinch survives a
palm landing next to it (P2c). The cancel itself drops all held touches or none, by the oldest one's age
(`:458-471`), not touch by touch.

### R3. Finding 14's bound and real single taps

- The bound holds: `fireTap` keeps the tap while the touch is still held, up to `heldUntil + grazingMs`
  (`recognizer.ts:357-358`), checking again 1 ms later each time; past that it fires even if the touch is still held.
  Mutants on the bound are caught (R2).
- A lone tap is not delayed: it fires at down + 75 ms, as on `bd8e848`. With a touch that lands after its down,
  before its lift and within 75 ms, and is then dropped, the tap fires at max(down + 75, buffer end + 1), at most
  down + 126 ms with the default 50 ms buffer. Only if the browser runs the shield's timer late does it wait longer, by
  at most one more buffer length (down + 176 ms; down + 316 ms at the 120 ms maximum), and then fires about 1 ms after
  that late timer. Real single taps rarely overlap another touch, so this is not noticeable. The repeat check costs at
  most one router timer per millisecond for one buffer length (by reading).

### R4. Finding 6

Agree with accepting it. The group is discarded, never released, so no palm gets through (`shield.ts:563-588`); the
cost is a pinch begun with a third contact that iPadOS cancels inside the buffer, which does not zoom until the
fingers lift (P4). A stationary-only guard needs a new route state, which is too much for a hotfix. The note's line is
right in substance; in the file's format (under **Open**) it reads:

```text
- (HF4c) If iPadOS cancels one touch while touches that landed with it are still in the grazing buffer (`grazingMs`,
  50 ms by default), the whole buffered group is dropped: a pinch begun with a third contact that iPadOS cancels does
  not zoom until the fingers lift and land again (HF4c review finding 6).
```

### R5. The HF4d merge (`a114b21e`)

- **Remerge-diff:** the five resolutions (`gestures/index.ts`, `gestures/index.test.ts`, `gestures/recognizer.ts`,
  `palm/shield.ts`, `palm/shieldEngine.test.ts`) match `991b7e9`'s, apart from swapped conflict labels and the fix
  round's own code.
- **HF4d's policy stands:** 112 pt (`RELAXED_CONTACT_SIZE_PT`) outside the pen window in Scroll and Nothing modes
  (`shield.ts:449-452`), `penWindowMs` 1500 ms (500 to 5000), the chord cancel only inside `if (size > maxLimit)`
  (`:453`), and `fireTap` still drops relaxed taps (`recognizer.ts:345`).
- **Test edits:** the 8 strict tests open the pen window with a pen down and up at −410 and −400 ms, so their touches
  (from 0 ms) are past the 300 ms lockout and inside the window until 1100 ms. That keeps 104.2 pt a size palm, as these
  tests mean. The 3 fresh `rig()`s in `shield.test.ts` keep HF4d's boundary cases apart; in one rig the size palm at
  2519 ms would have suppressed the touch at 2521 ms by rank 3's chain (intended; finding 18). The rank 3 E2E palm of
  114.6 pt runs with no pen, so outside the window, and checks the strict reject end to end (passed 3 times on both
  projects in ticket 202).
- **Real interactions:** a flat finger outside the window (88 to 112 pt) is relaxed, not a size palm, so it starts no
  cancel or chain, but it is suppressed if it lands within 75 ms of a size palm. A 104.2 pt palm outside the window is
  a camera-only relaxed touch and starts no cancel (HF4d's trade-off, covered by HF4d's relaxed-pinch test). The edits
  hide neither; only the window-end case is unasserted (finding 18).
- **Backstop:** the held-Pencil test (`shieldEngine.test.ts:1707`, added in the merge) exists and catches an expiry (A1,
  A2 in R1).

### R6. Ticket 199

- The 22 skips are by design: `touchProjects()` leaves webkit-portrait out of the touch specs (`d53e2769`), the
  `@layout` tip test skips on the full projects, and the CDP test runs on Chromium only.
- Ticket 199 ran 3 specs (`hf4c-notes-gestures`, `hf4d-pen-window`, `gestures-touch`). `gestures-hud`,
  `gestures-keyboard`, `harness` and `b13/settings`, which ticket 172 ran at `9236e97`, did not run after the fix
  round's router, shield and recogniser changes. The merge also brings HF4d's edits to `e2e/support/fingers.ts` (16
  specs use it) and `e2e/b13/settings.spec.ts`, which HF4d's own gate ran, not HF4c's (finding 19).

### R7. ADR-0006 text (final)

Checked against `e66ba015`. Anchors quote `git show 7de5092e:docs/adr/0006-input-gestures-platform-bridge.md` (blob
`e32e2fff`); line numbers are for convenience. Apply from the bottom up. This replaces the section "Proposed ADR-0006
amendment (HF4c)" above and the note's text.

**Edit 1. §1, insert after line 39,** "> Amended 2026-12-06 (A4 F15): one-finger selection drags and taps pass through
the palm shield first.":

```text
> Amended 2026-12-09 (HF4c): gesture timers, late palm reclassification and the ends on blur, hidden page or tool
> switch use the event clock: the latest event timestamp plus the time since it was handled (a timestamp more than
> 10 s older than the latest restarts it). A grazing buffer ends when `performance.now()` reaches its latest touch's
> timestamp plus the buffer, and never more than one buffer length after that touch is handled.
```

**Edit 2. §2, insert after line 91,** "> for camera scroll/pan/pinch only; relaxed touches never tap, hold, or claim
tools/interceptors.":

```text
> Amended 2026-12-09 (HF4c): a touch that is palm by size when it lands also drops as palm every touch still in the
> grazing buffer if the oldest of them landed at most 75 ms (`multiFingerArrivalMs`) before it; live touches stay.
> While a palm is down, a touch landing at most 75 ms after the last touch made palm by size when it landed is made
> palm by size too. When the system cancels a touch still in the grazing buffer, the touches buffered with it are
> dropped too, not as palm.
```

**Edit 3. §3, insert after line 156,** "> lies under it through `ItemKind.onTap?` (ARCHITECTURE §6.5).":

```text
> Amended 2026-12-09 (HF4c): a 1-finger tap waits while a touch that landed after its down, before its lift and
> within 75 ms is still in the grazing buffer (§2). If that touch is let through, the two make one 2-finger gesture
> (a staggered 2-finger tap undoes once); if not, the tap fires just after that buffer was due to end, not before
> 75 ms and at most one buffer length late. A second touch hands a 1-finger touch that started in an edited text box
> to the shield and the recogniser, at its latest point and the second touch's time.
```

**Edit 4. §3, replace line 183,** "  Draw mode or with the Text tool; the first tap is never delayed. No delay beyond
the 75 ms arrival window.", with:

```text
  Draw mode or with the Text tool; the first tap is never delayed. No delay beyond the 75 ms arrival window, unless
  a touch that landed within it, before the lift, is still in the grazing buffer (§2); then the tap waits for it.
```

**Edit 5. §3, replace lines 190 and 191** (line 192 stays), "  - 1-finger touches that start inside the editor are not
`preventDefault()`ed and never reach the recogniser, so" and "    WebKit places the caret and shows selection handles
and the loupe. The editor element gets", with:

```text
  - 1-finger touches that start inside the editor are not `preventDefault()`ed and reach the recogniser only when
    a second touch lands (the two then form a 2-finger gesture), so WebKit places the caret and shows selection
    handles and the loupe. The editor element gets
```

**Edit 6. Amendment log, insert after line 564,** "  `penArrivalMs`, within the 150 ms growth window too (HF4b-review
R1).":

```text
- 2026-12-09 · HF4c · §1, §2, §3 · gesture timers, late palm reclassification and blur/hidden/tool-switch ends use
  the event clock (latest stamp plus elapsed time; a stamp over 10 s older restarts it); a size palm at a touch's
  down drops the buffered touches if the oldest landed at most 75 ms before it, and makes palm the touches landing
  within 75 ms of the last such palm while a palm is down; a system cancel drops the whole buffered group; a 1-finger
  tap waits for a buffered touch that landed before its lift within 75 ms (at most one buffer length late); a second
  touch hands a text-box touch to the shield and the recogniser.
```

Notes:

- No line for `PEN_STALE_MS`: rank 2 is reverted, and the shield's own 2 s rule dates from `ef8222b` (B12, 2026-12-08).
- The clamp of the grazing delay to [0, `grazingMs`] is edit 1's last clause.
- The note's text differs from these edits in four places. Its §1 line names only blur and hidden page, but tool
  switch ends contacts too (`src/engine/core/engine.ts:610`). Its rank 3 line drops buffered touches "that landed at
  most 75 ms before it", but the code drops all or none, by the oldest. Its rank 6 line says the tap "fires once that
  touch leaves the buffer", but a touch let through joins the tap (no `tap1`) and a touch dropped early still waits
  for the buffer's due end. Its rank 4 line says "as if it had started on the canvas", but the touch is handed over
  at the second touch's time and at its latest point.
- The fix round landed on 2026-12-10 (UTC); the lines keep 2026-12-09, the date format the coordinator asked for.
- The old section's note on §2's table is settled: on `7de5092e` line 102 already says 88 pt with the 12 pt and
  21 pt growth limits.

### R8. Merge-trees

`git merge-tree --write-tree --name-only e66ba015 <ref>`: release 2 (`Kav-1n/release-hf5`, `4323cc33`) gives exit 0,
tree `b01e7ac8`; train 13 (`Kav-1n/train-13`, `77ad71a4`) gives exit 0, tree `ba056180`. Both merge-bases are
`ecd5e991`, the changed files do not overlap, and release 2's `engine.ts` and `types.ts` edits touch no palm, router,
shield or gesture code.

### R9. Gates

- Unit gate: `npx vitest run src/engine src/app/keyboard --maxWorkers=2` gives 58 files, 1217 passed.
- `check-changed.sh -b 9236e97` passes: 20 files changed since `9236e97` (17 code); Prettier, ESLint, `tsc` on ink,
  worker, app and node; `vitest related` gives 79 files, 1500 passed.
- E2E, ticket 202 (01:22 to 01:23 UTC, exit 0, a pristine copy of `e66ba015`): the rank 6 test (`:555`) 10 times on
  webkit-landscape (the builder's 10 runs were on Chromium) gives 10 passed; `-g "rank 3|rank 4|finding 7"` (`:96`,
  `:357`, `:654`) 3 times on chromium-landscape and webkit-landscape gives 18 passed.

### New findings (15 to 21)

#### 15. MINOR: the `onLift` half of finding 5's fix has no test (`5b396aa6`)

- **Where:** `recognizer.ts:813-818`. `onLift` bounds the window by the lift, as `fireTap` does (`:352-356`).
- **Evidence:** M5b (`onLift` window back to `multiFingerArrivalMs`) survives the trio (537 passed). Probe (engine rig,
  Scroll mode): finger 1 taps from 0 to 40 ms; a second 30 pt touch lands at 45 ms, after the lift but while finger 1
  is still in its buffer.

  | Second touch | `e66ba015` | with M5b |
  |---|---|---|
  | rests, lifts at 300 ms | `tap1` | nothing: finger 1's tap is lost |
  | lifts at 90 ms | `tap1`, `tap1` | `tap1` |

- **Why minor:** the code is right, but a regression here would silently lose real taps (rolling taps), which is what
  finding 5 fixed; P3b covers only the `fireTap` half.
- **Fix:** add the two probe cases as tests.

#### 16. NIT: `reclassifyAsPalm`'s event clock has no test, and m10e is not near-equivalent (`d94c5a29`)

- The note calls m10e (`router.ts:924` back to `host.now()`) near-equivalent because `onLift` ignores `t` on a
  cancel. That does not hold: `stepRecognizer` runs `runDeadlines(x, input.t, true)` before the event
  (`recognizer.ts:958`), so a cancel time ahead of the event clock fires every pending deadline first.
- **Probe:** Scroll mode, `menu.context` registered (the default `touch.longPress1`, `src/model/prefs.ts:67`), stamps
  10 min behind `performance.now()`, and a pen down and up 400 ms earlier, so 104.2 pt is a size palm. A still 52.1 pt
  touch grows to 62.5 pt at 60 ms and 104.2 pt at 90 ms, then lifts at 1 s. At `e66ba015`: one size palm, no gesture.
  With m10e: `longPress1`, so the context menu opens under a palm. Control (no growth): the menu opens once at 450 ms
  on both.
- m10e survives the trio (537 passed), including the new late reclassification test (`shieldEngine.test.ts:1241`),
  whose rig registers no long-press action. Add the probe as a test and correct the note.

#### 17. NIT: the chord cancel leaves lifted touches in `palms` (`6956d039`)

- The cancel loop (`shield.ts:463-470`) adds every held touch to `palms` (`:465`), lifted ones too. Their `pointerup`
  has passed, so nothing removes them until `reset()` or the id's next down (`:444`). The trailing rule (`:475`) reads
  `palms.size > 0` as "a palm is down", so it can still suppress a touch within 75 ms of a size palm that has already
  lifted. HF4d's `rejectRelaxed` skips lifted touches (`:677`); pen arrival (`arrive`, before HF4c) adds them as the
  cancel does. No user impact found. Skip lifted touches (`k.ended`) when adding to `palms`.

#### 18. NIT: rank 3 at the pen window's end is unasserted (`a114b21e`)

- The fresh rigs in `shield.test.ts` keep HF4d's boundary touches apart. Together, the strict size palm just inside
  the window's end (2519 ms) makes the touch just outside it (2521 ms) a size palm by rank 3's 75 ms rule. That is
  intended, but no test says so. Add one.

#### 19. NIT: the post-fix E2E gate left out specs that ticket 172 ran

- See R6. Run the full E2E in the release 3 gate, or at least `gestures-hud`, `gestures-keyboard`, `harness`,
  `b13/settings` and the other users of `fingers.ts`.

#### 20. NIT: finding 7's image pinch is still missing

- `c34fdf58` adds the page-gap pinch (passed 3 times on both projects) but no pinch on an image. The rank 6 E2E now
  runs on `page.clock`, so the real timer race is covered only by finding 14's 8 unit tests.

#### 21. NIT: the fix-round note

- `HF4c.md:302` says `NEN_PROP_SEED=1791488126` passed, but no code reads `NEN_PROP_SEED` (`git grep` finds only that
  line), so that run used a random seed. The m10e reason is wrong (finding 16).
- The ADR edits cite lines of the release 1 blob (`bdf55093`, still on this branch). On the integration head
  `7de5092e` §2's last quote line is 91, §3's is 156, the tap sentence is 183, the editor lines are 190 and 191 and
  the log ends at 564. Four sentences are imprecise (R7 notes). The KNOWN_ISSUES line lacks the `- (HF4c)` form and
  calls the buffer 50 ms (it is `grazingMs`, 50 ms by default).

### Kavin's retest steps: what they get wrong or leave out

- **Step 1** has one trap: after a 1 s rest in the box, WebKit will likely show its loupe or select a word before the
  second finger lands (a native long press, **(unverified)**). Judge only the zoom and the absence of strokes there;
  judge the caret and the handles with the immediate pinch.
- **Step 4** is loose: "slightly staggered" should be "the second finger lands within about 60 ms, before the first
  lifts". Expect exactly one undo, never a selection, a text cursor or two single-tap actions.
- **Rolling taps** are missing: one finger taps, a second taps just after the first lifts; both taps must act
  (finding 15).
- **A heel-first pinch** is missing (rank 3's chain): within 1.5 s of a Pencil stroke, put the palm down and pinch at
  once. Expect no scroll and no stray stroke, and possibly no zoom (intended); lift, then pinch with the palm already
  resting: it zooms. Repeat more than 1.5 s after the Pencil with the flat of the hand (only contacts above 112 pt
  count as palm there, by HF4d).
- **A third contact** is missing: a 3-finger tap or swipe on the page never acts as a 2-finger undo or a 1-finger
  scroll; a pinch with a third finger brushing may need a second try (finding 6).
- **The page-gap and image pinches** are missing (finding 7).
- **Step 2** should end with a single tap too (select or insert text), since the ends on tool switch and hidden page
  move the event clock and the pen lockout.
- **Step 3** cannot fail through the shield: while the Pencil is down the router ignores every touch. It still checks
  that the rank 2 revert keeps the stroke whole, so keep it.
- Device `timeStamp` behaviour stays **(unverified)**; no step can show it.

### Commands run (re-check)

- `git worktree add --detach /tmp/hf4c-recheck e66ba015` and `/tmp/hf4c-recheck-e2e` (hard-linked `node_modules`);
  both removed at the end.
- `. scripts/env.sh && nice -n 10 npx vitest run src/engine src/app/keyboard --maxWorkers=2` → 58 files, 1217 passed.
- `npx vitest run src/engine/palm/routerInvariants.test.ts --maxWorkers=2` 5 times → 18 of 18 each; the seed and the
  path replay by editing a copy of that test (`seed`, `numRuns: 10000`, `path`).
- Fail-first: per commit, the commit's checkout with its parent's source files (`git checkout <commit>^ -- <files>`),
  then `npx vitest run <test file> -t <names> --maxWorkers=2`.
- Mutants: text edits in the copy, `npx vitest run <test file>` (and the trio for survivors) `--maxWorkers=2`,
  restored with `git checkout --` and checked clean after each. Probes (log only) appended to a copy of
  `shieldEngine.test.ts`: m10e probe and control, M5b rest and quick cases.
- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 9236e97` in the copy → pass.
- `ci-slot.sh -p 5899 -r /tmp/hf4c-recheck-e2e -F -c 'timeout 1800 dbus-run-session -- sh -c "npm run build:e2e &&
  { npx playwright test e2e/hf4c-notes-gestures.spec.ts -g \"staggered 2-finger tap\" --repeat-each=10
  --project=webkit-landscape --workers=2; …; npx playwright test e2e/hf4c-notes-gestures.spec.ts -g \"rank 3|rank
  4|finding 7\" --repeat-each=3 --project=chromium-landscape --project=webkit-landscape --workers=2; … }"'` → ticket
  202: 10 passed (17.5 s), then 18 passed (34.5 s).
- `git show --remerge-diff a114b21e` compared with `991b7e9`; `git merge-tree --write-tree --name-only e66ba015
  <ref>` for release 2 and train 13 with `git merge-base`; `git show 7de5092e:docs/adr/0006-…`; `git grep
  NEN_PROP_SEED e66ba015`; reads of `git show e66ba015:<file>`.

## Commands run (in `/tmp` copies except the head E2E, the head unit run and git)

- `. scripts/env.sh && nice -n 10 npx vitest run src/engine --maxWorkers=2` (worktree) → 47 files, 907 passed.
- Base copy: `git archive bd8e848` plus the head's `shieldEngine.test.ts`, `shield.test.ts`, `router.test.ts`,
  `gestures/index.test.ts` and E2E spec; `npx vitest run src/engine/palm src/engine/input src/engine/gestures
  --maxWorkers=2` → 13 failed | 472 passed. `npm run build:e2e`, then `E2E_PORT=5899 nice -n 10 dbus-run-session --
  npx playwright test e2e/hf4c-notes-gestures.spec.ts --project=chromium-landscape --workers=2` → 4 failed.
- Worktree: `npm run build:e2e` → exit 0. Three E2E commands as in check 6.
- Mutants: 15 unit runs (table) in `/tmp/hf4c-review-head`. m7, m9a and m9c were each rebuilt (`npm run build:e2e`) and
  run on the hf4c spec, chromium-landscape → 3 passed, 1 rank 6 timing failure; 4 passed; 4 passed.
- Probes (logs only): a copy of the `shieldEngine.test.ts` rig plus probe cases, `npx vitest run
  src/engine/palm/zzReviewProbe.test.ts --maxWorkers=2` in head and base copies (P1–P5, R4, R4N, GHOSTE). Router
  `makeRig` probe (GHOST) appended to a copy of `router.test.ts`.
- `git merge-tree --write-tree --name-only 349c3fa <ref>` ×3; `git revert --no-commit` per cause in a `/tmp` clone;
  `git diff --numstat bd8e848..349c3fa`; secrets grep; file sizes; `ci-slot.sh -s`.
- Delta, in `git archive` copies of `e09e100` and `9236e97`: `npx vitest run src/engine/palm/shieldEngine.test.ts -t
  "stay on the event clock" --maxWorkers=2` (fail-first with `b42c6ef`'s test file → 2 failed | 36 skipped; head → 2
  passed); mutants m10a to m10e, one trio run each; the trio twice at `9236e97` (1 failed | 493 passed, then 494
  passed); `routerInvariants.test.ts` ×3; `npx vitest run src/engine src/app/services/device src/app/keyboard
  --maxWorkers=2` → 59 files, 1181 passed; P1 to P5 at `9236e97` (15 passed, log only).
- Delta probes (log only, appended to a copy of `shieldEngine.test.ts`): the early-stamp probes of finding 11 at
  `e09e100`, `9236e97` and with the re-anchor sketch; the lateness model (192 cases) at both commits; the invariant
  property at 10,000 runs (seed `1791488126`), replayed at `bd8e848`, `349c3fa` and `9236e97` and with
  `PEN_STALE_MS` 1e9.
- `git merge-tree --write-tree 323d655 eee8c87`; `git rev-parse e09e100^{tree}`; `git merge-tree --write-tree
  --name-only 9236e97 <ref>` ×3 with `git merge-base` and `git merge-base --is-ancestor`; `git show 9236e97:<file>`
  reads; the ticket 172 log.
- `ci-slot.sh -p 5899 -r /tmp/hf4c-review-9236 -F -c 'timeout 1200 dbus-run-session -- sh -c "npm run build:e2e &&
  npx playwright test e2e/hf4c-notes-gestures.spec.ts:549 --project=chromium-landscape --repeat-each=10
  --workers=2"'` → ticket 186: 6 passed, 4 failed (52.5 s); the traces of the 4 failures read with Python's `zipfile`.
- Finding 14 probes in the `/tmp` copy of `9236e97` (restored and checked byte-identical afterwards): `+ 2` and `+ 10`
  ms on `scheduleGroup`'s delay, each with and without the `fireTap` sketch, `npx vitest run
  src/engine/palm/shieldEngine.test.ts -t "Rank 6" --maxWorkers=2` plus a gesture-logging probe on a copy of that file
  (late 2: 4 failed, `tap1`, `tap1`; late 10: 3 failed; with the sketch: all passed, `undo2`); the trio with the
  sketch alone → 494 passed.

## Sources

1. W3C, Pointer Events Level 3, "The pointermove event":
   https://www.w3.org/TR/pointerevents3/#the-pointermove-event — fired when a pointer changes coordinates, pressure,
   tangential pressure, tilt, twist, contact geometry or buttons.
2. Apple, `UIResponder.touchesMoved(_:with:)`:
   https://developer.apple.com/documentation/uikit/uiresponder/touchesmoved(_:with:) — called when the location or
   force of a touch changes.
3. WHATWG, DOM Standard, `Event.timeStamp`: https://dom.spec.whatwg.org/#dom-event-timestamp — initialised to the
   relative high resolution coarse time of the event's creation, measured from the global object's time origin.
4. W3C, High Resolution Time, `performance.now()`: https://w3c.github.io/hr-time/#dom-performance-now — the current
   high resolution time, relative to the same time origin.
