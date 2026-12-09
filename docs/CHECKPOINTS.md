# Checkpoints (append-only, coordinator-owned)

Newest at the bottom. Each entry: date/time (EST), phase, what landed (commits), decisions, next.

---

## CP-0 — 2026-12-06 15:07 — Phase 0 bootstrap
- Repo: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\chinook`, branch `Kav1n/feat-notenoughnotes-ipad-app`
  (base `master`, no remote — never push without the user's OK).
- Landed: `AGENTS.md`, `CLAUDE.md`, `.gitignore`, `scripts/env.ps1` (Node 26.14.0), docs skeleton
  (STATUS, TASKS, CHECKPOINTS, MODEL_ROUTING, KNOWN_ISSUES), visual reference
  `docs/design/reference/visual-direction.png`, research specs R1–R6 in `docs/task-specs/`.
- Decisions: Orca orchestration with Antigravity workers (Gemini + Claude mix; Codex/Copilot/ChatGPT forbidden;
  Claude Code account last resort). Stack decision deferred to Phase 2 ADR-0001 after research.
- Next: launch research wave 1 (R1, R3, R4a, R5), then wave 2 (R2, R4b, R6).

## CP-1 — 2026-12-06 15:40 — Phase 1 research complete
- Landed (commits `88de836`, `5d2f6ec`, `af3caae`, and the R4a commit): research docs R1 (Notability + Goodnotes),
  R2 (Apple Notes + 13 other apps), R3 (iPad UX, Pencil, gestures), R4a (WebKit Pencil platform), R4b (native vs
  hybrid delivery), R5 (Drive sync, OAuth, CRDTs), R6 (ink, recognition, search, PDF, text, audio), with notes in
  `docs/notes/R*.md`. All reviewed by the coordinator.
- Decisions: ADR-0001 accepted — TypeScript web core, installable PWA first (floor Safari/iPadOS 18.4), optional thin
  Capacitor shell later with the user's OK. Light-mode accent text needs `#7151B8` (R3 contrast check).
- Running: D1 design system (ctx_7a409fac2c2f).
- Next: ADR-0002..0007, PRD, ARCHITECTURE (coordinator); A4 review; B0 scaffold; D2 mockups after D1.

## CP-2 — 2026-12-06 17:25 — Core ADRs accepted, B0 started
- Landed: `6d778d4` D1 design system (tokens.json, 244/244 AA contrast checks, iconography, brand, components,
  specimen, shots); `3ca1440` ADR-0002 (app architecture + ink engine, amended), ADR-0005 (content libraries:
  exact dependency table, pdf.js, export, TipTap, MiniSearch, recognition, images, audio, licences), ADR-0007
  (testing + `npm run ci` gate, amended), `_build-common.md`, `_review-template.md`, A2 and B0 specs.
- Decisions: recognition = in-house TrOCR on `onnxruntime-web` (no transformers.js: sharp/LGPL deps); export =
  `@cantoo/pdf-lib` + fontkit with static fontsource files (WOFF2 supported); pdf.js 6 has no `isEvalSupported`
  → `enableXfa:false`, scripting never used; precache ≤ 12 MB raw; `check:deps` (licences + singletons +
  exclusions); `harness/` added to the ADR-0002 module map.
- PRD (A2, gemini-4-neon-high) delivered; coordinator resolutions of its 23 *(proposed)* items and 5 open
  questions are being applied before commit.
- Running: B0 scaffold + quality gate (gemini-4-carbon-high, worktree `b0-scaffold`, dispatch ctx_ebe75f4be9c5).
- Next: commit PRD; ADR-0003/0004/0006 + ARCHITECTURE; B0 review and merge; A4, D2; wave 1 (B1 ∥ B2 ∥ U1).

## CP-3 — 2026-12-06 20:05 — All ADRs, PRD, architecture and D2 design accepted
- Landed: `c58e45c` PRD accepted + ADR-0003 (document model, storage, history); `e5781e9` ADR-0004 (Drive sync and
  auth), ADR-0006 (input, gestures, layout classes, platform bridge), `docs/ARCHITECTURE.md` (module map, flows, §6
  interface contracts, §12 build waves), `_feature-common.md`; `dc480ec` D2 (IA, 12 screen specs, 12 zero-network
  HTML mockups, 42 verified shots: 0 px overflow, 0 hit-target violations, canvas 93.6–96.2 %, Focus 99.8 %).
- Decisions: B1 split into B1a (pure ink math) and B1b (engine core); B2 owns `lib/ids` and `lib/scheduler`;
  features plug in via `install(deps)` and registries, never import `sync`; one strings catalog
  `src/ui/strings/en.ts`; S1 owns the security gate, Q2 is accessibility only. D2 proposals accepted: radial hub
  44 pt (components.md §5.3), bare `R` → `palette.radial` (PRD §6.3, ADR-0006 amended), library `?q=` param
  (ADR-0002 amended), Drive-folder-trashed / update-required / finger-draw tip strings (ia.md §8), title hidden
  below 860 pt; Stage Manager safe-area check moved to H1.
- B0: licence exception approved for dev-only `caniuse-lite` (CC-BY-4.0); B0 has 4 commits and is finishing ci.
- Next: A4 architecture review ∥ D3 design review; B0 review + merge; wave 1 (B1a ∥ B2 ∥ U1).

## CP-3b — 2026-12-07 02:35 — Design final, wave-1 specs ready, wave-1.5/2 specs in rulings
- Landed since CP-3: A4 architecture review (AMEND) and A4x amendments `e281f38`; D3 design review → D2f round 1
  `f75028f` → D3 re-check (8.2/10) → D2f round 2 `294a69a`, merged `6bb9d27`; wave-1 specs with reviews: B1a
  `48364f5`, U1 `25c9baa`, B0t `80e31af`, B2 + B2w task `b0a14f5`.
- Decisions: `docs/design/toolbar-rows.json` is the binding toolbar source (U1 ports it, parity-tested); B11 split into
  B11 (headless sync core, wave 2) and B11w (sign-in, wiring, sync UI, SP1; wave 3a), B13 depends on B11w; new tasks
  B9b (Smart Views, 3b) and B11v (versions/backups SYNC-4/5/6, 3b); `compose()` is async and App receives the
  composition as a prop; `EngineDeps.model`; B1b creates `engine/input/config.ts`, B12 owns it after; shared-file rule
  (en.ts `// src:` blocks, keys.ts / AppServices owner blocks, `declare global` for `window.__nen`).
- Running: B0 fix loop `ctx_f9ebc9e57693` (final stress verification); B14 spec draft `ctx_026964cba669`; rulings
  sessions B2w + B11 (+ ADR-0003/0004, PRD) `ctx_f0f825acc89f` and B1b + B9 `ctx_4d906fe8aa0f`.
- Next: commit ruled specs + review specs; B14 rulings; B0 merge (CP-4); B0t, then wave 1 (B1a ∥ B2, U1 after B0t).

## CP-4 — 2026-12-07 04:40 — B0 + B0t merged, wave 1 building, wave-2 specs ready, wave-3a specs in rulings
- Landed since CP-3b: B1b + B9 specs with rulings and review specs `8ff56a7`; B2w + B11 specs with rulings,
  ADR-0003/0004 + PRD amendments and review specs `5490527`; B0 review fixes (12 fixes `23b3d65`, 7 failure probes
  fail closed, repeat-each stress runs green) merged `f53cfa6`; `src/design` regenerated `5123c8a`; B14 spec with
  rulings R1–R14 and review spec `3e9d905`; B0t post-D2f tokens (`559dade`: 0 specimen diffs, contrast 294/294)
  merged `f17051b`; U1 amendments before build `e4b274d`. `npm run ci` 9/9 green after the merges (267 s).
- Decisions: wave 3a splits tools (B3) from selection and objects (B3s); B3x (tape, zoom box, stickers) is 3b; B6
  waits for B1b + B3s and B10 for B3s + B5; B11w names the restore seam `restoreTrashedNotebook` in
  `src/app/library/restore.ts` and the `library.sync` slot props `{presentation}`; E2E ports 5870 B0/B1a, 5872 B2,
  5873 B2w, 5874 B11, 5875 B14, 5876 B1b, 5877 B9, 5878 B11w, 5880 U1, 5881 B3, 5882 B3s, 5883 B12.
- Running: builders B1a (claude-opus-5-5), B2 (gemini-4-carbon), U1 (gemini-4-neon); B11w rulings ctx_0afcfc69ddef;
  B12 spec draft ctx_748c4e81cb33 (gemini-4-argon). B3 + B3s drafts are in, rulings pending.
- Next: B3/B3s/B12 rulings; commit B11w; consolidated amendment pass; wave-1 reviews and merges; B2w; B4 + B5 drafts.

## CP-4b — 2026-12-07 05:40 — B1a built, wave-3a specs B3/B3s/B11w/B12 ready, B4 + B5 drafting
- Landed since CP-4: B11w spec with rulings, cross-spec amendments A1–A8 and U1 build amendments 5–8 `0fae09b`;
  B3, B3s and B12 specs with rulings and review specs `cb2c192`. B1a ink math built on `Kav1n/b1a-ink-math`
  (`d7732c9`; CI 9/9 green; coverage 98.9 % lines, 85.4 % branches; open: octagon and noisy-polyline recognition,
  bake + re-encode and unindexed lasso over budget on desktop, to measure on iPad in Q1).
- Decisions: no hand tool (Space held = `view.panHold`, B12); links open on a finger tap only, through a confirm chip
  that shows the host, for PDF and text-box links alike; X is B3's `tool.previous` chord and B12 binds only the
  Pencil double-tap; E2E ports 5884 B4, 5885 B5. Machine load (CPU 100 %, < 1 GB free RAM) makes new agent starts
  fail, so idle sessions are reused with `--terminal` and starts are staggered.
- Running: B1a review ctx_86a3043ea52c (gemini-4-carbon); builders B2 (gemini-4-carbon) and U1 (gemini-4-neon);
  B4 draft ctx_4379481b1cf4 (gemini-4-argon); B5 draft ctx_f644d6776651 (claude-opus-5-5).
- Next: B4 + B5 rulings and the consolidated amendment pass (B1b, B2w, `_build-common.md`, ARCH, PRD, ADR-0002/3/5/6,
  B12 wording); B1a fix loop and merge (CP-5); B2 + U1 reviews and merges; then B2w.

## CP-4c — 2026-12-07 07:30 — wave-3a specs complete, companion amendments landed, wave-1 fix loops running
- Landed since CP-4b: B1a fix rulings `20eaeb8`; B5 spec with rulings T1–T19 and review spec `aadd688`; B4 spec with
  rulings N1–N12 and review spec `6795767`; wave-3a companion amendments AM3a (B1b, B2w, `_build-common.md`, ARCH,
  PRD, ADR-0002/0003/0005/0006, B3/B3s/B5/B12, KNOWN_ISSUES; 13 conflicts resolved by source priority, logged in
  `docs/notes/amend-w3a.md`).
- Decisions: `page.rotate90` deferred and picker templates stay device-local (KNOWN_ISSUES); `DocStore.onBeforeFlush`
  (B2 amendment 7) lets B5 stamp a pending text burst before every flush; engine `point` values are client
  coordinates; B1b exports the frozen `INPUT_CONFIG` record with `clampConfig`; the ESLint rule
  `nen/no-inline-ui-literals` moves to Q1 while U1 rewrites its literal scan on the TypeScript compiler API.
- Running: U1 fix loop ctx_afe4075f31f4 (rulings F1–F8); B1a fix loop ctx_003f4c7056d0; B2 build ctx_c63a177ab751.
- Next: U1 and B1a re-checks and merges (CP-5); B2 review and merge; then B2w and wave 2. V1 picks up the 11-settings
  hold range (400–1200 ms), the 05-pages drawer (320 pt, no Rotate or "Move to another notebook" rows) and the More
  menu Record/Focus grouping.

## CP-4d — 2026-12-07 11:55 — Orca restart recovered; CI queue; remote push rule
- An Orca restart (between 10:00 and 11:15) ended every worker and killed its CI runs and timers. No work was lost:
  worktrees and branches were untouched, and the user also snapshotted uncommitted files into `wip/*` branches
  (never merged). `orchestration send` revived all six dispatches with a re-run handoff (B1a fix ctx_607e0cdab171,
  B1b ctx_9b5f3387ab28, B2 fix ctx_3e6504c8b8ce, B2w ctx_5f2da81099b1, U1 P5 ctx_305b0ab18496, B6/B8 rulings
  ctx_1edbbb60ce90).
- Landed: B1p + B3x specs ruled `1a718fd`; CI queue `scripts/ci-slot.ps1` `cd52053` (two OS-held slot locks that free
  themselves when a holder dies, a turnstile so waiters keep their place, UTF-8 logs, `-Status`).
- Decisions (user): at most 2 full CI/E2E runs machine-wide with `E2E_WORKERS=2`; `origin` =
  `github.com/Kav-1n/NotEnoughNotes` (private); the coordinator pushes the feature branch after each merge, workers
  never push. Target moves to ≈ 2026-12-09 evening (± 1 day): about 2 h lost to the restart, and the CI cap
  serialises merges, partly offset by the other project leaving this machine.
