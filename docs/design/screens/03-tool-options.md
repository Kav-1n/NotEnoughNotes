# Screen 03 — Tool Options & Radial Quick Palette

*Presentation: Anchored `Popover` (`≥ 507 pt`) or bottom `Sheet` (`compact` `320–506 pt`); Circular `RadialQuickMenu` overlay at pointer/hover coordinates*  
*PRD IDs: `INK-1`–`INK-5`, `SHP-1`, `SHP-2`, `TOOL-2`, `TOOL-3`, `GEST-5` (P1)*  
*Mockups: [`../mockups/tool-options.html`](../mockups/tool-options.html), [`../mockups/editor.html?state=radial`](../mockups/editor.html?state=radial)*

---

## 1. Purpose & Trigger Contract

Tapping an **unselected** tool selects it immediately (zero popover, instant writing). Tapping an **already-selected** tool opens its tuning popover (`Popover`, `width: 312–340 pt`, `max-height: 60vh` scrollable inside, `padding: 16 pt`, `radius.lg: 10px`, opaque chrome panel material with `1px` hairline border — no pin button; option tiles use `radius.md: 8px`) anchored `8 pt` from its trigger and flipped toward the **non-writing side** when there is room. At `compact` (`320–506 pt`), every tool popover presents as an opaque bottom `Sheet` (`radius.xl: 10px` top corners, centered grabber, `Done` `44×44` button) so sliders and swatches never squeeze or clip.

**Zero-blocking ink rule:** Touching the paper canvas with Apple Pencil dismisses any open tool popover immediately and starts the stroke on the very same `pointerdown` frame (`components.md §2.1`).

---

## 2. Per-Tool Popover Specifications

### 2.1 Pen Options (`INK-1`, `INK-2`, `INK-4`)
1. **Pen Type (`SegmentedControl`, 4 segments):** **Ballpoint** (`ballpoint-pen`), **Fountain** (`fountain-pen`), **Fineliner** (`pen-tool`), **Pencil** (`pencil-line`, `B3x`). *(Note for USB-C Pencil without pressure: subtle info caption `"Velocity width active for USB-C Pencil"` appears automatically when `pressure === 0` is detected.)*
2. **Ink Color Picker (`ColorPicker`):**
   - Segmented tabs (`role="tablist"`): **Curated** (12 D1 adaptive pens in a 6×2 grid of `44×44` swatch buttons with `26 pt` visual circles) · **Color-blind safe** (8 AA-tuned Okabe-Ito pens with plain human names; never labeled "Okabe-Ito" in UI chrome, `R8`) · **Custom** (saved custom swatches + OKLCH lightness/chroma square + hue rail + hex input `#7151B8` + `pipette` eyedropper).
   - **Selected cue:** `2 px` `border.accent` outer ring + auto-contrasted centered `check` icon (never color alone).
   - **Paper Preview chip:** Compact split pill showing the active color rendered on **Light** vs. **Dark** paper (`"Light"` / `"Dark"`, never mono `"Aa Light"`/`"Aa Dark"` chips, `R8`).
