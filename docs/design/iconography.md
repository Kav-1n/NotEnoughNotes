# NotEnoughNotes Iconography & Brand Assets

*Icon library: **Lucide v1.88.0** (`lucide` / `lucide-react` / `lucide-static`) · License: **ISC** · Verified 2026-12-06 against `registry.npmjs.org` and `lucide-static@1.88.0/icon-nodes.json` (2,181 icons).*  
*Custom glyphs & brand masters: [`docs/design/brand/`](./brand/) (original work, MIT / project-owned).*

---

## 0. Owner rule for drawn icons (2026-12-08 04:13 UTC)

Kavin's standing instruction: every icon or glyph drawn for NotEnoughNotes is well made and thought through,
never generic or machine-made looking. It applies to every task that adds or changes a glyph.

- **Consistent with Lucide:** the same `24×24` grid and live area, stroke weight, round line caps and joins and
  corner radius as the Lucide icons beside it (§1). Clean geometry on whole or half pixels: no stray nodes, no
  wobbly or over-noded paths, no hairline details or dashes that vanish at `16px`.
- **Readable at real size:** legible at `16`, `20` and `24px` in light and dark, and distinct from its
  neighbours (two tools never share a glyph).
- **Reviewed side by side:** the reviewer renders the glyph next to its Lucide neighbours at 1x and 2x in light
  and dark and checks the points above.
- **Sheet before merge:** the task commits a real-size sheet (a PNG under 1 MB in `docs/design/brand/sheets/`
  plus the HTML that renders it), and the coordinator sends it to Kavin before the work merges.
- **Models:** glyph work follows the UI design rule in `docs/MODEL_ROUTING.md` (gemini-4-neon and
  claude-opus-5-5: one authors, the other reviews).
- **Existing glyphs:** the eight U1 glyphs in §3 predate this rule; G1 redraws them to it.

---

## 1. Visual Rules, Sizes & Optical Alignment

| Rule | Standard | Rationale |
|---|---|---|
| **Artboard & Live Area** | `24×24` viewBox, `2px` minimum optical margin (`20×20` live zone) | Matches Lucide 1.88.0 exactly so standard and custom glyphs sit seamlessly side by side. |
| **Optical Geometry** | Circles up to `20px`, squares `18px`, wide rectangles `20×14px` | Equalizes visual mass across mixed shapes inside a single toolbar row. |
| **Stroke Width** | **`1.75px`** at `20px` and `24px`; **`2.0px`** at `16px` | Calm, crisp editorial stroke weight at iPad Retina 2× without thinning out on 1× desktop displays. |
| **Caps & Joins** | `stroke-linecap="round"`, `stroke-linejoin="round"`, `fill="none"` | Harmonizes with concentric rounded capsules and smooth vector ink. |
| **Render Size vs. Hitbox** | `16px` (`size.iconSm`) for inline badges/metadata; **`20px`** (`size.iconMd`) for toolbar & controls inside **`≥ 44×44 pt`** hit targets; `24px` (`size.iconLg`) for Pencil Pro radial quick menu & empty states. | Icons remain delicate and calm while touch accuracy meets Apple HIG. |
| **Color & Selected State** | Default icons use `icon.primary` (`#2D2A3A` light / `#EAE6F5` dark) or `icon.accent` (`#9373D1` / `#BCA5F2`). Active/selected toolbar tools sit inside a `bg.selected` lavender pill with `icon.accentActive` (`#7151B8` light / `#D4C4FA` dark) plus a subtle `1.5px` stroke-width/color reinforcement—never rely on color alone for color-bearing tools (pair with stroke dot/underline indicator). | Satisfies WCAG 2.2 SC 1.4.1 (Use of Color) and SC 1.4.11 (≥ 3:1 UI contrast). |
| **RTL & Left-Handed Mirroring** | Directional navigation icons (`chevron-left`, `chevron-right`) flip automatically under `:dir(rtl)` via `transform: scaleX(-1)`; page content keeps its LTR coordinate space. Icon stroke weight is standardized at `1.75px` (`20px`/`24px`) and `2.0px` (`16px`) across every surface, including library cards. | Natural RTL navigation without breaking universal undo/redo muscle memory or inconsistent card stroke weights. |

> **Lucide v1.x Naming Note for Implementers (B0–B15):** Lucide v1.88.0 finalized several v0.x renames. Always use the verified v1.88.0 names below (`trash`, `lock-open`, `rotate-ccw-clock`, `cloud-exclamation-point`, `triangle-exclamation-point`, `circle-exclamation-point`, `circle-question-mark`, `ellipsis`, `circle-person-arms-spread`).

