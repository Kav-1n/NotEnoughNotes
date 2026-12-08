# B10-review — Independent review of task B10

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-neon (high)**, a different model family on purpose. Today is the date in your brief. Review as the student
who types a lecture word into Library search across a large library and expects the notebook, the typed note, the PDF
page and the handwritten line; who opts in to the handwriting model on campus Wi-Fi, cancels half-way when the bus
leaves, finishes at home and later removes it to free space; who presses `⌘F` and `⌘G` in a 300-page notebook; and who
lassoes a paragraph, converts it to text and expects one Undo to bring the ink back; and as the engineer who will
maintain it. B10 owns search, handwriting recognition and Convert to Text: `SRCH-1`, `SRCH-2` and `SEL-3` (all P0)
across `src/features/search/**`, `src/features/recognition/**`, `src/app/editor/search/**`,
`src/workers/{search,recognition}.ts`, `scripts/fetch-models.ts` and `scripts/models.lock.json`.
Data safety comes first: recognition stays opt-in and on the device, and no download, cancel, removal, failed download,
index rebuild or recognition write may change a note.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b10-search` (branch
  `Kav-1n/b10-search`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app` (expected `0eabeb1`, merge train 7; if it differs,
  say so at the top of the review). The change under review is `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- First record `git log --oneline -1` and `git status --short`. Files the author left uncommitted are findings to
  report; never commit, move or delete them.
- `node_modules` is installed, and so are the git-ignored model files: `public/models/trocr-small-handwritten/`,
  `public/ort/` and the SHA-verified cache `~/.cache/NotEnoughNotes/models/`. Start every shell with
  `. scripts/env.sh` from the worktree root. Use the port in your brief (`E2E_PORT`, `5891` for B10),
  `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. WebKit only
  where Safari behaviour matters (the offline reload, the model worker), under `nice -n 10`.
- **Queue no full CI.** Merge train 9 runs the full CI and is B10's merge gate. You run the light checks in "Checks to
  run" and one coverage run through the queue.

## Hard rules

- **Read-only** except one file: `docs/notes/B10-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): B10 review`.
- Probe scripts, probe Playwright configs, screenshots, corrupt model copies and mutant builds go in `/tmp/nen-b10r/`.
  A probe Playwright config may import `playwright.config.ts` and change only `testDir`, `testMatch`, `outputDir` and
  `webServer` (to serve a mutant build).
- **Exception for probes:** to run your own tests against the real modules, you may create temporary test files inside
  the worktree (name them `src/features/search/__probe__*.test.ts` and `src/features/recognition/__probe__*.test.ts`),
  run them with `npx vitest run --maxWorkers=2 <file>`, and delete them immediately.
- **Exception for failure proofs:** you may change one tracked source file at a time, and only a file with no
  uncommitted changes. Run the one test file that should fail, then `git restore <file>` and check that
  `git diff --stat` is empty before the next mutation. Never commit a mutation. Never build `dist/` or `dist-e2e/`
  from a mutated tree: a mutant E2E build goes to `/tmp/nen-b10r/dist-e2e-mut` with
  `npx vite build --mode e2e --outDir /tmp/nen-b10r/dist-e2e-mut --emptyOutDir`, and you restore the file as soon as
  the build ends.
- Never run `npm run fetch:models -- --update` (it re-pins the lock). Never corrupt, move or delete the model cache or
  `public/models/`; make corrupt copies in `/tmp/nen-b10r/`. Delete nothing of the author's.
