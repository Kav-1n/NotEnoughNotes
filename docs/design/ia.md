# NotEnoughNotes — Information Architecture, States, Accessibility, Motion & Copy

*Version 1.0.0 · 2026-12-06 · Target: iPadOS 27.2 first (continuous 320 pt–1366+ pt) · Brand: **NotEnoughNotes** ("Made by Kav1n")*  
*Built strictly on [`tokens.json`](./tokens.json), [`components.md`](./components.md), [`iconography.md`](./iconography.md), [`docs/PRD.md`](../PRD.md), [`ADR-0002`](../adr/0002-app-architecture-and-ink-engine.md) and [`ADR-0003`](../adr/0003-document-model-storage-history.md).*

---

## 1. Sitemap & Navigation Architecture

NotEnoughNotes has a shallow, two-level primary hierarchy (**Library ↔ Notebook Editor**) plus **Settings** and lightweight floating overlays. Every screen provides an explicit in-app way back because an installed iPad Home Screen web app (`display: "standalone"`) has no Safari browser back button.

```mermaid
flowchart TD
  Splash["Cold-Boot Splash (APP-1)"] --> BootCheck{"First run or returning?"}
  BootCheck -->|"First run (empty device)"| Welcome["Welcome Notebook (#/n/welcome, ONB-1)"]
  BootCheck -->|"Returning user"| LibRoot["Library: All Notes (#/, LIB-1..3)"]
  Welcome -->|"Skip & Start Writing / Back"| LibRoot

  subgraph LibraryShell["Library Shell (Pinned or Overlay Sidebar)"]
    LibRoot --> FolderView["Folder View (#/?folder=id, LIB-1)"]
    LibRoot --> TagView["Tag Filter (#/tag/id, LIB-3)"]
    LibRoot --> Starred["Starred (#/starred, LIB-3)"]
    LibRoot --> Recents["Recents (#/recent, LIB-3)"]
    LibRoot --> Trash["Trash · 30-Day Recovery (#/trash, LIB-4)"]
    LibRoot --> GlobalSearch["Global Search Overlay (SRCH-1)"]
    LibRoot --> NewSheet["New Notebook / Import Sheet (LIB-2, PDF-1, IMG-1)"]
    LibRoot --> SyncConnect["Google Drive Connect Sheet (SYNC-2)"]
    LibRoot --> SyncPopover["Sync Status Popover & Reconnect (SYNC-3)"]
  end

  LibRoot -->|"Open Notebook"| Editor["Notebook Editor (#/n/notebookId?page=pageId)"]
  FolderView --> Editor
  TagView --> Editor
  Starred --> Editor
  Recents --> Editor
  GlobalSearch -->|"Jump to hit"| Editor
  NewSheet -->|"Create / Import"| Editor

  subgraph EditorSurfaces["Editor Surfaces (Floating Chrome Over Paper)"]
    Editor --> ToolPop["Tool Options Popover / Sheet (INK-1..5, SEL-1, SHP-2, TXT-1)"]
    Editor --> Radial["Radial Quick Palette (TOOL-3, GEST-5)"]
    Editor --> Selection["Lasso / Image / Text Selection Bars (SEL-1..3, TXT-1, IMG-2)"]
    Editor --> PageNav["Page Navigator & Page Manager (PAGE-2, PAGE-6, PDF-3)"]
    Editor --> PaperSheet["Paper & Template Picker Sheet (PAGE-1, PAGE-3..5)"]
    Editor --> AudioBar["Audio Recording Pill & Synced Replay Bar (AUD-1..2)"]
    Editor --> FindBar["In-Notebook Find Bar (⌘F, SRCH-1)"]
    Editor --> ExportSheet["Export & Share Sheet (PDF-2, SYNC-3)"]
    Editor --> FocusMode["Focus Mode · 44x44 Exit Puck (TOOL-2)"]
    Editor --> ShortcutSheet["Keyboard Shortcuts & Gestures (⌘/, GEST-4)"]
  end

  LibRoot -->|"Sidebar Footer"| Settings["Settings (#/settings/section, SET-1..2, GEST-3)"]
  Editor -->|"More Menu"| Settings
  Settings -->|"Done / Back"| LibRoot
  Settings -->|"Reopen Welcome"| Welcome
```

### 1.1 Hash Routes & Presentation Rules (ADR-0002 §4)

No new top-level routes are invented beyond ADR-0002 §4. Ephemeral UI (open popovers, active tool, in-note find bar, selection state, modal sheets) lives in UI state (`zustand` in `app/`, ADR-0002 §4) rather than polluting browser history, so returning from an overlay never breaks navigation.

