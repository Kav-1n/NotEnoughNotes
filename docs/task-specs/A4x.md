# A4x — Apply the A4 architecture amendments (coordinator rulings)

Model: claude-opus-5-5 (high). Worktree: the shared coordinator worktree (`--worktree current`). **Do not commit,
stash, reset or switch branches.** Today is 2026-12-06.

## Goal
`docs/notes/A4.md` reviewed ADRs 0001–0007, `docs/ARCHITECTURE.md` and `docs/PRD.md`. Its verdict was **AMEND**, with
16 findings: F1–F6 blockers, F7–F11 major, F12–F15 minor, F16 nit. The coordinator has ruled on every finding (below).
Your job is to apply these rulings to the source-of-truth docs, so the docs stay consistent and no later worker builds
from stale text.

Do not re-open the rulings. If a ruling cannot be applied as written, for example because it contradicts another
accepted section that A4 missed, apply the closest consistent reading. Then list the conflict under **Open questions**
in your note.

## Read first
1. `AGENTS.md` (rules), then `docs/STATUS.md` (where the project stands).
2. `docs/notes/A4.md`, all of it. Its **Proposed amendment** blocks are the default wording.
3. The sections you edit, in `docs/adr/0001…0007-*.md`, `docs/ARCHITECTURE.md` and `docs/PRD.md`.

## Files you may edit
- `docs/adr/0001-platform-and-delivery.md`, `0002-app-architecture-and-ink-engine.md`,
  `0003-document-model-storage-history.md`, `0004-drive-sync-and-auth.md`, `0005-content-libraries.md`,
  `0006-input-gestures-platform-bridge.md`, `0007-testing-quality-ci.md`
- `docs/ARCHITECTURE.md`, `docs/PRD.md`
- `docs/notes/A4x.md` (new; your hand-off note)

Do **not** edit:
- `docs/design/**`. The two `ia.md` nits from F16 go to the D2f task.
- `docs/task-specs/**`. Three drafters are editing specs in parallel.
- `docs/STATUS.md`, `docs/TASKS.md`, `docs/CHECKPOINTS.md`, `docs/MODEL_ROUTING.md` (coordinator-owned).
- anything under `src/`, `scripts/`, or any config file.

## How to amend
- Edit each section in place so it reads as current truth. Do not leave a struck-out old version beside the new one.
- Mark every changed paragraph, table or list as follows. Put the marker directly under the section heading, or
  directly after the changed table:
  `> Amended 2026-12-06 (A4 F<n>): <one-line summary>.` Use one marker per finding per section.
- At the end of each touched ADR, add or extend a `## Amendment log` section. Use one bullet per finding:
  date, finding id, sections changed, and a one-line summary. If the ADR has a status line in its header, append
  `· Amended 2026-12-06 (A4)` to it.
- Make the same marker and log changes to `ARCHITECTURE.md` and `PRD.md`.
- Keep the existing style: terse, numbered sections, TypeScript signatures in backticks, and no marketing language.
- Fix cross-references made stale by your own edits. Use section numbers, not line numbers.
- Keep line numbers out of the docs, because they go stale.

## Rulings

### F1 — `Y.UndoManager` origin, and text origins without importing y-tiptap. ACCEPT, MODIFIED
ADR-0003 §4 and ARCHITECTURE §6.2 and §6.3.
1. **Origins table.** Add a row: the origin is the `Y.UndoManager` instance, set by `undo()` and `redo()` on a
   per-doc manager. It is persisted to `ops` (`local: true`, `userEdit: true`) and uploaded. Note that
   `UndoManager.clear()` does not transact.
2. **Origin registry, in place of a compose-time set.** `model` exports a pure `createOriginRegistry()`.
   - `app/compose` creates one registry and passes it to `createDocStore({ …, origins })` and to `pageOf(doc, { origins })`.
   - `features/text` calls `origins.registerText(ySyncPluginKey)` when its lazy chunk loads, before any text box
     mounts. This keeps `@tiptap/y-tiptap` out of `model`, `storage` and the initial Library chunk.
   - The registry also adds the key to the `trackedOrigins` of every attached per-doc `Y.UndoManager`, so typing is
     undoable.
3. **Persist by default.** `DocStore` persists **every** transaction whose origin is not a known non-persisted kind:
   `remote`, `tab` and `load`. An unknown or unregistered origin is persisted as `local: true, userEdit: true`. A
   missed registration may lose coalescing, but it can never lose data. State this as an invariant.
4. **Classification.** `OriginKind` classification:
   - `instanceof Y.UndoManager` → `'local'`;
   - a registered text origin → `'text'`;
   - any other unknown origin → `'local'`.
