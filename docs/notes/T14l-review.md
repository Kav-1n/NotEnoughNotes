# T14l Review — Editor chunk headroom (on-demand editor features out of the editor closure)

- **Reviewed range:** `1590bcc3..27bcf3cd` (builder branch `Kav-1n/t14-lazy`; review branch `Kav-1n/t14l-review`,
  worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/t14l-review`)
- **Reviewer:** Claude Opus 5.5 (Antigravity, Orca worker), reviewing a Gemini 4 Neon build
- **Date:** 2026-12-10; finished 2026-12-21. The server was down from about 13:45 UTC on Dec 10 to 21:07 UTC on
  Dec 21, and its reboot wiped `/tmp`. Every build and test run below is from Dec 10 (times are UTC); on Dec 21 I
  re-ran none, and only checked branch heads and merges with `git`.
- **Verdict:** **FIX NEEDED** (`0 blocker, 1 major, 4 minor, 4 nit`)
- **Merge check:** `git merge-tree --write-tree 8c1d5f4b 27bcf3cd` (train 14 when the review began) is clean, tree
  `002d51ce2c32a049aa1e8b94d60c5d769bb64e17`. Train 14 took C6b at 13:28 on Dec 10 (`34880d3a`); against it
  `27bcf3cd` conflicts in `scripts/catalogue-guards.test.ts` (nit 8). The builder's merge `a4248404` (13:30, after
  the reviewed range) resolves it; I checked only that merge (see "After the range"). On Dec 21 train 14 is
  `7bdd8f4f` (T14gh, 13:39 on Dec 10), and `a4248404` merges into it cleanly, tree
  `deeee9a646190f497eb506f8abae5fe32e21c856`.

## Summary

T14l meets its target, and I measured it myself: the editor closure falls from 247.7 to 228.3 KB gz (−19.4 KB; the
target was ≤ 235.7 KB, the aim −18 KB), the library entry stays at 195.6 KB (−0.04 KB real, no initial-module
change) and the precache is 10.10 of 12 MB. The six splits use plain `import()` (no `manualChunks`), leave the pen,
palm, gesture, text, render and PDF import paths alone, warm at idle after the first frame and never during contact
(tested), and every new chunk is precached; the editor worked offline after one visit. The moved CSS is byte-identical,
warm screenshots of three split UIs are pixel-identical in WebKit, V1 baselines are unchanged (19 passed, 15 skipped,
0 failed), P-OPEN and P-COLD are within noise, the guard fails first, and typecheck, lint, check-changed, 1,154 scoped
unit tests and 22 direct E2E runs pass.

One major issue remains. Until the idle warm has run (on iPad Safari about 1.5 s after a note's first frame, longer
while the user writes, types or a save is pending), opening Pen, Highlighter, Shapes or Tape options paints the popover
without its colour picker; about a quarter second later (WebKit, this server) the picker mounts and pushes every
control below it down 209 px. That breaks "nothing visible may change, no layout shift", and the note says the
opposite. The minor items: Convert reads as enabled during a selection drag before its first use; the per-call-site
tests are missing for images, Convert, the navigator and the colour picker; note §5 does not account for the new shared
chunks or the +5.4 KB total; and the ADR-0007 proposal predates the Lazy kits section now in ADR-0007. Four nits follow.

Train 14 took C6b after the review began, and `27bcf3cd` conflicts with it in the guard file. The builder's merge
`a4248404` resolves that conflict correctly: one folded guard that fails first, and the editor goes from 248.4 to
229.0 KB gz against train 14 with C6b. It also merges cleanly into train 14 as it is on Dec 21 (`7bdd8f4f`, with
T14gh).

## Findings

1. **[major] A cold tool-options open shows the popover without the colour picker, then the picker pushes the
   controls below it down 209 px.**
   - **Locations:** `src/app/editor/lazyComponent.tsx:43-60` (cold: renders `null`, starts the import in an effect,
     re-renders when it lands); `src/app/editor/tools/ui/ToolOptionsPopover.tsx:205` (pen), `:346` (highlighter),
     `:490` (shapes); `src/app/editor/inkExtras/TapeOptionsPanel.tsx:58` (tape: same mechanism, not measured); the
     only warm-up, `src/app/editor/installs.ts:297-314` with `src/app/editor/lazyWarm.ts:86-101` (first frame, then
     `requestIdleCallback` with a 4 s timeout, or a 1.5 s timer where it is missing; Safari does not ship it by default
     (MDN's compatibility data via a web search on 2026-12-21; unverified on an iPad)) and `:54-84` (then waits for
     `services.idle`: no contact for 150 ms, saved, no focused field); the note at `docs/notes/T14l.md:6`, `:40`,
     `:110`, `:174`.
   - **Issue:** The contract is "nothing visible may change" and, before a chunk loads, "no spinner, no layout
     shift". In a temp spec (webkit-landscape, `dist-e2e`, four runs per tree, open a note and tap Pen options at
     once, a `requestAnimationFrame` sampler logging every frame after the tap; spec and data under `/tmp` only):
     - `1590bcc3`: 4 of 4 runs paint the picker in the popover's first frame; the Stroke width row sits at y = 405 px
       from that frame on; the popover's content is 741 px tall.
     - `27bcf3cd`: in 4 of 4 runs the ColorPicker chunk was first requested after the tap (1.6–1.9 s after the
       start), so the idle warm had not run. In 3 of 4 runs the first painted frame had no picker and stayed on screen
       for 249, 272 and 235 ms; the Stroke width row moved from y = 196 to 405 px and the content from 532 to 741 px.
       In the fourth run the first frame came late enough (282 ms after the tap) that the chunk had already landed.

     The popover is a 492 px scrolling dialog at y = 76, so the dialog keeps its size but its contents jump: the
     colour picker appears between Pen type and Stroke width and everything below it moves down 209 px. A tap aimed at
     Stroke width in that moment lands on a colour swatch and changes the pen colour. React paints the popover before
     the import (at least a fetch from the service worker) can land, so a cold open usually shows the gap on any
     device; only its length varies. Opening a note and going straight for a colour is a common first action, and it
     falls in the cold window. The note's evidence is a warm screenshot (`:110`); §2 row 3 (`:40`) calls the cold case
     "renders null for the instant the chunk loads, then mounts in place", line 6 says nothing visible changed, and
     H1-T14l-1 (`:174`) expects "no jump", which the head fails.
   - **Fix:** Open the popover only when the picker can paint with it, the way `src/app/library/lazySheets.tsx:69-97`
     shows a whole sheet or nothing. Where `open` is set (`src/app/editor/tools/ui/ToolsOverlay.tsx:563` for the tool
     options; the tape panel's host), if `peekColorPicker()` is `null`, wait for `warmColorPicker()` and then open, so
     the first painted frame already holds the picker. If the load fails (`null`), open as today without the picker
     (no new string, nothing breaks) and let the next open retry. Optionally start `warmColorPicker()` on pointerdown
     of a tool button to shorten the wait. Unit-test each call site (pen, highlighter, shapes, tape) with a deferred
     import: no dialog before it resolves, then the dialog and the picker in the same commit; a failure opens without
     the picker and the next open loads it. Add a cold-open frame check to `e2e/t14-lazy.spec.ts` (webkit-landscape)
     that fails at `27bcf3cd`. Then correct note line 6, §2 row 3 and §6, and keep H1-T14l-1 at "no jump".

2. **[minor] Before its first use, Convert reads as enabled while a selection is dragged, where the base disabled it.**
   - **Locations:** `src/features/recognition/extension.ts:46-49` (`canStartNow` before attach checks read-only and
     `hasWritingStroke` only), `:60-61`, `:63-91` (the real controller attaches on the first tap only; the idle warm
     loads the chunk but does not attach it), `:136`; base `src/features/recognition/convert.ts:190-194` (also
     `phase === 'idle'`); consumer `src/app/editor/selection/SelectionActionBar.tsx:304` (`aria-disabled`),
     `SelectionActionBar.module.css:36`, `:45-48`, `:93-97`; `src/app/editor/selection/barModel.ts:139-141`;
     `src/design/tokens.css:229` (175 ms).
   - **Issue:** Until the first Convert of an editor session, `selection.convertToText` ignores the selection phase.
     With writing selected, a transform (or a lasso or shape phase that keeps writing selected) leaves Convert without
     `aria-disabled`: the faded bar stays in the accessibility tree with an enabled Convert, and during the bar's
     175 ms fade-out Convert keeps full opacity where the base dimmed it to 0.48. `run()` is safe (the real controller
     checks again), so this is a state parity gap, not lost work.
   - **Fix:** Add `host.selection.get().phase === 'idle'` to `canStartNow` (or attach the real controller when the
     warm lands), and add a parity test in `src/features/recognition/convertLazy.test.ts` that compares the facade's
     `canStart()` with the real controller's across the selection phases and read-only.

3. **[minor] The three paths are not unit-tested per call site for images, Convert, the navigator and the colour
   picker.**
   - **Locations:** `src/features/images/extension.ts:346-360` (`insertFiles`) and its callers `:368` (picker), `:465`
     (paste), `:497` (drop), against `src/features/images/ingestLazy.test.ts` (loader only);
     `src/features/recognition/extension.ts:80-83` (warm path) and `:85-90` (taps while loading share one start),
     against `convertLazy.test.ts:76` (cold and failed only); `src/features/templates/ui/PageNavigator.tsx:139-151` and
     `:564-579` (no service yet: `ensureThumbnailService()`, then render on `subscribeThumbnailServiceReady`), against
     `thumbnailsLazy.test.ts` (runtime only); the colour picker's four call sites (finding 1), against
     `LazyColorPicker.test.tsx` and the `findByRole` waits in `toolsUi.test.tsx`.
   - **Issue:** The task asks for each split's three paths (cold: waits, then runs once; warm: runs at once; failed:
     nothing breaks and the next try loads) tested per call site, as C6 did for `dashKit()`. Find
     (`findLazy.test.ts:38`, `:115`) and the HUD (`HudOverlay.test.tsx:21`, `:57`) do that. Elsewhere only the loader
     or the helper is tested. `src/features/images/integration.test.ts:311`, `:342` and `:355` drive picker, paste
     and drop through the real import, so the cold path works, but no test holds the import pending or makes it fail
     at a call site, so "runs once" and the failure toast (`extension.ts:355-357`) are not pinned. The note has no
     consumer-to-test table.
   - **Fix:** With a deferred or failing loader, test: picker, paste and drop (pending: nothing inserted until it
     resolves, then exactly one insert; failed: one `onImportError` per file, nothing written, the next paste loads);
     Convert's warm path and two taps while loading (one session); the navigator with no service (thumbnails requested
     once it lands, and a failed load retried on the next open); each colour picker call site with finding 1's fix.
     Add a short consumer-to-test table to the note.

4. **[minor] Note §5 does not account for the new shared chunks or the total JS growth.**
   - **Locations:** `docs/notes/T14l.md:83-100`, `:51`.
   - **Issue:** From `dist/.vite/manifest.json` at both trees: 149 → 156 JS files and 2,364.09 → 2,369.47 KB gz of JS
     in all (+5.37 KB, the cost of seven more files; no budget covers it, but item 2 asks the note to account for it).
     Two new shared chunks go unmentioned: `findBinding-*.js` (0.17 KB; imported statically by the Find runtime chunk
     and the find bar UI chunk) and `touchDetails-*.js` (1.38 KB; imported by `DiagnosticsHud.tsx` and
     `src/app/settings/sections/Gestures.tsx`; it left the shared chunk now named after `scribbleFilter`, 64.45 →
     63.33 KB, net +0.26 KB). Line 100 lists `extension-*.js` as "Find runtime + templates extension", which are two
     chunks: the new Find runtime `extension-C5RKHOGk.js` (4.63 KB) and the templates extension chunk that existed at
     the base. The Find highlight CSS chunk `extension-gUdv7QfB.css` (561 B) is not listed. Line 51 does not say that
     `src/features/templates/fullInstall.ts` (the legacy `install`, moved out of `index.ts`) is used only by
     `operations.test.ts`. Every dynamic import starts in the editor installs chunk and none in `compose.ts`, the cheap
     origin `docs/notes/C6.md` §3 found; that deserves a line.
   - **Fix:** Add a chunk table to §5 (chunk, gzip size, importers, why) with the total JS line, split the
     `extension-*` row, add the CSS chunk, and mark `fullInstall.ts` test-only.

5. **[minor] The ADR-0007 proposal predates ADR-0007's Lazy kits section and keeps a stale cap.**
   - **Locations:** `docs/notes/T14l.md:162-166`; `docs/adr/0007-testing-quality-ci.md` at `8c1d5f4b`: §7 Lazy kits
     `:174-207` (Load `:180-183`, Before a kit loads `:186-189`, Tests `:193-200`, Caps `:201-204`), amendment log
     `:278-280`.
   - **Issue:** The proposal is right on what it states (check-bundle's root `src/app/editor/index.tsx`, the guard's
     name, CI stage 5's `test:coverage` runs the guard) and does not loosen the 250 KB cap. But it adds a paragraph
     "after the Bundle budgets paragraph", where train 14 now has Lazy kits, and the two would disagree: kits load
     "when the editor opens", T14l warms at idle after the first frame; "Before a kit loads: the feature behaves as it
     did before its task", T14l makes a cold action wait and run once; Tests says C6b adds the import-graph guard, and
     T14l now adds one for the editor route; Caps still reads "about 247.7 of 250 KB … The next editor feature needs a
     kit or a budget ruling (T14l)", against 228.3 KB at `27bcf3cd`. It also says nothing about a surface that
     contains a lazy component (finding 1).
   - **Fix:** Rewrite it as a T14l bullet inside Lazy kits: T14l's six loaders follow the kit contract through
     `src/lib/lazy.ts` (one shared promise, never rejects, `null` on failure, the next call retries); they warm at idle
     after the first frame and never during contact (`src/app/editor/lazyWarm.ts`), except the HUD, which loads only
     while shown; a cold action waits and runs once, and a surface that contains a lazy component opens only once it
     is loaded; `MUST_STAY_OUT_OF_EDITOR` guards the editor route next to C6b's `KIT_GEOMETRY` (one describe,
     `editor closure and kit guard (C6b + T14l)`, at `a4248404`). Update Caps to the merged number (229.0 KB gz at
     `a4248404`; 228.3 at `27bcf3cd`; train 14 with C6b is at 248.4) and add an amendment-log line.

6. **[nit] Split 5 is two commits.** `f032cc72` and `4bf73da0` (which restores `ConvertController.start(): void` in
   `src/features/recognition/convertBinding.ts` and `extension.ts`), with the guard commit `cb5e4dee` between them;
   the brief asks for one commit per split. **Fix:** fold `4bf73da0` into `f032cc72` (a fixup with
   `git rebase -i --autosquash`) when the branch is rewritten for the fixes, and update note §1.

7. **[nit] The failed-load toast in image insert.** `src/features/images/extension.ts:356` passes
   `file.name ?? 'image'`, so a file with an empty name gets a toast with an empty name, where ingest maps `''` to
   `'image'` (`src/features/images/ingest.ts:225`); and it toasts even when the notebook is read-only or the page has
   gone, where ingest returns silently (`ingest.ts:212-214`). **Fix:** use ingest's rule
   (`file.name === undefined || file.name === '' ? 'image' : file.name`) and return quietly when read-only or when
   the target page has no bounds.

8. **[nit] The guard calls the editor route "the library entry", and it collides with C6b's guard.**
   `scripts/catalogue-guards.test.ts:629` builds "`… is in the library entry: …`" for every root, so an editor-route
   failure reads as a library-entry one (pinned at `:704`; my fail-first output reads the same). C6b's review head
   `5c595e3f` already adds a `where = 'the library entry'` parameter to `entryChains` and its own
   `export const EDITOR_ROOTS = ['src/app/editor/index.tsx', 'src/app/editor/installs.ts'] as const`;
   `git merge-tree --write-tree 5c595e3f 27bcf3cd` reports `CONFLICT (content)` in this file (two hunks at the end),
   and a plain union would declare `EDITOR_ROOTS` twice. Note §9.1 foresees the list fold, not the conflict.
   **Fix:** whichever lands second keeps one `EDITOR_ROOTS` (C6b's two roots are fine: `index.tsx` reaches
   `installs.ts` statically anyway), passes `'the editor chunk'` through C6b's `where`, and folds `KIT_GEOMETRY` into
   `MUST_STAY_OUT_OF_EDITOR` or runs both lists over the shared roots; say so in note §9.1. The builder's merge
   `a4248404` does this (see "After the range"). What is left: the note's guard names (`docs/notes/T14l.md:57`, `:66`,
   `:71`, `:166`).

9. **[nit] `installs.ts` edits existing import lines outside the region.** `src/app/editor/installs.ts:31-34` add
   `warmImageIngest`, `ensureThumbnailService`, `warmFind` and `warmConvert` to the B4 and B10 import lines; the brief
   allows `installs.ts` changes in a new `// region T14l`. It merges cleanly, and on Dec 21 no other open train-14
   branch changed `installs.ts`, but shared import lines are where later tasks collide, which the region rule avoids.
   **Fix:** import the four in the T14l import block (`:62-65`); no lint rule forbids a second import from the same
   module (`eslint.config.js` has no duplicate-import rule for `src`).

### Observations (no finding)

- **Find:** a cold ⌘F opens the bar once (a second ⌘F while the chunk loads still shows one bar). Key-to-bar time in
  WebKit was 59, 102, 119 and 38 ms at the head against 24, 27, 84 and 52 ms at the base; waiting is allowed. A failed
  Find load is silent (no toast), which ADR-0007's Lazy kits allows ("with no message").
- **HUD:** on its first enable it appears when its chunk lands; it is an absolutely positioned overlay, so nothing
  else moves. It is not in the idle warm.
- **Thumbnails:** the base created the thumbnail service at install, the head at the idle warm or when the navigator
  asks. An `invalidatePage` missed in that window is harmless: a new service revalidates by content hash, and the
  derived store is keyed by content hash. Navigator thumbnails rendered (3 of 3 cards) in my cold runs at both trees.
- **Not split:** the zoom box and PDF import/template (note §1 `:25`), so checklist items 5 (zoom box) and 6 do not
  apply.
- **Idle warm:** its `Promise.all` cannot reject (each loader resolves `null` on failure;
  `src/features/templates/runtime.ts:59-62`, `src/lib/lazy.ts:44-47`), so a failed warm leaves no unhandled
  rejection. After it runs, every split except the HUD is loaded, so the bytes move from before the first frame to
  after it.

## After the range: the builder's merge `a4248404`

The builder merged train 14 (`34880d3a`, which holds C6b) into `Kav-1n/t14-lazy` at 13:30 on Dec 10, after this
review began. I checked only the merge: item 9's fold, item 14, the bundle and the changed-file checks. C6b and T14l
change only one file in common, the guard file, so the findings above stand. The builder's commits after `a4248404`
(on Dec 21 so far `11528315`, a `docs/notes/T14l.md` update at 21:39) are not covered; they are for the addendum the
coordinator will ask for.

- **Resolution:** `git show --remerge-diff a4248404` shows that only `scripts/catalogue-guards.test.ts` differs from
  the automatic merge. `git merge-tree --write-tree 34880d3a a4248404` returns `a4248404`'s own tree (`ff8f6dfe`), so
  train 14 at `34880d3a` could fast-forward to it. Train 14 has since taken T14gh (`7bdd8f4f`), which shares no file
  with `a4248404`: `git merge-tree --write-tree 7bdd8f4f a4248404` is clean (tree `deeee9a6`), so it now takes a
  merge commit instead of a fast-forward. `27bcf3cd` alone still conflicts with `7bdd8f4f` in the guard file.
- **Guard fold:** one describe, `editor closure and kit guard (C6b + T14l)`, and one `EDITOR_ROOTS` (C6b's
  `index.tsx` and `installs.ts`). `KIT_GEOMETRY` and `MUST_STAY_OUT_OF_EDITOR` each run over those roots with the
  `'the editor chunk'` label, so the duplicate export and the wrong label (nit 8) are gone. 28 of 28 tests pass. I
  repeated the fail-first in `/tmp/T14l-head` at `a4248404`: I appended `import '@/features/search/find';` and
  `import '@/ink/dash';` to `src/app/editor/installs.ts`. Exactly the two editor-chunk tests failed, with
  "`src/ink/dash.ts is in the editor chunk: src/app/editor/installs.ts -> src/ink/dash.ts`" and the `find.ts` and
  `text.ts` chains. After the revert, 28 of 28 pass.
- **Bundle:** `npm run build && npm run check:bundle` at `34880d3a` gives library 195.6 KB, editor 248.4 KB and
  precache 10.13 MB (395 files). At `a4248404` it gives 195.6, 229.0 (−19.4) and 10.14 MB (404 files), so the target
  still holds after the merge.
- **Checks:** `check-changed.sh -b 27bcf3cd` at `a4248404` covered the 37 files the merge brings in (25 of them code)
  plus five untracked temp files of mine (two specs and their snapshots). `vitest related` passed: 217 test files (216
  passed, 1 skipped) and 3,038 tests (3,033 passed, 2 expected failures, 3 skipped). The script still exited 1: its
  Prettier warnings (2 files), ESLint errors (54) and `tsc` errors (8) were all in my two temp specs
  (`e2e/zz-t14l-review.spec.ts`, `e2e/zz-t14l-offline.spec.ts`), none in a repo file. I did not repeat the full
  typecheck, lint, E2E or perf runs at `a4248404`.
- **Left (nit 8):** at `a4248404` the rename leaves stale guard names in two notes. `docs/notes/T14l.md:57`, `:66`,
  `:71` and the ADR text at `:166` still say `editor closure guard (T14l)`; the builder should update them.
  `docs/notes/C6b.md:33` and `:195` still say `kit guard (C6b)`; that is C6b's file, so the coordinator can add a
  pointer when it merges.

## Checklist results

1. **Target — PASS.** Head 228.3 KB gz against 247.7 at the base (−19.4 KB; ≤ 235.7 needed). Library entry 195.6 →
   195.6 KB (−0.04 KB real, no initial-module change, Lucide 61 → 61). Precache 10.10 MB, 402 files, of 12 MB (base
   10.09 MB, 393). The totals match note §5. Spot check of split 6 (`--head cd23af93 --base f032cc72`): editor 234.1 →
   228.3 KB (−5.8; the note's 234.2 → 228.3, −5.9, is the same to rounding), initial unchanged. After the builder's
   merge `a4248404`: 248.4 → 229.0 KB against train 14 with C6b (see "After the range").
2. **Rolldown — PASS, with finding 4.** Closure files 40 → 36; JS files 149 → 156, total +5.37 KB gz. New chunks:
   ColorPicker 2.68, DiagnosticsHud 2.27 (+ CSS, 3,350 B raw), convert 1.98, Find runtime 4.63 (+ CSS, 561 B),
   findBinding 0.17, ingest 3.17 and touchDetails 1.38 KB gz; installs 62.54 → 52.82, templates 1.36 → 1.54. Only
   touchDetails split a shared chunk: +0.26 KB across the two files and −1.12 KB inside the closure, a fair trade.
   All dynamic imports start in the installs chunk (thumbnails also from the library's templates boot, as at the base);
   none start in `compose.ts`.
3. **Split scope — PASS, with nit 6.** No file under `src/ink`, `src/engine/{core,input,palm,gestures,render,tools,
   selection}` or `src/features/text` changed; the 13 moved modules (`MUST_STAY_OUT_OF_EDITOR`) are off those paths,
   and the image render modules are unchanged. `import()` only; `vite.config.ts` untouched; no `manualChunks`.
4. **Loading — PASS.** `lazyWarm.ts`: the first frame, then `requestIdleCallback` (4 s timeout) or a 1.5 s timer,
   then it skips while `scheduler.inContact` or not `idle.isIdle()` and waits for `idle.whenIdle` (`:54-118`). Tested
   at `lazyWarm.test.ts:11`, `:38` (contact), `:73`, `:87`. Note §2 records what starts each load and when.
5. **Three paths — FAIL (findings 1 and 3).** The brief's cases: a Find shortcut during the load opens Find once
   (`findLazy.test.ts:38`; my cold ⌘F runs); a note opened from a library search result highlights the hits
   (`findLazy.test.ts:115`; `b10-search` passes in both engines); images already in a note render without the ingest
   chunk (render modules unchanged and static, the guard keeps `ingest.ts`, `header.ts`, `strip.ts` out; `b6-images`
   27 of 27 in both engines); the HUD loads only while diagnostics are on (`HudOverlay.test.tsx:21`; not warmed). The
   colour picker's cold open fails (finding 1); the HUD's cold enable has no shift. The zoom box is not split.
6. **Data safety — N/A.** `import.ts`, `preflight.ts`, `pendingImports.ts`, `templateImporter.ts`, `insert.ts` and
   lateBoot are untouched (`git diff --stat 1590bcc3 27bcf3cd`).
7. **Nothing visible changes — FAIL on the cold path (finding 1), PASS otherwise.** CSS: the base's
   `installs-BizmAska.css` equals the head's `installs-ChsGZKeT.css` + `extension-gUdv7QfB.css` +
   `DiagnosticsHud-FYOPahZN.css` byte for byte, rule order kept; the moved rules use module-hashed class names, so
   loading them later cannot change the cascade; `ToolsUi.module.css` stays in the editor chunk. Screenshots
   (webkit-landscape, warm): pen options popover, find bar and page navigator; `toHaveScreenshot` with
   `maxDiffPixels: 0, threshold: 0` against snapshots recorded at the base passes at the head, and the PNGs are
   byte-identical (`cmp`). V1: 19 passed, 15 skipped, 0 failed (ticket 288).
8. **Precache and offline — PASS.** `dist/sw.js` lists every new JS chunk and both new CSS files (checked by name).
   Offline: a temp spec (chromium-landscape) made one online visit, then went offline, reloaded, opened a note, opened
   pen options, pressed ⌘F, opened the navigator (thumbnails drawn) and idled 3 s; it passed, every split chunk came
   from the service worker and no `/assets/` request failed. `e2e/pwa-shell.spec.ts`'s offline test covers only the
   Library.
9. **Guard — PASS, with nit 8.** +53 lines and nothing else in the file changed: root `:666`, 13 modules `:668-682`,
   describe `:684`. Fail-first in `/tmp/T14l-head`: appending `import '@/features/search/find';` to
   `src/app/editor/installs.ts` and `export * from './ingest';` to `src/features/images/index.ts` made
   `keeps on-demand editor modules out of the editor static closure` fail with five chains (`ingest.ts`, `header.ts`,
   `strip.ts` through `installs.ts → images/index.ts`; `find.ts`, `text.ts` through `installs.ts`); reverted, 24 of 24
   pass. C6b reached train 14 after this review began. The builder's merge `a4248404` folds the two lists into one
   describe, and the folded guard also fails first (see "After the range").
10. **Perf — PASS.** Ticket 288, `perf-chromium`, `--workers=1`, n = 7 after 3 warm-ups, head then base:

    | Metric | Base p50 / p95 | Head p50 / p95 | Load (16 CPUs) base → head |
    |---|---:|---:|---|
    | P-OPEN `warm-first-paint-100` | 74.1 / 95.8 ms | 66.8 / 72.3 ms | 18.2 → 17.8 |
    | P-COLD `offline-cold-start` | 116.0 / 139.8 ms | 123.7 / 190.0 ms | 18.2–16.1 → 17.6–17.4 |
    | P-COLD `splash-cls` | 0 / 0 | 0 / 0 | — |

    Noise, judged as the note does (`:129`), against each run's own p95 − p50 spread: P-OPEN is faster at both
    percentiles, but its −7.3 ms p50 is inside the base's 21.7 ms spread, so I call it "not worse". P-COLD reloads the
    Library offline and loads no editor code, and T14l changes no initial module; its +7.7 ms p50 is inside the base's
    23.8 ms spread, its p95 at n = 7 is the slowest single sample, and the builder's ticket 281 saw the opposite sign
    (−67.9 ms p50). Within noise, which agrees with the note.
11. **Scope — PASS, with nit 9.** 43 files, all of a kind the brief allows (split modules, their importers and tests,
    `installs.ts`, the helpers and their tests, the guard, the note). `src/test/security/content-and-paste.test.ts`
    changes only its imports (the images barrel no longer re-exports ingest, header and strip). Untouched: CSS modules,
    `vite.config.ts`, `src/ui/strings`, icons, other e2e specs, ADRs, package files. Against the sibling branches, the
    only shared file is `scripts/catalogue-guards.test.ts` with C6b (nit 8). There is none with `Kav-1n/t14gh-review`
    (`7eeb74be`, now in train 14), `Kav-1n/t14t-review` (`cb2cc758`), `Kav-1n/t14-tests` (`7792a073`),
    `Kav-1n/t14j-review` (`493c67dd`) or `Kav-1n/t14u-review` (`6d382c13`, the same commit as `Kav-1n/t14-search`),
    re-checked at 21:40 on Dec 21. No `e2e/t14-lazy.spec.ts` yet (finding 1 needs one). No new dependency.
12. **ADR-0007 proposal — finding 5.** Facts right, 250 KB cap kept, but it needs rewriting into Lazy kits.
13. **H1 rows — partly.** The four rows cover the colour picker, Find, writing during the warm and offline use, but
    H1-T14l-4 bundles four checks. Rows I would add, each short: "Open a note and paste or insert a photo within 1 s →
    inserted once, no error"; "Open a note and open the Page Navigator within 1 s → thumbnails fill in as before";
    "Turn on the Diagnostics HUD (⌥⇧⌘D) for the first time in a session → the HUD appears and nothing else moves";
    and split H1-T14l-4 into one row per surface. Keep H1-T14l-1 at "no jump" once finding 1 is fixed.
14. **Merge — PASS at `8c1d5f4b`; `27bcf3cd` conflicts with train 14 now, `a4248404` does not.** `git merge-tree
    --write-tree 8c1d5f4b 27bcf3cd` is clean, tree `002d51ce2c32a049aa1e8b94d60c5d769bb64e17`. Against `34880d3a`
    (train 14 with C6b since 13:28 on Dec 10) and `7bdd8f4f` (train 14 on Dec 21, with T14gh), `27bcf3cd` conflicts in
    `scripts/catalogue-guards.test.ts`, the only file both sides change (nit 8). The builder's `a4248404` resolves it
    and merges cleanly into `7bdd8f4f`, tree `deeee9a646190f497eb506f8abae5fe32e21c856` (see "After the range").
15. **Note true and complete — no.** Line 6 and §2 row 3 are wrong for the cold path (finding 1), §5 is incomplete
    (finding 4) and §10 is stale (finding 5). Since the fold at `a4248404`, the guard names at `:57`, `:66`, `:71` and
    `:166` are stale too (nit 8). Everything else I checked held: the closure, library and precache numbers, the
    split 6 delta, the 43-file list, the fail-first, the runs and the perf judgement.

## Commands run and results

Every shell began with `. scripts/env.sh`. Direct E2E runs used the `/tmp/T14l-head` copy (a `git worktree add
--detach` at `27bcf3cd`, its `node_modules`, `public/models` and `public/ort` linked with `cp -al`) on port 5965, one
spec and one project per run; the base copy `/tmp/T14l-base` was made the same way at `1590bcc3`. Temp specs lived
only in those copies and were never committed. For the merge checks I moved `/tmp/T14l-head` to `a4248404` and
`/tmp/T14l-base` to `34880d3a` with `git checkout --detach`. Every build and test run listed here is from Dec 10.

- `npm run build && npm run check:bundle` (worktree, `27bcf3cd`): PASS — library 195.6 KB, editor 228.3 KB, precache
  10.10 MB (402 files). Same in `/tmp/T14l-base`: 195.6 KB, 247.7 KB, 10.09 MB (393 files).
- `node scripts/bundle-report.ts --base 1590bcc3`: initial −0.04 KB real, no initial-module change, Lucide 61 → 61.
- `node scripts/bundle-report.ts --head cd23af93 --base f032cc72 --top 12`: editor 234.1 → 228.3 KB, initial
  unchanged.
- Chunk comparison of both `dist/.vite/manifest.json` files (gzip of each JS file; a scratch script outside the repo):
  149 → 156 JS files, 2,364.09 → 2,369.47 KB gz, closure 40 → 36 files; CSS concatenation check: identical.
- `grep` of `dist/sw.js` for every new chunk name: all present.
- `nice -n 10 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 1590bcc3`: exit 0 (43
  changed files; Prettier and ESLint clean; incremental `tsc` for the four projects clean; `vitest related` 82 files,
  822 tests passed).
- `nice -n 10 npm run typecheck`: all 4 TypeScript projects passed.
- `nice -n 10 npm run lint`: exit 0, no warnings.
- `nice -n 10 npx vitest run --maxWorkers=2 src/app/editor src/features/images src/features/recognition
  src/features/search src/features/templates src/lib src/test/security scripts/catalogue-guards.test.ts`: 105 files,
  1,154 tests passed.
- Guard fail-first in `/tmp/T14l-head`: `npx vitest run scripts/catalogue-guards.test.ts -t "editor closure guard"
  --maxWorkers=1` failed as intended with the five chains in item 9; after `git checkout -- src`, 24 of 24 pass.
- `npm run build:e2e` in the worktree, `/tmp/T14l-head` and `/tmp/T14l-base`.
- Direct E2E (`E2E_PORT=5965 timeout 900 nice -n 10 dbus-run-session -- npx playwright test <spec> --project=<p>
  --workers=2 --reporter=line`), all exit 0:
  - chromium-landscape: `b10-search` 11 passed; `b6-images` 27; `b4-pages` 11; `b3-tools` 5; `gestures-hud` 5;
    `pwa-shell` 19; `q2-navigator` 3; `b3x-ink-extras` 5; `b3s-lasso-options` 4; `q2-a11y-audit` 7;
    `hf6-trace-export` 3.
  - webkit-landscape: `b10-search` 5 passed, 6 skipped; `b6-images` 27; `b4-pages` 11; `b3-tools` 5; `gestures-hud`
    5; `pwa-shell` 18 passed, 1 skipped; `b3x-ink-extras` 5; `q2-navigator` 3; `b3s-lasso-options` 4;
    `hf6-trace-export` 3; `q2-a11y-audit` 7.
- Temp specs, webkit-landscape, `--workers=1`, against each tree's `dist-e2e`: three warm screenshots, pixel-exact and
  byte-identical (item 7); cold pen options, four runs per tree (finding 1); cold ⌘F, four runs per tree (one bar
  each time); navigator thumbnails, 3 of 3 cards at both trees. Offline temp spec, chromium-landscape, at the head:
  passed (item 8).
- Queued ticket 288 (13:05 UTC, from the worktree):
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5964 -r "$PWD" -c 'timeout 1800
  dbus-run-session -- npx playwright test e2e/v1-visual-baselines.spec.ts --project=webkit-landscape
  --project=webkit-portrait --project=webkit-slim --project=webkit-split --workers=2; perf() { NEN_PERF=1
  NEN_BENCH_OUT=$1 timeout 1200 dbus-run-session -- npx playwright test e2e/perf/ink-and-app.perf.spec.ts
  --project=perf-chromium --workers=1 -g "P-OPEN|P-COLD"; }; perf /tmp/T14l-perf-head.jsonl; cd /tmp/T14l-base &&
  perf /tmp/T14l-perf-base.jsonl'` — V1 19 passed, 15 skipped, 0 failed; perf 2 passed at each tree (numbers in item
  10); exit 0.
- At `a4248404` in `/tmp/T14l-head`: `npx vitest run scripts/catalogue-guards.test.ts --maxWorkers=1`, 28 of 28
  passed; the fail-first (the two appended imports, `-t "editor closure and kit guard"`) failed as intended, 2 failed,
  4 passed and 22 skipped; after `git checkout -- src`, 28 of 28 again. `npm run build && npm run check:bundle` at
  `a4248404` and at `34880d3a` (`/tmp/T14l-base`), and `check-changed.sh -b 27bcf3cd` at `a4248404` (12 min):
  results in "After the range".
- `git merge-tree --write-tree 8c1d5f4b 27bcf3cd`: clean, `002d51ce2c32a049aa1e8b94d60c5d769bb64e17`.
  `git merge-tree --write-tree 5c595e3f 27bcf3cd` (C6b review head): conflict in `scripts/catalogue-guards.test.ts`.
  Against `34880d3a`, `27bcf3cd` conflicts in the same file and `a4248404` gives its own tree, `ff8f6dfe`. On Dec 21,
  against `7bdd8f4f`: `27bcf3cd` conflicts in the same file only; `a4248404` is clean, `deeee9a6`.
- Clean-up: the server went down at about 13:45 UTC on Dec 10, before I could commit this note, and its reboot wiped
  `/tmp`, so my copies, temp specs, crops, logs and perf files are gone (none was committed; the numbers above were
  taken from them before the outage). On Dec 21 I removed the two copies' stale worktree entries with
  `git worktree remove --force /tmp/T14l-base` and `git worktree remove --force /tmp/T14l-head`.

## Re-check 1

- **Range:** `a24cc67f..d252f7e6` (`bd9c4133` rescued, `83cc17df` Codex, `d252f7e6` Claude). Branch `Kav-1n/t14l-recheck`.
- **Reviewer:** Claude Sonnet 5.6 (Orca worker), who wrote none of the range. **Date:** 2026-12-22/23 UTC.
- **Verdict: PASS WITH NITS** (0 blocker, 0 major, 0 minor, 3 nit). The major is fixed. No product code changed here.

### First review findings

| # | Finding | State | Evidence |
|---|---|---|---|
| 1 | major: cold picker shifts the popover | **Fixed** | The picker is a static import again, so there is no load to wait for. With `a24cc67f`'s picker sources put back, the new unit tests fail for Pen, Highlighter, Shapes and Tape, each run alone. The browser test fails there too (below). |
| 2 | minor: cold Convert enabled during a drag | **Fixed** | Removing `selection.phase === 'idle'` fails the parity test (1 failed of 228). |
| 3 | minor: call sites untested | **Fixed** | Mutations caught: two cold taps not coalesced (Convert, Find); empty-name fallback (3 failed); read-only/missing-page guard (2); insert run twice (picker, paste, drop); navigator request removed (1). See nit R2 for what is not caught. |
| 4 | minor: chunk and total JS accounting | **Fixed** | Note §5 has the table and marks `fullInstall.ts` test-only. My build: 157 manifest JS files, 2,385.44 KB gz, as in §13. |
| 5 | minor: ADR-0007 proposal stale | **Fixed** | Note §10 sits inside Lazy kits, updates Caps to 230.8 KB (matches my `check:bundle`) and adds the log line. |
| 6 | nit: Convert split is two commits | **Still open, accepted** | `f032cc72` and `4bf73da0` are both in the history; §13 says why (no rewrite of rescued history). |
| 7 | nit: failed-load toast | **Fixed** | Mutations above. See nit R3 for the wording, which is a separate point. |
| 8 | nit: guard names and label | **Fixed** | Old name remains only in this review. Adding `import './convert';` to `convertLoader.ts` fails the guard (1 of 28). |
| 9 | nit: imports outside the region | **Fixed** | The four warm imports are in `// region T14l`. |

### Breaking the lazy parts

Temp spec, service workers blocked so chunk requests could be held or answered 404, `chromium-landscape` and
`webkit-landscape`: 20 of 20 passed. The spec was not committed.

- **Slow chunk, two presses:** one Find bar, field focused; Escape returns focus to the canvas.
- **Leave before the load ends:** no stray Find bar on return, no console or page error.
- **Slow image chunk, paste then drop:** nothing inserted until the chunk lands, then exactly two images.
- **Failed chunk, then repaired:** Find, image paste and thumbnails each made one new request and worked, in both
  engines.
- **Thumbnails, navigator closed before the load ends:** they appear on reopening.
- **Offline first use:** all 10 lazy JS and CSS files of the production build are listed in `dist/sw.js`. I did not
  rerun the offline browser spec; §13 records it passing on this source (Chromium).
- **Newer version under an open tab:** simulated only by the 404 above, not by a real two-version update.
- **Keyboard focus on first open:** Find from the More menu focuses the field when cold. When warm, focus stays on the
  More button.
- **Image drop, HUD, Convert:** drop is covered above; the HUD and a cold Convert were not driven in the browser (unit
  tests only).

### Nits

- **R1. The first-frame browser test is a weak guard.** With the old lazy picker restored (`ToolOptionsPopover`,
  `LazyColorPicker`, `tools/index.ts`, `TapeOptionsPanel`, `installs.ts` from `a24cc67f`), `e2e/t14-lazy.spec.ts`
  "cold Pen" failed 5 of 15: `webkit-portrait` 4/5, `webkit-landscape` 1/5, `chromium-landscape` 0/5. At the head it
  passed 15 of 15. So it does fail there, but by timing; the unit tests are the reliable guard. Possible fix
  (untried): block service workers and delay any `ColorPicker-*.js` request in that test.
- **R2. "Closed while loading" is untested for Find and Convert.** Removing the `destroyed` checks after the load in
  `src/features/search/lazyExtension.ts` (both), and in `src/features/recognition/extension.ts`, leaves all tests
  passing (178 and 228). The code is right today. Fix: destroy the extension with the import pending, resolve it, and
  assert nothing mounts or starts.
- **R3. A failed ingest chunk blames the file.** `src/features/images/extension.ts` calls `onImportError`, so the toast
  reads "Couldn't import "a.jpg" — the file appears damaged or unsupported." although the file is fine. A retry works.
  A truthful message needs a new string.

### Observations (no finding)

- Paste, then leave the notebook while the image chunk is still loading: the image is not added and nothing says so.
  It needs a load slower than the user's exit. Not compared with the base.
- A chunk that fails while online shows the existing "updated in another tab" banner; the idle warm can now trigger it
  without a tap.
- More → Find leaving focus on the More button when warm is probably the base behaviour (the base opened Find in the
  same synchronous way; inferred, not run).
- By reading only: `clearThumbnailRuntime` can leave a resolved-null pending promise if it runs during a load. The app
  registers its factory at boot and clears it only at teardown, so no app path reaches this.

### Checks

- `npx vitest run --maxWorkers=2 src/app/editor src/features/images src/features/recognition src/features/search
  src/features/templates src/lib src/test/security scripts/catalogue-guards.test.ts`: 104 files, 1,183 tests passed.
- Unit mutations as listed, each reverted.
- One `heavy.sh` job (ticket 176): `npm run build` and `check:bundle` PASS (initial 195.6 KB of 200, editor 230.8 KB
  of 250, precache 10.14 MB of 12, 403 files); `build:e2e`; first-frame runs (R1); probe spec 20/20.
- Typecheck, lint, Prettier and the 232-test browser run were not repeated (same source as §13).
- Dry merges of `d252f7e6` with `git merge-tree --write-tree`: `Kav-1n/train-14` (`7bdd8f4f`) clean, `83b551c1`;
  `6db261ea` clean, `90799e70`; `ba533f60` clean, `c0cace1a`.
