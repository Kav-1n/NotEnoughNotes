# HF4d review: pen-window palm policy, standalone for release 2

- Reviewer: Opus, Orca worker (task `task_b57b6bbd0b70`). Review only: no product code or tests were changed.
- Branch `Kav-1n/ipad-hotfix-4d-review` (made at `31088df`); this note is the only file committed.
- Phase 1 reviews standalone HF4d at `31088df`, range `eee8c87..31088df`: `e95b345` feat, `8da733b` tests,
  `2801547` note, `c8393fd` R1, `b8eb6ba` R2, `31088df` note. Phase 1 written 2026-12-10 00:10 UTC.
- Phase 2 was re-scoped by the coordinator at 2026-12-09 23:55 UTC: HF4c does not ship in release 2, so phase 2
  reviews `ecd5e99` (`Kav-1n/ipad-hotfix-4d-solo`, `31088df` plus the Test Pad fix) instead of the HF4c merge
  (`991b7e9`, `26d5b998`). That merge will be reviewed again after HF4c's fix round.
- Grades: **blocker** stops the release; **major** must be fixed before merge; **minor** should be fixed soon but
  does not stop the release; **nit** is optional.

## Phase 1: standalone HF4d (`31088df`)

**VERDICT: FIX NEEDED. 0 blockers, 1 major, 4 minors, 6 nits.**

The only major is finding 1: two Test Pad unit tests fail at `31088df`. It is fixed by `ecd5e99` (patch-identical
to `ed63a432`), which is the commit release 2 ships, and phase 2 verifies the fix. Nothing else in phase 1 should
stop release 2: the policy code matches the task and the proposed ADR amendment, every mutant of the new rules is
caught except T1 (finding 3) and the equivalent W0, and the HF4d E2E gates pass on chromium-landscape,
webkit-landscape and webkit-portrait.

### Findings

**1. MAJOR (open at `31088df`, fixed by `ecd5e99`): two Test Pad unit tests fail under the new policy.**
- Where: `src/app/keyboard/testPad.test.ts:281` ("lights chips from real touch input and writes nothing anywhere":
  `expect(count('palm')).toBe(1)` receives 0) and `:493` ("names each contact's claim and keeps a lifted contact
  listed for 1.5 s": `until(() => contact(54)?.claim === 'palm')` times out at `:94`).
- Evidence: `npx vitest run src/engine src/app/keyboard/testPad.test.ts --maxWorkers=2` at `31088df` gives
  2 failed, 925 passed (927). Both tests put a 100 pt touch down with no pen in Scroll mode. HF4d now accepts it as
  a relaxed touch (100 ≤ 112 pt), so the Palm chip never lights. The Test Pad mounts a real engine with the same
  shield: the policy works and the tests are stale.
- Why the gate missed it: the note's gate ran `check-changed.sh -b eee8c87 -V` (`-V` skips `vitest related`) and
  `npx vitest run src/engine src/app/services/device`, which leaves out `src/app/keyboard`.
- Fix: `ecd5e99` (the 100 pt contact is now checked as a relaxed scroll, and the palm cases use 115 pt). Verified in
  phase 2. For later palm changes, run `check-changed.sh` without `-V`.
- Commit: tests `8da733b`; fixed by `ecd5e99`.

**2. MINOR: case 9 of the 10× real-size E2E has only 10 ms of margin on the 150 ms early window.**
- Where: `e2e/gestures-touch.spec.ts:827-834` (case 9, added in `b8eb6ba`, R2).
- Evidence: the 104.2 pt move is sent after two page timers (75 ms, then 65 ms), about 140 ms after down. The shield
  counts a move as early while `e.t - k.startT <= 150` (`shield.ts:456`). If the timers run more than 10 ms late,
  which is easy on a loaded runner, the move is late: the cap is 88 + 21 = 109 pt, 104.2 pt passes, no palm is
  reported and the poll at `:834` fails. A late timer can only fail the case, never pass it wrongly. It passed in
  all my runs and caught mutant `dE` (85.33 pt left). The touch lands about 960 ms after the pen line (page clock:
  pen end 79 859 ms, palm 80 960 ms), so the 1500 ms window margin is about 540 ms, which is enough.
- Fix: `waitBeforeMs: 30` on the 104.2 pt step at `:831` (about 105 ms, 45 ms of margin), then re-run `dE` to check
  that case 9 still fails without the early rollback.

**3. MINOR: no test pins the router's relaxed-interceptor guard for taps (mutant T1 survives).**
- Where: `src/engine/input/router.ts:641-648`. The tests that reach it all drag: `shieldEngine.test.ts:873-884`
  ("rejects a relaxed touch on the real selection interceptor…") and `e2e/hf4d-pen-window.spec.ts:297`.
- Evidence: with T1 (the `isRelaxed` check skipped, so the interceptor claim proceeds) the 927 unit tests give the
  same result as with no mutant. A drag is still caught by the shield's move rule (`shield.ts:464-470`: a relaxed
  touch in a live claim becomes a size palm), so for a relaxed touch that never moves, the router check is the only
  guard. By code reading (not probed), such a tap can edit through a claim: Move here places the selection
  (`selection/claims.ts:72-83`, `selection.moveTo`), an armed vertex is placed, and a lasso tap selects, runs tap
  handlers or clears (`claims.ts:19-20`).
