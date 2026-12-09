# ADR-0005: Content libraries (PDF, export, typed text, search, recognition, images, audio)

- **Status:** accepted (A4 review may amend) · Amended 2026-12-06 (A4) · Amended 2026-12-07 (wave-3a, B6 I3)
- **Date:** 2026-12-06
- **Deciders:** coordinator
- **Inputs:** ADR-0001; ADR-0002 (§1 module map, §2 dependency rules, §3 threads, §6 rendering, §10 security);
  ADR-0007 (§7 budgets, §8 licences); `docs/research/ink-and-content-tech.md` (R6: PDF, rich text, search,
  recognition, audio); `docs/research/web-pencil-platform.md` (R4a: PWA capabilities, MediaRecorder);
  `docs/research/notability-goodnotes.md` (R1: large-PDF heat and export complaints); `docs/PRD.md`. Versions and
  licences checked on the npm registry, and package contents inspected, on 2026-12-06.

## Context
- The PRD needs PDF import and annotation, vector PDF export, typed rich text that syncs through Yjs, search over
  handwriting, typed text and PDF text, on-device handwriting recognition, images, and audio recording linked to ink.
- Constraints: free and open-source with permissive licences (no AGPL/GPL/LGPL in the shipped app), no paid APIs, works
  offline, a strict CSP with no third-party origins at runtime (ADR-0002 §10), WebKit on iPadOS 18.4+, the bundle
  budgets of ADR-0007 §7, and each library confined to one feature folder (ADR-0002 §2).
- R6 recommended transformers.js for recognition. `@huggingface/transformers` 4.3.2 hard-depends on `sharp`
  (prebuilt libvips binaries, LGPL), `onnxruntime-node` (large native binaries) and a pinned **dev build** of
  `onnxruntime-web`. We only need ORT's WebAssembly runtime and a small TrOCR decode loop.
- B0 installs every dependency once, so that parallel build tasks never edit `package.json` or the lockfile.

## Decision

### 1. Dependencies (exact versions)
Load classes: **initial** = in the library screen's initial JS (≤ 200 KB gzip); **editor** = in the editor chunk
(≤ 250 KB gzip); **lazy** = its own chunk, loaded on first use (some prefetched at idle); **worker** = only inside a
worker bundle; **opt-in** = downloaded only after the user turns the feature on.

Runtime `dependencies`:

| Package | Version | Licence | Used in | Load |
|---|---|---|---|---|
| `react`, `react-dom` | 19.3.1 | MIT | `main.tsx`, `app`, `ui`, feature `ui/` folders | initial |
| `zustand` | 5.1.0 | MIT | `app` | initial |
| `lucide-react` | 1.88.0 | ISC | `ui`, `app` | initial (per-icon imports) |
| `yjs` | 13.6.33 | MIT | `model`, `storage`, `sync`, `engine`, `features/text` | initial |
| `idb` | 8.0.4 | ISC | `storage` | initial |
| `fractional-indexing` | 4.0.0 | CC0-1.0 | `model` | initial |
| `workbox-window` | 7.4.1 | MIT | `main.tsx` (through `virtual:pwa-register`) | initial |
| `rbush` | 4.0.1 | MIT (typed via src/engine/rbush.d.ts, B1b) | `engine` | editor |
| `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-list`, `@tiptap/extension-text-style`, `@tiptap/extension-highlight`, `@tiptap/extension-text-align`, `@tiptap/extensions` | 3.35.1 | MIT | `features/text` | lazy (prefetched at idle in the editor) |
| `@tiptap/y-tiptap` | 3.3.1 | MIT | `features/text` | lazy (with TipTap) |
| `y-protocols` | 1.0.7 | MIT | peer of `@tiptap/y-tiptap` only; our code never imports it | lazy |
| `katex` | 0.19.1 | MIT | `features/text` (maths, P1) | lazy |
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | `features/pdf` | lazy + pdf.js worker |
| `@cantoo/pdf-lib` | 2.11.1 | MIT | `features/export` | worker |
| `@pdf-lib/fontkit` | 1.1.1 | MIT (depends on `pako`: `(MIT AND Zlib)`) | `features/export` | worker |
| `fflate` | 0.8.3 | MIT | `features/export` (`.nen` / `.nenbackup` archives, P1) | lazy / worker |
| `minisearch` | 7.2.0 | MIT | `features/search` | worker |
| `onnxruntime-web` | 1.31.1 | MIT | `features/recognition` | worker, opt-in |
| `@noble/hashes` | 2.5.0 | MIT | `lib` (streaming SHA-256) | lazy |
| `@fontsource-variable/inter`, `@fontsource-variable/plus-jakarta-sans`, `@fontsource-variable/newsreader`, `@fontsource-variable/jetbrains-mono` | 5.3.1 | OFL-1.1 | `design` (UI, wordmark, note faces) | precached font files |
| `@fontsource/patrick-hand` | 5.3.1 | OFL-1.1 | `design` (note face) and `features/export` | precached font files |
| `@fontsource/inter`, `@fontsource/newsreader`, `@fontsource/jetbrains-mono` (static instances) | 5.3.1 | OFL-1.1 | `features/export` (font files imported with `?url`) | precached font files |

> Amended 2026-12-06 (A4 F6): `rbush@4.0.1` ships no type declarations; B1b adds `src/engine/rbush.d.ts`.

- **rbush types:** `rbush@4.0.1` ships **no** type declarations. B1b adds a checked-in ambient declaration at
  `src/engine/rbush.d.ts` that matches the installed `rbush` source API, covered by a type-level or usage test.
  `@types/rbush` stays banned.

