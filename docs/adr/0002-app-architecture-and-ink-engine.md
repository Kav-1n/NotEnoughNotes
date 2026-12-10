# ADR-0002: App architecture, rendering and the ink engine

- **Status:** accepted (A4 review may amend) · Amended 2026-12-06 (A4)
- **Amended:** 2026-12-06 (coordinator): handwriting recognition runs on `onnxruntime-web` directly instead of
  transformers.js, and export embeds static `@fontsource` font files (both ADR-0005); `harness/` (E2E-only) added
  to the module map
- **Amended:** 2026-12-06 (coordinator, with `docs/ARCHITECTURE.md`): the ink-first scheduler moves from `engine/`
  to `lib/scheduler` (one per app, also used by storage compaction, sync, search, recognition and thumbnails);
  `main.tsx` may import `sync` for `completeAuthRedirect()` only; the engine receives page docs, UI strings and the
  recording clock by injection, and features plug in through `install(deps)` functions (§3, §9)
- **Amended:** 2026-12-06 (coordinator, after D2): the library route also accepts an optional `?q=<text>` search
  parameter (§4) so a search survives reload and Back; it is not a new route
- **Date:** 2026-12-06
- **Deciders:** coordinator
- **Inputs:** ADR-0001; `docs/research/web-pencil-platform.md` (R4a: §1 Pointer Events, §2 rendering cadence, §3
  latency, §5 canvas limits, §6 Scribble/loupe); `docs/research/ink-and-content-tech.md` (R6: §1 stroke storage,
  §2 engines, §3 smoothing and outlines, §4 rendering/LOD, §5 spatial index); `docs/research/ipad-ux-gestures.md`
  (R3); `docs/research/notability-goodnotes.md` (R1: thermal/battery complaints on large PDFs)

## Context
- Pencil feel is the second priority after UI quality. On WebKit we get 240 Hz coalesced samples and predicted
  samples, but presentation is capped near 60 Hz, `desynchronized` is a no-op and there is no `pointerrawupdate`
  (R4a). Perceived lag of 12–18 ms is reachable only if wet ink is drawn inside the pointer handler, with a predicted
  tail, and nothing else runs on the main thread while the Pencil is down.
- Canvas limits on iPad: one canvas ≤ 8192×8192 device px; total canvas memory is bounded only by the jetsam limit
  (≈ 1.2–2.2 GB depending on model), so the app must budget memory itself (R4a §5).
- Competitors run hot on large PDFs (R1). Rendering must be incremental, tiled and virtualised.
- Content mixes vector ink, highlighter, typed rich text, images and PDF pages, and every page must export as a
  vector PDF (ADR-0005). The model must be renderable deterministically on any device and in a worker.
- Many workers build features in parallel; module boundaries must be explicit and machine-checked (ADR-0007).

## Decision

### 1. Module map (`src/`)
| Folder | Contains | DOM | React |
|---|---|---|---|
| `main.tsx` | Boot: OAuth-redirect handling, storage open, service-worker registration, mount `<App/>` | yes | yes |
| `app/` | React shell: screens (library, editor chrome, settings, onboarding), hash router, layout, zustand UI stores, action registry wiring, composition root that registers features into the engine | yes | yes |
| `ui/` | Design-system components (buttons, icon buttons, toolbar capsule, popover, sheet, menu, dialog, slider, segmented control, switch, colour swatch, toast, tooltip). Tokens only, no business logic | yes | yes |
| `design/` | `tokens.css` (generated from `docs/design/tokens.json`), `global.css`, `fonts.css`, theme helpers | yes | — |
| `ink/` | **Pure TypeScript**: input samples, One Euro filter, outline generation (vendored, adapted perfect-freehand), pen models, shape recognition, geometry and hit-testing math, stroke codec (binary v1), colour adaptation (OKLCH), quantisation | **no** | no |
| `engine/` | Imperative editor engine: camera, page layout and virtualisation, input router, palm shield, gesture recogniser, tools, selection, spatial index (rbush), tile renderer, wet-ink layer, overlay layer, trace recording/replay | yes | **no** |
| `model/` | Yjs document schemas and typed accessors (library, notebook, page, prefs), ids, HLC, fractional ordering, migrations, `NotebookHistory` (ADR-0003) | no | no |
| `storage/` | IndexedDB (`idb`): `LocalStore`, `DocStore` (load/persist Yjs docs, op log, compaction), `BlobStore`, persistence status (ADR-0003) | minimal (IDB only) | no |
| `sync/` | `DriveClient`, `AuthProvider`s, `SyncEngine`, bundle/snapshot/checkpoint codecs, fake Drive server for tests (ADR-0004) | minimal (fetch) | no |
| `platform/` | `PlatformBridge` (web + Capacitor implementations), feature detection, wake lock, `storage.persist`, file pickers, share, haptics (ADR-0006) | yes | no |
| `features/templates` | Procedural paper templates and page sizes (page-background renderer) | yes | `ui/` sub-folder only |
| `features/text` | Typed text boxes: TipTap editor (focused box only) + static renderer, KaTeX (P1) | yes | yes |
| `features/images` | Image import pipeline (decode, orientation, EXIF strip, re-encode, downscale) and the image item renderer | yes | `ui/` only |
| `features/pdf` | pdf.js import, page rasterisation service, text extraction, links/outline | yes | `ui/` only |
| `features/export` | Vector PDF export (`@cantoo/pdf-lib` + fontkit, embedded font subsets), page-range export, `.nenbackup` (P1) | worker-safe | `ui/` only |
| `features/audio` | Recorder, chunk persistence, player, ink↔time sync | yes | `ui/` only |
| `features/search` | MiniSearch index (worker), query, hit highlighting | worker-safe | `ui/` only |
| `features/recognition` | Handwriting recognition (in-house TrOCR pipeline on `onnxruntime-web`, in a worker), line segmentation, convert-to-text | worker-safe | `ui/` only |
| `workers/` | Thin worker entry points (`search`, `recognition`, `export`, `thumbs`) | no (WebWorker lib) | no |
| `lib/` | Small shared utilities: assertions, typed event emitter, ids/base64url, sha256 (WebCrypto), clock, logger (no user content), the ink-first scheduler (`lib/scheduler`, §3). `lib/pure/` is DOM-free | `lib/pure`: no | no |
| `test/` | Shared unit-test helpers (recording 2D context, fixtures, generators) | — | — |
| `harness/` | E2E-only engine harness page (`harness.html`): built only in `--mode e2e`, never in `dist/` (`check:dist`, ADR-0007 §5) | yes | yes |

