TASK: draft TWO build specs, each committed on its own: docs/task-specs/C3.md (ink-native arrows) and
docs/task-specs/C6.md (closed-shape fill and dashed or dotted strokes), plus ONE ADR-0003 section 3 amendment that
serves both, drafted word for word in your report (never in the ADR). They build after C2, C8 and C4. The R7
research batches them so the stroke codec changes once; your amendment is that single change.

STATUS (overrides older facts anywhere): see the common brief below. Use the fixed names given here only after
checking them in the spec or code they come from; where a name differs, the spec or merged code wins and your report
says so.

=== Shared: the codec amendment (decide it first; both specs cite it) ===
- ADR-0003 section 3 (codec v1: the flags word with bit 6 `dashed` reserved as P1 and bits 7-15 reserved; the
  shape block `kind` u8 with kinds 1-6 and `n` f32 parameters) and its rule for records an older app cannot decode
  (kept unchanged in the doc, not drawn, counted in diagnostics; a new codec version also bumps the page doc schema
  in section 8, so older apps become read-only). Read the merged codec in src/ink/codec/ and its property tests.
- Compare at least: (1) new flag bits plus optional trailing fields in codec v1; (2) new shape kinds; (3) codec
  version 2 with a page schema bump. For each, what an app without the change does with an arrow, a filled shape or
  a dashed stroke (does it vanish, render plain, or turn the notebook read-only?), what a round trip through that
  app keeps, the B2 migration and schemaVersion handling (CURRENT_SCHEMA.page), and the encode(decode(b)) = b and
  total-decoder properties. Choose one with reasons; Kavin's rule is never lose data, and a stroke that silently
  vanishes on his second device is a visible failure even if the bytes survive. Mark the choice "(coordinator:
  confirm)".
- Say which task lands the codec change (a shared first step in C3, or in C6), and how the other builds on it, so
  the two can build in parallel once the codec part is merged; or explain why they must run one after the other.
- Every consumer of the stroke record, with the behaviour each needs and a test: the renderer, tiles and the
  stroke cache (B1b; layer order in ADR-0002 section 6: where does a fill sit relative to highlighter and ink?),
  hit-testing and lasso (B1a hit, B3s: does tapping inside a filled shape select it? does the lasso's 60 % length
  rule still hold?), the stroke and precise erasers (B1a erase: what a split does to arrowheads, fill and dash),
  transforms and bakeTransform (B1a transform, B3s: dash lengths and arrowheads under scale and rotation),
  shape editing (B3s vertex handles), recolour and re-weight (B3s), dark-paper adaptation (INK-4) of fill colours,
  study tape and the eraser shield (B3x), PNG export (B3s renderSelection), SVG and cropped PDF export (C2), vector
  PDF export (B7), thumbnails (B4), handwriting recognition input (B10: are arrows and fills excluded?), Elements
  (B3e stores strokes in lib.elements), presets (U2: does a preset carry dash or fill?), audio replay (B8: strokes
  with an audio ref), versions and .nen export (B11v), and Drive sync (B11).
