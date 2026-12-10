# Model routing (coordinator-owned)

## Hard rules (user's)
- **Never** use ChatGPT or GitHub Copilot (Orca agent `copilot` is forbidden), in any form. Codex is allowed for
  this project (Kavin, 2026-12-07) but stays the owner's backup: workers run with `--agent antigravity`.
- Use the **whole Antigravity lineup** (Gemini + Claude + others). Do not rely only on Claude models.
- The separate **Claude Code account** (Orca agent `claude`, Claude Pro) only when genuinely necessary
  (e.g. Antigravity quota exhausted on all suitable models and the task is blocking).
- Existing subscriptions only. **No paid API credits.**
- Max reasoning effort only for hard architecture, design and engineering decisions.
- **UI design work (owner, 2026-12-08 04:10 UTC):** design directions, theme and token work, icons and glyphs,
  screen restyles and UI reviews use Antigravity `gemini-4-neon` and `claude-opus-5-5` together on each task:
  one authors, the other reviews (default: Neon authors, Opus reviews; the reverse is fine). Tasks already
  running keep their models; the rule applies to the next UI task and to reviews not yet started. Drawn icons
  also follow `docs/design/iconography.md` §0 (owner, 04:13 UTC).
- **UI work uses only Opus or Neon (owner, 2026-12-08 20:51 UTC; widens the 04:10 rule):** anything UI-related
  (UI design, front-end feature work, UI fix rounds and UI reviews) uses only Antigravity `claude-opus-5-5` or
  `gemini-4-neon`: one family authors, the other reviews. Sonnet, Carbon, Argon and Hydrogen (and Flash) no longer
  author or review UI work. It applies to every new dispatch, fix round and review from 20:51 UTC; UI work already
  running may finish on its model, but its review or re-check must be Opus or Neon. Non-UI work (sync, storage,
  codec, model, headless audits, tooling, docs) keeps the routing table below.
- **Carbon may also do UI design work (owner, 2026-12-08 21:13 UTC; amends the 20:51 rule):** `gemini-4-carbon` may
  author or review UI design work when it helps the design. Opus and Neon stay the default for all UI work; Sonnet,
  Argon, Hydrogen and Flash stay off it. One family authors and the other reviews, so Carbon (Gemini) pairs with
  Opus, never with Neon. Tasks already moved to Opus or Neon under the 20:51 rule keep their models.