- Next: B1a CI then its focused re-check and merge (CP-5, then push); B2 fixes and re-check; U1 P5 review and merge;
  B2w build; B6/B8 rulings then the amendment pass and the B7, B10, B13, B9b and B11v drafts.

## CP-4e — 2026-12-07 12:20 — U1 P5 merged; B6 and B8 specs ruled
- Merged U1 follow-up P5 `68e9890` (SafetyBanner `notice` variant with info/warning/danger tones and 0–2 actions,
  one announcement per title; `crop`, `square`, `pencil-line` icons; 320 pt E2E and axe). CI 9/9 on `9e6c713` in
  474 s through the queue; coordinator diff review GOOD. Post-merge CI skipped: `git diff 9e6c713 68e9890` touches
  only `docs/` and `scripts/ci-slot.ps1`, which no CI stage lints, formats or tests. Pushed `1a718fd..68e9890`.
- Landed the B6 (images) and B8 (audio) specs with their review templates and ruling notes (S1–S5, I1–I10, A1–A15).
  ADR-0005 §7 amended: JPEG (orientation 1) and PNG sources ≤ 4096 px are stored byte-for-byte after a lossless
  metadata strip; everything else re-encodes to PNG or JPEG 0.9; GIF and SVG are not accepted in P0.
- Push note: Git Credential Manager hung on a hidden prompt; the GitHub CLI credential helper works (STATUS).
- In flight: B1a second re-check ctx_970f8930ae9a; B2 fixes ctx_3e6504c8b8ce; B2w ctx_5f2da81099b1; B1b
  ctx_9b5f3387ab28.

## CP-4f — 2026-12-07 12:45 — wind-down on the laptop for the move to the Google Cloud server
- The owner moved NotEnoughNotes and its coordinator to `google-cloud-orca-server` (Linux). From 12:16 no new worker
  or task started; running workers finished their step or stopped, and committed. The coordinator pushed every branch
  with the GitHub CLI credential helper (workers never push). Hand-off: `docs/notes/server-handoff.md`.
- B1a second re-check PASS at `76c30da` (9/9; 0 blocker, 0 major). Its minor R2-1 and nit R2-2 become B1p's ruling 8,
  because B3 does not own `src/ink/**`. Not merged on the laptop: the merge brings U1 P5's `src/ui` changes, so it
  needs a full CI, which the server runs as its first baseline.
- B2 fixes `8ca3345..b52c695`, full CI 9/9 on `b52c695` in 1377 s (one Playwright worker hung in teardown after the
  last test; the coordinator stopped it and the runner reported that test as its designed skip); note `ce32159`.
  Re-check next.
- B2w built at `7a9d304` (gates green at `cbb281f`; full CI not run). B1b mid-work, stopped cleanly at `0d5a529`.
- Also: the coordinator's briefs, rulings and the B1b seams copied into `docs/notes/server-handoff/`; `__pycache__/`
  added to `.gitignore`.
- Next (server): confirm the machine rules with the owner, then STATUS "Exact next steps".

## CP-5 — 2026-12-07 (server coordinator, first Linux baseline)
- Server coordinator took over (Linux, nvm Node 26.14, `scripts/env.sh`, `scripts/ci-slot.sh`). Codex allowed by the
  owner (Kavin, 2026-12-07); builders on Codex, reviews on Claude Sonnet, no Opus; 2 workers, 1 CI at a time.
- B1a merged (`f63c191`). LX1 (`7fc942d`): the Linux WebKit F3 failure was a resize race in the test fixture.
- B2 focused re-check (Claude Sonnet): all 9 rulings met, mutation probes on the 3 majors fail on old code; the
  Ruling 2 test was flaky because of a real flush-vs-retry race, fixed at `6ac5349` (30/30 runs). Open: blob GC and
  crash-point test timeouts seen in some focused runs (see `docs/notes/B2-flaky-fix.md`). B2 merged.
- Full CI on the merge `769f450`: 9/9 PASS in 451 s (coverage 167 s, e2e 200 s). Next: B2w integration + CI + review,
  then B1b resume.

## CP-5b — 2026-12-07 (B2w merged)
- B2w: integration + review (1 major hide-flush swallow, 4 minor, 2 nits) + fixes + Sonnet re-check PASS at `858e2d1`
  (`ad791d7`). Full CI 9/9 on the fixed branch (343 s; 501 unit, 117 browser). The merge into the feature branch has the
  same non-docs tree as that tested commit (`git diff ad791d7 HEAD -- . ':!docs'` empty), so no second CI was run.
- Open nits (KNOWN_ISSUES / review note): uncaught `void flush()` in the hide handler; observers bind after step 7.
- Next: B1b finishes editor route + E2E + CI; wave 2 (B9, B11, B14) may start now.

## CP-5c — 2026-12-07 (B1b merged; wave 1 complete)
- B1b engine core: built (Codex then Claude Sonnet after Codex's quota ended), full CI 9/9 (399 s); Sonnet review
  FIX NEEDED (3 major: silent stroke drop when the page doc fails to open, in-flight stroke committed to a purged
  notebook, missing editor-route tests; 3 minor, 1 nit); fixed, full CI 9/9 (384 s), Sonnet re-check PASS (`055689e`).
  Note: reviewer and (part-)builder are both Claude, a deviation from the family rule, forced by Codex's quota window.
- Merged without a second CI: the merge's non-docs tree equals the tested commit. Open: two-tab purge-mid-stroke E2E
  not written; one minor (notice also fires on finger/pan down on an unavailable page); real-iPad checks (Q1).
- Wave 1 (B0, B0t, U1, B1a, B2, B2w, B1b) is complete. B9 build in progress; B14, B11 next.

## CP-5d — 2026-12-07 (hand-over to an Antigravity coordinator)
- Dispatch frozen. B9 wound down on `Kav-1n/b9-library` @ `efc291a` (code done, CI unconfirmed); B14 finished on
  `Kav-1n/b14-pwa` @ `e04db6d` (CI 9/9, no review). Both pushed to origin, not merged. Full state in
  `docs/notes/server-handoff.md` section 10.

## CP-6 — 2026-12-07 (B14 merged; first merge on the Antigravity server)
- B14 PWA shell: built by Claude (`e04db6d`, CI 9/9); gemini-4-neon review FIX NEEDED (1 major: WebKit dark-mode axe
  flake; 3 minor: Node `clearQuiet`, double-tap `applyUpdate`, E2E gaps; 5 nits) → rulings `reviews/B14-fix.md` →
  fixer claude-sonnet-5-5 (`437cd9f..fd70984`), full CI 9/9 in 873 s → gemini-4-neon re-check PASS (`4110d10`:
  mutation probes on rulings 2, 3, 6, 7, 8; flake 10/10; `dist/` free of e2e hooks; 1 test nit).
- Merged `--no-ff` at `3ae30bc` without a second full CI: the merge's non-docs diff from the tested `fd70984` is only
  `98f4b52` (longer timeouts in `src/ink/builder.test.ts` and `src/storage/gcPurgeAndTorture.test.ts`, which B14
  does not touch). Re-run on the merge: those two files, `src/app/pwa` (75/75) and typecheck, all green.
- The re-check nit is fixed (`c87c85f`): the `idleGate` two-contacts test now checks past the stale first timer; it
  fails on `8085508` and passes now. Coordinator looked at `.shots/B14/` (Update ready, Another tab dark, pre-JS
  splash, boot failure): on-brand.
- Open: real-iPad offline cold start, standalone detection and storage eviction (Q1/H1); live host headers (H1).
- In flight: B9 fixer, B11 builder, AM3b (`ctx_c228a3dbe420`). B5 may start now (B1b and B14 merged; AM3b does not
  touch `B5.md`).

## CP-7 — 2026-12-08 (B9, B9i and OB3b merged; WebKit unload data loss ruled; wave 3a building)

- Owner rules since CP-6: no fixed worker cap (16:25 EST); status, questions and decision gates go to the owner's bot
  `bot:Elilarasi`; server CPU rules (21:42 UTC, `AGENTS.md`): heavy runs only through the shared queue
  `/home/kav1nraavii/orca/shared/heavy.sh` (live 21:58 UTC, at most 2 server-wide), reached through `scripts/ci-slot.sh`
  (`8d71b7d`); Playwright `--workers=2`, Vitest at most 2 workers; `scripts/check-changed.sh` while building.
- Codex-fixes review PASS, merged `f4775a1` without a full CI (the merged tree differed from the tested branch only in
  scripts and docs; F4 and `gcPurgeAndTorture` re-run on the merge). AM3b merged `663924b`, open items ruled in
  `638f693`. Specs: B13 drafted (`9f81f39`) and ruled R1–R13 (`d545339`); B9b and B11v drafted (`17f7471`) and ruled
  (`3971bb8`: Smart Views are the route `#/view/<id>`; B11v V1–V11, SYNC-6 encryption moved to backlog task B11e;
  ADR-0002/0003/0004, `ia.md`, `01-library.md` and PRD amended). RT3b (claude-sonnet-5-5) wrote `reviews/B11v-review.md`
  and `reviews/B13-review.md` (merged `01b7631`); its five questions are ruled in `a7c470b` (B11v V12–V14: entry cap,
  trash and re-runs, cancel; B13 R14–R15: SET-2 and Welcome on a new device).
- B1b cross-family re-review (owner rule for work built and reviewed by one family): gemini-4-carbon FIX NEEDED
  (`addf546`: 2 blockers, 4 majors, 5 minors, 3 nits) → rulings `reviews/B1b-fix.md` in two stages (`a565584`,
  `28ef061`) → fixer claude-opus-5-5. Stage A (rulings 1–4: active-tool seam `EngineToolRegistry`, pen-down audio
  offset, `renderSelection` page and canvas release, engine entry re-exports) merged `1f4e771` without a full CI by
  ruling (B3 and B3s needed it first); on the merge typecheck 4/4, Vitest 797/797, `e2e/harness.spec.ts` 2/2. Stage B
  (rulings 5–15 and one full CI) is running.
- **WebKit unload data loss (found by the B1b-fix fixer, ruling 11).** `e2e/editor-core.spec.ts:7` on WebKit is a lost
  stroke, not a slow boot: when a reload lands before DocStore's frame-batched commit, the pagehide flush opens the
  `ops` transaction, unload follows 1–15 ms later and WebKit never completes it (no success, complete or abort event),
  so the last edit is gone after the reload (3 of 3 in a deterministic repro). `tx.commit()` does not help; a
  synchronous localStorage write survives. Ruling 15 (`20f9d57`, ADR-0003 §11 invariant 11): on pagehide and hidden,
  stash the in-flight and pending ops in localStorage (never counted as saved), recover them in one strict transaction
  before any doc opens, clear once committed; unit tests plus `e2e/editor-reload.spec.ts` on webkit-portrait and
  chromium-landscape. The owner was told (status to Elilarasi).
- Wave 3a launched 22:12: B3 (gemini-4-neon), B3s (claude-sonnet-5-5), B1p (claude-opus-5-5); B5 (claude-sonnet-5-5) and
  B11 (claude-opus-5-5) building. Named exceptions: B1p may edit one test in `src/engine/spatial/strokeIndex.test.ts`;
  B3s's `core/defaults.ts` edit is limited to the empty selection snapshot. B3 built at `29c6d52` (full CI on `f038ae5`:
  stages 1–6 pass, 836 unit tests, E2E 215/217, the 2 failures are `editor-core.spec.ts:7` on WebKit) and is in review
  by claude-opus-5-5. B5 reported a partial build at `f55d45d` (full CI 9/9) and continues with rulings 1–7, including
  `ExportEnv.page` (ARCHITECTURE.md §6.5 amended).
