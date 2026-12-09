VERDICT: PASS

# V1-review — Independent review of V1 Phase A

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5). The builder was gemini-4-neon. Date: 2026-12-09 (UTC).
- **Change:** branch `Kav-1n/v1-visual`, head `695aa24`, base `e2bfce9`. That is 16 files in 6 commits:
  - `1c0f6a2` fold
  - `abf60e2` strings test
  - `5dfc7c2` D2 docs
  - `09666d7` geometry helpers
  - `fb210ac` ESLint fix
  - `695aa24` note
- **Contract:**
  - the coordinator's review message;
  - `docs/task-specs/_review-template.md`;
  - `docs/task-specs/V1.md`, as amended by the Phase A brief (`/tmp/coordmsg/train12/brief-build-V1A.md`);
  - the builder's note, `docs/notes/V1.md`.
- **`npm run ci`:** not run. The coordinator said not to queue a run for this review, because train 12's full CI is the gate. The light checks below ran in the foreground, one at a time, under `nice -n 10` and `timeout`.

## Summary

**PASS:** 0 blockers, 0 majors, 4 minors and 9 nits.

- **The fold is faithful.**
  - `en.ts` and `editor.ts` change only their `// src:` comment lines.
  - I loaded both catalogues at `e2bfce9` and at `HEAD`. Keys, key order and values are identical.
  - §8 grows from 424 to 1,104 rows. Every row matches its catalogue value verbatim, and none of the 424 base rows changed.
- **The strings test is a sound gate.**
  - It checks both directions, compares values, and fails closed on most malformed input.
  - Two false negatives should be fixed before any region other than Q2 is exempted (issues 1 and 2).
- **D2 items 1 to 9 and 13 match the code, with one doc error.** `02-editor.md` §3.5 lists a `⌘F` Find row that the editor never renders (issue 3).
- **The D3 helpers report honest values** at 1180×820 and 320×800.
  - The truncation finder meets the spec's formula. It misses clipping inside a child element and controls with other roles (issue 4).
  - A deeper scan found no such clipping in the current UI.
- **The train 12 seam is clean.**
  - V1A merges cleanly into `Kav-1n/train-11` (`0818570`, which now contains S1 `7f12180`).
  - Vitest on `src/ui/strings` passes on the merged tree.
  - No key added after `e2bfce9` lacks a §8 row, so nothing needs folding at the train 12 merge.

## Checks run

| Check | Where | Result |
|---|---|---|
| `scripts/check-changed.sh -b e2bfce9 -V` | worktree | PASS: 16 files, 4 of them code; Prettier, ESLint `--cache`, `tsc` ×4 (23 s) |
| Vitest `--maxWorkers=2` on the note's six suites (`strings`, `noLiterals`, `registerEditor`, `catalogue-guards`, `catalogues.guard`, `toolbar`) | `/tmp` copy of `HEAD` | 6/6 files, 51/51 tests (3.75 s) |
| `npx prettier --check` on the 16 changed files | worktree | pass. In effect this checks only the 4 code files, because `.prettierignore` excludes `docs/` and `**/*.md`; the same applies to the note's Prettier check on docs |
| Deep compare of both catalogues, `e2bfce9` against `HEAD` | `/tmp` script | `en.ts` 664 keys, `editor.ts` 440 keys; keys, order and values identical (JSON-identical) |
| Hunk audit of `en.ts` and `editor.ts` | `git diff` + script | 682 one-line, in-place hunks (342 in `en.ts`, 340 in `editor.ts`). Every removed line is a `// src:` line; every added line is `  // src: docs/design/ia.md §8` |
| §8 audit against both catalogues | `/tmp` script | 1,104 rows (+680/−0), 0 duplicates, 0 value mismatches, 0 catalogue keys without a row, 0 base rows changed |
| §8 rows sampled by hand | worktree | 72 rows, all verbatim (list below) |
| 28 mutations of the strings test | `/tmp` copy | table below |
| `npm run build:e2e` | `/tmp` copy | exit 0 |
| Playwright probes, one spec per command, `chromium-landscape`, port 5899, `--workers=2` | `/tmp` copy | values below; port 5899 checked free before and after each run |
| `git merge-tree --write-tree` with `train-11`, S1, Q2 and D4b; Vitest `src/ui/strings` on the merged trees | `/tmp` copies | clean; 3/3 files and 14/14 tests on both trees |

