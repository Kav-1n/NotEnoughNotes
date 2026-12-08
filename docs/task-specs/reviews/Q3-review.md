# Q3-review — Independent review of task Q3

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-hydrogen (high)**; you are
**claude-opus-5-5 (high)**, a different model family on purpose. Today is the date in your brief. Review as the
student who writes lecture notes in airplane mode, has the iPad killed from the App Switcher mid-sentence, edits the
same notebook offline on an iPad and a laptop, then reconnects both, and as the engineer who will maintain the
fault harness. Q3 owns the PRD §10 **Zero-Data-Loss** gate: cross-layer fault attacks on every invariant in
ARCHITECTURE §9 (`D1`..`D10`, `S1`..`S10`, `E1`..`E4`) and ADR-0003 §11 (`D1`..`D11`), the seeded `npm run test:faults`
gate, audio and archive interruption tests, and the orphan-page repair sweep.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/q3-faults` (branch
  `Kav-1n/q3-faults`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`, `5897`), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, `npm run test:faults`, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. Vitest at
  most `--maxWorkers=2`, Playwright at most `--workers=2`. WebKit only where Safari behaviour matters (here it does:
  `D11`, `E2`), under `nice -n 10`. No full CI from you.

## Hard rules

- **Read-only** except one file: `docs/notes/Q3-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): Q3 review`.
- Probe scripts go in `/tmp/nen-q3r/`. **Exception for probes:** to run your own tests against the real modules, you
  may create temporary files inside the worktree, named `src/test/faults/__probe__*.test.ts` (and, for production
  mutation experiments, a scratch copy of the module inside `src/test/faults/` only; never edit a file under
  `src/storage/`, `src/model/` or `src/sync/`), run them with `npx vitest run <file> --maxWorkers=1`, and delete them
  immediately. Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/Q3.md` (the contract, including "Coordinator rulings (2026-12-08)" `R1`..`R6`; the
   rulings override the text above them) and the author's note `docs/notes/Q3.md`.
3. The sections the spec names: PRD §5.2 (`ORG-4`), §5.6 (`SYNC-1`..`SYNC-6`), §5.9 (`AUD-1`), §7.2,
   §10 (Zero-Data-Loss);
   ARCHITECTURE §7.1..§7.7, §7.10, §7.11, §8, §9; ADR-0003 §4..§11 (especially §7, §10, §11.1..§11.11); ADR-0004
   §4..§12, §14, §16, §17; ADR-0007 §6; `B2.md`, `B2-fix.md` rulings 3 and 6, `docs/notes/B2.md`, `B1b-fix.md` ruling
   15, `B8.md` items 2 and 3, `B11.md`, `B11w.md`, `B11v.md`, `B14.md`, `docs/KNOWN_ISSUES.md`. Accepted ADRs and
   coordinator rulings are binding.
4. The diff. Read every changed file, tests included.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result and queued
   `npm run test:faults` result from `docs/notes/Q3.md`, check that they ran on the head you review (or on a head
   whose non-docs tree is identical), and record both. If either is missing or stale, say so; the coordinator queues
   one.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `R1`..`R6`, every row of
   the invariant matrix (`D1`..`D11`, `S1`..`S10`, `E1`..`E4`), the three Vitest files and `e2e/q3-faults.spec.ts` in
   `Q3.md` "Tests", and the `docs/KNOWN_ISSUES.md` edit: done, partly done or missing, with file:line evidence. Confirm
   nothing was edited outside the allowed paths and that `package.json` gained only the `"test:faults"` script (`R1`).
3. **Defects, highest value first:**
   - an invariant whose test would still pass if the invariant broke (a vacuous attack: the fault never fires, the
     assertion reads the wrong store, the happy path is asserted instead of the faulted one);
   - a fault schedule that is not seeded or not replayable (`Math.random`, `Date.now` or timers deciding a fault);
   - the repair sweep deleting something it should not (`D8`), or normal startup and post-pull `reconcilePurges`
     no longer O(1) per tombstone (`R2`);
   - any production file changed without a coordinator ruling (`src/storage/**`, `src/model/**`, `src/sync/**`,
     `src/features/**`), or any production timing constant changed (`R6`);
   - a data-loss finding hidden instead of committed as `test.fails` and reported (`R5`);
   - a test that is flaky under load: timeouts that pass only on an idle machine (`R4`);
   - a harness duplicated instead of reused (`createFaultyIdb`, `FakeDrive`, `FakeAuth`, `FakeLocks`,
     `FakeMediaCapture`, `createTestServices`).
4. **Focus for Q3.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Zero data loss first: break the invariants on purpose.** Pick at least **two** invariants (one `D`, one `S`;
     good picks are `D2`, `D8`, `S3`, `S4`) and mutate a **scratch copy** of the module under test inside
     `src/test/faults/` (or inject the same bug through a probe wrapper around the real module, for example an
     `ops.delete` before the `docs.put`, a purge that skips the `lastLocalAt > purgedAt` check, a `pageToken` that
     advances before commit). The corresponding Q3 test must **fail**. Record the invariant, the mutation, the failing
     test name and message. A test that stays green is a major defect (vacuous attack).
   - **Matrix coverage (`Q3.md` §2):** every ID has a `describe` or test block named after it; for each of `D1`..`D11`,
     `S1`..`S10` and `E1`..`E4` write one line in the probe table: fault injected -> assertion -> why it would fail if
     the invariant broke. Confirm `D11` covers the `pagehide` unload stash (`B1b-fix` ruling 15): `localStorage`
     `QuotaExceededError`, overlapping stashes, compare-and-remove race and recovery before `reconcilePurges`.
   - **Seeded, reproducible fault injection:** every property uses `fast-check` with `seed` and `path` read from
     `NEN_FC_SEED` and `NEN_FC_PATH`; a failing run prints
     `Reproduce with: NEN_FC_SEED=<seed> NEN_FC_PATH="<path>" npx vitest ...` and shrinks. Prove it: inject a failure in
     a probe, copy the printed command, and run it; the same counterexample must reproduce. Two runs with the same
     seed produce the same fault schedule (log or hash it). `REGRESSION_SEEDS` is replayed on every CI run.
   - **Repair sweep (`R2`, deliverable 4):**
     - `reconcilePurges({ scanOrphanPages: true })` is called from **one place**, `resolve('repair')` in
       `src/sync/engine/**` (or the call site is recorded as a follow-up if `resolve('repair')` did not exist); grep
       for other callers;
     - **`D8` safety check:** an orphan `pg:` whose `lastLocalAt > purgedAt`, or that has unuploaded `ops`, is
       recovered into a new notebook **before** it is purged; a crash between recovery and purge loses nothing; a `pg:`
       with no valid purge tombstone, or a `meta.notebookId` that matches a live notebook, is never touched;
     - **O(1) normal startup:** with 10,000 stored `pg:` docs and one tombstone, normal startup and post-pull
       `reconcilePurges` read no `pg:` header (count `readStoredMeta` calls or the `txLog`); only Repair scans them;
     - `docs/KNOWN_ISSUES.md` item updated only after the test exists.
   - **Gate and timing (`R4`, deliverable 5):**
     - `NEN_FC_RUNS` defaults to `25` in CI plus every `REGRESSION_SEEDS` entry; each Vitest fault file finishes in
       `≤ 25 s` on an idle machine and **no test exceeds its 20 s timeout under load**. Run the file with
       `NEN_FC_RUNS=25` once directly and once while a second heavy job occupies the queue (or while
       `uptime` shows load above the core count); record load average, wall time per file and the slowest test;
     - every property and E2E has an explicit timeout; no `setTimeout`-based sleeps that assume idle CPU;
     - `npm run test:faults` is outside `npm run ci`, runs `NEN_FC_RUNS=1000` (or `--runs N`, `--seed <int>`), and the
       note records total runs, seed ranges, stroke-loss count (`0`), convergence rate (`100%`) and p95 commit latency.
       Confirm the numbers by reading the runner's output file, not only the note.
   - **Findings (`R5`):** any `test.fails` is named with a finding ID, has a minimal seed, documents root cause and was
     reported to the coordinator; confirm `test.fails` flips to red when the bug is fixed (read the assertion, not the
     wrapper). No `.skip` or `.todo` hides a failing attack.
   - **No production timing constants changed (`R6`):** `git diff <base>...HEAD -- src/` must show no changed
     number in any debounce, compaction threshold, retention window, retry or unload constant; list every `src/`
     file touched and the ruling that allowed it (`R2` only).
   - **Audio and archives (`Q3.md` §3):** after `K` one-second `recChunks` writes and a dropped `nen-audio-rec:<id>`
     lock, `recoverOrphanRecordings` reassembles chunks `0..K-1`, updates `durationMs`, `blobHash`, `complete: false`,
     deletes `recChunks`, and at most the last `< 1 s` is lost; an interrupted `importBackup` after `k` of `N`
     notebooks leaves `1..k` intact and `k+1` with no half-written state; `Create safety backup & replace` aborts before
     purging when the safety export fails.
   - **Browser E2E (`R3`):** `e2e/q3-faults.spec.ts` is pinned to `chromium-landscape`, `webkit-landscape` and
     `webkit-portrait` and no other project; mid-write `page.reload()` and `page.close()` keep every committed stroke
     (reload and count); two-tab leadership handoff; `E4` active-stroke deferral of sync apply, compaction, GC and
     indexing; offline and online flips; a waiting SW update with failing IDB does not reload before
     `docStore.flush()` succeeds (`B14`). Run the spec on `chromium-landscape` only, one spec file, directly.
   - **Sync-specific:** `S2` holds across all runs (Drive media updates only for `k='dev'` and `k='export'`); `S5`
     quarantine leaves live docs unmutated after 3 retries; `S7` sign-out and `401`/`403` delete no local doc or blob.
   - **Unverified by design:** nothing here ships UI, so no axe or layout probes apply. Mark anything that needs the
     iPad **unverified**.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/Q3-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result and `npm run test:faults` result, each with head SHA and load average.
- An **invariant table**: ID -> fault injected -> assertion -> broken-on-purpose result (for the two or more you
  mutated) -> OK or DEFECT.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation, finding or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (the two real-iPad spot checks, swipe-kill from the App Switcher
  and offline edit on iPad plus desktop, always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.

## Coordinator rulings for this review (2026-12-08)

- Mutations (RT4a question 6): besides scratch copies and probe wrappers, you may mutate a production module in place
  to prove a Q3 test fails, which replaces the "never edit" clause in Hard rules for this purpose only. Use only files
  with no uncommitted changes, one mutation at a time; run the one test file, then restore the file at once with `git
  checkout -- <file>` (the only checkout allowed). Never commit a mutation; before your commit, `git status --short`
  shows only the review file.
- Spec ruling R7: one fault test file may run directly with `--maxWorkers=2` or fewer under `nice -n 10`. `npm run
  test:faults`, loops and coverage are queue-only; take them from the author's note.
- Spec ruling R8: cite ARCHITECTURE §9 for `D1`–`D10` and ADR-0003 §11 for `D11`.
