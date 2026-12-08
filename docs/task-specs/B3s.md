# B3s — Selection and objects

- **Agent/model:** `claude-sonnet-5-5` (high)
- **Worktree:** `..\b3s-selection`, new child branch `Kav1n/b3s-selection`
- **Reviewer:** `gemini-4-carbon` (high), review file `reviews/B3s-review.md`
- **Date:** 2026-12-07
- **Depends on:** B1b merged as amended 2026-12-07 (and so B1a, B2, B2w, U1)
- **Blocks:** B6 (images ride ItemKind transforms, the selection bar and the paste source), B10 (the SEL-3
  Convert-to-Text hook), B3x (named exceptions 4 and 5), B8 (the tap handler), B3e (stickers save a selection)

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal
Everything that acts on what is already on the page: the lasso and tap-to-select, the real selection state behind
B1b's stub, the transform box (move, scale, rotate) that bakes on release, recolour and re-weight, the
`SelectionActionBar`, cut/copy/paste/duplicate/delete across pages and notebooks, shape vertex editing, mixed
media through `ItemKind`, the canvas context menu and the Escape-chain actions. B3s is the exact continuation of
B1b item 15 (lasso, selection state, the selection bar, transforms and the transform measure; wave-3a decision 1
moves them here) and of the selection parts of B1b's B3 Seams bullet and items 16 and 17. Tools, toolbar and
palettes are B3's; B3s needs none of B3's code.

## Read
- B1b.md as amended 2026-12-07: items 1–8, 11, 12, 15–17, 21, 23, Seams, rulings and Coordinator amendments;
  B1a.md §4 (`StrokeData`, codec), §5 (`lassoSelectsStroke`, `lassoAreaFraction`, `bakeTransform`, `shapeSamples`,
  `ShapeFit`), §7 (colour) and Seams.
- U1.md §3, §4, §6 (ContextMenu with `topSlot`, Popover, Stepper, overlay host, `closeTopOverlay`, `announce`),
  Seams, Out of scope, amendments 2–3 and 5–8 (shipped). B2.md §2 (page and notebook accessors, `registerAsset`),
  §3 (history, multi-doc runs). B2w.md §2, §5.
- PRD §5.4 (SEL-1–SEL-3), §5.5 (SHP-2 editing), §6.1–§6.3, §7.3. ADR-0002 §5–§9 (§8 transform and lasso
  rules); ADR-0003 §2, §4, §6 (assets), §7 (history), §9; ADR-0006 §3, §4, §5, §9, §10; ADR-0007 §3–§5, §9.
- ARCHITECTURE §2, §5, §6.4–§6.6 (as amended 2026-12-07), §9 (`E3`), §10, §11.
- Design: `screens/04-selection-objects.md` §1, §3 (image bar items only), §4, §5; `03-tool-options.md` §2.4,
  §3.2; `components.md` D2.1, 2.3 and the global invariants; `tokens.md` §2; `iconography.md`; `ia.md` §8.
- `docs/notes/A4x.md` follow-ups (transform measure, A4 F8, routed here); `D3-recheck.md` (nothing for B3s).
- This spec's "Coordinator rulings (2026-12-07)" section, which lists the joint rulings with B3 and B12.
- `reviews/B3s-fix.md` (2026-12-08): the coordinator's rulings on the B3s review; they amend items 1, 12, 13, 15,
  16 and 18.
- C1 (`docs/notes/server-handoff/ruling-C1-clipboard.md`; items 8 and 16 apply it in full); `B3x.md` items 5
  and 7 (named exceptions 4 and 5); `B6.md` items 3 and 6 (paste source, z-order rows).

## Allowed paths
B3s owns the selection paths that B1b item 15 listed (B1b as amended 2026-12-07):
- `src/engine/selection/**` (B1b creates `index.ts` as a typed stub; B3s fills it) and its README.
- `src/app/editor/selection/**` (B3s's own folder: bar, transform overlay UI, context menu, move-to-page popover,
  lasso options panel, UI actions).
- B3s's marked blocks only: `src/app/editor/installs.ts`, `SlotMap` in `src/app/slots/`, `EngineStrings` type and
  `engineStrings.ts` builder, `src/ui/strings/en.ts`, a new B3s block in `src/app/services/device/keys.ts`, and the
  B3s blocks that B1b as amended declares in engine `DeviceSettings` plus its adapter and `EngineTopic` /
  `EngineSnapshots`.
- `e2e/b3s-*.spec.ts`; new exports (never forks) in `e2e/support/`; `docs/notes/B3s.md`.
- **Not yours:** `src/engine/tools/**`, `toolbarItems.ts`, `EditorScreen.tsx` chrome binding (B3);
  `engine/input/config.ts` (read only), router, keymap, gestures, palm (B1b, B12); `src/ink/**` (B1a);
  `src/model/**` (B2); `src/ui/**` (U1; compose, never fork); text (B5); images and crop (B6); recognition (B10);
  share and export (B7). No new packages.

