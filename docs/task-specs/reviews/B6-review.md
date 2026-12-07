# B6-review — Independent review of task B6

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **claude-sonnet-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who will
drop lecture photos and diagrams onto a notebook page, annotate over them with Apple Pencil, crop out whiteboard
margins, and paste images beside typed notes, and as the engineer who will maintain it. B6 owns the image feature layer
(`IMG-1` P0, `IMG-2` P0 + P1 z-order) across `src/features/images/**` and `src/app/editor/images/**`.

## Where you are

- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b6-images` (branch
  `Kav1n/b6-images`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows PowerShell
  5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If a port is taken, set your own (`$env:E2E_PORT = 5888`).

## Hard rules

- **Read-only** except one file: `docs/notes/B6-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): B6 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b6r\`). **Exception for probes:** to run your own tests against
  the real modules, you may create temporary test files inside the worktree (name them
  `src/features/images/__probe__*.test.ts`), run them with `npx vitest run <file>`, and delete them immediately.
  Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B6.md` (the contract, including "Coordinator rulings (2026-12-07)" `S1`..`S5` and
   `I1`..`I10` with the 10:05 `I3`/`I8` revision) and the author's note `docs/notes/B6.md`.
3. The sections the spec names: ADR-0002, ADR-0003, ADR-0004 §6.2, ADR-0005 §1, §3, §4, §7 as amended 2026-12-07,
   ADR-0006, ADR-0007 §4; ARCHITECTURE §2, §4, §5, §6.2, §6.3, §6.5, §6.6, §6.7, §7.2, §8, §9 (`D3`..`D5`,
   `E2`..`E4`), §11, §12; PRD §5.7 `IMG-1`..`IMG-2`, §5.10 `SEL-1`..`SEL-2`; `B1a.md`, `B2.md`, `B2w.md`, `B1b.md`,
   `B3.md`, `B3s.md`, `B4.md`, `B5.md`, `B11w.md`, `B12.md`, `U1.md`; `04-selection-objects.md` §1, §3, §5,
   `components.md` D2.1, `ia.md` §4.2 `S2` & `S17`, §8. Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file, tests included.

## Do

1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `S1`..`S5` and
   `I1`..`I10`, every shared-file block (`compose.ts`, `installs.ts`, `toolbarItems.ts`, `en.ts`), and every listed test
   in `B6.md`: done, partly done or missing, with file:line evidence.
3. **Defects, highest value first:** violating `D5` (writing a page image item before `notebook.registerAsset` or
   deleting a referenced blob on Undo); leaking EXIF/XMP/IPTC/GPS metadata into `BlobStore` or storing WebP instead of
   `'image/jpeg' | 'image/png'` (`I3`, `I8`); full-resolution decoding of huge `> 4096 px` photos before resize or
   ignoring non-1 EXIF orientation (`I3`); inline `<img>` insertion inside a B5 text box on paste or drop (`S3`, `I4`);
   aspect-ratio distortion on proportional corner drags (`I7`); crop mode modifying the underlying blob or missing
   2.5.7 parity (`I9`); ADR-0002 §2 boundary violations.