- Before you commit, `git status --short` must show nothing but your review file and the leftovers you recorded first.
- No logins, no deploys, no network services that need accounts, no paid APIs. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B10.md` (the contract, including "Coordinator rulings (2026-12-08)" `R1`..`R16`,
   which override the text below them) and the author's note `docs/notes/B10.md`.
3. The coordinator's replies to the author, all binding: `/tmp/coordmsg/reply-b10-e2e.txt`,
   `/tmp/coordmsg/reply-b10-convert-tests.md`, `/tmp/coordmsg/reply-b10-device-test.md` and
   `/tmp/coordmsg/post-t6-b10.final.md`.
4. The sections the spec names: PRD §5.10 (`SRCH-1`, `SRCH-2`), §5.4 (`SEL-3`), §5.16 (`SET-2`, HWR row), §7.1..§7.5;
   ADR-0005 §1, §5, §6, §10 (as amended 2026-12-08); ADR-0003 §5 (`derived`, `search`); ADR-0006 §5; ADR-0002 §2
   (`boot.ts`); ARCHITECTURE §2, §4 (lanes, `E4`), §5 (step 4 as amended, step 7), §6.5..§6.7, §6.9, §7.9, §7.11,
   §8, §9, §11, §12, §13; `B3s.md` (bar hooks), `B5.md` (public exports, Seams), `B9.md` (provider seam, routes),
   `B12.md` item 6, `B13.md` R5, `B14.md` (`nen-models`, idle), `B1b.md`, `B7.md` item 5, `reviews/B4-fix.md`
   ruling 7, `P1.md` slice A and its fix round; `07-search.md`, `11-settings.md` §2.6, `04-selection-objects.md`
   (Convert to Text), `components.md`, `ia.md` §8; the mockups `library.html?state=search`, `editor.html?state=find`
   and `settings.html`. Accepted ADRs and rulings are binding.
5. The diff. Read every changed file, tests included.

## What to check

1. **CI:** do not run the full CI yourself. Merge train 9's full CI is B10's merge gate, so a missing per-branch full
   CI, or a note line such as "full CI: replaced by the train 9 CI (coordinator)", is **not a finding**. Record the
   runs the note lists with the head each ran on, and add your own light runs on the head you review. The model cases
   must run and pass, not skip (R6): the model files are present in this worktree.
2. **Deliverables:** check every numbered deliverable (1..13), every acceptance checkbox, every ruling `R1`..`R16` and
   the hand-off extras: done, partly done or missing, with file:line evidence.
   - The marked blocks: compose `// region B10` moved to just after `// endregion B4` (R1);
     `src/app/editor/installs.ts`; `toolbarItems.ts` (`extra` only); `src/app/services/types.ts` and
     `device/keys.ts`; the three blocks in `src/test/services.ts`; `src/app/slots/index.tsx`; `en.ts` with a
     `// src:` comment per key; region B10 at the end of `editorStrings` in `src/ui/strings/editor.ts` (R14).
   - The blocks that stay empty: `EngineStrings`, `DeviceSettings`, `deviceSettingsAdapter.ts`, `engineStrings.ts`
     and the primary map.
   - The named exceptions and nothing more: the one `package.json` script `fetch:models` (no dependency, lockfile
     unchanged); the announce effect's early return in `src/app/library/index.tsx` with its test (R13); the editor
     branch of `find.open` in `src/app/keyboard/appActions.ts` inside `// region B10` with tests in
     `appActions.test.ts` (R8); `vite.config.ts` `resolve.conditions` with its reason in the note (R15); the three
     `en.ts` values (`search.hwrOptInPrompt`, `settings.hwrPrivacyNote`, `settings.hwrDownload`) and the three
     `ia.md` §8 rows changed in **one** commit (R7; `git log -p` shows both in the same commit).
   - The files the coordinator allowed (item 4): `e2e/b3s-selection.spec.ts`, `e2e/b3s-selection-fix.spec.ts` and
     `src/app/services/device/device.test.ts`.
   - `git diff --name-only <base>...HEAD` against "Allowed paths" plus these exceptions: any other file is a finding.
   - Every test listed in `B10.md` "Tests" exists. `e2e/b10-search.spec.ts`, `e2e/fixtures/search/**` (each under
     1 MB, own work, never model files), helpers in `e2e/support/`, the TrOCR entry in `THIRD_PARTY_LICENSES.md` and
     `docs/notes/B10.md` are **committed**. When this review was drafted (HEAD `180b5b5`, 20:29 UTC), the spec file
     and the note did not exist yet, the fixture and `e2e/support/handwriting.ts` were untracked, and
     `THIRD_PARTY_LICENSES.md` still said the entry "will be added … by task B10".