5. **Coalescing.** Updates from registered text origins may be coalesced in memory for up to 250 ms
   (`mergeUpdatesV2`). While any update is queued or coalescing, `status()` is `'saving'`. `flush()` flushes the
   coalescing buffers into the `ops` transaction immediately.
6. **ADR-0002 §2.** Restate that `model` and `storage` never import `@tiptap/*`.

### F2 — `'seed'` origin, `userEdit`, HLC timestamps, monotonic split compaction. ACCEPT, CLARIFIED
ADR-0003 §4 and §5, ADR-0004 §5 and §10, ARCHITECTURE §5 and §6.3.
1. **New origin `'seed'`.** It is used for the frozen pre-built Welcome update.
   - Not undoable.
   - Persisted with `local: false, userEdit: false`.
   - It never makes a doc dirty for push and never advances `lastLocalAt`.
   - Every device applies the identical frozen seed bytes, so Yjs deduplicates them. The seed structs reach Drive only
     inside a snapshot or full-state upload made for another reason. State this explicitly.
2. **`ops.userEdit: boolean`.**
   - `true` for: `'local'`, registered text origins, `Y.UndoManager`, unknown origins (F1.3), and audio segment
     commits.
   - `false` for: `'seed'`, `'system'` (migrations and repairs, which stay `local: true` and are uploaded), and
     `'remote'`.
   - `lastLocalAt` advances only on `userEdit: true` ops.
3. **Full `HlcTimestamp`.** `ops.at` and `sync.lastLocalAt` store the full `HlcTimestamp` (`{ ms, counter }`). The
   ARCHITECTURE §6.3 signature becomes `lastLocalAt(docId): Promise<HlcTimestamp | null>`. Every comparison uses
   `compareHlc`.
4. **Compaction in three steps:**
   - (a) a `readonly` read of `docs[docId]` plus `ops` up to `maxOpId`;
   - (b) a yieldable merge and GC on a scratch `Y.Doc({ gc: true })` in `compaction`-lane slices;
   - (c) a short `readwrite` transaction on `['docs','ops','sync']` that:
     - writes `docs[docId]`;
     - deletes only the ops for that `docId` with `id <= maxOpId`;
     - sets `compactedLocalThrough = max(existing, maxLocalOpIdInBatch)`;
     - sets `lastLocalAt = maxHlc(existing, maxUserEditAtInBatch)`.

     Neither field is ever cleared or lowered. A batch with no local or user ops leaves both unchanged.
5. **Welcome seeding.** ARCHITECTURE §5 boot uses origin `'seed'` for Welcome seeding.

### F3 — Item tombstones, so a concurrent edit beats a delete. ACCEPT, MODIFIED
ADR-0003 §2 (`pg:<pageId>`), ADR-0005 §4, ADR-0004 §7.8, ARCHITECTURE §6.2.
1. **Scope.** Applies to **every** entry in `items` (text, image and future kinds), so the semantics are uniform.
   Strokes are unchanged: an edit replaces the whole entry, so edit already wins.
2. **Schema.** Each item `Y.Map` gets:
   - `edits: Y.Map<deviceId, HlcTimestamp>`, set to `hlc.now()` whenever this device changes the item's frame,
     style, crop or content;
   - optional `deleted?: { at: HlcTimestamp; seen: Record<deviceId, HlcTimestamp> }`.

   Deleting an item sets `deleted = { at: hlc.now(), seen: edits.toJSON() }`. It keeps the key and does not clear the
   content. An item is deleted iff `deleted` exists and `compareHlc(deleted.seen[dev], ts) >= 0` for every
   `[dev, ts]` in `edits`. An edit on another device voids the delete deterministically on every device: edit wins.
   Undoing a delete reverts `deleted` in one step.
3. **Hard delete.** A causally deleted item may be removed with `items.delete(itemId)` only when both hold:
   - `deleted.at.ms` is more than 30 days older than the wall clock;
   - the page has no pending local ops.

   Accessors and `itemsOf`-style iteration skip deleted items. A restored item (one whose delete was voided)
   reappears with all of its content.
4. **`features/text`.**
   - Updates `edits[deviceId]` once per typing burst.
   - If a remote update causally deletes the focused box, TipTap blurs and unmounts cleanly without writing a blur
     transaction. Typed text that is still unflushed is committed first.
5. **ADR-0004 §7.8 text guard.** `applyRemote` for a loaded page doc that has a focused text box is deferred while:
   - `isComposing` is true; or
   - less than 150 ms has passed since the last keystroke.

   The deferral is capped at 2 s, so sync never stalls.

