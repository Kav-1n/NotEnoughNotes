# HF8 review: Contact size helper line

Reviewer: Opus (Antigravity), task `task_8d7651ca5b4b`, dispatch `ctx_d93c615feb6c`, 2026-12-10 (UTC).
Reviewed: `Kav-1n/ipad-hotfix-8` at `6e18d7e4` against its base `4323cc33` (release 2). Release 3 candidate:
`Kav-1n/release-hf6` at `040deca8`. I changed no product code; this note is my only commit.

## Verdict: PASS

- HF8: 0 blockers, 0 majors, 1 minor, 1 nit.
- Pre-existing, not HF8 and not counted above: 1 minor (finding 3, the Settings header at 320 pt and 200 % text).
- The shipped line is byte-identical to the approved line. The slider's accessible description is that line in
  Chromium and WebKit, and no other string or slider changed. The layout is clean at every size, text size and theme
  the task asks for, and the contrast is 7.45:1 (light) and 8.45:1 (dark). The tests caught all 8 drift mutants I
  tried, and HF8's E2E spec fails on the base as it should. HF8 can join release 3: the merge with `040deca8` is clean.

## Findings

### 1. minor: owner retest step 2 sends the owner to a Settings button that does not exist

- **Where:** `docs/notes/HF8.md:67` ("Tap the **Settings** gear icon (bottom-left of the Library sidebar, or top
  toolbar inside a notebook)").
- **Problem:** at `6e18d7e4` the only way into Settings is the "Settings" button (gear icon and label) in the Library
  sidebar footer (`src/app/library/Sidebar.tsx:237-247`). No notebook toolbar opens Settings: the only navigations to
  the settings route are `Sidebar.tsx:243` and the install coach (`src/app/onboarding/install.ts:173`). Below 1024 pt
  (portrait on every iPad smaller than 12.9-inch) and at 150 % text or more, the sidebar is a drawer
  (`src/app/layout/widthClass.ts:25-28`) that opens from "Open sidebar" at the top left
  (`src/app/library/index.tsx:1215-1221`), and step 2 does not say so. The other steps are right: Gestures, the
  Advanced heading (`src/app/keyboard/SettingsRows.tsx:513-515`), Palm rejection (advanced) (`:561`), Pen lockout to
  Draw-mode handover (`src/app/keyboard/settingsRows.ts:30-36`) and General & appearance (`src/ui/strings/en.ts:285`).
- **Fix:** replace step 2 with "In the Library, tap **Settings** at the bottom of the sidebar. In portrait, tap
  **Open sidebar** (top left) first." Optional, to make the steps shorter: a plain text line looks the same in a Safari
  tab and in the Home Screen app, so one of the two is enough, and the check fits in 5 steps:
  1. In the Library, tap Settings at the bottom of the sidebar (in portrait, tap Open sidebar at the top left first).
  2. Tap Gestures, scroll to Advanced and tap Palm rejection (advanced).
  3. Under Contact size (88 pt), the line reads as approved and wraps with nothing cut off or covered.
  4. None of the other 7 sliders (Pen lockout to Draw-mode handover) has a line under it.
  5. Rotate the iPad, switch to Dark in Settings › General & appearance, and look at the line again.

### 2. nit: the 320 pt, 200 % shot hides the row's label and value under the sticky header

- **Where:** `e2e/hf8-contact-hint.spec.ts:317` (`scrollContactIntoView(page, 'start')` before the
  `split-320-200pct` shot at `:321`).
- **Problem:** scrolling the row to the top puts the "Contact size" label and the "88 pt" value under the sticky
  stack header, so `.shots/HF8/webkit-landscape-split-320-200pct.png` shows the hint but not what it describes. The
  geometry check at `:320` still passes because it compares the row's own boxes and does not test what covers them.
- **Fix:** scroll to `'center'`, as `:313` does. My shot `.shots/HF8/review-hf8-320-200pct-light-row.png` shows that
  the whole row (label, value, slider and the 14 lines of the hint) then fits below the header at 320×820 and 200 %.

### 3. minor, pre-existing (not HF8): the Settings back label runs over the section title at 320 pt and 200 % text

