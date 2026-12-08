# Server hand-off (2026-12-07)

The laptop coordinator wrote this note when the owner moved NotEnoughNotes from the Windows laptop to the Google
Cloud server (`google-cloud-orca-server`, Linux, 8 cores, 32 GB). The new coordinator resumes from git alone. Read
`AGENTS.md`, then this note, then `docs/STATUS.md`, `docs/TASKS.md` and the newest entry in `docs/CHECKPOINTS.md`
(CP-4f).

Every branch below is on `origin` (`https://github.com/Kav-1n/NotEnoughNotes`, private). No workspace on the laptop
has uncommitted work. The laptop copies stay until the owner confirms the server copy works.

## 1. Phase

- **Phase 4: Build.** Phases 1 to 3 are done and accepted: research R1 to R6, ADRs 0001 to 0007, the PRD,
  `docs/ARCHITECTURE.md`, and design D1, D2 and D2f.
- **Merged** into `Kav1n/feat-notenoughnotes-ipad-app`:
  - B0, the scaffold and quality gate.
  - B0t, the token generator.
  - U1, the UI kit and app shell, with follow-ups P1 to P3 and P5.
  - D2f, the design fixes.
- **Wave 1:** B1a passed its second re-check and is ready to merge. B2's fix loop is done; its focused re-check is
  next. Two tasks started early on unreviewed bases: B2w (built; its full CI and review are next) and B1b (about half
  built).
- **Specs:**
  - Final for wave 2 (B9, B11, B14) and wave 3a (B3, B3s, B4, B5, B11w, B12).
  - Ruled for wave 3b B1p, B3x, B6 and B8.
  - Not drafted yet: B7, B10, B13, B9b and B11v.
- **Target:** a feature-complete, tested PWA by about 2026-12-09 evening (± 1 day). This was promised to the owner.
  The move costs time, so re-estimate once the server runs CI.

## 2. Branches

| Branch | State | Next step |
|---|---|---|
| `Kav1n/feat-notenoughnotes-ipad-app` | integration branch; all merges land here | resume here |
| `Kav1n/b0-scaffold`, `Kav1n/b0t-tokens`, `Kav1n/d2f-design-fixes` | merged | none |
| `Kav1n/u1-ui-shell` | merged (last: P5 `f42bbf7`, merge `68e9890`) | none |
| `Kav1n/b1a-ink-math` | second re-check PASS at `76c30da`; ready to merge | merge, full CI (see B1a in section 3) |
| `Kav1n/b2-model-storage` | fixes done, full CI 9/9 on `b52c695`; focused re-check next | see B2 |
| `Kav1n/b2w-storage-wiring` | built at `7a9d304`; full CI and review next | see B2w |
| `Kav1n/b1b-engine` | mid-work, stopped cleanly at `0d5a529` | see B1b |
| `master` | the scaffold's initial branch; unused | none |
| `wip/*` (5 branches) | the owner's restart snapshots from 2026-12-07 | never merge; the owner decides on deletion |

The final head of every branch is in section 9.

## 3. Tasks

Builder and reviewer always come from different model families. Ports are each task's fixed `E2E_PORT`.

### Wave 1 and early starts

- **B1a, ink math** (`src/ink/**`). Built by claude-opus-5-5 and reviewed by gemini-4-carbon. **Ready to merge.**
  - The first re-check said FIX NEEDED. The coordinator's rulings R1 to R3 are in
    `docs/task-specs/reviews/B1a-fix.md`, section "Re-check rulings (2026-12-07, second round)". They were fixed at
    `28cd986`, and the full CI passed 9/9 on `131ed2a` (`131ed2a..28cd986` changes docs only).
  - The second re-check (brief: `docs/notes/server-handoff/brief-B1a-recheck2.md`) said **PASS** at `76c30da`, in
    "Second re-check (2026-12-07)" of `docs/notes/B1a-review.md`: 9 of 9 items met, 0 blockers, 0 major, 1 minor
    (R2-1) and 1 nit (R2-2). Both are now B1p's ruling 8 (section 5, item 1).
  - **Next:**
    1. Merge `--no-ff` into the feature branch and run the full CI on the merge. The CI cannot be skipped: the
       merge adds U1 P5's `src/ui` changes to B1a's tested base. It is also the first CI baseline on the server.
    2. Add CP-5 and push.
    3. Start B1p.
    4. Tell B1b to merge the feature branch.