React is allowed only in `main.tsx`, `app/`, `ui/`, `harness/`, `features/text/**` and `features/*/ui/**`.

### 2. Dependency rules (enforced by ESLint `no-restricted-imports`, ADR-0007 §3)
> Amended 2026-12-06 (A4 F1): `model` and `storage` never import `@tiptap/*`; text origins reach them through the origin registry.
> Amended 2026-12-06 (A4 F6): `workers` may import only `features/<x>/worker.ts`, `ink`, `lib/pure`, `lib/ids` and `lib/sha256`.

Imports between folders use the `@/` alias; relative imports may not leave the importing folder.

| Folder | May import from `src/` | Notable npm packages allowed |
|---|---|---|
| `lib/pure` | nothing | none |
| `lib` | `lib/pure` | `@noble/hashes` (lazy; streaming SHA-256 for blobs > 32 MB) |
| `ink` | `lib/pure` | none (perfect-freehand is vendored into `ink/freehand/` with its MIT header) |
| `model` | `ink`, `lib` | `yjs`, `fractional-indexing` |
| `storage` | `model`, `lib` | `idb`, `yjs` |
| `platform` | `lib` | `@capacitor/*` only inside `platform/capacitor/` (dynamically imported) |
| `sync` | `storage`, `model`, `platform`, `lib` | `yjs` |
| `engine` | `ink`, `model`, `platform`, `lib` | `rbush`, `yjs` |
| `design` | `lib` | `@fontsource*` (CSS imports) |
| `ui` | `design`, `lib` | `react`, `lucide-react` |
| `features/<x>` | `engine`, `model`, `storage`, `ink`, `ui`, `design`, `platform`, `lib`, and **another feature only through its `index.ts`** | its own libraries only: `pdfjs-dist` → `features/pdf`; `@cantoo/pdf-lib`, `@pdf-lib/fontkit`, `fflate` and static `@fontsource/*` font files (`?url` imports) → `features/export`; `@tiptap/*` (including `@tiptap/pm` and `@tiptap/y-tiptap`), `katex` → `features/text`; `minisearch` → `features/search`; `onnxruntime-web` → `features/recognition` (full list: ADR-0005 §1) |
| `workers` | `features/<x>/worker.ts` only (never a feature's `index.ts`), `ink`, `lib/pure`, `lib/ids`, `lib/sha256` | as the hosted feature |
| `app` | everything above | `react`, `zustand`, `lucide-react` |
| `harness` | everything except `app` | as the hosted feature, `react` |
| `main.tsx` | `app`, `design`, `platform`, `storage`, `sync` (`completeAuthRedirect()` only; reviewers check) | `virtual:pwa-register` (vite-plugin-pwa; uses `workbox-window`) |

- Nothing imports `app` except `main.tsx`. Nothing in `src/` imports `test/` except `*.test.ts(x)` files.
- Raw `yjs` types appear only in `model`, `storage`, `sync`, `engine` and `features/text`; everything else uses the
  typed accessors from `model`.
- `model` and `storage` never import `@tiptap/*` (including `@tiptap/y-tiptap`). `features/text` registers its
  `ySyncPluginKey` with the origin registry when its lazy chunk loads (ADR-0003 §4), so TipTap stays out of `model`,
  `storage` and the initial Library chunk.
- `workers` entry points import a feature only through its `features/<x>/worker.ts` (never `index.ts`, which may pull
  DOM or React code); ESLint enforces this, and `tsconfig.worker.json` type-checks that reachable code against the
  WebWorker lib (ADR-0007 §2).
- **The engine never imports a feature.** Features plug into the engine through registries (§9), wired up by
  `app/` (the composition root).

### 3. Threads
> Amended 2026-12-06 (A4 F10): contact tokens (`beginContact(): Unsubscribe`), lane order `visible | compaction | sync | prefetch | thumbnails | indexing`, starvation slice, thumbnail debounce, push-on-hide outside the scheduler.

| Thread | Work |
|---|---|
| Main | Input, wet ink, camera, tile rendering (time-sliced), React chrome, Yjs docs, IndexedDB writes, sync orchestration (network and `CompressionStream` are asynchronous) |
| `pdf.js` worker | PDF parsing and page operator lists (pdf.js's own worker) |
| `search` worker | MiniSearch indexing and queries; persists the index |
| `recognition` worker | TrOCR inference (opt-in), line images rendered with `OffscreenCanvas` |
| `export` worker | Vector PDF export (pure ink math + pdf-lib) |
| `thumbs` worker | Page thumbnails via `OffscreenCanvas` 2D (Safari ≥ 16.4) where the content allows; otherwise main thread at idle |

- **Ink-first scheduler (`lib/scheduler`, one per app).** `app/` creates it at boot and passes it to the engine,
  `DocStore`, `SyncEngine` and features. The engine takes one token per non-palm pen/finger contact with
  `beginContact(): Unsubscribe` and releases it (idempotently) on palm reclassification, `pointerup`/`pointercancel`,
  `engine.destroy()`, window blur and `visibility → hidden`, so a leaked contact can never freeze background work.
  Priorities: input handling → wet ink → local durability writes (never queued) → lanes `visible` (tile renders) →
  `compaction` → `sync` → `prefetch` → `thumbnails` → `indexing`. While any contact is held, only input, wet ink,
  durability writes and the `visible` lane run; everything else waits until 150 ms after the last contact ends. A
  non-`visible` lane that has waited more than 2,000 ms of quiet time gets one 8 ms slice ahead of the lanes before
  it. Page thumbnail regeneration is debounced by ≥ 1,000 ms. Background tasks run in slices of at most 8 ms per
  frame. (`requestIdleCallback` is not assumed; the scheduler uses `setTimeout`/rAF.) It lives in `lib/` because
  sync and storage compaction need it and may not import `engine`, and because it outlives any one open notebook.
- **Push-on-hide** (`docStore.flush()` plus the push payload build) runs directly on `visibility → hidden`, not
  through the scheduler, because hidden pages get throttled timers (ADR-0004 §12).
- Sync starts on the main thread behind the `SyncEngine` interface; it may move to a worker later without API
  changes.

### 4. App shell, routing and state
> Amended 2026-12-07 (B9b rulings): `#/view/<id>` (a saved Smart View, B9b R1) joins the library routes.

- **Hash routing** with a small in-house router (`app/router`), because hosting is undecided and static hosts may
  lack SPA fallbacks: `#/` library (with `?folder=` and `?q=`, `#/tag/<id>`, `#/view/<id>` for a saved Smart View,
  `#/starred`, `#/recent`, `#/trash`), `#/n/<notebookId>` editor (with `?page=<pageId>`), `#/settings/<section>`. The
  OAuth redirect fragment is parsed and removed in `main.tsx` before the router starts (ADR-0004).
- **Three kinds of state, never mixed:**
  1. *Content* lives in Yjs docs (ADR-0003). It is the only source of truth for notes.
  2. *Engine state* (camera, active tool, selection, wet ink, hover) lives inside the imperative engine. React
     subscribes to coarse engine events with `useSyncExternalStore`: tool, selection, history, page, viewport
     (throttled to 10 Hz), status. React never re-renders per pointer event.
  3. *UI state* (open panels, toolbar position, sheet state) lives in small zustand stores in `app/`. Synced
     preferences (presets, toolbar layout, gestures) are stored in the `prefs` doc; device-only preferences in IDB.
- The engine is created once per open notebook and destroyed on close (releasing canvases, docs and listeners).

### 5. Coordinates, pages and camera
- **World units are PDF points** (1/72 inch). Every page has its own local coordinate system in pt, origin at the
  page's top-left. Strokes, items and hit-tests use page-local pt, so reordering pages never rewrites content.
- Pages form one continuous vertical column, centred horizontally, with a 24 pt gap (token). Page positions are
  derived from the ordered page list (prefix sums) and recomputed when pages change.
- A stroke belongs to the page under its first sample and is clipped to that page (no ink in gutters). The P1
  expandable margin enlarges the page box, not the gutter.
- **Zoom** = CSS px per pt. Range: from min(fit-width × 0.5, 0.25) to 8. Double-tap with a finger (when not in
  draw mode) toggles fit-width ↔ previous zoom.
- **Camera physics are custom** (all touches are handled by the app, `touch-action: none` on the canvas area,
  ADR-0006): momentum with exponential decay (`v *= 0.998^dt_ms`), rubber-band overscroll factor 0.55 with a
  spring back, snapping only at fit-width. Reduced motion: no momentum, no spring (instant clamp).

### 6. Rendering pipeline
> Amended 2026-12-06 (A4 F8): text crispness is verified by B1b.
> Amended 2026-12-06 (A4 F15): per-stroke `Path2D` cache and one shared highlighter scratch canvas.
> Amended 2026-12-09 (HF2): settled tiles render at the exact settled zoom on page origins snapped to device pixels.

**DOM structure** (inside the editor viewport):
```
.viewport (touch-action: none; captures pointers)
  .world (one CSS transform: translate + scale; pages positioned in pt)
    .page × (visible ± 2)            ← virtualised page containers
      canvas.tile.base × n           ← paper, template, PDF raster, images, then highlighter (composited)
      canvas.tile.ink × n            ← pen ink and shapes
      .text-layer                    ← DOM text boxes (static render; one live TipTap editor when focused)
  canvas.wet (viewport-sized, screen space)  ← the stroke being drawn
  .overlay (screen space)            ← selection box/handles, lasso path (SVG), hover cursor, menus
```
- **Fixed z-order by kind** (simple and predictable): paper/template → PDF → images (ordered among themselves) →
  shape fills (C6; ordered among themselves) → highlighter → pen ink → typed text. Typed text is always on top (its
  background is transparent, so highlights show behind glyphs). "Bring forward/backward" exists among images and
  among text boxes only.
- **Tiles.** Each layer is split into **512×512 device-px canvases** covering only the visible area plus a margin of
  half a viewport in the scroll direction. Settled tiles are rendered at the exact settled zoom × dpr, and each page's
  tile origin is snapped to a whole device pixel (a shift of at most 0.5 device px), so tiles map 1:1 to device
  pixels. `.page` and `canvas.tile` are placed with CSS `transform` (layout units would round `left`/`top`/`width`);
  `canvas.wet` and `.overlay` use the same scale and snapped origin. During pinch/pan the `.world` transform changes
  on the compositor and existing tiles are scaled; about 120 ms after the gesture settles, visible tiles re-render at
  the new zoom, visible first, then margin, time-sliced (≤ 8 ms per frame). Because settled zoom is exact, a change of
  viewport width at fit-width re-renders the visible tiles once per settle. Translation is rounded to device pixels.
- **Stroke path cache.** The engine keeps an in-memory cache of `(Path2D, bbox, createdAt)` per stroke, built once
  from the stored record and reused by every tile render and hit-test. Entries are evicted when the page unmounts or
  the stroke is removed; the cache is never persisted.
- **Highlighter compositing.** Per base tile, all highlighter strokes are drawn opaque into a single shared
  512×512 scratch canvas (one per engine, reused tile by tile; skipped when the tile's rbush query returns no
  highlighter strokes), then composited once onto the base (under the ink layer) with the blend and alpha from `docs/design/tokens.json`
  (`ink.highlighter`): `multiply` at α 0.48 over a light background, `screen` at α 0.42 over a dark one. "Light" or
  "dark" is the **page's own background** (the paper's `mode`, or for a PDF page its measured luminance), never
  the app theme, so a white PDF page in dark chrome still gets `multiply` (D1 open question 3). Overlapping
  highlights therefore never darken each other, and highlights tint PDF content correctly.
- **Memory budget.** One LRU tile pool for all canvases and cached PDF rasters, capped at **250 MB** of pixels
  (width × height × 4); canvases are released by setting `width = height = 0`, `ImageBitmap.close()` is called on
  eviction, and no single canvas exceeds 4096 px on a side. Pages beyond ±2 of the viewport unmount.
- **Wet ink.** The `canvas.wet` layer is sized to the viewport at device resolution. In the `pointermove` handler
  (never in rAF), the engine processes coalesced samples, extends the stroke outline incrementally, clears and
  redraws only the dirty rectangle, and draws a **predicted tail** from `getPredictedEvents()` (capped at
  2 samples / 16 ms; tunable; disabled when absent). On `pointerup` the stroke is committed (ADR-0003), drawn into
  its ink tiles, and the wet canvas is cleared **in the same frame**, so there is never a flicker or a gap.
- **Dirty-rect invalidation.** Any content change (local or remote) computes the affected page-local bounds and
  re-renders only the intersecting tiles (stroke bboxes include half the stroke width plus 1 device px).
- **Text crispness.** `will-change: transform` is applied to `.world` only during gestures and removed after
  settle, so WebKit re-rasterises DOM text at the new scale (B1b verifies in WebKit).
- **Thumbnails** (page manager, library covers) use the same layer renderers at a small zoom, cached in IDB
  `derived` keyed by page id + content hash.
- A worker/`OffscreenCanvas` tile renderer can be added later behind the same `TileRenderer` interface; v1 renders
  on the main thread because transferring stroke data per tile costs more than it saves at our budgets.

### 7. Ink: capture, math and pens
> Amended 2026-12-06 (A4 F11): palette, ink pairs and the adaptive rule are pure constants in `ink/color.ts`, parity-tested against `tokens.json`.
> Amended 2026-12-06 (coordinator, B1a review): nib angle convention and auto rules, rotation-equivariant stabiliser, polygon 4–8 corners.
> Amended 2026-12-09 (CP-22): the Ballpoint has no built-in smoothing; every pen uses the stabiliser (default 0).

- **Input samples** (`ink/sample.ts`): `{ x, y, t, pressure, altitude?, azimuth?, twist? }` in page-local pt and ms.
  For each `pointermove`, take `getCoalescedEvents()` (if it returns `[]`, use `[event]`, R4a Bug 284852). Use
  `altitudeAngle`/`azimuthAngle` when present, else derive them from `tiltX`/`tiltY`. `twist` is used only when
  non-zero values are observed (Pencil Pro with the flag on).
- **Pressure quirks.** Apple Pencil (USB-C) reports `pressure: 0` while drawing: if a pen stroke's first 3 samples
  all report 0 with buttons pressed, treat pressure as unavailable and use a constant 0.5 with a velocity taper.
  Finger drawing (Draw mode) and mouse use a velocity-based simulated pressure. Amended 2026-12-09 (HF3, option D):
  when a pen stroke's pressure is measured, a lift reading (`pointerup`) with pressure 0 takes the last measured
  pressure, so the committed end matches the wet ink; touch, mouse, simulated and still-pending strokes keep their
  readings.
- **Stabiliser.** A One Euro filter on x/y with one cutoff per sample from the speed magnitude, applied to both axes
  so the filter commutes with rotation, parameterised by the user's stabiliser setting (0 = raw … 100 = strong;
  mapping in `ink/stabilizer.ts`). It runs in streaming form for wet ink and in batch form for committed rendering,
  with identical output for identical samples, so the committed stroke never jumps.
