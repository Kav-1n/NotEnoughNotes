# B11w-fix — coordinator rulings on the B11w review (2026-12-08)

Review: `docs/notes/B11w-review.md` (`f892756` on `Kav-1n/b11w-review`), by gemini-4-neon, of `2fedc63` (code at
`4f81a53`) against `d703d9a` (integration `d42cd70` merged with B11 `20ffa82`). Verdict FIX NEEDED: 0 blocker,
2 major, 1 minor, 1 nit. The coordinator accepts findings 1 to 3, sends nit 4 to `KNOWN_ISSUES.md` (V1) and adds
rulings 4 and 6.

This is B11w's last fix round. The fixer is the B11w builder (claude-opus-5-5) in its worktree on
`Kav-1n/b11w-sync-ui` (port 5878), and gemini-4-neon re-checks. After that re-check, majors block the merge and
everything below major goes to `KNOWN_ISSUES.md`. Paths: B11w's allowed paths (`docs/task-specs/B11w.md`), the named
exceptions of its rulings, and those below. Work order: merge first, then rulings 2, 3, 1 (its string move touches
the files the others change), 4, and last the note and CI. B11w merges after B11's fix round.

## Merge first

Run `git merge --no-ff Kav1n/train-2` (`a8536a2`). Train 2 is integration `e32bf77` plus P1 library headroom
(`fcc5788`: `src/ui/strings/editor.ts`, `registerStrings()` and the catalogue guards), the Playwright
`globalTimeout` raised to 60 min (`01f0d6e`) and B3-fix3. It is not on integration yet (CI ticket 123); when it
lands, the coordinator tells you, and you merge `Kav1n/feat-notenoughnotes-ipad-app` as well. A dry run of train 2
with `2fedc63` is clean (it is part of the B11v base `41eb1b1`). Then run `npm run typecheck` and the B11w Vitest
files. If code that is not B11w's fails, ask the coordinator before you edit it.

## Ruling 1 (finding 1, major): library initial JS

Make the review's three moves and the `restore` move:

1. `src/app/sync/bootRedirect.ts` keeps the fast-path check and the synchronous `history.replaceState(…, '#/')`
   before any `await`, and loads `@/sync/auth/redirect` with `import()` only when an auth fragment is present. The
   token stays in memory only. Probe P1's guarantees must still hold, with tests: no IndexedDB open on the fast path,
   `#/` before the first `await`, and no token in the URL, history, console, diagnostics or `__nen.sync`.
2. Import `SyncStatusIndicator` and `ReconnectChip` from their own modules (`@/ui/status/SyncStatusIndicator`,
   `@/ui/status/ReconnectChip`) instead of the `@/ui/status` barrel, so they stay in the lazy compose chunk. Do not
   edit U1's files.
3. Inline the `app.syncUnavailable` fallback entry in `src/app/sync/lazy.ts` instead of importing `diagnostics.ts`
   statically.
4. Load `restoreTrashedNotebook` with `import()` inside the `trashedElsewhere` Restore handler, so `library` is not
   split.

Then move the B11w keys that only lazy chunks use out of `en.ts`, under P1's rules (`docs/task-specs/P1.md`
"Mechanisms"). They go in a catalogue under B11w's paths that the chunk registers with `registerStrings()`, or in
`src/ui/strings/editor.ts` (a named exception, following its layout) when only the editor uses them. The `en.ts`
region B11w keeps only the keys the library initial chunk needs, with their `// src:` notes.

Target: the stage 6 line "Initial JS (library entry, gzip)" is at most 189.0 KB, which is train 2's 188.0 KB plus
1.0 KB (B11 adds nothing to the initial chunk). Measure with `npm run build && npm run check:bundle` and put the
base and head bytes in the note, with the editor entry. If a move proves unsafe, say why in the note and stay
within +2.0 KB.

## Ruling 2 (finding 2, major): a silent renewal never navigates at an unsafe moment

In `src/sync/auth/webTokenAuth.ts`, silent mode checks again after `await leave()` and after
`await storePendingRedirect()`, right before `nav.assign()`. It checks that auth is not disposed, not signed out,
has a current session, is online and that `safe()` holds. If any check fails, it does not navigate and returns
`'unavailable'`, and it removes the stored pending redirect (best effort; it is single-use and expires after
10 min anyway). The next attempt follows the existing schedule, with no new retry loop.

Unit tests:
- hold `docStore.flush()` open while `idle` flips to busy (a stroke starts): no `nav.assign()`;
- the same while `storePendingRedirect()` is held open;
- sign-out and dispose during either wait: no navigation;
- the normal idle path still navigates exactly once.

## Ruling 3 (finding 3, minor): verified after Merge

After `await deps.sync.resolve('adoptAccount')` succeeds, persist `verified: true` through `auth.verify()` or a
helper that first re-checks `checkBinding() === 'match'`. Never mark the account verified before the rebind.

Tests:
- Merge, go offline and reload: auth is `verified` (offline), not `unverified`;
- a crash before adopt still shows S7 again.

## Ruling 4: the B11 fix round and E4

B11 fix rulings 3, 13, 14 and 16 need no B11w code change (the review checked each against `672029b`). Keep the E4
`it.fails` (`src/app/sync/integration.test.ts:917`) until B11's fix round merges. When the coordinator tells you,
merge integration and flip it to `it` in that merge commit, as its comment says. Ruling 17 is still in progress on
`Kav-1n/b11-drive-sync`.

## Ruling 5 (nit 4): KNOWN_ISSUES

The coordinator records it for V1: S15 sign-out announces the S7 key `sync.announceMergeCancelled`. The copy is
right; V1 may split the key. No change in this round.

## Ruling 6: CI and ticket 129

Ticket 129 (`timeout 4500 npm run ci`, sixth in line at 12:31 UTC) runs on whatever is on disk when its slot opens,
probably not before about 15:00. Keep it in the line and queue no second ticket while it waits.
- Commit each ruling when it is done, so every commit is consistent.
- Finish and commit before the slot opens. Once the run starts, change nothing in the worktree until it ends.
- Record in the note the head that was on disk when the run started.
- If the run started before every ruling was committed, or it fails, fix and queue once more with `timeout 4500`.

Light checks while you work: `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`, the B11w
Vitest files with `--maxWorkers=2`, and single B11w specs on `chromium-landscape` (WebKit for the sign-in spec) with
`E2E_PORT=5878 E2E_WORKERS=2`.
