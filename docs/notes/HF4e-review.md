# HF4e review: HF4d/HF4c review follow-ups and palm config constants

- Reviewer: Opus, Orca worker (task `task_b44547b82492`). Review only: no product code, tests or other docs were
  changed; this note is the only file committed.
- Branch `Kav-1n/ipad-hotfix-4e`, range `96feb899..129e24f4` (4 commits, 11 files, +459/−81): `b85e0cf6` refactor
  (item 14), `a22d4c4b` fix (item 17), `ed51d286` tests, `129e24f4` docs (`HF4d.md` corrections and `HF4e.md`).
- Inputs: the HF4e brief (19 items), `docs/notes/HF4e.md`, `HF4d-review.md`, `HF4c-review.md`, `HF4c.md`, and
  ADR-0006 on train 13 (`3cba0837`). Reviewed 2026-12-10, 03:11–04:05 UTC.
- Line numbers are at `129e24f4` unless marked "base" (`96feb899`).
- Grades: **blocker** stops the merge; **major** must be fixed before merge; **minor** should be fixed soon but does
  not stop the merge; **nit** is optional.

## Verdict

**PASS: 0 blockers, 0 majors, 3 minors, 4 nits.**

- All 19 items are done as briefed, at the briefed anchors, and nothing more: only the 11 allowed files changed, with
  no UI, copy or dependency change and no added line over 120 characters.
- Item 14 changes no value or behaviour. Item 17 is the only behaviour change, and it is the intended one.
- All 13 builder mutants I re-ran are caught (12 unit mutants and `dE`). 4 of my 8 own mutants survive: two on item
  17's loop (finding 2) and two older boundary gaps (finding 7). Tests that kill all four pass at head (run below).
- **HF4e can merge into train 13 as is.** `git merge-tree --write-tree 3cba0837 129e24f4` is clean, tree
  `e6d803838cfa84f8a9927f54c5e3d171a01da689` (the tree the coordinator saw).
- Finding 1 (case 8 failed once in my 5× loop on WebKit) is not caused by HF4e and does not block it, but it may be a
  real product race and needs its own investigation task.

## Findings

**1. MINOR (pre-existing, new evidence): case 8 of the 10× real-size E2E failed once in 6 WebKit runs. The slow palm
was reported, but its scroll was not rolled back. HF4e does not reach this path; the cause is not found.**

- Where: `e2e/gestures-touch.spec.ts:808-824` (case 8, assert at `:824`); shield path
  `src/engine/palm/shield.ts:515-521`.
