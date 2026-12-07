# Screen 03 — Tool Options & Radial Quick Palette

*Presentation: Anchored `Popover` (`≥ 507 pt`) or bottom `Sheet` (`compact` `320–506 pt`); Circular `RadialQuickMenu` overlay at pointer/hover coordinates*  
*PRD IDs: `INK-1`–`INK-5`, `SHP-1`, `SHP-2`, `TOOL-2`, `TOOL-3`, `GEST-5` (P1)*  
*Mockups: [`../mockups/tool-options.html`](../mockups/tool-options.html), [`../mockups/editor.html?state=radial`](../mockups/editor.html?state=radial)*

---

## 1. Purpose & Trigger Contract

Tapping an **unselected** tool selects it immediately (zero popover, instant writing). Tapping an **already-selected** tool opens its tuning popover (`Popover`, `width: 312 pt`, `padding: 16 pt`, `radius.lg`, Lavender Glass) anchored `8 pt` from the trigger and flipped away from the active writing wrist (honoring Left-Handed mode). At `compact` (`320–506 pt`), every tool popover presents as a bottom `Sheet` (`radius.xl` top corners, centered grabber, `Done` `44×44` button) so sliders and swatches never squeeze or clip.

**Zero-blocking ink rule:** Touching the paper canvas with Apple Pencil dismisses any open tool popover immediately and starts the stroke on the very same `pointerdown` frame (`components.md §2.1`).

---

## 2. Per-Tool Popover Specifications

### 2.1 Pen Options (`INK-1`, `INK-2`, `INK-4`)
1. **Pen Type (`SegmentedControl`, 3 segments):** **Ballpoint** (`pencil`), **Fountain** (`cg-fountain-pen`), **Fineliner** (`pen`). *(Note for USB-C Pencil without pressure: subtle info caption `"Velocity width active for USB-C Pencil"` appears automatically when `pressure === 0` is detected.)*
2. **Ink Color Picker (`ColorPicker`):**
   - Segmented tabs: **Curated** (12 D1 adaptive pens in a 6×2 grid of `44×44` swatch buttons with `26 pt` visual circles) · **Okabe-Ito** (8 AA-tuned colorblind-safe pens with human names) · **Custom** (saved custom swatches + OKLCH lightness/chroma square + hue rail + hex input `#7151B8` + `pipette` eyedropper).
   - **Selected cue:** `2 px` `border.accent` outer ring + auto-contrasted centered `check` icon (never color alone).
   - **Live Adaptive Ink Preview chip:** Compact split pill showing the active color rendered on **Crisp White** vs **Night Slate** (`#222129`) so users see exactly how custom hues adapt via OKLCH (`tokens.md §2.5`).
