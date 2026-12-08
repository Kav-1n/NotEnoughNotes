# B1b-fix — fixes for the B1b cross-family re-review: hand-off note

Branch `Kav-1n/b1b-fix`, a child of `Kav1n/feat-notenoughnotes-ipad-app` at `a565584`. Rulings (binding):
`docs/task-specs/reviews/B1b-fix.md`. Findings: `docs/notes/B1b-rereview.md`. Fixer: Antigravity claude-opus-5-5;
gemini-4-carbon re-checks. Dates: 2026-12-07 (Stage A) and 2026-12-08 (Stages B and B2).

## Stage A — rulings 1–4 (2026-12-07)

### Outcome

All four Stage A rulings are fixed and tested. No seam changed shape beyond what ruling 1 orders. There is one
commit per ruling and one test-only follow-up, and each was checked on its own tree before it was committed:

| Commit | Ruling |
|---|---|
| `30631b4` | 1, the active-tool seam |
| `9d9843c` | 2, the audio offset |
| `eaf5b6b` | 3, `renderSelection` |
| `1cc0980` | 4, the engine entry re-exports |
| `fb5fe0f` | Test only: hermetic install stand-ins in `engine.test.ts` (see Decision 8) |

**Ruling 1, the active-tool seam (blocker 1).**

- 1.1 `src/engine/types.ts` has `ActiveToolApi { activeId(); select(id) }` and
  `EngineToolRegistry = ToolRegistry & ActiveToolApi`. `EngineExtensionContext.tools` is `ActiveToolApi` (same
  shape as before).
- 1.2 In `src/engine/{tools,selection,gestures}/index.ts` only the `tools` member type (`EngineToolRegistry`) and its
  import changed.
- 1.3 `engine.ts` builds one explicit `toolsApi: EngineToolRegistry` (arrow functions that delegate to `deps.tools`,
  plus `activeId` and `select`; no spread of `this`-bound methods). The same object goes to `installTools`,
  `installSelection`, `installGestures` and, through the shared env, to every extension context. The old
  extension-only `tools` literal is gone.
- 1.4 `install()` runs the three installs, the stroke-end filters and the extensions with an `installing` flag set.
  A tool selected then (B3 restores the persisted tool with `env.tools.select(id)`) is recorded at once
  (`activeId()` reports it, `select` returns `true`) and built when they have all run, so it gets the installed
  settings and selection. With no tool selected, the engine selects `DEFAULT_TOOL_ID`. With no factory for it, no
  tool is active: the router gets `null` from `host.tool()`, pen input draws and writes nothing, and nothing throws.
- 1.5 No file in `src/engine/core/**` imports `../builtin/ballpoint` or a tool. `core/defaults.ts` holds
  `DEFAULT_TOOL_ID = 'ballpoint'` and its own frozen `DEFAULT_TOOL_STYLE` (`#191820FF`, 2 pt, stabiliser 0, solid,
  nib `auto`); `ballpoint.test.ts` pins it equal to `BALLPOINT_DEFAULT_STYLE`. `select` resolves factories only
  from `deps.tools`. `tool.select:ballpoint` stays in `registerActions.ts` (B3-15), uses `DEFAULT_TOOL_ID`, and is
  enabled only while the registry holds a factory for it.
- 1.6 The ballpoint registration stays in B1b's `installs.ts` block (unchanged). `src/harness/engine.ts` registers
  it. `engine.test.ts` registers an in-test `fixturePen` under `DEFAULT_TOOL_ID` and no longer imports the
  ballpoint.
- 1.7 Tests, in `engine.test.ts` › "active tool (B1b-fix ruling 1)":
  - a tool an install selects stays active after mount, is built once, after the installs, with the installed
    settings and selection, and draws a stroke; the default factory is never called;
  - with no install selection the default is active (an extension sees `activeId() === null` while it is built);
  - an extension's own `select('other')` is kept;
  - the same `tools` object reaches the three envs and the extension context; with a class-based registry
    (methods that use `this`) every registry method delegates, and `select` through each one switches the tool;
  - with no default factory: no tool is active, the pen action is disabled, pen input draws and writes nothing and
    takes no scheduler token; registering the factory re-announces the actions, enables the pen action, and
    invoking it selects and checks it;
  - a restored tool whose factory throws falls back to the default; `select('broken')` returns `false` and keeps the
    active tool.

**Ruling 2, the audio offset (major 3).**

- 2.1 Dismissed by the coordinator: the `recordingClock: undefined, // B8` marker stays in `mountEngine.ts`
  (untouched).
- 2.2 `ballpoint.ts` samples the recording clock once, in `onPointerDown` (`audioAtPenDown(ctx.recordingClock)`),
  and keeps the value on the contact; `commit()` uses it. Tests in `ballpoint.test.ts`: the pen-down offset is kept
  when the recording stops before lift; a recording that starts mid-stroke does not link the stroke; a fractional
  offset is rounded to whole ms; a reference the codec would refuse is dropped and the stroke is still written.

**Ruling 3, `renderSelection` (major 6).**

- The image is drawn from the page that owns the selection: `selection.get().pageId`, else the open page that
  holds one of the ids, else `current()`.
- The canvas is zeroed only in the `toBlob` callback and on the synchronous error path; `finally` only destroys the
  highlighter scratch.
- Tests in `engine.test.ts` › "renderSelection (B1b-fix ruling 3)", with two pages on screen, the top one current
  and the selected stroke on the lower one: an owned selection draws the lower page's stroke and keeps the canvas
  sized until `toBlob` calls back, then frees it; a selection without a page finds the open page that holds the id,
  and a `null` blob rejects and frees the canvas; a throwing `toBlob` rejects and frees the canvas.

**Ruling 4, nit 14.** `src/engine/index.ts` re-exports `renderPageToCanvas` with `RenderPageEnv` (its options) and
`RenderResult` (its result), `INPUT_CONFIG`, `clampConfig` and `resolveInputConfig`, plus `renderedPageSize` and
`InputConfigName` (see Decisions).

### Files changed

- `src/engine/types.ts`, `src/engine/{tools,selection,gestures}/index.ts` (type of `tools` only)
- `src/engine/core/engine.ts`, `src/engine/core/defaults.ts`, `src/engine/core/registerActions.ts`
- `src/engine/core/engine.test.ts`
- `src/engine/builtin/ballpoint.ts`, `src/engine/builtin/ballpoint.test.ts`
- `src/engine/index.ts`, `src/harness/engine.ts`
- `docs/notes/B1b-fix.md` (this note)

### Checks

Every command ran in the foreground with `. scripts/env.sh` first. Items 1–4 ran on the code tree of `1cc0980`.

1. `timeout 1200 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` (base `a565584`):
   **PASS** (Prettier, ESLint, `tsc` on the 4 projects, `vitest related`: 6 files, 55 tests). The first run
   failed on one ESLint `unbound-method` error in `engine.test.ts`, which I fixed by calling
   `env.renderSelection` through an arrow function. The ruling 1 tree (`30631b4`) also passed it alone
   (49 tests).
2. `timeout 900 npx vitest run src/engine src/app/editor src/harness --maxWorkers=2`: **26 files, 235 tests
   passed** (5.1 s). `src/harness` has no test files.
3. Builds:
   - `timeout 900 npm run typecheck`: **all 4 TypeScript projects passed**.
   - `timeout 900 npm run build`: **OK**, with only the existing warning about the index chunk being over 500 kB.
   - `npm run check:bundle`: **PASS**. Initial JS is 163.5 KB gzip (limit 200), the editor chunk 52.3 KB (limit
     250) and the precache 4.55 MB (limit 12).
   - `timeout 900 npm run build:e2e`: **OK**.
4. `E2E_PORT=5880 E2E_WORKERS=2 timeout 900 npx playwright test e2e/editor-core.spec.ts --project=chromium-landscape --workers=2`:
   **4 passed** (13.2 s): `[INK-1]` short cancel, `[INK-1][INK-2][HIST-1]`, `[GEST-1][PAGE-1]`, and
   `[APP-1][PAGE-1] @layout`.
5. After the test-only commit `fb5fe0f`:
   - `check-changed.sh` again: **PASS** (Prettier, ESLint, `tsc` on the 4 projects, `vitest related`: 6 files, 55
     tests).
   - The vitest command of item 2: **26 files, 235 tests passed** (4.6 s).
   - `timeout 300 npx vitest run src/engine/core/engine.test.ts --maxWorkers=2`: **20 passed**.

   That commit changes no shipped code, so the builds and the e2e run of items 3 and 4 still hold.

There was no full CI in Stage A, by ruling. It runs once, at the end of Stage B, through the server queue.

### Not fixed in Stage A

Nothing from rulings 1–4. Rulings 5–14 are Stage B and wait for the coordinator's follow-up.

