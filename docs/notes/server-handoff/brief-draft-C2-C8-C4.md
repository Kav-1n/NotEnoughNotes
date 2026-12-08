TASK: draft THREE build specs, in this order, each committed on its own: docs/task-specs/C2.md (selection export as
SVG or PDF), docs/task-specs/C8.md (tool lock and Option-drag duplicate) and docs/task-specs/C4.md (alignment guides
while moving a selection). They build after wave 4, in that order; say which of them may build in parallel.

STATUS (overrides older facts anywhere): see the common brief below. Use the fixed names given here only after
checking them in the spec or code they come from; where a name differs, the spec or merged code wins and your report
says so.

=== C2 — Selection export as SVG or PDF ===

HEADER FACTS
- Build agent `claude-sonnet-5-5` (high); reviewer `gemini-4-neon` (high), review file `reviews/C2-review.md`;
  worktree `c2-selection-export`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5933.
- Depends on B3s (selection, the More row, `SelectionEnv.renderSelection`), B7 (PDF export and the
  `selection.shareImage` PNG share: B7.md item 10, the action table, and the Kav-1n/b7-pdf branch), B5, B6, B3x,
  B4 and wave 4 merged. Blocks nothing (C8 follows it in order only).

SCOPE
- R7 section 4 row C2 and section 5.2: share or save the current selection as SVG, or as a one-page vector PDF
  cropped to the selection, beside the PNG that B7's `selection.shareImage` delivers. Find exactly what B7 ships for
  the selection (the sheet or menu, formats, file names, `bridge.saveFile` versus `navigator.share` with files and
  the fallbacks, progress and cancel) and extend that path: no new toolbar button, one entry point with a format
  choice (decide its shape with the design docs; mark the choice "(coordinator: confirm)").
- SVG content rules, one per content kind, each with a test: ink strokes as filled outline paths from B1a's
  outline geometry (pressure and nib shape kept); highlighter strokes behind ink in ADR-0002 section 6 order and how
  the tiles' blending maps to SVG (mix-blend-mode or a flattened colour; decide with WebKit and PDF viewers in mind);
  shapes; typed text (B5: SVG text with the self-hosted fonts referenced, embedded or outlined; check each font's
  licence for embedding); images (B6, embedded as data URIs with the crop applied); study tape (B3x: as shown or
  revealed?); the page background, template and PDF page under the selection (in or out; follow B7's "As shown"
  and print-friendly modes); dark paper and INK-4 adaptation (export the light rendition or what is shown; follow
  B7). Coordinates in pt, a viewBox from the selection bounds plus a margin.
- Cropped PDF: reuse B7's vector PDF writer (name its module and functions on the B7 branch) with the page box set
  to the selection bounds plus a margin, and B7's content rules. No second PDF library.
- Size and time caps for large selections (stroke and image counts, bytes), progress and cancel, and the error
  copy when a cap is hit or a font or image is missing. Runs off the main thread where B7's worker allows.
- Security (S1): the SVG holds no script, event attribute, external reference or foreignObject; text is escaped;
  tests prove it on a hostile corpus (typed text with markup, a hostile notebook title in the file name).
- Strings, action ids or args (ADR-0006 section 5), file naming, E2E tagged by SEL-2 or a proposed PRD id.

=== C8 — Tool lock and Option-drag duplicate ===

HEADER FACTS
- Build agent `gemini-4-neon` (high); reviewer `claude-sonnet-5-5` (high), review file `reviews/C8-review.md`;
  worktree `c8-tool-lock`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5934.
- Depends on B3 (tool registry, toolbar, popovers), B3s (selection drag, `edit.duplicate`, `PASTE_OFFSET_PT`), B5
  (text box insertion), B6 (image insertion), B3x (study tape, zoom box), B3e (element stamping), B12 (gesture map,
  palm rules), U2 (presets) and wave 4 merged. Blocks nothing.

