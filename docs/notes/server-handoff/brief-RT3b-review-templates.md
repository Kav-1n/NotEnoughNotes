You are the drafter of task **RT3b, review templates for B11v and B13**, on NotEnoughNotes (Linux server). You run on
Antigravity claude-sonnet-5-5. Today is 2026-12-07. Docs only: no source, tests or CI.

Your worktree is a new child branch of the integration branch `Kav1n/feat-notenoughnotes-ipad-app`. Read `AGENTS.md`,
then these, in order:

1. `docs/task-specs/reviews/B9b-review.md`: the format to copy exactly (title line, persona paragraph, "Where you
   are", "Hard rules", "Read", "Do" with the CI step that takes the author's queued CI instead of running one,
   "Output", time box, worker_done line). It is written for the Linux server; keep its server wording.
2. `docs/task-specs/reviews/B6-review.md`: the depth and style of a good "Defects, highest value first" item and of
   the "Focus" probes (Windows wording there is outdated; do not copy it).
3. `docs/task-specs/B11v.md` and `docs/task-specs/B13.md` in full, including their "Coordinator rulings" (B11v V1–V11,
   B13 R1–R13), then only the sections of other docs that those specs name and that you need to write precise probes.

Write two files:

- `docs/task-specs/reviews/B11v-review.md`: author claude-opus-5-5 (high), reviewer gemini-4-carbon (high), worktree
  `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11v-versions` (branch `Kav-1n/b11v-versions`), probe files
  `src/sync/versions/__probe__*.test.ts` and `src/features/export/backup/__probe__*.test.ts`. Data safety comes first:
  restore always makes a copy and never overwrites; the `.nen`/`.nenbackup` importer's ADR-0003 §10 guards (size cap,
  entry count, path traversal, unknown or newer format, corrupt entries) leave the library untouched on refusal;
  export above the cap writes nothing; version compaction never drops the newest or a pinned version; blob GC with
  `versions` rows (V2); tag-id and Smart View remapping on import (B9b R7); what an interrupted export or import leaves
  behind; idle blocker and progress. Encryption (SYNC-6) is out of scope (B11e).
- `docs/task-specs/reviews/B13-review.md`: author gemini-4-neon (high), reviewer claude-sonnet-5-5 (high), worktree
  `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b13-settings` (branch `Kav-1n/b13-settings`), probe files under
  `src/app/settings/__probe__*.test.tsx` and `src/app/onboarding/__probe__*.test.tsx`. First-run experience and
  settings that really change behaviour come first: the Welcome notebook is created once (never duplicated across
  devices or reloads), exercises and tips never block writing, every setting persists and takes effect live, the
  `SettingsSlot` contract (R5), themes (light, dark, system) without contrast failures, the licence list generated
  from the real dependency tree (`SET-2`), and each R1–R13 ruling.

Rules for both files:
- Every probe traces to the spec text, a ruling, an ADR, ARCHITECTURE or a PRD item; cite it (`V4`, `R7`, ADR-0003
  §10, PRD `SYNC-5`). Do not invent requirements. Where the spec leaves something open, list it as a question in your
  note instead of writing a rule.
- Include the "Accessibility and layout" probe group (axe in light and dark at 320, 507, 1024 and 1366 pt, 44×44 pt
  targets, VoiceOver names from the string catalog, zero horizontal overflow at 320 pt) and the "unverified" line
  (real-iPad behaviour always is).
- Prose lines at most 120 characters; a blank line before each heading.

Finish: commit both files and a short `docs/notes/RT3b.md` (what you wrote, open questions for the coordinator) as
`docs(specs): B11v and B13 review templates`. Never push; never edit coordinator-owned docs or the specs themselves.
Send worker_done with the commit hash and the open questions in one line each.
