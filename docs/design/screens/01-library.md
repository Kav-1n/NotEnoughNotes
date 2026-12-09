# Screen 01 — Library, Folders, Trash & New Notebook

*Routes: `#/` (optional `?folder=<id>`), `#/tag/<id>`, `#/view/<id>` (Smart View, B9b R1), `#/starred`, `#/recent`, `#/trash`*  
*Presentation: Full-screen Library Shell with flush full-height `Sidebar` (pinned at `≥ 1024 pt`, overlay drawer at `< 1024 pt`), crisp `10px` notebook cards, plus opaque `New` popover menu and centered/bottom `New Notebook` sheet*  
*PRD IDs: `LIB-1`, `LIB-2`, `LIB-3`, `LIB-4`, `LIB-5` (P1), `IMG-1`, `PDF-1`, `SYNC-3`*  
*Mockup: [`../mockups/library.html`](../mockups/library.html)*

---

## 1. Purpose & Brand Presence

The Library is the calm home for all notebooks, nested folders, `#tags`, Starred items, Recent items, and 30-day Trash. It carries the signature **NotEnoughNotes** ("Made by Kav1n") wordmark lockup on the Library root at **every** width (`PRD §8`, D2f R4)—top of the pinned inset sidebar at `expanded`/`wide` (`≥ 1024 pt`), in the Library header at `regular`/`medium`, and as a compact **2-line lockup above the title row** at `compact` (`320–506 pt`) that collapses smoothly on scroll (and also appears at the top of the sidebar drawer). When signed in, the Library header shows the Google Drive sync indicator at every width (icon-only `44×44` at `compact`).

---

## 2. Layout & Measurements per Width Class