Tooling `devDependencies` (ADR-0007): `typescript` 6.0.3, `vite` 8.4.1, `@vitejs/plugin-react` 6.3.1,
`vite-plugin-pwa` 2.0.0, `workbox-build` 7.4.1, `vitest` 5.1.2, `@vitest/coverage-v8` 5.1.2, `@playwright/test`
1.65.2, `fast-check` 4.11.0, `@axe-core/playwright` 4.14.1 (MPL-2.0, dev only), `fake-indexeddb` 6.2.9, `jsdom`
31.0.1, `@testing-library/react` 16.3.3, `@testing-library/dom` 10.4.2, `@testing-library/user-event` 14.6.14,
`eslint` 10.16.0, `@eslint/js` 10.0.1, `globals` 17.15.0, `typescript-eslint` 8.74.0, `eslint-plugin-react-hooks`
7.1.1, `prettier` 3.10.2, `@types/react` 19.3.3, `@types/react-dom` 19.3.0, `@types/node` 26.6.11.

Rules:
- **B0 installs this whole table once**, with exact versions. After that, adding, removing or upgrading a dependency
  is a coordinator decision (an amendment to this table). A worker that hits a lockfile conflict re-runs
  `npm install` on the merged `package.json`; nobody edits the lockfile by hand.
- **Singletons:** exactly one installed copy each of `yjs`, `prosemirror-model`, `prosemirror-state`,
  `prosemirror-view` and `prosemirror-transform` (`check:deps`, ADR-0007 §8). If a dependency pulls in a second copy,
  an `overrides` entry fixes it.
- **Vendored, not installed:** perfect-freehand 1.2.3 (MIT) in `src/ink/freehand/` with its licence header
  (ADR-0002 §7).
- **Deliberately not installed:** `@huggingface/transformers` (see Context); `y-prosemirror` (replaced by
  `@tiptap/y-tiptap`); `@tiptap/react` and `@tiptap/extension-collaboration` (we mount one imperative editor and bind
  Yjs ourselves, §4); `y-indexeddb` (our own `DocStore`, ADR-0003); `happy-dom` (we use jsdom);
  `eslint-plugin-jsx-a11y` (no ESLint 10 support, ADR-0007 §3); `@types/rbush` (banned; B1b's ambient
  `src/engine/rbush.d.ts` types rbush); `@capacitor/*`
  (only in B15, with the user's OK, ADR-0001).

### 2. PDF viewing and import: pdf.js
- `features/pdf` imports `pdfjs-dist` lazily, on the first PDF import or the first PDF page shown. The worker is
  created with `new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' })` and
  passed to `GlobalWorkerOptions.workerPort` (the package has no `exports` map, so the deep import is allowed).
- `getDocument` options: `enableXfa: false`; `cMapUrl: '/pdfjs/cmaps/'` with `cMapPacked: true`;
  `standardFontDataUrl: '/pdfjs/standard_fonts/'`; `wasmUrl: '/pdfjs/wasm/'` (JBIG2, OpenJPEG and QCMS decoders);
  `iccUrl: '/pdfjs/iccs/'`. B7 copies `cmaps/` (≈ 1.1 MB), `standard_fonts/` (≈ 0.8 MB), `iccs/` and the decoder
  files of `wasm/` (not `quickjs-eval.*`, which only serves the scripting sandbox we never use) into the build output
  with a small Vite plugin, and adds them to the precache. B7 checks every option name against the installed
  `types/src/pdf.d.ts`.
- **CSP:** pdf.js loads embedded fonts with the `FontFace` API from binary data, which our `font-src 'self' data:`
  allows. The worker bundle contains one `new Function` call; B7 confirms that it is a feature probe that fails safely
  without `'unsafe-eval'` (no CSP violation, no broken rendering). If fonts cause violations, B7 sets
  `disableFontFace: true` (glyphs drawn as paths).
- **Import:** the original bytes are stored once as a content-addressed blob (SHA-256, `BlobStore`, ADR-0003) and
  synced as a blob (ADR-0004). Each page record references `{ kind: 'pdf', blob, pageIndex }` and stores its size in
  pt from `getViewport({ scale: 1 })`, with the page's `/Rotate` applied. Page records are created in batches of 25,
  yielding between batches, as one undoable import. The first page is visible ≤ 2 s after picking a 100-page PDF. A
  damaged file leaves nothing behind and shows an inline error.
- **Rendering** is a `PageBackgroundRegistry` renderer (ADR-0002 §9) that fills base tiles. At most 2 `render()`
  tasks run at once; tasks for pages that leave visible ±2 are cancelled. If the whole page at the settled zoom fits
  within 4096 px on its longest side, it is rendered once into an `ImageBitmap` (counted in the 250 MB tile pool) and
  sliced into tiles; otherwise each tile is rendered with an offset viewport. `page.cleanup()` runs for pages outside
  visible ±1, and `destroy()` when the notebook closes. Whether a PDF page counts as light or dark for highlighter
  blending comes from the mean luminance of a small render (ADR-0002 §6).
- **Text:** `getTextContent()` runs at idle after import. Words with bounding boxes in page pt are stored in IDB
  `derived` (keyed by blob hash and page index; rebuildable, not synced) and feed search (§5) and hit highlighting.
  The key is `['pdfText', blobHash, String(pageIndex)]` and the value `PdfTextPage` v1 (`{ v: 1, pageIndex,
  size: { w, h }, items: [{ str, box: { x, y, w, h }, dir, eol }] }`, page pt, top-left origin, displayed
  orientation). Only `features/pdf` writes it, then posts `{ type: 'pdfText', blobHash, pageIndex }` on
  `BroadcastChannel('nen-derived')`; only `features/search` reads it; each validates the shape itself and imports
  nothing from the other (amended 2026-12-08, B7 R3).
- **Links and outline (P1):** link annotations from `getAnnotations()` allow only `http:`, `https:`, `mailto:` and
  internal destinations. A finger tap activates them, never the Pencil; external links open only
  after a confirm chip that shows the host.
- **Encrypted PDFs:** pdf.js's `onPassword` callback opens a password sheet. The password stays in memory for the
  session only (never stored, never synced) and is asked for again in a new session or on another device. The stored
  blob stays exactly as imported.
- Scale: imports of up to 2,000 pages must work; H1 checks memory with a 500-page PDF on the iPad.

### 3. Vector PDF export: `@cantoo/pdf-lib` + fontkit
> Amended 2026-12-06 (A4 F9): outline simplification, grouped Flate content streams, WOFF2 export fonts.
> Amended 2026-12-09 (B7f; owner decision 1A, coordinator decision B): ε 0.3 pt with trace keeping; the fineliner
> and the highlighter export as stroked cubic centrelines inside a 0.5 pt parity bound; the pencil as a solid soft
> stroke (owner decision 2A).

- Export runs in the `export` worker. The main thread builds a serialisable **export plan**: pages with size and
  background; stroke records in the binary v1 codec (ADR-0003); image blob references, transforms and crops; text
  runs with measured positions; options. Blob bytes are transferred. The worker uses the same pure `ink/` outline
  functions as the screen, so exported strokes match the screen.
- **Draw order per page** (as on screen, ADR-0002 §6):
  1. the background: template lines, grids and dots as PDF vector paths (never rasters), or the source PDF page,
     copied with `copyPages` (original content and resources unchanged). Our page-local coordinates are in the
     displayed orientation, so the exporter maps them into the source page's unrotated user space (`/Rotate` and the
     CropBox origin). When the page box is enlarged (expandable margin, P1), the source page is embedded with
     `embedPage` and drawn at its offset inside a larger MediaBox;
  2. images: the stored JPEG/PNG bytes embedded as they are (import stores only these two formats, §7), with
     the crop as a clip path;
  3. highlighters: one transparency group per page with the token blend mode and alpha (`/BM /Multiply`, α 0.48 on
     light pages; `/Screen`, α 0.42 on dark pages), strokes drawn opaque inside the group so overlaps do not darken.
     If a target viewer mis-renders groups, B7 falls back to per-stroke alpha;
  4. pen ink: the engine's outline as a nonzero fill, simplified with ε = 0.3 pt, keeping the points the canonical
     path needs to pass within ε of the engine's path, coordinates rounded to 0.1 pt. The constant-width pens (the
     fineliner; the highlighter across its chisel, inside its group) are stroked centrelines instead: cubic Béziers
     fitted within ε of the centre the engine draws, turns sharper than 60° kept as corners, round joins, round caps
     (fineliner) or flat caps (highlighter), each used only where the stroked centreline lies within 0.5 pt of the
     engine's outline (checked at export; otherwise the stroke keeps its filled outline). The pencil exports its
     body outline as a solid soft stroke without grain holes (owner decision 2A), outside the size budget (B7 R9).
     Strokes are grouped into Flate-compressed content streams that share `ExtGState` dictionaries;
     `page.drawSvgPath` is never called per stroke. Size budget: PRD `PDF-2` (`PDF_SIZE_BUDGET`);
  5. typed text: real, selectable and searchable text.
