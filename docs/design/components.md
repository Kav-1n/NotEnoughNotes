# NotEnoughNotes Component Inventory

*Version 1.1.0 · 2026-12-08 · Built strictly on [`tokens.json`](./tokens.json) and [`iconography.md`](./iconography.md)*

Every component below is designed for **iPadOS 27.2 first** (touch, Apple Pencil, trackpad pointer, and hardware keyboard across `320 pt` to `1366+ pt` windows), enforces **≥ 44×44 pt interactive hit targets**, supports **Light & Dark themes** plus `prefers-reduced-transparency`, `prefers-contrast: more`, and `prefers-reduced-motion: reduce`, and uses **WCAG 2.2 AA** contrast verified by `contrast.py`.

---

## Global Interaction & State Contract

Unless overridden below, every interactive control implements all 6 states identically:

| State | Visual Behavior | Motion | Accessibility |
|---|---|---|---|
| **Default** | Semantic surface + border + crisp `icon.primary` / `text.primary`. | — | Semantic role, visible label or `aria-label`. |
| **Hover** *(pointer/Pencil hover)* | `@media (hover: hover)` applies `bg.hover` fill and `scale(1.02)` on icon pills; magnetic pointer snap in Capacitor/iPadOS. | `motion.spring.micro` (`175ms`) | Never convey exclusive info on hover; Pencil hover also shows nib preview on canvas. |
| **Pressed** (`:active`) | `bg.pressed` fill (or `accent.solidHover` on primary buttons) + `scale(0.95)`. | `100ms` down, `micro` spring back | Immediate visual confirmation (iPads have no internal Taptic Engine). |
| **Selected** (`aria-pressed` / `aria-selected`) | `bg.selected` lavender fill + `icon.accentActive` / `text.accent` + subtle `1px solid border.accent` or active underline/checkmark (for active writing tools in `ToolbarCapsule`, solid `accent.solid` tile with `icon.onAccent`; see **D4 Chrome** below). | `motion.spring.snappy` (`348ms`) | Never color-only: pair with `aria-pressed="true"` / `aria-selected="true"` and shape/border/check cue. |
| **Focus-visible** (`:focus-visible`) | `2.5px solid focus.ring` (`#7151B8` light / `#BCA5F2` dark) with `outline-offset: 2px` + `0 0 0 5px focus.halo`. | Instant (`0ms` delay) | ≥ 5.63:1 contrast on light chrome (`#F9FAFB` / `#FCFCFC`) and ≥ 7.57:1 on dark chrome (`#202025` / `#101011`). |
| **Disabled** (`disabled` / `aria-disabled`) | `text.disabled` / `icon.disabled`, `opacity: 0.48`, pointer-events muted, no hover/press transform. | — | Preserve keyboard focusability via `aria-disabled="true"` when tooltip explains why disabled (e.g., Undo stack empty). |

### Global Accessibility & Input Invariants (D2f R5, R6, R7, R10, R12)
1. **Label in Name (WCAG 2.5.3):** *The accessible name of every control must begin with its visible text.* Examples: Page pill visible `"3 of 8"` → `aria-label="3 of 8, page navigator"`; Sync chip visible `"Synced"` → `aria-label="Synced, sync details"`; Reconnect chip visible `"Reconnect Google Drive"` → accessible name `"Reconnect Google Drive"`. Wrap numeric pairs in `<bdi>` so RTL chrome never reverses `"3 of 8"`.
2. **ARIA Structure & Landmarks:** One `<main>` and one `<h1>` per screen (visually hidden if needed); a **skip link** visible on keyboard focus (`"Skip to page"` in editor, `"Skip to notebooks"` in library); floating bars use `role="toolbar"` with an accessible name; `RadialQuickMenu` uses `role="menu"` with `role="menuitem"` children (roving focus); nested folder tree uses `role="tree"` / `role="treeitem"` with `aria-expanded`, `aria-level`, and `aria-selected` (or a plain list of buttons); paper/template choices use `role="radiogroup"` / `role="radio"`; decorative elements use `aria-hidden="true"`; no nested interactive controls; the editor canvas exposes a keyboard focus stop.
3. **Reduced Transparency & Increased Contrast:** Both `@media (prefers-reduced-transparency: reduce)` and root `[data-reduce-transparency]` switch every translucent surface to opaque `--glass-rt-bg` with `backdrop-filter: none`. Both `@media (prefers-contrast: more)` and root `[data-contrast="more"]` apply `2px` ink borders, solid backgrounds, and a `3px` high-contrast focus ring.
4. **44×44 pt Minimum Touch Targets (All Interactive Controls):** Every `<button>`, `<a href>`, `<input>`, `<select>`, `<textarea>`, `[role="button"]`, `[role="menuitem"]`, `[role="radio"]`, `[role="tab"]`, `[role="switch"]`, `[role="checkbox"]`, `[role="treeitem"]`, and focusable custom control measures `≥ 44×44 pt` (text inputs `min-height: 44px`). Only inline links inside running text are exempt.
5. **Palm Guard (ADR-0006 §2):** Chrome overlays ignore touch activations while an Apple Pencil contact is active and during the post-pen touch lockout (`300 ms` default), keyed off root `[data-pen-active="true"]` set by the input layer (`pointer-events: none` on `.nen-palm-guarded` controls). Audio recording and playback controls require a deliberate tap.
6. **Non-Writing Corner Rule (Handedness, P1):** Corner overlays (`PageIndicatorPill`, Focus exit puck, and audio controls) sit in the bottom corner on the **non-writing side** — bottom-left for right-handed writers (default), bottom-right for left-handed writers (`SET-1`, P1). Popovers open toward the non-writing side when there is room. Toolbar dock position (`Top / Bottom / Left / Right`) remains the user's choice.

---

## D4 Chrome

Component decisions binding D4b (Library & overlays) and D4c (Editor chrome & primitives) for the `tldraw-ink-lavender` neutral opaque chrome refresh (`tokens.json` v1.1.0):

| Element | Decision | Part |
|---|---|---|
| Toolbar islands, selection bar, recolor palette, FormatBar, page drawer | `--radius-xl` (`10px`), hairline `var(--glass-border)`, `--shadow-glass`, opaque `--glass-bg` (`backdrop-filter: none`) | D4c |
| Icon buttons (`.iconBtn` and module-local icon-only buttons) | `--radius-md` (`8px`) everywhere, transparent at rest, `--bg-hover` / `--bg-pressed` | D4c |
| Active tool (`ToolButton` `selected`) | Solid `--accent-solid` tile, `--icon-on-accent` icon, `12×3 pt` ink bar ringed; `8px` tile inside `10px` island (accepted concentric-rule exception, `tokens.md` §5). Pressed toggles do **not** use the solid accent tile. | D4c |
| Pills, chips, badges, dots, swatches, preset slots, puck, page indicator | Stay `--radius-full` (`9999px`) | D4b, D4c |
| Pinned sidebar (`≥ 1024 pt`) | Flush, full height (`100dvh`), `268px` (`expanded`) / `288px` (`wide`), `1px` `--border-subtle` inline-end divider (`2px` in high contrast); nav keeps the drawer top padding for window-controls clearance; portrait/compact overlay drawer unchanged | D4b |
| Overlays | Sheet and dialog `10px`, menus and popovers opaque (`--glass-bg`, `1px` hairline), `60vh` popover cap kept, toast stays round (`--radius-full`) | D4b |