3. **Stroke Width (`WidthPicker`, unified `pt` scale across all tools, `R13`):**
   - 3 quick preset buttons (`1 pt`, `2 pt`, `4 pt`, each `44×44 pt` showing proportional filled stroke dot).
   - Fine `Slider` (`0.5 pt – 16 pt`) with tabular `pt` readout (`2.0 pt`).
   - **Live 1:1 SVG Stroke Preview Strip** (`height: 44 pt`, rendered on current page's paper surface, `role="img"`) reacting instantly to pen type, width, color, nib angle, and pen smoothing.
4. **Pen Smoothing & Nib Controls:**
   - **Pen smoothing** `Slider` (`0% – 100%`; internal One Euro filter name is never shown in UI copy, `R8`).
   - **Nib angle** (shown for Fountain only): `Auto (tilt/barrel roll)` toggle + manual angle slider (`0°–180°`).
5. **Favorite Presets Manager (No Long-Press Required):**
   - Section label: **`Favorite presets`** (`R13`, US English, never `"FAVORITES PRESETS"`).
   - Inline **"Save current"** button (`44 pt` tall) adds the current tool+color+width+smoothing combo into the Favorites strip (`TOOL-2`).
   - Expandable **"Manage presets"** section lists saved presets as reorderable rows with explicit **`↑` Move Up**, **`↓` Move Down**, and **`Trash` Delete** `44×44 pt` buttons (WCAG SC 2.5.7 drag parity).

### 2.2 Highlighter Options (`INK-3`)
- **6 Behind-Ink Swatches** (`Sunbeam Yellow`, `Lavender Glow`, `Mint Leaf`, `Sky Mist`, `Peach Coral`, `Rose Quartz`) + Custom tab. Displays `"Draws behind ink"` caption.
- **Chisel Width (unified `pt` scale with live preview):** 3 quick widths (`10 pt`, `16 pt`, `24 pt`) + `Slider` (`6 pt – 36 pt`) + live behind-ink preview strip.
- **Hold to snap straight line** `Switch` (default On; snaps within ±5° to 0°/90° on ~450 ms pause).

### 2.3 Eraser Options (`INK-5`)
- **Mode (`SegmentedControl`):** **Whole stroke** (`cg-stroke-eraser`) vs **Precise** (`cg-partial-eraser`).
- **Eraser Size (unified `pt` scale with live preview):** 3 quick circles (`12 pt`, `24 pt`, `40 pt`) + `Slider` (`6 pt – 48 pt`) + live size preview.
- **P1 Toggles (using exact string-table copy, `R13`):** **Highlighter only** `Switch` and **`Return to previous tool after lifting`** `Switch` (never `"Auto-deselect on lift"`; **on by default**, owner decision 2026-12-08).
- **Clear page** button (`status.danger` subtle row at bottom — undoable in 1 step via `HIST-1`, shows confirmation only if page has > 20 items).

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

### 2.7 Study Tape Options (`INK-7`, `B3x`)
- Opened when tapping the active Study Tape tool (`tool.select:tape`, `study-tape` custom glyph, reached from More → Tools).
- Displays a concise usage hint (`editor.tapeOptionsHint`), covered-color swatch picker (`ColorPicker`), stroke width picker (`WidthPicker`), and a hairline-separated action row with **`Reveal all tape`** (`eye`) and **`Hide all tape`** (`eye-off`) `≥ 44 pt` buttons. Study Tape strokes can also be included/excluded via the **Study Tape** switch in Lasso Options (§2.4).

---

## 3. Radial Quick Palette & Long-Press Resolution (`TOOL-3`, PRD §6.1 & §6.2)

### 3.1 Anatomy (`RadialQuickMenu`)
- Circular opaque chrome halo (`216×216 pt`, `radius.full`, `shadow.lg`, `var(--glass-border)`) centered at pointer/hover coordinates and clamped `≥ 20 pt` from all four window edges and outside top-left `72×44 pt`.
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
   - **Native Capacitor Shell (`GEST-5`, P1):** Apple Pencil Pro squeeze opens the exact same `RadialQuickMenu` anchored at `squeeze.hoverPose.location`.

---

## 4. Accessibility & Edge Cases
- **ARIA (`R5`):** `RadialQuickMenu` uses `role="menu"` with `role="menuitem"` children (roving `tabindex`); Swatch grid uses `role="radiogroup"` with `role="radio"` and human color names (`"Deep Teal"`, `"Vermilion"`); Stroke preview strip uses `role="img"` (never an unlabeled `div` with `aria-label`).
- Sliders use `<input type="range">` semantics (`aria-valuetext="2.0 points"`) paired with keyboard `[` / `]` width shortcuts.
- Popover stays capped at `max-height: 60vh` (scrollable inside) so half the page is never hidden (`R13`). Compact bottom sheet (`375×820`) scrolls vertically inside `max-height: 78vh` with a sticky header (`Pen Options` + `Done` `44×44 pt`) so nothing clips at 200% text size.
