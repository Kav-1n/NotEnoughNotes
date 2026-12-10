# ADR-0003: Document model, local storage and undo history

- **Status:** accepted (A4 review may amend) · Amended 2026-12-06 (A4)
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
> Amended 2026-12-06 (A4 F2): the Welcome seed is applied with origin `seed`, which is never a user edit and never makes a doc dirty for push.
> Amended 2026-12-06 (A4 F13): `hlc.observe(remote)` never advances the device HLC past `now + 24 h`.

Content lives in **Yjs 13.6.33** documents (`gc: true`). There are four kinds, each with a stable string id that is
also its Yjs `guid`:

| Doc id | One per | Holds |
|---|---|---|
| `lib` | user | folders, notebook entries (title, folder, order, cover, tags, star, trash state), tags, Smart Views, Elements |
| `nb:<notebookId>` | notebook | page list (order, size, template, paper, PDF reference, soft delete), recordings, asset registry, notebook defaults |
| `pg:<pageId>` | page with content | strokes, images, text boxes |
| `prefs` | user | synced preferences: tool presets, toolbar layout, gesture map, Pencil actions, palette, new-notebook defaults, text defaults |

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
  The seed is applied with origin `seed` (§4): not undoable, persisted with `local: false, userEdit: false`, it never
  makes a doc dirty for push and never advances `lastLocalAt`. Every device applies the identical frozen seed bytes,
  so Yjs deduplicates them; the seed structs reach Drive **only** inside a snapshot or full-state upload made for
  another reason (ADR-0004 §5).
  **Defaults are never written:** accessors return them when a key is missing, so the synced `prefs` doc stores only
  real choices.
- **HLC** (`model/hlc`): a hybrid logical clock `{ ms, counter }` (`HlcTimestamp`) per device, compared with
  `compareHlc`. It never goes backwards, and it advances past any timestamp seen in a remote change, with one cap:
  `hlc.observe(remote)` never advances the device HLC past `now + 24 h` (wall clock); a remote timestamp further
  ahead is kept as data but does not move the clock. HLC values are used for `createdAt`/`deletedAt` fields and
  for stroke order. Where only a display time is needed, the `ms` part is stored.

### 2. Schemas (owned by `model/`, accessed only through typed accessors)
> Amended 2026-12-06 (A4 F3): items carry `edits` and a causal `deleted` tombstone; a concurrent edit beats a delete, and text survives a delete.
> Amended 2026-12-06 (A4 F4): notebook entries may carry `recoveredFrom` (§10).
> Amended 2026-12-07 (wave-3a amendments, B2 Amendment 6, T5): page entries may carry `bookmarkLabel`; `prefs`
> gains `textDefaults`.
> Amended 2026-12-07 (B9b/B11v rulings): `lib` gains the additive `smartViews` map (B9b); `lib` stays schema 1.
> Amended 2026-12-08 (B3e rulings): `lib` gains the additive `elements` map (B3e); `lib` stays schema 1.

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
  conflict-free "last modified". A copy made by remote-purge recovery also carries `recoveredFrom` (the old
  notebook id, §10).
- `tags: Y.Map<tagId, Y.Map>`: `name`, `color`, `order`.
- `smartViews: Y.Map<smartViewId, Y.Map>` (B9b, `LIB-5`; additive, so `lib` stays schema 1): `name`, `order`,
  `createdAt`, `tags` (`Y.Map<tagId, true>`), `tagMode` (`any`/`all`), `starred` (`true`/`false`/`null`),
  `dateField` (`edited`/`created`/`null`), `datePreset` (`today`/`last7d`/`last30d`/`custom`/`null`), `dateFrom`
  and `dateTo` (`YYYY-MM-DD` or `null`). A Smart View is a saved filter only: deleting it never touches notebooks.
