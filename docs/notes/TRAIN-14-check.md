# TRAIN-14-check: independent check of the train 14 assembly and of fix 1 (2026-12-23)

Branch `Kav-1n/train-14-check`, from `75db6f98`. By Claude Sonnet 5.6, who did not assemble the train or write the
fixes. `Kav-1n/train-14-fix1` (`cf097847`) is merged into this branch only (`7922a252`). No app or test file was edited
by this check. Nothing was pushed or deployed.

## Verdicts

| Part | Verdict |
|---|---|
| Train 14 assembly (`75db6f98`) | **READY**: 0 blocker, 0 major, 0 minor, 3 nit |
| Fix 1 (`75db6f98..cf097847`) | **READY**: 0 blocker, 0 major, 0 minor, 3 nit |

**Before any push:** train 14 contains train 13 (`c60d8fea`), so pushing it also publishes train 13. `PLAN.md` says
train 13 still waits for Kavin's sheet OKs.

## Part 1: the assembly

### 1. All nine parts are in

- For each merge, the added and removed lines of `merge-base..part` equal those of `merge^1..merge`: identical for all
  nine.
- `git show --remerge-diff` is empty for eight merges. Only `7c697eb9` (T14x) had a hand resolution, in
  `e2e/gestures-touch.spec.ts` cases 8 and 9. It follows `docs/notes/T14x-review.md`, the file hash is the stated
  `4bff95ecb86eac0e8c6c868f58d2d6b79d9cb3da`, and the spec passed here.
- `Settings.module.css`, `Forms.module.css` and `docs/KNOWN_ISSUES.md`: both parts' changes are there, with no
  duplicated added line.
- Parts that meet: `gestures-touch`, `t14-lazy`, `t14-reflow`, `t14-palm`, `search-field`, `b10-search`,
  `hf8-contact-hint`, `c6b-menu-arrows`, `hf4d-pen-window`, `p1-lazy-chunks`, `b6-images`, every project that runs
  them: 214 passed, 42 skipped, 1 failed (`hf8`, failure 2 below).

### 2. Containment and merge

`c60d8fea` (train 13), `7bdd8f4f` and `7548260b` are ancestors of `75db6f98`. The default branch, local and on GitHub
(`git ls-remote`), is `7548260b`, so it would fast-forward. `git merge-tree` gives the same tree as `75db6f98`.

### 3. Unexplained changes, secrets, size

Of 135 changed files, the only one no part explains is `docs/notes/TRAIN-14.md`. I found no key, token or password in
the added lines. The notes add `/tmp` paths, task IDs and the branch names, which is harmless. The largest new file is
`docs/images/readme/library.png` (233 KB). The six README images carry no metadata chunks, are already on the public
default branch, and the two I opened show sample notebooks only.

### 4. The three browser failures

1. **`b5-text.spec.ts:51`, `webkit-slim`: not caused by this train (proven).**
   - `search-*.js` is the search worker's script (MiniSearch), not a chunk of the lazy-loading split.
   - A probe held that script and reloaded 2.6 s after the last change (the index debounce is 2 s): the same page error
     **10 of 10 on `75db6f98` and 10 of 10 on `7bdd8f4f`**.
   - Unforced, both builds passed 60 of 60. With the test's own 1.5 s wait, the worker was not requested before the
     reload (10 runs each), so it takes a slow run for the two to overlap.
2. **`hf8-contact-hint.spec.ts:246`: a test that measures too early (fixed by fix 1).**
   - It also fails on `webkit-landscape`, not only portrait. Over 10 repeats on each of those two projects,
     `75db6f98` failed 4 of 20 (two 103 px overflows, two "Palm details not found") and `7bdd8f4f` failed 1 of 20
     ("Palm details not found").
   - With the wait added by fix 1: 40 of 40. So the settled layout has no overflow.
   - The 103 px form was not seen on the old build. Whether T14j makes the transient more frequent is **unproven** (the
     sample is small).
3. **Zoom Box frame 114 px off: an app fault in code this train does not touch.** The new test reproduces 113.98 px with
   the train's code and the old `ZoomBoxPane.tsx`. I did not repeat the assembler's run on `7bdd8f4f`.

### 5. Gate checks on `75db6f98`

`typecheck`, `lint`, `format:check` pass; `tokens:check` 320/320; unit tests 5,920 passed, 2 expected fail, 3 skipped.