### F4 — Snapshot skipping, purge sync state, reconciliation sweep. ACCEPT
ADR-0004 §3, §5, §8 and §10, and ADR-0003 §10.
1. **Skipping bullet.** Replace it with A4's four-condition rule:
   - (1) covers plus supersedes is non-empty;
   - (2) the header lacks `forceApply: true`;
   - (3) the device has local `docs` or `ops` for the doc;
   - (4) every id is in `sync[docId].applied`.

   Recovery snapshots and **Use a new folder** snapshots set `forceApply: true`. Add `forceApply?: true` to the
   snapshot header schema.
2. **Local purge** deletes `sync[docId]` together with `docs` and `ops`. If the editor for that notebook is open, it
   closes or navigates away first.
3. **Remote purge** runs as an idempotent reconciliation sweep, triggered on every pull and at boot. It covers every
   `lib`/`nb:` entry that has a valid `purgedAt` but still has local `docs` or `ops`.
   - It writes **"Recovered <title>"** with `recoveredFrom: oldId` in `lib`, so a crash cannot create duplicate
     copies.
   - That write commits through `DocStore` **before** the old `docs`, `ops` and `sync` are deleted.
   - The recovery check uses `lastLocalAt` (F2) as `HlcTimestamp`.

### F5 — Visible-tab sync leadership and the committed broadcast. ACCEPT
ADR-0004 §12, ADR-0003 §5, ARCHITECTURE §6.3 and §7.11. Use A4's wording:
- Only a visible tab holds `nen-sync` continuously.
- When the leader is hidden, it flushes, makes one push attempt bounded to 4 s, then releases the lock.
- A hidden tab acquires the lock only for its push-on-hide.
- `DocStore` broadcasts `{ type: 'committed', docIds, local }` on `nen-docs` after every ops commit. The leader then
  starts its 4 s push timer for local commits made in sibling tabs.
- Add the message type wherever the `nen-docs` message union is defined.

### F6 — TypeScript projects and rbush typing. ACCEPT, rbush decided
ADR-0007 §2, ADR-0002 §2, ADR-0005 §1.
1. **ADR-0007 §2.**
   - No `composite` and no root `references`.
   - `tsconfig.json` is a plain IDE config that extends `tsconfig.app.json` and covers all of `src`.
   - `scripts/typecheck.ts` runs `tsc --noEmit -p` on each of the four configs independently.
   - Imports may pull in files from other folders, and those files are type-checked under the importing config. For
     example, worker-reachable code is checked against the WebWorker lib.
   - B0 is applying this fix now.
2. **ADR-0002 §2.** `workers` may import only:
   - `features/<x>/worker.ts`, never `features/<x>/index.ts`;
   - `ink`;
   - the worker-safe `lib` modules `lib/pure`, `lib/ids` and `lib/sha256`.

   ESLint enforces this.
3. **ADR-0005 §1.** `rbush@4.0.1` ships **no** type declarations.
   - B1b adds a checked-in ambient declaration at `src/engine/rbush.d.ts`. It must match the installed `rbush` source
     API, and a type-level test or usage test must cover it.
   - `@types/rbush` stays banned.
   - Change the table cell to `MIT (typed via src/engine/rbush.d.ts, B1b)`.

### F7 — Event-driven `NotebookHistory`, cancellable groups, SHP-1 two-step undo. ACCEPT
ADR-0003 §7, ARCHITECTURE §6.2, ADR-0006 §4. Use A4's proposals in full:
1. **History entries.** Entries are `{ steps: Array<{ docId, count }>, label, meta }`, driven by `stack-item-added`
   and `stack-item-updated`.
   - An unwrapped text-origin `stack-item-added` pushes a one-step entry.
   - Any new addition clears every attached redo stack.
   - A no-op `run()` pushes nothing.
2. **Groups.** `history.group(label)` returns `{ run(fn), end(meta?), cancel() }`.
   - The group accumulates counts across batches, whatever the elapsed time.
   - `cancel()` undoes every accumulated step and clears the redo stacks.
   - An active group sets a busy lock: local input and typing are blocked, but remote apply is still allowed. This lock
     is separate from `isReadOnly`.
3. **SHP-1 snap.** When a draw-and-hold stroke snaps to a shape:
   - the raw stroke commits in one `history.run`;
   - the shape then replaces it, under the same `strokeId`, in a second `history.run`.

   The result is two-step undo.

### F8 — Owners. ACCEPT
1. **ADR-0003 Consequences.** Remove `ink/codec` from B2. B1a owns the codec. B2's `PageAccessor` stores and returns
   raw `Uint8Array` stroke records and imports nothing from `src/ink`.
