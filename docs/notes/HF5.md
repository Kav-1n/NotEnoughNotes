# HF5: scribble to erase at slower speeds (hotfix): hand-off

Date: 2026-12-09, 21:40 to 22:30 UTC. Builder: Opus. Branch `Kav-1n/ipad-hotfix-5` from `59794dc` (HF3's reviewed
head). Port 5946.

## Outcome

**Held. There is no safe setting, so tonight's hotfix ships no change.** Scribble to erase has one time rule, the
700 ms window. Every longer window also lets zigzag handwriting (`W`, `M`, `w`, `v`) erase the ink it is written over,
at speeds where that writing is safe today. The task's gate says any new erase in groups a) to d) blocks the change
("Do not force it"), so the detector and both config values stay as they are.

- **The rule.** Slow scribbles fail because of the window alone. Three alternating sharp reversals must fall within
  `windowMs`, and that span is two passes. The shortest window that accepts a scribble is 1.7 to 2.1 times its pass time.
  - Today only passes of about 350 ms or less erase.
  - Passes of 700 ms need 1,221 to 1,471 ms.
  - Passes of 750 ms need up to 1,550 ms.
- **The cost.** Every longer window adds new erases:
  - group a) from **750 ms**, the smallest step tested. There are 11 new erases at 750 ms, 34 at 900 ms, 41 at
    1,000 ms and 94 at 1,500 ms. They are joined `W` written at 33 u/s and joined `M` at 48 u/s, then narrow `w` and
    `v` at normal speed, written over a word, over small marks, or across an underline and a strike-through.
  - group b) from **900 ms**. This is horizontal hatching inside an open circle at 80 pt/s, and at 50 pt/s from
    1,550 ms.
  - The 1,550 ms that passes of 750 ms need would add 94 new erases in a) and 4 in b).
- **Why no other rule works.** None of the detector's measures, or the ones I tried on top of them, separates a slow
  zigzag letter from a slow scribble (see "Rules tried"). A scribble over a word *is* a run of `v`s, and slow shading
  straight over a word is the same back-and-forth as a slow scribble over it. Today speed is the only thing that tells
  them apart.
- **What this branch adds.** It adds the HF5 corpus as a regression test:
  - a guard that holds the shipped window to the 700 ms release on all four false-positive groups;
  - two tests that pin the findings above;
  - an on-demand report that prints every table below.

  Editor chunk delta: **0 bytes**. No source file changed, and test files are not bundled.

## Files changed

| File | What |
|---|---|
| `src/test/ink/scribbleSpeedCorpus.ts` (new) | Corpus generators, all timed 240 Hz pen readings with HF3's tremor model. The sweep scribble has half-cosine legs, ±6 % pass jitter, 0.15 pt tremor, 0.04 pt sensor noise and a pressure wave. It also holds 21 zigzag letters and words, plus `walk`, `line`, `dot`, `waveWord`, `hatchZigzag` and `circlePath`. |
| `src/engine/gestures/scribbleSpeedCorpus.test.ts` (new) | Drives every stroke through the editor's path: the pen's `createOutlineBuilder` (default ballpoint, width 2, stabiliser 0), a live `createDrawHold` (a snapped stroke never reaches the filter), `isScribbleStroke`, the bounds query with the 4 pt inflation, and `findScribbleEraseTargets`. Holds 62 tests and the report (2 tests, skipped unless `--mode hf5-report`). |
| `docs/notes/HF5.md` (new) | This note. |

Unchanged: `src/ink/scribble.ts`, `src/engine/input/config.ts`, `src/engine/gestures/scribbleFilter.ts`, their tests, all
UI copy, the Welcome seed (welcomeSeed hash unchanged), ADRs and e2e.

## What makes speed matter (verified in code and by the sweep)

