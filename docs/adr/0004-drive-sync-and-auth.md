# ADR-0004: Google Drive sync, sign-in and backup

- **Status:** accepted (A4 review may amend; SP1 decides §13.3) · Amended 2026-12-06 (A4)
- **Date:** 2026-12-06
- **Deciders:** coordinator
- **Inputs:** `docs/research/sync-drive.md` (R5, all sections); ADR-0001 (PWA first, Capacitor shell in Stage B);
  ADR-0002 (§1 `sync/` module, §2 dependency rules, §3 threads and ink-first scheduler, §4 OAuth fragment handled in
  `main.tsx`, §10 CSP); ADR-0003 (documents, `ops`/`docs`/`sync`/`blobSync` stores, origins, compaction, blobs, trash,
  invariants); ADR-0005 (§8 audio segments); PRD `SYNC-1`…`SYNC-6`, `HIST-1`, §11.5; R4b (native auth in the shell)

## Context
- Notes live on the device first (ADR-0003). Google Drive is the user's own replica and backup: every device must
  converge to the same notes, any single device may be lost, and nothing may ever be lost silently.
- **Drive v3 has no compare-and-swap** (no ETag/If-Match), batch requests are not transactional, lists can be briefly
  stale and names are not unique (R5 §3). A shared file that two devices rewrite would lose one device's changes.
- A browser PWA gets **1-hour access tokens and no refresh token** from Google's documented browser flows. Hidden
  iframes are blocked by third-party-cookie rules and our CSP (`frame-src 'none'`); popups are unreliable in Home
  Screen apps (R5 §1). Whether a Web client can exchange an authorization code from the browser without a secret is
  **unverified**.
- The app must never block writing on the network or on sign-in, and must cost nothing (Standard quota tier, no
  billing, no server of ours).

## Decision

### 1. Principles
1. **Local first.** Saving never depends on sync. Sync only reads what `DocStore` has already committed and writes
   remote changes through the same `ops` path (ADR-0003 §4).
2. **Every Drive file is immutable or has exactly one writer.** Content files are never rewritten; the only rewritten
   files are a device's own device file and derived PDF exports (§3).
3. **CRDT merges, not locks.** Applying any file is idempotent and order-independent (Yjs V2 updates).
4. **Err towards duplicates.** When bookkeeping is uncertain (crash, timeout, lost response) the engine uploads or
   downloads again. Duplicates are harmless; gaps are bugs.
5. **Paths are cosmetic; `appProperties` are authoritative.** Folders keep Drive tidy for humans; the engine finds its
   files by `appProperties` queries and the change feed, so duplicate folders never matter.
6. **Deletion is the most dangerous operation.** Remote files are deleted only when provably covered by a retained
   snapshot (§8), or moved to Drive's trash for user-initiated purges (§10).

### 2. Google project, scopes and publishing
- Scopes: **`https://www.googleapis.com/auth/drive.file` + `openid` + `email`** — all non-sensitive. `drive.appdata`
  is not used (its folder is deleted when the user removes the app). Restricted scopes (`drive`, `drive.readonly`,
  `drive.metadata*`) are never requested.
- With `drive.file` the app sees only files it created. Web and iOS clients **must live in the same Cloud project**
  so both see the same files (**unverified**, checked in SP1/B15).
- The OAuth app is **published to Production** (Testing gives 7-day refresh tokens), stays on the **Standard quota
  tier** (free), and no billing account is ever linked. A sync poll every 15 s costs ≈ 400 of the 325,000 units per
  user per minute.
- The **user** creates the project, the consent screen and the clients (Cloud Console steps in R5 §2). Workers never
  do this. The Web client ID is public, not a secret: it is injected at build time (`VITE_GOOGLE_CLIENT_ID`) and
  documented for self-hosting. **No client secret exists anywhere in the app or repo.**

### 3. Drive layout and file metadata
> Amended 2026-12-06 (A4 F4): *Use a new folder* snapshots set `forceApply: true`.
> Amended 2026-12-07 (B11v rulings): `versions/` holds flat `k=ver` manifests; `ver` files carry `nb`, `dev`, `sha`,
> `sch`.
> Amended 2026-12-08 (B11-fix rulings): a device whose root is not the oldest live root (two devices set up at once)
> moves to it with a re-seeding reset (diag `sync.rootSwitch`).
> Amended 2026-12-08 (B11-fix rulings): the active root's folders are every live `log`, `snap` and `blobs` folder
> under it, duplicates included, listed again at each full reconciliation; §9 and §10 work only in these.

```
NotEnoughNotes/                 folder in My Drive (the user may move or rename it)
  README.txt                    what this folder is, how to restore, "Made by Kav1n" (written once by its creator)
  Exports/                      human-readable PDF backups (§11), never read by sync
  sync/v1/                      machine data — not for manual editing
    devices/<deviceId>.json     single writer: that device
    log/<doc>.<deviceId>.<n>.nenlog     immutable Yjs update batches
    snap/<doc>.<deviceId>.<n>.nensnap   immutable full-state snapshots
    versions/<nb>.<deviceId>.<n>.nenver  immutable version manifests (P1, §11)
    blobs/<sha256>[.ext]        immutable content-addressed blobs (raw bytes)
```
- In names, `<doc>` is the doc id with `:` replaced by `_` (Windows-safe), `<nb>` is a notebook id and `<n>` is a
  per-device counter. Names are for humans only.
- **`appProperties`** (each key + value ≤ 124 bytes) on every machine file and folder:

| Key | Value | On |
|---|---|---|
| `nen` | `1` | everything the engine owns |
| `k` | `root`, `dir`, `dev`, `log`, `snap`, `blob`, `export`, `ver` (P1), `keys` (P2) | everything |
| `dir` | `sync`, `v1`, `devices`, `log`, `snap`, `blobs`, `versions`, `exports` | folders |
| `doc` | doc id (`lib`, `prefs`, `nb:<id>`, `pg:<id>`) | `log`, `snap` |
| `nb` | notebook id | `log`/`snap` of `nb:`/`pg:` docs, `export`, `ver` |
| `dev` | writer's device id | `log`, `snap`, `dev`, `ver` |
| `sha` | SHA-256 (lowercase hex) of the stored bytes | `log`, `snap`, `blob`, `ver` |
| `sch` | doc schema version at write time (`ver`: the `nb:` schema) | `log`, `snap`, `ver` |

- **Root discovery:** `files.list` with `appProperties has { key='k' and value='root' } and trashed=false`. If none
  exists the device creates the root and its folders (pre-generated ids, §6.4). If several exist (two devices set up
  at the same moment), **all are read**; new files go to the **oldest** (`createdTime`, then id); nothing is moved.
  Duplicate subfolders are handled the same way.
- **User actions on the folder:** moving or renaming it changes nothing. If the root is **trashed**, sync stops with
  the problem "Your NotEnoughNotes folder is in Google Drive's trash" and two actions: *Restore it* (`files.update
  {trashed:false}`) or *Use a new folder*. If it was **permanently deleted** (404), only *Use a new folder*. *Use a
  new folder* creates a new root and uploads a full snapshot of every local doc (header `forceApply: true`, §4, §8)
  plus every local blob. Local data is never touched.
- Files the user adds by hand are invisible under `drive.file` and are never touched.

