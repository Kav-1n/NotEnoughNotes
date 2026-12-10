# NotEnoughNotes — Product Requirements Document (PRD)

**Product:** NotEnoughNotes ("Made by Kav1n") · **Date:** 2026-12-06 · **Status:** Accepted (coordinator review 2026-12-06) · Amended 2026-12-06 (A4)  
**Target:** iPadOS 18.4+ (primary 26/27, Safari / Home Screen PWA; optional Capacitor shell later) · **Secondary:** Desktop browsers (best effort)  
**Inputs:** `AGENTS.md`, `ADR-0001` (and parallel `ADR-0002`–`0007`), Research `R1`–`R6`, `docs/design/reference/visual-direction.png`  
**Priorities:** **P0** = required for "done"; **P1** = planned differentiators; **P2** = later. A (`P1`) tag on part of a `P0` feature marks that part as P1.

---

## 1. Executive Summary

- **Mission:** Build **NotEnoughNotes** ("Made by Kav1n"), an iPad-first handwriting and PDF note-taking app improving on Notability, Goodnotes, and Apple Notes without cloning them.
- **Priorities:** UI/UX quality → Apple Pencil feel → zero-data-loss reliability → feature breadth → maintainability.
- **Visual identity:** Lavender accent (`#9373D1`, light `#BCA5F2`, light-mode AA text `#7151B8`) on neutral greys (`#F9FAFB` light with `#FCFCFC` surfaces, `#101011` dark with `#202025` surfaces), dedicating > 90% of viewport to paper (`visual-direction.png` for brand and accent, `docs/design/reference/d4-chrome/` for the app chrome).
- **Delivery (ADR-0001):** Strict TypeScript/React/Vite web core shipping first as an offline-first Home Screen PWA (Stage A, P0), plus optional thin Capacitor shell (Stage B, P1, `B15`, gated on user OK) for Pencil double-tap/squeeze, haptics, edge deferral, and Keychain OAuth.
- **Zero-data-loss Drive sync (ADR-0003/0004):** Per-stroke IndexedDB commit (≤ 50 ms p95), per-page Yjs CRDTs, and automatic two-way sync to visible `NotEnoughNotes/` in the user's Drive via immutable logs and content-addressed blobs (`R1 §6`).
- **Low-latency web ink (ADR-0002):** Canvas2D tiled vector engine with 240 Hz `getCoalescedEvents()`, transient `getPredictedEvents()` wet-tip (≤ 18 ms perceived lag at 60 Hz), One Euro stabilizer, behind-ink highlighter (multiply on light pages, screen on dark), scribble-to-erase, and hold-to-snap shapes.
- **Complete P0 loop:** Fixed page sizes + 8 procedural dark-aware templates, rich typed text, image import/crop, fast PDF import and compact vector PDF export, crash-safe ink-synced audio (≤ 1 s loss), and instant search with opt-in on-device English HWR (≈ 83 MB).
- **Calm ergonomics:** Dockable, collapsible ~48–52 pt capsule toolbar, 1-tap favourite presets, Focus Mode, palm-safe customizable gestures + test pad, and `⌘/` shortcuts.
- **P1 differentiators:** +50% right margin on any page/PDF, working PDF links/outlines, Tape tool, Zoom Box, custom image/PDF templates, Quick Note, bookmarks, Smart Views, version history ("restore as copy"), `.nenbackup`, and Ink Diagnostics HUD.
- **Zero-cost privacy:** No subscriptions, paywalls, ads, telemetry, cloud AI credits, or operated servers; self-hosted fonts and on-device HWR only.

---

## 2. Vision and Product Principles

1. **Writing first, chrome second.** One tap to paper; > 90% writing area (≥ 95% Focus Mode).
2. **Calm, original UI.** Translucent floating capsules; zero competitor cloning, upsells, or AI sidebars.
3. **Never lose a stroke.** Atomic IndexedDB commit on `pointerup`, conflict-free CRDT merges, two-layer 30-day Trash.
4. **Your notes live in your Google Drive.** Visible `NotEnoughNotes/` folder, readable PDF backups, zero operated servers.
5. **No subscriptions, paywalls, or paid AI.** 100% free, open-source, on-device software.
6. **Honest iPad craft.** Respect system gestures, all Pencil tiers (incl. USB-C), WCAG 2.2 AA, and 500-page PDF memory ceilings.

---

## 3. Users and Jobs to Be Done

| Persona | Context & Hardware | Top Jobs to Be Done |
|---|---|---|
| **Maya — STEM Student** | 11" iPad + Pencil 2/Pro; 80–200 slide PDFs; portrait & Split View. | 1. Annotate slides with extra margin and tap formulas to replay lecture audio.<br>2. Organize via folders + `#exam-review` tags, search handwriting offline, study with Tape.<br>3. Never lose semester notes to crashes or sync bugs. |
| **Devon — Product / Eng Lead** | 13" iPad Pro + Pencil Pro + Magic Keyboard; meetings, spec PDFs, desktop. | 1. Mix ink, checklists, and screenshots with zero Scribble hijacks.<br>2. Mark up PDFs with working TOC/links and export compact vector PDFs.<br>3. Edit offline on flights, sync to Drive, navigate via keyboard. |
| **Sora — Visual Thinker** | iPad Pro + Apple Pencil; diagrams, flowcharts, wireframes in Dark Mode. | 1. Sketch with low lag, stabilizer, hold-to-snap shapes, dark-aware paper/ink.<br>2. Lasso mixed ink/shapes/images to transform and restyle non-destructively.<br>3. Work chrome-free in Focus Mode with 1-tap presets. |

---

## 4. Positioning and Differentiators

| Differentiator | Competitor Gap (Citation) | How We Deliver It | Feature IDs |
|---|---|---|---|
| **Two-Way Drive Sync ($0)** | Notability & Goodnotes limit Drive to one-way backup; sync loss is #1 pain point (`R1 §6, §8`; `R5 §6`). Apple Notes is iCloud-only (`R2 §1.5`). | Per-page Yjs CRDTs with immutable logs & content-addressed blobs in `NotEnoughNotes/`, plus 2-layer Trash. | `SYNC-1`–`SYNC-5` |
| **Zero Subscriptions / Cloud AI** | Incumbents charge $12–$127/yr + AI passes (`R1 §1, §6`; `R2 §2, §4`). | Free OSS stack; all features unlocked; opt-in on-device English HWR (≈ 83 MB); zero ads/telemetry. | `SRCH-2`, `APP-1`, `SET-2` |
| **Dockable Capsule + Focus** | Goodnotes dual bars eat 14–18% height; Notability pill blocks margins (`R1 §3, §6`; `R3 §5`). | ~48–52 pt capsule dockable to 4 edges, 1-tap presets, PWA toggle/radial menu, ≥ 95% Focus Mode. | `TOOL-1`–`TOOL-3` |
| **Folders + `#Tags` + Views** | Notability & Goodnotes lack `#tags` (`R1 §2, §6, §8`); Freeform lacks folders (`R2 §2.13`). | Nested folders + `#tags`, Starred, Recents, instant search, P1 Smart Views. | `LIB-1`, `LIB-3`, `LIB-5`, `SRCH-1` |
| **Custom Gestures + Test Pad** | Neither Notability nor Goodnotes lets users remap gestures (`R1 §4`; `R3 §4, §6`). | Safe defaults + Gesture Studio with live test pad + `⌘/` shortcuts. | `GEST-1`, `GEST-3`, `GEST-4` |
| **Cool Ink & Vector PDF** | Goodnotes overheats on large PDFs and bloats exports (`R1 §5, §6`; `R6 §2.2, §7`). | `rbush` + ≤ 250 MB tile LRU, idle HWR, behind-ink multiply/screen highlight, simplified Bezier PDF. | `INK-2`, `INK-3`, `PDF-1`, `PDF-2` |
| **Dark Paper + PDF Margins** | Apple Notes lacks PDF margins & page breaks (`R2 §1.5`); static templates break in Dark (`R2 §2.12`). | 8 procedural dark-aware templates (PDFs stay printed), +50% right margin, working PDF links/TOC. | `PAGE-3`, `PAGE-5`, `PDF-3` |
| **Hands-On + WCAG AA** | Carousel tutorials fail retention (`R3 §6`); `#9373D1` fails 4.5:1 on light (`R3 §7`). | Editable Welcome note, one-time tips, `#7151B8` light text accent, 44×44 pt targets, Okabe-Ito palette. | `ONB-1`, `ONB-2`, `INK-4`, `SET-1` |

---

## 5. Feature Requirements

*Verification shorthand:* **Vitest** = unit/integration/property test; **Playwright** = WebKit + Chromium E2E across 320–1366 pt iPad viewports; **iPad Check (H1/Q1/Q2/Q3)** = manual check on physical iPadOS 26/27 + Apple Pencil.

### 5.1 Library & Organization (`LIB` — Owners: `B9`, `B9b`)

> Amended 2026-12-07 (B9b/B11v rulings): the Smart Views half of `LIB-5` → `B9b`, at route `#/view/<id>`
> (ADR-0002 §4).

- **`LIB-1` — Nested Folders** (`P0` · `B9`): *As a user, I can nest folders freely so notes match my courses or projects.*
  - Playwright: Create folders ≥ 5 levels deep, navigate via breadcrumbs, rename, and move; circular moves are rejected with an inline error.
  - Vitest: Concurrent Yjs library-doc folder edits converge identically across simulated devices.
  - Playwright: At 320 pt width, sidebar collapses into an accessible slide-over drawer with ≥ 44×44 pt targets.
- **`LIB-2` — Notebooks, Covers, Views & Sort** (`P0` · `B9`): *As a user, I can create, customize, browse, sort, and manage notebooks in grid or list view.*
  - Playwright: Create a notebook with title, cover colour/style, and template; Grid and List views render accurately and persist offline.
  - Playwright: Sort deterministically by Last Modified, Created, and Title (asc/desc).
  - Playwright: Rename, Move, and Duplicate notebooks; edits to a duplicate never affect the original.
