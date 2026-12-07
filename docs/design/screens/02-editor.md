# Screen 02 — Notebook Editor

*Route: `#/n/<notebookId>` (optional `?page=<pageId>`) · Presentation: Full-screen canvas with floating Lavender Glass chrome*  
*PRD IDs: `TOOL-1`, `TOOL-2`, `TOOL-3`, `HIST-1`, `INK-1`–`INK-6`, `PAGE-1`, `PAGE-5` (P1), `PDF-1`, `PDF-3` (P1), `GEST-1`, `GEST-2`, `SET-1` (Left-handed P1)*  
*Mockup: [`../mockups/editor.html`](../mockups/editor.html)*

---

## 1. Purpose & Core Experience

The Notebook Editor is the primary workspace of NotEnoughNotes. Pages form one centered, continuous vertical column separated by a `24 pt` vertical gap (`ADR-0002 §5`) with `≥ 35%` viewport bottom overscroll (`PAGE-1`) so writers never run into the bottom bezel. All chrome floats in Lavender Glass above the paper—never pushing or resizing the canvas—keeping **> 90%** of viewport area dedicated to writing in standard mode and **≥ 95%** in Focus Mode (`TOOL-1`, `TOOL-2`).

No brand wordmark appears inside open notebooks (`PRD §8`).

---

## 2. Floating Chrome Architecture & Measurements

When docked **Top** (default), chrome consists of at most **one horizontal row** (`height: 52 pt` at `medium+`, `48 pt` at `compact`) split into up to three light Lavender Glass islands (`radius.full`, `padding: 4 pt` / `2 pt` compact, `gap: 0` between `44×44 pt` hit targets so `20 pt` glyphs naturally maintain `24 pt` optical spacing):

1. **Left Document Pill:** `‹` Back to Library (`44×44`), Notebook Title + quiet Sync dot/icon trigger (`min-height: 44 pt`, opens Document Info / Sync popover). Starts at `left: 80 pt, top: 20 pt` on `medium+`, strictly clearing top-left `72×44 pt` iPadOS window controls and the `20 pt` edge band (`GEST-1`).
2. **Center Writing Capsule (`ToolbarCapsule`):**
   - **Cluster A — Tools:** Pen (`fountain-pen`/`pencil`, active ink color underline bar), Highlighter (`highlighter`), Eraser (`eraser`/`stroke-eraser`/`partial-eraser`), Lasso (`lasso`), Shapes (`shapes`), Text (`type`), Image (`image-plus`). Tapping an already-selected tool opens its Tool Options popover/sheet (`03-tool-options.md`).
   - `1×20 pt` `border.subtle` separator (`margin: 0 3 pt`, `7 pt` total).
   - **Cluster B — Quick Switch & Presets:** One-tap **Previous Tool** toggle (`arrow-left-right`, `TOOL-3`, shortcut `X`, swaps current ↔ prior tool immediately) + **Favorites Preset Slots** (`PresetSlot`, 1–4 visible slots depending on width class).
   - `1×20 pt` separator (`7 pt`).
   - **Cluster C — History:** Undo (`undo-2`, `⌘Z`) and Redo (`redo-2`, `⇧⌘Z`).
3. **Right Utility Pill:** Ends at `right: 20 pt, top: 20 pt`. Houses Record Audio (`mic`), Add Page (`file-plus`), Page Navigator (`panel-right`, at `wide`), Share / Export (`share`), Focus Mode (`focus-mode`), and More (`ellipsis`).
4. **Bottom-Right Page Indicator Pill (`PageIndicatorPill`):** Floats at `bottom: 24 pt, right: 20 pt` (`left: 20 pt` in Left-Handed mode), `height: 44 pt`, showing `panel-right` + `"3 / 8"` (+ zoom % when ≠ Fit-Width). Acts simultaneously as scroll position feedback and 1-tap Page Navigator toggle (`PAGE-2`).

### 2.1 Responsive Breakdown & Exact Overflow Order (320 pt – 1366+ pt)

