VERDICT: PASS (re-check 2)

# B4 review: pages, paper, templates, Page Navigator and thumbnails (independent reviewer)

- **Commit reviewed:** `12ca275` on `Kav-1n/b4-pages`. The merge base with `Kav1n/feat-notenoughnotes-ipad-app` is `b67ecaa`. The change is 35 files, +9,234/−6 lines, in 12 commits. Integration has since moved to `32398e3` (3 docs-only commits); B4 merges into it cleanly.
- **Reviewer:** claude-opus-5-5 on Antigravity, a different model family from the builder (gemini-4-neon). Review date: 2026-12-08.
- **Scope:** B4 deliverables 1–8, the acceptance list, rulings N1–N12 (the "Coordinator rulings (2026-12-07)" override the text above them), the shared-file blocks, every test the spec lists, the deviations in `docs/notes/B4.md`, and the two extra checks in my brief: initial JS and seams.
- **Method:**
  - I read every file in the diff and ran the builder's unit tests and `e2e/b4-pages.spec.ts`.
  - I wrote my own probes against the real modules: temporary `src/features/templates/__probe__*.test.ts` files, a jsdom render, and Playwright scripts in real Chromium against `vite preview` of `npm run build:e2e` on port 5884. Their sources were in `/tmp/nen-b4r/`, and all of it is deleted now.
  - For the bundle I built head and merge base with temporary sourcemaps (never committed).
  - I did not run full CI (owner's CPU rules); I use the builder's queued run.

**Summary:** I found no lost page or ink. Templates stay vector-sharp. The thumbnail pipeline, one menu action, one template scope and the bundle need fixes.
- **Data safety holds in my probes:**
  - Delete is a soft delete that never touches `pg:`, and one Undo restores the page at its old position with every stroke.
  - Duplicate copies strokes byte for byte under new ids in one Undo step, and writes nothing when a `prepareClone` rejects.
  - Reorder only changes the entry's `order` key.
  - Turning the margin off keeps strokes that lie in the margin, and one Undo restores the width.
  - Custom template blobs survive a real `runBlobGc`.
  - All 8 templates draw finite, in-bounds vector paths from 25 % to 800 % (14,830 coordinate checks, 0 bad).
- **Fix needed:**
  - **Move up and Move down in the navigator's page menu do nothing** unless that page is the current page (real Chromium). This breaks the WCAG 2.5.7 alternative to drag that N7 and the acceptance list require.
  - **Thumbnails have three problems:**
    - The work escapes the `thumbnails` lane and its contact pause (E4), with 91–147 ms synchronous hashing per dense page.
    - The navigator is not virtualised, and its 64-entry cache blanks 36 of 100 thumbnails after any tap.
    - Nothing refreshes a mounted navigator or a library cover after edits or template changes.
  - **"New page default" writes device preferences, not the notebook's defaults.** It changes nothing in the open notebook, has no Undo, and opens a D5 path for custom templates in new notebooks.
  - **Initial JS:** B4 adds 11.36 KB gzip to the library entry; the target is at most +2 KB. Lazy loading can remove about 6.5–8.5 KB of that.
- **Counts:** 0 blockers, 7 majors, 12 minors, 16 nits.
- **Suggested fix order:**
  1. Move up/down (small change).
  2. The thumbnail pipeline: issues 2, 3 and 5 share one redesign.
  3. Lazy loading for the bundle.
  4. A coordinator ruling on "New page default".
  5. The custom background, then the minors.

## CI (builder's queued run; no full CI from me)

Quoted from [B4.md:53-72](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/docs/notes/B4.md#L53-L72) (head `8316eb0`):

```text
  [1/9] format:check   PASS    12.45s  Prettier format check
  [2/9] lint           PASS    59.87s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    30.50s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     0.90s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS   222.95s  Vitest unit tests & coverage thresholds
         projects: node: 747 ran, 0 skipped · jsdom: 153 ran, 0 skipped
  [6/9] build          PASS     5.94s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            PASS  1053.00s  E2E build & Playwright (8 WebKit/Chromium projects)
         projects: webkit-landscape: 84 ran, 3 skipped · webkit-portrait: 84 ran, 3 skipped · chromium-landscape: 87 ran · webkit-pro13: 11 · webkit-1024: 11 · webkit-split: 11 · webkit-slim: 11 · chromium-desktop: 3
  [8/9] check:deps     PASS     3.30s  Licences, singletons & exclusions
  [9/9] audit          PASS     2.62s  Security vulnerability audit
  Result: ALL STAGES PASSED · Total duration: 1391.51s
```

- **Totals:** Vitest 900 tests; Playwright 302 passed and 6 skipped. Initial JS was 199.7 KB gzip, the editor chunk 51.4 KB, the precache 4.76 MB (note line 28).
- **Head equality:** `git diff --stat 8316eb0 12ca275` shows one file, `docs/notes/B4.md` (+86). So that CI covers the reviewed code. I did not see the raw CI log. The numbers come from the note and agree with my brief.
- **My own runs:**
  - `npx vitest run src/features/templates src/app/editor/pages --maxWorkers=2`: 4 files, 34/34 passed, 3.45 s.
  - `E2E_PORT=5884 E2E_WORKERS=2 nice -n 10 timeout 1500 npx playwright test e2e/b4-pages.spec.ts --project=chromium-landscape`: 4/4 passed, 21.5 s.
- **Coverage:** CI enforces the folder thresholds `src/features/**` 75/65 and `src/app/**` 60/50 ([vitest.config.ts:112-123](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/vitest.config.ts#L112-L123)). `src/features/` holds only `templates` and a small `export` module, so the passing aggregate is mostly B4's. I did not compute templates-only figures, because a coverage run is a heavy run.

## Probe table

"Real Chromium" means Playwright against the e2e build on port 5884. The other probes are Vitest runs on the real modules with `createTestServices()` (fake IndexedDB, fake clock and frames).

| # | Property | Probe (my own) | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | 1-tap Move up/down in the page menu (N7, WCAG 2.5.7) | Real Chromium. 5 pages, current page 1. Navigator, "Actions for page 3", Move up. Then Move down on page 3. | Move up gives `1,3,2,4,5` with an announcement. The control, Move down on page 3 of `1,2,3,4,5`, gives `1,2,4,3,5`. | Move up is shown enabled, the order stays `1,2,3,4,5`, nothing is announced. Move down works: `1,2,4,3,5`, "Moved page 3 after page 4". | **DEFECT** (issue 1) |
| P2 | Navigator on a 100-page notebook (deliverable 7) | Real Chromium. 100 pages with ink. Open the navigator. Count cards, images, blob URLs and long tasks for 20 s. | Virtualised grid. Only visible cards request thumbnails. No long tasks. | 383 ms from click to first card. **100 cards mounted (no virtualisation).** After 20 s: 100/100 `<img>`, 0 broken. 99 blob URLs created, 36 revoked. 1–2 long tasks, 143–148 ms in total, the longest 74 ms. | **DEFECT** (issue 3) |
| P3 | Thumbnails survive the 64-entry LRU (N9) | Same notebook. Tap card 50, wait 12 s. Close and reopen the navigator. Tap card 10. | Every mounted card keeps or re-requests its image | After the tap: 64 `<img>` and **36 blank placeholders (pages 1–36)**, with no new request. Still 36 after 12 s. Reopen: 100 `<img>`, but 235 URLs created and 172 revoked in total (136 new create/revoke pairs). Tap card 10: 36 blank again. | **DEFECT** (issue 3) |
| P4 | A mounted navigator refreshes (N9 debounce) | Real Chromium. Navigator open, Paper & template sheet over it (`openPaperSheet` keeps the navigator mounted). Set template Grid, then paper Ivory. | The card updates about 1 s after each change | Grid: the card stays stale until the navigator is reopened. Ivory: the card updates. | **DEFECT** (issue 5) |
| P5 | Tap a card to navigate | Real Chromium, 100 pages. Tap cards 50, 10 and 90. | Each tap scrolls to that page | The right page each time. Blob counters unchanged (99/36). | OK |
| P6 | Wheel over the open drawer | Real Chromium. Wheel over the drawer and over the page behind it. | Drawer list scrolls; page does not scroll behind the modal | The drawer's transparent scrim takes the wheel ([Pages.module.css:100-106](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/Pages.module.css#L100-L106)) | OK (by design) |
| P7 | A custom template keeps its transparency (PAGE-4) | Real Chromium. Import a 400×400 PNG with an opaque top strip (0–140 px) and a transparent body. | Stored as PNG. The paper shows through the body. | `hasTransparency` is false, the file is stored as `image/jpeg`, and the body pixel is `[0,0,0,255]` (**black**). The header keeps `[146,115,209]`. | **DEFECT** (issue 16) |
| P8 | Move up at unit level | `actions.invoke('page.moveUp', ctx, { pageId: p3 })` with p1 current | p3 moves up | Returns `false`. Order unchanged. | **DEFECT** (issue 1) |
| P9 | "New page default" (PAGE-3, N6) | Set the New page default to Grid + Ivory. `page.insertAfter` in the same notebook. Undo twice. | The new page is Grid/Ivory. One Undo step, or a stated device-only scope. | Prefs `defaults` = grid/ivory. `nb.meta().defaults` stays lined/white. **The inserted page is lined/white.** The two Undo labels are "Insert page after" both times (no template step). Prefs are still changed after both undos. | **DEFECT** (issue 4) |
| P10 | Duplicate keeps text content (N8) | Duplicate a page with a `text` item whose content is `<paragraph>hello world</paragraph>`, with no `prepareClone` registered | The copy has the same content | The copy's content is `""` | **DEFECT** (issue 11) |
| P11 | The Back pill clears on the next navigation (`B4.md:194`) | `page.goTo` with `recordReturn: true`, then a manual page change | `returnTarget` cleared | Still set, so the pill stays | **DEFECT** (issue 8) |
| P12 | Soft delete and 1-step Undo (D1, HIST-1, N7) | 3 pages with strokes and an image item. Delete page 2, undo. Try to delete the only remaining page. | `deletedAt` set, `pg:` untouched. Undo restores the order key and every stroke and item. The last page is refused. | As expected (byte-equal strokes, same order key) | OK |
| P13 | Duplicate (D3, N8) | A page with strokes, an image and an unregistered kind. Duplicate, undo. Then a `prepareClone` that rejects. | New ids and equal bytes. 1 Undo removes the copy. On rejection nothing is written and `pages.duplicateFailed` is shown. | As expected | OK |
| P14 | `actions.changed()` on a state change (N1) | Subscribe to `services.actions`, toggle the navigator | 1 call | 1 call | OK |
| P15 | Bookmark label (PAGE-6, N6) | Clamp at 120 and 121, and with an emoji at the boundary. Bookmark with a label, un-bookmark, 1 undo. | 120 kept, 121 clipped. Un-bookmark clears both. 1 Undo restores both. | As expected, but the emoji case leaves a lone high surrogate (nit 22) | OK |
| P16 | +50 % margin (PAGE-5, N6) | Turn on (A4). Turn off with a stroke in the margin (confirm, then force). Undo. Switch a margin page to Letter. | 892.92 pt. A warning. The stroke kept. Undo restores. Letter becomes 918×792. | 595.28 → 892.92 pt. The warning appears on overflow. A forced shrink keeps the stroke. Undo restores. Letter gives 918×792. | OK |
| P17 | Isometric lines meet on one lattice | Intersect the 30° family, the 150° family and the verticals | Shared lattice points | The 30° family is offset 3.191 pt from the lattice | **DEFECT** (issue 12) |
| P18 | Templates stay finite and in bounds, 25–800 % | 8 templates × 5 papers × 4 tile clip rects at scales 0.25–8, recording context | Every coordinate finite and inside the page or clip | 14,830 coordinate checks, 0 bad | OK |
| P19 | E4: no thumbnail work during contact | 5 pages × 20 strokes. `requestPage(…, { immediate: true })` ×5. One frame step. `scheduler.beginContact()`, wait 200 ms. Spy on `docStore.open` and `store.tx`. | 0 doc opens and 0 IDB transactions during contact | **5 of 5 `docStore.open` calls and their IDB reads ran during contact** | **DEFECT** (issue 2) |
| P20 | `contentKey` fits a ≤ 8 ms slice | 500 strokes × 200 samples (387,760 B). Time `computeThumbContentKey` 3 times. | ≤ 8 ms per slice | 91–147 ms per call, in one synchronous block (Node; JavaScriptCore unverified) | **DEFECT** (issue 2) |
| P21 | The LRU cap revokes URLs | 100 pages through the service with `createObjectURL` and `revokeObjectURL` spies | ≤ 64 live entries. Evicted URLs revoked. | Cap and revocation hold. Evicted pages are not re-requested by their mounted cards (P3). | OK for the cap (churn: issue 3) |
| P22 | Custom background redraws every waiting page | Pages A, B and C share one custom template blob. All three draw before the bitmap is decoded. | All three redrawn when it is ready | **Only A is invalidated.** B and C stay plain paper. | **DEFECT** (issue 6) |
| P23 | GC never collects template blobs (D5, N5) | Real `runBlobGc` with `pinned: () => services.blobPins.collect()`, notebook closed. One page-referenced blob and one picker-only blob. Clock +25 h. | Neither marked `unrefAt` nor deleted | Both kept | OK |
| P24 | `contentKey` sees every edit (N9) | `setStroke` with new bytes under the same id. `updateItem` that changes only `frame`. | The key changes both times | It changes both times | OK |
| P25 | Unknown kinds keep their fields (D3) | Duplicate a page with an unregistered kind carrying extra fields | New id, fields kept | As expected | OK |
| P26 | `destroy()` cleans up | Fill the service, then `destroy()` | Every created URL revoked | Every created URL revoked | OK |
| P27 | "All pages" template plus 1 Undo | Apply Grid to all 5 pages, then undo | All change. 1 Undo restores all, margins kept. | As expected | OK |
| P28 | Card accessible names (jsdom) | Render the navigator with 100 pages and read the card names | The page number and the bookmark state | "4 of 100" with no bookmark state. Mount took 309–403 ms (jsdom). | **DEFECT** (issue 14) |
| P29 | Initial JS budget | Sourcemap builds of `12ca275` and `b67ecaa`. Gzip per chunk and leave-one-out per module. | ≤ +2 KB gzip | **+11,628 B (+11.36 KB)** | **DEFECT** (issue 7) |
| P30 | Seams | `git merge-tree` against integration `32398e3` and the wave-3a branches | Clean with integration | Clean with integration and `b1b-fix`. Small conflicts with b3-tools, b5-text, b12-gestures and b3s (see Seams). | OK (see Seams) |
| P31 | Boundaries (N1, N12) | `git grep` for `yjs`, B3/B3s/B5/B12 imports, and deep imports from `src/app/editor/pages/**`. Diff against the forbidden files. | None | None | OK |

## Issues (most severe first)

### 1. [major] Move up and Move down in the page menu do nothing unless the target is the current page (N7, WCAG 2.5.7)
- **Where:**
  - The `enabled()` of `page.moveUp` is at [actions.ts:131-136](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/actions.ts#L131-L136), and that of `page.moveDown` at [actions.ts:154-160](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/actions.ts#L154-L160).
  - The registry calls `enabled(ctx)` before `run(ctx, args)` at [registry.ts:73](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/engine/actions/registry.ts#L73).
  - The menu rows are at [PageNavigator.tsx:414-435](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L414-L435).
- **What is wrong:**
  - Both `enabled()` functions test the *current* page: move up needs current index > 0, move down needs current index < last. `enabled` never sees `args`, so it cannot know the target.
  - The menu disables each row by the *card's* index (lines 417, 430) and invokes with that card's `{ pageId }` (lines 422, 435).
  - When the two disagree, the row looks enabled, `invoke` refuses silently (no announcement, no toast), and nothing moves.
  - So Move up never works while page 1 is current, which is the state right after opening a notebook. Move down never works while the last page is current.
- **Contract broken:** N7 and the acceptance list require 1-tap Move up / Move down as the WCAG 2.5.7 alternative to drag (`B4.md:211`).
- **Evidence:** P1 in real Chromium and P8 at unit level.
  - The builder's E2E clicks Move down ([b4-pages.spec.ts:33](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/e2e/b4-pages.spec.ts#L33)) but never asserts the order.
  - Move down happens to be enabled for its current page.
- **Fix:**
  - Set `enabled` to `isWritable(ctx) && list.length > 1`. `run()` already resolves the target (`args?.pageId ?? currentId`), and `movePageRelative` already refuses at the boundaries.
  - Announce a boundary refusal, or leave it silent, since the menu disables boundary rows anyway.
  - In the E2E, assert the order after each move, including Move up on a non-current page.

### 2. [major] Thumbnail work escapes the `thumbnails` lane and its contact pause (E4, N9)
- **Where:**
  - The lane task is at [thumbnails.ts:571-583](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L571-L583), and `revalidatePage` at [thumbnails.ts:478-569](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L478-L569). Inside it: the cache read (485), `docStore.open` (503), the hash (509) and the worker or fallback render (531-541).
  - The IDB read in `requestPage` is at [thumbnails.ts:608-631](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L608-L631), and the cover path at [thumbnails.ts:633-660](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L633-L660).
  - `computeThumbContentKey` is at [thumbnails.ts:122-149](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L122-L149), with `bytesToHex` at 109-115.
  - The worker `onerror` is at 271-276, and the synchronous fallback at [thumbnails.ts:380](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L380).
- **What is wrong:**
  - The lane task only starts `void revalidatePage(latest)` and returns `false` at once.
    - Everything that costs time then runs in plain promise continuations, outside the lane: the IDB read, the page-doc open, the hash, and the worker round trip or the main-thread render.
    - The scheduler's contact pause (nothing during contact plus the 150 ms quiet window) cannot stop work that has already left the lane.
    - `requestPage` and the cover path also read IDB outside the lane.
  - `computeThumbContentKey` hex-encodes every stroke's bytes with string `+=` and hashes one large `TextEncoder` buffer. That is one synchronous block of 91–147 ms for a dense page (P20). The "≤ 8 ms slices" holds only for the lane task, which does no work.
  - Without `OffscreenCanvas`, and for PDF pages, the fallback `renderPageToCanvas` runs synchronously on the main thread, not "in `thumbnails`-lane slices" (`B4.md:166-167`).
  - `inFlightPages` (479) drops a request that arrives while the same page is in flight, so the newer page entry is not rendered.
  - The worker has no job timeout. `onerror` covers a crash; a hung job never settles, so its `finally` never runs, and `inFlightPages` blocks that page for the session (by reading).
- **When it bites:** the user closes the navigator on a long notebook, or the library shows covers, and starts writing at once. Every queued lane task has already fired its `revalidatePage`, so the opens, hashes and renders land in the first seconds of writing. That costs frames while writing (real-iPad effect unverified).
- **Evidence:** P19 (5 of 5 page-doc opens and their IDB reads ran during contact) and P20.
- **Contract broken:**
  - `B4.md:172-177`: compute `contentKey` in the lane, `≤ 8 ms` slices, paused during contact + 150 ms quiet.
  - The E4 acceptance item.
  - The note's claims at line 14 and checklist line 83 ("nothing during contact").
- **Fix:**
  - Make revalidation a resumable lane job: read cache, open doc, hash, render, store. Each step is one lane task that returns `true` to continue, or re-enqueues, so contact pauses it between steps.
  - Move hashing off the main thread. Either send the stroke bytes to the worker and hash there, or hash incrementally per stroke with `crypto.subtle.digest` and combine. Drop the hex string building.
  - Do the IDB reads in lane tasks.
  - Add a worker job timeout that rejects and frees `inFlightPages`. Re-queue, rather than drop, a request that arrives in flight.
  - Run the fallback renderer in slices or at idle.
  - Test: start contact right after the lane task fires, then assert zero opens, hashes and renders until contact + 150 ms.

### 3. [major] The navigator is not virtualised, and its 64-entry cache blanks thumbnails it is still showing
- **Where:**
  - The `ThumbCard` request effect is at [PageNavigator.tsx:100-110](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L100-L110). There is no windowing or `IntersectionObserver` anywhere in `PageNavigator.tsx`.
  - Eviction is at [thumbnails.ts:221-232](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L221-L232), and `get()` at [thumbnails.ts:586-593](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L586-L593).
- **What is wrong:**
  - Deliverable 7 asks for a "virtualised `PageThumbnailCard` grid" (`B4.md:206`). Instead, all cards mount and each requests its thumbnail at once.
  - Above 64 pages, the LRU evicts entries whose cards are still mounted and revokes their URLs, and nobody is notified.
    - On any parent re-render, `ThumbCard` re-reads `service.get(page.id)` and gets `null`.
    - Its effect (deps `[service, page]`) does not run again, so the card stays blank.
  - `get()` moves the entry to the newest slot, which is a write, and it is called during render. So render order decides what gets evicted.
- **Evidence:**
  - P3: after any tap in a 100-page navigator, 36 cards (pages 1–36) go blank and stay blank, and each reopen re-creates and revokes about 136 URLs.
  - P2: 100 cards and 99 URLs on open, with 1–2 long tasks.
- **Fix:**
  - Virtualise the grid: a window plus 1–2 rows of overscan. Card height is known, so fixed-row math or an `IntersectionObserver` is enough.
  - Request only visible cards.
  - On eviction, notify the page's subscribers so a still-mounted card re-requests.
  - Keep `get()` read-only, and move the recency bump to `requestPage`.
  - Size the LRU to at least the window plus overscan.
  - Test with 100 pages: no blank card after a tap, and a bounded number of live URLs.

### 4. [major] "New page default" writes device preferences, not the notebook's defaults
- **Where:**
  - [operations.ts:420-445](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L420-L445) writes `ctx.prefs.set('defaults', …)` inside `history.run`.
  - `insertPage` reads `nb.meta()?.defaults` at [operations.ts:71-74](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L71-L74).
- **What is wrong:**
  - It has no effect in the open notebook: the next inserted page uses `meta.defaults`, which never changes (P9).
  - It adds no Undo step: two undos undo the two inserts, and the pref stays changed.
  - It silently changes the paper and template of every new notebook made on this device. Prefs `defaults` are the new-notebook defaults (ADR-0003 lines 37 and 152-153, `05-pages-templates.md:53`); ADR-0003 line 35 puts a notebook's defaults in `nb:` meta.
  - The note does not record this divergence (AGENTS rule 4).
- **D5 gap:** pick a custom template as the New page default, then create a notebook.
  - The library's create flow copies `prefs.defaults` into the new notebook through `ensureMeta(input.defaults)`, and creates the first page with that template blob without `nb.registerAsset` ([library/operations.ts:22-46](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/library/operations.ts#L22-L46), [:48-62](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/library/operations.ts#L48-L62)).
  - The page then references a blob its notebook never registered. B2's GC still keeps the blob, because it counts `template.blob` on live pages. B11's upload for the new notebook may miss it (unverified, since B11 is not merged).
- **Root cause:** `NotebookAccessor` has no writer for `meta.defaults` ([notebook.ts:169-181](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/model/notebook.ts#L169-L181)). `ensureMeta` writes only when meta is missing ([notebook.ts:732-735](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/model/notebook.ts#L732-L735)). B4 had no legal way to write them.
- **Evidence:** P9.
- **Fix:**
  - Needs a coordinator ruling plus a B2 seam: `nb.setDefaults(patch, origin)` (LWW, inside `history.run` so one Undo reverts it).
  - B4 then writes through `withTemplate` and registers any custom blob first (D5).
  - Until then, hide the "New page default" scope, or relabel it "Default for new notebooks". B9's create flow must also `registerAsset` a custom template blob before the first page uses it.

### 5. [major] Mounted thumbnails never refresh after edits, template or size changes, or sync
- **Where:**
  - `invalidatePage` (the 1,000 ms debounce) at [thumbnails.ts:680-693](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L680-L693) has no production caller. The only callers of the service are `PageNavigator.tsx:103` (`requestPage`) and `LibraryCoverThumbnail.tsx:19`.
  - The navigator's re-request key `pagesVersion` at [PageNavigator.tsx:244-255](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L244-L255) leaves out `template`, `size` and `pdf`.
- **What is wrong:** nothing subscribes to `PageChange` or `NotebookChange`, so the debounced regeneration in `B4.md:175-177` never happens.
  - The navigator stays mounted under the Paper & template sheet (`state.ts:121-123`, `PagesOverlay.tsx:50-71`). That navigator, and any library cover, keep the old image after a template or size change, after writing on a page, and after a sync pull.
  - Reopening the navigator refreshes it.
- **Evidence:** P4. The Grid change is not shown; the Ivory change is shown, because `paper` is in the version.
- **Fix:**
  - In `install()` or the extension, subscribe to the notebook's page changes and the page docs' updates, and call `invalidatePage(pageId)`: debounced ≥ 1,000 ms and lane-scheduled per issue 2.
  - Add `template`, `size` and `pdf` to `pagesVersion`.
  - Test: a mounted navigator shows the new thumbnail at least 1 s after a template change and after a stroke.

### 6. [major] Custom template background: only the first page is redrawn, failures stick, and replaced bitmaps leak
- **Where:**
  - In `background.ts`: [background.ts:42](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/background.ts#L42), [:54-55](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/background.ts#L54-L55), [:65-69](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/background.ts#L65-L69) and [:116-137](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/background.ts#L116-L137).
  - The engine ignores `'pending'` at [tiles.ts:321](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/engine/render/tiles.ts#L321) and [:474](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/engine/render/tiles.ts#L474).
  - The contract is at [types.ts:624](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/engine/types.ts#L624) and [:632](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/engine/types.ts#L632): the background calls `env.invalidate` for what it returned `'pending'` for.
- **What is wrong:**
  - When several visible pages share one custom template, the first draw starts the decode and records only its own page for invalidation. The other pages get `'pending'` and the engine draws plain paper for them. Nothing redraws them when the bitmap arrives.
  - A failed decode is cached as `'failed'` for the session (54, 68). A blob that arrives later by sync never shows until reload.
  - Line 42 replaces a page's blob entry without closing the old `ImageBitmap`. `release` (116-128) checks only the current blob, so the old bitmaps live until `destroy` (130-137). Each can be up to 4096² × 4 B = 64 MiB.
- **Effect:** after applying a custom template to "All pages", the other visible pages show plain paper until something else invalidates their tiles. I did not measure when that happens. Memory also grows with each template change on one page (iPad impact unverified).
- **Evidence:** P22.
- **Fix:**
  - Keep a set of waiting page ids per blob, and invalidate each when the decode settles.
  - Retry `'failed'` when the blob store gets the blob, or with backoff.
  - Close the old bitmap when a page's blob changes (refcount per blob).

### 7. [major] Initial JS: B4 adds 11.36 KB gzip to the library entry; the target is at most +2 KB
- **Where:**
  - [compose.ts:2](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/compose.ts#L2) imports `installTemplates` from the `@/features/templates` index, and [compose.ts:35-37](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/compose.ts#L35-L37) import the cover fill and B9's two seams.
  - `install()` at [index.ts:220-304](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/index.ts#L220-L304) statically pulls in the code behind every registration:
    - the background (224-229);
    - the library templates (232-247);
    - the thumbnail service and cover provider (250-278);
    - `blobPins` (280-285);
    - the extension (287-297).
- **Measured:** `npm run build` with temporary sourcemaps at `12ca275` and `b67ecaa`, both in `/tmp/nen-b4r/`. I measured the gzip of every chunk in the initial set, and the gzip saved by removing each B4 module.

| Initial chunk | `b67ecaa` gzip (B) | `12ca275` gzip (B) | Δ (B) |
|---|---:|---:|---:|
| `index` (entry) | 172,122 | 183,896 | +11,774 |
| `library` | 17,796 | 17,187 | −609 |
| `history` | 2,085 | 2,088 | +3 |
| `paper` (new shared chunk with `ui/paper/PaperPreview.tsx`, split out of `library` because B4's lazy UI also uses it) | — | 460 | +460 |
| `trash` | 901 | 901 | 0 |
| **Total** | **192,904 (188.38 KB)** | **204,532 (199.74 KB)** | **+11,628 (+11.36 KB)** |

B4's own modules in the entry:

| Module | gzip saved if removed (B) | raw (B) | Needed at first paint? |
|---|---:|---:|---|
| `features/templates/thumbnails.ts` | 2,541 | 7,658 | No. Create the service on the first navigator open or cover request. |
| `features/templates/procedural.ts` | 2,107 | 6,255 | No. Only the background, the worker and the picker draw templates. |
| `features/templates/actions.ts` | 1,079 | 4,300 | No. Runs per engine. |
| `features/templates/custom.ts` | 762 | 2,551 | No. Import flow and decode only. |
| `features/templates/sizes.ts` | 676 | 1,832 | No. Keep a small catalog only if B9's New Notebook sheet needs names. |
| `features/templates/index.ts` | 583 | 1,995 | Partly. The `install` glue and the B7 registries (`registerOutlineSource`, `registerPdfTemplateImporter`). |
| `features/templates/state.ts` | 401 | 1,396 | No. Per engine. |
| `features/templates/background.ts` | 351 | 1,239 | No. Pages draw only in the editor. |
| `features/templates/extension.ts` | 154 | 611 | Only the registration call (N1). |
| `app/editor/pages/index.tsx` | 141 | 616 | Yes. The thin lazy fills. |
| `features/templates/paper.ts` | 97 | 331 | No. |
| **All eleven removed together** | **9,269** | | The rows sum to 8,892 B, because these modules compress against each other. |

- **Shared growth in the entry (raw minified bytes):**
  - `ui/strings/en.ts` +2,704. That is about 1 KB gzip; the 57 B4 strings gzip to 1,188 B on their own, an upper bound.
  - `services/device/keys.ts` +898; `compose.ts` +502; `app/slots` +447.
  - `ui/primitives/Switch.tsx` +438 (new in the entry) and `Badge.tsx` +293. Only B4's lazy UI uses them, but they come in through the `@/ui/primitives` barrel that the entry already imports.
  - B9's `library/extensions.ts`, `seam.ts` and `templates.ts` (about 1.1 KB raw) moved from `library` into the entry. Step 4 must import them, so that is expected.
  - Unmapped +1,028.
- **Must stay at first paint:**
  - The `blobPins` provider. GC can run at boot, and a picker-only template blob older than 24 h is collectable if the provider is missing.
  - The `install` glue and the tiny B7 registries.
  - The registration stubs for `'template'` and the `templates` extension.
  - B9's registration calls, and a tiny template catalog if the New Notebook sheet needs it.
  - The lazy fills (0.14 KB).
- **Option A (keeps N1 as written), saves about 6.5–7 KB:**
  - Create the thumbnail service lazily, on the first navigator open or cover request, behind `registerThumbnailProvider`.
  - Make the `'template'` background factory a stub: it returns `'pending'` and calls `invalidate` after `import('./background')`, with an idle prefetch after first paint.
  - Move `procedural`, `sizes`, `paper` and `custom` behind those imports. A tiny `seams.ts` keeps the outline and PDF-importer registries.
  - Import `Switch` and `Badge` from their files in B4's UI; the saving is unverified, since it depends on Rollup's chunking.
  - That leaves about +4.5 KB.
- **Option B (needs an N1 amendment):** Option A plus moving `extension`, `actions` and `state` (about 1.6 KB) into the editor chunk. Step 4 would register a stub factory that loads them per engine, or `installs.ts` would register the extension. That leaves about +3 KB.
- **Strings:** the last ~1 KB is the B4 strings. Only a project-level strings change (per-feature string chunks) moves them, so the coordinator should either count them as a shared cost or plan that change. With Option B and the strings handled, B4 lands at about +2 KB.

### 8. [minor] The Back pill does not clear on manual navigation
- **Where:** [extension.ts:58-67](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/extension.ts#L58-L67) and [actions.ts:227-231](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/actions.ts#L227-L231).
- **What is wrong:** the spec says the pill "clears on next page navigation" (`B4.md:194`). The comment at 58-67 says it clears, but the code only tracks `lastPageId`. Only a `page.goTo` without `recordReturn` clears it.
- **Evidence:** P11.
- **Fix:** clear `returnTarget` when the current page changes to anything other than the goTo target. A smooth scroll passes through the pages in between, so clear only after the target has been reached once.

### 9. [minor] Duplicate never detaches its history handles and uses a stale page list
- **Where:** [operations.ts:226](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L226), [:232](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L232) and [:166](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L166).
- **What is wrong:**
  - `detachHandles` is collected but never called, so each duplicate's UndoManager references live until the engine is destroyed.
  - `live` is read before the `prepareClone` awaits and used after them. If pages change meanwhile (sync, another tab), the copy's order key is computed from stale neighbours. Nothing is lost, but the copy can land elsewhere.
- **Fix:** release the handles when the new page's doc is released, or hand them to the history. Re-read `ctx.pages.list()` after the awaits.

### 10. [minor] Turning the margin off can overwrite a concurrent template or size change
- **Where:** [operations.ts:545-600](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L545-L600).
- **What is wrong:** `page` and `spec` are read at 545-549, before the overflow check and Dialog awaits (575, 578-580). They are then written back at 591-600. A template, paper or height change that lands during the dialog (sync or another tab) is overwritten.
- **Fix:** re-read the page entry after the awaits, and write only `size.w` and the margin fields through `withTemplate`.

### 11. [minor] Duplicating a text item without B5 loses its content
- **Where:** [operations.ts:125-135](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L125-L135), used at [:193-202](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L193-L202).
- **What is wrong:** the fallback clone for `kind: 'text'` copies `style` and `autoWidth` but not the content, so the copy is an empty text box. N8 says duplicate keeps every item. This matters until B5 registers `prepareClone` (`B5.md` item 14), for example for a page synced from a device that has B5.
- **Evidence:** P10.
- **Fix:** pass the source content through B2's `CreateTextItemInput.content` (B2 amendment 4), or fail the duplicate with `pages.duplicateFailed` rather than write an empty box.

### 12. [minor] The isometric 30° family is off the lattice
- **Where:** [procedural.ts:494](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/procedural.ts#L494) (`b = -spanY`), compared with the 150° family at 509.
- **What is wrong:** the 30° lines start at `-spanY` instead of a multiple of the step. They miss the vertical and 150° intersections by 3.191 pt (P17), so the triangles are not equilateral.
- **Fix:** `b = -Math.ceil(spanY / yStep) * yStep`. Add a test that the three families meet at shared points.

### 13. [minor] Custom page size: applied on every keystroke, and the unit switch resizes the page
- **Where:** [PaperTemplateSheet.tsx:232-244](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PaperTemplateSheet.tsx#L232-L244) and [:566-593](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PaperTemplateSheet.tsx#L566-L593).
- **What is wrong:**
  - Each valid keystroke applies a size with its own Undo step, so the sizes along the way get applied too: typing "1000" applies 100, then 1000.
  - With "All pages", every page resizes on every keystroke.
  - Switching units reinterprets the typed numbers instead of converting them: 300 × 400 pt switched to mm becomes 850 × 1134 pt.
- **Fix:** apply on commit (blur, Enter or an Apply button) in one `history.run`. Convert the displayed values when the unit changes.

### 14. [minor] A card's accessible name omits its bookmark
- **Where:** [PageNavigator.tsx:140](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L140); the badge is `aria-hidden` at 165-169.
- **What is wrong:** the card is named "4 of 100", and the bookmark (and its label) is visual only (WCAG 1.3.1). P28.
- **Fix:** append the bookmark state and label to the name, for example "4 of 100, bookmarked: Chapter 1".

### 15. [minor] Tests the spec lists are missing or weak
- **Where:** [e2e/b4-pages.spec.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/e2e/b4-pages.spec.ts), compared with `B4.md:284-299`.
- **What is wrong:**
  - There is no R10 `expectGeometryPass` across 320–1366 pt ([geometry.ts:397](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/e2e/support/geometry.ts#L397); b9b, library-layout, pwa-shell and u1-geometry use it). `setViewportSize` at lines 127 and 143 overrides the project matrix.
  - There is no 200 % text case, and no "Outlines tab shown with a fake source" case.
  - There is no order assertion after Move down (33), and no ink check after delete and undo (36-45).
  - No template, zoom or 100-page check.
  - The unit tests have no E4 contact test after the lane task fires, and no mounted-navigator refresh test.
  - The builder's GC test runs with the notebook open; my P23 covers the closed case.
- **Fix:** add these. In particular, the P1, P3 and P19 scenarios would have caught issues 1–3.

### 16. [minor] Transparency is detected only in the top-left 128×128 px
- **Where:** [custom.ts:57-76](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/custom.ts#L57-L76) and [:109-113](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/custom.ts#L109-L113).
- **What is wrong:** `hasTransparency` reads `getImageData(0, 0, min(w,128), min(h,128))`; the comment says it samples the image down, but it doesn't. An image whose top-left corner is opaque is stored as JPEG, and its transparent pixels turn black (P7). On light paper the page goes black, and default black ink becomes invisible. WebKit's JPEG fill is unverified.
- **Fix:** draw the image scaled down (for example to 128×128) and check every alpha value. Or keep PNG whenever the source type supports alpha.

### 17. [minor] The fallback thumbnail draws custom templates blank and caches the result
- **Where:** [thumbnails.ts:371-377](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L371-L377).
- **What is wrong:** the fallback creates a fresh background with `invalidate: () => undefined`. A custom template therefore returns `'pending'` and draws nothing, and the blank thumbnail is stored under a `contentKey` that will not change. This applies without `OffscreenCanvas`, in tests, and on PDF pages.
- **Fix:** await the decode before rendering, or skip caching when the background reported `'pending'`.

### 18. [minor] Drag can only drop before a card, so a page cannot be dragged to the end
- **Where:** [PageNavigator.tsx:131-133](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L131-L133) and [:601-611](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L601-L611).
- **Fix:** drop after a card when the pointer is past its middle, or accept a drop on the Add-page end card. `reorderPage(…, null)` already supports the end.

### 19. [minor] Shared-file placement: the compose block is outside the step-4 seam, and a test block has no region
- **Where:**
  - [compose.ts:131-155](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/compose.ts#L131-L155) sits after step 7 (128-129), not in the step-4 seam (116-124, which has regions for B6, B7, B8 and B10 only). It has no `// region B4` marker.
  - The `TEST_DEVICE_RULES` additions in [services.ts:306-366](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/test/services.ts#L306-L366) sit under a bare `// B4` comment.
- **What is wrong:** the rulings say step 4 (`B4.md:56`, N1). The placement has a real cause, since the block needs `services.*` built later, and it cannot race the GC. But the note does not record it, and markerless blocks are what the merge tooling and other tasks rely on.
- **Fix:** a coordinator ruling that accepts the placement, plus `// region B4` / `// endregion` markers in both files.

### 20–35. [nit]
20. Both menu rows use the icon `arrow-up-down` ([PageNavigator.tsx:416](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L416), `:429`), while the actions declare `arrow-up` and `arrow-down` (`actions.ts:129`, `:152`).
21. Announcements format page numbers with `String(n)` instead of `formatNumber`: `actions.ts:234`; `operations.ts:339`, `:341` and `:377`.
22. The label clamp can cut a surrogate pair and leave a lone high surrogate (`operations.ts:607-608`, P15). Back off one unit when the last kept unit is a high surrogate.
23. Duplicating several selected pages puts all the copies after the last source, not after each source (`operations.ts:235-241`).
24. On a split LWW state (the guard is off because `size` and `template` disagree), the margin toggle multiplies the already widened width again, giving 2.25× the base (`operations.ts:551-556`). Use `baseWidthPt` from the template when it is finite.
25. `HEX_COLOR_RE` and the `#rrggbb` extraction are duplicated in `thumbnails.ts:30` and `worker.ts:21`.
26. `onNotifyError` ignores its key (`compose.ts:151-153`).
27. `custom.ts:157-160` rejects files whose `type` is empty, which some drag and Files sources produce. Sniff the magic bytes, or try to decode.
28. The `LibraryCoverThumbnail` placeholder is always white + lined (`LibraryCoverThumbnail.tsx:41`), not the notebook's paper and template.
29. The custom-template record type is repeated 3 times in `keys.ts` (157, 167, 178), and `parse` accepts any non-empty `blob` string instead of 64 hex characters (`keys.ts:194-195`).
30. Template line widths are in page points (`procedural.ts:257`, `:268`), so at 280 px thumbnails (scale ≈ 0.47) thin rules fade. Clamp them to at least one device pixel in thumbnails.
31. `PageNavigator.tsx:36` imports `../index`, a cycle (UI → index → lazy UI).
32. Screenshots go to `.shots/B0/` because `NEN_TASK` was not set (`e2e/support/shot.ts:17-19`); the spec wants `.shots/B4/`.
33. The worker graph imports `./paper` (which pulls in `@/design/tokens`), `./procedural` and `./sizes` (`worker.ts:14-16`). They are pure, the worker typecheck passes, and lint allows `features/*/worker` (`scripts/eslint-plugin-nen/index.js:271`). But they are not on the spec's list (`B4.md:155-158`), so please ratify.
34. Deleting a custom template from the picker has no confirmation or Undo (`PaperTemplateSheet.tsx:510-517`). Pages keep their blob.
35. A smaller page size hides content beyond the new edge without a warning (`operations.ts:465-473`). The content is kept, and Undo restores the size.

**Counts:** 0 blockers, 7 majors (1–7), 12 minors (8–19), 16 nits (20–35).

## Seams (shared files)

| File | B4's edits | Inside its block? |
|---|---|---|
| `src/app/services/device/keys.ts` | Lines 151-234: `pages.navigatorTab`, `pages.customTemplates` | Yes (B4 owner block, N11) |
| `src/ui/strings/en.ts` | Lines 623-740: 57 keys, each with `// src:`. None redeclares a key outside the block, so U1's 43 keys are reused. `PaperId` maps to `paper.{white,ivory,mist,slate,oled}` at `paper.ts:12-16`. | Yes |
| `src/app/editor/installs.ts` | Region at 15-30 with 3 lazy fills (`editor.pageIndicator`, `editor.columnFooter`, `editor.overlay` `b4.pagesOverlay`), plus 2 import lines at the top | Mostly: the imports are shared lines |
| `src/app/compose.ts` | Line 2 (import); line 33 (`showToast` added to the shared `./status` import); lines 35-37 (imports); block at 131-155 | No: see issue 19 |
| `src/test/services.ts` | `TestServices` type map at 96-108 (owner block); `TEST_DEVICE_RULES` at 306-366 under a bare `// B4` | Partly: see issue 19 |
| `src/app/services/device/device.test.ts` | `FILLED_OWNER_BLOCKS` (line 31) and the expected key list (63-66) | Shared lines. Not in the allowed list, but B2w's test design forces every key owner to edit them. |
| `src/workers/README.md` | `thumbs` owner changed to B4 | Allowed |

`git merge-tree` results:
- **Clean:** with integration `32398e3` and with `b1b-fix`.
- **b3-tools:** conflicts in `installs.ts` (import lines: `'@/app/slots'` vs `'../slots'`), `device.test.ts` and `src/test/services.ts`. `keys.ts` and `en.ts` merge automatically.
- **b5-text:** `installs.ts`.
- **b12-gestures:** the `compose.ts` `./status` import line, `installs.ts` and `device.test.ts`.
- **b3s-ui and b3s-selection:** `device.test.ts` and `src/test/services.ts`.

All of these are small conflicts in import lines and shared lists, and keeping both sides resolves them. The repeat offender is `device.test.ts`, whose two shared lists every key owner edits. Give them per-owner regions, or derive them from `keys.ts`.

No forbidden file was edited: `src/app/slots/index.tsx`, `plainBackground.ts`, `blobGc.ts`, `toolbarItems.ts` and `EditorScreen.tsx` are unchanged.

## Deliverables, acceptance and rulings

| Item | Status | Evidence |
|---|---|---|
| D1 Module layout, step 4, engine extension | Partly done | `install` registers every piece ([index.ts:220-304](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/index.ts#L220-L304)). The extension registers all 12 actions and removes them in `destroy()` ([extension.ts:72-81](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/extension.ts#L72-L81)). `changed()` fires (P14). Gaps: placement (issue 19), bundle (issue 7). |
| D2 Page sizes, PAGE-1 | Done (UI minor) | N4 presets and `[72, 2880]` ([sizes.ts:77-97](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/sizes.ts#L77-L97)). Orientation swap and custom units tested. The custom-size UI has issue 13. |
| D3 Papers, 8 procedural templates, `'template'` stack | Done, with two defects | Vector paths, finite and in bounds (P18). `tone(page)`; PDF pages skipped ([background.ts:110](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/background.ts#L110)). Isometric phase (issue 12), custom background (issue 6). |
| D4 Custom templates, `blobPins` | Partly done | 20 MiB limit, MIME allowlist, re-encode at most 4096 px with EXIF stripped ([custom.ts:8-17](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/custom.ts#L8-L17), 100, 157-160). D5 order `put` → `registerAsset` → template ([operations.ts:406-418](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L406-L418)). GC kept both blobs (P23). Gaps: transparency (issue 16), fallback thumbnail (issue 17), the New-page-default D5 path (issue 4). |
| D5 +50 % margin, bookmarks | Done | P16, P15. `withTemplate` keeps the margin fields ([procedural.ts:182](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/procedural.ts#L182)). The 0.5 pt guard is at [sizes.ts:131-150](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/sizes.ts#L131-L150). Un-bookmark clears the label in the same run ([operations.ts:628-630](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L628-L630)). Race on margin off (issue 10). |
| D6 Thumbnail service, worker | Partly done | `contentKey` inputs (P24), LRU cap and `destroy` (P21, P26), worker `#rrggbb` check (`worker.ts:21`, 47, 73), worker typecheck in CI. Gaps: E4 lane (issue 2), no debounce wiring (issue 5), cache churn (issue 3). |
| D7 Chrome, pill, navigator, grid manager, paper sheet, end card | Partly done | 320 px drawer ([Pages.module.css:113](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/Pages.module.css#L113)), left mirror (131-134), drawer or Sheet by width class ([PageNavigator.tsx:279-280](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L279-L280)), Escape (289-295), scrim tap (850). Gaps: not virtualised (issue 3), Move up/down (issue 1), Back pill (issue 8), card name (issue 14), drag to end (issue 18). |
| D8 Actions, duplicate, Undo, strings | Partly done | 12 actions, no Escape or Space; insert uses `ctx.point` via `pageAt` ([actions.ts:16-27](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/actions.ts#L16-L27)). Duplicate P13, P25. Strings: see Seams. Gaps: New page default (issue 4), text clone (issue 11), handles (issue 9). |
| Acceptance 1: tsconfigs and step-4 wiring | Done | CI typecheck covers 4 projects including the worker. Step 4 wires `createWorker`, `extensions`, `blobPins` and both B9 seams (placement: issue 19). |
| Acceptance 2: PAGE-1..6, 12 actions with 1-step Undo, duplicate, restore | Partly done | Issue 1 (Move up/down), issue 4 (New page default) |
| Acceptance 3: vector templates … `npm run ci` green | Partly done | Debounce (issue 5), E4 lane (issue 2) and WCAG 2.5.7 (issue 1) fail. Touch targets use `--size-touch-min` (`Pages.module.css:20`, 57, 170, 330-331). Axe is clean in light and dark in the E2E ([b4-pages.spec.ts:130](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/e2e/b4-pages.spec.ts#L130), 137). CI is green. |
| N1 Extension and lazy fills | Partly done | Registration and lazy fills are correct; placement (issue 19) and bundle (issue 7) are not. |
| N2 B1b seams | Done | `pageAt` (`actions.ts:23`), `scrollToPage` (`actions.ts:233`, `operations.ts:82`), `invalidateBackground` (`operations.ts:488-490`, 566, 601) |
| N3 `'template'` stack | Done | Registered at step 4 (`index.ts:224-229`); `plainBackground.ts` untouched |
| N4 Page sizes | Done | `sizes.ts:77-97` |
| N5 Custom templates and `blobPins` | Done | Provider at `index.ts:280-285`, `blobGc.ts` untouched, P23. Picker list is device-local. |
| N6 Margin and bookmarks | Done | P15, P16 (nits 22, 24) |
| N7 Actions | Partly done | 12 IDs; no rotate action or row; `page.clear` and `export.pages` rows render only while registered (`PageNavigator.tsx:303-304`); soft delete via `trash` (P12). Move up/down broken (issue 1). |
| N8 Duplicate keeps every item | Partly done | P13, P25; text fallback (issue 11) |
| N9 Thumbnails | Partly done | No `ItemKind` hook, `#rrggbb` check, `contentKey` inputs. Lane, E4 and freshness fail (issues 2, 3, 5). |
| N10 Navigator details | Partly done | 320 pt drawer, no Move-to-notebook row, Outlines tab only with a source (`PageNavigator.tsx:299-313`), B7 imports the index only. Not virtualised (issue 3). No E2E for "shown with a source" (issue 15). |
| N11 Strings and keys | Done | See Seams: 57 keys with `// src:`, `pages.duplicateFailed`, the `keys.ts` block |
| N12 Logistics, paths, names | Done | Port 5884, allowed paths respected. The branch is `Kav-1n/b4-pages`, as in my brief; the spec text says `Kav1n/b4-pages`. |

## Deviations and claims in the builder's note

1. **Lazy `@/engine`, `@/ink`, `./worker` and `./operations` (decision 1):** good, and they keep the editor chunk at 51.4 KB. But the claim "so `compose.ts` stays lean" is false: the entry grew by 11.36 KB (issue 7). The lazy loading has to go one level higher, to the thumbnail service, the background and the template renderers.
2. **`ContextMenu` portal to `document.body` (decision 2):** a reasonable fix for WebKit's `backdrop-filter` containing block. It works in Chromium. iPad behaviour is unverified.
3. **Pill inline in `.bottomCorner` (decision 3):** fine. The E2E layout runs show no overlap.
4. **Device-local picker (decision 4):** matches N5. But the same panel's "New page default" writes device prefs, which opens the D5 path in issue 4.
5. **Stage B contract (decision 5):** fine. I found no edits outside the allowed paths, apart from the shared-test lines in Seams.
6. **Not recorded in the note:** the compose placement (issue 19) and the prefs-vs-`meta.defaults` divergence (issue 4).
7. **Note claims my probes contradict:**
   - "debounces `>= 1,000 ms`" (line 14): issue 5.
   - "runs on the `thumbnails` scheduler lane (`E4` contact pause)" (line 14) and "nothing during contact" (checklist line 83): issue 2.
   - The note lists the navigator grid with the spec's "virtualised" wording, but it is not virtualised: issue 3.
   - "Open Issues: None blocking": this review disagrees.

## Outside B4 (not counted)

`scheduleBackgroundBlobGc` in [purge.ts:412-425](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/storage/purge.ts#L412-L425) calls `runBlobGc` without `pinned`, and `PurgeDeps` (38-44) has no `pinned` field.
- It is unreachable today: no production caller passes a `scheduler`.
- If a caller ever does, picker-only template blobs older than 24 h would be collected (`blobGc.ts:57-62`: no sync record means collectable).
- Recommend that B2 add `pinned` to `PurgeDeps` and pass it through.

## Checked and fine

- **Boundaries:** no `yjs` imports in `src/features/templates/**` or `src/workers/thumbs.ts`, and no imports from B3, B3s, B5 or B12. `src/app/editor/pages/index.tsx` holds only `React.lazy` wrappers over `loadTemplatesUi()` and never deep-imports.
- **Delete:** `softDeletePages` ([operations.ts:90-107](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L90-L107)) never touches `pg:`, never calls `markPurged` or `purgeLocal`, and refuses to delete the last page (P12).
- **Reorder:** one `history.run` that changes only `order`, with `pages.movedBefore` / `pages.movedAfter` announcements ([operations.ts:330-342](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L330-L342)). The P1 control confirms it.
- **Template writes:** "This page" and "All pages" go through `withTemplate` and keep `marginRight50` and `baseWidthPt` (P27). Background invalidation follows every template change.
- **Margin overflow:** the check uses B1a ink bounds behind a lazy `@/ink` import. The Dialog has `role="alertdialog"` with initial focus on Cancel (by reading).
- **Custom import order:** limits, then decode, then re-encode, then `put`, then `registerAsset`, then the template write (D5).
- **`contentKey` coverage:** renderer version, `size`, `template`, `paper`, `pdf`, stroke ids and bytes, and canonical item JSON (P24).
- **Cleanup:** the thumbnail service's `destroy` revokes every URL (P26), and revalidation releases its docs (`thumbnails.ts:543`). The extension's `destroy` cleans up (`extension.ts:72-81`). The navigator unmounts when closed (`PageNavigator.tsx:297`).
- **Pill:** the `PageIndicatorPill` has its `aria-label` and `aria-expanded`, and a palm guard.
- **Navigator closing and tabs:**
  - Closing with Escape uses `useOverlayBehavior`, and the scrim closes on pointer down.
  - There is no Rotate row and no Move-to-notebook row anywhere.
  - The Outlines tab appears only with a registered source.
- **Shared keys:** the `keys.ts` block parses safely: invalid records are dropped and defaults are never written.
- **Worker:** `src/workers/thumbs.ts` imports only `@/features/templates/worker` and `./protocol`, and DOM items read `style.color` only when it is `#rrggbb`.
- **Dependencies:** no change to `package.json` or the lockfile.
- **Builder's tests:** 34/34 unit tests and 4/4 chromium-landscape E2E pass on my runs.

## Unverified

- **Pencil and display:** real-iPad Apple Pencil feel and 120 Hz ProMotion frame pacing, always.
- **Thumbnails and memory on iPad:**
  - The frame cost of issue 2 on a real iPad: JavaScriptCore hashing time, and whether the revalidation burst after closing the navigator drops frames during writing.
  - iPad memory with 100 decoded thumbnails, and with the leaked bitmaps in issue 6.
- **Safari and WebKit behaviour:**
  - HTML5 drag-and-drop reorder on iPad Safari (the cards use `draggable` and `dataTransfer`); Move up/down is the fallback, which issue 1 breaks.
  - Safari's `OffscreenCanvas` worker path, and Safari's handling of revoked blob URLs still shown in `<img>`.
  - WebKit's JPEG fill for transparent pixels (issue 16; Chromium fills black).
  - The `ContextMenu` portal on iPad.
- **Probe and bundle limits:**
  - Long-task attribution in P2: I could not attribute the long tasks to the navigator.
  - B11's upload of unregistered template blobs (issue 4): B11 is not merged.
  - The exact saving from importing `Switch` and `Badge` directly (issue 7): it depends on Rollup's chunking.
- **Coverage:** templates-only coverage figures; I relied on the CI folder thresholds.

## Re-check (2026-12-08)

RE-CHECK VERDICT: FIX NEEDED

- **Commit re-checked:** `bd92096` on `Kav-1n/b4-pages`. It merges integration `03c5e8f`, which is the merge base; B4 against it is 49 files, +12,368/−7. Integration has since moved to `79c00f6` with docs only, and P1 slice A is not on it, so ruling 7's cap is +3,072 B.
- **Coordinator commit on top:** `5600e53` cherry-picks train 2's `01f0d6e`. It touches only `playwright.config.ts` and raises `globalTimeout` from 30 to 60 min. It is a named exception, not part of the review, and changes none of my probes.
- **Note commit:** `d99a1b6` landed at 11:38, after ticket 116. It adds the "Fix round (2026-12-08)" section to `docs/notes/B4.md` and changes nothing else. I checked it against my results (R4).
- **Fix commits:**

  | Commit | Content |
  |---|---|
  | `17e6e97` | ruling 1 |
  | `e268955` | rulings 7 and 8, nit 31 |
  | `1bee1f7` | rulings 2 and 3 |
  | `cc220e4` | rulings 4 and 5 |
  | `e27e871` | ruling 6 |
  | `a1bcb3d` | rulings 9 and 10 |
  | `1154d3b` | E2E (minor 15, nit 32) |
  | `d5726e8` | P20 test |
  | `81bb081`, `6dbc911` | lint |
  | `5856129` | strict TypeScript |
  | `cc61d5a`, `bd92096` | merges of integration |

- **Re-checker:** claude-opus-5-5 on Antigravity. The fixer is gemini-4-neon. Date: 2026-12-08.
- **Scope:**
  - the 10 rulings and the "Done means" list of `docs/task-specs/reviews/B4-fix.md` (as on integration);
  - minors 8–18 and nits 20–35 of my review;
  - the strict-TypeScript commit;
  - the fix-round section that `d99a1b6` adds to `docs/notes/B4.md`;
  - full CI ticket 116.
- **Method:**
  - I read every fix commit and the files it changed.
  - **Vitest mutation probes** on the real modules. I made one edit at a time, ran the related tests, then restored the file; `git status --short` was empty after each probe.
  - **A Vitest probe of the thumbnail lane with the real clock.** It ran outside the worktree (`/tmp/nen-b4r/lane/`, its own config, `@` aliased to the worktree's `src`).
  - **Playwright** against `vite preview` of `npm run build:e2e` at `bd92096`. I ran `e2e/b4-pages.spec.ts` on chromium-landscape and webkit-portrait, then four probe scripts (A–D) in Chromium from a temporary spec file, now deleted.
  - **Build and tests:** `npm run build` of `bd92096` and of a `03c5e8f` export for the bundle, `npm run typecheck`, and plain Vitest with `--maxWorkers=2`.
  - I ran no full CI (owner's CPU rules). Ticket 116 is the fix round's run.

**Summary:**
- **Fixed:**
  - Move up and Move down act on the menu's page (ruling 1).
  - "New page default" writes the notebook's defaults, with a toast Undo. The create flow registers the custom asset before the first page (rulings 4 and 5).
  - The custom background invalidates every waiting page, retries with backoff and closes bitmaps at refcount zero (ruling 6).
  - The compose block has its region and its reason, and blob GC runs only after the provider registers (ruling 8).
  - 9 of the 11 open minors and every must-fix nit are done.
  - Typecheck passes on all four projects. `e2e/b4-pages.spec.ts` passes 4/4 on both projects. My mutation probes are caught for 13 of 18 edits.
- **Fix needed:**
  - **The virtualised navigator goes blank after a switch between the drawer and the grid.** This is new, from ruling 3. The fixer's own grid-manager shots show it.
  - **Initial JS is +3,812 B gz over the merge base, against a cap of +3,072 B** (ruling 7). The note's "+2,639 B, under the cap" leaves out three initial chunks (R4).
  - **The `thumbnails` lane does not bound the work** (ruling 2). Each lane task only starts a promise, so one frame dequeues every queued step and the work runs as one unbounded burst. Fallback draws can also run during contact.
  - **Minors:**
    - the new fix-round section of `docs/notes/B4.md` understates initial JS and repeats claims that the re-check disproves;
    - the Back pill still stays after manual scrolling (minor 8);
    - a fixed row height makes the virtualised list jump;
    - the P3 and P4 tests are weak;
    - three fixed defects can come back without a failing test;
    - fallback covers can be cached with the plain background.
- **Counts:** 0 blockers, 3 majors (R1–R3), 6 minors (R4–R9) and 8 nits (R10–R17). Full CI ticket 116 passed all 9 stages at `5600e53` and adds no finding.

### Rulings

| Ruling | Status | Code | Tests, and my probes |
|---|---|---|---|
| 1. Move up and Move down | **Done** (`17e6e97`) | `enabled` is `isWritable && list.length > 1`, and `run` takes `args.pageId` ([actions.ts:131](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/actions.ts#L131), [:149](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/actions.ts#L149)). The menu disables each row for its own page ([PageNavigator.tsx:520-546](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L520-L546)). | E2E checks the order after each move ([b4-pages.spec.ts:52-63](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/e2e/b4-pages.spec.ts#L52-L63)). Mutation M1 is caught; M1b (the old Move down) survives (R8). |
| 2. Thumbnail pipeline | **Not met** (`1bee1f7`) | The five steps are lane tasks ([thumbnails.ts:662-797](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L662-L797)), but each task's `run()` only starts a promise ([thumbnails.ts:316-345](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L316-L345)). Done: the binary hash, the worker timeout and restart with backoff, the re-run with the newest entry, and the pending-decode rule. | P19, the timeout, re-run and pending tests pass. The lane probe fails (R3). The note's P20 numbers leave out the fallback render (R4). M2a is caught; M2b survives. |
| 3. Grid and freshness | **Partly met, with a regression** (`1bee1f7`) | Done: the window plus 2 overscan rows ([PageNavigator.tsx:296-310](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L296-L310)), `aria-setsize` and `aria-posinset`, keys and focus on open, a read-only `get()`, eviction notifies, and freshness ([extension.ts:88-152](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/extension.ts#L88-L152)) debounced at 1,000 ms. | Probes D, B and C: R1 and R6. E2E P3 is weak and P4 is missing (R7). There is no drag auto-scroll; the note records it as a follow-up. M3a, M3b and M3d are caught; M3c survives. |
| 4. New page default | **Done** (`cc220e4`) | `setDefaults` ([notebook.ts:762-793](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/model/notebook.ts#L762-L793)), tested in `accessors.test.ts:1310`. The sheet writes it and shows a toast Undo ([operations.ts:443-492](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L443-L492)). | P9 passes. M4a and M4b are caught. Nit R10. |
| 5. D5 in the create flow | **Done** (`cc220e4`) | [library/operations.ts:61-110](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/library/operations.ts#L61-L110) | Both cases are tested. M5a and M5b are caught. Nit R14. |
| 6. Custom background | **Done** (`e27e871`) | The waiting set, refcounted `close()` and a retry from 1 s to 30 s ([background.ts:57-144](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/background.ts#L57-L144)). The engine releases pages (`engine.ts:418`, `:639`). | P22 passes. M6a and M6b are caught; M6c (the retry timer) survives (R8). |
| 7. `boot.ts` entry and cap | **Not met** (`e268955`) | Done: `boot.ts` imports no editor-side module, and `installTemplatesEditor` ([index.ts:210-275](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/index.ts#L210-L275)) runs from region B4 of [installs.ts:19-55](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/editor/installs.ts#L19-L55). The eslint entry and the README line are done. | Initial JS is +3,812 B (R2). M7a, M7c and M7d are caught; M7b survives (R8). |
| 8. Placement | **Done in code** (`e268955`) | Region B4 in [compose.ts:131-154](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/compose.ts#L131-L154), with the reason as a code comment. Regions in `src/test/services.ts` (96–108, 306–367). GC runs after the first render and `scheduler.quiet()` ([createAppServices.ts:363-410](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/services/createAppServices.ts#L363-L410)). | Checked by reading. The note gives the line references but not the reason (R4). |
| 9. Minors 8–18 | **9 of 11 done** (`a1bcb3d`, `cc220e4`, `1bee1f7`) | See the list below. | Minor 8: R5. Minor 15: R7. |
| 10. Nits 20–35 | **Done, except 26 and 30, which are partly done** (`a1bcb3d`, `e268955`, `1154d3b`) | See the list below. | Nit 26: R11. Nit 30: R16. |

### Probe table

"Real Chromium" means Playwright against the e2e build on port 5884. Timings from Node are indicative only: the server load was about 30 on 8 vCPU.

| # | Property | Probe | Result |
|---|---|---|---|
| Q1 | `e2e/b4-pages.spec.ts` | chromium-landscape and webkit-portrait, `--workers=2` | 4/4 in 42.8 s and 4/4 in 1.2 min. OK |
| Q2 | The round's unit tests | Vitest over templates, `app/editor/pages`, library operations, model accessors and the eslint plugin (9 files) | 82/82. OK |
| Q3 | Strict TypeScript (`5856129`) | `npm run typecheck` | All 4 projects pass. OK |
| Q4 | Initial JS (ruling 7) | `npm run build` at `03c5e8f` and `bd92096`, gzip of the initial chunks | 196,743 → 200,555 B: **+3,812 B against a cap of +3,072 B**. **DEFECT** (R2) |
| Q5 | The lane bounds the work per frame (ruling 2) | Vitest, real clock (`systemClock`), fallback path, 12 pages × 300 strokes × 80 samples | Each frame dequeues all 12 tasks of a step. The render step then runs as one **884 ms** block. **DEFECT** (R3) |
| Q6 | No fallback draw during contact (ruling 2) | Same probe with 4 pages. Contact starts just after the render tasks are dequeued. | 0 draw calls before contact and **1,296 during it**. **DEFECT** (R3) |
| QA | Back clears on manual navigation (minor 8) | Real Chromium, 6 pages: jump to the bookmarked page 5, then scroll by hand to page 3 | "5 of 6" with Back, then "3 of 6" **with Back still shown**. **DEFECT** (R5) |
| QB | Virtual scrolling stays smooth (ruling 3) | Real Chromium, 60 pages, 1180×820: scroll 20 px across each window boundary in the drawer and in the grid | No blank area. But each boundary moves the cards **−28 px in the drawer (an 8 px jump) and +31 px in the grid (a 51 px jump back)**. **DEFECT** (R6) |
| QC | A mounted card refreshes (ruling 3, P4) | Real Chromium: navigator open, the Paper & template sheet over it, set Grid | The card's image URL changed after 761 ms. OK |
| QD | A switch between drawer and grid keeps the cards (ruling 3) | Real Chromium, 100 pages: scroll the drawer to the end, then expand. Scroll the grid to 1,200 px, then collapse. | The grid shows **0 cards** (11,200 px top padding at scroll 0) until the next scroll. The drawer is **blank** (488 px top padding over a 461 px viewport). **DEFECT** (R1) |

**Mutation probes** (Vitest, one edit at a time, each restored):

| # | Edit | Caught by |
|---|---|---|
| M1 | The old `enabled()` of Move up (`actions.ts:131`) | `operations.test.ts:785` |
| M1b | The old `enabled()` of Move down (`actions.ts:149`) | **nothing** (R8) |
| M2a | Revalidation bypasses the lane | P19, `thumbnails.test.ts:220` |
| M2b | Only `thumbs.cache` stays in the lane | **nothing** (R3) |
| M3a | `overscanRows = 1000` | `PagesUi.test.tsx` |
| M3b | Eviction notifies no subscriber | `thumbnails.test.ts:100` |
| M3c | `syncFreshness` does nothing | **nothing** (R7) |
| M3d | `get()` bumps the LRU again | `thumbnails.test.ts` |
| M4a | `setDefaults` writes nothing (its `doc.transact` block removed) | `accessors.test.ts:1310`, and the N7 reorder test in `operations.test.ts` |
| M4b | The toast's Undo does nothing | P9, `operations.test.ts:884` |
| M5a, M5b | D5 removed from `createNotebook`, each branch | `src/app/library/operations.test.ts` |
| M6a | Only the first waiting page is invalidated | P22, `templates.test.ts:408` |
| M6b | No `close()` at refcount 0 | `templates.test.ts` |
| M6c | The retry timer invalidates no holder (`background.ts:140-141`) | **nothing** (R8) |
| M7a | `boot.ts` imports `./index` | `boot.test.ts:21` |
| M7b | `boot.ts` gets a side-effect `import './thumbnails';` | **nothing** (R8) |
| M7c, M7d | The eslint boot entry: deep path, and import from another feature | `scripts/eslint-plugin-nen/index.test.ts` |

### CI (ticket 116)

- **Run:** ticket 116, `timeout 2700 npm run ci` through `ci-slot.sh` (port 5884), at `5600e53`, which is `bd92096` plus the coordinator's `playwright.config.ts` change. It ran in slot 1 from 11:05:56 to about 11:37:03 UTC.
- **Log:** `~/.local/state/NotEnoughNotes/ci-logs/b4-pages-20261208-093707.log` on the server.
- **Result: ALL STAGES PASSED** in 1,866.8 s.

  | Stage | Result | Time |
  |---|---|---|
  | 1. format:check | PASS | 17.7 s |
  | 2. lint | PASS | 122.4 s |
  | 3. typecheck, 4 projects | PASS | 77.6 s |
  | 4. tokens:check | PASS, 294 of 294 checks | 1.4 s |
  | 5. test:coverage | PASS: node 979 and jsdom 160 tests, none skipped; thresholds met | 298.5 s |
  | 6. build | PASS: `check:dist`, and `check:bundle` with initial JS 195.9 KB of 200 KB and the editor chunk 77.4 KB | 3.1 s |
  | 7. e2e, 8 projects | PASS: 365 passed, 33 skipped, none failed, no retries (22.3 min) | 1,340.9 s |
  | 8. check:deps | PASS | 2.9 s |
  | 9. audit | PASS | 2.4 s |

- **`e2e/b4-pages.spec.ts`:** all 4 tests passed on webkit-landscape, webkit-portrait and chromium-landscape. The `@layout` test also passed on webkit-pro13, webkit-1024, webkit-split and webkit-slim.
- **Classification:** there is no failure to classify, so I ran no flake re-run. The known flakes all passed on webkit-landscape, webkit-portrait and chromium-landscape: `shell.spec.ts:29`, `library-core.spec.ts:30` and `:348`, `pwa-shell.spec.ts:424`, and `editor-core.spec.ts:7`, which is not B4's.
- **What a green run does not show:** it does not contradict R1–R9. The E2E steps near them check no grid card after a switch (R1), include no manual scroll after a jump (R5), and move down the current page (R8). `check:bundle` measures the 200 KB budget, not ruling 7's cap (R2).

### Findings

#### R1. [major] The navigator goes blank after a switch between the drawer and the grid (new, ruling 3)

- **Where:**
  - `scrollTop` is React state ([PageNavigator.tsx:252](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L252)). Only `onScroll` ([685-687](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L685-L687)) and `focusPageIndex` ([312-326](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L312-L326)) update it.
  - The drawer and the grid Sheet each render their own scroll body. The effect that runs on a switch ([328-344](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L328-L344)) reads only the new body's height.
- **What is wrong:** the new body starts at scroll 0, but the window ([300-305](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L300-L305)) and the top padding ([695](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L695)) still use the old body's offset. So the visible part of the list is padding.
  - Probe QD (real Chromium, 100 pages): after the drawer is scrolled to the end, expanding shows a grid with 0 cards and 11,200 px of top padding, until the user scrolls. After the grid is scrolled to 1,200 px, collapsing shows a blank drawer (488 px of top padding over a 461 px viewport).
  - It starts early. The grid at 1180×820 is blank once the drawer was scrolled past about 1,120 px, which is about 9 pages.
  - The fixer's own shots are blank grids: `.shots/B4/chromium-landscape-grid-manager-light.png` and `.shots/B4/webkit-portrait-grid-manager-light.png`.
  - A width-class change that swaps the drawer for the Sheet should behave the same way (same state; not probed).
  - E2E P3 ([b4-pages.spec.ts:143-184](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/e2e/b4-pages.spec.ts#L143-L184)) opens the grid right after scrolling to page 100, but it checks no card in the grid.
- **Fix:**
  - Keep the reading position across a switch. Note the first visible page before the switch, and once the new body is mounted, call `focusPageIndex` for it. At the least, call `setScrollTop(el.scrollTop)` in the effect at 328–344.
  - E2E: expand from a scrolled drawer and collapse from a scrolled grid. After each, assert that cards lie inside the scroll body's visible rectangle and that the expected page is among them.

#### R2. [major] Initial JS is +3,812 B gz over the merge base; the cap is +3,072 B (ruling 7)

- **Measured** (`npm run build`, gzip of the initial chunks):
  - **Merge base `03c5e8f`:** 196,743 B in total: index 175,453, library 17,832, history 2,081, trash 929 and runtime 448. Editor chunk: 66,688 B.
  - **Head `bd92096`:** 200,555 B in total: index 179,200, library 17,443, history 2,085, trash 922, a new initial `paper` chunk of 457, and runtime 448. Editor chunks: 79,303 B (engine 26,312, editor 24,534, ink 18,324, thumbnails 4,398, procedural 3,285 and extension 2,450).
  - `check:bundle` reports 195.9 KB, so the 200 KB budget passes.
  - **The delta is +3,812 B, 740 B over the cap.** The note's own figures are not like for like (R4).
- **Where the bytes are** (sourcemap attribution, approximate gzip):
  - **Strings:** `src/ui/strings/en.ts` +1,066, mostly editor-only B4 keys.
  - **Boot code:** `src/features/templates/boot.ts` 940, of which `BOOT_PROCEDURAL_TEMPLATES` (lines 55–112) is a large part, and `src/features/templates/runtime.ts` 463.
  - **Device keys:** `src/app/services/device/keys.ts` +346.
  - **`src/app/editor/pages/index.tsx`, about 230:** [compose.ts:35](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/compose.ts#L35) imports `LibraryCoverThumbnailFill` from `./editor/pages`, which pulls the module's other lazy fills into the entry.
  - **`Switch` (about 269) and `Badge`:** they stay in the entry through the `@/ui/primitives` barrel, although B4 now imports them directly (`PageNavigator.tsx:35`, `PaperTemplateSheet.tsx:7`). This is P1's barrel retention.
  - **Smaller items (raw sizes):** `notebook.ts` +530 (`setDefaults`), `compose.ts` +397, and Lucide `arrow-up`/`arrow-down` +279.
- **Fix:** about 750 B must go.
  - Move `LibraryCoverThumbnailFill` into a library-side module (for example under `src/app/library/`), so that `compose.ts` no longer imports `src/app/editor/pages`. That saves about 150–230 B.
  - Make `BOOT_PROCEDURAL_TEMPLATES` a compact data table, and keep in `runtime.ts` only what the library needs.
  - Ask the coordinator either to move the editor-only `en.ts` keys before P1 lands, or for a ruling on the barrel bytes.
  - Record like-for-like base, head and editor numbers in the note (R4).

#### R3. [major] The `thumbnails` lane does not bound thumbnail work, and fallback draws can run during contact (ruling 2)

- **Where:** `runInThumbLane` ([thumbnails.ts:316-345](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L316-L345)) enqueues a lane task whose `run()` calls `Promise.resolve().then(fn)` and returns `false` (done) at once.
  - The scheduler's frame loop ([scheduler/index.ts:441-489](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/lib/scheduler/index.ts#L441-L489)) dequeues tasks while the 8 ms budget lasts ([line 18](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/lib/scheduler/index.ts#L18)). Each `run()` returns within microseconds, so one frame takes every queued thumbnail task.
  - The real work then runs in the microtask checkpoint after the frame, with no bound.
  - Anything after an `await` inside a step continues later, whether or not the pen is down. That covers the IndexedDB read, and in `renderFallback` ([470-580](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L470-L580)) the `await import('@/engine')`, the custom decode and `convertToBlob`.
- **Evidence:** Vitest with the real clock, Node on a loaded server, fallback path, 12 pages × 300 strokes × 80 samples. Canvas calls go to a recording context, so the milliseconds are indicative only; what matters is the shape.

  | Frame | Lane tasks dequeued in that frame | Longest synchronous block after it |
  |---|---|---|
  | 1 | 12 × `thumbs.cache` | 37 ms |
  | 2 | 12 × `thumbs.open` | 4.7 ms |
  | 4 | 12 × `thumbs.hash` | 15.2 ms |
  | 5 | 12 × `thumbs.render` | **884 ms** |
  | 6 | 12 × `thumbs.store` | 6.5 ms |

  - Frame 3 dequeued no thumbnail task. The scheduler's own `onFrame` took under 1 ms in every frame, so it saw none of this work.
  - **Contact:** with 4 pages, I started contact just after the render tasks were dequeued. That gave 0 draw calls before contact and **1,296 during contact**. No new lane task started during contact, so only work already dequeued escapes the pause.
  - **P20 in the same probe:** a cold open of a 200-stroke page took 24 ms and its hash 6.2 ms.
- **Scope:**
  - Production passes `createWorker` ([compose.ts:148](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/compose.ts#L148), [installs.ts:33](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/editor/installs.ts#L33)), so most renders happen in the worker.
  - The fallback renders PDF pages, browsers without `OffscreenCanvas`, and pages whose worker failed 3 times ([thumbnails.ts:729-747](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L729-L747)).
  - The cache, open and hash bursts happen on the worker path too. Each card that virtual scrolling mounts runs every step (R13).
- **Tests:**
  - P19 ([thumbnails.test.ts:220](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.test.ts#L220)) checks only that no step starts during contact. It runs on the fake clock, where `timeRemaining()` never falls.
  - M2b (only `thumbs.cache` in the lane) survives.
  - The P20 test ([thumbnails.test.ts:693-725](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.test.ts#L693-L725)) asserts only `>= 0` and does not measure the fallback render its title names.
  - The note's P20 numbers (a cold open of 12.92 ms and a hash of 0.89 ms) come from that test. The fallback render cost, which the ruling also asks for, is missing.
- **Fix:**
  - Let each lane task do its synchronous step inside `run()` and return.
  - Do the I/O between tasks (the IndexedDB read, the doc load, the decode and `convertToBlob`). When it resolves, enqueue the next step as a new lane task.
  - Draw a fallback page synchronously inside one task, after its inputs are ready.
  - Test with `systemClock` that one frame runs no more than the budget plus one task, and that contact during an awaited decode defers the draw. Add the fallback render cost to the note.

#### R4. [minor] The new fix-round section of `docs/notes/B4.md` understates initial JS and repeats claims that the re-check disproves ("Done means"; rulings 2, 7, 8 and 10)

- **Where:** "Fix round (2026-12-08)" ([B4.md:91-166](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/docs/notes/B4.md#L91-L166)), added by `d99a1b6` after ticket 116. It gives a commit and a test for each ruling, the CI result, the shot list, the drag auto-scroll follow-up and the corrected claims.
- **What is wrong:**
  - **Bundle** ([B4.md:110-126](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/docs/notes/B4.md#L110-L126)):
    - Each "Initial JS total" adds only the `index`, `library` and `paper` chunks. It leaves out `history`, `trash` and the runtime chunk, which `check:bundle` counts as initial (the static closure of `index.html` and the library entry, at zlib level 9).
    - For the same build, the note gives 196,634 B. `check:bundle` in ticket 116 reports 195.9 KB, in units of 1,024 B, so about 200,600 B. With its rule I measured 200,555 B.
    - The pre-B5 "+2,639 B, under the +3.0 KB cap" compares such a partial sum (195,543 B) with my review's base total of 192,904 B, which includes `history` and `trash`. Correction 3 ([B4.md:165](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/docs/notes/B4.md#L165)) repeats the figure.
    - For the actual head the note gives no merge-base total and no delta. Like for like, the head is +3,812 B over `03c5e8f` (R2).
    - The editor figure, 24,435 B, is the single `editor-*.js` file. `check:bundle` reports the editor closure: 77.4 KB. With its rule I measured 66,688 B at the base and 79,303 B at the head.
  - **P20** ([B4.md:128-133](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/docs/notes/B4.md#L128-L133)): the fallback render cost that ruling 2 asks for is missing. The line "runs 1 page per `thumbnails` lane task (never during E4 contact)" is what probes Q5 and Q6 disprove (R3). Correction 1 ([B4.md:163](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/docs/notes/B4.md#L163)) says the same.
  - **Rulings 9 and 10** ([B4.md:107-108](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/docs/notes/B4.md#L107-L108)): they list minor 8 and nits 26 and 30 as fixed. Minor 8 is not fixed in the app (R5), and nits 26 and 30 are only partly done (R11, R16). Ruling 10 asks for each nit left undone to go in the note with its reason.
  - **Ruling 8** ([B4.md:106](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/docs/notes/B4.md#L106)): the row gives the line references, but not the reason for the placement that the ruling asks for (the block needs `services.*` that are built later).
  - **Shots** ([B4.md:143](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/docs/notes/B4.md#L143)): the grid-manager shots listed as inspected are the blank grids of R1.
- **Fix:**
  - Measure base and head with the same rule (`check:bundle`'s, or every initial chunk at zlib level 9). Give the delta against the cap, and the editor closure at base and head.
  - Add the fallback render cost.
  - Correct the lane claim, minor 8, and nits 26 and 30. Add the ruling 8 reason, and mark R1 against the grid shots.
  - Or fix R1–R3 and R5 first, then write the section as it then stands.

#### R5. [minor] The Back pill still stays after manual scrolling (minor 8)

- **Where:**
  - The clear logic runs in `ctx.pages.subscribe` ([extension.ts:135-152](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/extension.ts#L135-L152)).
  - In the engine that is `pagesChanged` ([engine.ts:318](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/engine/core/engine.ts#L318)), which fires only from `refreshLayout` ([engine.ts:652](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/engine/core/engine.ts#L652)).
  - Scrolling changes the current page through the camera, which emits `cameraChanged` and `'page'` ([engine.ts:787-788](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/engine/core/engine.ts#L787-L788)) but not `pagesChanged`.
- **What is wrong:**
  - Probe QA (real Chromium): the bookmark jump shows "5 of 6" with Back. After a manual scroll to "3 of 6", Back is still shown.
  - The unit test ([operations.test.ts:999-1016](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.test.ts#L999-L1016)) passes only because its fake `scrollToPage` calls the `pages.subscribe` listeners ([132-136](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.test.ts#L132-L136)). The engine does not do that.
- **Fix:**
  - Run the clear logic on the engine's `'page'` event, the one `PageIndicatorPill` already uses ([PageIndicatorPill.tsx:32-36](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageIndicatorPill.tsx#L32-L36)).
  - Make the fake emit only what the engine emits.
  - Add an E2E step: jump, scroll by hand, and check that Back is gone.

#### R6. [minor] A fixed row height makes the virtualised list jump at each row boundary (ruling 3)

- **Where:** `rowHeight` is a constant, 280 px in the grid and 244 px in the drawer ([PageNavigator.tsx:296](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L296)). It drives the window, both paddings ([695-696](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L695-L696)) and `focusPageIndex`. The real row pitch at 1180×820 is 229–230 px in the grid and 252–253 px in the drawer.
- **What is wrong** (probe QB, 60 pages): each time the window moves by a row, the padding changes by `rowHeight` while one real row leaves the list.
  - A 20 px scroll across a boundary moves the cards −28 px in the drawer, an 8 px jump.
  - In the grid it moves them +31 px, a 51 px jump backwards, against the direction of the scroll.
  - The list's total height changes while scrolling (the drawer's `scrollHeight` went from 12,498 to 12,440 to 12,515 px in probe QD), so the scrollbar thumb jumps too.
  - `focusPageIndex` misplaces its target by the same error for each row.
- **Fix:**
  - Measure the row pitch (a `ResizeObserver` on the first rendered row, or the card's height plus the gap), and use it for the window, the paddings and `focusPageIndex`.
  - Or give the cards a fixed CSS height that equals the constant at every width class.
  - Test that a 1 px scroll across a boundary moves the cards by 1 px.

#### R7. [minor] The P3 and P4 tests do not test what ruling 3 and minor 15 ask

- **Where:** the E2E test "P3 & P4" ([b4-pages.spec.ts:143-184](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/e2e/b4-pages.spec.ts#L143-L184)) and the freshness code ([extension.ts:88-131](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/extension.ts#L88-L131)).
- **What is wrong:**
  - P3 checks only that fewer than 35 cards are mounted at the top and at the bottom. It does not scroll through the grid, look for blank cards once settled, bound the live object URLs, or check the grid's content (R1 passes it).
  - There is no P4 step, despite the title. No mounted thumbnail is checked after a template change or a stroke.
  - No unit test covers freshness: making `syncFreshness` a no-op (M3c) fails nothing.
  - The refresh works in the real app (probe QC: 761 ms after a template change). A stroke synced from another device while the navigator is open is unverified.
- **Fix:**
  - **P3:** scroll the grid from top to bottom in steps. At each step, assert that every card in the viewport shows a loaded `<img>`. Then count the live blob URLs (wrap `URL.createObjectURL` and `URL.revokeObjectURL`) and bound them.
  - **P4:** with the navigator open, change the template, then add a stroke. Assert that the card's image URL changes within about 2 s each time.
  - **Unit:** `syncFreshness` invalidates a page whose fingerprint changed, and a page whose doc emits an update.

#### R8. [minor] Three fixed defects can come back without a failing test (rulings 1, 6 and 7)

Each item is a one-line mutation that I made, tested with the related tests, and restored.

- **Move down from another page's menu (ruling 1):**
  - Restoring the old `enabled()` of `page.moveDown` ([actions.ts:149](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/actions.ts#L149)) fails nothing (M1b).
  - The E2E Move down step ([b4-pages.spec.ts:59-63](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/e2e/b4-pages.spec.ts#L59-L63)) uses page 1, which is the current page, so the old code passes it.
  - Add a test that moves another page down while the last page is current.
- **The retry timer (ruling 6):**
  - A timer callback that invalidates no holder ([background.ts:140-141](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/background.ts#L140-L141)) fails nothing (M6c).
  - Add a test: a decode fails, the blob arrives, the fake clock advances 1 s, and the waiting pages are invalidated and drawn.
- **The boot source scan (ruling 7):**
  - A side-effect `import './thumbnails';` in `boot.ts` fails nothing (M7b).
  - The regex in both scans ([templates/boot.test.ts:12](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/boot.test.ts#L12) and [editor/pages/boot.test.ts:6](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/editor/pages/boot.test.ts#L6)) requires `from`. It skips side-effect imports and `export … from`, and its lazy `[\s\S]*?` runs on to the next import's specifier.
  - Match each statement form on its own, without crossing a `;` or a quote: `^\s*import\s+['"]([^'"]+)['"]`, plus `^\s*(?:import|export)\s+(?!type\b)[^;'"]*?\bfrom\s+['"]([^'"]+)['"]`. Or use the TypeScript parser.

#### R9. [minor] A fallback cover can be drawn with the plain background and cached that way

- **Where:**
  - `renderFallback` asks the registry for the background: `deps.backgrounds.current('template')` ([thumbnails.ts:500](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L500)).
  - On the library screen, `deps.backgrounds` is the shared registry from `bootTemplates` ([boot.ts:173-187](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/boot.ts#L173-L187), [compose.ts:137](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/compose.ts#L137)).
  - The `'template'` factory registers only in `installTemplatesEditor`, when the editor loads.
- **What is wrong:**
  - Until a notebook has been opened in the session, a fallback cover is drawn with B1b's plain background, without its template.
  - It is stored under a `contentKey` ([thumbnails.ts:126-178](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L126-L178)) that does not change when the factory registers. So the cover stays wrong until the page's content changes.
  - This affects browsers without `OffscreenCanvas` and pages whose worker failed 3 times. I found it by reading; I did not reproduce it in a browser.
- **Fix:** draw the template in `renderFallback` with the templates' own code, as the worker does (`procedural.ts` and the custom decode), not through the registry. Or skip caching while the registry has no `'template'` factory.

#### R10–R17. [nit]

- **R10. The toast's Undo can throw.** The "New page default" Undo calls `nb.setDefaults(prevDefaults, 'local')` without a guard ([operations.ts:487-489](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/operations.ts#L487-L489)). `setDefaults` throws when the notebook is read-only ([notebook.ts:766](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/model/notebook.ts#L766)). A toast that outlives the editor could also write to a released notebook (unverified). Check `isWritable`, catch the error, and drop the action when the notebook closes.
- **R11. Casts in region B4 of `installs.ts` (nit 26).** `onNotifyError` uses `as unknown as` and `onToast` uses `as` ([installs.ts:35-39](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/editor/installs.ts#L35-L39)), so a wrong key would compile. Type the runtime's toast callbacks with `showToast`'s parameter type in `runtime.ts`.
- **R12. A separator outside `t()`.** A bookmarked card's caption joins the number and the label with a hard-coded `·` ([PageNavigator.tsx:861](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L861)). Use a string key with parameters.
- **R13. Every card mount re-runs the whole pipeline.** `requestPage` always calls `revalidatePage` ([thumbnails.ts:816-826](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L816-L826)), which reads IndexedDB, opens the page doc and hashes it even when the memory entry is fresh. Virtual scrolling mounts cards all the time, so a scroll through 100 pages opens and hashes 100 docs (in bursts, see R3). Skip the work when the entry is not stale and no invalidation came since, for example with a generation counter per page.
- **R14. Guessed asset metadata.** When the template record lacks them, `createNotebook` registers the custom asset as `image/png` with `bytes: 0` ([library/operations.ts:78-82](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/library/operations.ts#L78-L82)). Read both from the stored blob.
- **R15. A fallback render with a pending background is dropped.** `renderFallback` passes `invalidate: () => undefined` ([thumbnails.ts:503](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L503)) and returns `null` when the background was pending ([543-544](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L543-L544)). `revalidatePage` then returns ([762](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L762)) without another attempt, so the card waits for an unrelated invalidation. Re-run the page when the background invalidates.
- **R16. No line clamp in the fallback (nit 30).** The worker clamps template lines to one device pixel ([worker.ts:201](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/worker.ts#L201)). The `'template'` background, which the fallback uses (and the editor at low zoom), does not ([background.ts:223](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/background.ts#L223)). Pass the same minimum width there.
- **R17. At `wide` the LRU is smaller than ruling 3 asks.** The grid has 5 columns at `wide`, which starts at 1366 px ([PageNavigator.tsx:287-289](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L287-L289)). The window spans the visible rows plus 5 ([300-305](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L300-L305)). With a list taller than 280 px, as on a 13-inch iPad in landscape, that is at least 7 rows × 5 = 35 cards. Twice that is 70, but the LRU holds 64 ([thumbnails.ts:35](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L35)). Use the larger of 64 and twice the window.

**Counts:** 0 blockers, 3 majors (R1–R3), 6 minors (R4–R9), 8 nits (R10–R17). Ticket 116 adds none.

### Minors 8–18 and nits 20–35 of the review

- **Minors:**
  - **8:** not fixed in the app (R5).
  - **9:** done. The duplicate releases its history handles and re-reads the list after each `await` (`operations.ts:243-325`).
  - **10:** done (`operations.ts:694-711`).
  - **11:** done. Text content is cloned, or the duplicate fails with `pages.duplicateFailed` (`operations.ts:128-146`).
  - **12:** done (`procedural.ts:495-496`), tested in `templates.test.ts:513`.
  - **13:** done (`PaperTemplateSheet.tsx:288-299`, `:689-700`).
  - **14:** done (`PageNavigator.tsx:123-124`).
  - **15:** partly done (R7). Done: geometry from 320 to 1366 pt, 200 % text, Outlines with a fake source (`PagesUi.test.tsx:230-267`), the order after moves, and GC with the notebook closed (`operations.test.ts:1019`). P3 and P4 are weak.
  - **16:** done (`custom.ts:182-197`).
  - **17:** done through ruling 2 (`thumbnails.test.ts:410`).
  - **18:** done (`PageNavigator.tsx:147-151`, `:743-790`).
- **Nits:**
  - **20:** done (`PageNavigator.tsx:523`, `:536`).
  - **21:** done (`actions.ts:227`; `operations.ts:369-377`, `:414`).
  - **22:** done (`operations.ts:715-727`; `operations.test.ts:925`).
  - **23:** done (`operations.ts:257-276`; test `:934`).
  - **24:** done (`operations.ts:651-662`; test `:954`).
  - **25:** done; the pattern is only in `worker.ts:21` now.
  - **26:** done, but with casts (R11).
  - **27:** done (`custom.ts:86`, `:231`; `operations.test.ts:976`).
  - **28:** done (`LibraryCoverThumbnail.tsx:61-62`).
  - **29:** done (`keys.ts:153-210`).
  - **30:** partly done: the worker clamps, the fallback does not (R16).
  - **31:** done (`boot.test.ts:42`).
  - **32:** done. 18 PNGs are in `.shots/B4/`.
  - **33:** ratified by the fix spec.
  - **34:** done; deleting a template shows a toast with Undo (`PaperTemplateSheet.tsx:571-590`).
  - **35:** done (`PaperTemplateSheet.tsx:234-252`). It uses the shared destructive `Dialog`: `role="alertdialog"`, with focus on Cancel.

### Checked and fine

- **Ruling 3, apart from R1 and R6:** each card has `aria-setsize` and `aria-posinset` (`PageNavigator.tsx:131-132`). The arrow keys, Home and End mount their target first ([705-711](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L705-L711)), and the current card gets focus on open. `get()` is read-only. Eviction notifies the page's subscribers (`thumbnails.ts:280-294`). `pagesVersion` includes template, size and PDF ([268-275](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L268-L275)). In probe QB no blank area appeared while scrolling within one mode.
- **Ruling 2, apart from the lane:**
  - The hash is one length-prefixed buffer (`thumbnails.ts:126-178`).
  - A worker timeout frees the page and restarts the worker with capped backoff, and a request that arrives during flight re-runs with the newest entry. Both are tested (`thumbnails.test.ts:410`).
  - A render drawn while a custom decode was pending is never cached.
- **Ruling 4:** `setDefaults` merges, validates, refuses when read-only, passes the origin through, and notifies observers once (`accessors.test.ts:1310`). `prefs.defaults` is never written.
- **Ruling 7:**
  - `boot.ts` imports no editor-side module, and the thumbnail service is created on the first request (`boot.ts:172-188`).
  - The eslint rule accepts `@/features/<x>/boot` only from `src/app/**`, and its tests cover the cases the ruling names.
  - `src/features/README.md:7` documents the entry.
- **Ruling 8:** blob GC runs after the first render, then `scheduler.quiet()`, then recovery and `reconcilePurges` ([createAppServices.ts:363-410](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/app/services/createAppServices.ts#L363-L410)). `bootTemplates` registers the `blobPins` provider synchronously in compose, before any of that.
- **`5856129`:** it touches only B4 files and `src/model/accessors.test.ts`. It adapts the shrink warning to integration's `Dialog` API and adds the cast in R11.
- **Shots:** all those the fix spec lists are in `.shots/B4/` for both projects: the navigator in portrait, landscape and at 375 pt, light and dark; the paper and template sheet; the pill with Back. The grid-manager shots show R1.
- **Scope:** no file outside B4's paths and the named exceptions. No change to `package.json` or the lockfile.

### Outside the fix round (not counted)

At 1180×820 the grid Sheet's list area is only 327 px tall, because the zoom strip and the tabs take the rest. That leaves about 1.4 rows of cards. Consider `flex: 1` for the list, or hiding the zoom strip in grid mode.

### Unverified

- **Pencil and display:** real-iPad Apple Pencil feel and 120 Hz ProMotion frame pacing, always.
- **Lane timings on a real device:** the lane bursts in R3 under JavaScriptCore, and whether they drop frames while writing. My numbers come from Node on a loaded server, with a recording canvas.
- **R1 on rotation:** the blank list after a width-class change that swaps the drawer for the Sheet (same cause; not probed).
- **Remote freshness:** a mounted card's refresh after a stroke synced from another device.
- **Carried from the review:** iPad Safari drag reorder, Safari's `OffscreenCanvas` worker, memory with 100 pages, and WebKit's JPEG fill.
- **The R2 split:** how much moving `LibraryCoverThumbnailFill` and trimming `boot.ts` actually save depends on Rollup's chunking.

## Re-check 2 (2026-12-08)

RE-CHECK 2 VERDICT: PASS

- **Commit re-checked:** `e54dae2` on `Kav-1n/b4-pages`, with code at `e5ef1e7`. The fix round is `4d81d20` (merge of train 2 trial `85f045e`), `6112af3` (ruling 2), `11d0be3` (rulings 3 and 9), `b11d181` (rulings 1, 6, 10, 11, 12), `e9f6f4e` (rulings 5, 7, 8, nits), `3cb222e` (E2E), `52cb9d4`, `e5ef1e7` and the note commit `e54dae2`. Against `4d81d20` it is 28 files, +2,422/−648.
- **Re-checker:** claude-opus-5-5 on Antigravity. The fixer is gemini-4-neon. Spec: `docs/task-specs/reviews/B4-fix2.md` as of `d700294`.
- **Method:** I read every fix commit. I ran mutations for rulings 1, 3 and 10 and five Playwright probes in a scratch worktree (`/tmp/nen-b4r2/mut`, detached at `e54dae2`); `git status --short` was empty after each mutation. I built train 2 `a8536a2` in a second scratch worktree for the bundle. I ran no full CI (owner's CPU rules).
- **Counts:** 0 blockers, 0 majors, 5 minors (C1–C5), 3 nits (N1–N3). The code meets every ruling and the merge-first step, except ruling 1's focus clause (C4). Ruling 3's tests and ruling 4's note corrections are incomplete (C2, C3). Nothing left is a major, so it all goes to `KNOWN_ISSUES.md` (list at the end).
- **The cap:** initial JS is **+2,385 B gz** over `a8536a2`, which is **337 B over the +2,048 B cap**. All four levers of ruling 2 are applied, so the overrun is the coordinator's decision and not a finding by itself. The note's "+1.8 KB, under the cap" is wrong (C3).

### Rulings

| # | Status | Evidence | Covering test |
|---|---|---|---|
| 1 | Met. The focus clause is not (C4). | Mode tracking [PageNavigator.tsx:346-365](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L346-L365); the swap takes `scrollTop` from the new element [:385-413](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L385-L413); it re-anchors once the pitch is measured [:445-458](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L445-L458). | E2E `:195` (drawer at the end, then expand; grid at 1,200 px, then collapse) and `:346` (1180×820 to 375×812). The mutation is caught by both. Probe A. |
| 2 | Levers met, cap missed by 337 B, note wrong (C3). | 1: `en.ts` keeps 4 B4 keys, all used on the library side; 61 moved to `editor.ts`. 2: `arrow-up`/`arrow-down` are in `editorIcons.ts`; `Icon.tsx` has no diff against `a8536a2`. 3: `compose.ts` imports the lazy `app/library/coverThumbnail.tsx`, not `app/editor/pages`. 4: `boot.ts` has data tables (L51-81); `runtime.ts` is 79 lines, the editor half is in `editorRuntime.ts`. | `check:bundle` passes its own budgets. Numbers below. |
| 3 | Code met. Tests (a) and (d) and the P20 numbers are missing (C2, C3). | `fn` runs inside the lane task's `run()` [thumbnails.ts:355-382](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L355-L382). The fallback is resumable [:516-806](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L516-L806), with I/O between tasks (L528-570) and yields at L696 and L748. Frame budget 8 ms (`scheduler/index.ts:18`). | (b) and (c): [thumbnails.test.ts:754](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.test.ts#L754) (0 draws during contact, all 5 steps in the lane). (a) is missing. (d): P20 [:717-752](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.test.ts#L717-L752) still asserts `openMs >= 0` and `sliceMs < 25`. |
| 4 | Partly met (C3). | Fix round 2 section of `docs/notes/B4.md`. The grid shots were retaken as `.shots/B4/*-grid-after-expand-*.png` (13:16) and show cards; the old grid-manager shots are still there (N3). | n/a |
| 5 | Met. | `ctx.engine.subscribe('page')` at `extension.ts:139`. | E2E `:126`: a hand scroll clears the Back pill. |
| 6 | Met. | Pitch from a ResizeObserver [PageNavigator.tsx:415-443](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L415-L443). | E2E `:461`. |
| 7 | Met. | n/a | E2E `:195` (P3) and `:387` (P4); `operations.test.ts:1136` (`syncFreshness`). |
| 8 | Met. | n/a | `operations.test.ts:1113` (#1), `templates.test.ts:564` (#2), the two-pattern checks in both `boot.test.ts` files (#3). |
| 9 | Met. | Procedural template drawn through `createCanvasPathSink`, `thumbnails.ts:667-670`. | `thumbnails.test.ts:884`. |
| 10 | Met. | Measured height [PageNavigator.tsx:467-476](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L467-L476); `computePopoverPosition` plus below, above or clamp [:1150-1176](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L1150-L1176). | E2E `:677` and `:686` on both projects. The mutation is caught at L620. Probe D. |
| 11 | Met when the rows line up (N2). | `.gridSheet` height and hidden zoom strip, `Pages.module.css:643-656`. | E2E `:677`. Probe E. |
| 12 | Works in the drawer and the grid. It does not stop after a cancelled drag (C1). | [PageNavigator.tsx:478-530](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L478-L530), body `onDragOver` L900-904. | E2E `:695` (grid, 60 pages, both projects). Probe F (drawer, 100 pages). |
| 13 | Met. | R10 `dismissActiveDefaultToast` in `extension.ts`; R12 `pages.bookmarkRowNamed` (`editor.ts:314`); R13 `thumbnails.ts:247,1078`; R14 `blobStore.has`/`get` (`app/library/operations.ts:80,92`); R15 `thumbnails.ts:600`; R16 L667-670; R17 `setMinEntries(max(64, 2× window))` at `PageNavigator.tsx:460-465`. | Unit tests in `operations.test.ts` and `thumbnails.test.ts`. |
| Merge first | Kept. | `import '@/ui/strings/registerEditor'` in `templates/operations.ts:17`, `thumbnails.ts:2` and `ui/index.ts:2`. Since `85f045e`, the only barrel changed is `src/features/templates/index.ts`. `src/ink/index.ts` is untouched. | Typecheck. |

### Bundle (ruling 2)

Rule: `scripts/check-bundle.ts` (the same file in base and head). It takes the static JS closure of `index.html` plus the library entry, gzip at zlib level 9, in bytes. I measured with `npm run build` and that rule, and checked it with `scripts/bundle-report.ts`.

| | `a8536a2` | `e54dae2` | Change |
|---|---|---|---|
| Initial JS, `npm run build` + `check-bundle.ts` rule | 192,561 B (188.0 KB) | 194,946 B (190.4 KB) | **+2,385 B** (cap +2,048 B: 337 B over) |
| Initial JS, `bundle-report.ts` (own build) | 192,566 B | 194,946 B | +2,380 B |
| `index.js` | 171,264 B | 173,555 B | +2,291 B |
| `paper.js` (new shared chunk) | n/a | 458 B | +458 B |
| `library.js` | 17,836 B | 17,469 B | −367 B |
| `trash.js` | not recorded | not recorded | +3 B |
| Editor chunk | 117,751 B | 137,186 B | +19,435 B |

- `history.js` (2,087 B) and `rolldown-runtime.js` (448 B) are unchanged.
- `check:bundle` at the head: initial 190.4 KB, editor 134.0 KB, precache 5.42 MB (236 files): PASS.
- Where the +2.4 KB comes from (bundle-report estimates, gz):
  - `features/templates/boot.ts` +0.73 KB;
  - bundler glue +0.39 KB;
  - `app/services/device/keys.ts` +0.26 KB;
  - `features/templates/runtime.ts` +0.23 KB;
  - `app/library/operations.ts` +0.21 KB;
  - `app/compose.ts` +0.15 KB;
  - `model/notebook.ts` +0.14 KB;
  - `ui/primitives/Badge.tsx` +0.14 KB (the navigator's use pulls it into the initial chunk);
  - `app/library/coverThumbnail.tsx` +0.11 KB;
  - the rest is under 0.1 KB each.
- The initial icon set is 61 icons in both.

### Mutations

| Mutation | Result |
|---|---|
| R1: the swap effect returns before it re-anchors (inserted before `PageNavigator.tsx:399`). | Caught. `:195` fails at L261 (the grid shows no cards) and `:346` fails at L381 (0 visible cards in the Sheet). |
| R10: the old rule `top = max(12, min(vh − 360, anchor.bottom + 4))`. | Caught. `:677` and `:686` fail at L620: "Clear page" and "Delete page" are below the viewport (bottom 902 px at 1180×820). |
| M3a: `runSyncInThumbLane` wraps `fn` in `Promise.resolve().then`, the exact R3 bug. | **Survives.** All 60 template tests pass. |
| M3b: the fallback never yields (`timeRemaining() <= 1` becomes `false`, 2 places). | **Survives.** |
| M3c: the render task moves to the `'visible'` lane. | Caught by `thumbnails.test.ts:754`. |

### Probes (100 pages, chromium-landscape, from a scratch spec)

| Probe | Result |
|---|---|
| A1: drawer scrolled to 40 %, then expand. | The drawer's first visible page was 39. The grid shows 12 cards from page 37, including 39. |
| A2: grid at 1,200 px, then collapse. | The grid's first visible page was 21. The drawer shows 4 cards from page 21. |
| A3: drawer at 60 %, then 1180×820 to 507×820. | The Sheet replaces the drawer and shows 4 cards from page 59, the same first page. Focus was on page 61's card; afterwards it is on a button outside the list (C4). |
| D: menu of the lowest card, list scrolled to the end. | Every menu item is inside the viewport: drawer and grid at 1180×820 (items 23–458 px and 366–801 px), drawer and grid at 820×1180, Sheet at 375×820 (366–801 px). |
| E: grid list height. | 1180×820: list 487 px, cards 217 px; 2 full rows when the rows line up, 1 full row of pages at the end of the list (the add card fills the last row). 820×1180: list 613 px, cards 252 px, 2 full rows. |
| F: drawer drag. | Holding page 2 at the bottom edge shows page 100 after 10.7 s. After `dragend` on the source card, which the window has unmounted, and a manual scroll to 0, the list is back at 1,787 px 1.5 s later (C1). |

### Commands and results

| Command | Result |
|---|---|
| `npm run typecheck` | All 4 projects pass. |
| ESLint `--max-warnings 0` on the 45 TS/TSX files changed since `a8536a2` | Exit 0. |
| Vitest `--maxWorkers=2` on `src/features/templates`, `src/app/editor/pages`, `src/ui/strings`, `src/app/library/{operations,extensions}.test.ts`, `src/app/services/device/device.test.ts`, `scripts/catalogue-guards.test.ts` | 13 files, 106 tests pass. |
| `npm run build && npm run check:bundle` | PASS (numbers above). |
| `npm run build:e2e`, then `e2e/b4-pages.spec.ts` on chromium-landscape, `--workers=2` | 10/10 pass (1.2 min). |
| The same on webkit-portrait under `nice -n 10` | 9/10. `:780` failed once at L816 (axe color-contrast in the dark step), then passed 2/2 with `--repeat-each=2` (C5). |
| R1 and R10 mutations, E2E on chromium-landscape | All 4 runs fail as expected (table above). |
| R3 mutations, Vitest on `src/features/templates` | M3a and M3b survive, M3c is caught. |
| Probe spec, chromium-landscape, `--workers=2` | 5/5 ran (31 s); results above. |

**Ticket 136.** The one failure is WebKit `e2e/library-core.spec.ts:399`, "[LIB-4] 30-day wall-clock expiry". At L415 the IndexedDB record count was still 1 when the 5 s poll ran out. Chromium passed the same test in that run, and the fixer reports it passed alone in 4.0 s. It is not one of the known flakes (`library-core.spec.ts:30` LIB-5 and `:348` LIB-3). B4 changes no trash or purge code and not that spec; its library changes are the cover thumbnail and the create flow. So it is a new WebKit timing flake, not caused by B4.

### Findings

**C1 (minor): drag auto-scroll does not stop after a cancelled drag.**
- **Where:** [PageNavigator.tsx:478-530](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L478-L530), `onDragEnd={stopDragAutoScroll}` at L970, `draggedPageId` cleared only on a drop (L980-981, L1005-1006).
- **What is wrong:**
  - The loop stops only on a drop in the list or on the card's `dragend`.
  - Once auto-scroll has moved the source card out of the window, React unmounts it, so its `dragend` never arrives. A drag that ends outside the list (over the footer, the canvas, or by Escape) leaves the loop running with the last pointer Y. If that Y was in an edge zone, the list keeps pulling to that end against manual scrolling until the navigator closes (probe F).
  - Otherwise the loop still reads layout every frame.
  - `draggedPageId` is never cleared on `dragend`, so a later drag of anything else onto a card (cards accept every `dragover`) would reorder the stale page. This is by reading only.
- **Fix:** stop on `dragleave` out of the body, on document-level `dragend`/`drop`, and when no `dragover` has come for about 150 ms. Clear `draggedPageId` in all of these. Add an E2E for a drag that ends outside the list.
- **Why minor:** it needs a cancelled drag after the source has scrolled away, it recovers when the navigator closes, no data is lost, and touch drag on iPadOS Safari is unverified.

**C2 (minor): two of ruling 3's four required tests are missing.**
- **Where:** [thumbnails.test.ts:717-752](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.test.ts#L717-L752) and L754-882.
- **What is wrong:** no test checks that one frame runs no more than the budget plus one task (a). P20 still asserts `openMs >= 0`, and it bounds only `buildThumbContentBuffer` at 25 ms (d). As a result M3a, the exact R3 bug, and M3b, a fallback that never yields, both pass every test. The code is right by reading.
- **Fix:** with `systemClock` and a fake frame source, record each lane task's duration and each frame's total. Assert each task is at most 8 ms and each frame is at most the budget plus one task, for every step and for the fallback. Then M3a and M3b fail.

**C3 (minor): the fix-round-2 note is inaccurate.**
- **Where:** `docs/notes/B4.md`, "Fix round 2", Ruling 4 corrections and the ruling bullets.
- **What is wrong:**
  - Ruling 2: the base is given as 188.6 KB; the same rule measures 188.0 KB (192,561 B). The claim "+1.8 KB, under the cap" is false (+2,385 B). The attribution the ruling asks for when the cap is still missed is absent.
  - Ruling 3: there are no P20 numbers (per-task maximum for each step, doc open on its own, fallback total per page).
  - Correction 5 gives a reason about where `PageIndicatorPill` sits; ruling 4 asked to correct ruling 8's reason (the block needs `services.*` that are built later).
  - Ruling 10 is labelled minor; it was a major.
- **Fix:** correct the numbers, add the attribution above and the P20 table, and fix correction 5 and the label.

**C4 (minor): focus after a swap does not go to the same page's card.**
- **Where:** [PageNavigator.tsx:346-365](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/ui/PageNavigator.tsx#L346-L365) and L407-411.
- **What is wrong:**
  - `wasFocusedInList` is sampled only when the scroll or row changes, so a card focused after the last scroll counts as "not in the list".
  - When it does count, focus goes to the first visible page (`anchorPage`), not the focused page.
  - In probe A3, focus on page 61's card ended on a button outside the list after the Sheet replaced the drawer.
- **Fix:** record the focused card's page id on `focusin`/`focusout` and restore focus to that card after the swap.

**C5 (minor): WebKit's dark-mode axe step in `b4-pages.spec.ts:780` is flaky.**
- **Where:** `e2e/b4-pages.spec.ts:813-816`.
- **What is wrong:** it failed 1 of 4 WebKit runs (ticket 136, my run, 2 reruns) with color-contrast on the active Pages segment and the drawer's Add page button. Both animate color, and `Button.module.css` keeps the color transition under reduced motion. The test switches the scheme and then calls `settleTransitions`, which can return before the transition starts.
- **Fix:** wait one or two animation frames after `setColorScheme` before settling, or wait until the computed colors equal the dark tokens.

**N1 (nit):** the fallback's last task draws every highlighter and DOM item without a yield ([thumbnails.ts:754-768](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b4-pages/src/features/templates/thumbnails.ts#L754-L768)). A page with many highlighter strokes can go past 8 ms in that task. It affects the fallback path only.

**N2 (nit):** at 1180×820 the grid list (487 px) fits two 217 px rows plus the gap with about 40 px to spare. Two full rows show only when the rows line up; at most scroll offsets one full row and two partial rows show. Probe E and the retaken shot show one full row of pages at the end of the list.

**N3 (nit):** the round-1 shots `chromium-landscape-grid-manager-light.png` (07:59) and `webkit-portrait-grid-manager-light.png` (08:00), which showed the blank list, are still in `.shots/B4/` next to the retaken `*-grid-after-expand-*` shots. Replace them, or say in the note which files are current.

### Follow-ups for `KNOWN_ISSUES.md`

1. C1: stop drag auto-scroll on `dragleave`, document `dragend`/`drop` and a `dragover` timeout; clear `draggedPageId`; add an E2E for a cancelled drag.
2. C2: add the frame-bound and per-task timing tests for the `thumbnails` lane so that M3a and M3b fail.
3. C3: correct the fix-round-2 note (ruling 2 numbers and attribution, P20 table, correction 5, ruling 10 label).
4. C4: restore focus to the focused page's card after a body swap.
5. C5: make the dark-mode axe step wait for the theme transition to start before settling.
6. N1: yield between highlighter and DOM item draws in the fallback.
7. N2: give the grid list more height at 1180×820, or snap scrolling to rows.
8. N3: replace the stale round-1 grid-manager shots.
9. Initial JS is 337 B over the +2,048 B cap with all four levers applied: coordinator decision.
10. New WebKit flake `library-core.spec.ts:399` ([LIB-4] 30-day expiry), not caused by B4.

### Unverified

- Real-iPad Apple Pencil feel and 120 Hz frame pacing, always.
- Lane task timings under JavaScriptCore on a device. My checks are by reading and in Node on a loaded server.
- Touch drag and drop on iPadOS Safari (rulings 12 and C1). All drag tests use synthetic events.
- Whether a real browser fires the card's `dragend` at all once React has unmounted the card. Probe F dispatches it on the detached node.