---

## 2. Verified Lucide v1.88.0 Icon Mapping

Every icon name in the tables below was verified directly against `lucide-static@1.88.0/icon-nodes.json` on 2026-12-06.

### 2.1 Writing & Canvas Tools
| Function | Lucide Icon Name | React Component | Notes |
|---|---|---|---|
| **Rename (Edit Name)** | `pencil` | `<Pencil />` | Rename action only (Ballpoint uses custom `ballpoint-pen`) |
| **Fineliner Pen** | `pen-tool` | `<PenTool />` | Monoline / fineliner pen type (Lucide v1.88.0, ISC; Kavin approved 2026-12-09, V1 item 10) |
| **Graphite Pencil** | `pencil-line` | `<PencilLine />` | Pressure/tilt graphite pencil (B3x) |
| **Highlighter** | `highlighter` | `<Highlighter />` | Matches reference visual direction |
| **Eraser** *(generic)* | `eraser` | `<Eraser />` | Matches reference; pair with custom `stroke-eraser` / `partial-eraser` in popover |
| **Lasso (Freeform)** | `lasso` | `<Lasso />` | Matches reference visual direction |
| **Lasso (Active / Filtered)** | `lasso-select` | `<LassoSelect />` | Used when selection filter is active |
| **Smart Shapes** | `shapes` | `<Shapes />` | Matches reference visual direction |
| **Typed Text / Text Box** | `type` | `<Type />` | Toggle typed text tool |
| **Ruler** | `ruler` | `<Ruler />` | Straightedge with angle readout |
| **Pan / Read-Only Hand** | `hand` | `<Hand />` | Non-inking navigation & link-tap mode |
| **Laser Pointer** | `laser` | `<Laser />` | Presentation mode dot/trail pointer |
| **Insert Image** | `image-plus` | `<ImagePlus />` | Photo library / drag-drop media |
| **Scan Document** | `camera` | `<Camera />` | Camera document scan |
| **Sticky Note** | `sticky-note` | `<StickyNote />` | Floating note card |
| **Stickers / Elements** | `sticker` | `<Sticker />` | Reusable saved ink groups |
| **Eyedropper** | `pipette` | `<Pipette />` | Pick color from canvas or PDF |
| **Color Palette** | `palette` | `<Palette />` | Open full swatch & OKLCH picker |
| **Smart Ink / Shape Assist** | `sparkles` | `<Sparkles />` | Stabilization / snap toggle |
| **Zoom In / Zoom Out** | `zoom-in` / `zoom-out` | `<ZoomIn />` / `<ZoomOut />` | Single-pointer parity for pinch-zoom |

### 2.2 History & Object Manipulation
| Function | Lucide Icon Name | React Component | Notes |
|---|---|---|---|
| **Undo** | `undo-2` | `<Undo2 />` | Matches reference; 1-tap parity for 2-finger tap |
| **Redo** | `redo-2` | `<Redo2 />` | 1-tap parity for 3-finger tap |
| **Duplicate / Copy** | `copy` | `<Copy />` | Selection bar & page actions |
| **Paste** | `clipboard-paste` | `<ClipboardPaste />` | Canvas context menu |
| **Cut** | `scissors` | `<Scissors />` | Selection bar |
| **Crop Image** | `crop` | `<Crop />` | Selection bar image crop (B6) |
| **Delete / Trash** | `trash` | `<Trash />` | v1.x canonical name (replaces `trash-2`) |
| **Rotate Page / Selection** | `rotate-cw` / `rotate-ccw` | `<RotateCw />` / `<RotateCcw />` | 90° page rotation & object rotate |
| **Layers / Ink Order** | `layers` | `<Layers />` | Future layers / PDF overlay toggle |
| **Lock / Unlock Object** *(proposed P2 — not in P0/P1)* | `lock` / `lock-open` | `<Lock />` / `<LockOpen />` | Reserved for future object locking (not in P0 lasso menu) |
| **Pin / Unpin Preset or Note** | `pin` / `pin-off` | `<Pin />` / `<PinOff />` | Pin Favorites or top-of-folder notes |

