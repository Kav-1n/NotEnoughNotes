# D4b — D4 apply part B: Library shell and flush sidebar

- **Branch:** `Kav-1n/d4b-library` (base `9a13438`, head of `Kav-1n/d4a-tokens` post-CP-19)
- **Date:** 2026-12-09 (UTC)
- **Builder:** Antigravity (Gemini 4 Neon)
- **Status:** Fix round 2 complete (ready for re-check 2 by Claude Opus 5.5, `reviews/D4b-review.md`)

## Outcome

Applied direction 3 ("Tldraw Ink", lavender accent) to the Library shell, overlays, and status host:
- Converted the pinned Library sidebar (`>= 1024 pt`) into a flush, full-height (`100dvh`), square, unshadowed
  docked column with a `1px solid var(--border-subtle)` inline-end hairline divider (`2px solid var(--glass-hc-border)`
  in high contrast), keeping the `< 1024 pt` overlay drawer unchanged and giving `.sidebarNav` the drawer's padding
  so the lockup clears the `72x44 pt` window controls (Ruling 13).
- Dropped `var(--glass-inner-highlight)` from `installHint.module.css` `.card`'s shadow list so the flat material
  renders cleanly.
- Fixed all 7 undefined CSS custom properties in `SmartViews.module.css` (Deliverable 5, Ruling 16).
- Fixed dark pressed `.menuShortcut` contrast in `Overlays.module.css` (`--text-secondary`, 6.08:1 light / 6.21:1 dark;
  D4a review Issue 6, first half).
- Fixed T9a P3 in `StatusHost.module.css` using pure CSS `:has()` so safety banners dock at the bottom on Library
  screens (and clear the pinned sidebar column) without covering any Library header control at any width, while leaving
  the editor's banner position untouched.
- Added `e2e/d4b-library.spec.ts` covering flush sidebar, drawer, opaque menus, SmartViews tokens, HC/RT, WCAG 2.2 AA
  axe in light/dark landscape/portrait, and T9a P3 header/sidebar/drawer/focus/toast/Settings clearance.
- Zero icon, glyph, string, token, TSX logic, model, storage, or sync changes (invariant D4).

## Files Changed (Initial Round)

All 7 files are inside `docs/task-specs/D4b.md` Allowed paths:

- **Commit 1 (`e1fb89f`):** `style(library): apply D4b flush sidebar, opaque menu contrast, SmartViews tokens, and
  StatusHost placement`
  - `src/app/library/Library.module.css`
  - `src/app/pwa/installHint.module.css`
  - `src/app/library/smartViews/SmartViews.module.css`
  - `src/ui/overlays/Overlays.module.css`
  - `src/app/status/StatusHost.module.css`
- **Commit 2 (`d897c0b`):** `test(e2e): add D4b library flush sidebar, opaque menus, SmartViews tokens, HC/RT, axe,
  and StatusHost E2E suite`
  - `e2e/d4b-library.spec.ts` (new, 7 tests initially; expanded to 10 tests in fix round 1)
- **Commit 3 (`7d0a11f`):** `docs(notes): add D4b hand-off note`
  - `docs/notes/D4b.md`

## Changed Selectors (Initial Round: 16 selectors across 5 CSS modules)

