# T14t-review — Independent review of T14t (test hygiene for train 14)

- **Verdict:** **FIX NEEDED** (`0` blocker, `3` major, `1` minor, `2` nit)
- **Reviewed range:** `1590bcc3..6f84c0c6` (`Kav-1n/t14-tests`, 6 commits, 16 files)
- **Builder:** Claude Sonnet | **Reviewer:** Gemini 4 Carbon (`2026-12-10` UTC)
- **Train 14 merge-tree:** `git merge-tree --write-tree 8c1d5f4b 6f84c0c6` -> **clean (`rc=0`)**, tree
  `a5c4c2157899355e931799ba184ba8a566e364b8`

---

## Findings

### 1. major — `SEC-7` page-error allowance regex never matches Playwright WebKit's rejoined `pageerror` string, and `T14t.md:48` misflags `b11w`'s intentional regex

- **Where:** `e2e/s1-security.spec.ts:1034-1036`, `docs/notes/T14t.md:34`, `docs/notes/T14t.md:48`.
- **Problem:** WebKit logs a navigation-cancelled script/worker fetch as a JavaScript console error (`level === "error"`,
  `source === "javascript"`):
  `"Cannot load http://localhost:<port>/assets/thumbs-<hash>.js due to access control checks."`
  Playwright 1.65.2 converts that into a `pageerror` via `splitErrorMessage`
  (`node_modules/playwright-core/lib/coreBundle.js:9628-9634`, called in `_onConsoleMessage` at `:49022-49041`), which
  splits at the **first** `:` (the `:` in `http://`) and slices from `separationIdx + 2`, setting
  `err.name = "Cannot load http"` and
  `err.message = "/localhost:<port>/assets/thumbs-<hash>.js due to access control checks."` (dropping the first `/`).
  `e2e/support/test.ts:118-119` then formats `${err.name}: ${err.message}`, so `allowPageError` predicates receive
  `"Cannot load http: /localhost:<port>/assets/thumbs-<hash>.js due to access control checks."` with a space after
  `http:` and one slash. T14t's regex
  (`/Cannot load http:\/\/localhost:\d+\/assets\/thumbs-[\w-]+\.js due to access control checks\.?$/`) requires
  `http://localhost` and evaluates to `false` on that string, so it will never suppress the flake when it occurs.
  Conversely, `NAVIGATION_CANCELLED_LOAD` in `e2e/b11w-sync-status.spec.ts:213-214` has `http: \/+localhost` on purpose
  and does match, so the open issue in `docs/notes/T14t.md:48` is a false alarm.
  (Checked the other allowance added by T14t at `e2e/d4d-contrast.spec.ts:550-552`: it uses `allowConsoleError`, where
  `e2e/support/test.ts:110-116` passes `msg.text()` unchanged, and matches the exact train-13 CI failure text
  `"[keymap] load failed TypeError: Cannot destructure property 'installAppKeyboard' from null or undefined value"` from
  `train13-20261210-085436.log:3481`.)
