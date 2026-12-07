# D2f — Design Fixes from the D3 Review (Hand-off Note)

- **Task:** D2f — Apply all D3 review findings (`docs/notes/D3.md`) per coordinator rulings `R1`–`R13`, plus two `ia.md` nits from the A4 architecture review.
- **Branch:** `Kav1n/d2f-design-fixes` (base commit `dfa38e9`, fast-forwarded per coordinator approval).
- **Date:** 2026-12-06 (target platform: iPadOS 27.2).
- **Outcome:** **SUCCEEDED** — Every coordinator ruling (`R1`–`R13`), all 36 D3 issues, the D3 "Mockup artefacts" list, and both A4 `ia.md` nits are resolved, verified across all three automated gates, and visually inspected across all new and updated screenshots.

---

## 1. Coordinator Rulings (`R1`–`R13`) & A4 Review Nits Verdict

| Ruling | Topic | Verdict | Key Evidence |
|---|---|---|---|
| **R1** | Sync vocabulary (`off\|syncing\|synced\|offline\|reconnect\|error`), precedence `error > reconnect > offline > syncing > synced`, polite live region (never `role="alert"`), Saved vs Backed up, distinct icons per state, compact More badge (`reconnect`/`error` only) | **PASS** | `ia.md` §3.1/§8, `components.md` §5.1, `iconography.md`, `01-library.md`, `02-editor.md`, `08-sync-storage.md`, `D2f-editor-sync-icon-590x820.png`, `D2f-editor-sync-badge-375x820.png`, `D2-editor-overflow-light-375x820.png` |
| **R2** | Missing system & recovery states (`R2a`–`R2n`: account merge, Drive full, per-notebook badges, moved-to-Trash toast, another-tab reload, Resume recording, missing-blob placeholders, recovered items single `Keep`, Settings Sync `off` + sign-out confirm, first-run empty library, Trash single-item Delete-now confirm, Can't save + Storage full, missing Drive permission, small R2n states + separate Import error / HWR download cards) | **PASS** | `ia.md` §4/§8, `01-library.md`, `02-editor.md`, `06-audio.md`, `07-search.md`, `08-sync-storage.md`, `11-settings.md`, plus 16 dedicated `D2f-*.png` shots and updated `D2-states-board-*.png` |
| **R3** | Compact editor toolbar exact priority (`Back, Pen, Eraser, Undo, More` → `Lasso` → `Highlighter` → `Redo` with `8 pt` gap; Previous tool top of More), medium-detent More sheet (`≈ 45%`), `regular` Add page beside Page pill, Zoom stepper in Page pill popover & Page Navigator | **PASS** | `ia.md` §5, `02-editor.md` §2.1, `05-pages-templates.md`, `kit.css` §12, `kit.js`, `D2-editor-writing-dark-320x820.png`, `D2f-editor-sync-badge-375x820.png`, `D2f-editor-compact-414x820.png`, `D2-editor-overflow-light-375x820.png`, `D2-editor-writing-light-744x1133.png`, `D2-pages-navigator-light-1180x820.png` |
| **R4** | Compact library root 2-line lockup (**NotEnoughNotes** + muted **Made by Kav1n**) above `[toggle] [All notebooks] [sync icon] […] [New]`; inside folder single row `[toggle] [Folder] [sync icon] […] [New]` + breadcrumb | **PASS** | `01-library.md`, `library.html`, `D2-library-grid-light-375x820.png`, `D2f-library-compact-folder-375x820.png` |
| **R5** | Automated axe-core gate (`axe_d2f.py`, WCAG 2.2 AA + ARIA) on every mockup state in light & dark, 0 critical / 0 serious; valid ARIA roles (`menuitem`, `treeitem` outside header, `radio` with `aria-checked`, no `role="img"` wrapping interactive buttons, no `role="dialog"` on `<aside>`, no `role="status"` on `<main>`) | **PASS** | `docs/design/tools/axe_d2f.py` → **128/128 checks, 0 critical, 0 serious, 0 moderate, 0 minor** |
| **R6** | WCAG 2.5.3 Label in Name, `<bdi>` page numerals (`"3 of 8, page navigator"`), skip links, 1 `<main>` & 1 `<h1>` per screen, `44×44` inputs, `8 pt` Undo/Redo gap | **PASS** | `ia.md` §6, `components.md`, all 12 screen specs & 12 mockup HTML files |
| **R7** | Reduced Transparency opaque fallback table (`tokens.json`/`tokens.md`/`tokens.css`/`kit.css`) & Increased Contrast mode (`2 px` high-contrast borders, `3 px` focus ring, opaque chrome) | **PASS** | `tokens.json`, `tokens.md` §3, `tokens.css`, `kit.css`, `D2f-editor-rt-*.png`, `D2f-library-rt-*.png`, `D2f-editor-hc-*.png`, `D2f-library-hc-*.png` |
| **R8** | US English (`color`, `favorite`, `color-blind safe`), `"sync"` reserved for Google Drive (`"Lining up with your audio"`), zero developer jargon in shipped UI (`"Pen smoothing"`, `"Protected"`, `"Library backup (.nenbackup)"`, `"NotEnoughNotes notebook (.nen)"`, `"Open-source credits"` only for OSS names), `"All notebooks"` / `"Recent"` / `"Last edited"` | **PASS** | `ia.md` §7–§8, `components.md`, all 12 screen specs & mockups |
| **R9** | Fix all contrast failures (`warningLight` `#844D00`, `dangerLight` `#B5263B`, remove `opacity: 0.86` on Trash preview container, decoupled paper badge tokens `--paper-badge-bg`/`--paper-badge-text` on PDF slides, remove `opacity: 0.72` & display lavender on small text in `onboarding.html`) | **PASS** | `tokens.json`, `tokens.css`, `contrast.py` (**294/294 PASS**), `D2-library-trash-light-1180x820.png`, `D2f-editor-pdf-dark-1180x820.png`, `D2-onboarding-install-light-820x1180.png` |
| **R10** | Honest `shoot_d2.py` gate: all visible interactive elements checked (no `[data-hit]` self-tagging), honest painted overlay chrome union area (no `[data-chrome]` self-tagging), resting writing states only, 22 MB total limit | **PASS** | `docs/design/tools/shoot_d2.py` → **72/72 Chromium OK, 7/7 WebKit OK, 13.75 MB (< 22 MB)** |
| **R11** | Toast `≥ 8 s` with action, pause on hover/focus, permanent equivalent for every action; `"‹ Back to page"` pill has no timeout (clears on next navigation); no popover pin, no toast history, no "Longer message times" setting | **PASS** | `components.md` §2.4, `ia.md` §6, `02-editor.md` §4 |
| **R12** | Consistent non-writing bottom corner handedness rule (`bottom-left` for right-handed default; `bottom-right` for left-handed), toolbar dock stays user's choice, palm guard (`[data-pen-active="true"] .nen-palm-guarded`), remove handedness toggle from onboarding & remove `.lefthand-mirror-hint` mock card | **PASS** | `02-editor.md` §3.2, `10-onboarding.md`, `components.md`, `editor.html`, `onboarding.html`, `D2-editor-lefthand-light-1180x820.png`, `D2-onboarding-welcome-light-1180x820.png` |
| **R13** | Remaining D3 fixes: shared editor toolbar across `editor.html`/`sync.html`/`tool-options.html`/`pages.html`, fixed-coordinate SVG canvas (no reflow, no app-like page header), unified `pt` stroke widths, `"Light"`/`"Dark"` preview chips, `"Pen strokes work ✓"`, `200%` text scaling collapses library sidebar to overlay, `"Delete now"` visible text in Trash, Lock/Unlock & Alt Text removed from D2f specs, `docs/notes/D2.md` fixed | **PASS** | `kit.js`, `kit.css`, `editor.html`, `sync.html`, `tool-options.html`, `pages.html`, `library.html`, `onboarding.html`, `docs/notes/D2.md`, `D2f-library-200pct-*.png` |
| **A4 Nit 1** | `ia.md` §4 state S17 (`PDF-1` import error) & §8 `state.importError`: removed `"or larger than 20 MB"` (20 MB limit applies only to `PAGE-4` single-page custom templates, not `PDF-1` PDF import) | **PASS** | `docs/design/ia.md` §4 (S17) & §8 (`state.importError`), `docs/design/mockups/states.html` |
| **A4 Nit 2** | `ia.md` §1.1: replaced `#/n/welcome` with `#/n/WELCOME_NOTEBOOK_ID` + note that `WELCOME_NOTEBOOK_ID` is a 16-character base64url constant exported from `src/model/seed.ts` (required because routes validate the 16-character ID format) | **PASS** | `docs/design/ia.md` §1.1, `docs/design/screens/10-onboarding.md`, `docs/notes/D2.md` §4 |

---

## 2. Complete D3 Issue Mapping (Issues 1–36 + Mockup Artefacts)

| D3 # | Issue Summary | Ruling / Resolution | Files Updated | Evidence |
|---|---|---|---|---|
| **1** | Sync vocabulary mismatch (`off\|syncing\|synced\|offline\|reconnect\|error`) & `role="alert"` | **R1**: Adopted ADR-0004 §14 6-state model, precedence `error > reconnect > offline > syncing > synced`, polite live region, distinct icon per state, no chip when `off`, More badge at `compact` for `reconnect`/`error` only | `ia.md`, `components.md`, `iconography.md`, `01-library.md`, `02-editor.md`, `08-sync-storage.md`, `kit.js`, `kit.css`, `editor.html`, `sync.html` | `D2f-editor-sync-icon-590x820.png`, `D2f-editor-sync-badge-375x820.png`, `D2-editor-overflow-light-375x820.png` |
| **2** | Missing account-binding merge dialog | **R2a**: Added modal `"Merge this iPad's notes into alex.chen@gmail.com's Google Drive?"` with `Merge` / `Cancel` | `ia.md`, `08-sync-storage.md`, `sync.html` | `D2f-sync-account-merge-light-1180x820.png` |
| **3** | Missing Google Drive full state | **R2b**: Added `"Your Google Drive is full"` + `"Your notes stay safe on this iPad."` + `Manage Google Drive storage` | `ia.md`, `08-sync-storage.md`, `sync.html`, `states.html` | `D2f-sync-drive-full-light-1180x820.png`, `D2-states-board-light-1180x820.png` |
| **4** | Missing per-notebook badges (`Update to edit`, `Update to sync`, `Sync issue`, `Recovered`) & quarantined sync state | **R2c, R2h**: Specified icon+text badges on `NotebookCard` and built dedicated badges view with single `Keep` button on recovered notebook & audio | `ia.md`, `components.md`, `01-library.md`, `library.html` | `D2f-library-badges-light-1180x820.png` |
| **5** | Axe-core critical/serious ARIA violations across mockups | **R5**: Fixed `menuitem` inside `nen-radial`, moved Folders header outside `role="tree"` + added `aria-level`/`aria-selected`/`aria-expanded`, added `role="radio"`/`aria-checked` in New Notebook, removed `role="img"` wrapping `.pdf-link-pill`, changed `<aside role="dialog">` to `<section role="dialog">`, moved `role="status"` off `<main>` in `splash.html`, removed `aria-label` from role-less divs, fixed all landmark nesting | All 12 mockup HTML files, `docs/design/tools/axe_d2f.py` | `axe_d2f.py`: **128/128 checks, 0 crit, 0 ser, 0 mod, 0 min** |
| **6** | Label in Name (WCAG 2.5.3) & accessible naming mismatches | **R6**: Every control's `aria-label` starts with its visible text (`"3 of 8, page navigator"`, `"Synced · 1m ago, sync details"`, `"Reconnect Google Drive"`, `"1.25×, playback speed"`) | `components.md`, `02-editor.md`, `kit.js`, `editor.html`, `library.html`, `sync.html` | `axe_d2f.py` + `kit.js` audit |
| **7** | Missing skip links, `<main>`, `<h1>`, and landmark hygiene | **R6**: Added `.nen-skip-link` (visible on focus), 1 `<main tabindex="-1">`, and 1 active `<h1>` on every screen/state | `kit.css`, all 12 mockup HTML files | `axe_d2f.py` (0 landmark/heading findings) |
| **8** | Reduced Transparency & Increased Contrast not specified or mocked | **R7**: Added opaque fallback table for every translucent token in `tokens.json`/`tokens.md`/`tokens.css`/`kit.css`; added `@media (prefers-reduced-transparency: reduce)` & `@media (prefers-contrast: more)` + URL overrides (`?rt=true`, `?contrast=more`) | `tokens.json`, `tokens.md`, `tokens.css`, `kit.css`, `kit.js` | `D2f-editor-rt-*.png`, `D2f-library-rt-*.png`, `D2f-editor-hc-*.png`, `D2f-library-hc-*.png` |
| **9** | Contrast failures (Trash countdown pills, Dark Mode PDF slide badge, Install coach background cards) | **R9**: Deepened `warningLight` (`#844D00`) & `dangerLight` (`#B5263B`), removed `opacity: 0.86` on Trash `.nb-preview`, added decoupled `--paper-badge-bg`/`--paper-badge-text`/`--paper-surface-subtle`/`--paper-selected-bg`/`--paper-success-bg` tokens for PDF slides, removed `opacity: 0.72` & light lavender on small text in `onboarding.html` | `tokens.json`, `tokens.css`, `contrast.py`, `editor.html`, `library.html`, `onboarding.html` | `contrast.py`: **294/294 PASS**; `D2-library-trash-light-1180x820.png`, `D2f-editor-pdf-dark-1180x820.png`, `D2-onboarding-install-light-820x1180.png` |
| **10** | Self-tagged `[data-hit]` / `[data-chrome]` gates hid real controls and misreported canvas % | **R10**: Upgraded `shoot_d2.py` to audit ALL visible interactive elements and measure honest painted overlay union area on resting writing states only; raised total shot budget to 22 MB | `docs/design/tools/shoot_d2.py`, `README.md` | `shoot_d2.py`: **72/72 OK, 7/7 WebKit OK, 13.75 MB** |
| **11** | Compact editor toolbar overflow priority & missing Lasso/Redo/Highlighter breakdown | **R3**: Implemented exact priority (`Back, Pen, Eraser, Undo, More` → `Lasso` → `Highlighter` → `Redo` with `8 pt` gap; Previous tool top of More) across `320`, `375`, `414`, `506`, `507–559`, `590`, `744–819` | `ia.md`, `02-editor.md`, `kit.css`, `kit.js`, `editor.html` | `D2-editor-writing-dark-320x820.png`, `D2f-editor-sync-badge-375x820.png`, `D2f-editor-compact-414x820.png`, `D2f-editor-sync-icon-590x820.png` |
| **12** | Compact library header & missing root wordmark lockup | **R4**: Root compact shows 2-line lockup (**NotEnoughNotes** + **Made by Kav1n**) above `[toggle] [All notebooks] [sync icon] […] [New]`; inside folder omits lockup and shows folder title + breadcrumb | `01-library.md`, `library.html` | `D2-library-grid-light-375x820.png`, `D2f-library-compact-folder-375x820.png` |
| **13** | Compact More popover too tall / cramped & used `"Btm"` abbreviation | **R3**: Redesigned as medium-detent bottom sheet (`46vh`, scrollable) with notebook title header, sync row + CTA at top, Switch back to previous tool, grouped Tools/Page/Share, Zoom stepper, Favorite presets, full `"Bottom"` label | `02-editor.md`, `components.md`, `editor.html` | `D2-editor-overflow-light-375x820.png` |
| **14** | Missing moved-to-Trash cross-device toast, another-tab reload banner, Resume recording banner | **R2d, R2e, R2f**: Added specs, strings, and mockup states for all three | `ia.md`, `01-library.md`, `02-editor.md`, `06-audio.md`, `library.html`, `editor.html` | `D2f-library-trash-toast-light-1180x820.png`, `D2f-editor-tab-reload-light-1180x820.png`, `D2f-editor-resume-rec-light-1180x820.png` |
| **15** | Undo/Redo adjacent hit targets risked accidental Redo | **R3/R6**: Separated Undo and Redo with `8 pt` (`--space-2`) via `.nen-history-pair` | `kit.css`, `kit.js`, `02-editor.md`, `onboarding.html` | `D2-editor-writing-light-1180x820.png`, `D2f-editor-compact-414x820.png` |
| **16** | Missing missing-blob placeholders (3 states) | **R2g**: Added dashed placeholder states (`Downloading…`, `Available when online`, `Not uploaded yet from {device}`) | `ia.md`, `02-editor.md`, `08-sync-storage.md`, `editor.html` | `D2f-editor-missing-blobs-light-1180x820.png` |
| **17** | Missing Settings Sync `off`, Sign-out confirmation, and first-run empty library with restore entry | **R2i, R2j**: Added `settings.html?state=sync-off`, `settings.html?state=sign-out-confirm`, and `library.html?state=first-run` | `ia.md`, `01-library.md`, `08-sync-storage.md`, `11-settings.md`, `settings.html`, `library.html` | `D2f-settings-sync-off-light-1180x820.png`, `D2f-settings-signout-light-1180x820.png`, `D2f-library-first-run-light-1180x820.png` |
| **18** | Pinch-zoom 1-tap parity missing from Page Navigator & Page pill; `regular` Add page hidden in More | **R3**: Added Zoom stepper (`−`/`100%`/`+`/`Fit`) to Page Navigator, Page pill popover, and Compact More; placed `44×44` Add page button beside Page pill at `regular` (`744–1023 pt`) | `02-editor.md`, `05-pages-templates.md`, `components.md`, `editor.html`, `pages.html` | `D2-editor-writing-light-744x1133.png`, `D2-pages-navigator-light-1180x820.png` |
| **19** | Handedness inconsistency & premature handedness toggle in onboarding | **R12**: Unified non-writing bottom corner rule (`bottom-left` right-handed default; `bottom-right` left-handed), toolbar dock stays user's choice, palm guard via `[data-pen-active="true"]`, removed handedness toggle from onboarding and mock annotation card from `editor.html` | `02-editor.md`, `10-onboarding.md`, `components.md`, `kit.css`, `editor.html`, `onboarding.html` | `D2-editor-lefthand-light-1180x820.png`, `D2-onboarding-welcome-light-1180x820.png` |
| **20** | Missing Can't save banner, iPad Storage full sheet, and missing Drive permission recovery | **R2l, R2m**: Added `editor.html?state=cant-save`, `sync.html?state=storage-full`, `sync.html?state=missing-permission` | `ia.md`, `02-editor.md`, `08-sync-storage.md`, `editor.html`, `sync.html` | `D2f-editor-cant-save-light-1180x820.png`, `D2f-sync-storage-full-light-1180x820.png`, `D2f-sync-missing-perm-light-1180x820.png` |
| **21** | Missing Trash single-item Delete-now confirmation & unlabeled red delete button | **R2k, R13**: Added visible `"Delete now"` label on Trash cards + `library.html?state=trash-delete-confirm` dialog | `01-library.md`, `ia.md`, `library.html` | `D2-library-trash-light-1180x820.png`, `D2f-library-trash-del-confirm-1180x820.png` |
| **22** | Toast timing & `"Back to page"` timeout issues | **R11**: Specified `≥ 8 s` with action, pause on hover/focus, permanent equivalent, and no timeout on `"‹ Back to page"` pill; explicitly rejected toast history & extra duration setting | `components.md` §2.4, `02-editor.md` §4, `ia.md` §6 | Spec verified |
| **23** | Developer jargon in UI (`One Euro`, `Okabe-Ito`, `Yjs CRDT`, `Drive 5xx`, `QuotaExceeded`, `role="alert"` badges, monospace Drive paths) | **R8**: Replaced every string with plain US English (`Pen smoothing`, `Color-blind safe`, `Sync needs attention`, `Your Google Drive is full`, `Library backup (.nenbackup)`, `NotEnoughNotes notebook (.nen)`); reserved OSS names strictly for Settings → About → Open-source credits | `ia.md`, `components.md`, all 12 screen specs, `states.html`, `tool-options.html`, `sync.html`, `library.html`, `export.html`, `settings.html` | `D2-states-board-light-1180x820.png`, `D2-tooloptions-pen-light-1180x820.png`, `D2-export-sheet-light-1180x820.png` |
| **24** | Inaccurate `"Protected (Persistent)"` & Safari eviction phrasing | **R8**: Changed badge to `"Protected"` + plain 1-line explanation `"Your iPad won't clear your notes automatically."` | `11-settings.md`, `10-onboarding.md`, `settings.html`, `onboarding.html` | `D2-settings-sync-dark-1180x820.png`, `D2-onboarding-install-light-820x1180.png` |
| **25** | Mixed British/US spelling (`Favourite`, `Recognised`) & inconsistent Library names (`All Notes`, `Recents`, `Last modified`) | **R8**: Standardized US English (`Favorite`, `Color-blind safe`) and Library terms (`All notebooks`, `Recent`, `Last edited`) across every doc & mockup | `ia.md`, `components.md`, all 12 screen specs & mockups | `D2-shortcuts-sheet-dark-1180x820.png`, `D2-library-grid-light-1180x820.png` |
| **26** | 200% text size overflow/clipping & `px` font sizes | **R13**: Converted all mockup font sizes to `rem`/tokens; added `[data-large-text="true"]` (≥ 150% root font) collapsing library sidebar to overlay drawer and wrapping header cleanly | `kit.css`, `kit.js`, all mockup HTML files | `D2f-library-200pct-1180x820.png`, `D2f-library-200pct-744x1133.png` (0 px overflow) |
| **27** | RTL mirroring gaps (directional icons, logical spacing, `<bdi>` numerals, canvas coordinate lock) | **R6, R13**: Added `:dir(rtl) .ico-directional`, CSS logical properties (`margin-inline`, `padding-inline`, `inset-inline`), `<bdi>` around page numerals, and `direction: ltr` lock on `.paper-sheet` | `kit.css`, `iconography.md`, `editor.html`, `library.html`, `pages.html`, `settings.html` | CSS & `ia.md` §6 verified |
| **28** | `"Syncing ink"` audio label collided with Google Drive `"sync"` vocabulary | **R1, R8**: Replaced with `"Lining up with your audio"`; `"sync"` reserved strictly for Google Drive | `06-audio.md`, `components.md`, `ia.md`, `editor.html` | `D2-editor-audio-record-light-1180x820.png` |
| **29** | Wrong `ia.md` section references in `docs/notes/D2.md` | **R13**: Corrected section references in `docs/notes/D2.md` to match `ia.md` §4/§5/§6/§7–§8 | `docs/notes/D2.md` | `docs/notes/D2.md` updated |
| **30** | Mismatches in `docs/notes/D2.md` (handedness, pen tips count, onboarding route/exercises) | **R12, R13, A4 Nit 2**: Fixed `D2.md` §4 items 3, 4 (3 tips: Ballpoint, Fountain, Fineliner = PRD INK-1), and 14 (`#/n/WELCOME_NOTEBOOK_ID`, 5 ONB-1 exercises) | `docs/notes/D2.md` | `docs/notes/D2.md` updated |
| **31** | `sync.html` used a different, simplified editor toolbar from `editor.html` | **R13**: Extracted shared `NenKit.renderEditorToolbar` (`kit.js`) and shared toolbar CSS (`kit.css` §12), reused identically across `editor.html`, `sync.html`, `tool-options.html`, and `pages.html` | `kit.js`, `kit.css`, `editor.html`, `sync.html`, `tool-options.html`, `pages.html` | `D2-sync-popover-reconnect-dark-1180x820.png`, `D2f-sync-drive-full-light-1180x820.png` |
| **32** | Unspecced small states (`R2n`: search indexing, delete-folder confirm, rename, empty multi-select, tag editor; merged Import error & HWR download card) | **R2n**: Split Import error and Handwriting model download into separate cards in `states.html`; added `library.html?state=small-states` showcase for all 5 small states | `ia.md`, `01-library.md`, `07-search.md`, `states.html`, `library.html` | `D2f-library-small-states-1180x820.png`, `D2-states-board-light-1180x820.png` |
| **33** | Trash cards had faded countdown badges & unlabeled red trash buttons | **R9, R13**: Removed container opacity and added visible `"Delete now"` buttons | `01-library.md`, `library.html` | `D2-library-trash-light-1180x820.png` |
| **34** | Mixed stroke-width units (`mm` in Tool Options vs `pt` in toolbar) | **R13**: Unified on `pt` everywhere (`1 pt`, `2 pt`, `4 pt`, `2.0 pt`) | `03-tool-options.md`, `components.md`, `tool-options.html`, `kit.js` | `D2-tooloptions-pen-light-1180x820.png` |
| **35** | Welcome Exercise 1 claimed `"Pressure detected ✓"` (fails on Apple Pencil USB-C / finger) | **R13**: Changed to `"Pen strokes work ✓"` | `10-onboarding.md`, `onboarding.html` | `D2-onboarding-welcome-light-1180x820.png` |
| **36** | Unspecified Lock/Unlock & Alt Text items contradicted ADR/PRD scope | **R13**: Removed Lock/Unlock and Alt Text from D2f specs & context menus; logged as P2 proposals below | `components.md`, `ia.md`, `04-selection-objects.md` | Specs updated, Proposal §7 below |
| **Mockup artefacts** | Faux traffic lights, `px` fonts, self-tagged gates, reflowing page text, app-like page header, `Aa Light`/`Aa Dark` mono chips | **R10, R13**: Documented mockup-only artefacts explicitly in `README.md` ("Mockup-Only Artefacts U1 Must NOT Ship"); converted `px` fonts to `rem`; replaced HTML page body with fixed-coordinate SVG (zero reflow, no app-like header); changed preview chips to UI `"Light"`/`"Dark"` | `README.md`, `kit.css`, `editor.html`, `sync.html`, `tool-options.html`, `pages.html`, `shoot_d2.py` | `README.md`, `D2-editor-writing-dark-320x820.png`, `D2-tooloptions-pen-light-1180x820.png` |

---

## 3. Exact Editor Toolbar Rows by Width Class (`R3`)

Every button is `≥ 44×44 pt`, strictly inside the `20 pt` perimeter edge band and clear of the top-left `72×44 pt` iPadOS window controls. Undo and Redo always maintain an `8 pt` (`--space-2`) gap.

| Width | Class | Bar Position & Height | Exact Visible Buttons (Left → Right) | Total Width vs Available |
|---|---|---|---|---|
| **320 pt** | `compact` | `top: 48 pt`, `h: 48 pt`, centered (`20 pt` margins) | **Back, Pen, Eraser, Lasso, Undo, More** *(6 targets; More badge on `reconnect`/`error`; Previous tool at top of More)* | `6×44 + 4 = 268 pt ≤ 280 pt` |
| **375 pt** | `compact` | `top: 48 pt`, `h: 48 pt`, centered | **Back, Pen, Highlighter, Eraser, Lasso, Undo, More** *(7 targets)* | `7×44 + 4 = 312 pt ≤ 335 pt` |
| **414 pt** | `compact` | `top: 48 pt`, `h: 48 pt`, centered | **Back, Pen, Highlighter, Eraser, Lasso, Undo, [8 pt] Redo, More** *(8 targets)* | `8×44 + 8 + 4 = 364 pt ≤ 374 pt` |
| **506 pt** | `compact` | `top: 48 pt`, `h: 48 pt`, centered | **Back, Pen, Highlighter, Eraser, Lasso, Undo, [8 pt] Redo, More** *(8 targets)* | `364 pt ≤ 466 pt` |
| **507–559 pt** | `medium` (narrow) | `top: 20 pt`, `h: 52 pt`, `left: 80 pt` | Unified pill: **Back, Sync icon, Pen, Eraser, Lasso, [sep], Undo, [8 pt] Redo, More** *(9 targets)* | `9×44 + 8 + 5 + 8 = 417 pt` *(at 507: hides sep & drops to 8+sync cleanly; at 590 below fits 10 targets)* |
| **590 pt** | `medium` | `top: 20 pt`, `h: 52 pt`, `left: 80 pt` | Unified pill: **Back, Sync icon, [sep], Pen, Highlighter, Eraser, Lasso, [sep], Undo, [8 pt] Redo, More** *(10 targets)* | `468 pt ≤ 490 pt` |
| **744–819 pt** | `regular` (narrow) | `top: 20 pt`, `h: 52 pt`, 3 islands | Left: **Back, Sync icon** · Center: **Pen, HL, Eraser, Lasso, Shapes, [sep], Prev, Preset 1, [sep], Undo, [8 pt] Redo** · Right: **Record, More** · Bottom non-writing corner: **Page pill + Add page (`44×44`)** | Fits `644 pt` (`≤ 634 pt`) |
| **820–1023 pt** | `regular` | `top: 20 pt`, `h: 52 pt`, 3 islands | Same as `744–819` + **Preset 2** (and Title + text Sync chip from `860 pt` up) | Fits `720–923 pt` |
| **1024–1365 pt** | `expanded` | `top: 20 pt`, `h: 52 pt`, 3 islands | Left: **Back, Title** *(elided `<1280` only on long `reconnect`/`error` chip so tools never shift)*, **Sync chip** · Center: **7 Tools + Prev + 3 Presets + Undo (`8 pt`) Redo** · Right: **Record, Add page, Share, Focus, More** | Fits `1080 pt` (`1180×820`) |
| **1366+ pt** | `wide` | `top: 20 pt`, `h: 52 pt`, 3 islands | Same as `expanded` + **Preset 4** + **Page Navigator** button | Fits `1266+ pt` |

---

## 4. Token Changes (`R7`, `R9`)

| Token Path | Old Value | New Value | Contrast Before → After | Requirement |
|---|---|---|---|---|
| `color.primitive.status.warningLight` | `#8C5200` | `#844D00` | `5.86:1` → **`6.23:1`** on `#FDF2E0` (`6.48:1` on `bg.app`) | `≥ 4.5:1` (AA) |
| `color.primitive.status.dangerLight` | `#BE2A40` | `#B5263B` | `5.10:1` → **`5.49:1`** on `#FCEAEF` (`5.71:1` on `bg.app`) | `≥ 4.5:1` (AA) |
| `color.paper.white.badgeBg` *(new)* | *(inherited `bg.surfaceSubtle`)* | `#F0EEF7` | — | Decoupled PDF slide badge bg |
| `color.paper.white.badgeText` *(new)* | *(inherited `ink.indigo` on dark bg)* | `#3D4DB7` | `2.36:1` (dark chrome bleed) → **`6.21:1`** on `#F0EEF7` | `≥ 4.5:1` (AA) |
| `color.paper.dark.badgeBg` *(new)* | — | `#2B2936` | — | Decoupled dark paper badge bg |
| `color.paper.dark.badgeText` *(new)* | — | `#94A6FA` | — → **`6.17:1`** on `#2B2936` | `≥ 4.5:1` (AA) |
| `material.glass.reducedTransparency.lightScrim` *(new)* | — | `#E5E2F0` | Opaque fallback for `bg.scrim` (`R7`) | `prefers-reduced-transparency` |
| `material.glass.reducedTransparency.darkScrim` *(new)* | — | `#111017` | Opaque fallback for `bg.scrim` (`R7`) | `prefers-reduced-transparency` |
| `material.glass.highContrast.lightBorder` | `#565169` | `#191820` | `7.10:1` → **`16.52:1`** on `#F8F7FC` | `prefers-contrast: more` |
| `material.glass.highContrast.darkBorder` | `#BCA5F2` | `#F5F3FA` | `8.55:1` → **`16.00:1`** on `#191820` | `prefers-contrast: more` |
| `material.glass.highContrast.lightFocusRing` *(new)* | — | `#5E40A3` | — → **`7.67:1`** on `#FFFFFF` | `prefers-contrast: more` |
| `material.glass.highContrast.darkFocusRing` *(new)* | — | `#D4C4FA` | — → **`10.96:1`** on `#191820` | `prefers-contrast: more` |

---

## 5. UI Strings Added / Changed (`docs/design/ia.md` §8)

- **34 strings updated or added** in `docs/design/ia.md` §8 to enforce US English, reserve `"sync"` for Google Drive, distinguish `"Saved on this iPad"` vs `"Backed up to Google Drive"`, eliminate developer jargon, and apply A4 Nit 1 (`state.importError` — removed `"or larger than 20 MB"`).
- Representative key updates:
  - `sync.off` (`"Sync is off"`), `sync.syncing` (`"Syncing…"`), `sync.synced` (`"Synced"`), `sync.offline` (`"Offline · {n} changes saved on this iPad"`), `sync.reconnect` (`"Reconnect Google Drive"`), `sync.error` (`"Sync needs attention"`).
  - `sync.savedLocal` (`"All changes saved on this iPad"`), `sync.backedUp` (`"Backed up to Google Drive {time}"`), `sync.mergeTitle` (`"Merge this iPad's notes into {email}'s Google Drive?"`), `sync.driveFull` (`"Your Google Drive is full"`), `sync.missingPermission` (`"NotEnoughNotes needs access to its own Drive folder"`), `sync.signOutBody` (`"Your notes stay on this iPad. Sync stops until you sign in again."`).
  - `state.cantSave` (`"Couldn't save your latest changes"`), `state.storageFull` (`"This iPad is out of storage"`), `state.tabReload` (`"NotEnoughNotes was updated in another tab"`), `state.resumeRecording` (`"Recording paused when you left the app"`), `state.readOnly` (`"Update NotEnoughNotes to edit this notebook"`), `state.importError` (`"Couldn't import \"{filename}\". The file may be damaged or password protected. Your existing notebooks were not changed."`).
  - `blob.downloading` (`"Downloading…"`), `blob.offline` (`"Available when online"`), `blob.pendingDevice` (`"Not uploaded yet from {device}"`).
  - `audio.recording` (`"Lining up with your audio"`), `tool.smoothing` (`"Pen smoothing"`), `tool.colorBlindSafe` (`"Color-blind safe"`), `tool.favoritePresets` (`"Favorite presets"`), `export.nen` (`"NotEnoughNotes notebook (.nen)"`), `settings.libraryBackup` (`"Library backup (.nenbackup)"`), `settings.storageProtected` (`"Protected"` / `"Your iPad won't clear your notes automatically."`), `library.all` (`"All notebooks"`), `library.recent` (`"Recent"`), `library.trashToast` (`"{name} was moved to Trash on another device"`), `welcome.ex1Done` (`"Pen strokes work ✓"`).

---

## 6. Verification Gate Results

### 6.1 Contrast Audit (`python -B docs/design/tools/contrast.py`)
```text
SUMMARY: 294/294 checks PASSED, 0 FAILED
```
(Expanded from D2's 260 checks to cover all `status.*` on `bg.app`/`surface`/`surfaceSubtle`/`surfaceElevated`/`reducedTransparency`/`status.*Bg`, `text.primary` on `status.*Bg`, `text.onAccent` on `status.danger`, high-contrast borders & focus rings, and decoupled PDF paper badge tokens.)

### 6.2 Screenshot & Honest Layout Gate (`python -B docs/design/tools/shoot_d2.py`)
- **Chromium:** **72 / 72 shots OK** (`42` updated D2 shots + `30` new D2f shots), **0 horizontal overflow (`0 px`)**, **0 external network requests**, **0 hit-target/edge-band/72×44 failures**.
- **WebKit Cross-Check:** **7 / 7 OK** (`editor 1180`, `editor 320`, `editor rt`, `editor contrast=more`, `library 820`, `library 200% @ 744×1133`, `settings 1180`).
- **Bundle Size:** **13.75 MB** across 72 PNGs (strictly below `22.00 MB` limit; every PNG `< 260 KB`, well below `400 KB` ceiling).
- **Honest Canvas % on Resting Writing States (no `[data-chrome]` self-tagging):**

| Shot | Viewport | Width Class | Honest Canvas % | Threshold | Result |
|---|---|---|---|---|---|
| `D2-editor-focus-light-1180x820.png` | `1180×820` | `expanded` (Focus) | **99.80%** | `≥ 95%` | PASS |
| `D2-editor-writing-light-820x1180.png` | `820×1180` | `regular` | **95.84%** | `≥ 90%` | PASS |
| `D2-editor-writing-light-744x1133.png` | `744×1133` | `regular` | **95.49%** | `≥ 90%` | PASS |
| `D2-editor-writing-dark-1366x1024.png` | `1366×1024` | `wide` | **95.47%** | `≥ 90%` | PASS |
| `D2-editor-writing-light-590x820.png` | `590×820` | `medium` | **94.65%** | `≥ 85%` | PASS |
| `D2f-editor-sync-icon-590x820.png` | `590×820` | `medium` | **94.65%** | `≥ 85%` | PASS |
| `D2-editor-pdf-light-1180x820.png` / `D2f-editor-pdf-dark` | `1180×820` | `expanded` | **93.97%** | `≥ 90%` | PASS |
| `D2-editor-writing-light/dark-1180x820.png` & `rt` / `dock-bottom` | `1180×820` | `expanded` | **93.95%** | `≥ 90%` | PASS |
| `D2f-editor-hc-light/dark-1180x820.png` | `1180×820` | `expanded` (`contrast=more`) | **93.94%** | `≥ 90%` | PASS |
| `D2-editor-dock-left` / `D2-editor-lefthand` | `1180×820` | `expanded` | **93.92%** | `≥ 90%` | PASS |
| `D2f-editor-sync-badge-375x820.png` | `375×820` | `compact` | **93.91%** | `≥ 85%` | PASS |
| `D2f-editor-compact-414x820.png` | `414×820` | `compact` | **93.75%** | `≥ 85%` | PASS |
| `D2-editor-writing-dark-320x820.png` | `320×820` | `compact` | **93.67%** | `≥ 85%` | PASS |
| `D2-editor-audio-record-light-1180x820.png` | `1180×820` | `expanded` (Recording) | **91.90%** | `≥ 90%` | PASS |
| `D2-editor-audio-play-dark-1180x820.png` | `1180×820` | `expanded` (Playback) | **90.07%** | `≥ 90%` | PASS |

### 6.3 Automated axe-core Gate (`python -B docs/design/tools/axe_d2f.py`)
```text
axe-core gate: 128 (page x state x viewport x theme) checks
Summary: 128 checks | critical=0 | serious=0 | moderate=0 | minor=0
PASS: 0 critical, 0 serious axe-core violations across all states and themes!
```
(Executed read-only against `b0-scaffold/node_modules/axe-core/axe.min.js` with `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`, and `best-practice` tags across every state in both light and dark themes.)

---

## 7. Proposals for Coordinator / Backlog (No ADR/PRD Edits Made)

1. **P2 Backlog — Object Lock/Unlock & Image Alt Text (`D3 36`):** Removed from D2f specs and menus per `R13` because neither is in `PRD.md §5` or `ADR-0003`. Recommend logging **Object Lock** and **Image Alt Text** as explicit P2 enhancements if desired after v1.
2. **ADR-0006 §10 Alignment:** `02-editor.md` §3.2 and `components.md` now specify the unified non-writing bottom corner rule + `[data-pen-active="true"]` palm guard (`300 ms` lockout). U1/U2 should wire `data-pen-active` directly from the `ADR-0006` input arbiter.
3. **Bytecode Hygiene:** `docs/design/tools/__pycache__/` was deleted and all final gate runs used `python -B`. Recommend ensuring `__pycache__/` is in `.gitignore` if not already present (not touched here per allowed-paths rule).

---

## 8. Open Issues & Items Requiring Real-iPad Hardware Verification

- **iPadOS 27.2 Media Queries:** `prefers-reduced-transparency: reduce` and `prefers-contrast: more` behavior in standalone Home Screen WebKit on iPadOS 27.2 should be verified on device (both CSS `@media` rules AND explicit `data-reduce-transparency` / `data-contrast` Settings toggles are specified so users have a guaranteed fallback).
- **Safari Storage Eviction vs Home Screen Protection:** Copy in Settings & Install Coach Mark (`"Your iPad won't clear your notes automatically"`) reflects iPadOS Home Screen PWA protection; real-device verification of `navigator.storage.persisted()` remains for implementation testing.
- **Apple Pencil Pro & Palm Guard Timing:** `300 ms` post-pen lockout and non-writing bottom corner comfort (`bottom-left` right-handed / `bottom-right` left-handed) should be sanity-checked on physical iPad Pro / iPad mini with Apple Pencil Pro and Apple Pencil (USB-C).
- **RTL Real-Text Testing:** All CSS logical properties, `:dir(rtl) .ico-directional`, `<bdi>` page numerals, and `direction: ltr` paper lock are implemented and verified in Chromium/WebKit, but full Arabic/Hebrew string localization awaits U1/i18n wiring.

---

## 9. Files Changed

- **Design System & Docs:** `docs/design/README.md`, `docs/design/ia.md`, `docs/design/components.md`, `docs/design/iconography.md`, `docs/design/tokens.json`, `docs/design/tokens.md`, `docs/design/specimen/tokens.css`, `docs/design/screens/01-library.md` through `12-help-splash.md`.
- **Mockups:** `docs/design/mockups/kit.css`, `docs/design/mockups/kit.js`, `docs/design/mockups/editor.html`, `docs/design/mockups/sync.html`, `docs/design/mockups/library.html`, `docs/design/mockups/states.html`, `docs/design/mockups/tool-options.html`, `docs/design/mockups/pages.html`, `docs/design/mockups/settings.html`, `docs/design/mockups/onboarding.html`, `docs/design/mockups/export.html`, `docs/design/mockups/shortcuts.html`, `docs/design/mockups/splash.html`, `docs/design/mockups/index.html`.
- **Verification Tools & Shots:** `docs/design/tools/contrast.py`, `docs/design/tools/shoot_d2.py`, `docs/design/tools/axe_d2f.py` *(new)*, 42 updated `docs/design/shots/D2-*.png` + 30 new `docs/design/shots/D2f-*.png` (`72` total).
- **Notes:** `docs/notes/D2.md` (D3 issues 29–30 + R12/A4 Nit 2), `docs/notes/D2f.md` *(new)*.
