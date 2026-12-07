# B2w-review — Independent review of task B2w

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-carbon (high)**; you are
**claude-sonnet-5-5 (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who
will rely on this app in every lecture, and as the engineer who will maintain it. B2w turns B2's headless storage
into the running app: it boots IndexedDB, builds the services every screen uses and decides what the user sees when
storage fails. A bug here shows "Saved" when nothing was saved, or hides the only way out (Export) when it matters.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b2w-storage-wiring`
  (branch `Kav1n/b2w-storage-wiring`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If a port is taken, set your own (`$env:E2E_PORT = 5873`).

## Hard rules
- **Read-only** except one file: `docs/notes/B2w-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B2w review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b2wr\`). **Exception for probes:** to run your own tests
  against the real modules, you may create temporary test files inside the worktree (name them
  `src/app/services/__probe__*.test.ts` or `src/features/export/nen/__probe__*.test.ts`), run them with
  `npx vitest run <file>`, and delete them immediately. Before you commit, `git status --short` must show nothing
  but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B2w.md` (the contract, including "Coordinator rulings (2026-12-07)",
   "Coordinator amendments (2026-12-07, B11w rulings)" and "Coordinator amendments (2026-12-07, wave-3a)") and
   the author's note `docs/notes/B2w.md`.
3. The sections the spec names: ARCHITECTURE §2, §4, §5 and §7.6 (as amended 2026-12-07), §8, §9 (D1, D7, D8, E4);
   U1.md §5 and §10–§13; B2.md Deliverables 1, 2, 4–7; ADR-0003 §5, §9, §10 (the `.nen` bullet, as amended
   2026-12-07); ADR-0006 §2, §8, §10; ADR-0002 §1–§3 (§2 import rules are binding); ADR-0007 §4–§5; PRD `SYNC-1`
   and §7.2. Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, every `AppServices` member, every `keys.ts` key and every
   listed test in B2w.md: done, partly done or missing, with file:line evidence. Check the note's `AppServices` and
   `DeviceSettings` tables against the code; every addition must be in the note. Confirm that no file outside the
   spec's Allowed paths changed, and that `en.ts` changed only inside B2w's block, each key with a `// src:` comment.
3. **Defects, highest value first:** a save state that lies (D1); lost or unreachable work when storage fails (D7);
   ADR-0002 §2 import rules and edits outside the allowed paths; test quality (tests that cannot fail, fakes that
   hide real-browser behaviour, missing negative cases, coverage gaps on risky branches).
4. **Focus for B2w.** Prove each claim with your own probe, not only by reading the author's tests:
   - **StrictMode:** a double mount under StrictMode runs `compose()` and `createAppServices` exactly once per page
     load; App receives `composition` and never calls `compose()`; App sits inside `ServicesProvider`.
   - **Boot order and splash:** steps 1, 3, 4 then composition 1, 2, 7 in that order (spy on each); the splash stays
     until `__nen.ready`; no IndexedDB, `VersionError` and `SecurityError` each replace the splash with the right
     full-screen message and Reload; a transient error keeps the splash and retries.
   - **`statusStore` feeds:** saving → saved only after the `ops` commit; `error` (Can't save) after 2 s of failing
     transactions with no second timer; storage full from `onProblem({ code: 'storage.full' })`; almost full on both
     sides of `ALMOST_FULL_FREE_RATIO = 0.1` and nothing for a `null` estimate; another tab from both `onBlocked` and
     `onVersionChange`, with the flush before it.
   - **Can't save keeps Export reachable:** with every transaction failing, Export notebook yields a `.nen` that
     holds the unsaved strokes, a missed doc or blob appears in `omitted` after the 2 s read race, and Retry calls
     `flush`. Writing stays possible throughout.
   - **`storageActions`:** with zero, one and two registered kinds the sheet shows exactly those buttons plus Export;
     a second registration of a kind replaces the first; each `Unsubscribe` removes only its own.
   - **`keys.ts` owner blocks:** commented, empty blocks for B1b, B3, B3s, B4, B5, B8, B9, B10, B12, B13 and B14
     (eleven), with the keys B2w.md §5 names noted in each; `AppServices` has the B1b (including `extensions`),
     B8, B11w, B12 and B14 owner blocks and `compose.ts` the matching seam lines.
   - **`__nen.services` absent from production:** build both modes; `git grep`/search `dist/` for `__nen.services`,
     `failNextTx` and `seedNotebook` (none in production); the hook is a `declare global` augmentation in B2w's own
     file and `src/vite-env.d.ts` is unchanged.
   - **Reconcile and GC after first render:** `reconcilePurges` then `runBlobGc` start only after `onFirstRender` and
     the first `scheduler.quiet()`, never block first paint and run once per session.
   - **`check:bundle`:** `fflate` and the `.nen` writer are absent from the Library's initial chunk, which stays
     ≤ 200 KB gz; record the before and after sizes.
   - **Boundaries:** no `yjs` import in `src/app/**`; no `src/test` → `app` import (the `TestServices` assignability
     test exists and can fail); `fflate` only in `features/export` (and `workers`); no import that breaks ADR-0002 §2;
     no new dependencies.
   - **E2E:** `e2e/b2w-boot.spec.ts` passes in `webkit-landscape`, `webkit-portrait` and `chromium-landscape`; any
     skip is reasoned and limited to the project that lacks the API.
   - **Coordinator amendments (2026-12-07, B11w rulings):**
     1. The B11w owner block of both `AppServices` and `TestServices` holds exactly one member, the optional
        `canCollect?` typed from B2's `runBlobGc` option; B2w never assigns it; `auth` and `sync` stay comments.
     2. A probe that assigns `services.canCollect` after `createAppServices` returns but before the GC runs sees
        the GC use it; with it absent, the GC uses B2's default (the GC reads it at run time, not at creation).
     3. B2w runs `reconcilePurges` only at boot (after first render and `quiet()`), never after a pull; nothing
        in B2w's code or note claims a B11w purge sweep.
   - **Coordinator amendments (2026-12-07, wave-3a):**
     1. `blobPins`: `collect()` returns the union of every provider's hashes, awaits async providers, and each
        `Unsubscribe` removes only its own provider; every GC run receives `pinned`, and a blob whose hash only a
        provider pins survives the GC.
     2. Flush: `hidden` and `pagehide` each call `docStore.flush()` once, directly; a value written by an
        `onBeforeFlush` callback is persisted by that flush.
     3. The B1b owner block of `AppServices` and `TestServices` lists `extensions`.
     4. The eleven `keys.ts` owner blocks exist and are empty; B2w writes none of the keys named in them.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B2w-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad storage eviction, quota estimates and Safari's
  `persist()` answer always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
