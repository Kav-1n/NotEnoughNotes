# Screen 11 — Settings

*Route: `#/settings/<section>` (`general`, `pencil`, `gestures`, `toolbar`, `sync`, `recognition`, `help`, `about`)*  
*Presentation: Centered 2-pane `Sheet` (`width: min(920px, calc(100vw - 40px))`, `height: min(720px, calc(100vh - 88px))`) at `regular+` (`≥ 744 pt`); Full-screen 1-pane navigation stack (`Section List ↔ Section Detail` with `‹ Settings` back button) at `compact` / `medium` (`< 744 pt`)*  
*PRD IDs: `SET-1`, `SET-2`, `GEST-3`, `SRCH-2`, `TOOL-2`, `SYNC-3`, `SYNC-5` (P1)*  
*Mockup: [`../mockups/settings.html`](../mockups/settings.html)*

---

> Amended 2026-12-08 (B10 R7): the English HWR model download is ≈ 83 MB (model plus ONNX Runtime), shown as `{size}`.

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
- **Reduce Transparency (`Switch`, P0, `R7`):** Sets root `[data-reduce-transparency]` and switches every translucent surface to solid opaque `--glass-rt-bg` with `backdrop-filter: none` (also follows `@media (prefers-reduced-transparency: reduce)`). *(There is no in-app contrast toggle; increased contrast follows `@media (prefers-contrast: more)` and root `[data-contrast="more"]` from the platform bridge.)*
- **New Notebook Defaults:** Default Paper (`Crisp White` / `Warm Ivory` / `Lavender Mist` / `Night Slate` / `OLED`), Default Template (`Lined`), Default Size (`A4` / `Letter`).
- **Contextual Tips (`Switch`):** Toggle one-time gesture hints (`ONB-2`).

### 2.2 Pencil & Touch (`#/settings/pencil`, `SET-1`, `GEST-1`, `GEST-2`)
- **One-Finger Drag on Canvas (`SegmentedControl`):** **`Scroll`** *(default, PRD §11)* · `Draw` · `Nothing`. Clear footnote: *"Two fingers always scroll and zoom regardless of this setting."*
- **Apple Pencil Hover Preview (`Switch`):** Show nib footprint / eraser ring up to 12 mm above glass.
- **Writing Hand (`SegmentedControl`, P1, device-only `ADR-0006 §10`, `R12`):** **`Right-handed`** *(default)* · `Left-handed`. Places the page pill, Focus exit puck, and audio controls in the bottom corner on the **non-writing side** (bottom-left for right-handed; bottom-right for left-handed) and opens popovers toward the non-writing side when there is room. Toolbar dock (`Top / Bottom / Left / Right`) stays the user's choice.
- **USB-C Pencil Note:** Quiet info row noting velocity-based width activates automatically when a Pencil reports zero pressure.

### 2.3 Gestures & Live Test Pad (`#/settings/gestures`, `GEST-3`)
- **Touch History Gestures:**
  - **2-Finger Tap Undo:** `Single` *(default)* · `Double` · `Off`
  - **3-Finger Tap Redo:** `Single` *(default)* · `Double` · `Off`
  - **Hold to Repeat Undo/Redo:** Toggle + `Slider` (`400 ms – 1200 ms`, step `50 ms`, default `600 ms`; matches `ADR-0006 §5` and `GESTURE_RANGES['hold.delayMs']`)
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
- **Focus Puck Corner (`SegmentedControl`, device setting `toolbar.puckCorner`):** `Automatic` (non-writing bottom corner) · `Top left` · `Top right` · `Bottom left` · `Bottom right`.
- **Visible Toolbar Tools:** Reorderable list (`↑` / `↓` buttons + drag handles) with visibility `Switch` per tool (Radial Palette has no pinned toolbar button; it opens via gesture, More → Open radial palette, Focus puck long-press, or `R`).
- **Radial Palette (6 Slots):** Six configurable slot rows (Slots 1–6), each opening a choice menu of default and registered tool/preset/history actions, plus **`Reset to defaults`**.
- **Favorite presets:** List of saved tool, color, width, and pen smoothing presets with Rename, Reorder (`↑`/`↓`), and Delete.

