# B7-review — Independent review of task B7

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-neon (high)**, a different model family on purpose. Today is the date in your brief. Review as the student
who imports a 300-page course pack the night before a seminar and unlocks the password-protected handout that came
with it; who annotates both in the dark theme with pen, highlighter and pencil and pastes and crops a photo of the
whiteboard; who follows the pack's internal links with a finger while the Pencil is in hand; and who exports the notes
for a study group, cancels once, exports again and opens the file in Files and Preview; and as the engineer who will
maintain it. B7 owns PDF import, annotation and export: `PDF-1` and `PDF-2` (P0), `PDF-3` (P1) and the PDF backups of
`SYNC-3`, across `src/features/pdf/**`, `src/features/export/**` (not B11v's `backup/**` or B2w's `nen/**`),
`src/app/editor/pdf/**`, `src/workers/export.ts` and three named edits in B4's files (R5). Data safety comes first: a
refused, failed or cancelled import publishes nothing, an export never changes a notebook, a failed or cancelled export
hands no partial file to Save, Share or Drive, and a PDF password never leaves memory.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b7-pdf` (branch
  `Kav-1n/b7-pdf`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app` (expected `0eabeb1`, merge train 7; if it differs,
  say so at the top of the review). The change under review is `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- First record `git log --oneline -1` and `git status --short`. Files the author left uncommitted are findings to
  report; never commit, move or delete them. When this review was drafted (20:25 UTC), the author was still adding
  unit tests: HEAD was `33ed5ad`, `src/features/export/fontFiles.test.ts` was untracked and there was no note yet.
- If tracked files under `src/` or `e2e/` are still modified when you start, run `build`, `build:e2e` and the
  Playwright specs in the HEAD snapshot `/tmp/nen-b7r/tree` (made in "Checks to run") instead of the worktree, and say
  which tree each result came from.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`, `5889` for B7), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. WebKit only
  where Safari behaviour matters (the header CSP, Share and Save, 400 % sharpness), under `nice -n 10`.
- **Queue no full CI.** Merge train 9 runs the full CI and is B7's merge gate. You run the light checks in "Checks to
  run" and one coverage run through the queue.

## Hard rules

- **Read-only** except one file: `docs/notes/B7-review.md`. Do not edit source, tests, fixtures or configs; do not
  stash, reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B7 review`.
- Probe scripts, probe Playwright configs, generated PDFs, exported files, screenshots and mutant builds go in
  `/tmp/nen-b7r/`. A probe Playwright config may import `playwright.config.ts` and change only `testDir`, `testMatch`,
  `outputDir` and `webServer` (to serve a mutant build).
- Make your own PDFs (a 2,001-page file, a 300-page file, a truncated copy of `hundred.pdf`, a file with hostile link
  URLs) with `@cantoo/pdf-lib` in a script under `/tmp/nen-b7r/`, the way `e2e/fixtures/pdf/generate.mjs` does.
  Never run `generate.mjs` itself: it rewrites the committed fixtures, and `locked.pdf` changes on every run.
- **Exception for probes:** to run your own tests against the real modules, you may create temporary test files inside
  the worktree (name them `src/features/pdf/__probe__*.test.ts` and `src/features/export/__probe__*.test.ts`), run them
  with `npx vitest run --maxWorkers=2 <file>`, and delete them immediately.
- **Exception for failure proofs:** you may change one tracked source file at a time, and only a file with no
  uncommitted changes. Run the one test file that should fail, then `git restore <file>` and check that
  `git diff --stat` shows nothing beyond the leftovers you recorded first, before the next mutation. Never commit a
  mutation. Never build `dist/` or `dist-e2e/` from a mutated tree: a mutant E2E build goes to
  `/tmp/nen-b7r/dist-e2e-mut` with `npx vite build --mode e2e --outDir /tmp/nen-b7r/dist-e2e-mut --emptyOutDir`, and
  you restore the file as soon as the build ends.
- Delete nothing of the author's. Before you commit, `git status --short` must show nothing but your review file and
  the leftovers you recorded first.
- No Drive, no sign-in, no logins, no deploys, no network services that need accounts, no paid APIs. Never use ChatGPT
  or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B7.md` (the contract, including "Coordinator rulings (2026-12-08)" `R1`..`R10`,
   which override the text below them) and the author's note `docs/notes/B7.md`.
3. The coordinator's messages to the author, both binding: `/tmp/coordmsg/reply-b7-b4.md` and
   `/tmp/coordmsg/post-t6-b7.final.md` (`post-t6-b7.msg` is an earlier draft of the second; ignore it).
