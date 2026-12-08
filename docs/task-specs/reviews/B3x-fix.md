# B3x-fix — coordinator rulings on the B3x review (2026-12-08)

Review: `docs/notes/B3x-review.md` (`35b377c` on `Kav-1n/b3x-review`), by claude-opus-5-5, of the code at `4b29836`.
Verdict FIX NEEDED: 2 blockers (issues 1 and 2), 9 majors (3 to 11), 7 minors (12 to 18) and 9 nits (19 to 27).
The coordinator accepts every issue, with the rulings below; nit 27 is outside B3x's scope. File and line references
are the review's, at `4b29836`. Aim to make this the only round: after the re-check, findings below major go to
`docs/KNOWN_ISSUES.md`.

The fixer is gemini-4-neon, the B3x builder, in its worktree on `Kav-1n/b3x-ink-extras` (port 5887); claude-opus-5-5
re-checks (port 5922). Paths: B3x's allowed paths and named exceptions (`docs/task-specs/B3x.md`), with exception 3
as reworded under "Coordinator decisions", plus `src/ui/strings/editor.ts` and `src/ui/icons/editorIcons.ts` for
B3x's own keys and icons only. Work order: Merge first; rulings 1 and 2 (the eraser shield); then 3, 4, 5, 7, 8 and
11; then 6 (coverage) once the code is stable; then 9, 10, the minors and the nits; last the note and the checks.

## Merge first

