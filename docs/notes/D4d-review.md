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

## Re-check, fix round A

RE-CHECK VERDICT: PASS

- **Re-checker:** claude-opus-5-5 (Antigravity); task `task_6da424232931`, dispatch `ctx_20490c2476a8`; 2026-12-09,
  16:08–17:05 UTC.
- **Re-checked:** fix round A at `c8bed0f`, read as `git diff 857020a c8bed0f` (8 commits after the train 12 merge
  `857020a`; 11 files, +582/−118), against the contract `/tmp/coordmsg/train12/handoff-D4d-fixA.md`, the dispatch
  `/tmp/coordmsg/train12/handoff-D4d-recheck.md` and the builder's account (`docs/notes/D4d.md` §15, lines 241–283).
  Line numbers are at `c8bed0f` unless marked.
- **Where I ran:** an archive of `c8bed0f` in `/tmp/d4d-recheck` (hard-linked `node_modules`, port 5946, one spec file
  per run, chromium-landscape unless named) and a merged tree with train 12 in `/tmp/d4d-recheck-merge`; both are
  deleted after this re-check. Nothing was built, run or edited in the builder's worktree; this section is my only
  write there.
- **Evidence:** logs in `<ev>/logs/`, screenshots in `<ev>/shots/`, the probe spec `<ev>/zz-recheck-probe.spec.ts`
  and the mutant scripts `<ev>/e2e-mutants.py`, `<ev>/unit-mutants.py` and `<ev>/unit-m3m6.py`, where `<ev>` =
  `/home/kav1nraavii/.gemini/antigravity-cli/brain/cdc2b066-86d9-48bf-b279-d0b749c6b014/scratch/d4d-recheck/`.

### Counts

| Severity | Open after the round | Findings |
|---|---|---|
| Blocker | 0 | — |
| Major | 0 | majors 1 and 2 fixed |
| Minor | 2 | R1, R2 (new); minors 3, 4 and 5 fixed |
| Nit | 3 | R3 (holds the note-text rest of nits 6 and 11), R4, R5 (new); nits 7–10 fixed |

### In brief

Both majors are fixed, and mutants prove it. The walk polls each step until the focus scroll settles, fails at its
cap and asserts the last row; a forced late scroll fails the old immediate read but not the new poll, and a real
overlap still fails the poll. Compact Settings reserves the band through exactly the two approved rules, and the new
case fails without either. Minors 3 to 5 and the B8 banner rule are fixed, each with a guard that fails without it.
Entry (b) is fixed in `src/app/status/**` only and works (probe P3), but nothing fails when it is reverted (R1). The
B8 case's player and Zoom Box asserts never meet a player or a Zoom Box, although the layout is right there too
(probe P1c, R2). The queued run is 180/180 with `retries: 0` on a fresh build, the scope is clean, and all three
seams merge cleanly.

### State of each review finding