- Sync and compatibility tests: two devices where one runs the build before the change (a fixture of encoded
  records from today's codec, committed small): concurrent edits of the same arrow or filled shape converge; the
  old build's handling matches the amendment's promise; fast-check over random records with the new fields.

=== C3 — Ink-native arrows ===

HEADER FACTS
- Build agent `claude-opus-5-5` (high); reviewer `gemini-4-carbon` (high), review file `reviews/C3-review.md`;
  worktree `c3-arrows`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5936.
- Depends on B1a (shapes and recognition in src/ink/shapes/), B3 (shape tool, hold-to-snap), B3s (vertex handles,
  selection bar), B7, C2 and C4 merged (C4 only for order). Runs alongside C6 as your amendment decides.

SCOPE
- R7 section 4 row C3: hold-to-snap (SHP-1) and the Shape tool (SHP-2) recognise one- and two-headed arrows drawn
  as one stroke or as a line plus a separate head (decide which, with the recogniser's timing at hold time);
  a selected line or polyline can add or remove arrowheads (selection bar or shape editing; 44 pt; VoiceOver).
  The curved arrow with a midpoint bend handle: in or out of scope, decided with R7's hours and B3s's handles.
- Arrowhead geometry: size and angle relative to stroke width, drawn in the stroke's pen and colour, pressure or
  not, how it renders at every zoom, on dark paper and in exports. Recognition quality: B1a's shape fixtures and
  corpus with no regression on the existing classes (state the false-positive measure and its bar, "(coordinator:
  confirm)" if no doc gives one).
- Pencil feel: no added latency on the wet-ink path (PRD 7.1); an owner step on the iPad for snapping arrows.

=== C6 — Closed-shape fill and dashed or dotted strokes ===

HEADER FACTS
- Build agent `claude-opus-5-5` (high); reviewer `gemini-4-carbon` (high), review file `reviews/C6-review.md`;
  worktree `c6-fill-dash`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5937.
- Depends on B1a, B1b, B3 (pen and shape popovers, palettes), B3s, U2, B7, C2 and C4 merged (C4 only for order).
  Runs alongside C3 as your amendment decides.

SCOPE
- docs/KNOWN_ISSUES.md "(B3) Auto-Fill Closed Shapes is not built: codec v1 has no fill field (ADR-0003 §3)":
  close it. Fill applies to closed snapped shapes (triangle, rectangle, ellipse, polygon; freehand closed strokes in
  or out, decided); the fill colour (the stroke colour at a fixed translucency, or a chosen palette colour; decide)
  and its dark-paper adaptation; layer order; how fill is turned on (B3's auto-fill toggle, if the design has one,
  and on a selection).
- Dash: bit 6 `dashed` plus dotted (another bit or a small style field, per your amendment); pattern lengths that
  scale with width; how dashes follow a variable-width pressure outline; round or square dots; where the control
  lives without clutter (pen and shape popovers, the selection bar's More); presets (U2) and Elements (B3e).
- Find every design-doc mention first (docs/design screens, components.md, toolbar-rows.json, ia.md section 8):
  B3's spec may already reserve UI for auto-fill or dashes.

READ (in addition to the common brief)
- ADR-0003 (all; sections 1-3, 7, 8 and 11 especially), ADR-0002 (sections 6-8), ADR-0004 (what sync sends and
  verifies), ADR-0006 section 5; PRD sections 5.3-5.5 (INK, SEL, SHP) and 7; ARCHITECTURE sections 2, 6, 7 and 9.
- src/ink/codec/, src/ink/shapes/, src/ink/erase.ts, hit.ts, transform.ts and outline.ts with their tests; the
  engine's stroke rendering and tiles (src/engine); B1a.md, B1b.md, B3.md, B3s.md, B3x.md with its branch, U2.md,
  B7.md with its branch, B10.md with its branch, B3e.md, B8.md, B11.md, B11v.md; docs/notes/B1a.md and B2.md (codec
  and migration tests); C2.md if it exists on Kav-1n/draft-c2-c8-c4 (read-only; it may still change); the review
  files and fix rulings in docs/task-specs/reviews/; docs/KNOWN_ISSUES.md.
- docs/research/tldraw-features.md (sections 2-5), notability-goodnotes.md and ink-and-content-tech.md.

Write only docs/task-specs/C3.md and C6.md, committed separately (`docs(specs): C3 ...` and so on). One report with
worker_done, as the common brief says (under 100 lines), with the ADR-0003 amendment text in item 6.

==== COMMON BRIEF ====
COMMON BRIEF FOR THE R7-PICK SPEC DRAFTERS (C2, C8, C4, C3, C6)

You are drafting task specs for NotEnoughNotes ("Made by Kav1n"): an offline-first iPad note-taking PWA with
excellent Apple Pencil ink. It syncs to the user's own Google Drive. I am the coordinator. Today is 2026-12-08.
Your task brief above names the specs you write. Each task builds later, in its own worktree.

WHAT THESE TASKS ARE
- Kavin (the owner) picked five features from the R7 tldraw research (docs/research/tldraw-features.md, sections 4
  and 5.2; task spec docs/task-specs/R7.md). They build after feature-complete and after wave 4, in this order: C2
  selection export as SVG or PDF; C8 tool lock and Option-drag duplicate; C4 alignment guides while moving a
  selection; then C3 ink-native arrows together with C6 shape fill and dashed or dotted strokes (both need an
  ADR-0003 section 3 amendment). Product inspiration only: no tldraw code, packages, icons, fonts or assets.
- R7 is research, not a spec. Its file lists, hour estimates and "zero schema change" claims are unverified. Check
  every claim against the merged code and the final specs; where R7 is wrong, the code wins and your report says so.
- They build on a tested product: wave 4 (Q1 performance, Q2 accessibility, Q3 fault injection, S1 security, V1
  visual baselines, H1 real-iPad checklist) and D4a-D4d (UI direction 3, "Tldraw Ink" with the lavender accent)
  land before them. Each C task keeps those gates green itself: it re-baselines the V1 visual baselines it changes
  (listed in its note), keeps Q1's benches on any hot path it touches, passes Q2's axe and VoiceOver checks for its
  new UI, follows S1's rules for anything it exports or parses, and adds its rows to H1's real-iPad checklist. Find
  each gate's names in docs/task-specs/Q1.md, Q2.md, Q3.md, S1.md, V1.md, H1.md and D4a.md-D4d.md.

REPO (Linux server; updated 2026-12-08 17:45 UTC)
Your worktree is a new child branch of the integration branch Kav1n/feat-notenoughnotes-ipad-app (head bd73242 or
later), under ~/orca/workspaces/NotEnoughNotes/. `git log --oneline --first-parent -30` shows what has merged.
- Merged code is the truth for names: read it, not only its spec. docs/notes/<ID>.md describes each merged task.
  Merged now: B0, B0t, U1, B1a, B2, B2w, B1b (with B1b-fix stages A and B), B14, B9 (with B9i), B9b, B1p, B5, B3,
  B3s, P1, T1, B14p (presentation mode and laser pointer), B4 pages, B6 images and B12 gestures.
- Merging today; read read-only with `git show <branch>:<path>`: train 7 (G1 glyphs, U2 preset slots) on
  Kav1n/train-7-stage, and the sync train (B11 Drive sync core, B11w sign-in and sync UI) on Kav1n/sync-train-stage.
- Built or building, not merged yet (read their branches read-only the same way; final specs in docs/task-specs/):
  B3x Pencil, Study Tape and Zoom Box (Kav-1n/b3x-ink-extras), B13 settings and onboarding (Kav-1n/b13-settings),
  B8 audio (Kav-1n/b8-audio), B10 search and handwriting recognition (Kav-1n/b10-search), B7 PDF import and export
  (Kav-1n/b7-pdf), B11v versions, trash and .nen export (Kav-1n/b11v-versions). Not started: B3e Elements
  (docs/task-specs/B3e.md). Unmerged code can still change: where your spec relies on it, name the branch and the
  commit you read, and say so in your report.
- Every final spec ends with a "Coordinator rulings" section; docs/task-specs/reviews/ holds the review files and
  the fix rulings. Design: docs/design (README.md first; screens/, components.md, ia.md, tokens.md,
  toolbar-rows.json, iconography.md, mockups/*.html); the reference image is docs/design/reference/visual-direction.png.

HARD RULES FOR YOU
- Write only the spec file(s) your brief names (docs/task-specs/<ID>.md) in your own worktree. Edit nothing else.
- Commit the spec(s) on your branch with `docs(specs): ...` messages. Never push, merge, rebase, stash or reset.
- Do not start workers, servers, builds or test runs. Do not install packages. No logins of any kind.
- Other agents work at the same time in their own worktrees. Never touch their files.
- Never use ChatGPT or GitHub Copilot.
- Linux bash. Run `. scripts/env.sh` first if you need node or npm (for example a read-only `npm view`). Prefer your
  file-reading tool over shell commands. The server is heavily loaded: no heavy commands of any kind. Your worktree
  has no node_modules: read installed package code in ~/orca/projects/NotEnoughNotes/node_modules (read-only), and
  grep only named directories (src/, docs/, e2e/, scripts/), never the whole tree.

WHAT TO READ (stop when you have what you need, but verify every section you cite)
- AGENTS.md, including Environment: the server CPU rules bind every heavy run your spec plans.
- docs/task-specs/_build-common.md and _feature-common.md, all of both. Your spec must not repeat them, only add.
  Note the "Shared files several tasks extend" rule (owner blocks in en.ts, keys.ts, AppServices/TestServices,
  installs.ts, SlotMap, EngineStrings, device settings, topics; e2e hooks).
- PRD section 5 (the feature rows your task touches), section 7 (7.1 performance, 7.2 reliability and zero data
  loss, 7.3 accessibility, 7.4 privacy and security, 7.5 compatibility and offline), section 10 (quality gates) and
  section 11 (resolved decisions).
- ADR-0007, especially section 5 (E2E, projects, visual baselines), 7 (the `npm run ci` gate), 8 (licences) and 9
  (performance and device verification outside the gate). ADR-0006 section 5 (action ids).
- docs/ARCHITECTURE.md: sections 2 (owners and import rules), 4, 5, 8, 9 (invariants), 10, 11 (testing map), 12, 13
  (open items) and the amendment log.
- Everything already said about your feature. The ids C2-C8 collide with other uses ("re-check 2 C2"), so grep
  docs/ for R7 and for your feature's words (for example "shareImage", "SVG", "duplicate", "Option", "snap",
  "guide", "arrow", "dashed", "fill"), skipping docs/CHECKPOINTS.md and docs/notes/server-handoff/. Every item
  addressed to your feature in a spec, a review file, a ruling note, a builder note or docs/KNOWN_ISSUES.md must
  appear in your spec as a deliverable, a check, or an explicit "out of scope, owner X". List the sources in your
  report.
- The merged code your task extends, and the test helpers it reuses (e2e/ helpers such as the `pen` and `fingers`
  helpers, src/test, scripts/eslint-plugin-nen). Never plan a helper that already exists.

C-TASK FACTS (binding)
- These are build specs, like B3e.md: use the build-spec sections below. Add "Owner steps (real iPad)" only where
  a behaviour can be judged only on the device (Pencil feel, hardware-keyboard modifiers, the Share sheet); the
  agent prepares the steps and never claims an iPad result.
- PRD ids: if your feature has no PRD row, propose one (id, priority, description, acceptance, Playwright line) in
  your report as a PRD amendment, and tag the spec's E2E titles with it marked "(coordinator: confirm)".
- A missing seam in an earlier task is expensive now. In this order: use what exists (registries, actions, topics,
  slots, install(deps), owner blocks, e2e hooks); extend an earlier task's file only where its spec lets later
  tasks extend it, inside your own marked block; otherwise propose the seam in your report and mark the spec line
  "(coordinator: confirm)".
- Owner blocks: list every block your task needs in shared files (file, block name, contents). I add the empty
  marked blocks in one coordinator commit before the C tasks start. Never plan to append outside a block.
- Strings: user-visible copy comes only from docs/design/ia.md section 8 through U1's catalog. Name catalog keys;
  list new keys as proposals for your en.ts block (with the exact English copy).
- New dependencies must be free and open source (record licence and size; check versions with read-only `npm
  view`). Prefer what is installed (B7's PDF writer, B1a's geometry, B3s's renderSelection). The lint folder table
  (scripts/eslint-plugin-nen/index.js) is deny-by-default per folder: a new import it forbids needs a named owner.
- Bundle: budgets are 200 KB gz for the library entry and 250 KB gz for the editor chunk (ADR-0002); C features
  load lazily where they can. State each task's cap in KB gz against the integration branch at its start, marked
  "(coordinator: confirm)".
- Heavy-run budget: the merge train is every task's full CI. A task runs light checks while it builds (AGENTS.md
  rule 3) and at most two targeted heavy runs through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<cmd>'` (coverage of
  its directories, a short multi-spec E2E). Each queued run waits 30-60 minutes for a slot. No wall-clock
  assertion inside `npm run ci` unless it is robust to an 8 vCPU server at load 20-45.
- E2E: each spec states its fixed E2E_PORT from your brief. Playwright E2E_WORKERS=2 and chromium-landscape unless
  a check needs Safari behaviour; name the WebKit projects a check needs.
- Runs alongside: say which C tasks may build in parallel (disjoint file sets) and which must wait, and why.

GENERAL RULES FOR EVERY SPEC
- Every task has its own worktree and branch, writes docs/notes/<ID>.md, then gets an independent review by the
  other model family, a fix loop and a --no-ff merge through a merge train whose full `npm run ci` must be green.
- Accepted ADRs are binding. If two docs conflict, do not resolve it silently. Pick the reading most consistent with
  the ADRs, mark it "(coordinator: confirm)" only if it truly matters, and list it in your report.
- Persisted formats: a new field in a Yjs doc, a codec change or a new blob kind follows ADR-0003 (schemaVersion,
  unknown-field preservation, migrations through B2, section 3's rule for records an older app cannot decode). Say
  exactly which doc and field, and whether an ADR amendment is needed (draft its text in your report, never in the
  ADR).
- Never invent APIs or numbers. Every threshold, budget, schema field and version comes from a doc you cite, or is
  a proposal marked "(coordinator: confirm)".
- In the spec, cite sections, function names or constants, never line numbers. (Your report may cite file:line.)
- UI: 44x44 pt targets, light and dark, portrait, landscape and narrow Split View (320 pt), WCAG 2.2 AA including a
  single-pointer alternative for every drag (2.5.7), VoiceOver names, keyboard operation, reduced motion. No new
  top-level toolbar chrome unless your brief allows it: AGENTS.md asks for maximum writing space.

SPEC FORMAT (mirror the house style of B3e.md, B4.md and B11w.md)
- Title line `# <ID> — <name>`.
- Bullet header: Agent/model; Worktree (`<name>`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app);
  Reviewer and review file (`reviews/<ID>-review.md`); E2E port; Date; Depends on; Blocks; Runs alongside.
- Then this line: "Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their
  rules apply in full."
- Sections: Goal; Read (exact ADR, ARCHITECTURE, PRD and design sections); Allowed paths (explicit globs, named
  blocks of shared files, what is NOT yours and who owns it); Deliverables (numbered, concrete: every module, file,
  script and public member, behaviours, error handling, edge cases); Seams with earlier and later tasks; Tests
  (unit, fast-check properties where ADR-0007 requires them, Playwright E2E on B0's projects with titles tagged by
  PRD id, invariant tests named exactly after ARCHITECTURE section 9 ids, coverage); Heavy-run budget; Out of scope
  (who does it); Acceptance checklist (objective and tickable); Hand-off extras (what the note must contain beyond
  the common files); Names used (every module path and member you rely on, with the spec section or merged file it
  comes from).
- Dense and precise: no fluff, no repetition of the common files. A blank line before every heading. Lines of at most
  120 characters (tables exempt). Target 160-280 lines per spec.

YOUR REPORT (send it with worker_done after committing the spec(s); under 100 lines in total)
1. Path and line count of each spec, and its commit.
2. Conflicts, gaps or ambiguities between docs, or between a spec and code (with file:line), and how the spec
   handles each. Every R7 claim you found wrong.
3. Decisions you made that I should confirm, one line each.
4. Seams you need from earlier tasks: exact names and members, which task owns them, whether they exist already.
5. Owner blocks you need in shared files (file, block, contents).
6. Action ids, catalog keys (with copy), keys.ts entries, persisted fields, npm scripts and new dependencies you add,
   and any PRD or ADR amendment text, word for word.
7. Owner (Kavin) steps and approvals each spec needs, and at which point the worker stops to ask.
8. Anything in the merged code, the specs or the design that looked wrong or missing for your feature.
