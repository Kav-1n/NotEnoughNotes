# B1b — Engine core and editor route

- **Agent / model:** Antigravity `claude-opus-5-5` (high) · **Worktree:** new child branch `b1b-engine` of
  `Kav1n/feat-notenoughnotes-ipad-app` · **Reviewer:** `gemini-4-carbon` (high) (`reviews/B1b-review.md`)
- **Date:** 2026-12-06, amended 2026-12-07 (coordinator rulings; B11w, wave-3a and wave-3b seam amendments, see
  the end) · **Depends on:** B1a, B2, U1 (after B0t) and B2w merged · **Blocks:** B3, B3s, B4, B5, B12 (wave 3a),
  B6, B8, B3x (wave 3b), Q1

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal
Build the canvas engine core and the editor route: camera, page layout and virtualisation, the input router with
contact tokens, 512 px tiles, wet ink with a capped predicted tail, the spatial index, the three registries and the
action registry, history wiring, traces and the E2E harness, plus one basic ballpoint so a user can open a notebook,
write with Pencil, undo, pan and pinch, reload and find every stroke. Pencil feel is priority 2 after UI quality
(AGENTS.md): every ADR-0002 §11 budget is designed for, measured locally and reported. Done means E1, E2 and E4 hold
by named tests, wave-2 siblings (B9, B11, B14) are untouched, and B3, B3s, B4, B5 and B12 plug in through the
install stubs, extensions, registries and slots without editing core.

## Read (exact sections)
1. **ARCHITECTURE** (as amended 2026-12-07): §2 owner rows `app/editor`, engine core, `engine/palm`,
   `engine/gestures` and `engine/input/config.ts`, harness; §3 (engine state, device-only state); §4 (lanes,
   `beginContact`); §5 composition step 3, the lazy editor chunk and the per-notebook paragraph (`createEngine`,
   `destroy`); §6.1–§6.6; §7.1 (stroke commit, token release list), §7.2, §7.3, §7.4, §7.6 (purge), §7.11; §8 editor
   banner rows; §9 D4 and E1–E4; §10; §11 engine row; §12 B1b row; §13 real-iPad items.
2. **ADR-0002** §1, §2, §3, §5, §6, §7 (capture only; B1a owns the math), §8, §9, §10, §11. **ADR-0006** §1, §2
   (thresholds and the `pointercancel` rule), §3, §5, §6, §7, §8, §9, §10, §11. **ADR-0003** §2–§3 (page, stroke and
   item records, codec bytes), the history parts of §6–§7, §9 (device-only state). **ADR-0007** §4–§6, §9.
3. **PRD** §5.3 INK-1, INK-2, INK-3, INK-9; §5.2 PAGE-1 (zoom range, overscroll, round-trip numbers only); §5.12
   HIST-1; §5.14 GEST-1 (2-finger pan and pinch only); §7.1; §7.3; §11 (1-finger default).
4. **Specs:** `B1a.md` §1–§7 and its Seams (B1b bullet); `B2.md` §1–§3, §5, §7 and its Seams; `U1.md` §1, §5, §6,
   §9, §10, §12, §13, Seams and D3 re-check items 4–6; `B2w.md` §2, §4, §5, §7 and its Seams; `reviews/B0-fix.md`
   items 3 and 4; `docs/notes/A4x.md` "Follow-ups for build specs" (B1b bullet; every item is in this spec); the
   "Uses (B1b as amended 2026-12-07)" Seams bullets of `B3.md`, `B3s.md`, `B4.md`, `B5.md` and `B12.md`.
5. **Design (chinook `docs/design/`):** `screens/02-editor.md` §1 (islands), §2.1 (rows), §3.2 (pen-active), §3.3
   (FocusPuck), §6 (a11y); `screens/03-tool-options.md` §2.1; `components.md` toolbar and canvas sections;
   `toolbar-rows.json`; `tokens.md` §2.2, §2.4; `ia.md` §5, §6, §8; `docs/notes/D3-recheck.md` F1, m8, n1, n2.
6. **Scaffold:** `scripts/eslint-plugin-nen/` (engine, app, harness rows), `vitest.config.ts`, `playwright.config.ts`
   projects, `e2e/support/*`, `src/harness/main.tsx`, `scripts/check-bundle.ts` (`EDITOR_ROUTE_ENTRY`),
   `src/test/recordingContext.ts`.

## Allowed paths
- `src/engine/**` except `src/engine/tools/**` (B3), `src/engine/selection/**` (B3s), `src/engine/palm/**` and
  `src/engine/gestures/**` (B12). B1b creates the three install stubs `tools/index.ts`, `selection/index.ts` and
  `gestures/index.ts` (item 1), which their owners replace. `src/engine/input/config.ts` is created by B1b with every
  entry of item 10; B12 owns it and `config.test.ts` afterwards (ARCH §2 as amended). B12 may add members only in
  marked `// B12` blocks of `input/router.ts`, `gesture.ts` and `contacts.ts`; B1b creates those blocks empty.
- `src/app/editor/**`, including `installs.ts`, which B1b creates with an empty marked owner block each for B3, B3s,
  B4, B5 and B12 plus its own block (item 17); `src/harness/**`; B1b's seam lines in `src/app/compose.ts` (the
  editor `registerScreen` line and composition step 3) and B1b's owner block of `AppServices` in
  `src/app/services/`; B1b's block in
  `src/app/services/device/keys.ts`; B1b's block in `src/ui/strings/en.ts` (`_build-common.md` "Shared files"); B1b's
  owner block in U1's `SlotMap` (`src/app/slots/`, U1 Deliverable 16; never the registry itself).
- `e2e/editor-*.spec.ts`; additions (new exports, never forks) in `e2e/support/pen.ts`, `fingers.ts` and a new
  `e2e/support/editor.ts`; `src/engine/README.md`, `src/harness/README.md` (replace the stale "B1"/"B1+" owners);
  `docs/notes/B1b.md`.
- **Not yours:** tools, presets, tool options and every `toolbarItems.ts`/binding edit after B1b's (B3); lasso,
  selection and the selection bar (B3s); templates, PDF backgrounds, thumbnails, page actions, page pill, Add page,
  zoom stepper island (B4, U1 Seams); text (B5); palm shield, full gestures, keymap, Space-pan (`view.panHold`),
  double-tap fit, scribble, HUD UI (B12); every `src/app/library/**` file (B9);
  sync (B11, B11w); service worker (B14); `npm run bench` and the `*.bench.ts` lint pattern (Q1, ADR-0007 §9);
  `src/vite-env.d.ts` (U1).