- **Major 1 (the band case's walk): fixed.** `e2e/d4d-geometry.spec.ts:646–715`: a cap of 200 steps (`:653`); each
  step polls the overlap with `expect.poll` (`:676–703`, timeout 800 ms), measuring the banner as the host's
  `firstElementChild` (`:684–688`); the walk asserts that it stayed under the cap (`:708–711`) and reached the last
  row before it left main (`:712–715`). W-cap, W-early-exit, W-race-old, W-under and W-under-smooth fail; W-race-new
  stays green (mutant table).
- **Major 2 (compact Settings): fixed, with exactly the two approved rules.** `src/app/App.module.css:44`
  (`.settingsOverlayStack`, `:38`) `scroll-padding-block-end: var(--nen-status-band, 0px)`, and
  `src/app/settings/Settings.module.css:164` (`.stackShell`, `:157–165`) `padding-block-end:
  max(var(--size-bottom-safe-min), var(--nen-status-band, 0px))`; no other line of `Settings.module.css` changes. The
  case (`e2e/d4d-geometry.spec.ts:762–909`) runs 320×800 at 100, 150 and 200 %: it closes the coach mark
  (`:766–772`), polls the padding against the band (`:777–782`), checks the last control wholly clear at maximum
  scroll (`:784–816`), walks with a cap of 60 (`:818–894`, cap assert `:891`) and follows a banner-kind change
  (`:897–909`). S-2a and S-2b fail.
- **Minor 3 (nav overflow): fixed in `Library.module.css`.** `.sidebarBrand { overflow-wrap: anywhere; }`
  (`src/app/library/Library.module.css:480–482`). The pinned case asserts `.sidebarNav` `scrollWidth <= clientWidth
  + 1` (`e2e/d4d-geometry.spec.ts:442–444`, test `:417`); the 200 % case adds 320×800 (`:480`) and asserts it in the
  drawer (`:496–516`). S-brand-wrap-removed and S-E2-search-420 fail. Probe P6: at 320×800 with 200 % text the
  wordmark wraps as "NotEnough / Notes", the nav is 279 of 279 px, and the close button keeps 44×44.
- **Minor 4 (contrast modes): fixed.** Each row now proves its mode (`e2e/d4d-contrast.spec.ts:224–252`):
  data-theme (`:240`), `--bg-app` (`:242`), `matchMedia('(prefers-contrast: more)')` (`:245`) and, for the RT
  attribute, `--bg-scrim` (`:248–251`). The row `explicit-dark-dark-scheme` (`:210`) names the KNOWN_ISSUES entry in
  its comment (`:208–209`). S-E3-dark-to-light fails.
- **Minor 5 (scan): fixed.** `src/design/cssVars.test.ts:44–62` collects string literals from the TypeScript AST
  (import at `:2`, with an import-boundaries waiver at `:1`). M5b, the survivor in my review, now fails `:180`, and so
  do M5c and M5d.
- **Nit 6: partly fixed.** The title says "drawer open/close end states" (`:417`), the 60 ms mid-move waits are gone
  (`857020a`, `:451` and `:466`), and `D4d.md:85` is right. Left: `D4d.md:19` ("drawer open/close transition (README
  §8 main risk)") and `:224` ("drawer transition") still read as if the drawer were sampled while it moves (R3).
- **Nit 7: fixed.** `e2e/d4d-geometry.spec.ts:273–281` reads `--space-4` from the root (fallback 16).
- **Nit 8: fixed.** `src/app/status/status.test.tsx:573` queues frames in `pendingRafs`; M2 now fails `:648`.
- **Nit 9: fixed.** `e2e/d4d-geometry.spec.ts:911–934` asserts `{ varVal: '', mainPad: 40, rootScrollPad: 'auto' }`
  after the dismiss (`varVal` is `--nen-status-height`, `:926`); the band's two consumers stand in for
  `--nen-status-band`, which is enough.
- **Nit 10: fixed.** `e2e/d4d-contrast.spec.ts:49–52` and `:146–150` state the helpers' limits.
- **Nit 11: partly fixed.** Line 49 now says 19 names, and line 85 is right. Left: §12 (`D4d.md:202–219`) was not
  refreshed after the train 12 merge. It proposes closing the SegmentedControl and `.hexInput` entries (the latter by
  its old line 133), which train 11 already resolved (KNOWN_ISSUES `:1074`, `:1078`); it points the `[INK-10]` guard
  at the rename-field flush entry, also resolved (`:1085`), instead of the open tests entry (`:927–930`); and §15
  gives no KNOWN_ISSUES text. The exact text is below (R3).
- **B8 banner rule: fixed; part of its guard is vacuous (R2).** Only `.banners` changed:
  `src/app/editor/EditorScreen.module.css:34` `inset-block-end: calc(var(--size-bottom-safe-min) +
  var(--size-touch-min) + var(--space-2))`, 76 px. The case (`e2e/d4d-geometry.spec.ts:937–1055`; 320×800, 820×1180
  and 1180×820, light and dark) asserts the page pill (`:1010–1017`) and Add page (`:1018–1021`); S-banner fails
  `:1013`.
- **Entry (b), Settings over the editor: fixed in `src/app/status/**` only, but unguarded (R1).**
  `src/app/status/StatusHost.module.css` adds `[data-settings-presentation]` to the docking and band rules (`:22`,
  `:46`, `:62`, `:69`, `:77`, `:83`) and keeps the pinned-sidebar offset off Settings (`:28`, `:34`). Probe P3:
  docked and clear at all six sizes.
- **`a1c7157` (re-measure on a kind switch): right, but unguarded (R4).** The mount commit
  (`src/app/status/StatusHost.tsx:109`) stays, and a layout effect on the variant kind (`:140–144`) commits the new
  height in the same frame.

### New findings

- **R1, minor: entry (b) has no guard.** With `StatusHost.module.css` restored from `857020a`, the band case and
  `e2e/d4b-library.spec.ts` (10 passed) stay green (S-entry-b), while probe P3 with the same file shows the
  regression: the banner is back at the top, `--nen-status-band` is empty, and it covers Settings content at all six
  sizes (P3-revert in Probes). Fix: a case for Settings over the editor with the Can't-save banner at 1180×820 and
  320×800, 100 and 200 % text, that asserts the docked host (bottom at innerHeight − 24 in the browser), a set
  `--nen-status-band`, the last control clear at maximum scroll and a settled walk, and fails with the file
  reverted. Otherwise the new KNOWN_ISSUES entry R1 below.
- **R2, minor: the B8 case's player and Zoom Box asserts are vacuous.** In the case's state (the mic banner raised
  through `audio.recordToggle`, `:961`) no player, editor anchor or Zoom Box exists at any of the three sizes (probe
  P1a), so `:1022–1029` pass on a missing element; `audio.recordToggle` also closes an open player (P1b). The Zoom
  Box check at 1180 (`:1033–1054`) cannot meet the banner, because the Zoom Box is a top bar
  (`src/app/editor/inkExtras/ZoomBoxPane.module.css:1–14`; P1b: `{0,0,1180,255}`). The layout is right: a player
  opened from More → Recordings while the banner shows sits 8 px above it at all three sizes (P1c). `D4d.md:255`
  claims more than the case checks. Fix: open the player from More → Recordings inside the loop and assert a gap of
  at least 8 px; drop or reword the Zoom Box check.
- **R3, nit: note leftovers.** `D4d.md:19` and `:224` (nit 6); `:249` gives the cap as `80` (it is 200, `:653`);
  `:254` calls the removed waits `waitForTimeout(80)` (they were 60 ms) and says nit 9 asserts `--nen-status-band`
  (it reads its consumers); `:86` leaves out 320×800; `:255` (R2); §12 (`:202–219`, nit 11).
- **R4, nit: `a1c7157` has no deterministic guard.** M6 (the variant effect removed) stays green in
  `status.test.tsx` and in `e2e/d4b-library.spec.ts:913` on chromium-landscape and webkit-landscape (S-M6). M3 alone
  stays green because the variant effect also commits on mount; only M3+M6 fails (`status.test.tsx:616`). Optional
  fix: a unit test that switches the banner kind with frames held and expects the new height at once.
- **R5, nit, optional: the poll counts a control below the viewport as clear** (the predicate at `:679–697`; D4b's
  walk, `e2e/d4b-library.spec.ts:826–852`, does the same). W-under-smooth still fails, so a covered control is caught
  in practice; also requiring `r.top >= 0 && r.bottom <= innerHeight` would make it strict.

### Mutants and failure proofs

Each mutant was applied in `/tmp/d4d-recheck`, rebuilt when an E2E guard reads it, run on chromium-landscape (S-M6
also on webkit-landscape), and restored; the restored files were compared with `c8bed0f`. E2E lines are in
`e2e/d4d-geometry.spec.ts` unless named.

| ID | Change (lines at `c8bed0f`) | Result |
|---|---|---|
| W-cap | `maxSteps` 200 → 5 (`:653`) | failed `:711` (cap reached, 5 steps) |
| W-early-exit | `\|\| steps >= 3` added to the walk's exit from main | failed `:715` (last row not reached) |
| W-race-old | the old immediate read, with a forced smooth scroll | failed (step 2: "Band Grid 20" not clear) |
| W-race-new | the round's poll, with the same forced smooth scroll | stayed green (37.5 s) |
| W-imm-control | the old immediate read, no forced scroll | stayed green (40.1 s) |
| W-under | root `scroll-padding-block-end: 0px !important` | failed at the poll (800 ms, step 2) |
| W-under-smooth | W-under with the forced smooth scroll | failed `:703` (mutated `:705`; "Band Grid 23", 800 ms) |
| S-2a | `src/app/App.module.css:44` removed | failed `:885` (compact walk, a `BUTTON` at 100 %, step 5) |
| S-2b | `Settings.module.css:164` back to `var(--size-bottom-safe-min)` | failed `:782` (off by 182.42 px) |
| S-banner | `EditorScreen.module.css:34` back to `var(--space-5)` | failed `:1013` (pill overlap at 320, light) |
| S-E2-search-420 | `.search { min-inline-size: 420px }` in `Library.module.css` | failed `:444` (460 > 268) and R10 |
| S-brand-wrap-removed | `Library.module.css:480–482` removed | failed `:516` (292 > 280) |
| S-E3-dark-to-light | `src/app/theme/applyTheme.ts` maps Dark to Light | failed `d4d-contrast.spec.ts:240` |
| S-entry-b | `src/app/status/StatusHost.module.css` from `857020a` | stayed green: band case; d4b-library 10/10 (R1) |
| S-M6 | `StatusHost.tsx:140–144` removed | stayed green: `d4b-library.spec.ts:913`, both engines (R4) |
| M1 | cleanup's `publishStatusHeight(0)` removed (`StatusHost.tsx:136`) | failed `status.test.tsx:651` |
| M2 | cleanup's `cancelAnimationFrame` removed (`:132–134`) | failed `:648` (a survivor in my review) |
| M3 | the mount `commit(readHeight())` removed (`:109`) | stayed green, 13/13 |
| M6 | the variant effect removed (`:140–144`) | stayed green, 13/13 (R4) |
| M3+M6 | both | failed `:616` (`expected '' to be '62px'`) |
| M5b | an undefined name after `exportNotebook.ts:83`, below the regex at `:72` | failed `cssVars.test.ts:180` |
| M5c | the same name above the regex (before `:61`) | failed `cssVars.test.ts:180` |
| M5d | the name in a template literal's middle part (before `:61`) | failed `cssVars.test.ts:180` |

- **The race mutant.** The flake in my review was WebKit's focus scroll landing after the immediate read. I make
  that late scroll certain by forcing `html { scroll-behavior: smooth !important }` during the walk: the old read
  fails (W-race-old), the round's poll passes (W-race-new), and a control the banner really covers still fails under
  the same scroll (W-under-smooth), so the poll waits for the scroll without hiding an overlap. W-imm-control shows
  that Chromium alone does not reproduce the race.
- Failure texts: W-cap `Tab walk hit cap on ./#/ 320 @ 100%` (Received 5); W-early-exit `Tab walk reached last row`
  (Received false); W-race-old `focused "Band Grid 20, 1 page" clear of banner … (step 2)`; S-2a `compact Settings
  focused "BUTTON" clear @ 100% (step 5)`; S-banner `B8 banner overlaps page pill @ 320 (light)`; S-E2-search-420
  also fails the R10 gate (`e2e/support/geometry.ts:402`, overflow 120 px at 320); S-E3 `Received: "light"`; M1
  `expected '130px' to be ''`; M2 `called 1 times, but got 0 times`.
- **Clean runs in the copy:** `check-changed.sh -b 857020a -V` passes; Vitest `src/design/cssVars.test.ts` and
  `src/app/status/status.test.tsx` 15/15; `e2e/d4d-geometry.spec.ts` 7 passed (41.0 s) and `e2e/d4d-contrast.spec.ts`
  3 passed (38.1 s).

### Shots

- **`.shots/D4d-fix/`:** I opened all six (`b8-banner-{1180,820,320}-{light,dark}.png`). Each is right: the
  Microphone-blocked banner sits about 8 pt above the "1 of 2" page pill; the pill, and at 820 the Add page button,
  is wholly visible; the banner's text and buttons are not clipped and stay inside the 20 pt edge band at 320; light
  and dark both read correctly. The dark shots draw a white page with faint tile seams (Q1, known; not D4d).
- **Mine, viewed:** `p1c-player-banner-{1180,320}` (the player 8 px above the banner), `p2-coach-320` (the coach
  mark under the banner), `p3-editor-settings-{1180,320}` and `p3revert-editor-settings-{1180,320}` (entry (b) on and
  off), and `p6-drawer-320-200` (the wrapped wordmark).

### Queued run (read, not re-run)

- Ticket 77, slot 1, from 15:52:21 UTC, port 5913; log
  `~/.local/state/NotEnoughNotes/ci-logs/d4d-handoff-20261209-155221.log`; the command at `D4d.md:279` (the geometry,
  contrast and d4b-library specs, `--repeat-each=3`, webkit-landscape, webkit-portrait and chromium-landscape).
- "Running 180 tests using 2 workers", then `180 passed (14.6m)`: 60 per project, (7 + 3 + 10) × 3. `retries: 0`
  (`playwright.config.ts:84`), so nothing passed on a retry.
- Fresh: `dist-e2e` was built at 15:52:13, after the last source change (`StatusHost.tsx`, 15:51:52) and just before
  `a1c7157` was committed (15:52:15); Playwright serves that build without rebuilding (`playwright.config.ts:91–98`),
  and `c8bed0f` only adds the note. The result is complete and consistent, so I queued nothing.

### Scope

- `git diff --stat 857020a c8bed0f`: 11 files, all allowed: `docs/notes/D4d.md`, `e2e/d4d-geometry.spec.ts`,
  `e2e/d4d-contrast.spec.ts`, `src/design/cssVars.test.ts`, `src/app/status/StatusHost.module.css`,
  `src/app/status/StatusHost.tsx` and `src/app/status/status.test.tsx`, the two approved rules (`App.module.css` +1,
  `Settings.module.css` one line at `:164`), `.banners` (`EditorScreen.module.css`, one line) and minor 3's
  `.sidebarBrand` (`Library.module.css`, +4).
- None of Q2's files (`EditorScreen.tsx`, `SettingsScreen.tsx`, the overlays, `Settings.module.css` below line 170),
  T12b's (`Forms.module.css`, `SearchField.tsx`, `TextField.tsx`, `src/app/library/index.tsx`) or V1's
  (`src/app/onboarding/**`, `e2e/b13/**`, `e2e/v1-visual-baselines.spec.ts`). No `test.skip`, `fixme`, `test.fail`
  or `only` is added. `.shots/D4d-fix/` is git-ignored (`.gitignore:20`).

### Seams

`git merge-tree --write-tree --name-only <branch> refs/heads/Kav-1n/d4d-handoff` (head `c8bed0f`), last run at
17:00 UTC: no conflicted file against any of them.

| Branch | Head | Merge base | Files both sides change |
|---|---|---|---|
| `Kav-1n/train-12` | `7e0c10b` | `8cbdda0` | `Settings.module.css`, `ToolbarCapsule.tsx` |
| `Kav-1n/q2-a11y` | `777adef` | `8cb83a9` | the same two |
| `Kav-1n/t12b-ui` | `884b44d` | `b1c688b` | none |

- Train 12 moved during the re-check: from `dab7741` (the head the dispatch names) through `b2568e8` (Q2) and
  `2eb0283` (HF1) to `c5abfb5` (H1) and `7e0c10b` (T12b). The round merges cleanly at `dab7741`, `2eb0283` and
  `7e0c10b`. `Kav-1n/t12b-ui` moved from `cf6718b` to `884b44d`; it merges cleanly at both.
- In the merged tree with train 12 at `7e0c10b` (`f5bcc158…`) the band rules are intact (`Settings.module.css:148`,
  `:150` and `:164`; `App.module.css:44`), `StatusHost.module.css` is the round's, and Vitest on
  `src/app/settings/tokens.guard.test.ts`, `src/design/cssVars.test.ts`, `src/app/status/status.test.tsx` and
  T12b's three library test files passes (6 files, 82/82; `<ev>/logs/merge-train12-7e0c10b-unit.log`). At `2eb0283`
  the first three passed as well (3 files, 16/16; `merge-train12-unit.log`).
- `docs/KNOWN_ISSUES.md` is the same at `c8bed0f` and at each train 12 head above, so the line numbers below hold on
  train 12. Of the other files the KNOWN_ISSUES text cites, only `docs/design/components.md` differs in the merged
  tree, and its line 189 is unchanged.
- Q2, now in train 12, pads `.stackBody` with `--size-edge-band` and hides `.backLabel` under 600 px, so the 320 pt
  widths in new entry (d) must be re-measured there.

### Probes

All in `<ev>/zz-recheck-probe.spec.ts`, run on chromium-landscape in my copy (P3-revert with the file reverted and
its shots renamed `p3revert-`).

- **P1a** (`probe-P.log`): in the B8 case's state no player, editor anchor or Zoom Box exists at 320, 820 or 1180
  (R2).
- **P1b** (`probe-P.log`): `audio.recordToggle` closes an open player; the Zoom Box is a top bar: `{0,0,320,343}`,
  `{0,0,820,255}`, `{0,0,1180,255}`.
- **P1c** (`probe-P2nd.log`): the player opened from More → Recordings while the banner shows sits 8 px above it and
  clears the pill. Player and banner top: 1180, 552–662 and 670; 820, 912–1022 and 1030; 320, 362–568 and 576.5.
- **P2** (`probe-P.log`): at 320×800 the coach mark is `[20,290,300,784]` and the docked banner `[20,610,300,776]`
  covers "Remind later" (y 671–715) and "Don't show again" (y 723–767) at 100, 150 and 200 %. Close is usable at 100
  and 150 %; at 200 % the mark is `[20,-482,300,784]` and Close sits at y −421. No overlap at 820 or 1180.
- **P3** (`probe-P.log`, entry (b) live): at 1180×820, 820×1180 and 320×800, 100 and 200 %, Settings over the editor
  docks the banner at innerHeight − 24 (1180 @ 100 %: `[250,722,930,796]`; 320 @ 100 %: `[20,610,300,776]`), sets the
  band (1180 @ 100 %: `calc(max(0px, 24px) + 74px + 16px)`, body padding 134, scroll padding 114), keeps the last
  control clear at maximum scroll, and has 0 overlaps in a settled walk. At rest at 1180 @ 200 % the lower nav rows
  are partly under the banner (P4).
- **P3-revert** (`probe-P3-revert.log`, `StatusHost.module.css` from `857020a`): the banner is at the top and the band
  is empty at every size. Covered at rest, and overlaps in a 6-step walk:

  | Width @ text | Banner | Covered at rest | Walk overlaps |
  |---|---|---|---|
  | 1180 @ 100 % | `[250,84,930,158]` | "Sync & storage", "Turn on sync" | 0 |
  | 1180 @ 200 % | `[250,84,930,358]` | General & appearance, Pencil & touch, Sync & storage, Request protection | 0 |
  | 820 @ 100 % | `[70,84,750,158]` | "Sync is off" | 0 |
  | 820 @ 200 % | `[70,84,750,358]` | Settings, Sync & storage, Done, Request protection | 0 |
  | 320 @ 100 % | `[20,104,300,270]` | Import, Export, Version history | 1 (Turn on sync) |
  | 320 @ 200 % | `[20,104,300,521]` | Add new page, App updates | 4 (Import, Export, Version history, …) |

- **P4** (`probe-P2nd.log`): the regular-width Settings sheet with the docked banner. No row is wholly hidden
  anywhere; partly covered: over the Library at 1180×820, About at 150 % (banner top 695) and Help and About at 200 %
  (668); over the editor at 1180×820, Help and About at 150 % (640) and Sync & storage, Handwriting search, Help and
  About at 200 % (522); over the editor at 820×1180, Help and About at 200 % (882). None at 820×1180 over the Library.
- **P5** (`probe-P5.log`): compact Settings over the Library at 320 pt: "Request protection" spans x 166–332 at 100 %
  (to 438 at 150 %); its `.card` has `overflow: hidden` and a right edge at 304, so the label reads "Request
  protectic". Older than D4d; `e2e/d4b-library.spec.ts:882` checks it only vertically.
- **P6** (`probe-P6.log`): the drawer at 320×800, 200 % text: the brand box `[20,52,259,199]` (3 text lines, the
  wordmark broken between "NotEnough" and "Notes"), the close button `[215,104,259,148]`, nav scroll and client
  widths 279 and 279.

### KNOWN_ISSUES text

For train 12's KI commit. This replaces my §5 above: its line numbers were at `66edd49`, and train 11 has since
resolved three of its entries. Line numbers here are at `c8bed0f`, the same file as train 12 (`7e0c10b`): `## Open`
at line 6, `## Resolved` at line 1033. The hashes are branch hashes, all ancestors of `c8bed0f`; swap in merge hashes
if you prefer.

#### Move to `## Resolved` (9 entries)

Remove these entries from `## Open` (lines 121–123, 124–131, 132–134, 622–624, 793–795, 796–797, 801–803, 815–816
and 927–930) and add under `## Resolved`:

```text
- (U1, D4) Text under an open menu showed faintly through the glass material (B9 re-checks 2 and 3). D4a made the
  glass opaque at the token layer (`--glass-bg` `#fcfcfc` / `#202025`, `--glass-backdrop: none`; `e727525`, train
  10), and D4d's contrast and axe passes over the menus confirm it (`e2e/d4d-contrast.spec.ts`; D4d, train 12).