Additional D4 component rules (coordinator rulings 15–16):
- High-contrast pinned sidebar divider uses `2px` solid `--glass-hc-border`.
- Form inputs including `SmartViews` `.dateInput` and `ToolsUi` `.hexInput` use `--border-control` (`#848A93` light / `#747885` dark) for WCAG 2.2 SC 1.4.11 (`≥ 3.0:1`).

---

## Group 1 — Toolbar & Writing Tools

### 1.1 Floating Tool Capsule (`ToolbarCapsule`)
- **Anatomy:** Single-row opaque chrome panel island (formerly Lavender Glass) housing 3 quiet sub-clusters separated by `1px × 20px` `border.subtle` hairlines: *(a) Core Writing Tools* (Pen, Highlighter, Eraser, Lasso, Shapes, Text, Image), *(b) Quick Switch & Favorite Presets* (Previous tool + 1–4 slots), and *(c) History* (Undo, `8 pt` gap, Redo). Exact visible items, order, and drop thresholds across `320–1366+ pt` (and vertical dock heights `409–768+ pt`) are specified in [`toolbar-rows.json`](./toolbar-rows.json). Subtle drag handle lets users dock to any edge.
- **Variants & Sizes:**
  - **Docked Top / Bottom (horizontal):** `height: 52px` (`48px` at `compact` 320–506 pt), `padding: 4px` (`2px` at `compact`), `border-radius: var(--radius-xl)` (`10px`) with `var(--glass-border)` hairline and `var(--shadow-glass)`. Top row sits at `top: 20 pt, left: 80 pt, right: 20 pt` on `medium+` (clearing top-left `72×44 pt` window controls) and `top: 48 pt, left: 20 pt, right: 20 pt` at `compact`. On 3-island rows (`≥ 744 pt`), the Left slot keeps a deterministic width purely from viewport width so tool buttons never shift when sync state or title length changes.
  - **Docked Left / Right (vertical rail):** `width: 52px`, `padding: 4px`, `top: 96 pt, bottom: 24 pt`, `border-radius: var(--radius-xl)` (`10px`), items chosen deterministically by viewport height from `toolbar-rows.json` (`verticalRows`) so zero buttons clip at any iPad height (`744–1024+ pt`).
  - **Focus Mode Corner Puck:** Collapses via `snappy` spring into a `44×44 pt` circular opaque chrome puck (`radius.full`) showing the Lucide `minimize` exit glyph + tiny ink color dot; single tap restores the capsule, long-press opens the Radial Quick Menu.
- **States:** Default (opaque chrome panel material), Dragging-to-Dock (`scale(1.03)`, elevated `shadow.lg`, magnetic edge drop-zone outline in `border.accent`), Reduced-Transparency (opaque `reducedTransparency` tokens), High-Contrast (opaque + `2px` solid border with `3px` pad so outer box size never shifts).
- **Tokens:** `material.glass.*`, `shadow.*.glass`, `radius.xl`, `size.toolbarHeight`, `zIndex.toolbar`.
- **Accessibility:** `role="toolbar"`, `aria-label="Writing tools"`, `aria-orientation="horizontal" | "vertical"`, roving `tabindex` with Arrow keys; `⌘.` or 4-finger tap toggles Focus Mode with live announcement *"Focus mode on/off"*.

### 1.2 Tool Button (`ToolButton`)
- **Anatomy:** `44×44 pt` target (`radius.md: 8px` inside the `10px` toolbar island; accepted concentric-rule exception per `tokens.md` §5) centering a `20×20 pt` stroke glyph (`1.75` stroke width). Color-bearing tools (Pen, Fountain, Highlighter) display a `12×3 pt` rounded ink-color bar subtly tucked at the bottom edge of the glyph (ringed when active so every ink color separates cleanly from the solid lavender tile); tapping an *already-selected* tool opens its tuning popover.
- **Sizes:** Hitbox `44×44 pt` strict minimum; `gap: 4px` between siblings.
- **States:** Default (`icon.primary` on transparent), Hover (`bg.hover`), Pressed (`bg.pressed` + `scale(0.95)`), Selected (solid `accent.solid` tile + `icon.onAccent` icon + ringed `12×3 pt` ink bar; pressed non-tool toggles do **not** use the solid accent tile), Focus-visible (`2.5px` `focus.ring`), Disabled (`icon.disabled`).
- **Tokens:** `size.touchMin`, `size.iconMd`, `radius.md`, `accent.solid`, `icon.primary`, `icon.onAccent`, `bg.hover`, `bg.pressed`.
- **Accessibility:** `aria-pressed`, `aria-expanded` (when popover open), `aria-haspopup="dialog"`, tooltip includes shortcut (e.g., *"Ballpoint Pen (1) — Tap again for settings"*).

### 1.3 Favorites Preset Slot (`PresetSlot`)
- **Anatomy:** Compact `44×44 pt` (or `48×44 pt` pill) button bundling **tool type + ink color + stroke width + opacity** in one tap (e.g., *0.4 mm Obsidian Ballpoint*, *0.6 mm Lavender Fountain*, *Yellow Chisel Highlighter*, *Stroke Eraser*). Displays a crisp mini nib/stroke preview colored with the adapted paper ink + subtle thickness ring or micro-badge (`0.4`).
- **Sizes:** `44×44 pt` minimum; `3` visible slots at `medium` (`507–743 pt`), `4–6` slots at `regular+` (`≥ 744 pt`), moved into overflow popover at `compact` (`320–506 pt`).
- **States:** Default (subtle `border.subtle` ring on a `40×40 pt` inset circle inside the `44×44 pt` hit box; on dark glass, steps up to `--glass-rt-border` `#4b4561` because `border.subtle` `#322f3f` blends into `#2c273c`), Hover (`@media (hover: hover)`, `bg.hover` + `scale(1.02)`), Pressed (`scale(0.95)`), Selected (`2px solid border.accent` outer ring with `2px` transparent glass inner gap + `bg.selected`; `3px solid border.accent` in high contrast), Focus-visible. **Empty slots (amended 2026-12-08, owner relay; task U2; Kavin, 2026-12-08):** at most one add slot, drawn as an empty `40×40 pt` dashed well (`border.subtle` light / `--glass-rt-border` dark), shown only while fewer than four presets exist; the other empty slots collapse and give their space back to the page, so the bar never shows a row of identical `+` buttons. While the highlighter is the active tool, the add slot is labelled *Save current highlighter as preset*; otherwise it keeps *Save current pen as preset* (updating live across its `aria-label`, tooltip, More row, and action title). When presets live in More (all of them at `375 pt`, or overflow at wider widths), the *Save current … as preset* row comes first in the presets run before the filled presets so it is reachable without scrolling; the bar itself keeps filled presets before the add slot. Filled presets keep their pen-type glyph and `12×3 pt` ink-colour bar and always show the width badge (`min(0.625rem, 12px)` tabular figures), so two presets of the same pen never differ by colour alone.
- **Tokens:** `ink.pen.*`, `ink.highlighter.*`, `bg.selected`, `border.accent`, `size.touchMin`.
- **Accessibility:** Descriptive `aria-label` combining all attributes (*"Preset 2: Fountain, Lavender, 2.5 points"* — selection is spoken through `aria-pressed`, so the label omits "selected"); long-press / right-click / keyboard (`Shift+F10` / `ContextMenu`) offers *Update from current*, *Rename*, *Remove*.

