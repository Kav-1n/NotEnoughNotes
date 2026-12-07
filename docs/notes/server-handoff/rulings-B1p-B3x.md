Task: apply the coordinator's rulings to your two drafts. You share the coordinator's worktree (chinook): never
commit, stash, reset or switch branches. Work only on `docs/task-specs/B1p.md`, `docs/task-specs/B3x.md` and the four
files under "Also write". **Do B1p first** (spec, review file, note): it builds as soon as B1a merges today.

# B1p and B3x coordinator rulings (2026-12-07)

Both drafts are strong: grain as reverse-wound holes needs no renderer change, and tape state in the colour alpha needs
no schema change. Apply every ruling below. Then add a "Coordinator rulings (2026-12-07)" section at the end of each
spec (one short numbered line per ruling, as in `B12.md`), remove every "(coordinator: confirm)", "(proposal)",
"proposed" and "(unverified)" mark that a ruling settles, and turn every proposal into a decision. The coordinator
amends B1b, B3, B3s, PRD, ADR-0006 and KNOWN_ISSUES afterwards in one pass, so write against them ("B1b as amended
2026-12-07"), not as open seams. Do not edit those files.

## B1p

P1. **Versions (item 10): confirmed.** `INK_ALGORITHM_VERSION` stays 1, `SUPPORTED_ALGORITHM_VERSIONS` stays `[1]`,
    no codec change. Add: until the first deploy (H1) no user stroke exists, so the pencil and tape constants may
    still be retuned, with re-frozen pencil and tape goldens and no version bump, if B3x's or Q1's measurements ask
    for it. From H1 on, any change to the output needs version 2. Say this in item 10 and in the README.

P2. **Renderer (Seams, items 11, 12): settled.** B1b's code at `a2920dc` (`src/engine/render/path2dCache.ts`) builds
    one `Path2D` with `traceOutline` and fills it once with `OUTLINE_FILL_RULE`, and maps role `'highlighter'` only to
    tool 4, `'pen'` to every other tool. I amend B1b today so the wet canvas and `renderPageToCanvas` follow the same
    rule. Replace the conditional seam with "B1b as amended 2026-12-07". B3x proves it (recording context plus a
    pixel check inside a grain hole); B3x's exception 7 is gone.

P3. **Grain budget (items 5, 12, Bench).**
    - Holes are quads unless the bench shows room for more corners.
    - Budget: an outline (body plus holes) has at most 2,000 vertices per 100 pt of stroke, at the lowest coverage,
      for every pen width B3 allows (0.5–16 pt, 03-tool-options §2.1). If a fixed lattice breaks it at wide widths,
      the cell grows with the stroke's style width (known when the stroke starts, so E1 holds) and stays
      page-anchored for a given width. Document the rule and test the budget.
    - The note reports vertex counts at 0.5, 1, 2, 4, 8 and 16 pt, and for a dense fixture exported from
      `src/test/ink/fixtures.ts`: a 300 × 300 pt square shaded with 8 pt pencil strokes at 50 % overlap. B3x measures
      that fixture's tile cost in the browser (X8).

P4. **Ink fraction (item 5).** Holes never take more than half of any body's raster area at any coverage (bound the
    hole size against the cell), so taps, periods and i-dots stay visible. Add it as a property, and add tool 5 to
    B1a-fix C1's no-vanish table (a tap and 0.5–3 pt strokes at widths 1, 2, 4 and 8 pt).

P5. **`TAPE_REVEALED_ALPHA` (item 9).** Drop "with B3x's reviewer in mind". B1p picks one value between 25 % and 40 %
    opacity and adds to the note a table: for each `ink.pen.*` palette colour as the tape colour, the blended colour
    of a revealed strip and the contrast of Obsidian ink over it, on white and on the darkest paper (after
    `resolveInkColor`). B3x picks its default tape colour from that table. Test the table's numbers.

P6. **Confirmed as drafted:** B1p owns tool 6 geometry (item 9); the page-anchored lattice with no per-stroke seed and
    its equivariance exception (items 5, 13); the self-overlap behaviour; `bodyContours` and `bodyOnly` (item 6);
    `strokeTouches` on body contours only (item 8).

P7. **Logistics:** builder `claude-opus-5-5` (high), reviewer `gemini-4-carbon` (high); worktree `..\b1p-pencil`,
    branch `Kav1n/b1p-pencil`; port 5886 reserved, no E2E. Builds when B1a has merged.

## B3x

X1. **Named exceptions.** Confirm 1–5 as drafted.
    - Exception 6 becomes a seam: B1b declares `editor.dockedPane: { engine; notebookId }` in its `SlotMap` block and
      renders it as a flex sibling directly above `.viewport`, empty until filled (B1b as amended 2026-12-07, like
      `editor.columnFooter`). B3x only fills it, from its installs block. `EditorScreen.tsx` is not B3x's.
    - Exception 7 is removed (P2). If merged B1b does not fill as P2 says, stop and report; do not edit B1b.
    - New exception 6: U1's `src/ui/icons/Icon.tsx`, one import and one `ICON_MAP` entry
      `'pencil-line': PencilLine` in a `// B3x` block, plus U1's icon test if it counts names. lucide-react 1.88.0
      (installed, ISC) exports `PencilLine`.

