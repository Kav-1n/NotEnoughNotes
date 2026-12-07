# NotEnoughNotes

*Made by Kav1n*

A note-taking app for iPad built around Apple Pencil handwriting. Planned features: Google Drive sync, offline
editing, PDF annotation, audio notes and handwriting search.

> Status: in development. See [`docs/STATUS.md`](docs/STATUS.md).

## For contributors and agents
Start with [`AGENTS.md`](AGENTS.md), then [`docs/STATUS.md`](docs/STATUS.md).

## Develop

Every PowerShell 5.1 session on Windows 11 must dot-source `scripts/env.ps1` first to put the user-local Node.js 26.14 / npm 11 toolchain on `PATH`:

```powershell
# 1. Put Node 26.14 & npm 11 on PATH for the current PowerShell session
. .\scripts\env.ps1

# 2. Install locked dependencies (zero unapproved lifecycle scripts)
npm ci

# 3. Start the local Vite dev server on this worktree's deterministic port (5310–5809)
npm run dev

# 4. Run the full 9-stage merge quality gate (format, lint, typecheck, tokens/contrast, coverage, build/dist/bundle, E2E, deps, audit)
npm run ci
```

- **Worktree ports (`scripts/port.ts`):** `npm run dev`, `npm run preview`, and Playwright's `webServer` derive a stable port in `5310–5809` from the checkout path with `--strictPort` so parallel worktrees never collide. Override with `$env:E2E_PORT = 5850` (or `$env:PORT`) if needed.
- **Playwright browsers:** Chromium and WebKit live in `%LOCALAPPDATA%\ms-playwright`. If the installed browser revisions do not match `@playwright/test`, run `npx playwright install webkit chromium`.
- **Visual review snapshots (`SHOTS=1`):** Set `$env:SHOTS = '1'` (and optionally `$env:NEN_TASK = 'B0'`) before `npm run e2e` to save per-project PNG screenshots under `.shots/<NEN_TASK>/` (gitignored).