- **Outline.** A vendored, adapted copy of perfect-freehand (MIT, header kept) turns filtered samples into an
  outline polygon (`Path2D`, filled). Adaptations: deterministic float handling, per-pen width functions (below),
  incremental extension for wet ink, and an `algorithmVersion` so old strokes keep rendering identically after
  changes. Amended 2026-12-09 (HF4a), as an exception: version 1 was corrected in place to remove white cuts across the
  stroke (the outline's sides crossed where the input turned back within the stroke's width). Stored samples did not
  change and no version was added; every v1 stroke re-renders from its samples without the cuts (library thumbnails
  cached before the fix keep the old outline until their page changes; HF4a-review finding 6). On the fidelity corpus at
  most 2% of a stroke's ink changed (6.2% at one Highlighter corner that the old outline pinched); dots, ends and tapers
  stayed as they were, and right-angle corners became up to 0.3 pt fuller. See `docs/notes/HF4a.md`.
- **Stored data is raw.** Strokes store quantised raw samples plus render parameters (tool, colour, width,
  stabiliser, `algorithmVersion`, flags); rendering is a pure function of that record (ADR-0003 codec).
- **Pens:**

  | Pen | Width model | Caps | Notes |
  |---|---|---|---|
  | Ballpoint | base × (0.6 + 0.4·pressure) | round | no built-in smoothing (the stabiliser setting, default 0, as for every pen); optional dashed or dotted (C6, P2) |
  | Fountain | base × (0.35 + 0.65·\|sin(θ_stroke − θ_nib)\|) × (0.7 + 0.3·pressure); θ_nib = the explicit nib angle, else auto: the broad edge perpendicular to the barrel's on-screen direction (azimuth + 90°) plus the barrel roll (`twist`) when present, else 45°; auto is smoothed causally in doubled-angle space, weighted by tilt, with no fixed prior | tapered | nib angles are calligraphy degrees: counter-clockwise from the page horizontal as seen on screen |
  | Fineliner | constant | round | optional dashed or dotted (C6, P2) |
  | Highlighter | constant chisel (rectangular nib, 3:1); nib angle explicit (set only by transforms), else 90° + barrel roll, else 90° | flat | straight line on hold; composited per §6 |
  | Pencil (P1) | pressure + tilt shading | round | grain texture |

