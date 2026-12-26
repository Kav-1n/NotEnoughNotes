# LEFTOVERS-17: small leftovers from the TRAIN-16 and FOCUS-CLEAR checks

Date: 2026-12-26. Branch `Kav-1n/leftovers-17`: `7407f32f` (uploaded and live) plus a local `--no-ff` merge of
`3a1eaa91` (FOCUS-CLEAR), then this work. Built by Claude Sonnet 5.6. Nothing pushed or deployed. To be checked by
another worker.

## What changed for Kavin

- **Adding pages while writing:** if the Pencil touches the page while a new page is still on its way (Add page,
  Duplicate, Insert PDF, Move to page), the page is still added, but the view stays where you are writing. It does not
  jump after you lift either. Scroll to the new page when you want it.
- **Locked PDF page:** pressing Tab to a link under the unlock button no longer makes the page move.

## After the lift: no jump

The jump is dropped, not delayed. A word is many strokes, so a jump after "the lift" would pull the page away between
two letters. Staying put matches what a Pencil already does to a glide.

## 1. The jump

`scrollToPage` takes `since`: the Pencil/mouse hold count when the jump was asked for. It does nothing if a contact took
the page since, or holds it now (`src/engine/core/engine.ts`). Callers: `page.insertAfter`, `page.insertBefore`,
`page.duplicate`, `pdf.insertPages`, `selection.moveToPage`. Jumps with no wait (page keys, page pill, navigator, links)
are unchanged.

**What is and is not reachable.** TRAIN-16 check finding 4 expected a window while the page code loads. In the built app
there is none: `./operations` is already in the same chunk as the actions, and `loadOps()` is two microtasks, which no
real input can come between. So there was no chunk to hold back for Add page. The real cases are:

- Insert PDF, which waits for the PDF worker (held back in the test);
- Duplicate and Move to page, which wait for page documents;
- Add page pressed by a finger while the Pencil is already down.

The Add page, Insert before and Duplicate tests force the order in one script task (request, then Pencil down).

Insert before adds a page above the written one. The camera re-anchors and rounds to whole device pixels, so the written
page can shift by 1 px (seen on webkit-portrait). The test allows 1.5 px.

## Fix 1 (after `LEFTOVERS-17-review.md`)

Branch `Kav-1n/leftovers-17-fix1`, from `14551c2c`.

**Finding 1.** A relayout anchored on the page at the **top** of the view, so a change above the page being written on
moved it from under the Pencil and damaged the stroke. Now, while a Pencil or mouse holds the page:

- `refreshLayout` keeps the contact's page (`router.heldPageId()`) where it is on screen, by shifting the camera as far
  as that page moved in the layout (`camera.shift`). A contact off every page keeps the top page, as before.
- The zoom is not changed (`setExtent`). If another page width would have refitted it, fit width is off until the
  fit-width button is used again.
- Undo and Redo do not scroll to their page (`revealForHistory`).
- After the lift, a view left past the start or end of the note (a page deleted or moved down above) springs back.

Without a contact nothing changed. Every other re-anchor was looked at: the zoom box moves the camera only on its own
controls, the palm rule only rolls back a touch gesture, and rotation or resize is not a layout change (still listed in
`KNOWN_ISSUES.md`). Nothing on the pointer path changed, so first ink is as before.

**The written page itself removed.** As before this change: the camera anchors on the top page as without a contact, and
the stroke is **not stored** (`pages.edit` refuses a page that is not in the note). Undo of the removal brings the page
back without that stroke. A temporary probe gave the same view and the same result on `99b66f16` and on this fix. In
`KNOWN_ISSUES.md`.

**Finding 2.** The swipe test now waits two drawn frames before it reads the view.

**Finding 3.** When an add, Duplicate or Insert PDF leaves the view where it was, the live region says
"Page {current} of {total}" (`editor.pageLabel`, existing text). `scrollToPage` returns `false` for a dropped jump.
Move to page already announces its own result.

**Finding 4** (a mouse click also drops the jump): by design, unchanged.

## 2. The glide test

`e2e/pen-stop.spec.ts`: one test per input, each with its own fling. The input comes right after the first drawn frame,
and the page must then move **onward** (a page put back also "moves").

With a temporary change in `router.ts` that stops the camera for one input, only that input's test failed, on both
engines (hover, palm, finger tap). It passed 10 repeats as written and 10 repeats with 700 ms added to every animation
frame callback.