- Fix: a shieldEngine test with Move here armed: a 104.2 pt tap (down and up, no move) outside the window gives
  `r.palms()` equal to `[{ reason: 'size', pointerId: 1 }]`, no `selection.moveTo` and unchanged bounds. T1 must
  fail it.
- Commit: `8da733b` (or a follow-up test commit).

**4. MINOR: the draft known-issue entry says only iPads without hover are affected; every iPad is.**
- Where: `docs/notes/HF4d.md:163-167`.
- Evidence: pen arrival undoes a palm's camera claim only while the claim is younger than `penArrivalMs` (750 ms,
  `shield.ts:377`), and hover counts as arrival. On a hover iPad, a hand that starts moving the page more than
  0.75 s before the Pencil comes into hover range also becomes a palm without a snap-back. The clock starts when the
  hand starts moving the page, not when it lands.
- Fix (proposed text): "**A resting hand can leave a small scroll (HF4d).** Outside the 1.5 s pen window in Scroll
  mode, a hand contact up to 112 pt can scroll or zoom the page (never ink, tap, hold, undo or move a selection). If
  it starts moving the page more than 0.75 s before Apple Pencil touches down or hovers, it becomes a palm when the
  Pencil arrives, but the page is not moved back."
- Commit: note (`2801547`); the coordinator applies it to `docs/KNOWN_ISSUES.md`.

**5. MINOR: the retest steps can give a false "not fixed" on a hover iPad.**
- Where: `docs/notes/HF4d.md:169-181`.
- Evidence: steps 1, 3, 4 and 5 say "wait 2 seconds" but not where the Pencil is. A Pencil held in hover range keeps
  the window open (`shield.test.ts`, "treats pen hover as a pen event for the pen window"), so flat fingers stay
  strict and step 1 looks like the old bug. In step 3, a whole palm over 112 pt is rejected at once, so a page that
  never moves is also a pass.
- Fix: begin steps 1, 3, 4 and 5 with "Put Apple Pencil down on the table, or hold it well away from the screen";
  step 3 passes when "the page does not move, or it moves and snaps back".
- Commit: note.

**6. NIT (item 7): the proposed Contact size helper copy needs plainer words.**
- Where: `docs/notes/HF4d.md:157-159` (proposal only; nothing shipped).
- My view: "Strict limit" does not say what the slider does. "112 pt" is acceptable here, because this advanced
  group already shows slider values in pt. The copy leaves out the 1.5 s after writing, and that a Pencil near the
  screen counts. "For moving the page only" is right and worth keeping.
- Offer: "Larger touches count as your resting hand while Apple Pencil is on or near the screen, for 1.5 seconds
  after, and whenever One-finger drag is set to Draw. At other times, flat fingers up to 112 pt can still scroll
  and zoom, but never tap, select or edit."
- Any change goes through the content rules and Kavin; HF4d does not need it.

**7. NIT: the engine test "keeps Draw mode strict outside the pen window" passes without the Draw guard (M3).**
- Where: `src/engine/palm/shieldEngine.test.ts:701` (`8da733b`).
- Evidence: under M3 the 104.2 pt touch is accepted and claims the pen tool, then its first move (above the 100 pt
  early cap) is reclassified by the claimed-growth rule, so no stroke is drawn either way. M3 is still caught by
  three other tests (`index.test.ts` clamp test, shield "tracks relaxed state…", shieldEngine P5b).