- **Fonts:** subsets of the static WOFF2 files from `@fontsource/inter`, `@fontsource/newsreader`,
  `@fontsource/jetbrains-mono` and `@fontsource/patrick-hand` (latin and latin-ext subsets; 400 and 700, normal and
  italic where the family has them; about 30–50 KB per file), embedded with `embedFont(bytes, { subset: true })`
  after `registerFontkit(fontkit)`. `@pdf-lib/fontkit` 1.1.1 decodes WOFF2 (it bundles a Brotli decoder), and the
  existing `**/*.woff2` precache pattern already covers these files. If a WOFF1 file is ever needed, KaTeX's files are
  excluded with `globIgnores` rather than by dropping `.woff` from `globPatterns`. Each run has a fallback chain: the
  chosen face →
  Inter → glyphs that no embedded font covers (for example emoji or CJK) are rasterised at 300 dpi and placed as
  images.
- **Text positions** are measured on the main thread: the static renderer (§4) lays each box out at zoom 1 in an
  off-screen container; `Range.getClientRects()` gives each word's box, and the baseline comes from the font's
  ascent. The worker writes each word at its measured position and never re-lays out text, so line breaks match the
  screen exactly.
- **Maths (P1)** is exported as a 300 dpi raster of the KaTeX render.
- **Options:** *WYSIWYG* (default: paper colour and template as on screen) and *Print-friendly* (white paper, the
  canonical light-paper ink colours, light template lines). The paper-lines toggle is P1.
- **Metadata and determinism:** Title = notebook title; Creator and Producer = "NotEnoughNotes"; creation and
  modification dates come from the injected clock; pdf-lib's automatic metadata is off (`updateMetadata: false`). The
  same plan and clock produce identical bytes (unit test).
