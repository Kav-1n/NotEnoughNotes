# B0-review — Independent review of task B0

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-carbon (high)**; you are a different
model family on purpose. Today is 2026-12-06. Review as the student who will rely on this app in every lecture, and
as the engineer who will maintain it. B0 is the scaffold and the `npm run ci` quality gate that **every later task
copies and trusts**, so a gate that silently passes is the worst possible defect.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b0-scaffold`
  (branch `Kav1n/b0-scaffold`). The author has finished and is idle.
- Base: `3ca1440`. The change under review is `git diff 3ca1440...HEAD` plus `git log 3ca1440..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools.
- Other worktrees run Playwright at the same time. If a port is taken, set your own (`$env:E2E_PORT = 5870`).

## Hard rules
- **Read-only** except one file: `docs/notes/B0-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B0 review`.
- Probe scripts and screenshots go in the OS temp dir (`$env:TEMP\nen-b0r\`) or the gitignored `.shots/`.
- **Exception for gate probes:** to prove that a gate really fails, you may create temporary probe files inside the
  worktree (name them `__probe__*`), run the gate, and delete them immediately. Before you commit,
  `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B0.md` (the contract) and the author's note `docs/notes/B0.md`.
3. ADR-0007 (all), ADR-0005 §1, §2, §9, §10, ADR-0002 §1, §2, §4, §10, ADR-0001. Accepted ADRs are binding.
   **Read the ADRs from the coordinator's worktree** (`C:\Users\kav1n\orca\workspaces\NotEnoughNotes\chinook\docs\adr\`,
   read-only): the copies in your worktree are older. Amendments made after B0 started that touch B0: `main.tsx`
   may also import `sync` (for `completeAuthRedirect()` only) in the ADR-0002 §2 table; the ink-first scheduler
   lives in `lib/scheduler`, not `engine/` (ADR-0002 §1, §3); ids are 16 base64url characters (ADR-0005 §9,
   ADR-0003 §1); the library route accepts `?q=` (ADR-0002 §4). Report every place where B0 follows the older text.
   **A4 amendments that touch B0** (rulings in `docs/task-specs/A4x.md`; the coordinator sent them to the author
   during B0):
   - F6: no `composite` and no root `references`. `tsconfig.json` is a plain IDE config extending
     `tsconfig.app.json`. `scripts/typecheck.ts` runs `tsc --noEmit -p` on each config independently.
   - F6: `src/workers` may import only `@/features/<x>/worker` (never the feature `index`), `@/ink`, `@/lib/pure`,
     `@/lib/ids` and `@/lib/sha256`.
   - F14: `index.html` has a referrer meta tag with `no-referrer`.
   - `rbush` types: B1b adds `src/engine/rbush.d.ts` later. B0 adds nothing, and `@types/rbush` stays banned.
4. The diff. Read every changed file, tests and scripts included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable and listed test in B0.md: done, partly done or missing, with
   file:line evidence.
3. **Defects, highest value first:**
   - correctness and edge cases; Windows path handling (spaces, backslashes, long paths) in every script;
   - security and privacy (CSP, third-party requests, secrets in config, user content in logs);
   - ADR-0002 §2 import rules and edits outside the spec's allowed paths;
   - test quality: tests that cannot fail, E2E that skip WebKit, weak assertions;
   - API/version misuse: verify library calls and config keys against `node_modules/…` or official docs;
   - UI: the branded shell matches `docs/design/` (light and dark, 1180×820, 820×1180, 320 pt); axe clean; no
     placeholder text.
4. **Focus for B0 — prove each gate fails when it should** (create a `__probe__` violation, run the single gate,
   record the exit code and message, delete the probe):
   - **typecheck:** a DOM reference (`document`) in `src/ink/` and in a worker file must fail; `any` misuse as the
     spec says. **Regression probe for A4 F6:** cross-folder imports must **pass**. Use one probe where
     `src/model` imports from `src/ink`, and one where `src/workers` imports a `src/features/<x>/worker.ts`. Either
     one failing with TS6307 is a blocker.
   - **lint boundaries:** one probe per ADR-0002 §2 rule family (cross-folder import not allowed by the table,
     relative import leaving its top-level folder, feature-to-feature import not through `index.ts`, importing
     `app` from outside `main.tsx`, React in a non-React folder, `@capacitor/*` outside `platform/capacitor/`, an
     ADR-0005 §10 excluded package, `src/test` imported by non-test code, a worker importing a feature `index` or `@/lib/scheduler`). Confirm the rules come from **one
     table** and that the table matches ADR-0002 §2 exactly (list any mismatch).
   - **format, unit, coverage thresholds, E2E (WebKit and Chromium):** a failing probe test fails `ci`.
   - **check:deps / licences:** the allowlist equals ADR-0007 §8; a disallowed licence fails (inspect the code path
     and, if possible, run it against a temp copy of a lockfile entry or a fake package in `$env:TEMP`); the
     `caniuse-lite` CC-BY-4.0 dev exception carries the approval date and cannot whitelist runtime packages;
     singletons (`yjs`, `prosemirror-*`) are enforced.
   - **bundle budgets:** library ≤ 200 KB gz and editor ≤ 250 KB gz are measured on real chunks and fail when
     exceeded (inspect the logic; explain how a later task's editor chunk will be identified).
   - **CSP and PWA:** `index.html` and Vite config give the CSP of ADR-0002 §10 in dev, preview and the e2e build
     (no inline scripts, no third-party origins except the Google APIs sync will need, workers allowed as the ADR
     says); manifest (`name`, icons incl. 80 % maskable, display, theme colours light/dark), iPadOS meta tags per
     R4a; the referrer meta tag (`no-referrer`); the service worker precaches the shell and the app loads offline in the E2E smoke test.
   - **ports:** `scripts/port.ts` derives a stable port in 5310–5809 per checkout path, honours `E2E_PORT`, and
     fails clearly (or moves on) when the port is taken; two worktrees cannot collide silently.
   - **tokens:** the generator output equals `docs/design/specimen/tokens.css` (or the documented superset) and
     is deterministic; fonts and icons are self-hosted with licence files; nothing loads from the network.
   - **hygiene:** `.gitignore` covers `node_modules`, `dist/`, `dist-e2e/`, `.shots/`, `.env*`, coverage output;
     `package.json` engines/packageManager/allowScripts per the spec; exact versions per ADR-0005 §1.
5. Where you claim a bug, prove it: a failing input, a quoted line, a screenshot path, or a short script you ran.

## Output: `docs/notes/B0-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **gate probe table**: gate → probe → expected → actual exit code/message → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad behaviour always is).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