- Evidence:
  - Ticket 212 (the brief's 5× loop, 03:29–03:36 UTC): 19 passed, 1 failed. The failure is webkit-landscape, repeat 1
    of `gestures-touch.spec.ts:545`: `expect(Math.abs(topAfterSlowPalm - topBeforeSlowPalm)).toBeLessThan(2)` got
    **85.33 pt**. Case 8 passed in the other 4 WebKit repeats, in all 5 chromium-landscape repeats and in my direct
    WebKit and Chromium runs of the spec. My unit-mutant job (Vitest, 2 workers) ran at the same time.
  - The poll just before it (`:820-822`, item 6) passed: the shield reported `{ reason: 'size', pointerId: 730 }`.
  - From the kept trace: the `runRealTimeTouch(730, …)` evaluate took 243 ms (190 ms nominal), so the 114.6 pt move
    came far inside `penArrivalMs` (750 ms); a late timer cannot explain a skipped rollback. `settledTopPt()` was
    stable on its first sample before and after. `topPt` went 596.47 → 681.80; 85.33 pt is exactly the 100 px of the
    72.9 → 93.8 pt move at zoom 1.1719 (the same residue `dE` leaves in case 9). No console errors.
  - So the touch went live, scrolled and was size-rejected on the live path, but either `c === null` at
    `shield.ts:515` (no camera claim, or one without 730) or the restore did nothing. Ruled out by reading: `arrive()`
    (it would report `'pen'`), `rejectRelaxed` (case 8 is inside the pen window), a held-path reject (nothing would
    have scrolled), a late `since`, and the eased frames (`finishEase()` always ends at `to`). Not ruled out
    (unverified): a second `noteCameraClaim` without 730 (`shield.ts:612-615`), and the non-eased branch on a
    `pageId` change (`shield.ts:243-246`) restoring a stale `dragStart` (`src/engine/core/engine.ts:1084, 1106-1108`).
  - HF4e cannot cause it: case 8 is one touch (no chord cancel, item 17); item 14 keeps every value (config pins; O3,
    O5 and O6 caught); `:824` is unchanged since `b8eb6ba0` (HF4b R2); item 6 changed only the poll before it.
  - Trace kept for the coordinator (ignored directory, not committed): `hf4e-palm/test-results/`
    `gestures-touch--GEST-1-gro-10dfb-e-palms-stay-rejected-HF4b--webkit-landscape/trace.zip`.
- Fix: a separate task, not part of HF4e. Log `c`, `claim?.ids`, `c.since`, `e.t` and the rollback branch in the live
  reject path (`shield.ts:515-521`) and in `noteCameraClaim`, run case 8 on webkit-landscape with `--repeat-each=20`
  through the queue, and fix what it shows. Let `:824` print the last gesture detail on failure. Until then, a
  KNOWN_ISSUES entry (coordinator): "**A slow palm's scroll is sometimes not moved back (HF4e review).** In about 1 of
  10 WebKit runs of the real-size test, a palm that lands small, scrolls and then grows past the size limit is
  rejected, but the page stays where it moved. Under investigation."

**2. MINOR: the item 17 test pins only one side of the changed loop; mutants O1 and O2 survive the full suite.**

- Where: `src/engine/palm/shield.ts:440-447` (chord-cancel loop); test `src/engine/palm/shield.test.ts:1170-1185`.
- Evidence (full `src/engine` + `testPad.test.ts` run, 1168 tests):
  - O1 (delete `if (!k.ended) palms.add(k.id);`) survives. Its only effect: the palm lifts while a chord-cancelled
    finger is still down, and a new finger lands within 75 ms. Head rejects it (the trailing rule at `:452` sees the
    cancelled finger in `palms`); O1 holds it.
  - O2 (`if (k.ended) continue;` first in the loop) survives. A lifted held finger is then neither discarded nor
    reported, stays in its group and is replayed as a stray tap at its grazing deadline.
- Fix: add these three tests after the finding 17 test. I ran the same bodies in a /tmp copy: all pass at head, the
  first fails only under O1, the other two fail only under O2, and none fails under the builder's `17base` mutant.

```ts
  it('rejects a new finger within 75 ms while a chord-cancelled finger is still down (HF4c finding 17)', () => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    r.clock.advance(30);
    expect(r.touch('down', 2, { size: 104.2 })).toBe('reject');
    r.clock.advance(10);
    expect(r.touch('up', 2, { size: 104.2 })).toBe('pass');
    r.clock.advance(20);
    expect(r.touch('down', 3, { size: 41.7 })).toBe('reject');
    expect(r.touch('move', 1, { size: 41.7 })).toBe('reject');
  });

  it('never replays a lifted held finger caught by the chord cancel (HF4c finding 17)', () => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    r.clock.advance(20);
    expect(r.touch('up', 1, { size: 41.7 })).toBe('pass');
    r.clock.advance(10);
    expect(r.touch('down', 2, { size: 104.2 })).toBe('reject');
    r.clock.advance(100);
    expect(r.hooks.releaseAll).not.toHaveBeenCalledWith([1]);
    expect(r.hooks.release).not.toHaveBeenCalledWith(1);
  });

  it('discards and reports a lifted held finger caught by the chord cancel (HF4c finding 17)', () => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    r.clock.advance(20);
    expect(r.touch('up', 1, { size: 41.7 })).toBe('pass');
    r.clock.advance(10);
    expect(r.touch('down', 2, { size: 104.2 })).toBe('reject');
    expect(r.hooks.discard).toHaveBeenCalledWith(1);
    expect(r.palms).toEqual([
      ['size', 1],
      ['size', 2],
    ]);
  });
```

**3. MINOR (my own wording from HF4d-review finding 5, applied word for word): retest steps 4 and 5 tell the tester
to put Apple Pencil away before using it.**

- Where: `docs/notes/HF4d.md:184-188`.
- Evidence: step 4 reads "Put Apple Pencil down … Draw two strokes, wait 2 seconds", step 5 "Put Apple Pencil down …
  Select a stroke, wait 2 seconds". The tester picks the Pencil up again to draw or select. If it is still in hover
  range during the wait, the pen window stays open, the broad contacts meet the strict limits, and both steps pass
  without testing the relaxed path they were written for.
- Fix: replace the two steps with:
  - "4. Draw two strokes with Apple Pencil, then put it down on the table, or hold it well away from the screen. Wait
    2 seconds, then rest two broad contacts (or your palm + flat thumb) still on the glass for a full second — it
    must NOT trigger Undo or wipe your strokes."
  - "5. Select a stroke, then put Apple Pencil down on the table, or hold it well away from the screen. Wait 2
    seconds, then try to drag the selection with a broad palm contact — the selection must stay in place and the
    page must not scroll."

**4. NIT: item 14 dropped the reasons behind the numbers.**

- Where: `src/engine/input/config.ts:41-48`; the deleted comments were at base `src/engine/palm/shield.ts:148-168`
  and `:214`.
- Evidence: the new one-line sources say what each entry does, not why it has its value. Lost: +12 pt sits between
  UIKit step 9 (93.8 pt, a 72.9 pt fingertip flattening by two steps) and step 10 (104.2 pt, a palm settling) at the
  88 pt default; 150 ms is the 50 ms grazing buffer plus 100 ms of initial gesture or camera claim; +21 pt gives
  109 pt, midway between 104.2 pt (a flat finger mid-scroll, kept) and 114.6 pt (a slow palm, rejected); the
  re-anchor exists "so one early stamp cannot hold it ahead forever".
- Fix: put that text back into the four JSDoc comments, wrapped at 120 characters. For example:
  `/** Source: HF4b fix round 1. 88 + 21 = 109 pt, midway between 104.2 pt (a flat finger mid-scroll, kept) and`
  `114.6 pt (a slow palm, rejected); no range documented. */`.

**5. NIT: the ADR §11 hand-off has no Amendment-log line, and "move limits" is loose.**

- Where: `docs/notes/HF4e.md:120-127`.
- Evidence: every ADR-0006 amendment also gets a log line (train 13 `docs/adr/0006-…md:531-564`). The sentence itself
  is true at head (`config.ts:41-48`, `min = max`, outside `PALM_CONFIG_NAMES`, pinned by `config.test.ts:141-151`)
  and replaces the right sentence (`:468-469`). ADR-0006 on train 13 has no event-clock text yet, so the
  `eventClockReanchorMs` part reads best after HF4c's proposed §1 amendment (`docs/notes/HF4c.md:315-320`).
- Fix: say "move margins and growth window" instead of "move limits", apply it after HF4c's §1 amendment, and append:

```text
- 2026-12-10 · HF4e · §11 · HF4b's +12/+21 pt move margins and 150 ms growth window and HF4c's 10 s event-clock
  re-anchor are fixed `config.ts` entries (`palmGrowthMarginPt`, `palmGrowthWindowMs`, `palmLateMarginPt`,
  `eventClockReanchorMs`; min = max), not device overrides.
```

- Item 17 needs no ADR text: HF4c's proposed §2 wording "while any palm is down" (`HF4c.md:322-324`) already
  describes head.

**6. NIT: two slips in `HF4e.md`.**

- `docs/notes/HF4e.md:68`: the B2 row says "`shield` (3) + `Engine` (5) = 8 failed". At head it is `shield.test.ts` 5
  and `shieldEngine.test.ts` 3 (plus the `config.test.ts` pin when that file runs). Fix: "`shield` (5) + `Engine` (3)
  = 8 failed".
- `docs/notes/HF4e.md:72` and `:104` cite base lines as if they were at head: the `m10e` row's `router.ts:924` is
  `:922` at head (the `eventNow()` in `reclassifyAsPalm`), and "`shield.ts:403` (`arrive()`, pre-HF4c)" is the
  `palms.add` in `arrive()`, which is `:380` at head (`arrive()` is `:372-394`). Fix: cite the head lines, or mark
  them "base".

**7. NIT (pre-existing gaps): two palm boundaries are not pinned, against ADR-0006 §11's "both sides of every
boundary".**

- Where: `src/engine/palm/shield.ts:493` (early window, `<=`) and `:496-498` (relaxed late cap).
- Evidence: O4 (`<` instead of `<=` at 150 ms) and O7 (relaxed late cap 112 + 12 = 124 pt instead of 112 + 21 =
  133 pt) survive the full suite. Item 14 made both values `config.ts` entries, which §11 says tests cover on both
  sides. The gaps date from HF4b and HF4d.
- Fix: add these two tests to `shield.test.ts` (run in a /tmp copy: both pass at head; the first fails only under O4,
  the second only under O7).

```ts
  it('treats 104.2 pt at exactly palmGrowthWindowMs as early (rejected) and 1 ms later as late (kept)', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1, { size: 41.7 });
    r.clock.advance(100);
    expect(r.touch('move', 1, { size: 104.2 })).toBe('reject');
    const s = rig();
    openPenWindow(s);
    liveTouch(s, 2, { size: 41.7 });
    s.clock.advance(101);
    expect(s.touch('move', 2, { size: 104.2 })).toBe('pass');
  });

  it('keeps a relaxed touch growing to 125 pt late and rejects it at 134 pt (133 pt relaxed late cap)', () => {
    const r = rig();
    liveTouch(r, 1, { size: 41.7 });
    r.clock.advance(150);
    expect(r.touch('move', 1, { size: 125 })).toBe('pass');
    expect(r.touch('move', 1, { size: 134 })).toBe('reject');
  });
```

## Check 1: the 19 items at head

Every item is done as briefed and nothing more. Base anchors are in `HF4e.md:24-44`; all of them match.

| # | Ref | Head anchor | Check |
|---|---|---|---|
| 1 | HF4d #2 | `gestures-touch.spec.ts:826-835` | `waitBeforeMs: 30` (~105 ms), comment wrapped; `dE` caught |
| 2 | HF4d #3 | `shieldEngine.test.ts:1769` | Armed Move here relaxed tap; `T1` caught by spy or bounds alone |
| 3 | HF4d #4 | `HF4d.md:169-172` | Known-issue text is HF4d-review finding 4, word for word |
| 4 | HF4d #5 | `HF4d.md:176-188` | Applied word for word; my wording is wrong in steps 4–5 (finding 3) |
| 5 | HF4d #7 | `shieldEngine.test.ts:1567` | 95 pt, title updated; `M3` caught |
| 6 | HF4d #8 | `gestures-touch.spec.ts:703-705, 719-721, 820-822, 838-840` | `detail` polls with pointer ids |
| 7 | HF4d #9 | `HF4d.md:120-139` | Counts and `-V` note correct |
| 8 | HF4d #10 | `shield.ts:5-11` | Header wrapped ≤ 120 |
| 9 | HF4d #11 | `HF4d.md:106-109`, `HF4e.md:129-134` | Gap named; `controller.ts:378-415` anchors verified |
| 10 | HF4d #12 | `testPad.test.ts:290-303` | Pen tap + 100 pt contact 500 ms later → Palm; `M1` caught |
| 11 | HF4d #13 | `testPad.test.ts:389-395` | Setting check after the Draw drag; `noDeviceSet` caught |
| 12 | HF4d #14 | `shield.test.ts:270, 313, 369`; `shieldEngine.test.ts:599-600, 661-662` | Pen window opened |
| 13 | HF4d #15 | `testPad.test.ts:509-510` | Comment wrapped ≤ 120 |
| 14 | ADR §11 | `config.ts:41-48`; `shield.ts:193-196, 493-497`; `router.ts:408-410` | Same values; see check 2 |
| 15 | HF4c #15 | `shieldEngine.test.ts:1027-1055` | (a) 300 ms rest, (b) 90 ms lift; `M5b` caught |
| 16 | HF4c #16 | `shieldEngine.test.ts:1302-1350` | `menu.context` growing palm + control; `m10e` caught |
| 17 | HF4c #17 | `shield.ts:442`; `shield.test.ts:1170-1185` | Guard + test; one side only (finding 2) |
| 18 | HF4c #18 | `shield.test.ts:1156-1168` | Single-rig 2519/2521 ms test; `18gate` caught |
| 19 | HF4c #20 | `hf4c-notes-gestures.spec.ts:723-770` | Unselected-image pinch; judged below |

## Check 2: item 14 changes no value or behaviour

- `config.ts:41-48` adds `entry(12)`, `entry(150)`, `entry(21)` and `entry(10_000)` (`min = max = value`), outside
  `PALM_CONFIG_NAMES`; `config.test.ts:141-151` pins all four and their absence from the device keys.
- Reads: `shield.ts:493-497` (`cfg`, the same `deps.config()` object as every other palm limit), `shield.ts:194`
  (`deps.config().eventClockReanchorMs`) and `router.ts:409` (`host.config()`); both getters return the cached config.
- No old constant names remain in `src/`. `RELAXED_CONTACT_SIZE_PT` (`shield.ts:150`), `EASE_FRAME_MS` and
  `PEN_STALE_MS` are unchanged. The `HF4e.md:136-143` list of docs still naming the old constants is complete.
- Mutants O3 (margins swapped, 24 failed), O5 (router re-anchor off, 2) and O6 (shield re-anchor off, 1) are caught,
  so each read is live.

## Check 3: item 17 is the only behaviour change

- `palms` is read only at `shield.ts:452` (the trailing rule) and `:490` (moves of a palm stay rejected); `ended` is
  set only on held touches (`:531`). So the only change is: once the real palm has lifted, a touch within 75 ms of the
  last size reject is no longer rejected when the chord cancel had caught an already-lifted held finger.
- No palm-adjacent touch the base rightly rejected now passes. The base rejected that touch only because a finger
  that had already left the glass was counted as a palm; the new behaviour matches HF4c's proposed ADR wording "while
  any palm is down". A cancelled finger that is still down stays in `palms` (P17d test above), so a real resting hand
  is still covered.
- `arrive()` (`shield.ts:372-394`) still adds lifted held touches to `palms`; leaving it is the briefed scope
  (`HF4e.md:104-106`), and a pen arrival makes every touch a palm anyway.

## Item 19: the builder's mutant reasoning holds

- `router.ts:646` calls `handover` (`:1325-1350`) only when `palm !== null`; for a second finger within `handoverMs`
  it cancels a 1-finger `'claim'` and gives both fingers to the recogniser. `src/engine/selection/claims.ts:23-59`
  returns `null` for an unselected image anyway, so the builder's image-claim mutant had nothing to break: it
  survives by design.
- `fingerPinchTimed` (`e2e/support/fingers.ts:659-698`) lands the fingers 0.1 ms apart (`:676-677`) with
  deterministic, backdated timestamps (`:585-590`), so the test is a load-independent smoke test of "a 2-finger pinch
  on an unselected image zooms and leaves the image and ink alone". Only a recogniser break (`break-pinch`) can fail
  it, which is what it should guard. 10/10 passes in the loop.

## Check 5: timing risk

- Case 9 (`gestures-touch.spec.ts:826-842`): an in-page timer moves to 104.2 pt about 105 ms after down. The early
  limit is 100 pt, so a late timer can only push the move past 150 ms, where 104.2 ≤ 109 pt passes and the case
  fails; there are about 45 ms of slack. `dE` (no rollback while early) fails it with 85.33 pt. Case 9 passed in all 9
  loop runs that reached it and in my direct runs.
- Item 19's pinch is load-independent (timestamps above).
- The one timing-related failure I saw is case 8 (finding 1): its move came at about 243 ms, inside every window, so
  load did not push it past a limit; something else went wrong.

## Check 6: `HF4e.md` hand-offs

- Known-issue text (`HF4e.md:115-118`, also `HF4d.md:169-172`): identical to HF4d-review finding 4. Apply as is.
- ADR §11 sentence (`HF4e.md:120-127`): true; apply with finding 5's wording change and log line.
- `controller.ts` follow-up (`HF4e.md:129-134`): accurate. Handlers at `src/features/text/controller.ts:378-407`,
  capture listeners at `:413-415`, `consumeTap` at `:407`, `PLACE_SLOP_PX`/`PLACE_MAX_MS` at `:27-28`;
  `handles.ts:258-269` has no palm check. Worth a task.
- Old-constant docs (`HF4e.md:136-143`): complete; leaving historical notes unedited is right.
- `HF4d.md` corrections (items 3, 4, 7, 9): correct apart from finding 3.

## Mutants

Builder mutants re-run (12 unit mutants on `src/engine` + `testPad.test.ts`, 1168 tests; `dE` on the E2E):

| Mutant | Item | Change | Result | Failed |
|---|---|---|---|---|
| `M5b` | 15 | `recognizer.ts:814` window back to 75 ms | CAUGHT | 2: finding 15 (a), (b) |
| `m10e` | 16 | `router.ts:922` `eventNow()` → `host.now()` | CAUGHT | 1: finding 16 |
| `T1` | 2 | `router.ts:658` skips `isRelaxed` | CAUGHT | 1: Move here tap |
| `B1` | 12, 14 | `palmLateMarginPt: entry(12)` | CAUGHT | 5: config pin + shield 3 + Engine 1 |
| `B2` | 12, 14 | both margins 0 | CAUGHT | 9: config pin + shield 5 + Engine 3 |
| `window=100` | 14 | `palmGrowthWindowMs: entry(100)` | CAUGHT | 2: config pin + 72.9 → 104.2 |
| `reanchor=1e9` | 14 | `eventClockReanchorMs: entry(1e9)` | CAUGHT | 3: config pin + Finding 11 (2) |
| `M1` | 10 | pen window ignored | CAUGHT | 34 in 3 files; `testPad.test.ts` alone: 1 (item 10) |
| `M3` | 5 | Draw guard removed | CAUGHT | 5 in 3 files; `testPad.test.ts` alone: 0 (not its job) |
| `17base` | 17 | drop the `!k.ended` guard | CAUGHT | 1: finding 17 |
| `18gate` | 18 | trailing rule gated on `!outsideWindow` | CAUGHT | 1: finding 18 |
| `noDeviceSet` | 11 | drop `device.set('palm.contactSizePt', 112)` | CAUGHT | 1: Test Pad live settings |
| `dE` | 1 | skip the rollback while early | CAUGHT | case 9 at `:842`, 85.33 pt (chromium-landscape) |

My mutants (same unit run):

| Mutant | Change | Result | Note |
|---|---|---|---|
| O1 | chord cancel never adds to `palms` | **SURVIVED** | finding 2; killed by its first test |
| O2 | chord cancel skips lifted touches | **SURVIVED** | finding 2; killed by its second and third tests |
| O3 | early and late margins swapped | CAUGHT | 24 failed, 2 files |
| O4 | early window `<` instead of `<=` | **SURVIVED** | finding 7; killed by its first test |
| O5 | router re-anchor off (`1e9`) | CAUGHT | 2: Finding 11 |
| O6 | shield re-anchor off (`1e9`) | CAUGHT | 1: re-anchor before pen down + `endAll` |
| O7 | relaxed late cap uses the early margin | **SURVIVED** | finding 7; killed by its second test |
| O8 | trailing rule needs two palms down | CAUGHT | 4: P2 tests |

Probes (test bodies added in the /tmp copy only): the item 2 test catches `T1` with only the spy assert, and with only
the bounds assert. The five proposed tests in findings 2 and 7 pass at head and kill exactly the mutants named there.

## What I ran (all at `129e24f4`, in this worktree or detached /tmp copies)

- `check-changed.sh -b 96feb899`: **PASS** (84 files, 1701 passed, 2 skipped).
- `nice -n 10 npx vitest run src/engine src/app/keyboard/testPad.test.ts --maxWorkers=2`: **54 files, 1168 passed,
  2 skipped**.
- Single-spec E2E, direct (`E2E_PORT=5958`, `--workers=2`): `hf4d-pen-window` 2 passed on chromium-landscape and
  webkit-landscape; `hf4c-notes-gestures` 5 passed on chromium-landscape, webkit-landscape and webkit-portrait;
  `gestures-touch` 19 passed on chromium-landscape, 18 passed + 1 skipped on webkit-landscape.
- Queued 5× loop, ticket 212 (`ci-slot.sh -p 5958`, `--repeat-each=5` of case 9's test and the item 19 pinch on
  chromium-landscape and webkit-landscape): **19 passed, 1 failed** (6.2 m; finding 1).
- `dE` E2E mutant (`gestures-touch`, chromium-landscape, /tmp copy): **caught** at case 9.
- Unit mutants and probes: the tables above, through a script that edits a /tmp copy, runs Vitest and restores it.
- `git merge-tree --write-tree 3cba0837 129e24f4`: **clean**, `e6d803838cfa84f8a9927f54c5e3d171a01da689`.
- Load during the E2E runs was about 35–39 (other projects' queued runs plus mine).

## HF4f re-check (e142df24..29267e42)

- Reviewer: Opus, Orca worker (task `task_97077dad8820`). Review only: no product code or tests were changed; this
  section is the only edit.
- Range `e142df24..29267e42` (2 commits, 5 files, +175/−15): `7697372a` phase 1 (five tests, four config JSDoc
  reasons, `HF4d.md` and `HF4e.md` fixes) and `29267e42` phase 2 (the case 8 wait and assert message, `HF4e.md` log).
- Written 2026-12-10, 04:44–05:10 UTC. Line numbers are at `29267e42`. Findings continue from 7.

### Verdict

**PASS: 0 blockers, 0 majors, 1 minor, 1 nit.**

- Findings 2, 3, 4, 6 and 7 are fixed as proposed. The five tests are my bodies, after the finding 17 test
  (`src/engine/palm/shield.test.ts:1187-1247`), and each fails only on its own mutant. The four JSDoc reasons
  (`src/engine/input/config.ts:41-59`) are correct. Finding 5 was applied by the coordinator to ADR-0006 on train 13
  (`f1f159d1`, `:520-521`, log `:635-637`).
- **Case 8 (finding 1) is test-only, so the coordinator can drop the temporary KNOWN_ISSUES entry for it.** The
  product moves the page back to the exact pixel; the test read a debounced snapshot that still held the scrolled
  position.
- The case 8 fix is a fixed 450 ms wait. It makes the race rare but does not remove it (finding 8, minor). It does not
  block the merge: the builder's ticket 219 and my ticket 220 each passed 20 of 20 WebKit runs (mine at load 22–34),
  and a failure would be a false alarm, not a hidden product bug.
- `git merge-tree --write-tree f1f159d1 29267e42` is clean, tree `91c72477b1680e30d8d91b65d96a3da5de9ac218` (the
  tree the coordinator saw).

### Findings

**8. MINOR: `settledTopPt()` still waits on time, not on the rollback. The 450 ms makes the stale-snapshot race rare,
not impossible.**

- Where: `e2e/gestures-touch.spec.ts:798-810` (the wait at `:801`, its comment at `:799-800`); used before and after
  case 8 (`:815`, `:826`) and case 9 (`:837`, `:848`).
- Evidence:
  - The helper returns on two equal samples of `snapshot('viewport').topPt`, read by `view()` (`:98-103`). The
    engine sets that value only from a 120 ms settle timer that each drawn camera change restarts
    (`src/engine/core/engine.ts:65`, `:808`, `:824-829`, `:511-516`), so a stale snapshot also gives two equal
    samples. The wait does not change what the check can see; it moves the first two samples from about 5 and
    260 ms to about 455 and 710 ms after the size-reject poll.
  - In the WebKit probe where the snapshot took the scrolled value (check 2), it came back 207 ms after the reject,
    with frames up to 146 ms apart at load 30–39. A false fail now needs that chain to pass about 710 ms. None did in
    my 23 WebKit runs (20 in ticket 220, two probes, one direct run), but nothing in the test rules it out.
  - The comment says two pre-settle snapshots "cannot match early under load". They can, past about 710 ms.
- Fix: first wait for the rollback on the live camera, then keep the snapshot assert. The world transform follows the
  camera on every drawn frame (`engine.ts:808`), so it is never stale by more than one frame. I ran this in case 9 of
  a /tmp copy (a sketch: it ran, but I did not lint it): it passed on chromium-landscape and webkit-landscape and
  returned 146 ms and 47 ms after the size-reject poll.

```ts
  /** Live camera y in px; `snapshot('viewport')` lags the camera by SETTLE_MS (engine.ts:65). */
  const liveTy = (): Promise<number> =>
    page.evaluate(() => {
      const tr = document.querySelector<HTMLElement>('.viewport .world')?.style.transform ?? '';
      return Number(/translate\([^,]+, ([-\d.e]+)px\)/.exec(tr)?.[1]);
    });
  const tyBeforeSlowPalm = await liveTy(); // after settledTopPt(), with the camera idle
  // … runRealTimeTouch(730, …) and the size-reject poll, as now …
  await expect
    .poll(async () => Math.abs((await liveTy()) - tyBeforeSlowPalm), { timeout: 5_000 })
    .toBeLessThan(2);
  const topAfterSlowPalm = await settledTopPt(); // as now; the page is already back
```

- Do the same in case 9, and reword the comment at `:799-800`. The live poll cannot pass or fail on a stale value.
  The snapshot assert after it still catches `dE` (the snapshot then settles on the scrolled position), and by then
  only the one 120 ms settle timer is left before the 450 ms first sample.

**9. NIT: the HF4f log in `HF4e.md` cites spec and test lines that are off by 2–4.**

- Where: `docs/notes/HF4e.md:151`, `:200`, `:204` and `:207`.
- Evidence: they cite the three tests at `shield.test.ts:1185-1226`, `settledTopPt()` at
  `gestures-touch.spec.ts:794-803`, the fix at `:794-833` and the message at `:825-830`. At head these are
  `:1187-1226`, `:798-810`, `:798-831` and `:827-831` (at base the helper was `:798-807`).
- Fix: cite the head lines.

### Check 1: the five tests and the four JSDoc reasons

Mutants re-run in a /tmp copy at `29267e42` on `src/engine/palm/shield.test.ts` (100 tests, all pass at head; the copy
was restored after each mutant):

| Mutant | Change at head | Failed (the only failures) | Finding |
|---|---|---|---|
| O1 | delete `if (!k.ended) palms.add(k.id);` (`shield.ts:442`) | 1: new finger within 75 ms rejected | 2 |
| O2 | `if (k.ended) continue;` first in the loop (`:440`) | 2: never replays …, discards and reports … | 2 |
| O4 | `<` for `<=` in the early window (`:493`) | 1: 104.2 pt at exactly `palmGrowthWindowMs` | 7 |
| O7 | relaxed late cap uses `palmGrowthMarginPt` (`:494-497`) | 1: relaxed 125 pt kept, 134 pt rejected | 7 |
| `17base` | `palms.add(k.id)` without the guard (`:442`) | 1: the original finding 17 test (`:1170-1185`) | — |

- The five bodies are the ones in findings 2 and 7, word for word, at `shield.test.ts:1187`, `:1200`, `:1213`,
  `:1228` and `:1241`. Each fails only on its own mutant; none of the five fails under `17base`.
- The JSDoc reasons match the deleted base comments (`96feb899:src/engine/palm/shield.ts:148-168`, `:214`) and
  `HF4b.md:82-84`: +12 pt gives 100 pt at the 88 pt default, between UIKit steps 9 (93.8 pt) and 10 (104.2 pt); 150 ms
  is the 50 ms grazing buffer (`config.ts:31`) plus 100 ms of initial gesture or camera claim; 88 + 21 = 109 pt is
  midway between 104.2 and 114.6 pt; the re-anchor reason matches `HF4c.md`. No added line is over 120 characters.
- `HF4d.md:184-189` (retest steps 4 and 5) now reads as finding 3 proposed, and `HF4e.md:68`, `:72` and `:104-106` as
  finding 6 proposed.

### Check 2: case 8 is a stale snapshot, not a skipped rollback

- Why the snapshot lags: each drawn camera change (`engine.ts:808`) restarts the 120 ms settle timer (`:65`,
  `:824-829`), and only that timer updates `snapshot('viewport')` (`:511-516`). The rollback eases the camera back on
  16 ms timers for 120 ms (`src/engine/palm/shield.ts:153`, `:225-236`, `:239-250`). If the scroll's own settle runs
  before the first ease frame is drawn, the snapshot takes the scrolled position and keeps it until a settle runs
  after the ease has ended.
- Probe: a /tmp copy of `29267e42` with case 8 instrumented (a MutationObserver on `.viewport .world` and a 4 ms poll
  of `snapshot('viewport')` and `snapshot('gesture')`). WebKit run, load 30–39, t = 0 at the size reject of 730:

| t (ms) | What happened |
|---|---|
| −121 | the touch goes live as `scroll1`; transform y −569.5 → −669.5 px (100 px = 85.33 pt at zoom 1.1719) |
| +6 | the snapshot goes 485.96 → 571.29: the scroll's own settle runs just after the reject |
| +26 | the size-reject poll returns |
| +83 | transform −571.5 px: the ease is 98 % back, and the next frame comes 146 ms later |
| +207 | the snapshot goes back to 485.96 |
| +229 | transform −569.5 px, exactly the value before the touch |

- So the stale value is the value before the touch plus 85.33 pt, the exact failure of finding 1. In this run the old
  helper sampled at about +31 and +286 ms, 79 ms after the snapshot came back; a slightly slower ease or settle makes
  both samples read 571.29. In my other two probes (WebKit and Chromium, load 28–32) the snapshot never moved,
  because the scroll's settle did not run before the first ease frame was drawn; there the old helper was right by
  luck. In all three the transform came back to the exact pixel it had before the touch (−569.5, −1343 and −160 px),
  229, 164 and 102 ms after the reject.
- The product side holds: the ease runs on the wall clock (`shield.ts:229`, `:248`) and `finishEase()` always
  restores the start camera (`:217-223`), so late timers or frames can stretch the ease but not skip or shorten it.
  The builder's instrumented failure (ticket 218, repeat 10, in `HF4e.md`) shows the same: one camera claim holding
  730, an eased rollback of 85.33 pt, and the transform back while the snapshot was stale. The two paths finding 1
  left open (a second camera claim without 730, the non-eased branch on a page change) appear in no run.
- My original trace from finding 1 was overwritten by later runs, so I could not re-read it; the probes are my own
  evidence.

### What I ran (at `29267e42`, in this worktree or a detached /tmp copy)

- `check-changed.sh -b e142df24`: **PASS** (84 files, 1706 passed, 2 skipped).
- Unit mutants: the check 1 table, through a script that edits the /tmp copy, runs Vitest and restores the file.
- Direct single-spec E2E (`E2E_PORT=5958`, `--workers=2`, `nice -n 10`): `gestures-touch` 18 passed + 1 skipped on
  webkit-landscape and 19 passed on chromium-landscape; `hf4d-pen-window` 2 passed on each; `hf4c-notes-gestures`
  5 passed on each.
- Queued 20× loop, ticket 220 (`ci-slot.sh -p 5958`, the real-size test on webkit-landscape, `--repeat-each=20`):
  **20 passed** (6.9 min, 04:45–04:52 UTC, load 22–34).
- Probes in the /tmp copy (the real-size test only): webkit-landscape twice and chromium-landscape once, all passed
  (42.6 s, 41.4 s, 1.4 min); the last two also ran case 9 with the live poll of finding 8. Two earlier attempts failed
  on my own probe code (the editor test hooks have no `subscribe`) and are not counted.
- `git merge-tree --write-tree f1f159d1 29267e42`: **clean**, `91c72477b1680e30d8d91b65d96a3da5de9ac218`.
