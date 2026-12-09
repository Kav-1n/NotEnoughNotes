VERDICT: FIX NEEDED

# D4d-review — Independent review of task D4d (the D4 hand-off)

- **Reviewer:** claude-opus-5-5 (Antigravity); task `task_9ec49ba4a925`, dispatch `ctx_4d8dec8f3c1c`; 2026-12-09,
  13:53–15:40 UTC.
- **Author:** gemini-4-neon (`ctx_fdd371afa537`).
- **Under review:** `git diff 8cb83a9...b78ffbd` (9 commits, 10 files). The branch head `66edd49` adds two note-only
  commits (`6876509`, `66edd49`: the stop point and Kavin's approval of after2), so every finding holds at the head.
- **Contract:** `/tmp/coordmsg/train12/brief-build-D4d.final.md` plus the approved `waitForSharpInkTiles` poll
  (`22a4608`); dispatch `/tmp/coordmsg/train12/handoff-review-D4d.md`.
- **Where I ran:** an archive of `b78ffbd` in `/tmp/d4d-rev` (clean build, probes, the queued run) and a second copy
  in `/tmp/d4d-rev2` (mutant builds), port 5946; both are deleted after this review. Nothing was built, run or edited
  in the builder's worktree; this file is my only write there.
- **Evidence:** logs in `<ev>/logs/`, screenshots in `<ev>/shots/`, the probe spec `<ev>/zz-rev-band.spec.ts`; the
  unit-mutant and scan scripts one level up (`unit-mutants.py`, `desync.mjs`, `scan-compare.mjs`), where
  `<ev>` = `/home/kav1nraavii/.gemini/antigravity-cli/brain/cdc2b066-86d9-48bf-b279-d0b749c6b014/scratch/d4d-review/`.

## Counts

| Severity | Count | Findings |
|---|---|---|
| Blocker | 0 | — |
| Major | 2 | 1, 2 |
| Minor | 3 | 3, 4, 5 |
| Nit | 6 | 6–11 |

## In brief

The measured band is right. On both engines it clears the tallest banner by 16.0–16.92 px in all 112 width,
text-size and route rows (worst error 0.92 px), the 30–33 pt surplus at 100 % text is gone, the first painted frame
already has the measured value, and the lifecycle is clean: a dismiss or an unmount removes the property and no late
frame writes it back. Two things stop a PASS. The new band case's Tab walk reads the banner overlap before WebKit
finishes its focus scroll, and it failed once in three repeats in the queued run (`retries: 0`). And the brief's
Settings checks were not written, which hides a real WCAG 2.4.11 failure: in compact Settings (320 pt) the last 3 to 4
controls stay wholly under the banner even at maximum scroll, because the Settings scroller reads no band (older than
D4d, but item 8 is where it was due to be caught). The three minors are test blind spots that surviving mutants prove.
R1-1, the emptied variable map, the axe coverage, the after set and the scope are fine.

## 1. Runs

- **`npm run ci`: not run.** The dispatch: "No full typecheck, lint or CI: train 12's full CI is the gate." The
  builder's runs are in its note §14 (at `c413333`; after it only `22a4608`'s d4-shots wait and the note changed).
- **The one allowed queued run:** ticket 47, slot 1, 14:06:39–14:14:03 UTC, from `/tmp/d4d-rev`, port 5946.

  ```text
  /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5946 -r /tmp/d4d-rev -c 'timeout 2700
    npx playwright test e2e/d4d-geometry.spec.ts e2e/d4d-contrast.spec.ts --project=webkit-landscape
    --project=webkit-portrait --project=chromium-landscape --repeat-each=3 --workers=2 --reporter=line
    --output=/tmp/d4d-rev-results'
  ```

  Tail (the title line is wrapped here):

  ```text
    1 failed
      [webkit-landscape] › e2e/d4d-geometry.spec.ts:564:1 › [APP-1] the docked banner band follows the measured
      banner height at 100, 150 and 200% text
    80 passed (7.4m)
  ```

  | Project | Passed | Failed |
  |---|---|---|
  | webkit-landscape | 26/27 | 1: the band case `:564`, 2nd of 3 repeats (`[17/81]`; finding 1) |
  | webkit-portrait | 27/27 | 0 |
  | chromium-landscape | 27/27 | 0 |
  | **Total** | **80/81** | **1** (7.4 min) |

  Nine tests × 3 repeats per project, `retries: 0` (`playwright.config.ts:84`). Log:
  `~/.local/state/NotEnoughNotes/ci-logs/d4d-rev-20261209-140639.log` (copy: `<ev>/logs/queued-ticket47.log`).
- **Focused runs** (my copies only; one spec file and one project per command; `nice -n 10`, `timeout`,
  `E2E_PORT=5946`): the probes in §6 and the E2E mutants in §7, on `chromium-landscape` and, where Safari behaviour
  matters, `webkit-landscape`.
- **Vitest** (`--maxWorkers=2`, clean copy): `src/design/cssVars.test.ts`, `src/app/status/status.test.tsx` and
  `src/ui/toolbar/toolbar.test.tsx`: 3 files, 29/29 passed. Unit mutants are in §7.

## 2. Findings

### 1. Major: the band case's Tab walk races WebKit's late focus scroll (failed 1 of 3 repeats)

