VERDICT: FIX NEEDED

# B5 review: typed text boxes (independent reviewer)

- **Commit reviewed:** `d8b64ea` on `Kav-1n/b5-text`. Merge base with `Kav1n/feat-notenoughnotes-ipad-app`: `6b14abe`. Diff: 43 files, +5,577/−0 lines.
- **Reviewer:** Antigravity Gemini 4 Neon (different model family from the builders, claude-opus-5-5 and claude-sonnet-5-5). Review date: 2026-12-08.
- **Scope:** `docs/task-specs/B5.md` (items 1–21, rulings T1–T19, B2 Amendment 7), `docs/notes/server-handoff/handoff-B5-continue.md` (rulings 1–7), `docs/notes/B5.md`, and the final test round (`cb46eb7`, `32f6965`, `d8b64ea`).
- **Method:** Read every changed source, CSS, shared-file and test file; ran the text Vitest suite, production builds + `check:bundle` at both `6b14abe` and `d8b64ea`, and `e2e/b5-text.spec.ts` on `chromium-landscape` and `webkit-landscape`; ran 14 independent probe tests against the real modules (temporary `src/features/text/__probe__*.ts` files, now deleted).

**Summary:** The TipTap lazy split (`liveEditor-*.js` 134.4 kB / 129.6 KiB gz), static renderer (1,000/1,000 fast-check runs match `DOMSerializer`), zero-loss schema locking, capture/clone round-trips, history `captureTimeout: 500`, and editable contract (T4) are solid. **Fixes are needed** for three major issues:
1. **Remote delete during an open typing burst is not voided (data loss):** `stamp()` checks `if (!page.isDeleted(itemId))`, which is already `true` when the remote delete arrives, so `markEdited` never runs and the user keeps typing into a deleted box.
2. **Initial JS (library entry, gzip) jumps +14.6 KB** from **182.9 KB** (`6b14abe`) to **197.5 KB** (`d8b64ea`) — leaving only 2.5 KB below the 200.0 KB budget — because `compose.ts` statically imports `@/features/text` at boot instead of registering it in the lazy `editor` chunk (`src/app/editor/installs.ts`).
3. **WCAG 2.5.7 touch arm-then-tap is broken:** `controller.ts:304` returns early on `e.pointerType === 'touch'` before calling `session.handles?.consumeTap(e)`, so a finger-armed move/resize handle can never be placed by finger tap.

## Commands run (no full CI, per brief)

- **Vitest (text suite):** `npx vitest run src/features/text --maxWorkers=2` → **7 files, 77 passed, 0 failed** (5.37 s).
- **Playwright `chromium-landscape`:** `E2E_PORT=5885 E2E_WORKERS=2 timeout 300 npx playwright test e2e/b5-text.spec.ts --project=chromium-landscape` → **12 passed, 2 skipped** (`@layout` by design), 26.8 s.
- **Playwright `webkit-landscape`:** `nice -n 10 env E2E_PORT=5885 E2E_WORKERS=2 timeout 300 npx playwright test e2e/b5-text.spec.ts --project=webkit-landscape` → **12 passed, 2 skipped**, 56.5 s.
- **Bundle & dist checks (`npm run build && npm run check:bundle && npm run check:dist`):**
  - **Merge base (`6b14abe`):** Initial JS (library entry, gzip) = **182.9 KB** (`<= 200.0 KB`), Editor chunk JS (gzip) = **50.4 KB** (`<= 250.0 KB`), Precache = 4.62 MB (221 files).
  - **HEAD (`d8b64ea`):** Initial JS (library entry, gzip) = **197.5 KB** (`<= 200.0 KB`), Editor chunk JS (gzip) = **48.3 KB** (`<= 250.0 KB`), Precache = 5.07 MB (224 files). `check:dist` passed (228 files, CSP verified).
  - Lazy chunks at HEAD: `liveEditor-7ANICquH.js` = 422.99 kB raw / **134.41 kB gz** (129.63 KiB); `ui-D6Jt5OrE.js` = 7.07 kB raw / **2.63 kB gz**.

## Coordinator decisions

