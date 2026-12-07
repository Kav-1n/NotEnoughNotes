# ADR-0003: Document model, local storage and undo history

- **Status:** accepted (A4 review may amend)
- **Date:** 2026-12-06
- **Deciders:** coordinator
- **Inputs:** ADR-0001; ADR-0002 (§1 module map, §5 coordinates, §6 fixed z-order by kind, §7 stored data is raw,
  §11 budgets: pen lift → durable ≤ 50 ms p95, page docs visible ± 2 / unloaded beyond ± 6);
  `docs/research/sync-drive.md` (R5 §4 data model, §5 local storage, §7 test strategy);
  `docs/research/ink-and-content-tech.md` (R6 §1 capture, §3 editing); ADR-0005 (§4 TipTap + `@tiptap/y-tiptap`,
  §7 images, §8 audio chunks)

## Context
- Notes mix vector ink, highlighter, shapes, typed rich text, images, PDF page backgrounds and audio linked to ink.
  They are edited offline on one or more iPads and merged through the user's Google Drive (ADR-0004), so every
  change must merge without conflicts and without losing anything.
- **Never lose a finished stroke** (product priority 3). On WebKit, IndexedDB is the only durable store usable from
  the main thread and workers (R5 §5). It has known failure modes: the connection is lost after backgrounding,
  `QuotaExceededError`, eviction when storage is not persisted, and upgrades blocked by another tab.
- Notebooks can have hundreds of pages and large PDFs, so pages must load and unload independently (ADR-0002 §11).
- Undo/redo must feel like one linear notebook history, across pages, and must never undo another device's work.
- Many workers build on this model in parallel (B2, B3–B11), so the schema and invariants must be explicit.

## Decision

### 1. Documents
Content lives in **Yjs 13.6.33** documents (`gc: true`). There are four kinds, each with a stable string id that is
also its Yjs `guid`:

| Doc id | One per | Holds |
|---|---|---|
| `lib` | user | folders, notebook entries (title, folder, order, cover, tags, star, trash state), tags |
| `nb:<notebookId>` | notebook | page list (order, size, template, paper, PDF reference, soft delete), recordings, asset registry, notebook defaults |
| `pg:<pageId>` | page with content | strokes, images, text boxes |
| `prefs` | user | synced preferences: tool presets, toolbar layout, gesture map, Pencil actions, palette, new-notebook defaults |

- A page doc is created lazily on the page's first content. A page without a doc is a blank page (template only).
- **All persisted and transmitted Yjs data uses update format V2** (`updateV2` event, `applyUpdateV2`,
  `encodeStateAsUpdateV2`, `mergeUpdatesV2`, `diffUpdateV2`). V1 never appears in storage or on Drive.
- Yjs client ids are **random per `Y.Doc` instance** (the Yjs default) and never persisted or reused: reusing one in
  two tabs would corrupt a doc. To keep state vectors small, high-churn device-local data (last opened, camera,
  recents) never goes into synced docs (§9).
- **Ids** (`lib/ids`): 12 random bytes from `crypto.getRandomValues`, encoded as 16 base64url characters. The same
  format is used for notebooks, pages, strokes, items, recordings, folders, tags and the device id.
- **Seeded content is a frozen, pre-built update** (amended by ADR-0004). The Welcome notebook (its `lib` entry,
  notebook doc and page docs) is generated once at build time as Yjs updates written by a reserved seed client id,
  and a fresh device applies those exact bytes instead of inserting the content itself. Applying identical updates
  is idempotent, so devices that seed before their first sync converge to one copy and keep the edits made on top of
  it. (Inserting locally would not: concurrent seeding duplicates text and array content, and edits inside a nested
  map lose to last-writer-wins.) A shipped seed never changes: a new Welcome version gets a new seed client id and
  new notebook and page ids (golden-hash test), and `DocStore` never runs a live doc with a reserved client id.
  **Defaults are never written:** accessors return them when a key is missing, so the synced `prefs` doc stores only
  real choices.
- **HLC** (`model/hlc`): a hybrid logical clock `{ ms, counter }` per device. It never goes backwards, and it
  advances past any timestamp seen in a remote change. HLC values are used for `createdAt`/`deletedAt` fields and
  for stroke order. Where only a display time is needed, the `ms` part is stored.

