# Model routing (coordinator-owned)

## Hard rules (user's)
- **Never** use ChatGPT, Codex or GitHub Copilot (Orca agents `codex`, `copilot` are forbidden), in any form.
- Use the **whole Antigravity lineup** (Gemini + Claude + others). Do not rely only on Claude models.
- The separate **Claude Code account** (Orca agent `claude`, Claude Pro) only when genuinely necessary
  (e.g. Antigravity quota exhausted on all suitable models and the task is blocking).
- Existing subscriptions only. **No paid API credits.**
- Max reasoning effort only for hard architecture, design and engineering decisions.

## Antigravity lineup (`agy models`, ids verbatim; effort is the suffix)
| Model | Ids | Use for |
|---|---|---|
| Gemini 4 Neon | `gemini-4-neon-{low,medium,high,xhigh}` | Product/UX research, UI & visual front-end, design (xhigh for design-system and hard UI) |
| Gemini 4 Carbon | `gemini-4-carbon-{low,medium,high}` | Technical verification research, correctness-critical code, reviews of Claude-authored work |
| Gemini 4 Hydrogen | `gemini-4-hydrogen-{low,medium,high}` | Tests, fix loops, medium features, mechanical-but-careful edits |
| Gemini 4 Argon | `gemini-4-argon-{low,medium,high}` | Promoted 2026-12-07 after R2 and the B14 spec: spec drafting, medium research (B12 spec) |
| Gemini 3.8 Flash | `gemini-3.8-flash-{low,medium,high}` | Mechanical edits, formatting, simple lookups |
| Claude Opus 5.5 | `claude-opus-5-5-{low,medium,high,max}` | Sync/CRDT design & code, security review, hard engineering, reviews of Gemini-authored work |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-{low,medium,high,max}` | Feature implementation, UI fallback, reviews |
| Gemini Pro orchestrator | `gemini-pro-orchestrator` | Not used (coordinator is Claude Opus 5.5 Max in Antigravity) |

## Routing table
| Task type | Primary | Fallback |
|---|---|---|
| Product / UX / competitor research | gemini-4-neon-high | gemini-4-argon-high |
| Technical verification research | gemini-4-carbon-high | claude-sonnet-5-5-high |
| Sync / CRDT / storage durability (design + code) | claude-opus-5-5-high | gemini-4-carbon-high |
| UI / visual front-end, design system, mockups | gemini-4-neon-high (xhigh for hard parts) | claude-sonnet-5-5-high |
| Ink engine (perf-critical) | claude-opus-5-5-high | gemini-4-carbon-high |
| Feature implementation | claude-sonnet-5-5-high / gemini-4-neon-high (split by module) | gemini-4-hydrogen-high |
| Tests, fix loops | gemini-4-hydrogen-high | gemini-4-argon-high |
| Task-spec drafting and rulings application | claude-opus-5-5-high / gemini-4-argon-high | gemini-4-carbon-high |
| Mechanical edits | gemini-3.8-flash-high / gemini-4-hydrogen-low | — |
| Code review | **different model family from the author** (Gemini ↔ Claude) | — |
| Security review | claude-opus-5-5-high (if Gemini authored) / gemini-4-carbon-high (if Claude authored) | — |
| Architecture, ADRs, integration, final calls | coordinator (Claude Opus 5.5 Max) | — |

## Concurrency
- ≤ 4 workers started per batch; ≤ ~6 live at once (quota is shared with other projects on this machine:
  a fitness app and a Purdue study project run their own agents concurrently).
- Each build worker gets its own `new-child` worktree and a distinct port range (see build specs).
- **Full CI/E2E (user rule, 2026-12-07): at most 2 runs at once, machine-wide.** The 8-project Playwright matrix
  saturates this 12-thread, 16 GB laptop and brings back WebKit timeouts. Every `npm run ci`, `npm run e2e` and
  multi-project Playwright run goes through `scripts/ci-slot.ps1 -Port <port>` (chinook path), which queues the third
  run and sets `E2E_WORKERS=2`. The fitness app (Castiron) is moving to a cloud VM, freeing CPU for this project.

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
