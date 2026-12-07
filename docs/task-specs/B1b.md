# B1b — Engine core and editor route

- **Agent / model:** Antigravity `claude-opus-5-5` (high) · **Worktree:** new child branch `b1b-engine` of
  `Kav1n/feat-notenoughnotes-ipad-app` · **Reviewer:** `gemini-4-carbon` (high) (`reviews/B1b-review.md`)
- **Date:** 2026-12-06, amended 2026-12-07 (coordinator rulings; B11w rulings, see the end) · **Depends on:** B1a,
  B2, U1 (after B0t) and B2w merged · **Blocks:** B3, B4, B5, B12 (wave 3a), B6, B8 (wave 3b), Q1

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal
Build the canvas engine core and the editor route: camera, page layout and virtualisation, the input router with
contact tokens, 512 px tiles, wet ink with a capped predicted tail, the spatial index, the three registries and the
action registry, history wiring, traces and the E2E harness, plus one basic ballpoint so a user can open a notebook,
write with Pencil, undo, pan and pinch, reload and find every stroke. Pencil feel is priority 2 after UI quality
(AGENTS.md): every ADR-0002 §11 budget is designed for, measured locally and reported. Done means E1, E2 and E4 hold
by named tests, wave-2 siblings (B9, B11, B14) are untouched, and B3/B12 fill their folders without editing core.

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
   items 3 and 4; `docs/notes/A4x.md` "Follow-ups for build specs" (B1b bullet; every item is in this spec).
5. **Design (chinook `docs/design/`):** `screens/02-editor.md` §1 (islands), §2.1 (rows), §3.2 (pen-active), §3.3
   (FocusPuck), §6 (a11y); `screens/03-tool-options.md` §2.1; `components.md` toolbar and canvas sections;
   `toolbar-rows.json`; `tokens.md` §2.2, §2.4; `ia.md` §5, §6, §8; `docs/notes/D3-recheck.md` F1, m8, n1, n2.
6. **Scaffold:** `scripts/eslint-plugin-nen/` (engine, app, harness rows), `vitest.config.ts`, `playwright.config.ts`
   projects, `e2e/support/*`, `src/harness/main.tsx`, `scripts/check-bundle.ts` (`EDITOR_ROUTE_ENTRY`),
   `src/test/recordingContext.ts`.

## Allowed paths
- `src/engine/**` except `src/engine/tools/**`, `src/engine/selection/**` (B3), `src/engine/palm/**`,
  `src/engine/gestures/**` (B12). `src/engine/input/config.ts` is created by B1b with only B1b's entries; B12 owns it
  afterwards (ARCH §2 as amended).
- `src/app/editor/**`; `src/harness/**`; B1b's seam lines in `src/app/compose.ts` (the editor `registerScreen` line
  and composition step 3) and B1b's owner block of `AppServices` in `src/app/services/`; B1b's block in
  `src/app/services/device/keys.ts`; B1b's block in `src/ui/strings/en.ts` (`_build-common.md` "Shared files"); B1b's
  owner block in U1's `SlotMap` (`src/app/slots/`, U1 Deliverable 16; never the registry itself).
- `e2e/editor-*.spec.ts`; additions (new exports, never forks) in `e2e/support/pen.ts`, `fingers.ts` and a new
  `e2e/support/editor.ts`; `src/engine/README.md`, `src/harness/README.md` (replace the stale "B1"/"B1+" owners);
  `docs/notes/B1b.md`.
- **Not yours:** tools, presets, toolbar binding, tool options, lasso, selection and the selection bar (B3);
  templates, PDF backgrounds, thumbnails, page pill, Add page, zoom stepper island (B4, U1 Seams); text (B5); palm
  shield, full gestures, keymap, Space-pan, double-tap fit, HUD UI (B12); every `src/app/library/**` file (B9);
  sync (B11, B11w); service worker (B14); `npm run bench` and the `*.bench.ts` lint pattern (Q1, ADR-0007 §9);
  `src/vite-env.d.ts` (U1).

