# Screen 04 — Selection, Text Boxes, Images & Shapes

*Presentation: In-canvas overlays (`zIndex.canvasOverlay` / `zIndex.popover`) floating over active notebook pages*  
*PRD IDs: `SEL-1`, `SEL-2`, `SEL-3`, `SHP-2`, `TXT-1`, `TXT-2`, `IMG-1`, `IMG-2`*  
*Mockups: [`../mockups/editor.html?state=lasso`](../mockups/editor.html?state=lasso), [`../mockups/editor.html?state=textbox`](../mockups/editor.html?state=textbox)*

---

> Amended 2026-12-08 (B10 R7): the English HWR model download is ≈ 83 MB (model plus ONNX Runtime).

## 1. Freeform Lasso Selection & Transform (`SEL-1`, `SEL-2`, `SEL-3`)

### 1.1 Visual Anatomy on Canvas
- **Selection Loop:** Freeform dashed Lavender stroke (`1.5 px` `border.accent`) animates smoothly while drawing; on `pointerup`, snaps cleanly into a **Selection Bounding Box** (`1.5 px solid border.accent`, subtle `bg.selected` at 14% opacity fill) enclosing all matched ink strokes, typed text boxes, and images.
- **Transform Handles (44×44 pt Invisible Hit Zones):**
  - 4 corner proportional-scale handles + 4 edge resize handles (`10×10 pt` crisp white/dark circles with `2 px solid border.accent` visually centered inside `44×44 pt` hitboxes).
  - Top-center **Rotate handle** (`rotate-cw` inside `26 pt` pill connected by a `23 pt` stem above top edge, `44×44 pt` hitbox; amended 2026-12-08, coordinator, B3s-fix2: the pill's centre sits `36 pt` above the edge, so its hitbox overlaps the top edge handle's by only `8 pt`), showing a quiet degree badge (`15°`) while rotating with magnetic snaps at `0°/90°/180°/270°`.
- **Contextual Selection Action Bar (`SelectionActionBar`, `components.md §D2.1`):**
  - Floats `14 pt` above the bounding box — with handles drawn, `14 pt` above the rotate pill and `22 pt` below the box when flipped, clear of every handle hitbox (B3s-fix ruling 7) — (flips below if top edge is within `136 pt` of viewport top; clamps `≥ 20 pt` from all four window edges and `≥ 24 pt` from bottom).
  - `height: 52 pt` (`48 pt` compact), Lavender Glass pill (`radius.full`), `44×44 pt` controls:
    1. **Cut** (`scissors`, `⌘X`)
    2. **Copy** (`copy`, `⌘C` — also places transparent PNG on system clipboard, `SEL-2`)
    3. **Duplicate** (`copy-plus` / `layers`, `⌘D`)
    4. **Recolor** (active ink swatch circle; tapping expands a compact 1-row quick palette directly above/below the bar + Stroke Width stepper for ink selections without corrupting text/images)
    5. **Convert to Text** (`sparkles` + `"Text"`, `SEL-3` — shown when ink is included; if the opt-in ≈ 83 MB English HWR model is not yet installed, opens a calm inline prompt offering 1-tap download with progress & Cancel!)
    6. **More (`ellipsis`)**: *Share as image*, *Move to page…* (opens compact page picker), and **Delete** (`trash` in `status.danger`, `Backspace`). *(Note: Lock/Unlock is not in the PRD and is omitted from the shipped menu; see `D2f.md` proposals.)*
  - While actively dragging or resizing the selection, `SelectionActionBar` fades smoothly to `opacity: 0` (`pointer-events: none`) so ink alignment stays unobstructed, reappearing on `pointerup`.

---

## 2. Typed Text Boxes & Formatting Bar (`TXT-1`, `TXT-2`)

### 2.1 Scribble Isolation & Lifecycle (`TXT-2`)
- **Unfocused state (while Pen/Highlighter/Eraser/Lasso active):** Text boxes render as crisp static DOM text (`contenteditable` omitted, `pointer-events: none` during inking) so writing `10 pt` beside a text box **never** triggers iPadOS Scribble hijacking.
- **Entering edit mode:** Tap anywhere on a page with the **Text (`T`)** tool to create a new box, or double-tap an existing text box with a finger (or tap with Text tool) to focus it.
- **Focused state:** Subtle `1.5 px solid border.accent` frame with a top drag-move handle (`grip-horizontal`), left/right width-resize pills (switches `autoWidth` to fixed-width column), and blinking caret (`accent.solid`). Bare single-letter keyboard shortcuts (`P`, `H`, `E`, `1`–`9`) suspend automatically; 3-finger text gestures yield cleanly to iPadOS (`TXT-2`).
- **Exiting edit mode:** Tap **Done** on the Formatting Bar, press `Escape`, tap outside on canvas, or touch Apple Pencil to the paper (immediately blurs `contenteditable` and begins inking).