### 2. Schemas (owned by `model/`, accessed only through typed accessors)
Raw Yjs types are visible only in `model`, `storage`, `sync`, `engine` and `features/text` (ADR-0002 §2). All other
code uses the accessors. **Every value read from a doc is untrusted** (it may come from a buggy or newer device):
accessors validate and fall back to defaults, and never throw on bad data.

**`lib`**
- `meta`: `{ schema, createdAt }`.
- `folders: Y.Map<folderId, Y.Map>`: `name`, `parent` (folderId or `null`), `order` (fractional key), `color?`,
  `createdAt`, trash fields (below).
- `notebooks: Y.Map<notebookId, Y.Map>`: `title`, `folder` (folderId or `null`), `order`, `cover` (JSON), `starred`,
  `tags` (`Y.Map<tagId, true>`), `createdAt`, trash fields, `pageCount` (display hint, recomputed on open), and
  `modified: Y.Map<deviceId, ms>`. Each device writes only its own key; the library shows the maximum. This is a
  conflict-free "last modified".
- `tags: Y.Map<tagId, Y.Map>`: `name`, `color`, `order`.
- **Trash fields** (folders and notebooks here; pages and recordings in `nb:`): `deletedAt?` (HLC, soft delete) and
  the purge marker `purgedAt?` (HLC) with `purgeOf?` (the `deletedAt` value the purge acted on). A purged entry stays
  as a hidden tombstone of about 100 bytes (§10, ADR-0004 §10).
- Folder cycles from concurrent moves (A into B on one device, B into A on another) are broken deterministically
  when read: the folder with the greater id in the cycle is shown at the root, and the next local write there
  repairs it.

**`nb:<notebookId>`**
- `meta`: `{ schema, notebookId, defaults: { size, template, paper } }`.
- `pages: Y.Map<pageId, Y.Map>`: `order` (fractional key; ties broken by page id), `size` `{ w, h }` in pt,
  `template` (JSON: kind and parameters, ADR-0005 / B4), `paper` (paper theme id from `tokens.json`), `pdf?`
  `{ blob, pageIndex, rotation }`, `bookmarked?`, `createdAt`, trash fields. A page list is a map with fractional
  order, not a `Y.Array`: a move is one field write, so concurrent moves never duplicate or drop pages.
- `recordings: Y.Map<recordingId, Y.Map>`: `title`, `createdAt`, trash fields, `segments` (`Y.Array` of
  `{ blob, startMs, durationMs, mime }`, appended by the recording device only).
- `assets: Y.Map<sha256, { kind, mime, bytes, unrefAt? }>`: every blob any page, PDF reference or recording of this
  notebook uses. Sync and garbage collection read this registry without loading page docs. The registry entry is
  always written **before** the reference to the blob (§6).

**`pg:<pageId>`**
- `meta`: `{ schema, pageId, notebookId }`.
- `strokes: Y.Map<strokeId, Uint8Array>`: immutable stroke records in the binary v1 codec (§3). Recolour, resize
  and move replace the value under the same id; erase deletes the key; a precise erase deletes one key and inserts
  the pieces under new ids with the original `createdAt`. A concurrent edit and delete keep the edit (Yjs map
  semantics), so the bias is towards keeping ink.
- `items: Y.Map<itemId, Y.Map>`, with fields common to both kinds: `kind`, `frame` (one JSON value
  `{ x, y, w, h, rot }` in pt and radians, so concurrent moves never mix x from one device with y from another),
  `z` (fractional key: order among items of the same kind, ADR-0002 §6) and `createdAt`.
  - `image`: `blob` (sha256), `crop` (normalised rectangle or `null`, non-destructive), `px` `{ w, h }`, `mime`,
    `alt?`.
  - `text`: `content` (a **nested `Y.XmlFragment`**, bound to TipTap through `@tiptap/y-tiptap`, ADR-0005 §4) and
    `style` (default font, size, colour, alignment), `autoWidth`. Deleting the item deletes its text.
