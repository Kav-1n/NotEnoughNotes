# RT4b — Review templates for Q2, V1 and H1

## What I wrote

- `docs/task-specs/reviews/Q2-review.md`: reviewer claude-sonnet-5-5 for author gemini-4-neon. Real access first
  (names, focus, 2.5.7, 44×44 pt, reflow, contrast, motion), then sweep coverage, `R2` layout, `R3` fix-only scope
  with revert-and-fail checks, `R1`/`R4`, and the VoiceOver protocol handed to H1.
- `docs/task-specs/reviews/V1-review.md`: reviewer gemini-4-neon for author claude-sonnet-5-5. The look first
  (reviewer's own screenshots), PRD §10 gate with re-measured canvas share, phases `R1`, rejections `R2`, icons `R3`,
  baselines `R4` (config, sizes, double run, WebKit only), `R5`, `R6`, `R7`.
- `docs/task-specs/reviews/H1-review.md`: reviewer claude-sonnet-5-5 for author gemini-4-argon. Citations (`R1`, at
  least eight URLs opened), Google facts `R3`, hard stops `R2`/`R5`, a server dry run, and a checklist-coverage
  mapping that includes Q2's protocol and SP1b.
- Format copied from `B9b-review.md`, with server wording and "No full CI from you".

## Open questions for the coordinator

1. H1 reviewer may fetch public official docs pages (read-only GET) to check citations. The B9b template says "no
   network services that need accounts", which does not forbid it, but confirm.
2. H1 dry run uses `vite preview`, which does not apply `_headers`; the template asks for the file check plus a note
   on what was seen over HTTP. Confirm that is enough, or name a header-aware local check.
3. V1 review needs WebKit on the server (two baseline runs). Confirm one spec file on one project may run directly
   (no queue), as the template says.
4. Q2 `R4`: the template asks the reviewer to check whether B3e merged first; confirm the merge order is visible in
   `git log` of the integration branch.
5. H1 hosting facts (Cloudflare 25 MiB, 20,000 files; Netlify 100 GB; GitHub Pages 10-minute cache) are claims in
   the spec. The template makes the reviewer check them; a mismatch is reported, not fixed.

## Contradictions found

- **H1** spec Deliverable 1 item 2 and Acceptance say to stop and call `orca orchestration ask`; `R2` forbids a
  blocking ask. The template follows `R2`.
- **H1** `R5` (client already created, in Testing) versus PRD §11.5 and the spec's step list, which says to create it
  at SP1; the template follows `R5`.
- **Q2** text names `src/**/__tests__/*.a11y.test.tsx`; `R2` bans `__tests__` directories. Template follows `R2`.
- **Q2** Depends line lists B3e nowhere but the "Runs alongside" line says it runs after Q2, while `R4` covers B3e
  merging first. Template checks both outcomes.
- **V1** D3 item 3 lists `todo`, `tbd` and `placeholder` as forbidden tokens; `R7` says whole-word, values only, so
  "To-do" passes. Template follows `R7`.
- **V1** `R3` says no owner wait for icons, while "Findings and fix policy" and D2 item 10 say ask the coordinator
  before replacing a glyph. Template accepts a proposal in the note approved by the coordinator.
- **V1** canvas share: PRD §10 says "> 90%" at all widths; spec D3 uses `>= 85%` below 744 pt (per D2f R10). Not
  ruled; the template tests the spec numbers and asks the reviewer to flag the gap to the PRD.
- **V1** `R4` says PNGs under 250 KB; spec D4 item 1 says "~80–250 KB, strictly < 1 MB". Template uses 250 KB with
  1 MB as the hard limit.
- **V1** the spec's `R1` places the D2 UI item 12 (Q2's `ContextMenu` check) in Phase B; the Q2 spec makes Q2 fix it.
  No conflict, but V1 must not re-fix it.
