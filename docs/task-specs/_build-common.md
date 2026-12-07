# Build task — common rules (applies to every B*, Q*, S*, V* task)

You are a build worker on **NotEnoughNotes** ("Made by Kav1n"): a free, offline-first iPad note-taking app with
excellent Apple Pencil handwriting, delivered as an installable PWA (ADR-0001) that syncs to the user's own Google
Drive. Today is 2026-12-07.

## Read first (in this order; stop when you have what you need)
1. `AGENTS.md` (repo root): mission, priorities, rules, environment, safety.
2. Your task spec (`docs/task-specs/<ID>.md`).
3. The ADRs your spec names (`docs/adr/`). **Accepted ADRs are binding.** If one is wrong or blocks you, do the
   smallest compliant thing and propose the change in your note; never silently diverge.
4. `docs/ARCHITECTURE.md` sections and `docs/PRD.md` features your spec names (once they exist), and `docs/design/`
   for any UI work (`README.md` first).
5. Research docs (`docs/research/*.md`) only where your spec points; read their Executive summary first.

## Workspace and git
- You work in **your own git worktree/branch** created by the coordinator. Commit there in small, logical commits
  with conventional messages (`feat(ink): …`, `fix(sync): …`, `test(engine): …`, `chore(tooling): …`).
- Never push, never rebase or rewrite history that exists on the parent branch, never commit secrets, `.env*`,
  OAuth client secrets, `node_modules`, build output (`dist/`, `dist-e2e/`), `.shots/`, or any file over 1 MB.
- Edit only the paths your spec allows. Root `package.json` / `package-lock.json` / root configs only if your spec
  says so. If you must add a dependency, justify it in your note (licence, size, version checked with `npm view`)
  and add it to `THIRD_PARTY_LICENSES.md`.
- **Never edit coordinator-owned files:** `docs/STATUS.md`, `docs/TASKS.md`, `docs/CHECKPOINTS.md`,
  `docs/MODEL_ROUTING.md`. Don't edit ADRs, PRD, ARCHITECTURE or design docs; propose changes in your note.

## Environment (Linux server, bash)
- Start every shell with `. scripts/env.sh` from the worktree root (nvm puts Node 26.14 / npm 11 on PATH); run
  `npm ci` once per worktree. Python 3 is available. Playwright browsers live in `~/.cache/ms-playwright`; if the
  revisions don't match `@playwright/test`, run `npx playwright install webkit chromium`.
- Other worktrees and projects run dev servers and Playwright at the same time. Ports come from `scripts/port.ts`
  (5310-5809); use your task's fixed `E2E_PORT` from the spec.
- **Server load rule (owner, 2026-12-07; the server is shared).** Run every `npm run ci`, `npm run e2e` and
  multi-project Playwright run through the queue, from your worktree root:
  `scripts/ci-slot.sh -p <your port> -c 'timeout 2700 npm run ci'` (`-c 'npm run ci -- --from e2e'` resumes from a
  stage; `-s` lists the slots and the load). It runs at most 2 at once and starts a run only while the 1-minute load
  (`uptime`) is at most 12, so it may wait. When the load is above 12, run only the focused specs you need. It sets
  `E2E_WORKERS=2`; set it yourself on any other Playwright run. If a Playwright worker hangs on teardown after the
  last test, kill only that process.
- Legacy `.ps1` / PowerShell instructions in older specs and briefs mean these bash equivalents.
- No Docker, WSL, Mac or iPad. No logins of any kind (Google, GitHub, Apple): if something needs one, stop and
  report it.