### 2.2 Adaptive Text Formatting Bar (`TextFormatBar`, `components.md §D2.2`)
- **With iPadOS Software Keyboard Up (Visual Viewport):** Anchors via `window.visualViewport` (`bottom = window.innerHeight - visualViewport.height - visualViewport.offsetTop + 8px`), sitting cleanly `8 pt` above the software keyboard across all widths with `20 pt` horizontal inset margins (`height: 52 pt`, horizontal scroll with subtle fade mask at `< 640 pt`).
- **With Hardware Keyboard / Trackpad:** Floats `12 pt` above the focused text box (flips below if near top chrome), clamped `≥ 20 pt` from all viewport edges.
- **Controls (every button `≥ 44×44 pt`):**
  1. **Block Style** (`H1 / H2 / H3 / Body` popover trigger)
  2. **Bold** (`bold`, `⌘B`), **Italic** (`italic`, `⌘I`), **Underline** (`underline`, `⌘U`), **Strikethrough** (`strikethrough`)
  3. **Lists** (`list` bulleted / numbered / `list-checks` interactive checklist — checkboxes toggle cleanly with a single finger tap even when unfocused in Scroll mode!)
  4. **Font Family** pill (`Inter` · `Newsreader` · `JetBrains Mono` · `Patrick Hand`)
  5. **Font Size** (`−` / `17` / `+`)
  6. **Text Color** swatch (`obsidian` neutral adapts automatically on Dark paper, `PAGE-3`)
  7. **Done** (`check` + `"Done"`, `accent.solid` pill) to blur cleanly back to ink mode.

---

## 3. Image Placement, Transform & Non-Destructive Crop (`IMG-1`, `IMG-2`)

- **Insertion:** Via Toolbar `image-plus`, Library `+ New → Import Images`, `⌘V` Paste, or iPadOS Split View drag-and-drop (drops centered at pointer coordinates).
- **Selected Image State:** Uses the same unified bounding box + corner/edge resize + top rotate handle as Lasso. Its `SelectionActionBar` shows: **Crop** (`crop`), **Duplicate**, **Copy**, **More** (*Replace image*, *Bring forward / Send backward* [P1], *Delete*). *(Note: Alt Text editing is not in the PRD and is omitted from the shipped menu; see `D2f.md` proposals.)*
- **Non-Destructive Crop Mode (`IMG-2`):**
  - Tapping **Crop** dims the excluded perimeter (`bg.scrim` clipped outside crop rect) and replaces scale dots with high-contrast **L-shaped Lavender crop brackets** (`44×44 pt` hitboxes on all 4 corners + 4 edges).
  - Compact Crop Action Pill floats `12 pt` below the image: **Reset Crop** (`rotate-ccw`), **Cancel**, and **Done** (`accent.solid`). Re-entering Crop later restores the full uncropped original blob bounds.

---

## 4. Shape Edit Handles (`SHP-2`, P1)

- Selecting a snapped geometric shape (line, polyline, triangle, rectangle, polygon) with Lasso or tapping it reveals **draggable Lavender vertex nodes** (`12 pt` white-filled diamond/circle with `2 px solid border.accent`, `44×44 pt` hitbox) at each corner/endpoint.
- Dragging a vertex snaps to `0°/45°/90°` angles with subtle dashed alignment guides and updates the stroke vector in one undoable `HIST-1` step on release.

---

## 5. Accessibility & Keyboard
- `SelectionActionBar` and `TextFormatBar` use `role="toolbar"` with descriptive `aria-label`s; decorative bounding-box overlays use `aria-hidden="true"` (no `aria-label` on role-less `div`s, `R5`).
- All selection actions work via `⌘X`/`⌘C`/`⌘V`/`⌘D`/`Backspace`; Arrow keys nudge selected objects `1 pt` (`Shift + Arrow` nudges `10 pt`).
- Focus moves into `SelectionActionBar` on `Tab` while an object is selected; `Escape` clears selection and announces `"Selection cleared"` via the polite live region.
