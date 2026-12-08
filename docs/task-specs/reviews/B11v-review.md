# B11v-review — Independent review of task B11v

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is the date in your brief. Review as the student
who restores last Tuesday's lecture notes as a copy, exports the whole library before a factory reset, imports it on a
new iPad that already holds notebooks, and once opens a corrupt or hostile `.nenbackup` from a shared folder, and as
the engineer who will maintain it. B11v owns versions and backups: `SYNC-4` (P1: local `versions` rows, Drive `k=ver`
manifests, retention, Restore as copy) and `SYNC-5` (P1: `.nenbackup` export and import, with the `.nen` importer)
across `src/sync/versions/**`, `src/features/export/backup/**`, `src/app/sync/versions/**` and
`src/storage/versions.ts`.
Data safety comes first: a restore or import must never overwrite or lose anything the user has.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11v-versions` (branch
  `Kav-1n/b11v-versions`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`, `5894` for B11v), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. WebKit only
  where Safari behaviour matters, under `nice -n 10`.

## Hard rules

- **Read-only** except one file: `docs/notes/B11v-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): B11v review`.
- Probe scripts go in `/tmp/nen-b11vr/`. **Exception for probes:** to run your own tests against the real modules, you
  may create temporary test files inside the worktree (name them `src/sync/versions/__probe__*.test.ts` and
  `src/features/export/backup/__probe__*.test.ts`), run them with `npx vitest run <file>`, and delete them
  immediately. Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts (use `FakeDrive` only). Never use ChatGPT or GitHub
  Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B11v.md` (the contract, including "Coordinator rulings (2026-12-07)" `V1`..`V11`) and
   the author's note `docs/notes/B11v.md`.
3. The sections the spec names: PRD §5.11 (`SYNC-3`..`SYNC-5`), §7.2, §7.4; ADR-0003 §§5, 6, 10, 11 (§10 as amended
   2026-12-06 `A4 F14`, `F15` and 2026-12-07); ADR-0004 §§3, 4, 8, 9, 10, 11 as amended 2026-12-07; ARCHITECTURE
   §§2, 4, 6, 7, 8, 9 (`D3`, `D5`), 11; `B11.md` (snapshots, compaction, `FakeDrive`), `B11w.md`
   (`registerVersionHistoryEntry`), `B2.md` (`copyNotebookWithNewIds`, blob store),
   `B2w.md` (`src/features/export/nen/`),
   `B8.md` (audio recording blobs), `B9.md` (per-kind import seam), `B9b.md` `R7` (Smart Views on import), `B14.md` §2
   (`services.idle`); `08-sync-storage.md` §§2–3, `11-settings.md` §2.5. Accepted ADRs and rulings are binding.
4. The diff. Read every changed file, tests included.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result from `docs/notes/B11v.md`,
   check that it ran on the head you review (or on a head whose non-docs tree is identical), and record it. If it is
   missing or stale, say so; the coordinator queues one.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `V1`..`V11`, every marked
   `// B11v` block (`src/features/export/index.ts`, `src/sync/index.ts`, `src/sync/format/**`,
   `src/sync/engine/compactor.ts`, the §9 remote blob GC file, the V9 purge hook, `src/app/sync/compose.ts`,
   `src/app/sync/index.ts`, `src/app/sync/SyncSettingsSection.tsx`, `src/app/sync/e2eHooks.ts`,
   `src/ui/strings/en.ts`), the named exceptions (`src/storage/blobGc.ts`, `purge.ts`, `index.ts`,
   `docs/KNOWN_ISSUES.md`) and every listed test in `B11v.md`: done, partly done or missing, with file:line evidence.
