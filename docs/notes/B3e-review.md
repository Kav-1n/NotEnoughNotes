VERDICT: FIX NEEDED

# B3e review: Elements (stickers), PRD INK-10

- **Reviewer:** Antigravity on Claude Opus 5.5. The builder was gemini-4-neon, so this is a different model family.
  Date: 2026-12-08.
- **Change reviewed:** `git diff 3e76e6a HEAD` and `git log 3e76e6a..HEAD` on `Kav-1n/b3e-elements` at `123c59c`.
  B3e's own commits are `5b95a32` (model), `72f5f58` (engine), `9062eef` (UI) and `123c59c` (E2E and note). The
  coordinator's `d9a8457`, which pre-created the empty `// region B3e` blocks (ruling E1), is the scope baseline.
- **Counts:** 0 blocker, 1 major, 7 minor, 6 nit.

The model layer is solid. The schema, caps, read paths, unknown-key and unknown-tool handling, LWW convergence and the
one-group undo all hold up under probes. The fix round should start with the stamp position (issue 1): on the main
toolbar route, a tap stamps under the floating toolbar, where the user cannot see it. Next come the read-only gaps, the
tape-only save, the tied-order reorder and the clipped card names.

## CI and light checks

`npm run ci` was not run on this branch, by coordinator ruling: the merge train's full CI is B3e's merge gate. I ran
the light checks myself at `123c59c`. The load average was about 20 to 30 on 8 cores. Logs are in `/tmp/nen-b3er/`
and are not committed.

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0, all 4 projects |
| `npm run lint` | exit 0, max-warnings 0 |
| `npm run build` | exit 0 |
| `npm run check:bundle` | PASS. Library entry 189.6 KB gz (limit 200), editor chunk 185.8 KB gz (limit 250), precache 6.06 MB. |
| `npm run check:dist` | PASS. 310 files, CSP verified. |
| `npm run build:e2e` | exit 0 |
| Playwright `e2e/b3e-elements.spec.ts`, `chromium-landscape`, `--workers=2` | 2 passed (14.9 s) |
| Same spec, `webkit-landscape`, under `nice -n 10` | 2 passed (44.3 s) |
| Targeted Vitest, `--maxWorkers=2`: `src/model/accessors.test.ts`, `src/engine/elements`, `src/app/editor/elements`, `src/ui/strings/strings.test.ts`, `src/app/editor/selection` | 12 files, 159/159 passed, 8.3 s. This includes the non-B3e selection tests, so the count differs from the author's 127. |
| Property test at 1,000 runs: `FC_RUNS=1000`, `src/engine/elements/elements.test.ts -t property` | 1 passed, 751 ms |
| Property test at 1,000 runs: `FC_RUNS=1000`, `src/model/accessors.test.ts -t "converges two lib peers"` | 1 passed, 1,693 ms |
| Coverage | Not run. At 21:11 both heavy-queue slots were busy (the train CI since 20:03, and fitnessAppAttempt) and two coverage runs were waiting (b7-pdf, c6a). The train CI measures coverage. |

## Probe table

The probes were temporary Vitest files and Playwright specs, each deleted after its run. `git status` was clean
afterwards.

| # | Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1a | Record shape (E1) | Create through `libraryOf`, then read the raw `Y.Map` | Keys `bounds, createdAt, name, order, strokes`. `strokes` is a `Y.Array<Uint8Array>`. `CURRENT_SCHEMA.lib` is unchanged. | Exactly those keys. `bounds` is a plain object and `createdAt` is `{ms, counter}`. `CURRENT_SCHEMA.lib = 1`. | OK |
| P1b | Outline origin, audio stripped | Save a dot and a line, then decode the strokes | Origin at the outline's top-left. No audio. | Dot bounds 2.04×2.04, line 186.38×2.04. Minimum x,y is 1.016 (the footprint radius). Audio is stripped. | OK |
| P1c | Name clamp keeps surrogate pairs | Create with `'😀'.repeat(80)` and with `'a' + '😀'.repeat(80)` | Clamp to 80 units without splitting a pair | The first stays whole. The second ends in a lone high surrogate (0xD83D), which a remote peer reads as U+FFFD, so the local and remote names differ. | DEFECT (issue 6) |
| P1d | Empty name | Whitespace-only name | Fallback name | "Element" | OK |
| P2 | Reads write nothing | `list()` and `get()` on a lib with no elements | No transaction | 0 transactions. The state vector and the update are unchanged. | OK |
| P3 | Caps and boundaries (E2) | 500 and 501 strokes; 256 KiB and 256 KiB+1; the 200th and 201st element; exactly 4 MiB and 4 MiB+1 | At the limit: created. Over it: `tooLarge` or `limitReached`, with no write. | As expected. The state vector is unchanged on every refusal. An empty stroke list throws a plain `RangeError`. | OK |
| P4 | Remote over-cap data (E2) | Apply a remote update with 300 elements (6.34 MB), one of them with 600 strokes | Listable, stampable and deletable. Local create refused. | `list()` takes 4 ms. A stamp writes all 600 strokes. Delete works. Local create is refused with no mutation. | OK |
| P5 | Id reuse | `create({ id: existing })` | No requirement (checked for E6) | It silently overwrites the name and strokes. Every other `create` in `library.ts` does the same (lines 810, 1096, 1372, 1463, 1634). | OK (precedent; matters for E6) |
| P6 | HLC observation (E1) | Run the author's test (`accessors.test.ts:1393-1412`) with only `meta.createdAt` observed | The test fails | The test still passes. A non-vacuous variant passes only when `'elements'` is in `observeDocHlcFields`. | Production code OK; test DEFECT (issue 8) |
| P7 | Unknown keys and tool codes (D3) | An unknown key on a record; an unknown tool code in 1 of 3 strokes | The key survives byte for byte; the record stays; the other strokes stamp | The key survives `update` and `move` as the same Yjs item. 2 of 3 strokes stamp. The record stays stored. | OK |
| P8 | Convergence | Concurrent rename on peer A and reorder on peer B | Both survive | Both survive | OK |
| P9 | Reorder with tied keys | Start with `W(a0) Y(a1) X(a1) Z(a2)`. Move Z earlier, then move W later. | One step each, ties broken by id | `orderBetween('a1','a1')` is `'a10V'`, so Z stays last and repeating does nothing. W jumps two places: the order becomes Y X W Z. | DEFECT (issue 4) |
| P10 | Stamp ids and placement (unit) | Stamp repeatedly, near an edge, and with an oversize element | Fresh ids, increasing HLC, clamped inside the page | Ids are unique. `createdAt` strictly increases. An edge stamp is clamped inside the page. An oversize element is clamped to (0,0). | OK |
| P11 | 4 MiB timing (E2) | Encode and decode `lib` holding 4 MiB, re-run | Under 1 s | Realistic shape (160 elements × 100 strokes × 256 B): encode 17.5–45.7 ms, decode 28–45 ms, `list()` 1.1–1.6 ms. Author's shape (16 × 256 KiB): encode 15.6–23.1 ms, decode 0.7–4.6 ms. The author recorded 14.71 / 4.25 ms on the few-item shape only. | OK |
| X1 | Lib read-only | Extension on a context where `isReadOnly('lib')` is true | `saveAsElement` and `stamp` report disabled | Both report enabled. `invoke('selection.saveAsElement')` returns false; the registry's `onError` receives `ReadOnlyDocError`, which the app only logs. No toast. Lib unchanged. The popover's rename throws `ReadOnlyDocError`, uncaught. | DEFECT (issue 2) |
| X2 | Page read-only, notebook writable | Target page doc read-only | `stamp` disabled, or feedback | `stamp` reports enabled. `invoke` returns true with 0 edits, 0 strokes and no feedback. | DEFECT (issue 2) |
| X3a | Stamp with no point (unit) | Page 612×792, overlay 612×430, zoom 1, camera `topPt` 500, 700 and 780 | Stamp at the visible centre | At 500: correct. At 700: the centre is on page 2 at y 123, but the stamp goes to page 1 at y 743–791. At 780: the same, and only 11 of its 48 pt are visible. | DEFECT (issue 1) |
| X3b | Stamp from the toolbar (E2E, `chromium-landscape`) | More options, Elements, tap the card; repeat at 15 scroll positions | Stamp at the visible viewport centre | Whenever the More button lies over a page (14 of 15 positions), the stamp lands at client x 1052–1136, y 34–58, around the More button (centre 1133, 46). `elementFromPoint` at the stamp's centre returns the toolbar's Focus mode button. | DEFECT (issue 1) |
| X3c | Stamp with no anchor (E2E; same path as the save toast's Rename) | Scroll until the viewport centre is on page 2 while the top is still on page 1 | Stamp at the visible centre | Centred at client y 398 at first. Then it sticks to page 1's bottom edge: client y 265, 135, then 5 (inside the toolbar band). | DEFECT (issue 1) |
| X4 | Tape-only lasso | Lasso only Study Tape, then "Add to Elements" | Action hidden or disabled | `saveAsElement` is enabled. `invoke` returns true and saves 0 elements, with no toast and no error. | DEFECT (issue 3) |
| X5 | Card names (E2E) | Default "Element 1" and a 79-unit name; Popover at 1180 px and Sheet at 320 px | Name readable, not clipped | The name box is 45 px wide in the Popover and 49 px in the Sheet. "Element 1" needs 76 px and shows as "Ele…". The 79-unit name needs 643 px. | DEFECT (issue 7) |
| X6 | Focus on open and close (E2E) | Open from More, then press Escape | Focus moves into the dialog and returns to the opener | Focus goes to Close on open and back to "More options" after Escape. | OK |

## Issues

### 1. Major: a tap does not stamp at the visible viewport centre, and the toolbar route hides the stamp under the toolbar

- **Files:**
  - `src/app/editor/elements/extension.ts:57-90` (`resolveStampTarget`), and `:188`
    (`openElementsPopover({ anchorPoint: actionCtx.point ?? null })`).
  - `src/app/editor/elements/ElementsPopover.tsx:221-233` (`handleStamp`; line 229 passes
    `point: point ?? ui.anchorPoint ?? undefined`).
- **What is wrong:** spec item 5 says a tap stamps "at `ctx.point` when opened from `menu.context`, else at the visible
  viewport centre". The code gets both halves wrong.
  - **(a) Toolbar route.** The toolbar always passes a point. `EditorScreen.tsx:210-211` builds `point` from the anchor
    rect, and the More menu passes the More button's rect (`src/ui/toolbar/MoreMenu.tsx:24-26` and `:94`).
    `elements.open` stores that point as `anchorPoint`, so every card tap stamps at `pageAt(More button centre)`: the
    top-right corner of the screen, under the floating toolbar.
  - **(b) No point.** The save toast's Rename (`extension.ts:231-236`) opens the popover without an anchor. The fallback
    then uses `ctx.pages.currentId()` and `camera.state().topPt`. Both describe the page at the viewport's **top**
    edge: `current()` uses `layout.indexAtY(view.y)` (`src/engine/core/engine.ts:174-179`), and
    `topPt = view.y - page.rect.y` (`:186-196`). Once the viewport centre is on the next page, the stamp is clamped to
    the bottom edge of the page above. It can end up off-screen.
- **Evidence:**
  - **Toolbar route (X3b).** E2E probe on `chromium-landscape` (1180×820, zoom 1.8, a 3-page notebook). I opened More
    options, then Elements, and tapped the card at 15 scroll positions, about 71 pt apart.
    - At 14 of the 15 positions, the More button lay over a page, and the stamp landed at client x 1052–1136,
      y 34–58. `document.elementFromPoint` at its centre returned the toolbar's Focus mode button.
    - In the screenshot, the stamped stroke cannot be seen. Only the rotate handle above the toolbar pill and the lower
      resize handles below it show.
    - This is the route the author's E2E uses (`e2e/b3e-elements.spec.ts:39-43` and `:141-142`). It passes because it
      counts strokes and never checks where they land.
  - **No anchor (X3c).** Same probe. The stamp stays centred at client y 398 while the viewport's top and centre are
    both on page 1.
    - Once the centre moves onto page 2 (viewport top at world 709, 780 and 850 pt), the stamp sticks to page 1's
      bottom edge, at client y 265, then 135, then 5. At 5 it is inside the toolbar band.
    - It is centred again only when the viewport top reaches page 2.
  - **Unit probe (X3a).** On a 612×792 page with a 430 pt viewport and the camera at `topPt` 780, the stamp goes to page
    1 at y 743–791. Only 11 of its 48 pt are visible.
  - **Estimate** (from the geometry, not measured on a device): the no-anchor route misses the centre in about a
    quarter of scroll positions in landscape at fit width, and in about half in portrait.
- **Suggested fix:**
  - Use `anchorPoint` as the stamp point only when the popover was opened from the canvas context menu. One way is to
    store the source with the anchor, for example `anchorSource: 'menu' | 'toolbar' | null`. Keep the toolbar point for
    positioning the popover only.
  - Replace the fallback with the pattern the sibling features already use: try `ctx.pages.pageAt(overlay rect
    centre)` first, then fall back to `currentId()` and the page centre. See `src/features/images/extension.ts:325-341`
    (`insertTarget`) and `src/engine/selection/clipboardActions.ts:42-70` (`target`).
  - Tests:
    - A unit test with a scrolled camera whose centre is on page 2.
    - An E2E that stamps from the toolbar at scroll 0, and again after scrolling to page 1's lower half. It should
      assert that the stamp's client rect lies inside the visible canvas, and that `elementFromPoint` at its centre is
      the page, not the toolbar.
  - **For the coordinator:** half (b) follows spec item 5's own wording ("stamps onto `pages.currentId()` … visible
    viewport centre from `camera.state()`"). The spec text should change together with the fix.

### 2. Minor: with the lib or the page read-only, Save, Rename, Move, Delete and Stamp stay enabled, then fail silently or throw

- **Files:**
  - `src/app/editor/elements/extension.ts:98` defines `isReadOnly = status.readOnly`. It is used at `:101`, `:199`,
    `:201` and `:271-272`. Line `:259` rethrows every error except the limit errors.
  - `src/app/editor/elements/ElementsPopover.tsx:203-204` uses `readOnly = status.readOnly`. Rename (`:238`), Move
    (`:253`) and Delete (`:259`) call the accessor directly.
- **What is wrong:**
  - `status.readOnly` is the notebook's flag only (`src/engine/core/engine.ts:173`).
  - The library can be read-only on its own: when another device wrote a newer `schema.lib`, or when the doc is corrupt
    (`src/storage/docStore.ts:826-849`). A single page can be read-only while its notebook is writable.
  - The review spec requires that, with the page or the lib read-only, `saveAsElement` and `elements.stamp` report
    `canRun() === false`.
  - The app already checks the lib flag elsewhere: `services.docStore.isReadOnly('lib')` in `mountEngine.ts:60`, and
    `services.model.isReadOnly('lib')` in `src/app/library/restore.ts:11`.
- **Evidence:**
  - **X1 (lib read-only).** Both actions report enabled. `invoke('selection.saveAsElement')` returns false, and the
    registry's `onError` receives `ReadOnlyDocError`. By default that is only a `console.error`
    (`src/engine/actions/registry.ts:12-22`). No toast appears. Renaming in the popover throws `ReadOnlyDocError` from a
    React event handler, and nothing catches it.
  - **X2 (only the target page read-only).** `elements.stamp` reports enabled. `invoke` returns true with 0 edits,
    0 strokes and no feedback.
  - No data is lost: every write is refused. The problem is buttons that look live but do nothing.
- **Suggested fix:**
  - Add the lib check (`services.docStore.isReadOnly('lib')` or `services.model.isReadOnly('lib')`) to the enablement
    of Save selection, Add to Elements, Rename, Move and Delete. Hide or disable those controls when it is true.
  - Disable `elements.stamp`, or show the existing read-only notice, when the resolved target page's doc is read-only.
  - Stamping while only the lib is read-only reads the lib and writes the page, so it is harmless. The spec still asks
    for it to be disabled, so the fix round should either follow the spec or record the exception in its note.
  - Add unit tests for both read-only cases.

### 3. Minor: a tape-only lasso shows "Add to Elements", which then does nothing

- **Files:** `src/app/editor/elements/extension.ts:199` and `:215-217`;
  `src/app/editor/selection/SelectionActionBar.tsx:133` (`showSaveElement = snap.hasInk && …`);
  `src/app/editor/elements/ElementsPopover.tsx:204`.
- **What is wrong:**
  - B3s sets `hasInk` for every renderable stroke, tools 1–6, Study Tape included (`src/engine/selection/state.ts:129-167`,
    `src/ink/pens.ts:106`). The lasso includes tape by default (`src/engine/selection/ops.ts:61`,
    `filters.studyTape ?? true`).
  - Extraction excludes tape (`src/engine/elements/index.ts:68-70`, `isElementStrokeTool`) and returns `null` when
    nothing is left (`:114-137`).
  - `run` then returns silently at `extension.ts:215-217`.
  - Spec item 3 says the action needs at least one non-tape ink or shape stroke.
- **Evidence:** X4. With a tape-only lasso, `saveAsElement` is enabled. `invoke` returns true and saves 0 elements,
  with no toast and no error.
- **Suggested fix:** base the enablement on "at least one selected stroke passes `isElementStrokeTool`". A cheap check
  is to decode only the tool byte of the selected strokes, or to extend the selection snapshot. Use the same test in
  the action bar and the popover's Save selection. Add a unit test.

### 4. Minor: Move earlier and Move later fail when order keys tie

- **File:** `src/app/editor/elements/ElementsPopover.tsx:243-255` (`handleMove`).
- **What is wrong:**
  - The new key is `orderBetween(prev, next)`, computed from the neighbours' keys.
  - When those keys tie, the result is wrong. Ties are realistic: two devices that create offline both append with
    `orderBetween(last, null)` and get the same key.
  - The review spec asks for ties to be broken by id.
- **Evidence:** P9, re-run on its own. Starting from `W(a0) Y(a1) X(a1) Z(a2)`:
  - Moving Z earlier gives Z the key `a10V`, so Z stays last. Repeating does nothing.
  - Moving W later produces Y X W Z: W jumps two places instead of one.
- **Suggested fix:** when the neighbours' keys tie, rekey the tied run with `ordersBetween`, or compute from the nearest
  distinct keys. Then move. Add a unit test for both directions.

### 5. Minor: a cancelled or rejected drag still stamps

- **File:** `src/app/editor/elements/ElementsPopover.tsx:263-269` (`handleCardDragEnd`); the card is
  `draggable` at `:407-408`.
- **What is wrong:**
  - The handler stamps whenever `clientX > 0 || clientY > 0`.
  - It ignores `dataTransfer.dropEffect`, and no canvas `dragover` or `drop` handler accepts the drop.
  - So a drag cancelled with Escape, or dropped back onto the popover, still stamps at the release point. When the
    release point is over the popover, the stamp goes to the page underneath it.
- **Evidence:** the quoted lines. I did not run this; behaviour on WebKit and iPad is **unverified**.
- **Suggested fix:**
  - Add a drop target on the canvas overlay that calls `preventDefault` on `dragover` and stamps on `drop`, using the
    drop event's point.
  - Keep `dragend` for clean-up only, or stamp there only when `dropEffect !== 'none'`.
  - Set `dataTransfer` data in `dragstart`. Some engines do not start a drag without it.

### 6. Minor: a name can be cut in the middle of a surrogate pair

- **File:** `src/model/library.ts:700-706` (`normalizeElementName`, `.slice(0, MAX_ELEMENT_NAME_LENGTH)` at `:704`). The
  rename input also uses `maxLength=80`.
- **What is wrong:** the spec requires the clamp to work "without splitting a surrogate pair", but `.slice` counts UTF-16
  units.
- **Evidence:** P1c. `'a' + '😀'.repeat(80)` is stored ending in a lone high surrogate (0xD83D). A remote peer reads it
  as U+FFFD, so the local and remote names differ.
- **Suggested fix:** after slicing, drop a trailing high surrogate (0xD800–0xDBFF), or clamp by code points. Add a unit
  test with an emoji at the boundary.

### 7. Minor: card names are clipped to about 45 px, so even the default name shows as "Ele…"

- **File:** `src/app/editor/elements/ElementsPopover.module.css:132-137` (`.cardName` uses `nowrap` and an ellipsis);
  `src/app/editor/elements/ElementsPopover.tsx:450`.
- **What is wrong:**
  - The name shares one row with the 44 pt options button inside a narrow card, so only about 45 px is left for it.
  - The full name appears only in a `title` tooltip, which touch devices never show, and in the rename field.
  - The review spec requires "no text clipped with a long 80-unit name". In practice every name is clipped, including
    the defaults.
- **Evidence:** X5, E2E probe.
  - The name box is 45 px wide in the Popover at 1180 px and 49 px in the Sheet at 320 px.
  - "Element 1" needs 76 px and renders as "Ele…", as the screenshot shows. A 79-unit name needs 643 px.
  - The E2E does not test names.
- **Suggested fix:**
  - Put the name on its own row under the thumbnail, at the card's full width, and clamp it to two lines.
  - Move the options button onto the thumbnail's corner, still at least 44×44 pt.
  - Alternatively, use wider cards.
  - Add the 80-unit name to the E2E width sweep.

### 8. Minor (test quality): the HLC test passes without the code it tests

- **File:** `src/model/accessors.test.ts:1393-1412`.
- **What is wrong:**
  - `libraryOf` writes `meta.createdAt` at the same millisecond as the element's `createdAt`.
  - Observing `meta` alone already moves peer B's clock past the element's `ms`.
  - The assertion compares `ms` only.
- **Evidence:** P6. The test passes with only `meta.createdAt` observed.
- **Suggested fix:** write the meta first, advance A's clock by more than B's offset, and then create the element.
  Assert that `ctxB.hlc.now()` exceeds the element's `createdAt` on both `ms` and `counter`.

### 9. Nit: the property-test run count is read in two places, without validation

- **Files:** `src/model/accessors.test.ts:1615-1617` and `src/engine/elements/elements.test.ts:334-336`.
- **What is wrong:**
  - Both files read `FC_RUNS` inline. A bad value gives `NaN`.
  - The project already has a helper, `fcRuns()` in `src/test/sync/arbitraries.ts`, which reads `NEN_FC_RUNS`, and the
    review spec says to read the count from one place.
  - The convergence property delivers updates only in order or fully reversed (`accessors.test.ts:1678-1681`). It never
    permutes or duplicates them randomly, unlike the existing three-replica property (around line 852).
- **Suggested fix:** use `fcRuns()`, and deliver a random permutation, with duplicates, of each peer's updates.

### 10. Nit: one save is announced twice

- **File:** `src/app/editor/elements/extension.ts:226-227`.
- **What is wrong:** the code calls `ctx.announce(savedAnnounce)`, and the toast announces its own message in the same
  polite live region (`src/ui/overlays/ToastPill.tsx:74`, `src/ui/a11y/liveRegionBus.ts:26-33`). VoiceOver may read
  both, or the second may replace the first. This is **unverified** on a device.
- **Suggested fix:** drop the explicit `announce`, because the toast already announces.

### 11. Nit: the "skipped" notice can name the wrong things

- **File:** `src/engine/elements/index.ts:120-131`.
- **What is wrong:** `skippedNonInk` is also set for tape strokes and for strokes that fail to decode, yet the toast
  says "text boxes and images were skipped".
- **Suggested fix:** track item skips and stroke skips separately, or use wording that covers both, for example "Some
  items were skipped".

### 12. Nit: one string key is unused

- **File:** `src/ui/strings/editor.ts:653`.
- **What is wrong:** `elements.skippedNonInkNotice` is listed in spec §10, but nothing uses it. The combined
  `elements.savedSkippedNonInkNotice` is used instead.
- **Suggested fix:** remove the key, or note why it is kept.

### 13. Nit: a stamp that does nothing still reports success

- **File:** `src/app/editor/elements/extension.ts:273-275`.
- **What is wrong:** `run` ignores `stampElement`'s `false` result, so `invoke` returns true even when nothing was
  stamped. That happens when every stroke has an unknown tool, when the page is read-only, or when there is no target.
- **Suggested fix:** return the result, and show feedback when a stamp writes nothing.

### 14. Nit: Delete acts at once

- **File:** `src/app/editor/elements/ElementsPopover.tsx:257-261`.
- **What is wrong:** there is no confirmation and no Undo toast. The spec only requires a danger style, and stamped
  strokes stay on their pages, but a mistaken delete loses the saved element for good.
- **Suggested fix:** show a toast with Undo that restores the record (same id, order, strokes and `createdAt`).

## E6 follow-up: what B11v's `mergeLibrary` must add

E6 is open by design: B11v is not in train 9 yet. I read `Kav-1n/b11v-versions` at `35ec302`:
`src/features/export/backup/libMerge.ts` and `importer.ts`. The branch head is now `96f79b3`, which only adds
`docs/notes/B11v-review.md`, so the line numbers below still hold.

**Facts.**

- `mergeLibrary` (`libMerge.ts:61-143`) merges tags, folders and smart views field by field, all in one
  `liveDoc.transact(…, LOCAL_ORIGIN)` (`:72-140`). It never reads `elements`, so a `.nenbackup` import today drops
  every element.
- E6 says no code is needed "if `importNenBackup` merges `lib` as a Yjs update". That condition is false.
- `importer.ts:419` runs `mergeLibrary` in pass 2, before any notebook is written. Any throw becomes
  `BackupImportError('writeFailed')` in the outer catch (`:445-449`). That aborts every notebook and leaves the tags, folders and views
  already written in place, because Yjs does not roll back.
- B11v refuses newer-schema docs (`newerSchema`, `importer.ts:82-86`).

**What the follow-up must add:** a fourth block after smart views, inside the same transaction.

1. **Read.**
   - Use `scratch.elements.list()`. `scratch` is already built with the live `ModelContext`.
   - It returns every record, over-cap ones included. It applies the read fallbacks: an invalid order becomes `'a0'`,
     bad bounds become `{1, 1}`, non-`Uint8Array` strokes are dropped, and the name is normalized. It never writes.
   - Skip records with 0 strokes. `create()` throws `RangeError` on them, which would become `writeFailed`.
2. **Id collisions.**
   - Mirror smart views, as ruling E6 does: strokes are immutable, so the same id means the same element.
   - Use `if (liveDoc.getMap('elements').has(el.id)) continue;`. The live record wins, and no new id is minted.
   - Never call `create({ id })` with an id that already exists, because it overwrites (P5).
   - If the old item 7 minting rule were revived instead, it would have to compare bounds and stroke bytes before
     calling `model.ids.newId()`. The review spec requires that rule to stay absent.
3. **Size caps.** `ElementLimitError` and `RangeError` must never escape `mergeLibrary`. The choice between the two
   options below must be explicit.
   - **Recommended: treat import like sync.** E2 already supports over-cap libraries (P4): they stay readable,
     stampable and deletable, and local create is refused until the user deletes some. This needs a cap-free import
     writer in the B3e accessor block (for example `elements.importRecord`), because `create()` always enforces the
     caps.
   - **Alternative:** a try/catch around each element that skips it, counts it and reports the count.
4. **HLC fields.**
   - `create()` mints a fresh `createdAt` and takes no input for it, so the original is lost and `list()` would differ
     after a round trip.
   - The import writer should copy `createdAt` as a plain `{ms, counter}`.
   - `readElementEntry` already calls `readObservedHlc(…, ctx.hlc)`, so reading through `scratch.elements.list()` with
     the live context advances the live clock. Keep that path, or call `model.hlc.observe` explicitly.
   - `observeDocHlcFields` already covers `'elements'` (in `src/model/yHelpers.ts`), so the next boot is covered too.
5. **Order.**
   - When the live library has no elements, keep the backup's keys as they are. Ties sort by id, as `list()` does.
   - When it has elements, append after the live last key with `ordersBetween(lastLiveOrder, null, n)`, in the backup's
     `list()` order. This keeps the user's order intact and makes tied keys distinct.
6. **Strokes.** Copy each one as `new Uint8Array(bytes)`, byte for byte and never decoded. That way unknown tool codes
   and future flag bits (C6a bits 7 and 8) survive. The writer normalizes names again.
7. **Unknown record keys.** Copying plain fields drops them. That is acceptable for a backup import, but the follow-up
   note should say so.
8. **Result.** Add `elements` and `elementsSkipped` counts to `LibraryMergeResult`, and show them in the import summary.
9. **Tests.**
   - (a) Round trip: at least 3 elements, including tied keys and a stroke with an unknown tool. Export, import into a
     fresh profile, and check that `list()` is deep-equal (id, name, order, bounds, `createdAt`) and that every stroke
     is byte-identical.
   - (b) Import into a populated library that shares an id: no duplicate, and the live record is untouched.
   - (c) An import that goes over 200 elements or 4 MiB follows the chosen rule, and every notebook still imports, with
     no `writeFailed`.
   - (d) After the import, a local create gets a `createdAt` greater than every imported one.

The C6a test (Elements keep flag bits 7 filled and 8 dotted) is deferred to the B3e/C6a merge by coordinator ruling.
Item 6 above is what keeps those bits through a backup.

## Missing deliverables and test gaps

- **Stamp position.** No test checks where a stamp lands, and nothing stamps after scrolling. This is how issue 1 got
  through.
- **Axe.** Axe runs only on the Popover at 1180×820, in light and dark. The spec also asks for 320, 507, 1024 and
  1366 pt, the Sheet, the empty state, the card menu and the rename field.
- **Touch targets.** 44 pt is measured only on the first options button. The spec also lists the cards, Close, Save
  selection and the colour toggle.
- **Names.** There is no long-name test (issue 7), and no surrogate-boundary test (issue 6).
- **Reduced Motion.** Not tested. The CSS has a `prefers-reduced-motion` rule (`ElementsPopover.module.css:174`), which
  I read but did not run.
- **Focus return.** Not tested by the author. My probe X6 shows it works on Chromium.
- **Editable after a stamp.** There is no arrow-nudge, resize or rotate after a stamp, so "editable through B3s" is
  not checked end to end. Only `selection.set` is.
- **Lasso.** There is no real lasso drag: the E2E uses `edit.selectAll`.
- **App-level stamp test.** It mocks `pages.edit`. One-group undo is still covered by the E2E (undo and redo).
- **Read-only.** No read-only test for the lib or the page (issue 2).
- **4 MiB timing fixture.** It uses an unrealistic shape with few items. The realistic re-run (P11) is still far under
  budget.
- **`.nenbackup` round trip.** Pending by ruling (E6). See the section above.

## Views on the deviations in the author's note

- **Eager strings in the `editor.ts` block plus lazy `strings.ts`; `en.ts` block left empty.** Fine. The coordinator
  pre-created the `editor.ts` block in `d9a8457`, and every B3e key has its `// src:` comment.
- **Author-added keys** (`savedSkippedNonInkNotice`, `cardOptions`, `colorModeLabel`, `close`). Fine. Each has a
  `// src:` comment. `skippedNonInkNotice` is now unused (issue 12).
- **E6 deferred.** By ruling. The section above gives the exact follow-up.
- **`FC_RUNS` instead of `NEN_FC_RUNS`.** See issue 9. Use the shared helper.
- **4 MiB fixture shape.** Acceptable for budget purposes, given my realistic re-run. Recording both shapes would make
  the note more useful.
- **Regions outside `d9a8457`.** The author added minimal `// region B3e` blocks in `SelectionActionBar.tsx` and
  `CanvasContextMenu.tsx`, which the spec allows. The `hasControls` reformat in `SelectionActionBar.tsx` is a small,
  acceptable hook.

## Checked and fine

- **Scope.** All of B3e's edits are inside the `d9a8457` blocks or in paths the spec allows. `toolbar-rows.json` and
  `eslint-plugin-nen/index.js` are untouched.
- **Model.**
  - Schema keys and types are correct, and `CURRENT_SCHEMA.lib` is unchanged at 1. Reads never write.
  - Caps and their exact boundaries hold, refusals do not write, and remote over-cap data stays usable.
  - Unknown keys survive `update` and `move`, and unknown tool codes are skipped.
  - LWW convergence of rename and reorder holds.
  - `'elements'` is in `observeDocHlcFields`, verified by my non-vacuous variant.
- **Stamp.**
  - Ids are fresh and `createdAt` strictly increases. Edge and oversize clamps work, and so does the +16 pt cascade
    (`extension.ts:117-133`).
  - One undo group: `pages.edit` runs inside `history.run` (`src/engine/core/engine.ts`), and the E2E undo and redo
    pass.
  - `selection.set` runs after the stamp. Stamped strokes stay after the element is deleted, and after a reload.
- **Colour mode.** It is session-only (`store.ts`). Highlighter and tape are never recoloured.
- **Actions.**
  - Ids and groups match E4 and ADR-0006 §5.
  - `selection.saveAsElement` and `elements.stamp` are in `edit`, so they stay off the Radial
    (`ELIGIBLE_RADIAL_GROUPS` at `src/app/editor/tools/settings/index.tsx:47`). `elements.open` is in `tools`.
  - The More → Tools row is in `toolbarItems.ts`, the context-menu row comes after `image.insert`, and `installs.ts`
    registers the extension inside its region.
- **E3.** One toast with Rename, and the popover does not open by itself. Verified in the E2E.
- **Strings and size.** Lazy strings carry `// src:` comments, and the bundle budgets pass.
- **Popover and Sheet.** Popover at 507 pt and wider, Sheet below, verified in the E2E (`aria-modal`). The compact
  Sheet has a title and Close.
- **Focus.** Focus moves into the dialog on open and returns to the opener on Escape (X6, Chromium).
- **Performance.** 4 MiB encode and decode stay far under 1 s on this server under load (P11).

## Unverified

- Real-iPad Pencil lasso, and stamping feel on hardware.
- Drag from the picker and drop on WebKit and iPad (issue 5 is from reading the code).
- The VoiceOver double announcement (issue 10).
- The stamp-position estimates for portrait and narrow Split View widths. X3b and X3c were measured in Chromium
  landscape only; the code path is the same at every size.
- Reduced Motion at run time.
- The C6a flag-bit test, deferred by ruling.

## Re-check 1 (2026-12-08)

VERDICT: FIX NEEDED

- **Reviewer:** Antigravity on Claude Opus 5.5. The fixer was gemini-4-neon, so this is a different model family.
- **Change re-checked:** fix round 1 on `Kav-1n/b3e-elements` at `ef39dfc`, that is the non-merge commits of
  `git log --first-parent acb48bb..ef39dfc`: `09bb86c` (stamp position), `339048b` (items 2–8 and nits 9–14),
  `ccf950f` (E6), `2781f26` (E2E), `583c044` (lint and note), `15c9f59` (format) and `1f88f31` (C6a tests). The train 9
  merges `ea462d8` (`f4b7b4f`, B11v), `a227ea7` (`5e0bc0d`, C6a) and `ef39dfc` (`8264ff1`) are out of scope, except
  where B3e uses them: E6 in `libMerge.ts` and the C6a bits in Elements.
- **Typecheck:** `1f88f31` failed with TS2590 in `src/features/audio/service.test.ts:170-175`. Train 9's `8264ff1`
  fixed that, and `ef39dfc` typechecks clean. It is not a B3e finding.
- **Counts (new findings):** 0 blocker, 1 major, 2 minor, 7 nit.

13 of the 14 items are fixed, each with a test. Every reverted behaviour test fails on the `acb48bb` source, and the
HLC test (item 8, a test-only fix) fails under a mutation instead. E6 is solid: the block runs in the same
transaction, the live id wins, the writer is cap-free, `createdAt` and the stroke bytes are kept, the order rules are
right, and all five tests fail without the block. Delete's Undo restores the record exactly. The one regression is
item 5. The fix moved the drop handler onto the canvas overlay, which never receives a real drop, so dragging a card
onto the page no longer stamps at all (R1). That needs code before the merge: make the drop work, or remove
`draggable`. R2 and R3 are small and can go into fix round 2; otherwise use the KNOWN_ISSUES lines at the end of this
section.

### Items, E6 and test gaps

"Confirmed" means I put back the `acb48bb` version of the source the test covers (`git show acb48bb:<file> > <file>`),
ran the test, saw it fail with the message shown, and restored the file with `git checkout -- <file>`. Line numbers
are the `it(` and `test(` lines at `ef39dfc`. `elements.test.tsx` is `src/app/editor/elements/elements.test.tsx`.

| # | Item | Status | Test | Failure confirmed |
|---|---|---|---|---|
| 1 | Major: stamp position | Fixed | `elements.test.tsx:384` ("stamps at overlay centre on page 2 when opened from toolbar or without point, and at ctx.point when opened from menu (Issue 1)") and E2E `e2e/b3e-elements.spec.ts:199` | Yes: `expected [ 'p1' ] to deeply equal [ 'p2' ]`. Both mutations below also fail it, and probe A confirms it in the app. |
| 2 | Read-only lib or page | Fixed | `elements.test.tsx:441` | Yes: `expected true to be false`. The test checks only the two actions, not the popover controls its title names (N2). |
| 3 | Tape-only save | Fixed | `elements.test.tsx:476` | Yes: `expected true to be false` |
| 4 | Tied-order reorder | Fixed | `elements.test.tsx:493` | Yes: `expected [ 'W', 'X', 'Y', 'Z' ] to deeply equal [ 'W', 'X', 'Z', 'Y' ]` |
| 5 | A cancelled drag stamps | The cancel half is fixed. The drop half no longer works (R1). | `elements.test.tsx:565` (a synthetic `dragend` only) | Yes: `expected [ 'elements.stamp' ] to have a length of +0 but got 1`. The fixer quoted no failure. No test drops a card. |
| 6 | Surrogate clamp | Fixed | `src/model/accessors.test.ts:1423` | Yes, with `acb48bb`'s `library.ts`: `expected false to be true` |
| 7 | Clipped names | Fixed | E2E `:249` (`scrollWidth <= clientWidth + 1` for "Element 1"), plus my metrics at five widths (probe E) | Not by revert, because that needs an E2E rebuild. The same source failed this condition in my first review (X5: a 45 px box for a 76 px name). New finding R2. |
| 8 | Vacuous HLC test | Fixed | `src/model/accessors.test.ts:1395` | It passes at `acb48bb`, as a test fix should. Mutation: without `'elements'` at `src/model/yHelpers.ts:314` it fails with `expected -1 to be greater than 0`, so it is not vacuous. |
| 9 | Property-test run count | Fixed | `fcRuns(100)` at `accessors.test.ts:1643` and `src/engine/elements/elements.test.ts:390`; delivery is now a random permutation with duplicates | n/a. Both pass at `NEN_FC_RUNS=1000` (587 ms and 1,147 ms). `fcRuns` validates its input (`src/test/sync/arbitraries.ts:12-18`). |
| 10 | Double announcement | Fixed | `elements.test.tsx:301` | Yes: `expected [ 'Saved "Element 1" to Elements' ] to have a length of +0` |
| 11 | "Skipped" wording | Fixed | Now "Ink and shapes only; other items were skipped." (`src/app/editor/elements/strings.ts:27`) | n/a (wording) |
| 12 | Unused key | Fixed | `elements.skippedNonInkNotice` is gone from `src/` | n/a |
| 13 | A no-op stamp reports success | Fixed by feedback | `elements.test.tsx:565` (a corrupt element shows `stampFailedNotice`) | Not separately: at `acb48bb` the same test fails earlier, on item 5's assertion. `run` still returns void, so `invoke` reports true; the toast covers what the user sees. Accepted. |
| 14 | Delete acts at once | Fixed | `elements.test.tsx:663` (the Undo part is at about `:726-741`); probe D in the app | Yes: `expected undefined to be 'Undo'`. See N1 for the toast's timing. |

**Mutations.** Each was restored afterwards, and `git status` was clean.

- Item 1a: deleting the overlay-centre block in `resolveStampTarget` (`src/app/editor/elements/extension.ts:71-82`)
  fails `elements.test.tsx:384` (`p1` against `p2`).
- Item 1b: storing `stampPoint: pt` for every source, not only the context menu, fails the same test.
- E6a: putting back the pre-E6 `libMerge.ts` (from `f4b7b4f`) fails all five tests in
  `src/features/export/backup/elementsBackup.test.ts` (`:96`, `:153`, `:202`, `:246`, `:278`).
- E6b: dropping `existingLiveElements.length > 0 &&` (`libMerge.ts:166`) fails test (a).
- C6a: forcing `filled: false, dotted: false` into the stamp's colour-override style (`src/engine/elements/index.ts:241`)
  fails `src/engine/elements/elements.test.ts:324`.

**E6, by item.** The fourth block is `libMerge.ts:152-189`, inside the same `liveDoc.transact(…, LOCAL_ORIGIN)`
(`:83-190`). The writer is `elements.importRecord` (`src/model/library.ts:1675`, inside the B3e region).

| E6 | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Read through `scratch.elements.list()` and skip records with 0 strokes | Met | `libMerge.ts:155` and `:158`. No test covers the 0-stroke skip (N3). |
| 2 | A live id wins and no new id is minted | Met | `:158`, and `importRecord` returns null for a live id. Test (b), `elementsBackup.test.ts:153`. |
| 3 | Cap-free writer; no `ElementLimitError` or `RangeError` escapes | Met | Test (c), `:202`, imports more than 200 elements and still imports every notebook. The 4 MiB side is not tested (N3). |
| 4 | `createdAt` copied and the HLC observed | Met | `:178`. Test (d), `:246`. |
| 5 | Order: keep the keys in an empty library, otherwise `ordersBetween` after the live last key | Met | `:164-172`. Tests (a) and (b), and mutation E6b. |
| 6 | Strokes copied byte for byte | Met | Tests (a) and (e), `:278` (C6a bits 7 and 8). |
| 7 | Unknown record keys are dropped, and the note says so | Met | `docs/notes/B3e.md:169` |
| 8 | `elements` and `elementsSkipped` in `LibraryMergeResult` and in the import summary | Half met (R3) | On `LibraryMergeResult` (`libMerge.ts:34-35`) and `ImportNenBackupResult` (`types.ts:166-167`, optional), but the summary toast shows notebooks only. |
| 9 | Tests (a)–(d) | Met, plus (e) | All five fail with the pre-E6 `libMerge.ts` (mutation E6a). |

E6 scope: the named exception covers `libMerge.ts`, `importer.ts` and their tests. `importer.ts:398-425` marks every
added line `// B3e (E6)`. `types.ts:166-167` is not on that list, but the importer's result type lives there, and both
lines carry the marker, so I accept it (see N6).

**Test gaps** from "Missing deliverables and test gaps" above:

| Gap | Status |
|---|---|
| Stamp position | Closed: item 1's unit test and E2E `:199` |
| Axe | Mostly closed: the Sheet at 320 pt, the Popover at 1024 and 1366 pt, the empty state, the card menu and the rename field, in light and dark. 507 pt is not audited (N7). |
| Touch targets | Closed: Close, Save selection, the colour radios, the cards and the options buttons |
| Names and surrogates | Closed: E2E `:249` and `accessors.test.ts:1423` |
| Read-only | Partly closed: the actions are tested, the popover controls are not (N2) |
| `.nenbackup` round trip | Closed: `elementsBackup.test.ts`, tests (a)–(e) |
| C6a flag bits (deferred by ruling) | Closed: `elements.test.ts:324` and `elementsBackup.test.ts:278`. Mutation C6a fails the first and mutation E6a fails the second. |
| Reduced Motion, focus return, editing after a stamp, a real lasso drag, and the app-level stamp test that mocks `pages.edit` | Still open (N7) |
| 4 MiB fixture shape | Unchanged and still acceptable (P11) |

### New findings

#### R1. Major: dragging a card onto the page never stamps

- **Files:**
  - `src/app/editor/elements/extension.ts:320-343` puts the `dragover` and `drop` listeners on `ctx.overlay.element`.
  - `src/engine/core/dom.ts:36-37` gives that overlay `pointerEvents: 'none'`, and `:41` appends it as a sibling of
    `.world` (`viewport.append(world, wet, overlay)`). Drag events over the page target elements inside `.world` and
    bubble up to the viewport, never into its sibling, so the overlay can never be the drop target.
  - While the popover is open, its transparent fixed backdrop (`.popoverBackdrop`,
    `src/ui/overlays/Overlays.module.css:106-111`, rendered at `Popover.tsx:201`) covers the canvas and takes every
    `dragover` anyway. From reading the code, the Sheet's scrim does the same at compact widths (not run).
  - The card is still `draggable` (`ElementsPopover.tsx:471`), and `handleCardDragStart` (`:329-333`) sets the data.
- **What is wrong:** fix round 1 took stamping out of `dragend` (item 5) and moved it into a drop handler that never
  runs. A drag starts and then ends with nothing stamped. Spec §5 (`docs/task-specs/B3e.md:144-146`) asks for drag to
  the canvas, or an armed one-shot tap-to-place, resolved through `pages.pageAt`. Neither works now. The fixer's note
  (`docs/notes/B3e.md:150`) says drag-to-stamp moved onto the overlay, and nothing tests a drop.
- **Evidence:** probe C, a temporary spec, deleted afterwards. Real mouse drags (`page.mouse` down, moves in steps,
  up) from a card to the middle of the page, on `chromium-landscape` and on `webkit-landscape`:
  - The drag events targeted only the card button, its thumbnail canvas and the popover backdrop.
  - No `drop` event fired anywhere, and `dragend` reported `dropEffect` `none`. The stroke count stayed at 1 and the
    dialog stayed open.
  - A synthetic `dragover` and `drop` dispatched on the element at the drop point (the backdrop) did not stamp either.
    The same synthetic `drop` dispatched directly on `.overlay` did stamp, so the handler works only when it is called
    on the overlay itself.
  - The only test, `elements.test.tsx:565`, fires a synthetic `dragend` on the card and checks that nothing stamps.
- **Why major:** a spec'd interaction regressed in the fix round, behind an affordance that still invites the drag,
  and no test caught it. Workarounds exist: Elements from the canvas context menu stamps at the pressed point, and a
  stamp can be moved afterwards. If the coordinator accepts hiding the drag (remove `draggable`), this becomes a minor
  issue with a KNOWN_ISSUES line.
- **My part in it:** my item 5 suggestion said "a drop target on the canvas overlay". That was wrong, because the
  overlay takes no pointer events, and the fixer followed it.
- **Suggested fix:**
  - Listen on the viewport (`ctx.overlay.element.parentElement`) in the capture phase, as images do
    (`src/features/images/extension.ts:452-487`), and pass the drop's client point to `stampElement`. That already
    resolves the page with `ctx.pages.pageAt` (`resolveStampTarget`, `extension.ts:60-69`).
  - Let the drag reach the canvas. On `dragstart`, set the popover backdrop and the popover (or the Sheet and its
    scrim) to `pointer-events: none` for the length of the drag, and close the popover on `drop` or `dragend`.
    Unmounting the drag source mid-drag may cancel the drag on some engines (**unverified**), so hide it, and unmount
    it only after `dragend`.
  - Add an E2E with a real mouse drag (down, moves in steps, up) on `chromium-landscape` and `webkit-landscape`. It
    should assert one stamp at the drop point, and that a cancelled drag (Escape, or a drop back on the popover)
    stamps nothing.
  - The alternative is the spec's armed one-shot tap-to-place. If neither is done before the merge, remove
    `draggable` and log a known issue.

#### R2. Minor: the options button disappears over dense ink

- **Files:** `src/app/editor/elements/ElementsPopover.module.css:146-151` (`.menuCorner`: absolute, top-end corner, no
  background), used at `ElementsPopover.tsx:487`.
- **What is wrong:** the 44×44 "…" button now sits on the thumbnail's top-right corner with no surface of its own.
  When the element has ink in that corner, the glyph vanishes in both themes. Assistive technology still finds it,
  because it has a name, but a sighted user cannot see it. In that case it fails WCAG 2.2 SC 1.4.11 (non-text
  contrast, 3:1).
- **Evidence:** probe F saved a dense scribble as an element:
  `.shots/b3e-recheck1/probe-dense-light-dialog.png` and `probe-dense-dark-dialog.png`. The E2E screenshots use a
  sparse stroke, so they miss it.
- **My part in it:** my item 7 suggestion moved the button onto the thumbnail's corner and did not ask for a backdrop.
- **Suggested fix:** give the button a small surface chip (the surface colour with a hairline border or a shadow,
  keeping the 44×44 hit area) so the glyph keeps 3:1 over any ink. Add a dense-thumbnail screenshot to the E2E.

#### R3. Minor: the import summary does not show the element counts (E6 item 8, half met)

- **Files:** `src/app/sync/versions/backupJobs.ts:174-194` (`announceImported`), called at `:244`.
- **What is wrong:** E6 item 8 and the re-check brief ask for `elements` and `elementsSkipped` in the import summary.
  The counts reach `ImportNenBackupResult`, but `announceImported` takes only `result.notebookIds`, so the toast says
  "Imported N notebooks." and never mentions elements. A user whose backup's elements were skipped because the live
  copies won gets no word of it.
- **Suggested fix:** pass the counts to the summary and add a clause when either count is above 0, with new keys in
  the import summary strings marked `// B3e (E6)`, as the named exception allows. Then run
  `e2e/b11v-versions-backup.spec.ts` on `chromium-landscape`.

#### Nits

- **N1. Delete's Undo toast can wait 15 s.** Toasts show one at a time, first in, first out, and a toast with an
  action stays at least 8 s (`src/app/status/toasts.ts:50-113`, `ACTION_TOAST_MIN_MS = 8000` at
  `src/ui/overlays/ToastPill.tsx:28`). In probe D the Undo toast appeared 15.6 s after Delete, behind two "Saved … /
  Rename" toasts, one of them offering Rename for the element just deleted. Inside B3e: keep the dismiss function that
  `showElementsToast` returns for the save toast and call it on delete, or let the Undo toast go first. The queue
  itself is app-wide and older than B3e.
- **N2. Two test titles promise more than they test.** E2E test 1 (`e2e/b3e-elements.spec.ts:95`) says
  "delete+undo" but never presses Undo (about `:180-186`). Item 2's unit test (`elements.test.tsx:441`) names Save,
  Rename, Move, Delete and Stamp, but it checks only whether `selection.saveAsElement` and `elements.stamp` are
  enabled. The popover's read-only states (`ElementsPopover.tsx:359-389`, guards at `:250`, `:260` and `:303`) are
  untested.
- **N3. E6 test gaps.** There is no test for the 0-stroke skip, and test (c) covers the 200-element cap but not
  4 MiB. `elementsSkipped` counts id collisions and 0-stroke records together, so a summary built on it (R3) cannot
  tell them apart.
- **N4. A comment is wrong about bundle cost.** `src/app/editor/elements/strings.ts:10-15` says these keys "cost
  nothing in the library entry or eager editor chunk". But `extension.ts:26` imports `strings.ts` statically, so the
  keys ship in the editor chunk: "Ink and shapes only" is in `dist/assets/editor-dqEhQFIu.js`, not in the lazy
  `ElementsPopover-*.js`. B3e adds 3.1 KB gz to the editor chunk in all, and the budget passes. Fix the comment, or
  move the popover-only keys into the lazy chunk.
- **N5. The cards check a different page from the one the stamp hits.** `stampReadOnly` uses `pageSnap.pageId`, the
  current page (`ElementsPopover.tsx:207-212`), but the stamp goes to the page under the viewport centre or at
  `ctx.point`. When only one of the two is read-only, the cards look enabled and the stamp shows
  `stampFailedNotice`, or the cards look disabled although the stamp would work. Rare.
- **N6. Scope markers.** `src/model/accessors.test.ts:6` (`import { fcRuns } …`), which nit 9 needs, sits outside the
  B3e region. The `libMerge.ts` block (`:152-189`) has a `// B3e (E6)` heading but no closing marker, and the
  `ordersBetween` import is unmarked. `types.ts:166-167` is outside the named exception but marked and needed. I
  checked the fix round hunk by hunk: everything else is inside `region B3e` blocks, marked `// B3e (E6)`, or in B3e's
  own files.
- **N7. Remaining test gaps.** Axe does not run at 507 pt; the E2E audits 320, 1024 and 1366 pt. Reduced Motion,
  focus return, editing after a stamp (arrow-nudge) and a real lasso drag are still untested. The "Element 1 in full"
  check uses `scrollWidth`, which cannot see a vertical clamp. My metrics show `scrollHeight` equal to `clientHeight`,
  so it is fine today.

**Accepted, not counted.** Item 13's void `run` (see the table). `canStampCurrent` calls `library.elements.list()` on
every `enabled` check, which takes 1–2 ms at 4 MiB (P11). The two-line name clamp breaks long names mid-word; the full
name stays available in the rename field and in the accessible name.

**Older than B3e, not counted.** At 320 pt the app-wide toast covers the Sheet's card grid. The one-at-a-time toast
queue (N1).

### Delete and Undo (brief item 3)

Probe D, a temporary spec on `chromium-landscape`, deleted afterwards:

- Undo restores the record exactly: id, name, order, `createdAt`, bounds and stroke bytes are deep-equal.
- The Undo button goes away after one press, so a second Undo cannot happen.
- A remote `importRecord` of the same id ("Remote copy") landing before Undo: Undo adds nothing, there is no duplicate,
  and the remote record stays, because `importRecord` returns null for a live id.
- Two deletes queue two Undo toasts, and each restores its own element at its original order.
- The timing is N1.

### UI (brief item 4)

Probe E metrics, Chromium, light and dark:

| Width (pt) | Container | "Element 1" | Long names (80 units, "Weekly planner…") | Targets |
|---|---|---|---|---|
| 320 | Sheet, `aria-modal="true"`, 280 px wide | One line, in full (`scrollWidth` = `clientWidth` = 91) | Two lines with an ellipsis | Close 44×44, radios 101×44, Save selection 158×44, cards 103×80, options 44×44 |
| 507 and 1366 | Popover, `aria-modal="false"`, 340 px wide | In full | Two lines | Radios 151×44, cards 99×77, options 44×44 |
| 820 and 1024 portrait | Popover | In full | Two lines | Options 44×44 |

Screenshots I inspected:

- Mine from the main spec (`SHOTS=1 NEN_TASK=b3e-recheck1`, `.shots/b3e-recheck1/`): the Sheet at 320 pt and the
  Popover at 507, 1024 and 1366 pt, light and dark.
- My probe shots: 820×1180 and 1024×1366 portrait, 320×800, 507×1180 and 1366×1024, and the dense thumbnail (R2).
- The fixer's eight in `.shots/b3e-fix1/`, which match mine, and the first round's `.shots/B3e/`.

What they show: "Element 1" in full at every width, long names clamped to two lines, light thumbnail ink in dark
mode, and a visible focus ring on Close. "Original color" is tight in its pill at 320 pt, and the app-wide toast
covers the grid there (older than B3e). The "…" glyph reads well over sparse ink and is lost over dense ink (R2).

### Probes

All probes were temporary specs, deleted after their runs; `git status` was clean afterwards.

| # | Probe | Result |
|---|---|---|
| A | Stamp from the toolbar at zoom 1.83, with page 1's bottom at client y 75.8 and page 2 under the viewport centre | On page 2, centred at client (590.0, 410.0) against the viewport centre (590, 410). `elementFromPoint` there is `page-ink`, and the status reads `Stamped "Element 1"`. OK |
| C | Real mouse drag from a card to the page, Chromium and WebKit | No `drop`, nothing stamped. DEFECT (R1) |
| D | Delete then Undo; Undo after a remote copy; two deletes | Exact restore, no duplicate; Undo shown after 15.6 s. OK, plus N1 |
| E | Names and targets at 320, 507, 820 and 1024 portrait, and 1366 pt | See the UI table. OK |
| F | Dense thumbnail, light and dark | The options glyph is lost. DEFECT (R2) |

### Check results at `ef39dfc`

No full CI, by the brief: train 9's full CI is the merge gate. The load average was about 11 to 25 on 8 cores. Logs
are in `/tmp/nen-b3er/rc1-*.log` and are not committed.

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0, max-warnings 0 |
| Targeted Vitest, `--maxWorkers=2`: `src/model`, `src/engine/elements`, `src/app/editor/elements`, `src/app/editor/selection`, `src/features/export/backup`, `src/ui/strings` | 23 files, 253/253 passed |
| Property tests at `NEN_FC_RUNS=1000` | Both pass: elements 587 ms, lib convergence 1,147 ms |
| `npm run build` | exit 0 |
| `npm run check:bundle` | PASS. Library entry 190.5 KB gz, editor chunk 186.8 KB gz, precache 6.15 MB. Against train 9 `8264ff1` (189.5 / 183.7 KB): +1.0 and +3.1 KB. Lazy `ElementsPopover` 9.41 KB raw. |
| `npm run check:dist` | PASS, 324 files |
| `npm run build:e2e` | exit 0 |
| `e2e/b3e-elements.spec.ts`, `chromium-landscape`, `--workers=2`, `SHOTS=1 NEN_TASK=b3e-recheck1` | 3/3 passed, 21.7 s |
| The same spec, `webkit-landscape`, under `nice -n 10` | 3/3 passed, 40.1 s |
| `e2e/b11v-versions-backup.spec.ts` | Not run: the import summary did not change (R3) |
| `git merge-tree --write-tree Kav1n/train-9-stage ef39dfc` | Clean, exit 0. The train 9 head is `3c97491`, docs only over `8264ff1`. |

### For KNOWN_ISSUES (ready to paste)

R1 needs code before the merge: a working drop, or `draggable` removed. Paste the first line only if `draggable` is
removed instead of fixed. Paste the R2 and R3 lines only if fix round 2 does not fix them. The nit lines need no code
before the merge.

```markdown
- (B3e) Elements cards cannot be dragged onto the page: drag-to-stamp needs a capture-phase drop target on the
  viewport and a way past the popover backdrop, or the spec's armed tap-to-place. Use the canvas context menu to stamp
  at a point (B3e re-check 1, R1).
- (B3e) The Elements card options button ("…") sits on the thumbnail corner with no backdrop and is hard to see over
  dense ink (WCAG 2.2 SC 1.4.11). Give it a surface chip (B3e re-check 1, R2).
- (B3e) The `.nenbackup` import summary shows notebook counts only: `elements` and `elementsSkipped` reach
  `ImportNenBackupResult` but not `announceImported` in `src/app/sync/versions/backupJobs.ts` (B3e re-check 1, R3).
- (B3e) After an element is deleted, its Undo toast waits behind queued toasts (15.6 s in a probe), and a stale
  "Saved … / Rename" toast for the deleted element can show first. Dismiss the save toast on delete (B3e re-check 1,
  N1).
- (B3e) Two test titles overclaim: the E2E "delete+undo" never presses Undo, and the Issue 2 unit test does not check
  the popover's Rename, Move and Delete read-only states (B3e re-check 1, N2).
- (B3e) The `.nenbackup` Elements tests have no 0-stroke skip case and no 4 MiB case, and `elementsSkipped` does not
  separate id collisions from 0-stroke records (B3e re-check 1, N3).
- (B3e) `src/app/editor/elements/strings.ts` says its keys cost nothing in the eager editor chunk, but `extension.ts`
  imports it statically, so they ship there (B3e re-check 1, N4).
- (B3e) The Elements popover's read-only state checks the current page, while a stamp targets the page under the
  viewport centre or the menu point; when only one of them is read-only, the cards and the result disagree (B3e
  re-check 1, N5).
- (B3e) Scope markers: `src/model/accessors.test.ts:6` imports `fcRuns` outside the B3e region, and the E6 block in
  `libMerge.ts` has no closing marker (B3e re-check 1, N6).
- (B3e) Untested: axe at 507 pt, Reduced Motion, focus return, editing after a stamp and a real lasso drag; the
  "Element 1 in full" check sees horizontal overflow only (B3e re-check 1, N7).
```

### Unverified

- Drag and drop on a real iPad: touch and Pencil drag starts, and whether a drop works once R1 is fixed.
- Whether hiding or unmounting the drag source mid-drag cancels the drag (part of R1's fix).
- The Sheet's scrim blocking a drag at compact widths (R1). That is from reading the code; probe C ran at 1180×820.
- VoiceOver reading of the Undo toast and the card names.
- Reduced Motion at run time.