As window width narrows, controls move cleanly into the **`More` (`ellipsis`) overflow popover** in strict reverse priority order (least-frequent document actions first, core ink & undo last):
`Page Nav (already on Page Pill) → Focus Mode → Share → Add Page → Image → Text → Preset 4 → Preset 3 → Record → Shapes → Redo → Preset 2 → Lasso → Preset 1 → Highlighter`.

| Width Class | Viewport Example | Top Row Position & Height | Left Pill (pt) | Center Writing Capsule (pt) | Right Pill (pt) | Bottom Page Pill (pt) | Overflow Popover Contents |
|---|---|---|---|---|---|---|---|
| **wide** (`1366+`) | `1366×1024` | `top: 20 pt`, `h: 52 pt`, `left ≥ 80 pt` | Back + Title/Sync (`204 × 52`) | 7 Tools + Prev + 4 Presets + Undo/Redo (`640 × 52`) | Record, Add Page, Page Nav, Share, Focus, More (`272 × 52`) | `116 × 44` | Paper & Template, Find `⌘F`, Radial Palette, Dock Position, Pencil-Only, Expand Margin, Shortcuts `⌘/`, Settings |
| **expanded** (`1024–1365`) | `1180×820` | `top: 20 pt`, `h: 52 pt`, `left ≥ 80 pt` | Back + Title/Sync (`184 × 52`) | 7 Tools + Prev + 3 Presets + Undo/Redo (`596 × 52`) | Record, Add Page, Share, Focus, More (`228 × 52`) | `116 × 44` | Same as wide + Page Navigator shortcut |
| **regular** (`744–1023`) | `820×1180` / `744×1133` | `top: 20 pt`, `h: 52 pt`, `left ≥ 80 pt` | `≥ 860`: Back + Title (`132 × 52`); `744–859`: Back (`52 × 52`) | 5 Tools (Pen..Shapes) + Prev + 2 Presets + Undo/Redo (`462 × 52`) | Record, More (`96 × 52`) | `112 × 44` | + Text, Image, Preset 3–4, Add Page, Share, Focus Mode |
| **medium** (`507–743`) | `590×820` | `top: 20 pt`, `h: 52 pt`, unified pill `left ≥ 80 pt` | Folded into unified pill | Unified: Back · Pen, HL, Eraser, Lasso · Prev, Preset 1 · Undo, Redo, More (`469 × 52`; `<560`: drops Preset 1 & Redo → `374 × 52`) | Folded into unified pill | `100 × 44` | + Shapes, Text, Image, Presets 2–4, Record, Add Page, Share, Focus Mode |
| **compact** (`320–506`) | `375×820` / `320×820` | `top: 48 pt` (clears `72×44` traffic lights), `h: 48 pt`, centered `≥ 20 pt` margins | Folded into unified pill | `375`: Back · Pen, HL, Eraser, Prev · Undo, More (`326 × 48`); `320`: Back · Pen, Prev, Eraser · Undo, More (`278 × 48`) | Folded into unified pill | `76 × 44` (`3/8`) | All remaining tools, Presets row, Redo, Record, Add Page, Share, Focus, Dock, Paper & Template, Find, Settings |

---

## 3. Edge Docking, Left-Handed Mirroring & Focus Mode

### 3.1 Four-Edge Docking (`TOOL-1`)
- **Supported Edges:** **Top** (default), **Bottom**, **Left** (vertical rail), **Right** (vertical rail).
- **Drag-to-Dock:** Grabbing the subtle capsule edge/blank background and dragging past `24 pt` enters *Dragging* state (`scale(1.03)`, `shadow.lg`). Magnetic Lavender outline drop zones appear along the four safe edges (`top: 20`, `bottom: 24`, `left: 20`, `right: 20`). Releasing snaps via `motion.spring.snappy` (`348 ms`).
- **One-Tap Equivalent (WCAG SC 2.5.7):** **More (`ellipsis`) → Toolbar Dock** segmented control (`Top` · `Bottom` · `Left` · `Right`) AND **Settings → Toolbar & Presets**.
- **Vertical Rail (`dock=left` / `dock=right`):** `width: 52 pt`, `padding: 4 pt`, positioned `left: 20 pt` (or `right: 20 pt`) and vertically centered starting `top ≥ 96 pt` (well below `72×44` and Left Document Pill). Houses vertical stack of core tools + separator + Prev Tool + 3 Presets + Undo/Redo (`max-height: calc(100vh - 144px)`, internal touch scroll on short landscape viewports). Left/Right top utility pills remain quietly at `top: 20 pt`.
- **Bottom Dock (`dock=bottom`):** Horizontal `52 pt` capsule centered at `bottom: 24 pt` (clears both Home indicator and `20 pt` edge band). Top-left keeps Back+Title (`left: 80, top: 20`), top-right keeps Utility Pill (`right: 20, top: 20`), bottom-right keeps Page Pill with `≥ 16 pt` clearance from the centered capsule.

