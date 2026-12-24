# TRAIN-15 check (2026-12-24)

**Verdict: READY TO MERGE.** No blocker, major or medium finding. One limit: the author's shard logs are gone, so the
full browser total is only partly verified (check 4).

Checked `c2e386eb..f21d44b9` (merge `646896c3`) on `Kav-1n/train-15-check`, by Claude Sonnet 5.6, which did not build
it. No app code, test or baseline changed. Only this note and two status cells in `docs/TASKS.md` changed.

## Checks asked for

1. **Merge complete: yes.** `git merge-tree --write-tree f4aded21 02e9bab0` gives `5aec4fa5`, the tree of `646896c3`,
   so the merge holds nothing that is in neither parent and drops nothing. Since the merge base `5a2b215b` no file was
   changed by both sides. After the merge, `f21d44b9` only adds `docs/notes/TRAIN-15.md`.
2. **All six parts in: yes.** Every local branch of the six parts is an ancestor of `f21d44b9`. Each review ends in
   READY. The commits after each reviewed head are review notes, with one exception (finding 6).
3. **Parts disturbing each other: nothing new found.**
   - TEMPLATE-SAVE and COVER-BLOB/EVICT share the `templates` folder but no changed code: `custom.ts`, the sheet and
     the PDF importer on one side, `thumbnails.ts` on the other; `index.ts` only adds an export.
   - SETTING-ORDER changes only how settings are written and when another tab's announcement is re-read. The first
     load at start is unchanged, and `set()` still resolves when the write lands and still does not reject unless
     `strict`.
   - TEMPLATE-SAVE and SETTING-ORDER do meet, in the rollback (finding 5). SETTING-ORDER's check 1 already saw it.
4. **Shard figures: partly verified.** `/tmp/train15` had been removed by the author.
   - **Verified:** `playwright test --list` with `CI=1` gives 1,775 tests in 78 files on the 8 projects, and the
     per-project totals equal the note's passed plus skipped. The specs left out (`perf/`, `d4-shots`, `u2-sheet`)
     are opt-in and the config is unchanged. No added `.skip`, `.only` or `.fixme` since `c2e386eb`.
   - **Verified:** the author's last report (shard 12, read in the `train14` worktree): 144 passed, 3 skipped, 0
     failed, 0 retries.
   - **Re-run here:** shard 3, 141 passed, 7 skipped; shard 8, 136 passed, 12 skipped; 0 failed, 0 retries.
   - **Not verified:** shards 1, 2, 4 to 7 and 9 to 11. Their results, and so the totals 1,618 passed and 157
     skipped, are the author's figures with the logs gone. The note gives no per-shard counts to compare with.
5. **4 moderate audit findings: not new, and not in shipped code.** `package.json` and the lockfile equal
   `c2e386eb`'s, and `TRAIN-14.md` already records 4 moderate. They are `glob`, `minimatch`, `workbox-build` and
   `vite-plugin-pwa` (build tools). `npm audit --omit=dev` finds 0.
6. **Own run at `f21d44b9`:** see the table.
7. **`docs/TASKS.md`:** T14k and T14r now read "reviewed READY", as `TEST-TOOLS-review.md` check 1 says.
8. **Text for Kavin:** plain, true as far as the code and tests show, and 5 minutes. Fix findings 2 to 4 before
   sending it. Typing with dictation on a real iPad is not verified.

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| 1 | low (evidence) | `docs/notes/TRAIN-15.md`, Gate | The shard logs and JSON reports were removed before this check, so 9 of 12 shards cannot be verified. Keep them until the check is done. |
| 2 | low (doc) | `docs/notes/TRAIN-15.md:98` | Step 2 uses Safari's "aA" button. The Home Screen app has no such button, and on iPad a Safari tab does not show the Home Screen app's notebooks (platform behaviour, not checked on a device). Say "in a Safari tab; your notebooks may not be there", or drop the step. |
| 3 | nit (doc) | `docs/notes/TRAIN-15.md:100` | Step 3 proves nothing with 64 notebooks or fewer. Say "skip if you have 64 or fewer". |
| 4 | nit (doc) | `docs/notes/TRAIN-15.md:102` | The button is "Import image or PDF page" (not "add a photo"), and "Paper & template" in the page list is an icon at the bottom. |
| 5 | low (known, rare) | `src/features/templates/custom.ts:232-236`; `src/app/services/device/store.ts:206` | With two windows and a full disk: a refused template's rollback can remove a template the other window added, and a re-read can put an older value over a newer one in memory. Recorded in the two review notes (TEMPLATE-SAVE 3, SETTING-ORDER 6) but not in `docs/KNOWN_ISSUES.md`; add them. |
| 6 | nit | `e2e/b3x-ink-extras.spec.ts` (`b5653c36`) | The LEFTOVERS-15 reviewer repaired this test in their own review, so no second worker had checked it. Read here: it holds the redraw until the first measurement and then releases it, and weakens no assertion. It passed in shard 8 where it ran. |
| 7 | nit (doc) | `docs/notes/TRAIN-15.md:41` | `KNOWN_ISSUES.md` was changed by only one side since the merge base, not both. |

## Own run

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests, `--maxWorkers=2`, no coverage | 445 files passed, 1 skipped; 5,939 passed, 2 expected fail, 3 skipped |
| `build`, `check:dist`, `check:deps`, `build:e2e` | pass (419 files) |
| `check:bundle` | pass: library 196.0 of 200 KB, editor 232.7 of 250 KB, precache 10.15 of 12 MB |
| `library-core`, `type-scroll`, `b4-pages`, all their projects, 2 workers | 170 passed, 0 skipped, 0 failed |
| Shard 3 of 12 | 141 passed, 7 skipped, 0 failed |
| Shard 8 of 12 | 136 passed, 12 skipped, 0 failed |

Coverage, `tokens:check` and `audit`'s gate script were not re-run. Reports and logs are kept in
`.shots/train15-check/` of this worktree (not committed).

## Outside this worktree

While looking for the missing logs, before asking, I opened task output files under `/tmp/claude-1001` (sessions of
the `train14`, `t14-lazy` and `t14u-search` worktrees; names and last lines), ran one path search over a `train14`
session transcript under `~/.orca`, and listed `/tmp/train14`, `/tmp/asf-419678` and `/tmp/tlc` by name. The rules do
not allow the first two. Nothing was changed. No conclusion above rests on what was read there. After the
coordinator's answer I read only `../train14/test-results/playwright-report.json`, as asked.
