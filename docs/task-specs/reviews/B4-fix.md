# B4-fix — coordinator rulings on the B4 review (2026-12-08)

Review: `docs/notes/B4-review.md` (`89ec40e` on `Kav-1n/b4-pages`), by claude-opus-5-5, of the code at `12ca275`
(the builder's full CI, 9/9 on `8316eb0`, covers it: `12ca275` adds only the note). Verdict FIX NEEDED: 0 blocker,
7 major (issues 1 to 7), 12 minor (8 to 19) and 16 nits (20 to 35). The coordinator accepts every finding, rules on
issue 4 (a notebook-defaults setter), issue 7 (a `boot.ts` entry and a bundle cap) and issue 19 (placement), and
amends B4 ruling N1 to match (`docs/task-specs/B4.md` points here).

The fixer is gemini-4-neon, the B4 builder, in its worktree on `Kav-1n/b4-pages` (port 5884); claude-opus-5-5, the
reviewer, re-checks. First run `git merge Kav1n/feat-notenoughnotes-ipad-app` (integration now holds Stage B
`a2d9329` and later docs; keep both sides of every region block), and merge it again before your final CI if it has
moved (B5 and P1 slice A are close). Paths: B4's allowed paths (`docs/task-specs/B4.md`) plus the named exceptions
below. Work order: ruling 1, then 7 (it moves code the others touch), 2 and 3, 4 and 5, 6, the minors, the nits, then
tests, shots and CI.

## Rulings

1. **Issue 1 major, Move up and Move down.** `enabled()` checks the current page and never sees `args`
   (`actions.ts:131-160`), so the WCAG 2.5.7 alternative to drag fails for every other page.
   - `enabled` is `isWritable(ctx) && list.length > 1`; `run` takes its target from `args` (the menu's page), falling
     back to the current page, and refuses silently at a boundary. The page menu disables Move up on the first page
     and Move down on the last, computed for that menu's page.
   - E2E: assert the page order after each move, including Move up from a non-current page's menu.
2. **Issues 2 and 17, the thumbnail pipeline.** All thumbnail work runs in the `thumbnails` lane and yields to the E4
   contact pause.
   - Make a job resumable: cache read, doc open, hash, render and store are separate lane tasks, so the contact pause
     holds between steps. IndexedDB reads run inside lane tasks too.
   - Hash one length-prefixed byte buffer with `crypto.subtle.digest('SHA-256', …)`, `@/lib/sha256` or in the
     worker; no hex string building on the main thread.
   - At most 8 ms of synchronous main-thread work per lane task at P20; put the measured numbers in the note. The doc
     open counts as one task; report its time on its own.
   - Worker timeout of about 10 s: free the page in `inFlightPages`, restart the worker and retry with capped backoff.
     A request that arrives while its page is in flight is kept and re-run once, with the newest entry.
   - The fallback renderer draws one page per lane task, never during contact; its P20 cost goes in the note. It
     awaits the custom template's decode and never caches a result drawn while that decode was pending (issue 17).
   - Tests: P19 (no thumbnail step starts while contact is held), the worker timeout and restart, a request during
     flight re-runs with the newest entry, a pending render is not cached.
3. **Issues 3 and 5, the grid and freshness.**
   - Virtualise the navigator grid: the visible window plus 1 to 2 rows of overscan. Only mounted cards request
     thumbnails.
   - Accessibility: keep the roles and add `aria-setsize`/`aria-posinset` (or `aria-rowcount`/`aria-rowindex` for a
     grid). Arrow keys, Home and End move focus across the whole notebook, mounting the target first. On open, the
     current page's card is scrolled into view and focused. Drag reaches pages outside the window by auto-scrolling
     near the edges; if that does not fit this round, record it in the note as a follow-up.
   - Cache: `get()` becomes read-only and the recency bump moves to `requestPage`; eviction notifies that page's
     subscribers; the LRU holds at least twice the window plus overscan, and no fewer than 64 entries.
   - Freshness: subscribe to the notebook's page changes and to open page-doc updates, and call `invalidatePage` for
     the changed pages, debounced at least 1000 ms and scheduled through the lane. `pagesVersion` also changes with a
     page's template, size and PDF source.
   - Tests: P3 (100 pages: scroll the whole grid, no blank card once settled, the number of live object URLs stays
     bounded) and P4 (a mounted thumbnail refreshes after a template change and after a stroke).
4. **Issue 4 major, New page default.** Ruling: the control writes the notebook's `meta.defaults`, never the device
   preferences.
   - Named exception: `src/model/notebook.ts` and its test. Add
     `NotebookAccessor.setDefaults(patch: Partial<NotebookDefaults>, origin?: WriteOrigin): NotebookDefaults`. It
     merges the patch over `readDefaults()`, validates the result the same way (finite positive size, non-empty
     paper), calls `assertWritable` and writes the whole object in one `doc.transact` with the origin (LWW on the
     object). Tests: merge, validation, read-only refusal, origin passed through, observers see one change.
   - B4 writes through `setDefaults` with `withTemplate(…)` and never writes `prefs.defaults`. A custom template
     registers its asset first (D5).
   - Notebook meta is outside the history scope (`src/model/history.ts:81-82`), so there is no history Undo. While
     the notebook scope is selected, the sheet shows the notebook's current default. Applying announces and shows a
     toast, for example "New pages in this notebook will use Grid on Ivory", whose Undo action restores the previous
     defaults through `setDefaults`.
   - Test P9: set Grid as the New page default and insert a page, which is Grid; `prefs.defaults` is unchanged; the
     toast's Undo restores the old default.
5. **D5 in the create flow (issue 4, continued).** Named exception: `src/app/library/operations.ts` (`createNotebook`
   only) and its test. When `input.defaults.template` carries a string `blob`, check `services.blobStore.has(blob)`
   before the transaction. If the blob is there, call `registerAsset({ sha256, kind: 'template', mime, bytes })` from
   the template value in the same transaction, before `pages.create`. If it is missing, use `{ kind: 'lined' }` and
   show a toast (one new B4 string). Test both cases.
6. **Issue 6 major, the custom template background.**
   - Keep a per-blob set of waiting pages and invalidate every one of them when the decode settles.
   - Retry a `'failed'` decode when the blob arrives (through a blob-store event if one exists) with capped backoff,
     and again on the next open.
   - Refcount decoded bitmaps per blob and `close()` them at zero.
   - Test P22.
7. **Issue 7 major, initial JS: a `boot.ts` entry.** B4 adds 11.36 KB gz to the library entry. Ruling: move the
   feature's library-side duties into a small boot module. This is chosen over an `editor.ts` entry because it keeps
   B4's `index.ts` API and B7's contract unchanged.
   - New `src/features/templates/boot.ts`, the only templates module that `compose.ts` and other library-side app
     code import. It holds the `blobPins` provider, `registerLibraryTemplates` with a small data-only catalogue,
     `registerThumbnailProvider` with a lazily loaded cover component, and `loadTemplatesUi`. It never imports
     `index`, `thumbnails`, `procedural`, `custom`, `background`, `extension`, `actions` or `state`, and it creates the
     thumbnail service on the first request. Covers load only the cover component and the service, never the
     navigator UI chunk.
   - `index.ts` stays the D1 public API and may re-export from `boot`. B7's registries (`registerOutlineSource`,
     `registerPdfTemplateImporter`) stay on the index side; B7 registers them from `installEditor`.
   - A new `installTemplatesEditor(…)` in the index registers the `'template'` background, the templates extension
     (the 12 actions and `templatesStateOf`) and the lazy fills. `src/app/editor/installs.ts` calls it in region B4,
     with its import at the top of the file as B5 does. `compose.ts` no longer imports the index.
   - Named exception: `scripts/eslint-plugin-nen/index.js` and `index.test.ts`. `@/features/<x>/boot` becomes a
     second public entry, importable only from `src/app/**`. Tests: allowed from `compose.ts`; refused from another
     feature, from a worker, and for deeper `boot/<x>` paths. Document the entry in `src/features/README.md`.
   - Import `Switch` and `Badge` outside the primitives barrel (P1's primitives barrel retention), and measure.
   - A source-scan test fails if `boot.ts` or `compose.ts` imports an editor-side templates module.
   - Cap: the library initial JS at most **+3.0 KB (3072 B) gz** over the merge base after your last integration
     merge. If P1 slice A is on integration by then, also move B4's editor-only `en.ts` keys to
     `src/ui/strings/editor.ts` (named exception, with `scripts/catalogue-guards.test.ts`); keys the library uses
     (catalogue labels, the create-flow toast) stay in `en.ts`, and the cap becomes **+2.0 KB (2048 B)**. Otherwise P1
     slice B moves them later. Report the merge base's and your head's initial JS, and the editor chunk.
8. **Issue 19 minor, placement.** Accepted with markers. The compose block may stay after step 7 (it needs
   `services.*` that are built later), inside `// region B4` / `// endregion B4`, with the reason in the note. Show,
   by a test or by line references, that blob GC cannot run before the `blobPins` provider registers (GC runs after
   the first render and the first `scheduler.quiet()`). Put the region markers around the `TEST_DEVICE_RULES` block in
   `src/test/services.ts`. The shared-list edits in `device.test.ts` are ratified.
9. **Minors 8 to 18.** All accepted.
   - 8: clear the Back pill once its target was reached and the page then changes another way.
   - 9: release the duplicate's history handles, and re-read the page list after each `await`.
   - 10: re-read after the awaits, and write only `size.w` and the margin fields.
   - 11: pass text content through `CreateTextItemInput.content`; where that cannot work, fail with
     `pages.duplicateFailed`.
   - 12: `b = -Math.ceil(spanY / yStep) * yStep`, with a test that the 30° family shares lattice points.
   - 13: apply a custom size on commit, in one `history.run`. A unit switch converts the shown values and never
     resizes the page.
   - 14: the card name carries the bookmark, for example "4 of 100, bookmarked: Chapter 1", built with `t()` and
     `formatNumber`.
   - 15: add every test the review lists as missing: `expectGeometryPass` across 320 to 1366 pt without
     `setViewportSize`, 200 % text, Outlines with a fake source, order after moves, ink after delete and undo, a
     template change at zoom, 100 pages, blob GC with the notebook closed.
   - 16: keep PNG for source types that can carry alpha.
   - 17: covered by ruling 2.
   - 18: a drop past a card's middle lands after it, and the end card accepts a drop (move to the end).
10. **Nits 20 to 35.**
    - Must fix: 20 (`arrow-up` and `arrow-down` on the two rows), 21 (`formatNumber` in announcements), 22 (a
      surrogate-safe clamp), 31 (remove the `PageNavigator.tsx` → `../index` cycle) and 32 (`NEN_TASK=B4`, so shots
      go to `.shots/B4/`).
    - Ratified: 33 (the worker's pure imports of `./paper`, `./procedural` and `./sizes`).
    - 34: deleting a custom template shows a toast with Undo.
    - 35: a smaller page size that would hide content shows the same kind of warning as the margin overflow check.
    - 23 to 30: fix them. Any you leave go in the note with the reason; the coordinator records them in
      `KNOWN_ISSUES.md`.

## Coordinator decisions

- **Amendments** in the commit that carries these rulings: ADR-0002 amendment log (the `boot.ts` entry),
  ARCHITECTURE amendment log (§6.2 `setDefaults`, §6.7 the boot entry, B4's compose placement), a pointer in
  `docs/task-specs/B4.md` under the rulings, and `_feature-common.md` (library-side code imports a feature's `boot.ts`
  or nothing).
- **The note:** the claims the review contradicts (line 14: the debounce, the lane and the contact pause; checklist
  line 83; "virtualised"; "Open Issues: None blocking") are corrected in the fix-round section.
- **At the B4 merge** the coordinator records in `KNOWN_ISSUES.md` the `scheduleBackgroundBlobGc` `pinned` gap in
  `src/storage/purge.ts` (for B2), the real-iPad checks (drag in iPad Safari, the OffscreenCanvas worker, memory with
  100 pages, the JPEG fill) and any deferred nits. It adds `arrow-up` and `arrow-down` to the iconography map if they
  are missing, and files per-owner regions in `device.test.ts` as a follow-up.

## Done means

- Rulings 1 to 10 done, each with its test; the B4 Vitest suite and `e2e/b4-pages.spec.ts` green on
  `chromium-landscape` and `webkit-portrait` (single-spec runs, at most `--workers=2`).
- Shots in `.shots/B4/`: the navigator in portrait, landscape and at 375 pt, light and dark; the paper and template
  sheet; the pill with Back. Inspect them and list them in the note (not committed).
- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` while building, then one full CI through
  the queue at your final head:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5884 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  Known flakes: `shell.spec.ts:29` (axe contrast during a transition) and WebKit `library-core.spec.ts:30` (LIB-5
  timing). If only these fail, run the spec alone, then `npm run ci -- --from 8`, and report both. WebKit
  `editor-core.spec.ts:7` is not yours: report it and do not chase it.
- A "Fix round (2026-12-08)" section in `docs/notes/B4.md`: per ruling, the commit and the test; the bundle numbers
  (merge base, head, editor chunk); the P20 timings; the CI log path and result; the corrected claims.
- Commit on `Kav-1n/b4-pages`; no push. Report with `worker_done`.