- `elements: Y.Map<elementId, Y.Map>` (B3e, `INK-10`; additive, so `lib` stays schema 1): `name` (trimmed, 1–80 UTF-16
  code units, LWW), `order` (fractional key; ties by id), `createdAt` (HLC), `bounds` `{ w, h }` (positive finite pt;
  origin (0, 0)) and `strokes` (`Y.Array<Uint8Array>`: 1–500 codec v1 stroke records translated to (0, 0) with audio
  links cleared, written once and never edited). Local creation caps: 500 strokes and 256 KiB per element, 200
  elements and 4 MiB for the map; synced data over a cap stays readable and is never deleted. Stamping copies an
  element's strokes onto a page with new ids; deleting an element never touches pages and has no Trash state.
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
  `{ blob, pageIndex, rotation }`, `bookmarked?`, `bookmarkLabel?`, `createdAt`, trash fields. A page list is a map
  with fractional order, not a `Y.Array`: a move is one field write, so concurrent moves never duplicate or drop
  pages. `bookmarkLabel` is an optional string of at most 120 UTF-16 code units (last writer wins), independent of
  `bookmarked` (un-bookmarking keeps it); writing `null` or `''` deletes it, a longer string is rejected and writes
  nothing, and any non-string stored value reads as absent and is never rewritten on read.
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
  `z` (fractional key: order among items of the same kind, ADR-0002 §6), `createdAt`, `edits` and `deleted?`
  (below).
  - `image`: `blob` (sha256), `crop` (normalised rectangle or `null`, non-destructive), `px` `{ w, h }`, `mime`,
    `alt?`.
  - `text`: `content` (a **nested `Y.XmlFragment`**, bound to TipTap through `@tiptap/y-tiptap`, ADR-0005 §4) and
    `style` (default font, size, colour, alignment), `autoWidth`. Deleting the item keeps its text (below).
  - **Edits and deletes.** `edits: Y.Map<deviceId, HlcTimestamp>`: a device sets its own key to `hlc.now()` whenever
    it changes the item's `frame`, `style`, `crop` or content (`features/text`: once per typing burst, origin
    `system`, ADR-0005 §4).
    `deleted?: { at: HlcTimestamp; seen: Record<deviceId, HlcTimestamp> }`: deleting an item sets
    `deleted = { at: hlc.now(), seen: edits.toJSON() }`, keeps the key and does not clear the content. An item **is
    deleted** iff `deleted` exists and `compareHlc(deleted.seen[dev], ts) >= 0` for every `[dev, ts]` in `edits` (a
    missing `seen` entry is older than any timestamp). An edit on another device that the delete has not seen
    therefore voids the delete on every device (edit wins). Undo of a delete reverts `deleted` in one step.
    Accessors and `itemsOf` skip deleted items; a restored item reappears with all its content. The hard delete
    `items.delete(itemId)` happens only when `deleted.at.ms` is more than 30 days older than the wall clock and the
    page has no pending local ops. Strokes keep the map semantics above.
- **Order of strokes** is creation order: sort by `(createdAt.ms, createdAt.counter, strokeId)`. Strokes are never
  reordered (ADR-0002 §6). Because the HLC advances past remote timestamps, a stroke drawn on top of another
  device's ink always sorts above it, even with clock skew.

**`prefs`**: `presets` (`Y.Map<presetId, JSON>` with `order`), `toolbar` (JSON, last writer wins), `gestures`
(`Y.Map<key, actionId | number | boolean>`: gesture keys map to action ids, plus named parameters such as hold delay
and snap; the keys and their validation are in ADR-0006 §5, and unknown keys or out-of-range values read as the
defaults), `pencil` (double-tap and squeeze actions), `palette` (`Y.Map<colorId, { hex, order }>`), `defaults`
(new-notebook size, template, paper), `textDefaults` (typed-text defaults, JSON, last writer wins; B5 parses it and
falls back to defaults on any bad value). Device-dependent settings never sync (§9).

### 3. Stroke codec v1 (`ink/codec`, pure)
Strokes store **quantised raw samples** plus render parameters (ADR-0002 §7). Rendering is a pure function of the
record. Little-endian:

| Bytes | Field |
|---|---|
| 0 | `version` = 1 |
| 1 | `tool`: 1 ballpoint, 2 fountain, 3 fineliner, 4 highlighter, 5 pencil (P1), 6 tape (P1); others reserved |
| 2–3 | `flags`: bit 0 pressure, 1 altitude/azimuth, 2 twist, 3 simulated pressure, 4 shape, 5 audio ref, 6 dashed, 7 filled, 8 dotted; bits 9–15 reserved (0) |
| 4 | `algorithmVersion` (outline algorithm; old strokes keep rendering identically) |
| 5 | `stabiliser` 0–100 |
| 6–7 | `nibAngle` in 1/100 degree (0–17999), `0xFFFF` = automatic |
| 8–11 | `color` RGBA (canonical light-paper colour; dark paper is adapted at render time, ADR-0002 §7) |
| 12–15 | `width` f32, pt |
| 16–23 | `createdAt`: u48 HLC ms + u16 HLC counter |
| then | if audio ref: `recordingId` (12 raw bytes) + `offsetMs` u32 (position in the recording when the stroke began) |
| then | if shape: `kind` u8 (1 line, 2 polyline, 3 triangle, 4 rectangle, 5 ellipse, 6 polygon) + `n` u8 + `n` × f32 parameters |
| then | `count` varuint (1–20,000), then **column planes**: x, y as zigzag-varint deltas in **1/64 pt** (the first value absolute); `dt` as varuint in **1/4 ms** (sample 0 has t = 0); then, if flagged, pressure (0–255), altitude (0–π/2 → 0–255), azimuth (0–2π → 0–255, deltas mod 256) and twist (same) as zigzag-varint deltas |

- **`algorithmVersion` (byte 4).** Old strokes keep rendering identically. Amended 2026-12-09 (HF4a): one exception,
  version 1 was corrected in place to remove white cuts (ADR-0002 §7).
- Typical cost is 5–8 bytes per 240 Hz sample. Columns compress well in Drive uploads (ADR-0004 compresses).
- A stroke longer than 20,000 samples (~83 s of continuous drawing) is split by the engine into consecutive
  strokes with the same style.