## Issues

### 1. minor: region tracking leaks across the two catalogues, and an unclosed region is never reported

- **File:line:**
  - `src/ui/strings/strings.test.ts:58–84`: the region scan;
  - `:73–75`: any `// endregion` resets the current region;
  - `:170`: the scan runs over `${enSource}\n${editorSource}`.
- **What is wrong:**
  - The scan reads `en.ts` and then `editor.ts` as one text.
  - Q2's block sits at the very end of `en.ts`, just before `} as const;`. If that `// region Q2` is left open, it stays open into `editor.ts`.
  - The first region marker in `editor.ts` is at line 212. So every `editor.ts` key on lines 1–211 counts as a Q2 key.
  - A new key there passes with any `// src:` line and no §8 row.
  - The test never reports a region left open, nor an `// endregion X` that closes a different region `Y`.
- **Evidence:**
  - M10: `// region Q2` left unclosed in `en.ts` stays green.
  - M11: the same, plus a new top-level key at `editor.ts:12` with a `// src:` line and no §8 row, also stays green.
- **Suggested fix:**
  - Scan each file on its own, with a stack. Report a region still open at end of file, and an `// endregion <name>` that does not match the open region.
  - Add both cases to the negative test at `:175–209`. It is about ten lines.
  - Phase B's first strings change, when it folds Q2 and empties `UNFOLDED_REGIONS`, is the natural place. Do it sooner if another region joins the exemption.
  - Once `UNFOLDED_REGIONS` is empty, region tracking no longer changes the result.

### 2. minor: duplicate §8 rows collapse silently

- **File:line:** `src/ui/strings/strings.test.ts:18–29`. The overwrite is `table.set(key, value)` at `:25`.
- **What is wrong:**
  - A second row for the same key overwrites the first.
  - If a stale row sits above the correct one, §8 shows two values for one key and the test stays green. The owner's copy catalogue is then ambiguous.
- **Evidence:**
  - M20: a duplicate `library.optionsFor` row with a wrong value, placed above the right row, stays green.
  - M21: the same wrong row placed below turns red.
  - The table has no duplicates today.
- **Suggested fix:** in `parseIaStringTable`, raise an error when `table.has(key)` is already true, and add a negative case for it.

### 3. minor: `02-editor.md` §3.5 lists a Find row that the editor does not render

- **File:line:** `docs/design/screens/02-editor.md:91`.
- **What is wrong:**
  - The Page group lists "`Find in notebook` (`⌘F`)" and also `find.inNotebook`.
  - The hard-coded `find` row with the `⌘F` hint (`src/ui/toolbar/MoreMenu.tsx:146–158`) renders only when the host passes `onFind`.
  - The only caller that passes it is the dev gallery (`src/app/gallery/GalleryScreen.tsx:739`, a no-op).
  - `src/app/editor/EditorScreen.tsx:277` renders `EditorChrome` without `onFind`. `EditorChrome.tsx:107` and `:566` only forward it.
  - So the editor shows one Find row, `find.inNotebook` (`src/features/search/extension.ts:207–214`), with no shortcut hint. The code comment there says "No chord: B12's `find.open` stays the only ⌘F binding".
  - ⌘F itself still opens Find in the editor, through `find.open`.
- **Same section, nit-level:** line 90 does not say that tools hidden in Settings → Visible Toolbar Tools are added to the Tools group (`src/app/editor/tools/toolbarOrder.ts:59–72`, `group: 'tools'`).
- **Suggested fix:**
  - On line 91, drop the "`Find in notebook` (`⌘F`)" entry, or say that it renders only where the host passes `onFind`, which the editor does not.
  - On line 90, add one clause about hidden tools.
  - Phase B (the UI half of item 9) should decide whether the `onFind` row is dead code in the editor.

### 4. minor: the truncation finder checks only the control element, and only four roles

