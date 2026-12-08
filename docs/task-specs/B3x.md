# B3x — Pencil tool, Study Tape, Zoom Box (Elements deferred)

- **Agent/model:** `gemini-4-neon` (high)
- **Worktree:** `..\b3x-ink-extras`, new child branch `Kav1n/b3x-ink-extras`
- **Reviewer:** `claude-opus-5-5` (high), review file `reviews/B3x-review.md`
- **E2E port:** 5887 (`E2E_WORKERS=2`)
- **Date:** 2026-12-07
- **Depends on:** B3, B3s, B12 and B1p merged (and so B1b as amended 2026-12-07, B1a, B2, B2w, U1)
- **Blocks:** Q1 (benches), V1 (visual baselines); B3e (Elements, scheduled after wave 3b). B7 exports tape
  whenever B3x merges; whichever of B3x and B7 merges second adds the E2E row that exports tape (B7 R1, 2026-12-08).

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal
Ship the three P1 ink extras on top of B1p and the wave-3a tools: the **Pencil** tool (codec tool 5, ruling B3-1),
**Study Tape** (INK-7, codec tool 6: opaque strips, tap to reveal, Reveal/Hide All, eraser and lasso safe for the ink
underneath) and the **Zoom Box** (INK-8: a docked magnified writing strip with a target frame, auto-advance and
Return to wrap). **Elements / stickers (INK-10, P2) are out**: they need a `lib` schema amendment and B2 accessor
members first; item 17 records the design for task B3e. B3x adds no `Engine` method and no codec field.