- **Order of strokes** is creation order: sort by `(createdAt.ms, createdAt.counter, strokeId)`. Strokes are never
  reordered (ADR-0002 §6). Because the HLC advances past remote timestamps, a stroke drawn on top of another
  device's ink always sorts above it, even with clock skew.

**`prefs`**: `presets` (`Y.Map<presetId, JSON>` with `order`), `toolbar` (JSON, last writer wins), `gestures`
(`Y.Map<key, actionId | number | boolean>`: gesture keys map to action ids, plus named parameters such as hold delay
and snap; the keys and their validation are in ADR-0006 §5, and unknown keys or out-of-range values read as the
defaults), `pencil` (double-tap and squeeze actions), `palette` (`Y.Map<colorId, { hex, order }>`), `defaults`
(new-notebook size, template, paper). Device-dependent settings never sync (§9).

### 3. Stroke codec v1 (`ink/codec`, pure)
Strokes store **quantised raw samples** plus render parameters (ADR-0002 §7). Rendering is a pure function of the
record. Little-endian:

| Bytes | Field |
|---|---|
| 0 | `version` = 1 |
| 1 | `tool`: 1 ballpoint, 2 fountain, 3 fineliner, 4 highlighter, 5 pencil (P1), 6 tape (P1); others reserved |
| 2–3 | `flags`: bit 0 pressure, 1 altitude/azimuth, 2 twist, 3 simulated pressure, 4 shape, 5 audio ref, 6 dashed (P1); bits 7–15 reserved (0) |
| 4 | `algorithmVersion` (outline algorithm; old strokes keep rendering identically) |
| 5 | `stabiliser` 0–100 |
| 6–7 | `nibAngle` in 1/100 degree (0–17999), `0xFFFF` = automatic |
| 8–11 | `color` RGBA (canonical light-paper colour; dark paper is adapted at render time, ADR-0002 §7) |
| 12–15 | `width` f32, pt |
| 16–23 | `createdAt`: u48 HLC ms + u16 HLC counter |
| then | if audio ref: `recordingId` (12 raw bytes) + `offsetMs` u32 (position in the recording when the stroke began) |
| then | if shape: `kind` u8 (1 line, 2 polyline, 3 triangle, 4 rectangle, 5 ellipse, 6 polygon) + `n` u8 + `n` × f32 parameters |
| then | `count` varuint (1–20,000), then **column planes**: x, y as zigzag-varint deltas in **1/64 pt** (the first value absolute); `dt` as varuint in **1/4 ms** (sample 0 has t = 0); then, if flagged, pressure (0–255), altitude (0–π/2 → 0–255), azimuth (0–2π → 0–255, deltas mod 256) and twist (same) as zigzag-varint deltas |

- Typical cost is 5–8 bytes per 240 Hz sample. Columns compress well in Drive uploads (ADR-0004 compresses).
- A stroke longer than 20,000 samples (~83 s of continuous drawing) is split by the engine into consecutive
  strokes with the same style.
- **The decoder is total.** It bounds-checks everything, rejects a `count` larger than the remaining bytes allow
  (no memory bombs), rejects non-finite floats, and returns `{ ok: false, reason }` instead of throwing. A record it
  cannot decode (corrupt, or an unknown version or flag from a newer app) is **kept unchanged in the doc**: never
  deleted or rewritten, not drawn, and counted in diagnostics. Introducing a new codec version also bumps the page
  doc schema (§8), so older apps become read-only instead of misreading.
- Property tests: `decode(encode(s))` stays within quantisation error (≤ 1/128 pt, ≤ 1/8 ms, pressure ≤ 1/510);
  `encode(decode(b)) = b` for every valid record; timestamps are monotone (negative `dt` is clamped to 0 when
  encoding); decoding random bytes never throws.

### 4. Write path and origins
Every change runs inside `doc.transact(fn, origin)` through an accessor. Origins:

| Origin | Who | Undoable | Persisted to `ops` | Uploaded |
|---|---|---|---|---|
| `local` | user edits through the engine and features | yes | yes (`local: true`) | yes |
| `ySyncPluginKey` | TipTap edits in a text box | yes | yes (`local: true`) | yes |
| `system` | migrations, recording segments, repairs, seeding | no | yes (`local: true`) | yes |
| `remote` | sync engine applying Drive data | no | yes (`local: false`) | no |
| `tab` | another tab's change via `BroadcastChannel` | no | no (that tab persisted it) | no |
| `load` | hydrating a doc from IndexedDB | no | no | no |

**Committing a stroke** (target ≤ 50 ms p95 from pen lift to durable):
1. On `pointerup` the engine encodes the stroke and sets it in the page doc (origin `local`), draws it into its
   tiles and clears the wet layer in the same frame (ADR-0002 §6).
2. `DocStore` receives the `updateV2` event and queues the update. Updates queued in the same task and up to the next
   frame (16 ms) are written together in **one `readwrite` transaction on `ops`** with `durability: 'strict'`.
   Text updates (`ySyncPluginKey`) may be coalesced for up to 250 ms first (`mergeUpdatesV2`).
3. When the transaction completes, the change counts as **saved**. Saved / saving / error status is an observable
   `DocStore` state that the UI shows discreetly.
4. A change that touches several docs (move strokes to another page, delete a page with content) is written in the
   same `ops` transaction, so it is durable all at once.
5. The update is also posted on the `nen-docs` `BroadcastChannel` so other tabs apply it (origin `tab`).

**Loading a doc:** one `readonly` transaction reads `docs[docId]` and all `ops` for that doc. The app creates the
`Y.Doc`, applies the state and then the ops (origin `load`; replay is idempotent), and attaches persistence.

**Compaction** (per doc, when it has ≥ 50 ops, or 10 s after its last op; only while no pen or finger is down,
ADR-0002 §3): in **one `readwrite` transaction** on `docs`, `ops` and `sync`:
1. read the stored state and the doc's ops;
2. apply them to a temporary `Y.Doc({ gc: true })`;
3. write `encodeStateAsUpdateV2` plus the state vector to `docs`;
4. delete exactly the ops that were read;
5. record in `sync` the highest local op id removed (`compactedLocalThrough`, used by ADR-0004 to know what still
   needs uploading) and the newest `at` of the local ops removed (`lastLocalAt`).

Compaction works from **stored data, not from the in-memory doc**, so it can never drop an op written by another tab
that this tab has not applied yet.

**Remote updates** go through `DocStore.applyRemote`: one transaction appends the update to `ops` (`local: false`)
together with the sync engine's bookkeeping (ADR-0004 §7). Then, if the doc is loaded, the update is applied to it
(origin `remote`, not persisted again) and broadcast to other tabs. Docs that are not loaded need no `Y.Doc`. A crash
before the commit leads to a harmless re-download; after it, nothing is lost.

**Last local change:** `DocStore.lastLocalAt(docId)` is the newest `at` among the doc's local ops, or
`sync.lastLocalAt` when compaction has removed them. ADR-0004 §10 uses it to tell whether this device changed an item
after it was deleted elsewhere. The stroke commit path still writes only `ops`.

### 5. IndexedDB layout (`storage/`, `idb` 8.0.4)
Database `notenoughnotes`, version 1:

| Store | Key | Value | Notes |
|---|---|---|---|
| `docs` | `docId` | `{ docId, kind, state (V2), sv, schema, bytes, compactedAt }` | compacted state per doc |
| `ops` | auto-increment `id` | `{ id, docId, u (V2 update), local, at (HLC ms) }` | index `byDoc` on `[docId, id]`; append-only between compactions |
| `sync` | `docId` | `{ docId, uploadedOpId, compactedLocalThrough, lastLocalAt, syncedSV, applied, … }` (full list: ADR-0004 §5) | the sync engine's bookkeeping; compaction writes only `compactedLocalThrough` and `lastLocalAt` |
| `blobs` | `sha256` | `{ hash, data (Blob), mime, bytes, createdAt }` | content-addressed, immutable |
| `blobSync` | `sha256` | upload/download state | ADR-0004 §5, §9 |
| `meta` | string | device id, HLC state, install time, migration markers, persistence status | |
| `prefs` | string | device-only preferences (§9) | |
| `recChunks` | `[recordingId, segment, chunk]` | 1 s audio chunks while recording (ADR-0005 §8) | |
| `derived` | `[kind, id, contentKey]` | thumbnails, PDF text, recognition results | disposable; may be cleared at any time |
| `search` | notebook id | serialised MiniSearch index (owned by the search worker) | disposable, rebuildable |
| `versions` | `[notebookId, versionId]` | local version snapshots (P1, §10) | |

