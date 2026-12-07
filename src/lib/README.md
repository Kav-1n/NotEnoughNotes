# `src/lib/`

- **Purpose:** Small shared utilities: assertions (`lib/pure/assert.ts`), shared geometry types (`lib/pure/geometry.ts`), typed event emitter (`emitter.ts`), random IDs / base64url (`ids.ts`, worker-safe), SHA-256 hashing (`sha256.ts`, WebCrypto + streaming fallback, worker-safe), injectable clock (`clock.ts`), and the ink-first scheduler (`lib/scheduler/`, one per app; ADR-0002 §3). Problems go to injected `onProblem` callbacks (no logger). No React.
- **May import (`src/`):** `lib/pure` only.
- **Allowed npm packages:** `@noble/hashes` (lazy; streaming SHA-256 for blobs > 32 MiB).
- **Owning tasks:** B0, B1a, B2.
