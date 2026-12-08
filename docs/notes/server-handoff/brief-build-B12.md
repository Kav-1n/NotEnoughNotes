You are the builder of task **B12, Palm shield, gestures, keyboard, Pencil events, scribble-to-erase, Test Pad and HUD**,
on NotEnoughNotes (Linux server). You run on Antigravity claude-opus-5-5; the reviewer will be gemini-4-carbon. Today is
2026-12-08 (UTC).

Read `AGENTS.md`, then `docs/task-specs/_build-common.md` and `_feature-common.md`, then `docs/task-specs/B12.md`
(binding, including its "Coordinator rulings" and every dated amendment) and only the docs it names. Your worktree is
a new child branch of the integration branch `Kav1n/feat-notenoughnotes-ipad-app`, which holds B0, B0t, U1, B1a, LX1,
B2, B2w, B1b (with B1b-fix Stage A), B14, B9 (with the B9i per-kind import seam), AM3b, the wave-3b owner blocks
(OB3b) and 20 s Vitest timeouts (`d6c083e`). Windows/PowerShell text in specs means the bash equivalents in
`_build-common.md`. Ignore Windows paths, the spec's worktree name and any builder or reviewer it names: you are the
builder.

Rules:
- `. scripts/env.sh` first in every shell; `npm ci` once. `E2E_PORT=5883`, `E2E_WORKERS=2`. Wrap every test command
  in `timeout`. Run long commands in the foreground, never as a detached `( … ) &` job: background jobs can die when
  your command session ends, and you would wait on a log that never fills.
- Handwriting feel and zero data loss outrank everything else. Stay inside the files B12 owns (the spec's allowed
  paths and its owner blocks in shared files).
- Playwright serves `dist-e2e/`: run `npm run build:e2e` after source changes, before any Playwright run. Develop
  with single test files and single specs.
- Server CPU rules (owner; full text in `AGENTS.md` Environment and `_build-common.md`): while building, check only
  what changed with `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` plus the test files you
  are working on. Focused Playwright runs: one spec file, `E2E_PORT=5883 E2E_WORKERS=2`, on
  `chromium-landscape` unless the check needs Safari behaviour; WebKit runs and loops under `nice -n 10`.
- Run the full CI once at the end (and again only after a fix), only through the wrapper of the shared server queue
  (at most 2 heavy runs server-wide; it may wait, and the `timeout` inside `-c` starts only when the run starts);
  never wrap it in `heavy.sh` yourself; keep the command on one line:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5883 -r "$PWD" -c 'timeout 2700 npm run ci'`
  Repeat or flake loops and multi-spec Playwright runs go through the same queue. If a Playwright worker hangs on
  teardown after the last test, kill only that process (never `pkill -f` with a pattern matching your own shell).
- Commit small and often on your branch with clear messages; never push; never edit coordinator-owned docs
  (`docs/STATUS.md`, `docs/TASKS.md`, `docs/CHECKPOINTS.md`, `docs/MODEL_ROUTING.md`). Write `docs/notes/B12.md`
  (outcome, files, commands and results, decisions, open issues, inspected screenshots).
- No live Google, no OAuth, no paid services. If anything needs a login, or the spec is ambiguous in a way that
  changes behaviour, ask the coordinator (`orca orchestration ask`) and end your turn.
- If you must stop for any reason (including quota), commit, leave a precise "Wind-down state" section in
  `docs/notes/B12.md`, then send worker_done.

Finish with worker_done: branch head, CI result (pass count and duration), and open issues.

Notes for B12:
- **First step:** merge B1b-fix Stage B's current head into your branch: `git merge --no-ff 9ba9fa8` (branch
  `Kav-1n/b1b-fix`, rulings 5 to 10 and 12 to 14 of `docs/task-specs/reviews/B1b-fix.md`; not yet re-checked or in
  the integration branch). It makes content follow the fingers (pan and fling), makes pinch zoom wait for the slop,
  adds window fallback pointer listeners, gives `gesture` and `pan` contacts a scheduler token, keeps palms out of
  `touchCount()`, makes a `'reject'` verdict on move act, and scrolls the mounted engine on a same-notebook `?page=`
  change. Read `docs/notes/B1b-fix.md` before you replace `minimalPanPinch`, and keep every Stage B test passing.
  `GesturesEnv.tools` is `EngineToolRegistry` (`activeId()`, `select(id)`).
- Stage B's ruling 11 (deterministic short-stroke timing in the E2E pen helper, `[GEST-1]` and other missing E2E
  checks) and ruling 15 (WebKit unload stash in `docStore.ts`) are still in progress. The coordinator tells you when
  Stage B lands in the integration branch; merge the integration branch then (and again before your final CI). Do
  not edit Stage B's files to anticipate those rulings. Until then, `e2e/editor-core.spec.ts:7` may fail on WebKit;
  that is Stage B's, not yours.
- B3, B3s, B4 and B5 build or merge in parallel: zero imports between them and B12 (B12.md Allowed paths). Where B12
  needs a seam one of them fills (`SelectionEnv.setPointerInterceptor` from B3s, hover preview from B3), code against
  the `B1b.md` contract and test with stand-ins; say so in your note.
- The palm shield decides whether a stroke is kept: any rule that drops ink needs a test proving a real Pencil stroke
  (pen pointer, pressure, with a resting palm) is never dropped, and the grazing replay keeps every point.
- Before your final CI, merge the integration branch (`git merge --no-ff Kav1n/feat-notenoughnotes-ipad-app`) so the
  CI and the review see the merged head.
