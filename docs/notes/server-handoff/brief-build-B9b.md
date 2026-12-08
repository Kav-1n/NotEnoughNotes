You are the builder of task **B9b, Smart Views**, on NotEnoughNotes (Linux server). You run on Antigravity
gemini-4-hydrogen; the reviewer will be claude-sonnet-5-5. Today is 2026-12-08 (UTC).

Read `AGENTS.md`, then `docs/task-specs/_build-common.md` and `_feature-common.md`, then `docs/task-specs/B9b.md`
(binding, including its "Coordinator rulings" and every dated amendment) and only the docs it names. Your worktree is
a new child branch of the integration branch `Kav1n/feat-notenoughnotes-ipad-app`, which holds B0, B0t, U1, B1a, LX1,
B2, B2w, B1b (with B1b-fix Stage A), B14, B9 (with the B9i per-kind import seam), AM3b and the wave-3b owner blocks
(OB3b). Windows/PowerShell text in specs means the bash equivalents in `_build-common.md`. Ignore Windows paths, the
spec's worktree name and any builder or reviewer it names: you are the builder.

Rules:
- `. scripts/env.sh` first in every shell; `npm ci` once. `E2E_PORT=5893`, `E2E_WORKERS=2`. Wrap every test command
  in `timeout`. Run long commands in the foreground, never as a detached `( … ) &` job: background jobs can die when
  your command session ends, and you would wait on a log that never fills.
- Handwriting feel and zero data loss outrank everything else. Stay inside the files B9b owns (the spec's allowed
  paths and its owner blocks in shared files).
- Playwright serves `dist-e2e/`: run `npm run build:e2e` after source changes, before any Playwright run. Develop
  with single test files and single specs.
- Server CPU rules (owner; full text in `AGENTS.md` Environment and `_build-common.md`): while building, check only
  what changed with `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` plus the test files you
  are working on. Focused Playwright runs: one spec file, `E2E_PORT=5893 E2E_WORKERS=2`, on
  `chromium-landscape` unless the check needs Safari behaviour; WebKit runs and loops under `nice -n 10`.
- Run the full CI once at the end (and again only after a fix), only through the wrapper of the shared server queue
  (at most 2 heavy runs server-wide; it may wait, and the `timeout` inside `-c` starts only when the run starts);
  never wrap it in `heavy.sh` yourself; keep the command on one line:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5893 -r "$PWD" -c 'timeout 2700 npm run ci'`
  Repeat or flake loops and multi-spec Playwright runs go through the same queue. If a Playwright worker hangs on
  teardown after the last test, kill only that process (never `pkill -f` with a pattern matching your own shell).
- Commit small and often on your branch with clear messages; never push; never edit coordinator-owned docs
  (`docs/STATUS.md`, `docs/TASKS.md`, `docs/CHECKPOINTS.md`, `docs/MODEL_ROUTING.md`). Write `docs/notes/B9b.md`
  (outcome, files, commands and results, decisions, open issues, inspected screenshots).
- No live Google, no OAuth, no paid services. If anything needs a login, or the spec is ambiguous in a way that
  changes behaviour, ask the coordinator (`orca orchestration ask`) and end your turn.
- If you must stop for any reason (including quota), commit, leave a precise "Wind-down state" section in
  `docs/notes/B9b.md`, then send worker_done.

Finish with worker_done: branch head, CI result (pass count and duration), and open issues.

Notes for B9b:
- The empty `// region B9b` block in `src/ui/strings/en.ts` is already there (OB3b); put every new key in it with its
  `// src:` comment. R1 is your only router exception.
- Write the marked blocks R3 lists, one purpose each, and list them in your note; B11v copies Smart Views through
  `library.smartViews` later (R7), so keep the accessor shape exactly as the spec gives it.
- Before your final CI, merge the integration branch (`git merge --no-ff Kav1n/feat-notenoughnotes-ipad-app`) so the
  CI and the review see the merged head.
- B9-fix2 is in flight on `Kav-1n/b9-library` (`reviews/B9-fix2.md`): U1's `Popover` placement and backdrop focus,
  the tree disclosure and `.shell button` rules in `Library.module.css`, `Library.test.tsx:432` and
  `e2e/library-core.spec.ts:436`. Keep your edits away from those rules and tests; the coordinator tells you when
  B9-fix2 lands, and you merge the integration branch then.