- **Where:** `e2e/d4d-geometry.spec.ts:636–668`, the walk inside the band case (`:564`).
- **What is wrong:**
  - After each `Tab` (`:666`) the next pass reads the focused control's rect and the host's rect at once and asserts
    no overlap (`:665`). WebKit scrolls the newly focused control into view (to honour the root's
    `scroll-padding-block-end`) a frame or more after focus moves, so under load the read can land before the scroll.
  - The walk also ends quietly at its cap of 120 steps (`:637`) and passes once one step ran (`:669`). Its only
    normal exit is leaving main (`if (!check.inMain) break`, `:661`), and nothing asserts that the last row was
    reached.
- **Evidence:**
  - Queued run, webkit-landscape, repeat 2 of 3 (`<ev>/logs/queued-ticket47.log`):

    ```text
    Error: focused "Options for Band Grid 06" clear of banner on ./#/ 320 @ 150% (step 33)
    Expected: false
    Received: true
    > 665 |           ).toBe(false);
    ```

  - The failure's trace (read in `/tmp/d4d-rev-results` before deletion): `scrollTop` 7761 at the read and 7796
    (+35 px) a frame later, with `--nen-status-height: 265px`; the control was clear once the scroll settled.
  - Probe B reads every step both at once and after two frames, over 30 combinations (320×800, 600×900, 820×1180,
    1180×820 and 1366×1024 × 100/150/200 % × `#/` and `#/trash`): `TOTAL late=0 immFail=0 settledFail=0`, every row
    `end=left-main reachedLast=true`, on Chromium (`<ev>/logs/d4d-rev-probe-B-chromium.log`) and on webkit-landscape
    (14:19 UTC, `1 passed (1.2m)`; that output went through `tail` and was not kept). So the product is fine; the
    race needs load (two workers in the queue), which is what train 12's CI gives it.
- **Fix:** read the overlap with `expect.poll` or after two `requestAnimationFrame`s (D4b's walk polls for this race:
  `e2e/d4b-library.spec.ts:826–852`, timeout 800); fail when the cap is hit; assert that the walk passed the last row
  before it left main. Optionally measure the banner (`host.firstElementChild`) instead of the host: the host spans
  the edge bands, so today's check is stricter than needed, not wrong.

### 2. Major: the brief's Settings checks are missing, and they hide a 2.4.11 failure in compact Settings

- **Where:** the test gap is `e2e/d4d-geometry.spec.ts:693–714`; the product gap is `src/app/App.module.css:38–44`
  (`.settingsOverlayStack`) and `src/app/settings/Settings.module.css:157–165` (`.stackShell`).
- **What the brief asks** (lines 128–134): the band case checks "the Library grid, Trash and Settings" at 320×800,
  820×1180 and 1180×820: the band, the root's scroll padding, "a Tab walk and the last row stay clear of the banner",
  and the band following a text-size and a banner-kind change.
- **What was built:** for Settings, only that `.detailBody`'s bottom padding equals the band + 20 px at 820 and 1180 ×
  100/150 % (`:693–714`). No 320, no 200 %, no walk, no last row, no kind change. D4b's Settings test
  (`e2e/d4b-library.spec.ts:712`, `:860–909`) covers 820 × 100/150 % and 1180 × 100 % with two fixed targets.
- **What is wrong in the product:** at compact width Settings is `.settingsOverlayStack` (fixed, `inset: 0`,
  `z-index: var(--z-sheet)`, its own `overflow-y: auto`) around `.stackShell`, which pads only
  `--size-bottom-safe-min`. Neither reads `--nen-status-band`, and the root's `scroll-padding-block-end` does not
  reach this inner scroller. The Library stays mounted underneath (`90dacbb`), so the banner stays docked at the
  bottom (`src/app/status/StatusHost.module.css:22–25`) and above the sheet (`--z-toast` over `--z-sheet`). The
  Can't-save banner has no dismiss.
