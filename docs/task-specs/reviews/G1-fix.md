# G1-fix — coordinator rulings on the G1 review (2026-12-08)

Review: `docs/notes/G1-review.md` (`3b417a3` on `Kav-1n/g1-glyphs`), by claude-opus-5-5, of the code at `26f6f76`.
Verdict FIX NEEDED: 0 blocker, 4 major (issues 1 to 4; issue 4 is about the unwired ballpoint proposal), 6 minor (5 to
10) and 2 nit groups (11, 12). The coordinator accepts every finding and rules on the proposals: the ballpoint is
redrawn in this round, Graphite Pencil keeps its planned `pencil-line`, and focus mode goes to Kavin with the
reviewer's `maximize`/`minimize` pair as the recommended option.

The fixer is gemini-4-neon, the G1 builder, in its worktree on `Kav-1n/g1-glyphs` (port 5907); claude-opus-5-5
re-checks. First run `git merge Kav1n/feat-notenoughnotes-ipad-app` (integration has moved since `c118d5c`; keep both
sides of every region block). Paths: G1's allowed paths (`docs/task-specs/G1.md`), nothing else. Kavin sees the sheet
only after the re-check passes, so the sheet you hand over is the one he signs off.

Measure the way the reviewer did, so the numbers compare: the reviewer's scripts and crops are in the gitignored
`.shots/G1r/` of your worktree (`zoom/zoom.mjs`, `zoom/crop.mjs`, `zoom/metrics.json`, `probes.mjs`). "Ink" below is
the inked area relative to Lucide `pencil` = 1.00 at stroke 2; "gap" is the visible gap, centre distance minus stroke
width, at stroke 1.75. Put your own crops and logs in `.shots/G1f/` (gitignored; never commit them).

## Rulings