3. **Defects, highest value first:**
   - any change to a note by search or recognition (compare `exportState` before and after; recognition writes only
     `derived` rows and the `search` store);
   - any request before opt-in, to another origin, once the model is cached, or while offline;
   - a model or ORT byte stored or used before its SHA-256 is checked;
   - anything left after Remove or Cancel: entries in the `nen-models` cache, the device key `'recognition.model'`,
     `hwr` rows in `derived`, `hwr` text in the index, or Handwriting hits. This includes the swallowed failures in
     `src/features/recognition/runtime.ts` `remove()` (lines 501–504 when drafted: `deleteModel`, `device.set`,
     `clearHandwriting` and `search?.clearHandwriting()`, each with `.catch(() => undefined)`);
   - Convert to Text that takes more than one undo step, loses or reorders ink, or edits a read-only notebook;
   - extraction, recognition or persistence during pen contact (`E4`), a main-thread long task over 50 ms, or a missed
     budget (query p95 `<= 150 ms` over 10,000 pages; `<= 4 ms` p95 main-thread time per recognised line);
   - a `boot.ts`, its static imports or compose region B10 that reaches `minisearch`, `onnxruntime-web` or non-boot
     B10 code; initial JS more than `+1,024 B` gz over the base;
   - edits outside the allowed paths, the marked blocks and the named or allowed exceptions.
4. **Coordinator rulings (check each):**
   - **`reply-b10-e2e.txt` point 1:** `[SRCH-2]` is tested through the Library banner's Download, the Convert offer's
     progress and Cancel, and Remove through `services.recognition.remove()` on `__nen`. `RecognitionCard.test.tsx`
     covers the card's states and its Remove dialog (confirm, cancel and focus return). The note's follow-ups hold the
     Settings-card E2E with its steps (Settings, Handwriting recognition card: download, progress, Cancel, Remove
     dialog). The coordinator assigns it after B10 and B13 have both landed, so its absence is **not a finding**; the
     branch must not merge B13's branch for it.
   - **`reply-b10-e2e.txt` point 2:** a true offline reload on `chromium-landscape` and an online-reload-then-offline
     check on `webkit-landscape`. On both, the spec asserts that no request reaches the model or worker URLs after
     going offline (counted with `page.route` or a request listener). The note records the true offline reload on
     WebKit as unverified for H1.
   - **`reply-b10-convert-tests.md`:** `e2e/b3s-selection.spec.ts` (lines 78-82 of the base) keeps the `[SEL-3]` tag
     and asserts that the action is registered and the Convert to text button shows for selected writing ink, and, if
     cheap, that it is absent or disabled with no writing strokes. `e2e/b3s-selection-fix.spec.ts` (lines 288-297)
     drops `registerFakeAction`, clicks the real button and expects the Convert sheet without a model
     (`recognition.convertNeedsModel` and the download button); Cancel closes it and the stroke count is unchanged.
     Nothing else outside B10's paths changed for this, the note names both files as allowed exceptions, and each spec
     passes run alone on `chromium-landscape`.
   - **`reply-b10-device-test.md`:** in `src/app/services/device/device.test.ts`, `FILLED_OWNER_BLOCKS` holds both
     `'B10'` and `'B12'`, the comment names both, and the expected keys run `'recognition.model'`, then
     `'palm.fingerDrawTipShown'`, then `'diagnostics.hud'`. The note lists the file as a merge-conflict exception, and
     it passes run alone. `editor.ts` keeps every region of the base and adds region B10.
   - **`post-t6-b10.final.md`:** `4447ad2` is an ancestor of HEAD; the `import()` form in
     `src/app/services/createAppServices.ts` is kept (`git diff <base>...HEAD -- <file>` is empty); tests import
     `runBlobGc` from `@/storage/blobGc` (the repoint table is `docs/notes/P1.md:270-284`); every pixel probe counts
     only ink-dark pixels or uses blank paper, because ruled paper is the default template.
   - Every merge in `git log --merges <base>..HEAD` has an integration commit as its second parent.