| # | File | Selector | Old → New |
|---|---|---|---|
| 1 | `src/app/library/Library.module.css` | `.sidebar` | `inset-block-start: calc(var(--size-window-controls-h) + var(--space-2))` → `0`; `block-size: calc(100dvh - ...)` → `100dvh`; `margin-block` / `margin-inline-start` → `margin: 0`; `border-radius: var(--radius-xl)` → `0`; `border: var(--glass-border)` → `border: 0; border-inline-end: 1px solid var(--border-subtle)`; `box-shadow: var(--shadow-glass)` → `none` |
| 2 | `src/app/library/Library.module.css` | `.sidebarNav` | `padding: var(--space-4)` → `padding-block-start: calc(var(--size-window-controls-h) + var(--space-2)); padding-block-end: var(--size-bottom-safe-min); padding-inline: var(--size-edge-band)` (same padding in pinned and drawer states, Ruling 13) |
| 3 | `src/app/library/Library.module.css` | `@media (prefers-contrast: more) .shell[data-sidebar='pinned'] .sidebar` | *(new)* `border-inline-end: 2px solid var(--glass-hc-border)` (Ruling 15; leaves drawer unchanged) |
| 4 | `src/app/library/Library.module.css` | `:root[data-contrast='more'] .shell[data-sidebar='pinned'] .sidebar` | *(new)* `border-inline-end: 2px solid var(--glass-hc-border)` (Ruling 15; leaves drawer unchanged) |
| 5 | `src/app/pwa/installHint.module.css` | `.card` | `box-shadow: var(--shadow-lg), var(--glass-inner-highlight)` → `box-shadow: var(--shadow-lg)` |
| 6 | `src/app/library/smartViews/SmartViews.module.css` | `.rowLink` | `transition: background var(--dur-fast) var(--ease-standard)` → `transition: background var(--motion-micro-duration) var(--motion-micro-ease)` |
| 7 | `src/app/library/smartViews/SmartViews.module.css` | `.groupLabel` | `font-size: var(--text-subheadline); font-weight: var(--weight-medium)` → `font-size: var(--text-subhead-size); font-weight: var(--font-weight-medium)` |
| 8 | `src/app/library/smartViews/SmartViews.module.css` | `.dateInput` | `border: 1px solid var(--border-default)` → `border: 1px solid var(--border-control)` (Ruling 16, WCAG 1.4.11) |
| 9 | `src/app/library/smartViews/SmartViews.module.css` | `.hint` | `font-size: var(--text-footnote)` → `font-size: var(--text-footnote-size)` |
| 10 | `src/app/library/smartViews/SmartViews.module.css` | `.error` | `font-size: var(--text-footnote)` → `font-size: var(--text-footnote-size)` |
| 11 | `src/app/library/smartViews/SmartViews.module.css` | `.footerCount` | `font-size: var(--text-footnote)` → `font-size: var(--text-footnote-size)` |
| 12 | `src/app/library/smartViews/SmartViews.module.css` | `.filterPill` | `border-radius: var(--radius-pill)` → `border-radius: var(--radius-full)` |
| 13 | `src/ui/overlays/Overlays.module.css` | `.menuItem:active:not(:disabled) .menuShortcut` | *(added alongside `.menuItemActive .menuShortcut`)* `color: var(--text-secondary)` (D4a review Issue 6: fixes dark 4.13:1 → 6.21:1 on `--bg-pressed`) |
| 14 | `src/app/status/StatusHost.module.css` | `:root:has([data-base-outlet] :global(#main-content)) .host` | *(new, T9a P3)* `inset-block-start: auto; inset-block-end: max(env(safe-area-inset-bottom, var(--space-0)), var(--size-bottom-safe-min))` (docks Library safety banners at bottom so they never cover the Library header; editor `#nen-main` unaffected) |
| 15 | `src/app/status/StatusHost.module.css` | `:root:has([data-base-outlet] [data-sidebar='pinned']) .host` | *(new, T9a P3)* `inset-inline-start: calc(var(--size-sidebar-regular) + var(--size-edge-band))` (keeps banner over main column so it never overlaps pinned sidebar footer controls) |
| 16 | `src/app/status/StatusHost.module.css` | `:root[data-width='wide']:has([data-base-outlet] [data-sidebar='pinned']) .host` | *(new, T9a P3)* `inset-inline-start: calc(var(--size-sidebar-wide) + var(--size-edge-band))` |

Audit of all other allowed CSS modules (`App`, `LibraryRootHeader`, `BootFailureScreen`, `Splash`, `SettingsRows`,
`ShortcutOverlay`, `WelcomeOverlay`, `GestureTestPad`, `Settings`, `SyncSettings`, `Sp1Page`, `SyncUi`,
`BackupExportFooterButton`, `Versions`, `Wordmark`, `LibraryCoverThumbnail`): zero hardcoded colour, radius, or shadow
literals duplicating old tokens, and zero module-local icon-only buttons using `--radius-full`.

## Decisions & Deliberate Deviations

- **Lockup offset (Ruling 13):** Measured on `library-light-1180x820.png` (both 2360x1640 @ 2x): the brand mark tile
  sits at `52.0 pt` from the top of the viewport in `.shots/D4/after-d4b/library-light-1180x820.png` vs `17.0 pt` in
  the approved shot (`ui-directions/.shots/D4/tldraw-ink-lavender/library-light-1180x820.png`) — a vertical offset of
  **`+35.0 pt`** (`calc(var(--size-window-controls-h) + var(--space-2))` = `52px` vs `var(--space-4)` = `16px`). This
  is a deliberate deviation per Ruling 13 so the lockup clears the `72x44 pt` iPadOS window controls (R10).
- **Library gutter (D4a review Issue 10):** Kept **`--size-edge-band` (`20px`)** on `.main` (`Library.module.css:22`)
  and `.header[data-pinned='true']` / `.header` (`LibraryRootHeader.module.css:5,14`). Reason: `.main`, `.header`, and
  R10's `EDGE_BAND_PX = 20` already align on `--size-edge-band` across every width class (320-1366 pt), keeping the
  header title and main grid left-aligned with zero layout churn. **Proposal for coordinator:** update
  `docs/design/screens/01-library.md:20-21` to `padding: 20 pt 20 pt 0 308 pt` (`wide`, 288 + 20) and
  `padding: 20 pt 20 pt 0 288 pt` (`expanded`, 268 + 20).
- **Toast corner radius & width:** Preserved B8's `031c967` `.toast` rule (`--radius-lg`, edge-band insets,
  `max-content`, non-shrinking icon) and `--nen-editor-bottom-clearance` runtime variable in `Overlays.module.css`.
- **Existing E2E assertions edited (Ruling 12):** **None (0).** Every existing Library, Smart Views, shell, PWA, and U1
  spec passed unedited.

## `KNOWN_UNDEFINED` Entries Fixed (Deliverable 5)

