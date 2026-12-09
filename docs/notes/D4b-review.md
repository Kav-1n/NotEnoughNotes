VERDICT: FIX NEEDED

# D4b review: Library shell, flush full-height sidebar and docked Library banner

- **Reviewer:** claude-opus-5-5 (Antigravity), Orca task `task_675c86f922c0`, 2026-12-09 (UTC).
- **Spec:** `docs/task-specs/reviews/D4b-review.md` in the coordinator's project docs, read in full.
- **Head reviewed:** `7d0a11f` on `Kav-1n/d4b-library` (07:52:54Z, `docs(notes): add D4b hand-off note`). Code commits:
  `e1fb89f` (06:43:47Z, the five CSS modules) and `d897c0b` (06:47:19Z, `e2e/d4b-library.spec.ts`, 542 lines, 7 tests).
  Base `9a13438` (`docs(notes): record D4a post-CP-19 gate, main merge, and verification results`).
- **Merge bases:** `git merge-base HEAD Kav-1n/train-10` = `9a13438`, as expected. With main
  (`Kav1n/feat-notenoughnotes-ipad-app`) it is `6091088`.
- **`git status --short` at the start:** empty. It was also empty at 08:49, 08:58, 09:07, 09:19 and 09:25.
- **Diff:** `git diff --stat 9a13438...HEAD` gives 7 files changed, 765 insertions(+), 21 deletions(-).
- **Side effects:** my light runs rebuilt the worktree's git-ignored `dist/`, `dist-e2e/` and `test-results/` from HEAD,
  as "Checks to run" prescribes; nothing tracked changed. Probes, mutants and the fix proof ran only in
  `/tmp/nen-d4br/tree` (`git archive HEAD` plus hard-linked `node_modules`), deleted when I finished.
- **Counts:** 0 blockers, 1 major, 8 minors, 7 nits, plus one out-of-scope token observation (not counted).

## Verdict in brief

D4b does what the brief asks, in CSS only and inside its allowed paths. The pinned sidebar is flush, square, unshadowed
and full height with a 1px divider (2px in high contrast, through both branches). The drawer is unchanged, the
SmartViews token names resolve, and the pressed menu shortcut now passes 4.5:1. The Library banner docks at the bottom,
clear of the header, the pinned sidebar and the open drawer at every width, theme and engine I probed. The suite means
something: every expected-fail row of the failure-proof table failed at its own assertion.

One major remains. The docked banner covers the bottom 86–154 pt of the Library, but the main column reserves only
40 pt. Keyboard focus lands entirely under the banner at 820 and 1180, and at 320 the last card never scrolls clear. A
two-rule CSS fix inside D4b's paths is proven below (issue 1).

## Issues (most severe first)

### 1. Major: the docked banner hides focused controls and the Library's last row (WCAG 2.4.11, item 4 (c))

- **Where:**
  - `src/app/status/StatusHost.module.css:21–25` docks the host 24 pt above the bottom whenever the Library is mounted.
  - `src/app/library/Library.module.css:22` still ends `.main` with `calc(var(--size-bottom-safe-min) +
    var(--space-4))` = 40 pt.
  - Nothing sets `scroll-padding`, and the root element is the scroller.
- **What is wrong:**
  - The banner is 62 pt tall at 820–1366 (74 at 507, 130 at 320), so it covers the bottom 86–154 pt of the viewport.
  - Controls in that band are covered at scroll top, and the last row never scrolls fully clear of it.
  - Tab scrolls a control into the band, where it stays hidden.
  - The "updated in another tab" banner has no dismiss (brief :137), so that cover lasts while the other tab is open.
    The update banner offers only "Later".
- **Repro:** probe P3, Chromium and WebKit, with the update banner shown (`window.__nen.pwa.needRefresh()`), `#/`
  holding 40 notebooks and `#/trash` holding 12 trashed ones.
  - Focus entirely hidden (overlap 1.0):
    - 820×1180 `#/trash`: "Restore Probe 12" [585,1105.9,87,44];
    - 1180×820 `#/`: the card links "Probe 33, 1 page" and "Probe 34, 1 page" [519 and 741,750.9,144,44] (WebKit:
      Probe 34 and 35);
    - 1180×820 `#/trash`: "Restore Probe 08" [945,741.3,87,44].
  - At maximum scroll, with the banner topmost at the control's centre:
    - 820 `#/`: "Options for Probe 16" (0.94 covered; WebKit Probe 17, 0.92);
    - 820 Trash: "Restore" (0.75) and "Delete now" (0.50);
    - 1180 `#/`: the last row's options button (0.94);
    - 1180 Trash: "Restore" (0.76); "Delete now" is 0.18 covered but still hit at its centre.
  - An open card menu at 1180×820: "Move to Trash" is 0.04 covered.
  - P3b, 320×800 with three notebooks (Chromium):
    - at scroll top, "Probe Gamma, 1 page" and "Options for Probe Gamma" are entirely under the banner (banner topmost);
    - at maximum scroll (`scrollTop` 879), "Probe Alpha, 1 page" and "Options for Probe Alpha" are still entirely
      covered, so the last card has no pointer path while the banner shows;
    - Tab reaches "Probe Alpha, 1 page" [29,685.2,218,44] with focus entirely hidden;
    - 507×1180 does not scroll and is clear.
  - [APP-1] (`e2e/d4b-library.spec.ts:477–541`) reads only header controls, so the suite stays green.
- **Why major, not blocker:** a keyboard path always exists (Tab and Enter, focus hidden), and pointer users can hide
  the update banner with "Later". But the cover of primary controls (cards, Restore, Delete now) lasts at covered widths
  while a banner shows, and 2.4.11 fails.
