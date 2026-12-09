# NotEnoughNotes — Real-iPad Hardware Test Checklist (`H1`)

**Product:** NotEnoughNotes ("Made by Kav1n") · **Gate:** `PRD.md` §10 Real-iPad Release Gate (`H1`)
**Target OS:** iPadOS `18.4+` (primary `26.x` / `27.x`) · **Companion Guide:** [docs/DEPLOY.md](./DEPLOY.md)

## Executive Summary

- **Purpose:** Verify on physical iPad hardware every capability that headless Linux Chromium/WebKit cannot prove:
  Home Screen WebClip installation, offline cold-boot and reload, `navigator.storage.persist()`, Stage Manager and
  Split View safe-area geometry, 240 Hz Apple Pencil telemetry (`pressure`, `altitudeAngle`, `azimuthAngle`, `twist`,
  hover), palm-shield contact diameters (`2 × UITouch.majorRadius`), Scribble isolation, vector PDF export in iPadOS
  **Files** and **Apple Preview**, `MediaRecorder` interruption recovery, standalone Google Drive OAuth (`SP1b`), and
  real-iPad VoiceOver / Full Keyboard Access / Switch Control.
- **No Duplication of `Q1` and `Q2` Protocols:** Performance timing, 240 fps slo-mo latency, 500-page PDF memory soak,
  and 30-minute battery steps live in [docs/perf/ipad-protocol.md](./perf/ipad-protocol.md) and
  [docs/notes/Q1.md](./notes/Q1.md). Real-iPad VoiceOver, Pencil + VoiceOver coexistence, Full Keyboard Access, and
  Switch Control procedures live in [docs/notes/Q2.md](./notes/Q2.md) `(Q2 merge: confirm)`. This checklist links
  directly to those protocols and records their pass/fail sign-off.
- **Coverage of `KNOWN_ISSUES.md` (`(H1)`):** Every open `(H1)` item in [docs/KNOWN_ISSUES.md](./KNOWN_ISSUES.md)
  (including train 11 additions from `B3e`, `B13`, `Q1`, `S1`, `B7f`, and `D4a`) has an explicit step and sign-off row
  below.

---

## Hardware & Environment Sign-Off Header (Copy into `docs/notes/H1.md`)

Fill out one header block per physical iPad tested:

| Field | Recorded Value |
|---|---|
| **Date & Tester** | `YYYY-MM-DD` · Kavin |
| **iPad Model & Screen Size** | e.g., iPad Pro 11" / 13" (M2/M4), iPad Air 11" / 13", iPad (10th gen) (`………"`, `……… Hz`) |
| **iPadOS & Safari Version** | e.g., iPadOS `26.x` / `27.x` (`18.4+` floor), WebKit/Safari build `………` |
| **Apple Pencil Model(s)** | `[ ] Pro` · `[ ] 2nd Gen` · `[ ] USB-C` · `[ ] 1st Gen` |
| **Hardware Keyboard / Trackpad** | `[ ] Magic Keyboard` · `[ ] Smart Keyboard Folio` · `[ ] Bluetooth Keyboard` · `[ ] None` |
| **Execution Contexts Tested** | `[ ] Safari Browser Tab` · `[ ] Installed Home Screen WebClip (display: standalone)` |
| **Git Commit Hash & App Version** | Commit `………` · Version `0.1.0` (`__NEN_APP_VERSION__`) |
| **Deployed / Preview HTTPS URL** | `https://………` (Host: `[ ] Cloudflare Pages` · `[ ] Netlify` · `[ ] Local mkcert / Tailscale`) |
| **Exported `.nentrace.json` Files** | `notenoughnotes-YYYYMMDD-HHMMSS.nentrace.json` (list all saved trace filenames) |
| **Overall Release Verdict** | `[ ] PASS (0 Blockers, 0 Unresolved Majors)` · `[ ] BLOCKED (see Triage Table)` |

---

## Session 1 — Install, Cold Boot, Splash, Offline & Storage Persistence

**Owners / Specs:** `APP-1`, `SYNC-1`, `SET-1`, `SET-2`, `ONB-1`, `B14`, `B2w`, `B13`, `D4a`, `V1`
**Linked Protocols:**
[docs/perf/ipad-protocol.md §Optional quick checks (`P-COLD`, `P-COMMIT`)](./perf/ipad-protocol.md),
[docs/notes/V1.md §Phase B part 1 (`Item 12 — Splash Wordmark CLS`)](./notes/V1.md)

