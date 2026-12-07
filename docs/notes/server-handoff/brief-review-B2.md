DISPATCH NOTE (coordinator, 2026-12-07): today is 2026-12-07 (the spec below says 2026-12-06). The author finished at
commit a9433bf on `Kav1n/b2-model-storage`; review that commit. The machine is shared and loaded: run Playwright with
`$env:E2E_WORKERS = 2` and `$env:E2E_PORT = 5872`.

Besides the spec, verify the seven coordinator build amendments the author reports (each listed in `docs/notes/B2.md`):
1. meta keys `sync.purgeTrashed` and `auth.redirect`; 2. `GESTURE_RANGES`, `GESTURE_ACTION_KEYS`, `GestureActionKey`;
3. `textDefaults`; 4. `CreateTextItemInput.content` with `IntegratedFragmentError`; 5. `NotebookHistory.top` and
`discardTop()`; 6. `runBlobGc` template blob refs and `pinned`, plus `PageEntry.bookmarkLabel` with
`MAX_BOOKMARK_LABEL_LENGTH`; 7. `DocStore.onBeforeFlush` (callbacks run synchronously in registration order inside the
public `flush()` only, their writes are part of that flush, throws are isolated, a nested `flush()` joins, `destroy()`
clears them). Also judge the author's additions: the fractional-indexing BASE62 hardening and the `Uint8Array`
`BlobRecord` fallback for WinCairo WebKit (is it safe on real Safari, where Blobs in IndexedDB work?).

**Parallel work depends on this API.** B2w and B1b start building on top of a9433bf while you review. For every
finding whose fix would change an exported name, signature or behaviour other tasks rely on, add the tag **API** to
the issue, so the coordinator can tell those workers at once.
# B2-review — Independent review of task B2

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-carbon (high)**; you are a different
model family on purpose. Today is 2026-12-06. Review as the student who will rely on this app in every lecture, and
as the engineer who will maintain it. B2 is the data core: every stroke, page and notebook is stored, merged, undone
and deleted through it. A bug here loses notes silently, and no later task can repair what B2 never stored.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b2-model-storage`
  (branch `Kav1n/b2-model-storage`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If a port is taken, set your own (`$env:E2E_PORT = 5872`).

## Hard rules
- **Read-only** except one file: `docs/notes/B2-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B2 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b2r\`). **Exception for probes:** to run your own property and
  fault tests against the real modules, you may create temporary test files inside the worktree (name them
  `src/{lib,model,storage}/__probe__*.test.ts`), run them with `npx vitest run <file>`, and delete them immediately.
  Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B2.md` (the contract, including the coordinator's rulings) and the author's note
   `docs/notes/B2.md`.
3. The sections the spec names: ADR-0003 (as amended; see `docs/task-specs/A4x.md` F1–F5, F7, F8, F12, F13, F15),
   ARCHITECTURE §2–§6.3, §7.1–§7.4, §7.6, §7.11, §8, §9 (with its 2026-12-06 coordinator amendments for B2 and B2w),
   ADR-0004 §5, §6.1, §6.2, §7.3, §7.8, §7.9, §10, §12, ADR-0007 §4, §5, PRD `SYNC-1`, `HIST-1`, **Stroke
   durability**, **Resilience**. Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, every binding public name and every listed test in B2.md:
   done, partly done or missing, with file:line evidence. Check the note's API table against the module index files
   and ARCH §6.1–§6.3 as amended; every addition or widening must be in the note.
3. **Defects, highest value first:** data loss or duplication; wrong merge or undo results; ADR-0002 §2 import rules
   and edits outside the allowed paths; test quality (tests that cannot fail, weak generators, missing negative
   cases, fake-indexeddb behaviour that hides a real-browser bug, coverage gaps on risky branches).
4. **Focus for B2.** Prove each claim with your own probe, not only by reading the author's tests:
   - **No lost stroke:** interleave local writes, compaction by two `DocStore`s on one database, reloads and injected
     faults (`UnknownError`, `InvalidStateError`, `QuotaExceededError`, forced close, a hung transaction); every
     acknowledged stroke survives exactly once; `flush()` never rejects on transient errors; status reaches `error`
     after 2 s and recovers.
   - **Crash points:** abort or drop the connection between every step the spec lists (ops commit, compaction steps
     1–3 and the `meta.hlc` raise, blob put → registry → reference, `applyRemote`, `purgeLocal`, the sweep between
     copy, flush and purge, `applySeed`, first-run `loadDevice`, GC before blob delete); reopen; nothing is lost,
     duplicated or half-linked (no `recoveredFrom` pointing at a partial copy).
   - **Compaction (D10):** `throughOpId` check; `compactedLocalThrough` and `lastLocalAt` never cleared or lowered;
     read-only, corrupt and unknown-kind docs never compacted; ops appended during step 2 survive.
   - **HLC:** monotonic under clock skew, restarts and backwards clocks; u16 counter overflow into `ms + 1`;
     `observe` capped at `clock.now() + 24 h`; resume at the later of `meta.hlc` and the newest op.
   - **Convergence:** random delivery order and duplication of updates across 2–3 docs replicas (folder cycles,
     moves into a subtree, edit vs delete with item tombstones, `modified`, trash and purge markers) converge, and
     accessors never throw on arbitrary values.
   - **History:** undo/redo never revert `remote`, `tab`, `system`, `seed`, `audio` or `load` changes; `undo∘redo`
     identity; `run` folding and nesting; text entries extended by `stack-item-updated`; group `end`/`cancel`
     (cancel undoes every step, clears redo); `busy` blocks `run`/`group`/`undo`/`redo`; > 24-doc entries and a doc
     turning read-only clear the stacks; ≥ 500 entries.
   - **Text guard:** with `gateRemoteApply` holding, the `ops` append and sync record of `applyRemote` commit at once;
     only the in-memory apply of `remote` and `tab` updates waits, re-checked per frame, forced after 2 s.
   - **Purge and recovery:** `purgeLocal` rejects invalid markers and open docs; `reconcilePurges` is idempotent
     (run it twice, and after a crash mid-way), recovers changed content as a copy exactly once, skips open docs and
     only reports void markers; `copyNotebookWithNewIds` keeps `recordingId`s, stroke bytes and unknown fields and
     writes the `lib` entry last.
   - **Blob GC:** never deletes a blob that is referenced (image tombstones and trashed recordings too), younger than
     the 30-day `unrefAt` or the 24 h `touchedAt` grace, refused by `canCollect`, or in a notebook open in this tab;
     an unreadable or read-only doc blocks every deletion; ops added during the scan cancel the delete.
   - **IndexedDB:** exactly the 11 ADR-0003 §5 stores plus `byDoc`; a spy proves `durability: 'strict'` on every
     content-store transaction; `versionchange` flushes, closes and makes docs read-only; `blocked` is reported.
   - **Boundaries:** `git grep` for `src/ink`, `@/ink/`, `@tiptap/` and DOM-only APIs in `src/lib/{ids,sha256}.ts`;
     no module-level mutable state that leaks across tests (`isolate: false`); no new dependencies.
   - **E2E:** `e2e/storage.spec.ts` passes in `webkit-landscape`, `webkit-portrait` and `chromium-landscape`; any
     skip is reasoned and limited to the project that lacks the API.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B2-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (WebKit's `durability` handling and real-iPad storage
  eviction always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
