# Rulings B8 — hand-off note

Task `task_4f2fb45570dc` (2026-12-07): apply the coordinator's shared (`S1`–`S5`) and B8 (`A1`–`A15`) rulings to
`docs/task-specs/B8.md` and write `docs/task-specs/reviews/B8-review.md`. Docs only; no code, no commits (shared
worktree).

## Outcome

- **B8.md:** rulings `S1`..`S5` and `A1`..`A15` applied (`298` lines, all lines `<= 120` chars/bytes, blank line
  before every heading, zero line-number citations), all `(coordinator: confirm)` and `(proposal)` marks removed, and
  `## Coordinator rulings (2026-12-07)` added at the end:
  - **A1 (Scope & dependencies):** Confirmed `AUD-3` is P2 backlog (B8 neither blocks nor waits on B10) and B8 depends
    on every wave-3a task merged (`B3`, `B3s`, `B12`, `B11w`, `B4`, `B5`) plus `B14`, on top of `B1a`, `B2`, `U1`,
    `B2w` and `B1b`.
  - **A2 (ADR-0005 §8 & ARCH §7.10 alignment):** Updated codec negotiation order to `'audio/webm;codecs=opus'` at
    `48 kbps` mono -> `'audio/mp4;codecs=mp4a.40.2'` at `64 kbps` -> `'audio/mp4'` at `64 kbps`. Replaced `5 s` with
    `1 s` (`MediaRecorder.start(1000)`) throughout so a hard kill loses at most `~1 s`. Pause and Resume stay inside
    the segment (`MediaRecorder.pause()` / `resume()`), sealing only on Stop, `hidden`, an ended track, or boot
    recovery. Set peaks to `1 byte / 100 ms`. Specified one `<audio>` element per segment with at most two alive
    (revoking dropped object URLs) and using each segment's stored `durationMs` (never `audio.duration`).
  - **A3 & A4 (Interfaces & multi-notebook behaviour):** Adopted `RecordingClock { current(); subscribe(cb) }`
    (`offsetMs` from `'start'`, excluding pauses) and ARCH §6.8 `AudioService` method names (`clock`, `state()`,
    `subscribe`, `record`, `pause`, `resume`, `stop`, `play`, `seek`, `setRate`) plus `clockFor(notebookId)`. Recording
    continues across notebooks with `RecordingPill` in every editor and `b8.recordingPillGlobal` (`src/app/audio/**`,
    registered in `compose.ts` on `app.overlay` and lazy-loading the UI chunk only while recording) when no editor is
    mounted.
  - **A5 (`EditorScreen.tsx` & engine seams):** B8 replaces only the marked `// B8` line in `EditorScreen.tsx`
    `EngineDeps` with `recordingClock: services.audio.clockFor(notebookId)`, fills `editor.puckAccessory` with
    `b8.puckBadge` (`FocusRecordingBadge`, no overlay fallback), and uses ref-counted `PagesApi.excludeFromTiles` (the
    `src/engine` exception is dropped).
  - **S2, A6 & A7 (Tap seek & event-driven replay):** Removed `"wraps selectAt"`, the viewport tap listener, the
    per-frame `sliceStroke` prefix and the leading dot. While the player is open, B8 registers
    `ctx.selection.registerTapHandler` (`S2`), seeking to `max(0, offsetMs - 2000)` in the stroke's recording, flashing
    the stroke and returning `true` (all other taps return `false`). Replay renders `0.25` future, `1.0` active over a
    `--accent-wash` under-halo, and `1.0` completed, redrawing the overlay only on a seek or state transition.
  - **S5, A8, A9 & A10 (Sizes, Stop toast, More row & Rename/Delete):** `RecordingPill` `52 pt` (`48 pt` compact),
    `FocusRecordingBadge` `44 pt` (expanding Pause and Stop on tap), Stop icon `square`, `AudioPlayerBar`
    `min-height: 56px` & `min(620px, 100vw - 40px)` wrapping to two rows at compact, and speeds `0.5×`..`2×`. Stop
    shows `audio.savedToast` (`>= 8 s`) with a **Play** action and does not auto-open the player; the player opens from
    that toast and from the `"Recordings"` More row (`audio.openPlayer` in B8's `toolbarItems.ts` block). Added the
    `NotebookRecordingsApi.rename` exception in a marked `// B8` block of `src/model/notebook.ts` and danger `Dialog`
    confirmation on Delete (both using `AUDIO_ORIGIN`, `D6`).
  - **S4, A11, A12 & A13 (S13 banner, boot-time S14 recovery & owner blocks):** `b8.resumeBanner` fills `editor.banner`
    using U1's `SafetyBanner` `notice` variant (`S4`) and `ia.md` §8 keys verbatim (`A11`). S14 recovery runs once per
    boot in `AudioService` on `compaction` after `scheduler.quiet()`, skips recordings whose Web Lock
    `nen-audio-rec:<recordingId>` is held, creates a `recoveredFrom` notebook when the owning notebook is gone, deletes
    `recChunks` rows only after `docStore.flush()`, and shows no S13 banner (`A12`). Updated all owner blocks (`A13`).
- **B8-review.md:** Created `docs/task-specs/reviews/B8-review.md` (`claude-sonnet-5-5` (high) reviewing
  `gemini-4-carbon` (high) in `..\b8-audio`, branch `Kav1n/b8-audio`, E2E port `5890`) covering all 10 required probe
  areas.

## Unresolved rulings or conflicts

- None. Every ruling (`S1`..`S5`, `A1`..`A15`) was applied as written (the pre-existing doc discrepancies noted in the
  rulings - `06-audio.md`'s `0.28` future opacity vs ADR-0005 §8's `0.25`, `06-audio.md`'s standalone Recordings pill,
  and `components.md`'s S13 copy drift vs `ia.md` §8 - are already routed to V1 by rulings `A7`, `A9` and `A11`).
