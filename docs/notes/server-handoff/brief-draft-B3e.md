TASK: draft ONE spec: docs/task-specs/B3e.md (Elements, also called stickers: save lassoed ink and shapes as
reusable stamps; PRD INK-10, P2). Wave 3c: B3e builds after wave 3b, alongside wave 4. Its design is already
recorded in B3x.md item 17; your spec turns it into a buildable task, including the ADR-0003 amendment text.

STATUS (overrides older wave facts anywhere): see the common brief below. Use the fixed names given here only after
checking them in the spec or code they come from; where a name differs, the spec or merged code wins and your report
says so.

=== B3e — Elements (stickers) ===

HEADER FACTS
- Build agent `gemini-4-neon` (high); reviewer `claude-opus-5-5` (high), review file `reviews/B3e-review.md`;
  worktree `b3e-elements`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5901.
- Depends on B3, B3s and B3x merged (and so B1a, B1b, B2, B2w, U1, B1p); check B3x.md item 17, B3.md and B3s.md
  for anything else B3e needs (for example presets, the clipboard payload, the Recordings or tools rows). Blocks
  nothing in wave 4; say which wave-4 tasks must include B3e's UI if it merges first (Q2, V1 baselines, H1).

SCOPE
- PRD INK-10 (the Playwright line is the acceptance journey: save a lassoed group into Elements, then stamp an
  editable copy onto another notebook). B3x.md item 17 is the binding design: a `lib` map `elements` keyed by
  element id, each with name, createdAt (HLC), order (fractional), bounds and strokes (codec v1 records relative to
  the element origin); ink and shapes only (text and images in the lasso are skipped with a notice); stamping
  writes new strokes with new ids and createdAt; elements sync through `lib` (SYNC-2); not prefs, not blobs; a size
  cap. Do not redesign it; where it is silent (cap value, ordering moves, rename, delete, empty state, thumbnails,
  cross-notebook stamping position, undo grouping), decide with citations or mark "(coordinator: confirm)".
- Persisted format: the ADR-0003 section 1 and 2 amendment (lib doc schema, schemaVersion handling, unknown-field
  preservation, migration through B2) drafted word for word in your report, not in the ADR. B2 accessor members
  for the `elements` map: name each member and where it lives; B2's model files belong to B2, so say whether B3e
  adds them in a marked block (which spec allows it) or needs a coordinator amendment.
- Creation from a selection (B3s: the selection bar or menu action and the clipboard payload shape, ruling C1),
  the Elements picker UI (where it opens from: toolbar, More menu or a tool; design docs first: docs/design
  screens, components.md, toolbar-rows.json, ia.md section 8 keys), stamping placement (tap to place, drag
  alternative for 2.5.7, keyboard path), the history group per stamp (ADR-0003 section 7), and how stamps interact
  with presets (B3.md says stickers use presets: find what that means).
- Sync, trash and versions: what happens to `lib.elements` on conflicts (B11), whether versions (B11v) include
  it, and that export needs no seam (stamps are strokes; B3x item 18).
- Action ids (ADR-0006 section 5; new ids are proposals with group, title key, shortcut and enabled rule),
  catalog keys, owner blocks in shared files, and the E2E tagged [INK-10].

READ (in addition to the common brief)
- PRD section 5.3 (INK-10) and 5.4; ADR-0003 (sections 1, 2, 6, 7 and the migration rules), ADR-0006 section 5;
  ARCHITECTURE sections 2, 6.2, 6.5, 6.6, 7.3 and 9.
- B3x.md (all; item 17 especially), docs/notes/rulings-B3x.md, docs/notes/amend-w3b.md (X10), B3.md (presets,
  toolbar rows, named exceptions), B3s.md (selection actions, clipboard payload) with
  docs/notes/server-handoff/ruling-C1-clipboard.md, B1p.md, B2.md (lib doc and accessors), B11.md and B11v.md
  (what syncs and what versions cover), reviews/B3x-review.md.
- Design: docs/design README, screens/ (look for elements or stickers), components.md, toolbar-rows.json, ia.md
  section 8.

B3e is a build spec: use the build-spec sections of the common brief (no "Findings and fix policy" or owner iPad
section unless something truly needs one). Target 180-280 lines. Write only docs/task-specs/B3e.md. One report with
worker_done, as the common brief says.

==== COMMON BRIEF ====
