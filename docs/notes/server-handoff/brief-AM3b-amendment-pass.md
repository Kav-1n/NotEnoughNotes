You are running **AM3b, the wave-3b companion amendment pass**, on NotEnoughNotes (Linux server). You run on
Antigravity claude-opus-5-5. Today is 2026-12-07. This is a docs-only task: no code, no tests, no CI.

Your worktree is a new child branch of the integration branch `Kav1n/feat-notenoughnotes-ipad-app`. Commit there with
`docs(specs): ...` messages; never push; never edit coordinator-owned files (`docs/STATUS.md`, `docs/TASKS.md`,
`docs/CHECKPOINTS.md`, `docs/MODEL_ROUTING.md`). Read `AGENTS.md` first, then `docs/notes/server-handoff.md` section 5
item 2 (your checklist, binding) and `docs/notes/server-handoff/brief-AM3a-amendment-pass.md` (the previous pass:
copy its method and rules; ignore its Windows paths and "shared worktree" line).

# Wave-3b companion amendments

The wave-3b rulings (B1p, B3x, B6, B8) and the seven B1b seams assign changes to specs and shared docs that do not
exist yet. Write them now, in one consistent pass, before the wave-3a builds (B3, B3s, B12, B11w) start from those
specs. Nothing here is new design: every item comes from a ruling.

## Sources, in priority order (later wins on conflict; record every conflict in your note)

1. `docs/notes/server-handoff/b1b-seams-2026-12-07.md`.
2. `docs/notes/server-handoff/rulings-B1p-B3x.md` and the "Coordinator rulings" sections of `docs/task-specs/B1p.md` and
   `B3x.md`, with `docs/notes/rulings-B1p.md` and `rulings-B3x.md`.
3. `docs/notes/server-handoff/rulings-B6-B8.md`, then `rulings-B6-I3-revised.md` (it supersedes I3), and the rulings
   sections of `B6.md` and `B8.md`, with `docs/notes/rulings-B6.md` and `rulings-B8.md`.

**B1b is already built and merged** (`src/engine/**`, `src/app/editor/**`; see `docs/notes/B1b.md`). For every seam,
check the names and signatures against the shipped code. Where the code differs from a source, write the shipped name
into the specs unless that breaks a ruling; record each case in your note. If a ruling needs a code change in a
merged task, do not edit code: list it in the note as a follow-up with its owner task.

## Checklist

Apply section 5 item 2 of `server-handoff.md` in full: B1b.md and `reviews/B1b-review.md` (the seven seams as dated
amendments), B3.md, B3s.md, B12.md, B2.md (B8's `rename` exception), ADR-0006 §5, ARCHITECTURE §6.8, the PRD owners,
KNOWN_ISSUES, the V1 backlog, B11w.md (U1's SafetyBanner `notice` variant, merged in `68e9890`). The V1 backlog lives
in `docs/TASKS.md`, which you may not edit: put the V1 items in a "V1 backlog additions" list in your note instead.

## Files you may edit

`docs/task-specs/B1b.md`, `reviews/B1b-review.md`, `B2.md`, `B3.md`, `B3s.md`, `B12.md`, `B11w.md`, `B1p.md`, `B3x.md`,
`B6.md`, `B8.md` (only to fix a cross-reference your amendments change), `docs/ARCHITECTURE.md`, `docs/PRD.md`,
`docs/adr/0006-*.md` (and any other ADR a source names, through its amendments section), `docs/KNOWN_ISSUES.md`, and
your note `docs/notes/amend-w3b.md`.

## Rules

- Every line 120 characters or less; a blank line before every heading; cite sections, never line numbers; no
  confirm or proposal marks; a dated amendment-log entry for each ADR touched; surgical edits in place. Keep each
  spec's rulings section and add one dated line per change.
- Use the exact names the specs and the shipped code already use.
- Note (`docs/notes/amend-w3b.md`, short): a table of every amendment (file, section, source ruling), conflicts and
  how you resolved them, code follow-ups for merged tasks, V1 backlog additions, and anything you could not apply.

Finish with worker_done: branch head, each edited file, the conflicts, and anything unresolved.
