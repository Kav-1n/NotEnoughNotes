# Screen 02 — Notebook Editor

*Route: `#/n/<notebookId>` (optional `?page=<pageId>`) · Presentation: Full-screen canvas with floating opaque chrome islands*  
*PRD IDs: `TOOL-1`, `TOOL-2`, `TOOL-3`, `HIST-1`, `INK-1`–`INK-6`, `PAGE-1`, `PAGE-5` (P1), `PDF-1`, `PDF-3` (P1), `GEST-1`, `GEST-2`, `SET-1` (Left-handed P1)*  
*Mockup: [`../mockups/editor.html`](../mockups/editor.html)*

---

## 1. Purpose & Core Experience

The Notebook Editor is the primary workspace of NotEnoughNotes. Pages form one centered, continuous vertical column separated by a `24 pt` vertical gap (`ADR-0002 §5`) with `≥ 35%` viewport bottom overscroll (`PAGE-1`) so writers never run into the bottom bezel. All chrome floats in opaque neutral panels (`--glass-bg`, hairline `--glass-border`, `--shadow-glass`, `backdrop-filter: none`) above the paper—never pushing or resizing the canvas—keeping **> 90%** of viewport area dedicated to writing in standard mode and **≥ 95%** in Focus Mode (`TOOL-1`, `TOOL-2`).

No brand wordmark appears inside open notebooks (`PRD §8`).

---

## 2. Floating Chrome Architecture & Measurements

When docked **Top** (default), chrome consists of at most **one horizontal row** (`height: 52 pt` at `medium+`, `48 pt` at `compact`) split into up to three opaque chrome islands (`radius.xl: 10px`, hairline `var(--glass-border)`, `padding: 4 pt` / `2 pt` compact, `gap: 0` between `44×44 pt` hit targets so `20 pt` glyphs naturally maintain `24 pt` optical spacing; active `ToolButton` renders as a solid `--accent-solid` `8px` tile with `--icon-on-accent` icon and ringed ink bar):

1. **Left Document Pill:** `‹` Back to Library (`44×44`), Notebook Title (`≥ 912 pt`), and Google Drive **Sync Indicator** when signed in (`≥ 1366 pt`: full-label text + icon chip, e.g., `"Synced"`, `"Reconnect Google Drive"`, `"Sync needs attention"`; `912–1365 pt`: short-label text + icon chip, e.g., `"Reconnect"` with `aria-label="Reconnect, Google Drive"` and `"Sync issue"` with `aria-label="Sync issue, sync needs attention, sync details"`, guaranteeing zero clipping at `1180 pt` and every narrower width; `507–911 pt`: `44×44` icon-only status button with a distinct icon shape per state and accessible name starting with the state text; `off`: no chip anywhere in the editor). Below `912 pt`, the notebook title appears as the header of the More sheet/popover. Starts at `left: 80 pt, top: 20 pt` on `medium+`, strictly clearing top-left `72×44 pt` iPadOS window controls and the `20 pt` edge band (`GEST-1`). On 3-island rows, the Left slot width depends solely on viewport width so tool buttons never shift when sync state or title changes.
2. **Center Writing Capsule (`ToolbarCapsule`):**
   - **Cluster A — Tools:** Pen (`fountain-pen`/`pencil`, active ink color underline bar), Highlighter (`highlighter`), Eraser (`eraser`/`stroke-eraser`/`partial-eraser`), Lasso (`lasso`), Shapes (`shapes`), Text (`type`), Image (`image-plus`). Tapping an already-selected tool opens its Tool Options popover/sheet (`03-tool-options.md`).
   - `1×20 pt` `border.subtle` separator (`margin-inline: 2 pt`).
   - **Cluster B — Quick Switch & Presets:** One-tap **Switch back to previous tool** toggle (`arrow-left-right`, `TOOL-3`, shortcut `X`, moves to top of More at `compact` while `X` key and Pencil double-tap remain active) + **Favorite Presets** (`PresetSlot`, 1–4 visible slots depending on width per [`toolbar-rows.json`](../toolbar-rows.json)).
   - `1×20 pt` separator.
   - **Cluster C — History:** Undo (`undo-2`, `⌘Z`) and Redo (`redo-2`, `⇧⌘Z`) separated by an **`8 pt` gap** (`--space-2`) to prevent mis-taps (`D3 15`). Redo stays visible from `414 pt` up.
