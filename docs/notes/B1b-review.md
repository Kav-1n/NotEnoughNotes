VERDICT: FIX NEEDED

# B1b review: engine core and editor route (independent reviewer)

- **Branch / tip reviewed:** `Kav-1n/b1b-resume` at `4bd183a`. Base `7c495c1`; 99 files, +13,714/−19.
- **Reviewer:** claude-sonnet-5-5, 2026-12-07 (Linux server). The author was a different session.
- **Method:** I read the router, wet layer, ballpoint, engine core (mount, destroy, host wiring, `pages.edit`), the
  editor route files (`EditorScreen`, `mountEngine`, `purgeWatch`, `toolbarItems`, `installs`, `e2e`, adapter), the slot
  and compose diffs, and the note. I did **not** re-read every test file line by line. I wrote temporary probes (jsdom
  engine probes and Playwright probes on the real editor route), ran four mutation probes, and deleted all of them
  (`git status` was clean afterwards).
- **Not run, by instruction:** the full `npm run ci`. The author's note records 9/9 stages passing in 398.98 s; I
  did not reproduce it. I ran single specs only: `npm run build:e2e`, `npm run build` + `npm run check:bundle`,
  vitest on `src/engine/{core,input,wet,render/renderPage}` and the E2E editor specs on port 5876.

**Summary.** The handwriting core is in good shape. Wet ink is drawn in `pointermove`, committed ink matches the wet
preview, every lifecycle exit I tried commits the stroke and releases the contact token exactly once, and the
latency numbers are far below budget. Three things need fixing before B3 builds on this: a stroke is silently
dropped when its page document is not open, a stroke that is in flight when the notebook is purged from another
tab is still committed into the purged notebook, and the editor route has no unit tests for its risky logic
(including the `?page=` rule the coordinator amendment requires to be tested).

## Verification run

| Command | Result |
|---|---|
| `npx vitest run src/engine/core src/engine/input src/engine/wet src/engine/render/renderPage.test.ts` | 6 files, 94 tests passed |
| `npm run build:e2e`, then `E2E_PORT=5876 E2E_WORKERS=2 npx playwright test e2e/editor-core.spec.ts e2e/editor-lifecycle.spec.ts` | **23 passed, 0 skipped**, 30.4 s: webkit-landscape, webkit-portrait, chromium-landscape, `@layout` (webkit-pro13, webkit-1024, webkit-split, webkit-slim), `@desktop` (chromium-desktop) |
| `npm run build` then `npm run check:bundle` | Initial JS 161.3 KB (≤ 200), editor chunk 51.6 KB (≤ 250), precache 4.54 MB (≤ 12): PASS |
| `git grep` for `app/library`, `@/features` in `src/engine` and `src/app/editor` | no hits |
| `git grep` for engine-core imports in `registries/` and `actions/` | no hits |
| `git diff base...HEAD -- package.json package-lock.json` | empty (no new packages) |

## Probe table