- **B2, model, storage and history** (`src/model`, `src/storage`, `src/lib`). Built by gemini-4-carbon and
  reviewed by claude-opus-5-5. **Fix loop done.**
  - The review said FIX NEEDED: 0 blockers, 3 major, 5 minor and 5 nits, with no data loss in the torture probes.
    It is in `docs/notes/B2-review.md`, and the rulings are in `docs/task-specs/reviews/B2-fix.md`.
  - The fixes are commits `8ca3345..b52c695`. The full CI passed 9/9 on `b52c695` in 1377 s (unit tests: 184 node
    and 52 jsdom; E2E: 96 passed, 4 designed skips). One Playwright worker hung in teardown after the last test for
    about 14 minutes; the coordinator stopped it, and the runner then reported that test as its designed skip. The
    fix-loop record is in `docs/notes/B2.md`.
  - **Next:**
    1. A focused re-check by a Claude reviewer: every ruling in `B2-fix.md`, plus probes P1 to P5. It also corrects
       the reviewer line in `reviews/B2-review.md`.
    2. Merge, run the full CI on the merge (B2's base `7548530` predates U1 P5), then push.
    3. Tell B2w and B1b that the reviewed versions are merged.
- **U1, UI kit and shell.** Merged.
  - P4 (a duplicate region and menu name) moves to V1.
  - The re-check's 2 minor findings and 4 nits are in `docs/KNOWN_ISSUES.md`.
- **B2w, storage boot and wiring** (`src/app/services`, `.nen` writer, device settings). Built by gemini-4-carbon
  and to be reviewed by claude-sonnet-5-5, port 5873. **Built; full CI not run.**
  - It started early on B2 `a9433bf` and U1 `bd7c9a3`. It renamed its `DeviceIdentity` to B2's `DeviceInfo`.
  - Commits `5ecae85`, `48f0500`, `021a7e8` and `cbb281f` contain the implementation, the unit tests and the E2E
    boot suite. `7a9d304` adds the wind-down note.
  - Green at `cbb281f`: typecheck, ESLint, Vitest with coverage (244 tests in 39 files), `check:dist`,
    `check:bundle` (153.6 KB gzip initial JS) and `e2e/b2w-boot.spec.ts` on 3 projects (21 of 21; its 24
    status-state screenshots were checked visually).
  - The full `npm run ci` has not run. The wind-down state is in `docs/notes/B2w.md`.
  - **Next:**
    1. Merge the reviewed B2 and the feature branch, then run the full CI.
    2. Review against `reviews/B2w-review.md`, run the fix loop, then merge.
    3. Once B2w is green, start B9, B11 and B14 early on top of it.
- **B1b, engine core** (`src/engine/**`, `src/app/editor`). Built by claude-opus-5-5 and to be reviewed by
  gemini-4-carbon, port 5876. **Mid-work.**
  - It started early on unreviewed B1a, B2 and U1. It stopped cleanly at `0d5a529`; typecheck passes on all 4
    projects, and its final CI has never run.
  - Done and tested: the engine building blocks, from types, registries and camera through tiles, wet ink, router,
    history, ballpoint, overlay, diagnostics and traces.
  - Not started: `createEngine` (the engine core), the harness, `src/app/editor` and all B2w-dependent work, the
    E2E specs and the README.
  - The seven 2026-12-07 seams are in `docs/notes/server-handoff/b1b-seams-2026-12-07.md`. Seam 1 is done; seams
    4, 6 and 7 are typed; seams 2, 3 and 5 are not started.
  - **Next:**
    1. Resume from "Wind-down state (2026-12-07)" in `docs/notes/B1b.md`.
    2. Merge the reviewed B1a, B2 and B2w as they land.
    3. Run the final CI, then review against `reviews/B1b-review.md`, run the fix loop, then merge.

### Not started (spec final or ruled)

| Task | Wave | Builder / reviewer | Port | Starts after |
|---|---|---|---|---|
| B9 library | 2 | gemini-4-neon / claude-sonnet-5-5 | 5877 | B2w green (early start allowed) |
| B11 sync core | 2 | claude-opus-5-5 / gemini-4-carbon | 5874 | B2w green |
| B14 PWA shell | 2 | gemini-4-hydrogen / claude-sonnet-5-5 | 5875 | B2w green |
| B3 tools, toolbar | 3a | gemini-4-neon / claude-opus-5-5 | 5881 | B1b |
| B3s selection | 3a | claude-sonnet-5-5 / gemini-4-carbon | 5882 | B1b |
| B12 gestures, keys | 3a | claude-opus-5-5 / gemini-4-carbon | 5883 | B1b + B9 |
| B4 pages, templates | 3a | gemini-4-neon / claude-opus-5-5 | 5884 | B1b + B9 |
| B5 text boxes | 3a | claude-sonnet-5-5 / gemini-4-carbon | 5885 | B1b + B14 |
| B11w sync wiring, UI | 3a | claude-opus-5-5 / gemini-4-carbon | 5878 | B11 + B9 + B14 + B1b |
| B1p pencil pen | 3b | claude-opus-5-5 / gemini-4-carbon | 5886 | B1a merged |
| B3x tape, zoom box | 3b | gemini-4-neon / claude-opus-5-5 | 5887 | B3 + B3s + B12 + B1p |
| B6 images | 3b | claude-sonnet-5-5 / gemini-4-carbon | 5888 | all of wave 3a |
| B8 audio | 3b | gemini-4-carbon / claude-sonnet-5-5 | 5890 | wave 3a + B14 |

The spec header and "Coordinator rulings" section of each task are binding. `docs/notes/rulings-<ID>.md` explains
them.

### Not drafted

| Task | Builder / reviewer | Port | Starts after |
|---|---|---|---|
| B7 PDF import, annotation, export | claude-opus-5-5 / gemini-4-carbon | 5889 | B4 + B5 + B9 |
| B10 search, handwriting recognition | claude-opus-5-5 / gemini-4-carbon | 5891 | B3s + B5 + B9 |
| B13 Settings, onboarding, Welcome | gemini-4-neon / claude-sonnet-5-5 | 5892 | B3 + B5 + B9 + B11w + B12 |
| B9b Smart Views (P1) | gemini-4-hydrogen / claude-sonnet-5-5 | 5893 | B9 |
| B11v versions, backups (SYNC-4/5/6) | claude-opus-5-5 / gemini-4-carbon | 5894 | B11w |

- **Drafting:** use `docs/notes/server-handoff/brief-w3b-drafter-common.txt` as the common brief. Its REPO section
  is stale: U1 P5 is merged, the B1p, B3x, B6 and B8 specs are final, and the B2 rulings are in
  `reviews/B2-fix.md`. `brief-draft-B6-B8.md` shows the per-task brief style. Planned batches: B13 alone, B9b with
  B11v, B7, and B10.
- **Later:** B3e (stickers, INK-10, P2, design in `B3x.md` item 17) after wave 3b. Then wave 4 (Q1, Q2, Q3, S1,
  V1), then H1. B15 runs only with the owner's OK.

## 4. Open review findings

- **B1a:** the second re-check passed. Two small issues remain, and both are ruled into B1p (section 5, item 1):
  - **R2-1 (minor):** a finite but extreme matrix such as `[1e300, 0, 1e300, 1e-300, 0, 0]` can bake a NaN position.
    Scaled f32 widths can overflow or underflow (`[1e40, 0, 0, 1e40, 0, 0]`), and `isSimilarity` can overflow.
  - **R2-2 (nit):** the `shapeSamples` duration can reach Infinity on a synthetic stroke.
- **B2:** 3 major, 5 minor and 5 nits, ruled in `reviews/B2-fix.md` and fixed at `b52c695` (full CI 9/9). Not
  re-checked yet.
- **B2w and B1b:** not reviewed yet.
- **U1:**
  - P4 moves to V1.
  - The re-check's 2 minor findings and 4 nits are in `docs/KNOWN_ISSUES.md`.
- **Design:** the D3 re-check scored 8.2/10. D2f round 2 fixed it and is merged. Proposal 8 moves to H1.
- **V1 backlog:** the V1 row of `docs/TASKS.md`, plus every item marked V1 in the specs and notes.

## 5. Coordinator rulings still pending

1. **Decided at wind-down: B1a's leftovers go to B1p.** R2-1 (the `isSimilarity` and `bakeTransform` non-finite
   guards) and R2-2 (the `shapeSamples` duration) are ruling 8 in `docs/task-specs/B1p.md`. The reviewer suggested
   B3, but B3 does not own `src/ink/**`. B1p does, and it starts right after B1a merges.
