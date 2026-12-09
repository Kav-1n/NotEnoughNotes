# D4b-review — Independent review of task D4b

- **Task:** D4b, D4 apply part B: Library shell and flush sidebar (`docs/task-specs/D4b.md`)
- **Worktree and branch:** `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4b-library`, `Kav-1n/d4b-library`
- **Head:** `7d0a11f` (2026-12-09 07:52 UTC) · **Base:** `9a13438` (head of `Kav-1n/d4a-tokens` after D4a's
  post-CP-19 follow-up; D4a has since merged into `Kav-1n/train-10`)
- **Author:** `gemini-4-neon` (high) · **Reviewer:** `claude-opus-5-5` (high)
- **E2E port:** `5911` (`E2E_PORT=5911`, `E2E_WORKERS=2`) · **Date:** 2026-12-09 · **Due:** about 10:30 UTC
- **Output:** `docs/notes/D4b-review.md`, committed alone on `Kav-1n/d4b-library` as `docs(review): D4b review`

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA. The
author was gemini-4-neon; you are claude-opus-5-5, a different model family on purpose, and you reviewed D4a. Review
as the student who opens the Library in portrait while an "Update ready" banner shows and expects every header button,
the sidebar and every notebook to stay in reach; as the same student at midnight in dark mode with Increase Contrast
on; and as the engineer who will merge this into train 11.

D4b applies the owner's D4 pick (`tldraw-ink-lavender`) to the Library shell in CSS only, on D4a's tokens, plus the
bottom-docked safety banner (T9a P3) that the build brief added. No TSX, token, string, icon, model, storage or sync
change is allowed.

## Where you are

- You run in the author's worktree (above); the author is done and idle. `git merge-base HEAD Kav-1n/train-10` must
  print `9a13438` (with main, `Kav1n/feat-notenoughnotes-ipad-app`: `6091088`); if not, say so at the top.
- The change is `git diff 9a13438...HEAD` plus `git log 9a13438..HEAD`: 3 commits, 7 files, +765 / −21 when drafted:
  `e1fb89f` (five CSS modules), `d897c0b` (`e2e/d4b-library.spec.ts`, 542 lines, 7 tests), `7d0a11f` (the note only).
- First record `git log --oneline -1` and `git status --short` (clean when drafted). The git-ignored `dist/`,
  `dist-e2e/` and `test-results/` are the author's leftovers: leave them. Report uncommitted files; never touch them.
- `node_modules` is installed (a hard-linked copy): never `npm ci` or `npm install`, never a symlink. Start every shell
  with `. scripts/env.sh` from the worktree root and wrap every test command in `timeout`.
- The author's queued gate passed on `d897c0b`: ticket 14 ran all 11 pre-E2E stages (coverage 4358 passed, 1 skipped;
  tokens 320/320), ticket 20 the whole `chromium-landscape` project: 322 passed, 16 skipped, 1 failed in 16.2 min (the
  known failure of item 14). Logs: `~/.local/state/NotEnoughNotes/ci-logs/d4b-library-20261209-{065857,072627}.log`.
- **Light checks only:** `check-changed.sh`, targeted Vitest, `build:e2e`, `check:bundle`, axe and single-spec
  Playwright runs, one at a time, in the foreground, under `nice -n 10`, with `--workers=2` at most, on
  `chromium-landscape` by default. Use `webkit-landscape` or `webkit-portrait` only where Safari behaviour matters.