| Property | Probe | Expected | Actual | |
|---|---|---|---|---|
| E1: committed stroke equals wet preview | jsdom engine + recording context: draw, last wet `fill` path vs the committed tile `fill` path, `up` at the last move's position | same path ops and same fill rule | wet 1 `moveTo` + 48 `quadraticCurveTo`; committed 1 + 48; both `OUTLINE_FILL_RULE`; one fill after `up` | OK |
| Pointer latency, 500 `pointermove` dispatches on the real editor route | Playwright, synthetic pen events, time around `dispatchEvent` | ≤ 4 ms p95 | chromium p50 0.10 ms, p95 0.30 ms, max 6 ms; webkit (1 ms timer resolution) p95 1.0 ms | OK (desktop only; **unverified on iPad**) |
| Layout reads on the move path | grep of `getBoundingClientRect`, `offset*`, `getComputedStyle` in `src/engine`, `src/app/editor` | only mount, resize, paper probes | `engine.ts:728` (`measure`: mount, `ResizeObserver`, `resize`), `dom.ts:123,127` (paper probe, per background refresh), `diagnostics/probe.ts:48` (test hook) | OK |
| Coalesced and predicted samples | read `normalizePointerEvent` (`router.ts:166`) and mutation M2 | `[event]` fallback, predicted capped at 2 samples and 16 ms, never stored | as read; wet draws `builder.peek(p.predicted)`, commit pushes only `p.samples` (`ballpoint.ts:99,105`) | OK |
| E2 blur | real browser: 30 moves, `window` `blur`, then draw again | stroke kept, token released | strokes 1, tokens 0 (chromium and webkit); next stroke draws | OK |
| E2 hidden | same, `visibilitychange` with `visibilityState = 'hidden'` | same | strokes 1, tokens 0 (both) | OK |
| E2 `pointercancel` (long stroke) | same, `pointercancel` after 150 ms | commit (ADR-0006 §2) | strokes 1, tokens 0 (both) | OK |
| E2 `lostpointercapture` | same | commit | strokes **0**, tokens **1** in the browser probe, because a synthetic pointer id cannot be captured (`setPointerCapture` throws, `captured` stays false, so the handler ignores the event) | **unverified** with a real pointer; the router unit test covers it with injected capture |
| E4 destroy mid-stroke | jsdom: 9 moves, `engine.destroy()` | stroke committed, tokens 0, docs released | stroke id present in the page doc, `liveTokens` 0 | OK |
| Mutation M1: drop `tokens.release` in `release()` | router/engine/ballpoint tests | a test fails | `E2: blur, hidden and lost capture end strokes as cancel` fails | OK |
| Mutation M2: loosen the prediction cap | same | fails | `caps predicted samples at 2 and 16 ms…` fails | OK |
| Mutation M3: drop the short-stroke discard rule | same | fails | 2 router tests fail | OK |
| Mutation M4: `router.destroy` without `endAll` | same | fails | `E4: releases contact on destroy mid-stroke` fails | OK |
| Page never reflows | Playwright: open 2 pages, `setViewportSize` 1180 → 826 → 1180 | fit-width stays fit-width, page keeps its place | page width 1092 → 764 → 1092 px, zoom 1.834 → 1.284 → 1.834, `topPt` 0 throughout | OK |
| Back restores the exact view | Playwright: 4 pages, wheel scroll, Ctrl+wheel zoom, Back, reopen, then full reload | same zoom and `topPt` | zoom 4.98628 and `topPt` 550.1098 identical before, after reopen and after reload | OK |
| `lastView` bound | `deviceSettingsAdapter.test.ts:30` | 200 entries, newest kept, malformed dropped | passes (asserts 205 → 200) | OK |
| `?page=` rule | read `mountEngine.ts:26-31` | equal pageId restores camera, different `?page=` does not | logic correct, but **no test exists** | **DEFECT (issue 3)** |
| StrictMode mount/destroy of the editor | search for a test | one exists | none for `EditorScreen`; the app entry is not StrictMode; only the engine-level `balances an interrupted mount…` exists | **DEFECT (issue 3)** |
| Page doc fails to open, user draws | jsdom: `docs.fail(pageDocId)`, mount, 9 moves, `up` | stroke kept, or the user told, or drawing refused | 10 wet fills shown, `pages.page()` is `null`, `pages.edit` returns `null`, stroke vanishes at lift, 0 announcements, status unchanged | **DEFECT (issue 1)** |
| Undo while a second stroke is in flight | jsdom | no lost stroke | 1 stroke remains (first undone, second committed), tokens 0 | OK |
| Zoom label freshness in More | Playwright: pinch, open More | shows the engine zoom | 370 % = engine zoom 3.70 | OK |

## Issues, most severe first

### 1. Major: a stroke is silently dropped when its page document is not open

- **Where:** `src/engine/core/engine.ts:303-309` (`pages.edit` returns `null` when `pageDocs.get(id)` is `null`, the
  page is read-only or unknown); `src/engine/builtin/ballpoint.ts:92-96` (return value ignored);
  `src/engine/layout/docs.ts` (a failed open is only retried when the page leaves and re-enters the wanted window).
- **What is wrong:** the router still routes a pen to the page (`ownerAt` only needs layout), the wet layer draws
  the live line, and on lift `pages.edit` returns `null`. The wet canvas is cleared and nothing was written. The
  student sees ink appear and then disappear with no message, which is the worst failure for this app.