All 7 entries in `src/app/library/smartViews/SmartViews.module.css` are fixed (`src/design/cssVars.test.ts` passes
unedited):
1. `--dur-fast` -> `--motion-micro-duration` (`.rowLink`)
2. `--ease-standard` -> `--motion-micro-ease` (`.rowLink`)
3. `--text-subheadline` -> `--text-subhead-size` (`.groupLabel`)
4. `--weight-medium` -> `--font-weight-medium` (`.groupLabel`)
5. `--border-default` -> `--border-control` (`.dateInput`)
6. `--text-footnote` -> `--text-footnote-size` (`.hint`, `.error`, `.footerCount`)
7. `--radius-pill` -> `--radius-full` (`.filterPill`)

Verification greps on `e1fb89f` / `d897c0b`:
- Old SmartViews token names under `src/app src/ui/overlays src/ui/brand` -> **0 hits (empty output)**
- `--glass-inner-highlight` under `src/app src/ui/overlays src/ui/brand` -> **0 hits (empty output)**

## `KNOWN_ISSUES` Dispositions (file not edited)

- **"(U1, D4) Text under an open menu shows faintly through the glass material":** **Addressed (propose Resolved in
  D4d).** Proven in `e2e/d4b-library.spec.ts` (`[LIB-2]`, `[SET-1]`): both the Library options menu and notebook card
  menu compute opaque `rgb(...)` backgrounds (`alpha = 1`), `backdrop-filter: none`, and `10px` radius in light, dark,
  high contrast, and reduced transparency.
- **"(U1, Q2) Every toast is capped at about 50vw":** **Fixed by B8 `031c967`, verified in D4b.** Preserved B8's
  `031c967` `.toast` rule. Verified visually on a real long Trash-restore toast (`"Restored to Library because its
  folder was deleted"`): at `320 pt` the toast measures `280.0 px` (`87.5% vw`, exact `100vw - 2 x 20px` edge bands,
  clean 2-line wrap, `51.8 px` tall); at `507 pt` it measures `393.8 px` (`77.7% vw`, centered, single-line `44 px`
  tall). Ready to close.
- **"(U2, D4c) Preset 2 and 3 truncating in More at 200% text"** (6ch floor in `Overlays.module.css`): **Unchanged**
  (out of scope in D4b; `.menuItemLeadWithDetail` / `.menuItemLabelTruncate` untouched).
- **"(U2, overlays) .sheetBodyDense":** **Unchanged** (out of scope in D4b; rule untouched).

## Bundle Numbers (vs D4a Post-CP-19)

Measured via `npm run build && npm run check:bundle` (identical on `d897c0b` and fix-round-1 `8aef783`):

| Metric | D4a post-CP-19 (`d7ba0fc`) | D4b (`d897c0b` & `8aef783`) | Delta | Limit | Status |
|---|---:|---:|---:|---:|---|
| Initial JS (library entry, gzip) | `192.8 KB` | `192.8 KB` | `+0.0 KB` | `<= 200.0 KB` (delta `<= +1.0 KB`) | PASS |
| Editor chunk JS (gzip) | `223.4 KB` | `223.4 KB` | `+0.0 KB` | `<= 250.0 KB` | PASS |
| Precache raw total (383 files) | `9.89 MB` | `9.89 MB` | `+0.00 MB` | `<= 12.00 MB` | PASS |

## Initial Round Commands & Verification Results (`d897c0b`)

All local checks ran sequentially in the foreground under `nice -n 10` on `d897c0b` (`E2E_PORT=5911`, `E2E_WORKERS=2`):

1. Deliverable 5 greps -> **PASS** (both empty)
2. `check-changed.sh -b 9a13438 -V` -> **PASS** (Prettier, ESLint `--cache`, 4/4 incremental `tsc` projects)
3. `npx vitest run src/design --maxWorkers=2` -> **PASS** (`2 passed (2)`: `cssVars.test.ts` unedited,
   `frozenPalette.test.ts`)
4. `npm run build:e2e` -> **PASS** (`precache 408 entries (10165.75 KiB)`)
5. Playwright `chromium-landscape` (one spec per command):
   - `e2e/d4b-library.spec.ts` -> **PASS** (`7 passed`, 29.3s)
   - `e2e/library-layout.spec.ts` -> **PASS** (`3 passed`, 24.8s)
   - `e2e/library-core.spec.ts` -> **PASS** (`18 passed`, 30.2s)
   - `e2e/b9b-smart-views.spec.ts` -> **PASS** (`2 passed`, 16.1s)
   - `e2e/u1-geometry.spec.ts` -> **PASS** (`5 passed`, 21.0s)
   - `e2e/u1-a11y-and-shell.spec.ts` -> **PASS** (`13 passed`, 1.7m)
6. Playwright WebKit (one spec and one project per command):
   - `e2e/d4b-library.spec.ts --project=webkit-landscape` -> **PASS** (`7 passed`, 1.2m)
   - `e2e/library-layout.spec.ts --project=webkit-slim` -> **PASS** (`3 passed`, 38.1s)
   - `e2e/library-layout.spec.ts --project=webkit-split` -> **PASS** (`3 passed`, 39.0s)
   - `e2e/u1-geometry.spec.ts --project=webkit-slim` -> **PASS** (`1 passed`, 6.2s)
   - `e2e/u1-geometry.spec.ts --project=webkit-split` -> **PASS** (`1 passed`, 6.3s)
