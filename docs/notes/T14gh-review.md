# T14gh Review — palm shield fixes for train 14 (T14g, T14h)

Date: 2026-12-10 (UTC). Reviewer: Gemini 4 Neon. Range reviewed: `1590bcc3..d7839db6` (branch `Kav-1n/t14gh-review`,
created at builder's head `d7839db6`, base `1590bcc3`, train 14 head `8c1d5f4b`).

## Verdict: **PASS** (0 blocker, 0 major, 1 minor, 1 nit)

Both T14g and T14h match the contract in `/tmp/coordmsg/train12/brief-T14gh.md` and the coordinator's ruling. Scope,
bundle deltas, event ordering, bounded verdict retention, fail-first checks, merge cleanliness, H1 checklist rows,
proposed ADR-0006 wording, and the hand-off note (`docs/notes/T14gh.md`) are all sound.

## Findings

1. **MINOR — `src/features/text/handles.ts:44-48` (`frameForTarget` resize-pill branch) and T14h resize-pill placement
   have no unit/integration test.**
   - Where: `src/features/text/handles.ts:44-48`, `src/features/text/integration.test.ts:926-1015`,
     `src/features/text/handles.test.ts:110-131`.
   - Detail: All 7 T14h tests in `src/features/text/integration.test.ts` arm only the move grip (`arm()`), and
     `src/features/text/handles.test.ts` calls `consumeTap` only for `'move'`. As a result, `handles.ts:44`
     (`const sign = kind === 'end' ? 1 : -1;`, statement 18 and both arms of ternary branch 3) is the sole uncovered
     line in `src/features/text/handles.ts` (95.81% stmts / 84.92% branches / 100% funcs / 99.39% lines), and the
     T14h resize-pill path is verified only at the E2E level (`e2e/t14-palm.spec.ts:169-193`).
   - Fix: Add a unit test in `src/features/text/handles.test.ts` exercising `consumeTap` with `'start'` and `'end'`
     armed (covering `handles.ts:44-48`), or an integration test in `src/features/text/integration.test.ts` arming a
     resize pill (`[data-handle="end"]`) and checking palm/relaxed rejection followed by finger resize and Undo.
     Non-blocking because `controller.ts:528-529` is shared across all handle kinds, `e2e/t14-palm.spec.ts:169-193`
     verifies the right resize pill on Chromium and WebKit, and `handles.ts` stays well above ADR-0007 §4 thresholds.

2. **NIT — `e2e/t14-palm.spec.ts:169-193` omits a relaxed-touch step on the resize pill.**
   - Where: `e2e/t14-palm.spec.ts:181-184`.
   - Detail: The move-grip test (`:142-167`) checks both a 115 × 125 palm (`palmTap`) and a 93.8 pt relaxed touch
     (`touchTap(..., 93.8, 320)`), whereas the resize-pill test (`:169-193`) checks only the 115 × 125 palm before
     the fingertip tap.
   - Fix: Add `await touchTap(page, target, 93.8, 320); await expectUnplaced(page, host, handle, before);` after
     `:182` for symmetry with the move-grip test.

## Checklist verification (items 1–14)

1. **T14g (`arrive()` guard & `onPalm` decision):** `src/engine/palm/shield.ts:421` adds `if (!k.ended) palms.add(k.id);`,
   matching the chord-cancel (`:490`) and `rejectRelaxed` (`:704`) guards while keeping `touches.delete`,
   `dropFromGroup`, `hooks?.reject`, and `report('pen', id)`. `docs/notes/T14gh.md:62-66` justifies keeping
   `onPalm('pen', id)` for a lifted held touch (it reports a rejection whose buffered tap was dropped, matching HF4e
   item 17 and `rejectRelaxed`), and the code matches.
2. **T14g tests:** `src/engine/palm/shield.test.ts:945-1014` covers lifted held touch before pen `down` and `hover`
   (later finger inside the trailing window is held and released once real palms lift) and held + live touches still
   down (both become palms and feed the trailing rule until they lift).
3. **T14h ruling:** Every palm path (`reject`, chord cancel, `arrive`, `rejectRelaxed`) routes through `report()` →
   `mark(id, 'palm')` (`shield.ts:385-394`), and relaxed touches (down `:507`, move `:553`) call `mark(id, 'relaxed')`
   without downgrading `'palm'`. `src/features/text/controller.ts:528-529` returns early on `'palm'` or `'relaxed'`
   before `consumeTap`, leaving the handle armed, edit open, and history/selection untouched. Accepted fingers, Pencil,
   mouse, and unseen touches behave as before; one Undo restores.
4. **Verdict API:** `src/engine/gestures/touchVerdicts.ts` provides a narrow, typed overlay-keyed registry
   (`registerTouchVerdicts`, `touchVerdict`, `TouchVerdict`, `TouchVerdictSource`). `src/engine/gestures/index.ts:128`
   registers `shield.touchVerdict` and unregisters on destroy (`:354`). `src/features/text/controller.ts:4` imports
   only `touchVerdict` from `@/engine/gestures/touchVerdicts` (no shield internals).
5. **Event order & bounded retention:** Verdict is read on `pointerup` (`controller.ts:528`), catching mid-tap
   reclassifications (pen arrival, growth, chord cancel, `rejectRelaxed`). `seen` outlives `pointerup` until the next
   `touchDown`, so both document-first and window-fallback-first `pointerup` orderings produce the same verdict
   (tested in `integration.test.ts:926-946`). `touchDown` (`shield.ts:468-471`) prunes all entries not in `touches` or
   `palms` and resets `seen.set(id, 'finger')`, keeping `seen` bounded and judging reused pointer IDs afresh.
   `destroy()` clears `seen` (`:730`).
6. **Decision tests:** Palm at down (size, lockout, edge, trailing rule), palm mid-tap (pen hover/down, growth,
   `rejectRelaxed`, chord cancel), relaxed (down and growth), accepted finger, pen, and mouse are covered across
   `shield.test.ts`, `touchVerdicts.test.ts`, `shieldEngine.test.ts`, and `integration.test.ts`; resize-pill coverage
   is noted in Finding 1.
7. **E2E (`e2e/t14-palm.spec.ts`):** Uses `palmContact` and `fingerSequence` from `e2e/support/fingers.ts`, verifies
   gesture snapshot `{ reason: 'size', pointerId: 301 }`, checks box immobility, armed state, live edit, fingertip
   placement, and single-step Undo for both move grip and right resize pill. Passes on both `chromium-landscape` and
   `webkit-landscape` with no WebKit skip.
8. **Fail-first:** Independently re-checked in a `/tmp/t14gh-review-mut` archive of `d7839db6` (symlinked
   `node_modules`, removed afterwards):
   - Reverting `if (!k.ended)` in `shield.ts:421` failed 2/3 T14g tests in `shield.test.ts` (`down` and `hover` failed;
     still-down control test passed).
   - Reverting the verdict check in `controller.ts:529` failed 5/7 T14h tests in `integration.test.ts` (pen and mouse
     control tests passed) and failed 2/2 tests in `e2e/t14-palm.spec.ts` on `chromium-landscape` (box `x` 452.11 vs
     159.99; box `width` 286.47 vs 136.49).
9. **No regression:** All unit, typecheck, lint, and 12 E2E runs passed with zero failures. ADR-0006 is untouched;
   proposed wording is in `docs/notes/T14gh.md:273-282`.
10. **Scope:** Exact 11 files in `1590bcc3..d7839db6` match the brief's Edit-only list. `e2e/hf4d-pen-window.spec.ts`,
    `e2e/gestures-touch.spec.ts`, `e2e/support/*`, C6b files, UI strings/icons, ADRs, and dependencies are untouched.
11. **Bundle & coverage (`handles.ts` investigation):**
    - `node scripts/bundle-report.ts --base 1590bcc3`: initial JS `195.6 KB → 195.6 KB` (+0.02 KB real); editor chunk
      `247.7 KB → 248.0 KB` (+0.26 KB / +265 B gz; `assets/touchVerdicts-*.js` is 0.1 KB gz). Both within the +0.3 KB
      gz cap and the 250 KB editor budget.
    - Targeted coverage on `src/features/text` (queued ticket 294): `src/features/text/handles.ts` reports 95.81% stmts
      / 84.92% branches / 100% funcs / 99.39% lines. Uncovered line: `L44` (`frameForTarget` resize-pill branch
      `L44-48`, statement 18 and both arms of `branch 3`; see Finding 1). The other 7 uncovered single-line statements
      are pre-existing defensive early-return guards whose `if` lines execute on the false branch (`L152` read-only
      `commit`, `L183` missing item in `down`, `L198` foreign pointerId in `move`, `L204` disarming on drag start,
      `L238` foreign pointerId in `cancel`, `L296` `consumeTap` inside handle wrapper, `L300` `consumeTap` off-page or
      missing item); they are unrelated to T14gh and do not need new tests here.
12. **H1 rows:** `docs/notes/T14gh.md:263-271` drafts `S3-15` (move grip palm + fingertip + Undo, right resize pill
    palm + fingertip + Undo, and hover-capable iPad pen-hover mid-tap) and `S3-16` (T14g quick finger + Pencil
    touch-down). Complete; no missing rows.
13. **Merge:** `git merge-tree --write-tree 8c1d5f4b d7839db6` is clean (zero conflicts):
    `219b6dcf3db3c26118827f3a6ec0d370ea7beaf3`.
14. **Hand-off note:** `docs/notes/T14gh.md` is accurate and complete.

## Commands run and results

Every shell sourced `. scripts/env.sh` first. Direct E2E runs used `E2E_PORT=5967` against one `npm run build:e2e`.

| Command | Result |
|---|---|
| `git merge-tree --write-tree 8c1d5f4b d7839db6` | Clean: `219b6dcf3db3c26118827f3a6ec0d370ea7beaf3` |
| `nice -n 10 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 1590bcc3` | PASS (Prettier, ESLint, 4 `tsc` projects, `vitest related`: 86 files, 1334 passed) |
| `nice -n 10 npm run typecheck` | PASS (all 4 TypeScript projects) |
| `nice -n 10 npm run lint` | PASS (`eslint . --max-warnings 0`) |
| `nice -n 10 node scripts/bundle-report.ts --base 1590bcc3` | PASS (Initial JS `195.6 → 195.6 KB` +0.02 KB; Editor `247.7 → 248.0 KB` +0.26 KB) |
| `nice -n 10 npx vitest run --maxWorkers=2 src/engine src/features/text src/app/editor` | PASS (104 files, 1887 passed, 2 skipped, 52.6 s) |
| `nice -n 10 npm run build:e2e` | PASS (built in 1.88 s) |
| `e2e/t14-palm.spec.ts` (`chromium-landscape` / `webkit-landscape`) | 2 passed (3.8 s) / 2 passed (4.1 s) |
| `e2e/hf4d-pen-window.spec.ts` (`chromium-landscape` / `webkit-landscape`) | 2 passed (1.5 m) / 2 passed (1.4 m) |
| `e2e/hf4c-notes-gestures.spec.ts` (`chromium-landscape` / `webkit-landscape`) | 5 passed (13.4 s) / 5 passed (12.7 s) |
| `e2e/gestures-touch.spec.ts` (`chromium-landscape` / `webkit-landscape`) | 19 passed (1.5 m) / 18 passed, 1 skipped (1.4 m) |
| `e2e/b5-text.spec.ts` (`chromium-landscape` / `webkit-landscape`) | 12 passed (21.2 s) / 12 passed (22.7 s) |
| `e2e/c2b-text-canvas.spec.ts` (`chromium-landscape` / `webkit-landscape`) | 3 passed, 1 skipped (14.9 s) / 4 passed (32.7 s) |
| `/tmp/t14gh-review-mut` mutation 1 (revert `if (!k.ended)` in `shield.ts:421`) | `shield.test.ts -t "T14g"`: 2 failed, 1 passed (expected) |
| `/tmp/t14gh-review-mut` mutation 2 (revert verdict check in `controller.ts:529`) | `integration.test.ts -t "T14h"`: 5 failed, 2 passed; `e2e/t14-palm.spec.ts` (`chromium-landscape`): 2 failed (expected); `/tmp` copy deleted |
| `ci-slot.sh -p 5966` (ticket 294): `vitest run --coverage --coverage.include="src/features/text/handles.ts" src/features/text` | PASS (8 files, 137 passed; `handles.ts` 95.81% stmts / 84.92% branch / 100% funcs / 99.39% lines, uncovered `L44`) |