### 1.4 Color Swatch & Color Picker (`ColorSwatch`, `ColorPicker`)
- **Anatomy:**
  - **Swatch:** `26×26 pt` visual circle (`size.swatchVisual`) centered inside a `44×44 pt` interactive button (`size.touchMin`). Displays the **paper-adapted rendering** when editing a dark page, with a subtle subtle `1px` neutral inner border so light/dark swatches never bleed into the popover background. Selected swatch shows an outer `2px` `border.accent` ring + centered crisp `check` icon (auto-contrasted `#FFFFFF` or `#191820`).
  - **Color Picker Popover:** `288–312 pt` wide Lavender Glass popover with segmented tabs (**Curated** · **Color-blind safe** [Okabe-Ito preset] · **Custom**), recent custom swatches, 2D OKLCH lightness/chroma square + hue slider, hex input, `pipette` eyedropper, and a live side-by-side **Light / Dark paper** adaptive preview chip showing how the color renders on Light vs. Dark paper.
- **States:** Default, Hover (`scale(1.08)` on inner circle), Pressed (`scale(0.94)`), Selected (ring + checkmark — never color alone), Focus-visible, Disabled.
- **Tokens:** `ink.pen.*`, `ink.okabeIto.*`, `ink.highlighter.*`, `ink.adaptiveRule`, `border.accent`, `size.swatchVisual`, `size.touchMin`.
- **Accessibility:** Every swatch exposes its human name (*"Deep Teal"*, *"Vermilion"*), never raw hex only; `role="radiogroup"` with `role="radio"` children and arrow-key navigation; Color-blind safe palette reachable in 1 tap.

### 1.5 Stroke Width Picker (`WidthPicker`)
- **Anatomy:** Embedded inside tool settings popovers: (a) 3 quick preset buttons (each `44×44 pt` displaying proportional filled stroke dots in a single unified **`pt`** scale across all tools — e.g. `1 pt`, `2 pt`, `4 pt` for pens; `10 pt`, `16 pt`, `24 pt` for highlighters; `12 pt`, `24 pt`, `40 pt` for erasers), (b) fine-grained `Slider` with tabular `pt` readout, and (c) live 1:1 curved SVG stroke preview strip reacting in real time (plus **Pen smoothing** and nib-angle sliders for Fountain).
- **States:** Quick dots follow `ToolButton` selected/hover/focus states; slider follows §3.3.
- **Tokens:** `bg.surfaceSubtle`, `bg.selected`, `accent.solid`, `typography.scale.caption`, `size.touchMin`.
- **Accessibility:** Preset buttons use `role="radiogroup"` / `role="radio"`; fine slider exposes `aria-valuetext="2.0 points"`; keyboard `[` and `]` decrement/increment active stroke width.

### 1.6 Apple Pencil Pro Radial Quick Menu (`RadialQuickMenu`)
- **Anatomy:** Circular Lavender Glass halo (`216 pt` diameter) anchored around `squeeze.hoverPose.location` (clamped `≥ 20 pt` inside safe area bounds) with **6 evenly spaced `48×48 pt` circular slot buttons** arranged at `72 pt` radius (default slots: *Last Pen*, *Highlighter*, *Stroke Eraser*, *Lasso*, *Undo*, *Color Switch*) plus a quiet `44×44 pt` center dismiss target showing the current nib.
- **Sizes:** Outer ring `216×216 pt`; each radial slot `≥ 48×48 pt` (generous for flick-and-release selection).
- **States:** Blooming (`snappy` spring `scale(0.82 → 1)` + opacity; instant opacity fade under Reduced Motion), Slot Hover/Aimed (`bg.selected` + `scale(1.08)` + tool label tooltip in center hub), Pressed/Committed, Focus-visible (full keyboard tabbing when opened via fallback), Disabled.
- **Tokens:** `material.glass.*`, `shadow.*.lg`, `motion.spring.snappy`, `size.iconLg`, `zIndex.popover`.
- **Accessibility:** `role="menu"` with `role="menuitem"` children and roving focus (`tabindex="0"` / `"-1"`); also openable without Pencil Pro via More → Radial Palette, keyboard `R`, or long-press on Previous tool / Focus Puck (`Single-pointer parity`); `Escape` or tapping outside dismisses.

---

## Group 2 — Overlays

### 2.1 Popover (`Popover`)
- **Anatomy:** Floating opaque chrome card (`radius.lg: 10px`, `var(--glass-bg)`, `var(--glass-border)` hairline), `16 pt` internal padding (`space.4`), anchored `8 pt` from its trigger button and automatically flipped toward the non-writing side (respecting Left/Right Handedness) and clamped within safe bounds. No pin control; touching paper dismisses immediately so writing is never obstructed.
- **Sizes:** `260–340 pt` width (`min(340px, 100vw - 40px)` at narrow widths); scrollable interior strictly capped at **`max-height: 60vh`** so the page remains visible.
- **States:** Opening (`snappy` spring from trigger origin), Open, Closing (`micro` opacity fade), Reduced-Transparency & High-Contrast solid fallbacks.
- **Tokens:** `material.glass.*`, `radius.lg`, `shadow.*.glass`, `space.4`, `zIndex.popover`.
- **Accessibility:** `role="dialog"`, `aria-modal="false"` (non-blocking tap-outside dismiss, immediate dismiss when Pencil touches canvas so writing is never blocked), focus trapped while keyboard-navigating, `Escape` returns focus to trigger.

### 2.2 Sheet (`Sheet`)
- **Anatomy:** Larger multi-section opaque surface (Paper & Templates, Export PDF/Notebook, App Settings, Compact More menu). Header with centered drag-grabber (`36×4 pt`, `border.subtle`, on compact), `title2` title, optional leading Cancel / trailing Done (`44×44 pt`) buttons, scrollable content body.
- **Sizes:**
  - `compact` (`320–506 pt`): bottom sheet at medium detent (`≈ 45%` height for More menu; expandable to `90%`) or large detent (`88%–92%` for full forms), `radius.xl` (`10px`) top corners.
  - `medium+` (`≥ 507 pt`): centered floating opaque chrome sheet (`540–640 pt` wide, max `84vh`, `radius.xl: 10px` all corners) over `bg.scrim`.
