# Third-Party Licences — NotEnoughNotes

Every runtime library, self-hosted font family, and icon set shipped by NotEnoughNotes uses a permissive open-source licence on the ADR-0007 §8 allowlist (`MIT`, `ISC`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `0BSD`, `CC0-1.0`, `Unlicense`, `BlueOak-1.0.0`, `OFL-1.1`, `Python-2.0`, `Zlib`), verified automatically in `npm run check:deps`.

Opt-in handwriting recognition model weights (`Xenova/trocr-small-handwritten`, MIT) and the ONNX Runtime Wasm files they run on are listed in §5 and pinned, with a SHA-256 per file, in `scripts/models.lock.json` (task B10). Vendored `perfect-freehand` (1.2.3, MIT) was adapted into `src/ink/freehand/` by task B1a (see §4).

---

## 1. Runtime npm Dependencies

| Package | Version | Licence | Source URL | Where Used |
|---|---|---|---|---|
| `react` | `19.3.1` | MIT | https://github.com/facebook/react | `src/main.tsx`, `src/app/`, `src/ui/`, `src/features/text/`, `src/features/*/ui/` |
| `react-dom` | `19.3.1` | MIT | https://github.com/facebook/react | `src/main.tsx`, `src/app/`, `src/ui/`, `src/features/text/`, `src/features/*/ui/` |
| `zustand` | `5.1.0` | MIT | https://github.com/pmndrs/zustand | `src/app/` (UI state stores) |
| `lucide-react` | `1.88.0` | ISC | https://github.com/lucide-icons/lucide | `src/ui/`, `src/app/`, `src/features/*/ui/` (named per-icon imports) |
| `yjs` | `13.6.33` | MIT | https://github.com/yjs/yjs | `src/model/`, `src/storage/`, `src/sync/`, `src/engine/`, `src/features/text/` |
| `idb` | `8.0.4` | ISC | https://github.com/jakearchibald/idb | `src/storage/` (IndexedDB wrapper) |
| `fractional-indexing` | `4.0.0` | CC0-1.0 | https://github.com/rocicorp/fractional-indexing | `src/model/` (page, folder, and item ordering) |
| `workbox-window` | `7.4.1` | MIT | https://github.com/GoogleChrome/workbox | `src/main.tsx` (service-worker lifecycle via `virtual:pwa-register`) |
| `rbush` | `4.0.1` | MIT | https://github.com/mourner/rbush | `src/engine/` (2D R-tree spatial index per page) |
| `@tiptap/core` | `3.35.1` | MIT | https://github.com/ueberdosis/tiptap | `src/features/text/` (imperative focused rich-text editor) |
| `@tiptap/pm` | `3.35.1` | MIT | https://github.com/ueberdosis/tiptap | `src/features/text/` (ProseMirror schema, state, view, and serializer) |
| `@tiptap/starter-kit` | `3.35.1` | MIT | https://github.com/ueberdosis/tiptap | `src/features/text/` (rich-text node/mark bundle, `undoRedo: false`) |
| `@tiptap/extension-list` | `3.35.1` | MIT | https://github.com/ueberdosis/tiptap | `src/features/text/` (bullet, ordered, and task/check lists) |
| `@tiptap/extension-text-style` | `3.35.1` | MIT | https://github.com/ueberdosis/tiptap | `src/features/text/` (text colour marks) |
| `@tiptap/extension-highlight` | `3.35.1` | MIT | https://github.com/ueberdosis/tiptap | `src/features/text/` (highlighter palette marks) |
| `@tiptap/extension-text-align` | `3.35.1` | MIT | https://github.com/ueberdosis/tiptap | `src/features/text/` (paragraph/heading text alignment) |
| `@tiptap/extensions` | `3.35.1` | MIT | https://github.com/ueberdosis/tiptap | `src/features/text/` (shared TipTap 3 extensions) |
| `@tiptap/y-tiptap` | `3.3.1` | MIT | https://github.com/ueberdosis/y-tiptap | `src/features/text/` (`ySyncPlugin` binding `Y.XmlFragment` to ProseMirror) |
| `y-protocols` | `1.0.7` | MIT | https://github.com/yjs/y-protocols | Peer dependency of `@tiptap/y-tiptap` |
| `katex` | `0.19.1` | MIT | https://github.com/KaTeX/KaTeX | `src/features/text/` (inline & block maths rendering, P1) |
| `pdfjs-dist` | `6.5.438` | Apache-2.0 | https://github.com/mozilla/pdf.js | `src/features/pdf/` and `/pdfjs/` precached cMaps, standard fonts, ICCs, and JBIG2/OpenJPEG/QCMS Wasm decoders |
| `@cantoo/pdf-lib` | `2.11.1` | MIT | https://github.com/cantoo-scribe/pdf-lib | `src/features/export/` & `export` worker (deterministic vector PDF export) |
| `@pdf-lib/fontkit` | `1.1.1` | MIT | https://github.com/Hopding/fontkit | `src/features/export/` & `export` worker (OpenType/WOFF font subsetting; transitive `pako` is `(MIT AND Zlib)`) |
| `fflate` | `0.8.3` | MIT | https://github.com/101arrowz/fflate | `src/features/export/` (`.nen` / `.nenbackup` zip archives, P1) |
| `minisearch` | `7.2.0` | MIT | https://github.com/lucaong/minisearch | `src/features/search/` & `search` worker (full-text search index) |
| `onnxruntime-web` | `1.31.1` | MIT | https://github.com/microsoft/onnxruntime | `src/features/recognition/` & `recognition` worker (opt-in Wasm TrOCR inference) |
| `@noble/hashes` | `2.5.0` | MIT | https://github.com/paulmillr/noble-hashes | `src/lib/` (streaming SHA-256 for blobs > 32 MB) |

