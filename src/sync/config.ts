/**
 * Every tunable number of the Drive sync engine, each with its ADR-0004 citation.
 * Nothing else in `src/sync/` hard-codes a timing, size or count.
 */

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const KIB = 1024;
const MIB = 1024 * KIB;

// --- ADR-0004 §12 Scheduling, triggers and failures -------------------------------------------

/** §12: poll every 15 s while the editor is open and was used in the last 5 min. */
export const POLL_ACTIVE_MS = 15 * SECOND;
/** §12: poll every 60 s otherwise, in the foreground. */
export const POLL_IDLE_MS = 60 * SECOND;
/** §12: "used in the last 5 min" window for the fast poll. */
export const EDITOR_ACTIVE_WINDOW_MS = 5 * MINUTE;
/** §12: hidden → flush, one push attempt bounded to 4 s, then release `nen-sync`. */
export const HIDDEN_PUSH_TIMEOUT_MS = 4 * SECOND;
/** §12: backoff is full jitter, 1 s doubling to 5 min. */
export const BACKOFF_INITIAL_MS = 1 * SECOND;
/** §12: backoff cap. */
export const BACKOFF_MAX_MS = 5 * MINUTE;
/** §12: attempts per request before the cycle fails and the cycle-level backoff takes over. */
export const REQUEST_MAX_ATTEMPTS = 4;
/** §12: 30 s timeout for metadata requests. */
export const METADATA_TIMEOUT_MS = 30 * SECOND;
/** §12: media timeout = 30 s + 10 s per MB. */
export const MEDIA_TIMEOUT_BASE_MS = 30 * SECOND;
/** §12: media timeout increment per MB. */
export const MEDIA_TIMEOUT_PER_MB_MS = 10 * SECOND;
/** §12: at most 2 uploads in parallel (§6.6). */
export const MAX_PARALLEL_UPLOADS = 2;
/** §12: at most 4 downloads in parallel (§7.3). */
export const MAX_PARALLEL_DOWNLOADS = 4;
/** §12: a full Drive is retried every 30 min. */
export const STORAGE_FULL_RETRY_MS = 30 * MINUTE;
/** §12/§14: failures for more than 30 min raise `sync.failing` (state `error`). */
export const FAILING_AFTER_MS = 30 * MINUTE;

// --- ADR-0004 §6 Push --------------------------------------------------------------------------

/** §6.2: push 4 s after a doc's last local op. */
export const PUSH_DEBOUNCE_MS = 4 * SECOND;
/** §6.2: at most 30 s after its oldest unuploaded op. */
export const PUSH_MAX_DELAY_MS = 30 * SECOND;
/** §6.2: or as soon as 256 KB are pending. */
export const PUSH_IMMEDIATE_BYTES = 256 * KIB;
/** §6.4: multipart for ≤ 5 MB, resumable above. */
export const MULTIPART_MAX_BYTES = 5 * MIB;
/** §6.4: resumable uploads send 4 MiB chunks. */
export const RESUMABLE_CHUNK_BYTES = 4 * MIB;
/** §6.4: a persisted upload session resumes across launches for up to a week. */
export const UPLOAD_SESSION_MAX_AGE_MS = 7 * DAY;
/** §6.4: file ids come from `files.generateIds`, pooled in `meta` (`sync.idPool`). */
export const ID_POOL_BATCH = 50;
/** §6.4: refill the pool when fewer ids than this remain. */
export const ID_POOL_LOW_WATER = 12;

// --- ADR-0004 §7 Pull --------------------------------------------------------------------------

/** §7.1: `changes.list` page size (also used for `files.list`). */
export const CHANGES_PAGE_SIZE = 1000;
/** §7.5: a corrupt file is re-downloaded up to 3 times with backoff, then quarantined. */
export const CORRUPT_RETRY_LIMIT = 3;
/** §7.5: quarantined files are retried daily. */
export const QUARANTINE_RETRY_MS = 1 * DAY;
/** §7.8: applying waits 150 ms after the last contact. */
export const APPLY_QUIET_MS = 150;
/** §7.8: an update larger than 256 KB for a loaded doc waits 1 s without contact. */
export const APPLY_QUIET_LARGE_MS = 1 * SECOND;
/** §7.8: the "larger than 256 KB" threshold. */
export const APPLY_LARGE_BYTES = 256 * KIB;
/** §7.7: reconciliation runs every 24 h (`sync.lastReconcileAt`). */
export const RECONCILE_INTERVAL_MS = 1 * DAY;

// --- ADR-0004 §8 Snapshots and compaction ------------------------------------------------------