1. **The window, the only explicit time rule.** `backAndForth` is at
   [scribble.ts:404-422](../../src/ink/scribble.ts). It looks for `minReversals` (3) consecutive sharp reversals that
   turn opposite ways, are joined by near-straight legs, and satisfy `turn.t - first.t <= windowMs` (line 417). The span
   from the first to the third reversal is two passes. The filter passes `INPUT_CONFIG.scribbleWindowMs` (700) through
   ([scribbleFilter.ts:41](../../src/engine/gestures/scribbleFilter.ts)). `eligible()` and the rest of the filter have
   no time rule.
2. **Smoothing.** It is not a factor at the defaults. The default pen has stabiliser 0, so the spine is the raw samples
   on the 1/64 pt grid, and slow tips stay sharp enough for the 150° re-measure. Every sweep cell that fails at 700 ms
   becomes scribble-shaped once the window is raised, except the geometric limits in item 4. Non-default stabiliser
   values were not swept (open issue 3).
3. **Sample density.** It acts through sensor noise. A slow leg holds more samples, so per-sample noise adds more arc
   length. That lifts the path ratio (rule 2, which helps) but lowers leg straightness (`MIN_LEG_STRAIGHTNESS` 0.6,
   [scribble.ts:89](../../src/ink/scribble.ts)). Short legs (12 pt) slower than about 500 ms per pass fail straightness
   at any window.
4. **Limits that are not about speed**, the same at every speed:
   - 3 passes make only 2 reversals;
   - 4 passes of 12 or 48 pt fall short of 4 × the bounds diagonal (4 passes of 24 pt pass only at 900 ms and slower,
     once noise has added length);
   - slanted (60°) scribbles of 5 or 6 passes mostly fail the path ratio, because the axis-aligned bounds diagonal is
     longer for a slanted shape.
5. **HF3's draw-and-hold** (including `steadyLiftReadings`). No sweep scribble snapped at zoom 1. The 12 to 48 pt
   scribbles are under the size gate, and the half-cosine tips never dwell for the hold delay. Zooms above 1 were not
   swept (open issue 4).

## Sweep: deliberate scribbles over a written word (base = head, window 700 ms)

Every cell is one scribble across a wavy written word, run through the editor's path.

- **E** means it erases the word today.
- A number is the shortest window (ms) that makes the stroke scribble-shaped. It would erase at that window: the target
  rules accept the word in every cell tested.
- **—** means no window helps.

Pass durations of 150 to 1,200 ms (750 added), 3 to 8 passes (5 and 8 added), legs of 12, 24 and 48 pt; horizontal
legs (H), vertical (V) and slanted 60° (S); tremor, noise and pressure as in "Files changed". Loop scribbles are not
swept: the detector rejects one-way turning by design (cursive `l`, `e` and coils), at every speed.