## Deliverables
1. **Module layout after B1b.** `src/engine/`: `index.ts` (public surface: `createEngine`, `Engine`, `EngineDeps`,
   `EngineTopic`, `EngineSnapshots`, `DeviceSettings`, `EngineStrings`, `CameraState`, registry and action types),
   `types.ts`, `camera/`, `layout/` (layout, virtualisation, doc lifecycle), `input/` (`router.ts`, `contacts.ts`,
   `config.ts`, `gesture.ts`, `minimalPanPinch.ts`), `render/` (`tiles.ts`, `pool.ts`, `path2dCache.ts`,
   `highlighterScratch.ts`, `tileRenderer.ts`, `renderPage.ts`), `wet/`, `overlay/`, `spatial/`, `rbush.d.ts`,
   `registries/`, `actions/`, `history/`, `traces/`, `diagnostics/`, `builtin/ballpoint.ts` (B3 may move it to
   `tools/`), `builtin/plainBackground.ts`. After B1b, `tools/`, `selection/` and `gestures/` hold only their install
   stubs and `palm/` is empty (B3, B3s, B12). `registries/` and `actions/` import no engine core, so compose can
   import them eagerly while the engine stays in the editor chunk (ARCH §5 step 3).
   **Install stubs (S1, J4).** Each owner replaces its file whole; `createEngine` calls each once, treats `null` as
   not installed, and runs each install's `destroy()` from `engine.destroy()`:
   - `tools/index.ts` (B3): `installTools(env: ToolsEnv): ToolsInstall | null`. `ToolsEnv` = { `tools`, `actions`,
     `history`, `hit`, `overlay`, `wet`, `camera`, `pages`, `prefs`, `device`, `ids`, `hlc`, `clock`, `strings`,
     `status` (read-only flag), `emit(topic)` }; `ToolsInstall` = { `settings: ToolSettingsApi`, `destroy()` }.
     `null` keeps the in-memory default `ToolSettingsApi` (item 15).
   - `selection/index.ts` (B3s): `installSelection(env: SelectionEnv): SelectionInstall | null`. `SelectionEnv` = {
     `tools`, `actions`, `history`, `hit`, `overlay`, `camera`, `pages`, `items: ItemKindRegistry`, `model`, `ids`,
     `hlc`, `clock`, `strings`, `status`, `emit(topic)`, `setPointerInterceptor(fn: (p: ToolPointer) =>
     PointerClaim | null): Unsubscribe`, `excludeFromTiles(pageId, ids): Unsubscribe`, `renderSelection(ids, scale):
     Promise<Blob>` }; `PointerClaim` = { `onPointerMove(p)`, `onPointerUp(p)`, `onPointerCancel(p, reason: 'system'
     | 'palm' | 'lifecycle')` }; `SelectionInstall` = { `selection: SelectionApi`, `destroy()` }. `null` keeps the
     empty `SelectionApi` stub (item 15).
   - `gestures/index.ts` (B12): `installGestures(env: GesturesEnv): GesturesInstall | null`, returning `null`.
     `GesturesEnv` = { `router` (`reclassifyAsPalm(pointerId)`, `setSpacePanActive(active)`), `camera`, `pages`,
     `hit`, `tools`, `actions`, `history`, `overlay`, `device`, `prefs`, `bridge`, `scheduler`, `clock`, `strings`,
     `announce`, `emit(topic)`, `emitGesture(event)` }; `GesturesInstall` = { `recognizer: GestureRecognizer`,
     `palm: PalmShield`, `destroy()` }. With `null` the engine keeps `minimalPanPinch` and its pen-lockout filter
     (items 7, 9). There is no `palm/` stub: `palm/**` is entirely B12's and `installGestures` creates the shield.
2. **`createEngine(deps): Engine` exactly per ARCH §6.4 as amended.** `EngineDeps` sources in `EditorScreen`:
   `docs` = `services.docStore` (satisfies ARCH §6.2 `DocProvider` structurally); `model` = `services.model`;
   `prefs` = `services.prefs.accessor`; `scheduler`, `clock`, `ids`, `hlc` from `useServices()` (B2w §2); `tools`,
   `backgrounds`, `items`, `actions`, `strokeFilters`, `extensions` = the `AppServices` members of B1b's owner block,
   filled at the composition step 3
   seam line; `bridge` from U1's `AppBoot.bridge`; `announce` from U1 `useAnnounce`; `strings` = `engineStrings(t)`;
   `device` = `createEngineDeviceSettings(services.device)`; `recordingClock: undefined, // B8`, one marked line in
   `mountEngine.ts` that B8 replaces with `services.audio.clockFor(notebookId)` (seam 5); `initial` from the
   route (`?page=`) or `editor.lastView` (item 14). `Engine` members: `mount()` resolves when the first visible page
   is drawn; `destroy()` per ARCH §5 (removes its actions, releases docs so queued writes commit, releases every
   contact token, frees canvases with width = height = 0 and `ImageBitmap.close()`, registers nothing new, is
   idempotent and StrictMode-safe); `history`; `subscribe(topic, cb)`; `getSnapshot(topic)`. Snapshots: `tool`
   {activeId}; `selection` {empty until B3s}; `history` {canUndo, canRedo, busy}; `page` {index, total, pageId};
   `viewport` {zoom, fitWidth, topPt}, at most 10 Hz; `status` {mounted, readOnly, localEditCount, decodeFailures};
   `toolSettings` (from the installed `ToolSettingsApi`, whose marked B3 block B3 fills; no snap members, J2);
   `gesture`: `GestureSnapshot { seq: number; last: GestureEvent | null }` with `GestureEvent { kind: string; at:
   number; actionId?: string; detail?: Readonly<Record<string, number | string | boolean>> }`, fed by `emitGesture`
   on `GesturesEnv` and `ToolContext` (J8). `EngineTopic` and `EngineSnapshots` carry marked owner blocks; the
   `Engine` interface gains no member.
   Snapshots are immutable and reference-stable when unchanged.
3. **Camera and layout (ADR-0002 §5).** World units pt; vertical column with the 24 pt gap token; prefix sums for
   page offsets; the page under the first sample owns the stroke, clipped to it. Zoom clamp min(fit-width × 0.5,
   0.25) to 8 (PAGE-1 25–800%); bottom overscroll ≥ 35% of the viewport after the last page (PAGE-1); momentum
   `v *= 0.998^dt`, rubber band 0.55, none under reduced motion; translation rounded to device pixels. On resize,
   fit-width stays fit-width, otherwise zoom and the top page point stay (ADR-0006 §6); the page never reflows
   (02-editor §6). The `view.zoomIn`/`zoomOut` step and the ctrl-wheel factor are provisional named constants in
   `camera/constants.ts`, each with a comment that no doc defines it, flagged for Q1. Double-tap fit is B12's.
4. **Virtualisation and doc lifecycle (ARCH §7.2).** Visible pages mounted on the `visible` lane; ±1–2 mounted on
   `prefetch`; ±3–6 unmounted with docs open; beyond ±6 released through `docs.release` unless queued writes or
   pinned by undo. A blank page has no doc until its first content; `ensureMeta` runs in the same `history.run`.
   Open 100 pages ≤ 500 ms warm (ADR-0002 §11) is measured on the harness.
