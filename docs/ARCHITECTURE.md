# NotEnoughNotes — Architecture

- **Status:** accepted (task A3; the A4 review may amend)
- **Date:** 2026-12-06 · **Owner:** coordinator
- **Inputs:** ADR-0001 … ADR-0007, `docs/PRD.md`, the D1 design system (`docs/design/`), the D2 information
  architecture and screen specs (`docs/design/ia.md`, `docs/design/screens/`)

**How to use this document.** It is the map: where code lives, how the parts talk, and in which order they are
built. The ADRs are the source of truth for every decision. If this document and an ADR disagree, the ADR wins and
the coordinator fixes this document. The interface contracts in §6 are **binding starting signatures**: the owning
task may rename members, add members and tighten types; a change that affects another module needs a note
(`docs/notes/<ID>.md`) and the coordinator's OK, and the coordinator then updates §6.

## Executive summary
- **One TypeScript web core** (React 19 shell + an imperative Canvas2D ink engine), shipped as an installable,
  offline-first PWA for iPadOS 26/27 (floor: Safari 18.4). An optional Capacitor shell (B15) wraps the same bundle and
  reaches native code only through `PlatformBridge` (ADR-0001, ADR-0006).
- **Content is Yjs.** One doc for the library, one per notebook, one per page with content, one for synced
  preferences. Every change is an update V2 that is appended to an IndexedDB op log within one frame and is
  **saved** when that transaction commits (ADR-0003).
- **Sync is a separate reader of committed data.** It uploads immutable log and snapshot files to the user's own
  Google Drive (`drive.file`) and applies remote files through the same op-log path. A change is **backed up** when
  Drive confirms a file containing it (ADR-0004).
- **Ink first.** Wet ink is drawn inside the pointer handler with a predicted tail; one app-wide scheduler
  (`lib/scheduler`) holds back every background job (compaction, prefetch, thumbnails, sync, indexing) while a pen or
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
another feature only through its `index.ts`. Nothing imports `app` except `main.tsx`; `main.tsx` imports `sync` only
for `completeAuthRedirect()`.

**Folder owners** (the task that creates the folder and owns its contracts; later tasks extend it under the same
rules):

| Folder | Owner | Notes |
|---|---|---|
| `main.tsx` | U1 (boot skeleton) | B9 adds the storage steps, B11 the auth redirect, B14 the service worker (§5) |
| `app/` shell, router, layout, width classes, theme, splash, live region, composition root | U1 | `app/compose.ts` gains one `install` line per feature |
| `app/library/**` | B9 | library, folders, tags, Trash, search entry |
| `app/editor/**` | B1b (screen, engine mount), B3 (toolbar binding, tool options) | |
| `app/settings/**`, `app/onboarding/**`, device settings store | B13 | Test Pad UI with B12 |
| `app/keyboard/**` | B12 | keymap, cheat sheet |
| `ui/**`, `ui/strings/en.ts`, `ui/icons/**` | U1 | every task adds its strings to the catalog |
| `design/**` | B0 | generated `tokens.css`; tokens change only through `docs/design/tokens.json` |
| `ink/**` | B1a | B3 adds pen and eraser math, B12 `ink/scribble.ts` |
| `engine/**` core | B1b | camera, layout, input router, tiles, wet ink, overlay, spatial index, registries, actions, history wiring, traces |
| `engine/tools/**`, `engine/selection/**` | B3 | |
| `engine/palm/**`, `engine/gestures/**`, `engine/input/config.ts` | B12 | B1b ships a minimal 2-finger pan/pinch behind the same interface |
| `model/**`, `storage/**`, `lib/ids`, `lib/scheduler` | B2 | |
| `sync/**` | B11 | plus the sync chip, popover and Settings → Sync |
| `platform/**` | U1 (web bridge, `FakeBridge`) | B14 extends (install, standalone); B15 adds `platform/capacitor/` |
| `features/templates` | B4 | plus the thumbnail service and `workers/thumbs` |
| `features/text` | B5 | |
| `features/images` | B6 | |
| `features/pdf`, `features/export` | B7 | |
| `features/audio` | B8 | `AudioService`, `RecordingClock` |
| `features/search`, `features/recognition` | B10 | |
| `harness/` | B1b | E2E-only |
| `test/`, `e2e/support/` | B0 | extended by every task |