- **States:** Presenting (`motion.spring.smooth`, zero overshoot), Interactive, Dismissing.
- **Tokens:** `bg.surfaceElevated`, `bg.scrim`, `radius.xl`, `shadow.*.lg`, `space.5`, `zIndex.sheet`.
- **Accessibility:** `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, focus trap, `Escape` dismisses, reflows to single-column stack at Accessibility Dynamic Type sizes.

### 2.3 Context Menu (`ContextMenu`)
- **Anatomy:** Compact opaque chrome vertical menu (`216–248 pt` wide, `radius.lg: 10px`, `4 pt` outer padding, `var(--glass-border)` hairline) triggered by long-press, right-click, or lasso selection pill. Groups related actions (Cut / Copy / Duplicate / Recolor / Convert to Text) with `1px` `border.subtle` group dividers, leading `16 pt` icon, `callout` label, optional trailing keyboard shortcut in `text.tertiary`, and destructive actions (*Delete*) isolated at the bottom in `status.danger`.
- **Sizes:** Every row `min-height: 44px`, `padding: 0 12px`, `radius.md` (`8px`) hover/focus highlight.
- **States:** Default, Hover (`bg.hover`), Pressed (`bg.pressed`), Focused (`focus.ring`), Destructive Hover (`status.dangerBg` + `status.danger`), Disabled.
- **Tokens:** `material.glass.*`, `radius.lg`, `radius.md`, `status.danger`, `status.dangerBg`, `zIndex.popover`.
- **Accessibility:** `role="menu"` / `role="menuitem"`, Up/Down arrow navigation, Home/End, typeahead search, `Escape` closes.

### 2.4 Toast & Undo Pill (`ToastPill`)
- **Anatomy:** Compact floating pill (`radius.full`) docked `24 pt` above bottom edge (or below top toolbar if toolbar is bottom-docked) so it never collides with controls. Leading status/action icon (`16 pt`) + concise `subhead` message (*"Undid stroke"*, *"MATH 204 was moved to Trash on another device"*) + optional 1-tap inline action button (*Undo*, *Restore*, `min-height: 44px`).
- **Sizes:** `min-height: 44px`, `max-width: 440px`, `padding: 4px 16px`.
- **States:** Neutral info (opaque chrome panel material), Success (`status.success` icon), Warning (`status.warning` icon), Danger (`status.danger` icon). **Timing (WCAG 2.2.1 / 2.2.2, R11):** toasts without an action dismiss after `3.5 s`; toasts **with an action** stay **`≥ 8 s`**, pause while hovered or focused (including VoiceOver focus), and **every toast action has a permanent equivalent elsewhere** (Undo button, Trash → Restore, etc.) so a toast is never the only path. The `"Back to page"` PDF link pill has **no timeout** and dismisses on the next navigation.
- **Tokens:** `material.glass.*`, `radius.full`, `shadow.*.md`, `status.*`, `motion.spring.micro`, `zIndex.toast`.
- **Accessibility:** Routed through the app's single **polite** live region (`role="status"`, `aria-live="polite"`); never steals keyboard focus from the canvas or text editor.

### 2.5 Dialog (`Dialog`)
- **Anatomy:** High-focus interruption modal reserved for destructive or irreversible choices (Empty Trash, Disconnect Google Drive, Resolve Unmergeable File Conflict). `title2` heading, concise 1–2 line `body` explanation, and right-aligned action row with Secondary Cancel + at most **one** Primary CTA (`accent.solid` or `status.danger` for destructive confirm).
- **Sizes:** `width: min(400px, calc(100vw - 32px))`, `padding: 20px` (`space.5`), `radius.xl` (`10px`), buttons `min-height: 44px`, `radius.md` (`8px`).
- **States:** Open over `bg.scrim`; button states follow global contract.
- **Tokens:** `bg.surfaceElevated`, `bg.scrim`, `accent.solid`, `text.onAccent`, `status.danger`, `radius.xl`, `zIndex.modal`.
- **Accessibility:** `role="alertdialog"`, `aria-modal="true"`, `aria-labelledby`, `aria-describedby`, initial focus placed on the safe Cancel button for destructive dialogs.

---

## Group 3 — Form & Inspector Controls

### 3.1 Segmented Control (`SegmentedControl`)
- **Anatomy:** Rounded-rectangle track (`bg.surfaceSubtle`, `radius.lg: 10px`, `padding: 4px`) containing 2–4 equal-width segments with a sliding elevated active thumb (`bg.surface` + `shadow.sm`, `radius.md: 8px`). Supports text, icon, or icon+text (e.g., *Light / Dark / System*; *White / Ivory / Mist / Dark / OLED*; *Ruled / Grid / Dot / Blank*).
- **Sizes:** `min-height: 44px` (outer `44px`, inner thumb `36px` inside full `44px` clickable button hitbox).
- **States:** Default (`text.secondary`), Hover (`text.primary`), Pressed (`scale(0.98)`), Selected (`bg.surface` thumb + `text.accent` or `text.primary` SemiBold), Focus-visible (`focus.ring`), Disabled.
- **Tokens:** `bg.surfaceSubtle`, `bg.surface`, `text.accent`, `radius.lg`, `radius.md`, `motion.spring.snappy`.
- **Accessibility:** `role="radiogroup"` or `role="tablist"` with Left/Right arrow switching.

### 3.2 Switch (`Switch`)
- **Anatomy:** Tactile iPadOS-inspired toggle pill (`52×32 pt` visual track centered inside a `52×44 pt` hit wrapper) with a `26×26 pt` circular thumb (`shadow.sm`). Off track uses `bg.surfaceSubtle` with `1.5px solid border.control` (guarantees ≥ 3.04:1 non-text boundary contrast); On track uses `accent.solid` (`#7151B8` light / `#BCA5F2` dark) with crisp contrasting thumb (`#FFFFFF` light / `#101011` dark).
- **States:** Off, On, Hover (subtle thumb halo), Pressed (thumb stretches `4px` horizontally during press), Focus-visible (`focus.ring` around track), Disabled.
- **Tokens:** `accent.solid`, `bg.surfaceSubtle`, `border.control`, `motion.spring.snappy`, `size.touchMin`.
- **Accessibility:** `role="switch"`, `aria-checked`, paired with full-width clickable `ListRow` label.

### 3.3 Slider (`Slider`)
- **Anatomy:** Precision range control (stroke width, ink stabilization, audio scrubbing, rapid-undo delay). `44 pt` vertical interactive area centering a `4 pt` rounded track (`bg.surfaceSubtle` / `neutral.150` light, `neutral.750` dark), `accent.solid` active fill, and `24×24 pt` circular thumb (`bg.surface` + `2px solid accent.solid` + `shadow.sm`). Always paired with a leading label and trailing tabular-nums value badge.
- **States:** Default, Hover (thumb enlarges to `26 pt` + soft lavender halo), Dragging (`28 pt` thumb + floating value readout above finger/Pencil), Focus-visible, Disabled.
- **Tokens:** `accent.solid`, `bg.surface`, `border.subtle`, `size.touchMin`.
- **Accessibility:** Native `<input type="range">` or `role="slider"` with `aria-valuemin`/`max`/`now`/`valuetext`; Arrow keys adjust by 1 step, PageUp/PageDown by 10%.

### 3.4 Stepper (`Stepper`)
- **Anatomy:** Joined `−` / tabular value / `+` capsule (`bg.surfaceSubtle`, `border: 1px solid border.control`, `radius.md`, `min-height: 44px`) for discrete increments (zoom %, ruled-line spacing, page count, font size).
- **Sizes:** Each `−`/`+` button is `≥ 44×44 pt`, separated by `1px` `border.subtle` hairlines around the center value readout.
- **States:** Default, Hover (`bg.hover`), Pressed (`bg.pressed` + `scale(0.95)`), Focus-visible per button, Disabled at min/max bounds (`aria-disabled="true"`).
- **Tokens:** `bg.surfaceSubtle`, `border.control`, `text.primary`, `radius.md`, `size.touchMin`.
- **Accessibility:** Two explicit `<button>` elements (*"Decrease line spacing"*, *"Increase line spacing"*) + `aria-live="polite"` value readout.

