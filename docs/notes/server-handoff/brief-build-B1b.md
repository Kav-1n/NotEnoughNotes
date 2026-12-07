# B1b build: launch brief (coordinator, 2026-12-07)

You are the **B1b** build worker on NotEnoughNotes ("Made by Kav1n"): the engine core every stroke, page and tool runs
through. Today is 2026-12-07. Handwriting feel comes first: low latency, no dropped or wobbling ink, smooth pan and
zoom. Reliability next: never lose a stroke.

**Read, in this order:** `AGENTS.md`, then `docs/task-specs/_build-common.md` and `_feature-common.md`, then
`docs/task-specs/B1b.md` (including its coordinator rulings, the B11w amendments and the wave-3a amendments at the end)
and the docs it names, then `docs/task-specs/reviews/B1b-review.md`. The review spec lists what your reviewer
(gemini-4-carbon, high) will check, so meet it before you report.

**Workspace:** your own worktree `..\b1b-engine` on branch `Kav1n/b1b-engine`, created from
`Kav1n/feat-notenoughnotes-ipad-app` at `its HEAD at creation (2bec880 or a later docs-only commit)`. Commit there in small conventional commits. Never push. Never edit
coordinator-owned files (`docs/STATUS.md`, `docs/TASKS.md`, `docs/CHECKPOINTS.md`, `docs/MODEL_ROUTING.md`).

**Early start on unmerged dependencies (read this first).** B1b depends on B1a, B2, U1 and B2w. B1a, B2 and U1 are
built with green CI and in review; B2w is being built in parallel by another worker. You start now so the engine is
not waiting on them:

1. In your worktree, first merge, with normal merge commits (no rebase, no squash):
   `git merge --no-ff Kav1n/b1a-ink-math` (B1a at `b05e76b`, review fixes in, re-check running),
   `git merge --no-ff Kav1n/b2-model-storage` (B2 at `a9433bf`, review running) and
   `git merge --no-ff Kav1n/u1-ui-shell` (U1 at `bd7c9a3`, re-check running). Then run `npm ci` once
   (`node_modules` is not shared).
2. **Order your work so nothing imports `@/app/services` until B2w has landed.** Build the engine (`src/engine/**`)
   against `EngineDeps` (B1b Deliverable 2, ARCH §6.4) with the real B1a and B2 modules and test fakes: camera,
   layout and virtualisation, the input router, tiles, wet ink and prediction, overlay, spatial index, registries,
   actions, history wiring, traces, diagnostics, the install stubs and the built-in ballpoint. Leave `EditorScreen`,
   composition step 3 and anything that needs `useServices()`, `createTestServices` or the device store for last.
3. Build against the APIs as B1a.md, B2.md, U1.md and their notes (`docs/notes/B1a.md`, `docs/notes/B2.md`,
   `docs/notes/U1.md`) describe them. Where the code on those branches differs from a spec, the code wins for names
   and signatures; list every difference in your note. Never edit their files to make your work fit: report the
   problem to the coordinator.
4. The coordinator messages you when B2w is built (merge `Kav1n/b2w-storage-wiring` then) and again when the reviewed
   versions have merged into `Kav1n/feat-notenoughnotes-ipad-app` (merge it then, normal merge commit). Review fixes
   may adjust APIs; adapt to them. Do not start your final `npm run ci` until the second message, unless the
   coordinator tells you otherwise.

**Machine:** shared and heavily loaded. Other projects run Playwright and Vitest all the time and CPU is near 100 %.
- Run `. .\scripts\env.ps1` first in every shell.
- Playwright: set `$env:E2E_WORKERS = '2'` and `$env:E2E_PORT = '5876'`.
- Run long commands (`npm run ci`, Playwright, benches) in the background and wait for the completion notification.
  Don't poll in tight loops. Never kill processes you did not start.
- A timeout is not a pass. If a test times out, find out why before you report.

**Done means:**
- every deliverable and acceptance item in your spec is met;
- `npm run ci` is green at your final commit (paste the tail of its output in your note);
- `docs/notes/B1b.md` is committed;
- you send `worker_done` with the branch, the final commit hash and a 5–10 line summary: what landed, the engine names
  wave 3a imports (every rename against B1b.md's seams), string keys added (with their `// src:` lines), deviations
  or ADR proposals, and open issues (desktop benches against ADR-0002 §11; iPad numbers stay unverified).

**Questions:** if the spec is ambiguous in a way that changes behaviour, or an interface other tasks depend on, ask the
coordinator and keep working on independent parts while you wait. Stop and report anything that needs a login,
payment or account approval.
