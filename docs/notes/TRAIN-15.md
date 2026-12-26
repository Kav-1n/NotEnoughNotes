# TRAIN-15: assembly and full tests (2026-12-24)

Branch `Kav-1n/train-15`, from `f4aded21`. Assembled and tested by Claude Sonnet 5.6. Gate run on `646896c3`; the only
commit after it adds this note. Nothing was pushed or deployed. To be checked by another worker.

**Result: every check passes. All 1,775 browser tests ran in one pass with no failure and no rerun.**

## What changed for Kavin

- **Typing near the edge of a page** no longer leaves the page stuck in the wrong place. The app now moves the view
  itself, so the line you type stays visible, also when many characters arrive at once (fast typing, dictation).
- **Closing Find, or coming back to the app,** leaves the page where it was.
- **Large text:** long Settings titles wrap instead of ending in "…", the Settings menu labels no longer overlap, the
  model download button stays inside its card, and Pen and Highlighter options no longer slide sideways on the
  narrowest screen.
- **Library covers:** with 65 to 100 notebooks, some covers stayed blank. They now all show.
- **Saving problems say what happened:** if a picture, or a picture used as a page template, can't be saved, the message
  says it couldn't be saved (not that the picture is damaged), and no half-made template is listed.
- **Settings are safer when storage is nearly full:** a late second try of an older save no longer replaces your newer
  choice.
- **Licences search:** Escape empties the search first; a second Escape is Done.
- **Behind the scenes:** the quick test script now also runs the tests that read files, and long test runs use less
  disk.

## What is in

Everything except SETTING-ORDER and TEMPLATE-SAVE was already in `f4aded21`. Those two came in with one merge commit,
`646896c3` (`02e9bab0`, `Kav-1n/setting-order-check1`).

| Part | Proof it is in |
|---|---|
| LEFTOVERS-15 | `e2e/b6-images.spec.ts` "a picture that storage refuses is reported as not saved, not as damaged"; `e2e/search-field.spec.ts` "Escape in the licences search empties it…" |
| TYPE-SCROLL | `src/engine/core/engine.ts` `panInsteadOfScroll`; `e2e/type-scroll.spec.ts` |
| TEST-TOOLS | `scripts/scan-tests.txt` and `scan-tests.test.ts`; `dropFinishedTraceFiles` in `e2e/support/test.ts` |
| COVER-BLOB | `thumbnails.ts:41` `THUMB_REVOKE_GRACE_MS`; `LibraryCoverThumbnail.test.tsx:104` |
| COVER-EVICT | `LibraryCoverThumbnail.test.tsx:130` "mounted cards keep their pictures past the limit" |
| TEMPLATE-SAVE | `PaperTemplateSheet.notSaved.test.tsx:94`; `[PAGE-4] a template picture that storage refuses…` in `e2e/b4-pages.spec.ts` |
| SETTING-ORDER | `device.test.ts:520` "keeps a value set after space was freed, while an older write waits to retry" |

**Conflicts: none.** The two sides of the merge changed no file in common since their merge base `5a2b215b`
(`docs/KNOWN_ISSUES.md` differs on both lines of work from `c2e386eb`, but merged cleanly; both sides' entries are
there). No app code, test or baseline was edited during assembly.

**`scripts/scan-tests.txt`:** complete for the new tests. The new or changed tests that read repo files
(`scan-tests.test.ts`, `device.test.ts`, `templateImporter.test.ts`) are listed. `LibraryCoverThumbnail.test.tsx` and
`PaperTemplateSheet.notSaved.test.tsx` show no disk read, so they need no line. `scan-tests.test.ts` passes.

## Gate

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| `tokens:check` | 320/320 |
| Unit tests with coverage (`--maxWorkers=2`) | 445 files passed, 1 skipped; 5,939 passed, 2 expected fail, 3 skipped; statements 90.69 %, branches 81.37 %, functions 89.64 %, lines 92.37 % |
| `build`, `check:dist` | pass (419 files) |
| `check:bundle` | library entry 196.0 of 200 KB (**4.0 KB free**); editor 232.7 of 250 KB (**17.3 KB free**); precache 10.15 of 12 MB |
| `check:deps` | pass |
| `audit` | pass (4 moderate, no high or critical; `package.json` and the lockfile are unchanged from `c2e386eb`) |
| Browser, 8 CI projects | 1,775 tests: 1,618 passed, 157 skipped, **0 failed** |
| Visual baselines (part of the above) | 19 passed, 15 skipped; no baseline changed in this assembly |

The browser suite ran against one `build:e2e` output as shards 1 to 12 of 12 with 2 workers, each its own `heavy.sh`
job of 6.6 to 12.1 minutes. `CI=1` was set, as `scripts/ci.ts` does. The stages were run one by one, not through
`npm run ci`, so its "every project ran tests" check was done from the 12 JSON reports:

| Project | Passed | Skipped |
|---|---|---|
| `webkit-landscape` | 482 | 43 |
| `webkit-portrait` | 418 | 107 |
| `chromium-landscape` | 507 | 3 |
| `webkit-pro13` | 43 | 1 |
| `webkit-1024` | 44 | 1 |
| `webkit-split` | 45 | 1 |
| `webkit-slim` | 72 | 1 |
| `chromium-desktop` | 7 | 0 |

## Disk

- **Peak `test-results`: 319,364 KB (about 312 MB),** in shard 1. The other shards peaked between 76 and 214 MB.
  Sampled every 3 seconds, so a very short spike could be missed.
- This is per shard of about 148 tests, since each shard starts with an empty folder. The peak of one unsharded
  `npm run e2e` was not measured.
- Lowest free disk during the browser run: 19.7 GB.

## Left for the coordinator

- `docs/TASKS.md` still says T14k and T14r are "awaiting review", although `docs/notes/TEST-TOOLS-review.md` and its
  check are in this branch. Not edited (coordinator-owned).
- The library entry has 4.0 KB left of its 200 KB limit.

## Kavin's iPad list (at most 5 minutes, after the upload)

Note the step number if something looks wrong.

1. **Typing near the edge (2 min):** zoom in, add a text box near the bottom right of a page, and type a few lines with
   the on-screen keyboard, then dictate a sentence. The words you are typing should stay in view. Tap Done: the page
   should not be stuck or shifted. Open Find and close it: the page should not jump.
2. **Large text (1 min):** open the app in a Safari tab (the Home Screen app has no "aA" button, and your notebooks may
   not be there), raise the page zoom to 200 % with "aA", then open Settings and Pen options. Titles should wrap, labels
   should not overlap, nothing should slide sideways.
3. **Covers (1 min):** skip if you have 64 notebooks or fewer. In the Library, scroll to the bottom and back. Every
   notebook should show its cover, none blank.
4. **Picture as page template (1 min):** tap the page number, then the Paper & template icon at the bottom of the page
   list, then Custom, then "Import image or PDF page", and pick a picture. It should be listed and applied, and still be
   there after closing and reopening the app.