3. **Defects, highest value first:**
   - any write to the live library by a refused import (`BlobStore`, `DocStore`, `LocalStore`, `lib`, `prefs`);
   - a restore or import that overwrites, merges into or deletes an existing notebook, page, blob or `lib` entry
     (`A4 F15`, ADR-0003 §10);
   - writing the `lib` entry before its `pg:` and `nb:` docs, or a doc that references a blob not yet in `BlobStore`
     (`D5`);
   - compaction or retention that deletes the newest version, a pinned version, a `.nensnap` listed by a retained
     `k=ver` manifest, or an uncovered `.nenlog` (`S6`);
   - blob GC that deletes a blob referenced only by a `versions` row (V2);
   - a `.nenbackup` size, entry-count or path guard applied after allocation instead of before (`A4 F14`);
   - recording ids rewritten on copy (the 12-byte stroke audio refs break);
   - `prefs.ybin` imported, or `SYNC-6` or encryption code present (V1, V7);
   - edits outside the allowed paths and marked blocks, or a package added to `package.json`.
4. **Focus for B11v.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Restore always copies (`V5`, `V10`, `A4 F15`):**
     - a restore creates a fresh `notebookId` and fresh `pageId`s (`nb:` `meta.notebookId`, `pages` keys, each `pg:`
       `meta.pageId` and `meta.notebookId`), keeps `recordingId` keys in `nb:` `recordings`, and leaves the original
       notebook's docs, `lib` entry and blobs byte-identical (compare `exportState` before and after);
     - the write order is `pg:` docs, then `nb:`, then the `lib` entry last, with `LOCAL_ORIGIN`; kill the process
       after each step (inject a failure in the store) and list what is left behind: no `lib` entry may point at a
       missing doc, and orphan docs must be collectable or recoverable, never shown half-restored;
     - the copy lands in the original's folder when that folder is live, otherwise the root (a trashed and a purged
       folder); the title is `sync.restoredNotebookTitle` with `formatDate`; restoring the same version twice makes
       two independent copies;
     - restoring a version of a **trashed** notebook and of a **purged** notebook (V4: a validly purged notebook loses
       all its version rows; a missing `lib` entry never deletes anything).
   - **Verify before write (`V3`, `S5`, `D3`):** flip one byte in a `docs` blob, change one `docIndex` `sha256`, drop a
     `docIndex` entry, truncate `docs`, and corrupt a Drive `.nensnap` container header and payload: each aborts with
     **zero writes** (spy every store write); `readLocalVersion` never throws on `null`, a string, a row with missing
     or wrong-typed fields, huge offsets or negative lengths; a doc newer than `CURRENT_SCHEMA` is refused, an older one
     is migrated into the scratch doc only; a missing blob aborts before any doc reference is written.
   - **Local version writes (`V3`, `V4`, ADR-0003 §10):**
     - a version is written when the notebook closes with edits newer than its newest version and not otherwise (open
       and close with no edit writes nothing); while open, at most one per 10 minutes at an idle moment (fake clock and
       `services.idle`), never on `pagehide` or `visibilitychange` to hidden, never during pen contact (`E4`);
     - `navigator.storage.estimate()` above 90 % of quota skips silently, with no UI; below it writes again;
     - retention keeps the newest 20 plus the newest per local calendar day for the last 7 days, never drops the
       **newest** version or a version the UI has just listed, and runs per notebook only; run it with a version
       count of 0, 1, 20, 21 and 40, across a DST change day and with `America/Los_Angeles`, `Asia/Tokyo` and
       `Pacific/Auckland` time zones, timestamps a minute either side of local midnight, and `createdAt` in the
       future (clock skew);
     - listing versions never loads the `docs` bytes (spy on `Blob.arrayBuffer` and `slice`).
   - **Blob GC with `versions` rows (V2, `D5`):**
     - a blob referenced only by a version row survives; an unreferenced blob is deleted while versions exist;
     - a row added between the scan (step 1) and the delete (step 5) cancels the run; a row deleted in between does
       not; a malformed row sets `deletionBlocked` and no blob is deleted;
     - the walk uses a cursor and reads one row at a time (a 500-row fixture must not hold all rows), and it still
       tolerates `services.blobPins` as before; every pre-existing GC test is unchanged except the assertions that
       encoded the old halt, and each such change is listed in the note.
   - **Drive manifests and retention (`V8`, V9, ADR-0004 §§3, 4, 8, 9, 11, `S6`):**
     - the manifest is uploaded only **after** every listed `.nensnap` is confirmed, and the daily snapshot step keeps
       all B11 safety conditions (no pending local changes, live snapshots applied or skipped);
     - the container is kind 3, the payload at most 1 MiB, `corrupt` on bad JSON or a wrong shape, and an unknown flag
       reads as `unsupported` (bit 0 stays reserved for B11e);
     - retention keeps the latest plus the **oldest** manifest per UTC day (7), ISO week (8) and calendar month (12);
       two simulated devices pruning in either order delete the same set; the ISO-week and month edges (a Sunday
       23:59 UTC, 1 January in a week 52/53, 29 February) land in the right bucket;
     - a `.nensnap` listed by any retained manifest is never retired by §8; a blob listed in `blobs` is never removed
       by §9; no `.nenlog` is ever deleted; a `404` on delete counts as gone;
     - a purged notebook's manifests (`nb`) are trashed with its other files (V9, `FakeDrive`), or the `// B11v` hook is
       present and tested.
   - **`.nenbackup` export (`V7`, ADR-0003 §10):**
     - a round trip over several notebooks, nested folders, tags, an image, a PDF blob, a custom template blob and a B8
       audio recording blob, with every `sha256` checked and `manifest.json` (`format`, `version: 1`, `docs`, `blobs`,
       `totalBytes`, `omitted`) exact, and `prefs.ybin` present;
     - above `MAX_BACKUP_TOTAL_BYTES` (512 MiB), export writes **nothing** (no file saved, no partial `Blob` handed to
       `bridge.saveFile`), says why, and points to per-notebook `.nen` export and Drive sync; test at the cap, one byte
       over and far over, and with the estimate summed from sizes instead of by building the archive; the same for more
       than `MAX_ARCHIVE_ENTRIES` entries (V12, test at 65,535 and 65,536), and B2w's `.nen` writer refuses above the
       cap too;
     - peak memory stays near one notebook: spy on the largest single allocation with a 20-notebook fixture; purged
       notebooks are excluded and `omitted` says so;
     - an export interrupted by an exception in the middle, by the **Cancel** button (`AbortSignal`, V14), or by the
       user closing the tab leaves **no file and no blocker** behind, and the idle blocker `backup` is released in a
       `finally`.
   - **Importer guards, hostile archive suite (`V6`, ADR-0003 §10, `A4 F14`, `D3`, `D5`):**
     - each of these is refused before any buffer of the declared size is allocated (spy on `Uint8Array` and
       `ArrayBuffer` sizes) and with **zero writes** to `docs`, `ops`, `blobs`, `sync`, `meta` and `prefs`, the library
       unchanged, and a `state.importError` toast naming the file: archive above 512 MiB; declared uncompressed total
       above the cap or different from `manifest.totalBytes`; a ZIP bomb (small compressed, huge declared and a lying
       declared size); `manifest.json` above 4 MiB; a `.ybin` above 64 MiB; an entry named `../evil`, `/abs`,
       `docs\x.ybin`, a duplicate path or an unknown file; a bad docId; a blob name that is not 64 hex digits; a
       truncated ZIP, a trailing-garbage ZIP, an encrypted ZIP entry, a zip64 and a multi-disk header; a manifest with
       `format` unknown, `version: 2` or missing, an inventory that differs from the entries, a `sha256` or length that
       differs from the file name or the manifest; corrupt Yjs bytes; a doc with `meta.schema` newer than
       `CURRENT_SCHEMA`; more than `MAX_ARCHIVE_ENTRIES` (65,535) entries, or a count that differs from the manifest
       (V12);
     - a refusal in the **second** pass (a bad blob after good docs) still leaves the library untouched because pass one
       verifies everything first; count `put` calls to prove it;
     - **entry-count, size and path limits are constants** in one place the note lists for S1;
     - the importer reads the `File` in two passes without holding the whole archive, and it accepts both
       `format: 'nen'` (one notebook) and `'nenbackup'`; B7 has no second importer;
     - the `'notebook'` kind registration on B9's seam works for a `.nen`, a `.nenbackup` and a non-archive file, and
       a name or MIME mismatch with the content is decided from `manifest.json`, not the extension.
   - **Import into a populated library (`V5`, `SYNC-5`, B9b `R7`):**
     - import into an empty library and **twice** into a populated one: zero duplicate ids, every existing notebook,
       page, folder, tag and Smart View byte-identical, and the copies have fresh `notebookId` and `pageId`s;
     - tags merge by normalised name (reuse the existing `tagId`), a colliding `tagId` with a different name gets a
       new id, and notebook entries, **and Smart Views** (`library.smartViews`), follow the remapped tag ids (a Smart
       View whose tag was merged points at the surviving tag; one whose tag id was dropped shows as the deleted-tag
       chip and is not dropped); a Smart View whose id already exists is not overwritten;
     - the folder tree is recreated with fresh `folderId`s only where an id already exists, nesting kept, and a notebook
       whose backup folder is missing lands in the root;
     - a trashed notebook in the backup lands in Trash with `deletedAt` set to the import time, and a purged notebook is
       never exported or imported (V13);
     - `prefs.ybin` is read for nothing and settings are never changed (V7); a live `lib` write by another tab during
       import does not lose the import's entries.
   - **What an interrupted import leaves (`D5`):** inject a failure after the blobs, after the first notebook, in the
     middle of a notebook and before the `lib` entries: the library is never half-shown (no `lib` entry without its
     docs), existing data is untouched, blobs written early are orphans that blob GC may collect, and a re-run of the
     same import makes new copies of the notebooks that did finish, as V13 says and `KNOWN_ISSUES.md` records; a
     notebook cut off after its `nb:` write stays hidden until the ADR-0003 §10 orphan rule re-links it.
   - **Idle blocker and progress (`B14` §2):**
     - the blocker `{ id: 'backup', isBusy, subscribe }` is busy for the whole export or import and released on
       success, refusal and exception; sync and compaction defer while it is busy and resume after (`FakeDrive`);
     - the progress state in the backup card updates between notebook batches on the `compaction` lane, the buttons
       are disabled while busy (no second export or import starts), the live region announces start, finish and
       failure, and a refusal shows the toast and a readable reason, never a raw error;
     - **Cancel** (V14) is a 44 pt button in the progress state: an export cancelled at any point saves no file; an
       import cancelled before its first write changes nothing, and after it keeps only complete notebooks and shows one
       toast with the count; the blocker is released either way.
   - **UI (deliverables 2 and 4):**
     - `VersionHistorySheet` opens from the Sync popover footer and from Settings; in the editor it targets
       `services.session.currentNotebookId`, from Library or Settings `lastNotebookId` with a notebook selector;
     - **On this iPad** works fully offline; **On Google Drive** shows the offline note when offline and loads on
       demand; a Drive listing error leaves the local list usable;
     - each row shows the date from `formatDate` and the device name, with a 44×44 pt **Restore as copy** button; the
       toast **Open** action navigates to `#/notebook/<newNotebookId>`; the current notebook is untouched;
     - the backup card sits inside `SyncSettingsSection` on `#/settings/sync` and **Export backup** appears in the
       popover footer; no `SYNC-6` string, key or file exists;
     - the Playwright hooks (`createLocalVersion`, `createDriveVersion`, `exportBackup`, `importBackup`) exist only
       when `isE2eEnabled()`.
   - **Accessibility and layout:**
     - axe clean in light and dark themes at `320`, `507`, `1024` and `1366 pt` on the Version History sheet and the
       backup card;
     - all targets `>= 44×44 pt`; VoiceOver names from the string catalog (no hard-coded English);
     - zero horizontal overflow at 320 pt (the `@layout` test);
     - every new `en.ts` key in the `// B11v` block carries a `// src:` comment; no package added to `package.json`;
       `fflate` is imported only under `src/features/export/**` or `src/workers/**`.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B11v-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The CI result you took, with the head it ran on.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**. Any path where a refused or interrupted operation changes the library, or
  where a restore or import overwrites user data, is a blocker.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad behaviour always is: IndexedDB quota and eviction,
  Safari memory limits on a large export, the share-sheet save, VoiceOver). `SYNC-6` encryption is out of scope (B11e).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
