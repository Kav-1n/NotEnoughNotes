# B11-fix — coordinator rulings on the B11 review (2026-12-08)

Review: `docs/notes/B11-review.md` on `Kav-1n/b11-drive-sync` (`aabecb3`), by gemini-4-carbon, of the code at
`2e01742` (CI ticket 71 on `20ffa82`). Verdict FIX NEEDED: 2 blocker, 3 major, 5 minor, 3 nit. The coordinator
accepts every finding and the reviewer's view of the builder's proposals, with the design choices below. Zero data
loss across devices comes first; where a ruling trades sync speed or a duplicate copy for safety, that is on purpose.

The fixer is the builder, claude-opus-5-5, on `Kav-1n/b11-drive-sync` (port 5874); gemini-4-carbon re-checks. First
run `git merge --no-ff Kav1n/feat-notenoughnotes-ipad-app` (B9-fix3 and docs since `9d186bd`).

**Paths.** B11's allowed paths (`src/sync/**`, `src/test/sync/**`, `docs/notes/B11.md`), plus, for rulings 2, 7
and 9 only: `src/storage/purge.ts`, `src/storage/blobGc.ts`, `src/storage/index.ts` (export lines), a new
`src/storage/opsQuery.ts` with its own test, `src/storage/gcPurgeAndTorture.test.ts` and new test files under
`src/storage/`, and `src/storage/types.ts` only if a record needs an additive field. Do not edit
`src/storage/docStore.ts` (Stage B and B3s change it). Changes to B2's API are additive only. B11w is a child of this
branch: keep `SyncHandle` and every type exported from `src/sync/index.ts` unchanged; if a change is unavoidable,
list it in your note and message the coordinator before you commit it.

## Rulings

1. **Issue 1, blocker: void markers are handled per device and never cleared.** (ADR-0004 §10 amendment; the
   coordinator writes it at merge.) Clearing a void marker is what lets a device without the docs erase the only
   signal that makes the holders re-upload, so:
   - No device deletes `purgedAt`/`purgeOf` from an entry because the marker is void. The marker stays as a harmless
     field (`isPurgeValid` already treats the entry as live); a later trash and purge overwrite it.
   - A device that holds local state for the target (for a notebook its `nb:` doc or any of its page docs, for a page
     its `pg:` doc, for a recording its `nb:` doc) uploads `forceApply` snapshots of every doc it holds for the
     target, **once per marker**. It records that in a device-local `meta` entry keyed by target and the marker's
     `purgedAt`, written only after every upload returned `'confirmed'`; on any failure it retries on a later cycle.
   - A device with no local state for the target untrashes the target's trashed Drive files once per marker (same
     record rule), skipping files whose `doc` is a page that is validly purged in the merged `nb:` doc when it knows
     it. It drops its `sync.purgeTrashed` record for the target and lets the normal pull bring back the untrashed
     files and the holders' snapshots. It never creates empty docs for the target.
   - `resetSyncState` and `adoptAccount` clear these records (the reseed re-uploads everything anyway).
   - Tests (`purge.test.ts`): P1a and P1b from the review, a 3-device case (two holders, one with a stale view, Drive
     trash expired) where every stroke survives on every device and on Drive, and a fresh fourth device that joins
     later, converges, and untrashes no file of a validly purged page.