### 2.3 Document, Audio & Sharing
| Function | Lucide Icon Name | React Component | Notes |
|---|---|---|---|
| **Record Audio** | `mic` / `mic-off` | `<Mic />` / `<MicOff />` | Stroke-synced lecture recording |
| **Stop Recording** | `square` | `<Square />` | Stop button in active `RecordingPill` (B8) |
| **Audio Playback** | `play` / `pause` | `<Play />` / `<Pause />` | Synced ink replay controls |
| **Audio Waveform** | `audio-lines` | `<AudioLines />` | Recording pill & timestamp marker |
| **Audio Skip ±10 s** | `skip-back` / `skip-forward` | `<SkipBack />` / `<SkipForward />` | Scrubbing during replay |
| **Share / Export** | `share` | `<Share />` | iPadOS share sheet / PDF export |
| **Export / Import File** | `download` / `upload` | `<Download />` / `<Upload />` | Local backup & `.nen` import |
| **New Page / Template** | `file-plus` | `<FilePlus />` | Insert page after current |
| **Page Outline / TOC** | `file-text` | `<FileText />` | PDF TOC & headings outline |
| **In-Note Search** | `file-search` | `<FileSearch />` | Search OCR, typed & PDF text |
| **Print** | `printer` | `<Printer />` | AirPrint export |
| **Bookmark Page** | `bookmark` / `bookmark-check` | `<Bookmark />` / `<BookmarkCheck />` | Quick jump in page navigator |
| **Internal Note Link** | `link` / `external-link` | `<Link />` / `<ExternalLink />` | Cross-note hyperlinks & URLs |
| **Show / Hide Layers or Tape** | `eye` / `eye-off` | `<Eye />` / `<EyeOff />` | Reveal all Study Tape covers |
| **Present** | `presentation` | `<Presentation />` | Presentation mode toggle (More → Share) |
| **Move Page Up / Down** | `arrow-up` / `arrow-down` | `<ArrowUp />` / `<ArrowDown />` | Page Navigator menu (B4) |
| **Apple Pencil Only** | `pointer-off` | `<PointerOff />` | Role name `pencil-only` in `editorIcons.ts` (Kavin approved, 2026-12-08 15:06 UTC) |
| **Enter Focus Mode** | `maximize` | `<Maximize />` | Role name `focus-mode` in `editorIcons.ts` (Kavin approved, 2026-12-08 15:06 UTC) |
| **Exit Focus Mode** | `minimize` | `<Minimize />` | `FocusPuck` exit icon for Focus Mode and Presentation Mode, paired with the active ink dot (G1 decision 4, Kavin approved 2026-12-08 15:06 UTC) |
| **Shrink / Expand Crop** | `minus` / `plus` | `<Minus />` / `<Plus />` | Image crop stepper buttons in `CropOverlay` (`minus` in `editorIcons.ts`, `plus` in `Icon.tsx`; Kavin approved Option A, 2026-12-09 15:49 UTC) |

### 2.4 Library & Navigation
| Function | Lucide Icon Name | React Component | Notes |
|---|---|---|---|
| **Folder / New Folder / Open** | `folder`, `folder-plus`, `folder-open` | `<Folder />`, `<FolderPlus />`, `<FolderOpen />` | Unlimited nested folders |
| **Notebook / Quick Note** | `notebook`, `notebook-pen` | `<Notebook />`, `<NotebookPen />` | Library notebook item & New Note CTA |
| **Reading / Page Spread** | `book-open` | `<BookOpen />` | Two-page spread or reading view |
| **Toggle Sidebar** | `panel-left`, `panel-left-close` | `<PanelLeft />`, `<PanelLeftClose />` | Floating inset library sidebar |
| **Page Navigator / Inspector** | `panel-right` | `<PanelRight />` | Thumbnails & Outlines drawer |
| **Split-Note View** | `columns-2` | `<Columns2 />` | Side-by-side notes at ≥ 1024 pt |
| **Dock Toolbar Edge** | `dock` | `<Dock />` | Switch top / bottom / left / right dock |
| **Grid / List View** | `layout-grid` / `list` | `<LayoutGrid />` / `<List />` | Library display toggle |
| **Global Search** | `search` | `<Search />` | Search field leading icon |
| **Tool Tuning / Filter / Sort** | `sliders-horizontal`, `list-filter`, `arrow-up-down` | `<SlidersHorizontal />`, `<ListFilter />`, `<ArrowUpDown />` | Stabilization, tag filter, sort order |
| **Native `#Tags`** | `tag` / `tags` | `<Tag />` / `<Tags />` | Cross-folder tagging |
| **Starred / Recent** | `star` / `clock` | `<Star />` / `<Clock />` | Smart sidebar sections (`Starred`, `Recent`) |
| **Navigation & Overflow** | `chevron-left`, `chevron-right`, `chevron-down`, `chevron-up`, `ellipsis`, `ellipsis-vertical` | `<ChevronLeft />`, … `<Ellipsis />` | Disclosure & overflow menus; `chevron-up` (U1 exception added in B3 fix round, V1 R3) / `chevron-down` for Move up / Move down (B3) |
| **Add / Close / Confirm / Drag** | `plus`, `x`, `check`, `grip-vertical` | `<Plus />`, `<X />`, `<Check />`, `<GripVertical />` | Standard UI actions & reorder handle |

