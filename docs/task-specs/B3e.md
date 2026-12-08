# B3e — Elements (stickers)

- **Agent/model:** `gemini-4-neon` (high)
- **Worktree:** `b3e-elements`, a new child branch of `Kav1n/feat-notenoughnotes-ipad-app`
- **Reviewer:** `claude-opus-5-5` (high), review file `reviews/B3e-review.md`
- **E2E port:** `5901` (`E2E_PORT=5901`, `E2E_WORKERS=2`)
- **Date:** 2026-12-08
- **Depends on:** `B3`, `B3s` and `B3x` merged (and so `B1a`, `B1b`, `B2`, `B2w`, `U1`, `B1p`, `B12`, `B9`, `B14`);
  `B9b` if merged first (both extend `src/model/library.ts` via marked blocks)
- **Blocks:** nothing in wave 4; if `B3e` merges before a wave-4 task finishes, `Q2` (accessibility audit), `Q3`
  (sync/backup fault audit), `V1` (visual baselines and design backlog) and `H1` (real-iPad checklist) include `B3e`'s
  UI and `lib.elements`
- **Runs alongside:** Wave 4 (`Q1`, `Q2`, `Q3`, `S1`, `V1`; do not merge concurrently with `Q2` or `V1` while they
  edit overlapping `src/app/editor/**` or `src/ui/strings/en.ts` without marked owner blocks)

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal

Ship **Elements (stickers)** (`INK-10`, P2) per the binding design in `docs/task-specs/B3x.md` item 17: users save a
lassoed group of handwriting and shape strokes into a library-wide `lib.elements` collection, browse/rename/reorder/
delete saved elements in an Elements popover or sheet, and stamp editable copies (with fresh stroke IDs and HLC
timestamps in one Undo step) onto any page in any notebook.

## Read

1. `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md`.
2. `docs/PRD.md` §5.3 (`INK-10`) and §5.4 (`SEL-1`..`SEL-5`).
3. `docs/adr/0003-document-model-storage-history.md` (§1, §2, §6, §7 and migration rules) and
   `docs/adr/0006-input-gestures-platform-bridge.md` §5.
4. `docs/ARCHITECTURE.md` §2, §6.2, §6.5, §6.6, §7.3 and §9.
5. `docs/task-specs/B3x.md` (item 17, item 18 and rulings X1–X12), `docs/notes/rulings-B3x.md`,
   `docs/notes/amend-w3b.md` (X10) and `docs/task-specs/reviews/B3x-review.md`.
6. `docs/task-specs/B3.md` (presets, toolbar rows, radial palette), `docs/task-specs/B3s.md` (selection actions,
   clipboard shape) with `docs/notes/server-handoff/ruling-C1-clipboard.md`, `docs/task-specs/B1p.md`,
   `docs/task-specs/B2.md` (`lib` doc and accessors), `docs/task-specs/B11.md` and `docs/task-specs/B11v.md`.
7. `docs/design/README.md`, `docs/design/screens/02-editor.md`, `docs/design/screens/03-tool-options.md`,
   `docs/design/screens/04-selection-objects.md`, `docs/design/components.md`, `docs/design/toolbar-rows.json`,
   `docs/design/iconography.md` (`sticker` icon) and `docs/design/ia.md` §8.

## Allowed paths

- `src/engine/elements/**` — pure element extraction, bounds/origin translation, colour override, stamp builder, and
  unit/property tests (mapped under `src/engine/**` in `scripts/eslint-plugin-nen/index.js`).
- `src/app/editor/elements/**` — Elements popover/sheet UI, thumbnail preview canvas, placement controller, action
  handlers, and component tests (mapped under `src/app/**`).