- (B3, B5, B9b; D4a–D4d) Merged CSS used 19 custom property names that no token defines (a transparent format bar,
  a radial halo without blur, border and bloom, a square `.filterPill`, a borderless `.dateInput`). D4b and D4c fixed
  their files, and D4d emptied `KNOWN_UNDEFINED` (`src/design/cssVars.test.ts:27`, asserted empty at `:108`); the
  test also scans `index.html` and TS/TSX string literals, the latter from the TypeScript AST (`6589858`, `4e2a5eb`;
  D4d, train 12).
- (D4b) `src/app/pwa/installHint.module.css:18` put `var(--glass-inner-highlight)` in a shadow list that the
  reduced-transparency and high-contrast hooks voided. D4b dropped it (`box-shadow: var(--shadow-lg)`; `e1fb89f`,
  train 12).
- (B8, D4) While shown, every B8 banner in `editor.banner` (the S13/M6 resume SafetyBanner among them) covered the
  bottom-start page pill, so the page count disappeared while it showed (B8 UI check, n8; B8 fix round 3). D4d lifts
  `.banners` to `inset-block-end: calc(var(--size-bottom-safe-min) + var(--size-touch-min) + var(--space-2))`
  (`src/app/editor/EditorScreen.module.css:34`; 76 pt, 8 pt above the pill; `040ac90`), guarded at 320×800, 820×1180
  and 1180×820 in light and dark by `e2e/d4d-geometry.spec.ts:937–1055` (D4d fix round A, train 12).