- B9 Library: review FIX NEEDED → `reviews/B9-fix.md` → fixer gemini-4-neon (`4ed123a`, with B14 merged in; CI #2 on
  `2cb5762`: stages 1–6 pass, E2E 262/264, the 2 failures are B1b's WebKit `editor-core` tests) → claude-opus-5-5
  re-check FIX NEEDED (`b03dc07`): the CI blocker is fixed and 10 of 13 rulings are met; new findings 0 blocker, 1 major
  (U1 `Popover` flips as if every popover were 360 pt tall, so short ones float 90–182 pt from their trigger), 3 minor
  (tree disclosure hit zone 17–19 pt next to long names, ruling 8 tests that also pass on the old code, focus lost to
  `body` after an outside tap) and 4 nits. **Coordinator decision:** merge now (`d2f69d5`) with `reviews/B9-fix2.md` as
  a must-fix before wave 4, because there is no blocker, the fixes are local UI work with no API change, and B4, B9b,
  B12 and B11w wait on B9. B9-fix2: gemini-4-neon with U1 exceptions for `Popover` placement and the backdrop focus,
  re-check by claude-opus-5-5.
- B9i (gemini-4-neon, coordinator review PASS): `libraryImportAction` became per-kind `registerLibraryImportAction(kind,
  action)` (B11v V6), merged `37f14da`; the seam lines in `B9.md` and `B11v.md` are amended. OB3b (gemini-4-neon): 53
  empty owner blocks for B3x, B6, B7, B8, B10 and B13 in 11 shared files, coordinator review accepted, merged `1151d02`.
- Checks on the merged head `1151d02`: typecheck 4/4, Vitest 842/842 (87 files), `build:e2e`, `e2e/library-core.spec.ts`
  and `e2e/editor-core.spec.ts` on chromium-landscape (14/14 and 4/4). No separate full CI on the merge, to spare the
  queue: B9-fix2 merges the integration branch and its full CI covers the merged code.
- Queue risk: about 50 more NotEnoughNotes full CIs of 20–25 min each, with roughly half of the 2 shared slots, so waits
  of 30–60 min. Critical path: B1b-fix Stage B (ruling 15) → B12 → B13 and B3x → B3e and wave 4 → H1, for a
  feature-complete PWA around 2026-12-09 evening (Dec 10 at risk).
- Next: B4 and B9b start now; B12 when Stage B's rulings 5–14 head is ready; reviews of B3 (running), B3s, B1p, B11 and
  B5 as their CIs pass.

## CP-8 — 2026-12-08 (B9-fix3 merged; owner picks for the UI direction and the tldraw features; wave 3a in review)

- **B9:** B9-fix2 (gemini-4-neon, `d996dd0`, `66a293d`: axe waits for running transitions) → re-check 2 by
  claude-opus-5-5 FIX NEEDED (`c39608b`; N5 major: ruling 1's inline `maxBlockSize` dropped the 60vh popover cap, so
  B3's Pen options grew from 492 to 720 pt) → `reviews/B9-fix3.md` (`--popover-space` beside the CSS 60vh cap, the
  flip rule, stronger tests; a B3 cross-check replaces the combined CI) → fixer `673787e`, full CI ticket 66 9/9 (276
  E2E passed, 6 skipped) → re-check 3 PASS (`d7f900a`, nits N11 and N12) → merged `d063374` (its non-docs tree equals
  `673787e`, so no new CI). Theme switches must not animate colours: B13 §3 item 1 amended with a named U1 exception.
  New KNOWN_ISSUES: N11 and N12 (Q3), `SegmentedControl` hover and `OverlayHost` focus return (Q2), menu glass (D4).
- **Stage B (B1b-fix):** rulings 5–15 built (`5d57a34`; ticket 60 green apart from the `b2w-boot:451` WebKit flake) →
  re-check by gemini-4-carbon FIX NEEDED at `96bfede` (SB-1 major: a stale localStorage stash recovered after a
  finished purge resurrects the purged document; SB-2 minor: `claimTool` omits `host.ownerAt`) → Stage B2 rulings
  16–17 (`f51d0d0`: pre-purge stash ops are dropped; ADR-0003 invariant 11 amended) → fixing (claude-opus-5-5).
- **B3:** review FIX NEEDED → `reviews/B3-fix.md` (`b1ce956`) → fixer gemini-4-neon `def66bb` (merged `9d186bd`);
  full CI ticket 68: stages 1–6 pass (899 unit tests), E2E 317/320 (the 3 failures are outside B3: WebKit
  `editor-core:7` twice, a Stage B bug, and one Chromium `shell` axe contrast check), stages 8–9 pass → re-check by
  claude-opus-5-5 running.
- **B3s:** full CI on `69422c6` 9/9 → review by gemini-4-carbon FIX NEEDED (2 blockers, 7 major) →
  `reviews/B3s-fix.md` (`da0f2d9`: Move to page through a `PagesApi.hold` seam, Escape aborts claims, read-only selects
  only through ⌘A, nudge groups, new id `selection.moveHere`) → split in two (`4da0145`): engine half claude-sonnet-5-5
  (`1dc0145`), app half claude-opus-5-5 (port 5902, building).
- **B9b:** fix round `482ad6f` (full CI ticket 65 9/9) → re-check by claude-sonnet-5-5 PASS (`49fb505`, 3 nits) →
  final round (2 nits, combined full CI) after this merge.
- **B1p** (claude-opus-5-5): the pencil (tool 5: width from pressure and tilt, paper grain fixed to the page) and the
  tape (tool 6), `aa7d261`; CI 1 failed stage 5 (the grain was built inside `strokeSpine`; fixed `3003661`,
  `142270c`), CI 2 9/9 → review by gemini-4-carbon FIX NEEDED (`e8a1f37`; 1 major: the grain loop hangs on valid codec
  strokes with huge f32 widths) → fix round.
- **B11** (claude-opus-5-5): the headless Drive sync core (`src/sync`: client, NEN1, push, pull, reconcile,
  compaction, blobs, purge, leadership; `FakeDrive`; a multi-device simulator; 168 tests, 93.5 % lines), `2e01742`;
  full CI ticket 71 9/9 on `20ffa82` → review by gemini-4-carbon running. Open: six ADR amendment proposals; an
  offline device pushes before it sees a purge marker (D8 case 3c); an orphan re-link can replace a library entry not
  yet on Drive.
- **B11w** (claude-opus-5-5, port 5878, child of B11 `20ffa82`) launched 03:55 UTC, the SP1a check page first
  (`62560c5`): Kavin's laptop bot runs the live sign-in check overnight in his signed-in Chrome (owner, 03:46 UTC).
- **B12** (claude-opus-5-5, port 5883) launched from the integration branch plus Stage B `9ba9fa8` (`d3a6df6`).
- **Specs:** wave 4 Q1, Q3, S1 (`a4ff4e5`) and Q2, V1, H1 (`bbfc6f4`), wave 3c B3e (`375d3aa`), ruled `9bc62da`
  (ADR-0003 `lib.elements`, ADR-0006 wave-3c ids); launch-timing amendments for B6, B8 and B11w (`bef8885`); review
  templates RT4a and RT4b (`700083d`, `d6bf295`; ruled `84d4a63`); B14p (`f1188d7`).
- **Owner picks:** UI direction 3 (Tldraw Ink) with lavender (D4 on `Kav-1n/ui-directions`, `f991e42`, never merged),
  applied after feature-complete as D4a–D4d. R7 (`82857c2`): laser pointer and presentation mode before Dec 9 (B14p;
  PRD APP-4 to P1; ADR-0006 §5 and ADR-0002 §8 amended), then selection export, tool lock and Option-drag duplicate,
  alignment guides, ink-native arrows and shape fill with dashed strokes after feature-complete.
- **CI:** Vitest test and hook timeouts are 20 s under the queue (`d6c083e`); `ci-slot.sh` runs a lint pre-flight
  before a full CI joins the queue (`3b96b0e`); node Vitest files are isolated (`9d186bd`: an `engine.test.ts`
  `vi.mock` leaked across files under `isolate: false`).
- **Next:** Stage B2 re-check and merge; B3, B1p and B11 merges after their reviews; B14p after B3 and Stage B; B5
  (ticket 72 running) and B4 (ticket 73) reviews. Feature-complete ≈ 2026-12-09 evening, tested PWA ≈ 2026-12-10
  midday (± 1 day each); the five later picks add about 25–33 h.

## CP-9 — 2026-12-08 (B9b merged; B11 fix round; owner rules for UI design models and icons; no new importers)

- **B9b merged** (`4c23e46`; Smart Views, the LIB-5 P1 half): final round `ba53b95` by gemini-4-hydrogen. Nit 2:
  `useLongPress` clears its click suppression on the tick after `pointerup` or `pointercancel`; nit 3: a jsdom
  long-press test on a real sidebar row; nit 1: the `// region B9b` line in `src/model/history.ts` that adds
  `lib.smartViews` to the library undo scope is accepted as a named exception to B9b's paths. Combined full CI
  ticket 74 on `1ec33a7`: stages 1–6 pass (717 node and 149 jsdom tests), E2E 285/286 (the one failure is WebKit
  `editor-core:7`, Stage B's unload data loss), stages 8–9 pass. The merge's non-docs tree equals `1ec33a7`, so no
  CI ran on the merge. Long-press on a real iPad is unverified (Q1).
- **B11 review** (gemini-4-carbon, `aabecb3` on `Kav-1n/b11-drive-sync`): FIX NEEDED, 2 blockers, 3 major, 5 minor,
  3 nits. Blockers: a device that holds no copy clears a void purge marker, so a restored notebook is lost when
  Drive's trash expires; two offline devices' recovery copies collide in `reconcilePurges` and the second device's
  strokes are deleted (SYNC-2 seed 99991). Majors: *Use a new folder* adopts blobs inside the trashed old root; the
  *Moved to Trash elsewhere* check misses page edits and fires on valid purges; remote blob GC never runs. Rulings
  `reviews/B11-fix.md` (`5eab0ed`, 15): void markers are never cleared and each device acts once per marker;
  recovery dedupe is device-local (a duplicate copy is accepted); the first cycle after start or reconnect pulls
  before it pushes; blob dedupe stays inside the active root; remote blob GC is conservative and only trashes; ops
  queries without `ops.getAll()`. Fixer claude-opus-5-5, re-check gemini-4-carbon; ADR-0004 §6, §9 and §10 are
  amended at merge. B11w keeps building on B11's unchanged `SyncHandle`; its SP1a run also records whether Drive's
  `Date` header is readable from the browser (B11 proposal 6).
- **B5** ticket 72 failed stage 7: 13 WebKit tests could not tap *Text box* in the More menu because the canvas
  layer took the tap, the bug B3 fixes (B3 ruling 14). B5's E2E helper picks the item by keyboard until B3 lands;
  whichever of B3 and B5 merges second restores the pointer tap. Also seen: the Chromium `shell:29` axe contrast
  check caught mid theme switch (known load flake) and ENOENT on trace files after another run cleared
  `test-results/`. Re-queued.
- **B4** ticket 73 failed stage 6: initial JS 212 KB gzip over the 200 KB budget; the ink layer now loads lazily
  (`f0a1869`); ticket 75 running.
- **Owner (Kavin) rules, 2026-12-08:**
  - UI design work (directions, themes and tokens, icons and glyphs, screen restyles, UI reviews) uses Antigravity
    gemini-4-neon and claude-opus-5-5 together, one authoring and the other reviewing (default: Neon authors, Opus
    reviews). Running tasks keep their models; the rule applies to the next UI tasks and to reviews not yet
    started. Changed: B14p and V1 (Neon builds, Opus reviews), B13 and Q2 (Opus reviews), D4a–D4d, U2 and G1 (Neon
    authors, Opus reviews), B5 and B11w (Neon reviews) (`MODEL_ROUTING.md`, `TASKS.md`).
  - Icons: any icon or glyph we draw matches the grid, stroke weight, line caps and corner radius of the Lucide
    icons beside it, has no stray nodes or wobbly paths and reads at real size in light and dark. The reviewer
    checks it side by side at 1x and 2x, and Kavin gets a real-size sheet before it merges (`iconography.md` §0).
    G1 redraws the eight U1 glyphs to this rule. U2 replaces the row of identical empty `+` preset slots with one
    *Save current pen as preset* well (`components.md` §1.3 amended).
  - Importers: none beyond PDF (B7) and images (IMG-1); page management as planned, with no page rotation and no
    Help-hint task.
- **Next:** Stage B2 re-check and merge; B3 re-check, then U2; B11 and B1p fix rounds; B5 and B4 reviews after
  their CIs; G1; B14p after B3 and Stage B.

## CP-10 — 2026-12-08 (Stage B merged; B3s final round; B4 and G1 built; B5 fix round; P1 measured; SP1a deadline)

- **Stage B merged** (`66ef1c6`, `Kav-1n/b1b-fix` at `58ba9e4`): B1b-fix rulings 5–17, including ruling 15's
  localStorage stash of uncommitted ops (the WebKit unload loss behind `editor-core.spec.ts:7`), ruling 16 (a stale
  stash never resurrects a locally purged doc) and ruling 17 (`claimTool` asks the page owner with draws). CI ticket
  78 passed 9/9 on `0348c39`; the re-check by gemini-4-carbon passed (0 blocker, 0 major, 0 minor, 1 nit;
  `editor-core.spec.ts:7` 10/10 on each WebKit project). The merge's non-docs tree equals `0348c39`, so no CI ran on
  the merge. Ten follow-ups went to `KNOWN_ISSUES.md`. B11-fix gains ruling 16: the sync engine runs nothing until
  `docStore.recovered()` settles `true`.
- **B4** (pages, paper, templates, navigator) built by gemini-4-neon at `12ca275`: CI 9/9 (initial JS 199.7 KB of
  200). Review by claude-opus-5-5 running, with a shrink check for the template installs.
- **B5** review (gemini-4-neon): FIX NEEDED, 3 majors (a remote delete during a typing burst, `installText` in the
  initial JS, touch arm-then-tap). Rulings `reviews/B5-fix.md`; ARCHITECTURE §6 step 4 amended: editor-only
  registrations install with the editor chunk. Fixes done at `fe68b4b`; CI after merging Stage B.
- **B3** re-check (claude-opus-5-5): FIX NEEDED, 1 major (the hover overlay keeps a full-size canvas). Rulings
  `reviews/B3-fix2.md`. Owner decision: the eraser's *Return to previous tool after lifting* is on by default, with
  no long-press one-shot eraser.
- **B3s** app half done at `5a810c6`; final round `reviews/B3s-fix2.md` (Stroke width moves into the Recolor row,
  `components.md` D2.1 and `04-selection-objects.md` §1.1 amended); engine ruling 8 done at `f779e1b`.
- **G1** (glyph redraw) built by gemini-4-neon at `26f6f76`: stages 1–6 pass, E2E one WebKit timing flake
  (`library-core.spec.ts:30`, passed alone). Opus review and Kavin's sheet sign-off before merge.
- **P1** stage 1 (`scripts/bundle-report.ts`, `docs/notes/P1.md`): integration 188.4 KB; all in-flight branches
  together project to about 212 KB. Lazy templates (about 9 KB), editor icons (5.8 KB) and editor strings (5.2 KB)
  restore the budget. Stage 2 ruling next.
- **SP1a:** the owner's laptop window is fixed. The package goes to the owner relay by 10:15 UTC (a heads-up by
  09:30 if it slips); B11w's estimate is 08:15.
- **Next:** tell the branches to merge integration; B3s part A, then ruling 9 and the re-check; B4 and G1 reviews;
  P1 stage 2; B5, B3, B1p and B11 CIs and re-checks; SP1a package.

## CP-11 — 2026-12-08 (B1p merged; B4 fix round; B5 re-check passed)

- **B1p merged** (`eaff126`, `Kav-1n/b1p-pencil` at `c80d767`): the Pencil pen model for codec tool 5 (grain and
  tilt shading in pure `src/ink`) with the B1p-fix rulings (every record `decodeStroke` accepts outlines in bounded
  time: the hostile test that hung 120 s on `308da71` now passes in under 1 s; the 1e30 pt line fell from 427.6 to
  2.4 ms; goldens bit-identical at algorithm version 1). Full CI #4 (ticket 89, `e8b83af`) passed stages 1–6
  (984 unit tests, library entry 190.4 KB); stage 7 failed only on three webkit-landscape load flakes (slow editor
  reopen, a detaching Retry button, LIB-5 at 337 ms), ruled and recorded in `KNOWN_ISSUES.md`; stages 8–9 passed
  on `d1ecbb0`. Re-check by gemini-4-carbon: PASS, 0 issues. The merge's non-docs tree equals `e8b83af` apart
  from `AGENTS.md`, so no CI ran on it.
- **B4** review FIX NEEDED (`89ec40e`, 7 major); rulings `reviews/B4-fix.md` (`aacfc55`): a `features/<x>/boot.ts`
  entry (ADR-0002 §2 amended), `NotebookAccessor.setDefaults`, a +3.0 KB cap. Fixer: the gemini-4-neon follow-up
  `ctx_4c004a447df9`.
- **B5** re-check PASS (`c3c268c`, 1 minor); final CI queued (ticket 97).
- **Next:** B5 CI → merge; U2 and P1 slice A CIs → reviews; G1 fix → re-check → Kavin's sheet; B3 fix round 2,
  B3s part B, B11 fix, B11w and B12 finishing.

## CP-12 — 2026-12-08 (B5 merged; P1 fix round; B7 and B10 specs drafted)

- **B5 merged** (`8c0a706`, `Kav-1n/b5-text` at `b339e27`): typed text boxes (rich text with checklists and links,
  format bar, tool options, `ItemKind.exportPart` with `env.page`) and the fix rounds. The final round's new tests
  found one bug, fixed before the CI: a checkbox toggle wrote with a null origin and was not undoable. Full CI ticket
  97 on `8f19185` (B5 with integration `8c61ea8`, so with B1p): stages 1–6 passed (1082 unit tests, library entry
  192.1 KB, editor chunk 65.1 KB); stage 7 passed 347 with 2 load flakes at load 36 (`pwa-shell.spec.ts:424`, a
  known detaching Retry button; `library-core.spec.ts:348`, LIB-3 after a 200,000 px wheel on WebKit, re-run 2/2),
  recorded in `KNOWN_ISSUES.md`; stages 8–9 passed. The merge's non-docs tree equals `8f19185`, so no CI ran on it.
  Unfocused checkbox and link taps wait on B12 (one-finger tap, `handleArmed`) and B3s (`selection.selectAt` to
  `ItemKind.onTap`); B3's merge restores the pointer tap in `e2e/support/text.ts`.
- **P1** slice A CI ticket 93 failed on 26 u1 E2Es (raw keys in the gallery chunk); fix round rulings `7fc364d` and
  `25e06a5` (one Vitest catalogue setup, lazy-chunk guard, one registration path, shortcuts back in core). Full CI
  ticket 105 queued; the four u1 and editor specs run one per run while it waits.
- **B13** `[GEST-3]` carries the Gesture Test Pad E2E that B12 cannot host (`8c61ea8`).
- **B7 and B10** specs drafted by claude-opus-5-5 on `Kav-1n/draft-b7-b10` (`d47fcc9`); coordinator rulings next.
- **Next:** B7/B10 rulings and docs merge; B12 and B3s wire the B5 taps; CIs in line: B3s 98, G1 100, B3 102, U2
  103, P1 105, B4 106.

## CP-13 — 2026-12-08 (B3s and B3 merged by merge train 1)

- **Merge train 1** (`1b34f28`; `Kav1n/train-1` at `e32bf77`, built from integration `184e705`): B3s selection
  (`369b1e1`, notes `e5a1da6`) and B3 tools (`16c9787`, notes `a598a4a`). Four owner-block conflicts were resolved
  (`installs.ts`, `deviceSettingsAdapter.ts`, `device.test.ts`, `src/test/services.ts`) and three test stubs gained the
  new APIs (B3's `EngineStrings` members in `selection.textTap.test.ts`; `PagesApi.hold` in `tools.test.ts` and
  `toolsUi.test.tsx`). Full CI ticket 114 on `e32bf77`: stages 1–6 passed (1380 unit tests in 123 files; library entry
  193.9 KB, editor chunk 108.0 KB, precache 5.27 MB); stage 7 passed (503 passed, 35 skipped, 29.0 min, one minute under
  the 30 min Playwright `globalTimeout`); stages 8–9 passed. The merge's non-docs tree equals `e32bf77`, so no CI ran on
  it. B3 re-check 2's notes (`be5be6d`) merged as docs (`6c6c4f8`).
- **B3** (tools and toolbar: pens, highlighter, erasers, draw-and-hold snap, shapes, presets, docks, radial palette,
  tool options, hover preview, Focus Mode) after two fix rounds: the hover overlay releases its canvas when idle, the
  snap dead zone latches, and the eraser's *Return to previous tool after lifting* is on by default (Kavin, PRD INK-5).
  Re-check 2 (claude-opus-5-5): 0 blocker, 0 major, 3 minor, 6 nits, none blocking. The follow-up B3-fix3 (`1bb9298`,
  notes `336e6d1`) passed re-check 3 (`f66a0f3`: 1 minor test gap and 4 nits, none blocking) and is in merge train 2
  (`a8536a2`); B3-fix4 (`reviews/B3-fix4.md`, `0ad19b4`), the last B3 round, fixes those for the next train.
- **B3s** (selection and objects: lasso, selection bar, transforms, recolour, clipboard, shape-fit handles, context
  menu) after two fix rounds; re-check gemini-4-carbon PASS with 3 nits (in `KNOWN_ISSUES.md`). The lasso-options E2E is
  owed now that both have merged.
- **Merge train 2** (`Kav1n/train-2` from `e32bf77`, CI ticket 123 with `timeout 4500`): P1 fix round 2 (`47869e7`,
  re-check PASS `76acb56`, 0 issues), B3-fix3 (`a8536a2`) and a Playwright `globalTimeout` raise from 30 to 60 min
  (`01f0d6e`), because ticket 114's E2E took 29.0 of the 30 min. Light checks on `a8536a2`: typecheck, 1432 unit tests,
  library entry 188.0 KB, editor chunk 115.0 KB. B4's branch got the same raise (`5600e53`) before its ticket 116.
- **Launched from `6c6c4f8`:** B14p (gemini-4-neon `ctx_63bc376a963f`, port 5904), B6 (claude-sonnet-5-5
  `ctx_6172f13a271b`, 5888) and B8 (gemini-4-carbon `ctx_d30f596e32a2`, 5890). Their briefs say to cherry-pick `01f0d6e`
  before their final CI if train 2 has not merged by then.
- **Next:** B4 (ticket 116 running, re-check) joins train 2 if both pass before ticket 123 starts. U2 (ticket 115
  passed, review, Kavin's sheet), T1 (ticket 120, review), B3-fix4 (re-check 4) and G1 (Kavin's answers, ruling 9
  wiring) go to train 3.

## CP-14 — 2026-12-08 (merge trains 2 and 3: P1, B3-fix3 and B3-fix4, lasso E2E, T1; wave 3 reviews; trains 4 and 5)

- **Merge trains 2 and 3** (`a626251`; `Kav1n/train-3` at `9a66952`, built on train 2 `a8536a2` from `e32bf77`):
  P1 stage 1, slice A and two fix rounds (`76acb56`, re-check PASS, 0 issues; library entry 193.9 → 188.0 KB),
  B3-fix3 (`1bb9298`) and B3-fix4 (`ff7a144`, the last B3 round), the B3s lasso-options E2E (`02bb8bb`, confirmed by
  gemini-4-carbon), T1 E2E load hardening (`7518351`; review gemini-4-carbon PASS `c42c8d2`: 0 blocker, 0 major,
  1 minor, 3 nits, merged as docs in `4d46b61`), the Playwright `globalTimeout` raise from 30 to 60 min (`01f0d6e`)
  and a 15 s web-first `expect` timeout for the loaded shared server (`9a66952`). Train 2's ticket 123 failed on load
  only (five WebKit 5 s `expect` timeouts), so train 3 replaced it. Full CI ticket 132 on `9a66952`: all 9 stages
  passed in 51.7 min (Vitest 1,433 tests; E2E 515 passed and 35 skipped in 37.7 min, no retries needed). The merge's
  non-docs tree equals `9a66952`, so no CI ran on it.
- **Queue policy** (13:10, server load 25–40): merge trains are the only full CIs; feature workers run light checks
  and small targeted heavy runs (coverage of a few directories, a short multi-spec E2E). Feature full-CI tickets 125
  (B14p), 127 (T1), 129 (B11w), 130 (B12) and 131 (B3x) were cancelled; a train is each one's merge CI.
- **Built:** B3x (Pencil, Study Tape, Zoom Box; gemini-4-neon `4b29836`), B12 (gestures; claude-opus-5-5 `0c1d1e7`),
  B13 (Settings, onboarding, Welcome notebook, themes; gemini-4-neon `af5853e`), B14p (presentation and laser;
  gemini-4-neon), U2 fix round 2 (`c68444f`), B4 fix round 2 (`e54dae2`, the last B4 round) and the B6 fix round
  (`6de0ee9`).
- **Reviews:** B14p claude-opus-5-5 PASS with fixes, fix round `d3382b6` (rulings `7cc421f`), confirmation CONFIRMED
  (`e7f2255`) and the N2 bundle follow-up `ab50e75` (library entry back to 188.0 KB); U2 re-check 2 PASS (`04beac9`:
  0 blocker, 0 major, 2 minor, 4 nits), held for Kavin's answers on Elilarasi item 8; B11w last round (`1b8a742`) and
  gemini-4-neon re-check PASS (`a0c4ece`, no new findings), waiting for B11 and the sync train; B3x claude-opus-5-5 FIX
  NEEDED (`35b377c`: 2 blockers, 9 majors, 7 minors, 9 nits); B12 gemini-4-carbon FIX NEEDED (rulings `46215f9`, fix
  round running); B4 re-check 2 (claude-opus-5-5) and B6 re-check (gemini-4-carbon) running; B13 review
  (claude-opus-5-5) running.
- **P1 slice B** (rulings `cdb84fb`, claude-sonnet-5-5): at least 8 KB gz off the library entry before B13, the sync
  train, B10 and B7 push it past 200 KB (purge and blob GC loaded on first use, the export module, the remaining
  editor-only keys and icons, lazy library sheets with a warm-up, an entry guard). The storage barrel keeps only type
  re-exports of `./purge` and `./blobGc`; the trains repoint in-flight value importers.
- **Merge train 4** (`Kav1n/train-4` at `79d612b`, worktree `train4`, port 5923): train 3 plus B14p (`d3382b6` and
  `e7f2255`). CI ticket 140 started at 14:03 UTC.
- **Merge train 5** (`Kav1n/train-5` from train 4, worktree `train2`, port 5925, CI ticket 145 in line): B14p N2
  (`d6550ae`), then B4 and B6 if their re-checks pass, and U2 if Kavin answers, before its slot opens.
- **Next:** train 4's result; the B3x fix rulings; B4 and B6 re-checks into train 5; B12's fix and carbon re-check,
  then B3x and B13 merge B12's fix head; B13's review; B11's re-check and the sync train (B11, B11w, B11v);
  P1 slice B and its review.

## CP-15 — 2026-12-08 (merge train 4: B14p presentation and laser; trains 5 and 6 in CI)

- **Merge train 4** (`03e8e0e`; `Kav1n/train-4` at `79d612b`): B14p, presentation mode and the laser pointer
  (gemini-4-neon; fix round `d3382b6` on rulings `7cc421f`, claude-opus-5-5 confirmation CONFIRMED `e7f2255`). Full
  CI ticket 140 on `79d612b`: all 9 stages passed in 46.2 min (Vitest 1,450 tests; E2E 524 passed and 47 skipped in
  35.5 min, no retries; library entry 189.0 KB, editor chunk 117.0 KB). The merge's non-docs tree equals `79d612b`,
  so no CI ran on it. B14p's review minors and nits are in `KNOWN_ISSUES.md`; its four `test.fixme` E2E cases are
  lifted on B12's branch, which merges second.
- **Merge train 5** (`Kav1n/train-5`, worktree `train2`, port 5925): B14p N2 (`d6550ae`, laser colours copied with
  a parity test; library entry back to 188.0 KB), B4 after re-check 2 (claude-opus-5-5 PASS `c194fff`: 0 blocker,
  0 major, 5 minors, 3 nits) and B6 after its fix round (`6de0ee9`; gemini-4-carbon re-check PASS `4a9f3bc`:
  0 blocker, 0 major, 4 minors, 3 nits). Light checks on the merge passed; library entry 190.5 KB, editor chunk
  144.5 KB. B4 adds 2,385 B gz, 337 B over its 2,048 B cap after all four levers; accepted because P1 slice B takes
  about 8 KB off first. CI ticket 145 started at 14:41 UTC on `02a503c`; the B6 re-check note was merged during the
  run as `8ac9cfb` (docs only, read by no test).
- **Merge train 6** (`Kav1n/train-6` at `8e0b9ed`, worktree `train`, port 5926, CI ticket 147 in line): P1 slice B
  (`a9f50a9`, claude-sonnet-5-5; library entry 188.0 → 180.1 KB) with the `runBlobGc` test repoint, and B12's fix
  round (`e68f6fb`, all rulings met). Light checks passed; library entry 184.5 KB, editor chunk 160.6 KB. The
  gemini-4-carbon P1 review and B12 re-check are running; a FIX NEEDED verdict cancels the ticket.
- **Reviews:** B13 claude-opus-5-5 FIX NEEDED (`86718b6`: 0 blocker, 8 majors, 12 minors, 6 nits: undefined design
  tokens, exercise checks, Reopen double tap); B3x and B13 fix rulings being drafted; B11w waits for B11's re-check.
- **Next:** trains 5 and 6; B3x and B13 fix rounds (both merge B12's fix head); B11 re-check and the sync train
  (B11, B11w, B11v with the P1 repoints and B6's `requestBlob` wiring); B10, B7, B8 and B11v reviews.

## CP-16 — 2026-12-08 (merge trains 5 and 6: B4, B6, P1 slice B, B12; train 7 and the sync train staged)

- **Merge trains 5 and 6** (`4447ad2`; `Kav1n/train-6` at `47f36c1`, which contains train 5 `8ac9cfb`): B14p N2
  (`d6550ae`), B4 pages after re-check 2 (`c194fff`) with its train-6 fix (`5e90a00`: the add-page end card keeps
  its physical size at every zoom), B6 images (re-check PASS `4a9f3bc`), P1 slice B (`a9f50a9`; gemini-4-carbon
  review PASS `856702d`) and B12 gestures after its fix round (`e68f6fb`; gemini-4-carbon re-check PASS `94573d1`,
  no findings). Library entry 184.5 KB gz, editor chunk 160.6 KB.
  Full CI ticket 157 passed stages 1–6; stage 7 stopped at Playwright's 60-minute global timeout (load average near
  45) after 746 of 807 tests: 672 passed, 73 skipped, and the known WebKit dark-mode axe flake failed once
  (`b4-pages:780` on webkit-portrait; it passed alone). The 61 tests it did not reach ran one spec file per command:
  58 passed, 2 skipped by design, and the same flake failed once on webkit-slim and passed alone. Stages 8–9 passed
  with `--from 8`. The merge's non-docs tree equals `47f36c1`.
- **CI history:** ticket 145 (train 5) failed at stage 7 on an orphaned `vite preview` (KNOWN_ISSUES, CI); ticket
  150 was cancelled when train 5 folded into train 6. Ticket 147 failed stage 7 on 16 add-page end-card geometry
  checks (fixed by `5e90a00`), INK-2 on webkit-portrait and the known WebKit dark-mode axe flake in `b4-pages`
  (2/2 alone). INK-2 bisected to the B4 merge `776113f`: ruled paper, now the default, counted as ink in the probe
  window; the coordinator's test fix `47f36c1` counts only ink-dark pixels and still fails with smoothing off.
  Ticket 154 stopped on its guard (B4's fix not yet merged); ticket 156 was cancelled to add the INK-2 fix.
  Ticket 157 is the run above (KNOWN_ISSUES, CI: the global timeout).
- **Owner answers:** G1 icons approved (15:06 UTC: Apple Pencil only uses Lucide `pointer-off`; a new Ballpoint
  glyph, Fineliner `pen`, Graphite Pencil `pencil-line`; Focus mode `maximize` to enter, `minimize` on the exit
  puck). U2 presets approved to merge (15:19 UTC) with "Save current highlighter as preset" and the add row first
  in More.
- **Reviews and rounds:** the G1 wiring check (`fe6d600`: the Enter-focus control still showed `eye`, the exit
  puck the active tool) → last wiring round `dfddd5b` (merges train 6 and U2) → claude-opus-5-5 re-check PASS
  (`9dc8c1f`). U2's polish check (`f969e2b`: the denser sheet body reached every compact sheet) → polish fix
  `7d9cafc` (More only) → claude-opus-5-5 re-check PASS (`28a2bd6`). B8 built (`0d2e0e4`) → claude-sonnet-5-5
  review FIX NEEDED (`3fa6f8c`: a failed chunk write stops all later persistence; a re-recovery appends a duplicate
  segment) → fix round on rulings `d9c854a`. B3x's fix round on the same rulings finished (`36c2b75`; coverage
  ticket 159 above every threshold) → claude-opus-5-5 re-check; B13's is in its final checks. B11's
  gemini-4-carbon re-check PASS (`178a477`: all 8 guard mutations killed; 3 minors and 2 nits go to KNOWN_ISSUES).
- **Sync train staged** (`Kav1n/sync-train-stage`, worktree `train3`): B11 (`8a3dd30`) and B11w (`a0c4ece`) with
  the coordinator's integration commit `f499b87` (P1 repoints, direct `SafetyBanner` imports, the
  `restoreTrashedNotebook` re-export, B6's `requestBlob` wired, E4 flipped to `it`). Two E4 integration tests failed
  on B11's contact gate (ruling 17) against B11w's wiring → claude-opus-5-5 fix `6140d6f` (a local commit counts as
  pending at once, even during a contact) with a stricter E4 sign-in test. Two B11w offline E2E cases then failed
  on train 6's lazy cover chunk: after B14's prevented `vite:preloadError`, a failed `import()` resolves to
  `undefined` → cover fix `48de910` (a module-level loader renders the plain fill and retries on the next mount
  and when the window comes back online) and a gemini-4-carbon review PASS of the round (`7d6737f`: 0 blockers,
  0 majors, 3 minors, 2 nits). Its minor 3 is fixed in the train: `49b733e` imports `BlobUnavailableError` by
  path, so the editor chunk no longer links the sync core (202.2 → 164.3 KB gz). `41a339c` raises Playwright's
  global timeout to 90 minutes. Full CI ticket 162 is in line. B11v follows in a later train so that it does not
  hold up B11 and B11w.
- **Train 7 staged** (`Kav1n/train-7-stage`, worktree `train2`): B12's lift of B14p's four `test.fixme` cases
  (`988ecac`), G1 after its re-check (`9dc8c1f`, which carries U2 `21a9cae`; merge `26e07a3`, with the re-check's
  one-line `components.md` fix `2774b5f`), U2's polish fix after its re-check (`28a2bd6`; merge `e6bca94`) and the
  coordinator's E2E fix `91a0e66` (`settleTransitions` waits two frames, then until no transition is listed). B8
  rides a later train. Full CI ticket 160 started at 17:08 UTC. The sync train merges train 7 before its own CI,
  so the two CIs can run at the same time.
- **Next:** train 7's CI, then the sync train's (stacked on train 7); the B3x and B13 re-checks and trains; the B10
  and B7 reviews, the B8 re-check and B11v's review.

## CP-17 — 2026-12-08 (merge train 7: G1 glyphs, U2 preset slots, B14p's four E2E cases lifted)

- **Merge train 7** (`c2946d0`; `Kav1n/train-7-stage` at `91a0e66`): B12's lift of B14p's four `test.fixme` E2E cases
  (`988ecac`: `K`, ⌘., Escape and the 4-finger tap, which first turns on `touch.tap4`), G1 after its wiring re-check
  (`9dc8c1f`, merged `26e07a3`, with the re-check's one-line `components.md` fix `2774b5f`), U2 after its polish
  re-check (`28a2bd6`, merged `e6bca94`) and the coordinator's E2E settle fix `91a0e66` (`settleTransitions` waits
  two frames, then until no transition is listed). Library entry 184.6 KB gz, editor chunk 163.1 KB.
  Full CI ticket 160 on `91a0e66` passed stages 1–6; stage 7 had run 777 of 822 tests (713 passed, 64 skipped, 0 failed)
  when the ticket's outer `timeout 4500` stopped it at 18:23:30 UTC under heavy server load. The 45 tests it did not
  reach ran one spec file per command: 43 passed and 2 skipped by design. Stages 8–9 passed with `--from 8`. The merge's
  non-docs tree equals `91a0e66`.
  The WebKit dark-mode axe flake in `b4-pages` did not recur, so its KNOWN_ISSUES entry moved to Resolved.
- **Owner:** Kavin's G1 icons (15:06 UTC) and U2 presets (15:19 UTC) are on the integration branch; Elilarasi has
  the U2 merge commit.
- **Next:** train 8 (worktree `train`, port 5926): the sync train (ticket 162, stacked on train 7), the fix for the
  Trash purge race behind LIB-4 (claude-opus-5-5 `ctx_91b4b58c909f`), B8 (re-check PASS `ca47841`, with its
  `requestBlob` wiring `44057f4`) and the U2 focus hand-off fix (claude-sonnet-5-5 `ctx_43de016b4b81`), one full CI,
  then merge. Then train 9: B3x after fix round 2 and its verification, B13 after its re-check (claude-opus-5-5
  `ctx_8f5d48ae7ce5` on `066f22d`), and B10, B7 and B11v after their reviews; then feature-complete.

## CP-18 — 2026-12-08 (merge train 8: B11 and B11w Drive sync, B8 audio, the LIB-4 purge fix)

- **Merge train 8** (`0eed99d`; `Kav1n/train-8-stage` at `e0daa0a`): the sync train (`41a339c`: B11 Drive sync core
  `8a3dd30` with its re-check note `178a477`, B11w sign-in, sync wiring and UI `a0c4ece`, stacked on train 7 `ec701d1`;
  the integration commit `f499b87` with the P1 repoints and B6's `requestBlob` wired, the E4 pending-count fix
  `6140d6f`, the cover thumbnail fix `48de910`, the review PASS `7d6737f`, `49b733e` keeping the sync core out of the
  editor chunk, and the 90-minute E2E timeout `41a339c`), B8 audio recording and playback (`1717528`: re-check PASS
  `ca47841` and its `requestBlob` wiring `44057f4`; merged `e4d4b4d`) and the LIB-4 Trash purge fix (`bf5bba5`: a purge
  skipped on `DocInUseError` retries once the doc is released; merged `e0daa0a`). Train 8 fixes review
  (`docs/notes/train8-fixes-review.md`): LIB-4 PASS, U2 FIX NEEDED (blocker U1), so the U2 focus hand-off fix
  (`4ee42af`, merged as `2dccf0c`) was reset out of train 8; its re-fix lands in train 9. ADR-0004 §3–§14 amended
  (B11-fix and B11w rulings). Library entry 186.5 KB gz, editor chunk 166.6 KB (train 7: 184.6 and 163.1).
  Full CI (ticket 169 on `e0daa0a`, 20:03–21:13 UTC) passed all 9 stages: 3,079 Vitest tests (241 files); E2E 835
  passed, 66 skipped and 0 failed of 901 on the 8 projects (52.6 min, no retries); check:deps clean; audit 0 production
  vulnerabilities. The merge adds only docs and main's tooling commit `bd73242` (`scripts/check-changed.sh`, which CI
  does not run), so it needs no second CI.
- **Ticket 162** (the sync train's own CI on `41a339c`, now history): stages 1–6 passed (3,040 Vitest tests; library
  entry 185.5 KB gz, editor chunk 164.3 KB); E2E ran 878 tests: 809 passed, 66 skipped and 3 failed, all on WebKit:
  [LIB-4] 30-day expiry in both orientations (the Trash purge race, fixed by `bf5bba5`) and U2 [TOOL-2] on
  webkit-landscape (the preset focus hand-off race; its re-fix lands in train 9); stages 8–9 did not run.
- **KNOWN_ISSUES:** new open entries for the sync train (B11 and B11w re-check findings, a sync Vitest load flake, lazy
  chunks that resolve `undefined`, the sync-train review's follow-ups), B8 (re-check minors and nits, the `compose()`
  notes), LIB-4 (a held doc delays its purge; the train 8 fixes review's three follow-ups) and the incremental `tsc`
  false alarm; B6's `requestBlob` entry now says it is wired. Resolved: LIB-4's WebKit expiry case, the E4 pending count
  and the `docStore.recovered()` gate; U2's focus race is a new open entry until its re-fix lands in train 9.
- **Next:** train 9: B3x (re-check 2 PASS `b5858a6`, staged), B13 (re-check PASS `dbca804`, staged), B10 and B7
  (building, then gemini-4-neon reviews), B11v (gemini-4-carbon review FIX NEEDED `4b6eec2`: 0 blockers, 3 majors, 3
  minors, 2 nits; claude-opus-5-5 fix round 1 done at `35ec302` with all 8 items fixed; gemini-4-neon re-check
  `ctx_d41ac2641bfb` running) and the U2 focus re-fix (re-check PASS `a69061f`, staged) → one full CI → feature-complete
  (target Dec 9 evening UTC); B3e (started early on train 9 at `3e76e6a`) is built (`123c59c`) and in its
  claude-opus-5-5 review: it joins train 9 if it passes before that CI, otherwise it merges after. Owner rule (20:51
  UTC, amended 21:13): UI work is authored and reviewed by claude-opus-5-5 or gemini-4-neon, gemini-4-carbon may also
  take UI design work when needed, and one family authors while the other reviews (`docs/MODEL_ROUTING.md`). Kavin asked
  for quality checks before merge: gemini-4-neon passed the U2 focus fix (`9dad891`: 0 blockers, 0 majors, 2 minors, 2
  nits), and the claude-opus-5-5 check of the B8 audio UI is running; train 8 merged without waiting for it, so B8
  fixes, if any, ride train 9 as a follow-up. Then wave 4 (D4a–D4d with Q1, Q3 and S1; then Q2, V1 Phase B and H1) and
  the R7 picks (C2, C8, C4, C3 and C6 specs drafted; C6a, the codec flag bits C6 needs, builds early).

## Pause — 2026-12-09 ≈ 03:50 UTC (VM shutdown; not a checkpoint)

- Kavin is shutting the server VM down (relayed by Elilarasi at 03:45 UTC). Every live task committed its work in
  progress, pushed its branch to `origin` as a backup (plain push) and paused; no worker or test run starts until Kavin
  says so.
- Train 9 is staged at `50038de` (`Kav1n/train-9-stage`) with the CP-19 candidate `3e87139`
  (`Kav1n/cp19-candidate`); its final full CI (queue ticket 239, from 03:19 UTC) was cut off in `test:coverage`, so it
  reruns first after the restart.
- Paused: Q1, S1 and B7f (claude-opus-5-5, all three on `3e87139`), the D4a follow-up (gemini-4-neon, `fd15041`) and
  the Q3 fix round 1 (claude-opus-5-5, `795916e`). The resume list, with each task's branch, step and first action,
  is in `docs/STATUS.md` ("Paused for the VM shutdown").

## CP-19 — 2026-12-09 (merge train 9: B3x, B13, B11v, B3e, B10, B7, the B8 UI fixes; Phase 4 feature-complete)

- **Merge train 9** (`3e87139`; `Kav1n/train-9-stage` at `50038de`): B3x Pencil, Study Tape and Zoom Box (fix round 2
  `a1ac2e9`, merged `fc3964d`; claude-opus-5-5 re-check 2 PASS `b5858a6`: 0 blockers, 0 majors, 3 minors, 4 nits, note
  merged `12fa355`; the Graphite Pencil `pencil-line` icon in every tool map `9da838e`, the re-check's m6 test
  `072b907`); B13 Settings, onboarding, Welcome and themes (fix round `066f22d`, merged `34191be`; claude-opus-5-5
  re-check PASS `dbca804`: 0 blockers, 0 majors, 11 minors, 6 nits, note merged `248468e`; its m2 and m9 fixed in the
  train `7b16986`; tests updated for its Welcome client id and first-run Welcome `3e76e6a`, `4454303`); the U2 preset
  focus hand-off re-fix for the WebKit TOOL-2 race (round 1 merged `2dccf0c`, rounds 2–3 `ce226d3`; gemini-4-carbon
  re-check PASS `a69061f`, nit R3-1) with Kavin's check of it (gemini-4-neon PASS `9dad891`: 0 blockers, 0 majors, 2
  minors, 2 nits; note merged `66c4fbe`); B11v version history and library backup (fix round 1 `35ec302`; gemini-4-neon
  re-check PASS `96f79b3`: 0 blockers, 0 majors, 0 minors, 0 nits; merged `f4b7b4f`); C6a codec flag bits 7 filled and 8
  dotted (gemini-4-carbon review PASS `1e62aa2`: 0 blockers, 0 majors, 0 minors, 3 nits; merged `5e0bc0d`); Kavin's B8
  audio UI check (claude-opus-5-5 FIX NEEDED `358ab5f`: 0 blockers, 6 majors, 8 minors, 9 nits; note merged `3c97491`);
  B3e Elements (stickers, INK-10; claude-opus-5-5 re-check 3 FIX NEEDED `b3f8fa4`: 0 blockers, 1 major, 0 minors, 4
  nits → fix round 4 gemini-4-neon `ctx_456d58742582` done (`0670d1a`) → claude-opus-5-5 re-check 4 `ctx_0eae2b752a1b`
  PASS (`f14cafa`: 0 blockers, 0 majors, 4 minors, 1 nit); merged `f64f3c0`); B10 search, handwriting recognition and
  convert-to-text (`fetch:models`; gemini-4-neon re-check PASS `896c898`: 0 blockers, 0 majors, 0 minors, 0 nits; merged
  `c77b2c8`); B7 PDF import, annotation and export (R8's PDF backups in B11w's sync, the SYNC-3 E2E check; gemini-4-neon
  re-check PASS `412baa3`: 0 blockers, 0 majors, 0 minors, 0 nits; merged `fef1738`); the B8 audio UI fixes (the
  recovery notice, the Recordings pill; claude-opus-5-5 re-check 2 FIX NEEDED `c9a3dc2`: 0 blockers, 0 majors, 4 minors,
  3 nits → fix round 3 gemini-4-neon `ctx_7274c1e9cab2` done (`b0e0a14`) → claude-opus-5-5 re-check 3 `ctx_f531c482a7fc`
  PASS (`351ffc0`: 0 blockers, 0 majors, 0 minors, 4 nits); merged `81f4fa9`, `f411a6f`); train fixes `8264ff1` (a test
  typed plainly for TS2590), `63cc156` (`#/settings` is a registered route since B13), `d38dd7e` (ten pre-flight
  Chromium E2E failures from cross-task interactions) and `c8ac422` (Prettier); later: `35932da` (raise the Playwright
  test timeout to 240 s and globalTimeout to 180 min for train 9 under load), `02a20bc` (override
  IDBFactory.prototype.open in the b2w-boot VersionError case so WebKit cannot drop the expando), `d97feab` (raise the
  Playwright globalTimeout to 360 min for the final train 9 run under load), `f1a0e0c` (wait up to 15 s for the B11v
  library import action in compose.test), `50038de` (narrow the canvas before getContext('2d')); main `c2d9813` merged
  in (`a26a6d1`: CP-18 docs and the C-picks specs); ADR-0006 §5 lists `zoomBox.previousLine` (`cdfeccd`). Library entry
  192.7 KB gz, editor chunk 223.3 KB (train 8: 186.5 and 166.6).
  Full CI on `50038de`: queue ticket 1, 04:27–05:49 UTC (82 min); stages 1–6 green; E2E ran 1124 tests on the 8
  projects: 985 passed, 130 skipped by design and 9 failed, so stages 8–9 did not run (run on `f50f847` instead: both
  green). Eight failures were five test bugs, fixed test-only in `f50f847` ([SET-1] read `__nenFirstFrame` once, before
  WebKit's first frame; two B3e tests assumed landscape at 820 pt, where the Text box tool sits in More and Settings
  behind Open sidebar) and in `ad1a7a1` and `968a877` (B13's one-time tips, whose toast sits outside any landmark, were
  up at the axe checks of `u2-presets.spec.ts:57` on `chromium-landscape` and of the [GEST-4] @layout overlay test on
  all four layout projects; those tests now turn tips off), then checked on `968a877` with format, lint, typecheck and
  the four specs on all 8 projects (queue ticket 12, 87 passed, 3 skipped by design and 0 failed of 90,
  06:07–06:19 UTC). The ninth, `b11w-sync-status.spec.ts:350` on `webkit-portrait` (the device page's sync-chip click
  was blocked 12 min by the "updated in another tab" banner; it passed on `webkit-landscape` and in the earlier portrait
  run), is triaged by T9a. `77614d4` merges main's pause docs into the candidate, so main is `968a877`. The merge adds
  only Markdown docs over `50038de` (14 files); `docs/design/ia.md` changes only outside the §8 string rows that
  `strings.test.ts` reads, so it needs no second CI.
- **Owner:** Kavin's UI rule (2026-12-08 20:51 and 21:13 UTC, recorded at CP-18: claude-opus-5-5 or gemini-4-neon author
  and review UI work, one family each way; gemini-4-carbon may do UI design) governed train 9's UI reviews and fix
  rounds. B8 audio check (2026-12-08 22:00 UTC): a one-time notice after a reload or crash mid-recording (Resume
  recording, Dismiss), and the Recordings pill ships now, in the recording pill's place above the page pill (B8 spec
  amendment). PDF export and handwriting picks (2026-12-09 00:08 UTC; PRD and ADR-0005 `a9ceae6`): 1A, after CP-19 B7f
  writes the constant-width pens as stroked centrelines and simplifies outlines more (RDP ε 0.15 → 0.3 pt), then the PRD
  §5.8 PDF-2 budget is set to the measured sizes; 2A, the pencil exports as a solid soft stroke by default (grain later,
  no UI), amending B7's ruling R9; 3A, TrOCR stays and the IAM licence question is decided before any public release
  using Q1's comparison (the handwriting download is 83 MB). B7 rulings (00:56 UTC): the library-entry allowance is
  +1,250 B over `63cc156`, and during a Drive Reconnect the PDF backups save on the device.
