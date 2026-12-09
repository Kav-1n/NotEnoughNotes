VERDICT: PASS (re-check 2)

# D4a review: D4 apply part A, tokens, Inter and design docs

- Reviewer: Antigravity, Claude Opus 5.5 (the builder was gemini-4-neon). Review work: 2026-12-09, 00:14 to 01:35 UTC.
- Issues: **0 blocker, 1 major, 6 minor, 4 nit.** The major alone makes this FIX NEEDED. D4a's tokens break two more
  E2E specs (`e2e/b13/settings.spec.ts`, `e2e/u2-presets.spec.ts`), and the note neither fixes nor lists them
  (Ruling 12), so the merge-gate CI would fail. The fix is a few exact value swaps.
- Everything else I checked holds: tokens exact, paper/ink/brand frozen, every guard row caught, Inter loading on
  Chromium and WebKit from the precache, axe clean, bundle +67 / −36 B gzip. See "Checked and fine".

## 1. Head, base and start state

- Head reviewed: `28801fe` on `Kav-1n/d4a-tokens` ("docs(design): add D4a hand-off note"). The last code commit is
  `4046bc8`; `28801fe` adds only `docs/notes/D4a.md`.
- Base `63cc156`: `git merge-base HEAD Kav1n/train-9-stage` printed `63cc15610aab684b99da88de9029b4ef062d8e49`. OK.
  The stage moved during the review (`c8ac422` at 00:46, Prettier only; `81f4fa9` at 01:15:59, the B8 merge). The
  merge base did not change.
- `git status --short` at the start: empty. `git log --merges --oneline 63cc156..HEAD`: empty.
- `git diff --stat 63cc156 HEAD`: 27 files, +2879 / −740, in seven commits (2026-12-08):

| Commit | Time | Subject |
|---|---|---|
| `1c629d1` | 23:13:34 | test(design): add D4 shot harness and frozen palette fixture at base 63cc156 (3 files, +1189) |
| `e727525` | 23:19:59 | feat(design): apply D4a neutral tokens, Inter UI face, brand-mark pin, and contrast/CSS-var guards |
| `7349b3f` | 23:24:37 | test(design): add D4a token, material, Inter, brand-mark, and axe E2E suite |
| `7d51fa7` | 23:24:37 | docs(design): update design docs for D4a neutral chrome, Inter UI face, and D4 chrome decisions |
| `460c017` | 23:31:42 | fix(design): align nodeFs utf8 literal and e2e DOM typing for strict typecheck |
| `4046bc8` | 23:37:31 | test(design): accept minified #fff for --glass-bg in high-contrast E2E check |
| `28801fe` | 23:44:18 | docs(design): add D4a hand-off note |

- The before set (`.shots/D4/before/`, 11 PNGs, 23:10:42–49) predates commit 1 and the token commit. The after set
  (`.shots/D4/after-d4a/`, 11 PNGs, 23:42:09–17) was taken on `4046bc8`. I wrote nothing into either set.

## 2. Runs

### 2.1 The note's runs (`docs/notes/D4a.md:88–109`)

| Note item | Note's result | Head it ran on |
|---|---|---|
| 1 `npm run tokens && git diff --exit-code` on the generated files | PASS, no diff | not named |
| 2 `contrast.py` | 320/320 | not named |
| 3 `npm run typecheck`, 4 `npm run lint` | PASS | not named |
| 5 Vitest, the 8 paths, `--maxWorkers=2` | 9 files, 77 tests, 6.48s | not named |
| 6–9 build, `check:bundle`, `check:dist`, `build:e2e` | PASS | `4046bc8` for the bundle table (:57); others not named |
| 10 chromium-landscape: d4a-tokens, shell, pwa-shell, u1, b5-text, b3s | 5, 6, 17, 13, 12 + 2 skipped, 21 | not named |
| 10 `D4_SHOTS=before` | 1 passed, 11 PNGs | `63cc156` plus the harness (PNG times are before commit 1) |
| 10 `D4_SHOTS=after-d4a` | 1 passed, 11 PNGs | `4046bc8` |

The unnamed runs probably ran on `4046bc8`: `460c017` and `4046bc8` are fix-and-rerun commits (unverified, nit 11).
No queued run and no `npm run ci`, as the early-start rulings say. That is not a finding.

### 2.2 My light runs: the spec's "Checks to run", all on `28801fe`

Every command ran in the foreground, one at a time, under `nice -n 10` and `timeout`, with `E2E_PORT=5910` and
`E2E_WORKERS=2`. `$P` is `npx playwright test --project chromium-landscape --workers=2`.

| # | Command | Exit | Output tail |
|---|---|---|---|
| 1 | `git log --oneline -1; git status --short; git merge-base HEAD Kav1n/train-9-stage` | 0 | `28801fe (HEAD -> Kav-1n/d4a-tokens) docs(design): add D4a hand-off note`; empty; `63cc15610aab…` |
| 2 | `git log 63cc156..HEAD`; `git log --merges --oneline 63cc156..HEAD` | 0 | the 7 commits above; empty |
| 3 | `git diff --name-only 63cc156...HEAD \| grep -vxE "$A"` | 1 | nothing printed (no file outside Allowed paths) |
| 4 | `git diff --stat 63cc156...HEAD -- scripts/tokens.ts src/design/fonts.css scripts/csp.ts … src/design/global.css` | 0 | nothing printed |
| 5 | `npm run typecheck` | 0 | `All 4 TypeScript projects passed.` |
| 6 | `npm run lint` | 0 | `> eslint . --max-warnings 0`, no findings (11 min at load 30–58) |
| 7 | `npx prettier --check --ignore-unknown $(git diff --name-only --diff-filter=ACMR 63cc156...HEAD)` | 0 | `All matched files use Prettier code style!` |
| 8 | `npm run tokens && git diff --exit-code` | 0 | `Wrote src/design/tokens.css and src/design/tokens.ts.`; no diff |
| 9 | `python3 docs/design/tools/contrast.py \| tail -n 5` | 0 | `SUMMARY: 320/320 checks PASSED, 0 FAILED` |
| 10 | `npx vitest run --maxWorkers=2 src/design scripts/tokens.test.ts … src/ui/strings/strings.test.ts` | 0 | `Test Files 9 passed (9)`, `Tests 77 passed (77)`, 16.31s |
| 11 | `npm run build && npm run check:dist && npm run check:bundle` | 0 | `check:dist passed (322 files checked; CSP verified in index.html).`; initial 189.6 KB, editor 183.6 KB, precache 6.13 MB, all PASS |
| 12 | `npm run build:e2e` | 0 | precache 343 entries (6310.37 KiB) |
| 13 | `$P e2e/d4a-tokens.spec.ts` | 0 | `5 passed (26.5s)` |
| 14 | `$P e2e/shell.spec.ts` | 0 | `6 passed (28.2s)`; the known `:29` axe flake did not occur |
| 15 | `$P e2e/pwa-shell.spec.ts` | 0 | `17 passed (1.0m)` |
| 16 | `$P e2e/u1-a11y-and-shell.spec.ts` | 0 | `13 passed (2.0m)` |
| 17 | `$P e2e/b5-text.spec.ts` | 0 | `2 skipped`, `12 passed (59.9s)` |
| 18 | `$P e2e/b3s-selection-fix.spec.ts` | 0 | `21 passed (1.5m)` |
| 19 | `$P e2e/d4-shots.spec.ts` (no `D4_SHOTS`) | 0 | `1 skipped` |
| 20 | `D4_SHOTS=review-d4a $P e2e/d4-shots.spec.ts` | not run | no shot looked wrong |
| 21 | WebKit, the one run: `e2e/d4a-tokens.spec.ts` on `webkit-landscape`, probe-config form | 0 | `6 passed (45.7s)`: the spec's 5 tests plus my face-load test |
| 22 | the 11 `git merge-tree --write-tree --name-only` commands | 0 or 1 | §5 |

- The counts equal the note's. The durations are longer (Vitest 16.31s against 6.48s) because the server load was 30
  to 58 on 8 vCPUs.
- WebKit form: `/tmp/nen-d4ar/webkit/playwright.webkit.config.ts` spreads `playwright.config.ts` (same projects and
  `webServer`, with `cwd` set to the worktree). It sets `testDir` to `/tmp/nen-d4ar/webkit`, which holds a copy of the
  spec with absolute `e2e/support` imports plus one face-load test. It also sets `reporter: [['list']]`. Run once,
  00:57:37 to 00:58:27.

### 2.3 Extra runs (single files, `28801fe`)

| Command | Exit | Output tail |
|---|---|---|
| `vitest related` (`--maxWorkers=2`) on `src/design/tokens.ts`, `src/design/tokens.css`, `src/ui/brand/Wordmark.module.css` | 0 | `Tests 3427 passed (3427)`, 282 files, 428.75s |
| `$P e2e/b13/settings.spec.ts` | 1 | `1 failed`: `:54` "[SET-1] System/Light/Dark persists with theme-color…", at `141:53` `Expected: true`, `Received: false`; `6 passed (55.1s)` |
| `$P e2e/u2-presets.spec.ts` | 1 | `1 failed`: `:536` "[TOOL-2] large text badge cap … ring specificity", at `664:35` `Expected: "rgb(245, 243, 250)"`, `Received: "rgb(244, 244, 246)"`; `3 passed (28.5s)` |
| probe config, chromium-landscape: axe ×10, Inter face load, brand lockups, focus walk | 0 | `4 passed (39.2s)` |
| probe config: axe incomplete nodes, manual contrast | 0 | `1 passed (11.4s)` |
| failure proofs, unit rows (§8) | n/a | 00:39:17–00:41:45; `git status` and `git diff --stat` empty after |
| failure proofs, E2E mutants (§8), built into `/tmp/nen-d4ar/dist-e2e-mut` | n/a | 00:59:50–01:01:02; tree clean after |

## 3. Probe table

| # | Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | Fixture is the base snapshot | `buildFrozenSnapshot` on `63cc156`'s `tokens.json` and `tokens.ts`, against the committed fixture | identical | identical; `git diff 1c629d1 HEAD -- src/design/frozenPalette.fixture.json` is empty | OK |
| P2 | `PAPER_TOKENS`, `INK_TOKENS` | the `tokens.ts` exports at base and head | byte-identical | byte-identical | OK |
| P3 | Token delta set | key-by-key diff of `tokens.json`, base to head | the spec table, the paper repoint, 4 brand keys, meta | exactly that; no `color.primitive.*` change; meta 1.1.0 (:5), 2026-12-08 (:6) | OK |
| P4 | Light `border.control` (ruling 1) | contrast | ≥ 3:1 on surfaceSubtle, surface, app | `#848A93` (:112) 3.04 / 3.39 / 3.33; README's `#858B94` would be 2.9989; dark `#747885` (:174) | OK |
| P5 | RT and HC rows (ruling 2) | read `tokens.json:421–434` | the neutral mapping | as the table: HC borders `#111114` / `#F4F4F6`, HC focus rings kept | OK |
| P6 | Paper aliases (Deliverable 3) | resolve the repointed aliases | `#F0EEF7`, `#8C85A3`, `#1D1C24`, `#7A748F` | equal (light :211–212, :227–228, :243–244; dark :259–260, :275–276) | OK |
| P7 | Generated names | declared names in `src/design/tokens.css`, base and head | only the 4 brand names added | `--bg-brand-mark-fold`, `--bg-brand-mark-sheet`, `--border-brand-mark`, `--border-brand-mark-container`; none removed | OK |
| P8 | `KNOWN_UNDEFINED` exact | my scanner (the test's rule) on the base and head `src` trees | the base hits | 6 files / 22 names on both, equal to `cssVars.test.ts:22` | OK |
| P9 | `RUNTIME_SET_VARS` (10 names) | find each name's `setProperty` in TS | a real setter each | all 10 found, e.g. `--vv-height` in `src/app/layout/viewport.ts`; the four `--nen-hl-*` / `--nen-text-*` in text `render.ts` / `schema.ts` | OK |
| P10 | Inter loads, Chromium | the latin normal `FontFace.status` after `document.fonts.ready`, Library and editor; request log; CSP listener | `loaded`, same origin, no violation | `loaded` on both screens; woff2 200 same-origin; 206 requests, 0 cross-origin; 0 CSP violations | OK |
| P11 | Inter from the precache | reload with the HTTP cache off (the SW serves), then an offline reload | the face loads | `loaded` both times | OK |
| P12 | Inter loads, WebKit | the same probe in the one webkit-landscape run | `loaded` | `loaded` (woff2-variations accepted); woff2 200; cross-origin `[]`; CSP `[]` | OK |
| P13 | Inter changes metrics | canvas `measureText` of one string, the UI font against serif | different widths | 598.6 against 649.4 px | OK |
| P14 | `document.fonts.check` as a guard | `check('16px NoSuchFamily')` | false | true, so it cannot guard the face load (issue 3) | note |
| P15 | Brand mark radii | computed `border-radius` of `.mark` in `#/__gallery/wordmark` (inline, compact, hero), light and dark | 12 / 8 / 20 px | 12 / 8 / 20 px | OK |
| P16 | Hero shadow | computed `box-shadow` | light `--shadow-md` | `rgba(0, 0, 0, 0.08) 0px 2px 6px 0px` | OK |
| P17 | Brand colours, light / dark | computed fills and strokes | pre-D4 (ruling 3) | container `rgb(235,228,250)` / `rgb(46,35,74)`, hero container `rgb(113,81,184)`; container stroke `rgba(147,115,209,0.22)` / `rgba(188,165,242,0.18)`; sheet `rgb(255,255,255)` / `rgb(34,33,41)`; fold `rgb(240,238,247)` / `rgb(29,28,36)`; sheet, fold and rule strokes `rgb(214,210,227)` / `rgb(50,47,63)` | OK |
| P18 | axe beyond the spec's screens | drawer 820×1180 light and dark, New menu, sheet light and dark, `data-contrast=more`, reduced transparency, editor 320×800 light and dark | 0 violations | 0 in all 10 scans | OK |
| P19 | axe incomplete nodes | manual contrast of each `bgOverlap` node | ≥ 4.5:1 | sheet chips checked 6.21 / 8.98, unchecked 18.37 / 14.77; end card 5.88 / 8.88; "Choose template…" 16.47 / 12.96 | OK |
| P20 | Focus rings | Tab walk of Library, drawer and editor: computed ring, clipping, contrast | a ring on every stop, ≥ 3:1, unclipped | 104 samples: 96 rings (91 outline, 5 box-shadow), 0 clipped; lowest 5.14 light (`#7151B8` on `#EDF0F2`), 6.64 dark; the other 8 are Tab wrapping to `<body>`; one stop per toolbar island (roving) | OK |
| P21 | Ring on hover and pressed | the matrix (§7) | ≥ 3:1 | light 5.14 / 4.68, dark 6.45 / 5.56 | OK |
| P22 | New contrast rows (Deliverable 6) | `contrast.py` diff and output | the 14 pairs at the spec's ratios | 13 new rows per theme plus the existing `icon.onAccent` on `accent.solid` (`contrast.py:298`); every value matches; the diff only adds lines; 294 + 26 = 320 | OK |
| P23 | tokens.md §7 | fresh output against `tokens.md:270` | equal | the block is a substring of the fresh output | OK |
| P24 | Old palette literals | 30 old hexes and 35 rgb triples (alias-resolved base values) in `src`, `e2e`, `public`, `scripts`, the html files, `vite.config.ts` | only kept ink and paper literals, the fixture, primitives | also `public/theme-hint.js:6`; `e2e/b13/settings.spec.ts:141,170`; `e2e/u2-presets.spec.ts:664,665,722,723,747` (comments :615, :701, :725); the `Toolbar.module.css:514` comment | DEFECT (issues 1, 2, 7) |
| P25 | Pre-JS colours | `index.html`, `harness.html`, `vite.config.ts` against `THEME_COLORS` | equal; lower case in the splash | metas `#F9FAFB` / `#101011` (:7–8); splash `#f9fafb` / `#111114`, dark `#101011` / `#f4f4f6`, secondary `#4e545c` / `#b8bbc4`; 88px mark (:58–59), 22px radius (:60); `harness.html:6–7`; `vite.config.ts:216–217` | OK |
| P26 | CSP | built meta and `dist/_headers` | `font-src 'self' data:`, unchanged | as expected; `scripts/csp.ts` not in the diff | OK |
| P27 | Harness | read `e2e/d4-shots.spec.ts` | self-contained, no injection, settled theme switches | imports (:4–8) exist on `63cc156` and on the stage; skip guard :80–82; seed :105–107; `setColorScheme` at :97, :218, :228, :273, each followed by `settleTransitions` (:101, :219, :229, :274); no `addStyleTag`, `bypassCSP` or `addInitScript` | OK |
| P28 | Fonts, dependencies, licence | `git diff 63cc156 HEAD -- package.json package-lock.json src/design/fonts.css`; licence files | empty; licence cell updated | empty; `THIRD_PARTY_LICENSES.md:47`; `src/app/settings/licenses.json:11` (OFL-1.1, 5.3.1) | OK |
| P29 | Kept literals | read | unchanged | `src/ink/color.ts:125` `DEFAULT_DARK_PAPER = '#222129'`; `src/features/text/style.ts:22` `#191820` | OK |
| P30 | Accent (AGENTS.md) | `tokens.json` primitives and accent | `#9373D1` / `#BCA5F2` untouched | untouched (and fixture-guarded) | OK |
| P31 | No model, storage, sync or schema code | D4a's 27 files | none | `src` changes are `src/design/*` and `Wordmark.module.css` only | OK |
| P32 | Focus claim, `components.md:19` | contrast | true | ≥ 5.63 on `#F9FAFB` / `#FCFCFC`, ≥ 7.57 on `#202025` / `#101011`: true for those backgrounds | OK |
| P33 | Placeholder claim, `components.md:170` | contrast on the shipped `SearchField` | ≥ 5.23:1 | 4.78:1 on `bg.surfaceSubtle` `#EDF0F2` (still AA) | DEFECT (nit 8) |
| P34 | `$description` ratios | recompute | as written | `tokens.json:434` 12.66 is 11.84; `:87` 7.31 is 7.32; `:96` 14.68 is 14.69 | DEFECT (nit 8) |

## 4. Shot table

On Linux the old UI stack (`-apple-system, BlinkMacSystemFont, Inter Variable, …`) already fell through to Inter, so
no pair can show the font change. Card order differs between the two sets because several cards tie on "Last
edited" (nit 9). Paper and ink look identical in every editor pair.

| Shot | Expected changes seen | Regressions | Legibility in its theme | Closed by | Result |
|---|---|---|---|---|---|
| `library-light-1180x820` | lavender to neutral app, sidebar and cards; neutral search border; smaller card radius; brand tile and selected nav pill keep lavender (`bg.selected` frozen) | none | secondary and tertiary text read clearly | D4b: the sidebar is still a floating inset card | OK |
| `library-dark-1180x820` | `#101011` app, `#202025` sidebar and cards; brand tile pre-D4 | none | legible | D4b (sidebar) | OK |
| `library-light-1024x768` | neutral, tighter card corners | none | tags and dates legible | D4b (sidebar inset) | OK |
| `library-light-820x1180` | neutral; neutral search border | none ("1 notebooks" is on the base too) | legible | neither (the plural bug is not D4's) | OK |
| `library-drawer-light-820x1180` | lavender scrim to neutral `#11111433`; opaque drawer | none | the drawer reads clearly over the scrim | neither (drawer unchanged by design) | OK |
| `sheet-light-1180x820` | opaque neutral dialog; corners about 20 to 10 px; field borders visible | none (the bars inside the Title input are on the base too) | the Title focus ring is visible | D4b (overlays) | OK |
| `sheet-dark-1180x820` | dialog about `#202025`; darker scrim (corner pixel `#070708`) | none | chip borders, focus ring and the accent "Create notebook" legible | D4b | OK |
| `editor-light-1180x820` | desk `#F0EEF7` to `#EDF0F2` (as in the approved shot); white islands with a neutral hairline; flatter shadow | none | icons legible | D4c: islands are still pills, the active tool is still a lavender circle | OK |
| `editor-dark-1180x820` | desk `#1D1C24` to `#2A2A32` (as in the approved shot); islands `#202025` | none (the tile seams are on the base too) | island edges subtle over the desk, clear over the paper; icons legible; the white page is a light-paper notebook, unchanged | D4c | OK |
| `editor-light-320x800` | neutral desk; island hairline | none | "Add new page" (accent) and "Choose template…" (outline) unchanged and legible | D4c | OK |
| `tool-options-light-1180x820` | opaque white panel with a hairline; neutral segmented controls | none ("Ballpoint" touching the Fountain glyph is on the base too, `docs/KNOWN_ISSUES.md:334`) | legible | D4c (10px panel, 8px option tiles) | OK |

## 5. Composition table

Run at 01:30:26 UTC: stage `81f4fa9`, b3e `4dcd09f`, b7 `1183a69`, b8 `cfb97ff`, b10 `56a11f1`, q3 `e0b1aab`, head
`28801fe`. "With D4a" is `git merge-tree --write-tree --name-only HEAD <branch>` (the stage row: `Kav1n/train-9-stage
HEAD`); "without" is the same against the stage. Undefined names come from my scanner, which applies the test's rule
(a `var()` with no declaration anywhere in `src/**/*.css`, `RUNTIME_SET_VARS` excluded). I resolved nothing.

| Branch | Conflicts with D4a | Conflicts without D4a | Conflicts D4a causes | Names undefined in the merged tree | Follow-up |
|---|---|---|---|---|---|
| `Kav1n/train-9-stage` (`81f4fa9`, B8 merged at 01:15:59) | `docs/design/ia.md` (exit 1) | n/a (the base side) | `docs/design/ia.md` :172–179: D4a's S12 wording ("Quiet opaque chrome") against B8's S13 edit and new S13b | 7 files / 24 names: the 22 below plus B8's `--nen-audio-banner-top` (`src/features/audio/ui/Audio.module.css`) and `--nen-editor-bottom-clearance` (`src/ui/overlays/Overlays.module.css`) | merge-main follow-up: keep the stage's S13 and S13b and D4a's S12; add B8's 2 names to `RUNTIME_SET_VARS` (set in `src/features/audio/ui/bottomClearance.ts:34,46`), not to `KNOWN_UNDEFINED` |
| `Kav-1n/b3e-elements` (`4dcd09f`) | none | none | none | 6 / 22 with D4a; 7 / 24 on the stage (B8's 2) | none |
| `Kav-1n/b7-pdf` (`1183a69`) | none | none | none | 6 / 22; 7 / 24 | none |
| `Kav-1n/b8-uifix` (`cfb97ff`, now in the stage) | `docs/design/ia.md` (exit 1) | none | `docs/design/ia.md` (the same hunk) | 7 / 24 (B8's 2) | as the stage row |
| `Kav-1n/b10-search` (`56a11f1`) | none | none | none | 6 / 22; 7 / 24 | none; B10's five earlier conflicts are gone |
| `Kav-1n/q3-faults` (`e0b1aab`) | none | none | none | 6 / 22; 7 / 24 | none |

- The 22 names (`KNOWN_UNDEFINED`, exact at the base): `ZoomBoxPane.module.css` `--z-base`; `ToolsUi.module.css`
  `--accent-soft --duration-snappy --ease-snappy --font-mono --glass-blur --surface-canvas --surface-elevated
  --text-sm --text-xs --z-overlay`; `SmartViews.module.css` `--border-default --dur-fast --ease-standard
  --radius-pill --text-footnote --text-subheadline --weight-medium`; `Audio.module.css` `--accent-highlight`;
  `text.module.css` `--surface-raised`; `FormatBar.module.css` `--surface-glass --surface-raised`.
- Earlier runs at 01:10:16, 01:17:13 and 01:22:00, on older heads of b3e, b7, b8, b10 and q3, gave the same
  results, except that at 01:10:16 the stage was `c8ac422` (before B8 joined it): stage + D4a merged clean, and
  every stage-side tree had 6 / 22. The ia.md conflict is the one the brief calls D4a's; it moved into the stage row
  when B8 merged.
- No branch changes `tokens.json`, `tokens.css`, `tokens.ts`, the fixture, `Wordmark.module.css` or `index.html`. No
  branch touches the b13 or u2 specs, `public/theme-hint.js` or `themePersistence.test.ts`, so issues 1 and 2
  survive every merge. B10's auto-merges of `THIRD_PARTY_LICENSES.md`, `vite.config.ts` and `ia.md` keep both sides.

## 6. Bundle table

Head figures: my `check:bundle` on `28801fe`, with the exact bytes from `checkBundleBudgets('dist')`. Base figures:
the spec's train 9 at `63cc156` (189.5 / 183.7 KB, the note's 194,061 and 188,058 B). My head bytes equal the note's
after column, so I did not run `bundle-report`.

| Metric | Base `63cc156` | Head `28801fe` | Delta | Cap | Result |
|---|---|---|---|---|---|
| Initial library JS, gzip | 194,061 B (189.5 KB) | 194,128 B (189.6 KB) | +67 B (+0.07 KB) | 200 KB | PASS, 10.4 KB headroom |
| Editor chunk JS, gzip | 188,058 B (183.7 KB) | 188,022 B (183.6 KB) | −36 B (−0.04 KB) | 250 KB | PASS |
| Precache raw total, 318 files | 6,423,878 B | 6,423,530 B | −348 B | 12 MB | PASS |

| Inter file in the precache (`dist/sw.js`) | Bytes | Spec's base size (Deliverable 8) |
|---|---|---|
| `assets/inter-latin-wght-normal-Dx4kXJAl.woff2` | 48,256 | 48,256 |
| `assets/inter-latin-ext-wght-normal-DO1Apj_S.woff2` | 85,068 | 85,068 |
| `assets/inter-latin-wght-italic-DpCbqKDY.woff2` | 51,832 | 51,832 |
| `assets/inter-latin-ext-wght-italic-0pjOp8NU.woff2` | 91,900 | 91,900 |

The four files total 277,056 B, as in the spec, so zero font bytes were added. The −348 B is token text in CSS and JS.

## 7. Contrast

- `contrast.py`: **320/320** checks pass (294 at the base, plus 13 rows × 2 themes). Gate mutant: row 14 in §8.
- My matrix sets every text, icon, border, focus and accent token against the 10 chrome backgrounds per theme: app,
  surface, surfaceElevated, surfaceSubtle, hover, pressed, selected, the RT, HC and glass backgrounds. 88 pairs fall
  under their threshold (4.5 for text, 3 for the rest).
  - 40 by design: `text.onAccent` and `icon.onAccent` (`#FFFFFF` light, `#101011` dark) on the 10 backgrounds in
    both themes. They render only on `accent.solid`: 5.88:1 light, 8.88:1 dark (`contrast.py` rows).
  - 40 exempt: `text.disabled` and `icon.disabled` (`#8C85A3` / `#B8B2CA` light, `#6B657D` / `#585369` dark). They
    are inactive components, exempt under WCAG 1.4.3 and 1.4.11.
  - The other 8:

| Theme | Pair | Ratio (base) | Origin | What renders it |
|---|---|---|---|---|
| light | `text.tertiary` on `bg.pressed` | 4.35 (4.30) | pre-existing, improved | `.menuShortcut` (`Overlays.module.css:315–319`) in a pressed `.menuItem` (:232–233), shown only with a fine pointer (:327–331); transient |
| light | `text.tertiary` on `bg.selected` | 4.43 (4.30) | pre-existing, improved | the TagChip count `.tagChipCount` (`Indicators.module.css:91–94`, `TagChip.tsx:27,38`) inside `.tagChipGroupActive` (:63–64); lasting (follow-up, Q2 or D4c) |
| light | `text.accentLarge` on `bg.pressed` | 2.98 (3.03) | D4a | not rendered (no CSS uses `--text-accent-large`) |
| light | `icon.accent` on `bg.pressed` | 2.98 (3.03) | D4a | not rendered on pressed: `.emptyIcon` (`Overlays.module.css:441–446`) sits on `bg.selected`, `.star` (`Library.module.css:253–264`) on `surfaceElevated` |
| light | `border.control` on `bg.pressed` | 2.77 (2.84) | pre-existing | the border against the control's own pressed fill: `.btn:active` (`Button.module.css:32–34`) on `.secondary` (:58–61), `.stepperBtn:active` (`Forms.module.css:185`); transient; against the surrounding surface the boundary stays ≥ 3.04 |
| light | `border.control` on `bg.selected` | 2.82 (2.84) | pre-existing | none found: selected choices switch to `--border-accent` (`Library.module.css:734–736`) (unverified) |
| dark | `text.tertiary` on `bg.pressed` | **4.13 (4.93)** | **D4a** | as the light row: `.menuShortcut` in a pressed menu item, fine pointer only, transient (issue 6) |
| dark | `border.control` on `bg.pressed` | **2.70 (3.24)** | **D4a** | as the light row: border against the pressed fill, transient; the outer boundary stays ≥ 3.23 (issue 6) |

D4a also raises some pairs, e.g. dark `text.tertiary` on hover 4.44 to 4.79. No lasting text pair under 4.5:1, and no
lasting boundary or focus ring under 3:1, comes from D4a.

## 8. Failure-proof table

Each row: one mutation, the named test run alone, then a restore from a byte copy and an empty `git diff --stat`.
Generated-value rows ran `npm run tokens` and restored all three files. E2E rows were built into
`/tmp/nen-d4ar/dist-e2e-mut` and served through a probe config.

| # | Requirement | Mutation | Test run alone | Result |
|---|---|---|---|---|
| 1 | Paper frozen | `paper.white.ruleLine` `#E4E1EE` → `#E4E1EF` (`tokens.json:204`) | `src/design/frozenPalette.test.ts` | CAUGHT |
| 2 | Ink frozen | `ink.pen.obsidian.light` → `#191821` (:284) | same | CAUGHT |
| 3a | Accent frozen | light `accent.solid` → `#7152B8` (:106) | same | CAUGHT |
| 3b | Primitives frozen | `lavender.600` hex changed (:19) | same | CAUGHT |
| 4 | Size frozen | `size.touchMin` `44px` → `40px` (:487) | same | CAUGHT |
| 5 | No new undefined var | `color: var(--nen-review-undefined);` in `src/ui/primitives/Button.module.css` | `src/design/cssVars.test.ts` | CAUGHT; the message names the file and the var |
| 6 | `KNOWN_UNDEFINED` exact | `--text-xs` dropped from the ToolsUi entry (`cssVars.test.ts:33`) | same | CAUGHT |
| 7 | `RUNTIME_SET_VARS` needed | `--vv-height` dropped (:13) | same | CAUGHT |
| 8a | Inter first (unit) | the old `typography.fontFamily.ui` order (`tokens.json:336`) | `scripts/tokens.test.ts` | CAUGHT by "[SET-1] --font-ui starts with Inter Variable…" and the specimen test |
| 8b | Inter first (E2E) | the same, mutant build | `e2e/d4a-tokens.spec.ts` | CAUGHT: "[SET-1] UI chrome computes Inter Variable…" expected `/^["']?Inter Variable["']?/`, received `-apple-system, BlinkMacSystemFont, "Inter Variable", …`; the other 4 passed |
| 9 | Opaque material | `material.glass.light.backdropFilter` → `blur(20px) saturate(160%)` (:408) | `scripts/tokens.test.ts` | CAUGHT |
| 10 | Radius scale | `radius.md` `8px` → `12px` (:380) | same | CAUGHT |
| 11 | Brand keys pre-D4 | dark `bg.brandMarkFold` → `#2A2A32` (:145) | same | CAUGHT |
| 12 | Brand radius pinned | `Wordmark.module.css:24` and `:33` back to `var(--radius-md)` / `var(--radius-sm)`, mutant build | `e2e/d4a-tokens.spec.ts` | CAUGHT: `Expected: "12px"`, `Received: "8px"`; 4 passed |
| 13 | Splash equals `THEME_COLORS` | light splash `#f9fafb` → `#f8f7fc` (`index.html:45`) | `scripts/prejs-splash.test.ts` | CAUGHT |
| 14 | Contrast gate | light `border.control` → `#8A9099` (`tokens.json:112`) | `python3 docs/design/tools/contrast.py` | CAUGHT: exit 1, 319/320 |
| C (own) | Paper TS export frozen | `PAPER_TOKENS` `#E8B8C8` → `#E8B8C9` in `src/design/tokens.ts` only | `frozenPalette.test.ts` | CAUGHT |
| D (own) | A name declared only in another module | `Button.module.css` reads `var(--nen-hz)`, declared only in `src/features/text/text.module.css` | `cssVars.test.ts` | STAYS GREEN: the spec's global rule (issue 5) |
| E (own) | Inline `var()` in TSX | `{ color: "var(--nen-review-tsx-undefined)" }` exported from `src/ui/overlays/Popover.tsx` | `cssVars.test.ts` | STAYS GREEN: the test scans CSS only (issue 5) |
| F (own) | Hero mark radius | `.hero .mark` `20px` → `10px` (`Wordmark.module.css:40`), mutant build | `e2e/d4a-tokens.spec.ts` | STAYS GREEN, 5 passed: only the first lockup is read (issue 4) |

All 14 spec rows fail as required, the seven guard rows included. Own mutants D, E and F show coverage limits that
the spec itself expects (its likely follow-ups); they are not guards that cannot fail.

## 9. Issues

### 1. MAJOR: two E2E specs that D4a breaks are neither updated nor listed (Ruling 12)

- **File:line:** `e2e/b13/settings.spec.ts:141`, `:170`; `e2e/u2-presets.spec.ts:664`, `:665`, `:722`, `:723`, `:747`
  (stale comments at :615, :701, :725); the Ruling 12 list `docs/notes/D4a.md:78–86`.
- **What is wrong:** these assertions pin chrome tokens that D4a changed: dark `bg.app` `#191820` (b13:141 metas,
  b13:170 first-frame `<html>` background), dark `--glass-hc-border` `#F5F3FA` (u2:664–723) and light
  `--glass-hc-border` `#191820` (u2:747). Ruling 12 (D4a spec :289–290) says each part fixes the assertions its
  restyle breaks and lists each one. The early-start brief (:25–26) says to ask before editing outside Allowed paths.
  The note does neither and says the change has no other effect, so the merge-gate CI would fail.
- **Evidence:** on `28801fe`, chromium-landscape, each spec alone:
  - b13: exit 1. `:54` "[SET-1] System/Light/Dark persists with theme-color…" fails at `141:53` (`Expected: true`,
    `Received: false`); 6 passed. `:170` comes later in the same test, so its failure is derived: the background
    under stored Dark is now `rgb(16, 16, 17)`.
  - u2: exit 1. `:536` "[TOOL-2] … dark/high-contrast ring specificity" fails at `664:35`
    (`Expected: "rgb(245, 243, 250)"`, `Received: "rgb(244, 244, 246)"`); 3 passed. :665, :722, :723 and :747 come
    later in the same test (derived).
  - The old literals equal the base tokens, so both specs passed on the base (inferred, not run there). No train 9
    branch touches either file (§5).
  - These are chrome values, not the ink and paper literals that Deliverable 7 keeps "in the preset tests". The ring
    is `--glass-hc-border`, which D4a changed, as the received value shows.
- **Suggested fix** (exact swaps only, after the coordinator widens Allowed paths):
  - `b13:141` `'#191820'` → `'#101011'`; `b13:170` `'rgb(25, 24, 32)'` → `'rgb(16, 16, 17)'`.
  - `u2:664`, `:665`, `:722`, `:723` `'rgb(245, 243, 250)'` → `'rgb(244, 244, 246)'`; `u2:747` `'rgb(25, 24, 32)'`
    → `'rgb(17, 17, 20)'`.
  - Comments: `u2:615` `#4b4561` → `#32323c`; `:701` `#f5f3fa, not #4b4561` → `#f4f4f6, not #32323c`; `:725`
    `#191820` → `#111114`.
  - List each swap in the note's Ruling 12 section with its reason, then run both specs alone on chromium-landscape.
  - My e2e grep found no other D4a-sensitive literal (blur, radius px, old rgb); the full suite was not run here.

### 2. MINOR: `public/theme-hint.js:6` still writes the old theme-color pair before JS runs

- **File:line:** `public/theme-hint.js:6` (`var color = hint === 'dark' ? '#191820' : '#F8F7FC';`), loaded at
  `index.html:21`; pinned by `src/app/settings/themePersistence.test.ts:238,245`.
- **What is wrong:** with a stored `nen.themeHint` (an explicit Light or Dark choice), the script overwrites
  index.html's new metas (`#F9FAFB` / `#101011`, :7–8) with the old colours. They stay until `applyTheme`
  (`src/app/theme/applyTheme.ts:28–29`) writes `THEME_COLORS` after boot. Deliverable 7 and Allowed paths do not name
  the file, but it is an old palette literal, and the brief says to ask about such files.
- **Evidence:** grep; `dist/theme-hint.js` ships `#191820`; the unit test expects the old pair, so nothing fails.
  The effect on the iPad status bar is unverified.
- **Suggested fix:** `'#101011' : '#F9FAFB'`, and update the two expectations. Add a test that compares the script
  with `THEME_COLORS`, as `scripts/prejs-splash.test.ts` does for the splash. D4a's fix round with widened paths,
  or B13.

### 3. MINOR: the Inter E2E checks only the computed `font-family`, not that the face loads

- **File:line:** `e2e/d4a-tokens.spec.ts:221–263`.
- **What is wrong:** the test passes even if the woff2 never loads (a CSP, service worker or `unicode-range` change).
- **Evidence:** my probe shows the face does load on Chromium and WebKit (P10–P12), so this is a gap in the guard
  only. `document.fonts.check()` cannot close it, because it returns true for a family that does not exist (P14).
- **Suggested fix:** after `document.fonts.ready`, assert that a FontFace with family `Inter Variable` has
  `status === 'loaded'`, on the Library and the editor; or compare a canvas width against a generic fallback. D4d.

### 4. MINOR: the brand-mark E2E reads only the first lockup

- **File:line:** `e2e/d4a-tokens.spec.ts:265–329`.
- **What is wrong:** only the first `[data-wordmark-variant]` (the Library's inline mark) is read. The hero mark (20px,
  `--shadow-md`, accent container) and the compact mark (8px) have no guard.
- **Evidence:** own mutant F (hero 20px → 10px) stays green; row 12 is caught only through the first lockup.
- **Suggested fix:** also read all three variants in `#/__gallery/wordmark`, in light and dark (radius, hero shadow,
  container fill and stroke), as my probe did (P15–P17). D4d.

### 5. MINOR: the scope of `src/design/cssVars.test.ts`

- **File:line:** `src/design/cssVars.test.ts` (rule at :50–51, test at :73).
- **What is wrong:** (a) a declaration anywhere in `src/**/*.css` satisfies every use, though a module-local custom
  property reaches only its own subtree; (b) `var()` in TS and TSX inline styles and in `index.html` is not scanned;
  (c) there is no staleness check (by design, so D4b and D4c can fix names without editing the test).
- **Evidence:** own mutants D and E stay green. All three follow Deliverable 9 as written, so they are limits, not
  defects of D4a.
- **Suggested fix:** D4d adds a `var()` scan of TS and TSX and, if wanted, a per-module check for names declared
  only inside one CSS module.

### 6. MINOR: two pressed-state pairs drop in dark (transient)

- **File:line:** `src/ui/overlays/Overlays.module.css:315–319` with `:232–233`;
  `src/ui/primitives/Button.module.css:32–34` with `:58–61`; `src/ui/primitives/Forms.module.css:185`.
- **What is wrong:** dark `text.tertiary` on `bg.pressed` falls from 4.93 to 4.13:1. It shows on `.menuShortcut`
  inside a pressed menu item, only with a fine pointer, for the length of the press. Dark `border.control` on
  `bg.pressed` falls from 3.24 to 2.70:1, but that is the border against the control's own pressed fill. Against the
  surrounding surface the boundary stays ≥ 3.23:1, so WCAG 1.4.11 still holds.
- **Evidence:** §7 matrix. Neither is a lasting state, so neither is a blocker under the review spec.
- **Suggested fix:** use `--text-secondary` for the shortcut in a pressed item, as `.menuItemActive .menuShortcut`
  already does (:323–324). D4c or Q2.

### 7. MINOR: `src/ui/toolbar/Toolbar.module.css:514`: stale comment, and the idle preset ring drops further

- **File:line:** comment at `src/ui/toolbar/Toolbar.module.css:514`; the rules at :516–521 and :524–529.
- **What is wrong:** the comment names `#2c273c`, `#322f3f` and `#4b4561` and calls `--glass-rt-border` a step up.
  With D4a the idle preset slot and add-well ring is `#32323C` on the `#202025` island, 1.28:1 (base `#4B4561` on
  `#2C273C`, 1.59:1). Both are under 3:1, so the problem is older than D4a, but D4a lowers it and the comment's
  reasoning no longer holds.
- **Evidence:** contrast calculation; the swatch colour or the "+" glyph still identifies each control (not checked
  on a device).
- **Suggested fix:** D4c owns this file: update the comment, and if Q2 wants a visible idle boundary use
  `--border-control` (3.68:1 on `#202025`) or a dedicated token.

### 8. NIT: ratios written into the docs are slightly off

- **File:line:** `docs/design/tokens.json:434`, `:87`, `:96`; `docs/design/components.md:170`.
- **What is wrong:** `darkFocusRing` says "12.66:1 on #101011" but the ratio is 11.84:1. `text.secondary` 7.31 and
  `icon.primary` 14.68 are truncated (7.316 and 14.688 round to 7.32 and 14.69). The `SearchField` placeholder claim
  "≥ 5.23:1 on light chrome" holds on `#F9FAFB` but not on the field's own `bg.surfaceSubtle` (4.78:1, still AA).
- **Evidence:** recomputed with the WCAG formula (P33, P34). The focus claim at `components.md:19` is correct.
- **Suggested fix:** correct the four numbers. D4a's fix round or D4d.

### 9. NIT: the order of cards in the shot harness is not deterministic

- **File:line:** `e2e/d4-shots.spec.ts:105–107` (the seed).
- **What is wrong:** library cards that tie on "Last edited" change order between runs: one card is 2nd in the before
  set and 6th in the after set.
- **Evidence:** the two sets of library shots.
- **Suggested fix:** seed distinct timestamps, so D4d's sets and V1's baselines compare like with like. D4d.

### 10. NIT: the main padding in screen 01 does not match the built gutter

- **File:line:** `docs/design/screens/01-library.md:20–21` (`padding: 20 pt 24 pt 0 312 pt` / `292 pt`).
- **What is wrong:** D4a's new values assume a 24 pt gutter beside the flush 288 / 268 sidebar. The base doc used the
  same 24 pt on the right, but the built `.main` pads with `--size-edge-band` (20px, `Library.module.css:22`).
- **Evidence:** read both. The inconsistency is older than D4a; D4a carried it into the new values.
- **Suggested fix:** D4b picks one gutter when it builds the flush sidebar, and the doc follows it.

### 11. NIT: the note names no head for most runs and claims a visible font change

- **File:line:** `docs/notes/D4a.md:88–109`; `:117`.
- **What is wrong:** only the bundle table (:57) and the shots (:108–109) name a head. Also, :117 lists "Inter
  Variable UI typography" as a visible change, which the Linux shots cannot show (§4).
- **Evidence:** read the note; §4.
- **Suggested fix:** name the head per run in the fix round, and qualify the Inter sentence.

## 10. Missing deliverables, deviations and proposals

- **Missing:** part of Deliverable 7, namely `public/theme-hint.js` (issue 2) and the b13 and u2 assertions under
  Ruling 12 (issue 1). Nothing else is missing.
- **`.markRule` pinned to `--border-brand-mark`:** OK. It keeps the pre-D4 `#D6D2E3` / `#322F3F`, which ruling 3
  intends; the alternative (following `--border-subtle`) would change the mark.
- **`RUNTIME_SET_VARS` with 10 names, not 6:** OK. The four extra text-box names have real setters (P9); without them
  the test would flag live code.
- **`KNOWN_UNDEFINED` with 6 files, not 4:** OK. It is exact at `63cc156` (P8); ZoomBoxPane and Audio joined after
  `d700294`, and both are in D4c's paths.
- **13 new contrast rows per theme against 14 pairs:** OK. `icon.onAccent` on `accent.solid` already existed
  (`contrast.py:298`) at the same ratios.
- **The HC check accepting `#FFF` or `#FFFFFF` (`4046bc8`):** OK. lightningcss minifies the value in the build. The
  check is D4a's own new test, and no older assertion was loosened.
- **Proposals (`docs/notes/D4a.md:132–134`):** all three match Hand-off extras and Ruling 10 (AGENTS.md line, PRD
  §7.3/§8/§10, reference split). They wait for Kavin; nothing was edited early.
- **Dispositions (:125–128):** match Deliverable 11 and rulings 7 and 8.
- **"Zero deviations":** true for the tokens, but it misses the b13, u2 and theme-hint hits.

## 11. Checked and fine

- Scope: every changed file is inside Allowed paths; the "Not yours" diff is empty; no model, storage, sync, schema,
  ink, paper, template, icon or brand-art change; no dependency, lockfile, `fonts.css`, CSP or generator change.
- Tokens: the delta set is exactly the spec table plus the paper repoint, the four brand keys and meta. The generated
  files are in sync. `PAPER_TOKENS` / `INK_TOKENS` and the fixture equal the base. Ruling 1 and 2 values are right.
- Guards: `frozenPalette.test.ts`, `cssVars.test.ts`, `tokens.test.ts`, `prejs-splash.test.ts` and `contrast.py` all
  fail on their mutations (§8); both maps are exact.
- Inter: first in `--font-ui`; loads from the same origin on Chromium and WebKit, from the precache, and offline;
  no CSP violation; zero added bytes; licence cell updated.
- Brand mark: the old radii, colours and hero shadow in light and dark, for all three variants (P15–P17).
- Accessibility: axe clean on the spec's screens and on 10 more scans; focus rings ≥ 5.14:1 and unclipped; one tab
  stop per toolbar island; incomplete nodes pass by hand.
- Pre-JS: splash, metas, harness and manifest equal `THEME_COLORS`; the 22px and 88px checks are untouched.
- Docs: "D4 chrome" (`components.md:38–43` plus the corrections at :46–47, :56–57, :64, :66), tokens.md (§3
  material rename :167–169, Inter first :204, §5 exception :237, §7 :270), screens 01–03, README:79, ia.md (:86–87,
  :172, :205; §8 from :251 untouched).
- Shots: all 11 pairs show the expected neutral chrome with no legibility regression.
- Harness: self-contained, no CSS injection, settled theme switches, skipped without `D4_SHOTS`.
- Bundle: +67 B and −36 B gzip, far under the caps. Composition: one listed docs conflict, with B8.
- The 9 Vitest files and 77 tests, and 3427 related tests, pass; typecheck, lint and Prettier are clean.

## 12. Follow-ups for KNOWN_ISSUES

Updated by re-check 1 (2026-12-09): the `theme-hint.js` line and the ratio line are removed (fixed in `a0d2474` and
`0e692c6`); the `icon-sheet.ts` line (nit 12) is new.

Updated by re-check 2 (2026-12-09): the two CP-19 follow-up lines are removed (done this round); the Find bar line
(#13) is new, and the nit 9 line notes that the order changed again in the CP-19 shot sets.

- (D4a) `e2e/d4a-tokens.spec.ts:221–263` checks only the computed `font-family`, so it passes if the Inter face fails
  to load; assert the FontFace `status` after `document.fonts.ready` (not `document.fonts.check`). D4d.
- (D4a) `e2e/d4a-tokens.spec.ts:265–329` reads only the first wordmark lockup; the hero mark (20px, `--shadow-md`,
  accent container) and the compact mark have no E2E guard (a 20px → 10px hero mutant stays green). D4d.
- (D4a) `src/design/cssVars.test.ts` counts a declaration anywhere in `src/**/*.css` and skips TS/TSX inline `var()`
  and `index.html`; add a TS/TSX `var()` scan and, if wanted, a per-module check for module-local names. D4d.
- (D4a) Dark `text.tertiary` on `bg.pressed` is 4.13:1 on `.menuShortcut` in a pressed menu item
  (`src/ui/overlays/Overlays.module.css:315–319`, :232–233; fine pointer only, transient); use `--text-secondary`
  there, as `.menuItemActive` does (:323–324). D4c or Q2.
- (D4a) Dark `border.control` on `bg.pressed` is 2.70:1 inside pressed secondary buttons and steppers
  (`src/ui/primitives/Button.module.css:32–34`, `Forms.module.css:185`); the outer boundary stays ≥ 3.23:1, so
  Q2 confirms the 1.4.11 reading. Q2.
- (D4a) `src/ui/toolbar/Toolbar.module.css:514` names the old `#2c273c` / `#322f3f` / `#4b4561`; the idle preset ring
  (`--glass-rt-border`, :516–529) is now `#32323C` on `#202025`, 1.28:1 (base 1.59:1). D4c.
- (D4a) Light `text.tertiary` on `bg.selected` is 4.43:1 on the active TagChip count
  (`src/ui/primitives/Indicators.module.css:63–64`, :91–94); older than D4a, which raised it from 4.30. Q2 or D4c.
- (D4a) `scripts/icon-sheet.ts` `THEMES` (:272–299) and the sheet page (:737) hard-code the pre-D4 chrome
  (`#f8f7fc` / `#191820` app, `#ffffff` / `#222129` surface, `#d6d2e3` / `#322f3f` borders); nothing runs it, so
  the next icon sheet would show glyphs on the old chrome. Take the values from `THEME_COLORS`. D4c or a G task.
- (D4a) `e2e/d4-shots.spec.ts:105–107` seeds cards that tie on "Last edited", so the card order changes between runs
  and between shot sets (again in the CP-19 sets); seed distinct timestamps. D4d.
- (D4a) `docs/design/screens/01-library.md:20–21` gives a 24 pt main gutter (312 / 292 pt), but `.main` pads with
  `--size-edge-band` 20px (`src/app/library/Library.module.css:22`). D4b.
- (D4a) `e2e/b10-search.spec.ts:1094–1103` checks only `backdrop-filter: none` with Reduce Transparency on, which
  holds in every state since D4a, so a theme change that drops RT passes (#13); assert `data-reduce-transparency`
  after `setReduceTransparency(page, true)` and after `settleTransitions` in the loop (fix checked). D4d or B10.
- (D4a) Inter replaces SF Pro as the UI face on iPad: check the cold-boot font swap and label widths at 320 pt and in
  Split View (for example the Pen options segmented labels, `docs/KNOWN_ISSUES.md:334`). H1.

## 13. Unverified

- Real-iPad behaviour: the cold-boot font swap, label widths with Inter instead of SF Pro, glare and contrast on the
  device, VoiceOver, and the status-bar colour from the theme-color metas (issue 2).
- The full E2E suite: only the specs above ran; other D4a-sensitive assertions were looked for by grep only.
- That b13 and u2 pass on the base (inferred from the literals); the b13:170 and u2:665–747 failures (derived).
- The heads of the note's unnamed runs; a render site for light `border.control` on `bg.selected`.
- WebKit beyond the one run (the coordinator allowed one).

## 14. Rulings

- 1: done. Light `border.control` `#848A93` (`tokens.json:112`), 3.04 / 3.39 / 3.33.
- 2: done. RT and HC rows on the neutral mapping (`tokens.json:421–434`).
- 3: done. Mark pinned (`Wordmark.module.css:23–24`, `:32–33`, `:39–40`), four keys (`tokens.json:82–83`,
  `:115–116`, `:144–145`, `:177–178`); brand art untouched.
- 4: done (`components.md:39`). 5: done (`tokens.md:237`). 6: done (`components.md:40`, `:66`).
- 7: done (note :127). 8: done (note :126).
- 9: n/a. No T1 or S1 conflict; the one conflict is `ia.md` with B8, listed in §5.
- 10: done. Proposals only (note :132–134); AGENTS.md, PRD and the reference image untouched.
- 11: n/a. D4a makes no baselines.
- 12: partly. The listed swaps (note :81–86) are exact and correct; b13 and u2 are missing (issue 1).
- 13: done (`components.md:42`, screen 01). 14: done (268 / 288, `components.md:42`; `size.sidebar*` frozen).
- 15: done (2px HC divider, `components.md:42`, `:46`). 16: done (`components.md:47`).
- 17: done. No edits to H1.md, V1.md or Q2.md; the note gives the new total, 320 (:93).
- Early start, "merge base" means `63cc156`: done (fixture, `KNOWN_UNDEFINED`, before set).
- Early start, commit 1 holds the harness and the fixture, before set there: done (`1c629d1`; PNGs 23:10:42–49).
- Early start, self-contained harness importing only existing `e2e/support/**`: done (P27).
- Early start, `KNOWN_UNDEFINED` exactly the base hits: done (P8).
- Early start, no queued run and no `npm run ci`: done (not a finding).
- Early start, ask before editing outside Allowed paths: not followed for b13, u2 and `theme-hint.js`: the author
  neither asked nor listed them (issues 1 and 2).
- Early start, list non-D4a failures on the base: done (note :128). The b13 and u2 failures are D4a's, not the base's.
- Early start, look at every shot: done (note :113–121); the Inter sentence at :117 is not visible (nit 11).

## 15. Deliverables and acceptance

- D1: done. `e2e/d4-shots.spec.ts` (skip :80–82, seed :105–107), fixture, before set, all in commit 1.
- D2: done. Deltas exact (P3), meta `tokens.json:5–6`; three description ratios off (nit 8).
- D3: done. Paper aliases repointed (P6); `src/design/frozenPalette.test.ts:116`.
- D4: done. Mark rules only (`Wordmark.module.css:23–40`); four keys; hero shadow follows the tokens.
- D5: done. Generated files in sync; `scripts/tokens.test.ts` (`#19182052` case :38, specimen :266, [SET-1] tests
  :314, :339, :355, :367); specimen CSS updated.
- D6: done. 13 rows per theme plus the existing one; §7 regenerated (`tokens.md:270`); total 320 (note :93).
- D7: partly. `index.html`, `harness.html`, `vite.config.ts` and the three named specs are done;
  `public/theme-hint.js:6` and the b13 and u2 assertions are missed (issues 1, 2).
- D8: done. Inter first (`tokens.json:336`); zero bytes; licence `THIRD_PARTY_LICENSES.md:47`; loads on both engines.
- D9: done. `src/design/cssVars.test.ts:73`, both maps exact; scope limits in issue 5.
- D10: done. `components.md:38–43` and the corrections.
- D11: done (note :123–128).
- D12: done. tokens.md, components.md, screens 01–03, README:79, ia.md; nits 8 and 10.
- Acceptance, commit 1 and the before set: done.
- Acceptance, every token row applied, output committed, nothing else changed: done (P3, P7).
- Acceptance, frozen palette passes, no ink, golden or paper diff, brand mark old radii and colours: done (P1, P2,
  P15–P17).
- Acceptance, `contrast.py` passes, §7 matches, total given: done (320/320; note :93).
- Acceptance, splash, metas, manifest and the three E2E specs use the new pair, 22px checks unedited: done for the
  named items; partly overall, because `theme-hint.js` and two more specs still use the old pair (issues 1, 2).
- Acceptance, `--font-ui` starts with Inter, no dependency, `fonts.css` or CSP change, precache bytes unchanged:
  done (font files byte-equal in size; total −348 B of token text).
- Acceptance, `cssVars.test.ts` passes with the base hits: done.
- Acceptance, docs updated and the diff inside Allowed paths: done.
- Acceptance, axe in light and dark, both CI runs green, after set captured: axe and after set done; CI is replaced
  by the post-CP-19 gate (coordinator ruling), and that gate would fail today on issue 1.

## 16. Clean-up

- No mutation, `__probe__` file or build change remains in the worktree. `dist/` and `dist-e2e/` were rebuilt from
  the clean head, and the mutant build lived only in `/tmp/nen-d4ar/dist-e2e-mut`.
- At the end I delete `/tmp/nen-d4ar` (spec copies, logs, probe, WebKit and mutant configs and outputs, merge-tree
  trees, the mutant build), per Kavin's disk rule of 01:14 UTC. The three `node_modules` entries inside it are
  symlinks to this worktree's `node_modules`; I unlink them first and leave the worktree's `node_modules` in place.
  The evidence this review needs is quoted above.

## Re-check 1 (2026-12-09)

Re-checker: Antigravity, Claude Opus 5.5 (the original reviewer). Fixer: gemini-4-neon. Head `5b28d67` on
`Kav-1n/d4a-tokens`; the fix round is `git log --first-parent 80617fe..5b28d67`. The merge base is still `63cc156`.
Worktree `d4a-tokens`, port 5910, 02:08 to about 02:45 UTC, server load 42 to 64. Brief: the coordinator's re-check
1 dispatch, checked against the "Fix round 1" section of `docs/notes/D4a.md`.

**Verdict: PASS (re-check 1).** 0 blockers, 0 majors, 0 minors, 1 nit (new). Issues 3–7, 9 and 10 go to
KNOWN_ISSUES by the coordinator's ruling and are not counted.

- All four briefed items are fixed as briefed. Issue 1 and issue 2 each have a test that fails on the `80617fe`
  file (I re-ran both), and the issue 2 guard also kills a mutant on either side of the pair. Nit 8's ratios are
  right (seven recomputed), and nit 11's heads are named.
- The Ruling 12 grep finds no assertion that still pins a replaced chrome value, on the head or on the merge with the
  stage, so the post-CP-19 CI has no D4a leftover to trip over.
- One new nit: the dev-only `scripts/icon-sheet.ts` keeps the old chrome palette (nit 12, R1.7). §12 is updated.

### R1.1 Head, base and start state

- `git status --short` at the start: empty. `git log --merges --oneline 80617fe..5b28d67`: empty.
- The four commits (times UTC):

| Commit | Time | Subject | Item |
|---|---|---|---|
| `61fdb14` | 01:39:06 | test(e2e): update D4a chrome token assertions in b13 settings and u2 presets | issue 1 |
| `a0d2474` | 01:40:18 | fix(theme): update public/theme-hint.js to D4a neutral theme-color pair and guard against drift | issue 2 |
| `0e692c6` | 01:41:26 | docs(design): correct recomputed contrast ratios in tokens.json and components.md | nit 8 |
| `5b28d67` | 02:07:53 | docs(design): record D4a fix round 1, grep audit, quoted failures, and run heads | nit 11 |

- `git diff --stat 80617fe 5b28d67`: 7 files, +124 / −44 (R1.4). `git diff --stat 0e692c6 5b28d67`: only
  `docs/notes/D4a.md`, +92 / −27, so the fixer's runs on `0e692c6` cover all the code at the head.

### R1.2 Items

| Item | Fixed | Change | Test | Fails on the `80617fe` file |
|---|---|---|---|---|
| Issue 1 (major) | yes | b13 :141 `'#101011'`, :170 `'rgb(16, 16, 17)'`; u2 :664, :665, :722, :723 `'rgb(244, 244, 246)'`, :747 `'rgb(17, 17, 20)'`; comments u2 :615, :701, :725 | the specs themselves: b13 `:54` "[SET-1] System/Light/Dark persists with theme-color, …" and u2 `:536` "[TOOL-2] large text badge cap …" | yes: b13 at `141:53`, u2 at `664:35` (R1.6 rows 10, 11) |
| Issue 2 (minor) | yes | `public/theme-hint.js:6` `'#101011' : '#F9FAFB'`; `themePersistence.test.ts:238`, `:245` | new case `src/app/settings/themePersistence.test.ts:263` "public/theme-hint.js theme-color literals match THEME_COLORS.dark.bg.app and THEME_COLORS.light.bg.app", plus the `:218` case | yes: `238:61` and `274:39` (row 12); both mutants fail too (rows 13, 14) |
| Nit 8 | yes | `tokens.json:87` 7.32, `:96` 14.69, `:434` 11.84; `components.md:170` names `bg.surfaceSubtle` `#EDF0F2` (4.78) and `bg.surface` `#FCFCFC` (5.33) | none needed (`$description` text) | n/a |
| Nit 11 | yes | `docs/notes/D4a.md:97–114` name a head per run; `:122` qualifies the Inter sentence | n/a | n/a |

- **Issue 1:** every new value equals `src/design/tokens.css`. Dark `--bg-app` `#101011` (:347, :425) is
  `rgb(16, 16, 17)`, dark `--glass-hc-border` `#f4f4f6` (:408, :486) is `rgb(244, 244, 246)`, and light
  `--glass-hc-border` `#111114` (:113) is `rgb(17, 17, 20)`. Dark `--glass-rt-border` `#32323c` (:405, :483) is the
  value in the :615 and :701 comments. The note lists each swap with its commit (`docs/notes/D4a.md:87–91`).
- All seven swapped assertions sit at the top level of their test bodies, so the passing head runs (rows 7 and 8)
  executed each one against the new value. The old value therefore fails at each of them, and the first one in each
  spec fails for real (rows 10 and 11). This settles the derived b13:170 and u2:665–747 item in §13. Row 10 also
  shows that the page has theme-color metas, so the `every()` at b13:141 cannot pass on an empty list.
- **Issue 2:** the new case reads the script through `@/test/nodeFs` (`getNodeFs`, `getNodePath`, `getRepoRoot`)
  and takes the pair out with one regex. It asserts that the match is not null, so a reshaped script fails instead
  of passing, then compares both literals, upper-cased, with `THEME_COLORS.dark.bg.app` and `.light.bg.app`
  (`src/design/tokens.ts:79`, `:17`). The `:218` case still runs the real script in jsdom and pins the pair.
- The new case catches drift from either side: a script mutant fails both cases (row 13), and a `THEME_COLORS`
  mutant fails only the new case (row 14), which is the drift the literal-pinning `:218` case cannot see.
  `dist/theme-hint.js` and `dist-e2e/theme-hint.js` carry the new pair and neither old value.
- **Nit 8:** I recomputed every ratio with my own WCAG 2.x code, not with `contrast.py`:

| Pair | Ratio | Written |
|---|---|---|
| `#D4C4FA` on `#101011` | 11.8414 | 11.84 (`tokens.json:434`) |
| `#4E545C` on `#F9FAFB` / `#FCFCFC` | 7.3164 / 7.4524 | 7.32 / 7.45 (`tokens.json:87`) |
| `#232529` on `#F9FAFB` / `#FCFCFC` | 14.6883 / 14.9614 | 14.69 / 14.96 (`tokens.json:96`) |
| `#636A73` on `#EDF0F2` / `#FCFCFC` | 4.7783 / 5.3309 | 4.78 / 5.33 (`components.md:170`) |

- Only the three `$description` strings changed in `tokens.json`: three −/+ pairs, each with the same `$value`.
  `scripts/tokens.ts` reads only `$value` (`unwrapTokenValue` :80–86, `resolveTokenValue` :88–94) and never
  `$description`, so no `tokens.css` or `tokens.ts` change is due, and `npm run tokens:check` agrees (row 4). No
  copy of the old wrong ratios is left in `docs/design`, the README or the PRD.
- **Nit 11:** the note now gives `7d51fa7` for tokens and contrast; `460c017` for typecheck, lint, Vitest, build,
  bundle, dist and build:e2e; `4046bc8` for Playwright; the shot sets as before; and `0e692c6` for the fix-round runs
  (:188). The Inter sentence says the Linux shots cannot show the change and names the checks that do. It cites
  "Chromium/WebKit … precache/offline probes", but my precache and offline probes ran on Chromium only (WebKit had
  the face-load test). That wording follows my own §11 line, so it is not a finding.

### R1.3 Ruling 12 grep

- **Old values:** a script parsed `src/design/tokens.css` at `63cc156` and at `5b28d67` block by block, resolving
  `var()` to primitives. 114 declarations changed value, 12 were added (the brand-mark keys) and none were removed.
  Their old values give 40 colour literals (`#f8f7fc`, `#191820`, `#222129`, `#2c273c`, `#322f3f`, `#4b4561`,
  `#f5f3fa`, `#d6d2e3`, `#ebe4fa`, `#2e234a`, `#565169` and 29 more). Accent and white count only in the alpha forms
  that changed.
- **Search:** every tracked text file in `e2e/`, `src/`, `public/`, `scripts/`, `index.html`, `harness.html` and
  `vite.config.ts`, except `tokens.css`, `tokens.ts` and the fixture. Each colour was searched as `#rrggbb[aa]` in
  any case, as `rgb()` / `rgba()`, and as a bare `r, g, b` triple: 164 hits in 45 files, every one classified below.
- **Non-colour values:** `e2e/` has no `blur(20px`, `saturate(160` or `boxShadow` assertion, and `toHaveCSS` checks
  only opacity and pointer-events. The only radius checks are the 22px pre-JS mark (`pwa-shell.spec.ts:114`) and
  D4a's own brand-mark checks. `backdropFilter` is checked only as `'none'` under reduced transparency
  (`u1-a11y-and-shell.spec.ts:178`). The base `tokens.css` has no `color-mix()`, so no computed colour escapes the
  literal search.

| Class | Where | Verdict |
|---|---|---|
| Ink: obsidian `#191820` / `#191820FF` and its tape variants, `#2D2A3AFF` | engine, ink, tape, tools, presets, inkExtras, zoomBox, templates and onboarding tests; `src/test/ink/fixtures.ts:18`; `core/defaults.ts:25`, `toolsState.ts:35`, `ink/color.ts:46`; `overlays.test.tsx:809` (swatch); e2e `b3-ink`, `b3x-ink-extras:527`, `u2-presets:495,545`, `u2-sheet:50` | frozen ink, OK |
| Page content: text-box, template and welcome defaults | `features/text/style.ts:22`, `templates/worker.ts:22`, `thumbnails.test.ts:90–91`, text `integration` / `render` / `units` tests, `welcomeContent.ts` (`#191820`; `#565169` at :286, :299) with `welcomeSeed.test.ts:384,386`, `accessors.test.ts:589`, `selection.textTap.test.ts:270` | content on paper, OK |
| Dark paper `#222129` / `[34, 33, 41, 255]` | `ink/color.ts:125`, `features/audio/replay.ts:136`, `b3-ink.spec.ts:369`, `test/ink/adaptiveGolden.ts:8`, `color.test.ts` | frozen paper, OK |
| `scripts/tokens.test.ts` (28 hits) | paper token rows, brand-mark keys (:375–387), the `#19182052` formatter case (:38) | frozen paper, Ruling 3, generator unit test: OK |
| `e2e/d4a-tokens.spec.ts` (11 hits) | brand-mark pins (:312–328) | Ruling 3, OK |
| `src/engine/tools/hover.ts:13` `rgba(25, 24, 32, 0.7)` | eraser hover ring on the overlay canvas, B3's contrast ring over paper | not a token, OK |
| `src/ui/toolbar/Toolbar.module.css:514` | comment naming `#2c273c` / `#322f3f` / `#4b4561` | known: issue 7 (D4c) |
| `scripts/check-dist.test.ts:42–43` | synthetic manifest with `theme_color` / `background_color` `#F8F7FC`; `check-dist.ts:120–135` only checks that they are non-empty strings | harmless; swap it when the file is next touched |
| `scripts/icon-sheet.ts` (14 hits) | `THEMES` (:272–299) and the sheet page background (:737) | new nit 12 (R1.7) |

- **Result:** no assertion in `e2e/` or `src/` still pins a replaced chrome value. The fixer's audit
  (`docs/notes/D4a.md:159–164`) reached the same answer with a shorter list.
- **Merged tree:** the same search over the 36 files in those paths that differ between the head and the tree that
  `git merge-tree --write-tree Kav1n/train-9-stage 5b28d67` writes (`6cfac13`). It finds 6 hits: 4 are also at the
  head (ink, paper, a swatch) and 2 are new, at `src/features/audio/replay.test.ts:636` and `:723`, both `#2e234a`.
  That is today's dark `--accent-wash` (`var(--nen-lavender-900)`, which D4a did not change; `#2e234a` is an old
  value only of dark `--bg-pressed`), and the test sets it on `<html>` itself, so it is not a leftover.
- Apart from that, the stage's added lines in `e2e/` and `src/` hold only `--nen-lavender-*` primitive literals
  (`#bca5f2`, `#9373d1`, `#a88be3`, unchanged by D4a), and its new CSS uses tokens. The merge with
  `Kav1n/feat-notenoughnotes-ipad-app` (`c16a1ca`) differs from the head only in docs.

### R1.4 Scope and frozen values

- `git diff --name-only 80617fe 5b28d67`: `docs/design/components.md`, `docs/design/tokens.json`,
  `docs/notes/D4a.md`, `e2e/b13/settings.spec.ts`, `e2e/u2-presets.spec.ts`, `public/theme-hint.js`,
  `src/app/settings/themePersistence.test.ts`. All are inside the paths the fix round allowed.
- `git diff --stat 80617fe 5b28d67 --` on `src/design/tokens.css`, `src/design/tokens.ts`,
  `src/design/frozenPalette.fixture.json`, `src/ui/brand`, `src/ink`, `src/engine` and `docs/design/brand`: empty.
  No ink, paper, accent or brand value moved.
- `tokens.json`: the three `$description` edits only; every `$value` is unchanged.
- Prettier on the three changed code files: clean (`public/` and `docs/` are in `.prettierignore`).

### R1.5 Composition (nothing resolved)

| Target | Ref | Merge base | `git merge-tree --write-tree --name-only <ref> 5b28d67` | Conflicts |
|---|---|---|---|---|
| `Kav1n/train-9-stage` | `35932da` | `63cc156` | exit 1 | `docs/design/ia.md` (known: B8's S12 / S13 / S13b) |
| `Kav1n/feat-notenoughnotes-ipad-app` | `089574c` | `c2d9813` | exit 0 | none |

- The stage moved one commit after my review (`81f4fa9` to `35932da`, Playwright timeouts in `playwright.config.ts`).
- Neither branch touches the seven fix-round files or `src/design` after its merge base, so the fixes survive both
  merges.

### R1.6 Checks (all on `5b28d67`)

One command at a time, under `nice -n 10` and `timeout`, with `E2E_PORT=5910` and `E2E_WORKERS=2`. `$P` is
`npx playwright test --project chromium-landscape --workers=2`. No queued run, no `npm run ci` and no WebKit.

| # | Command | Exit | Output tail |
|---|---|---|---|
| 1 | `npm run lint` | 0 | `eslint . --max-warnings 0`, no findings (5m12s) |
| 2 | `npm run typecheck` | 0 | `All 4 TypeScript projects passed.` (2m17s) |
| 3 | `npx vitest run --maxWorkers=2 src/design src/app/settings src/app/theme scripts/tokens.test.ts scripts/prejs-splash.test.ts` | 0 | `Test Files 11 passed (11)`, `Tests 40 passed (40)`, 16.98s |
| 4 | `npm run tokens:check` | 0 | `Token files match docs/design/tokens.json.`; `SUMMARY: 320/320 checks PASSED, 0 FAILED` |
| 5 | `npm run build && npm run check:dist && npm run check:bundle` | 0 | `check:dist passed (322 files checked; CSP verified in index.html).`; initial 189.6 KB (≤ 200.0), editor 183.6 KB (≤ 250.0), precache 6.13 MB (≤ 12.00), all PASS |
| 6 | `npm run build:e2e` | 0 | `precache 343 entries (6310.37 KiB)` |
| 7 | `$P e2e/b13/settings.spec.ts` | 0 | `7 passed (56.0s)` |
| 8 | `$P e2e/u2-presets.spec.ts` | 0 | `4 passed (57.2s)` |
| 9 | `$P e2e/d4a-tokens.spec.ts` | 0 | `5 passed (43.6s)` |
| 10 | `git show 80617fe:e2e/b13/settings.spec.ts > e2e/b13/settings.spec.ts`, then `$P` on it | 1 | `1 failed`: `:54:3` "[SET-1] System/Light/Dark persists with theme-color, …", at `141:53` `Expected: true`, `Received: false`; `6 passed (1.2m)` |
| 11 | the same for `e2e/u2-presets.spec.ts` | 1 | `1 failed`: `:536:1` "[TOOL-2] large text badge cap (150% and 200%) and dark/high-contrast ring specificity", at `664:35` `Expected: "rgb(245, 243, 250)"`, `Received: "rgb(244, 244, 246)"`; `3 passed (52.9s)` |
| 12 | `git show 80617fe:public/theme-hint.js > public/theme-hint.js`, then `npx vitest run --maxWorkers=2 src/app/settings/themePersistence.test.ts` | 1 | `2 failed`, `4 passed (6)`: the `:218` case at `238:61` "expected [ '#191820', '#191820' ] to deeply equal [ '#101011', '#101011' ]"; the new case at `274:39` "expected '#191820' to be '#101011'" |
| 13 | mutant: `'#F9FAFB'` to `'#F9FAFC'` in `public/theme-hint.js`, the same Vitest command | 1 | `2 failed`, `4 passed (6)`: the `:218` case at `245:62`; the new case at `275:39` "expected '#F9FAFC' to be '#F9FAFB'" |
| 14 | mutant: `THEME_COLORS.light.bg.app` to `'#F9FAFC'` (`src/design/tokens.ts:17`), the same Vitest command | 1 | `1 failed`, `5 passed (6)`: only the new case, at `275:39` "expected '#F9FAFB' to be '#F9FAFC'" |
| 15 | the two `git merge-tree` commands | 1, 0 | R1.5 |

- The failures in rows 10 to 12 are the ones the fixer quotes (`docs/notes/D4a.md:155–158`, `:168–169`).
- The bundle figures equal the review's (189.6 / 183.6 KB) and the note's (194,128 / 188,022 B).
- After each of rows 10 to 14 I restored the file with `git checkout -- <file>`; `git status --short` and
  `git diff --stat` were empty each time. Rows 5 and 6 built `dist/` and `dist-e2e/` from the clean head, and the
  proofs change only files that Playwright or Vitest read directly, so nothing was rebuilt from a mutant.

### R1.7 New findings

#### 12. NIT: `scripts/icon-sheet.ts` still draws icon sheets on the pre-D4 chrome

- **What is wrong:** `THEMES` (:272–299) hard-codes the old chrome: `bgApp` `#f8f7fc` / `#191820`, `bgSurface`
  `#ffffff` / `#222129`, `iconPrimary` `#2d2a3a` / `#eae6f5`, `textPrimary` `#191820` / `#f5f3fa`, `textSecondary`
  `#565169` / `#beb8cf`, `borderSubtle` `#d6d2e3` / `#322f3f` and `bgSelected` `#ebe4fa` / `#2e234a`. The sheet page
  is `#111017` (:737). Only `d4Surface` holds D4 values, so the next sheet would show glyphs on the old chrome.
- **Why only a nit:** nothing runs or imports it (no `package.json` script, no test, no `scripts/ci.ts` step), and it
  is outside D4a's paths. My first review missed it.
- **Suggested fix:** take the values from `THEME_COLORS` (`src/design/tokens.ts:14`) when the script is next used.
  Owner: the next icon-sheet task (D4c or a G task).

### R1.8 Rulings, KNOWN_ISSUES and what is left

- Ruling 12: now done. b13 and u2 are updated and listed (`docs/notes/D4a.md:87–91`), and no other assertion pins a
  replaced chrome value (R1.3).
- Deliverable 7 and its acceptance line: now done (`public/theme-hint.js` and the two specs).
- §12 is updated: the `theme-hint.js` line and the ratio line are gone (fixed in `a0d2474` and `0e692c6`), and the
  `icon-sheet.ts` line is new. The lines for issues 3–7, 9 and 10, the two CP-19 follow-ups and the H1 line stand.
- Left for later, outside this re-check: the post-CP-19 merge of the integration branch, the `docs/design/ia.md`
  conflict with B8, B8's two runtime vars in `RUNTIME_SET_VARS`, and the one full CI gate after CP-19.

### R1.9 Unverified

- The full CI, WebKit, and every E2E spec except the three above; those were searched by grep only (R1.3).
- That b13 and u2 pass on the base `63cc156` (still inferred from the literals, §13).
- Real-iPad behaviour (§13 stands).

### R1.10 Clean-up

- No mutation is left: rows 10 to 14 were restored with `git checkout`, and `git status --short` was empty before
  the commit.
- At the end I delete `/tmp/nen-d4arc1` (logs, the grep scripts and their outputs, the start-state files) and nothing
  else.

## Re-check 2 (2026-12-09)

Re-checker: Antigravity, Claude Opus 5.5 (the original reviewer). Fixer: gemini-4-neon. Head `9a13438` (tree
`5c9fcad`) on `Kav-1n/d4a-tokens`; this round is `git log --first-parent 83533b2..9a13438`, the post-CP-19
follow-up. Worktree `d4a-tokens`, port 5910, 06:30 to about 07:15 UTC, server load 52 to 69. Brief: the
coordinator's re-check 2 dispatch, checked against "Post-CP-19 Follow-Up" in `docs/notes/D4a.md` (:209–287).

**Verdict: PASS (re-check 2).** 0 blockers, 0 majors, 1 minor (new, #13), 0 nits.

- The CP-19 merge is resolved correctly, B8's two runtime vars are listed and guarded, and Ruling 12 holds on the
  merged tree: no assertion in `e2e/` or `src/` pins a replaced chrome value, so train 10's full CI has no D4a
  leftover to trip over.
- Of the four gate failures, three are fixed and one is a load flake; all four pass on the head. The 11 shot pairs
  show D4a's neutral chrome with ink and paper pixel-identical, and the branch merges cleanly with main and the open
  train 10 branches.
- New minor #13 (R2.10): since D4a, the Reduce Transparency (RT) half of b10's Find bar test cannot fail. The bar
  looks the same with RT on and off, so a mutant that drops RT on a system theme change passes every test on the
  head, while on the pre-D4a base it fails b10. The fix is two assertion lines, and I checked it (R2.9 rows 22–24).
- Nit 9 (card order) recurs in the CP-19 shot sets. §12 is updated.

### R2.1 Head, range and start state

- `git status --short` at the start: empty. The round has six commits and two merges (times UTC, 2026-12-09):

| Commit | Time | Subject | Note step |
|---|---|---|---|
| `b844aab` | 03:23:27 | merge: CP-19 candidate (3e87139) into D4a | 1 |
| `953dc6d` | 03:25:35 | test(design): add B8 runtime CSS vars and confirm KNOWN_UNDEFINED at 3e87139 (+3 / −1) | 2 |
| `fd15041` | 03:26:10 | test(e2e): update dark body --bg-app assertion in b7-pdf.spec.ts for D4a (+1 / −1) | 4 |
| `d7ba0fc` | 03:49:07 | wip(d4a): pause for VM shutdown with post-CP-19 wind-down state (note only, +45) | – |
| `a49d1ef` | 06:08:54 | test(e2e): update FindBar opaque backdrop-filter assertion in b10-search.spec.ts for D4a (+4 / −1) | 4, 7 |
| `7de2698` | 06:12:05 | test(e2e): target empty-state heading for No matches assertions in b10-search.spec.ts (+2 / −2) | 4, 7 |
| `a2797f6` | 06:22:30 | merge: integrate CP-19 recorded main (6091088) into d4a-tokens | 8 |
| `9a13438` | 06:28:20 | docs(notes): record D4a post-CP-19 gate, main merge, and verification results (note only, +56 / −17) | 7, 8 |

- Outside the two merges, the round changes only `src/design/cssVars.test.ts`, `e2e/b7-pdf.spec.ts`,
  `e2e/b10-search.spec.ts` and `docs/notes/D4a.md`. `git diff --stat 83533b2 9a13438` on `src/design`,
  `src/app/theme`, `public/theme-hint.js`, `src/ui/brand` and the design token docs shows only `cssVars.test.ts`;
  `tokens.css`, `tokens.ts` and the fixture did not move.

### R2.2 Check 1: the CP-19 merge (`b844aab`)

- `git show --remerge-diff b844aab` touches only `docs/design/ia.md`, where it removes the 5 conflict-marker and
  duplicate lines. No other file in the merge has a hand edit.
- The resolution keeps D4a's S12 row ("Quiet opaque chrome `SafetyBanner`"), B8's S13 row ("persisted on this
  device only…") and B8's new S13b row. It drops B8's S12 row and D4a's S13 row, both equal to the base. A row-level
  script over the base `63cc156`, ours `83533b2`, theirs `3e87139`, the merge and the head (20 rows: S1–S19 and
  S13b) confirms it: diff(ours → merge) equals diff(base → theirs), and diff(theirs → merge) equals
  diff(base → ours). So each side's change is kept once and nothing else moved. `ia.md` is unchanged after the merge.
- `THIRD_PARTY_LICENSES.md` and `vite.config.ts` merged right: `git diff 3e87139 b844aab` on each equals D4a's own
  `63cc156..83533b2` change. The licences keep Inter as the primary UI face (:47) and B10's minisearch 7.2.0 (:37),
  onnxruntime-web 1.31.1 (:38) and TrOCR / ORT Web (:5, :84, :85, :87). `vite.config.ts` keeps D4a's `#F9FAFB`
  manifest colours (:220–221) and B10's `defaultClientConditions`, `onnxruntime-web-use-extern-wasm` and
  `cacheWillUpdate`. Neither file changes after the merge.
- The second merge, `a2797f6` (main `6091088`), is clean: its `--remerge-diff` is empty. Main's commits since
  `3e87139` (`f50f847`, `ad1a7a1`, `968a877`, `6091088`) touch four E2E specs (b13 settings, b3e, gestures-keyboard
  and u2-presets; +37 / −6) and coordinator docs, and no `src/` file, as the note says (`docs/notes/D4a.md:258`).

### R2.3 Check 2: B8's runtime vars (`953dc6d`)

- B8 sets two custom properties from TypeScript, both in `src/features/audio/ui/bottomClearance.ts`:
  `--nen-audio-banner-top` (set at :42, removed at :36 and :44) and `--nen-editor-bottom-clearance` (set at :54,
  removed at :37 and :56). Their readers fall back to `0px` (`Audio.module.css:20`, `:29`;
  `Overlays.module.css:384`).
- `953dc6d` adds both to `RUNTIME_SET_VARS` (`src/design/cssVars.test.ts:16–17`), which now holds 12 names. They
  are exactly the names that `src/` sets at runtime (`style.setProperty`, the `colorVars` / `colorAttr` helpers and
  the `Popover.tsx:128`, `:137` style object): none is missing and none is extra.
- Mutants: deleting `:16`, then `:17`, each fails the test at `cssVars.test.ts:109:24`, which names the reader
  (`Audio.module.css: --nen-audio-banner-top`, `Overlays.module.css: --nen-editor-bottom-clearance`; R2.9 row 15).
- `KNOWN_UNDEFINED` (:24) still lists 6 files and 22 names, and its comment now cites the CP-19 base `3e87139`
  (:21). B8's names are not in it, as §12 asked.
- `src/design/frozenPalette.test.ts` passes on the head with the fixture unedited (R2.9 row 3), as Step 3 says.

### R2.4 Check 3: Ruling 12 on the merged tree

- **Old values:** the R1.3 parse of `src/design/tokens.css`, `63cc156` against the head: 114 declarations changed
  value, 12 were added and none were removed. Their old values give 54 colour literals (R1.3 counted 40; this run
  also counts the changed alpha forms) and nine non-colour changes: `--font-ui` (Inter first), `--glass-backdrop`
  (blur to `none`, in the light block and both dark blocks) and five radii (`2xl` 26 → 10, `xl` 20 → 10, `lg`
  16 → 10, `md` 12 → 8, `sm` 8 → 6 px).
- **Search:** the R1.3 paths on the head, 1295 tracked files: 189 hits in 54 files. 157 hits in 45 files are lines
  that R1.3 already classified (the same text at `5b28d67`). The 32 new hits all arrived with train 9, and all are
  page content:

| Class | Where | Verdict |
|---|---|---|
| Ink `#191820` / `#191820ff` (16) | `e2e/support/handwriting.ts:121`; `src/app/editor/elements/elements.test.tsx:26`, `:310`, `:512`; `src/engine/elements/elements.test.ts:68`, `:188`, `:204`, `:318–320`; `src/features/export/backup/elementsBackup.test.ts:49`, `:285`; `src/features/export/pdfExport.test.ts:187`, `:199`, `:208`; `pdfExport.bench.ts:264` | frozen ink, OK |
| Text and ink runs in export plans (11) | `src/features/export/client.test.ts:90`, `:592` (`rgba(25, 24, 32, 0.5)`, the same ink at half alpha); `plan.test.ts:220`, `:242`, `:265`, `:293`, `:574`; `pdfExport.test.ts:151`, `:682`; `pdfExport.bench.ts:534`, `:549` | content on paper, OK |
| Dark paper `#222129` (5) | `src/features/export/client.test.ts:56`; `src/features/export/pdf/build.test.ts:99`, `:253`, `:312`, `:443` | frozen paper, OK |

- **Train 9's added lines** (`63cc156..3e87139`): 33 hits, the 32 above and `e2e/b7-pdf.spec.ts:825`, the only
  chrome assertion. `fd15041` sets it to `rgb(16, 16, 17)`, dark `--bg-app` `#101011` (`tokens.css:347`, `:425`),
  and it passes on the head (R2.9 row 10).
- **Non-colour values:** every `backdrop-filter` assertion in `e2e/` expects `none` (b3e `:553`, `:600`; u1 `:178`;
  b10 `:1098`, `:1102`, `:1107`), `e2e/pwa-shell.spec.ts:96–114` already uses D4a's values, and the radius and font
  checks in `b5-text` (:313–319) and `b6-images` (:309–337) do not read D4a tokens.
- **Result: no leftover** apart from frozen ink and paper. No assertion on the head pins a replaced chrome value, so
  train 10's full CI has none to trip over. The comment at `e2e/b3e-elements.spec.ts:518` still cites
  `tokens.css:614`, which is now :619 (cosmetic; not counted).

### R2.5 Check 4: the Find bar and the heading locators (`a49d1ef`, `7de2698`)

- **Opaque in both states, per D4a's docs:** `docs/design/tokens.md` §3 (:167–176: `--glass-bg` `#FCFCFC` /
  `#202025` at alpha 1 with and without RT, `--glass-backdrop` `none` everywhere) and §3.1 (:182, :189),
  `docs/task-specs/D4a.md:85` and `docs/design/components.md:34–43`. FindBar draws with those tokens
  (`src/features/search/ui/FindBar.module.css:24–28`; RT rules at :72–87). In `tokens.css`, `--glass-rt-bg` equals
  `--glass-bg` and `--glass-rt-border` equals the `--glass-border` colour (light :105–110, dark :400–405 and
  :478–483). So the bar's computed style is the same with RT on and off, and only `<html data-reduce-transparency>`
  tells the states apart. RT still changes other surfaces: it removes the inner highlight and switches
  `--border-glass` and the scrim (`tokens.css:632–639`).
- **The new assertion:** `a49d1ef` replaces `not.toHaveCSS('backdrop-filter', 'none')`, which D4a made false, with
  three checks after RT is turned off: the attribute is gone (`b10-search.spec.ts:1105`), `backdrop-filter` is
  `none` (:1107) and the background is `rgb(252, 252, 252)` (:1108, light `--glass-bg` `#fcfcfc`). All three match
  the docs. Mutant M1, in which RT cannot be turned off (`applyTheme.ts:25`), fails it at `1105:42` (row 16).
- **RT not reaching the page:** the new assertion does not catch this. Mutant M2, in which the attribute is never
  set (`applyTheme.ts:22`), passes b10's Find bar test. b13 (`e2e/b13/settings.spec.ts:145:40`) and two unit tests
  (`src/app/shell.test.tsx:59:81`, `src/app/settings/themePersistence.test.ts:73:83`) catch it (row 17). So the
  suite still guards this path, but b10 no longer does.
- **RT surviving a system theme change:** nothing guards it on the head. Mutant M3 makes `onMediaChange`
  (`applyTheme.ts:94–98`) re-apply the theme with RT `false`. It passes Vitest, b10 and b13 (row 18). On the base
  `3e87139`, whose `applyTheme.ts` is identical, the control passes and M3 fails b10 at `1102:33` with
  `Received: "blur(22px) saturate(1.7)"` (rows 19 and 20). D4a's opaque panel therefore made the RT-on loop
  (:1097–1103) vacuous: it checks only `backdrop-filter: none`, which now holds in every state. `a49d1ef` fixed only
  the RT-off half. This is new minor #13 (R2.10).
- **Did a glass surface lose its only test?** For its look, no: the Find bar's material is pinned at :1107–1108,
  `e2e/d4a-tokens.spec.ts` checks the material tokens with the RT attribute set directly (:145, :207), and the
  other backdrop checks (b3e, u1) still expect `none` under RT. The one behaviour that lost its only test is RT
  surviving a theme change (#13).
- **Heading locators (`7de2698`):** the gate's `:1264` failure (now `:1267`) was a strict-mode violation:
  `getByText('No matches for "world"')` matched both the empty-state `<h2>` and the `role="status"` live region.
  `getByRole('heading', { name })` matches only the `<h2>`, with the same text (`library.emptySearchTitle`,
  `'No matches for "{query}"'`, `src/ui/strings/en.ts:62`). The `:1212` locator ("qzxjv") passed at the gate and
  is changed the same way. Both tests pass on the head (row 11). Neither sets `exact: true`, so the name match is a
  case-insensitive substring, the same rule `getByText` used before. I do not count this.

### R2.6 Check 5: the gate log

- `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/d4a-tokens-20261209-044546.log` (3273 lines): ticket 5,
  in slot 2 from 05:36:36, last written at 06:07. The command was a `&&` chain under `timeout 10800 sh -c`, not
  `npm run ci`. It ran on `d7ba0fc`, whose code equals `fd15041`; I infer this from the timing and from the two
  b10 failures, which match the lines before `a49d1ef`.
- It ran every `npm run ci` stage (`scripts/ci.ts:36–69`), in a slightly different order. Each stage before E2E
  passed: format, lint, typecheck (4 projects), tokens 320/320 (:382), `test:coverage` 368 files and 4359 tests
  (:1089–1090), build 388 entries (:2315), `check:dist` 387 files (:2323), `check:bundle` 192.8 KB / 223.4 KB /
  9.89 MB, `check:deps` 597 packages (105 runtime), audit with 0 production vulnerabilities (4 moderate, dev only),
  and `build:e2e` 408 entries (:2796).
- E2E ran on chromium-landscape only, while `npm run ci` runs `playwright test` on all 8 projects: 332 tests,
  "4 failed, 16 skipped, 312 passed (13.2m)" (:3267–3273). The four failures match the note
  (`docs/notes/D4a.md:252–256`):

| Gate failure | At | Disposition | On the head |
|---|---|---|---|
| `e2e/b10-search.spec.ts:1026` [SRCH-1] Find bar | `1105:35`, `not.toHaveCSS('backdrop-filter', 'none')` | Ruling 12, `a49d1ef` | passes (row 11); see #13 |
| `e2e/b10-search.spec.ts:1251` [SRCH-2] [SEL-3] | `1264:58`, strict mode, two elements | `7de2698` | passes (row 11) |
| `e2e/gestures-keyboard.spec.ts:208` [GEST-4][HIST-1] | `220:73`, 'Undid stroke' not attached within 15 s | load flake | 8 passed, 1 skipped at load 52 (row 13) |
| `e2e/u2-presets.spec.ts:57` [TOOL-2] | `209:5`, axe `[moderate] region` on the tip toast | `ad1a7a1`, via `a2797f6` | 4 passed (row 14) |

- The coordinator ruled that no second gate is needed and that train 10's full CI is the merge gate
  (`docs/notes/D4a.md:257`).

### R2.7 Check 6: the 11 screenshot pairs

- `.shots/D4/before/` (taken on `3e87139` at 03:27) against `.shots/D4/after-d4a-cp19/` (`fd15041`, 03:45). Each
  pair has equal sizes (2360×1640, 2048×1536, 1640×2360 or 640×1600) and RGB pixels. No image library is
  installed, so I compared them with a small zlib-based PNG decoder of my own:

| Shot | Changed pixels |
|---|---|
| editor-light | 19.4% |
| editor-dark | 21.7% |
| editor-light-320x800 | 59.4% |
| tool-options | 36.3% |
| library-light-1180 | 90.6% |
| library-light-1024 | 91.1% |
| library-light-820 | 92.1% |
| library-dark | 90.8% |
| library-drawer | 98.8% |
| sheet-light | 95.4% |
| sheet-dark | 95.5% |

- **Ink and paper:** in editor-light and editor-dark, every one of the 9102 Obsidian `#191820` pixels in the after
  shot sits at the same place in the before shot. The before shots have 11099 and 9976 such pixels; the extra ones
  are old chrome text. Paper, rules and margin are unchanged.
- **Viewed:** library-light-1180, tool-options, sheet-dark, editor-dark and editor-light-320x800. Only the neutral
  greys, the opaque islands and panels, lighter shadows, the smaller card radius and the neutral scrim change
  (`rgba(25, 24, 32, 0.32)` to `rgba(17, 17, 20, 0.2)`, `docs/design/tokens.md:189`). At 320 pt the island no
  longer shows ink through it, as specified. The accent buttons (`#7151B8` / `#BCA5F2`), the `bg.selected`
  lavender and the pill islands stay. The Pen options "Ballpoint" overlap is in both sets (known,
  `docs/KNOWN_ISSUES.md:330`).
- **Train 9 against D4a:** in the editor and tool-options shots the two changes commute. Train 9 alone changes
  2.37% / 3.13% of editor-light / editor-dark, in the toolbar band; on top of D4a it changes 1.00% / 1.31%, in the
  same band (B7's Export/Share button, `docs/notes/D4a.md:233`). editor-light-320x800 changes 0.00% both ways, and
  tool-options 11.60% and 6.72%, in the toolbar band and the popover.
- **Nit 9 recurs:** the five library cards that tie on "Last edited" come out in a different order in each of the
  four sets (cover colours sampled at the seven card centres; Seminar Readings stays first and MATH 204 last). So
  the library and sheet pairs cannot be compared card by card, and their train 9 deltas (15.0–30.6% without D4a,
  21.7–40.2% with it, over the same boxes) come from the order, not from train 9 content. §12's nit 9 line stands.

### R2.8 Check 7: composition (nothing resolved)

Refs as of about 07:00 UTC; each one merged with the head by `git merge-tree --write-tree`.

| Target | Ref | Merge base | Exit | Result |
|---|---|---|---|---|
| `Kav1n/feat-notenoughnotes-ipad-app` | `ecaac20` | `6091088` | 0 | differs from the head only in four coordinator docs (`ecaac20`, 06:51) |
| `Kav-1n/q3-faults` | `e6bee1e` | `5e0bc0d` | 1 | `docs/KNOWN_ISSUES.md` only (`package.json` auto-merges); q3 conflicts there with main as well |
| `Kav-1n/b7f-pdf-size` | `eaf3a7a` | `6091088` | 0 | none |
| `Kav-1n/q1-perf` | `e049228` | `6091088` | 0 | none |
| `Kav-1n/s1-security` | `b0a24a9` | `3e87139` | 0 | none |
| `Kav-1n/t9a-anothertab` | `503bdba` | `6091088` | 0 | none |
| `Kav-1n/t10b-elements` | `5ac2d51` | `6091088` | 0 | none |
| `Kav-1n/t10c-tests` | `c902098` | `6091088` | 0 | none |
| `Kav-1n/d4b-library`, `Kav-1n/d4c-editor` | `d897c0b`, `a523b57` | `9a13438` | 0 | both build on this head |

- The lines these branches add hold no old chrome value apart from frozen ink (`src/test/bench/fixtures.ts:57` in
  q1-perf) and frozen paper (`src/features/export/pdf/centreline.test.ts:135` in b7f), and no `backdrop-filter`,
  blur, radius or font assertion.

### R2.9 Checks (on `9a13438` unless the row says otherwise)

One command at a time, under `nice -n 10` and `timeout`, with `E2E_PORT=5910` and `E2E_WORKERS=2`. `$P` is
`npx playwright test --project=chromium-landscape --workers=2`. No queued run and no `npm run ci`.

| # | Command | Exit | Output tail |
|---|---|---|---|
| 1 | `npm run typecheck` | 0 | `All 4 TypeScript projects passed.` (50 s) |
| 2 | `npm run lint` | 0 | `eslint . --max-warnings 0`, no findings (3m35s) |
| 3 | `npx vitest run --maxWorkers=2 src/design src/app/settings scripts/tokens.test.ts scripts/prejs-splash.test.ts` | 0 | `Test Files 11 passed (11)`, `Tests 40 passed (40)` |
| 4 | the note's Vitest command (`docs/notes/D4a.md:224`) | 0 | `Test Files 6 passed (6)`, `Tests 35 passed (35)`, 9.86s |
| 5 | `npm run tokens:check` | 0 | `SUMMARY: 320/320 checks PASSED, 0 FAILED` |
| 6 | `npm run build`, `npm run check:dist`, `npm run check:bundle` | 0, 0, 0 | `precache 388 entries (10126.18 KiB)`; `check:dist passed (387 files checked; CSP verified in index.html).`; initial 192.8 KB, editor 223.4 KB, precache 9.89 MB (383 files), all PASS |
| 7 | `npm run build:e2e` | 0 | `precache 408 entries (10165.07 KiB)` |
| 8 | `$P e2e/d4a-tokens.spec.ts` | 0 | `5 passed (12.5s)` |
| 9 | the same on `webkit-landscape`, then `webkit-portrait` | 0, 0 | `5 passed (16.7s)`; `5 passed (17.8s)` |
| 10 | `$P e2e/b7-pdf.spec.ts -g "dark theme"` | 0 | `1 passed (4.0s)` |
| 11 | `$P e2e/b10-search.spec.ts` | 0 | `5 passed (27.4s)`, `6 skipped` (the model-file group) |
| 12 | `$P e2e/b13/settings.spec.ts` | 0 | `7 passed (27.6s)` |
| 13 | `$P e2e/gestures-keyboard.spec.ts` (load average 51.6 at the start) | 0 | `8 passed (43.7s)`, `1 skipped` |
| 14 | `$P e2e/u2-presets.spec.ts` (load average 64.8 at the end) | 0 | `4 passed (34.8s)` |
| 15 | mutant: delete `src/design/cssVars.test.ts:16`, then `:17`; `npx vitest run --maxWorkers=2 src/design/cssVars.test.ts` | 1, 1 | at `109:24`: `+ "src/features/audio/ui/Audio.module.css: --nen-audio-banner-top"`; `+ "src/ui/overlays/Overlays.module.css: --nen-editor-bottom-clearance"` |
| 16 | M1: `applyTheme.ts:25` `root.removeAttribute('data-reduce-transparency')` to `root.setAttribute('data-nen-mutant', 'm1')`; Vitest (`src/app/shell.test.tsx`, `themePersistence.test.ts`), `build:e2e`, `$P e2e/b10-search.spec.ts -g 'Find bar'` | 1, 0, 1 | Vitest `shell.test.tsx:66:81` `expected 'true' to be null`; b10 `1105:42` `Expected: not "true"`, `Received: "true"` |
| 17 | M2: `applyTheme.ts:22` `if (reduceTransparency)` to `if (reduceTransparency && doc.title === 'nen-mutant-m2')`; the same three, plus `$P e2e/b13/settings.spec.ts -g 'persists with theme-color'` | 1, 0, **0**, 1 | Vitest `shell.test.tsx:59:81`, `themePersistence.test.ts:73:83`; b10 `1 passed (15.5s)`; b13 `145:40` `Expected: "true"`, `Received: ""` |
| 18 | M3: `applyTheme.ts:97` `applyCurrent()` to `applyThemeToDocument(themeStore.getState().theme, false, doc)`; the same four | **0**, 0, **0**, **0** | Vitest `15 passed (15)`; b10 `1 passed (16.5s)`; b13 `1 passed (6.2s)` |
| 19 | base `3e87139` (a `git archive` copy in `/tmp`): `build:e2e`, `$P e2e/b10-search.spec.ts -g 'Find bar'` | 0, 0 | `precache 408 entries (10165.41 KiB)`; `1 passed (26.1s)` |
| 20 | M3 on that copy, the same two | 0, 1 | `1102:33` `Expected: "none"`, `Received: "blur(22px) saturate(1.7)"` |
| 21 | `build:e2e` on the clean head after rows 16 to 18 | 0 | `precache 408 entries (10165.07 KiB)`; no mutant marker in `dist-e2e`; the file listing md5 equals the one before the mutants |
| 22 | head `9a13438` (a `git archive` copy in `/tmp`) with #13's fix in the spec (one line after :1097, one after :1101): `build:e2e`, `$P e2e/b10-search.spec.ts -g 'Find bar'` | 0, 0 | `precache 408 entries (10165.07 KiB)`; `1 passed (18.8s)` |
| 23 | M3 on that copy, the same two | 0, 1 | `1103:40` (the new assertion in the loop) `Expected: "true"`, `Received: ""` |
| 24 | M2 on that copy, the same two | 0, 1 | `1098:38` (the new assertion after RT is turned on) `Expected: "true"`, `Received: ""` |
| 25 | the `git merge-tree` commands and branch scans (R2.8) | 0 or 1 | R2.8 |

- Each mutant build carried its marker (`data-nen-mutant` or `nen-mutant-m2`) in `dist-e2e/assets/main-*.js`, so
  the Playwright rows ran the mutant. After rows 15 to 18 I restored the file, and `git status --short` was empty.
- Rows 1 to 7 match the gate log (R2.6) and the note's Step 6 figures.

### R2.10 New findings

#### 13. MINOR: since D4a, the Reduce Transparency half of b10's Find bar test cannot fail

- **File:** `e2e/b10-search.spec.ts:1094–1103`, in "[SRCH-1] the Find bar highlights matches…" (:1026).
- **What is wrong:** the comment (:1095–1096) says the bar stays solid under RT when the system theme changes,
  "which re-applies the root attributes from the theme store". The loop checks only `backdrop-filter: none`. Before
  D4a the bar blurred without RT, so the check failed if a theme change dropped RT. D4a makes the panel opaque with
  no backdrop in every state (`src/design/tokens.css:105–110`, `:400–405`, `:478–483`), so the check now passes
  whether RT is on or off. `a49d1ef` rewrote the RT-off half (:1104–1108) and left this half as it was.
- **Evidence:** R2.9 rows 17 to 20. M3 (a theme change re-applies RT as off) passes every test on the head and
  fails b10 on the base at `1102:33`. M2 (RT never reaches the page) passes b10 too; only b13 `:145` and two unit
  tests catch it.
- **Why only minor:** nothing is broken for users and CI stays green. The Find bar's material is pinned
  (:1107–1108), and RT is still tested everywhere except on the theme-change path. But RT still matters after D4a
  (inner highlight, `--border-glass`, scrim; `tokens.css:632–639`), and the review template lists tests that
  cannot fail as a defect.
- **Suggested fix:** assert the attribute in the RT-on half, with
  `await expect(page.locator('html')).toHaveAttribute('data-reduce-transparency', 'true');` after
  `setReduceTransparency(page, true)` (:1097) and after `settleTransitions(page)` in the loop (:1101). Rows 22 to
  24 show that this passes on the head and fails on M3 and M2. Optionally, also add a `themePersistence.test.ts`
  case that fires the media listener with RT on and checks the attribute. Owner: D4d, or B10's next round.

### R2.11 Rulings, KNOWN_ISSUES and what is left

- Ruling 12: still done on the merged tree (R2.4). Train 9's one leftover (`e2e/b7-pdf.spec.ts:825`) is fixed and
  listed (`docs/notes/D4a.md:217`).
- §12's two CP-19 follow-ups are done: B8's vars are in `RUNTIME_SET_VARS`, the `ia.md` conflict keeps both sides
  (R2.2, R2.3), the fixture matches unedited (row 3) and the before set was re-taken on `3e87139` (note :220,
  R2.7). §12 drops both lines, adds one for #13 and notes that nit 9 recurs. The lines for issues 3–7, 9 and 10,
  nit 12 and the H1 line stand.
- Left for later: the two #13 assertions, and train 10's full CI on all eight Playwright projects.

### R2.12 Unverified

- The full CI on this head. Here, E2E ran on chromium-landscape only, plus `e2e/d4a-tokens.spec.ts` on
  `webkit-landscape` and `webkit-portrait`. The gate ran chromium-landscape only, and neither it nor the note
  records a run on this head of the `@layout` projects (`webkit-pro13`, `webkit-1024`, `webkit-split`,
  `webkit-slim`) or of `chromium-desktop`.
- Every other E2E spec was checked by grep only (R2.4).
- Real-iPad behaviour (§13 stands).

### R2.13 Clean-up

- No mutation is left in the worktree. Rows 15 to 18 were restored and checked, and row 21 rebuilt `dist-e2e` from
  the clean head; `dist/` was built only from the clean head (row 6). Rows 19, 20 and 22 to 24 ran in `/tmp` copies.
- At the end I delete `/tmp/nen-d4arc2` (logs, scripts, the base and head copies and their builds) and nothing
  else. The two `node_modules` entries in it are symlinks to this worktree's `node_modules`; I unlink them first and
  leave the target in place.