- **`LIB-3` — Tags, Starred, Recents & Search Entry** (`P0` · `B9`): *As a user, I can tag, star, reopen recent notes, and launch global search from the library.*
  - Playwright: Add/remove `#tags` on notebooks (page-level tags: `P1`); filtering by tag shows only matching items.
  - Playwright: Star/unstar updates Starred immediately; Recents orders opened notebooks most-recent-first.
  - Playwright: Library search bar (tap or `⌘F`) filters titles/tags and launches `SRCH-1`; clearing restores prior view.
- **`LIB-4` — In-App Trash & 30-Day Recovery** (`P0` · `B9`): *As a user, I can recover deleted notebooks or folders from Trash for 30 days.*
  - Playwright: Deleted notebooks/folders move to Trash showing days remaining (starting at 30) and leave active folders.
  - Playwright: Restore returns items to their original folder (or root if purged) with all content intact.
  - Playwright + Vitest: Permanent delete requires confirmation; clock test purges items > 30 days while keeping 29d 23h intact.
- **`LIB-5` — Quick Note & Smart Views** (`P1` · `B9`; Smart Views `B9b`): *As a user, I can open an instant blank note in one tap and browse auto-updating tag/date views.*
  - Playwright: Quick Note (tap or `⌘N`) opens a dated blank/default-template note in ≤ 300 ms with no modal.
  - Playwright: Smart Views filter live by tag/date/starred and auto-include new matching notes.
  - Vitest: Date/tag predicates evaluate cleanly across timezones; deleting a Smart View preserves all notes.
- **`LIB-6` — Note-to-Note `[[Links]]` & Backlinks** (`P2` · `B9`): *As a user, I can link between notes/pages and see incoming backlinks.*
  - Playwright: Tapping a `[[Notebook / Page]]` link jumps to the target with a "Back" pill and updates target "Linked Mentions".
  - Vitest: Links store stable doc/page IDs so notebook renames update labels automatically.
  - Playwright: Links to trashed targets show a clean recovery notice.

### 5.2 Pages, Paper & Templates (`PAGE` — Owner: `B4`)

- **`PAGE-1` — Fixed Page Sizes & Continuous Vertical Scroll** (`P0` · `B4`): *As a user, I can write on printable fixed sizes with smooth continuous vertical scroll.*
  - Playwright: Support A4, Letter, A5, Square, 16:9, Custom (validated positive mm/in/pt), and imported PDF page sizes.
  - Playwright: Continuous vertical scroll zooms 25%–800% and adds bottom overscroll of ≥ 35% of viewport height after the last page, keeping writing away from the glass corners.
  - Vitest: Viewport ↔ page-pt ↔ quantized coordinate transforms round-trip within < 0.01 pt across all zoom buckets.
- **`PAGE-2` — Page Manager (Thumbnails & Actions)** (`P0` · `B4`): *As a user, I can reorder, insert, duplicate, delete, or jump to pages via thumbnails.*
  - Playwright: Page Manager renders async thumbnails without blocking ink and jumps directly via "Go to page".
  - Playwright: Reorder by drag-and-drop AND accessible Move Up/Down buttons; insert, duplicate, and undoably delete pages.
  - Vitest: Page-order Yjs mutations merge cleanly across concurrent devices.
- **`PAGE-3` — Procedural Dark-Aware Paper Templates** (`P0` · `B4`): *As a user, I can customize vector paper templates per page that adapt to dark paper while PDFs stay printed.*
  - Playwright: Render Blank, Lined (narrow/college/wide), Grid, Dot, Cornell, Isometric, Music Staff, and Planner vector-sharp at 400% zoom with spacing, colour, and margin options per page.
  - Playwright: Per-notebook paper is one of D1's five papers (`docs/design/tokens.json`): `white` (Crisp White `#FFFFFF`), `ivory` (Warm Ivory `#FAF6EE`), `lavenderMist` (Lavender Mist `#F5F2FC`), `dark` (Night Slate `#222129`) or `oled` (True Black `#000000`); procedural rules use that paper's line colours, independent of the app theme.
  - Playwright: Imported PDF pages stay as printed even on dark paper (`dark`/`oled`).
- **`PAGE-4` — Custom Templates (Image / PDF)** (`P1` · `B4`): *As a user, I can save an image or PDF page as a reusable paper template.*
  - Playwright: Import any image `IMG-1` accepts, or 1 PDF page, as a named custom template, apply to pages, and verify persistence across reload.
  - Vitest: Content-addressed blob storage ensures deleting a template never breaks existing pages using it.
  - Playwright: Rejects files > 20 MB or invalid MIME with an accessible error.
- **`PAGE-5` — Expandable Right Margin (+50%)** (`P1` · `B4`): *As a user, I can widen any page or PDF slide by +50% on the right for margin notes.*
  - Playwright: Toggling "+50% Right Margin" widens standard or PDF pages to 1.5× with a subtle divider and full annotation support.
  - Playwright: Turning off expanded margin warns if annotations exist in the extended area.
  - Playwright: Vector PDF export (`PDF-2`) retains expanded width without clipping margin ink.
- **`PAGE-6` — Page Bookmarks** (`P1` · `B4`): *As a user, I can bookmark key pages and jump to them from Page Manager.*
  - Playwright: Toggle bookmarks with optional labels and jump via Page Manager Bookmarks filter.
  - Vitest: Bookmarks attach to stable page IDs and survive page reordering.
  - Playwright: Removing a bookmark updates indicators immediately.
- **`PAGE-7` — Infinite Whiteboard Pages** (`P2` · `B4`): *As a user, I can insert unbounded 2D whiteboard pages inside a notebook.*
  - Playwright: Insert a Whiteboard page into a paged notebook and pan/write freely beyond initial bounds.
  - Playwright: Zoom-to-content frames all strokes cleanly alongside fixed pages.
  - Playwright: PDF export scales or tiles Whiteboard content without arbitrarily slicing strokes.

### 5.3 Ink, Highlighter, Erasers, Stabilizer & Colours (`INK` — Owners: `B1a`, `B1b`, `B3`, `B3x`, `B3e`, `B12`)

> Amended 2026-12-06 (A4 F8): split the retired single ink owner into `B1a` (pure ink math), `B1b` (engine), `B3` (tools and P0 E2E) and `B12` (scribble).
> Amended 2026-12-07 (wave-3b amendments, B3x scope, X10): `INK-7` and `INK-8` move from `B3` to `B3x`; `INK-10`
> (`P2`) moves to `B3e`, scheduled after wave 3b.

`B1a` and `B1b` ship the unit and engine tests; `B3` (`INK-1`/`2`/`3`/`5`) and `B12` (`INK-6`) own completion of the P0 end-to-end tests.

- **`INK-1` — Core Pens (Ballpoint, Fountain, Fineliner)** (`P0` · `B1a`, `B1b`, `B3`): *As a writer, I get Ballpoint, Fountain, and Fineliner pens responding to pressure, tilt, and nib angle.*
  - Vitest: Distinct width profiles for Ballpoint (mild pressure), Fountain (pressure + azimuth/barrel-roll nib angle), and Fineliner (uniform width).
  - Vitest: Active `pointerType === 'pen'` with `pressure === 0` (USB-C Pencil, `R4a §1`) falls back to `0.5` + velocity width.
  - Playwright + iPad Check (Q1/H1): WebKit golden snapshots verify crisp outlines at 1×/4×; real iPad confirms pressure, tilt, and azimuth.
- **`INK-2` — Stabilizer & Wet-Ink Rendering** (`P0` · `B1a`, `B1b`, `B3`): *As a writer, I can tune smoothing and see crisp ink under my tip with minimal lag.*
  - Playwright: Stabilizer slider (0%–100%, One Euro) measurably reduces lateral variance on synthetic jittered strokes.
  - Vitest: Ingests `getCoalescedEvents()` (falling back to `[event]` on WebKit Bug 284852) and draws `getPredictedEvents()` transiently without persisting predicted points.
  - Playwright + iPad Check (Q1): Wet ink appears same frame; per-event JS ≤ 4 ms p95; perceived lag ≤ 18 ms at 60 Hz on 240 fps video.
- **`INK-3` — Chisel Highlighter (Behind Ink & Snap)** (`P0` · `B1a`, `B1b`, `B3`): *As a reader, I can highlight beneath ink without muddying strokes and snap straight lines on hold.*
  - Playwright: Dedicated under-ink layer blends `multiply` on light pages and `screen` on dark pages, chosen by the page's own background (paper mode, or a PDF page's measured luminance) and never by the app theme; ink stays crisp and overlapping passes never muddy.
  - Playwright: Holding ~450 ms snaps highlighter to a straight chisel line (0°/90° lock within ±5°).
  - Vitest: Non-zero `twist`/barrel roll rotates chisel nib angle accurately.
- **`INK-4` — Colour Palette, Custom Colours & Dark Ink** (`P0` · `B3`): *As a user, I can pick curated or custom ink colours that adapt legibly on dark paper.*
  - Playwright: Pick from the curated palette, the Okabe-Ito colourblind-safe preset, or saved custom swatches (hex input or OKLCH picker, D1 `ColorPicker`).
  - Playwright: Switching Light ↔ Dark paper adapts ink luminance to ≥ 4.5:1 contrast while preserving hue.
  - Vitest: Dark-paper adaptation is deterministic and non-destructive to stored canonical colour.
- **`INK-5` — Stroke & Precise (Partial) Erasers** (`P0` · `B1a`, `B3`): *As a writer, I can erase whole strokes or split partial segments cleanly with adjustable size.*
  - Playwright: Stroke mode deletes intersected strokes and the size slider updates hit radius; (`P1`) Highlighter-only filter and Auto-deselect-on-lift toggles work cleanly; Auto-deselect-on-lift ("Return to previous tool after lifting") is **on by default** (owner decision 2026-12-08), so an eraser stroke returns to the previous tool at pen-up until the user turns it off.
  - Playwright: Precise mode splits strokes cleanly along capsule path preserving style/audio timestamps.
  - Vitest: `rbush` updates accurately on delete/split; Undo (`HIST-1`) restores exact prior strokes.
