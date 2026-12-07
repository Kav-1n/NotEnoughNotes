# `src/app/`

- **Purpose:** React application shell — screens (library, editor chrome, settings, onboarding), hash router, layout, Zustand UI stores, action registry wiring, PWA update event source, and composition root that registers features into the engine.
- **May import (`src/`):** `ui`, `design`, `ink`, `engine`, `model`, `storage`, `sync`, `platform`, `features/*` (`index.ts`), `workers`, `lib` (`lib/pure`). Nothing imports `app` except `src/main.tsx`.
- **Allowed npm packages:** `react`, `react-dom`, `zustand`, `lucide-react` (per-icon named imports only).
- **Editor route entry (bundle budget contract, ADR-0007 §7):** The editor route entry is fixed as **`src/app/editor/index.tsx`** (created in B1b and loaded by the router via a dynamic `import('@/app/editor')`). `scripts/check-bundle.ts` (`EDITOR_ROUTE_ENTRY`) measures its static-import closure minus the library initial closure against the 250 KB gzip budget and fails closed if files exist under `src/app/editor/` without a matching Vite manifest entry.
- **Owning tasks:** B0 (minimal shell & PWA event source), U1, B1b, B9, B12, B13, B14.