4. **Focus for B6.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Picker (`IMG-1`, `I6`):** multi-file pick cascades by `PASTE_OFFSET_PT` (`16 pt`) and selects the new items via
     `ctx.selection`; Cancel (`[]`) is a no-op; context-menu **Insert Image** lands at `ctx.point`; read-only (`D4`)
     blocks every write.
   - **Paste (`S2`, `S3`, `I4`):** verify B6 registers a paste source via `ctx.selection.registerPasteSource` (and
     neither wraps `edit.paste` nor attaches its own `paste` listener):
     - `⌘V` on the canvas with an image, through the native `paste` event, works in both orders of keyboard dedupe;
     - `⌘V` on a focused B5 text box places the image beside the box (`besideItemId`), ProseMirror pastes the text,
       and no inline `<img>` appears inside the box;
     - menu **Paste** with a fresh internal copy makes no `navigator.clipboard.read()` call;
     - menu **Paste** with a system image works in Chromium with clipboard permission;
     - a stale internal copy loses to a newer external image;
     - nothing to paste gives a polite announcement.
   - **Drop (`I4`):** an image dropped on `.viewport` lands at the drop point; an image dropped on a focused B5 text box
     is intercepted in the capture phase (`preventDefault` + `stopPropagation`) so no inline `<img>` appears and the
     image lands beside the box; a PDF or text drop passes through untouched.
   - **Encode & metadata strip (`I3` revised 10:05, `I8`):**
     - stored bytes are `'image/jpeg'` or `'image/png'` only (no WebP output anywhere, `JPEG_ENCODE_QUALITY = 0.9`);
     - a JPEG fixture `<= 4096 px` (orientation 1) with EXIF GPS is stored byte-for-byte after lossless strip: stored
       bytes contain no `APP1`/`Exif`, `APP13`, `COM` or GPS tag, keep the `APP2` ICC segment, and decode to the same
       pixels as the source;
     - a PNG `<= 4096 px` with `tEXt` and `eXIf` chunks loses both chunks and decodes to the same pixels;
     - a strip that yields undecodable bytes falls back to canvas re-encoding (stub the decode check);
     - opaque WebP becomes JPEG (`0.9`), WebP with alpha becomes PNG, HEIC becomes JPEG (`0.9`), and an orientation-6
       JPEG becomes an upright JPEG (`0.9`) with `px` swapped;
     - an orientation-6 photo `> 4096 px` proves the exact order of orientation and resize;
     - above `4096 px` (`6000 × 4000` -> `4096 × 2731`) a PNG stays PNG and a JPEG becomes JPEG (`0.9`);
     - prove the `HTMLImageElement` (`decode()`) retry when `createImageBitmap` rejects;
     - a corrupt file shows `state.importError` toast and writes nothing;
     - check WinCairo and Chromium results per row and peak memory and time for an `8000 × 6000` JPEG in
       `docs/notes/B6.md` (and that the header reader caps at `1 MB`).
   - **`D5`:** identical bytes produce one `BlobStore` hash; `notebook.registerAsset` runs before `page.createItem`
     inside one `history.run`; Undo removes only the item (leaving the asset registered for redo).
   - **`ItemKind` (`I7`, `I8`, `I9`):**
     - `bounds` and `hitTest` under rotation (including a `< 24 pt` thin side inflated to `MIN_IMAGE_PT` in `hitTest`);
     - `transform` clamps the uniform scale factor on proportional corner drags (never distorting aspect ratio, `I7`)
       and normalises `rot`;
     - `prepareClone` registers the asset on the target notebook before returning `CreateImageItemInput`;
     - `exportPart` returns `{ kind: 'image', sha256, mime: 'image/jpeg' | 'image/png', frame, crop }` for B7 to embed
       directly.
   - **Render and cache (`I9`, `E4`):**
     - ink and highlighter strokes draw above images, and dark paper never inverts images;
     - B4 thumbnails (`renderPageToCanvas`) show images;
     - the crop preview matches the committed render;
     - no image decode runs during active pen/finger contact (`E4`);
     - the `48 MB` `ImageBitmap` LRU cap evicts and calls `bitmap.close()` on eviction and on destroy.
   - **Missing blob (`S2` `R2g`):** `requestBlob` is called once per missing hash and again on reconnect; verify all
     three placeholder states (`blob.downloading`, `blob.availableOnline`, `blob.notUploadedYet`); no placeholder flash
     for a local hit under `250 ms`.
   - **Crop (`I9`):**
     - 8 L-bracket handles with `44×44 pt` hit targets;
     - Arrow moves `1%`, `Shift+Arrow` `5%`; the `-` / `+` steppers work;
     - `Reset crop` restores full frame;
     - `Cancel` or `Escape` writes nothing; `Done` commits in one `history.run` step and leaves the stored blob
       untouched;
     - `pointercancel` or a palm reclassification restores the pre-drag `draftCrop` (`E2`, `E3`);
     - turning read-only exits crop mode;
     - `image.crop` uses icon `crop` (never `scissors`).
   - **Z-order (`I5`):** the `"Bring forward"` and `"Send backward"` rows appear in B3s's bar More menu only for
     image-only selections (no floating z-order pill); each is one history step; neither binds `[` or `]`.
   - **Accessibility and scope (`S5`, `I2`):**
     - axe clean in light and dark themes at `320`, `507`, `1024` and `1366 pt`;
     - VoiceOver names from the string catalog;
     - all interactive targets `>= 44×44 pt`;
     - nothing edited outside the allowed paths and B6's marked blocks;
     - no package added to `package.json`.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B6-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad iPadOS Photos HEIC picker handover and Safari WebKit
  HEIC decode on hardware always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
