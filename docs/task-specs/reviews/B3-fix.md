# B3-fix — coordinator rulings on the B3 review (2026-12-08)

Review: `docs/notes/B3-review.md` on `Kav-1n/b3-tools` (`da2c169`), by claude-opus-5-5, of the code at `29c6d52`.
Verdict FIX NEEDED: 0 blocker, 3 major (issues 1 to 3), 9 minor (4 to 12) and 15 nits (13 to 27). The coordinator
accepts every finding except nit 24, and rules issues 2 and 9, which the reviewer left to the coordinator.

The fixer is gemini-4-neon, the B3 builder, in its worktree on `Kav-1n/b3-tools` (port 5881); claude-opus-5-5
re-checks. First run `git merge Kav1n/feat-notenoughnotes-ipad-app`: integration now holds B9, B9i, OB3b's owner
blocks and `d6c083e` (20 s timeouts for the fast-check suites). Keep both sides of every owner block when you resolve
conflicts. Paths: B3's allowed paths (`docs/task-specs/B3.md`), the out-of-block edits that ruling 9 accepts, the new
files these rulings name and one U1 exception (ruling 13, nit 25).

## Rulings

1. **Issue 1 major, the draw-and-hold adjust (SHP-1).** Make the adjust relative. At the snap, record the pointer
   position and the fit. Moves within `INPUT_CONFIG.snapDriftPt` of that point, and pressure-only or tilt-only
   moves, leave the fit exactly as snapped. Beyond that distance, apply the delta since the snap:
   - rectangle and ellipse: in the shape's local (rotated) frame, move the bounding-box corner or edge nearest the
     snap point by the delta and anchor the opposite side; for an edge, only the delta along its normal applies;
   - triangle and polygon: scale about the centroid by the current distance from the centroid over the snap-time
     distance (no scaling if the snap-time distance is under 1 pt);
   - line and polyline: keep today's end-point rule.

   Unit tests in `src/engine/tools/`: a circle closed at the top, a rectangle closed mid-edge, a 30° rotated
   rectangle and a triangle closed mid-side keep their snap-time parameters exactly after a 0.3 pt move and after a
   pressure-only move. A 20 pt drag moves the nearest corner or edge by 20 ± 0.5 pt while the opposite side stays
   within 0.5 pt. Undo 1 restores the raw stroke, undo 2 removes it. Show in the note that these tests fail on
   `29c6d52`.
2. **Issue 2 major, gesture prefs reach the pens through an engine-private channel.** Delete `snapEnabled?()` and
   `snapDelayMs?()` from `ToolSettingsApi` (`src/engine/types.ts`) and from `settings.ts`, and delete the `?? true`
   and `?? 450` literals in `pen.ts` and `highlighter.ts`. Add `src/engine/tools/gesturePrefs.ts`, which the
   `@/engine/tools` barrel does not re-export. It holds a module-level `WeakMap` keyed by the object the tools
   receive as `ctx.settings`, filled by `createToolSettings` with a reader of the live `prefs.get('gestures')` value.
   The pens and the highlighter read `snap.enabled` and `snap.delayMs` through it at each pointerdown. When no entry
   exists (the engine's default settings, harnesses), it returns `DEFAULT_GESTURES` from `@/model` (B2's defaults);
   B3 keeps no copy of a gesture default. Tests: a pen built through the real engine and `installTools` reads the
   bound values; a changed `snap.delayMs` applies to the next contact at 300 ms and at 1000 ms; `snap.enabled` false
   disables the snap; an unbound settings object yields `DEFAULT_GESTURES`, compared with that constant, not a literal.