- **Queue policy** (set for wave 4 on 2026-12-09; in `docs/STATUS.md`): merge trains are the only full CIs; a task's
  pre-review gate is one queued run of the CI stages without E2E plus its own E2E specs (D4a, D4b and D4c add the whole
  `chromium-landscape` project). Q1, S1, B7f and the D4a follow-up were briefed so.
- **Not in train 9:** Q3, the fault-injection audit (claude-opus-5-5 review FIX NEEDED `664271c`: 1 blocker, 11 majors,
  3 minors; fix round 1 claude-opus-5-5 `ctx_d68c449e8f51`, then a gemini-4-neon re-check) → train 10; D4a (built
  `28801fe` on train 9's `63cc156`; claude-opus-5-5 review FIX NEEDED `80617fe`, fix round 1 `5b28d67`, re-check 1 PASS
  `83533b2`) merges in train 10 after its follow-up on the CP-19 tree.
- **Lesson:** a task's gate and its reviews run its own E2E specs on the three full-suite projects. Two B3e tests that
  assumed landscape passed every review on landscape projects and first failed in the final CI on `webkit-portrait`; the
  queue policy in `docs/STATUS.md` and the gate bullet in `docs/MODEL_ROUTING.md` say so now.
- **KNOWN_ISSUES** (`cp19_ki.py`): 86 new or reworded Open entries (3 by hand: CI #350 and the colour square added, the
  toast landmark reworded) and 7 new Resolved entries (U2's WebKit [TOOL-2] preset focus race among them).
- **Next:** the D4a follow-up on the CP-19 tree (gemini-4-neon `ctx_f712f8e00f1e`) → claude-opus-5-5 re-check → train
  10; D4b and D4c start from its head. T9a (claude-opus-5-5 `ctx_ca595e14842d`) triages the CI failure #350 (phase 1 due
  about 08:00); any product fix joins train 10. Started on the CP-19 candidate (`3e87139`) while its final CI ran: B7f
  (owner decision 1A; then the PRD §5.8 PDF-2 budget is set to its measured sizes), Q1 and S1 (wave 4). Train 10: Q3,
  the D4a follow-up and B7f, with the follow-ups B11w disabling "Export PDF backups" during a Drive Reconnect and one
  shared `createLateRequestBlob` for B8 and B11w; train 11: Q1, S1, D4b and D4c. Then D4d, Q2, V1 Phase B and H1; then
  the R7 picks C2, C8, C4, then C3 with C6.

