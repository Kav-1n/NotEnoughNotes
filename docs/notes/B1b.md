# B1b — engine core and editor route: hand-off note

Branch `Kav1n/b1b-engine` (worktree `b1b-engine`, port 5876). **Superseded:** B1b was finished later on 2026-12-07 (see "Final CI" and "Review fixes (server)" at the end of this
note). The wind-down sections below are historical.

## Wind-down state (2026-12-07)

### Done and tested

All of these are committed. Each commit was checked before it was made, with these commands:
`npx vitest run <the changed test files>` (all passed), `npx tsc --noEmit` (0 errors) and `npx eslint <changed files>`
(clean). The full `src/engine` eslint run was skipped because it takes about 19 minutes on this machine.

| Commit | What it adds (all under `src/engine/`) | Tests |
|---|---|---|
| `2d1ad0c`, `fdbf408`, `bc6bd48` | Merges of B1a, B2 and U1 (needed to build on) | — |
| `a2920dc` | `types.ts` (every engine contract), `actions/` (registry, `ariaKeyShortcuts`), `registries/`, `input/config.ts`, `camera/` (camera model and constants) | `registries`, `config`, `camera` |
| `ad72e62` | `layout/layout.ts`, `spatial/strokeIndex.ts` (rbush), `render/pool.ts`, `render/path2dCache.ts`, `render/highlighterScratch.ts`, `render/tileRenderer.ts`, `render/items.ts` | `layout`, `strokeIndex`, `rbush.types`, `pool`, `path2dCache`, `tileRenderer` |
| `eae262a` | `render/tiles.ts` (tile manager, zoom generations), `render/renderPage.ts`, `layout/docs.ts` (page doc lifecycle), `wet/wetLayer.ts`, `__fixtures__/model.ts`, `input/{router,contacts,gesture,minimalPanPinch}.ts`, the install stubs (`tools/`, `selection/`, `gestures/`), `render/exclusions.ts`, the seam types in `types.ts` | `tiles`, `renderPage`, `docs`, `wetLayer`, `router`, `minimalPanPinch`, `exclusions` |
| `c528417` | `history/engineHistory.ts` (writes in `history.run`, undo/redo announced once) | `engineHistory` |
| `e1c9f0d` | `builtin/ballpoint.ts`, `builtin/plainBackground.ts` | `ballpoint`, `plainBackground` |
| `f0e8378` | `overlay/overlay.ts`, `diagnostics/{diagnostics,probe}.ts`, `traces/trace.ts` (`.nentrace.json` record and replay) | `overlay`, `diagnostics`, `trace` |

`npm run typecheck` at `f0e8378` (run once at wind-down): "All 4 TypeScript projects passed." (ink, worker, app,
node).

### Seams added 2026-12-07 (state)

| # | Seam | State |
|---|---|---|
| 1 | Fill rule: one `Path2D` from `traceOutline`, filled once with `OUTLINE_FILL_RULE`; `'highlighter'` role for tool 4 only | **Done** in `path2dCache.ts`, `wetLayer.ts` and `renderPage.ts`. Tests: `wetLayer.test.ts` and the `renderPage.test.ts` case "seam 2026-12-07 fill rule". Thumbnails will use `renderPageToCanvas`. |
| 2 | SlotMap `editor.dockedPane {engine, notebookId}` above `.viewport` | Not started (EditorScreen work) |
| 3 | SlotMap `editor.puckAccessory {engine, notebookId}` via `<Slot>` into `EditorChrome.puckAccessory` | Not started (EditorScreen work) |
| 4 | `PagesApi.excludeFromTiles`, ref-counted | **Half done.** The type is in `types.ts`; `render/exclusions.ts` (`createTileExclusions`) is done and tested. Not yet wired in the engine core (see next steps). |
| 5 | `recordingClock: undefined, // B8` in EditorScreen's EngineDeps | Not started. `EngineDeps.recordingClock` is typed. |
| 6 | `EngineExtensionContext.selection` | Typed in `types.ts`. Needs the engine core. |
| 7 | `SelectionApi.registerPasteSource` / `registerTapHandler` (+ `PasteTarget`, `PasteSource`, `TapEvent`) | Typed in `types.ts`. The engine's selection stub (no-ops returning a no-op `Unsubscribe`) is part of the engine core. |

