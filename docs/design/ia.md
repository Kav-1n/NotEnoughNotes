# NotEnoughNotes — Information Architecture, States, Accessibility, Motion & Copy

*Version 1.1.0 (D2f) · 2026-12-06 · Target: iPadOS 27.2 first (continuous 320 pt–1366+ pt) · Brand: **NotEnoughNotes** ("Made by Kav1n")*  
*Built strictly on [`tokens.json`](./tokens.json), [`components.md`](./components.md), [`iconography.md`](./iconography.md), [`docs/PRD.md`](../PRD.md), [`ADR-0002`](../adr/0002-app-architecture-and-ink-engine.md), [`ADR-0003`](../adr/0003-document-model-storage-history.md), [`ADR-0004`](../adr/0004-drive-sync-and-auth.md), and [`ADR-0006`](../adr/0006-input-gestures-platform-bridge.md).*

---

## 1. Sitemap & Navigation Architecture

NotEnoughNotes has a shallow, two-level primary hierarchy (**Library ↔ Notebook Editor**) plus **Settings** and lightweight floating overlays. Every screen provides an explicit in-app way back because an installed iPad Home Screen web app (`display: "standalone"`) has no Safari browser back button.

```mermaid
flowchart TD
  Splash["Cold-Boot Splash (APP-1)"] --> BootCheck{"First run or returning?"}
  BootCheck -->|"First run (empty device)"| Welcome["Welcome Notebook (#/n/WELCOME_NOTEBOOK_ID, ONB-1)"]
  BootCheck -->|"Returning user"| LibRoot["Library: All notebooks (#/, LIB-1..3)"]
  Welcome -->|"Skip & Start Writing / Back"| LibRoot

  subgraph LibraryShell["Library Shell (Pinned or Overlay Sidebar)"]
    LibRoot --> FolderView["Folder View (#/?folder=id, LIB-1)"]
    LibRoot --> TagView["Tag Filter (#/tag/id, LIB-3)"]
    LibRoot --> Starred["Starred (#/starred, LIB-3)"]
    LibRoot --> Recent["Recent (#/recent, LIB-3)"]
    LibRoot --> Trash["Trash · 30-Day Recovery (#/trash, LIB-4)"]
    LibRoot --> SmartView["Smart View (#/view/id, LIB-5)"]
    LibRoot --> GlobalSearch["Global Search Overlay (SRCH-1)"]
    LibRoot --> NewSheet["New Notebook / Import Sheet (LIB-2, PDF-1, IMG-1)"]
    LibRoot --> SyncConnect["Google Drive Connect Sheet (SYNC-2)"]
    LibRoot --> SyncPopover["Sync Status Popover & Reconnect (SYNC-3)"]
  end

  LibRoot -->|"Open Notebook"| Editor["Notebook Editor (#/n/notebookId?page=pageId)"]
  FolderView --> Editor
  TagView --> Editor
  Starred --> Editor
  Recent --> Editor
  SmartView --> Editor
  GlobalSearch -->|"Jump to hit"| Editor
  NewSheet -->|"Create / Import"| Editor

  subgraph EditorSurfaces["Editor Surfaces (Floating Chrome Over Paper)"]
    Editor --> ToolPop["Tool Options Popover / Sheet (INK-1..5, SEL-1, SHP-2, TXT-1)"]
    Editor --> Radial["Radial Quick Palette (TOOL-3, GEST-5)"]
    Editor --> Selection["Lasso / Image / Text Selection Bars (SEL-1..3, TXT-1, IMG-2)"]
    Editor --> PageNav["Page Navigator & Page Manager (PAGE-2, PAGE-6, PDF-3)"]
    Editor --> PaperSheet["Paper & Template Picker Sheet (PAGE-1, PAGE-3..5)"]
    Editor --> AudioBar["Audio Recording Pill & Playback Bar (AUD-1..2)"]
    Editor --> FindBar["In-Notebook Find Bar (⌘F, SRCH-1)"]
    Editor --> ExportSheet["Export & Share Sheet (PDF-2, SYNC-3)"]
    Editor --> FocusMode["Focus Mode · 44x44 Exit Puck (TOOL-2)"]
    Editor --> ShortcutSheet["Gestures & Shortcuts (⌘/, GEST-4)"]
  end

  LibRoot -->|"Sidebar Footer / Overflow"| Settings["Settings (#/settings/section, SET-1..2, GEST-3)"]
  Editor -->|"More Menu"| Settings
  Settings -->|"Done / Back"| LibRoot
  Settings -->|"Reopen Welcome"| Welcome
```

### 1.1 Hash Routes & Presentation Rules (ADR-0002 §4)

> Amended 2026-12-07 (B9b R1): `#/view/<viewId>` (a saved Smart View) joins the library routes, with ADR-0002 §4.

No new top-level routes are invented beyond ADR-0002 §4. Ephemeral UI (open popovers, active tool, in-note find bar, selection state, modal sheets) lives in UI state (`zustand` in `app/`, ADR-0002 §4) rather than polluting browser history, so returning from an overlay never breaks navigation.

| Hash Route | Presentation | In-App Way Back (Standalone PWA) | Notes |
|---|---|---|---|
| `#/` | Full-screen Library (All notebooks) | Root screen (no back arrow) | Optional `?folder=<folderId>` drills into nested folders with clickable breadcrumb trail (`All notebooks › Fall 2026 › MATH 204`). Optional `?q=<term>` for shareable Library search. |
| `#/tag/<tagId>` | Full-screen Library filtered by `#tag` | Sidebar switch + top-left `‹ All notebooks` pill at `compact`/`medium` | Active `TagChip` shown removable at top of grid. |
| `#/view/<viewId>` | Full-screen Library filtered by a saved Smart View (`LIB-5`) | Sidebar switch + `‹ All notebooks` at `compact`/`medium` | Live updates as notebooks change; an unknown or deleted view shows an empty state with **All notebooks**, never a redirect (B9b R2). |
| `#/starred` | Full-screen Library filtered to starred | Sidebar switch + `‹ All notebooks` at `compact`/`medium` | Live updates on star/unstar (`LIB-3`). |
| `#/recent` | Full-screen Library ordered most-recent-first | Sidebar switch + `‹ All notebooks` at `compact`/`medium` | Uses device-local recents store (ADR-0003 §9). |
| `#/trash` | Full-screen Library Trash view | Sidebar switch + `‹ All notebooks` at `compact`/`medium` | Displays 30-day countdown badges, **Restore**, **Delete now** (visible text at `≥ 744 pt`), and **Empty Trash** (`LIB-4`). |
| `#/n/<notebookId>` | Full-screen Notebook Editor | Top-left `‹` Back button (`44×44 pt`) returns to previous Library route (or `#/` if cold-opened via deep link) | Optional `?page=<pageId>` jumps straight to a specific page (used by Search, Bookmarks, and the Welcome notebook `#/n/WELCOME_NOTEBOOK_ID`). `WELCOME_NOTEBOOK_ID` is a 16-character base64url constant exported from `src/model/seed.ts` — it must be a normal notebook ID because routes validate the 16-character ID format. |
| `#/settings/<section>` | Centered modal Sheet (`≥ 744 pt`, 2-pane) or Full-screen Navigation Stack (`< 744 pt`) | `Done` (`44×44 pt`) top-right returns to invoking Library or Editor route; at `< 744 pt`, section detail shows `‹ Settings` top-left | Valid `<section>` values: `general`, `pencil`, `gestures`, `toolbar`, `sync`, `recognition`, `help`, `about`. Default `#/settings/general`. |

### 1.2 Brand Lockup & Visual Restraint Rules (PRD §8, D2f R4)
- **Wordmark lockup** (`app-icon` compact mark + **"NotEnoughNotes"** in Plus Jakarta Sans Bold + muted **"Made by Kav1n"** footnote beneath; `docs/design/brand/wordmark-{light,dark}.svg`) appears in **four places only**:
  1. **Cold-Boot Splash (`APP-1`)** — centered hero.
  2. **Library Root at EVERY width (`PRD §8`)** — top of the pinned inset sidebar at `expanded`/`wide` (`≥ 1024 pt`), in the Library header at `regular`/`medium` (`507–1023 pt`, clearing `72×44 pt` window controls), and at `compact` (`320–506 pt`) as a clean **2-line lockup above the title row** (**NotEnoughNotes** + muted **Made by Kav1n**) that collapses smoothly on scroll (also shown at top of the sidebar drawer). Inside nested folders at `compact`, the title row shows the folder name and a back control.
  3. **Welcome Notebook Page 1 (`ONB-1`)** — quiet typographic masthead on paper.
  4. **Settings → About (`SET-2`)** — centered above version and open-source licenses.
- **Hidden in the Editor:** Once a notebook is open, zero pixels are spent on branding so paper dominates (`PRD §8`).

