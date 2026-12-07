# B3x-review — Independent review of task B3x

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-neon (high)**; you are
**claude-opus-5-5 (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who
revises with Study Tape over her lecture notes and writes small in the Zoom Box during class, and as the engineer
who will maintain it. B3x owns three P1 ink extras: the **Pencil** tool (codec tool 5 through B3's pen core),
**Study Tape** (codec tool 6; reveal state in the colour alpha; finger and tape-tool toggles; Reveal/Hide All;
eraser shield; Study Tape lasso filter) and the **Zoom Box** (a docked overview pane above the canvas, target
frame, auto-advance, Return to wrap). Elements/stickers are deferred to B3e.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b3x-ink-extras`
  (branch `Kav1n/b3x-ink-extras`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. Use B3x's port: `$env:E2E_PORT = 5887`, `E2E_WORKERS=2`.

## Hard rules
- **Read-only** except one file: `docs/notes/B3x-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B3x review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b3xr\`). **Exception for probes:** you may create temporary
  test files named `src/engine/tape/__probe__*.test.ts`, `src/app/editor/inkExtras/__probe__*.test.tsx` or
  `e2e/__probe__*.spec.ts`, run them, and delete them immediately. Before you commit, `git status --short` must
  show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B3x.md` (the contract, including "Coordinator rulings (2026-12-07)") and the
   author's note `docs/notes/B3x.md`.
3. The sections the spec names: B1p.md (Seams, items 9–12) and `docs/notes/B1p.md` (tape contrast table,
   `pencilShadingFixture()`); B3.md items 1, 5, 6, 10–13; B3s.md items 2, 3, 4, 14 and T9; B12.md (palm config,
   `scribble`, keymap, chord uniqueness); B1b.md items 2, 15, 16, 17, 23 (as amended 2026-12-07); PRD §5.3
   INK-1, INK-2, INK-7, INK-8; ADR-0002 §6, §11; ADR-0003 §2, §3; ADR-0006 §5, §9; ARCHITECTURE §9 (`E1`–`E4`,
   `D3`, `D4`), §11; `03-tool-options.md` §2.1, §2.4; `iconography.md` §2.1, §3; tokens.md §2.2. Accepted ADRs
   are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
   Then run `npx playwright test e2e/b3x-*` and record the result.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every owner block (`installs.ts`,
   `EngineStrings`, `en.ts`, `toolbarItems.ts`, `keys.ts` and the `DeviceSettings` adapter) and every listed test
   in `B3x.md`: done, partly done or missing, with file:line evidence. Confirm `en.ts` changed only inside B3x's
   block, each key with a `// src:` comment.
3. **Defects, highest value first:** hidden ink erased under a covered strip; tape state lost or not synced; a
   toggle that is not one Undo; frame moves during a contact; palm or router rules bypassed by the zoom box; edits
   outside allowed paths; test quality (tests that cannot fail, fakes hiding real behaviour, missing negatives).
4. **Focus for B3x.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Pencil:** selectable from the fourth Pen Type segment (`pencil-line` icon, 44 pt targets at 320 pt) and from
     a preset with code 5; a new pencil defaults to Graphite (`ink.pen.graphite`) at 2 pt with stabiliser 0;
     scribble-to-erase and draw-and-hold snap work; wet = committed pixels.
   - **Renderer proof:** with B1b's recording context, each pencil and tape stroke is one fill with
     `OUTLINE_FILL_RULE` and role `'pen'`; a pixel inside a grain hole shows the paper. If merged B1b fills
     differently, the author must have stopped and reported, not edited B1b.
   - **Tape covered by default:** a new strip stores alpha `FF` whatever colour is picked; tape options offer no
     opacity; the default tape colour matches B1p's table and keeps Obsidian ink ≥ 4.5:1 over a revealed strip on
     light and dark paper.
   - **Toggles:** a one-finger tap (`source 'gesture'`) and a tape-tool tap toggle a strip; a Pencil tap selects
     (T9); with the Text tool active a tap stays `text.insertAt`. Each toggle, Reveal All and Hide All is one
     `history.run` and one Undo; More rows are enabled only when a strip is in the opposite state.
   - **Shield truth table:** covered vs revealed strip, older vs newer ink, stroke and precise eraser,
     highlighter-only mode; hidden ink never erased; the strip itself stays erasable; one Undo restores both.
   - **Lasso:** the Study Tape row (`tape.lassoFilter`, default true) off leaves strips; the Handwriting filter
     excludes tape; any filter off sets `filtersActive`; moved and pasted strips keep their alpha.
   - **State after reload and in a second tab:** reveal state survives reload and reaches a second tab of the same
     notebook through the page Yjs doc.
   - **Zoom box frame maths:** open then close restores the camera exactly (`camera.state()` before and after);
     Advance/Back/New line keep the frame on a page and inside `minZoom`/`maxZoom`; Return crosses to the next page.
   - **Auto-advance only after commit:** the `zoomBoxAdvance` filter is registered after B12's `scribble`, never
     consumes, ignores strokes while the box is closed, and moves the frame after the commit, never during contact.
   - **Palm rules intact:** palm rejection, Draw-mode fingers and two-finger gestures behave the same in the strip
     as on the full canvas; no new input path exists.
   - **Overview re-render:** a remote `PageChange` (second tab or injected update) re-renders the overview on the
     `visible` lane, debounced; no render happens while a contact is down (E4).
   - **X8 measurement:** `pencilShadingFixture()` on a page; visible tiles re-render within 250 ms after a zoom
     settles in chromium-landscape; WebKit's number recorded. Re-measure; over budget must be reported, with no
     edit to `src/ink`.
   - **Return binding:** only `zoomBox.newLine` binds a bare Return, and only while the box is open and focus is
     not editable; B12's chord-uniqueness test passes; Escape is not wired to the box.
   - **Accessibility:** axe in light and dark at 320, 507, 1024 and 1366 pt with the pane open; VoiceOver names for
     every control (keys from item 16, `editor.tapeOptionsHint` copy "Tap a strip to reveal or hide it."); 44 pt
     targets; reduced motion makes frame moves instant.
   - **Boundaries:** nothing edited outside the allowed paths and the marked `// B3x:` blocks of exceptions 1–6
     (B3 pen, settings, prefs; pen popover; eraser; B3s tap routing; B3s lasso filter; U1 `Icon.tsx`
     `'pencil-line'`); `EditorScreen.tsx`, `src/ink/**`, `src/model/**` and B1b files untouched; no new packages.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B3x-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` and `e2e/b3x-*` results.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real Apple Pencil pressure and tilt, iPad tile timings and
  VoiceOver on iPadOS always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