### 3.5 Text Field & Search Field (`TextField`, `SearchField`)
- **Anatomy:** Single-line input (`min-height: 44px`, `radius.md: 8px`, `padding: 0 12px`, `bg.surface` or `bg.surfaceSubtle`, `1.5px solid border.control`). `SearchField` adds a leading `16 pt` `search` icon, placeholder (*"Notes, ink, PDFs…"* in `text.tertiary`, `4.78:1` on `bg.surfaceSubtle` `#EDF0F2` and `5.33:1` on `bg.surface` `#FCFCFC`), optional trailing filter chip, and a `44×44 pt` clear `x` button when non-empty.
- **States:** Default, Hover (`border.accent` subtle tint), Focused (`border-color: focus.ring` + `0 0 0 3px focus.halo`), Error (`border-color: status.danger` + inline helper error message with `circle-exclamation-point`), Disabled.
- **Tokens:** `bg.surface`, `border.control`, `focus.ring`, `focus.halo`, `text.primary`, `text.tertiary`, `status.danger`, `radius.md`.
- **Accessibility:** Explicit `<label>` (or `aria-label` for search); Apple Pencil **Scribble enabled** inside inputs; blurs automatically when Pencil starts inking on canvas (preventing iPadOS 3-finger text gesture collisions per R3 §4).
- **Hint length:** a placeholder must fit the narrowest instance of its field, focused and unfocused (the 1024 and
  1180 pt sidebar search gives 158 px at 15 pt Inter, about 20 characters). Chromium and WebKit draw an ellipsis on
  an unfocused field only; a focused field clips its placeholder whatever the CSS. `e2e/t12b-fields.spec.ts` checks
  the library search hint at six sizes.

### 3.6 List Row (`ListRow`)
- **Anatomy:** Full-width interactive row (`min-height: 48–52px`, `padding: 10px 16px`) for Settings, Outlines, Drive Sync history, and Library List view. Leading `20 pt` icon (optional tinted `32×32 pt` squircle badge), vertical stack of `body`/`headline` primary label + optional `footnote` secondary description, trailing metadata/switch/chevron (`chevron-right`). Inset hairline divider (`1px solid border.subtle`).
- **States:** Default, Hover (`bg.hover`), Pressed (`bg.pressed`), Selected (`bg.selected` + `text.accent`), Focus-visible, Disabled.
- **Tokens:** `bg.surface`, `bg.hover`, `bg.selected`, `text.primary`, `text.secondary`, `border.subtle`, `space.4`.
- **Accessibility:** Entire row is one interactive hit target (unless hosting an independent trailing button); wraps cleanly to multi-line text at Accessibility Dynamic Type sizes without clipping.

---

## Group 4 — Library & Organization

### 4.1 Floating Inset Sidebar (`Sidebar`)
- **Anatomy:** iPadOS 26/27 inset floating Lavender Glass pane (`radius.xl: 20px`, `margin: 20px`) housing the brand header lockup, `SearchField`, smart filters (*All notebooks*, *Starred*, *Recent*, *Trash*), collapsible nested **Folders** tree (indented `16 pt` per level with disclosure chevron), **#Tags** section, and bottom footer with `SyncStatusIndicator` + Settings trigger.
- **Sizes & Responsive Behavior:**
  - `expanded` / `wide` (`≥ 1024 pt`): Pinned `268–288 pt` width; top edge starts at `52 pt` clearing top-left `72×44 pt` iPadOS window traffic lights. Becomes an overlay drawer at text zoom `≥ 150%` so content never squeezes.
  - `compact` / `medium` / `regular` (`320–1023 pt`): Slides over canvas as a floating drawer (`width: min(304px, 85vw)`) with `bg.scrim` backdrop and `panel-left-close` toggle.
- **States:** Expanded/Pinned, Overlay Open, Collapsed; drag-over folder drop target highlights with `2px dashed border.accent` + `bg.selected`.
- **Tokens:** `material.glass.*`, `radius.xl`, `size.sidebarRegular`, `size.windowControlClearanceHeight`, `zIndex.sidebar`.
- **Accessibility:** `<nav aria-label="Library navigation">`, `role="tree"` / `role="treeitem"` with `aria-expanded`, `aria-level`, and `aria-selected` (or a plain list of buttons) for nested folders; supports Left/Right expand/collapse and `Escape` to close overlay.

### 4.2 Library Notebook Card (`NotebookCard`)
- **Anatomy:** Editorial vertical card (`radius.lg: 16px`, `bg.surface`, `border: 1px solid border.subtle`, `shadow.sm`, `padding: 8px`) with: (a) a crisp `3:4` concentric preview frame (`radius.sm: 8px` — shows live miniature page 1 or custom notebook cover with subtle spine crease), (b) top-right floating star pill if starred, (c) optional **per-notebook status badge** (`icon + text`, never color alone, full opacity `1.0`) for read-only newer schema (*"Update to edit"*), newer sync format (*"Update to sync"*), quarantined file (*"Sync issue"*), or recovered item (*"Recovered"*), and (d) footer metadata below preview: `headline` title (max 2 lines), `footnote` date + page count (*"8 pages · 12m ago"*), trailing compact sync status icon (`1.75` stroke weight) + `ellipsis` menu button (`44×44 pt`).
- **Sizes:** Responsive fluid grid (`minmax(136px, 1fr)` on compact, `minmax(196px, 1fr)` on regular/expanded, `gap: 16px`).
- **States:** Default, Hover (`translateY(-2px)` + `shadow.md` + `border.accent` tint), Pressed (`scale(0.98)`), Selected (multi-select mode: `2px solid border.accent` + checked badge), Dragging (`opacity: 0.9`, `shadow.lg`, slight `1.5°` tilt), Focus-visible.
- **Tokens:** `bg.surface`, `border.subtle`, `border.accent`, `radius.lg`, `radius.sm`, `shadow.*.sm`, `shadow.*.md`, `status.*`.
- **Accessibility:** Primary click opens notebook; secondary context actions reachable via explicit `44×44 pt` `ellipsis` button (never long-press only); `aria-label` starts with notebook title and summarizes page count and badge/sync state.

### 4.3 Folder Tile (`FolderTile`)
- **Anatomy:** Horizontal tactile folder pill/card (`min-height: 60px`, `radius.lg: 16px`, `bg.surface`, `border: 1px solid border.subtle`, `padding: 12px 14px`) featuring a `36×36 pt` tinted folder icon badge (`bg.selected` + `icon.accent`, or user-chosen muted category hue), folder name (`headline`), and count (`footnote`: *"6 notebooks"*), plus subtle trailing chevron.
- **States:** Default, Hover (`bg.hover` + `border.accent`), Pressed (`scale(0.98)`), Drop-Target Active (`2px dashed border.accent` + `bg.selected` when dragging a notebook onto it), Focus-visible.
- **Tokens:** `bg.surface`, `bg.selected`, `icon.accent`, `border.subtle`, `border.accent`, `radius.lg`.
- **Accessibility:** Keyboard Enter opens folder; drag-and-drop paired with *"Move to Folder…"* menu action for single-pointer parity.