- **Where:** `src/app/settings/Settings.module.css:189-204` (`.backButton`: `min-width: 44px`, no `flex-shrink: 0`,
  no `white-space: nowrap`) inside `.stackHeader` (`:165-178`, flex with `space-between`), next to `.detailTitle`
  (`:132-142`, `min-width: 0`, ellipsis). Markup: `src/app/settings/SettingsScreen.tsx:205-220` (back button
  `:208-218`, its "Settings" span `:217`, title `:220`).
- **What happens:** in Settings › Gestures at 320×820 with 200 % text (WebKit), the back button shrinks to 91 pt
  (x 12–103). Its one-word "Settings" label keeps its width (x 40–173) and paints over the clipped title "Gestures"
  (x 111–195): 62 pt of overlap. At default text there is no overlap (label x 40–107, title x 133–220).
- **Which builds:** measured the same on `4323cc33` (release 2, live) and `6e18d7e4` (HF8). `040deca8` (release 3
  candidate) has the same two header files (blobs `66ae3194` for `Settings.module.css` and `28f108d6` for
  `SettingsScreen.tsx`). It is fixed on train 13 (`77ad71a4` as given; the branch is now at `e7c649e8`, which still
  has the fix) and on Q2c (`948e3e60`, `Kav-1n/q2b-audit`): under 600 pt the button is icon-only (44 pt) with the
  accessible name "Settings", and the overlap is 0. The title still ends in an ellipsis ("Ges…"), which Q2's review
  accepted.
- **Fix commit and tracking:** `893cdd8d` (Q2, "fix compact Settings back button") fixes it, for
  `docs/notes/Q2-review.md` finding 10 (minor). It is on the integration branch `Kav1n/feat-notenoughnotes-ipad-app`,
  on train 12, train 13 and `Kav-1n/q2b-audit`, but not on the release line (`4323cc33`, `040deca8`). No
  `docs/KNOWN_ISSUES.md` entry covers it, on any of the four heads or in the coordinator's working copy, and
  `docs/TASKS.md` (integration head `94a89e69`, `040deca8`, train 13) has no task that brings it to the release line.
  HF8 does not touch the header.
- **Suggested fix (not done):** let the next release carry the two Settings hunks of `893cdd8d`
  (`git diff 893cdd8d^ 893cdd8d -- src/app/settings/Settings.module.css src/app/settings/SettingsScreen.tsx`, 17 + 3
  changed lines). They add `flex-shrink: 0`, `justify-content: center` and `white-space: nowrap` to `.backButton`, a
  `.backLabel` hidden under `@media (max-width: 599px)` (with `padding-inline: 0` on the button there), and
  `aria-label={tSettings('settings.back')}` on the button. `git apply --check` of those hunks passes on the
  release-line files (CSS offset −2 lines). The rest of `893cdd8d` (overlays, Elements scroller,
  `e2e/q2-a11y-audit.spec.ts`, which the release line does not have) is not needed for this. If train 13 reaches a
  release first, it brings the fix.
- **Shots:** `.shots/HF8/review-header-320-200pct-{base-4323cc33,hf8-6e18d7e4,train13-77ad71a4,q2c-948e3e60}.png`.

## Checks

### 1. Copy

- `settings.palmContactSizeHint` (`src/ui/strings/en.ts:1033-1034`) is byte-identical to the approved line: 275
  characters, ASCII only, straight quotes. I compared it with Node against the line in my task text (its line breaks
  folded to spaces); both have the SHA-256 prefix `b3c5320c53e0bcd9`.
- The `en.ts` diff adds 3 lines and removes none, so no other string changed.
- The comment at `en.ts:1032` (119 characters, within the limit) is `// src: owner-approved copy (Kavin, 2026-12-10);`
  followed by `docs/adr/0006-input-gestures-platform-bridge.md §2 (HF4d pen window)`. It names the source and then the
  doc, like `// src: coordinator (B11v D3)`. No earlier entry cites an owner approval, so there is nothing to copy.
  Acceptable.
- The settings row is called "One-finger drag on canvas" (`en.ts:303`), and the line says "One-finger drag". That is
  the owner's approved wording, so it is not a finding.
