# R6 — Ink engine, recognition and content technologies

Read `docs/task-specs/_research-common.md` first; it applies in full. Assume the core is likely TypeScript running in
WebKit on iPad (decided after research), but note native equivalents where they are clearly better. For every library:
version (checked on npm/GitHub today), licence, size, maintenance status. Exclude anything paid; flag copyleft
(GPL/AGPL) licences.

**Deliverable:** `docs/research/ink-and-content-tech.md` · **Note:** `docs/notes/R6.md`

## Sections
1. **Stroke capture and smoothing:** input filtering (One Euro filter etc.), resampling, curve fitting (Catmull-Rom,
   Schneider Bézier fitting), pressure curves, velocity thinning, tapering, prediction; how `perfect-freehand` works
   and its limits; alternatives (triangulated strips, SDF in WebGL); fountain/calligraphy nibs from azimuth/altitude;
   pencil texture; highlighter (straight-line snap, multiply blend, rendered beneath ink).
2. **Rendering architecture:** Canvas2D vs WebGL2 vs WebGPU for thousands of strokes; live layer vs committed layer;
   tiling and LOD across zoom levels (up to ~800%); Path2D caching; dirty rects; memory budgets on iPad; how tldraw,
   Excalidraw and others render.
3. **Editing:** stroke eraser hit testing, partial (vector) erase by splitting strokes, lasso containment rules,
   transforms, copy/paste, recolour, z-order; spatial indexes (rbush/flatbush).
4. **Shape recognition:** hold-to-snap detection; $1/$N/$P/$Q recognizers; geometric fitting for line, polyline,
   rectangle, ellipse/circle, triangle, arrow, star; corner detection (ShortStraw); what Goodnotes/Notability/Apple Notes
   recognize and how they trigger it.
5. **Handwriting recognition on-device:** web options (transformers.js + TrOCR small/base handwritten: sizes, licences,
   accuracy, speed in WASM/WebGPU on iPad-class hardware; other ONNX models; open-source online stroke-based
   recognizers; Tesseract limits) and native options (Apple Vision handwriting, ML Kit Digital Ink: languages, sizes,
   terms). Line/word segmentation from strokes. Math recognition options (e.g., LaTeX-OCR/pix2tex, TexTeller) — sizes,
   licences, feasibility.
6. **Search:** client-side full-text engines (MiniSearch, FlexSearch, Orama, Lunr) — size, fuzzy/prefix, speed at
   ~100k entries; indexing PDF text and recognized handwriting with bounding boxes for hit highlighting.
7. **PDF:** pdf.js (render, text layer, memory and speed on iPad Safari, large documents), pdf-lib (export with vector
   ink, page embedding, fonts), alternatives (PDFium WASM; MuPDF is AGPL); outlines, thumbnails, flattening, importing
   existing annotations.
8. **Typed text on a zoomable canvas:** rich-text editors (TipTap/ProseMirror, Lexical) as overlays, Scribble
   compatibility, open-licensed fonts, math typing (KaTeX).
9. **Audio:** MediaRecorder formats in Safari, long recordings and chunking, waveform display, syncing strokes to audio
   time (Notability-style replay), on-device transcription options (Whisper via transformers.js or whisper.cpp WASM —
   sizes and speed) and whether Safari's Web Speech API sends audio to servers.
10. **Recommended libraries table** (name, version, licence, size, purpose, risk).