X2. **Icons.** U1's `ICON_MAP` keys are `study-tape` and `zoom-window`; there is no `cg-` prefix. Replace every
    `cg-study-tape` and `cg-zoom-window`. The Pencil segment uses `pencil-line` (verified installed: drop
    "unverified"). The ballpoint keeps `pencil` (iconography §2.1); V1 reviews the ballpoint and pencil pair.

X3. **Pencil default style:** Graphite (`ink.pen.graphite`, tokens.md) at 2 pt with stabiliser 0, so a new pencil
    looks like graphite. Everything else as B3's pen defaults.

X4. **Tape reveal state (item 4): confirmed.** New strips always store alpha `FF`: tape options offer no opacity, and
    any colour is made opaque when a strip is created. The default tape colour comes from B1p's table (P5) and keeps
    Obsidian ink at 4.5:1 or more over a revealed strip on light and dark paper. Toggles and Reveal/Hide All stay
    undoable, one `history.run` each. The concurrency limit is accepted; I add it to KNOWN_ISSUES.

X5. **Taps (items 3, 5): confirmed.** Copy fix: `editor.tapeOptionsHint` is "Tap a strip to reveal or hide it." (it
    shows while the tape tool is active, where any tap toggles; in finger Draw mode a finger tap toggles only then).

X6. **Confirmed as drafted:** eraser shield (item 6), lasso and the Study Tape row (item 7), Reveal/Hide All
    (item 8), tape options (item 9), read-only (item 14), export seams (item 18).

X7. **Zoom box (items 10–13).**
    - `CameraApi` is in B1b.md item 15 and B1b's code at `a2920dc`: `state`, `restore`, `panBy`, `subscribe`,
      `toClient`, `reveal`, `setZoom`, `fitWidth`, `zoom`, `minZoom`, `maxZoom`. Cite them; only `CameraState`'s
      exact fields come from merged code.
    - Overview re-render trigger: the current page accessor's `observe` (`PageChange`, every origin; B2
      `src/model/page.ts`) through `EngineExtensionContext.model`, debounced, on the `visible` lane, never during a
      contact (E4). It replaces `status.localEditCount` and "builder verifies the name".
    - Return: no other spec binds a bare Return (B1b, B3, B3s, B4, B5, B12 checked); B12's chord-uniqueness test
      covers it. Escape stays unwired, as drafted.

X8. **Performance.** Add to the local measurements: B1p's dense fixture (P3) on a page; visible tiles re-render within
    250 ms after a zoom settles (ADR-0002 §11) in chromium-landscape, with WebKit's number recorded. If over budget,
    report it (B1p's constants can be retuned before H1, P1); never edit `src/ink`.

X9. **Actions and strings (items 15, 16): confirmed** with X2 and X5. I add the actions to ADR-0006 §5.

X10. **Elements (item 17): confirmed deferred to B3e (P2),** stored in `lib.elements`. Its ADR-0003 amendment comes
     with B3e's spec, which I schedule after wave 3b. Keep item 17 as the design record.

X11. **Design gaps:** the Pencil segment, tape options, the zoom box layout and the missing `toolbar-rows.json` rows go
     to V1's backlog; the builder's documented constants stand until then.

X12. **Logistics:** builder `gemini-4-neon` (high), reviewer `claude-opus-5-5` (high); worktree `..\b3x-ink-extras`,
     branch `Kav1n/b3x-ink-extras`; port 5887. Depends on B3, B3s, B12 and B1p merged.

**Formatting (both specs):** a blank line before every heading; every line 120 characters or less; cite sections,
never line numbers; the rulings section present and no confirm mark left. B1p 200 lines or fewer, B3x 260 or fewer.

## Also write

1. **`docs/task-specs/reviews/B1p-review.md`**, in the format of `reviews/B14-review.md`. Probes: E1 under any batch
   split with `peek` between; `outlineGolden.ts` unchanged; `canRender` 1–6; holes inside the body and inside
   `strokeBounds`; tile-split raster equality; erase-piece hole stability; monotonicity; the ink fraction and the C1
   table (P4); the vertex budget and dense-fixture counts (P3); the `TAPE_REVEALED_ALPHA` table (P5); bench rows next
   to B1a's; imports only from `src/lib/pure`; README lists every constant.
2. **`docs/task-specs/reviews/B3x-review.md`**, same format. Probes: Pencil from the segment and presets (code 5),
   Graphite default, scribble and snap; tape covered by default, finger and tape-tool toggles, Reveal/Hide All as one
   Undo each, the shield truth table (precise and highlighter-only included), the Study Tape row, Handwriting filter
   excludes tape, state after reload and in a second tab; zoom box frame maths, auto-advance only after commit,
   Return across pages, Close restores the camera exactly, palm rules intact, overview re-render on a remote
   `PageChange` and never during contact; the X8 measurement; axe light and dark at 320, 507, 1024 and 1366 pt,
   VoiceOver names, 44 pt targets; nothing edited outside allowed paths and the marked exception blocks.
3. **`docs/notes/rulings-B1p.md`** and **`docs/notes/rulings-B3x.md`**, short, like `docs/notes/rulings-B12.md`: what
   changed per ruling and anything you could not resolve.

Do not commit. When done, report with worker_done: each file's path and line count; any ruling you could not apply as
written, and why; any conflict between these rulings and other docs.
