VERDICT: FIX NEEDED

# G1 review: redraw of the eight custom glyphs (independent reviewer)

- **Commit reviewed:** `26f6f76` on `Kav-1n/g1-glyphs`, base `eb49bef`. Commits: `681aaf7` (glyphs and test),
  `78fe1a3` (sheet script, sheets, iconography), `c118d5c` (merge, touches only `docs/TASKS.md`), `26f6f76` (note).
  `git diff --name-only eb49bef...HEAD`: 19 files.
- **Reviewer:** Antigravity Claude Opus 5.5, a different model family from the author (gemini-4-neon, high).
  Review date 2026-12-08.
- **Method:** I read `G1.md`, `docs/notes/G1.md`, `iconography.md` §0, §1 and §3, the Lucide icon design guide
  (<https://lucide.dev/guide/design/icon-design-guide>) and every changed file. I rendered every glyph next to its
  Lucide neighbours (from the installed `lucide-react` 1.88.0) at 16, 20 and 24 px, 1x and 2x, light and dark, in
  Chromium and WebKit, with pixel zooms. I measured ink and centring with one method for every icon, computed the
  gaps between strokes from the SVG source, regenerated the sheet, and ran seven mutation probes against the test.
  Probe scripts and outputs are in the gitignored `.shots/G1r/` of this worktree.

**Summary:** The engineering is sound:
- the identity test catches drift in either direction;
- the sheet is honest, and regenerating it gives byte-identical files;
- scope is clean and nothing is wired;
- the CI evidence is green once my focused runs fill the gaps.

The drawings are not ready for Kavin's final sign-off:
- three of the eight glyphs do not read as what they mean at the sizes a student sees: `pencil-only` reads as a
  pencil next to the letter "R", the `stroke-eraser` × turns into a smudge, and `calligraphy-nib` reads as a marker
  or USB stick;
- the proposed `ballpoint-pen` reads as a syringe or quill;
- four glyphs break the 2 px gap rule, although the note says the rule is met.

The test also cannot see non-empty elements, so it misses a `<g transform>` wrapper and a `<text>` element, both
of which the spec forbids.

## Evidence runs (no full CI, as the brief asked)

| Run | Result |
|---|---|
| Ticket 81 log `~/.local/state/NotEnoughNotes/ci-logs/g1-glyphs-20261208-051423.log` (author's full CI) | Stages 1–6 **PASS**: format 20.26 s, lint 73.71 s, typecheck 18.70 s, tokens 0.80 s, coverage 216.68 s (717 node + 153 jsdom tests), build 9.59 s. Stage 7 e2e **FAIL** in 1065.53 s: 285 passed, 6 skipped, 1 failed, `[webkit-landscape] e2e/library-core.spec.ts:30:3 [LIB-5]` at line 57, `Expected: < 300, Received: 349`. Stages 8 and 9 not reached. Total 1405.30 s. |
| `npx vitest run src/ui/icons --maxWorkers=2` | **PASS**: 2 files, 7 tests, 1.47 s (`.shots/G1r/vitest-icons.log`) |
| `npm run typecheck` | **PASS**: all 4 projects, 28.7 s (`.shots/G1r/typecheck.log`) |
| `E2E_PORT=5907 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/library-core.spec.ts --project webkit-landscape --workers=2` | **PASS**: 18/18 in 2.0 min, LIB-5 4.8 s (`.shots/G1r/pw-library-core-webkit.log`). LIB-5 passes when run alone. G1 cannot plausibly affect it: G1 changes only SVG children, and the only glyphs the app renders today are `fountain-pen` (GalleryScreen) and `focus-mode` (GalleryScreen, FocusPuck), neither on the LIB-5 path. The 349 ms comes from server load (two heavy slots, load average about 40 on 8 cores). |
| `npm run ci -- --from 8` | **PASS** in 6.09 s (`.shots/G1r/ci-from8.log`). `[8/9] check:deps` 3.43 s: 597 packages, 105 runtime, singletons yjs 13.6.33 and prosemirror-model/-state/-view/-transform 1.25.13/1.4.4/1.44.1/1.12.8. `[9/9] audit` 2.66 s: production gate `npm audit --audit-level=high --omit=dev` found 0. The informational full audit lists 4 moderate dev-only advisories (glob ≤ 14.0.5 and minimatch 7.0.0–11.0.7, via workbox-build and vite-plugin-pwa). They predate G1. |

So every stage now has a pass: stages 1–6 in ticket 81, stage 7 apart from one load-timing assertion that passes
on its own, and stages 8–9 in my run. The coordinator can accept that or queue one CI at the merge gate.

## Probe table

| # | Probe (mine) | Expected | Actual | Result |
|---|---|---|---|---|
| P1 | Master drift: `focus-mode.svg` rect `x="8"` → `x="9"` (`.shots/G1r/probe-a-master-drift.log`) | identity test fails | fails at `customGlyphs.test.tsx:395` with the exact `<rect … x="9"…>` vs `x="8"` diff | ✅ |
| P2 | Component drift: the same change in `FocusModeGlyph` only (`probe-b-component-drift.log`) | identity test fails | fails at `:395` with the diff | ✅ |
| P3 | Rule break in both files: rect `rx="2"` → `rx="1"` (`probe-c-rx-rule.log`) | geometry test fails for the right reason | `focus-mode: rect rx violates Lucide rule: expected 1 to be 2` | ✅ |
| P4 | Both files: `stroke-linecap="butt" stroke-linejoin="miter"` on the rect (`probe-d-butt-cap.log`) | fail (§1 requires round caps and joins) | 4/4 pass | ❌ hole |
| P5 | Both files: children wrapped in `<g transform="translate(2 0)">`, which moves the drawing to x 23 (`probe-e-g-transform.log`) | fail (`transform` is forbidden, live area broken) | 4/4 pass | ❌ hole |
| P6 | Component only: `<text x="12" y="14">F</text>` (`probe-f-text-component-only.log`) | fail (identity drift and forbidden `text`) | 4/4 pass | ❌ hole |
| P7 | Both files: bracket `M3 7V5a2 2 0 0 1 2-2h2` → sharp `M3 7V3h4` (`probe-g-sharp-corner.log`) | fail if the radius rule covers paths | 4/4 pass | ❌ hole (the spec does not require this check; see issue 8) |
| P8 | Regenerated the sheet from a copy of the script and glyphs: `node .shots/G1r/regen/scripts/icon-sheet.ts --base 976c674` | same files | HTML and all 4 PNGs **byte-identical** to the committed files | ✅ |
| P9 | Measured every sheet SVG in the browser at DPR 1 and 2 (`.shots/G1r/sheet-measure.log`) | real CSS px, no scaling | 300/300 SVGs at exactly 16/20/24 CSS px; no transform or zoom; system fonts only; no `url()` or `http` | ✅ (285/300 sit at sub-pixel offsets, see issue 11) |
| P10 | Ink (inked area relative to Lucide `pencil` = 1.00), centroid and stroke gaps for every glyph and neighbour, all rendered at stroke 2, 240 px (`.shots/G1r/zoom/metrics.json`); real-size crops with pixel zoom (`.shots/G1r/zoom/crop-*.png`) | — | see issues 1–7 | — |

`git status --short` was empty after every probe; each mutation was restored with `git checkout --` right after
its run.

## Issues (most severe first)

### 1. [major] `pencil-only` reads as "pencil + R", not "only the Pencil draws"
- **Where:** [pencil-only.svg:2-4](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/docs/design/brand/glyphs/pencil-only.svg#L2-L4),
  [customGlyphs.tsx:94-96](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/src/ui/icons/customGlyphs.tsx#L94-L96).
- **What is wrong:** The "fingertip" is a bare arch, `M15 21v-7.5a2 2 0 0 1 4 0V21` (∩, open at the bottom, no
  nail and no hand). The slash `m12.5 13 8.5 7.5` crosses both legs, at y 15.2 and y 18.7, at 48.6°. Arch and slash
  fuse into a capital **R** (or ℞) at 16, 20 and 24 px, in light and dark, at 1x and 2x. At real size a student sees
  "✎R" and has to guess. Deliverable 1 names this glyph: it "must read as 'only the Pencil draws'". The note's claim
  that it "reads … even at 16 px" (`docs/notes/G1.md:15`) does not hold. Also, the stylus' long edges are not
  parallel (45° and 49.1°), so the body tapers from 4.24 to 3.54 units.
- **Evidence:** `.shots/G1r/zoom/crop-pencilonly-webkit-2x.png` and `-1x.png` (the top row is the custom glyph,
  the bottom row Lucide `pointer-off`); the committed sheet's settings row ("Apple Pencil only"), cropped in
  `.shots/G1r/zoom/sheet-dark-2x-top.png` and `sheet-dark-2x-mid.png`.
- **Suggested fix:** Draw a recognisable fingertip: Lucide `pointer`'s index finger, or a rounded tip with a nail
  arc. Keep the slash on the finger only (a slash across the pencil would say "Pencil off"). Cut a 2 px gap in the
  finger strokes where the slash crosses them, as Lucide's `-off` icons do, so the legs and the slash cannot form a
  letter. Make the stylus edges parallel by moving `(4, 11)` to `(3.5, 10.5)` and re-centring the tip on the axis.
  Fallback if no redraw lands before a task wires it: Lucide `pointer-off` with the row label (see Alternatives).

### 2. [major] `stroke-eraser`: the distinguishing × becomes a smudge at 16–20 px, and the mode does not read without its label
- **Where:** [stroke-eraser.svg:4-5](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/docs/design/brand/glyphs/stroke-eraser.svg#L4-L5)
  (`m3 3 3 3`, `M6 3 3 6`), [customGlyphs.tsx:110-111](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/src/ui/icons/customGlyphs.tsx#L110-L111).
- **What is wrong:**
  - The × is 3×3 units. At 1x and 16 px it renders as a 2 px blob joined to the eraser's corner, and at 20 px as a
    speck. §0 says "no hairline details that vanish at 16px".
  - Its end at (6, 6) is 3.18 units from the eraser edge `x + y = 16.5`, which leaves a visible gap of 1.43 at
    stroke 1.75 and 1.18 at stroke 2, below the 2 px rule.
  - The meaning does not survive: an intact wave under a detached × says "eraser, close, wave", not "erases the
    whole stroke". Deliverable 1 asks the two modes to "still read without their labels".
  - Both custom erasers are about two-thirds the size of the Lucide `eraser` they sit beside: the body spans about
    13×10 units against about 20×19. `partial-eraser` is also lighter (ink 0.89 against 1.20). Deliverable 1 says
    "not … smaller".
- **Evidence:** `.shots/G1r/zoom/crop-erasers-webkit-1x.png` and `-2x.png` (row 1 is Lucide eraser, row 2
  stroke-eraser, row 3 partial-eraser); gap computed from the path data.
- **Suggested fix:** Drop the ×. Scale the eraser toward Lucide `eraser` proportions and let its tip rest on the
  intact wave, so it is visibly "on" the stroke. The contrast with `partial-eraser`'s broken line then carries the
  meaning. If a mark stays, make it at least 5 units and at least 2 px clear of the body.

### 3. [major] `calligraphy-nib` does not read as a nib; it shares the rotated-bar silhouette of Lucide `eraser` and `ruler`
- **Where:** [calligraphy-nib.svg:3-4](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/docs/design/brand/glyphs/calligraphy-nib.svg#L3-L4)
  (`M13 6 3 16l5 5 10-10`, `m5.5 18.5 6-6`), [customGlyphs.tsx:51-52](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/src/ui/icons/customGlyphs.tsx#L51-L52).
- **What is wrong:**
  - The body is a plain 45° rectangle, 7.07 × 14.14 units, with a centre line and a cap. At 16 and 20 px it reads
    as a marker, a USB stick or an eraser. In the pen popover it sits next to Lucide `highlighter`, which is also
    a chisel-tipped bar, so a student sees two markers.
  - In the same toolbar, the tool row's Lucide `ruler` is another rotated bar. §0 asks each glyph to be "distinct
    from neighbours".
  - The tip corners (3, 16) and (8, 21) are right angles where only two lines meet, yet they have no radius. The
    cap uses r 1.41 on the same glyph. Deliverable 1 wants radii "used the same way everywhere", and the note
    (`G1.md:24`) says right-angle corners are rounded.
  - It does differ from `fountain-pen` at 16 px, as required, but only because it stopped looking like a pen.
- **Evidence:** `.shots/G1r/zoom/crop-pens-webkit-1x.png` (row 7), `pens-webkit-2x-zoom.png`,
  `sheet-dark-2x-mid.png` (the pen family row against the tool row's Ruler).
- **Suggested fix:** Build it from the fountain-pen family: the same collar, a nib with shoulders and the slit,
  but a square-cut broad tip (a short flat edge with r 1 corners) instead of a point. The pair then reads "pointed
  nib" and "broad nib". Taper the body so it is no longer a parallel bar.

### 4. [major, proposal only] the proposed `ballpoint-pen.svg` reads as a syringe or quill at 16–20 px
- **Where:** [proposed/ballpoint-pen.svg:3-5](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/docs/design/brand/glyphs/proposed/ballpoint-pen.svg#L3-L5).
- **What is wrong:**
  - The clip `m14.5 6.5-2-2a1.41 1.41 0 0 0-2 0L6.5 8.5` stands 4.24 units off the barrel and runs parallel to it
    for 5.7 units, about a third of the barrel's 17 from cap to tip, ending free. At 20 px it reads as a second
    stroke or a feather barb, not a clip.
  - The 2.83-unit plunger (`m18.5 5.5 2-2`) and the 2.83-unit tip stub (`m3 21 2-2`) read as a plunger and a
    needle.
  - Next to Lucide `pen`, `pencil`, `pen-line` and `pencil-line` it looks thinner and busier (ink 0.92 against
    0.94–1.15), and its centroid sits 1.09 units high. Lucide `pen` and `pencil` are within 0.25 of the centre;
    `pen-line` and `pencil-line` sit 1.0–1.3 low because of their baselines.
  - This blocks decision (b) as proposed. It does not block the eight glyphs.
- **Evidence:** `.shots/G1r/zoom/crop-pens-webkit-1x.png` (row 0), `pens-webkit-2x-zoom.png`,
  `sheet-dark-2x-bottom.png`.
- **Suggested fix:** The gap rule stops the clip from hugging the barrel: it needs 3.75 units centre to centre at
  stroke 1.75. So make the clip read as attached: shorten it to a stub of about 3 units right under the cap, or
  bring its free end back to the barrel. Replace the tip stub with a conical tip like Lucide `pen`'s, drop or
  shorten the plunger, and re-centre the drawing.

### 5. [minor] The 2 px gap rule is broken in four glyphs, while the note says it is met
- **Where:** Deliverable 1 ("at least 2 px between distinct elements and inside gaps"); the note's claim is at
  [G1.md:25](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/docs/notes/G1.md#L25).
- **What is wrong:** These are canvas units, measured centreline to centreline. The visible gap is that distance
  minus the stroke width.

  | Glyph | Elements | Centre distance | Visible at 1.75 / 2.0 |
  |---|---|---|---|
  | `stroke-eraser` | × end (6, 6) to eraser edge | 3.18 | 1.43 / 1.18 |
  | `zoom-window` | source box (x 11) to arrow start (x 14); arrow tip (y 10) to frame (y 13) | 3.00 | 1.25 / 1.00 |
  | `study-tape` | both stripes to the notch vertices (5, 15) and (19, 9) | 2.85 | 1.10 / 0.85 |
  | `fountain-pen` | breather hole (r 2) to each nib side | 3.48 | 1.73 / 1.48 |

  At 16 px (×0.67) the study-tape and zoom-window gaps are under 0.7 px and the strokes merge.
- **Evidence:** computed from the path data quoted above, and visible in `crop-tools-webkit-1x.png` and
  `crop-erasers-webkit-1x.png`.
- **Suggested fix:**
  - `stroke-eraser`: see issue 2.
  - `zoom-window`: open both gaps to at least 4 units.
  - `study-tape`: keep one stripe, or move the stripes at least 4 units clear of the notch vertices.
  - `fountain-pen`: it reads well, and the hole needs r 2 to stay open at 16 px, so widen the nib by about 0.5
    unit a side or record this as a deliberate exception.
  - Correct the note.

### 6. [minor] `zoom-window`: arrowhead too small to survive 16 px, and the heaviest glyph in the set
- **Where:** [zoom-window.svg:5-6](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/docs/design/brand/glyphs/zoom-window.svg#L5-L6),
  [customGlyphs.tsx:81-82](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/src/ui/icons/customGlyphs.tsx#L81-L82).
- **What is wrong:**
  - The arrowhead arms `m17 8 2 2 2-2` are 2.83 units long, shorter than any Lucide arrowhead I checked (the
    shortest is about 4.24). At 1x and 16 px the head is a blob. It survives at 20 px at 2x.
  - Ink is 1.63, against 0.71–1.19 for the tool row it joins (lasso, shapes, type, ruler). Deliverable 1 says
    "not darker, busier".
  - It reads as "small box → big box" at 20 px.
- **Evidence:** `crop-tools-webkit-1x.png` and `-2x.png`; `metrics.json`.
- **Suggested fix:** Arms of 3 units or more and the gap fix from issue 5. Then lighten it toward the tool row
  (about 1.1–1.2): a smaller frame and source box, and a shorter ruled line (`M7 17h10`) or none.

### 7. [minor] `study-tape` is darker and noisier than the tool row
- **Where:** [study-tape.svg:2-4](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/docs/design/brand/glyphs/study-tape.svg#L2-L4).
- **What is wrong:** Ink is 1.35, against lasso 1.09, shapes 1.19, type 0.71 and ruler 1.10. The zigzag ends
  (two 2-unit-deep notches per end, 6-unit pitch) flicker at 16 px, and the stripes touch the notches (issue 5).
  At 20 px it still reads as a striped tape, which is the motif.
- **Evidence:** `crop-tools-webkit-1x.png`; `metrics.json`.
- **Suggested fix:** Fewer, deeper notches (for example one 3-unit notch per end) and one stripe, at least 4 units
  clear of the notch vertices.

### 8. [minor, test] The rule test cannot see non-empty elements, caps and joins, or path corner radii
- **Where:** [customGlyphs.test.tsx:90](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/src/ui/icons/customGlyphs.test.tsx#L90)
  (`childRe` matches only self-closing or empty elements),
  [:47-54](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/src/ui/icons/customGlyphs.test.tsx#L47-L54)
  (forbidden lists), [:469-475](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/src/ui/icons/customGlyphs.test.tsx#L469-L475)
  (radius rule for `<rect>` only).
- **What is wrong:**
  - A `<g>` wrapper, a `<text>`, a `<title>` or any element with content is invisible to both the identity test
    and the forbidden-element test. Any real `<text>`, `<mask>`, `<filter>` or `<clipPath>` has content, so those
    entries in `FORBIDDEN_ELEMENTS` can never fire.
  - Per-element `stroke-linecap` and `stroke-linejoin` overrides pass.
  - Sharp corners in paths pass. `calligraphy-nib` already ships two (issue 3).
- **Evidence:** probes P4–P7, each green when it should fail. P5 moved the whole drawing out of the live area
  with a forbidden `transform`. The contract items (drift, root `baseProps`, live area, 0.5 grid, decimals,
  distinct markup) do work: P1–P3.
- **Suggested fix:**
  - The test already runs under jsdom, so parse with `DOMParser` (`image/svg+xml`), walk the whole tree and
    compare tag, attributes and text recursively.
  - Forbid `g`, `use`, `image`, `style`, `foreignObject`, `title` and `desc`.
  - Add `stroke-linecap`, `stroke-linejoin`, `opacity` and `vector-effect` to the forbidden child attributes.
  - Optionally allow-list arc radii and flag consecutive `L` segments that meet at 90°.

### 9. [minor] `focus-mode` is Lucide `fullscreen` turned to portrait, and it labels the "Exit focus" control
- **Where:** [focus-mode.svg:2-6](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/docs/design/brand/glyphs/focus-mode.svg#L2-L6);
  [FocusPuck.tsx:76](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/src/ui/toolbar/FocusPuck.tsx#L76)
  (default icon) and [:285](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/src/ui/toolbar/FocusPuck.tsx#L285)
  (`aria-label={t('editor.exitFocus')}`).
- **What is wrong:**
  - The four brackets are byte-identical to Lucide `scan`. Lucide `fullscreen` is the same brackets plus a
    `10×8` rect at `rx 1`, and this glyph only turns that rect to portrait `8×10` at `rx 2`.
  - At 16 px it reads as "scan document" or "camera focus" (the iOS `doc.viewfinder` pattern).
  - On the puck it is the only control left in focus mode, and its job is "Exit focus", but the picture says
    "focus on the page". The geometry itself is clean (gaps 4–5 units, radii consistent).
- **Evidence:** the installed `node_modules/lucide-react/dist/esm/icons/{scan,fullscreen}.mjs`;
  `crop-focus-webkit-1x.png`.
- **Suggested fix:** Decision (c) below. No redraw is needed if the coordinator keeps it.

### 10. [minor] `scripts/icon-sheet.ts` is not yet reusable for U2 and D4 as the spec asks
- **Where:** [icon-sheet.ts:387-409](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/scripts/icon-sheet.ts#L387-L409)
  (eraser-segment layout), [:443](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/scripts/icon-sheet.ts#L443),
  [:241-262](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/scripts/icon-sheet.ts#L241-L262),
  [:823-827](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/scripts/icon-sheet.ts#L823-L827).
- **What is wrong:** The spec asks for "no hard-coded G1 layout logic beyond" the data at the top of the file.
  Instead:
  - the eraser segment hard-codes the `eraser (Lucide)` caption and both selection states, and ignores
    `row.selectedIndex`;
  - the settings sub-label "Draw with Apple Pencil; scroll with finger" is hard-coded;
  - output always goes to `docs/design/brand/sheets` (no `--out`);
  - `readGitSvg` throws if a glyph did not exist at the base, which is what U2 and D4 will hit with new glyphs;
  - if `git merge-base` fails, the script silently falls back to `HEAD`, so "before" equals "after" with no
    warning.
- **Evidence:** the quoted lines.
- **Suggested fix:**
  - Move the captions, selection states and sub-label into `CONTEXT_ROWS`.
  - Add `--out` and `--id`.
  - Render a "new" placeholder when `git show` fails for one glyph.
  - Fail, or print a loud warning, when the merge base cannot be found.

### 11. [nit] Sheet script details
- `resizeSvgMarkup` ([:268-275](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/scripts/icon-sheet.ts#L268-L275))
  replaces the first `\bwidth="…"`, which also matches inside `stroke-width`. It works only because `width` comes
  first on every root.
- The 1 MB check ([:849-851](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/g1-glyphs/scripts/icon-sheet.ts#L849-L851))
  throws after the oversized PNG has already been written.
- 285 of 300 icons sit at sub-pixel offsets (for example x 315.83, y 182.5), so the 1x PNGs look slightly softer
  than the app. This affects custom and Lucide icons equally, so it flatters neither.
- The header and "Before" column say base `976c674`, not `eb49bef`. The glyphs are identical at both commits.
- The panel is 2167.5 CSS px tall at DPR 1 and 2175.5 at DPR 2, so the 2x PNG (4352 px) is not exactly twice the
  1x (2168 px).

### 12. [nit] Small geometry notes
- `partial-eraser`: the eraser tip sits at x 11.5 over a gap centred at x 12. The note says "centered"
  (`G1.md:17`).
- `fountain-pen` and `calligraphy-nib` share a byte-identical cap path (`*.svg:2`). That is fine as a family
  trait. Mention it in §3 so later edits keep the two in step.

## Deliverables and acceptance checklist

| Item | Status | Evidence |
|---|---|---|
| D1 Redraw to §0, §1 and the Lucide guide | **Partly done** | Done: live area, grid, decimals, forbidden list, round caps and joins, rect radii (masters and test runs). Not done: 2 px gaps (issue 5), radii used the same way everywhere (issue 3), optical weight and size (issues 2, 6, 7), and meaning at 16 px for `pencil-only`, `stroke-eraser` and `calligraphy-nib` (issues 1–3) |
| D2 Identity and rule test | **Done**, with holes | Every contract bullet is covered (`customGlyphs.test.tsx:366-486`); drift caught both ways (P1, P2); rule break caught (P3); holes P4–P7 (issue 8) |
| D3 Real-size sheet | **Done** | HTML 172,993 B; light-1x 254,015 B (960×2168); dark-1x 256,065 B; light-2x 610,628 B (1920×4352); dark-2x 611,901 B. Before glyphs from `git show`; token values match `src/design/tokens.css` (`icon-sheet.ts:208-235`); D4 rows on `#FCFCFC` and `#202025`; 44 px buttons and the lavender pill; byte-identical on regeneration (P8) |
| D4 Alternatives | **Done** | Section 3 of the sheet; nothing wired; every Lucide name exists in 1.88.0. My view differs on some of them (below) |
| D5 `iconography.md` §3 | **Done** | The diff touches only the §3 table and adds one sheet link (`iconography.md:148-157`). The motif text matches the drawings |
| D6 Note | **Done**, with inaccurate claims | All sections present; the 2 px claim (`G1.md:25`), the pencil-only claim (`:15`) and "centered" (`:17`) do not hold |
| ✔ Eight glyphs redrawn; names, exports, props, defaults unchanged; no call site touched | **Done** mechanically, drawings need fixes | The diff changes only SVG children; `CustomGlyphProps`, `baseProps`, `size = 20` and `strokeWidth = 1.75` unchanged; `Icon.tsx`, `Icon.test.tsx` and call sites untouched |
| ✔ Identity and rule test green, shown to fail on drift | **Done** | My runs; P1–P3 |
| ✔ Sheet HTML + PNGs 1x/2x, light/dark, < 1 MB, inspected | **Done** | D3 row |
| ✔ Alternatives shown and argued; nothing wired | **Done** | D4 row |
| ✔ §3 updated; note written; full CI green apart from the known WebKit item | **Partly done** | Ticket 81 failed LIB-5 on timing (not the known `editor-core.spec.ts:7` item) and never reached stages 8–9. My focused runs cover both (Evidence runs) |
| Allowed paths | **Done** | All 19 files fall under allowed paths: 8 masters, `proposed/ballpoint-pen.svg`, 5 sheet files, `iconography.md`, `notes/G1.md`, `scripts/icon-sheet.ts`, `customGlyphs.test.tsx`, `customGlyphs.tsx`. No `package.json` or lockfile change |

## Alternatives, and what should ship

| Glyph | Ship | Why a student would notice |
|---|---|---|
| `fountain-pen` | **Custom** | It is Lucide `pen-tool`'s nib (circle r 2 plus slit) turned to point down-left like `pencil`, `pen` and `highlighter`, with a collar. `pen-tool` points up-left and is the vector-pen icon. It reads as a fountain pen at every size. |
| `calligraphy-nib` | **Custom, after the redraw** (issue 3) | No Lucide icon shows a broad-edge nib. As drawn, it reads as a marker next to `highlighter`. |
| `study-tape` | **Custom**, lightened (issue 7) | No Lucide equivalent. It reads as a striped tape at 20 px. |
| `zoom-window` | **Custom**, after the arrowhead and gap fix (issue 6) | `scan-search` reads as "search" and `picture-in-picture-2` as video PiP. The custom glyph says "small box → big box". |
| `pencil-only` | **Redraw** (issue 1); fallback Lucide `pointer-off` | The custom glyph reads as "✎R". `pointer-off` reads as "touch off" at every size. It leaves out the Pencil, but the row label "Apple Pencil only" and "scroll with finger" supply it. I disagree with the note's "keep custom". |
| `stroke-eraser` | **Custom, after the redraw** (issue 2) | No Lucide equivalent for whole-stroke mode. As drawn, the × is a smudge. |
| `partial-eraser` | **Custom** | The broken line reads as "erases part" at 16 px. Scaling it up with `stroke-eraser` would match Lucide `eraser` better. |
| `focus-mode` | See (c) | |

**(b) Pen family.** Do not adopt `proposed/ballpoint-pen.svg` as drawn (issue 4).
- The direction is right. Today Ballpoint (`pencil`), Fineliner (`pen`) and Pencil (`pencil-line`) are one Lucide
  silhouette that differs only by a 4-unit band line and a baseline. At 16–20 px a student cannot tell Ballpoint
  from Fineliner.
- But the proposed pairing, Graphite Pencil = plain `pencil`, only moves the problem: Fineliner (`pen`) and Pencil
  (`pencil`) would still differ by one band line. Plain `pencil` is also the universal "edit" icon.
- My recommendation:
  - keep B3's mapping for now, so B3 is not blocked;
  - in a follow-up, redraw the ballpoint (short clip at the cap end, conical tip, no needle, centred);
  - give Graphite Pencil `pencil-line`, which is two marks away from `pen`, or later a dedicated sharpened-pencil
    glyph with a visible wood cone;
  - judge the whole family on one real-size row before wiring it after B3.

**(c) Focus mode.** I recommend Lucide **`maximize`** for the button that enters focus mode and Lucide
**`minimize`** for FocusPuck.
- FocusPuck's action is "Exit focus" (`FocusPuck.tsx:285`). Students know the maximize and minimize pair from
  every video player and browser.
- The custom glyph is `fullscreen` turned to portrait, with `scan`'s exact brackets. It reads as "scan" or "camera
  focus" at 16 px, and it puts an "enter" picture on an "exit" control. `maximize` is also calmer on the puck: ink
  0.69 against 1.08.
- This needs `ICON_MAP` entries (Icon.tsx, owned by B3) and a FocusPuck default change, so it comes after B3.
- If the coordinator prefers one state-neutral glyph on both controls, the custom glyph is acceptable as drawn.
  This is a preference, not a blocker.

## Checked and fine
- **Scope:** names, exports, `CustomGlyphProps`, `baseProps` and the defaults are unchanged. No call site,
  `Icon.tsx`, `Icon.test.tsx`, `package.json` or lockfile change.
- **Masters, clean:** all 8 masters have root attributes equal to `baseProps` (identity test `:375-392`),
  `fill="none"`, `currentColor`, round caps and joins at the root with no child override, and no dasharray, fill,
  transform, per-element stroke width, text, mask or filter.
- **Masters, geometry:** every centreline inside [2, 22] (test plus my own bounding boxes); at most two decimals;
  axis-aligned edges on the 0.5 grid; rect radii follow the Lucide size rule (`zoom-window` rx 1 on 8×6 and rx 2
  on 18×8, `focus-mode` rx 2 on 8×10).
- **Clean geometry:**
  - `fountain-pen`: the fillets are tangent, the drawing is symmetric about x + y = 24, and the slit is radial to
    the hole.
  - `focus-mode`: radii consistent, gaps 4–5 units.
  - `partial-eraser`: the gap is visible at 16 px.
  - `study-tape`: the outline is mirrored and has no stray nodes; I found none in any glyph.
  - The open paths are open by design.
- **Centring:** all eight glyphs sit within 0.7 units of the centre on each axis; `fountain-pen` (0.93 in total,
  pulled toward its nib) and `zoom-window` (0.80) are the furthest. Lucide's own `type` and `highlighter` are off by
  2.4–2.5 on one axis.
- **Dark theme:** no glyph loses detail beyond the 16 px issues above, at 1x or 2x.
- **Accessibility:** glyphs use `currentColor`, masters carry `aria-hidden`, there is no `<title>`, and `Icon`
  supplies `aria-hidden` or `role="img"` with `aria-label`. No new UI surface, so I did not run axe.
- **Sheet honesty:** see P8 and P9. The `THEMES` values match `tokens.css`, the HTML is self-contained, the
  script makes no network calls, and the buttons are 44 px.
- **`scripts/icon-sheet.ts`:** type-checked (`tsconfig.node.json` includes `scripts/**/*.ts`) and linted
  (`eslint.config.js` does not ignore `scripts/`), and both stages passed in ticket 81. The browser is closed in
  `finally`, output is deterministic, there is no new dependency, and `lucide-react` 1.88.0 (ISC) is already in
  `THIRD_PARTY_LICENSES.md`.
- **Bundle:** `customGlyphs.tsx` shrank from 4,335 B to 3,725 B raw (1,117 B to 960 B gzip), so G1 cannot grow
  any chunk.
- **Stages 8–9** (check:deps, audit) pass.

## Unverified
- **Real iPad rendering** (Safari on iPadOS, Retina): **unverified**. I used desktop WebKit and Chromium
  screenshots at DPR 1 and 2.
- **Exact bundle delta:** **unverified**. I argued it from the source size and did not rebuild.
- **Legibility verdicts** are my judgement from real-size and pixel-zoomed renders. Kavin's real-size sign-off
  still decides.

## Evidence files (gitignored, this worktree)
- `.shots/G1r/`: `vitest-icons.log`, `typecheck.log`, `pw-library-core-webkit.log`, `ci-from8.log`,
  `probe-*.log`, `probes-summary.log`, `probes.mjs`, `regen/` (with `regen.log`), `sheet-measure.mjs` and `.log`.
- `.shots/G1r/zoom/`: `crop-pencilonly-webkit-{1x,2x}.png`, `crop-erasers-webkit-{1x,2x}.png`,
  `crop-pens-webkit-1x.png`, `crop-tools-webkit-{1x,2x}.png`, `crop-focus-webkit-1x.png`,
  `sheet-dark-2x-{top,mid,bottom}.png`, per-group real-size and zoom PNGs, and `metrics.json`. They were made by
  `zoom.mjs` and `crop.mjs`.

## Re-check (2026-12-08)

VERDICT (eight glyphs): FIX NEEDED
VERDICT (ballpoint proposal): PASS

Reviewer claude-opus-5-5; author gemini-4-neon. Head `e039a27`: code commit `bbc161d`, then a notes-only commit. I
read the change as `git diff 4a29b29...e039a27` and checked it against the rulings in `docs/task-specs/reviews/G1-fix.md`
(integration branch) and the "Fix round" section of `docs/notes/G1.md`.

Seven of the eight glyphs and the ballpoint now pass. One defect blocks the final sheet: `pencil-only` still shows no
finger at 16–20 px (major 1). Either a third redraw or a coordinator ruling to ship Lucide `pointer-off` in that slot
clears it. Counts: 0 blocker, 1 major, 4 minor, 6 nit.

### CI evidence and my runs
- **CI ticket 100 on `bbc161d`.** Log: `~/.local/state/NotEnoughNotes/ci-logs/g1-glyphs-20261208-072026.log`.
  - All 9 stages passed in 1096.47 s.
  - Unit: 939/939 (node 780, jsdom 159; 95 files).
  - E2E: 303 passed, 27 skipped, 0 failed.
  - Audit: passed; it lists 4 moderate dev-only advisories.
  - `e039a27` changes only `docs/` (`git diff --stat bbc161d e039a27 -- . ':(exclude)docs'` is empty), so the ticket
    covers the head.
- **Scope.** 20 files changed, all inside the allowed paths:
  - the 8 masters, `proposed/ballpoint-pen.svg` and the 5 sheet files;
  - `iconography.md`, `G1.md`, and `G1-review.md` (my `3b417a3`);
  - `icon-sheet.ts`, `customGlyphs.test.tsx` and `customGlyphs.tsx`.

  No change to `Icon.tsx`, the package file or the lockfile. The ballpoint is unwired: no file under `src/` refers to
  it, only `scripts/icon-sheet.ts`. Integration has moved on to `03c5e8f`, but none of the G1 files changed there, so
  no conflict is expected.
- **Unit tests:** `npx vitest run src/ui/icons --maxWorkers=2` → 2 files, 7/7 passed.
- **Typecheck:** `npm run typecheck` → all 4 projects passed.
- **Sheet regeneration:** `node scripts/icon-sheet.ts --out .shots/G1r/recheck/sheet` → all 5 outputs are
  byte-identical (`cmp`) to the committed sheet files.
  - The header and the Before column name `4a29b29`.
  - The PNGs are 960×2425 and 1920×4850, 272–660 KB each.
  - No glyph shows a `new` badge.
- **Real-size renders** (`.shots/G1r/recheck/zoom.mjs`): WebKit and Chromium; DPR 1 and 2; light and dark; 16, 20 and
  24 px. Also crops of the committed light and dark sheets.
- **Mutation probes** (`.shots/G1r/recheck/probes.mjs`). Each probe mutates `focus-mode` in the master and/or the
  component, runs the glyph test, then restores both with `git checkout`. `git status` was clean afterwards.

| Probe | Mutation | Result |
|---|---|---|
| P1 | master `x` 8→9 | FAIL, identity ✓ |
| P2 | component `x` 8→9 | FAIL, identity ✓ |
| P3 | `rx` 2→1 in both | FAIL, `rect rx violates Lucide rule` ✓ |
| P4 | child `stroke-linecap="butt"`, `stroke-linejoin="miter"` | FAIL, `forbidden attr "stroke-linecap" on <rect>` ✓ |
| P5 | `<g transform="translate(2 0)">` wrapper | FAIL, `forbidden element <g>` ✓ |
| P6 | `<text>` in the component only | FAIL, identity plus `forbidden element <text>` ✓ |
| P7 | sharp path corner `M3 7V3h4` | passes (optional; the author skipped it and listed the sharp vertices) |
| P8 | child `stroke="#000"` | **passes** (hole, minor 4) |
| P9 | `<line x1="0" y1="0" x2="1" y2="1">` | **passes** (hole, minor 4) |

### Rulings
All measurements are mine:
- **Ink** is relative to Lucide `pencil` = 1.00 at stroke 2.
- **Centroid** is (dx, dy) in units from (12, 12).
- **Visible gap** = centre-to-centre distance − 1.75.

| # | Status | Evidence |
|---|---|---|
| 1 `pencil-only` | **Not met** | **Done:** slash gaps 3.89 / 3.89 / 3.90 → 2.14 / 2.14 / 2.15 visible (to stylus, finger, palm); `pointer-off` card on the sheet (`icon-sheet.ts:193-203`). **Not done:** the finger (`pencil-only.svg:3`, `M16.5 10a2 2 0 0 1 4 0v4`) is an arch with one leg and no nail arc, and the acceptance test fails (major 1); the stylus edges are not parallel (minor 1). Ink 1.07, centroid (0.49, −0.27). |
| 2 erasers | Met | The × is gone. **Ink:** `stroke-eraser` 1.17, `partial-eraser` 1.03, Lucide `eraser` 1.20 (−2.5 % and −14.3 %, both inside 15 %). **`stroke-eraser`:** its corner (8.5, 18) rests on the wave just right of the crest (7.5, 18), with a closest centre distance of 0.07 (intentional contact), and the wave is unbroken (`stroke-eraser.svg:4`). **`partial-eraser`:** its face (x 9–15 at y 15.5) is centred on the gap x 8–16 (`partial-eraser.svg:2,4-5`), 4.0 → 2.25 visible. No extra marks. Both read without labels at 20 px. |
| 3 `calligraphy-nib` | Met | **Cap:** byte-identical to `fountain-pen.svg:2` (`calligraphy-nib.svg:2`). **Nib:** mirror-symmetric about x + y = 24; r 3 shoulders; square-cut tip 3.39 long with r 1 corners (`:3`); slit on the axis, ending at the tip's midpoint (`:4`). Sharp vertices only at the two collar seams. Ink 1.07, centroid (−0.47, 0.47). It reads as a broad nib and no longer shares a silhouette with `highlighter`, `eraser` or `ruler`. |
| 4 ballpoint | Met | **Clip** (`ballpoint-pen.svg:3`): starts 0.11 from the barrel edge, so it reads as attached; rises at right angles, then runs 2.83 units parallel to the barrel. Its free end is 3.81 from the barrel → 2.06 visible (`G1.md:120` says 2.49; minor 2). **Tip:** Lucide-`pen` cone; no plunger. Ink 0.96 (`pen` 0.95, `pencil` 1.00), centroid (0.02, −0.48). Current/Proposed row on the sheet (`icon-sheet.ts:220-248`). |
| 5 2 px gaps | Met | `zoom-window` 4.0 / 4.0 → 2.25. `fountain-pen` hole to flank 4.17 → 2.42; nib widened to (7.2, 7.6) / (16.4, 16.8), still symmetric about x + y = 24. `study-tape` 5.69 → 3.94. `partial-eraser` 4.0 → 2.25. `G1.md:15`, `:17` and `:25` are corrected; other stale lines remain (minor 3). |
| 6 `zoom-window` | Met | Arrowhead arms 3.54 (`zoom-window.svg:5`). Ink 1.27, a little above the ruled ~1.2 (nit 1). Centroid (−0.15, 0.03). |
| 7 `study-tape` | Met | One 3-unit notch per end; one stripe 5.69 from both notch vertices (`study-tape.svg:2-3`). Ink 1.16, centroid (0, 0). |
| 8 test | Met | `DOMParser` tree compare (`customGlyphs.test.tsx:112-120`, `:403`). Element and attribute deny-lists as ruled (`:47-60`, `:62-72`). P4–P6 fail for the right reason. P7 skipped, with a vertex list at `G1.md:122-129` (its `pencil-only` line is wrong; minor 2). Holes: P8 and P9 (minor 4). |
| 9 `focus-mode` | Met | Geometry unchanged. The sheet shows the custom glyph on both controls beside Lucide `maximize` + `minimize`, with the pair marked "Recommended" (`icon-sheet.ts:161-191`). |
| 10 script reuse | Met | Captions and `selectedIndex` (`icon-sheet.ts:471`, `:504`); `subLabel` (`:568`); `--out` and `--id` (`:343-345`); the `new` badge (`:421`); a merge-base error with no silent fallback (`:326-339`). Left over: the title and "After (G1)" are fixed text (nit 5). |
| 11 script nits | Met | `resizeSvgMarkup` touches only the `<svg>` tag (`:366`). PNG size is checked (`:1125`) before writing (`:1128`). Geometry is whole-pixel. The base label is `4a29b29`. Panel height uses `Math.ceil` (`:1100`): 2425 px at 1x, 4850 px at 2x. |
| 12 small geometry, docs | Met | `partial-eraser` is centred at x 12. `iconography.md:157` says the cap path is shared on purpose. |

### New findings

#### Major
1. **`pencil-only` still shows no finger at 16 or 20 px, so ruling 1's acceptance test fails.**
   `pencil-only.svg:3-5` = `customGlyphs.tsx:93-95`.
   - **What is drawn:** the `-off` gaps remove the finger's left side entirely. Two loose pieces remain: a hook above
     the slash (`M16.5 10a2 2 0 0 1 4 0v4`) and a curve below it (`M11.5 16.5 14 20a2.5 2.5 0 0 0 2 1h.5`).
   - **What a student sees:** at 16, 20 and 24 px, at 1x and 2x, in light and dark, in WebKit and Chromium, the right
     half reads as "?" plus "//" plus "(" — a pencil with speed lines. Nothing in it reads as a finger.
   - **Comparison:** Lucide `pointer-off`, beside it on the sheet (`icon-sheet.ts:193-203`), reads as "touch off" at
     every size. The custom glyph does not say "Pencil draws, finger does not". The stylus itself reads well.
   - **The note:** "recognisable pointing fingertip" (`G1.md:96`) does not hold.
   - **Evidence:** `.shots/G1r/recheck/crops/po-light-1x.png`, `po-light-2x.png`, `po-dark-2x.png`;
     `zoom/pencilonly-*`; `sheetcrops/d1-c.png`.
   - **Fix:** either of these.
     - **(a) Recommended:** ship Lucide `pointer-off` (ISC, already installed) in the `pencil-only` slot.
       - That is one `ICON_MAP` entry in `Icon.tsx`, which B3 owns, so it waits for B3.
       - The label "Apple Pencil only" (`src/ui/strings/en.ts:148`) supplies the Pencil. The sheet's settings row
         also carries the sub-label "Draw with Apple Pencil; scroll with finger" (`icon-sheet.ts:143`).
       - Two custom attempts have failed at 16 px, and I doubt 24 units can hold a stylus plus a crossed finger that
         both still read at that size.
     - **(b)** A third redraw. Draw one complete fingertip — both sides, a rounded tip and a nail arc — sized like the
       index finger of Lucide `pointer`. The slash crosses only its base, with the 2 px gaps. Judge it beside
       `pointer-off` at 16 and 20 px before Kavin sees it.
   - The other seven glyphs do not depend on this choice.

#### Minor
1. **The `pencil-only` stylus edges are still not parallel** (`pencil-only.svg:2`).
   - **Edges:** the lower edge lies on x + y = 19.5, at 45°. The upper edge runs from (3.5, 11) to (10, 3.5): x + y goes
     from 14.5 to 13.5, at 49.1°.
   - **Result:** the stylus narrows from 4.24 to 3.54 toward the tip. That is the v1 taper, moved 0.5 left.
   - **Tip:** (2.5, 14.5) sits midway between the shoulders but 0.35 off the cap axis (x + y = 16.5).
   - **Fix, if the custom glyph stays:** `M10 3.5a2.12 2.12 0 0 1 3 3L6 13.5l-3.75.75.75-3.75Z`. This gives shoulders
     (6, 13.5) and (3, 10.5), both edges at 45°, width 4.24 throughout, and the tip (2.25, 14.25) on the cap axis. The
     slash gaps do not change.
2. **The notes describe geometry that is not in the files.**

   | Claim | Where | Actual |
   |---|---|---|
   | "parallel 45° stylus edges (`x+y=14` and `x+y=20`)" | `G1.md:96` | Edges at x + y = 19.5 and 13.5 → 14.5 |
   | Shoulders "(3.5, 10.5), (6.5, 13.5)" | `G1.md:127` | (3.5, 11) and (6, 13.5) |
   | "tangent fillets" | `G1.md:100` | Not tangent (nit 2) |
   | Ballpoint clip gap "2.49 px" | `G1.md:120` | 2.06, because the barrel flares (nit 6) |
   | "Parallel-edged 45° stylus" | `iconography.md:152` | Not parallel (minor 1) |

   `iconography.md` is the design source of truth, so it must match the file. **Fix:** correct these lines, or redraw
   to match them.
3. **Stale v1 text in `G1.md` contradicts the rulings and the fix round.** None of these lines is marked superseded:
   - `:12-14` describe the v1 glyphs:
     - `calligraphy-nib`: "`5×sqrt(2)` flat tip";
     - `study-tape`: "two crisp 6 px notches per end and two diagonal stripes";
     - `zoom-window`: "`rx=2` on the 18×8 bottom box", plus the inner ruled line.
   - `:37` says "Keep custom `focus-mode`", and `:81` asks custom versus `maximize`. Ruling 9 recommends the
     `maximize` + `minimize` pair.
   - `:38` says "Keep custom `pencil-only`".
   - `:41` and `:79` give Graphite Pencil plain `pencil` and describe a "click-top" ballpoint. But the sheet note
     (`icon-sheet.ts:222`) and `G1.md:99` keep `pencil-line` for Pencil, and the plunger is gone.
   - `:45-51` give the v1 sheet sizes and the v1 refinement pass (the `stroke-eraser` ×).

   Someone resuming from this note would wire the wrong pen mapping. **Fix:** mark these lines superseded, or rewrite
   them to match the fix round.
4. **The rule test misses hard-coded colours and any geometry outside `path`, `circle` and `rect`.**
   - **Colours:** `FORBIDDEN_CHILD_ATTRS` (`customGlyphs.test.tsx:62-72`) does not include `stroke`. A child
     `stroke="#000"` passes (P8), and that would break dark mode.
   - **Geometry:** the geometry test (`:467-511`) checks only `path`, `circle` and `rect`. A `<line>` from (0, 0)
     passes (P9), and so would `polyline`, `polygon` and `ellipse`.
   - **Elements:** the deny-lists also miss `marker`, `symbol`, `pattern`, gradients, `script` and `a`.
   - **Fix:** switch to allow-lists.
     - Elements: {`path`, `circle`, `rect`}, which is what the masters use. A new element type must come with its own
       geometry check.
     - Child attributes: {`d`, `cx`, `cy`, `r`, `x`, `y`, `width`, `height`, `rx`, `ry`}.

#### Nit
1. **`zoom-window` ink is 1.27**, a little above the ruled ~1.1–1.2. It ties with `fountain-pen` as the heaviest
   custom glyph; in its row, `shapes` is 1.20 and `lasso` 1.10. It is much lighter than v1 (1.63). No action unless
   Kavin finds it heavy.
2. **The `fountain-pen` r 3 fillets are about 6° and 4.6° off tangent** (`fountain-pen.svg:3`) since the nib was
   widened. At each shoulder, the fillet's two ends lie 1.51 and 1.57 from the corner where the straight edges would
   meet, so no circle can touch both edges at those points. It cannot be seen at icon size, but `G1.md:100` calls the
   fillets tangent. **Fix (optional):** r ≈ 2.5 with equal tangent lengths, or correct the note.
3. **The `partial-eraser` body is about 10 % smaller than `stroke-eraser`'s** (about 15.3 × 12.9 against 16.8 × 14.4
   units), and the two sit side by side in the eraser-mode control. It is within the ruled 15 % ink band. **Fix
   (optional):** match the two bodies, moving the split line down as far as the 2 px gap requires.
4. **At 1x and 16 px, the two small counters beside the `calligraphy-nib` slit fill in at the tip.** The tip then
   reads as a solid chisel edge, which is still correct. No action.
5. **Some sheet text is fixed:** `scripts/icon-sheet.ts:69` (`SHEET_TITLE`, "G1 — …") and `:449` ("After (G1)"). A U2
   or D4 run with `--id` will still say G1. **Fix:** derive both from `--id`.
6. **The ballpoint barrel flares.** Its upper edge runs at 40.7° (`ballpoint-pen.svg:2`, the closing edge
   (4.6, 15.6) → (17.5, 4.5)), so the barrel widens from 4.24 to 5.52 toward the tip and the cone axis sits 0.64 off
   the cap axis. It reads as a grip at 24 px and is not visible at 20 px; Lucide `pen` has parallel edges. **Fix (when
   wiring):** move the upper shoulder onto x + y = 22 so that both edges run at 45°.

### Updated recommendations
**(b) Pen family.** Adopt the Proposed mapping, wired after B3:
- Ballpoint = `proposed/ballpoint-pen`;
- Fineliner = Lucide `pen`;
- Pencil = Lucide `pencil-line`.

This replaces my first-review "do not adopt as drawn": the ballpoint is redrawn, and the real-size row I asked for
is on the sheet.
- **Why:** in the Proposed row, only the Pencil is drawn as a pencil (band line plus baseline). In the Current row,
  the universal "edit" pencil stands for Ballpoint and differs from `pencil-line` only by the baseline.
- **Caveat:** Ballpoint and Fineliner still differ only by the clip at 16–20 px. The pen picker's labels or tooltips
  and the stroke preview must carry that difference. Fix nit 6 when wiring.

**(c) Focus mode.** Unchanged: Lucide `maximize` on "Enter focus" and Lucide `minimize` on FocusPuck "Exit focus",
wired after B3 (`ICON_MAP` plus the FocusPuck default).
- **Why:** the real-size comparison on the sheet (`icon-sheet.ts:161-191`) confirms it. The pair reads as enter and
  exit. The custom glyph puts the same "expand" picture on the exit control, and it is heavier (ink 1.09 against
  0.69).
- **Fallback:** if the coordinator wants one state-neutral glyph on both controls, the custom `focus-mode` is still
  acceptable as drawn.

### What a student sees at 20 px
- **`fountain-pen`:** a capped pen pointing down-left, with a pointed nib, a round breather hole and a slit — a
  fountain pen.
- **`calligraphy-nib`:** the same capped collar on a wider nib that ends in a flat, square-cut edge with a slit and no
  hole — a broad calligraphy nib, clearly different from the fountain pen beside it.
- **`study-tape`:** a horizontal strip with a V-notch at each end and one diagonal stripe — a piece of tape. It is
  busier at 16 px but still reads as a strip.
- **`zoom-window`:** a small box at top left and a curved arrow that drops into a wide, short frame below — "small area
  into a big writing box".
- **`pencil-only`:** a clear stylus at top left, but on the right a hook, a slash and a loose curve that read as a
  question mark and speed lines, not a crossed-out finger.
- **`stroke-eraser`:** a tilted eraser with a band, sitting on a wave that runs unbroken beneath it from edge to edge
  — "erase the whole stroke".
- **`partial-eraser`:** a slightly smaller tilted eraser hovering over a straight line with a gap right under it —
  "erase part of a stroke".
- **`focus-mode`:** four rounded corner brackets around a small portrait page — "expand", the same picture whether the
  control enters or exits.
- **Ballpoint (proposal):** a Lucide-style pen with a conical tip and a small hooked clip near its back end — a
  ballpoint, told apart from the fineliner only by that clip.

### Evidence files (gitignored, this worktree)
`.shots/G1r/recheck/` contains:
- logs: `vitest-icons.log`, `typecheck.log`, `probes-summary.log`, `probe-*.log`, `zoom.log`, `sheet-run.log`;
- scripts: `probes.mjs`, `zoom.mjs`, `crops.mjs`, `sheetcrops.mjs`;
- folders: `zoom/` (renders and `metrics.json`), `crops/`, `sheetcrops/`, and `sheet/` (the regenerated sheet).

## Re-check 2 (2026-12-08)

VERDICT (eight glyphs): PASS
VERDICT (ballpoint proposal): PASS

Reviewer claude-opus-5-5; author gemini-4-neon. Head `5ce75b6`: code commit `ff01b73`, then a notes-only commit. I read
the change as `git diff c466bfd..5ce75b6` and checked it against rulings 1–8 in `docs/task-specs/reviews/G1-fix2.md`
(integration `dc6a857`) and the "Fix round 2" section of `docs/notes/G1.md`.

All eight rulings are met. The `pencil-only` slot shows Lucide `pointer-off` on the sheet and in the docs, the rule
test now uses allow-lists (P8 and P9 fail), and the ballpoint barrel is parallel with a 2.49 px clip gap. The committed
sheet is ready for Kavin. Counts: 0 blocker, 0 major, 0 minor, 2 nit. Left for G1: Kavin's answers on the sheet (pen
family, focus mode, the `zoom-window` weight) and the wiring step after B3 (ruling 9).

### My runs
- **Scope.** 10 files changed (174+, 275−), all inside G1's allowed paths:
  - `proposed/ballpoint-pen.svg` and the 5 sheet files;
  - `iconography.md` and `G1.md`;
  - `icon-sheet.ts` and `customGlyphs.test.tsx`.

  No change to the eight masters, `customGlyphs.tsx`, `Icon.tsx`, the package file or the lockfile. No file that G1
  changes since `4a29b29` has changed on integration (`dc6a857`), so no merge conflict is expected.
- **Unit tests:** `npx vitest run src/ui/icons --maxWorkers=2` → 2 files, 7/7 passed.
- **Typecheck:** `npm run typecheck` → all 4 projects passed.
- **Changed-file checks:** `check-changed.sh -T -V` (Prettier and ESLint on the 20 files changed since `4a29b29`) →
  PASS.
- **Sheet regeneration:** `node scripts/icon-sheet.ts --out .shots/G1r/recheck2/sheet` → all 5 outputs are
  byte-identical (`cmp`) to the committed sheet files.
  - The PNGs are 960×2425 and 1920×4850, 279,039–677,314 bytes; the HTML is 164,775 bytes. All match `G1.md:62-66`.
  - With `--id U2-glyphs`, the title is "U2 — Custom Glyphs Real-Size Sheet", both panel headings and both "After (U2)"
    headers say U2, and "G1" appears nowhere.
- **Real-size renders** (`zoom.mjs`): WebKit and Chromium; DPR 1 and 2; light and dark; 16, 20 and 24 px. Also crops
  of the committed sheets: the Before/After rows, the settings row, the pen-family rows and the alternatives cards.
- **Geometry** (`geom.mjs`): segment directions, joint angles, axes, gaps and fillet tangency for the ballpoint,
  `fountain-pen` and Lucide `pen` and `pencil`, computed from the path data.
- **Mutation probes** (`probes.mjs`). Each probe mutates `focus-mode` in the master and/or the component, runs the glyph
  test, then restores both with `git checkout`. `git status` was clean afterwards. The results match the author's
  table (`G1.md:84-95`).

| Probe | Mutation | Result |
|---|---|---|
| P1 | master `x` 8→9 | FAIL, identity ✓ |
| P2 | component `x` 8→9 | FAIL, identity ✓ |
| P3 | `rx` 2→1 in both | FAIL, `rect rx violates Lucide rule: expected 1 to be 2` ✓ |
| P4 | child `stroke-linecap="butt"`, `stroke-linejoin="miter"` | FAIL, `disallowed attr "stroke-linecap" on <rect>` ✓ |
| P5 | `<g transform="translate(2 0)">` wrapper | FAIL, `disallowed element <g> (allowed: path, circle, rect)` ✓ |
| P6 | `<text>` in the component only | FAIL, identity plus `disallowed element <text>` ✓ |
| P7 | sharp path corner `M3 7V3h4` | passes (optional; skipped, sharp vertices listed at `G1.md:53-59`) |
| P8 | child `stroke="#000"` | **FAIL**, `disallowed attr "stroke" on <rect>` ✓ (passed in re-check 1) |
| P9 | `<line x1="0" y1="0" x2="1" y2="1">` | **FAIL**, `disallowed element <line>` ✓ (passed in re-check 1) |

### Rulings
Conventions as in re-check 1, except that **ink** is now relative to Lucide `circle` = 1.00 at stroke 2, as in
`G1.md:40`. On this scale Lucide `pencil` is 0.99 and `pen` 0.94.

| # | Status | Evidence |
|---|---|---|
| 1 `pencil-only` → `pointer-off` | Met | **Sheet:** the Before/After row "Pencil only → pointer-off (Lucide)" renders Lucide `PointerOff` in its After cells (`icon-sheet.ts:83-84`, `:427`); the settings row ships it beside "Apple Pencil only" (`:145`, `:149`); the alternatives card captions "pointer-off (shipped)" and "pencil-only (withdrawn)" and gives the reason (`:199-207`). The crops show `pointer-off` in every After cell at 16, 20 and 24 px, 1x and 2x, light and dark. **Docs:** `iconography.md:152` and `G1.md:15`, `:35` say Lucide `pointer-off` and why. **Kept for ruling 9:** `PencilOnlyGlyph` and `pencil-only.svg` (both unchanged) and the test entry (`customGlyphs.test.tsx:41`). |
| 2 geometry claims | Met | Every row of the re-check 1 table is resolved. **Stylus edges and shoulders:** gone with the drawing; the vertex list (`G1.md:53-59`) no longer names `pencil-only`, and `iconography.md:152` is replaced. **`fountain-pen`:** now "r=3 shoulder arcs … ~5–6° off exact tangency" (`G1.md:11`); I measure 6.0° and 4.6° at each shoulder, so it holds within rounding. **Ballpoint clip gap:** "2.49 px" (`G1.md:51`, `:79`) is now true (ruling 5). |
| 3 final-state `G1.md` | Met | Lines 1–66 describe only the final state, and the claims I checked match the files: the coordinates and paths in `:10-18` match the masters, ink and centroid in all eight metric rows (`:42-51`) match my measurements exactly, and the sheet sizes (`:61-66`) match the files. Pen mapping: Proposed, Kavin decides (`:36`). Focus mode: `maximize` + `minimize` recommended, custom `focus-mode` the state-neutral fallback, Kavin decides (`:37`). The Fix round 2 log (`:70-105`) records this round and contradicts nothing; its only older item, the CI on `bbc161d`, is labelled prior (`:105`). |
| 4 allow-lists | Met | `ALLOWED_ELEMENTS` = {`path`, `circle`, `rect`} (`customGlyphs.test.tsx:47`) and `ALLOWED_CHILD_ATTRS` = the ten geometry attributes (`:49-60`), checked on every node of the tree (`:419-450`) with clear messages (`:439`, `:445`). Root attributes stay pinned by `FORBIDDEN_ROOT_ATTRS` (`:62-68`) and the identity test (`:391-417`). P8 and P9 now fail for the right reason, and P1–P6 still fail. |
| 5 ballpoint barrel | Met | **Barrel** (`proposed/ballpoint-pen.svg:2`): lower edge (20.5, 7.5) → (9.5, 18.5) on x + y = 28 and upper edge (6.5, 15.5) → (17.5, 4.5) on x + y = 22, both at 45°, so the width is 4.24 throughout. **Axis:** the cap centre (19, 6) puts the cap axis on x + y = 25; the outline mirrors exactly about it (worst vertex mismatch 0.000), and the tip arc centre (3.98, 21.02) lies on it. **Clip** (`:3`): its root (16.5, 5.5) is on the upper edge; its free leg runs on x + y = 16, 4.24 from the edge, so the gap is 2.49 visible at 1.75 and 2.24 at stroke 2. **Ink** 0.93 and **centroid** (+0.41, −0.46), as the author reports (`G1.md:51`, `:79`); the old ballpoint was 0.95 and (+0.02, −0.48). Centreline bbox x 3.48–21.12, y 3.08–21.52, inside [2, 22]. |
| 6 `fountain-pen` fillets | Met | The author chose to correct the note and keep r 3 (`G1.md:80`); the note is now true (ruling 2). The gaps still hold: the hole is 2.42 visible from the long flanks, 2.47 from the upper edges and 2.82 from the shoulder arcs, and the slit meets the hole by design. |
| 7 sheet text from `--id` | Met | `deriveSheetLabel` (`icon-sheet.ts:419-421`) feeds the title and panel headings (`:685`, `:713-715`) and the "After (…)" header (`:459`). The `--id U2-glyphs` run above proves it. |
| 8 nits 1, 3, 4 | Met | No change, as ruled: the `zoom-window` weight (ink 1.26), the `partial-eraser` size (ink 1.02) and the `calligraphy-nib` counters. The eight masters and `customGlyphs.tsx` are byte-identical to `c466bfd`. |

Ruling 9 (wiring after B3) is not in this round.

### New findings
No blocker, major or minor findings.

#### Nit
1. **The ballpoint's cone joints are not tangent** (`proposed/ballpoint-pen.svg:2`).
   - **Measured:** the outline turns 11.7° where each r 2 shoulder arc meets a cone side, at (8.67, 19) and
     (6, 16.33), and 12.5° where each cone side meets the r 0.5 tip arc, at (4.12, 21.5) and (3.5, 20.88). Every other
     joint, and every joint of Lucide `pen` and `pencil`, turns 0.2° or less.
   - **Cause:** the arcs keep Lucide `pen`'s sweeps (shoulders 28°, tip about 123°), but the cone is narrower: its
     half-angle is 16.2° with 5.19-unit sides, against Lucide's 28.1° with 4.55-unit sides.
   - **Effect:** none at 16–24 px, where the round joins hide it; it shows faintly in the 8× render. `G1.md` makes no
     claim about it.
   - **Fix (optional, when wiring):** recompute the arcs for the 16.2° cone, with shoulders sweeping about 16° and the
     tip about 148°, or keep Lucide's cone proportions.
2. **The ballpoint's ink sits toward the cap end.**
   - **Measured:** the centroid (+0.41, −0.46) lies 0.62 units along the pen axis toward the cap and 0.03 across it,
     about 0.5 px at 20 px. Lucide `pen` is at (−0.06, +0.07).
   - **Cause:** the cap and the clip weight the top-right end, while the cone tapers to a point.
   - **Effect:** small. In the pen picker the glyph sits beside `fountain-pen`, whose centroid is 1.03 units off toward
     its own tip (−0.73, +0.73), and the Proposed row does not look unbalanced (`sheetcrops/alt-penfamily-*`).
   - **Fix (optional, only if Kavin finds it high):** translate the whole glyph by (−0.44, +0.44). That moves the
     centroid to about (−0.03, −0.02) and the lowest centreline point to y 21.96, still inside [2, 22]. This is
     computed, not rendered.

#### Observation (no defect)
- **Pen family (decision b).** In the Proposed row the Ballpoint now differs from the Fineliner (Lucide `pen`) in three
  ways, not only by the clip: a slimmer barrel (4.24 against 5.64 units), a longer pointed cone (1.34 against 0.84
  barrel widths) and the clip. Its counter stays open at 16 px and 1x (about 1.5 px). This weakens the caveat in my
  re-check 1 recommendation (b), and the recommendation stands: adopt the Proposed mapping, wired after B3.

### What a student sees at 20 px
- **`pointer-off`:** a hand with a raised pointing finger, cut by a diagonal slash, which beside the label "Apple Pencil
  only" reads as "finger input off".
- **Ballpoint (proposal):** a slim, straight-sided pen with a long pointed tip and a small hooked clip near the cap,
  which reads as a ballpoint and stands apart from the broader Fineliner beside it.

### Evidence files (gitignored, this worktree)
`.shots/G1r/recheck2/` contains:
- logs: `vitest-icons.log`, `typecheck.log`, `check-changed.log`, `probes-summary.log`, `probes-run.log`,
  `probe-*.log`, `zoom.log`, `geom.log`, `sheet-run.log`, `sheet-u2-run.log` and `sheetboxes.json`;
- scripts: `probes.mjs`, `zoom.mjs`, `geom.mjs`, `crops.mjs`, `sheetboxes.mjs` and `sheetcrops.mjs`;
- folders: `zoom/`, `crops/`, `sheetcrops/`, `sheet/` (the regenerated sheet) and `sheet-u2/` (the `--id U2-glyphs`
  run);
- `ballpoint-c466bfd.svg`, the previous ballpoint, for comparison.
