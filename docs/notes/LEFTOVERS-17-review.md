# LEFTOVERS-17 review

Date: 2026-12-26. Reviewed `484bd4ef..99b66f16` and the merge `484bd4ef`. Branch `Kav-1n/leftovers-17-review`. No app
code and no test changed. All input below is synthetic or Playwright's; nothing was tried on an iPad.

## Verdict: FIX NEEDED

Ordinary use still jumps to the new page. The fix does not cover a Pencil writing on the lower of two visible pages, and
one new test is intermittent. Part 2 (gate and full spec list) was not run, as the brief says for a medium or worse
finding.

## Findings

### 1. High: an added page can push the written page away from under the Pencil

`src/engine/core/engine.ts:361` drops the jump, but `refreshLayout` (same file, about line 700) anchors the camera on
the page at the **top** of the view. A page inserted between that page and the one being written on moves the written
page by a whole page while the Pencil is down. Callers: `src/features/templates/operations.ts:92` and `:323`,
`src/features/pdf/insert.ts:198`.

Reproduced: end of page 1 and most of page 2 on screen ("1 of 3"), Pencil down on page 2, then:

- Add page after, Duplicate and Insert PDF (worker held back), webkit-portrait: page 2's top goes from y = 231 to 1335,
  off screen.
- Stroke damage (Add page after), chromium-landscape and webkit-portrait: the straight stroke (page x 254–437,
  y 99–101) instead runs up to the top edge of the page (x 254–307, y 0–101) and the rest of it is gone. Picture:
  `.shots/leftovers-17-review/damage-add-true-chromium-landscape.png`.

The same damage happens on `484bd4ef`, so it is not a regression. It does contradict "the view stays where you are
writing" (`LEFTOVERS-17.md`), the brief's item 1, and `KNOWN_ISSUES.md` ("no longer do"). The new tests only write on
the top page. Suggested direction: while a contact holds the page, anchor the relayout on that contact's page; add a
test with two pages visible and the Pencil on the lower one. A page inserted by sync would probably do the same (by
reading, not tried).

### 2. Medium: the new swipe test is intermittent

`e2e/pull-add-page.spec.ts:629`, webkit-landscape: 3 failures in 40 runs (2 of 10 in one run, 1 of 20 in another).
Error text:

    expect(received).toEqual(expected)
    - "translate(590px, -1055.5px) scale(1.834349)"
    + "translate(590px, -1127.5px) scale(1.834349)"

The test reads `atDown` from the DOM before the drag's last move is drawn. A copy with two animation frames before the
lift passed 20 of 20. So this is a fault in the test, not the app. `LEFTOVERS-17.md` reports 170 of 170 on this engine.

### 3. Low: nothing says the page was added when the view stays

`src/features/templates/operations.ts:92`. The only sign is the count in the page pill ("1 of 2"). The live region
stays empty and the pill's `aria-label` is not live, so a screen reader is not told. Insert PDF shows its progress bar
and then nothing. Ordinary adds did not announce before either, but the view moved.

### 4. Low (by design, by reading): a mouse click also drops the jump

Any Pencil or mouse contact on the canvas between the request and the insert drops the jump, for example a mouse click
on the page while a large PDF loads. Tried with the Pencil (the new tests), not with a mouse.

## Claims checked

| Claim or question | Result |
|---|---|
| Merge `484bd4ef` lost nothing of `7407f32f` or `3a1eaa91` | Holds: its tree equals `git merge-tree` of the two (`0e063e5a`), no hand edits |
| End card: mouse, finger, Pencil, keyboard, after a stroke | Jumps (chromium-landscape, webkit-portrait) |
| Toolbar "Insert page after", page menu (after, before, Duplicate), Move to page, same four ways | Lands on the new or target page (both). Menu cases judged by the page number: a new page can sit where the old one was |
| Navigator "Add page" | Jumps with all four (both) |
| Swipe after a Pencil stroke | Jumps (both) |
| Insert PDF without the Pencil | Jumps (the builder's `none` test, in the repeats) |
| Hold count after cancel, two contacts, blur, lost capture | Next add still jumps (webkit-portrait only) |
| Hold count after reopening a note | A local of each engine (`engine.ts:232`), so it starts at 0 (by reading) |
| Current page number after the view stays | Right ("1 of 2", "1 of 4") |
| Insert before under the ink | Holds for a stroke on the top page: page moved 0.16–0.24 px, ink moved with it |
| 1.5 px allowance | Hides no jump (jumps are over 1,000 px). A page removed above moved the view 0.16–0.24 px on `7407f32f` too; the builder's 1 px was not seen here |
| Glide tests | The builder's mutant logs show each mutant failing only its own test on both engines |
| PdfOverlay mark | Only `clearOfBars.ts` reads the attribute: no look or other behaviour changes |
| New tests on `484bd4ef` sources | 26 failed, 8 passed on chromium-landscape and webkit-landscape together, as claimed |
| 10 repeats | chromium-landscape 180 of 180. webkit-landscape 178 passed, 2 failed (finding 2) |

## Stays unproven

- Part 2: `format:check`, `typecheck`, `lint`, unit tests, `check:bundle`, `check:deps`, the spec shards and baselines.
- A real iPad and Pencil.
- Focus after a keyboard add while the view stays (a keyboard add only stays if a Pencil is already down).
- My own glide mutant (stop on every down and hover) failed the hover test on both engines and the tap test on
  webkit only. It did not reach the palm path, so it says nothing about the palm test. Why chromium's tap survived it
  was not established; the builder's mutant did fail that test.
- The claim that `loadOps()` leaves no window for real input.

## Run notes

- My first `build:e2e` ran outside `heavy.sh` (the queue was empty). Every later build and browser run went through it.
- The first 10-repeat turn hit my own 540 s timeout: 29 chromium runs did not run, and two contexts were closed by it
  (`page.evaluate: Target page, context or browser has been closed`). chromium was then run again in full.
- My first probe turn also hit its timeout: its right-click did not open the page menu. The second used the "Actions
  for page" button. Two preview servers left by timed-out runs of mine were stopped.

## Logs

`.shots/leftovers-17-review/` (ignored by git): probe specs (`*.spec.ts`), turn scripts (`*.sh`), logs, screenshots,
failure traces in `repeat-failures/` and the mutant diff. Keep until checked.
