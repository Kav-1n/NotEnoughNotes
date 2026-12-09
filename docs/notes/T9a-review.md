VERDICT: PASS

# T9a review — false "updated in another tab" banner on offline chunk failure

- **Reviewer:** Gemini 4 Neon (Orca task `task_b7973f83fe59`). **Author:** claude-opus-5-5.
- **When:** 2026-12-09 07:20 UTC to 07:45 UTC.
- **Reviewed:** branch `Kav-1n/t9a-anothertab` at `dde945b`, worktree `t9a-anothertab`, port 5946.
- **Base:** `61c1a99` (phase 1, which merged main `6091088`). The change is `git diff 61c1a99...dde945b` (10 files,
  +832/−34) across 4 commits: `6b22573` (P1b), `809dad5` (P2), `c6e77b9` (T3), and `dde945b` (note).
- **Issues:** 0 blocker, 0 major, 0 minor, 0 nits (0).

**Summary.** P1b, P2, and T3 are implemented cleanly, strictly within the allowed paths, and verified end-to-end on
WebKit and Chromium. The original phase-1 bug reproduces reliably on `61c1a99` (both in `offline-and-back` and in the
forced-hold quarantine sequence on `webkit-portrait`) and is gone on `dde945b`. Every required mutation turns its target
tests red, focus returns cleanly to the `New` button after a failed cold sheet open, and the bundle grows by only
+0.2 KB gzip (192.9 KB vs 192.7 KB on `6091088`, well under the 200.0 KB limit).

## 1. Light checks and bundle results