### Decisions (and why)

1. **The install seams stay imported.** `engine.ts` still imports `installTools` from `../tools` (and the
   selection and gesture installs). B1b.md item 1 has `createEngine` call each install once, and rulings 1.3 and
   1.4 presuppose those calls; removing them would change the `EngineDeps` seam, which the rulings keep stable. I
   read ruling 1.5 as banning imports of tool implementations: nothing in `core/**` imports the ballpoint or any
   file under `tools/` other than the install entry that B3 replaces. `engine.test.ts` mocks the three install
   modules with stand-ins that install nothing (see 8).
2. **A tool selected during the installs is built after them.** `installTools` returns the settings and
   `installSelection` the selection; a tool built inside `env.tools.select()` would keep the in-memory default
   settings and the empty selection for good, because its context is fixed when it is built. Pointer input cannot
   arrive during the synchronous `install()`, so deferring the build changes nothing a user can see.
3. **A tool that fails to build falls back to the default.** If the selected tool's factory throws, or was
   unregistered by a later install, the engine selects the default instead of leaving the user with no pen.
   `select` catches a throwing factory, logs `[engine] tool failed to start`, returns `false` and keeps the active
   tool. Before, a throwing factory threw out of `mount`.
4. **The actions re-read the registry.** The engine calls `actions.changed()` whenever the tool registry changes,
   because `tool.select:ballpoint` is enabled only while its factory is registered.
5. **The pen-down audio reference is validated.** `audioAtPenDown` rounds the offset to whole ms and drops a
   reference that `isValidAudio` refuses (bad recording id, offset out of range), because the codec would refuse
   it and the stroke would be lost with it. The stroke always wins over its audio link.
6. **The selection's page is authoritative.** When `selection.get().pageId` is set and that page is not open, the
   call rejects (the existing "open page and positive scale" error) rather than drawing another page.
7. **Two extra exports.** `renderedPageSize` gives a caller the canvas size `renderPageToCanvas` needs (and the one
   to check against the canvas size limit); `InputConfigName` is the parameter type of `resolveInputConfig`.
8. **Hermetic install stand-ins in the core test.** `engine.test.ts` mocks `../tools`, `../selection` and
   `../gestures`. `installTools`, `installSelection` and `installGestures` become `vi.fn(() => null)`, which install
   nothing, as B1b's stubs do. A test stands in for B3, B3s or B12 with `mockImplementationOnce` and reads the env
   the engine hands each install.
   - Why: B3, B3s and B12 replace the stubs, but their allowed paths exclude `src/engine/core/**`. With these
     stand-ins the core tests never run their code, and they keep passing when the real installs land.
   - The first version used pass-through spies over the real modules; `fb5fe0f` replaced them.
   - Caveat: the Vitest `node` project runs its jsdom files with `isolate: false`. If another file in that group
     ever evaluates the real `engine.ts` before `engine.test.ts`, the mocks would not reach the engine. The "same
     tools object" test then fails loudly ("installTools did not run") instead of passing vacuously.

### Open issues and follow-ups

- B3's pen core should sample the recording at pen-down the same way (`audioAtPenDown`: once, rounded,
  validated); B3.md records the rule.
- B3 moves `ballpoint.test.ts` with `ballpoint.ts`, including the pin of `DEFAULT_TOOL_STYLE` to
  `BALLPOINT_DEFAULT_STYLE`, and updates the harness import line.
- The doc comments of the three install stubs still say only the built-in ballpoint is available. Ruling 1.2
  allows only the member type to change there; B3, B3s and B12 replace those files.
- The core tests do not depend on the real installs (Decision 8). Only the stand-in test "keeps the tool an install
  restored and builds it once, …" covers B3's restore of the persisted tool. B3's own tests have to cover its real
  restore against this engine.

## Stage B — rulings 5–15 (2026-12-08)

### Outcome

All eleven Stage B rulings are fixed and tested. Ruling 11 asked why `editor-core.spec.ts:7` lost its stroke on
WebKit, and the answer was bad: the redone stroke was never stored, so the "flake" was a lost stroke. The
coordinator turned the fix into ruling 15 (ADR-0003 §11 invariant 11), and it is in. There is one commit per ruling,
in the order the coordinator set (rulings 5–10 and 12–14, then 11, then 15), between two merges of the integration
branch. One small ruling 15 commit followed the second merge, and a third merge came before the merge-gate runs.
B12 branched from `9ba9fa8` at 00:50, before I had sent the "rulings 5–14 head" message, and the coordinator then
withdrew that request (msg_9024a2625b94). Nothing at or below `9ba9fa8` was rewritten afterwards. The merge gate is
CI ticket 60 (stages 1–7) plus direct runs on `638f803`, as the coordinator ruled at 03:08 UTC (Checks 4 and 5).