- **Scopes:** current page, a page range, the whole notebook (P0); the lasso selection (P1).
- **Output:** when the export finishes, a sheet offers **Share** (`navigator.share({ files })`, on a second tap,
  because sharing needs fresh user activation) and **Save** (download of a blob URL). Saving to Drive `Exports/` and
  PNG export are P1. File name: `<notebook title> – <yyyy-mm-dd>.pdf`, sanitised.
- **Encrypted source PDFs:** `@cantoo/pdf-lib` loads them with the in-memory password (`PDFDocument.load(bytes,
  { password })`), so their pages stay vector. If decryption fails (an unsupported scheme), those pages are rasterised
  at 300 dpi with pdf.js on the main thread and embedded as images. B7 tests both paths. Exports are not encrypted
  (P1 may add an option).

### 4. Typed text: TipTap 3 bound to Yjs
> Amended 2026-12-06 (A4 F1): `ySyncPluginKey` is registered through the origin registry when the text chunk loads.
> Amended 2026-12-06 (A4 F3): item `edits` per typing burst; a causally deleted focused box unmounts without a blur write.
> Amended 2026-12-06 (A4 F9): KaTeX font exclusion uses the WOFF2-only precache pattern, `globIgnores` if WOFF1 is ever added.
> Amended 2026-12-07 (wave-3a amendments, T16, T12, B2 Amendment 7, J5): mandatory `onInvalidContent`; TipTap and
> ProseMirror only in the lazy chunk; the flush stamp comes from `onBeforeFlush`; links open by finger from the chip.

- A text box's content is a `Y.XmlFragment` in its page doc (ADR-0003). Only the **focused** box has a live editor:
  an imperative `new Editor({ element, extensions, injectCSS: false })` from `@tiptap/core`, mounted by the text-box
  component through a ref and destroyed on blur after its last transaction. Every other box is drawn by the static
  renderer. Only the focused box is `contenteditable`, so Scribble and the loupe never act on other boxes
  (ADR-0001).
- **Yjs binding:** a small in-house extension adds `ySyncPlugin(fragment, { onInvalidContent })` from
  `@tiptap/y-tiptap`; `onInvalidContent` is mandatory, because without it y-tiptap deletes shared content that does
  not fit the schema (verified in 3.3.1). On that callback the text feature stops editing, shows the static view and
  locks the box until its fragment changes; a box whose fragment holds an unknown node or mark name is never opened
  for editing. There is no `yUndoPlugin`; StarterKit runs with its undo/redo extension disabled (`undoRedo: false`;
  B5 confirms the option name in the installed version). Undo is the notebook's single history (`NotebookHistory`,
  ADR-0003), which tracks `ySyncPluginKey` as an origin, so typing and ink share one undo stack. `features/text` calls
  `origins.registerText(ySyncPluginKey)` on the origin registry (ADR-0003 §4) when its lazy chunk loads, before any
  text box mounts; the registry adds the key to the `trackedOrigins` of every attached per-doc `Y.UndoManager`.
  `model` and `storage` never import `@tiptap/*` (ADR-0002 §2). ⌘Z and ⇧⌘Z inside the editor are taken by
  the keymap and run the notebook's undo and redo actions. The text feature also intercepts `beforeinput` events
  with `inputType` `historyUndo` or `historyRedo` (three-finger swipe, the undo HUD, shake to undo, the keyboard's
  undo key, the Edit menu), calls `preventDefault()` and runs the same actions (ADR-0006 §3), so no system undo path
  can bypass the notebook history.
- **Edits and deletes** (ADR-0003 §2 item tombstones): the text feature sets `edits[deviceId] = hlc.now()` on the
  item once per typing burst, not per keystroke. A burst ends 1 s after the last keystroke, on blur or on
  `docStore.flush()`; the stamp is written when it ends, in a transaction with origin `system` (persisted and
  uploaded, never an undo step). On `flush()` the stamp is written from a `DocStore.onBeforeFlush` callback, so it
  is part of that flush (ARCHITECTURE §6.3). If a remote update deletes the focused box while a burst is open, the
  feature ends
  the burst at once: its fresh stamp voids the delete (edit wins), so the box stays open with everything typed. If
  no burst is open, TipTap blurs and unmounts cleanly without writing a blur transaction (coordinator, A4x review).
  An edit made on another device voids a concurrent delete, so the box reappears with its content. Remote applies to
  the page while the user types are deferred by the ADR-0004 §7.8 text guard.
- **Schema:** paragraphs; headings (levels 1–3); bold, italic, underline, strike, inline code; code block (no syntax
  highlighting in P0); bulleted, numbered and check lists; blockquote; hard break; links (`http:`, `https:`,
  `mailto:` only; opened from a link chip by a finger tap, never by the Pencil and never while editing); text
  colour (pen palette); highlight (highlighter palette); text alignment. The box's face (Inter, Newsreader,
  JetBrains Mono, Patrick Hand), base size and width are stored on the item, not in the fragment.
- **Paste:** HTML is parsed only through the ProseMirror schema (unknown markup is dropped). Images pasted or dropped
  into a text box become separate image items next to the box (§7).
- **Static renderer** (`features/text/static`): walks the `Y.XmlFragment` and builds DOM with `createElement` and
  `textContent` only (never `innerHTML`), mirroring the schema's `toDOM`. It keeps ProseMirror out of the editor
  chunk and keeps pages with many boxes cheap. A fast-check property test generates random documents and checks that
  the static DOM equals ProseMirror's `DOMSerializer` output (normalised).