1. **Issue 1 major, `pencil-only` reads as "pencil + R".** Redraw as the reviewer suggests:
   - a recognisable fingertip (Lucide `pointer`'s index finger, or a rounded tip with a nail arc), not a bare arch;
   - the slash crosses the finger only, never the pencil (a slash across the pencil says "Pencil off"), with a 2 px
     gap cut in the finger strokes on both sides of the slash, as Lucide's `-off` icons do, so no letter can form;
   - parallel stylus edges (for example `(4, 11)` to `(3.5, 10.5)`), with the tip re-centred on the axis;
   - Lucide `pointer-off` stays beside it in the sheet's alternatives, so Kavin can compare.
   - Acceptance: at 16 and 20 px, 1x and 2x, light and dark, it reads as "the Pencil draws, the finger does not".
     Name the crops you judged in the note.

2. **Issue 2 major, `stroke-eraser`.** Drop the ×.
   - Scale both erasers up toward Lucide `eraser` (today they are about two-thirds its size): body plus line should
     fill the live area the way Lucide `eraser` and its baseline do, with ink within about 15% of Lucide `eraser`'s.
   - `stroke-eraser`: the eraser tip rests on an intact wave, so it is visibly on the whole stroke.
   - `partial-eraser`: the eraser over a broken line, its tip centred on the gap (issue 12).
   - The intact line against the broken line carries the meaning. Any extra mark is at least 5 units long and at
     least 2 px clear of the body. Both modes must read without labels at 20 px.

3. **Issue 3 major, `calligraphy-nib` reads as a marker.** Rebuild it from the fountain-pen family:
   - the same collar and cap (the byte-identical cap path stays, as a deliberate family trait);
   - a nib with shoulders and the slit, ending in a square-cut broad tip (a short flat edge with r 1 corners) instead
     of a point; taper the body so it is no longer a parallel bar;
   - no unrounded right-angle corners: use the radius the glyph uses elsewhere.
   - Acceptance: at 16 and 20 px it reads as "broad nib" beside `fountain-pen`'s "pointed nib", and it no longer
     shares a silhouette with Lucide `highlighter`, `eraser` or `ruler`.

4. **Issue 4 major (proposal), `ballpoint-pen`.** Redraw it in this round, still unwired, in
   `docs/design/brand/glyphs/proposed/ballpoint-pen.svg`, by the same §0 rules as the eight glyphs:
   - a short clip stub (about 3 units) just under the cap that reads as attached, not a free second stroke;
   - a conical tip like Lucide `pen`'s (no needle stub); the plunger dropped or shortened;
   - re-centred (centroid within about 0.5 unit of the centre), ink close to Lucide `pen` and `pencil`.
   - On the sheet, add one pen-family row at real size, current against proposed. Current: Ballpoint `pencil`,
     Fountain `fountain-pen`, Fineliner `pen`, Graphite Pencil `pencil-line`, Highlighter `highlighter`. Proposed: the
     same with Ballpoint `ballpoint-pen`. Graphite Pencil keeps `pencil-line` (B3x's planned icon, and the reviewer's
     recommendation: plain `pencil` is the app's edit icon and sits one band line from `pen`).
   - If the re-check still finds the ballpoint weak, the eight glyphs are not held back; Kavin then sees the
     proposal with the re-check's comment.

5. **Issue 5 minor, the 2 px gap rule.** At least a 2 px visible gap everywhere:
   - `stroke-eraser`: by ruling 2. `zoom-window`: both gaps at least 4 units centre to centre. `study-tape`: ruling 7.
   - `fountain-pen`: widen the nib about 0.5 unit a side, keeping the symmetry about x + y = 24, the tangent fillets
     and the radial slit. If the wider nib reads worse at 16 px, keep today's nib and record the measured gap as a
     deliberate exception in the note and in `iconography.md` §3.
   - Correct the note's claims at `docs/notes/G1.md:15`, `:17` and `:25`.

6. **Issue 6 minor, `zoom-window`.** Arrowhead arms of at least 3 units (nearer Lucide's 4.24 if it fits), the gaps
   from ruling 5, and lighter ink toward the tool row (about 1.1 to 1.2): a smaller frame and source box, and a
   shorter ruled line (`M7 17h10`) or none.

7. **Issue 7 minor, `study-tape`.** One deeper notch per end (about 3 units) and one stripe at least 4 units clear of
   the notch vertices; ink toward the tool row (about 1.1 to 1.2).

8. **Issue 8 minor, test holes** (`src/ui/icons/customGlyphs.test.tsx`):
   - parse the masters and the rendered components with `DOMParser` (`image/svg+xml`; the suite runs under jsdom),
     walk the whole tree, and compare tag, attributes and text recursively;
   - forbidden elements: add `g`, `use`, `image`, `style`, `foreignObject`, `title` and `desc`, and make the existing
     `text`, `mask`, `filter` and `clipPath` entries able to fire;
   - forbidden child attributes: add `stroke-linecap`, `stroke-linejoin`, `opacity` and `vector-effect`;
   - run the reviewer's probes again (`.shots/G1r/probes.mjs`): P4, P5 and P6 now fail for the right reason, and P1
     to P3 still fail;
   - the right-angle corner check (P7) is optional. If you skip it, list each glyph's intentional sharp vertices
     (arrowheads, slits) in the note, so the re-check can verify them by eye.

9. **Issue 9 minor, `focus-mode`.** No redraw. Kavin decides (c) on the sheet. In the alternatives section, show the
   custom glyph on both controls against Lucide `maximize` on the control that enters focus mode and Lucide
   `minimize` on FocusPuck ("Exit focus"). The recommended option is the reviewer's pair. Wiring is not part of G1
   (it needs `ICON_MAP` entries in `Icon.tsx`, which B3 owns); it follows the B3 merge.

10. **Issue 10 minor, `scripts/icon-sheet.ts` reuse.** Move the eraser captions, the selection states (honour
    `row.selectedIndex`) and the settings sub-label into `CONTEXT_ROWS`; add `--out <dir>` and `--id <name>`; render a
    labelled "new" placeholder when `git show` fails for one glyph; stop with a clear error when the merge base cannot
    be found (no silent fallback to `HEAD`).

11. **Issue 11 nits, sheet script.** The root `width` replacement must not match inside `stroke-width`; check the PNG
    size before writing (throw without writing an oversized file); snap every icon to whole CSS pixels, so the 1x
    PNGs are as crisp as the app; label the header and the "Before" column with the merge base actually used; make
    the panel height a whole number, so the 2x PNG is exactly twice the 1x.

12. **Issue 12 nits.** The `partial-eraser` tip is centred on the gap (ruling 2); `iconography.md` §3 says that
    `fountain-pen` and `calligraphy-nib` share their cap path on purpose.

## Sheet, note, tests, CI
- Regenerate the sheet with the fixed script: HTML plus 1x and 2x, light and dark PNGs, each under 1 MB; "Before" is
  the glyphs at the merge base, "After" the fixed glyphs. Look at every PNG yourself at real size and at pixel zoom.
- Note: add a "Fix round" section to `docs/notes/G1.md`: per ruling what changed, with the evidence (ink, centroid
  and gap per glyph, measured as above); the corrected claims; the sheet file list with sizes; commands and results.
- While building: `npx vitest run src/ui/icons --maxWorkers=2`, `npm run typecheck`, and
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. At the end, one full CI through the queue:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5907 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  A WebKit timing failure such as `library-core.spec.ts:30` [LIB-5] is not yours: quote the log line, and if stage 7
  stopped the run, finish with `npm run ci -- --from 8`.
- Disk: delete nothing (owner rule, 2026-12-08); no `npm install`.
- Commit in your worktree (`fix(icons): …`, `docs(notes): …`); never push. Then `worker_done` with the head commit,
  the CI result and one line per ruling.

## Re-check (claude-opus-5-5)
The reviewer re-checks at the new head: every ruling done; probes P1 to P6 as ruled; the regenerated sheet judged at
16, 20 and 24 px by the same method; one `VERDICT:` line for the eight glyphs and a separate one for the ballpoint
proposal. On PASS the coordinator sends the sheet to Kavin with three questions: (a) the redraw, (b) the pen family,
(c) focus mode.
