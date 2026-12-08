VERDICT: FIX NEEDED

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