- **`INK-6` — Scribble-to-Erase Gesture** (`P0` · `B12`): *As a writer, I can scratch out mistakes with any pen without switching tools.*
  - Vitest + Playwright: Rapid scribble (≥ 3 reversals in 700 ms over ink) erases intersected strokes and discards the scribble; 1 Undo restores them.
  - Vitest: Cursive corpus (`m`, `w`, `t`-crosses, underlines) triggers 0 false-positive erases.
  - Playwright: Enabled by default; disabling in Settings turns it off immediately.
- **`INK-7` — Active-Recall Tape Tool** (`P1` · `B3x`): *As a student, I can mask terms with tap-to-reveal Tape
  strips for self-testing.*
  - Playwright: Draw opaque Tape strips; finger tap toggles reveal/hide; page menu offers Reveal/Hide All.
  - Playwright: Eraser and Lasso manipulate Tape without harming underlying ink.
  - Vitest: Tape state persists cleanly in page Yjs doc.
- **`INK-8` — Zoom Box Writing** (`P1` · `B3x`): *As a writer, I can write neatly in a magnified auto-advancing strip.*
  - Playwright: Writing in docked magnified Zoom Box renders accurately inside the page target box.
  - Playwright: Reaching the right auto-advance zone shifts the target frame right; Return wraps to next line.
  - Playwright: Closing restores full canvas height.
- **`INK-9` — Ink Diagnostics HUD** (`P1` · `B1b`, `B12`): *As a tester, I can toggle a hidden HUD showing Hz, coalesced/predicted counts, and tile MB.*
  - Playwright: Hidden by default; displays live `rAF` Hz, coalesced/predicted counts, JS ms, pen telemetry, and tile MB.
  - Playwright: Uses `pointer-events: none` so it never intercepts input.
  - iPad Check (Q1): Verified live on real iPad without Web Inspector.
- **`INK-10` — Sticker / Element Library** (`P2` · `B3e`): *As a visual thinker, I can save grouped ink/shapes as
  reusable stamps.*
  - Playwright: Save a lassoed group into Elements and stamp an editable copy onto another notebook.
  - Playwright: Deleting an element leaves existing stamped copies intact.
  - Vitest: Element library serializes and syncs via Drive (`SYNC-2`).
- **`INK-11` — Dashed and Dotted Lines** (`P2` · `C6`): *As a note-taker, I can draw ballpoint and fineliner lines
  dashed or dotted, freehand or snapped.*
  - Playwright: Pen popover line style draws dashed and dotted fineliner strokes.
  - Playwright: The More menu changes a selection's line style, by keyboard too, and Undo restores.

### 5.4 Lasso & Selection (`SEL` — Owners: `B3s`, `B10`)

> Amended 2026-12-07 (wave-3a amendments, S3): lasso and selection moved from `B3` to `B3s` (split task).

- **`SEL-1` — Freeform Mixed-Media Lasso & Transform** (`P0` · `B3s`): *As a user, I can freeform-lasso ink, text boxes, and images to move, resize, rotate, recolour, and re-weight them.*
  - Playwright: Freeform loop selects ink (≥ 60% of its stroke length inside, or any hit for dots), text boxes, and images inside one transform box; (`P1`) type-filter pills exclude unchecked types.
  - Playwright: Drag moves, handles resize/rotate, and style controls recolour/re-weight selected ink without corrupting text/images.
  - Vitest: Committed transforms update `rbush` and revert in one Undo step (`HIST-1`).
- **`SEL-2` — Selection Clipboard, Duplicate & Delete** (`P0` · `B3s`): *As a user, I can cut, copy, paste, duplicate, or delete selections across pages and notebooks.*
  - Playwright: Selection bar and `⌘X`/`⌘C`/`⌘V`/`⌘D`/`Backspace` cut, copy, paste (same page, other page, other notebook), duplicate, and delete cleanly.
  - Playwright: Copy also places transparent PNG onto system clipboard.
  - Playwright: Cross-notebook paste preserves referenced image blobs cleanly.
- **`SEL-3` — Convert Handwriting to Text** (`P0` · `B10`): *As a user, I can convert lassoed handwriting into an editable typed text box on-device.*
  - Playwright: With the English HWR model installed (`SRCH-2`), the lasso action "Convert to Text" (action hook from `B3s`) replaces lassoed ink with a `TXT-1` box at ink bounds; Undo restores original ink.
  - Playwright: Without the model, the action offers the opt-in English model download (≈ 83 MB, non-blocking) instead of converting.
  - Playwright: Conversion makes zero network requests offline.

### 5.5 Shapes (`SHP` — Owners: `B3`, `B3s`)

> Amended 2026-12-07 (wave-3a amendments, S3): `B3` owns snapping and the Shape tool; lasso, transforms and the
> (`P1`) vertex handles on selected snapped shapes are `B3s`'s.

- **`SHP-1` — Hold-to-Snap Shapes** (`P0` · `B3`): *As a user, I can pause briefly at stroke end to snap clean geometric shapes without changing tools.*
  - Vitest + Playwright: Pausing ~450 ms (< 4 pt drift) snaps **line**, **polyline**, **triangle**, **rectangle/square**, **ellipse/circle**, and **polygon** (4–8 corners).
  - Playwright: Dragging before lifting adjusts size/angle (0°/45°/90° lock within ±5°) with a subtle flash confirmation.
  - Playwright: First Undo restores raw ink; second Undo removes the stroke.
- **`SHP-2` — Shape Tool & Ink-Native Editing** (`P0` · `B3`, `B3s`): *As a diagrammer, I can draw instant snapped shapes styled and editable as ink.*
  - Playwright: Shape tool snaps supported shapes immediately on `pointerup` with no pause.
  - Playwright: Snapped shapes retain active pen style (type/colour/width) and support lasso, recolour, resize, and erase.
  - Playwright: Snapped shapes export as vector paths (`PDF-2`); (`P1`) selected snapped shapes expose draggable vertex handles.
- **`SHP-3` — Ink-Native Arrows** (`P2` · `C3`): *As a diagrammer, I can snap one-stroke arrows and add or remove
  arrowheads on lines, and they stay ink.*
  - Playwright: Shape tool snaps a one-stroke arrow on `pointerup`; hold-to-snap snaps an arrow and drag-adjust moves
    its tip.
  - Playwright: More menu toggles start and end arrowheads, by keyboard too, and Undo restores; dragging an arrow's tip
    handle re-aims its head.
- **`SHP-4` — Closed-Shape Fill** (`P2` · `C6`): *As a diagrammer, I can fill a snapped closed shape with a soft wash of
  its ink colour.*
  - Playwright: Auto-fill fills a snapped rectangle and the Fill switch removes it with Undo.
  - Playwright: A tap inside a filled shape selects it and erasing inside it erases nothing; a filled dashed shape keeps
    its look on Night Slate paper and after a reload.

### 5.6 Typed Text (`TXT` — Owner: `B5`)

- **`TXT-1` — Floating Text Boxes & Rich Formatting** (`P0` · `B5`): *As a user, I can place formatted text boxes with headings, lists, and checkboxes anywhere on a page.*
  - Playwright: Place, move, and resize text boxes; apply Bold (`⌘B`), Italic (`⌘I`), Underline (`⌘U`), Strikethrough, H1–H3, bulleted/numbered/check lists (interactive checkboxes), note face (Inter, Newsreader, JetBrains Mono, Patrick Hand), font size, and colour.
  - Playwright: Crisp across 25%–800% zoom, adapts neutral colour on Dark paper (`PAGE-3`), exports selectable PDF text (`PDF-2`).
  - Vitest: Text box content is a `Y.XmlFragment` bound with `@tiptap/y-tiptap`; concurrent edits merge cleanly across devices.
- **`TXT-2` — Scribble Isolation & Keyboard Focus** (`P0` · `B5`): *As an iPad user, I can type or Scribble inside focused text boxes without Scribble hijacking nearby ink.*
  - Playwright: During ink/eraser/lasso modes, unfocused text boxes omit `contenteditable` and set `pointer-events: none` (`R4a §4`).
  - Playwright: Focused text boxes suspend bare tool shortcuts (`P`/`H`/`E`/`L`/`S`/`T`/`X`/`R`/`[`/`]`/`1`–`9`) and yield 3-finger text gestures to iPadOS.
  - iPad Check (H1): Writing 10 pt from an unfocused box draws ink; writing inside a focused box uses Scribble normally.
- **`TXT-3` — Inline Math Eval & Ink-to-LaTeX** (`P2` · `B5`): *As a student/engineer, I can evaluate inline math and convert handwritten formulas to LaTeX on-device.*
  - Vitest + Playwright: Typing `24 * 15 =` offers deterministic offline inline result (`360`).
  - Playwright: Lassoed math ink converts to editable KaTeX via opt-in local model.
  - Playwright: Equations export cleanly to vector PDF (`PDF-2`).

### 5.7 Images (`IMG` — Owner: `B6`)

- **`IMG-1` — Image Insertion (Files, Photos, Paste, Drop)** (`P0` · `B6`): *As a user, I can add images from Files/Photos, clipboard, or Split View drag-and-drop.*
  - Playwright: Insert any image `createImageBitmap` can decode (PNG, JPEG, WebP, HEIC where Safari decodes it, GIF as its first frame; no SVG in P0) via file picker, `⌘V`/Paste, and HTML5 drag-and-drop.
  - Vitest: Re-encoded on import (EXIF/location data stripped, longest side ≤ 4096 px), then stored once as content-addressed `sha256` blobs (deduplicated) and synced via Drive (`SYNC-2`).
  - iPad Check (H1): Split View drag-and-drop from Photos/Safari drops at pointer coordinates; picker works offline.
