# R3 — iPad UX Conventions, Gestures, and Apple Pencil Interaction Design

*Date: 2026-12-06 · Target platforms: iPadOS 27.2 (Nov 2026), iPadOS 26.7.x (legacy)*

## Executive summary

- **Liquid Glass with brand restraint:** iPadOS 26/27 floats navigation chrome on a translucent **Liquid Glass** layer over edge-to-edge content and adds a Clear-to-Tinted contrast slider in iPadOS 27. Borrow floating capsule toolbars and inset sidebars while preserving our lavender accent (`#9373D1` / `#BCA5F2`) on `#F8F7FC` and `#222129`/`#191820`.
- **Width-driven responsive layout:** iPadOS 26 replaced Split View/Slide Over with freeform resizable windows, edge-flick tiling, a system Menu Bar, and optional Stage Manager workspaces. Design continuously from **320 pt** to **1366+ pt**, reserving top-left **72×44 pt** for window controls.
- **Honor Apple Pencil preferences & hardware tiers:** Double-tap exists on Pencil 2/Pro; squeeze, barrel roll, and haptics are Pencil Pro-only; USB-C Pencil lacks pressure sensitivity (needs velocity-width fallback). Always respect `UIPencilInteraction.preferredTapAction` and `preferredSqueezeAction`.
- **Zero-collision gesture model:** iPadOS 3-finger text gestures (swipe undo, pinch copy/paste, tap shortcut bar) fire only in active text responders. Isolate ink canvases (`editingInteractionConfiguration = .none`; blur text inputs on ink start) so **2-finger tap Undo** and **3-finger tap Redo** never clash.
- **Space-maximizing chrome:** Use one slim floating dockable pill toolbar + Favorites presets + Focus Mode (4-finger tap / one-tap puck) + Pencil Pro squeeze radial menu.
- **Learn-by-doing onboarding:** Skip upfront carousels (NN/g evidence); launch into a skippable interactive *"Welcome Note"* practice page, just-in-time hints, and a searchable cheat sheet + gesture customizer.
- **WCAG contrast gap:** `#9373D1` **fails AA normal text (4.5:1)** on `#F8F7FC` (3.51:1), `#FFFFFF` (3.74:1), and `#222129` (4.26:1), passing only for large text/UI (≥ 3.0:1). `#BCA5F2` fails on light surfaces (2.01–2.14:1) but passes **AAA** on dark (7.44–8.22:1). Light mode requires a deeper token (`#7151B8`, 5.52–5.88:1).
- **No iPad Taptic Engine:** Haptics exist only on Apple Pencil Pro (`UICanvasFeedbackGenerator`) and Magic Keyboard trackpads; visual micro-springs must carry confirmation for everyone.

---

## 1. iPadOS 26/27 Design Language (Liquid Glass)

