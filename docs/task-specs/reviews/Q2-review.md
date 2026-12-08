# Q2-review — Independent review of task Q2

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-neon (high)**; you are
**claude-sonnet-5-5 (high)**, a different model family on purpose. Today is the date in your brief. Review as the
student who uses the app with VoiceOver on, with a Magic Keyboard and Full Keyboard Access, at 200% text size in a
320 pt Slide Over, in dark mode with Reduce Motion and Reduce Transparency on, and as the engineer who will maintain
it. Q2 owns the WCAG 2.2 AA audit and fix-only remediation pass across every shipped screen, route and overlay, and
the real-iPad VoiceOver protocol that H1 carries into the device checklist.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/q2-a11y` (branch
  `Kav-1n/q2-a11y`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. WebKit only
  where Safari behaviour matters, under `nice -n 10`.

## Hard rules

- **Read-only** except one file: `docs/notes/Q2-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): Q2 review`.
- Probe scripts go in `/tmp/nen-q2r/`. **Exception for probes:** to run your own tests against the real components,
  you may create temporary test files inside the worktree (name them `__probe__*.a11y.test.tsx`, next to the
  component under test), run them with `npx vitest run <file>`, and delete them immediately. Before you commit,
  `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/Q2.md` (the contract, including "Coordinator rulings (2026-12-08)" `R1`..`R4`; the
   rulings override the text above them) and the author's note `docs/notes/Q2.md`.
3. The sections the spec names: PRD §7.3 and §10 (Accessibility row); ADR-0006 §5 and §9; ADR-0007 §6;
   ARCHITECTURE §2 and §8; `docs/design/tokens.md` §2.3–§2.5, §5, §6.3, §7 and `docs/design/tools/contrast.py`;
   `ia.md` §3, §6, §7, §8; `components.md` §2; every "Accessibility" section in `docs/design/screens/01-library.md`
   through `12-help-splash.md`; `docs/KNOWN_ISSUES.md`. Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file, tests included.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result from `docs/notes/Q2.md`,
   check that it ran on the head you review (or on a head whose non-docs tree is identical), and record it. If it is
   missing or stale, say so; the coordinator queues one. You may run `python3 docs/design/tools/contrast.py` yourself.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `R1`..`R4`, every
   marked `// region Q2` block in `src/ui/strings/en.ts`, and every listed test in `Q2.md`: done, partly done or
   missing, with file:line evidence.
3. **Defects, highest value first:** a control without an accessible name, or with a name that does not start with its
   visible text (`2.5.3`); focus hidden behind the toolbar, a banner, a sheet or the on-screen keyboard (`2.4.11`);
   a drag with no single-pointer alternative (`2.5.7`); a target under 44×44 pt; a fix with no regression test that
   fails without it (`R3`); restyling, a token hex change, or an edit under `src/storage/**`, `src/sync/**`,
   `src/ink/**` or beyond the pre-approved attribute-only ARIA in `src/engine/core/dom.ts` (`R3`); an axe sweep that
   skips a screen, theme or width the spec lists; an `axe` rule disabled or an element excluded to get green.