- **`IMG-2` — Image Transform & Non-Destructive Crop** (`P0` · `B6`): *As a user, I can move, resize, rotate, and non-destructively crop images on any page.*
  - Playwright: Move, proportional/free resize, rotate, duplicate, and undoably delete images.
  - Playwright: Rectangular Crop trims display and PDF export (`PDF-2`) while preserving original bounds on re-crop.
  - Playwright: Ink composites cleanly above images; (`P1`) bring-forward/send-backward z-order controls reorder images.

### 5.8 PDF Import, Annotation & Export (`PDF` — Owner: `B7`)

> Amended 2026-12-06 (A4 F9): `PDF-2` size budget is ≤ 180 KB per 1,000 variable-width strokes (≤ 60 KB per 1,000 uniform-width strokes).

> Amended 2026-12-08 (B7 R9): pencil strokes export as their full outline with grain holes (B1p) and sit outside the
> `PDF-2` stroke budget, like images, font subsets and raster pages; B7 reports their sizes for Q1.

> Amended 2026-12-09 (owner decisions 1A, 2A): pencil strokes export as a solid soft stroke by default, without
> grain holes; the grain stays in the code as a later option with no UI yet. Follow-up B7f writes the
> constant-width pens as stroked centrelines and simplifies outlines more coarsely, measures, and then replaces the
> stroke budget above with the measured sizes; until then B7 reports its measured sizes against it.

> Amended 2026-12-09 (B7f, owner decision 1A): the `PDF-2` stroke budget is now B7f's measured one: ≤ 520 KB per
> 1,000 variable-width strokes (ballpoint, fountain pen) and ≤ 360 KB per 1,000 uniform-width strokes (fineliner,
> highlighter), on top of ≤ 2× the source PDF; pencil strokes stay outside it (B7 R9). Before B7f the export
> measured 874.28 KB and 707.05 KB per 1,000 strokes against the old 180 KB and 60 KB (Q1).

> Amended 2026-12-09 (B7f follow-up 2): the `PDF-2` stroke budget is measured per mix on a named reference corpus,
> as (file bytes − the bytes of the same pages without strokes) ÷ strokes, over 1,000 strokes on 4 blank pages per
> mix. The variable-width mix is ballpoint 70 % and fountain pen 30 % (≤ 520 KB per 1,000 strokes); the
> uniform-width mix is fineliner 70 % and highlighter 30 % (≤ 360 KB per 1,000 strokes). The budget applies to each
> mix, not to each pen. The reference corpus is `generateStrokeData` (seed 0x5101, 4 pages × 250 strokes per mix, as
> in `src/test/bench/pdf.bench.ts`) until a recorded corpus replaces it: Apple Pencil on iPad at 240 Hz, at least
> 1,000 strokes per pen of print and cursive, committed under 1 MB, with its statistics (samples per stroke, ink
> length, turn per sample) documented. B7f's per-pen rows stay as regression guards. On this corpus train 11
> measures 674.4 KB and 452.1 KB per 1,000 strokes; B7g refits filled outlines to bring both mixes within budget.

- **`PDF-1` — PDF Import & Lossless Annotation** (`P0` · `B7`): *As a user, I can import PDFs quickly as notebooks or inserted pages and annotate them with every tool.*
  - Playwright: Import as "New Notebook" or "Insert at page N"; Page 1 of a 100-page PDF renders ≤ 2.0 s while remaining thumbnails/text index in background.
  - Playwright: Every pen, highlighter, eraser, lasso, shape, text box, and image works over PDFs; PDF text stays sharp at 400% zoom and uninverted in Dark Mode (`PAGE-3`).
  - Playwright + iPad Check (Q1/H1): Password-protected PDFs ask for the password on import, keep it in memory only (never stored or synced) and ask again in a new session or on another device; corrupt PDFs fail cleanly; 500-page scroll stays ≤ 250 MB tiles with 0 Jetsam kills.
- **`PDF-2` — Compact Vector PDF Export & Share** (`P0` · `B7`): *As a user, I can export a notebook or page range as a compact searchable vector PDF via Share Sheet.*
  - Playwright + Vitest: Export whole notebook or page range; parsed PDF confirms **vector** ink paths, highlights in each page's blend mode (`INK-3`), searchable text (typed text is real, selectable text in embedded subsets of the note fonts; glyphs no font covers are rasterised at 300 dpi), pages of password-protected PDFs rasterised at 300 dpi unless the PDF library can decrypt them (`B7` checks), and size ≤ 2× source PDF + ≤ 520 KB per 1,000 variable-width strokes (≤ 360 KB per 1,000 uniform-width strokes; images, font subsets, rasterised pages and pencil strokes excluded; outline method in ADR-0005 §3; the constant is `PDF_SIZE_BUDGET`).
  - Playwright: Export defaults to WYSIWYG; a "Print-friendly" option exports white paper, light-paper ink colours and light template lines ((`P1`) "Include paper lines" toggle); when export finishes, the sheet offers **Share** (`navigator.share` with the file, where supported) and **Save** (download) as a second step, because sharing needs a fresh tap.
  - iPad Check (H1): Exported PDF renders razor-sharp vector ink in Apple Files/Preview at 800% zoom.
- **`PDF-3` — Interactive PDF Links & Outline** (`P1` · `B7`): *As a textbook/planner user, I can tap PDF links and navigate via the PDF TOC outline.*
  - Playwright: Finger-tapping internal PDF links jumps to target page even in Pen mode, with a "Back" pill.
  - Playwright: External links open safely (`rel="noopener"`).
  - Playwright: Page Manager Outline tab displays multi-level PDF TOC and jumps accurately.

### 5.9 Audio Recording & Synced Replay (`AUD` — Owner: `B8`)

> Amended 2026-12-07 (wave-3b amendments, B8 A1): `AUD-3` is `P2` backlog with no owner; `B8` neither blocks nor
> waits on `B10`.

- **`AUD-1` — Crash-Safe Audio Recording** (`P0` · `B8`): *As a user, I can record while writing knowing a crash loses at most ~1 second.*
  - Playwright: Record, pause, resume, stop, rename, and delete multiple recordings per notebook.
  - Vitest + Playwright: Flushes ~1 s chunks (`timeslice = 1000 ms`) to local storage; simulated crash recovers playable audio up to ≤ 1 s before termination.
  - Playwright: Holds Screen Wake Lock while recording; background suspension saves cleanly and notifies on return.
- **`AUD-2` — Ink-Synced Playback & Tap-to-Seek** (`P0` · `B8`): *As a reviewer, I can watch ink highlight during playback or tap ink to jump to that moment.*
  - Vitest: Strokes written during recording store `recordingId`, `tStart` (ms), and per-point `dt`.
  - Playwright: Playback progressively highlights ink in sync with audio; offers scrubber, ±15 s skip, and speeds `0.5×`, `0.75×`, `1×`, `1.25×`, `1.5×`, `2×`.
  - Playwright: Tapping a recorded stroke seeks immediately to `max(0, tStart - 2000 ms)` (2 s lead-in).
- **`AUD-3` — On-Device Audio Transcription** (`P2` · backlog): *As a user, I can transcribe recordings locally so
  spoken words are searchable offline.*
  - Playwright: Opt-in local speech model transcribes stored audio in a Web Worker with zero network calls.
  - Playwright: Transcript words link to timestamps and index into `SRCH-1`.
  - Playwright: Model download/delete managed cleanly in Settings (`SET-2`).

### 5.10 Search & Handwriting Recognition (`SRCH` — Owner: `B10`)

- **`SRCH-1` — Unified Instant Search & Highlights** (`P0` · `B10`): *As a user, I can search titles, tags, typed text, PDF text, and handwriting and jump to highlighted hits.*
  - Playwright: Global and in-note (`⌘F`) search matches titles, tags, typed text, PDF text, and HWR with prefix + fuzzy tolerance.
  - Vitest (benchmark): Querying 10,000 MiniSearch pages updates results in ≤ 150 ms per keystroke (p95).
  - Playwright: Selecting a hit jumps to the page, highlights matched bboxes/strokes, and supports `⌘G`/`⇧⌘G` next/prev.
- **`SRCH-2` — Opt-In On-Device English HWR (≈ 83 MB)** (`P0` · `B10`): *As a user, I can opt in to download a local English HWR model so handwriting stays private and searchable.*
  - Playwright: Zero model bytes download until explicit opt-in in Settings (`SET-2`) or HWR prompt; shows ≈ 83 MB size, progress, cancel, and delete.
  - Playwright (network audit): Model files come only from our own origin (never `huggingface.co`) and are runtime-cached, never precached; once cached, line segmentation, inference, and indexing emit zero network requests.
  - Vitest + Playwright: The in-house TrOCR pipeline on `onnxruntime-web` (ADR-0005 §6) runs debounced on idle in a Web Worker over changed lines only, keeping ink JS ≤ 4 ms p95.

### 5.11 Google Drive Sync, Backup, Trash & Versions (`SYNC` — Owners: `B2`, `B11`, `B11w`, `B11v`, `B11e`)

> Amended 2026-12-06 (A4 F12): `SYNC-1` requests `navigator.storage.persist()` asynchronously after first render, and again from Settings.
> Amended 2026-12-06 (A4 additional 2): `SYNC-3` indicator states are Off, Syncing, Synced, Offline, Reconnect and Error (ADR-0004 §14).
> Amended 2026-12-07 (B11 rulings): `SYNC-2`/`SYNC-3` rows on UI, sign-in or push-on-hide wiring → `B11w`.
> Amended 2026-12-07 (B11 rulings): `SYNC-4`, `SYNC-5`, `SYNC-6` → `B11v` (versions and backups, after `B11w`).
> Amended 2026-12-07 (B11w rulings): the `SYNC-3` "Export PDF Backups" check → `B7`; `B11w` shows its Settings
> row only while `B7`'s exporter is registered.
> Amended 2026-12-07 (B9b/B11v rulings): `SYNC-6` → backlog task `B11e`; `B11v` keeps `SYNC-4` and `SYNC-5`.

