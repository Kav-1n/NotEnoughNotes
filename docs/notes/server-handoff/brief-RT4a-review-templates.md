You are the drafter of task **RT4a, review templates for B3e, Q1, Q3 and S1**, on NotEnoughNotes (Linux server). You
run on Antigravity claude-sonnet-5-5. Today is 2026-12-08. Docs only: no source, tests or CI.

Your worktree is a new child branch of the integration branch `Kav1n/feat-notenoughnotes-ipad-app`. Read `AGENTS.md`,
then these, in order:

1. `docs/task-specs/reviews/B9b-review.md`: the format to copy exactly (title line, persona paragraph, "Where you
   are", "Hard rules", "Read", "Do" with the CI step that takes the author's queued CI instead of running one,
   "Output", time box, worker_done line). It is written for the Linux server; keep its server wording, including the
   CPU rules and "No full CI from you" for reviewers.
2. `docs/task-specs/reviews/B6-review.md`: the depth and style of a good "Defects, highest value first" item and of
   the "Focus" probes (Windows wording there is outdated; do not copy it).
3. `docs/task-specs/B3e.md`, `Q1.md`, `Q3.md` and `S1.md` in full, each including its "Coordinator rulings
   (2026-12-08)" section at the end (B3e E1–E8, Q1 R1–R8, Q3 R1–R6, S1 R1–R5; the rulings override the text above
   them), then only the sections of other docs those specs name and that you need for precise probes (ADR-0003 §2
   `elements` bullet and §10, ADR-0004, ADR-0006 §5, `docs/ARCHITECTURE.md`, `docs/PRD.md`).

Write four files:

- `docs/task-specs/reviews/B3e-review.md`: author gemini-4-neon (high), reviewer claude-opus-5-5 (high), worktree
  `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3e-elements` (branch `Kav-1n/b3e-elements`), probe files named
  `__probe__*.test.ts(x)` next to the code under test (`src/engine/elements/`, `src/app/editor/elements/`,
  `src/model/`). Data safety first: the `lib.elements` schema exactly as ADR-0003 §2 now states it; caps gate local
  creation only, synced data over a cap stays readable and nothing is ever deleted (E2); a stamp copies strokes with
  new ids in one history group, and one undo removes the whole stamp; read-only mode (D4) makes save and stamp no-ops
  with zero mutations; unknown fields and unknown tool codes survive (D3); the save flow and toast with its Rename
  action, the popover never opening by itself, and the session-only colour toggle that leaves highlighters alone
  (E3); the three action ids (E4); the B11v round-trip seam (E6); property-test run counts (E7); the 4 MiB timing.
- `docs/task-specs/reviews/Q1-review.md`: author claude-opus-5-5 (high), reviewer gemini-4-carbon (high), worktree
  `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/q1-perf` (branch `Kav-1n/q1-perf`). Measurement validity first:
  each benchmark measures what its name claims, numbers come with machine and load context, nothing is measured on a
  dev server, and the server's load average is recorded; then the HUD and `?predict=` rules (R7), the local-only trace
  export (R8), hot-path fixes that keep the `algorithmVersion = 1` goldens, persisted formats and worker topology
  (R4), `@perf` kept out of the default projects (R5), no new downloads or dependencies (R3), and real-iPad numbers
  marked unverified.
- `docs/task-specs/reviews/Q3-review.md`: author gemini-4-hydrogen (high), reviewer claude-opus-5-5 (high), worktree
  `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/q3-faults` (branch `Kav-1n/q3-faults`). Zero data loss first:
  every invariant the spec maps (D1–D11, S1–S10, E1–E4) has a test that would fail if the invariant broke (ask the
  reviewer to break one or two on purpose and watch the test fail); seeded, reproducible fault injection; the repair
  sweep's D8 safety check and O(1) normal startup (R2); `NEN_FC_RUNS=25` timing under load (R4); `test.fails`
  reproductions for findings (R5); no production timing constants changed (R6).
- `docs/task-specs/reviews/S1-review.md`: author claude-opus-5-5 (high), reviewer gemini-4-carbon (high), worktree
  `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/s1-security` (branch `Kav-1n/s1-security`). Attack paths first:
  OAuth scopes exactly `drive.file`, `openid`, `email` (R1) and token handling per ADR-0004 (never logged, never
  persisted where the ADR forbids, never in URLs after the redirect); CSP never loosened and COOP per R2; XSS through
  text boxes, PDF text, SVG, file names and Drive metadata; `.nen` and `.nenbackup` import guards (ADR-0003 §10)
  with crafted hostile archives generated inside tests (no committed binaries); dependency audit and licences (R3);
  every production edit listed in the note with a regression test (R4, R5).

Rules for all four files:
- Every probe traces to the spec text, a ruling, an ADR, ARCHITECTURE or a PRD item; cite it (`E2`, `R4`, ADR-0003
  §10, PRD `INK-10`). Do not invent requirements. Where a spec leaves something open, list it as a question in your
  note instead of writing a rule.
- Include the "Accessibility and layout" probe group wherever the task ships UI (axe in light and dark at 320, 507,
  1024 and 1366 pt, 44×44 pt targets, VoiceOver names from the string catalog, zero horizontal overflow at 320 pt)
  and the "unverified" line (real-iPad behaviour always is).
- Prose lines at most 120 characters; a blank line before each heading.

Finish: commit the four files and a short `docs/notes/RT4a.md` (what you wrote, open questions for the coordinator,
and any contradiction you found between a spec and its rulings or an ADR) as `docs(specs): B3e, Q1, Q3 and S1 review
templates`. Never push; never edit coordinator-owned docs or the specs themselves. Send worker_done with the commit
hash and the open questions, one line each.
