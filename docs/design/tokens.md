# NotEnoughNotes Design Tokens

*Source of truth: [`docs/design/tokens.json`](./tokens.json) (W3C DTCG format, v1.1.0 · 2026-12-08)*  
*CSS mirror: [`docs/design/specimen/tokens.css`](./specimen/tokens.css) · Audit tool: [`docs/design/tools/contrast.py`](./tools/contrast.py)*

Every visual value in NotEnoughNotes derives from `tokens.json`. Expressing tokens in platform-neutral W3C DTCG format lets the web/TypeScript client consume CSS custom properties directly while keeping a clean 1:1 mapping to SwiftUI `Color`/`Font`/`Spring` definitions if native sheets or widgets are added later.

---

## 1. Color System — Two Themes Plus Paper

### 1.1 Fixed Brand Anchors
| Role | Token | Hex | Allowed Usage | Never Use For |
|---|---|---|---|---|
| **Brand Light Lavender** | `color.primitive.lavender.300` | `#BCA5F2` | Primary dark-mode accent (text, icons, buttons, active tool tile, focus rings: **7.57:1** on `#202025`, **8.88:1** on `#101011` AAA); light-mode decorative wash or pastel highlighter only. | Light-mode text, icons, or control borders (**2.01–2.14:1 FAIL**). |
| **Brand Lavender** | `color.primitive.lavender.500` | `#9373D1` | Icons, selection borders, focus halos, large headings (≥ 18 pt / 14 pt bold), diagrams, brand mark (**3.58:1** on `#F9FAFB`, **3.65:1** on `#FCFCFC`, **4.34:1** on `#202025`). | Normal-size body text on light surfaces or white-on-`#9373D1` buttons (**3.74:1 FAIL**). |
| **Accessible Light Lavender** | `color.primitive.lavender.600` | `#7151B8` | Light-mode accent text, links, active tab labels, active tool tile, solid primary CTA fills with `#FFFFFF` text (**5.63:1** on `#F9FAFB`, **5.73:1** on `#FCFCFC`, **5.88:1** on `#FFFFFF`), light focus rings. | Dark-mode text on `#202025` (too dark; use `#BCA5F2`). |
| **Light App Background** | `color.semantic.light.bg.app` | `#F9FAFB` | Neutral light-mode outer canvas backdrop behind paper pages and sidebar chrome (surfaces use `#FCFCFC`; primitive `neutral.50` `#F8F7FC` stays frozen for paper/brand). | Elevated paper surface (use `#FFFFFF` or chosen paper). |
| **Dark Chrome Surface** | `color.semantic.dark.bg.surface` | `#202025` | Opaque neutral dark-mode cards, sheets, and chrome panels (`paper.dark` Night Slate stays frozen at `#222129`). | Outer dark app backdrop (use `#101011` so panels and paper edges separate crisply). |
| **Dark App Background** | `color.semantic.dark.bg.app` | `#101011` | Neutral dark-mode outer app backdrop and dark `text.onAccent` / `icon.onAccent` (**8.88:1** on `#BCA5F2` AAA). | Pure OLED black paper (use `#000000` for OLED mode). |

### 1.2 Primitive Scales
- **Lavender (`50`–`950`):** `#F5F2FD`, `#EBE4FA`, `#D6C7F7`, `#BCA5F2` *(300)*, `#A88BE3`, `#9373D1` *(500)*, `#7151B8` *(600)*, `#5E40A3` *(700)*, `#422B78`, `#2E234A`, `#1F1833`.
- **Lavender-Tinted Neutrals (`0`–`1000`):** Every neutral carries a subtle ~285°–295° violet undertone (`#FFFFFF`, `#FCFBFE`, `#F8F7FC`, `#F0EEF7`, `#E5E2F0`, `#D6D2E3`, `#B8B2CA`, `#8C85A3`, `#6D6882`, `#565169`, `#7A748F`, `#3F3B4F`, `#322F3F`, `#2B2936`, `#222129`, `#1D1C24`, `#191820`, `#000000`) so grays never look muddy or warm-brown against `#9373D1`.
- **Dark-Mode Text Neutrals:** `#F5F3FA` (`primary`, avoids pure-white halation on dark screens), `#BEB8CF` (`secondary`, 8.31:1 on `#222129`), `#9A93B0` (`tertiary`, 5.45:1 on `#222129`).
- **Status Hues:** Paired text + subtle pill backgrounds for `success` (sage emerald), `warning` (warm amber), `danger` (crimson coral), `info` (periwinkle blue), and `recording` (vivid red-coral pulse dot). Every text-on-surface and text-on-pill pair exceeds **5.0:1**.

### 1.3 Semantic Chrome Usage Rules
- **Use `bg.app`** for the scrollable viewport surround behind paper and the outer shell; **never** paint notes directly on `bg.app` without a paper sheet boundary.
- **Use `text.accent` (`#7151B8` light / `#BCA5F2` dark)** for links, active segmented labels, and inline action buttons; **never** substitute `#9373D1` for normal-size body text on light surfaces.
- **Use `text.accentLarge` (`#9373D1` light / `#BCA5F2` dark)** strictly for headings ≥ 18 pt (24 px) or bold ≥ 14 pt (18.67 px), matching the *"Calculus notes"* heading in `visual-direction.png`.
- **Use `accent.solid` + `text.onAccent` / `icon.onAccent`** (`#7151B8` + `#FFFFFF` in light; `#BCA5F2` + `#101011` in dark) for the active tool tile and at most **one** primary action per view or dialog. Lavender is an accent, never wallpaper.
- **Use `border.control`** (`#848A93` light / `#747885` dark) on interactive inputs, checkboxes, and inactive switch borders so non-text UI contrast always exceeds **3.0:1** (WCAG 2.2 SC 1.4.11: `3.04:1` on light `bg.surfaceSubtle` `#EDF0F2`, `3.39:1` on `#FCFCFC`, `3.23:1` on dark `#2A2A32`). Reserve `border.subtle` (`#E5E7EB` / `#2E2E36`) for decorative separators and card hairlines.
- **Brand mark pin (D4a):** `bg.brandMarkSheet` (`#FFFFFF` / `#222129`), `bg.brandMarkFold` (`#F0EEF7` / `#1D1C24`), `border.brandMark` (`#D6D2E3` / `#322F3F`), and `border.brandMarkContainer` (`#9373D138` / `#BCA5F22E`) keep the NotEnoughNotes brand mark on its pre-D4 palette independently of chrome updates.

### 1.4 Paper Palette & Line Patterns (Decoupled from Chrome Theme)
Users can write on Warm Ivory paper inside Dark Mode chrome, or Night Slate paper inside Light Mode chrome. Paper template lines stay calm and low-glare so ink remains the visual hero.

| Paper | Mode | Surface | Ruled Line | Margin Line | Grid Minor | Grid Major | Dot Grid |
|---|---|---|---|---|---|---|---|
| **Crisp White** (`white`) | `light` | `#FFFFFF` | `#E4E1EE` | `#E8B8C8` | `#EAE7F2` | `#D8D3E8` | `#C7C0DA` |
| **Warm Ivory** (`ivory`) | `light` | `#FAF6EE` | `#E6DFCE` | `#DFB4B0` | `#EAE4D5` | `#DAD1BC` | `#C5BBA3` |
| **Lavender Mist** (`lavenderMist`) | `light` | `#F5F2FC` | `#DFD7F2` | `#CAAEE8` | `#E4DDF5` | `#CFC1EC` | `#B6A5DE` |
| **Night Slate** (`dark`) | `dark` | `#222129` | `#33303E` | `#5C4058` | `#2E2C39` | `#3D3A4C` | `#4E4A61` |
| **True Black OLED** (`oled`) | `dark` | `#000000` | `#23212C` | `#52374E` | `#1D1B25` | `#2F2C3C` | `#413D52` |

*Line geometry:* Ruled lines `1px` at 28 pt (narrow), 34 pt (college, default), or 42 pt (wide) spacing; Grid minor `0.75px` / major every 5 cells `1px`; Dot grid `1.5px` diameter circles (slightly higher contrast than continuous lines because dots cover less pixel area).

---

## 2. Adaptive Ink System

### 2.1 Storage Invariant
**Every ink and highlighter stroke is persisted canonically as its light-paper sRGB hex color.** Switching a page from Crisp White to Night Slate or OLED Black never mutates CRDT stroke records—rendering passes through a pure, deterministic function `resolveInkColor(storedHex, paperMode, role)`.

### 2.2 Curated Default Pen Palette (12 Colors)
Every color passes **≥ 4.96:1 WCAG AA** on all 3 light papers and **≥ 6.26:1** on both dark papers:

| Name | Token | Light Paper (Stored) | Dark Paper (Adapted) | Min Light Ratio | Min Dark Ratio |
|---|---|---|---|---:|---:|
| **Obsidian** *(default)* | `ink.pen.obsidian` | `#191820` | `#F4F2FA` | 15.92:1 | 14.37:1 |
| **Graphite** | `ink.pen.graphite` | `#544F66` | `#B8B2CC` | 7.07:1 | 7.80:1 |
| **Lavender** *(brand)* | `ink.pen.lavender` | `#7151B8` | `#BCA5F2` | 5.32:1 | 7.44:1 |
| **Royal Indigo** | `ink.pen.indigo` | `#3D4DB7` | `#94A6FA` | 6.45:1 | 6.90:1 |
| **Cobalt Blue** | `ink.pen.cobalt` | `#1D5EC4` | `#7BB4FF` | 5.50:1 | 7.45:1 |
| **Deep Teal** | `ink.pen.teal` | `#0E7278` | `#5AD4DC` | 5.14:1 | 9.02:1 |
| **Forest Green** | `ink.pen.forest` | `#1B7547` | `#64D99B` | 5.16:1 | 9.06:1 |
| **Warm Ochre** | `ink.pen.ochre` | `#8D5900` | `#F5BE58` | 5.33:1 | 9.40:1 |
| **Burnt Sienna** | `ink.pen.sienna` | `#B54516` | `#FA9368` | 4.96:1 | 7.16:1 |
| **Crimson** | `ink.pen.crimson` | `#BD2B45` | `#FA7A90` | 5.28:1 | 6.26:1 |
| **Berry Plum** | `ink.pen.plum` | `#962B78` | `#EC8DCF` | 6.52:1 | 7.04:1 |
| **Espresso** | `ink.pen.espresso` | `#6A4632` | `#D5A88F` | 7.49:1 | 7.46:1 |

*(Large handwritten display titles or thick diagram axes ≥ 2.5 pt may also use brand `#9373D1` on light paper, which renders at ≥ 3.51:1 and adapts to `#B99EF5` via the OKLCH rule on dark paper.)*

### 2.3 Okabe-Ito Colorblind-Safe Preset (8 Colors)
Canonical Okabe-Ito colors (designed for filled chart regions) include `#F0E442` (1.28:1 on white) and `#56B4E9` (2.37:1 on white), which are too faint for 0.4 mm handwriting strokes on white paper. Our preset preserves exact Okabe-Ito hue separation (safe for protanopia, deuteranopia, and tritanopia) while tuning lightness so **all 8 strokes pass ≥ 4.58:1 AA on every paper**, always paired with color-name tooltips and non-color selection checkmarks:

| Name | Canonical Ref | Light Paper (Stored) | Dark Paper (Adapted) | Min Light Ratio | Min Dark Ratio |
|---|---|---|---|---:|---:|
| **OI Black** | `#000000` | `#14131A` | `#F4F2FA` | 16.69:1 | 14.37:1 |
| **OI Orange** | `#E69F00` | `#9A5B00` | `#F2AE30` | 4.91:1 | 8.25:1 |
| **OI Sky Blue** | `#56B4E9` | `#1B6B9B` | `#6EC4F5` | 5.24:1 | 8.26:1 |
| **OI Bluish Green** | `#009E73` | `#007857` | `#38CCA0` | 4.97:1 | 7.83:1 |
| **OI Ochre Yellow** | `#F0E442` | `#7D6F00` | `#F0E442` | 4.58:1 | 12.05:1 |
| **OI Deep Blue** | `#0072B2` | `#00649E` | `#62B3EB` | 5.73:1 | 6.96:1 |
| **OI Vermilion** | `#D55E00` | `#B84900` | `#F58642` | 4.76:1 | 6.35:1 |
| **OI Reddish Purple** | `#CC79A7` | `#994C78` | `#E395C2` | 5.19:1 | 7.09:1 |

### 2.4 Under-Ink Highlighters (6 Colors)
Highlighters render on an isolated **under-ink canvas layer** strictly beneath vector pen strokes so ink edges stay razor-sharp:
- **Light papers (`white`, `ivory`, `lavenderMist`):** Composite with `globalCompositeOperation = 'multiply'` at `alpha = 0.48` (within a single continuous stroke, render flat path fill at `0.48` so self-crossings never blotch; separate overlapping strokes cap at `0.65`).
- **Dark papers (`dark`, `oled`):** `multiply` would turn highlights black and invisible. Instead, switch to tuned jewel-tone dark values and composite under ink with `globalCompositeOperation = 'screen'` at `alpha = 0.42`. `screen` gently illuminates both `#222129` and `#000000` OLED paper while keeping `#F4F2FA` ink over the highlight at **5.84:1–11.29:1**.

| Highlighter | Light Stored (`multiply`, α 0.48) | Dark Adapted (`screen`, α 0.42) | Ink over HL (Light min) | Ink over HL (Dark min) |
|---|---|---|---|---:|
| **Sunbeam Yellow** | `#FCE87A` | `#C9A522` | 14.36:1 | 5.84:1 |
| **Lavender Glow** | `#CBB6F7` | `#8E6FD4` | 12.20:1 | 7.20:1 |
| **Mint Leaf** | `#9BEAC8` | `#33A678` | 13.47:1 | 6.58:1 |
| **Sky Mist** | `#9ED5FA` | `#398FD1` | 12.90:1 | 6.99:1 |
| **Peach Coral** | `#FBC199` | `#CC7241` | 12.83:1 | 6.96:1 |
| **Rose Quartz** | `#F8B3CC` | `#C45881` | 12.42:1 | 7.60:1 |

### 2.5 Deterministic Pure Function for Custom User Colors (OKLCH)
When a user picks an arbitrary hex color in the color wheel/spectrum, the ink engine executes this pure, stateless function (zero side effects, zero hue drift):

```text
function resolvePenInk(storedHex: Hex, paperMode: "light" | "dark", darkPaperHex = "#222129"): Hex
  if paperMode == "light":
    return storedHex

  // 1. Fast path: designer-tuned curated LUT (12 default + 8 Okabe-Ito)
  if storedHex in CURATED_DARK_LUT:
    return CURATED_DARK_LUT[storedHex]

  // 2. Convert sRGB -> Linear RGB -> OKLab -> OKLCH (L in [0,1], C >= 0, H in [0,360))
  (L, C, H) = srgbToOklch(storedHex)

  // 3a. Near-neutral inks (blacks, charcoals, grays, white-out)
  if C < 0.035:
    if L >= 0.96:
      return darkPaperHex                       // white-out stays matched to paper
    L_out = clamp(1.07 - 0.55 * L, 0.67, 0.96)  // black -> soft snow; light gray stays readable
    C_out = min(C, 0.015)
    H_out = (C > 0.004) ? H : 290.0             // gentle lavender-neutral cast for achromatic ink

  // 3b. Chromatic inks (preserve exact OKLCH hue H; lift dark hues into luminous band)
  else:
    L_out = min(0.90, max(L, 0.74 + 0.12 * max(0, 0.72 - L) / 0.72))
    C_out = C * 0.90                            // soften neon vibration on dark backgrounds
    H_out = H

  // 4. Gamut-clamp chroma in sRGB via binary search (preserves L_out and hue H_out exactly)
  outHex = oklchToSrgbGamutClamped(L_out, C_out, H_out)

  // 5. Contrast guarantee: nudge lightness upward if needed to guarantee >= 4.8:1 vs #222129
  while wcagContrast(outHex, darkPaperHex) < 4.8 and L_out < 0.96:
    L_out = min(0.96, L_out + 0.015)
    outHex = oklchToSrgbGamutClamped(L_out, C_out, H_out)

  return outHex
```

**Worked examples (verified by `contrast.py`):**

| Custom Light Input | OKLCH Input `(L, C, H)` | Adapted Dark Output | OKLCH Output `(L, C, H)` | Contrast on `#222129` | Contrast on `#000000` |
|---|---|---|---|---:|---:|
| Pure Black `#000000` | `(0.00, 0.000, 0.0°)` | `#F2F2F2` | `(0.96, 0.000, —)` | 14.24:1 | 18.76:1 |
| Mid Gray `#6E6A7D` | `(0.53, 0.030, 295.0°)` | `#B6B4BF` | `(0.77, 0.016, 294.4°)` | 7.79:1 | 10.27:1 |
| Brand Lavender `#9373D1` | `(0.63, 0.140, 297.9°)` | `#B99EF5` | `(0.76, 0.125, 297.6°)` | 7.04:1 | 9.27:1 |
| Royal Blue `#2563EB` | `(0.55, 0.215, 262.9°)` | `#8CB3FF` | `(0.77, 0.118, 263.1°)` | 7.60:1 | 10.01:1 |
| Forest Emerald `#059669` | `(0.60, 0.140, 163.2°)` | `#64C89D` | `(0.77, 0.112, 163.2°)` | 7.81:1 | 10.29:1 |
| Bright Yellow `#EAB308` | `(0.80, 0.162, 86.0°)` | `#E6B438` | `(0.79, 0.145, 85.5°)` | 8.31:1 | 10.95:1 |
| Crimson `#BE123C` | `(0.51, 0.198, 16.9°)` | `#FF9097` | `(0.77, 0.134, 16.7°)` | 7.35:1 | 9.69:1 |