## 3. State
ADR-0002 §4 defines three kinds of state that are never mixed. Two persisted, device-only kinds sit beside them:

| Kind | Lives in | Examples | Rules |
|---|---|---|---|
| **Content** | Yjs docs (`lib`, `nb:<id>`, `pg:<id>`, `prefs`) | notebooks, pages, strokes, items, recordings, presets, gesture map | the only source of truth for notes; written only through `model` accessors, inside `doc.transact(fn, origin)` |
| **Engine state** | the editor engine instance | camera, active tool, selection, wet ink, hover | React reads coarse topics through `useSyncExternalStore` (§6.4); never per pointer event |
| **UI state** | small zustand stores in `app/` | open panels, sheets, toolbar position | never persisted unless listed below |
| **Device-only** | IndexedDB `meta` and `prefs` stores | device id, HLC, last notebook and page, camera per notebook, recents, panel state, 1-finger mode, palm overrides, hover preview, handedness, `penSeen`, edge protection, auth token, sync binding, model downloads, tutorial progress | never synced (ADR-0003 §9, ADR-0004 §5, ADR-0006 §10) |
| **Derived** | IndexedDB `derived` and `search` | thumbnails, PDF text, recognition results, search index | disposable and rebuildable; `relaxed` durability; cleared first on quota errors |

**Synced settings** are the `prefs` doc keys: `presets`, `toolbar`, `gestures`, `pencil`, `palette`, `defaults`.
Accessors return defaults for missing or invalid keys and **never write defaults** ("Reset to defaults" deletes keys).

## 4. Threads and the ink-first scheduler
| Thread | Work |
|---|---|
| Main | input, wet ink, camera, tiles (time-sliced), React chrome, Yjs docs, IndexedDB writes, sync orchestration |
| `pdf.js` worker | PDF parsing and operator lists |
| `search` worker | MiniSearch indexing and queries; owns the `search` store |
| `recognition` worker | TrOCR inference (opt-in) |
| `export` worker | vector PDF export from a serialisable export plan |
| `thumbs` worker | thumbnails with `OffscreenCanvas` where the content allows |

**`lib/scheduler`** (one per app, created by the composition root, §5) runs all non-input main-thread work in
slices that share **8 ms per frame**. Work happens in this order:

1. input handling and wet ink: synchronous, inside the event handlers, never queued;
2. **DocStore op writes**: never queued and never delayed (they are the durability path);
3. lane `visible`: tile renders for what is on screen (including PDF rasters); the only lane that runs during contact;
4. lane `compaction`: DocStore compaction (ADR-0003 §4);
5. lane `prefetch`: margin tiles, neighbouring page docs and blobs;
6. lane `thumbnails`: page thumbnails and library covers;
7. lane `sync`: CPU work of the sync engine (decode, merge, diff); network and hashing are asynchronous;
8. lane `indexing`: search updates and handwriting recognition.

While any pen or finger is down, lanes 4–8 wait until **150 ms after the last contact ends**. Asynchronous jobs gate
themselves with `await scheduler.quiet(ms)`: remote apply waits 150 ms (1 s for updates over 256 KB to a loaded doc,
ADR-0004 §7.8), recognition 2 s (ADR-0005 §6), silent token renewal 60 s without input (ADR-0004 §13). `rAF` drives
slices while the page is visible and `setTimeout` while it is hidden (`requestIdleCallback` is not assumed).

## 5. Boot and composition
**`main.tsx`** (in this order; each step is owned by the task in brackets):
1. Open `LocalStore` (`idb`, database `notenoughnotes`): upgrade and migrate; on `blocked` or `versionchange` show
   "NotEnoughNotes was updated in another tab — reload" [B2 API, wired by B9].