- **Fix:** Replace `e2e/s1-security.spec.ts:1034-1036` with
  `/^Cannot load http: \/+localhost:\d+\/assets\/thumbs-[\w.-]+\.js due to access control checks\.?$/` (with a brief
  comment noting Playwright WebKit's `splitErrorMessage` `http: /localhost` split), update `docs/notes/T14t.md:34`, and
  remove the false-alarm open issue at `docs/notes/T14t.md:48`.

### 2. major — `hf2-ink-sharpness.spec.ts` leaves the actual Ticket 204 `chromium-landscape` Step 3 `penLockoutMs` race unfixed and runs repeats on the wrong project

- **Where:** `e2e/hf2-ink-sharpness.spec.ts:585-599` (and `:99-105`), `docs/notes/T14t.md:35`.
- **Problem:** `docs/notes/T14t.md:35` states `"Original message unknown"` and records `10/10` repeats on
  `webkit-landscape`. However, both recorded CI failures of `hf2-ink-sharpness.spec.ts:497` (`:500` at head) occurred on
  **`chromium-landscape`** (Release 1 RC B ticket 183, `docs/CHECKPOINTS.md:1066`, and Release 3 pre-RC ticket 204,
  `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/rc-hf6-b-20261210-014554.log:91-109`). Ticket 204's log shows
  the test did not fail in Step 1 (`waitForSettledTiles`, `:517`); it timed out after 15 s at **Step 3** (`:595` at
  base, `:598` at head:
  `expect.poll(async () => Math.abs(((await editorViewport(page))?.topPt ?? 0) - beforeTop)).toBeGreaterThan(5)` with
  `Received: 0`). Step 3's comment (`:585`: `"two-finger pan avoids the post-pen single-finger palm window"`) conflates
  the 1500 ms pen window with the **300 ms `penLockoutMs`**: immediately before Step 3, `measureWetVsCommitted`
  (`:375-468`, called at `:568`) dispatches a `pointerType: 'pen'` `pointerup` with `timeStamp = endStamp`, which sets
  `penBusyUntil = Math.max(penBusyUntil, endStamp + 300)` (`src/engine/input/router.ts:444`). While
  `e.t < penBusyUntil`, `router.ts:667` (`if (penDownCount > 0 || e.t < penBusyUntil) return c; // pen lockout`) ignores
  **every** touch contact, including two-finger pans. When `setTimeout(8)` has little drift and Chromium completes both
  `waitTwoFrames` + `140×48` clip screenshots in under `300 ms` from `endStamp`, `fingerDrag` at `:587` dispatches
  `pointerdown` with `e.t = performance.now() < penBusyUntil`, both fingers are ignored, and `topPt` stays at
  `beforeTop` (`0`). Keeping the `waitForSettledTiles` poll at `:99-105` is good, but Step 3 still races `penBusyUntil`.
- **Fix:** Wait past `penLockoutMs` (`300 ms` after `measureWetVsCommitted`'s `endStamp` / pen lift) before `fingerDrag`
  at `e2e/hf2-ink-sharpness.spec.ts:586` (e.g. return `endStamp` from `measureWetVsCommitted` and poll
  `await expect.poll(() => page.evaluate(() => performance.now())).toBeGreaterThan(endStamp + 320)`, or wait 350 ms as
  `gestures-touch.spec.ts:179` `settlePen` does, with a comment citing `router.ts:444,667`), fix the comment at `:585`,
  prove it with queued `--repeat-each=5` runs on **`chromium-landscape`**, and update `docs/notes/T14t.md:35`.

### 3. major — `hf4d-pen-window.spec.ts` Step 5 settle poll reads debounced `snapshot('viewport')` instead of live camera state and leaves `penLine` able to land in a `24 pt` page gap

- **Where:** `e2e/hf4d-pen-window.spec.ts:227-255`, `docs/notes/T14t.md:33`, `docs/notes/T14t.md:54`.
- **Problem:** Two issues affect the Step 5 fix (`:231-253`):
  1. `view(page)` (`:54-61`, polled at `:247`) reads `__nen.editor.snapshot('viewport')`, which
     `src/engine/core/engine.ts:825-830` updates **only** on a 120 ms `SETTLE_MS` timer that every `drawFrame()` cancels
     and reschedules while `cameraModel.step(time)` is moving — the exact stale-snapshot bug T14b fixed in
     `e2e/gestures-touch.spec.ts:798`. Steps 1–2 run 20 flings with zero `restMs`
     (`240 pt / 72 ms = 3.33 pt/ms >> 0.05 pt/ms` momentum threshold); while momentum glides, two consecutive double-rAF
     reads (~32–64 ms apart, `< 120 ms`) read the same pre-settle cached `snapshot('viewport')` and `cur === lastView`
     passes while the camera is still moving.
  2. Even after the camera settles, 20 momentum flings + 20 pinches leave `topPt` at a load-dependent vertical offset on
     the 4-page notebook. Whenever `y = cy - 60` (`350 px` from viewport top) lands inside a `24 pt` inter-page gap
     (`PAGE_GAP_PT = 24`, `src/engine/camera/constants.ts:6`), `host.ownerAt(e.x, e.y, true)` returns `null` and
     `src/engine/input/router.ts:720` (`if (!left || owner === null) return c;`) ignores the pen stroke (`0` strokes
     committed within 15 s, zero page errors — matching ticket 235's trace and accounting for the unexplained post-fix
     failure on `webkit-landscape` recorded at `docs/notes/T14t.md:54`). Editing the test while `T14t.md:33` marks the
     cause `"Not proven"` also departs from the brief (`"If you cannot find a cause for one, leave it and say what you
     checked"`).
- **Fix:** Poll `.viewport .world`'s live `style.transform` (`translate(...) scale(...)`, as `gestures-touch.spec.ts:808`
  does) AND then `snapshot('viewport')` until both hold still across double-rAF reads, and pick Step 5's `penLine` `y`
  from a visible `.viewport .page` rect clamped inside `[box.y + 80, box.y + box.height - 80]` (or invoke `view.zoomFit`
  before Step 5 and wait for the live `.viewport .world` transform to settle, since Step 5 tests in-window palm
  rejection after a pen stroke, not Steps 1–4's scroll offset); re-run queued repeats on `webkit-landscape` and update
  `docs/notes/T14t.md:33,54`.

### 4. minor — Missing queued repeat-run proof for T14f (`e2e/b6-images.spec.ts`) on `chromium-landscape`, and `d4d` repeat count overstated in `T14t.md:37`

- **Where:** `docs/notes/T14t.md:13`, `:37`, `:54-55`.
- **Problem:** `brief-T14t.md:45` requires queued repeat runs for every E2E change on the project where it flaked.
  `e2e/b6-images.spec.ts:230` (`[IMG-1]`, T14f) flaked on `chromium-landscape` in ticket 204
  (`rc-hf6-b-20261210-014554.log:57`), and T14t edited two `[IMG-1]` tests (`:235-242`, `:255-260`), but neither
  `docs/notes/T14t.md` nor `t14-tests-*.log` includes a repeat run for `b6-images.spec.ts`. Also, `docs/notes/T14t.md:37`
  lists `webkit-portrait 8/8` for `d4d [SET-1][APP-1]` (`:541`), whereas ticket 272
  (`t14-tests-20261210-111205.log:132-143`) ran `-g "[SET-1]"` `--repeat-each=4`, which ran 4 repeats of `:171` and
  **`4/4`** of `:541`.
- **Fix:** Run a queued repeat of `e2e/b6-images.spec.ts -g "paste onto a focused text box|dropping an image onto a text box"`
  (`--project=chromium-landscape --workers=2 --repeat-each=5`), record it in `docs/notes/T14t.md`, and clarify
  `docs/notes/T14t.md:37` as `webkit-portrait 4/4 (8/8 across both [SET-1] titles)`.

### 5. nit — `e2e/b6-images.spec.ts` scopes `editable` by text content rather than editor role, turning text-wipe failures into locator timeouts

- **Where:** `e2e/b6-images.spec.ts:239-241`, `:258-260`.
- **Problem:** Ticket 204 (`rc-hf6-b-20261210-014554.log:63-66`) shows the second `contenteditable="true"` in
  `.text-layer` was ProseMirror's transient paste-capture `<div contenteditable="true"></div>` (`._root > div:nth-child(2)`),
  whereas the live editor carries `role="textbox"` (`class="tiptap ProseMirror"`). `.filter({ hasText: ... })` prevents
  the empty paste buffer from matching and still fails `toHaveText(...)` on wiped or appended text, but if a regression
  clears the text box, `expect(editable).toHaveText('Meeting notes')` times out with `0 elements` rather than reporting
  the actual text diff immediately.
- **Fix:** Scope via `page.locator('.text-layer [role="textbox"][contenteditable="true"]')` (or capture the box's
  `data-item-id` on creation and query `.text-layer [data-item-id="<id>"] [role="textbox"][contenteditable="true"]`).

### 6. nit — Minor citation and mechanism omissions in `HF4c.md`, `HF4e.md`, and `T14t.md`

- **Where:** `docs/notes/HF4c.md:314-315`, `docs/notes/HF4e.md:200`, `docs/notes/T14t.md:14,40`.
- **Problem:**
  1. `docs/notes/HF4c.md:314-315` states `"The amendment has since been applied, so the ADR itself now holds this text:"`,
     whereas `docs/adr/0006-input-gestures-platform-bridge.md:40-43` holds the reviewer's R7 wording
     (`docs/notes/HF4c-review.md:790-857`), not `HF4c.md`'s draft below it.
  2. `docs/notes/HF4e.md:200` cites `e2e/gestures-touch.spec.ts:798-807` (pre-HF4f base `e142df24`) without marking it as
     base, alongside `:204` (`:798-831`, at HF4f head `29267e42`, where `settledTopPt()` was `:798-810`).
  3. `docs/notes/T14t.md:14` names `useSheetMenuOpen` and `data-sheet-menu-open` without source file:line citations
     (`src/ui/overlays/landmarks.ts:85`, `src/app/editor/elements/ElementsPopover.tsx:206`,
     `src/ui/overlays/Overlays.module.css:421-424`), and `:40` (`v1 [LIB-1][SYNC-1]`) omits the cold-run navigation
     mechanism (`signIn(page)` navigating to `https://accounts.google.com/o/oauth2/v2/auth` right after
     `openLibrary(page)` while cold post-paint idle imports — `warmLibrarySheets` in `src/app/library/lazySheets.tsx`
     and `keymap.loadWhenIdle()` in `src/app/compose.ts:244` — are still in flight, which WebKit logs as a status-less
     `"Failed to load resource"` whose URL is only on `msg.location().url`).
- **Fix:** Say `"holds the review's R7 revision of this text"` at `docs/notes/HF4c.md:314-315`, mark `798-807` as
  `(at e142df24; 798-810 at 29267e42)` at `docs/notes/HF4e.md:200`, and add the Q2c file:line citations and cold
  sign-in note at `docs/notes/T14t.md:14,40`.

---

## Checklist Verification Summary (Items 1–14)

1. **Scope:** Clean. The 16 changed files (`1590bcc3...6f84c0c6`) match `brief-T14t.md:59-62` (`src/features/audio/{chunks,recovery,service.test}.ts`, 10 named E2E specs, `docs/notes/{HF4c,HF4e,T14t}.md`). Zero UI source, snapshot, dependency, ADR, or coordinator-owned file edits.
2. **T13a m2:** Verified in `/tmp/t14t-rev-head`. Baseline passes `29/29`; `T13a (T12a-review m2)` (`src/features/audio/service.test.ts:1162-1242`) fails on **M2a** (`sealStartMs` without `Math.round` at `chunks.ts:606`), **M2b** (default `isSame` without `Math.round` at `chunks.ts:610`), **M5** (dropping post-seal `claimedPositions.add` at `recovery.ts:266`), and **M6** (`segmentPosition` hardcoded to `0` for appended segments at `chunks.ts:660`).
3. **T13a n1 & n2 (data safety):** `isSameSegment` in `src/features/audio/recovery.ts:238-239` is now pure (`seg.blob === sha && !claimedPositions.has(idx)`), with `recovery.ts:266` as the sole claim site; all 29 audio tests pass and M5 is caught. In `src/features/audio/chunks.ts:616,643-646,660`, `appendedIdx` is captured synchronously right after `appendSegment` (`Y.Array.push`, `src/model/notebook.ts:656`), before `await opts.docStore.flush()` and `await deleteSegmentChunks(...)`, so no remote Yjs op during the awaits can shift the returned `segmentPosition`. Cannot lose, duplicate, or reorder segments.
4. **T14e:** `e2e/hf8-contact-hint.spec.ts:317` scrolls to `'center'`.
5. **T14f:** `e2e/b6-images.spec.ts:239-241,258-260` scopes to the edited box rather than bare `.first()`/`.nth()` (see Nit 5 and Minor 4).
6. **T14n:** Toast wait removed at `e2e/b3e-elements.spec.ts:748-750` with accurate comment; verified in code (`ElementsPopover.tsx:206` -> `useSheetMenuOpen` in `landmarks.ts:85-97` -> `:root[data-sheet-menu-open='true'] .toast` in `Overlays.module.css:421-424`), builder's 5/5 repeats on `chromium-landscape` and `webkit-landscape` (RC3-1 sets its own `320×800` viewport), and direct single-spec runs.
7. **T14b:** `settledTopPt()` is replaced by `liveTy`, `idleTopPt`, and `expectRolledBack` (`e2e/gestures-touch.spec.ts:801-870`), polling `.viewport .world`'s live `translate(...)` transform before the debounced `snapshot('viewport')` with zero fixed timers; because case 8/9 already scrolled by `100 px` before `touchMove`'s size reject, `liveTy` cannot match `before.ty` before rollback runs, and non-matching transforms evaluate to `NaN < 2 === false` (fail-closed). `HF4e.md` (`:151,200,204,207`) and `HF4c.md` (`:302,313-342` against `7de5092e`) verified (see Nit 6).
8. **T14q:** `c8-tool-lock` (`reenterDrawTap` double-rAF rect stability after `view.zoomFit`), `hf3-hold-snap` (`PULSE_GONE_MS = 2_000`), `d4d-contrast` (`allowConsoleError` for `[keymap] load failed ... installAppKeyboard`), `gestures-touch:545` (unchanged, only polls state), and `v1-visual-baselines:450` (unchanged, not reproduced in 24/24 builder probes) are sound. `s1-security` SEC-7, `hf2-ink-sharpness`, and `hf4d-pen-window` require fixes (Findings 1–3). For `b8-audio.spec.ts:597`, verified via `git merge-base --is-ancestor f85a214` and CI logs that **every** recorded failure (`train10` `9cca23d`, `train11` `0818570`, `release-hf1`/`hf2` `8f1a050`, `rc-hf4-b` `061e84c`, `rc-hf5-b` `4323cc33`, `rc-hf6-b` `040deca8`/`2b08bdda`) ran on a build **without** T12a (`f85a214`), and zero builds with `f85a214` (`train12` `a19b1be`, `train13` `0ab1b166`) failed `:597`.
9. **Fix discipline:** Zero added retries, skips, `fixme`s, soft expects, or deleted assertions. `HF3-2` still fails if a pulse never disappears (`5_000 ms` poll at `:438-445`, `(pulse.removed ?? Infinity) - pulse.added <= 2_000` at `:456`, and `toHaveCount(0)` at `:461`) or if a second pulse appears (`expect(pulses).toHaveLength(1)` at `:447`).
10. **Shared helpers:** Verified with `git diff --name-only 1590bcc3...6f84c0c6 -- e2e/support/ e2e/sync/` — zero shared helpers changed.
11. **Repeat proof & `hf4d` re-check:** All 10 changed specs passed direct single-spec runs on `chromium-landscape` and `webkit-landscape` (`d4d-contrast` also on `webkit-portrait`). Ran `hf4d-pen-window` **3 times in a row** on `webkit-landscape` (`2/2` passed in all 3 runs; the builder's one-off failure did **not** recur, though Finding 3 explains how it happens) and `hf2-ink-sharpness` **3 times in a row** on `chromium-landscape` (`2/2` passed in all 3 runs). See Finding 2 and Finding 4 for missing `chromium-landscape` repeats on `hf2` and `b6-images`.
12. **Coverage:** Zero tests, cases, or tags removed, narrowed, or skipped (`28 -> 29` audio tests). Queued v8 coverage on `src/features/audio/{chunks,recovery}.ts`:
    - `All files` (both combined): **lines `89.40%` -> `89.40%` (`0.00%`)**, **branches `70.87%` -> `70.99%` (`+0.12%`)**, **stmts `84.93%` -> `85.14%` (`+0.21%`)**, **funcs `95.12%` -> `95.12%`**.
    - `chunks.ts`: **lines `91.12%` -> `91.20%` (`+0.08%`)**, **branches `72.76%` -> `72.76%` (`0.00%`)**, **stmts `86.44%` -> `86.54%` (`+0.10%`)**.
    - `recovery.ts`: **branches `66.32%` -> `66.66%` (`+0.34%`)**, **stmts `81.81%` -> `82.17%` (`+0.36%`)**, **lines `85.83%` (`103/120`) -> `85.59%` (`101/118`)** — zero lines became uncovered (the identical 17 lines remain uncovered in both; T13a n1 deleted 2 covered lines when making `isSameSegment` pure, shrinking the denominator from 120 to 118).
13. **Merge-tree:** `git merge-tree --write-tree 8c1d5f4b 6f84c0c6` exited `0` (clean), tree `a5c4c2157899355e931799ba184ba8a566e364b8`.
14. **Note completeness:** `docs/notes/T14t.md` covers every item and mutant, subject to Findings 1–4 and Nit 6.

---

## Commands Run & Results

All direct runs executed under `. scripts/env.sh` and `nice -n 10` (Playwright on `E2E_PORT=5963` with `dbus-run-session`, `--workers=2`, one spec file and one project per invocation); coverage runs executed through `scripts/ci-slot.sh -p 5962` in `/tmp` copies with hard-linked `node_modules` (all `/tmp/t14t-rev*` copies deleted upon completion).

| Command | Result |
|---|---|
| `git merge-tree --write-tree 8c1d5f4b 6f84c0c6` | **PASS** (`rc=0`, tree `a5c4c2157899355e931799ba184ba8a566e364b8`) |
| `nice -n 10 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 1590bcc3` | **PASS** (16 changed files, 13 code; Prettier, ESLint `--cache`, incremental `tsc` ×4, `vitest related` 122 files) |
| `nice -n 10 npx vitest run --maxWorkers=2 src/features/audio` | **PASS** (4 files, `29/29` passed) |
| `nice -n 10 npm run typecheck` | **PASS** (`rc=0`) |
| `nice -n 10 npm run format:check` | **PASS** (`rc=0`) |
| `nice -n 10 npm run lint` | **PASS** (`rc=0`, 0 warnings) |
| `nice -n 10 npm run build:e2e` | **PASS** (`rc=0`, 3.89 s) |
| Mutants `M2a`, `M2b`, `M5`, `M6` in `/tmp/t14t-rev-head` (`npx vitest run --maxWorkers=2 src/features/audio`) | **4/4 CAUGHT** (`1 failed \| 28 passed` each, failing `T13a (T12a-review m2)`); baseline & post-restore `29/29` |
| Node regex check on `splitErrorMessage` rejoined `SEC-7` `pageerror` & `d4d` `console.error` | `SEC-7` regex: **`false`** (fixed `http: \/+localhost` regex: **`true`**); `d4d` regex: **`true`** |
| Queued coverage (`ci-slot.sh -p 5962`) on `/tmp/t14t-rev-head` (`6f84c0c6`, ticket 290) | **PASS** (`29/29`; `chunks.ts` 91.20% lines / 72.76% branches; `recovery.ts` 85.59% [`101/118`] lines / 66.66% branches; combined 89.40% / 70.99%) |
| Queued coverage (`ci-slot.sh -p 5962`) on `/tmp/t14t-rev-base` (`1590bcc3`, ticket 296 after initial exit 75 wait) | **PASS** (`28/28`; `chunks.ts` 91.12% lines / 72.76% branches; `recovery.ts` 85.83% [`103/120`] lines / 66.32% branches; combined 89.40% / 70.87%) |
| `e2e/hf8-contact-hint.spec.ts` (`chromium-landscape`, `webkit-landscape`) | **PASS** (`1/1` in 6.9 s; `1/1` in 8.9 s) |
| `e2e/b6-images.spec.ts` (`chromium-landscape`, `webkit-landscape`) | **PASS** (`27/27` in 43.5 s; `27/27` in 56.9 s) |
| `e2e/b3e-elements.spec.ts` (`chromium-landscape`, `webkit-landscape`) | **PASS** (`11/11` in 34.0 s; `11/11` in 42.7 s) |
| `e2e/c8-tool-lock.spec.ts` (`chromium-landscape`, `webkit-landscape`) | **PASS** (`8/8` in 16.2 s; `8/8` in 23.0 s) |
| `e2e/d4d-contrast.spec.ts` (`chromium-landscape`, `webkit-landscape`, `webkit-portrait`) | **PASS** (`3/3` in 51.0 s; `3/3` in 56.4 s; `3/3` in 52.3 s) |
| `e2e/gestures-touch.spec.ts` (`chromium-landscape`, `webkit-landscape`) | **PASS** (`19/19` in 1.4 m; `18/18` + 1 skipped in 1.4 m) |
| `e2e/hf2-ink-sharpness.spec.ts` (`chromium-landscape` ×3 in a row, `webkit-landscape` ×1) | **PASS** (`2/2` in 6.4 s, 5.2 s, 4.9 s; `2/2` in 8.3 s) |
| `e2e/hf3-hold-snap.spec.ts` (`chromium-landscape`, `webkit-landscape`) | **PASS** (`3/3` in 32.2 s; `3/3` in 36.4 s) |
| `e2e/hf4d-pen-window.spec.ts` (`chromium-landscape` ×1, `webkit-landscape` ×3 in a row) | **PASS** (`2/2` in 1.5 m; `2/2` in 1.5 m, 1.5 m, 1.4 m — failure did not recur) |
| `e2e/s1-security.spec.ts` (`chromium-landscape`, `webkit-landscape`) | **PASS** (`7/7` in 17.4 s; `7/7` in 15.5 s) |
