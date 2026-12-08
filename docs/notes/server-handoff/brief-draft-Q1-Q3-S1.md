TASK: draft THREE wave-4 specs, in this order, each committed on its own: docs/task-specs/Q1.md (ink latency and
frame-time benchmarks, perf HUD, `npm run bench`), docs/task-specs/Q3.md (offline and sync fault-injection audit)
and docs/task-specs/S1.md (security review; the PRD security gate owner). They start when the features are complete
(every wave-3 task merged) and run in parallel with each other where their files are disjoint.

STATUS (overrides older wave facts anywhere): see the common brief below. Use the fixed names given here only after
checking them in the spec or code they come from; where a name differs, the spec or merged code wins and your report
says so.

=== Q1 — Ink latency and frame-time benchmarks, perf HUD, `npm run bench` ===

HEADER FACTS
- Build agent `claude-opus-5-5` (high); reviewer `gemini-4-carbon` (high), review file `reviews/Q1-review.md`;
  worktree `q1-perf`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5895.
- Depends on every wave-3 task merged, in particular B1b, B1p, B3, B4, B7, B8 and B10 (the bench targets). Blocks
  H1 (which carries Q1's owner protocol into the real-iPad checklist).

SCOPE
- Every PRD section 7.1 row whose verification names Q1 (wet ink in the same frame; per-pointer-event JS; pan and
  zoom frame rate at 3,000 strokes per page; warm notebook open; offline cold start; PDF import first page with B7;
  search latency with B10; tile cache and Jetsam; HWR speed), the section 10 "Ink & Perf" gate row, and section 11
  items 2 (audio chunk cadence: battery impact) and 4 (HWR baseline against PP-OCRv5, with B10). Take each number
  from the PRD or ADR-0002, never from this brief.
- ADR-0007 section 9: `npm run bench` is Vitest bench plus a Playwright `@perf` project; Q1 owns both and records
  results. Decide where results live (small committed files; say the format and why) and what, if anything, runs
  inside `npm run ci` (at most a fast smoke that every bench runs; no wall-clock budget assertions on this server).
- Inputs: B1b's trace format, trace replay and harness (src/harness, the e2e `pen` and `fingers` helpers) and every
  bench hook or Q1 follow-up promised in a spec, review or note (grep Q1). Deterministic fixture generators for a
  3,000-stroke page, a 100-page notebook, a 10,000-page search corpus and a 500-page PDF: generated at run time or
  under 1 MB committed, licence-clean.
- A perf HUD for the owner's iPad that needs no Web Inspector (find the PRD row that requires live verification
  without Web Inspector): frame-time histogram, per-event JS time, tile-cache bytes, prediction on or off, refresh
  rate seen. Define how it is reached (for example a device-only setting or a URL flag in production builds), that
  it costs nothing when off, and whether its labels need catalog keys.
- Measurement on a noisy shared server: CPU-time or relative measures, medians over N runs, fixed seeds, a recorded
  load average, and the line between what the server can show and what only the iPad can.
- Owner protocol (real iPad): tip-to-ink lag with 240 fps slow-motion video, the 120 Hz Home Screen versus 60 Hz
  question and prediction-horizon tuning (ARCHITECTURE section 13, R4a), Jetsam during a 500-page PDF scroll and
  during recognition, the audio battery measurement. Q1 owns timing and memory; H1 owns behaviour checks (palm,
  hover, gestures). Results template in a doc the spec names.
- Fix policy: local hot-path fixes in ink, engine or feature code are pre-approved when a bench shows before and
  after and a test pins behaviour; anything architectural is a finding with a proposal.

=== Q3 — Offline and sync fault-injection audit ===

HEADER FACTS
- Build agent `gemini-4-hydrogen` (high); reviewer `claude-opus-5-5` (high), review file `reviews/Q3-review.md`;
  worktree `q3-faults`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5897.
- Depends on every wave-3 task merged, in particular B2, B2w, B11, B11w, B11v, B8 (audio chunk recovery) and
  B1b-fix ruling 15. Blocks H1.