### 2.5 Sync & Storage (`#/settings/sync`, `SET-2`, `SYNC-2`, `SYNC-3`, `SYNC-5`, `R1`, `R2i`, `R8`)
- **Google Drive Sync Card — Three States (`R2i`):**
  1. **`off` (not signed in):** Shows `cloud-off` + **`"Sync is off"`**, calm copy *"Your notebooks are saved on this iPad. Sign in with Google Drive to back them up and sync across iPads."*, and primary `44 pt` filled button **`Turn on sync`**.
  2. **Signed-in state:** Connected email, live ADR-0004 §14 status badge (`Synced`, `Syncing…`, `Offline`, `Reconnect Google Drive`, `Sync needs attention`), *"All changes saved on this iPad"* / *"Backed up to Google Drive {time}"*, **`Sync now`**, **`Export PDF backups`**, **`Version history…`** (`P1`), and **`Sign out`**.
  3. **Sign-out confirmation (`Dialog`, `role="alertdialog"`, initial focus on `Cancel`):** Title *"Sign out of Google Drive?"*, body **`"Your notes stay on this iPad. Sync stops until you sign in again."`**, actions **`Sign out`** / **`Cancel`**.
- **Local Storage & Persistence Card (`SYNC-1`, `R8`):**
  - Usage bar from `navigator.storage.estimate()` (`"412 MB used of 16.0 GB available"`), breakdown (Notebooks, Audio, Handwriting model, Trash).
  - **Storage Protection Badge (`PRD SET-2`):** **`Protected`** (`shield-check` + `status.success`, *"Your iPad won't clear your notes automatically."*) vs **`May be cleared`** (`triangle-exclamation-point` + `status.warning`, *"Safari may clear browser data if you don't open this site for 7 days or when storage is low."*) + 1-tap **`Request protection`** button and Home Screen install tip when running in a Safari tab.
- **Library Backup (`.nenbackup`, P1, `R13`):** **`Export library backup`** and **`Import library backup…`** buttons (`SYNC-5`). *(Single notebooks use `.nen` via Export & Share.)*

### 2.6 Handwriting Recognition (`#/settings/recognition`, `SRCH-2`, `SEL-3`, `R2n`)
- **English Handwriting Model (`≈ 83 MB`, shown as `{size}` from the model manifest):**
  - Clear privacy card: *"Runs on this iPad. Nothing downloads until you turn it on, and your handwriting never leaves your device."*
  - States: *Not installed* (`Download ({size})`), *Downloading* (`ProgressIndicator` + `"Downloading English handwriting model · 38 of 83 MB"` + `Cancel`), *Installed* (`status.success` badge + `"Recognizing handwriting · 4 of 8 pages"` when indexing idle pages + `Remove handwriting model` button).

### 2.7 Help (`#/settings/help`)
- **`Gestures & shortcuts (⌘/)`** → opens `ShortcutOverlay`.
- **`Reopen Welcome notebook`** → navigates to `#/n/WELCOME_NOTEBOOK_ID`.

### 2.8 About (`#/settings/about`, `SET-2`, PRD §8)
- Centered **NotEnoughNotes** app icon (`64×64` squircle), wordmark **"NotEnoughNotes"**, muted subtitle **"Made by Kav1n"**, Version `1.0.0`, and calm philosophy statement (*"Calm handwriting & PDF notes that work without a connection and back up to your own Google Drive. Free, private, and built for Apple Pencil."*).
- **Open-Source Credits Viewer:** The only place in the app where internal library names appear (`R8`): React (MIT), Yjs (MIT), TipTap (MIT), Lucide v1.88.0 (ISC), PDF.js (Apache-2.0), `@cantoo/pdf-lib` (MIT), MiniSearch (MIT), ONNX Runtime Web (MIT), Inter / Plus Jakarta Sans / Newsreader / JetBrains Mono / Patrick Hand (SIL OFL 1.1).