- **Suggested fix** (CSS only, inside D4b's allowed paths; proven in `/tmp`). The host renders only while a banner is
  active (`src/app/status/StatusHost.tsx:71–75`), so it can reserve its own band. Append to `StatusHost.module.css`:

  ```css
  :root:has(.host):has([data-base-outlet] :global(#main-content)) {
    scroll-padding-block-end: calc(var(--size-bottom-safe-min) + 62px + var(--space-4));
  }

  :root:has(.host) :global(#main-content) {
    padding-block-end: calc(var(--size-bottom-safe-min) + 62px + var(--space-4));
  }
  ```

  - Proof: with these two rules, P3 found 0 covered controls, 0 hidden focus and a clear card menu at 820×1180 and
    1180×820 in both engines. Main padding and scroll padding both computed 102 px. `#main-content` exists only in the
    Library (`src/app/library/index.tsx:1257`).
  - Size the band to the banner at each width (24 + banner + 16): 102 pt where it is 62 tall, 114 where it is 74 and
    170 where it is 130. Use the host's own offset (`max(env(safe-area-inset-bottom), var(--size-bottom-safe-min))`)
    rather than 24, so the iPad's home indicator is counted.
  - Better: publish the measured height from a ResizeObserver in `StatusHost.tsx`, as `--nen-editor-bottom-clearance`
    does for the toast. That is a TSX change, so it belongs to T10a or D4d.
  - `scroll-padding` is WCAG technique C43.
  - Add an [APP-1] test that tabs through the grid and Trash with a banner shown and checks the last row at maximum
    scroll.

### 2. Minor: [SET-1] never drives `prefers-contrast: more`, the only high-contrast branch an iPad runs

- **Where:** `e2e/d4b-library.spec.ts:388–407` sets only `data-contrast="more"`. The media rule is
  `src/app/library/Library.module.css:773–777`.
- **What is wrong:** `src/app/theme/applyTheme.ts:7` never sets `data-contrast` (it is reserved for B15's bridge). On an
  iPad the media query is therefore the live branch, and deleting it keeps the suite green.
- **Repro:** failure-proof row 9 (delete `:773–777`, build B2): [SET-1] passed. The rule itself works (P6): 2px
  rgb(17,17,20) in light and rgb(244,244,246) in dark, in Chromium and WebKit.
- **Suggested fix:** add a `page.emulateMedia({ contrast: 'more' })` pass to [SET-1] that reads the same divider width
  and colour. Playwright 1.65.2 types the option, and both engines honoured it in P6.

### 3. Minor: [APP-1] reads only header controls, so the sidebar clearance and the dock position are untested

- **Where:** `e2e/d4b-library.spec.ts:496–537` collects controls under `[data-base-outlet] header` only. The rules are
  `src/app/status/StatusHost.module.css:24` and `:27–34`.
- **What is wrong:** two mutants stay green:
  - row 16 deletes `:27–34`;
  - my O3 (`:24` → `inset-block-end: 40vh`) floats the banner over the middle of the content.
- Without `:27–34` the host spans the full width, so the banner (680 pt wide, centred) spans x 172–852 at 1024. It then
  meets "Turn on sync" (x 20–248) once the nav is scrolled to its end. That is arithmetic from the P1 rects
  (**unverified**).
- **Suggested fix:**
  - extend [APP-1] to the pinned sidebar at 1024 and 1366 and to the open drawer at 820 (no control has the status host
    topmost);
  - assert the host's bottom gap (`innerHeight - rect.bottom` = 24);
  - issue 1's new test covers the main column.

### 4. Minor: [LIB-1] does not read the start edge, the nav's top padding or the drawer's surface

- **Where:** `e2e/d4b-library.spec.ts:203–217` (pinned) and `:222–253` (drawer). The rules are
  `Library.module.css:427`, `:454` and `.drawerScrim .sidebar` (`:576–588`).
- **What is wrong:** three mutants stay green:
  - row 3: `:427` → `margin: 0 0 0 var(--size-edge-band)`;
  - row 5: `:454` → `padding-block-start: var(--space-4)`, which puts the lockup back under the window controls;
  - my O2: the drawer background → `transparent`. The drawer test reads only the radius.
- **Suggested fix:** assert `left === 0` beside `top`, and the nav's `padding-block-start === '52px'` (or the lockup's
  top ≥ 52 = 44 + 8). Check the drawer's background, border and shadow against their tokens.

### 5. Minor: [LIB-5] does not read `.hint` or `.error`

- **Where:** `e2e/d4b-library.spec.ts:293–375`; the rules are `SmartViews.module.css:151` (`.hint`) and `:157`
  (`.error`).
- **What is wrong:** reverting either declaration to the undefined `--text-footnote` keeps the suite green (rows 12b and
  12c, builds B5 and B6).
- **Repro:** P8 shows the check could fail: `.error` computes 13px under a 17px parent, so a reverted size would inherit
  17px.
- **Suggested fix:** read both in the smart-view dialog. `.error` shows when the custom range ends before it starts, as
  P8 did.

### 6. Minor: no test covers the pressed menu shortcut or the install hint's shadow

- **Where:** `src/ui/overlays/Overlays.module.css:324` and `src/app/pwa/installHint.module.css:18`.
- **What is wrong:** rows 17 and 18 are gaps by reading. `e2e/` has no `menuShortcut`, `aria-keyshortcuts` or
  install-hint shadow check. Both rules behave (P6 and P7).
- **Suggested fix:**
  - a Chromium-only CDP `CSS.forcePseudoState` check on the editor's More menu ("Open radial palette", shortcut "R"),
    as P7 did;
  - a computed `box-shadow` check of the install hint against `var(--shadow-lg)`.
  - D4d may take both.

### 7. Minor: at 320 the toast covers the banner's second line; at 820 and 1180 they overlap by 10 pt

- **Where:** `src/ui/overlays/Overlays.module.css:383–386` puts the toast's bottom at 24 + 44 + 8 = 76 pt.
  `src/app/status/StatusHost.module.css:21–25` puts the banner's bottom at 24 pt, 62–130 pt tall.
- **What is wrong:**
  - With both shown, the toast's lower 10 pt overlaps the banner's top at 820 and 1180, with no text covered.
  - At 320 the toast [20,672,280,51.8] covers the banner's second text line.
  - No control is covered, and the toast leaves after about 3.5 s, so the overlap is transient.
- **Repro:** probe P2 (the Trash-restore toast plus the update banner), both engines.
- **Suggested fix:** T10a's `NotificationsRegion` wraps both (`src/ui/overlays/NotificationsRegion.tsx:111`, `:145` on
  `Kav-1n/t10a-toasts`). Let it stack the toast above the banner band, for instance with issue 1's band variable.

### 8. Minor: over the Library, the banner covers the end of the Settings sync pane until it is scrolled

- **Where:** `StatusHost.module.css:22` still matches while Settings opens as a sheet over the Library. The sheet's
  scroller (`src/app/settings/Settings.module.css:144`, `.detailBody`) reserves no band.
- **What is wrong:**
  - At 820×1180 `#/settings/sync`, "Check for updates" is 84 % covered, with the banner topmost at its centre, at the
    top of the detail body.
  - At 1180×820, "Request protection" is 30 % covered.
  - Scrolling the pane clears both. `#/settings` and the 320 stack are clear.
- **Repro:** probe P4, both engines.
- **Suggested fix:** reserve the same band at the end of `.detailBody` while a banner shows (T10a or D4d).

### 9. Minor: `.drawerScrim .sidebarNav` now duplicates `.sidebarNav` and can drift

- **Where:** `src/app/library/Library.module.css:590–595` repeats `:453–456` line for line.
- **What is wrong:** D4b gave `.sidebarNav` the drawer's padding for both states (Ruling 13), so the older drawer rule
  is redundant. A later edit to one copy would change one state only, which Ruling 13 rules out.
- **Repro:** P5 measured the nav padding "52px 20px 24px 20px" pinned at 1366, 1180 and 1024 and in the drawer at 820
  and 320.
- **Suggested fix:** delete `:590–595`; the drawer then takes `:453–456`.

### 10. Nit: 31 prose lines of the note exceed 120 characters

