# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, **paused on the laptop 2026-12-07 ≈ 12:30 for the move to the Google Cloud server** ·
**Last checkpoint:** CP-4f (wind-down) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) ·
**Target:** feature-complete, tested PWA ≈ 2026-12-09 evening (± 1 day; re-estimate on the server)

## Server state (CP-5c, 2026-12-07 ~20:40 UTC)
- **Start with `docs/notes/server-handoff.md` section 10** (hand-over to an Antigravity coordinator).
- Merged and green on the server: B1a, LX1, B2, B2w, B1b (wave 1 complete). Built, not merged: B9 (`Kav-1n/b9-library`,
  CI unconfirmed) and B14 (`Kav-1n/b14-pwa`, CI 9/9, no review). Next: full CI + non-Claude review for B9, review for B14,
  then B11 and the wave-3a tasks. No workers are running. Rules: `AGENTS.md` Environment (Linux, `scripts/ci-slot.sh`).

## Moved to the server (2026-12-07)
- The owner moved NotEnoughNotes and its coordinator to `google-cloud-orca-server` (Linux). **Start with
  `docs/notes/server-handoff.md`**: per-task state and next step, open findings, pending rulings, owner items, and
  what was laptop-specific. Every branch is on `origin`; no laptop workspace had uncommitted work.
- Orca run, dispatch and session ids below and in `docs/TASKS.md` belong to the laptop's Orca. The machine rules
  below are the laptop's: confirm the CI cap, the Linux replacements for `scripts/env.ps1` and `scripts/ci-slot.ps1`
  and the push method with the owner before the first server CI run.

## Machine rules (user, 2026-12-07; laptop)
- **At most 2 full CI/E2E runs at once, machine-wide.** Every `npm run ci`, `npm run e2e` and multi-project
  Playwright run goes through `scripts/ci-slot.ps1` (call it by its chinook path from any worktree root:
  `powershell -NoProfile -NonInteractive -File <chinook>\scripts\ci-slot.ps1 -Port <port>`; `-Status` lists
  holders). It sets `E2E_WORKERS=2`. Every brief and handoff says so.
- **Remote:** `origin` = `https://github.com/Kav-1n/NotEnoughNotes` (private). After each merge into the feature
  branch the coordinator pushes it with the GitHub CLI credential helper (Git Credential Manager hangs on a hidden
  prompt): `$env:GCM_INTERACTIVE='never'; git -c credential.helper= -c 'credential.helper=!gh auth git-credential'
  push --no-verify origin Kav1n/feat-notenoughnotes-ipad-app`. Workers never push.
- **Restart recovery:** an Orca restart (10:00–11:15) killed every worker and its CI. `orchestration send` to each
  dispatch revived it (11:55). Snapshot branches `wip/*` exist; never merge them.

## Where we are
- Research R1–R6, ADRs 0001–0007, the PRD, `docs/ARCHITECTURE.md` and design (D1, D2, D2f) are done and accepted.
  Build rules: `docs/task-specs/_build-common.md` + `_feature-common.md`. Binding toolbar source:
  `docs/design/toolbar-rows.json`.
- **Merged:** B0 scaffold + quality gate (`f53cfa6`), B0t post-D2f token generator (`f17051b`), U1 UI kit and app
  shell (`d0deb93`, re-check PASS) plus its re-check follow-ups P1–P3 (`a48b6b4`; P4 → V1) and P5 (`68e9890`:
  SafetyBanner `notice` variant; `crop`, `square`, `pencil-line` icons).
- **Wave 1:**
  - B1a ink math: second re-check **PASS** at `76c30da` (9/9 items; 0 blocker, 0 major; minor R2-1 and nit R2-2
    are now B1p's ruling 8). Ready to merge; the merge needs a full CI because it brings U1 P5's `src/ui` changes.
  - B2 model, storage and history: built `a9433bf`; review FIX NEEDED (3 major, 5 minor, 5 nits; no data lost in
    the torture probes) → rulings `docs/task-specs/reviews/B2-fix.md` → B2 fixed at `b52c695` (full CI 9/9 in 1377 s
    through the queue) → focused re-check next. The API changes went to B2w
    (also in B2w.md's amendments).
- **Early starts (on unmerged bases):**
  - B2w (gemini-4-carbon, worktree `b2w-storage-wiring`, on B2 `a9433bf` + U1 `bd7c9a3`): built at `7a9d304`;
    typecheck, ESLint, Vitest with coverage, `check:dist`, `check:bundle` and its boot E2E green at `cbb281f`; the
    full CI has not run. Next: merge the reviewed B2 and the feature branch, full CI, review by claude-sonnet-5-5.
  - B1b (claude-opus-5-5, worktree `b1b-engine`, on B1a `b05e76b` + B2 + U1): mid-work, stopped cleanly at
    `0d5a529`. The engine building blocks are done and tested; `createEngine`, the harness, `src/app/editor`, E2E
    and the README are not started. Resume from "Wind-down state (2026-12-07)" in `docs/notes/B1b.md`; its seven
    seams are in `docs/notes/server-handoff/b1b-seams-2026-12-07.md`.
  - Both hold their final `npm run ci` until the coordinator says the reviewed versions merged. Send them: (1) B1b:
    "B2w built, merge `Kav1n/b2w-storage-wiring`"; (2) both: "reviewed versions merged, merge the feature branch".
- **Specs ready:** B9, B11, B14 (wave 2); B3, B3s, B4, B5, B11w, B12 (wave 3a). AM3a companion amendments landed
  (`docs/notes/amend-w3a.md`).
- **Wave-3b specs** (common drafter rules in `docs/notes/server-handoff/brief-w3b-drafter-common.txt`): B1p + B3x
  ruled (P1–P8, X1–X12; stickers moved to a new B3e after wave 3b); B6 + B8 ruled (S1–S5, I1–I10, A1–A15;
  stored images JPEG/PNG only after a lossless metadata strip, ADR-0005 §7 amended 2026-12-07).
  Next batches: B13, B9b + B11v, B7, B10. Before wave 3b builds, the coordinator pre-creates empty wave-3b owner
  blocks in shared files and runs one amendment pass, AM3b (list in `docs/notes/server-handoff.md` §5).

## Exact next steps
0. On the server: read `docs/notes/server-handoff.md`. Before the first CI run, confirm the machine rules with the
   owner: the CI cap, the Linux replacements for `scripts/env.ps1` and `scripts/ci-slot.ps1`, and the push method.
1. Merge `Kav1n/b1a-ink-math` `--no-ff`, full CI on the merge (the first server baseline) → CP-5 → push → start
   B1p (fresh opus, `b1p-pencil`, port 5886; ruling 8 carries B1a's R2-1 and R2-2) → tell B1b to merge.
2. B2: focused re-check by a Claude reviewer → merge after a green CI → push → tell B2w and B1b "reviewed versions
   merged".
3. B2w: merge the feature branch, full CI, review (claude-sonnet-5-5), fix loop, merge. When its build is green,
   start B9, B11 and B14 early on top of it.
4. B1b: resume; merge the reviewed B1a, B2 and B2w as they land; final CI; review (gemini-4-carbon); merge.
5. AM3b amendment pass and owner blocks (server-handoff §5), then the drafts of B13, B9b + B11v, B7, B10.
6. Then wave 3a (B3, B3s, B4, B5, B12, B11w) on B1b → 3b (B1p, B3x, B6, B7, B8, B10, B13, B9b, B11v) → 4 (Q1, Q2,
   Q3, S1, V1) → H1. Builders: `--worktree new-child --base-branch Kav1n/feat-notenoughnotes-ipad-app`.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