None of the seven clashes with what is built.

### Half-done

Nothing is half-written on disk: the worktree was clean at `f0e8378` when the wind-down arrived. The only partial
items are the seams marked above, whose remaining parts all belong to the engine core.

### Not started

1. **Engine core** (`createEngine`): `src/engine/core/{dom,defaults,pageView,engine}.ts`, optional
   `core/snapshots.ts`, the public `src/engine/index.ts`, and `src/engine/core/engine.test.ts`. The design was settled
   (see "Engine core design" below); no code was written.
2. **Harness** (`src/harness/`): mount from the real B2 factories, `__nen.harness.trace` and the probes; both READMEs.
3. **Everything that needs B2w** (not merged yet): `deviceSettingsAdapter.ts`, the `editor.lastView` key in
   `keys.ts`, the AppServices B1b block and TestServices, `compose.ts` step 3 with
   `registerScreen('editor', { load: () => import('@/app/editor'), skipLink })`, all of `src/app/editor/`
   (EditorScreen, mountEngine, toolbarItems, installs with owner blocks, engineStrings, purgeWatch, e2e hooks, CSS
   module), the SlotMap B1b block, and the en.ts B1b string block.
4. **E2E** `e2e/editor-*.spec.ts`, `e2e/support/editor.ts`, and the additions to `pen.ts` and `fingers.ts`.
5. **Docs:** `src/engine/README.md` is stale (it says owners "B1, B3, B12"; it should say B1b, B3, B3s, B12).
6. **Final full CI** never ran. It was to run after the coordinator confirmed that the reviewed B1a, B2 and B2w are
   merged into `Kav1n/feat-notenoughnotes-ipad-app`. No `npm run ci` or `npm run e2e` was run at any point.

### Exact next steps to finish B1b

1. Write the engine core:
   - `core/dom.ts`: `.viewport` (touch-action none, tabindex -1, aria-label `canvasLabel`) > `.world` (transform
     `translate(tx,ty) scale(zoom)` from `camera.translatePx()`, `--nen-zoom` at most once per frame) > per page
     `.page[role=group]` with `.page-ink[role=img]` (tile canvases `tile base|ink`) and a sibling `.text-layer`;
     `.column-footer` last in `.world`; then `canvas.wet` and `.overlay` (canvas, pointer-events none). Hidden
     `data-paper` probes feed `BackgroundEnv.paperVar`.
   - `core/defaults.ts`: in-memory `ToolSettingsApi` (ballpoint default), selection stub (seam 7 no-ops), frame
     adapter around `createFrameSource()` (it passes no timestamp; overlay and diagnostics need ids and cancel).
   - `core/pageView.ts`: per-page `StrokeIndex`, `page.observe` handling (local/text added: upsert then
     `tiles.append` synchronously; remote/tab: upsert, `hlc.observe`, invalidate prev ∪ next bounds, evict path, never
     touch wet; removed: remove, invalidate, evict; items: relayer and DOM item hosts in z-order), `ItemEnv`.
   - `core/engine.ts`: `createEngine(deps, host?)`. Wire camera, layout, `createPageDocs` (call `setWanted` only
     when the set changes: a failed open is retried on every call), tiles with `TileSource.isExcluded` from
     `createTileExclusions` (on change: `tiles.invalidate(pageId, union bounds of the ids, 'both')`), wet, overlay,
     diagnostics, traces, router (gestures install gets a forwarding router proxy, since the router is made after the
     install), the three installs (null keeps defaults), engine history, actions, extensions (in order, each in
     try/catch, destroyed in reverse), edge deferral from `device.edgeProtection` ('none' on destroy), and an
     idempotent StrictMode-safe `destroy()` that releases every doc.
   - Add `readonly none: string` to `EngineStrings` (B1b area) for the `none` action; list it as a deviation.
   - Tests in `core/engine.test.ts` (jsdom, memory docs, fake clock, manual frames, recording context): extension
     order and failures, pageAt/reveal/toClient, camera round-trip (fast-check), undo/redo, read-only never writes,
     null installs, edge protection, `excludeFromTiles` integration, `ctx.selection`, stub no-ops, remote apply, E1
     (wet and committed draw calls equal), item hosts, stroke-end filters, StrictMode double mount, destroy leaves no
     tokens, 0 pool bytes, no listeners and doc refCount 0.