2. **AM3b, the wave-3b amendment pass.** It runs before wave-3b builds, in the style of
   `docs/notes/server-handoff/brief-AM3a-amendment-pass.md`. Sources: `rulings-B1p-B3x.md`, `rulings-B6-B8.md`,
   `rulings-B6-I3-revised.md` and `b1b-seams-2026-12-07.md` in that folder, plus the rulings sections of B1p, B3x,
   B6 and B8 and `docs/notes/rulings-{B1p,B3x,B6,B8}.md`. Write the output note to `docs/notes/amend-w3b.md`.
   - **B1b.md and `reviews/B1b-review.md`:** the seven seams, as dated amendments.
   - **B3.md:**
     - Stickers move to B3e.
     - Pen settings accept pencil and tape.
     - When `shapeSamples` returns null, keep the raw stroke.
     - `puckAccessory` is B1b's slot.
   - **B3s.md:**
     - B3x's exceptions 4 and 5, and the Handwriting filter that excludes tool 6.
     - The full C1 clipboard rules: listeners, the `<span data-nen-clip>` marker, paste order 1 to 5, behaviour in
       a B5 text box, the menu Paste item and when `edit.paste` is enabled.
     - `registerPasteSource` and `registerTapHandler`.
     - Bring forward and Send backward (images only) in the selection bar's More menu.
     - Null `shapeSamples`.
   - **B12.md:**
     - ⌘C, ⌘X and ⌘V must not call `preventDefault`.
     - SelectionApi gains the two new members.
   - **B2.md:** B8's `rename` exception, in a `// B8` block in `src/model/notebook.ts`.
   - **ADR-0006 §5:**
     - The clipboard chords.
     - B3x: `tool.select:pencil`, `tool.select:tape`, `tape.toggleAt`, `tape.revealAll`, `tape.hideAll`,
       `zoomBox.toggle`, `zoomBox.newLine`, `zoomBox.back` and `zoomBox.advance`.
     - B6: `image.insert`, `image.crop`, `image.resetCrop`, `image.bringForward` and `image.sendBackward`.
     - B8: `audio.recordToggle`, `audio.pauseResume`, `audio.stop`, `audio.playPause`, `audio.skipBack`,
       `audio.skipForward` and `audio.openPlayer`.
   - **ARCHITECTURE §6.8:** AudioService and `clockFor`.
   - **PRD owners:**
     - INK-7 and INK-8 move to B3x, INK-10 to B3e, and AUD-3 to P2.
     - Check that SYNC-4 and SYNC-5 name B11v, not B11 (`docs/notes/rulings-B2w-B11.md`).
   - **KNOWN_ISSUES:**
     - Tape uses last-writer-wins.
     - Clipboard edge cases.
     - HEIC on iPad.
     - With finger drawing on, a tap seeks.
     - WebM recordings may not play on other devices.
     - The B3x concurrency limit.
   - **V1 backlog:**
     - The ballpoint and pencil icon pair.
     - `toolbar-rows.json` lacks tape, zoom and Recordings rows.
     - The B3x design gaps.
     - S13 copy drift (`ia.md` wins).
     - Screen 06 opacity: 0.28 against 0.25.
     - U1's duplicate region and menu name, and the Pencil segment.
     - The 11-settings hold range, the 05 drawer width and removing the Rotate rows.
   - **B11w.md:** use U1's SafetyBanner `notice` variant (merged in `68e9890`).
   - **Rules:** lines of at most 120 characters, a blank line before every heading, cite sections (never line
     numbers), a dated amendment-log entry for each ADR touched, and surgical edits.
