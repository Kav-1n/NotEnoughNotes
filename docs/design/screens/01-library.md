# Screen 01 — Library, Folders, Trash & New Notebook

*Routes: `#/` (optional `?folder=<id>`), `#/tag/<id>`, `#/starred`, `#/recent`, `#/trash`*  
*Presentation: Full-screen Library Shell with floating inset `Sidebar` (pinned at `≥ 1024 pt`, overlay drawer at `< 1024 pt`), plus `New` popover menu and centered/bottom `New Notebook` sheet*  
*PRD IDs: `LIB-1`, `LIB-2`, `LIB-3`, `LIB-4`, `LIB-5` (P1), `IMG-1`, `PDF-1`, `SYNC-3`*  
*Mockup: [`../mockups/library.html`](../mockups/library.html)*

---

## 1. Purpose & Brand Presence

The Library is the calm home for all notebooks, nested folders, `#tags`, Starred items, Recents, and 30-day Trash. It carries the signature **NotEnoughNotes** ("Made by Kav1n") wordmark lockup at root level (`PRD §8`)—top of the pinned inset sidebar at `expanded`/`wide` (`≥ 1024 pt`), or in the Library top header at `regular`/`medium` (collapsing to the `32×32 pt` brand mark below `180 pt` room at `compact`).

---

## 2. Layout & Measurements per Width Class