- **`SYNC-1` — Crash-Safe Local-First Persistence** (`P0` · `B2`): *As a writer, I want every finished stroke committed locally before any network sync.*
  - Vitest (benchmark + crash injection): Finished strokes commit to IndexedDB (`ops`) in ≤ 50 ms p95 on `pointerup`; crashing at any boundary loses at most the single in-progress stroke and replays ops idempotently on restart.
  - Vitest: WebKit IndexedDB `UnknownError`/`InvalidStateError` triggers automatic reopen-and-retry without op loss.
  - Playwright: Requests `navigator.storage.persist()` asynchronously at launch after first render, offers it again from Settings, and displays status in Settings (`SET-2`) (ADR-0003 §5).
- **`SYNC-2` — Google Sign-In & Two-Way Drive Sync** (`P0` · `B11`, `B11w`): *As a user, I want everything synced conflict-free to visible `NotEnoughNotes/` in my own Drive.*
  - Vitest (`B11`; Fake Drive v3 + `fast-check`, `Q3`): Multi-device offline edits under faults (5xx, 429, duplicate creates, stale lists, truncated downloads) converge bit-identically with **0 lost strokes** and verified `sha256` hashes.
  - Vitest (`B11`): Uses non-sensitive `drive.file` scope and the layout `NotEnoughNotes/README.txt` (explains the folder; includes "Made by Kav1n"), `NotEnoughNotes/Exports/` (human-readable PDF exports) and `NotEnoughNotes/sync/v1/{devices,log,snap,blobs}` (machine data, not for manual editing); immutable/single-writer files only; refuses writes to newer `schemaVersion` ("Update app to sync").
  - Playwright (`B11w`): Google Sign-In (redirect-based Google OAuth with `drive.file` scope in the PWA and desktop browsers; `ASWebAuthenticationSession` + PKCE in the native shell, `APP-2`) syncs folders, notebooks, tags, blobs, and audio automatically.
- **`SYNC-3` — Quiet Status, Reconnect & Recovery** (`P0` · `B11`, `B11w`): *As a user, I want quiet sync status, non-modal reconnect, 2-layer Trash, and PDF backup exports.*
  - Playwright (`B11w`): Quiet indicator shows one of six states, `Off` / `Syncing` / `Synced` / `Offline` / `Reconnect` / `Error` (ADR-0004 §14); popover shows account, last sync, and pending count; per-notebook problems (quarantined, or read-only because of a newer schema) are badges on that notebook's card and row plus one problem row in the popover, never a seventh state.
  - Playwright (`B11w`): The PWA access token lasts 1 hour and there is no refresh token; silent renewal is a top-level `prompt=none` redirect run only at a safe idle moment (changes waiting to upload, no pen/finger contact, no recording, no focused text box, all local writes flushed); otherwise a non-modal "Reconnect" chip appears; writing is never blocked and local saving never depends on sign-in.
  - Vitest (`B11`, engine) + Playwright (`B11w`, UI): Permanent Trash purge soft-trashes remote Drive files
    (`trashed: true`) first.
  - Playwright (`B7`): "Export PDF Backups" writes readable vector PDFs locally or to `NotEnoughNotes/Exports/`.
    `B11w` shows the Settings row only while `B7`'s exporter is registered.
- **`SYNC-4` — Version History ("Restore as Copy")** (`P1` · `B11v`): *As a user, I can restore an older snapshot as a new copy without losing current edits.*
  - Vitest: Compaction keeps latest + daily/weekly/monthly snapshots without deleting uncovered logs.
  - Playwright: Version History lists snapshots; "Restore as Copy" creates an independent restored notebook leaving the current one intact.
  - Playwright: Works offline for cached snapshots and fetches remote snapshots cleanly online.
- **`SYNC-5` — Full Local Backup (`.nenbackup`)** (`P1` · `B11v`): *As a user, I can export and re-import my entire library locally as a portable archive.*
  - Playwright + Vitest: `.nenbackup` exports all notebooks, folders, tags, media, and audio with integrity checksums.
  - Vitest: Importing into empty or populated libraries restores 100% cleanly without duplicating IDs.
  - Playwright: Corrupt `.nenbackup` files abort safely before mutating IndexedDB.
- **`SYNC-6` — Optional End-to-End Encryption** (`P2` · `B11e`, backlog): *As a user, I can opt in to encrypt synced Drive files client-side with a passphrase.*
  - Vitest: AES-256-GCM (random IV/file, PBKDF2-SHA256 ≥ 600k) ensures zero plaintext uploads.
  - Playwright: Opt-in requires explicit acknowledgement that lost passphrases cannot be recovered.
  - Vitest: Wrong passphrase fails cleanly without corrupting local data.

### 5.12 Undo & Redo (`HIST` — Owner: `B2`)

- **`HIST-1` — Deep Per-Notebook Local Undo & Redo** (`P0` · `B2`): *As a user, I can undo/redo ≥ 500 local steps without ever undoing remote synced edits.*
  - Vitest: Maintains ≥ 500 discrete steps per open notebook across ink, erase, shapes, lasso, text, images, and page edits.
  - Vitest (sync isolation): Local-origin `Y.UndoManager` never reverts remote changes merged via Google Drive (`SYNC-2`).
  - Playwright: Gestures (`GEST-1`), toolbar buttons, and `⌘Z`/`⇧⌘Z` behave identically with disabled states and VoiceOver live announcements.

### 5.13 Toolbar, Presets & Customization (`TOOL` — Owner: `B3`)

> Amended 2026-12-07 (wave-3a amendments, B3-6): in `TOOL-1`, "collapsible" means Focus Mode (`TOOL-2`); in
> `TOOL-2`, the contextual bars are `B3s`'s selection bar and `B5`'s text format bar, each tested by its owner.

- **`TOOL-1` — Floating, Dockable, Collapsible Capsule** (`P0` · `B3`): *As an iPad user, I want a slim ~48–52 pt floating toolbar dockable to any edge to maximize writing space.*
  - Playwright: Translucent capsule (~48–52 pt tall horizontal; slim rail vertical) with ≥ 44×44 pt targets, dockable to Top/Bottom/Left/Right and collapsible.
  - Playwright: Clears top-left 72×44 pt window controls and all 20 pt perimeter edge bands (`GEST-1`).
  - Playwright: Zero clipping across 320, 507, 744, 834, 1024, and 1366 pt widths (overflow below 507 pt).
- **`TOOL-2` — Presets, Reordering, Context Bars & Focus** (`P0` · `B3`): *As a user, I want 1-tap favourite tool combos, custom tool order, contextual bars, and Focus Mode.*
  - Playwright: Save/edit/reorder/delete favourite presets (tool + colour + width + stabilizer) accessible in 1 tap (and keys `1`–`9`); reorder/hide toolbar tools persisted.
  - Playwright: Contextual bars anchor near active selections clamped inside safe viewport bounds.
  - Playwright: Focus Mode (1-tap or `⌘.`; (`P1`) stationary 4-finger tap, off by default) leaves only a 44×44 pt exit puck (≥ 95% canvas).
- **`TOOL-3` — PWA Previous-Tool Toggle & Radial Palette** (`P0` · `B3`): *As a PWA user without Pencil double-tap/squeeze, I want an instant previous-tool toggle and radial palette.*
  - Playwright: 1-tap Previous Tool toggle swaps immediately between current and prior tool.
  - Playwright: Long-press opens a clamped 6-slot radial palette at pointer coordinates for 1-gesture preset/tool switching.
  - Playwright: Both controls are fully keyboard- and VoiceOver-accessible.

### 5.14 Touch, Apple Pencil & Keyboard Gestures (`GEST` — Owners: `B12`, `B15`)

- **`GEST-1` — Calibrated Touch Gestures & Palm-Safe Scroll** (`P0` · `B12`): *As an iPad user, I can undo, redo, zoom, pan, and scroll by touch without palm misfires or edge clashes.*
  - Vitest: State machine enforces 2-finger tap Undo (≤ 240 ms, ≤ 12 pt slop, 75 ms debounce), 3-finger tap Redo (`maxConcurrentFingers === 3`), 2-finger hold Undo and 3-finger hold Redo (600 ms delay / 120 ms repeat), pinch zoom, 2-finger pan, and long-press context menu; all numbers are tunable defaults (ADR-0006).
  - Vitest + Playwright: 1-finger drag defaults to **Scroll** (`Scroll`/`Draw`/`Nothing` in Settings) guarded by the palm shield: palm contact-size reject and post-pen touch lockout (thresholds per ADR-0006), a 50 ms grazing buffer (default, tunable; ADR-0006), and `pointercancel` corner rollback.
  - Playwright: Zero interactive controls or app triggers inside the 20 pt perimeter band on all four edges.
- **`GEST-2` — Apple Pencil Telemetry, Hover & Barrel Roll** (`P0` · `B12`): *As an Apple Pencil user, I get pressure, tilt, hover previews, palm rejection, and barrel roll where exposed.*
  - Vitest + Playwright: Ingests pressure, float `altitudeAngle`/`azimuthAngle`, sub-pixel coords, and `twist` (nib rotation); renders toggleable hover preview on `pointermove` (`buttons === 0`).
  - Vitest: USB-C Pencil `pressure === 0` uses synthetic velocity width (`INK-1`).
  - iPad Check (H1): Resting palm produces zero stray strokes or viewport jumps; hover tracks Pencil cleanly.
- **`GEST-3` — Gesture Customization & Test Pad** (`P0` · `B12`): *As a user, I can customize touch/pen gestures and test changes immediately on an embedded pad.*
  - Playwright: Settings → Gestures customizes Undo/Redo taps (single/double), hold delay, 1-finger mode, scribble-to-erase, hold-to-snap delay, and (`P1`) 4-finger Focus (default off).
  - Playwright: Inline **Test Pad** reflects updated settings immediately with live confirmation badges.
  - Playwright: "Reset to Defaults" restores defaults cleanly.