- **Erasers:** stroke eraser removes whole strokes whose outline the eraser path touches; precise eraser splits
  strokes where the eraser circle covers the centreline (inflated by half the stroke width), producing new strokes
  with new ids. Both report the exact set of changed strokes for one undo step.
- **Shapes** (`ink/shapes`): ShortStraw corner detection + least-squares fitting. Recognised: line, polyline,
  triangle, rectangle (snaps axis-aligned within 10°), ellipse (circle when axis ratio > 0.9), polygon (4–8 corners, not a rectangle).
  Triggered by hold-still ≥ 450 ms with < 4 pt drift at the end of a stroke (ADR-0006) or by the Shape tool. The
  result is stored as a normal stroke with regenerated samples plus `shape` parameters, keeps the pen style and
  stays editable. Amended 2026-12-09 (HF3): on the hold path a recognised fit replaces the stroke only when it is
  clearly bigger than handwriting, measured on screen (page pt × camera zoom, CSS px): lines ≥ 64 px; open
  polylines with at most 3 segments, each ≥ 64 px; closed shapes (triangle, rectangle, polygon, ellipse) whose
  smallest enclosing rectangle is at least 60 × 34 px. The highlighter straightens only a raw stroke that is already
  nearly straight (chord ≥ 0.9 × path, every point within max(4 px, 6 % of the chord) of the chord) and ≥ 64 px
  long. Constants in `engine/tools/holdGate.ts` (`HOLD_SNAP_GATE`). The Shape tool is not gated.