3. **Right Utility Pill:** Ends at `right: 20 pt, top: 20 pt`. Houses Record Audio (`mic`), Add Page (`file-plus`, `≥ 1088 pt`), Page Navigator (`panel-right`, `≥ 1366 pt`), Share / Export (`share`, `≥ 1180 pt`), Focus Mode (`focus-mode`, `≥ 1180 pt`), and More (`ellipsis`, with a badge at `compact` for `reconnect` and `error` only — never `off` or `syncing`).
4. **Bottom Non-Writing Corner — Page Indicator Pill (`PageIndicatorPill`):** Floats at **`bottom: 24 pt, left: 20 pt`** for right-handed writers (default) and **`bottom: 24 pt, right: 20 pt`** for left-handed writers (`P1`, `D2f R12`), `height: 44 pt`, showing `panel-right` + `"<bdi>3</bdi> of <bdi>8</bdi>"` (accessible name `"3 of 8, page navigator"`, WCAG 2.5.3). Tapping opens the Page Navigator popover/drawer, which also contains the **Zoom stepper** (`−` / `100%` / `+` / `Fit`). At **`744–1087 pt`** (whenever Add page drops from the top-right pill per `toolbar-rows.json`), a `44×44 pt` **Add page** button sits directly beside the page pill for 1-tap page creation (`R3`, `F1`). Protected by the **palm guard** (`data-pen-active`).

### 2.1 Exact Width-Driven Toolbar Rows & Overflow Order ([`toolbar-rows.json`](../toolbar-rows.json))

ADR-0006 §6 width-class ranges (`compact 320–506`, `medium 507–743`, `regular 744–1023`, `expanded 1024–1365`, `wide 1366+`) remain unchanged. Every editor toolbar row is computed from fixed geometry (`leftInset=80`, `rightInset=20`, `target=44`, `undoRedoGap=8`, `separator=5`, `islandChrome=10`, `islandGap=6`, `titleMin=64`, `syncChipShortMax=116`, `syncChipWideMax=190`) in [`../toolbar-rows.json`](../toolbar-rows.json). Every tool or action dropped from the bar at a given width appears in the More sheet/menu (keyboard shortcut hints inside More render only under `@media (any-pointer: fine)`).

Drop order from the full `1180 pt` row down to `744 pt`: **Share + Focus** → **Add page** (moves to bottom non-writing corner next to Page pill) → **Image** → **Preset 3** → **Text** → **Title + text sync chip → 44×44 sync icon** → **Preset 2**.

