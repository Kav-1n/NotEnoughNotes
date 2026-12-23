# TRAIN-14: assembly and full tests (2026-12-23)

Branch `Kav-1n/train-14`, from `7bdd8f4f` (train 13, C6 and T14gh). Assembled and tested by Claude Sonnet 5.6. Gate run
on `373d3bcf`; the only commit after it adds this note. Nothing was pushed or deployed.

**Result: every check passes except 3 browser tests out of 1,680. None of the 3 points to a fault added by this train.
One of them shows a small older app fault (Zoom Box, below).**

## What changed for Kavin

- **Zooming is steadier.** A slow pinch-out keeps the page filled, the page turns sharp much sooner after a big
  zoom-out, one mouse-wheel zoom notch is one step, and lifting one finger no longer makes the page jump.
- **Two-finger hold** no longer undoes when you meant to pinch slowly.
- **Writing on a full page is faster** (about 59 ms to 11 ms of work per stroke on a very dense test page).
- **Large text and narrow Split View:** Settings, pen options, export and the colour picker fit better at 320 pt and
  200 % text.
- **Menus:** the More menu's fade has the right colour with Increase Contrast.
- **Search:** some Japanese and other special characters are now indexed correctly. Search fields show one clear (x)
  button, not two.
- **Images:** if part of the app fails to load, the message says so instead of calling your picture damaged.
- **Faster editor loading headroom:** some tools now load when first needed.
- **Behind the scenes:** test repairs, a small tidy-up in audio recovery, and the README page on GitHub.

## What is in

One merge commit each, in the order given, with typecheck and the related unit tests after each (all passed).

| # | Part | Merge | Proof it is in |
|---|---|---|---|
| 1 | `7548260b` README | `6f487c3c` | `README.md` links `docs/images/readme/leaf.png` |
| 2 | `6db261ea` C6b menu and arrows | `e2bdc9d6` | `e2e/c6b-menu-arrows.spec.ts:657` (fades under Increase Contrast) |
| 3 | `43c648c8` small fixes, T14l | `9f27adc3` | `Forms.module.css` hides `::-webkit-search-cancel-button`; `src/lib/lazy.ts` |
| 4 | `ba533f60` T14u | `14d03b5e` | `src/features/search/constants.ts:7` `INDEX_VERSION = 2` |
| 5 | `ead93677` ZOOM-SMOOTH, T14d, TAPE-PERF | `f9d313c6` | `input/config.ts:79` (T14d hold limit); `src/engine/tape/tapeState.test.ts` |
| 6 | `0a33f204` T14t | `ba9529a4` | new tests in `src/features/audio/service.test.ts` |
| 7 | `55546780` T14x | `7c697eb9` | `stampedTouch` in `e2e/gestures-touch.spec.ts` |
| 8 | `0bc151cc` N6 | `c6b390c7` | `integration.test.ts:965` (relaxed touch never places the box) |
| 9 | `fbdd478b` T14j | `373d3bcf` | `SegmentedControl.tsx:231` sentinel; `@container (max-width: 16em)` in `Settings.module.css` |

### Conflicts

One, in step 7: `e2e/gestures-touch.spec.ts` (T14t against T14x), cases 8 and 9. Resolved with the script in
`docs/notes/T14x-review.md`; the file hash is `4bff95ecb86eac0e8c6c868f58d2d6b79d9cb3da`, as that note states.

Places two parts changed: `Settings.module.css` and `Forms.module.css` (parts 3 and 9, different rules, both kept),
`docs/KNOWN_ISSUES.md` (parts 4 and 5, both kept), and the spec above.

## Gate

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| `tokens:check` | 320/320 |
| Unit tests with coverage (`--maxWorkers=2`) | 5,920 passed, 2 expected fail, 3 skipped; statements 90.59 %, branches 81.25 %, functions 89.57 %, lines 92.29 % |
| `build`, `check:dist` | pass |
| `check:bundle` | editor 232.0 of 250 KB (**18.0 KB free**); library entry 195.9 of 200 KB (4.1 KB free); precache 10.15 of 12 MB |
| `check:deps` | pass |
| `audit` | pass (no high or critical; 4 moderate; `package.json` and the lockfile are unchanged) |
| Browser, 8 CI projects | 1,680 tests: 1,520 passed, 157 skipped, 3 failed |
| Visual baselines | 19 passed, 15 skipped; **no baseline changed** |

The browser suite ran through `heavy.sh` as shards 1 to 7 of 8, then 15 and 16 of 16 (together the same tests as shard
8 of 8). Shard 8 of 8 hit its 895 s limit with 154 of 210 tests done: it was still logging 10 s before, so it was slow,
not hung. Its vite preview server stayed on port 4980 afterwards, which made the next half fail to start; I stopped
that process (mine, cwd this worktree) and ran the half again.

## The 3 failures

1. **`b3x-ink-extras.spec.ts:760` Zoom Box, `webkit-portrait`: the frame moved 113.98 px.**
   - Cause: an app fault. Until the overview first draws, its canvas has the default 300 px width, so the frame shows
     114 px off and then jumps.
   - On `7bdd8f4f`: **yes.** With the 60 ms redraw delay stretched to 600 ms, old and new builds both fail with the
     same 113.98 px. Older than this train; no Zoom Box source changed.
   - Not changed (app code). Follow-up: hide the frame until the canvas has its size.
2. **`hf8-contact-hint.spec.ts:246`, `webkit-portrait`: palm details 103 px too wide at 320 pt.**
   - Cause: the test measures too early. For a moment after the resize the old Settings sheet is still on screen, 103 to
     111 px too wide; then the narrow layout replaces it, with 0 overflow.
   - On `7bdd8f4f`: **the same moment exists** (measured 108 px there, 110 px on the new tip). The failing assertion
     itself was not reproduced on either build.
   - Follow-up (test): wait for `settings-stack` after `setViewportSize`.
3. **`b5-text.spec.ts:51`, `webkit-slim`: "Cannot load …/search-*.js due to access control checks".**
   - Cause: WebKit cancels the search script's load when the page reloads, and reports it as a page error. Already in
     `docs/KNOWN_ISSUES.md` (T9a, B10) and seen in `docs/notes/ZOOM-SMOOTH-recheck.md`; harmless to the user.
   - On `7bdd8f4f`: **unknown** for this test (60 of 60 passed there). This train did not change the search boot, the
     worker or the test.
   - Follow-up: start no lazy load while the page is hidden.

No app code and no test was changed to get past any of these.

## Kavin's iPad list (at most 10 minutes, after the upload)

Use a page that is full of writing. Note the step number if something looks wrong.

1. **Zoom (5 min):** the five steps in `docs/notes/ZOOM-SMOOTH.md` section 9: slow pinch from far in; five quick
   pinches; one still finger then a flick; two-finger hold ten times; highlight, write over it, pinch out slowly.
2. **Resting hand (1 min):** write a line, wait 3 seconds, rest your writing hand on the screen. Does the page move?
   It may scroll a little (known design choice); tell us if that bothers you. Then write again: no stray marks.
3. **Menus (1.5 min):** lasso a few words, open More on the small bar, and reach the last row, in portrait and
   landscape.
4. **Arrows (1 min):** draw an arrow, lasso it, More, set the line style to dashed, then dotted. The head should stay
   solid.
5. **Large text (1.5 min):** in Safari, raise the page zoom to 200 % (the "aA" button), then open Settings, pen
   options and Export. Nothing should be cut off or slide sideways. (Page zoom may not match the test's large text
   exactly.)