7. `D4_SHOTS=after-d4b npx playwright test e2e/d4-shots.spec.ts --project=chromium-landscape` -> **PASS** (`1 passed`,
   20.6s; 11 PNGs)

### Queued CI Gate (Two Parts on `d897c0b`)

- **Part 1 — Ticket 14 (11 pre-E2E stages; log `d4b-library-20261209-065857.log`):**
  - `format:check`, `lint`, `typecheck` (4/4), `tokens:check` (320/320), `test:coverage` (368 files, 4358 passed, 1
    skipped), `build`, `check:dist` (387 files), `check:bundle` (192.8 / 223.4 KB, 9.89 MB), `check:deps` (597
    packages), `audit`, `build:e2e` -> **ALL 11 PASS**.
  - *Abort cause before Playwright started:* a leftover `vite preview` child process (PID `1584097`) from the temporary
    toast-shot script was still bound to port 5911 (`Error: http://localhost:5911/ is already used`). Killed PID
    `1584097`, verified port 5911 free, and received coordinator approval to queue only the remaining Playwright step
    with no rebuild.
- **Part 2 — Ticket 20 (`npx playwright test --project=chromium-landscape`; log `d4b-library-20261209-072627.log`):**
  - Result: **`322 passed, 16 skipped, 1 failed (16.2m)`**
  - Gate tail:
    ```text
      1 failed
        [chromium-landscape] › e2e/gestures-keyboard.spec.ts:208:1 › [GEST-4][HIST-1] ⌘Z undoes and ⇧⌘Z redoes on the canvas; a native text field keeps its own undo
      16 skipped
      322 passed (16.2m)
    ```
  - **Non-D4b failure on base (not fixed, per coordinator ruling):** `e2e/gestures-keyboard.spec.ts:208` timed out at
    `:220` waiting for `Undid stroke` on the editor canvas after `Cmd+Z` (pre-existing editor failure fixed test-only
    on train 10 in `39c21b5`). Every Library, shell, pwa-shell, settings, sync, search, PDF, audio, text, elements, u1,
    u2, d4a, and d4b test passed.

## Screenshots Inspected (Initial Round)

- **`.shots/D4/after-d4b/`** (11 PNGs, all opened and inspected against `after-d4a-cp19/`, `before/`, and
  `tldraw-ink-lavender/`):
  - `library-light-1180x820.png`, `library-dark-1180x820.png`, `library-light-1024x768.png`: flush full-height pinned
    sidebar with crisp `1px` inline-end hairline divider, zero shadow, square corners, lockup cleanly clearing top-left
    window controls (`+35.0 pt` vs approved shot), crisp `10px` cards and folder tiles, legible light and dark palettes.
  - `library-light-820x1180.png`, `library-drawer-light-820x1180.png`: portrait header and unchanged square overlay
    drawer over neutral scrim.
  - `sheet-light-1180x820.png`, `sheet-dark-1180x820.png`: opaque `10px` New Notebook sheet with crisp borders and
    focus ring over flush sidebar.
  - `editor-light-1180x820.png`, `editor-dark-1180x820.png`, `editor-light-320x800.png`,
    `tool-options-light-1180x820.png`: unchanged from `after-d4a-cp19/` (editor chrome is D4c).
- **`.shots/D4b/toast-320.png` and `.shots/D4b/toast-507.png`** (both opened and inspected): long Trash-restore toast
  uses `87.5% vw` at `320 pt` (clean 2-line wrap between 20 pt edge bands) and `77.7% vw` at `507 pt` (single-line
  centered), with non-shrinking icon and `10px` radius.

## Feature -> Test Table

| PRD ID | Unit / Static Test | E2E Test (`e2e/d4b-library.spec.ts` + existing) | Screenshots |
|---|---|---|---|
| `LIB-1` | none (CSS only) | `[LIB-1] pinned sidebar is flush and full height at 1366, 1180 and 1024 pt in light and dark`; `[LIB-1] below 1024 pt the sidebar is the unchanged drawer at 820, 507 and 320 pt`; `e2e/library-layout.spec.ts` | `.shots/D4/after-d4b/library-{light,dark}-1180x820.png`, `library-light-1024x768.png`, `library-{light,drawer-light}-820x1180.png` |
| `LIB-2` | none (CSS only) | `[LIB-2] notebook card menu and Library options menu are opaque with no backdrop in light and dark`; `e2e/library-core.spec.ts` | `.shots/D4/after-d4b/sheet-{light,dark}-1180x820.png` |
| `LIB-5` | none (CSS only) | `[LIB-5] smart-view rows, date field and filter pills compute declared tokens`; `e2e/b9b-smart-views.spec.ts` | — |
| `SET-1` | none (CSS only) | `[SET-1] high contrast and reduced transparency keep the flush divider and opaque menus`; `e2e/u1-a11y-and-shell.spec.ts` | — |
| `APP-1` / `SET-2` | none (CSS only) | `[APP-1][SET-2] Library, sheet, menus and sync settings pass axe in light and dark`; `[APP-1] docked banner clears header, pinned sidebar, drawer and sits at bottom offset`; `[APP-1] docked banner reserves band so focus and last row stay clear in grid, Trash and Settings`; `[APP-1] Trash-restore toast stacks above the docked banner at 320, 820 and 1180 pt`; `[APP-1] install hint shadow uses --shadow-lg and pressed menu shortcut uses --text-secondary`; `e2e/pwa-shell.spec.ts` | `.shots/D4b/toast-{320,507}.png`, `.shots/D4b-fix1/banner-clear-{light,dark}-{320x800,820x1180,1180x820}.png` |

