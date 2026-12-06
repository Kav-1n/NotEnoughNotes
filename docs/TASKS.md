# Task board (coordinator-owned)

Status: `planned` → `ready` → `running` → `review` → `done` (or `blocked` / `failed`).
Dispatch = Orca dispatch id (read output with `orca orchestration worker-read --dispatch <id>`).
Orca Run: `run_78f7d7ddb508` (all NotEnoughNotes workers join it via `--run`).
Build tasks run in their own worktree (`../<name>`, branch `Kav1n/<name>`), get an independent review by the other
model family (`docs/task-specs/reviews/<ID>-review.md` → `docs/notes/<ID>-review.md`), and merge `--no-ff` into
`Kav1n/feat-notenoughnotes-ipad-app` only after a green `npm run ci`.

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

## Phase 2 — Decide (coordinator, max effort)
| ID | Title | Deliverable | Model | Dispatch | Status |
|---|---|---|---|---|---|
| A1 | ADRs: 0001 platform ✔, 0002 app/ink ✔, 0005 content libraries ✔, 0007 testing/CI ✔; 0003 model/storage/history, 0004 sync/auth, 0006 input/gestures/bridge | `docs/adr/*.md` | coordinator | — | running (4/7 accepted) |
| A2 | PRD (65 features, P0/P1/P2, acceptance criteria) | `docs/PRD.md`, `docs/notes/A2.md` | gemini-4-neon-high + coordinator edits | ctx_f0f25f91cf76 | review (coordinator edits in progress) |
| A3 | Architecture (module map, flows, interface contracts) | `docs/ARCHITECTURE.md` | coordinator | — | planned (after 0003/0004/0006) |
| A4 | Independent architecture review (other model family) | `docs/notes/A4.md` | gemini-4-carbon-high | | planned |

## Phase 3 — Design
| ID | Title | Model | Dispatch | Status |
|---|---|---|---|---|
| D1 | Design system: tokens (light/dark, lavender scale), type, icons, motion, brand, specimen | gemini-4-neon-xhigh | ctx_7a409fac2c2f | done |
| D2 | IA + screen specs + HTML mockups at iPad sizes (portrait/landscape/Split View, light/dark) | gemini-4-neon-high | | planned |
| D3 | Design review (other family) | claude-sonnet-5-5-high | | planned |

## Phase 4 — Build
| ID | Title | Author model | Reviewer | Dispatch | Status |
|---|---|---|---|---|---|
| B0 | Scaffold + `npm run ci` quality gate (tooling, tokens, fonts, CSP, PWA, Vitest, Playwright 8 projects, scripts) | gemini-4-carbon-high | claude-sonnet-5-5-high | ctx_ebe75f4be9c5 (worktree `b0-scaffold`) | running |
| B1 | Ink engine: input pipeline, smoothing, wet ink, tiles, spatial index, traces | claude-opus-5-5-high | gemini-4-carbon-high | | planned (after B0) |
| B2 | Document model, local storage, undo/redo (ADR-0003) | gemini-4-carbon-high | claude-opus-5-5-high | | planned (after B0 + ADR-0003) |
| U1 | UI shell and design-system components (from D2) | gemini-4-neon-high | claude-sonnet-5-5-high | | planned (after B0 + D2) |
| B3 | Tools: pens, highlighters, erasers, lasso, shapes, presets, toolbar | | | | planned |
| B4 | Pages & paper templates | | | | planned |
| B5 | Typed text boxes | | | | planned |
| B6 | Images | | | | planned |
| B7 | PDF import, annotation, export | | | | planned |
| B8 | Audio recording + synced replay | | | | planned |
| B9 | Library & organization (folders, tags, favourites, trash) | | | | planned |
| B10 | Search, handwriting recognition, convert-to-text, `fetch:models` | | | | planned |
| B11 | Google Drive sync, backups, conflict handling (+ SP1 OAuth spike: needs the user's GCP client) | claude-opus-5-5-high | | | planned |
| B12 | Gestures engine, customization, keyboard shortcuts | | | | planned |
| B13 | First-run tutorial, settings, themes | | | | planned |
| B14 | PWA shell: update prompt, splash, persistence, install, CSP header file | | | | planned |
| B15 | Native shell (Capacitor; only with the user's OK) | | | | planned |

## Phase 5 — QA & refinement
| ID | Title | Status |
|---|---|---|
| Q1 | Ink latency / frame-time benchmarks, HUD, `npm run bench` | planned |
| Q2 | Accessibility + security review (axe, VoiceOver semantics, contrast, reduced motion; OAuth tokens, CSP, XSS via text/PDF) | planned |
| Q3 | Offline + sync fault-injection audit | planned |
| V1 | Visual refinement loops + committed baselines | planned |

## Phase 6 — Hand-off
| ID | Title | Status |
|---|---|---|
| H1 | Install/deploy guide + real-iPad test checklist (hosting needs the user's OK) | planned |