2. Harness and READMEs.
3. After B2w is merged (`git merge --no-ff Kav1n/b2w-storage-wiring`): the `src/app/**` work listed in "Not started"
   item 3, including seams 2, 3 and 5.
4. E2E specs on the five projects (webkit-landscape, webkit-portrait, chromium-landscape, @layout, @desktop).
5. After the reviewed B1a/B2/B2w are merged into the feature branch: merge it with `--no-ff`, run `npm run ci`
   through `ci-slot.ps1 -Port 5876` (if that machine rule still applies), fix, and put the CI tail in this note.
6. Check every item of `docs/task-specs/reviews/B1b-review.md` before sending `worker_done`.

### Engine core design (decided, not yet coded)

- `createEngine(deps, host?)`: the optional second argument (`frames`, `makePath`, `createCanvas`, `measure`, guarded
  `devicePixelRatio`/`matchMedia`/`ResizeObserver`) is a deviation from B1b.md, needed for jsdom tests.
- Layout reads (`getBoundingClientRect`) happen only at mount, on `ResizeObserver` and on window resize, never per move.
- One frame callback: `camera.step` → apply the transform if the revision changed → virtualise → `tiles.update`
  (unsettled). A 120 ms settle timer runs the settled update at the 1/64-rounded zoom and emits `viewport` (10 Hz max).
- Docs wanted for visible ±6 pages; DOM mounted for ±2. Unmount drops tiles, evicts paths and unmounts items.
- Haptics: `ToolContext.haptic(kind, at)` takes client coordinates.
- `oneFingerMode` is not handled by B1b: the router sends every touch to the recogniser (`minimalPanPinch` scrolls
  with two fingers); one-finger draw belongs to B12 through the interceptor.

### Open questions

1. How should owners (B3, B3s, B4, B5, B12) add `getSnapshot` sources for their `EngineSnapshots` blocks without
   editing core? The plan was an owner region in `core/engine.ts` with a provider record per topic. A cleaner
   alternative is for each install result to return optional snapshot providers.
2. Desktop benches only so far; the ADR-0002 §11 budgets (move ≤4 ms p95 for 500-sample replay, wet draw ≤1.5 ms) are
   unverified on an iPad.
3. Renames versus the B1b.md seams are not yet collected; do this when the engine core lands (branch code wins).

## Linux resume checkpoint (2026-12-07)

Merged the reviewed B1a, B2 and U1 P5 integration tip `fcd0fcc` with merge commit `1549d01`.
Orca checked out `Kav-1n/b1b-resume` at the requested `0d5a529` base, so the resume commits are on that local branch.

- `src/engine/core` assembles the camera, virtual page and document windows, tile and wet rendering, actions,
  history, install stubs, extension and filter instances, overlays, snapshots, trace capture and diagnostics.
  `src/engine/index.ts` is the public surface. The engine remains independent of app services.
- Seven seams from the prior wind-down now have these states. 1 was already implemented. 4 is connected to live
  tile invalidation and covered by the engine integration test. 6 and 7 are connected through the extension context
  and empty selection implementation. 2 and 3 have typed SlotMap declarations. Their rendering and the marked line for 5 await the B2w merge.
- The browser harness opens a real B2 notebook in a separate database, preserves the B0 event recorder and B2
  storage hooks, and exposes trace replay, snapshots, diagnostics and pixel probes. The existing harness had no
  `__nen.services` member. B2w's app service hooks stay on the app entry point.
