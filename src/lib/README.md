# `src/lib/`

- **Purpose:** Small shared utilities: assertions, typed event emitter, random IDs / base64url, SHA-256 (WebCrypto + streaming fallback), injectable clock, structured logger (never logs user content), and the ink-first scheduler (`lib/scheduler`, one per app; ADR-0002 section 3). No React.
- **May import (`src/`):** `lib/pure` only.
- **Allowed npm packages:** `@noble/hashes` (lazy; streaming SHA-256 for blobs > 32 MB).
- **Owning tasks:** B0, B1, B2.
