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

## Environment (Windows 11, PowerShell 5.1, no Mac)
- Node.js 26 LTS is installed user-locally. **Every PowerShell session must first run** `. .\scripts\env.ps1`
  (from the repo root) to put `node`/`npm` on PATH. Example: `. .\scripts\env.ps1; npm test`.
- No `&&`/`||` in PowerShell 5.1 — use `;` and check `$LASTEXITCODE`. No heredocs: write a file, then pass it.
- Python 3.12 is available (`python`). Playwright browsers (Chromium, WebKit) live in `%LOCALAPPDATA%\ms-playwright`.
- There is **no Mac, no Xcode, no admin rights, no Docker/WSL** on this machine.
- Other projects run agents on this machine at the same time: use the dev/test ports your spec gives you.

## Safety & access (user's rules)
- If anything needs a login, signup, 2FA, payment or account approval (Google Cloud, Apple ID, GitHub repo
  creation, hosting), **stop and ask the coordinator** (who asks the user). Never work around it.
- Never deploy, publish or push anything without the user's explicit OK.
- Respect licenses. Record the license of every dependency, dataset, font, icon set or model you add.
- **Never use ChatGPT, Codex or GitHub Copilot** in any form (user's rule).
