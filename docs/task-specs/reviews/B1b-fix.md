# B1b-fix — coordinator rulings on the B1b re-review (2026-12-07)

Review: `docs/notes/B1b-rereview.md` (merged into the integration branch at `addf546`), an independent cross-family
re-review by gemini-4-carbon. Verdict FIX NEEDED: 2 blockers, 4 majors, 5 minors, 3 nits. The coordinator accepts
every finding except the location half of major 3 (ruling 2.1). Finding numbers below are the note's numbers.

The fixer is claude-opus-5-5; gemini-4-carbon re-checks the fixes. Work in **two stages**. Stage A unblocks B3 and
B3s, which are building now on `Kav-1n/b3-tools` and `Kav-1n/b3s-selection` against B1b's seams; the coordinator
merges Stage A early, then sends Stage B to you as a follow-up.

**Paths.** B1b's allowed paths (`docs/task-specs/B1b.md` "Allowed paths"), plus the named exceptions in rulings 1.2
and 15. While B3 and B3s are in flight:
- Keep every seam shape stable unless a ruling below changes it.
- In `src/app/editor/EditorScreen.tsx`, keep your edits away from the EditorChrome props, the dock and the Focus
  binding, which B3 edits now.
- Never edit `src/engine/tools/**`, `src/engine/selection/**` or `src/engine/gestures/**` beyond ruling 1.2.

## Stage A (merged early; unblocks B3 and B3s)

1. **Blocker 1, the active-tool seam.**
   1. `src/engine/types.ts` gains `ActiveToolApi { activeId(): ToolId | null; select(id: ToolId): boolean }` and
      `EngineToolRegistry = ToolRegistry & ActiveToolApi`. `EngineExtensionContext.tools` becomes `ActiveToolApi`
      (the same shape as today).
   2. **Named exception:** in the three install stubs (`src/engine/tools/index.ts`, `selection/index.ts`,
      `gestures/index.ts`), change only the type of the `tools` member to `EngineToolRegistry`, plus its import.
      B3 and B3s make the same change in their replacement files. When they merge the integration branch, they
      keep their own file.
   3. `engine.ts` builds one `EngineToolRegistry` object explicitly. It has the registry's methods plus
      `activeId` and `select`; do not spread an object whose methods use `this`. Pass that object to every
      install env and to every extension context.
   4. **Default tool.** The default is chosen only after `installTools`, `installSelection`, `installGestures` and
      the extensions have run: `if (activeId === null) select(DEFAULT_TOOL_ID)`. A tool that an install restored
      (B3 restores the persisted tool with `env.tools.select(id)`) stays active. If no factory is registered for
      `DEFAULT_TOOL_ID`, no tool is active and pen input is ignored; nothing throws.
   5. **No core imports of tools.** No file in `src/engine/core/**` imports `../builtin/ballpoint` or `../tools/**`.
      - `core/defaults.ts` keeps `DEFAULT_TOOL_ID = 'ballpoint'` and its own fallback style literal, with the
        same values as `BALLPOINT_DEFAULT_STYLE` (Obsidian, 2 pt, stabiliser 0). `ballpoint.test.ts` pins the two
        as equal; B3 moves that test with the file.
      - `engine.ts` resolves factories only from `deps.tools`.
      - `tool.select:ballpoint` stays in `registerActions.ts` (B3-15) and uses `DEFAULT_TOOL_ID`. It is disabled
        while no factory is registered for that id.
   6. **Where the ballpoint is registered.**
      - Its registration stays in B1b's `installs.ts` block. B3 later moves that line into B3's block (B3-15).
      - Add it to `src/harness/engine.ts`. When B3 moves the file, it updates that import line (a B3 exception,
        recorded in B3.md).
      - `src/engine/core/engine.test.ts` registers a small in-test fixture tool instead of importing the
        ballpoint, so no core file breaks when B3 moves the ballpoint. Ballpoint-specific assertions belong in
        `ballpoint.test.ts`.
   7. **Tests.**
      - A tool selected by an install is still active after mount.
      - With no tool selected by an install, the default is active.
      - `activeId()` and `select(id)` reach all three envs and the extension contexts.
      - A missing factory leaves no tool active and nothing throws.
