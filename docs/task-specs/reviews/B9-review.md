# B9-review — Independent review of task B9

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-neon (high)**; you are
**claude-sonnet-5-5 (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who
opens this Library before every lecture and must find last week's notes in seconds, and as the engineer who will
maintain it. B9 is the first screen users see, it deletes notebooks for good (Trash and purge), and its JS budget
decides how fast the app opens.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b9-library`
  (branch `Kav1n/b9-library`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If the port from `scripts/port.ts` is taken, set a free one in
  `$env:E2E_PORT`.

## Hard rules
- **Read-only** except one file: `docs/notes/B9-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B9 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b9r\`). **Exception for probes:** you may create temporary
  test files inside the worktree (`src/app/library/__probe__*.test.ts(x)`, `e2e/__probe__*.spec.ts`), run them, and
  delete them immediately. Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md`, `docs/task-specs/_feature-common.md`: the bar the author met.
2. The task spec `docs/task-specs/B9.md` (the contract, including "Coordinator rulings (2026-12-07)" R1–R8 and
   "Coordinator amendments (2026-12-07, B11w rulings)" 1–5) and the author's note `docs/notes/B9.md`.
3. The sections the spec names: PRD §5.1 (LIB-1–LIB-5), §5.11 SYNC-3, §6.3, §7.1, §7.3; ARCHITECTURE §2, §3, §5,
   §6.2, §6.3, §7.6, §8, §9 (D4, D8), §11; ADR-0003 §2, §9, §10; ADR-0006 §5, §6, §9, §10; ADR-0007 §4, §5, §7;
   `B2.md` §2, §5, §7; `U1.md` §1, §7, §9, §10; `reviews/B0-fix.md` items 3–5; design `screens/01-library.md`,
   `components.md` §4.1–§4.4, `ia.md` §8. Accepted ADRs are binding.
4. The diff. Read every changed file, tests included, and the `scripts/check-bundle.ts` change line by line.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every deliverable section (1–8), every public name in "Wave-1 names used", every
   ruling R1–R8 and every listed test in B9.md: done, partly done or missing, with file:line evidence.
3. **Defects, highest value first:** a notebook deleted without confirmation or before 30 days; a purge that leaves
   data behind or deletes an open doc; budget overruns; edits outside the allowed paths and ADR-0002 §2 import rules;
   test quality (tests that cannot fail, fake timers that hide wall-clock bugs, missing negative cases).
4. **Focus for B9.** Prove each claim with your own probe, not only by reading the author's tests:
   - **check:bundle (R8):** the static closure of `src/app/library/index.tsx` is unioned into `initialJsFiles`
     without duplicates; a build with the entry renamed or missing fails while `src/app/library/` has sources; the
     editor-entry handling is unchanged; initial JS ≤ 200 KB gz (ARCH §5, PRD §7.1). Compare with the note's numbers.
   - **R1:** compose.ts registers the library with a literal `import('@/app/library')`; nothing imports the library
     statically outside its own folder.
   - **R4 handlers:** `git grep` finds no `keydown`/`keyup` listener in `src/app/library`; `getLibraryActionHandlers()`
     is `null` before mount and after unmount (StrictMode included) and non-null while mounted; calling `focusSearch`,
     `toggleSidebar` and `quickNote` directly works.
   - **R5 purge paths:** Delete now, Empty Trash and the expiry sweep run `markPurged → flush → purgeLocal` in that
     order; a retained doc makes `purgeLocal` throw `DocInUseError` and the item is skipped, then finished by the next
     sweep or a reload; a purge in a second `createTestServices` sharing the IDB factory and broadcast drops the card
     in the first; no `watchPurgedNotebook` export exists; the `emptyTrash` storage action is registered from B9's
     compose.ts seam line through a lazy import.
   - **Quick note (LIB-5):** tap → `#/n/<id>` within 300 ms, no modal or dialog in the DOM, dated title from
     `library.quickNoteTitle`, prefs defaults with the documented fallback.
   - **Trash 30-day expiry with a fake clock:** `29d 23h` kept, `30d + 1m` purged and gone from IDB `docs`/`ops`/
     `sync`; a future `deletedAt` (clock skew) is kept; the countdown text and colours switch at the right days;
     restore returns to the original folder or the root.
   - **Covers (R7):** the six ids map to existing tokens only (no token edits); persisted as `{ kind: 'page1' }` |
     `{ kind: 'palette', id }`; an unknown stored value renders as page1 and is never written back.
   - **Layouts 320–1366:** `@layout` projects plus 820 and 1180; zero horizontal overflow at 320 (F2), drawer focus
     trap and Escape, breadcrumbs per m6, 44×44 pt targets, 200% text.
   - **Axe in both themes:** `expectNoAxeViolations` on All notebooks, a folder, Trash, the create sheet and the
     dialogs, light and dark; the tree roles and the card open target (m4) are correct.
   - **Device-only state (R3):** view, sort, sidebar, recents (max 50, Library-originated opens only) and
     recovered-dismissed live in B9's keys.ts block, never in the synced `prefs` doc.
   - **Boundaries:** no imports from `src/app/editor`, `src/engine`, `src/sync` or other wave-2 code; no new packages;
     strings only from `ia.md` §8 or B9's en.ts block with `// src:` comments.
   - **Coordinator amendments (2026-12-07, B11w rulings):**
     1. `git grep registerSyncIndicatorSlot` finds nothing; `library.sync` is declared in B9's `SlotMap` owner block
        with `{ presentation: 'sidebarRow' | 'chipFull' | 'icon' }`; a probe fill renders in the footer
        (`sidebarRow`) and in the header (`chipFull` at ≥ 744 pt with the sidebar collapsed, `icon` below 744 pt).
     2. `src/app/library/restore.ts` exports `restoreTrashedNotebook(services, notebookId)`, imports no React or
        screen module, and the Trash UI's Restore calls it.
     3. Every B9 toast goes through `showToast` with catalog keys; `git grep ToastPill src/app/library` is empty.
     4. The tests exist and can fail: folder toast versus root toast; the slot in both places; a fill that renders
        nothing leaves no gap or empty target in the header.
     5. "Wave-1 names used" lists `Slot`, `registerSlotFill`/`SlotMap` and `showToast`; the only `src/app/slots/`
        change is B9's owner block.
   - **E2E:** `e2e/library-*.spec.ts` pass on webkit-landscape, webkit-portrait, chromium-landscape and `@layout`;
     the seeded 1,000-notebook test scrolls and opens a card; any skip is reasoned.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B9-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad performance and Scribble always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
