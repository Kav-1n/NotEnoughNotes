TASK: draft TWO specs, in this order: docs/task-specs/B9b.md (Smart Views), then docs/task-specs/B11v.md (versions,
backups and optional end-to-end encryption). Wave 3b. B9b builds after B9 merges; B11v builds after B11w merges.
They run in parallel with each other and with the rest of wave 3b, so neither may need the other's code.

STATUS (overrides older wave facts anywhere): see the common brief below. Use the fixed names given here only after
checking them in the spec or code they come from; where a name differs, the spec or merged code wins and your report
says so.

=== B9b — Smart Views ===

HEADER FACTS
- Build agent `gemini-4-hydrogen` (high); reviewer `claude-sonnet-5-5` (high), review file `reviews/B9b-review.md`;
  worktree `b9b-smart-views`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5893.
- Depends on B9 merged (and so B1a, B1b, B2, B2w, U1, B14). Blocks Q2 and V1; list anything else that names B9b.

SCOPE (PRD LIB-5's Smart Views half, P1; Quick Note is B9's. ADR-0003 section 2 `lib` schema; ARCHITECTURE section 2:
`app/library` is B9's, so name the sub-folder B9b owns and the B9 seam that lets it add a sidebar section and a view
without editing B9 files; if B9 has no such seam, propose one "(coordinator: confirm)")
- Saved filters (tag, date and starred predicates and how they combine) live in the synced `lib` doc. That needs an
  ADR-0003 `lib` amendment: the new field or map, schemaVersion handling, unknown-field preservation, migration
  through B2, the merge semantics of concurrent edits, and deletion (deleting a Smart View deletes no notes). Draft
  the amendment text in your report; I rule it and amend ADR-0003. Name the B2 accessor members it needs and who adds
  them (check B2.md's rules for later accessors and owner blocks).
- Live evaluation over the library snapshot (no per-notebook doc loads): new matching notebooks appear on their own;
  date predicates are timezone-safe (Vitest across time zones with the injectable clock; check how B9 handles dates).
- UI from 01-library and existing components: create, edit, rename and delete flows, the sidebar entry, the result
  view reusing B9's grid or list and sort, and empty states. If the design has no Smart Views screens, say so and
  specify the smallest UI built from existing components; mark the gaps for V1.
- Offline and synced like the rest of `lib`; strings from ia.md section 8 (propose missing keys).

READ (in addition to the common brief)
- PRD sections 5.1 (LIB-3, LIB-5), 7.2, 7.3; ADR-0003 sections 1, 2, 4 and 8; ARCHITECTURE sections 2, 6 and 9.
- B9.md (all, including its seams and Out of scope), B2.md and B2's code (lib doc accessors, migrations), and B9's
  code read-only on Kav-1n/b9-library (names only, per the common brief).
- Design: 01-library (all), components, ia.md section 8; mockups/library.html.

=== B11v — versions, backups and optional end-to-end encryption ===

HEADER FACTS
- Build agent `claude-opus-5-5` (high); reviewer `gemini-4-carbon` (high), review file `reviews/B11v-review.md`;
  worktree `b11v-versions`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5894.
- Depends on B11w merged (and so B11, B9, B14, B1b, U1, B2, B2w). Blocks Q3 (fault injection) and S1 (security
  review of backups and encryption).

SCOPE (PRD SYNC-4 P1, SYNC-5 P1, SYNC-6 P2; ADR-0004 sections 8, 11, 16 and 17; ADR-0003 sections 10 and 11;
ARCHITECTURE section 2: `sync/**` is B11's core and `app/sync/**` B11w's UI, so name B11v's own folders and blocks)
- SYNC-4: Version History lists snapshots (cached ones offline, remote ones fetched online) and "Restore as Copy"
  creates an independent notebook (ADR-0003 section 10, copy with new ids) and leaves the current one intact.
  Compaction keeps the latest plus daily, weekly and monthly snapshots without deleting uncovered logs: say what B11
  already does (B11.md) and what B11v adds. Entry through B11w's `registerVersionHistoryEntry` (the popover footer's
  `sync.versionsTitle`); tests use B11's `FakeDrive` and B11w's `__nen.sync` and route helpers.
- SYNC-5: `.nenbackup` export and import (ADR-0003 section 10: a ZIP through fflate). Reuse the merged `.nen` writer
  in `src/features/export/nen/` (B2w) rather than B7's parallel work. Include all notebooks, folders, tags, media
  and audio (B8's recordings are blobs; B8 is parallel, so work from the blob store and the lib doc, not B8 code)
  with integrity checksums. Import into an empty or a populated library without duplicate ids; a corrupt file aborts
  before anything is written to IndexedDB (rejected before allocating, ADR-0003 section 10 amendment). Bound memory
  for large libraries, and register an idle blocker on services.idle while running.
- SYNC-6 (P2): decide in or backlog, with a reason (ADR-0004 section 16 is an outline). If in: AES-256-GCM with a
  random IV per file, PBKDF2-SHA256 with at least 600k iterations, an explicit acknowledgement that a lost
  passphrase cannot be recovered, a wrong passphrase failing cleanly, zero plaintext uploads, and the ADR-0004
  amendment it needs (draft the text in your report).
- Settings: a self-contained versions and backups section exported for B13 (parallel), plus in-context entry points
  until B13 merges (B11w's popover footer, and the Library if a seam exists).
- Data safety comes first: name the ADR-0003 section 11 and ADR-0004 section 17 invariants your tests cover.

READ (in addition to the common brief)
- PRD sections 5.11 (SYNC-3 to SYNC-6), 7.2, 7.4; ADR-0004 sections 3-5, 8-11 and 14-17; ADR-0003 sections 5, 6, 10
  and 11; ARCHITECTURE sections 2, 4, 6, 7 (sync flows), 8, 9 and 11.
- B11.md (snapshots, compaction, `FakeDrive`), B11w.md (`registerVersionHistoryEntry`, `__nen.sync`, route helpers,
  `SyncSettingsSection`, the B11v lines), B2.md and B2's code (copy with new ids, blob store), B2w's
  `src/features/export/**` and `src/app/services/exportNotebook.ts`, B8.md (recordings as blobs), B9.md (Trash and
  restore). B11 is being built now: use B11.md, not its partial code.
- Design: 08-sync-storage (all), 11-settings (sync and backup sections), components, ia.md section 8;
  mockups/sync.html and settings.html.

Write only docs/task-specs/B9b.md and docs/task-specs/B11v.md. One report with worker_done covering both, as the
common brief says (under 80 lines in total).

==== COMMON BRIEF ====
