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

## Re-check 2 (2026-12-08)

VERDICT: FIX NEEDED

- **Reviewer:** Antigravity on Claude Opus 5.5. The fixer was gemini-4-neon, so this is a different model family.
- **Change re-checked:** fix round 2 on `Kav-1n/b3e-elements` at `e0543a5`, that is `git log --first-parent
  77c8c12..e0543a5`: five commits and no merges. They are `a373e11` (R1, R2, N1, N2, N4), `9d820be` (R3, N6),
  `d83db69` (a synchronous backdrop pass-through, and E2E for R1, R2, N2 and N7), `7d2f70a` (lint) and `e0543a5` (the
  fixer's note); 12 files, +522/−45. Outside B3e's own files the round changes `src/app/sync/versions/backupJobs.ts`,
  `backupJobs.test.ts` and `strings.ts`, inside the E6 exception with every line marked `// B3e (E6)`, and adds the
  closing marker to `src/features/export/backup/libMerge.ts`.
- **Counts (new findings):** 0 blocker, 1 major, 1 minor, 3 nit. Still open from re-check 1: R2, which is not
  effective and is folded into RC2-1; N3 and N5, which this round did not touch; and parts of N6 and N7.

R1 is fixed. A real mouse drag from a card now stamps exactly at the drop point in Chromium and WebKit, from the
Popover and from the 320 pt Sheet. A drop back on the popover, or Escape, stamps nothing. The backdrop's
`pointer-events` come back after `dragend`, after Escape and on unmount, and a tap on the backdrop still closes the
popover. Pointing the listeners back at the overlay, or removing the pass-through, fails the new real-drag E2E. R3 and
N1 are fixed, with tests that fail on the old source; N2's tests now do what their titles say, and N4's comment is
right. R2 is not fixed. Its chip is drawn with design tokens that do not exist, so it renders as a transparent square,
and the "…" is still lost over dense ink. The same 13 undefined tokens, there since B3e's first commit and missed by my
first review and by re-check 1, strip the cards, thumbnails and dividers of their fills and borders and set the title
and the names in body type. Under the system's Reduce Transparency setting in Chromium they also make the popover
see-through, with illegible text in dark mode (RC2-1). The import summary's new clause needs a plural and a punctuation
fix (RC2-2). I found no regressions: tap-to-stamp at the viewport centre and at the context-menu point, and Delete's
exact Undo, still work, and the merge with train 9 is clean. RC2-1 needs code before the merge. The rest can go to
KNOWN_ISSUES, with the lines at the end of this section.

### Items

"Confirmed" means I put back the `77c8c12` version of the source the test covers (`git show 77c8c12:<file> > <file>`),
ran the test, saw it fail with the message shown, and restored the file with `git checkout -- <file>`. Line numbers
are at `e0543a5`. `elements.test.tsx` is `src/app/editor/elements/elements.test.tsx`, and "the E2E" is
`e2e/b3e-elements.spec.ts`.

| # | Item | Status | Test | Failure confirmed |
|---|---|---|---|---|
| R1 | Major: dragging a card onto the page never stamps | Fixed | `elements.test.tsx:640` ("stamps on capture-phase viewport drop targeting .world (sibling of .overlay) (R1)") and the real-drag E2E `:260`, which passes on `chromium-landscape` and `webkit-landscape` | Yes, with `77c8c12`'s `extension.ts`: `expected false to be true` at `:658`. E2E mutations M1 and M2 below both fail `:308`. |
| R2 | Minor: the "…" disappears over dense ink | Not effective (RC2-1) | None checks the chip. E2E test 4 (`:321`) saves a zigzag element and only takes screenshots. | n/a. The chip's tokens are undefined, so it renders transparent, borderless and square (probe K). |
| R3 | Minor: no element counts in the import summary | Fixed; copy issues in RC2-2 | `src/app/sync/versions/backupJobs.test.ts:345` | Yes, with `77c8c12`'s `backupJobs.ts`: `expected 'Imported 2 notebooks.' to contain '3 elements imported'` at `:351` |
| N1 | Delete's Undo waits behind toasts | Fixed | `elements.test.tsx:672` | Yes, with `77c8c12`'s `ElementsPopover.tsx`: `expected 'Rename' to be 'Undo'` at `:703`. In probe R5 the Undo toast replaced the deleted element's own save toast after 392 ms (15.6 s in re-check 1). |
| N2 | Two test titles overclaim | Fixed | E2E test 1 now presses Undo and checks that the element is back (`:180-190`). `elements.test.tsx:447` now checks the popover's Save selection, Rename, Move earlier, Move later and Delete. | It passes on the old source, as a test-only fix should. Mutation: Rename's `disabled: libReadOnly` (`ElementsPopover.tsx:404`) set to `false` fails it at `:486`. |
| N4 | Wrong bundle-cost comment | Fixed | n/a (comment) | Read: `src/app/editor/elements/strings.ts:10-16` now says the keys ship in the editor chunk, and "Ink and shapes only" is in `dist/assets/editor-jbGJelZc.js`. |
| N6 | Scope markers | Partly fixed | n/a | `// end B3e (E6)` is now at `libMerge.ts:190`. `src/model/accessors.test.ts:6` (`import { fcRuns } …`) is still outside its `region B3e` block (`:34-45`). |
| N7 | Remaining test gaps | Partly fixed | Axe at 507 pt, light and dark (`:403-408`) | n/a. Reduced Motion, focus return, editing after a stamp, a real lasso drag and the vertical clamp are still untested. |

**Mutations for R1.** Each one rebuilt `dist-e2e`, ran only the real-drag E2E (`-g "drags a card"`,
`chromium-landscape`) and was restored. I rebuilt `dist-e2e` from the restored source afterwards, and `git status` was
clean.

- M1: the listeners back on the overlay (`dropTarget = ctx.overlay.element` at `extension.ts:323`, as at `77c8c12`).
  It fails `:308`: `expect.poll(() => strokeCount(page)).toBe(2)` still got 1 after 15 s, so nothing stamped.
- M2: no pass-through at all, that is without the inline `pointer-events: none` on the backdrop
  (`ElementsPopover.tsx:368`) and without the `data-elements-dragging` attribute (`:356`) that the CSS fallback
  (`ElementsPopover.module.css:175-186`) keys on. It fails `:308` the same way. I did not test the CSS fallback on its
  own.
- Capture flag: with `false` instead of `true` at `extension.ts:349-350`, the unit suite still passes (12/12), so no
  test pins the capture phase (RC2-4).

**Correction to re-check 1.** N6 said the `ordersBetween` import in `libMerge.ts` was unmarked. It already carried
`// B3e (E6)` at `ef39dfc` (`libMerge.ts:7`).

### Drag pass-through (brief item 1)

Probe G ran on the Popover at 1180×820 in Chromium and WebKit, with the same results in both unless stated. Probe S
ran on the Sheet at 320×800 in both. Both were temporary specs, deleted afterwards.

| Case | Result |
|---|---|
| Mid-drag | The backdrop has `pointer-events: none`, inline and computed, and `html` has `data-elements-dragging="true"`. |
| G1: drop back on the dialog | Nothing stamped, and the popover stays open. After `dragend` the inline style is empty, the computed value is `auto`, the attribute is gone and `draggingId` is null. |
| G2: Escape mid-drag | Both engines cancel the drag: `dragend` reports `dropEffect` `none`, and no `keydown` reaches the page. Everything is restored at once, nothing stamps on release, and the popover stays open. G2b: a tap on the backdrop then closes it. |
| G3: drop on the page at (420, 470) | One stamp, centred on the drop point (dx 0.0, dy 0.0, zoom 1.834), in both engines, and the popover closes. The source unmounts before `dragend` fires, so the unmount cleanup (`ElementsPopover.tsx:217-221`) restores: no dialog and no attribute remain. G3b: reopened, a backdrop tap closes it, and nothing stamps. |
| G4: drop on the grey area beside the page, at (22, 492) | Chromium accepts the drop (`drop` fires, `dropEffect` `copy`) and nothing happens, with no feedback (RC2-3). WebKit fires no `drop`. Both restore, and the popover stays open. |
| G5: cancelled drag in dark mode | Restored |
| S: the Sheet at 320×800 | Mid-drag the scrim has `pointer-events: none`. A drop stamps exactly at (160, 326) and the Sheet closes, in both engines. A cancelled drag in dark mode stamps nothing, restores the scrim and leaves the Sheet open, and a scrim tap closes it. |

The dialog's own inline `pointer-events: auto`, set on `dragstart`, is never removed. It equals the default, so I
accept it.

### New findings

#### RC2-1. Major: 13 undefined design tokens in the Elements popover's CSS

- **Files:** `src/app/editor/elements/ElementsPopover.module.css`. The tokens came with B3e's first commit (`9062eef`),
  and this round's R2 chip (`:155-168`) adds three more uses. No file in the repository declares them (`git grep`
  finds no declaration, and `getComputedStyle(document.documentElement)` returns an empty value for each):
  - `--surface-elevated` (lines 113, 164, 195, 221) and `--surface-subtle` (69)
  - `--border-hairline` (19, 37, 70, 114, 165)
  - `--radius-pill` (163) and `--accent-primary` (77, 193)
  - `--motion-fast` and `--ease-standard` (72-73)
  - `--type-title-sm-size`, `--type-title-sm-weight` and `--type-title-sm-leading` (25-27)
  - `--type-caption-size`, `--type-caption-weight` and `--type-caption-leading` (140-142, 198-199)
- **What is wrong:** a declaration whose `var()` has no value and no fallback is invalid at computed-value time, so the
  property falls back to its inherited or initial value.
  - The R2 chip (`.menuCorner::before`) has a transparent background, no border and a radius of 0. Only `--shadow-sm`
    draws, as a faint square. Over dense ink the "…" is still lost, so R2's WCAG 2.2 SC 1.4.11 failure stands.
  - The cards, the thumbnail wells, the header and controls dividers and the rename field have no fill and no border,
    and the card's hover border and its transition are gone. The title and the card names inherit body type (17 px,
    weight 400) instead of their title and caption styles.
  - `@media (prefers-reduced-transparency: reduce)` (`:218-223`) sets the popover's `background` to the undefined
    `--surface-elevated`, with `backdrop-filter: none`. That overrides the global swap in
    `src/design/tokens.css:613-633`, which already gives `--glass-bg` its opaque value, both for the media query and
    for the in-app setting (`:root[data-reduce-transparency]`). Under the system setting the popover becomes
    see-through: the page's ruling shows through it, and in dark mode the title, Close and the card names are nearly
    invisible on the white page (WCAG 2.2 SC 1.4.3). Chromium 159 supports the media query. Playwright's WebKit 27.2
    does not, and iPadOS Safari is **unverified**. The in-app setting alone does not trigger this block, so it works.
- **Evidence:** probe K, Chromium, with dense and sparse ink at 1024 and 320 pt in light and dark.
  - Computed styles: the chip is 28×28 with a transparent `background-color`, `border-style` none and
    `border-radius` 0. The card and the thumbnail well have no background or border. The title and the names are
    17 px at weight 400.
  - With the tokens mapped to defined ones inside the probe, the chip is `rgb(252, 251, 254)` with a 1 px border and
    a 9999 px radius, and the glyph has 13.54:1 against it in light and 11.63:1 in dark.
  - Screenshots in `.shots/b3e-recheck2/`:
    - `probe-chromium-K-dense-light-dialog.png` and `probe-chromium-K-dense-dark-dialog.png`: the glyph is lost, and
      the cards have no frames.
    - `probe-chromium-K-dense-light-dialog-tokens-mapped.png` and
      `probe-chromium-K-dense-dark-dialog-tokens-mapped.png`: the intended design, with the chip, the card frames and
      the dividers.
    - `probe-chromium-K-reduced-transparency-light.png` and `probe-chromium-K-reduced-transparency-dark.png`: the
      see-through popover.