## Deliverables
1. **Module layout after B1b.** `src/engine/`: `index.ts` (public surface: `createEngine`, `Engine`, `EngineDeps`,
   `EngineTopic`, `EngineSnapshots`, `DeviceSettings`, `EngineStrings`, `CameraState`, registry and action types),
   `types.ts`, `camera/`, `layout/` (layout, virtualisation, doc lifecycle), `input/` (`router.ts`, `contacts.ts`,
   `config.ts`, `gesture.ts`, `minimalPanPinch.ts`), `render/` (`tiles.ts`, `pool.ts`, `path2dCache.ts`,
   `highlighterScratch.ts`, `tileRenderer.ts`, `renderPage.ts`), `wet/`, `overlay/`, `spatial/`, `rbush.d.ts`,
   `registries/`, `actions/`, `history/`, `traces/`, `diagnostics/`, `builtin/ballpoint.ts` (B3 may move it to
   `tools/`), `builtin/plainBackground.ts`. Empty after B1b: `tools/`, `selection/` (B3), `palm/`, `gestures/` (B12).
   `registries/` and `actions/` import no engine core, so compose can import them eagerly while the engine stays in
   the editor chunk (ARCH §5 step 3).
2. **`createEngine(deps): Engine` exactly per ARCH §6.4 as amended.** `EngineDeps` sources in `EditorScreen`:
   `docs` = `services.docStore` (satisfies ARCH §6.2 `DocProvider` structurally); `model` = `services.model`;
   `prefs` = `services.prefs.accessor`; `scheduler`, `clock`, `ids`, `hlc` from `useServices()` (B2w §2); `tools`,
   `backgrounds`, `items`, `actions` = the `AppServices` members of B1b's owner block, filled at the composition step 3
   seam line; `bridge` from U1's `AppBoot.bridge`; `announce` from U1 `useAnnounce`; `strings` = `engineStrings(t)`;
   `device` = `createEngineDeviceSettings(services.device)`; `recordingClock` absent until B6; `initial` from the
   route (`?page=`) or `editor.lastView` (item 14). `Engine` members: `mount()` resolves when the first visible page
   is drawn; `destroy()` per ARCH §5 (removes its actions, releases docs so queued writes commit, releases every
   contact token, frees canvases with width = height = 0 and `ImageBitmap.close()`, registers nothing new, is
   idempotent and StrictMode-safe); `history`; `subscribe(topic, cb)`; `getSnapshot(topic)`. Snapshots: `tool`
   {activeId}; `selection` {empty until B3}; `history` {canUndo, canRedo, busy}; `page` {index, total, pageId};
   `viewport` {zoom, fitWidth, topPt}, at most 10 Hz; `status` {mounted, readOnly, localEditCount, decodeFailures}.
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
   trackpad pinch zoom around the pointer; `contextmenu`, `selectstart`, `dragstart` prevented. Claims pending →
   tool | gesture | palm | cancelled. Client → viewport → page pt; builds B1a `PointerReading`s and forwards
   `caps.twistSeen`. Pen → active tool; pen-down ends touch gestures; touches are ignored while the pen is down,
   hovering or in the `penLockoutMs` cooldown. Mouse: left = tool (mouse as pen on desktop), middle = pan. Touch:
   1 finger is ignored until B12 (PRD §11 default Scroll is B12's); 2 fingers → recogniser. `data-pen-active="true"`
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
   spring). B12 swaps exactly one injection point, `createRouter({ recognizer })`, for its full recogniser and
   inserts the palm shield before claims; the router, contacts and effects types stay.