- Fix: use 95 pt. Draw mode rejects it at down; under M3 it would be relaxed, stay under the early cap and draw.

**8. NIT: the 10× E2E palm asserts do not say which touch was rejected.**
- Where: `e2e/gestures-touch.spec.ts:706, 720, 819, 834`.
- Evidence: each polls only `lastGesture.kind === 'palm'`. Case 6's poll is already true from case 5's palm before
  case 6 runs (logged: case 5 pointer 700, case 6 pointer 710), so only its `topPt` check guards it. The detail
  carries the reason and pointer id, and `:980` already asserts both.
- Fix: `await expect.poll(async () => (await lastGesture(page))?.detail).toMatchObject({ reason: 'size',
  pointerId: 710 })`, with 700, 710, 730 and 740 for cases 5, 6, 8 and 9.

**9. NIT: the note's results and mutant table predate R1 and R2.**
- Where: `docs/notes/HF4d.md:116-134`.
- Evidence: 922 tests at 23:17 UTC, 923 at `31088df` (G1 came with `c8393fd`); M1 now fails 22 tests, not 21;
  the gate skipped Vitest (finding 1).
- Fix: refresh the results lines when the note is next edited.

**10. NIT: `src/engine/palm/shield.ts:5` is 126 characters** (header comment from `e95b345`; its neighbours are at
most 118). Wrap it.

**11. NIT: the content audit says it covers every path, but B5's armed text-box placement skips the shield.**
- Where: `src/features/text/controller.ts:378-407`: raw document `pointerdown`/`pointerup` listeners; a quick
  primary touch while the handle is armed calls `consumeTap` with no palm check.
- This is older than HF4d, which ignored palm size here before too, so HF4d makes nothing worse.
- Fix: name it in the audit, and open a follow-up to route armed placement through the palm verdict.

### Observation for the HF4c re-merge (not graded)

- Standalone is safe with a Pencil held still. The shield forgets a silent pen after `PEN_STALE_MS` (2 s,
  `shield.ts:176`, `:314-317`), which would reopen relaxed limits, but the router's `penDownCount > 0` lockout
  (`router.ts:627`) has no expiry at `31088df`, so every touch is ignored while the Pencil is down.
- HF4c's router stale-pen expiry (`b72bfd0`) removes that backstop. When HF4c comes back, check that a palm of
  88–112 pt resting while the Pencil is held still for more than 2 s cannot scroll the page.

### Mutation table

Mutants are switched at run time (`HF4D_MUT`) in a `/tmp` copy of `31088df`, so one build serves every E2E run.
Unit runs: `src/engine` plus `testPad.test.ts` (927 tests), net of the 2 Test Pad failures of finding 1, which
fail under every mutant except M2. E2E runs: chromium-landscape, `--workers=2`, port 5955.

| Mutant | Change | Unit failures | E2E |
|---|---|---|---|
| M1 | `canRelax` ignores the window | 22 (shield 16, engine 6) | caught: case 5 `:234`, `drag1`, not `palm` |
| M2 | `canRelax` always false | 7 (shield 5, engine 2) | caught: `hf4d-pen-window.spec.ts:156`, 0 pt |
| M3 | Draw guard removed | 3 (index 1, shield 1, engine 1) | not run |
| M4 | relaxed cap `Infinity` | 8 (index 1, shield 7) | not run |
| M5 | recogniser ignores relaxed members | 3 (engine) | caught: test 2 `:351`, the hold undid both strokes |
| W1 / W2 | window edge `+2 ms` / `-1 ms` | 2 / 2 (shield ±1 ms and hover tests) | not run |
| W0 | `<=` instead of `<` at the edge | survives: tie at exactly 1500 ms, no effect | not run |
| H | hover not a pen event | 1 (shield hover test) | not run |
| L | no latch: `outsideWindow` recomputed on move | 2 (shield latch test, engine G1) | not run |
| Kd / Km | relaxed not set at down / on move | 4 / 2 (shield, engine tap and hold blocks) | not run |
| G | claimed-growth rule ignores `isClaimed` | 2 (shield, engine interceptor) | not run |
| T1 | router skips the relaxed check | **survives** (finding 3) | not run |
| T2 | router cancels the claim, routes a gesture | 1 (engine interceptor) | caught: test 2 `:372`, `drag1` |
| R1x | R1 age guard bypassed while early | 1 (engine G1) | not run |
| d | no rollback on move | 7 (shield 5, engine 2) | caught: case 8 `:821`, 85.33 pt left |
| dE / dL | no rollback when early / late | 5 / 2 | caught: case 9 `:836` / case 8 `:821`, 85.33 pt |
| ML | `oneFingerMode` read once at install | 1 (index clamp test) | not run |