## Done Checklist

- [x] PRD acceptance criteria for my features are tests, and they pass
- [x] Plugged in only through registries, actions and `install(deps)`; no forbidden imports (CSS + E2E only)
- [x] Every gesture- or shortcut-bound action has a visible control
- [x] All strings in the catalog; no placeholder content
- [x] Writes through accessors/DocStore with origins; one undo step per operation (invariant D4 untouched)
- [x] Background work on scheduler lanes; nothing during contact; lazy loading keeps bundle budgets (+0.0 KB)
- [x] Light/dark, 320-1366 pt, finger/Pencil/mouse/keyboard checked; screenshots inspected
- [x] axe clean in both themes; reduced motion and transparency respected
- [x] Any glyph I drew follows `iconography.md` §0 (no glyphs drawn or changed)
- [x] Queued CI gate completed (all 11 pre-E2E stages green in ticket 14; 322/323 `chromium-landscape` E2E passed in
      ticket 20, with 1 pre-existing non-D4b failure in `e2e/gestures-keyboard.spec.ts:208` listed above)

---

## Fix round 1 (2026-12-09)

Addressed `docs/notes/D4b-review.md` (`c3fe0b4`): fixed the **1 major** (Issue 1), all **8 minors** (Issues 2-9), and
**6 nits** (Nits 10, 11, 12, 14, 15, 16). Nit 13 (Ruling 13's lockup figure) is coordinator-owned; the out-of-scope
`src/design/tokens.css` high-contrast-vs-system-dark specificity bug is recorded under Follow-ups below.

### Fix Round 1 Commits (Since `c3fe0b4`)

1. **`df819c3`** — `fix(library): reserve docked banner band for Library, toast, and Settings; drop duplicate drawer
   nav rule`
   - `src/app/status/StatusHost.module.css`: added `--nen-status-band` on `:root:has(.host):has([data-base-outlet]
     :global(#main-content))` (sized per width class from the tallest banner variant: `74px` default, `130px` medium,
     `167px` compact, plus `max(env(safe-area-inset-bottom, var(--space-0)), var(--size-bottom-safe-min))` +
     `var(--space-4)`), drove `:root` `scroll-padding-block-end` and `#main-content` `padding-block-end` (Issue 1),
     and shortened the `:27` comment (Nit 11).
   - `src/ui/overlays/Overlays.module.css`: stacked `.toast` above `--nen-status-band` using
     `inset-block-end: max(calc(...), var(--nen-status-band, 0px))` (Issue 7).
   - `src/app/settings/Settings.module.css`: reserved `--nen-status-band` at the end of `.detailBody`
     (`padding-block-end: calc(var(--space-5) + var(--nen-status-band, 0px))` and
     `scroll-padding-block-end: var(--nen-status-band, 0px)`) (Issue 8).
   - `src/app/library/Library.module.css`: deleted the duplicate `.drawerScrim .sidebarNav` rule (Issue 9).
2. **`8aef783`** — `test(e2e): extend D4b library suite for banner band, HC media, drawer, SmartViews, toast, Settings,
   and shortcut/shadow` (Issues 1-8, Nits 12 & 14).
3. **`d8bfb1a`** — `test(e2e): re-show update banner after hash navigation on WebKit in D4b suite`.
4. **`e8be6c0`** — `test(e2e): wait for app ready before re-showing banner on WebKit`.
5. **`9f2b16f`** — `test(e2e): settle animations and async WebKit focus-scroll in D4b suite`.
6. **`bc1967f`** — `test(e2e): assert pinned banner host starts right of pinned sidebar` (kills Row 16).
7. **Note commit** — `docs(notes): update D4b note for fix round 1 and wrap long lines` (Nits 10, 15, 16 + this
   section).

### Banner Variant Height Table (Measured Across All 6 Widths x 2 Themes)

Measured via Playwright Chromium against `dist-e2e/` (`window.__nen.status.getState()`) for all four `SafetyBanner`
variants. Heights were identical in light and dark at every width (`cantSave` is the tallest everywhere):

| Width (pt) | Width Class | `cantSave` | `anotherTab` | `storageAlmostFull` | `updateReady` | Tallest | `--nen-status-band` (`24 + max + 16`) |
|---:|---|---:|---:|---:|---:|---:|---:|
| `320` | `compact` | `167 px` | `149 px` | `112 px` | `130 px` | `167 px` | `207 px` |
| `507` | `medium` | `130 px` | `62 px` | `94 px` | `74 px` | `130 px` | `170 px` |
| `820` | `regular` | `74 px` | `62 px` | `62 px` | `62 px` | `74 px` | `114 px` |
| `1024` | `expanded` | `74 px` | `62 px` | `62 px` | `62 px` | `74 px` | `114 px` |
| `1180` | `expanded` | `74 px` | `62 px` | `62 px` | `62 px` | `74 px` | `114 px` |
| `1366` | `wide` | `74 px` | `62 px` | `62 px` | `62 px` | `74 px` | `114 px` |

### Fix Round 1 Verification Results

All light checks ran in the foreground, one at a time, under `nice -n 10` and `timeout`, with port 5911 verified free
before each E2E run:

1. `check-changed.sh -b c3fe0b4 -V` (on `bc1967f`) -> **PASS** (Prettier, ESLint `--cache`, 4/4 incremental `tsc`)
2. `npx vitest run src/design --maxWorkers=2` (on `8aef783`) -> **PASS** (`2 passed (2)`: `cssVars.test.ts` accepts
   `--nen-status-band` unedited, `frozenPalette.test.ts` green)
3. `npm run build && npm run check:bundle` (on `8aef783`) -> **PASS** (`192.8 KB` library entry gz, `223.4 KB` editor
   chunk gz, `9.89 MB` precache across 383 files; `+0.0 KB` vs D4a)
4. `npm run build:e2e` (on `df819c3` CSS, unchanged through `bc1967f`) -> **PASS** (`precache 408 entries`)
5. `e2e/d4b-library.spec.ts --project=chromium-landscape` (on `9f2b16f` + `clears header` on `bc1967f`) -> **PASS**
   (`10 passed`, 43.9s; `clears header` 1/1, 6.0s)
6. `e2e/d4b-library.spec.ts --project=webkit-landscape` (on `9f2b16f`) -> **PASS** (`10 passed`, 1.4m)
7. `e2e/d4b-library.spec.ts --project=webkit-portrait` (on `9f2b16f`) -> **PASS** (`10 passed`, 1.1m)
8. `e2e/library-layout.spec.ts --project=chromium-landscape` (on `8aef783`) -> **PASS** (`3 passed`, 26.6s)
9. `e2e/b13/settings.spec.ts --project=chromium-landscape` (on `d8bfb1a`) -> **PASS** (`7 passed`, 45.0s)
10. `LC_ALL=C.UTF-8 awk 'length>120 && !/^\|/' docs/notes/D4b.md` -> **PASS** (0 prose lines > 120 chars; only `:169`
    exceeds 120, verbatim Playwright output inside a `text` fence)

### Failure-Proof Table (Ran in `/tmp/nen-d4b-fp`, Never in Worktree)

Every previously-green row from `D4b-review.md` plus the three new fix-round rows ran on `chromium-landscape` with
`--retries=0` inside `/tmp/nen-d4b-fp` (`git archive HEAD` + `cp -al node_modules`), deleted immediately after:

| Row | Requirement | Mutation | Result | Failing Assertion |
|---|---|---|---|---|
| 3 | Flush start edge | `Library.module.css` `.sidebar` `margin: 0` -> `0 0 0 var(--size-edge-band)` | **FAIL** | `:279` `Math.abs(info.left) <= 1` (received `20`) |
| 5 | Nav top clearance | `Library.module.css` `.sidebarNav` `padding-block-start` -> `var(--space-4)` | **FAIL** | `:282` `navPaddingTop` toBe `'52px'` (received `'16px'`) |
| 9 | HC divider media query | Delete `@media (prefers-contrast: more)` block in `Library.module.css` | **FAIL** | `:524` `borderRightWidth` toBe `'2px'` (received `'1px'`) |
| 12b | Footnote `.hint` | `SmartViews.module.css` `.hint` `--text-footnote-size` -> `--text-footnote` | **FAIL** | `:422` `hintSize` toBe `'13px'` (received `'17px'`) |
| 12c | Footnote `.error` | `SmartViews.module.css` `.error` `--text-footnote-size` -> `--text-footnote` | **FAIL** | `:461` `errorSize` toBe `'13px'` (received `'17px'`) |
| 16 | Banner clears pinned sidebar | Delete pinned sidebar rules in `StatusHost.module.css` | **FAIL** | `:640` `banner host overlaps pinned sidebar at 1180` (expected `>= 268`, received `20`) |
| O2 | Drawer surface | `.drawerScrim .sidebar` `background` -> `transparent` | **FAIL** | `:331` `drawerStyle.backgroundColor` toBe `'rgb(252, 252, 252)'` (received `'rgba(0, 0, 0, 0)'`) |
| O3 | Banner dock position | `StatusHost.module.css` `inset-block-end` -> `40vh` | **FAIL** | `:617` bottom gap toBe `24` (received `472`) |
| Band | Library banner band | Remove `#main-content` `padding-block-end` & `:root` `scroll-padding-block-end` | **FAIL** | `:750` `last row covered on ./#/ at 320` (expected `<= 647.02`, received `759.89`; `:739` prior to commit `bc1967f`) |
| Toast | Toast stacks above banner | Replace `var(--nen-status-band, 0px)` with `0px` in `Overlays.module.css` `.toast` | **FAIL** | `:893` `toast overlaps banner at 320` (expected `<= 647.02`, received `724`) |
| Settings | `.detailBody` band | Remove `var(--nen-status-band, 0px)` from `Settings.module.css` `.detailBody` | **FAIL** | `:831` `padBottom > 80` (received `20`) |

### Train 11 Seam with T10a (`Kav-1n/t10a-toasts` at `11f15a7`)

- Built a merged tree with `git merge-tree --write-tree Kav-1n/d4b-library Kav-1n/t10a-toasts` ->
  **`cbf1d34c013f404492fb8c0bd1d0c94b9b4e85bd`** (exit 0, zero conflicts).
- Archived into `/tmp/nen-d4b-t10a` with hard-linked `node_modules`, ran `npm run build:e2e`, and ran both suites on
  `chromium-landscape` (`E2E_PORT=5911`, `E2E_WORKERS=2`):
  - `e2e/d4b-library.spec.ts` -> **PASS** (`10 passed`, 22.5s) — banner band, toast stacking, Settings `.detailBody`,
    and pinned sidebar clearance all hold with T10a's `NotificationsRegion` wrapper.
  - `e2e/t10a-notifications.spec.ts` -> **PASS** (`3 passed`, 17.8s) — Notifications landmark mounts/unmounts cleanly
    with zero axe violations in light and dark.
- Deleted `/tmp/nen-d4b-t10a` cleanly.

### Fix Round 1 Screenshots Inspected

All 6 PNGs in `.shots/D4b-fix1/` were opened and visually inspected:
- `banner-clear-light-320x800.png`, `banner-clear-dark-320x800.png`: at maximum scroll, the last card (`Welcome to
  NotEnoughNotes`) sits cleanly above the docked `Update ready` banner with clear vertical separation.
- `banner-clear-light-820x1180.png`, `banner-clear-dark-820x1180.png`: last card row sits completely clear above the
  banner.
- `banner-clear-light-1180x820.png`, `banner-clear-dark-1180x820.png`: last card row sits clear above the banner, and
  the banner is centered over the main column completely clear of the pinned sidebar footer (`Turn on sync`,
  `Settings`).

### Follow-Ups

- **Dynamic banner height (`D4d`):** Replace the per-width-class CSS height constants (`74px` / `130px` / `167px`) with
  a `ResizeObserver`-published custom property from `StatusHost.tsx` (matching `--nen-editor-bottom-clearance`), once
  T10a merges so there is no `StatusHost.tsx` collision.
- **High-contrast / reduced-transparency specificity under system dark (`D4d` or token round; out of scope for D4b):**
  In `src/design/tokens.css`, the `@media (prefers-contrast: more)` block (`:641-655`, specificity `0,1,0`) loses to
  `@media (prefers-color-scheme: dark)` `:root:not([data-theme='light'])` (`:343-417`, `0,2,0`), and the RT block
  (`:619-629`) shares the same specificity. Raise the HC/RT selectors in `scripts/tokens.ts` / `tokens.css` so HC and RT
  tokens win under system dark.

---

## Fix round 2 (2026-12-09)

Addressed `docs/notes/D4b-review.md` "Re-check 1" (`51ada38`): fixed **Issue 1** (major, R13 large-text band scaling in
Chromium and WebKit), **Minor 17** (12-case large-text `"Can't save"` band matrix, full `#main-content` Tab traversal,
and 150 % Settings/toast checks), and **Nit 18** (`:750` Band line citation and `:169` verbatim fence note above).

### Fix Round 2 Commits (Since `51ada38`)

1. **`7a56f89`** — `fix(library): scale docked banner band in rem with em root scroll-padding for R13 large text`
   - Replaced `src/app/status/StatusHost.module.css:36-57` with the reviewer's proven block (unchanged; `#main-content`
     rule at `:59-61` kept): px floors `74px` / `130px` / `167px`, rem line terms `6.5` / `8.2` / `12.5` (and `10`
     with `data-large-text`, `13.5` with `data-large-text` at `compact`), and `:root` `scroll-padding-block-end`
     computed in `em` because Playwright's WebKit resolves `rem` on `:root` against `16px` rather than `:root`'s own
     font size while descendants (`#main-content`, `.toast`, `.detailBody`) read `--nen-status-band` in `rem`.