- **Loading:** the TipTap chunk is lazy and prefetched at idle once a notebook is open, so the first tap into a text
  box never waits for download or parsing. `@tiptap/*` and `prosemirror-*` are imported only by that chunk (through
  one literal `import()`); the static renderer and the eager text code use a hand-written node and mark table over
  yjs, which property tests keep equal to the schema.
- **KaTeX (P1):** inline and block maths nodes rendered with `katex.render(tex, el, { throwOnError: false,
  trust: false, strict: 'warn', maxSize: 20, maxExpand: 1000, output: 'htmlAndMathml' })`. The KaTeX CSS loads with
  the maths chunk; only its WOFF2 fonts (≈ 250 KB) are precached: the precache `globPatterns` match `**/*.woff2`, so
  KaTeX's `.woff`/`.ttf` files are never precached. If a WOFF1 file is ever added to the precache, KaTeX's files are
  excluded with `globIgnores` (§3).

### 5. Search: MiniSearch in a worker
- The `search` worker owns the index: one document per page (fields `typed`, `pdf` and `hwr` for typed text, PDF
  text and recognised handwriting, so hits group by source) and one per notebook (`title`, `tags`), each with a
  `notebookId` for filtering. Boosts: title 3, tags 2, each text field 1. Folders are not indexed (amended
  2026-12-08, B10 R3).
- Queries: `prefix: true`; `fuzzy: 0.2` for terms of 4 or more characters, exact below that;
  `combineWith: 'AND'`, falling back to `'OR'` when AND finds nothing (shown as partial matches).
- Text processing, identical for indexing and queries: `Intl.Segmenter` word segmentation, NFKD normalisation,
  combining marks removed, lower case. Words keep their source bounding boxes in `derived`, so hits are highlighted
  on the page.
- Updates are debounced 2 s per page (`replace`). The serialised index is stored in IDB `search` with an index
  version; a version mismatch or a corrupt index triggers a background rebuild from the docs. The index loads lazily
  (at idle or on the first search). The main thread persists it with `store.tx(['search'], 'readwrite', …)`
  (`LocalStore` lives there), only in the tab holding the Web Lock `'nen-index'`; other tabs index in memory
  (amended 2026-12-08, B10 R4).
- Budget: a query over 10,000 pages answers in ≤ 150 ms in the worker (Q1 bench). Find in notebook (⌘F) uses the
  same index filtered by `notebookId`.

### 6. Handwriting recognition: in-house TrOCR on onnxruntime-web
> Amended 2026-12-06 (A4 F14): P0 ships only `ort-wasm-simd-threaded.{wasm,mjs}`; a later WebGPU build is chunked.

- **Opt-in:** Settings → Handwriting recognition → download the English model (≈ 83 MB: the ≈ 68 MB model plus the
  ≈ 15 MB ORT runtime, which is not precached; the UI shows the manifest's total as `{size}`, amended 2026-12-08,
  B10 R7; sizes corrected 2026-12-09). Nothing is downloaded before that. English only in P0.
- **Model:** TrOCR-small-handwritten (MIT), ONNX export `Xenova/trocr-small-handwritten` (quantised encoder ≈ 23 MB,
  merged quantised decoder ≈ 40.5 MB, tokenizer ≈ 4.5 MB); line-level; IAM character error rate ≈ 4.2 % (R6).
- **Runtime:** `onnxruntime-web` imported as `onnxruntime-web/wasm` inside the `recognition` worker, with
  `env.wasm.numThreads = 1` (threads would need cross-origin isolation, which we do not enable),
  `env.wasm.proxy = false` (we already are in a worker) and `env.wasm.wasmPaths` set to the versioned
  `<BASE_URL>ort/1.31.1/` (amended 2026-12-08, B10 R5: a new ORT version gets a new path, so CacheFirst never pairs
  a new ORT script with an old wasm). The CSP's `'wasm-unsafe-eval'` allows the WebAssembly compile. P0 ships only
  ORT's `ort-wasm-simd-threaded.wasm` and `ort-wasm-simd-threaded.mjs` in `/ort/1.31.1/`. The WebGPU build
  (`onnxruntime-web/webgpu`) is used only if B10/Q1 benchmarks on the iPad justify it; its files are then chunked
  with the same ≤ 20 MB splitter as the model weights (Model hosting, below).
- **Pipeline** (about 300 lines in `features/recognition`):
  1. *Segmentation:* the page's pen strokes (not highlighters, shapes or very large strokes) are grouped into lines by
     vertical overlap relative to the median stroke height, then split at large horizontal gaps;
  2. *Line image:* the line's strokes are drawn black on white with the pure `ink/` outlines into an
     `OffscreenCanvas` in the worker;
  3. *Preprocess:* resize to 384×384, scale to [0, 1], normalise with mean 0.5 and standard deviation 0.5, NCHW
     float32;
  4. *Encoder:* `pixel_values` → `last_hidden_state`;
  5. *Decoder* (`decoder_model_merged_quantized.onnx`): greedy decoding from the decoder start token. Step 0 runs with
     `use_cache_branch = false`; later steps feed the `present.*` outputs back as `past_key_values.*`, keeping the
     encoder (cross-attention) keys and values from step 0. Stop at end-of-sequence or after 64 tokens;
  6. *Detokenise:* the SentencePiece (Unigram) vocabulary from `tokenizer.json`: id → piece, `▁` → space, special
     tokens skipped.
  B10 reads token ids and tensor names from the model's `config.json`, `generation_config.json` and the ONNX graph
  inputs, instead of hard-coding them.