- E2E line numbers are in `hf4d-pen-window.spec.ts` for M1, M2, M5 and T2, and in `gestures-touch.spec.ts` for
  d, dE and dL, mapped back to `31088df` from the `/tmp` copy's specs (which carry the added mutant switch).
- With mutant `d`, case 8 leaves 85.33 pt, as the builder reported: at zoom 1.172 that is exactly 100 px, the travel
  of the 93.8 pt step. My HF4b re-check probe measured 54.5 pt in a temporary spec on a fresh page; the code path
  is the same and the gap comes from that page's different camera state (zoom not logged there: unverified).
- Test Pad tests from `ecd5e99` against every mutant: see phase 2.

### Fail-first

- Unit, in a `/tmp` copy with `eee8c87` source and the head tests (`palm/`, `gestures/index.test.ts`,
  `config.test.ts`): **11 failed, 261 passed**. Failing: shield HF4d ×6, shieldEngine HF4d ×3 (104.2 pt scroll and
  pinch, rollback when the pen lands 400 ms later, G1), config ×2. G1 fails on base with "expected -24 to be greater
  than 126": the old code undid a 750 ms-old scroll, which is the reason for R1.
- Tests that pass on base are pinned by mutants instead: the shield latch test (L), "rejects a resting palm while
  the pen is down…" (unchanged behaviour), the engine Draw test (finding 7), the tap, selection and undo blocks
  (M5, Kd, Km), the interceptor test (G, T2), and the 47 `index.test.ts` tests (M3, M4, ML).
- E2E: I skipped a base build for time. M2 stands in, since it restores the strict limit outside the window:
  `hf4d-pen-window.spec.ts` test 1 fails at `:156` (scroll 0 pt, expected more than 40). Test 2 is a guard that
  passes on base by design; M5 and T2 pin it (table).

### Commands and results (`31088df`)

Every Playwright run used one spec and one project, `E2E_PORT=5955`, `--workers=2`, `nice -n 10`, after one
`npm run build:e2e` (PASS).

| Run | chromium-landscape | webkit-landscape | webkit-portrait |
|---|---|---|---|
| `e2e/hf4d-pen-window.spec.ts` | 2 passed (1.7 m) | 2 passed (47 s) | 2 passed (52 s) |
| `e2e/gestures-touch.spec.ts` | 19 passed, 1 skipped (1.6 m) | 18 passed, 2 skipped | 1 passed, 19 skipped |
| `e2e/b13/settings.spec.ts` | 9 passed (40 s) | not run | not run |
| `e2e/harness.spec.ts` | 2 passed (3.5 s) | not run | not run |
| `e2e/b3x-ink-extras.spec.ts` | 5 passed (33 s) | not run | not run |

- The 10× HF4b test (cases 5–9) passed on chromium-landscape and webkit-landscape and is skipped on portrait, as in
  the builder's run. Totals match the note (hf4d 6 passed; gestures-touch 38 passed, 22 skipped).
- `npx vitest run src/engine src/app/keyboard/testPad.test.ts --maxWorkers=2`: 2 failed (finding 1), 925 passed.
- `git diff --stat eee8c87 31088df`: 16 files, +1179/−38, all in the task's file list except
  `e2e/b13/settings.spec.ts`, which needed it (the Settings Test Pad shares the shield, so its 93.8 pt palm became
  114.6 pt). No Settings UI or copy, ADR, KNOWN_ISSUES or coordinator files changed. No secrets in added lines;
  largest changed file 48 KB.
- `git merge-tree --write-tree` of `31088df` with `Kav-1n/release-hf4` (`061e84c`), `Kav-1n/ipad-hotfix-4a`
  (`92dca9b`) and train-12 (`8d02531`): clean, no conflicts.
- Event time: the pen window, the latch and both rollback ages read event time (`e.t`, `lastPenT`, `c.since`).

## Phase 2: `ecd5e99` (release-2 content)

**VERDICT: PASS. 0 blockers, 0 majors, 5 minors, 9 nits.**