| Hash Route | Presentation | In-App Way Back (Standalone PWA) | Notes |
|---|---|---|---|
| `#/` | Full-screen Library (All Notes) | Root screen (no back arrow) | Optional `?folder=<folderId>` drills into nested folders with clickable breadcrumb trail (`All Notes › Fall 2026 › MATH 204`). |
| `#/tag/<tagId>` | Full-screen Library filtered by `#tag` | Sidebar switch + top-left `‹ All Notes` pill at `compact`/`medium` | Active `TagChip` shown removable at top of grid. |
| `#/starred` | Full-screen Library filtered to starred | Sidebar switch + `‹ All Notes` at `compact`/`medium` | Live updates on star/unstar (`LIB-3`). |
| `#/recent` | Full-screen Library ordered most-recent-first | Sidebar switch + `‹ All Notes` at `compact`/`medium` | Uses device-local recents store (ADR-0003 §9). |
| `#/trash` | Full-screen Library Trash view | Sidebar switch + `‹ All Notes` at `compact`/`medium` | Displays 30-day countdown badges, Restore, Permanent Delete (`LIB-4`). |
| `#/n/<notebookId>` | Full-screen Notebook Editor | Top-left `‹` Back button inside Left Document Pill (`44×44 pt`) returns to previous Library route (or `#/` if cold-opened via deep link) | Optional `?page=<pageId>` jumps straight to a specific page (used by Search, Bookmarks, and Welcome `#/n/welcome`). |
| `#/settings/<section>` | Centered modal Sheet (`≥ 744 pt`, 2-pane) or Full-screen Navigation Stack (`< 744 pt`) | `Done` (`44×44 pt`) top-right returns to invoking Library or Editor route; at `< 744 pt`, section detail shows `‹ Settings` top-left | Valid `<section>` values: `general`, `pencil`, `gestures`, `toolbar`, `sync`, `recognition`, `help`, `about`. Default `#/settings/general`. |

**Proposed non-breaking query/state conventions (for coordinator review in `D2.md`):**
- `#/n/welcome`: uses the deterministic seeded Welcome notebook ID (ADR-0003 §1) inside the existing `#/n/<notebookId>` route so onboarding needs no extra route.
- `#/?q=<query>`: optional query param on `#/` if U1 wants shareable/back-button-friendly global search; otherwise Global Search runs as a Library overlay state.

### 1.2 Brand Lockup & Visual Restraint Rules (PRD §8)
- **Wordmark lockup** (`app-icon` compact 44×44 mark + **"NotEnoughNotes"** in Plus Jakarta Sans Bold + muted **"Made by Kav1n"** footnote beneath; `docs/design/brand/wordmark-{light,dark}.svg`) appears in **four places only**:
  1. **Cold-Boot Splash (`APP-1`)** — centered hero.
  2. **Library Root Header** — top of pinned inset sidebar at `expanded`/`wide` (`≥ 1024 pt`), or top-left of Library header clearing `72×44 pt` window controls at `regular`/`medium`. Below `180 pt` available header width (`compact` 320–506 pt), renders the `32×32 pt` brand mark alone (per D1 `iconography.md` §4).
  3. **Welcome Notebook Page 1 (`ONB-1`)** — quiet typographic masthead on paper.
  4. **Settings → About (`SET-2`)** — centered above version and open-source licenses.
- **Why the Editor never shows the wordmark:** Once a notebook is open, paper is the hero (Principle 1: *Paper First, Chrome Second*). Spending 180+ pt of horizontal top chrome on a logo would steal writing room and crowd tools into overflow on 11" portrait and half-window tiles. Top-left shows only `‹` Back + the user's own notebook title + quiet sync state.