## Read
- B3.md items 1, 4–6, 9–13, 16, 17, rulings (B3-1, B3-15); B3s.md items 2, 3, 4, 14, 16, Seams, amendments T9,
  T17, T18; B12.md (palm config, `scribble` filter, keymap rules, 1-finger tap binding); B1b.md items 2, 5, 6, 15
  (`CameraApi`), 16, 17 (`installs.ts`, `toolbarItems.ts`, slots), 23 (`renderPageToCanvas`), as amended
  2026-12-07; B1p.md in full (and its note's tape contrast table); U1.md amendment 8 (`extraItems`, `MoreRowItem`);
  B2 `src/model/page.ts` (`observe`, `PageChange`); U1 `src/ui/icons/Icon.tsx` (`ICON_MAP`).
- PRD §5.3 INK-1, INK-2, INK-4, INK-7, INK-8, INK-10; §6.1–§6.3; §7.1–§7.3. ADR-0002 §6–§8, §11; ADR-0003 §2, §3,
  §7, §9; ADR-0006 §1, §3–§5, §9, §10. ARCHITECTURE §6.4–§6.6, §9, §10, §11.
- Design: `03-tool-options.md` §1, §2.1, §2.3, §2.4, §4; `02-editor.md` §2, §3; `components.md` 1.3–1.6, Sheet,
  global invariants; `iconography.md` §2.1 (`pencil`), glyphs `study-tape`, `zoom-window`, `eye`/`eye-off`;
  `tokens.md` §2.2 (`ink.pen.graphite`); `ia.md` §5, §8. No screen spec covers tape options, the zoom box or the
  pencil segment: these design gaps go to V1's backlog (items 2, 9, 10).
- `docs/notes/A4x.md` follow-ups (B7 outline export); `docs/notes/D3-recheck.md` (nothing for B3x).

## Allowed paths
- New: `src/engine/tape/**`, `src/engine/zoomBox/**` (engine-side, pure where possible), `src/app/editor/inkExtras/**`
  (UI, stores, slot fills), `e2e/b3x-*.spec.ts`, new exports in `e2e/support/`, `docs/notes/B3x.md`.
- B3x's marked owner blocks, pre-created empty by the coordinator: `src/app/editor/installs.ts`, `EngineStrings`
  and `engineStrings.ts`, `src/ui/strings/en.ts`, `src/app/editor/toolbarItems.ts` (row and More mapping),
  `src/app/services/device/keys.ts` and the engine `DeviceSettings` adapter.
- **Named exceptions** (B3-15 precedent; each a minimal edit in a `// B3x:` marked block):
  1. B3 `src/engine/tools/pen.ts`: `createPenTool` id union gains `'pencil'` (code 5); `tools/settings.ts` pen type
     and per-tool style accept `pencil` and `tape`; `tools/prefs.ts` `parsePresets` accepts code 5.
  2. B3 pen popover (`src/app/editor/tools/ui/`): the fourth Pen Type segment (item 2).
  3. B3 `src/engine/tools/eraser.ts`: one call to B3x's `tapeShield` (item 6).
  4. B3s tap routing behind `selection.selectAt` (item 3 of B3s): one rule handing a `'gesture'` tap on a tool-6
     stroke to `tape.toggleAt` (item 5).
  5. B3s lasso filter, `filtersActive` and the lasso options panel (B3s items 2, 14): the Study Tape filter (item 7).
  6. U1 `src/ui/icons/Icon.tsx`: one import and one `ICON_MAP` entry `'pencil-line': PencilLine` (lucide-react
     1.88.0, installed, ISC, exports `PencilLine`), plus U1's icon test if it counts names.
- **Not yours:** `src/ink/**` (B1a, B1p), `src/model/**` (B2), `src/engine/**` outside `tape/`, `zoomBox/` and the
  exceptions (B1b, B3, B3s, B12), `src/app/editor/EditorScreen.tsx`, every other B3/B3s/B4/B5/B12/U1 file,
  `docs/design/**`. No new packages. If merged B1b does not fill strokes as B1p Seams says, stop and report;
  never edit B1b.

## Deliverables
1. **Pencil tool.** B3x's installs block registers `pencil` through `createPenTool('pencil', TOOL.pencil)`, so it
   shares B3's pen core: B1a/B1p builder, wet ink, prediction, `ctx.strokeEnd.run` (scribble-to-erase, ARCH §6.6),
   draw-and-hold shape snap, history, palm rollback, hover footprint via `maxFootprintRadius`. Action
   `tool.select:pencil`; `tool.select:pen` (B3) restores Pencil when it was the last pen type. Default style:
   Graphite (`ink.pen.graphite`) at 2 pt, stabiliser 0, so a new pencil looks like graphite; everything else as
   B3's pen defaults. Presets accept code 5 (TOOL-2). USB-C pressure 0 follows B1a.
2. **Pencil segment (design gap, V1 backlog).** 03-tool-options §2.1 has three Pen Type segments; B3x adds
   **Pencil** as the fourth, same `SegmentedControl`, width picker, colour picker and smoothing; Nib angle stays
   fountain-only. Icon: `pencil-line` (named exception 6); the ballpoint keeps `pencil` (iconography §2.1) and V1
   reviews the pair. At 320 pt the four segments fit with 44 pt targets, else icon-only with accessible names.
3. **Tape tool (`engine/tape/tool.ts`).** `tape` registered from B3x's block; action `tool.select:tape`. A pen,
   mouse or Draw-mode finger drag draws a freehand strip with B1p's tool-6 geometry (constant width, flat caps)
   through the same builder, wet ink and history path as a pen (E1); it never calls `ctx.strokeEnd.run`. A new
   strip is **covered**: alpha `FF`, whatever colour is picked. A path shorter than `INPUT_CONFIG.panSlopPt` is a
   tap: on a strip it toggles it (item 4); elsewhere nothing. Palm cancel rolls back (E3); lost capture ends the
   stroke like `pointercancel` (E2).
4. **Reveal state = the colour alpha.** Covered = alpha `FF`; revealed = B1p's `TAPE_REVEALED_ALPHA`;
   read only through B1p `isTapeRevealed`. A toggle re-encodes the record under the **same id** (`encodeStroke` +
   B2 `setStroke`, as for a recolour, ADR-0003 §2) inside one `history.run` with B3's meta {pageId, camera,
   selection}: undoable, synced, persisted in the page Yjs doc (INK-7 Vitest criterion), and B1b's renderer needs
   nothing, because it already honours `#RRGGBBAA`. Rendering follows creation order, so a covered strip hides
   older ink and ink written later sits on top of it. No new stroke field, no page map, no codec change. Known
   limit: a toggle and a move of the same strip made concurrently on two devices resolve last-writer-wins on the
   whole record (ADR-0003 §2 map semantics); accepted, and listed in KNOWN_ISSUES by the coordinator.
