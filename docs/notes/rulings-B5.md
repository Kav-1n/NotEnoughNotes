# Rulings B5 — hand-off note

Task `task_b465937c4ad5` (2026-12-07): apply the coordinator's 19 B5 rulings (`T1`–`T19`) to `docs/task-specs/B5.md`
and write `docs/task-specs/reviews/B5-review.md`. Docs only; no code, no commits (shared worktree).

## Outcome
- **B5.md:** rewritten against "B1b as amended 2026-12-07" with rulings 1–19 applied, every `(coordinator: confirm)`
  and proposal mark removed, and `## Coordinator rulings (2026-12-07)` added at the end (one line per ruling):
  - **T1 (Extensions):** item 5 registers one `EngineExtensionRegistry` factory `text` that owns the controller and
    state, registers every B5 action through `ctx.actions` and removes them in `destroy()`; the tool reaches the
    controller through `textControllerOf(ctx.engine)` (item 10); `TextDeps` drops `actions` and takes `origins` from
    `services.model`'s `ModelContext` (item 20); the idle prefetch starts from the first factory run.
  - **T2 (No `text` topic):** `textStateOf(engine)` read with `useSyncExternalStore`; `actions.changed()` on every
    snapshot change (item 5).
  - **T3 (`ItemEnv`):** `mount(el, item, env)` on B1b's host element (`data-item-id`), `update` on every record
    change, `unmount` on delete, trash, virtualisation and engine destroy (item 4); `pages.itemEnv` gates edit start.
  - **T4 (Editable contract):** item 21 states the router rule for pen, mouse and single-touch downs and their
    `touchstart`, `selectstart`, `contextmenu`, `dragstart`, whatever the tool; the Pencil writes with Scribble inside
    a focused box. Seams notes that B12's ink-tool blur applies outside the box only.
  - **T5:** synced `prefs.textDefaults` read through `parseTextDefaults` (item 16).
  - **T6:** `CreateTextItemInput.content?` takes a prelim fragment only (an integrated one throws a typed error);
    `CreateItemInput` used throughout (items 14, 20; Seams).
  - **T7:** empty new box → `history.discardTop(entry)` when `history.top === entry`, else one `text.discard` step
    (item 6); item 8 and the tests state "no undo and no redo entry".
  - **T8:** the Text tool stays active after an insert (item 10).
  - **T9:** pen taps `'pencil'`, touch and mouse `'gesture'`; `onTap` refuses `'pencil'` (items 10, 12).
  - **T10:** swatch names use B1b's `color.<name>` keys; B5 declares none (items 13, 19).
  - **T11:** `.text-layer` is a sibling of the `role="img"` ink element inside the `role="group"` page (item 21).
  - **T12:** hand-written content table (item 2), static walk (item 3), literal `import()` for the editor and the UI,
    `React.lazy` fills in `src/app/editor/text/**` (item 20), a source scan test, budgets 200 KB / 250 KB gz.
  - **T13:** accepted items kept as written; U1's four keys reused; `text.cannotEdit` added (item 19).
  - **T14:** actions registered per engine; format bar controls invoke them with `source: 'toolbar'` (items 13, 19).
  - **T15:** no heading source and no `renderThumbnail?` (Seams, B4 bullet).
  - **T16:** `onInvalidContent` always passed; `checkFragment` and style `v` above 1 lock the box; a lock check runs
    before any edit; `writeTextStyle` spreads the raw object (items 1, 2, 6, 7); an acceptance line.
  - **T17:** the stop-trigger list (item 6), `camera.reveal` from `handleScrollToSelection` and Tab rules (item 7),
    client-px points and `pages.pageAt` (item 10), `--nen-zoom` (item 11), `camera.toClient` (item 13).
  - **T18:** `capture(item, page)` returns `Y.encodeStateAsUpdate` of a scratch doc; `prepareClone(item, { notebookId,
    registerAsset, payload })` returns a fresh prelim clone per call; `onTap(item, at, ctx, env)`; B4's
    `page.duplicate` uses both (item 14; Seams); an acceptance line.
  - **T19:** author `claude-sonnet-5-5` (high), reviewer `gemini-4-carbon` (high), worktree `..\b5-text`, branch
    `Kav1n/b5-text`, E2E port 5885; every name the rulings introduce is listed under "Wave-1/2 names used".
- **B5-review.md:** created in the B14-review format (`gemini-4-carbon` (high) reviewing `claude-sonnet-5-5` (high) in
  `..\b5-text`, port 5885) with probes for the bundle split, the static renderer, zero loss, capture and clone,
  history, bursts, the editable contract, stop triggers, links, read-only, zoom and keyboard, a11y and boundaries.
- **Verified:** `@tiptap/y-tiptap` in chinook's `node_modules` exports `ySyncPlugin(fragment, { onInvalidContent })`,
  `ySyncPluginKey`, `prosemirrorJSONToYXmlFragment` and `yXmlFragmentToProsemirrorJSON`; `@tiptap/core` exports
  `getSchema`.

## Open issues / follow-ups
- **Burst end vs flush (unresolved):** ADR-0005 §4 and the A4x note end a burst on `docStore.flush()`, but B2 and B2w
  expose no before-flush hook. B5.md ends bursts on 1 s idle, stop, window or tab blur and `pagehide`, and its
  `TextDeps.docStore` has only `gateRemoteApply`. B2w flushes on `hidden` from a listener registered at boot, before
  B5 installs at composition step 4, so the final `markEdited` stamp may land after that flush and wait for the next
  save. Suggested fix: a B2 `DocStore.onBeforeFlush` hook, or a documented listener order.
- **E2E tool coverage for T4:** B3 and B3s build in parallel, so B5's worktree has only B1b's ballpoint and B5's Text
  tool. B5.md tests the router rule with those plus a fake tool; B5-review.md lets the reviewer use fakes for the
  highlighter, eraser and lasso. A post-merge E2E with the real tools belongs to the wave-3a integration check.
- **`TextDeps.origins` name:** B2 is not merged into chinook; on `Kav1n/b2-model-storage`, `src/model/context.ts`
  has `ModelContext.origins: OriginRegistry` with `registerText`. B5's note records the merged name.
- **Lock state in `transform`:** `transform(item, m)` has no fragment access, so "a locked box gets a frame-only
  change" needs a kind-level set of locked item IDs filled by mounted boxes (or a style-only check). An
  implementation detail for the author; B5.md states the behaviour only.
- **Known limitation (T16):** a style field written by a newer client is kept but not adjusted on scale; listed in
  B5.md "Hand-off extras".
- **B12 item 3:** B5.md assumes the coordinator's companion amendment (inside a focused box the Pencil writes with
  Scribble rather than blurring and drawing). B12.md was not edited here.
