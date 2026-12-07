Task: the wave-3a companion amendment pass. You share the coordinator's worktree (chinook): never commit, stash, reset
or switch branches. Edit only the files listed under "Files you may edit".

# Wave-3a companion amendments (coordinator, 2026-12-07)

The B3, B3s, B12, B5 and B4 rulings were written against "B1b as amended 2026-12-07", "B2w as amended" and amended
ARCHITECTURE, PRD and ADR text that does not exist yet. Write it now, in one consistent pass, so B1b and B2w build
exactly the seams the wave-3a specs import. Nothing here is new design: every item comes from a ruling.

## Sources, in priority order

Read each source's rulings in full before editing. When two sources disagree, the later one in this list wins; record
every such conflict in your note.
1. B4: `C:\Users\kav1n\.gemini\antigravity-cli\brain\63da7f65-6af1-4dbe-9f36-957ede4e9117\scratch\rulings-B4.md`
   (N1-N12). Another worker is applying them to `docs/task-specs/B4.md` now; do not edit B4.md.
2. B5: `docs/task-specs/B5.md` (its "Coordinator rulings" section and the items it cites) and `scratch\rulings-B5.md`
   (T1-T19).
3. B12: `docs/task-specs/B12.md` rulings section and `scratch\rulings-B12.md` (J1-J18).
4. B3 and B3s: their rulings sections, `scratch\rulings-B3-B3s.md` and `docs/notes/rulings-B3-B3s.md`.
5. B2 Amendments 6 and 7 (below). `scratch\` means the folder named in source 1.

## Checklist (the minimum; add anything else the sources assign to these files)

A. **`docs/task-specs/B1b.md`** (items updated in place, plus a "Coordinator amendments (2026-12-07)" section at the
   end in short numbered lines naming the source ruling) and **`reviews/B1b-review.md`** (a probe for every new seam):
   1. `installs.ts` owner blocks for every wave-3a task, and the stubs `installTools`, `installSelection` (the
      interceptor and `PointerClaim`) and `installGestures`, each returning null until its owner fills it.
   2. The `PalmShield` type; `// B12` marked blocks in `input/router.ts`, `input/gesture.ts` and `input/contacts.ts`;
      `router.setSpacePanActive`; `INPUT_CONFIG` as J1 defines it, including `panSlopPt`; the palm-mirror test.
   3. The `ToolSettingsApi` B3 block; the `toolSettings` and `'gesture'` topics and `emitGesture`; DeviceSettings
      `toolsState`, `lassoFilters` and `edgeProtection`; empty `EngineStrings` owner blocks.
   4. `SlotMap`: `editor.overlay` `{ engine; notebookId; widthClass; hand }`, `editor.toolOptionsPanel`
      `{ toolId; close() }`, `editor.pageIndicator` `{ engine; notebookId; widthClass; hand }` (passed to EditorChrome's
      `pageIndicator` prop) and `editor.columnFooter` `{ engine; notebookId }` (the last child of `.world`).
   5. `toolbarItems.ts` and the EditorChrome binding to U1's shipped props: the B3 rows; `text` → `tool.select:text`;
      `addPage` → `page.insertAfter`; `pageNavigator` → `page.navigatorToggle`; `moreExtraItems` rows
      `page.paperTemplate` and `page.toggleRightMargin` (group `page`) and `help.shortcuts`; every row renders only
      while its action id is registered. The PRD §6.3 shortcut list.
   6. T1: `EngineExtensionRegistry`, `EngineExtension`, `EngineExtensionContext` (exact members as in B5 T1),
      `EngineDeps.extensions`, B1b's `extensions` member in its AppServices owner block, ordering, error handling and
      reverse destroy; `ToolContext.engine`.
   7. T3: `ItemEnv` and one host element per `dom` item with `data-item-id`, in z-order; `pages.itemEnv(pageId)`.
      T18: `ItemKind.capture?` (bytes) and `prepareClone?` with `payload`; `onTap?(…, env)`.
   8. T4 router rules for the focused contenteditable. T11 page structure: `.page` `role="group"` labelled
      `editor.pageLabel`, canvases in a `role="img"` wrapper labelled `editor.pageInkLabel` (new key, B1b's block),
      `.text-layer` beside the wrapper. T10: B1b declares the `color.<name>` keys.
   9. T17 and N2: `ActionContext.point` in client coordinates; `CameraApi.reveal(clientRect, { marginPx? })` and
      `camera.toClient`; `--nen-zoom` on `.world`; `PagesApi.pageAt(clientPt): { pageId; at } | null`,
      `scrollToPage(pageId, { smooth? })` (smooth only without reduced motion) and `invalidateBackground(pageId?)`.
      No new `Engine` methods.
   10. N3, amending item 16: the background registry keeps a stack per kind (newest wins; its `Unsubscribe` restores
       the previous one), and B1b registers its built-in `'template'` factory (and any other built-in background)
       before composition step 4.
   11. `ActionRegistry.changed()`; the action ids B1b itself registers stay as they are.
B. **`docs/task-specs/B2w.md`** and **`reviews/B2w-review.md`**: the empty marked `keys.ts` blocks for B3, B3s, B4,
   B5 and B12 (device keys such as `tools.state`, `toolbar.puckCorner`, `selection.lassoFilters`,
   `pages.navigatorTab`, `pages.customTemplates`, as the sources name them); N5's AppServices registry
   `blobPins { register(provider): Unsubscribe; collect(): Promise<Set<string>> }`, passing `pinned: () =>
   blobPins.collect()` to every GC run; flush on `hidden` and `pagehide` through `docStore.flush()`, which now runs
   `onBeforeFlush` callbacks first (B2 Amendment 7).
C. **`docs/task-specs/_build-common.md`**: the shared-file owner-block rule covering every block above.
D. **`docs/ARCHITECTURE.md`**: §3 (synced `textDefaults`; `PageEntry.bookmarkLabel`); §6.3 (`DocStore.onBeforeFlush`);
   §6.4; §6.5 (extensions, `ItemEnv`, `onTap?(…, env)`, `capture?`, `prepareClone?` with the bytes payload for text,
   the background stack); §6.6 (`changed()`, client-coordinate `point`); §11-§13 as the sources require (TipTap and
   ProseMirror only in a lazy chunk); an amendment-log entry.
E. **`docs/PRD.md`**: §5.4, §5.5 and §5.13 owners; TOOL-1 and TOOL-2 wording; §7.3 page group and ink image wording;
   PAGE-2 unchanged (no rotate); a log entry at the end.
F. **ADRs** (each through its amendments section with a dated entry; never rewrite history silently):
   ADR-0002 §8; ADR-0003 §2 and §9 (`textDefaults` synced, `bookmarkLabel`, toolbar UI state); ADR-0005 §4
   (`onInvalidContent` mandatory, link activation without a hand tool, TipTap as a lazy chunk, a typing burst's
   stamp written from `onBeforeFlush`); ADR-0006 §3 (Space is `view.panHold`, no hand tool), §5 (`point` in client
   coordinates; every new action id: `text.*`, the 12 `page.*` ids from N7, `tool.select:text`, `view.panHold` and
   the B3, B3s and B12 ids; native-input undo inside a focused box) and §11.
G. **Specs**: `B12.md` item 3 (T4: outside the focused box only) and item 9 (`X` is B3's `tool.previous`; B12
   declares no `X` binding); `B3s.md` (T9 tap sources, `CreateItemInput`, T18 capture and `prepareClone` for paste,
   duplicate and Move to page with await-all-then-one-synchronous-run, `onTap` env); `B3.md` (remove the `color.*`
   keys, now B1b's); `B5.md` (`TextDeps.docStore` gains `onBeforeFlush`; before each flush B5 writes any pending
   `markEdited` stamp, without ending the undo group; drop the "unresolved" wording). Keep each spec's rulings
   section and add one dated line per change.
H. **`docs/KNOWN_ISSUES.md`**: `page.rotate90` deferred (backlog); picker templates device-local in v1; B5's
   newer-client style fields kept but not adjusted on scale.

## B2 amendments to reflect

- Amendment 6: `PageEntry.bookmarkLabel?: string` (non-empty, at most 120 UTF-16 code units, LWW);
  `CreatePageInput.bookmarkLabel?`; `PagePatch.bookmarkLabel?: string | null` (`null` or `''` deletes; longer
  throws `RangeError`).
- Amendment 7: `DocStore.onBeforeFlush(cb: () => void): Unsubscribe`; the public `flush()` runs callbacks
  synchronously in registration order before committing, and their writes are part of that flush; the coalescing
  timer does not run them; throws are caught; nested `flush()` joins without recursing.

## Files you may edit

`docs/task-specs/B1b.md`, `reviews/B1b-review.md`, `B2w.md`, `reviews/B2w-review.md`, `_build-common.md`, `B12.md`,
`B3.md`, `B3s.md`, `B5.md`, `docs/ARCHITECTURE.md`, `docs/PRD.md`, `docs/adr/0002-*.md`, `0003-*.md`, `0005-*.md`,
`0006-*.md`, `docs/KNOWN_ISSUES.md`, and your note `docs/notes/amend-w3a.md`. Not B4.md, U1.md, built code or
coordinator-owned files. If a source asks for a U1 code change, list it in the note instead.

## Rules

- Every line 120 characters or less; a blank line before every heading; cite sections, never line numbers; no
  confirm or proposal marks. Use the exact names the wave-3a specs already use; if two specs spell a name
  differently, pick the one in the higher-priority source and fix the other.
- Keep edits surgical: change items in place, do not restructure documents.
- Note (`docs/notes/amend-w3a.md`, short): a table of every amendment (file, section, source ruling), conflicts and
  how you resolved them, and anything you could not apply.

Report with worker_done: each edited file with its new line count, the conflicts, and anything unresolved.