2. **Major 3, the audio offset.**
   1. **Dismissed:** the `// B8` `recordingClock` marker stays in `mountEngine.ts`. The AM3b ruling
      (`docs/notes/amend-w3b.md`) and B8.md (as amended on 2026-12-07) make the shipped location binding.
   2. `ballpoint.ts` samples `ctx.recordingClock?.current()` once, in `onPointerDown`, and keeps the value on the
      contact. `commit()` uses that value, so `offsetMs` is the recording offset at pen-down. The link survives a
      pause or stop before lift. A recording that starts mid-stroke does not link the stroke. Test both cases.
      B3's pen core follows the same rule (recorded in B3.md).
3. **Major 6, `renderSelection`.**
   - Render the page that owns the selection. Look it up in this order: `selection.get().pageId`, then the open
     page that holds the ids, then `current()`.
   - Zero the canvas only inside the `toBlob` callback and on the synchronous error path.
   - Test with two pages visible and a selection on the lower page.
4. **Nit 14.** Re-export these from `src/engine/index.ts`: `renderPageToCanvas` (with its option and result
   types), `INPUT_CONFIG`, `clampConfig` and `resolveInputConfig`.

**Stage A checks** (no full CI in Stage A): run each with `timeout`; Vitest uses at most 2 workers.
1. `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`.
2. `npx vitest run src/engine src/app/editor src/harness`.
3. `npm run typecheck`, `npm run build` and `npm run build:e2e`.
4. `npx playwright test e2e/editor-core.spec.ts --project=chromium-landscape` with `E2E_PORT=5880`.

Then commit, write the "Stage A" section of `docs/notes/B1b-fix.md` and send worker_done.

## Stage B (after the coordinator's follow-up)

First, merge the integration branch as the follow-up message tells you.

5. **Blocker 2, pan direction and zoom drift.**
   1. Content follows the fingers and the cursor.
      - Fix the sign at one place (`RouterCamera.dragBy` and `release` in `engine.ts`: `dragBy(-dx, -dy)` and
        `release(-vx, -vy, now())`), or at the contract.
      - Momentum continues in the direction of the fling.
      - The fix covers two-finger pan, middle-mouse drag and the `view.panHold` path that B12 will drive.
      - Check that plain wheel scrolling keeps the platform direction.
   2. `minimalPanPinch` zooms only after the pinch slop unlocks (`|d − startDist| > pinchSlopPt`), and sets
      `lastDist = d` at that moment. A pure two-finger pan never changes zoom or `fitWidth`. Unit-test interleaved
      per-finger moves.
   3. **E2E:**
      - `[GEST-1]`: a two-finger pan up scrolls down, the fling continues the same way, and zoom and `fitWidth`
        are unchanged.
      - `@desktop`: middle-drag pan and plain wheel scrolling.