- The numbers match the engine: the relaxed limit is `INPUT_CONFIG.contactSizePt.max` (`src/engine/palm/shield.ts:166`),
  which is 112 (`src/engine/input/config.ts:28`). The pen window is `cfg.penWindowMs` (`shield.ts:324`), default
  1500 ms (`config.ts:39`), and it is not one of the 8 palm settings a user can change.

### 2. Semantics and accessibility tree

- **Code:** `SliderRow` takes `hint?` and links it with `useId()` (`src/app/keyboard/SettingsRows.tsx:145`, `:158`,
  `:161-163`). `PalmSliderRow` passes `t(slider.hint)` only when the entry has one (`:346`), and only
  `palm.contactSizePt` has one (`src/app/keyboard/settingsRows.ts:26`). `Slider` sets
  `aria-describedby={describedBy}` (`src/ui/primitives/Slider.tsx:50`), which React leaves out when it is undefined.
  The hint is a `<span>` with the `.sub` style after the slider in the same row, so it reads after the control.
- **Unit tests:** `src/ui/primitives/primitives.test.tsx` checks that a Slider without `describedBy` has no
  `aria-describedby`, and that one with it links. `SettingsRows.test.tsx:239` checks the link, the text, and that the
  other 7 palm sliders have no `aria-describedby`.
- **Chromium** (CDP `Accessibility.getFullAXTree`, chromium-landscape): role slider, name "Contact size", description
  equal to the approved line, value 88, min 64, max 112.
- **Both engines** (my probe, chromium-landscape and webkit-landscape, both passed): the slider's accessible name is
  "Contact size" and its accessible description is the line (Playwright's `toHaveAccessibleName` and
  `toHaveAccessibleDescription`). Of the 10 sliders on the page, only Contact size has `aria-describedby`; the other 9
  have an empty description. `aria-describedby="_r_o_"` points to exactly one element, a `SPAN`, and the page has no
  duplicate ids. `ariaSnapshot` shows `slider "Contact size": "88"` followed by the line.
- **Unique ids:** `GestureSettingsSection` renders only in `src/app/settings/sections/Gestures.tsx`, and
  `SettingsScreen` renders either the split or the stack layout, never both, so the section and its ids appear once.
- **Limit:** WebKit's native accessibility tree is not reachable here (no Mac or VoiceOver, and Playwright 1.65 has no
  `page.accessibility`), so WebKit was checked through Playwright's accessible name and description computation.
  What VoiceOver on an iPad says, and when, is unverified.

### 3. Layout, text size, theme, contrast and shots

- HF8's E2E spec (`e2e/hf8-contact-hint.spec.ts:249-329`) checks 10 combinations: 1180×820 light (default, 200 %)
  and dark; 820×1180 dark (default, 200 %) and light; 320×820 light (default, 200 %) and dark (200 %, default). In each
  it checks that the hint is inside the row and below the slider, that the slider is below the label and value, and
  that contrast is at least 4.5:1, plus axe at 1180×820 in light and dark. It passed in all 3 projects I ran.
- My own measurement at 320×820 and 200 % text (WebKit, DPR 2; light and dark the same), as (left, top)–(right,
  bottom) in pt: label (33,116)–(196,154), value (216,119)–(287,150), slider (33,158)–(287,202), hint
  (33,210)–(287,701), row (17,104)–(303,714). The next row starts at 714 and the header ends at 71. Nothing overlaps
  or is clipped, and the hint wraps in 14 lines inside the row.
- Contrast, measured against the card behind the hint (13 px footnote text, `.sub`,
  `src/app/keyboard/SettingsRows.module.css:77`):

  | Theme | Text | Background | Ratio |
  | ----- | ---- | ---------- | ----- |
  | Light | rgb(78, 84, 92) | rgb(252, 252, 252) | 7.45:1 |
  | Dark | rgb(184, 187, 196) | rgb(32, 32, 37) | 8.45:1 |

