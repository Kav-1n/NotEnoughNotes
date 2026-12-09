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

## Phase B and baselines review

VERDICT: FIX NEEDED

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5). The builder was gemini-4-neon. Date: 2026-12-09 (UTC).
- **Change:** branch `Kav-1n/v1-visual`, head `3249bde`.
  - V1's work since train 12 is `git diff refs/heads/Kav-1n/train-12...HEAD`: 30 files, 8 brand-sheet PNGs and 53 baseline PNGs. Train 12 is at `a5a7a12`, last merged at `24d3b92`.
  - Phase B part 1 reached train 12 earlier (`e80a85b`). It is still in scope, so I reviewed it at `HEAD`.
- **Contract:**
  - the coordinator's brief, `/tmp/coordmsg/train12/handoff-V1-review.md`;
  - `docs/task-specs/_review-template.md`;
  - `docs/task-specs/V1.md` with rulings R1 to R10 (:229–266);
  - the builder briefs in `/tmp/coordmsg/train12/`: `handoff-V1B-*`, `reply-V1B-*`, `reply-V1-*`, `handoff-V1-baselines-stage1.md` and `handoff-V1-stage2.md`;
  - the builder's note, `docs/notes/V1.md`, from :171 to the end.
- **`npm run ci`:** not run in full, because train 12's CI is the gate.
  - The baseline suite ran once through the queue (ticket 142): 22 passed, 18 skipped, 0 diffs.
  - The lighter checks ran in the foreground under `nice -n 10` and `timeout`.

### Summary

**FIX NEEDED:** 0 blockers, 1 major, 7 minors and 12 nits.

- **The baselines are stable, but they are not yet a trustworthy gate.**
  - On one build and one server they differ by 0 pixels: in ticket 142, in the builder's verify run, and in every unmutated shot of my runs.
  - The two Reduced Transparency PNGs are just the resting editor, so they test nothing (issue 1, major).
  - The R4 tolerance let all three seeded regressions through: a card-border colour change, a one-letter typo and a 4 px shift (issue 2).
  - The audio readouts follow real time and are not masked, although the note says they are (issue 3).
  - Six PNGs have focus rings baked in (issue 4), and three matrix rows are only partly covered (issue 5).
- **Phase B UI is good at 100 % text size.**
  - These behave as the note says at 1180, 820, 507 and 320 pt, in both themes: the pen type control, the colour tabs, the ColorPicker, the Welcome inset, ZoomBoxPane, the TapeOptionsPanel divider and the SmartViews pills.
  - At 200 % root text the segmented labels overlap one another (issue 8).
  - The slim Settings header truncates to "General & ap…" (nit 9). V1 did not cause it.
- **Icons, strings and docs match the code**, with one exception: custom Radial slots still show the old Fineliner glyph (issue 6).
- **All 12 Phase A issues are fixed.** The four mutations I reran all go red.
- **Fences, seams and CI wiring are clean.** By my reading, Q2b should change only the two slim Settings PNGs.

### Checks run

| Check | Where | Result |
|---|---|---|
| Ticket 142 through `ci-slot.sh -p 5899` (slot 1, started 18:59:53 UTC): `npm run build:e2e`, then `npm run e2e:baselines -- --workers=2 --reporter=line` | worktree at `3249bde` | **22 passed, 18 skipped, 0 diffs, exit 0** (1.2 min). `git status` was clean afterwards. Log: `~/.local/state/NotEnoughNotes/ci-logs/v1-visual-20261209-182007.log` |
| `scripts/check-changed.sh -b refs/heads/Kav-1n/train-12 -V` | worktree | PASS: 91 files, 14 of them code. Prettier, ESLint `--cache` and `tsc` all clean |
| Vitest `--maxWorkers=2` on the suites that cover the changed code | `/tmp` copy of `HEAD` | 12 files, 110 tests passed |
| `e2e/d4c-editor.spec.ts -g TOOL-2` on `chromium-landscape` (pen popover regression check) | `/tmp` copy | 2 passed (:638 and :714) |
| Phase A mutations M0, M10, M20, M23 and M28 of `strings.test.ts` | `/tmp` copy | M0 green; the other four red with the expected messages (table below) |
| Three seeded regressions; baseline spec run directly twice on `webkit-landscape` (R9) | `/tmp` copy | all three pass the R4 tolerance (table below) |
| Playwright probes, one spec per run, port 5899, `--workers=2`: Pen and Tape popovers, ColorPicker, Welcome, RT, clock and audio on `webkit-landscape`; 200 % root text on `chromium-landscape` | `/tmp` copy | values below; the port was free before and after each run |
| `git merge-tree --write-tree` against train 12 (`a5a7a12`) and Q2b (`1b64a66`) | worktree, read-only | both clean |
| Opened 34 of the 53 baseline PNGs | worktree | table below |

### Issues

#### 1. major: the Reduced Transparency baselines capture no reduced transparency

- **File:line:**
  - `e2e/v1-visual-baselines.spec.ts:835–843` sets `data-reduce-transparency` on `<html>` by hand and shoots the light PNG.
  - `:845–847` then calls `setColorScheme(page, 'dark')` and shoots the dark PNG.
  - `src/app/theme/applyTheme.ts:22–26` rewrites the attribute from the theme store's `reduceTransparency` on every apply. `:76` and `:86` reapply on store changes, and `:94–97` on a system scheme change.
  - In `src/design/tokens.css`, `--glass-bg` already equals `--glass-rt-bg`: `#fcfcfc` in light (:105 and :109) and `#202025` in dark (:400/:404 and :478/:482). `--glass-backdrop` is already `none`.
  - The RT rules (the media query at `:619`, the attribute at `:632–639`) change only the glass border, the highlight and `--bg-scrim`.
- **What is wrong:**
  - **Dark:** the scheme switch reapplies the theme with the preference off, which removes the hand-set attribute. The dark PNG is the plain dark editor.
  - **Light:** the attribute is set, but the resting editor shows nothing that RT changes. There is no scrim, and the glass is already opaque.
  - So both PNGs would stay green through any RT regression, and the A11Y-1 RT row of the matrix (V1.md:157–158) is not met.
- **Evidence:**
  - `a11y-reduced-transparency-light-webkit-landscape.png` is the same git blob as `editor-resting-light-webkit-landscape.png` (`eab4d8b`). The dark pair shares `7207a08`.
  - My probe:
    - After `setColorScheme(dark)`, the hand-set attribute is gone.
    - With and without RT, the resting editor differs by 0 px in both schemes.
    - The Paper & template sheet differs in 57 % of device pixels (2,217,234 of 3,870,400 at 2×), because `--bg-scrim` changes from `#11111433` to `#e1e6ea`.
    - Shots: `A-rest-*` and `A-sheet-light-*`.
  - Mitigation: the matrix row itself names the attribute selector, so the builder followed the spec's wording.
  - High Contrast set by attribute is real: `applyTheme` never touches `data-contrast`, and the HC PNGs show the 2 px borders.
- **Suggested fix:**
  - Turn RT on through the app before the scheme switch: the Settings › General "Reduce transparency" switch, the store setter `setReduceTransparency(true)` (`src/app/theme/themeStore.ts:31`), or the `appearance.reduceTransparency` device pref that `src/app/theme/hydrateTheme.ts:35–38` reads.
  - Before each shot, assert that `html[data-reduce-transparency="true"]` is present.
  - Shoot surfaces where RT shows, in light and dark:
    - a sheet over content (the Paper & template sheet, or a dialog over the Library);
    - the ZoomBox pane, which has its own RT rules (`ZoomBoxPane.module.css:128` plus an attribute rule).
  - Regenerate the two PNGs with `e2e:baselines:update` in a reviewed commit, and rename them if the surface changes.
  - If the builder's RT glass proposal (V1.md:275–285) is approved, reshoot them once more after it lands.

#### 2. minor: the R4 tolerance misses small regressions (needs a coordinator ruling)

- **File:line:** `playwright.config.ts:84–88` sets `animations: 'disabled'`, `scale: 'css'`, `maxDiffPixelRatio: 0.002` and `threshold: 0.2`, as R4 (V1.md:245–250) requires.
- **What is wrong:**
  - At 1180×820 CSS px, the ratio allows 1,935 counted pixels per shot.
  - `threshold: 0.2` is pixelmatch's colour cutoff, a squared YIQ difference of about 1,409 (out of a maximum of 35,215). A pixel below the cutoff does not count at all.
  - The seeded card-border change is a difference of about 171, so it counts as 0 pixels however many pixels it touches.
  - Three regressions of exactly the kind baselines exist to catch all pass. The note reports no sensitivity check.
- **Evidence:**
  - See the sensitivity table below.
  - Noise on this server is zero: every unmutated shot, in my runs and in ticket 142, differs by 0 px.
- **Suggested fix** (for the coordinator, since R4 fixes these values):
  1. Fix issues 3 and 4 first, so that no shot depends on time or focus.
  2. Measure the noise with a queued repeat loop, for example 10 runs of `e2e:baselines` on one build.
  3. If the noise stays at 0, replace the ratio with `maxDiffPixels` of about 5–10, and set `threshold` to about 0.05. Its cutoff of about 88 catches the border change.
  - R4's rule "a flaky case gets its own threshold" still covers any case that turns out to be noisy.

#### 3. minor: the audio readouts depend on real time and are not masked, though the note says they are

- **File:line:**
  - `e2e/v1-visual-baselines.spec.ts:81`: `page.clock.setFixedTime(...)` fixes `Date` only; timers and `performance.now()` keep running.
  - `:165–172`: `expectBaselineShot` accepts a `mask`, but no call passes one.
  - `:708`: the StudyTape, RecordingPill and AudioPlayerBar test.
  - `docs/notes/V1.md:562` says the readouts are masked (`nen-recording-elapsed`, `nen-audio-time`).
    - That first test id does not exist; the pill's is `nen-recording-timer` (`src/features/audio/ui/RecordingPill.tsx:67`).
    - `:580` then says the mask was removed because "paused playback is deterministic".
  - Spec §4.2 (V1.md:140–141) asked for `page.clock.install({ time })`.
- **What is wrong:** the RecordingPill timer and the player position both come from running time. The shot is right only because the run is fast enough.
- **Evidence (probe):**
  - With the fixed clock on, `performance.now()` advanced 532 ms over a 500 ms wait.
  - Shot at 1,878 ms, the pill read `00:01`, 122 ms before it would turn to `00:02`. A variant shot at 2.3 s read `00:02` (shots `B-pill-*`).
  - The player's `positionMs` was 334 (real time) when shot. So `00:00 / 00:01` holds only while the steps before the shot take under a second.
  - Today a digit flip stays under the 1,935-pixel budget and would pass silently. Once issue 2 tightens the tolerance, it becomes a flake on a loaded runner.
