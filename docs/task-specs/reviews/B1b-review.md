# B1b-review — Independent review of task B1b

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who
writes every lecture with a Pencil, and as the engineer who will maintain the engine. B1b is the canvas engine and
the editor route: if a stroke lags, drops, renders differently after lift or is lost on a lifecycle event, the app
fails its main promise, and every later tool (B3), gesture (B12) and page feature (B4) builds on this core.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b1b-engine`
  (branch `Kav1n/b1b-engine`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If the port from `scripts/port.ts` is taken, set a free one in
  `$env:E2E_PORT`.

## Hard rules
- **Read-only** except one file: `docs/notes/B1b-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B1b review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b1br\`). **Exception for probes:** you may create temporary
  test files inside the worktree (`src/engine/__probe__*.test.ts`, `src/app/editor/__probe__*.test.ts`,
  `e2e/__probe__*.spec.ts`), run them, and delete them immediately. Before you commit, `git status --short` must show
  nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md`, `docs/task-specs/_feature-common.md`: the bar the author met.
2. The task spec `docs/task-specs/B1b.md` (the contract, including "Coordinator rulings (2026-12-07)",
   "Coordinator amendments (2026-12-07, B11w rulings)", "Coordinator amendments (2026-12-07, wave-3a)" and
   "Coordinator amendments (2026-12-07, wave-3b seams)") and the author's note `docs/notes/B1b.md` ("Seams added
   2026-12-07").
3. The sections the spec names: ARCHITECTURE §2, §4, §5, §6.1–§6.6 (as amended 2026-12-07: `EngineDeps.model`,
   `engine/input/config.ts`, extensions, install stubs, `ItemEnv`), §7.1–§7.4, §7.6, §8, §9 (D4, E1–E4), §11;
   ADR-0002 §5, §6, §7, §8, §11; ADR-0006 §1,
   §2, §3, §5, §6, §7, §8, §9, §11; ADR-0007 §4, §5, §9; PRD INK-1, INK-2, INK-9, HIST-1, GEST-1, §7.1, §7.3;
   `U1.md` §6 (`overflowFor`, `toolbar-rows.json`), §9, §10, §13. Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable (1–23), every public name in "Wave-1 names used" and every
   listed test in B1b.md: done, partly done or missing, with file:line evidence. Check `createEngine`, `Engine`,
   `EngineDeps`, the snapshots and the registries against ARCH §6.4–§6.6; every addition or widening must be in the
   note.
3. **Defects, highest value first:** lost or altered strokes; input latency; leaked contact tokens, canvases or docs;
   ADR-0002 §2 import rules and edits outside the allowed paths; test quality (tests that cannot fail, synthetic
   events that hide real-browser behaviour, missing negative cases, coverage gaps on risky branches).