- **`GEST-4` — Hardware Keyboard Shortcuts & `⌘/` Sheet** (`P0` · `B12`): *As a keyboard user, I can control tools, sizes, presets, zoom, pages, clipboard, and search with a `⌘/` cheat sheet.*
  - Playwright: Section 6.3 shortcuts (`P`/`H`/`E`/`L`/`S`/`T`, `[`/`]`, `1`–`9`, `⌘Z`/`⇧⌘Z`, zoom, pages, clipboard, search) execute on canvas and suspend bare keys in text fields.
  - Playwright: `⌘/` toggles a searchable Cheat Sheet modal (`Escape` closes).
  - Vitest: Static keymap check asserts `⌘W`, `⌘T`, `⌘Q`, and `⌘H` are never registered.
- **`GEST-5` — Native Pencil Double-Tap, Squeeze & Haptics** (`P1` · `B15`): *As a native-shell user with Pencil 2/Pro, I get hardware double-tap, squeeze radial palette, haptics, and edge deferral.*
  - Vitest (mocked `PlatformBridge`): Native `pencilTap`/`pencilSqueeze` execute configured action (Eraser / Previous / Radial at `hoverPose`) and emit `triggerCanvasHaptic` on snap.
  - Vitest: Falls back cleanly to `TOOL-3` when native bridge is absent.
  - iPad Check (H1, Stage B): Double-tap, squeeze, Pencil Pro haptics, and bottom-edge deferral verified on physical iPad.

### 5.15 Onboarding & Tutorial (`ONB` — Owner: `B13`)

- **`ONB-1` — Hands-On Interactive Welcome Notebook** (`P0` · `B13`): *As a new user, I learn writing and gestures by doing on a real editable notebook instead of slides.*
  - Playwright: Clean first run opens an editable "Welcome to NotEnoughNotes" notebook (zero lorem) with 5 interactive exercises (write, 2-/3-finger undo/redo, scribble-to-erase, hold-to-snap shape, pinch zoom) that check off live.
  - Playwright: Persistent "Skip & Start Writing" button exits anytime; Welcome notebook remains reopenable in Settings.
  - Playwright: All exercises pass `Q2` accessibility checks with keyboard/single-pointer parity (freehand writing is the WCAG 2.1.1 path-dependent exception).
- **`ONB-2` — Contextual Non-Intrusive Tips** (`P0` · `B13`): *As a user, I see brief one-time hints at the right moment without ever interrupting a stroke.*
  - Playwright: Repeated Undo button taps or first keyboard input trigger a one-time dismissible pill tip ("2-finger tap to Undo", "Press ⌘/ for shortcuts").
  - Playwright: Tips never appear mid-stroke (`pointerdown` → `pointerup`) or while recording audio.
  - Playwright: Settings toggle disables all tips permanently.

### 5.16 Settings & Themes (`SET` — Owner: `B13`)

- **`SET-1` — Appearance, Themes & Writing Defaults** (`P0` · `B13`): *As a user, I can configure System/Light/Dark themes, Pencil/touch, gestures, toolbar, and template defaults.*
  - Playwright: Appearance switches `System` / `Light` (`#F9FAFB`) / `Dark` (`#101011`/`#202025`), updating `theme-color` and WCAG AA contrast (`#7151B8`/`#BCA5F2`) across reload.
  - Playwright: Covers Pencil & touch, Gestures (`GEST-3`), Toolbar (`TOOL-2`), and default new-notebook size/template/paper.
  - Playwright: In-app "Reduce transparency" toggle switches chrome to tinted, opaque surfaces immediately; (`P1`) Left/Right-handedness toggle applies cleanly.
- **`SET-2` — Sync, Storage Persistence, HWR & About** (`P0` · `B13`): *As a user, I can inspect Drive sync, storage quota/`persist()`, HWR download, licenses, and About.*
  - Playwright: Sync & Storage shows Drive status (`SYNC-3`), `storage.estimate()` usage/quota, `storage.persisted()` badge (`Protected` vs `May be cleared`), and Home Screen install tip in browser tabs.
  - Playwright: HWR section shows ≈ 83 MB English model status, Download/Cancel/Delete, and "Runs 100% on-device" note.
  - Playwright: About shows **"NotEnoughNotes"**, **"Made by Kav1n"**, version, and Open-Source Licenses viewer.

### 5.17 App Shell, Install, Offline, Branding & Splash (`APP` — Owners: `B14`, `B15`)

- **`APP-1` — Installable Offline PWA, Updates & Splash** (`P0` · `B14`): *As an iPad user, I can install to Home Screen, work offline, see a calm splash, and never lose a stroke to updates.*
  - Playwright: Valid `manifest.webmanifest` (`display: "standalone"`) and Service Worker precaching shell/fonts/icons while bypassing Google APIs; offline cold start reaches Library ≤ 1.5 s with full local authoring.
  - Playwright: Waiting Service Worker never calls `skipWaiting()` or reloads mid-stroke or during audio recording; prompts quietly only when idle.
  - Playwright: Cold boot renders themed splash (`#F9FAFB`/`#101011`) with lavender mark, **"NotEnoughNotes"**, and subtle **"Made by Kav1n"** (honoring Reduced Motion).
- **`APP-2` — Optional Thin Native Shell (Capacitor)** (`P1` · `B15`): *As an opt-in user after Stage A, I can install a thin native wrapper sharing the same Drive data.*
  - Vitest: Core bundle has zero `@capacitor/*` imports; native hooks pass exclusively through `PlatformBridge` (`ADR-0001`/`0006`).
  - CI + iPad Check (H1, Stage B): Capacitor iOS SPM builds unsigned `.ipa` on GitHub Actions, authenticates via `ASWebAuthenticationSession` + PKCE + Keychain `refresh_token`, and flushes Drive via `beginBackgroundTask`.
  - Vitest: PWA and native shell share 100% compatible Drive data.
- **`APP-3` — Side-by-Side Two-Note View** (`P2` · `B14`): *As a reviewer, I can open two notebooks side-by-side inside one window.*
  - Playwright: At ≥ 1024 pt width, opens two notebooks side-by-side with draggable divider and independent scroll/undo.
  - Playwright: Narrowing < 1024 pt collapses cleanly to one pane without data loss.
  - Playwright: Copy/paste works cleanly across panes.
- **`APP-4` — Presentation Mode & Laser Pointer** (`P1` · `B14p`; pulled in from `P2` by owner decision 2026-12-08): *As a presenter, I can show a clean chrome-free page and point with a fading laser trail.*
  - Playwright: Hides editing chrome and provides a fading Laser Pointer dot/trail.
  - Vitest: Laser strokes are strictly transient (never written to Yjs or undo).
  - Playwright: Exiting restores prior tool/chrome immediately.
- **`APP-5` — App Lock (Face ID / Passcode — Native)** (`P2` · `B15`): *As a native-shell user, I can lock my notes on resume with Face ID or passcode.*
  - iPad Check (Stage B): Blurs app-switcher snapshot when backgrounded.
  - iPad Check (Stage B): Prompts Face ID / passcode via LocalAuthentication on resume.
  - Vitest (mocked bridge): Hidden cleanly in web PWA.

---

## 6. Default Gesture and Shortcut Map

Every gesture has a 1-tap UI equivalent (WCAG 2.2 SC 2.5.1/2.5.7) and is customizable in **Settings → Gestures** (`GEST-3`). Zero controls or app triggers sit inside the **20 pt edge band**. Numeric thresholds are tunable defaults; palm-shield thresholds are defined in ADR-0006.

### 6.1 Touch Gestures (Canvas)

| Gesture | Default Action | Guard / Threshold | Customizable? |
|---|---|---|---|
| **1-finger drag** | **Scroll / pan** (palm-safe) | 50 ms grazing buffer; palm contact-size reject and post-pen lockout per ADR-0006 | Yes (`Scroll` / `Draw` / `Nothing`) |
| **2-finger tap** | **Undo** | ≤ 240 ms, ≤ 12 pt slop, 75 ms multi-finger debounce | Yes (Single / Double / Off) |
| **3-finger tap** | **Redo** | `maxConcurrentFingers === 3`; yielded to iPadOS in text boxes | Yes (Single / Double / Off) |
| **2-finger hold** | **Repeated Undo** | 600 ms delay, 120 ms repeat | Yes (Delay / Off) |
| **3-finger hold** | **Repeated Redo** | 600 ms delay, 120 ms repeat | Yes (Delay / Off) |
| **2-finger pinch** | **Zoom** (midpoint) | 25%–800%; (`P1`) fast pinch-in < 90% snaps Fit-Width | Snap toggleable (default On) |
| **2-finger drag** | **Pan / scroll** | Always active regardless of 1-finger mode | Fixed |
| **1-finger long-press** | **Context menu** | ~450 ms (< 10 pt drift); suppressed during pen | Yes (Context / Radial / Off) |
| **4-finger tap** (`P1`) | **Focus Mode** | Strictly stationary (never binds 4-finger swipes/pinches) | Yes (On / Off; default **Off**) |

### 6.2 Apple Pencil Interactions

| Input | Hardware | PWA (Stage A) | Native Shell (Stage B) |
|---|---|---|---|
| **Pressure & tilt** | Pencil 1, 2, Pro | Pressure + float `altitudeAngle`/`azimuthAngle`, sub-pixel coords (Safari 26.2+) | Identical |
| **No-pressure draw** | Pencil (USB-C) | Detects active `pressure === 0` → `0.5` + velocity width | Identical |
| **Hover preview** | M2+ Pro/Air, mini A17 Pro | Nib footprint / eraser ring (toggleable) | Identical |
| **Barrel roll** | Pencil Pro | Rotates Fountain/Highlighter nib where `twist` exposed | Native `rollAngle` |
| **Scribble-to-erase** | All Pencils | ≥ 3 reversals in 700 ms over ink (on by default) | Identical |
| **Draw & hold** | All Pencils | Pause ~450 ms (< 4 pt drift) snaps shapes/highlight | Identical + haptic |
| **Double-tap** | Pencil 2, Pro | WebKit gap → **1-tap Previous Tool** (`TOOL-3`) | Native `UIPencilInteraction` |
| **Squeeze** | Pencil Pro | WebKit gap → **Long-press Radial Palette** (`TOOL-3`) | Squeeze palette at `hoverPose` |
| **Barrel haptics** | Pencil Pro | Visual snap/undo micro-feedback | `UICanvasFeedbackGenerator` |

