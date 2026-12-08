# RT3b — Review templates for B11v and B13

## Outcome

Wrote `docs/task-specs/reviews/B11v-review.md` and `docs/task-specs/reviews/B13-review.md` in the format of
`B9b-review.md` (server wording, queued-CI step, probe files under the paths given in the brief). Docs only; no
spec or coordinator-owned file was edited.

- **B11v:** data-safety defects first (restore and import never overwrite, refusals and interruptions leave the library
  untouched, compaction never drops the newest or a pinned version, V2 blob GC); probes for V1-V11, ADR-0003 §10,
  B9b R7 tag and Smart View remapping, idle blocker and progress; SYNC-6 marked out of scope.
- **B13:** first-run and live-settings defects first (Welcome seeded once, overlay and tips never block writing,
  persistence, `SettingsSlot`, themes without flash or contrast failure, licence list from the lockfile); probes for
  R1-R13.
- Both include the Accessibility and layout group and the "unverified" line.

## Open questions for the coordinator

1. B11v: the spec does not state the entry-count cap for import (ADR-0003 §10 is cited in the brief). The template asks
   the reviewer to find the constant and list it; confirm the intended value.
2. B11v: behaviour when a backup contains trashed or purged notebooks, and whether re-running an interrupted import is
   idempotent or makes copies, is unspecified. The template asks the reviewer to record what happens, not to call it a
   defect.
3. B11v: the spec names no abort mechanism for export (`AbortSignal`). The template probes it only "if the author added
   one".
4. B13: PRD `SET-2` reads "Sync, Storage Persistence, HWR & About" while B13 §9 and R8 define it as licences and About;
   HWR download comes through B10's slot fill. The template follows B13 and R8.
5. B13: whether a seeded Welcome notebook that the user trashed or purged may return on another device's first run is
   not stated. The template only requires that a reload on the same device does not bring it back.