/** §8: snapshot when a doc has ≥ 32 live logs … */
export const SNAPSHOT_MIN_LOGS = 32;
/** §8: … or ≥ 1 MB of logs. */
export const SNAPSHOT_MIN_LOG_BYTES = 1 * MIB;
/** §8: … and no log for 10 min. */
export const SNAPSHOT_QUIET_MS = 10 * MINUTE;
/** §8: covered logs (and superseded snapshots) are deleted only when the snapshot is ≥ 24 h old. */
export const LOG_DELETE_MIN_AGE_MS = 1 * DAY;
/** §8: normally the snapshot author deletes; any device may after 7 days. */
export const FOREIGN_DELETE_MIN_AGE_MS = 7 * DAY;
/**
 * §8 says compaction runs "when idle" without a period; B11 decision: at most one compaction pass
 * (one listing of the live logs and snapshots) per hour, plus one after every reconciliation.
 */
export const COMPACTION_INTERVAL_MS = 1 * HOUR;

// --- ADR-0004 §9 Blobs -------------------------------------------------------------------------

/** §9: downloads above 32 MB stream and resume with `Range`. */
export const BLOB_RANGE_THRESHOLD_BYTES = 32 * MIB;
/**
 * §9: a Drive blob is trashed once it has been unreferenced for 90 days in total (B11-fix ruling 6):
 * B2 keeps an unreferenced registry entry for `BLOB_UNREF_RETENTION_MS` (30 days), and the remote
 * GC trashes a blob only after it has been in no live registry for the remaining 60 days.
 */
export const REMOTE_BLOB_GC_AGE_MS = 90 * DAY;
/** §9 (B11-fix ruling 6): a blob of a notebook this device saw purged is trashed 24 h later. */
export const REMOTE_BLOB_GC_PURGED_MS = 1 * DAY;
/**
 * §9 (B11-fix ruling 6): only a Drive copy created at least 24 h before the listing's `Date` is
 * trashed, so an upload whose `nb:` log has not arrived yet is never touched.
 */
export const REMOTE_BLOB_GC_MIN_FILE_AGE_MS = 1 * DAY;

// --- ADR-0004 §10 Deletion, purge and recovery -------------------------------------------------

/** §10 (B11 Deliverable 6): `trashedElsewhere` fires when the newest local edit is within 7 days. */
export const TRASHED_ELSEWHERE_WINDOW_MS = 7 * DAY;
/**
 * §10 (B11-fix ruling 8): an orphaned `nb:` doc is re-linked only when two full reconciliations at
 * least 24 h apart both found it without a library entry, so an entry that is still on its way
 * from another device is never replaced by a "Recovered notebook" placeholder.
 */
export const ORPHAN_RELINK_AFTER_MS = 1 * DAY;

// --- ADR-0004 §14 Status -----------------------------------------------------------------------

/** §14: `synced` = nothing pending and a pull succeeded within two poll intervals. */
export const SYNCED_POLL_INTERVALS = 2;
/** §14 (amended 2026-12-07): followers compute locally after two poll intervals without a message. */
export const FOLLOWER_FALLBACK_POLL_INTERVALS = 2;
/** §14 (amended 2026-12-07): the leader's status channel name. */
export const STATUS_CHANNEL_NAME = 'nen-sync-status';
/** §12: the Web Lock only the leader holds. */
export const SYNC_LOCK_NAME = 'nen-sync';
/**
 * §14 sets no refresh rate; B11 decision: the commit-driven status refresh (pending counts) and the
 * §6.2 256 KB check run at most once per second.
 */
export const STATUS_REFRESH_MS = 1 * SECOND;

// --- ADR-0004 §15 Module structure -------------------------------------------------------------

/** §15: the device file is written at most once per hour (and on an app-version change). */
export const DEVICE_FILE_INTERVAL_MS = 1 * HOUR;

// --- ADR-0004 §4 File container ----------------------------------------------------------------

/** §4: header length H ≤ 1 MiB. */
export const CONTAINER_MAX_HEADER_BYTES = 1 * MIB;
/** §4 (amended 2026-12-07): gunzip aborts as `corrupt` past 64 MiB per payload. */
export const GUNZIP_MAX_BYTES = 64 * MIB;
/** §4: payloads above this size are gzip-compressed when written. */
export const GZIP_MIN_BYTES = 1 * KIB;
/** §4 (amended 2026-12-07, B11v): a kind 3 payload is a UTF-8 JSON version manifest of ≤ 1 MiB. */
export const VERSION_MANIFEST_MAX_BYTES = 1 * MIB;

// --- ADR-0004 §3 Drive layout ------------------------------------------------------------------

/** §3: each `appProperties` key + value ≤ 124 bytes. */
export const APP_PROPERTY_MAX_BYTES = 124;
/** §3: the root folder name (the user may rename it; discovery uses `appProperties`). */
export const ROOT_FOLDER_NAME = 'NotEnoughNotes';
/** §3: current sync format folder (`sync/v1/`). */
export const SYNC_FORMAT_VERSION = 1;