2. **ARCHITECTURE §2, `ink/**` note.** Change it to: "B1a owns all pure ink math (pens, erasers, shapes, lasso, codec
   v1, colour); B12 adds `ink/scribble.ts`."
3. **Remove every remaining owner `B1`.** Replace it in:
   - PRD §5.3 and §7.1;
   - ADR-0002 follow-ups;
   - ADR-0006 follow-ups;
   - ADR-0007 follow-ups.

   Use A4's split exactly:
   - INK-1: B1a, B1b, B3.
   - INK-2: B1a, B1b, B3.
   - INK-3: B1a, B1b, B3.
   - INK-5: B1a, B3.
   - INK-6: B12.
   - INK-9: B1b and B12.
   - The tile LRU unit test: B1b.

   In each case, B3 or B12 owns the P0 end-to-end completion. Search all seven ADRs, ARCHITECTURE and PRD for
   `B1` with no letter after it, and fix every hit.

### F9 — PDF export size and fonts. ACCEPT
1. **PRD PDF-2.** Change the budget to ≤ 180 KB per 1,000 variable-width strokes (≤ 60 KB per 1,000 uniform-width
   strokes).
2. **ADR-0005 §3, outline export.**
   - Simplify outlines with ε = 0.15 pt.
   - Round coordinates to 0.1 pt.
   - Group strokes into Flate content streams that share `ExtGState` dictionaries.
   - Never call `page.drawSvgPath` per stroke.
3. **ADR-0005 §3, export fonts.** Use WOFF2, which `@pdf-lib/fontkit@1.1.1` decodes and the existing `**/*.woff2`
   precache covers. If WOFF1 is ever needed, use `globIgnores` for KaTeX files rather than dropping `.woff` from
   `globPatterns`.

### F10 — Scheduler. ACCEPT
ARCHITECTURE §4, §5 and §6.1, and ADR-0006 §1–§2 where they mention contact signalling.
1. **Contact tokens.** `beginContact(): Unsubscribe` replaces `contactStarted()`/`contactEnded()`. The release is
   idempotent. Contacts are released on:
   - palm reclassification;
   - `pointerup` or `pointercancel`;
   - `engine.destroy()`, `blur` and `hidden`.
2. **Lane order.** Move `sync` ahead of `prefetch` and `thumbnails`; the target order is
   `visible | compaction | sync | prefetch | thumbnails | indexing`. Keep any other lanes in their current relative
   order.
3. **Starvation bound.** A non-`visible` lane that has waited more than 2,000 ms of quiet time gets one 8 ms slice.
4. **Thumbnails.** Debounce page thumbnail regeneration by at least 1,000 ms.
5. **Push-on-hide.** Push-on-hide (flush plus building the payload) runs directly, not through the scheduler.

### F11 — Boundaries, lazy features, `ExportItem`, DAG edges. ACCEPT, MODIFIED
1. **ADR-0002 §7, ink colours.** Keep the curated palette, Okabe-Ito pairs, highlighter pairs and the adaptive rule as
   pure constants in `src/ink/color.ts`. B1a owns them, and `src/ink/color.test.ts` checks exact parity against
   `docs/design/tokens.json`. Do **not** generate a separate `lib/pure/inkTokens.ts`.
2. **ARCHITECTURE §5 and §6.7, lazy features.**
   - `app/compose` passes `createWorker: () => Worker` factories into `install(deps)`.
   - `features/<x>/index.ts` is a thin descriptor that loads heavy code lazily with `import()`.
   - `engine` and the built-in tools load with the lazy editor route chunk. This keeps Library JS within its
     200 KB gz budget.
3. **ARCHITECTURE §6.5, export types.** Define `ExportItem` exactly as A4 proposes and add an `ExportEnv` type.
   `ExportEnv` must carry only what exporters need, for example a blob reader and font bytes. Do not invent anything
   beyond what ADR-0005 §3 implies; mark any field you add as *(proposed)*.
4. **ARCHITECTURE §12, DAG.**
   - Add the edges `B5 → B7`, `B9 → B7`, `B9 → B10`, `B11 → B13` and `B12 → B13`.
   - B13 renders a `SettingsSlot`, and B10 fills that slot for the handwriting model card.
   - Update the wave table if one exists.

### F12 — `persist()` timing. ACCEPT
ADR-0003 §5: request persistent storage asynchronously at app launch, after first render, and again from Settings.

### F13 — Clock skew. ACCEPT
1. **ADR-0003 §1, HLC cap.** Cap `hlc.observe(remote)` at `now + 24 h`. A remote timestamp further ahead never
   advances the device HLC.
