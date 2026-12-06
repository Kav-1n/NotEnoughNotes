# R5 — Google Drive sync, offline-first data and conflict resolution

*Research date: 2026-12-06 (iPadOS/Safari 27.2 current). I verified facts by fetching primary pages directly, unless they are marked **(unverified)**.*

## Executive summary

- **Data model:** use a **CRDT** and never rely on server-side locking. Drive v3 has **no ETag/If-Match compare-and-swap**, so no file may have more than one writer.
- **CRDT library:** **Yjs** (MIT, ~28 KB gzip). Automerge 3 is ~1.1 MB gzip of Wasm and Loro ~1.5 MB. Use **one Y.Doc per page**, with strokes stored as immutable binary records.
- **Drive layout:** each device appends **immutable** update files to its own log. Any device may write content-addressed snapshots. Logs are deleted only after all devices acknowledge them. Images, PDFs and audio are content-addressed blobs (`sha256`). Every file is either immutable or has a single writer, so concurrent sync can never lose data.
- **Storage location:** a **visible `NotEnoughNotes/` folder under the `drive.file` scope** (non-sensitive). appDataFolder is hidden and **is deleted when the user removes the app from Drive**, so it must never hold the only copy.
- **Quotas:** the Drive API is free on the **Standard quota tier** (launched 2026-11-24; "never produces charges"). Never link billing.
- **OAuth:**
  - In a browser PWA, the **GIS token model** gives 1-hour tokens with **no silent refresh**; renewal needs a user gesture.
  - Google now lists `client_secret` as *Optional* and documents **DPoP** for the code exchange. Whether a Web client can exchange a code from the browser without a secret is **unverified** and must be tested.
  - A native iOS shell (Capacitor + GoogleSignIn-iOS/AppAuth-iOS, both Apache-2.0) gets long-lived refresh tokens in the Keychain. This is the robust path.
- **Publishing status:** move the OAuth app to **Production**. In "Testing", refresh tokens expire after **7 days**. Non-sensitive scopes avoid security assessment.
- **Local storage:**
  - **IndexedDB** is the primary store. Each finished stroke is committed in its own transaction on `pointerup`.
  - Call `navigator.storage.persist()`.
  - On "connection lost" errors after backgrounding, reopen the database.
  - OPFS/SQLite-WASM is optional. Its `opfs-sahpool` VFS **auto-wipes on init failure by default** and must be configured to disable that.
- **Lessons from competitors:** sync is not backup; deletes need a recoverable trash; sync stalls must be visible; never ask users to reinstall; gate on format version.
- **Testing:** a fake Drive v3 server with fault injection, multi-device simulation, and fast-check property tests (convergence, no stroke loss, idempotent replay).

---

## 1. Google OAuth per client type

| Client | Flow | Refresh token? | Silent renewal | Notes |
|---|---|---|---|---|
| Browser / PWA, GIS **token model** | Implicit-style popup, `requestAccessToken()` | **No** | **No.** The docs say a new token is requested "from a user-driven event such as a button press" | `expires_in=3600` (1 h). Google's implicit-flow page now warns that implicit grant is insecure for SPAs. |
| Browser, GIS **code model** | Popup or redirect `ux_mode` → code → token endpoint | Yes | Yes, if the code can be exchanged | The docs assume a backend does the exchange. See the secret question below. |
| Native iOS (iOS client type) | Auth code + **PKCE S256**, custom scheme `com.googleusercontent.apps.<id>:/oauth2redirect` | Yes | Yes | Use ASWebAuthenticationSession, never an embedded WKWebView. |
| Desktop browser (Mac/Win/ChromeOS) | Same as the PWA rows | — | — | Popups work reliably in desktop browsers. Third-party cookie limits affect only the GIS One Tap/iframe paths. |

