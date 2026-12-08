You are the drafter of task **RT4b, review templates for Q2, V1 and H1**, on NotEnoughNotes (Linux server). You run
on Antigravity claude-sonnet-5-5. Today is 2026-12-08. Docs only: no source, tests or CI.

Your worktree is a new child branch of the integration branch `Kav1n/feat-notenoughnotes-ipad-app`. Read `AGENTS.md`,
then these, in order:

1. `docs/task-specs/reviews/B9b-review.md`: the format to copy exactly (title line, persona paragraph, "Where you
   are", "Hard rules", "Read", "Do" with the CI step that takes the author's queued CI instead of running one,
   "Output", time box, worker_done line). It is written for the Linux server; keep its server wording, including the
   CPU rules and "No full CI from you" for reviewers.
2. `docs/task-specs/reviews/B6-review.md`: the depth and style of a good "Defects, highest value first" item and of
   the "Focus" probes (Windows wording there is outdated; do not copy it).
3. `docs/task-specs/Q2.md`, `V1.md` and `H1.md` in full, each including its "Coordinator rulings (2026-12-08)" section
   at the end (Q2 R1–R4, V1 R1–R7, H1 R1–R5; the rulings override the text above them), then only the sections of
   other docs those specs name and that you need for precise probes (`docs/design/**`, ADR-0001 §6, ADR-0004 §2 and
   §13, ADR-0007 §5, `docs/PRD.md` §10 and §11.5).

Write three files:

- `docs/task-specs/reviews/Q2-review.md`: author gemini-4-neon (high), reviewer claude-sonnet-5-5 (high), worktree
  `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/q2-a11y` (branch `Kav-1n/q2-a11y`), probe files named
  `__probe__*.a11y.test.tsx` next to the component under test. Real access first: VoiceOver names, roles and states
  come from the string catalog and make sense read aloud; focus order, visible focus and focus never hidden behind
  the toolbar or keyboard (WCAG 2.2 2.4.3, 2.4.7, 2.4.11); every drag has a single-pointer alternative (2.5.7);
  44×44 pt targets (project rule, above 2.5.8); reflow at 320 pt (1.4.10); contrast in light and dark (1.4.3,
  1.4.11); reduced motion and reduced transparency; keyboard paths for every action. Then the axe sweep's coverage
  (every screen, route and overlay the spec lists, light and dark), the R2 test layout, R3's fix-only scope (each fix
  with a test that fails without it, no restyling), R4, and the real-iPad VoiceOver protocol handed to H1.
- `docs/task-specs/reviews/V1-review.md`: author claude-sonnet-5-5 (high), reviewer gemini-4-neon (high), worktree
  `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/v1-visual` (branch `Kav-1n/v1-visual`). The look first: the
  visual identity in `AGENTS.md` (lavender `#9373D1` / `#BCA5F2`, light `#F8F7FC`, dark `#222129` / `#191820`,
  maximum writing space, no cluttered toolbars) and the PRD §10 Visual Craft gate (> 90% canvas, ≥ 95% in Focus, zero
  clipping from 320 to 1366 pt, no placeholder text), checked by looking at screenshots the reviewer takes, not only
  by reading assertions. Then the phases (R1), the item-13 rejections (R2), the icon policy and `chevron-up` (R3),
  the baselines (R4: config values, PNG sizes and total, determinism by running the baseline spec twice on one
  project, WebKit only, CI never updating snapshots), `docs/PRD.md` untouched (R5), `playwright.config.ts` limits
  (R6) and the placeholder scan (R7).
- `docs/task-specs/reviews/H1-review.md`: author gemini-4-argon (high), reviewer claude-sonnet-5-5 (high), worktree
  `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/h1-deploy` (branch `Kav-1n/h1-deploy`). Truth and safety first:
  every host, limit and price claim has an official URL with an access date or is marked unverified (R1), and the
  reviewer opens a sample of those URLs; the Google facts R3 asks for; nothing was deployed, published or signed into,
  no secret or client id is committed, and the owner gates are hard stops (R2, R5). Then a dry run of the guide's
  build, preview and headers steps on the server (only what needs no account), and the real-iPad checklist's
  coverage: every PRD item and every "real iPad: unverified" note in `docs/notes/**` and `docs/KNOWN_ISSUES.md` maps
  to a checklist step with a clear pass or fail, including Q2's VoiceOver protocol and B11w's SP1b.

Rules for all three files:
- Every probe traces to the spec text, a ruling, an ADR, ARCHITECTURE, a design doc or a PRD item; cite it (`R4`,
  ADR-0007 §5, PRD §10). Do not invent requirements. Where a spec leaves something open, list it as a question in
  your note instead of writing a rule.
- Q2 and V1 include the "Accessibility and layout" probe group (axe in light and dark at 320, 507, 1024 and 1366 pt,
  44×44 pt targets, VoiceOver names from the string catalog, zero horizontal overflow at 320 pt). All three include
  the "unverified" line (real-iPad behaviour always is).
- Prose lines at most 120 characters; a blank line before each heading.

Finish: commit the three files and a short `docs/notes/RT4b.md` (what you wrote, open questions for the coordinator,
and any contradiction you found between a spec and its rulings or an ADR) as `docs(specs): Q2, V1 and H1 review
templates`. Never push; never edit coordinator-owned docs or the specs themselves. Send worker_done with the commit
hash and the open questions, one line each.