- (D4a, D4d) `e2e/d4a-tokens.spec.ts:221–263` checked only the computed `font-family`. D4d asserts the Inter
  FontFace `status === 'loaded'` after `document.fonts.ready` (`e2e/d4d-contrast.spec.ts:527`, `:544–547`;
  `7c48412`, train 12).
- (D4a, D4d) `e2e/d4a-tokens.spec.ts:265–329` read only the first wordmark lockup. D4d checks the radii and colours
  of all three variants in light and dark (`e2e/d4d-contrast.spec.ts:559–660`; `7c48412`, train 12).
- (D4a, D4c or Q2) Dark `text.tertiary` on `bg.pressed` was 4.13:1 on `.menuShortcut` in a pressed menu item. D4b
  gives the pressed shortcut `--text-secondary`, as `.menuItemActive` has
  (`src/ui/overlays/Overlays.module.css:323–326`; `e1fb89f`, train 12).
- (D4a, D4d) `e2e/d4-shots.spec.ts:105–107` seeded cards that tied on "Last edited", so the card order changed
  between runs and shot sets. D4d seeds distinct timestamps (`e2e/d4-shots.spec.ts:211`; `7c48412`, train 12).
- (B3e, D4c, tests) No committed test checked the Elements rename field's focus ring at 320 pt. D4d's `[INK-10]`
  case renames the first and the last card at 320×800 and checks that the field's box, grown by its 3 px ring, stays
  inside the Sheet scroller (`e2e/d4d-geometry.spec.ts:1057–1119`, `:1105–1106`; D4d, train 12).
