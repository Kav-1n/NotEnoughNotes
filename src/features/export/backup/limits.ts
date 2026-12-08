/**
 * Archive limits for library backups (`.nenbackup`) and the `.nen` importer (B11v rulings V7, V12). The writer
 * checks them before it builds anything, both importers check them before they allocate an entry buffer, and the
 * `.nen` writer checks `MAX_ARCHIVE_ENTRIES` before `zipSync`. Hostile-input tests (S1) read them from here.
 */

/** Largest archive, and largest sum of uncompressed entry sizes, a backup may have: 512 MiB (V7). */
export const MAX_BACKUP_TOTAL_BYTES = 512 * 1024 * 1024;

/** Largest `manifest.json`: 4 MiB. */
export const MAX_BACKUP_MANIFEST_BYTES = 4 * 1024 * 1024;

/** Largest single `docs/<docId>.ybin` entry: 64 MiB. */
export const MAX_BACKUP_DOC_BYTES = 64 * 1024 * 1024;

/** Most entries an archive may have (the ZIP end-of-central-directory count is 16-bit; zip64 is refused). */
export const MAX_ARCHIVE_ENTRIES = 65_535;

/** Longest entry name in UTF-8 bytes. */
export const MAX_ENTRY_NAME_BYTES = 255;

/** Longest extra field and longest comment of one central-directory entry. */
export const MAX_ENTRY_EXTRA_BYTES = 256;
export const MAX_ENTRY_COMMENT_BYTES = 256;

/** Longest archive comment (the end-of-central-directory record is searched for in the last 22 + this bytes). */
export const MAX_ARCHIVE_COMMENT_BYTES = 1024;

/** Largest central directory the importers read into memory: 32 MiB. */
export const MAX_CENTRAL_DIRECTORY_BYTES = 32 * 1024 * 1024;

/** Longest notebook or page id accepted in a `docs/` entry name. */
export const MAX_DOC_ID_LENGTH = 128;
