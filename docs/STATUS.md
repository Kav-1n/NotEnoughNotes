# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 1 — Research · **Last checkpoint:** CP-0 (2026-12-06 15:07) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app`

## Where we are
- Bootstrap done (docs skeleton, rules, research specs R1–R6).
- Research wave 1 being launched via Orca (see `docs/TASKS.md` for dispatch ids).

## Exact next steps
1. Wait for `worker_done` from R1, R3, R4a, R5 (wave 1). Start R2, R4b, R6 (wave 2) as slots free.
2. Review each `docs/research/*.md` (executive summary first), fix gaps via follow-up, commit
   `docs(research): …`, log a checkpoint.
3. Phase 2 (coordinator, max effort): ADR-0001 platform/stack, ADR-0002 frontend + ink engine, ADR-0003 data model
   + local storage, ADR-0004 Drive sync + auth, ADR-0005 recognition/search/PDF/audio; `docs/PRD.md`,
   `docs/ARCHITECTURE.md`; independent review (A4).

## Leading hypothesis (NOT decided — ADR-0001 decides after research)
TypeScript web core (React + Vite, custom Canvas ink engine, Yjs CRDT per notebook, IndexedDB/OPFS, Drive appData
or folder sync) + optional Capacitor iOS shell for Pencil double-tap/squeeze, native OAuth, edge-gesture deferral.
Reason: no Mac here — a web core can be built, run and screenshot-tested on this machine.

## Blockers / questions for the user (ask only when work reaches them)
- Google Cloud OAuth client for Drive (needs the user's login) — later, at B11.
- Approval + host for deployment (needs login + explicit OK) — later.
- Approval to create a GitHub repo for macOS CI builds of a native shell — later, at B15.