```

#### Amend 3 entries

Replace lines 798–800 (the cssVars scan) with:

```text
- (D4a, D4d) `src/design/cssVars.test.ts` scans `index.html` and TS/TSX string literals for `var()` (from the
  TypeScript AST since `4e2a5eb`). Open: dynamic names such as `src/app/editor/selection/barModel.ts:57`
  (`` `var(${tokenPrefix}${sw.id})` ``) are not scanned (all 18 expansions are declared today), and a per-module
  check for module-local names stays optional (D4a review §12; D4d review finding 5).
```

Replace lines 697–702 (`tokens.css`) with:

```text
- (D4) `src/design/tokens.css` (generated from `docs/design/tokens.json`): the `prefers-reduced-transparency` block
  (`:619-630`) and the `prefers-contrast: more` block (`:641-655`) use (0,1,0) selectors, so under a dark system
  appearance the (0,2,0) system-dark rule (`:343-344`) wins for System and for explicit Dark. With
  `prefers-contrast: more` the high-contrast glass, border, text-secondary and focus-ring overrides are lost (measured
  in D4d and its review: glass `rgb(32, 32, 37)` instead of `rgb(16, 16, 17)`, text-secondary `rgb(184, 187, 196)`
  and border-control `rgb(116, 120, 133)` instead of `rgb(244, 244, 246)`; still AA at 5.62:1 text and 3.23:1 UI;
  the `system-dark` and `explicit-dark-dark-scheme` rows of `e2e/d4d-contrast.spec.ts`, `:205` and `:210`). With
  reduced-transparency media the translucent scrim (`rgba(0,0,0,.52)`), the inner highlight and `--border-glass`
  `#2e2e36` stay (read from the CSS; Playwright cannot emulate that media feature; unverified). The in-app hooks
  (`:632` `data-reduce-transparency`, `:657` `data-contrast='more'`; (0,2,0) and later) work. Fix: generate the dark
  selectors as `:root:not([data-theme='light']), [data-theme='dark']` in `scripts/tokens.ts`, keeping the blocks
  after `:343-344` (D4d note §12). Safari lacks the Reduce Transparency media feature (MDN; unverified on iPad) but
  supports `prefers-contrast` (B3e re-check 3).
