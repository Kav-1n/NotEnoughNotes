# T14gh — palm shield fixes for train 14 (T14g, T14h)

Date: 2026-12-10 (UTC). Branch `Kav-1n/t14-palm`, base `1590bcc3` (train 14: train 13 plus C6), worktree
`hf4e-palm` (HF4e's, reused). Builder: Opus; reviewer: gemini-4-neon. Not pushed, not merged.

## Outcome

- **T14g (done).** Pen arrival (`arrive()` in `src/engine/palm/shield.ts`) no longer adds a held touch that already
  lifted to `palms`, so the trailing rule stops counting a finger that has left the glass. Everything else `arrive()`
  does for such a touch stays (its buffered tap is dropped and it is reported as a `'pen'` palm). Unit tests prove it
  and fail on `1590bcc3`'s `shield.ts`.
- **T14h (done).** While a text box's move grip or a resize pill is armed, a touch the palm shield judges a palm (any
  reason: size, lockout, edge, pen arrival, the trailing rule, a chord cancel, `rejectRelaxed`) or lets through only as
  a relaxed touch never moves the box or sets its width and is otherwise ignored: the handle stays armed and the edit
  stays live. A finger tap the shield accepts places the box as before; Pencil, mouse and touches the shield never saw
  are unchanged; one Undo puts the box back. Unit, integration and E2E tests prove it; the integration and E2E tests
  fail on `1590bcc3`.
- Nothing visible changes (no strings, icons, styles or layout), no new dependency, no ADR edited (wording proposed
  below). Bundle against `1590bcc3`: editor chunk +265 B gz, library entry −2 B (cap +307 B each); my first version
  was +525 B on the editor, so `7b526aab` trims it (see Bundle).

## Commits (on `1590bcc3`)

| Commit | Message |
|---|---|
| `6b9da572` | `fix(palm): pen arrival never counts a held touch that already lifted as a palm (T14g)` |
| `86e1d4a0` | `fix(palm): the shield keeps a per-touch verdict for layers that read raw pointer events (T14h)` |
| `dffdd9da` | `fix(text): armed placement ignores a touch the palm shield judged a palm or relaxed (T14h)` |
| `0950ad34` | `test(e2e): a palm or a relaxed touch never places an armed text box; a finger tap does, in one Undo step (T14h)` |
| `7b526aab` | `fix(palm): one verdict source per overlay and leaner verdict bookkeeping keep the editor chunk under its cap (T14h)` |
| (this note) | `docs(notes): T14gh hand-off note (T14g, T14h)` |

## Files changed

| File | Change |
|---|---|
| `src/engine/palm/shield.ts` | T14g guard in `arrive()` (`:421`); T14h `TouchVerdict` type (`:66`), `PalmShieldControl.touchVerdict` (`:127`), the `seen` map (`:210`), `mark`/`report` (`:384-394`), verdict bookkeeping in `touchDown` (start and prune), `touchMove` (relaxed by growth), `reset` (kept), `destroy` (cleared); header and rule-4 docs |
| `src/engine/gestures/touchVerdicts.ts` (new) | Overlay-keyed registry, one source per overlay: `registerTouchVerdicts(overlay, source)`, `touchVerdict(overlay, pointerId)` |
| `src/engine/gestures/index.ts` | Registers the shield's verdicts on the engine overlay (`:128`), unregisters on destroy (`:354`) |
| `src/features/text/controller.ts` | The armed-placement up reads the touch's verdict and returns early for a palm or relaxed touch (`:524-529`) |
| `src/features/text/handles.ts` | `consumeTap` doc only |
| `src/engine/palm/shield.test.ts` | T14g describe (`:945`, 3 tests); T14h describe (`:1142`, 9 tests) |
| `src/engine/gestures/touchVerdicts.test.ts` (new) | 4 tests (registry) |
| `src/engine/palm/shieldEngine.test.ts` | T14h describe on a real engine (`:1863`, 1 test) |
| `src/features/text/integration.test.ts` | 7 T14h tests in the B5 armed-handle block (`:862-1015`) |
| `e2e/t14-palm.spec.ts` (new) | 2 tests (move grip; right resize pill) |
| `docs/notes/T14gh.md` (new) | This note |