- **File:line:** `e2e/support/geometry.ts:521–529`.
- **What is wrong:**
  - It applies `scrollWidth > clientWidth + 1` to the control element itself, and only to `button`, `[role='button']`, `[role='tab']` and `[role='radio']`.
  - It misses a label clipped by an inner element, such as `<button><span style="overflow:hidden;white-space:nowrap">…</span></button>`. That is the usual icon-plus-label pill structure.
  - It misses non-`<button>` elements with the roles `menuitem`, `menuitemradio`, `menuitemcheckbox`, `switch` or `option`, and `a[href]`.
  - It skips inline `role=button` elements, because their `clientWidth` is 0 (`:528`).
- **Scope:** the finder meets the spec's literal formula ("on non-ellipsis buttons, pills, tabs and segmented controls", `V1.md:126–127`). So this is about how strong the gate is for Phase B, not a Phase A defect.
- **Evidence:** I injected synthetic controls into the live editor at 1180×820 and at 320×800.

  | Probe | Flagged? | What that means |
  |---|---|---|
  | PROBE-CLIP, PROBE-SPILL, PROBE-RADIO, PROBE-TAB | yes | correct |
  | PROBE-ICON, PROBE-FITS | no | correct |
  | PROBE-ELLIPSIS | no | skipped by design |
  | PROBE-INNER (label clipped by an inner span) | no | false negative |
  | PROBE-MENUITEM, PROBE-SWITCH (`div` with that role) | no | false negatives |

  - A deeper scan of all those roles and their descendants found 0 clipped elements in the current UI. It covered the Library and the editor, including the open More menu and the compact More sheet. So the gaps hide nothing today.
  - ContextMenu items are `<button role="menuitem">` (`src/ui/overlays/ContextMenu.tsx:104`, `:164`), so the `button` selector already covers them.
- **Suggested fix (Phase B, before the D3 item 2 assertions):**
  - Add the menu, `switch` and `option` roles and `a[href]` to the selector.
  - For each control, also test descendants whose computed `overflow-x` is not `visible`, skipping those with `text-overflow: ellipsis`.
  - Keep the synthetic cases above as a self-test of the helper.

### 5. nit: the row-count floor runs before the parity check and hides the useful message

- **File:line:** `strings.test.ts:166`.
- **What is wrong:**
  - M1, M2 and M27 fail with "expected 1103 to be greater than or equal to 1104" instead of naming the missing key.
  - The parity check at `:172` already catches every missing row in both directions, including an empty parse, so the floor adds nothing.
  - Removing a key on purpose also forces an edit to the floor.
- **Fix:** move the floor after `expect(errors).toEqual([])`, or drop it.

### 6. nit: parser edge cases

- **File:line:** `strings.test.ts:13–14`, `:19`.
- **What is wrong:**
  - **Scope:** the parser reads from the `## 8. String Table` heading to the end of the file. A code-span table in any later section would be read as §8. M25 turns red, so it fails closed, but the message is confusing.
  - **Pipes:** `\|` is not unescaped, so a value containing `|` cannot be written in §8 (M22 is red). An unescaped `|` passes the test but breaks the rendered table (M23 is green).
  - **Backticks:** double-backtick spans are not supported, so a value containing a backtick cannot be written in §8 (M24 is red).
  - **Empty cells and wrapped rows:** they do not match `(.+)` or `^…$`, so their key fails parity. That fails closed.
  - Today no value contains a pipe, backtick, backslash or newline, and none is empty.
- **Fix when needed:** stop at the next `## ` heading, unescape `\|`, and accept double-backtick spans.

### 7. nit: the R7 scan does not catch plurals

- **File:line:** `strings.test.ts:116`.
- **What is wrong:** "Placeholders" and "TODOs" pass (M18, M19). That follows R7's "whole-word" literally.
- **Fix:** add an optional `s` after each token, if the coordinator wants plurals caught.

### 8. nit: malformed orphan §8 rows are ignored silently

- **File:line:** `strings.test.ts:19`.
- **What is wrong:**
  - A malformed row for a real key is caught, because parity then misses the key (M27 is red).
  - A malformed row for a key that is in no catalogue just disappears (M28 is green).
