# B11-review — Independent review of task B11

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student whose
lecture notes live on two iPads, and as the engineer who will maintain it. B11 is the headless Drive sync core: it
decides what is uploaded, what is applied, what is deleted on Drive and when. A bug here loses or resurrects notes
across devices, and the user finds out weeks later.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b11-drive-sync`
  (branch `Kav1n/b11-drive-sync`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. B11 has no E2E, but if `npm run ci` needs a port and it is taken,
  set your own (`$env:E2E_PORT = 5874`).

## Hard rules
- **Read-only** except one file: `docs/notes/B11-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B11 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b11r\`). **Exception for probes:** to run your own property and
  fault tests against the real modules, you may create temporary test files inside the worktree (name them
  `src/sync/__probe__*.test.ts` or `src/test/sync/__probe__*.test.ts`), run them with `npx vitest run <file>`, and
  delete them immediately. Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no live Google APIs and no network services that need accounts. Every probe runs against
  `FakeDrive`. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` and `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B11.md` (the contract, including "Coordinator rulings (2026-12-07)" and "Seams with
   B11w") and the author's note `docs/notes/B11.md`.
3. The sections the spec names: ADR-0004 in full (as amended, including the 2026-12-07 B11 rulings: §4 gunzip cap,
   §5 `sync.purgeTrashed`, §14 `nen-sync-status`, §15 `SyncHandle` and `src/test/sync/`); ADR-0003 §4–§6, §10, §11;
   ADR-0002 §2–§3 (§2 import rules are binding); ADR-0007 §4; ARCHITECTURE §4, §6.8, §7.4–§7.6, §7.11, §8, §9 (S1–S10,
   D8, D10, E4); PRD `SYNC-2`, `SYNC-3` (B11 owns the engine and Vitest rows), §7.2, §10 Zero-Data-Loss row.
   Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time (the property suites should
   finish within the spec's ≤ 60 s local budget). If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, the exact `index.ts` export list, every `config.ts` constant
   with its ADR citation and every listed test in B11.md (S1–S10 and D8 by name): done, partly done or missing, with
   file:line evidence. Every addition, rename or widening must be in the note. Confirm that no file outside the
   spec's Allowed paths changed.
3. **Defects, highest value first:** data loss, duplication or resurrection across devices; a Drive deletion that
   is not covered by a retained, confirmed snapshot; ADR-0002 §2 import rules and edits outside the allowed paths;
   test quality (properties that cannot fail, weak generators, unseeded randomness, fakes kinder than Drive, missing
   crash points, coverage gaps on risky branches).
4. **Focus for B11.** Prove each claim with your own probe, not only by reading the author's tests:
   - **FakeDrive fault matrix:** for every fault in ADR-0004 Verification (5xx, 429, rate-limit 403, storage full,
     timeout before and after commit, truncated or altered media, expired upload session, 401, invalid page token,
     root trashed or deleted) and every quirk (no ETags, duplicate names, stale lists, delayed changes), script it
     on push, pull, compaction and blob upload; the engine ends converged or with the right problem code, never with
     a lost or duplicated op. Check that FakeDrive is not kinder than Drive (duplicate-id create conflicts, list
     staleness, `sha256Checksum`).
   - **Zero data loss with fixed seeds:** run the `SYNC-2` property and the S1–S10 and D8 tests with the committed
     seeds, then with `NEN_FC_RUNS` raised (for example 500) and a few fresh seeds; add crashes at await points the
     author did not list. Every confirmed upload is reconstructible from live files plus retained snapshots at every
     step; no resurrected deletion; identical content on every device after quiescence.
   - **Leadership and push-on-hide:** only a visible tab holds `nen-sync`; on hidden the leader stops polling and
     releases after its push or 4 s; `pushOnHide()` awaits `docStore.flush()` before building the payload (a stroke
     committed just before hide is in the upload); a non-leader's `ifAvailable` attempt returns `'notLeader'` without
     waiting; followers mirror `nen-sync-status` and compute locally after two poll intervals of silence.
   - **Purge sweep idempotence:** run the sweep twice, after a crash between marker, local delete and Drive trash,
     and with `sync.purgeTrashed` half written; files are trashed (never deleted) exactly once, void markers end with
     `clearVoidMarker` last, and late files of a purged notebook are trashed, not applied.
   - **`adoptAccount`:** reachable only through `resolve('adoptAccount')` after the confirmed prompt; with a root on
     the new account it uploads `forceApply` snapshots of every local doc and only the blobs the root lacks, and a
     second device of that account converges; with no root it creates one as *Use a new folder* does; *Cancel*
     leaves the binding, local data and Drive untouched with sync off.
   - **Newer sync format:** a `sync/v2/` folder sets `sync.updateRequired`, stops every push and keeps v1 pulls;
     an `unsupported` container is kept unapplied and never deleted (S8); a newer-schema doc is applied read-only and
     never uploaded.
   - **Gunzip cap:** a small gzip bomb (payload expanding past 64 MiB) decodes to `corrupt` without allocating the
     expanded size (watch heap or count streamed bytes); arbitrary bytes never make the decoder throw.
   - **No network in tests:** stub or spy the global `fetch`, `XMLHttpRequest` and `WebSocket` so any real call
     fails the run; every Drive call goes through the injected `fetch`; no `googleapis.com` request leaves the
     process. No token, header, title or payload reaches a log, error message, diagnostic or `statusChannel`.
   - **Boundaries:** `src/sync` imports only `storage`, `model`, `platform`, `lib` and `yjs` (ADR-0002 §2); no `idb`,
     `fflate`, DOM-only or Node-only API in non-test `src/sync`; `fast-check` and `fake-indexeddb` only in
     `src/test/sync/**` and test files; `testing/` is not exported from `index.ts`; time, timers, RNG and ids are
     injected; no new dependencies.
5. Where you claim a bug, prove it: a failing input or seed, a quoted line, or a short script you ran.

## Output: `docs/notes/B11-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real Google Drive behaviour, SP1 questions, `CompressionStream`
  in Safari and real-device timing always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
