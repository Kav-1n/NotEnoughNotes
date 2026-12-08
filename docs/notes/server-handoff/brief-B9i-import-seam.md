You are the builder of task **B9i, per-kind library import seam**, on NotEnoughNotes (Linux server). You run on
Antigravity gemini-4-neon; the coordinator (claude-opus-5-5) reviews your diff. Today is 2026-12-07. This brief is the
whole spec for B9i.

Read `AGENTS.md`, then `docs/task-specs/_build-common.md`, then the "Seams with parallel and later tasks" section of
`docs/task-specs/B9.md` and V6 in `docs/task-specs/B11v.md` (on the integration branch:
`git show Kav1n/feat-notenoughnotes-ipad-app:docs/task-specs/B11v.md`). Your worktree is a new child branch of
`Kav-1n/b9-library` at `4ed123a` (B9 with its review fixes; its re-check is running, it is not merged yet). Do not
merge any other branch.

## Problem

`libraryImportAction` in `src/app/library/extensions.ts` is a single-slot seam holding one
`Partial<Record<'pdf' | 'images' | 'notebook', LibraryAction>>`. Three later tasks fill it from their own compose
blocks: B6 the `'images'` kind, B7 `'pdf'`, B11v `'notebook'` (`.nen` and `.nenbackup`). With one slot, the second
registration replaces the first, and either returned unsubscribe can clear both.

## Deliverables

1. `src/app/library/extensions.ts`:
   - Export `type LibraryImportKind = 'pdf' | 'images' | 'notebook'`, and export the `LibraryAction` and
     `LibraryActionContext` types, so the three tasks can type their actions.
   - Replace the single slot with a per-kind registry. `registerLibraryImportAction(kind, action): () => void` sets
     only that kind. A later registration of the same kind wins. The returned function removes the kind only while it
     still holds that same action, so a stale unsubscribe does nothing (the rule of `createLibrarySeam` today).
   - `libraryImportAction.get()` returns a frozen `Readonly<Partial<Record<LibraryImportKind, LibraryAction>>>`
     snapshot. It is the same object until a registration or removal changes it, so `useSyncExternalStore` never
     loops, and an empty frozen object while nothing is registered. `subscribe` keeps its signature; listeners run
     once per change and not for a stale unsubscribe.
   - The other seams in the file stay single-slot.
2. Callers keep working: the import items of the New menu in `src/app/library/index.tsx` (the `for` loop over
   `['pdf', 'images', 'notebook']`) and the empty-folder PDF action. Re-export `LibraryImportKind` next to
   `registerLibraryImportAction` from the library index. Touch nothing else in `index.tsx`.
3. Tests:
   - New `src/app/library/extensions.test.ts`: two kinds coexist; removing one keeps the other; a stale unsubscribe
     after a re-registration is a no-op; `get()` keeps its identity between changes and gets a new one on each
     change; listener call counts.
   - One case in `src/app/library/Library.test.tsx`: two separate registrations ('pdf', 'images') both show in the New
     menu, and one disappears after its unsubscribe. Clean the registry up after each test.
4. Comments and docs: fix the doc comment in `src/app/library/seam.ts` if it becomes wrong (it lists the tasks that
   fill single slots), and `src/app/library/README.md` if that file exists and describes the seam.
5. `docs/notes/B9i.md`: outcome, files, commands and results, decisions.

**Allowed paths:** `src/app/library/extensions.ts`, `src/app/library/extensions.test.ts` (new),
`src/app/library/index.tsx` (only the lines above), `src/app/library/seam.ts` (comment only),
`src/app/library/Library.test.tsx`, `src/app/library/README.md` (if it exists), `docs/notes/B9i.md`.

## Rules and checks

- `. scripts/env.sh` first in every shell; `npm ci` once. Wrap every test command in `timeout`. Run long commands in
  the foreground.
- Checks, run directly (no full CI; the coordinator runs one on the integration merge):
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`,
  `timeout 600 npx vitest run src/app/library --maxWorkers=2`, `timeout 600 npm run typecheck`, `npm run lint`, then
  `npm run build:e2e` and `E2E_PORT=5895 E2E_WORKERS=2 timeout 900 npx playwright test e2e/library-core.spec.ts
  --project=chromium-landscape`.
- Commit on your branch with clear messages (`feat(library): …`, `test(library): …`); never push; never edit
  coordinator-owned docs. If anything is ambiguous in a way that changes behaviour, ask the coordinator
  (`orca orchestration ask`) and end your turn.

Finish with worker_done: branch head, the check results, and open issues.