| Step ID | Requirement & `KNOWN_ISSUES.md` Reference | Action & Pass Criterion | Safari Tab | Home Screen App | Pass / Fail & Notes |
|---|---|---|---|---|---|
| **`S1-1`** | **Safari Coach Mark & Home Screen Install** (`APP-1`, `B14`, `10-onboarding.md` §4, `KNOWN_ISSUES.md:648`) | Open the HTTPS URL in iPad Safari. Verify `InstallCoachMark` (`shouldShowInstallCoachMark`, heading `"Add to your Home Screen"`) appears once idle, points toward Safari's Share bar, and can be dismissed (`Remind later` / `Don't show again` / `Close`; note in Settings → Sync & storage whether the fixed card overlaps `Sign out` before dismissal per `KNOWN_ISSUES.md:648`). Tap Safari **Share → Add to Home Screen**, launch the installed icon, and verify `isStandaloneDisplayMode()` (`navigator.standalone === true` or `(display-mode: standalone)`) is active with **zero** browser URL bar and that `InstallCoachMark` never renders in standalone mode. | | | |
| **`S1-2`** | **Cold-Boot `<Splash />`, Theme Status Bar & Font Swap** (`APP-1`, `SET-1`, `B14`, `B13` `KNOWN_ISSUES.md:586`, `D4a` `KNOWN_ISSUES.md:819`, `V1`) | Test cold launch in **Light** (`#F9FAFB`) and **Dark** (`#101011`) themes in both Safari and standalone mode. Confirm `public/theme-hint.js` sets `data-theme` and `<meta name="theme-color">` before first paint with **zero white flash** in Dark mode, the iPadOS status bar matches `theme-color` (`KNOWN_ISSUES.md:586`), and the pre-JS splash hands over to the React `<Splash />` and Library header with no visible layout jump as the self-hosted **Inter** font loads (`KNOWN_ISSUES.md:819`, [docs/notes/V1.md §Phase B part 1 §5](./notes/V1.md)). | | | |
| **`S1-3`** | **Airplane Mode Cold Start (`<= 1.5 s`) & Offline Reload** (`APP-1`, `B0` `KNOWN_ISSUES.md:7`, `Q1`) | Enable **Airplane Mode** (Wi-Fi and Cellular off). Run the `P-COLD` check in [docs/perf/ipad-protocol.md](./perf/ipad-protocol.md) (`<= 1.5 s` cold start to Library heading). Then open a notebook, draw a stroke, and reload the page in Safari and reopen the Home Screen app while still offline (`KNOWN_ISSUES.md:7`): confirm the Service Worker (`sw.js`) serves the app shell and all precached assets cleanly without a WebKit `"Cannot open page"` error. | | | |
| **`S1-4`** | **First-Run Interactive Welcome Notebook** (`ONB-1`, `B13` `KNOWN_ISSUES.md:586`) | On a clean profile (or via **Settings → Help → Reopen Welcome**), open `Welcome to NotEnoughNotes` (`WELCOME_NOTEBOOK_ID`). Complete all 5 interactive exercises with Apple Pencil and finger gestures (write name, 2-/3-finger undo/redo, scribble-to-erase, draw & hold circle, pinch zoom) (`KNOWN_ISSUES.md:586`), and confirm `"Skip & Start Writing"` exits cleanly. | | | |
| **`S1-5`** | **Storage Persistence, Quota & `pagehide` Durability** (`SYNC-1`, `SET-2`, `B2w`, `Q3` `D11`, `B1b-fix` `KNOWN_ISSUES.md:139`) | Open **Settings → Sync & storage**: record `navigator.storage.persisted()` badge (`Protected` vs `May be cleared`) and `navigator.storage.estimate()` usage/quota (`B2w`). Then run [docs/notes/Q3.md §Real-iPad Spot Checks #1 (`D11`)](./notes/Q3.md): pan/zoom to a non-default scroll offset, draw 3 rapid strokes, immediately swipe-kill the standalone app (or reload Safari), relaunch, and verify all 3 strokes survived (`P-COMMIT`) and whether `editor.lastView` restored the scroll/zoom position (`KNOWN_ISSUES.md:139`). | | | |

---

## Session 2 — Windowing, Stage Manager Safe Areas & Display Settings

**Owners / Specs:** `TOOL-1`, `TOOL-2`, `GEST-1`, `SET-1`, `U1`, `D1`, `D2`, `D4a`–`D4d`, `V1`
**Linked Baselines:** [docs/notes/V1.md §5 (`Deliverable 3 — Geometry Scaffolding`)](./notes/V1.md),
[docs/notes/V1.md §Phase B part 1 (`§3 Truncation finder & canvas-share probe results`)](./notes/V1.md), and `V1`
Phase B part 2 WebKit visual baselines `(V1 merge: confirm)`

| Step ID | Requirement & `KNOWN_ISSUES.md` Reference | Action & Pass Criterion | Safari Tab | Home Screen App | Pass / Fail & Notes |
|---|---|---|---|---|---|
| **`S2-1`** | **Orientations, Split View & Stage Manager Safe Areas** (`TOOL-1`, `U1`, `D2`, `ARCHITECTURE.md` §13, [docs/notes/D2.md §8 Q3](./notes/D2.md)) | Rotate between **Portrait** (`820×1180` / `744×1133`) and **Landscape** (`1180×820` / `1366×1024`), resize in **Split View** (`1/2` `~507–590 pt`, `1/3` / **Slide Over** `320–375 pt`), and open a narrow **Stage Manager** window (`320–375 pt`). Verify whether `env(safe-area-inset-top)` already clears iPadOS's top-left `72×44 pt` window controls pill or relies on our fixed `48 pt` compact top clearance (`ARCHITECTURE.md` §13), and confirm `0 px` horizontal overflow at every width. | | | |
| **`S2-2`** | **`20 pt` Perimeter Guard & System Gesture Rollback** (`GEST-1`, `ADR-0006` §2, `B12`) | Verify all toolbar capsules, pucks, and pills sit `>= 20 pt` from all four screen edges. With an ink tool active, perform: (a) bottom Home-indicator swipe, (b) top-right Control Center pull-down, (c) right-edge Slide Over pull-in, (d) 4/5-finger multitasking pinch, and (e) bottom-corner (`<= 48 pt`) Apple Pencil Quick Note / screenshot swipe. Confirm `pointercancel` discards short (`< 80 ms`) and corner (`<= 48 pt`) strokes cleanly, leaving **zero stray ink** on the page. | | | |
| **`S2-3`** | **Display Accessibility Settings & Media Queries** (`SET-1`, `U1` `KNOWN_ISSUES.md:58`, `D4` `KNOWN_ISSUES.md:698`) | Toggle iPadOS **Settings → Accessibility → Display & Text Size → Reduce Transparency** vs in-app **Settings → General → Reduce transparency** (`[data-reduce-transparency="true"]`): record whether iPadOS Safari exposes `@media (prefers-reduced-transparency: reduce)` (`KNOWN_ISSUES.md:58,698`) and confirm the in-app switch renders opaque chrome in Light and Dark. Also toggle **Increase Contrast** (`prefers-contrast: more`), **Reduce Motion** (`prefers-reduced-motion: reduce`), and **Larger Text** (`-apple-system-body` / Page Zoom up to `200%`; detail checks in Session 8 `DT-1`..`DT-4`). | | | |
| **`S2-4`** | **Overlay Focus Return & Touch `click` Details** (`U1` `KNOWN_ISSUES.md:63`, `U1/Q2/H1` `KNOWN_ISSUES.md:117`, [docs/notes/Q2.md §Stage 1 Outcome #4](./notes/Q2.md) `(Q2 merge: confirm)`) | Tap toolbar buttons and menu openers (`+ New`, `More`, `Pen` options, `Settings`) with a finger and with Apple Pencil, then dismiss each `Popover`, `Sheet`, or `ContextMenu` via an outside tap and via hardware `Escape`. Verify focus returns to the invoking trigger button rather than dropping to `<body>` (`KNOWN_ISSUES.md:117`), and confirm single-tap activation works cleanly (`KNOWN_ISSUES.md:63`). | | | |
| **`S2-5`** | **Dark Theme Canvas Tile Seams Check** (`Engine/Q1` `KNOWN_ISSUES.md:356`) | Switch app theme to **Dark** while viewing a notebook with **Crisp White** (`#FFFFFF`) paper at `100%` and `200%` zoom. Inspect whether faint 1-device-pixel vertical/horizontal grid lines (`~218–256 pt` tile seams seen in headless Linux Chromium/WebKitGTK, `KNOWN_ISSUES.md:356`) appear on the physical Retina iPad display or if the page renders seamlessly. | | | |
| **`S2-6`** | **Inter Font Label Widths & Compact Tool Options** (`D4a/H1` `KNOWN_ISSUES.md:819`, `G1/D4c` `KNOWN_ISSUES.md:340`, [docs/notes/V1.md §Phase B part 1 §3–§4](./notes/V1.md) & Phase B part 2 `(V1 merge: confirm)`) | Inspect the Pen options popover/sheet at `1180 pt` landscape, `507 pt` Split View, and `320 pt` Slide Over (`KNOWN_ISSUES.md:340,819`): verify `Ballpoint | Fountain | Fineliner | Pencil` and `Curated | Color-blind safe | Custom` labels, custom colour hex row, and Focus puck Obsidian dot visibility on dark glass (`KNOWN_ISSUES.md:337`). | | | |

---

## Session 3 — Apple Pencil Telemetry, Palm Rejection, Hover & Gestures

**Owners / Specs:** `INK-1`..`INK-10`, `GEST-1`..`GEST-3`, `TOOL-2`, `TOOL-3`, `APP-4`, `ADR-0006`, `B1a`, `B1b`,
`B1p`, `B3`, `B3x`, `B3e`, `B12`, `B14p`, `U2`, `Q1`
**Linked Protocol (Do Not Duplicate Steps):** Execute **Steps 0, 1, and 2** and **Optional quick checks `P-MOVE`,
`P-PAN`, and `P-XFORM`** in [docs/perf/ipad-protocol.md](./perf/ipad-protocol.md) (context in
[docs/notes/Q1.md](./notes/Q1.md)).

| Step ID | Requirement & `KNOWN_ISSUES.md` Reference | Action & Pass Criterion | Safari Tab | Home Screen App | Pass / Fail & Notes |
|---|---|---|---|---|---|
| **`S3-1`** | **Palm Contact Diameter & Timing Calibration** (`GEST-1`, `GEST-3`, `INK-9`, `ADR-0006` §2, `ARCHITECTURE.md` §13, `PRD` §11.1, `U1` `KNOWN_ISSUES.md:61`, `B13` `KNOWN_ISSUES.md:586`) | Open **Settings → Gestures → Test Pad** (with `Show touch details` on) and the Editor **Diagnostics HUD** (`?hud=1` or **Settings → Gestures → Advanced → Diagnostics HUD**). Record `PointerEvent.width` / `height` (`2 × UITouch.majorRadius`) across small/large fingertips (`16–32 pt` expected) vs resting palm / hypothenar edge (`40–100+ pt` expected). Verify that with 1-finger mode set to **Scroll** (default), resting the palm before, during, and right after writing triggers **0 stray marks, 0 accidental 2-finger Undos, and 0 un-reverted pans**, confirming the `40 pt` contact threshold, `300 ms` pen lockout, `50 ms` grazing buffer, and `750 ms` `penArrivalMs` rollback. | | | |
| **`S3-2`** | **120 Hz vs 60 Hz Cadence, Prediction & WebKit Bug 284852** (`INK-2`, `ARCHITECTURE.md` §13, `Q1` `KNOWN_ISSUES.md:966`) | Run **Step 0** (trace export), **Step 1** (`240 fps` slo-mo tip-to-ink lag `<= 18 ms`), and **Step 2** (`120 Hz` vs `60 Hz` cadence, `?hud=1&predict=1` vs `predict=2`, and palm-down `getCoalescedEvents()` fallback for WebKit Bug 284852) in [docs/perf/ipad-protocol.md](./perf/ipad-protocol.md). Record the completed Step 1 and Step 2 tables and exported `.nentrace.json` filenames. | | | |
| **`S3-3`** | **Apple Pencil Hardware Tiers: Pro, 2, USB-C & Hover** (`INK-1`, `INK-3`, `GEST-2`, `B1a`, `B3`, `U1` `KNOWN_ISSUES.md:61`) | Test each available Apple Pencil model:<br>• **Pencil Pro:** verify barrel roll (`twist` field in HUD; note whether WebKit's `PointerEvent` twist flag is on/off, zero angle, and rotation direction on Fountain Pen & Chisel Highlighter).<br>• **Pencil 2 / 1:** verify pressure curve + float `altitudeAngle` / `azimuthAngle` shading.<br>• **Pencil (USB-C):** verify `pressure === 0` detection falls back to `0.5` + velocity width taper and shows the USB-C caption in the Pen popover.<br>• **Hover (`buttons === 0`):** verify nib footprint / eraser ring tracks smoothly without tilt (`KNOWN_ISSUES.md:61`) and clears sticky hover on dark toolbar pills (`KNOWN_ISSUES.md:331,586`). | | | |
| **`S3-4`** | **Pencil Grain (`B1p`), Study Tape, Zoom Box & Preset Bar** (`INK-7`, `INK-8`, `TOOL-2`, `B1p` `KNOWN_ISSUES.md:14`, `B3x` `KNOWN_ISSUES.md:518,534`, `U2` `KNOWN_ISSUES.md:334,611`) | • **Pencil tool (tool 5, `B1p`):** check Retina paper-grain shading from upright light/heavy pressure to tilted (`< 60°`) broad shading; confirm before deployment whether any `B1p` constant needs tuning under `algorithmVersion = 1` (`B1p.md`).<br>• **Study Tape (`INK-7`) & X8 timings (`KNOWN_ISSUES.md:518,534`):** draw Tape strips, verify wet-vs-committed parity, HUD `Move time p95 <= 4 ms` and `Wet ink p95 <= 1.5 ms`, finger tap to reveal/hide, and stroke-eraser tape shield.<br>• **Zoom Box (`INK-8`, `KNOWN_ISSUES.md:534`):** write in the magnified strip, verify auto-advance, overview slice responsiveness, PDF background rendering in the overview, and Split View / `320 pt` layout.<br>• **Preset Bar (`U2`, `KNOWN_ISSUES.md:334,611`):** test Pencil hover, long-press context menu (`Save` / `Update` / `Rename` / `Remove`), and confirm removing/saving a preset on a `120 Hz` ProMotion iPad hands focus cleanly within the 10-frame (`~83 ms`) window (`KNOWN_ISSUES.md:611`). | | | |
| **`S3-5`** | **Presentation Mode & Laser Pointer at 120 Hz** (`APP-4`, `B14p` `KNOWN_ISSUES.md:212,220`) | Enter **More → Present** (`B14p`). Verify editing chrome hides, `navigator.wakeLock` keeps the iPad screen awake without dimming (`KNOWN_ISSUES.md:220`), Pencil hover shows the laser dot, and drawing fast curves at `120–240 Hz` produces a smooth fading laser trail with `<= 20 ms` frame time and **no visible width steps** at segment joints (`KNOWN_ISSUES.md:212`). | | | |
| **`S3-6`** | **Dense Page Pan/Pinch (`P-PAN`) & 1,000-Stroke Lasso (`P-XFORM`)** (`INK-2`, `SEL-1`, `B3s/Q1` `KNOWN_ISSUES.md:31`, `Engine/Q1` `KNOWN_ISSUES.md:954,966`) | Run the `P-PAN` (3,000-stroke and pencil-shaded pages: `>= 55 fps`, `Frame time p95 <= 20 ms`, pinch tile settle `<= 250 ms` vs server `1.21 s`, `KNOWN_ISSUES.md:954`) and `P-XFORM` (lasso `~1,000` strokes, drag and drop: verify whether bake+encode + worker round-trip has any visible hitch on iPad, `KNOWN_ISSUES.md:31`) checks from [docs/perf/ipad-protocol.md §Optional quick checks](./perf/ipad-protocol.md). | | | |
| **`S3-7`** | **Elements Popover / Sheet Card Menu Dismissal** (`INK-10`, `B3e/H1` `KNOWN_ISSUES.md:871`) | Save 3 lassoed ink groups into **Elements** (`B3e`). Open Elements at `1024+ pt` (Popover) and `320 pt` (Sheet), open a card's `⋯` menu, and tap **outside** the menu (onto another card, `Close`, or the colour switch) with both a finger tap, a long touch press, and Apple Pencil (`KNOWN_ISSUES.md:871`). Verify the tap only closes the menu (never stamps the other card or closes the dialog; `CLICK_SUPPRESS_AFTER_UP_MS = 1000 ms` + paired `mousedown` guard), and verify where focus lands (`⋯` or `Close` / `Close Elements`, never `<body>`). | | | |

---

## Session 4 — Typed Text, Scribble Isolation & Clipboard

**Owners / Specs:** `TXT-1`, `TXT-2`, `SEL-2`, `GEST-4`, `ADR-0005` §4, `ADR-0006` §3, `B3s`, `B5`, `B9`, `B12`
**Linked Protocol:** [docs/perf/ipad-protocol.md §Step 5 (`copy a selection as a PNG`)](./perf/ipad-protocol.md)

| Step ID | Requirement & `KNOWN_ISSUES.md` Reference | Action & Pass Criterion | Safari Tab | Home Screen App | Pass / Fail & Notes |
|---|---|---|---|---|---|
| **`S4-1`** | **Unfocused Text Box Scribble Isolation** (`TXT-2`, `ARCHITECTURE.md` §13, `ADR-0006` §2, `B5`) | Place a formatted TipTap text box on a page, tap the canvas to **unfocus** it (so it renders via the static renderer with `pointer-events: none` and no `contenteditable`), switch to the Pen tool, and handwrite with Apple Pencil **`10 pt`** away, **`40–60 pt`** away, and directly across the unfocused text box. Verify iPadOS `UIIndirectScribbleInteraction` **never** steals the stroke or focuses the text box—every stroke commits as normal canvas ink. | | | |
| **`S4-2`** | **Focused Text Box & UI Field Scribble Entry** (`TXT-2`, `B5`, `B9`, `B13`) | Tap with a finger inside a text box (or select the Text tool and tap) to focus TipTap (`contenteditable="true"`). Write inside it with Apple Pencil and verify iPadOS Scribble inserts and edits typed text cleanly. Repeat inside the Library search bar, `NewNotebookSheet` title field, and Settings text inputs. | | | |
| **`S4-3`** | **`visualViewport` `TextFormatBar` Docking & Caret/Loupe** (`TXT-1`, `ADR-0005` §4, `ADR-0006` §3, `U1` `KNOWN_ISSUES.md:60`) | With the on-screen software keyboard shown (detach/disable hardware keyboard), focus a text box and trigger Scribble and keyboard height transitions (`KNOWN_ISSUES.md:60`). Verify `window.visualViewport` (`height` and `offsetTop`) docks `TextFormatBar` cleanly `12–14 pt` above the software keyboard without clipping or jumping, 1-finger drag places the caret and invokes the iPadOS selection loupe inside `.viewport { touch-action: none }`, and tapping the keyboard-dismiss key hides the keyboard cleanly. | | | |
| **`S4-4`** | **3-Finger Undo/Redo Routing & Hardware `Return` / Shortcuts** (`TXT-2`, `GEST-4`, `ADR-0005` §4, `ADR-0006` §3, `B3x` `KNOWN_ISSUES.md:534`, `B13` `KNOWN_ISSUES.md:586`) | Inside a focused text box, perform a 3-finger swipe left/right (or tap the iPadOS Undo HUD / software keyboard undo key): verify `beforeinput` (`historyUndo` / `historyRedo`) routes into `NotebookHistory` (one unified undo stack with ink). With a hardware keyboard attached, verify bare keys (`P`, `H`, `E`, `L`, `S`, `T`, `R`, `1`–`9`) type letters inside focused inputs without switching tools, hardware `Return` inside Zoom Box wraps to the next line (`KNOWN_ISSUES.md:534`), and first shortcut triggers `tipShortcuts` (`KNOWN_ISSUES.md:586`). | | | |
| **`S4-5`** | **`ClipboardItem` PNG Copy & Keyboard `⌘C`/`⌘X`/`⌘V`** (`SEL-2`, `B3s` `KNOWN_ISSUES.md:17`, `B3s/B12` `KNOWN_ISSUES.md:75`) | Run **Step 5** of [docs/perf/ipad-protocol.md](./perf/ipad-protocol.md): lasso ink strokes, tap **Copy** in `SelectionActionBar`, and paste into **Apple Notes** and **Freeform** (`KNOWN_ISSUES.md:17`). Also verify `⌘C`, `⌘X`, and `⌘V` on the canvas when nothing editable is focused (`KNOWN_ISSUES.md:75`), and cross-page / cross-notebook paste of mixed ink + text + images. | | | |

---

## Session 5 — Images, PDFs, 500-Page Soak, Vector Export & Share Sheet

**Owners / Specs:** `IMG-1`, `IMG-2`, `PDF-1`, `PDF-2`, `PDF-3`, `PAGE-2`, `PAGE-4`, `SRCH-1`, `SRCH-2`, `B4`, `B6`,
`B7`, `B7f`, `B10`, `Q1`
**Linked Protocol (Do Not Duplicate Steps):** Execute **Step 3** (`500-page PDF fling with recognition running`) and
**Optional quick checks `P-OPEN`, `P-PDF`, and `P-SRCH`** in [docs/perf/ipad-protocol.md](./perf/ipad-protocol.md).

| Step ID | Requirement & `KNOWN_ISSUES.md` Reference | Action & Pass Criterion | Safari Tab | Home Screen App | Pass / Fail & Notes |
|---|---|---|---|---|---|
| **`S5-1`** | **`<input type="file">` Cancel Path** (`IMG-1`, `PDF-1`, `U1` `KNOWN_ISSUES.md:56`) | Trigger **Library → `+ New` → Import PDF** and **Editor → Image tool → Pick image**, then tap **Cancel** / dismiss the iPadOS file/photo picker without selecting a file (`KNOWN_ISSUES.md:56`). Verify `pickFiles` resolves `[]` cleanly via the `cancel` event or window `focus` fallback without leaving a hung promise, stuck loading spinner, or disabled button. | | | |
| **`S5-2`** | **HEIC / HEIF Photos Import & Split View Drag-and-Drop** (`IMG-1`, `IMG-2`, `B6` `KNOWN_ISSUES.md:78`) | Import a native iPhone/iPad **HEIC / HEIF** photo from Photo Library and from Files (`KNOWN_ISSUES.md:78`): record whether iPadOS hands over `.heic` or transcodes to `.jpeg`, and confirm WebKit decodes it via `createImageBitmap`, strips EXIF/GPS metadata, and renders it cleanly (or surfaces `state.importError` if unsupported). Then open **Apple Photos** or **Safari** in **Split View** beside NotEnoughNotes, drag an image onto the canvas, and verify it drops at the exact pointer coordinates. | | | |
| **`S5-3`** | **Page Navigator Drag-and-Drop, Thumbnails & Custom Templates** (`PAGE-2`, `PAGE-4`, `B4/H1` `KNOWN_ISSUES.md:249`) | Open the **Page Navigator** drawer and full **Page Manager** grid on a 100-page notebook (`KNOWN_ISSUES.md:249`). Verify `OffscreenCanvas` worker thumbnails render smoothly without stalling ink/scroll (`<= 8 ms` lane slices under JavaScriptCore), test native touch drag-and-drop page reordering alongside `⋯ → Move up / Move down`, and import a custom JPEG/PDF paper template (`PAGE-4`). | | | |
| **`S5-4`** | **Password-Protected PDF, Internal/External Links & Dark PDF Seams** (`PDF-1`, `PDF-3`, `B7` `KNOWN_ISSUES.md:769`) | Import a password-protected PDF: verify it prompts for the password in memory only and asks again after a reload. On a PDF with TOC outlines and links (`PDF-3`), verify Page Manager's **Outline** tab jumps to chapters, finger-tapping an internal PDF link in Pen mode jumps to the target page and shows the `Back to page` pill, and tapping an external link opens safely via `LinkChip`. In Dark theme, check PDF pages for any `1024 px` tile seams (`KNOWN_ISSUES.md:769`). | | | |
| **`S5-5`** | **500-Page PDF Fling Soak (`P-MEM`) & On-Device HWR (`P-HWR`, `P-SRCH`)** (`PDF-1`, `SRCH-1`, `SRCH-2`, `B7/Q1` `KNOWN_ISSUES.md:739`, `B10/Q1` `KNOWN_ISSUES.md:676`) | Run **Step 3** (`500-page PDF fling with recognition running`: verify `Tile memory <= 250 MB`, `Open page docs <= visible + 12` at rest, **0 Jetsam tab reloads**, and record whether PDF raster LRU + tile pool ever triggers memory pressure per `KNOWN_ISSUES.md:739`, plus coarse HWR `ms/line` vs `<= 800 ms` target per `KNOWN_ISSUES.md:676`) and **Optional quick checks `P-OPEN`, `P-PDF`, and `P-SRCH`** (`<= 150 ms/keystroke` search responsiveness) in [docs/perf/ipad-protocol.md](./perf/ipad-protocol.md). | | | |
| **`S5-6`** | **Annotated Vector PDF Export (`B7f`), Share Sheet, Save, Files & Apple Preview at `800%`** (`PDF-2`, `B7` `KNOWN_ISSUES.md:768`, `B7f/Q1` `KNOWN_ISSUES.md:1003`, `B7f/H1` `KNOWN_ISSUES.md:1011`) | On a multi-page notebook containing **Ballpoint**, **Fountain**, **Fineliner**, **Pencil**, overlapping **Chisel Highlighter** strokes (on both light paper and dark paper), **Typed Text**, and a **Cropped Image**, open **Share & export → PDF**:<br>1. Time a 20-page annotated export (`<= 8.0 s` iPad target, `KNOWN_ISSUES.md:1003`).<br>2. Tap **Share** (2nd-step fresh user activation → `navigator.share({ files })` iPadOS Share Sheet) and **Save** (`<a download>` anchor save in `src/platform/web.ts:396-410`, `KNOWN_ISSUES.md:768`).<br>3. Open the exported PDF in **both** the iPadOS **Files** app (Quick Look / PDFKit) **and** **Apple Preview** on the iPad, and zoom to **`800%`** (`KNOWN_ISSUES.md:1011`): confirm `B7f`'s stroked fineliner (`round` caps/joins) and stroked highlighter (`flat` caps/`round` joins, isolated transparency group with `Multiply` on light pages and `Screen` on dark pages) stay razor-sharp, match the visual weight of the filled variable-width outlines beside them, show **zero double-darkening** where highlights overlap, and keep typed text selectable/searchable. | | | |

---

## Session 6 — Audio Recording, Interruption & Cross-Browser Replay

**Owners / Specs:** `AUD-1`, `AUD-2`, `ADR-0005` §8, `B8`, `T12a`, `Q1`, `Q3`
**Linked Protocol:**
[docs/perf/ipad-protocol.md §Step 4 (`30 minutes of audio and handwriting`)](./perf/ipad-protocol.md)

| Step ID | Requirement & `KNOWN_ISSUES.md` Reference | Action & Pass Criterion | Safari Tab | Home Screen App | Pass / Fail & Notes |
|---|---|---|---|---|---|
| **`S6-1`** | **Live `MediaRecorder`, Screen Wake Lock & Tap-Ink-to-Seek** (`AUD-1`, `AUD-2`, `B8` `KNOWN_ISSUES.md:81,92`) | Tap **Record audio** in the Editor (`KNOWN_ISSUES.md:92`). Write timestamped notes across several minutes without touching the screen between sentences: confirm the live 5-bar level meter responds, `navigator.wakeLock` prevents iPadOS from auto-locking the screen, and stopping saves the recording cleanly. Open **Recordings**, play back at `0.5×`–`2.0×`, confirm future strokes dim to `0.25` opacity and highlight progressively, and with 1-finger mode set to **Scroll** (finger drawing off, `KNOWN_ISSUES.md:81`), tap a recorded stroke with a finger to confirm playback seeks to `max(0, tStart - 2000 ms)` (`2 s` lead-in). | | | |
| **`S6-2`** | **Background / Lock / Siri / Call Interruption & Microphone Permission UX** (`AUD-1`, `ADR-0005` §8, `B8/H1` `KNOWN_ISSUES.md:92,627`, `T12a` `KNOWN_ISSUES.md:711`) | 1. While recording, lock the iPad screen or switch to another app (and test invoking **Siri** or receiving an audio/FaceTime call interruption, `KNOWN_ISSUES.md:92`): verify segment `1` seals cleanly, and returning to NotEnoughNotes surfaces the non-modal **Resume recording** (`S13`) banner. Tap **Resume** to record segment `2` (including two silent segments of equal length per `T12a` `KNOWN_ISSUES.md:711`), stop, and verify seamless multi-segment playback hand-off across the single `<audio>` element (`m2`, `KNOWN_ISSUES.md:92`).<br>2. Force-close the tab/app mid-recording, relaunch, and verify `< 1 s` audio loss (`recChunks` recovery creates `"Recovered recording – <date>"`).<br>3. Deny microphone permission in iPadOS Safari / Settings and tap **Record audio**: verify the **How to fix** sheet displays accurate iPadOS Safari / Home Screen app instructions (`KNOWN_ISSUES.md:627`). | | | |
| **`S6-3`** | **30-Minute Battery Soak & Replay Scrub Latency (`P-AUD`)** (`PRD` §11.2, `B8` `KNOWN_ISSUES.md:92`, `Q1`) | Execute **Step 4** of [docs/perf/ipad-protocol.md](./perf/ipad-protocol.md): compare 30-minute battery drop of audio + handwriting (Run A) vs handwriting alone (Run B; target `A - B <= 10` percentage points), then scrub rapidly back and forth through the 30-minute recording with the HUD on and record `Frame time p95` (target `<= 8 ms` redraw, zero stutter). | | | |
| **`S6-4`** | **Cross-Browser Container Playback (`WebM/Opus` ↔ `MP4/AAC`)** (`ADR-0005` §8, `B8` `KNOWN_ISSUES.md:85`) | Sync or import (`.nen` / `.nenbackup`) a notebook recorded on desktop Chromium (`audio/webm;codecs=opus`) onto the iPad and test playback in iPadOS Safari / Home Screen app; then sync/export the iPad's recording (`audio/mp4` AAC) to desktop Chromium and verify playback, duration display, and seeking in both directions (`KNOWN_ISSUES.md:85`). | | | |

---

## Session 7 — Live Google Drive Sync, Standalone OAuth (`SP1b`) & Recovery

**Owners / Specs:** `SYNC-2`, `SYNC-3`, `SYNC-4`, `SYNC-5`, `ADR-0004` §2, §3, §10, §11, §13.1, `B11`, `B11w`, `B11v`,
`S1`, `Q3`
**Linked Checks:** [docs/notes/S1.md §H1 owner checks on the deployed origin](./notes/S1.md),
[docs/notes/B11w.md §SP1 (`What SP1a did not cover`)](./notes/B11w.md),
[docs/notes/Q3.md §Real-iPad Spot Checks #2 & #3](./notes/Q3.md)

| Step ID | Requirement & `KNOWN_ISSUES.md` Reference | Action & Pass Criterion | Safari Tab | Home Screen App | Pass / Fail & Notes |
|---|---|---|---|---|---|
| **`S7-1`** | **`SP1b` Standalone OAuth Redirect, Fragment Scrub, Silent Renewal & `S8` Missing Permission** (`SYNC-2`, `SYNC-3`, `ARCHITECTURE.md` §13, `B11w/H1` `KNOWN_ISSUES.md:424`, `S1/H1` `KNOWN_ISSUES.md:986`) | Execute `SP1b` ([docs/notes/B11w.md §SP1](./notes/B11w.md)) and the `S1` OAuth checks ([docs/notes/S1.md §H1 owner checks](./notes/S1.md)) on the physical iPad in **both** Safari and the installed **Home Screen PWA (`display: standalone`)**:<br>1. Tap **Turn on sync → Connect Google Drive**: verify Google's consent screen asks only for `drive.file` and email, and returns **inside the standalone Home Screen app** (controlled by `sw.js`, `navigator.serviceWorker.controller !== null`) without stranding the user in a separate Safari tab (`KNOWN_ISSUES.md:424`).<br>2. Confirm the URL shows `#/` with **zero `#access_token`** from the first visible frame (`scrubBootAuthFragment`) and after tapping Back (`KNOWN_ISSUES.md:986`).<br>3. Trigger silent renewal (`prompt=none` at a safe idle moment inside the 5-min expiry window, or after returning from `>= 60 s` backgrounded with pending changes): verify top-level `prompt=none` completes without UI inside standalone mode and restores the exact open notebook, page, and camera zoom (`editor.lastView`).<br>4. Test `S8` missing permission (`KNOWN_ISSUES.md:424`): sign in with the Google Drive checkbox unticked on the consent screen, confirm `MissingPermissionCard` (`"NotEnoughNotes needs access to its own Drive folder"` + **Try again**) appears (`state: error`), then tap **Try again** and grant `drive.file`.<br>5. Test **Sign out**: confirm token revocation succeeds via POST body and NotEnoughNotes disappears from `https://myaccount.google.com/permissions` (`S1.md`). | | | |
| **`S7-2`** | **Two-Device Convergence, Airplane Reconnect, `E4` Contact Gate & Drive Layout** (`SYNC-2`, `B11`, `B4/H1` `KNOWN_ISSUES.md:249`, `S1/H1` `KNOWN_ISSUES.md:986`, [docs/notes/Q3.md §Real-iPad Spot Checks #2 & #3](./notes/Q3.md)) | 1. **Offline multi-device convergence (`Q3` Spot Check #2):** Put the iPad in Airplane Mode, edit the same page of a shared notebook on the iPad and on a second device (e.g. desktop), reconnect the iPad, and verify both converge bit-identically with **0 lost strokes** and fresh page/cover thumbnails (`KNOWN_ISSUES.md:249`).<br>2. **`E4` real-Pencil contact gate (`Q3` Spot Check #3):** Hold Apple Pencil in contact on the iPad page while the second device pushes a stroke to that page; verify the iPad applies nothing for `~10 s` while the Pencil stays down, then pulls and renders the stroke within one sync interval after pen-up.<br>3. **Drive folder & `alt=media` CSP (`S1` `KNOWN_ISSUES.md:986`):** Inspect Google Drive to verify `NotEnoughNotes/README.txt` (includes `"Made by Kav1n"`), `NotEnoughNotes/Exports/`, and `NotEnoughNotes/sync/v1/{devices,log,snap,versions,blobs}`, and confirm downloading an image/PDF blob from Drive (`alt=media`) stays on `www.googleapis.com` with zero CSP violations. | | | |
| **`S7-3`** | **Version History (`Restore as copy`) & `.nenbackup` Round-Trip on iPadOS** (`SYNC-4`, `SYNC-5`, `B11v/H1` `KNOWN_ISSUES.md:503`) | 1. Open **Version history** from the Sync popover or Settings: verify the notebook selector's native iPadOS `<select>` picker opens cleanly under `appearance: none` (`KNOWN_ISSUES.md:503`), select a snapshot, tap **Restore as copy**, and confirm an independent `"Restored …"` notebook appears.<br>2. Tap **Export backup** (`.nenbackup`): verify the async ZIP build completes and `saveFile` (`<a download>`) saves the `.nenbackup` archive to iPadOS **Files** in both Safari and the Home Screen app (`KNOWN_ISSUES.md:503`).<br>3. Open **Library → `+ New` → Import .nen** (and **Settings → Sync & storage → Import backup**): verify iPadOS's file picker (`accept=".nen,.nenbackup"`) does **not** grey out `.nen` or `.nenbackup` files in Files, preserves the tap user gesture, and imports the archive cleanly (also note memory stability on a large multi-PDF library near the `512 MiB` cap, `KNOWN_ISSUES.md:503`). | | | |
| **`S7-4`** | **Deployed Origin HTTP Headers Check (`curl -sSI`)** (`S1/H1` `KNOWN_ISSUES.md:986`, [docs/notes/S1.md §H1 owner checks #1](./notes/S1.md)) | Run the `curl -sSI` commands in [docs/DEPLOY.md §3.2](./DEPLOY.md) against the live HTTPS origin (`/`, `/index.html`, `/sw.js`, `/manifest.webmanifest`, `/assets/<js>`). Confirm all 5 security headers (`Content-Security-Policy` with `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`) and exact `Cache-Control` headers match `dist/_headers` byte-for-byte with no duplicate CSP header. | | | |

---

## Session 8 — Real-iPad Accessibility & VoiceOver (Referencing `Q2`)

**Owners / Specs:** `PRD.md` §7.3 & §10 Accessibility Gate, `Q2`, `U1`, `B3e`, `B12`, `B13`, `B14p`
**Linked Protocol (Do Not Duplicate Steps):** Execute the **Pre-flight Setup** and **Test Procedure (`VO-1`..`VO-4`,
`PV-1`..`PV-2`, `KB-1`..`KB-2`, `SC-1`, `DT-1`..`DT-4`)** in
[docs/notes/Q2.md §Real-iPad Accessibility & VoiceOver Protocol](./notes/Q2.md) `(Q2 merge: confirm)` and fill in the
[Copy-Ready Results Table in `docs/notes/Q2.md`](./notes/Q2.md) `(Q2 merge: confirm)`.

In addition to recording the 13 rows (`VO-1`..`DT-4`) from `docs/notes/Q2.md` `(Q2 merge: confirm)`, verify and record
these two train-11 `(H1)` accessibility checks during the Session 8 VoiceOver run:

| Step ID | Requirement & `KNOWN_ISSUES.md` Reference | Action & Pass Criterion | Safari Tab | Home Screen App | Pass / Fail & Notes |
|---|---|---|---|---|---|
| **`S8-1`** | **Full `Q2` VoiceOver, Pencil + VoiceOver (`data-pen-active`), Full Keyboard Access, Switch Control & Display Matrix (`VO-1`..`DT-4`)** (`Q2`, `U1/Q2/H1` `KNOWN_ISSUES.md:117`, `B14p` `KNOWN_ISSUES.md:220`, `U2` `KNOWN_ISSUES.md:334`, `B3x` `KNOWN_ISSUES.md:534`, `B13` `KNOWN_ISSUES.md:586`) | Run all 13 checks (`VO-1`, `VO-2`, `VO-3`, `VO-4`, `PV-1`, `PV-2`, `KB-1`, `KB-2`, `SC-1`, `DT-1`, `DT-2`, `DT-3`, `DT-4`) defined in [docs/notes/Q2.md §Real-iPad Accessibility & VoiceOver Protocol](./notes/Q2.md) `(Q2 merge: confirm)` and copy the filled 13-row table into `docs/notes/H1.md`. | | | |
| **`S8-2`** | **VoiceOver Contextual Tip Quiet Window (`TIP_QUIET_MS = 1.5 s`)** (`ONB-2`, `B13/H1` `KNOWN_ISSUES.md:892`, `T11c`) | With VoiceOver enabled at (a) the **default speech rate** and (b) a **slow speech rate (`~35%`)**, trigger a first-time contextual tip right after an announced action (e.g., tap the toolbar **Undo** button repeatedly or press `⌘Z` for the first time so `"Undid stroke"` is announced before `tipUndo` / `tipShortcuts`). Verify `TIP_QUIET_MS` (`1,500 ms` in `src/app/onboarding/tips.ts:39`) allows `"Undid stroke"` to finish speaking in full before the tip toast is announced (`KNOWN_ISSUES.md:892`). If clipped at slow speech rates, record the needed ms value in `docs/notes/H1.md`. | | | |
| **`S8-3`** | **VoiceOver & Switch Control on Elements Card Menu (`B3e`)** (`INK-10`, `B3e/H1` `KNOWN_ISSUES.md:871`, `T11a`) | With VoiceOver and with Switch Control enabled, open **Elements** (`B3e`), activate a card's `⋯` menu, and dismiss or choose `Rename…` / `Delete`. Verify whether VoiceOver / Switch Control dispatch synthetic pointer events before `click` (`KNOWN_ISSUES.md:871`), confirm the `1 s` click-suppression guard (`CLICK_SUPPRESS_AFTER_UP_MS`) never swallows legitimate VoiceOver/Switch Control activations, and verify focus never drops to `<body>`. | | | |

---

## Session 9 (Conditional — Stage B `B15` Only If Kavin Approves `B15`)

> [!NOTE]
> **Conditional Gate (`ADR-0001` §4, `H1.md`):** Session 9 is **skipped for Stage A PWA release** and runs **only if**
> Kavin explicitly approves building and sideloading the optional Stage B native Capacitor `.ipa` shell (`B15`) after
> Stage A sign-off.

| Step ID | Requirement & Spec Reference | Action & Pass Criterion | Native `.ipa` Result | Notes |
|---|---|---|---|---|
| **`S9-1`** | **Apple Pencil Double-Tap & Squeeze (`UIPencilInteraction`)** (`GEST-5`, `ADR-0006` §4, `B15`) | On Pencil 2 / Pro, double-tap the barrel and (on Pencil Pro) squeeze while hovering (`hoverPose`). Verify `PencilShellPlugin` forwards the events through `PlatformBridge` and executes the configured action (`System` / `Eraser toggle` / `Previous tool` / `Color palette` / `Radial palette` at `hoverPose` / `Off`). | | |
| **`S9-2`** | **Pencil Pro Barrel Haptics (`UICanvasFeedbackGenerator`)** (`GEST-5`, `ADR-0006` §4, `B15`) | With Apple Pencil Pro, trigger hold-to-snap shape recognition (`SHP-1`) and alignment guides. Verify `triggerCanvasHaptic('alignment' \| 'pathCompleted')` fires crisp physical barrel haptics. | | |
| **`S9-3`** | **System Edge Gesture Deferral** (`GEST-5`, `ADR-0001` §4, `B15`) | With `preferredScreenEdgesDeferringSystemGestures = .all` active in `NotEnoughNotesViewController`, swipe once across the bottom Home indicator and top edge while writing: confirm the first swipe shows a dimmed system grabber without interrupting ink, and only a second immediate swipe triggers the system switcher/Control Center. | | |
| **`S9-4`** | **Native Google OAuth (`ASWebAuthenticationSession` + PKCE + Keychain)** (`APP-2`, `ADR-0004` §13.2, `B15`) | Sign into Google Drive via the iOS OAuth client (`ASWebAuthenticationSession` + PKCE `S256`). Verify the `refresh_token` is stored in Keychain (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`), silent access-token refresh occurs invisibly with zero browser redirects, and the native app shares the exact same `NotEnoughNotes/` Drive folder (`drive.file`) with the installed Home Screen PWA. | | |
| **`S9-5`** | **Background Sync Flush (`beginBackgroundTask`) & App Lock (`APP-5`)** (`APP-2`, `APP-5`, `ADR-0001` §4, `B15`) | Draw strokes and immediately switch apps or lock the iPad: verify `beginBackgroundTask` (~30 s window) flushes pending Drive uploads in the background. If `APP-5` (`P2`) is enabled, verify the app-switcher snapshot blurs when backgrounded and `LocalAuthentication` prompts for Face ID / Passcode on resume. | | |

---

## Severity Triage & Release-Blocker Policy (`H1.md` §Findings and fix policy)

### 1. How Physical-iPad Findings Are Logged

Every failure, regression, or hardware calibration delta discovered during Sessions 1–8 is recorded in
`docs/notes/H1.md` (and proposed for `docs/KNOWN_ISSUES.md` under `Proposed KNOWN_ISSUES changes` per `R7`) with:

1. **Tag & ID:** `(H1)` + checklist step ID (`S1-1`..`S8-3`) and owning module (`B1a`..`B14`, `U1`, `U2`, `Q1`, `Q2`,
   `S1`).
2. **Severity:** `blocker` | `major` | `minor` | `nit`.
3. **Environment:** iPad model, screen refresh rate (`60 Hz` / `120 Hz`), iPadOS version, Apple Pencil model, and
   `Safari tab` vs `Home Screen standalone`.
4. **Reproduction & Evidence:** Exact steps, HUD reading, and `.nentrace.json` trace filename or screenshot/video frame
   count.

### 2. Severity Definitions & What Blocks Production Release

| Severity | Definition & Examples | Release Policy |
|---|---|---|
| **`blocker`** | • Any stroke, text, image, PDF, or audio **data loss** (on reload, swipe-kill, compaction, or Drive sync).<br>• **Jetsam tab crash / reload** during the 500-page PDF scroll + HWR soak (`S5-5`).<br>• Broken **Home Screen PWA installation** or broken **Airplane Mode offline cold boot / reload** (`S1-1`, `S1-3`).<br>• **Google OAuth or Drive sync failure** inside the installed standalone WebClip (`SP1b`, `S7-1`, `S7-2`).<br>• iPadOS **Scribble stealing strokes** near or across unfocused text boxes (`S4-1`).<br>• **Resting palm** causing stray ink marks, un-reverted pans, or accidental 2-finger Undos in `Scroll` mode (`S3-1`). | **Hard Release Blocker.** Must be fixed, covered by a regression test, and re-verified on the iPad before public release. |
| **`major`** | • **VoiceOver, Full Keyboard Access, or Switch Control blocker** (focus trap, missing accessible name, focus lost to `<body>` blocking navigation, or palm guard blocking VoiceOver double-tap `S8-1`..`S8-3`).<br>• **Corrupted or unreadable vector PDF export** in iPadOS Files / Apple Preview (`S5-6`).<br>• **Broken audio interruption recovery** or `> 1 s` loss on tab kill (`S6-2`).<br>• Perceived tip-to-ink latency `> 18 ms` or severe frame stutter (`< 45 fps`) on real iPad hardware (`S3-2`, `S3-6`). | **Release Blocker unless explicitly waived by Kavin.** Triggers a targeted fix and re-check before sign-off. |
| **`minor`** | • Non-blocking visual or ergonomic polish (e.g., label truncation at `320 pt`, minor threshold tuning for `TIP_QUIET_MS` or palm contact size within the `32–56 pt` slider range, non-critical toast overlap). | Logged in `docs/KNOWN_ISSUES.md` with `(H1)` and scheduled for the next polish pass; does not block Stage A release if Kavin approves. |
| **`nit`** | • Cosmetic 1–2 px alignment, documentation wording, or diagnostic HUD formatting. | Logged in `docs/notes/H1.md`; non-blocking. |

### 3. Pre-Release `algorithmVersion = 1` Ink Freeze Rule (`B1p.md`)

Per `docs/notes/B1p.md` and `docs/task-specs/H1.md`:
- **Before `H1` deploys to users:** If Session 3 (`S3-4`) shows that the Pencil tool (`tool 5`) paper-grain constants
  (`PENCIL_MIN_COVERAGE`, `PENCIL_GRAIN_CELL_PT`, `PENCIL_GRAIN_HOLE_PT`, etc.) or Study Tape (`tool 6`) constants need
  tuning for Retina iPad displays, they may still be adjusted under `INK_ALGORITHM_VERSION = 1` (with re-frozen golden
  fixtures in `src/test/ink/pencilGolden.ts`).
- **Once `H1` deploys to production:** `algorithmVersion = 1` is **permanently frozen** (`ADR-0002` §7, invariant `E1`).
  Any subsequent change to stroke outline or grain geometry requires bumping `INK_ALGORITHM_VERSION = 2` while keeping
  version 1 bit-identical for existing stored strokes.
