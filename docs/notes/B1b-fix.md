# B1b-fix — fixes for the B1b cross-family re-review: hand-off note

Branch `Kav-1n/b1b-fix`, a child of `Kav1n/feat-notenoughnotes-ipad-app` at `a565584`. Rulings (binding):
`docs/task-specs/reviews/B1b-fix.md`. Findings: `docs/notes/B1b-rereview.md`. Fixer: Antigravity claude-opus-5-5;
gemini-4-carbon re-checks. Date: 2026-12-07.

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
