# A4x — A4 architecture amendments applied

- **Task:** A4x · **Date:** 2026-12-06 · **Worktree:** shared coordinator worktree (nothing committed)
- **Inputs:** `docs/task-specs/A4x.md` (rulings), `docs/notes/A4.md` (findings and proposed wording)

## Outcome
Every coordinator ruling (F1–F16 and additional items 1–3) is applied in place to ADR-0001…0007, `ARCHITECTURE.md`
and `PRD.md`. Each changed section has a `> Amended 2026-12-06 (A4 F<n>): …` marker (`A4 additional <n>` for the
three extra items). Each touched doc has `· Amended 2026-12-06 (A4)` on its status line and an `## Amendment log`.
F16 items 3–4 (`ia.md`, U1 scope note) were out of scope as ruled and are not touched. No file outside the
allowed list changed.

## Per-finding table
| Finding | Files and sections changed | Applied |
|---|---|---|
| F1 `Y.UndoManager` origin, origin registry, persist by default | ADR-0002 §2; ADR-0003 §4 (origin rows, registry, classification, coalescing), §7, §11.9; ADR-0005 §4; ARCH Exec summary, §5, §6.2 (`OriginRegistry`, `createOriginRegistry()`, `pageOf(doc, { origins })`), §6.3, §9 (D9) | Verbatim. Registry members `registerText`, `classify`, `attach` are my starting names (ARCH §6 lets B2 rename). |
| F2 `seed` origin, `userEdit`, HLC `lastLocalAt`, monotonic compaction | ADR-0003 §1, §4, §5, §11.10; ADR-0004 §5, §6, §10, Consequences; ARCH §5, §6.2, §6.3, §7.3, §7.6, §7.10, §9 (D10) | Adapted: added an `audio` origin for recording segment commits (see Open questions 1); added a guard to compaction step (c) (Open questions 2). |
| F3 item tombstones, text guard | ADR-0003 §2; ADR-0004 §7.8; ADR-0005 §4; ARCH §6.2, §4, §7.4 | Verbatim. |
| F4 four-condition skipping, purge sync state, reconciliation sweep | ADR-0003 §2, §10; ADR-0004 §3, §4 (`forceApply?: true` header), §5, §7.9 (new), §8, §10, Consequences; ARCH §7.6 (flowchart rewritten) | Verbatim. ADR-0004 §7.9 is a new numbered item so pulls name the sweep. |
| F5 visible-tab leadership, `committed` broadcast | ADR-0003 §5; ADR-0004 §6, §12, Consequences; ARCH §5, §6.3 (`DocsMessage` union), §7.1, §7.11 | Verbatim. `DocsMessage` 'update' member shape is a starting signature. |
| F6 TS projects, workers imports, rbush typing | ADR-0007 §2; ADR-0002 §2; ADR-0005 §1; ARCH §2 | Verbatim. |
| F7 event-driven history, cancellable groups, SHP-1 | ADR-0003 §7; ADR-0006 §4; ARCH §6.2 (`createNotebookHistory({ docs, origins })`, `busy`, group `{ run, end, cancel }`), §7.3 | Verbatim. |
| F8 owners | ADR-0002 Consequences; ADR-0003 Consequences; ADR-0006 Consequences; ADR-0007 §9, Consequences; ARCH §2; PRD §5.3, §7.1 | Verbatim (A4's split). Owner choices A4 left open: ADR-0002 §8 transform measure → B3; ADR-0006 hover preview and draw-and-hold → B3; contact tokens → B1b. |
| F9 PDF size and fonts | PRD PDF-2; ADR-0005 §3, §4 (KaTeX glob sentence) | Verbatim. |
| F10 scheduler | ADR-0002 §3; ADR-0006 §1, §2; ADR-0004 §6 (push-on-hide); ARCH Exec summary, §4, §5, §6.1, §7.1 | Adapted: ADR-0002 §3 and ADR-0004 §6 were not named by the ruling but carried the old lane order / push-on-hide path, so they were amended for consistency. |
| F11 colour constants, lazy features, `ExportItem`, DAG | ADR-0002 §7; ARCH §5, §6.5, §6.7, §12 | Verbatim for `ExportItem`. `ExportEnv` has two fields marked *(proposed)*: `readBlob`, `fontBytes`. `Frame`/`NormRect` point at ADR-0003 §2; `MeasuredTextRun` fields are left to B5 with B7. Wave table unchanged: every new predecessor is in an earlier wave (stated in §12). |
| F12 `persist()` timing | ADR-0003 §5; PRD SYNC-1 | Verbatim. |
| F13 clock skew | ADR-0003 §1 (HLC observe cap), §10 (wall-clock purge); ADR-0004 §6.4, §8; ARCH §7.5, §7.6 | Verbatim. |
| F14 auth redirect, import guards, ORT files | ADR-0004 §13.1; ADR-0003 §10; ADR-0005 §6; ARCH §5, §6.8 | Verbatim. |
| F15 Path2D cache, open dedupe, `recordingId`, palm shield, `icon` | ADR-0002 §6; ADR-0003 §4, §10; ADR-0006 §1, §5 (`icon?: string`) | Verbatim. |
| F16 editorial | ARCH §6.3 (blob GC sentence); ADR-0001 decision items → `### 1.`…`### 6.` | Items 1–2 verbatim; 3–4 not mine. |
| Additional 1 ADR-0004 §14 | ADR-0004 §14 (removed "quarantined files" from the error row; badges + one popover row; polite announcements only); ARCH §8 | Verbatim. |
| Additional 2 PRD SYNC-3 | PRD SYNC-3 | Verbatim (Off, Syncing, Synced, Offline, Reconnect, Error). |
| Additional 3 ARCH §13 | ARCH §13 | Removed "yielding imports as one undo step" (resolved by ADR-0003 §7 groups). Merged A4's five unverified items into the palm, 120 Hz and `drive.file` rows; added Scribble/system gestures (B5, H1) and pdf.js `new Function` probe (B7). |

## Searches run, with results
Over the seven ADRs, `ARCHITECTURE.md` and `PRD.md` (`Select-String`, case-sensitive):
- `\bB1\b`: 0 (markers and logs reworded to "the retired single ink owner").
- `contactStarted`, `contactEnded`: 0.
- `composite`: only ADR-0007 §2 ("not composite", marker, log) and unrelated "composited" (highlighter, PRD image test).
- `Promise<number | null>`: 0. `50 KB per 1,000`: 0. `when the first notebook is created`: 0.
- `quarantined files`: 0. `IconName`: 0. `lib/pure/inkTokens`: 1 (ADR-0002 §7 "No `lib/pure/inkTokens.ts` is generated").
- `origin \`system\``: 2, both correct (recording creation, migrations). `HLC ms`: 1 (ADR-0003 codec `createdAt` layout, correct).
- Markers: F1 10, F2 15, F3 6, F4 10, F5 8, F6 4, F7 4, F8 10, F9 3, F10 9, F11 5, F12 2, F13 6, F14 5, F15 6, F16 2,
  additional 1: 2, additional 2: 1, additional 3: 1.
- All nine docs: `## Amendment log` present, status suffix present.
- Lane order `visible | compaction | sync | prefetch | thumbnails | indexing`: same in ARCH Exec summary, §4, §6.1
  (`Lane` type) and ADR-0002 §3.
- Origins and `userEdit`: ADR-0003 §4 table and bullets, ARCH §6.2 `OriginKind`, ARCH §6.3 and ADR-0004 §5 agree
  (`true`: local, text, `Y.UndoManager`, unknown, audio; `false`: seed, system, remote).
- `git diff --stat`: only the nine allowed docs modified (+848/−277); `git diff --check` clean except the PRD status
  line's original trailing two-space hard break. `docs/task-specs/U1.md` is untracked but not mine.

## Open questions
1. **`audio` origin.** The ruling sets `userEdit: true` for audio segment commits but `false` for `system`, and
   segments were committed with origin `system`. I added an `audio` origin (not undoable, persisted `local: true`,
   `userEdit: true`, uploaded) to ADR-0003 §4, ARCH §6.2 and §7.10. Creating a recording stays `system`, so it does not
   advance `lastLocalAt`; segments do.
2. **Compaction step (c) guard.** ADR-0003 §4 step (c) aborts and retries if `docs[docId]` changed since step (a) (a
   sibling tab compacted meanwhile). The ruling did not say this, but without it the three-step split could overwrite
   a newer state. Please confirm.
3. **`model` may import `ink`.** ADR-0002 §2 still allows `model → ink`, while F8 says B2's `PageAccessor` imports
   nothing from `src/ink`. I left the allowance (and the ARCH §2 mermaid edge) because it is permissive; B2 simply
   does not use it. Remove it if the rule should be enforced by lint.
4. **Sections amended beyond the ruling's list** for consistency: ADR-0002 §3 (lane order, contact tokens), ADR-0004
   §6 (push-on-hide outside the scheduler), ADR-0006 §1–§2 (no contact signalling existed; added Contact tokens and
   reclassification bullets).
5. **Starting signatures I chose:** `OriginRegistry { registerText, classify, attach }`, `DocsMessage`,
   `ExportEnv { readBlob, fontBytes }` (*proposed*). `subscribeCommitted` fires for own and sibling-tab commits.

## Follow-ups for build specs
- **B1a:** owns all pure ink math including codec v1 and `src/ink/color.ts` constants with `color.test.ts` exact parity
  against `docs/design/tokens.json`; no `ink/scribble.ts` (B12).
- **B2:** `createOriginRegistry()` (text registration, classification, attach to every `Y.UndoManager`); persist by
  default (D9); `ops.userEdit` and full `HlcTimestamp` `at`; `lastLocalAt(): Promise<HlcTimestamp | null>`;
  three-step monotonic compaction with the step (c) guard (D10); `seed` and `audio` origins; item `edits`/`deleted`
  tombstones and 30-day hard delete; text coalescing ≤ 250 ms with `saving` status and `flush()`; `committed` message
  on `nen-docs`; local purge deletes `sync`; sweep support; event-driven history, group `cancel()`, busy lock; `open`
  dedupe and `applyRemote` serialised after `open`; `beginContact()` tokens, lane order, 2,000 ms starvation slice,
  thumbnail debounce; `persist()` after first render and from Settings; HLC observe cap `now + 24 h`; `.nen` import
  guards; raw `Uint8Array` stroke records, no `src/ink` import.
- **U1 / B0:** `<meta name="referrer" content="no-referrer">` (B0); `completeAuthRedirect` purely local; compose passes
  `origins` and `createWorker` factories; `engine` and built-in tools in the lazy editor chunk.
- **B1b:** `src/engine/rbush.d.ts` plus a type or usage test; `Path2D` cache; shared 512² highlighter scratch canvas;
  contact token released on palm, `pointerup`/`pointercancel`, `destroy()`, `blur`, `hidden`; trace format and `pen`
  helper; tile LRU unit test; INK-9 hooks; `Action.icon?: string`; `ExportItem`/`ExportEnv` types.
- **B3:** P0 E2E for INK-1/2/3/5; SHP-1 two-step undo; transform measure (ADR-0002 §8); hover preview;
  draw-and-hold.
- **B5:** `origins.registerText(ySyncPluginKey)` on chunk load; `edits[deviceId]` once per burst; blur-safe unmount
  on a causal remote delete; `MeasuredTextRun` with B7; Scribble/system-gesture checks (ARCH §13).
- **B7:** outline export (ε 0.15 pt, 0.1 pt rounding, shared-`ExtGState` Flate streams); WOFF2 fonts; `ExportEnv`;
  depends on B5 and B9; pdf.js `new Function` probe.
- **B9:** purge closes the editor and deletes `sync`; "Recovered <title>" with `recoveredFrom`; `recordingId` kept on
  copies; per-notebook badges.
- **B10 / B13:** B13 renders a `SettingsSlot`; B10 fills it with the recognition model card. B13 depends on B11w
  (B11 before the split, see below) and B12.
- **B11** (headless core) **/ B11w** (sign-in, wiring and UI; split 2026-12-06, ARCH §12): four-condition skipping and
  `forceApply`; purge sweep after every pull and at boot; visible-tab leadership,
  hidden push ≤ 4 s then release; push-on-hide outside the scheduler; new file id after checksum mismatch; snapshot age
  from `createdTime` + `Date`; `verified: false` tokens verified before enabling sync (B11w); text-guard deferral; §14
  badges and one popover row (B11w); SP1 OAuth/Drive checks (ARCH §13; B11w).
- **B12:** INK-6 scribble (`ink/scribble.ts`); INK-9 HUD; palm reclassification releases the contact token; one-finger
  selection passes through the palm shield.

## Coordinator review and rulings (2026-12-06)
Reviewed the full diff of all nine docs against `docs/task-specs/A4x.md`: accepted.
1. `audio` origin: **accepted** as written.
2. Compaction step 3 guard: **accepted** and tightened. Step 3 also aborts when the lowest op id read in step 1 is no
   longer in `ops`, so a purge between steps 1 and 3 cannot resurrect a doc that had no `docs` record yet.
   `docs[docId]` stores `throughOpId` for the comparison (ADR-0003 §4, §5).
3. `model → ink` allowance: **kept**. B2's spec forbids `src/ink` imports for wave-1 parallelism and its reviewer
   checks it; later model code may use the allowance.
4. Sections amended beyond the ruling list: **accepted**.
5. Starting signatures `OriginRegistry { registerText, classify, attach }`, `DocsMessage`, `ExportEnv { readBlob,
   fontBytes }`: **accepted** as starting signatures (owners may rename per ARCH §6).
6. Added by the coordinator: a typing burst ends after 1 s idle, on blur or on `flush()`; its `edits` stamp uses origin
   `system` (never an undo step); an open burst voids a remote delete of the focused box, so in-flight typing always
   wins (ADR-0005 §4, ADR-0003 §2). B5 implements it.