- **Evidence:** probe with `docs.fail('pg:test-page')`: console `[engine] could not open page test-page`, then 10 wet
  fills while drawing, `runtime.pages.page('test-page') === null`, `announce` called 0 times, status snapshot
  `{ mounted: true, readOnly: false, localEditCount: 0 }` after lift.
- **Suggested fix:** in the router host `tool()` (`engine.ts:855`) return `null` for a contact whose page doc is not
  open, and announce or show a notice (a status flag the editor turns into a banner); or keep the committed stroke
  in memory and retry the write when the doc opens. Add a ballpoint test for `pages.edit` returning `null`.

### 2. Major (end to end **unverified**): in-flight ink is committed into a notebook that another tab just purged

- **Where:** `src/app/editor/EditorScreen.tsx:58-62` (purge handler calls `stop(false)`), `mountEngine.ts:112-113`
  (`engine.destroy().then(touch)`), `src/engine/core/engine.ts:1042-1052` (`router.destroy()` runs first and commits).
- **What is wrong:** review spec: after a sibling-tab purge, "nothing is written to the purged notebook afterwards".
  The close path ends contacts as a lifecycle exit, which commits the visible stroke through `pages.edit` into the
  still-held page doc, and then `touch` calls `touchModified` on the purged entry (it writes when the device `modified`
  value is older). The two E2E tests cover a notebook with no edits and no stroke in flight, so neither can see this.
- **Evidence:** code path read above plus the E2E specs `editor-lifecycle.spec.ts:4,28`. I did not run a two-tab
  probe with a stroke in flight, so whether B2's store then recreates the purged page record is **unverified**.
- **Suggested fix:** in the `closedPurged` branch discard instead of commit (set the notebook read-only for the engine
  or call `router.destroy` after marking purged so the commit is refused), skip `touch` when the entry is trashed or
  purged, and add a two-tab E2E with a stroke in flight.

### 3. Major: required editor-route tests are missing

- **Where:** `src/app/editor/` has one test file (`deviceSettingsAdapter.test.ts`). `mountEngine.ts`, `purgeWatch.ts`,
  `toolbarItems.ts`, `EditorScreen.tsx` and `engineStrings.ts` have none.
- **What is wrong:** coordinator amendment B11w-3 says "both cases are tested and can fail" for `?page=` equal to the
  stored `pageId` (restores `zoom` and `topPt`) and a different `?page=` (does not); nothing tests either, and no
  test covers StrictMode mount/destroy/remount of the editor (registry actions, live tokens, retained docs, pool,
  listeners), the `syncState` → `EditorChrome` prop wiring (B11w-2), the three SlotMap fills (B11w-1), the wave-3a slot
  fills (`editor.overlay`, `pageIndicator`, `columnFooter`, `dockedPane`, `puckAccessory`), or the pre-wired rows
  appearing only after an action registers. The two E2E lifecycle tests do not draw, so they cannot detect issue 2.
  The app entry is not StrictMode (only `src/harness/main.tsx` is), so the double-effect path is never exercised in
  CI. By reading, the effect and `close()` look StrictMode-safe (`stopped` guard, `uninstall` before remount), but I
  could not prove it.
- **Evidence:** `ls src/app/editor`, `git grep -l "lastView\|parseLastView" -- '*.test.*'` (only the device and adapter tests).
- **Suggested fix:** a jsdom React test (`createTestServices` plus `StrictMode`) that mounts `EditorScreen` twice and
  asserts the registry, tokens, docs and canvases; a `mountEngine` test for the two `?page=` cases; probe-fill tests for the slots.

### 4. Minor: the E1 unit test does not compare wet and committed output

- **Where:** `src/engine/core/engine.test.ts:222-265`. It asserts only that the last `fill` uses `OUTLINE_FILL_RULE`.
  The note's plan promised "wet and committed draw calls equal". My probe showed they are equal today, so this is a
  guard gap, not a defect. **Fix:** assert equal `moveTo`/`quadraticCurveTo` counts and arguments for the last wet fill
  and the committed tile fill.

### 5. Minor: `touch` bumps `modified` on a trashed or purged notebook