---

## 2. Self-Hosted Fonts (`SIL Open Font License 1.1`)

| Package | Version | Licence | Upstream / Source URL | Where Used |
|---|---|---|---|---|
| `@fontsource-variable/inter` | `5.3.1` | OFL-1.1 | https://github.com/rsms/inter · https://github.com/fontsource/fontsource | `src/design/fonts.css` (`latin` & `latin-ext` variable normal + italic WOFF2 — primary UI chrome face (`typography.fontFamily.ui`) and `noteSans`) |
| `@fontsource-variable/plus-jakarta-sans` | `5.3.1` | OFL-1.1 | https://github.com/tokotype/PlusJakartaSans · https://github.com/fontsource/fontsource | `src/design/fonts.css` (`latin` & `latin-ext` variable normal WOFF2 for the *"NotEnoughNotes"* wordmark lockup) |
| `@fontsource-variable/newsreader` | `5.3.1` | OFL-1.1 | https://github.com/productiontype/Newsreader · https://github.com/fontsource/fontsource | `src/design/fonts.css` (`latin` & `latin-ext` optical-size variable normal + italic WOFF2 for `noteSerif`) |
| `@fontsource-variable/jetbrains-mono` | `5.3.1` | OFL-1.1 | https://github.com/JetBrains/JetBrainsMono · https://github.com/fontsource/fontsource | `src/design/fonts.css` (`latin` & `latin-ext` variable normal + italic WOFF2 for `noteMono` and keycaps) |
| `@fontsource/patrick-hand` | `5.3.1` | OFL-1.1 | https://github.com/google/fonts · https://github.com/fontsource/fontsource | `src/design/fonts.css` (`latin` & `latin-ext` 400 WOFF2 for `noteHandwriting`) and `src/features/export/` (PDF embedding) |
| `@fontsource/inter` | `5.3.1` | OFL-1.1 | https://github.com/rsms/inter · https://github.com/fontsource/fontsource | `src/features/export/` (static font subsets embedded in exported PDFs) |
| `@fontsource/newsreader` | `5.3.1` | OFL-1.1 | https://github.com/productiontype/Newsreader · https://github.com/fontsource/fontsource | `src/features/export/` (static font subsets embedded in exported PDFs) |
| `@fontsource/jetbrains-mono` | `5.3.1` | OFL-1.1 | https://github.com/JetBrains/JetBrainsMono · https://github.com/fontsource/fontsource | `src/features/export/` (static font subsets embedded in exported PDFs) |

---

## 3. Iconography & Brand Artwork

| Asset | Version | Licence | Source URL | Where Used |
|---|---|---|---|---|
| **Lucide Icons** (`lucide-react`) | `1.88.0` | ISC | https://lucide.dev/license | Standard 24×24 UI icons across toolbar, sidebar, sheets, and status pills |
| **NotEnoughNotes Custom Glyphs & Brand Masters** | `1.0.0` | Project-owned (MIT) | `docs/design/brand/` & `public/icons/` | App icons (`180`, `192`, `512`, `512-maskable`), header brand mark, and 7 shipped custom note-taking tool glyphs (2 withdrawn masters kept under `docs/design/brand/glyphs/withdrawn/` as design records) |

