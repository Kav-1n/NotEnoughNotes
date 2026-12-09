VERDICT: PASS (re-check 2)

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

## Re-check 1 (fix round 1, head `613b346`)

**Re-check 1 verdict: FIX NEEDED.** 0 blockers, 1 major, 1 minor, 1 nit.

- **Reviewer:** claude-opus-5-5 (Antigravity), Orca task `task_58d6b5949120`, dispatch `ctx_e8a3f6e69033`, 2026-12-09
  (UTC).
- **Head re-checked:** `613b346` on `Kav-1n/d4b-library` (10:42:22Z). Fix commits after this review (`c3fe0b4`):
  `df819c3` (CSS: band, toast, Settings, drawer rule); `8aef783`, `d8bfb1a`, `e8be6c0`, `9f2b16f` and `bc1967f`
  (spec); `613b346` (note).
- **Scope:** `git diff --name-only c3fe0b4 613b346` lists 6 files, all inside `docs/task-specs/D4b.md:36–54`:
  `docs/notes/D4b.md`, `e2e/d4b-library.spec.ts`, and the Library, Settings, StatusHost and Overlays CSS modules. No
  TSX, token, string or icon change, and no `skip`, `only` or `fixme`.
- **Side effects:** my light runs rebuilt the worktree's git-ignored `dist/`, `dist-e2e/` and `test-results/`; nothing
  tracked changed apart from this section. Probes, mutants, the three fix drafts, the minimal rem page and both train 11
  seams ran only in `/tmp/nen-d4brc1` (`git archive` plus hard-linked `node_modules`), deleted when I finished. An
  `npx stylelint --version` lookup, which I stopped (stylelint is not installed), left an empty
  `~/.npm/_npx/69cd2ba96dd4b8d2` folder; it is outside `/tmp`, so I left it.

### In brief

Issues 2–9 are fixed, and each has a check that fails when its fix is undone. I reproduced three of the builder's
failure rows (Band, Toast, Settings) and added mutants of my own for issues 1 and 6. Issue 1 holds at 100 % text: the
band reserves the tallest banner of each width class, focus and the last row stay clear at every width I probed, and
the toast and the Settings sheet use the same band. It does not hold at the larger text sizes R13 supports. The band is
in px, but the banner's text is in rem and its actions wrap, so the banner outgrows the band from 125 % root text at
320 pt and from 130 % at 507 pt and at 744 pt and wider. Focus lands wholly under the banner at 125 % (320 pt) and
150 % (820 and 1180 pt) in Chromium and WebKit, and at 200 % at every width I probed in Chromium. Issue 1 therefore
stays major. A rem-based band in the same file, inside D4b's paths, is proven below in Chromium and WebKit. It sets
the root's own scroll padding in em, because WebKit resolves rem on the root element against 16 px; my rem-only draft
still left focus covered in WebKit. The ResizeObserver height stays D4d's follow-up. Two new findings: the band test
cannot catch any of this (minor 17), and the note has two slips (nit 18). The train 11 seam merges cleanly, before and
after D4c joined the train, and its d4b and t10a specs pass.

### Issue 1. Major, still open: the band holds at 100 % text, not at the text sizes R13 supports

- **The fix as read:**
  - `src/app/status/StatusHost.module.css:36–57` sets `--nen-status-band` on
    `:root:has(.host):has([data-base-outlet] :global(#main-content))`: the banner's bottom offset
    (`max(env(safe-area-inset-bottom), 24px)`), plus 74, 130 or 167 px (regular and wider, medium, compact), plus
    `var(--space-4)`.
  - The band drives the root's `scroll-padding-block-end` (:42) and `#main-content`'s `padding-block-end` (:59–61).
    The toast (`src/ui/overlays/Overlays.module.css:383–389`) and the Settings sheet
    (`src/app/settings/Settings.module.css:148`, `:150`) read it as well.
  - `.host` renders only while a variant is active (`src/app/status/StatusHost.tsx:71–72`), so the band exists only
    while a banner shows.
- **Scope at runtime** (probe D, 820×1180, Chromium):
  - Library without a banner: band unset, root `scroll-padding` `auto`, main padding 40px.
  - With the update banner: band `calc(max(0px, 24px) + 74px + 16px)`, root scroll padding and main padding 114px,
    banner 24 pt above the bottom. Cleared: back to the defaults.
  - Editor with a banner: the banner docks at the top (top 84) and the band stays unset.
- **At 100 % text it holds.**
  - Probe C's banner heights match the builder's table (`docs/notes/D4b.md:251–263`). "Can't save" is the tallest
    variant at every width; the app shows it with "Export notebook" and "Retry" (`src/app/services/statusFeeds.ts:57`,
    `:62–66`).
  - Probe B1 ("Can't save"; 40 notebooks on `#/` and 12 in Trash; Tab through every control of the main column): 0
    hidden, 0 partly covered and the last row clear at 320×800, 744×1024, 820×1180, 1024×768 and 1180×820, on both
    routes.
  - The clearance (band − 24 − banner height) at 100 % is 16–16.6 pt at the narrowest width of each class (probe F).
- **From 125 % root text it does not.** The banner's text is in rem (R13), its width is capped in px
  (`src/ui/status/Status.module.css:24`) and its actions wrap (`:30`), so it grows faster than a px band. Probe F (table
  below) puts the band short of the banner:
  - from 125 % at 320 pt, 137.5 % at 400 pt, 130 % at 507 pt, 140 % at 600 pt and 130 % at 744–1366 pt;
  - by 0.2–41.1 pt, so part of a 44 pt control is covered, at 400 and 507 pt up to 160 %, at 600 pt up to 150 % and at
    175 and 187.5 %, and at 744 pt and wider up to 142.5 %;
  - by 44 pt or more, so a 44 pt control can be wholly covered, from 125 % at 320 pt (58.1–233.9 pt), from 145 % at
    744 pt and wider (61.1–183.8 pt), from 175 % at 400 and 507 pt (91.3–125.9 pt), and at 160 and 200 % at 600 pt
    (105 and 52.2 pt).
- **Focus wholly hidden with the shipped band** (probes B2–B4; overlap 1.0, banner topmost):
  - 125 %, 320×800: `#/` "Options for Probe 01" [251,543.6,44,44], last row 13 % covered at maximum scroll; Trash: 10
    controls, e.g. "Restore Gone 02" [33,549.3,99,44], last row 39 % covered. WebKit: 39 on `#/` and 22 in Trash.
  - 150 %, 820×1180: `#/` "Options for Probe 02" [353,1016.7,44,44]; Trash "Restore Gone 12". WebKit: 10 on `#/`.
  - 150 %, 1180×820: 3 on `#/` in both engines.
  - 200 % (Chromium): 1 to 8 per route at 744×1133, 820×1180, 1024×768 and 1180×820; the last row is 12–97 % covered.