- **Render-style flags (C3/C6).** `filled` (bit 7) draws a translucent fill only on closed shape kinds 3–6 (triangle,
  rectangle, ellipse, polygon) with tools 1, 2, 3 and 5, and is ignored elsewhere. `dashed` (bit 6) and `dotted` (bit 8)
  draw only with tools 1 and 3; if both are set, dotted wins, and writers set at most one. In `StrokeStyle` these keys
  are `true` or absent, so `encode(decode(b)) = b` holds. A future freehand fill takes a new bit. An arrow is a
  canonical `polyline` (C3) and needs no flag.
- **The decoder is total.** It bounds-checks everything, rejects a `count` larger than the remaining bytes allow
  (no memory bombs), rejects non-finite floats, and returns `{ ok: false, reason }` instead of throwing. A record it
  cannot decode (corrupt, or an unknown version or flag from a newer app) is **kept unchanged in the doc**: never
  deleted or rewritten, not drawn, and counted in diagnostics. Introducing a new codec version also bumps the page
  doc schema (§8), so older apps become read-only instead of misreading. New optional render flags may take reserved
  bits within codec v1, with no version or page-schema bump, but only after a forward-compatible slice has shipped that
  decodes them, draws the stroke plainly and keeps the bits through edits (C6a, for bits 7 and 8). Builds older than
  that slice keep such records unchanged but do not draw them.
- Property tests: `decode(encode(s))` stays within quantisation error (≤ 1/128 pt, ≤ 1/8 ms, pressure ≤ 1/510);
  `encode(decode(b)) = b` for every valid record; timestamps are monotone (negative `dt` is clamped to 0 when
  encoding); decoding random bytes never throws.

### 4. Write path and origins
> Amended 2026-12-06 (A4 F1): `Y.UndoManager` origin row; runtime origin registry for text origins; DocStore persists every non-`remote`/`tab`/`load` transaction by default; text coalescing keeps status `saving`.
> Amended 2026-12-06 (A4 F2): `seed` and `audio` origin rows; `ops.userEdit`; full `HlcTimestamp` for `lastLocalAt`; three-step compaction with monotonic `sync` fields.
> Amended 2026-12-06 (A4 F15): `DocStore.open` dedupes in-flight opens and `applyRemote` waits for them.

Every change runs inside `doc.transact(fn, origin)`, through an accessor or, for undo and redo, a per-doc
`Y.UndoManager` (§7). Origins:

| Origin | Who | Undoable | Persisted to `ops` | `userEdit` | Uploaded |
|---|---|---|---|---|---|
| `local` | user edits through the engine and features | yes | yes (`local: true`) | `true` | yes |
| registered text origin (TipTap's `ySyncPluginKey`) | TipTap edits in a text box | yes | yes (`local: true`) | `true` | yes |
| the doc's `Y.UndoManager` instance | `undo()` / `redo()` on the per-doc manager (§7) | — (it is undo/redo) | yes (`local: true`) | `true` | yes |
| `audio` | recording segment commits (`features/audio`, ADR-0005 §8) | no | yes (`local: true`) | `true` | yes |
| `system` | migrations, repairs, creating a recording | no | yes (`local: true`) | `false` | yes |
| `seed` | applying the frozen Welcome update (§1) | no | yes (`local: false`) | `false` | no: never makes a doc dirty for push; reaches Drive only inside a snapshot or full-state upload made for another reason |
| `remote` | sync engine applying Drive data | no | yes (`local: false`, by `applyRemote`) | `false` | no |
| `tab` | another tab's change via `BroadcastChannel` | no | no (that tab persisted it) | — | no |
| `load` | hydrating a doc from IndexedDB | no | no | — | no |
| any other (unknown or unregistered) origin | a missed registration or a new code path | no | yes (`local: true`) | `true` | yes |

- `UndoManager.clear()` does not transact, so it writes nothing.
- **Origin registry.** `model` exports a pure `createOriginRegistry(): OriginRegistry`. `app/compose` creates one and
  passes it to `createDocStore({ …, origins })`, to `pageOf(doc, { origins })` and to `NotebookHistory`.
  `features/text` calls `origins.registerText(ySyncPluginKey)` when its lazy chunk loads, before any text box
  mounts, so `@tiptap/y-tiptap` stays out of `model`, `storage` and the initial Library chunk (ADR-0002 §2). The
  registry also adds each registered key to the `trackedOrigins` of every attached per-doc `Y.UndoManager` (and of
  managers attached later), so typing is undoable.
- **Classification** (`OriginKind`, reported to observers): the string origins map to their own name;
  `instanceof Y.UndoManager` → `'local'`; a registered text origin → `'text'`; any other unknown origin → `'local'`.
- **Persist by default** (invariant 9, §11). `DocStore` persists **every** transaction whose origin is not one of
  the known non-persisted kinds `remote` (already appended by `applyRemote`), `tab` and `load`. An unknown or
  unregistered origin is persisted as `local: true, userEdit: true`. A missed registration may lose coalescing; it
  can never lose data.
- **`userEdit`** is `true` for `local`, registered text origins, `Y.UndoManager`, unknown origins and `audio`, and
  `false` for `seed`, `system` and `remote`. `lastLocalAt` advances only on `userEdit: true` ops.

**Committing a stroke** (target ≤ 50 ms p95 from pen lift to durable):
1. On `pointerup` the engine encodes the stroke and sets it in the page doc (origin `local`), draws it into its
   tiles and clears the wet layer in the same frame (ADR-0002 §6).
2. `DocStore` receives the `updateV2` event and queues the update. Updates queued in the same task and up to the next
   frame (16 ms) are written together in **one `readwrite` transaction on `ops`** with `durability: 'strict'`. Each op
   row stores `local`, `userEdit` and `at` (the full `HlcTimestamp`, §5). Updates from registered text origins may
   be coalesced in memory for up to 250 ms first (`mergeUpdatesV2`). While any update is queued or coalescing,
   `status()` is `'saving'`; `flush()` moves the coalescing buffers into the `ops` transaction immediately.
3. When the transaction completes, the change counts as **saved**. Saved / saving / error status is an observable
   `DocStore` state that the UI shows discreetly.
4. A change that touches several docs (move strokes to another page, delete a page with content) is written in the
   same `ops` transaction, so it is durable all at once.
5. The update is also posted on the `nen-docs` `BroadcastChannel` so other tabs apply it (origin `tab`).

**Loading a doc:** one `readonly` transaction reads `docs[docId]` and all `ops` for that doc. The app creates the
`Y.Doc`, applies the state and then the ops (origin `load`; replay is idempotent), and attaches persistence.
`DocStore.open(docId)` dedupes in-flight opens: concurrent callers share one load and one `Y.Doc`.

**Compaction** (per doc, when it has ≥ 50 ops, or 10 s after its last op; in the `compaction` lane, so never while a
pen or finger is down, ADR-0002 §3) runs in three steps:
1. **Read:** one `readonly` transaction reads `docs[docId]` and the doc's `ops` up to `maxOpId` (the highest op id
   for that doc at read time).