| Width Range (pt) | Width Class | Layout & Top Bar | Sync Indicator (when signed in) | Visible Toolbar Controls (Left → Right) | Bottom Non-Writing Corner | More Sheet / Popover |
|---|---|---|---|---|---|---|
| **`320–374`** | `compact` | `top: 48`, `h: 48`, unified | More badge (`reconnect`/`error`) + row 1 of More | **Back, Pen, Eraser, Lasso, Undo, More** (`270 ≤ 280 pt`) | Page Pill | Medium detent (`≈ 45%`), Title, Sync row, Prev tool, **Highlighter**, Shapes, Text, Image, Radial, Presets 1–4, Zoom, Redo, Add page, Find, Record, Focus, Share, Dock, Gestures |
| **`375–413`** | `compact` | `top: 48`, `h: 48`, unified | More badge + row 1 of More | **Back, Pen, Highlighter, Eraser, Lasso, Undo, More** (`314 ≤ 335 pt`) | Page Pill | Same minus Highlighter |
| **`414–506`** | `compact` | `top: 48`, `h: 48`, unified | More badge + row 1 of More | **Back, Pen, Highlighter, Eraser, Lasso, Undo, [8] Redo, More** (`366 ≤ 374 pt`) | Page Pill | Same minus Highlighter & Redo |
| **`507–523`** | `medium` | `top: 20`, `h: 52`, unified `left: 80` | `44×44` icon inside pill | **Back, Sync, Pen, Eraser, Lasso, sep, Undo, [8] Redo, More** (`375 ≤ 407 pt`) | Page Pill | Title header + Highlighter, Shapes, Text, Image, Prev, Presets 1–4, Record, Add page, Share, Focus, Zoom, Find |
| **`524–572`** | `medium` | `top: 20`, `h: 52`, unified `left: 80` | `44×44` icon inside pill | **Back, Sync, sep, Pen, HL, Eraser, Lasso, sep, Undo, [8] Redo, More** (`424 pt`) | Page Pill | Same minus Highlighter |
| **`573–616`** | `medium` | `top: 20`, `h: 52`, unified `left: 80` | `44×44` icon inside pill | + **Prev** (`473 pt`; covers `590×820`) | Page Pill | Same minus Prev |
| **`617–660`** | `medium` | `top: 20`, `h: 52`, unified `left: 80` | `44×44` icon inside pill | + **Shapes** (`517 pt`) | Page Pill | Same minus Shapes |
| **`661–704`** | `medium` | `top: 20`, `h: 52`, unified `left: 80` | `44×44` icon inside pill | + **Preset 1** (`561 pt`) | Page Pill | Same minus Preset 1 |
| **`705–743`** | `medium` | `top: 20`, `h: 52`, unified `left: 80` | `44×44` icon inside pill | + **Record** (`605 pt`) | Page Pill | Same minus Record |
| **`744–775`** | `regular` | `top: 20`, `h: 52`, 3 islands | `44×44` icon in Left pill | Left: Back, Sync · Center: 5 Tools (Pen..Shapes), Prev, Preset 1, Undo `[8]` Redo · Right: Record, More (`632 ≤ 644 pt`) | Page Pill + **Add page** | Title header + Text, Image, Presets 2–4, Share, Focus, Page nav, Zoom, Find |
| **`776–911`** | `regular` | `top: 20`, `h: 52`, 3 islands | `44×44` icon in Left pill | + **Preset 2** (`676 pt`; covers `810`, `820`, `834`) | Page Pill + **Add page** | Title header + Text, Image, Presets 3–4, Share, Focus, Page nav, Zoom, Find |
| **`912–955`** | `regular` | `top: 20`, `h: 52`, 3 islands | Short text chip in Left pill | Left: Back, Title, Sync chip · Center: 5 Tools, Prev, Presets 1–2, Undo `[8]` Redo · Right: Record, More (`812 pt`) | Page Pill + **Add page** | Text, Image, Presets 3–4, Share, Focus, Page nav, Zoom, Find |
| **`956–999`** | `regular` | `top: 20`, `h: 52`, 3 islands | Short text chip in Left pill | + **Text** (`856 pt`) | Page Pill + **Add page** | Image, Presets 3–4, Share, Focus, Page nav, Zoom, Find |
| **`1000–1043`** | `regular` / `expanded` | `top: 20`, `h: 52`, 3 islands | Short text chip in Left pill | + **Preset 3** (`900 pt`; covers `1024×768`) | Page Pill + **Add page** | Image, Preset 4, Share, Focus, Page nav, Zoom, Find |
| **`1044–1087`** | `expanded` | `top: 20`, `h: 52`, 3 islands | Short text chip in Left pill | + **Image** (all 7 tools; `944 pt`; covers `1080×810`) | Page Pill + **Add page** | Preset 4, Share, Focus, Page nav, Zoom, Find |
| **`1088–1179`** | `expanded` | `top: 20`, `h: 52`, 3 islands | Short text chip in Left pill | Right adds **Add page** (`988 pt`; covers `1112`, `1133×744`) | Page Pill | Preset 4, Share, Focus, Page nav, Zoom, Find |
| **`1180–1365`** | `expanded` | `top: 20`, `h: 52`, 3 islands | Short text chip in Left pill | Right adds **Share + Focus** (**full 1180 set**; `1076 ≤ 1080 pt`; covers `1180`, `1194`, `1210`) | Page Pill | Preset 4, Page nav, Paper & Template, Zoom, Find `⌘F`, Radial, Dock, Pencil-Only, Margin, Gestures, Settings |
| **`1366+`** | `wide` | `top: 20`, `h: 52`, 3 islands | Full text chip in Left pill | Center adds **Preset 4**, Right adds **Page Navigator** (`1238 ≤ 1266 pt`; covers `1366`, `1376`) | Page Pill | Paper & Template, Zoom, Find `⌘F`, Radial, Dock, Pencil-Only, Margin, Gestures, Settings |

