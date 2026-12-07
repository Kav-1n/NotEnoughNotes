# B4-review — Independent review of task B4

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-neon (high)**; you are **claude-opus-5-5
(high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who will take 80 pages of
lecture notes on this iPad, reorder and bookmark them, switch paper templates mid-notebook, and annotate in a `+50%`
right margin, and as the engineer who will maintain it. B4 owns the page, paper, template, Page Navigator and
thumbnail layer (`PAGE-1`..`PAGE-6`) across `src/features/templates/**`, `src/workers/thumbs.ts` and
`src/app/editor/pages/**`.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b4-pages` (branch `Kav1n/b4-pages`).
  The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows PowerShell
  5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If a port is taken, set your own (`$env:E2E_PORT = 5884`).

## Hard rules
- **Read-only** except one file: `docs/notes/B4-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): B4 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b4r\`). **Exception for probes:** to run your own tests against
  the real modules, you may create temporary test files inside the worktree (name them
  `src/features/templates/__probe__*.test.ts`), run them with `npx vitest run <file>`, and delete them immediately.
  Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B4.md` (the contract, including "Coordinator rulings (2026-12-07)" `N1`..`N12`) and
   the author's note `docs/notes/B4.md`.
3. The sections the spec names: ADR-0002 §1..§3, §5, §6, §9; ADR-0003 §1, §2, §4..§7, §10, §11 (`D1`,
   `D3`..`D5`); ADR-0005 §2, §3, §7; ADR-0006 §5, §6, §9; ADR-0007 §2, §4..§7; ARCHITECTURE §2, §4, §5,
   §6.1..§6.7, §7.2, §7.3, §9 (`D3`..`D5`, `E4`), §11..§13 (as amended 2026-12-07); PRD §5.2 `PAGE-1`..`PAGE-6`,
   §6.1..§6.3, §7.1, §7.3; `B1b.md`, `B2.md`, `B2w.md`, `U1.md`, `B9.md`, `B14.md`, `B3.md`, `B3s.md`, `B5.md`
   (T1, T15, T17, T18), `B12.md`; `docs/design/screens/05-pages-templates.md`, `02-editor.md`, `components.md`,
   `tokens.md`, `ia.md` §5, §6, §8, and `mockups/pages.html`. Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `N1`..`N12`, every
   shared-file block (`compose.ts`, `installs.ts`, `keys.ts`, `en.ts`), and every listed test in `B4.md`: done, partly
   done or missing, with file:line evidence.
3. **Defects, highest value first:** data loss on page delete, duplicate or margin shrink (`D1`, `D3`, `D5`, `HIST-1`);
   custom template blobs collected by `runBlobGc` or referenced on a page before `nb.registerAsset` (`D5`, `N5`);
   thumbnail work running during contact or the 150 ms quiet window (`E4`), or stale `contentKey` missing `setStroke` /
   `updateItem` edits (`N9`); template writes clobbering `marginRight50` / `baseWidthPt` or bookmark labels (`N6`);
   missing single-pointer drag parity (WCAG 2.5.7); ADR-0002 §2 / N12 boundary violations.