- **Why major:** a fix from the last review is a no-op, an accessibility setting makes the popover unreadable in
  Chromium, and the whole popover misses its design, with nothing in the tests to notice. It is not a blocker: no data
  is at risk, and every control works.
- **My part in it:** my first review and re-check 1 inspected these screens and did not check the tokens.
- **Suggested fix:**
  - Use the defined tokens in `src/design/tokens.css` (generated from `docs/design/tokens.json` by `npm run tokens`):
    `--bg-surface-elevated`, `--bg-surface-subtle`, `--border-subtle`, `--radius-full`, an accent such as
    `--accent-solid`, `--motion-micro-duration` and `--motion-micro-ease`, and the `--text-*` type tokens (for example
    `--text-caption-size`, `--text-caption-weight` and `--text-caption-lh` for the names, and a title or headline
    style for the header).
  - Delete the local reduced-transparency block, because the global swap already covers both settings.
  - Add a guard test that every `var(--x)` without a fallback in `src/**/*.module.css` is declared, and an E2E check of
    the chip's computed background over a dense thumbnail.
  - Outside B3e, the same names appear in `src/app/editor/tools/ui/ToolsUi.module.css` (`--surface-elevated`, seven
    times) and `src/app/library/smartViews/SmartViews.module.css` (`--ease-standard` and `--radius-pill`). That is a
    follow-up for their owners.

#### RC2-2. Minor: the import summary's element clause

- **Files:** `src/app/sync/versions/strings.ts:61-69` (three keys), used by `announceImported`
  (`src/app/sync/versions/backupJobs.ts:191-221`).
- **What is wrong:** probe T rendered "Imported 2 notebooks. · 1 elements imported, 1 skipped" at 1024 pt, and, for a
  second import of the same backup, "Imported 2 notebooks. · 2 elements skipped" at 320 pt.
  - There is no singular: "1 elements". The notebook half already has one and many forms
    (`settings.backupImportedOne` and `settings.backupImportedMany`, `src/ui/strings/en.ts:924-926`).
  - `{notebooks}` is a whole translated sentence with its period, spliced into another sentence. The toast reads
    ". ·", and translators cannot reorder the parts.
  - "Skipped" gives no reason. Most skips are elements already in the library, where the live copy wins, but
    `elementsSkipped` also counts 0-stroke records (N3), so the wording has to stay neutral until N3 splits the counts.
  - The module's header (`:10-19`) still describes only B11v's strings, and says toasts stay in `en.ts` because
    `showToast` takes a typed `StringKey`. `showVersionsToast` (`:110-131`) now casts around that, as
    `showElementsToast` already does (`src/app/editor/elements/strings.ts:103`).
- **Evidence:** probe T, with axe at 0 violations at 1024 pt in light and at 320 pt in light and dark. After the first
  import the library held 2 elements, with the live copy kept, which is right. Screenshots
  `probe-chromium-T-import-toast-1024-light.png`, `-320-light.png` and `-320-dark.png`.
- **Suggested fix:** one and many forms for the element counts, and no sentence inside a sentence: for example
  whole-sentence keys per case. Update the header. Then rerun `backupJobs.test.ts` and
  `e2e/b11v-versions-backup.spec.ts`, which expects "Imported 2 notebooks." at `:338`.

#### Nits

- **RC2-3. A drop beside the page is accepted and does nothing (Chromium).** The capture `dragover` handler
  (`src/app/editor/elements/extension.ts:326-333`) calls `preventDefault` and sets `dropEffect` to `copy` anywhere over
  the viewport, including the grey area around the pages. So Chromium fires `drop` there, and `onDrop` returns at
  `:342` when `ctx.pages.pageAt` finds no page, with no message, while the popover stays open (probe G4). WebKit fires
  no `drop` there. Accept the drag only over a page: call `pageAt` in `dragover` too, and leave `dropEffect` at `none`
  elsewhere.
- **RC2-4. Test gaps around the drag.**
  - The E2E's drop-point check (`:312-318`) asserts page 1 and `sel.bounds.y > 80`, so a stamp at the viewport centre
    would pass too. Probe G3 shows the stamp lands exactly on the drop point; assert that, within a few pixels.
  - The cancel case (`:291-296`) drops back on the popover. No test presses Escape, drags over the Sheet, or checks
    that the backdrop's `pointer-events` come back; probes G1–G3 and S cover them by hand.
  - `elements.test.tsx:640` passes with the listeners in the bubble phase, so it does not pin the capture phase.
  - Nothing checks a computed style or a token, which is how RC2-1 got through three rounds.
- **RC2-5. The fixer's note is inaccurate in places** (`docs/notes/B3e.md:200-258`).
  - Four test titles differ from the code: the R1 unit test (`:207`, against `elements.test.tsx:640`), the R1 E2E
    (`:209`, "drags an element card" against "drags a card" at `e2e/b3e-elements.spec.ts:260`), the R3 test (`:216`,
    against `backupJobs.test.ts:345`) and the N1 test (`:219`, against `elements.test.tsx:672`).
  - The R1 failure is quoted at `elements.test.tsx:631`. At `e0543a5` it is `:658`.
  - The note says the chip uses `--border-subtle` and stays legible over dense ink. The code uses `--border-hairline`
    and `--surface-elevated`, both undefined (RC2-1), and the zigzag in the screenshots leaves the button's corner
    clear.

**Accepted, not counted.** The dialog's inline `pointer-events: auto` (see the drag table). After a successful drop
the source unmounts before `dragend`, so the unmount cleanup restores the backdrop; probe G3 shows that it does.

**Older than B3e, not counted.**

- At 320 pt the app-wide toast covers the Sheet's card grid, and while it shows, the card under it can be neither
  tapped nor dragged (the first run of probe S).
- At 320 pt the toast pill is 160 px wide, so the import summary wraps to four lines and the success icon is about
  6 px (probe T).
- The one-at-a-time toast queue (`src/app/status/toasts.ts`, `ACTION_TOAST_MIN_MS` 8000 at
  `src/ui/overlays/ToastPill.tsx:28`). With another element's save toast in front, Delete's Undo still waits 5.5 to
  8 s (probes R3 and R4).

### Regressions (brief item 3)

Probe R, a temporary spec on `chromium-landscape`, deleted afterwards. The E2E's test 2 (`:210`, centre and
context-menu stamps) also passes on both engines.

- R1: a stamp from the toolbar with page 2 under the viewport centre lands on page 2, centred at (590, 410): dx 0 and
  dy 0 against the viewport centre.
- R2: a stamp from the canvas context menu, pressed at (320, 360), is centred on that point: dx 0 and dy 0.
- R3: Delete then Undo restores the records exactly (`[["Element 1","a0"],["Element 2","a1"]]`, deep-equal). The Undo
  toast showed after 5.5 s, behind the other element's save toast (the queue, above).
- R4: the same with another element's save toast queued: Undo after 8.0 s.
- R5: with the deleted element's own save toast on screen, the Undo toast replaced it after 392 ms (N1).

### UI (brief item 2)

- **Targets:** the E2E checks Close, Save selection, both colour radios, a card and its options button at 44×44 pt or
  more at 1024 pt (`:421-440`). Its sweep keeps the Popover or the Sheet inside the viewport at 11 widths from 320 to
  1366 pt, at heights 667 and 900 (`:442-457`). The chip is a `::before` with `pointer-events: none`, so the options
  button keeps its 44×44 pt hit area. Re-check 1's probe E measured every target at 320, 507, 820 and 1024 portrait
  and 1366 pt, and this round changes no layout.
- **Axe:** 0 violations in the E2E (the empty state, the card menu, the rename field, the Sheet at 320 pt and the
  Popover at 507, 1024 and 1366 pt, light and dark) and in probe T (the import toast). Axe did not run under Reduce
  Transparency.
- **Portrait and landscape:** the Sheet at 320×667 (E2E) and 320×800 (probes K and S), the Popover at 507×820 (E2E),
  and landscape at 1024×768, 1180×820 and 1366×1024.

Screenshots I inspected:

- Mine from the main spec (`SHOTS=1 NEN_TASK=b3e-recheck2`, `.shots/b3e-recheck2/`):
  `chromium-landscape-r1-drag-over.png` and `chromium-landscape-r1-drag-dropped.png`, the Sheet at 320 pt and the
  Popover at 507, 1024 and 1366 pt, in light and dark.
- My probe shots in the same folder: G0–G5 and S0–S2 (Chromium and WebKit), K (dense ink at 1024 and 320 pt, the
  dialog as shipped and with the tokens mapped, and Reduce Transparency in light and dark), R5 (the Undo toast) and T
  (the import toast).
- The fixer's ten in `.shots/b3e-fix2/`, which match mine.

What they show:

- Over the Popover the card's drag image moves across the page while the popover stays open. After the drop the stamp
  is selected where the pointer was, and the popover is closed. Over the Sheet the drag image passes the scrim, and the
  stamp lands under the pointer.
- The "…" reads well over sparse ink, including the fixer's zigzag, which leaves the corner clear. Over dense ink it is
  lost in both themes, and the faint square behind it is the chip's shadow (RC2-1). With the tokens mapped, the chip,
  the card frames and the dividers appear as designed.
- Under Reduce Transparency the page's ruling runs through the popover, and in dark mode the title, Close and the
  card names nearly vanish (RC2-1).
- The import toast is one line at 1024 pt. At 320 pt it is four lines in a narrow pill (older than B3e).
- At 320 pt the app-wide save toast covers the Sheet's grid (older than B3e).

### Probes

All probes were temporary specs, deleted after their runs; `git status` was clean afterwards.

| # | Probe | Result |
|---|---|---|
| G | Popover drag in Chromium and WebKit: mid-drag, a drop back on the dialog, Escape, a drop on the page, a drop beside the page, dark mode | Exact drop point, a clean restore in every case, and a backdrop tap still closes. OK, plus RC2-3 |
| S | Sheet drag at 320×800, Chromium and WebKit | Exact drop point; a cancelled drag stamps nothing and restores the scrim. OK |
| K | The options chip and the popover's surfaces over dense and sparse ink, at 1024 and 320 pt, light and dark; tokens as shipped and mapped; Reduce Transparency emulated (Chromium) | The chip is transparent, the surfaces are missing, and the popover is see-through under Reduce Transparency. DEFECT (RC2-1) |
| R1–R5 | Centre and context-menu stamps, Delete and Undo, toast timing | Exact positions and an exact restore; Undo after 392 ms behind its own save toast. OK |
| T | `.nenbackup` import with one new and one live element, then the same backup again, at 1024 and 320 pt | The counts are right; the copy is not. RC2-2 |
| — | `matchMedia('(prefers-reduced-transparency: reduce)')` support | Chromium 159 supports it; Playwright's WebKit 27.2 does not |

### Check results at `e0543a5`