### 4.4 Tag Chip (`TagChip`)
- **Anatomy:** Compact rounded chip (`radius.full` or `radius.sm: 8px`) showing leading `#` or `14 pt` `tag` icon + `subhead` tag name (*"#calculus"*, *"#midterm-review"*), optional count badge, and optional dismiss `×` button when used as an active filter.
- **Sizes:** Visual chip height `32 pt` inside a `44 pt` interactive touch wrapper (`padding-block` or invisible hit area) so tightly stacked tag strips still meet Apple HIG 44 pt tap accuracy!
- **States:** Default (`bg.surfaceSubtle` + `text.secondary` + `1px solid border.subtle`), Hover (`bg.hover` + `text.primary`), Selected/Active Filter (`bg.selected` + `text.accent` + `1px solid border.accent` + leading `check`), Focus-visible, Disabled.
- **Tokens:** `bg.surfaceSubtle`, `bg.selected`, `text.secondary`, `text.accent`, `border.accent`, `radius.full`.
- **Accessibility:** Toggleable filter chips use `aria-pressed`; dismissible chips give the `×` button its own `aria-label="Remove #calculus filter"`.

### 4.5 Page Thumbnail (`PageThumbnail`)
- **Anatomy:** Miniature portrait/landscape preview of an individual note page inside the Page Navigator (`radius.sm: 8px`, `shadow.sm`, faithful paper color + ruled/grid lines + rendered ink preview), paired below with centered `caption` page number (*"3"*), optional top-right `bookmark-check` badge, and top-left `grip-vertical` drag handle / checkbox in multi-select mode.
- **Sizes:** `112–136 pt` wide in side drawer; `148–176 pt` wide in full grid view; always surrounded by `≥ 44×44 pt` clickable action buttons for *Duplicate / Rotate / Delete*.
- **States:** Default (`1px solid border.subtle`), Hover (`border.accent`), Current Page (`2.5px solid border.accent` + `bg.selected` caption pill), Selected in multi-select, Drag-Reordering (`shadow.lg` + insertion bar in `accent.solid`), Focus-visible.
- **Tokens:** `paper.*`, `border.accent`, `bg.selected`, `radius.sm`, `shadow.*.sm`.
- **Accessibility:** `aria-current="page"` on active page; single-tap *Move Up / Move Down* buttons in page overflow menu guarantee WCAG 2.2 SC 2.5.7 dragging parity.

### 4.6 Page Navigator (`PageNavigator`)
- **Anatomy:** Slide-over Lavender Glass panel (`panel-right`, `300–340 pt` wide on regular+, or full grid sheet) featuring a top `SegmentedControl` (**Pages** · **Outlines** · **Bookmarks**), scrollable grid/list of `PageThumbnail` or hierarchical PDF/heading outline items, and a pinned bottom action bar (*+ Add Page*, *Multi-Select*, *Change Template*).
- **States:** Collapsed, Side Drawer, Expanded Grid View; reflows cleanly into 2 columns on `compact` and 4–6 columns on `expanded`/`wide`.
- **Tokens:** `material.glass.*`, `radius.xl`, `zIndex.sidebar`, `space.3`.
- **Accessibility:** `role="region"`, `aria-label="Page navigator"`; selecting an outline item smoothly scrolls the page and announces *"Jumped to page 12: Integration by Parts"*.

---

## Group 5 — Status & Feedback

### 5.1 Sync Status Indicator (`SyncStatusIndicator`, ADR-0004 §14)
- **Anatomy:** Quiet, trustworthy interactive control (`min-height: 44px`, `radius.full`) following the exact ADR-0004 §14 state set (`off | syncing | synced | offline | reconnect | error`) with precedence **`error > reconnect > offline > syncing > synced`**.
- **Presentation per Width Class (when signed in, matching [`toolbar-rows.json`](./toolbar-rows.json)):**
  - `≥ 1366 pt` (`wide` Editor) / Library header & sidebar: full text + icon chip (`"Reconnect Google Drive"`, `"Sync needs attention"`, etc., `padding: 0 9px`).
  - `912–1365 pt` (Editor): short text + icon chip (`"Synced"`, `"Syncing…"`, `"Offline"`, `"Reconnect"` with `aria-label="Reconnect, Google Drive"`, `"Sync issue"` with `aria-label="Sync issue, sync needs attention, sync details"`) so the full 1180 tool set fits with zero clipping.
  - `507–911 pt` (Editor): icon-only `44×44 pt` status button using a **distinct icon shape per state** (`cloud-check`, `refresh-cw`, `cloud-off`, `cloud-exclamation-point`, `triangle-exclamation-point`) with accessible name beginning with the state text (e.g. `"Synced, sync details"`).
  - `compact` (`320–506 pt`): in Editor, no separate chip — the More button displays a badge for `reconnect` and `error` only (never `off` or `syncing`), and the first row of the More sheet shows the full state with its action. In Library header, icon-only `44×44 pt` status button.
  - `off` (not signed in): no chip anywhere in the editor; Settings → Sync shows `"Sync is off"` with a **Turn on sync** button.
- **6 ADR-0004 §14 States (distinct icon + semantic color + exact string):**
  1. **`off`:** *(none in editor)* · Settings: `"Sync is off"` + **Turn on sync**
  2. **`syncing`:** `refresh-cw` (static under Reduced Motion) + `status.info` — `"Syncing…"`
  3. **`synced`:** `cloud-check` + `status.success` — `"Synced"`
  4. **`offline`:** `cloud-off` + `status.warning` — `"Offline · {count} changes saved on this iPad"` (`"Offline · 1 change saved on this iPad"` singular; `"Offline"` when 0 pending)
  5. **`reconnect`:** `cloud-exclamation-point` + `status.warning` — `"Reconnect Google Drive"` (quiet non-modal chip; tap runs sign-in; writing never blocked)
  6. **`error`:** `triangle-exclamation-point` + `status.danger` — `"Sync needs attention"` (popover lists each problem with a `44 pt` filled action button)
- **Tokens:** `status.success*`, `status.info*`, `status.warning*`, `status.danger*`, `radius.full`, `typography.scale.caption`.
- **Accessibility:** Accessible name begins with the visible text (`"Synced, sync details"`, `"Reconnect Google Drive"`, `"Sync needs attention, sync details"`). Transitions to `error`, `reconnect`, and `offline` announce via the app's single **polite** live region (`aria-live="polite"`); `syncing` flicker is never announced.

### 5.2 Audio Recording Pill (`RecordingPill`)
- **Anatomy:** Compact floating Lavender Glass capsule (`height: 48px`, `radius.full`, docked in the **non-writing bottom corner** — bottom-left for right-handed default, bottom-right for left-handed — or top when toolbar is bottom-docked) containing: pulsing `9 pt` `status.recording` dot (static solid dot under Reduced Motion), live `MM:SS` tabular timer (`typography.scale.subhead`), subtle 5-bar real-time level waveform, calm caption (*"Recording"* / *"Lining up with your audio"* — never using the Drive word *"sync"*), and two `44×44 pt` controls (**Pause/Resume** + **Stop**). Protected by the palm guard (`data-pen-active`) and requires a deliberate tap.
- **States:** Recording Active, Paused (amber dot + *"Paused"*), Playback Active, Collapsed mini-badge (during Focus Mode: pulsing dot + `04:18` only), Interrupted (`Resume recording` non-modal banner).
- **Tokens:** `material.glass.*`, `status.recording`, `status.warning`, `radius.full`, `size.touchMin`, `zIndex.toolbar`.
- **Accessibility:** `role="region"`, `aria-label="Audio recording controls"`; does **not** continuously announce every second to VoiceOver (timer updates silently; Start/Pause/Stop announce explicitly).

