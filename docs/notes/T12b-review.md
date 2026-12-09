VERDICT: PASS

# T12b Independent Review — Library sheet and field polish

- **Reviewed branch:** `Kav-1n/t12b-ui` at `cf6718b` (base `b1c688b`, 9 commits; code ends at `bca34b9`, note at `cf6718b`).
- **Builder:** Antigravity (Claude Opus 5.5). **Reviewer:** Antigravity (Gemini 4 Neon), 2026-12-09 (UTC).
- **Contract:** `/tmp/coordmsg/train12/brief-build-T12b.md` (with 14:03 `ia.md` §8 ruling), `/tmp/coordmsg/train12/reply-T12b-hint2.md`, `/tmp/coordmsg/train12/handoff-T12b-hint-pick.md`, and `docs/task-specs/_review-template.md`.

## Summary & Checks

- **Foreground light checks (all PASS):**
  - `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b b1c688b -V`: **PASS** (12 changed files, 8 code; Prettier, ESLint `--cache`, and incremental `tsc` across all 4 tsconfigs).
  - `npx vitest run src/app/library/templateMatch.test.ts src/app/library/NewNotebookSheet.test.tsx src/app/library/Library.test.tsx src/ui/strings --maxWorkers=2`: **6 test files, 81/81 tests passed** (3.06 s).
  - `npx prettier --check` on the 9 changed code/test/CSS files: **PASS**.
  - `npm run build:e2e`: **PASS** (1.55 s, precache 410 entries).
- **Queued Playwright run (ticket 113, slot 1, port 5950):**
  - Command: `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5950 -r "$PWD" -c 'timeout 1800 npx playwright test e2e/t12b-fields.spec.ts --project=chromium-desktop --project=webkit-landscape --project=webkit-slim --repeat-each=2 --workers=2 --reporter=line --output=/tmp/t12b-rev'`
  - Result: **12 passed, 6 skipped (23.5 s), exit 0.**
  - Note on skips/projects: `chromium-desktop` matches 0 tests because `playwright.config.ts:189` filters `chromium-desktop` with `grep: /@desktop/` and `t12b-fields.spec.ts` has no `@desktop` tests. The 6 skips are expected: `forced colours` (2× on `webkit-landscape`, Chromium-only) and `T12b shots` (2× on `webkit-landscape`, 2× on `webkit-slim`, gated on `T12B_SHOTS`).

## Issues by severity

- **Blocker:** 0
- **Major:** 0
- **Minor:** 0
- **Nit:** 2

1. **[nit]** `src/app/library/NewNotebookSheet.test.tsx:201-220` — Custom-default round-trip (`Grid` then back to `Custom`) is not asserted in the sheet test.
   - **What:** The variant test (`:192-198`) pins both untouched and `Grid`-then-`Lined`, whereas the custom-default test (`:201-220`) pins untouched and late registration (`:260-270`) but not `Grid`-then-`Custom`.
   - **Evidence:** Verified independently with a throwaway Vitest probe in `/tmp/t12b-review-copy`: with bare `{ kind: 'custom', customId: 'graph-paper' }` and `CUSTOM_RECORD` registered, picking `Grid` then `Custom` stores `{ kind: 'custom', customId: 'graph-paper' }` verbatim (2/2 probes passed).
   - **Suggested fix:** Optional follow-up: add a `pick('Grid'); pick('Custom');` assertion to `:201-220`.

2. **[nit]** `e2e/t12b-fields.spec.ts:702-725` — Long-query caret scroll checks `End`, not `Home`-then-`End`.
   - **What:** The E2E test fills `LONG_QUERY` and presses `End`, checking `selectionStart === LONG_QUERY.length` and `scrollLeft > 0`, without pressing `Home` and back to `End`.
   - **Evidence:** Independently probed in `/tmp/t12b-review-copy` on both `chromium-landscape` (`atEnd: sel=[183,183], scrollLeft=1200`; `atHome: sel=[0,0], scrollLeft=0`; `backAtEnd: sel=[183,183], scrollLeft=1244`) and `webkit-landscape` (`atEnd: sel=[183,183], scrollLeft=1231`; `atHome: sel=[0,0], scrollLeft=0`; `backAtEnd: sel=[183,183], scrollLeft=1231`). Both engines track the caret and scroll cleanly at both ends.
   - **Suggested fix:** Optional follow-up: add `Home` and second `End` checks in `:702-725`.

