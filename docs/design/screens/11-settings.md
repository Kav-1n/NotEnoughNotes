# Screen 11 — Settings

*Route: `#/settings/<section>` (`general`, `pencil`, `gestures`, `toolbar`, `sync`, `recognition`, `help`, `about`)*  
*Presentation: Centered 2-pane `Sheet` (`width: min(920px, calc(100vw - 40px))`, `height: min(720px, calc(100vh - 88px))`) at `regular+` (`≥ 744 pt`); Full-screen 1-pane navigation stack (`Section List ↔ Section Detail` with `‹ Settings` back button) at `compact` / `medium` (`< 744 pt`)*  
*PRD IDs: `SET-1`, `SET-2`, `GEST-3`, `SRCH-2`, `TOOL-2`, `SYNC-3`, `SYNC-5` (P1)*  
*Mockup: [`../mockups/settings.html`](../mockups/settings.html)*

---

## 1. Layout per Width Class

- **`wide` (`1366+`) / `expanded` (`1024–1365`) / `regular` (`744–1023`):**
  - Left master sidebar (`260 pt` expanded / `232 pt` regular, `bg.surfaceSubtle`) lists all 8 sections (`44+ pt` rows with `32×32` tinted icon badges).
  - Right detail pane (`bg.app`, `padding: 20–24 pt`, scrollable) shows grouped `nen-list-card` preference cards with `Done` (`44×44 pt`) button pinned top-right.
- **`compact` (`320–506`) & `medium` (`507–743`):**
  - Single-column navigation stack clearing `72×44 pt` window controls (`top: 48 pt` at compact). Detail header shows `‹ Settings` back button (`44×44`) on left and `Done` on right.

---

## 2. Eight Sections & Complete Contents

### 2.1 General & Appearance (`#/settings/general`, `SET-1`)
- **Appearance (`SegmentedControl`):** `System` · `Light` (`#F8F7FC`) · `Dark` (`#191820`). Updates `<meta name="theme-color">` immediately.
- **Reduce Transparency (Tinted Chrome) (`Switch`, P0):** Immediately switches translucent Lavender Glass surfaces to solid opaque `--glass-rt-bg` (`iPadOS 27` readability parity).
- **New Notebook Defaults:** Default Paper (`Crisp White` / `Warm Ivory` / `Lavender Mist` / `Night Slate` / `OLED`), Default Template (`Lined`), Default Size (`A4` / `Letter`).
- **Contextual Tips (`Switch`):** Toggle one-time gesture hints (`ONB-2`).

### 2.2 Pencil & Touch (`#/settings/pencil`, `SET-1`, `GEST-1`, `GEST-2`)
- **One-Finger Drag on Canvas (`SegmentedControl`):** **`Scroll`** *(default, PRD §11)* · `Draw` · `Nothing`. Clear footnote: *"Two fingers always scroll and zoom regardless of this setting."*
- **Apple Pencil Hover Preview (`Switch`):** Show nib footprint / eraser ring up to 12 mm above glass.
- **Left-Handed Layout (`Switch`, P1):** Mirrors vertical tool rail to right edge, popover opening direction leftward, and Focus puck / Page indicator to bottom-left.
- **USB-C Pencil Note:** Quiet info row noting velocity-based width activates automatically when a Pencil reports zero pressure.

### 2.3 Gestures & Live Test Pad (`#/settings/gestures`, `GEST-3`)
- **Touch History Gestures:**
  - **2-Finger Tap Undo:** `Single` *(default)* · `Double` · `Off`
  - **3-Finger Tap Redo:** `Single` *(default)* · `Double` · `Off`
  - **Hold to Repeat Undo/Redo:** `Slider` (`Off` / `300 ms – 1500 ms`, default `600 ms`)
- **Canvas & Pen Gestures:**
  - **1-Finger Long-Press:** `Context menu` *(default)* · `Radial palette` · `Off`
  - **Scribble-to-Erase (`Switch`):** Default On
  - **Draw & Hold Shape Snap (`Switch` + hold delay selector):** Default On (`~450 ms`)
  - **Fast Pinch-in Fit-Width (`Switch`, P1):** Default On
  - **4-Finger Stationary Tap Focus (`Switch`, P1):** Default **Off**