- **Dark paper.** Ink colours are stored as chosen on light paper (canonical hex). On dark paper, `ink/color.ts`
  implements `resolvePenInk` exactly as specified in `docs/design/tokens.md` §2.5. `ink/` may not import `design/`,
  so the curated palette, the Okabe-Ito pairs, the highlighter pairs and the adaptive-rule parameters are pure
  constants in `src/ink/color.ts` (owner B1a); `src/ink/color.test.ts` checks exact parity with
  `docs/design/tokens.json`. No `lib/pure/inkTokens.ts` is generated. The curated pens and the Okabe-Ito pens use
  their designer-tuned light/dark pairs; any other colour goes through the
  pure OKLCH rule (`ink.adaptiveRule`: neutral colours with C < 0.035 get a lightness inversion; chromatic colours
  get a hue-preserving lightness lift, chroma × 0.90, sRGB gamut clamp, and a ≥ 4.8:1 contrast floor against the
  paper). Property tests check ≥ 4.5:1 on `#222129` and `#000000` for arbitrary inputs. Highlighters use their own
  token pairs. PDF pages keep their printed colours, and ink on a light PDF page is not adapted.

### 8. Tools, selection and hit-testing
> Amended 2026-12-06 (A4 F8): transform re-encode budget is measured by B3 (selection owner).
> Amended 2026-12-06 (coordinator, B1a review): lasso selects by spine length; bakes rotate the nib direction.
> Amended 2026-12-07 (wave-3a amendments, S3, J5, B3-2): B3s measures the re-encode budget (lasso and selection
> owner); pan is a gesture and a held key (Space, `view.panHold`), not a tool.