5. **Finger tap (T9).** B3x registers `tape.toggleAt` (positional, reads `ctx.point`, client coordinates). Named
   exception 4: when B3s's tap hit test returns a tool-6 stroke as the topmost hit and `source === 'gesture'`, B3s
   invokes `tape.toggleAt` instead of selecting, if registered and enabled; otherwise it selects as before.
   `'pencil'` taps through the lasso short path still select (T9). With the Text tool active, B12's tap stays
   `text.insertAt`. B3s imports nothing from B3x; they meet through the action id.
6. **Eraser shield (`engine/tape/shield.ts`, pure).** `tapeShield(strokes, candidateIds, eraserPath, radius)`
   removes from the eraser's candidates every non-tape stroke that is older (stroke order, ADR-0003 §2) than a
   **covered** strip whose body contains an eraser contact point, so hidden ink is never erased; the strip itself
   stays erasable. Precise mode uses the same filter. Revealed strips shield nothing (the ink is visible). B3's
   "Highlighter only" mode never touches tape. Undo restores tape and ink in one step (B3 item 5).
7. **Lasso (B3s owns the lasso).** Tape strips are lassoed by spine like any stroke, move, scale and rotate with the
   same ids and keep their alpha; copy, cut, paste and duplicate keep the reveal state. **Study Tape filter row**
   (03-tool-options §2.4; B3s item 14 assigns it to B3x): a `Switch` labelled "Study Tape" after B3s's three rows,
   stored in the device key `tape.lassoFilter` (boolean, default true) in B3x's `keys.ts` block. Off: tape strips
   are never selected. B3s's Handwriting filter excludes tool 6. Any filter off sets `filtersActive`.
8. **Reveal All / Hide All.** `tape.revealAll` and `tape.hideAll` act on the current page's tape strips in one
   `history.run` each; they are More rows in group `'page'` (U1 `MoreRowItem`) mapped in B3x's `toolbarItems.ts`
   block, icons `eye` / `eye-off` (iconography), rendered only while registered, `enabled` only when the page has
   a strip in the opposite state. Each announces the result through `announce`.
9. **Tape options (design gap, V1 backlog).** B3x fills `editor.toolOptionsPanel` for `tape`: B3's `ColorPicker`
   and `WidthPicker` (unified pt scale) with a builder-chosen, documented tape width range and **no opacity
   control**; a short description line (`editor.tapeOptionsHint`); Reveal All / Hide All buttons for the current
   page. The default tape colour comes from B1p's contrast table and keeps Obsidian ink at 4.5:1 or more over a
   revealed strip on light and dark paper. Options open the way B3 opens them for the active tool (B3 item 10).