- **Embedded Live Gesture Test Pad (`GestureTestPad`, `components.md §D2.6`):**
  - Ruled mini paper surface (`min-height: 196 pt`) right inside the Gestures pane so users test new settings immediately without leaving Settings.
  - Bottom reactive chip strip (`2-Finger Undo`, `3-Finger Redo`, `Scribble Erase`, `Hold Shape`, `1-Finger Scroll`) illuminates with `status.success` + `circle-check` on trigger, paired with `Clear Pad` and **`Reset to Defaults`** (`44×44+ pt`).

### 2.4 Toolbar & Presets (`#/settings/toolbar`, `TOOL-2`)
- **Default Dock Position (`SegmentedControl`):** `Top` · `Bottom` · `Left` · `Right`.
- **Visible Toolbar Tools:** Reorderable list (`↑` / `↓` buttons + drag handles) with visibility `Switch` per tool (including optional pinned **Radial Palette** trigger).
- **Favorites Presets Manager:** List of saved tool+color+width+stabilizer combos with Rename, Reorder (`↑`/`↓`), and Delete.

### 2.5 Sync & Storage (`#/settings/sync`, `SET-2`, `SYNC-2`, `SYNC-3`, `SYNC-5`)
- **Google Drive Sync Card:**
  - Connected email, live status badge (`Synced · 1m ago` / `Reconnect Drive` / `Offline`), `NotEnoughNotes/` folder info, **`Sync Now`**, **`Export PDF Backups`**, and **`Disconnect`** (confirm `Dialog` confirming local notes stay untouched).
- **Local Storage & Persistence Card (`SYNC-1`):**
  - Usage bar from `navigator.storage.estimate()` (`"412 MB used of 16.0 GB available"`), breakdown (Notebooks, Audio, HWR Model, Trash).
  - **Storage Protection Badge:** **`Protected`** (`shield-check` + `status.success`) vs **`May be cleared`** (`triangle-exclamation-point` + `status.warning`) from `navigator.storage.persisted()` + 1-tap **`Request Protection`** button and Home Screen install tip when running in a Safari tab.
- **Full Library Backup (`.nenbackup`, P1):** **`Export Full Backup`** and **`Import Backup…`** buttons (`SYNC-5`).

### 2.6 Handwriting Recognition (`#/settings/recognition`, `SRCH-2`, `SEL-3`)
- **English On-Device Model (`~60 MB`):**
  - Clear privacy card: *"Runs 100% on-device. Zero bytes download until you opt in, and your handwriting never leaves your iPad."*
  - States: *Not installed* (`Download ~60 MB`), *Downloading* (`ProgressIndicator` + MB readout + `Cancel`), *Installed* (`status.success` badge + *"Indexing new pages when idle"* + `Remove model` button).

### 2.7 Help (`#/settings/help`)
- **`Keyboard Shortcuts (⌘/)`** → opens `ShortcutOverlay`.
- **`Gesture Reference`** → opens Gestures tab inside Help overlay.
- **`Reopen Welcome Notebook`** → navigates to `#/n/welcome`.

### 2.8 About (`#/settings/about`, `SET-2`, PRD §8)
- Centered **NotEnoughNotes** app icon (`64×64` squircle), wordmark **"NotEnoughNotes"**, muted subtitle **"Made by Kav1n"**, Version `1.0.0`, and calm philosophy statement (*"Free, open-source, offline-first note-taking. No subscriptions, no paywalls, no ads, no telemetry."*).
- **Open-Source Licenses Viewer:** Expandable clean list citing every shipped dependency and asset license (React MIT, Yjs MIT, Lucide v1.88.0 ISC, pdf.js Apache-2.0, `@cantoo/pdf-lib` MIT, TipTap MIT, MiniSearch MIT, ONNX Runtime Web MIT, Inter / Plus Jakarta Sans / Newsreader / JetBrains Mono / Patrick Hand SIL OFL 1.1).
