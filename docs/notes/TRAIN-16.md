# TRAIN-16: assembly and full tests (2026-12-25)

Branch `Kav-1n/train-16`, from `b580fb64` (uploaded and live). Assembled and tested by Claude Sonnet 5.6. Gate run on
`71cff4aa`; the only commit after it adds this note. Nothing was pushed or deployed. To be checked by another worker.

**Result: every check passes. All 1,847 browser tests ended passed or skipped, none failed or flaky.** Four things went
wrong on the way (below); one of them, a single failure of a PEN-STOP guard test, has no proven cause.

## What changed for Kavin

- **Swipe to add a page:** at the end of a note, pull up with a finger and hold still for a moment. The sign changes
  from "Pull to add page" to "Release to add page"; if you keep moving, it does not change. Letting go then adds one
  page. A quick swipe adds nothing.
- **The page stops under the Pencil:** if the page is still gliding or jumping when the Pencil touches it, it stops at
  once, so the ink lands under the tip. If you were pulling past the end, no page is added. If your finger had been down
  for more than about three quarters of a second, the page stays put until you lift the Pencil; after a shorter pull it
  goes back at once to where it was before your finger moved.

Worth knowing:

- Resting your finger for a moment while pulled past the end counts as "pull and release", also if you only stopped to
  read. The sign shows "Release to add page" first. A very slow continuous scroll can do the same.
- A mouse click or Pencil tap that draws nothing also stops a gliding page.

## What is in

| Commit | What |
|---|---|
| `9d5f299e` | merge of `4ee2207e` (`Kav-1n/pull-add-check1`, PULL-ADD-PAGE) |
| `121002ea` | merge of `87cd1436` (`Kav-1n/pen-stop-review`, PEN-STOP) |
| `9c935d24` | `git cherry-pick -x e7d7b7ca`: only `e2e/type-scroll.spec.ts` |
| `71cff4aa` | new browser test: the Pencil lands during a pull past the end |

`e7d7b7ca` holds no other file, so none was dropped. The rest of `Kav-1n/focus-clear` is not in.

**Conflicts: one,** the expected `src/engine/camera/camera.test.ts`: both `describe` blocks are kept (24 tests pass).
`camera.ts`, `engine.ts` and `types.ts` were changed by both sides and merged by themselves. `input/router.ts` was
changed by PEN-STOP only.

| Part | One test | One line |
|---|---|---|
| PULL-ADD-PAGE | `e2e/pull-add-page.spec.ts` "a pull shows the sign, adds one page on release, goes to it, and one Undo removes it" | `src/engine/core/engine.ts:1111` `pullRoom: () => cameraModel.roomBelow(),` |
| PEN-STOP | `e2e/pen-stop.spec.ts` "a pen down during a glide stops it" | `src/engine/input/router.ts:686` `host.camera.hold();` |

In the files both sides changed: `camera.ts:313` `roomBelow()` and `camera.ts:427` `hold()`; `engine.ts:1111` and
`:1210` (`cameraModel.hold()`); `types.ts:209` `holdCount` and `:585` `PullSnapshot`.

**New test** (`e2e/pull-add-page.spec.ts`, "[PEN-STOP] the Pencil lands while pulling / ready to release"): no page is
added, the page stands still while the Pencil is down, ink shows under each point of the stroke, and the page springs
back to the end after the lift. It passed 60 of 60 (both states, `chromium-landscape`, `webkit-landscape`,
`webkit-portrait`, 10 repeats). With the one line `host.camera.hold();` removed, all 6 runs failed. The pull in it is
older than 750 ms; a younger finger scroll is undone by the existing palm rule when the Pencil lands, and that case is
not in this test.

No app code and no baseline was changed during assembly.

## Gate

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| `tokens:check` | 320/320 |
| Unit tests with coverage (`--maxWorkers=2`) | 446 files passed, 1 skipped; 5,985 passed, 2 expected fail, 3 skipped; statements 90.7 %, branches 81.41 %, functions 89.65 %, lines 92.37 % |
| `build`, `check:dist` | pass (419 files) |
| `check:bundle` | library entry 196.0 of 200 KB (**4.0 KB free**); editor 233.9 of 250 KB (**16.1 KB free**); precache 10.16 of 12 MB |
| `check:deps` | pass |
| `audit` | pass (4 moderate, no high or critical; `package.json` and the lockfile are unchanged from `b580fb64`) |
| Browser, 8 CI projects | 1,847 tests: 1,688 passed, 159 skipped, **0 failed, 0 flaky** |
| Visual baselines (part of the above) | 19 passed, 15 skipped; no baseline changed |