`docs/notes/D4b.md` lines 11, 12, 14–16, 23, 29, 55, 59–62, 66, 76, 81–83, 102, 117, 121, 133, 134, 139, 143, 147–152
and 175 (counted with `LC_ALL=C.UTF-8 awk 'length>120 && !/^\|/'`). Wrap them.

### 11. Nit: the comment at `src/app/status/StatusHost.module.css:27` is 128 characters

Shorten it, for example to `/* Pinned: centre banners over the main column, clear of the sidebar footer. */`.

### 12. Nit: the test title at `e2e/d4b-library.spec.ts:432` is 137 characters

Prettier keeps long strings, so wrap the arguments or shorten the title.

### 13. Nit, for the coordinator: the ruling's lockup figure

Ruling 13 (`docs/task-specs/D4a.md:291–293`) and `docs/task-specs/D4b.md:74–75` say the lockup sits "about 52 pt lower"
than approved. That is the new padding, not the offset. P5 measured +35 to +36 pt (the mark at 52.3 against 16.5–17 in
the approved shot), so both should say "about 35 pt". The note (:59) already gives the right +35.0 pt.

### 14. Nit: [LIB-5] hard-codes two token values

`e2e/d4b-library.spec.ts:349` expects `'500'` and `:374` expects `'0.175s'`. Resolve `var(--font-weight-medium)` and
`var(--motion-micro-duration)` as the other checks do, so a token change cannot break the test or hide a regression.

### 15. Nit: the note's feature-to-test table credits unit tests that do not test D4b

`docs/notes/D4b.md:154–162` lists `src/design/cssVars.test.ts`, `src/design/frozenPalette.test.ts` and
`scripts/tokens.test.ts` as unit coverage. None reads D4b's rules; `cssVars.test.ts` still allowlists the old names
(`:39–45`) until D4d. Say "none (CSS only)".

### 16. Nit: the "(U1, Q2)" disposition reads as a D4b fix

`docs/notes/D4b.md:82` says "Fixed". The behaviour is right (`.shots/D4b/toast-{320,507}.png`), but the rule is B8's
`031c967`, untouched by D4b. Write "fixed by B8 `031c967`, verified in D4b".

### Out of scope: high-contrast tokens lose to the system-dark block (D4a tokens; not counted)

- In `src/design/tokens.css`, the `@media (prefers-contrast: more)` block (:641–655, `:root`, `[data-theme='light']`,
  `[data-theme='dark']`, specificity 0,1,0) loses to `@media (prefers-color-scheme: dark)` with
  `:root:not([data-theme='light'])` (:343–417, specificity 0,2,0). The dark block sets the same properties (:354–403).
- Effect under system dark plus Increase Contrast: `--border-subtle` stays rgb(46,46,54) and the drawer border stays 1px
  rgb(50,50,60). `--border-control`, `--text-secondary`, `--focus-ring` and the glass tokens also keep their dark
  values. Reproduced in Chromium and WebKit (P6).
- The reduced-transparency block (:619–629) has the same specificity against the same dark block, so it probably shares
  the flaw (**unverified** at runtime).
- D4b's own divider uses `--glass-hc-border` directly and is unaffected.
- Owner: D4d or a token round. Fix by raising the HC and RT selectors (for example
  `:root:not([data-theme='light']), :root`) or moving them into the same media scope.

## Runs

### Gate runs (the coordinator's tickets; head `d897c0b`, code identical to `7d0a11f`)

| Ticket | Log (`~/.local/state/NotEnoughNotes/ci-logs/`) | Command | Exit and tail |
|---|---|---|---|
| 14 | `d4b-library-20261209-065857.log`, slot from 07:01:44 | `npm run ci` chain (`format:check && lint && …`) | All 11 pre-E2E stages passed (tokens 320/320; coverage on 368 files, 4358 passed, 1 skipped; bundle as below). E2E aborted: `Error: http://localhost:5911/ is already used, make sure that nothing is running on the port/url …` |
| 20 | `d4b-library-20261209-072627.log`, slot from 07:34:35 | `timeout 7200 npx playwright test --project=chromium-landscape` | `Running 339 tests using 2 workers` … `1 failed` (`gestures-keyboard.spec.ts:208:1`, item 14), `16 skipped`, `322 passed (16.2m)` |

The logs print no head. Both slots began after `d897c0b` (06:47:19Z) and before `7d0a11f` (07:52:54Z), which adds only
the note. Ticket 20 passed the note's seven specs unedited: `library-layout` 3, `library-core` 18, `b9b-smart-views` 2,
`shell` 6, `pwa-shell` 17, `u1-a11y-and-shell` 13 and `u1-geometry` 5.

### My light runs (HEAD `7d0a11f`, one at a time, under `nice -n 10` and `timeout`, port 5911)

`$A`, `$O` and `$P` are the spec's definitions.

| Command | Exit | Output tail |
|---|---|---|
| `git log --oneline -1; git status --short; git merge-base HEAD Kav-1n/train-10` | 0 | `7d0a11f docs(notes): add D4b hand-off note`; empty; `9a13438…` |
| `git log --format='%h %cI %s' 9a13438..HEAD; git diff --stat 9a13438...HEAD` | 0 | `7d0a11f`, `d897c0b`, `e1fb89f` (times above); `7 files changed, 765 insertions(+), 21 deletions(-)` |
| `git diff --name-only 9a13438...HEAD \| grep -vxE "$A"` | 1 | nothing |
| `git diff --numstat --diff-filter=MDR 9a13438...HEAD -- e2e/` | 0 | nothing |
| `git grep -nE -e "$O" -- src/app src/ui/overlays src/ui/brand` | 1 | nothing (under all of `src/`, only `src/design/cssVars.test.ts:39–45`) |
| `git grep -n -e 'glass-inner-highlight' -- src/app src/ui/overlays src/ui/brand` | 1 | nothing |
| `grep -nE -e 'test\.(skip\|fixme\|only)' -e '@layout' e2e/d4b-library.spec.ts` | 1 | nothing |
| `check-changed.sh -b 9a13438` | 0 | `check-changed: PASS` (7 files; Prettier, ESLint, 4 tsc projects; "No affected test files found") |
| `npx vitest run --maxWorkers=2 src/design` | 0 | `Test Files 2 passed (2)`, `Tests 2 passed (2)` (`cssVars.test.ts` unedited) |
| `npm run build && npm run check:bundle` | 0 | `precache 388 entries (10126.86 KiB)`; library 192.8 KB ≤ 200, editor 223.4 KB ≤ 250, precache 9.89 MB with 383 files ≤ 12 MB: PASS |
| `grep -o ':root:has([^{]*' dist/assets/*.css` | 0 | `:root:has([data-base-outlet] #main-content) ._host_ux2ik_1` and `:root:has([data-base-outlet] [data-sidebar=pinned]) ._host_ux2ik_1` |
| `npm run build:e2e` | 0 | `precache 408 entries (10165.75 KiB)` |
| `ss -ltnp \| grep -w 5911` before every Playwright command | 1 | nothing |
| `$P e2e/d4b-library.spec.ts` (chromium-landscape) | 0 | `7 passed (38.3s)` |
| `npx playwright test e2e/d4b-library.spec.ts --project webkit-landscape --workers=2` | 0 | `7 passed (1.1m)` |
| `D4_SHOTS=review-d4b $P e2e/d4-shots.spec.ts` | – | not run: no shot was disputed, and the probes measured item 4 directly |
| `git merge-tree --write-tree --name-only <branch> Kav-1n/d4b-library` × 4 (09:19:36) | 0 each | a tree id only (composition table) |
| Probes P1–P9, `/tmp` probe config, chromium-landscape | 0 | `9 passed (1.2m)`; P7 re-run `1 passed (17.7s)` |
| Probes P1–P9, webkit-landscape | 0 | `8 passed, 1 skipped (2.1m)` (P7 needs CDP); P3 re-run with the banner re-shown after each navigation `1 passed (56.2s)` |
| Probe P3b, chromium-landscape | 0 | `1 passed (9.6s)` |
| Probe P10 (200 % text), chromium-landscape | 0 | `1 passed (14.1s)`; the first attempt failed on the probe's own dialog selector, not on the app, and was fixed |
| Failure proofs: control, chromium-landscape, `--retries=0` | 0 | `7 passed (1.2m)` |
| Failure proofs: builds B1–B8, then O3 alone | 1 or 0 | as the failure-proof table; every build ended `restore OK` (`diff -r` of `src` and `e2e` empty); final unmutated builds rc=0 |
| Fix proof for issue 1: P3 on chromium-landscape, then webkit-landscape | 0 | `1 passed (25.8s)`, `1 passed (51.6s)`; then `restore OK` and an unmutated rebuild |