SCOPE
- R7 row C8, two features in one task:
  (a) Tool lock. List, from the merged code, every tool that returns to the previous tool after one use (text box,
  image, element stamp, shape, study tape, zoom box, the eraser's "Return to previous tool", which is on by default
  per Kavin, and any other). Design how a lock is set (long press on the tool, a pin in its popover or a menu row;
  decide with R1's notes on Goodnotes's pinned text tool in docs/research/notability-goodnotes.md), how it shows
  (glyph state, VoiceOver value such as "locked", the 44 pt target), how it ends (tap the tool again, Escape,
  another tool), whether it persists (session or a device setting in keys.ts) and how it interacts with the
  eraser's setting. Mark the defaults "(coordinator: confirm)". Kavin's G1 rule: any glyph you need comes from
  Lucide per iconography.md section 0, or is a proposal that he sees at real size before it merges.
  (b) Duplicate while dragging. Option (Alt) held when a selection drag starts leaves the original and moves a copy:
  new ids and createdAt HLCs, one history group (ADR-0003 section 7), the same paste rules as `edit.duplicate`
  (items, strokes, images, text, read-only notebooks). A hardware keyboard with Pencil or finger; a mouse or
  trackpad pointer. The single-pointer alternative (WCAG 2.5.7) already exists if Duplicate plus a drag or Move here
  covers it: verify and say so. A touch gesture (R7 suggests a two-finger hold-drag) only if it does not collide with
  B12's gesture map and palm rules; otherwise out of scope with the reason.
- Sync: confirm that no schema change is needed; name the model calls the copy uses.

=== C4 — Alignment guides while moving a selection ===

HEADER FACTS
- Build agent `gemini-4-neon` (high); reviewer `claude-opus-5-5` (high), review file `reviews/C4-review.md`;
  worktree `c4-align-guides`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5935.
- Depends on B3s (transform box, drag and resize), B1b (spatial index, overlay layer), B5 and B6 (their own move
  and resize paths, if separate), B13 (settings screen, device settings), B12 (haptics, if any) and wave 4 merged.
  Blocks nothing; C3 and C6 follow it in order only.

SCOPE
- R7 row C4: while a selection (and, if their paths are separate, a text box or image) is moved or resized, it
  snaps to the edges and centres of nearby content on the same page and to the page's edges and centre; transient
  guides draw on the overlay in token colours, light and dark. Decide the candidates (stroke bounds, clusters, text
  boxes, images, template lines), equal-gap guides (in or out), the threshold in pt at any zoom (from INPUT_CONFIG
  or a proposal), how to suspend snapping during a drag (a modifier key; a touch way, or none), and how it coexists
  with B3s's rotation snaps and B3's angle snaps.
- Settings: a toggle (device setting in keys.ts, a row on B13's settings screen in an owner block), default on or
  off "(coordinator: confirm)".
- Performance: PRD 7.1's per-pointer-event JS budget; candidates come from the spatial index with a cap; a Q1 bench
  for a 3,000-stroke page if Q1's harness allows it.
- Accessibility: guides are decorative; say what VoiceOver hears when a keyboard nudge snaps (or that nudges do not
  snap) and how reduced motion affects the guides.
- Tests: pure snap math with fast-check properties (a snapped position is within the threshold, idempotent, never
  moves content off the page), unit tests of the candidate query, E2E with the pen and fingers helpers.

READ (in addition to the common brief)
- PRD sections 5.3-5.5 (INK, SEL, SHP), 5.7 (PDF-2) and the TOOL and SET rows your features touch; ADR-0002
  sections 6 and 8; ADR-0003 sections 2, 3 and 7; ADR-0005 (fonts, pdf.js and the PDF writer); ADR-0006 section 5.
- B3s.md (all), B3.md, B3x.md, B5.md, B6.md, B7.md with the Kav-1n/b7-pdf branch, B3e.md, B12.md, B13.md with the
  Kav-1n/b13-settings branch, U2.md, B1a.md, B1b.md, D4a.md-D4d.md, and Q1.md, Q2.md, S1.md, V1.md and H1.md for the
  gates; their review files and fix rulings in docs/task-specs/reviews/; docs/KNOWN_ISSUES.md.
- docs/research/tldraw-features.md (sections 2, 4 and 5), notability-goodnotes.md and ipad-ux-gestures.md.

Write only docs/task-specs/C2.md, C8.md and C4.md, committed separately (`docs(specs): C2 ...` and so on). One
report with worker_done, as the common brief says (under 100 lines for all three).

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