3. **PDF text seam (B7 → B10).** Give both drafters this baseline: B7 alone writes and B10 alone reads the IDB
   `derived` key `['pdfText', blobHash, String(pageIndex)]` (ADR-0005 §2). B7's draft proposes the value type and a
   "ready" signal, and B10's draft states what it needs. Rule after both drafts. No existing topic fits.
4. **B9b `lib` amendment.** Saved filters need an ADR-0003 `lib` amendment. The drafter writes its text in the
   report; the coordinator rules and amends ADR-0003.
5. **Owner blocks.** After B1b and B2w merge, and before any wave-3b build starts, make one coordinator commit with
   empty marked blocks for B1p, B3x, B6, B7, B8, B9b, B10, B11v and B13 in these files: `installs.ts`,
   EngineStrings, `en.ts`, `toolbarItems.ts`, AppServices/TestServices, `keys.ts` and `compose.ts`.
6. **After B1a merges:**
   - If the `Unsubscribe` type is still duplicated, move it into `lib/pure/geometry.ts`.
   - Record for Q1 that the bench runs with `--project "node*"`.
7. **Decided at wind-down:** keep the worst-case P5/X4 contrast table as applied (`docs/notes/rulings-B1p.md`). It
   is stricter, so no change is needed.

## 6. Waiting on the owner

