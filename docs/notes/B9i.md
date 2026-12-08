# B9i — Per-kind library import seam

- **Branch:** `Kav-1n/b9-import-seam` (child of `Kav-1n/b9-library` at `4ed123a`)
- **Date:** 2026-12-07
- **Outcome:** Succeeded. `libraryImportAction` is now a per-kind registry so B6 (`'images'`), B7 (`'pdf'`), and B11v (`'notebook'`) can register and unregister independently without overwriting or clearing one another.

## Files changed
- `src/app/library/extensions.ts` — exported `LibraryImportKind`, `LibraryAction`, and `LibraryActionContext`; replaced the single-slot `libraryImportAction` with a per-kind registry returning a referentially stable frozen snapshot (`EMPTY_IMPORTS` when empty) and identity-guarded unsubscribes; kept all other seams single-slot.
- `src/app/library/index.tsx` — re-exported `type LibraryImportKind` next to `registerLibraryImportAction`; removed the three now-unnecessary optional chains on `imports` in the New menu loop and empty-folder PDF action (`@typescript-eslint/no-unnecessary-condition`).
- `src/app/library/seam.ts` — removed `B6` from the single-slot doc comment since B6 fills the per-kind import registry.
- `src/app/library/extensions.test.ts` (new) — unit tests covering frozen empty snapshot identity, coexisting kinds and independent removal, override + stale unsubscribe no-op, snapshot identity transitions, and listener call counts.
- `src/app/library/Library.test.tsx` — added a component test verifying separate `'pdf'` and `'images'` registrations both appear in the New menu and one disappears on its unsubscribe, with `afterEach` cleanup.
- `docs/notes/B9i.md` — this hand-off note.

## Decisions
- **Re-registering the same function for the same kind:** `register(kind, action)` skips publishing when `actions.get(kind) === action` so snapshot identity and listener counts only change on actual state transitions, while still returning an identity-checked unsubscribe.
- **Frozen empty sentinel:** `EMPTY_IMPORTS = Object.freeze({})` is reused whenever the map is empty, guaranteeing referential stability for `useSyncExternalStore` both initially and after all registrations are removed.
- **No `src/app/library/README.md`:** file does not exist in this branch; no new README created.

## Commands and results
All commands run after `. scripts/env.sh`:

| Command | Result |
|---|---|
| `npm ci` | Passed (600 packages, 18s) |
| `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` | **PASS** (Prettier, ESLint `--cache`, 4 `tsc` projects, Vitest related: 25/25 files, 188/188 tests) |
| `timeout 600 npx vitest run src/app/library --maxWorkers=2` | **PASS** (4/4 test files, 44/44 tests, 3.92s) |
| `timeout 600 npm run typecheck` | **PASS** (all 4 TypeScript projects) |
| `timeout 600 npm run lint` | **PASS** (`eslint . --max-warnings 0`, 0 errors/warnings) |
| `timeout 600 npm run build:e2e` | **PASS** (built in 1.03s) |
| `E2E_PORT=5895 E2E_WORKERS=2 timeout 900 npx playwright test e2e/library-core.spec.ts --project=chromium-landscape` | **PASS** (14/14 passed, 19.6s) |

## Open issues
- None.