1. Ticket 131 stays cancelled. Queue no full CI: a merge train is B3x's merge CI.
2. Merge these commits in this order, never a branch name:
   - `35b377c`, the review note on `Kav-1n/b3x-review` (a fast-forward of `4b29836`);
   - `0c13940`, integration with merge trains 2 to 4 (P1 stage 1 and slice A, B3-fix3 and B3-fix4, T1's E2E
     hardening, the 15 s expect timeout, B14p). Only `playwright.config.ts` conflicts, and B3x has no change of its
     own there: take `0c13940`'s file. Read the auto-merged hunks in `installs.ts`, `toolbarItems.ts` and
     `tools/ui/ToolOptionsPopover.tsx` in `src/app/editor/`; `eraser.ts`, `index.ts`, `pen.ts`, `prefs.ts`,
     `prefs.test.ts`, `settings.ts` and `toolsState.ts` in `src/engine/tools/`; and `src/ui/strings/en.ts`;
   - `e68f6fb`, B12's fix round, which passed its re-check (`94573d1`). Expect `src/ui/strings/editor.ts` to
     conflict (the B12 and B14p regions, both appended): take `8a91b0c`'s file, where B12's owner merged the same
     two commits. Right after this merge, `git diff --stat $(git merge-tree --write-tree 35b377c 8a91b0c) HEAD`
     prints nothing (the same merge in one step); explain any difference in the note.
   - B3x branched from B12 at `de921e1` and carries 42 B12 commits that integration lacks; `e68f6fb` brings the 14
     that B3x lacks, among them the key move `cce9cb3`. Train 5 is not needed, and neither are B12's later commits
     (`8a91b0c` merges `0c13940`; `988ecac` lifts B14p `fixme` cases). Merge a later commit only if the coordinator
     names one, before the final checks.
   - Before the final checks, merge the commit the coordinator names: train 6 with B4's end-card fix, or integration
     once train 6 has landed (it adds B4 `c194fff`, B6 `6de0ee9` and P1 slice B `a9f50a9`). A dry run against train 6
     (`8e0b9ed`) conflicts in `src/app/editor/installs.ts` (B3x's region beside B4's and B6's: keep all three) and
     `src/ui/strings/editor.ts` (train 6 orders B14p, B4, B6, B12: keep each region once, B3x's last). Keep the
     `import()` form in `createAppServices.ts` (P1). If no name has come when you reach the final checks, ask.
3. Strings (P1, `docs/notes/P1.md`): move B3x's 17 keys from `en.ts`'s `// region B3x` into a new `// region B3x`
   block at the end of `editorStrings` in `src/ui/strings/editor.ts`, after `// endregion B14p` and before
   `} as const;`. Each key keeps its `// src:` line (B3x.md §16; ruling 17 for the new key). Leave the empty region
   markers in `en.ts`. Keep a key in `en.ts` only if code loaded on every start uses it, and name it in the note.
   Later conflicts in `editor.ts` or `en.ts` are appends against appends: keep both sides.
4. Icons: B3x adds none. `pencil-line`, `study-tape`, `zoom-window`, `zoom-in` and `zoom-out` are already in
   `editorIcons.ts`; `eye`, `eye-off`, the chevrons and `plus` are core. Leave `Icon.tsx` alone. `ICON_NAMES` is now
   core-only (`Icon.tsx:158`), so drop `expect(ICON_NAMES).toContain('pencil-line')` (`inkExtras.test.tsx:277`);
   the `isIconName` checks above it stay (import `@/ui/strings/registerEditor` in the test if nothing loads it).
5. Make `scripts/catalogue-guards.test.ts` and `src/ui/strings/strings.test.ts` pass. A lazy chunk that renders
   editor-only keys imports `src/ui/strings/registerEditor.ts` in its entry file, as the guard message says.
6. B14p seam: `laser` is the only transient tool (`TRANSIENT_TOOL_IDS`, `src/engine/tools/toolsState.ts:27`). Add a
   test that `isTransientToolId('pencil')` and `isTransientToolId('tape')` are false.

## Rulings

1. **Issue 1 blocker, one shield for the whole gesture.** Add `createTapeShieldSession` in `src/engine/tape/`.
   - The eraser creates one session per gesture at `pointerdown` and keeps it in an `EraserContact` field. The
     session may defer its page walk to the first batch that has candidates.
   - The session records every covered strip on the page (id, outline, bounds, stacking key) and keeps it for the
     whole gesture, so a strip that an earlier batch erased or cut still shields. A covered strip that appears
     mid-gesture (a remote edit) joins when a batch's candidates include it. Revealed strips are never recorded.
   - One session call per batch, after the highlighter-only skip. Tape candidates always pass. A non-tape candidate
     is dropped when it is under a recorded strip (ruling 2) and meets that strip's body: bounds first, then
     `strokeTouches(stripOutline, candidatePoints, maxFootprintRadius(candidate))` from `@/ink` (no `src/ink` edit).
     In precise mode the candidate is dropped only when that strip also meets the batch path within
     `radius + maxFootprintRadius(candidate)`.
   - Ink that meets no covered strip erases as before, which ends issue 13's over-protection. In stroke mode, ink
     that a covered strip partly hides stays even when only its visible tail is touched.
   - Remove `shieldedIds`, `allowedIds` and the per-batch page walk (`eraser.ts:21`, `:42`, `:48-64`, `:109`).
   - Tests on the real `createEraser`, page and `pages.edit`, over several batches, in both modes: probe P1 (a) to
     (d); approaches from each side, from a strip's end and diagonally; a later precise gesture in a notch cuts the
     now visible ink; a visible tail (stroke mode keeps the stroke, precise mode cuts only the tail); a revealed
     strip shields nothing; highlighter-only mode.
   - A seeded fast-check property over random strips, ink, highlighters and batch splits, with map order and
     `createdAt` order shuffled independently: in stroke mode no stroke under a covered strip it meets is removed;
     in precise mode every spine point inside a covered strip stays on a surviving piece; every other stroke ends
     exactly as it would with no tape.
2. **Issue 2 blocker, "under" follows the screen.**
   - Highlighters draw on base tiles below every pen and tape stroke (`src/engine/render/tileRenderer.ts:2-4`), so a
     highlighter that meets a covered strip is under it, whatever its age.
   - Among pen-role strokes (pen, pencil, tape), older is lower: `createdAt.ms`, then `counter`, then id, as
     `compareZ` orders them (`src/engine/spatial/strokeIndex.ts:64-71`). Never use map order or an array index.
     Call `compareZ`, or keep a local comparator with a fast-check test that it agrees with `compareZ`.
   - Tests: probe P2 (`piece4` survives); probe P3 (ink from client 100, tape from client 900, a fresh document: the
     ink survives); a highlighter newer than a covered strip it crosses survives a stroke erase. The truth table
     and the property stop using the index as age.
3. **Issue 3 major, the eraser disc.** Every shield check uses the eraser's `radius` (`shield.ts:54` passes 0).
   Test: probe P4 (strip bottom edge at y 112, ink at y 110, eraser size 24 centred at y 116) keeps the ink in both
   modes. Add the case to the truth table and to the property's generator.
4. **Issue 4 major, Enter on a focused control.** Fix it on B3x's side; `keymap.ts` is not B3x's.
   - `zoomBox.newLine`'s `enabled(ctx)` is false when `ctx.source === 'keyboard'` and the active element is inside a
     widget, found with `closest()` and a selector copied entry for entry from `WIDGET_SELECTOR`
     (`src/app/keyboard/keymap.ts:124-133`), with a comment naming the source. The keymap checks `enabled` before
     `preventDefault` (`:428-429`), so the focused control gets its own Enter.
   - Pane buttons do not keep focus after a pointer tap where the browser focuses on click (Chromium).
   - Unit tests: with a button, a link or a switch focused, the keyboard source is disabled; with the body or the
     pane section focused, it is enabled; the toolbar source is enabled.
   - E2E in both browsers: Tab to each pane control and press Enter, and its own action runs (Close, Zoom in, Move
     frame left, the Auto-advance switch); tap Zoom in, write a stroke, press Enter, and New line runs.
5. **Issue 5 major, the WebKit modifier.** Copy `keymapMod(page)` (`e2e/gestures-keyboard.spec.ts:116`) into the
   spec and use it at `:173`, at `:239` and for every chord. Proof: the spec is green on `webkit-portrait`.
6. **Issue 6 major, coverage and the untested paths.**
   - One behaviour test per surviving mutant, through the real extension, tool, eraser and `pages.edit`, with no
     `history.run` made by the test: M-a (a toggle keeps the strip's id); M-b1 (a tap toggle, Reveal all and Hide
     all are one Undo each); M-b2 (a tool tap goes through `pages.edit` and undoes); M-e2 (read-only: no wet ink, no
     edit call); M-i (ruling 1); M-m2 (ruling 12); M-o and M-q (E4 below).
   - The review's missing spec tests: E4 (a PageChange during a contact renders nothing until the contact ends; a
     commit during a second contact advances only after both end); E1 for tape (wet and committed fills in a
     recording context); E2 for tape (lost capture); `filtersActive` with Study Tape off.
   - Coverage: the queue ticket (Done means) passes the config thresholds, `src/engine/**` 75 % lines and 65 %
     branches over `src/engine/tape` and `src/engine/zoomBox` together, and `src/app/**` 60 / 50 over
     `src/app/editor/inkExtras` (B3x.md:209). The note gives per-folder numbers. Tests assert behaviour, not lines.
7. **Issue 7 major, contacts.**
   - Use `services.scheduler` (`inContact`, `subscribe`), passed from the `installEditor` closure, for example
     `(ctx) => createZoomBoxExtension(ctx, { contacts: services.scheduler })`. The router already holds one token
     per non-palm contact (`src/engine/input/contacts.ts`) and releases it on up, cancel, `lostpointercapture`,
     blur, hidden, palm rejection and destroy. The controller, the filter and the pane share it. Add no Engine
     method and no ctx member. Remove the raw listeners and the pointer set (`controller.ts:295-308`).
   - An advance due during a contact waits and runs once when contacts end (coalesced). Close, turning Auto-advance
     off or any other frame move drops it. The overview refresh waits the same way.
   - Tests: probe P7 (a rejected palm, then a stroke into the advance zone: the frame advances); probe P8 through the
     real router (after `lostpointercapture` or blur, later advances still run); a second contact makes the advance
     wait, then exactly one step; Close drops a pending advance.
   - E2E: a resting `palmContact` (`e2e/support/fingers.ts`) and a pen stroke ending in the advance zone: the frame
     moves once the pen lifts.
8. **Issue 8 major, slice the overview.**
   - Replace the one-shot task (`ZoomBoxPane.tsx:143-169`) with a resumable job that honours `run(deadline)` and
     returns `true` while work remains.
   - Keep the stroke index across renders and re-decode only the ids a PageChange names (`upsert`, `remove`); a page
     switch rebuilds it in slices. Draw one `RENDER_CHUNK_PX` chunk per step into an offscreen canvas and copy it to
     the visible canvas once, at the end.
   - Build it in `src/engine/zoomBox/` from B1b's exports (`renderPage.ts`, `strokeIndex.ts`), imported and never
     edited. If it needs a B1b edit, or a slice takes over 8 ms on the dense fixture, stop and ask the coordinator,
     with numbers.
   - Tests: with a fake deadline the job yields and resumes; its recorded draw calls equal those of
     `renderPageToCanvas`; a PageChange mid-job ends equal to a fresh render; only the changed ids are re-decoded.
9. **Issue 9 major, the Playwright bullets** (B3x.md:196-206), in `e2e/b3x-ink-extras.spec.ts`:
   - Reveal all and Hide all, one Undo each; the ink pixels under a strip are unchanged after a reveal; the second
     tab sees the reveal state, not just the stroke count;
   - a stroke erase and a precise erase across a strip, each started outside it: the strip goes and the ink
     survives (same id, same pixels);
   - lasso with Study Tape off, and with Handwriting off;
   - a pixel check that a Zoom Box stroke lands inside the frame;
   - Return twice and across a page break; Close restores every `CameraState` field exactly when the last frame is
     inside the viewport, otherwise it reveals the frame once (ruling 12);
   - a remote PageChange from tab 2 redraws the overview, but not while a pen is held;
   - Pencil: wet equals committed; a grain-hole pixel shows the paper;
   - `@layout` at 320, 507, 1024 and 1366 with the pane open: 44 pt targets, no toolbar intersection, the Pencil
     segment inside the popover;
   - reduced motion, asserted by its effect; accessible names;
   - the E2E cases of rulings 4, 7, 11, 15 and 17.
10. **Issue 10 major, the X8 numbers.** Measure with a temporary probe that is not committed (`src/harness/` and the
    bench are not B3x's), under `nice -n 10` with one worker. Record the method, the numbers and the `uptime` load:
    - Pencil `pointermove` p95 and wet-draw p95 on `chromium-landscape` and WebKit (at most 4 ms and 1.5 ms,
      ADR-0002 §11);
    - the wet against committed pixel diff for Pencil and tape;
    - overview time per slice (at most 8 ms);
    - visible tiles for B1p's `pencilShadingFixture()` within 250 ms after a zoom settles (Chromium; WebKit
      recorded);
    - shield session set-up and per-batch time on about 1,000 strokes with 20 strips.
    Over a budget: report it and change nothing in `src/ink`; the coordinator rules.
11. **Issue 11 major, toolbar clearance.**
    - Replace the fixed 80 px (`ZoomBoxPane.module.css:5`) with a measured inset: the bottom edge of the children of
      `header[data-toolbar-row]` that overlap the pane, kept current by a ResizeObserver and on `data-dock` changes.
      With no overlap, use only `env(safe-area-inset-top)`. Drop `--safe-top`. No U1 or `EditorScreen` edit.
    - Focus mode and presentation mode (train 4) hide the toolbar: the overview then clears only the safe area, and
      the focus puck (`[data-testid="nen-focus-puck-wrap"]`) stays visible and tappable in every corner.
    - `@layout` tests: no intersection at 320, 507, 1024 and 1366 pt portrait and at 1180 × 820; at 320 pt with the
      bottom and the left dock (More options → Toolbar dock, as `openDockPopover` in `e2e/b3-toolbar.spec.ts`);
      in focus mode with the puck in a top corner, `elementFromPoint` at the puck's centre hits the puck.
12. **Issue 12 minor, Close on the same page.** Close reveals the last frame whenever it is not wholly inside the
    restored viewport, same page included (`controller.ts:216`). Tests: probe P9 (one reveal); a frame inside the
    viewport (no reveal, camera exact). This kills M-m2.
13. **Issue 13 minor, over-protection.** Met by ruling 1 and the reworded exception 3; ruling 10 records the cost.
14. **Issue 14 minor, tape-tool taps.** A tool tap announces `editor.tapeRevealed` or `editor.tapeHidden` through
    `ctx.announce` (`tool.ts:84-95`). The tap test compares `c.pathLength` times the camera zoom with
    `INPUT_CONFIG.panSlopPt` (`tool.ts:142`). Tests: at zoom 2.5 a 5 pt dash on bare paper draws a strip; at zoom 1
    a 5 pt move on a strip toggles it; one announcement each.
15. **Issue 15 minor, zoom box details.**
    - Place the first frame only once the shrunk viewport size is known; drop the 800 × 400 fallback
      (`controller.ts:84-87`). Unit and E2E: the frame does not move between the first frame and 500 ms later.
    - An overview tap counts only under `panSlopPt` of movement; a drag moves nothing (unit test).
    - The Auto-advance label stays visible at every width (`ZoomBoxPane.module.css:90`); the row may wrap. E2E at
      320 pt.
    - Add the comment on the palm gate's units (CSS px against `palm.contactSizePt`, equal on iPad).
16. **Issue 16 minor, overview robustness.** A `'pending'` result or a background `invalidate` queues one redraw
    through ruling 8's job (contact-gated). Create one background per mount and page, not per render. Cache the
    paper colours per paper and theme (`readPaperVar`, `ZoomBoxPane.tsx:51`). Tests: a late background redraws
    once; one background per page over repeated renders; one probe element per paper and theme.
17. **Issue 17 minor, focus, and a way up a line.**
    - Opening from More options or the keyboard focuses the pane `<section>` (`tabIndex={-1}`, with an accessible
      name), not its first control: under ruling 4, Enter on a focused control runs that control, not New line. Tab
      reaches the controls. Close, by any input, returns focus to where it was before opening (More options when
      opened from the menu). The note says why this differs from the review's suggestion.
    - Add `zoomBox.previousLine` (group `'view'`, no shortcut): key `editor.zoomBoxPreviousLine` "Previous line",
      with its `EngineStrings` entry in B3x's owner blocks, and a pane button with the core `chevron-up` icon. It is
      enabled while the box is open, except on the first line of the first page. It is the inverse of New line:
      line-start x, one New line step up, continuing on the last line of the previous page.
    - Tests: unit maths at the page edges; the fast-check sequence includes it (New line then Previous line returns
      to the start of the original line); E2E for the focus moves and the button.
18. **Issue 18 minor, edits outside the regions.** Confirmed under X2 and exception 1, no change: `presetIcon`
    (`toolbarItems.ts:86-87`), the pen-slot icon (`:118-125`), and in `toolsState.ts` the constants
    `DEFAULT_TAPE_COLOR`, `DEFAULT_TAPE_STYLE` and `TAPE_WIDTH_RANGE` and the tape width-range branch. The note
    lists them.
19. **Nits 19 to 26.**
    - 19: correct the test counts (`tape.test.ts` has 10 tests); recount every file the note counts.
    - 20: call `wetClear.mockClear()` before the palm step, or assert the call count (`tape.test.ts:434`).
    - 21: the open/close property runs a generated navigation sequence before Close (`zoomBox.test.ts:180`).
    - 22: met by rulings 6 and 7.
    - 23: the read-only test (`tape.test.ts:448-462`) uses a page with one covered and one revealed strip, so each
      assertion fails without the gate.
    - 24: assert that Nib angle is present for Fountain and absent for Pencil (`inkExtras.test.tsx:63-66`,
      `b3x-ink-extras.spec.ts:91`).
    - 25: no change; the look-alike pen segments wait for G1's glyphs and V1 (X2, X11). Draw no new glyph: any glyph
      needs Kavin's real-size sheet first.
    - 26: the note gives the real pane heights (255 px landscape, 271 px at 320 pt), measured again after rulings
      11, 15 and 17. `ZOOM_BOX_PANE_HEIGHT_PX` (`src/engine/zoomBox/math.ts:11`) is exported but unused: remove it.
    - The note also says that exception 6 (`Icon.tsx`) was not needed.
20. **Nit 27, the palette labels at 320 pt.** No change in B3x. It goes to `docs/KNOWN_ISSUES.md` for B3's owner and
    D4c.

## Coordinator decisions

- Spec item 6 is amended by rulings 1 and 2: for the whole gesture, from any direction, the eraser never removes ink
  that a covered strip hides, and "older" means "under" as drawn on screen. Exception 3 now reads: "B3
  `src/engine/tools/eraser.ts`: one import, one `EraserContact` field holding a tape-shield session created at
  `pointerdown`, and one session call per batch inside the B3x region".
- Issue 4 is fixed on B3x's side. A general keymap rule (bare Enter never fires an action while a widget has focus,
  as Space already behaves) is offered to B12's owner as a follow-up.
