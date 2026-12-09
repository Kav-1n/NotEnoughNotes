# AGENTS.md — rules for every agent working in this repo

## Mission
Build **NotEnoughNotes** (subtitle: "Made by Kav1n"), a polished, production-ready **iPad note-taking app** with
excellent Apple Pencil handwriting. Learn from Notability, Goodnotes, Apple Notes and others, then **improve on them**
(never clone them).

- **Priorities, in order:** UI/UX quality → handwriting/Pencil feel → reliability (never lose data) → feature
  breadth → maintainability. Never trade usability or reliability for more features.
- **Visual identity:** modern, minimal, distinctly original. Lavender-purple accent (`#9373D1`, light `#BCA5F2`),
  light theme on `#F8F7FC`, dark theme on `#222129` / `#191820`. Maximum writing space, no cluttered toolbars.
  Reference: `docs/design/reference/visual-direction.png`.
- **Platform:** iPad first (portrait + landscape, finger + Apple Pencil). Stack decided in `docs/adr/` (Phase 2).
- **Sync:** the user's own Google Drive, automatic, offline-first, conflict resolution with zero data loss.
- Prefer free and open-source technology. **No paid APIs, paid services or API credits.**

## Resume protocol (read in this order, stop when you have what you need)
1. This file.
2. `docs/STATUS.md` — current phase, last checkpoint, **exact next steps**. Short by design.
3. `docs/TASKS.md` — the task board. Find your task ID.
4. Your task spec in `docs/task-specs/<ID>.md`, then only the docs it names. Every research doc starts with an
   **Executive summary**; read that first and go deeper only if your task needs it. Never redo existing research.

## Docs map
| Path | What |
|---|---|
| `docs/STATUS.md` | Resume entry point: phase, checkpoint, next steps, blockers (coordinator-owned) |
| `docs/TASKS.md` | Task board: IDs, agent/model, status (coordinator-owned) |
| `docs/CHECKPOINTS.md` | Append-only progress log (coordinator-owned) |
| `docs/MODEL_ROUTING.md` | Which model does which task; quota notes; fallbacks (coordinator-owned) |
| `docs/KNOWN_ISSUES.md` | Open bugs and limitations |
| `docs/research/*.md` | Research outputs (competitors, UX, platform, sync, ink, content tech) |
| `docs/PRD.md` | Product requirements and scope (Phase 2) |
| `docs/ARCHITECTURE.md` | System architecture (Phase 2) |
| `docs/adr/NNNN-*.md` | Architecture Decision Records — the source of truth for decisions |
| `docs/design/` | Design system, tokens, IA, screen specs, mockups |
| `docs/task-specs/` | One spec per task (`_*-common.md` = shared rules per task type) |
| `docs/notes/<TASK-ID>.md` | One hand-off note per task (written by the worker) |

## Rules for workers
1. **Scope:** do only your task. Edit only the files your task spec allows.
2. **Do not edit coordinator-owned files** (`docs/STATUS.md`, `docs/TASKS.md`, `docs/CHECKPOINTS.md`,
   `docs/MODEL_ROUTING.md`). Write `docs/notes/<TASK-ID>.md` instead: outcome, files changed, commands/tests run with
   results, decisions (and why), open issues, recommended follow-ups.
3. **Git:** in your own worktree/branch, commit with clear messages (`feat(ink): …`, `fix(sync): …`,
   `docs(research): …`). If you share the coordinator's worktree (`--worktree current`), **do not commit, stash,
   reset or switch branches** — the coordinator commits. Never push, never create remote repositories.
4. **Decisions:** follow accepted ADRs. To change one, propose it in your note; never silently diverge.
5. **Verify, don't assume:** check library versions and APIs against official docs or the installed package. Cite
   URLs in research. Mark anything unverified as **(unverified)**. Today's date is in your task spec.
6. **Quality bar:** production quality, typed (TypeScript strict if the stack is TS), tested, accessible
   (WCAG 2.2 AA), iPad portrait and landscape (and narrow Split View widths). No placeholder or lorem content in
   shipped UI. 44×44 pt minimum touch targets.