2. **Merge:** apply them to a scratch `Y.Doc({ gc: true })` and encode `encodeStateAsUpdateV2` plus the state
   vector, in yieldable `compaction`-lane slices.
3. **Commit:** one short `readwrite` transaction on `['docs','ops','sync']`. If `docs[docId]` changed since step 1
   (another tab compacted, or a purge deleted it), or the lowest op id read in step 1 is no longer in `ops` (another
   tab's compaction or a purge removed it), it writes nothing and the doc is rescheduled. The check compares
   `docs[docId].throughOpId` (the `maxOpId` that record covers; absent when there is no record) with the value read in
   step 1 and reads one `ops` key (coordinator, A4x review). Otherwise it writes `docs[docId]` (with `throughOpId =
   maxOpId`); deletes
   only the ops for that `docId` with `id <= maxOpId`; sets
   `compactedLocalThrough = max(existing, maxLocalOpIdInBatch)` (used by ADR-0004 to know what still needs uploading)
   and `lastLocalAt = maxHlc(existing, maxUserEditAtInBatch)`. Neither field is ever cleared or lowered: a batch with
   no local ops, or no `userEdit` ops, leaves the corresponding field unchanged.

Compaction works from **stored data, not from the in-memory doc**, so it can never drop an op written by another tab
that this tab has not applied yet.

**Remote updates** go through `DocStore.applyRemote`: one transaction appends the update to `ops` (`local: false`)
together with the sync engine's bookkeeping (ADR-0004 §7). Then, if the doc is loaded, the update is applied to it
(origin `remote`, not persisted again) and broadcast to other tabs. Docs that are not loaded need no `Y.Doc`. A crash
before the commit leads to a harmless re-download; after it, nothing is lost. `applyRemote(docId)` is serialised
after any in-flight `open(docId)`, so a remote update is never lost between a load's read and its attach.

**Last local change:** `DocStore.lastLocalAt(docId): Promise<HlcTimestamp | null>` is the later (`compareHlc`) of
the newest `at` among the doc's remaining `userEdit: true` ops and `sync.lastLocalAt` (set by compaction). ADR-0004
§10 uses it to tell whether this device changed an item after it was deleted elsewhere. Every comparison uses
`compareHlc`. The stroke commit path still writes only `ops`.

### 5. IndexedDB layout (`storage/`, `idb` 8.0.4)
> Amended 2026-12-06 (A4 F5): only a visible tab holds the sync lock continuously; DocStore broadcasts `committed` messages.
> Amended 2026-12-06 (A4 F12): `persist()` is requested after first render at launch, and again from Settings.

Database `notenoughnotes`, version 1:

| Store | Key | Value | Notes |
|---|---|---|---|
| `docs` | `docId` | `{ docId, kind, state (V2), sv, schema, bytes, compactedAt, throughOpId }` | compacted state per doc; `throughOpId` = highest op id merged into it (§4) |
| `ops` | auto-increment `id` | `{ id, docId, u (V2 update), local, userEdit, at (HlcTimestamp) }` | index `byDoc` on `[docId, id]`; append-only between compactions |
| `sync` | `docId` | `{ docId, uploadedOpId, compactedLocalThrough, lastLocalAt (HlcTimestamp), syncedSV, applied, … }` (full list: ADR-0004 §5) | the sync engine's bookkeeping; compaction writes only `compactedLocalThrough` and `lastLocalAt`, and never lowers them (§4) |
| `blobs` | `sha256` | `{ hash, data (Blob), mime, bytes, createdAt }` | content-addressed, immutable |
| `blobSync` | `sha256` | upload/download state | ADR-0004 §5, §9 |
| `meta` | string | device id, HLC state, install time, migration markers, persistence status | |
| `prefs` | string | device-only preferences (§9) | |
| `recChunks` | `[recordingId, segment, chunk]` | 1 s audio chunks while recording (ADR-0005 §8) | |
| `derived` | `[kind, id, contentKey]` | thumbnails, PDF text, recognition results | disposable; may be cleared at any time |
| `search` | notebook id | serialised MiniSearch index (owned by the search worker) | disposable, rebuildable |
| `versions` | `[notebookId, versionId]` | local version snapshots (P1, §10) | |

> Amended 2026-12-06 (A4 F2): `ops` rows store `userEdit` and the full `HlcTimestamp`; `sync.lastLocalAt` is an `HlcTimestamp`.

- **Durability:** content stores (`ops`, `docs`, `blobs`, `recChunks`, `sync`) use `durability: 'strict'`;
  `derived` and `search` use `'relaxed'`. The stroke commit path writes only `ops`.
- **Resilience:** every call goes through one helper that reopens the database after `UnknownError`,
  `InvalidStateError` or a `close` event (WebKit loses the connection after backgrounding) and retries with backoff.
  Pending updates stay queued in memory and are never dropped. After 2 s of failure the status becomes **error**:
  the UI shows a persistent "Can't save" banner with **Export notebook** (from memory) as an escape hatch. Writing
  stays possible.
- **Quota:** on `QuotaExceededError` the app first clears `derived` and `search`, then retries. If it still fails,
  it shows a "Storage full" sheet with guidance. **User data is never deleted automatically to make room.**
- **Tabs:** one tab at a time is the sync leader (Web Locks, `navigator.locks.request('nen-sync')`). Only a visible
  tab holds the lock continuously; a leader that becomes hidden flushes, makes one push attempt bounded to 4 s and
  releases the lock, and a hidden tab acquires it only for its own push-on-hide (ADR-0004 §12). The leader
  broadcasts the remote updates it applies, so other tabs stay current. After every `ops` commit, `DocStore`
  broadcasts `{ type: 'committed', docIds, local }` on `nen-docs`; the leader starts its 4 s push timer for a
  sibling tab's local commits. A `versionchange` from an upgrading tab makes the old tab flush and close its
  connection, then show "NotEnoughNotes was updated in another tab — reload".
- **Persistence:** `navigator.storage.persist()` is requested asynchronously at app launch, after the first render
  (and again from Settings). Settings shows the result and `navigator.storage.estimate()`.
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
> Amended 2026-12-06 (A4 F1): tracked origins come from the origin registry; undo/redo transactions are persisted and uploaded.
> Amended 2026-12-06 (A4 F7): event-driven entries of `{ docId, count }` steps, cross-doc redo clearing, groups with `cancel()` and a busy lock, two-step shape snap.

- **One linear history per open notebook, local changes only, kept for the session only.** It spans the notebook doc
  and every page doc. Remote, `tab`, `system`, `seed`, `audio` and `load` changes are never undone.
- Each loaded doc has a `Y.UndoManager` scoped to its content types, with `trackedOrigins` = `local` plus every text
  origin registered with the origin registry (§4), and `captureTimeout: 500` (so typing merges into words and
  phrases). Undo and redo transact with the manager itself as origin, so they are persisted and uploaded (§4). The
  engine calls `stopCapturing()` after every committed ink or object operation, so **each stroke, erase gesture,
  paste or transform is exactly one undo step**.
- `NotebookHistory` keeps a notebook-level stack of entries `{ steps: Array<{ docId, count }>, label, meta }`,
  driven by each manager's `stack-item-added` and `stack-item-updated` events, so the notebook stack always mirrors
  what the per-doc managers recorded.
  - `history.run(label, meta, fn)` groups every stack item that `fn` causes, across any number of docs, into one
    entry (`stopCapturing()` on the involved managers before and after). A `run()` that changes nothing pushes no
    entry.
  - A `stack-item-added` from a registered text origin outside any `run()` (typing) pushes a one-step entry;
    `stack-item-updated` (a `captureTimeout` merge) extends the entry it belongs to.
  - Any new addition clears the redo stack of every attached manager, so a redo never lands on top of a newer change
    in another doc.
  - `undo()` pops the top entry and calls `undo()` `count` times on each step's manager. `redo()` does the reverse.
- **Groups.** `history.group(label)` returns `{ run(fn), end(meta?), cancel() }` for a long, yielding operation that
  must be one undo step (PDF import in batches). Each `run(fn)` adds its stack items to the group's step counts,
  however much time passes between batches; `end(meta)` pushes one entry; `cancel()` undoes every accumulated step
  and clears the redo stacks. While a group is active the notebook holds a **busy lock**: local input and typing are
  blocked and a progress chip offers *Cancel*; remote apply continues. The busy lock is separate from `isReadOnly`
  (§8).
- **Shape snap (SHP-1, ADR-0006 §4).** The raw stroke commits in one `history.run`; the snapped shape then replaces
  it under the same `strokeId` in a second `history.run`, so the first undo restores the raw ink and the second
  removes the stroke.
- `meta` stores the selection and the affected page and bounds. Undo/redo restores the selection, scrolls the
  affected page into view if it is off screen, and briefly highlights the changed bounds (no motion with reduced
  motion).
- **Depth:** 500 entries (the oldest are dropped). Docs referenced by the history stay loaded (ADR-0002 §11). If
  more than 24 docs would be pinned, the oldest entries that reference the extra docs are dropped.
- TipTap's own undo plugin is **not installed**. In a focused text box, ⌘Z / ⇧⌘Z and the undo gestures call
  `NotebookHistory`, so typing and ink share one history. B5 stores the text selection in the entry `meta`.
- Not undoable: creating a recording (origin `system`; deleting one is undoable), recording segment commits
  (`audio`), migrations and repairs (`system`), the Welcome seed (`seed`).

### 8. Schema versions and migrations
- Each doc has `meta.schema`; the app knows the current schema per doc kind.
  - **Older doc:** migrate on load, in one transaction with origin `system`. Migrations must converge when two
    devices run them at the same time (set-if-absent, deterministic ids), and each one has a property test.
  - **Newer doc** (written by a newer app): open it **read-only** and show "Update NotEnoughNotes to edit this
    notebook". Accessors reject writes, and the sync engine never uploads for it.
- IndexedDB versions upgrade step by step in `idb`'s `upgrade` callback. An upgrade never deletes a store holding
  user data.

### 9. Device-only state (IndexedDB `meta` / `prefs`, never synced)
> Amended 2026-12-07 (wave-3a amendments, S1, B3-4): "toolbar UI state" is transient per-device tool state.

Device id; HLC; last opened notebook and page; camera per notebook; recents; panel and toolbar UI state (transient
per-device tool state such as `tools.state` and `toolbar.puckCorner`; the toolbar layout itself is the synced
`prefs.toolbar`, §2); **"draw
with Pencil only"** and palm-rejection settings (they depend on the hardware); handedness (P1); recognition model
downloads; persistence status; tutorial progress on this device.

### 10. Trash, versions and backup files
> Amended 2026-12-06 (A4 F3): items are tombstoned, not hard-deleted; strokes stay hard-deleted.
> Amended 2026-12-06 (A4 F4): local purge deletes `sync[docId]`; remote purges are handled by an idempotent reconciliation sweep with `recoveredFrom`.
> Amended 2026-12-06 (A4 F13): Trash purge needs `clock.now() - deletedAt.ms >= 30 d` and a non-future `deletedAt`.
> Amended 2026-12-06 (A4 F14): `.nen`/`.nenbackup` import rejects bad archives before allocating.
> Amended 2026-12-06 (A4 F15): copy with new ids rewrites notebook and page ids and keeps recording ids.
> Amended 2026-12-07 (B2w rulings): `.nen` manifest `version: 1`, `totalBytes`, `omitted`; writer in
> `features/export`.
> Amended 2026-12-07 (B9b/B11v rulings): local version rows and blob GC (B11v V2, V3).

- **Soft delete everywhere.** Deleting a notebook, folder, page or recording sets `deletedAt` (HLC). The item is
  hidden and listed in Trash for 30 days, and restore clears the field. Ink inside a page is hard-deleted
  (recoverable through undo or versions); images and text boxes are tombstoned with `deleted` and hard-deleted only
  after 30 days (§2).
- **Purge** (when `clock.now() - deletedAt.ms >= 30 d` and `deletedAt.ms <= clock.now()`, so a future-dated deletion
  never purges early; or "Delete now" with confirmation) is the **only** path that deletes notebook content (amended
  by ADR-0004). It never deletes the entry: it sets the purge marker (`purgedAt`, and `purgeOf` = the `deletedAt` it
  acted on), which leaves a hidden tombstone. Then it deletes the local docs together with their `ops` and their
  `sync[docId]` records (an open editor on that content closes or navigates away first), and the blobs no longer
  referenced anywhere, and ADR-0004 §10 moves the Drive files to Drive's own trash. A purge is
  **valid only while `deletedAt` still equals `purgeOf`**: if a concurrent restore cleared or changed `deletedAt`, the
  marker is void, and any device that sees it clears it and re-uploads what it still has (ADR-0004 §10).
- **Remote purges keep local work.** An idempotent **reconciliation sweep** runs on every pull and at boot over every
  `lib` and `nb:` entry. For each entry with a valid purge marker whose content still has local docs or ops: if this
  device changed that content after `deletedAt` (`lastLocalAt`, an `HlcTimestamp` compared with `compareHlc`, §4) or
  has not uploaded it yet, the sweep first writes a copy with new ids ("Recovered <title>") whose `lib` entry carries
  `recoveredFrom: <oldId>`; that write commits through `DocStore` before the old docs, ops and `sync` records are
  deleted. The sweep looks for an existing `recoveredFrom` first, so a crash between the two steps never creates a
  duplicate copy. A device never deletes content because data is merely missing from a remote doc; local
  notebook docs that still have no `lib` entry after a full reconciliation (ADR-0004 §7) are re-linked as
  "Recovered notebook". Nothing can vanish in a restore-versus-purge race.
- When a pull moves to Trash an item this device changed in the last 7 days, the app says so once ("<title> was
  moved to Trash on another device", **Restore**).
- **Versions (P1):** when a notebook closes after changes, and at most every 10 minutes, the app stores a local
  snapshot of all its docs in `versions` (the last 20, plus one per day for 7 days). A row holds every doc's V2
  state in one `Blob` with an index of offsets and SHA-256s, plus the blob hashes it references; rows are immutable,
  and blob GC reads every row's hashes inside its own transaction (B11v V2, V3). **Restoring creates a copy**
  ("<title> (restored Dec 6, 3:40 PM)") with new ids, so restoring never overwrites anything. Drive snapshots are
  restored the same way (ADR-0004).
- **`.nen` (one notebook) and `.nenbackup` (library, P1)** are ZIP files (`fflate`): `manifest.json` (`format`,
  `version`, app version, `exportedAt`, notebook entries, a doc list, and a blob list with SHA-256 and sizes),
  `docs/<docId>.ybin` (V2 state) and `blobs/<sha256>`. The `.nen` manifest also has `version: 1` (the first
  format), `totalBytes` (the archive's total uncompressed size, which import checks below) and `omitted` (the docs
  and blobs an export from memory could not read in time, D7; empty otherwise). The writer is
  `features/export/nen`, loaded lazily so `fflate` stays out of the initial chunk. Import first rejects the archive,
  before allocating anything,
  when: an entry path is not `manifest.json`, `docs/<docId>.ybin` or `blobs/<sha256>`; `manifest.json` is larger than
  4 MiB; any `.ybin` is larger than 64 MiB uncompressed; or the total uncompressed size exceeds the manifest's
  declaration or 512 MiB. It then verifies every hash, decodes every doc in a scratch `Y.Doc` before writing
  anything, and always creates new ids (the same copy mechanism as restore and "Duplicate notebook").
- **Copy with new ids** (Duplicate, Restore as copy, `.nen` import, Recovered): the copy gets a new `notebookId` and
  new `pageId`s, rewriting `meta` and the `pages` keys, but keeps the `recordingId` keys in
  `nb:<newId>.recordings`, so the 12-byte recording references inside stroke records (§3) stay valid.

### 11. Data-safety invariants (each one has tests)
> Amended 2026-12-06 (A4 F1): invariant 9, persist by default.
> Amended 2026-12-06 (A4 F2): invariant 10, monotonic compaction bookkeeping.
> Amended 2026-12-07 (B1b-fix ruling 15): invariant 11, the unload stash.
> Amended 2026-12-08 (B1b-fix ruling 16): invariant 11, stashed ops of a locally purged doc.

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
9. `DocStore` persists every transaction whose origin is not `remote`, `tab` or `load`; an unknown or unregistered
   origin is persisted as `local: true, userEdit: true`. A missed origin registration can lose coalescing, never data.
10. Compaction never clears or lowers `sync.compactedLocalThrough` or `sync.lastLocalAt`, and deletes only ops with
    `id <= maxOpId` that the `docs` state it writes contains.
11. WebKit can drop an `ops` transaction that is still open when the page unloads. So on `pagehide` and on hidden,
    `DocStore` synchronously stashes every op not yet committed (with its `docId`, `local`, `userEdit` and `at`) in
    `localStorage` under a per-page key. The next start adds every stashed op to `ops` before any doc opens, then
    removes the key. The stash never counts as saved (invariant 1). A local purge records each purged doc's
    `purgedAt` in `meta`; a stashed op for such a doc, stamped no later than that purge, is dropped instead, because
    the doc's stored state is gone and invariant 8's copy can no longer be made.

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
> Amended 2026-12-06 (A4 F8): `ink/codec` removed from B2; B1a owns it, and B2's `PageAccessor` handles raw stroke bytes.

- **Positive:** a stroke is durable in one small IndexedDB write; any update can be applied in any order, any
  number of times; pages load independently; storage failures are visible and recoverable; old and corrupt data is
  never destroyed; undo matches users' expectation of one step per stroke.
- **Negative / risks:** state grows a little with every writing session (client ids) and with deletions (delete
  sets; compaction through a fresh `Y.Doc` garbage-collects deleted content). The notebook-level history pins docs
  in memory (capped at 24). Multi-tab use needs `BroadcastChannel` and Web Locks (Safari ≥ 15.4, below our 18.4
  floor). A purge can leave Drive files in Drive's trash for 30 more days (intended).
- **Follow-ups:** B2 implements `model/` (schemas, accessors, HLC, ids, fractional order, migrations framework,
  origin registry, `NotebookHistory`) and `storage/` (`DocStore`, `LocalStore`, `BlobStore`, status, GC). B2's
  `PageAccessor` stores and returns raw `Uint8Array` stroke records and imports nothing from `src/ink`; B1a owns
  `ink/codec`. B9 builds trash and duplicate on these accessors. B11 uses `sync` and `blobSync` (ADR-0004). Versions
  and `.nenbackup` are P1.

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

## Amendment log
- 2026-12-06 · A4 F1 · §4, §7, §11 · `Y.UndoManager` origin row; pure `createOriginRegistry()` with runtime text-origin registration; persist-by-default invariant; `OriginKind` classification; text coalescing keeps status `saving` and `flush()` drains it.
- 2026-12-06 · A4 F2 · §1, §4, §5, §11 · `seed` origin; `ops.userEdit`; full `HlcTimestamp` for `ops.at` and `sync.lastLocalAt`; three-step compaction with monotonic `compactedLocalThrough`/`lastLocalAt`.
- 2026-12-06 · A4 F3 · §2, §10 · Item `edits` and causal `deleted` tombstones (edit wins); 30-day hard delete.
- 2026-12-06 · A4 F4 · §2, §10 · Local purge deletes `sync[docId]` after closing the editor; idempotent reconciliation sweep with `recoveredFrom`.
- 2026-12-06 · A4 F5 · §5 · Visible-tab sync leadership; `committed` broadcast on `nen-docs`.
- 2026-12-06 · A4 F7 · §7 · Event-driven history entries, cross-doc redo clearing, `group` with `cancel()` and busy lock, two-step shape snap.
- 2026-12-06 · A4 F8 · Consequences · `ink/codec` moved from B2 to B1a; B2 handles raw stroke bytes only.
- 2026-12-06 · A4 F12 · §5 · `persist()` requested asynchronously after first render, and from Settings.
- 2026-12-06 · A4 F13 · §1, §10 · HLC observe capped at `now + 24 h`; Trash purge needs 30 days elapsed and a non-future `deletedAt`.
- 2026-12-06 · A4 F14 · §10 · Archive import size and path guards before allocation.
- 2026-12-06 · A4 F15 · §4, §10 · `open` dedupe and `applyRemote` serialisation; copy-with-new-ids keeps recording ids.
- 2026-12-06 · coordinator (A4x review) · §2, §4, §5 · Compaction step 3 also aborts when the lowest op read in step 1 is gone (concurrent compaction or purge); `docs.throughOpId`; text `edits` stamps use origin `system` (ADR-0005 §4).
- 2026-12-07 · coordinator (B2w rulings) · §10 · `.nen` manifest `version: 1`, additive `totalBytes` and
  `omitted` (export from memory, D7); writer in `features/export/nen` behind a lazy loader.
- 2026-12-07 · coordinator (wave-3a amendments) · §2, §9 · page `bookmarkLabel?` (≤ 120 UTF-16 code units, LWW,
  `null` or `''` deletes; B2 Amendment 6); synced `prefs.textDefaults` (JSON LWW, B5 T5); device-only "toolbar UI
  state" means transient tool state (`tools.state`, `toolbar.puckCorner`), while the layout is synced `prefs.toolbar`
  (S1, B3-4).
- 2026-12-07 · coordinator (B9b/B11v rulings) · §2, §10 · additive `lib.smartViews` map (B9b R4; `lib` stays
  schema 1); a local version row holds its docs in one indexed `Blob`, rows are immutable, and blob GC scans
  their hashes instead of halting while `versions` is non-empty (B11v V2, V3).
- 2026-12-08 · coordinator (B3e rulings E2, E5) · §1, §2 · additive `lib.elements` map (B3e; `lib` stays schema 1):
  written-once codec v1 strokes at (0, 0); local creation caps (500 strokes and 256 KiB per element, 200 elements, 4
  MiB per map) with over-cap synced data kept readable; the §1 `lib` row lists Smart Views and Elements.
- 2026-12-08 · coordinator (C3/C6 rulings) · §3 · flags bit 7 `filled` and bit 8 `dotted` in codec v1 (no version or
  schema bump; C6a ships first and draws them plainly); render-style flag rules; arrows are canonical polylines (C3).
- 2026-12-09 · HF4a · §3 · one exception to `algorithmVersion`: outline version 1 was corrected in place to remove white
  cuts (no new version; ADR-0002 §7).