- The builder's shots: `.shots/HF8/webkit-landscape-light-landscape.png` and `webkit-landscape-dark-portrait.png`
  are clean (the hint wraps in 3 and 4 lines, in the secondary colour, inside the card; the band below the card is
  the scrim around the 720 pt Settings sheet, `src/app/settings/Settings.module.css:5`).
  `webkit-landscape-split-320-200pct.png` is finding 2.
- My shots (WebKit, DPR 2, each under 200 KB) are in `.shots/HF8/`, which `.gitignore:20` ignores, so they stay on
  disk and are not committed:

  | File | Bytes | Shows |
  | ---- | ----- | ----- |
  | `review-hf8-320-200pct-light-row.png` | 177,708 | Contact size row at 320×820, 200 %, light |
  | `review-hf8-320-200pct-dark-row.png` | 179,460 | the same, dark |
  | `review-header-320-200pct-hf8-6e18d7e4.png` | 16,434 | finding 3 on HF8 |
  | `review-header-320-200pct-base-4323cc33.png` | 16,434 | finding 3 on release 2 |
  | `review-header-320-200pct-train13-77ad71a4.png` | 13,194 | train 13, fixed |
  | `review-header-320-200pct-q2c-948e3e60.png` | 13,194 | Q2c, fixed |

### 4. Do the tests catch drift?

My mutants ran in a `/tmp` copy of `6e18d7e4` against `SettingsRows.test.tsx` and `primitives.test.tsx` (baseline:
29 passed). Each mutant was applied alone and then reverted.

| # | Mutant | Caught by |
| - | ------ | --------- |
| R1 | `SliderRow` stops passing `describedBy` | hint test (`SettingsRows.test.tsx:239`) |
| R2 | the hint `<span>` loses its `id` | hint test |
| R3 | "scroll and zoom" becomes "scroll or zoom" in `en.ts` | hint test |
| R4 | Pen lockout gets the hint too | hint test (other sliders must have no `aria-describedby`) |
| R5 | `contactSizePt` max 112 becomes 120 (`config.ts:28`) | copy-drift test (`SettingsRows.test.tsx:265`) |
| R6 | `penWindowMs` 1500 becomes 2000 (`config.ts:39`) | copy-drift test |
| R7 | `Slider` always renders `aria-describedby=""` | 2 tests: the primitives Slider test and the hint test |
| R8 | the final full stop is dropped | hint test |

8 of 8 were caught. HF8's E2E spec, copied into a `/tmp` copy of base `4323cc33`, fails on chromium-landscape at
`e2e/hf8-contact-hint.spec.ts:263` (`aria-describedby` is `null`), so it fails without the change. The copy-drift
test pins `INPUT_CONFIG` rather than the shield's own constant, which is not exported; the shield derives its
relaxed limit from `INPUT_CONFIG.contactSizePt.max` (`shield.ts:166`), so R5 covers it.

### 5. Scope, bundle and merge-tree