| Commit | Ruling |
|---|---|
| `e8ed2ad` | Merge of the integration branch at `20f9d57` (the ruling 15 spec) |
| `c596bd2` | 5, pan direction and the pinch gate |
| `10f3f49` | 6, history |
| `ef6fefe` | 7, input routing |
| `8040d47` | 8, `pageUnavailable` |
| `4c9b7e1` | 9, the purge race and its E2E |
| `8350e25` | 10, the first render |
| `93e5813` | 12, destroy frees the renderer and the canvas pool |
| `3d5c13a` | 13, a `?page=` change in the same notebook |
| `9ba9fa8` | 14, the unmocked StrictMode test (B12's base) |
| `92a2aa8` | 11, deterministic pen timestamps, the reload finding, the missing E2E checks |
| `9f7d6a0` | 15, the unload stash |
| `8b07d9d` | Merge of the integration branch at `4da0145`, no conflicts (it brings `d6c083e`, the 20 s Vitest timeouts) |
| `8e3f17e` | 15, the reload E2E runs only on the projects the ruling names; full CI 1 ran on this tree |
| `638f803` | Merge of the integration branch at `1cd6d5e`, no conflicts (docs, and `9d186bd`: node Vitest files run isolated); the direct merge-gate runs ran on this tree |

**Ruling 5, pan direction and zoom drift (blocker 2).**

- 5.1 The sign is fixed at one place: `RouterCamera` in `engine.ts` calls `cameraModel.dragBy(-x, -y)` and
  `cameraModel.release(-x, -y, now())`. Content follows the fingers and the cursor, and momentum keeps going the way
  of the fling. This covers the two-finger pan, the middle-mouse drag and the `view.panHold` path that B12 drives. The
  wheel goes through `scrollBy`, which did not change, so plain wheel scrolling keeps the platform direction.
- 5.2 `minimalPanPinch` zooms only after the pinch slop unlocks (`|d − distance(start)| > pinchSlopPt`) and sets
  `lastDist = d` at that moment, so zoom starts from the unlock distance. Its state gained `zooming` and
  `pinchSteps`: the unlock needs `PINCH_UNLOCK_STEPS = 2` consecutive moves past the slop (Decision 9). A pure
  two-finger pan never changes zoom or `fitWidth`.
- 5.3 Tests:
  - `minimalPanPinch.test.ts`: "never zooms on the interleaved per-finger moves of a pure pan (P1b), whatever the
    finger axis"; "never zooms on any interleaved pure translation (property)"; "unlocks zoom on interleaved
    per-finger pinch moves and zooms from the unlock distance".
  - `engine.test.ts` › "camera direction (B1b-fix ruling 5)": two fingers move the content and a fling keeps going
    the same way without zooming; a middle-button drag moves the content and the wheel keeps the platform direction.
  - E2E `editor-camera.spec.ts`: `[GEST-1] pans the way two fingers move and keeps a fling going, without zooming`
    (webkit-landscape and chromium-landscape) and `[GEST-1][PAGE-1] pans with a middle-button drag and scrolls with
    the wheel @desktop` (chromium-desktop). `e2e/support/fingers.ts` has a new `fingerFling`.

**Ruling 6, history (major 4).**

- 6.1 `historyTarget(entry)` in `engineHistory.ts` normalizes an entry: the page is `meta?.pageId`, else the first
  `pg:<id>` doc among its steps; the selection is `meta?.selection ?? null`. `restore` accepts `meta === undefined`
  (B5's typing entries).
- 6.2 Undo and redo never change zoom or `fitWidth`. `revealForHistory` in `engine.ts` leaves the camera alone while
  any part of the target page is on screen. Otherwise it `scrollTo`s at the current zoom: to the stored camera's
  `topPt` (and `xPt`) when that camera belongs to the page, else to the page top, and to the page's left edge only
  when the page is beside the view. The ADR's highlight of the changed bounds is left for V1, as ruled.
- 6.3 An unlabeled entry announces "Undid typing" / "Redid typing": `'editor.historyTyping': 'typing'` in B1b's
  `en.ts` block (source `docs/design/ia.md` §5), `EngineStrings.historyTyping`, the `engineStrings.ts` line and the
  harness strings line. An empty label is never announced.
- 6.4 `routeHistory(history, engineHistory)` builds the `history` the engine hands out (`engine.history`,
  `ToolContext`, the install envs and the extension contexts). It keeps the `NotebookHistory` type and delegates
  every member, but `undo()` and `redo()` go through `engineHistory`, so every caller gets the selection restore, the
  scroll and the announcement.
- 6.5 Tests: `engineHistory.test.ts` › "history targets, typing and routed undo (B1b-fix ruling 6)" (3) and
  `engine.test.ts` › "history restore (B1b-fix ruling 6)" (2: the handed-out history restores and announces without
  zooming; an unlabeled typing entry finds its page from its doc id and announces "typing").

**Ruling 7, input routing (major 5).**

- 7.1 Window fallback: capture-phase window listeners for `pointermove`, `pointerup` and `pointercancel`, attached
  only while a contact is down (`syncWindowListeners`) and removed on destroy. They act only for ids in `contacts`,
  and skip any event whose `composedPath()` includes the viewport, so each event is handled once (Decision 11).
- 7.2 Every contact that is not a palm takes a scheduler token, `gesture` and `pan` contacts included (the
  `contacts.ts` doc says so now). The token is released on lift, cancel, reclassify and reject; a gesture contact
  that no tool takes releases its token too.
- 7.3 `touchCount()` leaves out palm contacts (T4). `anyTouchDown()`, which counts palms, now gates WebKit's
  `gesturechange` trackpad zoom.
- 7.4 A `'reject'` verdict on move calls `reclassifyAsPalm` (a held contact is rejected and its buffer dropped) and
  returns `null`. A new `pointerdown` also clears a stale `editableIds` entry for its id.
- 7.5 Tests: `router.test.ts` › "router: input routing hardening (B1b-fix ruling 7)" (10), and the existing token
  expectations updated. E2E `editor-camera.spec.ts` `[GEST-1] a finger that lifts over the toolbar ends, and the next
  two-finger pan works` (webkit-landscape and chromium-landscape).

**Ruling 8, `pageUnavailable` (minor 7).**

- 8.1 The router calls `host.ownerAt(x, y, draws)` with `draws` true only for a pen or a primary-button mouse
  contact without space-pan. Only then does a page whose document is not open raise the notice and retry at once
  (`pageDocs.retry(pageId)`); touch gestures never do.
- 8.2 The notice is per page: the engine keeps an `unavailablePages` set, announces and emits `status` only when the
  set was empty, and drops a page from it when the page opens (`onOpened`) or leaves the screen.
- 8.3 `docs.ts` retries a failed open with a bound: `OPEN_ATTEMPTS = 3`, `OPEN_RETRY_MS = 1000` doubling, while the
  page stays wanted. `retry(pageId)` starts a fresh round; a page that becomes current again retries too; destroy
  cancels pending retries. The test fixture gained `fail(id, times?)`.
- 8.4 Tests: `docs.test.ts` (4: bounded backoff retries, success after a retry, `retry()` with a fresh round,
  cancel on destroy; this completes the retry assertion), `engine.test.ts` (2: only drawing contacts get the notice
  until the page opens; it goes when the page leaves the screen and the page retries when current again) and
  `router.test.ts` › "router: page owner intent (B1b-fix ruling 8)" (1).

**Ruling 9, purge race and coverage (minor 8).**

- 9.1 `EditorScreen` chains the `editor.lastView` cleanup after the session stops:
  `stop(...).then(forget, forget).then(finish, finish)`. `mountEngine`'s `save()` returns once `stopped`, and
  `close()` saves before it sets `stopped`.
- 9.2 Tests: `EditorScreen.test.tsx` (the saved view goes, and the screen leaves, only after the session has closed)
  and `mountEngine.test.ts` (a keeping close saves the view once, and nothing saves once stopped).
- 9.3 E2E `editor-lifecycle.spec.ts` `[SYNC-1] discards a stroke still down when another tab permanently deletes
  the notebook` (chromium-landscape only).

**Ruling 10, the first render (minor 9).** `EditorScreen` passes `slotProps` only when `status?.mounted === true`
and re-renders on the engine's `toolSettings` topic. The installs still run after `docs.open`. Hiding stub tool
buttons until mount stays B3's. Tests: `EditorScreen.test.tsx` (2: slot fills mount only once the engine reports
mounted; they re-render on `toolSettings` until unmount).

**Ruling 12, destroy (minor 11).** `engine.destroy()` calls `renderer.destroy()` (the highlighter scratch canvas)
and the new `pool.destroy()`, which releases every entry, empties the free list and drops the evict listeners.
Tests: `engine.test.ts` (1) and `pool.test.ts` (1).

**Ruling 13, `?page=` in the same notebook (nit 12).** The mount effect no longer depends on `pageId`. A
`routedPage` ref keeps the latest routed page; a change within the same notebook waits until the engine is ready,
then calls `scrollToPage(pageId, { smooth: true })`, so the engine and its undo stack stay. Tests:
`EditorScreen.test.tsx` (1) and E2E `editor-lifecycle.spec.ts` `[PAGE-1][HIST-1] a ?page= link inside the open
notebook scrolls there and keeps undo` (chromium-landscape). `e2e/support/editor.ts` has a new `openNotebook()`
that returns `{ notebookId, pageIds }` (`OpenedNotebook`); `openEditor()` keeps its signature and calls it.

**Ruling 14, the unmocked StrictMode test (nit 13).** `EditorScreen.integration.test.tsx` mounts the real
`mountEngine`, engine and chrome over `createTestServices` under StrictMode (2 tests): one viewport and one Ballpoint
registration, Pen enabled once mounted, a clean unmount with no console errors; and with the store read-only, the
read-only banner with Pen and Undo rendered as disabled buttons.

**Ruling 11, the short-cancel flake, the reload finding and the missing E2E checks (minor 10).**

- 11.1 Short cancel: `drawPenStroke` (`e2e/support/pen.ts`) now stamps deterministic event times. The pen-down gets
  the start time; each later point comes `delayMs` after the previous one (`SYNTHETIC_SAMPLE_GAP_MS = 1` when it has
  none); coalesced samples are spread evenly in between and predicted samples share their event's time. Test
  `editor-ink.spec.ts` `[INK-1] a short cancelled Pencil contact rolls back even when its pen-down stalls the page`
  blocks the main thread for 150 ms at pen-down (webkit-landscape and chromium-landscape). See Decision 17.
- 11.2 The reload finding (`editor-core.spec.ts:7`, B9's CI logs `b9-library-20261207-213716.log` line 1546 and
  `b9-library-20261207-215702.log` line 1652): **the redone stroke was not stored. It was not a slow boot.**
  - Probes on webkit-portrait (an IndexedDB read after the reload, as probe P9 did, plus a lifecycle log): when the
    reload lands before DocStore's frame-batched commit, which Redo and the reload in one task allow, the `pagehide`
    flush opens the `ops` transaction and issues the `add`, the page unloads 0 to 8 ms after the `add`, and the
    transaction never completes. That happened in all 9 logged runs where the `pagehide` flush had to write the op
    (the "1 to 15 ms" in my report, which the ruling repeats, was loose). After the reload `ops` holds no stroke,
    and the count stays 0 (probe 1 watched it for 20 s). In the 6 runs where the stroke's transaction completed
    before the unload, the stroke was stored and shown 1.1 to 2.1 s after the reload, well inside the test's 5 s,
    so the boot was not slow.
  - `tx.commit()` right after the `add` lost the op in 3 of 3 runs. A synchronous `localStorage` write in
    `pagehide` survived in 3 of 3.
  - New in ruling 15's E2E: with animation frames blocked, Chromium loses the op the same way (3 of 3
    chromium-landscape runs with the stash off, below).
  - I reported this to the coordinator as a blocker, and ruling 15 fixes it. `editor-core.spec.ts` is unchanged and
    still strict.
- 11.3 The missing B1b.md checks, each on the projects ruling 11 names:

  | Check | Test | Projects |
  |---|---|---|
  | `[GEST-1]`, `@desktop` middle drag and wheel | ruling 5's two tests | landscape touch; chromium-desktop |
  | Browser zoom prevented in the editor, left alone in the library | `[GEST-1] cancels browser zoom input on the canvas and leaves it alone in the library`: on the canvas `touchmove`, `gesturechange` and ctrl-`wheel` are cancelled and the canvas zooms; in the library none is cancelled; the viewport meta never disables zoom | webkit-landscape, chromium-landscape |
  | The same, with a trusted pinch | `[GEST-1] a trusted two-finger pinch zooms the canvas, never the browser page`: CDP `Input.synthesizePinchGesture`; the canvas zooms by more than 1.5×, every `touchmove` is cancelled, `visualViewport.scale` stays 1 | chromium-landscape |
  | `@layout` at 200% text | `[APP-1][PAGE-1] the editor fits at 200% text at 744, 1024 and 1180 px @layout` | webkit-1024 (it sets its own three viewports) |
  | Two-tab stroke sync | `[INK-1][SYNC-1] a stroke drawn in one tab shows in the other tab’s open editor, and back` | chromium-landscape |
  | Trace record and replay on `/harness.html` | `[INK-1] a trace recorded on the harness replays into the same stroke` | chromium-landscape |

