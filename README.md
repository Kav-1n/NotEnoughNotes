# NotEnoughNotes

_Made by Kav1n_

NotEnoughNotes is an iPad notebook for classes, reading and fieldwork. Write with Apple Pencil, sketch a diagram beside your notes or mark up a handout as you read.

**[Open NotEnoughNotes](https://notenoughnotes.pages.dev)** in Safari on your iPad. To install it, tap **Share** → **Add to Home Screen** → **Add**. Open it from the new icon and let it load once while you're online.

## Good to know

It's free to try in your browser. You can start without an account. Your notes stay on your device unless you set up sync or share them yourself. The app is still in development, so keep a backup of important work.

![A leaf drawn in green ink with highlighted labels for the blade, veins and petiole](docs/images/readme/leaf.png)

## Write and sketch

- **Pens.** Choose a colour and width, save a favourite pen as a preset, or switch to the highlighter or eraser.
- **Shapes.** Draw and hold to straighten a line or tidy up a triangle, rectangle or ellipse.
- **Lasso.** Circle handwriting to move, duplicate or recolour it. Undo and redo edits as you go.
- **Zoom Box.** Write at a larger size while keeping the full page in view.
- **Paper.** Try lined, grid, dotted, blank, Cornell or music paper. Duplicate pages and change their order.
- **Text and images.** Type in a text box or add a photo and crop it on the page.
- **Audio.** Allow microphone access to record while you write. Play the recording back in your notebook.

## Organise your library

- **Folders and tags.** Group notebooks by subject, tag them by topic and star the ones you use most.
- **Smart Views.** Save a filter by tag, date or starred status. Matching notebooks appear automatically.
- **Trash.** Restore a deleted notebook or folder within 30 days, unless you permanently delete it first.

![Library with ten notebooks, three folders, starred notebooks and first-page previews](docs/images/readme/library.png)

## Read and review

- **PDFs.** Import a handout, write directly on it and export a PDF with your annotations.
- **Study Tape.** Cover answers as you revise. Tap a strip to check your work.
- **Presenting.** Hide the toolbar in presentation mode or use the laser pointer to draw attention to a detail.

![A PDF lab worksheet with handwritten answers about seedling growth](docs/images/readme/lab.png)

- **Search.** Find notebooks by title or tag. Search typed notes and PDFs with selectable text.
- **Handwriting search.** Download the English recognition model once (83 MB) to search handwriting on your device, even offline.

![Search results for biology grouped by notebook title and PDF text](docs/images/readme/search.png)

## Work on your iPad

- **Offline.** Keep writing without a connection. Export a backup before clearing site data.
- **Sync and backup.** Export and restore a library backup in Settings. Optional Google Drive sync requires a Google account and a build with sign-in enabled.
- **Appearance.** Switch between light and dark mode or follow your device settings.
- **Accessibility.** Use keyboard shortcuts and skip links to navigate. The app follows your reduced motion preference.

![Dark mode with handwritten field notes comparing sun and shade](docs/images/readme/dark.png)

<img src="docs/images/readme/split.png" width="420" alt="Starred maths, art, French and biology notebooks in narrow Split View">

Screenshots use sample notes in Chromium at iPad screen sizes. Apple Pencil input was simulated. These captures don't verify handwriting feel or Safari behaviour on a physical iPad.

## For contributors and agents
Start with [`AGENTS.md`](AGENTS.md), then [`docs/STATUS.md`](docs/STATUS.md).

## Develop

Every shell must source `scripts/env.sh` first (Linux/bash; nvm puts Node 26.14 / npm 11 on `PATH`). On Windows use `. .\scripts\env.ps1` in PowerShell 5.1 instead:

```bash
# 1. Put Node 26.14 & npm 11 on PATH for the current shell
. scripts/env.sh

# 2. Install locked dependencies (zero unapproved lifecycle scripts)
npm ci

# 3. Start the local Vite dev server on this worktree's deterministic port (5310–5809)
npm run dev

# 4. Run the full 9-stage merge quality gate (format, lint, typecheck, tokens/contrast, coverage, build/dist/bundle, E2E, deps, audit)
npm run ci
```

- **Merge gate & partial reruns (`scripts/ci.ts`):** Only a full 9-stage `npm run ci` run counts as a merge pass. Local reruns with `npm run ci -- --from <stage>` keep exit `0` when the remaining stages pass, but print `PARTIAL - NOT A MERGE PASS`.
- **Stage 9 (`audit`):** Runs `npm audit --audit-level=high --omit=dev` as the blocking gate (ADR-0007 §7), then prints a full `npm audit` for information only. Because `npm audit` queries the npm advisory endpoint, Stage 9 requires network access and fails when offline.
- **Unit test isolation (`vitest.config.ts`):** The `node` Vitest project runs in a shared worker (`isolate: false`) with automatic `restoreMocks`, `unstubGlobals`, and `unstubEnvs`. Never rely on or mutate cross-file state; storage unit tests must create a fresh `IDBFactory` (`new IDBFactory()`) or unique IndexedDB database names per test.
- **Worktree ports (`scripts/port.ts`):** `npm run dev`, `npm run preview`, and Playwright's `webServer` derive a stable port in `5310–5809` from the repository root path with `--strictPort` so parallel worktrees never collide. Override with `E2E_PORT=5850` (or `$env:PORT`) if needed.
- **Playwright browsers:** Chromium and WebKit live in `~/.cache/ms-playwright` (Linux) or `%LOCALAPPDATA%\ms-playwright` (Windows). If the installed browser revisions do not match `@playwright/test`, run `npx playwright install webkit chromium`.
- **Visual review snapshots (`SHOTS=1`):** Set `SHOTS=1` (and optionally `NEN_TASK=B0`) before `npm run e2e` to save per-project PNG screenshots under `.shots/<NEN_TASK>/` (gitignored).
