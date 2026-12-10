# NotEnoughNotes — Architecture

- **Status:** accepted (task A3; the A4 review may amend) · Amended 2026-12-06 (A4)
- **Date:** 2026-12-06 · **Owner:** coordinator
- **Inputs:** ADR-0001 … ADR-0007, `docs/PRD.md`, the D1 design system (`docs/design/`), the D2 information
  architecture and screen specs (`docs/design/ia.md`, `docs/design/screens/`)

**How to use this document.** It is the map: where code lives, how the parts talk, and in which order they are
built. The ADRs are the source of truth for every decision. If this document and an ADR disagree, the ADR wins and
the coordinator fixes this document. The interface contracts in §6 are **binding starting signatures**: the owning
task may rename members, add members and tighten types; a change that affects another module needs a note
(`docs/notes/<ID>.md`) and the coordinator's OK, and the coordinator then updates §6.

## Executive summary
> Amended 2026-12-06 (A4 F1): typed text may be coalesced for up to 250 ms before its `ops` write.
> Amended 2026-12-06 (A4 F10): lane order `visible | compaction | sync | prefetch | thumbnails | indexing`.

- **One TypeScript web core** (React 19 shell + an imperative Canvas2D ink engine), shipped as an installable,
  offline-first PWA for iPadOS 26/27 (floor: Safari 18.4). An optional Capacitor shell (B15) wraps the same bundle and
  reaches native code only through `PlatformBridge` (ADR-0001, ADR-0006).
- **Content is Yjs.** One doc for the library, one per notebook, one per page with content, one for synced
  preferences. Every change is an update V2 that is appended to an IndexedDB op log within one frame (typed text:
  within 250 ms) and is **saved** when that transaction commits (ADR-0003).
- **Sync is a separate reader of committed data.** It uploads immutable log and snapshot files to the user's own
  Google Drive (`drive.file`) and applies remote files through the same op-log path. A change is **backed up** when
  Drive confirms a file containing it (ADR-0004).
- **Ink first.** Wet ink is drawn inside the pointer handler with a predicted tail; one app-wide scheduler
  (`lib/scheduler`) holds back every background job (compaction, sync, prefetch, thumbnails, indexing) while a pen or
  finger is down (ADR-0002 §3).
- **Features plug in; the engine never imports them.** Tools, page backgrounds and item kinds are registries; every
  command is an action; each feature exposes `install(deps)` and `app/` is the only composition root (ADR-0002 §9).
- **Boundaries are machine-checked** (ESLint import rules, four TypeScript projects, coverage thresholds) and every
  change passes the 9-stage `npm run ci` gate (ADR-0007).

## 1. Decision index
| ADR | Decides | Numbers worth remembering |
|---|---|---|
| [0001](adr/0001-platform-and-delivery.md) | PWA first (Stage A); optional Capacitor shell only with the user's OK (Stage B); feature detection, no UA sniffing; hosting needs the user's OK | Safari ≥ 18.4; precache ≤ 12 MB raw |
| [0002](adr/0002-app-architecture-and-ink-engine.md) | Module map and import rules; threads and the ink-first scheduler; hash router; three kinds of state; page-pt coordinates; tiled Canvas2D rendering; ink math and pens; registries; CSP | 512 px tiles, 250 MB pool; ≤ 4 ms per `pointermove`; lift → durable ≤ 50 ms |
| [0003](adr/0003-document-model-storage-history.md) | Yjs doc kinds and schemas; stroke codec v1; write path and origins; IndexedDB layout; blobs; notebook-wide undo; migrations; trash, purge markers, versions; data-safety invariants | depth 500, ≤ 24 pinned docs; compaction at 50 ops / 10 s |
| [0004](adr/0004-drive-sync-and-auth.md) | Drive layout and `appProperties`; file container; push, pull, snapshots, compaction; blobs; purge and recovery; scheduling; OAuth redirect sign-in; status contract; sync invariants | push 4 s / 30 s / 256 KB; poll 15 s / 60 s |
| [0005](adr/0005-content-libraries.md) | Exact dependencies; pdf.js import and rendering; vector PDF export; TipTap 3 text bound to Yjs; MiniSearch; TrOCR on onnxruntime-web; images; audio | query ≤ 150 ms over 10,000 pages |
| [0006](adr/0006-input-gestures-platform-bridge.md) | Input router and claims; palm shield; gesture state machine; Apple Pencil; action registry and keymap; width classes; Scribble; `PlatformBridge`; settings ownership | contact size 40 pt; pen lockout 300 ms; grazing 50 ms |
| [0007](adr/0007-testing-quality-ci.md) | Repo shape; TypeScript projects; lint; Vitest and fast-check; Playwright projects and fixtures; ports; the merge gate; licences; device verification | coverage 85/80, 75/65, 60/50; 8 Playwright projects |

## 2. Module map and dependencies
> Amended 2026-12-06 (A4 F6): `workers` import only feature `worker.ts` files, `ink` and worker-safe `lib`.

The full table of folders and allowed imports is ADR-0002 §1–§2 (enforced by ESLint). In short:

```mermaid
flowchart TD
  main["main.tsx (boot)"] --> app
  main --> storage
  main --> sync
  main --> platform
  main --> design
  app["app (shell, screens, composition root, keymap)"] --> features
  app --> engine
  app --> ui
  app --> sync
  app --> storage
  features["features/* (templates, text, images, pdf, export, audio, search, recognition)"] --> engine
  features --> storage
  features --> ui
  features --> platform
  workers["workers/*"] --> features
  workers --> ink
  ui["ui (components, strings, icons)"] --> design
  engine["engine (input, palm, gestures, camera, tiles, tools, actions)"] --> model
  engine --> platform
  engine --> ink
  sync["sync (Drive, auth, engine, format)"] --> storage
  sync --> model
  sync --> platform
  storage["storage (LocalStore, DocStore, BlobStore)"] --> model
  model["model (schemas, accessors, history, HLC)"] --> ink
  ink["ink (pure math, codec, colour)"] --> libpure["lib/pure"]
```

Every folder may also import `lib` (and `lib/pure`); features may import `model`, `ink` and `design` too, and
another feature only through its `index.ts`. `workers` import only `features/<x>/worker.ts` (never a feature's
`index.ts`), `ink` and the worker-safe `lib/pure`, `lib/ids` and `lib/sha256` (ADR-0002 §2). Nothing imports `app`
except `main.tsx`; `main.tsx` imports `sync` only for `completeAuthRedirect()`.

**Folder owners** (the task that creates the folder and owns its contracts; later tasks extend it under the same
rules):

| Folder | Owner | Notes |
|---|---|---|
| `main.tsx` | U1 (boot skeleton) | B2w adds the storage steps, B11w the auth redirect, B14 the service worker (§5) |
| `app/` shell, router, layout, width classes, theme, splash, live region, composition root | U1 | `app/compose.ts` gains one `install` line per feature |
| `app/services/**` (`AppServices`, `useServices()`), device-only settings store | B2w | storage boot steps 1, 3, 4 and composition steps 1, 2, 7 (§5); storage status feeds |
| `app/slots/` | U1 | slot registry (`SlotMap`, `registerSlotFill`, `<Slot>`); owners declare names in their block |
| `app/status/toasts.ts` | U1 | `showToast`, the one app-wide toast queue, beside `statusStore` |
| `app/sync/**` | B11w | sync UI (chip, popover, sheets, banners, Settings → Sync), session, composition, e2e hooks |
| `app/library/**` | B9 | library, folders, tags, Trash, search entry |
| `app/editor/**` | B1b (screen, engine mount), B3 (toolbar binding, tool options) | |
| `app/settings/**`, `app/onboarding/**` | B13 | Settings UI over B2w's device settings store; Test Pad UI with B12 |
| `app/keyboard/**` | B12 | keymap, cheat sheet |
| `ui/**`, `ui/strings/en.ts`, `ui/icons/**` | U1 | every task adds its strings to the catalog |
| `design/**` | B0 | generated `tokens.css`; tokens change only through `docs/design/tokens.json` |
| `ink/**` | B1a | B1a owns all pure ink math (pens, erasers, shapes, lasso, codec v1, colour); B12 adds `ink/scribble.ts` |
| `engine/**` core | B1b | camera, layout, input router, tiles, wet ink, overlay, spatial index, registries, actions, history wiring, traces |
| `engine/tools/**` | B3 | |
| `engine/selection/**` | B3s | lasso, selection state, selection bar, transforms |
| `engine/palm/**`, `engine/gestures/**`, `engine/input/config.ts` | B12 | B1b ships a minimal 2-finger pan/pinch behind the same interface and creates `engine/input/config.ts` with only its own entries; B12 owns the file after B1b |
| `model/**`, `storage/**`, `lib/ids`, `lib/scheduler` | B2 | |
| `sync/**` | B11 (headless core: `drive/`, `format/`, `engine/`, `testing/`, `config.ts`, `index.ts`, the `auth/` types) | B11w adds the `sync/auth/` implementations, the sync chip, popover and Settings → Sync |
| `platform/**` | U1 (web bridge, `FakeBridge`) | B14 extends (install, standalone); B15 adds `platform/capacitor/` |
| `features/templates` | B4 | plus the thumbnail service and `workers/thumbs` |
| `features/text` | B5 | |
| `features/images` | B6 | |
| `features/pdf`, `features/export` | B7 | |
| `features/audio` | B8 | `AudioService`, `RecordingClock` |
| `features/search`, `features/recognition` | B10 | |
| `harness/` | B1b | E2E-only |
| `test/`, `e2e/support/` | B0 | extended by every task |

> Amended 2026-12-06 (A4 F8): B1a owns all pure ink math; B12 adds only `ink/scribble.ts`.
> Amended 2026-12-06 (B2w): B2w owns the storage boot steps, `app/services/**` and the device-only settings store.
> Amended 2026-12-06 (B11 split): B11 owns the headless sync core; B11w adds sign-in, the auth redirect, composition
> step 6 and the sync UI.
> Amended 2026-12-07 (B11w rulings): new rows `app/slots/` and `app/status/toasts.ts` (U1) and `app/sync/**`
> (B11w: sync UI, session, composition helpers, e2e hooks).
> Amended 2026-12-07 (wave-3a amendments, S3): `engine/selection/**` is B3s's (lasso and selection split from B3).

## 3. State
ADR-0002 §4 defines three kinds of state that are never mixed. Two persisted, device-only kinds sit beside them:

