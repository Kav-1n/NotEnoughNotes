# R5 — Google Drive sync, offline-first data and conflict resolution

Read `docs/task-specs/_research-common.md` first; it applies in full. Requirements: automatic Google Drive sync of
all notebooks, full offline editing, reliable backups, conflict resolution **without data loss**, no paid services,
no server we must pay for. Verify against Google's official docs (developers.google.com/identity, /drive), the
OAuth policies, library repos, and credible engineering write-ups.

**Deliverable:** `docs/research/sync-drive.md` · **Note:** `docs/notes/R5.md`

## Sections
1. **Google OAuth per client type:** browser/PWA (Google Identity Services token model vs code model; does the code
   exchange require a client secret for Web clients even with PKCE?; behaviour inside iOS Home Screen web apps —
   popups, redirects, ITP, partitioned cookies; token lifetime; silent refresh feasibility), native iOS (iOS client
   type, PKCE, custom scheme, refresh-token lifetime, GoogleSignIn SDK vs AppAuth-iOS), desktop browsers.
2. **Scopes and verification:** `drive.file` vs `drive.appdata` vs `drive` — sensitivity class, verification needs,
   unverified-app user caps, "Testing" publishing status (7-day refresh-token expiry), what a personal-use app needs and
   what the user must do in Google Cloud Console (step list).
3. **Drive API v3 for sync:** multipart vs resumable uploads, appDataFolder, `changes.list` + `startPageToken`,
   `files.list` queries, concurrency control (ETag/If-Match support in v3? `headRevisionId`, revisions), atomicity
   limits, rate limits and quotas, CORS from browsers, size limits, typical latency; best practices for incremental
   sync.
4. **Conflict-free data model:** Yjs, Automerge (current major), Loro — licences, bundle size, performance with large
   binary stroke data, compaction/GC, history/versioning; versus custom per-object LWW with tombstones. Recommend
   document granularity (per notebook / per page), content-addressed blobs (images, PDFs, audio), a Drive layout that
   avoids write conflicts (e.g., per-device append logs + compaction; concurrent compaction safety), deletion and trash
   semantics, snapshot backups and retention, integrity checks, optional end-to-end encryption.
5. **Local storage on iPadOS WebKit:** IndexedDB vs OPFS (and SQLite-WASM) reliability, quotas and durability;
   write strategies so a finished stroke is never lost (e.g., persist each stroke immediately, crash recovery).
6. **How Goodnotes, Notability and Apple Notes sync**, known data-loss incidents and the lessons.
7. **Recommended design** (concise, implementable spec) **and test strategy** (fake Drive server, fault injection,
   multi-device simulation, property-based merge tests).