5. **Focus for B10.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Opt-in, own origin, verified bytes (`SRCH-2`, ADR-0005 §6, R5):**
     - a fresh profile that opens the Library, searches, opens a notebook and lassoes ink makes **zero** requests to
       `/models/` or `/ort/` (request listener); no model or ORT URL is in the precache (`extractPrecacheUrlsFromSw`
       in `scripts/check-bundle.ts` on `dist/sw.js`);
     - every model and ORT URL is same-origin under `<BASE_URL>models/` and `<BASE_URL>ort/1.31.1/`;
       `grep -rn huggingface dist/ src/` finds nothing (only `scripts/fetch-models.ts` names the hub);
     - with `page.route`, serve a part with one flipped byte, a truncated part, a `404`, a `200` HTML page and a
       dropped connection: each stores nothing in `nen-models`, keeps the device key `null`, shows
       `recognition.downloadFailed` and releases the idle blocker `'b10.download'`; no unverified byte reaches
       `InferenceSession.create`;
     - **Cancel** at about 10 %, 50 % and in the last part: the cache holds no B10 entry, the key stays `null`, the
       blocker is released, and a later download starts clean and succeeds;
     - **service-worker race:** `vite.config.ts:267-270` sends same-origin `/models/` and `/ort/` requests to a
       CacheFirst route in `nen-models`, the cache B10 writes. On a page the service worker controls (reload once;
       `clientsClaim` is false), list the cache keys right after a Cancel and after a failed download, and again 5 s
       later: no entry may appear behind B10's back. If one does, name the owner (B10 `models.ts` or B14's route);
     - **Remove** clears the cache, the key, the `hwr` rows in `derived`, the `hwr` field in the index and the
       Handwriting hits; the result holds after a reload and in a second tab; Remove also works while recognition runs
       (the `wasRecognizing` path near `runtime.ts:404`);
     - make the clears in `remove()` fail (D7 failing storage, or a probe whose `clearHandwriting` rejects): Remove
       must not report success while files, the key, `hwr` rows or hits remain, unless the leftover is retried at the
       next start. A silent leftover is at least major;
     - an interrupted Remove (reload between its steps) and model files deleted behind the key: the card and the
       banner show `recognition.modelMissing`, and nothing throws;
     - offline (ruling point 2): a cached model recognises a written fixture word with zero requests on
       `chromium-landscape`, and the WebKit online-then-offline check passes;
     - under the header CSP (`scripts/csp.ts`), the ORT `.mjs` and wasm load from `/ort/1.31.1/` and `cspViolations()`
       stays empty;
     - the recognition worker sets `numThreads = 1` and `proxy = false` (`ort.ts`), creates sessions only from verified
       bytes, and ends after `RECOGNITION_IDLE_MS` (60 s) idle; the next recognition starts it again.
   - **Model files, licence and size (item 8, R6, R7):**
     - `scripts/models.lock.json` pins revision `02bea33ca09a70e2e2d91140a7e6e1a729606a5b` and ORT `1.31.1`, all MIT;
       the `sha256sum` of each part, and of each whole file (`cat` its parts), matches the lock and
       `src/features/recognition/manifest.ts`; no part is over `PART_BYTES` (20,000,000 B);
     - `npm run fetch:models -- --check` reports no drift without network; `npm run fetch:models` copies from the cache
       and downloads nothing (if it starts a download, stop it and record that);
     - **size:** the manifest totals 82,984,037 B, which `ui/format.ts` shows as "83 MB" (SI megabytes), while R7,
       ia.md S18, ADR-0005 §6 and the PRD say "≈ 76 MB". Check that every size in the UI comes from the manifest
       `{size}` and that the note explains the gap (the 4.5 MB `tokenizer.json`, MB against MiB). Outdated doc text is a
       coordinator follow-up, not a B10 defect;
     - the R6 skip guard: a copy of a model case under `/tmp/nen-b10r/` (probe config `testDir`) whose model folder
       points at a missing path skips with the hint "run npm run fetch:models" and never fails (R6 overrides the
       spec's older "fail with that hint");
     - `THIRD_PARTY_LICENSES.md` names the TrOCR weights (source, revision, licence) and onnxruntime-web. The model card
       says the weights were fine-tuned on the IAM Handwriting Database: report whether the note records that
       provenance, as a question for the coordinator, not a defect;
     - nothing over 1 MB is committed: `git rev-list --objects <base>..HEAD | git cat-file --batch-check=` with
       `'%(objecttype) %(objectsize) %(rest)'` piped to `awk '$1=="blob" && $2>1048576'` prints nothing, and
       `git ls-files | grep -E '\.(onnx|wasm)$'` prints nothing;
     - after `npm run build`, `dist/assets/` holds no `.wasm`, the precache stays within `check:bundle`'s 12 MB raw
       budget, and the bundle-report module lists show what the global R15 condition changed.
   - **Search quality (items 2, 3 and 5; R3):**
     - `processText` on `É`, `ﬁ`, `İstanbul`, `Straße`, Greek, Chinese and Japanese with and without `Intl.Segmenter`,
       Arabic and Hebrew, emoji, a 200-character token and empty input: total, idempotent, never throws;
     - prefix matching; fuzzy only at 4+ characters (`fuzzyFor`); AND, then OR with `partial`; `#tag` (an unknown tag
       finds nothing); boosts title 3, tags 2, text 1; a trashed notebook is hidden and found again after restore;
     - sources: typed text from B5 boxes (the structural `textFragment` walk), `pdfText` v1 records and their
       `nen-derived` message, `hwr` rows; folders are not indexed (R3); malformed seam values are ignored, never thrown;
     - the results UI: filter pills with counts, groups per notebook, `<mark>` in snippets, `<bdi>` around titles, the
       page badge and source pill, and a tap that opens `#/n/<id>?page=<pageId>` with the hit revealed;
     - the B7 seam: compare `git show Kav-1n/b10-search:src/features/search/sources.ts` with
       `git show Kav-1n/b7-pdf:src/features/pdf/text.ts` (`{ v: 1, pageIndex, size, items }` at
       `['pdfText', blobHash, String(pageIndex)]`, then `{ type: 'pdfText', blobHash, pageIndex }` after the put).
       Report any mismatch; it blocks the B7 and B10 pair in train 9.
   - **Speed and idle lanes (`E4`, ARCH §4, §7.9):**
     - run both benches with `uptime` before each, and put your numbers beside the note's;
     - hold a pen contact for 5 s while the indexer and recognition have work queued: nothing extracts, recognises or
       persists until contact ends (`INDEX_DEBOUNCE_MS` 2 s, the first pass after `recovered()`, `quiet(2000)`);
     - a `PerformanceObserver` for `longtask` while you type 30 characters into Library search and while a 300-page
       notebook re-indexes: no main-thread task over 50 ms.
   - **Persistence, lock and worker (item 4, R4):** the record shape and the rebuild cases (corrupt, old version,
     `modified` newer); search from memory while storage fails (D7); one holder of the Web Lock `'nen-index'` across two
     tabs, the follower takes over when the holder closes, and only the holder writes; without `navigator.locks` two
     tabs never both write; kill the search worker once (it restarts and drops stale replies) and twice (the in-process
     fallback).
   - **Find bar (item 6; R8, R10, R13; B12):**
     - `⌘F` opens the find bar in the editor through R8 and the Library's `⌘F` is unchanged; `⌘G` and `⇧⌘G` wrap and
       follow `inEditable`; the shortcut overlay lists only those two new chords;
     - Escape closes the bar only while its field has focus, focus returns where it was, and B12's Escape chain (rule 3)
       still holds;
     - highlights line up at 50 %, 100 % and 400 % zoom and after scrolling; the current match has the 2.2 px frame;
       the overlay has `pointer-events: none`; Reduced Motion removes the scroll animation;
     - one announcement per result change (R13); the previous-match icon is `chevron-up` (R10); every target is at
       least 44×44 pt.
   - **Convert to Text (item 12, R12, `SEL-3`):**
     - offered only for selections with writing strokes; disabled when read-only or busy; not offered for highlighter-,
       shape- or text-only selections;
     - without a model, the popover or sheet offers the download; offline it shows `recognition.downloadOffline` and
       sends nothing;
     - one `ctx.pages.edit`: the box sits at the ink bounds with `rot: 0`, is built with `buildTextContent` and
       `parseTextDefaults`, has `autoWidth: false`, and ends selected;
     - one Undo restores the same stroke ids and bytes and Redo brings the box back; a mixed selection keeps its
       non-writing items; a `null` result shows `convertFailed`, an empty one `nothingToConvert`, and the idle blocker
       `'b10.convert'` is released every time.
   - **Settings card and slots (item 11; R9, R11):** the `RecognitionCard.test.tsx` states and the Remove dialog;
     `'settings.recognition'` is declared once, in B10's `SlotMap` block (R9; train 9 already declares it in B13's
     block, so the duplicate is a train merge item, not a B10 defect); nothing imports `src/app/settings/**`; no engine
     edit (R11).
   - **Accessibility and layout:**
     - axe clean in light and dark themes at 320, 507, 1024 and 1366 pt on the results (hits, empty, partial,
       indexing), the opt-in banner, the find bar, the Convert popover and sheet, and the recognition card;
     - a keyboard-only path from the search field through the pills and rows into the note, and the find bar's tab
       order;
     - VoiceOver names: each result row is a link that names the title, the source and the page;
     - every target at least 44×44 pt; zero horizontal overflow at 320 pt in portrait and landscape; `<mark>` text at
       least 4.5:1 and the current-match frame at least 3:1 in both themes;
     - every new key sits where R14 says (keys the Library entry renders in `en.ts`, lazy-only keys in `editor.ts`),
       has `// src:`, uses plural forms where a count varies, and no placeholder copy ships.
   - **Bundle (acceptance, ADR-0007):**
     - the initial-JS delta against the real base (an earlier author report gave `+0.80 KB` over `4447ad2`; measure
       over `0eabeb1`), the editor-route delta, and what could load later;
     - `minisearch` appears only in the search worker chunk or its in-process fallback, and `onnxruntime-web` only in
       the recognition worker chunk;
     - the source-scan tests in `search/boot.test.ts` and `recognition/boot.test.ts` fail when a boot imports
       `minisearch` or `onnxruntime-web` (failure proofs).