`ecd5e99` is `31088df` plus one test commit, so the phase 1 code review, mutants and E2E results carry over, and
findings 2–11 still apply unchanged. Finding 1, the only major, is fixed. Phase 2 adds one minor (14) and three nits
(12, 13, 15), and none of them stops release 2. Findings 13 and 14 are in `31088df` too; I found them while checking
the Test Pad fix. Release 2 (`4323cc33`) holds exactly this HF4d content: the 17 files HF4d changes are
byte-identical in `4323cc33` and `ecd5e99`, and `b72bfd0` and `9236e97` are not in it. Phase 2 written 2026-12-10
00:21 UTC.

### Findings

**1. FIXED in `ecd5e99`: both Test Pad tests check the new policy and keep their intent.**
- What: `ecd5e99` (parent `31088df`) changes only `src/app/keyboard/testPad.test.ts`, +10/−6. Its patch-id
  (`f90fd2ec`) equals that of `ed63a432`, the fix the builder made on the HF4c merge.
- Test 1 ("lights chips from real touch input…", `:256`): a new 100 pt one-finger drag at 3 500 ms (`:277-279`) must
  light Scroll (`scroll1` 1 → 2) and not Palm. The size palm grows from 100 to 115 pt (`:281-289`), with the same
  asserts as before: Palm count 1 and `detail.reason` `'size'`.
- Test 2 ("names each contact's claim…", `:423`): contact 54 grows from 100 to 115 pt (`:494-499`), and the wait for
  claim `'palm'` is unchanged.
- Neither test puts the pen down before these contacts (test 2's pen comes at `:514`), so all three are outside the
  pen window in Scroll mode. There, only contacts over the 112 pt relaxed cap are still size palms, and 115 pt is one.
  Every old assert is kept, and the old 100 pt case is now asserted to scroll, the opposite outcome, so test 1 checks
  both sides of the cap. Neither test was weakened.
- Mutants (the 20 phase 1 mutants against `ecd5e99`'s test file): M2 (`canRelax` always false: the strict limit
  everywhere, as if the pen window never closed) fails test 1 at `:278` ("expected 1 to be 2"). M4 (relaxed cap
  `Infinity`) fails test 1 at `:285` and test 2 at `:497`. All other mutants pass both, including M1, W1, W2, H and
  L, which break the window the other way (finding 12).
- The file passes at `ecd5e99` (11 of 11), and so do the HF4d unit and E2E gates (commands below).

**12. NIT: the Test Pad tests do not pin the pen window itself.**
- Where: `src/app/keyboard/testPad.test.ts:276-289` and `:494-499`.
- Evidence: no pen comes before the large contacts, so mutants that ignore or shorten the window (M1, W1, W2, H, L)
  pass both tests. The old tests had no pen either, so `ecd5e99` loses nothing. The window stays pinned by 22 unit
  tests under M1 and by `e2e/hf4d-pen-window.spec.ts:234` (case 5).
- Fix (optional, unverified): in test 1, add a pen tap, then a 100 pt contact 500 ms later that must light Palm.

**13. NIT: since HF4d, the Test Pad's live contact-size check passes without the setting change.**
- Where: `src/app/keyboard/testPad.test.ts:369-374`, in "applies gesture prefs and device settings changed while it
  is mounted" (`:357`; not in `ecd5e99`'s diff).
- Evidence: the test sets `palm.contactSizePt` to 112, then expects a 100 pt contact to light no Palm. Outside the
  pen window in Scroll mode, HF4d accepts 100 pt at the default 88 too. Probe in a `/tmp` copy with the `device.set`
  line removed: the test still passes. Under M2 (the strict limit everywhere, as before HF4d) it fails ("expected 1
  to be +0"). `src/engine/gestures/index.test.ts:809-820` still pins live palm settings at engine level (in Draw
  mode), so only the Test Pad's own wiring lost its check.
- Fix: move the block after the Draw-mode drag (`:376-380`), where the limit stays strict. Probe with the block moved
  as it is: the test passes, and with the `device.set` line removed it fails ("expected 1 to be +0").

**14. MINOR: HF4b's keep-a-finger tests now run in the relaxed regime and no longer catch their mutants.**
- Where: `src/engine/palm/shield.test.ts:268`, `:310` and `:365`; `src/engine/palm/shieldEngine.test.ts:553`
  ("…catches mutants a and b") and `:613` ("…catches mutant c1"). `8da733b` opened the pen window in HF4b's reject
  tests, but not in these five.
- Evidence: with no pen, HF4d's relaxed caps (112, 124 and 133 pt) apply, so a 93.8 or 104.2 pt finger passes
  whatever HF4b's caps are. Margin mutants in `shield.ts` `touchMove`: B1 (late margin 21 → 12 pt, so the late cap is
  100 pt, not 109) and B2 (no growth margins). Runs of `src/engine` plus `testPad.test.ts`, and of the two shield
  files with the fix below (line numbers as at `ecd5e99`):

