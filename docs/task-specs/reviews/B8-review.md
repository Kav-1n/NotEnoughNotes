# B8-review — Independent review of task B8

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-carbon (high)**; you are
**claude-sonnet-5-5 (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who will
record a 50-minute university lecture while handwriting equations with Apple Pencil, switch to the Library mid-lecture,
reopen the notebook and tap an equation to hear what the professor said `2 s` before that stroke was written, and as
the engineer who will maintain it. B8 owns audio recording and ink-timed replay (`AUD-1` P0, `AUD-2` P0) across
`src/features/audio/**`, `src/app/editor/audio/**`, `src/app/audio/**` and `src/test/audio.ts`.

## Where you are

- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b8-audio` (branch
  `Kav1n/b8-audio`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows PowerShell
  5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If a port is taken, set your own (`$env:E2E_PORT = 5890`).

## Hard rules

- **Read-only** except one file: `docs/notes/B8-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): B8 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b8r\`). **Exception for probes:** to run your own tests against
  the real modules, you may create temporary test files inside the worktree (name them
  `src/features/audio/__probe__*.test.ts`), run them with `npx vitest run <file>`, and delete them immediately.
  Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B8.md` (the contract, including "Coordinator rulings (2026-12-07)" `S1`–`S5` and
   `A1`–`A15`) and the author's note `docs/notes/B8.md`.
3. The sections the spec names: ADR-0002 §1–§2, §6, §11; ADR-0003 §2–§6; ADR-0004 §6.2; ADR-0005 §1, §8; ADR-0006 §5,
   §6, §8, §9; ADR-0007 §4; ARCHITECTURE §2, §4, §5, §6.1–§6.5, §6.8, §7.6, §7.10, §8, §9 (`D1`, `D4`, `D5`, `D6`,
   `D7`, `E4`), §11–§12; PRD §5.9 `AUD-1`–`AUD-3`; `B1a.md`, `B2.md`, `B2w.md`, `B1b.md`, `B3.md`, `B3s.md`, `B9.md`,
   `B11w.md`, `B14.md`, `U1.md`; `docs/design/screens/06-audio.md` §1–§4, `02-editor.md` §3.3, `components.md` §5.2 &
   D2.4, `ia.md` §4.2 `S2`/`S13`/`S14`, §7, §8. Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file, tests included.

## Do

1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `S1`–`S5` and
   `A1`–`A15`, every shared-file block (`compose.ts`, `AppServices`/`TestServices`, `keys.ts`, `installs.ts`,
   `toolbarItems.ts`, `EditorScreen.tsx` `// B8`, `notebook.ts` `// B8`, `en.ts`), and every listed test in `B8.md`:
   done, partly done or missing, with file:line evidence.
3. **Defects, highest value first:** violating `D5` (appending a segment before `notebook.registerAsset`) or `D6`
   (using `LOCAL_ORIGIN` instead of `AUDIO_ORIGIN` so canvas Undo touches recordings, segments, Delete or rename);
   deleting `recChunks` rows before `docStore.flush()` resolves or sealing another tab's live chunks without checking
   the Web Lock (`A12`); sealing a segment on Pause instead of keeping Pause/Resume in-segment (`A2`); per-frame
   overlay redraws or `sliceStroke` during replay (`A7`); stamping strokes in a different notebook than the recording's
   owner (`A4`); ADR-0002 §2 boundary violations or eager loading of recorder/player/UI at boot (`A13`).