Every check ran directly in the foreground, one at a time, under `nice -n 10` and `timeout`, after `. scripts/env.sh`.
No full CI was run (train 10's full CI is the merge gate).

| Check | Load avg (1 min, before → after) | Elapsed | Result |
|---|---|---|---|
| `npm run typecheck` | 21.56 → 33.08 | 67 s | **PASS** (4/4 TypeScript projects) |
| `npm run lint` | 34.03 → 40.66 | 295 s | **PASS** (0 warnings) |
| `npx vitest run src/app/pwaEvents.test.ts src/app/library --maxWorkers=2` | 40.16 → 42.67 | 22 s (Vitest 20.35 s) | **PASS** (14/14 files, 99/99 tests) |
| `npm run build:e2e` | 40.61 → 39.28 | 8 s | **PASS** (408 precache entries) |
| `e2e/pwa-shell.spec.ts --project webkit-landscape --workers=2` | 39.23 → 45.61 | 54 s (PW 51.6 s) | **PASS** (18 passed, 1 skipped Chromium-only SW test) |
| `e2e/pwa-shell.spec.ts --project webkit-portrait --workers=2` | 44.93 → 47.50 | 44 s (PW 42.8 s) | **PASS** (18 passed, 1 skipped) |
| `e2e/pwa-shell.spec.ts --project chromium-landscape --workers=2` | 45.99 → 53.43 | 57 s (PW 54.6 s) | **PASS** (19/19) |
| `e2e/b11w-sync-status.spec.ts --project webkit-portrait --workers=2` | 53.16 → 51.57 | 63 s (PW 1.0 m) | **PASS** (10/10) |
| `e2e/b11w-sync-status.spec.ts --project webkit-landscape --workers=2` | 50.81 → 46.56 | 54 s (PW 52.2 s) | **PASS** (10/10) |
| `e2e/b11w-sync-status.spec.ts --project chromium-landscape --workers=2` | 47.56 → 43.29 | 34 s (PW 32.9 s) | **PASS** (10/10) |
| `e2e/b11w-sync-layout.spec.ts --list` | — | — | 14 tests across 7 projects (`webkit-landscape`, `webkit-portrait`, `chromium-landscape`, `webkit-pro13`, `webkit-1024`, `webkit-split`, `webkit-slim`) |
| `e2e/b11w-sync-layout.spec.ts` (each of the 7 projects, one command each, `--workers=2`) | 43.29 → 40.35 | 25–53 s each (4 m 14 s total) | **PASS** (2/2 on all 7 projects = 14/14) |
| `npm run build && npm run check:bundle` | 31.56 → 31.66 | 7 s | **PASS**: Initial JS **192.9 KB** gz (vs 192.7 KB on `6091088`, limit ≤ 200.0 KB), Editor **223.3 KB** gz (≤ 250.0 KB), Precache **9.89 MB** raw / 383 files (≤ 12.00 MB) |

## 2. Numbered issues

None.

## 3. Mutation table (and base `61c1a99` reproduction)

All mutations and base reproductions ran in temporary copies under `/tmp` (`/tmp/nen-t9ar-mut` from `dde945b`,
`/tmp/nen-t9ar-base` from `61c1a99`, both with `cp -al` for `node_modules`) and were deleted when finished. The worktree
was never mutated.

| Check / Mutation | Location (`file:line`) | Suite / Test run | Result |
|---|---|---|---|
| Base `61c1a99` quarantine forced-hold (phase-1 sequence + T3) | `61c1a99` `e2e/b11w-sync-status.spec.ts` | `quarantined: card badge` (`webkit-portrait`) | **RED** (`Expected: 0, Received: 1` for `[data-safety-banner="anotherTab"]`) |
| Fixed `dde945b` quarantine forced-hold (same sequence) | `dde945b` `e2e/b11w-sync-status.spec.ts` | `quarantined: card badge` (`webkit-portrait`) | **GREEN** (1 passed in 26.1 s; no banner, sync chip clicked) |
| M1: drop offline guard | `src/app/pwaEvents.ts:143` (remove `if (!online) return false;`) | `src/app/pwaEvents.test.ts` | **RED** (3/6 failed: offline, offline before composition, reconnect) |
| M2: always call `preventDefault()` | `src/main.tsx:27` (`pwaStatus.notifyPreloadError(); event.preventDefault();` + rebuild `dist-e2e`) | `e2e/pwa-shell.spec.ts -g "offline, vite:preloadError is not prevented"` (`chromium-landscape`) | **RED** (`pwa-shell.spec.ts:568`: expected `[false, false]`, received `[true, true]`) |
| M3: skip panel close | `src/app/library/lazySheets.tsx:85` (remove `closeRef.current?.();`) | `src/app/library/lazySheets.test.tsx` | **RED** (4/11 failed: all 4 failed cold-open cases) |
| M4: skip danger toast | `src/app/library/lazySheets.tsx:84` (remove `showToast(...)`) | `src/app/library/lazySheets.test.tsx` | **RED** (4/11 failed: all 4 failed cold-open cases) |
| M5: leave `online` listener attached after unmount | `src/app/library/lazySheets.tsx:141,147` (remove `window.removeEventListener('online', warmAgain)`) | `src/app/library/lazySheets.test.tsx` | **RED** (3/11 failed: all 3 `warmLibrarySheetsWhenIdle` cases) |
| M6: T3 banner check proof | `e2e/b11w-sync-status.spec.ts:201` on broken base `61c1a99` | `goes offline with the count of saved changes` (`webkit-portrait`) | **With T3: RED** (`Expected: 0, Received: 1`). **With T3 removed: passed silently** despite the false banner |

## 4. Branch composition (`git merge-tree --write-tree --name-only HEAD <ref>`)

| Target branch | Target SHA | Exit | Conflicts |
|---|---|---|---|
| `Kav-1n/q3-faults` | `e6bee1e` | 1 | `docs/KNOWN_ISSUES.md` (T9a merged main `6091088` at `61c1a99` while Q3 branched earlier; T9a did not edit `docs/KNOWN_ISSUES.md`) |
| `Kav-1n/d4a-tokens` | `dafdd55` | 0 | None (tree `71768ed9f443…`) |
| `Kav-1n/t10a-toasts` | `4dc0d78` | 0 | None (tree `c821f68ca038…`) |
| `Kav-1n/t10b-elements` | `f350ce4` | 0 | None (tree `e0dd23f4ae32…`) |
| `Kav-1n/t10c-tests` | `6365784` | 0 | None (tree `4abdbb1f6f75…`) |
| `Kav-1n/d4b-library` | `d897c0b` | 0 | None (tree `a59e8e913c1f…`) |

## 5. Checked and fine

- **Allowed paths:** `git diff --name-only 61c1a99...dde945b` contains 10 files (`docs/notes/T9a.md`,
  `e2e/b11w-sync-layout.spec.ts`, `e2e/b11w-sync-status.spec.ts`, `e2e/pwa-shell.spec.ts`,
  `src/app/library/index.tsx`, `src/app/library/lazySheets.test.tsx`, `src/app/library/lazySheets.tsx`,
  `src/app/pwaEvents.test.ts`, `src/app/pwaEvents.ts`, `src/main.tsx`), all within the coordinator's rulings.
  `docs/KNOWN_ISSUES.md` and `docs/task-specs/B14.md` are untouched.
- **Online behaviour and `navigator.onLine` edge cases:** `e2e/pwa-shell.spec.ts:519` retains `[true, true]` online with
  0 reloads; `src/app/pwaEvents.ts:141-145` treats missing `navigator`/`onLine` as online; an error firing immediately
  after reconnecting reports and prevents as online (`pwaEvents.test.ts:54-62`, `pwa-shell.spec.ts:575-586`); a browser
  reporting `onLine: true` with no network behaves identically to before (no regression; residual risk noted in
  `docs/notes/T9a.md:235-237`).
- **P2 recovery and focus:** all five sheets (`NewNotebookSheet`, `NameSheet`, `MoveSheet`, `TagsSheet`,
  `SmartViewSheet`) share `lazySheet()` (`src/app/library/lazySheets.tsx:45-121`), with `FolderPicker` as a shared
  chunk dependency. On a failed cold open of `NewNotebookSheet` in the browser (`pwa-shell.spec.ts:664` probe), the
  panel closes, `library.operationFailed` (existing string, no new copy) shows once, and `document.activeElement`
  returns cleanly to `<button>New</button>`. `warm()` catches rejections inside `load().then(..., () => false)`, so no
  unhandled promise rejection escapes when all 4 chunks fail simultaneously offline, and no reload loop or repeated
  toast occurs. `warmLibrarySheetsWhenIdle()` cleans up both its timer/idle callback and its `online` listener on
  unmount (`src/app/library/index.tsx:248`).
- **`OFFLINE_LOAD_ERROR` (`e2e/pwa-shell.spec.ts:55-56`):** allows only standard failed-fetch messages and the exact
  `[keymap] load failed TypeError: (Importing a module script failed|Failed to fetch dynamically imported module)` line
  for both WebKit and Chromium, hiding no other error.

## 6. Unverified

- **Real iPad Safari and the installed Home Screen app** (offline first session with `clientsClaim: false`, HTTP cache
  behaviour on real iPadOS, and captive-portal / dead-Wi-Fi `onLine: true` behaviour) are **unverified** here.
- **Full `npm run ci`:** not run here; train 10's full CI is the merge gate.