### 6.3 Hardware Keyboard Shortcuts

*Bare single-letter and digit keys suspend automatically inside text inputs. **Never bind `⌘W`, `⌘T`, `⌘Q`, or `⌘H`** (iPadOS-reserved). `⌘N` (and similar) may be taken by Safari in a browser tab but work in the installed Home Screen app.*

| Category | Shortcut | Action |
|---|---|---|
| **Tools** | `P` / `H` / `E` / `L` / `S` / `T` · `K` | Pen / Highlighter / Eraser / Lasso / Shapes / Text · Laser pointer (B14p) |
| **Size & Presets** | `[` / `]` · `1`–`9` · `X` · `R` | Width down/up · Favourite Presets 1–9 · Previous tool · Radial palette (at the pointer, else the canvas centre) |
| **History & Clipboard** | `⌘Z` / `⇧⌘Z` · `⌘X`/`C`/`V`/`D` · `Backspace` | Undo/Redo · Cut/Copy/Paste/Duplicate · Delete |
| **Zoom & Pages** | `⌘+` / `⌘-` / `⌘0` · `PageUp`/`PageDown` (`⌥↑`/`⌥↓`) · `Space` | Zoom / Fit · Prev/Next page · Hold to pan |
| **Search & Chrome** | `⌘F` · `⌘G`/`⇧⌘G` · `⌘.` · `⌘N` · `⌘\` · `⌘/` | Find · Next/Prev · Focus · New Note · Sidebar · Cheat Sheet |
| **Text Formatting** | `⌘B` / `⌘I` / `⌘U` | Bold / Italic / Underline (focused text box) |

---

## 7. Non-Functional Requirements

### 7.1 Performance

| Metric | Target | Verification |
|---|---|---|
| **Wet-ink arrival** | Same frame as input event | Playwright trace + `Q1` |
| **Perceived tip-to-ink lag** | ≤ **18 ms** with prediction at WebKit 60 Hz | Real-iPad 240 fps slo-mo video (`Q1`/`H1`) |
| **Per-pointer-event JS** | ≤ **4 ms** p95 (zero React/DOM layout mid-stroke) | Vitest / Playwright (`Q1`) |
| **Pan / zoom frame rate** | ≥ **55 fps** (p95 frame ≤ **20 ms**) at **3,000 strokes/page** | Playwright + real-iPad (`Q1`) |
| **Warm notebook open** | First page of 100-page notebook visible ≤ **500 ms** | Playwright (`Q1`) |
| **Offline cold start** | Installed PWA cold start to Library ≤ **1.5 s** offline | Playwright (`Q1`) |
| **PDF import** | First page of 100-page PDF visible ≤ **2.0 s** (rest backgrounded) | Playwright (`B7`/`Q1`) |
| **Search latency** | Results update ≤ **150 ms**/keystroke (10,000 pages) | Vitest (`B10`/`Q1`) |
| **Tile cache & Jetsam** | ≤ **250 MB** tile cache; 0 Jetsam kills on **500-page PDF scroll** | Unit LRU (`B1b`) + real-iPad (`Q1`/`H1`) |
| **Precache & bundle size** | Total precache ≤ **12 MB** raw (uncompressed), excluding the opt-in recognition models and ORT wasm; initial library JS ≤ **200 KB** gz; editor chunk ≤ **250 KB** gz (ADR-0007 §7) | CI bundle check (`scripts/check-bundle.ts`) |
| **PDF export speed** | 20 annotated pages ≤ **5.0 s** desktop / ≤ **8.0 s** iPad | Playwright / real-iPad (`B7`) |
| **HWR speed** | ≤ **800 ms**/line in Worker (unverified until real-iPad test) | Real-iPad (`Q1`/`H1`) |

> Amended 2026-12-06 (A4 F8): the tile-cache LRU unit test is owned by `B1b`.

### 7.2 Reliability & Zero Data Loss

- **Stroke durability:** Finished stroke durable in IndexedDB ≤ **50 ms p95** on `pointerup`; crash loses at most the stroke in progress (`SYNC-1`).
- **Audio durability:** ~1 s chunk flushing loses at most ~**1 s** on crash (`AUD-1`).
- **Conflict-free sync:** Per-page Yjs CRDT + immutable/single-writer Drive layout guarantees zero silent overwrites (`SYNC-2`, `Q3`).
- **Resilience:** Calls `storage.persist()`, auto-reopens IDB on connection loss, verifies `sha256` on downloads, gates writes on `schemaVersion`, enforces 2-layer 30-day Trash, and replays 1,000 local ops in ≤ **1.0 s**.

### 7.3 Accessibility (WCAG 2.2 AA)

- **Conformance:** All chrome passes **WCAG 2.2 AA** (0 critical/serious `axe-core` violations in `Q2`).
- **Contrast tokens:** Light accent text & white-on-lavender buttons use **`#7151B8`** (5.63–5.88:1; `#9373D1` fails 4.5:1 on light and is restricted to icons/borders/large text/ink). Dark accent uses **`#BCA5F2`** (7.57–8.88:1, AAA).
- **Operation:** ≥ **44×44 pt** touch targets; VoiceOver labels and live announcements; each page container has `role="group"` and a label ("Page n of N"); its ink canvases sit in a `role="img"` element labelled "Handwriting" (plus recognised text when handwriting recognition is on), with typed text beside it, never inside it; freehand drawing is the WCAG 2.1.1 path-dependent exception and every other function is keyboard-operable; single-pointer parity; dynamic text scaling (`rem`); `prefers-reduced-motion` and `prefers-reduced-transparency` honored (plus the in-app toggle, `SET-1`).

### 7.4 Privacy & Security

- **Zero telemetry:** No analytics, crash beacons, ads, or third-party scripts.
- **Network boundary:** Only static origin + Google APIs (`accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`) on explicit sign-in; fonts and opt-in HWR models are **self-hosted** on our own origin (models are runtime-cached and never fetched from `huggingface.co`).
- **Hardening:** Strict CSP (`default-src 'self'`, explicit Google `connect-src`): no inline scripts and no `eval`; `script-src 'self' 'wasm-unsafe-eval'`; styles allow `'unsafe-inline'` because ProseMirror/TipTap and pdf.js set inline styles (ADR-0002 §10). XSS sanitization (`S1`), minimal `drive.file` scope, zero committed secrets.

### 7.5 Compatibility, Offline & Localization Readiness

- **OS floor (ADR-0001):** iPadOS / Safari **18.4+** (primary **26/27**), feature-detected.
- **Layouts & input:** Portrait + landscape, Split View / Stage Manager / resizable windows **320–1366+ pt** (clearing top-left **72×44 pt** window controls & safe areas); finger, Apple Pencil (1/2/USB-C/Pro), keyboard, trackpad; desktop best effort.
- **Offline:** 100% of authoring, library, PDF, audio, search, and cached HWR work offline indefinitely.
- **Localization readiness:** UI strings live in a typed English string catalog (`src/ui/strings/en.ts`; no i18n library); `Intl` formatting; logical CSS (`margin-inline`, `padding-inline`).

---

## 8. Branding

