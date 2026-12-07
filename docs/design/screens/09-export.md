# Screen 09 — Export & Share Sheet

*Presentation: Centered `Sheet` (`width: 560 pt`) at `regular+`; bottom `Sheet` at `compact`/`medium`*  
*PRD IDs: `PDF-2`, `SYNC-3`, `SYNC-5` (P1)*  
*Mockup: [`../mockups/export.html`](../mockups/export.html)*

---

## 1. Purpose & Two-Step Share Flow (`PDF-2`)

Because iPadOS Safari requires a **fresh user gesture** to invoke `navigator.share({ files })` after asynchronous PDF generation completes (`PRD §5.8 PDF-2`), Export uses a clean, honest two-step flow:
- **Step 1 (Configure & Prepare):** Choose format, appearance, page range, and tap **`Prepare Export`** (determinate page progress bar updates smoothly from the `export` worker).
- **Step 2 (Ready to Share or Save):** Reveals the crisp ready card with file size (`"MATH 204.pdf · 1.4 MB · Vector ink"`) and two explicit `44×44+` buttons: primary **`Share…`** (`navigator.share` where supported) and secondary **`Save to Files`** (direct local download), plus optional **`Save copy to Google Drive Exports`** when connected.

---

## 2. Sheet Anatomy & Controls

1. **Header:** Title *"Export & Share"* + subtitle *"MATH 204 — Lecture 14 (8 pages)"* + `44×44` Close (`x`) button.
2. **Format (`SegmentedControl`):**
   - **Vector PDF** (`file-text`) — sharp vector ink paths, selectable embedded-font typed text, crisp at 800% zoom, zero watermarks.
   - **NotEnoughNotes notebook (`.nen`)** (`file-archive`) — lossless portable archive of a single notebook preserving raw strokes, recordings, and metadata for re-import (`ADR-0003 §10`; `"backup"` is reserved for full-library `.nenbackup` archives, `R13`).
3. **PDF Appearance (shown when Vector PDF selected):**
   - Two tactile radio cards (`min-height: 64 pt`, selected ring + checkmark):
     - **As shown (WYSIWYG)** *(default)* — exports exact page paper color (including Night Slate / Warm Ivory), adapted ink, and expanded margins.
     - **Print-friendly** — converts pages to crisp white paper, light-paper ink colors, and light template lines to save printer ink (`PDF-2`).
   - **Include paper lines (`P1`):** `Switch` (default On; off exports clean ink/text/PDF on blank paper).
4. **Page Range (`SegmentedControl` + conditional range input):**
   - **All pages (`8`)** · **Current page (`3`)** · **Custom range** (reveals `TextField`, e.g., `1–3, 5`, with live validation *"4 pages selected"*).
5. **Ready / Progress Strip:**
   - Shows calm guarantee caption: *"Vector ink · Selectable text · No watermark"*.
   - Once prepared, displays green `circle-check` ready pill with size estimate (`"1.4 MB · 8 pages ready"`), **`Share…`** (`accent.solid` primary CTA), and **`Save to Files`** (`nen-btn-secondary`).

---

## 3. Accessibility & Edge Cases
- **Password-Protected Source PDFs (`PDF-2`):** Shows quiet info note: *"Encrypted source PDF pages export at 300 dpi if decryption isn't permitted by the file."*
- **Expanded Right Margin (`PAGE-5`):** Retains the full `1.5×` page width automatically so margin annotations never clip.
- **Cancel Mid-Export:** Cancelling terminates the worker task cleanly and restores Step 1 without losing selections.