- **Evidence:**
  - Probe G2, 320×800 @ 100 % with the Can't-save banner (`<ev>/logs/d4d-rev-probe-G2-chromium.log`; screenshot
    `<ev>/shots/g2-lib-settings-320.png`):

    ```text
    "scroller":"DIV._settingsOverlayStack_29cpw_38","scrollerPad":"0px","scrollerScrollPad":"auto",
    "bandVar":"calc(max(0px, 24px) + 167px + 16px)","rootScrollPad":"207px" … "last":"Check for updates" …
    "lastClear":false,"lastHitBanner":true
    ```

  - Probe G3 scrolls the stack to its end, then walks it with settled reads
    (`<ev>/logs/d4d-rev-probe-G3-chromium-landscape.log`; WebKit agrees within 1 px, `…-webkit-landscape.log`):

    ```text
    320x800 @100%: stackTop=405 max=405 banner=[20,609.6,300,776.0] Remind later [162,671.0,283,715.0] full=true
      | Don't show again [127,723.0,283,767.0] full=true | Check for updates [33,650.4,210,694.4] full=true
      || walk steps=9 wholly-covered=3 [Remind later; Don't show again; Check for updates]
    ```

    At 150 % four controls are wholly covered (Import, Remind later, Don't show again, Check for updates); at 200 %
    four as well (Turn on sync, Import, Export, Remind later). Keyboard users focus controls they cannot see, and
    touch users cannot reach them while the banner shows.
  - Regular-width Settings is fine: at 820 and 1180 × 100/150/200 % the `.detailBody` padding is 134/216/334 px, the
    scroll padding 114/196/314 px, and the settled overlap 0.
  - "Remind later" and "Don't show again" belong to B14's install coach mark (KNOWN_ISSUES line 647). I did not walk
    the update banner's variant.
  - The gap is older than D4d: D4b (`df819c3`) gave the band only to `.detailBody`. My D4b re-check missed it too
    (`docs/notes/D4b-review.md:166–176` and `:310` call "`#/settings` and the 320 stack" clear); its probe P4 looked
    only at scroll top. D4d's brief asked for the check that finds it.
- **Fix** (two CSS files outside the brief's allowed paths, so it needs the coordinator's OK under brief line 125):

  ```css
  /* src/app/App.module.css */
  .settingsOverlayStack { scroll-padding-block-end: var(--nen-status-band, 0px); }
  /* src/app/settings/Settings.module.css */
  .stackShell { padding-block-end: max(var(--size-bottom-safe-min), var(--nen-status-band, 0px)); }
  ```

  The band already includes the 24 px safe minimum, and it is undefined while no banner shows (probe D), so nothing
  changes then. Extend the band case to compact Settings at 320 × 100/150/200 % (last control, settled walk, a kind
  change) so the fix has a guard.

### 3. Minor: the 200 % and pinned cases cannot see overflow inside the sidebar nav

- **Where:** `e2e/d4d-geometry.spec.ts:477` (200 %) and `:410` (pinned). The cause is `e2e/support/geometry.ts:171–201`
  (`isClippedByScrollAncestor`, applied at `:339–345`) together with `src/app/library/Library.module.css:446–457`
  (`.sidebarNav`, `overflow-y: auto`, so `overflow-x` computes to `auto` as well).
- **What is wrong:** a control pushed past the nav's edge is clipped by a scroll ancestor, so the R10 gate exempts
  it, and the dialog's `scrollWidth` check (`:505–509`) cannot see overflow inside the nav. The 200 % case's pinned
  branch (`:513–523`) never runs: every 200 % size shows the drawer (probe H).
- **Evidence:**
  - Mutant E2, `.search { min-inline-size: 420px }` (bundle `_search_i522p_30{flex:none;min-inline-size:420px}`):
    the 200 % and band cases `2 passed (19.1s)`, the pinned case `1 passed (2.9s)` (`<ev>/logs/d4d-rev-mutE2.log`,
    `d4d-rev-mutE2-pinned.log`).
  - Probe H on that mutant (`d4d-rev-mutE2-probe.log`):
    `744x1133 @200% drawer=true: nav sw=460 cw=295 … parent sw=295 cw=295 … dialog sw=295 cw=295 search w=420`.
  - On the clean build, 320×800 @ 200 % (not in the case's matrix) already overflows: `nav sw=292 cw=279` (13 px).
    100/150/175 % at 320 pt and 200 % at 375 and 414 pt are clean; I did not find the cause.
- **Fix:** assert `nav.scrollWidth <= nav.clientWidth + 1` in both cases; add 320×800 to the 200 % matrix once the
  13 px overflow is fixed (new KNOWN_ISSUES entry (c)).

### 4. Minor: [SET-1] never checks that a mode took effect, and has no explicit-Dark row under a dark scheme

- **Where:** `e2e/d4d-contrast.spec.ts:114–120` (`g.__nen?.theme?.getState().setTheme(m)`, result unchecked) and
  `:124–140` (the drivers). Explicit Dark runs only under a light scheme (`:193–198`, `:197`; comment `:211–216`).
  Ruling 1 is read only in the light base (`:295–297`) and high contrast only through ruling 15's divider
  (`:299–306`).
- **What is wrong:** if a mode silently fails to apply, its rows measure another palette and still pass, because both
  palettes meet AA. The dispatch asked for a `matchMedia` check behind `emulateMedia({ contrast: 'more' })`; there is
  none. And the combination where the `tokens.css` specificity loss also hits explicit Dark (a dark system scheme plus
  `prefers-contrast: more`) never runs.
- **Evidence:**
  - Mutant E3 maps Dark to Light at `src/app/theme/applyTheme.ts:19` (`theme === 'dark' ? 'light' : theme`; bundle
    ``e===`dark`?`light`:e``): `1 passed (6.4s)` (`<ev>/logs/d4d-rev-mutE3.log`). Its probe
    (`d4d-rev-mutE3-probe.log`): `explicit-dark/base: {"dataTheme":"light",…"bgApp":"rgb(249, 250, 251)"`.
  - Clean build (`<ev>/logs/d4d-rev-probe-GHI-chromium.log`, PROBE-IJ rows): `explicit-dark+dark-scheme/hc-media`
    keeps glass `rgb(32, 32, 37)`, text-secondary `rgb(184, 187, 196)` and border-control `rgb(116, 120, 133)`, where
    `explicit-dark/hc-media` under a light scheme gets `rgb(16, 16, 17)`, `rgb(244, 244, 246)` and
    `rgb(244, 244, 246)`. Both still meet AA (5.62:1 text, 3.23:1 UI).
- **Fix:** assert each mode per row: `data-theme` absent for System and equal to the theme otherwise; `--bg-app`
  `rgb(16, 16, 17)` in dark and `rgb(249, 250, 251)` in light; `matchMedia('(prefers-contrast: more)').matches` true
  only for hc-media; an opaque `--bg-scrim` under rt-attr (`rgb(225, 230, 234)` light, `rgb(16, 16, 17)` dark). Add an
  explicit-Dark + dark-scheme row that asserts AA and names the KNOWN_ISSUES entry in a comment (no pinned value, skip
  or `test.fail`, as for the system-dark row).

### 5. Minor: the TS/TSX `var()` scan loses sync after a regex literal

- **Where:** `src/design/cssVars.test.ts:42–78` (`extractStringLiterals`).
- **What is wrong:** the hand-written tokenizer knows quotes, template literals and comments but not regex literals.
  `src/app/services/exportNotebook.ts:72` has `.replace(/[/\\:*?"<>|]+/g, ' ')`: the `"` inside the regex opens a
  phantom string, string boundaries flip for the rest of the file, and real literals below it are read as code.
- **Evidence** (scripts in the scratch folder above `<ev>`):
  - `desync.mjs`: 2 files lose sync, `src/app/services/exportNotebook.ts` (5,291 chars of code read as one literal)
    and `src/test/services.ts` (5,505). `scan-compare.mjs`: today the test's scanner and a TypeScript-AST scanner
    both find 19 names (`"scannerTotal": 19, "tsTotal": 19`, no differences), so nothing is hidden yet.
  - Mutants with `"var(--nen-zz-undefined)"` (`unit-mutants.py`): M5b, added after `formatNenFileName` (below the
    regex), survived, `2 passed`. M5c, added before `formatUtcDate` (`:61`, above the regex), was caught:
    `src/app/services/exportNotebook.ts: --nen-zz-undefined`. M5a, in a new `src/zz-probe.ts` (the note's §10 proof
    in a fresh file), was caught: `+ "src/zz-probe.ts: --nen-zz-undefined"`.
- **Fix:** collect literals from the TypeScript AST (`ts.createSourceFile`: `StringLiteral`,
  `NoSubstitutionTemplateLiteral`, template head, middle and tail). Dynamic names stay out of reach either way, such
  as the template `var(${tokenPrefix}${sw.id})` at `src/app/editor/selection/barModel.ts:57` (all 18 expansions are
  declared today). Low likelihood, so minor.

### Nits

6. **Nit: the drawer "transition" samples sample a still drawer.** `e2e/d4d-geometry.spec.ts:448–453` and `:462–468`
   check the drawer at once and 60 ms after open and close, but the drawer has no motion:
   `src/app/library/Library.module.css:568–588` (`.drawerScrim`, `.drawerScrim .sidebar`) declares no transition or
   animation, although `docs/design/README.md:26` ("Spring micro-interactions animate toolbars, popovers, and
   drawers") and `docs/design/components.md:189` ("Slides over canvas as a floating drawer") describe one. Probe J2
   with no-preference motion (`<ev>/logs/d4d-rev-probe-J2.log`): `open t0/t16/t76: dlg [0.0,0.0,296.0,1180.0] dlgT
   "all 0s / none 0s / opacity 1 / transform none" anims 0`; on close the dialog is gone in the first frame. The R10
   checks hold for the end states; the note's "sampled mid-open, mid-close, and at rest" (line 85) overstates them.
   If a slide is added, sample it while it moves (README §8).
7. **Nit: a hard-coded 16 px.** `expectedBand = g.innerHeight - hostRect.top + 16` (`:274`); read `--space-4`, so a
   token change cannot break the case.
8. **Nit: the cleanup test cannot catch a missing `cancelAnimationFrame`.** Mutant M2 (`StatusHost.tsx:132–134`
   removed) survives 13/13, because the rAF stub at `status.test.tsx:572–575` (`cb(0); return 1;`) runs the callback
   at once. Queue the callbacks and flush them by hand, then unmount with one pending and assert the property stays
   removed.
9. **Nit: no E2E checks the band after a dismiss.** Probe D: `dismissed: host=false pad=40 rootScrollPad=auto
   prop=(none) bandVar=(none)`; correct today, unguarded.
10. **Nit: contrast helper limits.** `contrastRatio` (`d4d-contrast.spec.ts:30–57`) reads a translucent colour as
    opaque (no compositing over the backdrop), and `resolveColorVars` (`:142–158`) resolves on a span under `body`,
    so module-scoped overrides are missed. Harmless with today's opaque tokens; worth a comment in the helper.
11. **Nit: note accuracy.** "22 `var(--…)` references" (line 49) is 19 scanned names plus 3 in comments
    (`"rawTotal": 22`); §14's head `c413333` predates `b78ffbd` (only the d4-shots wait and the note changed after
    it); line 85's drawer wording (nit 6); §12 misses KNOWN_ISSUES line 133, which the base already fixes
    (`src/app/editor/tools/ui/ToolsUi.module.css:146` `border: 1px solid var(--border-control);`, D4c `a523b57`,
    asserted at `d4d-contrast.spec.ts:377–378`).

## 3. Missing deliverables

- **Item 8, Settings** (brief lines 128–134): the 320 width, 200 % text, the Tab walk, the last row and the kind
  change are missing for Settings (finding 2). The grid and Trash matrix is there but flaky on WebKit (finding 1).
- **README §8 main-risk case, "the drawer sampled while it moves":** cannot be met as written, because the drawer does
  not move (nit 6). The flush pinned sidebar at 1024, 1112 and 1180 pt is covered (`:410`), within finding 3's limit.
- **"Each mode really took effect"** (dispatch item 2): not asserted (finding 4).
- Everything else in the brief is delivered (§9).

## 4. The note's claims, deviations and proposals

- **§1 (summary):** true.
- **§2 (audit):** not re-checked line by line (**unverified**). No existing spec changed (`git diff --name-only`
  shows only the two new specs and the d4-shots seed and wait), so no assertion was loosened, skipped or deleted.
- **§3 (strict variables):** true, except the "22 references" count (nit 11); the tokenizer gap is finding 5.
- **§4 (geometry):** reproduced, except the drawer wording (nit 6).
- **§5 (contrast table):** true for its rows; explicit Dark appears only under a light scheme (finding 4).
- **§6 (band before and after):** true; probe F matches it (320 @ 100 %: host 167 px, band 207 px; 820 and 1180 @
  100 %: host 74 px, band 114 px).
- **§7 (R1-1):** true.
- **§8 (B8 banner over the page pill):** true as far as the code shows; I did not re-measure it live (**unverified**).
- **§9 (after set):** true (§8 below).
- **§10 (failure proofs):** I reproduced the band proof (`Expected: <= 1 / Received: 33.578125`, `:594`) and the
  R1-1 proof (M4); the TS-scan proof's twin (M5a) is caught.
- **§11 (Q2 and V1 seams):** true; the merge-trees are clean (§9).
- **§12 (KNOWN_ISSUES):** I agree with every proposed close and add line 133 (§5).
- **Proposal, `scripts/tokens.ts` selectors:** agree. `:root:not([data-theme='light'])` is (0,2,0), the same as the
  system-dark rule, so it wins only by source order: the generated HC and RT blocks must stay after
  `tokens.css:343–344`. Because that member also matches `data-theme='dark'`, the change covers explicit Dark under a
  dark scheme as well; finding 4's new row would prove it.
- **Proposal, B8 `.banners`:** agree. `calc(var(--size-bottom-safe-min) + var(--size-touch-min) + var(--space-2))` is
  24 + 44 + 8 = 76 px, which clears the pill (x 20–109, y from vh − 68 to vh − 24) by 8 px. Static check only
  (**unverified** live).
- **Proposal, `d4c-editor` hex tidy, and the optional per-module variable check:** agree, low priority.

## 5. KNOWN_ISSUES text

For train 12's KI commit. Line numbers are at `66edd49` (D4d does not change the file). D4d's hashes are branch
hashes; swap in merge hashes if you prefer.

### Move to `## Resolved` (10 entries)

Remove each entry from `## Open` (lines 113, 121, 124, 130, 133, 711, 805, 808, 813 and 826) and add under
`## Resolved` (line 872):

```text
- (U1, D4) Text under an open menu showed faintly through the glass material (B9 re-checks 2 and 3). D4a made the
  glass opaque at the token layer (`--glass-bg` `#fcfcfc` / `#202025`, `--glass-backdrop: none`; `e727525`, train
  10), and D4d's contrast and axe passes over the menus confirm it (`e2e/d4d-contrast.spec.ts`; D4d, train 12).
- (U1, D4c) A hovered selected `SegmentedControl` segment showed primary text, not accent:
  `.segBtn:hover:not(:disabled)` outranked `.segBtnActive`. D4c scopes hover to unselected segments
  (`.segBtn:not(.segBtnActive):hover:not(:disabled)`, `src/ui/primitives/Forms.module.css:38`; `5ffab00`), guarded
  by `e2e/d4c-editor.spec.ts:955` on `chromium-desktop` (train 12).
- (B3, B5, B9b; D4a–D4d) Merged CSS used 19 custom property names that no token defines (a transparent format bar,
  a radial halo without blur, border and bloom, a square `.filterPill`, a borderless `.dateInput`). D4b and D4c fixed
  their files, and D4d emptied `KNOWN_UNDEFINED` in `src/design/cssVars.test.ts`, which now asserts it empty and also
  scans TS/TSX string literals and `index.html` (`6589858`; D4d, train 12).
- (D4b) `src/app/pwa/installHint.module.css:18` put `var(--glass-inner-highlight)` in a shadow list that the
  reduced-transparency and high-contrast hooks voided. D4b dropped it (`box-shadow: var(--shadow-lg)`; `e1fb89f`,
  train 12).
- (B3, D4c) `.hexInput` used `--border-subtle` as the field boundary, below 3:1 (WCAG 1.4.11). D4c moved it to
  `--border-control` (`src/app/editor/tools/ui/ToolsUi.module.css:146`; `a523b57`), asserted by
  `e2e/d4d-contrast.spec.ts:377–378` (train 12).
- (B3e, D4c) At 320 pt the Elements rename field ended flush with the scroller, cutting off the bottom of its focus
  ring. D4c added `scroll-margin-block: 4px` to `.renameInput` (`ElementsPopover.module.css:194`; `aabac68`), and
  D4d's `[INK-10]` case guards the 3 px clearance (`e2e/d4d-geometry.spec.ts:717`; train 12).
- (D4a, D4c or Q2) Dark `text.tertiary` on `bg.pressed` was 4.13:1 on `.menuShortcut` in a pressed menu item. D4b
  gives the pressed shortcut `--text-secondary`, as `.menuItemActive` has
  (`src/ui/overlays/Overlays.module.css:323–326`; `e1fb89f`, train 12).
- (D4a, D4d) `e2e/d4a-tokens.spec.ts:221–263` checked only the computed `font-family`. D4d asserts the Inter
  FontFace `status === 'loaded'` after `document.fonts.ready` (`e2e/d4d-contrast.spec.ts:484`, `:501–504`;
  `7c48412`, train 12).
- (D4a, D4d) `e2e/d4a-tokens.spec.ts:265–329` read only the first wordmark lockup. D4d checks the radii and colours
  of all three gallery variants (`e2e/d4d-contrast.spec.ts:484`; `7c48412`, train 12).
- (D4a, D4d) `e2e/d4-shots.spec.ts:105–107` seeded cards that tied on "Last edited", so the card order changed
  between runs and shot sets. D4d seeds distinct timestamps (`7c48412`, train 12).
```

### Amend 3 entries

Replace line 810–812 with:

```text
- (D4a, D4d) `src/design/cssVars.test.ts` scans TS/TSX string literals and `index.html` for `var()` since D4d
  (`6589858`). Open: its hand-written tokenizer loses sync after a regex literal, so a name below
  `src/app/services/exportNotebook.ts:72` is missed (D4d review finding 5; use the TypeScript AST); dynamic names
  such as `src/app/editor/selection/barModel.ts:57` are not scanned (all 18 expansions are declared today); a
  per-module check for module-local names stays optional (D4a review §12).
```

Replace lines 722–727 with:

```text
- (D4) `src/design/tokens.css` (generated from `docs/design/tokens.json`): the `prefers-reduced-transparency` block
  (`:619-630`) and the `prefers-contrast: more` block (`:641-655`) use (0,1,0) selectors, so under a dark system
  appearance the (0,2,0) system-dark rule (`:343-344`) wins for System and for explicit Dark. With
  `prefers-contrast: more` the high-contrast glass, border, text-secondary and focus-ring overrides are lost (measured
  in D4d and its review: glass `rgb(32, 32, 37)` instead of `rgb(16, 16, 17)`, text-secondary `rgb(184, 187, 196)`
  and border-control `rgb(116, 120, 133)` instead of `rgb(244, 244, 246)`; still AA at 5.62:1 text and 3.23:1 UI).
  With reduced-transparency media the translucent scrim (`rgba(0,0,0,.52)`), the inner highlight and
  `--border-glass` `#2e2e36` stay (read from the CSS; Playwright cannot emulate that media feature; unverified). The
  in-app hooks (`:632` `data-reduce-transparency`, `:657` `data-contrast='more'`; (0,2,0) and later) work. Fix:
  generate the dark selectors as `:root:not([data-theme='light']), [data-theme='dark']` in `scripts/tokens.ts`,
  keeping the blocks after `:343-344` (D4d note §12). Safari lacks the Reduce Transparency media feature (MDN;
  unverified on iPad) but supports `prefers-contrast` (B3e re-check 3).
```

Replace lines 621–623 with:

```text
- (B8, D4) While shown, every B8 banner in `editor.banner` (the S13/M6 resume SafetyBanner among them) covers the
  bottom-start page pill, so the page count disappears while it shows (B8 UI check, n8; B8 fix round 3). D4d
  measured 100 % overlap at 1180×820, 820×1180 and 320×800 (pill at x 20–109, y from vh − 68 to vh − 24): `.banners`
  in `src/app/editor/EditorScreen.module.css:31–36` sits at `inset-block-end: var(--space-5)` (20 px). Fix:
  `inset-block-end: calc(var(--size-bottom-safe-min) + var(--size-touch-min) + var(--space-2))` (76 px, 8 px above
  the pill; D4d note §8 and §12). Owner: the editor (outside D4b and D4c), with B8.
```

### New entries (up to 6)

(a) Only if finding 2 is not fixed in the fix round:

```text
- (D4b, D4d) Compact Settings (320 pt) reserves no banner band: `.settingsOverlayStack`
  (`src/app/App.module.css:38–44`) scrolls on its own and `.stackShell` (`src/app/settings/Settings.module.css:157–165`)
  pads only `--size-bottom-safe-min`, so with the docked Can't-save banner the last 3 to 4 controls stay wholly
  covered even at maximum scroll (WCAG 2.4.11; D4d review finding 2, probe G3). Fix: `scroll-padding-block-end` and a
  bottom padding from `--nen-status-band` on those two rules, plus a 320 × 100/150/200 % E2E.
```

(b) Settings over the editor:

```text
- (T9a, D4b) Settings opened over the editor keeps the status host at the top (84 px; 104 px at 320 pt), where the
  banner covers Settings content: at 1180×820 [250, 84, 930, 158] covers the "Sync & storage" heading and overlaps
  "General & appearance"; at 320×800 [20, 104, 300, 270] covers the "Sync is off" heading and overlaps "Turn on
  sync"; at 820×1180 it overlaps only an inert base button (D4d review probe G2). Related: the (T9a, D4b) portrait
  status-host entry.
```

(c) Nav overflow at 200 %:

```text
- (D4b, D4d) At 320×800 with 200 % text the sidebar nav overflows sideways by 13 px (`.sidebarNav` scrollWidth 292,
  clientWidth 279; `src/app/library/Library.module.css:446–457`); 100/150/175 % at 320 pt and 200 % at 375 and 414 pt
  are clean, and the cause is not identified. D4d's 200 % case leaves out 320 and cannot see nav overflow (D4d review
  finding 3).