| Width Class | Sidebar | Main Header & Safe Insets | Folder Tiles | Notebook Grid / List |
|---|---|---|---|---|
| **wide** (`1366+`) | Pinned inset Lavender Glass (`width: 288 pt`, `left: 20 pt`, `top: 52 pt`, `bottom: 24 pt`, `radius.xl`) | `padding: 20 pt 24 pt 0 328 pt` | Horizontal wrap (`minmax(200px, 1fr)`) | 4–5 columns (`minmax(196px, 1fr)`, `gap: 16 pt`) |
| **expanded** (`1024–1365`) | Pinned inset Lavender Glass (`width: 268 pt`, `left: 20 pt`, `top: 52 pt`, `bottom: 24 pt`, `radius.xl`; collapsible via `⌘\` or toggle) | `padding: 20 pt 24 pt 0 308 pt` | Horizontal wrap (`minmax(190px, 1fr)`) | 3–4 columns (`minmax(192px, 1fr)`, `gap: 16 pt`) |
| **regular** (`744–1023`) | Collapsed behind `panel-left` (`44×44`, `left: 80 pt, top: 20 pt`); opens as `304 pt` floating overlay drawer over `bg.scrim` | `padding: 20 pt 20 pt 0 80 pt` (clears `72×44` window controls) | 2–3 columns | 3 columns (`minmax(184px, 1fr)`, `gap: 16 pt`) |
| **medium** (`507–743`) | Overlay drawer (`304 pt`) | `padding: 20 pt 20 pt 0 80 pt`; search expands on tap | 2 columns | 2–3 columns (`minmax(168px, 1fr)`, `gap: 14 pt`) |
| **compact** (`320–506`) | Overlay drawer (`min(296px, 100vw - 40px)`) + `‹ All Notes` back pill inside subfolders/views | `padding: 48 pt 20 pt 0 20 pt` (clears `72×44` vertically) | Stacked full-width pills | 2 columns (`minmax(136px, 1fr)`, `gap: 12 pt`) or List |

---

## 3. Sidebar Anatomy (`Sidebar`, `components.md §4.1`)

1. **Brand Lockup (`40×40` mark + `"NotEnoughNotes"` + `"Made by Kav1n"`):** Rendered cleanly at top of pinned sidebar with `≥ 16 pt` clearspace.
2. **Global Search Entry (`SearchField`):** Tapping or pressing `⌘F` activates Global Search (`07-search.md`).
3. **Smart Views (`nav` list, every row `min-height: 44 pt`):**
   - **All Notes** (`notebook`, total count)
   - **Starred** (`star`, count)
   - **Recents** (`clock`)
   - **Trash** (`trash`, count badge when non-empty)
   - *(P1 Smart Views `LIB-5`: custom saved tag/date views list beneath Smart Views)*
4. **Nested Folders Tree (`role="tree"`, `LIB-1`):**
   - Supports unlimited nesting depth (indented `16 pt` per level with `chevron-right`/`chevron-down` disclosure buttons; verified ≥ 5 levels in PRD).
   - Circular moves are rejected with an inline error toast (*"A folder can't be moved inside itself"*).
   - Header includes `+` `folder-plus` (`44×44`) quick-create button.
5. **Native `#Tags` Section (`LIB-3`):** Scrollable wrap of `TagChip` filters (`#calculus`, `#exam-prep`, `#biology`, `#meetings`, `#recipes`). Selecting a tag navigates to `#/tag/<id>`.
6. **Pinned Footer:**
   - Interactive **`SyncStatusIndicator`** (`Synced · 1m ago` / `Syncing…` / `Offline` / `Reconnect Drive` / `Sync paused`) opening the Sync Status Popover (`08-sync-storage.md`).
   - **`Settings`** button (`settings`, `44×44 pt`) navigating to `#/settings/general`.

---

## 4. Main Content Area, Cards, Controls & Actions (`LIB-2`, `LIB-3`, `LIB-4`)

### 4.1 Header Controls
- **Title / Breadcrumbs:** Displays current view title (`title1`: *"All Notes"*) or clickable breadcrumb path (`All Notes › Fall 2026 › Seminar Readings`) when inside nested folders.
- **Action Cluster (all `≥ 44×44 pt`):**
  - **Sort Menu (`arrow-up-down`):** *Last modified* (default), *Date created*, *Title (A–Z)*, plus ascending/descending toggle.
  - **View Toggle (`layout-grid` / `list`):** Switches cleanly between editorial **Grid View** and scannable **List View** (shows cover thumb, title, folder pill, tags, page count, modified date, sync icon, and `ellipsis` menu).
  - **Select (`check-check`):** Enters **Multi-Select Mode** (cards reveal `44×44` selection badges; floating bottom bar appears with `Move to folder…`, `Add #Tag`, `Duplicate`, `Export .nen`, and `Move to Trash`).
  - **`+ New` Primary CTA (`accent.solid` pill):** Opens the **New Menu** popover:
    1. **New Notebook** (`notebook-pen`) → opens New-Notebook Sheet
    2. **Quick Note** (`sparkles`, `P1`, `⌘N`) → opens instant blank dated note in ≤ 300 ms
    3. **New Folder** (`folder-plus`)
    4. **Import PDF** (`file-text`, `PDF-1`)
    5. **Import Images** (`image-plus`, `IMG-1`)
    6. **Import `.nen` Backup** (`file-archive`, `ADR-0003 §10`)

### 4.2 Folder Tiles (`FolderTile`) & Notebook Cards (`NotebookCard`)
- **Folder Tiles Row:** Appears above notebooks whenever the current folder has child folders (`min-height: 60 pt`, tinted folder badge, name, item count, trailing chevron). Supports drag-and-drop drop-target outline (`2px dashed border.accent` + `bg.selected`).
- **Notebook Cards (`3:4` concentric preview):**
  - Renders miniature live page 1 or custom colored cover with subtle spine crease (`radius.sm` inside `radius.lg` card with `8 pt` padding).
  - Optional top-right `star` badge when starred; optional `Recovered` badge (`status.infoBg`) if re-linked from orphan local doc (`ADR-0003 §10`).
  - Footer: `headline` title (max 2 lines), `footnote` metadata (`"8 pages · 12m ago"`), tag chips (up to 2 visible + `+N`), quiet sync icon, and an explicit **`44×44 pt` `ellipsis` Menu Button** (Rename, Star/Unstar, Edit Tags, Move to Folder…, Duplicate, Export PDF / `.nen`, Move to Trash — zero hidden long-press actions).

### 4.3 Empty Folder & Trash Views (`LIB-4`)
- **Empty Folder:** Centered `EmptyState` (`folder-open` squircle, *"This folder is empty"*, *"Start a fresh notebook or import a PDF to begin annotating."*, primary **`New Notebook`** CTA + secondary **`Import PDF`**).
- **Trash View (`#/trash`):**
  - Calm notice bar at top: *"Items in Trash are permanently deleted after 30 days."* paired with **`Empty Trash`** (`nen-btn-danger`, opens destructive `Dialog` with initial focus on `Cancel` and explains remote Drive files move to Drive Trash).
  - Each trashed card displays a tabular countdown pill (`"28 days left"`, switching to `status.dangerBg` at ≤ 3 days) and explicit 1-tap **`Restore`** and **`Delete`** buttons (`44×44 pt`).

---

## 5. New-Notebook Sheet (`LIB-2`, `PAGE-1`, `PAGE-3`)

Presented as a centered `Sheet` (`width: 620 pt`) at `regular+` and a large bottom sheet at `compact`/`medium`:
1. **Live Cover & Page Preview** (left column on `regular+`, compact top strip on `compact`): updates live as cover color, paper tint, and template change.
2. **Title Input (`TextField`):** Focused automatically; Scribble enabled (`"Organic Chemistry Notes"`).
3. **Cover Style / Swatch Row:** 6 serene cover palettes (Lavender, Obsidian, Deep Teal, Warm Ivory, Forest, Crimson) or *"Show Page 1 Preview"*.
4. **Paper Surface (5 decoupled D1 papers):** Crisp White, Warm Ivory, Lavender Mist, Night Slate, True Black OLED.
5. **Procedural Template (8 options):** Lined (default), Grid, Dot, Blank, Cornell, Isometric, Music Staff, Planner.
6. **Page Size & Folder:** `A4` / `Letter` / `A5` / `Square` / `16:9` / `Custom…` + destination folder picker (defaults to current folder).
7. **Footer:** `Cancel` + primary **`Create Notebook`** CTA (`accent.solid`).

---

## 6. Accessibility & Edge Cases
- Sidebar folder tree implements WAI-ARIA `role="tree"` / `role="treeitem"` with Left/Right expand/collapse.
- Drag-and-drop notebooks into folders always has 1-tap parity via **`ellipsis` → Move to folder…** (WCAG SC 2.5.7).
- First-run device with zero local notebooks and no Welcome yet shows a quiet **"Restore from Google Drive"** link (`ADR-0003 §5`) below the primary New Notebook CTA.