- **Suggested fix:**
  - Either pass `mask: [getByTestId('nen-recording-timer'), getByTestId('nen-audio-time')]`, plus the scrubber, with a `maskColor` that matches the surface;
  - or call `page.clock.install({ time })` before navigation and step time with `page.clock.runFor()`.
  - Correct V1.md:562 and :580.

#### 4. minor: six PNGs carry focus rings, and the note's visual check missed them

- **File:line:**
  - `e2e/v1-visual-baselines.spec.ts:617–624`: the left rail is chosen through More › Toolbar dock (`:617`). When Escape closes the dock dialog (`:620`), focus goes back to More and keeps `:focus-visible`.
  - `:795–814`: Settings opens by deep link (`page.goto('./#/settings/general')` at `:800` and `'./#/settings/gestures'` at `:809`). No pointer input has happened yet, so the sheet's initial focus on the General nav item shows its ring, in the Gestures shots too.
  - `docs/notes/V1.md:589` lists what it checked in all 53 PNGs; rings are not mentioned.
- **What is wrong:**
  - `editor-left-rail-{light,dark}` show the ring on More.
  - `settings-general-{light,dark}` (landscape) and `settings-gestures-{light,dark}` show it on General.
  - These PNGs are meant to show the resting look. A touch user never sees these rings.
  - Any change to where focus returns, or to initial focus, will fail six PNGs for a non-visual reason.
- **Evidence:**
  - The six PNGs.
  - Probe: after the dock dialog closes, the ring stays on More (`D-left-rail.png`); a blur removes it (`D-left-rail-blurred.png`).
- **Suggested fix:**
  - Blur the active element, or click neutral space, before these shots, and regenerate the six PNGs.
  - If the initial-focus ring is wanted as a baseline, make it a separate, named focus case.
  - The ring on the Paper & template sheet's close button follows the same pattern (it is the sheet's initial focus). Treat it the same way.

#### 5. minor: three matrix rows are only partly covered, and one substitution is not disclosed

- **File:line:**
  - **SyncPopover** (V1.md:154): `e2e/v1-visual-baselines.spec.ts:767–777` shoots `sync-popover-{light,dark}` from the dev gallery route `#/__gallery/status/sync`, which shows status chips. It is not the SyncPopover with its reconnect and error rows; the real panel is in `src/app/sync/ui/SyncOverlays.tsx`. The note does not mention the substitution: it lists "SyncPopover & VersionHistorySheet (L/D)" among the shots (V1.md:558).
  - **Library sync chip** (V1.md:145): no Library PNG shows a sync status chip. The landscape pair shows only the sidebar's "Turn on sync" button (sync off), and portrait and slim show neither. If "Turn on sync" is what the matrix meant, this part is a nit.
  - **Gestures Test Pad** (V1.md:155): `settings-gestures-*` show the top of the Gestures page; the Test Pad is below the fold.
- **Suggested fix:**
  - Drive the real SyncPopover into the reconnect and error states. The existing sync specs already do this kind of thing (`e2e/sync/app.ts`, `e2e/b11w-sync-status.spec.ts`).
  - Seed a signed-in, synced library so that the chip shows.
  - Scroll the Test Pad into view, or shoot that element.
  - Rename `sync-popover-*` if they stay a chip gallery.

#### 6. minor: custom Radial slots still show the old Fineliner glyph

- **File:line:**
  - `src/engine/tools/index.ts:313` registers `tool.select:fineliner` with the icon `'pen'`.
  - `presetIconName` (`:409–416`, used at `:426`) falls through to `'pen'` for fineliner presets.
  - The Radial slot editor offers these actions (`src/app/editor/tools/settings/index.tsx:47` and `:200–224`), and `src/app/editor/tools/ui/RadialQuickMenu.tsx:66–71` draws their icons.
- **What is wrong:**
  - Kavin's swap (Fineliner → `pen-tool`) shipped in the toolbar, the pen type control and the preset faces.
  - A user who puts Fineliner, or a fineliner preset, on the Radial still sees the generic `pen` glyph.
- **Evidence:** by reading. No D4 PNG shows a custom Radial slot.
- **Suggested fix:**
  - Change both places to `'pen-tool'` in the engine. `src/engine` is outside V1's fence, so this needs the engine owner.
  - Or map the two icons in RadialQuickMenu.
  - `pen-tool` is already registered (`src/ui/icons/editorIcons.ts:36`, `:40`, `:87` and `:102`).

#### 7. minor (pre-existing, in a surface V1 reworked): the ColorPicker square and hue go stale when the colour changes elsewhere

- **File:line:** `src/app/editor/tools/ui/ColorPicker.tsx:200–203`. `hue` and `squarePos` are `useState` initialisers, worked out once from `value` when the picker mounts.
- **What is wrong:**
  - After a curated swatch tap or a typed hex, the square's thumb and the hue stay where they were. The square then shows a colour that is not the current one.
  - Reopening the popover brings them back in step.
- **Evidence (WebKit probe):**
  - A click at (u 0.7, v 0.6) puts the thumb at 69.93 % / 39.70 %, and at 69.66 % / 40.00 % after reopening. That is a good round trip.
  - After typing `#2E7D32` the thumb does not move (`cp-after-hex.png`). After a curated swatch tap, it does not move either.
- **Suggested fix:**
  - Keep a ref to the last value the picker emitted.
  - When `value` changes to anything else, recompute `hue` (when chroma is above 0.002) and `squarePos` (`projectHexToSquare`), and reset `hexDraft` if it differs.

#### 8. minor: at 200 % root text, the pen type labels and colour tabs overlap

- **File:line:**
  - `src/ui/primitives/Forms.module.css:32`: `.segBtn` has `white-space: nowrap`.
  - `src/app/editor/tools/ui/ToolsUi.module.css:91–124`: V1's `.penTypeControl` and `.colorTabStrip` overrides keep equal `flex: 1 1 0` buttons and never allow the labels to wrap.
  - The comment at `:91` says the labels "stay visible without clipping at 1180 and 320". That holds only at 100 % text.
- **What is wrong:**
  - With the root font at 200 %, the rem tokens double, so captions grow from 12 to 24 px.
  - Each label is then wider than its button and runs into its neighbours, so the labels can no longer be read (WCAG 1.4.4).
- **Evidence (`chromium-landscape` probe, `zoom.log`):**
  - **At 1180:**
    - "Ballpoint" spans x 32–133 over a button at 49–116.
    - "Color-blind safe" spans 889–1103 over 932–1060.
    - The tab strip overflows (scrollWidth 297 > clientWidth 284).
    - Shot: `zoom-pen-1180-200.png`.
  - **At 320:** the same. "Color-blind safe" spans 69–253 over 108–214, and the pen control overflows (239 > 236).
  - At 100 %, every label sits inside its button at both widths (`zoom-*-100.png`).