6. Where you claim a bug, prove it: a failing input, a quoted line, a screenshot path, or a short script you ran.

## Checks to run

Start the coverage run first, in the background, since it may wait in line. It runs on a snapshot of HEAD in
`/tmp/nen-b10r/tree`, so your probe files and mutations cannot change its result. Then run the rest on the head you
review:

```bash
. scripts/env.sh && export E2E_PORT=5891 E2E_WORKERS=2 && mkdir -p /tmp/nen-b10r/tree
git archive HEAD | tar -x -C /tmp/nen-b10r/tree && ln -s "$PWD/node_modules" /tmp/nen-b10r/tree/node_modules
COV='timeout 2700 npx vitest run --coverage --coverage.reporter=text --maxWorkers=2'
COV="$COV --coverage.include='src/features/{search,recognition}/**' --coverage.reportsDirectory=/tmp/nen-b10r/cov"
COV="$COV src/features/search src/features/recognition"
nohup /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5891 -r /tmp/nen-b10r/tree -c "$COV" \
  > /tmp/nen-b10r/coverage.log 2>&1 &
BASE=$(git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app); echo "$BASE"
git log --oneline -1; git status --short
git merge-base --is-ancestor 4447ad2 HEAD && echo "4447ad2 is in"
git log --merges --format='%h %p %s' "$BASE"..HEAD
git diff --name-only "$BASE"...HEAD
timeout 900 npm run typecheck
timeout 900 npm run lint
timeout 600 npx prettier --check --ignore-unknown $(git diff --name-only --diff-filter=ACMR "$BASE"...HEAD)
timeout 1800 npx vitest run --maxWorkers=2 src/features/search src/features/recognition src/app/library \
  src/app/keyboard src/app/services src/app/editor src/ui/strings scripts/fetch-models.test.ts \
  scripts/catalogue-guards.test.ts
timeout 600 npm run fetch:models -- --check
timeout 900 npm run fetch:models
timeout 900 npm run build && npm run check:dist && npm run check:bundle
timeout 2400 node scripts/bundle-report.ts --base "$BASE" --head HEAD --out /tmp/nen-b10r/bundle
timeout 900 npm run build:e2e
timeout 1800 npx playwright test e2e/b10-search.spec.ts --project chromium-landscape
timeout 2400 nice -n 10 npx playwright test e2e/b10-search.spec.ts --project webkit-landscape
timeout 900 npx playwright test e2e/b3s-selection.spec.ts --project chromium-landscape
timeout 900 npx playwright test e2e/b3s-selection-fix.spec.ts --project chromium-landscape
uptime; timeout 1800 nice -n 10 npx vitest bench --run --project node src/features/search/core.bench.ts
uptime; timeout 1800 nice -n 10 npx vitest bench --run --project node src/features/recognition/idle.bench.ts
```