No full CI, by the brief. The load average was about 12 to 45 on 8 cores. Logs are in `/tmp/nen-b3er/rc2-*.log` and
are not committed.

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0, max-warnings 0 |
| Targeted Vitest, `--maxWorkers=2`: `src/model`, `src/engine/elements`, `src/app/editor/elements`, `src/app/editor/selection`, `src/features/export/backup`, `src/app/sync/versions`, `src/ui/strings` | 31 files, 311/311 passed |
| `npm run build` | exit 0 |
| `npm run check:bundle` | PASS. Library entry 190.5 KB gz (unchanged), editor chunk 187.0 KB gz (+0.2 KB over `77c8c12`), precache 6.15 MB (320 files). Lazy `ElementsPopover` 10.06 KB raw, 3.94 KB gz. |
| `npm run check:dist` | PASS, 324 files |
| `npm run build:e2e` | exit 0 |
| `e2e/b3e-elements.spec.ts`, `chromium-landscape`, `--workers=2`, `SHOTS=1 NEN_TASK=b3e-recheck2` | 4/4 passed, 33.4 s |
| The same spec, `webkit-landscape`, under `nice -n 10` | 4/4 passed, 1.4 min |
| `e2e/b11v-versions-backup.spec.ts`, `chromium-landscape` | 2 passed and 1 skipped (its `@layout` test runs only on `webkit-slim`, `:371`), 19.5 s |
| `git merge-tree --write-tree Kav1n/train-9-stage e0543a5` | Clean, exit 0. The train 9 head is `63cc156`. |

**Strings and TS2590.** The round adds three keys, all to the lazy `versionsStrings` map
(`src/app/sync/versions/strings.ts:61-69`), and none to `en.ts`, `editor.ts` or the `StringKey` union
(`git diff 77c8c12 e0543a5 -- src/ui/strings` is empty). It does not grow the union behind TS2590. Typecheck the merged
train once anyway.

### For KNOWN_ISSUES (ready to paste)

RC2-1 needs code before the merge. Paste its line only if the coordinator decides to merge without the fix. The other
lines need no code before the merge. Re-check 1's R1, R3, N1, N2 and N4 lines are no longer needed, and R2 is part of
RC2-1's line.

```markdown
- (B3e) `src/app/editor/elements/ElementsPopover.module.css` uses 13 undefined design tokens (`--surface-elevated`,
  `--border-hairline`, `--radius-pill`, `--type-caption-*` and others), so the options chip is transparent and the "…"
  is lost over dense ink (WCAG 2.2 SC 1.4.11), the cards and dividers have no fill or border, and under the system
  Reduce Transparency setting (Chromium) the popover is see-through, with illegible text in dark mode (WCAG 2.2
  SC 1.4.3) (B3e re-check 2, RC2-1).
- (B3e) The `.nenbackup` import summary's element clause reads "Imported 2 notebooks. · 1 elements imported, 1
  skipped": no singular, a period before the middle dot, and a translated sentence inside another
  (`src/app/sync/versions/strings.ts:61-69`) (B3e re-check 2, RC2-2).
- (B3e) In Chromium, dropping an Elements card on the grey area beside the page is accepted but stamps nothing and
  says nothing, because the viewport's `dragover` accepts the drag everywhere (B3e re-check 2, RC2-3).
- (B3e) Drag tests: the real-drag E2E checks the drop point loosely (`bounds.y > 80`) and has no Escape, Sheet or
  backdrop-restore case; the unit test does not pin the capture phase; no test checks computed styles or tokens (B3e
  re-check 2, RC2-4).
- (B3e) The fix round 2 part of `docs/notes/B3e.md` quotes four test titles that differ from the code, a stale failure
  line (`:631` for `:658`), and `--border-subtle` for the chip, which uses the undefined `--border-hairline` (B3e
  re-check 2, RC2-5).
- (B3e) The `.nenbackup` Elements tests have no 0-stroke skip case and no 4 MiB case, and `elementsSkipped` does not
  separate id collisions from 0-stroke records (B3e re-check 1, N3).
- (B3e) The Elements popover's read-only state checks the current page, while a stamp targets the page under the
  viewport centre or the menu point; when only one of them is read-only, the cards and the result disagree (B3e
  re-check 1, N5).
- (B3e) Scope marker: `src/model/accessors.test.ts:6` imports `fcRuns` outside the B3e region (B3e re-check 1, N6).
- (B3e) Untested: Reduced Motion, focus return, editing after a stamp and a real lasso drag; the "Element 1 in full"
  check sees horizontal overflow only (B3e re-check 1, N7).
```

### Unverified

- Drag and drop on a real iPad: whether a finger or the Pencil starts a card drag, and whether the stamp lands where
  it lifts.
- Escape-cancel in real Safari. Playwright's WebKit cancels; on an iPad only a hardware keyboard sends Escape.
- `prefers-reduced-transparency` in iPadOS Safari, which decides whether RC2-1's see-through popover reaches iPad
  users.
- VoiceOver reading of the import summary and the Undo toast.
- Reduced Motion at run time.
- The import toast in dark mode at 1024 pt: it had gone before the screenshot.

## Re-check 3 (2026-12-09)

VERDICT: FIX NEEDED

