# TAPE-PERF: the tape actions no longer decode the page on every re-render (hand-off note)

- **Task:** `task_d9ebcce6b43b` (2026-12-22/23). Branch `Kav-1n/tape-perf`, from `e9c6eed1` (`Kav-1n/zoom-smooth`).
- **Cause (ZOOM-SMOOTH section 3, cause 1):** `tape.revealAll` and `tape.hideAll` `enabled()` decoded every stroke of
  the current page each time the toolbar re-rendered.

## Fix (`bf723161`, `src/engine/tape/toggle.ts`)

`pageHasTapeInState` remembers each stored record's tape state (`covered`, `revealed`, `other`) in a `WeakMap` keyed by
the record's `Uint8Array`.

Why this and not a per-page count or a revision cache: records are replaced, never edited in place (`setStroke` stores a
copy; a remote or restored update brings new arrays). So there is nothing to invalidate, no observer order to get wrong,
and no new state in the stroke index. Old entries are collected with their arrays.

Cost that remains: each call still lists the page's stroke ids (under 1.5 ms per written stroke at 3,200 strokes, both
actions together), and the first call after a page opens decodes it once.

## Tests (`src/engine/tape/tapeState.test.ts`)

- A repeat call on an unchanged page decodes nothing, and a new stroke decodes only itself. On the old code this fails
  (40 decodes where 20 are expected).
- The answer stays right after: add, erase, undo, redo, reveal, a move (new bytes under the same id), paste and page
  duplicate (the same bytes on another page), page switch, changes from another device (reveal, add, delete as remote
  updates), and a restore into a fresh document.

These run on the real page accessor and history. Lasso, paste, duplicate, sync and restore are exercised as the writes
they make, not through their UI.

## Measurement

Same probe, before (`e9c6eed1` build) and after (fix build), alternated: 30 strokes of 20 moves on the 3,000-stroke page,
6 runs per build per round, 2 rounds, one `heavy.sh` job (the only heavy slot), 2026-12-23 00:21–00:36 UTC, 1-minute load
1.4–4.8, `perf-chromium`, 1 worker. Times are CDP `ScriptDuration` and `TaskDuration` per stroke.

| ms per stroke (p50 / p95, n = 12) | Script before | Script after | All tasks before | All tasks after |
|---|---|---|---|---|
| 3,000-stroke page | 58.6 / 65.1 | **11.4 / 14.8** | 150 / 177 | 105 / 137 |
| Page of 20 strokes (grows to about 260) | 12.8 / 15.3 | 9.2 / 11.4 | 96 / 149 | 104 / 129 |
| 200-page notebook | 15.6 / 19.8 | 9.6 / 13.1 | 124 / 160 | 100 / 129 |

"All tasks" includes software raster and compositing, which vary with the machine; read the script columns.

## Other toolbar items (CPU profiles, 250 µs sampling, ms per written stroke)

| Under `toolbarItems` | 3,000 strokes | Light page | 200 pages |
|---|---|---|---|
| Total before | 51.7 | 7.2 | 8.6 |
| Total after | **1.56** | 0.46 | 0.45 |
| `tape.hideAll` after / before | 0.91 / 50.1 | 0.04 / 3.2 | 0.07 / 3.9 |
| `tape.revealAll` after / before | 0.45 / 1.4 | 0.17 / 3.7 | 0.15 / 4.4 |
| Every other item, each | ≤ 0.04 | ≤ 0.04 | ≤ 0.03 |

(Before, the two tape rows differ on the dense page because `hideAll` found no revealed tape and so decoded every stroke,
while `revealAll` stopped at the first covered one.)

**Nothing else in the toolbar grows with the page**, so nothing else was changed. Read from code, not per-render:
`selection.selectAll` `enabled()`, clear page and the image actions also walk the page's strokes or items, but they are
not toolbar or More rows, so they run only on a key press or menu open (cheap: ids only, no decoding). `page.*` actions
call `pages.list()`, which grows with page count; it did not show up at 200 pages.

## Checks

One `heavy.sh` job, 2026-12-23 00:36 UTC, all exit 0: `format:check`, `lint`, `typecheck`, `vitest run src/engine/tape
src/app/editor` (410 passed), `build`, `check:bundle` (editor chunk 248.9 of 250 KB), `build:e2e`, and Playwright
`b3-ink`, `b3x-ink-extras`, `b3-toolbar`, `b3-tools`, `b3s-lasso-options`, `c6b-menu-arrows`, `u1-a11y`, `hf4a` on all
default projects (143 passed, 4 skipped).

The probe was a temporary spec and is not committed.