10. **Zoom Box layout (design gap, V1 backlog; `app/editor/inkExtras/zoomBox/`).** Opening fills `editor.dockedPane`
    from B3x's installs block; B1b as amended 2026-12-07 declares it (`{ engine; notebookId }`, like
    `editor.columnFooter`) and renders it as a flex sibling directly **above** `.viewport`, empty until filled, so
    the engine viewport shrinks and B1b's resize rules run. The engine viewport below **is** the magnified writing
    strip: all input still goes through B1b's router and B12's palm shield. The pane shows the page overview at fit
    width (`renderPageToCanvas`), the **target frame** (the strip's visible page rect, `border.accent`) and a
    control row: Move left, Move right, New line, Magnification stepper, Auto-advance switch, Close (44×44 each).
    Pane height and magnification range are documented builder constants inside the camera clamp (PAGE-1).
    Device keys in B3x's `keys.ts` block: `zoomBox.magnification` (number, clamped on read), `zoomBox.autoAdvance`
    (boolean, default true). Works in portrait, landscape and 320 pt Split View; light and dark.
11. **Camera, no new Engine methods.** `CameraApi` (B1b.md item 15; B1b code at `a2920dc`): `state`, `restore`,
    `panBy`, `subscribe`, `toClient`, `reveal`, `setZoom`, `fitWidth`, `zoom`, `minZoom`, `maxZoom`. B3x's
    extension (`EngineExtensionRegistry`, B1b item 16) saves `camera.state()` on open and positions the strip with
    `camera.restore` (exact `CameraState` fields from merged code). The frame is derived from `camera.state()`,
    `camera.subscribe` and the `viewport` topic; pinch and pan in the strip move the frame and the pane follows.
    Close hides the pane and restores the saved camera exactly, with the last frame revealed (`camera.reveal`).
12. **Auto-advance and Return.** A non-consuming stroke-end filter `zoomBoxAdvance` (`StrokeFilterRegistry`,
    registered after B12's `scribble`, so consumed strokes never reach it) reads `StrokeEndCandidate.bounds`: when
    the box is open, auto-advance is on and the stroke ends inside the right auto-advance zone (fraction of the
    frame width, builder constant), the frame moves right by a builder-constant step after the commit, never during
    a contact, and stops at the page's right edge. `zoomBox.newLine` (Return) moves the frame to the line-start x
    and down one frame height, continuing on the next page at the bottom. No other spec binds a bare Return (B1b,
    B3, B3s, B4, B5, B12 checked); B12's chord-uniqueness test covers it. Move left and Move right step the frame.
    Reduced motion: every frame move is instant (it is a camera jump either way).
13. **Overview rendering.** Re-render on the current page accessor's `observe` (`PageChange`, every origin, so
    local commits and remote changes alike; B2 `src/model/page.ts`) through `EngineExtensionContext.model`,
    debounced, on the `visible` lane, never during a contact (E4), in slices of at most 8 ms. Overview taps move
    the frame on `pointerup` only for mouse, pen, or a touch below B12's palm contact-size cutoff (read-only from
    `engine/input/config.ts`).
14. **Read-only (D4).** Pencil, tape, toggles, Reveal/Hide All and the zoom box report `enabled` false; tape stays
    as stored (covered strips stay covered). Undecodable or unknown strokes are never toggled or shielded (D3).
