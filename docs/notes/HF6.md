# HF6: Export ink trace inside the note (hotfix)

Date: 2026-12-09 (UTC). Builder: Opus (Orca dispatch ctx_b1f4abd3bad5).
Branch: `Kav-1n/ipad-hotfix-6` (base `68f6943`, the hotfix base: live release `4c226b7` plus the HF2 O1 test fix).
Worktree: `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/hf6-trace`. Port 5957.

## Outcome

Done. While the diagnostics HUD shows, the note's More menu ends with an **Export ink trace** row: the Help group,
after Gestures & shortcuts, with the existing `download` icon and Settings' label
`t('settings.diagnosticsExportTrace')`.
It shows under the same condition as Settings' button: the device setting `diagnostics.hud` on, or `isHudForced()`
(`?hud=1` or the e2e hook). It rides the persistent `extraItems` path, so it shows at every width: the popover at 1180
and 1366, and the sheet in compact (375).

A tap, or Enter or Space on the focused row, closes the menu and calls `exportTrace(services.bridge,
services.clock.now())`. That reads the mounted editor's ring through `hudEngine()?.trace.recent()` and downloads
`notenoughnotes-YYYYMMDD-HHMMSS.nentrace.json`. Exporting only reads the ring: recording carries on and nothing is
stopped or cleared (unit and E2E checked).

No new strings, icons, dependencies or settings. No changes to en.ts, ADRs or coordinator-owned docs.

## Files changed