```

Replace lines 648–653 (the install coach mark) with:

```text
- (B13, B14) The install coach mark covers Settings → Sync & storage (major, UX): B13 mounts B14's
  `InstallCoachMark` in the "iPad storage" card (`src/app/settings/sections/Sync.tsx`), but its card style
  (`src/app/pwa/installHint.module.css` `.card`) is `position: fixed`, top right, at `--z-toast` and 440 px wide, so
  in a Safari tab it floats over the Sync card and takes the taps meant for "Sign out" until it is closed. Follow-up
  (UI, Opus or Neon): an inline variant for the Settings mount. `e2e/b11w-sync-sign-in.spec.ts` (S7) dismisses it
  until then. Found by the train 9 pre-flight. At 320 pt with the docked Can't-save banner, the banner covers the
  mark's "Remind later" and "Don't show again" at 100 to 200 % text; Close stays usable at 100 and 150 %, but at
  200 % it is above the viewport (y −421), so no control in the mark can be tapped while the banner shows (D4d
  re-check A, probe P2).
```

#### New entries

R1, only if no guard is added before the merge:

```text
- (D4d, tests) Since D4d fix round A, Settings over the editor docks the safety banner at the bottom and reserves its
  band (`[data-settings-presentation]` in `src/app/status/StatusHost.module.css`), but no test covers it: with the
  file restored from before the round, the band case and `e2e/d4b-library.spec.ts` stay green while the banner
  returns to the top and covers Settings content (at 1180×820 the "Sync & storage" heading and "Turn on sync"; at
  320×800 Import, Export and Version history, more at 200 % text) (D4d re-check A, R1, probe P3). Fix: a case at
  1180×820 and 320×800 with 100 and 200 % text that asserts the docked host, a set `--nen-status-band`, the last
  control clear at maximum scroll and a settled Tab walk, and fails with the rule reverted.
