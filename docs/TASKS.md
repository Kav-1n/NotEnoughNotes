# Task board (coordinator-owned)

Status: `planned` → `ready` → `running` → `review` → `done` (or `blocked` / `failed`).
Dispatch = Orca dispatch id (read output with `orca orchestration worker-read --dispatch <id>`).
Orca Run: `run_78f7d7ddb508` (all NotEnoughNotes workers join it via `--run`).
Build tasks run in their own worktree (`../<name>`, branch `Kav1n/<name>`), get an independent review by the other
model family (`docs/task-specs/reviews/<ID>-review.md` → `docs/notes/<ID>-review.md`), and merge `--no-ff` into
`Kav1n/feat-notenoughnotes-ipad-app` only after a green `npm run ci`. Build order and waves: `docs/ARCHITECTURE.md` §12.
Every feature task follows `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md`.

## Phase 1 — Research (shared worktree, no commits by workers)
| ID | Title | Deliverable | Model | Dispatch | Status |
|---|---|---|---|---|---|
| R1 | Notability + Goodnotes deep dive | `docs/research/notability-goodnotes.md` | gemini-4-neon-high | ctx_20496a92c735 | done |
| R2 | Apple Notes + other leaders, cross-app matrix | `docs/research/apple-notes-and-others.md` | gemini-4-argon-high (trial) | ctx_ef641db2158f | done |
| R3 | iPad UX, Liquid Glass, Pencil, gestures, a11y | `docs/research/ipad-ux-gestures.md` | gemini-4-neon-high | ctx_9a7e2d5f67ed | done |
| R4a | Web/WebKit Pencil platform verdict | `docs/research/web-pencil-platform.md` | gemini-4-carbon-high | ctx_a687a707cce1 | done |
| R4b | Native vs hybrid delivery from Windows | `docs/research/native-hybrid-delivery.md` | gemini-4-carbon-high | ctx_1c545e7e2402 | done |
| R5 | Google Drive sync, OAuth, CRDTs, durability | `docs/research/sync-drive.md` | claude-opus-5-5-high | ctx_ac80bd031d09 | done |
| R6 | Ink, recognition, search, PDF, text, audio tech | `docs/research/ink-and-content-tech.md` | claude-opus-5-5-high | ctx_15a4a2fa83f0 | done |

## Phase 2 — Decide
| ID | Title | Deliverable | Model | Dispatch | Status |
|---|---|---|---|---|---|
| A1 | ADRs 0001 platform, 0002 app/ink, 0003 model/storage/history, 0004 sync/auth, 0005 content libraries, 0006 input/gestures/bridge, 0007 testing/CI | `docs/adr/*.md` | coordinator | — | done (7/7 accepted; amended by A4 via A4x) |
| A2 | PRD (65 features, P0/P1/P2, acceptance criteria) | `docs/PRD.md`, `docs/notes/A2.md` | gemini-4-neon-high + coordinator edits | ctx_f0f25f91cf76 | done |
| A3 | Architecture (module map, flows, interface contracts, build order) | `docs/ARCHITECTURE.md` | coordinator | — | done |
| A4 | Independent architecture review (other model family) | `docs/notes/A4.md` | gemini-4-carbon-high | ctx_0453e5f5d791 | done (AMEND: 6 blocker, 5 major, 4 minor, 1 nit; all accepted, rulings in `docs/task-specs/A4x.md`) |
| A4x | Apply the A4 rulings to ADR-0001…0007, ARCHITECTURE, PRD | ADRs, `docs/ARCHITECTURE.md`, `docs/PRD.md`, `docs/notes/A4x.md` | claude-opus-5-5-high | ctx_c1af04f16f3f | done (F1–F16 + 3 extra items applied; coordinator accepted the 5 open questions and added 2 clarifications, see `docs/notes/A4x.md`) |

## Phase 3 — Design
| ID | Title | Model | Dispatch | Status |
|---|---|---|---|---|
| D1 | Design system: tokens (light/dark, lavender scale), type, icons, motion, brand, specimen | gemini-4-neon-xhigh | ctx_7a409fac2c2f | done |
| D2 | IA + 12 screen specs + HTML mockups + 42 verified shots | gemini-4-neon-xhigh | ctx_eeae35e9fb45 | done (proposals 1–7 accepted, 8 → H1) |
| D3 | Design review (other family) | claude-sonnet-5-5-high | ctx_e4e89ed20768 | done (FIX NEEDED, 7.5/10: 0 blocker, 12 major, 16 minor, 8 nit → D2f); re-check ctx_004fc18a7328: FIX NEEDED (small), 8.2/10, `docs/notes/D3-recheck.md` |
| D2f | Design fixes from D3 (sync vocabulary = ADR-0004 §14, missing states, a11y/ARIA, contrast, compact chrome, copy, stricter shoot gate) | gemini-4-neon-high | ctx_4888cf24ad00 → round 2 ctx_8b47f83b2499 (worktree `d2f-design-fixes`) | round 1 done (f75028f); round 2 running: re-check F1 toolbar clipping 860–1179 pt + `toolbar-rows.json`, F2 320 pt overflow, m1 copy, m2, m7, m8, n4, n5, n7 |

