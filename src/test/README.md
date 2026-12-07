# `src/test/`

- **Purpose:** Shared unit-test helpers (`recordingContext.ts` 2D canvas mock, test fixtures, deterministic clocks/IDs, `fast-check` arbitraries). Excluded from production bundles and coverage thresholds.
- **May import (`src/`):** any `src/` module under test except `app` (only `*.test.ts` and `*.test.tsx` files may import `src/test/`).
- **Allowed npm packages:** test libraries (`vitest`, `fast-check`, `fake-indexeddb`, `@testing-library/*`).
- **Owning tasks:** B0 (`recordingContext.ts`), extended by B1+.
