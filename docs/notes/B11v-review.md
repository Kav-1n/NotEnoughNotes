VERDICT: FIX NEEDED

## Reviewed Head & CI Status

- **Reviewed branch / commits:** `Kav-1n/b11v-versions` at `cfd04407f14f12e1c3a0717275e6beba43c90ee8` (`docs(notes): B11v hand-off note`) on top of code head `df77d26c87d1177cf427f03651f8236f6e5010cd`. `git diff df77d26 HEAD --name-only` is solely `docs/notes/B11v.md`; the non-docs tree is identical.
- **Clean base comparison (`T = git merge-tree --write-tree 41a339c 0eabeb1` = `7b4534f79d`):** 70 files differ (`69` code/test/doc files at `df77d26` + `docs/notes/B11v.md`). All 6 intermediate merges (`9323d1a`, `0af9383`, `39db658`, `21efbb1`, `c2946d0`, `df77d26`) were checked via `git show --remerge-diff <sha>`: every conflict resolution preserved both sides cleanly.
- **Full `npm run ci` status:** Not run on this branch per coordinator exception (`docs/notes/B11v.md:274-276` and brief: ticket 170 on `df77d26` was cancelled by the coordinator at 19:40 UTC to free a heavy slot; Train 9's queued `npm run ci` is B11v's merge gate).
- **Independent reviewer verification run on `cfd0440` (`E2E_PORT=5894`, `E2E_WORKERS=2`, Vitest `--maxWorkers=2`):**
  - `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -V` → **PASS** (Prettier, ESLint `--cache` 0 warnings, incremental `tsc` across all 4 projects).
  - `npm run check:deps` → **PASS** (597 packages verified, 105 runtime; `package.json` and `package-lock.json` untouched).
  - `nice -n 10 timeout 600 npx vitest run --maxWorkers=2 src/storage src/sync src/features/export src/app/sync src/ui/strings scripts/catalogue-guards.test.ts` → **PASS** (85 files, **1,007 tests passed**, 0 failed, 90.16s).
  - `npm run lint && npm run typecheck && npm run build && npm run check:bundle && npm run check:dist` → **PASS**:
    - Initial Library JS: `185.7 KB` gz (`+0.29 KB` over sync-train base `185.5 KB`; feature allowance `+1.0 KB`, hard cap `200.0 KB`).
    - Editor chunk JS: `164.3 KB` gz (`<= 250.0 KB`).
    - Precache total: `5.80 MB` across 267 files (`<= 12.00 MB`).
    - `check:dist`: 271 files checked, CSP verified, no `__nen` leak in production bundle.
  - `npm run build:e2e` + single-spec Playwright (`e2e/b11v-versions-backup.spec.ts`):
    - `chromium-landscape`: **2 passed**, 1 skipped (`@layout`) (20.0s)
    - `webkit-landscape`: **2 passed**, 1 skipped (`@layout`) (33.8s)
    - `webkit-portrait`: **2 passed**, 1 skipped (`@layout`) (36.1s)
    - `webkit-slim` (320 pt): **1 passed** (`@layout`) (18.5s)
  - Reviewer adversarial Vitest probes (`__probe__sync4.test.ts` P1–P5 and `__probe__sync5.test.ts` P6–P8, run and removed): **8/8 executed** (reproduced Issues 1, 2, 3, and 5 below and verified all remaining properties).

---

## Summary of Issues

- **Blockers:** 0 (no refused or interrupted operation mutates existing user data or writes on a refused archive; no restore or import overwrites an existing notebook, page, blob, folder, tag, Smart View, or preference).
- **Majors:** 3
  1. Drive "Restore as copy" (`loadStates`) catches `NotFoundError` (404) on a page `.nensnap` explicitly listed in `manifest.snapshots` and silently restores that page blank instead of aborting with zero writes (`src/sync/versions/driveReader.ts:137-143`).
  2. Purging a notebook (`purgeLocal` / `emptyTrash` / `deleteFromTrash` / `reconcilePurges`) does not delete its local `versions` rows during the session, keeping purged blobs pinned across `runBlobGc` and leaving purged notebooks restorable (`src/storage/purge.ts:592-635`, `src/storage/blobGc.ts:266-277`, `src/sync/versions/restore.ts:212-228,257-266`).
  3. `.nenbackup` library merge (`mergeLibrary`) drops deleted-tag IDs from imported `SmartView`s instead of keeping them as deleted-tag chips (`B9b` `R4`/`R7`), turning a tag-only Smart View that matched 0 notebooks into a filterless view matching every active notebook (`src/features/export/backup/libMerge.ts:12-13,115`).
- **Minors:** 3
  4. Backup export/import start (and export cancellation) does not announce to the polite live region (`src/app/sync/versions/backupJobs.ts:65-84,144-146`).
  5. Drive retention (`selectDriveVersionsToKeep`) clamps `createdAt > nowMs` into `nowMs`, which across 1-second HTTP `Date` truncation can drop the oldest manifest of the next UTC day (`src/sync/versions/retention.ts:89`).
  6. Local retention (`pruneNotebook`) does not pin versions currently listed in an open `VersionHistorySheet`, so a 10-minute idle timer tick while the sheet is open in the editor can prune the oldest listed row (`src/sync/versions/localVersions.ts:212-220`, `src/app/sync/versions/VersionHistorySheet.tsx:228-248`).
- **Nits:** 2
  7. `window.__nen.sync.exportBackup()` omits `scheduler` and `idle` (`src/app/sync/versions/e2e.ts:122-134`).
  8. `resetSyncExtensions()` does not reset `backupExportEntry` (`src/app/sync/extensions.ts:70-82`).

---

## Probe Table