- 11.4 The zoom check reads the viewport meta after `openEditor`: reading it first caused a double navigation that
  failed on WebKit with "Cannot load sw.js".

**Ruling 15, the unload stash (data loss, blocker).** Inside the named exception: `src/storage/docStore.ts`,
`src/app/services/createAppServices.ts`, their unit tests and the new `e2e/editor-reload.spec.ts`.

- 15.1 Stash. `docStore.stashUncommitted()` synchronously copies the ops not yet committed (the in-flight batch,
  then the pending queue) to `localStorage` under `nen.unloadStash.v1.<16 hex digits per page load>`. The value is
  `{ v: 1, ops: [{ docId, u (base64 update V2), local, userEdit, at }] }`. `createAppServices` calls it on
  `pagehide` and on hidden, right after `void docStore.flush()`, whose synchronous part runs the `onBeforeFlush`
  callbacks and drains the text buffers.
- 15.2 Cap and errors. Ops go in queue order, and the stash stops before the update bytes pass
  `UNLOAD_STASH_MAX_BYTES = 1_000_000`. Nothing is written when nothing is pending. Every `localStorage` error is
  caught; `readUnloadStashStorage(win)` returns `null` (stash off) when `localStorage` is missing, lacks one of
  `getItem`, `setItem`, `removeItem` and `key`, or throws when accessed.
- 15.3 Saved status. The stash never changes the save status; a change counts as saved only when its `ops`
  transaction commits (invariant 1).
- 15.4 Clear. The page keeps `stashedMaxSeq` in memory, and `clearCommittedStash()` runs after each committed batch:
  once `committedUpToSeq` reaches it, the page's key goes. A later stash replaces the key.
- 15.5 Recover. At creation DocStore scans every key with the prefix, synchronously, before any doc can open.
  `decodeUnloadStash` takes a value whole or not at all (JSON, `v`, every field, base64, `Y.decodeUpdateV2`). Each
  op's `at` goes through `hlc.observe` at once. `commitRecoveredStash` adds all ops in one `strict`
  `['ops', 'meta']` transaction with `raiseMetaHlcInTx` to their highest `at`, then calls `hlc.observe`, removes each
  key only if its value is unchanged (compare and remove), posts `update` (per doc) and `committed` to sibling tabs,
  and emits `committed`.
- 15.6 Waiting for recovery. `open()` waits for the recovery commit for at most `UNLOAD_STASH_RECOVERY_WAIT_MS =
  2_000` on the injected clock; after that it applies the recovered ops from memory (load origin) and goes on
  (Decision 18). `exportState` includes them. Compaction, the purge-sweep check, the boot compaction scan and
  `lastLocalAt` wait for the real commit. The new `docStore.recovered(): Promise<boolean>` settles `true` once the
  ops are in `ops` (or there was nothing), and `false` after a failed transaction. `createAppServices` awaits it after
  `scheduler.quiet` and runs `reconcilePurges` and `runBlobGc` only after `true`.
- 15.7 Failures. A value that does not decode stays in place, untouched (invariant 3). If the recovery transaction
  fails, the keys stay, the error is reported as `storage.writeFailed` (not for a closed store, or for a
  `QuotaExceededError`, which `LocalStore` reports as `storage.full`: the same exceptions as the normal commit
  path), boot goes on, and the next start retries.
- 15.8 Purge. A recovered op is a local, un-uploaded op like any other, so a purge-marked doc follows invariant 8: the
  purge saves a copy first (unit test k below).
- 15.9 Tests:
  - `docStore.test.ts` › "D11: the unload stash keeps uncommitted ops across a page unload (ADR-0003 §11 invariant
    11)", 11 tests: (a) stashes the in-flight batch then the queue, and the next boot commits them in one strict
    ops+meta transaction that raises the HLC (flags and `at` kept); (b) queue order up to the byte cap, and the key
    clears once they commit; (c) never throws or changes the save status when `localStorage` is full; (d) off without
    `localStorage`, and a storage that throws on read or write still boots; (e) compare and remove; (f) the key stays
    until `committedUpToSeq` reaches the highest stashed seq; (g) `open()` waits for the recovery; (h) after the
    bounded wait, `open()` and `exportState` apply the ops from memory until the recovery commits; (i) undecodable
    values and other keys stay untouched; (j) a failed recovery keeps the keys, reports, boots, and the next start
    recovers them; (k) a recovered edit to a purge-marked notebook makes the purge save a copy first.
  - `invariants.test.ts` › "B1b-fix ruling 15: the unload stash through createAppServices (ADR-0003 §11 invariant
    11)", 3 tests: hidden and `pagehide` stash after `flush()`, the stash never counts as saved, its key goes once the
    ops commit, and recovering a landed key again changes nothing; boot recovers an earlier page load's stash, and
    when the recovery stalls boot goes on after the bounded wait while purge and blob GC wait for its commit; a failed
    recovery keeps the key and shows the stroke from memory, skips purge and blob GC for the session, and the next
    start recovers the key.
  - E2E `e2e/editor-reload.spec.ts` `[HIST-1][INK-1] a redo made right before a reload survives it through the unload
    stash`: the deterministic repro (draw, Undo, wait for saved, then block animation frames, click Redo and reload in
    one task). The stroke shows after the reload, the key goes once the recovered op commits, and a second reload
    shows the stroke from IndexedDB. It runs on webkit-portrait and chromium-landscape, as ruled, and skips on the
    other projects (`8e3f17e`; before that commit it also ran on webkit-landscape).

### Files changed

- Engine: `src/engine/core/engine.ts` and `engine.test.ts` (5, 6, 8, 12); `src/engine/input/minimalPanPinch.ts` and
  its test (5); `src/engine/history/engineHistory.ts` and its test (6); `src/engine/types.ts` (6);
  `src/engine/input/router.ts`, `router.test.ts` and `contacts.ts` (7, 8); `src/engine/layout/docs.ts`,
  `docs.test.ts` and `src/engine/__fixtures__/model.ts` (8); `src/engine/render/pool.ts` and its test (12)
- Editor route: `src/app/editor/EditorScreen.tsx` and `EditorScreen.test.tsx` (9, 10, 13),
  `EditorScreen.integration.test.tsx` (14, new), `mountEngine.ts` and its test (9), `engineStrings.ts` (6)
- `src/harness/engine.ts` and `src/ui/strings/en.ts`, B1b's block (6)
- Ruling 15 exception: `src/storage/docStore.ts`, `src/storage/docStore.test.ts`,
  `src/app/services/createAppServices.ts`, `src/app/services/invariants.test.ts`
- E2E: `e2e/editor-camera.spec.ts` (5, 7, 11), `e2e/editor-ink.spec.ts` (11), `e2e/editor-layout.spec.ts` (11),
  `e2e/editor-lifecycle.spec.ts` (9, 13), `e2e/editor-reload.spec.ts` (15, new); `e2e/support/pen.ts` (11),
  `fingers.ts` (`fingerFling`) and `editor.ts` (`openNotebook`)
- `docs/notes/B1b-fix.md` (this section)

`git diff --stat 1cd6d5e 638f803` (the branch against the integration head it last merged), before this note: 35
files, +4452 −168, the same files as against `4da0145` before the third merge. Not touched:
`e2e/editor-core.spec.ts`, the app router, the EditorChrome props, the dock and Focus, `src/storage/index.ts`,
`src/storage/purge.ts`, `src/app/services/types.ts`, `src/test/**`, and every spec, ADR and coordinator-owned doc.

### Checks

Every command ran with `. scripts/env.sh` first, under `timeout`, with Vitest at most 2 workers and Playwright
`--workers=2`, one spec file per run, WebKit under `nice -n 10`.