- **Durability:** content stores (`ops`, `docs`, `blobs`, `recChunks`, `sync`) use `durability: 'strict'`;
  `derived` and `search` use `'relaxed'`. The stroke commit path writes only `ops`.
- **Resilience:** every call goes through one helper that reopens the database after `UnknownError`,
  `InvalidStateError` or a `close` event (WebKit loses the connection after backgrounding) and retries with backoff.
  Pending updates stay queued in memory and are never dropped. After 2 s of failure the status becomes **error**:
  the UI shows a persistent "Can't save" banner with **Export notebook** (from memory) as an escape hatch. Writing
  stays possible.
- **Quota:** on `QuotaExceededError` the app first clears `derived` and `search`, then retries. If it still fails,
  it shows a "Storage full" sheet with guidance. **User data is never deleted automatically to make room.**
- **Tabs:** one tab at a time is the sync leader (Web Locks, `navigator.locks.request('nen-sync')`). The leader
  broadcasts the remote updates it applies, so other tabs stay current. A `versionchange` from an upgrading tab
  makes the old tab flush and close its connection, then show "NotEnoughNotes was updated in another tab — reload".
- **Persistence:** `navigator.storage.persist()` is requested when the first notebook is created (and again from
  Settings). Settings shows the result and `navigator.storage.estimate()`.
- **Loss of local data** (eviction, a new device): the first-run screen offers "Restore from Google Drive"
  (ADR-0004).

### 6. Blobs (images, PDFs, audio)
- **Content-addressed** by SHA-256 (lowercase hex) of the stored bytes: re-encoded image bytes (ADR-0005 §7), the
  original PDF bytes, and the final audio segment file. Hashing uses WebCrypto up to 32 MB and streaming
  `@noble/hashes` above that.
- Blobs are stored as `Blob` values in `blobs` (PDFs are read through `Blob.slice` ranges).
- **Order of writes:** (1) the blob commits to `blobs`; (2) the asset registry entry is set in `nb:`; (3) the item or
  page reference is set. A crash can leave an unreferenced blob, which GC removes, but never a reference to a
  missing blob. A reference whose blob is not on this device yet (synced from another device) renders a quiet
  "Downloading…" placeholder, and the blob is fetched on demand (ADR-0004).
- **Local GC** (idle, B2): when the last reference to a hash disappears, its registry entry gets `unrefAt`. The entry
  and the local blob are deleted only when `unrefAt` is more than 30 days old, no live doc, trash entry, version or
  undo stack references it, and ADR-0004 allows it. Undo of an image deletion therefore always finds its blob.

### 7. Undo and redo: `NotebookHistory` (`model/history`)
- **One linear history per open notebook, local changes only, kept for the session only.** It spans the notebook doc
  and every page doc. Remote, `tab`, `system` and `load` changes are never undone.
- Each loaded doc has a `Y.UndoManager` scoped to its content types, with tracked origins `local` and
  `ySyncPluginKey` and `captureTimeout: 500` (so typing merges into words and phrases). The engine calls
  `stopCapturing()` after every committed ink or object operation, so **each stroke, erase gesture, paste or
  transform is exactly one undo step**.
- `NotebookHistory` keeps a notebook-level stack of entries `{ docIds, label, meta }`.
  - `history.run(label, fn)` groups every change that `fn` makes, across any number of docs, into one entry
    (`stopCapturing()` on the involved managers before and after).
  - `undo()` pops the top entry and calls `undo()` on each involved doc's manager. `redo()` does the reverse.
  - The per-doc stacks stay in lockstep with the notebook stack, because every tracked change goes through an
    accessor.
- `meta` stores the selection and the affected page and bounds. Undo/redo restores the selection, scrolls the
  affected page into view if it is off screen, and briefly highlights the changed bounds (no motion with reduced
  motion).
