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

## Antigravity lineup (`agy models`, ids verbatim; effort is the suffix)
| Model | Ids | Use for |
|---|---|---|
| Gemini 4 Neon | `gemini-4-neon-{low,medium,high,xhigh}` | Product/UX research, UI & visual front-end, design (xhigh for design-system and hard UI) |
| Gemini 4 Carbon | `gemini-4-carbon-{low,medium,high}` | Technical verification research, correctness-critical code, reviews of Claude-authored work |
| Gemini 4 Hydrogen | `gemini-4-hydrogen-{low,medium,high}` | Tests, fix loops, medium features, mechanical-but-careful edits |
| Gemini 4 Argon | `gemini-4-argon-{low,medium,high}` | Promoted 2026-12-07 after R2 and the B14 spec: spec drafting, medium research (B12 spec) |
| Gemini 3.8 Flash | `gemini-3.8-flash-{low,medium,high}` | Mechanical edits, formatting, simple lookups |
| Claude Opus 5.5 | `claude-opus-5-5-{low,medium,high,max}` | Sync/CRDT design & code, security review, hard engineering, reviews of Gemini-authored work, UI design with Neon (owner rule) |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-{low,medium,high,max}` | Feature implementation, reviews (not UI design work) |
| Gemini Pro orchestrator | `gemini-pro-orchestrator` | Not used (coordinator is Claude Opus 5.5 Max in Antigravity) |

## Routing table
| Task type | Primary | Fallback |
|---|---|---|
| Product / UX / competitor research | gemini-4-neon-high | gemini-4-argon-high |
| Technical verification research | gemini-4-carbon-high | claude-sonnet-5-5-high |
| Sync / CRDT / storage durability (design + code) | claude-opus-5-5-high | gemini-4-carbon-high |
| UI design: directions, themes and tokens, icons and glyphs, screen restyles, UI reviews | gemini-4-neon-high authors and claude-opus-5-5-high reviews, or the reverse (owner rule; xhigh for hard parts) | none: on a quota limit, stop and ask |
| Ink engine (perf-critical) | claude-opus-5-5-high | gemini-4-carbon-high |
| Feature implementation | claude-sonnet-5-5-high / gemini-4-neon-high (split by module) | gemini-4-hydrogen-high |
| Tests, fix loops | gemini-4-hydrogen-high | gemini-4-argon-high |
| Task-spec drafting and rulings application | claude-opus-5-5-high / gemini-4-argon-high | gemini-4-carbon-high |
| Mechanical edits | gemini-3.8-flash-high / gemini-4-hydrogen-low | — |
| Code review | **different model family from the author** (Gemini ↔ Claude) | — |
| Security review | claude-opus-5-5-high (if Gemini authored) / gemini-4-carbon-high (if Claude authored) | — |
| Architecture, ADRs, integration, final calls | coordinator (Claude Opus 5.5 Max) | — |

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