2. `completeAuthRedirect(localStore)`: if the URL fragment carries an OAuth response, check `state`, store the token
   in `meta.auth`, and restore the saved route **before the router starts** [B11].
3. Load the device id and HLC from `meta` (created on first run) [B2].
4. On first run, apply the frozen Welcome seed (origin `system`; idempotent, so it is safe before or after "Restore
   from Google Drive") [B2 mechanism, B13 content].
5. `createPlatformBridge()` (web, or `platform/capacitor` when `window.Capacitor?.isNativePlatform?.()`) [U1, B15].
6. Register the service worker (`virtual:pwa-register`) [B14].
7. Mount `<App boot={{ store, bridge, pwa }} />` [U1].

**Composition root** (`app/compose.ts`, created once per app):
1. `scheduler = createScheduler(...)`;
2. `docStore = createDocStore({ store, scheduler, hlc, clock, broadcast })`, `blobStore = createBlobStore(...)`;
3. `actions = createActionRegistry()` and the three engine registries (tools, backgrounds, item kinds); built-in
   engine tools are registered here too, like any other tool;
4. feature installs: `templates`, `pdf`, `images`, `text`, `export`, `audio`, `search`, `recognition`, each
   `install(deps)` with exactly the services it needs, each returning an uninstall function;
5. the keymap (`app/keyboard`), bound to `actions`;
6. `AuthProvider` + `SyncEngine` (started only when signed in), `AudioService`;
7. open `lib` and `prefs` through `docStore` and build their accessors;
8. start the router.

**Per notebook:** the editor route calls `createEngine(deps)` (§6.4) and `engine.destroy()` when it leaves.
`destroy()` registers nothing new, removes the engine's actions, releases its docs (queued writes still commit) and
frees every canvas. On `visibility → hidden` the app calls `docStore.flush()` and the sync engine makes one push
attempt (ADR-0004 §12).

## 6. Interface contracts
Signatures are TypeScript sketches. Types not spelled out (`Rect`, `Point`, `Unsubscribe = () => void`, …) are
owned by the module that declares the interface.

### 6.1 `lib/scheduler` (owner B2)
```ts
type Lane = 'visible' | 'compaction' | 'prefetch' | 'thumbnails' | 'sync' | 'indexing';
interface Deadline { timeRemaining(): number }          // ms left in this frame's shared 8 ms budget
interface Task {
  lane: Lane;
  label: string;                                        // diagnostics only; never user content
  run(deadline: Deadline): boolean;                     // true = more work left, call again in a later slice
}
interface Scheduler {
  contactStarted(): void;                               // reference-counted; the engine calls it per contact
  contactEnded(): void;
  readonly inContact: boolean;
  enqueue(task: Task, signal?: AbortSignal): Promise<void>;     // resolves when run() returns false
  quiet(minMs?: number, signal?: AbortSignal): Promise<void>;   // default 150: no contact for at least minMs
  subscribe(listener: () => void): Unsubscribe;                 // contact and queue changes (diagnostics HUD)
}
function createScheduler(opts: { clock: Clock; frames: FrameSource; budgetMs?: number }): Scheduler;
```

### 6.2 `model` (owner B2)
```ts
type DocId = 'lib' | 'prefs' | `nb:${string}` | `pg:${string}`;

interface DocProvider {
  open(id: DocId): Promise<Y.Doc>;    // +1 reference; a doc that was never stored opens empty and nothing is
                                      // stored until its first update (a page's meta is written with its first content)
  retain(id: DocId): void;            // +1 reference on a doc that is already open (synchronous)
  release(id: DocId): void;           // −1; at 0 the doc unloads after its queued writes have committed
  isReadOnly(id: DocId): boolean;     // newer schema (ADR-0003 §8): accessors reject writes
}

function libraryOf(doc: Y.Doc): LibraryAccessor;
function notebookOf(doc: Y.Doc): NotebookAccessor;
function pageOf(doc: Y.Doc): PageAccessor;
function prefsOf(doc: Y.Doc): PrefsAccessor;
```
- Accessors validate on read, fall back to defaults, never throw on bad data and never write defaults. Writes take an
  explicit origin and run in one `transact`.
- Observers deliver **change events with ids and origin**, for example
  `PageChange { strokes: { added, updated, removed }; items: { added, updated, removed }; origin: OriginKind }` with
  `OriginKind = 'local' | 'text' | 'system' | 'remote' | 'tab' | 'load'` (`text` = TipTap's `ySyncPluginKey`).
  The engine uses them for dirty-rect invalidation and the spatial index.
- **`NotebookHistory`** (`model/history`, ADR-0003 §7): `createNotebookHistory({ docs, trackedOrigins })`
  (`app` adds `features/text`'s `ySyncPluginKey` to `trackedOrigins`), with `attach(id, doc)` for every doc the
  notebook's engine opens, `run(label, meta, fn)`, `undo()`, `redo()`, `canUndo`, `canRedo`, `subscribe`. It pins
  docs through `docs.retain`/`release` (depth 500, ≤ 24 pinned docs).
- A long, yielding operation that must be one undo step (PDF import in batches of 25 pages) uses a history **group**
  (`history.group(label)` → `{ run(fn), end() }`). While a group is open the notebook is read-only and shows a
  progress chip with *Cancel*, so no other edit interleaves with it (B2 and B7 implement this; A4 checks it).
- `lib/ids` (`newId(): string`, 16 base64url characters), `model/hlc` (`now()`, `observe(remote)`), `lib/clock`
  (`now()`) are injected everywhere, so tests are deterministic.

### 6.3 `storage` (owner B2)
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
  subscribeCommitted(cb: (e: { docIds: DocId[]; local: boolean }) => void): Unsubscribe;  // sync trigger
  applyRemote(docId: DocId, updateV2: Uint8Array,
              mutate: (rec: SyncRecord) => SyncRecord): Promise<void>;  // one txn: ops + sync record, then apply
  lastLocalAt(docId: DocId): Promise<number | null>;        // HLC ms (ADR-0003 §4)
}
interface BlobStore {
  put(data: Blob, mime: string): Promise<string>;          // returns the SHA-256 hex; idempotent
  get(sha256: string): Promise<Blob | null>;
  has(sha256: string): Promise<boolean>;
}
```
- `SyncRecord` and the `blobSync` record types are declared in `storage` (the schema owner); `sync` owns their
  meaning. Sync reads stored state and ops through `LocalStore` for push payloads (ADR-0004 §6.3).
- `DocStore` batches updates from one task up to the next frame into one `readwrite` transaction on `ops`
  (`strict`), posts them on the `nen-docs` `BroadcastChannel`, and compacts in the `compaction` lane.
- Local blob GC runs in the `thumbnails`… no: in the `compaction` lane, under ADR-0003 §6 rules.

### 6.4 `engine` (owner B1b)
```ts
function createEngine(deps: EngineDeps): Engine;
interface EngineDeps {
  notebookId: string;
  container: HTMLElement;
  docs: DocProvider;                              // implemented by storage's DocStore
  tools: ToolRegistry; backgrounds: PageBackgroundRegistry; items: ItemKindRegistry;
  actions: ActionRegistry;                        // the engine registers its actions; removes them on destroy
  bridge: PlatformBridge;
  prefs: PrefsAccessor;                           // synced: presets, gestures, pencil, palette
  device: DeviceSettings;                         // device-only, implemented by app over LocalStore
  scheduler: Scheduler;
  strings: EngineStrings;                         // engine-defined subset of ui/strings
  clock: Clock; ids: IdFactory; hlc: Hlc;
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
type EngineTopic = 'tool' | 'selection' | 'history' | 'page' | 'viewport' | 'status';  // viewport ≤ 10 Hz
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

### 6.5 Registries (types in `engine/registries`, owner B1b)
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
}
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
}
```

### 6.6 Actions (`engine/actions`, owner B1b; keymap B12)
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

### 6.7 Features
```ts
// features/<x>/index.ts — the only file other folders may import
export interface ImagesDeps {                      // each feature declares exactly what it needs
  items: ItemKindRegistry; tools: ToolRegistry; actions: ActionRegistry;
  blobs: BlobStore; requestBlob: (sha256: string, priority: 'visible' | 'soon' | 'background') => Promise<Blob>;
  bridge: PlatformBridge; scheduler: Scheduler; strings: ImagesStrings;
}
export function install(deps: ImagesDeps): () => void;   // returns uninstall
```
There is no shared "feature context" type. Features never import `sync`; anything from sync arrives as a function in
`deps` (for example `requestBlob`).

### 6.8 Sync, platform and audio
- `SyncEngine` and `AuthProvider`: ADR-0004 §15. `completeAuthRedirect(store: LocalStore): Promise<void>` is
  exported from `sync/auth` for `main.tsx` only.
- `PlatformBridge`: ADR-0006 §8 (optional members are absent, never throwing stubs). Tests use `FakeBridge`.
- Audio (owner B8):
  ```ts
  interface RecordingClock { current(): { recordingId: string; offsetMs: number } | null; subscribe(cb: () => void): Unsubscribe }
  interface AudioService {
    readonly clock: RecordingClock;
    state(): AudioState; subscribe(cb: () => void): Unsubscribe;
    record(notebookId: string): Promise<void>; pause(): void; resume(): void; stop(): Promise<void>;
    play(recordingId: string, atMs: number): Promise<void>; seek(atMs: number): void; setRate(r: number): void;
  }
  ```

### 6.9 Strings and locale
- One catalog, `src/ui/strings/en.ts` (U1 creates it from the string table in `docs/design/ia.md`). Every
  user-facing string lives there; no placeholder or lorem text ships.
- The engine receives `EngineStrings`; storage and sync emit **codes** (`storage.full`, `sync.folderTrashed`, …)
  that the UI maps to catalog strings.
- `Intl.PluralRules` for counts, `Intl.DateTimeFormat`/`RelativeTimeFormat` for dates, no sentences built by
  concatenation, logical CSS properties (`margin-inline-start`) so a later locale or RTL is possible.

## 7. Key flows
### 7.1 Stroke commit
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
  R->>R: claim tool, scheduler.contactStarted()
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
  R->>R: scheduler.contactEnded()
  A-->>D: updateV2 event
  D->>I: one readwrite txn on ops, batched up to 16 ms, strict
  I-->>D: complete
  D-->>D: status saved, post on nen-docs
  D-->>S: committed (docIds, local)
  S->>S: push 4 s later (ADR-0004 6.2)
```
Budget: pen lift → durable ≤ 50 ms p95 (ADR-0002 §11).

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
`history.run(label, meta, fn)` records one entry across every doc `fn` touches; each stroke, erase gesture, paste or
transform is exactly one entry. `undo()` calls the involved docs' `Y.UndoManager`s, restores the selection from
`meta`, scrolls the affected page into view and announces the result. Only `local` and `text` origins are undoable;
remote, tab, system and load changes are never undone (ADR-0003 §7). In a focused text box ⌘Z / ⇧⌘Z and
`beforeinput` `historyUndo`/`historyRedo` go to the same history (ADR-0005 §4, ADR-0006 §3).

### 7.4 Remote apply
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
  D->>E: applyUpdateV2 (origin remote, not persisted again)
  E->>E: PageChange - invalidate tiles, update index
  D->>O: post on nen-docs (origin tab)
  S->>I: store the next pageToken after the whole page committed
```

### 7.5 Push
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
After a timeout or crash the engine first asks Drive for the file id: same hash = uploaded; otherwise the same bytes
are sent again with the same id (ADR-0004 §6.4).

### 7.6 Trash, purge and recovery
Local purge (30 days after `deletedAt`, or *Delete now*) sets `purgedAt` + `purgeOf`, deletes local docs and
unreferenced blobs, keeps the tombstone entry, and moves the notebook's Drive files to Drive's trash. A purge seen
from another device:
```mermaid
flowchart TD
  A["Pull applies an entry with purgedAt"] --> B{"deletedAt still equals purgeOf?"}
  B -- "no: void marker" --> C["Clear the marker, untrash its Drive files, upload full snapshots of local docs"]
  B -- yes --> D{"Changed here after deletedAt, or not uploaded yet?"}
  D -- yes --> E["Save the content as a copy with new ids: Recovered title, upload it"]
  E --> F["Delete local docs and unreferenced blobs, keep the tombstone"]
  D -- no --> F
```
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
Page changes → debounce 2 s per page → the `search` worker replaces that page's document (typed text, PDF text,
recognised text) and persists the index lazily. Recognition (opt-in model) waits for `quiet(2000)` and runs one line
at a time in the `recognition` worker; results go to `derived` (not synced), then to search and to the page's
accessible label. *Convert to text* runs at foreground priority with a preview (ADR-0005 §5–§6).

### 7.10 Audio
`AudioService.record()` → `MediaRecorder.start(1000)` → each 1 s chunk appended to `recChunks` → strokes drawn
meanwhile carry `{ recordingId, offsetMs }` from the `RecordingClock` → on stop, chunks are joined, hashed, stored in
`blobs`, the segment is appended to the recording (origin `system`), then the chunks are deleted → the blob uploads
eagerly. Hiding the app finalises the segment; a "Resume recording" banner starts the next one. Orphaned chunks at
start-up become "Recovered recording – <date>" (ADR-0005 §8).

### 7.11 Several tabs
Every committed update is posted on `nen-docs`, and other tabs apply it with origin `tab` (never persisted or
uploaded again). Only the tab holding the `nen-sync` Web Lock talks to Drive. A `versionchange` from a newer tab makes
the old tab flush, close and ask for a reload (ADR-0003 §5).

## 8. Status model
| Signal | Source | Shown as | UI owner |
|---|---|---|---|
| Save status `saved` / `saving` / `error` | `DocStore.status()` | discreet indicator; after 2 s of errors a persistent **Can't save** banner with *Export notebook* (from memory); writing stays possible | U1 (component), B9 (wiring) |
| Quota exhausted after clearing derived data | `storage.full` code | **Storage full** sheet with guidance; user data is never deleted to make room | U1, B9 |
| Sync state `off` / `syncing` / `synced` / `offline` / `reconnect` / `error` | `SyncEngine.status()` | chip + popover (account, last sync, pending, activity, problems with actions, *Sync now*); precedence `error` > `reconnect` > `offline` > `syncing` > `synced`; `reconnect` is a quiet chip, never a modal | B11 |
| Saved vs backed up | DocStore / SyncEngine | two different words, never mixed (ADR-0004 §14) | U1 strings |
| Per-notebook problems | accessors, sync | notebook badges: read-only newer schema ("Update NotEnoughNotes to edit this notebook"), quarantined file, "Update NotEnoughNotes to sync this notebook" | B9 (library), B1b (editor banner) |
| Missing blob | blob state | placeholder: *Downloading…*, *Available when online*, *Not uploaded yet from <device>* | B6 (images), B7 (PDF) |
| Moved to Trash elsewhere | sync | one-time toast "<title> was moved to Trash on another device" with *Restore* | B11 |
| Recovered content | sync, audio | "Recovered <title>", "Recovered notebook", "Recovered recording – <date>" in the library | B11, B8 |
| Another tab upgraded | `LocalStore.onVersionChange` | "NotEnoughNotes was updated in another tab — reload" | U1, B9 |
| Recording interrupted | `AudioService` | non-modal "Resume recording" banner | B8 |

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
| `engine` | gesture state machine and palm rules on both sides of every threshold; renderer draw calls; trace replay; pixels at known points | Vitest, recording context, harness + Playwright `pen`/`fingers` | 75 / 65 | B1b, B3, B12 |
| `features/*` | static text DOM = ProseMirror `DOMSerializer` (property); export determinism; PDF import limits; recognition pipeline; audio chunk recovery | Vitest, Playwright | 75 / 65 | B4–B8, B10 |
| `ui`, `app`, `platform` | component tests; user flows; axe in light and dark; reduced motion; `@layout` at 320/507/1024/1366; `@desktop` | Vitest (jsdom), Playwright, `FakeBridge` | 60 / 50 | U1, B9, B13, B14 |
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
  B2 --> B9["B9 library"]
  U1 --> B9
  B2 --> B11["B11 Drive sync"]
  U1 --> B11
  U1 --> B14["B14 PWA shell"]
  B1b --> B3["B3 tools, selection, toolbar"]
  B1b --> B4["B4 pages, templates, thumbnails"]
  B1b --> B5["B5 text"]
  B1b --> B6["B6 images"]
  B1b --> B8["B8 audio"]
  B1b --> B12["B12 palm, gestures, keymap"]
  B4 --> B7["B7 PDF and export"]
  B3 --> B10["B10 search and recognition"]
  B5 --> B10
  B3 --> B13["B13 settings, onboarding, Welcome"]
  B5 --> B13
  B9 --> B13
```

| Wave | Tasks (parallel) | Starts when |
|---|---|---|
| 1 | **B1a** ink math (pure `ink/`: samples, One Euro streaming = batch, vendored perfect-freehand with `algorithmVersion`, pens, ShortStraw shapes, geometry, hit-testing, lasso, precise erase, codec v1, OKLCH colour, quantisation) · **B2** model, storage, history, `lib/ids`, `lib/scheduler`, seed mechanism, resilience, `sync`/`blobSync` stores, `applyRemote`, `lastLocalAt`, purge fields · **U1** UI components, app shell (router, layout, width classes, theme, splash, live region), strings catalog, presentational toolbar, `platform/` web bridge and `FakeBridge` | B0 merged (U1 also needs D2 accepted) |
| 2 | **B1b** engine core (camera, layout and virtualisation, input router with pen/mouse/wheel and minimal 2-finger pan/pinch, tiles and pool, wet ink and prediction, overlay, rbush, registries, actions, history wiring, traces, harness, editor route, a basic ballpoint tool) · **B9** library (+ storage boot wiring) · **B11** sync (FakeDrive first; SP1 needs the user's Google Cloud client) · **B14** PWA shell | their inputs merged |
| 3a | **B3** tools, selection, presets, toolbar binding · **B4** pages, templates, thumbnail service · **B5** text · **B12** palm shield, gestures, keymap, Test Pad, Pencil events | B1b merged |
| 3b | **B6** images · **B7** PDF import and export · **B8** audio · **B10** search, recognition, convert to text · **B13** settings, onboarding, Welcome content | their inputs merged |
| 4 | Q1, Q2, Q3, S1, V1, then H1 | features complete |

At most about six workers run at once. Every build task has its own worktree, an independent review by the other
model family and a `--no-ff` merge after a green `npm run ci`. B15 (native shell) starts only after Stage A is complete
and with the user's OK.

## 13. Open items
| Item | Owner | When |
|---|---|---|
| Palm thresholds and contact `width` semantics on a real iPad | H1 (Test Pad traces) | before release |
| Home Screen web app 120 Hz behaviour (R4a Q1), prediction horizon tuning | Q1, H1 | after B1b |
| `drive.file` visibility across web and iOS clients; authorization-code upgrade (ADR-0004 §13.3) | B11 SP1, B15 | needs the user's Google Cloud project |
| Hosting origin and HTTP security headers (workers' CSP) | H1, B14 | needs the user's OK |
| Yielding imports as one undo step (history group, read-only notebook meanwhile) | B2, B7; A4 checks | wave 1 / 3b |
| Which content the `thumbs` worker can draw (DOM text boxes cannot be drawn in a worker) | B4 | wave 3a |
| Welcome notebook content (strokes through the codec, text through B5's schema) | B13 | wave 3b |