Sources: [token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model), [code model](https://developers.google.com/identity/oauth2/web/guides/use-code-model), [implicit flow](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow), [web-server flow](https://developers.google.com/identity/protocols/oauth2/web-server), [native apps](https://developers.google.com/identity/protocols/oauth2/native-app), [best practices](https://developers.google.com/identity/protocols/oauth2/resources/best-practices).

**Does a Web client's code exchange need a client secret, even with PKCE?**
- As of 2026-12, the web-server guide's token-exchange table lists `client_secret` as **Optional**. It also documents optional **DPoP** (RFC 9449) proof-of-possession. A DPoP-bound refresh token needs a fresh DPoP proof JWT on every refresh, and its sample request has no secret.
- Many developer reports from 2023–2025 say "Web application" clients return `client_secret is missing` even with PKCE.
- **Status: unverified for 2026.** We must test this with a real client ID. We also need to check that `oauth2.googleapis.com/token` returns CORS headers for a browser POST **(unverified)**.
- If secretless exchange fails, there are two fallbacks:
  - (a) A stateless, free token-exchange relay that only adds the secret and stores nothing, for example on the Cloudflare Workers free tier. It is a third-party service, so it needs the user's approval.
  - (b) The token model, with a non-intrusive "Reconnect Google Drive" tap when the token has expired. Editing stays fully local in the meantime, so no data is at risk.

**iOS Home Screen web apps (standalone):**
- GIS popups in standalone mode are reported as unreliable: `window.opener` can be null, and popups can open in a separate Safari context. **(unverified on iPadOS 27; secondary sources)**. Use `ux_mode: 'redirect'` and resume state after the redirect.
- WebKit ITP caps script-writable storage at 7 days of use without interaction. Home Screen web apps have their own days-of-use counter, and WebKit says deleting first-party data in them "would be a serious bug" ([WebKit 10218](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)).
- Tokens kept in IndexedDB are therefore fine in a Home Screen app. In plain Safari tabs, assume they may be evicted.
- Partitioned cookies and third-party cookie blocking break iframe-based silent auth. Do not design around `prompt: 'none'` iframes.

**Native iOS:**
- Use an **iOS-type client** with the bundle ID.
- PKCE is mandatory in practice. `client_secret` is Optional for installed apps.
- Custom URI schemes remain supported on iOS but are dropped on Android/Chrome apps. Loopback redirects on mobile are deprecated, and incremental auth is not supported for installed apps ([native-app](https://developers.google.com/identity/protocols/oauth2/native-app)).
- Library choice:
  - **GoogleSignIn-iOS** ([repo](https://github.com/google/GoogleSignIn-iOS), Apache-2.0, verified 2026-12-06) is simpler and Google-maintained.
  - **AppAuth-iOS** ([repo](https://github.com/openid/AppAuth-iOS), Apache-2.0) is generic OpenID/OAuth.
  - In a Capacitor shell, a thin plugin wrapping GoogleSignIn-iOS is enough. Store tokens in the **Keychain** (best-practices page).

**Refresh-token lifetime ([OAuth overview](https://developers.google.com/identity/protocols/oauth2)):**
- No fixed expiry in Production. A token is invalidated when:
  - the user revokes access;
  - it has been **unused for 6 months**;
  - the user changes their password (Gmail scopes only);
  - the account exceeds **100 live refresh tokens per client ID** (the oldest is dropped silently);
  - the app is in **Testing**, which gives **7-day** expiry.
- Handle `invalid_grant` as "reconnect needed", never as data loss.
- Users can grant only some of the requested scopes (granular consent), so check which scopes were granted.

## 2. Scopes and verification

| Scope | Class | Access | Fit |
|---|---|---|---|
| `drive.file` | **Non-sensitive** | Only files and folders this app created or the user opened with it | **Primary.** Gives a visible backup folder. |
| `drive.appdata` | **Non-sensitive** | Hidden per-app folder | Optional, for small device state only |
| `drive` / `drive.readonly` / `drive.metadata*` | **Restricted** | The whole Drive | Avoid. Needs restricted-scope verification, plus a security assessment if data passes through servers. |

Source: [Drive scope guide](https://developers.google.com/workspace/drive/api/guides/api-specific-auth). Non-sensitive scopes need only basic (brand) verification, and only if you want the app's name and logo shown without warnings.

**What a personal-use app needs:**
- Stay in Testing and accept 7-day re-login, **or** publish to Production with only non-sensitive scopes.
- In Testing: at most **100 test users** and an "unverified app" screen (Google Help Center, secondary).
- A Production app that requests only non-sensitive scopes can be used without the sensitive/restricted review. Users may see the unverified-app screen until brand verification is done **(unverified detail)**.
- **Recommendation:** Production, with scopes `drive.file` + `openid email` (and optionally `drive.appdata`).

**Cloud Console steps (the user must do these; they need the user's login, task B11):**
1. Create a Google Cloud project, without linking a billing account.
2. APIs & Services → enable **Google Drive API**.
3. Google Auth Platform → Branding: app name "NotEnoughNotes", support email, and the logo (optional).
4. Audience: user type **External**. Add their own account(s) as test users.
5. Data access: add the `.../auth/drive.file` scope (and `drive.appdata` if used).
6. Clients:
   - a **Web application** client, with authorized JavaScript origins (dev `http://localhost:<port>` plus the production origin) and redirect URIs;
   - an **iOS** client (bundle ID), if a native shell ships.
7. Audience → **Publish app** to move it to Production, which removes the 7-day token expiry.
8. Leave quota on the Standard tier. Do **not** enroll in the Scaled tier.

OAuth clients cannot be created programmatically (best-practices page), so the user must do this by hand.

## 3. Drive API v3 for sync

**Uploads** ([manage-uploads](https://developers.google.com/workspace/drive/api/guides/manage-uploads)):
- Use simple or **multipart** (metadata + media in one request) for files of **5 MB or less**. That covers all ops/deltas.
- Use **resumable** uploads for larger files or flaky networks:
  - one extra request to open the session;
  - the session URI lives **1 week**;
  - chunks must be multiples of **256 KiB**;
  - resume by querying with `Content-Range: bytes */N`.
- Maximum file size is 5 TB. Upload limit is 750 GB/day per user.

**appDataFolder** ([appdata guide](https://developers.google.com/workspace/drive/api/guides/appdata)):
- Hidden and private to the client app.
- Files cannot be trashed (deletion is permanent), shared, or moved to other spaces.
- **It is removed when the user uninstalls the app from Drive, and users can delete it manually.** Do not use it as the only copy.

**Incremental sync** ([manage-changes](https://developers.google.com/workspace/drive/api/guides/manage-changes), [changes.list](https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/list)):
1. Call `changes.getStartPageToken` once.
2. Call `changes.list?pageToken=…&spaces=drive&includeRemoved=true&fields=nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,parents,appProperties,md5Checksum,sha256Checksum,size,trashed,version))`, paging through `nextPageToken` (pageSize up to 1000).
3. Persist `newStartPageToken` **only after** the changes have been applied locally.

Changes come in chronological order. `changes.watch` needs an HTTPS webhook (a server), so **poll instead**: on app focus, after local writes, and every ~30–60 s while foregrounded. Under `drive.file`, the change feed covers only the app's files, which keeps it small.

`files.list` queries (`q="'<folderId>' in parents and trashed=false"`) are used for the initial listing and for repair. Treat list results as possibly briefly stale, and reconcile against the change feed.

**Concurrency control** ([File resource](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)):
- The v3 File resource exposes **no `etag`**. If-Match conditional updates are not supported in v3 (secondary sources; the v2 API had ETags).
- Available signals:
  - `version` (monotonic, bumped on every change);
  - `headRevisionId`;
  - `md5Checksum` / `sha1Checksum` / `sha256Checksum`;
  - `appProperties` (private key/value pairs, up to ~124 bytes each).
- Because there is no compare-and-swap, a read-modify-write of a shared file can lose a concurrent writer's update. **Design rule: every file is immutable or has a single writer.**
- Drive allows duplicate names in a folder. Make creates idempotent:
  1. Pre-allocate IDs with [`files.generateIds`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/generateIds) (`space` = `drive` | `appDataFolder`).
  2. Create with that `id`.
  3. A retried create should then fail as a conflict instead of duplicating **(409 behaviour unverified)**.
  4. Dedupe by name/hash on read in any case.

**Atomicity:** each request is atomic for one file. There are no multi-file transactions; batch requests are not transactional. Write the blob or delta first, and write any pointer (manifest) last.

**Revisions** ([manage-revisions](https://developers.google.com/workspace/drive/api/guides/manage-revisions)): Drive keeps old binary revisions only ~30 days, or 100 revisions, unless `keepForever` is set (limit 200 per file). Do not rely on Drive revisions for backup; write our own snapshots.

**Quotas (Standard tier; [limits](https://developers.google.com/workspace/drive/api/guides/limits), [quota tiers](https://developers.google.com/workspace/guides/quota-usage-tiers), dated 2026-11-24):**

| Item | Value |
|---|---|
| Project | 1,000,000 units/min |
| Per user per project | 325,000 units/min |
| `files.get` (metadata) | 5 units |
| `changes.getStartPageToken`, `generateIds` | 5 |
| create / update / delete | 50 |
| `files.list`, `changes.list` | 100 |
| download (`alt=media`) | 200 |
| Errors | `403 userRateLimitExceeded` / `429` → exponential backoff with jitter |
| Cost | Standard tier is free and "never produces charges". From 2027-04-01 only the opt-in Scaled tier bills. |

A sync poll every 30 s costs about 200 units/min, which is far under the limits.

**Browser use:**
- Google APIs are callable from browsers "using REST and CORS" (GIS docs).
- Use `fields=` partial responses and gzip.
- Batch requests (`/batch/drive/v3`) cut round trips for multi-file metadata.
- Typical request latency is roughly 150–500 ms; uploads depend on bandwidth **(unverified, engineering estimate; measure in B-phase)**.

## 4. Conflict-free data model

| | **Yjs** | **Automerge** | **Loro** | Custom LWW + tombstones |
|---|---|---|---|---|
| Version (npm, 2026-12-06) | 13.6.33 (v14 in beta) | 3.5.0 | 1.20.0 | — |
| License | MIT | MIT | MIT | ours |
| Size (gzip) | ~28 KB (JS) | ~1.14 MB (Wasm) | ~1.54 MB (Wasm) | ~0 |
| Binary data | `Uint8Array` values in Y.Map; fast | Bytes supported; Automerge 3 cuts memory >10× ([blog](https://automerge.org/blog/automerge-3/)) | Binary supported; fast Rust core | Trivial |
| GC / compaction | `gc:true` by default discards deleted content; snapshots need `gc:false` | Full history kept; save() compresses | Shallow snapshots trim history (peers holding only pre-trim history cannot sync incrementally) | Tombstone GC after all devices acknowledge |
| History / versioning | State vectors, snapshots (gc off) | Full history, time travel | Full history, checkout, shallow | None, unless built |
| Ecosystem | y-indexeddb (MIT), large community | automerge-repo 2.x | Growing | — |

Avoid `json-joy`: it is AGPL-3.0.

**Recommendation: Yjs, with strokes as immutable records.**
- Ink is mostly add/delete of whole strokes, which are naturally conflict-free. A per-object LWW would also work. Yjs adds ordered lists (z-order, pages), rich text for typed notes, and proven merges for little bundle cost.
- Store a stroke as `Y.Map<strokeId, Uint8Array>`. Use delta-encoded quantized points (x, y, pressure, tilt, t) packed into a compact binary, so CRDT metadata is per stroke, not per point.
- Erasing a stroke is a delete. Partial erase or splitting is delete + add of new strokes.
- Typed text uses `Y.Text`.
- Keep `gc:true`. Version history comes from our own snapshots, not from CRDT history.

**Granularity:**
- **One Y.Doc per page.** Pages load independently, a 300-page notebook does not need to fit in memory, and blast radius stays small.
- Plus **one notebook-structure doc** (page order, titles, covers, sections) and **one library doc** (folders, notebook list, trash).

**Blobs:** images, PDFs and audio are stored once as `blobs/<sha256>` and referenced by hash from docs. They are immutable, dedupe for free, and are verified on download.

**Drive layout (under the visible `NotEnoughNotes/` folder; `drive.file`):**

```
NotEnoughNotes/
  README.txt                         # human explanation, how to restore
  v1/
    devices/<deviceId>.json          # single writer: name, last seen, acked snapshot ids
    docs/<docId>/
      log/<deviceId>/<seq>.yupd      # immutable Yjs update batches, single writer
      snap/<sha256>.ysnap            # immutable full-state snapshot + covered state vector
    blobs/<sha256>                   # immutable
    exports/<notebook>.pdf           # optional human-readable backups
```

**Write path:**
- A device batches local Yjs updates (every ~2–5 s or 64 KB).
- It uploads `log/<me>/<seq>.yupd` with `appProperties {sha256, sv}`.
- `seq` is monotonic per device per doc. A re-upload of the same seq is detected by name and treated as idempotent.

**Read path:**
1. The change feed lists new files.
2. The device downloads them, verifies sha256, and runs `Y.applyUpdate`.
3. Applying an update is idempotent and commutative, so order and duplicates do not matter.

**Compaction (concurrency-safe):**
1. Any device may write `snap/<hash>.ysnap` = `encodeStateAsUpdate(doc)` together with its state vector.
2. A log file may be deleted only when:
   - a snapshot whose state vector covers it exists **and**
   - every device listed in `devices/` has acked that snapshot (or has been inactive for more than 30 days and is marked retired).
3. Two devices compacting at the same time produce two snapshots. Both are valid and merge to the same state, so no coordination is needed.
4. Old snapshots are deleted by retention, never in a way that would leave no covering snapshot.

**Deletion and trash:**
- Deleting a note moves it to an in-app **Trash** (a library-doc flag) for 30 days. Data stays on Drive.
- Permanent purge only deletes Drive files after the trash period, and only on the device that performed the purge.
- Delete via `files.update {trashed:true}` first (Drive's own 30-day trash), not hard delete. This gives two recovery layers.

**Snapshots and retention:**
- Keep the latest snapshot per doc, plus daily snapshots for 7 days, weekly for 8 weeks, and monthly for 12.
- Snapshots are deduped by hash.
- "Restore this version" = load the old snapshot as a new branch, then apply it as a forward change, so it never rewrites history.

**Integrity:**
- Store sha256 in the filename or appProperties and verify on every download, also cross-checking Drive's `sha256Checksum`.
- Reject a corrupt or truncated file, re-fetch it, and quarantine it if it is still bad. Never apply a partial update.
- Each file carries a format header `{magic:"NEN1", schemaVersion, codec}`. Clients refuse to *write* to a doc whose schema is newer than they support, and they show "Update app to sync".

**Optional E2EE:**
- Encrypt each file with AES-256-GCM (WebCrypto), with a per-file random IV.
- The key is derived from a user passphrase via PBKDF2-SHA256 (≥600k iterations, available natively). Argon2id via Wasm is an alternative.
- The key is wrapped and stored in `v1/keys.json`, and hashes are computed over ciphertext.
- Defer this to post-MVP and make it opt-in: a lost passphrase means unrecoverable data.

## 5. Local storage on iPadOS WebKit

| Option | Safari/iPadOS support (MDN BCD) | Pros | Cons |
|---|---|---|---|
| **IndexedDB** | Long-standing; `durability` hint and `commit()` since 15 | Main thread + workers; y-indexeddb (MIT) exists; transactional | Known "Connection to Indexed Database server lost" after backgrounding (secondary). Needs reopen + retry. |
| OPFS sync access handle | 15.2 (workers only); `createWritable` from 26 | Fast byte I/O | Raw files, so we would write our own journaling |
| SQLite-WASM over OPFS ([persistence doc](https://sqlite.org/wasm/doc/trunk/persistence.md)) | 16.4+ | SQL, WAL-like reliability | Apache-2.0, ~1 MB. `opfs-sahpool` is single-connection, had a locking bug before 3.54, and **auto-wipes on init failure unless disabled** (3.54+ makes it optional, but it is on by default). The docs mention "mysterious disappearance" reports. |

**Quotas and eviction** ([WebKit 14403](https://webkit.org/blog/14403/updates-to-storage-policy/)):
- An origin may use up to ~60% of disk in Safari (15% in other apps' webviews). Eviction is LRU by origin under pressure.
- Home Screen web apps get the same quota, and `persist()` is granted heuristically (likely for Home Screen apps). `estimate()` is available since Safari 17.
- Call `navigator.storage.persist()` at first launch. Show the result in Settings ("Storage: protected / may be cleared").

**Never lose a finished stroke:**
1. On `pointerup`, encode the stroke and write it in its own IDB transaction (`{durability:'strict'}`) to an `ops` store *and* apply it to the in-memory Y.Doc. Show the stroke immediately (optimistic), and flag it in the UI only if the write fails.
2. Every N ops or few seconds, persist the merged Y.Doc state to a `docs` store, then trim the applied `ops`, in one transaction.
3. On launch, load the `docs` state, then replay any remaining `ops`. Replay is idempotent, which gives crash recovery.
4. On `visibilitychange→hidden` and `pagehide`, flush everything synchronously.
5. Wrap every IDB call in a reopen-and-retry helper for `UnknownError`/`InvalidStateError`, and keep failed ops in memory until a retry succeeds.
6. The upload queue is a separate store. A stroke counts as "safe" only when it is in IDB, and as "backed up" only when Drive confirms its batch. Show the sync state discreetly.

In a native Capacitor shell, the same web code runs in WKWebView, where storage is app-scoped and not subject to Safari ITP. A native SQLite plugin is an optional later upgrade.

## 6. How Goodnotes, Notability and Apple Notes sync

| App | Sync | Notable issues | Lesson |
|---|---|---|---|
| **Goodnotes** | Moved to **CRDTs** "long ago" for conflict-free merges. The web app is SwiftWasm + React with IndexedDB storage and a ~40 MB Wasm download. They regretted not caching earlier ([web.dev case study](https://web.dev/case-studies/goodnotes)). Sync via iCloud/Goodnotes Cloud; auto-backup to Drive/Dropbox/OneDrive/Box (secondary). | Support pages warn against deleting or reinstalling during sync, say a full iCloud stalls sync, and that version mismatch blocks sync. "Duplicate the stuck document" is a workaround (secondary). | CRDTs work at scale. Make stalls visible, gate versions, and keep a separate backup. |
| **Notability** | Two-way iCloud sync, plus one-way **Auto-Backup** (Box, Dropbox, Drive, OneDrive, WebDAV) as PDF/RTF/note, triggered when returning to the library (Ginger Labs help, secondary). | A delete propagates to every device. Users report "failed to load" / missing notes. Ginger Labs urges keeping auto-backup on. | Sync ≠ backup. Keep a recoverable trash and a human-readable export. |
| **Apple Notes** | CloudKit with a proprietary sequence CRDT (replica ID + clock, tombstones) and `recordChangeTag` optimistic locking (reverse-engineered, **unverified**). Recently Deleted holds notes 30 days. | "Notes disappeared after update" is usually a sync toggle or wrong account. | Show which account and folder sync to. Never silently switch accounts. |

**Takeaways for us:**
- Merges must be automatic, and failures visible.
- Deletes must be recoverable at two levels.
- Backups must be human-readable and in the user's own Drive.
- Never tell users to reinstall; reinstalling can wipe local unsynced data.
- Schema version gates prevent old clients from corrupting new data.

## 7. Recommended design and test strategy

**Spec (MVP):**
1. **Identity:**
   - PWA: GIS (redirect in standalone, popup in browser). Use the code model if secretless/DPoP exchange is confirmed; otherwise use the token model with a "Reconnect" gesture prompt.
   - Native shell: GoogleSignIn-iOS, with the refresh token in the Keychain.
   - Scopes: `drive.file openid email`.
2. **Local:** IndexedDB with the stores `ops`, `docs` (Y state per doc), `blobs`, `uploadQueue`, `meta` (deviceId, page tokens, seq counters). Per-stroke durable commit, `persist()`, and reopen-retry.
3. **Model:**
   - Yjs: a library doc, one structure doc per notebook, and one Y.Doc per page.
   - Strokes are immutable binary values. Blobs are content-addressed. Each doc carries a format header and schemaVersion.
4. **Remote:** the folder layout in section 4. Every file is immutable or single-writer. Idempotent creates use `generateIds`, plus dedupe on read.
5. **Sync loop:**
   - Push: drain `uploadQueue` (blobs before the deltas that reference them; multipart ≤5 MB, resumable above that).
   - Pull: `changes.list` from the saved token, verify hashes, apply, then save the token.
   - Triggers: app focus, local change (debounced 2 s), and a 30–60 s foreground interval.
   - Backoff: exponential with jitter on 403-rate/429/5xx; offline detection.
6. **Compaction** (state-vector coverage + device acks), **retention** (7 daily / 8 weekly / 12 monthly), **trash** (30-day in-app + Drive trash).
7. **Settings UI:** account, last sync time, pending items, storage protection, "Export all as PDF", "Restore version", "Reconnect".

**Test strategy:**
- **Fake Drive v3 server** (in-memory, used in Vitest and by Playwright). It implements files.create/get/list/update/delete, generateIds, changes.getStartPageToken/list, and multipart + resumable uploads. It also models real quirks: no ETags, duplicate names allowed, list results that are briefly stale, and `version` increments.
- **Fault injection:** random 5xx, 429, `userRateLimitExceeded`, timeouts after the server has committed (so the client retries a create that already succeeded), truncated downloads, expired upload sessions, `invalid_grant`, and the remote folder being deleted.
- **Crash injection:** kill or restart the client between every step of the write path (IDB op write → doc persist → queue → upload → token save). Assert that no acknowledged stroke is lost and that replay is idempotent.
- **Multi-device simulation:** N simulated devices share the fake server. They edit offline, reconnect with random interleavings, compact at the same time, and retire devices.
- **Property-based tests (fast-check, MIT):** convergence (all devices end in an identical state after a full exchange); no stroke loss (every stroke added and not deleted survives); idempotence and commutativity of applying any update set; compaction never deletes uncovered data; and schema-gate behaviour.
- **Real-device checks** (on the user's iPad, B-phase): standalone PWA OAuth redirect, IDB durability across force-quit and low storage, `persist()` result, and background-reconnect errors.

## Recommendations for NotEnoughNotes

1. **(P0)** Make immutable, single-writer files on Drive the core sync design, with Yjs per page. This is non-negotiable for zero data loss on a store with no compare-and-swap.
2. **(P0)** Commit each stroke to IndexedDB on pointerup, replay ops on launch, call `persist()`, and wrap every IDB call in reopen-retry.
3. **(P0)** Use the `drive.file` scope with a visible `NotEnoughNotes/` folder. Do not use appDataFolder as the primary store.
4. **(P0)** Publish the OAuth app to **Production** with non-sensitive scopes only. Stay on the Standard quota tier and never link billing.
5. **(P1)** Early spike: test the secretless/DPoP code exchange and token-endpoint CORS with a real Web client ID, plus GIS redirect in an iPadOS 27 Home Screen app.
6. **(P1)** Plan a Capacitor iOS shell with GoogleSignIn-iOS for durable refresh tokens, if the PWA spike fails or re-consent prompts prove annoying.
7. **(P1)** Build the fake Drive server and property tests *before* the sync engine.
8. **(P2)** Snapshot retention, "Restore version", and periodic PDF export into `exports/` for human-readable backup.
9. **(P3)** Opt-in E2EE (AES-GCM + PBKDF2).

## Open questions

1. Does Google's token endpoint now accept a browser PKCE (or DPoP) exchange for Web clients without a secret, and does it send CORS headers? (Needs a real client ID; see the Cloud Console steps.)
2. Is a native Capacitor shell acceptable for MVP? It needs Mac/Xcode for builds, and none are available on this machine, so cloud CI or a later phase would be needed. Or do we accept PWA-only reconnect prompts?
3. Would the user accept a free, stateless token relay (e.g. a Cloudflare Workers free tier) if secretless exchange fails? It is a third-party account, so it needs their approval.
4. Per-page Y.Docs (recommended) or per-notebook? This depends on R-ink stroke volume measurements.
5. E2EE: off by default (recommended) or on?
6. The user must create the Google Cloud project and OAuth clients (their login). When, and under which Google account?