- A tool implements `Tool` (`onPointerDown/Move/Up/Cancel`, `onHover`, `cursor`, `renderOverlay`, `deactivate`).
  Built-in tools: pen, highlighter, eraser, lasso, shape, text, image. Panning is a gesture (ADR-0006 §3) or Space
  held (B12's `view.panHold`), never a toolbar tool. Later: tape (P1), zoom box (P1), laser (pulled into v1.0 by
  owner decision 2026-12-08: B14p, an app-layer transient tool). Tools are registered by id (§9).
- **Spatial index:** one rbush per loaded page with entries for strokes, images and text boxes (bounding boxes in
  page pt). Precise tests run after the bbox query.
- **Lasso:** freeform polygon (nonzero rule); a stroke is selected when ≥ 60% of its filtered-spine length is inside
  (each segment counts when its midpoint is inside, so dense samples cannot outvote sparse ones; any spine point for
  strokes shorter than 5 samples or of zero length); images and text boxes when ≥ 50% of their area is inside. A tap on an object selects it.
- **Transforms** (move, scale, rotate) preview on the overlay (selected content is lifted off its tiles and drawn in
  an overlay canvas moved by CSS transform), then are **baked** into the stored samples/geometry on release (same
  ids; one undo step). Baking rotates (or reflects) the term that carries the nib direction, so a rigid motion
  moves the rendered outline exactly, within quantisation. Re-encoding 1,000 strokes must take < 20 ms (B3s measures).

### 9. Extension points (how features plug in)
`app/` registers features with the engine at start-up:
- `ToolRegistry` — tools by id;
- `PageBackgroundRegistry` — background renderers by kind (`template` from `features/templates`, `pdf` from
  `features/pdf`);
- `ItemKindRegistry` — content items by kind: `image` (canvas, base layer) and `text` (DOM text layer), each with
  render, hit-test, transform and export hooks;
- the **action registry** (ADR-0006) — every command (undo, tool switch, zoom, insert page…) has an id and is
  invoked the same way from toolbar, menus, gestures and keyboard.

