# B4-fix2 — coordinator rulings on the B4 re-check (2026-12-08)

Re-check: "Re-check (2026-12-08)" in `docs/notes/B4-review.md` (`eb8bc12` on `Kav-1n/b4-pages`), by
claude-opus-5-5, of the fix round at `bd92096` (ticket 116 passed 9/9 at `5600e53`). Verdict FIX NEEDED: 0 blocker,
3 major (R1 to R3), 6 minor (R4 to R9) and 8 nits (R10 to R17). The coordinator accepts every finding and adds three
items: the page menu that runs off the viewport on the train 2 merge (ruling 10), the grid's list height (ruling 11,
from the re-check's "Outside the fix round") and drag auto-scroll (ruling 12, the note's follow-up).

This is B4's last fix round. The fixer is gemini-4-neon in its worktree on `Kav-1n/b4-pages` (port 5884), and
claude-opus-5-5 re-checks. After that re-check, majors block the merge and everything below major goes to
`KNOWN_ISSUES.md`. Paths: B4's allowed paths (`docs/task-specs/B4.md`), the named exceptions of
`docs/task-specs/reviews/B4-fix.md` and those below. Work order: merge first, then ruling 2 (it moves strings and code
the others touch), 3, 1 with 6, 10, 5, 7, 8, 9, 11, 12, the nits, and last the note, shots and CI.

## Merge first

Run `git merge Kav1n/train-2-b4trial` (`85f045e`). It is train 2 (`a8536a2`: integration `e32bf77` with P1
`fcc5788`, `01f0d6e` and B3-fix3) merged with B4 at `5600e53` by the coordinator, who:

- resolved the conflicts in `src/app/editor/installs.ts`, `src/test/services.ts` and `device.test.ts`;
- completed the test stubs: `hold()` on the PagesApi stubs and full `SelectionSnapshot` stubs in
  `operations.test.ts` and `PagesUi.test.tsx`;
- added `import '@/ui/strings/registerEditor';`, with a comment, to `src/features/templates/operations.ts`,
  `thumbnails.ts` and `ui/index.ts`, as P1's catalogue guard 5 asks for lazy chunks that show editor strings.

Keep all of it. Do not add that import to `src/ink/index.ts`: it is the pure ink module, built without the DOM. The
merge is clean, because since `5600e53` your branch changed only `docs/notes/B4.md` and `docs/notes/B4-review.md`.
When train 2 lands on integration the coordinator tells you; then merge `Kav1n/feat-notenoughnotes-ipad-app` as well,
before your final CI.

On the merged tree `e2e/b4-pages.spec.ts:9` fails (ruling 10). Everything else the coordinator ran passed: typecheck
of the four projects, Prettier and ESLint on the changed files, the full Vitest suite with the catalogue guards, and
build with `check:bundle` (initial JS 191.7 KB, editor 127.7 KB).

## Rulings

1. **R1 major, the navigator goes blank after a switch.** Keep the reading position whenever the scroll body is
   replaced: expand to the grid, collapse to the drawer, or a width-class change that swaps the drawer for the Sheet.
   - Before the swap, note the first visible page. Once the new body is mounted and measured, scroll it so that this
     page is in its first visible row, and take the `scrollTop` state from the new element, never from the old one.
   - Focus moves only if it was in the list, and then to the same page's card.
   - E2E with 100 pages:
     - scroll the drawer to the end and expand: cards lie inside the grid body's visible rectangle, and page 100 is
       among them;
     - scroll the grid to 1,200 px and collapse: the drawer shows cards, and the grid's first visible page is among
       them;
     - with the drawer scrolled, resize from 1180×820 to a width that swaps it for the Sheet: cards are visible.
   - Retake the grid-manager shots.