2. **`2ad0fe0`** — `test(e2e): add 12-case large-text Can't save band matrix, full main Tab traversal, and 150%
   Settings/toast checks`
3. **`d5017bc`** — `test(e2e): trigger Can't save banner after Trash Restore flush in toast-overlap check`
4. **Note commit** — `docs(notes): record D4b fix round 2 and fix Nit 18`

### Case Matrix Covered by `e2e/d4b-library.spec.ts`

- **Grid (`#/`) & Trash (`#/trash`) with `"Can't save"` (`40` notebooks on `#/`, `12` in Trash; full `#main-content`
  Tab traversal + last row at max scroll; `data-large-text` asserted present from `150 %` and absent below):**
  - `compact` (`320x800`): `100 %`, `125 %`, `150 %`, `200 %`
  - `medium` (`600x900`): `150 %`, `160 %`, `200 %`
  - `regular` (`820x1180`): `145 %`, `150 %`, `200 %`
  - `expanded` (`1180x820`): `150 %`, `200 %`
- **Settings `.detailBody` band (`#/settings/sync` with `"Can't save"`):** `820x1180` at `100 %` and `150 %`,
  `1180x820` at `100 %`.
- **Toast stacking over banner (`#/trash` restore toast):** `320x800` (`100 %`), `820x1180` (`100 %` and `150 %` with
  `"Can't save"`), `1180x820` (`100 %`).