- **Scheduling:** idle priority (ADR-0002 §3), only after ≥ 2 s without contact, one line at a time. Results are
  stored in IDB `derived`, keyed by page id and a hash of the line's sorted stroke ids. They are not synced (each
  device recognises on its own; derived data is rebuildable). Results feed search (§5) and the page's accessible
  label (ADR-0002 §10).
- **Convert to text (SEL-3, P0, owner B10):** lasso → "Convert to text" recognises the selected lines at foreground
  priority with a progress indicator, shows an editable preview, then replaces the strokes with a text box in one undo
  step. Without the model, the action offers the download first. B3 provides only the lasso action hook.
- **Model hosting:** model files and ORT's wasm files are served from **our own origin** and never fetched from
  huggingface.co at runtime (the CSP does not allow it). They are runtime-cached in the `nen-models` cache
  (CacheFirst) and never precached. Files larger than 20 MB are split into parts of at most 20 MB (Cloudflare Pages,
  a hosting candidate, allows 25 MiB per file); the downloader fetches the parts with progress, reassembles them and
  verifies the SHA-256 before first use. `scripts/models.lock.json` records each file's source URL (Hugging Face,
  pinned to a commit), SHA-256, size, licence and parts; `npm run fetch:models` downloads, verifies and splits them
  into the gitignored `public/models/`. Settings can delete the model (clears the cache).
- **Kept open:** PP-OCRv5 (Apache-2.0, ≈ 11–21 MB) is benchmarked against TrOCR in B10/Q1. The native shell
  (Stage B) can use Apple's Vision text recogniser through `PlatformBridge`. P2: pix2text-mfr (MIT) for handwritten
  maths; Moonshine or Whisper for audio transcription (transformers.js may be reconsidered then, if its dependency
  problems are gone).
- **Licence question (owner decision 3A, 2026-12-09):** TrOCR stays. Microsoft fine-tuned the weights on the IAM
  Handwriting Database, whose terms allow research and non-commercial use; whether those terms reach weights trained
  on it is an open legal question **(unverified)**, recorded in `THIRD_PARTY_LICENSES.md` §5. We ship no IAM data.
  The owner decides before any public release, using Q1's PP-OCRv5 comparison.

### 7. Images
> Amended 2026-12-07 (B6 I3): JPEG and PNG sources ≤ 4096 px with EXIF orientation 1 are stored byte-for-byte after
> a lossless metadata strip; everything else is re-encoded. Stored bytes are always JPEG or PNG.

- Sources: the file picker (iPadOS offers Photo Library, Take Photo and Files), paste, and drag and drop. Images
  pasted into a text box become separate items.
- Accepted formats: PNG, JPEG, WebP and HEIC/HEIF (where Safari decodes it). SVG and GIF are not accepted in P0.
  Decoding uses `createImageBitmap(blob, { imageOrientation: 'from-image' })`.
- Stored bytes are always `image/jpeg` or `image/png` and carry no EXIF, XMP, IPTC or GPS data, so the exporter
  embeds them directly (§3).
  - **Lossless pass-through:** a JPEG with EXIF orientation 1, or a PNG, whose upright long edge is ≤ 4096 px is
    stored byte-for-byte after an in-house metadata strip. JPEG drops `APP1` (EXIF, XMP), `APP13` (IPTC) and `COM`
    and keeps `APP0`, `APP2` (ICC), `APP14`, the tables and `SOS`..`EOI`; PNG drops `eXIf`, `tEXt`, `zTXt`, `iTXt`
    and `tIME`. If the stripped bytes fail to decode, the image is re-encoded instead.
  - **Re-encoding through a canvas** (long edge > 4096 px, JPEG with orientation ≠ 1, WebP, HEIC/HEIF): longest
    side ≤ 4096 px, upright; PNG when the source is PNG or has alpha, otherwise JPEG at quality 0.9.
- Storage: a content-addressed blob; the item holds the blob hash, natural size, page-local transform, a
  non-destructive crop rectangle and optional alt text. Mip levels (½, ¼, …) are cached as `ImageBitmap`s in the
  tile pool; thumbnails live in `derived`.

### 8. Audio recording and playback
- **Format:** the first one `MediaRecorder.isTypeSupported` accepts of `audio/webm;codecs=opus` at 48 kbps mono,
  `audio/mp4;codecs=mp4a.40.2` (AAC) at 64 kbps, `audio/mp4`. B8 chooses the `getUserMedia` constraints (echo
  cancellation, noise suppression, auto gain) by testing lecture-style recordings.
- **Durability:** `start(1000)`; each 1 s chunk is appended to IDB `recChunks` at once, so a crash loses at most about
  a second. On stop, the chunks are joined, hashed (WebCrypto up to 32 MB, streaming `@noble/hashes` above), stored in
  `blobs`, and only then deleted. At start-up, orphaned chunks become "Recovered recording – <date>" in their
  notebook.
- **Segments:** a recording is a list of segments, one blob each. Pause and resume stay inside a segment. When the
  page becomes hidden (app switch, screen lock), iPadOS stops capture: the current segment is finalised, and on return
  a non-modal "Resume recording" banner starts a new segment.
- **Clock:** an app-level `AudioService` keeps recording while the user moves between notebooks, holds a screen Wake
  Lock while recording, and exposes a `RecordingClock` (active time, pauses excluded). New strokes store
  `{ recordingId, offsetMs }` (stroke codec v1, ADR-0003).
- **Waveform:** peaks (1 byte per 100 ms) are computed live from an `AnalyserNode` on the same stream and saved with
  the segment, so long recordings are never decoded in full just to draw them. Recovered recordings without peaks show
  a plain timeline.