| Kind | Lives in | Examples | Rules |
|---|---|---|---|
| **Content** | Yjs docs (`lib`, `nb:<id>`, `pg:<id>`, `prefs`) | notebooks, pages, strokes, items, recordings, presets, gesture map | the only source of truth for notes; written only through `model` accessors, inside `doc.transact(fn, origin)` |
| **Engine state** | the editor engine instance | camera, active tool, selection, wet ink, hover | React reads coarse topics through `useSyncExternalStore` (§6.4); never per pointer event |
| **UI state** | small zustand stores in `app/` | open panels, sheets, toolbar position | never persisted unless listed below |
| **Device-only** | IndexedDB `meta` and `prefs` stores | device id, HLC, last notebook and page, camera per notebook, recents, panel state, 1-finger mode, palm overrides, hover preview, handedness, `penSeen`, edge protection, auth token, sync binding, model downloads, tutorial progress | never synced (ADR-0003 §9, ADR-0004 §5, ADR-0006 §10) |
| **Derived** | IndexedDB `derived` and `search` | thumbnails, PDF text, recognition results, search index | disposable and rebuildable; `relaxed` durability; cleared first on quota errors |

**Synced settings** are the `prefs` doc keys: `presets`, `toolbar`, `gestures`, `pencil`, `palette`, `defaults`,
`textDefaults` (B5's typed-text defaults, a JSON LWW value parsed by B5; amended 2026-12-07).
Accessors return defaults for missing or invalid keys and **never write defaults** ("Reset to defaults" deletes keys).
A page entry's optional `bookmarkLabel` (at most 120 UTF-16 code units, LWW, independent of `bookmarked`) is
content like the rest of the entry (ADR-0003 §2, amended 2026-12-07).

## 4. Threads and the ink-first scheduler
> Amended 2026-12-06 (A4 F10): contact tokens, `sync` lane ahead of `prefetch`/`thumbnails`, starvation slice, thumbnail debounce, push-on-hide outside the scheduler.

| Thread | Work |
|---|---|
| Main | input, wet ink, camera, tiles (time-sliced), React chrome, Yjs docs, IndexedDB writes, sync orchestration |
| `pdf.js` worker | PDF parsing and operator lists |
| `search` worker | MiniSearch indexing and queries; the main thread persists its index to the `search` store (amended 2026-12-08, B10 R4) |
| `recognition` worker | TrOCR inference (opt-in) |
| `export` worker | vector PDF export from a serialisable export plan |
| `thumbs` worker | thumbnails with `OffscreenCanvas` where the content allows |

**`lib/scheduler`** (one per app, created by the composition root, §5) runs all non-input main-thread work in
slices that share **8 ms per frame**. Work happens in this order:

1. input handling and wet ink: synchronous, inside the event handlers, never queued;
2. **DocStore op writes**: never queued and never delayed (they are the durability path);
3. lane `visible`: tile renders for what is on screen (including PDF rasters); the only lane that runs during contact;
4. lane `compaction`: DocStore compaction (ADR-0003 §4);
5. lane `sync`: CPU work of the sync engine (decode, merge, diff); network and hashing are asynchronous;
6. lane `prefetch`: margin tiles, neighbouring page docs and blobs;
7. lane `thumbnails`: page thumbnails and library covers (page thumbnail regeneration is debounced by ≥ 1,000 ms);
8. lane `indexing`: search updates and handwriting recognition.

While any pen or finger holds a contact token (`beginContact()`, §6.1), lanes 4–8 wait until **150 ms after the
last contact ends**. Outside contact, a non-`visible` lane that has waited more than 2,000 ms of quiet time gets one
8 ms slice ahead of the lanes before it, so no lane starves. Asynchronous jobs gate
themselves with `await scheduler.quiet(ms)`: remote apply waits 150 ms (1 s for updates over 256 KB to a loaded doc,
ADR-0004 §7.8; while a text box is being typed in, up to 2 s more), recognition 2 s (ADR-0005 §6), silent token
renewal 60 s without input (ADR-0004 §13). `rAF` drives slices while the page is visible and `setTimeout` while it
is hidden (`requestIdleCallback` is not assumed). **Push-on-hide** (`docStore.flush()` plus building the push
payload) runs directly on `visibility → hidden`, not through the scheduler, because a hidden page may be frozen at
any moment (ADR-0004 §6.2, §12).

## 5. Boot and composition
> Amended 2026-12-06 (A4 F1): the composition root creates the origin registry and passes it to `DocStore`.
> Amended 2026-12-06 (A4 F2): Welcome seeding uses origin `seed`.
> Amended 2026-12-06 (A4 F5): push-on-hide takes `nen-sync` only for its one bounded push.
> Amended 2026-12-06 (A4 F10): push-on-hide runs directly, not through the scheduler.
> Amended 2026-12-06 (A4 F11): `createWorker` factories, thin feature descriptors, engine and built-in tools in the lazy editor chunk.
> Amended 2026-12-06 (A4 F14): `completeAuthRedirect` is purely local; the token is verified before sync starts.
> Amended 2026-12-06 (B2w): boot steps 1, 3, 4 and composition steps 1, 2, 7 are wired by B2w; owners per step.
> Amended 2026-12-06 (B11 split): boot step 2 and composition step 6 are wired by B11w over B11's sync core.
> Amended 2026-12-07 (B14 rulings): B14 creates the one shared idle gate after composition step 2 and binds its
> update controller after step 7.

**`main.tsx`** (in this order; each step is owned by the task in brackets):
1. Open `LocalStore` (`idb`, database `notenoughnotes`): upgrade and migrate; on `blocked` or `versionchange` show
   "NotEnoughNotes was updated in another tab — reload" [B2 API, wired by B2w].
2. `completeAuthRedirect(localStore)`: purely local, no network. If the URL fragment carries an OAuth response, check
   `state`, `replaceState` to the saved route after validating it as a `#/…` route, then store
   `{ accessToken, expiresAt, scopes, verified: false }` in `meta.auth`, all **before the router starts**. The
   `AuthProvider` verifies userinfo and `binding.sub` asynchronously later, before `SyncEngine` is enabled
   (ADR-0004 §13.1) [B11w].
3. Load the device id and HLC from `meta` (created on first run) [B2 API, wired by B2w].
4. On first run, apply the frozen Welcome seed (origin `seed`: not undoable, stored `local: false, userEdit: false`,
   never makes a doc dirty for push; idempotent, so it is safe before or after "Restore from Google Drive")
   [B2 mechanism, wired by B2w; B13 content].
5. `createPlatformBridge()` (web, or `platform/capacitor` when `window.Capacitor?.isNativePlatform?.()`) [U1, B15].
6. Register the service worker (`virtual:pwa-register`) [B14].
7. `const composition = await compose(…)`, once per page load and outside React; then mount
   `<App boot={{ store, device, bridge, pwa }} composition={composition} />` inside B2w's `ServicesProvider` [U1;
   B2w adds `store`, `device` and the provider].

**Composition root** (`app/compose.ts`, created once per app):
1. `scheduler = createScheduler(...)` [B2w];
2. `origins = createOriginRegistry()` (§6.2); `docStore = createDocStore({ store, scheduler, hlc, clock, broadcast,
   origins })`, `blobStore = createBlobStore(...)`, the `nen-docs` broadcast [B2w]; then
   `idle = createIdleGate({ scheduler, docStore })`, the app's one shared idle gate: B11w's silent renewal, B13's
   tips and the busy blockers of B5, B7 and B8 use it, and `sync` and `features` receive a structural slice of it
   [B14];
3. `actions = createActionRegistry()` and the four engine registries (tools, backgrounds, item kinds, stroke filters)
   [B1b]. The
   `engine` and the built-in engine tools are **not** imported here: they load with the lazy editor route chunk and
   register their tools when it loads, so the Library's initial JS stays within 200 KB gzip;