- **No full CI and no multi-spec runs** (none should be needed). Anything heavier (two or more spec files in one
  command, a repeat loop, coverage, full CI) goes only through the queue, with this absolute path and `timeout` inside
  `-c`, never wrapped in `heavy.sh`, never detached:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5911 -r "$PWD" -c 'timeout <s> <command>'`.
- **Port 5911.** Before every Playwright command, `ss -ltnp | grep -w 5911` must print nothing (ticket 14's E2E stage
  aborted on a leftover `vite preview`). Stop any `vite preview` you started (your own PIDs only) before you finish.

## Hard rules

- **Read-only** except one file: `docs/notes/D4b-review.md`. Do not edit source, tests, configs or docs; do not stash,
  reset, checkout or switch branches. You fix nothing: every fix goes back to the author through your issues. When the
  review is written, commit **only that file** as `docs(review): D4b review`. Never push.
- Probe specs and configs, merged-tree extracts and mutant trees go under `/tmp/nen-d4br/`; a probe config may import
  `playwright.config.ts` and change only `testDir`, `testMatch`, `outputDir` and `webServer`. **Failure proofs run in
  that /tmp copy, never in the worktree**, and never write into the worktree's `node_modules`, `dist/` or `dist-e2e/`.
- Never write into `.shots/D4/after-d4b/` or `.shots/D4b/`. Harness shots use `D4_SHOTS=review-d4b` (it writes
  `.shots/D4/review-d4b/`); probe shots go to `.shots/D4b-review/`. Delete nothing of the author's.
- No logins, no deploys, no network services that need accounts, no paid APIs. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` and `_feature-common.md`: the bar the author had to meet.
2. `docs/task-specs/D4b.md`: Allowed paths :36–62, Deliverables :63–107, Tests :134–152, Acceptance :160–170. The D4
   rulings 1–17 are in `docs/task-specs/D4a.md:270–299` (`D4.md` holds the pick, not the rulings); 9 and 12–16 matter
   most here.
3. The build brief `/tmp/coordmsg/train10/brief-build-D4b.md`: its rulings (:66 on) bind D4b and amend the spec:
   StatusHost in scope (:76), `webkit-landscape` for `webkit-1024` (:97–99), D4a review Issues 6 (first half) and 10
   (:100–107), one queued gate for two full CIs (:125–132), T9a P3 (:133–147), the toast width (:148–151).
4. The note `docs/notes/D4b.md`: selectors :34–55, decisions :57–62 (lockup :59, gutter :60, Ruling 12 :62),
   `KNOWN_UNDEFINED` :64–77, dispositions :79–84, bundle :86–94, runs :96–143, shots :145–152.
5. Background: D4a review Issues 6 and 10 (`git show Kav-1n/train-10:docs/notes/D4a-review.md`, :343 and :384); P3
   in `git show Kav-1n/t9a-anothertab:docs/notes/T9a.md` (:725); the direction's flush-sidebar overlay
   `git show f991e42:docs/design/directions/tldraw-ink-lavender/direction.css` (:164–175); `01-library.md` §2.
6. The diff: every changed file, the new spec included.

## What to check

1. **Scope and CI.** `git diff --name-only 9a13438...HEAD` lists only the five CSS modules, the new spec and the note,
   all inside Allowed paths. A missing per-branch full CI is **not a finding** (brief :125–132): record the gate's two
   tickets with their head (`d897c0b`; `7d0a11f` adds only the note) and add your light runs on HEAD. From the ticket-20
   log, confirm that the seven specs of D4b.md:151–152 (`library-layout`, `library-core`, `b9b-smart-views`, `shell`,
   `pwa-shell`, `u1-a11y-and-shell`, `u1-geometry`) passed unedited.