3. **Stroke Width (`WidthPicker`):**
   - 3 quick preset buttons (`0.35 mm`, `0.6 mm`, `1.2 mm`, each `44×44 pt` showing proportional filled stroke dot).
   - Fine `Slider` (`0.2 mm – 6.0 mm`) with tabular `mm` readout (`0.60 mm`).
   - **Live 1:1 SVG Stroke Preview Strip** (`height: 44 pt`, rendered on current page's paper surface) reacting instantly to pen type, width, color, nib angle, and stabilizer.
4. **Stabilizer & Nib Controls:**
   - **Stabilizer** `Slider` (`0% – 100%`, One Euro filter).
   - **Nib Angle** (shown for Fountain only): `Auto (tilt/barrel roll)` toggle + manual angle slider (`0°–180°`).
5. **Favorites Presets Manager (No Long-Press Required):**
   - Inline **"Save as preset"** button (`44 pt` tall) adds the current tool+color+width+stabilizer combo into the Favorites strip (`TOOL-2`).
   - Expandable **"Manage presets (3)"** section lists saved presets as reorderable rows with explicit **`↑` Move Up**, **`↓` Move Down**, and **`Trash` Delete** `44×44 pt` buttons (WCAG SC 2.5.7 drag parity — zero hidden long-press required).

### 2.2 Highlighter Options (`INK-3`)
- **6 Behind-Ink Swatches** (`Sunbeam Yellow`, `Lavender Glow`, `Mint Leaf`, `Sky Mist`, `Peach Coral`, `Rose Quartz`) + Custom OKLCH tab. Displays `"Draws behind ink"` caption.
- **Chisel Width:** 3 quick widths (`8 mm`, `14 mm`, `20 mm`) + `Slider` (`4 mm – 24 mm`).
- **Hold to Snap Straight Line** `Switch` (default On; snaps within ±5° to 0°/90° on ~450 ms pause).

### 2.3 Eraser Options (`INK-5`)
- **Mode (`SegmentedControl`):** **Whole stroke** (`cg-stroke-eraser`) vs **Precise** (`cg-partial-eraser`).
- **Eraser Size:** 3 quick circles (`S`, `M`, `L`) + `Slider` (`6 pt – 48 pt`).
- **P1 Toggles:** **Highlighter only** `Switch` (leaves pen strokes untouched) and **Auto-deselect on lift** `Switch` (returns immediately to previous pen after one erase gesture).
- **Clear Page** button (`status.danger` subtle row at bottom — undoable in 1 step via `HIST-1`, shows confirmation only if page has > 20 items).

### 2.4 Lasso Options (`SEL-1`)
- **Selection Mode:** Freeform (`lasso`) active description (*"Draw around ink, text, or images to transform or convert"*).
- **Include in Selection (P1 Filter Toggles):** 4 `Switch` rows: **Handwriting**, **Typed Text**, **Images**, **Study Tape** (all On by default; when any toggle is Off, the toolbar Lasso icon switches to `lasso-select` with a tiny active dot so users never wonder why an object wasn't grabbed — directly solving the Goodnotes hidden-filter pain point from `R1 §6`!).

### 2.5 Shapes Options (`SHP-1`, `SHP-2`)
- **Hold to Snap with Any Pen** `Switch` (default On).
- **Auto-Fill Closed Shapes** `Switch` (fills triangles/rectangles/ellipses with 18% translucent active ink wash).
- **Snap Angle Lock** `Switch` (0°/45°/90° lock).
- Note: Shape tool inherits active Pen color & width, with compact swatch + width quick row included for 1-tap adjustment.

### 2.6 Text Tool Defaults (`TXT-1`)
- Sets default style for newly created text boxes: **Font Family** (`Inter`, `Newsreader`, `JetBrains Mono`, `Patrick Hand`), **Default Size** `Stepper` (`12–36 pt`, default `17 pt`), **Default Color** swatch row, and **Auto-width vs Fixed-width** toggle.

---

## 3. Radial Quick Palette & Long-Press Resolution (`TOOL-3`, PRD §6.1 & §6.2)

### 3.1 Anatomy (`RadialQuickMenu`)
- Circular Lavender Glass halo (`216×216 pt`, `radius.full`, `shadow.lg`) centered at pointer/hover coordinates and clamped `≥ 20 pt` from all four window edges and outside top-left `72×44 pt`.
- **6 evenly spaced `48×48 pt` circular slot buttons** arranged on a `72 pt` orbit radius (`0°`, `60°`, `120°`, `180°`, `240°`, `300°`):
  1. Top (`0°`): **Active / Last Pen** (`cg-fountain-pen`)
  2. Top-Right (`60°`): **Highlighter** (`highlighter`)
  3. Bottom-Right (`120°`): **Stroke Eraser** (`cg-stroke-eraser`)
  4. Bottom (`180°`): **Lasso** (`lasso`)
  5. Bottom-Left (`240°`): **Undo** (`undo-2`)
  6. Top-Left (`300°`): **Next Color / Preset** (`palette` with next ink dot)
- **Center Dismiss Hub:** **`44×44 pt`** (upgraded from D1's `40 pt` to satisfy ≥ 44×44 pt touch target universally) showing the currently aimed slot's short name (e.g. `"Pen"`) or `×` to close.
- **Customization:** All 6 slots are customizable in **Settings → Toolbar & Presets**.

### 3.2 PRD Ambiguity Resolution (Long-Press Context Menu vs. Radial Palette)
> **Ambiguity flagged for coordinator (`D2.md`):** PRD §6.1 sets 1-finger long-press default to **Context menu** (customizable to *Radial*), while PRD §6.2 and `TOOL-3` map Apple Pencil Pro squeeze in the PWA to **Long-press Radial Palette**.

**Clear, zero-conflict UX design:**
1. **Default 1-finger long-press on canvas:** Opens the `ContextMenu` (*Paste*, *Insert Text Box*, *Insert Image*, *Add Page*, *Paper & Template*) with a prominent top pill button **"Open Radial Palette"** (so users discover it on first long-press) — OR users can remap 1-finger long-press directly to **Radial Palette** in **Settings → Gestures**.
2. **One-tap / zero-long-press discovery & access (WCAG single-pointer parity):**
   - **More (`ellipsis`) → Radial Palette** (1 tap, always visible).
   - **Keyboard shortcut `R`** (proposed in `D2.md` for `GEST-4`) toggles the Radial Palette at viewport center with full Arrow/Tab navigation and `Escape` dismiss.
   - **Focus Mode Exit Puck:** Long-press (or keyboard `Shift+F10`) opens the Radial Palette directly without exiting Focus Mode.
   - **Optional pinned button:** Users can pin a dedicated Radial Palette button directly onto the main `ToolbarCapsule` via Settings → Toolbar & Presets.
   - **Native Capacitor Shell (`GEST-5`, P1):** Apple Pencil Pro squeeze opens the exact same `RadialQuickMenu` anchored at `squeeze.hoverPose.location`.

---

## 4. Accessibility & Edge Cases
- Swatch grid uses `role="radiogroup"` with human color names (`"Deep Teal"`, `"OI Vermilion"`); never raw hex only.
- Sliders use `<input type="range">` semantics (`aria-valuetext="0.60 millimeters"`) paired with keyboard `[` / `]` width shortcuts.
- Compact bottom sheet (`375×820`) scrolls vertically inside `max-height: 78vh` with a sticky header (`Pen Options` + `Done` `44×44 pt`) so nothing clips at 200% Dynamic Type.