- **Why major:**
  - R13 (`docs/design/ia.md:202–203`) requires 200 % text scaling in rem and names the ≥ 150 % behaviours;
    `src/app/layout/widthClass.ts:40–45` sets `data-large-text` from a 24 px root.
  - Three suites test a 200 % root: `e2e/library-layout.spec.ts:132–141`, `e2e/editor-layout.spec.ts:29–41` and
    `e2e/b4-pages.spec.ts:820–829`.
  - So focus is wholly hidden at a supported setting, which the coordinator's rule puts above minor. As in the review,
    it is not a blocker: a keyboard path exists (Tab and Enter, with focus hidden).
  - On an iPad the likely route to large text is Safari's page zoom, which scales px as well and lands in a narrower
    width class at 100 % text, where the band holds **(unverified)**.
- **Issues 7 and 8 at large text** (derived, not probed): the toast's `inset-block-end` is
  `max(…, var(--nen-status-band, 0px))` and the Settings body pads by the band, so both fall short by the same amounts.
- **Strings:** StatusHost shows four variants with fixed English strings (`StatusHost.tsx:29–55`); the only variable
  text is the free-space figure (`src/ui/status/SafetyBanner.tsx:105`). A translation would need the measured height.
- **Proposed fix** (CSS only, inside D4b's paths). Replace `StatusHost.module.css:36–57` with this block; the
  `#main-content` rule at :59–61 stays.

  ```css
  /* Reserve the docked banner band while a banner is active over the Library (WCAG 2.4.11).
     The banner's text is in rem and its actions wrap, so the band grows with the root text (R13); px floors keep
     100 % text. The root's own scroll padding uses em: WebKit resolves rem on the root element against 16 px. */
  :root:has(.host):has([data-base-outlet] :global(#main-content)) {
    --nen-status-floor: 74px;
    --nen-status-lines: 6.5;
    --nen-status-band: calc(
      max(env(safe-area-inset-bottom, var(--space-0)), var(--size-bottom-safe-min)) +
        max(var(--nen-status-floor), var(--nen-status-lines) * 1rem) + var(--space-4)
    );
    scroll-padding-block-end: calc(
      max(env(safe-area-inset-bottom, var(--space-0)), var(--size-bottom-safe-min)) +
        max(var(--nen-status-floor), var(--nen-status-lines) * 1em) + var(--space-4)
    );
  }

  :root[data-width='medium']:has(.host):has([data-base-outlet] :global(#main-content)) {
    --nen-status-floor: 130px;
    --nen-status-lines: 8.2;
  }

  :root[data-width='compact']:has(.host):has([data-base-outlet] :global(#main-content)) {
    --nen-status-floor: 167px;
    --nen-status-lines: 12.5;
  }

  /* From 150 % text the banner's copy wraps as well. */
  :root[data-large-text]:has(.host):has([data-base-outlet] :global(#main-content)) {
    --nen-status-lines: 10;
  }

  :root[data-large-text][data-width='compact']:has(.host):has(
      [data-base-outlet] :global(#main-content)
    ) {
    --nen-status-lines: 13.5;
  }
  ```

  - Why these terms: at 744 pt and wider the actions wrap on their own at 142.5–145 %, before `data-large-text` flips
    at 150 %, and at 600 pt the banner reaches 9.8rem at 160 %. My first draft keyed the larger term on
    `data-large-text` alone (`max(74px, 4.7rem)` and `9rem`) and left −26.8 pt at 145–149 % and −4.6 pt at 600 pt and
    160 % (probe F).
  - Why em on the root: my second draft had the same terms, written into `--nen-status-band`, with
    `scroll-padding-block-end: var(--nen-status-band)`. It held in Chromium, but in WebKit the root's scroll padding
    stayed short (200 px for a 280 px band at 150 %), so focus was still partly covered at 125 % (320 pt) and
    142.5–149 % (600 pt and wider), and wholly hidden at 600×900 and 160 % (2 controls on `#/`, 18 in Trash; table
    below). A minimal page with a 24 px root font shows why: in Playwright's WebKit 27.2, `10rem` in the root's own
    `padding-block-end` gives 160 px, where Chromium 159 gives 240 px. `calc(24px + 10rem + 16px)` as the root's scroll
    padding gives 200 px in WebKit and 280 px in Chromium, and the same with `10em` gives 280 px in both. A
    descendant's padding gives 280 px in both. `--nen-status-band` stays in rem because the elements that read it
    (`#main-content`, the toast and the Settings body) are descendants, where rem is right and em would follow their
    own font size.
  - Cost: at 100 % text the band grows from 114 to 144 pt at regular and wider widths and from 207 to 240 pt at compact
    (medium: 170 to 171.2 pt), so 30–33 pt more bottom padding while a banner shows.
  - Proof, in the `/tmp` tree: Prettier `--check` clean; Vitest `src/design` and `scripts/tokens.test.ts` 3 files, 15
    tests passed; `build:e2e` rc 0.
    - Probe F (Chromium): 208 rows (13 widths × 16 root sizes, worst of the four variants), clearance ≥ 15.7 pt on
      every row (lowest at 744–1366 pt and 145 %). Banner heights match the shipped run, the band matches the second
      draft on every row, and the root's scroll padding equals the band on every row.
    - Probe B, Chromium (B1, B2, B3, B5 and B6): 50 route-cases (25 viewports × 2 routes, 100–200 %, including
      142.5–149 % at 744–1180 pt and 600 pt at 147.5 and 160 %): 0 hidden, 0 partly covered, last row clear, and the
      root's scroll padding equals the band in every case.
    - Probe B, WebKit (B1, B2, B4 and B6): 40 route-cases (20 viewports × 2 routes, 100–200 %, including 320 pt at
      125 %, 142.5–149 % at 744–1180 pt and 600 pt at 147.5 and 160 %): 0 hidden, 0 partly covered, last row clear, and
      the root's scroll padding equals the band in every case.
    - The d4b spec on the patched build (Chromium): 10 passed (17.9 s). Restored and `cmp`-equal; clean rebuild rc 0.
- **The robust fix** is still the measured height: a ResizeObserver in `StatusHost.tsx` that publishes the host's height
  as `--nen-status-band` (D4d; the builder's follow-up at `docs/notes/D4b.md:328–330`). It follows any wrap, string,
  font and safe-area inset, and on an iPad's fonts the wrap points will move. The proposed block is the in-scope
  stopgap; `StatusHost.tsx` is outside D4b's paths.

### Issues 2–9: fixed

| # | Fix | Check that can fail (`e2e/d4b-library.spec.ts`) | Proof that it fails |
|---|---|---|---|
| 2 | [SET-1] drives `page.emulateMedia({ contrast: 'more' })` | `:521–526` | builder's row 9, FAIL `:524` (as reported) |
| 3 | the dock test reads the gap and the sidebar clearance | `:592–679`: gap 24 at `:617`; host start ≥ sidebar end at `:637–640` | builder's rows 16 (`:640`) and O3 (`:617`) (as reported) |
| 4 | [LIB-1] reads the start edge, the nav's top padding and the drawer's surface | `:279`, `:282`, `:331` | builder's rows 3, 5 and O2 (`:331`) (as reported) |
| 5 | [LIB-5] reads `.hint` and `.error` | `:416–422`, `:453–461` | builder's rows 12b (`:422`) and 12c (`:461`) (as reported) |
| 6 | new test for the pressed shortcut and the install hint's shadow | `:897–977` | my mutants I6a (FAIL `:975`) and I6b (FAIL `:947`) |
| 7 | the toast's `inset-block-end` takes the band (`Overlays.module.css:383–389`) | `:843–895` | builder's Toast row reproduced, FAIL `:893` |
| 8 | the Settings body pads and scroll-pads by the band (`Settings.module.css:148`, `:150`) | `:794–841` | builder's Settings row reproduced, FAIL `:831` |
| 9 | duplicate deleted; the drawer uses `.sidebarNav` (`src/app/library/Library.module.css:446`) | by reading | by reading |

### Nits 10–16

| # | Status | Evidence |
|---|---|---|
| 10 | fixed, except `:169` | `LC_ALL=C.UTF-8 awk 'length>120 && !/^\|/' docs/notes/D4b.md` prints only `:169` (164 characters of verbatim test output in a `text` fence) |
| 11 | fixed | no line of `StatusHost.module.css` exceeds 120 characters |
| 12 | fixed | the spec's longest line is 116 characters (`:342`) |
| 13 | fixed on main `ddcfb1f` (coordinator) | `docs/task-specs/D4b.md:74` says "about 35 pt lower" |
| 14 | fixed | `:408` and `:409–413` resolve `--font-weight-medium` and `--motion-micro-duration` with `resolveCssProp` |
| 15 | fixed | the feature-to-test table says "none (CSS only)" (`docs/notes/D4b.md:199–203`) |
| 16 | fixed | `docs/notes/D4b.md:110`: "Fixed by B8 `031c967`, verified in D4b." |

The out-of-scope high-contrast token item stays a follow-up (not counted).

### 17. Minor (new): the band test cannot fail on the cases that matter

- `[APP-1] docked banner reserves band…` (`e2e/d4b-library.spec.ts:681–841`) shows only the update banner
  (`ensureUpdateBanner`, `:245`, used at `:703`, `:716` and `:802`). By the builder's table it is 37 pt shorter than
  "Can't save" at 320, 56 pt at 507 and 12 pt at 820 and wider (`docs/notes/D4b.md:257–263`).
- It runs at 100 % text only, and it presses Tab 16 times (`:761`) over 18 cards (`:688`), 36 card controls, so focus
  never reaches the last row.
- My mutant R2 (compact term 167 → 130 px) stays green, although "Can't save" would then cover about 20 pt of the band
  at 320.
- Suggested: show the tallest banner (`window.__nen.status.getState().setSave('error')` after seeding), add a 150 % and
  a 200 % root case per class, and tab until focus leaves `#main-content`. Run the large-text cases in WebKit as well:
  only WebKit shows the gap of a rem scroll padding on the root. My probe B does this: it finds focus hidden with the
  shipped band and none with the proposed one, in both engines.

### 18. Nit (new): two slips in the note

- The Band row (`docs/notes/D4b.md:299`) cites `:739`; on HEAD the failing assertion is at `:750`.
- Check 10 (`:282`) reports "0 lines > 120 chars", but `:169` has 164 (verbatim output in a `text` fence; fine to keep,
  but the claim should say so).

### Runs (re-check 1)

| UTC | Command (worktree at `613b346` unless noted; one at a time, `nice -n 10`, `timeout`) | Result |
|---|---|---|
| 10:46:37–10:47:04 | `check-changed.sh -b c3fe0b4 -V` | PASS (rc 0): 6 changed files, 1 code; Prettier, ESLint `--cache`, `tsc` 4/4 |
| 10:47:23–10:47:34 | `npm run build && npm run check:bundle` | PASS: Library 192.8 KB ≤ 200, editor 223.4 KB ≤ 250, precache 9.89 MB (383 files) ≤ 12 MB; +0.0 KB |
| 10:47:42–10:47:50 | `npm run build:e2e` | rc 0, 408 precache entries |
| 10:49:27–10:50:16 | d4b spec, `webkit-landscape`, `--workers=2`, port 5911 | 10 passed (48.2 s) |
| 10:50:28–10:50:59 | d4b spec, `chromium-landscape`, `--workers=2`, port 5911 | 10 passed (30.2 s) |
| 10:51:16–10:51:18 | `npx vitest run --maxWorkers=2 src/design scripts/tokens.test.ts` | 3 files, 15 tests passed |
| 10:52–10:57 | probes A, B1–B3 and C, Chromium (`/tmp` tree) | issue 1 and the probe tables |
| 10:58:33–10:59:44 | failure proofs Band, Toast, Settings, R1 and R2 (`/tmp` tree) | failure-proof table |
| 11:03:21–11:04:10 | train 11 seam 1 (`/tmp`, port 5952) | seam section |
| 11:03:21–11:06:22 | I6a, I6b, WebKit B4, first fix draft with B1, B2, B3 and B5 (`/tmp` tree) | failure-proof table; issue 1 |
| 11:07:40–11:07:47 | probes D and E, Chromium (`/tmp` tree) | issue 1; probe E below |
| 11:10:11–11:12:07 | probe F, shipped band and first fix draft (`/tmp` tree) | F table |
| 11:16:56–11:25:57 | second fix draft (rem on the root): Prettier, Vitest, build, probe F, B (both engines), d4b spec (`/tmp` tree) | issue 1 (why em on the root) |
| 11:26:23–11:27:08 | train 11 seam 2 (`/tmp`, port 5952) | seam section |
| 11:27:37 (seconds) | minimal page: rem and em on the root element, Chromium and WebKit (`/tmp`) | issue 1 (why em on the root) |
| 11:29:12–11:38:33 | proposed fix (em on the root): Prettier, Vitest, build, probe F, B (both engines), d4b spec (`/tmp` tree) | issue 1 |

### Probe F table (Chromium; tallest variant; pt)

Each cell: banner height / clearance with the shipped band / clearance with the proposed band. Clearance is band − 24 −
height; negative (bold) means the band ends inside the banner. "large" marks `data-large-text`. 506 and 743 pt never
fall below 507 and 744 pt; 744, 820, 1023, 1024, 1180, 1365 and 1366 pt give identical rows.

| Root text | 320 | 400 | 507 | 600 | 744–1366 |
|---|---:|---:|---:|---:|---:|
| 100 % | 166.4 / 16.6 / 49.6 | 130 / 53 / 86 | 130 / 16 / 17.2 | 74 / 72 / 73.2 | 74 / 16 / 46 |
| 112.5 % | 177.7 / 5.3 / 63.3 | 136.7 / 46.3 / 104.3 | 136.7 / 9.3 / 26.9 | 121.7 / 24.3 / 41.9 | 80.7 / 9.3 / 52.3 |
| 125 % | 241.1 / **−58.1** / 24.9 | 143.5 / 39.5 / 122.5 | 143.5 / 2.5 / 36.5 | 133.1 / 12.9 / 46.9 | 87.5 / 2.5 / 58.5 |
| 130 % | 245.6 / **−62.6** / 30.4 | 146.2 / 36.8 / 129.8 | 146.2 / **−0.2** / 40.4 | 137.6 / 8.4 / 49 | 90.2 / **−0.2** / 61 |
| 135 % | 250.1 / **−67.1** / 35.9 | 174.4 / 8.6 / 111.6 | 148.9 / **−2.9** / 44.2 | 142.1 / 3.9 / 51 | 92.9 / **−2.9** / 63.5 |
| 137.5 % | 252.3 / **−69.3** / 38.7 | 200.3 / **−17.3** / 90.7 | 150.2 / **−4.2** / 46.2 | 144.3 / 1.7 / 52.1 | 94.2 / **−4.2** / 64.8 |
| 140 % | 254.6 / **−71.6** / 41.4 | 202.6 / **−19.6** / 93.4 | 151.6 / **−5.6** / 48.1 | 146.6 / **−0.6** / 53.1 | 95.6 / **−5.6** / 66 |
| 142.5 % | 256.9 / **−73.9** / 44.1 | 204.9 / **−21.9** / 96.1 | 153 / **−7** / 50 | 148.9 / **−2.9** / 54.1 | 123.9 / **−33.9** / 40.3 |
| 145 % | 259.1 / **−76.1** / 46.9 | 207.1 / **−24.1** / 98.9 | 154.3 / **−8.3** / 52 | 151.1 / **−5.1** / 55.1 | 151.1 / **−61.1** / 15.7 |
| 147.5 % | 261.4 / **−78.4** / 49.6 | 209.4 / **−26.4** / 101.6 | 155.6 / **−9.6** / 53.9 | 179.3 / **−33.2** / 30.3 | 153.4 / **−63.4** / 16 |
| 149 % | 262.8 / **−79.8** / 51.2 | 210.8 / **−27.8** / 103.2 | 156.5 / **−10.5** / 55 | 180.9 / **−34.9** / 30.6 | 154.8 / **−64.8** / 16.2 |
| 150 %, large | 263.6 / **−80.6** / 76.4 | 211.6 / **−28.6** / 128.4 | 157 / **−11** / 99 | 181.9 / **−35.9** / 74.1 | 155.6 / **−65.6** / 100.4 |
| 160 %, large | 272.7 / **−89.7** / 88.9 | 220.7 / **−37.7** / 140.9 | 162.5 / **−16.5** / 109.5 | 251 / **−105** / 21 | 164.7 / **−74.7** / 107.3 |
| 175 %, large | 316.9 / **−133.9** / 77.1 | 286.2 / **−103.2** / 107.8 | 237.3 / **−91.3** / 58.7 | 170.5 / **−24.5** / 125.5 | 178.2 / **−88.2** / 117.8 |
| 187.5 %, large | 365.9 / **−182.9** / 55.1 | 297.6 / **−114.6** / 123.4 | 245.6 / **−99.6** / 70.4 | 187.1 / **−41.1** / 128.9 | 222.5 / **−132.5** / 93.5 |
| 200 %, large | 416.9 / **−233.9** / 31.1 | 308.9 / **−125.9** / 139.1 | 256.9 / **−110.9** / 79.1 | 198.2 / **−52.2** / 137.8 | 273.8 / **−183.8** / 62.2 |

### Probe B tables (focus and last row)

"Can't save" shown; 40 notebooks on `#/`, 12 in Trash; Tab through every control of the main column. Hidden: overlap
1.0 with the banner; partly: overlap above 0; last row: the share of the last row under the banner at maximum scroll.

| Case (shipped band) | Engine | Hidden | Partly | Last row covered |
|---|---|---:|---:|---:|
| 320×800, 744×1024, 820×1180, 1024×768, 1180×820 at 100 %, both routes | Chromium | 0 | 0 | 0 |
| 820×1180 and 1180×820 at 125 %, both routes | Chromium | 0 | 0 | 0 |
| 320×800 at 125 %, `#/` / Trash | Chromium | 1 / 10 | 1 / 0 | 13 % / 39 % |
| 320×800 at 125 %, `#/` / Trash | WebKit | 39 / 22 | 1 / 0 | 13 % / 40 % |
| 820×1180 at 150 %, `#/` / Trash | Chromium | 1 / 1 | 2 / 3 | 10 % / 81 % |
| 820×1180 at 150 %, `#/` / Trash | WebKit | 10 / 1 | 20 / 3 | 10 % / 83 % |
| 1180×820 at 150 %, `#/` / Trash | Chromium | 3 / 0 | 4 / 3 | 4 % / 56 % |
| 1180×820 at 150 %, `#/` / Trash | WebKit | 3 / 0 | 4 / 6 | 4 % / 57 % |
| 744×1133 at 200 %, `#/` / Trash | Chromium | 1 / 8 | 1 / 2 | 17 % / 97 % |
| 820×1180 at 200 %, `#/` / Trash | Chromium | 2 / 3 | 1 / 5 | 27 % / 87 % |
| 1024×768 at 200 %, `#/` / Trash | Chromium | 1 / 6 | 2 / 8 | 17 % / 69 % |
| 1180×820 at 200 %, `#/` / Trash | Chromium | 4 / 0 | 3 / 6 | 12 % / 60 % |

With the proposed band (em on the root):

| Case (proposed band) | Engine | Hidden | Partly | Last row covered |
|---|---|---:|---:|---:|
| B1, B2, B3, B5 and B6: 25 viewports at 100–200 %, both routes | Chromium | 0 | 0 | 0 |
| B1, B2, B4 and B6: 20 viewports at 100–200 %, both routes | WebKit | 0 | 0 | 0 |

With the second draft (the same band, `scroll-padding-block-end: var(--nen-status-band)` with rem on the root); the
share in brackets is the largest overlap:

| Case (second draft) | Engine | Hidden | Partly | Last row covered |
|---|---|---:|---:|---:|
| B1, B2, B3, B5 and B6: 25 viewports at 100–200 %, both routes | Chromium | 0 | 0 | 0 |
| 820×1180 and 1180×820 at 150 %, both routes | WebKit | 0 | 0 | 0 |
| 320×800 at 125 %, `#/` / Trash | WebKit | 0 / 0 | 38 / 22 (60 %) | 0 / 0 |
| 744×1024 at 142.5 %, `#/` / Trash | WebKit | 0 / 0 | 27 / 8 (12 %) | 0 / 0 |
| 820×1180 at 145 %, `#/` / Trash | WebKit | 0 / 0 | 18 / 2 (74 %) | 0 / 0 |
| 1180×820 at 145 %, `#/` / Trash | WebKit | 0 / 0 | 18 / 12 (74 %) | 0 / 0 |
| 1180×820 at 149 %, `#/` / Trash | WebKit | 0 / 0 | 30 / 12 (81 %) | 0 / 0 |
| 600×900 at 147.5 %, `#/` / Trash | WebKit | 0 / 0 | 30 / 18 (76 %) | 0 / 0 |
| 600×900 at 160 %, `#/` / Trash | WebKit | 2 / 18 | 0 / 2 | 0 / 0 |

In each of these WebKit cases (all above 100 % text) the root's scroll padding was shorter than the band (for example
144 px against 190.8 px at 145 %), while `#main-content`'s padding matched it, which is why the last row stayed clear.

Probe E: entries with overlap 0 but a hit at the centre are controls cut by the viewport's top edge (e.g. "Restore Gone
04", top −27.1, centre −5.1), where `elementFromPoint` returns null; they are a probe artefact, not cover, and the
counts above use overlap only.

### Failure-proof table (re-check 1)

All on `chromium-landscape`, `--retries=0`, in the `/tmp` tree; files restored and `cmp`-checked; clean rebuild rc 0.

| Row | Mutation | Expected | Result |
|---|---|---|---|
| Band (builder's, reproduced) | delete the root `scroll-padding-block-end` and the `#main-content` `padding-block-end` | FAIL | FAIL `:750`, "last row covered on ./#/ at 320" (≤ 647.015625, received 759.890625) |
| Toast (builder's, reproduced) | `var(--nen-status-band, 0px)` → `0px` in the toast's offset | FAIL | FAIL `:893`, "toast overlaps banner at 320" (≤ 647.015625, received 724) |
| Settings (builder's, reproduced) | delete both `.detailBody` band lines | FAIL | FAIL `:831`, padBottom > 80, received 20 |
| R1 (mine) | delete only the root `scroll-padding-block-end` | FAIL | FAIL `:789`, "focused control under banner on ./#/trash at 320" |
| R2 (mine) | compact term 167 → 130 px | FAIL | **passed** (1 passed, 7.3 s): minor 17 |
| I6a (mine) | install hint `box-shadow` back to `var(--shadow-lg), var(--glass-inner-highlight)` | FAIL | FAIL `:975`: expected `rgba(0, 0, 0, 0.12) 0px 8px 24px 0px`, received that plus `, rgba(255, 255, 255, 0.88) 0px 1px 0px 0px inset` |
| I6b (mine) | remove the `.menuItem:active:not(:disabled) .menuShortcut` selector (the pre-D4b rule) | FAIL | FAIL `:947`: expected `rgb(78, 84, 92)`, received `rgb(99, 106, 115)` (light) |

The builder's other rows are taken as reported.

### Train 11 seam

| Seam (UTC) | Train 11 | `git merge-tree --write-tree` with `613b346` | `build:e2e` | d4b spec | t10a spec |
|---|---|---|---|---|---|
| 1 (11:03:21–11:04:10) | `74133a8` | tree `8927348`, no conflicts | rc 0, 410 precache entries (10180.68 KiB) | 10 passed (21.5 s) | 3 passed (19.6 s) |
| 2 (11:26:23–11:27:08) | `e2bfce9` (D4c merged, 11:12:07Z) | tree `0ab0d04`, no conflicts | rc 0, 410 precache entries (10201.08 KiB) | 10 passed (20.4 s) | 3 passed (18.8 s) |

- Both seams: `e2e/d4b-library.spec.ts` and `e2e/t10a-notifications.spec.ts` on `chromium-landscape`, `--workers=2`,
  `--retries=0`, port 5952, in `/tmp` copies of the merge trees with hard-linked `node_modules`; `package.json` and the
  lock match train 11's.
- Seam 2: D4c's only change to a status file is an icon button's `border-radius` in `src/ui/status/Status.module.css`
  (full → md), so the banner heights do not change. The built CSS carries `--nen-status-band` (main and settings
  chunks).
- Train 11 then moved twice more: `609531d` (11:28:49Z, B7f fix round 1) and `29552b9` (11:30:00Z, Q1 follow-up 1).
  The merge with `29552b9` gives tree `be7896b`, no conflicts, and 9 files differ from train 11, all D4b's. Against
  seam 2's tree it differs only in `docs/notes/B7f.md`, `docs/notes/Q1.md`, `src/features/export/pdf/budget.test.ts`
  and two files in `src/test/bench/`, none of which is an input to the e2e build or the two specs. I did not re-run it.
- In the train, `StatusHost.tsx:71–93` wraps `.host` and the toast in T10a's `<NotificationsRegion>` (`c621504`), an
  unstyled `<section aria-label="Notifications">` (`src/ui/overlays/NotificationsRegion.tsx:111`, `:145`). `.host`
  still renders only while a variant is active, so `:root:has(.host)` and the toast's offset still work. The seam's d4b
  spec checks the band and the toast at 100 % text.

### Unverified (re-check 1)

- Real iPad: how a user reaches 125–200 % root text in the installed PWA (page zoom scales px too); iPad fonts, which
  move the wrap points and heights; `env(safe-area-inset-bottom)` above 24 pt; VoiceOver.
- The toast and the Settings sheet at large text (derived from the band, not probed).
- The builder's failure-proof rows other than Band, Toast and Settings.
- Probes C and F ran in Chromium only; B4 and the WebKit B passes of both drafts are the WebKit evidence.
  `webkit-portrait` was not run.
- Whether Safari on an iPad resolves rem on the root element against 16 px, as Playwright's WebKit 27.2 does; the em
  term is right either way.

### Follow-ups for KNOWN_ISSUES (re-check 1)

- (D4b) The band is in px, so the banner hides focus from 125 % root text at 320 pt and from 145–150 % at 744 pt and
  wider (issue 1). Replace `StatusHost.module.css:36–57` with the proven block (rem band, em scroll padding on the
  root). Author, fix round 2.
- (D4b) The band test shows only the update banner, at 100 % text, and stops after 16 Tab presses (minor 17). Author,
  fix round 2.
- (D4b) The note's Band row cites `:739` (now `:750`), and check 10 misses `:169` (nit 18). Author, fix round 2.
- (D4d) Publish the banner's measured height from `StatusHost.tsx` (ResizeObserver) as `--nen-status-band` and drop
  the constants; a px value also removes the need for em on the root. Already the builder's follow-up
  (`docs/notes/D4b.md:328–330`).

## Re-check 2 (fix round 2, head `df66051`)

**Re-check 2 verdict: PASS.** 0 blockers, 0 major, 0 minor, 2 nits (both new: 19 and 20).

- **Reviewer:** claude-opus-5-5 (Antigravity), Orca task `task_3f0800287b07`, dispatch `ctx_5ab4da644ae7`, 2026-12-09
  (UTC).
- **Head re-checked:** `df66051` on `Kav-1n/d4b-library`. Fix commits after re-check 1 (`51ada38`): `7a56f89` (CSS),
  `2ad0fe0` and `d5017bc` (spec), `df66051` (note).
- **Scope:** `git diff --name-only 51ada38 df66051` lists 3 files, all inside D4b's paths:
  `src/app/status/StatusHost.module.css`, `e2e/d4b-library.spec.ts` and `docs/notes/D4b.md`. No TSX, token, string or
  icon change, and no `skip`, `only` or `fixme`.
- **Side effects:** my light runs rebuilt the worktree's git-ignored `dist/`, `dist-e2e/` and `test-results/`. Apart
  from this section, the only tracked change is line 1, which now reads `VERDICT: PASS (re-check 2)`: the review
  template puts the verdict on the first line, and D4a's review does the same. Probes, mutants and the train 12 seam
  ran only in `/tmp/nen-d4brc2` (`git archive` plus hard-linked `node_modules`), deleted when I finished.

### In brief

Fix round 2 closes all three findings of re-check 1. `StatusHost.module.css:36–71` is my proposed block, verbatim, and
it holds wherever I measured. Probe F puts the band above the tallest banner at all 208 pairs of width (320–1366 pt)
and root text (100–200 %), by 15.7 pt or more. Probe B finds no focus stop hidden or partly covered, and the last row
clear, in all 56 route-cases in Chromium and all 46 in WebKit, including every size the brief names. The price is
30–33 pt more bottom padding at 100 % text while a banner shows, at compact and at regular and wider widths. The
rebuilt band test fails on each change that matters: the old px band (both engines), rem in the root's own scroll
padding (WebKit) and my R2 mutant, which passed the old test. Its cases run at their stated text sizes, and its Tab
loop reaches the last control of the last row on both routes. Nit 18 is fixed. Two new nits: the block's comment
overstates what the px floors do (my wording), and no case covers the medium term below 150 %. The train 12 seam
(head `e80a85b`) merges cleanly; the d4b spec passes in Chromium and WebKit, and the d4c spec in Chromium.

### Issue 1: fixed

- **The block:** `diff` of re-check 1's proposed block (`docs/notes/D4b-review.md:684–719`, indent removed) against
  `src/app/status/StatusHost.module.css:36–71` prints nothing. Lines 1–35 are unchanged, and the `#main-content` rule
  moved from `:59–61` to `:73–75` (the note's `docs/notes/D4b.md:349` still says `:59-61`; not counted).
- **Terms in force:** `src/app/layout/widthClass.ts:40–45` sets `data-large-text` from a 24 px root, and the width
  classes come from `BREAKPOINT_PX` (`src/design/tokens.ts:480–486`). The width and large-text rules have equal
  specificity, so the later large-text rules (`:63–71`) win from 150 %:

  | Width class | Below 150 % root text | From 150 % |
  |---|---|---|
  | regular and wider (744 pt and wider) | `max(74px, 6.5rem)` | `max(74px, 10rem)` |
  | medium (507–743 pt) | `max(130px, 8.2rem)` | `max(130px, 10rem)` |
  | compact (below 507 pt) | `max(167px, 12.5rem)` | `max(167px, 13.5rem)` |

  Each term adds the banner's bottom offset (24 pt in these runs) and `var(--space-4)` (16 pt). The root's own scroll
  padding uses the same terms in em (`:46–49`).
- **Probe F** (Chromium; 13 widths from 320 to 1366 pt × 16 root sizes from 100 to 200 %; tallest of the four
  variants, which is "Can't save" in 202 rows and the update banner in 6): 208 rows.
  - The root size is 16 px × the percentage and `data-large-text` flips at exactly 150 % on every row.
  - Clearance (band − 24 − banner height) is at least 15.7 pt on every row, lowest at 744–1366 pt and 145 %; no row is
    negative.
  - The root's scroll padding equals the band on every row.
  - All 80 cells of re-check 1's table (`:831–846`) match its banner height and proposed clearance to 0.05 pt.
- **Probe B:** no focus stop hidden or partly covered, and the last row clear, in every route-case in both engines,
  including 125 % at 320×800, 145, 147.5 and 149 % at 820×1180 and 1180×820, 147.5 and 160 % at 600×900, and 200 % at
  820×1180 (tables below).
- **Cost while a banner shows** (the band at 100 % text, probe F):

  | Width class | `51ada38` (px band) | `df66051` | More bottom padding |
  |---|---:|---:|---:|
  | compact (320–506 pt) | 207 | 240 | +33 |
  | medium (507–743 pt) | 170 | 171.2 | +1.2 |
  | regular and wider (744 pt and wider) | 114 | 144 | +30 |

  This is my re-check 1 figure (`:736–737`). The builder's note does not state it. It is the price of a constant
  band, and D4d's measured height removes it.
- **Screenshots:** I opened `.shots/D4b-fix2/cant-save-clear-light-320x800-200pct.png` and
  `cant-save-clear-dark-1180x820-150pct.png`; in both the last card sits clear of the banner, as the note says.

### Minor 17: fixed

- **The test now** (`e2e/d4b-library.spec.ts:712–911`):
  - It seeds 40 notebooks and 12 in Trash (`:718–731`), and on `#/` and `#/trash` shows "Can't save"
    (`ensureCantSaveBanner`, `:261–270`, via `setSave('error')`) after each `goto` (`:749–752`).
  - It runs 12 cases on each route (`:734–747`): 320×800 at 100, 125, 150 and 200 %; 600×900 at 150, 160 and 200 %;
    820×1180 at 145, 150 and 200 %; 1180×820 at 150 and 200 %.
  - Per case: the last row at maximum scroll must end above the banner and not be hit at its first control's centre
    (`:794`, `:797`). Then Tab runs from `#main-content` until focus leaves it; a focused control that still intersects
    the banner after an 800 ms settle fails the test (`:808–856`, failing at `:853`).
  - Settings: 820×1180 at 100 and 150 %, 1180×820 at 100 % (`:860–909`). The toast test adds 820×1180 at 150 % with
    "Can't save" shown after Restore (`d5017bc`).
- **Text size per case:** `setRootTextPercent` (`:272–283`) sets the root's font size and asserts `data-large-text`
  from 150 % and its absence below. The attribute alone cannot tell 100 % from 125 % or 145 %, so I logged the
  computed root size in each case of the instrumented run below: 16, 20, 23.2, 24, 25.6 and 32 px at 100, 125, 145,
  150, 160 and 200 %, in all 24 route-cases in both engines. The failure proofs show the same thing from the other
  side: row (a) passes 320×800 at 100 % and fails at 125 %, and the builder's row (d) fails at 820×1180 and 145 %, the
  only case where its term is in force.
- **Tab coverage:** the loop asserts fewer than 200 steps (`:856`) but no lower bound, so a loop that left
  `#main-content` early would pass. In a copy of the spec in `/tmp` (assertions unchanged), I logged after each case
  the last focused control inside `#main-content`, its `li`, the computed root size, the band and the root's scroll
  padding. In all 24 route-cases in both engines the loop reached the last control of the last row: "Options for Grid
  Note 01" in `li` 40 of 40 on `#/` (82 steps at compact and medium, 85 at regular and expanded), and "Delete now,
  Trash Note 12" in `li` 12 of 12 in Trash (26 steps). The scroll padding equalled the band in every case. Both copies
  passed (Chromium 1.1 m, WebKit 1.3 m). Asserting that the last focused control sits in the last `li` would make
  this explicit; not counted.
- **Failure proofs:** I reran the builder's rows (a) and (c) and my R2 against the unmodified spec and added (e) for
  nit 20. Each row that should fail fails at the line and case the builder reports, and R2, which passed the old test,
  now fails in both forms (table below).

### Nit 18 and the note: fixed

- The Band row (`docs/notes/D4b.md:300`) now cites `:750`, adding "`:739` prior to commit `bc1967f`".
- Check 10 (`:282–283`) now says "0 prose lines > 120 chars; only `:169` exceeds 120, verbatim Playwright output inside
  a `text` fence".
- `LC_ALL=C.UTF-8 awk 'length>120 && !/^\|/' docs/notes/D4b.md` prints only `:169`. In the Fix round 2 section
  (`:340–420`), only the table rows `:389–393` exceed 120 characters; re-check 1 also exempted tables.
  `StatusHost.module.css` and the spec have no line over 120.
- Items 1 and 3–6 of the note's fix round 2 checks (`:374–380`) match my runs; its editor bundle reads 223.4 KB where
  mine reads 223.3 KB, a rounding-level difference. Items 2 and 7–9 are taken as reported.

### 19. Nit (new): the block's comment says the px floors keep 100 % text

- `src/app/status/StatusHost.module.css:37–38` says "px floors keep 100 % text". At 100 % every rem term is larger than
  its floor (6.5rem = 104 > 74 px, 8.2rem = 131.2 > 130 px, 12.5rem = 200 > 167 px). The floors bind only below about
  71 % (regular and wider), 99 % (medium) and 83.5 % (compact) root text, and never from 150 %.
- The wording is mine: it comes from re-check 1's block, which the builder copied verbatim, as asked.
- Suggested: "px floors (the old 100 % band) hold it at smaller root text". Or leave it to D4d, which removes the
  constants.

### 20. Nit (new): the medium term below 150 % is not tested

- The medium rem term (`StatusHost.module.css:54`, `8.2`) is in force only at 507–743 pt below 150 % root text. The
  only medium cases in the matrix are 600×900 at 150, 160 and 200 %, where the large-text rule (`:63–65`) sets 10.
- My mutant (e), 8.2 → 6.5, passes the unmodified band test (Chromium, 1 passed, 39.2 s). With 6.5, the band at
  600 pt and 147.5 % would be 193.4 pt against a 179.3 pt "Can't save" banner, about 10 pt short (probe F's heights;
  the banner gains a line between 145 and 147.5 % at 600 pt), so focus there would be partly covered. The shipped 8.2
  leaves 30.3 pt, and probe B's 600×900 at 147.5 % is clean in both engines.
- Suggested: add `{ width: 600, height: 900, pct: 147.5 }` to the case list (`:734–747`), or leave it to D4d.

### Probe B tables (re-check 2, shipped block)

Replayed from re-check 1 in the `/tmp` tree: 40 notebooks on `#/` and 12 in Trash; the tallest variant at each case
("Can't save" in all 102 route-cases); Tab from `#main-content` through every control until focus leaves it,
measuring each focused control against the banner (`host.firstElementChild`); then the last row at maximum scroll.
Hidden: overlap 1.0; partly: overlap above 0; clearance: banner top − last row bottom at maximum scroll.

| Group | Cases (both routes) | Engine | Route-cases | Focus stops | Hidden | Partly | Last row covered | Lowest clearance (pt) |
|---|---|---|---:|---:|---:|---:|---:|---:|
| B1 | 320×800, 744×1024, 820×1180, 1024×768, 1180×820 at 100 % | Chromium | 10 | 540 | 0 | 0 | 0 | 45.6 |
| B1 | the same | WebKit | 10 | 540 | 0 | 0 | 0 | 44.6 |
| B2 | 744×1133, 820×1180, 1024×768, 1180×820 at 200 %; 820×1180, 1180×820 at 150 % | Chromium | 12 | 654 | 0 | 0 | 0 | 62.0 |
| B2 | the same | WebKit | 12 | 654 | 0 | 0 | 0 | 61.0 |
| B3 | 320×800, 820×1180, 1180×820 at 125 % | Chromium | 6 | 323 | 0 | 0 | 0 | 24.5 |
| B4 | 320×800 at 125 %; 820×1180, 1180×820 at 150 % | WebKit | 6 | 324 | 0 | 0 | 0 | 23.5 |
| B5 | 320×800 at 150 and 200 %; 507×1000 at 137.5 and 200 %; 744×1024 at 137.5 % | Chromium | 10 | 533 | 0 | 0 | 0 | 30.7 |
| B6 | 744×1024 at 142.5 %; 820×1180 at 145 %; 1180×820 at 145 and 149 %; 600×900 at 147.5 and 160 % | Chromium | 12 | 646 | 0 | 0 | 0 | 15.6 |
| B6 | the same | WebKit | 12 | 646 | 0 | 0 | 0 | 14.6 |
| B7 | 820×1180 at 147.5 and 149 %; 1180×820 at 147.5 % | Chromium | 6 | 326 | 0 | 0 | 0 | 15.5 |
| B7 | the same | WebKit | 6 | 326 | 0 | 0 | 0 | 14.6 |
| All | 28 viewport and text-size pairs (Chromium), 23 (WebKit) | both | 56 / 46 | 3,022 / 2,490 | 0 | 0 | 0 | 15.5 / 14.6 |

- In every route-case the root's scroll padding equalled the band and the page reached its maximum scroll.
- WebKit's banners are about 1 pt taller than Chromium's, so its clearances are about 1 pt lower.
- At maximum scroll, 6 controls per engine had overlap 0 but a hit at their centre. In Chromium: "Restore" and
  "Delete now" for Gone 01 (744×1024 at 100 %, Trash) and Gone 04 (1180×820 at 125 %, Trash), one card's open target
  (320×800 at 125 %, `#/`) and "Empty Trash" (820×1180 at 145 %). WebKit had the same, with Gone 07 (600×900 at
  147.5 %, Trash) in place of Gone 04. Replays that log their rects (`p-hit`, both engines) show each one cut by the
  viewport's top edge, with its centre above it (y −0.6 to −20.5), where `elementFromPoint` returns null; for example
  "Restore Gone 04" at top −30.6 and centre −8.6. It is the same probe artefact as re-check 1's probe E; no focus stop
  had a hit.

### Failure-proof table (re-check 2)

`-g "reserves band"`, `--retries=0`, port 5911, in the `/tmp` tree with the spec at `df66051` (unmodified); a fresh
`build:e2e` (rc 0) per row; `StatusHost.module.css` restored and `cmp`-checked afterwards (12:35:08–12:37:08).

| Row | Mutation of `StatusHost.module.css` | Engine | Expected | Result |
|---|---|---|---|---|
| (a), builder's | the whole file from `51ada38` (px band) | WebKit | FAIL | FAIL `:794`, "last row covered on ./#/ 320x800 @ 125%" (≤ 534.9375, received 592.5625) |
| (a), builder's | the same | Chromium | FAIL | FAIL `:794`, the same case (≤ 535.9375, received 592.5625) |
| (c), builder's, in my form | the root's term `* 1em` → `* 1rem` (`:48`) | WebKit | FAIL | FAIL `:853`, "focused control intersects banner on ./#/ 320x800 @ 125% (step 6)" |
| R2-px, mine (= builder's (b)) | `51ada38`'s compact term 167 → 130 px | Chromium | FAIL | FAIL `:794`, "last row covered on ./#/ 320x800 @ 100%" (≤ 610.578125, received 630.140625) |
| R2-rem, mine | compact floor 167 → 130 px and term 12.5 → 8.125 (130 px at 100 %) | Chromium | FAIL | FAIL `:794`, the same case and values |
| (e), mine | medium term 8.2 → 6.5 (`:54`) | Chromium | nit 20 | passed (1 passed, 39.2 s) |

- The builder's row (c) replaces the root's scroll padding with `var(--nen-status-band)`; mine keeps the expression and
  swaps em for rem. Both put rem on the root, and both fail at `:853` at the same case and step.
- Rows (a), (b) and (c) match the builder's table (`docs/notes/D4b.md:389–392`), values included. Row (d) is taken as
  reported.

### Runs (re-check 2)

| UTC | Where | Command | Result |
|---|---|---|---|
| 12:12:06–12:12:23 | worktree | `check-changed.sh -b 51ada38 -V` | PASS, rc 0: 3 changed files, 1 of them code; Prettier, ESLint `--cache`, `tsc` 4/4 |
| 12:12:37–12:12:42 | worktree | `npm run build && npm run check:bundle` | PASS: Library 192.8 KB ≤ 200, editor 223.3 KB ≤ 250, precache 9.89 MB (383 files) ≤ 12 MB |
| 12:12:57–12:13:01 | worktree | `npm run build:e2e` | rc 0, 408 precache entries (10166.73 KiB) |
| 12:13:10–12:14:15 | worktree | d4b spec, `webkit-landscape`, `--workers=2`, port 5911 | 10 passed (1.1 m) |
| 12:14:23–12:15:10 | worktree | d4b spec, `chromium-landscape`, port 5911 | 10 passed (45.3 s) |
| 12:16:34–12:16:39 | `/tmp` tree (`git archive df66051`) | `npm run build:e2e` | rc 0, 408 precache entries |
| 12:17:01–12:18:02 | `/tmp` tree | probe F, Chromium | 1 passed (1.0 m), 208 rows |
| 12:18:02–12:19:36 | `/tmp` tree | probe B, Chromium (B1, B2, B3, B5, B6, B7) | 6 passed (1.5 m) |
| 12:19:36–12:30:41 | `/tmp` tree | probe B, WebKit (B1, B2, B4, B6, B7) | 5 passed (11.1 m) |
| 12:30:41–12:33:05 | `/tmp` tree | instrumented band test (assertions unchanged), Chromium, then WebKit | 1 passed (1.1 m); 1 passed (1.3 m) |
| 12:33:20–12:33:34 | `/tmp` tree | `p-hit` replay, Chromium, then WebKit | 1 passed (4.1 s); 1 passed (7.7 s) |
| 12:35:08–12:37:08 | `/tmp` tree | failure proofs, 6 rows | as tabled above |
| 12:38:04–12:41:20 | `/tmp` seam | train 12 seam: `build:e2e`, d4b spec twice, d4c spec, strings Vitest | as tabled below |
| 12:41:46–12:41:58 | `/tmp` tree | `build:e2e` (shipped CSS), then the `p-hit` replay with 1180×820 at 125 % added, Chromium | rc 0, 408 precache entries; 1 passed (4.7 s) |

All Playwright runs used `--workers=2` under `nice -n 10`, one at a time; none went through the heavy queue.

### Train 12 seam

| Seam (UTC) | Train 12 | `git merge-tree --write-tree` with `df66051` | `build:e2e` | d4b, Chromium | d4b, WebKit | d4c, Chromium |
|---|---|---|---|---|---|---|
| 12:38:04–12:41:20 | `e80a85b` (12:36:58Z, V1 Phase B part 1 merged) | tree `6a7190f`, no conflicts | rc 0, 410 precache entries (10202.55 KiB) | 10 passed (54.5 s) | 10 passed (1.3 m) | 12 passed (51.7 s) |

- Port 5912, `--workers=2`, `--retries=0`, in `/tmp/nen-d4brc2/seam` (`git archive` of the tree plus `node_modules`
  hard-linked from D4b's worktree). The lock is the same in D4b, train 12 and the tree; `package.json` in the tree is
  train 12's (D4b's differs only in the `test:faults` and `bench` scripts).
- 9 files differ from train 12, all D4b's: the two notes, the d4b spec, and the Library, SmartViews, installHint,
  Settings, StatusHost and Overlays CSS modules. StatusHost and the spec equal `df66051`; the built CSS carries
  `--nen-status-floor` (1 chunk).
- `npx vitest run src/ui/strings --maxWorkers=2` in the seam (V1 changed `strings.test.ts`): 3 files and 15 tests
  passed. D4b changes no string and not `ia.md`.
- Train 12 moved three times during this re-check: `a4a6a0d` (12:21:09Z, V1 merged at `135a15c`), `871fe0b`
  (12:33:30Z, docs only) and `e80a85b` (12:36:58Z: `e2e/support/geometry.ts`, `src/ui/strings/strings.test.ts`,
  design docs, V1's note). Their merges with `df66051` gave trees `748e34c` and `6e46ee4`, also without conflicts; I
  ran only `e80a85b`'s. No file changed on train 12 since the merge base (`9a13438`) is one D4b changes.
- The builder's seam (`docs/notes/D4b.md:395–404`) merged with `Kav-1n/train-11` at `0818570`, an ancestor of train
  12's head (tree `b3c341e1`; d4b 10, t10a 3 and d4c 12 passed); train 12 has since taken V1.

### Unverified (re-check 2)

- Real iPad: iPad fonts, which move the wrap points and heights; `env(safe-area-inset-bottom)` above 24 pt; VoiceOver;
  how a user reaches 125–200 % root text in the installed PWA.
- Probe F ran in Chromium only; WebKit's evidence is probe B, the band test and the failure proofs.
- `webkit-portrait` was not run by me (the builder reports 10 passed).
- The builder's failure-proof row (d), taken as reported.
- The toast and the Settings sheet at large text only as far as the spec checks them (820×1180 at 150 %).

### Follow-ups for KNOWN_ISSUES (re-check 2)

- (D4b) The block's comment says the px floors keep 100 % text; they bind only below 71–99 % (nit 19). Author, or
  D4d.
- (D4b) No band case covers the medium term below 150 % (nit 20): add 600×900 at 147.5 %. Author, or D4d.
- (D4d) Publish the banner's measured height from `StatusHost.tsx` (ResizeObserver) as `--nen-status-band` and drop
  the constants. That removes the 30–33 pt surplus at 100 % text, the em term on the root and nits 19 and 20. Already
  the builder's follow-up (`docs/notes/D4b.md:417–419`).
- (Library, not counted) At 320 pt and 200 % the card title's long word "NotEnoughNotes" is cut at the card's edge
  without an ellipsis (`.openTarget`, `src/app/library/Library.module.css:281–293`: `-webkit-line-clamp: 2` and
  `overflow: hidden`, no `overflow-wrap`; from B9's `04c61b3`, before D4b). Seen in the builder's 200 % screenshot.
