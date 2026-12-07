# `src/app/`

- **Purpose:** React application shell — screens (library, editor chrome, settings, onboarding), hash router, layout, visualViewport sync, theme & display preferences, named extension slots, global status & toast hosts, splash screen, PWA update event source, and composition root that registers features into the engine.
- **Contents & seam owners:**
  - `App.tsx` — Root shell (`AppBoot`, `AppProps`), skip link, screen outlet, `OverlayHost`, `StatusHost`, `<Slot name="app.overlay" />`, and `LiveRegion`.
  - `compose.ts` — Async `compose()` composition root with typed seams for steps 1–7 (`B2w`, `B14`, `B1b`, `B4`–`B10`, `B12`, `B11w`, `B8`) and step 8 (`U1` router).
  - `layout/` — `widthClassFor()`, `useWidthClass()`, `useViewportSize()`, `useLargeText()`, `startLayoutObserver()`, `startVisualViewportSync()` (`--vv-height`, `--vv-offset-top`).
  - `theme/` — `themeStore`, `useThemeStore()`, `applyThemeToDocument()`, `bindThemeToDocument()`, `theme.css` (relies on `tokens.css` root hooks from B0t without duplicating them).
  - `slots/` — `SlotMap` (U1 `'app.overlay'` + per-task owner blocks), `registerSlotFill()`, `useSlotFills()`, `<Slot>`, `setSlotErrorHandler()`, `resetSlots()`.
  - `status/` — `statusStore` (Zustand, Can't save preemption + arrival-order queue + `syncState`), `StatusHost`, and `toasts.ts` (`showToast()`, `resetToasts()` FIFO queue).
  - `router/` — ADR-0002 §4 `Route` union, `parseHash()`, `formatRoute()`, `createRouter()`, `registerScreen()`, `LibraryRootHeader` (kept by B9), and temporary `EmptyLibrary` (deleted by B9).
  - `splash/` — Cold-boot `Splash` (400 ms indicator threshold, `role="status"`).
  - `e2eHooks.ts` — E2E-only `window.__nen` installation and global `NenTestHooks` augmentation.
  - `gallery/` — E2E-only UI-kit gallery (`#/__gallery/<fixture>`), dynamically imported only when `import.meta.env.MODE === 'e2e'` and absent from production `dist/`.
  - `pwaEvents.ts` — Typed PWA service-worker lifecycle store (`B0`, `B14`).
  - `pwa/` — B14: shared idle gate (`idleGate.ts`), update controller and cadence, Safari install coach mark (`installHint.tsx`), e2e-only hook (`e2e.ts`).
- **May import (`src/`):** `ui`, `design`, `ink`, `engine`, `model`, `storage`, `sync`, `platform`, `features/*` (`index.ts`), `workers`, `lib` (`lib/pure`). Nothing imports `app` except `src/main.tsx`.
- **Allowed npm packages:** `react`, `react-dom`, `zustand`, `lucide-react` (per-icon named imports only).
- **Editor route entry (bundle budget contract, ADR-0007 §7):** The editor route entry is fixed as **`src/app/editor/index.tsx`** (created in B1b and loaded by the router via a dynamic `import('@/app/editor')`). `scripts/check-bundle.ts` (`EDITOR_ROUTE_ENTRY`) measures its static-import closure minus the library initial closure against the 250 KB gzip budget and fails closed if files exist under `src/app/editor/` without a matching Vite manifest entry.
- **Owning tasks:** B0 (minimal shell & PWA event source), U1, B1b, B2w, B9, B11w, B12, B13, B14.