4. The sections the spec names: PRD §5.8 (`PDF-1`..`PDF-3`, amended `PDF-2` size budget), §5.2 (`PAGE-3`..`PAGE-5`),
   §5.11 (`SYNC-3`), §7.1..§7.4; ADR-0005 §1, §2, §3, §9, §10 and Verification; ADR-0002 §2 (`boot.ts`), §5, §6
   (tiles, `250 MB`), §10 (CSP, links); ADR-0003 §5 (`derived`), §6 (`BlobStore`, `D5`), §7 (`history.group`);
   ADR-0004 §6.2 (`requestBlob`), §11 (`Exports/`); ADR-0006 §5, §8; ADR-0007 §4; ARCHITECTURE §2, §4 (lanes, `E4`),
   §5 (step 4 as amended), §6.5..§6.7, §7.7, §7.8, §8 (missing blobs), §9, §10, §11, §13; `B4.md` items 2..5 and
   Seams, `reviews/B4-fix.md` rulings 2, 7 and 8, `B5.md` items 12, 17 and 20, `B6.md` (`exportPart`, crop), `B1p.md`
   items 9 and 12, `B3x.md` item 18, `B11w.md` §4, §7 and its rulings, `B11v.md` V5 and V6, `B13.md` R5, `B14.md`
   (CSP headers, precache, `services.idle`), `B3s.md` items 1 and 3, `P1.md` slice A; `09-export.md`,
   `05-pages-templates.md`, `01-library.md`, `components.md`, `ia.md` §4.2 `S17` and §8. Accepted ADRs and rulings
   are binding.
5. The diff. Read every changed file, tests and fixtures included.

## What to check

1. **CI:** do not run the full CI yourself. Merge train 9's full CI is B7's merge gate, so a missing per-branch full
   CI, or a note line such as "full CI: replaced by the train 9 CI (coordinator)", is **not a finding**. Record the
   runs the note lists with the head each ran on, and add your own light runs on the head you review.