- **Where:** `src/app/editor/mountEngine.ts:46-52,113`. `touch()` guards read-only docs but not trash/purge state, so
  a trash from this tab (reason `closedTrashed`) after an unflushed edit changes the trashed entry's `modified`.
  **Fix:** return early when `isTrashed(entry)` or `isPurgeValid(entry)`.

### 6. Minor: duplicate landmark name

- **Where:** `src/engine/core/dom.ts:19` gives `.viewport` `role="region"` and the same `aria-label` as the `<main>`
  that contains it (`EditorScreen.tsx:158`, both "Notebook canvas"). Axe passes in light and dark, but a screen
  reader lists two landmarks with the same name. **Fix:** drop the region role (it is `tabindex=-1` and not a Tab stop).

### 7. Nit: stale note header

- `docs/notes/B1b.md` still opens with "B1b is **not finished**" and a wind-down resume plan that the later sections
  and the final CI result supersede. Add a one-line "superseded" pointer at the top.

## Deliverables, deviations and proposals

- **Present and working (checked by running or reading):** `createEngine`/`Engine` and `engineRuntime`; camera,
  layout, tile pool and renderer; wet layer; ballpoint and plain background; router with palm and interceptor
  hooks; install stubs for tools, selection and gestures; extensions; item hosts; history announcements;
  diagnostics, traces and pixel probe; harness; the editor route, lazy chunk, toolbar rows, slots, purge watch,
  last-view persistence, device adapter and strings (41 `editor.*`/`color.*` keys with `// src:` comments).
- **Not verified by me:** the full list of wave-3a behaviours that rely on unit tests only (fake `PalmShield`
  replay order, `ItemEnv` lifecycle, extension order, config mirror). The mutation results above and the
  passing suites show the router, config and adapter tests can fail; I did not mutate the others.
- **`editor.toolOptionsPanel`:** declared in `SlotMap` (`slots/index.tsx:34`) but never rendered by B1b. The spec
  assigns the fill to B3 (B1b.md:339), so this is by design; the review checklist item "render probe fills" cannot be
  checked for this one slot until B3 renders it.
- **Author deviations in the note:** the `host` second argument to `createEngine` for jsdom tests, `EngineStrings.none`
  and the private `engineRuntime(engine)` helper (no `Engine` member added). All three are reasonable and recorded;
  I accept them.

## Checked and fine

- Router: wet ink and tool calls run synchronously in `pointermove`; no layout read; coalesced samples with the
  `[event]` fallback; predicted tail capped at 2 samples and 16 ms, drawn but never committed; pressure, tilt, twist,
  altitude and azimuth carried through `readingOf`.
- Contact tokens: acquired once per tool or claim contact, released once in `release()`, palm reclassification and
  `destroy()`; `releaseAll` on destroy. Four mutations are caught by tests.
- Lifecycle: blur, hidden, `pointercancel` (long stroke commits, short or bottom-corner discards) and destroy
  behave per ADR-0006 §2 in real Chromium and WebKit.
- Editable rule: pen, mouse and single-touch downs in the focused `.text-layer` editable are skipped, with
  `touchstart`, `selectstart`, `contextmenu` and `dragstart` guarded (`router.ts:1019-1055`).
- Resize, fit-width and view restore (zoom and top point) are exact across Back and a full reload.
- Boundaries: no library or features imports, `registries/` and `actions/` do not import the engine core, no new
  packages. The engine is absent from the initial bundle (`createOutlineBuilder`, `text-layer`, `nentrace` appear only
  in the editor chunk); chunk budgets pass; the editor loads through `import('@/app/editor')` in `compose.ts`.
- Shortcuts equal the spec's PRD §6.3 chords (`registerActions.ts`); `view.zoom100` and `tool.select:ballpoint` have none.
- Edge protection: `bridge.setEdgeDeferral` is set on open and on change and `'none'` on destroy; the unit test asserts it.
- E2E: 23 passed on all five required project groups with no skips.

## Unverified

Real-iPad Pencil latency and feel, WebKit-on-iPadOS pointer capture and `pointercancel` behaviour, Jetsam, the
lost-capture path with a real captured pointer, the purge-mid-stroke storage outcome (issue 2), and the
read-only `aria-disabled` rendering of drawing items in `EditorChrome` (I only read the `disabled` prop mapping in
`toolbarItems.ts`).