### 4. File container (`sync/format`, pure, total decoder)
Log and snapshot files share one binary container; blobs are stored as their raw bytes.

| Bytes | Field |
|---|---|
| 0–3 | ASCII `NEN1` |
| 4 | container version = 1 |
| 5 | kind: 1 log, 2 snapshot, 3 version (P1) |
| 6 | payload codec: 0 none, 1 gzip (`CompressionStream`) |
| 7 | flags: bit 0 encrypted (P2); other bits 0 |
| 8–11 | header length H (u32 LE, ≤ 1 MiB) |
| 12… | header: UTF-8 JSON `{ doc, nb?, dev, schema, at, app, covers?, supersedes?, forceApply? }` |
| then | payload: a Yjs **V2** update (log), `encodeStateAsUpdateV2` state (snapshot) or a UTF-8 JSON manifest (version, §11) |

> Amended 2026-12-06 (A4 F4): snapshot header gains `forceApply?: true`.
> Amended 2026-12-07 (B11 rulings): gunzip is capped at 64 MiB per payload.
> Amended 2026-12-07 (B11v rulings): a kind 3 payload is a UTF-8 JSON version manifest of at most 1 MiB.
> Amended 2026-12-08 (B11-fix rulings): an unknown kind is `unsupported` (reason `kind`); a kind 3 payload must be a
> JSON object in strict UTF-8, at most 1 MiB also inside gunzip, with no Yjs check; otherwise it is `corrupt`.

- `forceApply?: true` (snapshots only) marks a recovery snapshot (§10) or a *Use a new folder* snapshot (§3). Such a
  snapshot is never skipped (§8); every device downloads and applies it.
- A version (kind 3) header has `doc` = `nb:<id>` and `nb`; its payload is the §11 manifest as UTF-8 JSON of at most
  1 MiB, validated field by field (`corrupt` otherwise) instead of the scratch `Y.Doc` decode.

- `sha` = SHA-256 of **all** stored bytes. It is written to `appProperties`, compared with Drive's `sha256Checksum`
  in the upload response and recomputed after every download.
- The decoder returns `ok`, `unsupported` (newer container version, unknown codec or flag) or `corrupt` (bad magic,
  truncation, hash mismatch, invalid header, payload that fails to decode in a scratch `Y.Doc`). It never throws and
  never allocates more than the stored length allows.
- Gunzip streams and aborts as `corrupt` once a payload's decompressed size passes 64 MiB (the ADR-0003 §10 `.ybin`
  cap reused), so a small hostile file cannot exhaust memory.
- Breaking format changes create `sync/v2/`; an app that finds a format it does not support stops writing it and
  shows "Update NotEnoughNotes to sync".

### 5. Local bookkeeping (IndexedDB, ADR-0003 §5 stores)
> Amended 2026-12-06 (A4 F2): `lastLocalAt` is a full `HlcTimestamp` from `userEdit: true` ops, never lowered.
> Amended 2026-12-06 (A4 F4): local purge deletes the doc's `sync` record.
> Amended 2026-12-07 (B11 rulings): additive meta key `sync.purgeTrashed`.
> Amended 2026-12-07 (B11w rulings): additive meta key `auth.redirect` (device-only, written only by B11w).
> Amended 2026-12-08 (B11-fix rulings): additive device-local meta keys `sync.voidHandled`, `sync.orphanSeen`,
> `sync.blobGone`, `sync.blobPurgeSeen` and `sync.blobGcWakeAt` (a reset clears them), and `purge.recoveryIntents`.
> Amended 2026-12-08 (B11-fix rulings): optional `sync` field `unapplied`: listed `nb:`/`pg:` files not yet applied
> (B2 blob GC holds the notebook meanwhile). A reset drops it, sets `uploadedOpId: 0` and keeps only `newerSchema`.

- **`sync`** (key `docId`): `{ docId, uploadedOpId, compactedLocalThrough, syncedSV, applied: fileId[], pending?,
  pendingSnap?, lastLocalAt: HlcTimestamp | null, problem? }`. A local purge deletes the record together with
  `docs[docId]` and the doc's `ops` (§10), so a later restore never skips files on stale `applied` ids.
  - `applied` = Drive file ids of logs and snapshots whose content is in the local stored state (downloaded and
    committed, uploaded by this device, or skipped as already contained, §8). Ids are removed when the change feed
    reports the file deleted, which keeps the list small.
  - `syncedSV` = a **conservative lower bound** of the state vector known to be on Drive. It only advances for
    client ranges proven contiguous; any lower bound is safe (uploads get bigger, never incomplete).
  - `pending` = the upload in flight: `{ fileId, name, bytes, opIdMax, svAfter }`, written **before** the request.
  - `lastLocalAt` = the newest `at` (full `HlcTimestamp`) of the `userEdit: true` ops that compaction removed.
    Compaction sets it to `maxHlc(existing, maxUserEditAtInBatch)` and never clears or lowers it; `seed`, `system` and
    `remote` ops never advance it. `DocStore.lastLocalAt(docId)` also looks at the `userEdit: true` ops still stored
    (ADR-0003 §4). All comparisons use `compareHlc`. Used by the purge rule in §10.
- **`blobSync`** (key `sha256`): `{ state: 'local' | 'uploading' | 'uploaded' | 'remote' | 'downloading' |
  'present', fileId?, session?: { uri, offset, startedAt }, owners: (notebookId | 'lib')[], lazy, attempts,
  problem? }`.
- **`meta`** (device-only): `auth` (§13), `sync.binding` `{ sub, email, rootId }`, `sync.folders`,
  `sync.pageToken`, `sync.idPool` (pre-generated file ids), `sync.counter`, `sync.lastReconcileAt`,
  `sync.lastPullAt`, `sync.purgeTrashed` (additive: Drive-trash progress of a local purge, §10, so a restarted
  sweep skips files it already trashed), `auth.redirect` (additive, device-only, never synced: one record
  `{ pending: { state, createdAt, returnRoute, mode: 'interactive' | 'silent', resume? } | null,
  lastOutcome?: { outcome, at }, lastSilentAt? }` for the §13.1 redirect; B2 types the value `unknown`; only B11w's
  redirect code reads and writes it, and `lastSilentAt` survives reloads so the 30-min limit holds).

### 6. Push
> Amended 2026-12-06 (A4 F2): `seed` ops never make a doc dirty; seed structs reach Drive only inside other uploads.
> Amended 2026-12-06 (A4 F5): sibling-tab local commits start the leader's push timer; push-on-hide follows §12.
> Amended 2026-12-06 (A4 F10): push-on-hide runs directly, not through the scheduler.
> Amended 2026-12-06 (A4 F13): a checksum mismatch re-uploads under a new file id.
> Amended 2026-12-08 (B11-fix rulings): `uploadedOpId` moves past remote and seed ops when no local op is above it,
> no upload is pending and no catch-up runs, in one `ops`+`sync` transaction that re-checks all three.
> Amended 2026-12-08 (B11-fix rulings): the 256 KB check reads only docs with a local commit since its last run, on
> the leader; pending counts use key cursors (`src/storage/opsQuery.ts`); neither runs during Pencil contact.
> Amended 2026-12-08 (B11-fix rulings): the first cycle after start, `offline`, a blocked state, an auth error or
> taking `nen-sync` pulls and runs the purge sweep before it pushes; until then push-on-hide returns `'nothing'`.
> Amended 2026-12-08 (B11-fix rulings): a `409` followed by a `404` on one id means a burned id (Drive never takes
> an id twice): the upload or the device file moves to a fresh `idPool` id.

