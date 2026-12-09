# `src/features/`

- **Purpose:** Self-contained product feature modules registered into the engine by `src/app/` (ADR-0002 §1, §2, §9).
- **May import (`src/`):** `engine`, `model`, `storage`, `ink`, `ui`, `design`, `platform`, `lib` (`lib/pure`), and **another feature only through its `index.ts`**. React and `.tsx` files are allowed in `features/text/**` and `features/*/ui/**` only.
- **Public entries:**
  - `features/<name>/index.ts` — the full feature API (editor-side install, engine extensions, registries).
  - `features/<name>/boot.ts` — optional lightweight library-side boot entry (importable **only** from `src/app/**`, never from another feature or a worker, and never deeper `boot/<x>` paths). Holds small startup wiring (e.g. `blobPins`, data-only library catalogues, lazy cover providers) without pulling editor-only code into the initial bundle.
  - `features/<name>/worker.ts` — pure worker entry importable from `src/workers/**`.
- **Feature folders & allowed npm packages (created by their owning tasks):**
  - `features/templates/` — Procedural paper templates and page sizes (Owner: B4; npm: none beyond React/Lucide in `ui/`).
  - `features/text/` — Typed rich text boxes (TipTap 3 + Yjs) and static renderer, KaTeX in P1 (Owner: B5; npm: `@tiptap/*` including `@tiptap/pm/*` — never direct `prosemirror-*` — `katex`, `yjs`, React/Lucide).
  - `features/images/` — Image ingest (header reader, metadata strip, normalise), bitmap cache with missing-blob states, the `image` item kind, crop mode and the `image.*` actions (Owner: B6; React/Lucide only in `ui/`; editor-only, installed by `installEditor`).
  - `features/pdf/` — PDF import, rasterisation, text extraction, links/outline (Owner: B7; npm: `pdfjs-dist`, React/Lucide in `ui/`).
  - `features/export/` — Vector PDF export and `.nenbackup` archives (Owner: B7; npm: `@cantoo/pdf-lib`, `@pdf-lib/fontkit`, `fflate`, static `@fontsource/*` font `?url` imports, React/Lucide in `ui/`).
  - `features/audio/` — Lecture audio recording, crash-safe `1 s` `recChunks` persistence, boot recovery, multi-segment player, ink-timed replay & stroke-tap seek (Owner: B8; npm: React/Lucide in `ui/`).
  - `features/search/` — MiniSearch index in the `search` worker over notebook titles, `#tags`, typed text, PDF text and recognised handwriting, per-notebook IDB `search` records written by the `'nen-index'` Web Lock holder, Library results, the in-note Find bar and its highlights; `boot.ts` holds the client factory and the lazy results binding (Owner: B10; npm: `minisearch` in the worker and its in-process fallback only, React/Lucide in `ui/`).
  - `features/recognition/` — Opt-in on-device TrOCR handwriting recognition in the `recognition` worker (model and ORT files from our own origin, SHA-verified into `nen-models`), idle line recognition into `derived` `hwr`, Convert to Text and the Settings card; `boot.ts` holds the client factory and the lazy card binding (Owner: B10; npm: `onnxruntime-web` in the worker only, React/Lucide in `ui/`).
