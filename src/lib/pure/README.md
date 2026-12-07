# `src/lib/pure/`

- **Purpose:** Strictly pure, environment-independent TypeScript utilities (`tsconfig.ink.json` — ES2023 only, no DOM, no WebWorker, no Node, no React).
- **May import (`src/`):** nothing.
- **Allowed npm packages:** none.
- **Owning tasks:** B0 (`assert.ts`), B1a (`geometry.ts`: `Point`, `Rect`, `Matrix`, `Unsubscribe` and rect/matrix helpers), B2.