15. **Actions (the coordinator adds them to ADR-0006 §5).** Engine-side in B3x's installs block:

    | id | group | title key | shortcut | enabled / checked |
    |---|---|---|---|---|
    | `tool.select:pencil` | tools | `editor.toolPencil` | — | checked when active |
    | `tool.select:tape` | tools | `editor.toolTape` | — | checked when active |
    | `tape.toggleAt` | tools | `editor.tapeToggle` | — | a strip under `ctx.point`; not read-only |
    | `tape.revealAll` / `tape.hideAll` | pages | `editor.tapeRevealAll` / `…HideAll` | — | item 8 |
    | `zoomBox.toggle` | view | `editor.zoomBox` | — | not read-only; checked when open |
    | `zoomBox.newLine` | view | `editor.zoomBoxNewLine` | Return | box open; `inEditable` false |
    | `zoomBox.back` / `zoomBox.advance` | view | `editor.zoomBoxBack` / `…Advance` | — | box open |

    None declares Escape or Space; Escape is not wired to close the box (B12's Escape chain is unchanged). Return
    follows ADR-0006 §5 bare-key rules and B12's chord-uniqueness test. Visible controls (ADR-0006 §9): Pen Type
    segment (pencil, `pencil-line`); More rows group `'tools'` for `tool.select:tape` (`study-tape`) and
    `zoomBox.toggle` (`zoom-window`), both custom glyphs already in U1's `ICON_MAP` (iconography §3); pane buttons
    for the zoom-box actions; B3's radial lists them automatically.
16. **Strings (B3x's `en.ts` block; `ia.md` §8 has none).** `editor.toolPencil` "Pencil",
    `editor.toolTape` "Study Tape", `editor.tapeToggle` "Reveal or hide tape", `editor.tapeRevealAll` "Reveal all
    tape", `editor.tapeHideAll` "Hide all tape", `editor.tapeRevealed` "Tape revealed", `editor.tapeHidden` "Tape
    hidden", `editor.tapeOptionsHint` "Tap a strip to reveal or hide it." (shown while the tape tool is active,
    where any tap toggles), `editor.zoomBox` "Zoom box",
    `editor.zoomBoxClose` "Close zoom box", `editor.zoomBoxNewLine` "New line", `editor.zoomBoxBack` "Move frame
    left", `editor.zoomBoxAdvance` "Move frame right", `editor.zoomBoxMagnification` "Magnification",
    `editor.zoomBoxAutoAdvance` "Auto-advance", `editor.zoomBoxFrame` "Writing frame", `selection.filterStudyTape`
    "Study Tape". Engine announcements go through B3x's `EngineStrings` block.
17. **Elements (INK-10, P2) — deferred to B3e, design recorded.** Storage: a `lib` map `elements: Y.Map<elementId,
    Y.Map>` with `name`, `createdAt` (HLC), `order` (fractional), `bounds` and `strokes` (codec v1 records,
    translated to the element origin). Ink and shapes only, per the PRD; text and images in a lasso are skipped
    with a notice. Stamping writes new strokes with new ids and `createdAt`, so deleting an element never touches
    stamped copies, and cross-notebook stamps need no assets. `lib` already syncs (SYNC-2). Not `prefs`: prefs
    hold preferences and may be reset; not blobs: blob GC roots are per-notebook asset registries (ADR-0003 §6).
    Needs an ADR-0003 §1/§2 amendment (it comes with B3e's spec, scheduled after wave 3b), B2 accessor members,
    B3s's clipboard payload and a size cap.
18. **Export seams for B7 (no export code here).** Tape strips export as strokes with their stored alpha (as
    shown); B7 may offer "hide all" or "reveal all" by swapping the alpha in memory with B1p `isTapeRevealed` and
    `TAPE_REVEALED_ALPHA`, never writing. Pencil export follows B1p item 12. Elements add no export seam (stamps
    are strokes).

## Seams with parallel and later tasks
- **B3 / B3s (merged):** named exceptions 1–5 only; no imports from B3x into their files except the one
  `tapeShield` call and action-id invocations. **U1:** exception 6. **B12:** filter order in `installs.ts` (B12's
  block runs first); Return in the keymap; palm config read-only. **B4:** none (More rows are B3x's mapping).
- **B1b as amended 2026-12-07:** declares and renders `editor.dockedPane`; fills each stroke's `Path2D` once with
  `OUTLINE_FILL_RULE`, role `'pen'` for tools 5 and 6, in tiles, wet canvas and `renderPageToCanvas` (B1p Seams).
  B3x proves the fill rule and fills only the slot. **B2:** page `observe` (item 13), `setStroke`.
- **B7:** item 18. **B3e:** item 17. **Q1:** zoom-box and tape budgets on iPad. **V1:** baselines and the design
  backlog (Pencil segment and icon pair, tape options, zoom box layout, missing `toolbar-rows.json` rows).

## Tests
- **Unit / component:** reveal convention round-trip (encode, decode, `isTapeRevealed`); toggle and Reveal/Hide All
  write one `history.run` each and undo in one step; `tapeShield` truth table (covered vs revealed, older vs newer
  ink, precise mode, highlighter-only); lasso Study Tape filter on/off and `filtersActive`; read-only disables all
  actions; frame maths (camera state ↔ frame rect, auto-advance zone, step, page edge, Return across pages);
  `zoomBoxAdvance` never consumes and ignores strokes while the box is closed; Pencil segment at 320 pt; Pencil
  default Graphite 2 pt; a new strip stores alpha `FF` whatever colour is picked; `ICON_MAP` has `pencil-line`.
- **fast-check:** `tapeShield` never returns ink under a covered, newer strip, and never drops a tape candidate;
  frame maths: open then close restores the saved camera exactly; any sequence of Advance/Back/New line keeps the
  frame on a page and inside the zoom clamp.
- **Playwright** (`e2e/b3x-*.spec.ts`, `pen`/`fingers` helpers, port 5887):
  - `[INK-7]` draw opaque strips; one-finger tap toggles; More → Reveal all / Hide all, one Undo each; state
    survives reload and appears in a second tab.
  - `[INK-7]` stroke and precise eraser over a covered strip erase the strip, not the ink; lasso with Study Tape off
    leaves strips; with Handwriting off moves only strips; ink pixels under the strip unchanged after reveal.
  - `[INK-8]` writing in the strip lands inside the target frame on the page (pixel check at known points); a stroke
    ending in the right zone moves the frame right after the commit; Return wraps to the next line and across
    pages; Close restores the camera exactly; a remote `PageChange` re-renders the overview, never during contact.
  - `[INK-1][INK-2]` pencil: draw with pressure and tilt; wet = committed pixels; preset with code 5 applies.
  - **Renderer proof (B1p Seams):** B1b's recording context shows one fill per pencil and tape stroke with
    `OUTLINE_FILL_RULE` and role `'pen'`; a pixel inside a grain hole shows the paper colour.
  - axe in light and dark; `@layout` 320 / 507 / 1024 / 1366 with the pane open; reduced motion; VoiceOver names.
- **Invariants:** `E1` (pencil and tape wet vs committed, recording context), `E2`/`E3` (tape and pencil strokes on
  lost capture and palm), `E4` (no overview render during contact), `D3` (unknown strokes untouched), `D4`.
- **Coverage:** engine 75 / 65, app 60 / 50 (ARCHITECTURE §11).
- **Local measurements** (Q1 owns `npm run bench`): pencil pointermove p95 and wet draw p95 in WebKit, overview
  re-render time per slice; B1p's `pencilShadingFixture()` on a page: visible tiles re-render within 250 ms after a
  zoom settles (ADR-0002 §11) in chromium-landscape, WebKit's number recorded. If over budget, report it (B1p's
  constants can be retuned before H1, B1p ruling 1); never edit `src/ink`. All recorded in the note.

## Out of scope
Elements/stickers (B3e); straight-line or snapping tape; writing in the overview pane; laser pointer (P2); export
(B7); Settings sections (none needed: zoom-box options live in the pane); any `src/ink`, `src/model` or codec change.

## Acceptance checklist
- [ ] Pencil selectable from the Pen Type segment and presets; feels like the other pens; scribble and snap work.
- [ ] Tape: covered by default, finger and tape-tool taps toggle, Reveal/Hide All, eraser and lasso safe, synced.
- [ ] Zoom box: docked strip with target frame, auto-advance, Return, Close restores the camera; palm rules intact.
- [ ] Every action has a visible control, 44 pt targets, keyboard access, VoiceOver names, light/dark, 320 pt.
- [ ] No new `Engine` method, codec field, package or edit outside allowed paths and confirmed named exceptions.
- [ ] `npm run ci` and `e2e/b3x-*` green; note lists constants, design gaps and the concurrency limit.

## Hand-off extras
Note: constants with reasons (tape widths, default tape colour from B1p's table, pane height, magnification range,
auto-advance zone and step); design gaps for V1 (Pencil segment, tape options, zoom box layout) with screenshots
described; named exceptions applied, with diffs summarised; the X8 measurements.

## Wave-1/2/3a names used
- B1p.md items 1–12: `TAPE_REVEALED_ALPHA`, `isTapeRevealed`, `canRender` for tools 5 and 6, `traceOutline`,
  `pencilShadingFixture`, the tape contrast table (note).
- `src/ink` (B1a code): `TOOL`, `encodeStroke`, `decodeStroke`, `strokeTouches`, `pointInPolygon`,
  `createOutlineBuilder`, `maxFootprintRadius`.
- B3.md items 1 (`createPenTool`), 5 (eraser), 6 (`tools/settings.ts`), 10 (`ColorPicker`, `WidthPicker`,
  `editor.toolOptionsPanel`), 11 (`parsePresets`), 12 (`toolbarItems.ts`), 13 (actions), 14 (radial).
- B3s.md items 2, 3 (`selection.selectAt`, T9 sources), 4 (`setStroke`), 14 (`selection.lassoFilters`,
  `filtersActive`); `INPUT_CONFIG.panSlopPt`.
- B1b.md (as amended 2026-12-07) items 2 (`viewport` snapshot), 15 (`CameraApi`, `PagesApi.pageAt`), 16
  (`EngineExtensionRegistry`, `EngineExtensionContext.model`, `StrokeFilterRegistry`, `StrokeEndCandidate`), 17
  (`installs.ts`, `SlotMap` `editor.dockedPane`), 23 (`renderPageToCanvas`); `src/engine/types.ts` `CameraApi`,
  `CameraState` (B1b code at `a2920dc`). B2 `src/model/page.ts` `observe`, `PageChange`.
- U1.md amendment 8 (`MoreRowItem`, `extraItems`); U1 `src/ui/icons/Icon.tsx` `ICON_MAP`; B12.md (palm config,
  `scribble`, keymap); ADR-0006 §5 `Action`; `ink.pen.graphite` (tokens.md §2.2).

## Coordinator rulings (2026-12-07)
1. **Named exceptions (X1):** 1–5 confirmed; the docked pane is B1b's seam; old 7 removed; new 6 is U1 `Icon.tsx`.
2. **Icons (X2):** `study-tape`, `zoom-window` (no `cg-` prefix); Pencil uses `pencil-line`; ballpoint keeps `pencil`.
   G1 (2026-12-08) redraws both glyphs to the owner icon rule (`iconography.md` §0); B3x uses the icon names
   only and does not wait for G1.
3. **Pencil default (X3):** Graphite at 2 pt, stabiliser 0; otherwise B3's pen defaults (item 1).
4. **Tape state (X4):** alpha `FF` on creation, no opacity option; default colour from B1p's table at ≥ 4.5:1;
   one `history.run` per toggle; concurrency limit accepted (KNOWN_ISSUES) (items 3, 4, 9).
5. **Taps (X5):** confirmed; `editor.tapeOptionsHint` is "Tap a strip to reveal or hide it." (items 5, 16).
6. **Confirmed (X6):** shield, lasso and Study Tape row, Reveal/Hide All, tape options, read-only, export seams.
7. **Zoom box (X7):** `CameraApi` from B1b item 15; overview on page `observe`; bare Return unique; Escape unwired.
8. **Performance (X8):** dense-fixture tiles ≤ 250 ms after a zoom settles (chromium-landscape; WebKit recorded).
9. **Actions and strings (X9):** confirmed with X2 and X5; the coordinator adds the actions to ADR-0006 §5.
10. **Elements (X10):** deferred to B3e in `lib.elements`; its ADR-0003 amendment comes with B3e's spec (item 17).
11. **Design gaps (X11):** Pencil segment, tape options, zoom box layout, `toolbar-rows.json` rows go to V1's backlog.
12. **Logistics (X12):** as in the header; depends on B3, B3s, B12 and B1p merged.