| Property | Reviewer Probe | Expected | Actual | Result |
|---|---|---|---|---|
| **Restore always copies (`V5`, `V10`, `A4 F15`)** | `P1`: Restore local version twice with 2 pages, image asset, and B8 recording `rec12bytesId_001`; compare `exportState` before/after; test live, trashed, and purged folders | Fresh `notebookId` + `pageId`s, `recordingId` preserved verbatim, original `nb:`/`pg:` byte-identical, title uses `sync.restoredNotebookTitle` + `formatDate`, live folder kept, trashed/purged folder falls back to `null` (root), 2 independent copies | Fresh IDs, `rec12bytesId_001` preserved, byte-identical originals, live folder kept, trashed/purged folder -> `null`, 2 independent copies | **OK** |
| **Restore write order & kill-points (`D5`)** | `P1`: Spy on `docStore.open` and throw on (A) 2nd `pg:` open, (B) new `nb:` open, (C) `lib` write open; inspect `lib.notebooks.list({ includeTrashed: true })` | Order is `pg:` -> `nb:` -> `lib` with `LOCAL_ORIGIN`; no failure leaves a `lib` entry pointing to missing docs | All 3 kill-points left zero new `lib` entries (`[nbId]` only); orphan `pg:`/`nb:` docs stay hidden | **OK** |
| **Trash purge vs restore / import race (coordinator check + `V4`)** | `P2` + code audit of `bf5bba5` (`trash.ts`): restore from trashed notebook, import trashed notebook, then `emptyTrash(services)` + `runBlobGc` | Restored/imported copies keep fresh IDs (and fresh `deletedAt = now` when imported into Trash) and are never swept by Trash; **purged** notebook loses all `versions` rows (`V4`), unpins its blobs for GC, and cannot be restored; active restore read never races version deletion | Restored/imported copies are never swept by Trash (**OK**), **but** `purgeLocal` / `emptyTrash` left `remainingVersionKeysCount: 1` in IDB, `runBlobGc` kept `blobStillExists: true` (`deletedHashes: []`), and `restoreLocalVersion` still succeeded on the validly purged notebook! | **DEFECT (Issue 2)** |
| **Drive restore missing snapshot (`V8`, `D3`, `B11v.md` L209)** | `P3`: Create 2-page notebook on `FakeDrive` (`p1` and `p2` both have strokes and `.nensnap` entries in `manifest.snapshots`), `adminDelete` `p2`'s `.nensnap` (404), call `restoreVersionAsCopy` | Aborts with `VersionRestoreError('missing', 'pg:<p2>')` and **zero writes** | Succeeded (`notebooksBefore + 1`) and silently wrote a restored copy with page 2 wiped blank (`strokeIds() === []`) because `driveReader.ts:140-143` `continue`s on 404 for non-`nb:` docs | **DEFECT (Issue 1)** |
| **Verify before write & fuzz (`V3`, `S5`, `D3`)** | `P4` + `versions.test.ts` / `restore.test.ts`: fuzz `readLocalVersion` (`null`, `'str'`, `MAX_SAFE_INTEGER` offset, negative offset/length, `+Infinity` `createdAt`); flip byte / bad `sha256` / drop `docIndex` / truncate `docs` / corrupt `.nensnap` / missing blob; test `decodeScratchDoc` on v1 vs `CURRENT_SCHEMA + 1` | `readLocalVersion` never throws (returns `null`); corrupt/missing inputs abort with zero writes; `runMigrations` runs in scratch doc only and rejects newer schema (`ScratchDocError('newerSchema')`); `listLocalVersions` never touches `Blob.arrayBuffer`/`slice` | `readLocalVersion` returned `null` without throwing on all hostile inputs; `Blob.prototype.arrayBuffer` & `slice` had `0` calls on list; `CURRENT_SCHEMA + 1` threw `ScratchDocError('newerSchema')`; corrupt/missing local inputs made `0` writes | **OK** |
| **Local version cadence, quota & retention (`V3`, `V4`, `E4`)** | `P5` + `localVersions.test.ts`: counts `0, 1, 20, 21, 40`; `America/Los_Angeles`, `Asia/Tokyo`, `Pacific/Auckland`; +/-1 min around JST midnight; US DST transition; >90% storage estimate; `pagehide`/`visibilitychange`; open `VersionHistorySheet` vs interval prune | Close writes iff newer edits exist; open writes <= 1 / 10 min when idle and never on `pagehide`/`hidden` or pen contact; >90% skips silently; retention keeps newest 20 + newest/day (7d) per notebook; listed rows in open sheet are not pruned under user | Cadence, idle gate, `pagehide` non-write, >90% silent skip, timezones, midnight +/-1 min, and DST all work (**OK**), **but** `VersionHistorySheet` does not pin listed rows (or subscribe to refreshes), so a 10-min interval write while the sheet is open in the editor can prune the 20th listed row | **DEFECT (Issue 6)** |
| **Blob GC with `versions` (`V2`, `D5`)** | `P4` + `blobGcVersions.test.ts`: version-only blob survives; unreferenced blob deleted; concurrent row add cancels; concurrent row delete continues; malformed row sets `deletionBlocked`; 500-row cursor walk; `services.blobPins` | Version-referenced and `blobPins`-pinned blobs survive; unreferenced blobs collect once unpinned; cursor reads 1 row at a time; concurrent add sets `cancelledByConcurrentOps` | All live-notebook GC properties and `blobPins` passed (`gcPinned` kept, `gcUnpinned` deleted); purged-notebook `versions` rows pin blobs until next boot (covered under Issue 2) | **OK** (modulo Issue 2) |
| **Drive manifests, container kind 3 & retention (`V8`, `V9`, `S6`)** | `P4`, `P5` + `driveVersions.test.ts` / `retention.test.ts`: kind 3 container >1 MiB -> `corrupt`, bit 0 flag -> `unsupported`; `.nensnap` & blob pins; `.nenlog` untouched; V9 purge trashing `k=ver`; UTC day/ISO week/month boundaries + 1s HTTP `Date` truncation (`23:59:59Z` vs `00:00:00.100Z`) | Manifests uploaded after `.nensnap` confirmation; kind 3 <= 1 MiB; bit 0 -> `unsupported`; `.nensnap`/blobs pinned; `.nenlog` never deleted; V9 purge trashes manifests; 2 devices pruning at slightly skewed server `Date` headers keep identical sets | Container, pins, `.nenlog` safety, V9 purge trashing, and ISO-week/month/leap boundaries passed (**OK**), **but** `retention.ts:89` clamps `createdAt > nowMs` to `nowMs`, dropping Dec 9's oldest manifest `m1` (`00:00:00.100Z`) when HTTP `Date` is `23:59:59.000Z` (`['m0','m2']` vs `['m0','m1','m2']`) | **DEFECT (Issue 5)** |
| **`.nenbackup` export, caps & streaming (`V7`, `V12`, `V14`)** | `P7` + `backup.test.ts`: round-trip with folders, tags, image, PDF, custom template blob (`page.setTemplate({ kind: 'custom', blob, mime })`), B8 audio segment, `prefs.ybin`, purged notebook omitted; 20-notebook single-allocation spy; exact `MAX_BACKUP_TOTAL_BYTES` / `+1` / `MAX_ARCHIVE_ENTRIES` (`65,535` vs `65,536`) in `.nenbackup` & `.nen`; cancel/throw cleanup | Exact `manifest.json` & SHA-256s; custom template blob exported & restored; 20-notebook max `Uint8Array` alloc bounded near 1 chunk (`<= 1 MiB`); over-cap refuses from summed metadata before zipping with `0` `saveFile` calls; `idle` blocker `'backup'` released in `finally` | Custom template blob round-tripped; max `Uint8Array` allocation across 20 notebooks (`1.6 MiB` total) was `98,304` bytes (`96 KiB`); exact cap accepted and `cap + 1` refused before zipping with `0` saves; `.nen` enforces `MAX_ARCHIVE_ENTRIES`; `'backup'` blocker always released | **OK** |
| **Hostile archive suite (`V6`, `A4 F14`, `D3`, `D5`)** | `P8` + `hostile.test.ts`: virtual `512 MiB + 1` `Blob` (`slice` spy), lying deflate bomb (`1 KiB` declared -> `200 KiB` actual), 2nd-entry corrupt blob, `../evil`, `/abs`, `docs\x.ybin`, duplicate/unknown paths, bad docId/hex, truncated/trailing/encrypted/zip64/multi-disk ZIPs, bad manifest/version/count/length/sha256, corrupt Yjs, `newerSchema`, `65,536` entries | Refused in Pass 1 before allocating declared buffers and before any Pass 2 write (`0` writes to `docs`, `ops`, `blobs`, `sync`, `meta`, `prefs`); `state.importError` toast names file; constants centralized in `limits.ts`; `.nen`/`.nenbackup`/mismatch routed via `manifest.json` | `512 MiB + 1` `Blob` refused with `0` `slice()` calls; lying deflate bomb aborted at `66,561` bytes with `0` writes; 2nd-entry bad blob made `0` `blobStore.put` calls; MIME/extension mismatch (`math-notes.nen` holding `nenbackup`) routed by `manifest.json` | **OK** |
| **Import into populated library & Smart Views (`V5`, `B9b` `R7`, `V13`)** | `P6`, `P7` + `backup.test.ts`: empty + 2x populated import; tag merge by normalized name; colliding `tagId` remapped; folder nesting & missing folder -> root; trashed notebook `deletedAt = now`; purged omitted; `prefs.ybin` ignored; concurrent live `lib` edit during import; Smart View with merged tag vs deleted tag (`R4`/`R7`) | Zero duplicate IDs; existing entries untouched; `prefs` unchanged; concurrent sibling edit preserved (`3` notebooks); Smart View with merged tag remaps ID; Smart View with deleted tag keeps dead ID chip (`hasActivePredicate === true`, matches `0`) | Tag merge, folder tree, Trash `deletedAt = now`, `prefs` untouched, and concurrent sibling edit (`3` notebooks) all passed (**OK**), **but** `libMerge.ts:115` dropped the deleted-tag ID (`tags: []`), flipping `hasActivePredicate` to `false` so the view matched **all `2` notebooks** instead of `0`! | **DEFECT (Issue 3)** |
| **Interrupted import & idle/progress/a11y/UI (`D5`, `B14` §2, `V14`)** | `backup.test.ts` kill-points + `VersionHistorySheet.test.tsx` + `BackupUi.test.tsx` + `b11v-versions-backup.spec.ts` (`chromium-landscape`, `webkit-landscape`, `webkit-portrait`, `webkit-slim`) + `.shots/B11v/*.png` inspection + `backupJobs.ts` live-region audit | Interrupted import never exposes half-written notebook; Cancel stops cleanly (1 toast with completed count after Pass 2 starts); axe 0 violations; `>= 44x44 pt` targets; 0 overflow at 320 pt; live region announces start, finish, and failure | Kill-points, Cancel behavior, axe (light/dark), `>= 44x44 pt` targets, 320 pt `@layout` (0 overflow), E2E guard `isE2eEnabled()`, and toast finish/failure announcements all passed (**OK**), **but** `backupJobs.ts` never calls `announce()` when export/import starts (or when export cancels) | **DEFECT (Issue 4)** |