| Width Class | Sidebar | Main Header & Safe Insets | Folder Tiles | Notebook Grid / List |
|---|---|---|---|---|
| **wide** (`1366+`) | Flush full-height pinned opaque sidebar (`width: 288 pt`, `100dvh`, `1px` `--border-subtle` inline-end hairline divider, `2px` in high contrast; nav keeps top clearance for `72×44 pt` window controls) | `padding: 20 pt 24 pt 0 312 pt` | Horizontal wrap (`minmax(200px, 1fr)`) | 4–5 columns (`minmax(196px, 1fr)`, `gap: 16 pt`, `10px` cards) |
| **expanded** (`1024–1365`) | Flush full-height pinned opaque sidebar (`width: 268 pt`, `100dvh`, `1px` `--border-subtle` inline-end hairline divider; collapsible via `⌘\`; becomes overlay drawer at `≥ 150%` text size) | `padding: 20 pt 24 pt 0 292 pt` | Horizontal wrap (`minmax(190px, 1fr)`) | 3–4 columns (`minmax(192px, 1fr)`, `gap: 16 pt`, `10px` cards) |
| **regular** (`744–1023`) | Collapsed behind `panel-left` (`44×44`, `left: 80 pt, top: 20 pt`); opens as `304 pt` floating overlay drawer over `bg.scrim` | `padding: 20 pt 20 pt 0 80 pt` (clears `72×44` window controls) + lockup + sync chip | 2–3 columns | 3 columns (`minmax(184px, 1fr)`, `gap: 16 pt`) |
| **medium** (`507–743`) | Overlay drawer (`304 pt`) | `padding: 20 pt 20 pt 0 80 pt` + lockup + sync icon; search expands on tap | 2 columns | 2–3 columns (`minmax(168px, 1fr)`, `gap: 14 pt`) |
| **compact** (`320–506`) | Overlay drawer (`min(296px, 100vw - 40px)`) + `‹ All notebooks` back pill inside subfolders/views | `padding: 48 pt 20 pt 0 20 pt`: 2-line root lockup (collapses on scroll) above `[sidebar toggle] [title, truncating] [sync icon] [… (Sort, View, Select, Gestures & shortcuts)] [New]` | Stacked full-width pills | 2 columns (`minmax(136px, 1fr)`, `gap: 12 pt`) or List |

---

## 3. Sidebar Anatomy (`Sidebar`, `components.md §4.1`)

1. **Brand Lockup (`40×40` mark + `"NotEnoughNotes"` + `"Made by Kav1n"`):** Rendered cleanly at top of pinned sidebar with `≥ 16 pt` clearspace.
2. **Global Search Entry (`SearchField`):** Tapping or pressing `⌘F` activates Global Search (`07-search.md`).
3. **Smart Views (`nav` list, every row `min-height: 44 pt`):**
   - **All notebooks** (`notebook`, total count)
   - **Starred** (`star`, count)
   - **Recent** (`clock`)
   - **Trash** (`trash`, count badge when non-empty)
   - *(P1 Smart Views `LIB-5`: custom saved tag/date views list beneath Smart Views; each row opens `#/view/<id>`, B9b)*
4. **Nested Folders Tree (`role="tree"`, `LIB-1`):**
   - Each row uses `role="treeitem"` with `aria-expanded`, `aria-level`, and `aria-selected` (or renders as a plain list of buttons). Header row lives outside `role="tree"` so `tree` contains only valid `treeitem` children (WCAG / axe R5).
   - Supports unlimited nesting depth (indented `16 pt` per level with disclosure chevrons using `margin-inline-start`).
   - Circular moves are rejected with an inline toast (*"A folder can't be moved inside itself"*).
5. **Native `#Tags` Section (`LIB-3`):** Scrollable wrap of `TagChip` filters (`#calculus`, `#exam-prep`, `#biology`, `#meetings`). Selecting a tag navigates to `#/tag/<id>`.
6. **Pinned Footer:**
   - Interactive **`SyncStatusIndicator`** following ADR-0004 §14 (`Synced` / `Syncing…` / `Offline · {count} changes saved on this iPad` / `Reconnect Google Drive` / `Sync needs attention`; when `off`, the top-bar chip is omitted, the sidebar footer renders the **`Turn on sync`** (`sync.turnOn`) row, and Settings → Sync shows `"Sync is off"` (`sync.off`) + **`Turn on sync`**). Accessible name begins with visible text (e.g. `"Synced, sync details"`).
   - **`Settings`** button (`settings`, `44×44 pt`) navigating to `#/settings/general`.

---

## 4. Main Content Area, Cards, Controls & Actions (`LIB-2`, `LIB-3`, `LIB-4`)

### 4.1 Header Controls
- **Title / Breadcrumbs:** Displays current view title (`title1`: *"All notebooks"*) or clickable breadcrumb path (`All notebooks › Fall 2026 › Seminar Readings`) when inside nested folders. At `compact`, the title truncates gracefully between the sidebar toggle and overflow button so users always know which folder they are in.
- **Action Cluster (all `≥ 44×44 pt`):**
  - **Sync Indicator (when signed in):** Text chip at `regular+` when sidebar is collapsed, `44×44` icon-only button at `compact`/`medium`.
  - **Sort Menu (`arrow-up-down`):** *Last edited* (default), *Date created*, *Title (A–Z)*, plus ascending/descending toggle.
  - **View Toggle (`layout-grid` / `list`):** Switches cleanly between editorial **Grid View** and scannable **List View** (shows cover thumb, title, folder pill, tags, page count, last edited date, per-notebook badge if any, sync icon, and `ellipsis` menu).
  - **Select (`check-check`):** Enters **Multi-Select Mode** (empty selection shows *"Select notebooks to move, tag, duplicate, or delete"* with disabled batch actions; selecting ≥ 1 enables `Move to folder…`, `Edit tags`, `Duplicate`, `Export .nen`, and `Move to Trash`).
  - **Library Overflow (`…`, at `compact` and as secondary Help menu):** Houses **Sort**, **Grid / List view**, **Select**, and **Help → Gestures & shortcuts** (`D3 14`).
  - **`+ New` Primary CTA (`accent.solid` pill):** Opens the **New Menu** popover:
    1. **New notebook** (`notebook-pen`) → opens New-Notebook Sheet
    2. **Quick note** (`sparkles`, `P1`, `⌘N`) → opens instant blank dated notebook
    3. **New folder** (`folder-plus`)
    4. **Import PDF** (`file-text`, `PDF-1`)
    5. **Import images** (`image-plus`, `IMG-1`)
    6. **Import `.nen` notebook** (`file-archive`, `ADR-0003 §10`)

### 4.2 Folder Tiles (`FolderTile`), Notebook Cards (`NotebookCard`) & Per-Notebook Badges (`R2c`, `R2h`)
- **Folder Tiles Row:** Appears above notebooks whenever the current folder has child folders (`min-height: 60 pt`, tinted folder badge, name, item count, trailing chevron with `margin-inline-start`). Supports drag-and-drop drop-target outline (`2px dashed border.accent` + `bg.selected`). Deleting a folder opens a confirmation dialog (`Move "{folder}" and its {count} notebooks to Trash?` / `Move "{folder}" and its 1 notebook to Trash?` / `Move "{folder}" to Trash?` with button **`Move to Trash`**).
- **Notebook Cards (`3:4` concentric preview):**
  - Renders miniature live page 1 or custom colored cover with subtle spine crease (`radius.sm` inside `radius.lg` card with `8 pt` padding). All icons use the standardized `iconography.md` stroke weight (`1.75` at 20px, `2.0` at 16px).
  - **Per-Notebook Status Badges (`icon + text`, full opacity `1.0`, never color alone — `R2c`):**
    1. **Read-only newer schema** (`lock` + `"Update to edit"` in `status.info`): per-notebook banner `"Update NotEnoughNotes to edit this notebook"` (`state.readOnlyBanner`); library-level read-only banner `"Update NotEnoughNotes to edit your library"` (`library.readOnlyLibrary`).
    2. **Newer sync format** (`refresh-cw` + `"Update to sync"` in `status.warning`): tooltip/row `"Update NotEnoughNotes to sync this notebook"`.
    3. **Quarantined file** (`triangle-exclamation-point` + `"Sync issue"` in `status.danger`): popover displays `Part of "{title}" couldn't sync cleanly` and `Nothing on this iPad was lost. NotEnoughNotes will retry automatically.` with **`Retry now`**.
    4. **Recovered item (`R2h`):** Library items named **`"Recovered {title}"`**, **`"Recovered notebook"`**, or **`"Recovered recording – {date}"`** display a one-time `Recovered` badge (`cloud-backup` + `"Recovered"`, `status.info`) and a single dismiss action **`Keep`** (plus `Move to folder…`).
  - Footer: `headline` title (max 2 lines), `footnote` metadata (`"8 pages · 12m ago"`), tag chips (up to 2 visible + `+N`), quiet sync icon, and an explicit **`44×44 pt` `ellipsis` Menu Button** (Rename dialog, Star/Unstar, Edit tags popover, Move to folder…, Duplicate, Export PDF / `.nen`, Move to Trash).

### 4.3 Empty Folder, First-Run Empty Library & Trash Views (`LIB-4`, `R2j`, `R2k`, `D3 33`)
- **First-Run Empty Library (`R2j`):** Centered `EmptyState` (`notebook-pen`, *"Start your first notebook"*, primary **`New notebook`** CTA, and secondary **`Restore from Google Drive`** button entering existing `SYNC-2` sign-in for users who already have notes in Google Drive).
- **Empty Folder:** Centered `EmptyState` (`folder-open` squircle, *"This folder is empty"*, *"Start a fresh notebook or import a PDF to begin writing."*, primary **`New notebook`** CTA + secondary **`Import PDF`**).
- **Trash View (`#/trash`):**
  - Calm notice bar at top: *"Items in Trash stay recoverable here for 30 days. Deleting now moves their Google Drive files to Google Drive's trash for 30 more days."* paired with **`Empty Trash`** (`nen-btn-danger`, opens destructive `Dialog` with initial focus on `Cancel`).
  - Each trashed card displays a full-opacity tabular countdown pill (`"28 days left"` in `status.warning` or `"3 days left"` in `status.danger` at ≤ 3 days — never dimmed by card opacity!) and explicit 1-tap **`Restore`** and **`Delete now`** buttons (`44×44 pt`, showing visible text **`"Delete now"`** at `≥ 744 pt`, `D3 33`).
  - **Single-Item Delete Now Confirmation (`R2k`, ADR-0004 §10):** `Dialog` (`role="alertdialog"`, initial focus on `Cancel`): *"Delete \"{title}\" permanently?"* / *"This removes it from this iPad and moves its Google Drive files to Google Drive's trash for 30 more days."* (`Delete now` / `Cancel`).
  - **Restore Toast (`R2k`, `R11`):** Shows *"Restored to {folder}"* when its original folder exists, or *"Restored to Library because its folder was deleted"* when its folder is gone.
  - **Moved to Trash on Another Device (`R2d`):** One-time toast *"{title} was moved to Trash on another device"* with **`Restore`** (`≥ 8 s`, pauses on hover/focus; permanent path: Trash).

### 4.4 Smart Views Sidebar Section & Sheet (`LIB-5`, `B9b`)
- **Sidebar Section (`SmartViewsSidebarSection`):** Appears beneath built-in Smart Views with a `New view` (`plus`) button and saved view rows (`44+ pt`, single-line truncating label + tabular match count + `ellipsis` menu for Edit / Delete; active row uses `accent.subtle` + `text.accentStrong`, navigating to `#/view/<id>`).
- **Create / Edit Sheet (`SmartViewSheet`):** Centered/bottom `Sheet` containing View name input, `#Tag` multi-select chips, Folder filter, Date range segmented control + custom date inputs (`--border-control` boundary, global `--focus-ring` + `--focus-halo` focus ring), and a live-count footer (`Cancel` / `Save`). Active Smart View headers render a summary `.filterBar` of `--radius-full` `.filterPill` chips with `Edit` / `Delete` actions.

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
- **Skip Link & Landmarks (`R5`):** Focus-visible `"Skip to notebooks"` link jumps straight to `<main>`; every view (grid, empty, search, trash) exposes exactly one `<h1>` and one `<main>`.
- **ARIA Widgets (`R5`):** Sidebar folder tree implements WAI-ARIA `role="tree"` / `role="treeitem"` with `aria-expanded`, `aria-level`, and `aria-selected` (header outside the tree); paper and template selectors in New Notebook use `role="radiogroup"` / `role="radio"` with `aria-checked`.
- **200% Text Scaling (`R13`):** All type in `rem`; at `≥ 150%` text size the sidebar switches to an overlay drawer, the lockup wraps cleanly to two lines, and folder chevrons use `margin-inline-start`.
- **Single-Pointer Parity:** Drag-and-drop notebooks into folders always has 1-tap parity via **`ellipsis` → Move to folder…** (WCAG SC 2.5.7).
- **Small Library States (`R2n`):** Rename dialog (`min-height: 44px` input + Save/Cancel), Delete-folder confirm dialog, empty multi-select state, and inline Tag editor popover.