### 5.3 Empty States (`EmptyState`)
- **Anatomy:** Centered calm composition inside empty folders, zero-result search, or empty Trash: `56×56 pt` tinted squircle badge (`bg.selected` + `24 pt` `icon.accent`), `title2` concise heading (*"Ready for your first note"* / *"No matches for 'Laplace'"*), 1–2 line helpful `callout` subtitle in `text.secondary`, and at most **one** calm `accent.solid` CTA button (*"New Note"*, *"Clear Filters"*). Zero upsell banners, zero placeholder copy.
- **Tokens:** `bg.selected`, `icon.accent`, `text.primary`, `text.secondary`, `accent.solid`, `text.onAccent`, `space.4`.
- **Accessibility:** Proper heading level (`<h2>`/`<h3>`), generous whitespace, keyboard-reachable CTA.

### 5.4 Progress Indicator (`ProgressIndicator`)
- **Anatomy:**
  - **Determinate Linear Bar:** `4 pt` tall rounded track (`bg.surfaceSubtle`, `radius.full`) with `accent.solid` fill bar + percentage / item readout (*"Exporting PDF · Page 18 of 42"*). Used for PDF import, OCR indexing, and export.
  - **Indeterminate Spinner:** `20 pt` subtle lavender arc (`stroke-width: 2`, smooth `0.9s` rotation; gentle opacity pulse under Reduced Motion). Used inside Drive Sync popover or sheet loading states.
- **Tokens:** `bg.surfaceSubtle`, `accent.solid`, `text.secondary`, `radius.full`.
- **Accessibility:** `role="progressbar"`, `aria-valuemin="0"`, `aria-valuemax="100"`, `aria-valuenow`, descriptive `aria-label`.

---

## Group 6 — Onboarding & Help