4. feature installs: `templates`, `pdf`, `images`, `text`, `export`, `audio`, `search`, `recognition`, each
   `install(deps)` with exactly the services it needs, each returning an uninstall function. A feature's
   `index.ts` is a thin descriptor that loads its heavy code with `import()` on first use. Features that use a worker
   receive a `createWorker: () => Worker` factory from `app/compose` (which owns the `new Worker(new URL(…))`
   calls), so no feature imports a `workers/` entry [each feature's task]. Registrations that only the editor uses
   (item kinds, tools, backgrounds, stroke filters, editor extensions) are made from `installEditor` in
   `src/app/editor/installs.ts`, which loads with the lazy editor chunk, never from `compose.ts`; a library-side
   consumer that needs one (for example an export started from the Library) loads the editor installs with
   `import()` first. Library-side parts of a feature (settings, library actions, sync hooks) still install here
   (amended 2026-12-08, B5 review);
5. the keymap (`app/keyboard`), bound to `actions` [B12];
6. `AuthProvider` + `SyncEngine` (started only when signed in) [B11w wires B11's engine], `AudioService` [B8];
7. open `lib` and `prefs` through `docStore` and build their accessors with the app's `ModelContext` (§6.2) [B2w];
   then bind the update controller to `pwaStatus`, `idle`, `docStore` and the status store [B14];
8. start the router [U1].

`compose()` is async and resolves to U1's composition `{ router, screens, announce, status, theme, dispose }` plus
`services: AppServices` (B2w: store, device id, clock, ids, HLC, scheduler, origins, `docStore`, `blobStore`,
broadcast, `ModelContext`, the `lib` and `prefs` docs with accessors, device settings; B14 adds `idle`); App receives it
as a prop and never calls `compose()`; screens read the services through `useServices()`.

**Per notebook:** the editor route (a lazy chunk that brings the engine and the built-in tools) calls
`createEngine(deps)` (§6.4) and `engine.destroy()` when it leaves.
`destroy()` registers nothing new, removes the engine's actions, releases its docs (queued writes still commit),
releases every open contact token and frees every canvas. On `visibility → hidden` the app calls `docStore.flush()`
directly (not through the scheduler) and the sync engine makes one push attempt bounded to 4 s, holding `nen-sync`
only for that push (ADR-0004 §12).

## 6. Interface contracts
> Amended 2026-12-06 (coordinator, B1a review): the shared geometry types live in `lib/pure/geometry.ts`.

Signatures are TypeScript sketches. The shared geometry types `Point`, `Rect`, `Matrix` and
`Unsubscribe = () => void` live in `lib/pure/geometry.ts` (owner B1a); until B1a merges, B2 and U1 declare
structurally equal local copies that the coordinator moves onto it after wave 1. Other types not spelled out are
owned by the module that declares the interface.

### 6.1 `lib/scheduler` (owner B2)
> Amended 2026-12-06 (A4 F10): `beginContact(): Unsubscribe` replaces the separate start and end calls; lane order changed.

```ts
type Lane = 'visible' | 'compaction' | 'sync' | 'prefetch' | 'thumbnails' | 'indexing';
interface Deadline { timeRemaining(): number }          // ms left in this frame's shared 8 ms budget
interface Task {
  lane: Lane;
  label: string;                                        // diagnostics only; never user content
  run(deadline: Deadline): boolean;                     // true = more work left, call again in a later slice
}
interface Scheduler {
  beginContact(): Unsubscribe;                          // one token per non-palm contact; release is idempotent
  readonly inContact: boolean;                          // true while any token is unreleased
  enqueue(task: Task, signal?: AbortSignal): Promise<void>;     // resolves when run() returns false
  quiet(minMs?: number, signal?: AbortSignal): Promise<void>;   // default 150: no contact for at least minMs
  subscribe(listener: () => void): Unsubscribe;                 // contact and queue changes (diagnostics HUD)
}
function createScheduler(opts: { clock: Clock; frames: FrameSource; budgetMs?: number }): Scheduler;
```
- The engine releases a token on palm reclassification, `pointerup`/`pointercancel`, and every open token on
  `engine.destroy()`, window blur and `visibility → hidden` (ADR-0006 §1).
- A non-`visible` lane that has waited more than 2,000 ms of quiet time gets one 8 ms slice ahead of earlier lanes
  (§4).

### 6.2 `model` (owner B2)
> Amended 2026-12-06 (A4 F1): origin registry; `pageOf(doc, { origins })`; `OriginKind` classification.
> Amended 2026-12-06 (A4 F2): `OriginKind` gains `seed` and `audio`.
> Amended 2026-12-06 (A4 F3): accessors and item iteration skip causally deleted items.
> Amended 2026-12-06 (A4 F7): event-driven `NotebookHistory`; groups with `end(meta?)` and `cancel()`; busy lock.
> Amended 2026-12-06 (B2 spec): accessors take `(doc, ctx: ModelContext)`; `undo()`/`redo()` return the applied entry.

```ts
type DocId = 'lib' | 'prefs' | `nb:${string}` | `pg:${string}`;

interface DocProvider {
  open(id: DocId): Promise<Y.Doc>;    // +1 reference; a doc that was never stored opens empty and nothing is
                                      // stored until its first update (a page's meta is written with its first content)
  retain(id: DocId): void;            // +1 reference on a doc that is already open (synchronous)
  release(id: DocId): void;           // −1; at 0 the doc unloads after its queued writes have committed
  isReadOnly(id: DocId): boolean;     // newer schema (ADR-0003 §8): accessors reject writes
}

interface ModelContext {              // one per app (B2w builds it); stamps (HLC, edits, modified) and read-only checks
  origins: OriginRegistry; hlc: Hlc; clock: Clock; ids: IdFactory; deviceId: string;
  isReadOnly(id: DocId): boolean;
}
function libraryOf(doc: Y.Doc, ctx: ModelContext): LibraryAccessor;
function notebookOf(doc: Y.Doc, ctx: ModelContext): NotebookAccessor;
function pageOf(doc: Y.Doc, ctx: ModelContext): PageAccessor;
function prefsOf(doc: Y.Doc, ctx: ModelContext): PrefsAccessor;

interface OriginRegistry {            // pure; one per app, created by app/compose (ADR-0003 §4)
  registerText(origin: object): void; // features/text: registerText(ySyncPluginKey) when its lazy chunk loads
  classify(origin: unknown): OriginKind;
  attach(manager: Y.UndoManager): Unsubscribe;   // adds every registered text origin, now and later, to trackedOrigins
}
function createOriginRegistry(): OriginRegistry;
```
- Accessors validate on read, fall back to defaults, never throw on bad data and never write defaults. Writes take an
  explicit origin and run in one `transact`.
- Observers deliver **change events with ids and origin**, for example
  `PageChange { strokes: { added, updated, removed }; items: { added, updated, removed }; origin: OriginKind }` with
  `OriginKind = 'local' | 'text' | 'system' | 'seed' | 'audio' | 'remote' | 'tab' | 'load'`. String origins map to
  their own name; a `Y.UndoManager` instance (undo/redo) → `'local'`; a registered text origin (TipTap's
  `ySyncPluginKey`) → `'text'`; any other unknown origin → `'local'`. `model` and `storage` never import
  `@tiptap/*`. The engine uses the events for dirty-rect invalidation and the spatial index.
- **Items** carry `edits` and an optional causal `deleted` tombstone (ADR-0003 §2): deleting an item keeps its key
  and content, and an edit on another device voids the delete. Accessors and item iteration skip causally deleted
  items; a restored item reappears with all its content, and an item becoming deleted or restored is reported as
  `removed` or `added`.
- **`NotebookHistory`** (`model/history`, ADR-0003 §7): `createNotebookHistory({ docs, origins })`, with
  `attach(id, doc)` for every doc the notebook's engine opens, `run(label, meta, fn)`, `undo()` and `redo()` (each
  returns the applied entry or `null`, so the engine restores the entry's `meta`),
  `canUndo`, `canRedo`, `busy`, `subscribe`. Entries are `{ steps: Array<{ docId, count }>, label, meta }`, driven
  by the per-doc managers' `stack-item-added`/`stack-item-updated` events; typing outside a `run()` pushes one-step
  entries; any new addition clears every attached redo stack; a `run()` that changes nothing pushes nothing. It pins
  docs through `docs.retain`/`release` (depth 500, ≤ 24 pinned docs). An entry alone spanning > 24 docs is applied,
  not recorded, and clears the stacks; so does a doc turning read-only.
- A long, yielding operation that must be one undo step (PDF import in batches of 25 pages) uses a history **group**:
  `history.group(label)` → `{ run(fn), end(meta?), cancel() }`. Steps accumulate across batches however long they
  take; `cancel()` undoes every accumulated step and clears the redo stacks. While a group is active `busy` is true:
  local input and typing are blocked and a progress chip offers *Cancel*, while remote apply continues. `busy` is
  separate from `isReadOnly`.
- A draw-and-hold shape snap is two `history.run` calls (raw stroke, then the shape under the same `strokeId`), so it
  undoes in two steps (`SHP-1`, ADR-0006 §4).
- `lib/ids` (`newId(): string`, 16 base64url characters), `model/hlc` (`now()`, `observe(remote)`), `lib/clock`
  (`now()`) are injected everywhere, so tests are deterministic.

### 6.3 `storage` (owner B2)
> Amended 2026-12-06 (A4 F1): persist by default; text coalescing keeps status `saving`.
> Amended 2026-12-06 (A4 F2): `lastLocalAt` returns a full `HlcTimestamp`; `userEdit` on ops; monotonic compaction.
> Amended 2026-12-06 (A4 F5): `committed` message on `nen-docs`; sibling-tab commits reach the sync leader.
> Amended 2026-12-06 (A4 F16): blob GC sentence fixed.
> Amended 2026-12-06 (B2 spec): `exportState`, `gateRemoteApply` (the text guard); optional `createDocStore` deps.
> Amended 2026-12-07 (B2 Amendment 7): `onBeforeFlush`, so B5's end-of-burst stamp is part of a hide flush.
> Amended 2026-12-07 (B2 review, B2-fix): `applyRemote` resolves once its transaction commits and its messages are
> posted; the in-memory apply follows, FIFO per doc behind the text guard. New problem code `storage.writeFailed`.

```ts
interface LocalStore {                // typed stores (ADR-0003 §5) + the resilience wrapper
  tx<T>(stores: StoreName[], mode: 'readonly' | 'readwrite', fn: (t: Tx) => Promise<T>,
        opts?: { durability?: 'strict' | 'relaxed' }): Promise<T>;   // fn awaits only requests of this transaction
  onVersionChange(cb: () => void): Unsubscribe;
  close(): void;
}
interface DocStore extends DocProvider {
  flush(): Promise<void>;                                   // every queued update committed
  status(): 'saved' | 'saving' | 'error';
  subscribe(cb: () => void): Unsubscribe;
  subscribeCommitted(cb: (e: { docIds: DocId[]; local: boolean }) => void): Unsubscribe;  // sync trigger, own + sibling tabs
  applyRemote(docId: DocId, updateV2: Uint8Array,
              mutate: (rec: SyncRecord) => SyncRecord): Promise<void>;  // one txn: ops + sync record, then apply
  lastLocalAt(docId: DocId): Promise<HlcTimestamp | null>;  // newest userEdit op, compareHlc (ADR-0003 §4)
  exportState(docId: DocId): Promise<Uint8Array>;          // V2 state; a loaded doc's includes unsaved and deferred updates
  gateRemoteApply(gate: (docId: DocId) => boolean): Unsubscribe;  // text guard (§7.4); the ops append never waits
  onBeforeFlush(cb: () => void): Unsubscribe;               // run first by every public flush() call
}
type DocsMessage =                                          // the nen-docs BroadcastChannel
  | { type: 'update'; docId: DocId; updateV2: Uint8Array }  // applied by other tabs with origin `tab`
  | { type: 'committed'; docIds: DocId[]; local: boolean }; // after every ops commit
interface BlobStore {
  put(data: Blob, mime: string): Promise<string>;          // returns the SHA-256 hex; idempotent
  get(sha256: string): Promise<Blob | null>;
  has(sha256: string): Promise<boolean>;
}
```
- `SyncRecord` and the `blobSync` record types are declared in `storage` (the schema owner); `sync` owns their
  meaning. Sync reads stored state and ops through `LocalStore` for push payloads (ADR-0004 §6.3).
- `DocStore` persists **every** transaction whose origin is not `remote`, `tab` or `load`; an unknown or unregistered
  origin is stored as `local: true, userEdit: true`, so a missed registration can lose coalescing but never data
  (ADR-0003 §4, invariant 9). Each op row stores `local`, `userEdit` and `at` (`HlcTimestamp`); `userEdit` is true
  for `local`, text, undo/redo, unknown and `audio` origins and false for `seed`, `system` and `remote`.
- `DocStore` batches updates from one task up to the next frame into one `readwrite` transaction on `ops`
  (`strict`); updates from registered text origins may first be coalesced in memory for up to 250 ms. While anything
  is queued or coalescing, `status()` is `'saving'`; `flush()` drains the coalescing buffers at once. Updates are
  posted on `nen-docs` (`DocsMessage`), and after every `ops` commit a `committed` message follows, so the sync leader
  starts its 4 s push timer for local commits made in sibling tabs (ADR-0004 §6.2, §12). `subscribeCommitted` fires
  for this tab's commits and for sibling tabs' `committed` messages.
- Compaction runs in the `compaction` lane in three steps (read, yieldable merge, short commit) and never clears or
  lowers `compactedLocalThrough` or `lastLocalAt` (ADR-0003 §4, invariant 10).
- Local blob GC runs in the compaction lane, under ADR-0003 §6 rules.
- `createDocStore` also takes optional `frames` (a `FrameSource`, for tests), `migrations` and `onProblem`.
- `onBeforeFlush`: the public `flush()` first calls every registered callback synchronously, in registration order,
  then commits pending work; writes a callback makes to an open doc are part of that flush (coalescing never defers
  them past it). The coalescing timer and compaction never run the callbacks. A throwing callback is caught and
  reported like other non-fatal callback errors; the rest still run. A `flush()` from inside a callback joins the
  flush in progress without running the callbacks again. Changes made while callbacks run apply from the next flush;
  `destroy()` clears them. Every `DocStore` implementation and test double has the method.

### 6.4 `engine` (owner B1b)
> Amended 2026-12-07 (wave-3a amendments, T1, J2, J4, J7, J8, S1): `EngineDeps.extensions`; `toolSettings` and
> `gesture` topics; install stubs for `tools/`, `selection/` and `gestures/`.

```ts
function createEngine(deps: EngineDeps): Engine;
interface EngineDeps {
  notebookId: string;
  container: HTMLElement;
  docs: DocProvider;                              // implemented by storage's DocStore
  tools: ToolRegistry; backgrounds: PageBackgroundRegistry; items: ItemKindRegistry;
  strokeFilters: StrokeFilterRegistry;            // §6.5; B12 registers scribble-to-erase
  extensions: EngineExtensionRegistry;            // §6.5; per-engine extensions (B5's text editing)
  actions: ActionRegistry;                        // the engine registers its actions; removes them on destroy
  bridge: PlatformBridge;
  prefs: PrefsAccessor;                           // synced: presets, gestures, pencil, palette
  device: DeviceSettings;                         // device-only, implemented by app over LocalStore
  scheduler: Scheduler;
  strings: EngineStrings;                         // engine-defined subset of ui/strings
  clock: Clock; ids: IdFactory; hlc: Hlc;
  model: ModelContext;                            // the app's ModelContext (§6.2) for pageOf() and history origins
  recordingClock?: RecordingClock;                // from features/audio
  announce(message: string): void;               // the app's polite live region
  initial?: { pageId?: string; camera?: CameraState };
}
interface Engine {
  mount(): Promise<void>;                         // first visible page drawn
  destroy(): Promise<void>;
  readonly history: NotebookHistory;
  subscribe(topic: EngineTopic, cb: () => void): Unsubscribe;
  getSnapshot<K extends EngineTopic>(topic: K): EngineSnapshots[K];
}
type EngineTopic = 'tool' | 'selection' | 'history' | 'page' | 'viewport' | 'status'  // viewport ≤ 10 Hz
  | 'toolSettings' | 'gesture';                    // plus marked owner blocks (B1b item 2)
interface DeviceSettings {                        // engine-defined; values clamped to engine/input/config ranges
  readonly oneFingerMode: 'scroll' | 'draw' | 'nothing';
  readonly palm: Partial<PalmThresholds>;
  readonly hoverPreview: boolean;
  readonly handedness: 'right' | 'left';
  readonly penSeen: boolean;
  markPenSeen(): void;
  subscribe(cb: () => void): Unsubscribe;
}
```
Commands are not methods: the engine registers actions (`history.undo`, `tool.select:<id>`, `view.zoomFit`, …) and
the UI invokes them through the registry.

**Install stubs.** B1b creates `engine/tools/index.ts` (`installTools`, B3), `engine/selection/index.ts`
(`installSelection`, B3s) and `engine/gestures/index.ts` (`installGestures`, B12), each returning `null` until its
owner replaces the file. `createEngine` calls each once, treats `null` as not installed and runs each install's
`destroy()` from `engine.destroy()`; the env types are B1b item 1. The `Engine` interface gains no member.

### 6.5 Registries (types in `engine/registries`, owner B1b)
> Amended 2026-12-06 (A4 F11): `ExportItem` and `ExportEnv` defined.
> Amended 2026-12-07 (wave-3a rulings): stroke-end filters, so B12's scribble-to-erase needs no change to B3's pens.
> Amended 2026-12-07 (wave-3a amendments, T1, T3, T18, B3s-12, N3, J8): `EngineExtensionRegistry`; `ItemEnv`;
> `ItemKind.capture?`, `prepareClone?` and `onTap?`; `ToolContext.engine` and `emitGesture`; a background stack.
> Amended 2026-12-07 (wave-3b amendments, S2, B1b seam 7): tap handlers (`registerTapHandler`) run before `onTap?`.
> Amended 2026-12-08 (B5 ruling 2): `ExportEnv.page`, so a kind's `exportPart` can read its page content.
> Amended 2026-12-10 (C2b): `ItemKind.flatRender?`, so flat renders of a selection draw `dom` items;
> `excludeFromTiles` hides excluded `dom` hosts.

```ts
interface ToolRegistry { register(id: ToolId, factory: (ctx: ToolContext) => Tool): Unsubscribe; ids(): ToolId[] }
interface ToolContext {
  camera: CameraApi; pages: PagesApi; hit: HitTestApi; selection: SelectionApi;
  overlay: OverlayApi; wet: WetInkApi; history: NotebookHistory;
  ids: IdFactory; hlc: Hlc; clock: Clock; recordingClock?: RecordingClock;
  settings: ToolSettingsApi;                       // active preset and style, gesture parameters
  invalidate(pageId: string, rect: Rect): void;
  haptic(kind: 'alignment' | 'pathCompleted', at: Point): void;   // bridge, or the web opacity pulse
  strings: EngineStrings;
  strokeEnd: { run(c: StrokeEndCandidate): boolean };   // true: a filter consumed the stroke, nothing commits
  engine: Engine;                                  // read snapshots and subscribe
  emitGesture(event: GestureEvent): void;          // feeds the 'gesture' topic (B1b item 2)
}
interface StrokeFilterRegistry {
  register(id: string, factory: (ctx: ToolContext) => StrokeEndFilter): Unsubscribe; ids(): string[];
}
interface StrokeEndFilter { onStrokeEnd(c: StrokeEndCandidate): boolean; destroy?(): void }
interface StrokeEndCandidate { pageId: string; toolId: ToolId; data: StrokeData; bounds: Rect }  // page pt
interface EngineExtensionRegistry {               // id rules as StrokeFilterRegistry
  register(id: string, factory: (ctx: EngineExtensionContext) => EngineExtension): Unsubscribe; ids(): string[];
}
interface EngineExtension { destroy(): void }
interface Tool {
  onPointerDown(p: ToolPointer): void;
  onPointerMove(p: ToolPointer): void;             // p.samples = coalesced, p.predicted = predicted
  onPointerUp(p: ToolPointer): void;
  onPointerCancel(p: ToolPointer, reason: 'system' | 'palm' | 'lifecycle'): void;  // palm = roll back everything
  onHover?(p: ToolPointer | null): void;
  cursor(): CursorSpec;
  renderOverlay?(o: OverlayContext): void;
  deactivate(): void;
}
interface PageBackgroundRegistry { register(kind: 'template' | 'pdf', factory: BackgroundFactory): Unsubscribe }
                                                // a stack per kind: newest wins, Unsubscribe restores the previous
interface BackgroundFactory { create(env: BackgroundEnv): PageBackground }      // one per engine
interface PageBackground {
  render(ctx: Ctx2D, page: PageRecord, tile: TileView): 'done' | 'pending';    // pending: env.invalidate later
  tone(page: PageRecord): 'light' | 'dark' | 'unknown';                       // highlighter blend (ADR-0002 §6)
  release(pageId: string): void; destroy(): void;
}
interface ItemKindRegistry { register(kind: ItemKind): Unsubscribe }
interface ItemKind {                                  // stateless descriptor (closures over app services are fine)
  kind: 'image' | 'text' | string;
  layer: 'canvas' | 'dom';
  bounds(item: ItemRecord): Rect;                    // page pt, rotation included
  hitTest(item: ItemRecord, at: Point, tolerancePt: number): boolean;
  render?(ctx: Ctx2D, item: ItemRecord, tile: TileView, env: ItemEnv): 'done' | 'pending';   // canvas layer
  mount?(el: HTMLElement, item: ItemRecord, env: ItemEnv): { update(item: ItemRecord): void; unmount(): void };
  transform(item: ItemRecord, m: Matrix): ItemPatch;  // baked on release (ADR-0002 §8)
  exportPart(item: ItemRecord, env: ExportEnv): Promise<ExportItem>;   // used by features/export
  flatRender?(item: ItemRecord, env: FlatRenderEnv): Promise<FlatPainter | null>;   // dom layer; flat renders only
  capture?(item: ItemRecord, page: PageAccessor): unknown;            // at copy, cut, duplicate, move; before delete
  prepareClone?(item: ItemRecord, o: { notebookId: string; registerAsset: RegisterAsset; // B2's notebook member
    payload: unknown }): Promise<CreateItemInput>;  // every paste, duplicate or move, same notebook too
  onTap?(item: ItemRecord, at: Point, ctx: ActionContext, env: ItemEnv): boolean;   // at in page pt; true: consumed
}
interface ItemEnv {
  engine: Engine; pageId: string; notebookId: string;
  tone(): 'light' | 'dark' | 'unknown'; readOnly(): boolean; page: PageAccessor;
  subscribe(cb: () => void): Unsubscribe;          // fires when tone() or readOnly() changes
}
interface FlatRenderEnv { readonly page: PageAccessor; readonly pageSize: { w: number; h: number } }
type FlatPainter = (ctx: Ctx2D) => void;            // page pt (the caller sets pt to px); synchronous
type ExportItem =
  | { kind: 'image'; sha256: string; mime: 'image/jpeg' | 'image/png'; frame: Frame; crop: NormRect | null }
  | { kind: 'text'; frame: Frame; runs: readonly MeasuredTextRun[] };
interface ExportEnv {
  readonly page: PageAccessor;                                               // the page being exported
  readBlob(sha256: string): Promise<Blob>;                                   // (proposed)
  fontBytes(face: string, weight: number, style: 'normal' | 'italic'): Promise<ArrayBuffer>;   // (proposed) WOFF2
}
```
`Frame` is the item `frame` value `{ x, y, w, h, rot }` and `NormRect` the normalised crop rectangle (ADR-0003 §2).
`MeasuredTextRun` is a run of text with its font, size, colour and per-line boxes measured with
`Range.getClientRects()` at zoom 1 (§7.8); B5 defines its fields with B7. Stored images are already JPEG or PNG
(import re-encodes, ADR-0005 §3 and §7). Kinds without an `exportPart` are not exported.

**Flat renders.** Only `SelectionApi.renderSelection` asks for them (the selection PNG, the Copy PNG and the
transform preview). A `dom`-layer kind with `flatRender?` lays the item out off-screen exactly as `mount?` shows it
on light paper, loads its fonts (3 s fallback), and resolves a synchronous painter, or `null` when nothing shows. The
engine draws ink and canvas items, then the painters in item order at the requested scale, and encodes once. Live
tiles never ask; thumbnails keep their schematic lines (N9). A kind without `flatRender?` is left out of flat
renders; a rejected prepare rejects the render. An excluded `dom` host (`excludeFromTiles`) is `visibility: hidden`
until its last exclusion ends, and repaints no tile (tiles never draw it).

**Engine extensions.** Factories run once per engine, in registration order, after the engine registers its own
actions and before `mount()` resolves; `destroy()` runs in reverse order before docs are released; a throw is caught
and logged; a later registration applies only to later engines. `EngineExtensionContext` is B1b item 16 (no `emit`,
no tool activation besides `tools.select`). **Item hooks.** B1b gives each `dom` item one host element in the page's
`.text-layer` and passes the same `ItemEnv` to `render?` and `mount?`; `pages.itemEnv(pageId)` is `null` while the
page is unmounted. `capture?` returns an opaque payload (a text item's is its fragment as Yjs update bytes) that B3s
hands back to `prepareClone?`; kinds without `prepareClone?` get a same-notebook record clone and are skipped
across notebooks. B3s's tap routing (`selection.selectAt`) first offers the hit-tested tap to the handlers from
`SelectionApi.registerTapHandler`, newest first (B8's audio seek), then calls the hit kind's `onTap?` (B5 links and
text editing), then selects; `true` at either step stops it.

### 6.6 Actions (`engine/actions`, owner B1b; keymap B12)
> Amended 2026-12-07 (wave-3a amendments, T17, N2): `ActionContext.point` is in client coordinates (ADR-0006 §5).

`Action` and `ActionContext` are exactly ADR-0006 §5. The registry:
```ts
interface ActionRegistry {
  register(action: Action<any>): Unsubscribe;      // duplicate ids throw in development
  get(id: ActionId): Action<any> | undefined;
  list(): readonly Action<any>[];
  invoke(id: ActionId, ctx: ActionContext, args?: unknown): Promise<boolean>;   // false if missing or disabled
  changed(): void;                                 // owners call it when enabled/checked may have changed
  subscribe(cb: () => void): Unsubscribe;
}
```
Every gesture-bound or keyboard-bound action also has a visible control (ADR-0006 §9).

**Stroke-end filters.** Each engine instantiates the registered filter factories once, in registration order.
The pen tools that ADR-0006 §4 names for scribble-to-erase (ballpoint, fountain, fineliner, pencil) call
`ctx.strokeEnd.run(candidate)` in `onPointerUp` before committing; the first filter that returns `true` consumes the
stroke, and the tool then commits nothing and clears its wet ink in the same frame. A consuming filter performs its own
writes in one `history.run`. The highlighter, erasers, lasso, the shape tool and a stroke already committed by
draw-and-hold never call it. B1b ships the registry and the call in its ballpoint with no filter registered; B3's
pens make the same call; B12 registers `scribble` from the editor chunk.

### 6.7 Features
> Amended 2026-12-06 (A4 F11): `index.ts` is a thin descriptor that loads heavy code with `import()`; workers come from `createWorker` factories.

```ts
// features/<x>/index.ts — the only file other folders may import; a thin descriptor
export interface ExportDeps {                      // each feature declares exactly what it needs
  items: ItemKindRegistry; actions: ActionRegistry;
  blobs: BlobStore; requestBlob: (sha256: string, priority: 'visible' | 'soon' | 'background') => Promise<Blob>;
  bridge: PlatformBridge; scheduler: Scheduler; strings: ExportStrings;
  createWorker: () => Worker;                      // app/compose: () => new Worker(new URL('../workers/export.ts', import.meta.url), { type: 'module' })
}
export function install(deps: ExportDeps): () => void;   // returns uninstall; registers descriptors only
// heavy code loads on first use: const { buildPdf } = await import('./pdf');
```
There is no shared "feature context" type. Features never import `sync`; anything from sync arrives as a function in
`deps` (for example `requestBlob`). `install()` registers actions, tool factories and item kinds whose heavy
implementation (TipTap, pdf.js, pdf-lib, ORT) loads with `import()` the first time it is needed, and workers are
created only through the `createWorker` factories `app/compose` passes in. `engine` and the built-in tools load with
the lazy editor route chunk, so Library JS stays within its 200 KB gz budget (ADR-0007 §7). `@tiptap/*` and
`prosemirror-*` load only through B5's literal `import()` (`loadTextEditor()`); B5's eager code, static renderer and
engine extension import neither (T12, amended 2026-12-07).

### 6.8 Sync, platform and audio
> Amended 2026-12-06 (A4 F14): `completeAuthRedirect` is purely local; verification is asynchronous.
> Amended 2026-12-07 (wave-3b amendments, B8 A3, A4, A5): `AudioService.clockFor`; notebook-first `play`;
> `PlaybackRate`; `RecordingClock` is B1b's type.

- `SyncEngine` and `AuthProvider`: ADR-0004 §15. `completeAuthRedirect(store: LocalStore): Promise<void>` is
  exported from `sync/auth` for `main.tsx` only. It is purely local (validated `#/…` `replaceState`, token stored
  with `verified: false`); `AuthProvider` verifies it before `SyncEngine` is enabled (ADR-0004 §13.1).
- `PlatformBridge`: ADR-0006 §8 (optional members are absent, never throwing stubs). Tests use `FakeBridge`.
- Audio (owner B8; `RecordingClock` is B1b's type in `engine/types.ts`, and B8 implements it):
  ```ts
  interface RecordingClock {
    current(): { readonly recordingId: string; readonly offsetMs: number } | null;
    subscribe(cb: () => void): Unsubscribe;
  }
  type PlaybackRate = 0.5 | 0.75 | 1 | 1.25 | 1.5 | 2;
  interface AudioService {
    readonly clock: RecordingClock;
    clockFor(notebookId: string): RecordingClock;  // current() is null unless the running recording is this notebook's
    state(): AudioState; subscribe(cb: () => void): Unsubscribe;
    record(notebookId: string): Promise<void>; pause(): void; resume(): void; stop(): Promise<void>;
    play(notebookId: string, recordingId: string, atMs?: number): Promise<void>; seek(atMs: number): void;
    setRate(rate: PlaybackRate): void;
  }
  ```
  Members that need a notebook take `notebookId` first. `offsetMs` counts from the recorder's `start` event and
  excludes paused time. The editor passes `recordingClock: services.audio.clockFor(notebookId)` (in
  `app/editor/mountEngine.ts`), so only the owning notebook's strokes are stamped while a recording keeps running
  across notebooks. B8's further members (`pausePlayback`, player, rename, delete, levels, the interrupted prompt,
  `dispose`) are in `B8.md` item 1.

### 6.9 Strings and locale
- One catalog, `src/ui/strings/en.ts` (U1 creates it from the string table in `docs/design/ia.md`). Every
  user-facing string lives there; no placeholder or lorem text ships.
- The engine receives `EngineStrings`; storage and sync emit **codes** (`storage.full`, `sync.folderTrashed`, …)
  that the UI maps to catalog strings.
- `Intl.PluralRules` for counts, `Intl.DateTimeFormat`/`RelativeTimeFormat` for dates, no sentences built by
  concatenation, logical CSS properties (`margin-inline-start`) so a later locale or RTL is possible.

## 7. Key flows

### 7.1 Stroke commit
> Amended 2026-12-06 (A4 F10): the router holds a contact token from `beginContact()` and releases it.

> Amended 2026-12-06 (A4 F5): `DocStore` posts `update` and `committed` on `nen-docs`.

```mermaid
sequenceDiagram
  participant P as Pencil
  participant R as InputRouter
  participant T as Pen tool
  participant W as Wet layer
  participant A as Page accessor
  participant D as DocStore
  participant I as IndexedDB
  participant S as SyncEngine
  P->>R: pointerdown (pen)
  R->>R: claim tool, release = scheduler.beginContact()
  R->>T: onPointerDown
  loop every pointermove
    P->>R: coalesced and predicted samples
    R->>T: onPointerMove
    T->>W: extend outline, redraw dirty rect, draw predicted tail
  end
  P->>R: pointerup
  R->>T: onPointerUp
  T->>A: history.run - encode codec v1, set stroke (origin local)
  T->>W: draw into ink tiles and clear wet layer in the same frame
  R->>R: release()
  A-->>D: updateV2 event
  D->>I: one readwrite txn on ops, batched up to 16 ms, strict
  I-->>D: complete
  D-->>D: status saved, post update and committed on nen-docs
  D-->>S: committed (docIds, local)
  S->>S: push 4 s later (ADR-0004 6.2)
```
Budget: pen lift → durable ≤ 50 ms p95 (ADR-0002 §11). The token is also released on palm reclassification,
`pointercancel`, `engine.destroy()`, `blur` and `hidden`; release is idempotent (§6.1).

### 7.2 Page virtualisation and doc lifecycle
| Distance from the viewport | Page DOM and tiles | Page doc |
|---|---|---|
| visible | mounted; tiles at the settled zoom, `visible` lane | open |
| ±1 … ±2 pages | mounted; margin tiles in the `prefetch` lane | open |
| ±3 … ±6 pages | unmounted (canvases released) | stays open (hysteresis) |
| beyond ±6 | unmounted | released, unless it has queued writes or is pinned by undo |

A page without a doc is a blank page (template only). The first content on it opens `pg:<id>` empty and writes its
`meta` in the same transaction. Tile memory is one LRU pool capped at 250 MB.

### 7.3 Undo and redo
> Amended 2026-12-06 (A4 F7): event-driven entries, cancellable groups with a busy lock, SHP-1 two-step undo.

> Amended 2026-12-06 (A4 F2): `seed` and `audio` origins are never undone.

`history.run(label, meta, fn)` records one entry across every doc `fn` touches; each stroke, erase gesture, paste or
transform is exactly one entry, and a no-op `run()` records nothing. Entries are built from the per-doc managers'
`stack-item-added`/`stack-item-updated` events, so typing outside `run()` becomes its own one-step entry; any new
entry clears every redo stack. `undo()` calls the involved docs' `Y.UndoManager`s, restores the selection from
`meta`, scrolls the affected page into view and announces the result. Only `local` and registered text origins are
undoable (undo/redo themselves run with the `Y.UndoManager` origin); remote, tab, system, seed, audio and load
changes are never undone (ADR-0003 §7). Long operations (imports) use `history.group(label)`: one entry whatever
their length, `cancel()` rolls them back, and the group's busy lock blocks local input but not remote apply. A
draw-and-hold shape snap is two entries: the raw stroke, then the shape under the same `strokeId` (SHP-1). In a
focused text box ⌘Z / ⇧⌘Z and `beforeinput` `historyUndo`/`historyRedo` go to the same history (ADR-0005 §4,
ADR-0006 §3).

### 7.4 Remote apply
> Amended 2026-12-06 (A4 F3): the text guard defers `applyRemote` to a page with a focused text box (at most 2 s).
> Amended 2026-12-06 (B2 spec): the guard sits in `DocStore` after the commit, so the `ops` append never waits
> (ADR-0004 §7.8); it also defers applying sibling-tab (`tab`) updates to a guarded doc in memory.

```mermaid
sequenceDiagram
  participant S as SyncEngine (leader tab)
  participant G as Drive
  participant Q as Scheduler
  participant D as DocStore
  participant I as IndexedDB
  participant E as Engine (doc loaded)
  participant O as Other tabs
  S->>G: changes.list from pageToken
  G-->>S: changed files
  S->>G: download log or snapshot
  S->>S: verify sha, container and scratch decode
  S->>Q: quiet(150 ms), 1 s for big updates to loaded docs
  S->>D: applyRemote(docId, update, mutate adds fileId to applied)
  D->>I: one readwrite txn - append ops (local false) and sync record
  I-->>D: committed
  D->>D: text guard (gateRemoteApply) - wait while composing or < 150 ms since a keystroke, at most 2 s
  D->>E: applyUpdateV2 (origin remote, not persisted again)
  E->>E: PageChange - invalidate tiles, update index
  D->>O: post on nen-docs (origin tab)
  S->>I: store the next pageToken after the whole page committed
```

### 7.5 Push
> Amended 2026-12-06 (A4 F13): after a checksum mismatch the bytes are re-sent under a new file id.

```mermaid
sequenceDiagram
  participant D as DocStore
  participant S as SyncEngine
  participant I as IndexedDB
  participant G as Drive
  D-->>S: committed local ops for a doc
  S->>S: wait 4 s (at most 30 s, or until 256 KB pending)
  S->>S: upload the notebook's pending blobs first
  S->>I: readonly txn - stored state, ops after uploadedOpId, sync record
  S->>S: payload (merged ops or catch-up diff), container, gzip, sha
  S->>I: write pending (pre-generated fileId, bytes, opIdMax, svAfter)
  S->>G: create the file with that id
  G-->>S: id and sha256Checksum
  S->>I: confirm txn - uploadedOpId, syncedSV, applied, clear pending
  S-->>S: these changes are now backed up
```
After a timeout or crash the engine first asks Drive for the file id: same hash = uploaded; missing = the same bytes
are sent again with the same id; a different checksum = the bytes are re-sent with a **new** id from `idPool` and
`pending.fileId` is updated (ADR-0004 §6.4).

### 7.6 Trash, purge and recovery
> Amended 2026-12-06 (A4 F4): local purge deletes `sync` records; remote purges run as an idempotent sweep with `recoveredFrom`; void markers re-upload `forceApply` snapshots.

> Amended 2026-12-06 (A4 F2): "changed here after `deletedAt`" compares `lastLocalAt` as `HlcTimestamp`.

> Amended 2026-12-06 (A4 F13): the 30-day purge uses the wall clock.

> Amended 2026-12-07 (B2w rulings): the startup sweep (`reconcilePurges`) runs after the first render and the first
> `scheduler.quiet()`, followed by local blob GC (`runBlobGc`), so neither delays the first paint.

Local purge (30 days after `deletedAt` by the wall clock, only when `deletedAt.ms <= clock.now()`, or *Delete now*)
sets `purgedAt` + `purgeOf`, closes the notebook's editor if it is open, deletes its local `docs`, `ops` and `sync`
records and unreferenced blobs, keeps the tombstone entry, and moves the notebook's Drive files to Drive's trash.
A purge seen from another device is handled by an idempotent sweep after every pull and at startup (after the first
render), over every entry
with `purgedAt` that still has local `docs` or `ops`:
```mermaid
flowchart TD
  A["Sweep: entry with purgedAt and local docs or ops"] --> B{"deletedAt still equals purgeOf?"}
  B -- "no: void marker" --> C["Clear the marker, untrash its Drive files, upload full snapshots with forceApply"]
  B -- yes --> D{"lastLocalAt after deletedAt (compareHlc), or ops not uploaded yet?"}
  D -- yes --> G{"lib entry with recoveredFrom = this id exists?"}
  G -- no --> E["Commit a copy with new ids through DocStore: Recovered title, recoveredFrom, uploads like any change"]
  G -- yes --> F
  E --> F["Delete local docs, ops, sync records and unreferenced blobs, keep the tombstone"]
  D -- no --> F
```
A crash at any point only makes the next sweep repeat the work.
A device never deletes content because data is missing from a remote doc. Notebook docs that still have no `lib`
entry after a full reconciliation are re-linked as "Recovered notebook" (ADR-0003 §10, ADR-0004 §10).

### 7.7 PDF import
Pick (bridge `pickFiles`) → read bytes → `BlobStore.put` (SHA-256) → asset registry entry in `nb:` → page records
(`{ kind: 'pdf', blob, pageIndex }`, size from `getViewport({ scale: 1 })` with `/Rotate`) in batches of 25 inside
one history group → the `pdf` background renders visible pages first (≤ 2 tasks, `visible` lane), the rest on
demand → `getTextContent()` at idle into `derived` → search. A damaged file leaves nothing behind. First page visible
≤ 2 s for a 100-page PDF (ADR-0005 §2).

### 7.8 Export
The main thread builds a serialisable **export plan**: page sizes and backgrounds, stroke records as codec bytes,
items through `ItemKind.exportPart` (images: stored bytes, transform, crop; text: words measured with
`Range.getClientRects()` at zoom 1), options. Blob bytes are transferred to the `export` worker, which uses the same
pure `ink/` outlines and returns PDF bytes (deterministic for the same plan and clock). A sheet then offers *Share*
(fresh user activation) and *Save* (ADR-0005 §3).

### 7.9 Search and recognition
Page changes → debounce 2 s per page → the `search` worker replaces that page's document (fields `typed`, `pdf` and
`hwr`); the main thread persists the serialised index lazily with `store.tx(['search'])`, only in the tab holding the
Web Lock `'nen-index'` (amended 2026-12-08, B10 R4). Recognition (opt-in model) waits for `quiet(2000)` and runs one
line at a time in the `recognition` worker; results go to `derived` (not synced), then to search and to the page's
accessible label. *Convert to text* runs at foreground priority with a preview (ADR-0005 §5–§6).

### 7.10 Audio
> Amended 2026-12-06 (A4 F2): segment commits use origin `audio` (`userEdit: true`).

`AudioService.record()` → `MediaRecorder.start(1000)` → each 1 s chunk appended to `recChunks` → strokes drawn
meanwhile carry `{ recordingId, offsetMs }` from the `RecordingClock` → on stop, chunks are joined, hashed, stored in
`blobs`, the segment is appended to the recording (origin `audio`, not undoable), then the chunks are deleted → the blob uploads
eagerly. Hiding the app finalises the segment; a "Resume recording" banner starts the next one. Orphaned chunks at
start-up become "Recovered recording – <date>" (ADR-0005 §8).

### 7.11 Several tabs
> Amended 2026-12-06 (A4 F5): only a visible tab holds `nen-sync`; a hidden leader pushes once and releases; `committed` messages start the leader's push timer.

Every committed update is posted on `nen-docs`, and other tabs apply it with origin `tab` (never persisted or
uploaded again). After every `ops` commit `DocStore` also posts `{ type: 'committed', docIds, local }` (§6.3); the
leader starts its 4 s push timer for local commits made in sibling tabs. Only the tab holding the `nen-sync` Web Lock
talks to Drive, and only a **visible** tab holds it continuously: when the leader becomes hidden it flushes, makes
one push attempt bounded to 4 s, then releases the lock so a visible tab takes over. A hidden tab acquires the lock
only for its own push-on-hide (ADR-0004 §12). A `versionchange` from a newer tab makes the old tab flush, close and
ask for a reload (ADR-0003 §5).

## 8. Status model
| Signal | Source | Shown as | UI owner |
|---|---|---|---|
| Save status `saved` / `saving` / `error` | `DocStore.status()` | discreet indicator; after 2 s of errors a persistent **Can't save** banner with *Export notebook* (from memory); writing stays possible | U1 (component), B2w (wiring) |
| Quota exhausted after clearing derived data | `storage.full` code | **Storage full** sheet with guidance; user data is never deleted to make room | U1, B2w |
| Sync state `off` / `syncing` / `synced` / `offline` / `reconnect` / `error` | `SyncEngine.status()` | chip + popover (account, last sync, pending, activity, problems with actions, *Sync now*); precedence `error` > `reconnect` > `offline` > `syncing` > `synced`; `reconnect` is a quiet chip, never a modal | B11w |
| Saved vs backed up | DocStore / SyncEngine | two different words, never mixed (ADR-0004 §14) | U1 strings |
| Per-notebook problems | accessors, sync | badge on that notebook's card and row: read-only newer schema ("Update NotEnoughNotes to edit this notebook"), quarantined file, "Update NotEnoughNotes to sync this notebook"; plus one problem row in the sync popover; never a seventh sync state (ADR-0004 §14) | B9 (library), B11w (popover), B1b (editor banner) |
| Missing blob | blob state | placeholder: *Downloading…*, *Available when online*, *Not uploaded yet from <device>* | B6 (images), B7 (PDF) |
| Moved to Trash elsewhere | sync | one-time toast "<title> was moved to Trash on another device" with *Restore* | B11w |
| Recovered content | sync, audio | "Recovered <title>", "Recovered notebook", "Recovered recording – <date>" in the library | B11 (sweep), B9 (library), B8 |
| Another tab upgraded | `LocalStore.onVersionChange` | "NotEnoughNotes was updated in another tab — reload" | U1, B2w |
| Recording interrupted | `AudioService` | non-modal "Resume recording" banner | B8 |

> Amended 2026-12-06 (A4 additional 1): per-notebook problems are badges plus one popover row, never a seventh sync state; announcements are polite only.
> Amended 2026-12-06 (B11 split): the sync chip, popover, problem row and Trash-elsewhere toast are B11w's.

Transitions to `error`, `reconnect` and `offline`, and every undo/redo, are announced through the app's single polite
live region; `syncing` flicker is not.

## 9. Data-safety invariants (index)
Each invariant has tests named after it; Q3 attacks them with fault injection.

| # | Invariant | Source | Owner |
|---|---|---|---|
| D1 | A change is **saved** only after its `ops` transaction completes | ADR-0003 §11.1 | B2 |
| D2 | An op is deleted only in the transaction that writes a `docs` state containing it | §11.2 | B2 |
| D3 | Undecodable or unknown records are preserved byte for byte | §11.3 | B1a (codec), B2 |
| D4 | A doc with a newer schema is never written | §11.4 | B2 |
| D5 | A blob is never deleted while a live doc, trash entry, version or undo stack references it | §11.5 | B2 |
| D6 | Loading = stored state + remaining ops; replay is idempotent and order-independent | §11.6 | B2 |
| D7 | Storage errors never drop data; the error is visible and export works from memory | §11.7 | B2, U1 |
| D8 | Purge is the only deletion of notebook content, only on a valid marker, after saving later or unuploaded changes | §11.8 | B2, B11 |
| S1–S10 | Saving never waits for sync; no Drive rewrite except device file and exports; backed up = confirmed with matching hash; applied = `ops` committed, page token after; files verified before applying; logs and snapshots deleted only when covered; remote changes never delete local data; newer schema never uploaded; referenced blobs end up present on Drive; repeating any step never changes the result | ADR-0004 §17 | B11 |
| E1 | A committed stroke renders exactly like its wet preview (streaming and batch filters agree) | ADR-0002 §7 | B1a, B1b |
| E2 | Visible ink is never silently dropped: hide, blur or lost capture end the stroke like `pointercancel` | ADR-0006 §1–§2 | B1b, B12 |
| E3 | A contact reclassified as palm has everything it did rolled back | ADR-0006 §1 | B12 |
| E4 | During contact only input, wet ink, visible tiles and op writes run | ADR-0002 §3 | B2 (scheduler), B1b |
| D9 | Every transaction whose origin is not `remote`, `tab` or `load` is persisted; unknown origins as `local: true, userEdit: true` | ADR-0003 §11.9 | B2 |
| D10 | Compaction bookkeeping is monotonic: `compactedLocalThrough` and `lastLocalAt` are never cleared or lowered | ADR-0003 §11.10 | B2 |

> Amended 2026-12-06 (A4 F1): D9 persist by default.

> Amended 2026-12-06 (A4 F2): D10 monotonic compaction bookkeeping.

## 10. Where does X go?
| I need to… | Put it in | Rules |
|---|---|---|
| add a tool | a tool factory registered in `ToolRegistry` (`engine/tools` for built-ins, a feature for its own) | one undo step per operation via `history.run` |
| add a content type on pages | an `ItemKind` registered by its feature | new fields need an ADR-0003 schema amendment |
| add a page background | a `BackgroundFactory` registered by its feature | |
| add a command | an action in the registry (§6.6) | visible control + optional shortcut and gesture; title from the catalog |
| add a synced setting | a `prefs` key through `PrefsAccessor` | default lives in code, never written |
| add a device-only setting | `DeviceSettings` / the IDB `prefs` store | never synced |
| show a string | `src/ui/strings/en.ts` | `Intl` for plurals and dates |
| run background work | a `lib/scheduler` lane | never during contact (except `visible`); slices ≤ 8 ms |
| persist rebuildable data | the IDB `derived` store keyed `[kind, id, contentKey]` | may be cleared at any time |
| add an IndexedDB store or field | a storage migration (B2) + ADR-0003 amendment | upgrades never delete user data |
| talk to Google Drive | `sync` only | everything else uses `SyncEngine` |
| use a native capability | an optional `PlatformBridge` member + ADR-0006 amendment | web fallback required |
| run work off the main thread | `workers/<name>.ts` entry + the feature's `worker.ts` | worker TypeScript project, no DOM |
| add a dependency | ADR-0005 table + `THIRD_PARTY_LICENSES.md` | exact version, allowed licence, `check:deps` |
| add an icon | a named `lucide-react` import or `ui/icons/` | 24-unit grid, 2 px stroke |
| style anything | design tokens (`design/tokens.css`) | no raw colours or sizes in components |

## 11. Testing map
| Module | Tests | Tools | Coverage (lines/branches) | Owner |
|---|---|---|---|---|
| `ink` | unit + property (codec round-trip, no NaN, monotone time, bounded outlines, colour contrast floor) + bench | Vitest, fast-check | 85 / 80 | B1a |
| `lib` (scheduler, ids, emitter) | unit + property, fake timers and frames | Vitest | 85 / 80 | B2, B0 |
| `model` | merge convergence in any delivery order, no lost strokes, undo∘redo identity, migrations converge, accessors on garbage | Vitest, fast-check | 85 / 80 | B2 |
| `storage` | crash points, `UnknownError`/`InvalidStateError`/close/quota injection, compaction vs concurrent tab | Vitest, `fake-indexeddb` | 85 / 80 | B2 |
| `sync` | multi-device simulation with random interleavings, duplicates, crashes and network failures | Vitest, `FakeDrive`, fast-check | 85 / 80 | B11 |
| `engine` | gesture state machine and palm rules on both sides of every threshold; renderer draw calls; trace replay; pixels at known points | Vitest, recording context, harness + Playwright `pen`/`fingers` | 75 / 65 | B1b, B3, B3s, B12 |
| `features/*` | static text DOM = ProseMirror `DOMSerializer` (property); export determinism; PDF import limits; recognition pipeline; audio chunk recovery | Vitest, Playwright | 75 / 65 | B4–B8, B10 |
| `ui`, `app`, `platform` | component tests; user flows; axe in light and dark; reduced motion; `@layout` at 320/507/1024/1366; `@desktop` | Vitest (jsdom), Playwright, `FakeBridge` | 60 / 50 | U1, B9, B11w, B13, B14 |
| Gates outside `ci` | latency and frame budgets (Q1), accessibility (Q2), data-loss audit (Q3), security (S1), visual baselines (V1), real iPad (H1) | `npm run bench`, traces, checklists | — | Q1, Q2, Q3, S1, V1, H1 |

E2E test titles start with PRD ids (`[INK-3][HIST-1] …`); every P0 feature in a task has at least one E2E test.

## 12. Build order
```mermaid
flowchart LR
  B0["B0 scaffold and ci"] --> B1a["B1a ink math"]
  B0 --> B2["B2 model, storage, history, scheduler"]
  B0 --> U1["U1 UI kit and app shell"]
  D2["D2 IA and mockups"] --> U1
  B1a --> B1b["B1b engine core"]
  B2 --> B1b
  U1 --> B1b
  B2 --> B2w["B2w storage boot and wiring"]
  U1 --> B2w
  B2w --> B1b
  B2w --> B9
  B2w --> B11
  B2w --> B14
  B2 --> B9["B9 library"]
  U1 --> B9
  B2 --> B11["B11 Drive sync core"]
  U1 --> B11
  U1 --> B14["B14 PWA shell"]
  B1b --> B3["B3 tools, presets, toolbar"]
  B1b --> B3s["B3s lasso and selection"]
  B1b --> B4["B4 pages, templates, thumbnails"]
  B1b --> B5["B5 text"]
  B1b --> B6["B6 images"]
  B1b --> B8["B8 audio"]
  B1b --> B12["B12 palm, gestures, keymap"]
  B4 --> B7["B7 PDF and export"]
  B3s --> B10["B10 search and recognition"]
  B5 --> B10
  B3 --> B13["B13 settings, onboarding, Welcome"]
  B5 --> B13
  B9 --> B13
  B5 --> B7
  B9 --> B7
  B9 --> B10
  B11 --> B11w["B11w sign-in, sync wiring and UI"]
  B9 --> B11w
  B14 --> B11w
  B11w --> B13
  B12 --> B13
```

> Amended 2026-12-06 (A4 F11): edges B5 → B7, B9 → B7, B9 → B10, B11 → B13 and B12 → B13; B13's `SettingsSlot`.
> Amended 2026-12-06 (B2w): wave 1.5 task B2w (after B2 and U1) precedes every wave-2 task.
> Amended 2026-12-06 (B11 split): B11 is the headless sync core (wave 2); B11w (wave 3a, after B11, B9 and B14) adds
> sign-in, wiring and the sync UI; B13 depends on B11w instead of B11.
> Amended 2026-12-07 (wave-3a amendments, S3): B3s (lasso, selection, wave 3a, after B1b) split from B3; the edge
> B3 → B10 becomes B3s → B10 (convert to text acts on a selection).

B7 needs B5 (PDF-2 exports typed text as selectable text) and B9 (PDF-1 imports from the Library); B10 needs B9
(SRCH-1 searches from the Library). B13 needs B11w (SET-2 sync status) and B12 (ONB-1 exercises use 2-/3-finger undo
and scribble-to-erase; SET-1 embeds the Test Pad). B13 renders a `SettingsSlot`, and B10 fills it with the
handwriting-recognition model card when it merges, so B10 and B13 never edit the same file. The new edges change no
wave: every new predecessor (B5, B9, B11w, B12) is in an earlier wave than its successor (B7, B10, B13 in 3b).

| Wave | Tasks (parallel) | Starts when |
|---|---|---|
| 1 | **B1a** ink math (pure `ink/`: samples, One Euro streaming = batch, vendored perfect-freehand with `algorithmVersion`, pens, ShortStraw shapes, geometry, hit-testing, lasso, precise erase, codec v1, OKLCH colour, quantisation) · **B2** model, storage, history, `lib/ids`, `lib/scheduler`, seed mechanism, resilience, `sync`/`blobSync` stores, `applyRemote`, `lastLocalAt`, purge fields · **U1** UI components, app shell (router, layout, width classes, theme, splash, live region), strings catalog, presentational toolbar, `platform/` web bridge and `FakeBridge` | B0 merged (U1 also needs D2 accepted) |
| 1.5 | **B2w** storage boot and composition wiring (`app/services`: boot steps 1, 3, 4, composition steps 1, 2, 7, storage status feeds, *Can't save* handlers, persistence request, blob GC and purge reconcile at boot, flush on hide, `SYNC-1` launch E2E, device-only settings store) | B2 and U1 merged |
| 2 | **B1b** engine core (camera, layout and virtualisation, input router with pen/mouse/wheel and minimal 2-finger pan/pinch, tiles and pool, wet ink and prediction, overlay, rbush, registries, actions, history wiring, traces, harness, editor route, a basic ballpoint tool) · **B9** library · **B11** headless sync core (Drive client, container format, push, pull, snapshots, blobs, purge sweep, leadership, status store, `FakeDrive` and the multi-device simulator; no UI, no live Google) · **B14** PWA shell | their inputs merged |
| 3a | **B3** tools, presets, toolbar binding · **B3s** lasso, selection, selection bar, transforms · **B4** pages, templates, thumbnail service · **B5** text · **B12** palm shield, gestures, keymap, Test Pad, Pencil events · **B11w** sign-in (`AuthProvider`, `completeAuthRedirect`), composition step 6, push-on-hide wiring, sync chip, popover, Settings → Sync, problem feed, SP1 live OAuth spike (needs the user's Google Cloud client) | B1b merged (B11w: B11, B9 and B14 merged) |
| 3b | **B6** images · **B7** PDF import and export · **B8** audio · **B10** search, recognition, convert to text · **B13** settings, onboarding, Welcome content | their inputs merged |
| 4 | Q1, Q2, Q3, S1, V1, then H1 | features complete |

At most about six workers run at once. Every build task has its own worktree, an independent review by the other
model family and a `--no-ff` merge after a green `npm run ci`. B15 (native shell) starts only after Stage A is complete
and with the user's OK.

## 13. Open items
> Amended 2026-12-06 (A4 additional 3): imports as one undo step resolved (ADR-0003 §7 groups); A4's five unverified items added with the task that verifies each.

| Item | Owner | When |
|---|---|---|
| Real-iPad Pointer Events and palm geometry: `PointerEvent.width`/`height` = 2 × `UITouch.majorRadius` across models; the 40 pt contact-size cutoff and 300 ms pen lockout reject resting palms but not large thumbs; WebKit Bug 284852 (rejected palm alongside Apple Pencil); Apple Pencil (USB-C) `pressure === 0`; Pencil Pro `twist`; hover without tilt/azimuth | H1 (Test Pad traces), Q1 | before release |
| Real-iPad cadence, latency and Jetsam: 12–18 ms perceived tip-to-ink lag with `getPredictedEvents()` (240 fps video); Home Screen web app 120 Hz vs 60 Hz cap (R4a Q1) and prediction horizon tuning; Jetsam during a 500-page PDF scroll and recognition inference (≤ 800 ms/line) | Q1, H1 | after B1b |
| iPadOS system gestures and Scribble: indirect Scribble ignoring static `pointer-events: none` text boxes within 40–60 pt while a TipTap box is focused; `beforeinput` `historyUndo`/`historyRedo` from the 3-finger undo HUD inside `contenteditable`; bottom-corner Quick Note/screenshot `pointercancel` timing; Stage Manager window controls (72 × 44 pt) vs `env(safe-area-inset-top)` at 320–375 pt widths | B5, H1 | wave 3a / before release |
| Live Google OAuth and Drive: secretless authorization code + PKCE exchange and refresh with CORS in a Home Screen PWA (ADR-0004 §13.3); top-level `prompt=none` redirect inside standalone mode without opening Safari; Web and iOS clients in one Cloud project sharing `drive.file` access; whether `files.get?alt=media` redirects to `*.googleusercontent.com` (would need a `connect-src` amendment) | B11w SP1, B15 | needs the user's Google Cloud project |
| pdf.js 6.5.438 worker: whether the feature-detection `new Function` probe fails silently, without a `securitypolicyviolation` event, under the HTTP header CSP | B7 | wave 3b |
| Hosting origin and HTTP security headers (workers' CSP) | H1, B14 | needs the user's OK |
| Which content the `thumbs` worker can draw (DOM text boxes cannot be drawn in a worker) | B4 | wave 3a |
| Welcome notebook content (strokes through the codec, text through B5's schema) | B13 | wave 3b |

## Amendment log
- 2026-12-06 · A4 F1 · Executive summary, §5, §6.2, §6.3, §9 · origin registry from `app/compose`; `pageOf(doc, { origins })`; persist by default (D9); text coalescing ≤ 250 ms keeps status `saving`.
- 2026-12-06 · A4 F2 · §5, §6.2, §6.3, §7.3, §7.6, §7.10, §9 · `seed` and `audio` origins; `ops.userEdit`; `lastLocalAt` as `HlcTimestamp`; monotonic three-step compaction (D10).
- 2026-12-06 · A4 F3 · §6.2, §7.4 · item tombstones skipped by accessors; text guard on remote apply.
- 2026-12-06 · A4 F4 · §7.6 · local purge deletes `sync`; idempotent remote-purge sweep with `recoveredFrom`; `forceApply` snapshots on void markers.
- 2026-12-06 · A4 F5 · §5, §6.3, §7.1, §7.11 · visible-tab `nen-sync` leadership; `committed` message on `nen-docs`.
- 2026-12-06 · A4 F6 · §2 · `workers` import only feature `worker.ts`, `ink` and worker-safe `lib`.
- 2026-12-06 · A4 F7 · §6.2, §7.3 · event-driven `NotebookHistory`; cancellable groups with a busy lock; SHP-1 two-step undo.
- 2026-12-06 · A4 F8 · §2 · B1a owns all pure ink math; B12 adds `ink/scribble.ts`.
- 2026-12-06 · A4 F10 · Executive summary, §4, §5, §6.1, §7.1 · `beginContact()` tokens; lane order `visible | compaction | sync | prefetch | thumbnails | indexing`; starvation slice; thumbnail debounce; push-on-hide outside the scheduler.
- 2026-12-06 · A4 F11 · §5, §6.5, §6.7, §12 · `createWorker` factories and thin feature descriptors; lazy editor chunk; `ExportItem`/`ExportEnv`; five DAG edges and `SettingsSlot`.
- 2026-12-06 · A4 F13 · §7.5, §7.6 · new file id after a checksum mismatch; wall-clock 30-day purge.
- 2026-12-06 · A4 F14 · §5, §6.8 · `completeAuthRedirect` purely local; asynchronous verification.
- 2026-12-06 · A4 F16 · §6.3 · "Local blob GC runs in the compaction lane."
- 2026-12-06 · A4 additional 1 · §8 · per-notebook problems as badges plus one popover row, never a seventh sync state.
- 2026-12-06 · A4 additional 3 · §13 · resolved import-undo item removed; A4's five unverified items added with owners.
- 2026-12-06 · B1a review · §6 · shared geometry types (`Point`, `Rect`, `Matrix`, `Unsubscribe`) live in `lib/pure/geometry.ts`.
- 2026-12-06 · coordinator (B2 spec rulings) · §6.2, §6.3, §7.4 · accessors take `ModelContext`; `undo()`/`redo()` return the applied entry; history drops > 24-doc entries; `exportState`, `gateRemoteApply` and optional `createDocStore` deps; the text guard sits in `DocStore` after the commit.
- 2026-12-06 · coordinator (B2w) · §2, §5, §8, §12 · new wave-1.5 task B2w wires boot steps 1, 3, 4 and composition steps 1, 2, 7, owns `app/services/**`, the storage status feeds and the device-only settings store (moved from B13); B9 keeps the library UI.
- 2026-12-06 · coordinator (B11 split) · §2, §5, §8, §11, §12, §13 · B11 is the headless sync core (wave 2); new task B11w (wave 3a, after B11, B9 and B14) owns the `sync/auth/` implementations, boot step 2, composition step 6, push-on-hide wiring, the sync chip, popover, Settings → Sync, the problem feed and SP1; the edge B11 → B13 becomes B11w → B13. PRD `SYNC` rows owned by "B11" are shared by B11 and B11w.
- 2026-12-07 · coordinator (B2w spec rulings) · §5, §7.6 · `compose()` is async and resolves to U1's composition plus `services: AppServices`; `main.tsx` awaits it once per page load outside React and App receives it as a prop (StrictMode-safe); boot gains `store` and `device`; the startup purge sweep and local blob GC run after the first render and the first `scheduler.quiet()`.
- 2026-12-07 · coordinator (B1b spec rulings) · §2, §6.4 · `EngineDeps` gains `model: ModelContext`; B1b creates `engine/input/config.ts` with only its own entries and B12 owns it afterwards.
- 2026-12-07 · coordinator (B14 spec rulings) · §5 · composition creates the one shared idle gate (`createIdleGate`, `app/pwa`) right after step 2 as the `AppServices` member `idle` and binds B14's update controller after step 7; `sync` and `features` take a structural slice of the gate and never import `app`; `TestServices` mirrors the `AppServices` owner blocks.
- 2026-12-07 · coordinator (wave-3a rulings) · §5, §6.4, §6.5, §6.6 · fourth engine registry `StrokeFilterRegistry`
  (`EngineDeps.strokeFilters`, `ToolContext.strokeEnd`): pens run stroke-end filters before committing, so B12's
  scribble-to-erase plugs in without editing B3's tools.
- 2026-12-07 · coordinator (B11w rulings) · §2 · module map gains `app/slots/` (U1 slot registry),
  `app/status/toasts.ts` (U1, the one toast queue) and `app/sync/**` (B11w: sync UI, session, composition helpers,
  e2e hooks), where B11w's UI code lives. §5 and §7.6 unchanged: B11's engine already runs the purge sweep after
  every pull, and `canCollect` is a B2w/B11w seam detail (B2w §2).
- 2026-12-07 · coordinator (wave-3a amendments) · §2, §3, §6.3–§6.7, §11, §12 · `engine/selection/**` and the
  selection work are B3s's (S3; B3s → B10 replaces B3 → B10); synced `textDefaults` and page `bookmarkLabel` (B2
  Amendment 6); `DocStore.onBeforeFlush` (B2 Amendment 7); `EngineDeps.extensions` and `EngineExtensionRegistry`
  (T1); `toolSettings` and `gesture` topics and install stubs (J2, J4, J7, J8, S1); `ToolContext.engine` and
  `emitGesture`; `ItemEnv` and `ItemKind.capture?`, `prepareClone?` (payload, `CreateItemInput`) and `onTap?` with
  `env` (T3, T18, B3s-12); a background stack per kind (N3); `ActionContext.point` in client coordinates (T17, N2);
  TipTap and ProseMirror only in B5's lazy chunk (T12).
- 2026-12-07 · coordinator (wave-3b amendments) · §6.5, §6.8 · B3s's tap routing offers each hit-tested tap to the
  `SelectionApi.registerTapHandler` handlers, newest first, before the kind's `onTap?` (S2, B1b seam 7);
  `AudioService.clockFor(notebookId)`, passed as the editor's `recordingClock`, so only the owning notebook's strokes
  are stamped; members that need a notebook take `notebookId` first (`play(notebookId, recordingId, atMs?)`);
  `setRate(rate: PlaybackRate)`; `RecordingClock` is B1b's shipped type in `engine/types.ts` (B8 A3, A4, A5).
- 2026-12-08 · coordinator (B5 ruling 2) · §6.5 · `ExportEnv` gains `page: PageAccessor`; B7 builds one
  `ExportEnv` per exported page and B5's text `exportPart` returns runs from
  `measureText(item, env.page.textFragment(item.id))`.
- 2026-12-08 · coordinator (B5-fix ruling 2) · §5 step 4 · editor-only registrations (item kinds, tools,
  backgrounds, stroke filters, editor extensions) move from `compose.ts` to `installEditor` in the lazy editor chunk,
  so the Library's initial JS does not carry them; library-side consumers load the editor installs first.
- 2026-12-08 · coordinator (B4-fix rulings 4, 7 and 8) · §6.2 · `NotebookAccessor.setDefaults(patch, origin?)`
  merges, validates and writes `meta.defaults` as one LWW object (outside history). §6.7 · library-side code
  imports a feature's `boot.ts` (ADR-0002 §2) or nothing. §5 step 4 · B4's compose block may sit after step 7 in
  `// region B4` (it needs services built later; blob GC runs after it registers its pins).
- 2026-12-08 · coordinator (B10 rulings R3, R4) · §4, §7.9 · the `search` worker indexes and answers queries; the
  main thread persists its serialised index with `store.tx(['search'])`, only in the tab holding the Web Lock
  `'nen-index'`; page documents carry the fields `typed`, `pdf` and `hwr`. (B7 R10) The two entries above read
  "§6 step 4"; they are corrected to §5 step 4, where the composition steps live.
- 2026-12-10 · coordinator (C2b) · §6.5 · `ItemKind.flatRender?` (with `FlatRenderEnv` and `FlatPainter`) draws
  DOM-layer items in `SelectionApi.renderSelection` (the selection PNG, the Copy PNG and the transform preview);
  `excludeFromTiles` also hides excluded `dom` hosts (`visibility: hidden`) and repaints no tile for them.
