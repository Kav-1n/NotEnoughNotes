# R6 — Ink engine, recognition and content technologies

*Researched 2026-12-06 (iPadOS 27.2 / Safari 27 current). npm versions checked against registry.npmjs.org today; sizes are
bundlephobia min/gzip unless noted. Input-event details (Pointer Events, coalesced/predicted events, canvas limits,
latency, palm rejection, storage quotas) belong to R4a and are only referenced here.*

## Executive summary

- **Store raw input, derive geometry:** quantized per-point `x, y, pressure, altitude, azimuth, t`; outlines are caches.
- **Ink pipeline (TS, no heavy deps):** coalesced pointer events → One Euro filter → arc-length resampling →
  perfect-freehand-style variable-width outline (adapt MIT `perfect-freehand` 1.2.3 for incremental tail recompute) →
  Path2D. Highlighter on its own under-ink layer composited with multiply.
- **Render with Canvas2D first:** small live canvas for the stroke in progress, committed strokes in an LRU tile cache
  (zoom buckets 1/2/4/8×), CSS-scale during pinch, re-render on settle (pdf.js "detail canvas" pattern). Keep a
  renderer interface so WebGL2/WebGPU (Safari 26+) can come later.
- **Editing:** per-page `rbush`; capsule hit tests; partial erase splits strokes; lasso by point-containment ratio.
- **Shapes:** hold-to-snap (~500 ms still) + ShortStraw corners + least-squares/Fitzgibbon fitting; `$Q` only for
  gestures (scratch-out).
- **Handwriting recognition:** web path = TrOCR-small-handwritten (MIT, ~61 MB q8, English, line-level) or PP-OCRv5
  (Apache-2.0, ~20 MB) via transformers.js/ONNX Runtime Web in a worker, after our own line segmentation. Native path
  (if a Capacitor shell is chosen) = Apple Vision (free, on-device) or ML Kit Digital Ink (free, proprietary, multilingual,
  stroke-based — best quality). Math: pix2text-mfr (MIT) later; TexTeller too large.
- **Search:** MiniSearch 7.2.0 (5.6 kB gz, prefix + fuzzy, incremental) + a separate token→bbox store for highlights.
- **PDF:** pdf.js 6.5 (Apache-2.0) to view/import; a maintained pdf-lib fork (`@cantoo/pdf-lib` 2.11.1, MIT) to export
  vector ink. **MuPDF is AGPL — excluded.** tldraw is source-available/paid in production — excluded as a dependency.
- **Typed text:** TipTap 3 (MIT) overlays; KaTeX + MathLive; OFL fonts.
- **Audio:** MediaRecorder with 1–5 s timeslices persisted immediately; strokes timestamped against the recording;
  Whisper-tiny/base or Moonshine after recording. All performance claims need real-iPad benchmarks.

## 1. Stroke capture and smoothing

### 1.1 Pipeline