2. **R2 major, initial JS.** Train 2 brings P1, so the second branch of B4-fix ruling 7 applies: the cap is **+2.0 KB
   (2048 B) gz** over the merge base, which is now train 2 `a8536a2` (integration, once train 2 lands).
   - Measure base and head with one rule, `check:bundle`'s: every initial chunk (the static closure of `index.html`
     and the library entry) at zlib level 9, in bytes. The coordinator's trial merge read 188.0 KB → 191.7 KB with
     that rule, so about 1.8 KB must go.
   - Levers, in this order:
     1. Move B4's editor-only keys from `en.ts` to `src/ui/strings/editor.ts`. Keys that library code uses (catalogue
        labels, the create-flow toast) stay in `en.ts`. `scripts/catalogue-guards.test.ts` and
        `src/ui/strings/strings.test.ts` must pass.
     2. Move B4's editor-only icons, such as `arrow-up` and `arrow-down`, to `EDITOR_ICON_MAP` in
        `src/ui/icons/editorIcons.ts`.
     3. Move `LibraryCoverThumbnailFill` to a library-side module, so that `compose.ts` no longer imports
        `src/app/editor/pages`.
     4. Make `BOOT_PROCEDURAL_TEMPLATES` a compact data table, and keep in `runtime.ts` only what the library needs.
   - Named exceptions, for B4's own keys and icons only: `src/ui/strings/editor.ts`, `en.ts`,
     `src/ui/icons/editorIcons.ts` and the icon map it feeds. Do not touch P1's barrels or other features' entries.
   - If the head is still over the cap after all four levers, stop there and give the attribution in the note. Do not
     cut features for bytes.
3. **R3 major, the `thumbnails` lane.** B4-fix ruling 2 stands: at most 8 ms of synchronous main-thread work per lane
   task at P20, and no thumbnail work during contact. A task's work now happens inside its `run(deadline)`.
   - No `Promise.resolve().then(fn)` in `run()`: each task does its synchronous step and returns.
   - I/O goes between tasks: the IndexedDB read, the doc load, `await import('@/engine')`, the custom decode and
     `convertToBlob`. When it resolves, the next step is enqueued as a new lane task, so the contact pause holds after
     every `await`.
   - The fallback render is a resumable task: it draws strokes while `deadline.timeRemaining()` lasts, returns `true`
     while strokes remain, and keeps its canvas between calls. A change to the page in between restarts it.
   - Tests on the real clock (`systemClock`):
     - one frame runs no more than the budget plus one task;
     - contact that starts during an awaited decode defers the draw until release, with 0 draw calls during contact;
     - M2b (only `thumbs.cache` in the lane) fails a test;
     - the P20 test asserts the per-task bound, not `>= 0`.
   - The note gives the measured per-task maximum at P20 for each step, the doc open on its own, and the fallback
     render's total per page.
4. **R4 minor, the note.** Write a "Fix round 2 (2026-12-08)" section in `docs/notes/B4.md` once the code is done,
   as it then stands. In the first fix-round section, correct what the re-check disproved: the bundle sums (all
   initial chunks), the lane claim, minor 8, nits 26 and 30, ruling 8's reason (the block needs `services.*` that
   are built later) and the blank grid shots.
5. **R5 minor, the Back pill.** Run the clear logic on the engine's `'page'` event, the one `PageIndicatorPill`
   uses. The test fake emits only what the engine emits. E2E: jump to a bookmark, scroll by hand to another page,
   and Back is gone.
6. **R6 minor, the row pitch.** Measure the row pitch per mode and width class (a `ResizeObserver` on a rendered
   row, or the card height plus the gap) and use it for the window, both paddings and `focusPageIndex`. E2E at
   1180×820 with 60 pages, in the drawer and in the grid: a 20 px scroll across a window boundary moves the cards
   20 ± 1 px, and `scrollHeight` stays the same while scrolling.
7. **R7 minor, P3 and P4.**
   - P3: scroll the grid from top to bottom in steps. Once settled at each step, every card in the viewport shows a
     loaded `<img>`. Count the live blob URLs (wrap `URL.createObjectURL` and `URL.revokeObjectURL`) and bound them
     by the LRU size.
   - P4: with the navigator open, change the template, then add a stroke. Each time, the card's image URL changes
     within 2 s.
   - Unit: `syncFreshness` invalidates a page whose fingerprint changed and a page whose doc emits an update. M3c
     fails this test.