```

R2, only if it is not fixed:

```text
- (D4d, tests) `e2e/d4d-geometry.spec.ts:1022–1029` (the B8 banner case) checks the audio player and the Zoom Box
  against the banner, but in that state neither exists (the case raises the mic banner through
  `audio.recordToggle`, which also closes an open player), so both asserts pass on a missing element; and the Zoom
  Box is a top bar (`src/app/editor/inkExtras/ZoomBoxPane.module.css:1–14`), so the 1180 check (`:1033–1054`) cannot
  meet the banner. The layout is right: a player opened from More → Recordings while the banner shows sits 8 pt
  above it at 320, 820 and 1180 pt (D4d re-check A, R2, probes P1a–P1c). Fix: open the player inside the loop and
  assert a gap of at least 8 pt; drop or reword the Zoom Box check.
```

(d), replacing my §5 entry (d):

```text
- (B14, D4b) Compact Settings at 320 pt overflows sideways: "Request protection" spans x 166–332 at 100 % text (to
  438 at 150 %), and its `.card` (`overflow: hidden`, right edge 304) clips it to "Request protectic"; at 200 %
  "Check for updates" spans x 33–331, and the install coach mark's "Don't show again" starts at x 15, inside the
  20 pt edge band. Measured before Q2 padded `.stackBody` with `--size-edge-band`, so re-measure on train 12; cause
  unverified. `e2e/d4b-library.spec.ts:882` checks these controls only vertically (D4d review probe G3; D4d re-check
  A, probe P5).