### Findings (train)

1. **Nit, `docs/notes/TRAIN-14.md:84`:** "This train did not change the search boot, the worker or the test." The boot
   and the test are unchanged, but the worker's code did change (T14u: `src/features/search/text.ts`, which
   `core.ts` imports). The conclusion still holds (proof above).
2. **Nit, `docs/KNOWN_ISSUES.md:1062`:** the T12b "two clear buttons" entry is still open, although this train fixes it.
3. **Nit, `docs/KNOWN_ISSUES.md:1395`, `:1399`, `:1415`:** T14m, T14o and T14p are still "in progress for train 14".
   These lines were already so at `7bdd8f4f`.

## Part 2: fix 1

### Fix 1a: Zoom Box (`c463fb89`, app code). PASS

- **Cause proven:** yes. **Test fails without the fix:** yes, `frame x` 113.98 px on `webkit-landscape` and
  `webkit-portrait`.
- **Other page sizes, resize, rotation:** a probe imported `links.pdf` (612x792, a rotated page, 842x595), with the
  redraw delayed to 2.5 s, on `webkit-landscape` and `chromium-landscape`.
  - The canvas takes each page's aspect (0.77, 1.29, 1.41) before the redraw, and the frame never left the canvas.
    Reopening on the last page was also right before the first draw.
  - With the old component, the canvas was 300x150 at open, and kept the first page's 79x102 shape on the later pages
    until the redraw. The fix corrects both.
  - Viewports 820x1180, 320x800, 1180x560 and back: the frame stayed on the canvas before and after each redraw.
- **Nit, `src/app/editor/inkExtras/ZoomBoxPane.tsx:265`:** the new effect follows the page size only. After a resize the
  overview keeps its old size until the redraw, as before (the note says so).
- **Nit, same effect (read in the code, not seen in a shot):** on a change to a page of another shape, the old page's
  bitmap is now stretched to the new shape until the redraw (60 ms, longer while the Pencil is down).

### Fix 1b: `hf8` wait (`7f9a4103`, test). PASS

Cause proven as in failure 2. The failure without it is intermittent (4 of 20), not forced. No assertion changed.

### Fix 1c: `b5-text` allowance (`b5dc402c`, test). PASS

- **Cause proven:** yes (failure 1; the author's account agrees).
- **Fails without the fix:** with the worker held, the allowance removed fails 5 of 5; with it, 5 of 5 pass.
- **Narrow enough:** yes. It matches one WebKit message for one script name, and only from the reload on.

| Search worker script | `b5-text` with the allowance |
|---|---|
| deleted from the build (the server answers with HTML) | **fails**, `SyntaxError: Unexpected token '<'` (2 of 2) |
| answers 404 | **fails**, console errors (2 of 2) |
| request aborted | passes, but it also passes **without** the allowance: WebKit reports nothing |

- `b10-search` with the script deleted: 5 tests fail, so a real load failure is caught there.
- **Nit, `e2e/b5-text.spec.ts:12`:** a real block that WebKit words the same way ("access control checks") after a
  reload would be allowed in this file. `b5-text` does not test search, and `b10-search` has no such allowance.

### Checks on the merged tree (`7922a252`)

- `typecheck`, `lint`, `format:check` pass; unit tests 5,920 passed, 2 expected fail, 3 skipped.
- The three spec files, every project that runs them: **70 passed, 1 failed**.
  The failure is `e2e/b5-text.spec.ts:343` ("caret stays above a simulated soft keyboard", `webkit-landscape`), which
  fix 1 does not change. Rerun 20 times on this build: 20 passed. On `7bdd8f4f`: 19 passed, 1 failed the same way. It is
  an older intermittent failure and worth its own follow-up.
- `hf8` hint test, 20 times each on `webkit-landscape` and `webkit-portrait`: 40 of 40.

## What stays unproven

- No second full browser run, coverage, visual baselines, `build`, `check:bundle`, `check:deps` or `audit` by me. Those
  results are the assembler's and the fix author's.
- Anything on a real iPad.
- The fix author's second path (a worker started inside `pagehide`) was not rerun.

All browser runs went through `~/orca/shared/heavy.sh` with `--workers=2` and no retries. Temporary probe specs and the
old component were put in this worktree for those runs and removed; `7bdd8f4f` was checked out here (detached) to build
the old app.