*Custom highlighters on dark paper:* convert stored light highlighter to OKLCH, remap `L_out = clamp(L * 0.72, 0.50, 0.68)`, preserve `H`, clamp chroma into sRGB, and composite with `screen` at `alpha = 0.42`.

### 2.6 Laser Pointer (Theme-Independent Overlay)
The presentation laser pointer is transient (never stored) and uses fixed theme-independent colors that pass **≥ 3:1 WCAG 2.2 SC 1.4.11** non-text contrast on all five papers:

| Name | Token | Core / Glow | White | Ivory | Lavender Mist | Dark | OLED |
|---|---|---|---:|---:|---:|---:|---:|
| **Laser** | `ink.laser` | `#F02D22` / `#F02D2259` (35% α) | 4.11:1 | 3.82:1 | 3.72:1 | 3.87:1 | 5.10:1 |

---

## 3. Chrome Panel Material (formerly "Lavender Glass")

Floating tool islands, popovers, sheets, and drawers use an **opaque neutral chrome panel material** (`#FCFCFC` light, `#202025` dark) with `1px` hairline borders and zero `backdrop-filter` blur, eliminating text bleed-through over dense ink or PDFs while keeping the `--glass-*` CSS custom property names stable for consumers:

| Property | Light Panel | Dark Panel | Reduced Transparency (`reduce`) | High Contrast (`more`) |
|---|---|---|---|---|
| **Fill (`--glass-bg`)** | `#FCFCFC` (opaque, α 1) | `#202025` (opaque, α 1) | `#FCFCFC` (light) / `#202025` (dark) | `#FFFFFF` (light) / `#101011` (dark) |
| **Backdrop (`--glass-backdrop`)** | `none` | `none` | `none` | `none` |
| **Border (`--glass-border`)** | `1px solid #DFE3E8` | `1px solid #32323C` | `1px solid #DFE3E8` / `#32323C` | `2px solid #111114` / `#F4F4F6` |
| **Shadow (`--shadow-glass`)** | `0 1px 3px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.03)` | `0 2px 8px rgba(0, 0, 0, 0.42)` | same | same |
| **Focus Ring** | `2.5px solid #7151B8` + halo | `2.5px solid #BCA5F2` + halo | `2.5px solid #7151B8` / `#BCA5F2` | `3px solid #5E40A3` / `#D4C4FA` (no translucent halo) |
| **Accent Contrast** | **5.73:1** (`#7151B8` on `#FCFCFC`) | **7.57:1** (`#BCA5F2` on `#202025`) | **5.73:1** / **7.57:1** | **5.88:1** / **8.88:1** |

### 3.1 Accessibility Fallbacks (Reduced Transparency & High Contrast)

Both `@media (prefers-reduced-transparency: reduce)` **and** the root attribute `[data-reduce-transparency]` (driven by the in-app **Reduce transparency** toggle in Settings → General, `SET-1`) keep panels opaque (`#FCFCFC` / `#202025`, `backdrop-filter: none`) and replace the translucent modal scrim with solid `#E1E6EA` / `#101011`. Both `@media (prefers-contrast: more)` **and** `[data-contrast="more"]` (driven by the platform bridge; there is no in-app contrast toggle) enforce `2px` neutral ink borders (`#111114` / `#F4F4F6`), maximum-contrast panel surfaces (`#FFFFFF` / `#101011`), and a stronger `3px` focus ring (`#5E40A3` / `#D4C4FA`).

| Chrome Token | Default (Light / Dark) | Reduced Transparency Fallback (Light / Dark) | Increased Contrast Fallback (Light / Dark) |
|---|---|---|---|
| `material.glass.*.background` | `#FCFCFC` / `#202025` (`backdrop-filter: none`) | `#FCFCFC` / `#202025` (`backdrop-filter: none`) | `#FFFFFF` / `#101011` (`backdrop-filter: none`) |
| `material.glass.*.border` / `border.glass` | `1px solid #DFE3E8` / `1px solid #32323C` (`#E5E7EB` / `#2E2E36`) | `1px solid #DFE3E8` / `1px solid #32323C` | `2px solid #111114` / `2px solid #F4F4F6` |
| `material.glass.*.innerHighlight` | Retained in `tokens.json` (unused by D4 opaque shadows) | `none` | `none` |
| `bg.scrim` | `#11111433` (20%) / `#00000085` (52%) | `#E1E6EA` / `#101011` (opaque sheet backdrop) | `#E1E6EA` / `#101011` (opaque sheet backdrop) |
| `focus.halo` | `#7151B833` (20%) / `#BCA5F240` (25%) | Kept or solid `2.5px` outline | Replaced by `3px solid #5E40A3` / `#D4C4FA` |

### 3.2 Paper-Local Surface & Status Token Updates (D2f / D4a)
- **Status light/dark danger update (D4a):** `color.semantic.light.status.danger` (`#B81414` on `#FDECEC`, `5.84:1`) and `color.semantic.dark.status.danger` (`#FF7B7B` on `#3B181A`, `6.29:1`) pair cleanly with the neutral chrome surfaces; primitive status tokens remain frozen.
- **Paper-local slide badges:** `paper.white.badgeBg` (`#F0EEF7`) + `paper.white.badgeText` (`#3D4DB7`, `6.21:1`) and `paper.dark.badgeBg` (`#2B2936`) + `paper.dark.badgeText` (`#94A6FA`, `6.17:1`) decouple printed PDF slide badges from Dark Mode chrome so a white PDF slide never inherits dark `#1D1C24` chrome tokens.
- **Paper-bound UI tokens (D2f R9, pinned in D4a):** Every paper (`white`, `ivory`, `lavenderMist` aliasing `color.primitive.neutral.100`/`400` and `color.semantic.light.{bg.selected,status.successBg}`; `dark`, `oled` aliasing `color.primitive.neutral.900`/`650` and `color.semantic.dark.{bg.selected,status.successBg}`) defines `badgeBg`, `badgeText`, `surfaceSubtle`, `borderControl`, `selectedBg`, and `successBg`, emitted as `--paper-*` so on-page controls stay frozen across chrome refreshes.

---

## 4. Typography & Dynamic Type

### 4.1 Font Stacks (100% Free & Open Licenses)
| Role | Font Stack | Primary Face & License | Notes |
|---|---|---|---|
| **UI Chrome** | `"Inter Variable", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` | **Inter** (`@fontsource-variable/inter` 5.3.1, **SIL OFL 1.1**, wght 100–900, `latin` + `latin-ext` normal & italic WOFF2) with system sans fallback | Self-hosted Inter Variable leads `--font-ui` across all platforms with zero added precache bytes (already bundled for `noteSans`). |
| **Wordmark** | `"Plus Jakarta Sans Variable", "Plus Jakarta Sans", "-apple-system", "Inter", "Segoe UI", sans-serif` | **Plus Jakarta Sans** (`@fontsource-variable/plus-jakarta-sans` 5.3.1, **SIL OFL 1.1**) | Used exclusively for the *"NotEnoughNotes"* lockup (600–700 weight, `-0.02em` tracking); *"Made by Kav1n"* uses `typography.scale.footnote` in UI face. |
| **Note: Sans** | `"Inter Variable", "Inter", "-apple-system", "Segoe UI", sans-serif` | **Inter** (**SIL OFL 1.1**) | Default typed-note face; enables `font-variant-numeric: tabular-nums` for tables/math alignment. |
| **Note: Serif** | `"Newsreader Variable", "Newsreader", Georgia, serif` | **Newsreader** (`@fontsource-variable/newsreader` 5.3.1, **SIL OFL 1.1**) | Editorial optical serif with crisp italics for academic notes and formulas. |
| **Note: Mono** | `"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Consolas, monospace` | **JetBrains Mono** (`@fontsource-variable/jetbrains-mono` 5.3.1, **SIL OFL 1.1**) | Code blocks, LaTeX source, and numeric columns. |
| **Note: Handwriting** | `"Patrick Hand", "Caveat Variable", "Segoe Print", cursive` | **Patrick Hand** (`@fontsource/patrick-hand` 5.3.1, **SIL OFL 1.1**) | Clean, upright printed handwriting that pairs naturally alongside Apple Pencil strokes. |

### 4.2 iPad Type Scale & Scaling Rules
Root `html` uses `font-size: 100%` (16 px default), with iPad UI body at **`1.0625rem` (17 pt)** matching Apple HIG. All scale steps use relative `rem` sizes and unitless line heights so iPadOS Dynamic Type and browser font-size settings scale proportionally:

| Token | Size (`rem` / pt) | Line Height | Weight | Tracking | Usage |
|---|---|---:|---:|---:|---|
| `display` | `2rem` (32 pt) | 1.18 | 700 | `-0.025em` | Library hero, Welcome Note title |
| `title1` | `1.5rem` (24 pt) | 1.25 | 600 | `-0.02em` | Note heading, sheet header |
| `title2` | `1.25rem` (20 pt) | 1.30 | 600 | `-0.015em` | Section heading, modal dialog title |
| `headline` | `1.0625rem` (17 pt) | 1.35 | 600 | `-0.01em` | Card title, emphasized list row |
| `body` | `1.0625rem` (17 pt) | 1.45 | 400 | `-0.005em` | Primary iPad body, settings, typed notes |
| `callout` | `0.9375rem` (15 pt) | 1.40 | 400 | `0em` | Popover items, toasts, subtitles |
| `subhead` | `0.875rem` (14 pt) | 1.35 | 500 | `0em` | Segmented controls, tag chips, labels |
| `footnote` | `0.8125rem` (13 pt) | 1.35 | 400 | `0.005em` | *"Made by Kav1n"*, timestamps, sync info |
| `caption` | `0.75rem` (12 pt) | 1.30 | 500 | `0.01em` | Keycaps, page counts, overlines (strict 12 pt floor) |

*Accessibility reflow:* Never fix `height` on text-bearing controls—use `min-height: 44px`. At text zoom ≥ 135% (iPadOS AX1–AX5), multi-column popovers and list metadata reflow cleanly into single-column scrollable stacks.

---

## 5. Spacing, Corner Radius, Elevation, z-Layers & Breakpoints

- **4 pt Grid (`space`):** `0`, `2px` (`0.5`), `4px` (`1`), `6px` (`1.5`), `8px` (`2`), `12px` (`3`), `16px` (`4`), `20px` (`5`), `24px` (`6`), `32px` (`8`), `40px` (`10`), `48px` (`12`), `64px` (`16`).
- **Crisp D4 Corner Radius Scale (`radius`):** `xs: 6px`, `sm: 6px`, `md: 8px`, `lg: 10px`, `xl: 10px`, `2xl: 10px`, `full: 9999px`.
  - Toolbar islands, selection bar, recolor palette, FormatBar, page drawer, popovers, sheets, and dialogs use `10px` (`radius.lg` / `radius.xl` / `radius.2xl`).
  - Icon buttons, standard buttons, inputs, option tiles, and active tool tiles use `8px` (`radius.md`).
  - Pills, chips, badges, dots, swatches, preset slots, Focus puck, and the page indicator stay `9999px` (`radius.full`).
  - **Concentric-rule exception (D4a ruling 5):** An `8px` active tool tile inside a `10px` toolbar island with `4px` padding deviates from strict concentric math (`10 − 4 = 6px`). This is an accepted, deliberate exception matching the approved `tldraw-ink-lavender` direction so tool tiles remain crisp `8px` squares across all surfaces.
- **Flatter Elevation (`shadow`):** Light shadows use neutral black alpha (`sm: 0 1px 1px rgba(0,0,0,0.04)`, `md: 0 2px 6px rgba(0,0,0,0.08)`, `lg: 0 8px 24px rgba(0,0,0,0.12)`, `glass: 0 1px 3px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.03)`, `edgeTop: 0 -8px 16px -8px rgba(0,0,0,0.16)` for upward sticky-footer cues). Dark shadows use `sm: 0 1px 2px rgba(0,0,0,0.30)`, `md: 0 4px 12px rgba(0,0,0,0.36)`, `lg: 0 12px 28px rgba(0,0,0,0.48)`, `glass: 0 2px 8px rgba(0,0,0,0.42)`, `edgeTop: 0 -8px 16px -8px rgba(0,0,0,0.48)`. `shadow.*.page` is unchanged.
- **Hit Targets & Safe Areas (`size`):** Every interactive control is **≥ 44×44 pt** (`size.touchMin`). Reserve top-left **72×44 pt** for iPadOS 26/27 window traffic lights, **≥ 24 pt** bottom padding above the Home indicator, and **≥ 20 pt** perimeter edge clearance (`size.edgeBand`, PRD `GEST-1`) on all four edges.
- **z-Index Stack:** `canvas (0)` → `canvasOverlay (10)` → `pageChrome (20)` → `sidebar (30)` → `toolbar (40)` → `popover (50)` → `sheet (60)` → `toast (70)` → `modal (80)` → `tutorial (90)`.
- **Width-Driven Breakpoints (`breakpoint`, from R3 §2):**
  - `compact` (`320px`–`506px`): single-column library, overlay sidebar drawer, 48 pt compact toolbar + overflow.
  - `medium` (`507px`–`743px`): half-window tile, collapsible overlay sidebar, core tools + 3 quick presets.
  - `regular` (`744px`–`1023px`): iPad mini / 11" portrait, full floating toolbar with presets, toggleable overlay sidebar drawer.
  - `expanded` (`1024px`–`1365px`): 11"–13" landscape, flush full-height pinned sidebar (`268px`, `1px` inline-end hairline divider), split-note layout.
  - `wide` (`1366px`+): 13" landscape / external monitor, flush pinned sidebar (`288px`) + inspector or dual notes.

---

## 6. Motion & Micro-Interactions

### 6.1 Spring Tokens (Apple WWDC23 Spring Model + CSS `linear()`)
| Token | Perceptual Duration | CSS Duration | Bounce | Damping Ratio (`ζ`) | CSS `linear()` Easing | Use For |
|---|---:|---:|---:|---:|---|---|
| `motion.spring.micro` | `140ms` | `175ms` | `0.00` | `1.00` | `linear(0, 0.0874, 0.2575, 0.433, 0.584, 0.7032, 0.7925, 0.8572, 0.9029, 0.9347, 0.9564, 0.9711, 0.9809, 0.9875, 0.9918, 0.9947, 1)` | Press scale (`0.95`), pointer hover pill, swatch lock, toast opacity |
| `motion.spring.snappy` | `240ms` | `348ms` | `0.22` | `0.78` | `linear(0, 0.12, 0.3535, 0.5848, 0.7668, 0.8904, 0.9642, 1.0021, 1.0172, 1.0198, 1.0168, 1.012, 1.0075, 1.0041, 1.0018, 1.0005, 1)` | Active tool pill slide, popover appear, toolbar dock snap, Pencil Pro radial bloom |
| `motion.spring.smooth` | `340ms` | `425ms` | `0.00` | `1.00` | `linear(0, 0.0874, 0.2575, 0.433, 0.584, 0.7032, 0.7925, 0.8572, 0.9029, 0.9347, 0.9564, 0.9711, 0.9809, 0.9875, 0.9918, 0.9947, 1)` | Sidebar reveal, sheet presentation, note transition, zoom-to-fit settle (zero overshoot) |

### 6.2 What Animates vs. What NEVER Animates
- **Animates:** Chrome state changes (tool selection indicator, dock snap, Focus Mode puck collapse, popover/sheet entrance, sidebar slide, Undo toast, shape-snap 150 ms flash confirmation).
- **NEVER Animates (Hard Zero-Latency Rule):**
  1. **Live ink strokes** — zero easing, fade-in, or frame delay while the Pencil or finger is on glass.
  2. **Canvas pan & pinch zoom while fingers are touching** — strict 1:1 direct manipulation; `smooth` spring runs only on release for overscroll bounce-back or fit-width snap.
  3. **Apple Pencil hover nib cursor** — tracks coordinates 1:1 without interpolation lag.
  4. **Eraser hit deletion** — immediate visual removal on intersection.
- **Reduced Motion (`prefers-reduced-motion: reduce`):** Replace all spring translations, scales, and radial blooms with `150ms ease-out` opacity cross-fades; replace gesture tutorial loops with static annotated frames.

---

## 7. Verified WCAG 2.2 Contrast Audit Output

Verbatim output of `python3 docs/design/tools/contrast.py` run against `docs/design/tokens.json`:

```text
### LIGHT THEME — SEMANTIC UI & GLASS
Check                                                FG        BG          Ratio    Req Status
----------------------------------------------------------------------------------------------
text.primary on bg.app                               #111114   #F9FAFB    18.04:1  4.5:1   PASS
text.primary on bg.surface                           #111114   #FCFCFC    18.37:1  4.5:1   PASS
text.primary on bg.surfaceElevated                   #111114   #FCFCFC    18.37:1  4.5:1   PASS
text.primary on bg.selected                          #111114   #EBE4FA    15.27:1  4.5:1   PASS
text.primary on bg.hover                             #111114   #EDF0F2    16.47:1  4.5:1   PASS
text.primary on bg.pressed                           #111114   #E1E6EA    15.00:1  4.5:1   PASS
text.primary on glass (worst-case PDF)               #111114   #FCFCFC    18.37:1  4.5:1   PASS
text.primary on reduced-transparency glass           #111114   #FCFCFC    18.37:1  4.5:1   PASS
text.primary on high-contrast glass                  #111114   #FFFFFF    18.85:1  7.0:1   PASS
high-contrast glass border on bg.app                 #111114   #F9FAFB    18.04:1  4.5:1   PASS
high-contrast glass border on bg.surface             #111114   #FCFCFC    18.37:1  4.5:1   PASS
high-contrast focus ring on high-contrast glass      #5E40A3   #FFFFFF     7.67:1  4.5:1   PASS
text.secondary on bg.app                             #4E545C   #F9FAFB     7.32:1  4.5:1   PASS
text.secondary on bg.surface                         #4E545C   #FCFCFC     7.45:1  4.5:1   PASS
text.secondary on bg.surfaceSubtle                   #4E545C   #EDF0F2     6.68:1  4.5:1   PASS
text.secondary on bg.pressed                         #4E545C   #E1E6EA     6.08:1  4.5:1   PASS
text.secondary on glass (worst-case PDF)             #4E545C   #FCFCFC     7.45:1  4.5:1   PASS
text.tertiary on bg.app                              #636A73   #F9FAFB     5.23:1  4.5:1   PASS
text.tertiary on bg.surface                          #636A73   #FCFCFC     5.33:1  4.5:1   PASS
text.tertiary on bg.surfaceSubtle                    #636A73   #EDF0F2     4.78:1  4.5:1   PASS
text.accent on bg.app                                #7151B8   #F9FAFB     5.63:1  4.5:1   PASS
text.accent on bg.surface                            #7151B8   #FCFCFC     5.73:1  4.5:1   PASS
text.accent on bg.surfaceSubtle                      #7151B8   #EDF0F2     5.14:1  4.5:1   PASS
text.accent on bg.selected                           #7151B8   #EBE4FA     4.76:1  4.5:1   PASS
text.accent on glass (worst-case PDF)                #7151B8   #FCFCFC     5.73:1  4.5:1   PASS
text.accentLarge on bg.app (>=18pt)                  #9373D1   #F9FAFB     3.58:1  3.0:1   PASS
text.accentLarge on bg.surface (>=18pt)              #9373D1   #FCFCFC     3.65:1  3.0:1   PASS
text.onAccent on accent.solid                        #FFFFFF   #7151B8     5.88:1  4.5:1   PASS
text.onAccent on accent.solidHover                   #FFFFFF   #5E40A3     7.67:1  4.5:1   PASS
icon.primary on bg.app                               #232529   #F9FAFB    14.69:1  3.0:1   PASS
icon.primary on bg.hover                             #232529   #EDF0F2    13.41:1  3.0:1   PASS
icon.primary on bg.pressed                           #232529   #E1E6EA    12.21:1  3.0:1   PASS
icon.primary on glass (worst-case PDF)               #232529   #FCFCFC    14.96:1  3.0:1   PASS
icon.accent on bg.app                                #9373D1   #F9FAFB     3.58:1  3.0:1   PASS
icon.accent on bg.surface                            #9373D1   #FCFCFC     3.65:1  3.0:1   PASS
icon.accentActive on bg.selected                     #7151B8   #EBE4FA     4.76:1  3.0:1   PASS
icon.onAccent on accent.solid                        #FFFFFF   #7151B8     5.88:1  3.0:1   PASS
icon.onAccent on accent.solidHover                   #FFFFFF   #5E40A3     7.67:1  3.0:1   PASS
accent.solid on bg.surface (solid tile)              #7151B8   #FCFCFC     5.73:1  3.0:1   PASS
accent.solid on bg.app (solid tile)                  #7151B8   #F9FAFB     5.63:1  3.0:1   PASS
accent.solid on reduced-transparency glass           #7151B8   #FCFCFC     5.73:1  3.0:1   PASS
accent.solid on high-contrast glass                  #7151B8   #FFFFFF     5.88:1  3.0:1   PASS
border.control on bg.app                             #848A93   #F9FAFB     3.33:1  3.0:1   PASS
border.control on bg.surface                         #848A93   #FCFCFC     3.39:1  3.0:1   PASS
border.control on bg.surfaceSubtle                   #848A93   #EDF0F2     3.04:1  3.0:1   PASS
border.accent on bg.app                              #9373D1   #F9FAFB     3.58:1  3.0:1   PASS
focus.ring on bg.app                                 #7151B8   #F9FAFB     5.63:1  3.0:1   PASS
focus.ring on bg.surface                             #7151B8   #FCFCFC     5.73:1  3.0:1   PASS
focus.ring on glass (worst-case PDF)                 #7151B8   #FCFCFC     5.73:1  3.0:1   PASS
status.success on bg.app                             #15734E   #F9FAFB     5.59:1  4.5:1   PASS
status.success on bg.surface                         #15734E   #FCFCFC     5.69:1  4.5:1   PASS
status.success on bg.surfaceSubtle                   #15734E   #EDF0F2     5.10:1  4.5:1   PASS
status.success on bg.surfaceElevated                 #15734E   #FCFCFC     5.69:1  4.5:1   PASS
status.success on reduced-transparency glass         #15734E   #FCFCFC     5.69:1  4.5:1   PASS
status.success on status.successBg                   #15734E   #E6F6EF     5.23:1  4.5:1   PASS
text.primary on status.successBg                     #111114   #E6F6EF    16.87:1  4.5:1   PASS
status.warning on bg.app                             #844D00   #F9FAFB     6.60:1  4.5:1   PASS
status.warning on bg.surface                         #844D00   #FCFCFC     6.73:1  4.5:1   PASS
status.warning on bg.surfaceSubtle                   #844D00   #EDF0F2     6.03:1  4.5:1   PASS
status.warning on bg.surfaceElevated                 #844D00   #FCFCFC     6.73:1  4.5:1   PASS
status.warning on reduced-transparency glass         #844D00   #FCFCFC     6.73:1  4.5:1   PASS
status.warning on status.warningBg                   #844D00   #FDF2E0     6.23:1  4.5:1   PASS
text.primary on status.warningBg                     #111114   #FDF2E0    17.01:1  4.5:1   PASS
status.danger on bg.app                              #B81414   #F9FAFB     6.38:1  4.5:1   PASS
status.danger on bg.surface                          #B81414   #FCFCFC     6.50:1  4.5:1   PASS
status.danger on bg.surfaceSubtle                    #B81414   #EDF0F2     5.83:1  4.5:1   PASS
status.danger on bg.surfaceElevated                  #B81414   #FCFCFC     6.50:1  4.5:1   PASS
status.danger on reduced-transparency glass          #B81414   #FCFCFC     6.50:1  4.5:1   PASS
status.danger on status.dangerBg                     #B81414   #FDECEC     5.84:1  4.5:1   PASS
text.primary on status.dangerBg                      #111114   #FDECEC    16.50:1  4.5:1   PASS
status.info on bg.app                                #2558A8   #F9FAFB     6.61:1  4.5:1   PASS
status.info on bg.surface                            #2558A8   #FCFCFC     6.73:1  4.5:1   PASS
status.info on bg.surfaceSubtle                      #2558A8   #EDF0F2     6.04:1  4.5:1   PASS
status.info on bg.surfaceElevated                    #2558A8   #FCFCFC     6.73:1  4.5:1   PASS
status.info on reduced-transparency glass            #2558A8   #FCFCFC     6.73:1  4.5:1   PASS
status.info on status.infoBg                         #2558A8   #E9F0FC     6.03:1  4.5:1   PASS
text.primary on status.infoBg                        #111114   #E9F0FC    16.46:1  4.5:1   PASS
text.onAccent on status.danger (solid CTA)           #FFFFFF   #B81414     6.67:1  4.5:1   PASS
status.recording icon on bg.surface                  #CC233B   #FCFCFC     5.29:1  3.0:1   PASS
status.recording icon on glass (worst-case PDF)      #CC233B   #FCFCFC     5.29:1  3.0:1   PASS

### DARK THEME — SEMANTIC UI & GLASS
Check                                                FG        BG          Ratio    Req Status
----------------------------------------------------------------------------------------------
text.primary on bg.app                               #F4F4F6   #101011    17.31:1  4.5:1   PASS
text.primary on bg.surface                           #F4F4F6   #202025    14.77:1  4.5:1   PASS
text.primary on bg.surfaceElevated                   #F4F4F6   #202025    14.77:1  4.5:1   PASS
text.primary on bg.selected                          #F4F4F6   #2E234A    13.14:1  4.5:1   PASS
text.primary on bg.hover                             #F4F4F6   #2C2C35    12.59:1  4.5:1   PASS
text.primary on bg.pressed                           #F4F4F6   #363642    10.84:1  4.5:1   PASS
text.primary on glass (worst-case PDF)               #F4F4F6   #202025    14.77:1  4.5:1   PASS
text.primary on reduced-transparency glass           #F4F4F6   #202025    14.77:1  4.5:1   PASS
text.primary on high-contrast glass                  #F4F4F6   #101011    17.31:1  7.0:1   PASS
high-contrast glass border on bg.app                 #F4F4F6   #101011    17.31:1  4.5:1   PASS
high-contrast glass border on bg.surface             #F4F4F6   #202025    14.77:1  4.5:1   PASS
high-contrast focus ring on high-contrast glass      #D4C4FA   #101011    11.84:1  4.5:1   PASS
text.secondary on bg.app                             #B8BBC4   #101011     9.91:1  4.5:1   PASS
text.secondary on bg.surface                         #B8BBC4   #202025     8.45:1  4.5:1   PASS
text.secondary on bg.surfaceSubtle                   #B8BBC4   #2A2A32     7.42:1  4.5:1   PASS
text.secondary on bg.pressed                         #B8BBC4   #363642     6.21:1  4.5:1   PASS
text.secondary on glass (worst-case PDF)             #B8BBC4   #202025     8.45:1  4.5:1   PASS
text.tertiary on bg.app                              #9498A3   #101011     6.59:1  4.5:1   PASS
text.tertiary on bg.surface                          #9498A3   #202025     5.62:1  4.5:1   PASS
text.tertiary on bg.surfaceSubtle                    #9498A3   #2A2A32     4.93:1  4.5:1   PASS
text.accent on bg.app                                #BCA5F2   #101011     8.88:1  4.5:1   PASS
text.accent on bg.surface                            #BCA5F2   #202025     7.57:1  4.5:1   PASS
text.accent on bg.surfaceSubtle                      #BCA5F2   #2A2A32     6.64:1  4.5:1   PASS
text.accent on bg.selected                           #BCA5F2   #2E234A     6.73:1  4.5:1   PASS
text.accent on glass (worst-case PDF)                #BCA5F2   #202025     7.57:1  4.5:1   PASS
text.accentLarge on bg.app (>=18pt)                  #BCA5F2   #101011     8.88:1  3.0:1   PASS
text.accentLarge on bg.surface (>=18pt)              #BCA5F2   #202025     7.57:1  3.0:1   PASS
text.onAccent on accent.solid                        #101011   #BCA5F2     8.88:1  4.5:1   PASS
text.onAccent on accent.solidHover                   #101011   #CEBCFA    11.05:1  4.5:1   PASS
icon.primary on bg.app                               #ECEEF2   #101011    16.37:1  3.0:1   PASS
icon.primary on bg.hover                             #ECEEF2   #2C2C35    11.90:1  3.0:1   PASS
icon.primary on bg.pressed                           #ECEEF2   #363642    10.25:1  3.0:1   PASS
icon.primary on glass (worst-case PDF)               #ECEEF2   #202025    13.96:1  3.0:1   PASS
icon.accent on bg.app                                #BCA5F2   #101011     8.88:1  3.0:1   PASS
icon.accent on bg.surface                            #BCA5F2   #202025     7.57:1  3.0:1   PASS
icon.accentActive on bg.selected                     #D4C4FA   #2E234A     8.98:1  3.0:1   PASS
icon.onAccent on accent.solid                        #101011   #BCA5F2     8.88:1  3.0:1   PASS
icon.onAccent on accent.solidHover                   #101011   #CEBCFA    11.05:1  3.0:1   PASS
accent.solid on bg.surface (solid tile)              #BCA5F2   #202025     7.57:1  3.0:1   PASS
accent.solid on bg.app (solid tile)                  #BCA5F2   #101011     8.88:1  3.0:1   PASS
accent.solid on reduced-transparency glass           #BCA5F2   #202025     7.57:1  3.0:1   PASS
accent.solid on high-contrast glass                  #BCA5F2   #101011     8.88:1  3.0:1   PASS
border.control on bg.app                             #747885   #101011     4.32:1  3.0:1   PASS
border.control on bg.surface                         #747885   #202025     3.68:1  3.0:1   PASS
border.control on bg.surfaceSubtle                   #747885   #2A2A32     3.23:1  3.0:1   PASS
border.accent on bg.app                              #BCA5F2   #101011     8.88:1  3.0:1   PASS
focus.ring on bg.app                                 #BCA5F2   #101011     8.88:1  3.0:1   PASS
focus.ring on bg.surface                             #BCA5F2   #202025     7.57:1  3.0:1   PASS
focus.ring on glass (worst-case PDF)                 #BCA5F2   #202025     7.57:1  3.0:1   PASS
status.success on bg.app                             #54D6A0   #101011    10.42:1  4.5:1   PASS
status.success on bg.surface                         #54D6A0   #202025     8.88:1  4.5:1   PASS
status.success on bg.surfaceSubtle                   #54D6A0   #2A2A32     7.80:1  4.5:1   PASS
status.success on bg.surfaceElevated                 #54D6A0   #202025     8.88:1  4.5:1   PASS
status.success on reduced-transparency glass         #54D6A0   #202025     8.88:1  4.5:1   PASS
status.success on status.successBg                   #54D6A0   #173329     7.46:1  4.5:1   PASS
text.primary on status.successBg                     #F4F4F6   #173329    12.40:1  4.5:1   PASS
status.warning on bg.app                             #F5BD58   #101011    11.14:1  4.5:1   PASS
status.warning on bg.surface                         #F5BD58   #202025     9.50:1  4.5:1   PASS
status.warning on bg.surfaceSubtle                   #F5BD58   #2A2A32     8.34:1  4.5:1   PASS
status.warning on bg.surfaceElevated                 #F5BD58   #202025     9.50:1  4.5:1   PASS
status.warning on reduced-transparency glass         #F5BD58   #202025     9.50:1  4.5:1   PASS
status.warning on status.warningBg                   #F5BD58   #362814     8.37:1  4.5:1   PASS
text.primary on status.warningBg                     #F4F4F6   #362814    13.00:1  4.5:1   PASS
status.danger on bg.app                              #FF7B7B   #101011     7.58:1  4.5:1   PASS
status.danger on bg.surface                          #FF7B7B   #202025     6.47:1  4.5:1   PASS
status.danger on bg.surfaceSubtle                    #FF7B7B   #2A2A32     5.67:1  4.5:1   PASS
status.danger on bg.surfaceElevated                  #FF7B7B   #202025     6.47:1  4.5:1   PASS
status.danger on reduced-transparency glass          #FF7B7B   #202025     6.47:1  4.5:1   PASS
status.danger on status.dangerBg                     #FF7B7B   #3B181A     6.29:1  4.5:1   PASS
text.primary on status.dangerBg                      #F4F4F6   #3B181A    14.36:1  4.5:1   PASS
status.info on bg.app                                #82B4FA   #101011     8.93:1  4.5:1   PASS
status.info on bg.surface                            #82B4FA   #202025     7.61:1  4.5:1   PASS
status.info on bg.surfaceSubtle                      #82B4FA   #2A2A32     6.68:1  4.5:1   PASS
status.info on bg.surfaceElevated                    #82B4FA   #202025     7.61:1  4.5:1   PASS
status.info on reduced-transparency glass            #82B4FA   #202025     7.61:1  4.5:1   PASS
status.info on status.infoBg                         #82B4FA   #1B2A42     6.77:1  4.5:1   PASS
text.primary on status.infoBg                        #F4F4F6   #1B2A42    13.13:1  4.5:1   PASS
text.onAccent on status.danger (solid CTA)           #101011   #FF7B7B     7.58:1  4.5:1   PASS
status.recording icon on bg.surface                  #FF6B7F   #202025     5.92:1  3.0:1   PASS
status.recording icon on glass (worst-case PDF)      #FF6B7F   #202025     5.92:1  3.0:1   PASS

### PAPER-LOCAL SLIDE BADGES (DECOUPLED FROM CHROME THEME)
Check                                                FG        BG          Ratio    Req Status
----------------------------------------------------------------------------------------------
paper.white.badgeText on paper.white.badgeBg         #3D4DB7   #F0EEF7     6.21:1  4.5:1   PASS
paper.dark.badgeText on paper.dark.badgeBg           #94A6FA   #2B2936     6.17:1  4.5:1   PASS

### CURATED PEN PALETTE (12 COLORS x 5 PAPERS)
Check                                                FG        BG          Ratio    Req Status
----------------------------------------------------------------------------------------------
pen.obsidian on paper.white (light)                  #191820   #FFFFFF    17.60:1  4.5:1   PASS
pen.obsidian on paper.ivory (light)                  #191820   #FAF6EE    16.33:1  4.5:1   PASS
pen.obsidian on paper.lavenderMist (light)           #191820   #F5F2FC    15.92:1  4.5:1   PASS
pen.obsidian on paper.dark (dark)                    #F4F2FA   #222129    14.37:1  4.5:1   PASS
pen.obsidian on paper.oled (dark)                    #F4F2FA   #000000    18.93:1  4.5:1   PASS
pen.graphite on paper.white (light)                  #544F66   #FFFFFF     7.81:1  4.5:1   PASS
pen.graphite on paper.ivory (light)                  #544F66   #FAF6EE     7.25:1  4.5:1   PASS
pen.graphite on paper.lavenderMist (light)           #544F66   #F5F2FC     7.07:1  4.5:1   PASS
pen.graphite on paper.dark (dark)                    #B8B2CC   #222129     7.80:1  4.5:1   PASS
pen.graphite on paper.oled (dark)                    #B8B2CC   #000000    10.28:1  4.5:1   PASS
pen.lavender on paper.white (light)                  #7151B8   #FFFFFF     5.88:1  4.5:1   PASS
pen.lavender on paper.ivory (light)                  #7151B8   #FAF6EE     5.46:1  4.5:1   PASS
pen.lavender on paper.lavenderMist (light)           #7151B8   #F5F2FC     5.32:1  4.5:1   PASS
pen.lavender on paper.dark (dark)                    #BCA5F2   #222129     7.44:1  4.5:1   PASS
pen.lavender on paper.oled (dark)                    #BCA5F2   #000000     9.80:1  4.5:1   PASS
pen.indigo on paper.white (light)                    #3D4DB7   #FFFFFF     7.13:1  4.5:1   PASS
pen.indigo on paper.ivory (light)                    #3D4DB7   #FAF6EE     6.62:1  4.5:1   PASS
pen.indigo on paper.lavenderMist (light)             #3D4DB7   #F5F2FC     6.45:1  4.5:1   PASS
pen.indigo on paper.dark (dark)                      #94A6FA   #222129     6.90:1  4.5:1   PASS
pen.indigo on paper.oled (dark)                      #94A6FA   #000000     9.09:1  4.5:1   PASS
pen.cobalt on paper.white (light)                    #1D5EC4   #FFFFFF     6.09:1  4.5:1   PASS
pen.cobalt on paper.ivory (light)                    #1D5EC4   #FAF6EE     5.65:1  4.5:1   PASS
pen.cobalt on paper.lavenderMist (light)             #1D5EC4   #F5F2FC     5.50:1  4.5:1   PASS
pen.cobalt on paper.dark (dark)                      #7BB4FF   #222129     7.45:1  4.5:1   PASS
pen.cobalt on paper.oled (dark)                      #7BB4FF   #000000     9.81:1  4.5:1   PASS
pen.teal on paper.white (light)                      #0E7278   #FFFFFF     5.68:1  4.5:1   PASS
pen.teal on paper.ivory (light)                      #0E7278   #FAF6EE     5.27:1  4.5:1   PASS
pen.teal on paper.lavenderMist (light)               #0E7278   #F5F2FC     5.14:1  4.5:1   PASS
pen.teal on paper.dark (dark)                        #5AD4DC   #222129     9.02:1  4.5:1   PASS
pen.teal on paper.oled (dark)                        #5AD4DC   #000000    11.89:1  4.5:1   PASS
pen.forest on paper.white (light)                    #1B7547   #FFFFFF     5.70:1  4.5:1   PASS
pen.forest on paper.ivory (light)                    #1B7547   #FAF6EE     5.29:1  4.5:1   PASS
pen.forest on paper.lavenderMist (light)             #1B7547   #F5F2FC     5.16:1  4.5:1   PASS
pen.forest on paper.dark (dark)                      #64D99B   #222129     9.06:1  4.5:1   PASS
pen.forest on paper.oled (dark)                      #64D99B   #000000    11.94:1  4.5:1   PASS
pen.ochre on paper.white (light)                     #8D5900   #FFFFFF     5.90:1  4.5:1   PASS
pen.ochre on paper.ivory (light)                     #8D5900   #FAF6EE     5.47:1  4.5:1   PASS
pen.ochre on paper.lavenderMist (light)              #8D5900   #F5F2FC     5.33:1  4.5:1   PASS
pen.ochre on paper.dark (dark)                       #F5BE58   #222129     9.40:1  4.5:1   PASS
pen.ochre on paper.oled (dark)                       #F5BE58   #000000    12.39:1  4.5:1   PASS
pen.sienna on paper.white (light)                    #B54516   #FFFFFF     5.49:1  4.5:1   PASS
pen.sienna on paper.ivory (light)                    #B54516   #FAF6EE     5.09:1  4.5:1   PASS
pen.sienna on paper.lavenderMist (light)             #B54516   #F5F2FC     4.96:1  4.5:1   PASS
pen.sienna on paper.dark (dark)                      #FA9368   #222129     7.16:1  4.5:1   PASS
pen.sienna on paper.oled (dark)                      #FA9368   #000000     9.44:1  4.5:1   PASS
pen.crimson on paper.white (light)                   #BD2B45   #FFFFFF     5.84:1  4.5:1   PASS
pen.crimson on paper.ivory (light)                   #BD2B45   #FAF6EE     5.42:1  4.5:1   PASS
pen.crimson on paper.lavenderMist (light)            #BD2B45   #F5F2FC     5.28:1  4.5:1   PASS
pen.crimson on paper.dark (dark)                     #FA7A90   #222129     6.26:1  4.5:1   PASS
pen.crimson on paper.oled (dark)                     #FA7A90   #000000     8.25:1  4.5:1   PASS
pen.plum on paper.white (light)                      #962B78   #FFFFFF     7.21:1  4.5:1   PASS
pen.plum on paper.ivory (light)                      #962B78   #FAF6EE     6.69:1  4.5:1   PASS
pen.plum on paper.lavenderMist (light)               #962B78   #F5F2FC     6.52:1  4.5:1   PASS
pen.plum on paper.dark (dark)                        #EC8DCF   #222129     7.04:1  4.5:1   PASS
pen.plum on paper.oled (dark)                        #EC8DCF   #000000     9.28:1  4.5:1   PASS
pen.espresso on paper.white (light)                  #6A4632   #FFFFFF     8.28:1  4.5:1   PASS
pen.espresso on paper.ivory (light)                  #6A4632   #FAF6EE     7.69:1  4.5:1   PASS
pen.espresso on paper.lavenderMist (light)           #6A4632   #F5F2FC     7.49:1  4.5:1   PASS
pen.espresso on paper.dark (dark)                    #D5A88F   #222129     7.46:1  4.5:1   PASS
pen.espresso on paper.oled (dark)                    #D5A88F   #000000     9.83:1  4.5:1   PASS

### OKABE-ITO COLORBLIND-SAFE PEN PALETTE (8 COLORS x 5 PAPERS)
Check                                                FG        BG          Ratio    Req Status
----------------------------------------------------------------------------------------------
okabeIto.black on paper.white                        #14131A   #FFFFFF    18.46:1  4.5:1   PASS
okabeIto.black on paper.ivory                        #14131A   #FAF6EE    17.12:1  4.5:1   PASS
okabeIto.black on paper.lavenderMist                 #14131A   #F5F2FC    16.69:1  4.5:1   PASS
okabeIto.black on paper.dark                         #F4F2FA   #222129    14.37:1  4.5:1   PASS
okabeIto.black on paper.oled                         #F4F2FA   #000000    18.93:1  4.5:1   PASS
okabeIto.orange on paper.white                       #9A5B00   #FFFFFF     5.43:1  4.5:1   PASS
okabeIto.orange on paper.ivory                       #9A5B00   #FAF6EE     5.03:1  4.5:1   PASS
okabeIto.orange on paper.lavenderMist                #9A5B00   #F5F2FC     4.91:1  4.5:1   PASS
okabeIto.orange on paper.dark                        #F2AE30   #222129     8.25:1  4.5:1   PASS
okabeIto.orange on paper.oled                        #F2AE30   #000000    10.87:1  4.5:1   PASS
okabeIto.skyBlue on paper.white                      #1B6B9B   #FFFFFF     5.80:1  4.5:1   PASS
okabeIto.skyBlue on paper.ivory                      #1B6B9B   #FAF6EE     5.38:1  4.5:1   PASS
okabeIto.skyBlue on paper.lavenderMist               #1B6B9B   #F5F2FC     5.24:1  4.5:1   PASS
okabeIto.skyBlue on paper.dark                       #6EC4F5   #222129     8.26:1  4.5:1   PASS
okabeIto.skyBlue on paper.oled                       #6EC4F5   #000000    10.88:1  4.5:1   PASS
okabeIto.bluishGreen on paper.white                  #007857   #FFFFFF     5.49:1  4.5:1   PASS
okabeIto.bluishGreen on paper.ivory                  #007857   #FAF6EE     5.09:1  4.5:1   PASS
okabeIto.bluishGreen on paper.lavenderMist           #007857   #F5F2FC     4.97:1  4.5:1   PASS
okabeIto.bluishGreen on paper.dark                   #38CCA0   #222129     7.83:1  4.5:1   PASS
okabeIto.bluishGreen on paper.oled                   #38CCA0   #000000    10.31:1  4.5:1   PASS
okabeIto.yellow on paper.white                       #7D6F00   #FFFFFF     5.07:1  4.5:1   PASS
okabeIto.yellow on paper.ivory                       #7D6F00   #FAF6EE     4.70:1  4.5:1   PASS
okabeIto.yellow on paper.lavenderMist                #7D6F00   #F5F2FC     4.58:1  4.5:1   PASS
okabeIto.yellow on paper.dark                        #F0E442   #222129    12.05:1  4.5:1   PASS
okabeIto.yellow on paper.oled                        #F0E442   #000000    15.88:1  4.5:1   PASS
okabeIto.blue on paper.white                         #00649E   #FFFFFF     6.33:1  4.5:1   PASS
okabeIto.blue on paper.ivory                         #00649E   #FAF6EE     5.87:1  4.5:1   PASS
okabeIto.blue on paper.lavenderMist                  #00649E   #F5F2FC     5.73:1  4.5:1   PASS
okabeIto.blue on paper.dark                          #62B3EB   #222129     6.96:1  4.5:1   PASS
okabeIto.blue on paper.oled                          #62B3EB   #000000     9.17:1  4.5:1   PASS
okabeIto.vermilion on paper.white                    #B84900   #FFFFFF     5.26:1  4.5:1   PASS
okabeIto.vermilion on paper.ivory                    #B84900   #FAF6EE     4.88:1  4.5:1   PASS
okabeIto.vermilion on paper.lavenderMist             #B84900   #F5F2FC     4.76:1  4.5:1   PASS
okabeIto.vermilion on paper.dark                     #F58642   #222129     6.35:1  4.5:1   PASS
okabeIto.vermilion on paper.oled                     #F58642   #000000     8.37:1  4.5:1   PASS
okabeIto.reddishPurple on paper.white                #994C78   #FFFFFF     5.74:1  4.5:1   PASS
okabeIto.reddishPurple on paper.ivory                #994C78   #FAF6EE     5.32:1  4.5:1   PASS
okabeIto.reddishPurple on paper.lavenderMist         #994C78   #F5F2FC     5.19:1  4.5:1   PASS
okabeIto.reddishPurple on paper.dark                 #E395C2   #222129     7.09:1  4.5:1   PASS
okabeIto.reddishPurple on paper.oled                 #E395C2   #000000     9.34:1  4.5:1   PASS

### HIGHLIGHTERS UNDER PRIMARY INK (6 COLORS x 5 PAPERS)
Check                                                FG        BG          Ratio    Req Status
----------------------------------------------------------------------------------------------
obsidian over hl.yellow on paper.white               #191820   #FEF4BF    15.85:1  4.5:1   PASS
obsidian over hl.yellow on paper.ivory               #191820   #F9EBB2    14.72:1  4.5:1   PASS
obsidian over hl.yellow on paper.lavenderMist        #191820   #F4E8BD    14.36:1  4.5:1   PASS
obsidian over hl.yellow on paper.dark                #F4F2FA   #6B5D35     5.84:1  4.5:1   PASS
obsidian over hl.yellow on paper.oled                #F4F2FA   #54450E     8.47:1  4.5:1   PASS
obsidian over hl.lavender on paper.white             #191820   #E6DCFB    13.41:1  4.5:1   PASS
obsidian over hl.lavender on paper.ivory             #191820   #E2D4EA    12.44:1  4.5:1   PASS
obsidian over hl.lavender on paper.lavenderMist      #191820   #DDD1F8    12.20:1  4.5:1   PASS
obsidian over hl.lavender on paper.dark              #F4F2FA   #564A74     7.20:1  4.5:1   PASS
obsidian over hl.lavender on paper.oled              #F4F2FA   #3C2F59    10.86:1  4.5:1   PASS
obsidian over hl.mint on paper.white                 #191820   #CFF5E5    14.96:1  4.5:1   PASS
obsidian over hl.mint on paper.ivory                 #191820   #CBECD5    13.83:1  4.5:1   PASS
obsidian over hl.mint on paper.lavenderMist          #191820   #C7E8E2    13.47:1  4.5:1   PASS
obsidian over hl.mint on paper.dark                  #F4F2FA   #355E53     6.58:1  4.5:1   PASS
obsidian over hl.mint on paper.oled                  #F4F2FA   #154632     9.69:1  4.5:1   PASS
obsidian over hl.sky on paper.white                  #191820   #D0EBFD    14.24:1  4.5:1   PASS
obsidian over hl.sky on paper.ivory                  #191820   #CCE3EC    13.22:1  4.5:1   PASS
obsidian over hl.sky on paper.lavenderMist           #191820   #C8DFFA    12.90:1  4.5:1   PASS
obsidian over hl.sky on paper.dark                   #F4F2FA   #375573     6.99:1  4.5:1   PASS
obsidian over hl.sky on paper.oled                   #F4F2FA   #183C58    10.37:1  4.5:1   PASS
obsidian over hl.peach on paper.white                #191820   #FDE1CE    14.12:1  4.5:1   PASS
obsidian over hl.peach on paper.ivory                #191820   #F8D9C0    13.14:1  4.5:1   PASS
obsidian over hl.peach on paper.lavenderMist         #191820   #F3D6CC    12.83:1  4.5:1   PASS
obsidian over hl.peach on paper.dark                 #F4F2FA   #6C4B40     6.96:1  4.5:1   PASS
obsidian over hl.peach on paper.oled                 #F4F2FA   #56301B    10.32:1  4.5:1   PASS
obsidian over hl.rose on paper.white                 #191820   #FCDBE7    13.77:1  4.5:1   PASS
obsidian over hl.rose on paper.ivory                 #191820   #F7D3D7    12.79:1  4.5:1   PASS
obsidian over hl.rose on paper.lavenderMist          #191820   #F2CFE4    12.42:1  4.5:1   PASS
obsidian over hl.rose on paper.dark                  #F4F2FA   #694156     7.60:1  4.5:1   PASS
obsidian over hl.rose on paper.oled                  #F4F2FA   #522536    11.29:1  4.5:1   PASS

### OKLCH CUSTOM ADAPTIVE-INK RULE (14 CUSTOM COLORS ON DARK PAPERS)
Check                                                FG        BG          Ratio    Req Status
----------------------------------------------------------------------------------------------
custom pure-black (#000000) on paper.dark            #F2F2F2   #222129    14.24:1  4.5:1   PASS
custom pure-black (#000000) on paper.oled            #F2F2F2   #000000    18.76:1  4.5:1   PASS
custom charcoal (#3B3748) on paper.dark              #D7D5E0   #222129    10.99:1  4.5:1   PASS
custom charcoal (#3B3748) on paper.oled              #D7D5E0   #000000    14.48:1  4.5:1   PASS
custom mid-gray (#6E6A7D) on paper.dark              #B6B4BF   #222129     7.79:1  4.5:1   PASS
custom mid-gray (#6E6A7D) on paper.oled              #B6B4BF   #000000    10.27:1  4.5:1   PASS
custom light-gray (#A8A3B8) on paper.dark            #96949E   #222129     5.33:1  4.5:1   PASS
custom light-gray (#A8A3B8) on paper.oled            #96949E   #000000     7.03:1  4.5:1   PASS
custom brand-lavender-500 (#9373D1) on paper.dark    #B99EF5   #222129     7.04:1  4.5:1   PASS
custom brand-lavender-500 (#9373D1) on paper.oled    #B99EF5   #000000     9.27:1  4.5:1   PASS
custom navy (#1E3A8A) on paper.dark                  #9DBCFF   #222129     8.40:1  4.5:1   PASS
custom navy (#1E3A8A) on paper.oled                  #9DBCFF   #000000    11.07:1  4.5:1   PASS
custom royal-blue (#2563EB) on paper.dark            #8CB3FF   #222129     7.60:1  4.5:1   PASS
custom royal-blue (#2563EB) on paper.oled            #8CB3FF   #000000    10.01:1  4.5:1   PASS
custom emerald (#059669) on paper.dark               #64C89D   #222129     7.81:1  4.5:1   PASS
custom emerald (#059669) on paper.oled               #64C89D   #000000    10.29:1  4.5:1   PASS
custom teal (#0D9488) on paper.dark                  #64C5B8   #222129     7.76:1  4.5:1   PASS
custom teal (#0D9488) on paper.oled                  #64C5B8   #000000    10.22:1  4.5:1   PASS
custom amber (#B45309) on paper.dark                 #F69965   #222129     7.33:1  4.5:1   PASS
custom amber (#B45309) on paper.oled                 #F69965   #000000     9.66:1  4.5:1   PASS
custom bright-yellow (#EAB308) on paper.dark         #E6B438   #222129     8.31:1  4.5:1   PASS
custom bright-yellow (#EAB308) on paper.oled         #E6B438   #000000    10.95:1  4.5:1   PASS
custom crimson (#BE123C) on paper.dark               #FF9097   #222129     7.35:1  4.5:1   PASS
custom crimson (#BE123C) on paper.oled               #FF9097   #000000     9.69:1  4.5:1   PASS
custom hot-pink (#DB2777) on paper.dark              #FF84AC   #222129     6.94:1  4.5:1   PASS
custom hot-pink (#DB2777) on paper.oled              #FF84AC   #000000     9.15:1  4.5:1   PASS
custom chocolate (#6D432E) on paper.dark             #DCAF9A   #222129     8.08:1  4.5:1   PASS
custom chocolate (#6D432E) on paper.oled             #DCAF9A   #000000    10.64:1  4.5:1   PASS

==============================================================================================
SUMMARY: 320/320 checks PASSED, 0 FAILED
==============================================================================================
```