1. **Dirty docs.** A doc needs an upload when it has `local: true` ops with `id > uploadedOpId`, or
   `compactedLocalThrough > uploadedOpId`. Pending blobs are tracked in `blobSync`. Origin `seed` ops are stored
   `local: false, userEdit: false` and never make a doc dirty: every device applies the identical frozen Welcome
   bytes, so Yjs deduplicates them, and the seed structs reach Drive only inside a snapshot or a full-state
   (catch-up) upload made for another reason (ADR-0003 §1, §4).
2. **When.** Per doc: 4 s after its last local op, at most 30 s after its oldest unuploaded op, or as soon as 256 KB
   are pending. Local ops committed in a sibling tab count: the leader starts the same 4 s timer when it receives a
   `{ type: 'committed', docIds, local: true }` message on `nen-docs` (§12). Immediately on `visibilitychange →
   hidden` (best effort, the page may be frozen; the flush and payload build run directly, not through the scheduler,
   ADR-0002 §3; lock rules in §12) and on "Sync now".
3. **Payload** (built from **stored data**, never from memory, in one `readonly` transaction):
   - *Fast path* (no unuploaded op was compacted): `mergeUpdatesV2` of the doc's local ops after `uploadedOpId`.
   - *Catch-up path* (otherwise, or after any doubt): `diffUpdateV2(stored state + all ops, syncedSV)`. It always
     carries the whole delete set, so pure deletions are never missed.
4. **Idempotent create.** Ids come from `files.generateIds` (pooled in `meta`). The engine writes `pending` (bytes
   and id), then creates the file with that id: multipart for ≤ 5 MB, resumable above (4 MiB chunks, session URI
   persisted so uploads resume across launches for up to a week). After a timeout, network error or crash it first
   calls `files.get(id)`: if the file exists with the same `sha` it counts as uploaded; otherwise the same bytes are
   sent again with the same id. A response whose `sha256Checksum` differs from ours means the file is deleted and
   the bytes are re-sent under a **new** id taken from `idPool`; `pending.fileId` is updated to that id before the
   request.
5. **Confirm** (one `readwrite` transaction on `sync`): set `uploadedOpId = opIdMax`, advance `syncedSV`, add the
   file id to `applied`, clear `pending`. Only now is the change **backed up** (§14).
6. **Order.** All pending blobs owned by a notebook are uploaded before that notebook's logs (`lib` logs wait only
   for `lib`-owned blobs). Docs upload in the order `lib`, `prefs`, `nb:*`, `pg:*`. Uploads per doc are sequential;
   up to 2 requests run in parallel overall.
7. **Never uploaded:** origin `remote`, `tab` and `load` data on its own (it is already on Drive or in another tab's
   ops), and any doc whose `meta.schema` is newer than this app supports (ADR-0003 §8).

### 7. Pull
> Amended 2026-12-06 (A4 F3): §7.8 defers remote applies to a page whose text box is being typed in.
> Amended 2026-12-06 (A4 F4): every pull runs the remote-purge sweep (§10).
> Amended 2026-12-08 (B11-fix rulings): own files are skipped through `applied`, not by `dev` (an undone purge must
> re-apply them); listed `nb:`/`pg:` files not yet applied are kept in the `sync` field `unapplied` (§5).
> Amended 2026-12-08 (B11-fix rulings): a recorded newer schema blocks uploads only while this build cannot read it
> (`blockingSchema`); `dropReseed` happens only for a doc with no local state, never for a newer schema.

1. **Change feed.** `changes.list` from `sync.pageToken` with `spaces=drive`, `includeRemoved=true`, `pageSize=1000`
   and `fields=nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,parents,trashed,appProperties,
   size,sha256Checksum,createdTime))`. `changes.watch` needs a server and is not used.
2. **Filter.** Only files with `nen=1` matter; own files (`dev` = this device) are skipped; the root's `trashed`
   state is watched (§3).
3. **Apply** each `log`/`snap` (snapshots per §8): download (`alt=media`, up to 4 in parallel), decode and verify,
   then call `DocStore.applyRemote(docId, update, mutate)` (ADR-0003 §4). It is **always** one `readwrite`
   transaction that appends the update to `ops` (`local: false`) and, through the synchronous `mutate` callback,
   adds the file id to `applied`. Only after that transaction commits is the update applied to the doc if it is
   loaded (origin `remote`, which DocStore does not persist a second time) and broadcast to other tabs. A file id
   therefore enters `applied` only in the transaction that commits its `ops` write. Trashed files are still
   applied: they can be read for 30 days.
4. **Page token.** The next token is persisted only after every change in the page has committed (including
   `blobSync` records for new blobs). A crash re-processes the page; applying is idempotent.
5. **Bad files.** `corrupt` → re-download up to 3 times with backoff, then quarantine (`sync.problem`, diagnostics,
   retried daily); the rest of the doc keeps syncing. `unsupported` → kept unapplied, retried after an app update;
   the notebook shows "Update NotEnoughNotes to sync this notebook".
6. **Newer schema.** Updates are CRDT data, so they are applied even when the doc's `meta.schema` becomes newer; the
   doc then opens read-only (ADR-0003 §8) and is never uploaded. Unknown doc kinds are stored and preserved, never
   interpreted.
7. **Reconciliation** (bootstrap on a new device or after data loss, every 24 h, after an invalid page token, and on
   *Repair sync*): take a new start page token first, then list every live `snap` and `log` file and apply what is
   not in `applied` (§8 for snapshot choice), in the order `lib`, `prefs`, `nb:*`, page docs of the open notebook,
   then the rest. Opening a notebook calls `prioritize(notebookId)`.
8. **Cost control.** While a pen or finger is down nothing is applied; applying waits 150 ms after the last contact
   (ADR-0002 §3). An update larger than 256 KB for a loaded doc waits for 1 s without contact. **Text guard:**
   `applyRemote` for a loaded page doc that has a focused text box is deferred while `isComposing` is true or less
   than 150 ms has passed since the last keystroke; the deferral is capped at 2 s, so sync never stalls. The `ops`
   append is not deferred, only the apply to the loaded doc (ADR-0005 §4).
9. **Purge sweep.** After each pull commits, the remote-purge sweep of §10 runs (also at boot).

### 8. Snapshots and compaction
> Amended 2026-12-06 (A4 F4): skipping requires all four conditions; `forceApply` snapshots are always applied.
> Amended 2026-12-06 (A4 F13): snapshot age comes from Drive `createdTime` and the response `Date` header.
> Amended 2026-12-08 (B11-fix rulings): a snapshot is downloaded and verified (S5) before the four-condition skip
> decides, since `covers` and `forceApply` are in its header; a skip saves only the apply.

- **When.** A device writes a snapshot of a doc when it has ≥ 32 live logs or ≥ 1 MB of logs, no log for 10 min, and
  **no pending local changes** for that doc, after it has applied (or skipped, below) **every live snapshot** of the
  doc. Concurrent snapshots from two devices are valid and simply both retained.
