# `src/storage/`

- **Purpose:** Local IndexedDB persistence (`idb`): `LocalStore`, `DocStore` (Yjs doc load/persist, op log, compaction), `BlobStore`, and storage persistence status (ADR-0003). No React.
- **May import (`src/`):** `model`, `lib` (`lib/pure`).
- **Allowed npm packages:** `idb`, `yjs`.
- **Owning tasks:** B2.