## Deliverables
1. **Selection state and pointer claims (`selection/state.ts`, `selection/claims.ts`; replaces B1b's stub,
   decision 7).** One selection per engine, on one page. Snapshot for the `selection` topic (immutable,
   reference-stable): `{ empty, pageId, strokeIds, itemIds, bounds (page pt), kinds, hasInk, shape: ShapeFit |
   null, phase: 'idle' | 'lasso' | 'transform' | 'shape' | 'moveHere', filtersActive }` (B3s-fix ruling 2).
   `SelectionApi` (B1b's shipped type, seam 7) =
   { `get()`, `set(selection)` (B1b's `SelectionSnapshot` `{ empty, pageId, strokeIds, itemIds }`), `clear()`,
   `toMeta()` → `{ pageId, strokeIds, itemIds }` for history meta, `restore(meta)` (drops ids that no longer
   exist), `subscribe(cb)`, `registerPasteSource(source: PasteSource)` (item 8) and
   `registerTapHandler(handler: (tap: TapEvent) => boolean)` (item 3), the last three returning `Unsubscribe` },
   with no pointer or hit-test members. Undo and redo restore
   the selection from meta (ADR-0003 §7). Changing to a page other than the selection's page, remote deletion of
   every selected id, or entering read-only clears it (B3s-fix ruling 8). Selecting never writes the document and
   never adds history.
   **Pointer claims (J3).** B3s installs one interceptor through
   `SelectionEnv.setPointerInterceptor(fn: (p: ToolPointer) => PointerClaim | null)`. The router asks it first
   for every pen and mouse down, and for every 1-finger touch down that the palm shield lets through, in any
   1-finger mode (`scroll`, `draw`, `nothing`); a claimed contact never reaches the tool or the recogniser. The
   interceptor returns a claim for: a down on the active selection's box, a handle or a vertex node (move, scale,
   rotate, vertex drag); with the lasso active, a down anywhere on the page (lasso claim); the next tap after
   "Move here" (one-shot claim, item 13); otherwise `null`. `PointerClaim` = { `onPointerMove(p)`,
   `onPointerUp(p)`, `onPointerCancel(p, reason: 'system' | 'palm' | 'lifecycle')` }. Any cancel, including
   `router.reclassifyAsPalm(pointerId)` and B12's draw-mode handover (a second finger within `handoverMs`), reverts
   the preview with no history and no announcement (ARCH §9 `E3`).
2. **Lasso tool (`selection/lasso.ts`; SEL-1; ADR-0002 §8; 03-tool-options §2.4).** Tool id `lasso`, factory in
   B3s's installs block; its input arrives through the lasso claim, so a pen, a mouse or a 1-finger touch draws
   the path in the overlay as a 1.5 px dashed `border.accent` line (04 §1.1). On lift: rbush rect query on the
   path bounds, then B1a `lassoSelectsStroke` (≥ 60% of the spine inside; strokes under 5 samples need any point)
   and `lassoAreaFraction` ≥ 0.5 for items via `ItemKind.bounds`. Strokes that fail `canRender` or decode (D3)
   are never selected and never touched. A path shorter than `INPUT_CONFIG.panSlopPt` (8) is a tap at its start
   point (item 3). Empty result clears. `phase` is `lasso` while drawing; palm cancel or lost capture aborts with
   no state change (E2, E3). Lasso never calls `strokeEnd`.
3. **Tap to select (J11, T9).** `selection.selectAt` takes no args and reads `ctx.point` (client coordinates;
   absent → viewport centre). B12's 1-finger tap invokes `text.insertAt` when the Text tool is active, otherwise
   `selection.selectAt` with `ctx.point` and `source: 'gesture'`; the lasso's short path does the same, with
   `source: 'pencil'` for a pen tap and `'gesture'` for a touch or mouse tap. Hit test (ADR-0006 §3): topmost
   item by `ItemKind.hitTest` (tolerance 8 pt = `panSlopPt`), else topmost stroke by `HitTestApi`. **Tap
   handlers (S2, B1b seam 7):** B3s then calls every handler from `registerTapHandler`, newest first, with a
   `TapEvent` { `pageId`, `at` (page pt), the tapping contact's `pointerType`, `itemId`, `strokeId` } (both ids
   null on empty canvas); the first that returns `true` consumes the tap and B3s does nothing more (B8's audio
   seek). Handlers get hit-tested taps, never raw pointers. Next, on an item, B3s calls the kind's optional
   `ItemKind.onTap?(item, at: Point, ctx: ActionContext, env: ItemEnv): boolean` (`at` in page pt; `env` from
   `pages.itemEnv(pageId)`); `true` means the kind consumed the tap (for example B5 opening a safe
   `http:`/`https:`/`mailto:` link or starting to edit an already-selected text box) and B3s does nothing more.
   Otherwise it selects the hit; a snapped shape stroke shows vertex handles (item 9). On empty canvas it runs
   `selection.clear` when a selection exists and otherwise does nothing. B3s imports no B5 code. **Tape (B3x
   named exception 4, B3x item 5):** B3x later adds one rule here in a `// B3x:` block: a `'gesture'` tap whose
   topmost hit is a tool-6 stroke invokes `tape.toggleAt` instead of selecting, if registered and enabled.
4. **Transform box (`selection/transform.ts`; 04 §1.1; ADR-0002 §8).** Bounding box 1.5 px `border.accent` with
   `bg.selected` 14% fill (`aria-hidden`); 4 corner proportional handles and 4 edge handles (10 pt visuals inside
   44×44 hit zones), top rotate handle (26 pt pill on a 16 pt stem, 44×44) with a degree badge and magnetic snaps
   at 0°/90°/180°/270° within `ROTATE_SNAP_DEG` (item 18). Dragging inside the box moves. Every drag is a pointer
   claim (item 1), for pen, mouse and 1-finger touch. Live preview is an overlay matrix over a lifted bitmap; the
   selected strokes leave the tiles while lifted (`SelectionEnv.excludeFromTiles`). On release: strokes through
   `bakeTransform` + `encodeStroke` and `setStroke` with the **same ids**, items through `ItemKind.transform` →
   `updateItem`, all in **one** `history.run` (one undo step). A cancelled claim restores the box exactly (E3);
   read-only hides handles.
5. **Transform measure (ADR-0002 §8, A4 F8; A4x follow-up).** Both, per B0 rules: a CI unit test asserts
   correctness for 1,000 strokes (bake + encode, same ids, decode equals the baked samples within quantisation),
   with no timing assertion (ADR-0007 §9: perf is not asserted in `npm run ci`); the pure fixture
   `transformMeasureFixture(n)` is exported for Q1's `npm run bench`. B3s records local WebKit timings on the
   harness in its note against the < 20 ms target; over target → note plus KNOWN_ISSUES proposal, never a skip.
6. **Recolour and re-weight (04 §1 item 4; D2.1).** Bar **Recolor** opens a one-row quick palette above or below
   the bar: B1a `PEN_PALETTE` for ink, `HIGHLIGHTER_PALETTE` for a highlighter-only selection; applying rewrites
   the style of selected ink strokes only (text and images untouched; a mixed pen + highlighter selection changes
   pens only) in one `history.run`. **Stroke width** (in the Recolor row, ink only; B3s-fix2 ruling 1) uses U1 Stepper over the pen quick
   widths 1/2/4 pt (03-tool-options §2.1), one `history.run` per change; no step size is invented.
7. **SelectionActionBar (`app/editor/selection/SelectionActionBar.tsx`; D2.1; 04 §1).** Fill `b3s.selectionBar`
   of the slot `editor.overlay`. Lavender Glass, 52 pt (48 compact), max `min(460px, 100vw − 40px)`, 14 pt above
   the box (04 §1 wins over D2.1's 12 pt; V1 aligns D2.1), flips below within 136 pt of the top, clamps ≥ 20 pt
   from every edge and ≥ 24 pt from the bottom (pure `placeSelectionBar`); fades to 0 with
   `pointer-events: none` while transforming. `role="toolbar"`, name `selection.barLabel`, roving arrow focus,
   Tab from the canvas enters it. Items map to action ids and render only when the action exists (like
   `toolbarItems`): Cut `edit.cut`, Copy `edit.copy`, Duplicate `edit.duplicate`, Recolor `selection.recolor`
   (ink), Convert to Text `selection.convertToText` (**SEL-3 hook**, B10 registers; group `edit`, no shortcut,
   enabled when the selection has ink), More: Share as image `selection.shareImage` (B7), Move to page…, Move
   here, Rotate 90°, Size (the item 16 ids), Crop (`image.crop`, B6, images only), Bring forward
   and Send backward (`image.bringForward`, `image.sendBackward`, B6, icon `layers`; I5) only when the selection
   holds only images, Delete `edit.delete` in `status.danger`. The z-order rows have no default shortcut (`[`
   and `]` are B3's width keys) and their titles stay in B6's string block; strokes are never reordered
   (ADR-0003 §2).
8. **Clipboard (`selection/clipboard.ts`; SEL-2).** Module-level within the tab, survives page and notebook
   switches (`resetClipboard()` for tests): `{ version: 1, clipId, copiedAt, sourceNotebookId, sourcePageId,
   bounds, strokes: StrokeData[] (relative to bounds), items: { kind, record (JSON clone), blobRefs: string[],
   payload?: unknown }[] }` (`clipId` and `copiedAt`: C1 rule 2). **Capture (T18):** at copy, cut, duplicate and
   Move to page, before any delete, B3s calls
   `ItemKind.capture?(item, page)` for each selected item whose kind defines it and keeps the result as `payload`
   (a JSON clone loses a text item's `Y.XmlFragment`). Copy also
   writes a transparent PNG of the selection, with the C1 marker below, to the system clipboard via
   `ClipboardItem` inside the user gesture (`SelectionEnv.renderSelection`); WebKit support is unverified
   (Chromium E2E only; KNOWN_ISSUES has the entry; H1 checks on a real iPad). A failed PNG write is silent; the
   internal copy never fails silently. **Paste** of the internal copy (`edit.paste`, no args; the C1 paste order
   below decides what is pasted): at `ctx.point` when present; otherwise offset by `PASTE_OFFSET_PT` from the source
   position on the source page, or at the viewport centre for a cross-page paste; clamped to the page. Every
   stroke gets a new id from `ids` and `createdAt` = `hlc.now()` in source order; items get new ids via
   `createItem`. **Clone (T18):** for every pasted, duplicated or moved item whose kind defines
   `prepareClone?(item, { notebookId, registerAsset, payload })`, in the same notebook too, B3s awaits it (blobs
   are registered in the target first, D5) and writes the returned `CreateItemInput`; a kind without the hook gets
   a same-notebook record clone with a new id and is skipped across notebooks with `selection.pasteSkipped`.
   Every `prepareClone` is awaited first; if any rejects, the whole operation aborts with a status message and
   writes nothing; then one synchronous `history.run`. Never a partial write. The pasted content becomes the
   selection. **Cut** = copy + delete in one run. **Duplicate** (⌘D) skips the clipboard, offsets by
   `PASTE_OFFSET_PT`. **Delete**: `deleteStroke` and `deleteItem` (tombstone) in one run. **Move to page…**: U1
   Popover with a Stepper of page numbers. Before the run, B3s loads the target page through B1b's page API,
   awaits its attachment to the notebook history and every `prepareClone`; then delete + write with new ids in
   one multi-doc `history.run` (B2's run folds the `stack-item-added` events of every attached manager into one
   entry, B2.md §3). One undo restores both pages; one redo re-applies both. The target is the page's top-left
   area at the same offset.
   **System clipboard (C1, extending S3, I4 and ADR-0005 §4 without changing them):**
   - **Listeners (rule 1).** While an editor is mounted, B3s listens for `copy`, `cut` and `paste` on `document`
     in the capture phase and removes the listeners on unmount. When the target is inside an editable element (a
     B5 box's ProseMirror, `input`, `textarea`, any `contenteditable`), B3s leaves the event alone (no
     `preventDefault`, no `stopPropagation`), except `paste` in a focused B5 box (rule 6). Elsewhere: `copy` with
     a selection runs rule 2; `cut` runs rule 2, then deletes in the same history run; `paste` runs rule 4. Each
     calls `preventDefault`. Without a selection, copy and cut do nothing.
   - **Copy and the marker (rule 2).** Each copy or cut mints a `clipId` (random, URL-safe, 8 to 64 characters)
     and stores it, with `copiedAt`, in the internal clipboard. The system clipboard gets the marker
     `<span data-nen-clip="{clipId}"></span>` as `text/html` and no `text/plain`: in a native `copy` or `cut`
     event through `event.clipboardData.setData('text/html', marker)`; in the same user gesture through
     `navigator.clipboard.write([new ClipboardItem({ 'image/png': <promise of the transparent PNG above>,
     'text/html': <Blob of the marker> })])`, where a failed write stays silent. Paste finds the marker in any
     `text/html` with the pattern `data-nen-clip="([A-Za-z0-9_-]{8,64})"`. Foreign HTML is never parsed into the
     DOM.
   - **Freshness (rule 3).** The internal copy is fresh from the copy until the tab is hidden
     (`visibilitychange` to `hidden`), the window blurs (`blur`), or a `copy` or `cut` that B3s leaves alone
     fires (text copied in an editable element). Any of these marks it stale; a stale copy stays usable at step
     4 of rule 4. `resetClipboard()` clears both.
   - **Paste order (rule 4).** For a native `paste` event (its `clipboardData`) or the items of
     `navigator.clipboard.read()`, the first match wins: (1) a fresh internal copy, pasted without reading the
     clipboard data; (2) `text/html` carries the marker and its id equals the internal `clipId`: paste the
     internal copy; (3) a file whose type a registered paste source accepts (first match in registration order;
     B6 registers PNG, JPEG, WebP, HEIC and HEIF): that source's `paste(files, target)` with `besideItemId: null`
     and `at` at `ctx.point` (menu) or the viewport centre (keyboard), in page pt; (4) the internal clipboard is
     not empty (a stale copy, and nothing newer NotEnoughNotes can use): paste it; (5) nothing usable: announce
     `selection.nothingToPaste` in the polite live region and write nothing. Foreign text and HTML pasted on the
     canvas are not used in v1 and fall through to step 4 or 5 (KNOWN_ISSUES).
   - **Menu Paste (rule 5).** For `edit.paste` from the selection bar, a context menu or the radial palette
     (`source` other than `keyboard`), step 1 makes no clipboard read. Otherwise, when `navigator.clipboard.read`
     exists, B3s reads inside the user gesture (iPadOS may show its Paste callout) and applies steps 2 to 5; a
     rejected or dismissed read goes to step 4, then 5. Without `navigator.clipboard.read`, steps 4 and 5 apply.
   - **Focused B5 box (rule 6).** ProseMirror pastes all text and HTML; B5's schema has no image node, so no
     inline image appears (ADR-0005 §4). B3s never calls `preventDefault` or `stopPropagation` there and routes
     only what ProseMirror cannot use: our own copy (steps 1 and 2) is pasted on the page beside the box; an
     accepted image file (step 3) goes to the paste source with `besideItemId` set to the box's item id, the
     `data-item-id` of the closest `.text-layer` host, which B1b's `pageView` sets. Steps 4 and 5 do not apply
     in a box.
   - **Keyboard dedupe (rule 7, with B12).** B12 keeps ⌘C, ⌘X and ⌘V in the keymap, runs `edit.copy`,
     `edit.cut` and `edit.paste` with `source: 'keyboard'` and never calls `preventDefault` on these chords, so
     the native event can follow; WebKit may not fire it when nothing editable is focused. One keystroke
     performs one operation: B3s stamps each copy, cut or paste with its kind and `performance.now()`, and of a
     keymap action and a native event of the same kind, the second to arrive within 500 ms is not performed
     again; a native `copy` or `cut` that arrives second still calls `preventDefault` and writes the same
     marker. A keyboard `edit.paste` waits one macrotask (`setTimeout(0)`) before it acts, so a native `paste`
     that follows the keydown claims the keystroke with its `clipboardData`; if none does, the action takes the
     menu path (rule 5) at the viewport centre. Inside an editable element the keymap does not run these three
     actions (they are not `inEditable`); the native events belong to the editor.
   - **`edit.paste` enabled (rule 8, S3).** Writable, and either the internal clipboard is not empty, or a paste
     source is registered and `navigator.clipboard.read` exists. Read-only disables it; copy still works
     (item 15).
9. **Shape vertex editing (`selection/shapeEdit.ts`; SHP-2 editing, P1; 04 §4).** A selected stroke with a
   `shape` (line, polyline, triangle, rectangle, polygon) shows 12 pt vertex nodes (44×44 hit zones); a vertex
   drag is a pointer claim (item 1) that snaps the edge to 0°/45°/90° with dashed guides (B1a `snapAngle`) and on
   release rewrites the stroke under the same id from `shapeSamples` of the edited fit in one `history.run`. When
   `shapeSamples` returns null (an invalid fit or a non-finite duration, B1p ruling 8), the stroke stays as it
   was: no write and no history entry. Ellipses get the transform box only.
10. **Mixed media.** Every non-stroke object goes through `ItemKind` only (`bounds`, `hitTest`, `transform`, and
    the optional `capture?`, `prepareClone?` and `onTap?` of ARCH §6.5); B3s imports no B5 or B6 code. Items
    whose kind is not registered are left alone and unselectable (D3 spirit).
11. **Canvas context menu (`menu.context`; 03-tool-options §3.2; ADR-0006 §3).** UI action from B3s's overlay
    fill; opens U1 ContextMenu at `ctx.point` (absent → viewport centre). U1's `topSlot` holds the pill "Open
    Radial Palette" (`palette.radial`, B3). Rows: Paste (`edit.paste`), Insert Text Box (`text.insertAt`, B5),
    Insert Image (`image.insert`, B6), Add Page (`page.insertAfter`, B4), Paper & Template
    (`page.paperTemplate`, B4). The menu passes its opening point as `ctx.point` to the pill and every row it
    invokes. Each renders only when its id is registered; disabled ones are `aria-disabled`.
    `touch.longPress1` → `menu.context` is B12's default binding (ADR-0006 §3); B3s only registers.
12. **Escape chain and keyboard (decision 4; 04 §5; J12).** `selection.cancel`: enabled only while `phase` is
    `lasso`, `transform`, `shape` or `moveHere`; aborts the active claim with no history and no announcement
    (B3s-fix ruling 2). `selection.clear`: enabled while a selection exists; clears and announces
    `selection.cleared` politely, focus back to the canvas. Neither declares Escape. Arrow nudge 1 pt, Shift+Arrow
    10 pt, each nudge one `history.run`; key repeat is coalesced into one entry per held key through
    `history.group`, which ends on that key's `keyup`, another chord, `blur`, `visibilitychange`, a selection
    change or `NUDGE_GROUP_IDLE_MS` without a repeat (B3s-fix ruling 9). Each chord is declared by exactly one
    action; with no selection a nudge is disabled, and a
    disabled match does nothing and does not call `preventDefault`, so the browser default runs. B12's keymap
    never runs bare navigation keys (arrows, Home, End, PageUp/PageDown, Space, Enter) while focus is inside a
    composite widget or a native input, so nudges never fight the toolbar's or the bar's roving focus.
13. **Single-pointer alternatives (WCAG 2.5.7).** Move: More → "Move here" arms a one-shot claim (item 1) for the
    next canvas tap, which invokes `selection.moveTo` with that tap as `ctx.point` and places the box's centre
    there (`selection.moveHerePrompt` announced); plus Move to page…. Scale: More → Size Stepper (percent, step
    `SIZE_STEP_PCT`). Rotate: More → Rotate 90° left/right (the snap angles of 04 §1). Vertex drag: tap a node,
    then tap the target (B3s-fix ruling 7). All 44×44 and all keyboard reachable, except vertex editing, whose
    keyboard path is deferred to Q2 (KNOWN_ISSUES).
14. **Lasso options panel (03-tool-options §2.4).** Fills B1b's `editor.toolOptionsPanel` slot (`{ toolId,
    close() }`) for `lasso`: description, P1 filter switches Handwriting, Typed Text, Images (all on);
    Handwriting covers every stroke except tool 6 (tape strips, B3x item 7). Stored in the device key
    `selection.lassoFilters` (`{ handwriting, typedText, images }`, validated, default all true) in B3s's new
    `keys.ts` block, read through engine `DeviceSettings` `lassoFilters` / `setLassoFilters`. Any filter off →
    the lasso action's dynamic `icon` becomes `lasso-select` and `filtersActive` is true; B3's toolbar item draws
    its dot from that snapshot field. The Study Tape row is B3x's (named exception 5, B3x item 7): later, in
    `// B3x:` blocks, B3x adds the row after these three and its filter (device key `tape.lassoFilter`) to item
    2's lasso and to `filtersActive`.
15. **Read-only (D4; B3s-fix ruling 8).** Entering read-only clears the selection. `edit.selectAll` (⌘A) selects,
    and Copy and Share as image work on that selection; lasso and tap select do not work in read-only in v1 (the
    router drops the interceptor; KNOWN_ISSUES). Every writing action reports `enabled` false and its control is
    `disabled` or `aria-disabled`; handles and vertex nodes are not drawn, and the box, handles, vertex nodes and
    move-here claim nothing.
16. **Actions (decisions 3, 4, 6; ADR-0006 §5).** Engine ones register in `engine/selection/index.ts`, UI ones in
    the one app-wide registry (ARCH §6.6) from the overlay fill. None is `inEditable`; `displayOnly` unset; none
    declares Escape. Positional actions read `ctx.point` and never take the point in `args`. Unit-tested:

    | Id | Group | Title key | Shortcut | Enabled / checked / args |
    |---|---|---|---|---|
    | `tool.select:lasso` | tools | `editor.toolLasso` | `L` | checked when active |
    | `edit.cut` | edit | `selection.cut` | `⌘X` | selection, writable |
    | `edit.copy` | edit | `selection.copy` | `⌘C` | selection (read-only too) |
    | `edit.paste` | edit | `selection.paste` | `⌘V` | item 8 (C1 rule 8); reads `ctx.point` |
    | `edit.duplicate` | edit | `selection.duplicate` | `⌘D` | selection, writable |
    | `edit.delete` | edit | `selection.delete` | `Backspace`, `Delete` | selection, writable |
    | `edit.selectAll` | edit | `selection.selectAll` | `⌘A` | page has selectable content |
    | `menu.context` | edit | `editor.contextMenu` | — | always; reads `ctx.point` |
    | `selection.cancel` | edit | `selection.cancel` | — | `phase` lasso, transform, shape or moveHere |
    | `selection.clear` | edit | `selection.clear` | — | selection non-empty |
    | `selection.selectAt` | edit | `selection.select` | — | always; reads `ctx.point` |
    | `selection.nudge:<dir>` | edit | `selection.nudge` | Arrow keys | selection, writable |
    | `selection.nudgeFar:<dir>` | edit | `selection.nudge` | Shift+Arrow | selection, writable |
    | `selection.recolor` | edit | `selection.recolor` | — | ink selected; `{ color }` |
    | `selection.reweight` | edit | `toolOptions.width` | — | ink selected; `{ width }` |
    | `selection.moveTo` | edit | `selection.moveHere` | — | selection, writable; reads `ctx.point` |
    | `selection.moveHere` | edit | `selection.moveHere` | — | selection, writable; arms the next canvas tap (item 13) |
    | `selection.moveToPage` | edit | `selection.moveToPage` | — | > 1 page; `{ pageId }` |
    | `selection.rotate90` | edit | `selection.rotateLeft`/`Right` | — | `{ dir: 'left' \| 'right' }` |
    | `selection.scale` | edit | `selection.size` | — | `{ percent }` |

    `<dir>` is `left|right|up|down`. Hooks registered by others: `selection.convertToText` (B10; group `edit`, no
    shortcut, enabled when the selection has ink), `selection.shareImage` (B7), `image.insert`, `image.crop`,
    `image.bringForward` and `image.sendBackward` (B6), `tape.toggleAt` (B3x; reads `ctx.point`), `text.insertAt`
    (B5; reads `ctx.point`), `page.insertAfter` (reads `ctx.point`) and `page.paperTemplate` (B4).
17. **Strings (S6).** Reuse `ia.md` §8: `editor.toolLasso`, `selection.cut`, `copy`, `duplicate`, `recolor`,
    `convertToText`, `shareImage`, `moveToPage`, `delete`, `crop`, `toolOptions.lassoFilterTitle`,
    `toolOptions.width`, `editor.more`, `editor.radialPalette`, `editor.addPage`, `editor.paperTemplate`,
    `editor.toolText`, `editor.toolImage`, `common.*`. New keys go in B3s's `en.ts` `// src:` block, each citing
    the design section that gives the copy: the table's new title keys (`selection.paste`, `selectAll`, `cancel`,
    `clear`, `select`, `nudge`, `moveHere`, `rotateLeft`, `rotateRight`, `size`, `editor.contextMenu`) plus
    `selection.cleared` ("Selection cleared", 04 §5), `selection.barLabel` ("Selection actions", D2.1),
    `selection.moveHerePrompt`, `selection.pasteSkipped`, `selection.pasteFailed`, `selection.nothingToPaste`
    (C1 rule 4 step 5), `selection.degrees` (`{value}`), `toolOptions.lassoTitle`, `lassoDescription` (03 §2.4
    copy), `lassoHandwriting`, `lassoTypedText`, `lassoImages`, `editor.insertTextBox`, `editor.insertImage`
    (context-menu fallback labels).
    Where no design doc gives copy, use the shortest plain label and list the key in the note for V1.
18. **Constants (`engine/selection/constants.ts`).** Each commented "provisional; Q1 tunes":
    `ROTATE_SNAP_DEG = INPUT_CONFIG.angleLockToleranceDeg` (5; the same tolerance, imported rather than repeated),
    `PASTE_OFFSET_PT = 16`, `SIZE_STEP_PCT = 10`, `NUDGE_GROUP_IDLE_MS = 1000` (B3s-fix ruling 9).

## Seams with parallel and later tasks
- **Uses (B1b as amended 2026-12-07).** `engine/selection/index.ts` `installSelection(env: SelectionEnv):
  SelectionInstall | null`, called from `createEngine`; `null` keeps the empty stub. `SelectionEnv` = { `tools`,
  `actions`, `history`, `hit`, `overlay`, `camera`, `pages`, `items: ItemKindRegistry`, `model` (page and
  notebook accessors), `ids`, `hlc`, `clock`, `strings`, `status`, `emit(topic)`,
  `setPointerInterceptor(fn: (p: ToolPointer) => PointerClaim | null): Unsubscribe`,
  `excludeFromTiles(pageId, ids): Unsubscribe`, `renderSelection(ids, scale): Promise<Blob>` (over B1b's render
  code) }; `PointerClaim` as item 1, cancel reasons as ARCH §6.5 `Tool`; `router.reclassifyAsPalm(pointerId)`
  calls `claim.onPointerCancel(p, 'palm')`. `SelectionInstall` = { `selection: SelectionApi`, `destroy()` };
  `SelectionApi` as item 1 (`get`, `set`, `clear`, `toMeta`, `restore`, `subscribe`, `registerPasteSource`,
  `registerTapHandler`; seam 7), which `EngineExtensionContext.selection` hands to extensions (S1, seam 6).
  The B3s blocks: `installs.ts` (lasso factory;
  fills `b3s.selectionBar`, `b3s.transformUi`, `b3s.contextMenu` of `editor.overlay`, and
  `editor.toolOptionsPanel` for `lasso`), `EngineStrings`, engine `DeviceSettings` + adapter (`lassoFilters`,
  `setLassoFilters`). SlotMap `editor.overlay` props `{ engine: Engine; notebookId: string; widthClass:
  WidthClass; hand: WritingHand }` and `editor.toolOptionsPanel` `{ toolId: string; close(): void }`; fills read
  state through `engine.subscribe` / `engine.getSnapshot` and run actions through
  `useServices().actions.invoke(id, ctx, args?)`. `INPUT_CONFIG` (`panSlopPt`, `angleLockToleranceDeg`) read
  only. If B1b ships a different name, B3s uses the shipped name and records the mapping in its note.
- **B2:** page and notebook accessors, `registerAsset`, and `history.run` folding every attached manager's
  `stack-item-added` events into one entry (B2.md §3). **B2w:** B3s's new `keys.ts` block
  (`selection.lassoFilters`). **U1:** no change; ContextMenu `topSlot`, Popover, Stepper as shipped.
- **ItemKind (ARCH §6.5 as amended 2026-12-07):** `capture?(item, page: PageAccessor): unknown` and
  `prepareClone?(item: ItemRecord, target: { notebookId, registerAsset, payload }): Promise<CreateItemInput>`
  (item 8); `onTap?(item, at: Point, ctx: ActionContext, env: ItemEnv): boolean` (item 3).
- **B3 (parallel):** maps the `lasso` toolbar row and radial slot to `tool.select:lasso`; draws the filter dot
  from the `selection` snapshot's `filtersActive`; registers `palette.radial` for the context menu pill. No
  imports either way.
- **B12 (parallel):** binds the 1-finger tap (`text.insertAt` with the Text tool, else `selection.selectAt`) and
  `touch.longPress1` → `menu.context`; its router-side palm shield and draw-mode handover (rule 8) reclassify a
  claimed 1-finger contact as palm; its keymap enforces one action per chord, never runs bare navigation keys
  inside composite widgets or native inputs, and adds the chord-uniqueness test; Escape chain per decision 4. Its
  keymap runs ⌘C/⌘X/⌘V as `edit.copy`/`edit.cut`/`edit.paste` with `source: 'keyboard'` and never calls
  `preventDefault` on them; B3s dedupes them against the native events (item 8, C1 rule 7). No imports either
  way.
- **B4:** `page.insertAfter` (reads `ctx.point`), `page.paperTemplate`. **B5:** text `ItemKind` with `onTap?`,
  `text.insertAt` (reads `ctx.point`), `text.stopEditing` between `selection.cancel` and `selection.clear`.
- **Later:** B6 image `ItemKind` + `prepareClone?`, `image.insert`, `image.crop`, the z-order rows' ids and a
  paste source through `ctx.selection` (I4, I5); B8 a tap handler while its player is open (A6); B10
  `selection.convertToText` reading the `selection` snapshot; B7 `selection.shareImage`; B3x named exceptions 4
  and 5 (items 3, 14) and `tape.toggleAt`; B3e stickers from the clipboard shape; Q1 the item 18 constants.

## Tests
- **Unit (Vitest):** lasso thresholds (60% / 59.9% spine, 4- and 5-sample strokes, items 0.5 / 0.49 area);
  D3 strokes unselectable; tap path just under / at `panSlopPt`; tap picks topmost item over stroke;
  `selection.selectAt` reads `ctx.point` (and the viewport centre without one), `onTap?` returning `true` stops
  selection, empty canvas clears only when a selection exists; transform bake keeps ids, one `history.run`, rbush
  updated; recolour (mixed → pens only, highlighter-only palette) and re-weight one run, text untouched;
  clipboard: new ids, new `createdAt` in order, relative coordinates, paste at `ctx.point`, same-page offset,
  cross-page viewport centre, clamp; same- and cross-notebook with fake kinds with and without `capture?` and
  `prepareClone?` (payload passed through; copy once, paste twice), and one whose `prepareClone?` rejects
  (nothing written, status shown); delete tombstones; Move to page: one undo
  restores both pages and one redo re-applies both, target attached before the run; read-only; nudges disabled
  without a selection; `placeSelectionBar` clamps; every action's declared values (no positional `args`); Escape
  actions' enabled rules; undo restores the selection; constants file values.
- **Clipboard and taps (C1 rule 9, S2):** the marker round trip and pattern; freshness after blur, hide and an
  editable copy; paste steps 1 to 5 with synthetic `ClipboardEvent`s; a fresh copy makes no `clipboard.read`
  (spy); a stale copy loses to a newer external image; nothing to paste announces politely; the keyboard dedupe
  in both orders (keymap first, native first) pastes once; the B5-box branch against a fake `.text-layer` host;
  paste sources asked in registration order; tap handlers called newest first, a `true` stopping `onTap?` and
  selection; a null `shapeSamples` writes nothing. B6's review probes the image cases end to end
  (`reviews/B6-review.md`), including a real B5 box.
- **Pointer claims (fake router):** pen, mouse and 1-finger touch downs on the box, a handle and a vertex node
  return claims; lasso active → claim anywhere on the page; "Move here" claims exactly the next tap; elsewhere
  `null`; `onPointerCancel(p, 'palm' | 'system' | 'lifecycle')` mid-drag restores the box and selection exactly,
  with no history entry and no announcement.
- **fast-check (ADR-0007 §3):** undo∘redo is identity for random transforms, pastes and deletes; bake round-trip
  stays within codec quantisation; `placeSelectionBar` stays inside the safe area for any box and viewport.
- **Invariants:** `E2: lasso and transform end on blur, hidden and lost capture`; `E3: palm cancel rolls back
  lasso and transform` (pen and touch claims); `D3: undecodable strokes are never selected or rewritten`; `D4:
  read-only never writes from selection actions`; `D5: pasted image blobs are registered before the item is
  written`.
- **Transform measure:** item 5 (CI correctness test; local timing in the note; fixture for Q1).
- **E2E (Playwright, B0 projects, `drawPenStroke`, `fingerDrag`, seeded strokes and a fake item kind), port 5882
  (`$env:E2E_PORT = 5882`):** `[SEL-1]` loop selects ink and items with pen and finger, move/scale/rotate with the
  degree badge, recolour, re-weight, one undo each; `[SEL-2]` bar and ⌘X/⌘C/⌘V/⌘D/Backspace on the same page,
  another page and another notebook, PNG on the system clipboard (Chromium only), and with clipboard permission
  granted (Chromium, C1 rule 9) copy then ⌘V pastes the vectors once and menu Paste of an external PNG goes
  through a test paste source; `[SEL-3]` the bar item appears only when a fake `selection.convertToText` is
  registered; `[SHP-2]` vertex drag snaps, one undo (P1); context menu rows and pill render only for registered
  ids, Paste lands at the menu's point; 2.5.7 paths (Move here, Size, Rotate 90°); keyboard: Tab into the bar,
  nudge, Escape announces "Selection cleared"; axe light and dark on the bar, popovers and menu; `@layout` bar
  clamp at 320/507/744/1024/1366.
- **Coverage:** `src/engine/**` 75/65, `src/app/**` 60/50 (ADR-0007 §4). Editor chunk stays ≤ 250 KB gz.

## Out of scope
Pens, erasers, shapes creation, toolbar, radial palette, Focus Mode (B3); text boxes and `text.*` (B5); images,
crop, image insert, the paste source and the z-order actions (B6); Convert-to-Text recognition (B10); Share as
image (B7); tape, zoom box and the Study Tape filter (B3x, which edits B3s through named exceptions 4 and 5);
stickers (B3e); audio tap seek (B8); router, keymap, gestures, palm, Space pan (B1b, B12); reordering strokes
(ADR-0003 §2); foreign text and HTML pasted on the canvas (C1 rule 4, KNOWN_ISSUES); Lock/Unlock (not in PRD,
04 §1).

## Acceptance checklist
- [ ] Deliverables 1–18 present; `npm run ci`, `check:bundle`, fast-check and coverage green.
- [ ] Transforms keep ids and are one undo step; paste mints ids and `createdAt`; no partial cross-notebook write.
- [ ] Pointer claims cover pen, mouse and touch; every cancel reverts with no history; `SelectionApi` has no
      pointer members.
- [ ] Positional actions read `ctx.point`; bar, context menu and pill render items only for registered ids;
      nothing declares Escape.
- [ ] C1 rules 1–8 hold (marker, freshness, paste order 1–5, menu Paste, B5 box, one operation per keystroke);
      paste sources in registration order; tap handlers newest first, before `onTap?`.
- [ ] E2, E3, D3, D4, D5 tests named exactly; transform measure test present and timings in the note.
- [ ] All E2E pass on webkit-landscape, webkit-portrait, chromium-landscape, `@layout`, `@desktop` (port 5882).
- [ ] Every drag has its single-pointer alternative; 44×44 targets; portrait, landscape and Split View widths.
- [ ] New keys carry `// src:`; device keys only in B3s's block; no B3, B5, B6 or B12 imports; no U1 fork.

## Hand-off extras
The `selection` snapshot and `SelectionApi` as shipped; B1b's shipped names with any mapping; the clipboard shape;
the `prepareClone?` and `onTap?` contracts for B5 and B6; the bar item map for B10 and B7; transform timings; the
item 18 constants for Q1; the WebKit `ClipboardItem` result; the string keys without design copy (for V1).

## Coordinator rulings (2026-12-07)
- S1/J3: one pointer seam, `setPointerInterceptor` with `PointerClaim`; `SelectionApi` has no pointer members.
- S1/J9: slots `editor.overlay` and `editor.toolOptionsPanel` with fixed props; actions via the one registry.
- S1/J10: `selection.selectAt`, `selection.moveTo`, `edit.paste` and `menu.context` read `ctx.point`.
- S1/J8: B3s emits no gesture events.
- S3: pre-split owner names are fixed by the coordinator; this spec cites wave-3a decision 1.
- S4: all drafted B3s ids accepted; hooks by B10, B7, B6, B5 and B4 as item 16.
- S5: `ItemKind.prepareClone?` accepted; no hook → skipped; any rejection aborts the paste, nothing written.
- S6: new keys in B3s's `en.ts` `// src:` block; keys without design copy listed for V1.
- S7: E2E port 5882; reviewer `gemini-4-carbon` (high).
- B3s-1: one page per selection; mixed recolour changes pens only; highlighter-only shows `HIGHLIGHTER_PALETTE`.
- B3s-2: module-level clipboard within the tab; cross-notebook paste per S5.
- B3s-3: Move to page is one multi-doc run after the target page is attached; one undo and one redo cover both.
- B3s-4: transform measure is a CI correctness test plus the Q1 fixture; local WebKit timings in the note.
- B3s-5: `ROTATE_SNAP_DEG`, `PASTE_OFFSET_PT`, `SIZE_STEP_PCT` in `engine/selection/constants.ts` (item 18).
- B3s-6: bar 14 pt above the box, flips below within 136 pt of the top; V1 aligns D2.1.
- B3s-7: the radial pill renders in U1 ContextMenu's `topSlot`.
- B3s-8: B3s owns the selection paths of B1b item 15; `selection.lassoFilters` in a new B3s `keys.ts` block.
- B3s-9: `ClipboardItem` PNG on WebKit unverified; Chromium E2E only; failed PNG silent, internal copy never.
- B3s-10/J3: claims for pen, mouse and 1-finger touch; any cancel reverts with no history or announcement.
- B3s-11/J10: positional ids take no point in `args`; the context menu passes its point to every row.
- B3s-12/J11: tap routing via `selection.selectAt`, `ItemKind.onTap?` first, empty canvas clears.
- B3s-13/J12: one action per chord; disabled match does nothing and skips `preventDefault`; no fall-through.
- J11: B3s registers `menu.context` for B12's `touch.longPress1` binding; B12 binds and invokes.
- No cross-imports: B3, B3s and B12 meet only through action ids, B1b types and slots, `prefs` and device keys.
- 2026-12-07 (wave-3a amendments, T17): `ctx.point` is in client coordinates, not viewport CSS px (item 3).
- 2026-12-07 (wave-3a amendments, T9): the lasso short path passes `'pencil'` for pen taps, `'gesture'` for touch
  and mouse taps (item 3).
- 2026-12-07 (wave-3a amendments, T18): `onTap?` gains `env` from `pages.itemEnv` (item 3, Seams).
- 2026-12-07 (wave-3a amendments, T18, N8): `capture?` before any delete; `prepareClone?` with `payload` for every
  paste, duplicate and Move to page, same notebook too; hook-less kinds record-cloned in the same notebook and
  skipped across notebooks; await all, then one synchronous run. Replaces S5's skip rule (item 8, Seams, Tests).
- 2026-12-07 (wave-3a amendments, T6): `ItemRecordInput` is B2's `CreateItemInput` (item 8, Wave-1/2 names).
- 2026-12-07 (wave-3b amendments, B1b seam 7, S2): `SelectionApi` as shipped adds `subscribe`,
  `registerPasteSource` and `registerTapHandler`, and `set` takes B1b's `SelectionSnapshot` (item 1, Seams).
- 2026-12-07 (wave-3b amendments, S2): tap handlers run newest first after the hit test, before `onTap?` and
  selecting; `true` consumes the tap (item 3).
- 2026-12-07 (wave-3b amendments, B3x X1, exception 4): B3x adds the `'gesture'` tool-6 tap rule to item 3's
  routing in a `// B3x:` block (item 3).
- 2026-12-07 (wave-3b amendments, B3x X1, X6, exception 5): Handwriting excludes tool 6; B3x adds the Study Tape
  row and filter in `// B3x:` blocks (item 14).
- 2026-12-07 (wave-3b amendments, B6 I5): Bring forward and Send backward rows in the bar's More menu for
  image-only selections; strokes are never reordered (item 7, Out of scope).
- 2026-12-07 (wave-3b amendments, C1 rules 1–8, S3, I4): system clipboard listeners, the `data-nen-clip` marker,
  freshness, paste order 1–5, menu Paste, the B5-box branch, keyboard dedupe and the `edit.paste` enabled rule
  (items 8, 16).
- 2026-12-07 (wave-3b amendments, C1 rule 4): new string `selection.nothingToPaste` (item 17).
- 2026-12-07 (wave-3b amendments, C1 rule 9): clipboard unit and E2E tests (Tests, Acceptance checklist).
- 2026-12-07 (wave-3b amendments, B1p ruling 8): a null `shapeSamples` leaves the stroke unwritten (item 9).
- 2026-12-07 (wave-3b amendments, B3x X10): stickers move to B3e (header, Seams, Out of scope).
- 2026-12-07 (B1b re-review, `reviews/B1b-fix.md` rulings 1 and 3): `SelectionEnv.tools` is
  `EngineToolRegistry` (`ToolRegistry` plus `activeId()` and `select(id)`); declare that type inline until the B1b
  fix lands. Once it lands, `renderSelection` renders the selection's own page.

## Wave-1/2 names used
- B1a §4, §5, §7: `StrokeData`, `encodeStroke`, `decodeStroke`, `canRender`, `strokeBounds`, `strokeSpine`,
  `lassoSelectsStroke`, `lassoAreaFraction`, `bakeTransform`, `shapeSamples`, `ShapeFit`, `snapAngle`,
  `PEN_PALETTE`, `HIGHLIGHTER_PALETTE`; geometry `Matrix`, `applyMatrix`, `multiplyMatrix`, `invertMatrix`,
  `pointInPolygon`, `Point`, `Rect`, `Unsubscribe`.
- B1b items 6–8, 11, 12, 15–17, 21, 23 (as amended 2026-12-07): `ToolContext`, `Tool`, `ToolPointer`,
  `ToolRegistry`, `ActionRegistry` (`register`, `changed`), `Action` (`icon`), `ActionContext` (`point`,
  `source`), `HitTestApi`, `OverlayApi`, `CameraApi`, `PagesApi`, `SelectionApi` (`SelectionSnapshot`,
  `PasteSource`, `PasteTarget`, `TapEvent`; seam 7), `EngineExtensionContext.selection`, `SelectionEnv`,
  `SelectionInstall`, `installSelection`, `PointerClaim`, `reclassifyAsPalm`, the `selection` topic,
  `ItemKindRegistry`, `history.run`/`group`, `HistoryBusyError`, `INPUT_CONFIG` (`panSlopPt`,
  `angleLockToleranceDeg`), `renderPageToCanvas`, `EngineStrings`, `DeviceSettings`.
- B2 §2, §3: page accessor `item`, `items`, `createItem`, `updateItem`, `deleteItem`, `setStroke`,
  `deleteStroke`; notebook `registerAsset`; item `frame`; multi-doc `history.run`; `CreateItemInput`. ARCH §6.5
  (as amended 2026-12-07): `ItemKind` (`bounds`, `hitTest`, `transform`, `capture?`, `prepareClone?`, `onTap?`),
  `ItemRecord`, `ItemEnv`, `pages.itemEnv`.
- U1: ContextMenu (`topSlot`), Popover, Stepper, Switch, `closeTopOverlay`, `announce`, `registerSlotFill`,
  `SlotMap`, `t`, `useServices`, `WidthClass`, `WritingHand`. Scaffold: `drawPenStroke`, `fingerDrag`,
  `waitForAppReady`, `expectNoAxeViolations`, `EDITOR_ROUTE_ENTRY`.