## CP-20 — 2026-12-09 (merge train 10: Q3, D4a, T9a, T10c, T10b, the gestures-keyboard fix)

- **Merge train 10** (`ec2518b`; `Kav-1n/train-10` at `9cca23d`, worktree `train10`, from main `bf3bb0d`):
  - Q3 (`5ebc95c`, merges `e6bee1e`): the offline and sync fault-injection audit (the D1–D11 and S1–S10 suites,
    `e2e/q3-faults.spec.ts`, the `npm run test:faults` gate: 0 of 9,608 checked strokes lost); Q3-F3 and Q3-F4 fixed in
    `src/storage/purge.ts`, Q3-F5 open; gemini-4-neon re-check 1 PASS.
  - D4a (`d567e7e`, merges `dafdd55`): direction 3 "Tldraw Ink" with the lavender accent at the token layer
    (`docs/design/tokens.json` v1.1.0), Inter bundled (OFL-1.1), opaque chrome panels; claude-opus-5-5 re-check 2 PASS
    (`aa7bf2a`).
  - T9a (`a41b586`, merges `0dec81d`): the fix for train 9's CI failure #350. Offline, a preload error is neither
    reported nor prevented (B14 §2 amended), a failed cold open closes the panel with a toast, and the sheets load again
    on `online`; gemini-4-neon review PASS, 0 issues.
  - T10c (`07840c8`, merges `8d6de9d`): the CSP unit test stops scanning `dist/` (`check:dist` covers it), B8 Ru1 (a
    `data-nen-toolbar` marker for the audio fills helper), Ru3, Ru4 and one late request blob in `compose.ts`;
    claude-opus-5-5 review PASS (`2bb8c17`), then a test-only fix of its issues 1, 2 and 5.
  - T10b (`3f631e5`, merges `aebe04d`): the Elements popover leftovers RC3-3 (`Popover` takes the measured width) and
    RC4-1 to RC4-4 (the rename field at 320 pt, the card menu on resize, Escape and focus return, an outside
    pointerdown); claude-opus-5-5 review PASS (`aebe04d`), its follow-ups in T11a and D4c.
  - `39c21b5`: a test-only fix of the `gestures-keyboard` undo flake (see Test-only fixes).
  - `0d364a2`: the train's `docs/KNOWN_ISSUES.md` update (see KNOWN_ISSUES).
  - `9f1ca45`: the test-only fix from the CI triage (see Test-only fixes).
  - `9cca23d`: the CI triage's `docs/KNOWN_ISSUES.md` entries (see KNOWN_ISSUES).