- **Content.** `encodeStateAsUpdateV2` of the stored state, with header `covers` = the log ids in `applied` and
  `supersedes` = the snapshot ids in `applied`.
- **Skipping.** A device may add a snapshot id to `applied` without downloading it **only if all hold**:
  (1) `covers ∪ supersedes` is non-empty; (2) the header lacks `forceApply: true` (recovery snapshots, §10, and
  *Use a new folder* snapshots, §3, set it); (3) the device has local stored state (`docs[docId]` or `ops`) for the
  doc; (4) every id in `covers ∪ supersedes` is in `sync[docId].applied`. The no-pending-changes rule guarantees such
  a snapshot holds nothing else. Otherwise the snapshot is downloaded and applied.
- **Bootstrap choice.** Download live snapshots newest first and skip any listed in the `supersedes` of one already
  applied; then apply every live log not covered.
- **Deleting covered logs.** A log may be **deleted** (`files.delete`) only when a retained snapshot lists it in
  `covers`, the snapshot's upload was confirmed, and the snapshot is ≥ 24 h old (so active devices apply small logs
  instead of the snapshot). Age is Drive's `createdTime` measured against the `Date` header of the current Drive
  response, never `header.at` or the device clock. Normally the snapshot author does this; any device may after 7 days. A 404 means already
  deleted.
- **Retiring snapshots.** A snapshot may be deleted when another retained snapshot lists it in `supersedes` (directly
  or transitively) and that one is ≥ 24 h old (age as above), unless a retained version (P1, §11) references it. There is therefore
  always a chain of retained snapshots covering every deleted log.
- Device files play no part in these rules: there are no acknowledgements and no "retired devices" (R5 proposed
  them; exact coverage lists make them unnecessary). A device offline for months downloads the latest snapshots.
- Compaction is background work: foreground, online, idle, never while a pen or finger is down.

### 9. Blobs (images, PDFs, audio)
> Amended 2026-12-08 (B11-fix rulings): dedupe, untrash and remote GC use only the active root's `blobs` folders
> (§3); a copy elsewhere is only a download fallback (diag `sync.blobOutsideRoot`).
> Amended 2026-12-08 (B11-fix rulings): downloads go visible, prioritized, recent, then the rest; `notUploadedYet`
> names the uploading device from `devices/*.json` when known.
> Amended 2026-12-08 (B11-fix rulings): remote GC runs only with a complete view: every live doc file applied, no
> doc problem or pending upload, no dirty `nb:` or `lib` doc, and every library notebook held locally.
> Amended 2026-12-08 (B11-fix rulings): it trashes a sha in no live registry whose file was created ≥ 24 h before
> the listing's `Date`, seen purged here ≥ 24 h ago or unregistered ≥ 60 days (90 with B2's 30) (`sync.blobGone`).

- **Upload eagerly**, every kind, before the logs that reference them (§6.6). Before uploading, `files.list` by
  `sha` dedupes against blobs another device already uploaded. Audio segments upload as each segment is finalised
  (ADR-0005 §8).
- **Download:** images and PDFs eagerly in the background (visible pages first, then the open notebook, recent
  notebooks, the rest); **audio lazily** when played or exported (a device-only setting to keep audio offline is
  P1). A missing blob renders the ADR-0003 §6 placeholder in one of three states: *downloading*, *available when
  online* or *not uploaded yet from <device>*.
- **Verification:** SHA-256 of the received bytes must equal the name/`sha` and Drive's `sha256Checksum`; large files
  are hashed in a stream (ADR-0003 §6). Downloads above 32 MB resume with `Range`.
- **Self-healing:** a device that references a blob in a live asset-registry entry and sees its Drive file trashed or
  deleted untrashes it or uploads it again.
- **Remote GC:** a Drive blob is trashed (not deleted) only when every asset-registry entry for its hash is in a
  purged notebook or has `unrefAt` older than 90 days, and no retained version references it.

### 10. Deletion, purge and recovery
> Amended 2026-12-06 (A4 F2): the recovery check compares `lastLocalAt` as `HlcTimestamp` with `compareHlc`.
> Amended 2026-12-06 (A4 F4): local purge deletes `sync`; remote purge is an idempotent sweep; recovery snapshots set `forceApply`.
> Amended 2026-12-08 (B11-fix rulings): a void marker is never cleared. Each device handles it once, recorded in
> `sync.voidHandled` after every step succeeded; a holder uploads `forceApply` snapshots of the target docs it holds.
> Amended 2026-12-08 (B11-fix rulings): a device that holds nothing of the target untrashes its files in the active
> root, except those of a validly purged page, drops its `sync.purgeTrashed` record and creates no doc.
> Amended 2026-12-08 (B11-fix rulings): the recovery dedupe is device-local (`purge.recoveries`, with a
> `purge.recoveryIntents` entry written before the copy); two devices with post-delete edits make two copies.
> Amended 2026-12-08 (B11-fix rulings): pull trashes late files of a validly purged page unread, as for notebooks;
> a target purged here again (a file reached its doc) has its Drive files listed and trashed again.
> Amended 2026-12-08 (B11-fix rulings): an orphan `nb:` doc is re-linked only after two full reconciliations
> ≥ 24 h apart (`ORPHAN_RELINK_AFTER_MS`, `sync.orphanSeen`; diags `sync.orphansSeen`, `sync.orphansRelinked`).

- **Two layers of trash.** In-app Trash keeps deleted items for 30 days (ADR-0003 §10); a purge moves the notebook's
  Drive files (`files.list` by `nb`) to **Drive's trash** (`files.update {trashed:true}`) for 30 more days.
- **Purge leaves a marker, never deletes the entry** (amends ADR-0003 §2 and §10). Purging a notebook, page or
  recording sets `purgedAt` (HLC) and `purgeOf` (the `deletedAt` value it acted on) on the entry, which stays as a
  tiny hidden tombstone. A purge is **valid only while `deletedAt` still equals `purgeOf`**.
- **Restore-versus-purge race:** if a device restores the item (clearing `deletedAt`) concurrently with a purge, the
  merged entry has a void marker. Any device that sees a void marker clears it, untrashes the item's Drive files and
  uploads full snapshots (header `forceApply: true`, §8) of the docs it still has; the purging device downloads them
  again. Nothing vanishes.
- **Local purge** deletes, for each purged doc, `docs[docId]`, its `ops` and `sync[docId]` together. If the editor
  for that notebook is open, it closes or navigates away first.
- **Remote purge on another device** is an idempotent **reconciliation sweep**, run after every pull (§7.9) and at
  boot, over every `lib`/`nb:` entry that has a valid `purgedAt` but still has local `docs` or `ops`. A crash at any
  point only makes the next sweep repeat the work. For each such item the device deletes its local copies, **unless
  it changed the item after `deletedAt` or still has unuploaded changes to it** (unuploaded: local ops beyond
  `uploadedOpId`; changed after: the newest `DocStore.lastLocalAt` of the item's docs — for a notebook its `nb:` doc
  and page docs, for a page its `pg:` doc, for a recording its `nb:` doc — a full `HlcTimestamp` compared with
  `compareHlc`). In that case it first saves the content as a copy with new ids ("Recovered <title>", with
  `recoveredFrom: oldId` on the new `lib` entry, so a repeated sweep finds the copy instead of making a second one).
  The copy commits through `DocStore` **before** the old `docs`, `ops` and `sync` are deleted; it uploads like any
  local change. Clock skew can only make the time check create an unneeded copy, or miss changes that were already
  uploaded, which then sat in Trash on every device for 30 days.