## Antigravity lineup (`agy models`, ids verbatim; effort is the suffix)
| Model | Ids | Use for |
|---|---|---|
| Gemini 4 Neon | `gemini-4-neon-{low,medium,high,xhigh}` | Product/UX research, UI & visual front-end, design (xhigh for design-system and hard UI); with Opus, the only UI authors and reviewers (owner rule) |
| Gemini 4 Carbon | `gemini-4-carbon-{low,medium,high}` | Technical verification research, correctness-critical code, reviews of Claude-authored work; UI design work only when it helps, paired with Opus (owner, 21:13 UTC) |
| Gemini 4 Hydrogen | `gemini-4-hydrogen-{low,medium,high}` | Tests, fix loops, medium features, mechanical-but-careful edits (not UI work) |
| Gemini 4 Argon | `gemini-4-argon-{low,medium,high}` | Promoted 2026-12-07 after R2 and the B14 spec: spec drafting, medium research (B12 spec); not UI work |
| Gemini 3.8 Flash | `gemini-3.8-flash-{low,medium,high}` | Mechanical edits, formatting, simple lookups (not UI work) |
| Claude Opus 5.5 | `claude-opus-5-5-{low,medium,high,max}` | Sync/CRDT design & code, security review, hard engineering, reviews of Gemini-authored work, all UI work with Neon (owner rule) |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-{low,medium,high,max}` | Non-UI feature implementation and reviews (no UI work since 2026-12-08 20:51 UTC) |
| Gemini Pro orchestrator | `gemini-pro-orchestrator` | Not used (coordinator is Claude Opus 5.5 Max in Antigravity) |

## Routing table
| Task type | Primary | Fallback |
|---|---|---|
| Product / UX / competitor research | gemini-4-neon-high | gemini-4-argon-high |
| Technical verification research | gemini-4-carbon-high | claude-sonnet-5-5-high |
| Sync / CRDT / storage durability (design + code) | claude-opus-5-5-high | gemini-4-carbon-high |
| UI work: design (directions, themes and tokens, icons and glyphs, screen restyles), front-end features, UI fix rounds, UI reviews | claude-opus-5-5-high or gemini-4-neon-high: one authors, the other reviews (owner rules 04:10 and 20:51 UTC; xhigh or max for hard parts); gemini-4-carbon-high may author or review UI design work when it helps, paired with Opus (owner, 21:13 UTC) | none: on a quota limit, stop and ask |
| Ink engine (perf-critical) | claude-opus-5-5-high | gemini-4-carbon-high |
| Feature implementation, non-UI (UI features: UI row) | claude-sonnet-5-5-high / gemini-4-neon-high (split by module) | gemini-4-hydrogen-high |
| Tests, fix loops, non-UI (UI fix rounds: UI row) | gemini-4-hydrogen-high | gemini-4-argon-high |
| Task-spec drafting and rulings application | claude-opus-5-5-high / gemini-4-argon-high (UI task specs: Opus or Neon) | gemini-4-carbon-high |
| Mechanical edits | gemini-3.8-flash-high / gemini-4-hydrogen-low | — |
| Code review | **different model family from the author** (Gemini ↔ Claude); UI work: Opus ↔ Neon (Opus ↔ Carbon for UI design when it helps) | — |
| Security review | claude-opus-5-5-high (if Gemini authored) / gemini-4-carbon-high (if Claude authored) | — |
| Architecture, ADRs, integration, final calls | coordinator (Claude Opus 5.5 Max) | — |

- **Q3 fix round (2026-12-09 00:06 UTC):** Q3's fix round went to claude-opus-5-5 (its reviewer) instead of the
  gemini-4-hydrogen author, because the review found vacuous checks and hard-coded gate metrics; its re-check goes
  to gemini-4-neon.
- **B7f (2026-12-09 03:25 UTC):** B7's fix-round worker (claude-opus-5-5 `ctx_82318feda40d`) carries on as B7f by
  hand-off (`ctx_6d2f76ad710f`), because it knows the PDF export code; gemini-4-neon reviews it, as it reviewed B7.
- **Wave 4 on the CP-19 candidate (2026-12-09 03:20 UTC):** claude-opus-5-5 builds Q1 and S1. Q1 goes to gemini-4-neon
  for review (the HUD is UI); S1 goes to gemini-4-carbon, and gemini-4-neon checks any UI change S1 makes. The D4a
  follow-up stays with its author, gemini-4-neon, and claude-opus-5-5 re-checks it; D4b and D4c follow the same pairing.
- **T9a (2026-12-09 05:25 UTC):** claude-opus-5-5 triages train 9's final-CI failure #350 (the B11w quarantine E2E test
  blocked on `webkit-portrait` by the "updated in another tab" banner, B14 behaviour); a product fix gets a Gemini
  review, and any UI copy change goes to Kavin.
- **Train 10 follow-ups, D4b and D4c (2026-12-09 06:36 to 06:42 UTC):** gemini-4-neon builds T10a (a new worker),
  T10b (B3e's fix round 4 worker, handed off) and T10c (B8's fix round 3 worker, handed off), and claude-opus-5-5
  reviews each (T10b by B3e's re-check 4 reviewer, T10c by B8's re-check 3 reviewer), per the owner UI rule. D4b
  and D4c are new gemini-4-neon builds from D4a's head, reviewed by claude-opus-5-5.
- **B7g (2026-12-09 12:31 UTC):** claude-opus-5-5 (`ctx_00514ebc92a2`) builds B7g, the refit of the PDF export's outline
  contours that B7f follow-up 2 recommends; gemini-4-neon (`ctx_e24388f3a917`), who reviewed B7f, reviews it.
- **T12a (2026-12-09 13:20 UTC):** claude-sonnet-5-5 (`ctx_8810feee7ca2`) fixes the lost second audio segment that the
  train 11 CI found (M2 dedupes segments by blob hash alone); gemini-4-carbon reviews it.
- **H1 (2026-12-09 13:50 UTC):** gemini-4-argon writes H1 in stages (Stage 2a `ctx_423f020ab8fe`, fix round 1
  `ctx_326998d1b0ca`, Stage 2b `ctx_c65b0d08721c`); claude-sonnet-5-5 (`ctx_2fc586618a5a`) reviews it from 14:52, and
  the coordinator checks the fix round.
- **T12b (2026-12-09 14:00 UTC):** claude-opus-5-5 (`ctx_981d9f4e7207`) builds T12b, the library sheet and field
  polish; gemini-4-neon (`ctx_ad51a4d4b7d1`) reviews it (owner UI rule).
- **Q2 fix rounds (2026-12-09 14:35 UTC):** gemini-4-neon runs round A (`ctx_1ff6491526e7`) and round B
  (`ctx_14d784c849ed`); claude-opus-5-5 (`ctx_f9730e29395e`) re-reviews round A, and the coordinator checks round B's
  diff.
- **H2 (2026-12-09 15:21 UTC):** claude-opus-5-5 (`ctx_a123f91c0516`) builds the legal pages from `8f1a050`;
  gemini-4-neon (`ctx_0153d6c20eb0`) reviews them.
- **B7g review (2026-12-09 15:38 UTC):** gemini-4-neon `ctx_9447b4fa164f` reviews B7g in place of `ctx_e24388f3a917`;
  the builder, reopened as `ctx_ad10e4514622`, fixes the two lows.
- **HF1 and HF2 (2026-12-09 16:00 and 16:24 UTC):** two hotfixes from `8f1a050` after Kavin's 15:49 iPad report:
  claude-opus-5-5 (`ctx_e16d28b9d08e`) builds HF1 and gemini-4-neon (`ctx_99456310b17a`) reviews it; gemini-4-neon
  (`ctx_cb0fd19647df`) builds HF2 and claude-opus-5-5 (`ctx_55633eaedc91`) reviews it. HF2's test-only rounds
  (gemini-4-neon `ctx_ce3792446412`, then `ctx_91ca688102a8` for O1) are checked by the coordinator.
- **Q2b (2026-12-09 16:43 UTC):** Q2's builder, gemini-4-neon (`ctx_102b1226a84a`), builds the audit and runs its fix
  round as `ctx_de58116ee4fc` (18:41); claude-opus-5-5 reviews it (`ctx_4242592b4538`) and re-checks the fix round
  (`ctx_d97cfee36ce6`).
- **D4d follow-up (2026-12-09 17:08 UTC):** gemini-4-neon (`ctx_17261c5e246a`) fixes D4d's re-check items R1 to R5,
  tests and note only.
- **Q1 follow-up 2 (2026-12-09 17:53 UTC):** follow-up 1's builder, claude-opus-5-5 (`ctx_f07d984be93f`, reopened as
  `ctx_5a9baa997adc`), reruns the bench after D4's glass chrome and HF2; test and bench only, checked by the
  coordinator.
- **V1 Phase B, baselines and fix rounds (2026-12-09):** gemini-4-neon builds Phase B (`ctx_954b04be4d0a`) and the
  baselines (stage 1 `ctx_69dc722906ac` from 17:09, stage 2 `ctx_b5b690e4a09a`). Fix rounds 2 (`ctx_e77882ecb7cf`)
  and 3 (`ctx_f1825fc434bc`, from 21:05, when V1 moved to train 13) run on the V1 builder's terminal
  (`structworker_c9331cb7`, which built Phase A as gemini-4-neon `ctx_2a5648545d24`). claude-opus-5-5 reviews Phase A
  (`ctx_3ddecad25d66`) and Phase B (`ctx_de0a1e445fe9`, 18:20) and re-checks fix rounds 2 (`ctx_ed3e9e2c7657`) and 3
  (`ctx_e8012b8a02af`), so V1 follows the owner UI rule: gemini-4-neon authors, claude-opus-5-5 reviews.
- **HF3 (2026-12-09 19:02 UTC):** claude-opus-5-5 (`ctx_78db1cf194ab`) builds HF3 from `68f6943`; gemini-4-neon
  (`ctx_6745835a014d`) reviews it. After Kavin's OK (21:11), claude-opus-5-5 (`ctx_b12fd3775714`) runs the copy round,
  whose re-check passes at 21:49 (`8710eb3`).
- **C2 and C8 (2026-12-09 19:24 UTC):** from train 12 `d57f646`, claude-opus-5-5 (`ctx_8410bbc9b6d0`) builds C2 and
  gemini-4-neon reviews it; gemini-4-neon (`ctx_be2e43c8a66e`) builds C8 and claude-opus-5-5 (`ctx_630039485d81`)
  reviews it. Both go to train 13. After C8's FIX NEEDED review (21:24), gemini-4-neon (`ctx_5b665c0aebef`) runs C8's
  fix round 1, and claude-opus-5-5 re-checks it (owner UI rule).
- **HF4a and HF4b (2026-12-09 20:12 UTC):** two hotfixes from `68f6943` after Kavin's 19:53 iPad report on
  `4c226b7`: claude-opus-5-5 (`ctx_a5a91bc9d7fb`) builds HF4a and gemini-4-neon reviews it (port 5950); gemini-4-neon
  (`ctx_e17579657f43`) builds HF4b and claude-opus-5-5 (`ctx_5572b3244754`) reviews it. After HF4b's FIX NEEDED
  review (21:35), gemini-4-neon (`ctx_5ab971e8cb38`) runs its fix round 1 and `ctx_5572b3244754` re-checks it.
- **HF4c, HF5 and HF6 (2026-12-09 21:28 to 21:31 UTC):** after Kavin's data of 21:17 to 21:29, gemini-4-neon
  (`ctx_452768bca10c`) builds HF4c from `bd8e848` and claude-opus-5-5 reviews it; claude-opus-5-5 builds HF5
  (`ctx_6d1773e5c93a`, from `59794dc`) and HF6 (`ctx_b1f4abd3bad5`, from `68f6943`), and gemini-4-neon reviews both.
- **C2b, HF4d and the evening's reviews (2026-12-09 22:27 to 23:02 UTC):** gemini-4-neon (`ctx_35ebe4fe3cc6`) passes
  HF6, and gemini-4-neon passes C2 (port 5933). claude-opus-5-5 (`ctx_251a37214c05`) builds C2b from C2's `33c6ac3`, and
  gemini-4-neon reviews it. HF4b's reviewer, `ctx_5572b3244754`, is reopened as `ctx_f4cb44466529` for the fix round 1
  re-check. claude-opus-5-5 (`ctx_3595ddeb7c5a`) reviews HF4c, and gemini-4-neon reviews HF4a (worktree `hf4a-review`,
  port 5950). gemini-4-neon (`ctx_edf1fcb665cb`) builds HF4d from `eee8c87`, and claude-opus-5-5 reviews it (owner UI
  rule). For train 12, Q2b's builder, gemini-4-neon, makes the menu landmark fix in `q2-a11y`, and claude-opus-5-5
  (`ctx_281cf7a90a82`) reviews it.
- **Hotfix reviews (2026-12-09 23:16 to 2026-12-10 00:12 UTC):** HF4b's re-checker (`ctx_f4cb44466529`) passes it, and
  gemini-4-neon passes HF4a (worktree `hf4a-review`). claude-opus-5-5 (`ctx_c360fc13f174`) reviews HF4d. After HF4c's
  FIX NEEDED review (23:51), gemini-4-neon (`ctx_12aef75ae413`) runs its fix round 1. claude-opus-5-5
  (`ctx_91946b24249c`) re-checks C8's fix round 1.
- **Q2c (2026-12-09 23:27 UTC):** gemini-4-neon (`ctx_dff5a6ae2d96`) builds Q2c on train 12 `8d02531` and `v1-visual`
  `268b308`; claude-opus-5-5 re-checks it (below).
- **Release 2, C2b's review and C8's rounds (2026-12-10 00:11 to 01:24 UTC):** claude-opus-5-5 (`ctx_c360fc13f174`)
  passes HF4d in phase 2, and gemini-4-neon passes C2b. After C8's re-check (`4e53a5f2`), gemini-4-neon
  (`ctx_296ac9e8c7ba`) runs C8's fix round 2, and claude-opus-5-5 (`ctx_2e45618482d9`) runs re-check 2; C8's fix round 3
  starts at 01:24. HF4c's fix round 1 ends at 01:18.
- **Release 3 and the re-checks (2026-12-10 01:24 to 02:00 UTC):** gemini-4-neon (`ctx_58feb2180b00`) runs C8's fix
  round 3 (done 01:39), and claude-opus-5-5 (`ctx_7aa5bc9c1b56`) runs re-check 3. claude-opus-5-5 re-checks HF4c's fix
  round 1 (`ctx_0f32df8b1782`) and Q2c (`ctx_03fa2604a2ed`). claude-opus-5-5 (`ctx_b64627920420`) builds HF7 from
  `e66ba015` (port 5950), and gemini-4-neon reviews it. gemini-4-neon (`ctx_26a800ac5ed3`) builds HF8 from `4323cc33`
  (port 5957; done 01:56), and claude-opus-5-5 reviews it (owner UI rule). C4 comes next, on train 13: gemini-4-neon
  builds it (port 5935), and claude-opus-5-5 reviews it.

## Concurrency
- **Owner rule (2026-12-07 16:25 EST): no fixed worker cap** for this project or the other one on the server. Add a
  worker whenever the schedule needs it, including docs-only spec drafters. Hold back only when another worker would
  slow the whole server (8 cores, 31 GB RAM, shared with fitnessAppAttempt): agents are light, full CI and E2E runs
  are heavy.
- **Owner CPU plan (2026-12-07 21:42 UTC; replaces the load-12 rule):** the server stays at 8 vCPU / 31 GB. Heavy
  runs (full CI, full or multi-spec Playwright suites, coverage, repeat loops) go through the main checkout's
  `scripts/ci-slot.sh` (`E2E_WORKERS` capped at 2) into the shared server queue
  `/home/kav1nraavii/orca/shared/heavy.sh` (at most 2 heavy runs server-wide, `nice -n 10`). Vitest keeps
  `maxWorkers` at 1. Builders check only changed files while building (`scripts/check-changed.sh`); full lint,
  typecheck and CI run once at the pre-review or pre-merge gate. WebKit only where Safari behaviour matters. Full
  rules in `AGENTS.md` (Environment). When the queue is long, prefer workers that run no browsers.
- **Pre-review gate (coordinator, 2026-12-09, recorded at CP-19):** merge trains are the only full CIs (all 8 Playwright
  projects). A task's gate before its review is one queued run of the CI stages without E2E (format, lint, typecheck,
  tokens, coverage, build with the dist and bundle checks, deps, audit) plus its own E2E specs on the three full-suite
  projects (`webkit-landscape`, `webkit-portrait`, `chromium-landscape`; reviews run them there too, since two B3e tests
  that assumed landscape first failed in train 9's final CI); D4a, D4b and D4c add the whole `chromium-landscape`
  project. After a review's fix round, targeted checks only.
- Each build worker gets its own `new-child` worktree and a fixed E2E port (see build specs). Keep `df -h /home`
  above 10 GB and release each finished worker.

## Quota log (append; `agy usage` shows *remaining* %)
| When (EST) | Antigravity | Claude Code (Pro) | Notes |
|---|---|---|---|
| 2026-12-06 14:50 | all buckets 100% | session 2% used (resets 18:19), weekly 33% used (resets Sat 14:59) | Account ravi104@purdue.edu (fallback kav1nraavii@gmail.com) |
| 2026-12-06 15:07 | all buckets 100% | — | Before research wave 1 |
| 2026-12-06 15:40 | all buckets 100% | — | After research wave (R1–R6 done); D1 running |
| 2026-12-06 20:05 | all buckets 100% | — | CP-3; after A2, D2, B0 (running) |
| 2026-12-07 02:40 | all buckets 100% | — | B0 fix loop done; B0 merge |
| 2026-12-07 03:05 | all buckets 100% | — | Wave 1 launch (B1a, B2), B0t running |
| 2026-12-07 04:35 | all buckets 100% | — | CP-4; 6 live sessions (B1a, B2, U1 builds; B11w rulings; B12 draft; B3/B3s drafter idle) |
| 2026-12-07 08:10 | all buckets 100% | — | B2 review in, B1a re-check, B2w and B1b early starts, wave-3b drafting (≈ 8 live sessions) |
| 2026-12-07 09:55 | all buckets 100% | — | B1a and B2 fix loops, B2w and B1b builds, B6/B8 rulings, U1 P5; the 09:31 "no progress" escalations were model waits under load, not quota |
| 2026-12-07 12:25 | all buckets 100% | — | Wind-down on the laptop for the move to the Google Cloud server; the server re-checks quota |
| 2026-12-08 15:55 | all buckets 100% | — | Server: train 8 CI in E2E; B10, B7 and C6a builds, B11v fix round, B3e review live; owner UI rule (20:51 UTC) recorded |
| 2026-12-09 01:19 | no limit hit (no quota errors from any worker; not measured on the server) | — | CP-19 (train 9 merged, Phase 4 feature-complete); 16 vCPU after the 04:05 UTC restart; live: D4a follow-up, Q1, S1, B7f, T9a; Q3 re-check 1 PASS, waits for train 10 |
| 2026-12-09 07:00 | no limit hit (no quota errors from any worker; not measured on the server) | — | live: D4a re-check 2, T9a fix, T10a to T10c, B7f (smooth centrelines), D4b, D4c, Q1, S1; Q3 waits for train 10 |
| 2026-12-09 05:40 (10:40 UTC) | no limit hit (no quota errors from any worker; not measured on the server) | — | CP-20 (train 10 merged: Q3, D4a, T9a, T10c, T10b); live: T10a, T11a, T11c and Q1 ready for train 11; S1 in its gemini-4-carbon review; D4b and D4c in fix rounds; B7f in its gate run (queue ticket 26) |
| 2026-12-09 08:48 (13:48 UTC) | no limit hit (no quota errors from any worker; not measured on the server) | — | CP-21 (train 11 merged: T10a, T11a, T11c, Q1, B7f, D4c, S1); live: D4d (gemini-4-neon `ctx_fdd371afa537`; its after shots wait for Kavin's approval, asked at 13:45), the Q2 review (claude-opus-5-5 `ctx_8e482c71a6a9`), B7g (claude-opus-5-5 `ctx_00514ebc92a2`) and the T12a review (gemini-4-carbon `ctx_76c6b059df23`); V1 Phase B part 2 waits for Q2, and H1 (gemini-4-argon) and T12b start after CP-21 |
| 2026-12-09 21:00 (02:00 UTC) | no limit hit (no quota errors from any worker; not measured on the server) | — | CP-22 (train 12 merged: T12a, B7g, Q2, HF1, H1, T12b, D4d, HF2, H2, Q1 follow-up 2, Q2b, the menu landmark fix; V1 Phase A and Phase B part 1 and D4b were recorded at CP-21); release 1 (HF3, HF4b, HF6) live on `release` at `061e84c` since 2026-12-09 23:58 UTC and release 2 (HF4a, HF4d) at `4323cc33` since 2026-12-10 01:04 UTC, both in the integration branch (`51097191`, `86967420`), so `release` holds H2, HF1, HF2, HF3, HF4a, HF4b, HF4d and HF6; live at 2026-12-10 02:00 UTC: release 2's retest passed on Kavin's iPad (about 01:19); HF4c's re-check (claude-opus-5-5 `ctx_0f32df8b1782`) for release 3 (candidate `040deca8`, early RC running), with HF7 (claude-opus-5-5 `ctx_b64627920420`, building; gemini-4-neon review) and HF8 (gemini-4-neon `ctx_26a800ac5ed3`, built; claude-opus-5-5 review) if they pass in time; HF5 done, change held; train 13 (`77ad71a4`) holds V1, HF5's sweep, C2, C2b and release 2; C8's fix round 3 done (gemini-4-neon `ctx_58feb2180b00`, `d1a9ec66`), re-check 3 runs (claude-opus-5-5 `ctx_7aa5bc9c1b56`); Q2c built, its re-check (claude-opus-5-5 `ctx_03fa2604a2ed`) runs; C4 next on train 13 (gemini-4-neon, claude-opus-5-5 review) |