- **Full CI** (queue ticket 25: `npm run ci` on `0d364a2`, queued 08:21 UTC, in slot 2 from 08:31): stages 1–6 passed
  (format, lint, typecheck, tokens, coverage with 4,449 Vitest tests passed and 2 expected failures in 373 files, and
  the build with its dist and bundle checks); stage 7 ran 1,169 Playwright tests on the 8 projects with 2 workers.
  Result: The full CI (queue ticket 25 on `0d364a2`) passed stages 1–6 and stopped at stage 7: 1,022 Playwright tests
  passed, 4 failed and 143 were skipped (no flaky). [SET-1] and [SET-2] (`e2e/b13/settings.spec.ts:54` and `:340`) on
  webkit-landscape and [ONB-1] (`e2e/b13/onboarding.spec.ts:356`) on chromium-landscape were load flakes that passed 2
  of 2 alone; `e2e/b11w-sync-status.spec.ts:274` on webkit-landscape was a navigation-cancel race in the page-error
  check, which `9f1ca45` allows test-only, after which that describe passed 6 of 6 on webkit-landscape, webkit-portrait
  and chromium-landscape. Stages 8 and 9 did not run, so `npm run check:deps` and `npm run audit` ran by hand on the
  train branch and passed (0 production vulnerabilities); no second CI ran. Library entry 193.0 KB gz, editor chunk
  223.4 KB (train 9: 192.7 and 223.3). Main gained only coordinator docs since `bf3bb0d`, none that tests read, so
  merging main needs no second CI. The commits after `0d364a2` are under Test-only fixes and KNOWN_ISSUES.