4. **Focus for B4.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Page operations (`N1`, `N2`, `N7`, `N8`):** verify that the `templates` engine extension registers all 12
     accepted `page.*` actions on `ctx.actions`, removes them in `destroy()`, and calls `ctx.actions.changed()` on
     every `templatesStateOf(engine)` change:
     - `page.insertBefore` and `page.insertAfter` resolve `ctx.point` (client px) through `pages.pageAt` and fall back
       to the current page;
     - `page.delete` calls `notebook.pages.trash(pageId, origin)` inside one `history.run` (never touching `pg:<pageId>`
       or calling `markPurged`/`purgeLocal`), is disabled when `remaining === 1`, and a single `history.undo()`
       restores the page entry at its fractional `order` with all `pg:` strokes and items intact;
     - `page.duplicate` copies strokes under new ids with unchanged bytes, calls `ItemKind.capture?(item, sourcePage)`
       and `prepareClone?(item, { notebookId, registerAsset, payload })` for live items, clones kinds without hooks and
       unregistered kinds as records with new ids preserving unknown fields (`D3`), awaits every `prepareClone` before
       opening/`history.attach`ing the new page doc, writes everything in one synchronous `history.run` (1 Undo removes
       the copy), and writes nothing while toasting `pages.duplicateFailed` when any `prepareClone` rejects;
     - `page.moveUp`, `page.moveDown` and `page.reorder` update fractional order in one `history.run` and announce
       `pages.movedBefore`/`pages.movedAfter`;
     - `page.goTo` scrolls to the target page (`pages.scrollToPage`) and, when `recordReturn: true`, sets
       `returnTarget` in `templatesStateOf(engine)` so the persistent `44 pt` **`‹ Back to page {page}`** pill renders
       next to `PageIndicatorPill` with no timeout until the next page navigation.
   - **Bookmarks (`PAGE-6`, `N6`):** verify that bookmark labels live on `PageEntry.bookmarkLabel` (not in
     `ProceduralTemplateSpec` or `page.template`), enforce `<= 120` UTF-16 code units before writing, survive template
     changes (`withTemplate`), and are cleared together with `bookmarked: false` in the same `history.run` when
     un-bookmarking so one `history.undo()` restores both the bookmark and its label.
   - **Templates & `+50%` right margin (`PAGE-3`, `PAGE-5`, `N3`, `N4`, `N6`):**
     - verify all 6 page sizes (`A4`, `Letter`, `A5`, `Square` `600x600 pt`, `16:9` `768x432` / `432x768 pt`, and
       validated `Custom` in `[72, 2880] pt` across `mm`/`in`/`pt`) and portrait/landscape swap;
     - verify all 8 procedural templates (`blank`, `lined`, `grid`, `dot`, `cornell`, `isometric`, `music`, `planner`)
       render vector-sharp draw calls at `100%` and `400%` zoom across all 5 `PAPER_TOKENS`, `tone(page)` returns
       `'light'` vs `'dark'`, and pages with `page.pdf !== undefined` stay untouched by paper tone;
     - verify that every template write (`This page`, `All pages`, `New page default`) goes through `withTemplate(page,
       next)` and preserves `marginRight50` and `baseWidthPt`;
     - verify `getPageMarginGeometry(page)` trusts `marginRight50` only when `baseWidthPt` is finite and `page.size.w`
       is within `0.5 pt` of `baseWidthPt * 1.5` (returning no margin when concurrent LWW writes split `size` and
       `template`), and shrinking a page with strokes or items in `x + w > baseWidthPt` warns via `Dialog` and
       non-destructively preserves the margin content on confirm/Undo.
   - **Custom templates & `blobPins` (`PAGE-4`, `D5`, `N5`):**
     - verify `20,971,520` B (passes) vs `20,971,521` B (rejected with `pages.customTemplateTooLarge`), MIME and
       undecodable-file rejection (`pages.customTemplateInvalidType`), and canvas re-encoding stripping EXIF (`<= 4096
       px`);
     - verify `D5` write order (`blobStore.put` -> `nb.registerAsset` -> `page.template` via `withTemplate`);
     - verify that deleting a custom template from the picker removes only its `pages.customTemplates` entry while
       pages using it keep rendering `template.blob`;
     - prove with a real `runBlobGc` probe (`pinned: () => services.blobPins.collect()`) that neither a picker-pinned
       template blob (`pages.customTemplates`) nor a page-referenced `template.blob` is ever marked `unrefAt` or
       deleted by B2's GC, and that `src/storage/blobGc.ts` was not edited by B4.
   - **Thumbnails & worker (`N9`, `E4`):**
     - prove that `contentKey` (`sha256Hex` over `THUMB_RENDERER_VERSION`, page `size`/`template`/`paper`/`pdf`, stroke
       ids+bytes, and canonical item JSON) changes both when `setStroke` rewrites bytes under the **same** stroke id
       and when `updateItem` changes `item.frame` without changing `edits`;
     - prove stale-while-revalidate (cached thumbnail for `page.id` renders immediately while `contentKey` is checked
       in the `thumbnails` lane), `>= 1,000 ms` debounce on `PageChange`/`NotebookChange`, `thumbnails`-lane slices
       `<= 8 ms`, and zero thumbnail execution during `scheduler.beginContact()` or the 150 ms quiet window (`E4`);
     - prove the 64-entry / 16 MB LRU cap revokes evicted object URLs and `destroy()` cleans up;
     - verify `src/workers/thumbs.ts` and `src/features/templates/worker.ts` pass `tsconfig.worker.json`, import only
       allowed worker modules (`@/ink`, `@/lib/pure/geometry`, `@/lib/ids`, `@/lib/sha256`), and draw DOM items as a
       schematic text-line block reading `item.style.color` only when it matches `#rrggbb`.
   - **Navigator UI & accessibility (`N7`, `N10`):**
     - verify `PageNavigator` renders as a `320 pt` Lavender Glass drawer at `>= 744 pt` and a U1 `Sheet` below `744
       pt`, mirrors to the leading edge when `hand === 'left'`, and closes on outside tap or `Escape` via
       `closeTopOverlay()`;
     - verify 1-tap `Move up` and `Move down` in the per-page menu (WCAG 2.5.7 drag parity), `>= 44x44 pt` touch
       targets, axe clean in light and dark themes, and R10 layout geometry across `320..1366 pt`;
     - verify the Outlines tab is hidden when no `OutlineSource` is registered and visible when a source is registered,
       and confirm there is no Rotate row (`page.rotate90`) and no Move to another notebook row anywhere.
   - **Boundaries & hygiene (`N1`, `N3`, `N11`, `N12`):**
     - verify zero imports from B3, B3s, B5 or B12; zero `yjs` imports in `src/features/templates/**`;
       `src/app/editor/pages/**` contains only thin `React.lazy` wrappers around `loadTemplatesUi()` and never
       deep-imports `src/features/templates/**`;
     - verify U1's 43 `ia.md` §8 keys are reused (never redeclared in `en.ts`), `PaperId` maps to
       `paper.{white,ivory,mist,slate,oled}`, every new B4 key has a `// src:` comment, and no files outside Allowed
       paths (`src/app/slots/index.tsx`, `src/engine/builtin/plainBackground.ts`, `src/storage/blobGc.ts`,
       `toolbarItems.ts`, `EditorScreen.tsx`) were modified.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B4-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad Apple Pencil feel and 120 Hz ProMotion frame pacing
  always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