- Log or snapshot files of a validly purged notebook that appear later (an offline device catching up) are trashed by
  whoever sees them.
- **Account binding.** The first successful sign-in binds the library to the account (`sync.binding.sub`). Signing in
  with a different account never merges silently: the app asks "Merge this iPad's notes into <email>'s Google
  Drive?" (*Merge* / *Cancel*). Signing out stops sync and keeps all local data and bookkeeping, so signing in again
  resumes without a full upload.

### 11. Versions and backups
> Amended 2026-12-07 (B11v rulings): flat `versions/` files; UTC buckets keep their oldest manifest; every device
> reads the retained manifests before §8 and §9 deletions.
> Amended 2026-12-08 (B11-fix rulings): a PDF export update checks `sha256Checksum` and retries once on a mismatch
> (`EXPORT_UPDATE_ATTEMPTS` = 2); a second mismatch fails that export with a retryable error.

- **Version history (P1, `SYNC-4`):** once a day for each notebook changed that day, when it is idle, the device
  snapshots every doc of the notebook that has uncovered logs and writes a version manifest (`k=ver`, kind 3, flat in
  `versions/`, §3, §4; JSON: notebook id, time, the snapshot id and `sha` of every doc, the blob hashes) **after**
  those snapshots. Retention: the latest, plus daily for 7 days, weekly for 8 weeks and monthly for 12 months, in UTC
  day, ISO week and calendar month buckets that each keep their **oldest** manifest, so two devices pruning at once
  agree. Snapshots and blobs referenced by a retained manifest are retained, and every device reads all retained
  manifests before §8 snapshot retirement and §9 remote blob GC. Restore always creates a copy (ADR-0003 §10).
- **`.nenbackup`** (P1, `SYNC-5`) is local (ADR-0003 §10) and does not depend on Drive.
- **PDF exports** (`SYNC-3`): "Export PDF backups" writes vector PDFs to `Exports/<notebook title>.pdf` (`k=export`,
  `nb`), updated in place by the exporting device. Exports are derived, so last-writer-wins is acceptable; they are
  never read back. Automatic periodic export is a later option.

### 12. Scheduling, triggers and failures
> Amended 2026-12-06 (A4 F5): only a visible tab holds `nen-sync`; hidden tabs push once and release; `committed` broadcast.
> Amended 2026-12-08 (B11-fix rulings): after start and after a reconnect the first cycle pulls before it pushes (§6).
> Amended 2026-12-08 (B11-fix rulings): no Drive work (cycle, pull, purge sweep, remote blob GC, compaction,
> `syncNow`) before `docStore.recovered()` is `true`; push-on-hide returns `'nothing'`; after `false`, none at all.
> Amended 2026-12-08 (B11-fix rulings): no Drive work starts during Pencil contact. Triggers wait for
> `scheduler.quiet()` (150 ms after contact) and run once; each request waits at `DriveClientDeps.gate`; the hide
> push never waits.

| Setting | Value (tunable in `sync/config.ts`) |
|---|---|
| Poll while the editor is open and used in the last 5 min | every 15 s |
| Poll otherwise, in the foreground | every 60 s |
| Hidden | no polling; flush, one push attempt bounded to 4 s, then release `nen-sync` |
| Other triggers | app visible, `online`, local change (§6.2), token renewed, "Sync now" |
| Backoff | full jitter, 1 s doubling to 5 min; honour `Retry-After`; on 429, 403 rate limits, 5xx, network errors |
| Timeouts | 30 s for metadata; 30 s + 10 s per MB for media |
| Parallelism | 2 uploads, 4 downloads |

- **One leader.** Only the tab holding the `nen-sync` Web Lock talks to Drive (ADR-0003 §5). Only a **visible** tab
  holds `nen-sync` continuously. When the leader becomes hidden it runs `docStore.flush()` and one push attempt
  bounded to 4 s, then **releases** the lock so any visible tab takes leadership at once. A hidden tab acquires the
  lock only for the duration of its own push-on-hide. Every update the leader writes to `ops` (including direct
  appends for unloaded docs) is posted on `nen-docs`, so other tabs stay current.
- **Committed broadcast.** `DocStore` posts `{ type: 'committed', docIds, local }` on `nen-docs` after every `ops`
  commit in any tab (ADR-0003 §5). The leader starts its 4 s push timer (§6.2) for `local: true` commits made in
  sibling tabs.
- A cycle pushes first (get data off the device), then pulls. One cycle runs at a time.
- **Offline** is detected from failed requests and `navigator.onLine`; recovery probes with
  `changes.getStartPageToken` on `online`, on focus and on the backoff timer.
- **Error classes** (`DriveClient`): retryable (5xx, 429, rate-limit 403, network, timeout); auth (401, revoked);
  storage full (403 `storageQuotaExceeded` → problem "Your Google Drive is full", retried every 30 min);
  not found (folder handling §3, missing blob §9); conflict (§6.4); fatal (logged without content, shown in
  diagnostics).
- The service worker never caches Google API traffic.

### 13. Sign-in and tokens
> Amended 2026-12-06 (A4 F14): `completeAuthRedirect` is purely local; userinfo is verified asynchronously before sync starts; no-referrer meta.
> Amended 2026-12-07 (B11w rulings): the pending `state` and return route live in the `auth.redirect` meta key (§5).
> Amended 2026-12-08 (B11w): a safe moment also needs the app visible; silent renewal checks again after the flush
> and right before `nav.assign`, and on a failed check stays put, withdraws its redirect and returns the budget.
> Amended 2026-12-08 (B11w): no silent retry for a token Google answered with `login_required`,
> `interaction_required` or `consent_required`; a userinfo 403 counts as a 401 (Reconnect).
> Amended 2026-12-08 (B11w): sign-out deletes `meta.auth` before the best-effort revoke (a POST form body); *Merge*
> stores `verified: true` only after `adoptAccount` succeeds.
> Amended 2026-12-08 (B11w): boot replaces the URL with `#/` before any `await` and imports the redirect code only
> when the fragment may hold an auth answer.

**13.1 PWA and desktop browsers (default, P0): OAuth redirect with the token response, no Google script.**
- Sign-in navigates the top-level page to `https://accounts.google.com/o/oauth2/v2/auth` with `client_id`,
  `redirect_uri` = the app's own URL (registered exactly, works on any static host), `response_type=token`, the §2
  scopes, `include_granted_scopes=true`, a random 128-bit `state`, `prompt=select_account` on first sign-in and
  `login_hint=<email>` afterwards. The pending `state` and the route to return to are stored in `meta` under
  `auth.redirect` (§5).
- `main.tsx` calls `completeAuthRedirect()` **before the router starts** (ADR-0002 §4). It is purely local (no
  network): it checks `state` (single use, < 10 min old), first runs `history.replaceState` to the saved route after
  validating it as a `#/…` app route (so the token fragment leaves the URL at once), then stores
  `{ accessToken, expiresAt, scopes, verified: false }` in `meta.auth`.
