# B5-review — Independent review of task B5

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **claude-sonnet-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who types
a heading above handwritten notes, writes with the Pencil right next to the box, and then opens the notebook on a
second iPad, and as the engineer who will maintain it. B5 owns typed text boxes (`TXT-1`, `TXT-2`): the text
`ItemKind` on B1b's `dom` layer, a static renderer for unfocused boxes, one lazy TipTap editor bound to a
`Y.XmlFragment`, the `text` engine extension, tool and actions, the format bar, checklists, safe links, capture and
clone for the clipboard, measurement for PDF export, and zero data loss for content it does not understand.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b5-text` (`..\b5-text`, branch
  `Kav1n/b5-text`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. Use port 5885 (`$env:E2E_PORT = 5885`); if it is taken, pick a
  free port and say so in the review.

## Hard rules
- **Read-only** except one file: `docs/notes/B5-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B5 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b5r\`). **Exception for probes:** to run your own tests
  against the real modules, you may create temporary test files inside the worktree (name them
  `src/features/text/__probe__*.test.ts` or `e2e/__probe__b5-*.spec.ts`), run them, and delete them immediately.
  Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B5.md` (the contract, including "Coordinator rulings (2026-12-07)") and the
   author's note `docs/notes/B5.md`.
3. The sections B5.md names under "Read (exact sections)", in particular ADR-0005 §1 and §4, ADR-0003 §2 and §7,
   ADR-0002 §10, ARCHITECTURE §6.5, §6.6, §9 (`D3`, `D4`, `D9`) and §11, PRD §5.6 and §7.1, and `B1b.md` as amended
   2026-12-07 (items 5, 15–18, 21, Seams, Coordinator rulings). Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check each of B5.md's 21 numbered deliverables, every acceptance checkbox and every listed test:
   done, partly done or missing, with file:line evidence. Confirm that no file outside the spec's Allowed paths
   changed, that `installs.ts`, `en.ts`, `compose.ts` and `EngineStrings` changed only inside B5's blocks, that each
   new en.ts key has a `// src:` line, and that U1's keys (`editor.toolText`, `text.formatDone`,
   `shortcuts.catTextFormat`, `common.cancel`) and B1b's `color.<name>` keys are not redeclared.
3. **Defects, highest value first:** any path that deletes or rewrites content B5 does not understand (`D3`); writes
   on a read-only notebook (`D4`); a Pencil stroke lost or stolen by a text box; undo-step counts that differ from
   B5.md items 6 and 8; TipTap or ProseMirror in an eager chunk; unsafe links; ADR-0002 §2 import rules; test quality
   (fakes hiding real behaviour, tests that cannot fail, missing negative cases).
4. **Focus for B5.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Bundle split (T12):** build, then read the Vite manifest: no eager chunk (the entry and its static imports)
     contains `@tiptap/*`, `@tiptap/y-tiptap` or `prosemirror-*` code. Record initial JS and editor gz sizes against
     PRD §7.1 (200 KB and 250 KB). The source scan exists and fails: add a temporary static `@tiptap/core` import in
     a probe file outside `src/features/text/editor/**`, run the scan, see it fail, delete the file.
   - **Static renderer:** a fast-check probe with more runs than the author's (at least 1,000) shows `renderStatic`
     output equal to `DOMSerializer.fromSchema(getSchema(textExtensions()))` output. `src/features/text` contains no
     `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `DOMParser` (`git grep`).
   - **Zero loss (T16):** build fragments with an unknown node, an unknown mark, invalid nesting (for example a
     `listItem` directly in the root) and a style with `v: 2` plus an unknown field. Each stays byte-identical
     (`Y.encodeStateAsUpdate` before and after) through load, view, tap, move (`transform`) and reload; a start of
     editing is refused with `text.cannotEdit`; every `ySyncPlugin` call passes `onInvalidContent` (read the code and
     probe the callback path). Style writes keep unknown fields.
   - **Capture and clone (T18):** copy once and paste twice, cut and paste, duplicate and Move to page through the
     kind's `capture` and `prepareClone` (fake B3s callers are fine): every result equals the source
     (`yXmlFragmentToProsemirrorJSON` after integration), the source never changes, and no code path clones a prelim
     fragment. `prepareClone` rejects on a missing or undecodable payload.
   - **History:** an empty new box stopped at once leaves no undo and no redo entry; a box typed in and then cleared
     leaves one `text.discard` step; two keystrokes 100 ms apart are one step and 600 ms apart are two; the burst
     stamp is zero steps; a face change is one step; an undo that removes the focused box stops editing first.
   - **Bursts:** a burst ends after 1 s idle, on blur and on `pagehide`, with exactly one `markEdited`; a remote delete
     during a burst is voided by the stamp; with no burst open the box unmounts with no write; a tab blur ends the
     burst but not the edit; the `gateRemoteApply` predicate matches B5.md item 9. Note when B2w's own flush on
     `hidden` runs relative to B5's burst end (see the open issue in `docs/notes/rulings-B5.md`).
   - **Editable contract (T4):** with a focused box, pen, mouse and single-touch `pointerdown`s inside the
     contenteditable are never claimed, captured or `preventDefault`ed (nor their `touchstart`, `selectstart`,
     `contextmenu`, `dragstart`) with each tool active: ballpoint, highlighter, eraser, lasso and text. B3 and B3s are
     not merged into B5's worktree, so registered fake tools may stand in for highlighter, eraser and lasso; say which.
   - **Stop triggers (T17):** each trigger in B5.md item 6 ends the edit; a window or tab blur ends only the burst; a
     Text-tool tap whose `pointerdown` ended an edit inserts nothing.
   - **Links:** only `http:`, `https:` and `mailto:` open, by finger, from the chip only, through
     `window.open(href, '_blank', 'noopener,noreferrer')`; `source: 'pencil'` is refused; nothing opens while editing;
     `javascript:`, `data:`, `file:`, relative, whitespace and case tricks fail `isSafeLinkHref`.
   - **Read-only (`D4`):** on a read-only notebook there is no edit start, insert, checkbox toggle, format action,
     burst stamp or transform write.
   - **Zoom and keyboard:** handle hit zones are 44×44 screen pt and the focus border 1.5 px at 25 % and 800 %; with a
     simulated software keyboard (`--vv-*`) the caret stays visible through `camera.reveal` with no zoom change.
   - **Accessibility:** `.text-layer` is outside the page's `role="img"` element; the live box is a labelled
     `role="textbox"`; the format bar has roving tabindex; Tab, ⇧Tab and Escape follow item 7; axe is clean; the bar
     scrolls, never clips, at 320 pt.
   - **Boundaries:** no import from B3, B3s, B4 or B12 code; eager code reaches the editor only through
     `loadTextEditor()` and the UI only through `loadTextUi()`; no new dependency beyond those ADR-0005 §1 lists.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B5-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (B5.md "Hand-off extras" H1 real-iPad checks always are:
  Scribble inside and near boxes, the 3-finger undo HUD, caret and selection handles under `touch-action: none`,
  WebKit `beforeinput` history events, the hide-keyboard key and keyboard-aware bar placement).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