---

## 3. Edge Docking, Left-Handed Mirroring & Focus Mode

### 3.1 Four-Edge Docking (`TOOL-1`)
- **Supported Edges:** **Top** (default), **Bottom**, **Left** (vertical rail), **Right** (vertical rail).
- **Drag-to-Dock:** Grabbing the subtle capsule edge/blank background and dragging past `24 pt` enters *Dragging* state (`scale(1.03)`, `shadow.lg`). Magnetic Lavender outline drop zones appear along the four safe edges (`top: 20`, `bottom: 24`, `left: 20`, `right: 20`). Releasing snaps via `motion.spring.snappy` (`348 ms`).
- **One-Tap Equivalent (WCAG SC 2.5.7):** **More (`ellipsis`) → Toolbar Dock** segmented control (`Top` · `Bottom` · `Left` · `Right`) AND **Settings → Toolbar & Presets**.
- **Vertical Rail (`dock=left` / `dock=right`):** `width: 52 pt`, `padding: 4 pt`, positioned `left: 20 pt` (or `right: 20 pt`) starting at `top: 96 pt` down to `bottom: 24 pt` (well below `72×44` and Left Document Pill, clearing the Home indicator). Visible items are chosen deterministically by viewport height from `toolbar-rows.json` (`verticalRows`: `≥ 768 pt` keeps all 14 buttons; `724–767 pt` e.g. `1133×744` drops Preset 4; shorter heights drop Image → Preset 3 → Text → Preset 2 cleanly with zero clipping). Left/Right top utility pills remain quietly at `top: 20 pt`.
- **Bottom Dock (`dock=bottom`):** Horizontal `52 pt` capsule centered at `bottom: 24 pt` (clears both Home indicator and `20 pt` edge band). Top-left keeps Back+Title (`left: 80, top: 20`), top-right keeps Utility Pill (`right: 20, top: 20`), bottom-right keeps Page Pill with `≥ 16 pt` clearance from the centered capsule.

### 3.2 Handedness & Palm Safety (`SET-1` P1, `ADR-0006 §2/§10`, D2f R12)
One consistent rule governs corner chrome across both hands (device setting **Writing hand: Right-handed / Left-handed**, default **Right-handed**, configured in Settings → Pencil & Touch):
1. **Non-Writing Bottom Corner:** `PageIndicatorPill`, the Focus Mode exit puck, and audio controls sit in the bottom corner on the **non-writing side** — **bottom-left** (`left: 20 pt, bottom: 24 pt`) for **right-handed** writers (default), and **bottom-right** (`right: 20 pt, bottom: 24 pt`) for **left-handed** writers.
2. **Popover Direction:** Tool and menu popovers open toward the **non-writing side** when there is room so they never open under the resting hand.
3. **Toolbar Dock Is User's Choice:** Top, Bottom, Left, or Right docking remains the user's explicit choice (left-handed users may choose Right rail or Top/Bottom freely).
4. **Palm Guard (`ADR-0006 §2`):** Chrome overlays ignore touch activations while an Apple Pencil contact is active and during the post-pen touch lockout (`300 ms` default), keyed off root `[data-pen-active="true"]` set by the input layer (`pointer-events: none` on `.nen-palm-guarded` controls). Audio controls require a deliberate tap.
5. Top-left `72×44 pt` iPadOS window controls remain OS-fixed.