- `AuthProvider` then verifies the token asynchronously: it reads `sub`/`email` from
  `https://www.googleapis.com/oauth2/v3/userinfo` and checks `sub` against `sync.binding.sub` (§10). Only then is the
  token marked `verified: true` and `SyncEngine` enabled. A missing `drive.file` grant (granular consent) shows
  "NotEnoughNotes needs access to its own Drive folder" with *Try again*.
- `index.html` carries `<meta name="referrer" content="no-referrer">` (added by B0).
- **Silent renewal** is a top-level `prompt=none` redirect, run only at a **safe moment**: online; token expired or
  expiring within 5 min; changes waiting to upload **or** the last successful pull older than 10 min; no pen or
  finger contact and no input for ≥ 60 s, **or** the app has just become visible after ≥ 60 s in the background and
  has had no input yet; no recording or playback; no focused text box or IME composition; no open form with unsaved
  input; `DocStore` saved. At most one attempt per 30 min. Before leaving, the app flushes and stores the route,
  page and camera, so it comes back exactly where it was.
- If renewal is not possible, or returns `login_required`/`interaction_required`/`consent_required`, the status
  becomes **Reconnect**: a quiet, non-modal chip; tapping it runs the interactive redirect. Writing is never blocked.
- Tokens are device-only (`meta.auth`), never logged and never synced; sign-out revokes the token (best effort) and
  deletes it.

**13.2 Native shell (Stage B, `APP-2`):** an iOS-type client in the same project; `ASWebAuthenticationSession` +
PKCE (GoogleSignIn-iOS or AppAuth-iOS, both Apache-2.0); refresh token in the Keychain. JavaScript receives access
tokens through `PlatformBridge` (ADR-0006), so silent renewal is invisible. If Google APIs reject the
`capacitor://` origin for CORS, `DriveClient` uses the bridge's native HTTP.

**13.3 Upgrade if SP1 proves it:** authorization code + PKCE (+ DPoP with a non-extractable WebCrypto key, if Google
supports it) exchanged from the browser, with the refresh token in IndexedDB in Home Screen apps. Adopted only if a
real Web client shows: secretless exchange works, `oauth2.googleapis.com` answers browser requests with CORS, refresh
works, and all of it works in an iPadOS 27 Home Screen app. A token relay server is **not** used unless the user
explicitly approves hosting one.

> Amended 2026-12-08 (coordinator, B11w SP1a): SP1a ran on Kavin's real Web application client in desktop Chrome 159
> (commit `60f34aa`, report in `docs/notes/B11w.md` §SP1): 19 passed, 1 failed, 2 skipped, 1 info. The secretless
> code + PKCE exchange failed: the token endpoint answered 400 `invalid_request`, "client_secret is missing." (readable
> through CORS), and the DPoP variant failed the same way. **§13.3 is not adopted**; §13.1 stays the web design, and
> SP1a confirmed it end to end: redirect sign-in with the token response, `prompt=none` renewal, revoke through CORS,
> `interaction_required` from `prompt=none` after a revoke, and re-consent with the earlier `drive.file` files still
> readable. Drive facts for §6 and §9: the `Date` response header is readable through CORS (B11 takes the clock skew
> from it); the resumable session `Location` and the `Range` header of a 308 are readable; chunks after the first need
> no `Authorization`; `Content-Range` of a 206 download is **not** readable, so code never depends on it; a second
> create with one generated id answers 409 `fileIdInUse`; `sha256Checksum` comes back on create and on get; media
> downloads stay on `www.googleapis.com`. SP1b (iPad Safari and the Home Screen app) is still open.

- All three implement one `AuthProvider` interface (§15); the engine never knows which one it has.

### 14. Status and UI contract (`SYNC-3`)
> Amended 2026-12-06 (A4 additional 1): six global states unchanged; per-notebook problems are badges plus one popover row; announcements are polite only.
> Amended 2026-12-07 (B11 rulings): followers mirror the leader's status over the `nen-sync-status` channel.
> Amended 2026-12-08 (B11-fix rulings): a pending stash recovery reads `syncing`; a failed one reads `error` with
> `sync.failing` (a reload retries); a tab mirrors the leader only after its own recovery.
> Amended 2026-12-08 (B11w): auth `unverified` shows `syncing` (`offline` when offline), never an engine state; a
> missing `drive.file` grant (S8) shows `error`; `reconnect` gives way to an engine `error`.

| State | Meaning |
|---|---|
| `off` | not signed in (local only; Settings offers *Turn on sync*) |
| `syncing` | uploading or downloading |
| `synced` | nothing pending and a pull succeeded within two poll intervals |
| `offline` | no network; pending work waits |
| `reconnect` | a token is needed and cannot be renewed silently right now |
| `error` | needs attention: folder trashed or deleted, Drive full, app update needed, failures for > 30 min |

- Precedence: `error` > `reconnect` > `offline` > `syncing` > `synced`. The popover shows the account, last
  successful sync, pending changes and files, current activity, problems with their actions, and *Sync now*.
- **Saved** (committed to IndexedDB, ADR-0003) and **backed up** (confirmed on Drive, §6.5) are different words and
  never mixed.
- **Per-notebook problems** (a quarantined file, or read-only because of a newer schema) appear as a badge on that
  notebook's card and row, plus one problem row in the sync popover. They never become a seventh global state and
  never set `error`.
- Transitions to `error`, `reconnect` and `offline` are announced to assistive technologies with polite
  announcements only (never assertive); `syncing` flicker is not announced.
- **Status across tabs:** only the leader (§12) runs cycles. It posts its status snapshot on the `nen-sync-status`
  `BroadcastChannel` (codes, counts and timestamps only; never a token, header, title or payload). Followers mirror
  it; after two poll intervals without a leader message they compute their status locally from `meta` and `sync`.

### 15. Module structure (`src/sync/`)
> Amended 2026-12-07 (B11 rulings): `SyncHandle`; fast-check arbitraries and the device factory move to
> `src/test/sync/`.
| Path | Contents |
|---|---|
| `drive/` | `DriveClient`: typed REST over `fetch` (create multipart/resumable, get, media with `Range`, list, update, delete, generateIds, changes, userinfo), error classes, backoff, timeouts, `AbortSignal` |
| `auth/` | `AuthProvider` interface; `WebTokenAuth` (§13.1), `WebCodeAuth` (§13.3, only if SP1 passes), `NativeAuth` (§13.2 via `platform`); `completeAuthRedirect()` for `main.tsx` |
| `format/` | container codec, names, `appProperties` schema, device file schema, README text |
| `engine/` | `SyncEngine`, push, pull, reconcile, compactor, blobs, purge, status store |
| `testing/` | `FakeDrive` (Drive v3 behind a `fetch` handler), `FakeAuth` and other fakes, simulator core |
| `src/test/sync/` | fast-check arbitraries and the simulated-device factory (test-only, outside `src/sync/`) |
| `config.ts`, `index.ts` | constants (§12); public API |