No `e2e/support` helper changed. I did not touch `e2e/hf4d-pen-window.spec.ts` or `e2e/gestures-touch.spec.ts` (T14t).

## T14g — pen arrival and a held touch that already lifted

**Change.** `arrive()` (the pen touched down or started hovering) moved every touch in `touches` into `palms`,
including a held touch whose finger had already lifted (`ended` is set only on held touches in `touchEnd`). The
trailing rule (`palms.size > 0 && e.t - lastSizeRejectT <= multiFingerArrivalMs`) then judged a new finger as a palm
because of a finger no longer on the glass. `arrive()` now adds to `palms` only `if (!k.ended)`, the guard HF4e item
17 put on the chord-cancel paths.

**Kept for such a touch:** `hooks.reject(k.id)` (its buffered tap is dropped: B12-fix ruling 1, a tap the Pencil
interrupts never fires), removal from `touches` and its group, and `onPalm('pen', id)`.

**Decision: `onPalm('pen', id)` still fires for a finger that already left the glass.** `onPalm` reports a
rejection, not a contact on the glass: the touch is still rejected (its buffered tap is dropped), and the Test Pad chip,
the HUD and the gesture snapshot should say why its tap never fired. HF4e item 17 (chord cancel) and `rejectRelaxed`
already report lifted touches the same way; only `palms` means "a palm still on the glass", and that is what the
guard fixes.

**Tests** (`shield.test.ts`, describe `[GEST-1] palm shield: rule 4 and a held touch that already lifted (T14g)`):

1. and 2. (`down`, `hover`): a 41.7 pt finger lifts after 20 ms, still held in the 50 ms grazing buffer; the pen
   touches down (or hovers) 10 ms later, so the finger's buffered tap is dropped and reported as a `'pen'` palm. 400 ms
   later a 104.2 pt palm lands (size palm) and lifts after 10 ms; a finger landing 30 ms after the palm (inside the
   75 ms trailing window, no palm on the glass) is held and let through (`'hold'`), not rejected by the trailing rule.
3. A held touch and a live touch still down at pen arrival both become palms, stay palms while down and feed the
   trailing rule until they lift; once every palm has lifted, a new finger is judged on its own.