- The engine uses reviewed B2's `PageEntry.pdf` to choose the PDF renderer, while templates use the background
  registry stack. It passes the reviewed `DocProvider` and `NotebookHistory` contracts through unchanged. The
  headless test host adapter and the private `engineRuntime(engine)` helper give the editor and harness access to
  probes and footer mounting without adding members to `Engine`. The engine strings also supply `none` for the
  `none` action.
- The live canvases use the existing B1a outline and fill rule. Canvas and page refs are released
  on teardown. The engine skips failed page opens for the current wanted window and retries when the page leaves
  and re-enters that window.

### Focused verification

| Check | Result |
|---|---|
| `npx vitest run src/engine/core/engine.test.ts` | Nine passed. Includes coordinate properties, exclusion refcounts, remote apply, item hosts, virtualisation, history and interrupted mount. |
| `npx vitest run src/engine/input/router.test.ts` | 29 passed. |
| `npx vitest run src/engine/layout/docs.test.ts` | Seven passed, including teardown with an in-flight page open. |
| `npx vitest run src/engine/render/tiles.test.ts` | Six passed, including a local append while a visible tile is queued to redraw. |
| `npm run typecheck` | All four TypeScript projects passed. |
| `npm run build:e2e` | Passed. |
| `npx playwright test e2e/harness.spec.ts --project=chromium-landscape` | Two passed. |
| `npx playwright test e2e/harness.spec.ts --project=webkit-landscape` | One passed. The Chromium-only trusted CDP test was skipped. |
| Chromium desktop harness probe, 1180×820 | A real mouse stroke drew on the committed ink layer, preserved its id across reload, and replaying its 32-event trace added a second stroke. |
| Chromium desktop 100-page warm mount and 500-move synchronous trace replay | 86.7 ms from navigation to harness ready, 0.20 ms move p95, 0.20 ms wet draw p95, 10.51 MiB tile pool. This was one headless run. Real-iPad latency remains unverified. See the follow-up desktop stress and zoom measurements below. |

### Next after B2w

Merge the reviewed integration tip when the coordinator confirms B2w is in. Add composition step 3,
the B1b AppServices and TestServices members, the device adapter and `editor.lastView`, the editor route,
slots including docked pane and puck accessory, the marked B8 recording clock line, strings, purge and
touchModified wiring, then the editor E2E specs. The current screen outlet passes only `route` and `router`; pass the original composition
bridge through the B1b services seam to preserve the literal editor loader and share the same bridge. Render the
docked pane in a permanent in-flow host before the engine appends `.viewport`, and use the runtime footer as the
React portal target for the column footer slot. Run the final gate through
`scripts/ci-slot.sh -p 5876 -c 'timeout 2700 npm run ci'` after the coordinator's second message.

Two headless Chromium probes retained 3,000 strokes while scrolling at 54 rAF callbacks in one second.
This was one frame below the ADR's 55 fps target. Visible tile generations swapped in 205–206 ms after the wheel
zoom event, including the settle timer, and the sampled pool held 12 MiB. These runs leave real-iPad performance
unverified. A follow-up after a 500 ms wait for the bulk replay to settle measured 61 frames with 16.7 ms frame
p95, 208 ms zoom-to-swap and 12 MiB in the tile pool.

### B1b string keys

The catalog already supplies `editor.zoomIn` and `editor.zoomOut` in U1's block.
B1b adds these keys with provenance comments in its own block.