| Legs × passes | 150 ms | 250 ms | 350 ms | 500 ms | 700 ms | 750 ms | 900 ms | 1200 ms |
|---|---|---|---|---|---|---|---|---|
| H 12 pt × 3 | — | — | — | — | — | — | — | — |
| H 12 pt × 4 | — | — | — | — | — | — | — | — |
| H 12 pt × 5 | — | — | **E** | — | — | — | — | — |
| H 12 pt × 6 | **E** | **E** | 714 | 975 | 1406 | — | — | — |
| H 12 pt × 8 | **E** | **E** | 704 | 963 | 1317 | 1363 | — | — |
| H 24 pt × 3 | — | — | — | — | — | — | — | — |
| H 24 pt × 4 | — | — | — | — | — | — | 1725 | 2421 |
| H 24 pt × 5 | — | — | 713 | 959 | 1342 | 1459 | 1746 | 2471 |
| H 24 pt × 6 | **E** | **E** | **E** | 950 | 1367 | 1471 | 1667 | 2355 |
| H 24 pt × 8 | **E** | **E** | **E** | 958 | 1338 | 1405 | 1700 | 2138 |
| H 48 pt × 3 | — | — | — | — | — | — | — | — |
| H 48 pt × 4 | — | — | — | — | — | — | — | — |
| H 48 pt × 5 | **E** | **E** | **E** | 1034 | 1405 | 1525 | 1842 | 2379 |
| H 48 pt × 6 | **E** | **E** | **E** | 984 | 1396 | 1409 | 1742 | 2442 |
| H 48 pt × 8 | **E** | **E** | **E** | 975 | 1305 | 1450 | 1763 | 2300 |
| V 12 pt × 3 | — | — | — | — | — | — | — | — |
| V 12 pt × 4 | — | — | — | — | — | — | — | — |
| V 12 pt × 5 | — | — | — | 988 | 1388 | — | — | — |
| V 12 pt × 6 | **E** | **E** | **E** | — | 1471 | 1505 | — | — |
| V 12 pt × 8 | **E** | **E** | **E** | 850 | 1384 | 1413 | — | — |
| V 24 pt × 3 | — | — | — | — | — | — | — | — |
| V 24 pt × 4 | — | — | — | — | — | — | 1838 | 2371 |
| V 24 pt × 5 | — | **E** | **E** | 1025 | 1384 | 1488 | 1854 | 2484 |
| V 24 pt × 6 | **E** | **E** | **E** | 971 | 1330 | 1500 | 1688 | 2338 |
| V 24 pt × 8 | **E** | **E** | **E** | 938 | 1367 | 1438 | 1663 | 2317 |
| V 48 pt × 3 | — | — | — | — | — | — | — | — |
| V 48 pt × 4 | — | — | — | — | — | — | — | — |
| V 48 pt × 5 | **E** | **E** | **E** | 1000 | 1446 | 1505 | 1792 | 2421 |
| V 48 pt × 6 | **E** | **E** | 704 | 938 | 1379 | 1513 | 1759 | 2346 |
| V 48 pt × 8 | **E** | **E** | **E** | 975 | 1367 | 1475 | 1700 | 2171 |
| S 60° 12 pt × 3 | — | — | — | — | — | — | — | — |
| S 60° 12 pt × 4 | — | — | — | — | — | — | — | — |
| S 60° 12 pt × 5 | — | — | — | — | — | 1550 | — | — |
| S 60° 12 pt × 6 | — | — | — | 988 | — | 1413 | — | — |
| S 60° 12 pt × 8 | **E** | **E** | **E** | 975 | 1363 | — | — | — |
| S 60° 24 pt × 3 | — | — | — | — | — | — | — | — |
| S 60° 24 pt × 4 | — | — | — | — | — | — | — | — |
| S 60° 24 pt × 5 | — | — | — | — | — | — | 1784 | — |
| S 60° 24 pt × 6 | — | — | — | — | 1238 | 1480 | 1713 | 2355 |
| S 60° 24 pt × 8 | **E** | **E** | **E** | 946 | 1221 | 1492 | 1734 | 2200 |
| S 60° 48 pt × 3 | — | — | — | — | — | — | — | — |
| S 60° 48 pt × 4 | — | — | — | — | — | — | — | — |
| S 60° 48 pt × 5 | — | — | — | — | — | — | — | — |
| S 60° 48 pt × 6 | — | — | — | — | — | — | — | 2217 |
| S 60° 48 pt × 8 | **E** | **E** | **E** | 959 | 1292 | 1442 | 1800 | 2296 |

How to read it:

- Every cell at 500 ms or more is **not E**. Today a scribble erases only when two passes take at most 700 ms.
- Across the dense cells (H and V, 24 and 48 pt, 6 and 8 passes) the shortest window is 1.7 to 2.1 times the pass time.
  The test `the window spans two passes` pins this at 1.6 to 2.2 for passes of 350 to 1,200 ms.
- Covering passes of up to 750 ms (with ±6 % jitter) needs a window of about **1,550 ms**. The largest value measured
  is 1,550 (S 12 pt × 5 passes).

## False-positive corpus (the release gate)

Every run is one pen stroke over a scene of existing ink, through the same path. The base is the 700 ms window, and the
head is the same, since nothing changed. To test the proposed change, each run was also decided at longer windows.

Each cell gives *runs that erase anything / runs that erase something the 700 ms window leaves*, out of the runs in the
second column.