2. **Ruling 12.** `git diff --numstat --diff-filter=MDR 9a13438...HEAD -- e2e/` must print nothing (it printed nothing
   when drafted): no pre-existing spec changed, only additions, matching the note's "None (0)" (:62). The new spec has
   no `test.skip`, `fixme`, `.only` or `@layout` tag (`@layout` geometry is D4d's, brief :97–99).
3. **Ruling 13, the lockup.** The deviation is ruled; judge clearance, consistency and the figure only. The note (:59)
   measures the mark 52.0 pt from the top in `after-d4b/library-light-1180x820` against 17.0 pt in the approved shot:
   **+35.0 pt**. The lockup is the nav's first child (`src/app/library/Sidebar.tsx:119–121`), so it sits at the nav's
   top padding: 16 pt in the direction (its overlay kept `--space-4`), 52 pt now (44 + 8, `Library.module.css:454`,
   the drawer's value at :590–595). That is +36 pt, so expect 35–36 pt when both shots are measured the same way.
   Against D4a the mark moves **up** 16 pt (a 52 pt panel margin plus 16 pt padding became 52 pt padding). Ruling 13
   (D4a.md:291–293) and D4b.md:74–75 say "about 52 pt lower", which is the padding, not the offset. Measure pinned at
   1366×1024, 1180×820 and 1024×768 and the drawer at 820×1180, then decide:
   - **not a defect** if the lockup and the first row clear the 72×44 window-controls rect by the 8 pt gap and both
     states use the same padding. The only finding is then the figure: the ruling (and any spec that repeats it)
     should say "about 35 pt", a nit for the coordinator, not the author;
   - **a defect** if anything meets the window-controls rect, the states differ, or another rule moved the mark. Then
     the fix is a `.sidebarNav` padding change: name the value.
4. **The bottom-docked Library banner (T9a P3, `src/app/status/StatusHost.module.css`).** The base `.host` (:1–9) is
   fixed at top 84 px (toolbar 52 + `--space-8`), inline 20 px, `--z-toast` 70; the compact rule is :15–19. New:
   `:root:has([data-base-outlet] :global(#main-content)) .host` docks it at
   `max(env(safe-area-inset-bottom), var(--size-bottom-safe-min))` = 24 pt from the bottom (:21–25; specificity
   (1,3,0) beats the compact rule); pinned moves its start edge to 268 + 20 (:27–30), wide to 288 + 20 (:32–34).
   Hooks: `data-base-outlet` (`src/app/App.tsx:224`), `id="main-content"` (`src/app/library/index.tsx:1257`; other
   screens use `nen-main`), `data-sidebar='pinned'` (`index.tsx:1202`). Widths (`src/design/tokens.ts:480–485`):
   compact below 507, pinned from 1024, wide from 1366; at 150 % root text or more the pinned sidebar is the drawer.
   - (a) **Matrix.** Show a banner with `window.__nen.pwa.needRefresh()` ("Update ready"; see the [APP-1] case,
     spec :477–541). At 1180×820, 820×1180, 1366×1024, 1024×1366, 507×1180 and 320×800, light and dark, on Chromium
     and WebKit, record the banner rect and `elementFromPoint` at the centre of every header control, every pinned
     sidebar control (footer included) and, with the drawer open, every drawer control. Expected: 24 pt above the
     bottom; start edge 288 (1024–1365) or 308 (≥ 1366) when pinned; 20 pt bands otherwise; never over the header,
     the pinned sidebar or the open drawer (`--z-modal` 80 above 70).
   - (b) **Banner and toast together** (a hypothesis from CSS arithmetic). `.toast` (`Overlays.module.css:381–409`)
     sits 24 + 44 + 8 = 76 pt from the bottom, centred on the viewport (at most 440 px), same z-index, painted after
     the host; T9a measured the banner 63 pt tall, so they may overlap by about 11 pt (more at 320, where it wraps).
     Show both (say the Trash-restore toast) and record whether the toast covers the banner's text or action.
   - (c) **Focus not obscured (WCAG 2.4.11).** `.main` pads 24 + 16 = 40 px at the bottom (`Library.module.css:22`),
     and the "updated in another tab" banner has no dismiss (brief :137). With a banner at 820×1180 and 1180×820, Tab
     through the main column (grid, Trash, a smart view, search results) and scroll to the end: no focused control
     may be entirely hidden, and the last row must stay reachable by pointer.
   - (d) **Other surfaces.** Settings over the Library keeps the Library mounted, so the rule still matches: check the
     sheet (1180×820) and the stack (320×800). In the editor the banner must sit where it sat at `9a13438`.
   - (e) **Support and cost.** `:has()` needs Safari 15.4 or later: check the minimum iPadOS in `docs/adr/` and that
     the built CSS keeps the selectors (`grep -o ':root:has([^{]*' dist/assets/*.css`). Optional: CDP
     `RecalcStyleCount` during a scripted 200-point editor stroke, HEAD against a `9a13438` build.
   - The author's test reads only header controls, at 820×1180 and 1180×820, on Chromium: say which of (a)–(d) need a
     test and which can stay probes.
5. **Flush sidebar, high contrast, installHint.** `.sidebar` (`Library.module.css:420–439`) against D4b.md:65–80: top
   0, `100dvh`, margin 0, radius 0, `border: 0` then the 1px `--border-subtle` inline-end divider, no shadow; it keeps
   `--glass-bg`, both backdrop declarations, `z-index`, `overflow`, `position: sticky` and 268/288 (Ruling 14; wide at
   :441–444). The drawer (`.drawerScrim .sidebar`, :576–588) is unchanged, no global `[role='dialog']` radius rule
   exists, and `.drawerScrim .sidebarNav` (:590–595) now repeats the base padding (say whether to drop it). Ruling 15:
   the 2px `--glass-hc-border` divider comes from `@media (prefers-contrast: more)` (:773–777) and
   `:root[data-contrast='more']` (:779–781). The app never sets `data-contrast` (`src/app/theme/applyTheme.ts:7`), so
   an iPad runs only the media branch, yet [SET-1] (spec :377–430) drives only the attribute: probe it with
   `page.emulateMedia({ contrast: 'more' })` (Playwright 1.65.2; on WebKit if it accepts it) and `forcedColors:
   'active'` on Chromium; the divider must stay visible. The base divider is decorative (D4b.md:76–78): its low
   contrast is not a finding. installHint (`installHint.module.css:18`): `.card`'s computed `box-shadow` equals
   `--shadow-lg` in light, dark, HC and RT (`--glass-inner-highlight` is `none` in HC and RT, `tokens.css:626`, `:636`).
6. **SmartViews tokens (Deliverable 5).** All seven `KNOWN_UNDEFINED` names are replaced in eight declarations
   (`SmartViews.module.css:47`, `:95`, `:96`, `:139`, `:151`, `:157`, `:171`, `:205`). Both acceptance greps
   (D4b.md:166–167; commands below) must print nothing under `src/app`, `src/ui/overlays` and `src/ui/brand`; they were
   empty when drafted, and the only hits left under `src/` are `src/design/cssVars.test.ts:39–45` (D4d's). Check each
   replacement exists in `src/design/tokens.css` and is the semantic match: `--motion-micro-duration` (:228; 150 ms
   under reduced motion, :673) and `--motion-micro-ease` (:229), `--text-subhead-size` (:162), `--font-weight-medium`
   (:134), `--text-footnote-size` (:166), `--radius-full` (:197), `--border-control` (:83, dark :381; Ruling 16: 3:1 on
   the field's real background in both themes). Labels and footnotes now compute 14 and 13 px where they inherited:
   `.hint` and `.error` must keep 4.5:1, and nothing may truncate at 200 % text.
7. **Pressed menu shortcut (D4a review Issue 6, first half).** `Overlays.module.css:323–326` adds
   `.menuItem:active:not(:disabled) .menuShortcut` beside `.menuItemActive .menuShortcut` (`--text-secondary`), with
   the same guard as the pressed background (:232–234); the shortcut shows only under `(any-pointer: fine)`
   (:328–332). Compute the WCAG 2.2 ratio (4.5:1 for text) for normal, hover, pressed before and after, and active, in
   light and dark, from the token hexes, and read one pressed state in Chromium with CDP `CSS.forcePseudoState`. The
   drafter's arithmetic, to confirm or correct: normal 5.33 / 5.62, hover 4.78 / 4.79, pressed before 4.35 / 4.13,
   pressed after 6.08 / 6.21 (the note's figures), active 6.19 / 7.52. Light failed before too. No test covers it.
8. **Library gutter (D4a review Issue 10), not a finding if confirmed.** `.main` (`Library.module.css:22`) and the
   header (`LibraryRootHeader.module.css:5`, `:14`) keep `--size-edge-band` (20 px) in both states, as the brief allows
   (:105–107); the note gives the reason (:60) and proposes `01-library.md:20–21` → 20 pt (the coordinator routes it).
9. **Shots.** Compare the author's 11 PNGs in `.shots/D4/after-d4b/` (06:55 UTC; `.shots/` is git-ignored) with D4a's
   `after-d4a-cp19/` (same names; D4b's base looks like it) in `~/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/`
   and with the approved six in `~/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/tldraw-ink-lavender/` (the
   Library ones: `library-light-1180x820`, `library-light-820x1180`, `sheet-light-1180x820`). Expected: the flush panel
   and divider, the lockup 16 pt higher than in `after-d4a-cp19` and about 35 pt lower than approved, the SmartViews
   text; `editor-*` and `tool-options` unchanged. Not findings: card order (D4a review nit 9; D4d fixes the seed) and
   content added after the direction (Smart Views, the sync footer). Check `.shots/D4b/toast-{320,507}.png` against
   the "(U1, Q2) toast 50vw" disposition ("Fixed", note :82). Take your own shots for disputes and for item 4.
10. **The new E2E suite (`d897c0b`).** The seven tests (spec :183, :222, :255, :293, :377, :432, :477) match
    D4b.md:136–149 plus the brief's banner case. Prove with the failure-proof table that each fails when its rule is
    reverted, and judge whether each assertion means something. Confirm or refute: [LIB-1] pinned never reads the start
    edge or the nav padding (`expectGeometryPass` in `e2e/support/geometry.ts` checks 44 pt hits, the 20 pt bands and
    hits inside the window-controls rect, :351); [LIB-1] drawer reads only the radius; [LIB-5] reads `.footerCount`
    but not `.hint`, `.error` or the easing; a reverted `var()` is invalid at computed-value time and inherits, so the
    size checks may pass by inheritance; the transition check reads the sidebar's `a[aria-current="page"]`, which must
    be a SmartViews `.rowLink`, not a `.navLink` on the same token; `'500'` and `'0.175s'` are hard-coded.
11. **Accessibility.** 44×44 pt targets at every width of item 4 (a); focus rings at 3:1 against `--glass-bg` and
    `--bg-app`, not clipped by `.sidebar { overflow: hidden }` (:438) or the nav scroller at its first and last rows;
    reduced motion removes no state; names, roles, focus order and the drawer's focus trap unchanged. Run axe yourself
    (`expectNoAxeViolations`) where the suite does not: the docked banner, the open drawer, the smart-view dialog and
    high contrast, in light and dark.
12. **Bundle.** `npm run build && npm run check:bundle` on HEAD. The note gives the library entry 192.8 KB gz and the
    editor chunk 223.4 KB gz (precache 9.89 MB, 383 files), +0.0 KB against D4a's post-CP-19 figures; caps 200 KB
    (library delta at most 1.0 KB, `_feature-common.md` P1) and 250 KB. A CSS-only change should move JS by 0 B.
13. **Composition and merge risk.** At 08:36 UTC, `git merge-tree --write-tree --name-only` printed only a tree id
    (no conflicts) for `Kav-1n/d4b-library` with `Kav-1n/train-10` (`0d364a2`), `Kav-1n/d4c-editor` (`fbe65d6`),
    `Kav-1n/t10a-toasts` (`ccf1af2`, after its fix round 1) and main (`4e1413d`). Since `9a13438` neither train 10 nor
    D4c touches D4b's five CSS files (D4c edits `src/ui/status/Status.module.css`, not StatusHost), so the expected
    `Overlays.module.css` and `StatusHost.module.css` overlaps did not appear: re-run on the current heads and list
    what you find, with how each should be resolved. The semantic seam is T10a: it leaves the CSS alone but wraps the
    banner host and the ToastPill in an unstyled `<section aria-label="Notifications">` (`StatusHost.tsx`,
    `src/ui/overlays/NotificationsRegion.tsx`). Confirm by reading, or by running [APP-1] alone on a /tmp extract of
    the merge-tree result, that the `.host` rules and item 4 hold there. D4b goes into train 11, with T10a, after it
    merges main once train 10 lands (Ruling 9 applies then). Resolve nothing now.
14. **Known failure, not D4b's.** `e2e/gestures-keyboard.spec.ts:208` ([GEST-4][HIST-1], timeout at :220 waiting for
    "Undid stroke") failed in the D4a and D4b gates: B13's one-time shortcuts tip announcement replaces that text in
    the single polite live region. The coordinator fixed it test-only on train 10 (`39c21b5`). Note it; nothing more.

## Checks to run

Run these on the head you review, one at a time, in the foreground:

```bash
. scripts/env.sh && export E2E_PORT=5911 E2E_WORKERS=2 && mkdir -p /tmp/nen-d4br
git log --oneline -1; git status --short; git merge-base HEAD Kav-1n/train-10       # 9a13438
git log --format='%h %cI %s' 9a13438..HEAD; git diff --stat 9a13438...HEAD
A='docs/notes/D4b\.md|e2e/d4b-library\.spec\.ts|src/ui/overlays/Overlays\.module\.css'
A="$A|src/app/(library/Library|library/smartViews/SmartViews|pwa/installHint|status/StatusHost)\.module\.css"
git diff --name-only 9a13438...HEAD | grep -vxE "$A"                               # nothing
git diff --numstat --diff-filter=MDR 9a13438...HEAD -- e2e/                        # nothing (Ruling 12)
O='--(dur-fast|ease-standard|text-subheadline|weight-medium|border-default|text-footnote|radius-pill)([^a-z0-9-]|$)'
git grep -nE -e "$O" -- src/app src/ui/overlays src/ui/brand                        # nothing
git grep -n -e 'glass-inner-highlight' -- src/app src/ui/overlays src/ui/brand      # nothing
nice -n 10 timeout 1200 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 9a13438
nice -n 10 timeout 900 npx vitest run --maxWorkers=2 src/design                     # cssVars.test.ts unedited
nice -n 10 timeout 900 npm run build && npm run check:bundle
nice -n 10 timeout 900 npm run build:e2e
ss -ltnp | grep -w 5911                                    # before every Playwright command: must print nothing
P='nice -n 10 timeout 900 npx playwright test --project chromium-landscape --workers=2'
$P e2e/d4b-library.spec.ts
nice -n 10 timeout 1200 npx playwright test e2e/d4b-library.spec.ts --project webkit-landscape --workers=2
D4_SHOTS=review-d4b $P e2e/d4-shots.spec.ts                # only to re-take a disputed shot
for b in Kav-1n/train-10 Kav-1n/d4c-editor Kav-1n/t10a-toasts Kav1n/feat-notenoughnotes-ipad-app; do
  echo "== $b"; git merge-tree --write-tree --name-only "$b" Kav-1n/d4b-library
done
```

- The author ran the new spec 7/7 on `chromium-landscape` and `webkit-landscape` (1.2 min); the gate ran the seven
  unedited specs. `git merge-tree` prints the tree id, then conflicted files, then messages; it exits 1 on conflict.
- Item 4's matrix, the HC media branch, the pressed shortcut and your extra axe scans go in one or two probe specs
  under `/tmp/nen-d4br/probe/`, run through a probe config, one project per command: `chromium-landscape`, then
  `webkit-landscape` (the probes size the page themselves), and `webkit-portrait` only if a portrait question remains.

**Failure proofs.** Set up the copy once, check it, and run the unmutated targeted tests there once as the control:

```bash
. scripts/env.sh && W=$PWD && T=/tmp/nen-d4br/tree && mkdir -p "$T" && git archive HEAD | tar -x -C "$T" \
  && cp -al node_modules "$T/" && cd "$T" && nice -n 10 timeout 900 npm run build:e2e
```

Per mutant: change one rule in `$T`, run `npm run build:e2e` there, run the named test alone there (`npx playwright
test e2e/d4b-library.spec.ts --project chromium-landscape --workers=2 -g '<title part>'`), record the result and the
failing assertion, restore the file with `cp "$W/<file>" "$T/<file>"`, and check `diff -r "$W/src" "$T/src"` prints
nothing. One build may carry several mutants only when each targets a different test and none changes what another
targeted test reads. "Gap" rows lack an assertion: settle them by reading (or a cheap run) and grade each gap. Add at
least two mutants of your own. A "fail" row that stays green is at least major when that test guards the rule.

| # | Requirement | Mutation in `$T` | Expected |
|---|---|---|---|
| 1 | Square, unshadowed panel | `Library.module.css:430` → `var(--radius-xl)`; separately `:436` → `var(--shadow-md)` | fail: [LIB-1] pinned, twice |
| 2 | Flush top, full height | `:427` `margin: 0` → `margin: var(--size-edge-band)` | fail: [LIB-1] pinned |
| 3 | Flush start edge | `:427` → `margin: 0 0 0 var(--size-edge-band)` | gap? [LIB-1] pinned |
| 4 | 1px divider | delete `:435` | fail: [LIB-1] pinned |
| 5 | Lockup clears window controls | `.sidebarNav` `:454` → `padding-block-start: var(--space-4)` | gap? the lockup is no hit target |
| 6 | Nav keeps the 20 pt band | `:456` → `padding-inline: var(--space-4)` | fail: [LIB-1] pinned (`expectGeometryPass`) |
| 7 | Drawer unchanged | add `border-radius: var(--radius-xl)` to `.drawerScrim .sidebar` (:576–588) | fail: [LIB-1] drawer |
| 8 | HC divider, attribute | delete `:779–781` | fail: [SET-1] |
| 9 | HC divider, media query | delete `:773–777` | gap: [SET-1] drives only the attribute |
| 10 | Date field boundary | `SmartViews.module.css:139` → `var(--border-default)` | fail: [LIB-5] |
| 11 | Group label | `:95` → `var(--text-subheadline)`; separately `:96` → `var(--weight-medium)` | fail: [LIB-5], twice |
| 12 | Footnotes | `:171` → `var(--text-footnote)`; then `:151`, then `:157` | fail: [LIB-5] for :171; gap for :151, :157 |
| 13 | Round pill | `:205` → `var(--radius-pill)` | fail: [LIB-5] |
| 14 | Row transition | `:47` → `var(--dur-fast) var(--ease-standard)` | fail: [LIB-5] |
| 15 | Banner docks at the bottom | delete `StatusHost.module.css:21–25` | fail: [APP-1] banner, at 820×1180 |
| 16 | Banner clears the pinned sidebar | delete `:27–34` | gap: no test reads the sidebar |
| 17 | Pressed shortcut | delete the new selector `Overlays.module.css:324` | gap: no test |
| 18 | installHint shadow | `installHint.module.css:18` → `var(--shadow-lg), var(--glass-inner-highlight)` | gap: no test |
| 19 | axe can fail | a `.navLink` text colour → `var(--border-control)` (about 3.4:1) | fail: [APP-1][SET-2] axe |

## Output: `docs/notes/D4b-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The head you reviewed, the base and both merge-base checks, and the `git status --short` you found at the start.
- The gate's runs with their head, and your light runs: each command, its exit code and the tail of its output.
- Tables: a **probe table** (property -> probe -> expected -> actual -> OK or DEFECT); a **banner table** for item 4 (a)
  (size -> theme -> engine -> banner rect -> controls covered, none expected); a **contrast table** for items 5–7 and
  11 (pair -> light -> dark, with what renders each pair); a **shot table**, one row per pair (expected changes seen ->
  regressions -> OK or DEFECT); the **failure-proof table** with a result for every row and your own mutants; a
  **composition table** (branch -> head -> conflicted files -> semantic seams -> resolution); a **bundle table**
  (library entry and editor chunk, D4a -> HEAD -> delta in KB gz against the caps; precache).
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **repro** (the probe, command or shot that shows it) and a **suggested fix**.
- Your view on each deviation and disposition in the note: the lockup (item 3), the gutter (item 8), "(U1, D4)"
  resolved, "(U1, Q2) toast 50vw" fixed, "(U2, D4c)" 6ch and "(U2, overlays)" `.sheetBodyDense` unchanged.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- "Follow-ups for KNOWN_ISSUES": every finding below major as one entry in the file's format
  (`- (D4b) <what is wrong and where>. <who fixes it>.`, wrapped at 120 characters), ready to paste, with an owner.
- Mark anything you could not verify as **unverified**. Real-iPad behaviour always is: the docked banner with the
  on-screen keyboard and the home indicator, Increase Contrast, VoiceOver, `:has()` and `linear()` on old iPadOS.
- Keep every line of the review at most 120 characters (table rows excepted).

**Severity.**
- **Blocker:** a control on a covered screen that no pointer or keyboard path can reach (the T9a P3 class of bug, at
  any covered width, theme or engine); a text pair under 4.5:1, or a boundary or focus ring under 3:1, that D4b
  introduces in a lasting state; an axe violation on a covered screen; a TSX, token, string, icon, model, storage or
  sync change; an edit outside the allowed paths.
- **Major:** a guard that cannot fail for the rule it names; a pre-existing E2E assertion loosened, skipped or deleted
  (Ruling 12); a banner or toast that lastingly covers a header, sidebar or primary control at a covered width; a
  regression of the editor's banner; a decision that contradicts a ruling; a legibility regression in a shot pair.
- **Minor:** a real defect with limited reach or a workaround, such as a transient overlap of two notifications, a
  missing test on a secondary branch, or a duplicated rule that can drift.
- **Nit:** wording, comments, figures in docs, naming, line length (when drafted, the note had 31 prose lines over
  120 characters and the comment at `StatusHost.module.css:27` is 128).
- **PASS** means no blocker and no major. Minors and nits ride along: the coordinator decides whether the author fixes
  them in the fix round or they go to KNOWN_ISSUES.

## Done means

- `docs/notes/D4b-review.md` is committed alone on `Kav-1n/d4b-library` as `docs(review): D4b review`. After the
  commit, `git status --short` shows only the leftovers you recorded at the start, `git diff --stat` is empty, nothing
  new is in `.shots/D4/after-d4b/` or `.shots/D4b/`, no `vite preview` of yours runs and port 5911 is free.
- Every command in "Checks to run" (the four merge-trees included) is recorded with its exit code on the head you
  reviewed; the bundle figures come from `check:bundle`; every focus item 1–14 has a conclusion; every probe and
  failure-proof row has a result or is marked unverified; at least two mutants of your own are recorded.
- When you finish, delete the copies you made under /tmp for this work (probe, mutation or review copies, temporary
  specs, build output) and nothing else.

Time box: about two hours of review work; due about 10:30 UTC. Then send **exactly one** `worker_done` with a
3-sentence body: the verdict, issue counts by severity and the review commit hash; the checks you ran; the top issues.

## Coordinator rulings for this review (2026-12-09)

- No full CI on this branch: the gate (tickets 14 and 20) stands; the 8-project suite runs once on train 11's CI.
- WebKit: one `webkit-landscape` run of `e2e/d4b-library.spec.ts` plus your probes; `webkit-portrait` only if needed.
- Not D4b findings: the ruled lockup deviation itself, `gestures-keyboard.spec.ts:208`, card order. Resolve no merge.
