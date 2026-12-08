# Screen 07 — Global Search & In-Notebook Find

*Presentation: Global Search overlay inside Library (`#/`), In-Notebook floating Find Bar (`⌘F`) inside Editor (`#/n/<id>`)*  
*PRD IDs: `SRCH-1`, `SRCH-2`, `LIB-3`*  
*Mockups: [`../mockups/library.html?state=search`](../mockups/library.html?state=search), [`../mockups/editor.html?state=find`](../mockups/editor.html?state=find)*

---

> Amended 2026-12-08 (B10 R3, R7): folders are not indexed (notebooks are found by title and `#tags`); the model
> download is ≈ 76 MB, shown as `{size}` from the model manifest.

## 1. Global Library Search (`SRCH-1`, `SRCH-2`, `LIB-3`)

### 1.1 Entry & Behavior
- **Trigger:** Tapping the Library `SearchField` or pressing `⌘F` from any Library screen.
- **Performance & Scope:** Queries MiniSearch in the `search` worker (`≤ 150 ms`/keystroke across 10,000 pages) with prefix + fuzzy tolerance across:
  1. **Notebooks** (titles and `#tags`; folders are not indexed and stay browsable in the Library sidebar)
  2. **Typed Text & PDFs** (all typed text boxes and extracted PDF text)
  3. **Handwriting** (recognized ink lines when the opt-in ≈ 76 MB on-device English HWR model is installed)
- **Filter Strip:** Below the search input, interactive `TagChip` and source filter pills (**All**, **Titles**, **Typed & PDF**, **Handwriting**) refine hits in one tap.

### 1.2 Grouped Results & Jump-to-Hit
- Results group cleanly under uppercase overline headers (`Notebooks`, `Typed text & PDFs`, `Handwriting`), each showing a count badge.
- Every result row (`min-height: 64 pt`, `ListRow` card) shows:
  - Miniature `36×46 pt` page/cover preview
  - Notebook title + folder breadcrumb + exact page badge (`"Page 3"`)
  - Matched snippet with highlighted query term (`bg.selected` + `text.accent` bold, never color alone)
  - Source pill (`Typed`, `PDF`, `Handwriting`)
- Tapping any hit navigates directly to `#/n/<notebookId>?page=<pageId>` with the matched bounding box / stroke highlighted on canvas.
- **Opt-In HWR Banner (when model is not yet installed):** Under the *Handwriting* group (or bottom of results), displays a calm non-blocking card: *"Search your handwritten notes offline — download the {size} English model (runs 100% on-device)."* with a 1-tap **`Download ({size})`** button (`SRCH-2`) that streams progress without blocking browsing.
- **Clearing Search:** Tapping the `44×44` clear `×` button or `Escape` restores the prior folder/tag view immediately.

---

## 2. In-Notebook Find Bar (`⌘F`, `SRCH-1`)

### 2.1 Anatomy & Placement
- **Trigger:** Keyboard `⌘F` or Editor **More (`ellipsis`) → Find in notebook**.
- **Placement:** Compact floating Lavender Glass pill (`height: 52 pt`, `width: min(440px, calc(100vw - 40px))`, `radius.full`, `top: 82 pt, right: 20 pt` on `regular+`; `top: 104 pt`, centered at `compact`), clearing top chrome and `20 pt` edges.
- **Controls (all `≥ 44×44 pt`, including `<input min-height: 44px>`, `R10`):**
  1. Leading `search` icon + focused query `<input>` (`min-height: 44px`, Scribble enabled; bare single-letter shortcuts suspended while focused)
  2. Tabular hit readout (`"<bdi>1</bdi> of <bdi>2</bdi>"`, or `"0 matches"` in `text.secondary`)
  3. **Previous Hit** (`chevron-up`, `⇧⌘G`)
  4. **Next Hit** (`chevron-down`, `⌘G`)
  5. **Close** (`x`, `Escape`)
- **On-Page Hit Highlights:**
  - All matches on visible pages render translucent warm-yellow highlight rectangles (`var(--hl-yellow)` + `status.warning` border) over the exact matched typed text, PDF bounding box, or recognized handwriting strokes.
  - The **active hit** receives a crisp `2.2 px solid var(--accent-solid)` focus frame and scrolls smoothly into center view (`motion.spring.smooth`, instant jump under Reduced Motion).

---

## 3. Accessibility, Indexing & Edge Cases (`R2n`)
- **Search Indexing State (`R2n`):** While the search index builds after a large import or restore, display a calm inline row above results: `refresh-cw` + **`"Updating search index…"`** (polite status, never blocks partial results).
- **Handwriting Recognition Progress (`R2n`):** When the English handwriting model is installed and processing new pages while idle, show **`"Recognizing handwriting · {done} of {total} pages"`** in Settings → Handwriting recognition (and optionally as a quiet footer caption in Search).
- Search result count announces once after debounce (`aria-live="polite"`: *"5 matches found across 3 notebooks"*), never speaking on every single keystroke.
- Zero matches shows a calm `EmptyState` (`"No matches for 'Laplace'"` + `Clear filters`), and if handwriting recognition is not installed mentions that enabling on-device handwriting recognition can include handwritten matches.
