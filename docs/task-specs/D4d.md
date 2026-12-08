# D4d — D4 apply part D: E2E geometry, contrast re-check and hand-off

- **Agent/model:** `gemini-4-neon` (high; owner UI rule, 2026-12-08)
- **Worktree:** `d4d-geometry`, a new child branch of `Kav1n/feat-notenoughnotes-ipad-app`
- **Reviewer:** `claude-opus-5-5` (high), review file `reviews/D4d-review.md`
- **E2E port:** `5913` (`E2E_PORT=5913`, `E2E_WORKERS=2`)
- **Date:** 2026-12-08
- **Depends on:** `D4b` and `D4c` merged (and `D4a` through them)
- **Blocks:** `Q2` and `V1` (Phase A runs alongside Q2 after D4d; Phase B after Q2, V1 R1 and Q2 R1)
- **Runs alongside:** whichever of `Q1`, `Q3`, `S1` and `B3e` are still open (no shared file). Never alongside `Q2`
  or V1 Phase B (see Seams).

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.

## Goal

Prove the merged D4 apply on every layout and in every appearance mode: R10 geometry and canvas share at all widths,
the D4 colour pairs re-checked from computed styles in light, dark, high contrast and reduced transparency, and no
undeclared CSS variable left. Capture the after set, put it in front of Kavin through the coordinator and stop until
he answers, then hand Q2, V1 and H1 exactly what they need. D4d makes no screenshot baselines and changes no look
beyond one-line fixes of failures it finds.

## Read

1. `docs/notes/D4a.md`, `D4b.md`, `D4c.md` and their reviews; components.md "D4 chrome"; tokens.md §5 and §7.
2. `git show f991e42:docs/design/directions/README.md` §7 (Part D) and §8 (main risk), `docs/notes/D4.md`.
3. `e2e/support/geometry.ts` (`auditPageGeometry`, `expectGeometryPass`, `EDGE_BAND_PX`, `WIN_CTRL_W_PX`,
   `WIN_CTRL_H_PX`, `MIN_HIT_PX`, `minCanvasPct`, `isFloatingSurface`), `e2e/u1-geometry.spec.ts`,
   `e2e/u1-a11y-and-shell.spec.ts`, `playwright.config.ts` (projects only; read-only).
4. `docs/task-specs/V1.md` (Deliverable 4, rulings R1, R3, R4, R6, R8, R9), `Q2.md` (rulings R1–R4, its contrast
   gate), `H1.md` (Session 1 splash), `docs/KNOWN_ISSUES.md`.

## Allowed paths

- New `e2e/d4d-geometry.spec.ts` and `e2e/d4d-contrast.spec.ts`; `e2e/d4-shots.spec.ts` (taken over from D4a).
- `e2e/u1-geometry.spec.ts` and `e2e/u1-a11y-and-shell.spec.ts`: new cases only; never relax R10, a threshold or an
  existing assertion.
- `src/design/cssVars.test.ts`: empty `KNOWN_UNDEFINED` and retitle the test (Deliverable 2).
- `docs/design/tools/contrast.py` (new `Audit.check` rows only) and the regenerated tokens.md §7, only if
  Deliverable 4 finds a pair the audit lacks.
- Named exception: one-line CSS fixes in files D4b or D4c owned, for a failure this task finds; each one listed in
  the note with the failing check. A fix larger than one rule goes back to the coordinator as a D4b or D4c fix round.
- `docs/KNOWN_ISSUES.md`: the D4 items only, and only once Q3 has merged (Q3 owns the file while it runs); before
  that, write the proposed edit in the note. `docs/notes/D4d.md`.

**Not yours:** `docs/design/tokens.json` and the generated tokens (any hex change is a proposal for the coordinator;
Q2 R3, V1 R3); components.md and the screens (V1 Phase A edits them next); `playwright.config.ts` (Q1, V1 R6);
`e2e/support/**` (T1: write the luminance helper inside your spec); every committed `toHaveScreenshot` baseline (V1
Deliverable 4); icons and brand art; `src/ink/**`, `src/engine/**`, `src/ui/paper/**`; coordinator files.

## Deliverables