## Tables

### Banner table (item 4 (a), probe P1)

Every size gave identical results in light and dark. Chromium and WebKit agree, except which 320 card is covered. The
host's bottom gap is 24 and its z-index 70 everywhere, and `expectGeometryPass`-style errors are none. "Checked /
covered" counts controls whose centre has the status host topmost.

| Size | Theme | Engine | Host rect [x,y,w,h] | Banner left x | Header | Pinned sidebar or open drawer | Main column (scroll top) | Result |
|---|---|---|---|---|---|---|---|---|
| 1366×1024 | light, dark | Chromium, WebKit | [308,938,1038,62] | 487 | 3 / 0 | sidebar 9 / 0 | 9 / 0 | OK |
| 1180×820 | light, dark | Chromium, WebKit | [288,734,872,62] | 384 | 3 / 0 | sidebar 9 / 0 | 9 / 0 | OK |
| 1024×1366 | light, dark | Chromium, WebKit | [288,1280,716,62] | 306 | 3 / 0 | sidebar 9 / 0 | 9 / 0 | OK |
| 820×1180 | light, dark | Chromium, WebKit | [20,1094,780,62] | 70 | 3 / 0 | drawer 10 / 0 (geometric partials "Turn on sync" 0.18, "Settings" 0.8; the drawer scrim is topmost at the banner's centre) | 10 / 0 | OK here; focus and scroll fail (issue 1) |
| 507×1180 | light, dark | Chromium, WebKit | [20,1082,467,74] | fills the host | 3 / 0 | drawer: 0 covered (geometric partials "Turn on sync" 0.5, "Settings" 1.0; a drawer button is topmost, z 80 > 70) | 7 / 0 | OK |
| 320×800 | light, dark | Chromium, WebKit | [20,646,280,130] | fills the host | 3 / 0 | drawer: 0 covered (partials 1.0 and 1.0; a drawer button is topmost) | 7 / 2: "Probe Gamma, 1 page" and its options button (WebKit: Probe Beta), banner topmost | DEFECT (issue 1) |

### Probe table

| Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|
| Banner docks at the bottom over the Library | P1, 6 sizes × 2 themes × 2 engines | 24 pt gap; start 288 (1024–1365) or 308 (≥ 1366) pinned, 20 otherwise | as expected everywhere; z 70 | OK |
| Banner never over the header | P1 | 0 covered | 0 of 3 at every size | OK |
| Banner never over the pinned sidebar | P1 at 1024, 1180, 1366 | 0 covered | 0 of 9, footer included | OK |
| Banner never over the open drawer | P1 at 820, 507, 320 | the drawer (z 80) above the banner | geometric partials only; a drawer element or the scrim is topmost | OK |
| Main column clear at scroll top | P1 | 0 covered | 0 at 507–1366; 2 at 320 | DEFECT (issue 1) |
| Focus never entirely hidden (2.4.11) | P3 at 820×1180 and 1180×820, `#/` and `#/trash`; P3b at 320×800 | none hidden | 3 entirely hidden at 820 and 1180, 1 at 320 | DEFECT (issue 1) |
| Last row reachable by pointer | P3 and P3b, maximum scroll | banner clear of the last row | covered 0.75–0.94 with the banner topmost (820, 1180); the 320 last card covered 1.0 | DEFECT (issue 1) |
| Open card menu clear | P3 at 1180×820 | clear | "Move to Trash" 0.04 covered | DEFECT (issue 1) |
| Toast with banner | P2, Trash-restore toast | toast never covers the banner's text or action | 10 pt overlap at 820 and 1180, no text; at 320 covers the second text line; action clear; toast lives about 3.5 s | DEFECT, minor (issue 7) |
| Settings over the Library | P4, `#/settings/sync` at 820×1180 and 1180×820; `#/settings`; 320 stack | sheet controls clear | "Check for updates" 0.84 covered, banner topmost (820); "Request protection" 0.3 (1180); the rest clear | DEFECT, minor (issue 8) |
| Editor banner unchanged | P4 against a `9a13438` build | top 84 (104 at 320), inset 20 | identical | OK |
| `:has()` survives the build | `grep -o ':root:has([^{]*' dist/assets/*.css` | both selectors | both present | OK |
| Lockup clears the 72×44 window controls; both states equal | P5 pinned at 1366, 1180, 1024; drawer at 820, 320 | ≥ 8 pt below the rect; one padding | nav padding `52px 20px 24px 20px` everywhere; mark top 52.3 pinned (40×40), 58 in the drawer (32×32, a pre-existing size); first control at 162.6 and 166 | OK |
| Lockup offset against approved | P5 against the approved shot (mark at 16.5–17) | 35–36 pt | +35 to +36 pt; 16 pt higher than D4a | OK (figure nit, issue 13) |
| HC divider, media query | P6, `emulateMedia({ contrast: 'more' })` | 2px `--glass-hc-border` | 2px rgb(17,17,20) light, rgb(244,244,246) dark, both engines | OK (untested, issue 2) |
| HC divider, attribute | [SET-1] and P6 | 2px `--glass-hc-border` | as expected | OK |
| Divider without a preference | P6 | 1px `--border-subtle` | as expected | OK |
| Forced colours | P6, Chromium `forcedColors: 'active'` | divider stays visible | 1px black (light) and white (dark) | OK |
| installHint shadow | P6: base, HC attribute, HC media and RT, light and dark | `--shadow-lg` only | `--shadow-lg` in all eight | OK (untested, issue 6) |
| Pressed shortcut | P7, CDP `CSS.forcePseudoState(['active'])` on "Open radial palette" (shortcut "R") | ≥ 4.5:1 | light rgb(78,84,92) on rgb(225,230,234) = 6.08; dark rgb(184,187,196) on rgb(54,54,66) = 6.21 | OK (untested, issue 6) |
| Focus rings in the sidebar | P8: first and last controls, first and last nav links, last row after scrolling the nav | ≥ 3:1, not clipped by `overflow: hidden` | 2px (WebKit 2.5px) rgb(113,81,184) at offset 2 plus a halo; never clipped | OK |
| `.error` size | P8, smart-view dialog with a reversed range | 13px (`--text-footnote-size`) | 13px under a 17px parent | OK |
| Row transition | P8, the current smart-view row | `--motion-micro-duration` and `--motion-micro-ease` | `0.175s` with `linear(…)`; the base `.navLink` (`Library.module.css:487–503`) has no transition | OK |
| SmartViews at 200 % root text | P10, smart-view dialog at 1180×820, 820×1180 and 320×800, first with the hint, then with a reversed range | nothing truncated | root 32 px; no text clipped, ellipsized or outside the dialog in either state; no sideways scroll (598 / 598, 278 / 278); `.hint`, `.error` and the match count 26 px, group labels 28 px; the dialog fits each viewport (bottom 767 of 820, 776 of 800) | OK |
| axe where the suite does not scan | P9: banner at 820 and 1180 in light and dark, open drawer, smart-view dialog, HC media plus banner, HC attribute plus media plus banner | 0 violations | 12 scans clean in each engine | OK |
| HC tokens under system dark | P6, system dark plus `contrast: 'more'` | HC tokens apply | `--border-subtle` stays rgb(46,46,54); drawer border 1px rgb(50,50,60) | DEFECT, out of scope (D4a tokens) |

### Contrast table (items 5–7 and 11)

Computed from the token hexes (WCAG 2.2 relative luminance). The pressed pair was also read in Chromium (P7), and the
rings and dividers in both engines (P6, P8). All figures match the spec's.

| Pair, and what renders it | Light | Dark | Needed | Result |
|---|---|---|---|---|
| `.menuShortcut` normal: `--text-tertiary` on the menu surface (`Overlays.module.css:317–320`) | 5.33 | 5.62 | 4.5 | OK |
| `.menuShortcut` on a hovered row | 4.78 | 4.79 | 4.5 | OK |
| `.menuShortcut` on a pressed row, before D4b (`--text-tertiary`) | 4.35 | 4.13 | 4.5 | failed; fixed |
| `.menuShortcut` on a pressed row, after D4b (`--text-secondary`, `:323–326`) | 6.08 | 6.21 | 4.5 | OK |
| `.menuItemActive .menuShortcut` (`--text-secondary` on the active row) | 6.19 | 7.52 | 4.5 | OK |
| Date field boundary `--border-control` on the sheet surface (`SmartViews.module.css:139`) | 3.39 | 3.68 | 3.0 | OK (Ruling 16) |
| `.hint` text on the sheet surface (`:151`) | 7.45 | 8.45 | 4.5 | OK |
| `.error` text on the sheet surface (`:157`) | 6.50 | 6.47 | 4.5 | OK |
| Filter pill text on its fill (`:205`) | 6.68 | 7.42 | 4.5 | OK |
| Focus ring `--focus-ring` on `--glass-bg` | 5.73 | 7.57 | 3.0 | OK |
| Focus ring `--focus-ring` on `--bg-app` | 5.63 | 8.88 | 3.0 | OK |
| Pinned divider `--border-subtle` against the sidebar / the main column (decorative, D4b.md:76–78) | 1.18 / 1.21 | 1.41 / 1.21 | none | not a finding |
| HC divider `--glass-hc-border` against the sidebar | 18.04 | 17.31 | 3.0 | OK |
| HC focus ring `--focus-ring-hc` | 7.67 | 11.84 | 3.0 | OK |

### Shot table (item 9)

The author's 11 PNGs in `.shots/D4/after-d4b/` (06:54–06:55), compared with D4a's `after-d4a-cp19/` in the
`d4a-tokens` worktree and with the approved shots in `ui-directions/.shots/D4/tldraw-ink-lavender/`. The two toast shots
are in `.shots/D4b/`. I viewed every image.

| Pair | Expected changes seen | Regressions | Result |
|---|---|---|---|
| `editor-dark-1180x820` | none expected; md5-identical to `after-d4a-cp19` | none | OK |
| `editor-light-1180x820` | none expected; md5-identical | none | OK |
| `editor-light-320x800` | none expected; md5-identical | none | OK |
| `tool-options-light-1180x820` | none expected; md5-identical | none | OK |
| `library-light-1180x820` | flush square panel, hairline divider, mark at 52 (16 pt higher than D4a, about 35 pt lower than approved); the sync button is now fully visible (D4a clipped it) | none | OK |
| `library-dark-1180x820` | same changes in dark; text legible; sync button visible | none | OK |
| `library-light-1024x768` | flush panel; the footer sits below the fold inside the scrolling nav | none | OK |
| `library-light-820x1180` | drawer layout unchanged; only the card order differs (ruled, D4a review nit 9) | none | OK |
| `library-drawer-light-820x1180` | same as D4a (drawer unchanged) | none | OK |
| `sheet-light-1180x820` | only the background sidebar is flush | none | OK |
| `sheet-dark-1180x820` | only the background sidebar is flush | none | OK |
| `.shots/D4b/toast-320.png` | toast 280 pt wide (87.5 % of the viewport), two lines | none | OK |
| `.shots/D4b/toast-507.png` | toast 393 pt wide (77.7 %), one line | none | OK |

### Failure-proof table (item 10)

Runs in `/tmp/nen-d4br/tree`, chromium-landscape, `--retries=0`, each named test alone or grouped by build. A build
carried several mutants only where each targeted a different test. One exception: B3 carried O3 with row 2, and row 2
also fails [APP-1]'s geometry check (`:539`, `edge-band "Settings" [40.0,772.0,267.0,816.0]`). O3 was therefore
re-run alone at 09:26–09:27.

| # | Requirement | Mutation in `$T` | Build | Expected | Result | Failing assertion |
|---|---|---|---|---|---|---|
| 0 | Control | none | – | 7 pass | 7 passed (1.2m) | – |
| 1a | Square panel | `Library.module.css:430` → `var(--radius-xl)` | B1 | fail [LIB-1] pinned | FAIL | `:205` `borderRadius` toBe `'0px'` |
| 1b | Unshadowed panel | `:436` → `var(--shadow-md)` | B2 | fail [LIB-1] pinned | FAIL | `:206` `boxShadow` toBe `'none'` |
| 2 | Flush top, full height | `:427` → `margin: var(--size-edge-band)` | B3 | fail [LIB-1] pinned | FAIL | `:207` top ≤ 1, received 20 |
| 3 | Flush start edge | `:427` → `margin: 0 0 0 var(--size-edge-band)` | B4 | gap? | green: gap | none (minor, issue 4) |
| 4 | 1px divider | delete `:435` | B5 | fail [LIB-1] pinned | FAIL | `:209` `borderRightWidth` toBe `'1px'` |
| 5 | Lockup clears the window controls | `:454` → `padding-block-start: var(--space-4)` | B7 | gap? | green: gap | none; the lockup is no hit target (minor, issue 4) |
| 6 | Nav keeps the 20 pt band | `:456` → `padding-inline: var(--space-4)` | B6 | fail [LIB-1] pinned | FAIL | `:217` `expectGeometryPass` (`support/geometry.ts:402`): `edge-band "All notebooks" [16.0,162.6,271.0,206.6]` and five more |
| 7 | Drawer unchanged | `.drawerScrim .sidebar` gets `border-radius: var(--radius-xl)` | B1 | fail [LIB-1] drawer | FAIL | `:247` radius toBe `'0px'` |
| 8 | HC divider, attribute | delete `:779–781` | B1 | fail [SET-1] | FAIL | `:395` `borderRightWidth` toBe `'2px'` |
| 9 | HC divider, media query | delete `:773–777` | B2 | gap | green: gap | none (minor, issue 2) |
| 10 | Date field boundary | `SmartViews.module.css:139` → `var(--border-default)` | B1 | fail [LIB-5] | FAIL | `:335` `dateBorder` |
| 11a | Group label size | `:95` → `var(--text-subheadline)` | B2 | fail [LIB-5] | FAIL | `:348` `fontSize`; no pass by inheritance |
| 11b | Group label weight | `:96` → `var(--weight-medium)` | B3 | fail [LIB-5] | FAIL | `:349` expected `'500'`, received `'400'` |
| 12a | Footnote `.footerCount` | `:171` → `var(--text-footnote)` | B4 | fail [LIB-5] | FAIL | `:341` `footerCountSize`; no pass by inheritance |
| 12b | Footnote `.hint` | `:151` → `var(--text-footnote)` | B5 | gap | green: gap | none (minor, issue 5) |
| 12c | Footnote `.error` | `:157` → `var(--text-footnote)` | B6 | gap | green: gap | none (minor, issue 5) |
| 13 | Round pill | `:205` → `var(--radius-pill)` | B7 | fail [LIB-5] | FAIL | `:366` radius ≥ 999 |
| 14 | Row transition | `:47` → `var(--dur-fast) var(--ease-standard)` | B8 | fail [LIB-5] | FAIL | `:374` toBe `'0.175s'` |
| 15 | Banner docks at the bottom | delete `StatusHost.module.css:21–25` | B1 | fail [APP-1] at 820×1180 | FAIL | `:535` `header control "Open sidebar" covered by status host` |
| 16 | Banner clears the pinned sidebar | delete `:27–34` | B2 | gap | green: gap | none (minor, issue 3) |
| 17 | Pressed shortcut | delete `Overlays.module.css:324` | – | gap | gap, by reading | no test in `e2e/` reads `menuShortcut` (minor, issue 6) |
| 18 | installHint shadow | `installHint.module.css:18` → `var(--shadow-lg), var(--glass-inner-highlight)` | – | gap | gap, by reading | no test reads the install hint's shadow (minor, issue 6) |
| 19 | axe can fail | `.navLink` colour → `var(--border-control)` | B1 | fail [APP-1][SET-2] axe | FAIL | `:454` `[serious] color-contrast` on `a[href$="#/starred"] > span`, `#/recent` and `#/trash` |
| O1 | Menus keep no backdrop | `Overlays.module.css:122` and `:156` → `backdrop-filter: blur(8px)` | B3 | fail [LIB-2] | FAIL | `:275` expected `'none'`, received `'blur(8px)'` |
| O2 | Drawer surface | `.drawerScrim .sidebar` background → `transparent` | B2 | fail [LIB-1] drawer | green: gap | none; the drawer test reads only the radius (minor, issue 4) |
| O3 | Banner dock position | `StatusHost.module.css:24` → `inset-block-end: 40vh` | alone | fail [APP-1] | green: gap | none; `1 passed (7.9s)` (minor, issue 3) |

No expected-fail row stayed green, so no guard is a major. Every gap is graded minor: each is a secondary branch whose
behaviour the probes show correct.

### Composition table (item 13; re-run at 09:19:36 UTC)

| Branch | Head | Merge base | Conflicted files | Semantic seams | Resolution |
|---|---|---|---|---|---|
| `Kav-1n/train-10` | `0d364a2` | `9a13438` | none (rc 0, tree `0484e929…`) | none: no commit since `9a13438` touches D4b's five CSS files or the spec | none now; D4b enters train 11 (Ruling 9) |
| `Kav-1n/d4c-editor` | `fbe65d6` | `9a13438` | none (tree `2459166e…`) | none: D4c edits `src/ui/status/Status.module.css`, not StatusHost | none |
| `Kav-1n/t10a-toasts` | `11f15a7` (was `ccf1af2`; the new commits are docs and a 2-line e2e change) | `6091088` | none (tree `a63d1499…`) | wraps the banner host and the ToastPill in an unstyled `<section aria-label={t('a11y.notifications')}>` (`NotificationsRegion.tsx:111`, `:145`). The `.host` rules do not depend on the parent, and the section makes no containing block, so item 4 holds (by reading). Issues 1 and 7 meet here | none now; in train 11, keep D4b's `.host` rules and let T10a stack the toast above the banner band |
| main `Kav1n/feat-notenoughnotes-ipad-app` | `e55f9e2` (was `4e1413d`; the new commit is coordinator docs) | `6091088` | none (tree `0aae764d…`) | none | none |

### Bundle table (item 12; `npm run check:bundle` on HEAD)

| Chunk | D4a post-CP-19 | HEAD | Delta | Cap | Result |
|---|---|---|---|---|---|
| Library entry | 192.8 KB gz | 192.8 KB gz | +0.0 KB | 200 KB; delta at most 1.0 KB | PASS |
| Editor chunk | 223.4 KB gz | 223.4 KB gz | +0.0 KB | 250 KB | PASS |
| Precache | 9.89 MB, 383 files | 9.89 MB, 383 files | 0 | 12 MB | PASS |

## Focus items 1–14

1. **Scope and CI: OK.** Only the five CSS modules, the new spec and the note changed; the scope grep prints nothing.
   The missing per-branch full CI is not a finding. The gate's tickets 14 and 20 ran on `d897c0b`, and ticket 20 passed
   the seven specs unedited. My light runs pass on HEAD.
2. **Ruling 12: OK.** `--diff-filter=MDR` on `e2e/` prints nothing, matching the note's "None (0)". The new spec has no
   `test.skip`, `fixme`, `.only` or `@layout`.
3. **Ruling 13, the lockup: not a defect.**
   - Both states use the same padding ("52px 20px 24px 20px") at all five sizes.
   - The mark sits 8.3 pt below the 72×44 rect when pinned; the first control is at 162.6 (pinned) and 166 (drawer).
   - The offset is +35 to +36 pt against the approved shot, and the mark moves 16 pt up against D4a.
   - The only finding is the ruling's figure (nit 13, the coordinator's).