### 1.3 Sidebar Behavior per Width Class
- **`expanded` (`1024–1365 pt`) & `wide` (`1366+ pt`):** Flush full-height pinned opaque chrome sidebar (`268 pt` expanded / `288 pt` wide, `100dvh`, `1px` `--border-subtle` inline-end hairline divider, `2px` in high contrast; nav keeps top clearance for top-left `72×44 pt` window controls). Collapsible via `⌘\` or toggle button. At **≥ 150% text size**, the sidebar automatically switches to an overlay drawer so cards and lockup never clip.
- **`regular` (`744–1023 pt`) & `medium` (`507–743 pt`):** Collapsed by default; `panel-left` (`44×44 pt`) button opens it as an opaque overlay drawer (`width: 304 pt`) over `bg.scrim`.
- **`compact` (`320–506 pt`):** Collapsed by default. Compact header row: `[sidebar toggle]` `[title ("All notebooks" or folder name), truncating]` `[sync icon button when signed in]` `[… (Sort, View, Select, Gestures & shortcuts)]` `[New]`.

---

## 2. Width Classes & Safe-Area Geometry (ADR-0006 §6, D2f R3, F1)

Layouts respond continuously to window width (exposed on root as `data-width="compact|medium|regular|expanded|wide"` via `ResizeObserver`). **ADR-0006 §6 width-class ranges remain unchanged.** Editor toolbar contents are a deterministic function of exact viewport width (and viewport height for `dock=left|right`) specified in [`toolbar-rows.json`](./toolbar-rows.json) so **zero controls clip** at any width from `320 pt` to `1366+ pt` (`320`–`1440` sweep verified by `gate_d2f_layout.py`).

| Width Class | Width Range (pt) | Representative Viewports | Library Header & Grid | Sidebar | Editor Toolbar & Sync Indicator (exact rows in [`toolbar-rows.json`](./toolbar-rows.json)) | Popovers / Tool Options | Settings Layout |
|---|---|---|---|---|---|---|---|
| **compact** | `320–506` | `320×820`, `375×820`, `414×820`, `506×820` | 2-line root lockup (collapses on scroll) + `[toggle][title][sync icon][…][New]`; 2-col grid | Overlay drawer + `‹ Back` | `48 pt` centered at `top: 48 pt` (`20 pt` margins); priority row: **Back, Pen, Eraser, Lasso, Undo, More** (`320–374`) → +Highlighter (`375–413`) → +Redo with `8 pt` gap (`414–506`). Sync: More badge (`reconnect`/`error` only) + first row of More sheet. Previous tool + hidden tools in More. | Bottom Sheet (`medium` detent `≈ 45%` for More, expandable; `max-height: 80vh` for tool options) | 1-pane nav stack (`List → Detail`) |
| **medium** | `507–743` | `507×820`, `590×820` | `[toggle][lockup][sync icon][Sort/View/Select/New]`; 2–3 col grid | Overlay drawer (`304 pt`) | `52 pt` unified pill at `top: 20 pt` (`left: 80 pt`, `right: 20 pt`): starts with Back, Sync icon (`44×44`), Pen, Eraser, Lasso, Undo `8 pt` Redo, More (`507–523`), adding Highlighter (`524+`), Prev (`573+`), Shapes (`617+`), Preset 1 (`661+`), Record (`705+`). Title in More header. | Anchored Popover (`max-height: 60vh`, scrollable) | 1-pane nav stack |
| **regular** | `744–1023` | `744×1133`, `820×1180`, `1000×820` | `[toggle][lockup][sync chip][Sort/View/Select/New]`; 3 col grid | Overlay drawer (`304 pt`) | `52 pt` 3-island row (`left: 80 pt`, `right: 20 pt`): `744–775` (5 tools + Prev + 1 preset + Undo/Redo + Record/More, icon sync); `776–911` (+Preset 2, icon sync); `912–955` (Title + short text sync chip); `956–999` (+Text); `1000–1043` (+Preset 3). **Add page (`44×44`)** beside Page Pill (`744–1087`). | Anchored Popover (`max-height: 60vh`), centered sheets (`560 pt`) | 2-pane sheet (`232 pt` master + detail) |
| **expanded** | `1024–1365` | `1024×768`, `1080×810`, `1133×744`, `1180×820` | Pinned sidebar (`268 pt`, lockup + sync footer) + header actions; 3–4 col grid | Pinned inset (`268 pt`, overlay at `≥ 150%` text) | `52 pt` 3-island row with deterministic non-jitter Left slot (short text sync chip below `1366`): `1024–1043` (6 tools + 3 presets, Add page bottom); `1044–1087` (+Image, Add page bottom); `1088–1179` (+Add page top-right); `1180–1365` (**full set**: 7 tools + Prev + 3 presets + Undo `8 pt` Redo + Record, Add page, Share, Focus, More). | Anchored Popover (`max-height: 60vh`), centered sheets (`600 pt`) | 2-pane sheet (`260 pt` master + detail) |
| **wide** | `1366+` | `1366×1024`, `1376×1032` | Pinned sidebar (`288 pt`) + header actions; 4–5 col grid | Pinned inset (`288 pt`, overlay at `≥ 150%` text) | `52 pt` 3-island row: Left (Back, Title, full-label text sync chip), Center (7 tools + Prev + 4 presets + Undo `8 pt` Redo), Right (Record, Add page, Page Nav, Share, Focus, More). | Anchored Popover (`max-height: 60vh`), centered sheets (`640 pt`) | 2-pane sheet (`280 pt` master + detail) |

### Hard Spatial Invariants (Machine-Verified by `shoot_d2.py`, D2f R10)
1. **Perimeter Edge Band (`size.edgeBand = 20 pt`, PRD `GEST-1`):** Zero visible interactive elements intersect the outer `20 pt` band along the top, right, bottom, or left window edges.
2. **Home Indicator (`size.bottomSafeMin = 24 pt`):** All bottom-docked interactive controls sit with `bottom ≥ 24 pt` (`rect.bottom ≤ vh - 24`).
3. **iPadOS Window Traffic Lights (`72×44 pt` top-left):** Zero visible interactive elements intersect `[0, 72) × [0, 44)`. Top-row controls start at `x ≥ 80 pt` (`medium+`) or sit below `y ≥ 48 pt` (`compact` and vertical rail).
4. **Touch Target Floor (`size.touchMin = 44 pt`):** Every visible interactive element (`button, a[href], input, select, textarea, summary, [role=button], [role=menuitem], [role=radio], [role=tab], [role=switch], [role=checkbox], [role=treeitem], [tabindex]:not([tabindex="-1"])`) measures `≥ 44×44 CSS px` (only inline links in running text are exempt and explicitly listed).
5. **Honest Canvas Area Budget (`TOOL-1`, `TOOL-2`):** Computed on resting writing states as `1 − (union area of all visible fixed/absolute/sticky chrome elements not part of the page/canvas ÷ viewport area)`. Gate: **`≥ 90%`** at `regular` and wider, **`≥ 95%`** in Focus Mode, and **`≥ 85%`** target (reported honestly) at `compact` and `medium`.

---

## 3. Screen Inventory

| # | Screen / Surface | Spec File | PRD Feature IDs | Priority | Mockup File |
|---|---|---|---|---|---|
| 01 | **Library** (Grid/List, Folders, Tags, Starred, Recent, Trash, Empty, First-Run, Multi-select, Per-notebook badges, New Menu, New-Notebook Sheet) | [`screens/01-library.md`](./screens/01-library.md) | `LIB-1`, `LIB-2`, `LIB-3`, `LIB-4`, `LIB-5` (P1), `IMG-1`, `PDF-1`, `SYNC-2`, `SYNC-3` | P0 (`LIB-5` P1) | [`mockups/library.html`](./mockups/library.html) |
| 02 | **Notebook Editor** (Chrome per width class, 4-edge docking, Handedness & Palm guard, Focus Mode, PDF annotation + P1 +50% right margin, Missing-blob placeholders) | [`screens/02-editor.md`](./screens/02-editor.md) | `TOOL-1`, `TOOL-2`, `TOOL-3`, `HIST-1`, `INK-1`–`INK-6`, `PAGE-1`, `PAGE-5` (P1), `PDF-1`, `PDF-3` (P1), `GEST-1`, `GEST-2`, `SET-1` | P0 (`PAGE-5`, `PDF-3`, handedness P1) | [`mockups/editor.html`](./mockups/editor.html) |
| 03 | **Tool Options & Radial Palette** (Pen, Highlighter, Eraser, Lasso, Shapes, Text defaults, Color-blind safe palette, Custom OKLCH, Preset manager, 6-slot Radial Palette) | [`screens/03-tool-options.md`](./screens/03-tool-options.md) | `INK-1`–`INK-5`, `SHP-1`, `SHP-2`, `TOOL-2`, `TOOL-3`, `GEST-5` (P1) | P0 (`GEST-5` P1) | [`mockups/tool-options.html`](./mockups/tool-options.html), [`mockups/editor.html`](./mockups/editor.html) (`?state=radial`) |
| 04 | **Selection & Objects** (Freeform Lasso, Transform box, Selection Action Bar, Convert to Text, Text Box + Visual-Viewport Formatting Bar, Image Crop, P1 Shape Vertices) | [`screens/04-selection-objects.md`](./screens/04-selection-objects.md) | `SEL-1`, `SEL-2`, `SEL-3`, `SHP-2`, `TXT-1`, `TXT-2`, `IMG-1`, `IMG-2` | P0 | [`mockups/editor.html`](./mockups/editor.html) (`?state=lasso`, `?state=textbox`) |
| 05 | **Pages & Templates** (Page Indicator Pill + Zoom Stepper, Page Navigator Drawer & Grid Manager, Add Page End Card, Paper & 8 Procedural Templates Picker) | [`screens/05-pages-templates.md`](./screens/05-pages-templates.md) | `PAGE-1`, `PAGE-2`, `PAGE-3`, `PAGE-4` (P1), `PAGE-5` (P1), `PAGE-6` (P1), `PDF-3` (P1) | P0 (`PAGE-4..6`, `PDF-3` P1) | [`mockups/pages.html`](./mockups/pages.html) |
| 06 | **Audio Recording & Playback** (Record trigger, Active Recording Pill, Resume Recording Banner, Playback Bar, Tap-ink-to-seek highlight) | [`screens/06-audio.md`](./screens/06-audio.md) | `AUD-1`, `AUD-2` | P0 | [`mockups/editor.html`](./mockups/editor.html) (`?state=audio-record`, `?state=audio-play`) |
| 07 | **Search** (Global Library Search grouped results, Indexing state, In-Notebook Find `⌘F` bar & page highlights) | [`screens/07-search.md`](./screens/07-search.md) | `SRCH-1`, `SRCH-2`, `LIB-3` | P0 | [`mockups/library.html`](./mockups/library.html) (`?state=search`), [`mockups/editor.html`](./mockups/editor.html) (`?state=find`) |
| 08 | **Sync, Storage & States** (Drive Connect Sheet, Account Merge Dialog, Missing Permission, Sync Popover, Reconnect Chip, Drive Full, Storage Full, Versions P1, Complete States Board) | [`screens/08-sync-storage.md`](./screens/08-sync-storage.md) | `SYNC-1`, `SYNC-2`, `SYNC-3`, `SYNC-4` (P1), `SYNC-5` (P1), `APP-1` | P0 (`SYNC-4..5` P1) | [`mockups/sync.html`](./mockups/sync.html), [`mockups/states.html`](./mockups/states.html) |
| 09 | **Export & Share** (WYSIWYG vs Print-Friendly Vector PDF, Page Range, `.nen` notebook, Two-step Share/Save flow) | [`screens/09-export.md`](./screens/09-export.md) | `PDF-2`, `SYNC-3`, `SYNC-5` (P1) | P0 | [`mockups/export.html`](./mockups/export.html) |
| 10 | **Onboarding** (Hands-on Welcome Notebook with 5 live exercises & Skip, Contextual One-Time Tips including radial/Focus/Previous tool, Safari Add-to-Home-Screen Coach Mark) | [`screens/10-onboarding.md`](./screens/10-onboarding.md) | `ONB-1`, `ONB-2`, `SET-2`, `APP-1` | P0 | [`mockups/onboarding.html`](./mockups/onboarding.html) |
| 11 | **Settings** (8 sections: General/Appearance, Pencil & Touch, Gestures + Test Pad, Toolbar & Presets, Sync & Storage including `off` + sign-out confirm, Handwriting Recognition, Help, About + Licenses) | [`screens/11-settings.md`](./screens/11-settings.md) | `SET-1`, `SET-2`, `GEST-3`, `SRCH-2`, `TOOL-2` | P0 | [`mockups/settings.html`](./mockups/settings.html) |
| 12 | **Help, Shortcuts (`⌘/`) & Splash** (Searchable Gestures & Shortcuts modal; Cold-boot Light/Dark Splash) | [`screens/12-help-splash.md`](./screens/12-help-splash.md) | `GEST-4`, `APP-1`, PRD §8 | P0 | [`mockups/shortcuts.html`](./mockups/shortcuts.html), [`mockups/splash.html`](./mockups/splash.html) |

---

## 4. States Catalogue (ADR-0004 §14, ADR-0003 §8/§10, ARCHITECTURE §8)

### 4.1 Google Drive Sync Status Contract (ADR-0004 §14, D2f R1)

**Precedence:** `error` > `reconnect` > `offline` > `syncing` > `synced`.  
**Live announcements:** Transitions to `error`, `reconnect`, and `offline` (and every undo/redo) announce through the app's single **polite** live region (`aria-live="polite"`). `syncing` flicker is **never** announced.  
**Retry rule:** Server errors, rate limits, network drops, and timeouts are retried silently and only become `error` after `> 30 min` of failures. A revoked, expired, or non-renewable sign-in token is always **`reconnect`**, never `error`.  
**Per-notebook scope:** Quarantined files and read-only newer-schema notebooks tied to one notebook show a **per-notebook badge** in Library (plus a problem row in the Sync popover), not a global `error`.

| State | Trigger (ADR-0004 §14) | Editor `≥ 912` / Library `≥ 507` | Editor `507–911` / Library `compact` | Editor `compact` (`320–506`) | Action | VoiceOver Announcement (Polite) |
|---|---|---|---|---|---|---|
| **`off`** | Not signed in (local only) | Editor: **no chip** · Settings → Sync: `"Sync is off"` + **Turn on sync** | Editor: **no chip** · Library: no chip | No chip, no More badge | Settings → Sync: **Turn on sync** (`44 pt` filled button) | *(none)* |
| **`syncing`** | Uploading or downloading | `refresh-cw` + `"Syncing…"` (`status.info`) | `44×44` `refresh-cw` icon (`"Syncing…, sync details"`) | No badge; first row of More sheet shows `"Syncing…"` | Opens Sync popover (shows current activity) | *(not announced — avoids flicker)* |
| **`synced`** | Nothing pending and a pull succeeded within two poll intervals | `cloud-check` + `"Synced"` (`status.success`) | `44×44` `cloud-check` icon (`"Synced, sync details"`) | No badge; first row of More sheet shows `"Synced"` | Opens Sync popover (shows `"Backed up to Google Drive {time}"` + **Sync now**) | *(not announced)* |
| **`offline`** | No network; pending work waits | `cloud-off` + `"Offline"` in editor bar (`"Offline · {count} changes saved on this iPad"` in Library/popover) (`status.warning`) | `44×44` `cloud-off` icon (`"Offline, sync details"`) | No badge; first row of More sheet shows offline status | Opens Sync popover (lists pending count, reassures writing stays saved on iPad) | `"Offline. {count} changes saved on this iPad."` (or `"Offline."`) |
| **`reconnect`** | Access token needed and cannot be renewed silently right now (including expired/revoked token) | Quiet non-modal chip: `cloud-exclamation-point` + **`"Reconnect"`** (`912–1365`, `aria-label="Reconnect, Google Drive"`) / **`"Reconnect Google Drive"`** (`1366+` & popover) (`status.warning`) | `44×44` `cloud-exclamation-point` icon (`"Reconnect Google Drive"`) | Badge on More button + first row of More sheet with **`Reconnect Google Drive`** filled button | Tap runs interactive sign-in redirect; writing is never blocked | `"Reconnect Google Drive to resume backup. Your notes stay saved on this iPad."` |
| **`error`** | Only: sync folder trashed or deleted, Google Drive full, app update needed, quarantined files not tied to one notebook, or failures for `> 30 min` | `triangle-exclamation-point` + **`"Sync issue"`** (`912–1365`, `aria-label="Sync issue, sync needs attention, sync details"`) / **`"Sync needs attention"`** (`1366+` & popover) (`status.danger`) | `44×44` `triangle-exclamation-point` icon (`"Sync needs attention, sync details"`) | Badge on More button + first row of More sheet with problem + action | Opens Sync popover listing each problem with its `44 pt` filled action button | `"Sync needs attention. Open sync details for actions."` |

**Sync Popover Contents (ADR-0004 §14):** Account email, last backup time (`"Backed up to Google Drive {time}"`), local save reassurance (`"All changes saved on this iPad"`), pending changes and files, current activity, problems with `44 pt` filled action buttons (never text links), and **`Sync now`**.

### 4.2 Complete Cross-Screen System States Matrix (D2f R2a–R2n)

> Amended 2026-12-08 (B10 R7): the handwriting model download is ≈ 83 MB (≈ 68 MB model, ≈ 15 MB ONNX Runtime);
> the UI shows the manifest's total as `{size}`.

Every state pairs a distinct icon + semantic color + clear plain-language copy (never color alone, zero implementation jargon).

| # | State | Trigger | Placement & Component | Copy & Primary Action (`44 pt` filled) | Never Does |
|---|---|---|---|---|---|
| **S1** | **Empty folder / First-run empty library** (`R2j`) | Empty folder, zero search hits, empty Trash, or empty first-run library | `EmptyState` in Library | Folder: *"This folder is empty"* + **New Notebook** / **Import PDF**. First-run empty library: **New Notebook** + secondary **Restore from Google Drive** (`SYNC-2`). | Never shows lorem or upsells. |
| **S2** | **Loading & Missing-blob placeholders** (`R2g`) | Cold load or remote image / PDF page blob not yet on this iPad | Inline placeholder card in Editor/Library | `"Opening notebook…"` · Missing image/PDF page: **`"Downloading…"`**, **`"Available when online"`**, or **`"Not uploaded yet from {device}"`**. | Never flashes a spinner for `< 250 ms` loads. |
| **S3** | **Can't save (local storage error)** (`R2l`, ARCH §8) | Local save fails for `> 2 s` | Persistent `SafetyBanner` (`status.danger`) below top chrome | *"Changes aren't saving to this iPad"* · *"Your recent edits are still in memory. Export a copy before closing."* · Actions: **`Export notebook`**, **`Retry`**. | Never locks canvas, never drops in-memory edits, never auto-dismisses. |
| **S4** | **iPad Storage full** (`R2l`, ARCH §8) | Device storage full after clearing disposable caches | Centered/bottom `Sheet` (`status.danger`) | *"iPad storage is full"* · *"NotEnoughNotes never deletes your notes to make room. Free space on this iPad, empty Trash, or export a notebook."* · Actions: **`Empty Trash`**, **`Remove handwriting model`**, **`Export notebook`**. | **Never** deletes user data automatically to make room. |
| **S5** | **Google Drive is full** (`R2b`, ADR-0004 §12) | Drive quota full (retried every 30 min) | Problem row in Sync popover + `error` chip | *"Your Google Drive is full"* · *"Your notes stay safe on this iPad."* · Action: **`Manage Google Drive storage`** (44 pt filled button). Distinct from iPad Storage full (S4). | Never confuses iPad storage with Google Drive storage. |
| **S6** | **Sync folder trashed / deleted** (ADR-0004 §3) | `NotEnoughNotes` Drive folder trashed or permanently deleted | Problem row in Sync popover + `error` chip | Trashed: *"Your NotEnoughNotes folder is in Google Drive's trash"* (**`Restore it`** / **`Use a new folder`**). Deleted: *"Your NotEnoughNotes folder was deleted from Google Drive"* (**`Use a new folder`**). | Never touches local data. |
| **S7** | **Account binding (merge confirmation)** (`R2a`, ADR-0004 §10) | Signing in with a different Google account than previously bound | Modal `Dialog` (`role="alertdialog"`, initial focus on Cancel) | Title verbatim: **`"Merge this iPad's notes into {email}'s Google Drive?"`** · Body: *"Nothing is deleted. Choosing Cancel keeps sync turned off."* · Actions: **`Merge`** / **`Cancel`**. | Never merges a different account silently. |
| **S8** | **Missing Google Drive folder permission** (`R2m`, ADR-0004 §13.1) | User declined the per-folder Drive permission during sign-in | Inline alert card in Drive Connect / Sync sheet | **`"NotEnoughNotes needs access to its own Drive folder"`** · *"It can only see files NotEnoughNotes creates."* · Action: **`Try again`**. | Never asks for full Drive access. |
| **S9** | **Per-notebook badges** (`R2c`, ADR-0003 §8, ADR-0004 §4/§7) | Newer-schema notebook, newer sync format, or quarantined file tied to one notebook | Badge (`icon + text`, full opacity) on Library card/row + Editor banner + Sync popover row | Read-only newer schema: **`"Update NotEnoughNotes to edit this notebook"`** (badge: `Update to edit`). Newer sync format: **`"Update NotEnoughNotes to sync this notebook"`** (badge: `Update to sync`). Quarantined file: **`"Part of \"{title}\" couldn't sync cleanly"`** · **`"Nothing on this iPad was lost. NotEnoughNotes will retry automatically."`** (badge: `Sync issue`, action: **`Retry now`**). | Never raises a global sync error for a single notebook; never relies on color alone. |
| **S10** | **Moved to Trash on another device** (`R2d`, ARCH §8) | Remote pull moves a recently edited item to Trash | One-time `ToastPill` (`≥ 8 s`, pauses on hover/focus; polite live region) | **`"{title} was moved to Trash on another device"`** · Action: **`Restore`** (permanent path: Library → Trash). | Never vanishes without notice. |
| **S11** | **Updated in another tab** (`R2e`, ARCH §8) | Another browser tab upgraded local storage | Persistent `SafetyBanner` (`status.info`) until reload | **`"NotEnoughNotes was updated in another tab"`** · *"Reload this tab so your notes stay up to date."* · Action: **`Reload`**. | Never continues writing to a closed connection. |
| **S12** | **Update available (idle-gated)** (`APP-1`) | New app version waiting — shown **only when idle** | Quiet opaque chrome `SafetyBanner` | *"Update ready"* · *"Reload whenever you're ready. All changes are saved on this iPad."* · Actions: **`Reload`**, **`Later`**. | Never appears or reloads mid-stroke or while recording. |
| **S13** | **Resume recording** (`R2f`, ARCH §8) | App backgrounded or interrupted during recording (persisted on this device only across reloads until acted on) | Non-modal `SafetyBanner` (`status.warning`) | **`"Recording paused when you left the app"`** · **`"Everything up to that point is saved."`** · Actions: **`Resume recording`**, **`Dismiss`**. | Never blocks editing or discards recorded segments. |
| **S13b** | **Reloaded mid-recording** (B8 uifix R1) | Boot recovery seals an interrupted recording into an existing notebook (trashed included); persisted on this device only until acted on | Non-modal `SafetyBanner` (`status.warning`, `mic-off`) in `editor.banner` | **`"Recording stopped when NotEnoughNotes reloaded"`** · **`"Everything recorded before that is saved."`** · Actions: **`Resume recording`** (or **`Play`** if last saved chunk is > 30 min old at boot), **`Dismiss`**. | Never syncs the notice; drops it if the notebook is deleted. |
| **S14** | **Recovered content** (`R2h`, D3 16, ARCH §8) | Remote purge with unuploaded local edits, orphan notebook, or interrupted audio chunks | Library items named **`"Recovered {title}"`**, **`"Recovered notebook"`**, or **`"Recovered recording – {date}"`** + one-time `Recovered` badge/banner | Banner: *"Recovered from this iPad — your recent edits were kept safe."* · Actions: **`Move to folder…`** + **`Keep`** (single consistent label everywhere). | Never discards local work on remote purge. |
| **S15** | **Settings → Sync `off` & Sign-out confirm** (`R2i`) | Not signed in, or user taps Sign out | Settings → Sync card + `Dialog` | Off state: *"Sync is off"* + **`Turn on sync`**. Sign-out confirm: *"Sign out of Google Drive?"* · *"Your notes stay on this iPad. Sync stops until you sign in again."* · **`Sign out`** / **`Cancel`**. | Never deletes local notes on sign-out. |
| **S16** | **Trash: Delete now & Restore destinations** (`R2k`, D3 33, ADR-0004 §10) | Deleting a single item in Trash or restoring an item | `Dialog` (Delete now) + `ToastPill` (Restore) | Delete now confirm: *"Delete "{title}" permanently?"* · **`"This removes it from this iPad and moves its Google Drive files to Google Drive's trash for 30 more days."`** · **`Delete now`** / **`Cancel`**. Restore toast: *"Restored to {folder}"* or *"Restored to Library because its folder was deleted"*. Trash row shows visible **`Delete now`** text at `≥ 744 pt`. | Never deletes without confirmation. |
| **S17** | **Import progress & failure** (`PDF-1`) | Importing PDF, images, or `.nen` notebook; encrypted or damaged file | `ToastPill` progress / password `Dialog` / inline error banner | Password: *"This PDF is password-protected"* (*"Kept in memory for this session only — never stored or synced."*). Failure: *"Couldn't import "{filename}" — the file appears damaged or unsupported."* *(Note: the 20 MB limit applies only to single-page custom templates `PAGE-4`, not `PDF-1` imports.)* | Never leaves partial records or persists PDF passwords. |
| **S18** | **Handwriting model download & recognition progress** (`R2n`, `SRCH-2`) | Opt-in ≈ 83 MB English model download (size from the model manifest); idle recognition indexing | Dedicated card in Settings → Handwriting & States Board (separate from Import error) | Download: *"Downloading English handwriting model · {done} of {total} MB · Runs on this iPad"* + **`Cancel`**. Recognition: *"Recognizing handwriting · {done} of {total} pages"*. | Never downloads without opt-in; never mixed into Import error card. |
| **S19** | **Small library & search states** (`R2n`) | Indexing search, deleting a folder, renaming, empty multi-select, editing tags | Inline status / `Dialog` / batch bar / popover | Search indexing: *"Updating search index…"*. Delete folder confirm: *"Move "{folder}" and its {count} notebooks to Trash?"* (**`Move to Trash`** / **`Cancel`**). Rename dialog: title input + **`Save`** / **`Cancel`**. Empty multi-select: *"Select notebooks to move, tag, duplicate, or delete"* (actions disabled). Tag editor: add/remove `#tags` with `44 pt` input and chips. | Never traps focus or uses `< 44 pt` inputs. |