### Fix Round 2 Verification Results (Head `d5017bc`, Foreground Under `nice -n 10`)

1. `check-changed.sh -b 51ada38 -V` -> **PASS** (Prettier, ESLint `--cache`, 4/4 incremental `tsc`)
2. `npx vitest run src/design --maxWorkers=2` -> **PASS** (`2 passed (2)`: `cssVars.test.ts`, `frozenPalette.test.ts`)
3. `npm run build && npm run check:bundle` -> **PASS** (`192.8 KB` library / `223.4 KB` editor / `9.89 MB` precache,
   `+0.0 KB` vs D4a)
4. `npm run build:e2e` -> **PASS** (`precache 408 entries`)
5. `e2e/d4b-library.spec.ts --project=chromium-landscape` -> **PASS** (`10 passed`, 37.4s)
6. `e2e/d4b-library.spec.ts --project=webkit-landscape` -> **PASS** (`10 passed`, 53.5s)
7. `e2e/d4b-library.spec.ts --project=webkit-portrait` -> **PASS** (`10 passed`, 1.0m)
8. `e2e/library-layout.spec.ts --project=chromium-landscape` -> **PASS** (`3 passed`, 13.1s)
9. `e2e/b13/settings.spec.ts --project=chromium-landscape` -> **PASS** (`7 passed`, 28.3s)