1. **Pre-flight: what the restyle breaks.** Reading `e2e/` at `d700294`: only `shell.spec.ts` ("[APP-1] passes WCAG
   2.2 AA axe checks in light, dark, and reduced-motion modes"), `pwa-shell.spec.ts` ("[APP-1] pre-JS splash matches
   theme-color…") and `u1-a11y-and-shell.spec.ts` ("[SET-1] supports theme modes…") pin palette values, and D4a
   updates them. No spec pins a radius except the 22px pre-JS splash, which stays. The geometry specs pin boxes that
   radii do not move (`b3-toolbar` edge offsets, `b3s-anatomy`, `shell`, `library-core`; `library-layout` compares
   main width before and after a menu opens). The flush sidebar is the only box change: `main` gains the 20 pt edge
   band at ≥ 1024 pt and the nav padding keeps R10 green. On the merged tree, re-run the same reading (`git grep` for
   `rgb(`, hex colours, `px` and `borderRadius` in `e2e/`, including wave-3 specs) and list every hit with its
   disposition in the note. README §7 Part D gives `library-layout`, `b3-toolbar` and `b3-tools` to Part D; here
   each part fixes what its own restyle breaks so its CI stays green, and D4d owns only the cross-cutting checks.
2. **Strict variables:** `KNOWN_UNDEFINED` becomes empty and the test title becomes "[APP-1] every var() in src CSS is
   declared or runtime-set". A remaining hit is fixed under the named exception (wave-3 or B3e modules included).
3. **Geometry** (`e2e/d4d-geometry.spec.ts`, tagged `@layout` so CI runs it on `webkit-pro13` 1366×1024,
   `webkit-1024`, `webkit-split` 507×1180 and `webkit-slim` 320×800; also `webkit-portrait` 820×1180 and
   `chromium-landscape` 1180×820):
   - the pinned flush sidebar at ≥ 1024 pt and the drawer below it pass `expectGeometryPass` in light and dark,
     closed and open, including the 1024–1180 pt range and the drawer open/close transition (README §8 main risk);
   - the capsule docked at each edge, Focus Mode with the puck in each safe corner, and the radial halo pass R10;
   - canvas share meets V1 R8 (≥ 90 % at 744–1366 pt, ≥ 85 % below 744 pt, ≥ 95 % in Focus Mode), measured with
     `minCanvasPct`; report each value against the pre-D4 value from D4a's before run;
   - 200 % root text at 744×1133, 1024×768 and 1180×820 keeps the sidebar, drawer and islands free of overflow.
4. **Contrast re-check (task D4 scope only)** (`e2e/d4d-contrast.spec.ts`, `chromium-landscape`, plus one
   `webkit-landscape` run for Safari's colour output): compute WCAG ratios from computed colours, in light, dark, high
   contrast and reduced transparency (driven the way the u1 [SET-1] case does), for text primary, secondary and
   tertiary on the sidebar panel and the app background; accent text on the selected nav row; the icon on the solid
   tile and the tile against its island (3:1); focus rings against islands and the sidebar (3:1); `--border-control`
   field boundaries (3:1); the HC sidebar divider; danger text on `--status-danger-bg`. Then axe WCAG 2.2 AA on
   Library, editor, tool options, sheet, menus and (if merged) B3e's Elements popover at 1180×820 and 820×1180, light
   and dark. `python3 docs/design/tools/contrast.py` passes every row. Q2 keeps the full audit: VoiceOver, keyboard
   and focus order, reduced motion and transparency across the app, the "(CI) `e2e/shell.spec.ts:29`" flake and the
   sign-off of the README §8 main risk.
5. **After set:** `D4_SHOTS=after` writes `.shots/D4/after/` (the 11 names of D4a's harness). The note's table
   pairs each with `~/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/before/<name>.png` and, where one exists,
   `~/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/tldraw-ink-lavender/<name>.png`. Commit no images.
6. **KNOWN_ISSUES:** "(U1, D4) Text under an open menu shows faintly through the glass material" → Resolved by task
   D4 if Deliverable 4 and the D4b and D4c menu tests pass (Q2's contrast pass is the final check); the
   SegmentedControl item → Resolved by D4c if its `@desktop` test passes. Others stay with their owners.
7. **Hand-off** (in the note, one paragraph each):
   - **V1:** D4d made no `toHaveScreenshot` baseline; V1 Deliverable 4 captures them after Q2 (V1 R1, R4, R9).
     Propose that the approved after set becomes V1's chrome reference beside `visual-direction.png`
     **(ruling 10: after Kavin approves)**. Phase A starts from D4a's docs; R8 values as measured; R6 untouched.
   - **Q2:** the new `contrast.py` total (294 before task D4) for its gate; the pairs checked here; R3 still holds
     (hex changes are proposals); the README §8 main risk to sign off.
   - **H1:** splash and theme colours are now `#F9FAFB` / `#101011`; check the Inter swap on a cold boot and
     `prefers-reduced-transparency` on iPadOS (both **(unverified)** on this server).

## Owner steps

**Stop point, after Deliverable 5 and before the pre-review CI.** Ask the coordinator (Orca `ask`) to send Kavin the
paths of the before, approved and after sets with the note's table, then end your turn and wait. Approval: go on to CI
and review. Change requests inside task D4's scope: apply them under the named exception (or ask for a D4b or D4c fix
round if larger), re-shoot and ask again. No icon changes in D4d; if one seems needed, it goes to the coordinator
with a real-size sheet for Kavin before anything merges.

## Heavy-run budget

Two full CI runs, one before review and one after the fix round:
`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5913 -r "$PWD" -c 'timeout 2700 npm run ci'`.
At most two queued geometry runs (the second only after a fix or a re-shoot):
`ci-slot.sh -p 5913 -r "$PWD" -c 'timeout 2700 npx playwright test e2e/d4d-geometry.spec.ts e2e/u1-geometry.spec.ts
--workers=2'`. While building: single-spec runs at `--workers=2` under `nice -n 10` on one project at a time
(`chromium-landscape` first; one WebKit layout project per run), and the harness on `chromium-landscape`.

## Seams with parallel and later tasks

- **Q2** starts after D4d and must not overlap it: the contrast numbers, the menus and the shots must be final first
  (Q2 R1). **V1** Phase A runs alongside Q2 and edits docs D4a wrote; Phase B (V1 Deliverable 4) shoots baselines
  after Q2 (V1 R1); D4d's after set is their visual reference, not a baseline.
- **Q1, Q3, S1, B3e:** no shared file. Q3 owns KNOWN_ISSUES until it merges; a geometry run while Q1 measures perf
  competes for the queue only. If B3e merges during D4d, its popover joins Deliverables 2 and 4.
- **H1** runs after V1 and takes the colours and checks of Deliverable 7.
- Invariant D4 (ARCHITECTURE §9) is untouched: no model, storage or sync code changes.

## Tests

- `src/design/cssVars.test.ts`: "[APP-1] every var() in src CSS is declared or runtime-set" (empty map).
- `e2e/d4d-geometry.spec.ts`: "[LIB-1] @layout flush sidebar and drawer pass R10 in light and dark, closed and open";
  "[GEST-1][TOOL-1] @layout capsule at each edge, Focus puck in each corner and radial halo pass R10 and the canvas
  share floors"; "[LIB-1][TOOL-1] @layout 200% text keeps the sidebar, drawer and islands free of overflow".
- `e2e/d4d-contrast.spec.ts`: "[SET-1] D4 colour pairs meet WCAG 2.2 AA in light, dark, high contrast and reduced
  transparency"; "[APP-1] Library, editor, tool options, sheet and menus pass axe WCAG 2.2 AA in light and dark".
- New u1 cases only if Deliverable 1 finds a gap. Every existing spec stays green, `contrast.py` passes every row.

## Out of scope

Restyling (D4b, D4c; D4d only fixes failures, one rule each); tokens and design docs (D4a, then V1 Phase A);
screenshot baselines (V1 Deliverable 4); the full accessibility audit (Q2); real-iPad checks (H1); icons (stop and
ask); the 8 pt selection-menu gap (V1).

## Acceptance checklist

- [ ] The note lists every geometry or style assertion in `e2e/` with its disposition (Deliverable 1).
- [ ] `KNOWN_UNDEFINED` is empty and `cssVars.test.ts` passes.
- [ ] R10 passes at 1366, 1180, 1024, 820, 507 and 320 pt for sidebar, drawer, capsule at each edge, puck and halo,
      in light and dark; canvas share meets V1 R8 with values recorded; 200 % text overflow-free.
- [ ] Every D4 pair meets 4.5:1 (text) or 3:1 (non-text) in light, dark, HC and RT; axe passes; `contrast.py` green.
- [ ] `.shots/D4/after/` holds the 11 shots; the coordinator relayed Kavin's answer and any requested change is in.
- [ ] No baseline committed; `git diff --name-only` inside Allowed paths; every named-exception fix listed; both
      CI runs green.

## Hand-off extras

The note gives: the Deliverable 1 table, the R10 and canvas-share values per width, the contrast pairs with ratios per
mode, the `contrast.py` total, the shot table and Kavin's answer, each named-exception fix, the KNOWN_ISSUES edits made
or proposed, and the V1, Q2 and H1 paragraphs.

## Names used

`auditPageGeometry`, `expectGeometryPass`, `EDGE_BAND_PX`, `WIN_CTRL_W_PX`, `WIN_CTRL_H_PX`, `MIN_HIT_PX`,
`minCanvasPct`, `isFloatingSurface` (`e2e/support/geometry.ts`); `expectNoAxeViolations`, `setColorScheme`,
`setReducedMotion`, `settleTransitions` (`e2e/support/**`); projects `chromium-landscape`, `webkit-landscape`,
`webkit-portrait`, `webkit-pro13`, `webkit-1024`, `webkit-split`, `webkit-slim` and the `@layout` tag
(`playwright.config.ts`); `KNOWN_UNDEFINED`, `RUNTIME_SET_VARS` (`src/design/cssVars.test.ts`); `Audit.check`
(`contrast.py`); `D4_SHOTS`, `.shots/D4/{before,after}/`; V1 Deliverable 4; invariant D4.

## Coordinator rulings

The rulings of 2026-12-08 for all four parts are in `D4a.md` § Coordinator rulings; they bind this part too.