- `git diff --name-status 4323cc33...6e18d7e4` lists 8 files, all allowed: `docs/notes/HF8.md` (A),
  `e2e/hf8-contact-hint.spec.ts` (A), `src/app/keyboard/SettingsRows.test.tsx`, `src/app/keyboard/SettingsRows.tsx`,
  `src/app/keyboard/settingsRows.ts`, `src/ui/primitives/Slider.tsx`, `src/ui/primitives/primitives.test.tsx` (the
  Slider's tests) and `src/ui/strings/en.ts` (M). No engine file, no CSS, no `package.json` or lockfile change, and so
  no new dependency.
- `npm run build && npm run check:bundle` in `/tmp` copies of base and head: both PASS. Initial JS 193.7 KB → 193.8 KB
  gzip (limit 200 KB); the editor chunk is 229.3 KB in both; the precache is 9.96 MB (390 files) in both. Chunks
  (gzip measured with `gzip -9`):

  | Chunk | Base raw / gzip | HF8 raw / gzip | Change |
  | ----- | --------------- | -------------- | ------ |
  | `SettingsRows-*.js` | 9,169 / 2,717 | 9,333 / 2,758 | +164 / +41 |
  | `settingsRows-*.js` | 1,105 / 494 | 1,141 / 502 | +36 / +8 |
  | `SettingsRows-*.css` | 3,188 / 1,010 | the same file | 0 |
  | `settings-*.js` (2 chunks) | 15,278 and 9,352 raw | the same raw sizes | 0 raw (new hash) |
  | `Gestures-*.js` | 8,994 / 3,756 | 8,994 / 3,757 | 0 raw (new hash) |
  | `index-*.js` (holds `en.ts`) | 580,729 / 178,087 | 581,073 / 178,211 | +344 / +124 |

  This matches the builder's numbers in `docs/notes/HF8.md`.
- `git merge-tree --write-tree 040deca8 6e18d7e4` is clean (rc 0). Tree id:
  `9158143f0260b9f98eead6e547f537bf3ef20982`.

### 6. Owner retest steps

Right except step 2, and longer than they need to be: see finding 1.

### 7. Pre-existing Settings header

See finding 3.

## Commands run

All in the HF8 worktree unless noted, each under `nice -n 10`, one spec file per Playwright run, port 5957.

| Command | Result |
| ------- | ------ |
| `npm run build:e2e` | PASS (5 s) |
| `npx vitest run src/app/keyboard src/ui --maxWorkers=2` | 24 files, 340 tests passed (14 s) |
| `npm run typecheck` | rc 0 (51 s) |
| `npm run lint` | rc 0 (3 min 53 s) |
| `npm run format:check` | rc 0 (42 s) |
| `E2E_PORT=5957 npx playwright test e2e/hf8-contact-hint.spec.ts --workers=2 --project=<p>` | 1 passed each: chromium-landscape 5.8 s, webkit-landscape 8.0 s, webkit-portrait 8.3 s |
| The same for `e2e/b13/settings.spec.ts` | 9 passed each: 24.4 s, 44.0 s, 57.7 s |
| HF8's spec in a `/tmp` copy of `4323cc33`, chromium-landscape | 1 failed at `:263`, as expected |
| `npm run build && npm run check:bundle` in `/tmp` copies of `4323cc33` and `6e18d7e4` | PASS both |
| 8 unit mutants in a `/tmp` copy of `6e18d7e4` | 8 of 8 caught |
| My probe `e2e/hf8-review.spec.ts` (temporary, only in `/tmp` copies of `6e18d7e4`, `4323cc33`, `77ad71a4`, `948e3e60`) | accessibility, ids, contrast, row and header geometry, shots; passed on chromium-landscape and webkit-landscape |
| `git diff 893cdd8d^ 893cdd8d -- <2 Settings files>` then `git apply --check` on the release-line files | applies (CSS offset −2) |
| `git merge-tree --write-tree 040deca8 6e18d7e4` | clean, tree `9158143f0260b9f98eead6e547f537bf3ef20982` |

All `/tmp` copies, the probe and the mutants are deleted after this review.

## Pre-existing observations (not HF8, not counted)

- At 320 pt and 200 % text, Settings › Gestures scrolls sideways by 100 px on base, HF8, train 13 and Q2c alike. I did
  not find the source; the builder's note points at the top-bar title and the segmented rows (unverified). That is why
  HF8's spec skips its page-overflow check there (`e2e/hf8-contact-hint.spec.ts:318-320`, `:325`), which is fair,
  since it still checks the card and the row.
- At 320 pt and 200 % text, the selected "Single" segment runs into "Double" in the 2-finger and 3-finger tap rows.
  This is probably the equal-width segment issue in `docs/KNOWN_ISSUES.md:298-300` (U1, Q2), which train 13 changes
  (unverified).
- At 320 pt and 200 % text, the Grazing buffer value "50 ms" wraps onto two lines (seen in the builder's shot).
- Chromium's CDP accessibility tree gave each slider its bare number as value text (88 for Contact size), not the
  DOM's `aria-valuetext` ("88 pt"). HF8 does not touch `aria-valuetext`. This may only be how CDP reports range
  inputs; what VoiceOver says is unverified.

## Unverified

- VoiceOver on a real iPad: whether and when it reads the description.
- Layout on a real iPad in Safari and in the Home Screen app; my checks used Playwright WebKit at DPR 2.