### 3.2 Left-Handed Mirroring (`SET-1`, P1)
Toggling **Left-Handed Layout** in Settings → Pencil & Touch (or Toolbar menu):
1. Defaults vertical rail docking to the **Right edge** (`right: 20 pt`) so the non-dominant right thumb reaches tools without crossing the left writing wrist.
2. Opens all tool popovers to the **left** of a right-docked rail (or right-aligned away from the left wrist when top-docked).
3. Mirrors the bottom `PageIndicatorPill` and Focus Exit Puck to **bottom-left** (`left: 20 pt, bottom: 24 pt`).
4. Leaves top-left `72×44 pt` iPadOS window controls untouched (OS-fixed).

### 3.3 Focus Mode (`TOOL-2`)
- **Entry:** 1-tap `Focus Mode` button (top-right pill or More menu), keyboard `⌘.`, or `P1` stationary 4-finger tap (default Off in Settings).
- **Visual State:** All top chrome pills and the bottom Page Indicator Pill collapse into a single **`44×44 pt` circular Lavender Glass Exit Puck** (`FocusPuck`, `radius.full`) showing the active tool glyph + tiny active ink dot.
- **Resting & Draggable Position:** Rests at `bottom: 24 pt, right: 20 pt` (bottom-left in Left-Handed mode). Users can drag the puck to snap to any of the four safe corners (`top: 20/right: 20`, `bottom: 24/right: 20`, `bottom: 24/left: 20`, `top: 56/left: 20` clearing `72×44`).
- **Interactions:** Single tap restores full chrome immediately; long-press (or `Shift+F10`) opens the 6-slot Radial Palette without exiting Focus Mode. If audio is recording, a tiny `status.recording` dot + `MM:SS` badge attaches quietly beside the puck.

### 3.4 Chrome-Area Budget Proof (Target: > 90% Standard, ≥ 95% Focus)

Canvas % = `1 − (area of union of [data-chrome] bounding boxes ÷ viewport area)`.