- **Nothing is blocking right now.**
- **New with the move.** Confirm these with the owner before the first CI run on the server:
  - Does the "at most 2 full CI/E2E runs at once" rule still apply?
  - The Linux replacements for `scripts/env.ps1` and `scripts/ci-slot.ps1`.
  - The rewrite of the "Environment" section in `AGENTS.md`.
  - How the server pushes to `origin`.
- **Later, ask only when the work reaches each one:**
  - **SP1, at B11w Deliverable 9:** the owner creates a Google Cloud project, an External consent screen in Testing
    (scopes `drive.file`, `openid`, `email`) and a Web client with no secret. They put `VITE_GOOGLE_CLIENT_ID` in
    an uncommitted `.env.local`.
  - **Q1 and H1:** real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas).
  - **H1:** approval and a host for deployment.
  - **B15:** a GitHub repo for macOS CI.

## 7. What was laptop-specific

- **Node:**
  - `AGENTS.md` "Environment" describes Windows 11 and PowerShell 5.1.
  - Every session ran `. .\scripts\env.ps1` to put the user-local Node 26 on PATH.
- **CI queue:**
  - `scripts/ci-slot.ps1` holds two Windows file-handle slot locks under `%LOCALAPPDATA%` and sets
    `E2E_WORKERS=2`.
  - Every spec, `_build-common.md` and every brief tells builders to run the full `npm run ci` only through it,
    with the task's `-Port`.
  - On Linux, port it (for example, a `flock` script with the same `-Port`, `-Command` and `-Status` behaviour) or
    run it with `pwsh`.