3. **Issue 3 major, the missing E2E.** Ship every E2E in `B3.md` (Tests, E2E) in `e2e/b3-ink.spec.ts` (INK-1 to
   INK-5), `e2e/b3-shapes.spec.ts` (SHP-1 with an adjust before lift for the rectangle and the ellipse, SHP-2) and
   `e2e/b3-toolbar.spec.ts` (TOOL-1 to TOOL-3, the in-context entry points of item 17, axe on every popover, on the
   compact sheet and on the radial in light and dark). Each runs alone on port 5881. Untagged tests run on the three
   default projects; tag only the width and clipping checks `@layout`, and set 744 and 834 pt widths in the test.
   Keep each new file under about 90 s per project on an idle machine: seed state through the `e2e/support/` helpers
   unless the UI path is what the test checks, and use no fixed waits except a hold, whose length comes from the pref
   value. Retitle the four tests in `e2e/b3-tools.spec.ts` to say what they check.
4. **Issue 4, tests that can fail.** After driving every B3 write path (save, rename, reorder and delete a preset;
   add and delete a custom colour) in the overlay and in Settings, assert that
   `setSpy.mock.calls.some(([k]) => k === 'presets' || k === 'palette')` is false; the overlay gets its own spy test.
   Drop or rewrite the test that calls B2's setters directly, and the spy assertion that the test's seeding satisfies.
   Fix the title at `toolsUi.test.tsx:111` or make the test reorder a preset. E2: after blur, hidden and lost capture
   the wet ink is cleared, nothing is committed, and a later move or up for that pointer does nothing. E1: compare
   wet and committed geometry point by point within a tolerance, and add a snapped case. Mutations M1 and M2 of the
   review must turn the spy tests red; say so in the note.
5. **Issue 5, the initial chunk.** Move the `tools.state` default and validator into a module that imports neither
   `@/ink` nor anything that does (for example `src/engine/tools/toolsState.ts`, literal defaults), and import it in
   `src/app/services/device/keys.ts`. A unit test pins those literals to `PEN_PALETTE`, `HIGHLIGHTER_PALETTE` and
   `TOOL`. Re-measure with `npm run build` and `npm run check:bundle`: the initial chunk must be within 2 KB gz of the
   integration base you merged. Record both numbers and the real chunk names in the note.
6. **Issue 6, the missing unit tests.** Add every test the review lists: the UI action declarations, the chrome
   binding's prop mapping, a reorder writes only the moved entry's `order`, `setGesture` only with `'snap.enabled'`,
   `prefs.toolbar` written whole, the eraser (rbush after a delete and after a split, `HistoryBusyError`, one gesture
   over many strokes), a drift of exactly `snapDriftPt`, the highlighter lock at `angleLockToleranceDeg` and just
   over, the morph with and without reduced motion, and `page.clear` confirming at 21 items but not at 20. Every
   threshold comes from `INPUT_CONFIG`, prefs or the named constant, never a literal.
7. **Issue 7, the morph.** Draw it. Resample the raw samples and the fitted shape's samples to the same count by arc
   length, align the start and the direction, and interpolate by `progress` over `INPUT_CONFIG.snapMorphMs`. Under
   reduced motion, draw the final shape once with no ticks. Ticks stop at progress 1. Only the wet layer changes; the
   commit path stays the same. Unit-test progress 0, 0.5 and 1 and the reduced-motion path.
8. **Issue 8.** `palette.radial` uses `ctx.point ?? viewport centre` for every source. Test `source: 'menu'` with
   a point.
9. **Issue 9, edits outside B3's blocks: accepted.** These stay: the top-level `// region B3` of inline types in
   `src/engine/types.ts` and its `PaletteSwatch` import, `'tools.state'` in the `keys` array of
   `deviceSettingsAdapter.ts`, the import at the top of `keys.ts`, and the edits to `src/test/services.ts` and
   `src/app/services/device/device.test.ts`. List each one accurately in the note.
10. **Issue 10, one source per type.** `PenToolId`, `EraserMode`, `EraserOptions`, `ToolsState` and `StoredPreset`
    are defined once, in the B3 region of `src/engine/types.ts`; `prefs.ts` imports them. Declare `PEN_TOOL_IDS` with
    `satisfies readonly PenToolId[]` plus a compile-time equality check of its element type and `PenToolId`, so a pen
    id added to one but not the other fails `tsc`.
