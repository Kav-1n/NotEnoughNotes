# Train 12 Fix — Elements & PageNavigator Portaled Menus Inside Landmarks (`d4d-contrast:427`)

- **Date:** 2026-12-09 (UTC)
- **Branch:** `Kav-1n/t12-menu-landmark` (branched from `refs/heads/Kav-1n/train-12` at `bb9e71b`)
- **Failure fixed:** `e2e/d4d-contrast.spec.ts:427` — axe `[moderate] region: All page content should be contained by landmarks (targets: ._menuFloat_...)` on `chromium-landscape`, `webkit-landscape`, and `webkit-portrait`.

## Root Cause

Q2's `f0e6d6d` removed `role="region"` and duplicate `aria-label` from non-inline `ContextMenu` so screen readers announce the menu's accessible name once. Since then, any `ContextMenu` portaled directly to `document.body` sits outside every page landmark and trips axe's `region` rule.

In `src/app/editor/elements/ElementsPopover.tsx:740–742`, the card options menu only portaled into `[role="dialog"]` when `aria-modal === 'true'` (compact `Sheet`, which is inside `EditorScreen`'s `OverlayRegion` landmark); at medium+ widths (`Popover`, `aria-modal="false"`), `portalTarget` was `null` and `createPortal(..., document.body)` placed `.menuFloat` outside every landmark.

## Fix & Rationale

Portal non-modal floating `ContextMenu` wrappers into the **nearest ancestor landmark** (`triggerEl.closest('[role="region"], main, aside, nav, header, footer')`), while keeping `dialogEl` when `aria-modal === 'true'` (compact modal `Sheet`, so the menu stays inside the Sheet's `inert` boundary):

- `src/app/editor/elements/ElementsPopover.tsx:740–746` (`:815` portal)
- `src/features/templates/ui/PageNavigator.tsx:318, 757–779, 1317, 1364` (same `createPortal(..., document.body)` bug found during the portal audit)

**Why this pattern:**
1. **Zero duplicate menu names & zero new/empty landmarks:** `EditorScreen.tsx:434–438` already wraps `<Slot name="editor.overlay">` in `<OverlayRegion label={t('a11y.menuControls')}>` (`role="region" aria-label="Additional options"`, active only while an overlay child is mounted). The portaled menu sits inside that region while keeping its own single `role="menu"` accessible name (`"Options for <element>"` / `"Actions for page <n>"`), preserving `f0e6d6d`'s de-duplication.
2. **Zero CSS containing-block regressions:** Unlike `Popover`'s `[role="dialog"]` (which sets `backdrop-filter: var(--glass-backdrop)` and `overflow-y: auto` in `src/ui/overlays/Overlays.module.css:121–129`, creating a containing block for `position: fixed` and clipping children), `OverlayRegion` is a plain unstyled `<div>` with no `transform`, `backdrop-filter`, `filter`, `contain`, or `overflow`. Viewport-relative `position: fixed` placement at 320, 375, 506, 507, 1024, and 1180 pt is identical to `document.body`.
3. **Interaction semantics:** Outside-tap close (`menuFloatRef`/`menuPopoverRef`), LIFO Escape handling, and focus return to the trigger button are untouched. Note: placing the PageNavigator page menu inside the modal Sheet at `< 744 pt` introduced the same Sheet-vs-toast stacking overlap (M1) that the Elements card menu already had; Q2c closes M1 for both menus via `useSheetMenuOpen`.

## Audit of Every `createPortal` and `ContextMenu` in `src/`

Grepped all `createPortal` calls (4 total) and all `<ContextMenu>` render sites (12 total across 10 files) across `src/`:

| Site | Portals? | Enclosing Landmark | Status |
|---|---|---|---|
| `src/app/editor/elements/ElementsPopover.tsx:815` | Yes | Was `document.body` on medium+ (`aria-modal="false"`). Now `dialogEl` (modal) or `OverlayRegion` (`role="region"`). | **Fixed** |
| `src/features/templates/ui/PageNavigator.tsx:1317` | Yes | Was unconditionally `document.body` at all widths. Now `dialogEl` (modal) or `OverlayRegion` (`role="region"`). | **Fixed** |
| `src/ui/overlays/NotificationsRegion.tsx:140` | Yes | Portals toasts into `<section aria-label="Notifications">` (`NotificationsRegion.tsx:111`). | Safe |
| `src/app/editor/EditorScreen.tsx:441` | Yes | Portals `editor.columnFooter` into `editor.runtime.footer` inside `<main id="nen-main">`. | Safe |
| `src/app/editor/selection/CanvasContextMenu.tsx:117` | No | Rendered in `editor.overlay` inside `OverlayRegion` (`role="region"`). | Safe |
| `src/app/editor/selection/SelectionMoreMenu.tsx:213` | No | Rendered in `editor.overlay` inside `OverlayRegion` (`role="region"`). | Safe |
| `src/app/editor/tools/ui/ToolsOverlay.tsx:602` | No | Rendered in `editor.overlay` inside `OverlayRegion` (`role="region"`). | Safe |
| `src/app/editor/tools/settings/index.tsx:397` | No | Rendered in `SettingsSectionSlot` inside `<main>` (`SettingsScreen.tsx:187,260`). | Safe |
| `src/ui/toolbar/MoreMenu.tsx:260,276` | No | Rendered in `EditorChrome` inside `<header role="banner">`. | Safe |
| `src/app/library/index.tsx:1738` | No | Inline inside `<Popover>` within Library `<main>` / `<div role="region">`. | Safe |
| `src/app/library/smartViews/SmartViewsSidebarSection.tsx:164` | No | Inline inside `<Popover>` within Library `<aside>` / `<nav>`. | Safe |
| `src/app/gallery/GalleryScreen.tsx:361,784` | No | Rendered inside `<main>` / `ToolbarFixture` `<div role="region">`. | Safe |

No `Popover`, `Sheet`, `Dialog`, or `ContextMenu` primitive calls `createPortal` internally.

## Files Changed

- `src/app/editor/elements/ElementsPopover.tsx` — portal non-modal `.menuFloat` into nearest ancestor landmark instead of `document.body`.
- `src/features/templates/ui/PageNavigator.tsx` — portal `.inlineMenuPopover` into modal `dialogEl` or nearest ancestor landmark instead of `document.body`.
- `src/app/editor/elements/elements.test.tsx` — unit test verifying the non-modal card options menu portals inside the enclosing `role="region"` landmark, announces its menu name once (zero duplicate region with menu name), and restores focus on Escape.
- `docs/notes/T12-menu-landmark.md` — this hand-off note.

## Fail-First Evidence

In a clean `/tmp` copy at `bb9e71b` (`git archive bb9e71b` + copied `elements.test.tsx`, deleted after):
- Command: `npx vitest run src/app/editor/elements/elements.test.tsx -t "portals the non-modal card options menu" --maxWorkers=1`
- Result: **FAIL** (`1 failed | 24 skipped`):
  `AssertionError: expected false to be true` at `expect(landmark.contains(menu)).toBe(true)`.
- On head with the fix: **PASS** (`25 passed`).

## Verification Runs

All commands ran after `. scripts/env.sh` against a single `npm run build:e2e` build on port `5896`:

1. **Unit tests:**
   - `npx vitest run src/app/editor/elements/elements.test.tsx --maxWorkers=1` → **25 passed (1 file)**
   - `npx vitest run src/features/templates/ui/PageNavigator.a11y.test.tsx src/ui/overlays/overlays.a11y.test.tsx --maxWorkers=1` → **9 passed (2 files)**
2. **Changed-files gate:**
   - `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b refs/heads/Kav-1n/train-12 -V` → **PASS** (Prettier, ESLint `--max-warnings 0`, all 4 `tsc` projects).
3. **`e2e/d4d-contrast.spec.ts` (`chromium-landscape`, `webkit-landscape`, `webkit-portrait`, `--workers=2`):**
   - `d4d-contrast.spec.ts:427` **PASSED on all 3 projects** (`chromium-landscape`, `webkit-landscape`, `webkit-portrait`).
   - First run: 8/9 passed (one unrelated transient WebKit console error on `:527` `Inter Variable FontFace`: `[keymap] load failed TypeError: Cannot destructure property 'installAppKeyboard' from null or undefined value`).
   - Direct rerun of `:527` on `webkit-landscape`: **1/1 passed (3.4s)**.
4. **`e2e/b3e-elements.spec.ts` (`chromium-landscape`, `webkit-landscape`, `--workers=2`):**
   - **18/20 passed (1.8m)**.
   - The 2 failures are the known `b3e-elements.spec.ts:730` (RC3-1) assertion at **`:802`** (`expect(hitSelf, 'menuitem 4 at 320 pt').toBe(true)` — Delete row covered by the action toast at 320 pt on both `chromium-landscape` and `webkit-landscape`), which the brief notes is fixed separately in the test. Every other RC3/RC4/T10b test passed.
5. **`e2e/q2-a11y-audit.spec.ts` (`chromium-landscape`, `webkit-landscape`, `--workers=2`):**
   - **14/14 passed (2.8m)**.
