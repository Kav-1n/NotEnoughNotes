# `src/sync/`

- **Purpose:** Headless Google Drive synchronisation (ADR-0004): the Drive REST client, the sync file formats, the `SyncEngine`, auth types and test doubles. No React and no DOM-only or Node-only APIs: `fetch`, time, timers, randomness, ids, locks, visibility, online state and the status channel are injected.
- **Contents:**
  - `index.ts` — the public surface (B11 Deliverable 1). Nothing in `testing/` is exported.
  - `config.ts` — every ADR-0004 number, each citing its section.
  - `auth/` — `types.ts`: `AuthProvider`, `AuthState`, `AuthAccount` (types only). B11w adds the providers and `completeAuthRedirect`.
  - `drive/` — REST client over an injected `fetch`, typed errors, full-jitter backoff with `Retry-After`, the `q` builder.
  - `format/` — NEN1 container (total decoder), streaming gzip with the 64 MiB cap, file names, `appProperties`, device file, `README_TEXT`.
  - `engine/` — `createSyncEngine`: push, pull, reconcile, snapshots and compaction, blobs, purge, folders, binding, leadership, status.
  - `testing/` — tests only: `FakeDrive`, `FakeAuth`, lock, visibility, online and channel fakes, seeded PRNG, multi-device simulator.
- **May import (`src/`):** `storage`, `model`, `platform`, `lib` (`lib/pure`). Only `*.test.ts` files may import `@/test/*` (the simulator's device factory, arbitraries and oracles live in `src/test/sync/`).
- **Allowed npm packages:** `yjs`.
- **Owning tasks:** B11 (core), B11w (auth providers), Q3.
