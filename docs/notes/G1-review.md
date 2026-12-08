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