**Fail-first:** with `1590bcc3`'s `shield.ts` swapped in, tests 1 and 2 fail (`AssertionError: expected 'reject' to
be 'hold'`, `shield.test.ts:968`); test 3 passes (it guards the unchanged part).

## T14h — armed text-box placement asks the palm shield

**Problem.** B5's armed placement (move grip or resize pill; the next quick single touch, lifted within 500 ms and
moved under 10 px, places the box) listens to raw capture-phase `document` pointer events
(`src/features/text/controller.ts`, listeners at `:556-558`) and never asked the palm shield, so a palm brushing the
glass moved the box or set its width (`docs/KNOWN_ISSUES.md` "(B5, HF4d review, HF4e)").

**Design.**

- **The verdict lives in the shield.** `createPalmShield` keeps `seen: Map<pointerId, TouchVerdict>`. A touch enters
  it at its down as `'finger'`; `mark` raises it to `'relaxed'` (relaxed at down, or relaxed by growth on a move) or
  `'palm'`, never lowers it (`palm` > `relaxed` > `finger`; a palm stays a palm). Every `onPalm` call goes through one
  `report()`, so every way a touch becomes a palm (`reject()` for size, lockout, edge and the trailing rule; growth;
  chord cancel; pen arrival; `rejectRelaxed`) marks it. The shield exposes it as
  `PalmShieldControl.touchVerdict(id)`: `TouchVerdict | null`, `null` for an id it never saw (mouse, pen, or a touch
  that never reached the router).
- **Retention.** The verdict outlives the touch's up until the next touch lands. At each touch down the shield drops
  the entries of touches that are neither tracked in `touches` nor a palm still down in `palms`, which is exactly the
  set of touches that have ended (or that `reset()` let go): a lifted held touch stays in `touches` until its group
  goes, so a chord cancel or pen arrival that drops it later still raises its verdict. `reset()` clears `touches` and
  `palms` but keeps `seen` (readable until the next down, then pruned); `destroy()` clears it. A reused id starts over
  at its down. This rule replaced an explicit per-entry `ended` flag in the size fix (same answers, less code).
- **A narrow typed way to ask.** `src/engine/gestures/touchVerdicts.ts` is an overlay-keyed registry, the pattern of
  `tapOwners.ts`: `installGestures` registers `shield.touchVerdict` on `env.overlay`; a feature calls
  `touchVerdict(ctx.overlay, pointerId)` and gets `'palm' | 'relaxed' | 'finger' | null`. Features never see the shield
  or its internals, and the engine still imports no feature (ADR-0002 §2). One engine has one shield, so an overlay
  has one source: a later registration replaces the earlier one, and an unsubscribe removes only its own source. The
  source is the shield's map lookup, which cannot throw, so there is no try/catch (kept small on purpose: see Bundle).
- **The text controller asks on the up.** In `onPointerUp`, after the placement's own pointer and session checks, a
  touch reads its verdict inline and returns before `consumeTap` when it is `'palm'` or `'relaxed'`: the handle stays
  armed, `placing` is cleared as before, nothing else changes. Pencil and mouse never ask; a touch with no verdict
  (`null`) places as before.

**Event order.** The controller's `document` capture listeners run before the router's viewport listeners, so at a
touch's down the shield has not judged it yet, and `arrive()` (or growth, or a chord cancel) can make it a palm after
its down. The controller therefore reads the verdict when the tap ends. At that point the shield normally has not seen
the up yet (the verdict is still live); when the router's window-capture fallback routes an up first, the verdict
outlives the up until the next touch lands, so the answer is the same either way (integration tests cover both
orders).

**Tests.**

- `shield.test.ts` (9): `null` for unseen, mouse and pen ids; a finger verdict kept past its up and release until the
  next touch lands; palm at the down (size, lockout, edge, the trailing rule) and after it (growth, pen hover, pen
  down, `rejectRelaxed`), all kept after the up; chord cancel of held fingers, lifted or down; a lifted finger the
  buffer still holds keeps its verdict when another touch lands and becomes a palm at pen arrival; relaxed at the down
  and by growth, then `rejectRelaxed` makes it a palm, and strict limits inside the pen window; reused ids and `reset`;
  `destroy`.
- `touchVerdicts.test.ts` (4): `null` without a source; the source is asked at every call (finger, relaxed, palm)
  and unsubscribe ends the answers; sources are kept per overlay; a later source replaces the earlier one, the earlier
  unsubscribe leaves it alone, and a second unsubscribe is safe.
- `shieldEngine.test.ts` (1): on a real engine the overlay answers palm for a 125 pt contact through its up, finger
  for a fingertip (the palm forgotten at its down), palm for a finger the Pencil hovers in on, and `null` after
  destroy.
- `integration.test.ts` (7, real engine plus B5 controller, move grip armed): a 125 pt palm never moves the box and
  the grip stays armed, with the shield seeing the up last or first (2), then a fingertip places it and one
  `history.undo()` restores it; a finger the Pencil hovers in on mid-tap; a relaxed 93.8 pt touch; a verdict that turns
  palm or relaxed between the down and the up (a fake source) blocks, finger places; pen and mouse taps place without
  asking (2).
- `e2e/t14-palm.spec.ts` (2, landscape touch projects; skips `webkit-portrait` as the other touch specs do): (a) move
  grip armed: a 115 × 125 `palmContact` (the gesture snapshot reports a `'size'` palm for pointer 301) and then a
  93.8 pt relaxed tap leave the box in place, the grip `aria-pressed="true"` and the edit live; a 41.7 pt fingertip tap
  moves it and disarms the grip; one toolbar Undo puts it back. (b) The same with **Resize text box from the right**
  and the box width. WebKit sends the contact size (the `'size'` check passes there), so nothing is skipped on
  `webkit-landscape`.

**Fail-first.**

- Integration, with `1590bcc3`'s `controller.ts` swapped in: 5 fail (both palm-sized, pen hover mid-tap, relaxed,
  verdict flip) with `expected { x: 324.4828, y: 479.90266666666673 } to deeply equal { x: 61.77066666666667, y:
  60.167 }`; the pen and mouse tests pass (unchanged paths).
- E2E, on a fresh detached worktree of `1590bcc3` in `/tmp` (only `e2e/t14-palm.spec.ts` copied in, its own
  `build:e2e`), `chromium-landscape`: both tests fail right after the palm: (a) `x` 452.11 instead of 159.99 (the palm
  moved the box 292 px), (b) width 286.47 instead of 136.49 (the palm widened it 150 px). A probe copy without the
  palm step fails the same way on the relaxed tap (`x` 452.11 instead of 159.99), so each step catches the bug on its
  own. The `/tmp` worktree was removed afterwards.

## Runs

Every shell ran `. scripts/env.sh` first.

| Run | Result |
|---|---|
| `check-changed.sh -b 1590bcc3` while building (Prettier and ESLint on changed files, incremental `tsc`, `vitest related`), on `0950ad34`'s sources | PASS: 86 test files, 1336 tests |
| `check-changed.sh -b 1590bcc3` on the size fix, before commit | ESLint and the four `tsc` projects passed; `vitest related` 86 test files, 1334 tests passed (two fewer: the registry tests went from 6 to 4); Prettier asked to wrap the new prune loop in `shield.ts`, which I put in braces before committing `7b526aab` |
| `check-changed.sh -b 1590bcc3 -V` on `7b526aab` (no source change since `vitest related`, only the braces) | PASS: Prettier, ESLint, four `tsc` projects |
| T14g fail-first: `vitest run src/engine/palm/shield.test.ts -t "T14g"` with `1590bcc3`'s `shield.ts` swapped in | 2 failed as intended (`down`, `hover`), 1 passed (still down); the T14g tests are unchanged since |
| T14h fail-first: `vitest run src/features/text/integration.test.ts -t "T14h"` with `1590bcc3`'s `controller.ts` swapped in | 5 failed as intended, 2 passed (pen, mouse) |
| T14h E2E fail-first: `e2e/t14-palm.spec.ts` on a `/tmp` worktree of `1590bcc3`, `chromium-landscape` | 2 failed as intended (above) |
| Queued gate 1 without E2E (`ci-slot.sh -p 5957`, ticket 276, on `0950ad34`, 11:19-11:54 UTC) | Every step passed: `format:check`; `lint`; `typecheck` (4 projects); `tokens:check` 320/320; `test:coverage` 431 files passed, 1 skipped, 5798 tests passed, 2 expected fail, 3 skipped; `build`; `check:dist` 409 files, CSP OK; `check:bundle` within its budgets; `check:deps` 597 packages; `audit` 0 production vulnerabilities (4 moderate dev-only, `glob`/`minimatch` via `workbox-build`/`vite-plugin-pwa`, as at `1590bcc3`). But the editor chunk was **+525 B gz** against `1590bcc3`, over this task's +0.3 KB cap, so I trimmed the code (`7b526aab`, see Bundle) |
| Queued gate 2 without E2E (ticket 285, on `7b526aab`, 12:37-13:05 UTC): run again because the source changed after gate 1 | `format:check`, `lint`, `typecheck` (4 projects), `tokens:check` 320/320, `build`, `check:dist` (409 files, CSP OK), `check:bundle` (initial 195.6 KB, editor 248.0 KB, precache 10.09 MB, all PASS), `check:deps` (597 packages) and `audit` (0 production vulnerabilities, the same 4 moderate dev-only) passed. **`test:coverage` failed on one test outside this task:** 430 files passed, 1 failed, 1 skipped; 5795 tests passed, 1 failed, 2 expected fail, 3 skipped (two tests fewer than gate 1: the registry tests went from 6 to 4). The failure is the fast-check property "property 2 (idempotence)" in `src/engine/selection/guides.test.ts` on a random subnormal input (open issue 6). Because a test failed, Vitest printed no coverage report, so Coverage below comes from gate 1 |

**E2E, direct, one spec per run** (`E2E_PORT=5958 timeout 900 nice -n 10 dbus-run-session -- npx playwright test
<spec> --project=<p> --workers=2 --reporter=line`), all against one `npm run build:e2e` of `7b526aab` (12:06 UTC; no
source change since), 12:07-12:15 UTC, no retries or flaky results. The same 12 runs on a `build:e2e` of `0950ad34`
(11:16 UTC, before the size fix) gave the same pass and skip counts.

| Spec | `chromium-landscape` | `webkit-landscape` |
|---|---|---|
| `e2e/t14-palm.spec.ts` (new) | 2 passed (6.2 s) | 2 passed (7.2 s) |
| `e2e/hf4d-pen-window.spec.ts` | 2 passed (1.7 min) | 2 passed (50.8 s) |
| `e2e/hf4c-notes-gestures.spec.ts` | 5 passed (16.1 s) | 5 passed (15.0 s) |
| `e2e/gestures-touch.spec.ts` | 19 passed (1.6 min) | 18 passed, 1 skipped (1.2 min) |
| `e2e/b5-text.spec.ts` | 12 passed (33.6 s) | 12 passed (34.2 s) |
| `e2e/c2b-text-canvas.spec.ts` | 3 passed, 1 skipped (18.9 s) | 4 passed (41.6 s) |

Both skips are the specs' own project rules, unchanged at `1590bcc3`: the CDP-touch test in `gestures-touch` runs on
Chromium only, and the C2b timing row runs on `webkit-landscape` only.

## Coverage

Gate 2 printed no coverage report (one unrelated test failed, and Vitest writes the report only when every test
passes), and a new coverage run could not get a queue slot before the deadline (both slots busy and three tickets
waiting at 13:06 UTC). The figures below are from gate 1's full-suite `test:coverage` on `0950ad34`. `7b526aab` only
removed code from these files (the ranking table, the try/catch, the `ended` flag with `noteEnded`, the `notAFinger`
helper); its new expressions (`?.`, `??` and the replace check in `touchVerdicts.ts`) are exercised by
`touchVerdicts.test.ts` and the integration tests, but coverage on `7b526aab` itself was not measured. Reference:
train 13's CI (`train13-20261210-085436.log`); these folders did not change between train 13 and `1590bcc3`.

| Folder or file | Stmts | Branch | Funcs | Lines | Train 13 (Stmts / Branch / Funcs / Lines) |
|---|---|---|---|---|---|
| `src/engine/palm` (`shield.ts`) | 98.36 | 93.95 | 98.14 | 99.34 | 98.25 / 92.92 / 98 / 99.31 |
| `src/features/text` | 93.14 | 82.02 | 92.57 | 95.87 | 93.18 / 82.01 / 92.55 / 95.86 |
| `src/features/text/controller.ts` | 91.39 | 82.77 | 89.04 | 95.71 | 91.29 / 82.46 / 88.88 / 95.66 |
| `src/features/text/handles.ts` | 95.81 | 84.92 | 100 | 99.39 | 96.33 / 85.71 / 100 / 99.39 |
| `src/engine/gestures` | 96.83 | 92.79 | 99.36 | 98.69 | 96.72 / 92.56 / 99.35 / 98.64 |
| `src/engine/gestures/touchVerdicts.ts` (new) | 100 | 100 | 100 | 100 | none |

The ADR-0007 §4 folder thresholds (engine and features: 75 % lines, 65 % branches) hold with room. `handles.ts`
changed only in a doc comment, yet shows one statement and one branch fewer than train 13 (same uncovered line, 44).
I did not find which statement it is, so the cause is **unverified**. The only behaviour change near it is that a touch
the shield judged palm or relaxed now returns before `consumeTap`; the existing tests' touches are fingertip-sized or
never reach the shield, so I expect no effect from that, and this row has moved between earlier CI runs (95.55 / 84.34
on trains 10-12 and the release hot fixes, with an older `handles.ts`; 96.33 / 85.71 on train 13). A reviewer with a
coverage slot can compare the HTML report against `1590bcc3`.

## Bundle

`check:bundle` sums the gzip-9 size of each JS file (`scripts/check-bundle.ts`); the task's cap is +0.3 KB gz
(+307 B) for the editor chunk and the library entry against `1590bcc3`.

| Build | Library entry (gz) | Editor chunk (gz) | `touchVerdicts-*.js` (gz) |
|---|---|---|---|
| `1590bcc3` (base) | 200,323 B | 253,648 B | none |
| `0950ad34` (gate 1) | 200,314 B (−9 B) | 254,173 B (**+525 B, over the cap**) | 344 B |
| `7b526aab` (final) | 200,321 B (−2 B) | 253,913 B (**+265 B**, 0.26 KB) | 124 B |

Why the first try was over: rolldown ships `src/engine/gestures/touchVerdicts.ts` as its own chunk, because both the
engine chunk (`touchDetails-*.js`, which also holds `tapOwners` and the shield) and the text chunk import it, and the
text chunk also loads where the engine does not (PDF, the welcome content, the settings toolbar). A separate chunk pays
its own gzip and module overhead, so every byte in it counts. `7b526aab` keeps the behaviour and trims the code: one
source per overlay (no ranking table, no try/catch: the shield's source is a map lookup), a plain
`Map<pointerId, TouchVerdict>` in the shield pruned at the next touch down instead of an `ended` flag per entry, and an
inline verdict check in the controller. The minified chunk is now
`var e=new WeakMap;function t(t,n){return e.set(t,n),()=>{e.get(t)===n&&e.delete(t)}}function n(t,n){return e.get(t)?.(n)??null}export{n,t};`
(139 B raw). Avoiding the chunk altogether would need a change outside this task's files (an `EngineExtensionContext`
member or app-layer glue), so I did not. Gate 2's `check:bundle` on `7b526aab` confirms the final row: initial
195.6 KB (200,321 B), editor 248.0 KB (253,913 B), precache 10.09 MB, all within their budgets.

## Open issues and limitations (unchanged behaviour, not fixed here)

1. **A palm resting first blocks a finger tap.** A palm already down when a finger taps makes the finger a second
   pointer, and the second-pointer rule (`controller.ts:472-476`) cancels the placement, as before T14h. Lifting the
   palm and tapping again works. A palm-aware second-pointer rule (ignore pointers the shield judged palm) is a
   possible follow-up.
2. **A palm landing during a finger tap cancels it** (same rule): the finger must tap again.
3. **Late verdicts after a placed tap.** Placement happens on the up (WCAG 2.5.2). A pen arrival or chord cancel that
   lands after a quick finger's up but inside its 50 ms grazing buffer makes that finger a palm too late to stop the
   placement; Undo restores. Holding the placement for the buffer would make every tap 50 ms slower; I left it.
4. **A system `pointercancel` is not a palm.** Held fingers discarded by a cancel keep `'finger'`; a cancelled touch
   never reaches the placement's up path anyway.
5. **Pointer-id reuse by a touch the shield never sees** could read a previous touch's verdict until the next touch
   the shield sees lands. iPadOS gives each touch a new id, and the entry is pruned at every shield touch down, so this
   is theoretical.
6. **An unrelated flaky property test failed in gate 2.** `src/engine/selection/guides.test.ts` "property 2
   (idempotence)" (C4, ADR-0007 §4) draws random doubles with no fixed seed. In gate 2 fast-check found a subnormal
   counterexample (seed `-590938658`, path `92:1:1:1:1:3:5:6:6:8:9:9:9:9:6:6:8:0:6:0`): box `x` = 5e-324, page guides
   at -2e-323 and 0, threshold 2e-323; the second snap reports the guide at -2e-323 where the first reported 0. It is
   not caused by this task: `src/engine/selection`, `src/ink`, `src/lib/pure/geometry.ts`, `src/engine/input/config.ts`
   and `src/engine/types.ts` (everything `guides.ts` imports) are unchanged since `1590bcc3`, `snapBoxMove` is a pure
   function of its inputs, and the same test passed in gate 1 with another seed. I did not replay the seed (Vitest
   has no CLI flag for a setup file, and editing the test is outside this task).

## H1 rows (draft for `docs/IPAD_CHECKLIST.md`, Session 3)

Numbered after `S3-14`, the last Session 3 row at `1590bcc3`; renumber if other train-14 rows land first. Kavin's
iPad Air (5th generation) has no Pencil hover, so step (d) of `S3-15` applies only to a hover-capable iPad.

| Step ID | Requirement & `KNOWN_ISSUES.md` Reference | Action & Pass Criterion | Safari Tab | Home Screen App | Pass / Fail & Notes |
|---|---|---|---|---|---|
| **`S3-15`** | **A palm never places an armed text box (`T14h`)** (`TXT-1`, `GEST-1`, [docs/adr/0006-input-gestures-platform-bridge.md §2](./adr/0006-input-gestures-platform-bridge.md), `KNOWN_ISSUES.md` `(B5, HF4d review, HF4e)`, [docs/notes/T14gh.md](./notes/T14gh.md)) | Insert a text box, type a word, and tap its **Move text box** grip so it shows armed. (a) Tap the side of your hand (little finger to wrist) flat on the page away from the box: down and up within half a second, without sliding (a longer or sliding touch never placed the box, even before T14h; a fingertip-sized brush is a finger and may place it). **Pass:** the box stays, the grip stays armed and the text cursor stays in the box. Repeat 5 times. (b) Tap once with a fingertip elsewhere on the same page. **Pass:** the box moves there; tap **Undo** once: it returns. (c) Arm **Resize text box from the right** and tap the side of your hand flat to the right of the box. **Pass:** the width stays and the pill stays armed; then tap a fingertip there: the width changes, and one **Undo** restores it. (d) Only on an iPad and Pencil with hover: arm the grip, hold the Pencil just above hover range, then put a fingertip down, lower the Pencil tip into hover range and lift the finger, all within half a second. **Pass:** the box stays. | | | |
| **`S3-16`** | **A finger that lifted before the Pencil arrived is not a palm afterwards (`T14g`)** (`GEST-1`, [docs/adr/0006-input-gestures-platform-bridge.md §2](./adr/0006-input-gestures-platform-bridge.md), [docs/notes/T14gh.md](./notes/T14gh.md)) | In Scroll mode with a pen tool: tap a fingertip very quickly and touch the Pencil down on the page as the finger lifts (the Pencil leaves a dot), lift the Pencil, wait half a second, then tap with two fingers. **Pass:** the first 2-finger tap undoes the dot; nothing else was undone or selected by the quick finger. Repeat 5 times. This is a regression check: the exact T14g case (a finger that lands within 75 ms of a palm that has already lifted) is too fast to time by hand, and `shield.test.ts` covers it. | | | |

## Proposed ADR-0006 wording (not applied)

- §2 rules table, **Pen arrival** row (`:138`): append "A held touch whose finger already lifted is still dropped
  with its buffered tap and reported as a `'pen'` palm, but it is not on the glass, so it is not counted as a palm
  afterwards (no trailing rule from it; T14g)."
- §2 rationale, new bullet after **Reclassification**: "**Layers that read raw pointer events** (B5's armed text-box
  placement listens to the document in the capture phase) ask the shield's per-touch verdict (`touchVerdict`: palm,
  relaxed or finger, through `engine/gestures/touchVerdicts.ts`, keyed by the engine overlay) when their gesture ends.
  A palm (any reason, judged at any point since the touch's down) or a relaxed touch never does what only a finger tap
  may do. The verdict stays readable after the up until the next touch lands (T14h)."

## Recommended follow-ups

- A palm-aware second-pointer rule for armed placement (open issue 1): a pointer the shield judged a palm should not
  cancel a finger's placement. Needs its own ruling (it changes what a resting hand does).
- `docs/KNOWN_ISSUES.md` "(B5, HF4d review, HF4e)" (`:1260-1269`) can be closed or reworded to the limitations above
  (coordinator-owned).
- Open issue 6: give the C4 snap property tests a fixed seed or keep their arbitraries away from subnormal doubles
  (or make the tie-break between equally near guides stable), so a random draw cannot fail an unrelated gate. Owner:
  whoever owns `src/engine/selection` (not this task).