- ARCHITECTURE §11 and `B10.md` "Tests" ask for 75 % lines and 65 % branches per folder, while `vitest.config.ts`
  checks `src/features/**` as a whole: report the numbers for `search` and `recognition` separately (the log is
  `/tmp/nen-b10r/coverage.log`). If the run has not finished within your time box, mark it unverified; train 9's CI
  stage 5 enforces the threshold.
- Run one WebKit project only. Take the `webkit-split` find-bar result from the note.

**Failure proofs.** For each row, mutate as described, run the named test file (for an E2E row, build a mutant into
`/tmp/nen-b10r/dist-e2e-mut` and serve it with a probe config), record that it fails, then `git restore`. Add at least
two mutants of your own. A row that stays green is a defect, at least major for the data-safety rows (the first four
and own origin).

| Requirement | Mutation | Test that must fail |
|---|---|---|
| SHA-256 checked before store | skip the hash compare in `models.ts` | `recognition/models.test.ts` |
| Cancel and failure clean-up | skip the cache deletes on cancel or failure | `recognition/models.test.ts` |
| Remove clears everything | drop one clear in `runtime.ts` `remove()` | `recognition/runtime.test.ts` |
| Remove reaches the index | skip `clearHwr` or its broadcast in `indexer.ts` | `search/indexer.test.ts` |
| Trashed notebooks never match | drop the `state.trashed` filter in `core.ts` | `search/core.test.ts` |
| Fuzzy only at 4+ characters | make `fuzzyFor` fuzzy at every length | `search/core.test.ts` |
| `E4` | ignore pen contact in the indexer or the idle loop | `search/indexer.test.ts`, `recognition/idle.test.ts` |
| Convert is one undo step | split it into two `pages.edit` calls | `recognition/convert.test.ts` |
| Own origin only | build one model URL with an absolute `https://` origin | `recognition/models.test.ts` |
| Boots stay light | add `import 'minisearch'` to `search/boot.ts` | `search/boot.test.ts` |
| R8 `⌘F` in the editor | drop the editor branch in `appActions.ts` | `src/app/keyboard/appActions.test.ts` |
| R13 one announcement | drop the early return in `library/index.tsx` | `src/app/library/searchAnnounce.test.tsx` |
| Model-file guard | accept a SHA or size mismatch in `fetch-models.ts` | `scripts/fetch-models.test.ts` |