### 2.5 Sync, Status, Settings & Help
Every signed-in Google Drive sync state uses a **distinct icon shape** so narrow-width (`507–859 pt`) icon-only status buttons never rely on color alone:

| Function | Lucide Icon Name | React Component | Notes |
|---|---|---|---|
| **Google Drive: Synced** | `cloud-check` | `<CloudCheck />` | `status.success` · `"Synced"` |
| **Google Drive: Syncing** | `refresh-cw` | `<RefreshCw />` | `status.info` · `"Syncing…"` (rotates smoothly; static under Reduced Motion) |
| **Google Drive: Offline** | `cloud-off` | `<CloudOff />` | `status.warning` · `"Offline"` / `"Offline · {count} changes saved on this iPad"` |
| **Google Drive: Reconnect** | `cloud-exclamation-point` | `<CloudExclamationPoint />` | `status.warning` · `"Reconnect Google Drive"` (quiet non-modal chip) |
| **Google Drive: Error** | `triangle-exclamation-point` | `<TriangleExclamationPoint />` | `status.danger` · `"Sync needs attention"` (distinct triangle shape vs. cloud for `reconnect`) |
| **Backup / Recovered** | `cloud-backup` | `<CloudBackup />` | Drive snapshot & recovered-item indicator |
| **Version History** | `rotate-ccw-clock` | `<RotateCcwClock />` | Local & Google Drive snapshots (v1.x `history` replacement) |
| **Status Badges** | `circle-check`, `triangle-exclamation-point`, `circle-exclamation-point`, `info` | `<CircleCheck />`, `<TriangleExclamationPoint />`, … | Always paired with non-color text label |
| **Gestures & Shortcuts / Help** | `circle-question-mark` | `<CircleQuestionMark />` | Opens Gestures & Shortcuts help sheet |
| **Keyboard Shortcuts HUD** | `keyboard` | `<Keyboard />` | Opens `⌘/` shortcut overlay |
| **Settings** | `settings` | `<Settings />` | App preferences sheet |
| **Theme Switcher** | `sun`, `moon`, `monitor` | `<Sun />`, `<Moon />`, `<Monitor />` | Light / Dark / System |
| **Reduced Transparency / Contrast** | `contrast` | `<Contrast />` | Reduce transparency toggle |
| **Accessibility Settings** | `circle-person-arms-spread` | `<CirclePersonArmsSpread />` | Color-blind safe palette, handedness, Dynamic Type |

---

## 3. Custom Glyphs (`docs/design/brand/glyphs/`)

Seven domain-specific note-taking glyphs unavailable in Lucide are authored as original 24×24 SVGs matching Lucide's exact `1.75` stroke weight, `round` caps/joins, and `2px` optical inset (**Kavin approved, 2026-12-08 15:06 UTC**). Former custom `pencil-only` and `focus-mode` masters are archived under [`docs/design/brand/glyphs/withdrawn/`](./brand/glyphs/withdrawn/); those slots now render Lucide `pointer-off` and `maximize` (with `minimize` on `FocusPuck`).