### 1.3 Sidebar Behavior per Width Class
- **`expanded` (`1024–1365 pt`) & `wide` (`1366+ pt`):** Pinned floating inset Lavender Glass sidebar (`268 pt` expanded / `288 pt` wide, `radius.xl`, `margin: 20px` outer inset clearing top-left `72×44 pt` window controls via `padding-top: 52px` inside sidebar or starting `top: 52px` so no `[data-hit]` enters `72×44` or the `20 pt` edge band). Can be collapsed (`⌘\` or toggle button) to let the notebook grid breathe full width.
- **`regular` (`744–1023 pt`) & `medium` (`507–743 pt`):** Collapsed by default; `panel-left` (`44×44 pt`) button opens it as a floating inset overlay drawer (`width: 304 pt`) over `bg.scrim`.
- **`compact` (`320–506 pt`):** Collapsed by default; `panel-left` button opens a floating drawer (`width: min(296px, calc(100vw - 40px))`) positioned `20 pt` from edges, OR when inside a subfolder/tag/trash view, a `‹ All Notes` pill provides immediate single-tap back navigation without opening the drawer.

---

## 2. Width Classes & Safe-Area Geometry

Layouts respond continuously to window width (iPadOS 26/27 freeform resizable windows, never device orientation).

| Width Class | Width Range (pt) | Representative Viewports | Library Grid | Sidebar | Editor Toolbar | Popovers / Tool Options | Settings Layout |
|---|---|---|---|---|---|---|---|
| **compact** | `320–506` | `320×820`, `375×820` | 1–2 col (`minmax(136px, 1fr)`) | Overlay drawer + `‹ Back` | `48 pt` centered at `top: 48 pt` (6–7 buttons + overflow) | Bottom Sheet (`radius.xl` top, `Done` button) | 1-pane nav stack (`List → Detail`) |
| **medium** | `507–743` | `590×820` | 2–3 col (`minmax(168px, 1fr)`) | Overlay drawer (`304 pt`) | `52 pt` unified pill at `top: 20 pt` (`left ≥ 80 pt`) | Anchored Popover (`min(320px, 100vw - 40px)`) | 1-pane nav stack or compact sheet |
| **regular** | `744–1023` | `744×1133`, `820×1180` | 3–4 col (`minmax(184px, 1fr)`) | Overlay drawer (`304 pt`) | `52 pt` 3-island row at `top: 20 pt` (5 tools + Prev + 2 presets + Undo/Redo) | Anchored Popover (`312 pt`), centered sheets (`560 pt`) | 2-pane sheet (`232 pt` master + detail) |
| **expanded** | `1024–1365` | `1180×820` | 3–4 col alongside `268 pt` sidebar | Pinned inset (`268 pt`, toggleable) | `52 pt` 3-island row (7 tools + Prev + 3 presets + Undo/Redo + Record/Add/Share/Focus/More) | Anchored Popover (`312 pt`), centered sheets (`600 pt`) | 2-pane sheet (`260 pt` master + detail) |
| **wide** | `1366+` | `1366×1024` | 4–5 col alongside `288 pt` sidebar | Pinned inset (`288 pt`, toggleable) | `52 pt` 3-island row (7 tools + Prev + 4 presets + Undo/Redo + Record/Add/PageNav/Share/Focus/More) | Anchored Popover (`312 pt`), centered sheets (`640 pt`) | 2-pane sheet (`280 pt` master + detail) |

### Hard Spatial Invariants (Machine-Verified by `shoot_d2.py`)
1. **Perimeter Edge Band (`size.edgeBand = 20 pt`, PRD `GEST-1`):** Zero interactive elements (`[data-hit]`) intersect the outer `20 pt` band along the top, right, bottom, or left window edges.
2. **Home Indicator (`size.bottomSafeMin = 24 pt`):** All bottom-docked interactive controls sit with `bottom ≥ 24 pt` (`rect.bottom ≤ vh - 24`).
3. **iPadOS Window Traffic Lights (`72×44 pt` top-left):** Zero interactive elements intersect `[0, 72) × [0, 44)`. Top-row controls either start at `x ≥ 80 pt` (`medium+`) or sit below `y ≥ 48 pt` (`compact` and vertical left rail).
4. **Touch Target Floor (`size.touchMin = 44 pt`):** Every `[data-hit]` element measures `≥ 44×44 CSS px`.
5. **Canvas Area Budget (`TOOL-1`, `TOOL-2`):** In Editor writing views, `1 − (union area of [data-chrome] / viewport area)` is strictly **`> 90%`** (targeting `93.5%–96%`), and strictly **`≥ 95%`** in Focus Mode (achieving `99.2%–99.8%`). Chrome floats over the canvas and never pushes or shrinks the page viewport.

---

## 3. Screen Inventory

| # | Screen / Surface | Spec File | PRD Feature IDs | Priority | Mockup File |
|---|---|---|---|---|---|
| 01 | **Library** (Grid/List, Folders, Tags, Starred, Recents, Trash, Empty, Multi-select, New Menu, New-Notebook Sheet) | [`screens/01-library.md`](./screens/01-library.md) | `LIB-1`, `LIB-2`, `LIB-3`, `LIB-4`, `LIB-5` (P1), `IMG-1`, `PDF-1` | P0 (`LIB-5` P1) | [`mockups/library.html`](./mockups/library.html) |
| 02 | **Notebook Editor** (Chrome per width class, 4-edge docking, Left-handed mirroring, Focus Mode, PDF annotation + P1 +50% right margin) | [`screens/02-editor.md`](./screens/02-editor.md) | `TOOL-1`, `TOOL-2`, `TOOL-3`, `HIST-1`, `INK-1`–`INK-6`, `PAGE-1`, `PAGE-5` (P1), `PDF-1`, `PDF-3` (P1), `GEST-1`, `GEST-2` | P0 (`PAGE-5`, `PDF-3`, `SET-1` handedness P1) | [`mockups/editor.html`](./mockups/editor.html) |
| 03 | **Tool Options & Radial Palette** (Pen, Highlighter, Eraser, Lasso, Shapes, Text defaults, Okabe-Ito, Custom OKLCH, Preset manager, 6-slot Radial Palette) | [`screens/03-tool-options.md`](./screens/03-tool-options.md) | `INK-1`–`INK-5`, `SHP-1`, `SHP-2`, `TOOL-2`, `TOOL-3`, `GEST-5` (P1) | P0 (`GEST-5` P1) | [`mockups/tool-options.html`](./mockups/tool-options.html), [`mockups/editor.html`](./mockups/editor.html) (`?state=radial`) |
| 04 | **Selection & Objects** (Freeform Lasso, Transform box, Selection Action Bar, Convert to Text, Text Box + Visual-Viewport Formatting Bar, Image Crop, P1 Shape Vertices) | [`screens/04-selection-objects.md`](./screens/04-selection-objects.md) | `SEL-1`, `SEL-2`, `SEL-3`, `SHP-2`, `TXT-1`, `TXT-2`, `IMG-1`, `IMG-2` | P0 | [`mockups/editor.html`](./mockups/editor.html) (`?state=lasso`, `?state=textbox`) |
| 05 | **Pages & Templates** (Page Indicator Pill, Page Navigator Drawer & Grid Manager, Add Page End Card, Paper & 8 Procedural Templates Picker) | [`screens/05-pages-templates.md`](./screens/05-pages-templates.md) | `PAGE-1`, `PAGE-2`, `PAGE-3`, `PAGE-4` (P1), `PAGE-5` (P1), `PAGE-6` (P1), `PDF-3` (P1) | P0 (`PAGE-4..6` P1) | [`mockups/pages.html`](./mockups/pages.html) |
| 06 | **Audio Recording & Synced Replay** (Record trigger, Active Recording Pill, Synced Playback Bar, Tap-ink-to-seek highlight) | [`screens/06-audio.md`](./screens/06-audio.md) | `AUD-1`, `AUD-2` | P0 | [`mockups/editor.html`](./mockups/editor.html) (`?state=audio-record`, `?state=audio-play`) |
| 07 | **Search** (Global Library Search grouped results, In-Notebook Find `⌘F` bar & page highlights) | [`screens/07-search.md`](./screens/07-search.md) | `SRCH-1`, `SRCH-2`, `LIB-3` | P0 | [`mockups/library.html`](./mockups/library.html) (`?state=search`), [`mockups/editor.html`](./mockups/editor.html) (`?state=find`) |
| 08 | **Sync, Storage & States** (Drive Connect Sheet, Sync Popover, Reconnect Chip, Restore on New Device, Versions P1, All 13 System States) | [`screens/08-sync-storage.md`](./screens/08-sync-storage.md) | `SYNC-1`, `SYNC-2`, `SYNC-3`, `SYNC-4` (P1), `SYNC-5` (P1), `APP-1` | P0 (`SYNC-4..5` P1) | [`mockups/sync.html`](./mockups/sync.html), [`mockups/states.html`](./mockups/states.html) |
| 09 | **Export & Share** (WYSIWYG vs Print-Friendly Vector PDF, Page Range, `.nen` Backup, Two-step Share/Save flow) | [`screens/09-export.md`](./screens/09-export.md) | `PDF-2`, `SYNC-3`, `SYNC-5` (P1) | P0 | [`mockups/export.html`](./mockups/export.html) |
| 10 | **Onboarding** (Hands-on Welcome Notebook with 5 live exercises & Skip, Contextual Tip Pills, Safari Add-to-Home-Screen Coach Mark) | [`screens/10-onboarding.md`](./screens/10-onboarding.md) | `ONB-1`, `ONB-2`, `SET-2`, `APP-1` | P0 | [`mockups/onboarding.html`](./mockups/onboarding.html) |
| 11 | **Settings** (8 sections: General/Appearance, Pencil & Touch, Gestures + Test Pad, Toolbar & Presets, Sync & Storage, HWR, Help, About + Licenses) | [`screens/11-settings.md`](./screens/11-settings.md) | `SET-1`, `SET-2`, `GEST-3`, `SRCH-2`, `TOOL-2` | P0 | [`mockups/settings.html`](./mockups/settings.html) |
| 12 | **Help, Shortcuts (`⌘/`) & Splash** (Searchable Keyboard Shortcuts + Gesture Reference modal; Cold-boot Light/Dark Splash) | [`screens/12-help-splash.md`](./screens/12-help-splash.md) | `GEST-4`, `APP-1`, PRD §8 | P0 | [`mockups/shortcuts.html`](./mockups/shortcuts.html), [`mockups/splash.html`](./mockups/splash.html) |

---

## 4. States Catalogue (Cross-Screen System Matrix)

Every state pairs an icon + semantic color + clear text label (never color alone) and preserves the user's ability to write or export safely.

| State | Trigger | Component & Placement | Visual Tokens | User-Facing Copy & Recovery Actions | Never Does |
|---|---|---|---|---|---|
| **1. Empty** | Empty folder, no starred/recents, zero search hits, empty Trash | `EmptyState` centered in Library content pane | `bg.selected` squircle + `icon.accent` + `accent.solid` single CTA | Folder: *"This folder is empty"* + `New Notebook` / `Import PDF`. Search: *"No matches for '…'"* + `Clear search`. Trash: *"Trash is empty · Deleted items stay here for 30 days."* | Never shows generic lorem or upsells. |
| **2. Loading** | Initial IDB open, cold page tile render, synced remote blob (`image`/`pdf`) not yet downloaded | Shimmer-free subtle pulse skeleton (`bg.surfaceSubtle`) or inline *"Downloading image…"* card with `ProgressIndicator` | `bg.surfaceSubtle`, `border.subtle`, `text.secondary` | *"Opening notebook…"* / *"Downloading attachment from Drive…"* (static under Reduced Motion). | Never flashes a full-screen spinner for < 250 ms loads. |
| **3. Offline** | `navigator.onLine === false` or unreachable Google API | `SyncStatusIndicator` in Library footer & Editor title/sync popover | `cloud-off` + `status.warning` on `status.warningBg` | *"Offline · 4 changes saved on iPad"*. Popover reassures: *"You can keep writing. Everything syncs automatically when you're back online."* | Never disables editing, never shows red error alarms for normal offline use. |
| **4. Syncing** | Active log upload/download or compaction | `SyncStatusIndicator` | `refresh-cw` (slow rotation; static under Reduced Motion) + `status.info` on `status.infoBg` | *"Syncing 3 changes…"* | Never blocks input or competes with active ink (`ADR-0002 §3`). |
| **5. Sync Error** | 5xx / 429 after retry, Drive quota full, or revoked scope | `SyncStatusIndicator` + error row in Sync popover | `cloud-exclamation-point` + `status.danger` on `status.dangerBg` | *"Couldn't sync with Drive"* · Detail: *"Your notes are safe on this iPad. Google Drive returned an error."* · Actions: `Retry now`, `View details`. | Never claims data is lost when local IDB is intact. |
| **6. Can't Save (CRITICAL)** | IndexedDB write fails > 2 s (`UnknownError` / persistent reopen failure, ADR-0003 §5) | Persistent `SafetyBanner` (`role="alert"`) below top safe area | `triangle-exclamation-point` + `status.danger` on `status.dangerBg`, `1.5px solid status.danger` | *"Changes aren't saving to this iPad"* · Sub: *"Your recent edits are still in memory. Export a backup copy before closing."* · Actions: **`Export notebook`** (from memory) + **`Retry`**. | **Never** locks the canvas, **never** auto-dismisses, **never** discards in-memory edits. |
| **7. Storage Almost Full / Full** | `storage.estimate()` ≥ 85% (warning) or `QuotaExceededError` persists after clearing `derived`/`search` (ADR-0003 §5) | Almost Full: `SafetyBanner` (`status.warning`). Full: non-destructive `Sheet` (`status.danger`) | `triangle-exclamation-point` + `status.warning*` / `status.danger*` | Almost full: *"iPad storage is almost full (180 MB left)"* + `Manage storage`. Full: *"Storage is full — new edits can't be saved"* + breakdown (Notebooks, Audio, HWR Model, Trash) + `Empty Trash`, `Remove HWR Model (~60 MB)`, `Export Backup (.nen)`. | **Never** deletes user notes automatically to make room. |
| **8. Read-Only (Newer Schema)** | Opening a doc whose `meta.schema` is higher than this app build (ADR-0003 §8) | `SafetyBanner` (`status.info`) + drawing/edit tools disabled (`aria-disabled="true"`) | `lock` + `status.info` on `status.infoBg` | *"Opened read-only — update NotEnoughNotes to edit this notebook."* · Action: `Export PDF`, `Check for update`. | Never writes to the doc or uploads mutations for it. |
| **9. Update Available** | Waiting Service Worker detected (`APP-1`) — **gated strictly on idle** (zero active touch/pen contact, not recording, no focused text box, IDB flushed) | Quiet Lavender Glass `SafetyBanner` pill bottom-left | `refresh-cw` + `text.accent` on Lavender Glass | *"Update ready"* · Actions: **`Reload`** + `×` dismiss. | **Never** reloads or shows mid-stroke or during audio recording. |
| **10. Reconnect (OAuth Expiry)** | 1-hour PWA Drive access token expires and idle redirect did not run (`SYNC-3`) | Non-modal `ReconnectChip` in Library footer & Editor left cluster | `cloud-exclamation-point` + `status.warning` on `status.warningBg` | *"Reconnect Drive"* (compact: *"Reconnect"*). Tooltip/sub: *"Local notes keep saving. Sign in again to resume Google Drive sync."* | Never opens a modal dialog or interrupts writing. |
| **11. Recovered Notebook** | Orphan local notebook doc found without `lib` entry after restore/purge race (ADR-0003 §10) | Library card badge (`status.infoBg` pill) + dismissible info banner inside notebook | `cloud-backup` + `status.info` on `status.infoBg` | Card badge: *"Recovered"*. Banner: *"Recovered from this iPad — your unsynced edits were kept safe."* · Actions: `Move to folder…`, `Keep here`. | Never silently discards local docs on remote purge. |
| **12. Import Progress & Failure** | Importing large PDF/images/`.nen`, encrypted PDF, or corrupt/oversized file | Progress: `ToastPill` with determinate `ProgressIndicator` (non-blocking after Page 1). Encrypted: `Dialog` password prompt. Failure: inline `SafetyBanner` / `ToastPill` | `accent.solid` bar; `lock` / `circle-exclamation-point` + `status.danger` | Progress: *"Importing Anatomy Lecture.pdf · 24 of 112 pages"*. Password: *"This PDF is password-protected"* + password field + note *"Used in memory for this session only — never stored or synced."* Failure: *"Couldn't import file — this PDF appears damaged or larger than 20 MB."* | Never leaves partial corrupt records behind on failure; never persists PDF passwords. |
| **13. HWR Model Downloading** | User opts in to ~60 MB English on-device HWR model (`SRCH-2`, `SEL-3`) | Inline progress card in Settings → Handwriting Recognition AND non-blocking `ToastPill` if triggered from Lasso Convert-to-Text | `ProgressIndicator` (`accent.solid`) + tabular MB readout | *"Downloading English handwriting model · 38 MB of 60 MB · Runs 100% on-device"* · Action: `Cancel`. | Never downloads a single byte before explicit opt-in; never fetches outside own origin. |

---

## 5. Accessibility Architecture (WCAG 2.2 AA)

1. **Landmarks per Screen:**
   - **Library:** `<nav aria-label="Library navigation">` (sidebar), `<header>` (breadcrumb/search/view controls), `<main aria-label="Notebooks">` (folder tiles + notebook grid/list).
   - **Editor:** `<header aria-label="Document controls">` (left/right pills), `<div role="toolbar" aria-label="Writing tools">` (floating capsule), `<main aria-label="Notebook canvas">` containing virtualised pages where each page container has `role="img"` and `aria-label="Page 3 of 8"` (plus recognised handwriting summary when HWR is active, PRD §7.3 & ADR-0002 §10), `<aside aria-label="Page navigator">` when open.
   - **Settings:** `<div role="dialog" aria-modal="true" aria-labelledby="settings-title">` (at `regular+`) with `<nav aria-label="Settings sections">` and `<main aria-label="Section details">`.
2. **Focus Order & Focus-Visible Styling:**
   - Every interactive control applies `.nen-focusable`: `2.5px solid var(--focus-ring)` (`#7151B8` light / `#BCA5F2` dark) with `outline-offset: 2px` and `0 0 0 5px var(--focus-halo)`.
   - Logical DOM order in Editor: Left Document Pill (`Back`, `Title/Sync`) → Center Writing Capsule (roving `tabindex` with Left/Right or Up/Down arrows when vertical) → Right Utility Pill (`Record`, `Add Page`, `Share`, `Focus`, `More`) → Bottom-right `PageIndicatorPill` → Open Popover/Drawer → Canvas pages.
   - Opening a `Popover`, `Sheet`, `Dialog`, or `ShortcutOverlay` moves focus to its first interactive control (or safe `Cancel` button on destructive `Dialog`s); `Escape` dismisses and restores focus to the invoking trigger.
3. **VoiceOver Reading Order & Live Regions:**
   - Concise `aria-live="polite"` announcer confirms tool changes (*"Fountain pen, Lavender, 0.6 millimeters"*), undo/redo (*"Undid stroke"*), Focus Mode (*"Focus mode on — tap bottom-right button to show tools"*), and page jumps (*"Page 4 of 8"*).
   - Audio timer and scroll position **never** spam VoiceOver every second; Start/Pause/Stop and explicit jumps announce once.
   - Every icon-only button has an explicit `aria-label` (never relies on `title` alone) and pairs active state with `aria-pressed` / `aria-expanded` / `aria-current`.
4. **200% Text Reflow & Dynamic Type:**
   - Zero fixed heights on text-bearing rows, cards, or banners (`min-height: 44px` + `padding-block`).
   - Multi-column popovers, Settings split rows, and Library card metadata stack cleanly to single column at 200% zoom without horizontal scroll.
5. **Reduced Transparency & High Contrast:**
   - Automatic `@media (prefers-reduced-transparency: reduce)` + in-app **Reduce transparency** toggle (`SET-1`, `[data-tinted-chrome="true"]`) swap translucent Lavender Glass to opaque `--glass-rt-bg` (`#F2EFFA` light / `#2A2736` dark).
   - Automatic `@media (prefers-contrast: more)` elevates to crisp `1.5px` high-contrast borders (`#565169` / `#BCA5F2`).
6. **Color Never the Only Signal:**
   - Sync states pair distinct icons (`cloud-check`, `refresh-cw`, `cloud-off`, `cloud-backup`, `cloud-exclamation-point`) + text labels + tinted backgrounds.
   - Selected color swatches display an outer ring + auto-contrasted `check` glyph; Okabe-Ito colorblind-safe palette is 1 tap inside every pen/highlighter picker.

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

## 7. Voice & Tone Guidelines

- **Calm & respectful:** Speak like a thoughtful craftsperson—short, direct sentences, never chatty or cute, never lecturing.
- **Plain & specific:** Say *"Your notes are saved on this iPad"* rather than *"Local IndexedDB transaction persisted"*; say *"Only files NotEnoughNotes creates"* rather than *"Non-sensitive `drive.file` OAuth scope"*.
- **Zero blame, clear next step:** Never say *"Invalid input"* or *"You lost connection"*. State what happened, confirm whether data is safe, and offer the calmest action (*"Couldn't open this PDF — the file appears damaged. Your existing notebooks weren't changed."*).
- **Honest restraint:** Zero exclamation marks in error or system copy; reserve warmth for the Welcome Notebook (*"Welcome to NotEnoughNotes"*).

---

## 8. String Table (Ready for `src/ui/strings/en.ts`)

| Key | English Text |
|---|---|
| `brand.name` | `NotEnoughNotes` |
| `brand.subtitle` | `Made by Kav1n` |
| `nav.allNotes` | `All Notes` |
| `nav.starred` | `Starred` |
| `nav.recents` | `Recents` |
| `nav.trash` | `Trash` |
| `nav.folders` | `Folders` |
| `nav.tags` | `Tags` |
| `nav.settings` | `Settings` |
| `nav.backToLibrary` | `Back to Library` |
| `nav.backToAllNotes` | `All Notes` |
| `library.searchPlaceholder` | `Search notes, handwriting, PDFs…` |
| `library.newButton` | `New` |
| `library.newNotebook` | `New Notebook` |
| `library.quickNote` | `Quick Note` |
| `library.newFolder` | `New Folder` |
| `library.importPdf` | `Import PDF` |
| `library.importImages` | `Import Images` |
| `library.importBackup` | `Import .nen Backup` |
| `library.viewGrid` | `Grid view` |
| `library.viewList` | `List view` |
| `library.sortModified` | `Last modified` |
| `library.sortCreated` | `Date created` |
| `library.sortTitle` | `Title (A–Z)` |
| `library.select` | `Select` |
| `library.selectedCount` | `{count} selected` |
| `library.moveToFolder` | `Move to folder…` |
| `library.duplicate` | `Duplicate` |
| `library.rename` | `Rename` |
| `library.deleteToTrash` | `Move to Trash` |
| `library.emptyFolderTitle` | `This folder is empty` |
| `library.emptyFolderBody` | `Start a fresh notebook or import a PDF to begin annotating.` |
| `library.emptySearchTitle` | `No matches for "{query}"` |
| `library.emptySearchBody` | `Check spelling or clear tag filters to broaden your search.` |
| `library.clearFilters` | `Clear filters` |
| `library.trashTitle` | `Trash` |
| `library.trashNotice` | `Items in Trash are permanently deleted after 30 days.` |
| `library.trashEmptyTitle` | `Trash is empty` |
| `library.trashEmptyBody` | `Deleted notebooks and folders stay recoverable here for 30 days.` |
| `library.trashDaysLeft` | `{days} days left` |
| `library.restore` | `Restore` |
| `library.deletePermanently` | `Delete permanently` |
| `library.emptyTrash` | `Empty Trash` |
| `library.emptyTrashConfirmTitle` | `Empty Trash permanently?` |
| `library.emptyTrashConfirmBody` | `This permanently deletes {count} items from this iPad and moves their Google Drive files to Drive Trash.` |
| `library.recoveredBadge` | `Recovered` |
| `library.recoveredBanner` | `Recovered from this iPad — your unsynced edits were kept safe.` |
| `newNotebook.title` | `New Notebook` |
| `newNotebook.nameLabel` | `Title` |
| `newNotebook.namePlaceholder` | `Organic Chemistry Notes` |
| `newNotebook.coverLabel` | `Cover` |
| `newNotebook.paperLabel` | `Paper` |
| `newNotebook.templateLabel` | `Template` |
| `newNotebook.sizeLabel` | `Page size` |
| `newNotebook.folderLabel` | `Folder` |
| `newNotebook.createCta` | `Create Notebook` |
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
| `editor.previousTool` | `Previous tool` |
| `editor.undo` | `Undo` |
| `editor.redo` | `Redo` |
| `editor.addPage` | `Add page` |
| `editor.recordAudio` | `Record audio` |
| `editor.shareExport` | `Share & export` |
| `editor.focusMode` | `Focus mode` |
| `editor.exitFocus` | `Show toolbar` |
| `editor.more` | `More options` |
| `editor.dockToolbar` | `Toolbar dock` |
| `editor.dockTop` | `Top` |
| `editor.dockBottom` | `Bottom` |
| `editor.dockLeft` | `Left` |
| `editor.dockRight` | `Right` |
| `editor.radialPalette` | `Radial palette` |
| `editor.pencilOnly` | `Apple Pencil only` |
| `editor.paperTemplate` | `Paper & template` |
| `editor.expandRightMargin` | `Expand right margin (+50%)` |
| `editor.marginShrinkWarn` | `Turning off the expanded margin hides notes drawn in the margin area until you turn it back on.` |
| `editor.pageIndicator` | `Page {current} of {total}` |
| `editor.addPageEndCard` | `Add new page` |
| `toolOptions.curatedColors` | `Curated` |
| `toolOptions.okabeIto` | `Okabe-Ito` |
| `toolOptions.customColor` | `Custom` |
| `toolOptions.width` | `Stroke width` |
| `toolOptions.stabilizer` | `Stabilizer` |
| `toolOptions.nibAngle` | `Nib angle` |
| `toolOptions.adaptivePreview` | `Dark paper preview` |
| `toolOptions.savePreset` | `Save as preset` |
| `toolOptions.managePresets` | `Manage presets` |
| `toolOptions.eraserStroke` | `Whole stroke` |
| `toolOptions.eraserPrecise` | `Precise` |
| `toolOptions.eraserHighlighterOnly` | `Highlighter only` |
| `toolOptions.eraserAutoDeselect` | `Return to previous tool after lifting` |
| `toolOptions.highlighterStraight` | `Hold to snap straight line` |
| `toolOptions.lassoFilterTitle` | `Include in selection` |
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
| `text.formatDone` | `Done` |
| `pages.title` | `Page Navigator` |
| `pages.tabPages` | `Pages` |
| `pages.tabOutlines` | `Outlines` |
| `pages.tabBookmarks` | `Bookmarks` |
| `pages.insertBefore` | `Insert page before` |
| `pages.insertAfter` | `Insert page after` |
| `pages.moveUp` | `Move up` |
| `pages.moveDown` | `Move down` |
| `pages.rotate` | `Rotate 90°` |
| `pages.bookmark` | `Bookmark page` |
| `pages.applyCurrent` | `This page` |
| `pages.applyAll` | `All pages` |
| `pages.applyDefault` | `New page default` |
| `audio.recording` | `Recording` |
| `audio.paused` | `Paused` |
| `audio.stop` | `Stop recording` |
| `audio.skipBack` | `Back 15 seconds` |
| `audio.skipForward` | `Forward 15 seconds` |
| `audio.tapInkHint` | `Tap any handwritten stroke to jump to that moment` |
| `search.groupNotebooks` | `Notebooks` |
| `search.groupTextPdf` | `Typed text & PDFs` |
| `search.groupHandwriting` | `Handwriting` |
| `search.hwrOptInPrompt` | `Download the on-device English model (~60 MB) to search handwriting offline.` |
| `search.inNotePlaceholder` | `Find in notebook…` |
| `search.hitCount` | `{current} of {total}` |
| `sync.synced` | `Synced` |
| `sync.syncedAgo` | `Synced · {time}` |
| `sync.syncing` | `Syncing {count} changes…` |
| `sync.offline` | `Offline · {count} saved locally` |
| `sync.reconnect` | `Reconnect Drive` |
| `sync.reconnectShort` | `Reconnect` |
| `sync.error` | `Sync paused` |
| `sync.syncNow` | `Sync now` |
| `sync.connectTitle` | `Sync with your Google Drive` |
| `sync.connectLead` | `Keep your notebooks backed up and synced across iPads using your own Google Drive—free, private, and offline-first.` |
| `sync.connectBulletOwn` | `Stored in a visible NotEnoughNotes folder in your Drive.` |
| `sync.connectBulletScope` | `Only accesses files this app creates—never your other Drive files.` |
| `sync.connectBulletOffline` | `Works 100% offline; changes merge automatically when online.` |
| `sync.connectCta` | `Connect Google Drive` |
| `sync.connectSkip` | `Not now — keep local only` |
| `sync.restoreFromDrive` | `Restore from Google Drive` |
| `sync.versionsTitle` | `Version history` |
| `sync.restoreAsCopy` | `Restore as copy` |
| `sync.folderTrashed` | `Your NotEnoughNotes folder is in Google Drive's trash` |
| `sync.folderDeleted` | `Your NotEnoughNotes folder was deleted from Google Drive` |
| `sync.folderRestore` | `Restore it` |
| `sync.folderUseNew` | `Use a new folder` |
| `sync.updateRequired` | `Update NotEnoughNotes to sync` |
| `state.cantSaveTitle` | `Changes aren't saving to this iPad` |
| `state.cantSaveBody` | `Your recent edits are still in memory. Export a copy before closing.` |
| `state.exportFromMemory` | `Export notebook` |
| `state.retry` | `Retry` |
| `state.storageAlmostFull` | `iPad storage is almost full ({free} left)` |
| `state.storageFullTitle` | `Storage is full` |
| `state.storageFullBody` | `NotEnoughNotes never deletes your notes automatically. Free space or export a backup to continue saving.` |
| `state.readOnlyBanner` | `Opened read-only — update NotEnoughNotes to edit this notebook.` |
| `state.updateReady` | `Update ready` |
| `state.reload` | `Reload` |
| `state.pdfPasswordTitle` | `Enter PDF password` |
| `state.pdfPasswordNote` | `Kept in memory for this session only — never stored or synced.` |
| `state.importError` | `Couldn't import "{filename}" — the file appears damaged or unsupported.` |
| `export.title` | `Export & Share` |
| `export.formatPdf` | `Vector PDF` |
| `export.formatNen` | `NotEnoughNotes Backup (.nen)` |
| `export.styleWysiwyg` | `As shown (WYSIWYG)` |
| `export.stylePrint` | `Print-friendly (white paper)` |
| `export.includeLines` | `Include paper lines` |
| `export.rangeAll` | `All pages ({count})` |
| `export.rangeCurrent` | `Current page ({page})` |
| `export.rangeCustom` | `Custom range` |
| `export.prepareCta` | `Prepare export` |
| `export.shareCta` | `Share…` |
| `export.saveCta` | `Save to Files` |
| `export.noWatermarkNote` | `Vector ink · Selectable text · No watermark` |
| `onboarding.welcomeTitle` | `Welcome to NotEnoughNotes` |
| `onboarding.skipCta` | `Skip & Start Writing` |
| `onboarding.progress` | `{done} of 5 completed` |
| `onboarding.tipUndo` | `Tip: 2-finger tap anywhere to Undo` |
| `onboarding.tipShortcuts` | `Tip: Press ⌘/ anytime for keyboard shortcuts` |
| `onboarding.tipFingerDraw` | `Drawing with your finger? Turn on Draw with finger` |
| `onboarding.installTitle` | `Add NotEnoughNotes to your Home Screen` |
| `onboarding.installBody` | `Installing gives you full-screen writing without browser bars and protects your local notebooks from Safari storage cleanup.` |
| `onboarding.installStep1` | `1. Tap the Share button in Safari's toolbar` |
| `onboarding.installStep2` | `2. Choose "Add to Home Screen"` |
| `onboarding.remindLater` | `Remind later` |
| `settings.title` | `Settings` |
| `settings.general` | `General & Appearance` |
| `settings.pencil` | `Pencil & Touch` |
| `settings.gestures` | `Gestures` |
| `settings.toolbar` | `Toolbar & Presets` |
| `settings.syncStorage` | `Sync & Storage` |
| `settings.recognition` | `Handwriting Recognition` |
| `settings.help` | `Help & Shortcuts` |
| `settings.about` | `About` |
| `settings.themeLabel` | `Appearance` |
| `settings.reduceTransparency` | `Reduce transparency (tinted chrome)` |
| `settings.leftHanded` | `Left-handed layout` |
| `settings.oneFingerLabel` | `One-finger drag on canvas` |
| `settings.oneFingerScroll` | `Scroll (recommended)` |
| `settings.oneFingerDraw` | `Draw` |
| `settings.oneFingerNothing` | `Nothing` |
| `settings.testPadTitle` | `Gesture Test Pad` |
| `settings.testPadHint` | `Try 2-finger tap, 3-finger tap, scribble-to-erase, or draw and hold right here.` |
| `settings.resetDefaults` | `Reset to defaults` |
| `settings.storageProtected` | `Protected` |
| `settings.storageMayClear` | `May be cleared` |
| `settings.hwrTitle` | `English Handwriting Model` |
| `settings.hwrPrivacyNote` | `~60 MB download · Runs 100% on-device. Your handwriting never leaves your iPad.` |
| `settings.hwrDownload` | `Download (~60 MB)` |
| `settings.hwrRemove` | `Remove model` |
| `settings.reopenWelcome` | `Reopen Welcome Notebook` |
| `settings.licenses` | `Open-Source Licenses` |
| `shortcuts.title` | `Keyboard Shortcuts` |
| `shortcuts.searchPlaceholder` | `Filter shortcuts…` |
| `shortcuts.reservedNote` | `System shortcuts ⌘W, ⌘T, ⌘Q, and ⌘H remain reserved by iPadOS.` |
| `common.cancel` | `Cancel` |
| `common.done` | `Done` |
| `common.close` | `Close` |
| `common.save` | `Save` |
| `common.delete` | `Delete` |
