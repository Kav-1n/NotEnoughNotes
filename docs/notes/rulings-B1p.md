# Rulings B1p â€” hand-off note

Task `task_32469b8b63e7` (2026-12-07): apply the coordinator's B1p rulings (`P1`â€“`P7`) to `docs/task-specs/B1p.md`
and write `docs/task-specs/reviews/B1p-review.md`. Docs only; no code, no commits (shared worktree).

## Outcome
- **B1p.md** (200 lines): every ruling applied, the two `(coordinator: confirm)` marks removed, and
  `## Coordinator rulings (2026-12-07)` added at the end.
  - **P1 (versions):** item 10 keeps version 1 and `[1]` with no codec change, and adds the pre-H1 retune rule
    (re-frozen pencil and tape goldens, no bump; version 2 from H1 on). Item 13 puts the rule in the README.
  - **P2 (renderer):** the conditional B1b seam is now "B1b as amended 2026-12-07". It cites
    `path2dCache.ts` (one `Path2D` per stroke, one fill with `OUTLINE_FILL_RULE`, `'highlighter'` only for tool
    4) and states that the wet canvas and `renderPageToCanvas` follow the same rule. B3x proves it. The Goal no
    longer says "must need".
  - **P3 (grain budget):**
    - Item 5: quad holes, plus `grainCell(width)`. The cell is `PENCIL_GRAIN_CELL_PT` for narrow strokes and grows
      with the style width. The width is known at stroke start, so E1 holds, and the lattice stays page-anchored
      for a given width.
    - Item 12: the 2,000 vertices per 100 pt budget at the lowest coverage for 0.5â€“16 pt, with counts at six widths.
    - The dense fixture is named `pencilShadingFixture()` in `src/test/ink/fixtures.ts`.
    - A property test covers the budget.
  - **P4 (ink fraction):**
    - Item 5: holes cover at most half of any body's raster area; hole area is at most half the cell area.
    - A property test covers the bound.
    - Tool 5 joins the B1a-fix C1 table: body area â‰¥ 0.7 Ã— the tap's, filled area â‰¥ 0.5 Ã— body.
  - **P5 (revealed alpha):**
    - Item 9 now says one value between 25 % and 40 % (`40`â€“`66`). "With B3x's reviewer in mind" is dropped.
    - Hand-off extras specify the contrast table; a unit test recomputes it with B1a's `contrastRatio`.
  - **P6, P7:** confirmed text kept; the header logistics match P7, and the header says the task builds once B1a
    merges.
- **B1p-review.md** (98 lines): `gemini-4-carbon` (high) reviews `claude-opus-5-5` (high) in `..\b1p-pencil`,
  following the B14-review format, with every probe the task lists.

## Not resolved as written
- **P5 paper choice.** The ruling asks for the table "on white and on the darkest paper". For a revealed strip,
  white and OLED black are the *best* cases:
  - Dark Obsidian ink over a strip blended on a darker light paper has lower contrast.
  - Light resolved ink over a strip on Night Slate (`#222129`) has lower contrast than on OLED black.
  - The spec therefore asks for every paper of tokens Â§1.4. That set still includes white and OLED black, and it
    names the worst cases.
  - B3x's 4.5:1 rule (X4) is checked against the worst case. The coordinator may narrow this back.
- No other conflicts.