- **Depth:** 500 entries (the oldest are dropped). Docs referenced by the history stay loaded (ADR-0002 §11). If
  more than 24 docs would be pinned, the oldest entries that reference the extra docs are dropped.
- TipTap's own undo plugin is **not installed**. In a focused text box, ⌘Z / ⇧⌘Z and the undo gestures call
  `NotebookHistory`, so typing and ink share one history. B5 stores the text selection in the entry `meta`.
- Not undoable (origin `system`): creating a recording (deleting one is undoable), migrations, seeding, repairs.

### 8. Schema versions and migrations
- Each doc has `meta.schema`; the app knows the current schema per doc kind.
  - **Older doc:** migrate on load, in one transaction with origin `system`. Migrations must converge when two
    devices run them at the same time (set-if-absent, deterministic ids), and each one has a property test.
  - **Newer doc** (written by a newer app): open it **read-only** and show "Update NotEnoughNotes to edit this
    notebook". Accessors reject writes, and the sync engine never uploads for it.
- IndexedDB versions upgrade step by step in `idb`'s `upgrade` callback. An upgrade never deletes a store holding
  user data.

### 9. Device-only state (IndexedDB `meta` / `prefs`, never synced)
Device id; HLC; last opened notebook and page; camera per notebook; recents; panel and toolbar UI state; **"draw
with Pencil only"** and palm-rejection settings (they depend on the hardware); handedness (P1); recognition model
downloads; persistence status; tutorial progress on this device.

### 10. Trash, versions and backup files
- **Soft delete everywhere.** Deleting a notebook, folder, page or recording sets `deletedAt` (HLC). The item is
  hidden and listed in Trash for 30 days, and restore clears the field. Ink and items inside a page are hard-deleted
  (recoverable through undo or versions).
- **Purge** (30 days after `deletedAt`, or "Delete now" with confirmation) is the **only** path that deletes
  notebook content (amended by ADR-0004). It never deletes the entry: it sets the purge marker (`purgedAt`, and
  `purgeOf` = the `deletedAt` it acted on), which leaves a hidden tombstone. Then it deletes the local docs and the
  blobs no longer referenced anywhere, and ADR-0004 §10 moves the Drive files to Drive's own trash. A purge is
  **valid only while `deletedAt` still equals `purgeOf`**: if a concurrent restore cleared or changed `deletedAt`, the
  marker is void, and any device that sees it clears it and re-uploads what it still has (ADR-0004 §10).
- **Remote purges keep local work.** Before applying a valid purge made elsewhere, a device saves any content of the
  item that it changed after `deletedAt` or has not uploaded yet (`lastLocalAt`, §4) as a copy with new ids
  ("Recovered <title>"). A device never deletes content because data is merely missing from a remote doc; local
  notebook docs that still have no `lib` entry after a full reconciliation (ADR-0004 §7) are re-linked as
  "Recovered notebook". Nothing can vanish in a restore-versus-purge race.