| Stage | Technique | Notes / source |
|---|---|---|
| Capture | `pointerrawupdate`/`pointermove` + `getCoalescedEvents()` (R4a) | Apple Pencil reports 240 Hz; never drop coalesced samples. Store `t` in ms relative to stroke start. |
| Filtering | **One Euro filter** (Casiez, Roussel, Vogel, CHI 2012) | Adaptive low-pass: cutoff rises with speed → low jitter when slow, low lag when fast. Two params (`minCutoff`, `beta`). https://gery.casiez.net/1euro/ ; npm `1eurofilter` 1.3.0 BSD-3, 0.7 kB gz (trivial to vendor). |
| Filtering + prediction (alt.) | **google/ink-stroke-modeler** (Apache-2.0, C++20) | Spring-mass "wobble" smoothing + Kalman-based prediction, built for handwriting (used by Google's Ink stack). https://github.com/google/ink-stroke-modeler ; TS port `WhiteboardCX/ink-stroke-modeler-ts` 0.1.0 (not on npm, low activity) — vendor if used. |
| Resampling | Arc-length resampling at ~0.5–1 px (screen) | Uniform spacing removes speed-dependent density so width and texture are stable. |
| Simplification (storage/LOD) | Ramer–Douglas–Peucker (`simplify-js` 1.2.4 BSD-2, 0.5 kB) | Use for LOD caches only, not stored data. |
| Curve fitting | Catmull-Rom (centripetal) for live; **Schneider** Bézier fitting (Graphics Gems I, 1990) for compact export | `fit-curve` 0.2.0 MIT (stale since 2020; vendor ~200 lines). Centripetal Catmull-Rom avoids cusps/self-loops. |
| Pressure curve | Gamma/cubic Bézier mapping `w = wMin + (wMax−wMin)·ease(p)` | User-adjustable "pressure sensitivity" slider = curve control point. |
| Velocity thinning | Width ∝ f(speed) when no pressure (finger) | perfect-freehand `simulatePressure`. |
| Tapering | Width ramp over first/last N px (`start.taper`, `end.taper`) | Taper end only after pen-up (or `last: true`). |
| Prediction | `getPredictedEvents()` if present (R4a), else 1–2 frames of linear/Kalman extrapolation drawn on the live layer only | Discard predicted points on next frame; never persist. |

### 1.2 How `perfect-freehand` works and its limits

`perfect-freehand` 1.2.3 (MIT, 2026-02-01, 2.0 kB gz, https://github.com/steveruizok/perfect-freehand): `getStrokePoints`
streamlines input (interpolates toward each new point by `streamline`), computes running length and per-point pressure
(real or simulated from velocity), then `getStrokeOutlinePoints` offsets left/right by radius
`size·easing(0.5 − thinning·(0.5 − pressure))`, adds round/tapered caps and returns a **polygon** to fill. Options:
`size 8, thinning 0.5, smoothing 0.5, streamline 0.5, simulatePressure true, easing, start/end {cap, taper, easing},
last`. Used by Excalidraw and tldraw.

**Limits:** (1) recomputes the whole stroke per point — O(n) per frame, noticeable on long strokes → fork and recompute
only the tail, caching the stable prefix; (2) the outline self-intersects at sharp turns and loops → must fill with
`nonzero`, and very short strokes/dots render as blobs; (3) no nib/tilt/texture model; (4) output is a filled polygon,
so PDF export is a filled path, not a stroked line (fine visually, but larger). Its algorithm is simple enough to own.

### 1.3 Alternatives

- **Triangulated strips (WebGL2/WebGPU):** emit a triangle strip from the offset left/right points plus cap fans;
  GPU-friendly, avoids polygon filling, natural for per-vertex opacity/texture. Google's `google/ink` C++ core
  (Apache-2.0, https://github.com/google/ink) does mesh-based strokes with brush "tips" and is the reference
  implementation; no interface stability guarantee and needs WASM build — study, don't depend.
- **SDF/capsule shaders:** each segment rendered as a quad; fragment shader computes distance to segment and
  interpolated radius → perfect round joins, AA for free; overdraw at joins must be handled for translucent ink
  (render stroke into its own target then composite).
- **Stamping (dabs):** classic paint-app approach; needed for pencil/brush textures; costly in Canvas2D, cheap in WebGL.

### 1.4 Nibs and special tools

| Tool | Model |
|---|---|
| Ballpoint/fineliner | Near-constant width, small pressure response, light velocity thinning. |
| Fountain pen | Width depends on pressure + direction; mild taper. |
| Calligraphy (chisel) | Width = `w·|sin(θ_stroke − θ_nib)| + w_min`, where `θ_nib` is fixed per pen or taken from Pencil `azimuthAngle` (PointerEvent `azimuthAngle`/`altitudeAngle`, Safari supported per R4a). Optionally polygon sweep of a rotated ellipse/rectangle for true chisel corners. |
| Pencil | Low altitude (tilted) → wider, lighter (shading like Apple's pencil); grain by masking stroke with a tiling paper-noise pattern (`globalCompositeOperation = 'destination-in'` on the stroke's offscreen canvas) or shader. Texture anchored to page space so it doesn't swim when panned. |
| Highlighter | Chisel width, flat ends. **Render beneath ink**: per-page highlighter layer; each stroke drawn opaque inside the layer, whole layer composited at ~35–45 % alpha with `multiply` → no darkening where highlights overlap and text stays black. **Straight-line snap**: hold or auto-straighten if the stroke's RDP deviation < threshold; improvement over competitors: snap to PDF text-line boxes from pdf.js text layer. |

## 2. Rendering architecture

### 2.1 API choice

| | Canvas2D | WebGL2 | WebGPU |
|---|---|---|---|
| Safari/iPad status | Universal, GPU-accelerated | Universal | Shipped in Safari 26 on iPadOS/iOS/macOS (https://webkit.org/blog/ — Safari 26 release post) |
| Thousands of strokes | Fine with Path2D caching + tiles; per-frame redraw of all strokes not fine | Excellent (batched meshes) | Excellent, compute shaders |
| Complexity | Low | High (tessellation, AA, text) | Highest; newer, fewer libs |
| Fallback/debug | Best | Context loss handling needed | Context loss, feature checks |
| Verdict | **v1** | Later behind renderer interface (PixiJS 8.23.0 MIT if needed) | Use for ML inference first, rendering later |

Skia's `canvaskit-wasm` 0.42.0 (BSD-3) gives Skia paths in WebGL but costs ~3 MB+ WASM (unverified exact size) — not
worth it for v1.

### 2.2 Layers, tiling and LOD

- **Live layer:** one small canvas over the page, cleared each frame, draws only the in-progress stroke (+ predicted
  tail). On pen-up the stroke is rasterized once into affected tiles and the live canvas is cleared — the user never
  waits on a full redraw.
- **Committed layer:** per page, tiles of 512×512 device px at zoom buckets 1×, 2×, 4×, 8× (≈800 %). Visible tiles drawn
  from LRU cache; missing tiles rendered in rAF slices (draw lower bucket scaled meanwhile).
- **Pinch/zoom:** apply CSS transform to existing tiles during gesture, re-render at the new bucket on settle — the same
  approach pdf.js uses (`enableDetailCanvas`: low-res whole page + high-res canvas for the visible region).
- **Path2D cache:** per stroke, keyed by `(strokeId, geometryVersion, lodLevel)`; transforms via `setTransform`, not
  rebuilding paths. LOD: RDP-simplified outline at ≤0.5× zoom; draw strokes < 1 px on screen as a single line.
- **Dirty rects:** erasing/editing invalidates only tiles intersecting union of old+new bboxes (from rbush).
- **Memory budget:** Safari caps *total* canvas memory per page (historically a few hundred MB, device dependent);
  exceeding it makes `getContext` return `null`. Release canvases explicitly (set width/height to 1 before dropping;
  https://pqina.nl/blog/total-canvas-memory-use-exceeds-the-maximum-limit/). pdf.js uses `maxCanvasPixels = 5,242,880`
  on iOS (vs 2²⁵ desktop) in `web/app_options.js` — a good signal. Proposal: tile budget ≤ ~200–256 MB (≈190–250 tiles
  of 512² RGBA), single canvas ≤ 16.7 MP (R4a confirms limits).
- **Page thumbnails:** separate small raster cache, regenerated in idle time.

### 2.3 How others render

- **Excalidraw** (0.18.1, MIT, https://github.com/excalidraw/excalidraw): two canvases — *static* (all elements, redrawn
  on change, each element's shape cached to an offscreen canvas/Path2D) and *interactive* (selection, handles); freedraw
  via perfect-freehand; roughjs 4.6.6 for sketch style.
- **tldraw** (5.7.0, 2026-12-02): shapes are DOM/SVG elements with viewport culling, canvas for overlays, R-tree spatial
  index, reactive signals, simplified draw-shape geometry when zoomed out. **Licence: tldraw SDK licence — production
  use requires a licence key (free hobby tier shows watermark; commercial paid)** → excluded as a dependency; ideas only.
- **Goodnotes/Notability** are native (Metal/Core Graphics); not inspectable.

## 3. Editing

| Operation | Approach |
|---|---|
| Spatial index | Per page **rbush** 4.0.1 (MIT, 2.2 kB) — dynamic insert/remove, ideal for editing. `flatbush` 4.9.0 (ISC, 3.2 kB) is static (rebuild) but faster/smaller — use for read-only PDF text boxes/search highlights. |
| Stroke eraser | Each frame, eraser path segment = capsule (radius r). Query rbush with capsule bbox, then exact test: distance(segment, stroke centerline segment) < r + strokeWidth/2. Delete whole stroke. |
| Partial (vector) erase | Same test per centerline point; remove covered points, split the remainder into runs → new strokes (new IDs, keep original timestamps/style/audio time); in CRDT terms delete 1 + insert k. Re-taper cut ends lightly. Exact outline boolean ops (`polygon-clipping` 0.15.7 MIT) are slower and destroy the centerline — avoid. |
| Lasso | Close polygon; bbox prefilter via rbush; a stroke is selected if ≥ ~60 % of its resampled points are inside (point-in-polygon, even-odd) — tunable; small strokes (dots, i-dots) selected if any point inside. Also allow "tap to select" a stroke and selecting typed/image objects by bbox overlap. |
| Transforms | Selection holds a 2×3 matrix applied in rendering during drag; on commit, bake into points (scale width by √|det| for uniform scale, option to keep width). |
| Copy/paste | Internal clipboard of serialized objects; also write `image/png` + `image/svg+xml` to the system clipboard (Async Clipboard API, needs user gesture). |
| Recolour/width/z-order | Properties on strokes; z-order = fractional index per page (works with Yjs 13.6.33 MIT). |
| Undo | Command/transaction log (or Yjs UndoManager). |

## 4. Shape recognition

**Trigger:** hold-to-snap — while the pen is down, if the last ~500 ms moved < ~4 px (screen), classify the stroke so far
and morph it into the shape; the user can keep dragging to adjust size/rotation before lifting (Apple Notes / Goodnotes
pattern). Also offer an explicit "shape" pen mode (Notability-style auto-convert). Undo restores raw ink.

**Competitors (what they recognize):**

| App | Trigger | Shapes |
|---|---|---|
| Apple Notes/Markup | Draw and pause | Lines, arrows, arcs, 90° polylines, squares, rectangles, triangles, circles, pentagons, chat bubbles, hearts, stars, clouds (https://support.apple.com/guide/iphone/draw-in-apps-iph893c6f8bf/ios — Markup guide) |
| Goodnotes | "Draw and hold" (or shape tool) | Lines, arrows, curves, circles, ellipses, triangles, rectangles, polygons; connects to nearby shape endpoints (help-centre summaries; partly unverified) |
| Notability | Shape mode / hold | Circles, ellipses, triangles, squares, rectangles, pentagon, hexagon, lines, arrows (partly unverified) |

**Algorithms:**

| Need | Method |
|---|---|
| Corner detection | **ShortStraw** (Wolin, Eoff, Hammond, SBIM 2008): resample, "straw" = chord length over ±3 points; corners at local minima below 0.95×median; refine with line tests. ~100 lines, no library on npm — implement. |
| Line | Total least squares fit; accept if max deviation < k·length. Snap angle to 0/45/90° within ±5°. |
| Polyline / polygon | Segments between corners; closed if endpoints near; 3 corners → triangle, 4 → rectangle (snap to right angles/square if near-equal sides), 5–6 → regular polygon option. |
| Ellipse/circle | **Fitzgibbon direct least-squares ellipse fit** (1999); circle if axis ratio > 0.9; residual threshold; open arc if not closed. |
| Arrow | Line/curve + 1–2 short strokes or a hooked end at one tip (also multi-stroke: head drawn as second stroke within 1 s). |
| Star | 10 corners alternating radius around centroid. Heart/cloud: template matching. |
| Gestures | **$Q** (Vatavu, Anthony, Wobbrock 2018) / **$P** (2012) point-cloud recognizers — orientation/stroke-order independent, tiny, New BSD (https://depts.washington.edu/acelab/proj/dollar/index.html). Use for scratch-out-to-erase, heart/cloud templates. $1 (single stroke, order dependent) and $N (multi-stroke) are older; skip. |

Fitted shapes should stay "ink" (stroked with the current pen, editable control points), not foreign vector objects.

## 5. Handwriting recognition on-device

### 5.1 Web options (run in a worker; download models on demand into Cache Storage)

| Option | Licence | Size | Quality / limits |
|---|---|---|---|
| **TrOCR-small-handwritten** (`Xenova/trocr-small-handwritten`, https://huggingface.co/Xenova/trocr-small-handwritten) via `@huggingface/transformers` 4.3.2 (Apache-2.0, 162 kB gz JS + onnxruntime-web 1.31.1 MIT WASM) | MIT | encoder 22 + decoder 39 MB q8 (≈61 MB); fp16 ≈118 MB | 62 M params, IAM CER 4.22 % (arXiv 2109.10282). **Line images only, English only**, IAM-style; needs our segmentation. Speed on iPad (WASM/WebGPU) unverified — expect hundreds of ms/line on WebGPU (unverified). |
| TrOCR-base-handwritten | MIT | ≈320 MB q8 | CER 3.42 %; too big for default download. |
| **PP-OCRv5** (PaddleOCR, ONNX export) | Apache-2.0 | rec en-mobile ~7.5 MB / multilingual ~16 MB + det 3–5 MB | Claims improved handwriting incl. Chinese/English; English cursive quality unverified. Fast CTC model. Benchmark against TrOCR. |
| Florence-2-base (MIT, ~230 M) | MIT | ~250 MB+ | General OCR; heavy; not handwriting-tuned. |
| Online stroke recognizers (Carbune et al. 2020 LSTM, arXiv 1902.10525) | community impls vary | small (few MB) | Uses stroke trajectories (better than images in principle); only community PyTorch ports with IAM-OnDB weights — **quality unverified, IAM-OnDB licence is non-commercial (verify)**. Research option, not v1. |
| tesseract.js 7.0.0 | Apache-2.0 | ~2–4 MB core + 4–10 MB lang data (unverified) | Printed text only; poor on handwriting. Useful for OCR of scanned/printed images. |

**Segmentation (needed for image-based models):** use template line spacing as a prior; cluster strokes into lines by
vertical overlap of bboxes + time order; split words where horizontal gap > ~0.5–0.8× median x-height (tune); render
each line at fixed height (TrOCR: 384×384 input with padding) to an OffscreenCanvas. Keep word bboxes in page space
for search highlighting. Re-recognize only lines whose strokes changed (debounced, idle-time).

### 5.2 Native options (only if a Capacitor/native shell is chosen)

| Option | Terms | Details |
|---|---|---|
| **Apple Vision** `VNRecognizeTextRequest(.accurate)` / `RecognizeDocumentsRequest` (iOS 26) | Free, on-device, Apple SDK | Image-based; recognizes handwriting in supported languages (list varies per OS); returns bboxes per observation. No public PencilKit stroke-HWR API (unverified). |
| **ML Kit Digital Ink Recognition** (https://developers.google.com/ml-kit/vision/digital-ink-recognition) | Free, proprietary, Google ML Kit terms | Stroke-based (x, y, t), 300+ languages / 25+ scripts, ~20 MB model per language downloaded from Google on demand, then fully on-device; also shape/emoji/autodraw classifiers. iOS/Android only (no web). Best quality-per-MB available for free. |

### 5.3 Math recognition

| Model | Licence | Size | Verdict |
|---|---|---|---|
| **pix2text-mfr** (breezedeus, TrOCR-style, https://huggingface.co/breezedeus/pix2text-mfr) | MIT | encoder 83 + decoder 29 MB fp32 (≈30–40 MB q8 est.) | Printed + handwritten formulas → LaTeX; feasible on-device. Best candidate (later phase). Pix2Text v1.1.7 MIT. |
| TexTeller (OleehyO) | Apache-2.0 | ~1.2 GB fp32 | Too large for iPad web. |
| LaTeX-OCR / pix2tex (lukas-blecher) | MIT | ~100 MB | Printed formulas; repo stale since 2025-01. |
| texify (vikp) | **CC-BY-SA-4.0 weights (copyleft-style share-alike)** | — | Avoid. |

Render recognized LaTeX with KaTeX (§8).

## 6. Search

| Engine | Version / licence | Size (gz) | Features | Notes |
|---|---|---|---|---|
| **MiniSearch** | 7.2.0, MIT | 5.6 kB | Prefix, fuzzy (edit distance), field boosting, add/remove/replace, JSON serialize | Simple, maintained; best fit. |
| FlexSearch | 0.8.212, Apache-2.0 | 16.4 kB | Very fast, low memory, workers, persistent adapters | Complex API; fuzzy weaker. |
| Orama | 3.1.18, Apache-2.0 | 23.8 kB | Schema, typo tolerance, facets, vector/hybrid search | Heavier; vector search could pair with embeddings later. |
| Lunr | 2.3.9, MIT | 8.2 kB | Immutable index | Unmaintained since 2020 — avoid. |
| Fuse.js | 7.5.0, Apache-2.0 | ~7 kB (unverified) | Fuzzy scan, no index | Too slow at 100k. |

At ~100k entries (page-level documents) published benchmarks are secondary sources (unverified); expect MiniSearch
queries in single-digit ms and an index of tens of MB in memory — benchmark with synthetic data. **Design:** one
document per page (fields: title, typed text, PDF text, HWR text, tags); persist serialized index per notebook and
update incrementally. Hit highlighting uses a separate per-page store `token → [bbox]` (from pdf.js
`getTextContent()` item transforms, HWR word boxes, editor DOM ranges), matched after the search returns page IDs.
Normalize with Unicode NFKD + case folding; handle HWR alternates by indexing top-N candidates at lower boost.

## 7. PDF

| Library | Version / licence | Size | Role / notes |
|---|---|---|---|
| **pdf.js** (`pdfjs-dist`) | 6.5.438 (2026-11-01), Apache-2.0 | 129.5 kB gz main + worker (~1 MB+ min, unverified) | Render, text layer, outline (`getOutline`), annotations (`getAnnotations` → import existing Ink/Highlight annots as our strokes), thumbnails. iOS defaults: `maxCanvasPixels` 5.24 MP, `enableDetailCanvas`, HWA. Render pages lazily, destroy page canvases off-screen, one shared worker. Large docs (1,000+ pages) fine if only visible pages ±2 are rendered. |
| pdf-lib | 1.17.1, MIT | 173 kB gz | Original is **unmaintained** (last release 2021). |
| **@cantoo/pdf-lib** | 2.11.1 (2026-09-15), MIT | 217 kB gz | Maintained fork (encryption support, fixes). Export: copy/embed source pages (`copyPages`/`embedPage`), draw ink as vector filled paths (`drawSvgPath`) with opacity and `BlendMode.Multiply` for highlighter; optionally also write editable `/Ink` annotations; embed subset fonts with fontkit (`@pdf-lib/fontkit` 1.1.1 MIT). |
| @pdfme/pdf-lib | 6.2.8 (2026-12-02), MIT | unknown | Alternative maintained fork; evaluate. |
| @embedpdf/pdfium (+ engines) | 2.15.1 (2026-09-16), MIT; PDFium BSD-3/Apache | ~7.5 MB unpacked WASM | Full PDFium in WASM: render, text, annotations, edit, flatten. Viewer repo Apache-2.0 except a server folder under FCL (don't use it). Strong alternative if pdf.js+pdf-lib gaps appear. |
| MuPDF (`mupdf` npm 1.28.6) | **AGPL-3.0** | — | **Excluded** (copyleft; commercial licence paid). |

**Flattening:** for "export flattened" draw ink into page content streams (pdf-lib does this naturally); for "editable"
export, write annotations. **Import:** parse existing annotations via pdf.js, convert Ink paths to strokes (no
pressure → constant width), keep others rendered via pdf.js `annotationMode`. Huge scanned PDFs are memory-heavy:
limit concurrent renders to 1–2 and cap device pixels per pdf.js defaults.

## 8. Typed text on a zoomable canvas

- **Editor:** **TipTap** 3.35.1 (`@tiptap/core` MIT, 36.4 kB gz + `@tiptap/pm` ProseMirror; prosemirror-view 1.44.1
  MIT 54.7 kB) — headless, schema-based, mature collaboration (y-prosemirror). **Lexical** 0.54.0 (MIT, 70.7 kB) is
  fine too but still 0.x and more React-centric. Recommend TipTap.
- **Overlay technique:** text boxes are DOM elements in a page-space container transformed with the same CSS matrix as
  the canvas; during zoom scale via CSS, then on settle set `font-size`-correct transform to keep text crisp (DOM text
  re-rasterizes on its own). Only the focused box is `contenteditable`; others render static HTML (or rasterize into
  tiles for performance and PDF export via our own layout → pdf-lib text).
- **Scribble:** iPadOS converts Pencil handwriting to text in focused editable fields; contenteditable support exists
  in Safari but behaviour with our pen capture is **unverified** — the canvas must not swallow Pencil events while a text
  box is in Scribble mode. Device test required.
- **Fonts (OFL-1.1, self-hosted via Fontsource 5.3.1):** Inter (UI/body), Atkinson Hyperlegible Next (accessible body),
  JetBrains Mono (code). harfbuzzjs 1.6.4 / opentype.js 2.0.0 (MIT) only if we lay out text for PDF ourselves.
- **Math typing:** **KaTeX** 0.19.1 (MIT, 75 kB gz) renders LaTeX fast; **MathLive** 0.111.4 (MIT, 217 kB gz) gives a
  WYSIWYG math-field with virtual keyboard — lazy-load.

## 9. Audio

- **Formats:** Safari 18.4+ MediaRecorder supports `audio/mp4` (AAC, default), `audio/webm;codecs=opus`,
  `audio/ogg;codecs=opus`, fragmented MP4 and lossless options (R4a has the matrix). Pick with `isTypeSupported`,
  prefer Opus (~24–32 kbps speech ≈ 11–14 MB/hour).
- **Long recordings:** `start(timeslice=1000–5000)`; append each `dataavailable` chunk to OPFS/IndexedDB immediately so a
  crash loses ≤ 5 s. Recording stops when the PWA is backgrounded (R4a) — show it clearly and auto-resume as a new
  segment. Fragmented MP4/WebM chunks concatenate into a playable file; mux/repair with `mp4-muxer` 5.2.2 / `webm-muxer`
  5.1.4 (MIT) or `mediabunny` 1.66.5 (**MPL-2.0**, file-level weak copyleft — acceptable but flag).
- **Waveform:** compute peaks live via `AnalyserNode` (~50–100 peaks/s, store alongside audio) so long files never need
  full decoding; display with **wavesurfer.js** 8.1.1 (BSD-3, 14.8 kB gz) using precomputed peaks. Avoid
  `waveform-data` 4.5.2 and `lamejs` 1.2.1 (**LGPL-3.0**).
- **Stroke ↔ audio sync:** each stroke stores `recordingId`, `tStart` (ms into recording) and per-point `dt`. Replay
  (Notability-style): ink not yet "spoken" rendered faded, then drawn progressively; tapping a stroke seeks audio to
  `tStart − 2 s`. Multiple recordings per note.
- **Transcription (on-device):**

| Option | Licence | Size | Notes |
|---|---|---|---|
| Whisper tiny(.en) via transformers.js | Apache-2.0 (code), MIT (weights) | ≈39 MB int8 | Fast, lower accuracy. |
| **Whisper base** via transformers.js | same | ≈73 MB int8 | Default candidate; WebGPU in worker. |
| Whisper small | same | ≈237 MB int8 | Opt-in "high quality". |
| Moonshine base (Useful Sensors) | MIT | ≈61 MB quantized | Faster than Whisper on short segments. |
| whisper.cpp WASM | MIT (v1.9.6, 2026-11-23) | ggml base q5_1 57 MB | CPU WASM SIMD; no WebGPU; good fallback. |
| sherpa-onnx WASM | Apache-2.0 (2.0.3) | model-dependent | Streaming ASR option. |

  Run after recording (or per chunk in idle time), segment with VAD (`@ricky0123/vad-web` 0.0.31 ISC, Silero VAD MIT),
  store word timestamps so transcript words link to audio and ink. iPad speed is **unverified** — no trustworthy
  published numbers; benchmark tiny/base on WebGPU and WASM. Whisper-webgpu packages with non-OSS licences avoided.
- **Web Speech API in Safari:** WebKit's implementation (`Source/WebCore/Modules/speech/cocoa/WebSpeechRecognizerTask.mm`)
  calls `setRequiresOnDeviceRecognition:YES` when the `SFSpeechRecognizer` supports on-device recognition for the
  locale — so audio stays on-device where possible, otherwise Apple's servers are used. Shipping behaviour
  **(unverified)**; it only works on live mic input, has a maximum duration, and cannot transcribe stored files → not
  suitable for recordings. Native alternative: iOS 26 `SpeechAnalyzer`/`SpeechTranscriber` (on-device, long-form).

## 10. Recommended libraries

| Library | Version (2026-12-06) | Licence | Size (gz) | Purpose | Risk |
|---|---|---|---|---|---|
| perfect-freehand (adapted/vendored) | 1.2.3 | MIT | 2.0 kB | Variable-width outline | Low (we own fork) |
| 1eurofilter (or vendored) | 1.3.0 | BSD-3 | 0.7 kB | Input filtering | Low |
| ink-stroke-modeler (TS port, vendored) | 0.1.0 | Apache-2.0 | small | Smoothing + prediction | Medium (immature port) |
| simplify-js | 1.2.4 | BSD-2 | 0.5 kB | RDP LOD | Low |
| rbush | 4.0.1 | MIT | 2.2 kB | Dynamic spatial index | Low |
| flatbush | 4.9.0 | ISC | 3.2 kB | Static index (text boxes) | Low |
| yjs | 13.6.33 | MIT | ~20 kB (unverified) | CRDT/undo (sync research decides) | Low |
| @huggingface/transformers | 4.3.2 | Apache-2.0 | 162 kB + ORT WASM | HWR, ASR inference | Medium (WASM size, iPad perf) |
| onnxruntime-web | 1.31.1 | MIT | multi-MB WASM | Runtime | Medium |
| TrOCR-small-handwritten (model) | — | MIT | ~61 MB q8 | English line HWR | Medium (accuracy, English only) |
| PP-OCRv5 rec/det (model) | — | Apache-2.0 | ~11–21 MB | Fast HWR/OCR candidate | Medium (unverified handwriting) |
| pix2text-mfr (model) | — | MIT | ~112 MB fp32 | Math → LaTeX (later) | Medium |
| tesseract.js | 7.0.0 | Apache-2.0 | WASM + lang data | Printed OCR of images | Low |
| minisearch | 7.2.0 | MIT | 5.6 kB | Full-text search | Low |
| pdfjs-dist | 6.5.438 | Apache-2.0 | 129.5 kB + worker | PDF view/text/annots | Low |
| @cantoo/pdf-lib | 2.11.1 | MIT | 217 kB | PDF export | Medium (fork longevity) |
| @pdf-lib/fontkit | 1.1.1 | MIT | ~90 kB (unverified) | Font embedding/subsetting | Low–Medium (stale) |
| @embedpdf/pdfium | 2.15.1 | MIT | ~7.5 MB WASM | Alternative PDF engine | Medium (size) |
| @tiptap/core + @tiptap/pm | 3.35.1 | MIT | ~90 kB | Typed text | Low |
| katex | 0.19.1 | MIT | 75 kB | Math rendering | Low |
| mathlive | 0.111.4 | MIT | 217 kB | Math input (lazy) | Low |
| wavesurfer.js | 8.1.1 | BSD-3 | 14.8 kB | Waveform UI | Low |
| @ricky0123/vad-web | 0.0.31 | ISC | + Silero ONNX ~2 MB | VAD for transcription | Medium (0.x) |
| Whisper base / Moonshine (models) | — | MIT | 61–73 MB | Transcription | Medium (iPad perf) |
| @fontsource/inter, atkinson-hyperlegible-next, jetbrains-mono | 5.3.1 | OFL-1.1 | per weight | Fonts | Low |
| **Excluded:** MuPDF (AGPL-3.0), tldraw (proprietary licence key), texify weights (CC-BY-SA), MyScript (paid), lamejs / waveform-data (LGPL-3.0), Lunr (unmaintained) | | | | | |

## Recommendations for NotEnoughNotes

1. **Data model first:** raw quantized points with pressure/tilt/time + tool style; all geometry derived. Add
   `recordingId/tStart` to strokes from day one.
2. **Own the ink engine** (≈1–2k lines TS): One Euro → resample → incremental perfect-freehand-style outline → Path2D;
   tool presets (pen, fountain, calligraphy, pencil, highlighter) as pure functions; golden-image tests in Playwright
   WebKit.
3. **Canvas2D two-layer renderer with tile LRU + zoom buckets**, CSS-scale during gestures; renderer interface for a
   later WebGL2 path. Enforce a canvas-memory budget and explicit canvas release.
4. **rbush-backed editing:** capsule eraser (stroke + partial split), lasso with containment ratio, matrix transforms.
5. **Hold-to-snap shapes** with ShortStraw + geometric fits; `$Q` scratch-out gesture.
6. **Search early:** MiniSearch over typed + PDF text; HWR feeds the same index when ready.
7. **PDF:** pdf.js import/render; @cantoo/pdf-lib export with vector ink and multiply highlighter.
8. **HWR as a background, opt-in download:** benchmark TrOCR-small vs PP-OCRv5 on device; if a native shell is approved,
   prefer ML Kit Digital Ink (multilingual, stroke-based) or Apple Vision.
9. **Audio:** chunked MediaRecorder persistence + stroke sync in v1; on-device transcription (Whisper base/Moonshine)
   as a later, opt-in feature.

## Open questions

- **Device benchmarks needed** (no Mac/iPad here): Pencil-to-pixel latency of the Canvas2D pipeline, tile render time at
  800 %, canvas memory ceiling on current iPads, TrOCR/PP-OCRv5/Whisper latency on WebGPU vs WASM.
- **Native shell?** Apple Vision / ML Kit Digital Ink / SpeechAnalyzer are clearly better than web models; a Capacitor
  shell (`@capacitor/core` 9.1.0 MIT) needs a Mac to build — decide in Phase 2 ADR.
- Which pdf-lib fork (@cantoo vs @pdfme) — compare on a test suite of real PDFs; or PDFium WASM.
- Languages beyond English for HWR/search (TrOCR is English-only).
- Acceptable model download sizes and storage (Cache Storage quota/eviction in R4a).
- Scribble behaviour inside contenteditable while our canvas captures Pencil input.
- Exact shipping behaviour of Safari Web Speech (on-device vs server) per locale.