6. **Major 4, history.**
   1. `restore` accepts entries whose `meta` is `undefined` (B5's text entries).
      - The target page is `meta?.pageId`, else the page parsed from the entry's doc ids (`pg:<id>`).
      - The selection restores from `meta?.selection ?? null`.
   2. Undo and redo never change zoom or `fitWidth` (ADR-0003 §7, ARCH §7.3).
      - If the target page is off screen, scroll it into view at the current zoom. Use the stored camera's
        `topPt` when it belongs to that page.
      - If the target page is on screen, the camera does not move.
      - The ADR's brief highlight of the changed bounds is not part of B1b.md item 12. It is out of scope here and
        recorded for V1.
   3. An unlabeled entry (text typing outside `run()`) announces "Undid typing" or "Redid typing". Add the key
      `editor.historyTyping: 'typing'` to B1b's `en.ts` block, an `EngineStrings` member for it, and the
      `engineStrings.ts` builder line. Never announce an empty label.
   4. The `history` on `engine.history` (and the one passed to `ToolContext`, the envs and the extension contexts)
      keeps its type, but routes `undo()` and `redo()` through `engineHistory`. Every caller then gets the
      selection restore, the scroll and the announcement. Test.
7. **Major 5, input routing.**
   1. **Window fallback listeners.** Add window-level `pointermove`, `pointerup` and `pointercancel` listeners.
      - They are active only while a contact is down and act only for ids where `contacts.has(pointerId)`.
      - Deduplicate them against the viewport listeners, and remove them on destroy.
      - Test (unit, plus one E2E): a touch that lifts over EditorChrome ends, and the next two-finger pan works.
   2. **E4 scheduler tokens.** Every contact that is not a palm takes a scheduler token, including `gesture` and
      `pan` contacts. The token is released on lift, cancel, reclassify and reject. Update `router.test.ts` to
      match.
   3. `touchCount()` leaves out ignored (palm) contacts (T4).
   4. A `'reject'` verdict on move reclassifies the contact as a palm (a held contact is rejected) and returns
      `null`.
8. **Minor 7, `pageUnavailable`.** Follow the note's suggested fix:
   - Only drawing or claiming contacts raise `pageUnavailable`.
   - It clears when that page opens or leaves the screen.
   - Failed pages retry, with a bound (for example 3 attempts with backoff). A retry also starts when a new
     drawing contact lands on a failed page or when it becomes current again.
   - Complete the retry assertion in `docs.test.ts`.
9. **Minor 8, purge race and coverage.**
   - Chain the `editor.lastView` cleanup after `stop(...)` settles, and guard `save()` on a stopped mount.
   - Add the two-tab mid-stroke purge E2E (chromium-landscape only).
10. **Minor 9, the first render.** Gate `slotProps` on `status.mounted`, so slot fills never mount against the
    pre-install stub state.
    - `EditorScreen` also re-renders on the engine's `toolSettings` topic.
    - Do not move the installs before `docs.open`.
    - Hiding stub tool buttons in the chrome until mount is B3's (recorded in B3.md).
11. **Minor 10, the short-cancel flake and missing E2E checks.**
    - `drawPenStroke` stamps deterministic timestamps for short strokes, or warms the canvas before timing them.
      Make `[INK-1]` pass reliably under load.
    - `editor-core.spec.ts:7` (the `[INK-1][INK-2][HIST-1]` reload test) failed on webkit-portrait in both of B9's
      CIs: the stroke count stayed 0 for 5 s after the reload. Find out whether the redone stroke was stored before
      the reload (read IndexedDB after the reload, as probe P9 did) or the boot was slow, and record the finding.
      - A lost stroke is a blocker: fix its cause.
      - A slow boot: wait until the editor reports mounted before polling the count.
    - Add the B1b.md E2E checks that are still missing:
      - `[GEST-1]`, `@desktop` middle-drag and wheel scrolling (ruling 5);
      - browser zoom prevented in the editor, while pinch-zoom is left alone in the library;
      - `@layout` at 200% text size;
      - two-tab stroke sync;
      - trace record and replay on `/harness.html`.
    - Run each check only on the projects where it matters:
      - touch and pointer behaviour: webkit-landscape and chromium-landscape;
      - two-tab and harness checks: chromium-landscape;
      - `@layout` and `@desktop` checks: their own projects.
12. **Minor 11.** `engine.destroy()` also destroys the renderer (its highlighter scratch canvas) and empties the
    canvas pool's free list. Add a `pool.destroy()` for this.
13. **Nit 12.** A `?page=` change within the same notebook scrolls the mounted engine to that page instead of
    remounting it, so undo survives. Test.
14. **Nit 13 (optional).** Add one unmocked StrictMode test of `EditorScreen` with `createTestServices`. It checks
    a clean mount and unmount, and that Pen and Undo are disabled in read-only mode.

15. **Ruling 11's finding: WebKit drops an `ops` transaction still open at unload (data loss, blocker).** Your
    probes showed that a reload landing before DocStore's frame-batched commit loses the last op on WebKit: the
    `pagehide` flush issues the `add`, the page unloads 1 to 15 ms later, and the transaction never settles.
    `tx.commit()` does not help; a synchronous `localStorage` write in `pagehide` survives. Fix it in B2 and B2w
    code as a named exception to B1b's paths: `src/storage/docStore.ts`, `src/app/services/createAppServices.ts`,
    their unit tests, and a new `e2e/editor-reload.spec.ts`. ADR-0003 §11 invariant 11 records the design.
    - **Stash.** On `pagehide` and on hidden, right after the synchronous part of `docStore.flush()` (its
      `onBeforeFlush` callbacks and the text-buffer drain), synchronously copy every op not yet committed (the
      in-flight batch, then the pending queue) into `localStorage` under a per-page key: a versioned prefix plus a
      random id per page load. Keep each op's `docId`, `local`, `userEdit` and `at` beside its base64 update, so
      sync treats a recovered op like any other.
    - **Cap and errors.** Stash in queue order and stop at about 1 MB of update bytes. Catch every `localStorage`
      error (quota, security, missing storage): a failed stash is never worse than today.
    - **Saved status.** The stash never makes a change count as saved (invariant 1); the status still waits for
      the `ops` transaction.
    - **Clear.** Once every stashed op has committed (`committedUpToSeq` reaches the stash's highest `seq`),
      remove the page's key. A later stash replaces it.
    - **Recover.** DocStore recovers every key with the prefix, not only its own page's, before any doc opens and
      before compaction or a purge sweep can run: `open()` and those paths await the recovery. Add the ops in one
      `strict` transaction on `ops` and `meta`, raise the `meta` HLC to their highest `at` (`raiseMetaHlcInTx`,
      as compaction does) and `hlc.observe` it, then remove each key only if its value is unchanged (compare and
      remove). Replay is idempotent (invariant 6), so a duplicate of an op that did commit is harmless.
    - **Failures.** A value that does not decode stays in place, untouched (invariant 3). If the recovery
      transaction fails, keep the keys, boot anyway, and retry at the next start.
    - **Purge.** A recovered op for a doc with a purge marker follows invariant 8 like any other un-uploaded local
      op.
    - **Tests.** Unit: round trip with flags, cap and order, quota error, no `localStorage`, compare and remove,
      clear after commit, `open()` waiting for recovery, and the purge case. E2E `e2e/editor-reload.spec.ts` on
      webkit-portrait and chromium-landscape: your deterministic repro (frames blocked, Redo and reload in one
      task). Show in the note that it fails without the fix. Keep `editor-core.spec.ts:7` strict and unchanged.
    - **Out of scope.** `unsavedAfterClose` (the closed-store path) and deferred remote updates stay as they are;
      list them as follow-ups in the note.
    - **Order.** Finish and commit rulings 5 to 10 and 12 to 14 first, and send the coordinator one message with
      that head (B12 may branch from it). Then do ruling 15, then the Stage B checks below.

**Stage B checks.**
- Use changed-file checks while building.
- At the end, merge the integration branch again, then run one full CI, only through the queue (one line):
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5880 -r "$PWD" -c 'timeout 3600 npm run ci'`
- Write the "Stage B" section of the note and send worker_done.

## Stage B2 (re-check fixes, 2026-12-08)

Re-check: section "Stage B re-check (2026-12-08)" of `docs/notes/B1b-rereview.md` (`96bfede` on `Kav-1n/b1b-fix`),
by gemini-4-carbon. Verdict FIX NEEDED: SB-1 (major) and SB-2 (minor). The coordinator accepts both. Rulings 5 to 14
and every other part of ruling 15 stand. gemini-4-carbon re-checks this stage.

16. **SB-1, stale stash ops after a local purge.** Ruling 15's "Purge" bullet assumed the doc's stored state still
    exists, so invariant 8 can save a copy. After a completed local purge it does not: a recovered pre-purge op is a
    headless delta that resurrects a `pg:` doc in `docs` or creates a fragmentary "Recovered ..." notebook. Replace
    that bullet with the following.
    - **Watermarks.** In both purge transactions of `purgeLocalInternal` (notebook and page targets, the existing
      `strict` `['docs', 'ops', 'sync', 'meta']` transaction), record every purged doc id in
      `meta['purge.purgedDocs']`, typed in `src/storage/types.ts` as
      `Record<DocId, { at: HlcTimestamp; notebookId: string; pageId?: string }>`. `at` is the marker's `purgedAt`:
      the notebook entry's for a notebook purge (the `nb:` doc and every owned doc), the page entry's for a page
      purge (with `pageId`). Merge with the stored record and keep the newer `at`.
    - **Filter.** In `commitRecoveredStash`, read the record inside the existing `strict` `['ops', 'meta']`
      transaction and drop each stashed op whose doc has a watermark `w` with `compareHlc(op.at, w.at) <= 0`. A
      `pg:` doc with no watermark of its own is checked against the `nb:` watermark of the notebook its stashed
      updates name (a page created in the stash): decode that doc's stashed updates into a temporary `Y.Doc` and
      read `getMap('meta').get('notebookId')`, as `ensureOrphanPagesByNb` does. Decode only when the record has an
      `nb:` entry.
    - **Consistency.** A dropped op leaves `pendingStashOps`, is never broadcast or emitted and does not raise the
      HLC. Keys are still compare-and-removed as today, so a dropped op is gone for good. An op stamped after the
      purge keeps ruling 15's invariant-8 path, unchanged.
    - **Pruning.** In `reconcilePurges`, remove the entries whose `at` is more than 30 days old (its milliseconds
      against the model clock) and the entries of a notebook or page whose purge marker is void. The sweep already
      runs after the boot recovery has settled; keep it that way.
    - **ADR.** The coordinator amended ADR-0003 invariant 11 to match. Do not edit the ADR.
    - **Tests (unit).** Make the re-check probes permanent: `P_STALE_PURGE_PG` (page-only stash after a notebook
      purge: after the boot sweep no `pg:` data in `docs` or `ops`, nothing resurrected) and `P_STALE_PURGE_NB`
      (notebook and page stash: no "Recovered" notebook, no `nb:` or `pg:` data). Add: a page purge; a page created
      in the stash of a purged notebook; an op stamped after the purge is still committed; both purge kinds write
      the watermark in the purge transaction and a failed purge writes none; pruning by age and by void marker.
      `P_LIVE_TABS` and the pre-sweep invariant-8 "Recovered" test in `docStore.test.ts` (near line 1957) pass
      unchanged. Show in the note that removing the filter makes both probe tests fail.

17. **SB-2, `claimTool` on an unopened page.** In `router.ts` `case 'claimTool'`, call
    `host.ownerAt(c.startX, c.startY, true)` before `host.tool()`. On `null`, do what the `tool === null` branch
    does (route `'ignored'`, release the token, no tool call); `ownerAt` raises `pageUnavailable` and schedules the
    retry. Otherwise set `c.pageId` from the owner before `endPointer`. Unit tests in `router.test.ts`: a promoted
    touch over an unopened page raises `pageUnavailable` once and never calls `onPointerDown`; over an open page
    the tool gets the owner's `pageId`. In the note, drop the "B12: pass `draws` to `host.ownerAt`" follow-up, which
    this ruling does.

**Stage B2 paths and checks.**
- Stage B's paths, plus these named exceptions for ruling 16: `src/storage/purge.ts`, the `meta` record type in
  `src/storage/types.ts`, and purge tests in `src/storage/gcPurgeAndTorture.test.ts` or a new
  `src/storage/purgeWatermarks.test.ts`.
- Use changed-file checks while building (`scripts/check-changed.sh`).
- At the end, merge the integration branch again, then run one full CI, only through the queue (one line):
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5880 -r "$PWD" -c 'timeout 3600 npm run ci'`
  The known webkit-portrait `b2w-boot.spec.ts:451` flake may recur; any other failure needs a fix or a named cause.
- Write a "Stage B2" section in `docs/notes/B1b-fix.md` and send worker_done with the head.

## Rules

- **Who commits.** Commit on your branch; never push. Never edit specs or coordinator-owned docs.
- **Server CPU.** Playwright runs with `--workers=2` and Vitest with at most 2 workers. Heavy runs go only through
  `scripts/ci-slot.sh`.
- **Conflicts.** If a ruling conflicts with B3 or B3s code that has landed in the integration branch, stop and ask
  the coordinator.