| Provenance | Keys |
|---|---|
| ADR-0006 §9 | `editor.zoom100` |
| ADR-0006 §5 | `editor.pageNext`, `editor.pagePrev`, `editor.actionNone` |
| PRD §7.3 | `editor.pageLabel`, `editor.pageInkLabel` |
| 02-editor §6 | `editor.canvasLabel`, `editor.controlsLabel` |
| ia.md §5 / §4.2 | `editor.undoAnnounce`, `editor.redoAnnounce` / `editor.opening` |
| Architecture §7.6 | `editor.closedTrashed`, `editor.closedPurged` |
| ADR-0002 §4 | `editor.notFound` |
| components.md §2 | `editor.strokeLabel` |
| tokens.md §2.2 | `color.obsidian`, `color.graphite`, `color.lavender`, `color.indigo`, `color.cobalt`, `color.teal`, `color.forest`, `color.ochre`, `color.sienna`, `color.crimson`, `color.plum`, `color.espresso` |
| tokens.md §2.3 | `color.black`, `color.orange`, `color.skyBlue`, `color.bluishGreen`, `color.yellow`, `color.blue`, `color.vermilion`, `color.reddishPurple` |
| tokens.md §2.4 | `color.highlighterYellow`, `color.highlighterLavender`, `color.mint`, `color.sky`, `color.peach`, `color.rose` |

The two prefixed highlighter names distinguish swatches that share a B1a palette id with a pen.
`npx vitest run src/ui/strings/strings.test.ts` passed all seven tests.

## Final CI (2026-12-07, Linux server)

Merged reviewed B2w (`origin/Kav1n/feat-notenoughnotes-ipad-app`, merge commit on `Kav-1n/b1b-resume`). B2w's guard tests
assumed empty B1b seams; updated them (`services.test.tsx` key list and `Step 3 [B1b]`, `device.test.ts` allows the
filled B1b block and `editor.lastView`, `registries.test.ts` allows `registries/editorRegistries.ts` and
`builtin/plainBackground.ts`). Run with `scripts/ci-slot.sh -p 5876 -c 'timeout 2700 npm run ci'`:

ALL STAGES PASSED, 398.98 s: format, lint, typecheck, tokens, test:coverage (node 648, jsdom 62), build, e2e (8
projects, no failures), check:deps, audit. Real-iPad latency remains unverified.

## Review fixes (server)

Review: `docs/notes/B1b-review.md` (FIX NEEDED: 0 blocker, 3 major, 3 minor, 1 nit).

| # | Fix | Test (fails on the old code) |
|---|---|---|
| 1 | Pen input is refused **before any ink is drawn** when the page document is not open. The router host's `ownerAt` returns `null`, the engine announces `strings.pageUnavailable` once and sets `StatusSnapshot.pageUnavailable`; `EditorScreen` shows a warning banner (`editor.pageUnavailable*` strings). The flag clears when a page opens. `EngineStrings.pageUnavailable` is a new required member (deviation). | `engine.test.ts` "refuses pen input with a notice when the page document did not open…" |
| 2 | `EngineRuntime.refuseWrites()` makes `pages.edit` return `null`; `mountEngine.close(keepView, discard)` calls it, and `EditorScreen` passes `discard` for `closedPurged` and `notFound`, so in-flight ink is dropped, not committed. A trash keeps the ink (it is restorable). | `engine.test.ts` "drops in-flight ink…", `mountEngine.test.ts`, `EditorScreen.test.tsx` (purge vs trash) |
| 3 | New tests: `?page=` equal / different / absent (`mountEngine.test.ts`), StrictMode double mount and unmount close, `syncState` to the chrome, all seven slot fills (`dockedPane`, `puckAccessory`, `pageIndicator`, `overlay`, `columnFooter` with the footer portal target, `documentPill.sync`, `more.statusRow`) and the page-unavailable banner (`EditorScreen.test.tsx`). | same files |
| 4 | E1 test now compares the last wet fill path with the committed fill path (`moveTo` and `quadraticCurveTo` calls). | `engine.test.ts` E1 case |
| 5 | `touch()` returns early for a trashed or purged entry. | `mountEngine.test.ts` |
| 6 | `.viewport` is `role="group"` instead of `region`, so only `<main>` is a landmark with that name. | existing axe E2E |
| 7 | Header of this note now points to the final state. | n/a |

Not done: a two-tab E2E with a stroke in flight (the unit tests cover the close path; the storage outcome of a
purge mid-stroke stays unverified in a real browser).

Full CI after the review fixes: ALL STAGES PASSED, 384.44 s (node 655, jsdom 68 unit tests; e2e on 8 projects).