---

## 4. Vendored Source

Source code copied into this repository and modified. Each file keeps the upstream licence header, its provenance and a change list.

| Project | Version | Licence | Source URL | Where Used |
|---|---|---|---|---|
| `perfect-freehand` (Stephen Ruiz; Copyright (c) 2021 Stephen Ruiz Ltd) | `1.2.3` (gitHead `f56f097e0e211fffa1601b93883e4d9f9dccf122`) | MIT | https://github.com/steveruizok/perfect-freehand | `src/ink/freehand/outline.ts` (stroke outline geometry, adapted from `getStrokeOutlinePoints.ts`, `constants.ts` and `vec.ts`; not an npm dependency) |
| fdlibm `k_sin.c` / `k_cos.c` (Sun Microsystems; Copyright (C) 1993 by Sun Microsystems, Inc.), as kept in FreeBSD `lib/msun` | FreeBSD commit `0dd5a5603e7a33d976f8e6015620bbc79839c609` for both files (verified by the B1a reviewer through the GitHub commits API on 2026-12-07; the kernels are unchanged fdlibm 1993 code) | SunPro (fdlibm notice: "Permission to use, copy, modify, and distribute this software is freely granted, provided that this notice is preserved.") | https://github.com/freebsd/freebsd-src/blob/main/lib/msun/src/k_sin.c, https://github.com/freebsd/freebsd-src/blob/main/lib/msun/src/k_cos.c | `src/ink/detmath.ts` (deterministic sine and cosine; Sun's notice kept verbatim at the top). Changes: ported to TypeScript; the tail argument `y` is always 0, so its terms are dropped; Cody–Waite two-constant reduction by π/2 instead of `__ieee754_rem_pio2`; new quadrant dispatch (`detSin`, `detCos`) |

---

## 5. Opt-in Model Files (downloaded on request from our own origin, never bundled or precached)

None of these files is in git, in the JS bundles or in the service-worker precache. `npm run fetch:models` places them in `public/` from the pinned sources below (checking every SHA-256 against `scripts/models.lock.json`), and the app downloads them only after the user opts in (Settings → Handwriting recognition, or the search banner). Remove deletes them from the device.

| Asset | Version | Licence | Source URL | Where Used |
|---|---|---|---|---|
| **TrOCR-small-handwritten**, ONNX export `Xenova/trocr-small-handwritten` of Microsoft's `microsoft/trocr-small-handwritten` (Li et al., "TrOCR", arXiv:2109.10282; fine-tuned by Microsoft on the IAM Handwriting Database, of which we ship no data; see the note below the table) | Hugging Face revision `02bea33ca09a70e2e2d91140a7e6e1a729606a5b`: `onnx/encoder_model_quantized.onnx` (23,082,942 B), `onnx/decoder_model_merged_quantized.onnx` (40,527,613 B), `tokenizer.json`, `config.json`, `generation_config.json`, `preprocessor_config.json` | MIT | https://huggingface.co/Xenova/trocr-small-handwritten · https://huggingface.co/microsoft/trocr-small-handwritten · https://github.com/microsoft/unilm/tree/master/trocr | `src/features/recognition/` and the `recognition` worker (on-device English handwriting recognition for search and Convert to Text); served from `<base>models/trocr-small-handwritten/<revision>/` in parts of at most 20,000,000 B |
| **ONNX Runtime Web** Wasm binary and its glue module (`ort-wasm-simd-threaded.wasm`, 14,848,852 B; `ort-wasm-simd-threaded.mjs`, 24,738 B), copied from the installed `onnxruntime-web` package (see §1) | `1.31.1` | MIT | https://github.com/microsoft/onnxruntime | The `recognition` worker's inference runtime; served from `<base>ort/1.31.1/` and loaded only after opt-in |

**TrOCR and the IAM Handwriting Database.** Microsoft fine-tuned the TrOCR weights on the IAM Handwriting Database, whose terms allow research and non-commercial use (https://fki.tic.heia-fr.ch/databases/iam-handwriting-database). Whether those terms reach weights trained on it, which Microsoft and Xenova publish under MIT, is an open legal question **(unverified)**. We ship no IAM data. The owner decides before any public release, using Q1's PP-OCRv5 comparison (ADR-0005 §6).
