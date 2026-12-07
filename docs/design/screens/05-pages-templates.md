# Screen 05 — Pages, Page Navigator & Paper Templates

*Presentation: Bottom-corner `PageIndicatorPill`, slide-over `PageNavigator` drawer (`320 pt`) / full-screen Grid Page Manager sheet, and Paper & Template Picker sheet*  
*PRD IDs: `PAGE-1`, `PAGE-2`, `PAGE-3`, `PAGE-4` (P1), `PAGE-5` (P1), `PAGE-6` (P1), `PDF-3` (P1)*  
*Mockup: [`../mockups/pages.html`](../mockups/pages.html)*

---

## 1. Scrolling Page Indicator & End-of-Column Add Page (`PAGE-1`)

- **Floating Page Indicator Pill (`PageIndicatorPill`, `components.md §D2.3`, D2f R3/R6/R12):**
  - Docks in the **non-writing bottom corner**: **`bottom: 24 pt, left: 20 pt`** for right-handed writers (default) and **`bottom: 24 pt, right: 20 pt`** for left-handed writers (`P1`).
  - Height `44 pt`, `min-width: 84 pt` (`compact`) / `116 pt` (`regular+`), Lavender Glass pill showing `panel-right` icon + tabular page position (`"<bdi>3</bdi> of <bdi>8</bdi>"`), expanding briefly to `"<bdi>3</bdi> of <bdi>8</bdi> · 140%"` whenever zoom ≠ Fit-Width. Accessible name begins with visible text: **`"3 of 8, page navigator"`** (WCAG 2.5.3).
  - Single tap opens `PageNavigator` (which also houses the **Zoom stepper** `−` / `100%` / `+` / `Fit`). At `regular` (`744–1023 pt`), a `44×44 pt` **Add page** button sits directly beside the pill for 1-tap page creation (`R3`). Hidden in Focus Mode; protected by palm guard (`data-pen-active`).
- **Add Page End Card:**
  - Directly below the last page in the vertical column (separated by the standard `24 pt` vertical gap, `ADR-0002 §5`, followed by `≥ 35%` viewport overscroll space), renders a calm dashed ghost card (`height: 88 pt`, matching page width, `border: 1.5px dashed border.control`, `radius.lg`) with `+ Add Page` (`44×44` primary button) and a secondary `Choose template…` button.
  - Users can also add a page from any scroll position via the Top-Right `file-plus` button (or More → Add Page).

---

## 2. Page Navigator Drawer & Full-Screen Page Manager (`PAGE-2`, `PAGE-6`, `PDF-3`)

### 2.1 Slide-Over Drawer (`regular` / `expanded` / `wide`) vs. Sheet (`compact` / `medium`)
- **At `≥ 744 pt`:** Floats on the trailing edge (`right: 20 pt`, `top: 84 pt`, `bottom: 24 pt`, `width: 320 pt`; mirrors to left edge in Left-Handed mode) in Lavender Glass (`radius.xl`, `shadow.lg`). Does not push the canvas; tapping paper closes it.
- **At `< 744 pt`:** Presents as a `92%` height `Sheet` (`radius.xl`, `20 pt` horizontal inset on medium, full width on compact with `20 pt` safe button padding).
- **Expand to Full Grid Manager:** Tapping `layout-grid` in the drawer header expands it into a centered full-width Grid Sheet (`4–6` thumbnail columns at `expanded`/`wide`, `3` at `regular`, `2` at `compact`) for rapid multi-page reorganization.

### 2.2 Drawer Anatomy
1. **Header (`min-height: 56 pt`):** `Page navigator` title (`headline`), **Grid Manager** expand button (`layout-grid`, `44×44`), **Close** button (`x`, `44×44`).
2. **Zoom Stepper Strip (`R3`, `D3 15`):** Compact `−` / `100%` / `+` / `Fit` control directly inside the Page Navigator popover/drawer (in addition to More) so single-pointer zoom is always 1 tap from the page pill.
3. **Segmented Tab Switcher (`SegmentedControl`):**
   - **Pages (`8`)** — Async-rendered `PageThumbnail` cards (`2` columns in drawer, `4–6` in Grid Manager) showing authentic paper tint, procedural template lines, miniature vector ink/PDF content, page number pill, active `2.5 px border.accent` frame (`aria-current="page"`), optional `bookmark-check` corner badge (`PAGE-6`, P1), and an explicit `44×44 pt` **`ellipsis` Page Menu button** on every thumbnail.
   - **Outlines (`PDF-3`, P1)** — Hierarchical PDF Table of Contents + typed Heading list (`H1`/`H2`) with collapse chevrons and page-number badges; 1-tap jumps cleanly and announces `"Jumped to page 12: Integration by Parts"`.
   - **Bookmarks (`PAGE-6`, P1)** — Filtered grid/list of bookmarked pages with editable labels and 1-tap jump.