2. **Issue 2, blocker: the recovery dedupe is device-local.** (ADR-0004 §10 amendment.) In `src/storage/purge.ts`
   (notebook path near `:1036-1044`, page path near `:1140-1152`), a copy made by another device (its `recoveredFrom`
   in the synced `lib`) never suppresses this device's copy. Read this device's recovery record whether or not a copy
   exists in `lib`: `needsCopy = changedHere && (prevRecoveryMeta === undefined || hasNewerOpsThanRecovery(...))`, and
   the same for pages.
   - Close the crash window between the `lib` flush and `writePurgeRecoveryEntry`: before copying, write a
     device-local intent holding the pre-allocated new id. A re-run that finds the intent reuses that id and treats
     an existing `lib` entry with that id as done.
   - `recoveredFrom` stays on the new entry for provenance. Two devices with post-delete edits now make two recovered
     copies; that is accepted (a duplicate beats a loss). Say so in your note; the coordinator files the UI follow-up
     (device name in the second copy's title).
   - Tests: the `seed: 99991, path: "8"` script in `REGRESSIONS` (`sync2.test.ts`), P11 as a deterministic 3-device
     test, and a crash between the `lib` flush and the recovery record that leaves exactly one copy.
3. **D8 case 3c (your open issue 1), major: pull before push after start and reconnect.** Take your option (c). The
   first cycle after start, and after every return from `offline`, a blocked state or an auth error, pulls (and runs
   the purge sweep) before it pushes. Until that pull has completed, `pushOnHide` pushes nothing and returns
   `'nothing'` (no API change; local data is durable in IDB, and the next foreground cycle pulls first). Tests: case 3c
   ends with a "Recovered <title>" copy holding every offline stroke, through the cycle path and through
   `pushOnHide` fired right after reconnect.
4. **Issue 3, major: blob dedupe stays inside the active root.** Scope the upload dedupe, the untrash and the remote
   maintenance in `blobs.ts` to the active root's blobs folder (`Q.inParents(ctx.folders.ids.blobs)`). The
   parent-unfiltered lookup stays only as a read fallback for downloads. P10 goes into `problems.test.ts`.
5. **Issue 4, major: `trashedElsewhere` is right both ways.** `readLibraryView` uses `isTrashed(e)`, and
   `notifyTrashedElsewhere` takes the newest `lastLocalAt` over the `nb:` doc and all its page docs (the ADR-0004
   §10 list). Both halves of P2 become tests.
6. **Issue 5, major: remote blob GC runs, conservatively.** It must work in the real lifecycle without ever trashing
   a live blob:
   - Track candidates device-locally: when a sha this device saw in a live registry disappears (local purge, the
     remote purge sweep, `deleteAsset`), record `goneAt` in `meta`. Capture the registry before `runPurges` deletes
     anything. A sha that reappears in any live registry drops its record.
   - Trash (never delete) a Drive blob in the active blobs folder only when all of these hold:
     - the device's view is complete: every `nb:` doc known on Drive is applied, no `nb:` or `pg:` file is pending or
       quarantined, and no `nb:` or `lib` doc is dirty;
     - no live registry entry references the sha;
     - its Drive `createdTime` is at least 24 h before the response `Date` (an in-flight upload from another device,
       whose `nb:` log has not arrived, is never trashed);
     - either it belonged to a notebook this device saw purged and `goneAt` is at least 24 h old, or it has been
       absent from every live registry for at least `REMOTE_BLOB_GC_AGE_MS - BLOB_UNREF_RETENTION_MS` (60 days, so
       90 days unreferenced in total). A device without history starts that clock when it first sees the blob
       unregistered, and persists it.
   - Tests in `blobs.test.ts` that run the real `purgeNotebook` and `runBlobGc` (P3), plus negatives: an in-flight
     upload from another device, a device with a quarantined `pg:` file, and a fresh device in the middle of its
     first pull never trash anything.
7. **Your open issue 3 (B2 `blobGc`), major: no GC while a page's remote state is missing.** In
   `src/storage/blobGc.ts`, a notebook does not stamp `unrefAt` or delete while any of its pages has a
   `sync['pg:<id>']` record with a problem, pending remote files, or remote files not yet applied. A blank page with
   no `pg:` doc anywhere must not block (ARCHITECTURE §7.2), so do not block on a missing local doc alone. Also add
   a test for a long-offline device whose page references a sha whose asset entry another device removed: the device
   keeps the bytes and the reference resolves again (re-register the asset from the local bytes). If that already
   works, the test proves it; if it does not, fix it in this round.
8. **Orphan re-link (your open issue 9), major: option (a).** Re-link only after the notebook has stayed orphaned
   across two full reconciliations at least 24 h apart (first-seen time in `meta`). Test the race from your note:
   title, folder, tags, star and cover survive. Option (b) goes to KNOWN_ISSUES as a B2 follow-up.
9. **Issue 10, raised to required: no whole-store reads while the user writes.** The 1 s status refresh and
   `pushDocs` stop calling `ops.getAll()`. Add `src/storage/opsQuery.ts` with `readDocOps(docId)` (a bounded `byDoc`
   cursor) and `pendingOpStats()` (key cursors, no payload bytes for counts), exported from `src/storage/index.ts`;
   `src/sync` calls them. The refresh never runs during contact (`scheduler.inContact` gate or an idle lane). Tests:
   a counts refresh reads no payload bytes (spy), and `pushDocs` reads only its own doc's ops.
   **Added 2026-12-08 08:50 (fixer's question, option A):** `src/sync` moves `uploadedOpId` past remote and seed
   ops when no local op is above it, no upload is pending and the doc is not in catch-up, so the ops above the mark
   are exactly the local ops not yet uploaded. The move happens in one readwrite `ops`+`sync` transaction per doc
   that re-checks all three conditions and reads only that doc's ops above the mark. The 256 KB push check reads
   only docs with a local commit since its last run (ops above the mark), on the leader, never during contact.
   Tests: a commit racing the move uploads; a pull with no local ops reaches `synced` with no payload read; catch-up
   never moves the mark; sign-in uploads every never-uploaded local notebook; 256 KB still pushes at once.
10. **Issue 6, minor.** `downloadBlobs` orders visible (when known), then prioritized, then recent, then the rest.
    `BlobUnavailableError('notUploadedYet', device)` carries the device name from `devices/*.json` when known and
    `undefined` otherwise. P5 becomes tests.
11. **Issue 7, minor.** Late or untrashed files of a validly purged page are trashed on pull, as for notebooks. P4
    becomes a test.
12. **Issue 8, minor.** Add `'versions'` to `DIR_NAMES` and `DIR_PATTERN`. `decodeContainer` decodes kind 3 as
    ADR-0004 §4 says (UTF-8 JSON manifest, at most 1 MiB, no Yjs scratch decode), so B11v can build on it. P6 becomes
    a test.
13. **Issue 9, minor.** `resetSyncState` sets `uploadedOpId: 0`. `dropReseed` happens only when the doc has no local
    state, never when it is read-only for `newerSchema`. Test both.
14. **Nits.**
    - 11: `FakeDrive` answers `409 fileIdInUse` when a deleted id is created again.
    - 12: `writeExport` verifies `sha256Checksum` after `updateMedia` and retries once on a mismatch.
    - 13: correct the `config.ts` count in your note. Do not split `factory.ts` in this round (the coordinator files
      the `leader.ts`/`cycle.ts` split as a follow-up). Your note names the exact commit the final CI ran on.
15. **Your proposals.** Accepted: proposal 2 (download and verify the snapshot before the four-condition skip),
    proposal 4 (skip own files through `applied`), deviations 2–6, 9, 13–18, and deviation 7 together with ruling 12.
    Proposal 5 (`PendingUpload.session`) is a follow-up in KNOWN_ISSUES. Proposal 6 (`Date` and CORS) waits for
    B11w's SP1a run. If SP1a shows the header hidden, the skew comes from the server-stamped `createdTime` in
    responses; the coordinator assigns that.
    **Added 2026-12-08 06:15 (SP1a result):** the `Date` header is readable through CORS (`drive.headers`, skew
    −357 ms), so proposal 6 is accepted as built: keep the skew from `Date` with its existing fallback, and make no
    `createdTime` change. `Content-Range` of a 206 download is not readable (`drive.media`), so nothing may depend on
    it; the `Range` header of a 308 and the session `Location` are readable. Details in ADR-0004 §13.3 (amended).

16. **Added 2026-12-08 05:55 (Stage B landed): no sync before the unload-stash recovery.** B1b-fix Stage B is on
    integration at `66ef1c6`. Merge it first. `DocStore.recovered()` (`src/storage/docStore.ts`) settles `true` once
    every stashed op is committed and `false` when the recovery failed; "purge, blob GC and sync must not run before
    it settles with `true`". `createAppServices` already gates purge and blob GC that way. The engine reads
    `deps.docStore.recovered()` and runs nothing that reads or writes Drive state (cycle, pull and apply, purge
    sweep, remote blob GC, compaction, `syncNow`) until it settles `true`. `pushOnHide()` answers `'nothing'` before
    then. After `false` nothing runs this session; the status shows it through the closest existing state and
    problem (name it in your note; never `synced`). Tests: no Drive request before `true`, none in a session where it
    settles `false`, and a stash recovered at start uploads in the first cycle (`SYNC-2` keeps passing).

17. **Added 2026-12-08 10:15 (B11w's question): no Drive work starts during contact (E4).** ARCHITECTURE §9 E4 and
    ADR-0002 §3: during contact only input, wet ink, visible tiles and op writes run. Today only pull's apply and the
    compactor check contact. B11w's test (`src/app/sync/integration.test.ts`, `196c6ed` on `Kav-1n/b11w-sync-ui`)
    holds a contact, saves a stroke, moves the clock 2 minutes and sees the page log uploaded during the contact.
    While `scheduler.inContact` is true the engine starts no cycle, push, poll, device-file write, purge sweep or
    remote blob GC. A trigger, timer, poll or `syncNow` that comes during contact waits for `scheduler.quiet()` and
    then runs once (coalesced, never dropped). Inside a cycle, await `scheduler.quiet()` before each Drive request
    it starts, so a contact that begins mid-cycle pauses the cycle at its next request. A request already in flight
    may finish; the work after it waits for `quiet()`, as apply does now. Running cycles through
    `scheduler.enqueue` in the `sync` lane is fine instead if it gives the same guarantees; say which in your note.
    `pushOnHide()` does not wait: hide ends every contact first (E2), and the hide push stays immediate.
    Tests: with a contact held and the clock moved past every push and poll interval, no Drive request starts (no
    upload, list, changes or device-file call); after the contact ends the pending push runs once; a contact that
    begins mid-cycle stops new requests until `quiet()`; `pushOnHide()` right after a hide still uploads. B11w keeps
    its test as `it.fails` until B11 lands and then flips it.

The coordinator writes the ADR-0004 amendments (§6 pull before push after reconnect, §9 remote blob GC, §10 void
markers and device-local recovery records) at merge, from this file and your note.

## Order and done means

- Work in order: rulings 1 and 2, then 3 to 9, then 10 to 14, then 16, then 17. Merge integration (`66ef1c6` or
  later) before ruling 16.
- The focused checks pass: `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`, the
  `src/sync` and `src/storage` tests, and `SYNC-2` with the review's seeds (`20261208`, `99991`, `424242`) plus three
  fresh seeds of your choice.
- One full CI through the queue on the merged head:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5874 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  Do not run Playwright in this worktree while that CI runs.
- `docs/notes/B11.md` gains a section "Review fixes (2026-12-08)" that maps each ruling to commits and tests. Show
  that each new test fails on `2e01742` and passes at your head (or say why it cannot fail there), and give the CI log
  path and result.
- worker_done with the head, the CI result and anything left open.
