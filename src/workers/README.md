# `src/workers/`

- **Purpose:** Thin Web Worker entry points (`search`, `recognition`, `export`, `thumbs`) compiled with `tsconfig.worker.json` (`WebWorker` lib, no DOM, no React).
- **May import (`src/`):** `features/*/worker` (never a feature's `index.ts` or UI modules), `ink`, and the worker-safe `lib` modules (`lib/pure`, `lib/ids`, `lib/sha256`).
- **Allowed npm packages:** same worker-safe packages as the hosted feature (`@cantoo/pdf-lib`, `@pdf-lib/fontkit`, `fflate`, `minisearch`, `onnxruntime-web`, `@noble/hashes`).
- **Owning tasks:** B7 (`export`), B10 (`search`, `recognition`), B1/B9 (`thumbs`).