- **Reviewer:** Antigravity on Claude Opus 5.5. The fixer was gemini-4-neon, so this is a different model family.
- **Change re-checked:** fix round 3 on `Kav-1n/b3e-elements` at `dbecb6e`, that is `git log --first-parent
  76dfe0b..dbecb6e`: eight commits and no merges. They are `45b38ed` (RC2-1), `44572e8` (RC2-2), `83f189e` (RC2-3,
  RC2-4, N6 and RC2-5), `918b2f3` (E2E), `f234bc0` (the guard reads files through `@/test/nodeFs`), `1e4afe4`
  (typing), `0ae4311` (lint) and `dbecb6e` (the fixer's note); 10 files, +571/−91. Outside B3e's own files the round
  changes `src/app/sync/versions/backupJobs.ts`, `backupJobs.test.ts` and `strings.ts`, inside the E6 exception and
  its `// B3e (E6)` markers, and `src/model/accessors.test.ts` (N6's marker).
- **Counts (new findings):** 0 blocker, 1 major, 0 minor, 4 nit. Still open from re-check 1: N3, N5 and N7, which
  this round did not touch. What is left of RC2-4 is part of RC3-2.

RC2-1, RC2-2 and RC2-3 are fixed, each with a test that fails on the old source, and RC2-5 and N6 are fixed in the
note and the markers. The popover now uses defined tokens: the "…" chip is an opaque circle with a ring, and the
glyph has 13.54:1 against it in light and 11.63:1 in dark over dense ink; the cards, wells, dividers, title and names
have their designed fills, borders and type. The import summary is now made of whole sentences with one and many
forms, and a drop beside the page is no longer accepted. RC2-4 is mostly fixed: the E2E checks the drop point within
4 px, the unit test pins the capture phase, and two E2E checks read computed styles. Escape, the Sheet and the
backdrop restore are still covered only by my probes, and the dark Reduce Transparency assertion accepts the glass it
is meant to rule out (RC3-2). I found no regressions: real drags from the Popover and from the 320 pt Sheet stamp
exactly at the drop point in Chromium and WebKit, the backdrop comes back after `dragend`, after Escape and on
unmount, tap-to-stamp at the viewport centre and at the menu point is exact, Delete's Undo restores exactly, and the
merge with train 9 is clean. One new major: below 507 pt the card's options menu opens behind the Sheet, so Rename,
Move earlier, Move later and Delete cannot be reached by touch (RC3-1). It has been there since B3e's first commit,
and my first review and re-checks 1 and 2 missed it. RC3-1 needs code before the merge. The nits can go to
KNOWN_ISSUES with the lines at the end of this section, together with a D4 line for a token quirk outside B3e.

### Items

"Confirmed" means I put back the `76dfe0b` version of the source the test covers (`git show 76dfe0b:<file> > <file>`),
ran the test, saw it fail with the message shown, and restored the file with `git checkout -- <file>`. Line numbers
are at `dbecb6e`. `elements.test.tsx` and `cssTokens.test.ts` are in `src/app/editor/elements/`, and "the E2E" is
`e2e/b3e-elements.spec.ts`.

| # | Item | Status | Test | Failure confirmed |
|---|---|---|---|---|
| RC2-1 | Major: 13 undefined design tokens in the popover's CSS | Fixed | `cssTokens.test.ts:24` ("declares every fallback-free var(--x) in src/app/editor/elements/**/*.css in tokens.css") and `:58` ("does not override prefers-reduced-transparency locally (global tokens.css handles it)"). The E2E reads the chip's computed style at 1024 pt (`:449-509`) and the popover's under emulated Reduce Transparency (`:514-570`). | Yes, with `76dfe0b`'s `ElementsPopover.module.css`: `:55` fails with `expected [ …(13) ] to deeply equal []`, listing the 13 tokens, and `:65` fails on the local media query. Mutations below. |
| RC2-2 | Minor: the import summary's element clause | Fixed | `src/app/sync/versions/backupJobs.test.ts:345` ("formats singular and plural element counts as whole sentences without spliced punctuation (B3e R3, RC2-2)") and the E2E toast test (`:612`), which expects "Imported 1 notebook and 1 element (1 skipped)." at `:667` | Yes, with `76dfe0b`'s `backupJobs.ts` and `strings.ts`: at `:351` it expected "Imported 2 notebooks and 1 element (1 skipped)." and received "Imported 2 notebooks. · 1 elements imported, 1 skipped". |
| RC2-3 | Nit: a drop beside the page is accepted and does nothing | Fixed | `elements.test.tsx:640` ("stamps on capture-phase viewport drop targeting .world (sibling of .overlay) and rejects dragover off-page (R1, RC2-3, RC2-4)"), whose first part (`:660-668`) sends a `dragover` with no page under it | Yes, with `76dfe0b`'s `extension.ts`: `expected true to be false` at `:667`. Deleting only the new `pageAt` check (`extension.ts:328-333`) fails the same way. In probe G4 neither engine fires `drop` beside the page. |
| RC2-4 | Nit: test gaps around the drag | Mostly fixed; the rest is in RC3-2 | The E2E's drop-point check (`:321-346`) asserts the stamp's centre within 4 px of the drop point (`:344-345`). `elements.test.tsx:647-652` stops bubbling at `.world`, so `:677` passes only with capture-phase listeners. Computed styles: as for RC2-1. | The capture pin, by mutation: `false` for `true` at `extension.ts:355-356` fails `:677` with `expected false to be true`. I did not mutate the 4 px check; probe G3 measures the same point (dx 0.0, dy 0.0). |
| RC2-5 | Nit: the fixer's note was inaccurate in places | Fixed | n/a (note) | Read: the fix round 2 part (`docs/notes/B3e.md:207-219`) now matches the code. This round's part has two new inaccuracies (RC3-4). |
| N6 | Scope markers | Fixed | n/a | Read: `src/model/accessors.test.ts:6-8` is `// region B3e`, the `fcRuns` import and `// endregion B3e`. |

**Mutations for RC2-1.** Each ran only `cssTokens.test.ts` and was restored; `git status` was clean afterwards.
`ElementsPopover.module.css` is the only CSS file in `src/app/editor/elements` today.

- One undeclared token, `.zzProbe { color: var(--nen-undeclared-x); }` appended to `ElementsPopover.module.css`,
  fails `:55` with "ElementsPopover.module.css: --nen-undeclared-x".
- The same kind of rule in a new nested file, `src/app/editor/elements/zz/probe.module.css`, fails `:55`, so the scan
  is recursive. An `@media (prefers-reduced-transparency: reduce)` block in that file fails `:65`.
- `var(--nen-undeclared-z, red)` passes, by design: the pattern at `:46` matches only a `var()` without a fallback.
- A custom property declared and used in the same file (`--local-gap: 4px; padding: var(--local-gap);`) fails,
  because the guard collects declarations from `src/design/tokens.css` only (`:29-35`). That is a false positive
  (RC3-2).
- Outside the folder, `src/app/editor/tools/ui/ToolsUi.module.css` and
  `src/app/library/smartViews/SmartViews.module.css` still use undeclared tokens, and the guard passes: it reaches
  nothing outside `src/app/editor/elements`.

### Drag pass-through (brief item 3)

Probe G ran on the Popover at 1180×820 in Chromium and WebKit, with the same results in both unless stated. Probe S
ran on the Sheet at 320×800 in both. Both were temporary specs, deleted afterwards.

| Case | Result |
|---|---|
| Mid-drag | The backdrop has `pointer-events: none`, inline and computed, and `html` has `data-elements-dragging="true"`. |
| G1: drop back on the dialog | Nothing stamped (1 stroke before and after), and the popover stays open. After `dragend` the inline style is empty, the computed value is `auto` and the attribute is gone. None of the 7 `dragover` events that reached the window had been accepted. |
| G2: Escape mid-drag | Everything is restored, nothing stamps on release, and the popover stays open. G2b: a backdrop tap then closes it, with no stamp. |
| G3: drop on the page at (420, 470) | One stamp, centred on the drop point (dx 0.0, dy 0.0, zoom 1.834), and the popover closes. The unmount cleanup leaves no attribute behind. G3b: reopened, a backdrop tap closes it, with no stamp. |
| G4: drop on the grey area beside the page, at (22, 492) | Neither engine fires `drop` there now, and no `dragover` there is accepted (RC2-3 fixed). Nothing stamps, the backdrop is restored, and the popover stays open. |
| G5: cancelled drag in dark mode | Restored |
| S: the Sheet at 320×800 | Mid-drag the scrim has `pointer-events: none`. A drop stamps exactly at (160, 326) (dx 0, dy 0, zoom 0.497) and the Sheet closes. A cancelled drag in dark mode stamps nothing, restores the scrim and leaves the Sheet open, and a scrim tap closes it. |

On `drop`, WebKit reports `dropEffect` `none` where Chromium reports `copy`. The stamp lands in both, so I accept it.

### New findings

#### RC3-1. Major: below 507 pt the card's options menu opens behind the Sheet

- **Files:** `src/app/editor/elements/ElementsPopover.tsx:539-552` (the menu's position, set on click) and `:593-614`
  (the menu, portalled to `document.body`), and `ElementsPopover.module.css:209-212` (`.menuFloat`:
  `position: fixed; z-index: var(--z-popover)`). The Sheet's scrim has `z-index: var(--z-sheet)`
  (`src/ui/overlays/Overlays.module.css:1-7`), and `src/design/tokens.css:219-220` sets `--z-popover: 50` and
  `--z-sheet: 60`. The menu code is from B3e's first commit (`9062eef`; `git log -S menuFloat` finds no other).
- **What is wrong:** below 507 pt (`src/ui/overlays/Popover.tsx:55`) the Elements popover is a Sheet inside a scrim
  at z 60, and the card's menu is a fixed layer at z 50, so the menu opens behind the scrim. From 507 pt up the
  popover is itself at z 50 and the menu comes later in the DOM, so it shows.
  - Rename…, Move earlier, Move later and Delete cannot be reached by touch or mouse at 320, 375 and 506 pt: narrow
    Split View and Slide Over, which AGENTS.md requires. Stamp still works by tapping or dragging the card.
  - The menu stays open but cannot be seen, so the tap seems to do nothing.
  - The keyboard path works: focus moves into the menu, so a hardware keyboard reaches every item. The menu is outside
    the Sheet, which has `aria-modal="true"`, so VoiceOver may skip it or read items that are not on screen
    (**unverified**).
  - The clamp at `:546` assumes a 220 px menu and a 16 px margin, but the menu is 242 px wide. Once it shows, it would
    span x 107–349 at 320 pt and x 146–388 at 375 pt, past the right edge.
- **Evidence:** probe M, Chromium, two elements, light theme.
  - At 320×800, 375×800 and 506×900 the Sheet has `aria-modal="true"`, and `elementFromPoint` at the centre of each
    of the 5 items returns something else. At 320 pt: Stamp hits the Sheet's controls row, Rename… its `_controls`
    block, Move earlier the "Options for Element 2" button, Move later Element 2's thumbnail, and Delete a card
    footer.
  - At 507 and 1024 pt (the Popover) every item hits itself.
  - A real tap at Rename…'s centre (228, 633) at 320 pt opens no rename field. The menu stays open and hidden, the
    Sheet stays open, and the colour radios are unchanged.
  - Keyboard: focus starts on Stamp, ArrowDown moves to Rename…, and Enter opens the rename field, focused.
  - Probe U's rename step at 320 pt timed out after 420 s, with Playwright reporting that
    `<div class="_controls_yz4la_32">` intercepts pointer events.
  - Screenshots in `.shots/b3e-recheck3/`: `probe-chromium-M-320-menu-open.png`, `-375-menu-open.png` and
    `-506-menu-open.png` show the Sheet as if no menu were open, with only a dimmed sliver of the menu past the
    Sheet's edge, under the scrim. `probe-chromium-M-507-menu-open.png` shows the menu over the Popover, as designed.
    `probe-chromium-M-320-after-tap-rename.png` shows the Sheet unchanged after the tap.
- **Why major:** four of the card's five actions cannot be reached by touch in a layout the product requires, and
  nothing tells the user why. It is not a blocker: no data is at risk, Stamp and drag work, and a keyboard reaches
  every item.
- **My part in it:** my first review and re-checks 1 and 2 missed it. The E2E opens the card menu only at the default
  1180 pt (`:393-401`), and axe cannot see stacking.
- **Suggested fix:**
  - Render the menu inside the dialog element (the Sheet or the Popover), which also keeps it inside the
    `aria-modal` dialog. Failing that, give it a layer above `--z-sheet` and below `--z-toast` (70); the z scale is
    generated from `docs/design/tokens.json`.
  - Clamp with the menu's measured size and the 20 pt edge band (`edgeBand`, `src/design/tokens.ts:453`) instead of
    220 and 16.
  - Add an E2E at 320 pt that opens the menu, uses real clicks on Rename… and Delete, and checks that the menu is
    inside the viewport.

#### Nits

- **RC3-2. Test gaps.**
  - The dark Reduce Transparency assertion (`:555-559`) passes when `bgAlpha === 1 || bgImage !== 'none'`, so it
    accepts the translucent glass it is meant to rule out, and it passes today with the glass (D4, below). No E2E
    turns on the in-app Reduce transparency setting.
  - The chip check runs at 1024 pt only, takes the glyph colour from `btn.color`, and ignores alpha in the contrast.
  - The token guard reads declarations from `src/design/tokens.css` only, so a custom property declared in the module
    fails it (a false positive), and it skips a `var()` with a fallback, by design.
  - `elements.test.tsx:668` checks the mock's starting `dropEffect`, `none`; it adds little to `:667`.
  - No E2E presses Escape mid-drag, drags from the Sheet, or checks that the backdrop's `pointer-events` come back;
    probes G and S cover them by hand.
  - No test opens the card menu below 507 pt (RC3-1).
- **RC3-3. The popover can end flush with the window's right edge.** `src/ui/overlays/Popover.tsx:196` passes a width
  of 320 to `computePopoverPosition`, but the Elements popover is 340 pt wide (`ElementsPopover.module.css:4`), so when
  the right-edge clamp (`Popover.tsx:93`) engages, it leaves 0 pt instead of the 20 pt edge band. I saw it after the
  window narrowed with the popover open, as the E2E does (1180, then 320, then 507 pt): x 167–507 in
  `chromium-landscape-507-popover-dark.png`. Opened from More options at 507 to 1366 pt, the right gutter was 27 to
  65 pt (probe W). Pass the measured width, or make the two widths agree.
- **RC3-4. Two claims in the fixer's note are wrong.** `docs/notes/B3e.md:278` says the E2E verified an
  "opaque/non-see-through background" under Reduce Transparency in both themes, and `:310` calls the dark one
  "solid/opaque dark glass". In dark mode under the system setting the popover keeps the 90% and 87% alpha gradient
  with a 22 px blur (probe RT, case B; the fixer's own `chromium-landscape-1024-reduced-transparency-dark.png` looks
  the same as plain dark). `:273` describes it correctly, as 90% opaque glass, and points to D4a.
- **RC3-5. UI polish.**
  - The import toast can break inside the parenthesis: "(1" ends one line and "skipped)." starts the next in
    `chromium-landscape-rc2-import-toast-light.png`. A no-break space in the twelve strings would keep "(1 skipped)"
    together.
  - The rename field is 32 pt high (`.renameInput`, `min-block-size: 2rem`, `ElementsPopover.module.css:190-197`). It
    is focused when it opens, so nobody has to hit it, but tapping back into it is a 32 pt target, under the project's
    44 pt minimum (it meets WCAG 2.2 SC 2.5.8's 24 px).

**Accepted, not counted.**

- The chip's fill equals the well's, so its edge has 1.44:1 (light) and 1.1:1 (dark) against the well. The glyph,
  which is what identifies the button, has 13.54:1 and 11.63:1, and the ring and shadow mark the chip.
- WebKit's `dropEffect` `none` on `drop` (above), and the dialog's inline `pointer-events: auto` (re-check 2).

**Outside B3e, not counted (D4).** `src/design/tokens.css` is generated from `docs/design/tokens.json`
(`npm run tokens`). Its `prefers-reduced-transparency` block (`:613-624`) and its `prefers-contrast: more` block
(`:635-649`) select `:root`, `[data-theme='light']` and `[data-theme='dark']`, all at specificity (0,1,0). The system
dark rule, `@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) … }` (`:341-342`), is (0,2,0), so it
wins whenever the system appearance is dark and the theme is System (no `data-theme`,
`src/app/theme/applyTheme.ts:16-17`) or Dark.

- Reduce Transparency (probe RT, Chromium, emulated through CDP): the popover keeps the dark glass (`--glass-bg` at
  `:394`, 0.9 and 0.87 alpha with `blur(22px) saturate(170%)`), and `--bg-scrim` stays `rgba(8, 7, 13, 0.65)` (`:352`)
  instead of the opaque RT scrim. With a light system appearance the swap works (solid `#f2effa`).
- Increase Contrast: under the same conditions `--border-subtle`, `--text-secondary` and `--focus-ring` keep their
  dark values (`#322f3f`, `#beb8cf` and `#bca5f2`) instead of the high-contrast ones. The overlays' own rule
  (`src/ui/overlays/Overlays.module.css:528`) still makes the popover's surface solid. With a light system appearance
  the high-contrast tokens apply, also with the theme Dark (case J).
- The in-app Reduce transparency setting (`:626`, specificity (0,3,0)) wins in every case I tried.
  `:root[data-contrast='more']` (`:651`) would win too, but only B15's bridge sets it; `applyTheme` does not.
- Reach on iPad: MDN lists no Safari support for `prefers-reduced-transparency`
  (https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-transparency), so the first half may not
  reach iPad users, while Safari supports `prefers-contrast`
  (https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-contrast), so the second half likely does. Both
  are **unverified** on a device.
- The fixer flagged the first half for D4a (`docs/notes/B3e.md:273`, and the comment at
  `e2e/b3e-elements.spec.ts:555-556`). A fix belongs in the token generator: give both blocks at least (0,2,0), for
  example by adding `:root:not([data-theme='light'])` to their selector lists (they come later in the file, so they
  then win), and regenerate.

**Older than B3e, not counted.**

- At 320 pt the app-wide save toast covers the Sheet's cards (`chromium-landscape-320-sheet-light.png`), as in
  re-check 2.
- At 320 pt the toast pill is 160 pt wide, so the one-element import summary takes four lines (160×86 pt), with a
  tiny success icon (probe T).
- The one-at-a-time toast queue (re-check 2).

### Regressions (brief item 3)

Probes R, G and S, temporary specs on `chromium-landscape` (G and S also on `webkit-landscape`), deleted afterwards.
The E2E's five tests pass on both engines, and `e2e/b11v-versions-backup.spec.ts` passes on Chromium.

- R1: a tap on a card, with page 2 under the viewport centre, stamps on page 2, centred at (590, 410): dx 0.0 and
  dy 0.0 against the viewport centre.
- R2: a stamp from the canvas context menu, pressed at (320, 360), is centred on that point: dx 0.0 and dy 0.0.
- R3: Delete then Undo restores the records exactly: `[["Element 1","a0"],["Element 2","a1"],["Element 3","a2"]]`,
  deep-equal before and after.
- Drags (G and S, above): exact drop points from the Popover and from the 320 pt Sheet in both engines; the backdrop
  or scrim comes back after `dragend`, after Escape and on unmount; a drop beside the page stamps nothing.

### UI (brief item 2)

- **Targets:** probe U measured every button and radio in the dialog at 1366×1024, 1024×1366, 1024×768, 768×1024,
  507×1024 and 320×800, light and dark: all are 44×44 pt or more (6 to 8 per view). The options chip is a `::before`
  with `pointer-events: none`, so the options button keeps its 44×44 pt hit area. The rename field, shown only while
  renaming, is 32 pt high (RC3-5).
- **Axe:** 0 violations in every probe view (U, US, T, and RT cases A, B, H and in-app) and in the E2E. The Popover
  views report one incomplete colour-contrast result each, which I checked by measuring the colours (below); the Sheet
  views report none.
- **Portrait and landscape:** probe U covers 1366×1024 and 1024×768 landscape, 1024×1366 and 768×1024 portrait, and
  the 507 and 320 pt Split View and Slide Over widths, in light and dark, with dense ink. The dialog is in view with no
  horizontal overflow in each: the Popover is 340×338 pt (at x 523, 352, 352, 224 and 94; at 507 pt opened through the
  `elements.open` action, without an anchor), and the Sheet at 320 pt is 280×360 pt at y 416. Probe US repeats
  1024×768 and 320×800 with sparse ink. The E2E's sweep keeps the dialog inside the viewport at 11 widths from 320 to
  1366 pt (`:595-605`).

Surfaces over dense ink (probe U, 1024 pt unless stated; contrast ratios are WCAG):

| Surface | Light | Dark |
|---|---|---|
| Options chip | `rgb(252, 251, 254)`, opaque, 1 px solid `rgb(214, 210, 227)` border, full radius, 28×28 pt | `rgb(43, 41, 54)`, opaque, 1 px `rgb(50, 47, 63)` border |
| "…" against the chip | 13.54:1 | 11.63:1 |
| Card | `rgb(240, 238, 247)`, `rgb(214, 210, 227)` border | `rgb(29, 28, 36)` |
| Thumbnail well | `rgb(252, 251, 254)` | `rgb(43, 41, 54)` |
| Dividers | `rgb(214, 210, 227)` | `rgb(50, 47, 63)` |
| Card names | 12/15.6 px, weight 500, 0.12 px tracking (the caption tokens), not clipped; 15.32:1 against the card | Same type; 15.34:1 |
| Title | 17/22.95 px, weight 600 (the headline tokens); the Sheet's own title is 20/26 px | Same |
| Card hover | `rgb(147, 115, 209)` border, 3.26:1 against the card; border and background ease over 0.175 s (the micro tokens) | `rgb(188, 165, 242)`, 7.88:1 |
| Rename field | 85×32 pt, focused, 1 px `rgb(147, 115, 209)` border (3.63:1 against the field), text 17.08:1, 2 px solid `rgb(113, 81, 184)` focus outline | Text 12.95:1, border 6.65:1 |

Reduce Transparency and Increase Contrast (probe RT, Chromium, at 1024 pt; the media features emulated through CDP):

| Case | Setup | Popover |
|---|---|---|
| A | Reduce Transparency, light | Solid `#f2effa`, no blur |
| B | Reduce Transparency, dark system appearance, theme System | Glass: the 0.9 and 0.87 alpha gradient with `blur(22px) saturate(170%)` (D4) |
| C | Reduce Transparency, dark system appearance, theme Dark | Glass (D4) |
| F, G | No emulation, dark and light | Glass, as designed |
| H | Increase Contrast, dark system appearance | Solid `rgb(25, 24, 32)` surface, but `--border-subtle`, `--text-secondary` and `--focus-ring` keep their dark values (D4) |
| I | Increase Contrast, light | The high-contrast tokens apply: `#191820` borders and text, focus ring `#5e40a3`, white surface |
| J | Increase Contrast, light system appearance, theme Dark | The high-contrast dark tokens apply: `#191820` surface, `#f5f3fa` text, focus ring `#d4c4fa` |
| In-app | Settings, Reduce transparency switched on (`settings-row-reduce-transparency`) | Solid: `#f2effa` in light, `#2a2736` in dark and with the theme Dark under a light system appearance |

Cases D and E only repeated A and B, because `applyTheme` removed the `data-theme` I had set by hand.

Import toast (probe T, Chromium; axe on the toast found no violations in any case, and the library held 3 elements
after the import):

| Case | Text | Layout |
|---|---|---|
| Several elements, 1180 pt (the default; the file names say 1024), light and dark | "Imported 2 notebooks and 2 elements (1 skipped)." | One line, a 391×44 pt pill, `aria-live="polite"` |
| One element, 320 pt, light and dark | "Imported 2 notebooks and 1 element (2 skipped)." | Four lines in a 160×86 pt pill (older than B3e) |
| Skips only, 320 pt, light | "Imported 2 notebooks. 3 elements skipped." | — |

Screenshots: `.shots/b3e-recheck3/` holds 71, 13 from the main spec (`SHOTS=1 NEN_TASK=b3e-recheck3`) and 58 from my
probes (G3–G5 and S1–S3 in both engines; M; RT A–J and in-app; T; U at six sizes plus hover and rename; US; W). The
ones I did not view are covered by the measurements above. I viewed:

- From the main spec: `chromium-landscape-1366-popover-light.png`, `chromium-landscape-507-popover-dark.png`,
  `chromium-landscape-320-sheet-light.png` and `chromium-landscape-rc2-import-toast-light.png`.
- From my probes: `probe-chromium-G5-mid-drag-dark.png`; `probe-chromium-M-320-menu-open.png`, `-375-menu-open.png`,
  `-506-menu-open.png`, `-507-menu-open.png` and `-320-after-tap-rename.png`; `probe-chromium-RT-B-rt-dark-noattr.png`
  and `probe-chromium-RT-inapp-dark.png`; `probe-chromium-T-one-320-light.png`; `probe-chromium-U-320x800-dark.png`
  and `probe-chromium-U-rename-1024-dark.png`; `probe-chromium-US-1024x768-L-light.png`.
- From the fixer's 17 in `.shots/b3e-fix3/`: the 1024 pt Popover in light and dark, the Reduce Transparency dark
  shot, the 320 pt Sheet and the import toast.

What they show:

- The popover now matches the design in both themes: framed cards on the tinted surface, white or dark wells,
  dividers, the caption-sized names and the headline title. Over the dense hatch the "…" sits on its own circle and
  stays legible, in light and dark and at 320 pt; over a single stroke the chip is a quiet circle with a ring.
- In dark mode the thumbnails draw black ink light on the dark well, while the page stays white.
- Mid-drag in dark mode the popover stays open over the page; the native drag image does not show in screenshots.
- Under emulated Reduce Transparency in dark mode (theme System) the popover still shows the glass, like plain dark
  (D4); with the in-app setting it is a solid dark surface.
- Below 507 pt the card menu is hidden behind the Sheet (RC3-1); at 507 pt it shows over the Popover.
- At 507 pt, after the window narrowed with the popover open, the popover touches the right edge (RC3-3).
- The import toast breaks inside "(1 skipped)" (RC3-5); at 320 pt the one-element toast is a narrow four-line pill,
  and the app-wide save toast covers the Sheet's cards (both older than B3e).

### Probes

All probes were temporary specs, deleted after their runs; `git status` was clean afterwards.

| # | Probe | Result |
|---|---|---|
| G | Popover drag in Chromium and WebKit: mid-drag, a drop back on the dialog, Escape, a drop on the page, a drop beside the page, dark mode | Exact drop point, a clean restore in every case, nothing accepted beside the page, and a backdrop tap still closes. OK |
| S | Sheet drag at 320×800, Chromium and WebKit | Exact drop point; a cancelled drag stamps nothing and restores the scrim. OK |
| R1–R3 | Centre and context-menu stamps, Delete and Undo | Exact positions and an exact restore. OK |
| T | `.nenbackup` import with several elements, one element and skips only, light and dark | Whole sentences with one and many forms. OK, plus RC3-5 |
| U | Dense ink at six sizes, light and dark: geometry, targets, surfaces, type, hover, the rename field, axe | As designed, every target at 44 pt or more; the rename step at 320 pt timed out (RC3-1). OK, plus RC3-1 and RC3-5 |
| US | Sparse ink at 1024×768 and 320×800, light and dark | The chip is a quiet circle with a ring and a shadow. OK |
| RT | Reduce Transparency and Increase Contrast, emulated and in-app, light and dark, theme System and Dark | The in-app setting works; the media queries lose to the system dark rule. D4, outside B3e |
| W | The popover opened from More options at 507, 600, 768, 1024 and 1366 pt | Right gutter on open: 65 pt at 507, 62 at 600, and 27 at 768, 1024 and 1366; 0 only after a resize. RC3-3 |
| M | The card's options menu at 320, 375, 506, 507 and 1024 pt: hit tests, a real tap, the keyboard | Behind the Sheet below 507 pt. DEFECT (RC3-1) |

### Check results at `dbecb6e`

No full CI, by the brief. The load average was about 34 to 51 on 8 cores, and 15 GB of disk was free. Logs are in
`/tmp/nen-b3er/rc3-*.log` and are not committed.

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0, max-warnings 0 |
| Targeted Vitest, `--maxWorkers=2`: `src/model`, `src/engine/elements`, `src/app/editor/elements`, `src/app/editor/selection`, `src/features/export/backup`, `src/app/sync/versions`, `src/ui/strings` | 32 files, 313/313 passed (re-check 2: 31 files and 311 tests; the new file is `cssTokens.test.ts`) |
| `npm run build` | exit 0 |
| `npm run check:bundle` | PASS. Library entry 190.5 KB gz and editor chunk 187.0 KB gz, both unchanged from `e0543a5`; precache 6.16 MB (320 files) |
| `npm run check:dist` | PASS, 324 files, CSP verified |
| `npm run build:e2e` | exit 0 |
| `e2e/b3e-elements.spec.ts`, `chromium-landscape`, `--workers=2`, `SHOTS=1 NEN_TASK=b3e-recheck3` | 5/5 passed, 41.5 s |
| The same spec, `webkit-landscape`, under `nice -n 10` | 5/5 passed, 2.3 min |
| `e2e/b11v-versions-backup.spec.ts`, `chromium-landscape` | 2 passed and 1 skipped (its `@layout` test runs only on `webkit-slim`), 16.2 s |
| `git merge-tree --write-tree Kav1n/train-9-stage dbecb6e` | Clean, exit 0. The train 9 head is now `c8ac422` (it was `d38dd7e` when I started, also clean). Since the merge base `8264ff1` train 9 changes 8 files (+636/−7): seven E2E files and one note, none under `src/`. |

**Strings and TS2590.** The round replaces the three element-clause keys with twelve whole-sentence keys in the lazy
`versionsStrings` map (`src/app/sync/versions/strings.ts:63-96`, net +9), and adds none to `en.ts`, `editor.ts` or the
`StringKey` union (`git diff 76dfe0b dbecb6e -- src/ui/strings` is empty). Train 9 changes nothing under `src/`. So
the composition does not grow the union behind TS2590. Typecheck the merged train once anyway.

### For KNOWN_ISSUES (ready to paste)

RC3-1 needs code before the merge. Paste its line only if the coordinator decides to merge without the fix. The other
lines need no code before the merge. Re-check 2's RC2-1 to RC2-5 lines and re-check 1's N6 line are no longer needed.
The D4 line is for the tokens owner and does not block B3e.

```markdown
- (B3e) Below 507 pt the Elements card's options menu opens behind the Sheet (`.menuFloat` at `--z-popover` 50, the
  Sheet's scrim at `--z-sheet` 60), so Rename, Move earlier, Move later and Delete cannot be reached by touch in
  narrow Split View or Slide Over; a hardware keyboard still reaches them, and the menu's clamp assumes 220 px for a
  242 px menu (B3e re-check 3, RC3-1).
- (B3e) Elements tests: the dark Reduce Transparency E2E assertion accepts the glass, and no E2E turns on the in-app
  setting; the chip check runs at 1024 pt only and ignores alpha; the CSS token guard reads only `tokens.css`, so a
  module-local custom property fails it; no E2E covers Escape mid-drag, a drag from the Sheet, the backdrop restore or
  the card menu below 507 pt (B3e re-check 3, RC3-2).
- (B3e) When its right-edge clamp engages, the Elements popover ends flush with the window's edge, because
  `src/ui/overlays/Popover.tsx:196` positions it as 320 pt wide while it is 340 pt (B3e re-check 3, RC3-3).
- (B3e) `docs/notes/B3e.md:278` and `:310` call the dark Reduce Transparency popover opaque; it keeps the 90% and 87%
  alpha glass with a 22 px blur (B3e re-check 3, RC3-4).
- (B3e) The import summary toast can break inside "(1 skipped)", and the Elements rename field is 32 pt high, under
  the 44 pt minimum (B3e re-check 3, RC3-5).
- (B3e) The `.nenbackup` Elements tests have no 0-stroke skip case and no 4 MiB case, and `elementsSkipped` does not
  separate id collisions from 0-stroke records (B3e re-check 1, N3).
- (B3e) The Elements popover's read-only state checks the current page, while a stamp targets the page under the
  viewport centre or the menu point; when only one of them is read-only, the cards and the result disagree (B3e
  re-check 1, N5).
- (B3e) Untested: Reduced Motion, focus return, editing after a stamp and a real lasso drag; the "Element 1 in full"
  check sees horizontal overflow only (B3e re-check 1, N7).
- (D4) `src/design/tokens.css` (generated from `docs/design/tokens.json`): the `prefers-reduced-transparency` block
  (`:613-624`) and the `prefers-contrast: more` block (`:635-649`) use (0,1,0) selectors, so under a dark system
  appearance the (0,2,0) system-dark rule (`:341-342`) wins when the theme is System or Dark: the glass stays (about
  90% alpha, 22 px blur), the scrim stays translucent, and the high-contrast border, text and focus-ring overrides are
  lost. The in-app Reduce transparency setting works. Safari lacks the Reduce Transparency media feature (MDN;
  unverified on iPad) but supports `prefers-contrast` (B3e re-check 3).
```

### Unverified

- Drag and drop on a real iPad: whether a finger or the Pencil starts a card drag, and whether the stamp lands where
  it lifts.
- Escape-cancel in real Safari. Playwright's WebKit cancels; on an iPad only a hardware keyboard sends Escape.
- `prefers-reduced-transparency` and `prefers-contrast` in iPadOS Safari, which decide whether D4 reaches iPad users.
- VoiceOver on the import summary, the Undo toast and the card menu outside the `aria-modal` Sheet.
- Reduced Motion at run time.
- Renaming at 320 pt by touch, which RC3-1 blocks.
- Probe M ran in Chromium only; z-index stacking should be the same in WebKit, but I did not run it there.

## Re-check 4 (2026-12-09)

VERDICT: PASS

- **Reviewer:** Antigravity on Claude Opus 5.5. The fixer was gemini-4-neon, so this is a different model family.
- **Change re-checked:** fix round 4 on `Kav-1n/b3e-elements` at `0670d1a`, that is `git log --first-parent
  b3f8fa4..0670d1a`: five commits and no merges. They are `2f154eb` (RC3-1: the portal and the clamp), `4dcd09f`
  (RC3-5 and RC3-4), `0782cc8` (the RC3-1 E2E and the in-app Reduce Transparency check for RC3-2), `bf1a83b` (a
  colour-scheme settle for WebKit in the E2E) and `0670d1a` (the fixer's note, `docs/notes/B3e.md:327-375`); 7 files,
  +443/−74. Outside B3e's own files the round changes only the four "skipped" values in
  `src/app/sync/versions/strings.ts`, inside its `// B3e (E6)` markers, and their test in `backupJobs.test.ts`.
- **Counts (new findings):** 0 blocker, 0 major, 4 minor, 1 nit. Still open: RC3-3, the part of RC3-2 this round did
  not touch, and N3, N5 and N7 from re-check 1.

RC3-1 is fixed. Below 507 pt the card's options menu is now portalled into the Sheet's dialog, above the scrim, and
it is measured and clamped to the 20 pt edge band, flipping upward when there is no room below. At 320, 375 and
506 pt every item and every edge of the menu is hit, a real tap on Rename… and on Delete works, and Escape closes only
the menu and returns focus to its "…" button, in Chromium and WebKit. The new unit test fails on the old source, and
a mutation build shows that the new E2E catches a menu behind the Sheet in both engines. RC3-4 and RC3-5 are fixed,
and so is the dark Reduce Transparency part of RC3-2: the E2E now turns on the in-app setting and asserts an opaque
surface, and I confirmed with the real Settings switch that this holds and that the glass would fail it. I found no
regressions: drags from the Popover and from the 320 pt Sheet still stamp exactly at the drop point and restore the
backdrop in both engines, tap-to-stamp and Delete's Undo are exact, the menu at 507 pt and wider is unchanged, and
the merge with train 9 is clean. The four new minors concern the menu and the rename field that this round made
reachable: at 320 pt WebKit opens the rename field with its lower 40% cut off by the Sheet, and a save toast can cover
it in both engines (RC4-1); the menu is not re-placed after a resize or rotation (RC4-2); in the rename field Escape
closes the whole popover and Enter leaves focus on the body (RC4-3); and a tap elsewhere in the popover does not close
the menu (RC4-4). None blocks the merge; RC4-1 and RC4-3 are worth fixing soon. The lines for KNOWN_ISSUES are at the
end of this section.

### Items

"Confirmed" means I put back the `b3f8fa4` version of the source the test covers (`git show b3f8fa4:<file> > <file>`),
ran the test, saw it fail with the message shown, and restored the file with `git checkout -- <file>`. Line numbers
are at `0670d1a`. `elements.test.tsx` is in `src/app/editor/elements/`, and "the E2E" is `e2e/b3e-elements.spec.ts`.

| # | Item | Status | Test | Failure confirmed |
|---|---|---|---|---|
| RC3-1 | Major: below 507 pt the card's options menu opens behind the Sheet | Fixed | `elements.test.tsx:880` ("portals the card options menu inside the Sheet dialog below 507 pt, clamps with the 20 pt edge band, …") and the E2E at `:722` ("[INK-10] card options menu works inside Sheet at 320, 375, 506 pt and Popover at 507, 1024 pt (RC3-1)"): the edge band (`:761-769`), `elementFromPoint` on all five items (`:771-796`), Escape (`:807-811`), and real taps on Rename… and on Delete with Undo at 320 pt (`:817-845`). It passes in both engines. | Yes, with `b3f8fa4`'s `ElementsPopover.tsx`: `:922` fails with `expected false to be true` (`dialog.contains(menu)`). The E2E, by mutation build (MB1, below): with the menu portalled to `document.body` it fails at `:794` with "menuitem 0 at 320 pt" in Chromium and WebKit. The margin and the flip are not pinned (mutations below, RC4-5). |
| RC3-2 | Nit: test gaps, the dark Reduce Transparency part | Partly fixed; the rest stays open | The E2E turns on the in-app Reduce transparency setting (`:564-613`) and asserts an alpha of 1 and no backdrop filter (`:598-599`) and no axe violations (`:600-604`), in light and dark. It sets `data-reduce-transparency` by hand (`:578`) instead of using the Settings switch. | By measurement (probe RT4): with the real Settings switch on, the dialog and the menu are opaque in both themes at 1024 and 320 pt; with it off, they are glass with a transparent `background-color`, which fails `:598-599`. |
| RC3-4 | Nit: two wrong claims in the fixer's note | Fixed | n/a (note) | Read: `docs/notes/B3e.md:278` and `:310` now say that the dark popover under the system setting keeps the glass (`:339`). Two new inaccuracies are in RC4-5. |
| RC3-5 | Nit: the import toast breaks inside "(1 skipped)"; the rename field is 32 pt high | Fixed | `src/app/sync/versions/backupJobs.test.ts:345`, which now expects `(1\u00A0skipped)` at `:351`; the E2E's toast check (`:713`); the rename field's height (`:832`, at least 43.5) | Yes, with `b3f8fa4`'s `strings.ts`: `:351` fails (1 failed, 15 passed) with `expected 'Imported 2 notebooks and 1 element (1…' to be …`. The height check, by mutation build (MB1): with `min-block-size: 2rem` my copy of the check fails with `Expected: >= 43.5, Received: 32`; under MB1 the real E2E stops before `:832`. |

**Mutations.** Each was restored afterwards, and `git status` showed only my temporary specs.

- Unit, margin: `margin = 16` at `ElementsPopover.tsx:59` passes `elements.test.tsx:880`, because the test asserts
  only `20 <= left <= 300` (`:929-930`), while its comment at `:928` says `left <= 44`.
- Unit, flip: `if (false && aboveTop >= margin)` at `:71` passes too, because `:932` asserts only `top < 590`. The
  clamp then puts the menu over its own "…" button.
- MB1, an E2E build with the menu portalled to `document.body` (`:683`) and `min-block-size: 2rem` back in
  `.renameInput` (`ElementsPopover.module.css:193`): the E2E at `:722` fails at 320 pt on "menuitem 0" (`:794`) in
  Chromium and WebKit. My copy of its loop fails at 320, 375 and 506 pt and passes at 507 and 1024 pt, and my copy of
  the height check fails at 1024 pt with 32 against 43.5 (4 failed and 2 passed in each engine).
- MB2, an E2E build without the flip and with a 16 pt margin: the E2E fails at 320 pt on "menuitem 3" (Move later) in
  Chromium. The page snapshot shows the save toast `Saved "Element 1" to Elements` over that item: the clamped menu
  ran down over the lower Sheet, so the E2E caught the mutant through the toast, not through a check on the direction
  or the margin (RC4-5).

### Drag pass-through (brief item 3)

Probe G ran on the Popover at 1180×820 in Chromium and WebKit, with the same results in both. Probe S ran on the Sheet
at 320×800 in both. Both were temporary specs, deleted afterwards.

| Case | Result |
|---|---|
| G1, a drop back on the dialog | Nothing stamped; the backdrop's `pointer-events` come back (inline empty, computed `auto`, the attribute gone) |
| G2, Escape mid-drag | Restored, nothing stamped. G2b: a backdrop tap still closes the popover |
| G3, a drop on the page at (420, 470) | Stamped at the drop point (dx 0, dy 0, zoom 1.834); the popover closes and leaves no attribute |
| G4, a drop beside the page at (22, 492), on `div.viewport` | Nothing stamped; the popover stays open; restored |
| G5, a cancelled drag in dark mode | Restored |
| S, the Sheet at 320×800 (card at 54, 670; dialog at 20, 416, 280×360) | A drop at (160, 326) stamps at the drop point (zoom 0.497) and the Sheet closes; a cancelled drag in dark mode restores the scrim, and a scrim tap closes |
| WebKit's `dropEffect` | `none` on `drop`, as before (accepted in re-check 3) |

### New findings

#### RC4-1. Minor: at 320 pt the rename field can open out of sight

- **Files:** `src/app/editor/elements/ElementsPopover.tsx:227-239` (focus in a `requestAnimationFrame`, no scroll) and
  `:627-649` (the field); `ElementsPopover.module.css:190-197`; `src/ui/overlays/Overlays.module.css:24-35` (`.sheet`,
  `overflow: hidden`) and `:78-86` (`.sheetBody`, `overflow-y: auto`).
- **What is wrong:** when Rename… opens the field on a card near the bottom of the 320 pt Sheet, nothing scrolls it
  into view. In WebKit the field ends below the Sheet: in probe RN it spans y 749–793 against the Sheet's bottom at
  776, so its lower 17 pt (about 40%) is cut off, and `.sheetBody` does not scroll. Chromium scrolls the body by about
  18 pt on focus, so there the field (x 60, y 731, 89×44) ends flush with the Sheet. In both engines B3e's save toast
  (`Saved "Element 2" to Elements · Rename`) sits over the lower Sheet and can cover the field: the E2E's own shot
  `chromium-landscape-rc3-rename-320-light.png` shows the field behind it. RC3-5's taller field (44 pt) makes the
  overflow larger; I did not measure the old 32 pt field.
- **Evidence:** probe RN in both engines; `.shots/b3e-recheck4/probe-webkit-RN-320-light.png` and
  `probe-chromium-RN-320-light.png`; the fixer's `.shots/b3e-fix4/chromium-landscape-rc3-rename-320-light.png`.
- **Why minor:** the field is focused with its text selected and is hit at its centre, so typing and Enter still work;
  but a touch user renaming a low card at 320 pt sees half a field, or none. Whether iPadOS Safari scrolls a focused
  field into view when the on-screen keyboard opens is **unverified**.
- **Suggested fix:** call `scrollIntoView({ block: 'nearest' })` on the field after focusing it (or give `.sheetBody`
  a `scroll-padding`), dismiss a pending save toast when the field opens, and add a WebKit E2E that asserts the field
  lies inside the Sheet's body and is hit at its centre.

#### RC4-2. Minor: the menu is not re-placed after a resize or rotation

- **Files:** `ElementsPopover.tsx:259-278` (the measured re-clamp runs only when `menuState` changes), `:596-622` (the
  trigger fixes the portal target and the first position on tap, and a second tap only closes, `:611-621`) and
  `:662-684` (the portal, which falls back to `document.body` when its target is gone, `:683`).
- **What is wrong:** the menu keeps the portal target and the position it had when it opened. In probe M4, the same
  in Chromium and WebKit:
  - 1366×1024 to 1024×1366: the menu stays at x 1090–1346, outside the new viewport, and nothing hits it.
  - 1024×768 to 320×768: it stays in `body` at x 748 while the Popover becomes a modal Sheet, so it is off-screen and,
    in `body`, below the Sheet's scrim again, as in RC3-1.
  - 320×800 to 1024×768: the Sheet becomes a Popover, the menu falls back to `body` and stays at (44, 461), hittable
    but away from its "…" button, which is now at (302, 410).

  The next tap on "…" only closes the stale menu; a second tap opens it in the right place.
- **Evidence:** probe M4's resize cases; `.shots/b3e-recheck4/probe-webkit-M4-resize-1366x1024-to-1024x1366.png` and
  `probe-chromium-M4-resize-1024x768-to-320x768.png`, with no menu in sight.
- **Why minor:** it needs a rotation or a Split View change while the menu is open, Escape or a scrim tap still closes
  it, and a second tap recovers. I did not record where focus is after the resize. Rotation on a device is
  **unverified**.
- **Suggested fix:** close the menu on `resize` and when the dialog switches between Popover and Sheet (or re-anchor
  it to its trigger), and add an E2E that resizes with the menu open.

#### RC4-3. Minor: Escape in the rename field closes the whole popover, and Enter drops focus

- **Files:** `ElementsPopover.tsx:640-647` (Enter commits; Escape calls `preventDefault` and `stopPropagation`) and
  `:326-334` (`commitRename`); `src/app/keyboard/lazyKeymap.ts:233` (the keymap listens to `keydown` in the capture
  phase); `src/app/keyboard/keymap.ts:21-26` (rule 7 and `registerEscapeOwner`), `:341-345` (`runEscape` calls
  `closeTopOverlay()`) and `:391-396`.
- **What is wrong:** the keymap's capture-phase listener handles Escape before the field's own handler, so Escape
  cancels the rename (the name is unchanged) but also closes the whole popover or Sheet, and focus goes to More
  options. Enter commits the name, but focus goes to `body`; the next Tab lands on "Element 2", then on "Options for
  Element 2". Both happen in Chromium and WebKit (probe RN). WCAG 2.2 SC 2.4.3 asks for a focus order that preserves
  meaning and operability (https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html).
- **Evidence:** probe RN.
- **Why minor:** no data is lost: Escape keeps the old name and Enter saves the new one; but a keyboard or switch user
  loses their place both times. What VoiceOver announces after Enter is **unverified**.
- **Suggested fix:** register an Escape owner while the field is open, as `src/app/editor/hud/textHandleOwner.ts:39`
  does, so that Escape cancels only the rename; after a commit or a cancel, move focus back to the card's "…" button
  or its name; add a test for each key.

#### RC4-4. Minor: a tap elsewhere in the popover does not close the card menu

- **Files:** `ElementsPopover.tsx:662-684` (the menu) and `src/ui/overlays/ContextMenu.tsx:178-182` (it closes only
  on an item or on Escape; it has no outside-pointer handler).
- **What is wrong:** with the menu open, a tap on the popover's title or on its body leaves the menu open, and focus
  moves to the dialog's container `div`, at every size and in both engines (probe M4). At 320 and 506 pt the menu,
  which opens upward there, covers the title and Close, so the visible ways out are Escape, a scrim tap and a second
  tap on "…".
- **Evidence:** probe M4's outside-tap cases.
- **Why minor:** a scrim or backdrop tap closes both the menu and the popover (focus goes to More options), and Escape
  closes only the menu; but on iPad a tap outside a menu normally dismisses it.
- **Suggested fix:** close the menu on a `pointerdown` outside it, inside or outside the dialog, return focus to "…",
  and add a test.

#### Nits

- **RC4-5. Test and note gaps.**
  - The unit test at `elements.test.tsx:880` pins neither the margin nor the flip (both mutations survive): it asserts
    `20 <= left <= 300` (`:929-930`), though its comment at `:928` says `left <= 44`, and `top < 590` (`:932`).
  - The E2E's edge band (`:761-769`) measures the inner `role=menu` list, which sits 7 pt inside the menu's region, so
    a region 12 pt from the edge passes. It opens only Element 1's menu, and it caught MB2 only through the toast.
  - No test covers a tap outside the menu (RC4-4), a resize with the menu open (RC4-2), Escape or Enter in the rename
    field (RC4-3), or where the rename field lands in WebKit (RC4-1).
  - The in-app Reduce Transparency check sets `data-reduce-transparency` by hand (`:578`); the Settings switch works
    the same way (probe RT4).
  - `docs/notes/B3e.md:336` says the E2E "verifies 20 pt edge band", but it checks the inner list (above), and `:360`
    says the rename field "opens cleanly" in `chromium-landscape-rc3-rename-320-light.png`, where the toast hides it.

**Accepted, not counted.**

- At 320 and 506 pt the upward menu covers the popover's title and Close (but see RC4-4).
- axe reports `target-size` as incomplete (not checked) with the menu open at 506, 507 and 1024 pt; every item is 44 pt
  high.
- In Playwright's WebKit the glass menu and popover are not blurred, so the content behind shows through (at 320 pt
  the title, the colour control and Save selection; at 1024 pt the other cards), while Chromium blurs them. WebKit's
  computed `backdrop-filter` is set; the built CSS has 16 unprefixed `backdrop-filter: var(--glass-backdrop)`
  declarations and 3 `-webkit-` ones, the Vite target is `safari18` (`vite.config.ts:175`), and Safari supports the
  unprefixed property from version 18 (https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter). So it is
  likely the Linux WebKit build; **unverified** on an iPad. With Reduce Transparency on, the menu is opaque.

**Older than B3e, not counted.**

- At 320 pt the app-wide toast pill sits over the lower Sheet (re-checks 2 and 3). RC4-1 counts only the part B3e can
  fix.

### Regressions (brief item 3)

| Check | Result |
|---|---|
| R1, tap-to-stamp at the viewport centre | On page 2 at (590, 410): dx 0, dy 0 (probe R4, Chromium) |
| R2, a stamp from the context menu | At (320, 360): exact |
| R3, Delete the middle element, then Undo | Restored exactly: `[["Element 1","a0"],["Element 2","a1"],["Element 3","a2"]]` |
| Drags | Probes G and S, above: exact and restored in both engines |
| The menu at 507 pt and wider | Still portalled to `body` (`modal` false) and opening below its "…" button; every item hit (probe M4) |

### UI (brief item 2)

Probe M4 opened the menu on the first and the last of six cards, in Chromium and WebKit, with the same geometry in
both. The menu's region is 256×234 pt and its `role=menu` list 242×220, inset 7; the items are 44 pt high. In every
case all five items and all eight edge points of the region are hit, the region stays in the 20 pt band and never
covers its "…" button, focus goes to Stamp, and nothing animates (a sampler saw one state in 17 to 20 frames in
Chromium and in 1 to 9 in WebKit).

| Viewport | First card's menu (x, y), direction | Last card's menu (x, y), direction | Notes |
|---|---|---|---|
| 320×800 | (44, 432), up | (44, 461), up | In the dialog, which is modal |
| 320×1366 | (44, 1035), down | (44, 970), up | |
| 375×800 | (99, 432), up | (99, 461), up | |
| 506×900 | (204, 487), up | (230, 523), up | Covers Close; right gap 20 pt |
| 507×900 | (169, 324), down | (231, 432), down | In `body`, `modal` false |
| 1024×768 and 1024×1366 | (724, 324), down | (748, 432), down | |
| 1366×1024 | (1066, 324), down | (1090, 432), down | |

- **Escape:** closes only the menu; the dialog stays, and focus returns to "Options for Element 1", in both engines.
- **Reading order:** the ARIA snapshot at 320 pt has the menu inside the dialog after the last card, as the region
  "Options for Element 1" holding Stamp, Rename…, Move earlier (disabled), Move later and Delete; at 1024 pt it is in
  `body` after the dialog. How VoiceOver reads it is **unverified**.
- **Taps outside:** a tap in the dialog leaves the menu open (RC4-4); a scrim or backdrop tap closes both, and focus
  goes to More options.
- **axe:** 0 violations at every size with the menu open. Incomplete: colour contrast (5 to 9 nodes) and, at 506, 507
  and 1024 pt, one `target-size` node.
- **Dark:** the menu uses the dark glass (0.9 alpha gradient, 22 px blur), like the popover.
- **Rename field (probe RN):** 89×44 pt in the Sheet at 320 pt and 85.3×44 in the Popover at 1024 pt, hit at its
  centre and right edge, focused with its text selected, 12 px text on a 15.6 px line. Light: rgb(25, 24, 32) on
  rgb(252, 251, 254) with a rgb(147, 115, 209) border; dark: rgb(245, 243, 250) on rgb(43, 41, 54) with
  rgb(188, 165, 242). axe: 0 violations. Its place at 320 pt is RC4-1, and its keys are RC4-3. iPadOS Safari may zoom
  in on focus because the text is under 16 px; **unverified**.
- **Import toast (probe T4, Chromium, 320 pt, light and dark):** "Imported 2 notebooks and 2 elements (1 skipped)."
  and "…and 1 element (2 skipped).", each with a no-break space before "skipped"; four lines in a 160×86 pt pill, with
  "(1 skipped)" kept together; axe 0 violations.

**Reduce Transparency, in-app (probe RT4, Chromium, the real Settings switch `settings-row-reduce-transparency`).**
With the switch on, both surfaces are opaque, with no background image and no backdrop filter, and axe finds no
violations:

| Width, theme | Dialog | Menu |
|---|---|---|
| 1024 pt, light | rgb(242, 239, 250) | rgb(242, 239, 250) |
| 1024 pt, dark | rgb(42, 39, 54) | rgb(42, 39, 54) |
| 320 pt, light | rgb(252, 251, 254) | rgb(242, 239, 250) |
| 320 pt, dark | rgb(43, 41, 54) | rgb(42, 39, 54) |

With the switch off, both are glass (0.93 alpha and a 20 px blur in light, 0.9 and 22 px in dark) over a transparent
`background-color`.

**Screenshots viewed.** In `.shots/b3e-recheck4/` (106 PNGs, 24 of them from the E2E):

- `chromium-landscape-rc3-rename-320-light.png`: the rename field behind the `Saved "Element 2" to Elements · Rename`
  toast, with the Sheet's body scrolled (RC4-1).
- `probe-chromium-M4-320x800-first-light.png` and `probe-chromium-M4-320x800-last-light.png`: the menu above its card
  inside the Sheet, cleanly blurred.
- `probe-webkit-M4-320x800-first-light.png` and `probe-webkit-M4-1024x768-first-light.png`: the same menu, unblurred
  (accepted above).
- `probe-webkit-M4-resize-1366x1024-to-1024x1366.png` and `probe-chromium-M4-resize-1024x768-to-320x768.png`: no menu
  in sight after the resize (RC4-2).
- `probe-chromium-RN-320-light.png` and `probe-webkit-RN-320-light.png`: the field flush with the Sheet's bottom in
  Chromium and cut off in WebKit (RC4-1).

In the fixer's `.shots/b3e-fix4/` (each name starts with `chromium-landscape-`): `rc3-menu-320-light`,
`rc3-menu-320-dark`, `rc3-menu-375-light`, `rc3-menu-506-light` and `rc3-menu-1024-dark` look as designed;
`rc3-rename-320-light` has the field hidden by the toast; `rc3-import-toast-320-light` keeps "(1 skipped)" together;
`1024-inapp-rt-dark` is opaque.

### Probes

All probes were temporary specs, deleted after their runs; `git status` was clean afterwards.

| # | Probe | Result |
|---|---|---|
| G | Popover drag in Chromium and WebKit: a drop on the dialog, Escape, a drop on the page, a drop beside the page, dark mode | Exact drop point, a clean restore in every case, nothing accepted beside the page, and a backdrop tap still closes. OK |
| S | Sheet drag at 320×800, Chromium and WebKit | Exact drop point; a cancelled drag restores the scrim. OK |
| R4 | Centre and context-menu stamps, Delete and Undo (Chromium) | Exact positions and an exact restore. OK |
| M4 | The card menu on the first and the last of six cards at 320×800, 320×1366, 375, 506, 507, 1024 (two heights) and 1366 pt, both engines: hits, edges, focus, Escape, taps outside, scrim, axe, dark, resizes | Placed correctly everywhere; stale after a resize (RC4-2); a tap in the dialog does not close it (RC4-4). OK, plus RC4-2 and RC4-4 |
| RN | The rename field at 320 and 1024 pt, light and dark, both engines: geometry, hits, colours, keys, axe | 44 pt, readable, axe clean; cut off at 320 pt in WebKit (RC4-1); Escape and Enter (RC4-3) |
| T4 | The import toast at 320 pt, light and dark (Chromium) | "(1 skipped)" stays together. OK |
| RT4 | The in-app Reduce transparency switch at 1024 and 320 pt, light and dark (Chromium) | Opaque surfaces, axe clean. OK |
| MB1, MB2 | E2E mutation builds: the menu in `body` plus the 32 pt field; no flip plus a 16 pt margin | MB1 caught in both engines; MB2 caught only through the toast (RC4-5) |

### Check results at `0670d1a`

No full CI, by the brief. The load average was about 47 to 63 on 8 cores, and 16 to 18 GB of disk was free. Logs are
in `/tmp/nen-b3er/rc4-*.log` and are not committed.

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0, max-warnings 0 |
| Targeted Vitest, `--maxWorkers=2`: `src/app/editor/elements`, `src/engine/elements`, `src/app/sync/versions`, `src/ui/strings` | 14 files, 91/91 passed |
| `npm run build` | exit 0 |
| `npm run check:bundle` | PASS. Library entry 190.5 KB gz and editor chunk 187.0 KB gz, both unchanged; precache 6.16 MB (320 files) |
| `npm run check:dist` | PASS, 324 files, CSP verified |
| `npm run build:e2e` | exit 0 |
| `e2e/b3e-elements.spec.ts`, `chromium-landscape`, `--workers=2`, `SHOTS=1 NEN_TASK=b3e-recheck4` | 6/6 passed, 57.9 s |
| The same spec, `webkit-landscape`, under `nice -n 10` | 6/6 passed, 2.7 min |
| `e2e/b11v-versions-backup.spec.ts`, `chromium-landscape` | 2 passed and 1 skipped (its `@layout` test runs only on `webkit-slim`), 17.2 s |
| `git merge-tree --write-tree --name-only Kav1n/train-9-stage 0670d1a` | Clean, exit 0 (tree `429854bc6eb4`). The train 9 head is `35932da`, and the merge base is `8264ff1`. |

**Strings and TS2590.** The round adds no string keys: `git diff b3f8fa4 0670d1a -- src/ui/strings` is empty, and in
`src/app/sync/versions/strings.ts` it changes only the four "skipped" values, to use a no-break space. So B3e adds
nothing to the union behind TS2590. Train 9 now changes `src/ui/strings/editor.ts` (B8's audio strings), so typecheck
the merged train once.

**Composition.** Since the merge base, train 9 changes 42 files (+4766/−428), now including B8 under `src/`. In
`src/ui/overlays/Overlays.module.css` it raises the toast pill (its `inset-block-end` adds the touch minimum, a
spacing step and the editor's clearance) and lets it grow up to `min(440px, 100vw - 40px)` wide, and it also changes
`ToastPill.tsx`, `Dialog.tsx` and `src/ui/strings/editor.ts`. Git merges the two cleanly, but a raised toast may cover
the 320 pt Sheet's first-row "…" buttons or the rename field (RC4-1). I did not build the merged tree, so this is
**unverified**; run the B3e E2E at 320 pt on the merged train.

### For KNOWN_ISSUES (ready to paste)

None of these lines needs code before the merge. Re-check 3's RC3-1, RC3-4 and RC3-5 lines are no longer needed, and
its RC3-2 line is replaced by the first line below. The RC3-3, N3, N5, N7 and D4 lines are repeated from re-check 3
unchanged, so this block is complete.

```markdown
- (B3e) Elements tests: the CSS token guard reads only `tokens.css`, so a module-local custom property fails it; the
  chip check runs at 1024 pt only and ignores alpha; no E2E covers Escape mid-drag, a drag from the Sheet or the
  backdrop restore (B3e re-check 3, RC3-2).
- (B3e) When its right-edge clamp engages, the Elements popover ends flush with the window's edge, because
  `src/ui/overlays/Popover.tsx:196` positions it as 320 pt wide while it is 340 pt (B3e re-check 3, RC3-3).
- (B3e) At 320 pt the Elements rename field can open out of sight: WebKit does not scroll the Sheet to it (its lower
  17 pt is cut off), and a save toast can cover it (B3e re-check 4, RC4-1).
- (B3e) The Elements card menu keeps its place after a resize or rotation: off-screen, under the Sheet's scrim, or
  away from its "…" button; the next tap on "…" only closes it (B3e re-check 4, RC4-2).
- (B3e) In the Elements rename field, Escape cancels the rename but also closes the popover or Sheet, and Enter leaves
  focus on the page body (B3e re-check 4, RC4-3).
- (B3e) A tap elsewhere in the Elements popover does not close the card menu, and at 320 and 506 pt the open menu
  covers Close (B3e re-check 4, RC4-4).
- (B3e) Elements tests: the card menu's unit test pins neither the 20 pt margin nor the upward flip; the E2E's edge
  band measures the inner list (7 pt inset) and opens only the first card's menu; no test covers a tap outside the
  menu, a resize, the rename field's keys or its place in WebKit; the in-app Reduce transparency check sets the
  attribute by hand (B3e re-check 4, RC4-5).
- (B3e) The `.nenbackup` Elements tests have no 0-stroke skip case and no 4 MiB case, and `elementsSkipped` does not
  separate id collisions from 0-stroke records (B3e re-check 1, N3).
- (B3e) The Elements popover's read-only state checks the current page, while a stamp targets the page under the
  viewport centre or the menu point; when only one of them is read-only, the cards and the result disagree (B3e
  re-check 1, N5).
- (B3e) Untested: Reduced Motion, focus return, editing after a stamp and a real lasso drag; the "Element 1 in full"
  check sees horizontal overflow only (B3e re-check 1, N7).
- (D4) `src/design/tokens.css` (generated from `docs/design/tokens.json`): the `prefers-reduced-transparency` block
  (`:613-624`) and the `prefers-contrast: more` block (`:635-649`) use (0,1,0) selectors, so under a dark system
  appearance the (0,2,0) system-dark rule (`:341-342`) wins when the theme is System or Dark: the glass stays (about
  90% alpha, 22 px blur), the scrim stays translucent, and the high-contrast border, text and focus-ring overrides are
  lost. The in-app Reduce transparency setting works. Safari lacks the Reduce Transparency media feature (MDN;
  unverified on iPad) but supports `prefers-contrast` (B3e re-check 3).
```

### Unverified

- VoiceOver on an iPad: the menu's reading order inside the Sheet, what it announces after Enter in the rename field,
  and the import summary.
- Whether iPadOS Safari scrolls the rename field into view when the on-screen keyboard opens (RC4-1), and whether it
  zooms in on focus, since the field's text is 12 px.
- Rotation with the menu open on a device (RC4-2).
- Escape in real Safari; on an iPad only a hardware keyboard sends it (RC4-3).
- Drag and drop on a real iPad.
- Whether iPadOS Safari draws the glass blur that Playwright's WebKit on Linux does not.
- `prefers-reduced-transparency` in iPadOS Safari (D4).
- The 320 pt Sheet with the raised toast on the merged train 9.
