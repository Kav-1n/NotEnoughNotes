# TRAIN-16 check (2026-12-26)

Checked `b580fb64..5d828427` on `Kav-1n/train-16-check`. Done by Claude Sonnet 5.6, which did not build the train. No app
code and no test changed. Temporary browser probes were run and then removed; copies are in the logs folder.

## Verdict: READY TO MERGE

No fault in the app of medium severity or worse. Four low findings.

## Findings

1. **Low, wording (`docs/notes/TRAIN-16.md:11-12` and `:141-142`).** Neither "What changed for Kavin" nor iPad step 1
   says to hold still. The sign turns to "Release to add page" only after the finger has rested past the line for 0.2 s
   (`src/engine/gestures/pull.ts:12`). Someone who keeps pulling sees "Pull to add page" only. Suggested step 1: "pull up
   with one finger, hold still for a moment until the sign says Release to add page, then let go". "Worth knowing"
   mentions resting, but not as the way to do it.
2. **Low, wording (`docs/notes/TRAIN-16.md:14-15`).** "The page stays put until you lift the Pencil" holds only for a
   pull older than 0.75 s. If the Pencil lands sooner, the palm rule puts the page back where it was before the finger
   moved, at once (`src/engine/palm/shield.ts:428-433`). No page is added and the ink is under the tip (probe
   `young-pull-pen`, both engines). The note says so under "New test", not in the text for Kavin.
3. **Low, test weakness (`e2e/pen-stop.spec.ts:264-328`).** The one unexplained failure can be produced by slow frames
   alone. See below.
4. **Low, by reading plus an artificial probe (`src/features/templates/actions.ts:50-51`).** The new page is inserted and
   scrolled to after `await loadOps()`. A Pencil that lands before that runs does not stop the scroll, so the page moves
   under the stroke. Shown only with the pen-down sent in the same script task as the finger lift (no ink under the tip,
   both engines). With the pen-down one task later (0 ms timer) and at 16 to 600 ms the page stood still and the ink was
   under the tip. A real device runs the pending step between two input events once the chunk is loaded, so only the
   first swipe of a session could have a window, as long as the chunk takes to load (**unverified**). This is finding 3
   of the PEN-STOP review, now also reachable by the swipe.

## The unexplained failure: the glide ran out

I ran the unmodified test body with every animation frame made slow by a busy wait, on `webkit-landscape`, once as
written and once with the finger tap, palm and hover taken out.

| Added per frame callback | With the three inputs | Without them |
|---|---|---|
| 400 ms | `[true,false,false]` | `[true,false,false]` |
| 600 ms | `[true,false,false]` | `[true,false,false]` |
| 700 ms | `[true,false,false]` | `[true,false,false]` |
| 900 ms | `[false,false,false]` | `[false,false,false]` |

`[true,false,false]` is exactly what the failing run showed, and it needs none of the three inputs. The glide in this
test starts at 5 px/ms, decays by 0.998 per ms and stops under 0.02 px/ms, so it lasts about 2.8 s of wall time. The
test never checks that it is still running. A second probe with my own fling timing showed the same with and without
inputs.

So it is a test weakness, and slow frames are enough to explain it. It cannot be proved that this is what happened that
day, because the failing run recorded no timing (it took 21 s against about 3 s, which fits).

What the test should require: the glide is still alive when each input is judged. Give the finger tap, the palm and the
hover each their own fresh fling, and count a check only if less than about 2 s passed since the lift (or compare with a
control). A longer wait would make it worse. Driving time with Playwright's clock might also work (**not tried**).

## Point by point

1. **Merges: complete.** `git show --remerge-diff` is empty for `9d5f299e`. For `121002ea` it shows only the
   `camera.test.ts` conflict, resolved by keeping both blocks and closing the first one. `e2e/type-scroll.spec.ts` has
   the same blob as in `e7d7b7ca`. After `121002ea` only that file, the new test and `TRAIN-16.md` changed, and after
   the gate head `71cff4aa` only the note. Read: `camera.ts`, `camera.test.ts` (conflict), `engine.ts`, `types.ts`, plus
   `router.ts`.
2. **Swipe with PEN-STOP:** run on `chromium-landscape` and `webkit-landscape`.

   | Case | Result |
   |---|---|
   | Pencil during a young pull (under 0.75 s) | no page; page goes back (finding 2); ink under the tip |
   | Pencil during a ready two-finger pull, over 0.75 s | no page; page stands still; ink under the tip |
   | Pencil hover then down, pull 0.3 s and 0.9 s old | no page; ink under the tip |
   | Pencil after release (0 to 1,500 ms) | one page; ink kept on the page under the tip |
   | Pencil down first, then a finger pulls | no sign, no page, also after the Pencil lifts |
   | Second finger joins a ready pull | one page on the first lift, nothing more on the second |
   | Undo of the added page 30, 120, 500 ms into a glide | page removed; the view stays inside the note; next stroke under the tip |

   In the pull, hover and undo cases a wheel scroll afterwards still moved the page, so none was left held. The new
   test covers the older one-finger pull. Its spring back case is in `pen-stop.spec.ts`.
3. **Logs support the figures.** The 15 JSON reports hold 1,847 tests: 1,688 passed, 159 skipped, 0 failed or flaky.
   `--list` at `5d828427` gives the same 1,847 (by project, file, line and title), none missing or extra, so 25/28 plus
   26/28 lost nothing. All 8 projects in `scripts/ci.ts` are there. All 159 skips carry the `skip` annotation and no
   result but skipped. The only added skip in the diff is one Chromium-only guard in `pull-add-page.spec.ts`; no `.only`.
   Also matching: unit and coverage figures, bundle sizes, `check:dist` 419 files, tokens 320/320, new test 60/60, mutant
   6 of 6 failed, guard 20/20 on each of three trees, and 91 tests done in the capped shard 13.
4. See above.
5. Run here, at `5d828427`:

   | Check | Result |
   |---|---|
   | `format:check`, `typecheck`, `lint` | pass |
   | All unit tests (`--maxWorkers=2`) | 446 files passed, 1 skipped; 5,985 passed, 2 expected fail, 3 skipped |
   | `build`, `check:dist`, `check:bundle`, `check:deps`, `build:e2e` | pass; library entry 196.0 of 200 KB, editor 233.9 of 250 KB |
   | `pull-add-page`, `pen-stop`, `type-scroll`, all their projects | 142 passed, 2 skipped, 0 failed |

6. **"What changed for Kavin" and the iPad list:** plain and within 5 minutes. True except findings 1 and 2. One-finger
   pull works with the default "One finger: Scroll" (`src/app/services/device/keys.ts:96`).

## Stays unproven

- Anything on a real iPad with a real Pencil. All input here was synthetic `PointerEvent`s on Linux.
- What actually happened in the one failing run.
- Finding 4's window on a real first swipe.
- Rotation, resize or wheel during a held stroke, and a jump started after the Pencil is down (PEN-STOP review findings 2
  and 3), not probed again.
- I did not re-run the full browser suite, coverage, tokens or audit.

## Logs

`.shots/train16-check/` (ignored by git), to be kept until the coordinator is done with them: check logs, `specs.log` and
`specs.json`, `probe.log`, `probe2.log`, `slow.log`, the probe sources, the job script, `list.json` and `cmp.cjs`.
