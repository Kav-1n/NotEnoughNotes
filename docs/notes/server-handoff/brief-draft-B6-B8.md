TASK: draft TWO specs, in this order: docs/task-specs/B6.md (images), then docs/task-specs/B8.md (audio recording
and synced replay). Wave 3b. B6 builds after B1b and B3s merge; B8 builds after B1b merges (B14's services.idle too).
They run in parallel with each other and with the rest of wave 3b, so neither may need the other's code.

STATUS (overrides older wave facts anywhere): see the common brief below.

=== B6 — images ===

HEADER FACTS
- Build agent `claude-sonnet-5-5` (high); reviewer `gemini-4-carbon` (high), review file `reviews/B6-review.md`;
  worktree `..\b6-images`, new child branch `Kav1n/b6-images`; E2E port 5888.
- Depends on B1b and B3s merged (and so B1a, B2, B2w, U1). Blocks B7 (images and crops in PDF export), Q1.

SCOPE (PRD IMG-1 P0, IMG-2 P0 with its P1 z-order line; ADR-0005 §7; ARCHITECTURE §2 `features/images`)
- The image ItemKind (ARCHITECTURE §6.5 as amended: bounds, hitTest, transform, capture/prepareClone, onTap, the
  render layer and dark-paper rules), registered through `install(deps)` at composition step 4 or an installs block
  (say which and why). Images ride B3s's selection, transforms, clipboard and selection bar; name every B3s member
  you use and what B3s already does for any ItemKind.
- Insertion: file picker (U1's `pickFiles` / platform bridge), paste (B3s owns `edit.paste`; say how an image on
  the system clipboard reaches B6 without editing B3s, or propose the seam), HTML5 drag-and-drop at pointer
  coordinates, and the Insert entry point (toolbar row or More row per 02-editor and toolbar-rows.json; if no
  row-to-action mapping exists, list the owner block per the common brief).
- Import pipeline: decode with `createImageBitmap` (formats per IMG-1, GIF first frame, no SVG), re-encode with
  EXIF/location stripped and longest side at most 4096 px, then B2's content-addressed blob store (dedupe) and
  B11's blob sync. Where the re-encode runs (worker with OffscreenCanvas through compose's `createWorker`, or a
  scheduler lane; verify WebKit support and give the fallback), size and type errors (accessible, ia.md §8 keys),
  memory caps for decoded bitmaps within ADR-0002 §6 tile budgets, blob pins for B2's blob GC.
- IMG-2: move, proportional and free resize, rotate, duplicate, undoable delete (each one history entry),
  non-destructive rectangular crop that keeps the original bounds on re-crop (the persisted fields: which doc,
  which item fields, ADR-0003 rules), ink composited above images, P1 bring-forward / send-backward (decide in or
  backlog; B3s.md lists it as out of its scope).
- Read-only notebooks, thumbnails (what B4's thumbnail service draws for an image) and the B7 export seam (crop
  and transform in vector PDF).

READ (in addition to the common brief)
- PRD §5.7, §7.1-§7.4; ADR-0005 §1 and §7, ADR-0003 §1, §2, §6, §7, ADR-0002 §5 and §6; ARCHITECTURE §6.5-§6.7.
- B1b.md (ItemKind, ItemEnv, render layers, tiles), B3s.md (selection, transforms, clipboard, context menu), B2.md
  and B2's code (blob store, item accessors, history), B4.md (thumbnail service), B11.md (blob sync), U1.md
  (`pickFiles`), B5.md (another ItemKind, for consistency).
- Design: 04-selection-objects, 02-editor, components, ia.md §8; mockups/editor.html.

=== B8 — audio recording and synced replay ===

HEADER FACTS
- Build agent `gemini-4-carbon` (high); reviewer `claude-sonnet-5-5` (high), review file `reviews/B8-review.md`;
  worktree `..\b8-audio`, new child branch `Kav1n/b8-audio`; E2E port 5890.
- Depends on B1b and B14 merged (services.idle; and so B1a, B2, B2w, U1). Blocks B13 (any audio Settings section),
  B10 (only if AUD-3 transcripts are in scope), B11v (backups include audio), Q1.

SCOPE (PRD AUD-1 P0, AUD-2 P0, AUD-3 P2; ADR-0005 §8; ARCHITECTURE §2 `features/audio` with `AudioService` and
`RecordingClock`, the EngineDeps `recordingClock`, and the recording flow in §7)
- Note: B1b.md now says `recordingClock` comes from B8 (it said B6 by mistake; fixed 2026-12-07).
- AUD-1: MediaRecorder with `timeslice = 1000 ms`; every chunk durable locally before the next (which B2 store or
  blob path; ADR-0003 durability rules); crash recovery to within 1 s; record, pause, resume, stop, rename, delete,
  several recordings per notebook; Screen Wake Lock while recording; background suspension saves cleanly and
  notifies on return; the idle blocker on services.idle while recording. Container and codec per browser (WebKit
  vs Chromium MediaRecorder MIME support; verify against ADR-0005 §8 and official docs, mark unverified items).
- AUD-2: strokes written while recording carry `recordingId`, `tStart` and per-point `dt` (check what codec v1 and
  B1a/B2 already store; say whether anything changes); playback highlights ink progressively, scrubber, +-15 s
  skip, the six speeds; tapping a recorded stroke seeks to `max(0, tStart - 2000 ms)` (tap routing per B3s/B5 T9
  sources; how it coexists with tools); precise erase keeps timestamps (B1a).
- AUD-3 (P2): decide in or backlog with a reason; if in, the model download rules match SRCH-2's (own origin,
  opt-in, runtime cache, never precached) and the SET-2 Settings entry goes through B13.
- UI per 06-audio (recording puck or bar, playback controls, the recordings list), the record entry point (toolbar
  `record` row per toolbar-rows.json; list the owner block if no mapping exists), the puck accessory B3 mentions,
  VoiceOver and keyboard control of playback, reduced motion for the progressive highlight.
- Sync and storage: recordings as blobs (B2 blob store, B11 blob sync), size caps, blob pins, what happens when a
  recording's blob has not arrived on another device yet.

READ (in addition to the common brief)
- PRD §5.9, §7.1-§7.4; ADR-0005 §1 and §8, ADR-0003 §1-§3, §5-§7, ADR-0002 §4; ARCHITECTURE §2, §6 (the
  RecordingClock interface and EngineDeps), §7 (recording flow), §9.
- B1a.md and B1a's codec code (stroke timing fields), B1b.md (EngineDeps, ToolContext, tap routing), B2.md and B2's
  code (blob store, durability, history), B14.md (services.idle), B11.md (blob sync), B3.md (puck accessory),
  B12.md (palm and taps), U1.md.
- Design: 06-audio (all), 02-editor, components, ia.md §8; mockups/editor.html.

Write only docs/task-specs/B6.md and docs/task-specs/B8.md. One report with worker_done covering both, as the common
brief says (under 80 lines in total).

==== COMMON BRIEF ====