Each feature exports an `install(deps)` function from `features/<x>/index.ts`; `app/` calls it with exactly the
services that feature needs (there is no shared "feature context" type). Tools are registered as **factories**
(`create(ctx) → Tool`) because a tool keeps per-engine state; item kinds are stateless descriptors.

The engine never imports `storage`, `ui` or a feature. `app/` injects what it needs when it creates an engine: a
`DocProvider` (opens and releases notebook and page docs; implemented by `storage`), the `EngineStrings` it shows
(action titles, page labels; taken from `ui/strings`), the ink-first scheduler, and an optional recording clock
(from `features/audio`, to stamp strokes with audio time). Contracts: `docs/ARCHITECTURE.md` §6.

### 10. Security baseline
- **CSP** is set by a `<meta http-equiv="Content-Security-Policy">` tag injected only in production/e2e builds
  (Vite dev needs inline scripts for Fast Refresh). Policy:
  ```
  default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline';
  img-src 'self' blob: data:; font-src 'self' data:; media-src 'self' blob:; worker-src 'self' blob:;
  connect-src 'self' blob: data: https://www.googleapis.com https://oauth2.googleapis.com;
  frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; manifest-src 'self'
  ```
  `'unsafe-inline'` for styles only (React/TipTap/pdf.js set inline styles; exfiltration is still blocked by
  `img-src`/`connect-src`). No third-party scripts at all (no Google Identity Services script; ADR-0004 uses a
  redirect flow). Any change to the policy is an ADR amendment.
- A `<meta>` CSP does not apply to workers loaded from a URL (their policy comes from their own response headers).
  Where the chosen host can set headers (H1), it also sends the same policy as an HTTP header for every file, which
  then covers the workers too (B14 provides the header file).
- No `eval`/`new Function`; no `innerHTML`/`outerHTML`/`insertAdjacentHTML` assignments and no
  `dangerouslySetInnerHTML` (lint-banned). Rich text reaches the DOM only through ProseMirror (schema-filtered)
  or its `DOMSerializer`.
- Pasted HTML is parsed only through the ProseMirror schema; pasted/dropped images are decoded and re-encoded
  (ADR-0003). PDFs open with `enableXfa: false` (pdf.js 6 no longer has an `isEvalSupported` option), and PDF JavaScript never
  runs (the app does not use the pdf.js viewer or its scripting sandbox); links allow only
  `http(s):`, `mailto:` and internal destinations (ADR-0005).
- Logs never contain note content, titles or tokens.
- **Accessibility of the canvas:** each page container is `role="img"` with a label ("Page 3 of 12", plus
  recognised text when handwriting recognition is on). Freehand drawing is path-dependent input (WCAG 2.1.1
  exception); every other function is keyboard-operable.

### 11. Performance budgets (verified by Q1 on a real iPad; `npm run bench` locally)
| Metric | Budget |
|---|---|
| JS per `pointermove` (incl. wet draw) | ≤ 4 ms p95; wet-ink draw alone ≤ 1.5 ms p95 |
| Perceived tip-to-ink lag | ≤ 18 ms with prediction at 60 Hz (240 fps video) |
| Pan/zoom on a page with 3,000 strokes | ≥ 55 fps, p95 frame ≤ 20 ms |
| Pencil lift → stroke durable in IDB | ≤ 50 ms p95 |
| Open a 100-page notebook → first page visible | ≤ 500 ms (warm) |
| Tile re-render after zoom settles (visible tiles) | ≤ 250 ms |
| Tile-pool memory | ≤ 250 MB |
| Page docs loaded | visible ± 2; unloaded beyond ± 6 unless dirty or referenced by undo |

## Options considered
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| PencilKit / native canvas | Best latency | Not available in a PWA (ADR-0001) | Rejected |
| tldraw / Excalidraw as the engine | Mature | tldraw needs a licence key; both are whiteboard-first, not page/PDF-first; heavy | Rejected (R6) |
| SVG/DOM per stroke | Simple, crisp | Thousands of nodes; slow on large pages | Rejected |
| Single full-viewport canvas redrawn on pan | Low memory | Redraw on every pan frame; stutters with dense pages | Rejected |
| WebGL/WebGPU renderer | Fast fills | Complexity, context loss handling, WebGPU only on 26+; Canvas2D meets budgets | Later, behind `TileRenderer` |
| **Canvas2D tiles + wet-ink canvas + DOM text** | Compositor pan/zoom, bounded memory, crisp after settle, simple text | Tile management complexity | **Chosen** |
| Native scrolling for pan | Compositor-threaded momentum | Breaks palm rejection, provisional-pan revert and custom pinch on Safari | Rejected |
| Per-stroke transform map (cheap moves) | Small sync updates for big moves | Every consumer must apply transforms | Rejected for v1 (baking is fast enough) |

## Consequences
> Amended 2026-12-06 (A4 F8): the follow-up of the retired single ink owner is split into B1a, B1b and B12.

