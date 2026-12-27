# TRAIN-17: full tests (2026-12-27)

Branch `Kav-1n/train-17`, started at `2a036f93`. Tested by Claude Sonnet 5.6. The whole gate ran on `2a036f93`; the only
commit after it adds this note. Nothing was merged, pushed or deployed. To be checked by another worker.

**Result: every check passes. All 2,078 browser tests ended passed (1,917) or skipped (161); none failed or was flaky.**
No job was cut or run twice, so there is no failure to explain and no comparison run on `7407f32f`.

## What changed for Kavin

- **Adding pages while writing:** if the Pencil is on the page when a new page arrives (Insert PDF, Duplicate, a slow
  add), the page you are writing on stays under the Pencil, also when it is the lower of two on screen. The view does
  not jump to the new page, during the stroke or after it. Scroll to the new page when you want it.
- **Tab with a keyboard:** a button or link that Tab lands on is moved out from under the toolbar and the page number.

Worth knowing:

- If a wider page (for example a landscape PDF) arrives while the Pencil is down, the zoom stays as it was and fit width
  is off afterwards. **Fit width** brings it back.
- If a page above the one you write on is deleted or moved, the view may settle once after you lift the Pencil.
- A page key or page button pressed with a finger after the Pencil is down still moves the page.
- While the Pencil writes, the toolbar and the corner buttons ignore fingers (palm protection, not new).

## What is in

`git merge-base --is-ancestor` succeeds for `7407f32f` (uploaded and live) and for `3a1eaa91` (FOCUS-CLEAR). Nothing
needed merging.

| Part | One test (passed in this run) | One line |
|---|---|---|
| FOCUS-CLEAR | `e2e/focus-clear.spec.ts:233` "Tab / Shift+Tab to a link on the last page under the {bar} brings it clear" | `src/engine/core/engine.ts:972` `panClearOfBars(` |
| LEFTOVERS-17 | `e2e/pen-stop-lower.spec.ts` "[PEN-STOP] lower page: a page added between" | `src/engine/core/engine.ts:729` `const kept = cameraModel.held() ? (router?.heldPageId() ?? anchor.pageId) : undefined;` |

**Commits after their review: none that change code or tests.**

- FOCUS-CLEAR: the check of fix 1 covered up to `4d8eba62`; after it only `3a1eaa91`, which adds the check's own note.
- LEFTOVERS-17: the check of fix 1 covered up to `1d4f0359` (the merge `484bd4ef` was covered by the first review);
  after it only `2a036f93`, which adds the check's own note.

## Gate

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| `tokens:check` | 320/320 |
| Unit tests with coverage (`--maxWorkers=2`) | 447 files passed, 1 skipped; 6,000 passed, 2 expected fail, 3 skipped; statements 90.68 %, branches 81.36 %, functions 89.65 %, lines 92.37 % |
| `build`, `check:dist` | pass (419 files) |
| `check:bundle` | library entry 195.9 of 200 KB (**4.1 KB free**); editor 234.9 of 250 KB (**15.1 KB free**); precache 10.16 of 12 MB |
| `check:deps` | pass (597 packages) |
| `audit` | pass (4 moderate, no high or critical) |
| Browser, 8 CI projects | 2,078 tests (same count as `playwright test --list`, none twice): 1,917 passed, 161 skipped, **0 failed, 0 flaky** |
| Visual baselines (part of the above) | 19 passed, 15 skipped; no baseline changed |

The browser suite ran against one `build:e2e` output with 2 workers, `CI=1`, each job through `heavy.sh` with an 890 s
cap. The stages were run one by one, not through `npm run ci`. No app code, test or baseline was changed.

| Project | Passed | Skipped |
|---|---|---|
| `webkit-landscape` | 582 | 44 |
| `webkit-portrait` | 518 | 108 |
| `chromium-landscape` | 606 | 5 |
| `webkit-pro13` | 43 | 1 |
| `webkit-1024` | 44 | 1 |
| `webkit-split` | 45 | 1 |
| `webkit-slim` | 72 | 1 |
| `chromium-desktop` | 7 | 0 |

| Shard | Passed | Skipped | Failed or flaky | Minutes |
|---|---|---|---|---|
| 1/28 | 69 | 6 | 0 | 5.0 |
| 2/28 | 74 | 1 | 0 | 5.3 |
| 3/28 | 58 | 17 | 0 | 3.8 |
| 4/28 | 66 | 9 | 0 | 5.4 |
| 5/28 | 75 | 0 | 0 | 3.8 |
| 6/28 | 72 | 3 | 0 | 4.0 |
| 7/28 | 72 | 2 | 0 | 4.4 |
| 8/28 | 70 | 4 | 0 | 3.4 |
| 9/28 | 61 | 13 | 0 | 5.6 |
| 10/28 | 73 | 1 | 0 | 5.7 |
| 11/28 | 61 | 13 | 0 | 4.4 |
| 12/28 | 52 | 22 | 0 | 3.8 |
| 13/28 | 65 | 9 | 0 | 3.7 |
| 14/28 | 48 | 26 | 0 | 3.0 |
| 15/28 | 73 | 1 | 0 | 2.8 |
| 16/28 | 66 | 8 | 0 | 3.5 |
| 17/28 | 57 | 17 | 0 | 3.3 |
| 18/28 | 74 | 0 | 0 | 2.9 |
| 19/28 | 74 | 0 | 0 | 2.8 |
| 20/28 | 73 | 1 | 0 | 3.5 |
| 21/28 | 74 | 0 | 0 | 4.7 |
| 22/28 | 72 | 2 | 0 | 3.6 |
| 23/28 | 73 | 1 | 0 | 3.7 |
| 24/28 | 74 | 0 | 0 | 3.7 |
| 25/28 | 73 | 1 | 0 | 3.0 |
| 26/28 | 73 | 1 | 0 | 14.1 |
| 27/28 | 72 | 2 | 0 | 8.8 |
| 28/28 | 73 | 1 | 0 | 6.2 |

Shard 26 took 14.1 minutes of its 14.8 minute cap (load about 13 on 4 CPUs). A next run on a busy server may need more
shards.

The three tests known to be unsteady all passed: `c2b-text-canvas.spec.ts:1199` (50 ms preview budget),
`q2-a11y-audit.spec.ts:754` and `b13/onboarding.spec.ts:490`.

## Logs

`.shots/train17/` (ignored by git), to be kept until another worker has checked them: `gate/` (`shard-N.log`,
`shard-N.json`, `unit.log`, `vitest-projects.json`, build and check logs), `gate-*.log` (format, typecheck, lint,
tokens, deps, audit), `drive.log`, the job scripts, `totals.cjs` and `pick.cjs`. `.shots/train16/` was not touched.

## Kavin's iPad list (at most 3 minutes, after an upload)

Nothing here was tried on an iPad. Note the step number if something looks wrong.

1. **Two pages in view (1 min):** show the end of page 1 and most of page 2. Write on page 2 and, with the Pencil still
   down, tap the add-page button (page with a plus) in the bottom corner with a finger. Expected: the tap is ignored while the Pencil writes. If a
   page is added anyway, page 2 must stay under the Pencil and the line must stay whole.
2. **Insert PDF while writing (1.5 min):** same view. Choose **Insert PDF…**, pick a PDF with many pages, and keep
   writing on page 2 while it loads. Expected: page 2 does not move, the writing stays where you put it, and the page
   count goes up.
3. **Tab (30 s, only with a keyboard):** at the end of the note, press Tab until **Add page** and **Choose template…**
   after the last page are selected. Both should be fully visible, not under the toolbar or the page number.