## Re-check

RE-CHECK: PASS

Re-check of `a8e8bef` and `0e2642d` on `Kav-1n/b1b-resume`, 2026-12-07 (claude-sonnet-5-5). I read the fix diff, ran the
engine and editor tests (`npx vitest run src/engine/core/engine.test.ts src/app/editor`: 4 files, 24 tests passed), ran
mutation and regression probes, and deleted every probe (`git status` clean). No full CI (the note records 9/9, 384 s;
I did not reproduce it).

| # | Issue | Status | Evidence |
|---|---|---|---|
| 1 | Major: stroke silently dropped when the page doc is not open | **Met** | The router host's `ownerAt` (`engine.ts:872-882`) returns `null` before any ink is drawn, announces once and sets `status.pageUnavailable`; the flag clears in `onOpened`; `EditorScreen` shows the banner. Mutation: restoring `ownerAt: pages.pageAt` fails `refuses pen input with a notice when the page document did not open…`. |
| 2 | Major: in-flight ink committed into a purged notebook | **Met** (storage outcome in a real browser still unverified, as the author says) | `refuseWrites()` makes `pages.edit` return `null`; `close(keepView, discard)` calls it; `EditorScreen` passes `discard` for `closedPurged` and `notFound`, not for trash. Mutations, each caught by a different test: removing `writesRefused` from `pages.edit` fails `drops in-flight ink…` (engine.test); removing the `refuseWrites()` call fails `refuses in-flight writes when discarding` (mountEngine.test); passing `false` instead of the purge/notFound reasons fails `discards in-flight ink when another tab purges the notebook, but keeps it on a trash` (EditorScreen.test). |
| 3 | Major: missing editor-route tests | **Met** | `mountEngine.test.ts` and `EditorScreen.test.tsx` added (13 tests in `src/app/editor` beyond the adapter). Mutation: forcing the `?page=` condition to `true` fails `opens the requested page without the saved zoom when ?page= differs`. StrictMode, `syncState`, the slot fills and the banner are covered by the same files (read, not mutated one by one). |
| 4 | Minor: E1 test did not compare wet and committed output | **Met** | The note states the test now compares `moveTo` and `quadraticCurveTo` calls; I proved equality with my own probe in the first review and the suite passes. I did not mutate this test. |
| 5 | Minor: `touch` bumped `modified` on trashed or purged notebooks | **Met** | Removing the `isTrashed`/`isPurgeValid` guard fails `does not bump modified on a trashed notebook`. |
| 6 | Minor: duplicate landmark name | **Met** | `dom.ts` now uses `role="group"` on `.viewport` (diff read); the axe E2E is reported green in the author's full CI. |
| 7 | Nit: stale note header | **Met** | `docs/notes/B1b.md:3` now says "Superseded" and points to the final sections. |

**Regression probes (pen refusal must not block finger, pan or valid pages)**

- With a page document that failed to open: a two-finger pan moved the camera (`topPt` −24 → −31.5) and a middle-mouse
  pan moved it (−31.5 → −100.6), both with 0 live tokens. Pan is decided before the owner check in `router.ts` and the
  finger route does not need an owner, so neither is blocked.
- Valid pages: the existing commit, undo and redo, and E1 tests still pass; the refusal only triggers when
  `pageDocs.get(owner.pageId)` is `null`, and read-only notebooks keep their old path.
- Pen hover over a page whose document is still loading (page 2 held open): 0 announcements, `pageUnavailable` stays
  `false`, because the ballpoint has no `onHover` and the router returns before asking for the owner.

**Remaining observations (none block the verdict)**

1. Minor: the first pointer-down of any type on a page with no open document (including a finger or middle-mouse pan)
   announces the notice once and shows the banner, even though the pan still works. On a genuinely failed page this is
   truthful; on a page that is only loading for a moment after a fast scroll, a pen-down shows the banner until the
   page opens. It never loses ink. Suggest announcing only for pen and left-mouse downs. Not required for this task.
2. The two-tab E2E with a stroke in flight is still not written (deferred by the author). The unit tests cover the
   close path; the real purge outcome in IndexedDB remains unverified.
3. Real-iPad Pencil behaviour remains unverified, as before.