---

## 5. Accessibility Architecture (WCAG 2.2 AA, D2f R5–R7, R10–R11)

1. **Landmarks, Headings & Skip Link:**
   - Every screen has **exactly one `<main>`** and **one `<h1>`** (visually hidden where appropriate).
   - Every primary screen begins with a **skip link** visible on keyboard focus (`"Skip to page"` in Editor, `"Skip to notebooks"` in Library) jumping directly to `<main>` / canvas focus stop.
   - **Library:** `<nav aria-label="Library navigation">` (sidebar), `<header>` (brand lockup, title/breadcrumbs, sync indicator, actions), `<main id="main-content" aria-label="Notebooks">`.
   - **Editor:** `<header aria-label="Document controls">`, `<div role="toolbar" aria-label="Writing tools">`, `<main id="main-content" aria-label="Notebook canvas" tabindex="-1">` (keyboard focus stop), where each page wrapper contains an accessible container with `aria-label="Page 3 of 8"` (avoiding nested interactive elements inside `role="img"`).
   - **Floating bars:** `ToolbarCapsule`, `SelectionActionBar`, and `TextFormatBar` all use `role="toolbar"` with descriptive `aria-label`s.
2. **ARIA Widget Contracts (R5):**
   - `RadialQuickMenu`: `role="menu"` with `role="menuitem"` children (roving `tabindex`).
   - Nested folder tree: `role="tree"` with `role="treeitem"`, `aria-expanded`, `aria-level`, and `aria-selected` (or a plain list of buttons).
   - Paper & template pickers: `role="radiogroup"` with `role="radio"` and `aria-checked`.
   - Decorative graphics, mock window frames, and non-interactive previews use `aria-hidden="true"`. No `aria-label` on role-less `<div>` elements; no nested interactive controls.
3. **Label in Name (WCAG 2.5.3, R6):**
   - *The accessible name of every control must begin with its visible text.* Page pill: visible `"3 of 8"`, `aria-label="3 of 8, page navigator"`. Status chip: visible `"Synced"`, `aria-label="Synced, sync details"`. Reconnect chip: visible `"Reconnect Google Drive"`, accessible name `"Reconnect Google Drive"`. Wrap numeric pairs in `<bdi>`.
4. **Live Regions & Timing (R1, R11):**
   - One polite live region (`aria-live="polite"`) announces transitions to `error`, `reconnect`, `offline`, every undo/redo, tool changes, and page jumps. `syncing` flicker is never announced.
   - Toasts with an action stay `≥ 8 s`, pause while hovered or focused (including VoiceOver focus), and always have a permanent equivalent elsewhere. `"Back to page"` pill has no timeout and clears on the next navigation.
5. **200% Text Scaling (`rem`) & Logical CSS / RTL (R13):**
   - All font sizes use `rem`; zero fixed heights on text rows (`min-height: 44px`). At `≥ 150%` text size, the Library sidebar becomes an overlay, the brand lockup wraps to two lines, and folder chevrons use `margin-inline-start`.
   - Chrome layout uses CSS logical properties (`margin-inline`, `padding-inline`, `inset-inline`, `text-align: start`); directional icons (Back chevron) flip via `:dir(rtl)`. Page content stays `direction: ltr` (fixed coordinate space, uniformly scaled).
6. **Reduced Transparency & Increased Contrast (R7):**
   - `@media (prefers-reduced-transparency: reduce)` **and** root `[data-reduce-transparency]` keep panels on opaque `--glass-rt-bg` with `backdrop-filter: none` and replace the translucent modal scrim with solid `--glass-rt-scrim`.
   - `@media (prefers-contrast: more)` **and** root `[data-contrast="more"]` enforce `2 px` ink borders, text on solid surfaces, and a `3 px` high-contrast focus ring.

---

## 6. Motion & Reduced-Motion Rules

| Interaction | Default Motion (D1 Spring Tokens) | `prefers-reduced-motion: reduce` Substitute |
|---|---|---|
| **Button press / hover pill** | `scale(0.95)` press / `scale(1.02)` hover via `motion.spring.micro` (`175ms`) | Color/fill change only (`150ms ease-out`, zero scale) |
| **Active tool selection pill** | Slides & locks via `motion.spring.snappy` (`348ms`, bounce `0.22`) | Instant background/border swap (`150ms ease-out`) |
| **Tool Popover & Context Menu** | `scale(0.94 → 1)` + opacity from trigger origin (`motion.spring.snappy`) | Opacity fade `0 → 1` (`150ms ease-out`, zero scale/translate) |
| **Radial Quick Palette** | Blooms outward `scale(0.84 → 1)` (`motion.spring.snappy`) | Opacity fade `0 → 1` (`150ms ease-out`) |
| **Toolbar Dock Snap** | Spring glide into edge slot (`motion.spring.snappy`) | Instant position swap + `150ms` opacity settle |
| **Focus Mode Collapse / Restore** | Chrome scales/fades into 44×44 corner puck (`motion.spring.snappy`) | Opacity cross-fade (`150ms ease-out`) |
| **Sheets, Sidebar & Page Navigator** | Slide/present with zero overshoot (`motion.spring.smooth`, `425ms`) | Opacity cross-fade (`150ms ease-out`, zero slide) |
| **Shape Snap Confirmation** | Subtle 150 ms lavender stroke glow | Single static highlight flash, no scale |
| **Recording Dot & Sync Spinner** | Gentle pulse / slow rotation | Static solid dot / static `refresh-cw` icon |
| **Live Ink, Hover Nib, Eraser, Active Pan/Zoom** | **ZERO animation / ZERO CSS transition (Hard Invariant)** | **ZERO animation (Hard Invariant)** |

---

## 7. Voice, Tone & Terminology Glossary (D2f R1, R8, R13)

- **US English everywhere:** `"color"`, `"favorite"`, `"color-blind safe"`.
- **Plain language only:** Never expose internal architecture or error codes in user-facing copy (no *Yjs*, *CRDT*, *5xx*, *429*, *QuotaExceeded*, *stroke logs*, `sync/v1/`, *1-hour web sign-in*, *One Euro*, *Okabe-Ito*, *Local-First*, *Orphan Re-link*). Library names appear only in **Settings → About → Open-source credits**.
- **Calm, zero-blame, concrete:** State what happened, confirm whether notes are safe, and provide one clear next step. No exclamation marks in error or system copy.

### Canonical UI Glossary

| Term | Rule | Never Use Instead |
|---|---|---|
| **Notebook** | Container of pages (`"All notebooks"`, `"New notebook"`). | `"Note"` in headers (`"All Notes"` is retired). |
| **Page** | A single sheet inside a notebook (`"3 of 8"`, `"Add page"`). | `"Slide"` (except on imported PDF slides). |
| **Google Drive** / **Drive** | Spell out **Google Drive** on first mention on a screen; **Drive** may be used on subsequent mentions on that screen. | Monospace paths like `NotEnoughNotes/sync/v1/`. |
| **Sync** | **Reserved strictly for Google Drive sync.** Never use `"sync"` for audio playback or ink alignment. | `"Syncing ink"` on audio controls (use `"Lining up with your audio"`). |
| **Saved** | Committed durably on **this iPad** (`"All changes saved on this iPad"`). | Mixing `"saved"` with Google Drive confirmation. |
| **Backed up** | Confirmed on **Google Drive** (`"Backed up to Google Drive {time}"`). | Calling local-only writes `"backed up"`. |
| **Last edited** | Canonical sort and timestamp label. | `"Last modified"`. |
| **Recent** | Canonical smart view name in sidebar and library. | `"Recents"`. |
| **Trash** | 30-day soft-delete recovery area (`"Move to Trash"`, `"Delete now"`, `"Empty Trash"`). | `"Bin"`, `"Deleted items"`. |
| **NotEnoughNotes notebook (`.nen`)** | Portable export/import of a single notebook. | `"Backup"` or `".nen Backup"` for a single notebook. |
| **Library backup (`.nenbackup`)** | Portable full-library archive (P1). | Mixing `.nen` and `.nenbackup`. |

---

## 8. String Table (Complete Source for `src/ui/strings/en.ts` and `src/ui/strings/editor.ts`)

> Amended 2026-12-08 (B10 R7): `search.hwrOptInPrompt`, `settings.hwrPrivacyNote`, and `settings.hwrDownload` take
> `{size}`, the model manifest's download total in whole MB (≈ 83 MB). `src/ui/strings/strings.test.ts` checks this
> table bidirectionally against `en.ts` and `editor.ts` verbatim.