Introduced in iPadOS 26 (WWDC 2025) and refined in iPadOS 27 (WWDC 2026), **Liquid Glass** places system controls on a floating translucent layer above edge-to-edge content ([Apple HIG — Materials](https://developer.apple.com/design/human-interface-guidelines/materials); [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/)).

- **Materials & iPadOS 27 translucency slider:** Liquid Glass blends blur, specular highlights, and subtle refraction so canvas color gently tints floating chrome. Because iPadOS 27 (verified Dec 2026) adds a system Clear-to-Tinted readability slider, custom web/hybrid chrome must honor `prefers-reduced-transparency` and provide a "Tinted Chrome" toggle.
- **Toolbars & navigation bars:** Flat opaque bars are replaced by floating capsule clusters grouping related controls (with primary actions like *Done* separated) plus soft-fade scroll-edge transitions.
- **Sidebars & tab bars:** Sidebars float as inset rounded panes with `backgroundExtensionEffect()` letting canvas surfaces extend beneath them; compact floating tab bars fluidly morph into sidebars in regular widths.
- **Menus, sheets & popovers:** Concentric corner radii, lightweight shadows, and spring morphing anchored to the triggering button.

| Element | Borrow from Liquid Glass | Keep Distinctively NotEnoughNotes |
|---|---|---|
| **Hierarchy** | Edge-to-edge paper canvas underneath; floating capsule toolbars and inset library sidebar on top. | Paper-first contrast (`#F8F7FC`/`#FFFFFF` light; `#191820`/`#222129` dark) dedicating > 90% of pixels to notes. |
| **Material** | Frosted translucency (`backdrop-filter: blur(20px) saturate(160%)`), 0.5–1 px specular hairline, soft elevation shadow. | Subtle lavender-tinted glass wash (`#9373D1`/`#BCA5F2` low-alpha) rather than generic system gray/blue. |
| **Controls** | Capsule clusters separating Writing Tools, Undo/Redo, and Document actions; auto opaque fallback for Reduce Transparency. | Crisp minimalist custom tool glyphs (`docs/design/reference/visual-direction.png`) with AA-compliant active states. |

---

## 2. iPad HIG Essentials

### Freeform Windowing, Multitasking & Adaptive Breakpoints
iPadOS 26 retired legacy Split View and Slide Over in favor of **freeform resizable windows**, macOS-style top-left traffic-light controls, edge-flick tiling (halves, thirds, quarters), Exposé, and a swipe-down **Menu Bar**, with **Stage Manager** kept as an optional workspace-grouping layer ([Apple HIG — Layout](https://developer.apple.com/design/human-interface-guidelines/layout); [Apple iPad Multitasking](https://support.apple.com/en-us/102576)). Layouts must respond continuously to window width, never device orientation:

| Window Context | Width (pt) | Size Class | Recommended NotEnoughNotes Layout |
|---|---|---|---|
| Narrow tile / legacy Slide Over / 1/3 Split | **320–438** | `.compact` | Single-column; library drawer overlay; compact toolbar (active tool, undo/redo, overflow); presets in popover. |
| Half-window tile (11" / 13" iPad) | **507–678** | `.compact`–`.regular` | Full-width canvas; collapsible overlay sidebar; core tools + 3 quick presets in one row. |
| iPad mini / 11" portrait | **744–834** | `.regular` | Full floating toolbar with presets; toggleable overlay sidebar so page width stays uncluttered. |
| 11"–13" landscape / external display | **1024–1366+** | `.regular` | Optional pinned floating library/outline sidebar alongside full page; comfortable split-note mode at ≥ 1024 pt. |

### Safe Areas, Targets, Pointer, Keyboard & System Integrations
- **Safe areas:** Honor `safeAreaLayoutGuide` / `env(safe-area-inset-*)`. Keep **top-left 72×44 pt** clear for iPadOS 26+ window traffic lights, top-center clear for multitasking/menu-bar pulls, and **bottom ≥ 24 pt** above the Home indicator.
- **Touch targets:** Enforce **≥ 44×44 pt** interactive hitboxes (Apple HIG; stricter than WCAG 2.2 SC 2.5.8's 24×24 CSS px). Icons may render at 20–24 pt inside 44 pt hit padding with 4–8 pt spacing between adjacent controls.
- **Pointer (trackpad/mouse):** Apply magnetic hover pills (`UIPointerInteraction` / `@media (hover: hover)`), tool-accurate canvas cursors (dot/eraser ring/I-beam), two-finger scroll pan, pinch or `⌘+scroll` zoom, and right-click context menus ([Apple HIG — Pointing Devices](https://developer.apple.com/design/human-interface-guidelines/pointing-devices)).
- **Keyboard shortcuts & `⌘` discoverability:** Populate `UIKeyCommand` / `UIMenuBuilder` (native/Capacitor) so holding **`⌘`** surfaces the iPadOS shortcut HUD and populates the iPadOS 26/27 Menu Bar ([Apple HIG — Keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards)); also bind `⌘/` for an in-app web cheat sheet. Defaults: `⌘Z`/`⇧⌘Z` Undo/Redo, `⌘C/X/V/D` Clipboard/Duplicate, `⌘F` Find, `⌘N` New note, `⌘+`/`⌘-`/`⌘0` Zoom, `⌘.` Focus Mode, `1`–`6` Tools (Pen, Highlighter, Eraser, Lasso, Text, Shapes), `[`/`]` Stroke width, `PageUp`/`PageDown` Pages, hold `Space` Pan. Suppress bare-key tool shortcuts whenever a text box is focused.
- **Context menus & Drag and Drop:** Long-press or right-click selections, pages, and notes for structured actions ([Context Menus](https://developer.apple.com/design/human-interface-guidelines/context-menus)). Support dragging images/PDFs/text into pages, reordering thumbnails, and dragging lasso selections out as transparent PNG/PDF ([Drag and Drop](https://developer.apple.com/design/human-interface-guidelines/drag-and-drop)).

---

## 3. Apple Pencil Interaction Guidelines

### Hardware & Feature Matrix (Verified Dec 2026)
Sources: [Apple Pencil Compatibility](https://support.apple.com/en-us/108937), [Apple Pencil Hover](https://support.apple.com/en-us/102348), [Apple HIG — Apple Pencil and Scribble](https://developer.apple.com/design/human-interface-guidelines/apple-pencil-and-scribble).

| Feature | Pencil (1st gen, 2015) | Pencil (2nd gen, 2018) | Pencil (USB-C, 2023) | Pencil Pro (2024) |
|---|---|---|---|---|
| **Pairing / Charging** | Lightning / adapter | Magnetic wireless | USB-C cable | Magnetic wireless |
| **Pressure** | Yes | Yes | **No** | Yes |
| **Tilt (altitude/azimuth)** | Yes | Yes | Yes | Yes |
| **Hover (≤ 12 mm)** | No | M2 iPad Pro only | Hover-capable iPads | All compatible iPads |
| **Double-tap** | No | Yes | **No** | Yes |
| **Squeeze / Barrel roll / Haptics / Find My** | No | No | No | **Yes (all 4)** |
| **Compatible iPads** | iPad 6–10, Air 3, mini 5, Lightning Pros | Pro 11" (1–4), 12.9" (3–6), Air 4–5, mini 6 | All USB-C iPads (iPad 10+, Air 4+, mini 6+, USB-C Pros) | Pro 11"/13" (M4, M5), Air 11"/13" (M2–M4), mini (A17 Pro+) |

*Fallback rule:* Because **Apple Pencil (USB-C)** lacks pressure, offer optional velocity-based stroke-width modulation when constant/zero pressure is reported.

### Platform Interaction Rules
- **Double-tap (`UIPencilInteraction.preferredTapAction`):** Honor the user's *Settings > Apple Pencil* choice (`.switchEraser`, `.switchPrevious`, `.showColorPalette`, `.ignore`) by default, with an optional in-app override in Gesture Settings ([UIPencilInteraction](https://developer.apple.com/documentation/uikit/uipencilinteraction)).
- **Squeeze (`preferredSqueezeAction`, Pencil Pro):** Honor `.showContextualPalette`, `.switchPrevious`, `.switchEraser`, or `.ignore` (system App Shortcuts intercept squeeze before the app). For `.showContextualPalette`, anchor a compact radial palette at `squeeze.hoverPose?.location` on `phase == .ended`, clamped to safe bounds.
- **Barrel roll:** Drive flat/chisel highlighter and calligraphy nib angle via gyroscope roll and reflect rotation live in hover previews.
- **Hover previews:** Render a lightweight nib footprint (size, color, angle, eraser circle) up to 12 mm above glass and subtly enlarge hovered toolbar controls; include a toggle to disable hover previews if distracting.
- **Pencil Pro haptics:** Call `UICanvasFeedbackGenerator.prepare()` on gesture start and `alignmentOccurred(at:)` on shape snaps, angle locks (0°/45°/90°), and alignment guides ([UICanvasFeedbackGenerator](https://developer.apple.com/documentation/uikit/uicanvasfeedbackgenerator)).
- **Scribble vs. ink:** Allow iPadOS Scribble in titles, search, and active typed text boxes; explicitly suppress Scribble on the handwriting canvas (`UIScribbleInteractionDelegate` returning `false` natively; non-`contenteditable` canvas on web) so ink never converts unexpectedly.
- **Palm rejection:** Auto-switch to **"Apple Pencil Only"** drawing once a stylus pointer (`pointerType === 'pen'` / `UITouch.TouchType.pencil`) is seen—routing fingers exclusively to pan/zoom/gestures—while retaining a manual finger-draw toggle.
- **WebKit boundary (cross-ref R4a):** Pure Safari/WKWebView provides `PointerEvent` (`pointerType`, `pressure`, `tiltX`/`tiltY`), **not** `UIPencilInteraction` (double-tap/squeeze) or `UICanvasFeedbackGenerator`; full Pencil Pro support requires a thin native/Capacitor plugin.

---

## 4. Gesture Inventory & iPadOS Conflict Analysis

### Cross-App Gesture Inventory
Sources: [Goodnotes Gestures](https://support.goodnotes.com/hc/en-us/articles/7353743248271), [Procreate Handbook](https://help.procreate.com/procreate/handbook/interface-gestures/gestures), [Concepts Manual](https://concepts.app/en/ios/manual/gestures), [Nebo Features](https://www.nebo.app/features), [Apple Scribble](https://support.apple.com/en-us/102561).

| Gesture | Action | Apps Using It | Design Takeaway |
|---|---|---|---|
| **2-finger tap** | Undo | Procreate, Concepts, Noteful, Goodnotes 6 (2-finger double-tap) | Universal iPad standard; must disambiguate cleanly from pinch. |
| **3-finger tap** | Redo | Procreate, Concepts, Noteful, Goodnotes 6 (3-finger double-tap) | Safe on non-text canvases; pairs cleanly with 2-finger Undo. |
| **2-/3-finger hold** | Rapid continuous Undo / Redo | Procreate, Concepts | Expose configurable delay (0–1.5 s, Procreate pattern). |
| **Pinch (2 fingers)** | Zoom (midpoint-anchored) | All major apps | Fast pinch-in snap-to-fit (Procreate) is high-value polish. |
| **2-finger drag** | Pan / scroll | All major apps | Universal across drawing and hand modes. |
| **1-finger drag (Pencil mode)** | Pan / scroll page | Goodnotes, Notability, Apple Notes, Noteful | Essential: write with Pencil, scroll with non-dominant hand. |
| **2-finger rotate** | Rotate canvas | Procreate, Concepts | **Off by default** in note apps (causes accidental tilted pages). |
| **Pen scribble / zigzag** | Scribble-to-erase | Goodnotes 6, Nebo, Apple Notes, Noteful | High speed-up; must be toggleable for sketching/shading. |
| **Pen circle + pause/tap** | Circle-to-lasso | Goodnotes 6 | Avoids tool-switching; require tap/hold to protect drawn circles. |
| **Draw & hold** | Snap to straight line / shape | Goodnotes, Notability, Apple Notes, Freeform, Procreate, Noteful | Expected baseline; allow vertex adjustment before lifting tip. |
| **3-finger swipe L/R** | Undo / Redo | iPadOS text fields; Notability | Conflicts with system text editing; prefer taps on canvas. |
| **3-finger scrub / swipe down** | Clear layer / Edit menu | Procreate | Too destructive (clear) for note-taking. |
| **4-finger tap** | Toggle Full-Screen / Focus UI | Procreate, Concepts | Safe only when strictly stationary (zero swipe). |
| **1-finger long-press** | Context menu / Eyedropper / Lasso | Goodnotes, Notability, Procreate, Concepts | Great for empty-canvas paste or customizable hold-to-erase. |
| **Pen vertical stroke** | Split / join text | Nebo, Apple Notes (Scribble) | Suitable only for structured handwriting-to-text modes. |

### iPadOS System Gesture Conflict Analysis

| iPadOS System Gesture | Exact Trigger Condition | Risk | Mitigation |
|---|---|---|---|
| **3-finger tap** (floating Undo/Copy/Paste bar) | Fires **only** when a first responder handles text editing (`UITextInteraction` / `UITextInput` or focused `<input>`/`<textarea>`/`contenteditable` in WebKit) and `editingInteractionConfiguration != .none` ([Apple Docs](https://developer.apple.com/documentation/uikit/uieditinginteractionconfiguration)). | **Medium** | Native/Capacitor: set `editingInteractionConfiguration = .none` on canvas responder. Web: strictly blur text boxes when switching to ink or tapping outside; inside an active text box, yield 3-finger gestures to iPadOS. |
| **3-finger swipe L/R** (Undo/Redo) & **3-finger pinch** (Copy/Paste) | Same: active text-editing responder only. | **Low** | Keep canvas undo/redo on 2-/3-finger *taps* so system 3-finger swipes/pinches stay conflict-free inside text boxes. |
| **4-/5-finger swipes & pinch** (Multitasking / Home / Exposé) | Intercepted globally by iPadOS. | **High** if bound | **Never** bind 4-/5-finger swipes/pinches. Stationary **4-finger tap** does not trigger multitasking and is safe for Focus Mode. |
| **Bottom edge swipe up** (Home / Dock) | System-first within ~20 pt of bottom bezel. | **Medium** | Pad bottom toolbars ≥ 24 pt above bezel; in native/Capacitor, optionally defer `.bottom` via `preferredScreenEdgesDeferringSystemGestures` during active strokes ([Apple Docs](https://developer.apple.com/documentation/uikit/uiviewcontroller/preferredscreenedgesdeferringsystemgestures)). |
| **Top edge swipes** (Control Center, Notifications, Menu Bar) | System-first on top bezel. | **Medium** | Float top toolbar ≥ 12–16 pt below safe area so taps never trigger edge pulls. |
| **Pencil bottom-corner swipes** (Screenshot / Quick Note) | System-first diagonally from bottom-left/right corners. | **High** near bottom of page | Provide ≥ 40% viewport height overscroll padding around all page edges so users write comfortably mid-screen, not at physical glass corners. |

### Recommended Safe Default Gesture Set & Anti-Misfire Thresholds
All gestures below have visible UI equivalents and are remappable/disableable in **Settings → Gestures**:
- **Core navigation/history:** `2-finger tap` Undo (`hold` Rapid Undo); `3-finger tap` Redo (`hold` Rapid Redo); `2-finger pinch` Zoom (fast pinch-in < 90% snaps Fit-Width); `2-finger drag` Pan (`1-finger drag` also pans in Pencil-only mode); continuous vertical page scroll (or horizontal flip option).
- **Quick tooling & editing:** `Pencil double-tap` (follow iPadOS setting); `Pencil Pro squeeze` (radial Quick Menu at tip); `Pen scribble-to-erase` (on, conservative zigzag check); `Pen draw & hold` (smart shape); `Pen circle + tap` (circle-to-lasso, opt-in/tap-confirm); `1-finger long-press` (context menu or optional *Hold-to-Erase* thumb modifier); `4-finger tap` (Focus Mode).

Calibrated against iPadOS gesture conventions and Procreate's timer bounds ([Procreate Prefs](https://help.procreate.com/procreate/handbook/interface-gestures/prefs)):

| Parameter | Default | Range | Failure Mode Prevented |
|---|---|---|---|
| **Max tap duration** | **240 ms** | 180–300 ms | Stops slow palm rests or cancelled drags from firing Undo/Redo on lift. |
| **Tap movement slop** | **12 pt** / finger | 8–16 pt | Absorbs fingertip roll while rejecting pinch/pan starts immediately past 12 pt. |
| **Multi-finger arrival debounce** | **75 ms** | 50–100 ms | Bridges natural skew between fingers landing; tracks `maxConcurrentFingers` across the touch lifecycle so lifting one finger slightly early from a 3-finger tap still fires Redo, not Undo. |
| **Rapid Undo/Redo hold delay** | **600 ms** (120 ms repeat) | Off / 300–1500 ms | Matches Procreate's proven ergonomics without accidental multi-step jumps. |
| **Touch-after-pen cooldown** | **180 ms** | 100–300 ms | Filters stray knuckle touches right as Pencil lifts while keeping intentional undo immediate. |
| **Palm contact radius reject** | `majorRadius > 24 pt` (~44 CSS px) | Adaptive | Drops resting palm patches before finger counting. *(Exact WebKit `PointerEvent.width` mapping **(unverified)** until R4a/hardware test.)* |
| **Draw-and-hold shape snap** | **450 ms** (< 4 pt drift) | 300–800 ms | Avoids triggering during slow cursive pauses while snapping shapes briskly. |
| **Scribble-to-erase detector** | ≥ **3 reversals** in 700 ms over existing ink | On / Off | Prevents erasing when crossing *t*'s or writing *M*/*W*. |

---

## 5. Toolbar Patterns That Maximize Writing Space

| App | Pattern | Strengths | Weaknesses to Beat |
|---|---|---|---|
| **Procreate** | Slim top bar + collapsible side sliders + **QuickMenu** radial + 4-finger Full Screen ([Procreate Interface](https://help.procreate.com/procreate/handbook/interface-gestures/interface)). | > 95% canvas ratio; zero-travel QuickMenu; left/right mirror. | Hidden menus raise learning curve for casual note-takers. |
| **Concepts** | Modular **Tool Wheel** that resizes, docks to corners, or morphs into a linear edge bar ([Concepts Interface](https://concepts.app/en/ios/manual/interface)). | Ideal thumb-arc ergonomics; inline presets. | Radial default feels unfamiliar to Goodnotes/Notability users. |
| **Goodnotes 6** | Top header + secondary tool bar (dockable top/bottom) + Full-Screen toggle. | Shallow hierarchy; fast 3-color + 3-width inline slots. | Dual top bars consume ~100–120 pt vertically, cramping 11" landscape and narrow windows. |
| **Notability** | **Floating dockable pill** (all 4 edges) + **Favorites preset strip**. | Left/right docking reclaims vertical space; 1-tap full pen presets. | Floating bar can obscure margin content without quick collapse. |
| **Apple Notes (`PKToolPicker`)** | Auto-minimizing corner puck; **iOS 18+** adds `PKToolPickerCustomItem` (duplicate pens, custom tools/order) and trailing `accessoryItem` ([PKToolPicker](https://developer.apple.com/documentation/pencilkit/pktoolpicker)). | Effortless auto-minimize; native Liquid Glass; no longer locked to fixed tools. | Few simultaneous color/width presets; sparse document utilities. |
| **Freeform** | Minimal floating capsule + contextual bar above selected objects. | Ultra-clean canvas; edit controls stay at selection. | Light on pen presets for heavy lecture note-taking. |

### Ergonomics & Recommended NotEnoughNotes Toolbar
- **Non-dominant thumb zone vs. Pencil hand:** Docking a slim vertical pill or Favorites strip on the **left edge** (right-handed) or **right edge** (left-handed) allows one-tap tool/color changes with the free thumb without moving the Pencil. Pairing this with a **Pencil Pro Squeeze radial menu** and **floating selection bar** eliminates long cross-screen arm travel.
- **Recommended architecture:**
  1. **Single-row floating capsule (~48–52 pt)** dockable to top, bottom, left, or right—eliminating Goodnotes's stacked dual-bar waste.
  2. **3–6 Favorites Preset Slots** (each saving tool + color + width + opacity, e.g., *0.4 mm Black*, *0.6 mm Lavender*, *Yellow Chisel*, *Stroke Eraser*); tap active tool again for fine popover settings.
  3. **Focus Mode & optional Auto-Collapse:** 1 tap (or 4-finger tap / `⌘.`) shrinks chrome to a 44×44 pt translucent corner puck (> 97% writing area).
  4. **Contextual Radial Quick Menu** (6 customizable slots) via Pencil Pro Squeeze, customizable gesture, or quick-puck hold.

---

## 6. Onboarding for Gesture-Heavy Apps

Because gestures have no visual affordance, onboarding must build muscle memory without blocking writing:
- **Ditch upfront swipe carousels:** Nielsen Norman Group studies show pre-app tutorial decks are skipped, inflate perceived difficulty, and fail retention ([NN/g — Mobile Onboarding](https://www.nngroup.com/articles/mobile-app-onboarding/); [NN/g — Cognitive Load](https://www.nngroup.com/articles/minimize-cognitive-load/)).
- **Follow progressive disclosure:** Teach core gestures interactively right away; introduce power gestures contextually when needed ([Apple HIG — Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding)).

### Recommended 3-Layer System
1. **Interactive *"Welcome Note"* Practice Canvas (First run, 45–60 s, always skippable):** Open directly onto a real editable notebook page with 5 live prompts: (1) *Write your name* (auto-detects Pencil/handedness toggle), (2) *2-finger tap Undo → 3-finger tap Redo*, (3) *Scribble out this typo*, (4) *Pinch to reveal the tiny hidden note*, (5) *Draw a rough circle & hold* (+ bonus Pencil double-tap/squeeze check if detected). Live checkmarks confirm each gesture; a persistent **"Skip & Start Writing"** button stays visible top-right.
2. **Contextual Just-In-Time Micro-Hints (shown once per trigger, permanently dismissible):** e.g., tapping toolbar Undo 3× suggests *"Tip: 2-finger tap anywhere to Undo"*; switching to Eraser 4× suggests *"Try scribbling over ink to erase"*; attaching a keyboard notes *"Hold ⌘ for shortcuts."*
3. **Permanent Re-Discoverability & Gesture Studio:** One-tap **Gesture Cheat Sheet** from `?` / `⌘/` (looping micro-demos, or static frames under Reduced Motion) plus a **Gesture Customization Menu** with an **inline mini test pad** so users immediately feel threshold changes.

---

## 7. Accessibility for Pen & Note Apps

- **VoiceOver on ink canvases:** Mirror semantic canvas items (typed text, headings, OCR handwriting blocks, images, PDF text, grouped diagrams) as ordered `UIAccessibilityElement` nodes (native) or a synchronized hidden semantic DOM tree (web). Add a **Custom Rotor** (Pages / Headings / Text / Drawings), **Direct Touch** canvas drawing mode, and concise live announcements (*"Lavender pen, 0.5 mm"*, *"Undid stroke"*).
- **Single-pointer parity (WCAG 2.2 SC 2.5.1 / 2.5.7):** Every multi-finger gesture (undo/redo, pinch zoom, drag reorder) must have a 1-tap button alternative.
- **Dynamic Type:** Scale all chrome via `UIFontMetrics` / relative `rem`; reflow popovers and settings into single-column scrollable stacks at Accessibility sizes (AX1–AX5) without clipping.
- **Left-handed layout:** First-class **Right / Left Handedness** toggle (offered in onboarding + Settings) mirroring vertical docked toolbars, Favorites strip, page scrubber, popover opening direction (away from wrist), and palm-rejection edge bias.
- **Colorblind-safe palettes (WCAG 2.2 SC 1.4.1):** Ship a dedicated **Okabe-Ito** pen/highlighter preset (`#000000`, `#E69F00`, `#56B4E9`, `#009E73`, `#F0E442`, `#0072B2`, `#D55E00`, `#CC79A7`), display color name tooltips, and pair color selection with non-color cues (ring border + checkmark).

### WCAG 2.2 Contrast Audit of Brand Palette
Computed with the exact WCAG relative luminance formula ([W3C WCAG 2.2 SC 1.4.3 / 1.4.11](https://www.w3.org/TR/WCAG22/#contrast-minimum)): AA Normal Text ≥ **4.5:1**, AA Large Text (≥ 18 pt or 14 pt bold) & UI Icons/Borders ≥ **3.0:1**, AAA Normal Text ≥ **7.0:1**.

| Foreground | Background | Ratio | AA Text (4.5:1) | AA Large/UI (3.0:1) | AAA (7.0:1) | Allowed Usage |
|---|---|---:|---|---|---|---|
| **`#9373D1`** | `#F8F7FC` (Light bg) | **3.51:1** | **FAIL** | **PASS** | FAIL | Icons, borders, large headings only — **never normal text.** |
| **`#9373D1`** | `#FFFFFF` (Light sheet) | **3.74:1** | **FAIL** | **PASS** | FAIL | Icons, borders, ink strokes. **White `#FFFFFF` text on `#9373D1` fill also fails AA text (3.74:1).** |
| **`#9373D1`** | `#222129` (Dark sheet) | **4.26:1** | **FAIL** | **PASS** | FAIL | Icons, borders, large headings on dark sheet only. |
| **`#9373D1`** | `#191820` (Dark bg) | **4.71:1** | **PASS** | **PASS** | FAIL | Passes AA text on deepest dark bg (`#191820` on `#9373D1` fill also passes at 4.71:1). |
| **`#BCA5F2`** | `#F8F7FC` (Light bg) | **2.01:1** | **FAIL** | **FAIL** | FAIL | **Decorative wash / subtle pill fill only.** Never text, icons, or borders. |
| **`#BCA5F2`** | `#FFFFFF` (Light sheet) | **2.14:1** | **FAIL** | **FAIL** | FAIL | **Decorative wash / pastel highlighter only.** |
| **`#BCA5F2`** | `#222129` (Dark sheet) | **7.44:1** | **PASS** | **PASS** | **PASS** | **Primary dark-mode accent** (text, icons, focus rings — AAA). |
| **`#BCA5F2`** | `#191820` (Dark bg) | **8.22:1** | **PASS** | **PASS** | **PASS** | **Primary dark-mode accent**; `#191820` label on `#BCA5F2` button fill = **8.22:1 (AAA)**. |
| **`#7151B8`** *(proposed)* | `#F8F7FC` / `#FFFFFF` | **5.52 / 5.88:1** | **PASS** | **PASS** | FAIL | **Recommended light-mode accessible accent** for body links, active text, and solid buttons with `#FFFFFF` labels (5.88:1). |

*(Alternative brighter light-mode token `#7B5BC2` achieves 4.78:1 on `#F8F7FC` and 5.10:1 on `#FFFFFF`, with tighter margin over translucent glass. Primary neutrals `#191820` on `#F8F7FC` = 16.52:1 and `#FFFFFF` on `#222129` = 15.94:1.)*

---

## 8. Motion and Microinteractions

- **Apple spring model (`duration` + `bounce`):** WWDC23 standardized Apple UI animation on velocity-preserving, interruptible springs ([WWDC23 — Animate with springs](https://developer.apple.com/videos/play/wwdc2023/10158/); [Apple HIG — Motion](https://developer.apple.com/design/human-interface-guidelines/motion)):
  - **`.snappy` (220–280 ms, bounce 0.12–0.15):** Tool pill slide, popover appear, Pencil Pro radial bloom, toolbar dock snap.
  - **`.smooth` (300–380 ms, bounce 0.0):** Sidebar reveal, note transitions, zoom-to-fit settle (zero overshoot prevents fatigue on dense notes).
  - **Micro-feedback (120–160 ms):** Tap press scale (`0.96`), Undo/Redo toast fade, swatch ring lock. Never exceed `0.30` bounce on productivity UI. On web, use CSS `linear()` spring curves for stateless transitions and a lightweight RAF spring solver for interruptible drags/zooms.
- **Haptics reality on iPad:** **iPads have no internal Taptic Engine.** Physical haptics exist *only* on **Apple Pencil Pro** (`UICanvasFeedbackGenerator`, iOS 17.5+) and M4/M5 Magic Keyboard trackpads ([Apple Docs](https://developer.apple.com/documentation/uikit/uicanvasfeedbackgenerator)). Treat Pencil Pro haptics as progressive enhancement; always deliver immediate visual confirmation (150 ms stroke flash on shape snap, compact *"Undid stroke"* pill toast).
- **Reduced Motion (`prefers-reduced-motion: reduce` / `isReduceMotionEnabled`):** Swap slides, zooms, and blooms for **120–180 ms opacity cross-fades**, disable glass shimmer and UI rubber-banding, and replace animated onboarding loops with static frames.

---

## Recommendations for NotEnoughNotes

1. **[P0 — D1]** Add accessible light-mode lavender token **`#7151B8`** (5.52–5.88:1) alongside `#9373D1` (UI/icons/large text) and `#BCA5F2` (dark-mode AAA accent / light-mode wash).
2. **[P0 — D2/B3]** Ship a **single-row floating Liquid-Glass-inspired capsule toolbar** dockable to all 4 edges + **3–6 Favorites presets** + **Focus Mode** (1-tap / 4-finger tap) to beat Goodnotes's stacked-bar footprint.
3. **[P0 — B12]** Implement the calibrated gesture state machine (240 ms tap max, 12 pt slop, 75 ms peak-finger debounce, 180 ms touch-after-pen cooldown, strict text-focus isolation) so 2-finger Undo / 3-finger Redo never misfire or collide with iPadOS text gestures.
4. **[P0 — B13]** Build onboarding around a skippable interactive **"Welcome Note"** practice canvas, one-time contextual tips, `?` Gesture Cheat Sheet, and Gesture Customization Menu with an inline test pad.
5. **[P0 — D2/Q2]** Guarantee continuous responsive layouts (320–1366+ pt), top-left 72×44 pt window-control clearance, ≥ 44×44 pt hit targets, and single-tap fallbacks for every gesture.
6. **[P1 — ADR-0001/B15]** Bridge `UIPencilInteraction`, `UICanvasFeedbackGenerator`, `UIEditingInteractionConfiguration`, and edge-gesture deferral via a thin Capacitor/native shell if selected; provide velocity-width ink fallback for USB-C Pencil.
7. **[P1 — B3/B13]** Include first-class **Left-Handed mode** and an **Okabe-Ito colorblind-safe pen palette** in onboarding and Settings.
8. **[P2 — B12/Q2]** Add full `⌘` shortcut HUD / iPadOS 26+ Menu Bar integration, Drag and Drop, and VoiceOver canvas semantic tree with custom rotor.

---

## Open questions

1. **Native/Capacitor bridge (ADR-0001 / R4a / R4b):** Confirm whether we ship a thin iOS native shell to unlock `UIPencilInteraction` (double-tap/squeeze), `UICanvasFeedbackGenerator`, `UIEditingInteractionConfiguration = .none`, and `preferredScreenEdgesDeferringSystemGestures` (unavailable in Safari/PWA).
2. **Safari 27 `PointerEvent` palm area & `twist` (R4a / H1):** Verify exact CSS pixel palm-rejection thresholds and Apple Pencil Pro `twist` exposure on real iPad hardware.
3. **Circle-to-Lasso default (A2 PRD):** Recommend defaulting Circle-to-Lasso to *Off* or *Tap-to-Confirm* (protecting drawn circles/diagrams) while keeping Scribble-to-Erase *On* by default.
4. **Light-mode text accent token (D1):** Confirm `#7151B8` (5.52–5.88:1, safer over glass) vs. brighter `#7B5BC2` (4.78–5.10:1).
5. **Default page scroll direction (A2 PRD):** Recommend continuous vertical scroll (easier one-handed scrolling and bottom-corner avoidance) with horizontal pagination as a toggle.