| File | Purpose | Visual Motif |
|---|---|---|
| [`ballpoint-pen.svg`](./brand/glyphs/ballpoint-pen.svg) | Ballpoint Pen *(default)* | Parallel 45° barrel (`x+y=22` and `x+y=28`) with Lucide-style conical tip and short attached pocket clip |
| [`fountain-pen.svg`](./brand/glyphs/fountain-pen.svg) | Pressure-sensitive Fountain Pen | Faceted pointed nib angled 45° down-left with rounded collar (shared with `calligraphy-nib`), central ink slit, and `r=2` breather hole |
| [`calligraphy-nib.svg`](./brand/glyphs/calligraphy-nib.svg) | Barrel-roll Calligraphy / Reed Nib | Tapered broad-edge nib angled 45° down-left sharing `fountain-pen`'s collar cap, with flared shoulders, central ink slit, and a rounded square-cut tip (`r=1` corners) |
| [`study-tape.svg`](./brand/glyphs/study-tape.svg) | Active-Recall Study Tape | Horizontal masking tape strip with one deep 3-unit notch per end and one centered diagonal stripe |
| [`zoom-window.svg`](./brand/glyphs/zoom-window.svg) | Magnified Auto-Advancing Zoom Box | Small top-left source box (`rx=1`) linked by a rounded elbow arrow to a wide magnified writing frame (`rx=1`) |
| [`stroke-eraser.svg`](./brand/glyphs/stroke-eraser.svg) | Whole-Stroke Eraser Mode | Lucide-proportioned angled eraser resting directly on an intact full-width curved ink wave |
| [`partial-eraser.svg`](./brand/glyphs/partial-eraser.svg) | Precision / Partial Eraser Mode | Lucide-proportioned angled eraser centered directly over an 8-unit open gap in a split horizontal stroke |

*Note: `fountain-pen.svg` and `calligraphy-nib.svg` intentionally share the exact same cap/collar path as a nib-family trait.*
*Real-size review sheet (16/20/24 px, 1x & 2x, light & dark, alongside Lucide neighbours — Kavin approved, 2026-12-08 15:06 UTC): [`docs/design/brand/sheets/G1-glyphs.html`](./brand/sheets/G1-glyphs.html).*

---

## 4. Original App Icon & Wordmark Masters (`docs/design/brand/`)

| Asset | File | Specification |
|---|---|---|
| **iOS / iPadOS App Icon** | [`app-icon.svg`](./brand/app-icon.svg) | `1024×1024` full-bleed opaque artboard (zero transparency; iOS applies squircle mask). Features a luminous lavender-to-deep-plum gradient backdrop (`#B9A0F2` → `#5E3FA3`), stacked notebook sheets with a folded dog-ear corner, subtle bookmark ribbon, calm ruled lines, a lavender highlighter wash + handwritten ink flourish, and a minimalist sculpted Apple Pencil resting diagonally at 36°. |
| **PWA Maskable Icon** | [`app-icon-maskable.svg`](./brand/app-icon-maskable.svg) | `1024×1024` opaque full-bleed background with all foreground artwork scaled to `0.78×` centered cleanly inside the W3C **80% safe circle** (`r = 409.6`), preventing clipping under circular, squircle, or rounded-square masks. |
| **Monochrome / Tinted Icon** | [`app-icon-mono.svg`](./brand/app-icon-mono.svg) | `1024×1024` layered `currentColor` (`#FFFFFF` default) alpha silhouette with negative-space cutouts for iPadOS 18+/26/27 Tinted and Dark home-screen icons. |
| **Light Wordmark Lockup** | [`wordmark-light.svg`](./brand/wordmark-light.svg) | Compact `44×44` original notebook+stylus mark + **"NotEnoughNotes"** (`#191820`, Plus Jakarta Sans Bold) + **"Made by Kav1n"** (`#565169`, 13 pt UI regular) directly beneath. |
| **Dark Wordmark Lockup** | [`wordmark-dark.svg`](./brand/wordmark-dark.svg) | Dark-chrome lockup (`#2E234A` mark container, `#BCA5F2` linework, `#F5F3FA` wordmark, `#BEB8CF` *"Made by Kav1n"*). |

### Brand Clearspace & Minimum Size Rules
- Maintain at least `0.5×` icon-mark height (`≥ 16 pt`) clear space around the wordmark lockup; never place the wordmark inside the writing canvas chrome once a note is open (display it in the Library root header at every width, Welcome notebook, Settings → About, and splash screen).
- At `compact` widths (`320–506 pt`) on the Library root, display the lockup as a compact 2-line row (**NotEnoughNotes** + muted **Made by Kav1n**) directly above the title/controls row that collapses on scroll so the full lockup remains visible at every width (`PRD §8`).

---

## 5. Asset Licenses
- **Lucide Icons (`v1.88.0`):** ISC License — © Lucide Contributors (https://lucide.dev/license). Free for commercial and open-source use; retain license notice in distributed builds.
- **Custom Glyphs, App Icon & Wordmarks:** Original vector artwork authored for NotEnoughNotes; project-owned (MIT / repository license).