11. **Issue 11.** Record the local pointermove p95 for the fountain pen and the highlighter on chromium-landscape,
    marked "Chromium on the server, not an iPad number", with the method.
12. **Issue 12.** Add `.dangerBtn:disabled { color: var(--text-disabled); cursor: default; }`.
13. **Nits.** Fix nits 13 to 23 and 25 to 27 as the review proposes, with these details:
    - 13: with no confirm hook installed, `page.clear` refuses above 20 items (no write, returns false); unit test.
    - 14: the B3 members of `EngineStrings` become required, and the English fallbacks go.
    - 17: a trailing debounce for the `tools.state` write. In-memory state stays current, and the write is flushed
      when a popover closes, on `pagehide`, on `visibilitychange` to hidden and on destroy. Test that a change
      followed at once by destroy is persisted.
    - 18: do not snap when the raw stroke would split; the raw stroke commits as usual.
    - 19 and 20: use the tokens the engine already draws with if there are any, else named constants with `// src:`
      comments.
    - 22: use `toolOptions.addCustomColor`; disable Delete unless the colour is a saved custom colour; a 6-digit
      hex keeps the current alpha; `role="group"` on the labelled `div`; `tabpanel` roles; pointer capture on the
      colour square.
    - 23: the hub shows the whole slot name (two lines at most), and Tab leaves the menu (APG menu pattern).
    - 24, **rejected**: the ballpoint keeps `pencil` (`docs/design/iconography.md` §2.1). B3x's Pencil uses
      `pencil-line`, and V1 item 10 reviews the pair.
    - 25, **U1 exception**: in `src/ui/icons/Icon.tsx` add one import and one `ICON_MAP` entry,
      `'chevron-up': ChevronUp` (lucide-react 1.88.0, ISC, exports `ChevronUp`), extend `Icon.test.tsx` if it counts
      names, and use `chevron-up` and `chevron-down` for Move up and Move down.
    - 26: compare the action id and its args.
    - 27: render the puck-corner control at 320 pt in a component test; every segment keeps a 44 pt target, or the
      control falls back to icons with accessible names.
14. **The note.** Correct the feature table, the checklist (lines 81, 87 and 88), the bundle numbers and the list of
    out-of-block edits. Record the `EditorChrome` `moreOpen` workaround as an accepted deviation. Add a section
    "Review fixes (2026-12-08)" that maps each ruling to its commits and tests.

## Coordinator decisions

- B3's `DockPopover` and `ToolOptionsPopover` use U1's `Popover`, which B9-fix2 changes. If B9-fix2 or B1b-fix
  Stage B lands on integration before your final CI, merge integration again before that CI.
- The coordinator records `chevron-up` in `docs/design/iconography.md` and the `EditorChrome` `moreOpen` follow-up
  for U1 in `docs/KNOWN_ISSUES.md` at merge, and tells B3x that a new pen id goes into both `PEN_TOOL_IDS` and the
  `PenToolId` union in `src/engine/types.ts` (ruling 10).

## Done means

- Each ruling is met. The tests for rulings 1, 2, 4, 7 and 8 fail on the code at `29c6d52`; the note shows how.
- Playwright serves `dist-e2e/`: run `npm run build:e2e` after source changes before a single-spec run.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`.
- Typecheck, ESLint, the `src/engine/tools`, `src/app/editor` and `src/app/services/device` unit tests, and
  single-spec runs of the four B3 E2E files on chromium-landscape are green. Run `b3-shapes.spec.ts` and
  `b3-toolbar.spec.ts` once each on webkit-portrait for the touch path; no other WebKit runs.
- The full CI passes once at the end, through the queue only:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5881 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  WebKit failures in `e2e/editor-core.spec.ts` belong to B1b-fix while Stage B is not on integration: name them in
  the note and do not chase them. If those are the only failures, run `npm run ci -- --from 8` directly (stages 8
  and 9 are light) and record the result.