```

(e), optional, drawer motion (as in my §5, with the lines at `c8bed0f`):

```text
- (D4) The Library drawer opens and closes without motion (`src/app/library/Library.module.css:572–592`,
  `.drawerScrim` and `.drawerScrim .sidebar`), although `docs/design/README.md:26` and `docs/design/components.md:189`
  describe a slide. Add one with a reduced-motion fallback, and sample it mid-move in the README §8 E2E (D4d review
  nit 6).
```

Optional, the Settings sheet's nav at large text:

```text
- (D4b, D4d) With the docked banner, the regular-width Settings sheet's lower nav rows sit partly under it at 150 and
  200 % text (at 1180×820 over the Library: About, then Help and About; over the editor: Help and About, then Sync &
  storage, Handwriting search, Help and About; at 820×1180 over the editor, Help and About at 200 %). No row is
  wholly hidden, so WCAG 2.4.11 is met; the nav could reserve the band as well (D4d re-check A, probe P4).
```

My §5 entries (a), (c) and (f) are no longer needed (findings 2, 3, 1 and 4 are fixed), and (b) is fixed (R1 above
covers its guard). Not D4d, for the KI owner: lines 845–848, (T9a, D4b) portrait status host, still describe the host
fixed at 84 px, which D4b docks at the bottom of the Library (`src/app/status/StatusHost.module.css:21–25`).

### Unverified

- Real iPad (all **unverified**): the home-indicator safe-area inset in the band, Dynamic Type sizes, WebKit's
  focus-scroll timing on device (the race mutant models it with a forced smooth scroll), and the reduced-transparency
  media cascade.
- The probes ran on Chromium only; the mutants too, except S-M6 (also webkit-landscape). The queued run is the
  builder's, read from its log.
- "Request protection", "Check for updates" and "Don't show again" at 320 pt were not re-measured on train 12 after
  Q2's padding; the causes in entry (d) are not identified.
- Entry (b) with the update banner (P3 used Can't-save), and the band's lag on a rotation.