## 3. Locked PDF page

`src/features/pdf/ui/PdfOverlay.tsx`: the badge frame carries `data-nen-follows-page`.

## 4. Docs

`TRAIN-16.md` findings 1 and 2 (hold still; which pulls keep the page put), `FOCUS-CLEAR.md` and `KNOWN_ISSUES.md`
(Chromium Shift+Tab depends on timing), `KNOWN_ISSUES.md` (what stays open).

## Stays open

- A page key or page button pressed by a finger after the Pencil is down still moves the page.
- A Find jump whose results arrive during a stroke still moves it (by reading).
- A stroke on a page that is removed while the Pencil is down is not stored (older than this work).
- The two FOCUS-CLEAR check nits and its finding 2.
- Nothing was tried on a real iPad; all input is synthetic.

## Checks

| Check | Result |
|---|---|
| New tests for 1 and 3 on the old app code (`484bd4ef` sources) | chromium-landscape and webkit-landscape: 26 failed, 8 passed (the controls and older tests) |
| The final `pen-stop-add.spec.ts` on the old code (chromium-landscape, webkit-portrait) | 22 failed, 4 passed (the two no-Pencil controls on each) |
| The same new tests with the fix | 34 passed |
| 10 repeats of the new and `[PEN-STOP]` tests (chromium-landscape, webkit-landscape) | 170 passed on each, 0 failed |
| 10 repeats of `pen-stop-add` on webkit-portrait | 130 passed |
| Glide test (2): 10 repeats; 10 repeats with slow frames; one mutant per input | 60 passed; 60 passed; each failed its own input only |
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests (`--maxWorkers=2`) | 447 files passed, 1 skipped; 5,997 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps`, `build:e2e` | pass; library entry 196.0 of 200 KB (unchanged), editor 234.7 of 250 KB |
| Specs on their projects, 5 shards | 493 passed, 59 skipped, 3 failed (below) |
| `pen-stop-add.spec.ts` again, all its projects, after the test fix | 39 passed |
| Visual baselines (part of the shards) | 19 passed, 15 skipped; none changed |
| `c6-fill-dash`, `q2-a11y-audit`, `s1-security`, `t12b-fields`, `t14-reflow` (they also use templates) | 115 passed, 18 skipped |

The shards ran `b4-pages`, `b7-pdf`, `b3s-selection`, `editor-camera`, `focus-clear`, `hf7-add-page-card`,
`pen-stop-add`, `pen-stop`, `pull-add-page`, `type-scroll` and the baselines (there is no spec file named templates;
templates are covered by `b4-pages`, `b7-pdf` and `hf7`). The 3 failures were the new Insert before tests on
webkit-portrait, the 1 px above: a fault in the test, fixed; no app code changed after the shards.

## Fix 1 checks

| Check | Result |
|---|---|
| `pen-stop-lower.spec.ts` (8 cases, chromium-landscape and webkit-portrait) on `99b66f16` app code | 16 of 16 failed |
| The same with the fix | 16 passed |
| 10 repeats of it (chromium-landscape, webkit-landscape, webkit-portrait) | 240 passed |
| Swipe test, 40 runs on webkit-landscape | 40 passed |
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests (`--maxWorkers=2`) | 447 files passed, 1 skipped; 6,000 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps`, `build:e2e` | pass; library entry 195.9 of 200 KB, editor 234.9 of 250 KB |
| 30 spec files on their projects, 8 shards | 854 passed, 90 skipped, 0 failed |
| Visual baselines (in the shards) | 19 passed; none changed |

The list is in `.shots/leftovers-17-fix1/specs.txt`: the first brief's specs, `b3s-*`, the ink specs, the sync, storage
and lifecycle specs and the baselines.

One run went wrong on the way, from new test code: the first announcement assertion used a wrong locator, so that run
hit its own time limit and left its preview server on the port (stopped; it was this worktree's process).

Fix 1 logs: `.shots/leftovers-17-fix1/`.

## Logs

`.shots/leftovers-17/` (ignored by git), to be kept until another worker has checked them: gate, unit, shard, repeat and
before/after logs, the job scripts, the mutant `router.mutant.ts` and the temporary specs `zz-mut.spec.ts` and
`zz-slow.spec.ts`.