| Width Class / Mode | Window (pt) | Viewport Area (pt²) | Chrome Area (pt²) | Chrome % | Canvas % | Pass? |
|---|---:|---:|---:|---:|---:|:---:|
| **Wide** (Top) | `1366 × 1024` | `1,398,784` | `63,136` | `4.51%` | **`95.49%`** | PASS (`> 90%`) |
| **Expanded** (Top) | `1180 × 820` | `967,600` | `57,520` | `5.94%` | **`94.06%`** | PASS (`> 90%`) |
| **Expanded** (Docked Left) | `1180 × 820` | `967,600` | `55,120` | `5.70%` | **`94.30%`** | PASS (`> 90%`) |
| **Expanded** (Docked Bottom) | `1180 × 820` | `967,600` | `57,520` | `5.94%` | **`94.06%`** | PASS (`> 90%`) |
| **Regular** (11" Portrait) | `820 × 1180` | `967,600` | `40,808` | `4.22%` | **`95.78%`** | PASS (`> 90%`) |
| **Regular** (mini Portrait) | `744 × 1133` | `842,952` | `36,648` | `4.35%` | **`95.65%`** | PASS (`> 90%`) |
| **Medium** (Half Tile) | `590 × 820` | `483,800` | `28,788` | `5.95%` | **`94.05%`** | PASS (`> 90%`) |
| **Compact** (375 Tile) | `375 × 820` | `307,500` | `18,992` | `6.18%` | **`93.82%`** | PASS (`> 90%`) |
| **Compact** (320 Narrow) | `320 × 820` | `262,400` | `16,688` | `6.36%` | **`93.64%`** | PASS (`> 90%`) |
| **Focus Mode** (`1180×820`) | `1180 × 820` | `967,600` | `1,936` | `0.20%` | **`99.80%`** | PASS (`≥ 95%`) |
| **Focus Mode** (`320×820`) | `320 × 820` | `262,400` | `1,936` | `0.74%` | **`99.26%`** | PASS (`≥ 95%`) |

---

## 4. PDF Pages & Expandable Right Margin (`PDF-1`, `PDF-3`, `PAGE-5`)

- **Uninverted Printing Fidelity:** Imported PDF pages keep their authentic printed background even in Dark Mode chrome (`PAGE-3`). Highlighter compositing checks the PDF page's measured luminance (`multiply` at α `0.48` on white/light slides, `ADR-0002 §6`).
- **Interactive PDF Links (`PDF-3`, P1):** Tapping an internal PDF link with a finger jumps directly to the destination page (even while Pen is selected) and presents a dismissible **`‹ Back to page 18`** pill (`bottom-left`, `44 pt` tall) for 8 seconds. External links prompt a small non-modal confirm chip showing the target domain.
- **+50% Expandable Right Margin (`PAGE-5`, P1):** Toggled per page in More → *Expand right margin (+50%)* or Paper & Template sheet. Widens the page box to `1.5×` with a subtle vertical dashed divider (`border.control`) separating the original PDF slide from a softly ruled annotation margin (rendered in the notebook's paper token). Turning it off when margin strokes exist opens a non-destructive confirmation warning (`editor.marginShrinkWarn`).

---

## 5. Components Used (from `components.md`)
`ToolbarCapsule` (1.1), `ToolButton` (1.2), `PresetSlot` (1.3), `Popover` (2.1), `ContextMenu` (2.3), `ToastPill` (2.4), `PageIndicatorPill` (D2.3), `SafetyBanner` (D2.4), `ReconnectChip` (D2.5), `RecordingPill` (5.2), `SyncStatusIndicator` (5.1).

---

## 6. Gesture Parity, Keyboard, VoiceOver & Edge Cases

- **Every Gesture Has a 1-Tap Control:**
  - `2-finger tap` Undo → `Undo` button (`44×44`) / `⌘Z`
  - `3-finger tap` Redo → `Redo` button / `⇧⌘Z`
  - `Pinch zoom` → Zoom `−` / `Fit` / `+` stepper inside More popover / `⌘-`, `⌘0`, `⌘+`
  - `Pencil double-tap` → `Previous Tool` button (`TOOL-3`) / `X`
  - `Pencil Pro squeeze` → `Radial Palette` item in More / Focus Puck long-press / `R`
  - `4-finger tap Focus` → `Focus Mode` button / `⌘.`
  - `Scribble-to-erase` → `Eraser` tool button / `E`
  - `Draw & hold shape` → `Shapes` tool button / `S`
- **VoiceOver & Focus Order:** Left Pill → Center Capsule (roving `tabindex` via Arrow keys) → Right Pill → Page Indicator Pill → Canvas pages (`role="img"`, `"Page 3 of 8"` + recognised HWR summary). Active pen strokes never fire ARIA updates mid-stroke.
- **Edge Cases:**
  - **Read-Only newer schema:** Disables all drawing/editing buttons (`aria-disabled="true"`), displays `SafetyBanner` (`status.info`), keeps Scroll/Zoom/Search/Export active.
  - **Can't Save (IDB failure > 2 s):** Persistent `SafetyBanner` (`status.danger`) below top chrome with `Export notebook` from memory; writing stays uninterrupted.
  - **1-Finger Drag default:** Defaults to **Scroll** (`PRD §11`); Pencil contact draws immediately and blurs any focused text input (`TXT-2`).