- **Push:** Git Credential Manager hung on a hidden prompt, so the coordinator pushed with
  `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push --no-verify origin <branch>`.
  Workers never pushed.
- **WebKit:** the laptop's Playwright WebKit is the WinCairo build. B2 keeps a `Uint8Array` blob fallback for it.
  Linux WebKit may differ, so treat the first server E2E run as a new baseline.
- **Orca:**
  - Run `run_78f7d7ddb508` and every dispatch and session ID in `docs/TASKS.md` and `docs/STATUS.md` are local to
    the laptop's Orca.
  - The briefs' paths (`C:\Users\kav1n\orca\workspaces\NotEnoughNotes\<name>`, coordinator worktree `chinook`) are
    the laptop's.

## 8. Coordinator working files (`docs/notes/server-handoff/`)

| File | Use |
|---|---|
| `b1b-seams-2026-12-07.md` | the seven B1b seams (source of truth until AM3b writes them into B1b.md) |
| `rulings-B1p-B3x.md`, `rulings-B6-B8.md`, `rulings-B6-I3-revised.md` | rulings as issued; AM3b sources |
| `brief-AM3a-amendment-pass.md` | template for the AM3b brief |
| `brief-w3b-drafter-common.txt`, `brief-draft-B6-B8.md` | wave-3b drafter briefs (common part, task example) |
| `brief-build-B1b.md` | a build brief (early start, queue rule, port) |
| `brief-review-B2.md`, `brief-fix-B2.md`, `brief-recheck-template.md` | review, fix-loop and re-check briefs |
| `brief-B1a-recheck2.md` | the B1a second re-check brief (it passed) |
| `brief-U1-P5-notice.md` | the SafetyBanner `notice` brief (merged; B8 and B11w use it) |

### How the loop ran

- **Specs:**
  1. A drafter writes the spec.
  2. The coordinator writes rulings.
  3. A worker applies them and writes `reviews/<ID>-review.md` and `docs/notes/rulings-<ID>.md`.
  4. The coordinator checks: lines of at most 120 characters, a blank line before every heading, no line
     citations, no "(coordinator: confirm)" marks.
  5. The coordinator commits and pushes.
- **Builds:**
  1. A builder works in a child worktree of the feature branch.
  2. The full CI passes through the queue.
  3. The other model family reviews.
  4. The coordinator writes fix rulings (`reviews/<ID>-fix.md`).
  5. A fix loop, then a focused re-check.
  6. Merge `--no-ff`, then the full CI on the merge. It may be skipped only when the merge differs from the tested
     commit in `docs/` or `scripts/ci-slot.ps1` alone; record why.
  7. A checkpoint, then push.
- **Never:** ChatGPT or Copilot, or paid APIs. Codex is allowed (Kavin, 2026-12-07).

## 9. Final state at wind-down

All heads below were pushed to `origin` by the coordinator at about 12:45 on 2026-12-07, and each laptop workspace
was clean. The feature branch's head is the commit that adds this note (CP-4f).