- **Playback:** one `<audio>` element per segment (blob URL); play/pause, skip ±15 s, speeds 0.5×, 0.75×, 1×, 1.25×,
  1.5×, 2× (`preservesPitch`). During playback, strokes later than the playhead are dimmed and appear as playback
  reaches them; tapping a stroke seeks to its offset minus a 2 s lead-in.
- **Container check:** B8 verifies `duration` and seeking for MediaRecorder WebM and MP4 files in WebKit and
  Chromium. Durations always come from our own segment metadata; if seeking needs it, B8 adds a small in-house WebM
  duration/cues patch (no LGPL code).
- Audio blobs sync lazily (ADR-0004).

### 9. Icons, fonts and small utilities
- **Icons:** `lucide-react` with per-icon named imports only (lint bans namespace imports and the `icons` map). D1's
  custom glyphs are React components in `src/ui/icons/`, on Lucide's 24-unit grid with a 2 px stroke
  (`docs/design/iconography.md`).
- **UI fonts:** the `@fontsource-variable` packages ship one CSS file per axis set (`wght.css`, `wght-italic.css`,
  …) covering every subset; they have no per-subset CSS. B0 therefore writes the `@font-face` rules in
  `src/design/fonts.css`, pointing at the packages' `latin` and `latin-ext` WOFF2 files only (with the packages'
  `unicode-range` values), so the precache holds only those subsets. Sizes use the rem scale from `tokens.json`; H1
  checks behaviour with larger system text sizes.
- **IDs and hashes:** 96-bit (12-byte) random ids from `crypto.getRandomValues`, base64url-encoded as 16 characters
  (ADR-0003 §1); SHA-256 with `crypto.subtle.digest` (streaming `@noble/hashes` for large blobs).
- **Compression:** `CompressionStream` / `DecompressionStream` (gzip) for sync bundles (ADR-0004); `fflate` for zip
  containers (`.nen`, `.nenbackup`; P1).

### 10. Licences and exclusions
- Shipped code, fonts, icons and models must use a licence on the ADR-0007 §8 allowlist (which includes Zlib; SPDX
  expressions are evaluated). `THIRD_PARTY_LICENSES.md` lists every runtime dependency, font, icon set and model;
  models are also recorded in `scripts/models.lock.json`.
- **Excluded** (`check:deps` fails if an excluded npm package is installed):

  | Excluded | Why |
  |---|---|
  | MuPDF / `mupdf` (mupdf.js) | AGPL-3.0 |
  | tldraw | needs a commercial licence key |
  | texify | CC-BY-SA model weights (R6) |
  | MyScript | commercial, paid |
  | `lamejs` | LGPL |
  | `waveform-data` | LGPL-3.0 |
  | `lunr` | no incremental index updates |
  | `@huggingface/transformers` | sharp/libvips (LGPL) binaries, `onnxruntime-node`, dev-build ORT pin (may be revisited, §6) |
  | `y-prosemirror` | replaced by `@tiptap/y-tiptap`; a second binding would break the singletons |
  | Google Identity Services script; any CDN-hosted code | third-party scripts are blocked by our CSP and break offline use |

- `scripts/licence-exceptions.json` exists and is empty; it may only hold coordinator-approved, dev-only exceptions
  (ADR-0007 §8).

## Options considered
| Area | Options | Verdict |
|---|---|---|
| PDF rendering | **pdf.js** (Apache-2.0, worker, text extraction, mature) · MuPDF.js (AGPL) · PDFium WebAssembly builds (heavier, younger JS APIs) | pdf.js |
| PDF writing | **@cantoo/pdf-lib** (maintained pdf-lib fork; decrypts and encrypts) · pdf-lib 1.17.1 (unmaintained since 2021) · jsPDF (cannot import pages of existing PDFs) · @pdfme (template-oriented) | @cantoo/pdf-lib |
| Typed text | **TipTap 3** (ProseMirror, schema-strict paste, Yjs binding, MIT) · Lexical (younger Yjs story) · Quill · raw `contenteditable` | TipTap |
| Search | **MiniSearch** (small, no dependencies, prefix + fuzzy, serialisable) · FlexSearch (larger; persistence more complex) · Lunr (no incremental updates) · SQLite FTS5 in WebAssembly (≈ 1 MB wasm, needs OPFS) | MiniSearch |
| Handwriting recognition | **TrOCR on onnxruntime-web, in-house pipeline** · transformers.js (dependency problems, Context) · MyScript (paid) · ML Kit Digital Ink (native only; a Stage B option) · Tesseract.js (printed text; weak on handwriting) | ORT + TrOCR |
| Audio | **MediaRecorder** (hardware codecs, small files) · WAV through an AudioWorklet (huge files) · lamejs MP3 (LGPL) | MediaRecorder |
| Maths | **KaTeX** (fast, synchronous, small) · MathJax (larger, asynchronous) | KaTeX |
| Icons | **Lucide** (ISC, consistent, large set; D1) · Phosphor · Tabler | Lucide |

## Consequences
- **Positive:** every shipped library is permissive and works offline without any paid service; heavy libraries are
  lazy or live in workers, so the initial and editor budgets hold; export is deterministic and uses the same ink math
  as the screen; recognition has no native or LGPL dependencies.