7. **Never** commit secrets, `.env` files, OAuth client secrets, large binaries (> 1 MB) or `node_modules`.

## Environment (Linux server, bash; the project began on Windows/PowerShell)
- Node comes from nvm (`.node-version`). **Every shell must first run** `. scripts/env.sh` from the repo root.
  Example: `. scripts/env.sh && npm test`. (`scripts/env.ps1` is the legacy Windows equivalent.)
- **Server CPU rules (owner, 2026-12-07 21:42 UTC; they replace the old load-12 rule).** No fixed worker count, but
  heavy runs are queued and every run is thread-capped:
  1. Heavy runs (full CI, full Playwright suites or runs of more than one spec file, coverage runs, 10x/20x repeat
     or flake loops) go only through the shared server queue `/home/kav1nraavii/orca/shared/heavy.sh` (at most 2
     heavy runs at a time for both projects, first come first served), always by way of this project's wrapper:
     `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <task port> -r "$PWD" [-c '<command>']`
     (default command `timeout 2700 npm run ci`; `-s` prints the queue). Use that absolute path even if your
     worktree has an older copy, and never wrap it in `heavy.sh` yourself. Put `timeout` inside `-c` so the wait in
     line does not count against it; a Playwright worker can hang on teardown, so kill only that process.
  2. Threads: Playwright at most `--workers=2` (`E2E_WORKERS`, default 2), Vitest at most `--maxWorkers=2`
     (`vitest.config.ts` uses 1).
  3. While building, check only what changed: `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`
     (Prettier and ESLint `--cache` on changed files, incremental `tsc`, `vitest related`). Full lint, typecheck and
     CI run once, at the pre-review or pre-merge gate, through the queue.
  4. Long loops and long WebKit runs under `nice -n 10` (the queue adds it). Run WebKit only where a check needs
     Safari behaviour; use `chromium-landscape` otherwise.
  5. E2E runs against one `npm run build:e2e` output served by `vite preview` (Playwright starts it); rebuild only
     after source changes, never a dev server.
- Playwright browsers live in `~/.cache/ms-playwright` (`npx playwright install chromium webkit`).
- There is **no Mac and no Xcode**. Other projects (fitnessAppAttempt) run agents on this machine: use the ports your
  spec gives you.
- **Disk (owner, 2026-12-08 06:25 and 06:26 UTC; standing rule 2026-12-09 01:14 UTC, when the owner handed storage
  decisions to Elilarasi):** workers delete nothing except the copies they made under `/tmp` for their own work
  (probe, mutation, review or dry-run copies, temporary specs, build output), which they remove when they finish. The
  coordinator deletes, without asking each time, regenerable output (`node_modules`, `dist`, `dist-e2e`, `coverage`,
  `test-results`, `playwright-report`, `.vite`, `.cache` and similar caches) in workspaces whose task is merged into
  the integration branch, and `/tmp` copies whose work has merged. Before each deletion it checks that the head is in
  the integration branch, that no process runs inside it, and that no CI ticket, queued run or live worker uses it.
  Worktrees, branches, commits, unmerged or unpushed work, live workspaces, CI folders in use and screenshots the owner
  has not seen (`.shots`) stay; anything outside these limits needs Elilarasi's OK. If `df -h /` shows under 10 GB
  free, start no new workspace, `npm ci`/`npm install` or heavy run; let running work finish, and resume when free
  space is back above 10 GB. The coordinator checks `df -h /` before each new workspace.
- Any `.ps1`/PowerShell instruction in older specs and briefs means the bash equivalent above.

## Safety & access (user's rules)
- If anything needs a login, signup, 2FA, payment or account approval (Google Cloud, Apple ID, GitHub repo
  creation, hosting), **stop and ask the coordinator** (who asks the user). Never work around it.
- Never deploy, publish or push anything without the user's explicit OK.
- Respect licenses. Record the license of every dependency, dataset, font, icon set or model you add.
- **Never use ChatGPT or GitHub Copilot** in any form (user's rule). **Codex is allowed** for this project (Kavin, 2026-12-07); keep within the Pro-plan quota.
