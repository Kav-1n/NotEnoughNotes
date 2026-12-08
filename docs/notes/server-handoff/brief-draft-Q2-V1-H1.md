TASK: draft THREE wave-4 specs, in this order, each committed on its own: docs/task-specs/Q2.md (accessibility
review, WCAG 2.2 AA), docs/task-specs/V1.md (visual refinement loops and committed baselines) and
docs/task-specs/H1.md (install and deploy guide, and the real-iPad test checklist). Q2 and V1 start when the
features are complete (every wave-3 task merged); H1 runs last, after Q1, Q2, Q3, S1 and V1.

STATUS (overrides older wave facts anywhere): see the common brief below. Use the fixed names given here only after
checking them in the spec or code they come from; where a name differs, the spec or merged code wins and your report
says so.

=== Q2 — Accessibility review (WCAG 2.2 AA) ===

HEADER FACTS
- Build agent `gemini-4-neon` (high); reviewer `claude-sonnet-5-5` (high), review file `reviews/Q2-review.md`;
  worktree `q2-a11y`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5896.
- Depends on every wave-3 task merged (all UI). Q2 and V1 both edit UI code: decide the order or a file split and
  write it into both specs. Blocks H1 (which carries Q2's VoiceOver protocol into the real-iPad checklist).

SCOPE
- PRD section 7.3 and the section 10 "Accessibility" gate row (axe in light and dark, the named contrast pairs,
  targets, reduced motion and transparency, real-iPad VoiceOver), and every PRD row that names Q2 (for example the
  onboarding exercises with keyboard and single-pointer parity; freehand writing is the 2.1.1 exception).
- An inventory of every screen, overlay and state from the merged code and the final specs (registered screens,
  routes, sheets, popovers, menus, toasts, dialogs, editor chrome, selection bar, format bar, recording bar, sync
  popover, Settings, onboarding, Help), cross-checked with docs/design/screens/. Each gets axe in light and dark,
  portrait, landscape and 320 pt.
- Checks beyond axe: keyboard operation and order, visible focus and focus not obscured (2.4.7, 2.4.11), the
  Escape chain (B12's J12 rules), shortcut discoverability (ADR-0006 section 5), names, roles and states for
  VoiceOver (including what the ink canvas and page navigation expose; find what the ADRs and design specify),
  U1's live region and status messages (4.1.3), target size (2.5.8 and the project's 44 pt rule), a single-pointer
  alternative for every drag (2.5.7), reflow at 320 pt (1.4.10), non-text contrast (1.4.11), text spacing
  (1.4.12), text resize, reduced motion (the media query and the in-app setting), Reduce transparency (the in-app
  switch; docs/KNOWN_ISSUES.md), timing of toasts (2.2.1), error identification (3.3.1).
- Reuse e2e/support/axe.ts, the existing a11y specs (e2e/u1-a11y-and-shell.spec.ts and each task's axe tests) and
  U1's component tests; Q2 adds the full-app sweep and the fixes.
- Owner protocol (real iPad): VoiceOver rotor and gestures across the main journeys, Pencil and VoiceOver together,
  Full Keyboard Access, Switch Control if the PRD names it. Results template in a doc the spec names.
- Fix policy: markup, ARIA, focus management and catalog strings in UI folders are pre-approved with a test each;
  token or colour changes follow the design docs' rules and the coordinator's ruling; say which.

=== V1 — Visual refinement loops and committed baselines ===

HEADER FACTS
- Build agent `claude-sonnet-5-5` (high); reviewer `gemini-4-neon` (high), review file `reviews/V1-review.md`;
  worktree `v1-visual`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5899.
- Depends on every wave-3 task merged and on the order or split agreed with Q2. Blocks H1.

SCOPE
- The V1 backlog: the V1 row of docs/TASKS.md lists part of it; collect every item marked V1 in docs/task-specs
  (specs and reviews), docs/notes (rulings, builder notes, amend-w3a.md, amend-w3b.md, RT3b.md) and
  docs/KNOWN_ISSUES.md, with its source. Each item becomes a numbered deliverable, or a rejection with its reason
  marked "(coordinator: confirm)". The TASKS row says keys without design copy fold into ia.md section 8: say who
  edits docs/design (it is not a build folder) and how.
- PRD section 10 "Visual Craft" gate: screenshots in portrait, landscape and Split View, light and dark, against
  docs/design/reference/visual-direction.png; the canvas-share targets (normal and Focus Mode); no clipping across
  the stated width range; no lorem or placeholder UI. Define how canvas share and clipping are measured (DOM rects
  or image analysis) so a test asserts them.
- Baselines (ADR-0007 section 5: none during the build; V1 adds `toHaveScreenshot` baselines with WebKit, light and
  dark, landscape and portrait, each PNG under 1 MB): which screens and states, which projects, thresholds,
  masking of dynamic content (clock, caret, dates, random ids), storage path, a total size budget, the update
  command, the rule that baseline updates land only in reviewed commits, and whether they run in `npm run ci` or a
  separate gate. Linux WebKit renders differently from an iPad: say what that means for fonts and thresholds.
- The refinement loop: shoot, compare with the screen specs and mockups, fix, re-shoot, in light and dark, with
  motion polish inside the reduced-motion rules. Fixes in CSS modules, components and tokens across UI folders;
  the design docs win; where they are silent, propose.
- Fix policy and owner review: which visual changes need Kavin's eye (for example icon changes, the ballpoint and
  pencil icon pair, colour shifts) and how screenshots reach him through the coordinator.

=== H1 — Install and deploy guide, real-iPad test checklist ===

HEADER FACTS
- Build agent `gemini-4-argon` (high); reviewer `claude-sonnet-5-5` (high), review file `reviews/H1-review.md`;
  worktree `h1-deploy`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5900.
- Depends on Q1, Q2, Q3, S1 and V1 merged. Blocks the release and B15 (native shell, only with Kavin's OK).

SCOPE
- An install and deploy guide: free static hosting options only (no paid services), compared on HTTPS, custom HTTP
  headers (the CSP and the workers' CSP need headers: ARCHITECTURE section 13 and S1's header set), service-worker
  scope and caching, and hash routing; build and release steps (version, B14's update check and what users see);
  the Google OAuth web client setup (authorised JavaScript origins and redirect URIs, ADR-0004; VITE_GOOGLE_CLIENT_ID
  in .env.local, never committed) and publishing the OAuth app to Production (PRD section 11 item 5); backup and
  restore for users; rollback.
- Kavin decides the host. H1 recommends one with reasons and stops to ask through the coordinator; host config
  files (for example a headers file) are prepared but nothing is deployed without his explicit OK.
- Testing on a real iPad needs HTTPS for the service worker and an origin Google accepts: describe the options
  (the chosen host, a preview deployment, or others) and which need accounts (owner steps, never worked around).
- The real-iPad checklist: every "iPad Check (H1)" line in the PRD, every H1 item in ARCHITECTURE section 13,
  docs/KNOWN_ISSUES.md, specs, reviews and notes (install, offline boot, persist(), Pencil telemetry and palm,
  hover, Scribble near text boxes, system gestures and Quick Note corners, Stage Manager window controls against
  safe areas at narrow widths, HEIC import, WebM playback, vector PDF share, Drive sync, audio replay). Group them
  into sessions with exact steps, expected results, a device and OS matrix (iPadOS 26 and 27, Pencil models) and a
  results template; include or reference Q1's timing protocol and Q2's VoiceOver protocol without duplicating.
- How failures found on the iPad become issues: KNOWN_ISSUES entries, owner tasks, and which ones block release.

READ (in addition to the common brief)
- PRD sections 5 (all "iPad Check" lines), 7.3, 7.5, 8 (branding), 10 and 11; ADR-0001, ADR-0004 (sign-in and
  hosting-related sections), ADR-0006 (keyboard, Escape, Pencil), ADR-0007 sections 5 and 9; ARCHITECTURE sections
  2, 11 and 13.
- U1.md (shell, theme, live region, width classes), B14.md (install, update, splash), B13.md (Settings, onboarding,
  Reduce transparency), B12.md (gestures, Escape), B3.md, B3s.md, B9.md, B11w.md, B5.md and the design (README,
  components.md, tokens.md, ia.md section 8, screens/, mockups/, reference/visual-direction.png).
- e2e/support (axe.ts, shot.ts, geometry.ts, test.ts) and playwright.config.ts (projects and tags).

Write only docs/task-specs/Q2.md, V1.md and H1.md, committed separately. One report with worker_done, as the common
brief says (under 90 lines for all three).

==== COMMON BRIEF ====
