# G1-fix2 — coordinator rulings on the G1 re-check (2026-12-08)

Re-check: `docs/notes/G1-review.md`, section "Re-check (2026-12-08)" (`c466bfd` on `Kav-1n/g1-glyphs`), by
claude-opus-5-5, of `e039a27` (code `bbc161d`). Verdicts: eight glyphs FIX NEEDED (0 blocker, 1 major, 4 minor,
6 nit); ballpoint proposal PASS. The coordinator accepts every finding and takes the reviewer's option (a) for
`pencil-only`.

The fixer is gemini-4-neon, the G1 builder, in its worktree on `Kav-1n/g1-glyphs` (port 5907); claude-opus-5-5
re-checks. Paths: G1's allowed paths (`docs/task-specs/G1.md`), nothing else. Do not merge integration: G1 merges
through a merge train whose CI runs on the merged tree. No full CI in this round. Kavin sees the sheet after the
re-check passes, so the sheet you hand over is the one he signs off. Measure as the reviewer did (scripts in the
gitignored `.shots/G1r/recheck/`); put your crops and logs in `.shots/G1f2/` and never commit them.

## Rulings

1. **Major 1, `pencil-only`: ship Lucide `pointer-off` in that slot** (ISC, already installed; option (a)). The
   custom drawing is withdrawn: two attempts failed the 16–20 px test, and the label "Apple Pencil only" carries the
   Pencil. `ICON_MAP` in `src/ui/icons/Icon.tsx` is outside G1's paths and B3 changes it, so the code swap waits for
   ruling 9. In this round:
   - the sheet's `pencil-only` row shows Lucide `pointer-off` as the After glyph, and the comparison card captions
     the custom drawing "withdrawn";
   - `iconography.md` (the `pencil-only` entry, today's line about a parallel-edged stylus) and `G1.md` say Lucide
     `pointer-off` and why;
   - leave the custom component, its master and its test entry in place until ruling 9 removes them.

   Minor 1 (the stylus edges) lapses with the drawing.
2. **Minor 2, notes that describe geometry not in the files.** Correct every row of the reviewer's table
   (`G1.md` lines on the stylus, the shoulders, "tangent fillets" and the ballpoint clip gap; the `iconography.md`
   line through ruling 1) so each claim matches the file it describes.
3. **Minor 3, stale v1 text in `G1.md`.** The note describes only the final state. Rewrite or mark superseded every
   line the reviewer lists, including the pen mapping (Proposed: Ballpoint = `proposed/ballpoint-pen`, Fineliner =
   Lucide `pen`, Pencil = Lucide `pencil-line`; Kavin decides) and focus mode (recommended: Lucide `maximize` on
   Enter focus and `minimize` on the FocusPuck; Kavin decides).
4. **Minor 4, test holes.** Switch `customGlyphs.test.tsx` to allow-lists: elements {`path`, `circle`, `rect`}
   (a new element type must bring its own geometry check) and child attributes {`d`, `cx`, `cy`, `r`, `x`, `y`,
   `width`, `height`, `rx`, `ry`}. Probes P8 (child `stroke="#000"`) and P9 (a `<line>`) must now fail for the right
   reason; re-run P1–P6 and put the probe table in the note.
5. **Nit 6, the ballpoint barrel flares.** Fix it now, so Kavin signs off the final glyph: move the upper shoulder
   onto x + y = 22 so both barrel edges run at 45° and the cone axis sits on the cap axis. Keep the clip's visible
   gap at 2 px or more. Report ink, centroid and the clip gap.
6. **Nit 2, the `fountain-pen` fillets.** Either correct the note, or use r ≈ 2.5 with equal tangent lengths if the
   2 px gaps still hold. Say which.
7. **Nit 5, fixed sheet text.** Derive `SHEET_TITLE` and the "After (…)" header from `--id`.
8. **Nits 1, 3 and 4: no change.** The `zoom-window` weight (nit 1) goes to Kavin with the sheet.
9. **Wiring after B3 (not this round).** After B3 merges and Kavin answers, the coordinator sends a wiring step:
   merge integration; map `pencil-only` to Lucide `PointerOff` in `ICON_MAP` and delete the custom component, its
   master and its test entry; wire the pen family and focus mode as Kavin decides; CI through the queue or the train.

## Hand-off

Regenerate the five sheet files (light and dark, 1x and 2x, and the HTML). Run
`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`, `npx vitest run src/ui/icons
--maxWorkers=2` and `npm run typecheck`. Commit (`fix(icons): …`, `docs(notes): …`). Add a "Fix round 2" section to
`docs/notes/G1.md`: each ruling with done and evidence, the measurements and the probe table. Finish with
worker_done giving the head.