> Amended 2026-12-09 (HF3): the seeded Welcome note keeps the v1 Exercise 4 wording until a Welcome v2 seed
> (ADR-0003 §1; frozen `onboarding.seedV1Ex4*` strings in `src/app/onboarding/strings.ts`); the
> `onboarding.ex4Title` and `onboarding.ex4Hint` rows below are the exercises card's wording.

Every user-facing string across all 12 screens and mockups lives here (zero inline literals). Counts use `Intl.PluralRules` in production (`ARCHITECTURE §6.9`).

| Key | English Text |
|---|---|
| `brand.name` | `NotEnoughNotes` |
| `brand.subtitle` | `Made by Kav1n` |
| `splash.openingA11y` | `Opening NotEnoughNotes` |
| `splash.openingLibrary` | `Opening library…` |
| `a11y.skipToNotebooks` | `Skip to notebooks` |
| `a11y.skipToPage` | `Skip to page` |
| `a11y.notifications` | `Notifications` |
| `a11y.skipToContent` | `Skip to content` |
| `a11y.libraryNav` | `Library navigation` |
| `a11y.notebooksMain` | `Notebooks` |
| `a11y.documentControls` | `Document controls` |
| `a11y.notebookCanvas` | `Notebook canvas` |
| `a11y.clearSearch` | `Clear search` |
| `a11y.stepperDecrease` | `Decrease` |
| `a11y.stepperIncrease` | `Increase` |
| `a11y.loading` | `Loading…` |
| `a11y.menuControls` | `Additional options` |
| `nav.allNotebooks` | `All notebooks` |
| `nav.starred` | `Starred` |
| `nav.recent` | `Recent` |
| `nav.trash` | `Trash` |
| `nav.folders` | `Folders` |
| `nav.tags` | `Tags` |
| `nav.settings` | `Settings` |
| `nav.backToLibrary` | `Back to Library` |
| `nav.backToAllNotebooks` | `All notebooks` |
| `library.searchPlaceholder` | `Notes, ink, PDFs…` |
| `library.newButton` | `New` |
| `library.newNotebook` | `New notebook` |
| `library.quickNote` | `Quick note` |
| `library.newFolder` | `New folder` |
| `library.importPdf` | `Import PDF` |
| `library.importImages` | `Import images` |
| `library.importNotebook` | `Import .nen notebook` |
| `library.viewGrid` | `Grid view` |
| `library.viewList` | `List view` |
| `library.sortEdited` | `Last edited` |
| `library.sortCreated` | `Date created` |
| `library.sortTitle` | `Title (A–Z)` |
| `library.select` | `Select` |
| `library.selectedCount` | `{count} selected` |
| `library.selectEmptyHint` | `Select notebooks to move, tag, duplicate, or delete` |
| `library.moveShort` | `Move` |
| `library.tagShort` | `Tag` |
| `library.exportShort` | `Export` |
| `library.moveToFolder` | `Move to folder…` |
| `library.folderCycleError` | `A folder can't be moved inside itself` |
| `library.editTags` | `Edit tags` |
| `library.editTagsFor` | `Edit tags for {title}` |
| `library.tagPlaceholder` | `Add a tag…` |
| `library.addTag` | `Add tag` |
| `library.duplicate` | `Duplicate` |
| `library.rename` | `Rename` |
| `library.renameTitle` | `Rename notebook` |
| `library.renameFolderTitle` | `Rename folder` |
| `library.deleteToTrash` | `Move to Trash` |
| `library.deleteFolderTitle` | `Move "{folder}" and its {count} notebooks to Trash?` |
| `library.deleteFolderTitleOne` | `Move "{folder}" and its 1 notebook to Trash?` |
| `library.deleteFolderTitleEmpty` | `Move "{folder}" to Trash?` |
| `library.deleteFolderBody` | `The {count} notebooks inside will move to Trash, where you can restore them for 30 days.` |
| `library.emptyFolderTitle` | `This folder is empty` |
| `library.emptyFolderBody` | `Start a fresh notebook or import a PDF to begin writing.` |
| `library.firstRunTitle` | `Start your first notebook` |
| `library.firstRunBody` | `Create a notebook on this iPad, or sign in to restore notebooks already in your Google Drive.` |
| `library.emptySearchTitle` | `No matches for "{query}"` |
| `library.emptySearchBody` | `Check spelling or clear tag filters to broaden your search.` |
| `library.clearFilters` | `Clear filters` |
| `library.trashTitle` | `Trash` |
| `library.trashWindowTitle` | `30-day recovery window` |
| `library.trashNotice` | `Items in Trash stay recoverable here for 30 days. Deleting now moves their Google Drive files to Google Drive's trash for 30 more days.` |
| `library.trashEmptyTitle` | `Trash is empty` |
| `library.trashEmptyBody` | `Deleted notebooks and folders stay recoverable here for 30 days.` |
| `library.trashDaysLeft` | `{days} days left` |
| `library.restore` | `Restore` |
| `library.restoredToFolder` | `Restored to {folder}` |
| `library.restoredToLibrary` | `Restored to Library because its folder was deleted` |
| `library.deleteNow` | `Delete now` |
| `library.deleteNowTitle` | `Delete "{title}" permanently?` |
| `library.deleteNowBody` | `This removes it from this iPad and moves its Google Drive files to Google Drive's trash for 30 more days.` |
| `library.emptyTrash` | `Empty Trash` |
| `library.emptyTrashConfirmTitle` | `Empty Trash permanently?` |
| `library.emptyTrashConfirmBody` | `This removes {count} items from this iPad and moves their Google Drive files to Google Drive's trash for 30 more days.` |
| `library.emptyTrashConfirmBodyOne` | `This removes 1 item from this iPad and moves its Google Drive files to Google Drive's trash for 30 more days.` |
| `library.badgeReadOnly` | `Update to edit` |
| `library.badgeSyncUpdate` | `Update to sync` |
| `library.badgeQuarantined` | `Sync issue` |
| `library.recoveredBadge` | `Recovered` |
| `library.recoveredNotebookTitle` | `Recovered {title}` |
| `library.recoveredOrphanTitle` | `Recovered notebook` |
| `library.recoveredRecordingTitle` | `Recovered recording – {date}` |
| `library.recoveredBanner` | `Recovered from this iPad — your recent edits were kept safe.` |
| `library.recoveredKeep` | `Keep` |
| `library.moreMenu` | `Library options` |
| `library.helpGestures` | `Gestures & shortcuts` |
| `library.emptyShellBody` | `Your notebooks live on this iPad.` |
| `library.quickNoteTitle` | `Quick note – {date}` |
| `library.optionsFor` | `Options for {title}` |
| `library.star` | `Star` |
| `library.unstar` | `Unstar` |
| `library.pageCount` | `{count} pages` |
| `library.pageCountOne` | `1 page` |
| `library.notebookCount` | `{count} notebooks` |
| `library.notebookCountOne` | `1 notebook` |
| `library.trashDaysLeftOne` | `1 day left` |
| `library.trashLessThanDay` | `Less than a day left` |
| `library.sortAsc` | `Ascending` |
| `library.sortDesc` | `Descending` |
| `library.newFolderTitle` | `New folder` |
| `library.folderNameLabel` | `Folder name` |
| `library.folderNamePlaceholder` | `Folder name` |
| `library.createFolder` | `Create folder` |
| `library.moveToRoot` | `All notebooks` |
| `library.duplicateSuffix` | `{title} copy` |
| `library.coverPage1` | `Show Page 1 Preview` |
| `library.openSidebar` | `Open sidebar` |
| `library.closeSidebar` | `Close sidebar` |
| `library.navLabel` | `Library navigation` |
| `library.mainLabel` | `Notebooks` |
| `library.breadcrumbLabel` | `Folder path` |
| `library.removeTagFilter` | `Clear tag filter` |
| `library.deleteNowA11y` | `Delete now, {title}` |
| `library.restoreA11y` | `Restore {title}` |
| `library.coverLavender` | `Lavender` |
| `library.coverObsidian` | `Obsidian` |
| `library.coverTeal` | `Deep Teal` |
| `library.coverIvory` | `Warm Ivory` |
| `library.coverForest` | `Forest Green` |
| `library.coverCrimson` | `Crimson` |
| `library.emptyStarredTitle` | `No starred notebooks` |
| `library.emptyStarredBody` | `Star a notebook from its options to find it here.` |
| `library.emptyRecentTitle` | `No recent notebooks` |
| `library.emptyRecentBody` | `Notebooks you open on this iPad appear here.` |
| `library.emptyTagTitle` | `No notebooks with this tag` |
| `library.emptyTagBody` | `Add this tag to a notebook to find it here.` |
| `library.deleteFolderBodyOne` | `The folder and its notebook can be restored for 30 days.` |
| `library.deleteFolderBodyEmpty` | `The folder can be restored for 30 days.` |
| `library.searchResults` | `{count} results` |
| `library.searchResultOne` | `1 result` |
| `library.sortLabel` | `Sort` |
| `library.untitled` | `Untitled` |
| `library.operationFailed` | `Couldn’t complete the library action. Try again.` |
| `library.pageMeta` | `{pages} · {edited}` |
| `library.extraTags` | `+{count}` |
| `library.readOnlyLibrary` | `Update NotEnoughNotes to edit your library` |
| `library.moveFolder` | `Move folder {folder}` |
| `library.searchLabel` | `Search notebooks` |
| `library.removeTag` | `#{tag}, remove tag` |
| `library.emptyFolderNoImport` | `Start a fresh notebook to begin writing.` |
| `library.viewGroupLabel` | `View` |
| `library.actionsGroupLabel` | `Actions` |
| `library.smartViewsHeading` | `Smart Views` |
| `library.newSmartView` | `New smart view` |
| `library.editSmartView` | `Edit filter` |
| `library.editSmartViewEllipsis` | `Edit filter…` |
| `library.renameSmartViewTitle` | `Rename smart view` |
| `library.renameSmartViewEllipsis` | `Rename…` |
| `library.deleteSmartViewTitle` | `Delete smart view?` |
| `library.deleteSmartViewEllipsis` | `Delete…` |
| `library.deleteSmartViewBody` | `"{name}" will be deleted. Notebooks matching this Smart View will not be deleted.` |
| `library.smartViewMenuA11y` | `Smart view options for {name}` |
| `library.smartViewMissingTitle` | `Smart view not found` |
| `library.smartViewMissingBody` | `This smart view may have been deleted on another device.` |
| `library.smartViewDeletedTag` | `Deleted tag` |
| `library.smartViewNameLabel` | `Name` |
| `library.smartViewNamePlaceholder` | `e.g. Exam Prep` |
| `library.smartViewTagsLabel` | `Tags` |
| `library.smartViewTagModeLabel` | `Tag match` |
| `library.smartViewTagModeAny` | `Any` |
| `library.smartViewTagModeAll` | `All` |
| `library.smartViewNoTagsHint` | `Create a tag on any notebook to filter by #tags.` |
| `library.smartViewStarredLabel` | `Starred` |
| `library.smartViewStarredAny` | `Any` |
| `library.smartViewStarredOnly` | `Starred only` |
| `library.smartViewUnstarredOnly` | `Unstarred only` |
| `library.smartViewDateFieldLabel` | `Date` |
| `library.smartViewDateAny` | `Any time` |
| `library.smartViewDateEdited` | `Last edited` |
| `library.smartViewDateCreated` | `Created` |
| `library.smartViewDatePresetLabel` | `Range` |
| `library.smartViewDateToday` | `Today` |
| `library.smartViewDateLast7d` | `Last 7 days` |
| `library.smartViewDateLast30d` | `Last 30 days` |
| `library.smartViewDateCustom` | `Custom` |
| `library.smartViewDateFrom` | `From` |
| `library.smartViewDateTo` | `To` |
| `library.smartViewDateRangeError` | `Start date must be on or before end date.` |
| `library.smartViewMatchCountOne` | `1 notebook matches` |
| `library.smartViewMatchCount` | `{count} notebooks match` |
| `library.smartViewPredicateRequired` | `Choose at least one filter condition to save.` |
| `library.emptySmartViewTitle` | `No matching notebooks` |
| `library.emptySmartViewBody` | `No notebooks match this Smart View filter right now.` |
| `library.undoCreateSmartView` | `Create smart view` |
| `library.undoUpdateSmartView` | `Update smart view` |
| `library.undoRenameSmartView` | `Rename smart view` |
| `library.undoDeleteSmartView` | `Delete smart view` |
| `newNotebook.title` | `New notebook` |
| `newNotebook.nameLabel` | `Title` |
| `newNotebook.namePlaceholder` | `Organic Chemistry Notes` |
| `newNotebook.coverLabel` | `Cover` |
| `newNotebook.paperLabel` | `Paper` |
| `newNotebook.templateLabel` | `Template` |
| `newNotebook.sizeLabel` | `Page size` |
| `newNotebook.folderLabel` | `Folder` |
| `newNotebook.createCta` | `Create notebook` |
| `paper.white` | `White` |
| `paper.ivory` | `Ivory` |
| `paper.mist` | `Mist` |
| `paper.slate` | `Slate` |
| `paper.oled` | `OLED` |
| `template.lined` | `Lined` |
| `template.grid` | `Grid` |
| `template.dot` | `Dot` |
| `template.blank` | `Blank` |
| `template.cornell` | `Cornell` |
| `template.isometric` | `Isometric` |
| `template.music` | `Music` |
| `template.planner` | `Planner` |
| `pageSize.a4` | `A4` |
| `pageSize.letter` | `Letter` |
| `pageSize.widescreen` | `16:9` |
| `pageSize.a5` | `A5` |
| `pageSize.square` | `Square` |
| `pageSize.custom` | `Custom…` |
| `pageSize.pdfOriginal` | `PDF original ({w} × {h} pt)` |
| `pageSize.widthLabel` | `Width` |
| `pageSize.heightLabel` | `Height` |
| `pageSize.unitLabel` | `Unit` |
| `pageSize.unitMm` | `mm` |
| `pageSize.unitIn` | `in` |
| `pageSize.unitPt` | `pt` |
| `pageSize.invalidDimension` | `Enter a width and height between 1 in (72 pt) and 40 in (2880 pt).` |
| `pageSize.orientationLabel` | `Orientation` |
| `pageSize.portrait` | `Portrait` |
| `pageSize.landscape` | `Landscape` |
| `editor.toolsLabel` | `Writing tools` |
| `editor.toolPen` | `Pen` |
| `editor.toolBallpoint` | `Ballpoint` |
| `editor.toolFountain` | `Fountain` |
| `editor.toolFineliner` | `Fineliner` |
| `editor.toolHighlighter` | `Highlighter` |
| `editor.toolEraser` | `Eraser` |
| `editor.toolLasso` | `Lasso` |
| `editor.toolShapes` | `Shapes` |
| `editor.toolText` | `Text box` |
| `editor.toolImage` | `Insert image` |
| `editor.previousTool` | `Switch back to previous tool` |
| `editor.toggleToolLock` | `Keep tool selected` |
| `editor.toolLockedLabel` | `{label}, locked` |
| `editor.toolLockedAnnounce` | `{tool} locked` |
| `editor.toolUnlockedAnnounce` | `{tool} unlocked` |
| `editor.undo` | `Undo` |
| `editor.redo` | `Redo` |
| `editor.addPage` | `Add page` |
| `editor.recordAudio` | `Record audio` |
| `editor.shareExport` | `Share & export` |
| `editor.focusMode` | `Focus mode` |
| `editor.exitFocus` | `Show toolbar` |
| `editor.more` | `More options` |
| `editor.moreGroupTools` | `Tools` |
| `editor.moreGroupPage` | `Page` |
| `editor.moreGroupShare` | `Share` |
| `editor.dockToolbar` | `Toolbar dock` |
| `editor.dockTop` | `Top` |
| `editor.dockBottom` | `Bottom` |
| `editor.dockLeft` | `Left` |
| `editor.dockRight` | `Right` |
| `editor.radialPalette` | `Open radial palette` |
| `editor.pencilOnly` | `Apple Pencil only` |
| `editor.paperTemplate` | `Paper & template` |
| `editor.findInNotebook` | `Find in notebook` |
| `editor.zoomLabel` | `Zoom` |
| `editor.zoomFit` | `Fit width` |
| `editor.expandRightMargin` | `Expand right margin (+50%)` |
| `editor.marginShrinkWarn` | `Turning off the expanded margin hides notes drawn in the margin area until you turn it back on.` |
| `editor.pageIndicator` | `{current} of {total}` |
| `editor.pageIndicatorA11y` | `{current} of {total}, page navigator` |
| `editor.pageIndicatorZoomA11y` | `{current} of {total} · {zoom}%, page navigator` |
| `editor.backToPage` | `Back to page {page}` |
| `editor.addPageEndCard` | `Add new page` |
| `editor.chooseTemplate` | `Choose template…` |
| `editor.pullToAddPage` | `Pull to add page` |
| `editor.releaseToAddPage` | `Release to add page` |
| `editor.notFound` | `Notebook not found` |
| `editor.toggleEraser` | `Toggle eraser` |
| `editor.toolOptions` | `Tool options` |
| `editor.colorPalette` | `Color palette` |
| `editor.applyPreset` | `Apply preset {n}` |
| `editor.nextPreset` | `Next preset or color` |
| `editor.widthDecrease` | `Decrease stroke width` |
| `editor.widthIncrease` | `Increase stroke width` |
| `editor.radialClose` | `Close radial palette` |
| `editor.puckCorner` | `Focus puck corner` |
| `editor.puckCornerAuto` | `Automatic` |
| `editor.puckCornerTopLeft` | `Top left` |
| `editor.puckCornerTopRight` | `Top right` |
| `editor.puckCornerBottomLeft` | `Bottom left` |
| `editor.puckCornerBottomRight` | `Bottom right` |
| `editor.contextMenu` | `Canvas menu` |
| `editor.insertTextBox` | `Insert text box` |
| `editor.insertImage` | `Insert image` |
| `editor.moreWithStatus` | `More options, {status}` |
| `editor.moreGroupHelp` | `Help` |
| `editor.zoomOut` | `Zoom out` |
| `editor.zoomIn` | `Zoom in` |
| `editor.focusPuckMenu` | `Focus mode actions` |
| `editor.utilityActions` | `Document actions` |
| `editor.zoom100` | `Actual size` |
| `editor.pageNext` | `Next page` |
| `editor.pagePrev` | `Previous page` |
| `editor.pageLabel` | `Page {current} of {total}` |
| `editor.canvasLabel` | `Notebook canvas` |
| `editor.controlsLabel` | `Document controls` |
| `editor.undoAnnounce` | `Undid {label}` |
| `editor.redoAnnounce` | `Redid {label}` |
| `editor.historyTyping` | `typing` |
| `editor.opening` | `Opening notebook…` |
| `editor.closedTrashed` | `Notebook moved to Trash` |
| `editor.closedPurged` | `Notebook permanently deleted` |
| `editor.pageUnavailableAnnounce` | `This page isn't ready. Your writing was not recorded.` |
| `editor.pageUnavailableTitle` | `This page can't be written on yet` |
| `editor.pageUnavailableBody` | `Nothing you write here is saved. Scroll away and back, or reopen the notebook.` |
| `editor.pageInkLabel` | `Handwriting` |
| `editor.strokeLabel` | `stroke` |
| `editor.actionNone` | `None` |
| `editor.laserPointer` | `Laser pointer` |
| `editor.present` | `Present` |
| `editor.exitPresentation` | `Exit presentation` |
| `editor.presentationOn` | `Presentation mode on. Toolbar hidden.` |
| `editor.presentationOff` | `Presentation mode off.` |
| `editor.undoRepeatHud` | `Undo ×{count}` |
| `editor.redoRepeatHud` | `Redo ×{count}` |
| `editor.panHold` | `Hold to pan page` |
| `editor.scribbleEraseLabel` | `scribble erase` |
| `editor.toolPencil` | `Pencil` |
| `editor.toolTape` | `Study Tape` |
| `editor.tapeToggle` | `Reveal or hide tape` |
| `editor.tapeRevealAll` | `Reveal all tape` |
| `editor.tapeHideAll` | `Hide all tape` |
| `editor.tapeRevealed` | `Tape revealed` |
| `editor.tapeHidden` | `Tape hidden` |
| `editor.tapeOptionsHint` | `Tap a strip to reveal or hide it.` |
| `editor.zoomBox` | `Zoom box` |
| `editor.zoomBoxClose` | `Close zoom box` |
| `editor.zoomBoxNewLine` | `New line` |
| `editor.zoomBoxPreviousLine` | `Previous line` |
| `editor.zoomBoxBack` | `Move frame left` |
| `editor.zoomBoxAdvance` | `Move frame right` |
| `editor.zoomBoxMagnification` | `Magnification` |
| `editor.zoomBoxAutoAdvance` | `Auto-advance` |
| `editor.zoomBoxFrame` | `Writing frame` |
| `editor.elements` | `Elements` |
| `hud.toggleTitle` | `Show or hide diagnostics HUD` |
| `hud.title` | `Diagnostics` |
| `hud.frameRate` | `Frame rate` |
| `hud.moves` | `Pointer moves` |
| `hud.coalesced` | `Coalesced per move` |
| `hud.predicted` | `Predicted per move` |
| `hud.moveTime` | `Move time p95 / max` |
| `hud.wetTime` | `Wet ink p95` |
| `hud.tiles` | `Tile memory` |
| `hud.pen` | `Pen` |
| `hud.noPen` | `No pen input yet` |
| `hud.hzValue` | `{value} Hz` |
| `hud.msPair` | `{p95} / {max} ms` |
| `hud.mbValue` | `{value} MB` |
| `hud.penPose` | `pressure {pressure} · altitude {altitude}° · azimuth {azimuth}° · twist {twist}°` |
| `hud.contactSize` | `{w} × {h} pt` |
| `hud.touchDetails` | `Touch details` |
| `hud.touchRow` | `{type} {id} · {claim} · {size} · {duration} ms` |
| `hud.lastGesture` | `Last gesture: {gesture}` |
| `hud.claimPalm` | `palm` |
| `hud.claimPen` | `pen` |
| `hud.claimDraw` | `draw` |
| `hud.claimScroll` | `scroll` |
| `hud.claimNothing` | `ignored` |
| `hud.claimGesture` | `gesture` |
| `hud.cadence` | `Display cadence` |
| `hud.frameTime` | `Frame time p50 / p95 / max` |
| `hud.msTriple` | `{p50} / {p95} / {max} ms` |
| `hud.overBudget` | `Frames over 20 ms` |
| `hud.ofLimit` | `{value} / {limit}` |
| `hud.prediction` | `Prediction` |
| `hud.predictOn` | `on ({samples}/{ms} ms)` |
| `hud.predictOff` | `off` |
| `hud.pageDocs` | `Open page docs` |
| `hud.penTilt` | `tilt X {x}° · Y {y}°` |
| `toolOptions.penTitle` | `Pen options` |
| `toolOptions.curatedColors` | `Curated` |
| `toolOptions.colorBlindSafe` | `Color-blind safe` |
| `toolOptions.customColor` | `Custom` |
| `toolOptions.width` | `Stroke width` |
| `toolOptions.penSmoothing` | `Pen smoothing` |
| `toolOptions.nibAngle` | `Nib angle` |
| `toolOptions.adaptivePreview` | `Paper preview` |
| `toolOptions.previewLight` | `Light` |
| `toolOptions.previewDark` | `Dark` |
| `toolOptions.favoritePresets` | `Favorite presets` |
| `toolOptions.savePreset` | `Save current` |
| `toolOptions.managePresets` | `Manage presets` |
| `toolOptions.eraserStroke` | `Whole stroke` |
| `toolOptions.eraserPrecise` | `Precise` |
| `toolOptions.eraserHighlighterOnly` | `Highlighter only` |
| `toolOptions.eraserAutoDeselect` | `Return to previous tool after lifting` |
| `toolOptions.highlighterStraight` | `Hold to snap straight line` |
| `toolOptions.lassoFilterTitle` | `Include in selection` |
| `toolOptions.clearPage` | `Clear page` |
| `toolOptions.highlighterTitle` | `Highlighter options` |
| `toolOptions.eraserTitle` | `Eraser options` |
| `toolOptions.shapesTitle` | `Shapes options` |
| `toolOptions.penType` | `Pen type` |
| `toolOptions.nibAuto` | `Auto (tilt/barrel roll)` |
| `toolOptions.eraserSize` | `Eraser size` |
| `toolOptions.usbcPressure` | `Velocity width active for USB-C Pencil` |
| `toolOptions.drawsBehindInk` | `Draws behind ink` |
| `toolOptions.hexLabel` | `Hex color` |
| `toolOptions.pipette` | `Pick color from page` |
| `toolOptions.shapeHoldSnap` | `Hold to snap with any pen` |
| `toolOptions.shapeAngleLock` | `Snap angle lock` |
| `toolOptions.clearPageConfirmTitle` | `Clear this page?` |
| `toolOptions.clearPageConfirmBody` | `Removes all strokes and items from this page. You can undo this.` |
| `toolOptions.widthValue` | `{value} points` |
| `toolOptions.presetLabel` | `Preset {n}` |
| `toolOptions.presetUpdate` | `Update from current` |
| `toolOptions.presetRename` | `Rename` |
| `toolOptions.presetRemove` | `Remove` |
| `toolOptions.eraseLabel` | `Erase` |
| `toolOptions.shapeLabel` | `Shape` |
| `toolOptions.moveUp` | `Move up` |
| `toolOptions.moveDown` | `Move down` |
| `toolOptions.addCustomColor` | `Save custom color` |
| `toolOptions.colorSquare` | `Lightness and chroma` |
| `toolOptions.colorHue` | `Hue` |
| `toolOptions.strokePreview` | `Stroke preview` |
| `toolOptions.lassoTitle` | `Lasso` |
| `toolOptions.lassoDescription` | `Draw around ink, text, or images to transform or convert` |
| `toolOptions.lassoHandwriting` | `Handwriting` |
| `toolOptions.lassoTypedText` | `Typed text` |
| `toolOptions.lassoImages` | `Images` |
| `toolOptions.textFont` | `Font Family` |
| `toolOptions.textSize` | `Default Size` |
| `toolOptions.textColor` | `Default Color` |
| `toolOptions.textWidthMode` | `Width` |
| `toolOptions.textAutoWidth` | `Auto-width` |
| `toolOptions.textFixedWidth` | `Fixed-width` |
| `toolOptions.presetAdd` | `Save current pen as preset` |
| `toolOptions.presetAddHighlighter` | `Save current highlighter as preset` |
| `toolOptions.presetAriaLabel` | `{name}: {pen}, {color}, {width}` |
| `toolOptions.presetMoreDetail` | `{pen} · {width}` |
| `toolOptions.presetCustomColor` | `custom color` |
| `toolOptions.presetSavedAnnounce` | `Saved as preset {n}` |
| `toolOptions.presetDuplicateAnnounce` | `Already saved as preset {n}` |
| `toolOptions.shapeAutoFill` | `Auto-fill closed shapes` |
| `toolOptions.lineStyle` | `Line style` |
| `toolOptions.lineSolid` | `Solid` |
| `toolOptions.lineDashed` | `Dashed` |
| `toolOptions.lineDotted` | `Dotted` |
| `toolOptions.presetAriaLabelStyled` | `{name}: {pen}, {lineStyle}, {color}, {width}` |
| `toolOptions.presetMoreDetailStyled` | `{pen} · {lineStyle} · {width}` |
| `color.obsidian` | `Obsidian` |
| `color.graphite` | `Graphite` |
| `color.lavender` | `Lavender` |
| `color.indigo` | `Royal Indigo` |
| `color.cobalt` | `Cobalt Blue` |
| `color.teal` | `Deep Teal` |
| `color.forest` | `Forest Green` |
| `color.ochre` | `Warm Ochre` |
| `color.sienna` | `Burnt Sienna` |
| `color.crimson` | `Crimson` |
| `color.plum` | `Berry Plum` |
| `color.espresso` | `Espresso` |
| `color.black` | `OI Black` |
| `color.orange` | `OI Orange` |
| `color.skyBlue` | `OI Sky Blue` |
| `color.bluishGreen` | `OI Bluish Green` |
| `color.yellow` | `OI Ochre Yellow` |
| `color.blue` | `OI Deep Blue` |
| `color.vermilion` | `OI Vermilion` |
| `color.reddishPurple` | `OI Reddish Purple` |
| `color.highlighterYellow` | `Sunbeam Yellow` |
| `color.highlighterLavender` | `Lavender Glow` |
| `color.mint` | `Mint Leaf` |
| `color.sky` | `Sky Mist` |
| `color.peach` | `Peach Coral` |
| `color.rose` | `Rose Quartz` |
| `selection.cut` | `Cut` |
| `selection.copy` | `Copy` |
| `selection.duplicate` | `Duplicate` |
| `selection.recolor` | `Recolor` |
| `selection.convertToText` | `Convert to text` |
| `selection.shareImage` | `Share as image` |
| `selection.moveToPage` | `Move to page…` |
| `selection.delete` | `Delete` |
| `selection.crop` | `Crop image` |
| `selection.resetCrop` | `Reset crop` |
| `selection.paste` | `Paste` |
| `selection.selectAll` | `Select all` |
| `selection.cancel` | `Cancel selection gesture` |
| `selection.clear` | `Clear selection` |
| `selection.select` | `Select` |
| `selection.nudge` | `Nudge` |
| `selection.moveHere` | `Move here` |
| `selection.rotateLeft` | `Rotate left 90°` |
| `selection.rotateRight` | `Rotate right 90°` |
| `selection.size` | `Size` |
| `selection.sizeAndStyle` | `Size and style` |
| `selection.sizeValue` | `{value}%` |
| `selection.widthValue` | `{value} pt` |
| `selection.editShape` | `Edit shape` |
| `selection.shapeEditFailed` | `Couldn't edit that shape` |
| `selection.nodeLabel` | `Shape point {index}` |
| `selection.arrowheads` | `Arrowheads` |
| `selection.arrowStart` | `Start arrowhead` |
| `selection.arrowEnd` | `End arrowhead` |
| `selection.more` | `More selection actions` |
| `selection.region` | `Selection` |
| `selection.barLabel` | `Selection actions` |
| `selection.convertToTextLabel` | `Text` |
| `selection.moveToPageTitle` | `Move to page` |
| `selection.page` | `Page` |
| `selection.moveToPageConfirm` | `Move` |
| `selection.degrees` | `{value}°` |
| `selection.cleared` | `Selection cleared` |
| `selection.moveHerePrompt` | `Tap where the selection should go` |
| `selection.pasteSkipped` | `Some items could not be pasted into this notebook` |
| `selection.pasteFailed` | `Couldn't paste` |
| `selection.nothingToPaste` | `Nothing to paste` |
| `selection.vertexPrompt` | `Tap where the point should go` |
| `selection.bringForward` | `Bring forward` |
| `selection.sendBackward` | `Send backward` |
| `selection.cropShrink` | `Shrink crop` |
| `selection.cropExpand` | `Expand crop` |
| `selection.filterStudyTape` | `Study Tape` |
| `selection.addToElements` | `Add to Elements` |
| `selection.fill` | `Fill shape` |
| `selection.lineSolid` | `Solid line` |
| `selection.lineDashed` | `Dashed line` |
| `selection.lineDotted` | `Dotted line` |
| `text.formatDone` | `Done` |
| `text.formatBar` | `Text formatting` |
| `text.bold` | `Bold` |
| `text.italic` | `Italic` |
| `text.underline` | `Underline` |
| `text.strike` | `Strikethrough` |
| `text.blockStyle` | `Text style` |
| `text.heading1` | `Heading 1` |
| `text.heading2` | `Heading 2` |
| `text.heading3` | `Heading 3` |
| `text.body` | `Body` |
| `text.listBullet` | `Bulleted list` |
| `text.listNumbered` | `Numbered list` |
| `text.listCheck` | `Checklist` |
| `text.face` | `Font` |
| `text.faceInter` | `Inter` |
| `text.faceNewsreader` | `Newsreader` |
| `text.faceMono` | `JetBrains Mono` |
| `text.faceHand` | `Patrick Hand` |
| `text.size` | `Text size` |
| `text.sizeDecrease` | `Smaller text` |
| `text.sizeIncrease` | `Larger text` |
| `text.color` | `Text colour` |
| `text.insertBox` | `Insert text box` |
| `text.linkOpen` | `Open link` |
| `text.linkPrompt` | `Open this link?` |
| `text.moveHandle` | `Move text box` |
| `text.resizeStart` | `Resize text box from the left` |
| `text.resizeEnd` | `Resize text box from the right` |
| `text.handleArmed` | `Handle selected. Tap where to place it.` |
| `text.deletedElsewhere` | `This text box was deleted on another device.` |
| `text.cannotEdit` | `This text box was made by a newer version and can't be edited here.` |
| `image.insertedAnnounce` | `Image inserted` |
| `image.croppedAnnounce` | `Image cropped` |
| `image.cropHandleNW` | `Crop handle, top left` |
| `image.cropHandleN` | `Crop handle, top` |
| `image.cropHandleNE` | `Crop handle, top right` |
| `image.cropHandleE` | `Crop handle, right` |
| `image.cropHandleSE` | `Crop handle, bottom right` |
| `image.cropHandleS` | `Crop handle, bottom` |
| `image.cropHandleSW` | `Crop handle, bottom left` |
| `image.cropHandleW` | `Crop handle, left` |
| `pages.title` | `Page navigator` |
| `pages.openNavigator` | `Open navigator` |
| `pages.change` | `Change…` |
| `pages.tabPages` | `Pages` |
| `pages.tabOutlines` | `Outlines` |
| `pages.tabBookmarks` | `Bookmarks` |
| `pages.insertBefore` | `Insert page before` |
| `pages.insertAfter` | `Insert page after` |
| `pages.duplicatePage` | `Duplicate page` |
| `pages.moveUp` | `Move up` |
| `pages.moveDown` | `Move down` |
| `pages.rotate` | `Rotate 90°` |
| `pages.bookmark` | `Bookmark page` |
| `pages.removeBookmark` | `Remove bookmark` |
| `pages.deletePage` | `Delete page` |
| `pages.applyCurrent` | `This page` |
| `pages.applyAll` | `All pages` |
| `pages.applyDefault` | `New page default` |
| `pages.tabCustom` | `Custom` |
| `pages.customTemplateMissingFallback` | `Custom template was unavailable. Using Lined paper instead.` |
| `pages.insertPdf` | `Insert PDF…` |
| `pages.applyScopeLabel` | `Apply to` |
| `pages.paperCaption` | `Ink adapts automatically on dark paper without changing your saved strokes. Imported PDFs keep their printed colors.` |
| `pages.tabProcedural` | `Built-in` |
| `pages.spacingLabel` | `Line spacing` |
| `pages.spacingNarrow` | `Narrow (28 pt)` |
| `pages.spacingCollege` | `College (34 pt)` |
| `pages.spacingWide` | `Wide (42 pt)` |
| `pages.showMarginLine` | `Margin line` |
| `pages.lineColorLabel` | `Line contrast` |
| `pages.lineColorDefault` | `Default` |
| `pages.lineColorSubtle` | `Subtle` |
| `pages.lineColorStrong` | `Strong` |
| `pages.marginRight50Hint` | `Adds 50% blank annotation space to the right of this page or PDF slide.` |
| `pages.marginShrinkTitle` | `Turn off expanded right margin?` |
| `pages.marginShrinkConfirm` | `Turn off margin` |
| `pages.importCustomTemplate` | `Import image or PDF page` |
| `pages.customTemplateNameLabel` | `Template name` |
| `pages.deleteCustomTemplate` | `Remove template` |
| `pages.customTemplateTooLarge` | `Choose an image 20 MB or smaller.` |
| `pages.customTemplateInvalidType` | `Choose a PNG, JPEG, WebP, GIF, or HEIC image.` |
| `pages.emptyCustomTemplates` | `No custom templates saved on this iPad yet.` |
| `pages.expandGrid` | `Expand to grid view` |
| `pages.collapseGrid` | `Back to drawer` |
| `pages.closeNavigator` | `Close page navigator` |
| `pages.goToPage` | `Go to page…` |
| `pages.goToPageInputLabel` | `Page number (1–{total})` |
| `pages.goToPageCta` | `Go` |
| `pages.actionsForPage` | `Actions for page {page}` |
| `pages.activeBadge` | `Current` |
| `pages.movedBefore` | `Moved page {from} before page {to}` |
| `pages.movedAfter` | `Moved page {from} after page {to}` |
| `pages.jumpedToPage` | `Jumped to page {page}` |
| `pages.jumpedToOutline` | `Jumped to page {page}: {title}` |
| `pages.reorderPage` | `Reorder page` |
| `pages.duplicateFailed` | `Couldn't duplicate page. Try again.` |
| `pages.bookmarkLabelTitle` | `Bookmark label` |
| `pages.bookmarkLabelPlaceholder` | `Add a short label…` |
| `pages.bookmarkRowNamed` | `{page} · {label}` |
| `pages.emptyBookmarksTitle` | `No bookmarked pages` |
| `pages.emptyBookmarksBody` | `Bookmark important pages from the page menu to jump back quickly.` |
| `pages.emptyOutlinesTitle` | `No outline entries` |
| `pages.emptyOutlinesBody` | `Outlines appear here when a PDF includes a table of contents.` |
| `pages.selectHint` | `Select pages to duplicate, export, or delete` |
| `pages.cardLabelBookmarked` | `{page}, bookmarked` |
| `pages.cardLabelBookmarkedNamed` | `{page}, bookmarked: {label}` |
| `pages.defaultUpdated` | `New pages in this notebook will use {template} on {paper}.` |
| `pages.customTemplateRemoved` | `Removed custom template “{name}”.` |
| `pages.pageSizeShrinkTitle` | `Shrink page size?` |
| `pages.pageSizeShrinkBody` | `Content outside the smaller page size will be hidden until you enlarge the page again.` |
| `pages.pageSizeShrinkConfirm` | `Resize anyway` |
| `audio.recording` | `Recording` |
| `audio.linkingInk` | `Your writing is linked to this audio` |
| `audio.paused` | `Paused` |
| `audio.stop` | `Stop recording` |
| `audio.skipBack` | `Back 15 seconds` |
| `audio.skipForward` | `Forward 15 seconds` |
| `audio.tapInkHint` | `Tap any handwritten stroke to jump to that moment` |
| `audio.savedToast` | `Saved {title} · {duration}` |
| `audio.backgroundSavedToast` | `Saved {duration} of audio before you left the app.` |
| `audio.resumeBannerTitle` | `Recording paused when you left the app` |
| `audio.resumeBannerBody` | `Everything up to that point is saved.` |
| `audio.resumeBannerCta` | `Resume recording` |
| `audio.reloadedBannerTitle` | `Recording stopped when NotEnoughNotes reloaded` |
| `audio.reloadedBannerBody` | `Everything recorded before that is saved.` |
| `audio.micPermissionDenied` | `Microphone is blocked for this site. In Safari, tap aA → Website Settings → Microphone → Allow.` |
| `audio.recordings` | `Recordings` |
| `audio.controlsLabel` | `Audio recording controls` |
| `audio.playerLabel` | `Audio playback controls` |
| `audio.defaultTitle` | `Recording {index}` |
| `audio.pause` | `Pause` |
| `audio.resume` | `Resume` |
| `audio.play` | `Play` |
| `audio.speedLabel` | `{rate}×, playback speed` |
| `audio.scrubberLabel` | `Playback position` |
| `audio.renameRecording` | `Rename recording` |
| `audio.deleteRecording` | `Delete recording` |
| `audio.deleteConfirmTitle` | `Delete "{title}"?` |
| `audio.deleteConfirmBody` | `Moves to Trash for 30 days. Ink stays on the page.` |
| `audio.startedAnnounce` | `Recording started` |
| `audio.pausedAnnounce` | `Recording paused` |
| `audio.stoppedAnnounce` | `Recording stopped` |
| `audio.resumedAnnounce` | `Recording resumed` |
| `audio.playbackPausedAnnounce` | `Playback paused` |
| `audio.notSavingCaption` | `Not saving` |
| `audio.saveWarningQuota` | `Storage is full — audio not saving. Free up space on this iPad.` |
| `audio.saveWarningError` | `Cannot save audio — retrying` |
| `audio.pendingCapToast` | `Stopped after 30 minutes of unsaved audio. Earlier audio was kept.` |
| `audio.partialSaveErrorToast` | `Saved {duration} of {title} — latest audio could not be saved.` |
| `audio.saveErrorToast` | `Could not save this recording. Check the microphone and try again.` |
| `audio.nothingRecordedToast` | `Nothing was recorded. Check the microphone and try again.` |
| `audio.micBlockedTitle` | `Microphone access is blocked` |
| `audio.howToFix` | `How to fix` |
| `audio.micHelpTitle` | `Allow microphone access` |
| `audio.micHelpSafariHeading` | `In Safari` |
| `audio.micHelpSafariStep1` | `Tap aA (Page Settings) in the address bar.` |
| `audio.micHelpSafariStep2` | `Tap Website Settings → Microphone → Allow, then reload.` |
| `audio.micHelpSettingsHeading` | `In iPad Settings (Safari & Home Screen app)` |
| `audio.micHelpSettingsStep1` | `Open Settings → Apps → Safari → Settings for Websites → Microphone and choose Allow or Ask.` |
| `audio.micHelpSettingsStep2` | `If you opened NotEnoughNotes from the Home Screen, also open this site once in Safari and allow Microphone in Website Settings.` |
| `audio.micInUseTitle` | `Microphone is in use` |
| `audio.micInUse` | `The microphone is being used by another app. Close it and try again.` |
| `audio.micMissingTitle` | `No microphone found` |
| `audio.micMissing` | `No microphone found. Connect or enable one and try again.` |
| `audio.recordingUnsupportedTitle` | `Recording isn’t supported here` |
| `audio.recordingUnsupported` | `This browser can’t record audio. Open NotEnoughNotes in Safari to record.` |
| `audio.startFailed` | `Couldn’t start recording. Try again.` |
| `audio.tryAgain` | `Try again` |
| `audio.recorderErrorSavedToast` | `Recording stopped. Audio up to {duration} is saved.` |
| `audio.dismissTapHint` | `Dismiss tip` |
| `audio.recordingInNotebook` | `Recording in {title}` |
| `audio.backToNotebook` | `Back to {title}` |
| `audio.focusBadgeRecordingLabel` | `Recording, {duration}, Audio recording controls` |
| `audio.focusBadgePausedLabel` | `Recording paused, {duration}, Audio recording controls` |
| `audio.closePlayer` | `Close player` |
| `audio.scrubberHelp` | `Left or Right Arrow moves 5 seconds; Shift plus Arrow, Page Up or Page Down moves 15 seconds; Home and End jump to start or end.` |
| `audio.recordingsPillLabel` | `Recordings, {count}` |
| `search.filterAll` | `All ({count})` |
| `search.filterNotebooks` | `Notebooks ({count})` |
| `search.filterTextPdf` | `Typed & PDF ({count})` |
| `search.filterHandwriting` | `Handwriting ({count})` |
| `search.groupNotebooks` | `Notebooks` |
| `search.groupTextPdf` | `Typed text & PDFs` |
| `search.groupHandwriting` | `Handwriting` |
| `search.indexing` | `Updating search index…` |
| `search.hwrOptInPrompt` | `Download the on-device English model ({size}) to search handwriting offline.` |
| `search.inNotePlaceholder` | `Find in notebook…` |
| `search.hitCount` | `{current} of {total}` |
| `search.pageBadge` | `Page {page}` |
| `search.sourceTyped` | `Typed` |
| `search.sourcePdf` | `PDF` |
| `search.sourceHandwriting` | `Handwriting` |
| `search.filterLabel` | `Show matches from` |
| `search.partialMatches` | `No result has every word. Showing partial matches.` |
| `search.emptyHwrHint` | `Download the handwriting model to include handwritten notes in search.` |
| `search.resultsAnnounce` | `{count} matches found across {notebooks} notebooks` |
| `search.resultsAnnounceOne` | `1 match found in 1 notebook` |
| `search.resultsAnnounceOneNotebook` | `{count} matches found in 1 notebook` |
| `search.noMatches` | `0 matches` |
| `search.prevMatch` | `Previous match` |
| `search.nextMatch` | `Next match` |
| `search.closeFind` | `Close find` |
| `recognition.downloadFailed` | `The handwriting model could not be downloaded. Nothing was saved.` |
| `recognition.downloadOffline` | `You are offline. Connect to the internet to download the model.` |
| `recognition.modelMissing` | `The handwriting model is no longer on this iPad. Download it again to keep recognizing.` |
| `recognition.removeTitle` | `Remove handwriting model?` |
| `recognition.removeBody` | `Handwriting will no longer be searchable or convertible until you download the model again. Your ink stays as it is.` |
| `recognition.removeFailed` | `The handwriting model could not be fully removed. Try again.` |
| `recognition.convertNeedsModel` | `Convert to text uses the on-device English handwriting model. Download it once to continue.` |
| `recognition.converting` | `Recognizing handwriting…` |
| `recognition.previewLabel` | `Recognized text` |
| `recognition.convertApply` | `Convert` |
| `recognition.convertFailed` | `The ink could not be converted. It is unchanged.` |
| `recognition.nothingToConvert` | `No handwriting was recognized in the selection.` |
| `recognition.convertDone` | `Converted to text` |
| `sync.off` | `Sync is off` |
| `sync.turnOn` | `Turn on sync` |
| `sync.synced` | `Synced` |
| `sync.syncedA11y` | `Synced, sync details` |
| `sync.syncing` | `Syncing…` |
| `sync.syncingA11y` | `Syncing…, sync details` |
| `sync.offlineEmpty` | `Offline` |
| `sync.offlineOne` | `Offline · 1 change saved on this iPad` |
| `sync.offlineMany` | `Offline · {count} changes saved on this iPad` |
| `sync.offlineA11y` | `Offline, sync details` |
| `sync.reconnect` | `Reconnect Google Drive` |
| `sync.reconnectShort` | `Reconnect` |
| `sync.reconnectShortA11y` | `Reconnect, Google Drive` |
| `sync.reconnectBannerTitle` | `Google Drive needs a quick reconnect` |
| `sync.reconnectBannerBody` | `All changes saved on this iPad. Keep writing — tap below when you are ready to back up again.` |
| `sync.error` | `Sync needs attention` |
| `sync.errorShort` | `Sync issue` |
| `sync.errorShortA11y` | `Sync issue, sync needs attention, sync details` |
| `sync.errorA11y` | `Sync needs attention, sync details` |
| `sync.errorBody` | `Your notes stay safe on this iPad. Google Drive couldn't finish backing up right now.` |
| `sync.savedOnIpad` | `All changes saved on this iPad` |
| `sync.backedUpAt` | `Backed up to Google Drive {time}` |
| `sync.syncNow` | `Sync now` |
| `sync.syncSettings` | `Sync settings` |
| `sync.details` | `Details` |
| `sync.viewPending` | `View pending` |
| `sync.signOut` | `Sign out` |
| `sync.signOutConfirmTitle` | `Sign out of Google Drive?` |
| `sync.signOutConfirmBody` | `Your notes stay on this iPad. Sync stops until you sign in again.` |
| `sync.exportPdfBackups` | `Export PDF backups` |
| `sync.connectTitle` | `Sync with your Google Drive` |
| `sync.connectLead` | `Keep your notebooks backed up and synced across iPads using your own Google Drive — free, private, and ready whenever you are offline.` |
| `sync.connectBulletOwnTitle` | `Your own NotEnoughNotes folder` |
| `sync.connectBulletOwn` | `Stored in a visible NotEnoughNotes folder in your Google Drive.` |
| `sync.connectBulletScopeTitle` | `Only files this app creates` |
| `sync.connectBulletScope` | `Only accesses files this app creates — never your other Drive files.` |
| `sync.connectBulletOfflineTitle` | `Works without a connection` |
| `sync.connectBulletOffline` | `Keeps every change on this iPad right away and merges cleanly when you are back online.` |
| `sync.connectCta` | `Connect Google Drive` |
| `sync.connectSkip` | `Not now — keep on this iPad` |
| `sync.restoreFromDrive` | `Restore from Google Drive` |
| `sync.panelTitle` | `Google Drive sync` |
| `sync.accountMergeHeading` | `Switch Google account?` |
| `sync.accountMergeTitle` | `Merge this iPad's notes into {email}'s Google Drive?` |
| `sync.accountMergeBody` | `Nothing is deleted. Choosing Cancel keeps sync turned off.` |
| `sync.accountMergeCta` | `Merge` |
| `sync.missingPermissionHeading` | `Folder permission needed` |
| `sync.missingPermissionTitle` | `NotEnoughNotes needs access to its own Drive folder` |
| `sync.missingPermissionBody` | `It can only see files NotEnoughNotes creates, never the rest of your Drive.` |
| `sync.tryAgain` | `Try again` |
| `sync.retryNow` | `Retry now` |
| `sync.driveFullBadge` | `Storage full` |
| `sync.driveFullTitle` | `Your Google Drive is full` |
| `sync.driveFullBody` | `Your notes stay safe on this iPad. Free up space in Google Drive so backups can resume.` |
| `sync.driveFullCta` | `Manage Google Drive storage` |
| `sync.folderTrashed` | `Your NotEnoughNotes folder is in Google Drive's trash` |
| `sync.folderDeleted` | `Your NotEnoughNotes folder was deleted from Google Drive` |
| `sync.folderRestore` | `Restore it` |
| `sync.folderUseNew` | `Use a new folder` |
| `sync.updateRequired` | `Update NotEnoughNotes to sync` |
| `sync.notebookUpdateRequired` | `Update NotEnoughNotes to sync this notebook` |
| `sync.quarantinedTitle` | `Part of "{title}" couldn't sync cleanly` |
| `sync.quarantinedBody` | `Nothing on this iPad was lost. NotEnoughNotes will retry automatically.` |
| `sync.movedToTrashToast` | `{title} was moved to Trash on another device` |
| `sync.versionsTitle` | `Version history` |
| `sync.versionsOnIpad` | `On this iPad` |
| `sync.versionsOnDrive` | `On Google Drive` |
| `sync.restoreAsCopy` | `Restore as copy` |
| `sync.offlineOneA11y` | `Offline · 1 change saved on this iPad, sync details` |
| `sync.offlineManyA11y` | `Offline · {count} changes saved on this iPad, sync details` |
| `sync.announceOfflineEmpty` | `Offline.` |
| `sync.announceOfflineOne` | `Offline. 1 change saved on this iPad.` |
| `sync.announceOfflineMany` | `Offline. {count} changes saved on this iPad.` |
| `sync.announceReconnect` | `Reconnect Google Drive to resume backup. Your notes stay saved on this iPad.` |
| `sync.announceError` | `Sync needs attention. Open sync details for actions.` |
| `sync.signInOffline` | `You're offline. Sign in to Google Drive once you're connected.` |
| `sync.versionRestored` | `Restored as “{title}”` |
| `sync.openRestored` | `Open` |
| `sync.versionRestoreFailed` | `Couldn't restore this version. Your notebooks are unchanged.` |
| `blob.downloading` | `Downloading…` |
| `blob.availableOnline` | `Available when online` |
| `blob.notUploadedYet` | `Not uploaded yet from {device}` |
| `blob.notUploadedYetUnknown` | `Not uploaded yet from another device` |
| `state.cantSaveTitle` | `Changes aren't saving to this iPad` |
| `state.cantSaveBody` | `Your recent edits are still in memory. Export a copy before closing.` |
| `state.exportFromMemory` | `Export notebook` |
| `state.exportPdf` | `Export PDF` |
| `state.retry` | `Retry` |
| `state.manageStorage` | `Manage storage` |
| `state.storageAlmostFull` | `iPad storage is almost full ({free} left)` |
| `state.storageFullTitle` | `iPad storage is full` |
| `state.storageFullBody` | `NotEnoughNotes never deletes your notes to make room. Free space on this iPad, empty Trash, or export a notebook.` |
| `state.readOnlyBanner` | `Update NotEnoughNotes to edit this notebook` |
| `state.readOnlyBody` | `This notebook uses a newer format. You can still read, search, and export it here.` |
| `state.checkUpdate` | `Check for update` |
| `state.anotherTabUpdated` | `NotEnoughNotes was updated in another tab` |
| `state.anotherTabUpdatedBody` | `Reload this tab so your notes stay up to date.` |
| `state.updateReady` | `Update ready` |
| `state.updateReadyBody` | `Reload whenever you're ready. All changes are saved on this iPad.` |
| `state.reload` | `Reload` |
| `state.later` | `Later` |
| `state.pdfPasswordTitle` | `Enter PDF password` |
| `state.pdfPasswordNote` | `Kept in memory for this session only — never stored or synced.` |
| `state.importError` | `Couldn't import "{filename}" — the file appears damaged or unsupported.` |
| `state.importNotSaved` | `Couldn't import "{filename}" — it couldn't be saved on this iPad. Try again.` |
| `state.importNotLoaded` | `Couldn't import "{filename}" — part of the app didn't load. Try again, or reload NotEnoughNotes.` |
| `state.chooseAnotherFile` | `Choose another file` |
| `state.storageUnavailableTitle` | `NotEnoughNotes can't open local storage` |
| `state.storageUnavailableBody` | `Browser storage is blocked or unavailable in this window. Turn off Private Browsing or check browser settings, then reload.` |
| `state.pdfPasswordField` | `Password` |
| `state.pdfPasswordWrong` | `That password didn’t work. Try again.` |
| `state.pdfUnlock` | `Unlock` |
| `state.importProgress` | `Importing PDF · {done} of {total} pages` |
| `state.pdfImportInterrupted` | `“{name}” didn’t finish importing. Import it again.` |
| `state.pdfImportsInterrupted` | `{count} PDFs didn’t finish importing. Import them again.` |
| `save.saved` | `Saved` |
| `save.saving` | `Saving…` |
| `save.error` | `Can't save` |
| `save.savedOnIpad` | `Saved on this iPad` |
| `export.title` | `Export & share` |
| `export.formatPdf` | `PDF` |
| `export.formatNen` | `NotEnoughNotes notebook (.nen)` |
| `export.styleAsShown` | `As shown` |
| `export.styleAsShownDesc` | `Keeps exact page paper color, adapted ink, and expanded margins.` |
| `export.stylePrint` | `Print-friendly` |
| `export.stylePrintDesc` | `White paper, light-paper ink colors, and soft template lines.` |
| `export.includeLines` | `Include paper lines & grid` |
| `export.rangeAll` | `All ({count})` |
| `export.rangeCurrent` | `Current ({page})` |
| `export.rangeCustom` | `Custom` |
| `export.prepareCta` | `Prepare export` |
| `export.shareCta` | `Share…` |
| `export.saveCta` | `Save to Files` |
| `export.saveToDriveExports` | `Save copy to Google Drive` |
| `export.noWatermarkNote` | `Crisp ink · Selectable text · No watermark` |
| `export.subtitle` | `{title} ({count} pages)` |
| `export.subtitleOne` | `{title} (1 page)` |
| `export.progress` | `Preparing page {done} of {total}…` |
| `export.subtitleNotebooks` | `{count} notebooks` |
| `export.formatLabel` | `Format` |
| `export.appearanceLabel` | `Appearance` |
| `export.includeLinesDesc` | `Turn off to export strokes and text on blank white paper` |
| `export.rangeLabel` | `Page range` |
| `export.customRangeField` | `Pages` |
| `export.customRangePlaceholder` | `For example 1–3, 5` |
| `export.preparingNen` | `Preparing the notebook archive…` |
| `export.readySummary` | `{size} · {count} pages ready` |
| `export.readySummaryOne` | `{size} · 1 page ready` |
| `export.readyFiles` | `{count} PDF files` |
| `export.skippedNote` | `{count} items couldn’t be included because they are missing or unreadable.` |
| `export.skippedNoteOne` | `1 item couldn’t be included because it is missing or unreadable.` |
| `export.rangeCount` | `{count} pages selected` |
| `export.rangeCountOne` | `1 page selected` |
| `export.rangeInvalid` | `Enter pages like 1–3, 5` |
| `export.encryptedNote` | `Encrypted source PDF pages export at 300 dpi if decryption isn’t permitted by the file.` |
| `export.failed` | `Couldn’t prepare this export. Try again.` |
| `export.backupProgress` | `Exporting PDF backups · {done} of {total} notebooks` |
| `export.backupDone` | `PDF backups exported` |
| `export.backupPartial` | `{done} of {total} PDF backups exported` |
| `export.formatPng` | `PNG` |
| `export.formatSvg` | `SVG` |
| `export.selectionSubtitle` | `Selected items` |
| `export.selectionTooLarge` | `This selection is too large to export at once. Select fewer items and try again.` |
| `onboarding.welcomeTitle` | `Welcome to NotEnoughNotes` |
| `onboarding.skipCta` | `Skip & start writing` |
| `onboarding.progress` | `{done} of 5 done` |
| `onboarding.ex1Title` | `Write your name with Apple Pencil` |
| `onboarding.ex1Passed` | `Pen strokes work ✓` |
| `onboarding.ex1Pressure` | `Pressure active` |
| `onboarding.ex2Title` | `2-finger tap Undo · 3-finger tap Redo` |
| `onboarding.ex2Hint` | `Or tap Undo / Redo in the floating capsule above (⌘Z / ⇧⌘Z).` |
| `onboarding.ex2TryUndo` | `Try Undo button` |
| `onboarding.ex3Title` | `Scratch over a mistake to erase it` |
| `onboarding.ex3Hint` | `No tool switch needed — scratch back and forth over ink with any pen.` |
| `onboarding.ex4Title` | `Draw a big circle and pause briefly` |
| `onboarding.ex4Hint` | `Hold your tip still for half a second to snap clean lines, rectangles, and circles drawn bigger than your writing — or use the Shapes tool.` |
| `onboarding.ex5Title` | `Pinch open to read the tiny secret note` |
| `onboarding.ex5Hint` | `1 finger scrolls smoothly while Apple Pencil draws; 2 fingers pinch smoothly up to 800%.` |
| `onboarding.ex5ZoomBtn` | `Zoom in with button` |
| `onboarding.tipUndo` | `Tip: 2-finger tap anywhere to Undo` |
| `onboarding.tipShortcuts` | `Tip: Press ⌘/ anytime for keyboard shortcuts` |
| `onboarding.tipFingerDraw` | `Drawing with your finger? Turn on Draw with finger` |
| `onboarding.tipRadial` | `Tip: Press R or open More for the radial quick palette` |
| `onboarding.tipFocus` | `Tip: Tap Focus mode (or press ⌘.) to hide the toolbar while writing` |
| `onboarding.tipPreviousTool` | `Tip: Tap Switch back to previous tool (or press X) to jump between two tools` |
| `onboarding.installTitle` | `Add to your Home Screen` |
| `onboarding.installBenefitStorageTitle` | `Protects your notes on this iPad:` |
| `onboarding.installBenefitFullTitle` | `Full-screen paper:` |
| `onboarding.installBody` | `Installing gives you full-screen writing without browser bars and helps protect your local notebooks from being cleared by Safari.` |
| `onboarding.installStep1` | `1. Tap the Share icon in Safari's top bar` |
| `onboarding.installStep2` | `2. Tap "Add to Home Screen"` |
| `onboarding.remindLater` | `Remind later` |
| `onboarding.dontShowAgain` | `Don't show again` |
| `onboarding.installBenefitStorageBody` | `Safari can clear a website's saved data after a long time away. The Home Screen app is much less likely to lose it.` |
| `onboarding.installBenefitFullBody` | `No browser bars, so the page gets all of the screen.` |
| `settings.title` | `Settings` |
| `settings.general` | `General & appearance` |
| `settings.pencil` | `Pencil & touch` |
| `settings.gestures` | `Gestures` |
| `settings.toolbar` | `Toolbar & presets` |
| `settings.syncStorage` | `Sync & storage` |
| `settings.recognition` | `Handwriting search` |
| `settings.help` | `Gestures & shortcuts` |
| `settings.about` | `About` |
| `settings.optSingle` | `Single` |
| `settings.optDouble` | `Double` |
| `settings.optOff` | `Off` |
| `settings.optMenu` | `Menu` |
| `settings.optRadial` | `Radial` |
| `settings.themeLabel` | `Appearance` |
| `settings.reduceTransparency` | `Reduce transparency` |
| `settings.handednessLabel` | `Writing hand` |
| `settings.handednessRight` | `Right-handed` |
| `settings.handednessLeft` | `Left-handed` |
| `settings.oneFingerLabel` | `One-finger drag on canvas` |
| `settings.oneFingerScroll` | `Scroll (recommended)` |
| `settings.oneFingerDraw` | `Draw` |
| `settings.oneFingerNothing` | `Nothing` |
| `settings.testPadTitle` | `Live gesture test pad` |
| `settings.testPadHint` | `Changes above apply here right away — try tapping or sketching below` |
| `settings.clearPad` | `Clear pad` |
| `settings.resetDefaults` | `Reset gestures to defaults` |
| `settings.ipadStorageTitle` | `iPad storage` |
| `settings.savedOnHomeScreen` | `Saved on your Home Screen` |
| `settings.storageProtected` | `Protected` |
| `settings.storageProtectedSub` | `Your iPad won't clear your notes automatically.` |
| `settings.storageMayClear` | `May be cleared` |
| `settings.storageMayClearSub` | `Safari may clear browser data if you don't open this site for 7 days or when storage is low.` |
| `settings.requestProtection` | `Request protection` |
| `settings.libraryBackupTitle` | `Library backup (.nenbackup)` |
| `settings.libraryBackupSub` | `Save or restore an archive of all notebooks, folders, tags, and audio` |
| `settings.backupImport` | `Import` |
| `settings.backupExport` | `Export` |
| `settings.hwrTitle` | `English handwriting model` |
| `settings.hwrPrivacyNote` | `{size} download · Runs on this iPad. Your handwriting never leaves your device.` |
| `settings.hwrDownload` | `Download ({size})` |
| `settings.hwrDownloading` | `Downloading English handwriting model · {done} of {total} MB` |
| `settings.hwrRecognizing` | `Recognizing handwriting · {done} of {total} pages` |
| `settings.hwrRemove` | `Remove handwriting model` |
| `settings.reopenWelcome` | `Reopen Welcome notebook` |
| `settings.licenses` | `Open-source credits` |
| `settings.aboutTagline` | `Calm handwriting & PDF notes that work without a connection and back up to your own Google Drive. Free, private, and built for Apple Pencil.` |
| `settings.hoverPreview` | `Apple Pencil hover preview` |
| `settings.defaultDock` | `Default dock` |
| `settings.visibleTools` | `Visible toolbar tools` |
| `settings.radialPalette` | `Radial palette` |
| `settings.radialSlot` | `Slot {n}` |
| `settings.radialReset` | `Reset to defaults` |
| `settings.radialUnavailable` | `{label} (unavailable)` |
| `settings.hwrInstalled` | `Installed · {size} on this iPad` |
| `settings.hwrRetry` | `Try again` |
| `settings.backupSaved` | `Saved {filename}` |
| `settings.backupTooLarge` | `Your library is over the 512 MB backup limit. Export notebooks one at a time as .nen files, or turn on sync.` |
| `settings.backupTooManyFiles` | `Your library has too many files for one backup. Export notebooks one at a time as .nen files, or turn on sync.` |
| `settings.backupExportFailed` | `Couldn't export the backup. Nothing was saved.` |
| `settings.backupImportedOne` | `Imported 1 notebook.` |
| `settings.backupImportedMany` | `Imported {count} notebooks.` |
| `settings.backupImportPartial` | `Imported {count} of {total} notebooks before the import stopped.` |
| `settings.backupImportCancelled` | `Import cancelled. No notebooks were imported.` |
| `settings.oneFingerFootnote` | `Two fingers always scroll and zoom regardless of this setting.` |
| `settings.usbcPencilNote` | `When a Pencil reports no pressure, like Apple Pencil (USB-C), line width follows your writing speed automatically.` |
| `settings.touchHistoryHeading` | `Touch history gestures` |
| `settings.canvasGesturesHeading` | `Canvas & pen gestures` |
| `settings.tap2UndoLabel` | `2-finger tap to undo` |
| `settings.tap3RedoLabel` | `3-finger tap to redo` |
| `settings.holdRepeatLabel` | `Hold to repeat undo and redo` |
| `settings.holdDelayLabel` | `Hold delay` |
| `settings.longPressLabel` | `1-finger long-press` |
| `settings.longPressSub` | `Ignored automatically while Apple Pencil is writing` |
| `settings.longPressContext` | `Context menu` |
| `settings.scribbleEraseLabel` | `Scribble to erase` |
| `settings.scribbleEraseSub` | `Scratch back and forth over strokes with any pen` |
| `settings.holdSnapLabel` | `Draw & hold shape snap` |
| `settings.holdSnapSub` | `Pause briefly at stroke end to snap lines, circles, and polygons` |
| `settings.snapDelayLabel` | `Shape hold delay` |
| `settings.pinchSnapLabel` | `Fast pinch-in fits width` |
| `settings.tap4FocusLabel` | `4-finger stationary tap for Focus mode` |
| `settings.tap4FocusSub` | `Stationary tap only — never interferes with iPadOS swipes` |
| `settings.smartGuidesLabel` | `Alignment guides` |
| `settings.smartGuidesSub` | `Snap selections to nearby content and the page's margins and center while dragging` |
| `settings.resetDone` | `Gestures reset to defaults` |
| `settings.showTouchDetails` | `Show touch details` |
| `settings.edgeProtectionLabel` | `Edge protection` |
| `settings.edgeProtectionBottom` | `Bottom` |
| `settings.edgeProtectionAll` | `All edges` |
| `settings.edgeProtectionHint` | `System swipes from these edges need a second swipe while you write.` |
| `settings.diagnosticsHud` | `Diagnostics HUD` |
| `settings.palmHeading` | `Palm rejection (advanced)` |
| `settings.palmContactSize` | `Contact size` |
| `settings.palmContactSizeHint` | `Touches wider than this count as your resting hand while Apple Pencil is on or near the screen, for 1.5 seconds after it lifts, and always when One-finger drag is set to Draw. At other times, flat fingers up to 112 pt can still scroll and zoom, but never tap, select or edit.` |
| `settings.palmPenLockout` | `Pen lockout` |
| `settings.palmGrazing` | `Grazing buffer` |
| `settings.palmPenArrival` | `Pen arrival` |
| `settings.palmCancelShort` | `Cancelled strokes` |
| `settings.palmCorner` | `Corner swipes` |
| `settings.palmEdgeGuard` | `Edge guard` |
| `settings.palmHandover` | `Draw-mode handover` |
| `settings.msValue` | `{value} ms` |
| `settings.ptValue` | `{value} pt` |
| `settings.advancedHeading` | `Advanced` |
| `settings.pencilDoubleTapLabel` | `Pencil double-tap` |
| `settings.pencilSqueezeLabel` | `Pencil squeeze` |
| `settings.pencilSystem` | `System setting` |
| `settings.pencilEraserToggle` | `Switch to eraser` |
| `settings.pencilPreviousTool` | `Previous tool` |
| `settings.pencilColorPalette` | `Color palette` |
| `settings.pencilWebNote` | `Safari can’t detect Pencil double-tap or squeeze. Use the Previous tool button, and long-press it for the radial palette.` |
| `settings.chipUndo2` | `2-Finger Undo` |
| `settings.chipRedo3` | `3-Finger Redo` |
| `settings.chipScribbleErase` | `Scribble Erase` |
| `settings.chipHoldShape` | `Hold Shape` |
| `settings.chipScroll1` | `1-Finger Scroll` |
| `settings.chipLongPress1` | `Long-Press` |
| `settings.chipPalm` | `Palm Ignored` |
| `settings.diagnosticsPrediction` | `Stroke prediction` |
| `settings.diagnosticsPredictionHint` | `Draws a short predicted tail ahead of the Pencil so ink keeps up with fast strokes. This switch applies only while the Diagnostics HUD is on.` |
| `settings.diagnosticsExportTrace` | `Export ink trace` |
| `shortcuts.title` | `Gestures & shortcuts` |
| `shortcuts.tabKeyboard` | `Keyboard` |
| `shortcuts.tabTouchPencil` | `Touch & Pencil` |
| `shortcuts.catTools` | `Writing tools` |
| `shortcuts.catSizePresets` | `Size & presets` |
| `shortcuts.catTextFormat` | `Text formatting (focused box)` |
| `shortcuts.catHistoryClipboard` | `History & clipboard` |
| `shortcuts.catZoomPages` | `Zoom & pages` |
| `shortcuts.catSearchWindow` | `Search & window` |
| `shortcuts.searchPlaceholder` | `Filter shortcuts…` |
| `shortcuts.reservedNote` | `System shortcuts ⌘W, ⌘T, ⌘Q, and ⌘H remain reserved by iPadOS.` |
| `shortcuts.actionFind` | `Find` |
| `shortcuts.actionSidebar` | `Show or hide sidebar` |
| `shortcuts.tabsLabel` | `Help category` |
| `shortcuts.filterLabel` | `Filter keyboard shortcuts` |
| `shortcuts.typingNote` | `Single-letter keys pause automatically while typing.` |
| `shortcuts.noMatches` | `No shortcuts match “{query}”` |
| `shortcuts.descTools` | `Pen / Highlighter / Eraser` |
| `shortcuts.descToolsMore` | `Lasso / Shapes / Text box` |
| `shortcuts.descPreviousTool` | `Switch back to previous tool` |
| `shortcuts.descRadial` | `Open radial palette` |
| `shortcuts.descWidth` | `Decrease / Increase width` |
| `shortcuts.descPresets` | `Favorite presets 1–9` |
| `shortcuts.descTextFormat` | `Bold / Italic / Underline` |
| `shortcuts.descUndoRedo` | `Undo / Redo` |
| `shortcuts.descClipboard` | `Cut / Copy / Paste` |
| `shortcuts.descDuplicateDelete` | `Duplicate / Delete` |
| `shortcuts.descZoom` | `Zoom in / out / Fit width` |
| `shortcuts.descPages` | `Previous / Next page` |
| `shortcuts.descMatches` | `Next / Previous match` |
| `shortcuts.descFocus` | `Focus mode` |
| `shortcuts.descNudge` | `Nudge 1 pt` |
| `shortcuts.descNudgeFar` | `Nudge 10 pt` |
| `shortcuts.catTouch` | `Touch` |
| `shortcuts.catPencil` | `Apple Pencil` |
| `shortcuts.touchTap2` | `2-finger tap` |
| `shortcuts.touchTap3` | `3-finger tap` |
| `shortcuts.touchHold` | `2- or 3-finger hold` |
| `shortcuts.touchHoldAction` | `Repeat undo or redo` |
| `shortcuts.touchPinch` | `2-finger pinch` |
| `shortcuts.touchPinchAction` | `Zoom (a fast pinch-in fits the width)` |
| `shortcuts.touchDrag2` | `2-finger drag` |
| `shortcuts.touchDrag2Action` | `Scroll the page` |
| `shortcuts.touchDrag1` | `1-finger drag` |
| `shortcuts.touchDoubleTap1` | `Double-tap empty paper` |
| `shortcuts.touchDoubleTap1Action` | `Zoom in or fit width` |
| `shortcuts.touchTap4` | `4-finger tap` |
| `shortcuts.pencilScribble` | `Scribble over ink` |
| `shortcuts.pencilScribbleAction` | `Erase it` |
| `shortcuts.pencilHold` | `Draw and hold` |
| `shortcuts.pencilHoldAction` | `Snap to a shape or straight line` |
| `shortcuts.pencilHover` | `Hover (supported iPads)` |
| `shortcuts.pencilHoverAction` | `Preview the nib or eraser` |
| `shortcuts.pencilDoubleTap` | `Double-tap (Apple Pencil 2, Pro)` |
| `shortcuts.pencilSqueeze` | `Squeeze (Apple Pencil Pro)` |
| `shortcuts.keySpace` | `Space` |
| `shortcuts.keyPageUp` | `Page Up` |
| `shortcuts.keyPageDown` | `Page Down` |
| `shortcuts.touchDoubleTap2` | `2-finger double-tap` |
| `shortcuts.touchDoubleTap3` | `3-finger double-tap` |
| `common.cancel` | `Cancel` |
| `common.done` | `Done` |
| `common.close` | `Close` |
| `common.save` | `Save` |
| `common.delete` | `Delete` |
| `common.dismiss` | `Dismiss` |