- **Never use ChatGPT, Codex or GitHub Copilot** in any form (user's rule).

## Quality bar (definition of done)
- TypeScript strict per ADR-0007 §2; no `any` without a comment explaining why; no disabled lint rule without a
  reason. Import boundaries per ADR-0002 §2.
- Tests for everything you build (ADR-0007): pure logic → Vitest (+ fast-check where ADR-0007 §4 requires it); UI →
  Testing Library and Playwright. E2E specs import `test`/`expect` from `e2e/support/test.ts`; titles start with
  the PRD feature IDs in brackets (`[INK-3] …`).
- `npm run ci` is **green** at your final commit. Paste the tail of its output in your note.
- **UI work:**
  - Follow `docs/design/` (tokens, components, iconography) exactly; no hard-coded colours, sizes, radii, shadows,
    durations or font stacks — use the CSS variables from `src/design/tokens.css`.
  - Light **and** dark themes; iPad landscape 1180×820 and portrait 820×1180, and every width from 320 pt to
    1366 pt (Split View, Stage Manager); finger, Apple Pencil, mouse/trackpad and keyboard.
  - WCAG 2.2 AA: contrast (light-mode accent text is `#7151B8`, never `#9373D1` on light surfaces), visible focus,
    VoiceOver names, keyboard operation of all chrome, 44×44 pt minimum targets, `prefers-reduced-motion`
    respected, text scales with the system size.
  - Maximum writing space: chrome is minimal, contextual and collapsible. No placeholder or lorem text, no
    "coming soon" stubs in shipped UI.
  - "NotEnoughNotes" with the subtle "Made by Kav1n" line appears only where the PRD/design says.
- No third-party network requests except Google APIs through `src/sync` (CSP in ADR-0002 §10). Fonts, icons and
  models are self-hosted.
- Verify library APIs against the installed package (`node_modules/…`) or official docs; never guess an API.
- Never lose user data: every write path is atomic and durable as ADR-0003 specifies.
- **Shared files several tasks extend** (coordinator rule, 2026-12-07): add to them only inside your task's marked
  block, so parallel branches merge cleanly.
  - UI strings: `src/ui/strings/en.ts` holds the `docs/design/ia.md` §8 catalog verbatim. A key the catalog lacks goes
    in your block with a provenance comment on the line above (`// src: <doc> §<section>`); U1's parity test checks
    both, and V1 folds added keys into `ia.md` §8. List added keys in your note.
  - Device-only settings: `src/app/services/device/keys.ts` (B2w; eleven owner blocks: B1b, B3, B3s, B4, B5, B8,
    B9, B10, B12, B13, B14); `AppServices` members: B2w's owner blocks (including `blobPins`, which B4 registers
    with), the matching seam line in `src/app/compose.ts` and the matching owner block of `TestServices` in
    `src/test/services.ts`. Fill both blocks: a real implementation from a non-`app` folder, or a structural fake in
    `src/test/` when yours lives in `app`, so B2w's mutual-assignability test stays green.
  - Editor seams (B1b creates them, wave-3a rulings 2026-12-07): the per-owner install blocks of
    `src/app/editor/installs.ts`; B1b's `SlotMap` owner block (`src/app/slots/`); the `EngineStrings` type and the
    `engineStrings.ts` builder blocks; the engine `DeviceSettings` type and `deviceSettingsAdapter.ts` blocks; the
    `EngineTopic`/`EngineSnapshots` blocks and the `ToolSettingsApi` B3 block. An owner (B3, B3s, B4, B5, B12) writes
    only inside its own block, in the files B1b.md gives it a block in.
  - B12 only: the marked `// B12` blocks of `src/engine/input/router.ts`, `gesture.ts` and `contacts.ts`, and one
    line in `src/ink/index.ts` (`export * from './scribble';`), the only edit any later task makes to that file.
  - E2E hooks: never edit `src/vite-env.d.ts` after U1. Add a `window.__nen.*` member through a `declare global`
    augmentation of U1's hooks interface in a file of your own, present only in e2e builds.

## Hand-off
- Write `docs/notes/<ID>.md`: outcome; files changed; commands/tests run with results; decisions (and why);
  deviations from ADR/ARCHITECTURE/PRD/design (with proposal); feature → test table (for feature tasks); open
  issues; recommended follow-ups; screenshots saved to `.shots/<ID>/` (UI tasks). Commit it.
- Then report via the Orca worker protocol in your preamble (`worker_done`) with a 5–10 line summary that includes
  your branch name and final commit hash. If blocked (login, payment, an ADR conflict you can't resolve), stop and
  report the blocker instead of working around it.