5. **Rendering (ADR-0002 §6).** DOM `.viewport > .world > .page × (visible ± 2) > canvas.tile.base / ink,
   .text-layer`, plus `canvas.wet` and `.overlay`, fixed z-order. 512 × 512 device-px tiles plus a half-viewport
   margin; one LRU pool capped at 250 MB (w × h × 4), ≤ 4096 px a side; settled zoom rounded to 1/64, re-render about
   120 ms after settle, visible then margin, time-sliced ≤ 8 ms per frame, re-render ≤ 250 ms. `Path2D` cache
   {path, bbox, createdAt} filled through B1a `traceOutline` (Path2D is a `PathSink`), evicted on unmount or remove.
   **Fill rule (seam 1):** every stroke draw (tiles, the wet canvas, `renderPageToCanvas`, thumbnails) builds one
   `Path2D` from `traceOutline` and fills it once with `OUTLINE_FILL_RULE`; role `'highlighter'` is for tool 4 only
   and every other tool is `'pen'` (B1p's pencil grain is reverse-wound holes and relies on it).
   Shared 512² highlighter scratch canvas, skipped when a tile has no highlighter strokes; composite from B1a
   `highlighterComposite` by `PageBackground.tone(page)` (`unknown` is treated as light). DPR from
   `devicePixelRatio`, re-read on change. `will-change: transform` only during gestures; verify text crispness in
   WebKit. `TileRenderer` interface per ADR-0002 §6. Skip strokes failing `canRender`; count D3 decode failures into
   `status.decodeFailures` (B1a Seams).
6. **Wet ink and prediction.** Drawn in `pointermove`, never rAF, into the dirty rect from `dirtyBounds`; predicted
   tail from `getPredictedEvents()` capped by config at 2 samples / 16 ms and off when absent or
   `caps.predictedEvents` is false; `builder.peek(predicted)` never commits predicted samples. No layout reads in the
   hot path (viewport rect cached from ResizeObserver). On `pointerup`: commit, draw into tiles and clear wet in the
   same frame. **E1:** wet and committed strokes use the same `outlineStroke` path and fill rule, proven with the
   recording context. Budgets: ≤ 4 ms p95 per pointermove, wet draw ≤ 1.5 ms, ≤ 18 ms lag.
7. **Input router (ADR-0006 §1).** On `.viewport`: pointer events plus `lostpointercapture`; capture for pen and
   mouse; coalesced samples with the `[event]` fallback and the USB-C pressure-0 rule (ADR-0002 §7); non-passive
   touch listeners only for `preventDefault`; WebKit `gesture*` always prevented; `wheel` scrolls, ctrl/⌘+wheel and
   trackpad pinch zoom around the pointer; `contextmenu`, `selectstart`, `dragstart` prevented except under the editable
   rule below. Claims pending →
   tool | gesture | palm | cancelled. Client → viewport → page pt; builds B1a `PointerReading`s and forwards
   `caps.twistSeen`. Pen → active tool; pen-down ends touch gestures; touches are ignored while the pen is down,
   hovering or in the `penLockoutMs` cooldown. Mouse: left = tool (mouse as pen on desktop), middle = pan. Touch:
   while `installGestures` returns `null`, 1 finger is ignored (PRD §11 default Scroll is B12's) and 2 fingers go to
   `minimalPanPinch`. Order per contact: palm shield (item 9), then the selection interceptor, then the tool or the
   recogniser. **Interceptor (S1, J3):** the router asks the `setPointerInterceptor` function first for every pen
   and mouse down, and for every 1-finger touch down the palm shield lets through, in any 1-finger mode (`scroll`,
   `draw`, `nothing`); a returned `PointerClaim` gets that contact's moves, up and cancel, and the contact never
   reaches the tool or the recogniser. `reclassifyAsPalm` calls `claim.onPointerCancel(p, 'palm')`; the draw-mode
   handover (ADR-0006 §2 rule 8) treats a 1-finger claim like a provisional finger stroke. **Editable rule (T4):**
   for pen, mouse and single-touch downs inside the focused `[contenteditable="true"]` in `.text-layer`, the router
   never claims, captures or calls `preventDefault`, whatever the active tool, and the same holds for their
   `touchstart`, `selectstart`, `contextmenu` and `dragstart`, so the Pencil writes with Scribble there; a second
   touch still goes to the recogniser and 3-finger touches go to iPadOS (B12). `data-pen-active="true"`
   on the editor root while the pen is down plus `penLockoutMs` (02-editor §3.2). The first pen event calls
   `device.markPenSeen()`.
8. **Lifecycle safety (E2) and contact tokens (E4).** `blur`, hidden (via `bridge.onVisibility`) and
   `lostpointercapture` end a stroke like `pointercancel` with reason `lifecycle`. On `pointercancel`, discard
   strokes shorter than `cancelShortMs` or starting in a bottom corner of `cornerPt`, otherwise commit visible ink
   (ADR-0006 §2). `scheduler.beginContact()` per pen contact; its unsubscribe runs exactly once on `pointerup`,
   `pointercancel`, `lostpointercapture`, `blur`, hidden, palm reclassification (hook
   `router.reclassifyAsPalm(pointerId)` that B12 calls) and `destroy()` (ARCH §7.1; A4x B1b bullet).
9. **Recogniser seam (ADR-0006 §3).** `gesture.ts` defines `GestureRecognizer` as the pure
   `(state, event, config) → (state, effects)`; `minimalPanPinch.ts` implements 2-finger pan and pinch (start when a
   contact moves > 8 pt or the distance changes > 8 pt, no rotation, momentum after 80 ms > 0.05 pt/ms, 300 ms
   spring). B12 swaps it through `installGestures` (item 1, J4), whose `GesturesInstall` supplies the full
   recogniser and the palm shield; the router, contacts and effects types stay. Recogniser effects include: claim a
   contact for the active tool, claim it for the camera (scroll, pan, pinch, momentum), and invoke an action with
   `source: 'gesture'` and a `point`. **`PalmShield` (J4):** a hook type in `src/engine/input/` that sees every
   contact event (pen, touch, mouse) with timestamps before routing; holds a touch pending for up to `grazingMs`,
   then releases it with its buffered samples replayed in timestamp order, or rejects it; can reclassify a live touch
   through `reclassifyAsPalm`; and gets rollback hooks for camera pan and zoom from touches younger than
   `penArrivalMs` (ADR-0006 §2 rule 4).
10. **`engine/input/config.ts` (ADR-0006 §11, J1).** Exports the frozen record `INPUT_CONFIG` and `clampConfig`. Every
    entry is `{ value, min, max }`, clamped by `clampConfig` on read (other specs' `INPUT_CONFIG.<name>` means that
    entry's value); entries
    without a documented range use min = max = value, each with a comment naming its source. Palm, with device
    overrides `palm.<name>` arriving through `DeviceSettings.palm`, clamped (ADR-0006 §2): `contactSizePt` 40
    (32–56), `penLockoutMs` 300 (100–600), `grazingMs` 50 (0–120), `penArrivalMs` 750 (300–1500), `cancelShortMs`
    80 (40–200), `cornerPt` 48 (24–96), `edgeGuardPt` 24 (16–32), `handoverMs` 250 (150–400); also
    `penArrivalRollbackEaseMs` 120. Recogniser (ADR-0006 §3): `panSlopPt` 8, `pinchSlopPt` 8, `multiFingerArrivalMs`
    75, `tapMaxDurationMs` 240, `tapSlopPt` 12, `doubleTapWindowMs` 300, `doubleTapDistancePt` 24, `holdRepeatMs`
    120, `longPressMs` 450 (passed to U1 `FocusPuck`), `longPressDriftPt` 10, `momentumWindowMs` 80,
    `momentumMinVelocityPtPerMs` 0.05, `springBackMs` 300, `pinchSnapFitRatio` 0.9. Pencil, snap and scribble:
    `snapDriftPt` 4, `snapMorphMs` 120, `angleLockToleranceDeg` 5, `scribbleMinReversals` 3, `scribbleTurnAngleDeg`
    150, `scribbleWindowMs` 700, `scribbleMinPathDiagRatio` 4, `scribbleBoxInflatePt` 4,
    `scribbleTargetOverlapRatio` 0.5, `scribbleFadeMs` 150, `webHapticPulseMs` 120. Prediction (ADR-0002 §6):
    `predictionMaxSamples` 2, `predictionMaxMs` 16. No `holdDelayMs` or `snapDelayMs` (synced; their defaults and
    ranges live only in B2's `model/prefs.ts`: `DEFAULT_GESTURES`, `GESTURE_RANGES`, `GESTURE_ACTION_KEYS`) and no
    `highlighterLockDeg`. The eight `palm.*` defaults and ranges also live in B2w's `keys.ts`; B1b's adapter test
    asserts both sides are equal. B12 owns `config.ts` and `config.test.ts` afterwards and may widen ranges via
    ADR-0006 §11.
11. **Ballpoint (`builtin/ballpoint.ts`).** One `Tool` registered as `ballpoint` through `ToolRegistry`, built on
    `createOutlineBuilder`/`finish`; default style Obsidian `ink.pen.obsidian` (`tokens.md` §2.2), width 2 pt
    (03-tool-options §2.1), stabiliser 0. Writes via `setStroke` inside `history.run` with `encodeStroke`; strokes
    over `MAX_SAMPLES` split with `sliceStroke` at 20,000 (joins render as two butt-ended outlines; note it).
    `onPointerCancel` honours item 8. B3 adds every other tool and the options UI.
12. **History wiring (ARCH §6.2, §7.3).** Every engine write runs in `history.run(label, meta)` with meta
    {pageId, camera, selection}; `HistoryBusyError` → input ignored for that contact, no throw; `group(label)` is
    exposed on `ToolContext.history` so B3's SHP-1 two-run case works. `undo()`/`redo()` return entry|null; on an
    entry, restore meta, scroll the page into view and announce (`editor.undoAnnounce`/`redoAnnounce`).
    `canUndo`/`canRedo`/`busy` feed the `history` topic.
13. **Remote and tab apply (ARCH §7.4).** `PageChange` with origin `remote`/`tab` → `hlc.observe(createdAt)` of each
    decoded stroke (B2 §5), invalidate exactly the affected tiles (bbox + half width + 1 device px), update the page's
    rbush, drop its Path2D entries; the wet canvas and the active builder are never touched.
14. **Device-only state (ARCH §3; ADR-0003 §9).** `deviceSettingsAdapter.ts` exports
    `createEngineDeviceSettings(device)`, mapping B2w's store (B2w §5) to the engine `DeviceSettings` and clamping
    `palm.*` to config. Engine `DeviceSettings` and the adapter carry marked owner blocks: `toolsState` /
    `setToolsState` (B3), `lassoFilters` / `setLassoFilters` (B3s) and B1b's `edgeProtection` (J6, item 18).
    B1b's keys.ts block adds `editor.lastView: Record<notebookId, {pageId, zoom, topPt,
    openedAt}>`, bounded to the 200 most recently opened notebooks (oldest `openedAt` dropped on write; purged
    notebooks dropped too); written when the viewport settles, on hidden and on destroy; `?page=` wins on open. When
    `?page=` equals `editor.lastView[notebookId].pageId`, the stored `zoom` and `topPt` apply too, so a silent OAuth
    renewal (B11w) or a reload comes back to the exact view; a different page opens as `?page=` alone does. Back
    to the library and reopening restores the exact view.
15. **Spatial index and the selection boundary.** One rbush per loaded page indexing `strokeBounds` + 1 device px;
    `rbush.d.ts` shim typed for the members used plus a type test (no new package). B1b ships `HitTestApi` (point and
    rect queries over rbush, then B1a `strokeTouches`), `OverlayApi`, `WetInkApi`, `CameraApi`, `PagesApi`,
    `ToolSettingsApi` (in-memory default style until `installTools` supplies one) and the `selection` topic;
    `SelectionApi` = { `get`, `set(selection: SelectionSnapshot)`, `clear`, `toMeta`, `restore`, `subscribe`,
    `registerPasteSource(source: PasteSource)`, `registerTapHandler(handler: (tap: TapEvent) => boolean)` } (seam 7;
    `PasteTarget`, `PasteSource` and `TapEvent` in `types.ts`, `at` in page pt) is a typed stub that always reports
    empty, with both register members no-ops returning a no-op `Unsubscribe`, until `installSelection` supplies one
    (B3s asks paste sources in registration order and calls tap handlers newest first; `true` consumes the tap).
    Lasso, selection state, the selection bar, transforms and the transform measure
    are B3s's. **Coordinates and new members (T17, N2):** `ActionContext.point` is in client coordinates.
    `CameraApi.reveal(clientRect, { marginPx? })` pans minimally, never zooms and is instant under reduced motion;
    the visible area is `.viewport` ∩ the visual viewport. `camera.toClient(pageId, atPt)` maps a page point to
    client coordinates. `--nen-zoom` on `.world` is set at most once per frame. `PagesApi` gains `pageAt(clientPt):
    { pageId; at } | null`, `scrollToPage(pageId, { smooth? })` (smooth only without reduced motion),
    `invalidateBackground(pageId?)` and `itemEnv(pageId): ItemEnv | null` (item 16), and (seam 4)
    `excludeFromTiles(pageId, ids): Unsubscribe`, ref-counted per id: an excluded stroke or item is left out of the
    live editor tiles until every holder has unsubscribed (thumbnails and `renderPageToCanvas` are not affected);
    `SelectionEnv.excludeFromTiles` delegates to it (B8's ink replay uses it). No new `Engine` methods.
16. **Registries and actions (ARCH §6.5–§6.6; ADR-0006 §5).** `createToolRegistry`, `createBackgroundRegistry`,
    `createItemKindRegistry`, `createActionRegistry` with every member named there; types include `ExportItem`,
    `ExportEnv` and `Action.icon?: string` (narrowed by U1 `isIconName`); `ActionRegistry.changed()` tells
    subscribers that `enabled`/`checked` states may have changed. `plainBackground.ts` registers a real plain
    paper `template` background (paper colour from the page's paper token, tone from the paper) before composition
    step 4; the background registry keeps a stack per kind, the newest registration wins and its `Unsubscribe`
    restores the previous one (N3), so B4 registers `'template'` at step 4 and never edits B1b's file. Engine
    actions, registered on creation and removed on destroy: `history.undo`, `history.redo`,
    `tool.select:ballpoint`, `view.zoomIn`, `view.zoomOut`, `view.zoomFit`, `view.zoom100`, `page.next`,
    `page.prev`, `none`. Each has a visible control (item 17; ADR-0006 §9). Stroke-end filters (ARCH §6.5–§6.6,
    amended 2026-12-07): `createStrokeFilterRegistry`, `EngineDeps.strokeFilters` and `ToolContext.strokeEnd.run`,
    which runs the engine's filter instances (created once per engine, `destroy()`ed with it) in registration order
    and returns `true` when one consumed the stroke. The ballpoint calls it in `onPointerUp` before committing; on
    `true` it commits nothing and clears its wet ink in the same frame. B1b registers no filter (B12 adds `scribble`).
    `ToolContext` gains `engine` and `emitGesture(event)`.
    **Engine extensions (T1):** `EngineExtensionRegistry { register(id, factory: (ctx: EngineExtensionContext) =>
    EngineExtension): Unsubscribe; ids(): string[] }` with `EngineExtension { destroy(): void }`, in `registries/`,
    id rules as `StrokeFilterRegistry`; `EngineDeps.extensions`, an `extensions` member in B1b's `AppServices` block
    (composition step 3). Factories run once per engine in registration order, after the engine's own actions and
    before `mount()` resolves; `destroy()` runs in reverse order before docs are released; a throw is caught and
    logged; a late registration applies only to later engines. `EngineExtensionContext` = { `engine`, `notebookId`,
    `tools: { activeId(), select(id): boolean }`, `actions`, `history`, `camera`, `pages`, `hit`, `overlay`,
    `selection` (seam 6: the installed `SelectionApi`, else the stub; B6 selects inserted images through it), `items`,
    `model`, `prefs`, `device`, `ids`, `hlc`, `clock`, `strings`, `announce` }: no `emit`, `activateTool`, `page()`
    or `pageAt()`; `tools.select` is the engine's one tool switch.
    **Item environment (T3, T18):** `ItemEnv { engine; pageId; notebookId; tone(): 'light' | 'dark' | 'unknown';
    readOnly(); page: PageAccessor; subscribe(cb) }`, where `subscribe` fires when tone or read-only state change;
    the same object is passed to `render?`. Each `dom` item gets one host element (`data-item-id`, in z-order) inside
    `.text-layer`, passed to `mount(el, item, env)` and removed after `unmount`; `update` runs on every record change
    and `unmount` on delete, trash, virtualisation and destroy. `pages.itemEnv(pageId)` is `null` while the page is
    unmounted. `ItemKind` gains `capture?(item, page: PageAccessor): unknown` (bytes for text), `prepareClone?(item,
    { notebookId, registerAsset, payload }): Promise<CreateItemInput>` and `onTap?(item, at, ctx, env: ItemEnv):
    boolean`.
17. **Editor screen (`src/app/editor/`).** `index.tsx` is the fixed entry (B0-fix 3) and default-exports the screen;
    B1b's compose.ts line is `registerScreen('editor', { load: () => import('@/app/editor'), skipLink })` with a
    literal `import()` (B0-fix 4). `EditorScreen.tsx` mounts the engine (`mountEngine.ts`) and renders U1
    `EditorChrome`; row layout comes only from U1 `overflowFor(width, items, { largeText })` over
    `toolbar-rows.json` (F1: nothing clips at 860–1179 pt; n2 at ≥ 150% text); B1b never re-implements row logic.
    `toolbarItems.ts` maps each row id to an action id; an item renders only once its action exists (no disabled
    placeholders). After B1b: back, pen, undo, redo, More (U1's Zoom row filled with −/100%/+/Fit, plus page
    previous/next). Later owners register actions and items appear: highlighter, eraser, shapes, previousTool,
    presets, focus (B3); lasso (B3s); the page pill (`editor.pageIndicator`), zoom stepper and the page rows (B4;
    page navigation then moves to the pill); text (B5); record (B6/B8); share (B7). B1b pre-wires the rows other
    tasks fill (B3 rows; `text` → `tool.select:text`; `addPage` → `page.insertAfter`; `pageNavigator` →
    `page.navigatorToggle`; `moreExtraItems` rows `page.paperTemplate` and `page.toggleRightMargin` in group `page`;
    `help.shortcuts` as the Help row "Gestures & shortcuts"), each rendered only while its id is registered; after
    B1b only B3 edits `toolbarItems.ts` and the `EditorChrome` binding. `aria-keyshortcuts` from the registry.
    Shortcuts on B1b's actions (PRD §6.3): `history.undo` ⌘Z and `history.redo` ⇧⌘Z (both `inEditable`),
    `view.zoomIn` ⌘= and ⌘+, `view.zoomOut` ⌘-, `view.zoomFit` ⌘0, `page.prev` PageUp and ⌥↑, `page.next` PageDown
    and ⌥↓; `view.zoom100` and `tool.select:ballpoint` have none (P is B3's `tool.select:pen`). Read-only:
    drawing items `aria-disabled`, scroll and zoom stay.
    **Sync slots (B11w rulings):** B1b's `SlotMap` owner block declares `editor.documentPill.sync`
    `{ presentation: 'chipShort' | 'chipFull' | 'icon' }`, `editor.more.statusRow` `{}` and `editor.banner`
    `{ notebookId }`. `EditorScreen` passes
    `syncSlot={(p) => <Slot name='editor.documentPill.sync' presentation={p} />}`
    and `statusRow={<Slot name='editor.more.statusRow' />}` to `EditorChrome`, plus statusStore's `syncState` as its
    `syncState` prop (U1 picks the presentation and the compact More badge; B1b never recomputes width rules).
    **Wave-3a slots (J9, N2):** B1b's `SlotMap` block also declares `editor.overlay` { `engine: Engine`, `notebookId:
    string`, `widthClass: WidthClass`, `hand: WritingHand` }, `editor.toolOptionsPanel` { `toolId: string`, `close():
    void` }, `editor.pageIndicator` { `engine`, `notebookId`, `widthClass`, `hand` }, passed to `EditorChrome`'s
    `pageIndicator` prop, and `editor.columnFooter` { `engine`, `notebookId` }, rendered as the last child of
    `.world`. Fills read `engine.getSnapshot` / `subscribe` and run actions through `useServices().actions.invoke`.
    **Wave-3b slots (seams 2, 3):** `editor.dockedPane` { `engine`, `notebookId` }, rendered as a flex sibling
    directly above `.viewport` and empty until filled (B3x's zoom box), and `editor.puckAccessory` { `engine`,
    `notebookId` }, rendered with `<Slot>` into U1's `EditorChrome` `puckAccessory` prop, fills in order (B8's
    Focus Mode recording badge).
    **`installs.ts`:** `src/app/editor/installs.ts` runs the per-owner install blocks (B1b, B3, B3s, B4, B5, B12;
    slot fills and engine-side registrations). B1b's block holds the ballpoint registration line; B3 may move it
    into its own block (B3-15).
18. **A11y and zoom prevention.** The skip link `a11y.skipToPage` focuses the canvas region, which has
    `tabindex="-1"` and is no Tab stop (m8, n1). Each `.page` is `role="group"` labelled with `editor.pageLabel`;
    its canvases sit in a `role="img"` wrapper labelled `editor.pageInkLabel`, and `.text-layer` is a sibling of that
    wrapper, so static text stays readable (PRD §7.3, T11).
    The editor uses U1's single `main` and its id. Page zoom is prevented only inside `.viewport` (`touch-action:
    none`, gesture*, ctrl-wheel), never through the viewport meta (ADR-0006 §7); the library and settings keep
    browser zoom. B1b applies `DeviceSettings.edgeProtection` through `bridge.setEdgeDeferral` when the editor opens
    and on every change, and resets it to `'none'` on destroy (ADR-0006 §8, J6); B12 never calls it.
19. **Banner, trash and purge.** Read-only (`docs.isReadOnly`, D4) shows U1 `SafetyBanner` with
    `state.readOnlyBanner`, `state.readOnlyBody`, `state.checkUpdate` (ARCH §8). The banner area also renders
    `<Slot name='editor.banner' notebookId={id} />` beside it (B11w's quarantine banner fills it). `purgeWatch.ts` is
    the permanent mechanism: it observes `services.library.accessor` and checks B2 `isTrashed`/`isPurgeValid` for
    the open notebook. A sibling tab's `markPurged` + `flush()` broadcasts `lib` on `nen-docs`, and sync applies
    arrive the same way, so one path covers this tab, other tabs and devices. On trash or purge: `engine.destroy()`
    (queued writes commit), `router.navigate` to the library with replace, then a polite announcement
    (`editor.closedTrashed` or `editor.closedPurged`). An unknown notebook id goes to the library with
    `editor.notFound`. B1b imports nothing from B9.
20. **`touchModified` cadence (B2 §2: "cadence is B1b's").** On the first local edit after open, then on hidden and
    on destroy if local edits happened since the last touch; driven by `status.localEditCount`.
21. **Strings.** `engineStrings.ts` builds `EngineStrings` from `t`; the type and the builder carry marked owner
    blocks for B3, B3s, B5 and B12, empty after B1b (B12 fills `undoRepeatHud` and `redoRepeatHud`). B1b's en.ts
    block adds 15 keys plus the colour names, each with a
    `// src: <doc> §<section>` comment: `editor.zoomIn`, `editor.zoomOut`, `editor.zoom100` (ADR-0006 §9),
    `editor.pageNext`, `editor.pagePrev` (ADR-0006 §5), `editor.pageLabel` (PRD §7.3), `editor.canvasLabel`,
    `editor.controlsLabel` (02-editor §6), `editor.undoAnnounce`, `editor.redoAnnounce` (`ia.md` §5),
    `editor.opening` (`ia.md` §4.2), `editor.closedTrashed`, `editor.closedPurged` (ARCH §7.6), `editor.notFound`
    (ADR-0002 §4), `editor.pageInkLabel` ("Handwriting", PRD §7.3, T11); and `color.<name>` for every `tokens.md`
    §2 name (T10), which B3 and B5 reuse.
22. **Traces, diagnostics, harness.** `traces/` defines `.nentrace.json` (ADR-0007 §9 fields plus viewport),
    `recordTrace` behind a diagnostics flag and `replayTrace` used by harness E2E. `diagnostics/` exposes INK-9
    counters (rAF Hz, coalesced and predicted counts, JS ms per move, pen telemetry, tile MB) as a subscribable
    source for B12's HUD, plus a pixel probe. `src/harness/` mounts the engine from the real B2 factories (no `app` or
    `test` import), keeps `window.__nen.storage` and `window.__nen.services`, adds `__nen.harness.trace` and probes.
    `src/app/editor/e2e.ts` adds `__nen.editor` (snapshots, probe) in e2e builds by `declare global` augmentation of
    U1's hooks interface.
23. **Render-a-page seam for B4.** `renderPageToCanvas(ctx, page, zoom, env)` in `render/renderPage.ts` uses the same
    layer renderers as tiles (ADR-0002 §6 thumbnails); B4 builds thumbnails on it.

## Seams with parallel and later tasks
- **B9, B11, B14 (wave 2, parallel):** no imports either way; E2E seeds through `__nen.services.seedNotebook` and
  navigates `#/n/<id>`. B11's remote apply reaches B1b only as `PageChange` origin `remote` and `lib` updates.
- **B3 (as amended 2026-12-07):** fills `tools/` through `installTools` (item 1), the `installs.ts` B3 block, the
  `ToolSettingsApi` and `EngineStrings` B3 blocks and the `toolsState` device block; registers tools and actions;
  its pens call `strokeEnd.run` like the ballpoint; may move `builtin/ballpoint.ts` and its install line; alone
  edits `toolbarItems.ts` and the `EditorChrome` binding after B1b; fills `editor.toolOptionsPanel`.
- **B3s:** fills `selection/` through `installSelection` (`SelectionEnv`, `setPointerInterceptor`, `PointerClaim`,
  `excludeFromTiles`, `renderSelection`), the `lassoFilters` device block and its `EngineStrings` block; calls
  `ItemKind.capture?`, `prepareClone?` and `onTap?`; implements `registerPasteSource` and `registerTapHandler`
  (item 15, seam 7).
- **B12:** `installGestures` (`GesturesEnv`, `GesturesInstall`, `PalmShield`, item 9), `palm/**`, `config.ts` and
  `config.test.ts` after B1b, the `// B12` blocks, `reclassifyAsPalm`, `view.panHold`, the `scribble` stroke-end
  filter (item 16) and its `src/ink/index.ts` export line, the `editor.overlay` HUD, 1-finger modes; never calls
  `setEdgeDeferral` (item 18).
- **B4:** an engine extension for page actions and state (item 16), `editor.pageIndicator` and
  `editor.columnFooter` fills (item 17), the 12 `page.*` actions, `pages.pageAt` / `scrollToPage` /
  `invalidateBackground` (item 15), `'template'` on the background stack (item 16), `renderPageToCanvas`, zoom
  stepper (More keeps the Zoom row as the second place, 02-editor §6).
- **B5:** the `text` engine extension, `ItemKind` dom layer with `ItemEnv` hosts (item 16), the editable router rule
  (item 7), the page group structure (item 18), `camera.reveal`, `camera.toClient`, `--nen-zoom` (item 15).
- **B8:** `recordingClock` (the marked `// B8` line in `mountEngine.ts`, item 2, seam 5), an
  `editor.puckAccessory` fill (item 17, seam 3), `pages.excludeFromTiles` for ink replay (item 15, seam 4) and a
  tap handler (seam 7). **B8, Q1:** traces and `npm run bench` reuse `traces/` and the harness; Q1 reviews the
  provisional zoom constants.
- **B1p, B3x, B6 (wave 3b):** B1p's pencil grain relies on the fill rule (item 5, seam 1); B3x's zoom box fills
  `editor.dockedPane` (item 17, seam 2); B6 selects inserted images through `EngineExtensionContext.selection`
  (item 16, seam 6) and registers a paste source (item 15, seam 7).
- **B11w (wave 3a):** fills `editor.documentPill.sync`, `editor.more.statusRow` and `editor.banner` from its
  composition step 6 and sets statusStore's `syncState`; it relies on item 14's camera rule for silent renewal.
  B1b imports nothing from `src/app/sync/**`.
- **Coordinator post-merge check (B1b + B9):** open a notebook from the library, Back restores the exact library
  view and reopening restores the editor view; a purge in a sibling tab closes the editor.

## Tests
- **Unit (Vitest):** camera clamp, momentum, rubber band, resize rules; virtualisation table and release rules;
  pool LRU, cap and release (PRD §7.1); Path2D eviction; router state machine; every token exit named
  `E4: releases contact on <exit>`; config clamp boundaries on both sides; registries (dupes throw in dev);
  `rbush.d.ts` type test; registries/actions import-graph test (no core); adapter clamping; `editor.lastView` bound
  at 200; purge watcher (trash, purge, sibling `createTestServices` sharing the IDB factory and broadcast);
  stroke-end filters (registration order, first `true` wins, a consumed stroke commits nothing, no wet ink left);
  `editor.lastView` camera rule (`?page=` matching the stored `pageId` restores `zoom` and `topPt`; a non-matching
  `?page=` does not); the three sync slots (a test fill appears in DocumentPill at ≥ 507 pt with the presentation
  U1 passes, as the first More row at compact, and in the banner area with the right `notebookId`); statusStore's
  `syncState` reaches `EditorChrome`; engine extensions (registration order, a throwing factory is logged and the
  rest run, reverse-order `destroy()` before docs are released, a late registration applies only to later engines);
  `ItemEnv` hosts in z-order, removed after `unmount`, `subscribe` on tone and read-only changes; the editable rule
  (T4) with each registered tool; the eight `palm.*` defaults and ranges equal in `keys.ts` and `config.ts`; the
  background stack (newest wins, `Unsubscribe` restores the previous); `pageAt`, `reveal`, `toClient` and
  `--nen-zoom`; interceptor order and `onPointerCancel(p, 'palm')` on `reclassifyAsPalm`; `actions.changed()`;
  `edgeProtection` reaching `setEdgeDeferral` on open, on change and `'none'` on destroy; the three `null`
  install stubs leave the engine's defaults in place; the wave-3b seams (the fill rule on wet ink, tiles and
  `renderPageToCanvas`; `excludeFromTiles` ref-counted per id; the selection stub's no-op register members; the
  `editor.dockedPane` and `editor.puckAccessory` fills).
- **fast-check:** camera screen↔page round-trip < 0.01 pt (PAGE-1); undo∘redo through the engine restores the doc.
- **Invariants:** `E1` recording-context draw calls equal for wet and committed; `E2` blur, hidden and lost capture
  end strokes as cancel; `E4` above; `D4` read-only never writes.
- **E2E (Playwright, B0 projects, ports from `scripts/port.ts`):** `[INK-1][INK-2]` draw, commit, reload, still
  there; `[HIST-1]` undo/redo plus announcement; `[GEST-1]` 2-finger pan and pinch; cancel paths; zoom prevention in
  the editor vs the library; skip link (m8, n1); axe light and dark; `@layout` widths plus 200% text at
  744/1024/1180 (n2); `@desktop` wheel, ctrl-wheel, mouse draw, middle pan; two-tab apply; trash and sibling-tab
  purge while open; reopen restores the view; StrictMode mount/destroy leaves no tokens or canvases; trace replay;
  axe passes on the page `role="group"` and ink `role="img"` structure.
- **Coverage:** engine 75/65 (ARCH §11). **Local measurements** (Q1 owns the bench script): pointermove p95, wet
  draw, 3,000-stroke fps, open 100 pages, re-render, pool MB, against ADR-0002 §11, recorded in the note.

## Out of scope
Other tools, presets, options (B3); lasso and selection (B3s); templates, PDF, thumbnails UI, page actions (B4); text
(B5); audio (B6,
B8); export (B7); palm shield, 1-finger modes, keymap, HUD (B12); real-iPad latency and Jetsam checks (Q1, H1,
ARCH §13); the bench script (Q1).

## Acceptance checklist
- [ ] Every deliverable 1–23 present; `npm run ci` and `check:bundle` green; the engine stays out of the library
      chunk and the editor chunk is within its budget.
- [ ] E1, E2, E4, D4 tests named exactly; fast-check properties pass; coverage engine ≥ 75/65.
- [ ] All E2E above pass on webkit-landscape, webkit-portrait, chromium-landscape, `@layout`, `@desktop`.
- [ ] No import from B9 or any feature; `__nen.storage` and `__nen.services` still work; READMEs updated.
- [ ] Toolbar only through `overflowFor`; no disabled placeholder controls; all copy from catalog keys with
      provenance comments for the 15 added keys and the `color.<name>` keys.

## Hand-off extras
Measured budgets table; the provisional constants (zoom step, wheel factor) and the config entries with min = max;
the 15 added keys and the colour keys; the WebKit text-crispness result; the exact install, palm and `// B12` hook
points for B12; the `ToolsEnv` and `SelectionEnv` members for B3 and B3s; the `editor.lastView` shape.

## Coordinator rulings (2026-12-07)
1. `EngineDeps.model: ModelContext` (ARCH §6.4 amended). 2. B1b creates `engine/input/config.ts` with its own
entries; B12 owns it after (ARCH §2 amended). 3. Unranged entries: min = max = value with a source comment.
4. Zoom step and wheel factor: provisional, flagged for Q1. 5. Ballpoint Obsidian, 2 pt, stabiliser 0; may move to
`tools/` in B3. 6. Real plain paper background until B4. 7. B1b's purge watcher is permanent; nothing from B9.
8. `editor.lastView` device-only, bounded to 200 notebooks. 9. `touchModified` cadence as item 20. 10. `AppServices`
`actions`/`tools`/`backgrounds`/`items` in B1b's owner block at composition step 3. 11. `renderPageToCanvas` is B4's
seam. 12. No disabled placeholders; 1-finger ignored until B12; layout only via `overflowFor`. 13. Unknown tone =
light; U1's single `main` id. 14. 14 keys in B1b's en.ts block with `// src:` comments; `EngineStrings` is B1b's.
15. Engine `DeviceSettings` plus app adapter; `DocStore` is a structural `DocProvider`. 16. Zoom and page rows in
More until B4. 17. Scaffold fixes as in Allowed paths and item 22; benches are Q1's. 18. Selection boundary as
item 15. 19. (Wave-3a rulings) Stroke-end filters as item 16; `strokeFilters` joins B1b's `AppServices` block at
composition step 3 (ARCH §5, §6.4–§6.6 amended), so B12's scribble-to-erase never edits B3's pens.

## Wave-1 names used
- `src/ink` (B1a §1–§7): `PointerReading`, `toSample`, `pressureSource`, `createOutlineBuilder` (`push`, `peek`,
  `current`, `dirtyBounds`, `finish`), `outlineStroke`, `traceOutline`, `OUTLINE_FILL_RULE`, `canRender`,
  `strokeBounds`, `strokeTouches`, `sliceStroke`, `encodeStroke`, `decodeStroke`, `MAX_SAMPLES`,
  `highlighterComposite`, `resolveInkColor`, `StrokeData`, `StrokeStyle`; `src/lib/pure/geometry.ts` `Point`,
  `Rect`, `Matrix`, `Unsubscribe` (B1a §1).
- `src/model` (B2 §2–§3): `Hlc` (`now`, `observe`, `current`), `pageOf`, `meta`, `ensureMeta`, `stroke`,
  `strokeIds`, `setStroke`, `deleteStroke`, `items`, `observe`, `ReadOnlyDocError`, library `touchModified`,
  `isTrashed`, `isPurgeValid`, `createNotebookHistory`, `HistoryBusyError`, `PageChange`, `OriginKind`,
  `ModelContext` (ARCH §6.2). `DocProvider` (ARCH §6.2), `DocStore` (B2 §5, ARCH §6.3), `Scheduler.beginContact`,
  `enqueue` (ARCH §6.1).
- B2w (coordinator brief), B2w §2, §5, §7: `AppServices` (`docStore`, `model`, `prefs`, `library`, `device`,
  `scheduler`, `clock`, `ids`, `hlc`), `useServices`, `ServicesProvider`, device store `get`/`set`/`subscribe`, keys
  `oneFingerMode`, `palm.*`, `hoverPreview`, `handedness`, `penSeen`, `createTestServices`, `window.__nen.services`
  (`seedNotebook`, `snapshot`, `failNextTx`, `clearFaults`); as amended: `blobPins`, `edgeProtection`.
- B2 (as amended): `CreateItemInput`, `PageAccessor`, `setGesture`, `DEFAULT_GESTURES`, `GESTURE_RANGES`,
  `GESTURE_ACTION_KEYS`; ARCH §6.5: `ToolPointer`.
- U1: `registerScreen` (§9), `t` and en.ts blocks (§1), `EngineStrings` slot (§1, Seams), `isIconName` (§2),
  `ToolbarItem`, `onActivate`, `FocusPuck`, `EditorChrome` (with its `syncState` prop), `overflowFor`, DocumentPill
  `syncSlot` render prop, MoreMenu `statusRow` (§6), `useWidthClass` (§7), `statusStore` (with `syncState`),
  `SafetyBanner` (§5), `Slot`, `registerSlotFill`, `SlotMap` (Deliverable 16), `AppBoot` (§10),
  `announce`/`useAnnounce` (§10), `NenTestHooks` (§13), `PlatformBridge`
  (§14, ADR-0006 §8); shipped amendments 5–9: `WidthClass`, `WritingHand`, `MoreRowItem`, `moreExtraItems`,
  `pageIndicator`.
- Scaffold: `createRecordingContext`, `drawPenStroke`, `fingerDrag`, `fingerPinch`, `test`, `expect`,
  `waitForAppReady`, `expectNoAxeViolations`, `EDITOR_ROUTE_ENTRY`.

## Coordinator amendments (2026-12-07, B11w rulings)
1. B1b's `SlotMap` owner block declares `editor.documentPill.sync` `{ presentation }`, `editor.more.statusRow` `{}`
   and `editor.banner` `{ notebookId }`; B1b renders them through `syncSlot`, `statusRow` and the banner area
   beside the read-only `SafetyBanner` (items 17 and 19). Allowed paths gain that owner block.
2. B1b passes statusStore's `syncState` into `EditorChrome`'s `syncState` prop (item 17).
3. Item 14: when `?page=` equals `editor.lastView[notebookId].pageId`, the stored `zoom` and `topPt` apply too;
   tests cover the matching and the non-matching page.
4. "PRD §9" becomes "PRD §11" (the 1-finger default is Scroll; Read item 3 and item 7).
5. Wave-1/2 names gain `Slot`, `registerSlotFill`/`SlotMap` and statusStore `syncState`. No B3, B3s or B12 slots
   are added here.

## Coordinator amendments (2026-12-07, wave-3a)
These supersede the earlier rulings above where they differ (rulings 2, 12 and 14).
1. S1, S3: install stubs `installTools` and `installSelection` with `ToolsEnv` and `SelectionEnv` (item 1); tools
   are B3's and selection is B3s's in Allowed paths, item 15 and Seams.
2. J1: `config.ts` holds every palm, recogniser, Pencil, snap, scribble and prediction entry (item 10); B12 owns it
   and `config.test.ts` afterwards; the palm-mirror test is B1b's.
3. J2: `toolSettings` topic and the `ToolSettingsApi` B3 block, with no snap members (item 2).
4. J3: `setPointerInterceptor` and `PointerClaim`; interceptor order and palm cancel in the router (item 7).
5. J4: `installGestures` replaces `createRouter({ recognizer })`; `PalmShield` type; `// B12` blocks; no `palm/`
   stub (items 1, 9).
6. J5: Space-pan is B12's `view.panHold` (Not yours).
7. J6: `DeviceSettings.edgeProtection` drives `bridge.setEdgeDeferral`, replacing the fixed `'bottom'` (items 14, 18).
8. J7, J8: `'gesture'` topic with `GestureSnapshot` and `GestureEvent`; `emitGesture` on `GesturesEnv` and
   `ToolContext` (items 2, 16).
9. J9, N2: `SlotMap` gains `editor.overlay`, `editor.toolOptionsPanel`, `editor.pageIndicator` and
   `editor.columnFooter` (item 17).
10. J12, N2: `toolbarItems.ts` pre-wires the B3, text, page and Help rows; B1b's PRD §6.3 shortcuts (item 17).
11. T1: `EngineExtensionRegistry`, `EngineDeps.extensions`, the `extensions` `AppServices` member and
    `ToolContext.engine` (items 2, 16).
12. T3, T18: `ItemEnv`, host elements, `pages.itemEnv`; `ItemKind.capture?`, `prepareClone?` (with `payload`,
    returning `CreateItemInput`) and `onTap?(item, at, ctx, env)` (items 15, 16).
13. T4: the router never claims or prevents downs inside the focused contenteditable (item 7).
14. T10: `color.<name>` keys are B1b's; T11: page `role="group"`, ink `role="img"` wrapper, new key
    `editor.pageInkLabel`; 15 keys plus the colour keys (items 18, 21).
15. T17, N2: `ActionContext.point` in client coordinates; `camera.reveal`, `camera.toClient`, `--nen-zoom`,
    `pages.pageAt`, `scrollToPage`, `invalidateBackground`; no new `Engine` methods (item 15).
16. N3: the background registry keeps a stack per kind; B1b registers `'template'` before composition step 4
    (item 16).
17. B3-15: B1b's `installs.ts` block holds the ballpoint line, which B3 may move (item 17).
18. `ActionRegistry.changed()` added (item 16); B1b's own action ids are unchanged.
19. `EngineStrings`, `DeviceSettings`, the adapter, `EngineTopic`/`EngineSnapshots` and `installs.ts` carry marked
    owner blocks (items 2, 14, 17, 21; `_build-common.md` "Shared files").
20. 2026-12-07 (wave-3b drafting): `recordingClock` comes from B8 (`features/audio`, ARCH §2), not B6 (item 2,
    Seams).

## Coordinator amendments (2026-12-07, wave-3b seams)
Source: `docs/notes/server-handoff/b1b-seams-2026-12-07.md`, ruled for B1p, B3x, B6 and B8. B1b built all seven
(`docs/notes/B1b.md`); the names below are the shipped ones.
1. Seam 1, fill rule: every stroke draw (tiles, the wet canvas, `renderPageToCanvas`, thumbnails) fills one
   `Path2D` from `traceOutline` once with `OUTLINE_FILL_RULE`; role `'highlighter'` is for tool 4 only (item 5).
2. Seam 2: `SlotMap` `editor.dockedPane` { `engine`, `notebookId` }, a flex sibling directly above `.viewport`,
   empty until filled; B3x's zoom box fills it (item 17).
3. Seam 3: `SlotMap` `editor.puckAccessory` { `engine`, `notebookId` }, rendered with `<Slot>` into U1's
   `EditorChrome` `puckAccessory` prop; B8's Focus Mode recording badge fills it (item 17).
4. Seam 4: `PagesApi.excludeFromTiles(pageId, ids): Unsubscribe`, ref-counted per id, live tiles only;
   `SelectionEnv.excludeFromTiles` delegates to it; B8's ink replay uses it (item 15).
5. Seam 5: one marked line `recordingClock: undefined, // B8` in the `createEngine` deps of
   `src/app/editor/mountEngine.ts`, where the shipped code builds `EngineDeps` (the seam named `EditorScreen.tsx`);
   B8 replaces only that line with `services.audio.clockFor(notebookId)` (item 2).
6. Seam 6: `EngineExtensionContext.selection: SelectionApi`, the installed one, else the stub (item 16).
7. Seam 7: `SelectionApi` gains `registerPasteSource(source: PasteSource): Unsubscribe` (registration order) and
   `registerTapHandler(handler: (tap: TapEvent) => boolean): Unsubscribe` (newest first; `true` consumes the tap),
   with `PasteTarget`, `PasteSource` and `TapEvent` (`at` in page pt); the stub's are no-ops returning a no-op
   `Unsubscribe` and B3s implements them. As shipped, `SelectionApi` also has `subscribe(cb)` and
   `set(selection: SelectionSnapshot)` (item 15).