| Branch | Head | State |
|---|---|---|
| `Kav1n/feat-notenoughnotes-ipad-app` | the CP-4f commit | integration branch |
| `Kav1n/b0-scaffold` | `23b3d65` | merged |
| `Kav1n/b0t-tokens` | `559dade` | merged |
| `Kav1n/d2f-design-fixes` | `294a69a` | merged |
| `Kav1n/u1-ui-shell` | `f42bbf7` | merged |
| `Kav1n/b1a-ink-math` | `76c30da` | second re-check PASS; merge with a full CI next |
| `Kav1n/b2-model-storage` | `ce32159` | fixes done, full CI 9/9 on `b52c695`; focused re-check next |
| `Kav1n/b2w-storage-wiring` | `7a9d304` | built; full CI and review next |
| `Kav1n/b1b-engine` | `0d5a529` | mid-work, stopped cleanly |
| `master` | `16b639d` | unused |
| `wip/b1b-engine` | `20df7b7` | owner's snapshot; never merge |
| `wip/b2-model-storage` | `2291756` | owner's snapshot; never merge |
| `wip/b2w-storage-wiring` | `c195699` | owner's snapshot; never merge |
| `wip/feat-notenoughnotes-ipad-app` | `0092700` | owner's snapshot; never merge |
| `wip/u1-ui-shell` | `08643f7` | owner's snapshot; never merge |

- **Last CI results on the laptop:** B1a 9/9 on `131ed2a` (633 s), B2 9/9 on `b52c695` (1377 s), U1 P5 9/9 on
  `9e6c713` (474 s). B2w and B1b have not run the full CI.
- **No worker was left running.** The idle laptop sessions hold no uncommitted work.

## 10. Server coordinator hand-over (2026-12-07, ~20:40 UTC; CP-5c)

The first Linux coordinator (Claude Sonnet 5.5) hands over to an Antigravity coordinator. Read this section first; it
overrides sections 2, 3 and 9 where they differ.