## Phase 4 — Build
| ID | Wave | Title | Author model | Reviewer | Dispatch | Status |
|---|---|---|---|---|---|---|
| B0 | 0 | Scaffold + `npm run ci` quality gate (tooling, tokens, fonts, CSP, PWA, Vitest, Playwright 8 projects, scripts) | gemini-4-carbon-high | claude-sonnet-5-5-high | ctx_ebe75f4be9c5 → fix loop ctx_f9ebc9e57693 (worktree `b0-scaffold`) | fix loop running (final verification at 23:40: `build:e2e`, keyboard ×20, full Playwright ×3, then `npm run ci`; 7 failure probes fail as expected) (review ctx_d23260f46dfb: FIX NEEDED, 0 blocker, 4 major, 7 minor, 1 nit; rulings `docs/task-specs/reviews/B0-fix.md`) |
| B0t | 0 | Token generator catch-up after D2f (paper-bound UI tokens, glass scrim, high-contrast focus ring, paper badge vars, accessibility root hooks, specimen alignment) | gemini-4-carbon-high | coordinator | | spec ready (`docs/task-specs/B0t.md`); launches after B0 + D2f merge; blocks U1 |
| B1a | 1 | Ink math (pure `ink/`): samples, One Euro, perfect-freehand vendored, pens, shapes, geometry, hit-testing, lasso, erase, codec v1, OKLCH, quantisation | claude-opus-5-5-high | gemini-4-carbon-high | | spec ready (`docs/task-specs/B1a.md`, review `reviews/B1a-review.md`); launches after B0 merges |
| B2 | 1 | Model, storage, history, `lib/ids`, `lib/scheduler`, seed, resilience, sync stores, `applyRemote`, `lastLocalAt`, purge fields | gemini-4-carbon-high | claude-opus-5-5-high | | spec ready (`docs/task-specs/B2.md` with coordinator rulings, review `reviews/B2-review.md`); launches after B0 merges |
| U1 | 1 | UI kit, app shell (router, layout, width classes, theme, splash, live region), strings catalog, presentational toolbar, web bridge + FakeBridge | gemini-4-neon-high | claude-sonnet-5-5-high | | spec ready (`docs/task-specs/U1.md`, review `reviews/U1-review.md`); launches after B0t merges |
| B2w | 1.5 | Storage boot and composition wiring: `app/services` (`AppServices`, `useServices()`), boot steps 1/3/4, compose steps 1/2/7, storage status feeds, *Can't save* handlers, persistence request, blob GC and purge reconcile at boot, flush on hide, `SYNC-1` launch E2E, device-only settings store (from B13) | gemini-4-carbon-high | claude-sonnet-5-5-high | | spec to draft (binding decisions in ARCH §2, §5, §12 amendments); launches after B2 + U1 merge; blocks wave 2 |
| B1b | 2 | Engine core: camera, layout/virtualisation, input router, tiles, wet ink + prediction, overlay, rbush, registries, actions, history wiring, traces, harness, editor route, basic ballpoint | claude-opus-5-5-high | gemini-4-carbon-high | | planned (after B1a + B2w) |
| B9 | 2 | Library & organization (folders, tags, favourites, Trash, Duplicate) | | | | planned (after B2w) |
| B11 | 2 | Google Drive sync, backups, conflict handling (FakeDrive first; SP1 OAuth spike needs the user's GCP client) | claude-opus-5-5-high | | | planned (after B2w) |
| B14 | 2 | PWA shell: update prompt, splash, persistence, install, CSP header file | | | | planned (after B2w) |
| B3 | 3a | Tools, selection, presets, toolbar binding | | | | planned (after B1b) |
| B4 | 3a | Pages, templates, thumbnail service | | | | planned (after B1b) |
| B5 | 3a | Typed text boxes | | | | planned (after B1b) |
| B12 | 3a | Palm shield, gestures, keymap, Test Pad, Pencil events | | | | planned (after B1b) |
| B6 | 3b | Images | | | | planned (after B1b) |
| B7 | 3b | PDF import, annotation, export | | | | planned (after B4) |
| B8 | 3b | Audio recording + synced replay | | | | planned (after B1b) |
| B10 | 3b | Search, handwriting recognition, convert-to-text, `fetch:models` | | | | planned (after B3 + B5) |
| B13 | 3b | Settings UI, onboarding, Welcome content, themes | | | | planned (after B3 + B5 + B9 + B11 + B12) |
| B15 | — | Native shell (Capacitor; only with the user's OK) | | | | planned |

## Phase 5 — QA, security & refinement (wave 4)
| ID | Title | Status |
|---|---|---|
| Q1 | Ink latency / frame-time benchmarks, HUD, `npm run bench` | planned |
| Q2 | Accessibility review (axe, VoiceOver semantics, contrast, reduced motion and transparency, keyboard) | planned |
| Q3 | Offline + sync fault-injection audit | planned |
| S1 | Security review (OAuth tokens, CSP, XSS via text/PDF/SVG, `.nen` import, dependency audit) — PRD security gate owner | planned |
| V1 | Visual refinement loops + committed baselines | planned |

## Phase 6 — Hand-off
| ID | Title | Status |
|---|---|---|
| H1 | Install/deploy guide + real-iPad test checklist incl. Stage Manager safe areas (hosting needs the user's OK) | planned |
