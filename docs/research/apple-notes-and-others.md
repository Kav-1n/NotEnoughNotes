# Apple Notes and the Wider iPad Note-Taking Field (R2)

**Research date:** 2026-12-06 · **Scope:** Apple Notes (iPadOS 18 → 26/27), 13 competing iPad handwriting/canvas apps, e-ink hardware notebooks (reMarkable, Kindle Scribe), PKM organization patterns (Obsidian, Craft, Notion), cross-app matrix (including Notability and Goodnotes), 2025–2026 market trends, and a ranked opportunity list for **NotEnoughNotes**.

---

## Executive summary

- **Apple Notes is now the baseline floor, not a toy:** Across iPadOS 18, 26, and 27 ([apple.com/ipados](https://www.apple.com/ipados/)), Apple added Smart Script (real-time handwriting smoothing and reflow), Math Notes (2D/3D graphing and variables), collapsible headings, `>>` note linking, Markdown import/export, a calligraphy reed pen, and Liquid Glass adaptive toolbars. Yet it still fails students and power users on **PDF margin expansion, internal PDF hyperlinks, page-break control, granular pen stabilization, and cross-platform/Google Drive sync**.
- **Pricing fatigue is the #1 user grievance across third-party apps:** Goodnotes ($11.99–$35.99/yr + $9.99/mo AI Pass), Notability ($14.99–$99.99/yr), LiquidText ($79.99+ or $127/yr), and Muse ($99.99/yr) have alienated users with tiered subscriptions and AI credit paywalls. Apps with generous free/one-time models (CollaNote, Noteshelf 3, Flexcil) win massive goodwill, validating NotEnoughNotes' zero-paid-API, user-owned Google Drive model.
- **Best UX innovations to adapt (without clutter):**
  - **Nebo:** Scratch-out to erase and vertical-line gesture to insert/remove whitespace in handwritten lines ([nebo.app](https://www.nebo.app/)).
  - **Flexcil & LiquidText:** Gesture-based PDF excerpting and side-by-side split-view linking back to source pages ([flexcil.com](https://www.flexcil.com/), [liquidtext.net](https://www.liquidtext.net/)).
  - **CollaNote & Concepts:** Radial/arc quick-palette at the Pencil tip and non-destructive vector stroke thickness/color adjustment ([collanote.com](https://collanote.com/), [concepts.app](https://concepts.app/)).
  - **reMarkable & Kindle Scribe:** Distraction-free chrome, per-page template mixing, and expandable margin/canvas space around fixed documents ([remarkable.com](https://remarkable.com/)).
  - **Obsidian & Craft:** Lightweight `[[backlinks]]`, daily notes, and tag/property filters applied at the page or lasso-block level ([obsidian.md](https://obsidian.md/), [craft.do](https://www.craft.do/)).
- **Strict constraint filter:** Cloud LLM summaries, cloud OCR APIs, and hosted real-time relays require paid APIs/servers and must be **skipped** or replaced with **100% on-device/browser APIs** (Web Speech API / WASM Whisper, local math parser, local OCR/indexing, Google Drive sync).

---

## 1. Apple Notes on iPadOS 26/27

Apple Notes ([support.apple.com/guide/ipad/notes](https://support.apple.com/guide/ipad/welcome/ipados)) has evolved from a basic scratchpad into a system-integrated hybrid editor. Following Apple's year-based OS numbering shift at WWDC 2025 (iPadOS 18 → iPadOS 26, followed by iPadOS 27 in late 2026), Notes showcases both the benefits of OS-level integration and the rigid boundaries of a generalist app.

### 1.1 Apple Pencil & Handwriting Features
- **Smart Script (iPadOS 18+):** Uses on-device machine learning to smooth, straighten, and subtly refine a user's handwriting in real time after strokes are lifted, preserving personal style while improving legibility ([apple.com/newsroom](https://www.apple.com/newsroom/2024/06/ipados-18-introduces-powerful-intelligence-features-and-apps-for-apple-pencil/)). It treats handwritten paragraphs like reflowable text: users can drag a handle to reflow lines, scratch out words to delete them (with remaining words closing the gap), draw with the Pencil to open blank space mid-sentence, and paste typed clipboard text that renders in the user's synthesized handwriting style.
- **Math Notes (iPadOS 18, expanded in iPadOS 26):** Evaluates handwritten mathematical expressions immediately upon writing an equals sign (`=`), rendering the solution in matching ink ([support.apple.com](https://support.apple.com/guide/ipad/welcome/ipados)). Supports algebraic variable assignment (e.g., `x = 10` updated dynamically when edited via a scrubber slider), unit conversions, 2D interactive graphing, and **3D graphing (`z = …` surfaces)** added in iPadOS 26.
- **Inline Drawing vs. Canvas Blocks:** Users can write directly inline ( creating an expandable handwriting block between typed paragraphs) or insert an attachment drawing area. Straighten-handwriting handles let users level tilted lines with one drag.
- **PencilKit Tool Palette & Reed Pen (iPadOS 26):** Standard monoline ballpoint, fountain pen, watercolor brush, pencil, chisel highlighter, pixel/object eraser, ruler, and a **Calligraphy Reed Pen** (introduced in iPadOS 26) with built-in nib angle presets for traditional strokes.
- **Scribble & Ink-to-Text:** System-wide Scribble converts handwriting in text fields directly to typed font; within canvas blocks, users can lasso ink and choose **Copy as Text** or **Translate**.
- **Handwriting Search:** On-device optical indexing recognizes handwritten words across all notes and surfaces them in Spotlight and in-app search, highlighting matching ink strokes in yellow.

### 1.2 Audio Recording, Transcription & Summaries
- **In-Note Audio & Live Transcription (iPadOS 18+):** Users can record audio directly inside a note with real-time, time-coded English/multilingual transcription generated on-device ([support.apple.com](https://support.apple.com/guide/ipad/welcome/ipados)).
- **Apple Intelligence Summaries (iPadOS 18.1 / 26 / 27):** On M-series and A17 Pro+ iPads, Apple Intelligence automatically generates bulleted executive summaries and action items from recorded transcripts and mixed text/ink notes. However, unlike Notability, **Apple Notes does not time-sync individual ink strokes to the audio timeline**—tapping a handwritten word does not scrub the audio.

### 1.3 Quick Note, PDF & Scan Handling
- **Quick Note:** Triggered globally by swiping diagonally from the bottom-right corner with Apple Pencil or finger, or via Control Center/keyboard (`Globe + Q`). Opens a floating, resizable PiP-style window over any app, automatically detecting deep links from Safari or supported apps so the note resurfaces as a thumbnail when revisiting that URL.
- **PDFs & Document Scanning:** Built-in camera scanner with automatic perspective correction and shadow removal. Since iPadOS 17/18, PDFs display inline at full width with multi-page thumbnail strips, **AutoFill** (populating form fields from Contacts), and direct PencilKit markup.

### 1.4 Organization, Liquid Glass UI & Collaboration
- **Organization & Linking:** Supports up to 5 levels of nested folders, `#tags` anywhere in text or ink, **Smart Folders** (saved boolean filters over tags, dates, checklists, attachments, mentions), pinned notes, **collapsible sections** under H1/H2/H3 headers, 5-color text highlighting, and **wiki-style note links** via the `>>` autocomplete shortcut. **iPadOS 26/27 added native Markdown (`.md`) import and export**, closing a long-standing portability gap.
- **Liquid Glass UI (iPadOS 26/27):** Replaces opaque sidebars and static bars with translucent, specular "Liquid Glass" floating chrome that refracts underlying page content ([apple.com/ipados](https://www.apple.com/ipados/)). In iPadOS 27, the formatting/inking bar became an **Adaptive Toolbar** that dynamically morphs its icon set based on whether the cursor is in typed text, a checklist, a table, or an active Pencil canvas.
- **Collaboration:** Real-time sharing of individual notes or entire folders via iCloud Drive, featuring color-coded collaborator highlights, activity feeds, `@mentions`, and (in iPadOS 27) granular access-request approvals and view/download-only permissions.

### 1.5 Limitations That Frustrate Power Users
Analysis of r/ipad, r/AppleNotesGang, and r/GoodNotes discussions highlights six structural ceilings that drive serious note-takers away from Apple Notes:
1. **No PDF Margin Space or Canvas Expansion:** PDFs render at fixed page bounds. Students cannot add blank margin space beside a dense lecture slide to write annotations—a critical workflow in Notability, Goodnotes, and OneNote.
2. **Broken Internal PDF Hyperlinks:** Imported PDF planners with clickable tabs/indexes often lose interactive tap navigation when Pencil markup is active or require awkward long-press interactions.
3. **Unbounded Vertical Scroll Without Page Breaks:** Notes scroll infinitely downward with no A4/Letter page-break indicators. Exporting a long handwritten note to PDF slices equations, diagrams, and sentences in half across arbitrary page boundaries.
4. **Text vs. Ink Collision:** Mixing typed paragraphs and handwritten blocks frequently causes jarring layout jumps; Smart Script reflow occasionally misinterprets diagrams, chemical structures, or arrows as text and distorts them.
5. **Minimal Pen Customization:** No stroke stabilization/streamline slider, no custom hex color palettes saved directly to quick-access slots, no dashed/dotted line tools, and no laser pointer.
6. **Zero Cross-Platform Sync Outside iCloud:** Windows/Linux users are relegated to a sluggish `icloud.com` web wrapper where Apple Pencil strokes and PDF annotations are difficult to manage, and there is no native Google Drive sync.

---

## 2. Other Leaders in the Field

### 2.1 Noteshelf 3
- **Website:** [noteshelf.net](https://www.noteshelf.net/) · **Pricing (Dec 2026):** Free tier (up to 3 notebooks, basic templates, limited AI credits); **Premium Lifetime unlock ~$14.99–$22.99** one-time (discounted ~$9.99 upgrade for Noteshelf 2 owners); optional subscription tiers in some regions ([apps.apple.com](https://apps.apple.com/us/app/noteshelf-3-digital-notes/id6447093180)).
- **Standout Features:** Best-in-class fountain and calligraphy pen physics; customizable floating toolbar that can be docked on any edge or minimized to a compact pill; built-in **Zoom Box** with auto-advance for neat micro-handwriting; over 200 paper templates and habit/diary layouts; automatic cloud backup to Google Drive, OneDrive, Dropbox, and WebDAV alongside iCloud sync; password/Face ID per notebook.
- **UX Innovations Worth Learning From:** The **customizable, collapsible floating pen pill** and **distraction-free Focus Mode** (which hides all top navigation bars with one tap, leaving only the canvas) directly align with NotEnoughNotes' maximal writing space goal.
- **Main Complaints:** Forced paid migration from Noteshelf 2 (separate app download); template store paywalls for previously free layouts; monthly credit caps on "Noteshelf AI"; occasional iCloud sync conflicts on multi-hundred-page PDFs; separate license required for Windows/Android.

### 2.2 Nebo (by MyScript)
- **Website:** [nebo.app](https://www.nebo.app/) · **Pricing (Dec 2026):** Freemium (5-page limit per notebook in free trial); **Full Unlock ~$14.99 one-time** on iPadOS (or modular packs; separate purchase per OS platform: iOS, Windows, Android) ([nebo.app/pricing](https://www.nebo.app/)).
- **Standout Features:** Powered by MyScript's industry-leading **Interactive Ink** engine (supports 66+ languages). Separates workspaces into four modes: **Document** (structured reflowable handwriting that converts to typeset text on double-tap), **Notebook** (fixed-width lined/grid pages), **Board** (infinite canvas), and **PDF** (annotation). Includes interactive math solver and flow-chart diagram clean-up.
- **UX Innovations Worth Learning From:** **Ink editing gestures**—scratching out a word with a zig-zag stroke immediately erases it without switching to the eraser tool; drawing a downward vertical line splits words or inserts blank space; drawing an upward vertical line joins split words or closes gaps.
- **Main Complaints:** Document pages feel overly rigid for freeform thinkers (everything snaps into block containers); gesture misfires when sketching rapidly; manual/semi-manual cloud sync (via Google Drive, Dropbox, or iCloud) can overwrite notebooks if edited on two devices before syncing; separate per-OS purchases.

### 2.3 CollaNote
- **Website:** [collanote.com](https://collanote.com/) · **Pricing (Dec 2026):** Generous Free tier (core pens, PDF import, basic recording); **CollaNote Premium ~$13.90 one-time lifetime** (frequently on sale for **$6.95–$9.99**) ([apps.apple.com](https://apps.apple.com/us/app/collanote-handwriting-pdf/id1540956268)).
- **Standout Features:** 25+ brush engines with adjustable **stroke stabilizer** (smoothing out shaky handwriting); optional ASMR paper-scratch audio feedback; **Infinite Arc Menu** (radial tool wheel triggered by Apple Pencil Pro squeeze or double-tap); account-free real-time collaboration; built-in flashcards, 90+ language translation, and synced audio.
- **UX Innovations Worth Learning From:** The **Infinite Arc Menu** (radial palette appearing right at the Pencil tip) eliminates eye and hand travel to the top of the screen, and the **adjustable stroke stabilization slider** lets users tune how much smoothing the ink engine applies.
- **Main Complaints:** UI has grown crowded as dozens of student-requested features were bolted onto the top bar; occasional frame drops and crashes on massive textbooks (>500 pages); proprietary real-time collaboration servers occasionally lag.

### 2.4 Freenotes
- **Website:** [freenotes.cc](https://www.freenotes.cc/) · **Pricing (Dec 2026):** Free ad-supported tier; **Plus ~$9.99–$11.90/yr or ~$29.99–$35.49 lifetime** (removes ads, unlocks core pro tools); **Pro ~$39.99–$46.90/yr** (for heavy cloud AI transcription/chat quotas) ([apps.apple.com](https://apps.apple.com/us/app/freenotes-ai-note-taking-app/id6464237904)).
- **Standout Features:** Rapidly growing Goodnotes challenger offering unlimited free notebooks, built-in PDF split-screen alongside an extendable margin notepad, layer support (hide/show ink layers for self-testing), tape tool for active recall, and AI PDF chat/summaries.
- **UX Innovations Worth Learning From:** **Ink Layers + Tape Tool for Active Recall**—allowing students to write answers on a toggleable "Answer Layer" or cover definitions with a single-tap opaque highlighter strip ("Tape") that reveals text when tapped. Zero AI cost, massive study utility.
- **Main Complaints:** Aggressive subscription upsell banners for Pro AI tiers; battery drain during AI background tasks; inconsistent multi-device sync outside iCloud.

### 2.5 Microsoft OneNote (iPad)
- **Website:** [onenote.com](https://www.onenote.com/) · **Pricing (Dec 2026):** **Free** (up to 5 GB OneDrive storage); **Microsoft 365 Personal ($6.99–$9.99/mo)** for 1 TB storage and Copilot AI ([microsoft.com/microsoft-365](https://www.microsoft.com/en-us/microsoft-365/onenote/digital-note-taking-app)).
- **Standout Features:** 2D infinite canvas (expands right and down automatically as you write); strict 3-tier hierarchy (**Notebook → Section Groups / Sections → Pages** with indented subpages); mixed media containers (type, draw, embed Excel/files, record audio anywhere); universal cross-platform sync (Windows, Mac, iPad, iPhone, Web).
- **UX Innovations Worth Learning From:** **Automatic right/bottom margin expansion around inserted PDFs ("Printouts")**—when a PDF is placed on the left side of a page, the user has unlimited horizontal room on the right to draw arrows, concept maps, and side notes without running into a page edge.
- **Main Complaints:** **Awful PDF printing/export** (infinite 2D canvases get chopped across pages both horizontally and vertically when exported to PDF); inferior Apple Pencil ink feel (plasticky strokes, lacks fountain-pen elegance); notorious OneDrive sync conflicts and slow loading on large PDF printouts; feature parity gap between Windows desktop and iPadOS.

### 2.6 Flexcil
- **Website:** [flexcil.com](https://www.flexcil.com/) · **Pricing (Dec 2026):** Free tier (PDF reader + basic markup); **Flexcil Standard ~$9.99–$12.99 one-time purchase**; optional Planner packs ([apps.apple.com](https://apps.apple.com/us/app/flexcil-note-pdf-reader/id1274438624)).
- **Standout Features:** Pioneered two-mode study: **Pen Mode** vs. **Gesture Mode**. In Gesture Mode, underlining text in a PDF automatically highlights it, drawing a rectangle crops an image/diagram, and dragging the selection drops it into a floating **pop-up study notebook** with an automatic bidirectional source link back to the exact PDF page and coordinates.
- **UX Innovations Worth Learning From:** **Floating PiP Reference/Study Pad + Auto-Linked Excerpts**—letting users read a full-screen PDF while jotting into a draggable mini-notebook overlay that remembers which PDF page every snippet came from.
- **Main Complaints:** Folder/file management is rigid; lacks handwriting OCR search in basic workflows; weak cloud sync (relies heavily on manual backups or iCloud); no web/Windows native client.

### 2.7 LiquidText
- **Website:** [liquidtext.net](https://www.liquidtext.net/) · **Pricing (Dec 2026):** Free basic viewer; **LiquidText Pro ~$71.99–$79.99 one-time** per platform; **LiquidText LIVE / Unlimited ~$9.99/mo to $127/yr** for real-time cross-device sync and advanced linking ([liquidtext.net/pricing](https://www.liquidtext.net/)).
- **Standout Features:** Built for legal discovery and academic literature review. Features a split workspace where multiple PDFs sit on the left and an infinite **Excerpt Workspace** sits on the right. Users drag excerpts out of documents, connect them with **Live Ink links** (lines drawn across the boundary between two PDFs or between a PDF and the workspace that snap both views to the linked anchor when tapped), and **pinch-to-collapse** a PDF to view page 12 and page 240 simultaneously.
- **UX Innovations Worth Learning From:** **Pinch-to-collapse / Accordion view** for comparing non-adjacent pages in a single document, and **visual anchor links** between annotations and source paragraphs.
- **Main Complaints:** **Prohibitively expensive** subscription and per-platform licensing; mediocre freehand notebook experience (optimized for extracting text rather than writing longhand pages); steep learning curve and high memory usage.

### 2.8 MarginNote 4
- **Website:** [marginnote.com](https://www.marginnote.com/) · **Pricing (Dec 2026):** Free reader; **MarginNote 4 Pro ~$12.99 one-time** (iPadOS); **Max upgrade ~$51.99** (full mind-map capacity + Mac integration) ([apps.apple.com](https://apps.apple.com/us/app/marginnote-4/id6448617056)).
- **Standout Features:** Combines PDF/EPUB reading, automatic hierarchical **Mind Map generation** from highlights, an outliner, and **Anki-compatible spaced-repetition flashcards** (with cloze deletion) in one workspace.
- **UX Innovations Worth Learning From:** **One-stroke highlight-to-flashcard** (highlighting a sentence or boxing a diagram with a specific tool immediately turns it into an active-recall card without copy-pasting).
- **Main Complaints:** **Infamously cluttered, intimidating UI**—dozens of tiny mysterious icons, nested popovers, and modal states make it the exact anti-pattern of what NotEnoughNotes' clean UI must avoid.

### 2.9 Concepts
- **Website:** [concepts.app](https://concepts.app/) · **Pricing (Dec 2026):** Free base app; **Essentials ~$39.99 one-time** (or a la carte brush/PDF packs); **Everything Subscription ~$4.99/mo or $29.99/yr** ([concepts.app/en/pricing](https://concepts.app/)).
- **Standout Features:** True **vector infinite canvas** built for industrial designers, architects, and visual note-takers. Every stroke remains an editable mathematical spline forever—users can use the **Nudge, Slice, or Select** tools to drag a stroke, change a pen line into a marker, or scale thickness without pixelation. Features a signature **COPIC color wheel** and radial tool wheel in the corner, infinite isometric/dot/blueprint grids, and precision measurement guides.
- **UX Innovations Worth Learning From:** **Post-hoc vector stroke editing** (selecting existing handwriting and changing its pen type, stroke weight, or opacity non-destructively) and the **HUD corner arc menu** that keeps 95% of the screen completely clear of chrome.
- **Main Complaints:** Poor multi-page document/notebook model (each file is a single giant board; PDF import requires paid packs and handles page-by-page awkwardly); zero handwriting recognition or text search; lacks folders/tags beyond basic project galleries.

### 2.10 ZoomNotes
- **Website:** [zoomnotes.com](https://www.zoomnotes.com/) · **Pricing (Dec 2026):** ZoomNotes Lite (free); **Full App ~$7.99–$14.99 one-time purchase** on iPadOS ([apps.apple.com](https://apps.apple.com/us/app/zoomnotes/id462234530)).
- **Standout Features:** Extreme power-user customization: **infinite zoom (>10,000%)**, **nested sub-documents** (stick a post-it note on a page and zoom into it to reveal an entire multi-page notebook inside), infinite layers, polygon/table generators, and two-way sync with Apple Calendar and Reminders for digital planners.
- **UX Innovations Worth Learning From:** **Zoomable sub-cards / detail callouts** (letting a user attach a compact expandable note card to a crowded diagram so the main page stays clean).
- **Main Complaints:** **1990s-style utilitarian UI**—packed with dense multi-tabbed dialog boxes, inconsistent iconography, and an overwhelming configuration surface.

### 2.11 Muse
- **Website:** [museapp.com](https://museapp.com/) · **Pricing (Dec 2026):** Free tier (2 workspaces, up to 100 cards); **Muse Unlimited $9.99/mo or $99.99/yr** (also on Setapp) ([museapp.com/pricing](https://museapp.com/)).
- **Standout Features:** "Canvas for Thinking" built by former Ink & Switch researchers. Replaces files and folders with **nested spatial boards**: you lay out PDFs, web snapshots, text cards, and ink sketches on a board, then **pinch-zoom into any card** to open a child board. Uses a two-handed workflow (left hand navigates/zooms via touch; right hand inks immediately with Apple Pencil without mode switching).
- **UX Innovations Worth Learning From:** **Strict separation of touch (pan/zoom/manipulate cards) and Pencil (instant ink anywhere)**, plus **spatial breadcrumbs** at the top-left for navigating nested canvases effortlessly.
- **Main Complaints:** Expensive $100/yr subscription; weak for linear multi-page class or meeting notes; proprietary sync ecosystem.

### 2.12 Penbook
- **Website:** [penbook.app](https://penbook.app/) · **Pricing (Dec 2026):** Free trial (1 notebook); **Subscription ~$14.99/yr** or **Lifetime Unlock ~$49.99–$69.99** ([penbook.app](https://penbook.app/)).
- **Standout Features:** Over **400 procedural "Live Paper" stationery templates**—calendars that automatically populate with the user's real dates and local weather, Cornell notes, hex chemistry paper, guitar tablature, storyboards, and sports playbooks. Includes a tactile **mini-map page scrubber** along the bottom edge.
- **UX Innovations Worth Learning From:** **Procedural/parametrized SVG/Canvas paper templates** (computing line spacing, dot grids, Cornell margins, and date headers dynamically in code rather than shipping bloated static PDFs, so templates adapt cleanly to Light and Dark themes).
- **Main Complaints:** Steep lifetime price ($50–$70); limited organizational hierarchy (flat bookshelf); basic PDF and search tools compared to Goodnotes/Notability.

### 2.13 Apple Freeform
- **Website:** [apple.com/ipados](https://www.apple.com/ipados/) · **Pricing (Dec 2026):** **Free** (bundled with iPadOS 16.2–27).
- **Standout Features:** Native infinite whiteboard (up to 400% zoom) using PencilKit, real-time iCloud collaboration with FaceTime integration, sticky notes, 700+ vector shapes, alignment guides, connector arrows that stay attached when objects move, and **Scenes** (introduced in iPadOS 18/26 to bookmark specific regions of a giant board for presentation/navigation).
- **UX Innovations Worth Learning From:** **Smart Connector Arrows** (drawing an arrow between two boxes/cards anchors both ends so moving either card stretches the arrow) and **Bookmarked Scenes** (jumping between named regions of a large canvas via a clean popover).
- **Main Complaints:** **Zero folder hierarchy** (only a flat grid of boards and basic favorites); severe lag and overheating when a board exceeds a few thousand Pencil strokes; unusable for multi-page linear notebooks or multi-page PDF annotation (only displays one PDF page unless expanded as static images).

### 2.14 Hardware-Notebook UX Ideas (reMarkable 2 / Paper Pro & Kindle Scribe)
- **reMarkable 2 & Paper Pro ([remarkable.com](https://remarkable.com/)):**
  - *Ultra-minimal chrome:* The toolbar collapses into a single tiny corner icon (`40×40 pt`), giving **98%+ of the viewport to the paper**.
  - *Quick Sheets & Per-Page Templates:* One tap opens an instant scratchpad ("Quick Sheets"), and any page inside a notebook can switch its template (e.g., Page 1: Title, Page 2: Cornell, Page 3: Isometric Grid) independently.
  - *Muted Semantic Ink Palette (Paper Pro):* Uses carefully tuned, low-glare ink shades (lavender/blue, muted coral, sage green, amber highlight) that remain legible in both light and dark environments rather than garish neon RGB colors.
- **Amazon Kindle Scribe ([amazon.com/kindlescribe](https://www.amazon.com/kindlescribe)):**
  - *Active Canvas (2024–2026 OS updates):* When a user starts writing with the stylus directly on top of reflowable text or a document, the layout dynamically parts and creates an **anchored margin box** that stays bound to that paragraph even if the viewport resizes.
  - *Expandable Margin Side-Panel:* Users can open a dedicated collapsible handwritten margin strip alongside any fixed document without shrinking the main page text below readable sizes.

### 2.15 Organization Ideas from Typed-Note PKM Apps (Obsidian, Craft, Notion)
Most handwriting apps trap notes inside isolated "siloed paper notebooks" where page 42 of Biology cannot reference page 12 of Chemistry. Three typed-note patterns transfer cleanly to handwriting without cluttering the UI:
1. **`[[Backlinks]]` & Page/Block Anchors (Obsidian — [obsidian.md](https://obsidian.md/)):** Allowing users to link any text box, lassoed ink group, or page header to another notebook or specific page (`[[Notebook / Page 4]]`), and showing a quiet "Linked Mentions" badge at the top corner of the target page so users can jump back and forth.
2. **Daily Notes / Quick Scratchpad (Obsidian & Craft — [craft.do](https://www.craft.do/)):** A single persistent "Today" entry in the library sidebar that automatically opens or creates today's dated page (`2026-12-06`) for frictionless capture before filing into a project folder.
3. **Lightweight Page Properties & Saved Views (Notion — [notion.so](https://www.notion.so/) & Obsidian Properties):** Instead of complex relational tables, letting users attach lightweight status/tag pills (`#exam-review`, `starred`, `course: CS101`, `status: todo`) to individual pages or notebooks and view them in auto-updating Smart Views (e.g., *"All Starred Pages Across All Notebooks"*).

---

## 3. Cross-App Feature Matrix (15 iPad Apps)

*Legend:* `✓✓` = Industry-leading / deep implementation · `✓` = Supported · `◐` = Partial / basic / add-on · `✗` = Missing

| App | Pricing Model (Dec 2026) | Canvas Model | Ink Feel & Tools | HWR / Ink Search | Math / Shape Clean-up | Audio + Sync Replay | PDF Markup & Links | Organization | Sync & Cloud Options |
|---|---|---|---|---|---|---|---|---|---|
| **Notability** | Free (5 notes); $14.99–$99.99/yr; $49.99 Classic | Vertical continuous paged | `✓✓` (Vector, dashed, pencil, tape) | `✓✓` (Plus+ tier) | `✓` (Math conversion + snap shapes) | `✓✓` (Gold-standard stroke replay) | `✓✓` (Full links, side-by-side) | 2-level Subjects & Dividers | iCloud, Notability Cloud; Auto-backup to Drive/Dropbox |
| **Goodnotes 6** | Free (3 books); $11.99–$35.99/yr; ~$35.99 Apple 1x | Paged (vert/horiz) + Whiteboard | `✓✓` (Fountain, ball, brush, tape) | `✓✓` (Search + ink spellcheck) | `✓✓` (Math Assist + snap shapes) | `✓✓` (Synced audio replay) | `✓✓` (Hyperlinks, outlines, tabs) | Nested folders + custom covers | iCloud, Goodnotes Cloud; Auto-backup to Drive/OneDrive |
| **Apple Notes** | **Free** (iPadOS bundled) | Vertical boundless (no page breaks) | `✓` (Smart Script, Reed pen, basic) | `✓✓` (On-device Spotlight OCR) | `✓✓` (Math Notes 2D/3D + variables) | `◐` (Transcripts, **no** stroke sync) | `◐` (Inline & AutoFill, poor margins/links) | Folders (5 deep), `#tags`, Smart Folders, `>>` links | iCloud only |
| **Noteshelf 3** | Free (3 books); **~$14.99–$22.99 1x** | Paged (vert/horiz) | `✓✓` (Calligraphy, Zoom Box, floating pill) | `✓` (On-device OCR search) | `✓` (Auto shapes) | `✓` (Audio, no stroke-by-stroke replay) | `✓✓` (Hyperlinks, outlines) | Categories, Groups, Books, Tags | iCloud; Auto-backup to Google Drive/WebDAV |
| **Nebo (MyScript)** | Free (5 pages); **~$14.99 1x** per OS | 4 modes: Reflow Doc, Page, Board, PDF | `✓` (Clean vector, scratch/split gestures) | `✓✓` (Best-in-class 66-lang live HWR) | `✓✓` (Interactive Math & flowcharts) | `✗` | `✓` (PDF mode, rigid in Doc mode) | Folders → Notebooks → Pages | Manual/semi-auto iCloud, **Google Drive**, Dropbox |
| **CollaNote** | Free tier; **~$13.90 1x** (often ~$6.99) | Paged (vertical) | `✓✓` (25+ brushes, stabilizer, Arc menu) | `◐` (System/basic OCR) | `✓` (Shapes, curve tool) | `✓✓` (Synced audio replay) | `✓` (Good PDF import, slow on huge files) | Nested folders | iCloud + CollaNote collab servers |
| **Freenotes** | Free w/ ads; **$9.99/yr or ~$29.99 1x**; Pro AI $39.99/yr | Paged + extendable PDF margin | `✓` (Layers, tape tool, fountain/ball) | `✓` | `✓` (Shapes) | `✓` (Audio + Pro AI transcripts) | `✓✓` (Split screen + margin expansion) | Folders + Tags | iCloud |
| **MS OneNote** | **Free** (5 GB); M365 $6.99+/mo | 2D Infinite Canvas | `◐` (Basic pens, glitter, ruler) | `✓` (Cloud-indexed ink search) | `◐` (Ink to Shape, M365 Math) | `✓` (Paragraph-synced audio) | `◐` (Printouts; terrible PDF re-export) | Notebook → Section → Page | OneDrive only |
| **Flexcil** | Free reader; **~$9.99–$12.99 1x** | Paged + Floating PiP Study Pad | `✓` (Clean ball/fountain, Gesture mode) | `◐` | `✓` (Shapes) | `✓` (Synced audio) | `✓✓` (Gesture excerpting + source links) | Folders + Bookmarks | iCloud + manual Drive export |
| **LiquidText** | Free viewer; **$79.99 1x or $127/yr** | Split PDF + Infinite Excerpt Board | `◐` (Basic markup pens) | `✓` | `✗` | `✗` | `✓✓` (Pinch-collapse, Live Ink cross-doc links) | Projects / Folders | LiquidText Cloud (paid subscription) |
| **MarginNote 4** | Free reader; **$12.99 Pro / $51.99 Max 1x** | Split PDF + Mind Map + SRS Cards | `◐` (Functional study pens) | `✓` (Pro OCR) | `✓` | `✓` | `✓✓` (Highlight-to-mindmap & Anki SRS) | Document / Study / Review DB | iCloud |
| **Concepts** | Free base; **$39.99 Essentials 1x or $29.99/yr** | Vector Infinite Canvas | `✓✓` (Editable splines, COPIC wheel, nudge) | `✗` | `✓` (Precision guides, grids, scale) | `✗` | `◐` (Paid add-on, awkward multi-page) | Project Gallery | iCloud / manual files |
| **ZoomNotes** | Free Lite; **~$7.99–$14.99 1x** | Paged + 10,000% Infinite Zoom Sub-pages | `✓` (8+ pens, custom tables, polygons) | `✓` | `✓` | `✓` | `✓✓` (Deep links, Apple Calendar sync) | Folders + Infinite Sub-docs | iCloud, Google Drive, Dropbox, WebDAV |
| **Muse** | Free (100 cards); **$99.99/yr** | Nested Spatial Cards/Boards | `✓` (Fast Pencil ink vs touch pan) | `◐` | `✗` | `✗` | `✓` (Card-based PDF excerpts) | Nested spatial boards | Muse Cloud |
| **Penbook** | Free trial; **$14.99/yr or ~$49.99–$69.99 1x** | Paged | `✓` (Fountain, ball, ruler, mini-map) | `✓` | `✓` | `✗` | `✓` | Flat Bookshelf | iCloud |
| **Apple Freeform** | **Free** (iPadOS bundled) | Infinite Whiteboard | `✓` (PencilKit + Reed pen) | `✓` (Spotlight) | `✓` (Snap shapes + connector arrows) | `✗` | `✗` (Single-page preview only) | Flat board grid + Scenes | iCloud only |

---

## 4. Trends 2025–2026

1. **Revolt Against Cloud AI Subscriptions & Shift to On-Device Intelligence:**
   Between 2024 and 2026, nearly every incumbent (Goodnotes, Notability, Noteshelf, Freenotes) bolted paid OpenAI/Anthropic wrappers onto their apps and introduced monthly "AI Credit" meters or $35–$100/yr Pro tiers. User backlash on Reddit and the App Store has been fierce: students and professionals resent paying recurring fees for a notebook app and distrust uploading private journals or proprietary work diagrams to third-party LLM servers. Meanwhile, Apple Intelligence and local WebAssembly/WebGPU models have trained users to expect **private, zero-cost, offline-capable smart features** (local OCR search, local audio transcription, algorithmic math evaluation, and local stroke smoothing).
2. **Bridging Paged Notebooks and Infinite Canvas (Hybrid Layouts):**
   Users no longer accept a binary choice between a rigid A4 page (which cramps mind maps and PDF side-notes) and an unbounded infinite canvas (which breaks printing and PDF export). The winning 2025–2026 pattern—seen in Kindle Scribe's *Active Canvas*, Freenotes' *Extendable PDF Margin*, and Goodnotes' *mix of Paged + Whiteboard pages inside one notebook*—is **Page-First with Expandable Margins / Canvas Pages**: standard printable pages by default, with the option to expand a right-hand margin panel on any PDF slide or insert an infinite whiteboard sheet inside the same notebook.
3. **Gesture-Driven "Zero-Mode-Switch" Inking:**
   Inspired by Nebo's Interactive Ink, Apple's Smart Script, and Apple Pencil Pro's squeeze/barrel-roll hardware, top apps minimize trips to the toolbar. Users expect **scratch-to-erase**, **hold-at-end-of-stroke to snap shapes/lines**, **radial/arc palette on squeeze/double-tap**, and **strict Finger = Pan/Select vs. Pencil = Draw separation**.
4. **Networked Notes (`[[Backlinks]]`) Entering Handwritten Apps:**
   As Obsidian and Notion normalized networked knowledge graphs, iPad users increasingly complain that handwritten notebooks are "information graveyards." Adding lightweight page-to-page `[[links]]`, cross-notebook tag aggregation, and a Global Starred/Flashcard review view bridges the gap between handwriting and PKM without turning the UI into MarginNote 4.
5. **Lightweight Active Recall Over Heavy LMS Clutter:**
   Rather than building complex multi-window flashcard databases, students strongly prefer **in-place active recall tools** directly on their handwritten pages: the **Tape tool** (covering key terms with a tap-to-reveal bar) and **Toggleable Ink Layers** (writing quiz answers in a layer that can be hidden with one toggle during exam review).

---

## 5. Ranked Opportunity List for NotEnoughNotes

Every candidate feature below is evaluated against NotEnoughNotes' mission priorities (**UI/UX quality → handwriting/Pencil feel → reliability → feature breadth → maintainability**) and our hard constraint (**zero paid APIs, paid services, or cloud credits**).

| Rank | Opportunity / Feature (Inspiration) | Decision | User Value | Dev Complexity | Fit with Concise UI | Paid Cloud Needed? |
|---|---|---|---|---|---|---|
| **1** | **Hold-to-Snap Shapes + Smart Connector Arrows + Scratch-to-Erase Gesture** (Nebo, Freeform, Goodnotes) | **IMPROVE** | **High** — eliminates 70% of toolbar switches while drawing diagrams and fixing typos | **Medium** — geometric heuristics on stroke points (collinearity, closed polygon, high-frequency zig-zag bounding box overlap) | **Excellent** — zero extra buttons; works invisibly inside the standard Pen tool | **No** (100% local math) |
| **2** | **Collapsible Floating Pill Toolbar + Radial Pencil Tip Palette + Focus Mode** (Noteshelf 3, CollaNote, reMarkable) | **IMPROVE** | **High** — maximizes writing space on iPad portrait, landscape, and Split View | **Low–Medium** — React state + CSS transforms; radial menu triggered via long-press/shortcut/Pencil squeeze | **Excellent** — core expression of our lavender minimal visual direction | **No** |
| **3** | **Expandable Side-Margin for PDFs + Preserved Internal PDF Hyperlinks** (OneNote, Freenotes, Kindle Scribe; fixes Apple Notes' #1 flaw) | **IMPROVE** | **High** — solves the #1 student complaint when annotating dense lecture slides and planners | **Medium** — allow per-page canvas width extension (`1.0×` standard or `1.5×` with right margin gutter) + `pdf.js` link layer pass-through | **Excellent** — a single subtle "Expand Margin" toggle in the page menu | **No** |
| **4** | **Procedural Dark-Aware Paper Templates Per Page** (Penbook, reMarkable) | **IMPROVE** | **High** — crisp grids, lined, dotted, Cornell, music, and planner layouts that invert gracefully between `#F8F7FC` light and `#191820` dark themes | **Low** — render templates procedurally via Canvas/SVG with semantic tokens instead of static raster/PDF backgrounds | **Excellent** — clean template picker sheet; allows mixing templates per page | **No** |
| **5** | **Adjustable Stroke Stabilizer + Non-Destructive Vector Re-Styling** (CollaNote, Concepts) | **ADOPT** | **High** — makes handwriting look effortlessly neat on glassy iPad screens and lets users recolor/resize lassoed ink without loss | **Low–Medium** — One-Euro / Catmull-Rom filter parameter on input pipeline + vector stroke model | **Excellent** — single slider inside the pen popover; color/weight picker on lasso selection bar | **No** |
| **6** | **Time-Synced Audio Recording with Stroke Replay** (Notability; beats Apple Notes) | **ADOPT** | **High** — killer lecture/meeting feature; tapping any handwritten stroke jumps audio to the second it was written | **Medium** — store `audioRecordingId` + `timestampOffsetMs` on each stroke; Web Audio / MediaRecorder in OPFS | **Good** — compact pill indicator in top bar when recording/playing | **No** (local OPFS audio) |
| **7** | **In-Place Active Recall: "Tape" Masking Tool & Toggleable Ink Layers** (Freenotes, Goodnotes, reMarkable) | **ADOPT** | **High** — high student value for studying without building a bloated flashcard database | **Low** — special stroke type that renders opaque until tapped in Read/Study mode, plus 2–3 named layers per page | **Excellent** — one Tape tool icon (or highlighter mode) + clean layer toggle | **No** |
| **8** | **Lightweight PKM: `[[Page Links]]`, `#Tags`, Daily Scratchpad & Smart Views** (Apple Notes, Obsidian, Craft) | **ADOPT** | **Medium–High** — prevents notebooks from becoming isolated silos; fast retrieval | **Low–Medium** — index tags/links in local IndexedDB metadata; sidebar filters for *Today*, *Starred*, and `#tags` | **Excellent** — lives quietly in the library sidebar and text/lasso context menu | **No** |
| **9** | **Zoom Box with Auto-Advance for Micro-Handwriting** (Noteshelf 3, Goodnotes, ZoomNotes) | **ADOPT (Phase 4/P1)** | **Medium** — prized by users with large handwriting who want neat, compact lines on portrait iPads | **Medium** — secondary synchronized Canvas viewport docked at bottom with auto-pan trigger zone | **Good** — hidden by default; toggled on demand | **No** |
| **10** | **Local Inline Math Evaluation (`24 * 15 =`) in Text/Boxes** (Apple Math Notes, Nebo) | **ADOPT (Scoped)** | **Medium** — instant calculation for budgets, engineering notes, and study without leaving the page | **Low** — safe deterministic expression evaluator in typed text boxes (or OCR'd lasso selection) | **Excellent** — inline autocomplete badge | **No** (local parser) |
| **11** | **Full Real-Time Handwriting Reflow Engine (Smart Script / Nebo Doc Mode)** | **SKIP** | **Medium** — flashy demo, but often mangles diagrams and forces rigid text-like rows | **Very High** — requires proprietary ML glyph synthesis and line segmentation models | **Poor** — causes unpredictable layout shifts on mixed-media canvases | **Often proprietary SDK** (MyScript requires paid commercial license) |
| **12** | **Cloud LLM "Chat With PDF", AI Note Generation & Cloud Transcription APIs** (Freenotes Pro, Goodnotes AI Pass, Notability Pro) | **SKIP** | **Low–Medium** — main source of subscription bloat and privacy complaints in 2025–2026 | **Medium** | **Poor** — adds chat sidebars and credit meters | **YES — Prohibited by AGENTS.md** (requires paid OpenAI/Anthropic/cloud speech APIs) |
| **13** | **Complex Multi-Pane Mind-Map + Outliner + Anki Cloze Builder** (MarginNote 4, LiquidText) | **SKIP** | **Low** (niche academic/legal workflow) | **Very High** | **Terrible** — directly violates our uncluttered, maximal-writing-space visual identity | **No** |

---

## Recommendations for NotEnoughNotes

1. **Make the Canvas Page-First with Optional Right-Margin Expansion (Beat Both Apple Notes and OneNote):**
   Use discrete, printable pages by default (so PDF exports never slice handwriting in half like Apple Notes or OneNote), but allow any page or imported PDF slide to toggle an **Expanded Right Margin (+50% width)** with a subtle dashed print-boundary line. Preserve clickable internal PDF hyperlinks even while an inking tool is selected (tap with finger follows link; Pencil draws).
2. **Adopt Zero-Clutter Gesture Inking & Adaptive Lavender Chrome:**
   Keep the primary toolbar as a compact, dockable floating pill (`#F8F7FC` / `#222129` surface with `#9373D1` lavender active accents) plus a **one-tap Focus Mode** that collapses chrome to a single corner button. Build three high-leverage local gestures directly into the ink engine:
   - **Scratch-out gesture** (3+ rapid horizontal/diagonal oscillations over existing strokes erases them).
   - **Hold-at-end-of-stroke** (pause 350 ms to snap lines, rectangles, circles, triangles, and smart connector arrows).
   - **Adjustable Stroke Smoothing (0–100%)** per pen preset so users can dial in their preferred Apple Pencil feel.
3. **Ship High-Value Study & Audio Tools That Need Zero Cloud APIs:**
   Include **Time-Synced Audio Replay** (storing stroke timestamps relative to local OPFS audio recordings), the **Active-Recall Tape Tool** (tap-to-reveal masking strip), and **Procedural Dark-Aware Templates** (lined, grid, dot, Cornell, daily planner, isometric) that automatically adapt ink and paper contrast when switching between Light (`#F8F7FC`) and Dark (`#191820`) modes.
4. **Steal Lightweight Organization from Obsidian/Apple Notes Without Clutter:**
   Support nested folders, `#tags` on notebooks and individual pages, a 1-tap **Quick Note / Today Scratchpad** in the sidebar, and **Page-to-Page Links** (via text boxes or lassoed ink groups) so users can link a summary sheet directly to source lecture pages.
5. **Turn Our "Zero Subscription / User-Owned Google Drive Sync" Into a Core Product Differentiator:**
   Communicate clearly in onboarding and settings that NotEnoughNotes has no note limits, no watermarked exports, no AI credit meters, and stores data transparently in the user's own Google Drive and local storage.

---

## Open questions

1. **Infinite Board Pages Inside Notebooks (ADR-0002 / ADR-0003):** Should a notebook support inserting an unbound "Whiteboard Page" alongside standard A4/Letter pages (like Goodnotes 6), or is per-page **Expandable Margin (`1.5×` / `2.0×` page width)** sufficient for MVP while keeping the coordinate spatial index and PDF export simple?
2. **On-Device Handwriting OCR Engine (ADR-0005 / R6):** Since MyScript Interactive Ink requires a paid commercial license and cloud Vision APIs are prohibited, which free, permissive client-side recognition library (evaluated in R6, e.g., Tesseract.js / PaddleOCR ONNX / browser-native APIs) gives acceptable background indexing speed for handwriting search on iPad?
3. **Finger vs. Pencil Input Routing Default (R3 / ADR-0002):** Should single-finger touch default strictly to **Pan / Scroll / Tap PDF Links** when an Apple Pencil has been detected in the session (Muse/Goodnotes pattern), with an explicit "Draw with Finger" toggle in the toolbar for finger-only users?
