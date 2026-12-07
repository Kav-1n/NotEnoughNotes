TASK: draft TWO specs, in this order: docs/task-specs/B7.md (PDF import, annotation and export), then
docs/task-specs/B10.md (search, handwriting recognition and convert to text). Wave 3b. B7 builds after B4, B5 and B9
merge; B10 builds after B3s, B5 and B9 merge. They run in parallel with each other and with the rest of wave 3b, so
neither may need the other's code. Their one shared seam, PDF text, is at the end of this brief.

STATUS (overrides older wave facts anywhere): see the common brief below. Use the fixed names given here only after
checking them in the spec or code they come from; where a name differs, the spec or merged code wins and your report
says so.

=== B7 — PDF import, annotation and export ===

HEADER FACTS
- Build agent `claude-opus-5-5` (high); reviewer `gemini-4-carbon` (high), review file `reviews/B7-review.md`;
  worktree `b7-pdf`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5889.
- Depends on B4, B5 and B9 merged (and so B1a, B1b, B2, B2w, U1, B14). Blocks Q1 (PDF timings and memory) and H1
  (the Files/Preview vector check); list anything else that names B7 as a blocker.

SCOPE (PRD PDF-1 P0, PDF-2 P0, PDF-3 P1 and the SYNC-3 "Export PDF Backups" Playwright check, which moved to B7;
ADR-0005 sections 1-3; ARCHITECTURE section 2 `features/pdf` and `features/export`, 6.5 `ExportItem` and `ExportEnv`,
the PDF flows in 7, and the pdf.js open item in 13)
- Import: as a New Notebook (B9's `registerLibraryImportAction`) and "Insert at page N" (find the entry point in
  B4's page manager; B4 also exports `registerPdfTemplateImporter` for custom PDF templates: say how it is filled).
  pdf.js 6.5.438 runs in a worker created through compose's createWorker. Page 1 of a 100-page PDF renders within
  2.0 s; thumbnails (B4's `ThumbnailService`) and text extraction follow in scheduler lanes. The PDF bytes are a
  content-addressed blob (B2) synced by B11; say how late blobs use B11w's `createLateRequestBlob`. Pages point at the
  blob and page index through B4's `page.pdf` and `page.size` fields (B4.md). A damaged file leaves nothing behind.
- Passwords: asked at import, kept in memory only (never stored or synced), asked again in a new session or on
  another device. Corrupt and unsupported PDFs fail with ia.md section 8 copy.
- Rendering: the `'pdf'` background that B4.md says pages with `page.pdf` use (B1b background registry; name the
  members), tiles sharp at 400% within ADR-0002 section 6 budgets (500-page scroll at most 250 MB of tiles), never
  inverted in dark mode (PAGE-3). Missing-blob placeholders per ARCHITECTURE section 8.
- Annotation: every tool works over PDF pages. Check that nothing in B3, B3s, B5 or B6 assumes a plain background.
- PDF text: `getTextContent()` at idle into IDB `derived`, through the shared seam below.
- PDF-3: internal links work on a finger tap even in Pen mode (B3s's `registerTapHandler` or B1b tap routing; use
  what exists) with a Back pill (B4's `page.goTo` with `recordReturn: true`); external links open safely
  (`rel="noopener"`, B5's `openSafeLink` if it fits); the TOC through B4's `registerOutlineSource`.
- Export (PDF-2): whole notebook or a page range (B4's `export.pages` and B9's `registerLibraryExportAction`), with
  `@cantoo/pdf-lib` and fontkit (ADR-0005 section 3): vector ink from B1a geometry, highlighter blend modes (INK-3),
  B4's vector templates without rasterising, typed text as real selectable text through B5's `exportPart`,
  `measureText`, `fontFileKey` and `ExportEnv.fontBytes` (glyphs no font covers rasterised at 300 dpi), images
  through B6's `exportPart` (JPEG or PNG bytes embedded directly), imported PDF pages embedded from the source
  (password-protected pages rasterised at 300 dpi unless the library can decrypt them). Size budget: PRD section 5.8
  amendment. WYSIWYG by default, a Print-friendly option, then Share (`navigator.share` with the file) and Save as a
  second step. An idle blocker on services.idle while exporting.
- Export seam for parallel wave-3b tasks: B1p (pencil), B3x (tape), B6 (images and crops) and B8 list B7 as their
  exporter. Define the generic path: ItemKind `exportPart` for items, and a per-tool path for strokes whose tool
  B1p or B3x adds. Each task registers its own part; B7 never imports their code. Match what B1p.md, B3x.md, B6.md
  and B8.md already say B7 does.
- `.nen`: `src/features/export/nen/writer.ts` already exists (B2w; ADR-0003 section 10 as amended). Say what B7
  adds (Library export action, `.nen` import that rejects bad archives before allocating, copy with new ids) or why
  not, and keep the writer reusable by B11v's `.nenbackup` (parallel).
- `registerPdfBackupExporter`: fill B11w's Settings → Sync "Export PDF Backups" row (B11w.md section 7, PRD SYNC-3).
- ARCHITECTURE section 13: specify the test that settles the pdf.js `new Function` probe under B14's header CSP, and
  the fallback.
- Dependencies: pdfjs-dist, @cantoo/pdf-lib and fontkit at the ADR-0005 section 1 versions (verify with npm view;
  licences and sizes), the lint folder table, what B14 already precaches under `/pdfjs/*`, and the bundle budget.

READ (in addition to the common brief)
- PRD sections 5.8, 5.2 (PAGE-3, PAGE-5), 5.11 (SYNC-3), 7.1-7.4; ADR-0005 sections 1-3, 9, 10; ADR-0002 sections 5
  and 6; ADR-0003 sections 5, 6 and 10; ARCHITECTURE sections 2, 4, 6.5-6.7, 7, 8, 9 and 13.
- B4.md (page model, backgrounds, `ThumbnailService`, templates, `registerPdfTemplateImporter`,
  `registerOutlineSource`, `export.pages`, page manager), B5.md (B7 seams), B6.md (`exportPart`, crops), B1p.md,
  B3x.md and B8.md (what they expect of B7), B9.md (import and export actions), B11w.md (section 7 and the B7 lines),
  B14.md (CSP headers, precache, services.idle), and B2w's `src/features/export/**` and
  `src/app/services/exportNotebook.ts`.
- Design: 09-export, 05-pages-templates (Outline, insert), 01-library (import, export), components, ia.md section 8;
  mockups/export.html and pages.html.

=== B10 — search, handwriting recognition and convert to text ===

HEADER FACTS
- Build agent `claude-opus-5-5` (high); reviewer `gemini-4-carbon` (high), review file `reviews/B10-review.md`;
  worktree `b10-search`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5891.
- Depends on B3s, B5 and B9 merged (and so B1a, B1b, B2, B2w, U1, B14). Blocks Q1 (search and HWR benches) and Q2.

SCOPE (PRD SRCH-1 P0, SRCH-2 P0, SEL-3 P0; ADR-0005 sections 5 and 6; ARCHITECTURE section 2 `features/search` and
`features/recognition`, 4 lanes, the search and recognition flows in 7)
- Index: MiniSearch in a worker (ADR-0005 section 5, including its normalisation) over titles and tags (lib doc),
  typed text (B5's `buildTextContent` side: name what B10 reads), PDF text (the seam below) and HWR results. It
  lives in IDB `search` (relaxed, rebuildable, cleared first on quota errors per ADR-0003 section 5) and updates
  incrementally from B2 topics and snapshots. At most 150 ms p95 per keystroke over 10,000 pages (Vitest bench).
- UI: global search from the Library through B9's `registerLibrarySearchProvider` (`src/app/library/search.ts`:
  grouped Notebooks, Typed text & PDFs, Handwriting; jump to `#/n/<id>?page=<pageId>`), and in-note search (⌘F)
  with hit highlights on boxes and strokes and next/previous (⌘G, ⇧⌘G), per 07-search. Action ids per ADR-0006
  section 5; B12 matches chords.
- HWR (SRCH-2): opt-in only, from the Settings card that B10 puts in B13's SettingsSlot and from the in-context
  prompt of Convert to Text. The English TrOCR model (~60 MB) on onnxruntime-web (ADR-0005 section 6) comes only
  from our own origin under `/models/` and `/ort/`, in B14's `nen-models` runtime cache, never precached (B14.md).
  Progress, cancel and delete. The TASKS row names a `fetch:models` script: specify where the model files come from,
  their licence and how they get into the build, using ADR-0005 section 6 and ARCHITECTURE only. Inference runs in
  the recognition worker on idle over changed lines only (segmentation per ADR-0005 section 6), keeping ink JS at
  most 4 ms p95. Results go to IDB `derived`, keyed by page id and the line hash (ADR-0005 section 6), and feed
  search and the page's accessible text. Zero network requests once cached.
- SEL-3: implement B3s's `selection.convertToText` hook. With the model: replace the lassoed ink with a B5 text box
  at the ink bounds (B5's `text.insertAt`, or name the model-level path) in one undo step. Without the model: offer
  the download instead. Offline: zero requests.
- AUD-3 transcripts are not yours (P2 backlog).

READ (in addition to the common brief)
- PRD sections 5.4 (SEL-3), 5.10, 5.16 (SET-2 HWR row), 7.1-7.5; ADR-0005 sections 1, 5, 6 and 10; ADR-0003
  section 5; ADR-0006 section 5; ARCHITECTURE sections 2, 4, 5 (createWorker), 6, 7, 9, 11, 12 (SettingsSlot) and 13.
- B3s.md (`selection.convertToText`, the selection model), B5.md (B10 seams), B9.md (`registerLibrarySearchProvider`,
  the library search bar, routes), B12.md (keymap, J12), B14.md (`nen-models`, navigateFallbackDenylist), B2.md and
  B2's code (topics, snapshots, lib accessors), B1b.md (hit-testing, overlays for highlights).
- Design: 07-search (all), 11-settings (the HWR card), 04-selection-objects (Convert to Text), components, ia.md
  section 8; mockups/library.html and settings.html.

=== Shared seam: PDF text (coordinator baseline; I rule after both drafts) ===

- B7 alone writes and B10 alone reads the IDB `derived` entries keyed `['pdfText', blobHash, String(pageIndex)]`
  (ADR-0003 section 5 key shape `[kind, id, contentKey]`; ADR-0005 section 2). No existing topic fits.
- B7.md proposes the value type (text items with page-space boxes, enough for B10's normalisation and highlights)
  and a "ready" signal that tells B10 a page's text was written or rebuilt, without B10 importing B7.
- B10.md states what it needs from that value and signal, and tests with a fixture writer until B7 merges.
- Mark both sides "(coordinator: confirm)".

Write only docs/task-specs/B7.md and docs/task-specs/B10.md. One report with worker_done covering both, as the common
brief says (under 80 lines in total).

==== COMMON BRIEF ====