2. **Deliverables:** check every numbered deliverable (1..13), every acceptance checkbox, every ruling `R1`..`R10` and
   the hand-off extras: done, partly done or missing, with file:line evidence.
   - The marked blocks: compose `// region B7` (step 4) and its `// B7` imports bring in only
     `@/features/pdf/boot`, `@/features/export/boot`, `./library/extensions` and `./slots`, load the installs by a
     literal `import('@/app/editor/installs')`, and start the pdf.js worker (`pdfjs-dist/build/pdf.worker.min.mjs`)
     and the export worker (`../workers/export.ts`) from their own entries; region B7 in
     `src/app/editor/installs.ts`; `toolbarItems.ts` (`extra` only: `['pdf.insertPages', 'page', 'file-text']`);
     region B7 at the end of `editorStrings` in `src/ui/strings/editor.ts`, each key with `// src:` (R6).
   - The other B7 regions stay as the base has them: `src/app/services/types.ts`, `services/device/keys.ts`,
     `src/test/services.ts`, `src/app/slots/index.tsx` and `en.ts` (R6 puts B7's keys in `editor.ts`).
   - The named exceptions and nothing more: the ref-counted `installEditor` in `src/app/editor/installs.ts` with its
     tests (R4); `MAX_CUSTOM_TEMPLATE_DIM_PX` exported from `src/features/templates/index.ts` and imported instead of
     restating 4096 (R5a; `WHOLE_PAGE_MAX_PX` in `src/features/pdf/constants.ts` is ADR-0002's raster limit, not a
     restatement); `thumbnails.ts` with `thumbnails.installs.test.ts`, wired through the optional `holdEditorInstalls`
     dep in `TemplatesBootDeps` (`templates/boot.ts`) that compose region B4 sets, and named in the note (R5b); the
     Insert PDF… row in `ui/PageNavigator.tsx` with its `ui/PagesUi.test.tsx` case (R5c).
     `git diff <base>...HEAD -- src/features/templates/` shows nothing else.
   - `src/features/export/index.ts` gains no runtime export, and B11v's `backup/**` and B2w's `nen/**` are untouched.
     No change to `vite.config.ts`, `scripts/csp.ts`, `package.json`, the lockfile,
     `src/{engine,ink,model,storage,sync,platform}/**`, other features, `src/app/{library,sync,settings,keyboard}/**`
     or `src/app/services/createAppServices.ts`. `src/app/editor/pdf/**` holds only thin `React.lazy` fill wrappers,
     and `src/workers/export.ts` only routes to the feature's worker.
   - `git diff --name-only <base>...HEAD` against "Allowed paths" plus these exceptions: any other file is a finding.
   - Every test listed in `B7.md` "Tests" exists and is committed, with `e2e/b7-pdf.spec.ts`, the fixtures in
     `e2e/fixtures/pdf/` (each under 1 MB, own work), the helpers in `e2e/support/pdf.ts` and `docs/notes/B7.md`.
     When this review was drafted there was no test of `runPdfBackups` (R8), no 20-page export bench and no note.
   - No new dependency and no new licence entry: `pdfjs-dist`, `@cantoo/pdf-lib`, `@pdf-lib/fontkit` and the
     `@fontsource` faces are already in `THIRD_PARTY_LICENSES.md` (lines 33–35 and 51–54 when drafted).
3. **Defects, highest value first:**
   - an import that writes anything after a refusal, a failure or a Cancel, or publishes a partial notebook;
   - any change to a notebook or the library by an export, a Cancel, a failed export or a backup run (compare
     `exportState` and the library entry before and after);
   - a partial, empty or wrong file handed to `bridge.saveFile`, `bridge.share` or `writeExport`;
   - a PDF password stored (IndexedDB, prefs, device keys, `derived`), synced, logged, put in a URL or an error, or
     kept after a reload;
   - an idle blocker (`'b7.import'`, `'b7.export'`, `'b7.backups'`) left registered, editor installs left held, or a
     worker left running after Cancel, Close or a failure;
   - inverted or tinted PDF pixels; a pen tap that follows a link; an unsafe link that opens; a tap that acts while the
     Lasso tool is active;
   - extraction, prefetch or persistence during pen contact (`E4`), a main-thread long task over 50 ms, or a missed
     budget (100-page first paint `<= 2.0 s`, 20-page export `<= 5.0 s`, 500-page pool `<= 250 MB`, the size budget);
   - a `boot.ts`, its static imports or compose region B7 that reaches `pdfjs-dist`, `@cantoo/pdf-lib`,
     `@pdf-lib/fontkit` or non-boot B7 code; initial JS more than `+1,024 B` gz over the base; `'unsafe-eval'`;
   - export fidelity gaps (see Focus);
   - edits outside the allowed paths, the marked blocks and the named exceptions.
4. **Coordinator rulings (check each):**
   - **`post-t6-b7.final.md`, the crop row:** `[PDF-2] exports a cropped image clipped to its frame`
     (`e2e/b7-pdf.spec.ts` near line 914) exists and passes run alone on `chromium-landscape`. It compares the clip
     rectangle and the image matrix in the exported content stream with the stored frame and crop (±0.06 pt); it does
     not compare pixels. It must fail against two mutant builds: one without the clip (`re W n` in `writeImageItem`,
     `src/features/export/pdf/build.ts:151` when drafted) and one where `validCrop` (line 126) always returns the
     whole image. The crop must show in the PDF exactly as on the page, so also run the crop pixel probe in Focus.
   - **`post-t6-b7.final.md`, the rest:** `4447ad2` is an ancestor of HEAD; `src/app/services/createAppServices.ts`
     keeps its `import()` form (`git diff <base>...HEAD -- <file>` is empty); tests import `runBlobGc` from
     `@/storage/blobGc` (the repoint table is `docs/notes/P1.md:270-284`); every pixel probe counts only ink-dark
     pixels or uses blank paper, because ruled paper is the default template.
   - **`reply-b7-b4.md`:** the branch merged `Kav-1n/b4-pages` at `5e90a00`, never `Kav1n/train-6` itself, and every
     merge in `git log --merges <base>..HEAD` has an integration commit as its second parent (the loop in "Checks to
     run"). When drafted, the second parents were `9a66111`, `5e90a00`, `4447ad2` and `0eabeb1`, all on integration.
   - **R8:** B11w's `registerPdfBackupExporter` is not on the base, so a missing registration, a missing `requestBlob`
     line or a missing `[SYNC-3]` E2E row is **not a finding**; missing exporter unit tests are. The E2E header
     (`e2e/b7-pdf.spec.ts:7-9`) names `src/features/export/backupExporter.test.ts`, but when this review was drafted
     that file did not exist and no test referenced `runPdfBackups` or `'b7.backups'`. The note gives B11w the exact
     lines to add to compose region B7. `BlobUnavailableError` is read structurally, with no import from `src/sync/**`.
   - **R1:** the tape export E2E row belongs to whichever of B7 and B3x merges second (both go to train 9), so its
     absence is **not a finding**; tape alpha is unit-tested in `build.test.ts`. B6's crop row is required (above).
   - **R4:** `installs.test.ts` shows that an export host opened before, during and after an editor mount, released in
     either order, gives exactly one install, one uninstall after the last release and no leaked registration.
   - **R7:** `notebook.share`, `export.pages` and `pdf.insertPages` declare no shortcut and the shortcut overlay lists
     none; `selection.shareImage` stays unregistered; PDF links reuse `text.linkPrompt` and `text.linkOpen`.
   - **R9:** the note gives `pencilShadingFixture()` sizes per 1,000 strokes, full and `bodyOnly`.
5. **Focus for B7.** Prove each claim with your own probe, not only by reading the author's tests:
   - **An export never changes a notebook (`PDF-2`, D7, ARCH §7.8):**
     - in a `__probe__` test on `src/test/services.ts`, snapshot `exportState` of the notebook's docs, its library
       entry (`modified`, `lastOpened`, `pageCount`, cover), the blob keys, prefs and device keys, and count commits
       with `subscribeCommitted` (`src/storage/docStore.ts`). Then run a full export, a custom range, Print-friendly
       with `includeLines` off, `.nen`, Cancel at about 10 %, at 50 % and on the ready card, Close while preparing, a
       worker error, a `readBlob` that rejects with `{ reason: 'offline' }`, D7 failing storage, and one backup run
       (`runPdfBackups` with fakes for the worker and `writeExport`);
     - expect zero commits and no changed field in every case (compaction of an opened doc is not a change, but name
       it); `'b7.export'` and `'b7.backups'` are released, the editor installs are released, the worker is
       terminated, and a progress message that arrives after Cancel changes nothing;
     - repeat one export and one Cancel in the browser on `chromium-landscape`, comparing the count of `ops` records
       and the library entry before and after.
   - **No partial file (`PDF-2`, `SYNC-3`):**
     - make the export fail on the last page, inside `buildPdf`, in a font load and in `readBlob`, with spies on
       `bridge.saveFile`, `bridge.share` and `writeExport`: none is called; the sheet shows `export.failed` with the
       choices kept, and Prepare works again;
     - Share is a second tap after Prepare, inside that tap's activation, and shows only when
       `navigator.canShare({ files })` says yes; an `AbortError` stays on step 2 and a second Share works; without
       `canShare` only Save shows;
     - catch Save's `download` event on `chromium-landscape` and `webkit-landscape`: the file has the size and SHA-256
       of the prepared bytes. Export three notebooks from the Library: three complete files.
       `src/platform/web.ts:396-410` revokes the object URL in a `setTimeout(0)` right after `click()`; if WebKit
       loses or truncates a file, report it with the platform owner;
     - the file name is `<notebook title> – <yyyy-mm-dd>.pdf`, sanitised: try a title of symbols only, one with `/`,
       `\`, `:` and control characters, emoji, right-to-left text, and 300 characters;
     - backups skip trashed notebooks; signed out, each notebook goes to `bridge.saveFile` once; one notebook that
       fails gives a partial result (`export.backupPartial`) while the others complete, and its file is never written.
   - **Import safety (`PDF-1`, D5, ARCH §7.7):**
     - with spies on `blobStore.put`, the doc store and the library, `corrupt.pdf`, a truncated copy of `hundred.pdf`,
       a 2,001-page file and a cancelled password prompt write nothing (no blob, `nb:` doc or library entry) and show
       `state.importError` with `state.chooseAnotherFile`; a truncated file is refused or imported whole, never in
       part;
     - the write order: item 2 says blob → library entry → asset → pages; `writePdfNotebook`
       (`src/features/pdf/import.ts`, about lines 104–168 when drafted) writes blob → doc (meta, asset, pages in
       batches) → flush → library entry. Judge it against D5 (asset before pages) and against "no partial notebook";
     - its comment at line 106 says that after a failure "the unreferenced doc and blob are collected". Test it: make
       storage fail after the first batch, and in the browser reload the page during a 300-page import; then run
       `runBlobGc` with a fake clock past its retention and grace. `src/storage/blobGc.ts` scans every stored `nb:`
       doc, so an orphan doc may keep its blob for ever, and nothing seems to delete an orphan `nb:` doc. Report what
       remains; a repeatable leak is at least minor, with its owner (B7, or a storage follow-up). Say also whether
       B11's orphan re-link (`create(existingId)`, `src/model/library.ts:259`) could later publish such a doc as a
       partial notebook;
     - several files make one notebook each, in order, in the current folder; `'b7.import'` is released after success,
       failure and Cancel; the progress toast counts pages;
     - Insert PDF after page 2 is one undo step: Undo removes every inserted page, Redo brings them back, and they
       still render after a reload; Cancel on the progress chip calls `group.cancel()` and leaves no page and no asset
       (`restoreAsset` in `insert.ts`); a read-only notebook offers neither the row nor the action;
     - a `PerformanceObserver` for `longtask` during a 300-page import and while scrolling it: report the longest
       task (the bar is none over 50 ms); first paint of `hundred.pdf` within 2.0 s, beside the note's number.
   - **Passwords (item 3):**
     - after unlocking `locked.pdf` (`LOCKED_PASSWORD` in `e2e/support/pdf.ts`), dump every IndexedDB store
       (including `derived`), localStorage, sessionStorage, prefs, device keys, the URL, the console and every error,
       and search them for the password: it is in none;
     - export that notebook once normally and once with a forced worker failure: the password is in no log, error or
       exported byte (the plan carries it to the worker, `src/features/export/protocol.ts:153-154`), and the PDF has
       no `/Encrypt`;
     - a reload asks again; a wrong password shows `state.pdfPasswordWrong`; Cancel leaves the unlock placeholder;
       text extraction skips the page until it is unlocked; the field has `autocomplete="off"`.
   - **The `'pdf'` background (item 4):**
     - the dark theme never inverts or tints PDF pixels (compare a white region of the PDF with the light theme);
     - 400 % is sharp (per-tile renders); at most 2 renders run at once; renders outside visible ±2 pages are
       cancelled; the 500-page tile pool peaks within 250 MB (your number beside the note's);
     - missing blob: without `requestBlob` the page shows `blob.availableOnline`; with a fake `requestBlob` it shows
       `blob.downloading`, then the label for each rejection `reason` (`offline`, `signedOut`, not uploaded, with and
       without a device name).
   - **Fidelity (`PDF-2`, item 9).** Export a notebook that holds every kind of content and reopen the file with pdf.js
     and pdf-lib (`inspectPdf` and `pageContentText` in `e2e/support/pdf.ts`):
     - page count, sizes and orientation, a rotated source page (`links.pdf`), a landscape page, an extended margin
       (a larger MediaBox) and a source page with a CropBox;
     - ink as grouped vector paths, with no image XObject for ink and no path object per stroke; highlighters in one
       transparency group per page, `/Multiply` α 0.48 for light paper and `/Screen` α 0.42 for dark; pencil with its
       grain holes; tape with its stored alpha;
     - images as stored bytes with the crop as a clip; templates as paths; custom templates as images; PDF backgrounds
       embedded as vector pages with their text kept;
     - typed text selectable in each of the four faces and placed where the page shows it; text that the Latin font
       subsets do not cover (`Łódź`, Greek, Cyrillic, Chinese, an emoji) rasterised at 300 dpi, never dropped;
     - Print-friendly (white paper, light-paper ink, lighter lines) and `includeLines` off; skipped items counted;
       Title, Creator and Producer; the same SHA-256 for two exports with the same clock;
     - the size budget (`<= 2×` source + `<= 180 KB` per 1,000 variable-width strokes, `<= 60 KB` uniform; pencil is
       outside it, R9): your rows for 1,000 variable and 1,000 uniform strokes beside the note's;
     - **crop pixel probe:** on blank paper, insert an image of three vertical colour bands, crop it to the middle
       band, export, render the PDF page with pdf.js in the browser and compare it with a screenshot of the page: only
       the middle band shows, inside the frame, and nothing outside it.
   - **Links and outline (item 6, `PDF-3`):**
     - finger and mouse taps on a link follow it, a pen tap never does, and nothing follows while the Lasso tool is
       active (`src/features/pdf/extension.ts:262-263` when drafted);
     - an internal link jumps to the nearest page with that `pdf.blob` and `pageIndex` and shows B4's Back pill;
     - an external link passes `isSafeLinkHref` (`links.ts:139`), then shows the chip with the host, then opens with
       `openSafeLink` (`noopener`). In a PDF of your own, `javascript:`, `data:`, `file:` and `vbscript:` links,
       mixed-case and space-padded schemes and look-alike hosts never open and never show Open; Escape closes the chip;
     - the Outlines tab shows nested entries and jumps to each.
   - **The B10 seam (R3, item 5):** compare `git show Kav-1n/b7-pdf:src/features/pdf/text.ts` with
     `git show Kav-1n/b10-search:src/features/search/sources.ts`: the value `{ v: 1, pageIndex, size, items }` at
     `['pdfText', blobHash, String(pageIndex)]`, then `{ type: 'pdfText', blobHash, pageIndex }` on
     `BroadcastChannel('nen-derived')` after the transaction commits. Boxes stay inside `size` at 0, 90, 180 and 270°;
     nothing extracts during contact (`E4`); entries are never deleted; neither side imports the other. Report any
     mismatch; it blocks the B7 and B10 pair in train 9.
   - **CSP (item 12):**
     - after `npm run build`, run `src/features/pdf/csp.test.ts` and list the chunks it scanned: its `dist/` case
       returns early when `dist/assets` is missing and scans only names matching `/pdf.*\.m?js$/i`, so confirm the
       pdf.js library chunk and the worker are among them (`grep -l '6\.5\.438' dist/assets/*`). Scan the export
       worker chunk and the font chunks with the same patterns too (pdf-lib and fontkit run there);
     - the header-CSP row (`e2e/b7-pdf.spec.ts` near line 694) imports `links.pdf`, whose fonts are not embedded, and
       asserts a render, one stroke, Prepare and no CSP violation. Item 12 (b) asks for a fixture with embedded fonts
       (`fonts.pdf` exists for this, `generate.mjs:182`), text extraction, no console error and proof that the policy
       reached the worker scripts. Run the row on both projects, read its `[B7] CSP routed` line (does it list the
       pdf.js worker and `export-*.js`?), repeat it in a probe with `fonts.pdf`, and report each gap. `'unsafe-eval'`
       appears nowhere.
   - **Strings (R6):** in a fresh profile, from the Library, import `hundred.pdf`, `locked.pdf` and `corrupt.pdf`:
     the progress toast, the password dialog and the error show real text, never a raw key (every lazy chunk that
     uses B7's keys imports `@/ui/strings/registerEditor`); every new key has `// src:` and plural forms where a count
     varies.
   - **R5 in B4's files:** Library covers and navigator thumbnails of PDF pages render; a `'pending'` render is never
     cached; the editor installs are released after the 15 s lease (`INSTALLS_LEASE_LINGER_MS`); the Insert PDF… row
     is disabled when read-only and inserts after the page whose menu was opened.
   - **Templates (item 7):** a PDF template is at most 4096 px on its longest side; the note explains the size ladder
     in `templateImporter.ts`; a locked PDF asks for its password.
   - **Item 8 audit:** the note lists each finding with its fix owner; reproduce two of them.
   - **Accessibility and layout:**
     - axe clean in light and dark themes at 320, 507, 1024 and 1366 pt on both steps of the export sheet, the
       password dialog, the import toast, the link chip and the Insert PDF… row;
     - the sheet is centred at 560 pt on regular widths and a bottom sheet below; zero horizontal overflow at 320 pt
       in portrait and landscape; every target at least 44×44 pt;
     - a keyboard-only path through the sheet (format, the appearance cards with the arrow keys, range, Prepare,
       Share or Save, Close), with focus returning to where it was;
     - VoiceOver names for every control; the progress is determinate and announced; no placeholder copy ships.
   - **Bundle (acceptance, ADR-0007):**
     - the initial-JS delta against the real base (cap `+1,024 B` gz), the editor-route delta (cap 250 KB gz) and
       what could load later;
     - pdf.js loads only on first PDF use; `@cantoo/pdf-lib` and `@pdf-lib/fontkit` appear only in the export worker
       chunk; the 13 `?inline` font chunks load only during an export: report their total size and that the precache
       stays within `check:bundle`'s 12 MB;
     - `src/features/pdf/bootGraph.test.ts` fails when a boot imports `pdfjs-dist` (failure proof).
6. Where you claim a bug, prove it: a failing input, a quoted line, a screenshot path, or a short script you ran.

## Checks to run

Start the coverage run first, in the background, since it may wait in line. It runs on a snapshot of HEAD in
`/tmp/nen-b7r/tree`, so your probe files and mutations cannot change its result. Then run the rest on the head you
review:

```bash
. scripts/env.sh && export E2E_PORT=5889 E2E_WORKERS=2 && mkdir -p /tmp/nen-b7r/tree
git archive HEAD | tar -x -C /tmp/nen-b7r/tree && ln -s "$PWD/node_modules" /tmp/nen-b7r/tree/node_modules
ln -s "$PWD/node_modules" /tmp/nen-b7r/node_modules   # lets your PDF scripts in /tmp/nen-b7r import pdf-lib
COV='timeout 2700 npx vitest run --coverage --coverage.reporter=text --maxWorkers=2'
COV="$COV --coverage.include='src/features/{pdf,export}/**' --coverage.reportsDirectory=/tmp/nen-b7r/cov"
COV="$COV src/features/pdf src/features/export"
nohup /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5889 -r /tmp/nen-b7r/tree -c "$COV" \
  > /tmp/nen-b7r/coverage.log 2>&1 &
BASE=$(git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app); echo "$BASE"
git log --oneline -1; git status --short
git merge-base --is-ancestor 4447ad2 HEAD && echo "4447ad2 is in"
git merge-base --is-ancestor 5e90a00 HEAD && echo "5e90a00 is in"
git log --merges --format='%h %p %s' "$BASE"..HEAD
for p in $(git log --merges --format='%P' "$BASE"..HEAD | awk '{print $2}'); do
  git merge-base --is-ancestor "$p" Kav1n/feat-notenoughnotes-ipad-app && echo "ok $p" || echo "NOT ON INTEGRATION $p"
done
git diff --name-only "$BASE"...HEAD
git diff --stat "$BASE"...HEAD -- package.json package-lock.json vite.config.ts scripts/csp.ts src/ui/strings/en.ts \
  src/app/services/createAppServices.ts src/features/export/index.ts src/features/export/backup \
  src/features/export/nen
git diff --stat "$BASE"...HEAD -- src/features/templates/
timeout 900 npm run typecheck
timeout 900 npm run lint
timeout 600 npx prettier --check --ignore-unknown $(git diff --name-only --diff-filter=ACMR "$BASE"...HEAD)
timeout 1800 npx vitest run --maxWorkers=2 src/features/pdf src/features/export src/features/templates \
  src/app/editor src/app/shell.test.tsx src/ui/strings scripts/catalogue-guards.test.ts
timeout 900 npm run build && npm run check:dist && npm run check:bundle
timeout 300 npx vitest run --maxWorkers=2 src/features/pdf/csp.test.ts
ls dist/assets | grep -iE 'pdf|export|woff'; grep -l '6\.5\.438' dist/assets/*
timeout 2400 node scripts/bundle-report.ts --base "$BASE" --head HEAD --out /tmp/nen-b7r/bundle
timeout 900 npm run build:e2e
timeout 1800 npx playwright test e2e/b7-pdf.spec.ts --project chromium-landscape
timeout 2400 nice -n 10 npx playwright test e2e/b7-pdf.spec.ts --project webkit-landscape
timeout 1200 npx playwright test e2e/b4-pages.spec.ts --project chromium-landscape
# the 20-page export bench from B7.md "Tests" (none was committed when this review was drafted)
uptime; timeout 1800 nice -n 10 npx vitest bench --run --project node <the bench file the note names>
```

- The diffs of the protected files and `en.ts` must be empty, and the templates diff must show only R5's files.
- ARCHITECTURE §11 and `B7.md` "Tests" ask for 75 % lines and 65 % branches per folder, while `vitest.config.ts`
  checks `src/features/**` as a whole: report the numbers for `pdf` and `export` separately (the log is
  `/tmp/nen-b7r/coverage.log`; `export/backup/**` and `export/nen/**` are not B7's). If the run has not finished
  within your time box, mark it unverified; train 9's CI stage 5 enforces the threshold.
- Run one WebKit project only. Take the `webkit-split` sheet result (the `@layout` row) from the note.

**Failure proofs.** For each row, mutate as described, run the named test file (for an E2E row, build a mutant into
`/tmp/nen-b7r/dist-e2e-mut` and serve it with a probe config), record that it fails, then `git restore`. Add at least
two mutants of your own. A row that stays green is a defect: at least major for the data-safety rows (the first six,
the worker, export and backup rows) and for the two crop rows (the coordinator's ruling).

| Requirement | Mutation | Test that must fail |
|---|---|---|
| 2,000-page cap | skip the `PDF_MAX_PAGES` check in `preflight.ts` | `pdf/import.test.ts` |
| `D5`: asset before pages | register the asset after the page batches in `writePdfNotebook` | `pdf/import.test.ts` |
| Insert is one undo step | open one history group per batch in `insert.ts` | `pdf/import.test.ts` |
| Cancelled insert leaves nothing | skip `restoreAsset()` after `group.cancel()` in `insert.ts` | `pdf/import.test.ts` |
| Import blocker released | skip `unregister()` in `withImportBlocker` (`import.ts`) | `pdf/import.test.ts` |
| Password never logged | `console.info` the password in `passwords.ts` | `pdf/import.test.ts` |
| Worker ends on cancel | skip `worker.terminate()` in `client.ts` | `export/client.test.ts`, `pdfExport.test.ts` |
| Export blocker released | skip `offBlocker()` in `ExportSheet.tsx` | `export/ui/ExportSheet.test.tsx` |
| Backup blocker released | skip `offBlocker()` in `backupExporter.ts` | `export/backupExporter.test.ts` |
| Crop is clipped | drop the `re W n` clip in `writeImageItem` | `export/pdf/build.test.ts`, crop E2E row |
| Crop is applied | make `validCrop` return the whole image | `export/pdf/build.test.ts`, crop E2E row |
| Never inverted | add `ctx.filter = 'invert(1)'` before the tile `drawImage` | `pdf/raster.test.ts`, dark E2E row |
| Pen taps never follow links | drop the `pointerType === 'pen'` test in `extension.ts` | `pdf/extension.test.ts` |
| Unsafe links never open | skip `isSafeLinkHref` in `links.ts` | `pdf/links.test.ts` |
| `E4` | enqueue the text job on the `visible` lane in `text.ts` | `pdf/text.test.ts` |
| Deterministic bytes | take the PDF dates from `Date.now()` in `build.ts` | `export/pdf/build.test.ts` |
| Install ref count | uninstall on the first release in `installEditor` | `src/app/editor/installs.test.ts` |
| `'pending'` is never cached | ignore `sawPending` in `thumbnails.ts` | `templates/thumbnails.installs.test.ts` |
| Boots stay light | add `import 'pdfjs-dist'` to `pdf/boot.ts` | `pdf/bootGraph.test.ts` |

- PDF dates have whole-second resolution, so two builds in the same second match even with `Date.now()`: the
  determinism test must pin the dates to the plan's clock, not only compare two runs.
- A row whose test file is missing (the backup row when drafted) is recorded as missing, with the R8 or "Tests" item
  it breaks.

## Output: `docs/notes/B7-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The head you reviewed, the base, the `git status --short` you found at the start, and which tree each build and
  Playwright result came from.
- The CI runs the note lists, with the head each ran on, and your light runs: each command, its exit code and the tail
  of its output.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- A **fidelity table**: property -> expected -> what the reopened PDF holds -> OK or DEFECT, and the **size table**
  (1,000 variable and 1,000 uniform strokes, yours beside the note's).
- The **failure-proof table** with a result for every row, and your own mutants.
- A **bundle table**: initial JS and editor route, base -> head -> delta (gz), the precache size with the total of the
  inline font chunks, and what could load later, from `bundle-report` and `check:bundle`.
- A **timing table**: first paint of `hundred.pdf`, the 20-page export, the longest main-thread task during a
  300-page import, scrolling and Prepare, and the 500-page pool peak, beside the note's numbers, with the `uptime`
  load of each run.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**. An import that writes after a refusal or a Cancel or publishes a partial
  notebook, any notebook change by an export, a Cancel or a backup, a partial or wrong file handed to Save, Share or
  `writeExport`, and a password stored, synced or logged are blockers. A crop row that passes against a mutant, a
  blocker or worker left running, and a UI freeze on a large notebook (a task over 200 ms) are at least major.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note, including: the
  library entry written last instead of second (item 2); `?inline` WOFF chunks instead of `?url` imports and `fetch`
  (item 9; the note's reason is fontkit 1.1.1's empty WOFF2 subsets and the offline precache); the 4096, 2896 and
  2048 px ladder for templates instead of a refusal (item 7); the history label `t('pages.insertPdf')` instead of
  `'pdf.insert'` (item 3); the password dialog and the link chip inside `ui/PdfHostUi.tsx` and `ui/PdfOverlay.tsx`
  instead of `ui/PasswordDialog.tsx` and `ui/LinkChip.tsx`.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- "Follow-ups for KNOWN_ISSUES": one line each with a proposed owner. Expected: the backup registration, `requestBlob`
  and the `[SYNC-3]` row (B11w, R8); the tape export E2E row (whichever of B7 and B3x merges second in train 9, R1);
  `selection.shareImage` with `renderSelection` (B3s and B7, R7); the pencil `bodyOnly` default (coordinator, R9);
  the item 8 audit findings with their owners; the `src/features/README.md` row that still says `?url` imports; and,
  if your probes show them, the orphan doc and blob after a failed import (B7 or storage) and lost Save files on
  WebKit (platform). Add your own.
- Mark anything you could not verify as **unverified** (real-iPad behaviour always is: first paint and export time on
  an iPad, Safari memory with 500 PDF pages, Share to Files and AirDrop, how Preview draws the blend modes, VoiceOver).

## Done means

- `docs/notes/B7-review.md` is committed alone as `docs(notes): B7 review`. After the commit, `git status --short` and
  `git diff --stat` show only the leftovers you recorded at the start, and no `__probe__` file or mutation remains.
- Every command in "Checks to run" is recorded with its exit code on the head you reviewed.
- The bundle deltas come from `bundle-report` and `check:bundle`, not from estimates.
- Every failure-proof row has a result, and at least two mutants of your own are recorded.
- Every probe, fidelity and timing row has an actual result or is marked unverified; the coverage run is recorded or
  marked unverified.

Time box: 90–120 minutes of review work (queue waits not counted). If time runs short, finish the data-safety probes,
the crop row and the failure proofs first and mark the rest unverified. Then report with `worker_done`: the verdict,
issue counts by severity, the top 3 issues in one line each, and the commit hash of the review.
