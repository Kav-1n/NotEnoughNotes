# B12-fix — coordinator rulings on the B12 review (2026-12-08)

Review: `docs/notes/B12-review.md` (`d4548a9` on `Kav-1n/b12-review`), by gemini-4-carbon, of the code at `1c0908c`
(review head `76abf3d`). Verdict FIX NEEDED: 0 blockers, 2 majors (issues 1 and 2), 1 minor (3) and 2 nits (4 and
5). The coordinator accepts every issue, with the rulings below. Aim to make this the only round: after the re-check,
findings below major go to `docs/KNOWN_ISSUES.md`.

The fixer is claude-opus-5-5, the B12 builder, in its worktree on `Kav-1n/b12-gestures` (port 5883);
gemini-4-carbon re-checks. B3x and B13 are built on B12, so this round is on the critical path: aim to send
worker_done by 15:30 UTC. Paths: B12's allowed paths (`docs/task-specs/B12.md`) plus `src/ui/strings/editor.ts` for
B12's keys only.

## Merge first

1. Ticket 130 is already cancelled. Queue no full CI: a merge train is B12's merge CI.
2. Merge, in this order: `Kav-1n/b12-review` (the review note), then `9a66952`, the head of merge train 3
   (integration `a080f17`, P1, B3-fix3 and B3-fix4, the lasso work, T1's E2E hardening and the 15 s expect
   timeout). Merge that commit, not the `Kav1n/train-3` branch. Only `playwright.config.ts` conflicts: take
   `9a66952`'s side whole (it contains the 60-minute `globalTimeout` you cherry-picked, plus
   `expect: { timeout: 15_000 }`).
3. P1 split the strings (`docs/notes/P1.md`): editor-only keys live in `src/ui/strings/editor.ts`, and
   `scripts/catalogue-guards.test.ts` checks it. Move B12's `shortcuts.*`, `hud.*` and `editor.*` keys into a
   `// region B12` block in `editor.ts`, each with its `// src:` line; `settings.*` keys stay in `en.ts` (P1 keeps
   `settings`, `sync` and `onboarding` in core). Keep in core any key that the library route renders or that code
   loaded on every start uses.
4. Then make the guards pass. A lazy chunk that renders editor-only keys imports `src/ui/strings/registerEditor.ts`
   in its entry file, as the guard message says. Put that import in the chunk that renders them (the
   `ShortcutOverlay` chunk), not in `appKeyboard`, which loads on every start; if `appKeyboard` itself needs a few
   editor-only keys, keep those keys in core instead. `src/ui/strings/strings.test.ts` passes too.

## Rulings

1. **Issue 1 major, the grazing group timer.** A touch is released only after it has itself survived
   `palm.grazingMs` from its own down event.
   - In `dropFromGroup`, cancel the group's timer and clear the group when its last member leaves.
   - In `touchDown`, never join a group whose members have all ended. When joining a live group, move the group's
     deadline to the new touch's down time plus `grazingMs`, so the group releases only once every member has
     survived its own window.
   - Tests: probe P5a on the shield (Touch 2 is rejected when the Pen arrives at `t = 55`, with 0 releases) and P5b
     on a real `Engine` with `createBallpoint` in Draw mode (0 strokes, one `palm` event). Add a seeded fast-check
     property over random interleavings of touch down, move, grow, up and cancel and Pen arrivals: no touch is
     released before its own down plus `grazingMs`, and no touch whose window a Pen arrival falls inside is ever
     released.
2. **Issue 2 major, `pointercancel` on a held touch.** A touch cancelled while it is still held never reaches a
   tool, an interceptor or the recogniser. In `shield.ts`, handle `cancel` apart from `up`: a held touch leaves its
   group and is dropped at once. In the `router.ts` B12 hooks, discard that contact's held buffer, release its token
   and untrack it, with no replay. It is not a palm: emit no `palm` event and show no finger-draw tip.
   - Tests: probe P4b (`palm.grazingMs = 100`, `palm.cancelShortMs = 60`, cancel at `t = 70`), and the default
     config with the grazing timer delayed past 80 ms. Each asserts 0 strokes, 0 `tool.onPointerDown` calls, no
     wet-ink draw, and no `pageUnavailable` announcement over an unopened page.
3. **Issue 3 minor, the stale `lastTap`.** Clear `lastTap` in `enterMulti`, when `moveOne` enters `'scroll'` or
   `'drag'`, in `fireLongPress`, and in `onLift` on a cancel. Tests: both P8b sequences (tap, 2-finger Undo, tap;
   tap, 1-finger scroll, tap) end in `selection.selectAt`, not `toggleZoom`; the existing double-tap tests still
   pass.
4. **Nit 4, the preset filter.** Add `searchKeys` to folded rows, as the review suggests, and match on it.
   Test: each of `1` to `9` finds the "Favorite presets 1–9" row.
5. **Nit 5, raw pixels.** Use existing tokens from `src/design/tokens.css` (check each name there; add no token) or
   `calc()` of existing tokens, and logical properties (`padding-block`, `padding-inline`) instead of physical
   shorthand. Touch targets stay at least 44 × 44 pt.

The two Q2 toast notes (the toast outside a landmark, and the `.toast` width at narrow widths) need no B12 change;
the coordinator files them in `docs/KNOWN_ISSUES.md`.

## Done means

- Each ruling is met. Show in the note that the new tests for issues 1, 2 and 3 and nit 4 fail without their
  fixes.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Run
  `npm run build:e2e` after source changes, before a single-spec run.
- Green before worker_done:
  - typecheck (including `tsconfig.ink.json`) and ESLint;
  - Vitest at `--maxWorkers=2` of `src/engine/palm`, `src/engine/gestures`, `src/engine/input`, `src/ink`,
    `src/app/keyboard`, `src/app/editor/hud`, `src/ui/strings` and `scripts/catalogue-guards.test.ts`;
  - `npm run build`, `check:bundle` and `check:dist`. Library initial JS stays within B12's ruled +3,277 B gz of
    the `9a66952` build (take that figure from stage 6 of
    `~/.local/state/NotEnoughNotes/ci-logs/train3-20261208-125111.log`, or build your merge commit before the fix
    commits); the key move should shrink B12's share, so record the new delta;
  - single-spec Playwright at `--workers=2`: `gestures-touch`, `gestures-keyboard` and `gestures-hud` on
    `chromium-landscape` and `webkit-landscape`.
- No CI ticket: a merge train runs the full CI.
- Add a "Fix round" section to `docs/notes/B12.md`: the rulings with commits, the commands with results, the failure
  evidence and the bundle numbers. Commit with clear messages, do not push, then send worker_done with the head.