- When a pull moves to Trash an item this device changed in the last 7 days, the app says so once ("<title> was
  moved to Trash on another device", **Restore**).
- **Versions (P1):** when a notebook closes after changes, and at most every 10 minutes, the app stores a local
  snapshot of all its docs in `versions` (the last 20, plus one per day for 7 days). **Restoring creates a copy**
  ("<title> (restored Dec 6, 3:40 PM)") with new ids, so restoring never overwrites anything. Drive snapshots are
  restored the same way (ADR-0004).
- **`.nen` (one notebook) and `.nenbackup` (library, P1)** are ZIP files (`fflate`): `manifest.json` (`format`,
  `version`, app version, `exportedAt`, notebook entries, a doc list, and a blob list with SHA-256 and sizes),
  `docs/<docId>.ybin` (V2 state) and `blobs/<sha256>`. Import verifies every hash, decodes every doc in a scratch
  `Y.Doc` before writing anything, and always creates new ids (the same copy mechanism as restore and "Duplicate
  notebook").

### 11. Data-safety invariants (each one has tests)
1. A change is reported **saved** only after its `ops` transaction completes.
2. No code path deletes an op unless the same transaction writes a `docs` state that contains it.
3. Undecodable or unknown records are preserved byte for byte.
4. A doc with a newer schema is never written.
5. A blob is never deleted while any live doc, trash entry, version or undo stack references it.
6. Loading = stored state + all remaining ops. Replay is idempotent and order-independent.
7. Storage errors never drop data: the change stays in memory, writes are retried, the error is visible, and export
   works from memory.
8. Purge is the only deletion of notebook content. It acts only on a valid purge marker, never because data is
   missing from a remote doc, and content this device changed after the deletion, or has not uploaded, is saved as a
   copy first.

## Options considered
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **Yjs, doc per page + notebook + library + prefs** | Proven merges, small (≈28 KB gz), binary values, rich text via `@tiptap/y-tiptap`; small blast radius; lazy loading | Per-doc undo managers need a notebook-level stack; state vectors grow per writing session | **Chosen** |
| One Yjs doc per notebook | Simple undo; one file | 300-page notebooks must fit in memory; every edit rewrites a large state; bigger conflicts | Rejected |
| Automerge 3 / Loro | Full history, time travel | 1.1–1.5 MB Wasm, slower start on iPad; history not needed (we keep snapshots) | Rejected |
| Custom LWW records + tombstones | Tiny | We would rebuild ordered text, z-order and merge proofs ourselves | Rejected |
| `y-indexeddb` | Ready-made | No per-stroke durability control, no compaction from stored data, no `sync` bookkeeping | Rejected (own `DocStore`) |
| SQLite-WASM on OPFS | SQL, journaling | ~1 MB, workers only, auto-wipe-on-init-failure history (R5 §5) | Rejected for v1 |
| Strokes as Y.Arrays of points | Per-point merge | CRDT metadata per point (huge), slow | Rejected |
| Per-stroke transform field instead of baking | Cheap moves | Every renderer, hit-test and export must apply it; records stop being self-contained | Rejected (bake, ADR-0002 §8) |
| `captureTimeout` grouping only | Built-in | Fast handwriting would undo several strokes at once | Rejected (`stopCapturing()` per operation) |

## Consequences
- **Positive:** a stroke is durable in one small IndexedDB write; any update can be applied in any order, any
  number of times; pages load independently; storage failures are visible and recoverable; old and corrupt data is
  never destroyed; undo matches users' expectation of one step per stroke.
- **Negative / risks:** state grows a little with every writing session (client ids) and with deletions (delete
  sets; compaction through a fresh `Y.Doc` garbage-collects deleted content). The notebook-level history pins docs
  in memory (capped at 24). Multi-tab use needs `BroadcastChannel` and Web Locks (Safari ≥ 15.4, below our 18.4
  floor). A purge can leave Drive files in Drive's trash for 30 more days (intended).
- **Follow-ups:** B2 implements `model/` (schemas, accessors, HLC, ids, fractional order, migrations framework,
  `NotebookHistory`), `ink/codec` and `storage/` (`DocStore`, `LocalStore`, `BlobStore`, status, GC). B9 builds trash
  and duplicate on these accessors. B11 uses `sync` and `blobSync` (ADR-0004). Versions and `.nenbackup` are P1.

## Verification
- fast-check (ADR-0007 §4): codec round trips and fuzzing; HLC monotonicity under skew; fractional order with
  concurrent inserts; convergence of every merge rule above under any delivery order and duplication; folder-cycle
  repair; undo/redo identity on local changes and never touching remote changes; compaction with interleaved
  appends from a second simulated tab.
- **Crash injection** with `fake-indexeddb`: abort or kill between every step of commit, compaction, blob import
  and remote apply. Assert that every change reported saved survives, and that replay is idempotent.
- E2E (Playwright, via `window.__nen`): draw → reload → the stroke is there; draw while IndexedDB writes are made to
  fail → error banner → writes recover → nothing lost; two tabs edit the same page → both converge.
- Benchmarks (Q1): pen lift → `ops` commit ≤ 50 ms p95 on a real iPad; page load from IndexedDB within the
  ADR-0002 §11 budgets.
