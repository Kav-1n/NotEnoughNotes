# D2f — Design Fixes from the D3 Review (Hand-off Note)

- **Task:** D2f (Round 1 + Round 2) — Apply all D3 review findings (`docs/notes/D3.md`) per coordinator rulings `R1`–`R13`, two `ia.md` nits from the A4 architecture review, and all Round 2 fixes from the D3 re-check (`F1`, `F2`, `m1`, `m2`, `m7`, `m8`, `n4`, `n5`, `n7`).
- **Branch:** `Kav1n/d2f-design-fixes` (base commit `dfa38e9`, Round 1 commit `f75028f`).
- **Date:** 2026-12-06 (target platform: iPadOS 27.2).
- **Outcome:** **SUCCEEDED** — Every coordinator ruling (`R1`–`R13`), all 36 D3 issues, the D3 "Mockup artefacts" list, both A4 `ia.md` nits, and every Round 2 finding (`F1`, `F2`, `m1`, `m2`, `m7`, `m8`, `n4`, `n5`, `n7`) are resolved, verified across all four automated gates, and visually inspected across all new and updated screenshots.

---

## 1. Coordinator Rulings (`R1`–`R13`) & A4 Review Nits Verdict

| Ruling | Topic | Verdict | Key Evidence |
|---|---|---|---|
| **R1** | Sync vocabulary (`off\|syncing\|synced\|offline\|reconnect\|error`), precedence `error > reconnect > offline > syncing > synced`, polite live region (never `role="alert"`), Saved vs Backed up, distinct icons per state, compact More badge (`reconnect`/`error` only) | **PASS** | `ia.md` §4.1/§8, `components.md` §5.1, `iconography.md`, `01-library.md`, `02-editor.md`, `08-sync-storage.md`, `D2f-editor-sync-icon-590x820.png`, `D2f-editor-sync-badge-375x820.png`, `D2-editor-overflow-light-375x820.png` |
| **R2** | Missing system & recovery states (`R2a`–`R2n`: account merge, Drive full, per-notebook badges, moved-to-Trash toast, another-tab reload, Resume recording, missing-blob placeholders, recovered items single `Keep`, Settings Sync `off` + sign-out confirm, first-run empty library, Trash single-item Delete-now confirm, Can't save + Storage full, missing Drive permission, small R2n states + separate Import error / HWR download / Recognition & search cards) | **PASS** | `ia.md` §4.2/§8, `01-library.md`, `02-editor.md`, `06-audio.md`, `07-search.md`, `08-sync-storage.md`, `11-settings.md`, 16 dedicated `D2f-*.png` shots, and 16-tile `D2-states-board-*.png` |
| **R3** | Editor toolbar continuous width rows (`toolbar-rows.json`), compact priority (`Back, Pen, Eraser, Undo, More` → `Lasso` → `Highlighter` → `Redo` with `8 pt` gap; Previous tool + hidden tools in More), medium-detent More sheet (`≈ 45%`), `744–1087 pt` Add page beside Page pill, Zoom stepper in Page pill popover & Page Navigator | **PASS** | `toolbar-rows.json`, `ia.md` §2, `02-editor.md` §2.1, `components.md` §1.1, `kit.css` §12, `kit.js`, `gate_d2f_layout.py` (**1,615/1,615 horizontal + 12/12 vertical OK**), `D2f-editor-writing-light-1024x768.png`, `D2f-editor-writing-light-1133x744.png` |
| **R4** | Compact library root 2-line lockup (**NotEnoughNotes** + muted **Made by Kav1n**) above `[toggle] [All notebooks] [sync icon] […] [New]`; inside folder single row `[toggle] [Folder] [sync icon] […] [New]` + breadcrumb | **PASS** | `01-library.md`, `library.html`, `D2-library-grid-light-375x820.png`, `D2f-library-compact-folder-375x820.png` |
| **R5** | Automated axe-core gate (`axe_d2f.py`, WCAG 2.2 AA + ARIA) on every mockup state in light & dark, 0 critical / 0 serious; valid ARIA roles (`menu`/`menuitem`, `tree`/`treeitem`, `radiogroup`/`radio`, no nested interactive, no invalid roles); `#editor-main` programmatic focus target (`tabindex="-1"`, canvas not a Tab stop) | **PASS** | `docs/design/tools/axe_d2f.py` → **136/136 checks, 0 critical, 0 serious, 0 moderate, 0 minor**; `02-editor.md` §5 (`m8`) |
| **R6** | WCAG 2.5.3 Label in Name (`"3 of 8, page navigator"`, `"Synced, sync details"`, `"Reconnect, Google Drive"`, `"Sync issue, sync needs attention, sync details"`), `<bdi>` page numerals, skip links, 1 `<main>` & 1 `<h1>` per shipped screen, `44×44` inputs, `8 pt` Undo/Redo gap | **PASS** | `ia.md` §5/§8, `components.md`, all 12 screen specs & 12 mockup HTML files |
| **R7** | Reduced Transparency opaque fallback table (`tokens.json`/`tokens.md`/`tokens.css`/`kit.css`) & Increased Contrast mode (`2 px` high-contrast borders, `3 px` focus ring, opaque chrome) | **PASS** | `tokens.json`, `tokens.md` §3, `tokens.css`, `kit.css`, `D2f-editor-rt-*.png`, `D2f-library-rt-*.png`, `D2f-editor-hc-*.png`, `D2f-library-hc-*.png` |
| **R8** | US English (`color`, `favorite`, `recognized`, `color-blind safe`), `"sync"` reserved for Google Drive (`"Lining up with your audio"`), zero developer jargon in shipped UI (no CRDT, no offline-first, no 5xx/429/QuotaExceeded/WYSIWYG; library names only in Settings → About → Open-source credits with plain descriptions) | **PASS** | `ia.md` §7–§8, `components.md`, all 12 screen specs & mockups (`m7`) |
| **R9** | Fix all contrast failures (`warningLight` `#844D00`, `dangerLight` `#B5263B`, Trash preview opacity removed, decoupled paper badge tokens `--paper-badge-bg`/`--paper-badge-text` on PDF slides, `onboarding.html` backdrop contrast) | **PASS** | `tokens.json`, `tokens.css`, `contrast.py` (**294/294 PASS**), `D2-library-trash-light-1180x820.png`, `D2f-editor-pdf-dark-1180x820.png`, `D2-onboarding-install-light-820x1180.png` |
| **R10** | Honest `shoot_d2.py` gate + `gate_d2f_layout.py` real clipping & state × width matrix gate: all visible interactive elements checked (no `[data-hit]` self-tagging), honest painted overlay chrome union area (no `[data-chrome]` self-tagging), resting writing states only, 22 MB total limit | **PASS** | `shoot_d2.py` (**76/76 Chromium OK, 7/7 WebKit OK, 14.33 MB < 22 MB**); `gate_d2f_layout.py` (**2,025/2,025 checks PASS**) |
| **R11** | Toast `≥ 8 s` with action, pause on hover/focus, permanent equivalent for every action; `"‹ Back to page"` pill has no timeout (clears on next navigation); no popover pin, no toast history, no "Longer message times" setting | **PASS** | `components.md` §2.4, `ia.md` §5, `02-editor.md` §4 |
| **R12** | Consistent non-writing bottom corner handedness rule (`bottom-left` for right-handed default; `bottom-right` for left-handed), toolbar dock stays user's choice, palm guard (`[data-pen-active="true"] .nen-palm-guarded`), remove handedness toggle from onboarding & remove `.lefthand-mirror-hint` mock card | **PASS** | `02-editor.md` §3.2, `10-onboarding.md`, `11-settings.md`, `components.md`, `editor.html`, `onboarding.html`, `D2-editor-lefthand-light-1180x820.png`, `D2-onboarding-welcome-light-1180x820.png` |
| **R13** | Remaining D3 fixes: shared editor toolbar across `editor.html`/`sync.html`/`tool-options.html`/`pages.html`, fixed-coordinate SVG canvas (no reflow, no app-like page header), unified `pt` stroke widths, `"Light"`/`"Dark"` preview chips, `"Pen strokes work ✓"`, `200%` text scaling collapses library sidebar to overlay, `"Delete now"` visible text in Trash, Lock/Unlock & Alt Text removed from D2f specs, `docs/notes/D2.md` fixed | **PASS** | `kit.js`, `kit.css`, `editor.html`, `sync.html`, `tool-options.html`, `pages.html`, `library.html`, `onboarding.html`, `docs/notes/D2.md`, `D2f-library-200pct-*.png` |
| **A4 Nit 1** | `ia.md` §4.2 state S17 (`PDF-1` import error) & §8 `state.importError`: removed `"or larger than 20 MB"` (20 MB limit applies only to `PAGE-4` single-page custom templates, not `PDF-1` PDF import) | **PASS** | `docs/design/ia.md` §4.2 (S17) & §8 (`state.importError`), `docs/design/mockups/states.html` |
| **A4 Nit 2** | `ia.md` §1.1: replaced `#/n/welcome` with `#/n/WELCOME_NOTEBOOK_ID` + note that `WELCOME_NOTEBOOK_ID` is a 16-character base64url constant exported from `src/model/seed.ts` (required because routes validate the 16-character ID format) | **PASS** | `docs/design/ia.md` §1.1, `docs/design/screens/10-onboarding.md`, `docs/notes/D2.md` §4 |

---

## 2. Complete D3 Issue Mapping (`docs/notes/D3.md` Numbering, Issues 1–36 + Mockup Artefacts)

> Corrected in Round 2 (`n5`) to match the exact issue numbers in `docs/notes/D3.md` and `D3-recheck.md` §5.

| D3 # | Sev | D3.md Issue Summary | Ruling / Resolution | Files Updated | Evidence |
|---|---|---|---|---|---|
| **1** | Major | Sync/save states differ from ADR-0004 §14 and ARCH §8 (names, triggers, set, precedence) | **R1**: Adopted ADR-0004 §14 6-state model (`off\|syncing\|synced\|offline\|reconnect\|error`), precedence `error > reconnect > offline > syncing > synced`, polite live region, one string per state, Saved vs Backed up glossary | `ia.md` §4.1/§7/§8, `components.md` §5.1, `01-library.md`, `02-editor.md`, `08-sync-storage.md`, `kit.js`, `editor.html`, `sync.html`, `states.html` | `D2f-editor-sync-icon-590x820.png`, `D2f-editor-sync-badge-375x820.png`, `D2-states-board-light-1180x820.png` |
| **2** | Major | States required by ADR-0004 / ADR-0003 / ARCH §8 have no screen, state or string | **R2a–m**: Added account merge, Drive full, per-notebook badges (`Update to edit`, `Update to sync`, `Sync issue`, `Recovered`), moved-to-Trash toast, another-tab reload, Resume recording, missing-blob placeholders, Settings Sync `off` + sign-out confirm, first-run restore entry, Trash single-item Delete-now confirm, Can't save, iPad storage full, missing Drive permission | `ia.md` §4.2/§8, `01-library.md`, `02-editor.md`, `06-audio.md`, `08-sync-storage.md`, `11-settings.md`, `sync.html`, `library.html`, `editor.html`, `settings.html`, `states.html` | 16 `D2f-*.png` state shots + 16-tile `D2-states-board-light-1180x820.png` |
| **3** | Major | Compact and narrow editor hides sync status and title; key actions need More (+ Round 2 **F1** clipping at 860–1179 & **m2** hidden tools in More) | **R3, F1, m2**: Sync icon `507–911 pt`, short text chip `912–1365 pt`, full text chip `≥ 1366 pt`, compact More badge + More sheet first row; exact deterministic rows in `toolbar-rows.json` (`320–1366+ pt` and `dock=left\|right`); hidden tools listed in More (`Highlighter` at `320–374 pt` + F1 overflow tools); `8 pt` Undo/Redo gap; `Add page` beside Page pill at `744–1087 pt` | `toolbar-rows.json`, `ia.md` §2, `components.md` §1.1, `02-editor.md` §2.1, `kit.js`, `kit.css`, `editor.html`, `gate_d2f_layout.py` | `gate_d2f_layout.py` (**1,615/1,615 horizontal + 12/12 vertical OK**), `D2f-editor-writing-light-1024x768.png`, `D2f-editor-writing-light-1133x744.png`, `D2-editor-overflow-light-375x820.png` |
| **4** | Major | Compact library lacks title, Sort/View/Select and binding lockup | **R4**: Compact root shows 2-line lockup (**NotEnoughNotes** + **Made by Kav1n**) above `[toggle] [All notebooks] [sync icon] […] [New]`; compact folder omits lockup and shows folder title + breadcrumb | `01-library.md`, `library.html` | `D2-library-grid-light-375x820.png`, `D2f-library-compact-folder-375x820.png` |
| **5** | Major | axe critical: ARIA structure errors (radial, tree, radios, nested interactive, invalid roles) | **R5**: Radial = `menu`/`menuitem`; tree = `tree`/`treeitem` with `aria-level`/`aria-selected`/`aria-expanded`; paper/template = `radiogroup`/`radio`; removed nested interactive (`role="img"` off `.pdf-expanded-page`), fixed `<section role="dialog">` and `<main>` roles | All 12 mockup HTML files, `components.md`, `axe_d2f.py` | `axe_d2f.py`: **136/136 checks, 0 crit, 0 ser, 0 mod, 0 min** |
| **6** | Major | Label-in-name failures (WCAG 2.5.3) on the three global chips | **R6**: Added rule to `components.md`; accessible names begin with visible text (`"3 of 8, page navigator"`, `"Synced, sync details"`, `"Reconnect, Google Drive"`, `"Sync issue, sync needs attention, sync details"`, `"Reconnect Google Drive"`) | `components.md`, `02-editor.md`, `kit.js`, `editor.html`, `library.html`, `sync.html` | `toolbar-rows.json` `syncChipLabels`, `axe_d2f.py` |
| **7** | Major | `prefers-reduced-transparency` and `prefers-contrast: more` specified but not built | **R7**: Added opaque fallback table in `tokens.json`/`tokens.md`/`tokens.css`/`kit.css`; implemented `@media (prefers-reduced-transparency: reduce)` + `[data-reduce-transparency]` and `@media (prefers-contrast: more)` + `[data-contrast="more"]` | `tokens.json`, `tokens.md` §3, `tokens.css`, `kit.css`, `kit.js` | `D2f-editor-rt-*.png`, `D2f-library-rt-*.png`, `D2f-editor-hc-*.png`, `D2f-library-hc-*.png` |
| **8** | Major | Developer jargon in user-facing text (+ Round 2 **m7**) | **R8, m7**: Removed Yjs/CRDT/5xx/429/QuotaExceeded/stroke logs/`sync/v1/`/One Euro/Okabe-Ito/WYSIWYG/offline-first/dev badges from user screens; plain-language descriptions in Settings → About → Open-source credits; `"Lining up with your audio"` | `ia.md` §7–§8, `components.md`, all 12 screen specs & mockups | String audit + grep check (`0` hits in user UI), `D2-states-board-light-1180x820.png`, `D2-sync-connect-light-1180x820.png`, `D2-settings-about-light-820x1180.png` |
| **9** | Major | Real contrast failures missed by `contrast.py` | **R9**: Deepened `warningLight` (`#844D00`), `dangerLight` (`#B5263B`), removed opacity on Trash card previews, decoupled PDF slide badge tokens (`--paper-badge-bg`/`--paper-badge-text`), fixed onboarding backdrop contrast; extended `contrast.py` to 294 pairs | `tokens.json`, `tokens.css`, `contrast.py`, `editor.html`, `library.html`, `onboarding.html` | `contrast.py`: **294/294 PASS** |
| **10** | Major | Text inputs are 40 pt, below 44 pt rule; target gate misses them; self-tagged `[data-chrome]` | **R10**: All inputs `min-height: 44px`; `shoot_d2.py` checks ALL visible interactive elements and measures honest union area of painted overlay chrome (no `[data-hit]`/`[data-chrome]` shortcuts); added `gate_d2f_layout.py` | `kit.css`, `shoot_d2.py`, `gate_d2f_layout.py`, `README.md` | `shoot_d2.py`: **76/76 OK, 7/7 WebKit OK**; `gate_d2f_layout.py`: **2,025/2,025 OK** |
| **11** | Major | Toast and pill timeouts too short (WCAG 2.2.1 / 2.2.2) | **R11**: Action toasts `≥ 8 s`, pause on hover/focus, permanent equivalent elsewhere; `"‹ Back to page"` has no timeout (clears on next navigation); rejected toast history & extra duration setting | `components.md` §2.4, `ia.md` §5, `02-editor.md` §4, `01-library.md` | Spec verified |
| **12** | Major | Left-handed default contradicts itself; mirrored annotation in shot | **R12**: Unified rule (non-writing bottom corner: `bottom-left` right-handed default, `bottom-right` left-handed; dock stays user choice; no onboarding question); removed mock annotation card and re-shot | `02-editor.md` §3.2, `10-onboarding.md`, `11-settings.md`, `docs/notes/D2.md` §4, `editor.html`, `onboarding.html` | `D2-editor-lefthand-light-1180x820.png`, `D2-onboarding-welcome-light-1180x820.png` |
| **13** | Minor | Previous-tool icon (swap arrows) is ambiguous; not taught | **R13**: Name/tooltip `"Switch back to previous tool"`, one-time tip specified (`onboarding.tipPreviousTool`) | `ia.md` §8, `02-editor.md`, `10-onboarding.md`, `kit.js`, `editor.html` | `D2-editor-overflow-light-375x820.png` |
| **14** | Minor | Gesture discoverability gaps & Welcome step 1 `"Pressure detected ✓"` | **R13**: Help → `Gestures & shortcuts` in library overflow & editor More; three one-time tips (radial, Focus, Previous tool); step 1 accepts any stroke (`"Pen strokes work ✓"`) | `01-library.md`, `02-editor.md`, `10-onboarding.md`, `ia.md` §8, `onboarding.html` | `D2-onboarding-welcome-light-1180x820.png` |
| **15** | Minor | Gesture parity gaps (Zoom stepper only in More, Undo/Redo 0 gap) | **R3**: `8 pt` gap between Undo and Redo (`.nen-history-pair`); Zoom stepper added to Page Navigator, Page pill popover, and Compact More | `kit.css`, `kit.js`, `02-editor.md`, `05-pages-templates.md`, `editor.html`, `pages.html` | `D2-editor-writing-light-1180x820.png`, `D2-pages-navigator-light-1180x820.png` |
| **16** | Minor | `"Recovered"` semantics differ from ADRs (`Keep` vs `Keep here`) | **R2h**: Library items `"Recovered {title}"`, `"Recovered notebook"`, `"Recovered recording – {date}"` with one-time `Recovered` label and single `Keep` button | `ia.md` §4.2/§8, `01-library.md`, `06-audio.md`, `library.html`, `states.html` | `D2f-library-badges-light-1180x820.png`, `D2-states-board-light-1180x820.png` |
| **17** | Minor | Version retention numbers mix local and Drive | **R13**: Split Version history into **On this iPad** (ADR-0003 §10) and **On Google Drive** (ADR-0004 §11); restore is always `"Restore as copy"` | `08-sync-storage.md`, `ia.md` §8 | `08-sync-storage.md` §3 |
| **18** | Minor | `.nen` vs `.nenbackup` vocabulary | **R13**: `.nen` = `"NotEnoughNotes notebook (.nen)"`; `.nenbackup` = `"Library backup (.nenbackup)"`; `"backup"` never used for a single notebook | `ia.md` §7/§8, `09-export.md`, `11-settings.md`, `export.html`, `settings.html`, `sync.html` | `D2-export-sheet-light-1180x820.png`, `D2-settings-sync-dark-1180x820.png` |
| **19** | Minor | Terminology inconsistencies (`All Notes`, `Recents`, `Last modified`, `FAVORITES PRESETS`, `Btm`) | **R8, R13**: Added `ia.md` §7 glossary (`All notebooks`, `Recent`, `Last edited`, `Favorite presets`, `Bottom`, `Google Drive` → `Drive`, `Saved` vs `Backed up`, `Trash`) | `ia.md` §7/§8, `components.md`, all 12 screen specs & mockups | `D2-library-grid-light-1180x820.png`, `D2-editor-overflow-light-375x820.png` |
| **20** | Minor | Strings used on screens missing from `ia.md` §8 (+ Round 2 **m1** copy drift) | **R13, m1**: Audited every UI element across all mockups & specs against `ia.md` §8 (now **421 keys**); unified Storage full, Delete folder, Resume recording, Quarantine, Drive Trash (ADR-0004 §10), Handwriting model, and all UI chrome strings verbatim | `ia.md` §4.2/§8, `components.md`, `01-library.md`, `02-editor.md`, `06-audio.md`, `08-sync-storage.md`, `09-export.md`, `10-onboarding.md`, `11-settings.md`, all mockups | Automated HTML UI string audit (`check_strings.py`, §10.3) |
| **21** | Minor | Eraser and highlighter option naming/scale (`mm` vs `pt`) | **R13**: Unified on `pt` everywhere (`1 pt`, `2 pt`, `4 pt`) and `ia.md` §8 copy (`Return to previous tool after lifting`) | `03-tool-options.md`, `components.md`, `tool-options.html`, `kit.js` | `D2-tooloptions-pen-light-1180x820.png` |
| **22** | Minor | Palm-safe placement of overlays | **R12**: Page pill, Focus exit puck, and audio controls sit in bottom non-writing corner; chrome palm-guarded via `[data-pen-active="true"] .nen-palm-guarded` (`300 ms` post-pen lockout, ADR-0006 §2) | `components.md`, `02-editor.md` §3.2, `kit.css`, `editor.html` | `D2-editor-lefthand-light-1180x820.png`, `D2-editor-audio-record-light-1180x820.png` |
| **23** | Minor | Popover covers half the page | **R13**: Popovers anchor to trigger, `max-height: 60vh`, scroll internally; no pin (rejected) | `components.md`, `03-tool-options.md`, `tool-options.html` | `D2-tooloptions-pen-light-1180x820.png` |
| **24** | Minor | Compact More menu covers ~70% of page and lacks Zoom/Find | **R3, m2**: Medium-detent bottom sheet (`≈ 45%` height, scrollable), grouped **Tools / Page / Share**, lists all hidden tools (including `Highlighter` at `320–374`), Zoom stepper & Find rows, keyboard hints only under `(any-pointer: fine)` | `02-editor.md`, `components.md`, `kit.css`, `editor.html` | `D2-editor-overflow-light-375x820.png` |
| **25** | Minor | Focus and landmarks (skip link, canvas focus stop, `h1`, `main`, `role="toolbar"`) | **R5, m8**: Added `.nen-skip-link`, 1 `<main>` & 1 active `<h1>` per screen, named `role="toolbar"` bars; `02-editor.md` §5 explicitly documents `#editor-main` (`tabindex="-1"`) as programmatic skip-link target (canvas not a Tab stop) | `kit.css`, `02-editor.md` §5, all 12 mockups | `axe_d2f.py`: 0 landmark/heading violations |
| **26** | Minor | 200% text zoom and fixed `px` text | **R13**: All type in `rem`; `[data-large-text="true"]` at `≥ 150%` collapses library sidebar to overlay, wraps lockup to 2 lines, chevrons use `margin-inline-start` | `kit.css`, `kit.js`, all mockup HTML files | `D2f-library-200pct-1180x820.png`, `D2f-library-200pct-744x1133.png` |
| **27** | Minor | RTL mirroring gaps | **R13**: CSS logical properties in `kit.css`, `:dir(rtl) .ico-directional` flip, `<bdi>` numerals, `direction: ltr` lock on `.paper-sheet` | `kit.css`, `iconography.md`, `editor.html`, `library.html`, `pages.html`, `settings.html` | CSS + `ia.md` §5 verified |
| **28** | Minor | Sync popover monospace folder path, 1-hour jargon, 36 pt text link CTA | **R1, R8**: Plain-language copy, `44 pt` filled primary buttons (`Reconnect Google Drive`, `Manage Google Drive storage`, `Sync now`), no monospace paths | `08-sync-storage.md`, `sync.html`, `states.html` | `D2-sync-popover-reconnect-dark-1180x820.png`, `D2f-sync-drive-full-light-1180x820.png` |
| **29** | Nit | Wrong `ia.md` section references in `docs/notes/D2.md` | **R13**: Corrected `D2.md` references to `ia.md` §4 States, §5 A11y, §6 Motion, §7 Voice, §8 Strings | `docs/notes/D2.md` | `docs/notes/D2.md` updated |
| **30** | Nit | `D2.md` vs spec mismatches (handedness, 3 vs 4 pen tips, onboarding steps) | **R12, R13, A4 Nit 2**: Fixed `D2.md` §4 items 3, 4 (3 tips: Ballpoint, Fountain, Fineliner = PRD INK-1), and 14 (`#/n/WELCOME_NOTEBOOK_ID`, 5 ONB-1 exercises) | `docs/notes/D2.md` | `docs/notes/D2.md` updated |
| **31** | Nit | Mockup toolbars differ between `editor.html` and `sync.html` | **R13**: Shared `NenKit.renderEditorToolbar` in `kit.js` + `kit.css` §12 reused identically across `editor.html`, `sync.html`, `tool-options.html`, `pages.html` | `kit.js`, `kit.css`, `editor.html`, `sync.html`, `tool-options.html`, `pages.html` | `D2-sync-popover-reconnect-dark-1180x820.png` |
| **32** | Nit | `data-width` missing in mockups | **R13**: `kit.js` sets `data-width="compact\|medium\|regular\|expanded\|wide"` on `<html>` on load & resize | `kit.js`, `kit.css` | `gate_d2f_layout.py` |
| **33** | Nit | Icon-only trash delete button | **R2k, R13**: Visible `"Delete now"` text label on Trash cards at `≥ 744 pt` + single-item confirmation dialog | `01-library.md`, `library.html` | `D2-library-trash-light-1180x820.png`, `D2f-library-trash-del-confirm-1180x820.png` |
| **34** | Nit | Missing small states & mixed Import error / HWR download card | **R2n, m1**: Split Import error, Handwriting model download, and Recognition & search indexing into separate tiles on `states.html`; showcased Delete folder, Rename, Edit tags, empty multi-select, and search indexing in `library.html?state=small-states` | `ia.md`, `01-library.md`, `07-search.md`, `states.html`, `library.html` | `D2-states-board-light-1180x820.png`, `D2f-library-small-states-1180x820.png`, `D2f-library-small-states-light-320x820.png` |
| **35** | Nit | Icon stroke weight inconsistency in library cards | **R13**: Standardized stroke weights per `iconography.md` across toolbar and library cards | `kit.css`, `library.html` | `D2-library-grid-light-1180x820.png` |
| **36** | Nit | Mock window chrome (faux traffic lights) | **R13**: Marked `aria-hidden="true"` and documented in `README.md` "Mockup-Only Artefacts (U1 Must NOT Ship)" | `README.md`, all mockup HTML files | `README.md` |
| **Mockup artefacts** | — | Faux traffic lights, app-like page header, reflowing text, left-hand annotation card, CRDT sample content, `sync.html` reduced bar, `Aa Light/Dark`, `px` fonts, `[data-hit]`/`[data-chrome]`, `"Pressure detected ✓"`, multi-`<h1>` boards (`n4`) | **R10, R13, n4**: Removed/fixed all items; documented faux traffic lights, fixed-`px`/tag shortcuts, fixed-coordinate paper, and multi-`<h1>` board pages explicitly in `README.md` | `README.md`, `kit.css`, `kit.js`, all mockup HTML files, `shoot_d2.py` | `README.md`, all 76 shots |

---

## 3. Exact Editor Toolbar Rows by Width & Vertical Dock Height (`R3`, `F1`)

> Regenerated directly from the binding machine-readable source [`docs/design/toolbar-rows.json`](../design/toolbar-rows.json). Width classes (`ADR-0006 §6`) are unchanged; toolbar contents are a deterministic function of exact viewport width (or height when docked `left`/`right`). Every button is `≥ 44×44 pt`, strictly inside the `20 pt` edge band and clear of the `72×44 pt` top-left window controls, with `8 pt` between Undo and Redo and **zero horizontal jitter** across sync states and 40-character titles.

### 3.1 Horizontal Rows (`320–1366+ pt`)

| Row ID | Width Range (pt) | Width Class | Layout | Sync Indicator | Left Island | Center Capsule | Right Island | Bottom Corner | Min Width (pt) |
|---|---|---|---|---|---|---|---|---|---|
| `compact-320` | `320–374` | `compact` | Unified (`top: 48, h: 48`) | More badge (`reconnect`/`error`) + More row 1 | — | Back, Pen, Eraser, Lasso, Undo, More | — | Page pill | `310 ≤ 320` |
| `compact-375` | `375–413` | `compact` | Unified (`top: 48, h: 48`) | More badge + More row 1 | — | Back, Pen, Highlighter, Eraser, Lasso, Undo, More | — | Page pill | `354 ≤ 375` |
| `compact-414` | `414–506` | `compact` | Unified (`top: 48, h: 48`) | More badge + More row 1 | — | Back, Pen, Highlighter, Eraser, Lasso, Undo, `8 pt` Redo, More | — | Page pill | `406 ≤ 414` |
| `medium-507` | `507–523` | `medium` | Unified (`top: 20, h: 52`) | `44×44` icon | — | Back, Sync, Pen, Eraser, Lasso, `\|`, Undo, `8 pt` Redo, More | — | Page pill | `475 ≤ 507` |
| `medium-524` | `524–572` | `medium` | Unified (`top: 20, h: 52`) | `44×44` icon | — | Back, Sync, `\|`, Pen, Highlighter, Eraser, Lasso, `\|`, Undo, `8 pt` Redo, More | — | Page pill | `524 ≤ 524` |
| `medium-573` | `573–616` | `medium` | Unified (`top: 20, h: 52`) | `44×44` icon | — | + Previous tool (`590×820` sits here) | — | Page pill | `573 ≤ 573` |
| `medium-617` | `617–660` | `medium` | Unified (`top: 20, h: 52`) | `44×44` icon | — | + Shapes | — | Page pill | `617 ≤ 617` |
| `medium-661` | `661–704` | `medium` | Unified (`top: 20, h: 52`) | `44×44` icon | — | + Preset 1 | — | Page pill | `661 ≤ 661` |
| `medium-705` | `705–743` | `medium` | Unified (`top: 20, h: 52`) | `44×44` icon | — | + Record | — | Page pill | `705 ≤ 705` |
| `regular-744` | `744–775` | `regular` | 3 islands (`top: 20, h: 52`) | `44×44` icon | Back, Sync | Pen, HL, Eraser, Lasso, Shapes, `\|`, Prev, Preset 1, `\|`, Undo, `8 pt` Redo | Record, More | Page pill + **Add page** | `732 ≤ 744` |
| `regular-776` | `776–911` | `regular` | 3 islands (`top: 20, h: 52`) | `44×44` icon | Back, Sync | + **Preset 2** (`820×1180`, `834` sit here) | Record, More | Page pill + **Add page** | `776 ≤ 776` |
| `regular-912` | `912–955` | `regular` | 3 islands (`top: 20, h: 52`) | Short text chip (`≤ 116 pt`) | Back, Title (`≥ 64 pt`), Sync | Pen, HL, Eraser, Lasso, Shapes, `\|`, Prev, Preset 1–2, `\|`, Undo, `8 pt` Redo | Record, More | Page pill + **Add page** | `912 ≤ 912` |
| `regular-956` | `956–999` | `regular` | 3 islands (`top: 20, h: 52`) | Short text chip | Back, Title, Sync | + **Text** | Record, More | Page pill + **Add page** | `956 ≤ 956` |
| `row-1000` | `1000–1043` | `regular\|expanded` | 3 islands (`top: 20, h: 52`) | Short text chip | Back, Title, Sync | + **Preset 3** (`1024×768` sits here) | Record, More | Page pill + **Add page** | `1000 ≤ 1000` |
| `expanded-1044` | `1044–1087` | `expanded` | 3 islands (`top: 20, h: 52`) | Short text chip | Back, Title, Sync | + **Image** (all 7 tools; `1080×810` sits here) | Record, More | Page pill + **Add page** | `1044 ≤ 1044` |
| `expanded-1088` | `1088–1179` | `expanded` | 3 islands (`top: 20, h: 52`) | Short text chip | Back, Title, Sync | 7 tools + Prev + Presets 1–3 + Undo `8 pt` Redo | Record, **Add page**, More (`1112`, `1133×744`) | Page pill | `1088 ≤ 1088` |
| `expanded-1180` | `1180–1365` | `expanded` | 3 islands (`top: 20, h: 52`) | Short text chip | Back, Title, Sync | 7 tools + Prev + Presets 1–3 + Undo `8 pt` Redo | Record, Add page, **Share**, **Focus**, More (**full 1180 set**; `1180`, `1194`, `1210`) | Page pill | `1176 ≤ 1180` |
| `wide-1366` | `1366+` | `wide` | 3 islands (`top: 20, h: 52`) | Full text chip (`≤ 190 pt`) | Back, Title, Sync | + **Preset 4** | + **Page Navigator** (`1366`, `1376`) | Page pill | `1338 ≤ 1366` |

### 3.2 Vertical Dock Rows (`dock=left|right`, `top: 96 pt`, `bottom: 24 pt`)

| Row ID | Viewport Height (pt) | Vertical Rail Items (Top → Bottom) | Min Height (pt) |
|---|---|---|---|
| `vertical-409` | `409–547` | Pen, Highlighter, Eraser, Lasso, `\|`, Undo, `8 pt` Redo | `409 ≤ 409` |
| `vertical-548` | `548–591` | + Shapes, Previous tool, Preset 1 | `548 ≤ 548` |
| `vertical-592` | `592–635` | + Preset 2 | `592 ≤ 592` |
| `vertical-636` | `636–679` | + Text | `636 ≤ 636` |
| `vertical-680` | `680–723` | + Preset 3 | `680 ≤ 680` |
| `vertical-724` | `724–767` | + Image (`1133×744` landscape sits here) | `724 ≤ 724` |
| `vertical-768` | `768+` | + Preset 4 (all 14 rail items; `768`, `810`, `820`, `834`, `1024`) | `768 ≤ 768` |

---

## 4. Token Changes (`R7`, `R9` — Round 1; untouched in Round 2 per B0t ownership)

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

## 5. UI Strings Added / Changed (`docs/design/ia.md` §8 — Real Keys Verified, `n5` & `m1`)

`docs/design/ia.md` §8 now contains **421 verified string keys** covering every user-visible string in all 12 screen specs and all mockup HTML files (excluding sample note content and open-source library names). Key groups added or updated across Round 1 + Round 2:

- **Sync status & short chips (`R1`, `F1`):**
  - `sync.off` (`"Sync is off"`), `sync.turnOn` (`"Turn on sync"`), `sync.synced` (`"Synced"`), `sync.syncedA11y` (`"Synced, sync details"`), `sync.syncing` (`"Syncing…"`), `sync.syncingA11y` (`"Syncing…, sync details"`), `sync.offlineEmpty` (`"Offline"`), `sync.offlineOne` (`"Offline · 1 change saved on this iPad"`), `sync.offlineMany` (`"Offline · {count} changes saved on this iPad"`), `sync.offlineA11y` (`"Offline, sync details"`), `sync.reconnect` (`"Reconnect Google Drive"`), `sync.reconnectShort` (`"Reconnect"`), `sync.reconnectShortA11y` (`"Reconnect, Google Drive"`), `sync.error` (`"Sync needs attention"`), `sync.errorShort` (`"Sync issue"`), `sync.errorShortA11y` (`"Sync issue, sync needs attention, sync details"`), `sync.errorA11y` (`"Sync needs attention, sync details"`).
- **Saved vs Backed up, Account Merge, Drive Full, Quarantine, Permission (`R1`, `R2a–c`, `R2m`, `m1`, `m7`):**
  - `sync.savedOnIpad` (`"All changes saved on this iPad"`), `sync.backedUpAt` (`"Backed up to Google Drive {time}"`), `sync.panelTitle` (`"Google Drive sync"`), `sync.connectTitle` (`"Sync with your Google Drive"`), `sync.connectLead` (`"Keep your notebooks backed up and synced across iPads using your own Google Drive — free, private, and ready whenever you are offline."`), `sync.connectBulletOfflineTitle` (`"Works without a connection"`), `sync.connectBulletOffline` (`"Keeps every change on this iPad right away and merges cleanly when you are back online."`), `sync.accountMergeHeading` (`"Switch Google account?"`), `sync.accountMergeTitle` (`"Merge this iPad's notes into {email}'s Google Drive?"`), `sync.accountMergeBody` (`"Nothing is deleted. Choosing Cancel keeps sync turned off."`), `sync.driveFullTitle` (`"Your Google Drive is full"`), `sync.driveFullBody` (`"Your notes stay safe on this iPad. Free up space in Google Drive so backups can resume."`), `sync.driveFullCta` (`"Manage Google Drive storage"`), `sync.missingPermissionHeading` (`"Folder permission needed"`), `sync.missingPermissionTitle` (`"NotEnoughNotes needs access to its own Drive folder"`), `sync.missingPermissionBody` (`"It can only see files NotEnoughNotes creates, never the rest of your Drive."`), `sync.quarantinedTitle` (`"Part of \"{title}\" couldn't sync cleanly"`), `sync.quarantinedBody` (`"Nothing on this iPad was lost. NotEnoughNotes will retry automatically."`), `sync.retryNow` (`"Retry now"`), `sync.notebookUpdateRequired` (`"Update NotEnoughNotes to sync this notebook"`), `sync.signOutConfirmTitle` (`"Sign out of Google Drive?"`), `sync.signOutConfirmBody` (`"Your notes stay on this iPad. Sync stops until you sign in again."`), `sync.movedToTrashToast` (`"{title} was moved to Trash on another device"`).
- **System & storage states (`R2e`, `R2l`, `A4 Nit 1`, `m1`):**
  - `state.cantSaveTitle` (`"Changes aren't saving to this iPad"`), `state.cantSaveBody` (`"Your recent edits are still in memory. Export a copy before closing."`), `state.exportFromMemory` (`"Export notebook"`), `state.exportPdf` (`"Export PDF"`), `state.storageFullTitle` (`"iPad storage is full"`), `state.storageFullBody` (`"NotEnoughNotes never deletes your notes to make room. Free space on this iPad, empty Trash, or export a notebook."`), `state.readOnlyBanner` (`"Update NotEnoughNotes to edit this notebook"`), `state.readOnlyBody` (`"This notebook uses a newer format. You can still read, search, and export it here."`), `state.anotherTabUpdated` (`"NotEnoughNotes was updated in another tab"`), `state.anotherTabUpdatedBody` (`"Reload this tab so your notes stay up to date."`), `state.updateReady` (`"Update ready"`), `state.updateReadyBody` (`"Reload whenever you're ready. All changes are saved on this iPad."`), `state.importError` (`"Couldn't import \"{filename}\" — the file appears damaged or unsupported."`), `state.chooseAnotherFile` (`"Choose another file"`).
- **Trash, Delete Folder, Recovery & Blobs (`R2g`, `R2h`, `R2k`, `m1`):**
  - `library.deleteFolderTitle` (`"Move \"{folder}\" and its {count} notebooks to Trash?"`), `library.deleteFolderTitleOne` (`"Move \"{folder}\" and its 1 notebook to Trash?"`), `library.deleteFolderTitleEmpty` (`"Move \"{folder}\" to Trash?"`), `library.deleteToTrash` (`"Move to Trash"`), `library.trashNotice` (`"Items in Trash stay recoverable here for 30 days. Deleting now moves their Google Drive files to Google Drive's trash for 30 more days."`), `library.deleteNowBody` (`"This removes it from this iPad and moves its Google Drive files to Google Drive's trash for 30 more days."`), `library.emptyTrashConfirmBody` (`"This removes {count} items from this iPad and moves their Google Drive files to Google Drive's trash for 30 more days."`), `library.recoveredBanner` (`"Recovered from this iPad — your recent edits were kept safe."`), `library.recoveredKeep` (`"Keep"`), `blob.downloading` (`"Downloading…"`), `blob.availableOnline` (`"Available when online"`), `blob.notUploadedYet` (`"Not uploaded yet from {device}"`).
- **Audio, Tool Options, Export, Onboarding, Settings, Shortcuts (`R8`, `R13`, `m1`, `m7`):**
  - `audio.linkingInk` (`"Lining up with your audio"`), `audio.resumeBannerTitle` (`"Recording paused when you left the app"`), `audio.resumeBannerBody` (`"Everything up to that point is saved."`), `audio.resumeBannerCta` (`"Resume recording"`), `toolOptions.penTitle` (`"Pen options"`), `toolOptions.penSmoothing` (`"Pen smoothing"`), `toolOptions.colorBlindSafe` (`"Color-blind safe"`), `toolOptions.favoritePresets` (`"Favorite presets"`), `export.formatNen` (`"NotEnoughNotes notebook (.nen)"`), `export.styleAsShown` (`"As shown"`), `export.stylePrint` (`"Print-friendly"`), `onboarding.skipCta` (`"Skip & start writing"`), `onboarding.ex1Passed` (`"Pen strokes work ✓"`), `settings.hwrRemove` (`"Remove handwriting model"`), `settings.hwrRecognizing` (`"Recognizing handwriting · {done} of {total} pages"`), `search.indexing` (`"Updating search index…"`), `settings.aboutTagline` (`"Calm handwriting & PDF notes that work without a connection and back up to your own Google Drive. Free, private, and built for Apple Pencil."`), `settings.libraryBackupTitle` (`"Library backup (.nenbackup)"`), `settings.storageProtected` (`"Protected"`).

---

## 6. Verification Gate Results (All 4 Gates Passing After Round 2)

### 6.1 Contrast Audit (`python -B docs/design/tools/contrast.py`)
```text
SUMMARY: 294/294 checks PASSED, 0 FAILED
```

### 6.2 Screenshot & Honest Layout Gate (`python -B docs/design/tools/shoot_d2.py`)
- **Chromium:** **76 / 76 shots OK** (`42` updated D2 shots + `34` D2f shots including Round 2's `1024×768` editor, `1133×744` editor, `320×820` library search, `320×820` library small-states), **0 horizontal overflow (`0 px`)**, **0 external network requests**, **0 hit-target/edge-band/72×44 failures**.
- **WebKit Cross-Check:** **7 / 7 OK** (`editor 1180`, `editor 320`, `editor rt`, `editor contrast=more`, `library 820`, `library 200% @ 744×1133`, `settings 1180`).
- **Bundle Size:** **14.33 MB** across 76 PNGs (strictly below `22.00 MB` limit; every PNG `< 260 KB`, well below `400 KB` ceiling).
- **Honest Canvas % on Resting Writing States (no `[data-chrome]` self-tagging):**

| Shot | Viewport | Width Class | Honest Canvas % | Threshold | Result |
|---|---|---|---|---|---|
| `D2-editor-focus-light-1180x820.png` | `1180×820` | `expanded` (Focus) | **99.80%** | `≥ 95%` | PASS |
| `D2-editor-writing-light-820x1180.png` | `820×1180` | `regular` | **95.84%** | `≥ 90%` | PASS |
| `D2-editor-writing-light-744x1133.png` | `744×1133` | `regular` | **95.49%** | `≥ 90%` | PASS |
| `D2-editor-writing-dark-1366x1024.png` | `1366×1024` | `wide` | **95.49%** | `≥ 90%` | PASS |
| `D2-editor-writing-light-590x820.png` / `D2f-editor-sync-icon` | `590×820` | `medium` | **94.13%** | `≥ 85%` | PASS |
| `D2-editor-pdf-light-1180x820.png` / `D2f-editor-pdf-dark` | `1180×820` | `expanded` | **93.98%** | `≥ 90%` | PASS |
| `D2-editor-writing-light/dark-1180x820.png` & `rt` / `dock-bottom` | `1180×820` | `expanded` | **93.96%** | `≥ 90%` | PASS |
| `D2f-editor-hc-light/dark-1180x820.png` | `1180×820` | `expanded` (`contrast=more`) | **93.95%** | `≥ 90%` | PASS |
| `D2f-editor-sync-badge-375x820.png` | `375×820` | `compact` | **93.91%** | `≥ 85%` | PASS |
| `D2f-editor-compact-414x820.png` | `414×820` | `compact` | **93.75%** | `≥ 85%` | PASS |
| `D2-editor-dock-left` / `D2-editor-lefthand` | `1180×820` | `expanded` | **93.70%** | `≥ 90%` | PASS |
| `D2-editor-writing-dark-320x820.png` | `320×820` | `compact` | **93.67%** | `≥ 85%` | PASS |
| `D2f-editor-writing-light-1133x744.png` | `1133×744` | `expanded` (`1088–1179` row) | **93.61%** | `≥ 90%` | PASS |
| `D2f-editor-writing-light-1024x768.png` | `1024×768` | `expanded` (`1000–1043` row) | **93.48%** | `≥ 90%` | PASS |
| `D2-editor-audio-record-light-1180x820.png` | `1180×820` | `expanded` (Recording) | **91.90%** | `≥ 90%` | PASS |
| `D2-editor-audio-play-dark-1180x820.png` | `1180×820` | `expanded` (Playback) | **90.22%** | `≥ 90%` | PASS |

### 6.3 Automated axe-core Gate (`python -B docs/design/tools/axe_d2f.py`)
```text
axe-core gate: 136 (page x state x viewport x theme) checks
Summary: 136 checks | critical=0 | serious=0 | moderate=0 | minor=0
PASS: 0 critical, 0 serious axe-core violations across all states and themes!
```

### 6.4 Real Clipping, Toolbar Parity & Full State × Width Gate (`python -B docs/design/tools/gate_d2f_layout.py`)
```text
[OK] toolbar-rows.json math verified (18 horizontal rows, 7 vertical rows)
[INFO] Editor horizontal sweep: 1615 checks (323 widths x 5 states)
[INFO] Editor non-jitter check: 6 widths x 5 variants (failures=0)
[INFO] Vertical dock check: 12 checks (left/right x 6 heights)
[INFO] Full state x width matrix: 398 checks (44 page-states)

PASS: Zero clipping, zero overflow, zero jitter, 100% toolbar-rows.json parity across all widths & states!
```

---

## 7. Proposals for Coordinator / Backlog (No ADR/PRD Edits Made)

1. **P2 Backlog — Object Lock/Unlock & Image Alt Text (`D3 36`):** Removed from D2f specs and menus per `R13` because neither is in `PRD.md §5` or `ADR-0003`. Recommend logging **Object Lock** and **Image Alt Text** as explicit P2 enhancements if desired after v1.
2. **ADR-0006 §10 Alignment:** `02-editor.md` §3.2 and `components.md` specify the unified non-writing bottom corner rule + `[data-pen-active="true"]` palm guard (`300 ms` lockout). U1/U2 should wire `data-pen-active` directly from the `ADR-0006` input arbiter.
3. **Routed to U1 (from D3 re-check, intentionally left untouched in Round 2):** `m3` (dark-theme decorative thumbnail contrast / `inert`), `m4` (stretched click target on `NotebookCard`), `m5` (focusable scrollable sheet body in `sync.html?state=connect` at 375), `m6` (compact library header title priority & redundant folder breadcrumb), `n1` (skip-link clearance above toolbar), `n2` (200% zoom testing at 744 & 1024), `n3` (solid chip caption over ruled/dot thumbnail preview), `n6` (dev-only specimen/comment wording).

---

## 8. Open Issues & Items Requiring Real-iPad Hardware Verification

- **iPadOS 27.2 Media Queries:** `prefers-reduced-transparency: reduce` and `prefers-contrast: more` behavior in standalone Home Screen WebKit on iPadOS 27.2 should be verified on device (both CSS `@media` rules AND explicit `data-reduce-transparency` / `data-contrast` root attributes are specified).
- **Safari Storage Eviction vs Home Screen Protection:** Copy in Settings & Install Coach Mark (`"Your iPad won't clear your notes automatically."`) reflects iPadOS Home Screen PWA protection; real-device verification of `navigator.storage.persisted()` remains for implementation testing.
- **Apple Pencil Pro & Palm Guard Timing:** `300 ms` post-pen lockout and non-writing bottom corner comfort (`bottom-left` right-handed / `bottom-right` left-handed) should be sanity-checked on physical iPad Pro / iPad mini with Apple Pencil Pro and Apple Pencil (USB-C).
- **RTL Real-Text Testing:** All CSS logical properties, `:dir(rtl) .ico-directional`, `<bdi>` page numerals, and `direction: ltr` paper lock are implemented and verified in Chromium/WebKit; full Arabic/Hebrew localization awaits U1/i18n wiring.

---

## 9. Files Changed (Cumulative Round 1 + Round 2)

- **Design System & Specs:** `docs/design/README.md`, `docs/design/ia.md`, `docs/design/components.md`, `docs/design/iconography.md`, `docs/design/toolbar-rows.json` *(new in Round 2)*, `docs/design/tokens.json` *(Round 1 only)*, `docs/design/tokens.md` *(Round 1 only)*, `docs/design/specimen/tokens.css` *(Round 1 only)*, `docs/design/screens/01-library.md` through `12-help-splash.md`.
- **Mockups:** `docs/design/mockups/kit.css`, `docs/design/mockups/kit.js`, `docs/design/mockups/editor.html`, `docs/design/mockups/sync.html`, `docs/design/mockups/library.html`, `docs/design/mockups/states.html`, `docs/design/mockups/tool-options.html`, `docs/design/mockups/pages.html`, `docs/design/mockups/settings.html`, `docs/design/mockups/onboarding.html`, `docs/design/mockups/export.html`, `docs/design/mockups/shortcuts.html`, `docs/design/mockups/splash.html`, `docs/design/mockups/index.html`.
- **Verification Tools & Shots:** `docs/design/tools/contrast.py`, `docs/design/tools/shoot_d2.py`, `docs/design/tools/axe_d2f.py` *(Round 1)*, `docs/design/tools/gate_d2f_layout.py` *(new in Round 2)*, 42 updated `docs/design/shots/D2-*.png` + 34 `docs/design/shots/D2f-*.png` (`76` total).
- **Notes:** `docs/notes/D2.md` *(Round 1)*, `docs/notes/D2f.md`.

---

## 10. Round 2 — D3 Re-Check Fixes (`F1`, `F2`, `m1`, `m2`, `m7`, `m8`, `n4`, `n5`, `n7`)

### 10.1 Geometry Constants & Deterministic Fit Math (`F1`, `docs/design/toolbar-rows.json`)

- **Fixed Geometry Constants (`pt`):**
  - `leftInset: 80` (clears top-left `72×44 pt` iPadOS window controls), `rightInset: 20` (`20 pt` perimeter band), `compactEdgeInset: 20` (`compact` bar sits at `top: 48 pt`, `height: 48 pt`, clearing `72×44`).
  - `target: 44`, `undoRedoGap: 8`, `separator: 5` (`1 px` rule + `4 px` inline margin), `verticalSeparator: 7`, `islandChrome: 10` (`4 px` padding × 2 + `1 px` border × 2; under `contrast=more`, `3 px` padding + `2 px` border = identical `10 px`), `compactIslandChrome: 6`, `islandGap: 6`.
  - `titleMin: 64` (≥ 5 wide characters + ellipsis at `15 px` semi-bold), `syncChipShortMax: 116` (`912–1365 pt`, widest short label `"Reconnect"` / `"Sync issue"` with full text in `aria-label` per R6), `syncChipWideMax: 190` (`≥ 1366 pt`, widest full label `"Reconnect Google Drive"` / `"Sync needs attention"`).
  - Vertical dock (`dock=left|right`): `verticalTop: 96`, `verticalBottom: 24`, `islandChrome: 10`.
- **Non-Jitter Left Slot Rule:** On every 3-island row (`≥ 744 pt`), `.left-slot` receives a deterministic pixel width computed purely from viewport width and the active row (`leftSlotW = min(maxLeftAvail, leftMinW + 120)` when chip is shown; `leftMinW` when icon-only). The notebook title grows into leftover space inside `.left-slot` and absorbs sync chip width changes, so **zero center or right tool buttons move** when sync state or title changes (proven by `gate_d2f_layout.py`: `0` jitter failures across `synced`, `offline`, `reconnect`, `error`, and a 43-character title).
- **Drop Order Below 1180 pt (verified in `toolbar-rows.json`):**
  1. `Share + Focus` → More (`1088–1179 pt`; covers `1112`, `1133×744`)
  2. `Add page` → bottom non-writing corner next to Page pill (`1044–1087 pt`; covers `1080×810`)
  3. `Image` → More Tools group (`1000–1043 pt`; covers `1024×768`)
  4. `Preset 3` → More (`956–999 pt`)
  5. `Text` → More Tools group (`912–955 pt`)
  6. `Title + short sync chip` → `44×44` sync icon button & title in More header (`776–911 pt`; covers `820`, `834`)
  7. `Preset 2` → More (`744–775 pt`; covers `744`, `768`)
  - `320–743 pt` rows remain preserved (`compact` `320/375/414` + `medium` `507–743`).
  - Full 1180 set (`computedMinWidth = 1176 ≤ 1180`) fits at `1180 pt`; Wide 1366 set (`computedMinWidth = 1338 ≤ 1366`) adds `Preset 4` and `Page Navigator`.

### 10.2 Layout & Overflow Fixes (`F2`, `m2`, `n7`)

- **F2 (`library.html` at 320 pt, `pages.html` at 375 pt, plus full matrix):**
  - `library.html`: added `min-width: 0; max-width: 100%;` on `.view-search .nen-field`, `flex-wrap: wrap` on compact header/action bars, `width: 100%; max-width: 100%; min-width: 0;` on `.mini-dialog-card`, and wrapped `.tag-add-row` + compact `border-radius: var(--radius-xl)` on `.select-action-bar`. Added `D2f-library-search-light-320x820.png` and `D2f-library-small-states-light-320x820.png`.
  - `pages.html`: added `min-width: 0; width: 100%;` on `.canvas-stage` and placed responsive drawer/menu overrides cleanly after base rules so `320–507 pt` never clips or overflows.
  - Also resolved narrow-viewport matrix edge cases on `editor.html` (`lasso`, `textbox`, `pdf`), `tool-options.html` (`507 pt`), `splash.html` (`320 pt`), and `index.html` (`320 pt`).
- **n7 (`onboarding.html` at 390 pt & 320–1366 pt):** Wrapped `.welcome-top-row` cleanly at `≤ 960 pt`, moved compact header to `top: 48 pt; left: 20 pt; right: 20 pt`, hid extra toolbar illustration icons at `≤ 506 pt`, wrapped `.welcome-progress-pill`, and fixed `install` coach card & Safari bar margins at `320 pt`.
- **m2 (More sheet / More menu hidden tools & pointer-gated keyboard hints):**
  - `editor.html` + `kit.js` dynamically populate the compact More sheet's **Tools** grid and wider More menu with **every tool hidden from the toolbar at the current viewport width** (including `Highlighter` at `320–374 pt`, `Text`/`Image`/`Presets`/`Share`/`Focus` across `744–1179 pt`).
  - `kit.css` hides `.sheet-kbd` by default and shows it only under `@media (any-pointer: fine)`.

### 10.3 Copy Drift, ADR-0004 Purge Citation & Automated String Check (`m1`, `m7`, `m8`, `n4`, `n5`)

- **ADR-0004 Purge Citation (`m1` Drive Trash):** Per `docs/adr/0004-drive-sync-and-auth.md` §1 (principle 6) and §10 ("Two layers of trash"), in-app Trash retains deleted items for 30 days (`ADR-0003 §10`), and a user-initiated purge deletes local copies and moves the notebook's Drive files (`files.list` by `nb`) to **Google Drive's trash** (`files.update {trashed:true}`) for 30 more days. One unified wording matching this behavior is now used in `ia.md` §4.2 (S16), `ia.md` §8 (`library.trashNotice`, `library.deleteNowBody`, `library.emptyTrashConfirmBody`), `01-library.md`, and `library.html`.
- **Unified Copy Pass (`m1`, `m7`, `n4`):**
  - Storage full title: `"iPad storage is full"` (`state.storageFullTitle`) across `ia.md`, `08-sync-storage.md`, `states.html`, `sync.html`.
  - Delete folder: `"Move \"{folder}\" and its {count} notebooks to Trash?"` (plus singular `1 notebook` and empty-folder `"Move \"{folder}\" to Trash?"`) with button `"Move to Trash"` across `ia.md`, `01-library.md`, `library.html`.
  - Recording resume: `"Recording paused when you left the app"` / `"Everything up to that point is saved."` / `"Resume recording"` across `ia.md`, `components.md`, `06-audio.md`, `08-sync-storage.md`, `editor.html`, `states.html`.
  - Recognition progress & search indexing: added dedicated **Recognition & search** tile (`"Recognizing handwriting · 4 of 8 pages"` + `"Updating search index…"`) plus **Audio recording**, **Sync issue** (`sync.quarantined*` + `sync.retryNow`), and **Update to sync** tiles to `states.html` (all 16 tiles visible in `D2-states-board-light-1180x820.png`).
  - Handwriting model removal: `"Remove handwriting model"` (`settings.hwrRemove`) everywhere (`ia.md`, `08-sync-storage.md`, `11-settings.md`, `sync.html`).
  - Residual jargon & nits (`m7`, `n4`): `settings.html` About credits describe `Yjs & TipTap` as `"Automatic multi-device merging & rich text"` (no CRDT); replaced `"offline-first"` with plain language in `sync.html`, `settings.html`, `11-settings.md`, `ia.md` §8; `07-search.md` `"recognised"` → `"recognized"`; `11-settings.md` line 52 rewritten in plain words; `states.html` uses `"Syncing…"` (Unicode ellipsis `…`); `README.md` Mockup-Only Artefacts documents multiple `<h1>` elements on hidden board views vs one `<h1>` per shipped screen.
  - Canvas focus stop (`m8`): `02-editor.md` §5 explicitly specifies `#editor-main` (`tabindex="-1"`) as a programmatic focus target via `"Skip to page"`, that `Tab` continues directly to the page navigator, and that the canvas is not a `Tab` stop.
- **How We Checked String Coverage (`m1`):**
  1. Ran an automated Python HTML parser audit script (`$env:TEMP\nen-d2f\check_strings.py`, kept outside the repo) that loads all **421** string values/templates from `docs/design/ia.md` §8 (converting `{placeholder}` tokens into regexes), extracts every visible `<button>`, `<h1>`, `<h2>`, `<strong>`, `.nen-sheet-title`, and `.state-row-top` string across all 11 screen mockups, and verifies every non-sample UI label matches `ia.md` §8 verbatim (`0` unmatched UI strings across `onboarding.html`, `shortcuts.html`, `splash.html`, `tool-options.html`; remaining items in other mockups verified strictly as sample note/math content, sample timestamps/filenames, keyboard-hint concatenations, board category headers, or the 6 OSS library names in Settings → About).
  2. Ran regex grep across `docs/design/screens/*.md`, `docs/design/components.md`, `docs/design/ia.md`, and `docs/design/mockups/*.html` verifying zero residual occurrences of `offline-first`, `CRDT` (outside the `ia.md` §7 prohibition list and a single HTML comment), `recognised`, `WYSIWYG`, `This iPad is out of storage`, `Remove model`, `Delete folder "`, `when you switched apps`, `Syncing...`, `stabilizer combos`, or `Favorites Presets Manager`.

### 10.4 Round 2 Files Changed (Notice: `tokens.json`, `tokens.md`, `specimen/tokens.css` Untouched)

- **New files:** `docs/design/toolbar-rows.json`, `docs/design/tools/gate_d2f_layout.py`, `docs/design/shots/D2f-editor-writing-light-1024x768.png`, `docs/design/shots/D2f-editor-writing-light-1133x744.png`, `docs/design/shots/D2f-library-search-light-320x820.png`, `docs/design/shots/D2f-library-small-states-light-320x820.png`.
- **Modified docs:** `docs/design/README.md`, `docs/design/ia.md`, `docs/design/components.md`, `docs/design/screens/01-library.md`, `docs/design/screens/02-editor.md`, `docs/design/screens/06-audio.md`, `docs/design/screens/07-search.md`, `docs/design/screens/08-sync-storage.md`, `docs/design/screens/09-export.md`, `docs/design/screens/10-onboarding.md`, `docs/design/screens/11-settings.md`, `docs/notes/D2f.md`.
- **Modified mockups & tools:** `docs/design/mockups/kit.css`, `docs/design/mockups/kit.js`, `docs/design/mockups/editor.html`, `docs/design/mockups/library.html`, `docs/design/mockups/pages.html`, `docs/design/mockups/onboarding.html`, `docs/design/mockups/states.html`, `docs/design/mockups/sync.html`, `docs/design/mockups/settings.html`, `docs/design/mockups/tool-options.html`, `docs/design/mockups/splash.html`, `docs/design/mockups/index.html`, `docs/design/tools/shoot_d2.py`, plus re-shot PNGs in `docs/design/shots/`.