2. **ADR-0003 §10, Trash purge.** The 30-day Trash purge uses the wall clock: `clock.now() - deletedAt.ms >= 30 d`,
   and only when `deletedAt.ms <= clock.now()`.
3. **ADR-0004 §8, snapshot age.** The ≥ 24 h snapshot age comes from Drive `createdTime` and the response `Date`
   header, not from `header.at`.
4. **ADR-0004 §6.4, checksum mismatch.** Re-uploading after a checksum mismatch uses a **new** file id from `idPool`
   and updates `pending.fileId`.

### F14 — Auth redirect, import guards, ORT files. ACCEPT
1. **ADR-0004 §13.1 and ARCHITECTURE §5, auth redirect.**
   - `completeAuthRedirect` is purely local. It first runs `replaceState` to a validated `#/…` route, then stores
     `{ accessToken, expiresAt, scopes, verified: false }`.
   - `AuthProvider` verifies userinfo and `binding.sub` asynchronously, before `SyncEngine` is enabled.
   - `index.html` has a referrer meta tag with the value `no-referrer`. B0 is adding it.
2. **ADR-0003 §10, `.nen` and `.nenbackup` import guards.** The import rejects all of the following before
   allocating memory:
   - unknown entry paths;
   - a `manifest.json` larger than 4 MiB;
   - any `.ybin` larger than 64 MiB;
   - a total uncompressed size above the manifest declaration or above 512 MiB.
3. **ADR-0005 §6, ORT files.** For P0, ship only `ort-wasm-simd-threaded.{wasm,mjs}`. Any later WebGPU build is
   chunked with the same ≤ 20 MB splitter used for model weights.

### F15 — Minor engine and storage fixes. ACCEPT
Apply A4's four items as written, to ADR-0002 §6, ADR-0003 §4 and §10, and ADR-0006 §1 and §5:
1. the `Path2D` cache and the shared 512² highlighter scratch canvas;
2. deduplicating `open`, and serializing `applyRemote` after `open`;
3. `recordingId` preserved on copy-with-new-ids;
4. one-finger selection passing through the palm shield, and `Action.icon: string`.

### F16 — Editorial. ACCEPT (part)
1. **ARCHITECTURE §6.3.** Fix the draft sentence so it reads "Local blob GC runs in the compaction lane."
2. **ADR-0001.** Promote decision items 1–6 to `### 1.` … `### 6.` subheadings, without changing their text.
3. The `ia.md` items are **not** yours; D2f handles them.
4. The U1 scope note is **not** yours; the coordinator adds it to the U1 spec.

### Additional coordinator items. Apply these too.
1. **ADR-0004 §14 clarification.** This comes from D2f ruling R3.
   - The six states are unchanged.
   - Per-notebook problems (quarantined or read-only, because of a newer schema) appear as badges on that notebook's
     card and row, plus one problem row in the sync popover. They are never a seventh global state.
   - Also record that announcements are polite only.
2. **PRD SYNC-3.** List the indicator states as Off, Syncing, Synced, Offline, Reconnect and Error, matching
   ADR-0004 §14.
3. **ARCHITECTURE §13 open items.**
   - Remove the items these amendments resolve.
   - Add A4's five **Unverified** items, each with the task that must verify it: Q1, H1, B5, SP1/B11/B15 or B7.

## Verify before you finish
- Search the seven ADRs, `ARCHITECTURE.md` and `PRD.md` for each of the following, and confirm that each search
  returns 0 hits:
  - the standalone owner `\bB1\b`;
  - `contactStarted`;
  - `composite`, except where the text says it is not used;
  - `Promise<number | null>` for `lastLocalAt`;
  - `50 KB per 1,000`;
  - `when the first notebook is created`.
- Every finding F1–F15 and each additional item has at least one marker in the docs, and each touched doc has an
  amendment log entry.
- Search for each changed term to confirm the docs do not contradict each other. For example, the lane order is the
  same in ARCHITECTURE §4 and §6.1, and the origins and `userEdit` rules are the same in ADR-0003 and
  ARCHITECTURE §6.2 and §6.3.
- Run `git diff --stat`. Only the allowed files may change.

## Hand-off note `docs/notes/A4x.md`
Write it with these sections:
- **Outcome**;
- **Per-finding table**: finding, files and sections changed, ruling applied verbatim or adapted (and why);
- **Searches run, with results**;
- **Open questions**, if any;
- **Follow-ups for build specs**. This covers anything B1a, B2, U1, B1b, B3, B9, B11 or B12 specs must now say.

Then send `worker_done` with a three-line summary.
