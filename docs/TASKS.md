# Task board (coordinator-owned)

Status: `planned` → `ready` → `running` → `review` → `done` (or `blocked` / `failed`).
Dispatch = Orca dispatch id (read output with `orca orchestration worker-read --dispatch <id>`).
Orca Run: `run_78f7d7ddb508` (all NotEnoughNotes workers join it via `--run`).
IDs for Phase 3+ are provisional until the Phase 2 architecture is accepted.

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
| ID | Title | Deliverable | Model | Status |
|---|---|---|---|---|
| A1 | ADRs 0001–0007 (platform, app/ink, data/storage/history, sync/auth, content libs, input, testing) | `docs/adr/*.md` | coordinator | running |
| A2 | PRD (MVP + "better than competitors" features) | `docs/PRD.md` | coordinator | running |
| A3 | Architecture | `docs/ARCHITECTURE.md` | coordinator | running |
| A4 | Independent architecture review (other model family) | `docs/notes/A4.md` | gemini-4-carbon-high | planned |

## Phase 3 — Design
| ID | Title | Model | Dispatch | Status |
|---|---|---|---|---|
| D1 | Design system: tokens (light/dark, lavender scale), type, icons, motion | gemini-4-neon-xhigh | ctx_7a409fac2c2f | running |
| D2 | IA + screen specs + HTML mockups at iPad sizes (portrait/landscape/Split View, light/dark) | gemini-4-neon-high | | planned |
| D3 | Design review (other family) | claude-sonnet-5-5-high | | planned |

## Phase 4 — Build (own worktree per task; review by other family; merge `--no-ff` after green CI)
| ID | Title | Status |
|---|---|---|
| B0 | Scaffold: Vite/React/TS strict, Vitest, Playwright (WebKit+Chromium iPad), ESLint, CI script, ports | planned |
| B1 | Ink engine: input pipeline, smoothing, rendering layers, tiles, spatial index | planned |
| B2 | Document model, local storage, undo/redo | planned |
| B3 | Tools: pens, highlighters, erasers, lasso, shapes, presets, toolbar | planned |
| B4 | Pages & paper templates | planned |
| B5 | Typed text boxes | planned |
| B6 | Images | planned |
| B7 | PDF import, annotation, export | planned |
| B8 | Audio recording + synced replay | planned |
| B9 | Library & organization (folders, tags, favorites, trash) | planned |
| B10 | Search + handwriting recognition | planned |
| B11 | Google Drive sync, backups, conflict handling | planned |
| B12 | Gestures engine, customization, keyboard shortcuts | planned |
| B13 | First-run tutorial, settings, themes | planned |
| B14 | App shell: offline, persistence, install | planned |
| B15 | Native shell (if ADR-0001 chooses one) | planned |

## Phase 5 — QA & refinement
| ID | Title | Status |
|---|---|---|
| Q1 | Ink latency / frame-time benchmarks | planned |
| Q2 | Accessibility audit (axe, VoiceOver semantics, contrast, reduced motion) | planned |
| Q3 | Offline + sync fault-injection tests | planned |
| S1 | Security review (OAuth tokens, CSP, XSS via text/PDF, data at rest) | planned |
| V1 | Visual refinement loops (screenshots at iPad sizes) | planned |

## Phase 6 — Hand-off
| ID | Title | Status |
|---|---|---|
| H1 | Install/deploy guide + real-iPad test checklist | planned |