- **Test-only fixes:** `39c21b5` (before the CI): the `[GEST-4][HIST-1]` undo test in `e2e/gestures-keyboard.spec.ts`
  timed out in the D4a and D4b gates under load. Its first hardware keypress queued B13's shortcuts tip, whose toast
  announced through the same single live region as "Undid stroke" and replaced it. The test now turns tips off, as
  `968a877` did for the `[GEST-4]` @layout overlay test; the product fix is T11c's. After the CI: `9f1ca45` (CI triage).
- **KNOWN_ISSUES** (on the train branch, `0d364a2`): the train 10 items' entries resolved and their review follow-ups
  added; the B13 tip announcement race behind the `gestures-keyboard` flake logged; PF-1 added (outside the editor a PDF
  import or backup pill can cover the status toast; older than T10a). The CI triage's entries: `9cca23d`. CP-20 makes no
  other KNOWN_ISSUES edit.
- **Decisions today that matter later:**
  - B7f option B (ruled 06:48, told to Elilarasi): the parity shots showed the polyline centrelines faceted at 200 %
    (small loops as octagons), so the constant-width pens export as smooth C1 cubic centrelines that keep sharp corners,
    inside ε 0.3 and the 0.4 pt parity bound. If the fit misses, the polyline output stays and smooth centrelines become
    a follow-up. The PRD §5.8 PDF-2 budget is then set to the measured sizes.
  - T10a goes to train 11: its claude-opus-5-5 review found FIX NEEDED (`f66a33c`: 1 major, 3 minors and 4 nits, all in
    the tests and the note; the product change is correct), so train 10's CI started without it. Fix round 1
    (`ccf1af2`), re-check 1 FIX NEEDED (`f9739c5`: 1 minor, 1 nit) and fix round 2 (`11f15a7`, checked by the
    coordinator) followed.
  - The tip and announcement race is T11c's to fix in the product: a tip waits until the live region has been quiet for
    1.5 s (`TIP_QUIET_MS`), and the three `gestures-keyboard` tests that turned tips off turn them back on. Train 10
    added the third (`39c21b5`).
- **Disk freed today** (the coordinator): 767 MB at 07:05 (build output in merged workspaces and `/tmp` copies of merged
  work), 485 MB at 07:49 (`test-results` in `t9-snap` and `train9`, T9a's evidence, after its review passed), 911 MB at
  08:14 (`node_modules` in 11 merged, pushed, idle workspaces; 8.0 GB apparent, the rest hard links that live workspaces
  keep) and 742 MB at 08:16 (regenerable output in `train4`, `fix-review` and `ui-directions`, whose heads are not in
  main, with Elilarasi's OK): 2,905 MB in all, about 2.9 GB. At 09:00 `b10-search`'s `node_modules` went too (684 MB
  apparent, 16 MB freed: hard links shared with live workspaces).
- **Live at CP-20:** T10a, T11a, T11c and Q1 ready for train 11; S1 in its gemini-4-carbon review; D4b and D4c in fix
  rounds; B7f in its gate run (queue ticket 26). After CP-20, clean `train10`, `q3-faults`, `d4a-tokens` and `b8-audio`
  once no registered worker is live there (the Q1 and D4b reviewers are registered in `d4a-tokens`, the T11c reviewer in
  `q3-faults`, the D4c reviewer in `b8-audio`) and train 11 has copied `node_modules` from `train10`.
- **Next:** train 11 from main at CP-20: T10a, T11a, T11c, Q1, S1, D4b, D4c and B7f, each merged once it is ready
  (seams: `StatusHost` (T10a changes `StatusHost.tsx`, D4b `StatusHost.module.css`); T10a's E2E test 3 against T11c's
  1.5 s tip quiet window; Q1's changes to `engine.ts`, `playwright.config.ts`, `package.json` and the string files (T10a
  also changes `en.ts`)); then one full CI and CP-21. Then D4d, Q2, V1 Phase B and H1; then the R7 picks C2, C8, C4,
  then C3 with C6.

## CP-21 — 2026-12-09 (merge train 11: T10a, T11a, T11c, Q1, B7f, D4c, S1, the PDF-2 amendments)

- **Merge train 11** (`2d7fa0b`; `Kav-1n/train-11` at `e5c11fe`, worktree `train11`, from main `ddcfb1f`):
  - T10a (`6a2a114`, merges `11f15a7`): one Notifications region (`a11y.notifications`, with its `docs/design/ia.md` §8
    row) around the toasts, the safety banners and the PDF import and backup pills, rendered only while it has content;
    the axe `region` exception in `e2e/gestures-touch.spec.ts` is gone. The claude-opus-5-5 review and re-check 1 found
    FIX NEEDED (tests and note only), fixed in two rounds, the second checked by the coordinator.
  - T11a (`7bb39b9`, merges `c3069b6`): the tap that closes a card menu no longer stamps or closes what it lands on, an
    RC4-1 E2E test that fails without the WebKit scroll fix, one `Popover` width mechanism and the E2E gaps from T10b's
    review (issues 1, 2, 4, 5 and 6; issue 3 went to D4c); claude-opus-5-5 review and re-check 1 PASS, two small fix
    rounds.
  - T11c (`2129bee`, merges `5a28441`): a tip waits until the live region has been quiet for 1.5 s (`TIP_QUIET_MS` in
    `src/app/onboarding/tips.ts`); opening the shortcut overlay by any route counts as learning the shortcuts tip; the
    three `gestures-keyboard` tests turn tips back on; gemini-4-neon review PASS, a wording-only fix round.
  - Q1 (`74133a8`, merges `35d7867`; follow-up 1 `29552b9`, merges `6d46dc7`): `npm run bench` for the 12 PRD §10 rows
    with `docs/perf/bench-baseline.json`, the perf HUD, Stroke prediction and Export ink trace in Settings, a 60 s
    memory-only trace ring and `docs/perf/ipad-protocol.md`; the targets this server misses are listed as deferred
    bottlenecks, with no hot-path fix; gemini-4-neon review and re-check PASS. Follow-up 1 (B7f review issue 2): the
    P-PDF bench takes its targets from `PDF_SIZE_BUDGET`, and P-PDF and P-COMMIT re-ran after B7f and Q3.
  - B7f (`a7b402a`, merges `5b66b1a`; fix round 1 `609531d`, merges `e49eef7`): the fineliner and the highlighter export
    as stroked cubic centrelines that keep sharp corners, inside a 0.5 pt parity bound with the filled outline as the
    fallback; ε 0.3 pt (was 0.15); `PDF_SIZE_BUDGET` in `src/features/export/pdf/budget.ts`. The bench notebook shrank
    from 4,740.1 to 3,961.9 KiB (−16 %; the counted part from 2,834.1 to 2,083.6 KiB, −26 %). `PDF-2` misses on the
    reference corpus (674.4 KB per 1,000 variable-width strokes against 520, 452.08 against 360 for uniform), B7g (refit
    outline contours) is in progress for train 12, and the PRD §5.8 is amended to pin the budget to a named reference
    corpus per mix (`e5c11fe`). Export-20 speed passes (p95 1,628 ms against 5 s). gemini-4-neon review PASS (0
    Critical, 0 High, 1 Medium, 1 Low); fix round 1 added per-pen size guards to `budget.test.ts` (test-only).
  - D4c (`e2bfce9`, merges `10db61c`): the editor chrome in direction 3: 39 selectors in 11 CSS modules, toolbar islands
    with 10 px corners and icon buttons with 8 px corners that keep their 44×44 pt targets, the solid lavender tile only
    on tool picks (the ruled `tile` prop on `ToolButton`), a fixed OKLCH colour square, and the Zoom box, audio and Find
    bar restyled; claude-opus-5-5 review FIX NEEDED (2 majors, 9 minors, 6 nits), fix round 1, re-check 1 PASS (2 minors
    deferred; nit 13 to Q2, R1-1 to D4d).
  - S1 (`0818570`, merges `7f12180`): the PRD §10 Security gate passes on every criterion; findings S1-F1 to S1-F5, all
    Low or Informational, fixed (S1-F1: the lossless JPEG strip kept APPn and COM segments between progressive scans);
    122 unit tests over the 12 surfaces at the review, and 7 E2E tests in `e2e/s1-security.spec.ts` (fix round 1 added
    one); no UI change. gemini-4-carbon review PASS (3 minors, 2 nits); fix round 1 (`d0921e8`) took all five, and the
    OAuth fragment now leaves the address bar before boot's first await; re-check 1 PASS (`7f12180`: all five fixed, no
    new issue).
  - `9895755`: the PRD §5.8 `PDF-2` stroke budget (520 KB per 1,000 variable-width strokes and 360 KB per 1,000
    uniform-width ones) and the ADR-0005 §3 export method after B7f; `PDF-2` still misses on the reference corpus (see
    B7f above and Decisions).
  - `eaab3b8` (merges `86c57cc`, docs only, after the CI; in train 12 as `5dc42c6`): the B7f follow-up 2 note
    (claude-opus-5-5 `ctx_3b6ffda33273`, `docs/notes/B7f-followup2.md`): why `PDF-2` misses on the reference corpus, the
    options measured, and the recommendation that became B7g and the named reference corpus (see B7f above and
    Decisions).
  - `d1013fc`: the train's `docs/KNOWN_ISSUES.md` update, docs only, after the CI (see KNOWN_ISSUES).
  - `e5c11fe`: the PRD §5.8 amendment that pins `PDF-2` to a named reference corpus per mix (docs only, after the CI;
    see Decisions).