- **Why minor:**
  - Page zoom (Safari's aA menu, browser zoom) reflows like a narrower viewport. My 507 and 320 probes at 100 % show no overflow, so the WCAG path most iPad users take works. Only text-only enlargement breaks.
  - `.segBtn`'s `nowrap` predates V1.
  - Q2b's ≤ 400 px `.segBtn` wrap may help at 320, but not at 1180 (unverified).
- **Suggested fix:**
  - In both overrides, add `white-space: normal; overflow-wrap: anywhere; min-inline-size: 0;` and let the tab height grow.
  - Or add a container query in `em` that turns the pen control into a 2 × 2 grid.
  - Add a 200 % case to the D3 item 11 test (`e2e/v1-visual-baselines.spec.ts:493`).

### Nits

1. **D3 never runs on Chromium.**
   - The D3 tests (`e2e/v1-visual-baselines.spec.ts:358`, `:393`, `:428` and `:493`) skip every project except `webkit-landscape` and `chromium-landscape` (for example `:361–364`).
   - But `playwright.config.ts:42` puts the whole file in `CHROMIUM_TEST_IGNORE` (used at `:141` and `:204`). So D3 runs only on `webkit-landscape`, both in CI and in `e2e:baselines`.
   - The Stage 1 note's Chromium pass (V1.md:548) predates the ignore.
   - Fix: move D3 into its own spec (for example `e2e/v1-layout.spec.ts`) so that it runs on `chromium-landscape` too, and keep the baseline file WebKit-only.
2. The comment at `e2e/v1-visual-baselines.spec.ts:545` says "49 PNGs total"; 53 are committed.
3. In `editor-resting-*`, the seeded image overlaps the text box. It is a fixture layout nit, but these PNGs are the "resting" reference.
4. In `editor-resting-light-webkit-slim` and `-webkit-split`, the seeded ink runs off the page's right edge, because the strokes use landscape coordinates. Scale or move the seed for each viewport.
5. In `text-format-bar-light`, the text box's side resize handles cover the "F" and the "s" of "Fourier Transform Notes". This is pre-existing (the text box handles), not V1's.
6. `ColorPicker.tsx:163–164`: when `p + q` exceeds 1, `v` clamps to 1, and `u = q / v` then uses the clamped value. For colours outside the square the thumb sits slightly off the true projection; colours inside are fine.
7. The colour square is pointer-only (`tabIndex -1`). The hex field and the hue slider are the keyboard path. This is pre-existing.
8. `snapshotPathTemplate` (`playwright.config.ts:80`) drops `{platform}`. That is fine while the baselines are Linux-only; a macOS run would compare against the Linux PNGs.
9. Slim Settings shows "General & ap…", because `.detailTitle` has `nowrap` and an ellipsis (`src/app/settings/Settings.module.css:132–142`). This is for the Settings owner; by my reading, Q2b's Settings change does not touch it.
10. `e2e/b13/onboarding.spec.ts` imports `INPUT_CONFIG` and reads `handoverMs` (`src/engine/input/config.ts:33`, 250 ms).
    - The brief (`reply-V1B-part3a.md:16`) named `PALM_KEY_RANGES` (`src/app/services/device/keys.ts:84`; its `'palm.handoverMs'` entry at `:92` defaults to 250).
    - Both are 250 today. Add a one-line comment saying which one the test follows, and why.
11. The update procedure is written down only in these places:
    - `package.json:19–20`;
    - V1.md §4.4 (:159–162) and R4 (:249);
    - `docs/task-specs/C3.md:190` and `C6.md:216`;
    - the note (V1.md:556).
    - Neither the spec file nor `_build-common.md` mentions it. Add a header comment to the baseline spec: queue `npm run e2e:baselines:update` through `ci-slot.sh`, open every changed PNG, and commit the PNGs with the UI change.
12. The pen popover scrolls at 820 px height (both `tool-options-pen` PNGs). This is pre-existing.

### Baselines

#### Queued runs

- **Ticket 142** (mine; slot 1, 18:59:53 UTC, `3249bde`):
  - `npm run build:e2e` (2.69 s), then `npm run e2e:baselines -- --workers=2 --reporter=line`.
  - Result: **22 passed, 18 skipped, 0 diffs, exit 0, 1.2 min.**
  - The 22 are the 4 D3 tests plus 18 baseline tests: 12 landscape, 2 portrait, 1 split and 3 slim. The 18 skips are the per-project pins.
  - `git status --short` was clean afterwards.
- **Ticket 138** (the builder's): an `--update-snapshots=all` run (22 passed, 1.2 min), then a verify run (22 passed, 1.0 min).

#### Determinism

- **Stable on one build and one server:**
  - 0 differing pixels against the committed PNGs in ticket 142;
  - 0 for every unmutated shot in my two direct runs.
- **Inputs under control:**
  - bundled WOFF2 fonts, with `document.fonts.ready` awaited;
  - animations disabled and transitions settled;
  - distinct seeded library timestamps.
- **Time is the weak point:** `setFixedTime` freezes only `Date` (issue 3). The coach mark in `audio-player-bar-*` stays up for at least 4 s, so it is reliably in the shot.
- **Not tested:** another machine, GPU or font stack. Because `snapshotPathTemplate` has no `{platform}` (nit 8), this matters only if a non-Linux runner joins.

#### Sensitivity

Three seeded regressions in a `/tmp` copy, on `webkit-landscape`, with the spec run directly twice under R9.

- The budget at 1180×820 is `0.002 × 967,600 = 1,935` counted pixels.
- "Raw" counts every differing pixel. "Counted" applies the 0.2 threshold, as Playwright does.

| Seeded regression | Shot | Raw px | Counted at 0.2 | Fails? |
|---|---|---|---|---|
| Library card border colour → `#d1d5db` (light rule) | `library-grid-light` | not recorded | 0 | **no** |
| (same edit; it also reached the dark rule) | `library-grid-dark` | 8,026 | 7,110 | yes: a light-grey border on a dark card is a large change |
| (same edit; the Library behind the sheet's scrim) | `version-history-sheet` light / dark | 1,418 / not recorded | 10 / 6 | **no** |
| One-letter typo in the "transparency" label | `settings-general` light / dark | 138 / 139 | 15 / 14 | **no** |
| Page pill moved 4 px | `editor-resting` light / dark | 1,466 / 2,669 | 150 / 359 | **no** |
| Control: unmutated shots (`sync-popover` and others) | | 0 | 0 | |

The dark failure shows that a large colour change against a dark surface is caught. The same token change in light is not.

#### Coverage against §4.3 (V1.md:143–158) and R10

| Matrix row | PNGs | Verdict |
|---|---|---|
| Library Grid at 1180, 820 and 320 (:145) | `library-grid` × 6 | covered; no sync status chip (issue 5) |
| Library empty state and Trash (:146) | `library-empty` × 2, `library-trash` × 2 | covered |
| Editor resting at 1180, 820, 507 and 320 (:147–148) | `editor-resting` × 8 | covered; nits 3 and 4 |
| Focus Mode and left rail (:149) | `editor-focus` × 2, `editor-left-rail` × 2 | covered; focus rings (issue 4) |
| ToolOptionsPopover and Radial (:150) | `tool-options-pen` × 2, `radial-quick-menu` × 2 | covered |
| SelectionActionBar and TextFormatBar, light (:151) | 2 | covered; nit 5 |
| PageNavigator and PaperTemplateSheet (:152) | `page-navigator` × 2, `paper-template-sheet` × 2 | covered |
| StudyTape with ZoomBox; RecordingPill with AudioPlayerBar (:153) | 6 | covered; readouts (issue 3) |
| SyncPopover and VersionHistorySheet (:154) | `sync-popover` × 2 (gallery chips), `version-history-sheet` × 2 | SyncPopover **not covered** (issue 5) |
| Settings two-pane General and Gestures Test Pad; one-pane at 320 (:155) | `settings-general` × 4, `settings-gestures` × 2 | Test Pad not in view (issue 5) |
| ONB-1 Welcome (:156) | `onboarding-welcome-light` | covered |
| RT and HC (:157–158) | 4 | RT **not covered** (issue 1); HC fine |

- That makes 53 PNGs: 41 landscape, 4 portrait, 2 split and 6 slim.
- **R10:** the shots I opened show neutral app surfaces with the lavender accent. That is R10's intended chrome, not drift from the image. I did not sample exact hex values.

#### PNGs opened

I opened 34 of the 53, covering every project, both themes, RT and HC.

| PNG | What it shows |
|---|---|
| `library-grid-light`, `library-grid-dark` | fine; dark shows the sidebar's "Turn on sync" |
| `library-grid-light-webkit-slim`, `library-grid-dark-webkit-portrait` | fine; no sync chip |
| `library-trash-dark` | fine |
| `editor-resting-light` | fine apart from nit 3; the notch is the `makeImage` marker |
| `editor-resting-dark-webkit-portrait` | fine; the highlighter is seeded |
| `editor-resting-light-webkit-slim`, `editor-resting-light-webkit-split` | ink clipped at the page's right edge (nit 4) |
| `editor-focus-dark` | fine |
| `editor-left-rail-light`, `editor-left-rail-dark` | focus ring on More (issue 4) |
| `tool-options-pen-light`, `tool-options-pen-dark` | `pen-tool` shipped; the popover scrolls at 820 (nit 12) |
| `radial-quick-menu-dark` | fine; it overlaps the right cluster, as a radial menu does |
| `selection-action-bar-light` | fine |
| `text-format-bar-light` | handles over the "F" and "s" (nit 5) |
| `page-navigator-light` | fine |
| `paper-template-sheet-light` | the close button has the sheet's initial-focus ring (issue 4) |
| `study-tape-zoom-box-dark` | fine |
| `audio-recording-pill-light` | `00:01`, level dots, Paused (issue 3) |
| `audio-player-bar-light`, `audio-player-bar-dark` | `00:00 / 00:01`, coach mark, tape rectangle |
| `sync-popover-light` | gallery chips, not the SyncPopover (issue 5) |
| `version-history-sheet-light` | fine; no install hint |
| `settings-general-light`, `settings-general-dark` | "General & appearance" wraps; focus ring on General (issue 4) |
| `settings-general-dark-webkit-slim` | "General & ap…" truncated (nit 9) |
| `settings-gestures-light`, `settings-gestures-dark` | focus ring on General while Gestures is selected; Test Pad not in view (issues 4 and 5) |
| `onboarding-welcome-light` | fine |
| `a11y-reduced-transparency-dark` | identical to resting (issue 1) |
| `a11y-high-contrast-light`, `a11y-high-contrast-dark` | fine; black 2 px borders in light |

#### Sizes

- **Baselines:** 53 PNGs, 3,107,485 bytes in total. The largest is `version-history-sheet-light-webkit-landscape.png` at 152,759 bytes. All are under R4's 250 KB, and the set is far under 15 MB.
- **Brand sheets:** 8 in `docs/design/brand/sheets/`, 1,244,673 bytes in total.
  - The two `V1-pen-types-*-2x.png` sheets (260,846 and 261,118 bytes) are just over the 250 KB that R4 sets.
  - That limit is for baselines, not doc sheets, and both are far under AGENTS.md's 1 MB rule.

#### The coordinator's four observations

1. **The RT PNGs are identical to the resting ones:** confirmed. This is worse than cosmetic, because they capture no RT at all (issue 1, major).
2. **A focus ring on More in the left-rail PNGs:** confirmed. The Settings PNGs have the same artefact (issue 4, minor).
3. **The audio readouts:** they follow real time, and the pill can read `00:02` on a slower run (issue 3, minor).
4. **Escape after `insertViaPicker` (V1.md:583–584):** not a product bug.
   - Text editing from the seeding step is still active, so the first Escape runs `text.stopEditing` and only the second clears the selection.
   - That is the order `src/app/keyboard/keymap.ts:21–22` documents: `closeTopOverlay()` → `selection.cancel` → `text.stopEditing` → `selection.clear`.
   - My probe saw exactly that sequence.

#### CI wiring

- **Baselines run in CI:** `npm run ci` (`scripts/ci.ts:59–61`) runs `build:e2e` and then `playwright test` over every project.
  - So the baseline spec runs in CI on the WebKit projects, with each case pinned to one project.
  - By my reading, `webkit-pro13` and `webkit-1024` skip all of it.
  - The Chromium projects ignore the file (`playwright.config.ts:42`, `:141` and `:204`), as R4 says.
- **D3 on Chromium:** no; see nit 1.
- **`snapshotPathTemplate`** (`:80`) moves no other snapshots, because the baseline spec is the only `toHaveScreenshot` user under `e2e/`.
- **`--update-snapshots`** appears only in `e2e:baselines:update` (`package.json:20`). CI never passes it.
- **Update procedure:** only partly documented; see nit 11.

### Phase B UI at 1180, 820, 507 and 320, light and dark

- **Pen type control** (`ToolOptionsPopover.tsx:162–168`, `ToolsUi.module.css:91–106`, `penTypeIcon` at `src/app/editor/tools/presets.ts:46–52`):
  - It fits at every width in both themes.
  - The buttons are 67.5 × 45.6 px (55.5 × 45.6 at 320) with 12 px labels, and none is clipped. The D3 item 11 test at `:493` asserts the same.
  - The focus ring is a solid 2.5 px `#7151b8`. Fineliner uses `pen-tool`, as approved.
  - The popover's glass is opaque, so RT renders it byte-identically. HC adds the 2 px borders.
  - At 200 % text, see issue 8.
- **Colour tabs** (`.colorTabStrip`; `ColorPicker.tsx:291–298`, `ToolsUi.module.css:108–124`):
  - The tabs are 44 px high.
  - At 1180 they are 74.7, 126.7 and 70.7 px wide at 14 px. At 320 they are 60, 106 and 58 px at 12 px (the ≤ 380 px rule).
  - Nothing clips at 100 %. At 200 %, see issue 8.
- **ColorPicker:**
  - The click mapping round-trips (see the evidence for issue 7).
  - Hue +20 keeps the thumb's (u, v) and changes the colour, as designed.
  - It goes stale after outside changes (issue 7), and the square is pointer-only (nit 7).
- **Welcome compact inset**, at 320:
  - The compact state is on, with a 92 px inset. At 700 px the margin is 0, and back at 320 it is 92 again.
  - Ink lands within 1 px of the pointer (ink box x 81–221, y 282–289, against a path of x 82–221, y 283–289), so the inset does not offset input.
  - The Reopen box is 278 × 73 px.
  - Skip goes to `#/` and clears the flag, as Ruling 11 wants.
  - Shots: `welcome-320-open.png` and `ink-320-open-*.png`.
- **ZoomBoxPane** (`src/app/editor/inkExtras/ZoomBoxPane.module.css`):
  - `--surface-elevated` (:8) and `--border-subtle` (:9); 112 px (:29);
  - 64 px at ≤ 506 px wide (:98, :106); short-height rules at ≤ 600 px (:114, :116);
  - an RT media query (:128), plus the attribute rule.
  - `study-tape-zoom-box-*` look right.
- **TapeOptionsPanel divider:** `border-block-start: 1px solid var(--border-subtle)` (`src/app/editor/inkExtras/TapeOptionsPanel.module.css:22`).
- **SmartViews `.filterPill`** (`src/app/library/smartViews/SmartViews.module.css`):
  - It uses `--border-control`.
  - Boundary contrast is 3.33, 3.39 and 3.48:1 in light, and 4.32 and 3.68:1 in dark, up from about 1.2:1. That meets WCAG 1.4.11.
- **`.presetInkBar`** (`src/ui/toolbar/Toolbar.module.css:486`):
  - The hairline is present in both scheme rules (`:522`, `:533`).
  - I checked this by reading only. Preset faces render only for filled presets, so my browser probe could not reach it.
- **Settings slim "General & ap…":** this comes from `.detailTitle` (nit 9). V1 did not cause it.

### Icons, strings and docs

- **Icons:**
  - Fineliner uses `pen-tool` in the toolbar, the pen type control and the preset faces (`src/ui/icons/editorIcons.ts:36`, `:40`, `:87` and `:102`; lucide-react 1.88.0).
  - The crop bar's steppers use `minus` and `plus`, and no `ZoomIn` or `ZoomOut` remains.
  - The one exception is custom Radial slots (issue 6).
- **Strings:**
  - The only `ia.md` §8 change is the new `editor.pageIndicatorZoomA11y` row (`docs/design/ia.md:534`), which matches the catalogue word for word.
  - `en.ts` changes only a `// src:` comment.
  - `UNFOLDED_REGIONS` is empty, so the strings test checks every region in both directions.
- **Docs match the code:**
  - `docs/design/screens/03-tool-options.md`:
    - §2.1: four segments with icons;
    - :50: lasso → `lasso-select` (`toolbarItems.ts:156`, `extension.ts:97`);
    - §2.7, TapeOptionsPanel: the hint (`TapeOptionsPanel.tsx:56`), ColorPicker, WidthPicker, and the eye and eye-off buttons (`:89–110`).
  - `02-editor.md` §3.5 and §3.6.
  - `01-library.md` §4.4 (Smart Views): the active row's `--accent-subtle` and `--text-accent-strong` (`SmartViews.module.css:68–73`), and the `--border-control` boundary.
  - Iconography §2.1 and §2.3.
  - The Phase A doc fixes still hold: `11-settings.md`, `06-audio.md` and the §8 heading.

### Phase A issues 1 to 12, and the mutations

| # | Phase A issue | Now |
|---|---|---|
| 1 | region tracking leaks; an unclosed region is not reported | fixed. M10 is red: "Unclosed "// region Q2" at end of catalogue source." |
| 2 | duplicate §8 rows collapse | fixed. M20 is red: "Duplicate ia.md §8 key: "library.optionsFor"" |
| 3 | `02-editor.md` §3.5 Find row | fixed. There is no ⌘F row, and the section documents `find.inNotebook` and `onFind` |
| 4 | the truncation finder checks only the control element, and only four roles | fixed. `e2e/support/geometry.ts:675` covers more roles, and `:705–709` check `overflow-x` on descendants |
| 5 | the row-count floor runs before the parity check | fixed. `strings.test.ts:220–221` reports the errors before the 1,104 floor |
| 6 | parser edge cases | fixed. M23 is red: "Malformed ia.md §8 row" |
| 7 | the R7 scan misses plurals | fixed. `PLACEHOLDER_VALUE_RE` (`strings.test.ts:166`) catches plurals. `UNFOLDED_REGIONS = []` (:68, :255) |
| 8 | malformed orphan rows are ignored | fixed. M28 is red: "Malformed ia.md §8 row: \| `zz.orphanKey` \| Orphan value \|" |
| 9 | `11-settings.md:53` says `Auto` | fixed. It now says "Automatic", as `en.ts:481` does |
| 10 | `06-audio.md:55` cites ADR-0005 §8 | fixed. It now cites `REPLAY_FUTURE_OPACITY` (0.25 at `constants.ts:69`) |
| 11 | the §8 heading and blockquote are stale | fixed. `ia.md:252` names `en.ts` and `editor.ts`, and the blockquote is updated |
| 12 | `measureCanvasShare` works out the threshold twice | fixed. `v1MinCanvasPctFor` is computed once (`e2e/support/geometry.ts:581`) |

M0 (no mutation) stays green. I restored the files after each mutation.

### `e2e/b13/onboarding.spec.ts`

- **Pixel limits** (`:29–37`, `:197–202`):
  - They are one-sided bounds with 8 px of slack, measured after fonts and transitions settle. They are robust as written.
  - Measure again when `welcomeLayout.ts` changes.
- **The `INPUT_CONFIG` import** is allowed: ESLint's `nen/import-boundaries` covers only `src/**`, and nine e2e files already import from `src`. The choice of constant is nit 10.
- **Fence:** the file is inside V1's fence through `reply-V1B-part2.md:6`, `reply-V1B-part2b.md:19`, `reply-V1B-part2c.md:11–12` and `reply-V1B-part3a.md:16`.

### Fences, seams and Q2b

- **Fences:**
  - Every changed file is allowed by V1.md or granted in a brief. The brand sheets come from `reply-V1B-part1.md`, `handoff-V1B-part1b.md` and `reply-V1B-part2c.md`.
  - There is no PRD edit (R5), and the config diff touches only R6's items.
- **Seams:** `git merge-tree --write-tree` is clean against train 12 (`a5a7a12`, tree `00beec9…`) and against Q2b (`1b64a66`, tree `71f67c9…`).
- **PNGs that Q2b would change** (by reading; unverified): most likely only `settings-general-{light,dark}-webkit-slim`.
  - Q2b adds a ≤ 599 px row wrap in `Settings.module.css` and a ≤ 400 px `.segBtn` wrap in `Forms.module.css`.
  - None of its other changes reaches a baseline:
    - its ToolbarCapsule and `toolbarItems` change only moves where low contrast is computed;
    - its EditorScreen and SelectionMoreMenu changes are ARIA-only;
    - its GalleryScreen change is in the primitives fixture;
    - the install hint shows in no baseline.
  - Whichever of V1 and Q2b merges second regenerates those PNGs in the same reviewed commit (R4).

### The builder's proposals and claims

- **RT glass tokens** (V1.md:275–285: `#F4F5F7` light and `#18181D` dark for the RT glass): I support this, pending design approval. It explains why RT is invisible on glass today. Reshoot the RT PNGs after it lands.
- **Crop icons:** shipped (`minus` and `plus`), as Kavin approved.
- **KNOWN_ISSUES dispositions:** fine.
- **The Escape question** (V1.md:583–584): answered under observation 4.
- **Inaccurate claims:**
  - :562 says the readouts are masked, and names a test id that does not exist (issue 3).
  - :580 says "paused playback is deterministic" (issue 3).
  - :589 says "nothing clipped" and does not mention the rings (issue 4, nits 4 and 9).

### Missing deliverables

- The RT rows of the matrix (issue 1).
- The SyncPopover reconnect and error rows, the Library sync status chip and the Gestures Test Pad (issue 5).
- Everything else is there: 53 PNGs, both scripts, the R4 and R6 config, D3, the docs, the brand sheets and the note.

### Checked and fine

- **Config:** the values are exactly R4's, with no per-case overrides. `webServer.reuseExistingServer` is `false`. Q1's `@perf` exclusions survive in every project's `grepInvert`.
- **PNG content:** every PNG I opened has the right theme and project, and the HF2 ink tiles are sharp. HC set by attribute really changes the render.
- **Checks:** check-changed, Vitest, d4c TOOL-2 and ticket 142 all pass. `--update-snapshots` appears nowhere outside the update script.
- **Approved work:** the approved icon swaps shipped, and all twelve Phase A fixes hold.
- **Fences and seams:** both clean.

### Unverified

- Real iPad hardware, Apple Pencil and VoiceOver.
- iPad Safari's text-size and page-zoom paths at 200 %. I probed root font size in Chromium only.
- The `.presetInkBar` hairline in a browser (checked by reading only).
- Which PNGs Q2b changes (by reading only).
- The raw pixel count for `library-grid-light` under the border mutation, and the dark raw count for `version-history-sheet`.
- Whether the baselines hold on another machine or font stack.
- A full `npm run ci` on `3249bde`.
- Whether `webkit-pro13` and `webkit-1024` skip the whole file (by reading).

### My shots

All 24 are gitignored, in `.shots/V1-review/`:

- `A-*`: RT;
- `B-pill-*`: the pill timer;
- `D-left-rail*`: the focus ring;
- `cp-after-hex.png`: the stale thumb;
- `welcome-320-open.png` and `ink-320-open-{before,after}.png`: the Welcome inset;
- `pen-320-light.png` and `tape-320-dark.png`: the popovers at 320;
- `zoom-{pen,tape}-{1180,320}-{100,200}.png`: 200 % root text.

## Fix round 2 re-check

VERDICT: FIX NEEDED

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5). Date: 2026-12-09 (UTC).
- **Change:** fix round 2 is one commit, `git diff 85428b3 169f1eb` on `Kav-1n/v1-visual`: 50 files, of which 10 are text and 40 are PNGs.
- **Contract:**
  - the coordinator's re-check brief (task `task_47838da8542f`: items 1 to 8, plus one queued run on the train-12 merge result);
  - the builder's brief, `/tmp/coordmsg/train12/handoff-V1-fix2.md`;
  - my "Phase B and baselines review" above (:377–873);
  - the builder's note, `docs/notes/V1.md`, section "V1 Fix round 2" (:619–669).
- **R4:** the coordinator amended R4 to `threshold: 0.05` and `maxDiffPixels: 10`. I do not re-raise the ruling. "Merge result and R4 in practice" below says how the values behaved.
- **`npm run ci`:** not run in full.
  - One queued run on the train-12 merge result (ticket 151).
  - Everything else ran in `/tmp` copies: single-spec direct runs (`--workers=1`, `nice -n 10`, `dbus-run-session`, port 5899) and Vitest with `--maxWorkers=2`.

### Summary

- **Fixed:**
  - the Phase B major (Reduced Transparency);
  - the 200 % overlap;
  - the ColorPicker sync;
  - the Fineliner glyph;
  - the focus rings;
  - the matrix rows;
  - nits 1, 2, 3, 4, 6, 8, 10 and 11.
- **New major (R1): the 200 % container query also matches at 100 % text in the 320 pt compact sheet.**
  - At default text size, the Pen and Study Tape sheets now show the pen types as a 2 × 2 grid and the colour tabs stacked, and the pen swatches drop below the visible part of the sheet.
  - The builder brief says "The 100 % look must not change", and the note calls the 100 % look "pixel-identical".
- **Merge result:**
  - Train 12 merges cleanly.
  - One PNG differs on the merge result: `settings-general-light-webkit-slim` (8,001 px). Q2b's segmented control causes it, as expected.
  - It must be regenerated in the merge commit (R2).
- **Counts:** 0 blockers, 1 major, 3 minors, 4 nits.

### Checks run

| Check | Result |
| --- | --- |
| Ticket 151 (queued) on the train-12 merge result, tree `d48787918825a79865f6908e7890d6719bdccf37` (train-12 `6f6fd12` + `169f1eb`, clean `git merge-tree`): `build:e2e`, then `e2e:baselines --workers=2` | 18 passed, 1 failed, 15 skipped (52.7 s), exit 1 (R2). The `&&` chain stopped before `v1-layout`. Log: `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/v1-merge-check-20261209-201931.log` |
| `e2e/v1-layout.spec.ts` on the same merge tree, run directly on `webkit-landscape` and `chromium-landscape` with `--workers=1` | 8 passed (1.2 min) |
| Vitest on `toolsUi.test.tsx` and `tools.test.ts`, `--maxWorkers=2` | 66 passed |
| ColorPicker mutants in a `/tmp` copy. M-sync: the sync effect always returns early. M-ref: `selectHex6` never sets the ref | M-sync fails the builder's test (`toolsUi.test.tsx:551–598`). M-ref passes every committed test (R3) |
| My three controlled-picker tests, `/tmp` only: RV-A (square drag), RV-B (half-typed hex), RV-C (swatch tap) | All three pass on head. RV-A fails on M-ref |
| Probe A: head against a mutant without `container-type` and without the `@container` block; 100 % text; 1180×820 and 320×800; `webkit-landscape` | 0 px on every surface, except the 320 pt Pen sheet (158,888 px) and the 320 pt Study Tape sheet (172,944 px) (R1) |
| Probe B: root text from 100 to 235 %, at 1180 and 320, head and mutant | See item 2 |
| Probe C: sheet and swatch geometry at 320×800, head and mutant | See R1 |
| Mutation: container rules removed; D3 item 11 test on `webkit-landscape` | Fails at "Pen options (200%) @ 1180x820 truncated" (6 controls), so the test guards the 200 % fix |
| PNG inventory against `3249bde` | 57 PNGs, 3,447,022 bytes, the largest 133,656 bytes. 8 added, 4 deleted, 28 modified, 21 byte-identical |
| Prettier `--check` and ESLint on the changed code files | Clean |

The brief asked for head-against-base shots (`169f1eb` against `3249bde`). My mutant gives the same layout as the base for these surfaces, and it isolates the CSS in question:

- `85428b3` adds only my review note to `3249bde`.
- This round's other product changes are ColorPicker state logic, with no markup or class change (`git diff 85428b3 169f1eb -- src/app/editor/tools/ui/ColorPicker.tsx`), and two icon names in `src/engine`.

### Issues

#### R1. major: the 200 % container query also matches at 100 % text in the 320 pt sheet

- **File:line:**
  - `src/app/editor/tools/ui/ToolsUi.module.css:17` puts `container-type: inline-size` on `.section`.
  - `ToolsUi.module.css:127–156` holds `@container (max-width: 14.5em)`. The comment at `:127` says "without changing 100% look".
  - `docs/notes/V1.md:633` says the query "triggers only at ~8–9 em under 200 % root text; 100 % root text is 16–18 em and pixel-identical".
- **What is wrong:**
  - **The threshold:**
    - In a container query, `em` resolves against the container's own font size.
    - `.section` inherits the body size, 17 px (`--text-body-size: 1.0625rem`, `src/design/tokens.css:154`), so 14.5 em is 246.5 px.
  - **Where it matches:**
    - At 320 pt the compact sheet's `.section` is 238 px wide (14.0 em), so the query matches at default text size.
    - At 1180 the popover's `.section` is 286 px (16.8 em). There the query matches from 120 % text.
  - **The pen types** become a 2 × 2 grid of 113 × 45.6 px buttons. Before, they were one row of 55.5 × 45.6 px buttons.
  - **The colour tabs** become a column of three 228 × 44 px buttons. Before, they were one row of 60.2, 105.7 and 58.1 × 44 px.
  - **The Study Tape tabs** change the same way.
  - **The `@media (max-width: 380px)` rule** at `:119–125` (V1's D3 item 11 work) shrinks the tab labels so the three tabs fit on one row at 320. The query now overrides its purpose there.
- **Evidence:**
  - **Probe A** (320×800, light, 100 % text), head against the mutant described above:
    - the Pen sheet differs by 158,888 px;
    - the Study Tape sheet differs by 172,944 px;
    - every other surface differs by 0 px (item 2).
  - **Probe C** (320×800):
    - The sheet's scroller shows y 498–775.
    - **Mutant (the `85428b3` look):** the pen type control is 55.6 px tall, the tabs (54 px) start at y 586, and the first swatch row sits at y 648–692, in view.
    - **Head:** the pen type control is 103.2 px tall, and the tabs are 146 px tall from y 633. The first swatch row sits at y 787–831, below the visible part, and is reached only by scrolling. The sheet content grows by 140 px.
    - **Study Tape:** the first swatch row moves from y 610 to y 701.5. It is still in view, but everything below it moves down 92 px.
  - **Shots:** `.shots/V1-review/recheck-pen-320-before-after.png` and `recheck-tape-320-before-after.png`. In each, the mutant is on the left and head is on the right.
  - **Highlighter and Shapes:** not on the 320 compact toolbar, and my probe did not reach them. Both render `ColorPicker`, whose root is a `.section` (`ColorPicker.tsx:310`) holding the tab strip (`:317`). By reading, their tabs stack the same way (unverified by shot).
  - **No test catches it:**
    - No baseline shows a tool-options sheet at 320.
    - The D3 item 11 test (`e2e/v1-layout.spec.ts:250–310`) checks only truncation and overlap.
- **Why major:**
  - It happens at default text size, at a supported width (Slide Over and narrow Split View), on the most-used tool sheet.
  - The swatches leave the visible part of the Pen sheet, so picking a colour needs an extra scroll.
  - It contradicts item 8 of the builder brief ("The 100 % look must not change") and the note's "pixel-identical" claim.
- **Suggested fix:**
  - **Lower the threshold** below 14.0 em but above the point where the row layout first overflows.
    - On the mutant (row layout), rows first overflow at 125 % at 1180: "Color-blind safe" by 2 px at 13.46 em, after a clean 120 % at 14.02 em.
    - At 320 they first overflow at 120 % ("Ballpoint" by 2 px, 11.67 em).
    - So `@container (max-width: 13.75em)` works for both widths. So does `14.5rem`, which is root-relative: 232 px at 100 %, or 13.65 em.
  - **Guard the margins**, which are thin (238 px against 233.75 px for 13.75 em):
    - Add a 100 % shape assertion at 320×800 and 1180×820 to the D3 item 11 test: the four pen type buttons share one `top`, and so do the three tabs.
    - Or commit a slim `tool-options-pen` baseline.
    - Keep a 110–150 % sweep that checks no row overflows before the switch.
  - **Correct the text:** the comment at `:127` and V1.md:633.

#### R2. minor (integration): on the train-12 merge result, `settings-general-light-webkit-slim` differs by 8,001 px

- **File:line:**
  - the test: `e2e/v1-visual-baselines.spec.ts:935` ("[SET-1] @layout @slim-only baseline: Settings 1-pane stack slim");
  - the PNG: `e2e/v1-visual-baselines.spec.ts-snapshots/settings-general-light-webkit-slim.png`.
- **What is wrong:**
  - On train 12, Q2b narrows the System, Light and Dark segmented control and moves the "New notebook defaults" rows down by about 4 px.
  - So V1's slim Settings baseline no longer matches once V1 merges.
- **Evidence:**
  - **The failure:** ticket 151 log :474–494 says "8001 pixels (ratio 0.04 of all image pixels) are different".
  - **My diff:** the raw diff is 25,730 px in x 20–299, y 170–799, and no install coach is in the actual shot.
  - **The dark PNG:** the test stops at the light shot, so `settings-general-dark-webkit-slim` was never compared (unverified; very likely the same).
  - **CI:** `webkit-slim` runs the `@layout` tests in `npm run ci` (`playwright.config.ts:190–193`), so CI on the merge would fail too.
  - **The other cases:** the 18 other cases passed.
  - **Predicted:** my Phase B review predicted this (:812–826), and the builder brief expects exactly these two PNGs.
  - **Shot:** `.shots/V1-review/recheck-merge-settings-general-light-slim.png` (left: the committed baseline; right: the merge result).
- **Why minor:** it is not a V1 code defect, and the builder brief already plans the step. But the merge must not land with this baseline failing.
- **Suggested fix:** do as the builder brief says.
  1. Merge train 12 with `--no-ff`.
  2. In the merge commit, regenerate through the queue.
  3. Open both slim Settings PNGs.
  4. Run a verify pass.

#### R3. minor: one ColorPicker mutant survives the committed tests

- **File:line:**
  - `src/app/editor/tools/ui/ColorPicker.tsx:205` (`lastSquareHex6Ref`), `:207–220` (the sync effect) and `:235–241` (`selectHex6`);
  - the tests: `src/app/editor/tools/toolsUi.test.tsx:551–598`.
- **What is wrong:**
  - The builder's test covers a swatch tap, a typed hex, the bright-white clamp and an achromatic value. It catches M-sync.
  - Nothing covers the two paths the ref protects: a square drag in a controlled picker, and a half-typed hex.
- **Evidence:**
  - On M-ref (`selectHex6` never sets the ref), every committed test in `toolsUi.test.tsx` passes.
  - **RV-A:** a controlled wrapper (`<ColorPicker mode="pen" value={color} onChange={setColor} />`, with the square, the role group "Lightness and chroma", mocked at 200 × 100) drags the square and expects the thumb at x/200 %, y/100 % and hue 200. On M-ref it fails with "expected '201' to be '200'". So without the ref, the drag fights the sync.
  - **RV-B:** types '#', '#9', and so on up to '#9373D', then '#2E7D32'. It passes on head: the half-typed drafts are kept, and the full hex moves the thumb.
  - **RV-C:** taps Deep Teal and checks the thumb moves. It passes on head.
- **Why minor:** head behaves correctly. What is missing is a guard against the exact kind of bug this round fixed.
- **Suggested fix:** commit RV-A- and RV-B-style tests.

#### R4. minor (Phase B issue 3, partly open): the audio player's selector shows an unmasked duration

- **File:line:**
  - `e2e/v1-visual-baselines.spec.ts:746`: `audioMasks` holds only `nen-audio-time` and `nen-audio-scrubber`;
  - `src/features/audio/ui/AudioPlayerBar.tsx:348` and `:356`: the button `nen-audio-selector` shows "Recording 1 · 00:01".
- **What is wrong:**
  - **How the duration is made:** the recorded length comes from wall-clock time (`src/features/audio/recorder.ts:392`). It is floored to whole seconds (`formatAudioDuration`, `src/features/audio/constants.ts:373`).
  - **When the recording pauses:** after `expect.poll(() => countRecChunks(page), { timeout: 6000 })` (`:723–724`).
    - The poll uses Playwright's default intervals (100, 250, 500 and 1000 ms).
    - The first chunk comes after the 1000 ms timeslice (`constants.ts:14`).
  - **The risk:** a late first chunk under load pushes the pause past 2 s, and the label reads 00:02.
  - **The builder's reasoning:** the note itself says that audio duration "cannot be driven deterministically" (V1.md:626).
- **Evidence:** by reading. It did not fail in the builder's 10-run loop (ticket 147) or in ticket 151 (about 11 runs).
- **Suggested fix:** do one of these:
  - add `page.getByTestId('nen-audio-selector')` to `audioMasks`;
  - or poll with `intervals: [50]`, so that the pause lands well before 2 s.

#### R5. nit: V1.md:624 and :660 call the RT ZoomBox "opaque", but only the target frame changes

- **The pane:**
  - `src/app/editor/inkExtras/ZoomBoxPane.module.css:120–122` and its media twin `:129–131` set `.pane` to `--bg-surface`.
  - But the pane is already `--bg-surface-elevated` (`:8`), and both tokens have the same value in light and in dark (`tokens.css:46/48`, `:348/350`, `:426/428`).
- **What does change:** RT turns `.targetFrame` transparent (`:124–126`), which removes its 12 % accent tint (`:55`).
- **The PNGs:** `a11y-rt-zoom-box-*` differ from the normal ZoomBox look only inside the frame (#ffffff against the #f2eef9 tint, by my pixel sample).
  - They are still a valid RT check.
  - But "opaque RT ZoomBox" overstates what they show.
- **Fix:** reword the note. The `.pane` rule is harmless either way.

#### R6. nit: the note's counts and one line range are off

- **Inventory counts:**
  - V1.md:662 says "Modified (24)" but lists 28 names. 28 PNGs differ from `3249bde`.
  - V1.md:663 says "Unchanged (25)". 21 PNGs are byte-identical.
  - V1.md:659 counts "32 files" opened, which follows from the 24. It should be 36 (8 added + 28 modified).
  - No PNG the note calls unchanged has changed. Only the counts are wrong.
- **Line range:** V1.md:633 cites `e2e/v1-layout.spec.ts:212–272`. The D3 item 11 test is at `:250–310`.

#### R7. nit: the spec header and `package.json` give two different update commands

- **The two commands:**
  - The header (`e2e/v1-visual-baselines.spec.ts:4–10`) runs `npm run e2e:baselines -- --update-snapshots=all`.
  - `package.json:20` (`e2e:baselines:update`) passes a bare `--update-snapshots`, which Playwright 1.65.2 treats as `changed`.
- **Which one the brief named:** nit 11 in the builder brief named `npm run e2e:baselines:update`.
- **Why it matters:**
  - `=all` rewrites every PNG, so a regeneration can commit byte changes that are invisible.
  - `changed` rewrites only the PNGs that fail.
- **Fix:**
  - Point the header at the script.
  - Keep "57" (`:5` and `:12`) in one place only, so that it cannot go stale twice.

#### R8. nit: the ColorPicker sync runs after paint

- **Where:** `ColorPicker.tsx:207` uses `useEffect`.
- **The effect:** after an outside change, such as a swatch tap, the thumb and the hue can show their old position for one frame before the effect moves them.
- **Fix (optional):** `useLayoutEffect` avoids that frame.

### Results by item

1. **Reduced Transparency (the Phase B major): fixed.**
   - **The app path:** `e2e/v1-visual-baselines.spec.ts:795–856` turns RT on through the device setting: `services.device.set('appearance.reduceTransparency', true)` at `:805`.
     - That setting flows through `src/app/settings/themePersistence.ts:38` and `src/app/theme/hydrateTheme.ts:35–38`.
     - Then `src/app/theme/applyTheme.ts:86` sets the attribute.
     - `:841` turns RT off again afterwards.
   - **The assertions:** `data-reduce-transparency="true"` is asserted at `:808`, and right before each of the four RT shots, at `:813`, `:817`, `:828` and `:833`. That includes the checks after the switch to dark.
   - **The paper sheet PNGs:** `a11y-rt-paper-sheet-{light,dark}` show the opaque RT scrim: #e1e6ea in light and #101011 in dark, which is `--glass-rt-scrim` (`tokens.css:111`, `:406`, `:484`). `paper-template-sheet-*` show the translucent scrim over content.
   - **The ZoomBox PNGs:** `a11y-rt-zoom-box-*` differ from the normal look only in the target frame (R5).
2. **Containment and the 100 % look of the tool popovers: one regression (R1). The 200 % fix works.**
   - **Probe A** (head against the mutant, 100 % text):

     | Surface | 1180×820 | 320×800 |
     | --- | --- | --- |
     | Dock popover | 0 px | 0 px |
     | Pen options, top and scrolled to the end | 0 px | 158,888 px (R1) |
     | Highlighter options | 0 px | not reached (not on the compact toolbar); by reading, like the Pen tabs |
     | Eraser options | 0 px | 0 px |
     | Shapes options | 0 px | not reached; by reading, like the Pen tabs |
     | Study Tape options | 0 px | 172,944 px (R1) |
     | Tool settings, Pencil (hand and hover) | 0 px | 0 px |
     | Tool settings, Toolbar presets | 0 px | 0 px |

     - **The Study Tape end shot at 1180:** "scrolled to the end" differs by 90,486 px. The only difference is a transient "Tip: Press R or open More for the radial quick palette" toast in the mutant's shot (`.shots/V1-review/recheck-tape-1180-end-toast.png`), not layout.
   - **Containment itself:**
     - The container rules target only `.penTypeControl` (used once, `ToolOptionsPopover.tsx:167`) and `.colorTabStrip` (used once, `ColorPicker.tsx:317`).
     - So the other `.section` hosts can change only through the containment itself: `src/app/editor/tools/settings/index.tsx`, `DockPopover.tsx` and `WidthPicker.tsx`.
     - Every `.section` is `width: 100%` (`ToolsUi.module.css:14`) inside a fixed-width popover or a full-width sheet, so its zero intrinsic inline size changes nothing.
     - No descendant is `position: fixed`.
     - The 0 px rows above agree.
   - **200 % at head (probe B):**
     - From 120 % at 1180, and at every scale at 320, the pen types are a 2 × 2 grid and the tabs a column.
     - At 100 % and 110 % at 1180 both stay rows (pen types 67.5 × 45.6 px; tabs 73.8, 126.8 and 71.4 × 44 px).
     - From 100 % to 200 % at both widths:
       - no truncation, overflow, overlap or clipping;
       - no mid-word break;
       - every target at least 44 px.
     - The Study Tape tabs behave like the Pen tabs.
     - Beyond 200 %, for information only: at 235 % at 320, "Ballpoint" and "Fountain" overflow by 2–3 px, and "Color-blind safe" wraps onto two lines.
   - **Mutation:** with the container rules removed, the D3 item 11 test fails at 200 % (see Checks run), so the new 200 % cases guard the fix.
3. **ColorPicker: works. One test gap (R3).**
   - **Swatch tap and typed hex:** both move the thumb and the hue (the builder's test, and my RV-C and RV-B).
   - **Achromatic value:** white keeps the previous hue (the builder's test, `:595`).
   - **Dragging the square:** it does not fight itself (RV-A).
   - **Half-typed hex:** "#9" and longer drafts are kept while typing (RV-B).
   - **Mutant M-sync:** caught.
   - **Nit 6:** fixed (`ColorPicker.tsx:163–166`).
4. **Fineliner glyph: fixed, inside the fence.**
   - In `src/engine`, only `src/engine/tools/index.ts:313` and the `presetIconName` fall-through at `:415` changed, both to `'pen-tool'`.
   - The assertions are at `src/engine/tools/tools.test.ts:754–782`.
   - No other `src/engine` file changed.
5. **Audio masks and focus rings: fixed, with one gap (R4).**
   - **What is masked:**
     - `nen-recording-timer` (`:727`, `:733`);
     - `audioMasks` (`:746`).
   - **Mask colours:** #fcfcfc and #202025, which are `--bg-surface` in light and dark. The masked areas match the surface in the PNGs.
   - **The `page.clock.install()` reason (V1.md:626):** plausible.
   - **V1.md:562 and :580:** now say what the spec does.
   - **Focus rings:**
     - `expectBaselineShot` blurs the active element unless `keepFocus` is set (`:196–199`).
     - No ring shows in `editor-left-rail-*`, `settings-general-*`, `settings-gestures-*`, `paper-template-sheet-*` or `a11y-rt-paper-sheet-*`.
     - Only `text-format-bar-light` keeps its focus, on purpose (`:661`).
6. **Matrix rows: done.**
   - **`settings-gestures-*`:** show the live gesture test pad, scrolled into view (`:776`, `:780`).
   - **`sync-popover-reconnect-*` and `sync-popover-error-*`:** show the real SyncPopover, driven through `createSyncWorld`, `signIn` and `expireToken`.
   - **`library-grid-*`:** show the signed-in "Synced" chip.
   - **The overrides stay in their cases:**
     - `serviceWorkers: 'block'` (`:448`) is scoped to the sync describe (`:446–543`).
     - `allowConsoleError` appears only in the two error tests (`:473`, `:499`).
     - `pwa.installDismissed` appears only in the Version history case (`:531`).
     - None of them hides a V1 bug.
7. **Nits: done.**
   - **Nit 1:** the three D3 tests moved verbatim to `e2e/v1-layout.spec.ts:115`, `:150` and `:185`. The item 11 test (`:250`) moved with its 100 % loop and gained the 200 % loop. No assertion was lost.
   - **Nit 2:** the header count is 57 = 45 + 4 + 2 + 6.
   - **Nits 3 and 4:** the seed is scaled per viewport (`:346–388`).
   - **Nit 6:** done (item 3).
   - **Nit 8:** done as a comment (`playwright.config.ts:80`).
   - **Nit 10:** a one-line comment only (`e2e/b13/onboarding.spec.ts:39`).
   - **Nit 11:** the header now exists. See R7.
8. **Inventory: within limits, but the note's counts are off (R6).**
   - **Counts:** 57 PNGs: 45 `webkit-landscape`, 4 `webkit-portrait`, 2 `webkit-split` and 6 `webkit-slim`.
   - **Size:** 3,447,022 bytes in total. The largest is `version-history-sheet-light-webkit-landscape` at 133,656 bytes, under 250 KB.
   - **Against `3249bde`:** 8 added, 4 deleted, 28 modified and 21 byte-identical.

### Merge result and R4 in practice

- **The merge tree:** `d48787918825a79865f6908e7890d6719bdccf37` is train-12 `6f6fd12` merged with `169f1eb`, with no conflicts.
- **The baselines on it:** 18 passed and 1 failed (R2).
- **`v1-layout` on it:** 8 passed.
- **R4 in practice:** at `threshold: 0.05` and `maxDiffPixels: 10`, the values look safe on this server.
  - On the merge result, the 18 cases that Q2b does not touch passed with no noise, and the one real change failed.
  - The builder's loop agrees: ticket 146 caught a real install-coach intrusion (57,574 px), and after the fix ticket 147 passed 10 of 10 runs with a largest diff of 0 px.
  - Expect failures, and regenerate, after any Playwright, WebKit or font update.

### Checked and fine

- The round touches only the files the builder brief allows. In `src/engine`, only the two glyph lines changed.
- Train 12 merges with no conflicts.
- Prettier and ESLint are clean on the changed code files.
- RT is switched off again after the RT cases (`:841`), so later cases start clean.

### Unverified

- `settings-general-dark-webkit-slim` on the merge result: the test stops at the light shot.
- The Highlighter and Shapes sheets at 320. By reading, they show the same stacked tabs (R1).
- Real iPad text-size settings. My 200 % runs set the root font size directly.
- R4's flake: by reading only. I never saw it fail.
- **Product follow-up, not a V1 finding:** the Safari install coach can appear over an open Version history sheet. The builder saw it in ticket 146 and suppresses it for the shot (`:531`). Whether the coach should ever cover a sheet is a question for the coach's owner.

### My shots

These are in `.shots/V1-review/`, which is gitignored and not committed:

- `recheck-pen-320-before-after.png`: the Pen sheet at 320×800, 100 % text. Left: the mutant (the `85428b3` look). Right: head.
- `recheck-tape-320-before-after.png`: the same comparison for the Study Tape sheet.
- `recheck-tape-1180-end-toast.png`: the only difference in the Study Tape end shot at 1180 is a transient tip toast.
- `recheck-merge-settings-general-light-slim.png`: slim Settings. Left: the committed baseline. Right: the train-12 merge result.

## Fix round 3 re-check

VERDICT: PASS

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5). Date: 2026-12-09 (UTC).
- **Change:** `git diff f756ceb 77533de` on `Kav-1n/v1-visual`, in two commits:
  - `c63d782` merges train-12 `6f6fd12` with `--no-ff`. Its tree, `031256ff9c0239d1284a5fa1e2fdef57f85f85c4`, is exactly `git merge-tree --write-tree f756ceb 6f6fd12`, so the merge adds nothing of V1's own.
  - `77533de` holds V1's own changes: 10 files (190 insertions, 21 deletions), of which 4 are PNGs.
- **Contract:**
  - the coordinator's re-check brief (task `task_41120c6eab24`, items 1 to 6);
  - the builder's brief, `/tmp/coordmsg/train12/handoff-V1-fix3.md`;
  - my "Fix round 2 re-check" above (:875–1192, R1 to R8);
  - the builder's note, `docs/notes/V1.md`, section "V1 Fix round 3" (:673–708).
- **Not a V1 finding:** train 12 has since gained `bb9e71b` (test-only). It fixes 6 failures in `src/app/editor/selection/SelectionActionBar.test.tsx` that Q2b caused. `v1-visual` lacks it, so those 6 tests fail on `77533de`. I did not count them.
- **Runs:** no queued run, because the queue carries tonight's hotfix gates. Everything ran in `/tmp` copies:
  - one `npm run build:e2e`;
  - single-spec, single-project direct runs (`--workers=1`, `nice -n 10`, `dbus-run-session`, port 5899);
  - Vitest with `--maxWorkers=2`.

### Summary

- **R1 to R8 are all fixed.**
  - **R1:** at 100 % text, every pen and colour control is a single row again at every supported width. The Pen and Study Tape sheets match the pre-query look pixel for pixel at 320 and 1180. The new 100 % assertions fail on the old 14.5em rule, as the builder says.
  - **R2 and R4:** the four regenerated PNGs differ only as the brief allows. The other 53 are byte-identical.
  - **R3:** the new test kills both M-ref mutants.
  - **R5 to R8:** done.
- **Stability:** ticket 158 ran the baselines 3 times with no diff, and my two direct runs at head passed.
- **Merge:** clean against train-12 `bb9e71b`.
- **New issues:**
  - **S1 (minor):** the CSS comment and the note say the 320 pt sheet stacks from 120 % text. It stacks from about 102 %. Between 102 % and 117 % the pen swatches therefore start below the visible part of the sheet. Part of the wrong figure comes from my own round-2 R1.
  - **S2 (nit):** three line ranges and one scope phrase in the note.
- **Counts:** 0 blockers, 0 majors, 1 minor, 1 nit.

### Checks run

| Check | Result |
| --- | --- |
| Probe A at head (`webkit-landscape`, 100 % text): the `.section` width, font size and threshold, and the controls' rows, at 19 viewports from 320 × 800 to 1366 × 1024, portrait and landscape | Single rows everywhere. Margin +4.25 px at 320 (item 1) |
| Probe B: the Highlighter, Study Tape and Shapes sheets at 100 %, at 320 × 800, 820 × 1180 and 1180 × 820 | See item 1 |
| Probe C: switch points, 100 to 125 % text, at 320 × 800, 820 × 1180 and 1180 × 820 | Stacks from 125 % in the popover, but from 102 % in the 320 sheet (S1) |
| Probe D: head against a runtime no-container mutant, 100 to 120 % at 320 and 120 to 125 % at 1180. The mutant sets `container-type: normal` inline on every container in the sheet, so no `@container` rule can match. That is the look before round 2 (`85428b3`) | Table in S1 |
| Probe E: screenshots, head against the same mutant | 0 px difference at 100 % for the Pen and Study Tape sheets, at 320 × 800 and at 1180 × 820. 185,412 px at 110 % at 320 (S1) |
| Fail-first: a `/tmp` copy built with `@container (max-width: 14.5em)`, then `e2e/v1-layout.spec.ts -g "item 11"` on `webkit-landscape` | Fails with the builder's message (item 1) |
| `e2e/v1-layout.spec.ts` at head, on `webkit-landscape` | 4 passed (1.6 min) |
| Vitest on `src/app/editor/tools/toolsUi.test.tsx`: head and two M-ref mutants | Head: 16 passed. Each mutant fails only the RV-A and RV-B test (item 3) |
| PNG diffs, `f756ceb` against `77533de` | 4 changed, as expected. 53 byte-identical (item 2) |
| Ticket 158 log | 3 runs, each 19 passed, 15 skipped, 0 failed (item 5) |
| The V1 baselines spec at head, direct, on `webkit-slim`, then on `webkit-landscape` | 3 passed (11.0 s). 13 passed, 2 skipped (1.4 min) |
| `git merge-tree` against train-12 `bb9e71b` | Clean (item 6) |
| Prettier `--check` on the 5 changed code files | Clean |

### Issues

#### S1. minor: the 320 pt sheet stacks from about 102 % text, not from 120 % as the comment and the note say

- **File:line:**
  - `src/app/editor/tools/ui/ToolsUi.module.css:127`: the comment says the layout "stacks from 120% at 320 / 125% at 1180 before row overflow".
  - `docs/notes/V1.md:683`: the note says that at 320 pt the sheet stacks "from `120 %` (`11.67 em <= 13.75em`, where row overflow begins)".
- **What is wrong:**
  - **The threshold:** the 320 sheet's `.section` is 238 px wide whatever the text size. Its font is the 17 px body size times the root scale.
  - **Where it matches:** the query matches as soon as 238 px is 13.75 em or less. That happens from 101.8 % root text (238 / 17.34 = 13.73 em at 102 %).
  - **The note's figure:** 11.67 em is the width at 120 %. By then the query has matched for a while.
  - **The 1180 half of both texts is right:** the popover stacks from 125 %, where the row look first overflows.
- **Evidence:** probe D at 320 × 800, Pen sheet. The sheet's visible part ends at y 775, and a swatch is 44 px tall.

  | Root text | Head: pen types / colour tabs | Head: first swatch top | Row look (mutant): pen types / colour tabs | Row look: first swatch top |
  | --- | --- | --- | --- | --- |
  | 100 %, 101 % | row / row | y 647.6–647.7, in view | row / row | the same |
  | 102 % | 2 × 2 grid / column | y 787.8, hidden | row / row | y 647.9, in view |
  | 105 to 115 % | 2 × 2 grid / column | y 788.7–791.8, hidden | row / wrapped 2 + 1 | y 694.4–695.9, in view |
  | 118 %, 120 % | 2 × 2 grid / column | y 792.8–793.4, hidden | row overflows ("Ballpoint" by 2 px) / wrapped 2 + 1 | y 696.4–696.7 |

  - **At 1180 × 820:** head and the mutant are the same at 120 % and 122 %. At 125 % the mutant overflows ("Color-blind safe" by 2 px), and head stacks. That half is correct.
  - **Study Tape at 320:** it also stacks from 102 %, but its first swatch stays in view (y 701.9–705.1, 26 to 29 px to spare).
  - **Shot:** `.shots/V1-review/recheck3-pen-320-110-row-vs-head.png` (110 %). Left: the row look. Middle: head. Right: the diff.
- **What is fine:**
  - The 100 % look is unchanged at every supported width (item 1).
  - Nothing overflows or clips at any scale.
  - At 102–117 % the user reaches the swatches by scrolling the sheet, so nothing is lost. This is not a WCAG failure.
  - The row look is cramped at those sizes: the pen type labels fill their buttons, and the colour tabs wrap unevenly, 2 + 1 (shot). So stacking early is a fair trade-off, if it is made on purpose.
  - The app sets `html { font-size: 100% }` (`src/design/global.css:12–13`) and has no text-size setting of its own. Root text other than 100 % comes only from browser text settings.
- **Where the wrong figure came from:**
  - My round-2 R1 said the 320 rows first overflow at 120 % (11.67 em). Probe D shows the first overflow between 115 % and 118 %.
  - R1 also said 13.75em "works for both widths". I meant that no row overflows before the switch, which holds. I did not say that at 320 the switch comes at 102 %.
  - The coordinator's brief and the builder's text took the figure from there.
- **Why minor:**
  - A shipped code comment and the note state the wrong behaviour. That misleads whoever tunes this threshold next, and this threshold has already caused one major.
  - The UX effect is narrow: only the 320 pt sheet, and only at 102–117 % text.
- **Suggested fix:**
  1. Correct `ToolsUi.module.css:127` and `V1.md:683`:
     - at 320 the sheet stacks from about 102 %;
     - the row look would first overflow there at about 118 %;
     - at 1180 the popover stacks from 125 %.

     Say that the early switch at 320 is accepted on purpose.
  2. Optional, only if the owner wants the swatches in view at 102–117 %: give the narrow sheet its own, lower threshold, for example inside `@media (max-width: 380px)`. The margin there is thin, because the rows first overflow between 115 % and 118 %. It would need its own 101–120 % sweep.

#### S2. nit: three line ranges and one scope phrase in the note

- **The line ranges:**
  - V1.md:684 cites `e2e/v1-layout.spec.ts:55–127, 264–356`. The helper `expectSegmentedButtonsClean` and its doc comment are at `:59–127`; `:55–57` is the end of `setRootFontSize`. The item 11 test is at `:264–373`.
  - V1.md:688 cites `src/app/editor/tools/toolsUi.test.tsx:601–662`. The RV-A and RV-B test is at `:599–660`; `:662` starts the next test.
- **The scope phrase:** V1.md:684 lists the Highlighter tabs with Pen and Study Tape, and limits only Shapes to "where offered on the toolbar". The test checks the Highlighter and Shapes sheets only where the toolbar offers them, which is at 1180 (`e2e/v1-layout.spec.ts:332`). At 320 both sit in More. My probe B found the Highlighter tabs single-row at 320 too, so only the wording is off.
- **Fix:** correct the ranges and the phrase.

### Results by item

1. **R1, the container query: fixed (S1 is about text and the 102–117 % range only).**
   - **Margins at 100 % text (probe A):**

     | Viewport | Host | `.section` width | Margin over 13.75 em (233.75 px) |
     | --- | --- | --- | --- |
     | 320 × 800 (narrow Split View) | sheet | 238 px (14.0 em) | +4.25 px (+0.25 em) |
     | 375, 414 and 506 wide | sheet | 293, 332 and 424 px | +59.25, +98.25 and +190.25 px |
     | 507 to 1366 wide, portrait and landscape, among them 820 × 1180, 1180 × 820, 1024 × 768 and 1366 × 1024 | popover, 320 px wide | 286 px (16.82 em) | +52.25 px |

   - **Is the margin safe? Yes, within the supported widths.**
     - Both widths come from fixed geometry. The sheet's `.section` is the viewport width minus 82 px, and the popover's is always 286 px. Neither depends on content or on text size.
     - At 100 % the query can match only at viewports of 315 px or narrower, below the app's 320 minimum.
     - The 4.25 px at 320 is thin but fixed, and the new 100 % single-row assertion at 320 × 800 guards it.
     - Every control is a single row at all 19 viewports.
     - Probe E: at 100 %, head and the no-container mutant are pixel-identical in the Pen and Study Tape sheets at 320 × 800 and 1180 × 820.
   - **The other tools at 100 % (probe B):**
     - **Highlighter:** single-row tabs, with the margins above. At 320 it is reached through More; at 820 and 1180 it is on the toolbar.
     - **Study Tape:** single-row tabs. At 320 its first swatch sits at y 609.6–653.6, in view.
     - **Shapes:** it uses the compact palette (`ColorPicker.tsx:268–293`): one radiogroup of 6 swatches, with no tabs and no `.section`. So the query cannot reach it. At 320 its swatches wrap 5 + 1, as before this round. The test's truncation-only check for Shapes fits.
   - **Switch points (probes C and D):**
     - **1180 × 820 and 820 × 1180:** single rows up to 120 % (14.02 em, 5.5 px over the threshold), and at 122 % at 1180 × 820 (probe D). Stacked from 125 % (13.46 em), where the row look first overflows. Correct.
     - **320:** stacked from 102 % (S1).
   - **Fail-first: confirmed.**
     - The `/tmp` copy built with the old 14.5em rule fails the item 11 test with "Error: Pen type (100%) @ 320: expected single row, got tops=[Ballpoint@523, Fountain@523, Fineliner@571, Pencil@571]".
     - That is the message the builder quotes (V1.md:685).
     - At head the whole spec passes.
   - **Sweep coverage: confirmed.**
     - The item 11 test (`e2e/v1-layout.spec.ts:264–373`) runs 100, 110, 120, 125, 135, 150 and 200 % text at 1180 × 820 and 320 × 800.
     - At every scale it checks the Pen sheet (truncation, the pen type control and the colour tabs) and the Study Tape sheet (truncation and the colour tabs) for overflow, clipping and overlap.
     - The single-row check applies at 100 % only.
     - The Highlighter tabs (single row) and Shapes (truncation) are checked at 100 % where the toolbar offers them.
   - **Pen swatches above the fold at 100 %: yes.**
     - At 320 × 800 the first swatch row sits at y 647.6–691.6, and the second row ends at y 739.6. The sheet shows y 498–775, so 83.4 px are to spare.
     - In the popover (507 wide and up) the first swatch starts at y 257.5, with at least 235 px to spare.
     - No test asserts this directly. The 100 % single-row assertions hold the geometry that gives it. An optional fold assertion at 320 × 800 would make it explicit.
2. **R2 and R4, the four PNGs: as expected.**
   - **Inventory:**
     - `git diff --stat f756ceb 77533de` on the snapshot folder lists only these four. The other 53 are byte-identical.
     - 57 PNGs: 45 `webkit-landscape`, 4 `webkit-portrait`, 6 `webkit-slim` and 2 `webkit-split`.
     - 3,441,039 bytes in total. The largest is 133,656 bytes, under 250 KB.
   - **The Settings pair, `settings-general-{light,dark}-webkit-slim`:**
     - 25,730 px (light) and 25,718 px (dark) differ, all within x 20–299, y 170–799. y 0–169 is identical.
     - Two Q2b changes that came with train 12 explain all of it. None of the three commits below is in `f756ceb`; all three are in `6f6fd12`.
       - `src/ui/primitives/Forms.module.css:55–67` (`1a3a52f`, `f9d78b7`): at 400 px and narrower, `.segBtn` takes `padding-inline: var(--space-2)`. So the System, Light and Dark track narrows by 24 px; its right edge moves from x 234 to x 210.
       - `src/app/settings/Settings.module.css:320–341` (`a918b77`): under 600 px, `.row` wraps with `gap: var(--space-2)`. Each switch row grows by 4 px, and its switch sits 2 px lower. The Appearance card grows by 4 px, and everything below moves down 4 px.
     - With that shift applied, y 360–795 matches, except the switches. They match once their own extra 2 px is applied.
     - No focus ring and no install coach, in light or in dark.
     - Shots: `recheck3-settings-slim-{light,dark}.png`.
   - **The audio pair, `audio-player-bar-{light,dark}-webkit-landscape`:**
     - In each, 7,024 px differ, all inside one box, x 29–196, y 693–736 (168 × 44 px). That box is the `nen-audio-selector` pill.
     - Inside the box every pixel is now #fcfcfc (light) or #202025 (dark). That is the bar surface around it, sampled on all four sides in both versions.
     - The old pill was #edf0f2 (light) and #2a2a32 (dark), with "Recording 1 · 00:01" on it.
     - Nothing outside the box changed.
     - Trade-off: the baseline no longer shows the selector pill at all. That is the first option R4 offered.
     - Shots: `recheck3-audio-{light,dark}.png`.
3. **R3: fixed.**
   - **At head:** the new test (`toolsUi.test.tsx:599–660`) passes, with all 16 tests in the file.
   - **The mutants,** in a `/tmp` copy of `ColorPicker.tsx`:
     - M-ref-a removes the ref assignment in `selectHex6` (`:238`).
     - M-ref-b sets it to `null`, the builder's variant.
   - **Result:** each mutant fails the new test with "AssertionError: expected '30.8451%' to be '30%'", the RV-A thumb check. The other 15 tests pass.
   - **Restore:** I restored the file and compared it with the worktree copy.
4. **Nits R5 to R8: done.**
   - **R5:** V1.md:624 and :660 now describe the cleared `.targetFrame` tint.
   - **R6:** V1.md:659–663 now count 36 PNGs opened (8 added and 28 modified) and 21 unchanged. `:633` cites `:250–310` with "(expanded in Fix round 3)". The round-3 text has new slips (S2).
   - **R7:** the header (`e2e/v1-visual-baselines.spec.ts:4–14`) points at `npm run e2e:baselines:update`, and "57" appears only at `:12`.
   - **R8:** `useLayoutEffect` at `ColorPicker.tsx:9` and `:207`.
5. **Stability: good.**
   - **Ticket 158** (`~/.local/state/NotEnoughNotes/ci-logs/v1-visual-20261209-211100.log`): 3 consecutive `npm run e2e:baselines -- --workers=2` runs on the 4 WebKit projects. Each gave 19 passed, 15 skipped and 0 failed (47.9 s, 49.2 s and 52.1 s).
   - **My direct runs at head:**
     - `webkit-slim`: 3 passed (11.0 s);
     - `webkit-landscape`: 13 passed, 2 skipped (1.4 min).

     Both exited 0.
6. **Merge check: clean.**
   - `git merge-tree --write-tree refs/heads/Kav-1n/train-12 refs/heads/Kav-1n/v1-visual`, with train-12 at `bb9e71b`, exits 0.
   - It gives tree `0ab5e9f50ecad3f0c926120651e333078eb231f8`.
   - That tree differs from `77533de` only in `src/app/editor/selection/SelectionActionBar.test.tsx`, which is `bb9e71b`'s version.

### Checked and fine

- `c63d782` is a pure merge. V1's own change is `77533de`: the 10 files that R1 to R8 need, and no `src/engine` file.
- At 100 % the Pen and Study Tape sheets look exactly as before round 2, at 320 and at 1180 (probe E, 0 px).
- Prettier is clean on the 5 changed code files.

### Unverified

- **How users reach 102–117 % root text on a real iPad:** Safari's text-size or page-zoom controls, or the Home Screen app. Page zoom may scale the whole layout instead.
- **Scrollbars and safe-area insets in narrow Split View and Slide Over on a real iPad:** I assume they take no width from the sheet, as in the test browser.
- **Stage Manager windows narrower than 320 pt, if any:** at 315 px or narrower, the query matches at 100 %.

### My shots

These are in `.shots/V1-review/`, which is gitignored and not committed:

- `recheck3-pen-320-110-row-vs-head.png`: the Pen sheet at 320 × 800, 110 % text (S1). Left: the no-container mutant (the row look). Middle: head. Right: the diff in red.
- `recheck3-settings-slim-light.png` and `recheck3-settings-slim-dark.png`: `f756ceb`, `77533de` and the diff.
- `recheck3-audio-light.png` and `recheck3-audio-dark.png`: `f756ceb`, `77533de` and the diff, cropped to the audio bar.