```

(d) Compact Settings at 200 %:

```text
- (B14, D4b) Compact Settings at 320 pt with 200 % text: "Check for updates" spans x 33–331, past the 320 pt
  viewport, and "Don't show again" (install coach mark) starts at x 15, inside the 20 pt edge band (D4d review probe
  G3; cause unverified).
```

(e) Optional, drawer motion:

```text
- (D4) The Library drawer opens and closes without motion (`src/app/library/Library.module.css:568–588`), although
  `docs/design/README.md:26` and `docs/design/components.md:189` describe a slide. Add one with a reduced-motion
  fallback, and sample it mid-move in the README §8 E2E (D4d review nit 6).
```

(f) Only for findings 1, 3 and 4 that are not fixed before the merge:

```text
- (D4d) `e2e/d4d-geometry.spec.ts:636–668`: the band case's Tab walk reads the banner overlap before WebKit's focus
  scroll settles (failed 1 of 3 repeats in the queue), ends quietly at its 120-step cap and never asserts the last
  row (D4d review finding 1).
- (D4d) `e2e/d4d-geometry.spec.ts:410` and `:477` cannot see overflow inside `.sidebarNav`: the R10 gate exempts
  controls clipped by a scroll ancestor (`e2e/support/geometry.ts:171–201`), so a 420 px search field passes (D4d
  review finding 3).