---

## Numbered Issues (Most Severe First)

### 1. [MAJOR] Drive "Restore as copy" silently blanks out missing pages instead of aborting with zero writes when a listed page `.nensnap` returns 404

- **Location:** `src/sync/versions/driveReader.ts:137-144` (and `src/sync/versions/driveVersions.test.ts:372-394`)
- **What is wrong:** `driveStep.ts:263-268` includes a `pg:<id>` entry in `manifest.snapshots` **only** when that page already has a confirmed `.nensnap` on Drive (genuinely unwritten/blank pages are omitted from `manifest.snapshots`, which is why `restore.ts:148` passes `{ requireAllPages: false }` for Drive restores). However, `createDriveVersionsReaderFor(...).loadStates` (`src/sync/versions/driveReader.ts:137-144`) catches `NotFoundError` (HTTP 404) from `drive.getMedia(ref.fileId)` and executes `continue` for every `docId !== nbId`. Consequently, if a page snapshot explicitly referenced by `manifest.snapshots` is missing on Drive (deleted externally in `appDataFolder`, or a buggy client retired it), `restoreVersionAsCopy` does **not** abort — it writes a new notebook whose missing page is silently blanked out, and shows the green `"Restored as …"` success toast. This directly violates `docs/task-specs/B11v.md:209` (*"If any doc or blob is missing or corrupt, aborts with zero writes"*) and mismatches both local restore (`restore.ts:148`) and missing Drive blobs (`restore.ts:189`), which abort with `VersionRestoreError('missing', ...)` and zero writes.
- **Evidence:**
  - `src/sync/versions/driveReader.ts:137-144`:
    ```ts
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
    if (docId === nbId) {
      throw new VersionRestoreError('missing', docId);
    }
    continue;
    ```
  - Reviewer probe `P3` (`FakeDrive` 1-device harness): created a 2-page notebook with strokes on `p1` and `p2`, ran `requestDriveVersion` (confirming `manifest.snapshots` contained `pg:<p2>`), deleted `p2`'s `.nensnap` via `sim.drive.adminDelete`, and called `restoreVersionAsCopy`. Instead of throwing `VersionRestoreError('missing', 'pg:<p2>')` with `0` writes, `restoreVersionAsCopy` created a new notebook (`countNotebooks()` went `1 -> 2`) whose second page had `strokeIds() === []`.
- **Suggested fix:** In `src/sync/versions/driveReader.ts:137-144`, throw `new VersionRestoreError('missing', docId)` whenever `drive.getMedia(ref.fileId)` throws `NotFoundError` for **any** `docId` listed in `manifest.snapshots`. Update `src/sync/versions/driveVersions.test.ts:372-394` so a 404 on a listed page `.nensnap` asserts `VersionRestoreError('missing', pageDocId(page2))` and zero writes, and add a separate test verifying that a page that was genuinely never written (absent from `manifest.snapshots`) still restores as a blank page via `{ requireAllPages: false }`.

---

### 2. [MAJOR] Purging a notebook (`purgeLocal` / Trash delete / `reconcilePurges`) leaves its local `versions` rows in IndexedDB for the rest of the session, pinning purged blobs in `runBlobGc` and allowing restore of a validly purged notebook

- **Location:** `src/storage/purge.ts:592-635`, `src/storage/blobGc.ts:266-278,330`, `src/sync/versions/localVersions.ts:200-211,375-391`, `src/sync/versions/restore.ts:212-228,257-276`
- **What is wrong:** `deleteNotebookVersions(store, notebookId)` is only called inside `localVersions.ts:208` (`pruneNotebook`), which runs only (a) after creating a new local version of that same notebook (which never happens once purged) or (b) **once per boot** at `deps.idle.whenIdle()` (`localVersions.ts:376`). Neither `purgeLocalInternal` (`src/storage/purge.ts:592-635`) nor any `lib` observer deletes `versions` rows when a notebook is permanently purged during a session (`deleteFromTrash`, `emptyTrash`, the Storage Full sheet's Empty Trash action, the 30-day Trash sweep, or sync's `reconcilePurges`). Even at boot (`src/app/services/createAppServices.ts:425-450`), `reconcilePurges` runs immediately before `runBlobGc` on `scheduler.quiet()`, racing `localVersions`'s `idle.whenIdle()` `pruneAll()`. As a result:
  1. **Permanent delete leaves full Yjs states on disk (`V4`, ADR-0003 §10):** After "Delete now" or "Empty Trash", all local `versions` rows (including full `nb:` and `pg:` Yjs states in `row.docs`) remain in IndexedDB until the next app reload.
  2. **Purged blobs cannot be garbage-collected (breaks Storage Full recovery):** `runBlobGc` (`src/storage/blobGc.ts:266-277`) adds `row.blobs` from **every** `versions` row before computing `validlyPurgedNotebooks` (`blobGc.ts:330`), so `scheduleBackgroundBlobGc(deps)` at `purge.ts:634` keeps every blob ever referenced by any version of the purged notebook alive (and a malformed version row on a purged notebook blocks blob deletion across the entire library).
  3. **Purged notebooks remain restorable & unguarded against concurrent version deletion:** `restoreLocalVersion` (`restore.ts:257-276`) does not check `isPurgeValid(original)` in `placement()` (`restore.ts:219`), allowing a validly purged notebook to be restored during the session; and because `getLocalVersion` (`restore.ts:263`) closes its `readonly` transaction before `readVerifiedLocalVersionDocs(row)` (`restore.ts:269`) slices the out-of-line `Blob`, adding `deleteNotebookVersions` to `purgeLocal` without reader coordination could race an in-flight local restore read (coordinator brief check).