- **Full CI** (`npm run ci` on `0818570`; queue ticket 37 (task-17415), queued 11:59:58 UTC, in slot 2 from 12:00:25 to
  13:11:26): stages 1 to 6 passed; e2e failed one test, `e2e/b8-audio.spec.ts:597`, on webkit-1024 and webkit-split
  (1,103 passed, 2 failed, 143 skipped; 52.6 min); stages 8 and 9, run directly with `npm run ci -- --from 8` at 13:17,
  passed (audit: 4 moderate, unchanged). The failure is a pre-existing flake, not a train 11 regression (KNOWN_ISSUES
  (B8, T12a); T12a fixes it in train 12), and CP-21 proceeds on that disposition. Library entry 193.6 KB gz, editor
  chunk 225.8 KB (train 10: 193.0 and 223.4). Main had no new commits since `ddcfb1f`, so merging it needs no second CI.
  The commits after `0818570` (listed above) change docs only, none that tests read, so they need no second CI.
- **Test-only fixes:** none by the coordinator before the CI (B7f fix round 1 and Q1 follow-up 1 are test-only item
  merges, listed above).
- **KNOWN_ISSUES** (on the train branch, `d1013fc`, after the CI, docs only): the train 11 items' entries resolved and
  their review follow-ups added; `PDF-2` stays open (it misses on the reference corpus; B7g is in progress for train
  12). It also adds the (B8, T12a) entry for the train 11 CI failure: of two byte-identical audio segments the second is
  dropped, because M2 dedupes segments by blob hash alone. CP-21 makes no other KNOWN_ISSUES edit.
- **Decisions today that matter later:**
  - B7f's review PASS (`5b66b1a`) accepted the measured budget. The PRD §5.8 `PDF-2` stroke budget is now 520 KB per
    1,000 variable-width strokes and 360 KB per 1,000 uniform-width strokes, on top of ≤ 2× the source PDF, pencil
    outside (was 180 and 60 KB; the export measured 874.28 and 707.05 KB before B7f), and ADR-0005 §3 gives the export
    method (owner decision 1A, coordinator decision B; `9895755`); `PDF-2` still misses on the reference corpus (next
    line).
  - `PDF-2` misses on the reference corpus (674.4 KB per 1,000 variable-width strokes against 520, 452.08 against 360
    for uniform), B7g (refit outline contours) is in progress for train 12, and the PRD §5.8 is amended to pin the
    budget to a named reference corpus per mix (`e5c11fe`). B7f review issue 1 (a per-stroke size guard in the unit
    tests) became B7f fix round 1 and issue 2 (the P-PDF bench targets) Q1 follow-up 1; both merged into train 11
    (`609531d`, `29552b9`). B7f follow-up 2 (claude-opus-5-5 `ctx_3b6ffda33273`, a note only: `86c57cc`, in train 12 as
    `5dc42c6` and in train 11 as `eaab3b8`) found the causes: every stroke of Q1's variable-width mix exports as a
    filled outline and carries 105 to 109 pt of ink, 2.1× the 50.8 pt of B7f's corpus, and 501 of 702 uniform fineliner
    strokes miss the 0.4 pt parity bound and fall back to outlines. Rulings at 12:31: bevel joins and a thinner line are
    rejected (at most 2.9 % smaller); B7g, the refit of each outline contour (claude-opus-5-5 `ctx_00514ebc92a2`, due
    about 19:00, review gemini-4-neon `ctx_e24388f3a917`; follow-up 2 estimates 479.5 and 336.4 B per stroke on Q1's
    mixes), is approved for train 12, and so is pinning the PRD §5.8 budget to a named reference corpus per mix.
  - D4c: review issue 1 ruled as a `tile` prop on `ToolButton` that only the tool picks set; minors 9 (forced colours
    lose the selected state; older than D4c, and iPadOS has no forced-colours mode) and 10 (the colour square shows
    colours a tap does not pick) deferred; nit 13 goes to Q2, and R1-1 (key the gallery fixture's `ToolbarCapsule` tile
    on `item.slot`) to D4d.
  - S1 fix round 1 took all five review items (three minors, two nits); the coordinator cleared S1 ruling R5 for
    `src/main.tsx`, `src/app/sync/bootRedirect.ts` and its test, so the OAuth fragment is scrubbed before boot's first
    await (trade-off: a reload after a failed boot needs a new sign-in; an in-page retry completes).
  - D4b left train 11 for train 12 at 11:45: re-check 1 found FIX NEEDED (`51ada38`: 0 blockers, 1 major, 1 minor, 1
    nit; the band for the docked banner holds at 100 % text, not at the larger text sizes `ia.md` R13 supports, up to
    200 %). Fix round 2 (gemini-4-neon `ctx_10bba3beec32`) took the reviewer's rem-based band (done at `df66051`, logged
    12:11); claude-opus-5-5 re-check 2 `ctx_5ab4da644ae7` passed at `5608e95` (0 blockers, 0 majors, 0 minors, 2 nits;
    nits 19 and 20 go to D4d), and D4b merged into `Kav-1n/train-12` at 12:46 (`8cb83a9`; the coordinator made the
    branch at 12:03 from `0818570`).
  - Train 12 started early on train 11 branches. Q2 (gemini-4-neon, since 11:28 on `Kav-1n/q2-a11y` from `e2bfce9`)
    finished Stage 1 at 11:57 (`1049c90`). Its fence on the D4b, D4c, S1 and B7f files: Stage 2 part 1 may change the
    D4c and B7f files since 11:57, for accessibility fixes only; part 2 (the D4b files) starts once D4b is in train 12.
    V1 Phase A (gemini-4-neon, `Kav-1n/v1-visual` from `e2bfce9`, no UI file) passed its claude-opus-5-5 review
    (`c8f8d54`: 0 blockers, 0 majors, 4 minors, 9 nits; the findings go to Phase B) and merged into train 12 at 12:20
    (`135a15c`). Since `a4a6a0d` on train 12, `_build-common.md` asks that a new catalogue key gets its `ia.md` §8 row
    in the same change. In `e2e/support/geometry.ts` Q2's region goes right after the imports and V1's at the end. Q2
    redid its four items at `5acb3e8`; told at 12:47 to merge `Kav-1n/train-12` (with D4b) and run Stage 2, it finished
    at 13:05 (`d9ee692`: no merge conflicts, the queued audit run 22/22, 0 axe violations) and is in claude-opus-5-5
    review (`ctx_8e482c71a6a9`, task `task_14b0a6021bc6`, due 16:45); its one new string,
    `editor.pageIndicatorZoomA11y`, goes to the owner's veto window, which ends at 16:00. V1 Phase B part 1
    (gemini-4-neon `ctx_954b04be4d0a`, `c2f9654`: tests and docs only, diff checked by the coordinator, no review)
    merged into train 12 at `e80a85b`, and `871fe0b` holds the D4a ruling 17 spec follow-ups (Q2's contrast total
    320/320, H1's splash colours, V1's reference R10).
  - Q2 rulings at 11:57: the More menu's Present, Focus mode and Record audio toggles become `menuitemcheckbox` items
    with `aria-checked` (the KNOWN_ISSUES entry from B14p ruling 7, approved); new copy such as
    `editor.pageIndicatorZoomA11y` goes into the owner's veto window when Stage 2 ends; the reduced-transparency token
    and the crop stepper icons go to V1 Phase B.
  - H1 starts right after CP-21, in parallel with Q2 and V1 (spec ruling R7, `27bd79d` on train 12, amends R4: Stage 1
    writes both documents and ends with the questions for Kavin, Stage 2 follows once Q2 and V1 merge, and train 12's
    full CI is the gate): gemini-4-argon, reviewer claude-sonnet-5-5, worktree `h1-deploy`, branch `Kav-1n/h1-deploy`
    from train 12, port 5900; Stage 1 is due about 20:30. C2 stays after B7g, because both change the PDF export files.
  - Train 11 CI disposition (13:17): the `e2e/b8-audio.spec.ts:597` failure is older than train 11. On train 11 a rerun
    passed on webkit-1024 and failed again on webkit-split; train 10 (`9cca23d`) failed 1 of 3 runs on webkit-split
    (`--repeat-each=3`), and the recording code is unchanged since train 10. The likely cause: M2's idempotence in
    `sealSegmentFromChunks` dedupes segments by blob hash alone, and Linux WebKit's deterministic MediaRecorder stand-in
    makes two segments with equal chunk counts byte-identical, so the second one is dropped (a rare real data-loss bug
    as well; KNOWN_ISSUES (B8, T12a)). T12a fixes it for train 12: claude-sonnet-5-5 `ctx_8810feee7ca2` (task
    `task_4e451037d121`; worktree `t12a-audio`, branch `Kav-1n/t12a-audio-segment` from `8cb83a9`, port 5911; due
    17:40), reviewer gemini-4-carbon (`docs/notes/T12a-review.md`).
  - V1 Phase B item 10 (pen-type glyphs): part 1b made the glyph sheet (`5bf7cc2`,
    `docs/design/brand/sheets/V1-pen-types*`), and the question went to Kavin through Elilarasi: Lucide `pen-tool`, keep
    `pen` (the default, his choice of 2026-12-08) or a custom glyph after train 12. Phase B part 2 starts after Q2
    merges.
  - D4 owner gate (13:45): D4d's after set (`b78ffbd`, 11 shots in `.shots/D4/after2/`; the editor shots now wait until
    the ink tiles are sharp) went to Kavin through Elilarasi, and D4d merges only after his approval and a passing
    claude-opus-5-5 review. The shots show three older UI faults that the before shots show too; a new task, T12b
    (library sheet and field polish, claude-opus-5-5 builds, gemini-4-neon reviews), fixes them in train 12: the New
    notebook sheet selects no template chip (the default `{kind: 'lined'}` never equals the catalogue value), every text
    and search field draws a second, square focus halo inside its ring, and the search placeholder is cut off mid-word.
- **Disk:** no clean-up since CP-20 (every workspace still has its `node_modules`). A survey at 11:04 found 645 MB of
  build output (`dist`, `dist-e2e`, `coverage`, `test-results`) in 12 workspaces, 221 MB of it in `q1-perf`, so none was
  needed; 22 GB free when CP-21 was recorded.
- **Live at CP-21:** D4d (gemini-4-neon `ctx_fdd371afa537`; its after shots wait for Kavin's approval, asked at 13:45),
  the Q2 review (claude-opus-5-5 `ctx_8e482c71a6a9`), B7g (claude-opus-5-5 `ctx_00514ebc92a2`) and the T12a review
  (gemini-4-carbon `ctx_76c6b059df23`); V1 Phase B part 2 waits for Q2, and H1 (gemini-4-argon) and T12b start after
  CP-21. After CP-21, clean `train11`, `t10a-toasts`, `b3e-elements`, `t9a-anothertab`, `q1-perf`, `b7-pdf`,
  `d4c-editor`, `s1-security`, `train10`, `q3-faults`, `d4a-tokens` and `b8-audio` once no registered worker is live
  there.
- **Next:** train 12 in the worktree `train12` (`Kav-1n/train-12`, made at 12:03 from `0818570`; it also holds V1 Phase
  A (`135a15c`, merged at 12:20 after its review passed at `c8f8d54`), the spec line `a4a6a0d`, the B7f follow-up 2
  note (`5dc42c6`), the D4a ruling 17 spec follow-ups (`871fe0b`), V1 Phase B part 1 (`e80a85b`), D4b (`8cb83a9`,
  merged at 12:46) and the H1 spec ruling R7 (`27bd79d`); it merges the feature branch at CP-21 first, for the train 11
  head `e5c11fe`): in this order, Q2 once its claude-opus-5-5 review passes (`ctx_8e482c71a6a9`, due 16:45; the copy
  veto window ends 16:00), T12a once its gemini-4-carbon review passes (`ctx_76c6b059df23`, due about 15:45), D4d once
  Kavin approves its after shots and its claude-opus-5-5 review passes, B7g once its review passes (due about 19:00),
  T12b, V1 Phase B part 2 (it starts after Q2 merges) and H1 (Stage 1 due about 20:30); then one full CI and CP-22. H1
  starts right after CP-21, in parallel with Q2 and V1 (spec ruling R7, amends R4): gemini-4-argon, reviewer
  claude-sonnet-5-5, worktree `h1-deploy`, branch `Kav-1n/h1-deploy` from train 12 once it has merged the feature
  branch at CP-21, port 5900. Then the R7 picks C2 (after B7g: both change the PDF export files), C8, C4, then C3 with
  C6.