10. **`engine/input/config.ts` (ADR-0006 §11).** Entries `{ value, min, max }`, clamped on read, from ADR-0006 §2:
    `penLockoutMs` 300 (100–600), `cancelShortMs` 80 (40–200), `cornerPt` 48 (24–96); device overrides
    `palm.penLockoutMs`, `palm.cancelShortMs`, `palm.cornerPt` arrive through `DeviceSettings.palm`, clamped. Entries
    without a documented range use min = max = value, each with a comment naming its source: `panSlopPt` 8 and
    `pinchSlopPt` 8 (ADR-0006 §3), `longPressMs` 450 (ADR-0006 §3; passed to U1 `FocusPuck`),
    `predictionMaxSamples` 2 and `predictionMaxMs` 16 (ADR-0002 §6). B12 or Q1 may widen ranges via ADR-0006 §11.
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
    `palm.*` to config. B1b's keys.ts block adds `editor.lastView: Record<notebookId, {pageId, zoom, topPt,
    openedAt}>`, bounded to the 200 most recently opened notebooks (oldest `openedAt` dropped on write; purged
    notebooks dropped too); written when the viewport settles, on hidden and on destroy; `?page=` wins on open. When
    `?page=` equals `editor.lastView[notebookId].pageId`, the stored `zoom` and `topPt` apply too, so a silent OAuth
    renewal (B11w) or a reload comes back to the exact view; a different page opens as `?page=` alone does. Back
    to the library and reopening restores the exact view.
15. **Spatial index and the selection boundary.** One rbush per loaded page indexing `strokeBounds` + 1 device px;
    `rbush.d.ts` shim typed for the members used plus a type test (no new package). B1b ships `HitTestApi` (point and
    rect queries over rbush, then B1a `strokeTouches`), `OverlayApi`, `WetInkApi`, `CameraApi`, `PagesApi`,
    `ToolSettingsApi` (in-memory default style) and the `selection` topic; `SelectionApi` is a typed stub that always
    reports empty. Lasso, selection state, the selection bar, transforms and the transform measure are B3's.
16. **Registries and actions (ARCH §6.5–§6.6; ADR-0006 §5).** `createToolRegistry`, `createBackgroundRegistry`,
    `createItemKindRegistry`, `createActionRegistry` with every member named there; types include `ExportItem`,
    `ExportEnv` and `Action.icon?: string` (narrowed by U1 `isIconName`). `plainBackground.ts` registers a real plain
    paper `template` background (paper colour from the page's paper token, tone from the paper); B4 adds templates
    and PDF. Engine actions, registered on creation and removed on destroy: `history.undo`, `history.redo`,
    `tool.select:ballpoint`, `view.zoomIn`, `view.zoomOut`, `view.zoomFit`, `view.zoom100`, `page.next`,
    `page.prev`, `none`. Each has a visible control (item 17; ADR-0006 §9). Stroke-end filters (ARCH §6.5–§6.6,
    amended 2026-12-07): `createStrokeFilterRegistry`, `EngineDeps.strokeFilters` and `ToolContext.strokeEnd.run`,
    which runs the engine's filter instances (created once per engine, `destroy()`ed with it) in registration order
    and returns `true` when one consumed the stroke. The ballpoint calls it in `onPointerUp` before committing; on
    `true` it commits nothing and clears its wet ink in the same frame. B1b registers no filter (B12 adds `scribble`).
17. **Editor screen (`src/app/editor/`).** `index.tsx` is the fixed entry (B0-fix 3) and default-exports the screen;
    B1b's compose.ts line is `registerScreen('editor', { load: () => import('@/app/editor'), skipLink })` with a
    literal `import()` (B0-fix 4). `EditorScreen.tsx` mounts the engine (`mountEngine.ts`) and renders U1
    `EditorChrome`; row layout comes only from U1 `overflowFor(width, items, { largeText })` over
    `toolbar-rows.json` (F1: nothing clips at 860–1179 pt; n2 at ≥ 150% text); B1b never re-implements row logic.
    `toolbarItems.ts` maps each row id to an action id; an item renders only once its action exists (no disabled
    placeholders). After B1b: back, pen, undo, redo, More (U1's Zoom row filled with −/100%/+/Fit, plus page
    previous/next). Later owners register actions and items appear: highlighter, eraser, lasso, shapes,
    previousTool, presets (B3); addPage, page pill, pageNavigator, zoom stepper (B4; page navigation then moves to
    the pill); text (B5); record (B6/B8); share (B7); focus (B12). `aria-keyshortcuts` from the registry. Read-only:
    drawing items `aria-disabled`, scroll and zoom stay.
    **Sync slots (B11w rulings):** B1b's `SlotMap` owner block declares `editor.documentPill.sync`
    `{ presentation: 'chipShort' | 'chipFull' | 'icon' }`, `editor.more.statusRow` `{}` and `editor.banner`
    `{ notebookId }`. `EditorScreen` passes
    `syncSlot={(p) => <Slot name='editor.documentPill.sync' presentation={p} />}`
    and `statusRow={<Slot name='editor.more.statusRow' />}` to `EditorChrome`, plus statusStore's `syncState` as its
    `syncState` prop (U1 picks the presentation and the compact More badge; B1b never recomputes width rules).
18. **A11y and zoom prevention.** The skip link `a11y.skipToPage` focuses the canvas region, which has
    `tabindex="-1"` and is no Tab stop (m8, n1); pages are `role="img"` labelled with `editor.pageLabel` (PRD §7.3).
    The editor uses U1's single `main` and its id. Page zoom is prevented only inside `.viewport` (`touch-action:
    none`, gesture*, ctrl-wheel), never through the viewport meta (ADR-0006 §7); the library and settings keep
    browser zoom. `bridge.setEdgeDeferral('bottom')` while open, reset on destroy (ADR-0006 §8).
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
21. **Strings.** `engineStrings.ts` builds `EngineStrings` from `t`. B1b's en.ts block adds 14 keys, each with a
    `// src: <doc> §<section>` comment: `editor.zoomIn`, `editor.zoomOut`, `editor.zoom100` (ADR-0006 §9),
    `editor.pageNext`, `editor.pagePrev` (ADR-0006 §5), `editor.pageLabel` (PRD §7.3), `editor.canvasLabel`,
    `editor.controlsLabel` (02-editor §6), `editor.undoAnnounce`, `editor.redoAnnounce` (`ia.md` §5),
    `editor.opening` (`ia.md` §4.2), `editor.closedTrashed`, `editor.closedPurged` (ARCH §7.6), `editor.notFound`
    (ADR-0002 §4).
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
- **B3:** fills `tools/` and `selection/`, registers tools and actions; uses `ToolContext` unchanged; its pens call
  `strokeEnd.run` like the ballpoint; may move `builtin/ballpoint.ts`. **B12:** palm, gestures, `config.ts`,
  recogniser swap (item 9), `reclassifyAsPalm`, the `scribble` stroke-end filter (item 16), HUD, 1-finger modes.
  **B4:** backgrounds, `renderPageToCanvas`, page pill and zoom stepper (More keeps the Zoom row as the second
  place, 02-editor §6). **B5:** `ItemKind` dom layer. **B6:** `recordingClock`. **B8, Q1:** traces and
  `npm run bench` reuse `traces/` and the harness; Q1 reviews the provisional zoom constants.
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
  `syncState` reaches `EditorChrome`.