### 1. Unfocused checkbox tap on iPad today
- **Can a user tap a checkbox in an unfocused box on the iPad today?**
  - **By finger (`touch`): No.** Static boxes have `pointer-events: none` ([text.module.css:10](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/text.module.css#L10)), the `text` tool ignores touch ([tool.ts:31](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/tool.ts#L31)), and `ItemKind.onTap` ([kind.ts:261](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/kind.ts#L261)) has **no engine caller yet** (`git grep onTap src/` finds only the type definition in `src/engine/types.ts:717` and B5's implementation).
  - **By Apple Pencil (`pen`): No, by design.** Under ink tools, Pencil draws ink over unfocused boxes (TXT-2); under the Text tool, a Pencil tap calls `text.insertAt` and starts editing; and `tapText` explicitly returns `false` for `ctx.source === 'pencil'` ([kind.ts:199](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/kind.ts#L199), Ruling T9).
- **Which task should wire it?** **B12 + B3s** (not B5): B12's 1-finger tap recogniser invokes `selection.selectAt` with `ctx.point` and `source: 'gesture'`, and B3s's `selection.selectAt` hit-tests items and calls `ItemKind.onTap(item, at, ctx, env)` (`B3s.md` item 3, J11). Note for integration: when the Text tool is active, B12 routes 1-finger taps to `text.insertAt` rather than `selection.selectAt`, so unfocused checkbox taps will work under non-Text tools (ballpoint, lasso, etc.) once B12 and B3s land.
- **Is the missing behaviour a B5 finding?** **No.** B5 implements `onTap` correctly and cannot edit B3s/B12 paths. (The missing assertion in `integration.test.ts:405` is recorded under minor Issue 9.)

### 2. Initial JS bundle budget
- **Merge base (`6b14abe`):** **182.9 KB** gzip.
- **HEAD (`d8b64ea`):** **197.5 KB** gzip (**+14.6 KB** gzip; only 2.5 KB headroom left under the 200.0 KB PRD §7.1 limit).
- **Verdict:** **Major finding (Issue 2)** with a clean split into `src/app/editor/installs.ts` (`installEditor`).

## Probe table

| # | Property | Probe (my own) | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | Bundle split & manifest (T12) | Built at `6b14abe` and `d8b64ea`; scanned all `dist/assets/*.js` for `tiptap`/`prosemirror`/`y-tiptap` and B5 symbols; ran `check:bundle`. | No TipTap/PM in eager chunks; initial JS near base. | Zero TipTap/PM in eager chunks (`liveEditor-*.js` 129.6 KiB gz lazy); **but** all 17 eager B5 modules + `@/ink/color` landed in `index-*.js` (+14.6 KB gz: 182.9 → 197.5 KB). | **DEFECT** (Issue 2) |
| P2 | Source scan fails on static import | Created `src/features/text/__probe__import.ts` importing `@tiptap/core`; ran `pure.test.ts`; deleted file. | Source scan fails. | Failed as expected (`EXIT:1`, matched `@tiptap/core`). | OK (see Issue 9 for `./editor/*`) |
| P3 | Static renderer = `DOMSerializer` | 1,000-run fast-check across all 7 block types, `hardBreak`, `textAlign`, and all 8 marks (including `link`, `textStyle`, `highlight`, `taskList`). | Structurally equal DOM on all 1,000 runs. | 1,000/1,000 matched (only attribute order and static `role="checkbox"`/`aria-checked`/`tabindex="-1"` on `<input>` differ). `git grep` confirms 0 `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`DOMParser` in non-test `src/features/text/`. | OK |
| P4 | Zero loss on invalid nesting (T16) | Built `listItem` directly in root `Y.XmlFragment`; checked `checkFragment`, `startEditing`, announcement, and `Y.encodeStateAsUpdate`. | Locked, refused with `text.cannotEdit`, byte-identical update. | `checkFragment` = `'locked'`, `startEditing` = `false`, announced `text.cannotEdit`, update byte-identical. | OK |
| P5 | Locked `style.v > 1` non-uniform scale | `textTransform(lockedV2Item, [2, 0, 0, 1, 0, 0])`. | Frame change only (no `style`, no `autoWidth`). | Returned `{"frame":...,"autoWidth":false}`. | **DEFECT** (Issue 6) |
| P6 | Remote delete during open burst vs no burst | Real `PageAccessor`: (A) remote delete with no burst; (B) local list edit (opens burst) then `env.page.deleteItem(id, 'remote')`. | (A) stops with 0 writes; (B) burst ends, `markEdited` voids delete (`isDeleted === false`). | (A) OK: stopped, 0 writes. (B) **`stampCalls: 0`, `isDeleted: true`, `stillEditing: true`**. | **DEFECT** (Issue 1) |
| P7 | Touch arm-then-tap (WCAG 2.5.7) | Armed move grip via touch `pointerdown`/`pointerup`, then dispatched touch `pointerdown` at `(250, 260)` on `document.body`. | Box moves to target, handle disarms. | Handle stayed `aria-pressed="true"`, frame unchanged (`x: 61.77`). | **DEFECT** (Issue 3) |
| P8 | Page/item unmount stop trigger (item 6) | Started editing, then called `mount.unmount()`. | Editing stops (`controller.editing() === null`). | `controller.editing()` stayed `{ pageId: 'probe-page', itemId: '...' }`. | **DEFECT** (Issue 4) |
| P9 | `onInvalidContent` mid-session with open burst | Opened burst, then remote tx inserted `new Y.XmlElement('mystery')`. | Stops editing, locks box, no write (`skipStamp = true`). | Stopped editing, **but `page.markEdited` was called once** via `burst.destroy()`. | **DEFECT** (Issue 5) |
| P10 | History counts & `captureTimeout: 500` | Empty new box → stop; styled-then-empty box → stop; 2 `ySyncPluginKey` edits 100 ms apart vs 600 ms apart. | 0 undo/redo; 1 `text.discard`; 100 ms = 1 step; 600 ms = 2 steps. | All matched exactly. | OK |
| P11 | Burst `onBeforeFlush` | Touched burst, fired `onBeforeFlush`, checked `isOpen()` and stamp count, then called `end()`, then touched + `end()`. | 1 stamp on flush, burst stays open, 0 extra stamp on `end()`, +1 after more typing. | Matched exactly (1, open, 1, 2). | OK |
| P12 | Editable contract (T4) | Active tools: `text`, `ballpoint`, plus fake `highlighter`, `eraser`, `lasso`; dispatched pen/mouse/touch `pointerdown`, `touchstart`, `selectstart`, `contextmenu`, `dragstart` inside `[contenteditable="true"]`. | Never `preventDefault`ed or claimed by active tool. | 0 prevented, 0 tool claims across all 5 tools. | OK |
| P13 | Links, read-only (`D4`), capture/clone (T18) | Tested case/whitespace/relative/protocol tricks in `isSafeLinkHref` & `openSafeLink`; read-only `startEditing`/`insertAt`; `captureText` + two `prepareTextClone`s + empty payload rejection. | Safe schemes only, `noopener,noreferrer`; read-only blocked; clones equal, empty rejects. | All matched. | OK |
| P14 | FormatBar colour snapshot | Started editing, called `controller.run({ type: 'color', color: '#C0392B' })`, read `textStateOf(engine).getSnapshot().color`. | Snapshot colour reflects active text colour. | Stayed `'#191820'` (initial box colour). | **DEFECT** (Issue 7) |

## Issues (most severe first)

### 1. [major] Remote delete during an open typing burst is not voided; typing is lost into a deleted box
- **Where:** [controller.ts:202-212](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L202-L212).
- **What is wrong:** When a remote delete arrives for the focused item while a burst is open, `controller.ts:211` calls `burst.end()` so that `page.markEdited(itemId, 'system')` raises `edits[deviceId]` above the remote tombstone and voids the delete (B5.md item 9, Acceptance checklist). However, the `stamp` callback at line 203 guards with `if (!page.isDeleted(itemId))` — which is already `false` because the remote delete has just been applied to the Yjs doc. Consequently `markEdited` is never called, the item stays deleted (`isDeleted === true`), and `controller.editing()` stays non-null while the user keeps typing into a deleted box.
- **Evidence:** Probe P6: `stampCalls: 0`, `isDeleted: true`, `stillEditing: true`. No author test exercises a remote delete during an open burst against a real `PageAccessor`.
- **Suggested fix:** Always call `page.markEdited(itemId, 'system')` inside `stamp()` (or provide a dedicated path when voiding a remote delete) while keeping the `!page.isDeleted(itemId)` guard only around `writeBackSize(session)`. Add an integration test on a real `PageAccessor` asserting `page.isDeleted(itemId) === false` after a remote delete during an open burst, and `true` with 0 writes when no burst is open.

### 2. [major] [ruling] B5 adds +14.6 KB gz to Initial JS (library entry), reaching 197.5 / 200.0 KB
- **Where:** [compose.ts:31](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/app/compose.ts#L31) and [compose.ts:113-122](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/app/compose.ts#L113-L122).
- **What is wrong:** `compose.ts` statically imports `install as installText` from `@/features/text` into the initial entry chunk (`index-*.js`). That pulls all 17 eager B5 modules (`kind`, `controller`, `handles`, `extension`, `burst`, `static/render`, `table`, `content`, `clone`, `measure`, `tool`, `state`, `checklist`, `style`, `link`, `fonts`, `text.module.css`) and hoists `@/ink/color` out of `editor-*.js` into `index-*.js`, even though `installText` only registers editor-only registries (`items`, `tools`, `extensions`) that the Library screen never uses.
- **Evidence:** `npm run check:bundle` at merge base `6b14abe` measures **182.9 KB** initial JS / **50.4 KB** editor chunk; at HEAD `d8b64ea` it measures **197.5 KB** initial JS (**+14.6 KB gz**) / **48.3 KB** editor chunk, leaving only 2.5 KB of headroom under PRD §7.1's 200.0 KB budget.
- **Suggested fix:** Move `installText(...)` from `src/app/compose.ts` into `src/app/editor/installs.ts` (`installEditor(services)`), which already loads inside the lazy `editor` chunk and already exposes every field of `TextDeps` (`services.items`, `services.tools`, `services.extensions`, `services.origins`, `services.docStore`, `services.idle` — [src/app/services/types.ts:41-82](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/app/services/types.ts#L41-L82)). This returns ~14 KB gz from Initial JS to the editor chunk (~62 KB / 250 KB). (Requires coordinator sign-off on shifting B5.md item 20's step-4 placement from `compose.ts` to `installEditor`.)

### 3. [major] WCAG 2.5.7 single-pointer arm-then-tap for Move/Resize fails with finger touch
- **Where:** [controller.ts:303-309](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L303-L309) vs [handles.ts:166,252-264](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/handles.ts#L166).
- **What is wrong:** `handles.ts:166` allows primary touch taps to arm a move or resize handle (`aria-pressed="true"`, announcing `text.handleArmed`). When the user then taps the target location on the page with a finger (`pointerType === 'touch'`), `controller.ts:304` returns early (`if (!session || e.pointerType === 'touch') return;`) before `session.handles?.consumeTap(e)` on line 305 is ever reached. Touch users on iPad cannot complete the single-pointer Move/Resize flow.
- **Evidence:** Probe P7: after arming the move grip via touch, a touch `pointerdown` at `(250, 260)` left `aria-pressed="true"` and `frame.x` unchanged.
- **Suggested fix:** Check `if (!session) return; if (session.handles?.consumeTap(e)) return;` **before** `if (e.pointerType === 'touch') return;`, and ignore `!e.isPrimary` touch events inside `consumeTap`. Add a touch arm-then-tap test.

### 4. [minor] Page/item unmount does not stop editing (missing item-6 stop trigger)
- **Where:** [kind.ts:170-176](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/kind.ts#L170-L176).
- **What is wrong:** B5.md item 6 lists `page unmount` as a stop trigger. When a page is virtualised away or unmounted, `mountText`'s `unmount()` removes `root` and deletes the `BoxHandle` from `boxes`, but never calls `textControllerOf(env.engine)?.stopEditing('page')`. The controller remains in an editing state with a detached live element and open `FormatBar`.
- **Evidence:** Probe P8: calling `mount.unmount()` while editing leaves `controller.editing()` non-null.
- **Suggested fix:** In `kind.ts` `unmount()`, check `const c = textControllerOf(env.engine); const ed = c?.editing(); if (ed?.pageId === env.pageId && ed.itemId === item.id) c.stopEditing('page');`.

### 5. [minor] `stopEditing('invalid', true)` still stamps `markEdited` via `burst.destroy()`, and synchronous `onInvalidContent` during editor creation would leak a live editor
- **Where:** [controller.ts:132-135,236-299](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L132-L135), [burst.ts:87-92](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/burst.ts#L87-L92).
- **What is wrong:** `stopEditing` passes `skipStamp = true` for `'invalid'` to skip `s.burst.end()` at line 132, but line 135 unconditionally calls `s.burst.destroy()`, which calls `end()` → `stampIfDirty()` → `page.markEdited(itemId, 'system')`. In addition, if `onInvalidContent` ever fired synchronously during `mod.createLiveEditor(...)` at line 236, `session` would be set to `null` before `s.editor` is assigned and lines 284–299 would still mount handles and focus the editor.
- **Evidence:** Probe P9: inserting a remote `mystery` element while a burst is open stops editing (`editing: null`) but still calls `page.markEdited` once (`stampCalls: 1`).
- **Suggested fix:** Add `destroy(skipStamp?: boolean)` (or `cancel()`) to `Burst` so `s.burst.destroy(skipStamp)` skips `stampIfDirty()` when `skipStamp` is true; after line 236, if `session !== s`, destroy `s.editor` and return `false`.

### 6. [minor] `textTransform` sets `autoWidth: false` on a locked (`style.v > 1`) box during non-uniform scale
- **Where:** [kind.ts:84,96-99](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/kind.ts#L96-L99).
- **What is wrong:** B5.md item 4 states "A locked box (item 6) gets a `frame` change only." Non-uniform scale sets `autoWidth = false` without checking `!locked`.
- **Evidence:** Probe P5: `textTransform(lockedV2Item, [2, 0, 0, 1, 0, 0])` returns `{"frame":...,"autoWidth":false}`.
- **Suggested fix:** Change `if (text) autoWidth = false;` to `if (text && !locked) autoWidth = false;`.

### 7. [minor] `FormatBar` bypasses `actions.invoke(..., { source: 'toolbar' })`, omits `data-palm-guarded="true"`, and leaves `snap.color` stale
- **Where:** [FormatBar.tsx:152-160,172-310](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/ui/FormatBar.tsx#L152-L160), [controller.ts:92-95](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L92-L95), [liveEditor.ts:93-104](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/editor/liveEditor.ts#L93-L104).
- **What is wrong:**
  1. B5.md item 13 and Ruling T14 specify that FormatBar controls invoke their registered actions with `source: 'toolbar'`; `FormatBar` calls `controller.run(...)`, `controller.setItemStyle(...)`, and `controller.stopEditing('done')` directly (`controller.run` also lacks its own `readOnly()` check).
  2. The bar root lacks `data-palm-guarded="true"` (used by [theme.css:53](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/app/theme/theme.css#L53) to suppress chrome under pen hover/down, B5.md item 13).
  3. Picking a colour swatch applies a `textStyle` mark (`controller.run({ type: 'color', color })`), whereas `snap.color` only reads `item.style.color`, so the swatch indicator and `aria-pressed` never update.
- **Evidence:** Code inspection + Probe P14 (`snap.color` remained `'#191820'` after `controller.run({ type: 'color', color: '#C0392B' })`).
- **Suggested fix:** Route bar clicks through `engine.actions.invoke(id, { screen: 'editor', source: 'toolbar' }, args)`; add `data-palm-guarded="true"` on the bar root; include the active `textStyle` mark colour in `liveEditor.ts`'s `publish()` callback (falling back to box `item.style.color`).

### 8. [minor] `measureText` passes `var(--font-note-*)` to `document.fonts.load()`
- **Where:** [measure.ts:50](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/measure.ts#L50), [style.ts:24-29](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/style.ts#L24-L29).
- **What is wrong:** `doc.fonts?.load(`${style.size}px ${FACE_VAR[style.face]}`)` passes a CSS `var(...)` string (`17px var(--font-note-sans)`). `FontFaceSet.load()` parses a CSS font shorthand without element context, so custom properties are not resolved and cold-loaded fonts are not awaited before `Range.getClientRects()` runs for B7 PDF export.
- **Evidence:** `measure.ts:50` + `style.ts:24-29`.
- **Suggested fix:** Pass `getComputedStyle(root).fontFamily` (after appending `root`) or the concrete `@font-face` family name to `doc.fonts?.load(...)`.

### 9. [minor] Test gaps in author's suite
- [integration.test.ts:405](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/integration.test.ts#L405) invokes `tap(item, at, ctx({}), env)` for the unfocused checkbox path without asserting that `checked` actually toggled to `true` or that 1 undo step was recorded.
- Missing unit tests for: remote delete during an open burst on a real `PageAccessor` (hid Issue 1), touch arm-then-tap (hid Issue 3), page unmount stop trigger (hid Issue 4), invalid nesting (`listItem` in root), and 100 ms vs 600 ms typing undo-step merging.
- [pure.test.ts:83](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/pure.test.ts#L83) source scan checks `@tiptap/*` / `prosemirror-*` / `y-tiptap` / `y-prosemirror`, but does not check static `./editor/*` imports outside `editor/` (B5.md Tests).

### 10. [nit] Minor polish items vs B5.md
- [text.module.css:19-24](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/text.module.css#L19-L24): missing `caret-color: var(--accent-solid)` on `.root[data-editing='true']` (item 11).
- [controller.ts:235](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L235): live textbox `aria-label` is always `t('editor.toolText')` instead of the first line of text with fallback to `editor.toolText` (item 21).
- [TextToolOptions.tsx:40](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/ui/TextToolOptions.tsx#L40): Font Family options render in the UI font rather than each option in its own face (item 16).
- [controller.ts:428-436](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L428-L436): `destroy()` does not unobserve any remaining `locked` fragment listeners.
- [docs/notes/B5.md:39](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/docs/notes/B5.md#L39): stale pre-ruling-2 proposal ("`ItemKind.exportPart` receives no fragment... returns `runs: []`") contradicts Ruling 2 (`cd18101`) at line 8 of the same note.

**Counts:** 0 blockers, **3 major** (1 tagged `[ruling]`), **6 minor**, **1 nit**.

## Deliverables & shared-file audit

- **Allowed paths:** All 43 changed files are within `B5.md` Allowed paths plus the Ruling 2 one-line exception in `src/engine/types.ts` (`ExportEnv.page`). `compose.ts`, `installs.ts`, and `en.ts` changed only in B5's blocks. `en.ts` adds 36 keys, all with `// src:` lines, and redeclares none of U1's (`editor.toolText`, `text.formatDone`, `shortcuts.catTextFormat`, `common.cancel`) or B1b's `color.<name>` keys. No imports from B3, B3s, B4 or B12. No new dependencies.
- **Items 1–21 status:**
  - **Done:** 1 (`style.ts`), 2 (`table.ts`), 3 (`static/render.ts`), 5 (`extension.ts`, `state.ts`), 7 (`editor/`), 8 (history), 10 (`tool.ts`, `insertAt`), 12 (`onTap`, `LinkChip`), 14 (`clone.ts`), 15 (`checklist.ts`), 16 (`TextToolOptions.tsx`, nit 10), 18 (fonts/CSP), 19 (actions/strings/keys), 21 (editable contract/a11y, nit 10).
  - **Partly done (defects above):** 4 (`kind.ts`: Issues 4, 6), 6 (`controller.ts`: Issues 3, 4, 5), 9 (`burst.ts` + `controller.ts`: Issues 1, 5), 11 (`handles.ts` + `controller.ts`: Issue 3, nit 10), 13 (`FormatBar.tsx`: Issue 7), 17 (`measure.ts`: Issue 8), 20 (bundle split: Issue 2).
- **Continuation rulings 1–7:** Rulings 1, 2 (`ExportEnv.page`), 3 (`T` shortcut documented as B12 keymap), 4 (no portrait skips), 5 (finger taps stay with B12), 6, 7 are implemented (with nit 10 on stale line 39 in `docs/notes/B5.md`).

## Proposals and deviations in `docs/notes/B5.md`

- **`FormatBar` calling controller directly (line 40):** Disagree — see Issue 7 (Ruling T14 requires `source: 'toolbar'` through `actions.invoke`).
- **`MeasuredTextRun.font` compat field (line 37):** Agree, harmless bridge to pre-B5 `engine/types.ts`.
- **Stale `exportPart` proposal (line 39):** Superseded by Ruling 2 (`cd18101`); remove from note.
- **Recorded follow-ups (link-chip E2E, unfocused checkbox E2E, `selectTextTool` keyboard workaround):** Agree, all properly scoped to post-B3s/B3 merges.

## Checked and fine

- **TipTap/ProseMirror isolation:** `liveEditor-*.js` (134.4 kB gz) and `ui-*.js` (2.6 kB gz) are lazy dynamic entries; zero TipTap/ProseMirror code in eager chunks; `origins.registerText(ySyncPluginKey)` runs before first edit; `ySyncPlugin` always receives `{ onInvalidContent }`; no `yUndoPlugin`.
- **Static renderer & content builder:** 1,000/1,000 fast-check runs match `DOMSerializer`; no `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`DOMParser` in production code; `buildTextContent` mark-inheritance bug fixed and pinned by property test; `MARK_ORDER` pinned to `getSchema(textExtensions())`.
- **History & `onBeforeFlush`:** 100 ms vs 600 ms typing merge/split verified with real `ySyncPluginKey`; empty new box leaves 0 undo/redo; styled/typed-then-cleared box creates 1 `text.discard` step; `onBeforeFlush` stamps once without ending the burst or double-stamping.
- **Zoom & keyboard E2E:** 44×44 screen-pt handles and 1.5 px inset `box-shadow` frame verified at 25 % and 800 % zoom on both `chromium-landscape` and `webkit-landscape`; caret stays above simulated soft keyboard; axe clean; `.text-layer` outside `role="img"`.
- **Editable contract (T4):** Pen, mouse, single-touch `pointerdown` and `touchstart`/`selectstart`/`contextmenu`/`dragstart` inside `[contenteditable="true"]` are never prevented or claimed across `text`, `ballpoint`, and fake `highlighter`, `eraser`, `lasso` tools.
- **Links & read-only (`D4`):** Only `http:`, `https:`, `mailto:` pass `isSafeLinkHref`; `openSafeLink` passes `noopener,noreferrer`; `onTap` refuses `source: 'pencil'`; read-only blocks edit start, insert, checkbox toggle, and handle edits.

## Unverified

- **H1 real-iPad checks** (no Mac/iPad on this server): writing 10 pt from an unfocused box draws ink; Scribble inside a focused box and indirect Scribble 40–60 pt from static boxes; 3-finger undo HUD; caret and selection handles under `touch-action: none`; WebKit `beforeinput` `historyUndo`/`historyRedo` events; iPad hide-keyboard key stopping edit; hardware vs software keyboard bar placement.
- **Full `npm run ci` on reviewed head `d8b64ea`:** per brief, full CI is run by the coordinator on the merge commit (last full CI was 9/9 on `cfb27b3`, before `cb46eb7` and `32f6965`).


## Re-check (2026-12-08)

VERDICT: PASS

- **Commits reviewed:** `67871c1`, `3097dd0`, `fe68b4b`, `273f6e8`, `fca8743`, and `b6e4258` on `Kav-1n/b5-text`.
- **Reviewer:** Antigravity Gemini 4 Neon. Date: 2026-12-08.
- **Runs:** `npx vitest run src/features/text --maxWorkers=2` → **7 files, 98 passed, 0 failed** (10.25 s). No build or Playwright run from this re-check (worktree shared with the fixer); existing `dist/` and CI log `~/.local/state/NotEnoughNotes/ci-logs/b5-text-20261208-055427.log` inspected directly.
- **CI status:** **Pending.** The fixer just landed `b6e4258` (the remaining ruling 5, 7, 9 and 10 tests plus a real `checklist.ts` undo-origin fix caught by the new ruling 9 test); its note update for `b6e4258`, solo `pwa-shell.spec.ts:424` run, and final queued CI have not landed yet.

### Per-ruling status (`docs/task-specs/reviews/B5-fix.md`)

| Ruling | Evidence (code) | Test | Verdict |
|---|---|---|---|
| 1 Remote delete during open burst | [burst.ts:58-68](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/burst.ts#L58-L68) (`end({ voidDelete })`), [controller.ts:250-268](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L250-L268) (`voidDelete` forces `markEdited`, ordinary stamp keeps `isDeleted` guard; still-deleted stops + announces `text.deletedElsewhere`), [en.ts:685](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/ui/strings/en.ts#L685) | `integration.test.ts` "ruling 1A/1B/1C" on a real `PageAccessor` (`env.page.deleteItem`) | **Done** (see minor R1 on DOM re-attach after void) |
| 2 Bundle split (`installText` → `installEditor`) | [compose.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/app/compose.ts) removes `@/features/text`; [installs.ts:17-29](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/app/editor/installs.ts#L17-L29) registers `installText` in region B5. Existing `dist/.vite/manifest.json` + chunk scan confirm **zero** B5, TipTap/ProseMirror, or `@/ink/color` code in `index-B7BZ_6t_.js`; `index.html` dynamically imports only `src/app/editor/index.tsx`; `editor-BU7fWt2I.js` (62.23 KiB gz) holds B5 eager code and lazy-loads `liveEditor-Bgkq05kY.js` (129.68 KiB gz) and `ui-jtyyssHi.js` (2.86 KiB gz). Initial JS +1.73 KB (`192.1 KB` in CI vs `190.37 KB` on `a2d9329`, `en.ts` strings only) already accepted. | `pure.test.ts` "bundle seam (B5-fix ruling 2)" | **Done** |
| 3 Touch arm-then-tap & WCAG 2.5.2 (up-event) | [controller.ts:378-415](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L378-L415) (`armed()` checked before `touch` early return; places on `pointerup` when `< 10 px` and `< 500 ms`; second pointer or `pointercancel` cancels while keeping handle armed), [handles.ts:258-269](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/handles.ts#L258-L269) (`preventDefault()` without `stopPropagation()`), [types.ts:46](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/types.ts#L46) (`TextSnapshot.handleArmed`) | `integration.test.ts` "ruling 3" (touch/pen/mouse on up, second finger & cancel keep armed) | **Done** |
| 4 Page/item unmount stops editing | [kind.ts:171-180](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/kind.ts#L171-L180) (`unmount()` stops editing with `'page'` for non-deleted items, deferring deleted items to controller's observer) | `integration.test.ts` "ruling 4" | **Done**, with **minor R1** below |
| 5 `'invalid'` no-stamp & sync creation | [burst.ts:101-106](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/burst.ts#L101-L106) (`destroy(skipStamp)`), [controller.ts:183,343-347](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L343-L347) (destroys editor and returns `false` if `session !== s`) | `integration.test.ts` "ruling 5" (mid-session + synchronous creation in `b6e4258`) | **Done** |
| 6 `autoWidth` untouched on locked box | [kind.ts:98](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/kind.ts#L98) (`if (text && !locked) autoWidth = false`) | `units.test.ts` "transforms…" | **Done** |
| 7 FormatBar via registry, palm-guard, mark colour | [FormatBar.tsx](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/ui/FormatBar.tsx) (`controller.invoke` → `ctx.actions.invoke(..., { source: 'toolbar' })`, `data-palm-guarded="true"`), [controller.ts:134-139,301-304,487-492](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L487-L492) (`run` checks `!readOnly()`; `color: markColor ?? boxColor`), [liveEditor.ts:109](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/editor/liveEditor.ts#L109) | `integration.test.ts` "format bar…" + "ruling 7" (`b6e4258`, checks swatch `aria-pressed` & fallback) | **Done** |
| 8 Concrete `FACE_FONT` for `document.fonts.load` | [style.ts:35-40](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/style.ts#L35-L40), [measure.ts:50-52](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/measure.ts#L50-L52) | `pure.test.ts` "font loading names (B5-fix ruling 8)" (verified against `fonts.css` and `tokens.css`) | **Done** |
| 9 Test gaps & `./editor/*` scan | [checklist.ts:23-28](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/checklist.ts#L23-L28) (`b6e4258`: wrapped `toggleTask` in `LOCAL_ORIGIN` so undo tracks unfocused toggles — real bug caught by the new test!), `pure.test.ts` (`./editor/*` scan) | `integration.test.ts` (`b6e4258`): unfocused checkbox toggle + 1 undo step, `listItem` in root locked/refused, 100 ms vs 600 ms undo merge | **Done** |
| 10 Nits (5 items) | [text.module.css:23](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/text.module.css#L23) (`caret-color: var(--accent-solid)`), [controller.ts:71-98,291,539-540](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L71-L98) (`firstLineOf`, `destroy()` cleans `locked` listeners), [FaceRadio.tsx](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/ui/FaceRadio.tsx), `docs/notes/B5.md` stale line removed | `integration.test.ts` (`b6e4258`): live `aria-label`, `destroy()` listener removal, `caret-color` CSS rule | **Done** |

### `pwa-shell.spec.ts:424` (D7 failing flush)
- **Can B5 touch the flush or Reload path here? No.** `pwa-shell.spec.ts:424` runs on the Library screen (`openApp`), never opening the editor route. After Ruling 2 (`67871c1`), zero B5 code is loaded on the Library screen and no `docStore.onBeforeFlush` callback is registered (`createBurst` only runs inside `startEditing`). The single `webkit-landscape` failure in `b5-text-20261208-055427.log` (while `webkit-portrait` and `chromium-landscape` passed) is unrelated to B5. (The fixer's solo re-run result is not yet recorded in `docs/notes/B5.md` as of `b6e4258`.)

### Remaining issues (0 blocker, 0 major, 1 minor, 0 nit)

1. **[minor] Ruling 1B + Ruling 4: after a voided remote delete, `session` stays bound to a detached DOM host**
   - **Where:** [pageView.ts:59-70](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/engine/core/pageView.ts#L59-L70), [kind.ts:171-180](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/kind.ts#L171-L180), [controller.ts:261-267](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b5-text/src/features/text/controller.ts#L261-L267).
   - **What is wrong:** Because `pageView`'s `page.observe` listener is registered before `controller`'s, a remote delete during an open burst causes `pageView.ts:68` (`dropHost` → `host.element.remove()`) to detach `s.handle.host` (containing `s.live` `[contenteditable="true"]` and `s.handles`) from the DOM *before* `controller.ts:262` runs `burst.end({ voidDelete: true })`. Data and typing are preserved (`page.isDeleted(itemId)` flips back to `false` and `pageView` mounts a fresh static host in `.text-layer`), **but** `session` remains attached to the detached old `host`/`live` element (`!s.handle.host.isConnected`), so focus is lost and the user sees a static box plus a stranded `FormatBar` instead of continuing to edit seamlessly.
   - **Suggested fix:** After `burst.end({ voidDelete: true })` in `controller.ts:262-267`, if `!page.isDeleted(itemId)` and `!s.handle.host.isConnected`, re-mount `s.live` and `s.handles` onto the newly mounted `boxHandleOf(ctx.engine, pageId, itemId)` (hiding its static `root` and calling `s.editor?.restoreFocus()`), or restart editing on the remounted item; assert `document.querySelector('.text-layer [contenteditable="true"]') !== null` in the ruling 1B test.