SCOPE
- ARCHITECTURE section 9 says every invariant has tests named after it and Q3 attacks them with fault injection.
  Give every invariant id in section 9 (and ADR-0003 section 11, ADR-0004's sync invariants) an attack, or name the
  existing test that already covers it and why that is enough.
- PRD section 7.2 and the section 10 "Zero-Data-Loss" gate (lost strokes across the stated number of runs, commit
  time, audio loss, convergence), plus the SYNC rows that name Q3 (FakeDrive v3 with fast-check: 5xx, 429,
  duplicate creates, stale lists, truncated downloads; verified sha256).
- Layers to attack: storage crash points and IndexedDB faults (fake-indexeddb; UnknownError, InvalidStateError,
  close, quota); real-browser unload mid-write (Playwright reload or close during a pending commit, including the
  WebKit pagehide case of B1b-fix ruling 15); several tabs (two contexts, leadership); offline and online flips
  (`context.setOffline`); a service-worker update during editing (B14); Drive faults through B11's FakeDrive and
  multi-device simulator; audio chunk recovery (B8); trash, purge, versions and an interrupted `.nen` import
  (B11v).
- Reuse, never rebuild: B2's crash-point harness, B11's FakeDrive v3 and simulator, B2w's SYNC-1 launch E2E. Name
  what each provides (merged code, or the final spec while B11 is unmerged) and the gaps Q3 fills.
- The many-run gate runs outside `npm run ci` as a seeded script through ci-slot.sh; CI keeps a small fixed-seed
  subset. Every failure prints a replayable seed and shrinks with fast-check.
- docs/KNOWN_ISSUES.md: decide or plan the item that says "Q3 decides if Repair clears it" (B2-fix ruling 3).
- Fix policy: a data-loss finding is a blocker. Q3 commits the failing test with its seed, then stops and reports;
  storage, model and sync fixes (owners B2 and B11, 85/80 coverage) need a coordinator ruling per finding. Say
  which smaller classes (test-only gaps, harness bugs) Q3 fixes itself.

=== S1 — Security review (PRD security gate owner) ===

HEADER FACTS
- Build agent `claude-opus-5-5` (high); reviewer `gemini-4-carbon` (high), review file `reviews/S1-review.md`;
  worktree `s1-security`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5898.
- Depends on every wave-3 task merged. Blocks H1 (which deploys the header set S1 defines).

SCOPE
- PRD section 7.4 (the exact CSP; tokens; privacy) and the section 10 "Security" gate row (unexpected requests,
  CSP, XSS, the ADR-0007 section 8 licence allowlist). ADR-0004 (token storage, sign-in, redirect handling),
  ADR-0005 (pdf.js, image and HEIC decoding settings), ADR-0001 (delivery; header versus meta CSP), B14.md and
  ARCHITECTURE section 13 rows: the pdf.js `new Function` probe under a header CSP (B7), hosting headers and the
  workers' CSP (H1, B14), and the Drive `alt=media` redirect host (a possible connect-src amendment).
- Existing tooling first: scripts/csp.ts, scripts/audit.ts, scripts/check-deps.ts, scripts/check-dist.ts,
  scripts/licence-exceptions.json and their tests. Extend them; never duplicate them. docs/KNOWN_ISSUES.md items
  that say "Re-check at S1".
- Attack surfaces, each with a test: OAuth tokens (stored only where ADR-0004 says, never logged, never left in a
  URL after the redirect, cleared on sign-out; state and PKCE checks in completeAuthRedirect); typed text (paste
  and HTML import sanitising, link hrefs such as javascript: URLs); PDF (pdf.js options, no scripting, no external
  fetches, link annotations); SVG and other images (B6 rulings); `.nen` import (B11v: entry caps, zip bombs, path
  traversal, schema validation); clipboard paste (ruling C1); route and hash parameters; BroadcastChannel and
  postMessage between tabs; the service worker (scope, cache poisoning, update); Drive metadata and contents as
  untrusted input (B11's verify-before-apply invariants); the recognition model download (B10: origin and
  integrity); user-chosen colours and names reaching CSS or the DOM.
- Tooling: a CSP check of the built output, a Playwright network audit (a full journey reaches only self and the
  allowed Google endpoints; an offline journey makes no request), an XSS corpus over every text input and import
  path (a securitypolicyviolation listener and a global canary prove nothing ran), the production npm audit gate,
  the licence scan, and a secret scan of dist (no client secret; only the public client id).
- Fix policy: S1 fixes security findings with tests where the fix is local; a blocker stops other merges until
  ruled. The header set for hosting goes to H1 as a deliverable, not a deploy.

READ (in addition to the common brief)
- ADR-0001, ADR-0002 (budgets, prediction, tiles), ADR-0003 (sections 9-11), ADR-0004, ADR-0005, ADR-0007 sections
  5, 7, 8 and 9; PRD sections 5.3, 5.8-5.11, 7 and 10; ARCHITECTURE sections 2, 4, 6.3, 6.8, 7, 9, 11 and 13.
- B1b.md (traces, harness, tiles), B2.md (crash points, invariants), B2w.md (SYNC-1 launch E2E), B11.md (FakeDrive
  v3, simulator), B11w.md, B11v.md, B14.md, B8.md, B6.md, and B7.md and B10.md from Kav-1n/draft-b7-b10; the
  merged scripts named above; docs/notes/B1a.md and B2.md for existing benches and harnesses.

Write only docs/task-specs/Q1.md, Q3.md and S1.md, committed separately. One report with worker_done, as the common
brief says (under 90 lines for all three).

==== COMMON BRIEF ====