4. **Focus for B8.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Recorder (`A2`, `A3`):**
     - format negotiation in strict ADR-0005 §8 order (`audio/webm;codecs=opus` at `48 kbps` mono ->
       `audio/mp4;codecs=mp4a.40.2` at `64 kbps` -> `audio/mp4` at `64 kbps`, verified by stubbing `isTypeSupported`);
     - `1 s` chunks (`MediaRecorder.start(1000)`); prove that a hard kill mid-recording loses at most `~1 s` (measured);
     - Pause and Resume stay inside one segment (`MediaRecorder.pause()` / `resume()`);
     - segments seal **only** on Stop, `hidden`, an ended track or boot recovery;
     - strokes drawn while paused are unstamped (`clock.current() === null`);
     - `offsetMs` starts at the recorder's `start` event, is monotonic and excludes paused intervals;
     - peaks are sampled at `1 byte / 100 ms`.
   - **Notebooks (`A4`):**
     - `services.audio.clockFor(notebookId)` stamps strokes **only** in the owning notebook;
     - recording continues across notebooks, with the editor `RecordingPill` shown in every open editor;
     - the global pill (`b8.recordingPillGlobal` in `app.overlay`) shows in the Library and Settings and disappears
       inside an editor;
     - its UI chunk loads only while a recording is active (and `createAudioService` stays light at boot, `A13`).
   - **`D5` and `D6` (`A2`, `A10`):** `notebook.registerAsset` runs before `notebook.recordings.appendSegment`; canvas
     Undo (`history.undo()`) never touches recordings, assets, Delete (`trash`) or `rename` (all use `AUDIO_ORIGIN`).
   - **Recovery (`A12`):**
     - a second tab's boot recovery never seals live chunks while the recording tab holds Web Lock
       `nen-audio-rec:<recordingId>`;
     - recovery into an existing notebook (including a trashed one);
     - recovery when the recording's `nb:` entry is missing (creates entry titled `library.recoveredRecordingTitle`);
     - recovery when the owning notebook is gone (creates a new notebook with `recoveredFrom` set to the old id, shown
       with B9's Recovered badge/banner/Keep);
     - `recChunks` rows are kept when the seal or `docStore.flush()` fails;
     - no S13 resume banner is shown after boot recovery.
   - **Background (`S4`, `A11`, `A14`):**
     - the wake lock (`acquireWakeLock('recording')`) is held while recording and released on Pause/Stop/interrupt;
     - `services.idle` is busy while recording or playing;
     - `hidden` seals the segment through `bridge.runInBackground` and shows `audio.backgroundSavedToast`;
     - the S13 banner is U1's `SafetyBanner` `notice` variant in `editor.banner` (`b8.resumeBanner`), with `ia.md` §8
       copy verbatim (`audio.resumeBannerTitle`, `audio.resumeBannerBody`, `audio.resumeBannerCta`, `common.dismiss`);
     - Resume continues the same recording with the next segment (`segmentIndex + 1`).
   - **Player (`A2`, `A8`):**
     - seamless multi-segment playback across segment boundaries (measure the transition gap);
     - one `<audio>` per segment, at most two alive at once, revoking dropped object URLs;
     - six speeds (`0.5×`, `0.75×`, `1×`, `1.25×`, `1.5×`, `2×`) with `preservesPitch = true`; `±15 s` skips;
     - the scrubber's keyboard (`±5 s`, `±15 s`, Home/End) and single-tap seek (WCAG 2.5.7);
     - WebM and MP4 duration and seeking, using each segment's stored `durationMs` (never `audio.duration`).
   - **Replay (`A5`, `A7`):**
     - `0.25` future strokes, `1.0` active stroke over a `--accent-wash` under-halo, `1.0` completed strokes (no
       `sliceStroke` prefix and no leading dot);
     - static tiles restore when the player closes (`PagesApi.excludeFromTiles` ref-count is shared cleanly with B3s
       selection);
     - no per-frame overlay redraw (redraws only on seek or when a stroke changes state);
     - measure replay redraw frame time p95 with 1,000 recorded strokes on a page.
   - **Tap seek (`S2`, `A6`):** via `ctx.selection.registerTapHandler`, a finger tap on a recorded stroke seeks to
     `max(0, offsetMs - 2000)`, switching recordings if needed, flashes the stroke and returns `true`; an unrecorded
     stroke returns `false` and selects normally; with the player closed, selection is normal (no `selectAt` wrapper or
     viewport tap listener).
   - **Stop and the selector (`A9`, `A10`):**
     - Stop shows `audio.savedToast` with a **Play** action (`>= 8 s`) and does **not** auto-open the player;
     - the **"Recordings"** More row (`audio.openPlayer`) is enabled only when the notebook has a live recording;
     - rename works via `NotebookRecordingsApi.rename` (`src/model/notebook.ts` `// B8`); Delete asks for a danger
       `Dialog` confirmation before trashing with `AUDIO_ORIGIN`.
   - **Accessibility and scope (`S5`, `A8`, `A13`, `A14`):**
     - mic denied gives `audio.micPermissionDenied` toast and writes nothing;
     - A8's sizes (`RecordingPill` `52 pt` / `48 pt` compact, `FocusRecordingBadge` `44 pt`, `AudioPlayerBar`
       `min-height: 56px` & `min(620px, 100vw - 40px)`); the `square` Stop icon;
     - reduced motion honoured;
     - zero `"sync"` wording anywhere in audio UI or strings;
     - axe clean in light and dark themes at `320`, `507`, `1024` and `1366 pt`;
     - the VoiceOver timer stays silent every second, with polite announcements on Start/Pause/Resume/Stop;
     - nothing edited outside the allowed paths, the marked blocks, the `// B8` `EditorScreen.tsx` line and the
       `src/model/notebook.ts` `// B8` rename exception; no package added.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B8-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad cross-device WebM/MP4 playback and hardware
  microphone session interruptions on iPadOS always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