4. **The docked banner:**
   - (a) OK: the matrix is clean at all six sizes, both themes and both engines (banner table).
   - (b) Minor: the toast covers the banner's second line at 320 and touches it elsewhere (issue 7).
   - (c) **Major:** focus is entirely hidden at 820 and 1180, and the last row stays covered at 320 (issue 1).
     Smart-view and search-results routes share the scroller and the padding, so they were not probed separately
     (unverified).
   - (d) Minor: the Settings sync pane is partly covered until scrolled (issue 8). The editor banner sits where it sat
     at `9a13438`.
   - (e) OK: `:has()` needs Safari 15.4, and the floor is Safari 18.4 / iPadOS 18.4 (`docs/ARCHITECTURE.md:19`,
     `docs/adr/0005-content-libraries.md:16`). The built CSS keeps both selectors. The optional `RecalcStyleCount`
     comparison was not run (unverified).
   - Tests: (c) needs a test (issue 1). The sidebar and drawer part of (a) and the dock position need [APP-1] extended
     (issue 3). (b) and (d) can stay probes: (b) is transient and is T10a's stacking, and the editor rule is untouched.
5. **Flush sidebar, high contrast and installHint: OK.**
   - `.sidebar` (`Library.module.css:420–439`) has top 0, `100dvh`, margin 0, radius 0, `border: 0` and then the 1px
     `--border-subtle` divider, with no shadow.
   - It keeps `--glass-bg`, both backdrop declarations, `z-index`, `overflow`, `position: sticky` and 268/288
     (`:441–444`).
   - The drawer (`:576–588`) is unchanged, and no CSS rule targets `[role='dialog']`. Drop `:590–595` (issue 9).
   - Both HC branches give the 2px `--glass-hc-border` divider (P6), and forced colours keep a 1px divider. The base
     divider is decorative, so its low contrast is not a finding.
   - installHint computes `--shadow-lg` in light, dark, HC and RT.
   - Gap: the HC media branch is untested (issue 2).