- **Marked `// region B3e` owner blocks only** in shared files:
  - `src/model/library.ts`, `src/model/yHelpers.ts`, `src/model/index.ts`, `src/model/accessors.test.ts` —
    `lib.elements` accessor types, `LibraryElementsApi`, `LibraryChange.elements`, and `'elements'` in
    `observeDocHlcFields` (named exception on `B2`'s model files, matching `B9b` R3; **(coordinator: confirm)**).
  - `src/app/editor/installs.ts` — register `b3e.elements` extension and `b3e.elementsOverlay` lazy fill in
    `editor.overlay`.
  - `src/app/editor/toolbarItems.ts` — add `['elements.open', 'tools', 'sticker']` in `extra`.
  - `src/ui/strings/en.ts` — `// region B3e` catalog keys (every key preceded by a `// src:` comment).
- **Minimal `// region B3e` named exceptions** in wave-3a/3b files:
  - `src/app/editor/selection/SelectionActionBar.tsx` (and `B3s`'s canvas context menu) — wire
    `selection.saveAsElement` (`icon: 'sticker'`) in the selection bar / More menu and `elements.open` in
    `menu.context` after `image.insert`.
  - `src/features/export/backup/` (if `B11v` merges before `B3e`) — merge `lib.elements` during `importNenBackup`.
- `e2e/b3e-elements.spec.ts` — Playwright E2E suite on port `5901`.
- `docs/notes/B3e.md` — hand-off note.

Do not edit any other file, `scripts/eslint-plugin-nen/index.js`, `docs/design/ia.md`, or coordinator-owned docs.

## Deliverables

1. **Persisted `lib.elements` schema & `B2` accessor (`src/model/library.ts`, `ADR-0003` §1–§2):**
   - **Top-level map on `lib`:** `elements: Y.Map<elementId, Y.Map<unknown>>` (`docs/task-specs/B3x.md` item 17).
     `CURRENT_SCHEMA.lib` remains `1` (`src/model/migrations.ts`): `elements` is an additive top-level `Y.Map` on
     `lib` (same pattern as `smartViews` in `B9b` R4). Older v1 readers ignore unknown top-level maps while `DocStore`
     and `deepCloneYValue` preserve them byte-for-byte (`D3`, `D4`). Calling `library.elements.get` or `list` never
     mutates `lib` (`ADR-0003` §1, `D4`).
   - **Per-element `Y.Map` fields:** `name: string` (trimmed, non-empty, clamped to `MAX_ELEMENT_NAME_LENGTH = 80`
     UTF-16 code units, fallback `'Element'`, LWW); `createdAt: HlcTimestamp` (`{ ms, counter }`, observed via
     `readObservedHlc(raw.get('createdAt'), ctx.hlc)`, plus `'elements'` added to `observeDocHlcFields` in
     `src/model/yHelpers.ts` so `DocStore` load, remote-sync and cross-tab applies advance the local HLC);
     `order: string` (fractional key via `orderBetween`, validated by `isValidOrderKey`, fallback `'a0'`, sorted by
     `compareOrderAndId(a.order, a.id, b.order, b.id)`); `bounds: { w: number; h: number }` (positive finite dimensions
     in page `pt`, element origin `(0, 0)`); and `strokes: Y.Array<Uint8Array>` (non-empty list of codec v1 stroke
     records via `encodeStroke` / `decodeStroke` with coordinates and `shape` parameters translated to `(0, 0)` and
     `audio: undefined`).
   - **Size caps (`B3x.md` item 17; **(coordinator: confirm)**):** `MAX_ELEMENT_STROKES = 500` strokes per element,
     `MAX_ELEMENT_BYTES = 262_144` (256 KiB encoded stroke bytes per element), and `MAX_LIBRARY_ELEMENTS = 200`
     elements in `lib.elements` (keeps `lib` well within `ADR-0004` §6/§8 sync thresholds). Exceeding a cap throws a
     typed `RangeError` handled by the UI toast (`elements.limitReachedNotice`) without mutating `lib`.
   - **Accessor surface (`src/model/library.ts` & `src/model/index.ts`, inside `// region B3e`):** types
     `ElementBounds { readonly w: number; readonly h: number }`, `ElementRecord` (`id`, `name`, `createdAt`, `order`,
     `bounds`, `strokes: readonly Uint8Array[]`), `CreateElementInput`, `ElementPatch` (`name?`, `order?`), and
     `LibraryElementsApi` with `get(id)`, `list()` (sorted by `compareOrderAndId`), `create(input, origin?)` (defaults
     `order` via `orderBetween(last?.order ?? null, null)`), `update(id, patch, origin?)` (updates `name`/`order` via
     `setMapFieldIfChanged` in one transaction without touching `strokes` or unknown keys, preserving `D3`),
     `move(id, order, origin?)`, and `delete(id, origin?)`. Extend `LibraryChange` with `readonly elements: IdDiff`
     populated from `doc.getMap('elements')`.
2. **Pure element extraction & stamp preparation (`src/engine/elements/`):**
   - `extractElementFromSelection(page, strokeIds, itemIds)`: reads selected strokes from `page`, decodes each with
     `decodeStroke`, and keeps only renderable ink and shape strokes (`canRender(s.tool) && s.tool !== TOOL.tape`,
     tools `1..5`, including snapped shapes with `s.shape`). Skips `itemIds`, Study Tape (`TOOL.tape === 6`), and
     undecodable `D3` strokes, returning `skippedNonInk: boolean` so the caller shows `elements.skippedNonInkNotice`
     (`B3x.md` item 17). Computes `bounds = unionBounds(strokes.map(strokeBounds))` (`w = Math.max(1, bounds.w)`,
     `h = Math.max(1, bounds.h)`), translates every stroke by `translateMatrix(-bounds.x, -bounds.y)` via
     `bakeTransform`, strips `audio: undefined`, encodes with `encodeStroke`, and enforces `MAX_ELEMENT_STROKES` and
     `MAX_ELEMENT_BYTES`.
   - `buildStampedStrokes(element, targetCenterPt, pageSize, ctx, colorOverride?)`: places the element's `bounds`
     centre at `targetCenterPt`, clamped within `[0, pageSize.w - bounds.w] × [0, pageSize.h - bounds.h]` (or
     `[0, pageSize.w] × [0, pageSize.h]` if larger than the page). Decodes each `Uint8Array` in `element.strokes`
     (skipping unknown/corrupt records per `D3`), translates by `translateMatrix(tx, ty)` via `bakeTransform`, applies
     `colorOverride` to `style.color` when set (for non-highlighter tools `1..3` and `5`), mints a fresh
     `id = ctx.ids.newId()` and monotonic `createdAt = ctx.hlc.now()` for each stroke in order, and returns
     `{ strokeIds, encodedStrokes, bounds }`.
3. **Saving a selection as an element (`B3s` seam & C1 clipboard alignment):**
   - Action `selection.saveAsElement`: enabled when `!readOnly && selection.hasInk` (at least one non-tape ink/shape
     stroke is selected). Wired in `SelectionActionBar` (`src/app/editor/selection/SelectionActionBar.tsx`,
     `// region B3e`, icon `'sticker'`) and in the Elements popover header (`elements.saveSelection`).
   - Save flow: extracts the selected ink/shape strokes (matching the relative-origin coordinate convention of `B3s`
     item 8's clipboard payload `ruling-C1`), assigns default name `t('elements.defaultName', { index: count + 1 })`,
     calls `services.library.accessor.elements.create(...)`, announces `elements.savedAnnounce` (plus
     `elements.skippedNonInkNotice` toast if `skippedNonInk` is true), and opens the Elements popover with the new
     element's inline rename input focused (**coordinator: confirm**).
4. **Elements picker UI (`src/app/editor/elements/ElementsPopover.tsx`):**
   - Entry points: Toolbar **More (`ellipsis`) → Tools** row `elements.open` (`icon: 'sticker'` in
     `src/app/editor/toolbarItems.ts` `extra`; `toolbar-rows.json` is untouched and the dedicated toolbar slot is
     logged for `V1` per ruling X11), canvas `menu.context` (`B3s`) row `elements.open` after `image.insert` (anchoring
     stamps at `ctx.point`), and B3's Radial Palette (`ToolbarPresetsSection` item 17 lists no-arg actions in `tools`).
   - Adaptive container: U1 `Popover` (`width: 320–340 pt`, `max-height: 60vh`, mirrors with `hand` setting) at
     `medium+` (`≥ 507 pt`) and U1 bottom `Sheet` at `compact` (`320–506 pt`), matching `03-tool-options.md` §1.
   - Contents & CRUD: Header with title `"Elements"` (`elements.title`), colour mode toggle (`elements.colorOriginal` /
     `elements.colorActivePreset`), `"Save selection"` button, and Close (`×`, `44×44 pt`). Empty state uses U1
     `EmptyState` (`icon="sticker"`, `elements.emptyTitle`, `elements.emptyBody`). Grid renders 2 columns (`compact`) /
     3 columns (`medium+`) of cards (`≥ 44×44 pt` targets), each with an offscreen-cached 2D canvas thumbnail
     (`outlineStroke` + `traceOutline` + `resolveInkColor` fitted into `bounds` with 8 pt padding), `name`, and a
     `44×44 pt` `ellipsis` button opening `ContextMenu`: **Stamp** (`elements.stamp`, hidden in `readOnly`),
     **Rename…** (`elements.rename`), **Move earlier** (`elements.moveUp`), **Move later** (`elements.moveDown`), and
     **Delete** (`elements.delete`, `status.danger`).
   - Reorder (WCAG 2.5.7) & Delete (`INK-10`): Move earlier/later compute `orderBetween(prev, next)` and call
     `library.elements.move(id, order)` (providing single-pointer/keyboard parity alongside any drag-to-reorder).
     `library.elements.delete(id)` removes the record from `lib.elements` while already-stamped page strokes stay
     intact.
5. **Stamping placement, history group & keyboard/2.5.7 parity:**
   - 1-tap & keyboard stamp: activating a card (tap, `Enter`/`Space`, or **Stamp**) stamps onto `pages.currentId()` (at
     `ctx.point` when opened from `menu.context`, else at the visible viewport centre from `camera.state()`, offset by
     `+16 pt` on consecutive stamps at the same spot), closes the popover, and calls
     `selection.set({ empty: false, pageId, strokeIds, itemIds: [] })` so the user can drag, resize, rotate or
     arrow-nudge the stamped strokes via `B3s`.
   - Drag-from-picker / tap-to-place alternative (WCAG 2.5.7): dragging a card onto the canvas (or arming a one-shot
     placement cursor and tapping the page) resolves the target page via `pages.pageAt(clientPt)` and stamps there; the
     1-tap card action provides full single-pointer and keyboard parity.
   - History group (`ADR-0003` §7, `HIST-1`): all strokes of one stamp (plus `page.ensureMeta`) run inside a single
     `ctx.history.run('elements.stamp', ctx.meta(pageId), () => { ... })` (`LOCAL_ORIGIN`). One Undo removes the entire
     stamp; one Redo restores it.
6. **Interaction with presets (`B3.md` seam):** storage stays in `lib.elements` (`B3x.md` item 17, ruling X10), never
   in `prefs.presets` (`parsePresets` in `src/engine/tools/prefs.ts` remains tools `1..5`). When `Active color` is
   selected in the Elements header (`B3.md` "stickers use presets"; **(coordinator: confirm)**), stamping reads the
   active pen/preset colour from `engine.getSnapshot('toolSettings')` (`B3` item 1) and applies it to stamped strokes
   while keeping widths, pressure and `shape` geometry intact. Because `elements.open` is in group `'tools'` with no
   required args, `B3` item 17 offers it in every radial slot.
7. **Sync (`B11`), Trash (`B9`), Versions (`B11v`) & Export (`B7`):** `lib` syncs automatically via `B11` (`SYNC-2`),
   and per-element `Y.Map` records under `lib.getMap('elements')` merge concurrent additions and concurrent `name` /
   `order` edits without data loss (`ADR-0003` §2). Elements have no 30-day Trash state (`delete` removes the key from
   `lib.elements` immediately). Per-notebook version snapshots (`B11v`, `SYNC-4`) cover `nb:<id>` and `pg:<id>`
   (including stamped strokes on pages), not `lib.elements`; full library backups (`.nenbackup`, `SYNC-5`) include
   `docs/lib.ybin`, and `importNenBackup` merges `lib.elements` from backup `lib.ybin` into live `lib.elements`,
   minting a new `elementId` via `newId()` only when an existing element with the same ID has different strokes/bounds.
   Export (`B7`) needs zero seam (`B3x.md` item 18) because stamped elements are normal page strokes.
8. **Read-only (`D4`) & unknown/corrupt field safety (`D3`):** in `readOnly` mode (`D4`), `selection.saveAsElement` and
   `elements.stamp` report `canRun() === false` and are no-ops with zero page mutations. Unknown keys on an element
   `Y.Map` and unknown stroke tool codes inside `element.strokes` are preserved on `update` / `move` and skipped
   without throwing during thumbnail rendering and stamping (`D3`).
9. **Actions (`ADR-0006` §5):** `elements.open`, `selection.saveAsElement` and `elements.stamp` are new action
   proposals (**coordinator: confirm**):

| Action ID | Group | Title key | Icon | Shortcut | Enabled rule |
| --- | --- | --- | --- | --- | --- |
| `elements.open` | `tools` | `editor.elements` | `sticker` | — | always in editor |
| `selection.saveAsElement` | `edit` | `selection.addToElements` | `sticker` | — | `!readOnly && selection.hasInk` |
| `elements.stamp` | `edit` | `elements.stamp` | `sticker` | — | `!readOnly && hasTargetElement` |

10. **Strings (`src/ui/strings/en.ts` `// region B3e`) & E2E hook:** every key in `// region B3e` of
    `src/ui/strings/en.ts` must carry a `// src: docs/task-specs/B3e.md §10` comment on the line directly above it
    (enforced by `src/ui/strings/strings.test.ts`):

| Key | English copy |
| --- | --- |
| `editor.elements` | `Elements` |
| `selection.addToElements` | `Add to Elements` |
| `elements.title` | `Elements` |
| `elements.saveSelection` | `Save selection` |
| `elements.defaultName` | `Element {index}` |
| `elements.emptyTitle` | `No elements yet` |
| `elements.emptyBody` | `Select handwriting or shapes with the Lasso tool to save reusable stamps.` |
| `elements.stamp` | `Stamp` |
| `elements.rename` | `Rename…` |
| `elements.renameTitle` | `Rename Element` |
| `elements.moveUp` | `Move earlier` |
| `elements.moveDown` | `Move later` |
| `elements.delete` | `Delete` |
| `elements.colorOriginal` | `Original color` |
| `elements.colorActivePreset` | `Active color` |
| `elements.skippedNonInkNotice` | `Saved ink and shapes only. Text boxes and images were skipped.` |
| `elements.limitReachedNotice` | `Element limit reached.` |
| `elements.savedAnnounce` | `Saved "{name}" to Elements` |
| `elements.stampedAnnounce` | `Stamped "{name}"` |
| `elements.deletedAnnounce` | `Deleted "{name}" from Elements` |

Expose `window.__nen?.elements` (`open(): void`, `count(): number`, `stampFirst(): boolean`) via `declare global` when
`import.meta.env.MODE === 'e2e'`.

## Seams with parallel and later tasks

- **`B3` & `B3s` (merged before `B3e`):** `B3e` reads `B3`'s `toolSettings` snapshot and `ToolbarPresetsSection`
  (`tools` group) and adds a minimal `// region B3e` hook in `B3s`'s `SelectionActionBar` and `menu.context`.
- **`B9b` (`src/model/library.ts`):** `B9b` owns `// region B9b` (`smartViews`); `B3e` owns `// region B3e`
  (`elements`). Both add their key to `LibraryAccessor` and `LibraryChange`.
- **`B11v` (`.nenbackup`):** `importNenBackup` merges `lib.elements` alongside `tags`, `folders` and `smartViews`.
- **Wave 4 (`Q2`, `Q3`, `V1`, `H1`):** if `B3e` merges first, `Q2` audits the Elements popover/sheet (`axe`, focus
  return, `2.5.7`), `Q3` includes `lib.elements` in `.nenbackup` and 2-peer sync fault drills, `V1` captures the
  Elements visual baseline and resolves the `toolbar-rows.json` slot backlog item, and `H1` exercises Elements on iPad.

## Tests

- **Vitest unit & component (`src/model/`, `src/engine/elements/`, `src/app/editor/elements/`):**
  - `lib.elements` CRUD (`get`, `list`, `create`, `update`, `move`, `delete`), `LibraryChange.elements` diffs, HLC
    observation via `observeDocHlcFields`, and size caps (`MAX_ELEMENT_STROKES`, `MAX_ELEMENT_BYTES`,
    `MAX_LIBRARY_ELEMENTS`).
  - `extractElementFromSelection`: relative-origin `(0, 0)` translation of freehand and snapped shape strokes, stripping
    `audio`, skipping `itemIds` and Study Tape (`tool === 6`) with `skippedNonInk === true`.
  - `buildStampedStrokes`: fresh `strokeId`s and monotonic `createdAt`, page-bounds clamping, `Original` vs
    `Active color` override, and single `history.run('elements.stamp', ...)` (`undo` removes all stamped strokes; `redo`
    restores them).
  - Invariants `D3` (unknown element map keys preserved on `update`/`move`; unknown tool codes skipped without
    throwing), `D4` (read-only mode blocks `saveAsElement` and `stamp` with zero page mutations), and `E4` (`NoOp`
    services).
- **Property tests (`fast-check`, ≥ 200 runs in CI):**
  1. Two `lib` `Y.Doc` peers concurrently creating, renaming, reordering and deleting elements converge to identical
     `library.elements.list()` under arbitrary update permutations.
  2. Relative-origin extraction followed by stamping at `(cx, cy)` preserves inter-stroke relative geometry within
     codec quantisation tolerance and mints strictly distinct `strokeId`s.
- **Playwright E2E (`e2e/b3e-elements.spec.ts`, port `5901`):**
  1. `[INK-10]` Lasso a group of ink + shape strokes (with a text box also inside the lasso) in Notebook A → tap
     **Add to Elements** → verify notice that text was skipped and element appears in Elements → rename it → switch to
     Notebook B → open Elements and stamp onto Notebook B → verify stamped strokes are selectable/editable and Undo/Redo
     groups the entire stamp as one step → delete the element from Elements and verify Notebook B's stamped strokes
     remain intact → reload and verify `lib.elements` persists across IndexedDB boot.
  2. `@layout` geometry sweep across `[320, 375, 506, 507, 678, 768, 820, 834, 1024, 1194, 1366] × 2` (`Popover` at
     `≥ 507 pt`, `Sheet` at `compact`, `≥ 44×44 pt` targets, zero clipped text) and `@axe-core/playwright` zero
     violations in light and dark themes.
- **Coverage floors (`ADR-0007` §3):** `src/model` ≥ 85% lines / 80% branches; `src/engine` ≥ 75% / 65%; `src/app` ≥
  60% / 50%.

## Out of scope

- Storing text boxes, images, PDF regions or audio clips inside Elements (`INK-10` is ink and shapes only), bundled or
  cloud sticker packs, and editing individual strokes inside a saved element without stamping it onto a page first.

## Acceptance checklist

- [ ] `lib.elements` accessor and `observeDocHlcFields` implemented in `// region B3e`; `CURRENT_SCHEMA.lib` stays `1`.
- [ ] Lasso selection saves ink/shape strokes to `lib.elements` (skipping non-ink/tape with a notice) and stamps
      editable copies with fresh IDs and HLCs in a single `history.run('elements.stamp', ...)` step (`INK-10`).
- [ ] Deleting an element from `lib.elements` leaves already-stamped strokes on pages intact.
- [ ] Elements picker supports keyboard, 1-tap stamp, Move earlier/later (`2.5.7`), Rename, Delete, and `Original` vs
      `Active color` stamping.
- [ ] Every string in `src/ui/strings/en.ts` (`// region B3e`) has a `// src:` comment; `strings.test.ts` passes.
- [ ] `e2e/b3e-elements.spec.ts` (`[INK-10]`, `@layout`, axe) and full CI pass via `scripts/ci-slot.sh -p 5901`.

## Hand-off extras

In `docs/notes/B3e.md`, record the element size cap constants (`MAX_ELEMENT_STROKES`, `MAX_ELEMENT_BYTES`,
`MAX_LIBRARY_ELEMENTS`), the `B3s` and `B11v` seam touches, and editor chunk gzip size (`≤ 250 KB`).

## Names used

| Symbol / ID | Kind | Defined in / Owner |
| --- | --- | --- |
| `LibraryElementsApi`, `ElementRecord`, `ElementBounds`, `CreateElementInput`, `ElementPatch` | Model types & accessor | `src/model/library.ts` (`B3e` block) |
| `MAX_ELEMENT_STROKES`, `MAX_ELEMENT_BYTES`, `MAX_LIBRARY_ELEMENTS`, `MAX_ELEMENT_NAME_LENGTH` | Cap constants | `src/model/library.ts` (`B3e` block) |
| `extractElementFromSelection`, `buildStampedStrokes` | Pure engine helpers | `src/engine/elements/index.ts` (`B3e`) |
| `elements.open`, `selection.saveAsElement`, `elements.stamp` | Action IDs (proposed) | `src/app/editor/elements/` (`B3e`) |
| `b3e.elements`, `b3e.elementsOverlay` | Extension & overlay fill | `src/app/editor/installs.ts` (`B3e` block) |
| `'sticker'` | Icon name (`<Sticker />`) | `src/ui/icons/Icon.tsx` (`U1`) |

## Coordinator rulings (2026-12-08)

These rulings answer every `(coordinator: confirm)` marker above and override any conflicting text in this spec.
Cross-family check: the spec was drafted by gemini-4-argon and ruled by the coordinator (Claude).

- E1 (owner blocks, confirmed): the named `// region B3e` exception covers
  `src/model/{library,yHelpers,index,accessors.test}.ts` (including `'elements'` in `observeDocHlcFields`),
  `src/app/editor/installs.ts`, `src/app/editor/toolbarItems.ts` and `src/ui/strings/en.ts`. The coordinator
  pre-creates the blocks at launch, after B9b merges. Only minimal hooks in `SelectionActionBar.tsx` and B3s's context
  menu.
- E2 (size caps, confirmed with an addition): 500 strokes and 256 KiB per element and 200 elements, plus
  `MAX_LIBRARY_ELEMENT_BYTES = 4_194_304` (4 MiB) for the whole map. The caps gate local creation only: synced data
  over a cap stays readable and nothing is deleted. Per-element caps show the new key `elements.tooLargeNotice` ("This
  selection is too big to save. Select fewer strokes."); the 200-element and 4 MiB caps keep
  `elements.limitReachedNotice`, reworded "Elements is full. Delete an element to save a new one." The note records
  `lib` encode and decode time with a 4 MiB fixture.
- E3 (save flow and colour, confirmed with a change): the Original (default) / Active colour toggle is session-only
  with no device key; Active colour never recolours highlighter strokes. Add to Elements saves at once with the
  default name and shows `elements.savedAnnounce` as a toast with a Rename action (U1's action-toast rules) that opens
  the popover with that card's rename field focused. The popover never opens by itself; rename stays in the card menu.
  If `skippedNonInk` is true, one toast carries both messages.
- E4 (actions, confirmed): `elements.open`, `selection.saveAsElement` and `elements.stamp`. `elements.stamp` takes an
  `elementId` arg and is not offered in the Radial; `elements.open` may be offered in Radial slots. ADR-0006 §5 is
  amended in the commit that adds these rulings.
- E5: ADR-0003 §1 (the `lib` row) and §2 (the `elements` bullet) are amended in the same commit; where item 1 and the
  ADR differ, the ADR wins.
- E6: the B11v seam mirrors `smartViews`: no code if `importNenBackup` merges `lib` as a Yjs update, plus a
  `.nenbackup` round-trip test. Item 7's minting rule is dropped: element strokes are written once and never edited,
  so two elements never share an id with different strokes.
- E7: property tests run at least 100 times in CI with explicit timeouts, and 1,000 times once locally (recorded in
  the note).
- E8: launch when B3x merges: gemini-4-neon builds, claude-opus-5-5 reviews, port 5901.
- E9 (RT4a question 1): the toast's Rename action uses a new key `elements.renameAction` ("Rename") in the `// region
  B3e` block; its accessible name is its visible text.
- E10 (RT4a question 2): item 10's string table is read as amended by E2 and E9: add `elements.tooLargeNotice` and
  `elements.renameAction`, and use the reworded `elements.limitReachedNotice`.
- E11 (RT4a questions 3 and 4): "`E4` (`NoOp` services)" in the Tests list is a drafting slip; drop it, no test is
  needed for it. E7's run counts replace the Tests list's "≥ 200 runs".