```ts
interface SyncEngine {
  start(): void; stop(): Promise<void>;
  status(): SyncStatus; subscribe(listener: () => void): () => void;
  syncNow(): Promise<void>;
  prioritize(notebookId: string): void;
  requestBlob(sha256: string, priority: 'visible' | 'soon' | 'background'): Promise<Blob>;
  signIn(): Promise<void>; signOut(): Promise<void>;
}
interface AuthProvider {
  readonly kind: 'web-token' | 'web-code' | 'native';
  state(): AuthState; subscribe(listener: () => void): () => void;
  getAccessToken(): Promise<string | null>;            // never navigates or shows UI
  renewSilently(): Promise<'renewed' | 'navigating' | 'unavailable'>;
  signIn(): Promise<void>; signOut(): Promise<void>;    // user gesture; may navigate
}
interface SyncHandle {                                  // returned by createSyncEngine(deps)
  readonly engine: SyncEngine;
  pushOnHide(): Promise<'pushed' | 'nothing' | 'timedOut' | 'notLeader'>;
  resolve(action: 'restoreFolder' | 'useNewFolder' | 'repair' | 'retryNow' | 'adoptAccount'): Promise<void>;
  writeExport(notebookId: string, title: string, pdf: Blob): Promise<void>;
  dispose(): Promise<void>;
}
```
- `SyncHandle` keeps `SyncEngine` as accepted and carries the extra entry points. `pushOnHide()` first awaits
  `docStore.flush()`, then runs one push bounded to 4 s directly (§6, §12). A tab that is not the leader tries the
  `nen-sync` lock with `ifAvailable` for that push only, and returns `'notLeader'` when the lock is unavailable.
  `resolve('adoptAccount')` runs only after the user confirms the §10 different-account prompt.
- Dependencies follow ADR-0002 §2 (`storage`, `model`, `platform`, `lib`, `yjs`). Sync runs on the main thread in
  scheduler slices (ADR-0002 §3); hashing, compression and network are asynchronous.