The browser suite ran against one `build:e2e` output with 2 workers, `CI=1`, each job through `heavy.sh`. The stages
were run one by one, not through `npm run ci`, so "every project ran tests" comes from the JSON reports
(`.shots/train16/totals.cjs`).

| Job (`--shard`) | Passed | Skipped | Minutes |
|---|---|---|---|
| 1/14 | 125 | 7 | 7.3 |
| 2/14 | 112 | 20 | 8.3 |
| 3/14 | 123 | 9 | 7.1 |
| 4/14 | 126 | 6 | 7.5 |
| 5/14 | 118 | 14 | 6.9 |
| 6/14 | 97 | 35 | 5.4 |
| 7/14 | 97 | 35 | 6.6 |
| 8/14 | 123 | 9 | 6.0 |
| 9/14 | 115 | 17 | 5.3 |
| 10/14 | 131 | 1 | 6.1 |
| 11/14 | 131 | 1 | 7.1 |
| 12/14 | 131 | 1 | 5.9 |
| 25/28 (first half of 13/14) | 66 | 0 | 7.8 |
| 26/28 (second half of 13/14) | 65 | 1 | 9.0 |
| 14/14 | 128 | 3 | 9.1 |

| Project | Passed | Skipped |
|---|---|---|
| `webkit-landscape` | 505 | 44 |
| `webkit-portrait` | 441 | 108 |
| `chromium-landscape` | 531 | 3 |
| `webkit-pro13` | 43 | 1 |
| `webkit-1024` | 44 | 1 |
| `webkit-split` | 45 | 1 |
| `webkit-slim` | 72 | 1 |
| `chromium-desktop` | 7 | 0 |

## What went wrong on the way

1. **`pen-stop.spec.ts` "a pen hover, a palm and a finger tap leave a glide going", `webkit-landscape`: failed once,
   cause unknown.** It was in the first targeted run of the three specs, before the gate, on the merged tree. The page
   glided after the finger tap but not after the palm or the hover. It did not happen again: 20 of 20 passed on the
   merged tree, 20 of 20 on `87cd1436`, 20 of 20 on `b580fb64` (one test at a time per worker, that project only), and
   it passed in the full suite. My unproven guess: the glide ran out before the later checks, since the failing run
   took 21 s against about 3 s.
2. **The new test failed in that run on both WebKit projects: a fault in the test.** It read the "end of the note"
   position before the frame after the scroll was drawn, so it got the top of the note. It now reads after two frames
   and asserts that the position is not the top. Fixed before `71cff4aa`.
3. **Two jobs ran past the 890 s cap.** The first targeted run (two `type-scroll` tests shown failed with "browser has
   been closed" are the cut, and both specs passed in the gate) and shard 13 of 14 (91 of 132 done, none failed). Load
   was 10 to 14 on 4 CPUs. Shard 13 was run again as 25/28 and 26/28, the same 132 tests (compared with `--list`).
4. **A cut job left its preview server on port 4980,** so the next job could not start and ran no test. I stopped that
   process (its working directory was this worktree); the job scripts now do this themselves.

The known 50 ms budget at `c2b-text-canvas.spec.ts:1199` passed in this run.

## Logs

`.shots/train16/` (ignored by git), to be kept until another worker has checked them:

- `gate/`: `shard-N.log`, `shard-N.json`, `shard-13-capped.log`, `unit.log`, `vitest-projects.json`, build and check
  logs.
- `gate-*.log`: format, typecheck, lint, tokens, deps, audit.
- `new-run1/` (error texts of failures 1 and 2), `new-repeat`, `mutant`, `guard-*` logs and JSON reports.
- `new-specs.log` (the cut first run), the job scripts and `drive.sh`.

## Left for the coordinator

- `docs/notes/PULL-ADD-PAGE.md` says Kavin sees the pictures of the sign before it is merged. They are not in this
  worktree; the PULL-ADD review read them in `t14u-search/.shots/pull-add/`.
- The library entry has 4.0 KB left of its 200 KB limit.

## Kavin's iPad list (at most 5 minutes, after the upload)

Note the step number if something looks wrong.

1. **Swipe adds a page (1 min):** scroll to the end of a note, pull up with one finger, hold still for a moment until the
   sign says "Release to add page", and let go. One page should appear. Undo removes it.
2. **A quick swipe does not (1 min):** at the end of the note, flick up quickly four or five times. No page should be
   added.
3. **Writing right after a scroll (2 min):** flick the page and, while it still glides, write a word with the Pencil. The
   page should stop at once and the ink should be under the tip. Try again while pulling past the end with the sign
   showing: no page is added.
4. **Resting hand (1 min):** write near the bottom of the last page with your hand resting on the screen. The page should
   not move and no page should be added.
