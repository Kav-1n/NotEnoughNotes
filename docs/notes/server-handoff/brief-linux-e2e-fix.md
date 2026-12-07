Task: fix the Linux-only e2e failure on the integration branch (`Kav1n/feat-notenoughnotes-ipad-app`). Read `AGENTS.md` first
(Environment is Linux/bash: `. scripts/env.sh`; `npm ci` in your worktree). Do not run the full `npm run ci`.

Failure (deterministic on Linux WebKit, projects webkit-landscape and webkit-portrait; all else passes):
`e2e/u1-a11y-and-shell.spec.ts:367` "[TOOL-1] F3: single roving tab stop ..." fails at line ~441
`await expect(rovingItems.nth(i)).toBeFocused()` after `page.keyboard.press(ArrowRight/ArrowDown)`: focus stays on the
previous item (e.g. Pen, tabindex=-1, "inactive"). Chromium passes. Reproduce with:
`E2E_PORT=5871 npx playwright test e2e/u1-a11y-and-shell.spec.ts -g F3 --project=webkit-landscape --project=webkit-portrait --workers=2`
(run `npm run build:e2e` first if dist-e2e is stale). Decide whether it is (a) a real app bug in
`src/ui/toolbar/ToolbarCapsule.tsx` / `src/ui/status/SyncStatusIndicator.tsx` roving-focus handling on Linux WebKit
(e.g. buttons losing focus, keydown handling, rerender replacing nodes, focus() on a tabindex=-1 button), or (b) a test
timing problem (setViewportSize right before goHash; key pressed before the toolbar is ready). Fix the root cause. A real
bug gets fixed in src with a unit test; a test issue gets a deterministic wait (never a blind sleep, never weaken the
assertion). Note: `git stash list` in the main checkout has an unverified helper from the previous coordinator
(`setViewportAndFlush`); you may reuse ideas from `git stash show -p stash@{0}`, but do not pop it.
Then run the whole spec file `e2e/u1-a11y-and-shell.spec.ts` and `e2e/u1-geometry.spec.ts` on all 8 projects with
`--workers=2` and `timeout 1200`; all must pass. Also run lint, typecheck and prettier for touched files.
Write `docs/notes/LX1.md` (outcome, root cause, files, commands with results). Commit on your branch
(`fix(e2e): ...`); never push. Finish with worker_done.