### 3.3 Focus Mode (`TOOL-2`)
- **Entry:** 1-tap `Focus Mode` button (top-right pill or More menu), keyboard `⌘.`, or `P1` stationary 4-finger tap (default Off in Settings).
- **Visual State:** All top chrome islands and the bottom Page Indicator Pill collapse into a single **`44×44 pt` circular opaque chrome Exit Puck** (`FocusPuck`, `radius.full`) showing the Lucide `minimize` exit glyph + tiny active ink dot (G1 decision 4, Kavin 2026-12-08).
- **Resting & Draggable Position:** Rests in the **non-writing bottom corner** (`bottom: 24 pt, left: 20 pt` for right-handed default; `bottom: 24 pt, right: 20 pt` for left-handed). Users can drag the puck to snap to any of the four safe corners (`top: 20/right: 20`, `bottom: 24/right: 20`, `bottom: 24/left: 20`, `top: 56/left: 20` clearing `72×44`).
- **Interactions:** Single tap restores full chrome immediately; long-press (or `Shift+F10`) opens the 6-slot Radial Palette without exiting Focus Mode. If audio is recording, a tiny `status.recording` dot + `MM:SS` badge attaches quietly beside the puck.

### 3.4 Honest Chrome-Area Budget (`R10`)

Canvas % is measured on resting writing states as `1 − (union area of all visible fixed/absolute/sticky chrome elements not part of the page/canvas ÷ viewport area)` — never self-tagged `[data-chrome]` boxes. Thresholds: **`≥ 90%`** at `regular` and wider, **`≥ 95%`** in Focus Mode, and **`≥ 85%`** target (reported honestly) at `compact` and `medium`. Exact measured numbers for every resting writing shot are logged in `docs/notes/D2f.md` by `shoot_d2.py`.

### 3.5 More Menu Grouping (`MoreMenu.tsx` & `toolbarItems.ts`)