1. Changed-file checks (`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`):
   - **PASS** on the `9ba9fa8` tree for rulings 5–14 together (base `e8ed2ad`): Prettier, ESLint, `tsc` on the 4
     projects, `vitest related` 26 files, 244 tests.
   - **PASS** on the `92a2aa8` tree (ruling 11) and on the `9f7d6a0` tree (ruling 15, base `92a2aa8`: 12 files, 105
     tests).
   - **PASS** after the merge `8b07d9d` (base: the merge base `4da0145`, all 35 changed files): 33 test files, 338
     tests (63.6 s).
   - **PASS** on `8e3f17e` (base `8b07d9d`, the one changed spec): Prettier, ESLint and `tsc`; no unit test relates
     to an E2E spec, so Vitest was skipped (`-V`).
   - **PASS** on `638f803` (`ci-slot.sh`'s pre-flight, base `1cd6d5e`, all 35 changed files): Prettier and ESLint.
   - Earlier runs failed only on Prettier or ESLint (`no-unnecessary-type-assertion`,
     `no-unnecessary-type-conversion`, `no-confusing-void-expression`, `no-dynamic-delete`, the `yjs` import
     boundary in an app test) and, for ruling 15, three `tsc` errors in tests; their tests passed. Each was fixed
     before the next passing run. Several rulings' own trees passed too, but I cannot show that every commit from
     `c596bd2` to `3d5c13a` passes alone: the per-ruling proof is the cumulative run on `9ba9fa8`.
2. Unit, final counts (the full CI's `test:coverage` stage, ticket 60 on `8e3f17e`): 88 files and 892 tests (node
   752, jsdom 140), coverage thresholds met (all files: 89.51 % statements, 80.15 % branches, 86.24 % functions,
   91.11 % lines). The test files this branch changed: `docStore.test.ts` 26 (D11's 11 among them),
   `invariants.test.ts` 10 (ruling 15's 3), `router.test.ts` 40, `engine.test.ts` 27, `minimalPanPinch.test.ts` 9,
   `engineHistory.test.ts` 7, `docs.test.ts` 11, `pool.test.ts` 7, `mountEngine.test.ts` 6, `EditorScreen.test.tsx`
   10 and `EditorScreen.integration.test.tsx` 2. On `638f803` the node project alone passed again with 752 (Check 5b).
3. Targeted E2E (`E2E_PORT=5880`, one spec file per run, on a fresh `npm run build:e2e`):

   | Ruling | Run | Result |
   |---|---|---|
   | 5 | camera, the pan test and the `@desktop` test | chromium-landscape and chromium-desktop 2 passed; webkit-landscape 1 passed |
   | 7 | camera, `[GEST-1]` tests | chromium-landscape 2 passed; webkit-landscape 2 passed |
   | 9 | lifecycle, chromium-landscape | 3 passed |
   | 13 | lifecycle, chromium-landscape | 4 passed |
   | 11 | camera; ink; layout; `editor-core.spec.ts` | 7 passed, 1 skipped; 4 passed, 2 skipped; 1 passed; 8 of 8 on webkit-landscape and chromium-landscape |
   | 15 | reload ×3 on webkit-portrait and chromium-landscape; `editor-core.spec.ts:7` ×5 on webkit-portrait | 6 passed (43.4 s); 5 passed (48.0 s) |

4. Full CI through the queue:
   `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5880 -r "$PWD" -c 'timeout 3600 npm run ci'`.
   - Ticket 60 on `8e3f17e` (queued 02:06, ran 02:40–02:59 UTC, 1127.8 s): stages 1–6 **PASS**
     (format 23.1 s, lint 100.0 s, typecheck 41.2 s, tokens 1.0 s, `test:coverage` 202.8 s, build 4.3 s); stage 7
     (E2E) **FAIL**: 280 passed, 27 skipped, 1 failed (12.5 min), so stages 8 and 9 did not run. The failure is
     `e2e/b2w-boot.spec.ts:451` on webkit-portrait: with the init script that makes
     `indexedDB.open('notenoughnotes')` throw a `VersionError`, the page booted to the library and the "NotEnoughNotes
     was updated in another tab" heading never showed. B1b-fix touches neither that test nor `indexedDB.open`, and
     the same assertion failed on webkit-landscape in the b9b-smart-views CI at 01:45
     (`b9b-smart-views-20261208-014524.log` line 1670), a branch with none of the Stage B commits. In ticket 60 the
     new reload E2E passed on webkit-portrait (11.3 s) and chromium-landscape (5.0 s) and was skipped on
     webkit-landscape, and `editor-core.spec.ts:7` passed on all three projects. The trace and error context are in
     `/home/kav1nraavii/.gemini/antigravity-cli/brain/3ee2a865-ed14-470a-8f14-209fe1033fbb/scratch/ci1-b2w-flake/`.
   - Ticket 69 on `638f803`, queued at 03:02 after the third merge because ticket 60 had failed: cancelled at 03:07
     while still waiting in line, on the coordinator's ruling (TERM to its waiting `heavy.sh`; `ci-slot.sh -s` then
     showed it gone). It never ran.
5. **Merge gate: ticket 60 stages 1-7 plus direct runs on 638f803 (coordinator ruling 03:08 UTC).** The ruling counts
   the `b2w-boot.spec.ts:451` failure as a known load flake (it passed on webkit-landscape and chromium-landscape in
   the same run), and the third merge adds only docs and the 6-line `vitest.config.ts` change. Direct runs in the
   worktree on `638f803`, each after `. scripts/env.sh`, one at a time except d, which ran during b:

   | Step | Command | Result |
   |---|---|---|
   | a | `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` (base `1cd6d5e`, 35 changed files) | **PASS** in 69 s (03:08–03:09): Prettier, ESLint, `tsc` on the 4 projects, `vitest related` 33 files and 338 tests (48.8 s) |
   | b | `npx vitest run --project node` | **PASS** in 76 s (03:09–03:10): 71 files, 752 tests (75.3 s) |
   | c | `E2E_PORT=5880 nice -n 10 npx playwright test e2e/b2w-boot.spec.ts --project=webkit-portrait --workers=1`, on ticket 60's `build:e2e` output (02:47) | **PASS** in 30 s (03:10–03:11), first try: 7 of 7 passed (29.4 s), `:451` in 6.1 s |
   | d | `npm run check:deps && npm run audit` (CI stages 8 and 9) | **PASS** in 4 s (03:09): `check:deps` verified 597 packages (105 runtime) and the singletons; the production gate `npm audit --audit-level=high --omit=dev` found 0 vulnerabilities; the informational full audit lists 4 moderate dev-only advisories (`glob` and `minimatch` under `workbox-build` and `vite-plugin-pwa`), and this branch changes no dependency |

### Negative controls

Each control copied the source file to a backup, mutated it in place, ran the named tests, and copied the backup
back. The ruling 12, 13 and 15 scripts restore from an exit `trap`, and the ruling 8 and 15 scripts check the
restore with `cmp`. The scripts are in my scratch folder; the logs were in `/tmp/b1bfix-*.log`.

| Ruling | Mutation | Result |
|---|---|---|
| 5 | the old camera sign | both "camera direction" tests fail |
| 6 | the old restore logic | "hands out a history whose undo and redo restore and announce, never changing zoom" fails |
| 7 | in one run: no window listeners, `touchCount()` counts palms, move rejects ignored | 7 of 39 router tests fail |
| 8 | each alone: notice for any contact; any open page counts; no retry when current; no clear off screen | each fails one `engine.test.ts` test |
| 9 | no `stopped` guard in `save()`; `lastView` removed while `stop` runs | each fails its unit test |
| 9 | E2E with `if (discard) runtime.refuseWrites();` removed from `mountEngine.ts` | fails at the last assertion (line 224 at `4c9b7e1`, 237 now): one page op (id 6) was written after the purge, where `[]` was expected |
| 10 | no `mounted` gate; no `toolSettings` subscription | each fails its test |
| 11 | the old `pen.ts` under the 150 ms stall | fails on both projects: Expected 0, Received 1 |
| 12 | no `renderer.destroy()`; the pool keeps its free list; the pool keeps its evict listeners | each fails its test |
| 13 | remount on `?page=`; scroll before ready | the unit test fails each time; the E2E with the remount fails ("Undo … Received: disabled") |
| 14 | no uninstall; no session close; Pen never disabled; `aria-disabled` only | each fails both tests |

Ruling 15, unit (`docStore.test.ts` D11; letters as in 15.9):

| Mutation | Fails | Mutation | Fails |
|---|---|---|---|
| M1 no clear after commit | b, f | M7 no Yjs decode check | i |
| M2 remove without compare | e | M8 no byte cap | b |
| M3 `open()` does not wait | g | M9 in-flight batch not stashed | a, f |
| M4 no meta HLC raise | a | M10 compaction does not wait | h |
| M5 no `hlc.observe` | a | M11 `lastLocalAt` does not wait | h |
| M6 `open()` ignores the pending stash | h, j | M12 nothing stashed | a, b, f, k |

Ruling 15, services (`invariants.test.ts`, tests 1–3 as in 15.9): S1 no stash on hide fails 1; S2 stash before
`flush()` fails 1; S3 `storage: null` fails 1, 2 and 3; S4 purge and GC do not wait fails 2 and 3; S5 purge and GC
after a failed recovery fails 3.

**Ruling 15, E2E without the fix** (`unloadStash: { storage: null }` in `createAppServices.ts`, then a fresh
`build:e2e`; log `/tmp/b1bfix-neg15-e2e.log`):

| Build | Run | Result |
|---|---|---|
| Stash off | `editor-reload.spec.ts` ×3 on webkit-portrait and chromium-landscape | **6 of 6 failed** (3 per project) at the stroke-count poll after the reload (line 80 at `9f7d6a0`, 85 now): "Expected: 1, Received: 0" after 15 s |
| Stash off | `editor-core.spec.ts:7` ×5 on webkit-portrait | 1 failed, 4 passed (34.3 s): the B9 failure, count 0 for 5 s after the reload (line 27) |
| Fix on | `editor-reload.spec.ts` ×3, same projects | 6 passed (43.4 s) |
| Fix on | `editor-core.spec.ts:7` ×5 on webkit-portrait | 5 passed (48.0 s) |

Limits of these controls:
- Ruling 6: removing only the on-screen early return changes nothing a test can see, because scrolling to the
  current `y` is a no-op by construction; the rule is covered by the stored-camera and off-screen cases.
- Ruling 7: the token changes (7.2) were not mutated; only the existing and new token expectations cover them.
- Ruling 15: D11 (c) and (d), the never-throw tests, had no mutation run.

### Not fixed in Stage B

Nothing from rulings 5–15. Out of scope by ruling: the brief highlight of the changed bounds on undo (V1, ruling
6.2); hiding stub tool buttons until mount (B3, ruling 10); `unsavedAfterClose` and the deferred remote updates
(ruling 15).

### Decisions (and why)

9. **The pinch unlock needs two consecutive moves past the slop (5.2).** DOM events move one finger at a time. In a
   pure pan, the first finger's move changes the finger distance by one pan step before the other finger catches
   up, which can cross `pinchSlopPt` for a single event. A real pinch stays past the slop on every move, so two
   consecutive moves tell them apart, and zoom starts from the distance at the unlock. Limit: if one finger moved
   twice in a row (A, A, B, B) by more than the slop, a pan could still unlock. The tests cover the interleaved
   order; I did not see the other order in the WebKit or Chromium runs.
10. **"On screen" means any part of the page (6.2).** A page that is partly visible needs no jump, and moving the
    camera then would be the jump the ruling forbids. Off screen, the stored camera is used only when it belongs to
    the target page; otherwise the page top is a predictable place to land.
11. **Capture-phase window listeners, skipped for viewport events (7.1).** The viewport listeners still handle every
    event that reaches the viewport; the window listeners see the rest. `composedPath()` gives the dedupe without
    per-event bookkeeping. `anyTouchDown()` keeps counting palms because a `gesturechange` while any touch, a palm
    included, is on the glass comes from those touches, not from a trackpad, so it must not zoom. That part is
    reasoning: no test fires `gesturechange` while only a palm is down.
12. **`ownerAt` takes `draws` (8.1).** The router knows the contact's kind before it asks for the owner; the engine
    does not. Only the router can tell a contact that would draw or claim from a touch gesture, so it passes the
    intent. Since Stage B2 (ruling 17) the router also passes it when a recognizer hands a touch to the tool.
13. **The lastView cleanup runs after the stop settles (9.1).** `close()` saves the view; running the cleanup
    concurrently let that save re-create the entry after the purge removed it.
14. **Slot fills wait for `mounted` (10).** Before mount the engine holds the pre-install stub state; gating
    `slotProps` on `mounted` means slot fills never see it, which is the ruling's own reason. The `toolSettings`
    subscription then keeps them current.
15. **`pool.destroy()` (12).** The pool owns the free list and the evict listeners, so it empties them itself; the
    engine only calls it.
16. **Wait for ready, then scroll (13).** A `?page=` change can land while the engine is still mounting; the
    `routedPage` ref makes the scroll use the latest page once it is ready.
17. **Stamped event times instead of warming the canvas (11.1).** The short-cancel rule reads contact time from event
    timestamps. Under load the browser stamped the synthetic events late, so a short contact looked long. Warming
    the canvas would only shrink that window; stamped times close it, and the 150 ms stall test proves it.
18. **Ruling 15 details.**
    - **The wait in `open()` is bounded (2 s).** `LocalStore` retries a full disk forever, so an unbounded wait could
      hang boot. After the bound the user sees the recovered ops from memory; everything that could delete data
      (compaction, the purge sweep, blob GC) and `lastLocalAt` wait for the real commit.
    - **`recovered()` returns a boolean** so the app can skip purge and blob GC for the whole session after a failed
      recovery; they run at the next start, after the retried recovery.
    - **`hlc.observe` at scan time.** New edits in this session then stamp after every stashed op, even before the
      recovery commits.
    - **The stash stops at the cap instead of skipping.** A later op without an earlier one would only wait in Yjs's
      pending set, so the stored prefix stays usable.
    - **Stash after `flush()`.** The synchronous part of `flush()` queues the text-buffer and `onBeforeFlush` ops;
      stashing first would miss them (control S2).
    - **No `seq` in the stored value.** Op ids and seqs belong to one page load; a recovered op gets a new id. The
      page keeps `stashedMaxSeq` in memory only.
    - **Duplicates are accepted.** If the `pagehide` transaction did land, or a booting tab recovers the key of
      another live tab (it cannot tell them apart, and the ruling recovers every key), the op is stored twice under
      new ids. Replay is idempotent (invariant 6), so the content is the same; the cost is at most a re-upload or a
      spurious purge copy (invariant 8), never a loss.
    - **Reporting.** A failed recovery reports `storage.writeFailed`, except for a closed store, or a
      `QuotaExceededError`, which `LocalStore` reports as `storage.full` (the same exceptions as the normal commit
      path).
    - **App tests seed with `buildSeedBundle` from `@/model`,** because `nen/import-boundaries` bans `yjs` in app code
      and its tests.

### Open issues and follow-ups

- Ruling 15 out of scope: `unsavedAfterClose` (the closed-store path) and the deferred remote updates are not
  stashed.
- B6: sync must await `docStore.recovered()` (and treat `false` as "not yet") before it uploads or purges, as
  `createAppServices` does for purge and blob GC.
- B2: export `UNLOAD_STASH_PREFIX`, `UNLOAD_STASH_MAX_BYTES`, `UNLOAD_STASH_RECOVERY_WAIT_MS`,
  `UnloadStashStorage` and `UnloadStashOptions` from `src/storage/index.ts` (outside my paths): `createAppServices`
  derives the storage type from `CreateDocStoreOptions`, and the E2E repeats the prefix string.
- Optional: skip a recovered op whose changes are already stored (a state-vector diff against the stored doc), so a
  landed `pagehide` transaction is not uploaded twice.
- The probes also show IndexedDB `prefs` transactions opened at `pagehide` that never complete, like the `ops` one.
  If they are the `editor.lastView` save (unverified), WebKit can drop the saved scroll position on a reload.
- DocStore emits nothing when its store closes or gets `versionchange` (it only flushes). The engine reads
  `isReadOnly` live, so input is refused at once, but its `status.readOnly` (banner, disabled Pen and Undo) may wait
  for the next status event (unverified). The r14 test closes the store before mount.
- B3: hide stub tool buttons until mount (ruling 10; recorded in B3.md).
- V1: the brief highlight of the changed bounds on undo and redo (ruling 6.2).
- The pinch unlock's A, A, B, B order (Decision 9) and the ruling 7 token changes have no dedicated control.
- `e2e/b2w-boot.spec.ts:451` (B2w's boot failure screens) is flaky on WebKit: its VersionError half sometimes boots
  to the library, so the `addInitScript` override of `indexedDB.open` was not in effect for that load (cause
  unverified). It failed in the b9b-smart-views CI at 01:45 (webkit-landscape) and in my CI ticket 60
  (webkit-portrait). The file is outside my paths.

## Stage B2 — rulings 16–17 (2026-12-08)

### Outcome

Both findings of the Stage B re-check are fixed: SB-1 (major) by ruling 16 and SB-2 (minor) by ruling 17. Commits
after `1165322` (the merge of integration `76321a5`):

| Commit | What |
|---|---|
| `3f781b1` | `fix(storage)`: ruling 16, local purge watermarks, the stash-recovery filter and pruning |
| `c73e88b` | `fix(engine)`: ruling 17, `claimTool` asks for the page owner with `draws` |
| `0348c39` | merge of integration `b67ecaa` (B9b, B9-fix3 and docs); no conflicts |

This note is the next commit. Nothing at or below `9ba9fa8` was rewritten; Stage B2 only adds commits.

**Ruling 16 (SB-1, stale stash ops after a local purge).**
- **Watermarks.** `recordPurgedDocsInTx` (new, `purge.ts`) writes `meta['purge.purgedDocs']` in both purge
  transactions of `purgeLocalInternal` (the existing `strict` `['docs', 'ops', 'sync', 'meta']` transaction), just
  before `deleteOpsAndDocsInTx`:
  - notebook purge: every doc the purge deletes (the `nb:` doc and its owned docs), as
    `{ at: <the notebook entry's purgedAt>, notebookId }`;
  - page purge: the `pg:` doc, as `{ at: <the page entry's purgedAt>, notebookId, pageId }`.

  It merges with the stored record and keeps the newer `at`. Because it is the purge's own transaction, a failed
  purge writes nothing. Both purge paths go through `purgeLocalInternal` (the user's purge and the sweep's), so
  both record watermarks.
- **Type and key.** `PurgedDocWatermark` and `PurgedDocsMetaMap` are in `src/storage/types.ts`, and
  `'purge.purgedDocs'` is in `KnownMetaValueMap` (types only). The key `PURGED_DOCS_META_KEY` and the validating
  reader `parsePurgedDocs` are in `docStore.ts`, which `purge.ts` already imports.
- **Filter.** `commitRecoveredStash` reads the record inside its existing `strict` `['ops', 'meta']` transaction
  (in the callback, so a retried transaction reads it again). `keepUnpurgedStashOps` keeps an op only when its doc
  has no watermark or `compareHlc(op.at, w.at) > 0`.
  - A `pg:` doc without its own watermark takes the `nb:` watermark of the notebook its stashed updates name. The
    code applies that doc's stashed updates to a temporary `Y.Doc` and reads `getMap('meta').get('notebookId')`,
    as `ensureOrphanPagesByNb` does.
  - It decodes only when the record has an `nb:` entry, and at most once per doc.
  - With an empty record the filter returns every op, so ruling 15's path is unchanged.
- **Consistency.** Only kept ops are stored, raise `meta.hlc` (`raiseMetaHlcInTx` gets the kept maximum), are
  observed by the tab clock after the commit, and are broadcast and emitted.
  - `pendingStashOps` is cleared after the commit, as before, so a dropped op leaves it too.
  - Every recovered key is still compared and removed, so a dropped op is gone for good.
  - An op stamped after the purge keeps ruling 15's invariant-8 path. The pre-sweep invariant-8 "Recovered" test
    passes unchanged.
- **Pruning.** `prunePurgedDocWatermarks` (new) runs in `reconcilePurges` right after `createSweepIndex()`, before
  the sweep's own purges. An entry goes when:
  - `model.clock.now() - at.ms` is more than 30 days (`PURGED_DOCS_RETENTION_MS`);
  - for a notebook purge, the notebook's library entry exists and is no longer purge-valid;
  - for a page purge, the page entry exists in a readable notebook doc and is no longer purge-valid.

  The removal is one `strict` `['meta']` transaction. It removes an entry only while it is unchanged and deletes the
  key when the record is empty. Errors are swallowed and the record stays for the next sweep. The sweep still runs
  only after the boot recovery succeeds (`createAppServices` awaits `docStore.recovered()`, unchanged from ruling
  15).
- **Marker checks.** Both purge branches now also require `isHlc(purgedAt)`. `isPurgeValid` already implies it
  (`src/model/trash.ts`), so behaviour is unchanged; the check narrows the type of the watermark's `at`.

**Ruling 17 (SB-2, `claimTool` on an unopened page).** In `router.ts` `case 'claimTool'`, the router now calls
`host.ownerAt(c.startX, c.startY, true)` before `host.tool()`.
- On `null`, the touch is refused the same way as one with no tool: route `'ignored'`, its token released, and no
  tool call. The engine's `ownerAt` announces `pageUnavailable` (once while any page is unavailable) and retries the
  page.
- Otherwise `c.pageId` becomes the owner's page before `endPointer`.
- One addition beyond the ruling's text: if the contact holds a down-time pointer (`c.last`) of another page, it is
  dropped, so `endPointer` builds the first pointer on the owner's page. With the same page nothing changes
  (Decision 24).
- The `RouterHost.ownerAt` doc comment now lists this touch among the contacts that pass `draws`.
- No production recognizer emits `claimTool` yet (`minimalPanPinch` does not), so this path first runs in B12.

### Files changed

- Ruling 16:
  - `src/storage/types.ts` (types only, +19 −1);
  - `src/storage/docStore.ts` (+125 −9);
  - `src/storage/purge.ts` (+141 −3);
  - `src/storage/docStore.test.ts` (+360, additions only: helpers and the D11b tests);
  - `src/storage/purgeWatermarks.test.ts` (new, 567 lines).
- Ruling 17: `src/engine/input/router.ts` (+12 −4) and `src/engine/input/router.test.ts` (+81, additions only).
- `docs/notes/B1b-fix.md`:
  - this section, and the dates in the header;
  - in Stage B, the "B12: pass `draws` to `host.ownerAt`" follow-up is gone (ruling 17 does it), and Decision 12
    says so.

All of these are in the Stage B paths or ruling 16's named exceptions. Not touched: `src/storage/index.ts`,
`src/storage/deleteHelpers.ts`, `src/app/services/**`, `src/test/**`, `e2e/**`, the app router, EditorChrome, the
dock and Focus, and every spec, ADR and coordinator-owned doc.

### Tests

- **`docStore.test.ts`, new describe "D11b: the stash recovery drops ops of a locally purged doc" (7 tests).**
  - Setup: one tab saves notebook `nb-x` ("Private Diary") with page `p-x`, stashes more edits with
    `stashUncommitted()` and dies. One second later another tab trashes the notebook (or the page), marks it purged
    and runs `purgeLocal`. Every stashed op is therefore stamped before `purgedAt`, and the setup asserts it.
  - The probe tests then boot again and run the recovery, the boot `reconcilePurges` and the boot compaction.
  1. `P_STALE_PURGE_PG` (a page-only stash after a notebook purge):
     - no `nb:` or `pg:` row in `docs` or `ops`;
     - the sweep purged and recovered nothing;
     - the only notebook title is the purged "Private Diary" (no "Recovered" notebook);
     - the stash key is gone.
  2. `P_STALE_PURGE_NB`: the same, with a notebook op and a page op stashed.
  3. After a page purge, the page op is dropped and the stashed notebook op (a new page `p-y`) is committed.
  4. A page created in the stash of a purged notebook (`pg:p-new`, no watermark of its own) takes the notebook's
     watermark and is dropped.
  5. A stashed op stamped exactly at `purgedAt` is dropped. One stamped one counter later is committed, broadcast
     (`update`, then `committed`) and emitted.
  6. A dropped op is gone for good:
     - nothing is stored, broadcast or emitted;
     - `meta.hlc` keeps the purge's value;
     - the doc states are empty;
     - the next start finds nothing.
  7. Two tabs start together and stall in the recovery transaction. Both drop the page op and both commit the
     notebook op, which is stored twice (replay is idempotent, invariant 6).
- **`purgeWatermarks.test.ts` (new, 9 tests).**
  - "a local purge records its docs in its own transaction" (5 tests):
    - a notebook purge records its `nb:` doc and every page at the notebook marker's `purgedAt`;
    - a page purge records its page doc, with the `pageId`;
    - a failed notebook purge and a failed page purge (the failure injected inside that transaction) leave no
      watermark and delete nothing;
    - a doc that already has a newer watermark keeps it.
  - "reconcilePurges prunes the record" (4 tests):
    - by age: an entry exactly 30 days old stays, at 30 days + 1 ms it goes, and the key is deleted when the record
      is empty;
    - by void marker: a restored notebook and a restored page lose their entries, and a valid page purge keeps its
      entry;
    - an entry whose marker cannot be read (no library entry, or a notebook doc that was itself purged) stays until
      it is more than 30 days old;
    - a prune removes an entry only while it is unchanged, and a failed prune transaction keeps the record.
- **`router.test.ts`, new describe "a touch handed to the tool asks for its page with intent" (3 tests).** The
  recognizer emits `claimTool` on each down.
  1. Over an unopened page:
     - `ownerAt` is asked `(120, 340, false)` at the down and `(120, 340, true)` at the claim;
     - `pageUnavailable` is raised once;
     - the tool gets no down, move or up;
     - every token is released.
  2. Over an open page (`ownerAt` answers only the ask with intent, as when the page opened after the down): the
     tool's down, move and up carry `pageId: 'p-open'`. The old code gave `''`.
  3. A down-time pointer of another page (`p1`) is dropped, so the tool starts on the owner's page (`p2`).
- **Unchanged and passing.**
  - The pre-sweep invariant-8 test "a recovered edit to a purge-marked notebook counts as un-uploaded, so the purge
    saves a copy first" (`docStore.test.ts`, now near line 1965) and the rest of D11.
  - `P_LIVE_TABS` could not be re-run as written, because its probe file is not in the repo (the re-check deleted
    it, unverified). With no watermarks the filter returns every op, so ruling 15's live-tab path is unchanged.
    D11b test 7 covers two live tabs with watermarks.

### Checks

Every command ran after `. scripts/env.sh`, under `timeout`, with Vitest at most 2 workers.

1. Unit runs:
   - `npx vitest run --maxWorkers=2 src/storage/docStore.test.ts src/storage/purgeWatermarks.test.ts
     src/storage/gcPurgeAndTorture.test.ts src/app/services/invariants.test.ts`: **65 passed** (docStore 33,
     purgeWatermarks 9, gcPurgeAndTorture 13, invariants 10).
   - `npx vitest run --maxWorkers=2 src/engine/input/router.test.ts`: **43 passed** (40 before, 3 new).
2. Changed-file checks (`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -V`; Vitest ran
   separately, as above):
   - on the ruling 16 tree: the first run failed on Prettier only (`purgeWatermarks.test.ts`); after
     `prettier --write`, **PASS** (Prettier, ESLint, `tsc` on the 4 projects);
   - on the ruling 17 tree: the first run failed on Prettier only (`router.test.ts`); after a small test helper,
     **PASS**;
   - after the merge `0348c39` (base `b67ecaa`, 40 changed files): **PASS**;
   - `ci-slot.sh`'s pre-flight on `0348c39`: **PASS** (Prettier and ESLint).

   Each tree's tests passed before its commit. These runs are the per-ruling proof; I did not check each commit on
   its own.
3. Full CI through the queue:
   `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5880 -r "$PWD" -c 'timeout 3600 npm run ci'`.
   - Ticket 78 on `0348c39` (queued at 04:51, ran 04:53–05:12 UTC in slot 1, 1160.2 s): **all 9 stages PASS**.
     - format 8.4 s, lint 44.4 s, typecheck 13.0 s, tokens 0.5 s, build 4.3 s, check:deps 2.5 s, audit 2.3 s;
     - `test:coverage` 175.2 s: 94 files and 935 tests passed (node 780, jsdom 155); coverage 89.61 % statements,
       80.53 % branches, 86.02 % functions, 91.17 % lines;
     - E2E 909.4 s: 303 passed, 27 skipped, 0 failed (15.1 min). Playwright runs with `retries: 0`, so every test
       passed on its first try.
   - `e2e/b2w-boot.spec.ts:451` passed on webkit-landscape, webkit-portrait and chromium-landscape: the known flake
     did not recur.
   - `e2e/editor-core.spec.ts:7` (unchanged and strict) passed on the same three projects.
     `e2e/editor-reload.spec.ts:36` passed on webkit-portrait (4.5 s) and chromium-landscape (5.5 s) and was
     skipped on webkit-landscape, as ruling 15 placed it (the other five projects do not list it).
   - The audit stage passed and listed 4 moderate advisories (`glob` and `minimatch`, through `workbox-build` and
     `vite-plugin-pwa`). Stage B2 changes neither `package.json` nor `package-lock.json`.
   - Log: `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/b1b-fix-20261208-045116.log`.

### Negative controls

Each control copied the source file to a backup, mutated it, ran the named tests and restored it. `cmp` confirmed
the restore. The scripts and logs are in my scratch folder: `r16-negatives.sh` and `.log`, `r17-negatives.sh` and
`.log`.

**Ruling 16** (the D11b tests and `purgeWatermarks.test.ts`):

| Mutation | Result |
|---|---|
| N1 the recovery keeps every op (no filter) | **7 of 7 D11b tests fail, both probes included** |
| N2 a page created in the stash inherits no watermark | 1 fails (D11b 4) |
| N3 an op stamped at the purge is kept (`>= 0`) | 1 fails (D11b 5) |
| N4 dropped ops are still broadcast and emitted | 2 fail (D11b 5 and 6) |
| N5 the purge writes no watermark | 15 of the 16 D11b and watermark tests fail, both probes included |
| N6 a purge overwrites a newer watermark | 1 fails (keeps the newer `at`) |
| N7 the sweep never prunes | 4 of 4 prune tests fail |
| N8 prune at exactly 30 days (`>=`) | 2 fail (by age; unreadable marker) |
| N9 prune ignores void markers | 1 fails (void marker) |
| N10 prune removes a changed entry (no compare) | 1 fails (only while unchanged) |

**Ruling 17** (`router.test.ts`, 43 tests):

| Mutation | Result |
|---|---|
| R1 the pre-ruling `claimTool` | 3 of 3 new tests fail |
| R2 no reset of a down-time pointer of another page | 1 fails (test 3) |
| R3 `ownerAt` asked without `draws` | 3 of 3 fail |
| R4 `c.pageId` not set from the owner | 2 fail (tests 2 and 3) |

Limit: no test can catch a dropped op raising the clock. The purge transaction already raised `meta.hlc` to at least
`purgedAt`, which is at or after every dropped op (Decision 22), so there is no control for it.

### Decisions (and why)

19. **A partial record, read in `docStore.ts`.**
    - The ruling types the record `Record<DocId, …>`. `DocId` includes `lib`, which is never purged, so the type is
      `Readonly<Partial<Record<DocId, PurgedDocWatermark>>>`.
    - The key and the reader are in `docStore.ts`: `types.ts` is limited to types, and `index.ts` and
      `deleteHelpers.ts` are outside my paths.
    - The reader drops malformed entries instead of failing the recovery. A record that cannot be read filters
      nothing, which is ruling 15's behaviour.
20. **The filter reads the record inside the recovery transaction.**
    - A retried transaction reads it again.
    - IndexedDB never runs two readwrite transactions that both include `meta` at the same time, so a purge
      transaction lands either before the recovery reads the record or after the recovery commits.
    - In the second case the purge finds the recovered ops through its existing newest-op check (`DocInUseError`),
      and the invariant-8 path applies.
21. **Inheritance is literal.**
    - A `pg:` doc without its own watermark takes the watermark of the notebook its stashed updates name.
    - When the updates name no notebook, or do not decode, the op is kept and takes the ruling 15 path.
    - A page that was stored before the purge always has its own watermark, because the notebook purge records
      every doc it deletes.
22. **The scan-time `hlc.observe` stays.**
    - Ruling 15 observes every stashed stamp at scan time, so new edits stamp after them even before the recovery
      commits.
    - Observing an op that the filter later drops does not move the clock past where `meta.hlc` already puts it. The
      purge transaction raised `meta.hlc` to at least `purgedAt`, that is at or after the op's stamp, and the app's
      clock starts at or above `meta.hlc` (`loadDevice`).
    - So a dropped op raises neither `meta.hlc` (D11b test 6) nor, in effect, the tab clock. The second half is
      reasoning, not a test.
23. **Pruning rules.**
    - "Void" means "no longer purge-valid". A restore changes `deletedAt`, which voids the marker, and a void marker
      may later be cleared; `!isPurgeValid` covers both.
    - An entry whose marker cannot be read (no library entry, or no readable notebook doc) stays until it is more
      than 30 days old. A missing marker does not show a restore.
    - The prune runs before the sweep's own purges and removes an entry only while it is unchanged. So it never
      drops a watermark that this sweep, or a purge in another tab, wrote meanwhile.
    - Why 30 days does not reopen SB-1: every boot recovers every stash key before its sweep, and a session whose
      recovery failed runs no sweep. A pruned watermark can therefore only miss a key written later, by a tab that
      kept a pre-purge op uncommitted for 30 days.
24. **Ruling 17 drops a down-time pointer of another page.**
    - `onDown` builds `c.last` on the down-time page when it asks an interceptor (one touch, an owner, and an
      interceptor that claims nothing).
    - `endPointer` prefers `c.last`, so without the reset the tool's first pointer would name the old page while its
      moves name the owner's page.
    - Dropping it makes the first pointer use the owner's page at the contact's last client point. With the same
      page, `c.last` stays, as before.

### Open issues and follow-ups

- Seen while testing, existing behaviour and out of scope: a kept post-purge op of a page whose `nb:` doc is gone is
  stored as a `pg:` doc that no notebook lists. Ruling 15's invariant-8 path applies only while the doc's stored
  state exists. The recovered content is kept, not lost, but no notebook shows it (D11b test 5 shows the stored op).
- `P_LIVE_TABS` was not re-run (see Tests).
- The Stage B follow-ups stand, except the B12 `draws` item, which ruling 17 does.
