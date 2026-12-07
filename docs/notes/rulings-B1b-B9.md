# Rulings applied: B1b and B9 specs (2026-12-07)

## Outcome
Applied the coordinator's B1b rulings 1–19 and B9 rulings R1–R8 plus the "Other" items, and wrote the two review
specs. No other file was touched; nothing was committed (shared coordinator worktree).

## Files changed
- `docs/task-specs/B1b.md` (rewritten, 285 lines): every line-number citation replaced by section citations; resolved
  "(coordinator: confirm)" marks removed; new "Coordinator rulings (2026-12-07)" section; design path now chinook
  `docs/design/`.
- `docs/task-specs/B9.md` (309 lines): R1–R8 and the "Other" items; new "Coordinator rulings (2026-12-07)" section.
- `docs/task-specs/reviews/B1b-review.md`, `docs/task-specs/reviews/B9-review.md` (new, modelled on B2-review.md).

## Decisions (and why)
- **B1b editor registration:** my draft put `registerScreen` inside `src/app/editor/index.tsx` with
  `import('./EditorScreen')`. That contradicts B0-fix 3 (the router loads `index.tsx` itself by dynamic import, and
  `check-bundle` measures that entry's closure). The spec now matches B9 R1: the line lives in B1b's compose.ts seam,
  `registerScreen('editor', { load: () => import('@/app/editor'), skipLink })`, and `index.tsx` default-exports the
  screen.
- **B1b `editor.lastView`:** entries gain `openedAt` so the 200-notebook bound (ruling 8) can drop the oldest.
- **B1b strings:** each of the 14 keys has a named `// src:` section in deliverable 21 (`editor.notFound` cites
  ADR-0002 §4 routes, `editor.opening` cites `ia.md` §4.2).
- **B9 cover ids:** used `obsidian`, `teal`, `forest`, `crimson`, `lavender`, `ivory` as the palette ids for R7's
  map (the ruling names tokens, not ids).

- **B9 cover tokens:** R7 names `ink.obsidian`, `ink.teal`, `ink.forest`, `ink.crimson`, but `tokens.md` §2.2
  names them `ink.pen.obsidian`, `ink.pen.teal`, `ink.pen.forest`, `ink.pen.crimson`. The spec uses the
  `tokens.md` names, since R7 requires existing tokens and no token change.

## Open issues
- Review worktree paths (`b1b-engine`, `b9-library`) follow the B2 review pattern; the coordinator should correct
  them in the review dispatch if the real worktree folders differ.