## 1. Data rule & selection walk (`NewNotebookSheet.tsx`, `templateMatch.ts`)

`defaultTemplateId = matchTemplateChip(templates, defaults.template)` (`NewNotebookSheet.tsx:51`) and `templateId = resolveTemplateChip(templates, pickedTemplateId, defaultTemplateId)` (`:52`) are derived on every render (no render loop, no stale closure, no state set during render). `templateForCreate` (`templateMatch.ts:75-81`) returns `defaultTemplate` whenever `selected === undefined || selected.id === defaultId`, and `selected.value` otherwise. `templateMatch.ts` is pure, strictly typed (zero `any`), imports nothing, and preserves ADR-0002 (verified via grep: zero editor-side `features/templates` imports in library runtime code).

| Default (`defaults.template`) | Chip at open (base list) | Chip after late catalogue registration | Create untouched stores | Create after Grid-then-back stores |
|---|---|---|---|---|
| Short `{ kind: 'lined' }` | `lined` (Lined) | `lined` (Lined) | `{ kind: 'lined' }` | `{ kind: 'lined' }` |
| Full catalogue value (`FULL_GRID`) | `grid` (Grid) | `grid` (Grid) | `FULL_GRID` | `FULL_GRID` (after Lined-then-Grid) |
| String shorthand (`'grid'`) | `grid` (Grid) | `grid` (Grid) | `'grid'` | `'grid'` (after Lined-then-Grid) |
| Procedural variant (`WIDE_LINED`) | `lined` (Lined) | `lined` (Lined) | `WIDE_LINED` (pinned at `:188`) | `WIDE_LINED` (pinned at `:198`) |
| Custom default (`{ kind: 'custom', customId }` / `CUSTOM_SPEC`) | none (`null`), preview fallback | `custom:<customId>` (Custom) | `defaults.template` verbatim (pinned at `:210`, `:219`) | `defaults.template` verbatim (verified by review throwaway Vitest probe) |
| Unknown kind (`{ kind: 'hexagon' }`) | none (`null`), preview `'lined'` | none (`null`), preview `'lined'` | `{ kind: 'hexagon' }` | N/A (no default chip; picking Grid stores Grid's value) |
| Deleted custom template (`CUSTOM_SPEC`, not in device records) | none (`null`), preview `'lined'` | none (`null`), preview `'lined'` | `CUSTOM_SPEC` | N/A (no default chip; picking Grid stores Grid's value) |

- **User pick preservation:** If the user picks Grid before the catalogue registers, `pickedTemplateId` is `'grid'`; when `bootTemplates` registers or updates custom templates, `resolveTemplateChip` sees `'grid'` still in `chips` and keeps Grid selected (`NewNotebookSheet.test.tsx:289-309`).

## 3. Focus visibility & contrast (`Forms.module.css`)

All `TextField` and `SearchField` hosts share `.fieldBox` and `.fieldInput` (`SearchField.tsx:36-49`, `TextField.tsx:33-47`). The E2E ring test visits sidebar/main search, drawer search, New notebook Title, New folder Name, and Gestures & shortcuts search across light/dark and all 3 contrast modes. Rename sheets and Settings `TextField`s use the same `TextField` primitive and CSS classes.

**Token-computed WCAG 1.4.11 contrast ratios** (verified directly from `src/design/tokens.css`, all ≥ 3.0:1; matches builder's table within 0.01–0.03 canvas rounding):

| Mode | Input `box-shadow` / `outline` | `.fieldBox` cue | Computed contrast from tokens |
|---|---|---|---|
| Light, standard | `none` / `0` | Border `#7151B8` + 3 px halo `rgba(113,81,184,0.2)` | **5.14:1** vs `#EDF0F2` (subtle), **5.73:1** vs `#FCFCFC` (surface), **4.32:1** vs halo on `#FCFCFC`, **4.25:1** vs halo on `#F9FAFB` |
| Dark, standard | `none` / `0` | Border `#BCA5F2` + 3 px halo `rgba(188,165,242,0.25)` | **6.64:1** vs `#2A2A32` (subtle), **7.57:1** vs `#202025` (surface), **4.53:1** vs halo on `#202025`, **5.47:1** vs halo on `#101011` |
| Light, `prefers-contrast: more` & `data-contrast='more'` | `none` / `0` | 2 px border `#111114` + 3 px solid outline `#5E40A3` (2 px offset), `box-shadow: none` | Outline **7.67:1** vs `#FFFFFF`, **7.48:1** vs `#FCFCFC`, **7.34:1** vs `#F9FAFB`; border **18.85:1** vs `#FFFFFF` |
| Dark, `prefers-contrast: more` & `data-contrast='more'` | `none` / `0` | 2 px border `#F4F4F6` + 3 px solid outline `#D4C4FA` (2 px offset), `box-shadow: none` | Outline **11.84:1** vs `#101011`, **10.10:1** vs `#202025`; border **17.31:1** vs `#101011` |
| `forced-colors: active` (Chromium emulation) | `none` / `0` | 2 px solid `Highlight` outline (2 px offset) | System `Highlight` colour (verified solid ≥ 2 px in E2E and after shot) |

- **Mouse focus vs keyboard focus:** Probed with `search.click()` in both Chromium and WebKit: clicking the field triggers `.fieldBox:focus-within` and matches `:focus-visible` (`true` for text inputs in both engines), showing the single rounded box ring (`box-shadow: rgba(113, 81, 184, 0.2) 0px 0px 0px 3px`, input `box-shadow: none`). This matches pre-T12b pointer-focus behaviour (without the inner square halo).

## 4. Search hint & ellipsis

- **Copy & docs:** `src/ui/strings/en.ts:22` is `'Notes, ink, PDFs…'` verbatim; `docs/design/ia.md:288` and `docs/design/components.md:170` match, with zero other edits in `components.md`. `src/app/gallery/GalleryScreen.tsx` and `src/ui/strings/strings.test.ts:304` are untouched. `grep` across `e2e/` confirms no spec finds any field by its placeholder text.
- **Focused-placeholder clip probe:** Independently reproduced in Chromium and WebKit on a bare input with `input { text-overflow: ellipsis !important }` and `input::placeholder, input:focus::placeholder { text-overflow: ellipsis !important }`:
  - Chromium: unfocused `{ input: 'ellipsis', ph: 'ellipsis' }`, focused `{ input: 'ellipsis', ph: 'clip' }`.
  - WebKit: unfocused `{ input: 'ellipsis', ph: 'ellipsis' }`, focused `{ input: 'ellipsis', ph: 'clip' }`.
  - Dropping the `::placeholder` rule in `293b859` is verified sound.
- **Field size & scrolling:** No sizing or layout CSS changed (`boxWidth: 227`, `boxHeight: 46` Chromium / `47` WebKit at 1180×820). Long-query scrolling with `End`, `Home`, and `End` verified in both engines (see nit 2).
- **Copy rule clarity:** `docs/notes/T12b.md:346-360` states the rule clearly (a hint must fit its narrowest field, focused and unfocused; 158.4 px / ~20 chars for the 1024/1180 pt sidebar search) and correctly keeps it out of `KNOWN_ISSUES`.

## 5. Singular counts

- `src/ui/strings/en.ts:710-711`: `'library.notebookCountOne': '1 notebook'` with `// src: docs/design/ia.md §8` beside `library.notebookCount`.
- `src/ui/strings/en.ts:83-84`: `'library.emptyTrashConfirmBodyOne': "This removes 1 item from this iPad and moves its Google Drive files to Google Drive's trash for 30 more days."` beside `library.emptyTrashConfirmBody` in the verbatim §8 block (where neighbouring keys omit `// src:`).
- `docs/design/ia.md:344` and `:364`: exact text, right positions, no other §8 changes (apart from `:288` per ruling).
- `src/app/library/index.tsx:1040-1044` and `:1613-1617`: both use `tPlural` and pass `{ count: formatNumber(...) }`. Verified with throwaway Vitest probe: `1000` formats as `'1,000 notebooks'` and `'This removes 1,000 items from this iPad…'`.
- **Other count strings audit:** Grepped all `{count}` / `{total}` / plural-noun entries across `en.ts`, `editor.ts`, and `src/app/settings/strings.ts`. The builder's list of 5 other count strings with the same `{total}` fault (`settings.backupImportPartial`, `settings.hwrRecognizing`, `state.importProgress`, `export.backupProgress`, `export.backupPartial`) is accurate and complete.

## 6. Mutation gate (`/tmp/t12b-review-copy`)

Every single requested mutation turned the test suite red (9/9 killed, 0 survived):

| # | Mutation | File:line | Test that failed |
|---|---|---|---|
| M1 | Old `JSON.stringify` match | `src/app/library/NewNotebookSheet.tsx:51` | `NewNotebookSheet.test.tsx`: 8/11 failed (short default, no default, shorthand, variant, custom, pick, base list, never undo) |
| M2 | Catalogue value stored for default chip (`return selected?.value ?? defaultTemplate`) | `src/app/library/templateMatch.ts:80` | `templateMatch.test.ts` (1 failed) + `NewNotebookSheet.test.tsx` (7/11 failed) |
| M3 | Selection computed once (`useState(() => matchTemplateChip(...))`) | `src/app/library/NewNotebookSheet.tsx:51` | `NewNotebookSheet.test.tsx`: 2/11 failed (both late-registration tests) |
| M4 | Follow overrides user pick (`return defaultId ?? picked`) | `src/app/library/templateMatch.ts:67` | `templateMatch.test.ts` (2 failed) + `NewNotebookSheet.test.tsx` (3/11 failed) |
| M5 | Remove `box-shadow: none` on `.fieldInput:focus-visible` | `src/ui/primitives/Forms.module.css:273` | `e2e/t12b-fields.spec.ts:534` (`one ring`) failed on all fields in standard light/dark (`Expected: "none"`, `Received: "rgba(...) 0px 0px 0px 5px"`) |
| M6 | Remove `:root[data-contrast='more'] .fieldBox:focus-within` cue | `src/ui/primitives/Forms.module.css:404-408` | `e2e/t12b-fields.spec.ts:534` (`one ring`) failed in `data-contrast` light/dark (`box has a solid outline`: `Received: "none"`) |
| M7 | Remove `@media (forced-colors: active)` cue | `src/ui/primitives/Forms.module.css:416-421` | `e2e/t12b-fields.spec.ts:648` (`forced colours`) failed (`Expected: "solid"`, `Received: "none"`) |
| M8 | Old `t('library.notebookCount', ...)` call | `src/app/library/index.tsx:1613` | `Library.test.tsx` (`a folder card reads "1 notebook" for one notebook and "2 notebooks" for two`) failed |
| M9 | Old search hint (`'Search notebooks, handwriting, PDFs…'`) | `src/ui/strings/en.ts:22` | `e2e/t12b-fields.spec.ts:728` (`fits every search field`) failed (`281.0px` > `159.0px` at 1180×820, 1024×768, etc., and `overflowsAsValue: true`) |

## 7. Shots check (`.shots/T12b/before/` vs `.shots/T12b/after/`)

Visually inspected before/after pairs across Chromium and WebKit, light and dark:
- `sheet-title-focused-light` & `sheet-title-focused-dark` (1180×820): before had no Template chip checked and a double ring (square inner halo) on Title; after has `Lined` checked, one rounded ring on Title, and `"Notes, ink, PDFs…"` whole in the sidebar.
- `library-light` (1180×820): before read `"Fall 2026 / 1 notebooks"` and `"Search notebooks, har"`; after reads `"Fall 2026 / 1 notebook"`, `"Work & Projects / 0 notebooks"`, and `"Notes, ink, PDFs…"`.
- `search-focused-light-hc` & `search-focused-dark-hc`: before had a square inner outline on the input inside an unfocused box; after has a crisp rounded high-contrast outline around the 2 px bordered box.
- `search-focused-forced-colors` (Chromium): before had no focus cue; after has a crisp `Highlight` outline around the box.
- `search-focused-dark`, `drawer-search-focused-light` (820×1180), `search-focused-light` (507×1180 & 320×800), `search-long-query-unfocused-light`: all clean, single ring, whole hint, ellipsis on long unfocused query.
- **New problems found in shots:** none.

## 8. Scope

Only the 12 allowed files changed (`NewNotebookSheet.tsx`, `templateMatch.ts`, `templateMatch.test.ts`, `NewNotebookSheet.test.tsx`, `Library.test.tsx`, `index.tsx`, `Forms.module.css`, `en.ts`, `e2e/t12b-fields.spec.ts`, `docs/design/ia.md` §8 rows `:288`, `:344`, `:364`, `docs/design/components.md:170`, `docs/notes/T12b.md`). No other copy, icon, token, `global.css`, or coordinator-owned file was touched.

## 9. Train 12 seam

`git merge-tree --write-tree <branch> refs/heads/Kav-1n/t12b-ui` exited **0 (zero conflicts)** against all four branches:
- `Kav-1n/train-12` (`2eb0283`): clean (`4dd3a884...`)
- `Kav-1n/d4d-handoff` (`c8bed0f`): clean (`891586f5...`)
- `Kav-1n/v1-visual` (`ee001dd`): clean (`c2c6daac...`)
- `Kav-1n/ipad-hotfix-2` (`8f1a050`): clean (`3e114a45...`)

## Recommended `KNOWN_ISSUES` text

I endorse all four entries proposed in `docs/notes/T12b.md:693-719` verbatim (and agree that the focused-placeholder clip stays a copy rule, not a `KNOWN_ISSUES` entry):

```
- (T12b) Five progress and result strings are plural on `{total}` and rendered with `t()`, so a total of 1 reads
  wrong: `settings.backupImportPartial` (`src/ui/strings/en.ts:972-973`, rendered at
  `src/app/sync/versions/backupJobs.ts:353` and `:368`: "Imported 0 of 1 notebooks…"), `settings.hwrRecognizing`
  (`en.ts:331`, `src/features/recognition/ui/RecognitionCard.tsx:144`), `state.importProgress`
  (`src/ui/strings/editor.ts:220`, `src/features/pdf/ui/PdfHostUi.tsx:101`: "Importing PDF · 1 of 1 pages"),
  `export.backupProgress` (`editor.ts:274`, `src/features/export/ui/ExportHostUi.tsx:83`) and `export.backupPartial`
  (`editor.ts:278`, `ExportHostUi.tsx:100`: "0 of 1 PDF backups exported"). Fix: `tPlural` on `{total}` with a `…One`
  key for each, as T12b did for `library.notebookCountOne` (T12b note, section 4).
- (T12b) A keyboard-focused notebook card shows two focus rings: `.openTarget:focus-visible` drops its outline and
  draws the ring on `::after` (`src/app/library/Library.module.css:307-314`, used at
  `src/app/library/NotebookCard.tsx:116` and `:127`), but the global 5 px `--focus-halo` box-shadow of
  `src/design/global.css:63-68` still paints on the element. Seen in Chromium and WebKit with a T12b probe. Fix:
  `box-shadow: none` in that rule (T12b note).
- (T12b) Possible double focus rings, from reading the CSS only (unverified): each rule below replaces part of the
  global `:focus-visible` style of `src/design/global.css:63-68` but not all of it, so if the element matches the
  global selector, the outline or the 5 px halo still paints beside the rule's own ring.
  `src/features/text/text.module.css:173-181` (`.handle`: `outline: 0` and a ring on `::before`; the halo stays);
  `src/app/editor/inkExtras/ZoomBoxPane.module.css:18-22` (`.pane`: its own inset box-shadow; the 2.5 px outline
  stays); `src/app/editor/elements/ElementsPopover.module.css:97-100` (`.cardButton`),
  `src/features/audio/ui/Audio.module.css:836-839` (`.selectorMenuItem`) and
  `src/features/images/ui/Images.module.css:128-132` (`.handle`): each an outline at −2 px offset; the halo stays
  (T12b note).
- (T12b) Search fields show two clear buttons: WebKit always draws the native `::-webkit-search-cancel-button` next
  to SearchField's own ×, and Chromium does so while the field is focused, where it also covers the end of a long
  query. Only `src/app/settings/Settings.module.css:453` hides it (the licences search). Hiding it in `SearchField`
  would also give the hint 10 to 16 px more room (T12b note).
```

## Unverified

- Real iPad hardware behaviour (VoiceOver, Scribble, Safari iPadOS focus rings and placeholder rendering) is **unverified**.