| File | Change |
|---|---|
| `src/app/editor/hud/traceExportRow.ts` | New (44 lines): `TRACE_EXPORT_ROW_ID`, `traceExportRow()` (the `MoreRowItem`), `useHudShown(device)` (setting or forced, live), `saveTraceFromEditor(services)` (Settings' export call and its error log). |
| `src/app/editor/EditorScreen.tsx` | +15/−1: `useHudShown`, `moreExtraItems` gets the row appended while the HUD shows, `activate()` handles the row's id (close the menu, then save). |
| `src/app/editor/EditorScreen.test.tsx` | The `@/ui/toolbar` mock captures the More props; 4 new tests under "EditorScreen More menu: Export ink trace (HF6)". |
| `e2e/hf6-trace-export.spec.ts` | New: 3 tests on chromium-landscape and webkit-landscape. |
| `docs/notes/HF6.md` | This note. |

Commits on `Kav-1n/ipad-hotfix-6`, not pushed:

- `0842672 feat(diagnostics): add Export ink trace to the note's More menu` (EditorScreen.tsx and traceExportRow.ts,
  +59/−1);
- `ca8f87d test(diagnostics): unit and E2E coverage for the More menu trace export` (the unit test and the E2E spec);
- `docs(notes): HF6 hand-off` (this note).

## Tests and commands (every shell ran `. scripts/env.sh` first)

1. **Fail-first, unit.** I wrote the tests before the change and ran them on the base `EditorScreen.tsx`:
   `npx vitest run src/app/editor/EditorScreen.test.tsx --maxWorkers=2` gave **3 failed, 11 passed (14)**:
   - "shows Export ink trace, with the download icon, while the diagnostics.hud setting is on" failed with "expected
     undefined to match object { label: 'Export ink trace', … }";
   - "shows Export ink trace while ?hud=1 or the e2e hook forces the HUD on" failed the same way;
   - "closes the menu, then downloads the mounted editor's trace ring and leaves it recording" failed with "Error: no
     Export ink trace row";
   - "keeps Export ink trace out of the More menu while the diagnostics HUD is hidden" passed on the base, as it
     should: it guards the condition and does not prove the row.
2. **After the change**, the same command: **14 passed (14)**.
3. **Changed-files checks**, `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 68f6943`:
   **PASS**. Prettier and ESLint were clean; `tsc` passed for ink, worker, app and node; `vitest related` ran
   **43 files, 389 tests, all passed**.
4. **E2E**, `E2E_PORT=5957 nice -n 10 timeout 900 npx playwright test e2e/hf6-trace-export.spec.ts
   --project=chromium-landscape --project=webkit-landscape --workers=2`: **6 passed (31.6 s)**. It ran against one
   `npm run build:e2e`.
5. **Fail-first, E2E.** I put the base `EditorScreen.tsx` (68f6943) back temporarily, ran `npm run build:e2e`, then
   `E2E_PORT=5957 nice -n 10 timeout 600 npx playwright test e2e/hf6-trace-export.spec.ts --project=chromium-landscape
   --workers=2 --timeout=45000 --retries=0`. Result: **2 failed, 1 passed (56.4 s)**.
   - Test A and test C both failed with "locator.scrollIntoViewIfNeeded: Test timeout of 45000ms exceeded, waiting for
     getByRole('menuitem', { name: 'Export ink trace' })".
   - Test B (the HUD off, no row) passed, as it should on the base.
   - Afterwards, `git checkout HEAD -- src/app/editor/EditorScreen.tsx` and a fresh `npm run build:e2e` restored the
     branch. The editor chunk has `diagnostics.exportTrace` again, and git is clean apart from this note.
6. **Shots**, `SHOTS=1 NEN_TASK=HF6 E2E_PORT=5957 nice -n 10 npx playwright test e2e/hf6-trace-export.spec.ts -g "every
   width" --project=webkit-landscape --workers=1`: **1 passed**. The files are listed under Shots.
7. **Bundle**, `npm run build && npm run check:bundle`, run on the branch and then on the base `EditorScreen.tsx`.
   Exact bytes come from `checkBundleBudgets('dist')` in `scripts/check-bundle.ts`.

   | Budget | Base (68f6943) | HF6 | Delta |
   |---|---|---|---|
   | Editor chunk JS (gzip) | 226.0 KB (231,428 B) | 226.7 KB (232,104 B) | **+676 B** (budget 250 KB, PASS) |
   | Initial JS (library entry, gzip) | 193.6 KB (198,249 B) | 193.6 KB (198,263 B) | +14 B (budget 200 KB, PASS) |
   | Precache raw total | 9.95 MB, 389 files | 9.95 MB, 390 files | +732 B, +1 file (budget 12 MB, PASS) |

   Most of the editor delta is one new shared chunk. Before HF6, `traceExport.ts` lived inside the Settings chunk
   (`SettingsRows-*.js`). Now Settings and the editor both import it, so Vite split it into `traceExport-*.js`
   (692 B raw, 474 B gzip). That chunk moved out of Settings rather than being added. The row's own code adds about
   200 B gzip to the editor.
8. **Gate (queued, run once at the end)**: **exit 0**. It ran as heavy ticket 164 from 22:10 to 22:18 UTC:
   `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5957 -r "$PWD" -c 'timeout 2700
   dbus-run-session -- sh -c "npm run typecheck && npm run lint && npx vitest run src/ui/toolbar src/app/editor/hud
   src/app/editor/EditorScreen.test.tsx --maxWorkers=2 && npm run build:e2e && npx playwright test
   e2e/hf6-trace-export.spec.ts e2e/gestures-hud.spec.ts e2e/b3-toolbar.spec.ts --project=chromium-landscape
   --project=webkit-landscape --workers=2"'`.
   - typecheck: all 4 TypeScript projects passed (ink, worker, app, node).
   - lint (`eslint . --max-warnings 0`): clean.
   - Vitest: **7 files, 118 tests passed**. I added `src/app/editor/EditorScreen.test.tsx` to the spec's list, because
     the new unit tests live there.
   - `build:e2e`: built.
   - Playwright: **30 passed, 2 skipped (2.2 min)** out of 32. Both skips are the gestures-hud `@layout` test, which
     skips itself on the full projects by design ("full projects run the untagged spec").
   - I added no other specs. Only gestures-hud, hf6 and the perf spec turn the HUD on, and the perf spec never opens
     More. With the HUD off, the More menu is unchanged, so the other More-menu specs cannot see the row.
   - Log: `~/.local/state/NotEnoughNotes/ci-logs/hf6-trace-20261209-215649.log`.

What the E2E proves (`e2e/hf6-trace-export.spec.ts`):

- **Test A** (a real note):
  - It turns the HUD on with ⌥⇧⌘D, which writes `diagnostics.hud`, then draws a pen line.
  - With More open, the row is visible and enabled, its accessible name equals its label ("Export ink trace"), it
    has one icon and a box of at least 44 × 44, and axe is clean.
  - Escape closes the menu, then two fingers pinch at iPad fingertip size (41.7 pt).
  - A tap on More > Export ink trace closes the menu and fires a `download` event; the file name matches. The file
    goes through the app's own `parseTrace`, then:
    - `viewport.pageId` is the open page;
    - `events.length > 0`;
    - there are exactly 2 touch `down`s with width and height ≈ 41.7, plus touch moves;
    - the pen events run down, move…, up.
  - After the export the ring holds the same number of events and the HUD still shows. A second pen line is drawn:
    the stroke count is 2 and the ring grows, so recording continued.
  - Keyboard: More, then End focuses the row (the last one) and Enter saves a second trace. It holds more events, the
    same 2 finger downs and both pen strokes.
  - Hiding the HUD (⌥⇧⌘D) removes the row from the menu.
- **Test B**: with the HUD off from the start, the menu shows its Help group ("Gestures & shortcuts") and no
  Export ink trace row.
- **Test C**: with the HUD forced, the row shows and axe is clean:
  - at 1180 × 820, light and dark (shots);
  - at 1366 × 1024;
  - in the compact sheet at 375 × 820, with a row height of at least 44 (shot).

## Decisions

- **Not a registry action.** A registry action cannot be hidden conditionally, and it would appear in command
  surfaces (the shortcut overlay and command lists) for every user. Instead, the editor appends a plain `MoreRowItem`
  while the HUD shows and handles its id (`diagnostics.exportTrace`, used by no action) in `activate()`, next to
  `back`.
- **Help group, last row.** This is diagnostics, not a share export, so it stays out of Share & export and is easy to
  find at the very bottom of the menu.
- **Close first, then save, both inside the tap.** `setMoreOpen(false)` runs, then `exportTrace` starts in the same
  click handler. Safari therefore treats the `<a download>` as the owner's own action, as Settings' button does today.
  The menu's own `onClose` also fires afterwards, which is harmless.
- **Same condition as Settings.** `useHudShown` combines `useDeviceSetting(device, 'diagnostics.hud')` with
  `useSyncExternalStore(subscribeHudForced, isHudForced)`. Both are live, so the row comes and goes with ⌥⇧⌘D or the
  Settings switch without a reload.
- **Errors.** As in Settings, a failed save is logged (`console.error('[editor] ink trace export failed', …)`) and the
  app does not throw. No toast was added, because that would need a new string.
- **E2E loads `parseTrace` at run time.** `src/engine/traces/trace.ts` type-imports the input router, which needs
  the DOM lib. The e2e project (`tsconfig.node.json`, Node types only) therefore cannot type-check a literal import;
  the first attempt broke `tsc -p tsconfig.node.json`. The spec follows the precedent in `e2e/sync/routes.ts`: it
  calls `import()` on a constant path and reads the app's real validator, so the download is still checked by
  `parseTrace` itself. A local `TraceFile` type describes the fields the checks read.
- **Axe runs before the pinch in test A.** Once a pinch leaves fit width, the page indicator pill shows "1 of 1 ·
  150%" while its accessible name lacks the zoom. That is the known B4 `label-content-name-mismatch` (WCAG 2.5.3) in
  `docs/KNOWN_ISSUES.md`, which HF6 neither causes nor may fix. Test C runs axe at fit width in light, dark and
  compact.

## Answers from the code (item 6)

**Does the ring keep recording while the More menu is open?** It stays on and keeps everything it holds, but almost
nothing new reaches it while the menu is open.

- Diagnostics stay enabled while the menu is open, and nothing calls `clearRing()` or `setRing(false)`.
- The ring is fed only by the input router's tap (`host.tap` → `engine.ts` `onPointer` → `trace.tap`). The router
  listens on the editor's `.viewport` (`router.ts`, `listen('pointerdown' | 'pointermove' | 'pointerup' |
  'pointercancel')`).
- While the menu is open, the editor's chrome layer takes all pointer events: `<header class="chrome">` (absolute,
  `inset: 0`, above the canvas) gets `style={moreOpen ? { pointerEvents: 'auto' } : undefined}` (`EditorScreen.tsx`).
  New touches during that time land on it or on the menu, never on `.viewport`, so they are not recorded.
- Contacts that were already down when the menu opened still have their move, up and cancel recorded. A window
  capture fallback routes them through the same tap (`router.ts` `onWindowPointer`).
- Exporting calls only `trace.recent()`, which reads the ring without changing it. The E2E checks that the ring size is
  unchanged after the export and that it grows with the next stroke.
- The window is the last **60 s before the newest canvas event** (`TRACE_RING_MS`, `ringEvents`), not 60 s before the
  tap. Time spent in the menu therefore does not push the failing moment out of the file.

**Does it record finger touches as well as the pen?** Yes.

- Every normalised pointer event on the canvas is recorded, before routing: `down`, `move`, `up`, `cancel`, plus
  `hover` for the pen only.
- Each event carries:
  - `pointerType` (`pen`, `touch` or `mouse`) and `pointerId`;
  - `width` and `height` (the contact size; ≈ 41.7 for the E2E fingertip);
  - `pressure`, `button`, `buttons`, `shiftKey` and `altKey`;
  - viewport-relative `x` and `y`, and `t`;
  - every coalesced sample (`x`, `y`, `t`, `pressure`, `tiltX`, `tiltY`, `twist`, `altitudeAngle`, `azimuthAngle`,
    `buttons`) and the predicted samples.
- Palms appear as raw touches with their sizes.
- One exception: pointers whose `down` lands in a focused text box (T4) are skipped.
- The header holds the user agent, the viewport at the first returned `down` (width, height, dpr, zoom, fitWidth,
  pageId, topPt) and the wall time of that event.

**What a gesture investigation would still miss.** The trace is the input only, not the app's decisions.

- **Decisions:**
  - the router's route for each contact (`tool`, `claim`, `gesture`, `pan`, `held` or `ignored`, `router.ts`
    `Contact.route`);
  - the palm shield's verdicts and reasons (B12; they reach only `emitGesture({ kind: 'palm', detail: { reason,
    pointerId } })` and the HUD's last-gesture chip);
  - the Safari-tab edge guard (`edgeGuardPt`, B12);
  - the touch lockout after the pen lifts (`penLockoutMs`).
- **Recognised gestures:** the events the gesture layer emits (`emitGesture`, for example `undo2`, `redo3`,
  `doubleTap1`, `longPress1`, `scroll1`, `drag1`, `pinchFit` and `palm`) are not in the file.
- **Camera history:** only the viewport at the first event. Zoom and scroll changes after it are not recorded, so the
  effect of a pinch shows only on replay.
- **Other event streams:**
  - raw `TouchEvent` data (`radiusX`, `radiusY`, `force`, touch identifiers, `preventDefault` decisions);
  - WebKit's `gesturestart`, `gesturechange` and `gestureend` scale;
  - `wheel` (trackpad and mouse scroll);
  - `lostpointercapture`;
  - keyboard input.
- **Timing and settings:**
  - frame and render timing (the HUD's counters);
  - the device and gesture settings in force (one-finger mode, palm and edge thresholds, Pencil options).
- **Out of scope by design:**
  - anything outside the canvas (toolbar and menu taps);
  - anything while the HUD is hidden;
  - anything older than 60 s before the newest event, or past 16,384 events;
  - a pointer whose `down` fell out of the window.
- **The ring is lost** on a reload, on leaving the note, or when the HUD is hidden (diagnostics off drops it).

## Open issues

- **Known, not HF6:** after a pinch, the page indicator pill's accessible name lacks the zoom shown ("· 150%"). This
  is the B4 axe `label-content-name-mismatch` (WCAG 2.5.3) already in `docs/KNOWN_ISSUES.md`. HF6 tests run axe at
  fit width.
- **The row is at the bottom of a scrolling menu.** At 1180 × 820 the More menu is taller than the space below the
  toolbar, so the owner scrolls the menu to reach the row (the shots show it scrolled). A keyboard user presses End.
- **The trace lacks the router and palm decisions, recognised gestures and the camera history** (see above). If the
  pinch, scroll or palm investigation needs them, a follow-up could add a decision log next to the ring. Nothing was
  built for it.
- **No feedback toast** after the save, as in Settings. Safari's download prompt or bar is the confirmation.

## Shots (`.shots/HF6/`, git-ignored, real size at DPR 2)

- `.shots/HF6/webkit-landscape-hf6-more-menu-1180x820-light.png`: the More menu open in a note, HUD on, with the
  row at the bottom (Help group), light.
- `.shots/HF6/webkit-landscape-hf6-more-menu-1180x820-dark.png`: the same in dark.
- `.shots/HF6/webkit-landscape-hf6-more-menu-375x820-compact-light.png`: compact width, the More sheet with the row,
  light.

## Retest on the iPad (Kavin)

1. Turn the Diagnostics HUD on. Either go to Library > Settings > Gestures and switch on **Diagnostics HUD** (under
   Advanced), or press ⌥⇧⌘D in a note with a keyboard attached. In the note, the Diagnostics panel shows in a corner.
2. In the note, reproduce the failing pinch, scroll or palm moment.
3. Within 60 s, and without touching the page again, tap **More options** (•••) in the toolbar. Scroll to the bottom
   of the menu and tap **Export ink trace**, the last row under Help.
4. Safari downloads `notenoughnotes-YYYYMMDD-HHMMSS.nentrace.json`, the same kind of download Settings' button gave you
   at 21:17. Send that file. This time it should name the note's page and contain your finger and Pencil events.
5. Stay in the note with the HUD on until the file is saved. Hiding the HUD, leaving the note or reloading empties
   the trace.