## Output: `docs/notes/B10-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The head you reviewed, the base, and the `git status --short` you found at the start.
- The CI runs the note lists, with the head each ran on, and your light runs: each command, its exit code and the tail
  of its output.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- The **failure-proof table** with a result for every row, and your own mutants.
- A **bundle table**: initial JS and editor route, base -> head -> delta (gz), the precache size, and what could load
  later, from `bundle-report` and `check:bundle`.
- A **bench table**: your query p95 at 1,000 and 10,000 pages and your per-line time beside the note's, with the
  `uptime` load of each run.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**. A note changed by search or recognition, a request before opt-in or to
  another origin, or a model byte used before its hash is checked is a blocker; anything left after Remove or Cancel
  is at least major.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- "Follow-ups for KNOWN_ISSUES": one line each with a proposed owner. Expected: the Settings-card E2E (coordinator,
  after B10 and B13 land), B5 `plainTextOf`, B1b `setInkLabel`, B4 result thumbnails, the model size in the docs
  (≈ 76 MB against the manifest's 83 MB) and the train 9 merge items (the duplicate `'settings.recognition'`
  declaration; `fetch:models` before the train CI). Add your own.
- Mark anything you could not verify as **unverified** (real-iPad behaviour always is: per-line recognition time on an
  iPad, Safari memory with the model loaded, eviction of `nen-models`, the true offline reload on WebKit, VoiceOver).

## Done means

- `docs/notes/B10-review.md` is committed alone as `docs(notes): B10 review`. After the commit, `git status --short`
  shows only the leftovers you recorded at the start, `git diff --stat` is empty, and no `__probe__` file or mutation
  remains.
- Every command in "Checks to run" is recorded with its exit code on the head you reviewed.
- The bundle deltas come from `bundle-report` and `check:bundle`, not from estimates.
- Every failure-proof row has a result, and at least two mutants of your own are recorded.
- Every probe row has an actual result or is marked unverified; the coverage run is recorded or marked unverified.

Time box: 90–120 minutes of review work (queue waits not counted). Then report with `worker_done`: the verdict, issue
counts by severity, the top 3 issues in one line each, and the commit hash of the review.
