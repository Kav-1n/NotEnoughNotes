# `src/workers/`

- **Purpose:** Thin Web Worker entry points (`search`, `recognition`, `export`, `thumbs`) compiled with `tsconfig.worker.json` (`WebWorker` lib, no DOM, no React).
- **May import (`src/`):** `features/*` (only through their `index.ts` or `worker.ts`), `ink`, `lib` (`lib/pure`).
- **Allowed npm packages:** same worker-safe packages as the hosted feature (`@cantoo/pdf-lib`, `@pdf-lib/fontkit`, `fflate`, `minisearch`, `onnxruntime-web`, `@noble/hashes`).
- **Owning tasks:** B7 (`export`), B10 (`search`, `recognition`), B1/B9 (`thumbs`).