| Group | Runs | 700 ms (base = head) | 750 | 800 | 900 | 1,000 | 1,200 | 1,500 | 1,550 | 1,600 | 2,000 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| a) HF3's handwriting glyphs | 3,888 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| a) zigzag letters and words | 3,024 | 103/0 | 114/**11** | 118/**15** | 137/**34** | 144/**41** | 176/**73** | 197/**94** | 197/**94** | 197/**94** | 211/**108** |
| b) hatching and shading | 420 | 3/0 | 3/0 | 3/0 | 5/**2** | 5/**2** | 6/**3** | 6/**3** | 7/**4** | 7/**4** | 7/**4** |
| c) strike-throughs and underlines | 56 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| d) circling and arrows | 120 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |

**Base and head per group** (both 700 ms): a) 103 of 6,912 runs erase, all of them zigzag runs; b) 3 of 420; c) 0 of
56; d) 0 of 120. The head adds 0. The 106 erases on base are today's behaviour (open issue 2).

The groups:

- **a) Handwriting.**
  - Glyphs: HF3's 27 handwriting glyphs (`HANDWRITING`), plus 21 zigzag letters and words: `m`, `n` (print and
    angular), `k`, `mmm` (joined, and angular narrow), `nnnn`, `www` (joined and narrow), `vvvv` (joined and narrow),
    `zzz`, `zigzag`, `MMM`, `NNN`, `WWW`, `ZZZ`, cursive `minimum`, `4444` and `777`. HF3's glyph set already holds
    single `m`, `n`, `w`, `v`, `z`, `M`, `W`, `N`, `V`, `Z`, `4` and `7`.
  - Writing: x-heights of 12, 18 and 26 pt, at 12 speeds from 60 down to 5 glyph units per second. HF3 calls 20 normal
    and 8 slow; 20 u/s is 30 pt/s at a 12 pt x-height.
  - Four scenes: over a word; over a dot, a dash and a tick; between two words; across an underline and a strike-through.
- **b) Hatching and shading.**
  - Regions: inside circles (closed, closed with a label, and open with an 80° gap), boxes (empty and with a label), a
    triangle, the band between two lines over a word, and cross-hatching a hatched box.
  - Variables: pitch 2.5 and 4 pt; tips 1 pt short of the edge, or 0.5 or 2.5 pt past it; 30 to 200 pt/s.
  - Rules exercised: SHADING_INSIDE, BOUNDARY_TIP and CLOSED_GAP.
- **c) Strike-throughs and underlines.** Single, double and there-and-back strike-throughs, single, double and wavy
  underlines, and a second strike over the first, at 30 to 250 pt/s.
- **d) Circling and arrows.** Circling of 1 to 1.3 turns, and long and short arrows with the head in the same stroke or
  as a separate V, with barbs of 20° to 40°, at 40 to 300 pt/s.

The new erases:

- **a)** All come from zigzag runs written over ink (a word, small marks, or the underline and strike-through): joined
  `W` and `M`, then joined and narrow `w` and narrow `v`. None come from "between two words", and none from HF3's
  glyphs, which are never scribble-shaped at any window. The 11 new erases at **750 ms** are joined `W` at 33 u/s
  (x-heights 12, 18 and 26 pt) and joined `M` at 48 u/s (26 pt). At 800 ms, narrow `v` at 20 u/s joins them. At
  900 ms, joined `w` at 20 u/s does too, and at 1,000 ms narrow `w` at 15 u/s.
- **b)** All come from hatching inside the **open circle** (80° gap) at 90°, that is horizontal hatch lines, which
  erases the circle: at 80 pt/s from 900 ms, and at 50 pt/s from 1,550 ms. The same hatching at 120 and 200 pt/s
  already erases it today (3 runs; open issue 2).
- **c) and d)** No erases at any window.

## Rules tried, and why none of them helps

| Candidate | Why it fails on the corpus |
|---|---|
| A longer window alone (the default approach) | New erases from 750 ms on (table above). |
| A smaller step (750, 800, 900 ms) | New erases at every step: 11, 15 and 34 in a), and 2 in b) from 900 ms. Speed is continuous. A scribble-shaped letter with legs of L pt passes a window of w seconds at any speed above 2L/w pt/s, so every window above 0.7 s adds the speeds from 2L/w up to 2L/0.7 pt/s. |
| A limit per pass instead of the window | Not run separately (reasoning). For passes of equal length, a limit of P per pass is the same as a window of 2P, and zigzag letters have passes of equal length, as scribbles do. A limit that admits passes of 750 ms therefore admits the even-paced writing that a 1,500 ms window admits, and keeps its new erases. |
| Drift per pass, i.e. how far each leg moves sideways | Narrow `www` drifts about 0.14 of a leg per pass; the dense sweep scribble drifts 0.12. A real scribble over a word drifts more, so a limit would reject real scribbles first. |
| More reversals for slow scribbles | Joined `www`, `vvvv`, `MMM` and `WWW` make 7 to 11 alternating reversals in a row. |
| Path ratio, leg length, turn sharpness | They overlap: a narrow `v` turns by 150° to 160°, a dense scribble by about 166°. Raising `turnAngleDeg` would reject real, wider scribbles. |
| Target size or coverage | The writing covers the ink it crosses as fully as a scribble covers a word. |
| Tip dwell, pressure | No separation in the corpus. Pencil traces from Kavin's iPad are needed to say more (option 2 below). |
| Leg direction: the longer window only for horizontal legs, or only for vertical ones | The new erases split by direction. Every one in a) has steep legs (`W`, `M`, `w`, `v`), and every one in b) is horizontal hatching. A horizontal-only window still fails b) from 900 ms, and a vertical-only one fails a) from 750 ms. Either would also make slow scribbles erase in one direction only. |

## Tests and commands

All commands ran from the worktree after `. scripts/env.sh`.

| Command | Result |
|---|---|
| `npx vitest run src/ink/scribble.test.ts src/engine/gestures/scribbleFilter.test.ts --maxWorkers=2` (base, before any work) | 52 passed |
| `nice -n 10 npx vitest run src/engine/gestures/scribbleSpeedCorpus.test.ts --maxWorkers=2` | 62 passed, 2 skipped (the report), 18.4 s |
| `nice -n 10 npx vitest run src/ink/scribble.test.ts src/engine/gestures/scribbleFilter.test.ts src/engine/tools/holdSnapCorpus.test.ts --maxWorkers=2` | 130 passed (31 + 21 + 78), unchanged from base |
| `check-changed.sh -b 59794dc -V` (Prettier and ESLint on the changed files, incremental tsc on all four projects) | PASS |
| `nice -n 10 npx vitest run src/engine/gestures/scribbleSpeedCorpus.test.ts --maxWorkers=1 --mode hf5-report -t "HF5 report"` | 2 passed; printed the tables above in about 2 min 20 s |

What the committed corpus test checks:

- **Sweep.**
  - Fast scribbles erase the word (passes of 150 and 250 ms; 6 or 8 passes; 24 or 48 pt; H or V).
  - The shortest accepting window is 1.6 to 2.2 times the pass time.
- **Guard.** For every glyph in a), every region in b), and the c) and d) groups, `SCRIBBLE_FILTER_CONFIG` erases
  nothing the 700 ms window leaves. c) and d) erase nothing at all. A future window change fails here and names the runs.
- **Why the window stays at 700 ms.**
  - At 750 ms, joined `W` written at 33 u/s (x-heights 12, 18 and 26 pt) and joined `M` at 48 u/s (26 pt) erase the
    word they are written over.
  - At 1,550 ms, horizontal hatching at 80 pt/s erases an open circle (3 runs).

What is not here:

- **Fail-first unit tests.** There is no behaviour change to prove fail-first. The two "why" tests pass on base, and
  they record the evidence that blocks the change.
- **The `e2e/hf5-scribble-slow.spec.ts` spec and the queued gate.** Not written and not run, because nothing ships. The
  spec's first case (a slow scribble erases a word and one Undo restores it) fails by design while the change is held.
  Its "slow handwriting and slow shading do not erase" cases run through the same detector path in the unit corpus.
  `e2e/gestures-hud.spec.ts` was not rerun: no source changed.
- **Bundle.** Editor chunk delta 0. No `src` file outside tests changed, so I did not rebuild.

## Decisions

1. **Hold the change.** This follows the task's gate. The base and head counts per group are equal at 700 ms, and every
   longer window adds erases.
2. **Committed the corpus** as a guard plus a report instead of throwing it away.
   - The next attempt starts from data, and any future window change is caught.
   - Runtime: 18 s on one worker. The longest test takes 2.1 s, well inside the 20 s per-test limit.
3. **Value-based seeds** in the false-positive generators, so a run gets the same stroke in the guard, the "why" tests
   and the report. Sweep seeds are index-based, as in the table above, so the table reproduces.

## Open issues

1. **The owner's request is still open.** Slow scribbles (passes over about 350 ms) do not erase. The current behaviour
   is the documented trade-off.
2. **This is a bug today, not caused by HF5, and not fixed here.** Narrow `www` and `vvvv` and joined `WWW` and `MMM`
   written directly over existing ink, at 20 u/s (normal speed) and faster, are scribble-shaped and erase it. That is
   103 of the 3,024 zigzag runs at 700 ms: 45 over a word, 41 over small marks and 17 across an underline and a
   strike-through. Hatching inside an open circle at 120 to 200 pt/s erases the circle (3 of 420 runs). Both are
   undoable (one Undo step), but they are false erases. Proposed for KNOWN_ISSUES.
3. A pen stabiliser above 0 was not swept.
4. Zoom above 1 was not swept for draw-and-hold. Slow scribble tips at high zoom might snap a shape before the filter
   runs (unverified).
5. Short slow legs (12 pt at 500 ms per pass or slower) fail `MIN_LEG_STRAIGHTNESS` at any window, so a longer window
   alone would not help small scribbles anyway.

## Options for the next release (owner's choice)

1. **Accept the trade-off.**
   - Raise both windows to about **1,550 ms**. That reaches passes of 750 ms with ±6 % jitter.
   - Cost: slow narrow zigzag writing over ink erases it (94 runs in a) at 1,550 ms) and so does slower hatching in
     open shapes (4 in b)). Each is one Undo away.
   - A middle value such as 1,000 ms reaches most passes of 500 ms and costs 41 runs in a) and 2 in b).
2. **Find a real discriminator first.** Record a few slow scribbles and slow `www`/`vvvv` lines on Kavin's iPad (the
   Test Pad's trace export, if the coordinator wants one), then re-run this corpus with them.
3. **Make slow scribbling explicit.** For example, a scribble that ends with a short hold could erase at any speed. That
   is a new interaction with design and ADR work, not a hotfix.

## Retest steps for Kavin (real iPad)

Nothing changes in this hotfix, so there is nothing new to retest. To see today's limit:

1. Write a word, then scribble over it with quick back-and-forth passes (6 or more passes, each taking about a quarter
   of a second). The word erases. Tap Undo once and it comes back.
2. Scribble over another word at the slow pace you prefer. It stays as ink (shading). This is the held part of the
   request.

## Proposed ADR-0006 §4 text (scribble-to-erase row)

Replace the first rule of the row:

> ≥ 3 direction reversals (turning angle > 150° on the filtered path) within some 700 ms window

with:

> ≥ 3 direction reversals (turning angle > 150° on the filtered path) within some 700 ms window, which is two passes of
> about 350 ms each. Slower scribbles stay ink: HF5 (2026-12-09, `scribbleSpeedCorpus.test.ts`) found that any longer
> window lets slow zigzag writing (`w`, `v`, `W`, `M`) erase the ink it crosses (from 750 ms) and slow hatching erase
> an open shape (from 900 ms). The window stays at 700 ms until a rule separates them.

and append to the row's corpus sentence ("A handwriting corpus … must produce zero erases."):

> HF5's corpus holds every window change to the 700 ms window: handwriting, hatching and shading, strike-throughs and
> underlines, and circling and arrows, at slow, normal and fast speeds, may add no erase.