- **Fix:** fail on any line in §8 that starts with ``| ` `` and does not match the row pattern.

### 9. nit: `11-settings.md:53` says `Auto`, but the shipped label is "Automatic"

- **Evidence:** `src/ui/strings/en.ts:479`, `editor.puckCornerAuto`.
- **Note:** the spec said `Auto`, but docs should quote the catalogue.

### 10. nit: `06-audio.md:55` cites `ADR-0005 §8` for `opacity: 0.25`

- **What is wrong:** ADR-0005 §8 (lines 334–358) says only "dimmed" and gives no number.
- **Where the number lives:** `REPLAY_FUTURE_OPACITY = 0.25` in `src/features/audio/constants.ts:69`. The citation came from `V1.md:86`.
- **Fix:** cite the constant instead.

### 11. nit: the §8 heading and its blockquote are stale (pre-existing)

- **The heading:** `docs/design/ia.md:252` still reads "Complete Source for `src/ui/strings/en.ts`", but §8 now holds both catalogues.
- **The blockquote:** the B10 R7 note at `:254–257` says "Until then these rows keep today's text". B10 has landed: the rows take `{size}` (`en.ts:129–130`, `:325–327`).
- **Fix:** tidy both in Phase B. `ia.md` is a V1 path.

### 12. nit: `measureCanvasShare` works out the threshold twice

- **File:line:** `geometry.ts:442–445`.
- **What is wrong:**
  - It takes the threshold from `page.viewportSize()` for the audit's error list, and from `audit.vw` for `passed`.
  - With a null viewport, the audit gets `minCanvasPct: 0`. Then `audit.errors` stays empty while `passed` can be false.
  - This is latent, because every Playwright project here sets a viewport.
- **Fix:** run the audit, take the threshold from `audit.vw`, and add the canvas error yourself.

### 13. nit (process): the builder ran full `npm run typecheck` and `npm run lint` directly

- **Evidence:** `docs/notes/V1.md:132–135`.
- **What is wrong:** the server rules want `check-changed.sh` while building, and full gates only through the queue.
- **Why it is not the builder's fault:** the brief told them to, at brief line 161: "Checks at the end … `npm run typecheck`, `npm run lint`". This is a mismatch between the brief and the rules, for the coordinator to note.

### Coordinator action (outside the builder's paths; not counted above)

- **The problem:**
  - `docs/task-specs/_build-common.md:86–88` still tells build tasks to put a missing key "in your block with a provenance comment … V1 folds added keys into `ia.md` §8".
  - Once V1A is in a branch, a task that does this turns `strings.test.ts` red. The only ways through are adding the §8 row in the same commit, or having the region listed in `UNFOLDED_REGIONS`, which today holds only `Q2`.
- **Suggested action:** update that rule, and the briefs of tasks that branch from train 12. For example: "add the §8 row with the key, in the same commit; ask the coordinator if the copy is not final".

## Mutation table (strings test)

- **Setup:** each row is one mutation, run alone in a `/tmp` copy of `HEAD` with `vitest run src/ui/strings/strings.test.ts`. Files were restored between runs. The baseline is 8/8 green.
- **Test lines referred to:**
  - `:166`: the size floor;
  - `:172`: parity (the `expect(errors)` call);
  - `:212`: the catalogue placeholder scan.

| # | Mutation | File:line | Result |
|---|---|---|---|
| M1 | Delete a new §8 row (`library.optionsFor`) | `ia.md:358` | red at `:166` (1103 < 1104) |
| M2 | Delete a base §8 row (`library.newButton`) | `ia.md:290` | red at `:166` |
| M3 | New top-level key, no `// src:`, no row | `en.ts:11` | red at `:172` |
| M4 | New top-level key with `// src:`, no row | `en.ts:12` | red at `:172` |
| M5 | New key with `// src:` inside region B9, no row | `en.ts:803` | red at `:172` |
| M6 | Change one §8 value (`{title}` → `{name}`) | `ia.md:358` | red at `:172`: values are compared |
| M7 | Trailing space inside a §8 value | `ia.md:358` | red at `:172` |
| M8 | Key in a synthetic `// region Q2` with `// src:`, no row | `en.ts:1105–1108` | green (correct) |
| M9 | Key in a synthetic `// region Q2` without `// src:` | `en.ts:1105–1107` | red at `:172` |
| M10 | `// region Q2` left unclosed (key with `// src:`) | `en.ts:1105–1107` | **green: not detected** (issue 1) |
| M11 | M10 plus a new `editor.ts` top-level key with `// src:`, no row | `en.ts:1105–1107`, `editor.ts:12` | **green: false negative** (issue 1) |
| M12 | `// region Q2` in `editor.ts`, key with `// src:` | `editor.ts:824–827` | green (the exemption covers both files, by design) |
| M13 | Marker variant `// region Q2: accessibility` | `en.ts:1105` | red at `:172` (it captures `Q2:`; fails closed) |
| M14 | Value `'TODO: copy'`, row synced | `en.ts:23`, `ia.md:290` | red at `:212` |
| M15 | `editor.toolPen` = `'Lorem ipsum'`, row synced | `editor.ts:10`, `ia.md:496` | red at `:212` |
| M16 | Value `'New TBD'`, row not synced | `en.ts:23` | red at `:172` and `:212` |
| M17 | Value `'To-do'`, row synced | `en.ts:23`, `ia.md:290` | green (correct per R7) |
| M18 | Value `'Placeholders'`, row synced | `en.ts:23`, `ia.md:290` | green (issue 7) |
| M19 | Value `'TODOs'`, row synced | `en.ts:23`, `ia.md:290` | green (issue 7) |
| M20 | Duplicate row with a wrong value, above the right row | `ia.md:358` | **green: false negative** (issue 2) |
| M21 | Duplicate row with a wrong value, below the right row | `ia.md:359` | red at `:172` |
| M22 | Value with a pipe, row escaped `\|` as GFM requires | `en.ts:23`, `ia.md:290` | red at `:172` (issue 6) |
| M23 | Value with a pipe, row unescaped (breaks the rendered table) | `en.ts:23`, `ia.md:290` | green (issue 6) |
| M24 | Value with backticks, row in a double-backtick span | `en.ts:23`, `ia.md:290` | red at `:172` (issue 6) |
| M25 | New §9 after §8 with a code-span table | `ia.md` end of file | red (issue 6) |
| M26 | Code-span row placed before the §8 heading | `ia.md:252` | green (correctly ignored) |
| M27 | Row for an existing key, value not in a code span | `ia.md:358` | red at `:166` (issue 5) |
| M28 | Orphan malformed row for a non-existent key | `ia.md:359` | green (issue 8) |