- **fast-check:** camera screen↔page round-trip < 0.01 pt (PAGE-1); undo∘redo through the engine restores the doc.
- **Invariants:** `E1` recording-context draw calls equal for wet and committed; `E2` blur, hidden and lost capture
  end strokes as cancel; `E4` above; `D4` read-only never writes.
- **E2E (Playwright, B0 projects, ports from `scripts/port.ts`):** `[INK-1][INK-2]` draw, commit, reload, still
  there; `[HIST-1]` undo/redo plus announcement; `[GEST-1]` 2-finger pan and pinch; cancel paths; zoom prevention in
  the editor vs the library; skip link (m8, n1); axe light and dark; `@layout` widths plus 200% text at
  744/1024/1180 (n2); `@desktop` wheel, ctrl-wheel, mouse draw, middle pan; two-tab apply; trash and sibling-tab
  purge while open; reopen restores the view; StrictMode mount/destroy leaves no tokens or canvases; trace replay.
- **Coverage:** engine 75/65 (ARCH §11). **Local measurements** (Q1 owns the bench script): pointermove p95, wet
  draw, 3,000-stroke fps, open 100 pages, re-render, pool MB, against ADR-0002 §11, recorded in the note.

## Out of scope
Other tools, presets, options, lasso and selection (B3); templates, PDF, thumbnails UI (B4); text (B5); audio (B6,
B8); export (B7); palm shield, 1-finger modes, keymap, HUD (B12); real-iPad latency and Jetsam checks (Q1, H1,
ARCH §13); the bench script (Q1).

## Acceptance checklist
- [ ] Every deliverable 1–23 present; `npm run ci` and `check:bundle` green; the engine stays out of the library
      chunk and the editor chunk is within its budget.
- [ ] E1, E2, E4, D4 tests named exactly; fast-check properties pass; coverage engine ≥ 75/65.
- [ ] All E2E above pass on webkit-landscape, webkit-portrait, chromium-landscape, `@layout`, `@desktop`.
- [ ] No import from B9 or any feature; `__nen.storage` and `__nen.services` still work; READMEs updated.
- [ ] Toolbar only through `overflowFor`; no disabled placeholder controls; all copy from catalog keys with
      provenance comments for the 14 added keys.

## Hand-off extras
Measured budgets table; the provisional constants (zoom step, wheel factor) and the config entries with min = max;
the 14 added keys; the WebKit text-crispness result; the exact recogniser and palm hook points for B12; the
`ToolContext` stub list for B3 (selection boundary); the `editor.lastView` shape.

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
  (`seedNotebook`, `snapshot`, `failNextTx`, `clearFaults`).
- U1: `registerScreen` (§9), `t` and en.ts blocks (§1), `EngineStrings` slot (§1, Seams), `isIconName` (§2),
  `ToolbarItem`, `onActivate`, `FocusPuck`, `EditorChrome` (with its `syncState` prop), `overflowFor`, DocumentPill
  `syncSlot` render prop, MoreMenu `statusRow` (§6), `useWidthClass` (§7), `statusStore` (with `syncState`),
  `SafetyBanner` (§5), `Slot`, `registerSlotFill`, `SlotMap` (Deliverable 16), `AppBoot` (§10),
  `announce`/`useAnnounce` (§10), `NenTestHooks` (§13), `PlatformBridge`
  (§14, ADR-0006 §8).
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