Items that overflow from the toolbar (per [`toolbar-rows.json`](../toolbar-rows.json)) and persistent `EXTRA_MORE` rows are grouped into four sections in `MoreMenu.tsx`:
- **Tools (`editor.moreGroupTools`):** Overflowing writing tools (`pen`, `highlighter`, `eraser`, `lasso`, `shapes`, `text`, `image`, `previousTool`, `preset1`–`preset4`, `undo`, `redo`), any tools hidden via Settings → Visible Toolbar Tools, plus persistent rows: `palette.radial` (Open radial palette), `toolbar.dockOptions` (Toolbar dock), `tool.select:tape` (Study Tape), `zoomBox.toggle` (Zoom Box), `elements.open` (Elements), `audio.openPlayer` (Recordings), and `tool.select:laser` (Laser pointer).
- **Page (`editor.moreGroupPage`):** Overflowing page/canvas actions (`addPage`, `pageNavigator`, `record`, `focus`), plus persistent rows: `page.prev`, `page.next`, `page.paperTemplate`, `page.toggleRightMargin`, `view.zoom100`, `view.zoomFit`, `tape.revealAll`, `tape.hideAll`, `pdf.insertPages`, and `find.inNotebook` (the editor renders `find.inNotebook` without a shortcut hint — `⌘F` still opens Find via `find.open`; `MoreMenu`'s legacy `onFind` `⌘F` row only renders when a host passes `onFind`, which the editor does not).
- **Share (`editor.moreGroupShare`):** Overflowing `share` (`Share & export`) plus persistent `view.presentToggle` (Present).
- **Help (`editor.moreGroupHelp`):** Persistent `help.shortcuts` (`Gestures & shortcuts`).

### 3.6 Zoom Box Docked Pane & Target Frame (`INK-8`, `B3x`)
- Toggled from More → Tools → **Zoom box** (`zoomBox.toggle`, `zoom-window` custom glyph). Docks an elevated full-width pane (`ZoomBoxPane`, `bg.surfaceElevated`, `1px` `border.subtle` bottom divider) with an interactive page overview (`height: 112 px` at `≥ 507 pt`, `64 px` at `compact` `≤ 506 pt` / short viewports) and a `2px` `border.accent` **target frame** (with subtle surface contrast halo; transparent fill under Reduced Transparency).
- Controls strip (`≥ 44×44 pt` targets): frame back/advance/previous-line/new-line buttons (`Return` advances to next line), magnification stepper, **Auto-advance** `Switch`, and Close. While Zoom Box is open, the bottom-corner Recordings pill hides cleanly.

---

## 4. PDF Pages & Expandable Right Margin (`PDF-1`, `PDF-3`, `PAGE-5`)

- **Uninverted Printing Fidelity:** Imported PDF pages keep their authentic printed background even in Dark Mode chrome (`PAGE-3`). Highlighter compositing checks the PDF page's measured luminance (`multiply` at α `0.48` on white/light slides, `ADR-0002 §6`).
- **Interactive PDF Links (`PDF-3`, P1):** Tapping an internal PDF link with a finger jumps directly to the destination page (even while Pen is selected) and presents a persistent **`‹ Back to page 18`** pill (`44 pt` tall, non-writing corner) with **no timeout** — it clears automatically on the next navigation (`R11`). External links prompt a small non-modal confirm chip showing the target domain.
- **Missing-Blob Placeholders (`R2g`, ADR-0003 §6, ADR-0004 §9):** Any image or PDF page whose binary blob is not yet on this iPad renders a calm dashed placeholder frame in one of three exact states: **`"Downloading…"`** (with progress indicator), **`"Available when online"`** (when offline), or **`"Not uploaded yet from {device}"`** (when another device hasn't finished uploading it).
- **+50% Expandable Right Margin (`PAGE-5`, P1):** Toggled per page in More → *Expand right margin (+50%)* or Paper & Template sheet. Widens the page box to `1.5×` with a subtle vertical dashed divider (`border.control`) separating the original PDF slide from a softly ruled annotation margin (rendered in the notebook's paper token). Turning it off when margin strokes exist opens a non-destructive confirmation warning (`editor.marginShrinkWarn`).

---

## 5. Components Used (from `components.md`)
`ToolbarCapsule` (1.1), `ToolButton` (1.2), `PresetSlot` (1.3), `Popover` (2.1), `ContextMenu` (2.3), `ToastPill` (2.4), `PageIndicatorPill` (D2.3), `SafetyBanner` (D2.4), `ReconnectChip` (D2.5), `RecordingPill` (5.2), `SyncStatusIndicator` (5.1).

---

## 6. Gesture Parity, Keyboard, VoiceOver & Edge Cases

- **Every Gesture Has a 1-Tap Control:**
  - `2-finger tap` Undo → `Undo` button (`44×44`) / `⌘Z`
  - `3-finger tap` Redo → `Redo` button (`44×44`, visible from `507 pt` up, `8 pt` gap after Undo) / `⇧⌘Z`
  - `Pinch zoom` → Zoom `−` / `Fit` / `+` stepper in **both** the Page Pill popover and More / `⌘-`, `⌘0`, `⌘+`
  - `Pencil double-tap` → `Switch back to previous tool` button (`TOOL-3`, top of More at `compact`) / `X`
  - `Pencil Pro squeeze` → `Open radial palette` in More / Focus Puck long-press / `R`
  - `4-finger tap Focus` → `Focus Mode` button / `⌘.`
  - `Scribble-to-erase` → `Eraser` tool button / `E`
  - `Draw & hold shape` → `Shapes` tool button / `S`
- **VoiceOver, Landmarks & Focus Order (`R5`, `R6`, `m8`):** Skip link `"Skip to page"` (visible on focus) → Left Pill → Center Capsule (`role="toolbar"`, roving `tabindex`) → Right Pill → Page Indicator Pill (name starts with visible `"3 of 8"`, `<bdi>` numerals). `#editor-main` is a **programmatic focus target (`tabindex="-1"`)** reached through the `"Skip to page"` link; `Tab` continues directly to the page navigator, and the canvas itself is **not** a `Tab` stop (so keyboard users are never trapped). Page wrappers never nest interactive controls inside `role="img"`.
- **Edge Cases (`R2`):**
  - **Read-Only newer schema (`R2c`):** Disables drawing/editing buttons (`aria-disabled="true"`), displays `SafetyBanner` (`"Update NotEnoughNotes to edit this notebook"`), keeps Scroll/Zoom/Search/Export active.
  - **Can't save (`R2l`):** After 2 s of save errors, persistent `SafetyBanner` (`status.danger`) below top chrome with **`Export notebook`** from memory; writing stays uninterrupted.
  - **Another tab updated (`R2e`):** Persistent `SafetyBanner` (`"NotEnoughNotes was updated in another tab"` + **`Reload`**) stays until reload.
  - **Fixed coordinate space (`R13`):** Each page scales uniformly as a fixed LTR coordinate space (never reflowing typed text independently of ink, even at `320 pt` or in RTL chrome).