**What the test checks, from reading it:**

- **Both directions, values included:** §8 → catalogue at `:46–54`, catalogue → §8 at `:87–93`. Comparing values costs nothing extra.
- **Q2 exemption:** it is named (`UNFOLDED_REGIONS = ['Q2']`, `:36`), and an exempt key still needs a `// src:` line directly above it (`:94–106`).
- **Floor:** `iaTable.size >= 1104` (`:166`; it was 421 at base).
- **Placeholder scan:** whole-word, case-insensitive, over values only (`:116–129`). Keys and comments are never read.
- **Synthetic negative test:** it covers the new direction and both sides of the exemption (`:175–209`).
- **`{ ...en, ...editorStrings }` is safe:** `scripts/catalogue-guards.test.ts:272–274` fails on any key that appears in both catalogues.

## D2 documentation items

| Item | Builder status | Checked against (file:line) | Verdict |
|---|---|---|---|
| 1. Hold delay | Done; keeps 600 ms | `11-settings.md:40` (toggle and slider, 400–1200 ms, step 50, default 600) against `SettingsRows.tsx:409–429`, `settingsRows.ts:33` (`DELAY_STEP_MS = 50`), `prefs.ts:69` (600) and `:82` (400–1200), and ADR-0006 §5 line 277 (`hold.delayMs` 600, 400–1200) | Correct. The spec and brief's "500 ms" is wrong; 600 ms follows the accepted ADR. |
| 2. Page Navigator | Done; already 320 pt | `05-pages-templates.md:24` against `Pages.module.css:120–125` (`.drawer` width 320px). Rotate 90°, "Move to another notebook…" and multi-select Rotate are removed (`05:38–43`). `pages.rotate` (`editor.ts:90`) has no UI use. The multi-select footer (`PageNavigator.tsx:1216–1278`) is Duplicate, Export, Delete and Done | Correct |
| 3. Radial palette and puck | Done | The `03-tool-options.md` pinned-button line is removed. `11-settings.md:53–55` against `src/app/editor/tools/settings/index.tsx:258–271` (5-option SegmentedControl, `toolbar.puckCorner`) and `:370–420` (six "Slot {n}" rows plus `settings.radialReset`). Radial entry points: `toolbarItems.ts:52` (`palette.radial`, "Open radial palette"), shortcut `r` (`ToolsOverlay.tsx:722`), puck long-press (`FocusPuck.tsx:69`) | Correct, apart from the `Auto` label (issue 9) |
| 4. Selection and format bars | Done | `components.md:296` "14 pt" against `placeSelectionBar.ts:39` (`BAR_GAP = 14`); `components.md:303` H1/H2/H3/Body against `FormatBar.tsx:191–196` | Correct |
| 5. Install coach-mark | Done | `10-onboarding.md:48` against `en.ts:275` "Add to your Home Screen" | Correct |
| 6. Audio | Done; S13 already aligned | `06-audio.md:15`: More → Recordings (`audio.openPlayer`, Tools group, `toolbarItems.ts:72`) plus the bottom-corner pill, which ships (`AudioEditorOverlay.tsx:67`, `:196–203`). `06-audio.md:55` `0.25` against `constants.ts:69`. `components.md:321` S13 copy against `editor.ts:106–108` (`audio.resumeBanner*`); no `banner.resumeRecording*` keys exist | Correct, apart from the citation (issue 10) |
| 7. Sync and Library wording | Done | `01-library.md:44`, `:72` and `08-sync-storage.md:45`, `:81` against `en.ts:133` (`sync.off`), `:134` (`sync.turnOn`), `:201` (`sync.quarantinedBody`, quoted verbatim), `:220` (`state.readOnlyBanner`), `:789` (`library.readOnlyLibrary`). Code: `LibrarySyncFill.tsx:58`, `library/index.tsx:1271` | Correct |
| 8. Iconography | Done; `pencil-line` and `chevron-up` were already present | `iconography.md:53` `pencil-line` (§2.1), `:80` `crop` (§2.2), `:91` `square` (§2.3), `:125` `chevron-up` (§2.4, with the R3 annotation). Code: `Icon.tsx:86`, `:93`; used at `images/extension.ts:394` and `RecordingPill.tsx:198` | Correct. The note cites line 123 for `chevron-up`; it is now line 125 |
| 9. More menu (doc half) | Doc half done; UI and JSON in Phase B | `02-editor.md:87–93` against `MoreMenu.tsx` (TOOL_SLOTS `:34–49`, PAGE_SLOTS `:51–56`, `inferGroup` `:58–62`, groups `:121–188`) and EXTRA_MORE (`toolbarItems.ts:51–86`). Every row ID and group is right | Correct, except the `⌘F` row (issue 3). `toolbar-rows.json` and `MoreMenu.tsx` are untouched, as the brief requires |
| 13. R2 rejections | Recorded; no change | `docs/notes/V1.md:102` | Correct |