- (D4d) `e2e/d4d-contrast.spec.ts:162` never checks that each appearance and driver took effect (a mutant that maps
  Dark to Light passes) and has no explicit-Dark row under a dark scheme (D4d review finding 4).
```

## 6. Probes

All in `<ev>/zz-rev-band.spec.ts`, run in my copies; logs in `<ev>/logs/`.

- **A (first frame):** a MutationObserver on the root's `style` plus a frame-0 read: diff 0 px, so the fallback
  surplus is never painted (`d4d-rev-probe-FAD-chromium.log`, `…-webkit.log`).
- **B (Tab walk, read at once and settled; 30 combinations; Chromium and WebKit):**
  `TOTAL late=0 immFail=0 settledFail=0` (finding 1).
- **D (dismiss):** `dismissed: host=false pad=40 rootScrollPad=auto prop=(none) bandVar=(none)` (nit 9).
- **E (show and hide in one frame):** `race: frame0: host=false prop=(none) | frame1: host=false prop=(none) | …`,
  so no late frame writes the property back.
- **Lag:** a kind or text-size change is one frame behind, then exact (`mismatchedFrames=1 diffs=[-199.8,0.2,0.2,…]`;
  0.2 px is the `Math.ceil`). Rotation lag not measured.
- **F (band against the tallest banner):** 112 rows per engine, worst error 0.92 px, clearance 16.0–16.92 px; matches
  note §6.
- **G (scope):** over the editor `--nen-status-height` stays on `:root` (`"prop":"74px"`), but `--nen-status-band` is
  unset (`"bandVar":""`) and the root's scroll padding is `auto`, so it is inert there. (G's first Settings rows
  measured Settings over the editor by mistake; G2 replaced them.)
- **G2 (Settings with the banner, over the Library and over the editor):** finding 2 and new entry (b)
  (`d4d-rev-probe-G2-chromium.log`, `<ev>/shots/g2-lib-settings-320.png`).
- **G3 (compact Settings at maximum scroll, then a settled walk; Chromium and WebKit):** finding 2 and entry (d).
- **H, H2 (nav, nav parent and dialog widths at 200 %):** finding 3; clean build `320x800 @200% … nav sw=292 cw=279`.
- **I, J (each contrast mode's computed tokens and `matchMedia`):** finding 4 (PROBE-IJ rows in
  `d4d-rev-probe-GHI-chromium.log`).
- **J2 (drawer motion with no-preference motion):** nit 6 (`d4d-rev-probe-J2.log`).

## 7. Mutants and failure proofs

Each mutant was applied in a copy, rebuilt when an E2E guard reads it, run, and restored. M1–M3 edit
`src/app/status/StatusHost.tsx`.

| ID | Change | Guard | Result |
|---|---|---|---|
| M1 | cleanup's `publishStatusHeight(0)` removed (`:136`) | `status.test.tsx` | killed: `expected '130px' to be ''` |
| M2 | cleanup's `cancelAnimationFrame` removed (`:132–134`) | `status.test.tsx` | survived, 13/13 (nit 8) |
| M3 | the sync `commit(readHeight())` removed (`:109`) | `status.test.tsx` | killed: `expected '' to be '62px'` |
| M4 | R1-1 reverted (`ToolbarCapsule.tsx:212`; the note's proof) | `toolbar.test.tsx` | killed (below) |
| M5a | undefined name in a new `src/zz-probe.ts` | `cssVars.test.ts` | killed (finding 5) |
| M5b | undefined name below `exportNotebook.ts:72` | `cssVars.test.ts` | survived (finding 5) |
| M5c | undefined name above `exportNotebook.ts:72` | `cssVars.test.ts` | killed (finding 5) |
| Band | the measured value never published (the note's §10 mutant) | band case | killed: `Received: 33.578125` |
| E2 | `.search { min-inline-size: 420px }` | 200 %, band, pinned | survived (finding 3) |
| E3 | `applyTheme.ts:19` maps Dark to Light | [SET-1] | survived (finding 4) |

- M4's failure: `AssertionError: expected '_iconBtn_4c215f _selected_4c215f' to contain 'toolSelected'`.
- The band mutant's failure (`<ev>/logs/d4d-rev-mutBand.log`, chromium-landscape):

  ```text
  Error: expect(received).toBeLessThanOrEqual(expected)
  Expected: <= 1
  Received:    33.578125
  > 594 |           .toBeLessThanOrEqual(1);
  ```

## 8. After set

- I viewed all 11 `after2` PNGs next to `before/`, and the 6 approved shots
  (`/home/kav1nraavii/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/tldraw-ink-lavender/`).
- No D4d fault and no regression from the D4 restyle. Deliberate differences: the ruling 3 brand mark, the ruling 13
  lockup about 35 pt lower, and the now deterministic card order.
- The approved editor-dark mock rings the selected tile; after2 draws the solid tile of ruling 6, which Kavin approved
  with after2 at 13:58.
- Seen and routed elsewhere, so not D4d findings: T12b (the template chip, the double focus halo, the cut-off search
  hint, "1 notebooks"); the cramped pen-type labels (V1 Phase B part 2, item 11; "Ballpoint" overlaps); the dark-page
  tile seams (Q1); the B8 banner over the page pill (§5).

## 9. Checked and fine

- **Scope:** `git diff --name-only 8cb83a9...b78ffbd` lists the 10 files the dispatch names, all inside the brief's
  allowed paths (the d4-shots wait is approved). No `test.skip`, `test.fail`, `fixme` or `only` in the new specs.
- **Band code:** `StatusHost.tsx:84–138` commits once synchronously on mount (`:109`), defers ResizeObserver updates
  to a frame (`:119–124`), and on cleanup cancels the frame and removes the property (`:131–137`). The measured host
  holds only the SafetyBanner (`:143–147`); the toast pill is a sibling, so it never inflates the band. The block
  comment (`StatusHost.module.css:36–41`) says what the measured band and the fallback do (nit 19 done).
- **Band behaviour:** probes A, D, E, F and the lag probe (§6). Library and Trash settled walks are clean on both
  engines (probe B); regular-width Settings is clear (finding 2).
- **Strict variables:** `KNOWN_UNDEFINED` is empty and asserted empty; all 13 `RUNTIME_SET_VARS` entries have a
  runtime setter; the scan finds the same 19 names as a TypeScript-AST scan.
- **R1-1:** `TOOL_TILE_SLOTS` matches `SLOTS` in `src/app/editor/toolbarItems.ts` one to one; presets and toggles
  never get the solid tile; line 213 (`expanded={item.expanded}`) is kept; the merged tile line with Q2's
  `presetFace` change has no semantic clash.
- **Merge-trees:** `git merge-tree --write-tree` is clean against `Kav-1n/q2-a11y` (`d9ee692`), `Kav-1n/train-12`
  (`b1c688b`), `Kav-1n/t12a-audio-segment` (`265ff9e`), `Kav-1n/b7g-pdf-refit` (`5dc42c6`) and `Kav-1n/v1-visual`
  (`5bf7cc2`).
- **Contrast spec:** rulings 1, 15 and 16 are asserted as written; the `system-dark/hc-media` row asserts AA and names
  the KNOWN_ISSUES entry in its comment, with no pinned value, skip or `test.fail`; axe runs 8 times (`:404`, `:410`,
  `:416`, `:446`, `:452`, `:460`, `:469`, `:475`), B3e's Elements popover and card menu included; the Inter guard
  (`:501–504`) uses `faces.some` correctly over 17 unicode-range faces (optional: also assert that no face has status
  `error`).
- **E2E shape:** `@layout` tags only on the width-agnostic cases (`:293`, `:336`); exact-size cases untagged; the
  200 % case uses the brief's viewports (744×1133, 1024×768, 1180×820).
- **d4-shots diff:** the seed timestamps and the approved sharp-ink wait only.

## 10. Unverified

- Real iPad (all **unverified**): the home-indicator safe-area inset in the band, Dynamic Type sizes and the Inter
  cold-boot swap, live `prefers-contrast` and reduced transparency in iPadOS Safari and the installed PWA, and
  WebKit's focus-scroll timing on device.
- Band lag on a rotation (not measured).
- The B8 page-pill overlap (not re-measured live).
- The causes of the 320 × 200 % overflows (new entries (c) and (d)).
- The reduced-transparency cascade under a dark scheme (read from the CSS; Playwright 1.65.2 cannot emulate it).
- The update banner's variant in compact Settings (not walked).