| Mutant | `eee8c87` (908 tests) | `ecd5e99` (927 tests) | `ecd5e99` + fix (shield files, 123 tests) |
|---|---|---|---|
| none | 0 failed | 0 failed | 0 failed |
| B1 | 4 failed: `:310`, `:365`, c1 `:613`, probe a1 | 1 failed: probe a1 (`shield.test.ts:356`) | 4 failed |
| B2 | 8 failed: the five tests above, and 3 more | 3 failed: the 3 more | 8 failed |

- Fix: start the three shield tests with `openPenWindow(r)` and the two engine tests with `r.pen('down', -410);`
  and `r.pen('up', -400);`, as the reject tests do. The table's last column is that fix in a `/tmp` copy: no test
  breaks, and B1 and B2 are caught as at `eee8c87`. HF4d's own tests (`shield.test.ts:1113` and `:1122`,
  `shieldEngine.test.ts:653`) keep covering the relaxed side.
- Why minor: each margin mutant is still caught by at least one test and the shipped behaviour is right, but HF4b's
  109 pt late cap now rests on one unit test. E2E was not run for B1 and B2.
- Commit: `8da733b` (or a follow-up test commit).

**15. NIT: `src/app/keyboard/testPad.test.ts:494` is 129 characters** (a comment, so Prettier leaves it). Wrap it.

### Commands and results (`ecd5e99`)

Runs used `/tmp/hf4d-rev-solo`, a copy of `ecd5e99`. Every Playwright run used one spec and one project,
`E2E_PORT=5955`, `--workers=2`, `nice -n 10`, after one `npm run build:e2e` (PASS). Full suites were not run: the
RC CI on `4323cc33` runs through the queue.

| Run | chromium-landscape | webkit-landscape | webkit-portrait |
|---|---|---|---|
| `e2e/hf4d-pen-window.spec.ts` | 2 passed (1.6 m) | 2 passed (1.2 m) | 2 passed (1.2 m) |
| `e2e/gestures-touch.spec.ts` | 19 passed, 1 skipped (1.5 m) | 18 passed, 2 skipped (1.1 m) | 1 passed, 19 skipped |
| `e2e/b13/settings.spec.ts` | 9 passed (30 s) | not run | not run |
| `e2e/harness.spec.ts` | 2 passed (3.1 s) | not run | not run |
| `e2e/b3x-ink-extras.spec.ts` | 5 passed (33 s) | not run | not run |

- Totals match `31088df` (phase 1). The build differs from `31088df` only in a test file, so these runs show that
  the release-2 content builds and passes; they test no new product code.
- `npx vitest run src/app/keyboard/testPad.test.ts --maxWorkers=2`: 11 passed.
- `npx vitest run src/engine src/app/services/device --maxWorkers=2` (the note's gate): 48 files, 923 passed.
- The 27 other non-engine test files that mention palms, contact size or large contacts: 525 passed.
- `npx prettier --check` and `npx eslint` on `testPad.test.ts`: pass.
- `git show <sha> | git patch-id --stable`: `f90fd2ec3efc…` for both `ecd5e99` and `ed63a432`.
  `git diff --stat 31088df ecd5e99`: 1 file, +10/−6.
- `git merge-base --is-ancestor <sha> 4323cc33`: true for `ecd5e99`, `31088df`, `92dca9b`, `1a8ee0e` and `061e84c`;
  false for `b72bfd0` and `9236e97`. `git diff ecd5e99 4323cc33` on the 17 HF4d files: empty.
- Test Pad mutants (finding 1): the 20 phase 1 mutants, with `ecd5e99`'s `testPad.test.ts` in the mutant copy.
- Margin mutants and the fix check (finding 14): `/tmp` copies of `eee8c87` and `ecd5e99` with run-time switches.