Reference: `docs/design/reference/visual-direction.png` (brand and accent) and `docs/design/reference/d4-chrome/` (the app chrome: D4d's 11 shots, approved by Kavin on 2026-12-09). Palette: `#9373D1` / `#BCA5F2` / `#7151B8` on `#F9FAFB`/`#FCFCFC` (light) and `#101011`/`#202025` (dark).

- **"NotEnoughNotes" appears in:** Manifest (`name`), `<title>`, Home Screen label, cold-boot Splash (`APP-1`), Library root header (with lavender notebook mark), Welcome notebook (`ONB-1`), Settings → About (`SET-2`), OAuth branding, and `NotEnoughNotes/` Drive folder.
- **Subtle "Made by Kav1n" appears in:** Muted subtitle beneath "NotEnoughNotes" on Splash (`APP-1`) and Library root header (hidden inside open notebooks), Settings → About (`SET-2`), and `NotEnoughNotes/README.txt`.
- **Restraint:** Zero PDF export watermarks; zero credit text inside active writing chrome.

---

## 9. Out of Scope

| Excluded Item | Reason |
|---|---|
| **Real-time multi-user collab & share links** | Needs hosted relay servers and access control; mission is single-user personal notes. |
| **Cloud AI & paid APIs** | Violates $0 / no-paid-API / privacy mandate (`R1 §6`, `R2 §4`). |
| **Android native apps** | Outside target scope (iPad-first; desktop best effort). |
| **Dedicated iPhone layout** | Compact rules (≥ 320 pt) keep narrow screens usable (`ADR-0001`). |
| **Operated backend servers** | Zero server cost/ops; static HTTPS + user's own Drive only. |
| **Ads, telemetry, analytics, paywalls** | Contradicts calm UI, privacy, and zero-subscription principles. |
| **Live handwriting reflow (Smart Script)** | Requires proprietary ML and distorts diagrams (`R2 §5`). |
| **Mind-map / SRS LMS suites** | Heavy clutter violates maximal writing space (`R2 §2.8, §5`). |

---

## 10. Quality Gates & Success Measures

Zero telemetry means readiness is gated by automated tests, static audits, and real-iPad checklists:

| Gate | Owner | Verification | Pass Criterion |
|---|---|---|---|
| **CI Functional** | `B0`–`B14` | `npm run ci` (TS 6, ESLint, Vitest, Vite, Playwright WebKit+Chromium 320–1366 pt) | 100% green; every P0 ID (`LIB`–`APP`) covered by ≥ 1 test. |
| **Ink & Perf** | `Q1` | Playwright perf + real-iPad 240 fps video + 500-page PDF soak | Section 7.1 met (≤ 4 ms JS, ≤ 18 ms lag, ≥ 55 fps @ 3k strokes, ≤ 250 MB tiles, 0 Jetsam). |
| **Accessibility** | `Q2` | `axe-core` (Light/Dark) + keyboard + real-iPad VoiceOver | 0 WCAG 2.2 AA violations; `#7151B8`/`#BCA5F2` contrast; ≥ 44×44 pt targets; Reduced Motion/Transparency. |
| **Zero-Data-Loss** | `Q3` | Fake Drive v3 + fault/crash injection + `fast-check` | 0 lost strokes across ≥ 1,000 runs; ≤ 50 ms commit; ≤ 1 s audio loss; 100% convergence. |
| **Security** | `S1` | CSP check, Playwright network audit, XSS fuzzing, license scan | 0 unexpected requests; CSP as in §7.4 (0 inline scripts, 0 `eval`); 0 XSS; 0 dependencies outside the ADR-0007 §8 licence allowlist (AGPL, GPL, LGPL, SSPL, BUSL, CC-BY-SA never); 0 paid services; 0 secrets. |
| **Visual Craft** | `V1` | Playwright screenshots (portrait/landscape/Split View, Light/Dark) vs `visual-direction.png` (brand) and `reference/d4-chrome/` (chrome) | ≥ 90% canvas at 744–1366 pt, ≥ 85% below 744 pt reported honestly (`ia.md` §5), ≥ 95% Focus; 0 clipping 320–1366 pt; 0 lorem UI. |
| **Real-iPad** | `H1` | Manual checklist on physical iPadOS 26/27 + Apple Pencil | Install, offline boot, `persist()`, Pencil telemetry/palm, vector PDF Share, Drive sync, audio replay pass. |

> Amended 2026-12-08 (RT4b, V1 R8): the Visual Craft canvas share follows `docs/design/ia.md` §5 and
> `docs/design/README.md`: ≥ 90% at `regular` and wider, ≥ 85% at `compact` and `medium` (reported honestly), ≥ 95% in
> Focus Mode.

---

## 11. Resolved decisions (coordinator, 2026-12-06)

1. **1-Finger Action While the Pencil Is Active (`GEST-1`):** The default is **Scroll** (confirmed). The real-iPad check `H1` validates palm handling; the fallback setting is **Nothing**.
2. **Audio Chunk Cadence (`AUD-1`):** 1 s chunks (`MediaRecorder.start(1000)`) are confirmed; `Q1` measures the battery impact.
3. **Review Items (`docs/notes/A2.md` §5):** All 23 items flagged for review in the draft are resolved; most are accepted as written. `P1`: page-level tags, the eraser highlighter-only filter and auto-deselect, lasso type-filter pills, vertex handles, image z-order, the "Include paper lines" export toggle, 4-finger Focus (default off), the fast pinch-in Fit-Width snap (default on) and handedness. `P0`: WYSIWYG and "Print-friendly" export, and the in-app "Reduce transparency" toggle. Changed: audio controls (±15 s skip, 0.5×–2× speeds, 2 s lead-in) and the precache and bundle budgets (ADR-0007 §7).
4. **HWR Baseline (`SRCH-2`, `SEL-3`, `ADR-0005`):** The English-only, opt-in TrOCR model is `P0`; `B10`/`Q1` benchmark it against PP-OCRv5.
5. **Drive, OAuth & Hosting (`SYNC-2`, `APP-1`, `H1`):** `B11` develops sync against a fake Drive. The user is asked for the Google Cloud OAuth client, and for publishing the OAuth app to Production, when `B11`'s OAuth spike (`SP1`) starts. Hosting is chosen at `H1`.

---

## Amendment log

- 2026-12-06 · A4 F8 · §5.3, §7.1 · Replaced the retired single ink owner with `B1a`/`B1b`/`B3`/`B12` per requirement; tile LRU unit test → `B1b`.
- 2026-12-06 · A4 F9 · §5.8 (`PDF-2`) · Size budget ≤ 180 KB per 1,000 variable-width strokes (≤ 60 KB uniform-width).
- 2026-12-06 · A4 F12 · §5.11 (`SYNC-1`) · `persist()` requested asynchronously after first render and again from Settings.
- 2026-12-06 · A4 additional 2 · §5.11 (`SYNC-3`) · Six indicator states (Off, Syncing, Synced, Offline, Reconnect, Error); per-notebook problems are badges, not a state.
- 2026-12-07 · coordinator (B11 rulings) · §5.11 (`SYNC-2`, `SYNC-3`) · Rows on UI, sign-in or push-on-hide
  wiring owned by `B11w`; `B11` keeps the headless engine tests (Vitest).
- 2026-12-07 · coordinator (B11 rulings) · §5.11 (`SYNC-4`, `SYNC-5`, `SYNC-6`) · Owner `B11v` (versions and
  backups, after `B11w`).
- 2026-12-06 · B1a review · §5.4 (`SEL-1`), §5.5 (`SHP-1`) · Lasso selects ink by ≥ 60% of stroke length; polygons have 4–8 corners (matches ADR-0002 §7).
- 2026-12-07 · coordinator (B11w rulings) · §5.11 (`SYNC-3`) · The "Export PDF Backups" Playwright check is `B7`'s;
  `B11w` shows the Settings row only while `B7`'s exporter is registered.
- 2026-12-07 · coordinator (wave-3a amendments) · §5.4, §5.5, §5.13, §7.3 · Lasso, selection, transforms and
  snapped-shape vertex handles owned by `B3s` (S3); `TOOL-1` collapse = Focus Mode and `TOOL-2` context bars =
  `B3s`'s selection bar and `B5`'s format bar (B3-6); page container `role="group"` with the ink in a
  `role="img"` "Handwriting" element and typed text beside it (T11). `PAGE-2` unchanged: no page rotation in v1
  (N7; `KNOWN_ISSUES.md`).
- 2026-12-07 · coordinator (wave-3b amendments) · §5.3 (`INK-7`, `INK-8`, `INK-10`), §5.9 (`AUD-3`) · `INK-7`
  and `INK-8` owned by `B3x`; `INK-10` (`P2`) by `B3e`, scheduled after wave 3b (X10); `AUD-3` is `P2` backlog
  with no owner, and `B8` neither blocks nor waits on `B10` (B8 A1).
- 2026-12-07 · coordinator (B9b/B11v rulings) · §5.1 (`LIB-5`), §5.11 (`SYNC-6`) · The Smart Views half of
  `LIB-5` is `B9b`'s (route `#/view/<id>`); `SYNC-6` moves from `B11v` to the backlog task `B11e`.
- 2026-12-08 · coordinator (B7 R9) · §5.8 (`PDF-2`) · Pencil strokes export as their full outline with grain holes
  and sit outside the stroke size budget (like images, font subsets and raster pages).
- 2026-12-08 · coordinator (B10 R7) · §1, §4, §5.4 (`SEL-3`), §5.10 (`SRCH-2`), §5.16 (`SET-2`) · The opt-in English
  model download is ≈ 76 MB (≈ 61 MB model, ≈ 15 MB ONNX Runtime); the UI shows the manifest's total.
- 2026-12-08 · coordinator (C3/C6 rulings) · §5.3 (`INK-11`), §5.5 (`SHP-3`, `SHP-4`) · P2 rows for ink-native arrows,
  closed-shape fill, and dashed or dotted lines.
- 2026-12-09 · owner (decisions 1A, 2A) · §5.8 (`PDF-2`) · Pencil strokes export as a solid soft stroke by default
  (grain later, no UI yet); follow-up B7f writes constant-width pens as stroked centrelines with coarser
  simplification, measures, and replaces the stroke budget with the measured sizes.
- 2026-12-09 · coordinator (B10 review) · §1, §4, §5.4 (`SEL-3`), §5.10 (`SRCH-2`), §5.16 (`SET-2`) · The opt-in
  download is ≈ 83 MB (82,984,037 B: ≈ 68 MB model files, ≈ 15 MB ONNX Runtime), not ≈ 76 MB.
- 2026-12-09 · owner (decision 1A) and coordinator (B7f review) · §5.8 (`PDF-2`) · The stroke budget is B7f's
  measured one: ≤ 520 KB per 1,000 variable-width strokes and ≤ 360 KB per 1,000 uniform-width strokes, ≤ 2× the
  source unchanged, pencil outside (was 180 KB and 60 KB; the export measured 874.28 KB and 707.05 KB before B7f).
- 2026-12-09 · coordinator (B7f follow-up 2) · §5.8 (`PDF-2`) · The stroke budget is measured per mix on a named
  reference corpus (Q1's `generateStrokeData`, seed 0x5101) until a recorded Apple Pencil corpus replaces it; train
  11 measures 674.4 KB and 452.1 KB per 1,000 strokes on it, and B7g refits filled outlines to meet the budget.
- 2026-12-09 · coordinator (D4a rulings 10 and 17, Kavin's D4d approval; CP-22) · §1, §5.16 (`SET-1`), §5.17
  (`APP-1`), §7.3, §8, §10 · The app chrome uses UI direction 3's neutral greys (`#F9FAFB` with `#FCFCFC` surfaces
  light, `#101011` with `#202025` dark) with the lavender accent; `visual-direction.png` stays the brand and accent
  reference, and D4d's 11 approved shots in `docs/design/reference/d4-chrome/` are the chrome reference. The
  contrast ranges are measured on the new surfaces.
- 2026-12-09 · coordinator (CP-22) · §6.2 · Sub-pixel coordinates shipped in Safari 26.2, not 26.0 (WebKit
  Features for Safari 26.2, https://webkit.org/blog/17640/webkit-features-for-safari-26-2/).