**Checked against the spec and ADRs:**

- No D2 edit contradicts an accepted ADR.
- The note's R5 PRD proposal is accurate and stays a proposal. In `docs/PRD.md`, the 2026-12-06 entry at line 603 follows the 2026-12-07 entries at `:599` and `:601`, under the heading at `:593`. `docs/PRD.md` is untouched.

## D3 helpers: probe values

**Static checks:**

- `V1_SWEEP_WIDTHS` (`geometry.ts:410–412`) holds the spec's 15 widths in the spec's order (`V1.md:124–125`).
- `v1MinCanvasPctFor` (`:430–433`) matches R8: 320 → 85, 743 → 85, 744 → 90, 1366 → 90, and focus mode → 95 at 320 and at 1366.
- `measureCanvasShare` (`:438–456`) reuses `auditPageGeometry` with `minCanvasPct`, as the brief asked. It adds only the mode, the threshold and `passed`.
- The chrome union leaves out `main, [data-paper], .nen-skip-link` (`:296–321`).
- Only the appended `// region V1` block changed (`git diff --numstat` shows `144 0`).

**Live probes:**

- **Setup:** throwaway specs in a `/tmp` copy, run after `npm run build:e2e`. Project `chromium-landscape`, port 5899, one spec file per command.
- **Probe fault (mine, not the helper's):** the first 320×800 editor run timed out in my probe. It clicked "More", but the compact button's name is "More options" (`editor.more`). The rerun used the right name.

| Screen and size | Canvas share (min) | Chrome rects | Toolbars | Truncated controls | Audit errors |
|---|---|---|---|---|---|
| Editor 1180×820, resting | 94.68% (90): pass | 10 | 2, both outside `main` | 0 | 0 |
| Editor 1180×820, focus mode (toolbar button) | 99.80% (95): pass | 2 | — | 0 | 0 |
| Editor 320×800, resting | 93.41% (85): pass | 4 | 1, outside `main` | 0 | 0 |
| Editor 320×800, More sheet open | — | — | — | 0 | — |
| Editor 320×800, focus mode (More sheet → "Focus mode") | 99.24% (95): pass | 2 | — | 0 | 0 |
| Library 1180×820 | 79.39% (90): "fail" | 5 | — | 0 (14 controls scanned; 9 visible controls are outside the selector) | 0 without a threshold |
| Library 320×800 | 100% (85) | 0 | — | 0 (7 scanned; 5 outside the selector) | 0 |

- **The canvas measurement is honest.** The editor toolbars sit outside `main`, so they count as chrome. The rects are [368,20,512,52] and [930,20,230,52] at 1180×820, and [25,48,270,48] at 320×800.
- **Canvas share means nothing in the Library.** At 320×800 the Library's chrome sits inside `main`, so the share reads 100%. Phase B must call `measureCanvasShare` only on writing screens.
- **Deeper scan:** it covered all ten roles and every descendant, at both sizes, in the Library, the editor, the open More menu (1180) and the More sheet (320). 0 clipped elements.
- **Synthetic probes:** results are in issue 4.

## Train 12 seam

**Branch state at review time:**

- `Kav-1n/train-11` and `Kav-1n/train-12` are both at `0818570`. That commit merged S1 `7f12180` (2026-12-09 11:59 UTC).
- `Kav-1n/s1-security` is `7f12180`, now an ancestor of `train-11`. It supersedes the `d0921e8` named in the review brief.

**Merges:**

- **V1A into train 11:** `git merge-tree --write-tree Kav-1n/train-11 Kav-1n/v1-visual` is clean, giving tree `9e37237`. Its diff against `train-11` is exactly V1A's 16 files.
- **Plus S1:** I made a temporary unreferenced commit of that tree. Merging it with `Kav-1n/s1-security` (`7f12180`, and also `d0921e8`) is clean and gives the same tree, because S1 is already inside `train-11`.
- **Q2 foresight:**
  - The same commit merged with `Kav-1n/q2-a11y` is clean, both at `1049c90` (tree `77a1024`) and at its current head `ede438f` (tree `18659f3`).
  - Q2's commits since `1049c90` touch neither `src/ui/strings` nor `ia.md`.
  - `en.ts` merges with Q2's block at `:1106–1109`, between `// endregion Q1` and `} as const;`, as the brief planned.
- **D4b foresight:** merging with `Kav-1n/d4b-library` (`df66051`) is clean (tree `8213593`). D4b touches no V1A path.

**Vitest (`--maxWorkers=2`) on `src/ui/strings`:**

- Tree `9e37237` (train 11 + V1A): 3/3 files, 14/14 tests pass.
- Tree `77a1024` (plus Q2): 3/3 files, 14/14 tests pass. Q2's real region carries `// src: docs/task-specs/Q2.md §3.4` on `editor.pageIndicatorZoomA11y`, so the exemption holds.

**Keys to fold:**

- Since `e2bfce9`, train 11 (S1 included) changed nothing in `src/ui/strings` or `docs/design/ia.md`. **Nothing needs folding at the train 12 merge.**
- The only new key in a live branch is Q2's `editor.pageIndicatorZoomA11y` (`en.ts:1108` on the merged tree). It is exempt, and Phase B folds it.
- `Kav-1n/d4b-library` adds no keys.
- The stale local branches `Kav-1n/fix-review` and `Kav1n/b13-base-d` add keys that are already in `train-11` and in §8.

## Deviations and proposals in the builder's note

- **600 ms rather than 500 ms (item 1):** right. ADR-0006 §5 and `prefs.ts` say 600, and an accepted ADR wins over a spec typo.
- **Keeping the bottom-corner Recordings pill next to the More row (item 6):** right. The pill ships, and the brief's rule for D2 is "match what ships". `editor.more.recordings` does not exist; `audio.openPlayer` is the real row.
- **`audio.resumeBanner*` rather than `banner.resumeRecording*` (item 6):** right. Those are the only S13 keys.
- **Width already 320 pt (item 2), and `pencil-line` and `chevron-up` already present (item 8):** confirmed.
- **R5 PRD Amendment Log proposal:** accurate. It is left to the coordinator, and `docs/PRD.md` is untouched.
- **R3:** no icon or token proposal in Phase A. That is fine.
- **Phase B checklist (note §7):**
  - It is complete for the brief's Phase B list, and the V1-tagged items it gathers from KNOWN_ISSUES, D4a and D4c are cited by line.
  - Add issues 1, 2 and 5–8 (strings test hardening) to its first strings change, issue 4 before the D3 assertions, and issues 3 and 9–11 to the D2 doc pass.
- **Pre-existing hard-coded copy (outside this change):** `src/features/templates/ui/PageNavigator.tsx:812` falls back to a literal `'Clear page'`. The catalogue has `toolOptions.clearPage`. Worth a KNOWN_ISSUES line or a Phase B fix.

## Checked and fine

- **Scope:**
  - All 16 files are inside the brief's Phase A Allowed paths.
  - No coordinator-owned file is touched, nor `docs/PRD.md`, `docs/KNOWN_ISSUES.md`, `toolbar-rows.json`, `tokens.json`, `package.json`, `playwright.config.ts` or any E2E spec.
  - In `en.ts`, the line after `// endregion Q1` and `} as const;` are unchanged.
  - `geometry.ts` gained only the appended region.
- **The fold:**
  - Rows are placed beside keys with the same prefix: §8's 29 key prefixes form 29 contiguous runs, and every new row has a neighbour with the same prefix.
  - New rows come from both catalogues: 342 from `en.ts` and 338 from `editor.ts`. The per-region counts match the note.
- **Hand-checked §8 rows (72):** they cover parametrised and plural strings, quotes, apostrophes, ellipses and the longest values. Examples:
  - `ia.md:1299` → `en.ts:1100`
  - `ia.md:953` → `editor.ts:558`
  - `ia.md:419` → `en.ts:821`
  - `ia.md:885` → `editor.ts:412`
  - `ia.md:1104` → `editor.ts:222`
  - `ia.md:484` → `editor.ts:296`
  - `ia.md:619` → `editor.ts:601`
  - `ia.md:1063–1065` → `en.ts:393–397`
  - `ia.md:357` → `en.ts:695`
- **The Q2 seam lines** in `en.ts` are as the brief requires.
- **The test does not enforce the normalised `// src:` text.** That is by design: the brief asks only for normalisation in place, and `_build-common.md` lets tasks cite their own spec.
- **The placeholder scan has no false positives on real copy:** 0 hits across 1,104 values.
- **The six targeted suites, `check-changed.sh` and Prettier** pass as listed above.

## Unverified

- **WebKit:** none of the probes ran on WebKit (not needed for these checks). Nothing ran on a real iPad.
- **§8 rows:** all 1,104 were checked mechanically against the loaded catalogues. Only 72 were read by hand.
- **Helper values:** measured only at 1180×820 and 320×800, in light theme, on `chromium-landscape`. The other 13 sweep widths and dark theme are Phase B's sweep.