3. **Per-Page Action Menu (`ContextMenu`, reachable via `ellipsis` button — never long-press only):**
   - **Insert page before** / **Insert page after** (inherits template, or opens template picker)
   - **Duplicate page**
   - **Move up** (`arrow-up`) / **Move down** (`arrow-down`) — explicit single-tap WCAG SC 2.5.7 parity for drag-to-reorder!
   - **Rotate 90°** (`rotate-cw`)
   - **Bookmark page** (`bookmark`, P1)
   - **Paper & template…**
   - **Move to another notebook…**
   - **Delete page** (`trash` in `status.danger`, undoable in one `HIST-1` step; disabled if notebook has only 1 page).
4. **Multi-Select Mode:** Tapping **Select** in the pinned bottom bar displays `44×44` checkboxes on thumbnails and swaps the bottom bar to batch actions: **Duplicate**, **Rotate**, **Export Selected**, **Delete**.
5. **Pinned Footer Bar (`min-height: 60 pt`):** **+ Add Page** (`accent.solid` primary button), **Select** toggle, and **Paper & Template** shortcut.

---

## 3. Paper & Template Picker Sheet (`PAGE-1`, `PAGE-3`, `PAGE-4`, `PAGE-5`)

Opened from More → *Paper & template*, Page Navigator footer, or New Notebook creation (`01-library.md`).

1. **Apply Scope (`SegmentedControl`, when editing an existing notebook):** **This page** · **All pages** · **New page default**.
2. **Decoupled Paper Surface (`5` D1 Papers — independent of UI chrome theme):**
   - Visual swatch cards (`min-height: 64 pt`, `44×44+` hit area, selected ring + `check` badge):
     1. **Crisp White** (`#FFFFFF`)
     2. **Warm Ivory** (`#FAF6EE`)
     3. **Lavender Mist** (`#F5F2FC`)
     4. **Night Slate** (`#222129`)
     5. **True Black OLED** (`#000000`)
   - Calm caption: *"Ink adapts automatically on dark paper without changing your saved strokes. Imported PDFs keep their printed colors."*
3. **Procedural Vector Templates (8 built-in, vector-sharp at 400% zoom):**
   - 4-column thumbnail grid (2-column at `compact`): **Blank**, **Lined**, **Grid**, **Dot**, **Cornell**, **Isometric**, **Music Staff**, **Planner**.
   - **Lined / Grid Spacing (`Stepper`):** Narrow (`28 pt`), College (`34 pt`, default), Wide (`42 pt`), plus Margin Line `Switch`.
   - **Custom Templates (`PAGE-4`, P1):** Secondary tab **Custom** showing saved Image/PDF templates + **`+ Import Image or PDF Page`** button (max 20 MB validation with inline error).
4. **Page Size & Margin:**
   - **Size pills:** `A4`, `Letter`, `A5`, `Square`, `16:9`, `Custom…` (reveals Width × Height inputs in `mm`/`in`/`pt` with positive validation).
   - **Orientation:** `Portrait` / `Landscape` segmented toggle.
   - **Expand Right Margin (+50%) (`PAGE-5`, P1):** `Switch` with explanation (*"Adds 50% blank annotation space to the right of this page or PDF slide"*).

---

## 4. Accessibility & Edge Cases
- Drag-and-drop thumbnail reordering announces `"Moved page 4 before page 2"` and has exact 1-tap `Move up` / `Move down` equivalents.
- Large notebooks (500-page PDFs) virtualise thumbnail grids and show subtle numbered paper placeholders while off-thread `thumbs` worker renders visible tiles (`ADR-0002 §3`), never blocking ink or scroll.