- **Negative / risks:**
  - We maintain a small TrOCR pipeline and a static text renderer, so typed text has two rendering paths (mitigated
    by the property test).
  - Recognition is English-only and opt-in in P0.
  - pdf.js rendering competes for the main thread (mitigated by 2 concurrent renders, cancellation and the
    ink-first scheduler).
  - Text measurement can differ slightly between WebKit versions; positions are measured at export time, so an
    export always matches the current screen.
  - Chromium's MediaRecorder WebM files lack duration metadata (handled by our own segment metadata).
- **Follow-ups:** B0 installs the table and builds `check:deps`; B5 typed text; B6 images; B7 PDF import and export;
  B8 audio; B10 search, recognition, convert-to-text and `fetch:models`; B14 precache configuration for the pdf.js
  and KaTeX assets and the CSP header file; Q1 benchmarks (recognition speed, search, export).

## Amendment log
- 2026-12-06 · A4 F1 · §4 · `ySyncPluginKey` registered via `origins.registerText` when the text chunk loads; `model`
  and `storage` never import `@tiptap/*`.
- 2026-12-06 · A4 F3 · §4 · `edits[deviceId]` once per typing burst; a causally deleted focused box commits unflushed
  text, then unmounts without a blur write.
- 2026-12-06 · A4 F6 · §1 · rbush ships no types: B1b adds `src/engine/rbush.d.ts` with a test; `@types/rbush` stays
  banned.
- 2026-12-06 · A4 F9 · §3, §4 · outline simplification (ε 0.15 pt, 0.1 pt rounding), grouped Flate content streams
  with shared `ExtGState`, no per-stroke `drawSvgPath`; WOFF2 export fonts; `globIgnores` for KaTeX if WOFF1 is added.
- 2026-12-06 · A4 F14 · §6 · P0 ships only `ort-wasm-simd-threaded.{wasm,mjs}`; a later WebGPU build uses the
  ≤ 20 MB splitter.
- 2026-12-06 · coordinator (A4x review) · §4 · a typing burst ends after 1 s idle, on blur or on `flush()`; its stamp
  uses origin `system`; an open burst voids a remote delete of the focused box (edit wins).
- 2026-12-07 · coordinator (wave-3a amendments) · §2, §4 · `ySyncPlugin` always gets `onInvalidContent` (T16);
  `@tiptap/*` and `prosemirror-*` only in the lazy text chunk (T12); the flush-time burst stamp is written from
  `DocStore.onBeforeFlush` (B2 Amendment 7); links open by a finger tap (text: from the link chip), never by the
  Pencil; there is no hand tool (J5, B3-2).
- 2026-12-07 · coordinator (B6 ruling I3, revised 10:05) · §7 · JPEG (orientation 1) and PNG sources ≤ 4096 px are
  stored byte-for-byte after a lossless metadata strip (JPEG `APP1`/`APP13`/`COM`; PNG `eXIf`/`tEXt`/`zTXt`/`iTXt`/
  `tIME`); everything else re-encodes to PNG (PNG or alpha) or JPEG 0.9; stored bytes are JPEG or PNG only; GIF is
  not accepted in P0.
- 2026-12-08 · coordinator (B7 R3) · §2 · the PDF text seam: `derived` `['pdfText', blobHash, String(pageIndex)]`
  holds `PdfTextPage` v1, written only by `features/pdf`, which then posts on `BroadcastChannel('nen-derived')`;
  only `features/search` reads it.
- 2026-12-08 · coordinator (B10 R3, R4, R5, R7) · §5, §6 · page documents have the fields `typed`, `pdf` and `hwr`;
  folders are not indexed; the main thread persists the index under the Web Lock `'nen-index'`; ORT loads from the
  versioned `<BASE_URL>ort/1.31.1/`; the opt-in download is ≈ 76 MB (model plus ORT), shown from the manifest.
- 2026-12-09 · owner (decision 3A) and coordinator (B10 review) · §6 · TrOCR stays; the IAM licence question is
  decided before any public release using Q1's PP-OCRv5 comparison. The opt-in download is ≈ 83 MB
  (82,984,037 B), not ≈ 76 MB.
- 2026-12-09 · owner (decisions 1A, 2A) and coordinator (B7f decision B, B7f review) · §3 · outlines simplified
  with ε 0.3 pt and trace keeping; the fineliner and the highlighter as stroked cubic centrelines fitted to the
  engine's centre inside a 0.5 pt parity bound, falling back to the filled outline; the pencil as a solid soft
  stroke; budget in PRD `PDF-2`.

## Verification
- **PDF round trip (E2E):** import fixture PDFs (text, a link, a rotated page, a password-protected file, 100 pages),
  annotate with every content kind, export, then reopen the export with pdf.js inside the test and check: page count,
  page sizes and rotation, extractable typed and original text, highlighter blend mode present, links kept (P1), and
  identical bytes for the same plan and clock.
- **Static text renderer:** fast-check equality with `DOMSerializer` output.
- **Audio:** a fake `MediaRecorder` in unit tests covers chunking, crash recovery, segments and hashing; an E2E test
  in Chromium records from the fake microphone (`--use-fake-device-for-media-stream`).
- **Recognition:** unit tests run the decode loop against a fake ORT session; a `@models` E2E test runs the real model
  on fixture lines when `public/models/` is present (skipped otherwise; B10's note reports a local run).
- **Search:** unit tests for normalisation, the AND → OR fallback, persistence and rebuild on version change; a
  10,000-page bench (Q1).
- `check:deps` enforces licences, singletons and exclusions in every `npm run ci`.
- **Real iPad (H1):** memory with a 500-page PDF, HEIC import, the export Share/Save sheet, recording through an app
  switch and a screen lock, recognition time per line.