- **Positive:** deterministic rendering from raw data on any device or worker; bounded memory; features stay
  decoupled from the engine; purity and boundaries are machine-checked.
- **Negative / risks:** main-thread rendering competes with input (mitigation: ink-first scheduler, time slicing);
  typed text always above ink is a deliberate simplification; 60 Hz cap remains (ADR-0001).
- **Follow-ups:** B1a (pure ink math: pens, erasers, shapes, lasso, codec v1, colour), B1b (engine core), B3
  (tools/toolbar), B4 (templates), B5 (text), B6 (images), B7 (PDF), B12 (`ink/scribble.ts`, gestures), Q1
  (benchmarks and HUD).

## Verification
- Unit/property tests for all `ink/` math (ADR-0007 §4); renderer tests via the recording context; Playwright
  harness tests that draw with the `pen` helper and compare pixels at known points.
- Q1 measures every §11 budget on the user's iPad (traces + slow-motion video) and in WebKit locally.

## Amendment log
- 2026-12-06 · A4 F1 · §2 · `model` and `storage` never import `@tiptap/*`; `features/text` registers `ySyncPluginKey` with the origin registry.
- 2026-12-06 · A4 F6 · §2 · `workers` import only `features/<x>/worker.ts`, `ink`, `lib/pure`, `lib/ids`, `lib/sha256` (ESLint-enforced).
- 2026-12-06 · A4 F8 · §6, §8, Consequences · Replaced the retired single ink owner with B1a/B1b/B3/B12.
- 2026-12-06 · A4 F10 · §3 · `beginContact(): Unsubscribe` tokens; lane order `visible | compaction | sync | prefetch | thumbnails | indexing`; 2,000 ms starvation slice; thumbnail debounce; push-on-hide runs directly.
- 2026-12-06 · A4 F11 · §7 · Ink colour constants live in `src/ink/color.ts` with a parity test against `tokens.json`; no generated `inkTokens.ts`.
- 2026-12-06 · A4 F15 · §6 · Per-stroke `Path2D` cache and one shared 512×512 highlighter scratch canvas.
- 2026-12-06 · B1a review · §7 · Nib angles in calligraphy degrees; auto fountain nib perpendicular to the barrel plus roll, smoothed in doubled-angle space by tilt weight with no fixed prior; highlighter nib order; stabiliser uses one speed-magnitude cutoff (rotation-equivariant); polygon 4–8 corners.
- 2026-12-06 · B1a review · §8 · Lasso selects strokes by ≥ 60% of filtered-spine length (segment midpoints), not sample count; bakes rotate the nib direction.
- 2026-12-07 · coordinator (wave-3a amendments) · §8 · B3s (lasso and selection owner) measures the re-encode
  budget (S3); pan is a gesture and B12's Space-held `view.panHold`, not a toolbar tool (J5, B3-2).
- 2026-12-07 · coordinator (B9b rulings) · §4 · library route `#/view/<id>` for a saved Smart View, built like
  `#/tag/<id>` (Back goes to `#/`; a missing id shows an empty state, never a redirect).
- 2026-12-08 · owner decision (R7 C1) · §8 · the laser moves from "later (P2)" to v1.0 as B14p, built in the app
  layer on the public `Tool` contract and never stored as the active tool.
- 2026-12-08 · coordinator (B4-fix ruling 7) · §2 · a feature may add `features/<x>/boot.ts`, a second public
  entry importable only from `app/`, for library-side duties (B9 seam registrations, blob pins, lazy covers).
  `boot.ts` never imports the feature's `index.ts`, which may re-export it; editor registrations stay behind
  `index.ts` and install from `installEditor`.
- 2026-12-08 · coordinator (C6 rulings) · §6, §7 · shape fills sit between images and the highlighter; ballpoint and
  fineliner may be dashed or dotted (P2; codec flags per ADR-0003 §3).
- 2026-12-09 · HF3 · §7 · draw-and-hold snaps only fits bigger than handwriting (on-screen size gate in
  `engine/tools/holdGate.ts`; the Shape tool is not gated); a measured pen stroke's pressure-0 lift reading keeps
  the last measured pressure (option D).
- 2026-12-09 · HF4a · §7 · outline algorithm v1 corrected in place to remove white cuts across strokes (no new version,
  stored samples unchanged; every v1 stroke re-renders without the cuts).
- 2026-12-09 · coordinator (HF2, CP-22) · §6 · settled tiles render at the exact settled zoom × dpr, not rounded to
  1/64, on page tile origins snapped to whole device pixels; `.page` and `canvas.tile` are placed with CSS
  `transform`, and `canvas.wet` and `.overlay` use the same scale and snapped origin (sharp saved ink on the iPad).
- 2026-12-09 · coordinator (dotted-strokes report, CP-22) · §7 · the Ballpoint row said "light smoothing", but no
  pen smooths on its own: every pen uses the stabiliser setting, which defaults to 0 (a pass-through).