### Failure-Proof Table (Fix Round 2; `/tmp/nen-d4b-fp2`, `--retries=0`)

| Row | Mutation | Engine | Result | Failing Assertion |
|---|---|---|---|---|
| (a) | Shipped px block from `51ada38` | Chromium | **FAIL** | `:794` `last row covered on ./#/ 320x800 @ 125%` (`<= 535.94`, received `592.56`) |
| (a) | Shipped px block from `51ada38` | WebKit | **FAIL** | `:794` `last row covered on ./#/ 320x800 @ 125%` (`<= 534.94`, received `592.56`) |
| (b) | Reviewer's R2 (`167px -> 130px` on `51ada38` px block) | Chromium | **FAIL** | `:794` `last row covered on ./#/ 320x800 @ 100%` (proves 100 % `Can't save` catches R2; on `d5017bc` `12.5rem = 200px` already exceeds `167px` at 100 %) |
| (c) | `:root` `scroll-padding-block-end: var(--nen-status-band)` (`rem`) | WebKit | **FAIL** | `:853` `focused control intersects banner on ./#/ 320x800 @ 125% (step 6)` |
| (d) | Base line term `6.5 -> 4.7` | Chromium | **FAIL** | `:794` `last row covered on ./#/ 820x1180 @ 145%` (`<= 1005.91`, received `1031.27`) |

### Train 12 Seam (Merged with `Kav-1n/train-11` at `0818570`)

- `git merge-tree --write-tree Kav-1n/d4b-library Kav-1n/train-11` -> **`b3c341e1620ab1eee814b1c373d2c5f2b65e0c31`**
  (exit 0, zero conflicts).
- Archived into `/tmp/nen-d4b-t11` with hard-linked `node_modules`, built `dist-e2e/`, and ran on `chromium-landscape`
  (`E2E_PORT=5911`, `E2E_WORKERS=2`):
  - `e2e/d4b-library.spec.ts` -> **PASS** (`10 passed`, 50.2s)
  - `e2e/t10a-notifications.spec.ts` -> **PASS** (`3 passed`, 23.1s)
  - `e2e/d4c-editor.spec.ts` -> **PASS** (`12 passed`, 54.6s)
- Deleted `/tmp/nen-d4b-t11` cleanly.

### Fix Round 2 Screenshots Inspected (`.shots/D4b-fix2/`)

All 4 PNGs opened and inspected with `"Changes aren't saving to this iPad"` (`Export notebook` + `Retry`) shown and
the grid scrolled to maximum:
- `cant-save-clear-light-320x800-200pct.png`, `cant-save-clear-dark-320x800-200pct.png`: last card sits cleanly above
  the tall 200 % banner with clear vertical separation.
- `cant-save-clear-light-1180x820-150pct.png`, `cant-save-clear-dark-1180x820-150pct.png`: last card sits completely
  clear above the 150 % banner in both light and dark.

### Follow-Ups (Updated)

- **Dynamic measured banner height (`D4d`):** Publish the actual rendered banner height from a `ResizeObserver` in
  `StatusHost.tsx` as `--nen-status-band` (matching `--nen-editor-bottom-clearance`), because any non-English
  translation or different iPad system font will shift line-wrap heights beyond static English `rem` terms.
- **High-contrast / reduced-transparency specificity under system dark (`D4d` or token round):** unchanged from round 1.