### Machine and rules (now in force)
- Linux, bash: `. scripts/env.sh`; heavy runs only via the main checkout's wrapper of the shared server queue
  `/home/kav1nraavii/orca/shared/heavy.sh` (at most 2 heavy runs server-wide, `nice -n 10`; `-s` status):
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c 'timeout 2700 npm run ci'`.
  Push:
  `git push --no-verify origin <branch>` (gh over HTTPS works; workers never push). Git identity is
  set repo-locally (Kav1n). `AGENTS.md` Environment and `_build-common.md` Environment were rewritten for Linux.
- Owner rules: the worker and CI caps were replaced on 2026-12-07 16:25 EST (no fixed worker cap), and the load-12
  rule was replaced on 2026-12-07 21:42 UTC by the server CPU rules in `AGENTS.md` (queued heavy runs, Playwright
  and Vitest at most 2 workers, changed-file checks while building, `nice` and WebKit only where needed, one
  production build per E2E run; the shared server queue `/home/kav1nraavii/orca/shared/heavy.sh` comes from
  fitnessAppAttempt's coordinator, is live since 2026-12-07 21:58 UTC and `ci-slot.sh` queues in it), disk > 10 GB free
  (`df -h /home`; 51 GB free now), remove `node_modules` of merged workspaces, never delete
  branches, never force-push the integration branch. **Codex is allowed for NotEnoughNotes** (Kavin, 2026-12-07);
  ChatGPT and Copilot are not. Codex hit its session limit and resets at 2026-12-07 23:15 UTC.
- Worker launch pattern: `orca orchestration worker-start --spec-file <brief> --worktree new-child --base-branch
  Kav1n/feat-notenoughnotes-ipad-app --name <ws> --agent <a> [--model <m>] --task-title <t>`; retry on another agent:
  `--task <taskId> --retry-of <dispatchId> --agent <other>`; continue an idle worker: `orca orchestration send --to
  dispatch:<id>`. Briefs live in `docs/notes/server-handoff/brief-*.md` (`brief-build-common-linux.md` is the generic build brief).
- Playwright on Linux WebKit is stricter than on Windows: resize races in specs need explicit waits (LX1).
  Do not run `pkill -f` with a pattern that matches your own shell.

### Server workspaces (`~/orca/workspaces/NotEnoughNotes/`; `node_modules` removed where merged)
`b2-recheck` (merged), `lx1-e2e` (merged), `b2w-int` (merged), `b1b-resume` (merged), `b9-library`, `b14-pwa`.
Branch names the workers created use the prefix `Kav-1n/` (typo-like variant of `Kav1n/`); all are pushed to origin.

### Task state
| Task | State | Built by | Reviewed by | Notes |
|---|---|---|---|---|
| B1a | merged `f63c191`, CI 9/9 | claude-opus-5-5 | gemini-4-carbon | leftovers R2-1/R2-2 go to B1p |
| LX1 | merged (`7fc942d`) | Codex | none (small test-fixture fix) | Linux WebKit F3 spec race |
| B2 | merged `769f450`, CI 9/9 (451 s) | gemini-4-carbon | claude-opus-5-5, re-check claude-sonnet-5-5 | flaky Ruling 2 test was a real flush-vs-retry race, fixed by Codex `6ac5349`; open: blob GC / crash-point test timeouts in some focused runs (`docs/notes/B2-flaky-fix.md`) |
| B2w | merged `9b4951d`, CI 9/9 (343 s) | gemini-4-carbon, integration + fixes Codex | claude-sonnet-5-5 (1 major fixed), re-check PASS | nits in KNOWN_ISSUES |
| B1b | merged `6febf07`, CI 9/9 (384 s) | claude-opus-5-5 started, Codex continued, Claude Sonnet finished + fixes | claude-sonnet-5-5 review (3 major fixed), re-check PASS | **same family as part of the builders: consider an independent Gemini/Codex re-review**; open: two-tab purge-mid-stroke E2E, one minor (notice on finger/pan down), real-iPad latency |
| B9 library | built, **branch `Kav-1n/b9-library` @ `efc291a`, CI NOT confirmed** | Codex began, Claude Sonnet finished | none yet | first full CI had failures that were fixed (preload, duplicate wordmark, Quick note timing, create-notebook test, one U1 deep-link spec edited); singly-run specs green; second full CI never completed (queue). Next: full CI via the queue (port 5877), then review (not Claude: use Gemini or Codex), then merge. See `docs/notes/B9.md` Wind-down state. Post-merge: Library -> editor -> Back check with B1b |
| B14 PWA shell | built, **branch `Kav-1n/b14-pwa` @ `e04db6d`, full CI 9/9 on the branch** | Claude Sonnet | none yet (planned: Codex after 23:15 UTC, or a Gemini model) | decisions to confirm: "Update ready" stays visible once shown; U1 wordmark font-swap CLS 0.0002; two added en.ts strings and a 10-onboarding title mismatch (V1). Details `docs/notes/B14.md` |
| B11 sync core | not started | - | - | spec final, port 5874; B2w is merged so it may start |
| B1p, B3, B3s, B3x, B4, B5, B6, B8, B11w, B12 | not started | - | - | start-after rules in section 3 are unchanged; B3/B3s/B4/B5/B12 may start now that B1b is merged (B4, B12 also need B9; B5 needs B14) |
| B7, B10, B13, B9b, B11v | not drafted; AM3b amendment pass and the owner-blocks commit (section 5, items 2 and 5) still pending | - | - | |

### What the new coordinator must know
- **Re-review candidates** (built or reviewed by Claude/Codex rather than the planned other family): B1b (Claude built and
  reviewed), B14 (Claude built, not reviewed), B9 (Claude/Codex built, not reviewed), LX1 and the B2 flaky fix (Codex, no
  independent review). Merges were done only after a green full CI; two merges skipped the second CI because the merge's
  non-docs tree equalled the tested commit (checked with `git diff <tested> HEAD -- . ':!docs'`).
- The previous Windows coordinator's e2e helper (`setViewportAndFlush`) was stashed and then dropped; LX1 fixed the same
  race differently. Recoverable only through `git fsck --lost-found` if wanted.
- CHECKPOINTS has CP-5, CP-5b, CP-5c. Wave 1 is complete. Reports to Arasan (the bot) went out as passive status notes.
- Quota: on the Pro plans both Claude and Codex are tight; keep turns short and run single specs while debugging.