8. **R8 minor, three missing tests.**
   - Move down from another page's menu while the last page is current; M1b fails it.
   - A decode fails, then the blob arrives and the fake clock moves 1 s: the waiting pages are invalidated and drawn.
     M6c fails it.
   - Both boot source scans match side-effect imports and `export … from` without crossing a `;` or a quote (the
     re-check's two patterns, or the TypeScript parser). M7b fails them.
9. **R9 minor, the fallback cover's template.** The fallback draws the template with the templates' own code
   (`procedural.ts` and the custom decode), as the worker does, not through the background registry. A cover drawn
   without its template is never cached. Test it on the library side with no editor loaded.
10. **New, major: the page menu runs off the viewport.** On the train 2 merge, `e2e/b4-pages.spec.ts:9` fails on
    chromium-landscape, alone too: "Delete page" in "Actions for page 2" lies outside the viewport and cannot be
    tapped.
    - Cause: `PageNavigator.tsx:444` places the menu with a 360 px height guess. Nine 44 pt rows, three dividers and
      the padding are taller, and `.menu` caps only at 60vh. On B4 alone the row sat high enough to hide it.
    - Fix: place the menu with its measured height. Use `computePopoverPosition` from `@/ui/overlays/Popover` with
      `side: 'below'` and the natural height (it opens on the side that has room and caps to that room, where
      `.menu` scrolls), or the same rule in a layout effect. Every row stays inside the viewport and reachable.
    - E2E: open the menu of the lowest visible card, in the drawer (or Sheet) and in the grid, at 1180×820, 820×1180,
      1024×768 and 375×667. Assert that every menuitem lies inside the viewport, then tap Delete page once.
11. **New, minor: the grid's list height.** At 1180×820 the grid Sheet's list area is 327 px tall, about 1.4 rows.
    The list takes the remaining height (`flex: 1; min-height: 0`). At 1180×820 and 820×1180 the grid shows at least
    two full rows of cards; if it cannot, hide the zoom strip in grid mode (the Sheet covers the canvas there). Show
    it in the shots.
12. **New, minor: drag auto-scroll.** With virtual scrolling, a page can only be dragged within the visible rows.
    - While a card drags, a pointer within 48 px of the scroll body's top or bottom edge scrolls the body each frame,
      faster toward the edge and stopping at the ends, in the drawer and in the grid. The window follows.
    - Move up and Move down stay the WCAG 2.5.7 alternative.
    - E2E in the grid with 60 pages: drag page 2 to the bottom edge and hold until the last card shows, drop it after
      the last card, and check the order.
13. **Nits R10 to R17.** All accepted, as the re-check proposes. R12's key goes in the editor catalogue. R17: the LRU
    holds the larger of 64 and twice the window's card count at the current width class.

## Coordinator decisions

- Ruling 7's cap moves to its post-P1 branch (+2.0 KB) because this round merges train 2. The merge base is the
  train 2 or integration commit that you merged last.
- At the B4 merge the coordinator records in `KNOWN_ISSUES.md`:
  - the items that B4-fix lists under "At the B4 merge";
  - the re-check's unverified items (lane timings and drag on a real iPad, remote freshness);
  - anything below major from the next re-check.

## Done means

- Merge first and rulings 1 to 13 are done, each with its test.
- These pass:
  - the B4 Vitest suite, `scripts/catalogue-guards.test.ts` and `src/ui/strings/strings.test.ts`;
  - `e2e/b4-pages.spec.ts` on `chromium-landscape` and `webkit-portrait` (single-spec runs, at most `--workers=2`);
  - typecheck on all four projects;
  - build and `check:bundle`, with the ruling 2 numbers in the note.
- Shots in `.shots/B4/` (`NEN_TASK=B4`), light and dark:
  - the grid after expanding from a scrolled drawer, and the drawer after collapsing from a scrolled grid;
  - the page menu opened from the lowest card;
  - the grid at 1180×820 and 820×1180.

  Inspect them and list them in the note. Do not commit them.
- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` while building. At the end, after the
  checks above and `npm run build:e2e`, commit everything, the note included, and run one targeted E2E ticket through
  the queue (more than one spec file counts as heavy):
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5884 -r "$PWD" -c 'timeout 2700 npx playwright
  test e2e/b4-pages.spec.ts e2e/library-core.spec.ts e2e/editor-core.spec.ts e2e/b3-toolbar.spec.ts
  --project=chromium-landscape --project=webkit-portrait --workers=2'` (one line).
  - No full CI: the merge train that takes B4 is its merge CI.
  - The ticket runs on what is on disk when its slot opens, so edit nothing in the worktree while it waits or runs.
    Add the result to the note afterwards, in a docs-only commit.
  - Known flakes: WebKit `library-core.spec.ts:30` and `:348`. If only these fail, run that test alone and report
    both runs. WebKit `editor-core.spec.ts:7` is not yours: report it and do not chase it.
- Commit on `Kav-1n/b4-pages`; no push. Report with `worker_done`.