4. **Focus for B1b.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Pointer path latency:** coalesced samples consumed (with the `[event]` fallback), predicted tail capped at
     2 samples / 16 ms and never committed, pressure and tilt carried into `PointerReading`; no layout read
     (`getBoundingClientRect`, `offset*`, computed style) and no allocation-heavy work per `pointermove`; wet ink drawn
     in `pointermove`, not rAF. Time a 500-sample trace replay against the ADR-0002 §11 budgets (≤ 4 ms p95 per move,
     wet draw ≤ 1.5 ms) and compare with the note's numbers.
   - **E1:** a committed stroke renders exactly like its wet preview (recording-context calls, plus a pixel probe).
   - **E2 and E4:** `blur`, hidden, `lostpointercapture` and `pointercancel` end strokes per ADR-0006 §2; every
     `beginContact()` token is released exactly once on each exit, including `destroy()` mid-stroke.
   - **StrictMode mount/destroy:** mount, destroy and remount the editor under StrictMode; no duplicate actions in the
     registry, no live tokens, no retained docs, no leaked canvases (pool back to 0 MB), listeners removed.
   - **The page never reflows:** resize, toolbar overflow changes and text size 200% never move ink relative to the
     page; fit-width stays fit-width on resize (ADR-0006 §6).
   - **Back restores the exact view:** open, scroll and zoom, go back to the library, reopen: same page, zoom and top
     point from `editor.lastView`; the map stays bounded at 200 notebooks; `?page=` wins.
   - **Sibling-tab purge:** with the editor open in tab A, trash and then purge the notebook from tab B (or a second
     `createTestServices` sharing the IDB factory and broadcast); A flushes, closes to the library and announces;
     nothing is written to the purged notebook afterwards.
   - **Boundaries:** `git grep` for imports from `src/app/library`, `src/features`, `@/app/library` in `src/engine`
     and `src/app/editor`; `registries/` and `actions/` import no engine core; no new packages; `rbush.d.ts` is a
     shim with a type test.
   - **Lazy editor chunk:** `npm run check:bundle` green; the engine is absent from the library's initial closure and
     the editor chunk is within its budget (B0-fix 3); the editor entry is `src/app/editor/index.tsx` loaded by a
     literal `import('@/app/editor')`.
   - **Toolbar:** rows come only from U1's `overflowFor` over `toolbar-rows.json` (no local row logic); only items
     whose action exists render; nothing clips at 860–1179 pt; read-only disables drawing items with
     `aria-disabled`.
   - **Accessibility:** axe on the editor route in light and dark; skip link to the canvas, canvas `tabindex="-1"`
     outside the Tab order; each `.page` `role="group"` labelled `editor.pageLabel` with its canvases in a
     `role="img"` wrapper labelled `editor.pageInkLabel` and `.text-layer` beside it; undo/redo announced once in the
     polite region;
     page zoom prevented only inside `.viewport` (the library still zooms).
   - **Harness:** `src/harness/` builds the engine from the real B2 factories (no `app` or `test` imports), and
     `window.__nen.storage` and `window.__nen.services` still work.
   - **E2E:** `e2e/editor-*.spec.ts` pass on webkit-landscape, webkit-portrait, chromium-landscape, `@layout` and
     `@desktop`; any skip is reasoned and limited to the project that lacks the API.
   - **Coordinator amendments (2026-12-07, B11w rulings):**
     1. B1b's `SlotMap` owner block declares `editor.documentPill.sync`, `editor.more.statusRow` and `editor.banner`
        with the spec's props; a probe fill shows in DocumentPill at ≥ 507 pt with the presentation U1 passes, as
        the first More row at compact, and in the banner area beside `SafetyBanner` with the open `notebookId`; the
        only `src/app/slots/` change is B1b's owner block.
     2. Setting statusStore's `syncState` to `reconnect` changes `EditorChrome`'s `syncState` prop (the compact More
        badge appears); B1b adds no width logic of its own.
     3. `?page=` equal to the stored `editor.lastView` `pageId` restores `zoom` and `topPt`; a different `?page=`
        does not; both cases are tested and can fail.
     4. Item 7 and the Read list cite PRD §11 (1-finger default Scroll), not §9.
     5. "Wave-1 names used" lists `Slot`, `registerSlotFill`/`SlotMap` and statusStore `syncState`; B1b's owner
        block declares only the generic slots its amendments name, never an owner-prefixed fill id (`b3.*`, `b12.*`).
   - **Coordinator amendments (2026-12-07, wave-3a):**
     1. **Install stubs:** `tools/index.ts`, `selection/index.ts` and `gestures/index.ts` exist with the spec's
        signatures and return `null`; with all three `null` the engine keeps its in-memory `ToolSettingsApi`, the empty
        `SelectionApi`, `minimalPanPinch` and the pen-lockout filter; no `palm/` file; each install's `destroy()` runs
        from `engine.destroy()` (probe with fake installs).
     2. **Interceptor:** a fake `setPointerInterceptor` sees pen and mouse downs before the tool, and 1-finger touch
        downs only after a fake `PalmShield` releases them; a claimed contact never reaches the tool or the
        recogniser; `reclassifyAsPalm` calls `onPointerCancel(p, 'palm')` once and releases the contact token.
     3. **`PalmShield`:** a fake shield can hold a touch for `grazingMs` and release it with samples replayed in
        timestamp order, reject it, and roll back a camera pan younger than `penArrivalMs`.
     4. **Editable rule (T4):** with a focused contenteditable in `.text-layer`, pen, mouse and single-touch downs
        inside it (and their `touchstart`, `selectstart`, `contextmenu`, `dragstart`) are never claimed, captured or
        `preventDefault`ed under every registered tool; outside it the normal routing holds.
     5. **Config:** every `INPUT_CONFIG` entry the spec lists is present as `{ value, min, max }` with a source
        comment; no `holdDelayMs`, `snapDelayMs` or `highlighterLockDeg`; the palm-mirror test fails when a
        `keys.ts` default or range is changed on one side only.
     6. **Topics and settings:** `toolSettings` and `gesture` topics are reference-stable; `emitGesture` from a
        tool and from `GesturesEnv` bumps `seq`; `ToolSettingsApi` has no snap members; the `Engine` interface has
        no new member.
     7. **Extensions:** factories run once per engine in registration order before `mount()` resolves; a throwing
        factory is logged and the others still run; `destroy()` runs in reverse order before docs are released; a
        registration after an engine exists affects only later engines; the context has no `emit`, `activateTool`,
        `page()` or `pageAt()`.
     8. **`ItemEnv`:** a fake `dom` kind gets one host per item in z-order with `data-item-id`; `update` on each
        record change; `unmount` on delete, trash, virtualisation and destroy, then the host is removed;
        `pages.itemEnv` is `null` for an unmounted page; `subscribe` fires on tone and read-only changes.
     9. **Coordinates:** `ActionContext.point` is in client coordinates at several zooms and scroll positions;
        `pages.pageAt` and `camera.toClient` round-trip; `camera.reveal` pans minimally, never zooms, is instant
        under reduced motion and respects the visual viewport; `--nen-zoom` is written at most once per frame.
     10. **Backgrounds:** a second `'template'` registration wins and its `Unsubscribe` restores B1b's built-in.
     11. **Slots and toolbar:** `editor.overlay`, `editor.toolOptionsPanel`, `editor.pageIndicator` (reaching
         `EditorChrome`'s `pageIndicator` prop) and `editor.columnFooter` (last child of `.world`) render probe
         fills with the spec's props; pre-wired rows (`text`, `addPage`, `pageNavigator`, `page.paperTemplate`,
         `page.toggleRightMargin`, `help.shortcuts`) appear only after a probe registers the action id.
     12. **Shortcuts:** B1b's actions declare exactly the PRD §6.3 chords in the spec (undo and redo `inEditable`).
     13. **Edge protection:** changing `edgeProtection` reaches `FakeBridge.setEdgeDeferral` on open and on each
         change, and `'none'` on destroy; nothing sets a fixed `'bottom'`.
     14. **Strings and blocks:** 15 keys plus `color.<name>` for every `tokens.md` §2 name, each with `// src:`;
         empty marked owner blocks exist in `installs.ts`, `EngineStrings` and its builder, `DeviceSettings` and the
         adapter, `EngineTopic`/`EngineSnapshots`, `ToolSettingsApi` and the `// B12` input files.
     15. `actions.changed()` notifies subscribers; B1b's action ids are unchanged.
   - **Coordinator amendments (2026-12-07, wave-3b seams):**
     1. **Fill rule:** tiles, the wet canvas and `renderPageToCanvas` each fill one `Path2D` from `traceOutline`
        exactly once with `OUTLINE_FILL_RULE` (recording context); role `'highlighter'` only for tool 4; a
        reverse-wound inner contour renders as a hole on all three paths.
     2. **`editor.dockedPane`:** a probe fill renders as a flex sibling directly above `.viewport` with `engine` and
        `notebookId`; with no fill nothing renders and the viewport keeps its height.
     3. **`editor.puckAccessory`:** two probe fills render in order inside `EditorChrome`'s `puckAccessory`.
     4. **`excludeFromTiles`:** two holders exclude the same id; the stroke or item stays out of live tiles until
        both have unsubscribed; thumbnails and `renderPageToCanvas` still draw it; `SelectionEnv.excludeFromTiles`
        delegates to it.
     5. **`recordingClock`:** `src/app/editor/mountEngine.ts` has exactly one `recordingClock: undefined, // B8`
        line in the `createEngine` deps, and nothing else sets it.
     6. **`EngineExtensionContext.selection`:** an extension gets the installed `SelectionApi` when
        `installSelection` supplies one, else the stub.
     7. **Selection stub:** `registerPasteSource` and `registerTapHandler` do nothing and return a no-op
        `Unsubscribe`; `PasteTarget`, `PasteSource` and `TapEvent` match the spec (`at` in page pt).
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B1b-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad Pencil latency, Jetsam and WebKit-on-iPadOS
  pointer behaviour always are; ARCH §13).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
