# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build (wave-1 fix loops, early starts of B2w and B1b, wave-3b specs) · **Last checkpoint:** CP-4d
(2026-12-07 11:55, Orca restart recovered) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`)
· **Target:** feature-complete, tested PWA ≈ 2026-12-09 evening (± 1 day)

## Machine rules (user, 2026-12-07)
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
- **Wave 1 (all built, CI green):**
  - B1a ink math: focused re-check FIX NEEDED at `8290804` (only Ruling 6: shape bounds; 1 minor, 2 nits) →
    rulings R1–R3 (`cff9d4b`) → fixed at `28cd986` (CI 9/9 on `131ed2a`) → second re-check ctx_970f8930ae9a
    (session 308278fa) running; default ruling for the open NaN case: `bakeTransform` returns the input unchanged.
  - B2 model, storage and history: built `a9433bf`; review FIX NEEDED (3 major, 5 minor, 5 nits; no data lost in
    the torture probes) → rulings `docs/task-specs/reviews/B2-fix.md` → fix loop ctx_3e6504c8b8ce (session
    e723ee0e), then a focused re-check by session 52922a0e. The API changes went to B2w (also in B2w.md's
    amendments).
- **Early starts (on unmerged, reviewed-in-parallel bases):**
  - B2w ctx_5f2da81099b1 (gemini-4-carbon, worktree `b2w-storage-wiring`) merges B2 `a9433bf` + U1 `bd7c9a3`.
  - B1b ctx_9b5f3387ab28 (claude-opus-5-5, worktree `b1b-engine`) merges B1a `b05e76b` + B2 + U1; builds the
    engine against `EngineDeps` first and leaves everything that needs `@/app/services` until B2w lands. It got
    the wave-3b seams message (2026-12-07): one `Path2D` outline fill, `editor.dockedPane`, `editor.puckAccessory`,
    `excludeFromTiles`, the B8 clock line, `ctx.selection`, paste-source and tap-handler registries.
  - Both hold their final `npm run ci` until the coordinator says the reviewed versions merged. Send them: (1) any
    **API** finding from the B2 review at once; (2) B1b: "B2w built, merge `Kav1n/b2w-storage-wiring`"; (3) both:
    "reviewed versions merged, merge the feature branch".
- **Specs ready:** B9, B11, B14 (wave 2); B3, B3s, B4, B5, B11w, B12 (wave 3a). AM3a companion amendments landed
  (`docs/notes/amend-w3a.md`).
- **Wave-3b specs** (common rules in the coordinator scratch `w3b-common.txt`): B1p + B3x ruled (P1–P7, X1–X12;
  stickers moved to a new B3e after wave 3b); B6 + B8 ruled (S1–S5, I1–I10, A1–A15; stored images JPEG/PNG only
  after a lossless metadata strip, ADR-0005 §7 amended 2026-12-07).
  Next batches: B13, B9b + B11v, B7, B10. Before wave 3b builds, the coordinator pre-creates empty wave-3b owner
  blocks in shared files and runs one amendment pass (B1b seams, B3/B3s/B12 clipboard and tape exceptions,
  ADR-0006 §5 actions, PRD owners, KNOWN_ISSUES, V1 backlog).

## Exact next steps
1. B1a re-check fix → focused re-check (308278fa) → if PASS: merge `Kav1n/b1a-ink-math` `--no-ff`, CI on the merge
   → CP-5 → start B1p (fresh opus, `b1p-pencil`, port 5886).
2. B2 fix loop → re-check → merge after green CI → tell B2w and B1b "reviewed versions merged".
3. Amendment pass (B1b seams, B3/B3s/B12 clipboard and tape exceptions, ADR-0006 §5 actions, PRD owners,
   KNOWN_ISSUES, V1 backlog, B11w uses the `notice` variant); then the drafts of B13, B9b + B11v, B7, B10.
4. When B2w's build is green (before its review): start B9, B11, B14 the same early way on top of B2w; B2w review
   by claude-sonnet-5-5.
5. Then wave 3a (B3, B3s, B4, B5, B12, B11w) on B1b → 3b (B1p, B3x, B6, B7, B8, B10, B13, B9b, B11v) → 4 (Q1, Q2,
   Q3, S1, V1) → H1. Builders: `--worktree new-child --base-branch Kav1n/feat-notenoughnotes-ipad-app`. Reuse idle
   sessions with `--terminal` (add `--worktree path:<dir>` to move them) when fresh starts fail under load.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth web client for Drive (needs the user's login) — at B11w Deliverable 9 (SP1 live spike).
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
