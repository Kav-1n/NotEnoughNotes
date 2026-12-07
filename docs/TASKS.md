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
| D2f | Design fixes from D3 (sync vocabulary = ADR-0004 §14, missing states, a11y/ARIA, contrast, compact chrome, copy, stricter shoot gate) | gemini-4-neon-high | ctx_4888cf24ad00 → round 2 ctx_8b47f83b2499 (worktree `d2f-design-fixes`) | **done**: round 1 f75028f, round 2 294a69a (`toolbar-rows.json` binding; gates: contrast 294/294, shoot 76 + 7 WebKit, axe 136/136, layout 2,025/2,025); merged 6bb9d27 |

## Phase 4 — Build
| ID | Wave | Title | Author model | Reviewer | Dispatch | Status |
|---|---|---|---|---|---|---|
| B0 | 0 | Scaffold + `npm run ci` quality gate (tooling, tokens, fonts, CSP, PWA, Vitest, Playwright 8 projects, scripts) | gemini-4-carbon-high | claude-sonnet-5-5-high | ctx_ebe75f4be9c5 → fix loop ctx_f9ebc9e57693 (worktree `b0-scaffold`) | **done**: 12 review fixes at 23b3d65 (7 failure probes fail closed; stress runs green), merged `f53cfa6` (review ctx_d23260f46dfb: FIX NEEDED → rulings `docs/task-specs/reviews/B0-fix.md`, all applied) |
| B0t | 0 | Token generator catch-up after D2f (paper-bound UI tokens, glass scrim, high-contrast focus ring, paper badge vars, accessibility root hooks, specimen alignment) | gemini-4-carbon-high | coordinator | ctx_a900e3daa44b (worktree `b0t-tokens`) | **done**: 559dade (0 specimen diffs, contrast 294/294), merged `f17051b`; `npm run ci` 9/9 green after merge (267 s) |
| B1a | 1 | Ink math (pure `ink/`): samples, One Euro, perfect-freehand vendored, pens, shapes, geometry, hit-testing, lasso, erase, codec v1, OKLCH, quantisation | claude-opus-5-5-high | gemini-4-carbon-high | ctx_c42edf23bf92 (worktree `b1a-ink-math`) → review ctx_86a3043ea52c (gemini-4-carbon-high) → fix loop ctx_003f4c7056d0 → re-check ctx_bd2b67fbcd9b | **re-check running** since 07:45: built `d7732c9` (CI green 9/9; coverage 98.9 % lines, 85.4 % branches); review FIX NEEDED (0 blocker, 3 major, 3 minor, 2 nit; `docs/notes/B1a-review.md` at c563088); fix rulings `reviews/B1a-fix.md` (20eaeb8) fixed at `b05e76b` (CI 9/9 in 706 s; coverage 98.4/83.7; C1 short-stroke area ≥ 0.87 × tap for every pen; goldens unchanged; `algorithmVersion` stays 1, nothing persisted yet) |
| B2 | 1 | Model, storage, history, `lib/ids`, `lib/scheduler`, seed, resilience, sync stores, `applyRemote`, `lastLocalAt`, purge fields | gemini-4-carbon-high | claude-opus-5-5-high | ctx_c63a177ab751 (worktree `b2-model-storage`) → review ctx_af7738573b62 (claude-opus-5-5-high, session 52922a0e) | **review running** since 07:57: built `a9433bf` (CI 9/9 in 486 s; coverage lib 97/89, model 92/81, storage 91/81; E2E 12/12; build amendments 1–7 in; zero renames of wave-1 names; additive ARCH §6.1–§6.3/§7.4 proposals; `Uint8Array` blob fallback for WinCairo WebKit) |
| U1 | 1 | UI kit, app shell (router, layout, width classes, theme, splash, live region), strings catalog, presentational toolbar, web bridge + FakeBridge, slot registry (`src/app/slots`) | gemini-4-neon-high | claude-sonnet-5-5-high | ctx_11b03eeec34f (worktree `u1-ui-shell`, base e4b274d) → review ctx_c99f468ac753 → fix loop ctx_afe4075f31f4 → re-check ctx_905d506d6925 → follow-ups ctx_c40baeb268c9 | **merged** `d0deb93` (re-check PASS at `f671963`: F1–F8 met, CI 9/9, 0 blocker/major, 2 minor, 4 nits); follow-ups P1–P3 running (Settings focus observer, invoker capture, roving start), P4 (duplicate region/menu name) → V1; H1 items in KNOWN_ISSUES. History: built `bef6b17` with A1–A9 (CI 9/9; initial JS 98.8 KB gz; R10 geometry and axe at rest clean); review FIX NEEDED (4 major: overlay focus on re-render, Settings remounts the base, roving tabindex with the sync slot, More menu axe; 2 minor groups; 2 nits; `docs/notes/U1-review.md` at 8e6d139); rulings F1–F8 fixed at `bd7c9a3` (CI 9/9 on 4fdba6a in 789 s, e2e 566 s; floating ContextMenu now in a named region landmark, judged in the re-check) |
| B2w | 1.5 | Storage boot and composition wiring: `app/services` (`AppServices`, `useServices()`), boot steps 1/3/4, compose steps 1/2/7, storage status feeds, *Can't save* handlers, persistence request, blob GC and purge reconcile at boot, flush on hide, `SYNC-1` launch E2E, device-only settings store (from B13) | gemini-4-carbon-high | claude-sonnet-5-5-high | spec draft ctx_3248d082c76c → rulings ctx_f0f825acc89f → build ctx_5f2da81099b1 (worktree `b2w-storage-wiring`, session f4306d72) | **building** since 07:58, early start on unmerged B2 `a9433bf` + U1 `bd7c9a3` (both in review); final CI after the reviewed versions merge (brief: merge the feature branch on the coordinator's message); port 5873; blocks wave 2 |
| B1b | 2 | Engine core: camera, layout/virtualisation, input router, tiles, wet ink + prediction, overlay, rbush, registries, actions, history wiring, traces, harness, editor route, basic ballpoint | claude-opus-5-5-high | gemini-4-carbon-high | spec draft ctx_adab6690826c → rulings ctx_4d906fe8aa0f → build ctx_9b5f3387ab28 (worktree `b1b-engine`, session 05e2128b) | **building** since 07:59, early start on unmerged B1a `b05e76b` + B2 `a9433bf` + U1 `bd7c9a3` (all in review); engine first against `EngineDeps`, `@/app/services` consumers after B2w lands; final CI after the reviewed versions merge; port 5876 |
| B9 | 2 | Library & organization (folders, tags, favourites, Trash incl. 30-day expiry, Duplicate, Recents, problem-badge seam for B11w) | gemini-4-neon-high | claude-sonnet-5-5-high | spec draft ctx_3d3339e86242 → rulings ctx_4d906fe8aa0f | **spec ready** (`docs/task-specs/B9.md`, rulings R1–R8 applied, `reviews/B9-review.md`); build after B2w |
| B11 | 2 | Drive sync core, headless (ARCH B11 split): Drive client, container format, push, pull, snapshots, blobs, purge sweep, leadership, status store, FakeDrive + multi-device simulator; no UI, no live Google | claude-opus-5-5-high | gemini-4-carbon-high | spec draft ctx_2bacb3ae2ac2 → rulings ctx_f0f825acc89f | **spec ready** (`docs/task-specs/B11.md`, rulings 1–8 applied, ADR-0003/0004 + PRD amended, `reviews/B11-review.md`); build after B2w |
| B14 | 2 | PWA shell: service worker, idle-gated updates, offline, pre-JS splash, install/standalone, CSP single source + host-neutral header template | gemini-4-hydrogen-high | claude-sonnet-5-5-high | spec draft ctx_026964cba669 → rulings ctx_763df2dcaef2 | **spec ready** (`docs/task-specs/B14.md`, rulings R1–R14, `reviews/B14-review.md`, commit 3e9d905); build after B2w |
| B3 | 3a | Tools and toolbar: pens, highlighter, erasers, colours, draw-and-hold snap, shape tool, presets, docks, radial palette, tool options, hover preview, Focus Mode | gemini-4-neon-high | claude-opus-5-5-high | spec draft ctx_3391c5079aa0 (with B3s) → rulings ctx_2390e8a3e560 (claude-opus-5-5-high) | **spec ready** (`docs/task-specs/B3.md`, rulings S1–S7 + B3-1…B3-20 and joint J-rulings applied, `reviews/B3-review.md`, `docs/notes/rulings-B3-B3s.md`); build after B1b (port 5881) |
| B3s | 3a | Selection and objects: lasso, SelectionApi, selection bar, transforms, recolour, clipboard, shape-fit handles, context menu, SEL-3 hook | claude-sonnet-5-5-high | gemini-4-carbon-high | spec draft ctx_3391c5079aa0 (with B3) → rulings ctx_2390e8a3e560 | **spec ready** (`docs/task-specs/B3s.md`, rulings S1–S7 + B3s-1…B3s-13 applied, `reviews/B3s-review.md`); build after B1b (port 5882) |
| B4 | 3a | Pages, paper, templates, Page Navigator, thumbnail service (PAGE-1…6) | gemini-4-neon-high | claude-opus-5-5-high | spec draft ctx_4379481b1cf4 (gemini-4-argon-high, reused session) → rulings ctx_1a72e98b1499 | **spec ready** (`docs/task-specs/B4.md`, rulings N1–N12 applied, `reviews/B4-review.md`, `docs/notes/rulings-B4.md`, commit 6795767); companion amendments landed (AM3a); build after B1b + B9 (port 5884) |
| B5 | 3a | Typed text boxes: TipTap 3 + Yjs, format bar, Scribble isolation, text tool (TXT-1, TXT-2) | claude-sonnet-5-5-high | gemini-4-carbon-high | spec draft ctx_f644d6776651 (claude-opus-5-5-high, reused session; first start ctx_ac470a181303 failed under load) → rulings ctx_13ba7be36632 | **spec ready** (`docs/task-specs/B5.md`, rulings T1–T19 applied, `reviews/B5-review.md`, `docs/notes/rulings-B5.md`, commit aadd688); companion amendments landed (AM3a); build after B1b + B14 (port 5885) |
| AM3a | 3a | Wave-3a companion amendments: B1b and B2w seams (installs blocks, extensions, `ItemEnv`, slots, toolbar rows, `pageAt`, background stack, `blobPins`), `_build-common.md`, ARCH, PRD, ADR-0002/0003/0005/0006, B3/B3s/B5/B12 touch-ups, KNOWN_ISSUES | claude-opus-5-5-high | coordinator | ctx_a51cdccb56ba (shared worktree, reused session) | **done** 07:25 (13 conflicts resolved by source priority, logged in `docs/notes/amend-w3a.md`; coordinator spot-check passed and named `INPUT_CONFIG`/`clampConfig` in B1b item 10; V1 leftovers: 11-settings hold range, 05-pages drawer width and rows) |
| B12 | 3a | Palm shield, gestures, keymap, ⌘/ sheet, Pencil events, scribble-to-erase, gesture settings logic, Test Pad session, HUD | claude-opus-5-5-high | gemini-4-carbon-high | spec draft ctx_748c4e81cb33 (gemini-4-argon-high) → rulings ctx_b11530bc0a17 | **spec ready** (`docs/task-specs/B12.md`, rulings J1–J18 applied, `reviews/B12-review.md`, `docs/notes/rulings-B12.md`); build after B1b + B9 (port 5883) |
| B11w | 3a | Sign-in and sync wiring + UI: `AuthProvider` + `completeAuthRedirect` (boot step 2), compose step 6, push-on-hide, sync chip, popover, Settings → Sync, problem feed into B9's badge, *Moved to Trash elsewhere* toast, CSP `connect-src` check with B14, sync E2E, SP1 live OAuth spike (needs the user's Google Cloud OAuth client) | claude-opus-5-5-high | gemini-4-carbon-high | spec draft ctx_e8586055eec0 → rulings ctx_0afcfc69ddef | **spec ready** (`docs/task-specs/B11w.md`; rulings applied, `docs/notes/rulings-B11w.md`; review `reviews/B11w-review.md`); build after B11 + B9 + B14 + B1b + U1; Deliverable 9 (SP1) needs the user's Google OAuth web client |
| B1p | 3b | Pencil pen model for codec tool 5 (B1a follow-up in pure `ink/`, grain + tilt shading) | | | | planned (after B1a; registered by B3x) |
| B3x | 3b | Tape (INK-7), zoom box (INK-8), stickers (INK-10), pencil tool registration | | | | planned (after B3 + B3s + B1p) |
| B6 | 3b | Images | | | | planned (after B1b + B3s) |
| B7 | 3b | PDF import, annotation, export; `registerPdfBackupExporter` (B11w's Settings → Sync row shows only while it is registered) and the SYNC-3 "Export PDF Backups" Playwright check | | | | planned (after B4) |
| B8 | 3b | Audio recording + synced replay | | | | planned (after B1b) |
| B10 | 3b | Search, handwriting recognition, convert-to-text, `fetch:models` | | | | planned (after B3s + B5) |
| B13 | 3b | Settings UI, onboarding, Welcome content, themes | | | | planned (after B3 + B5 + B9 + B11w + B12) |
| B9b | 3b | Smart Views (LIB, P1; saved filters need an ADR-0003 `lib` amendment first) | | | | planned (after B9) |
| B11v | 3b | Sync versions and backups (PRD SYNC-4/5/6) | | | | planned (after B11w) |
| B15 | — | Native shell (Capacitor; only with the user's OK) | | | | planned |

## Phase 5 — QA, security & refinement (wave 4)
| ID | Title | Status |
|---|---|---|
| Q1 | Ink latency / frame-time benchmarks, HUD, `npm run bench` | planned |
| Q2 | Accessibility review (axe, VoiceOver semantics, contrast, reduced motion and transparency, keyboard) | planned |
| Q3 | Offline + sync fault-injection audit (uses B11's FakeDrive + multi-device simulator) | planned |
| S1 | Security review (OAuth tokens, CSP, XSS via text/PDF/SVG, `.nen` import, dependency audit) — PRD security gate owner | planned |
| V1 | Visual refinement loops + committed baselines | planned; backlog: every item marked "V1" in `docs/task-specs/*.md` and builder notes (keys without design copy fold into `ia.md` §8), plus 11-settings §2.3 hold range 300–1500 → 400–1200 ms; 05-pages drawer 356 → 320 pt without the Rotate and "Move to another notebook" rows; More menu Record/Focus grouping under Page; components D2.1 bar offset 12 → 14 pt and D2.2 H3; install title (10-onboarding §4 vs `ia.md` §8); PRD log order; radial-slot rows and pinned radial (B11w/B3 notes) |

## Phase 6 — Hand-off
| ID | Title | Status |
|---|---|---|
| H1 | Install/deploy guide + real-iPad test checklist incl. Stage Manager safe areas (hosting needs the user's OK) | planned |