4. **Focus for Q2.** Prove each claim with your own probe, not only by reading the author's tests. Real access first,
   then the audit's coverage:
   - **Names, roles and states (`4.1.2`, `2.5.3`, PRD §7.3):** every control read aloud makes sense (name, role,
     state) and its name comes from the string catalog (`src/ui/strings/en.ts`), not a literal in JSX; a visible-text
     control's name starts with that text (`<bdi>` around numeric `m of n`); icon-only buttons have a verb name;
     toggles expose `aria-pressed` or `aria-checked`, disclosures `aria-expanded`, the active route
     `aria-current="page"`; each `.page` is `role="group"` labelled `Page n of N`, `.page-ink` is `role="img"` with a
     label, and `.text-layer`, image and PDF overlays and selection handles are siblings of `.page-ink`, never inside
     it (`R3`, `B5` T11). Render the real component in jsdom and read `getByRole(..., { name })`.
   - **`ContextMenu` duplicate name (`U1` P4):** the outer positioned wrapper no longer repeats the inner
     `role="menu"` label; a test fails on the old markup (prove it by reverting the line in a scratch copy).
   - **Focus order, visible focus, not obscured (`2.4.3`, `2.4.7`, `2.4.11`):** on each route `SkipLink` is first;
     `.viewport` has `tabindex="-1"` and is reached via `Skip to page`, never a `Tab` trap; one roving `tabIndex={0}`
     with Arrow, Home and End inside `ToolbarCapsule`, `SelectionActionBar`, `TextFormatBar`, `ContextMenu`,
     `RadialQuickMenu` and every `tree`, `radiogroup` and `tablist`; every interactive element shows the D1
     `:focus-visible` ring (`2.5px`, `3px` under `[data-contrast="more"]`); `expectFocusNotObscured` really tests
     `elementFromPoint` at the centre and corners against the focused element or its descendant, and a deliberately
     covered element makes it fail (write that probe). Focus returns to the opener when an overlay closes.
   - **Single-pointer alternatives (`2.5.7`):** all ten drag interactions in the spec (toolbar dock, Focus puck corner,
     selection move, scale, rotate and vertex, text box width, crop, page reorder, library `Move to folder…`, sliders,
     zoom stepper, `ONB-1` and `GEST-3` Test Pad buttons) have a tap or key path; the test performs the alternative,
     not only checks that a button exists. The `ONB-1` freehand exercise is the only path-dependent exception.
   - **Keyboard (`2.1.1`, `2.1.2`):** the Escape chain order (ADR-0006 §5, `B12` J12) is overlay, `selection.cancel`,
     `text.stopEditing`, `selection.clear`, `view.focusToggle`; bare-key shortcuts are suspended in inputs,
     `contenteditable`, IME composition and composite widgets; `⌘W`, `⌘T`, `⌘Q` and `⌘H` are never intercepted; every
     shortcut appears in `ShortcutOverlay` and as `aria-keyshortcuts`. The keyboard suite ran on Chromium **and**
     WebKit. Count `test.skip` and `test.fixme` in `e2e/*.spec.ts` yourself and compare with the author's inventory.
   - **Target size (`2.5.8`, project rule 44×44 pt):** `expectGeometryPass` runs on every audited state, not only the
     resting one; check one small control by hand (`getBoundingClientRect` in a probe or Playwright evaluate). The
     rule is 44×44 pt, stricter than WCAG's 24×24 px; a 24 px pass is a defect. Zero in the 20 pt edge band or the
     72×44 pt window-controls zone.
   - **Reflow, text size, spacing (`1.4.10`, `1.4.4`, `1.4.12`):** at `320×800` `documentElement.scrollWidth <=
     window.innerWidth` on Library, Editor, Page Navigator, Tool Options, Sync Popover and Settings; at `200%` font
     size `largeText` docks the rail to the top and sidebars become drawers; the `1.4.12` CSS
     (`line-height 1.5`, `letter-spacing 0.12em`, `word-spacing 0.16em`) leaves no overlapped or clipped control.
   - **Contrast (`1.4.3`, `1.4.6`, `1.4.11`):** `python3 docs/design/tools/contrast.py` exits `0` (`294/294`); light
     accent text `#7151B8`, dark `#BCA5F2`; `border.control` at least 3:1; adaptive ink at least 4.5:1 on dark paper.
     Check by eye in your own screenshots that disabled, placeholder and focus-ring colours are readable in both
     themes (axe cannot see every state). A token hex change must be a proposal in the note, never an edit (`R3`).
   - **Reduced motion and transparency (`SET-1`):** under `prefers-reduced-motion: reduce` there are no transitions
     or camera springs; under `prefers-reduced-transparency: reduce` and `[data-reduce-transparency="true"]` glass
     surfaces are opaque (`--glass-rt-bg`, `backdrop-filter: none`); `[data-contrast="more"]` raises borders and the
     focus ring. WebKit support for the media query on iPadOS is **unverified**.
   - **Live regions and errors (`4.1.3`, `3.3.1`, `3.3.3`, `2.2.1`):** exactly one polite `nen-live-region`;
     `role="alert"` only on `Can't save` and inline destructive or validation errors; `syncing` never spams; form
     errors (`B4` custom size, `B7` PDF password, `B9` folder cycle, `B9b` date bounds, corrupt imports) carry
     `aria-invalid` plus `aria-describedby` or `role="alert"`; actionable toasts stay at least 8 s, pause on hover and
     on `focusin`, and every toast action has a permanent UI route.
   - **Axe sweep coverage (deliverable 2):** open `e2e/q2-a11y-audit.spec.ts` and tick every item of the five lists
     (shell, library incl. `#/view/<id>` and its missing-view state, editor chrome and tools, pages/text/images/PDF/
     audio/search/sync, onboarding and all eight settings sections in the 2-pane and 1-pane layouts) against a real
     run. Each is checked in light and dark at `820×1180`, `1180×820` and `320×800`, and every overlay is *opened*
     before axe runs. Use `WCAG_AA_TAGS` unchanged (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`,
     `best-practice`); no `disableRules`, no `exclude` without a comment tied to a spec line. Run the spec once on
     one Chromium project directly, and prove it is not vacuous by injecting a missing `aria-label` in a scratch copy
     of one fixture (the sweep must go red).
   - **`R2` test layout:** tests are colocated, `src/**/<Component>.a11y.test.tsx` or new cases in an existing
     `*.test.tsx`; **no `__tests__` directory** (the spec text above `R2` still names one; `R2` wins); E2E checks use
     the shared `e2e/support/axe.ts`; the jsdom project in `vitest.config.ts` actually picks the new files up.
   - **`R3` fix-only scope:** list every non-test file in the diff and classify it as an a11y fix, a catalog key
     inside `// region Q2`, or out of scope. For each fix, revert it in a scratch copy and confirm its test fails.
     Flag any CSS change that is not a hit-area, wrapping or focus fix; flag any `docs/design/**`,
     `playwright.config.ts` snapshot, `tokens.json` or baseline edit (V1's).
   - **`R4`:** if B3e merged before Q2's final CI (`git log` on the integration branch), the Elements popover and its
     card menu are in the sweep; if it did not, the note says so.
   - **`R1` ordering:** Q2's focus-ring, target-size, reflow and label fixes are on the branch V1 will rebase onto; no
     `toHaveScreenshot` baseline appears in Q2's diff.
   - **Real-iPad VoiceOver protocol for H1 (`Owner steps`):** `docs/notes/Q2.md` holds one copy-ready table. Each row
     has a numbered step, the control or screen, the expected spoken name, role and state, a pass or fail column and a
     notes column, and it covers the rotor (Headings, Controls, Landmarks, Containers), a one-finger swipe through
     Library, Editor, Tool Options, Page Navigator and Settings, the two-finger Z-scrub dismiss, `Page n of N` groups
     and the recognised-text label on `.page-ink`, Apple Pencil writing while VoiceOver is on, a VoiceOver double-tap
     on a toolbar control while `data-pen-active` is set (`detail === 0`, `KNOWN_ISSUES.md`), Full Keyboard Access with
     `⌘/` and Escape, and Switch Control scanning of `ToolbarCapsule`, `RadialQuickMenu` and the `ONB-1` buttons. An
     H1 author must be able to link it without rewriting it (H1 Session 8). Mark the protocol itself **unverified**
     until a real iPad has run it.
   - **Accessibility and layout:** axe clean in light and dark themes at `320`, `507`, `1024` and `1366 pt`; all
     targets `>= 44×44 pt`; VoiceOver names from the string catalog; zero horizontal overflow at 320 pt; every new
     `en.ts` key in the `// region Q2` block carries a `// src:` comment; no package added to `package.json`.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/Q2-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The CI result you took, with the head it ran on.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (VoiceOver, Full Keyboard Access, Switch Control and Pencil on a
  real iPad always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.

## Coordinator rulings for this review (2026-12-08)

- R4 check (RT4b question 4): `git log --first-parent --oneline Kav1n/feat-notenoughnotes-ipad-app` lists the
  integration merges in order. B3e is in scope if its merge (`Merge Kav-1n/b3e-elements …`) is there and `git
  merge-base --is-ancestor <that merge> <Q2 CI head>` succeeds.