- **Device file** (`devices/<deviceId>.json`, written ≤ 1 per hour and on version change): `{ deviceId, name,
  platform, appVersion, schemas, container, createdAt, lastSeen }`. It is informational (Settings, "your other iPad
  uses a newer version" notices, diagnostics) and plays no part in correctness.

### 16. End-to-end encryption (P2, `SYNC-6`, outline)
> Amended 2026-12-07 (B11v rulings): owner is the backlog task B11e; B11v builds no encryption.

Opt-in, with an explicit warning that a lost passphrase cannot be recovered. A random data key encrypts each payload
and blob with AES-256-GCM (random 96-bit IV per file, container flag bit 0); the data key is wrapped with a key
derived from the passphrase by PBKDF2-SHA256 (≥ 600,000 iterations) and stored in immutable `keys` files. `sha` is
computed over ciphertext and blob names become an HMAC of the plaintext hash. Details come in an amendment before
P2 work starts.

### 17. Sync invariants (each one has tests)
1. Saving never waits for sync or sign-in.
2. No Drive file is ever rewritten except a device's own device file and PDF exports.
3. A local change counts as backed up only after Drive confirmed a file containing it with a matching hash.
4. A remote file counts as applied only after its `ops` write committed; the page token advances only after that.
5. Every file is verified (hash, container, scratch decode) before it is applied; bad files never reach a doc.
6. A log is deleted only when a retained, confirmed, ≥ 24 h old snapshot lists it in `covers`; a snapshot only when
   a retained one supersedes it.
7. Remote changes never delete local data; purges follow §10 and never erase changes made after the deletion.
8. A doc with a newer schema is never uploaded to, and an unsupported file is never applied or deleted.
9. A blob referenced by a live asset-registry entry on any device is eventually present and untrashed on Drive.
10. Repeating any sync step (after a crash, timeout or duplicate) never changes the converged result.

## Options considered
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **Immutable per-device logs + snapshots in a visible `drive.file` folder** | No lost writes without CAS; user-visible backup; free | More files; compaction needed | **Chosen** |
| One Drive file per doc, rewritten | Simple | Concurrent writers overwrite each other (no ETag/If-Match) | Rejected |
| `appDataFolder` as the store | Hidden, tidy | Deleted when the app is removed; invisible to the user | Rejected |
| Full `drive` scope | Can see manual uploads | Restricted scope: verification and security assessment | Rejected |
| Device acknowledgements + retirement for compaction (R5) | Well known | Needs every device current; stalls when one is offline | Replaced by exact `covers`/`supersedes` lists |
| Per-doc subfolders | Browsable | Hundreds of folders, duplicate-folder races, extra requests | Rejected (flat + `appProperties`) |
| One log file spanning several docs | Fewer requests | Complicates coverage and purge | Rejected |
| `changes.watch` push | Instant | Needs an HTTPS webhook server | Rejected (polling) |
| Own sync server (y-websocket etc.) | Real time | Hosting cost; not the user's own Drive | Rejected |
| Google Identity Services script | Official helper | Third-party script (CSP), popups unreliable in Home Screen apps | Rejected (plain redirect) |
| Hidden-iframe `prompt=none` | Invisible renewal | Blocked by third-party-cookie rules and `frame-src 'none'` | Rejected |
| Browser code + PKCE | Refresh tokens, invisible renewal | Secretless exchange and CORS unverified | Conditional on SP1 (§13.3) |
| Token relay server | Refresh tokens in any browser | Hosting, a secret to guard, third-party service | Only with the user's explicit approval |
| Native shell auth | Durable, invisible renewal | Needs Stage B (Mac CI, Apple ID) | Planned (`APP-2`) |

## Consequences
> Amended 2026-12-06 (A4 F2): amendments list names `HlcTimestamp`, `userEdit` and the `seed` origin.
> Amended 2026-12-06 (A4 F4): B11 follow-up names the skipping conditions and the purge sweep.
> Amended 2026-12-06 (A4 F5): B2 follow-up adds the `committed` broadcast; B11 adds visible-tab leadership.
> Amended 2026-12-07 (B11 rulings): SP1 moves from B11 to B11w (sign-in, push-on-hide wiring and sync UI).

- **Positive:** no write can be lost to a concurrent writer; any device can be lost or replaced; the user owns a
  readable folder with a README and PDF exports; works offline indefinitely; no server and no cost; every failure
  is visible with a recovery action.
- **Negative / risks:** in the PWA, renewal reloads the app about once an hour of use (at safe moments) or shows the
  Reconnect chip; Drive accumulates snapshots (bounded by compaction and retention); changes reach other devices
  within a poll interval, not instantly; compaction logic is subtle and depends on property tests; files added to
  the folder by hand are ignored.
- **Amendments:** ADR-0003 §2/§10 (trash fields and purge markers, recovery rule), §4/§5 (`DocStore.applyRemote`
  writes remote ops and bookkeeping in one transaction; `lastLocalAt`; `ops.at` is a full `HlcTimestamp`;
  `ops.userEdit`) and §1 (seeded content is a frozen pre-built update, applied identically on every device with
  origin `seed`, so concurrent seeding converges instead of duplicating text and arrays; defaults are never written)
  are updated with this ADR. If SP1
  shows that media downloads redirect to `*.googleusercontent.com`, ADR-0002 §10 `connect-src` is amended.
- **Follow-ups:** B2 builds the `sync`/`blobSync` stores and the `DocStore` hooks (append remote ops with bookkeeping
  in one transaction, broadcast every `ops` write and a `committed` message after every `ops` commit, `lastLocalAt`
  as `HlcTimestamp`, `sync[docId]` deleted on local purge). B11 implements this ADR headlessly against `FakeDrive`
  (the §8 skipping conditions, the §10 sweep and visible-tab leadership); B11w wires it into the app (sign-in,
  push-on-hide, status UI) and owns SP1. B11v adds versions and backups (§11). ADR-0006 defines the
  `PlatformBridge` auth and visibility hooks. D2/B13 design the status chip,
  popover and Settings → Sync & storage. Q3 runs the sync torture tests. H1 runs the real-device checks.
- **Needs the user:** the Google Cloud project, consent screen, Web client (and later iOS client), publishing to
  Production (SP1/B11w), and the hosting origin for redirect URIs (H1).

## Verification
- **`FakeDrive`** (Vitest and Playwright via `page.route`): files.create (multipart, resumable, client-chosen ids,
  conflict on a duplicate id), get (metadata, media, `Range`), list (`in parents`, `trashed`, `appProperties has`,
  `name`, `mimeType`, `and`), update (metadata, trash, media), delete, generateIds, changes (ordered, current file
  state, `removed`), `sha256Checksum`, `version`. Quirks: no ETags, duplicate names, stale lists, delayed changes.
  Faults: 5xx, 429, rate-limit 403, storage full, timeout before or after commit, truncated or altered media, expired
  upload sessions, 401, invalid page token, root trashed or deleted.
- **Property tests** (fast-check, ADR-0007 §4) with 2–4 simulated devices, random edits (strokes, erase, move,
  pages, text, images, delete/restore/purge), sync cycles, offline periods, faults, token expiry, compaction and
  **crashes at every await point**, then quiescence. Assert: identical content on every device; no lost strokes; no
  resurrected deletions; at every step the live Drive files plus retained snapshots reconstruct every confirmed
  upload; idempotence; newer-schema docs never uploaded; every referenced blob present with a matching hash.
- **Crash injection** between every step of push (pending write, upload, confirm), pull (download, append, applied,
  token), compaction (snapshot, deletion) and purge (marker, local delete, Drive trash).
- **E2E (Playwright):** sign-in redirect against a fake auth endpoint; two browser contexts converge; offline →
  `offline` → online → `synced`; token expiry → silent renewal at a safe moment or the Reconnect chip; restore from
  Drive into an empty context; a corrupt file is quarantined while the rest syncs; the root trashed → problem and
  both actions.
- **SP1 (real Web client, needs the user's project):** redirect sign-in and `prompt=none` renewal in Safari and in an
  iPadOS 27 Home Screen app; secretless code + PKCE (and DPoP) exchange, refresh and CORS; Web and iOS clients
  sharing `drive.file` files; access after "Remove access" and re-consent; duplicate-id create behaviour; resumable
  session without an `Authorization` header; whether media downloads redirect to another host.
- **H1 / Q1 on real devices:** two devices (iPad + Mac or second iPad) converge; airplane mode; renewal after an
  hour; large PDF upload resumes after the app is killed. Targets: backed up ≤ 10 s p95 after the user pauses (good
  network); remote edits visible on another foreground device ≤ 20 s p95; no sync step takes more than one 8 ms
  slice on the main thread except a single Yjs apply (≤ 30 ms for logs; snapshots wait for idle).

## Amendment log
- 2026-12-06 · A4 F2 · §5, §6, §10, Consequences · `lastLocalAt` is a full `HlcTimestamp` from `userEdit: true` ops,
  never lowered; `seed` ops never make a doc dirty; comparisons use `compareHlc`.
- 2026-12-06 · A4 F3 · §7 · text guard defers remote applies to a page with a focused text box (≤ 2 s).
- 2026-12-06 · A4 F4 · §3, §4, §5, §7, §8, §10, Consequences · four-condition snapshot skipping; `forceApply` header;
  local purge deletes `sync`; remote purge is an idempotent sweep with `recoveredFrom`.
- 2026-12-06 · A4 F5 · §6, §12, Consequences · only a visible tab holds `nen-sync`; hidden leader pushes once (4 s)
  and releases; `committed` broadcast starts the leader's push timer.
- 2026-12-06 · A4 F10 · §6 · push-on-hide flush and payload build run directly, not through the scheduler.
- 2026-12-06 · A4 F13 · §6, §8 · checksum mismatch re-uploads under a new id from `idPool`; snapshot age from Drive
  `createdTime` and the response `Date` header.
- 2026-12-06 · A4 F14 · §13 · `completeAuthRedirect` purely local (`verified: false`); `AuthProvider` verifies
  userinfo and `binding.sub` before sync; no-referrer meta in `index.html`.
- 2026-12-06 · A4 additional 1 · §14 · six states unchanged; per-notebook problems are card/row badges plus one
  popover row, never a seventh state or `error`; announcements polite only.
- 2026-12-07 · coordinator (B11 rulings) · §4, §5, §14, §15, Consequences · gunzip capped at 64 MiB per payload
  (`corrupt` above); additive meta key `sync.purgeTrashed`; followers mirror the leader over `nen-sync-status` and
  compute locally after two poll intervals; `SyncHandle` (`pushOnHide` flushes first, `'notLeader'` without the
  lock); arbitraries and device factory in `src/test/sync/`; SP1 owned by B11w; B11v named for §11.
- 2026-12-07 · coordinator (B11w rulings) · §5, §13 · additive device-only meta key `auth.redirect`
  (`{ pending | null, lastOutcome?, lastSilentAt? }`, written only by B11w's redirect code); §13.1's pending `state`
  and return route name that key.
- 2026-12-07 · coordinator (B9b/B11v rulings) · §3, §4, §11, §16 · flat `versions/<nb>.<deviceId>.<n>.nenver`
  manifests (`dir=versions`; `ver` files carry `nb`, `dev`, `sha`, `sch`); a kind 3 payload is UTF-8 JSON of at
  most 1 MiB; retention buckets (UTC day, ISO week, month) keep their oldest manifest plus the latest overall;
  manifests are read before §8 retirement and §9 blob GC; `SYNC-6` is owned by the backlog task B11e.
- 2026-12-08 · coordinator (B11-fix rulings) · §3, §4, §5, §6, §7, §8, §9, §10, §11, §12, §14 · a device on a newer
  root moves to the oldest (`sync.rootSwitch`); active-root folder sets; unknown kinds `unsupported`, strict kind 3
  manifests; meta keys `sync.voidHandled`, `sync.orphanSeen`, `sync.blobGone`, `sync.blobPurgeSeen`,
  `sync.blobGcWakeAt` and `purge.recoveryIntents`; `sync` field `unapplied`; the `uploadedOpId` mark rule; pull
  before push after start and reconnect; burned ids after 409 + 404; `blockingSchema`; snapshots verified before the
  skip; blob scope, download order and conservative remote GC; void markers never cleared; device-local recovery
  dedupe; late files of purged pages; orphan re-link after 24 h; export checksum retry; recovery and contact gates;
  status during the stash recovery.
- 2026-12-08 · coordinator (B11w) · §13, §14 · safe moment needs visibility; renewal checks again before
  `nav.assign` and withdraws its redirect; no silent retry after `login_required`/`interaction_required`/
  `consent_required`; userinfo 403 as 401; sign-out deletes before it revokes; *Merge* verifies after
  `adoptAccount`; boot sets `#/` first; `unverified` shows `syncing`/`offline`, S8 `error`, `reconnect` yields to
  `error`.