6. **SmartViews tokens: OK.**
   - All seven old names are replaced in the eight declarations, both acceptance greps are empty, and only
     `src/design/cssVars.test.ts:39–45` (D4d's) still names them under `src/`.
   - Each replacement exists in `src/design/tokens.css` and is the semantic match: `--motion-micro-duration` (:228;
     150 ms under reduced motion, :673), `--motion-micro-ease` (:229), `--text-subhead-size` (:162),
     `--font-weight-medium` (:134), `--text-footnote-size` (:166), `--radius-full` (:197) and `--border-control` (:83,
     dark :381).
   - `--border-control` gives 3.39 / 3.68 on the field's real background, and `.hint` and `.error` keep 4.5:1.
   - At 200 % root text nothing is clipped, ellipsized or pushed outside the dialog at 1180, 820 or 320, and
     `.hint` and `.error` scale to 26 px (P10).
7. **Pressed shortcut: fixed.** It went from 4.35 / 4.13 to 6.08 / 6.21, confirmed in Chromium with CDP. The
   `:not(:disabled)` guard mirrors the pressed background (`:232–234`). All five of the drafter's pairs are confirmed.
   No test covers it (issue 6).
8. **Gutter: confirmed, not a finding.** `.main` (`Library.module.css:22`) and the header
   (`LibraryRootHeader.module.css:5`, `:14`) keep `--size-edge-band` (20 px) in both states.
9. **Shots: OK.** Every pair shows the expected change and no regression (shot table).
10. **The suite: meaningful, with graded gaps.** No expected-fail row stayed green. The spec's claims:
    - [LIB-1] pinned never reads the start edge or the nav padding: confirmed (rows 3 and 5 green). Row 6 fails only
      through `expectGeometryPass`.
    - [LIB-1] drawer reads only the radius: confirmed (O2 green).
    - [LIB-5] skips `.hint`, `.error` and the easing: confirmed (rows 12b and 12c green). The easing is never read.
    - "Size checks may pass by inheritance": refuted. Rows 11a and 12a failed, because the inherited size differs from
      the asserted token.
    - The transition check reads a SmartViews `.rowLink`: confirmed. Row 14, a SmartViews-only change, fails `:374`.
    - `'500'` and `'0.175s'` are hard-coded: confirmed (nit 14).
11. **Accessibility: OK, apart from issue 1.**
    - Targets are at least 44×44 at every size of (a), and the geometry audit reports no errors.
    - Focus rings reach at least 3:1 on `--glass-bg` and `--bg-app` and are not clipped at the nav's first and last rows
      (P8).
    - Reduced motion keeps every state (150 ms micro duration).
    - The DOM is untouched (CSS-only diff), and the gate's `u1-a11y-and-shell` and `library-core` specs pass.
    - axe is clean in 12 extra scans per engine (P9). The one failure is 2.4.11 (issue 1).
12. **Bundle: +0.0 KB** for the library entry and the editor chunk, within the caps (bundle table).
13. **Composition: no conflicts** with any of the four branches. The T10a seam holds by reading. Resolve nothing now.
14. **`e2e/gestures-keyboard.spec.ts:208`: noted.** It failed in ticket 20 as in D4a's gate, and it was fixed test-only
    on train 10 (`39c21b5`). Not D4b's.

## Deviations and dispositions in the note

- **The lockup (item 3, Ruling 13):** I agree it is a deliberate, ruled deviation. Clearance and consistency hold. Only
  the ruling's "about 52 pt" is off (nit 13). The note's +35.0 pt is right.
- **The gutter (item 8):** I agree to keep 20 pt in both states, as the brief allows. The note's proposal to change
  `01-library.md:20–21` to 20 pt is for the coordinator to route.
- **"(U1, D4) text shows faintly through menus", resolved:** I agree. [LIB-2] and [SET-1] prove opaque menus (`rgb()`
  background, backdrop `none`, 10px radius), and O1 shows the backdrop check can fail. [SET-1] covers HC and RT by
  attribute only (issue 2). Propose Resolved in D4d, as the note does.
- **"(U1, Q2) toast 50vw", fixed:** I agree on the behaviour. `toast-320` is 280 pt (87.5 %) on two lines and
  `toast-507` 393 pt (77.7 %) on one. The fix is B8's `031c967`, so reword the note (nit 16).
- **"(U2, D4c)" 6ch floor and "(U2, overlays)" `.sheetBodyDense`, unchanged:** confirmed by the diff. D4b's only change
  in `Overlays.module.css` is the selector at `:323–324`.

## Checked and fine

- Scope: seven files, all allowed. No TSX, token, string, icon, model, storage or sync change.
- Ruling 12: no pre-existing spec touched; no skip, fixme, only or `@layout` in the new spec.
- Static greps: no old token names and no `--glass-inner-highlight` under `src/app`, `src/ui/overlays` or
  `src/ui/brand`.
- `check-changed.sh` (Prettier, ESLint, four tsc projects), `vitest src/design`, `build`, `check:bundle` and `build:e2e`
  all pass on HEAD. The new spec passes 7/7 on chromium-landscape and on webkit-landscape.
- Pinned sidebar: flush, square, unshadowed, full height, with a 1px `--border-subtle` divider in light and dark at
  1366, 1180 and 1024. It stays opaque, sticky and 268/288 wide, and keeps the 20 pt band for every nav control.
- Drawer: unchanged (radius, surface and padding) at 820, 507 and 320. Its focus trap and DOM are untouched.
- High contrast: the 2px divider through both the attribute and the media query, light and dark, both engines. Forced
  colours keep a visible divider.
- Reduced transparency: the sidebar and the menus take `--glass-rt-bg` with no backdrop ([SET-1]).
- Menus: opaque with no backdrop in light, dark, HC and RT ([LIB-2], [SET-1], O1).
- installHint: `--shadow-lg` only, in every mode.
- SmartViews: the eight declarations resolve to existing semantic tokens. Sizes, weight, radius, boundary and transition
  compute as declared, and every contrast pair passes.
- Pressed shortcut: 6.08 / 6.21, with the right `:not(:disabled)` guard.
- Banner: docked 24 pt above the bottom, never over the header, the pinned sidebar or the open drawer, at six sizes, in
  both themes and both engines. The `:has()` selectors survive the build. The editor banner is unchanged.
- axe: clean on the docked banner, the open drawer, the smart-view dialog and both HC paths, in both engines.
- Shots: 13 viewed; the editor and tool-options shots are byte-identical to D4a's.
- Bundle: +0.0 KB everywhere.
- Composition: no conflicts with train 10, D4c, T10a or main.
- Gate: tickets 14 and 20 on `d897c0b`; the seven Library specs pass unedited.

## Follow-ups for KNOWN_ISSUES

Ready to paste, one entry per finding below major. Issue 1 (major) must be fixed in the fix round.

- (D4b) [SET-1] (`e2e/d4b-library.spec.ts:388–407`) drives only `data-contrast`, never `prefers-contrast: more`, the
  only HC branch an iPad runs (`applyTheme.ts:7`); deleting `Library.module.css:773–777` stays green. Author, fix round.
- (D4b) [APP-1] (`e2e/d4b-library.spec.ts:496–537`) reads only header controls: deleting the pinned rules
  (`StatusHost.module.css:27–34`) or floating the banner mid-page (`:24` → `40vh`) stays green. Author, fix round.
- (D4b) [LIB-1] (`e2e/d4b-library.spec.ts:203–253`) misses the flush start edge (`Library.module.css:427`), the nav's
  52 pt top padding (`:454`) and the drawer's surface (`:576–588`); all three mutants stay green. Author, fix round.
- (D4b) [LIB-5] (`e2e/d4b-library.spec.ts:293–375`) does not read `.hint` or `.error` (`SmartViews.module.css:151`,
  `:157`); reverting either to `--text-footnote` stays green. Author, fix round.
- (D4b) No test covers the pressed menu shortcut (`Overlays.module.css:324`) or the install hint's shadow
  (`installHint.module.css:18`). Author, fix round, or D4d.
- (D4b) A toast (`Overlays.module.css:383–386`) overlaps the docked Library banner (`StatusHost.module.css:21–25`) by
  10 pt at 820 and 1180 and covers its second line at 320, for about 3.5 s. T10a.
- (D4b) With Settings over the Library, the docked banner covers the end of the sync pane ("Check for updates" 84 % at
  820×1180) until `.detailBody` (`Settings.module.css:144`) is scrolled. T10a or D4d.
- (D4b) `.drawerScrim .sidebarNav` (`Library.module.css:590–595`) repeats `.sidebarNav` (`:453–456`) and can drift
  from it; delete it. Author, fix round.
- (D4b) 31 prose lines of `docs/notes/D4b.md` exceed 120 characters (11, 12, 14–16, 23, 29, 55, 59–62, 66, 76, 81–83,
  102, 117, 121, 133, 134, 139, 143, 147–152, 175). Author, fix round.
- (D4b) The comment at `src/app/status/StatusHost.module.css:27` is 128 characters. Author, fix round.
- (D4b) The test title at `e2e/d4b-library.spec.ts:432` is 137 characters. Author, fix round.
- (D4b) Ruling 13 (`docs/task-specs/D4a.md:291–293`) and `docs/task-specs/D4b.md:74–75` say the lockup sits "about
  52 pt lower" than approved; it is about 35 pt (52 pt is the padding). Coordinator.
- (D4b) [LIB-5] hard-codes `'500'` (`e2e/d4b-library.spec.ts:349`) and `'0.175s'` (`:374`) instead of resolving
  `--font-weight-medium` and `--motion-micro-duration`. Author, fix round.
- (D4b) The note's feature-to-test table (`docs/notes/D4b.md:154–162`) credits `cssVars.test.ts`,
  `frozenPalette.test.ts` and `scripts/tokens.test.ts`, which do not test D4b's rules. Author, fix round.
- (D4b) The "(U1, Q2)" disposition (`docs/notes/D4b.md:82`) reads as a D4b fix; the rule is B8's `031c967`, verified
  in D4b. Author, fix round.
- (D4a, found in the D4b review) In `src/design/tokens.css` the `prefers-contrast: more` block (:641–655, specificity
  0,1,0) loses to the system-dark block (:343–417, 0,2,0), so under system dark plus Increase Contrast the HC border,
  text, focus and glass tokens keep their dark values; the RT block (:619–629) likely shares it. D4d or a token round.

## Unverified

- Real-iPad behaviour:
  - the docked banner with the on-screen keyboard and the home indicator (`env(safe-area-inset-bottom)` above 24 pt);
  - Increase Contrast;
  - VoiceOver;
  - `:has()` and `linear()` on old iPadOS;
  - focus scrolling with `scroll-padding` (the fix proof ran in desktop Chromium and WebKit).
- The "updated in another tab" banner's height. The probes used the update banner; a longer text may wrap at 820.
- Item 4 (c) on a smart view and on search results (same `#main-content` scroller and padding as the grid).
- Issue 3's overlap at 1024 without `:27–34` (arithmetic).
- The reduced-transparency token block under system dark (by reading).
- The optional `RecalcStyleCount` comparison (not run).
- P3b and P10 ran on Chromium only; WebKit's P1 showed the same 320 cover. P7 is Chromium-only (CDP).
- `webkit-portrait` was not run: the probes sized 820×1180 and 1024×1366 themselves, and no portrait question remained.
