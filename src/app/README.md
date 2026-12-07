# `src/app/`

- **Purpose:** React application shell — screens (library, editor chrome, settings, onboarding), hash router, layout, Zustand UI stores, action registry wiring, PWA update event source, and composition root that registers features into the engine.
- **May import (`src/`):** `ui`, `design`, `ink`, `engine`, `model`, `storage`, `sync`, `platform`, `features/*` (`index.ts`), `workers`, `lib` (`lib/pure`). Nothing imports `app` except `src/main.tsx`.
- **Allowed npm packages:** `react`, `react-dom`, `zustand`, `lucide-react` (per-icon named imports only).
- **Owning tasks:** B0 (minimal shell & PWA event source), U1, B9, B12, B13, B14.