- **Evidence:**
  - Reviewer probe `P2`: created `"Secret Notes"` with an image blob, wrote 1 local version, trashed `"Secret Notes"`, advanced clock past `BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS`, called `await emptyTrash(services)`, and ran `await runBlobGc(...)`. Result: `listLocalVersionKeys(services.store, nbId)` still returned `1` row, `gcReport.deletedHashes` was `[]`, `blobStore.has(blobSha)` remained `true`, and `restoreLocalVersion(..., nbId, ver.versionId)` succeeded (`'restored-purged-notebook'`).
- **Suggested fix:**
  1. Coordinate local version reads vs notebook-version deletes with a tiny in-process guard (e.g., an async per-`notebookId` reader count / mutex in `src/storage/versions.ts` held across `getLocalVersion` + `readVerifiedLocalVersionDocs` so `deleteNotebookVersions` awaits any in-flight `Blob` read before deleting rows, satisfying the coordinator's *"a purge must not delete a version row a restore is reading"* invariant).
  2. In `purgeLocalInternal` (`src/storage/purge.ts:633`, right after the strict `['docs', 'ops', 'sync', 'meta']` transaction commits — keeping `PURGE_TX_STORES` unchanged for `purgeWatermarks.test.ts` — and **before** `scheduleBackgroundBlobGc(deps)` at line 634), call `await deleteNotebookVersions(store, target.notebookId)`.
  3. In `runBlobGc` (`src/storage/blobGc.ts:266-277,330`), record version hashes per `notebookId` (e.g., `Map<string, Set<string>>`) during Step 1 and exclude `validlyPurgedNotebooks` once `lib` is scanned (still keeping all version hashes when `'lib'` is absent or unreadable, preserving `V4` *"a missing `lib` entry never deletes anything"*).
  4. In `restore.ts` (`placement` at line 219, or before `copyNotebookFromScratch`), reject with `VersionRestoreError('notFound', version.notebookId)` if `original !== null && isPurgeValid(original)`.

---

### 3. [MAJOR] `.nenbackup` import (`mergeLibrary`) drops deleted-tag IDs from `SmartView`s instead of keeping them as deleted-tag chips, turning a tag-only Smart View into a match-all view

- **Location:** `src/features/export/backup/libMerge.ts:12-13,115`
- **What is wrong:** Under `B9b.md` `R4` (`src/app/library/smartViews/evaluate.ts:39-40,77-80` and `SmartViewSheet.tsx:223`), deleting a tag from the library deliberately leaves its `tagId` inside any `SmartView.tags` array: the sheet renders a removable `library.smartViewDeletedTag` chip, `hasActivePredicate(view)` stays `true`, and `evaluateSmartView` matches `0` notebooks for that missing tag rather than silently widening the filter. `B11v-review.md:163-164` (`B9b` `R7`) explicitly requires: *"a Smart View whose tag was merged points at the surviving tag; one whose tag id was dropped shows as the deleted-tag chip and is not dropped"*. However, `mergeLibrary` (`src/features/export/backup/libMerge.ts:115`) writes:
  ```ts
  tags: [...new Set(view.tags.flatMap((tagId) => tags.get(tagId) ?? []))],
  ```
  Because `tags` only maps live tags present in `scratch.tags.list()`, any `tagId` that was already deleted in the source library maps to `undefined` and is stripped from `view.tags`. When that deleted tag was the Smart View's only predicate (`starred: false`, `datePreset: null`), `view.tags` becomes `[]`, `hasActivePredicate` flips from `true` to `false`, the `Deleted tag` chip vanishes, and `evaluateSmartView` suddenly returns **every active notebook in the user's library**.
- **Evidence:**
  - Reviewer probe `P6`: created notebook `"Unrelated Bio"` and tag `"Archive2024"` in source library, created Smart View `"Archived Only"` filtering by `[tag.id]`, deleted `"Archive2024"` (`evaluateSmartView` on source matched `0` notebooks, `view.tags` had length `1`), exported `.nenbackup`, and imported into a destination library holding `"Existing Physics"`. After import, `"Archived Only"` had `tags: []` and `evaluateSmartView` matched **both** `"Existing Physics"` and `"Unrelated Bio"` (`2` notebooks instead of `0`).
- **Suggested fix:** Preserve unmapped (deleted-in-backup) `tagId`s in `mergeLibrary` (`src/features/export/backup/libMerge.ts:108-126`), remapping only when `liveTagIds.has(tagId)` so a dead backup tag ID never accidentally collides with a live destination tag of the same ID:
  ```ts
  const deadTags = new Map<string, string>();
  const mapViewTag = (tagId: string): string => {
    const liveId = tags.get(tagId);
    if (liveId !== undefined) return liveId;
    const existingDead = deadTags.get(tagId);
    if (existingDead !== undefined) return existingDead;
    const nextDead = liveTagIds.has(tagId) ? model.ids.newId() : tagId;
    deadTags.set(tagId, nextDead);
    return nextDead;
  };
  // ...
  tags: [...new Set(view.tags.map(mapViewTag))],
  ```

---

### 4. [MINOR] Backup export/import start (and export cancellation) is not announced to the polite live region

- **Location:** `src/app/sync/versions/backupJobs.ts:65-84,144-146`
- **What is wrong:** `ToastPill` (`src/ui/overlays/ToastPill.tsx:74`) calls `announce(message)` for completion, refusal, failure, and partial/pre-write import cancellation toasts, so finish and failure reach VoiceOver. However, `ProgressIndicator` only renders `role="progressbar"` (no `aria-live` announcement), and `begin()` in `src/app/sync/versions/backupJobs.ts:65-84` never calls `announce(...)` from `@/ui/a11y` when an export or import starts (nor does `runExport` announce anything when an export is cancelled at line 144). Screen-reader users activating **Export backup** from the Sync popover footer or **Import backup** from the file picker get no polite live-region announcement that the job has started (`B11v-review.md:180`).
- **Evidence:** `grep -rn "announce(" src/app/sync/versions/` returns zero calls (`announceImported` at `backupJobs.ts:166` is a local helper calling `showToast`).
- **Suggested fix:** Call `announce(versionsText(kind === 'export' ? 'settings.backupExporting' : 'settings.backupImporting'))` in `begin()` (`src/app/sync/versions/backupJobs.ts:80`).

---

### 5. [MINOR] Drive retention (`selectDriveVersionsToKeep`) clamps `createdAt > nowMs` to `nowMs`, which can drop the oldest manifest of the next UTC day across 1-second HTTP `Date` truncation

- **Location:** `src/sync/versions/retention.ts:89`
- **What is wrong:** HTTP `Date` response headers have whole-second resolution (RFC 9110), whereas Drive `createdTime` timestamps carry millisecond precision (and different Google frontend servers can have sub-second clock skew). In `selectDriveVersionsToKeep` (`src/sync/versions/retention.ts:89`):
  ```ts
  const bucket = Math.min(of(Math.min(manifest.createdAt, nowMs)), current);
  ```
  clamping `manifest.createdAt` down to `nowMs` folds a manifest created at `2026-12-09T00:00:00.100Z` into the `2026-12-08` UTC day bucket when the listing response's `Date` header is `2026-12-08T23:59:59Z`. If `2026-12-08` already has an older manifest `m0` and a newer manifest `m2` exists at `00:00:00.400Z` (kept as `latest`), `m1` (the true oldest manifest of `2026-12-09`) is discarded at `23:59:59Z`, whereas a device pruning 2 seconds later keeps `['m0', 'm1', 'm2']`.
- **Evidence:** Reviewer probe `P5` ran `selectDriveVersionsToKeep([m0@Dec8T01:00Z, m1@Dec9T00:00:00.100Z, m2@Dec9T00:00:00.400Z], nowMs)`: at `2026-12-08T23:59:59.000Z` it returned `['m0', 'm2']` (dropping `m1`), whereas at `2026-12-09T01:00:00.000Z` it returned `['m0', 'm1', 'm2']`.
- **Suggested fix:** Never prune a manifest whose `createdAt > nowMs` — add `if (manifest.createdAt > nowMs) { keep.add(manifest.versionId); continue; }` at the top of the inner loop in `selectDriveVersionsToKeep` (`src/sync/versions/retention.ts:88`).

---

### 6. [MINOR] Local retention (`pruneNotebook`) does not pin versions currently displayed in an open `VersionHistorySheet`

- **Location:** `src/sync/versions/localVersions.ts:212-220`, `src/app/sync/versions/VersionHistorySheet.tsx:228-248`
- **What is wrong:** When `VersionHistorySheet` is opened from the editor (`selector === false`, focus on a `<button>`, no pointer down), `services.idle` becomes idle after `150 ms`. If the 10-minute interval timer in `localVersions.ts:340-358` fires while the user has `VersionHistorySheet` open on a notebook that already has 20 local versions (and has unsaved/recent edits since the previous version), `take(..., 'interval')` writes a 21st version and calls `pruneNotebook(notebookId)` (`localVersions.ts:298`), deleting the 20th version while `VersionHistorySheet` still renders its **Restore as copy** button (and `VersionHistorySheet` does not subscribe to refresh its local list either). Tapping **Restore as copy** on that pruned row then fails with `VersionRestoreError('notFound')` (`B11v-review.md:101`: *"never drops the newest version or a version the UI has just listed"*).
- **Evidence:** `VersionHistorySheet.tsx:228-248` calls `listLocalVersions(services.store, selectedId)` once per `selectedId` mount with no pin registration on `localVersions` (`localVersions.ts:212-220` passes only `rows, clock.now(), deps.timeZone` to `selectLocalVersionsToKeep`).
- **Suggested fix:** Let `VersionHistorySheet` pin the `versionId`s it currently displays (e.g., `localVersions.pin(notebookId, versionIds): Unsubscribe`, or skip pruning `openNotebook` while the Version History overlay is open) and/or notify `VersionHistorySheet` to refresh its local list when a new local version is recorded.

---

### 7. [NIT] `window.__nen.sync.exportBackup()` E2E hook omits `scheduler` and `idle`

- **Location:** `src/app/sync/versions/e2e.ts:122-134`
- **What is wrong:** `importBackup` (`src/app/sync/versions/e2e.ts:150-158`) passes `scheduler: services.scheduler` and `idle: services.idle` to `importNenBackup`, matching production `runImport`, whereas `exportBackup` (`lines 122-134`) omits both `scheduler` and `idle` when calling `writeNenBackup`.
- **Evidence:** `src/app/sync/versions/e2e.ts:122-134` passes only `{ docStore, blobStore, model, bridge, appVersion, now }`.
- **Suggested fix:** Pass `scheduler: services.scheduler` and `idle: services.idle` in `exportBackup()` so E2E calls exercise the same `'backup'` idle blocker and `compaction`-lane yields as production `runExport`.

---

### 8. [NIT] `resetSyncExtensions()` does not reset `backupExportEntry`

- **Location:** `src/app/sync/extensions.ts:70-82`
- **What is wrong:** `backupExportEntry` was added in the appended `// B11v` block (`lines 76-82`) to avoid touching lines outside the block, so `resetSyncExtensions()` (`lines 70-74`) resets `pdfBackupExporter`, `versionHistoryEntry`, and `syncSettingsLink`, but not `backupExportEntry`. (Already noted by the author in `docs/notes/B11v.md:356`.)
- **Evidence:** `src/app/sync/extensions.ts:70-74` omits `backupExportEntry.reset()`.
- **Suggested fix:** Add `backupExportEntry.reset();` inside `resetSyncExtensions()`.

---

## Deliverables, Rulings (`V1`–`V14`), Marked Blocks & Author Deviations

- **Deliverables 1–5 (`docs/task-specs/B11v.md`):** No missing deliverables.
  - **Deliverable 1 (`SYNC-4` local & Drive versions + retention):** Implemented across `src/storage/versions.ts`, `src/sync/versions/{localVersions,driveManifest,driveStep,driveReader,driveVersions,retention}.ts`, `src/sync/format/container.ts` (`// B11v` kind 3 `'version'`, 1 MiB cap), `src/sync/engine/compactor.ts` (`// B11v` `snapshotPins` + `afterSnapshots`), `src/sync/engine/blobGc.ts` (`// B11v` `blobPins`), and `src/storage/blobGc.ts` (`V2`). Fix Issues 2, 5, and 6.
  - **Deliverable 2 ("Restore as copy" + `VersionHistorySheet`):** Implemented in `src/sync/versions/{copyNotebook,restore}.ts` and `src/app/sync/versions/VersionHistorySheet.tsx`. Fix Issues 1 and 2.
  - **Deliverable 3 (`SYNC-5` `.nenbackup` export & unified `.nen`/`.nenbackup` import):** Implemented in `src/features/export/backup/{limits,format,zipScan,writeBackup,readArchive,libMerge,importBackup}.ts`, `src/features/export/nen/writeNen.ts` (`V12` entry cap), and `src/app/sync/versions/composeVersions.ts` (`registerImportHandler('notebook', ...)`). Fix Issue 3.
  - **Deliverable 4 (Settings backup card, popover footer action & progress/cancel):** Implemented in `src/app/sync/versions/{BackupUi,backupJobs,state}.ts(x)`, `src/app/sync/SyncPopover.tsx` (`// B11v`), `src/app/sync/SyncSettingsSection.tsx` (`// B11v`), and `src/ui/icons/SyncIcons.tsx`. Fix Issue 4.
  - **Deliverable 5 (Playwright E2E & `isE2eEnabled()` hooks):** Implemented in `src/app/sync/versions/e2e.ts`, `src/app/sync/e2eHooks.ts` (`// B11v`), and `e2e/b11v-versions-backup.spec.ts`.
- **Marked `// B11v` blocks & named exceptions:** Checked every shared file (`src/features/export/index.ts`, `src/sync/index.ts`, `src/sync/format/{container,index}.ts`, `src/sync/engine/{compactor,blobGc,purge,engine,syncEngine}.ts`, `src/app/sync/{compose,index,SyncSettingsSection,SyncPopover,extensions,e2eHooks}.ts(x)`, `src/ui/strings/en.ts`, `src/storage/{blobGc,purge,index}.ts`, `docs/KNOWN_ISSUES.md`). Every shared-file edit is cleanly fenced with `// B11v` (or inside the named storage/KNOWN_ISSUES exceptions), `package.json` has zero changes, `fflate` is imported only in `src/features/export/**`, `src/features/audio` is never imported, and `SYNC-6` / encryption is completely absent (`V1`, `V7`).
- **Assessment of author's 4 noted deviations (`docs/notes/B11v.md:228-236`):**
  1. **Toast "Open" route uses `#/n/<newNotebookId>` (`navigateTo({ name: 'notebook', notebookId })`) instead of `#/notebook/<id>`:** **Agree — right call.** The app's router (`src/app/router/routes.ts`) defines notebook routes as `#/n/<notebookId>`; `#/notebook/<id>` does not exist and would fail navigation.
  2. **Mounted inside `composeSync` (`src/app/sync/compose.ts`) and `SyncSettingsSection` instead of editing `src/app/main.ts` and B13's unmerged `SettingsScreen.tsx`:** **Agree — right call.** B11w established `composeSync` and `SyncSettingsSection` as the sync feature's exact composition and Settings seams, keeping `src/app/main.ts` conflict-free for Train 9.
  3. **`BackupCard`, `BackupSheet`, and `VersionOverlayHost` colocated in `src/app/sync/versions/BackupUi.tsx` rather than `BackupCard.tsx`:** **Agree — harmless.** Clean 287-line module with clear internal separation.
  4. **Settings backup card (`#/settings/sync`) tested in unit + axe tests while Playwright E2E covers the popover-triggered `BackupSheet` until B13 wires `#/settings/sync`:** **Agree — properly tracked.** Recorded in `docs/KNOWN_ISSUES.md` for Train 9 / B13 integration.

---

## Checked and Fine

- **Merge conflict resolutions (`9323d1a`, `0af9383`, `39db658`, `21efbb1`, `c2946d0`, `df77d26`):** Verified every merge commit via `git show --remerge-diff`; `src/storage/blobGcVersions.test.ts` (P1 slice B repoint in `21efbb1`), `docs/design/iconography.md` (`c2946d0`), and `docs/KNOWN_ISSUES.md` (`df77d26`) preserved both sides with zero dropped hunks.
- **Copy semantics & ID isolation (`copyNotebookFromScratch`):** Always allocates fresh `notebookId` and `pageId`s, rewrites `nb:` `meta.notebookId`, `pageOrder`, `pages` map keys, and each `pg:` `meta.pageId`/`meta.notebookId`, preserves 12-byte B8 `recordingId` keys so stroke audio bookmarks stay intact, writes in strict `pg:` -> `nb:` -> `lib` order under `LOCAL_ORIGIN`, and leaves existing notebooks/pages/blobs byte-identical.
- **Trash purge safety for restored & imported notebooks (coordinator check):** Restored copies get fresh IDs with `deletedAt: null`, and trashed notebooks imported from `.nenbackup` get `deletedAt = now` (`importBackup.ts:178`), so neither the 30-day Trash sweep nor `bf5bba5`'s `DocInUseError` retry in `src/app/library/trash.ts` can ever target a restored or imported notebook.
- **`.nenbackup` & `.nen` hostile archive defenses (`A4 F14`, `V6`, `V12`):** Central Directory (`zipScan.ts`) validates `file.size <= 512 MiB`, entry count `<= 65,535`, path grammar (rejecting `..`, leading `/`, `\`, NUL, control chars, duplicates, unknown paths), compression methods (`0` or `8`), flags (rejecting encrypted entries, multi-disk, ZIP64), and per-entry uncompressed caps (`manifest.json <= 4 MiB`, `.ybin <= 64 MiB`, summed total `<= 512 MiB`) **before** any entry bytes are decompressed or allocated; streaming inflate enforces a hard byte ceiling on lying deflate streams; Pass 1 verifies every SHA-256 and decodes/migrates every `.ybin` in a detached scratch `Y.Doc` before Pass 2 writes a single blob or doc.
- **Streaming export & memory bounds (`writeBackup.ts`):** Pre-flights byte and entry caps from metadata sizes before opening `fflate.Zip`, streams one doc or `Blob.stream()` chunk at a time, includes custom page template blobs (`templateBlob(page.template)`), PDF blobs, image blobs, and B8 audio segment blobs, omits validly purged notebooks with `omitted.purgedNotebooks`, writes `prefs.ybin` on export while `importBackup` never applies `prefs.ybin` (`V7`), and always releases the `'backup'` idle blocker in `finally`.
- **Drive `k=ver` manifests, pins & V9 remote purge:** Container kind `3` enforces `<= 1 MiB` payload and returns `unsupported` on unknown flags (preserving bit 0 for `B11e`); `driveStep.ts` writes manifests only after every listed `.nensnap` is confirmed on Drive and only when `notebook.dirty === false` and no pending local ops exist; `compactor.ts` pins retained `.nensnap`s (`S6`: `.nenlog` files are never deleted); `engine/blobGc.ts` pins retained manifest blobs; `engine/purge.ts` trashes `k=ver` manifests (`appProperties.nb = notebookId`) when purging a notebook on Drive (`V9`).
- **UI, accessibility, strings & visual polish:** Inspected `.shots/B11v/*.png` across light/dark and `chromium-landscape`, `webkit-landscape`, `webkit-portrait`, and `webkit-slim` (320 pt): clean lavender-accent hierarchy, zero horizontal overflow at 320 pt, all interactive controls `>= 44x44 pt`, axe-core clean in light and dark, all 11 new `en.ts` keys carry `// src:` comments, and Playwright hooks are gated behind `isE2eEnabled()`.

---

## Unverified

- **Physical iPadOS Safari (`H1`) **(unverified)**:** Real IndexedDB 90% `navigator.storage.estimate()` behavior and eviction thresholds, Safari out-of-line IndexedDB `Blob` handle lifetime under memory pressure, peak WebKit memory near the `512 MiB` `.nenbackup` cap, native Files share-sheet save (`bridge.saveFile`) and `<input type="file" accept=".nen,.nenbackup">` UTI matching on iPadOS, native `<select>` popup rendering under `appearance: none`, and real iPad VoiceOver rotor navigation.
- **Settings `#/settings/sync` full-page layout at `507`, `1024`, and `1366 pt` **(unverified in E2E)**:** Unit + axe tests cover `SyncSettingsSection` + `BackupCard`, and E2E covers `BackupSheet` + `VersionHistorySheet` across viewports (`320`, `1024`, `1366 pt`), while the routed `#/settings/sync` screen awaits B13 in Train 9 (`docs/KNOWN_ISSUES.md`).
- **Full 9-stage `npm run ci` **(unverified on this branch)**:** Deferred to Train 9's queued `npm run ci` merge gate per coordinator instruction.


---

## Re-check 1 (gemini-4-neon, fix round 1 at 35ec302)

VERDICT (re-check 1): PASS (0 blockers, 0 majors, 0 minors, 0 nits)

### 8-Item Verification Table

All 8 items were checked against `git diff 4b6eec2 35ec302` (code head `9ace6e7`, 24 code/test files + `docs/notes/B11v.md`). Failure proofs were run independently on a clean archive of `4b6eec2` in `/tmp/nen-b11vrc/old` with the 11 new/changed test files copied from `9ace6e7` (11/11 test files failed, 15/15 new/changed tests failed for the stated reason). Mutants for every major (1, 2a–2d, 3a–3b) were run on a clean archive of `9ace6e7` in `/tmp/nen-b11vrc/mutants` (7/7 mutants killed).

| # | Item | Fixed as instructed | Failure proof on `4b6eec2` (quoted) | Mutant killed on `9ace6e7` |
|---|---|---|---|---|
| 1 (Major) | Drive restore 404 on listed snapshot (`driveReader.ts:138-145`) | **Yes.** Any `NotFoundError` on a listed `manifest.snapshots` entry throws `VersionRestoreError('missing', docId)` with zero writes; a page absent from `manifest.snapshots` (never written) still restores blank (`requireAllPages: false`). | `driveVersions.test.ts` "P3: a listed page snapshot deleted from Drive (404) aborts the restore as missing with zero writes (fix round 1)": `AssertionError: expected null to be an instance of VersionRestoreError` | **M1** (restore `if (docId === nbId) throw ...; continue;`): **KILLED** (`driveVersions.test.ts`, 1 failed). |
| 2a (Major) | Purge deletes local `versions` rows (`purge.ts:35,635-637`) | **Yes.** `purgeLocalInternal` calls `await deleteNotebookVersions(store, target.notebookId).catch(() => undefined)` after the strict tx commits and before `scheduleBackgroundBlobGc`; `PURGE_TX_STORES` unchanged. | `purgeVersions.test.ts` "P2: Empty Trash deletes the rows, GC past retention deletes the blob only they held, and restore is notFound" & "boot order: reconcilePurges deletes the rows, and GC before the versions prune ignores rows a purge left behind": `AssertionError: expected [ [ '...', 'v1' ], … ] to deeply equal []` | **M2a** (drop `deleteNotebookVersions` call in `purgeLocalInternal`): **KILLED** (`purgeVersions.test.ts`, 2 failed). |
| 2b (Major) | Per-notebook read guard (`versions.ts:377-508`, `restore.ts:285-300`) | **Yes.** `withLocalVersionRead` covers `getLocalVersion` + `readVerifiedLocalVersionDocs`; `deleteNotebookVersions` and `deleteLocalVersions` wait for `guard.readers === 0`; waiting deletes block new reads so purges cannot starve. | `restore.test.ts` "a delete of the rows waits for a restore that is reading them, so no row vanishes mid-read (fix round 1)": `AssertionError: expected 'rows during read: 0' to be 'deleted' // Object.is equality` | **M2b** (skip `while (guard.readers > 0)` in `withLocalVersionDelete`): **KILLED** (`restore.test.ts`, 1 failed). |
| 2c (Major) | `runBlobGc` ignores validly purged notebooks' `versions` rows (`blobGc.ts:260-290,341,370-386`) | **Yes.** Records version hashes and malformed keys per `notebookId`; excludes `validlyPurgedNotebooks` once `lib` is scanned. Missing/unreadable `lib` keeps every version hash (`validlyPurgedNotebooks` empty). Malformed row of a validly purged notebook no longer blocks library GC; unkeyed or live-notebook malformed rows still set `deletionBlocked = true`. | `blobGcVersions.test.ts` "ignores the rows of a validly purged notebook: their blobs go and their malformed rows block nothing (fix round 1)": `AssertionError: expected true to be false // Object.is equality` | **M2c** (bypass `if (!validlyPurgedNotebooks.has(notebookId))` in `blobGc.ts`): **KILLED** (`blobGcVersions.test.ts`, 1 failed). |
| 2d (Major) | Restore refuses validly purged notebook (`restore.ts:214-240,285,325`) | **Yes.** `checkNotPurged` before reading and `assertNotPurged` in `placement()` before writing throw `VersionRestoreError('notFound', notebookId)` with zero writes for both local and Drive restores. | `restore.test.ts` "refuses a validly purged notebook as notFound before reading or writing anything, local and Drive (fix round 1)": `AssertionError: expected { Object (notebookId, title, ...) } to be an instance of VersionRestoreError` | **M2d** (disable `isPurgeValid` check in `assertNotPurged`): **KILLED** (`restore.test.ts`, 1 failed). |
| 3 (Major) | Backup Smart Views keep deleted-tag IDs (`libMerge.ts:110-139`) | **Yes.** `mapViewTag` keeps dead tag IDs; collides with a live destination tag ID (including newly imported tags via live `Y.Map`) -> allocates one fresh dead ID shared across all imported views; merged tags still remap. | `backup.test.ts` "P6: a smart view keeps a deleted tag as a dead id (a fresh one where the live library uses it), so it still matches nothing (fix round 1)": `AssertionError: expected [] to have a length of 2 but got +0` | **M3a** (drop dead IDs again): **KILLED** (`backup.test.ts`, 1 failed). **M3b** (skip collision freshening `const dead = tagId`): **KILLED** (`backup.test.ts`, 1 failed: `expected '...' not to be '...'`). |
| 4 (Minor) | Polite live-region announcements (`backupJobs.ts:88-90,153`, `strings.ts:52-53`) | **Yes.** `announce()` (`@/ui/a11y/liveRegionBus.ts`, polite) fires on export/import start (`settings.backupExporting`, `settings.backupImporting`) and export cancel (`settings.backupExportCancelled`, with `// src:` comment). No doubling with `ProgressIndicator` (`role="progressbar"`, no `aria-live`) or toasts. | `backupJobs.test.ts`: `AssertionError: expected [] to deeply equal [ 'Exporting the library backup…' ]` and `AssertionError: expected [] to deeply equal [ 'Importing…' ]` | N/A (minor) |
| 5 (Minor) | Drive retention `createdAt > nowMs` (`retention.ts:91-95`) | **Yes.** Manifests with `createdAt > nowMs` are always kept and skip bucketing; `23:59:59Z` keeps `['m0', 'm1', 'm2']`. `NaN` response date still keeps only latest. | `retention.test.ts` P5 & skewed cases: `AssertionError: expected [ 'm0', 'm2' ] to deeply equal [ 'm0', 'm1', 'm2' ]` and `expected [ 'earlier', 'newest' ] to deeply equal [ 'earlier', 'newest', 'skewed' ]` | N/A (minor) |
| 6 (Minor) | Open `VersionHistorySheet` pins listed local rows (`localVersions.ts:99-105,222-225,411-436`, `VersionHistorySheet.tsx:233-255`) | **Yes.** Ref-counted `localVersions.pin(notebookId, versionIds)` respected by `pruneNotebook`; sheet pins listed IDs and unpins on close or notebook/runtime change. | `localVersions.test.ts`: `TypeError: versions.pin is not a function`; `VersionHistorySheet.test.tsx`: `AssertionError: expected [] to deeply equal [ [ 'nb-mech', [ 'v2', 'v1' ] ] ]` | N/A (minor) |
| 7 (Nit) | E2E `exportBackup` passes `scheduler` and `idle` (`e2e.ts:133-135`) | **Yes.** Matches production `runExport`. | `e2e.test.ts`: `AssertionError: expected undefined to be { name: 'scheduler' } // Object.is equality` | N/A (nit) |
| 8 (Nit) | `resetSyncExtensions()` resets `backupExportEntry` (`extensions.ts:74`) | **Yes.** Single line `backupExportEntry.reset(); // B11v`. | `VersionsAndBackupSettingsSection.test.tsx`: `AssertionError: expected [Function Mock] to be null` | N/A (nit) |

### Rulings on the 3 Open Issues

1. **In-process read guard works within one tab only (`src/storage/versions.ts`):** **Acceptable for `KNOWN_ISSUES.md` (no fix needed now).**
   - *Cross-tab coordination audit:* Only the sync engine uses a Web Lock (`nen-sync` in `src/sync/engine/factory.ts:103` / `src/sync/config.ts:135` / `src/app/sync/compose.ts:125`) for leader election; local storage (`src/storage/`) has no cross-tab lock and coordinates Yjs updates over `BroadcastChannel` (`nen-docs`).
   - *Safety analysis:* A purge in Tab A racing a restore in Tab B **cannot lose data or write a partial/wrong copy**:
     - If Tab A deletes the `versions` row before Tab B finishes reading the out-of-line `Blob`, Tab B either reads the complete verified bytes from its open `Blob` handle, fails with a read error before any write, or fails `readVerifiedLocalVersionDocs` SHA-256/length verification (`VersionRestoreError('corrupt', docId)`) with zero writes.
     - Before writing, Tab B's `placement()` (`restore.ts:237`) re-checks `assertNotPurged` on `lib` and aborts with `VersionRestoreError('notFound', notebookId)` if Tab A's purge is visible; even if `BroadcastChannel` has not yet delivered the `lib` update, Tab B writes a complete, SHA-256-verified copy under fresh `notebookId` and `pageId`s (`pg:` → `nb:` → `lib`), never resurrecting the purged ID or corrupting existing data.
2. **Rare prune race between `VersionHistorySheet` listing and `pin()` (`VersionHistorySheet.tsx:234-243`):** **Acceptable for `KNOWN_ISSUES.md` (no fix needed now).**
   - The race window is a single IDB read tick right as the sheet mounts, and only if the 10-minute interval timer fires on a 20+ version notebook in that exact instant. If the user then taps **Restore as copy** on that pruned row, `restoreVersionAsCopy` throws `VersionRestoreError('notFound', versionId)` with zero writes, the sheet stays open showing the `sync.versionRestoreFailed` danger toast (`VersionHistorySheet.tsx:319`), and all other rows and user data remain intact.
3. **`VersionHistorySheet` does not refresh its local list when a new version is recorded while open:** **Acceptable for `KNOWN_ISSUES.md` (not a finding).** The fix-round instructions explicitly made live refresh optional.

### Allowed Files, UI/A11y & Train 9 Composition

- **Allowed files (`git diff --name-only 4b6eec2 35ec302`, 25 files):** Strictly B11v files and tests, `docs/notes/B11v.md`, and the 4 named exceptions (`src/storage/purge.ts` lines 35 & 635–637, `src/storage/blobGc.ts`, `src/storage/versions.ts`, and `src/app/sync/extensions.ts` line 74 with `// B11v`). Zero changes to `package.json`.
- **UI & Accessibility (owner UI rule):**
  - Announcements in `backupJobs.ts` use the polite live region (`@/ui/a11y/liveRegionBus.ts`), are clearly worded for listeners, and do not double visible status or toasts.
  - New string key `settings.backupExportCancelled` in `src/app/sync/versions/strings.ts:52-53` carries its `// src:` comment.
  - Captured and visually inspected `webkit-landscape` screenshots in `.shots/b11v-recheck/` (`webkit-landscape-version-history-{light,dark}.png`, `webkit-landscape-sync-panel-export-{light,dark}.png`; untracked): WCAG 2.2 AA contrast (axe-core 0 violations in light and dark), >= 44 pt touch targets, crisp lavender hierarchy, zero truncation. (Note: the routed Settings backup card `#/settings/sync` awaits B13 in Train 9 per `docs/KNOWN_ISSUES.md` and is verified via unit + axe tests in `VersionsAndBackupSettingsSection.test.tsx`.)
- **Train 9 composition (`ce226d3` + `35ec302`):**
  - `git merge-tree --write-tree ce226d3 35ec302` merged cleanly (`71c5d0dcbf991f7ac29ae7c4b5af0fbc90763a7b`).
  - Static deadlock/ordering audit against `bf5bba5` (`src/app/library/trash.ts`, `DocStore.whenReleased`): `restoreLocalVersion` never opens the original `nb:`/`pg:` docs and never opens any `DocStore` doc while holding `withLocalVersionRead`; `purgeLocalInternal` deletes `nb:`/`pg:` first and then awaits `deleteNotebookVersions` (`guard.readers === 0`). Wait-for graphs are acyclic (no deadlock), and `withLocalVersionRead` + `placement()`'s `assertNotPurged` prevent mid-read row deletion.
  - Vitest on `/tmp/nen-b11vrc/merged` (`src/storage src/app/library src/sync/versions src/app/sync/versions`): **35 files, 328 tests passed** (0 failed, 24.03s).

### New Findings

None (0 blockers, 0 majors, 0 minors, 0 nits).

### Checks Run (on `35ec302` / code head `9ace6e7`)

- `timeout 900 npm run typecheck`: **PASS** (all 4 TypeScript projects: `ink`, `worker`, `app`, `node`).
- `timeout 900 npm run lint`: **PASS** (`eslint . --max-warnings 0`).
- `nice -n 10 npx vitest run --maxWorkers=2 src/storage src/sync src/features/export src/app/sync src/app/library`: **PASS** (94 files, **1,059 tests passed**, 0 failed, 64.83s).
- `timeout 900 npm run build && npm run check:dist && npm run check:bundle`: **PASS** (`check:dist` 271 files, CSP verified; library entry **185.7 KB gz** <= 200.0 KB and within B11v's +1.0 KB share; editor chunk 164.3 KB gz <= 250.0 KB; precache 5.80 MB <= 12.00 MB).
- `npm run build:e2e`, then `E2E_PORT=5894 npx playwright test e2e/b11v-versions-backup.spec.ts --workers=2`:
  - `chromium-landscape`: **PASS** (2 passed, 1 skipped `@layout`, 15.6s).
  - `webkit-landscape` (`nice -n 10`, `SHOTS=1 NEN_TASK=b11v-recheck`): **PASS** (2 passed, 1 skipped `@layout`, 30.6s).