- Issue 7 uses `services.scheduler` through the `installEditor` closure, and issue 8 composes B1b's exports unedited.
  Any B1b, Engine or `src/ink` change needs the coordinator's OK first.
- Issue 11 measures the DOM for now. A CSS variable published by the toolbar goes to `KNOWN_ISSUES.md` as a U1
  follow-up.
- The coordinator adds `zoomBox.previousLine` with B3x's other actions to ADR-0006 §5 at the merge (X9).
- Bundle: the library entry may grow at most 1.0 KB gz (`_feature-common.md:44-47`; B3x.md sets no other figure)
  over `8a91b0c`, which is B3x's two merges without B3x: `node scripts/bundle-report.ts --base 8a91b0c`. Do not
  use `$(git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app)` here: it gives `0c13940` and would charge B12's
  growth (ruled up to +3,277 B) to B3x. A later merge the coordinator names comes with its base. The review
  measured +230 B over `de921e1`; the key move should shrink it. B3x.md sets no limit on the editor chunk's growth,
  only the absolute 250 KB gz (`_feature-common.md:41`): record its delta (the review measured +6,582 B gz over
  `de921e1`). After the named merge (Merge first, item 2), measure against the named commit instead.
- X8 numbers over budget: report them; the coordinator rules.
- At the B3x merge the coordinator records in `KNOWN_ISSUES.md`: the review's unverified items (real iPad Pencil
  pressure, tilt, hover and palm, 120 Hz feel and grain look; implicit capture, P8; VoiceOver on a device; an iPadOS
  hardware Return; overview time and Split View on a device; full-suite coverage); nit 25 (G1 and V1); nit 27 (B3's
  owner and D4c); the tape concurrency limit (X4); the U1 variable; the focus puck showing the `pen` icon for Pencil
  and tape (`EditorScreen.tsx:195-211`, B3's owner); and anything below major from the re-check.
- The B7 export E2E row goes to whichever of B3x and B7 merges second.

## Done means

- Merge first and each ruling are met, each with its test. Show in the note that the new tests for issues 1, 2, 3,
  4 and 7 fail without their fixes: write each test before its fix, or run it against the pre-fix file and restore
  the file, and quote the failing assertion.
- Every shell starts with `. scripts/env.sh`. While building, use
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Run `npm run build:e2e` after source
  changes, before a single-spec run.
- Green before worker_done:
  - Vitest at `--maxWorkers=2` of `src/engine/tape`, `src/engine/zoomBox`, `src/app/editor/inkExtras`,
    `src/engine/tools`, `src/engine/selection`, `src/app/editor/selection`, `src/app/editor/tools`,
    `src/app/editor/present`, `src/app/editor/EditorScreen`, `src/app/editor/mountEngine`,
    `src/app/editor/deviceSettingsAdapter`, `src/app/services/device`, `src/app/keyboard`, `src/ui/toolbar`,
    `src/ui/strings` (with `strings.test.ts`) and `scripts/catalogue-guards.test.ts`;
  - `npm run typecheck` and `npm run lint` (light runs, no queue ticket);
  - `npm run build`, `check:bundle` and `check:dist`, with the bundle numbers under "Coordinator decisions";
  - `E2E_PORT=5887 nice -n 10 npx playwright test e2e/b3x-ink-extras.spec.ts --project=chromium-landscape
    --project=webkit-portrait --workers=2`;
  - last, one queue ticket on the committed tree for coverage. It runs on what is on disk when its slot opens, so
    edit nothing while it waits; then add its result in a docs-only commit:

    ```bash
    /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5887 -r "$PWD" -c 'timeout 900 \
      npx vitest run --maxWorkers=2 --coverage --coverage.include="src/engine/tape/**" \
      --coverage.include="src/engine/zoomBox/**" --coverage.include="src/app/editor/inkExtras/**" \
      src/engine/tape src/engine/zoomBox src/app/editor/inkExtras'
    ```

- Screenshots in `.shots/B3x/` (`SHOTS=1 NEN_TASK=B3x`), light and dark: 1180 × 820 and 820 × 1180; the pane at 320,
  507, 1024 and 1366; the pane at 320 pt under the toolbar, with Previous line and the Auto-advance label; tape
  options; covered and revealed strips; the Pencil segment at 320 pt. Inspect them, list them in the note, do not
  commit them.
- A "Fix round (2026-12-08)" section in `docs/notes/B3x.md`: the rulings with commits, the commands with results,
  the failure proofs, the bundle numbers, the X8 measurements, the pane heights and the updated constants list.
  Commit with clear messages on `Kav-1n/b3x-ink-extras`, do not push, then send worker_done with the head.
