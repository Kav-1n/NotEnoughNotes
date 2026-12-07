# Rulings B3x — hand-off note

Task `task_32469b8b63e7` (2026-12-07): apply the coordinator's B3x rulings (`X1`–`X12`) to `docs/task-specs/B3x.md`
and write `docs/task-specs/reviews/B3x-review.md`. Docs only; no code, no commits (shared worktree).

## Outcome
- **B3x.md** (260 lines): every ruling applied. The `(coordinator: confirm)`, `(decision)`, `proposal`, `proposed`
  and `unverified` marks are gone, and `## Coordinator rulings (2026-12-07)` is added at the end.
  - **X1:** Exceptions 1–5 are kept.
    - The old exception 6 (`EditorScreen.tsx`) is now a seam: B1b as amended declares and renders
      `editor.dockedPane`, and B3x only fills it from its installs block (item 10).
    - Exception 7 is removed. If B1b fills differently, B3x stops and reports.
    - The new exception 6 is U1 `Icon.tsx` `'pencil-line': PencilLine`. lucide-react 1.88.0 in chinook's
      `node_modules` exports `PencilLine` (checked).
    - `SlotMap` is dropped from B3x's owner blocks, and `EditorScreen.tsx` is added to "Not yours".
  - **X2:** The icons are now `study-tape` and `zoom-window`; both are already in U1's `ICON_MAP` (checked). The
    ballpoint keeps `pencil`, and V1 reviews the ballpoint and pencil pair.
  - **X3:** The Pencil default is Graphite at 2 pt with stabiliser 0 (item 1).
  - **X4:** New strips get alpha `FF` whatever colour is picked (item 3), and tape options have no opacity control.
    The default colour comes from B1p's table at ≥ 4.5:1 (item 9). The concurrency limit is accepted, and the
    coordinator lists it in KNOWN_ISSUES (item 4).
  - **X5:** The `editor.tapeOptionsHint` copy is fixed (item 16).
  - **X7:** `CameraApi` is cited with all 11 members; only the exact `CameraState` fields come from merged code
    (item 11). The overview re-renders on page `observe` (`PageChange`) through `EngineExtensionContext.model` on
    the `visible` lane (item 13). The Return uniqueness check is noted (item 12).
  - **X8:** The dense-fixture 250 ms measurement is added to Tests.
  - **X9:** The actions and strings are decisions now, and the coordinator adds the actions to ADR-0006 §5.
  - **X10:** The B3e amendment comes with B3e's spec. The hand-off no longer asks for an amendment draft.
  - **X11:** The design gaps are routed to V1's backlog (items 2, 9, 10, Seams).
  - **X6, X12:** Kept as drafted. The header's dependencies now list B12.
- **B3x-review.md:** `claude-opus-5-5` (high) reviews `gemini-4-neon` (high) in `..\b3x-ink-extras`, port 5887. It
  follows the B14-review format and covers every probe in the task.

## Not resolved as written
- **X4 "light and dark paper"** is checked against B1p's table across every paper of tokens §1.4, because white and
  OLED black are the best cases (see `rulings-B1p.md`).
- **Owner blocks:** with the docked pane as a B1b seam, B3x needs no `SlotMap` block. The coordinator should not
  pre-create one for B3x.
