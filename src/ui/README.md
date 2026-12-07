# `src/ui/`

- **Purpose:** Design-system React components, string catalog, icons, accessibility live region / palm guard, overlays, status surfaces, and presentational editor chrome. Tokens only (`src/design/tokens.css`); zero business logic or store imports.
- **Contents & public exports:**
  - `src/ui/strings/` — `en` (`docs/design/ia.md` §8 verbatim + per-task owner blocks), `t()`, `tPlural()`, `formatNumber`, `formatDate`, `formatRelativeTime`, `formatBytes`.
  - `src/ui/icons/` — `Icon`, `IconName`, `ICON_NAMES`, `isIconName()`, and the 8 custom 24×24 SVG glyphs (`fountain-pen`, `calligraphy-nib`, `study-tape`, `zoom-window`, `pencil-only`, `stroke-eraser`, `partial-eraser`, `focus-mode`).
  - `src/ui/a11y/` — single polite `LiveRegion`, `announce()`, `useAnnounce()`, `usePalmGuard()`, `isPenActive()`, `setPenActive()`, `isTouchBlockedByPalmGuard()`.
  - `src/ui/primitives/` — `Button`, `IconButton`, `ToolButton`, `SegmentedControl`, `Switch`, `Slider`, `Stepper`, `TextField`, `SearchField`, `ListRow`, `ColorSwatch`, `TagChip`, `Badge`, `StatusPill`, `KbdKeycap`, `SkipLink`.
  - `src/ui/brand/` — `Wordmark` (`inline`, `compact`, `hero`).
  - `src/ui/paper/` — `PaperPreview` (`data-paper`, pure CSS, `aria-hidden`, zero text nodes).
  - `src/ui/overlays/` — `OverlayHost`, `closeTopOverlay()`, `Popover`, `Sheet`, `ContextMenu`, `Dialog`, `ToastPill`, `EmptyState`, `ProgressIndicator`.
  - `src/ui/status/` — `SaveIndicator`, `SafetyBanner` (fixed system variants plus generic `notice` variant with `SafetyBannerNoticeAction` and `SafetyBannerNoticeTone`), `StorageFullSheet`, `ReconnectChip`, `SyncStatusIndicator`, `announceSyncTransition()`.
    - **When to use `SafetyBanner` `kind: 'notice'` vs fixed kinds:** Use the fixed kinds (`cantSave`, `storageAlmostFull`, `updateReady`, `readOnly`, `anotherTab`) for app-wide system banners owned by `statusStore`/`StatusHost`, where `SafetyBanner` owns the catalog copy and icon. Use `kind: 'notice'` for feature-owned slot banners (such as `editor.banner` fills — e.g. B8's Resume Recording banner or B11w's sync notices) that do not belong in `statusStore`; callers pass pre-translated `title`/`body`, a stable `id` (`data-notice-id`), `tone` (`info` | `warning` | `danger`), `icon`, and 0–2 `actions` (first defaults to `primary`, or `dangerSolid` on `danger` tone; second defaults to `ghost`; explicit `variant` overrides). Reserve `role: 'alert'` strictly for data-loss risk (default `'status'` renders `role="region"` and announces politely once per title).
  - `src/ui/toolbar/` — `overflowFor()`, `dockRowFor()`, `HORIZONTAL_ROWS`, `VERTICAL_ROWS`, `TOOLBAR_GEOMETRY`, `ToolbarCapsule`, `DocumentPill`, `UtilityPill`, `MoreMenu`, `FocusPuck`, `EditorChrome`.
- **May import (`src/`):** `design`, `lib` (`lib/pure`).
- **Allowed npm packages:** `react`, `react-dom`, `lucide-react` (per-icon named imports only).
- **Owning tasks:** U1, B3, B9, B13.