### 6.1 Keyboard-Shortcut Overlay (`ShortcutOverlay`)
- **Anatomy:** Floating Lavender Glass / elevated modal (`width: min(680px, 92vw)`, `radius.xl`, `padding: 24px`) opened via `⌘/` or `?` menu (complementing iPadOS's native `Hold ⌘` HUD). Displays a 2-column categorized cheat sheet (**Tools**, **Canvas & Zoom**, **Editing & History**, **Navigation**) with crisp keycap pills (`bg.surfaceSubtle`, `border: 1px solid border.control`, `border-bottom-width: 2px`, `radius.xs: 6px`, `min-width: 28px`, `typography.scale.caption` tabular mono). Includes a quick search filter at top.
- **Sizes:** 2 columns at `regular+` (`≥ 744 pt`), collapses to 1 column at `compact` / `medium`.
- **States:** Open over `bg.scrim`; matching shortcuts highlight softly when filtered.
- **Tokens:** `material.glass.*`, `bg.surfaceSubtle`, `border.control`, `radius.xl`, `radius.xs`, `zIndex.tutorial`.
- **Accessibility:** `role="dialog"`, `aria-modal="true"`, `aria-label="Keyboard shortcuts"`, `Escape` closes.

### 6.2 Gesture Tutorial Card (`GestureTutorialCard`)
- **Anatomy:** Non-blocking floating Lavender Glass coaching card (`width: 300–340 pt`, `radius.xl`, `padding: 16px`) used inside the interactive **"Welcome Note"** practice canvas and the `?` Gesture Studio. Contains:
  - Step progress pill (*"2 of 5"* in `bg.selected` + `text.accent`),
  - Clean vector micro-diagram illustrating the gesture (e.g., 2-finger tap Undo, Draw & Hold shape snap, Scribble-to-erase; looping smoothly normally, static frame with step arrows under `prefers-reduced-motion: reduce`),
  - `headline` prompt (*"Undo with two fingers"*) + 1-line `callout` instruction + single-tap button parity reminder (*"Or tap Undo in the toolbar"*),
  - Live completion checkmark badge (`status.success` + `circle-check`) that illuminates immediately when the user performs the gesture on the real canvas,
  - Persistent **"Skip & Start Writing"** text button (`min-height: 44px`, top-right or footer) so onboarding never traps the user.
- **States:** Active Prompt, Completed (`status.successBg` border flash + checkmark), Dismissed / Skipped.
- **Tokens:** `material.glass.*`, `bg.selected`, `text.accent`, `status.success`, `status.successBg`, `radius.xl`, `zIndex.tutorial`.
- **Accessibility:** Non-modal so users can draw right beside it; polite `aria-live` confirmation (*"Nice! Undo gesture completed"*) when checked off; every step also has a **"Try with button"** / **"Next"** control for single-pointer parity.

---

## D2 additions

Added during D2 screen architecture & mockup design to cover editor selection, typed-text formatting, page position affordances, critical local-storage safety banners, non-modal OAuth reconnect, and live gesture testing without modifying any D1 component contract above.

### D2.1 Contextual Selection Bar (`SelectionActionBar`)
- **Anatomy:** Floating horizontal Lavender Glass capsule (`height: 52px`, `padding: 4px`, `radius.full`) anchored `14 pt` above (or below if near top safe area) the active lasso bounding box or selected image/shape, clamped strictly ≥ `20 pt` inside all viewport edges and below top chrome. Houses icon+label or icon-only `≥ 44×44 pt` controls: **Cut** (`scissors`), **Copy** (`copy`), **Duplicate** (`layers` / `copy`), **Recolor** (swatch circle button opening the one-row ink palette with the *Stroke Width* stepper; amended 2026-12-08, coordinator, B3s-fix2: 04 §1 item 4 wins), **Convert to Text** (`sparkles` / `type`, `SEL-3`), and **More** (`ellipsis`: *Share as Image*, *Move to Page…*, *Crop* [images], *Bring Forward / Send Backward* [P1], *Delete* in `status.danger`).
- **Sizes:** `height: 52px` (`48px` at `compact`), each control `min-width: 44px`, `min-height: 44px`, `gap: 2px`; max width `min(460px, 100vw - 40px)`.
- **States:** Default (Lavender Glass), Repositioning (hides gently at `opacity: 0` while dragging selection so ink stays visible, reappears via `micro` fade on drop), Reduced-Transparency & High-Contrast solid fallbacks.
- **Tokens:** `material.glass.*`, `radius.full`, `shadow.*.glass`, `status.danger`, `size.touchMin`, `zIndex.popover`.
- **Accessibility:** `role="toolbar"`, `aria-label="Selection actions"`, arrow-key roving focus; `Escape` clears selection and returns focus to canvas; every destructive action (`Delete`) is undoable in one step (`HIST-1`).

### D2.2 Text Formatting Bar (`TextFormatBar`)
- **Anatomy:** Adaptive Lavender Glass formatting strip shown only while a typed `TXT-1` text box is focused. Pairs two presentation modes automatically: (a) **Software Keyboard Up (Visual Viewport)** — docks `8 pt` above `visualViewport.height` (horizontal scrollable capsule clamped ≥ `20 pt` from side edges); (b) **Hardware Keyboard / Floating** — floats `12 pt` above the focused text box (flipped below if obstructed). Contains: **Style** (`H1/H2/H3/Body`), **Bold**, **Italic**, **Underline**, **Strikethrough**, **List / Checklist**, **Font Face** (`Inter`, `Newsreader`, `JetBrains Mono`, `Patrick Hand`), **Font Size** (`−` / `17` / `+`), **Text Color** swatch, and **Done** (`check` in `accent.solid` pill) to blur the box and return cleanly to ink mode (`TXT-2`).
- **Sizes:** `height: 52px` (`48px` at `compact`), every button `≥ 44×44 pt`, `padding: 4px`, `radius.full` (or `radius.lg` docked bar above keyboard).
- **States:** Default, Format Active (`bg.selected` + `text.accent` + `aria-pressed="true"`), Overflow Horizontal Scroll (subtle fade edge mask when narrow), Focus-visible.
- **Tokens:** `material.glass.*`, `bg.selected`, `text.accent`, `accent.solid`, `text.onAccent`, `size.touchMin`, `zIndex.popover`.
- **Accessibility:** `role="toolbar"`, `aria-label="Text formatting"`; tapping **Done** or `Escape` blurs `contenteditable` immediately so Pencil strokes never trigger iPadOS Scribble (`TXT-2`).

### D2.3 Floating Page Indicator Pill (`PageIndicatorPill`)
- **Anatomy:** Calm, low-profile Lavender Glass capsule docked in the **non-writing bottom corner** (`bottom: 24px`, `left: 20px` for right-handed default; `right: 20px` for left-handed P1) displaying `panel-right` icon + tabular page position (`"<bdi>3</bdi> of <bdi>8</bdi>"`) and zoom readout when zoomed away from Fit-Width (`"· 140%"`). Single tap opens the `PageNavigator` popover/drawer, which also includes the Zoom stepper (`−` / `100%` / `+` / `Fit`); at `744–1087 pt` (per [`toolbar-rows.json`](./toolbar-rows.json)) a `44×44 pt` 1-tap **Add page** button sits directly beside the pill. Hidden automatically in Focus Mode; protected by the palm guard (`data-pen-active`).
- **Sizes:** `min-height: 44px`, `min-width: 84px`, `padding: 0 14px`, `radius.full`.
- **States:** Default, Active Scrolling, Navigator Open (`bg.selected` + `border.accent`), Focus-visible.
- **Tokens:** `material.glass.*`, `typography.scale.caption`, `bg.selected`, `border.accent`, `size.touchMin`, `size.bottomSafeMin`, `size.edgeBand`, `zIndex.pageChrome`.
- **Accessibility:** `<button aria-expanded="..." aria-controls="page-navigator" aria-label="3 of 8, page navigator">` (accessible name begins with visible text `"3 of 8"`, WCAG 2.5.3); polite status announcement only on explicit page jump.

### D2.4 Critical Safety Banner (`SafetyBanner`)
- **Anatomy:** Persistent, non-blocking floating banner (`radius.lg`, `min-height: 52px`, `padding: 8px 12px 8px 16px`, max-width `min(680px, 100vw - 40px)`) anchored below top chrome (editor) or top of content column (library) for high-trust system states:
  - **Can't Save (`status.dangerBg` + `1.5px solid status.danger`, after 2 s of save errors):** `triangle-exclamation-point` + *"Changes aren't saving to this iPad"* + 1-tap **`Export notebook`** (from memory, ADR-0003 §5) + **`Retry`**. Writing stays active.
  - **Read-Only Newer Schema (`status.infoBg` + `1px solid status.info`):** `lock` + *"Update NotEnoughNotes to edit this notebook"* + **`Export PDF`**.
  - **Another Tab Updated (`status.infoBg` + `1px solid status.info`):** `refresh-cw` + *"NotEnoughNotes was updated in another tab"* + **`Reload`** (stays until reload).
  - **Resume Recording (`status.warningBg` + `1px solid status.warning`):** `mic-off` + *"Recording paused when you left the app"* / *"Everything up to that point is saved."* + **`Resume recording`** + **`Dismiss`**.
  - **Update Available (Idle-only pill, Lavender Glass):** `refresh-cw` + *"Update ready"* + **`Reload`** + dismiss `×` (never shown mid-stroke or while recording audio, `APP-1`).
- **Sizes:** Every inline action and dismiss control `≥ 44×44 pt`; stacks cleanly to 2 rows at `compact` (`320–506 pt`) without clipping.
- **States:** Info, Warning, Danger, Idle Update Pill; zero modal scrim (never traps user).
- **Tokens:** `status.danger*`, `status.warning*`, `status.info*`, `material.glass.*`, `radius.lg`, `size.touchMin`, `zIndex.toast`.
- **Accessibility:** `role="status"` (`aria-live="polite"`) for status transitions (`Can't save` may use `role="alert"` as a local storage failure; Google Drive sync transitions always use the single polite live region per ADR-0004 §14); icon + text + border always paired.

### D2.5 Reconnect Chip (`ReconnectChip`)
- **Anatomy:** Quiet, non-modal floating pill (`min-height: 44px`, `padding: 0 14px`, `radius.full`) appearing in Library header/footer or Editor top-left cluster when Google Drive needs a fresh sign-in (`reconnect` state, ADR-0004 §13.1/§14). Displays `cloud-exclamation-point` + **`"Reconnect Google Drive"`** in `status.warning` on `status.warningBg` (`1.5px solid status.warning`). At `507–859 pt`, renders as the `44×44 pt` icon-only status button (`aria-label="Reconnect Google Drive"`); at `compact`, badges the More button and appears as the first row of the More sheet. Never opens a modal dialog or blocks writing. Primary action in the sync popover is a `44 pt` filled button, never a text link.
- **Sizes:** `min-height: 44px`.
- **States:** Default, Hover (`scale(1.02)`), Pressed (`scale(0.96)`), Focus-visible.
- **Tokens:** `status.warning`, `status.warningBg`, `radius.full`, `size.touchMin`, `zIndex.toolbar`.
- **Accessibility:** `<button aria-label="Reconnect Google Drive">` (accessible name begins with visible text).

### D2.6 Gesture Test Pad (`GestureTestPad`)
- **Anatomy:** Embedded interactive practice surface inside **Settings → Gestures** (`GEST-3`) using a miniature ruled paper card (`paper.white` / `paper.dark`, `min-height: 184px`, `radius.lg`, `border: 1.5px dashed border.control`) with a header prompt (*"Try your gestures here"*), a live SVG stroke preview area, a bottom strip of reactive status badges (`2-Finger Undo`, `3-Finger Redo`, `Scribble Erase`, `Hold Shape`, `1-Finger Scroll`) that illuminate in `status.success` / `status.successBg` with a `circle-check` when triggered, plus a `44×44 pt` **Clear Pad** button.
- **Sizes:** Full width of Settings detail pane (`min-height: 184px` at compact, `220px` at regular+); zero edge-band violations.
- **States:** Idle (subtle hint text), Active Gesture Detected (success chip pulse + brief `aria-live` readout), Reduced Motion (instant color/check update without pulse).
- **Tokens:** `paper.*`, `border.control`, `status.success*`, `radius.lg`, `size.touchMin`.
- **Accessibility:** `role="region"`, `aria-label="Gesture test pad"`, `aria-live="polite"` feedback log; paired with `Reset to Defaults` button (`44×44 pt`) immediately below.
