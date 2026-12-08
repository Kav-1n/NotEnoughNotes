VERDICT: PASS (polish re-check)

# U2 independent review: preset slots (one add slot, width badge)

- **Reviewer:** Antigravity, Claude Opus 5.5. This is a different model family from the author (gemini-4-neon), as the owner rule requires. Review ran 2026-12-08, from 09:51 UTC, plus the wait for ticket 115.
- **Change under review:** branch `Kav-1n/u2-presets` at `9dbe0b4`, against base `64d5967`. Seven commits: `4304213`, `f71012d`, `b996590`, `687bb1c`, `9c450ab`, `7613ba7` (a merge of B3) and `9dbe0b4`. E2E port 5908. While this review waited for ticket 115, the author added `e7da91d` (11:08 UTC). It adds `docs/notes/U2.md` and nothing else, and issue 10 reviews it.

**Summary: 0 blockers, 2 majors, 8 minors, 3 nits.**

The core of U2 is right and well built:

- The slot model is a pure function with full tests.
- The bar never shows more than one add slot, and shows none at four presets. Empty slots collapse and leave no gaps.
- The width badge is legible: 10 pt semibold, tabular figures, contrast 4.76:1 to 8.7:1.
- One registered action, `preset.saveCurrent`, replaces the direct `preset.pin:` path.
- A mutation that brings back the old row of `+` slots fails both the unit test and the E2E.

Two problems block a PASS:

1. Saving from More gives no visible confirmation whenever the saved preset (or the duplicate it matches) is not a visible bar slot. More closes, the bar looks the same, and the confirmation exists only in the screen-reader live region. This covers every save at 375 pt, and every save at 661–1365 pt once the bar is full (for example an 11" iPad in landscape with three presets).
2. At 375 pt the More rows show the full spoken label. Every preset row wraps to two lines, the rows run together, and with three presets the add row falls below the fold of the More card.

The note `docs/notes/U2.md` was missing when this review started and arrived in `e7da91d`. It covers what deliverable 6 asks for, but some of its figures are wrong and it claims more than the evidence shows (issue 10). Ticket 115 (stages 7–9 on `9dbe0b4`) passed: 374 tests passed and none failed.

**The sheet is not final.** It shows the real bar at device scale 2, so the owner can see it as work in progress. It must be recaptured after the fixes. Its 375 captures also show a stuck hover state on More, and never show the add row inside More. The before set carries focus rings that U2 did not cause. Its index opens the captures at between about half and twice their real size, unless _Show at 1x CSS size_ is ticked.

## Evidence runs

All runs used `E2E_PORT=5908 E2E_WORKERS=2`, one at a time, against `npm run build:e2e` output of `9dbe0b4`. Logs are in the gitignored `.shots/U2r/`.

| Command                                                                                          | Result                         |
| ------------------------------------------------------------------------------------------------ | ------------------------------ |
| `npx vitest run src/ui/toolbar src/app/editor --maxWorkers=2`                                    | 9 files, 51 tests passed       |
| `npm run typecheck`                                                                              | all 4 projects passed          |
| `npx playwright test e2e/u2-presets.spec.ts --project chromium-landscape --workers=2`            | 2 passed (13.6 s)              |
| `nice -n 10 npx playwright test e2e/u2-presets.spec.ts --project webkit-portrait --workers=2`    | 2 passed (33.1 s)              |
| `npx playwright test e2e/b3-toolbar.spec.ts --project chromium-landscape --workers=2`            | 7 passed (25.2 s)              |
| `npx prettier --check` and `npx eslint --max-warnings 0` on `e2e/u2-presets.spec.ts` (at `9dbe0b4`, run after ticket 115) | both clean |

The last row matters because `e2e/u2-presets.spec.ts` is the only file that changed between `7613ba7` (stages 1–6 of ticket 103) and `9dbe0b4` (`git diff --stat 7613ba7 9dbe0b4`). My typecheck run above covered it too.

**Ticket 103.** Full CI on the sources of `7613ba7`, log `~/.local/state/NotEnoughNotes/ci-logs/u2-presets-20261208-073153.log`:

```
[1/9] format:check   PASS    15.34s
[2/9] lint           PASS    57.46s
[3/9] typecheck      PASS    21.37s
[4/9] tokens:check   PASS     1.05s
[5/9] test:coverage  PASS   197.43s  node: 834 ran · jsdom: 171 ran
[6/9] build          PASS     3.81s  Initial JS (library entry, gzip) 191.7 KB <= 200.0 KB PASS
[7/9] e2e            FAIL  1020.46s  373 passed, 1 failed, 30 skipped
Result: FAILED at stage 7 (e2e) · Total duration: 1316.92s
```

- The one failure is U2's own test: `[webkit-landscape] e2e/u2-presets.spec.ts:63`, at line 91. It expected `p1Box.width >= 44` and received 43.758.
- Cause: the 140 ms entrance `scale()` was still running when `boundingBox()` was read.
- `9dbe0b4` wraps the check in `expect.poll` (`u2-presets.spec.ts:91-98`). The fix is legitimate and does not weaken the assertion: the slot's layout size is a fixed 44×44 (`Toolbar.module.css:407-410`), and only the passing transform shrank the box.

**Ticket 115.** `npm run ci -- --from e2e` on `9dbe0b4`. Stages 7–9 passed: 374 passed, 30 skipped, 0 failed. The details are in the [Ticket 115](#ticket-115) section at the end.

**Bundle.** I built both ends from `git archive` in `/tmp` and ran `npm run build && npm run check:bundle`:

| Measure                         | Base `64d5967`         | Head `9dbe0b4`         | Change                      |
| ------------------------------- | ---------------------- | ---------------------- | --------------------------- |
| Library initial JS (gzip)       | 191.6 KB (175,033 B)   | 191.7 KB (175,110 B)   | **+77 B** (budget +0.5 KB)  |
| Editor chunk (lazy)             | 74.3 KB                | 75.7 KB                | +1,419 B (not initial JS)   |

**Mutation proof.**

- Mutation: in `src/app/editor/tools/presets.ts:209-214`, I replaced the single add entry with one add entry per empty slot (the old row of `+` buttons).
- Unit test: `presets.test.tsx` had 2 failures, for example `overflow k=0 P=0 moreAdds: expected 4 to be 1`.
- E2E: after `npm run build:e2e`, `u2-presets.spec.ts` on chromium had 2 failures (`Expected: 1 Received: 4` at :71 and :206).
- Restore: `git checkout -- src/app/editor/tools/presets.ts`, rebuild, re-run: 2 passed.
- Logs: `.shots/U2r/mut-vitest.log`, `mut-e2e.log`, `restore-e2e.log`.

**B3 drift.** `Kav-1n/b3-tools` is now at `a598a4a`, 117 commits past the base, including the B1p/B5 integration merge.

- `git merge-tree --write-tree HEAD Kav-1n/b3-tools` merges cleanly.
- The only file both sides touch is `src/ui/strings/en.ts`, and it merges cleanly.
- U2 still has to merge B3 again and run one full CI before it merges (spec "Seams").

**Probes.** `.shots/U2r/probe.spec.ts` holds 17 probe tests (chromium-landscape, port 5908). Outputs are in `.shots/U2r/probe-out/`. Issues below cite them by letter (probe A to probe K).

## Issues

### Majors

#### 1. Major: saving from More, or a duplicate in More, gives no visible confirmation

- **File:** `src/app/editor/tools/ui/ToolsOverlay.tsx:146-164`, and its copy at `:250-268`. Also `src/app/editor/tools/store.ts:138-142` and `src/ui/a11y/LiveRegion.tsx:32-41`.
- **What is wrong:** The action gives feedback in only two ways:
  - `flashPresetFeedback(id, 'enter' | 'highlight')`, which styles a slot in the bar;
  - `announce(...)`, which writes to the polite live region. That region is hidden from sight (1×1 px, `clip-path: inset(50%)`).

  So when the saved preset, or the duplicate it matches, is not a rendered bar slot, a sighted student sees nothing: More closes and the bar does not change. This happens:
  - on every save at 375 pt, because all presets live in More there;
  - on every save at 661–1365 pt once P ≥ k. Examples: 1180×820 (an 11" iPad in landscape) with three presets, 776 with two, 661 with one;
  - on a duplicate of a preset that lives in More.

  The student cannot tell whether the tap worked. A second tap produces an "Already saved as preset 4" that is just as invisible.
- **Evidence:**
  - Probe B (`B-1180.json`): after tapping _Save current pen as preset_ in More at 1180 with P=3, the result was `menuOpen: 0` and `feedbackEls: 0`. The only "Saved as preset 4" text is the 1×1 `role=status` div with `clip-path: inset(50%)`. `B-1180-after-60ms.png` and `B-776-after-60ms.png` show an unchanged bar.
  - Probe C (`C-776-dup.json`, `C-776-dup-after-60ms.png`): saving a duplicate of preset 3 at 776 produces only the hidden "Already saved as preset 3".
- **Suggested fix:**
  - Show a toast with the same message: `showToast({ key: 'toolOptions.presetSavedAnnounce', params: { n } })`, and the same for `presetDuplicateAnnounce` (`src/app/status/toasts.ts:73-75`).
  - Do this always (simplest), or only when the target is not rendered in the bar (the toolbar knows this from `overflowFor`).
  - `ToastPill` already announces through the same live region (`src/ui/overlays/ToastPill.tsx:74`), so drop the `announce` call wherever a toast is shown, to avoid announcing twice.
  - Add an E2E check at 375 and at 1180 with P=3 that a visible confirmation appears.

#### 2. Major: at 375 pt the More rows wrap to two lines and run together, and the add row falls below the fold

- **File:** `src/app/editor/toolbarItems.ts:146-159`. The filled item's `label` is the full accessible name, and More renders it as the visible row text. The rendering itself is B3's More menu, unchanged.
- **What is wrong:**
  - B3 showed one-line rows ("Apply preset 1"). U2 shows the full spoken label, for example "Preset 1: Ballpoint, Obsidian, 1.5 points".
  - At 375 every preset row and the _Save current pen as preset_ row wrap to two lines. The spacing between lines equals the spacing between rows (about 22 pt), so the list reads as one block of text.
  - The rows have no ink colour or width badge, so the text is the only cue.
  - With three presets, the add row is below the fold of the More card and needs a scroll.
  - 375 pt is the narrow Split View column a student uses next to lecture slides, and More is the only way to reach presets there.
- **Evidence:**
  - `docs/design/brand/sheets/U2/after/w375-light-p1-more.png`: both rows wrap.
  - `after/w375-light-p3-more.png`: the card ends partway through "Preset 3: Fountain,", and the add row is not visible.
  - Compare `before/w375-light-p3-more.png`, which has one-line rows.
- **Suggested fix:**
  - Give More rows a short visible text and keep the full label as the accessible name. For example: the preset name ("Preset 1" or the user's name) as the main text, "Ballpoint · 1.5" as trailing secondary text, and the slot's ink bar as a leading swatch.
  - Keep the spec's add-row label, but add row separation (padding or a divider) so rows no longer run together.
  - If the add row is still below the fold at P=3, see the question about the More order under [Views on open questions and proposals](#views-on-open-questions-and-proposals).
- **Scope:** a More row has one `label` that is both its visible text and its accessible name (`src/ui/overlays/ContextMenu.tsx:16-23`). The menu also keeps its 256 pt popover width inside the 335 pt sheet at 375 (`src/ui/overlays/Overlays.module.css:143-144`; I measured the card at 256 pt in `after/w375-light-p1-more.png`). Both files are outside U2's allowed paths. Within U2's paths, the only lever is a shorter label, which would also cut what VoiceOver reads. I recommend that the coordinator allow a small `ContextMenu` change: an optional secondary text or accessible name, and full width when the menu is inline in a sheet.

### Minors

#### 3. Minor: keyboard focus falls to `<body>` when the focused slot disappears

- **File:** `src/ui/toolbar/ToolbarCapsule.tsx:277-301`. The roving tabindex does not hand focus on when the focused item unmounts. Related code: `ToolsOverlay.tsx:146-164` (save) and `ToolsOverlay.tsx:288` (`deletePreset`, from the menu item at `:431`).
- **What is wrong:**
  - Enter on the add slot with three presets saves preset 4. The add slot unmounts, and `document.activeElement` becomes `<body>`.
  - _Remove_ from the preset menu, by keyboard or pointer, removes the slot, and focus again falls to `<body>`.
  - A keyboard or Switch Control user loses their place, and the next Tab starts from the top of the page (WCAG 2.4.3).
  - Two related paths work: saving at P=1 keeps focus on the moved add slot, and Escape from the menu returns focus to the preset.
- **Evidence:** probe J (`J-keyboard.json`: `afterEnter.active.tag` is `"BODY"`). Probe K (`K-focus.json`: `afterRemoveClick.tag` and `afterRemoveKeyboard.tag` are both `"BODY"`).
- **Suggested fix:**
  - After a save, focus the new preset slot when it is in the bar, else the previous roving item.
  - After Remove, focus the slot that took its place, else the add slot, else the Pen button.
  - Add a `toBeFocused` E2E check for each case.

#### 4. Minor: with large text, the width badge spills out of the fixed 44 pt ring

- **File:** `src/ui/toolbar/Toolbar.module.css:473-482` (`font-size: 0.625rem`), with the fixed 44 px slot at `:406-411`.
- **What is wrong:**
  - The app has a large-text mode: when the root font size is at least 150%, it sets `data-large-text="true"` (`src/app/layout/widthClass.ts:23-65`). `overflow.ts:149-164` already adapts the toolbar to it.
  - The badge scales with `rem`, but the ring does not.
  - At 200% the badge is 20 px and "16.0" is 43 px wide. The text runs over the bottom and sides of the ring, and the glyph is pushed against the ring's top edge.
- **Evidence:** probe H (`H-1366.json`, `H-1366-200pct-cluster.png`, `H-1180-200pct-cluster.png`).
- **Why minor and not major:** no code in the app sets the root font size (there is no in-app text-size setting yet), and I could not verify that iPadOS Larger Text or Safari text zoom reaches the large-text mode inside the installed PWA. The design docs still expect text to scale (`tokens.md:204`) and layouts to hold at 150% and above (`ia.md:86`, `:199`). If a device check shows the mode is reachable, raise this to major (WCAG 1.4.4).
- **Suggested fix:**
  - Cap the badge size (for example `font-size: min(0.625rem, 12px)`), or add a `:root[data-large-text='true']` rule. That rule could use the 48×44 pill from §1.3, or hide the badge, since the accessible name carries the width.
  - Check 150% as well (unverified).

#### 5. Minor: the dark border override beats the duplicate highlight and both high-contrast rules

- **File:** `Toolbar.module.css:493-504` wins over `:458-463`, `:576-583` and `:604-611`.
- **What is wrong:** The dark override comes in two forms, both with specificity 0,4,0:
  - `:root[data-theme='dark'] .presetSlot:not(.presetSlotSelected)`;
  - its media twin `:root:not([data-theme='light']) …`.

  They beat `.presetSlotHighlight` (0,1,0), the high-contrast media rule `.presetSlot` (0,1,0) and `:root[data-contrast='more'] .presetSlot` (0,3,0). Three results:
  - **(a) Dark theme.** The duplicate highlight on an unselected slot keeps the `#4b4561` ring instead of the accent ring. Fill, halo and pulse still show, so the highlight is weaker but not gone.
  - **(b) Dark theme with Increase Contrast.** Unselected rings and the add well stay `2px #4b4561` instead of `#f5f3fa`. That is about 1.8–1.9:1 against the dark surfaces `#222129` and `#191820`, where about 15:1 was intended.
  - **(c) Light theme with Increase Contrast.** `.presetSlotSelected` gets the same `2px #191820` ring as unselected slots (`:576-579`). Selection then shows only through the `#ebe4fa` fill (about 1.23:1 against white) and the accent glyph colour. That is colour alone (WCAG 1.4.1), in the very mode meant for low vision.
- **Evidence:** probe D (`D-1366-dark.json`: the highlighted, unselected slot has `border: 1px solid rgb(75, 69, 97)`; see also `D-1366-dark-highlight-unselected.png`). Probe E (`E-1366-dark.json`, `E-1366-dark-hc.png`, `E-1366-light-hc.png`).
- **Suggested fix:**
  - Keep the dark override away from highlight and high contrast. For example, use `:not(.presetSlotSelected, .presetSlotHighlight)` and scope the rule to `not (prefers-contrast: more)` and `:root:not([data-contrast='more'])`. Alternatively, restate the high-contrast and highlight rules after it with equal specificity.
  - In high contrast, keep a distinct selected ring (for example `border.accent` at 3 px, or a visible inner ring).

#### 6. Minor: the sheet has capture artefacts and gaps

- **File:** `e2e/u2-sheet.spec.ts:141-162` and `docs/design/brand/sheets/U2/index.html`. Images in `docs/design/brand/sheets/U2/after/` and `before/`.
- **What is wrong:**
  - **(a) Stuck hover, and focus rings in the before set.** The spec opens More with a pointer click and closes it with Escape, but never moves the mouse. Every 375 bar capture after the first (all except `after/w375-light-p0.png`) therefore shows the More button in its hover state, which a student never sees on iPad. The before set has a different artefact, a focus ring (`#7151B8` in light):
    - on More in every 375 bar capture except the two p0 captures;
    - on More in all eight 661 captures;
    - on the close button of the More sheet from p1 on.

    The spec's blur step (`u2-sheet.spec.ts:107-115`) should prevent these rings, so the before set was most likely captured with an earlier version of the spec (unverified). Apart from the More button, the 375 bars of before and after are identical (`before/w375-light-p0.png` and `after/w375-light-p0.png` match pixel for pixel). So the owner sees before/after differences that U2 did not cause.
  - **(b) The add row is never visible in More.** The 375 More captures are clipped to the visible sheet, which ends before the add row at P=3. `after/w375-light-p3-more.png` and `after/w375-light-p4-more.png` are byte-identical, and so is the dark pair. The sheet cannot show the add row leaving More at four presets.
  - **(c) Idle slots only.** No capture shows a selected, focus-visible or disabled (read-only) slot, or the duplicate highlight.
  - **(d) Look-alike pairs.** `w375-light-p1` = `w375-light-p3` and `w375-dark-p0` = `w375-dark-p1` are correctly identical (the presets are in More), but the index has no caption, so they look like duplicates.
  - **(e) The index does not open at real size.** The images have no density descriptor, so `index.html` shows each 2x capture at its pixel width in CSS px, capped by the column (`img { max-width: 100% }`). In a 1440 px browser window (two columns, images at most 662 px wide) that gives these scales against real size:
    - 375 bar about 1.9 times, 375 More about 2.0 times;
    - 661 about 1.15 times, 776 about 0.96 times;
    - 1000 about 0.72 times, 1366 about 0.52 times.

    So the small text at 375 looks bigger than it is, and the 1366 badges look smaller. Real size needs the _Show at 1x CSS size_ toggle.
- **Evidence:**
  - `cmp` on the pairs above.
  - Compare `.shots/U2r/c-375-after-w375-light-p1.png` (More hovered) with `c-375-after-w375-light-p0.png`.
  - `node .shots/U2r/png.cjs diff`: light p0 against p1, p3 and p4 differs only in a 54 pt box around More in the before set (the focus ring), and only in the 44 pt More button in the after set (the hover). `before/w661-light-p0.png` has `rgb(113, 81, 184)` at (945, 76) on the More ring, and `after/w661-light-p0.png` has the glass colour there. The More sheet captures differ from p1 on only in a 54 pt box around the close button.
  - Contact sheets of all 96 PNGs: `.shots/U2r/montage/`.
- **Suggested fix:**
  - Call `page.mouse.move(0, 0)` before each capture, and recapture the before set with the same final spec, so the two sets differ only where U2 changed the bar.
  - At 375, scroll the More card to its end, or capture its full scroll height.
  - Add a state row at 1366 in both themes: selected, focus-visible, read-only and duplicate highlight.
  - Caption the 375 bar captures "presets live in More".
  - Open the index at 1x by default (for example `img.srcset = src + ' 2x'`, or a width of half the natural width), and keep fit-to-width as the option.

#### 7. Minor: geometry of the filled-slot ring

- **File:** `Toolbar.module.css:406-413`, `:366-381`, `:440-445`.
- **What is wrong:**
  - The 1 px ring is drawn on the full 44×44 hit box, and the cluster has no gap. Adjacent rings touch and look like a chain of beads (776 with two presets, 1000 with three, 1366 with four).
  - The 44 pt ring is larger than the 36 pt dashed well beside it, so the add slot reads as a different, smaller control rather than an empty preset.
  - Components §1.3 asks for a 2 px inner gap in the selected state. It is drawn as `box-shadow: inset 0 0 0 2px var(--bg-selected)`, the same colour as the fill, so it is invisible.
- **Evidence:** `after/w776-light-p3.png`, `after/w1000-light-p3.png`, `.shots/U2r/c-1366-l-p3.png`, `probe-out/I-1366-light-selected.png`.
- **Suggested fix:**
  - Draw the ring on an inset circle of about 38–40 pt, the size of the well, and keep the 44 pt hit area.
  - Make the inner gap visible by drawing it in the glass colour.
  - This is a matter of taste, not a contract breach, so confirm with the owner.

#### 8. Minor: E2E and unit-test gaps

- **File:** `e2e/u2-presets.spec.ts`, `src/app/editor/tools/presets.test.tsx`.
- **What is wrong:**
  - **"Apply by key 1" presses no key** (`:131-140`). It reads the shortcut declaration and calls `actions.invoke(...)`. The reason: this branch has no keymap yet. A real "1" with focus on the page does nothing (probe A), and the keymap is B12's commit `5437a8c` on `Kav-1n/b12-gestures`. That is acceptable for now, but the test needs a TODO naming B12, so that it moves to `page.keyboard.press('1')` once B12 merges.
  - **Portrait is never tested.** Test 1 forces 1366×820 (`:66`), so the `webkit-portrait` run never exercises portrait. Nothing covers 820×1180, where k = 2.
  - **The 375 test is thin** (`:191-237`). It covers only 0, 1 and 4 presets: no apply, duplicate, rename or remove through More. The 44×44 check exists only at 1366.
  - **Missing assertions.** Nothing checks visible feedback (issue 1) or focus after save and remove (issue 3). The duplicate case is tested only for a preset that is in the bar.
  - **A test name claims more than it checks.** `presets.test.tsx:255` is named "announces save & duplicate", but it asserts no announcement text, only the feedback kinds `enter` and `highlight` (`:396`, `:406`). Only the E2E checks the announcements (`:84`, `:101`, `:210`). Assert the live-region text in the unit test, or rename it.
  - **What is covered:** the unit test covers every k from 0 to 4 against every P from 0 to 5 (`presets.test.tsx:82-84`), the label builder with default and custom names, palette names and "custom color" (`:136-176`), and the duplicate rules (`:184-250`). The E2E saves one and then up to four presets, with no add row in More at four (`:103-123`). It rejects a duplicate (`:98-101`) and applies by tap (`:125-129`). It also runs Update from current (`:142-147`), Rename (`:149-156`), reorder in Manage presets (`:158-172`) and Remove with the add slot returning (`:174-180`).
- **Evidence:** the lines quoted above, and probe A (`A-keys.json`).
- **Suggested fix:** add a portrait case, a 375 sequence of apply, duplicate and remove, and the checks for issues 1 and 3.

#### 9. Minor: the save logic is duplicated

- **File:** `ToolsOverlay.tsx:146-164` and `:250-268`.
- **What is wrong:** the registered action and the Pen options _Save current_ handler are line-for-line copies (19 lines). Any fix for issues 1 and 3 has to be made twice, and the two will drift apart.
- **Suggested fix:** have `handleSavePreset` call `services.actions.invoke('preset.saveCurrent', { screen: 'editor', source: 'menu' })`, or extract one `savePresetFromCurrent()` and use it in both places.

#### 10. Minor: the hand-off note has wrong figures and claims more than the evidence shows

- **File:** `docs/notes/U2.md`. The author added it in `e7da91d` at 11:08 UTC, after ticket 115 ended, while this review was waiting for that ticket. Until then the note did not exist, and this review rated that a major.
- **What is right:** the note covers every part of deliverable 6 (spec, `task-specs/U2.md:89-90`):
  - the outcome and the slot rules as built;
  - reasons for the badge, the well and the entrance;
  - the sheet files with sizes;
  - commands and results;
  - proposals.

  It also says what changed in `[TOOL-2]`, answers the highlighter question, records the dark ring token, and quotes the stage lines of tickets 103 and 115 correctly.
- **What is wrong:**
  - **Contrast of the selected badge.** The note claims more than 5.1:1 in light and more than 6.9:1 in dark (`notes/U2.md:22`). On the selected fill I measured 4.76:1 in light (`#7151b8` on `#ebe4fa`) and 6.73:1 in dark. Both pass 4.5:1, but the light margin is small, and the note should not hide it.
  - **Bundle baseline.** The note measures against `1eb196b`, a B3 commit from before Stage B, and attributes the +1.2 KB to Stage B by reasoning, not measurement (`notes/U2.md:66-75`). The Seams (`task-specs/U2.md:97-98`) ask for the merge base. My builds of `64d5967` and `9dbe0b4` give +77 B, so the conclusion holds, but the note should carry measured numbers.
  - **Wrong references:**
    - The `[TOOL-2]` change is at `b3-toolbar.spec.ts:224`, not line 168 (`notes/U2.md:47`).
    - The seed change is at `toolsUi.test.tsx:666-673`, not line 640 (`:48`).
    - `b3-toolbar.spec.ts` has 7 tests, all of which passed in my run, not "5/5" (`:97`).
    - The feature table cites `src/ui/toolbar/toolbar.test.tsx` for the badge, the label, `aria-pressed` and 44×44 (`:90`). U2 did not change that file, and it checks none of these.
  - **Claims beyond the evidence:**
    - The outcome reads "Complete", every acceptance box is ticked, and the CI line says "Full CI green" (`:5`, `:124-131`).
    - In fact stages 1–6 ran on `7613ba7` and stages 7–9 on `9dbe0b4`. Ticket 115's own summary reads "PARTIAL - NOT A MERGE PASS", and the note leaves that line out.
    - Together the two runs are fair evidence: the only change between the two commits is the poll in `u2-presets.spec.ts`, which I ran through typecheck, ESLint and Prettier.
    - The note never says that the Seams still require a B3 re-merge (B3 is now at `a598a4a`) and one full CI.
    - It says every PNG was inspected, yet records none of the artefacts in issue 6.
  - **Divergences not flagged:**
    - The ink bar is 14×3, against 10×3 in components §1.2 (`components.md:45`), and the neighbouring tool buttons use 12 px (`src/ui/primitives/Button.module.css:157-162`). The note gives the size but not the divergence.
    - It does not propose the dark ring token for `tokens.md` or §1.3 (nit 12).
- **Suggested fix:**
  - Correct the figures and references above, and use the `64d5967` bundle numbers.
  - Add the work that remains: the B3 re-merge, one full CI, and any issue of this review that the fix round leaves open.

### Nits

#### 11. Nit: the add slot can render without its action

`toolbarItems.ts:160-168`: if `preset.saveCurrent` is not registered yet but `tool.select:pen` is, the add slot still renders with id `preset.saveCurrent`. A tap in that window does nothing, because `EditorScreen` invokes an unknown id. Render the add slot only when `saveAction` exists.

#### 12. Nit: hard-coded sizes, and a token swap the design docs do not record

- `Toolbar.module.css` hard-codes values instead of using tokens: the 36 px well, the 1.5 px dash, the 14×3 ink bar (§1.2 says 10×3, and `ToolButton` uses 12 px), the 140 ms and 260 ms animations, and the 2 px and 3 px paddings.
- The dark ring uses `--glass-rt-border` (`:493-504`) instead of the spec's `border.subtle` (`task-specs/U2.md:58`). The CSS comment gives a good reason: `#322f3f` is invisible on the `#2c273c` glass. The note now records the swap (`notes/U2.md:25`). Record it in `tokens.md` or §1.3 as well, so the next component that puts `border.subtle` on dark glass does not repeat the problem.

#### 13. Nit: interaction details to check on a device

- **Sticky hover (unverified).** Hover styles are not behind `@media (hover: hover)`. On iPad a tapped slot may keep `scale(1.02)` and `bg.hover`, and the add well may keep its accent border, until the next tap elsewhere. This is a project-wide pattern (`Button.module.css` does the same).
- **Tool buttons shift.** The capsule is centred, so saving or removing a preset moves the Pen, Highlighter and Eraser buttons by half a slot (22 pt). The owner asked for the space back, so this is expected, but worth a look at real size.
- **Obsidian ink bar on dark.** The bar is nearly invisible on the dark glass (`after/w1000-dark-p4.png`). The Pen button has the same B3 pattern, and the colour-bar redesign is out of scope. The note raises the same point (`notes/U2.md:122`), and I agree that it belongs to the colour-bar pass.

## Deliverables and acceptance checklist

| #   | Deliverable                                                                                  | Status                       | Evidence                                                                                                                                                                                                                                                             |
| --- | -------------------------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Slot model                                                                                   | Done                         | `presets.ts:186-223`; `toolbarItems.ts:134-170`; `presets.test.tsx:55-134` (every k from 0 to 4 × P from 0 to 5); probe G (P=6: at 1366 the bar shows 4, no add slot, nothing in More; at 776 the bar shows 2, More has presets 3–4 and no add row)          |
| 2   | Add slot: dashed well, registered action, read-only, duplicate, announcements, entrance      | Done, with issue 1           | `ToolsOverlay.tsx:140-165`; `Toolbar.module.css:351-404` and `:454-456` (140 ms entrance), `:506-530` (reduced motion, probe F); the `preset.pin:` branch is removed from `EditorScreen.tsx`; `presets.test.tsx:255` (read-only, feedback kinds); announcements only in E2E `:84`, `:101`, `:210` |
| 3   | Filled slot: glyph, ink bar, width badge, states, label, menu                                | Done, with issues 4, 5 and 7 | `ToolbarCapsule.tsx:153-200`; `presets.ts:115-129`; `src/engine/tools/index.ts:380-404`; `Toolbar.module.css:406-491`; probe J (Shift+F10 opens the menu, Escape returns focus)                                                                                      |
| 4   | E2E `u2-presets.spec.ts`                                                                     | Partly done                  | Green on chromium-landscape and webkit-portrait in my runs, and on all three projects that run it in ticket 115; gaps listed in issue 8 |
| 5   | Real-size sheet                                                                              | Partly done                  | Real bar at device scale 2 (`u2-sheet.spec.ts:81-82`, `:122-138`); 48 before and 48 after PNGs, all under 1 MB (largest about 78 KB), plus `index.html`; artefacts and gaps in issue 6                                                                              |
| 6   | Note `docs/notes/U2.md`                                                                      | Done in `e7da91d`, with issue 10 | Added at 11:08 UTC, after ticket 115 ended. It has every section deliverable 6 lists; its errors and overclaims are in issue 10 |

| Acceptance line                                                                              | Status                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Never more than one add slot; none at four presets; empty slots collapse at every width      | Met. Unit tests for every k × P; E2E `:71`, `:83`, `:111`, `:118-122`, `:206`, `:229`; probe G; mutation proof                                                                                                |
| Width badge on every filled slot, legible, 4.5:1 in both themes; labels as specified         | Met at the default text size: badge 10 pt semibold with tabular figures; light 6.5–7.3:1 (selected 4.76:1); dark 7.6–8.7:1 (selected 6.73:1). Breaks at 200% text (issue 4)                                    |
| Add action registered; duplicate save handled; announcements made                            | Met for screen readers. No visible confirmation when the target is in More (issue 1)                                                                                                                          |
| `u2-presets.spec.ts` green on both projects; sheet before and after, inspected; note written | Partly met: tests green; sheet present but with artefacts (issue 6); note written in `e7da91d`, with errors (issue 10) |
| Full CI green apart from the known WebKit item (log tail in the note); library JS ≤ +0.5 KB  | Met across two partial runs: stages 1–6 in ticket 103 (`7613ba7`) and stages 7–9 in ticket 115 (`9dbe0b4`: 374 passed, 0 failed; see [Ticket 115](#ticket-115)). The note quotes both tails. Bundle +77 B. A full run is still due after the B3 re-merge (Seams) |

**Allowed paths.** `git diff --name-only 64d5967...9dbe0b4` lists 18 files plus 96 PNGs under `docs/design/brand/sheets/U2/`, and `e7da91d` adds `docs/notes/U2.md`. Every one is inside the allowed paths:

| Path                                    | What changed                                                          |
| --------------------------------------- | --------------------------------------------------------------------- |
| `src/app/editor/toolbarItems.ts`        | preset parts                                                          |
| `src/app/editor/EditorScreen.tsx`       | removed the `preset.pin:` branch; passes `presetFeedback` through     |
| `src/ui/toolbar/`                       | `Toolbar.module.css`, `ToolbarCapsule.tsx`, `types.ts`                |
| `src/app/editor/tools/`                 | `index.ts`, `presets.ts`, `presets.test.tsx`, `store.ts`, `toolsUi.test.tsx`, `ui/ToolsOverlay.tsx` |
| `src/engine/tools/index.ts`             | preset `checked` only                                                 |
| `src/ui/strings/en.ts`                  | new `toolOptions.preset*` keys with `// src:` lines, and the new `presetAdd` value |
| `docs/design/components.md`             | §1.3 aria-label example and menu line                                 |
| `e2e/`                                  | `u2-presets.spec.ts`, `u2-sheet.spec.ts`, and one line of `b3-toolbar.spec.ts` |
| `docs/design/brand/sheets/U2/`          | 96 PNGs and `index.html`                                              |
| `docs/notes/U2.md`                      | new, in `e7da91d`                                                     |

Nothing changed in `src/ui/icons/**`, in any other part of `src/engine/**`, or in `src/app/compose.ts`.

**`[TOOL-2]` in `b3-toolbar.spec.ts`.**

- The only change is line 224: `{ name: 'Save current' }` became `{ name: 'Save current', exact: true }`.
- It removes no assertion. It is needed because the new add slot's name, "Save current pen as preset", also contains "Save current".
- The test still saves, reorders and deletes presets, and applies them with keys 1–9. It passed (7 passed) in my run.
- The note says so (`notes/U2.md:47`), though it gives the line as 168 (issue 10).

## Views on open questions and proposals

The note makes two proposals (`notes/U2.md:119-122`). It confirms the highlighter behaviour, and it flags the Obsidian ink bar on dark glass as out of scope. It asks no open questions. Here are my views on both, and on the other questions the spec raises.

- **Should the add slot save the highlighter when the highlighter is the active tool?** It already does, as the note confirms (`notes/U2.md:121`).
  - `buildPresetValueFromCurrent` (B3, unchanged) saves the highlighter's style when the highlighter is active. Otherwise it saves the current pen type, including when the eraser, shapes or lasso is active.
  - I agree with this behaviour. A student who has set up a yellow chisel highlighter and taps the add slot expects that highlighter to be kept.
  - But in exactly that case the label "Save current pen as preset" is wrong, and the note does not mention it.
  - Proposal for the owner: keep the behaviour and make the label follow it. Use "Save current highlighter as preset" while the highlighter is active, and "Save current pen as preset" otherwise. This needs one new `toolOptions.preset*` key and the owner's OK, because the owner chose the label.
- **Obsidian ink bar on dark glass** (the note's second proposal). I agree. The bar is close to invisible there (nit 13), the Pen button has the same problem from B3, and the spec puts the colour-bar redesign out of scope. The coordinator should record it for the colour-bar pass, for example in `docs/KNOWN_ISSUES.md`, so that it is not lost.
- **Dark ring token** (`--glass-rt-border` instead of `border.subtle`). I agree with the change, because `border.subtle` (`#322f3f`) is invisible on the dark glass (`#2c273c`). The note records it (`notes/U2.md:25`). Record it in `tokens.md` or §1.3 as well, and fix the specificity problem (issue 5).
- **The width badge only separates same-pen presets whose widths differ.** Two Ballpoint 1.5 presets in Obsidian and Crimson still differ by colour alone. A student with red–green colour blindness sees two identical slots (only the label and tooltip differ). This is a limit of the amended §1.3, not a U2 defect. It needs an owner decision outside U2's fix round, for example showing the initial of a custom name, or a pattern on the ink bar.
- **Order of the add row in More.** The spec puts presets first, then the add row. At 375 with three presets the add row is below the fold (issue 2). If shorter rows do not fix that, ask the owner whether the add row may lead the presets group in More.

## Checked and fine

- **Slot model.**
  - Correct for every k × P, including P ≥ 5. Presets 5–9 never reach the bar or More, and stay reachable through keys 1–9 and Manage presets.
  - `applyToolbarOrder` does not reorder or hide presets.
- **Add action.**
  - One registered `preset.saveCurrent` (group `presets`, title equal to the label, `plus` icon, disabled while read-only) replaces the `preset.pin:` branch in `EditorScreen`, so More and command search reach it.
  - The add slot in the bar is disabled in read-only notebooks (unit test).
- **Preset numbering and duplicates.**
  - `setPreset` appends, so "Saved as preset {n}" names the right slot.
  - `presetsEqual` (`presets.ts:139-148`) compares tool, colour (case-insensitive), width, stabiliser, and the fountain nib angle (default `auto`).
  - Widths count as equal when they differ by less than 0.01. So 1.5 and 1.50000001 are duplicates, and 1.5 and 2.0 are not.
  - The width picker steps by 0.5, so the 0.01 tolerance and `toFixed(1)` agree.
- **Width badge.**
  - The badge shows the same `toFixed(1)` text as the width picker: 10 pt semibold, tabular figures (`Toolbar.module.css:473-482`).
  - At the default text size it fits inside the 44×44 target, with the 18 pt glyph and the ink bar (every after PNG from 661 to 1366).
  - Measured contrast: light 6.5–7.3:1 (selected 4.76:1); dark 7.6–8.7:1 (selected 6.73:1).
  - The plus glyph reaches at least 3:1, and the dashed border is decorative.
- **Labels.**
  - Examples: "Preset 1: Ballpoint, Obsidian, 1.5 points" and, with a custom name, "Lecture Ink: Fountain, Forest Green, 4.0 points".
  - Labels use palette names, or "custom color", which matches the catalog's US spelling ("Color palette", "Recolor").
  - Labels never say "selected"; tooltips equal the labels.
  - `aria-pressed` is always a boolean, derived from `isPresetActive` (`src/engine/tools/index.ts:380-404`). It is true only while the active tool and its style equal the preset.
- **Keyboard.**
  - The toolbar has a roving tabindex, so it is one Tab stop.
  - ArrowRight reaches the presets and the add slot, with a visible 2 px focus ring.
  - Shift+F10 opens _Update from current_, _Rename_ and _Remove_, and Escape returns focus to the preset (probe J).
- **Motion.**
  - The entrance takes 140 ms and the highlight 260 ms.
  - Under reduced motion both use `animation: none` and no transform (probe F; `Toolbar.module.css:506-530`).
- **Accessibility scan.** axe is clean in light and dark (`u2-presets.spec.ts:183-188` and `:234-236`).
- **Strings and seams.**
  - The only string changes are new `toolOptions.preset*` keys and the new `presetAdd` value, each with a `// src:` line (`en.ts:669-678`).
  - The changed components contain no hard-coded English.
  - Preset icons and tool names come from the data map `PRESET_TOOL_META` (`presets.ts:28`), so B3x (pencil) and B14p (laser) only need to add a mapping.
- **Sheet.**
  - It uses the real app with real CSS and theme tokens, at `deviceScaleFactor: 2` (`u2-sheet.spec.ts:82`). It is opt-in through `NEN_SHEETS=1` (`:81`).
  - It seeds two Ballpoints with different colours and widths (`:38-53`), and has before and after sets with an `index.html`.
  - I viewed all 96 PNGs, through contact sheets in `.shots/U2r/montage/`. Every after PNG from 661 to 1366 shows no stray `+`, and the dashed well reads as "add".
  - The after set matches the slot model at every width: 661 shows one slot, 776 two, 1000 three and 1366 four, and the add slot appears only while P < k. The before set shows B3's row of `+` slots (four at 1366 with no presets).
  - Collapsed slots leave no gaps.
  - Same-pen presets are told apart by the badge (1.5 vs 3.0).
- **Ticket 103 fix.** The `expect.poll` fix in `9dbe0b4` is sound (see Evidence runs), and in ticket 115 the test passed on all three projects that run it.
- **The rest of the note.** What issue 10 does not flag matches the code and the logs:
  - the slot rules (`notes/U2.md:9-15`);
  - the CSS values: 36 px well, 1.5 px dash, 14×3 bar, 0.625rem tabular semibold badge, 140 ms entrance from `scale(0.84)`, 260 ms pulse to `scale(1.06)`, and both off under reduced motion;
  - the five string keys and their `// src:` lines (`en.ts:669-678`);
  - the file list, which matches `git diff --name-status 64d5967...9dbe0b4`;
  - the sheet sizes: 17–78 KB per PNG, about 2.0 MB for the before set and 2.1 MB for the after set;
  - the stage lines quoted from tickets 103 and 115.
- **Hygiene.** No secrets, no files over 1 MB, and no new dependencies, so there are no licences to record.

## Unverified

- **Real iPad:** rendering, Apple Pencil and finger taps, sticky hover after a tap (nit 13), and the 44×44 pt targets on the glass.
- **VoiceOver:**
  - how it speaks the polite "Saved as preset {n}";
  - where the VoiceOver cursor lands when the add slot or a removed slot disappears (issue 3 was measured with DOM focus only);
  - how it reads the More rows.
- **Safari on a device:** WebKit was tested only through Playwright.
- **iPadOS text size:** whether iPadOS Larger Text or Safari text zoom can raise the root font size of the installed PWA to the app's large-text mode (no in-app setting does). Issue 4 was measured at a 200% root size in Chromium; 150% was not probed.

## Ticket 115

`npm run ci -- --from e2e` on `9dbe0b4`. It was queued at 09:33 UTC and ran from 10:42 to about 11:06 UTC. Its sources are the ones under review, because `e7da91d` adds only the note. The log is `~/.local/state/NotEnoughNotes/ci-logs/u2-presets-20261208-093308.log`:

```
[7/9] e2e            PASS   1406.60s  E2E build & Playwright (8 WebKit/Chromium projects)
       projects: webkit-landscape: 105 ran, 11 skipped · webkit-portrait: 102 ran, 14 skipped · chromium-landscape: 114 ran, 2 skipped · webkit-pro13: 12 ran, 1 skipped · webkit-1024: 13 ran, 0 skipped · webkit-split: 12 ran, 1 skipped · webkit-slim: 12 ran, 1 skipped · chromium-desktop: 4 ran, 0 skipped
[8/9] check:deps     PASS     3.55s  Licences, singletons & exclusions
[9/9] audit          PASS     2.30s  Security vulnerability audit
Result: PARTIAL - NOT A MERGE PASS (run full `npm run ci` before merging) · Total duration: 1412.46s
```

- **Playwright:** 374 passed, 30 skipped, 0 failed, none flaky (23.3 min).
- **Classification:** the run is clean, so there is no failure to classify.
  - The test that failed in ticket 103, `u2-presets.spec.ts:63`, passed on webkit-landscape (27.3 s), webkit-portrait (39.8 s) and chromium-landscape (11.6 s). The 375 test (`:191`) passed on all three too.
  - The known WebKit item, `editor-core.spec.ts:7`, passed on webkit-landscape and webkit-portrait (and on chromium-landscape).
- **Audit:** it passed with 4 moderate findings: the `glob` and `minimatch` advisories, which reach the app through `workbox-build` and `vite-plugin-pwa`. They are not U2's, because U2 changes no dependency (neither `package.json` nor the lockfile is in the diff).
- **What it proves:** together with stages 1–6 of ticket 103, every CI stage has now passed on U2's sources (Evidence runs covers the one file that changed in between). It does not replace the full `npm run ci` the Seams require after the B3 re-merge, and the fix round needs that run anyway.

## Re-check (2026-12-08)

**Re-check verdict: FIX NEEDED.** 0 blockers, 0 majors, 4 minors, 5 nits.

- Reviewer: claude-opus-5-5.
- Head: `f40a7a7`. Code is in `1f87848` and `fe9d543`, the sheets in `ed8c198`, the note in `f40a7a7`.
- Contract: `docs/task-specs/reviews/U2-fix.md`.

The fix round lands almost the whole review:
- one add slot;
- visible confirmation off the bar;
- one-line More rows at 375 pt;
- focus hand-off after save and remove;
- 40 pt rings and the badge cap;
- tokens and hover gating.

The three merges are clean, and every gate I ran is green. Four things keep it from PASS:
- **Ruling 5:** on the real iPadOS Increase Contrast path, the dark override still beats the high-contrast ring.
- **Ruling 1:** a save made in Focus Mode gets no toast.
- **Ruling 8:** the 375 pt rename is a prefs write, not a UI action.
- **New:** at large text, every row in the compact More sheet truncates, and at 200% one preset's name disappears.

Each fix is small, about an hour in total, and none of them changes an image on the sheet. **The sheet the owner sees is final** (see Sheets).

### Rulings

| # | Status | Evidence |
|---|---|---|
| Merges, strings | Met | `0aacea4` and `678c035` equal a clean `git merge-tree` replay. `c5a92b2` conflicted only in the `toolbarItems.ts` destructuring and kept both sides (`mounted = true` at :89, and `presetFeedback = null`). My region script finds 0 lost or resurrected lines across 8 files and 3 merges; the B1b region going from 91 to 2 lines is P1 moving those keys. U2's 6 keys sit at `src/ui/strings/editor.ts:212-223`, each with a `// src:` line. `en.ts` loses only B3's old `presetAdd` ("Pin current pen to preset {n}"), and B3's keys stay at `en.ts:465-471`. Catalogue guards 20/20, `strings.test.ts` 7/7. |
| 1 Toast off the bar | Partly met (minor 2) | One `saveCurrentPreset` at `ToolsOverlay.tsx:128-168`. Capacity at `:135-138` comes from `barPresetCapacity` (`presets.ts:136-146`), which uses the toolbar's own row tables. Duplicate: in-bar feedback at `:144-146`, toast at `:147-149`. Save: in-bar feedback at `:157-159`, toast at `:160-162`. The toast path makes no extra announce. E2E: `u2-presets.spec.ts:218-221` and `:239-241` (375 pt); `:349-353` and `:363-364` (1180×820, including a duplicate of a preset that lives in More). My mutation re-run fails as it should (below). Gap: Focus Mode. |
| 2 More rows | Met (see minor 4) | `ariaLabel`, `detail`, `swatch` and `fillWidth` in `ContextMenu.tsx:15-23`, `:46-50`, `:132-137`, `:165`, `:182-226`. MoreMenu (`toMenuItem` at `MoreMenu.tsx:65`) sets `fillWidth` only for the inline compact sheet (`:233`). Rows are 44 to 52 pt (`:213-215`, `:234-236`), and accessible names equal the slot labels. The add row can be reached by scrolling (see the open point below). |
| 3 Focus hand-off | Met | `focusAfterPresetSave` at `ToolsOverlay.tsx:57-89`, `focusAfterPresetRemove` at `:91-115`, `fromBar` at `:249-254`. `toBeFocused` checks at `u2-presets.spec.ts:112`, `:178` and `:186`. The Pen-button fallback has no UI case that can reach it: Remove needs a bar slot, and the slot that moves up or the add slot always takes focus first. |
| 4 Badge cap | Met | `Toolbar.module.css:494-503` sets `min(0.625rem, 12px)`. The E2E box check at 150% and 200% is at `:381-439`. |
| 5 Specificity | Partly met (minor 1) | The highlight is fixed: `:518` and `:526` exclude `.presetSlotHighlight`, E2E at `:446-469`. The HC selected ring is 3 px accent (`:605-610`, `:639-644`). The attribute form is fixed (`:635-648`, E2E at `:471-517`). The media form is not; see minor 1. |
| 6 Sheets | Met (nit 6) | 48 before and 56 after. The mouse is parked before each capture, the 375 More card is scrolled, and the state row exists. `index.html` uses `srcset` 2x (`:147`) and keeps the fit toggle (`:112`, `:202-203`). |
| 7 Ring geometry | Met | `.presetFace` and `.presetAddWell` are 40 px (`--space-10`). The selected gap comes from padding plus `background-clip: content-box` (`:456-462`). No capture shows touching rings. |
| 8 Test gaps | Partly met (minor 3) | TODO(B12) at `:128`. The 820×1180 k = 2 case is at `:317-341` and passes on webkit-portrait. `presets.test.tsx:284` asserts the status text (`:428`, `:440`) and the toast (`:441-452`). Apply (`:253-265`) and duplicate (`:239-241`) go through More. The rename does not go through the UI (`:267-277`). Remove goes through Pen options (`:307-314`). |
| 9 One save | Met | The action (`:243-256`) and `handleSavePreset` (`:341-343`) both call `saveCurrentPreset`. |
| 10 Note | Mostly met (nit 5) | Contrast 4.76 and 6.73 (`U2.md:22`). The bundle is measured against `a8536a2` at both ends. `b3-toolbar.spec.ts:224` (`:48`), `toolsUi.test.tsx:666-673` (`:49`), 7 tests. The `toolbar.test.tsx` citation and "Full CI green" are gone. The `/tmp` worktree is listed (`:152`, `:194`), with failure evidence (`:161-172`) and the open point (`:148`). The coordinator already changed §1.2 to 12×3 in `d42cd70`. |
| 11 Add slot gated | Met | `toolbarItems.ts:143` (`saveAction`), with a unit test. |
| 12 Tokens | Met | Uses `--space-10`, `--space-3`, `--space-0-5`, `--motion-reduced-duration` and `--motion-micro-duration`. The raw 1.5 px dash, 3 px bar and 2 or 3 px borders have no token: `tokens.css` defines no border widths. §1.3 records the dark ring token. |
| 13 Hover | Met | `@media (hover: hover)` at `Toolbar.module.css:383-390` and `:444-449`. |

**ContextMenu is additive.** This holds for every caller except MoreMenu, which opts in.
- The new props are optional and off by default, and `aria-label={undefined}` renders nothing.
- The label and menu classes change only when a row has a `detail` or the menu is both inline and fill-width.
- There is one structural change for existing rows: a shortcut is now wrapped in `.menuItemTrail`, and `.menuItemLead` grows (`flex: 1 1 auto`).
- Only `MoreMenu.tsx:92` and `:139` pass shortcuts. There are no DOM snapshots, and the overlays tests pass. The visible effect is nit 9.

**Allowed paths.** The fix commits touch only allowed paths:
- `src/app/editor/tools/**`, `src/ui/toolbar/**` and `toolbarItems.ts`;
- the named ContextMenu exception;
- `editor.ts` and `en.ts`, per P1;
- components §1.3;
- tests.

### Mutation (ruling 1), re-run by me

1. In `ToolsOverlay.tsx:161` I replaced the off-bar save toast with `announce(t('toolOptions.presetSavedAnnounce', { n: nextNum }))`.
2. I ran `npm run build:e2e`, then `u2-presets` on chromium-landscape.
   - Result: **2 failed, 2 passed (20.3 s)**.
   - The failures are at `:220` and `:352`: `expect(getByTestId('nen-toast-pill')).toBeVisible()`, "element(s) not found".
   - Log: `/tmp/nen-u2r/mut-e2e.log`.
3. I restored the file with `git checkout -- src/app/editor/tools/ui/ToolsOverlay.tsx` and rebuilt `dist-e2e` (`/tmp/nen-u2r/restore-build.log`).
4. Re-run: **4 passed (18.2 s)** (`/tmp/nen-u2r/restore-e2e.log`).

`git status --short` is empty afterwards. I did not re-run the mutations for rulings 3 and 5; for those I rely on the note's evidence (`U2.md:161-172`).

### Commands

Every shell ran `. scripts/env.sh` first, with `E2E_PORT=5908`.

| Command | Result |
|---|---|
| `npm run typecheck` | PASS, 4 projects, 42 s |
| `npm run lint` (`--max-warnings 0`) | PASS, 4 m 46 s |
| Vitest `--maxWorkers=2` on `src/app/editor src/ui/toolbar src/ui/overlays src/ui/strings scripts/catalogue-guards.test.ts` | PASS, 22 files, 223 tests, 55 s |
| `npm run build` and `check:bundle` | PASS. Library initial JS is 188.3 KB gz against 188.0 at `a8536a2`, so +0.3 within the +0.5 limit. Editor chunk 117.0 KB, precache 5.28 MB. |
| `npm run build:e2e` | PASS |
| `u2-presets`, chromium-landscape, `--workers=2` | 4 passed (21.0 s) |
| `u2-presets`, webkit-portrait, `nice -n 10` | 4 passed (1.2 m) |
| `b3-toolbar`, chromium-landscape | 7 passed (34.6 s) |
| `b3-toolbar`, webkit-portrait, `nice -n 10` | 6 passed, 1 failed. The failure is `:429`, "axe passes in light and dark on pen": `settleTransitions` timed out (3 s) at `:423` while the load average was about 48 on 8 cores. Run alone with `--workers=1`, it passed (1.0 m). I count it as a load flake, not U2's. |
| Mutation and restore | As above |
| Probes `.shots/U2r/probe2.spec.ts` (3 passed) and `probe3.spec.ts` (1 passed), chromium-landscape | See the findings and the open point |

Logs are under `/tmp/nen-u2r/`.

### Open point: the add row at 375 pt with three presets

The row can be reached by scrolling the More card, so this is not a finding.
- The card (`.menu.menuFillWidth`) shows 224 pt of an 801 pt list.
- The add row starts 68 pt below the card's bottom edge (row top 835, card bottom 767). About 112 pt of scroll brings it fully into view.
- A Playwright click with auto-scroll and no `force` saved preset 4 and showed the toast.
- Evidence: `.shots/U2r/probe2-out/B-375.json`, `B-375-before-scroll.png`, `B-375-after-scroll.png`.

The row sits mid-list, before the page and zoom rows, so a fling to the end scrolls past it.

### Findings

1. **Minor: the high-contrast ring still loses on the real path (ruling 5).** `src/ui/toolbar/Toolbar.module.css:515-529` against `:601-603`.
   - **What is wrong:**
     - The dark override `:where(...) .presetSlot:not(.presetSlotSelected, .presetSlotHighlight) .presetFace` has specificity (0,3,0) and excludes only `[data-contrast='more']`.
     - The media-form HC rule `.presetSlot .presetFace`, inside `@media (prefers-contrast: more)` (`:582`), has (0,2,0), so the override wins.
     - `applyTheme.ts:7` says the app never sets `data-contrast` (B15 reserves it). So the media form is the path iPadOS Increase Contrast takes.
     - The add well is fine: its HC rule (`:612-614`, (0,2,0)) beats the override's (0,1,0).
   - **Evidence:**
     - With `page.emulateMedia({ colorScheme: 'dark', contrast: 'more' })` and no attributes, idle faces draw 2 px `rgb(75, 69, 97)` (#4b4561) on the island's `rgb(25, 24, 32)`, about 1.95:1. The well draws `rgb(245, 243, 250)`. `data-theme=dark` gives the same result.
     - Light with more contrast is correct, and so is the attribute form.
     - Files: `.shots/U2r/probe2-out/C-contrast.json`, `C-media-dark-more.png` (dim rings next to a bright well) and `C-attr-dark-more.png`.
     - The E2E (`u2-presets.spec.ts:471-517`) sets only the attribute, which is why it passes. My first review asked for both forms (`:171` above).
   - **Suggested fix:**
     - In the `@media (prefers-contrast: more)` block, select idle faces with the same chain: `.presetSlot:not(.presetSlotSelected, .presetSlotHighlight) .presetFace { border-color: var(--glass-hc-border); }`. That is equal specificity and later in the source, so it wins.
     - Add an E2E case that uses `emulateMedia({ colorScheme: 'dark', contrast: 'more' })` with no attribute and expects `rgb(245, 243, 250)`.

2. **Minor: no visible confirmation in Focus Mode (ruling 1).** `ToolsOverlay.tsx:135-138`, `presets.ts:136-146`.
   - **What is wrong:** capacity comes from the viewport and dock only. In Focus Mode no toolbar renders, so a save or a duplicate flashes a slot nobody can see and shows no toast.
     - `preset.saveCurrent` is in the `presets` group. `src/app/editor/tools/settings/index.tsx:47` makes that group eligible for a radial slot.
     - The radial palette stays available in Focus Mode (long-press on the Focus Puck, `components.md:77`).
   - **Evidence:** at 1366×820 with one preset, I ran `view.focusToggle`, then `preset.saveCurrent` with source `radial`. Preset 2 was saved, with 0 toolbars and 0 toasts; only the live region said "Saved as preset 2" (`.shots/U2r/probe2-out/A-focus.json`).
   - **Suggested fix:** return 0 from the capacity while `toolsUiStore.getSnapshot().focusMode` is on, or pass in the toolbar's rendered preset count instead of recomputing it. Add a unit or E2E case.

3. **Minor: the 375 pt rename is not a UI action (ruling 8).** `e2e/u2-presets.spec.ts:267-277`.
   - **What is wrong:**
     - The rename is a direct `prefs.accessor.setPreset(...)` with `name: 'Compact Ink'`.
     - The comment says "via Pen options -> Manage presets", but Manage presets has no rename (`ToolOptionsPopover.tsx:251-290`: Move up, Move down, Remove).
     - More rows have no secondary actions, so "rename through More" cannot be done as the ruling is written.
     - At k = 0 the only UI rename is in Settings (`src/app/editor/tools/settings/index.tsx:326-432`). The slot menu (`ToolsOverlay.tsx:491-500`) needs a bar slot.
   - **Suggested fix:** do the 375 pt rename through Settings, or have the coordinator restate the ruling, and correct the comment.
   - **Product follow-up (not U2's):** a preset that lives in More cannot be updated or renamed from where the student sees it.

4. **Minor, new in this round: large text truncates every compact More row and can hide a preset's name.** `src/ui/overlays/ContextMenu.tsx:198-203`, `Overlays.module.css:282-287`.
   - **What is wrong:**
     - `menuItemLabelTruncate` applies when `item.detail !== undefined || (inline && fillWidth)`. So every row of the compact sheet truncates, not only the preset rows that ruling 2 names.
     - The trail never shrinks (`flex-shrink: 0`, and the detail is `nowrap`), so a long detail squeezes the label to nothing.
   - **Evidence:** measured at 375 pt with three presets and a coarse pointer. Files: `.shots/U2r/probe3-out/D-375-large-text.json` and `D-375-more-{100,150,200}.png`. Figures are scrollWidth/clientWidth in px.

     | Root font size | Truncated labels |
     |---|---|
     | 100% | None |
     | 150% | 4: "Switch back to previous tool" (311/223), "Save current pen as preset" (293/231), Preset 2 (89/49), Preset 3 (89/85) |
     | 200% | 6: the same four plus "Open radial palette" and Preset 1. Preset 2's label is 0 px wide, so only "Highlighter · 16.0" shows. |

   - **Why it matters:** ruling 4 makes 150% and 200% a mode this project checks, and WCAG 1.4.4 asks for no loss of content at 200%. As in my first review, it is unverified whether iPadOS can raise this PWA's root font size.
   - **Suggested fix:**
     - Truncate only rows that have a `detail`.
     - Give the label a minimum width before the detail gives way, for example `min-width: 6ch` on the label, and let `.menuItemTrail` and `.menuItemDetail` shrink and ellipsize.
     - Add a 200% check to the 375 pt test: preset labels wider than 0, and non-preset rows not truncated.

5. **Nit: note residues.**
   - `docs/notes/U2.md:44` gives `docs/task-specs/reviews/U2-fix.md` as the source of `presetMoreDetail`, but the code says `components.md §1.3` (`editor.ts:216`), and §1.3 does not describe More rows. Point the code's `// src:` line at the ruling.
   - `:63` still says "exact match on line 168". The ruling names `:224`; it is `:242` now, after B3-fix4's helper.
   - `:64` and `:80-84` still count 48 after PNGs, 96 in all and 2.1 MB. The fix-round list at `:192-193` is correct.

6. **Nit: captions for look-alike pairs.** `docs/design/brand/sheets/U2/index.html:129-131`, `:174`.
   - Only the 375 captures get "presets live in More".
   - These sets look identical and have no "the rest live in More" caption: 661 p1/p3/p4, 776 p3/p4 and 1000 p3/p4.
   - The fix is HTML only; no PNG changes.

7. **Nit: the dock rule is duplicated.** `presets.ts:137` restates the `width >= 744` rule from `EditorChrome.tsx:220`. If one changes, saves get the wrong feedback, so share one helper. Minor 2 starts from this same recomputation.

8. **Nit: weak reachability check.** At `u2-presets.spec.ts:251-252`, `scrollIntoViewIfNeeded` plus `toBeVisible()` also passes for a row its scroller clips. `toBeInViewport()`, or a check that the row's box sits inside the scroller's box, would prove reachability. Today the real proof is the click at `:218`.

9. **Nit: empty trail on touch.**
   - At `ContextMenu.tsx:208-225`, a shortcut-only row now renders `.menuItemTrail`.
   - On a coarse pointer the shortcut is `display: none` (`Overlays.module.css:302-314`), but the empty trail still takes the 8 px gap of `.menuItem` (`:217`). That is 8 px of label width lost in the compact sheet. Only MoreMenu passes shortcuts.
   - Fix: render the trail only when it holds a detail, or keep the bare shortcut span as before.

### Sheets

**Fit for the owner, and final.** None of the four minors changes a captured image: there are no high-contrast, Focus Mode or large-text captures.

I viewed every PNG: montages of all widths in both themes, the state row, and the 375 More set at full size. I checked:
- the rings sit on 40 pt insets and do not touch;
- there is one dashed well;
- the badges stay inside the rings;
- no stray hover or focus rings;
- selected, focus-visible, highlight and read-only are correct in both themes (the focus ring overlapping its neighbours is normal);
- the 375 More captures are scrolled so the add row shows.

`index.html` opens at 1x (`img.srcset = src + ' 2x'`, `:147`) and offers "Fit to column width". Every PNG is under 100 KB.

- `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/u2-presets/docs/design/brand/sheets/U2/index.html`
- `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/u2-presets/docs/design/brand/sheets/U2/before/` (48 PNGs, from `a8536a2`)
- `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/u2-presets/docs/design/brand/sheets/U2/after/` (56 PNGs, including `state-{selected,focus,highlight,readonly}-{light,dark}.png`)

### Fix list for the next round (about an hour, no recapture)

1. Minor 1: add the high-contrast idle-face rule with equal specificity in the media block, plus an `emulateMedia` E2E.
2. Minor 2: make the capacity 0 in Focus Mode, plus a test.
3. Minor 3: do the 375 pt rename through Settings (or the coordinator restates the ruling), and fix the comment.
4. Minor 4: truncate only rows with a detail, give the label a minimum width, and add a 200% check.
5. Nits 5 to 9 as convenient; 5 and 6 are text-only.

### Unverified

- **Real iPad:**
  - Increase Contrast reaching `prefers-contrast: more` in the installed PWA's WebKit;
  - VoiceOver on the toast and on the More rows;
  - whether any iPadOS setting raises this PWA's root font size.
- **Mutations:** I re-ran only the one for ruling 1; for rulings 3 and 5 I rely on the note (`U2.md:161-172`).

## Re-check 2 (2026-12-08)

**Re-check 2 verdict: PASS.** 0 blockers, 0 majors, 2 minors, 4 nits.

- Reviewer: claude-opus-5-5.
- Head: `c68444f`. Code is in `a1c21c0`, a strict-TS test fix in `0251158`, the note in `c68444f`, all on top of my re-check `877ab5c`.
- Contract: `docs/task-specs/reviews/U2-fix2.md` (in `27fd7ec`).

All nine rulings landed, and every gate and spec I ran is green. The code does what the rulings ask, which I confirmed with probes and two mutations. The two minors are about the large-text work in ruling 4:
- the E2E's check on the preset labels measures the colour swatch, not the name, so it cannot fail;
- at 200%, two of three default names still lose their number ("Prese…").

Neither is a blocker or a major, so both go to `docs/KNOWN_ISSUES.md` with the nits. No PNG changed, and the add slot's label is unchanged.

### Rulings

| # | Status | Evidence |
|---|---|---|
| 1 Media-path high contrast | Met | `Toolbar.module.css:605-607`, inside `@media (prefers-contrast: more)` (`:582`). It has the same specificity (0,3,0) as the dark override (`:516-528`) and comes later, so it wins. The attribute rules are kept (`:621-652`). The E2E at `u2-presets.spec.ts:539-565` removes both attributes, calls `emulateMedia({ colorScheme: 'dark', contrast: 'more' })`, and expects `rgb(245, 243, 250)` on the face and the well. See probe A. |
| 2 Focus Mode capacity | Met | `presets.ts:142-143` returns 0 while `toolsUiStore.getSnapshot().focusMode` is on. The only caller is `ToolsOverlay.tsx:138`. `tools/store.ts` imports only React, the emitter and a type from `@/ui/toolbar` (`:5-7`), so there is no import cycle. Unit test at `presets.test.tsx:457-479`: capacity goes 4, then 0, then 4, and a radial save shows the toast "Saved as preset 2". E2E at `u2-presets.spec.ts:568-598`: one toast pill reading "Saved as preset 3". See probe B and mutation 1. |
| 3 Rename at 375 pt (option A) | Met (nit 4) | The E2E keeps the prefs rename with the TODO(B13) comment and a corrected comment (`u2-presets.spec.ts:334`), then checks the More row. The component test at `presets.test.tsx:512-661` renders the real `ToolbarPresetsSection` and the real `MoreMenu` at `overflowFor(375)` (`:621-626`). It clicks Rename, changes the input, clicks Save (`:645-648`), and asserts the row's text and accessible name. |
| 4 Large text | Met in code. E2E only half effective (minor 1). Residual at 200% (minor 2). | Only rows with a detail truncate (`ContextMenu.tsx:187`, `:206-208`). The lead has a floor of `calc(var(--space-6) + 6ch)` (`Overlays.module.css:259-261`) and the label has `min-width: 6ch` (`:279-284`). The trail and the detail shrink and ellipsize (`:286-292`, `:294-304`). E2E at `u2-presets.spec.ts:265-317`. The unit check at `overlays.test.tsx:840-841` works: mutation 2 fails it. Probe C at 200%: no label without a detail truncates (long ones wrap to 84 px rows), and every row is at least 44 px tall. |
| 5 Note residues | Met | `editor.ts:216` and `U2.md:44` both cite `U2-fix.md` ruling 2. `U2.md:48` and `:63` say line 242. `:64` and `:80-84` give 56 after, 104 in all, 2.7 MB after, 2.0 MB before and a 7.0 KB `index.html`. The tree matches: 48 and 56 PNGs, `du` 2.0M and 2.7M, 7118 bytes. |
| 6 Captions | Met | `index.html:174-183`, HTML only. md5 sums show that the look-alike captures (661 p1, p3 and p4; 776 and 1000 p3 and p4) are byte-identical to each other in both the before and the after set, so a caption that ignores the phase is right. |
| 7 Dock helper | Met | `overflow.ts:15-20` exports `VERTICAL_DOCK_MIN_WIDTH` and `usesVerticalDock`, and `index.ts:10-11` re-exports them. They are used at `EditorChrome.tsx:220` (plus the import at `:20`; nothing else in that file changes) and at `presets.ts:144`. `ToolbarDock` (`prefs.ts:102`) and `DockPosition` (`types.ts:33`) are the same union. |
| 8 Box check | Partly met (nit 3) | `u2-presets.spec.ts:253-263` compares the row with the box of `getByRole('menu')`. That element is the unclipped list, not the scroller. |
| 9 Trail only with a detail | Met | `ContextMenu.tsx:213-232`. Unit test at `overlays.test.tsx:836-838`: two children, and the last one is "S". |

**Unchanged items.**
- `git diff --stat ed8c198 c68444f -- docs/design/brand/sheets/U2/` lists only `index.html`, so 0 PNGs changed.
- The add slot's label is still "Save current pen as preset" (`editor.ts:213`).

**ContextMenu stays additive.** I compared the code with `a8536a2`. A caller that sets none of the new fields gets the same DOM as before:
- empty class names are filtered out;
- `aria-label={undefined}` renders nothing;
- the label span gets no class;
- a shortcut renders as the bare span again.

The only CSS change those callers get is `.menuItemLead { flex: 1 1 auto }`, which has no visible effect. Only MoreMenu passes the new fields (`MoreMenu.tsx:84-92`, with the swatch only when `presetKind` is `'filled'`, and `fillWidth` at `:233`). All six ContextMenu specs I ran pass (see Commands).

### Probes (findings 1, 2 and 4 of the re-check)

The probes are in `/tmp/nen-u2r/probes/r2.spec.ts`, with a copy in `.shots/U2r/r2/`. I ran them on chromium-landscape with 1 worker: 3 passed (21.8 s).

**A, high contrast (1366×820, two presets).** Border of the idle faces in each mode:
- Media dark plus more contrast, no attributes: 2 px `rgb(245, 243, 250)`. The well is the same colour, dashed. This was the re-check's minor 1; it is fixed.
- `data-theme=dark` plus media more contrast: the same.
- Media light plus more contrast: 2 px `rgb(25, 24, 32)`.
- Attribute `data-contrast=more`: 2 px `rgb(245, 243, 250)`.
- Dark without high contrast: 1 px `rgb(75, 69, 97)`, unchanged.
- Preset 1 selected, under high contrast: 3 px accent `rgb(188, 165, 242)`, while preset 2 keeps the high-contrast ring.
- Duplicate highlight, under high contrast: the face keeps the 2 px high-contrast ring, plus its fill and halo, instead of the accent ring.
  - This happens because `.presetSlot .presetFace` (`:601-603`, media form) and `:639-641` (attribute form) restate the border after `.presetSlotHighlight .presetFace` (`:479-484`).
  - The two paths agree, it was the same before this round, and the highlight is still visible. I do not count it as a finding.

Files: `A-contrast.json`, `A1-media-dark-more.png` (bright rings next to a bright dashed well), `A3-media-light-more.png`, `A6-media-dark-more-selected.png`.

**B, Focus Mode (1366×820, one preset).** I turned on `view.focusToggle`, then ran `preset.saveCurrent` from the radial twice.
- While Focus Mode is on, the bar shows 0 slots.
- The first save shows exactly one toast, "Saved as preset 2". The second shows exactly one toast, "Already saved as preset 2", and the preset count stays at 2.
- No slot gets a feedback attribute.
- After leaving Focus Mode, the bar shows 2 filled slots and the add slot.
- File: `B-focus.json`.

**C, large text (375×812, three presets, coarse pointer).** Figures are clientWidth/scrollWidth in px.

| Root font size | Rows without a detail | Preset labels | Detail |
|---|---|---|---|
| 100% | None truncated | 60/60 each | Whole |
| 150% | None truncated; two rows wrap to 63 px | 90/90 each | Ellipsized, for example "Fountain · …" |
| 200% | None truncated; three rows wrap to 84 px | Preset 1 114/114, Preset 2 114/118, Preset 3 114/119 | Ellipsized |

Every row is at least 44 px tall. The re-check's 0 px name is gone. The residual at 200% is minor 2; `C-375-200.png` shows "Preset 1 Fount…" and "Prese… Highli…".

Two more checks, both for the E2E:
- **Ruling 4 E2E.** With the label forced to 0 px at 200% (`collapsedLabel200` in `C-375.json`), the real label is 0 px. The element the E2E measures is still 12 px wide, because it is the swatch (minor 1).
- **Nit 8.** The scroller is `.menu.menuFillWidth`, 226 px tall, from 541 to 767. The `role="menu"` list runs from 426 to 1146.
  - After `scrollIntoViewIfNeeded`, the add row (713 to 757) is inside both.
  - With the card scrolled back to the top, the row (835 to 879) is clipped by the scroller but still inside the list box (nit 3).

Files: `C-375.json` and `C-375-{100,150,200}.png`.

### Mutations, re-run by me

1. **Ruling 2.** I deleted the Focus Mode guard at `presets.ts:143` and ran `presets.test.tsx`.
   - Result: **1 failed, 5 passed**. The failure is at `presets.test.tsx:464`: "expected 4 to be +0".
   - Log: `mut-r2.log`.
2. **Ruling 4.** I put back the old condition at `ContextMenu.tsx:207` (`item.detail !== undefined || (inline && fillWidth)`).
   - `overlays.test.tsx`: **1 failed**, at `:841`. So the unit check works; I had suspected it might not.
   - After `npm run build:e2e`, E2E `u2-presets.spec.ts:197` on chromium-landscape: **1 failed** at `:307` ("Expected: <= 232, Received: 405").
   - This mutation exercises only the half for rows without a detail. The half for preset rows cannot fail (probe C).
   - Logs: `mut-r4-vitest.log`, `mut-r4-e2e.log`.

Each time I restored the file with `git checkout --`. After mutation 2 I rebuilt `dist-e2e` and re-ran `:197`: **1 passed (14.8 s)** (`restore-r4-e2e.log`). `git status --short` is empty afterwards.

### Commands

Every shell ran `. scripts/env.sh` first, with `E2E_PORT=5908` and `E2E_WORKERS=2`. Logs are in `/tmp/nen-u2r/r2/`, copied to `.shots/U2r/r2/`.

| Command | Result |
|---|---|
| `npm run typecheck` | PASS, 4 projects, 30 s |
| `npm run lint` (`--max-warnings 0`) | PASS, 80 s |
| Vitest `--maxWorkers=2` on `src/app/editor src/ui/toolbar src/ui/overlays src/ui/strings scripts/catalogue-guards.test.ts` | PASS, 22 files, 224 tests, 21.6 s |
| `npm run build` and `check:bundle` | PASS. Initial JS 188.3 KB gz against 188.0 at `a8536a2`, so +0.3 within the +0.5 limit. Editor chunk 117.0 KB, precache 5.28 MB. |
| `npm run build:e2e` | PASS |
| `u2-presets`, chromium-landscape | 4 passed (28.2 s) |
| `u2-presets`, webkit-portrait, `nice -n 10` | 4 passed (53.3 s) |
| `b3-toolbar`, chromium-landscape | 7 passed (39.5 s) |
| `b3-toolbar`, webkit-portrait, `nice -n 10` | 7 passed (1.5 m) |
| `b3s-anatomy`, chromium-landscape | 3 passed (41.3 s) |
| `b3s-selection-fix`, chromium-landscape | 21 passed (1.1 m) |
| `b3s-selection`, chromium-landscape | 5 passed (20.4 s) |
| `b3-tools`, chromium-landscape | 5 passed (24.6 s) |
| Probes A, B and C, chromium-landscape, `--workers=1` | 3 passed (21.8 s) |
| Mutations 1 and 2, restore, rebuild and re-run | As above |

The builder ran library-core (18), library-layout (3), u1-a11y-and-shell (13) and b9b-smart-views (2) and reported them green (`U2.md:239-243`). I did not re-run those four.

### Findings

1. **Minor: the ruling 4 E2E's check on preset labels measures the swatch.** `e2e/u2-presets.spec.ts:290-291` and `:304-305`.
   - **What is wrong:**
     - `lead.querySelector('span:last-child')` returns the first span that is the last child of its parent. In a preset row that is `.menuItemSwatch`: the last child of `.menuItemIconWrap`, which comes before the label (`ContextMenu.tsx:192-200`).
     - So "every preset label wider than 0" measures a 12 px bar, and a name squeezed to 0 px still passes.
     - Only the half for rows without a detail (`:307`) checks anything. That is also the only place the builder's mutation failed, although `U2.md:221` says "preset label collapsed".
   - **Evidence:** in probe C, the E2E's pick on all three preset rows is `_menuItemSwatch_*`, 12 px, `isLabel: false`, at 100%, 150% and 200%. With the label forced to 0 px, the pick is still 12 px (`collapsedLabel200`).
   - **Suggested fix:** measure the label itself, with `lead.lastElementChild` or `[class*="menuItemLabelTruncate"]`. For the default names, also assert `scrollWidth <= clientWidth + 1` (see minor 2).

2. **Minor (what is left of the re-check's minor 4): at 200%, two default names lose their number.** `src/ui/overlays/Overlays.module.css:259-261`, `:279-284`, `:286-292`.
   - **What is wrong:**
     - The lead and the trail both shrink, so the lead drops to its floor of `calc(var(--space-6) + 6ch)`.
     - That floor leaves the label 114 px. "Preset 2" needs 118 px and "Preset 3" needs 119 px (about 6.2ch), so both show as "Prese…".
     - The detail is also ellipsized ("Highli…"), so only the icon and the swatch tell those two rows apart. "Preset 1" (112 px) fits.
     - At 150% every name fits, and only the detail gives way, as intended.
   - **Evidence:** probe C, the table above, and `C-375-200.png`.
   - **Why only minor:**
     - Ruling 4 asked for a floor of "about 6ch", so this is inside the contract.
     - The accessible names are whole.
     - It is still unverified whether iPadOS can raise this PWA's root font size.
   - **Suggested fix:**
     - Let the detail give way before the name. For example, give `.menuItemLeadWithDetail` `flex-shrink: 0` with a cap such as `max-width: 70%`, or raise the floor to about 7ch.
     - Then assert in the E2E that the default names do not truncate at 200%.

3. **Nit: the Nit 8 box check cannot fail.** `e2e/u2-presets.spec.ts:253-263`.
   - **What is wrong:**
     - `getByRole('menu', { name: 'More options' })` is `.menuList` (`ContextMenu.tsx:141-148`), the full list, 720 px tall.
     - The element that scrolls is its parent, `.menu.menuFillWidth` (`ContextMenu.tsx:131-137`, `Overlays.module.css:143-146`).
     - A row is always inside its own list, so the check passes even when the row is clipped. `U2.md:209` calls the `role="menu"` element the scroller.
   - **Evidence:** probe C, Nit 8 above.
   - **Suggested fix:** use `await expect(moreAdd).toBeInViewport({ ratio: 1 })`, or take the box of the scrolling parent (`getByRole('menu', ...).locator('..')`).

4. **Nit: the component rename sets the value instead of typing.** `src/app/editor/tools/presets.test.tsx:647`.
   - **What is wrong:** it uses `fireEvent.change`, but the ruling and `U2.md:204` say typing.
   - **Why it matters little:** the test still drives the real Rename, input and Save path, and `@testing-library/user-event` 14.6.14 is already installed.
   - **Suggested fix:** `await userEvent.clear(input)` and `await userEvent.type(input, 'Compact Ink')`.

5. **Nit: two different tests for "has a detail".** `ContextMenu.tsx:187` and `:207` test `item.detail !== undefined`, but `:213` tests whether it is truthy.
   - **What is wrong:** a caller that passes `detail: ''` gets the floor and a truncating label but no trail.
   - **Impact today:** none. MoreMenu always passes a non-empty detail.
   - **Suggested fix:** use one test in all three places.

6. **Nit (process, closed by my runs): the builder's list of ContextMenu specs is incomplete.**
   - **What is wrong:** `U2.md:239-243` omits b3s-anatomy, b3s-selection-fix, b3s-selection and b3-tools, which also open a ContextMenu.
   - **Status:** I ran all four on chromium-landscape and all pass (see Commands). Nothing is left to do.

### Follow-ups for `docs/KNOWN_ISSUES.md`

1. Minor 1: in the ruling 4 E2E, measure the real label, not the swatch.
2. Minor 2: at 200% and 375 pt, keep "Preset N" whole in More by letting the detail give way first, and assert it.
3. Nit 3: replace the box check with `toBeInViewport({ ratio: 1 })` or the scroller's box.
4. Nits 4 and 5: type with `userEvent` in the rename test, and use one "has a detail" test in ContextMenu.
5. Carried from the re-check (product, not U2's): a preset that lives in More cannot be renamed or updated from where the student sees it.
6. Carried, B13: once the `#/settings` routes are registered, do the 375 pt rename through Settings and drop the TODO at `u2-presets.spec.ts:334`.
7. Carried, owner: the add slot's label for a highlighter variant is still the coordinator's question to the owner. I asked for no change.

### Unverified

- **Real iPad:**
  - Increase Contrast reaching `prefers-contrast: more` in the installed PWA's WebKit;
  - VoiceOver on the toast and on the More rows;
  - whether any iPadOS setting raises this PWA's root font size.
- **WebKit:**
  - The probes ran on chromium only. The u2-presets E2E, including the `emulateMedia` and 200% checks, passes on webkit-portrait.
  - The detail text is drawn by `::after` (`Overlays.module.css:306-308`). Whether its ellipsis renders in WebKit is (unverified).

## Polish check (2026-12-08)

**Polish check verdict: FIX NEEDED.** 0 blockers, 1 major, 1 minor, 3 nits.

- Reviewer: claude-opus-5-5.
- Head: `21a9cae`. The code is in `f65e465` (Kavin's answers of 15:19 UTC and the compact More spacing). The merges
  are `b8f6a0d` (train 6 at `8e0b9ed`) and `abd75f0` (integration `0c13940`, docs only); the note is `21a9cae`.
- Baseline: re-check 2's head `c68444f`.

Kavin's three answers are met exactly, both merge resolutions are clean, and every gate and spec I ran is green.
The one major is the spacing change. `.sheetCompact .sheetBody` is a shared rule, so it tightens every compact sheet
in the app, not only More, and every compact sheet body now starts 8 px left of its title. A More-only change that
compacts only the block padding and the gap keeps the fit (probe P5), so the fix is small.

### Kavin's answers

**1. Highlighter label: met.**
- `editor.ts:541` adds `toolOptions.presetAddHighlighter`, "Save current highlighter as preset", inside U2's region
  (`:537-552`).
- `ToolsOverlay.tsx:255-278` registers `preset.saveCurrent` with a `title` getter. While the highlighter is the active
  tool, the getter returns the new string. The effect re-registers when `isHighlighter` changes (deps at `:278`), and
  the registry keeps the object as given (`registry.ts:40`), so the getter stays live.
- The label matches what gets saved: `buildPresetValueFromCurrent` saves the highlighter exactly when it is the active
  tool (`ToolOptionsPopover.tsx:460`).
- Screen readers get the same label. The bar well uses the visible label for both `aria-label` and `title`
  (`ToolbarCapsule.tsx:138-139`, label from `toolbarItems.ts:176`). The More row has no `menuLabel`, so it gets no
  separate `ariaLabel` (`MoreMenu.tsx:84`), and its accessible name is its visible text.
- Tests: `presets.test.tsx:664` switches the tool and checks the title and the well's `aria-label`. The E2E at
  `u2-presets.spec.ts:296-305` checks the More row at 375 pt. Probe P1 reads the new label in More in all six
  highlighter cases.

**2. Add row first at 375 pt: met (nit 3).**
- `orderMorePresets` (`MoreMenu.tsx:99-113`, used at `:121`) moves the add row before the first filled preset. The
  bar order does not change.
- Tests: `presets.test.tsx:869` and the E2E at `u2-presets.spec.ts:259-294`.
- Probe P1 at 375×812, for 0, 1 and 3 presets, both themes and both labels: the add row is the fifth row, after
  Shapes, Text box, Insert image and Switch back to previous tool. It sits fully inside the scroller at scrollTop 0
  (y 723.2 to 767.2, scroller bottom 775).

**3. 40 pt circles and the 2 pt ring gap: unchanged.**
- From `c68444f` to `21a9cae`, `Toolbar.module.css` only gains `.moreStatusRow:empty` (`:559-561`), and
  `Overlays.module.css` only gains the rule in finding 1. No `.presetFace` or `.presetAddWell` rule changed.
- Only the six `after/w375-{light,dark}-p{0,1,3}-more.png` captures changed. No bar capture changed.
- `.shots/U2p/bar-1366-light-highlighter.png` shows the 40 pt preset faces and the dashed add well as before.

### Merges

**`src/ui/strings/editor.ts`: clean.**
- Five regions, each exactly once: B14p `:212-223`, B4 `:224-352`, B6 `:353-382`, B12 `:383-536` and U2 `:537-552`.
  There are no duplicate keys.
- The four train 6 regions are byte-identical to `8e0b9ed`.
- The U2 region holds the six keys from `c68444f` (they were bare lines there) plus the new key at `:541`.

**`src/app/editor/EditorScreen.tsx`: clean.**
- Against `8e0b9ed`, the only differences are U2's earlier changes: the `presetFeedback` selector (`:53`) and its
  prop, the removed `preset.pin:` path and the removed `buildPresetValueFromCurrent` import. Nothing from train 6 was
  dropped. `grep -rn 'preset.pin' src e2e scripts` finds nothing.
- Against `c68444f`, the only differences are train 6's B14p additions: `usePresentStore`, `presenting`, the laser
  icon and ink, the `tool.select:laser` guard and `focusLabel`.
- `git show --remerge-diff b8f6a0d` shows both sides kept in both files. Outside these files, U2's footprint against
  `8e0b9ed` is the expected 24 files.

### Compact More spacing (probes)

The probes are in `/tmp/nen-u2pc/probes/` (`pc.spec.ts` with P1 to P4, and `pc5.spec.ts` with P5), outside the
repo, and write JSON and PNGs to `out/`. On chromium-landscape: 4 passed (17.3 s), then 1 passed (5.3 s).

- **44×44 targets: met.**
  - At 375×812 every More row is 44 px tall and 295 px wide, in 12 cases: light and dark, 0, 1 and 3 presets, Pen and
    Highlighter. The close button is 44×44.
  - At 1180×820 every row is at least 44 px tall and 242 px wide. At 150% and 200% every row is at least 44 px tall.
- **Contrast: unchanged and AA, except the pre-existing case in minor 2.**
  - Light: labels 17.08:1, shortcuts 5.15:1, details 7.34:1, title 17.08:1.
  - Dark: labels 12.95:1, shortcuts 4.87:1, details 7.43:1.
  - The 1180 popover: labels 15.32:1 (light) and 15.34:1 (dark); shortcuts 4.62:1 and 5.77:1.
  - Disabled rows (Redo, Previous page, Next page) measure 3.4:1 and 2.57:1. They use `.menuItem:disabled`
    (`Overlays.module.css:250-251`), and WCAG 1.4.3 exempts inactive controls.
  - `f65e465` changes no colours.
- **Fit at 375 pt: met at 375×812.**
  - The add row is fully in view at scrollTop 0, with 7.8 px to spare. The empty status row is `display: none`.
  - With the old 20 px padding and 16 px gap, the add row does not fit (P5).
  - At 375×744 it needs a short scroll (nit 5).
- **Fit at 1180×820: met, and not affected by `f65e465`.**
  - More is a popover there, not a compact sheet, so the new rule does not apply. The popover is 256×492 at (904, 80)
    and ends at y 572.
  - The list scrolls inside it as before (scrollHeight 742 with 0 presets and 786 with 3, clientHeight 490), because
    of the `60vh` cap at `Popover.tsx:111`.
  - B6's Insert image is a bar item at 1180 (`data-item-id="image"`, 44 px wide), so More has no Insert image row
    there.
  - With 3 presets the add row is in More and fully in view at scrollTop 0.
- **200% text: no regression.**
  - At 375×812 no row leaves the scroller, and no label without a detail truncates.
  - "Save current highlighter as preset" wraps to 63 px at 150% and to 126 px (three lines) at 200%; it does not clip.
  - At 200% the preset names lose their number as before (re-check 2's minor 2): Preset 2 is 114/118 px and Preset 3
    is 114/119 px (clientWidth/scrollWidth).
- **Other compact sheets: changed (finding 1).** P4 opens the Pen options sheet at 375×812.
  - Body padding is 12 px and the gap 12 px. The head keeps 20 px inline padding.
  - The title is at x 41 and the first body child at x 33.
  - With 20 px and 16 px restored through a style tag, both are at x 41. Nothing overflows in either case.

I looked at `.shots/U2p/` (all three), the six recaptured `after/` PNGs, and my probe PNGs: `P1-h812-*`, `P3-375-*-200`
and `P4-375-pen-options-{head,restored}`.

### Findings

#### 1. Major: the tighter body padding applies to every compact sheet, not only More

- **What is wrong:** `f65e465` adds this rule (`src/ui/overlays/Overlays.module.css:88-91`):

  ```css
  .sheetCompact .sheetBody {
    padding: var(--space-3);
    gap: var(--space-3);
  }
  ```

  `Sheet.tsx:71` and `:90-94` put `.sheetCompact` on every sheet in compact mode. The rule therefore reaches every
  compact Popover (`Popover.tsx:188`: tool options and the other bar popovers) and the sheets of other owners:
  - `PageNavigator.tsx:1345`
  - `PaperTemplateSheet.tsx:351`
  - `StorageFullSheet.tsx:34`
  - `GalleryScreen.tsx:338`
  - `SmartViewSheet.tsx:106`
  - `NewNotebookSheet.tsx:79`
  - `OperationSheet.tsx:26`

  In each of them the body inset drops from 20 px to 12 px and the gap from 16 px to 12 px. `.sheetHead` keeps
  `padding-inline: var(--space-5)` (`:57-59`), so every compact body now starts 8 px left of its title.
- **Why major:** this is a change to a shared primitive, outside U2's task and outside Kavin's answers.
  - The brief describes it as a More change, and `U2.md:263` does not say it is global.
  - Other owners' screens and captures change without their owners knowing, and the first priority is UI quality.
- **Evidence:**
  - P4 (Pen options at 375×812): the title is at x 41 and the first body child at x 33. With 20 px and 16 px
    restored, both are at x 41. In `P4-375-pen-options-head.png` the segmented controls sit 8 px out of line with
    "Pen options"; `-restored.png` shows them aligned.
  - P5 (More at 375×812, 3 presets, both labels):
    - 12 px all round (current): the add row is fully in view, and rows are 295 px wide.
    - Old 20/16: the add row is not fully in view.
    - 12 px block padding and gap with `padding-inline: 20px`: the add row is fully in view, and rows are 44 px tall
      and 279 px wide with no wrap.
- **Suggested fix:** scope the rule to More and keep the inline inset.
  - For example, give `Sheet` a `bodyClassName` (or `dense`) prop, pass it only from `MoreMenu.tsx:237-243`, and set
    `padding-block: var(--space-3); gap: var(--space-3)` on that class.
  - Leave `padding-inline: var(--space-5)` so the body lines up with the title.
  - Add an E2E check that a compact sheet other than More keeps its 20 px body padding.
  - If the owner does want a denser body in every compact sheet, get that OK first, change `.sheetHead` to match,
    and recapture the affected owners' sheets.

#### 2. Minor (pre-existing, not a regression): an active More row's shortcut is 4.3:1 in light

- **What is wrong:** an active row uses `--bg-selected` (`.menuItemActive`, `Overlays.module.css:236-240`), but its
  shortcut keeps `--text-tertiary` at caption size (`.menuShortcut`, `:315-320`).
  - P1 measures 4.3:1 in light for Preset 2's shortcut while the highlighter is active and matches Preset 2. Other
    rows measure 5.15:1, and dark measures 4.93:1.
  - The shortcut shows only with a fine pointer (`:323-327`), for example an iPad with a trackpad.
  - `f65e465` changes no colours, and both rules date from `72df4c3`. In More, any pressed item is drawn active
    (`MoreMenu.tsx:90`), and that includes the preset that matches the current tool.
- **Suggested fix (overlays owner):** give `.menuItemActive .menuShortcut` a colour that reaches 4.5:1 on
  `--bg-selected` (for example `--text-secondary`, then measure it), and add a contrast check for the active state.

#### 3. Nit: the add row moves first at every width where presets overflow into More

- `orderMorePresets` (`MoreMenu.tsx:99-113`) does not check the width. I read the code but did not capture it: at
  776 pt with three presets, More would show the add row before Preset 3.
- That matches `docs/design/components.md:54` ("all of them at `375 pt`, or overflow at wider widths") and keeps one
  rule for More, but it is wider than the "at 375 pt" in answer 2.
- **Suggested fix:** confirm with the owner, or say so in `U2.md`.

#### 4. Nit: the recaptured More PNGs no longer show filled presets, and two are stale

- The six `after/w375-{light,dark}-p{0,1,3}-more.png` are byte-identical per theme (md5 `51087007…` light and
  `31665b7d…` dark) and equal to `.shots/U2p/more-375-{light,dark}.png`.
  - The sheet spec scrolls the add row into view, and that row is now fifth, so the p1 and p3 images show no preset
    row.
- `after/w375-{light,dark}-p4-more.png` were not recaptured (last changed in `ed8c198`). They predate train 6's
  Insert image row and the new padding.
- `U2.md:292` says no stale images remain "for answers 1 and 2", which is true only in that narrow sense.
- **Suggested fix:** for p1, p3 and p4, scroll the last preset row into view in `e2e/u2-sheet.spec.ts`. Recapture
  the eight More PNGs after the fix for finding 1.

#### 5. Nit: at 375×744 the add row needs a short scroll

- The fit depends on the height. At 375×744 (an iPad mini in landscape with a narrow Split View, for example), the
  add row ends 22.8 px below the scroller (729.8 against 707).
- The E2E checks only 375×812 (`u2-presets.spec.ts:216`).
- **Suggested fix:** none needed if 812 is the agreed reference; otherwise record it in KNOWN_ISSUES.

### Typecheck answer

`npm run typecheck` does not fail, on `21a9cae` or on `8e0b9ed`.
- It runs a plain `tsc --noEmit -p` on the four projects (`scripts/typecheck.ts:17`), and all four pass on both
  heads.
- The four `src/features/images/codec.ts` errors (`:64`, `:104`, `:105`, `:107`) come only from the builder's
  `check-changed.sh` run (`U2.md:279`).
  - That script runs `tsc --incremental` with build info in `node_modules/.cache/nen-tsc`
    (`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh:37-38`).
  - I could not reproduce the errors with any call: fresh, root `tsconfig.json`, or incremental with a copy of that
    cache.
- `codec.ts`, the tsconfigs, `package.json` and `package-lock.json` are identical between `8e0b9ed` and `21a9cae`.
- The cache file `tsconfig.app.tsbuildinfo` has a hard-link count of 2, so it shares an inode with a file in another
  tree. A cache written by another tree is the likely source **(unverified)**.

### Commands

All runs started with `. scripts/env.sh`. Playwright used `E2E_PORT=5908 E2E_WORKERS=2`, one spec per command. I
used no queue ticket and ran no full CI. Logs are in `/tmp/nen-u2pc/`.

- `npm run typecheck` on `21a9cae`: PASS, all 4 projects, 30 s.
- `npm run typecheck` on an export of `8e0b9ed` (`git archive`, node_modules symlinked): PASS, all 4 projects, 58 s.
- `tsc --noEmit --incremental -p tsconfig.app.json` with a copy of the builder's cache: exit 0.
- `tsc --noEmit -p tsconfig.json`: exit 0.
- `npx prettier --check` on the changed files: clean.
- `npx eslint --max-warnings 0` on the changed TS and TSX files: exit 0.
- `npx vitest run src/app/editor/tools src/ui/toolbar src/ui/overlays src/ui/strings scripts/catalogue-guards.test.ts
  --maxWorkers=2`: 10 files, 90 tests passed (6.8 s).
- `npm run build:e2e`: PASS (11 s).
- Before the first Playwright run, port 5908 was held by a `vite preview --outDir dist-e2e --port 5908` from this
  worktree. It was PID 3003735, started about 15:36 UTC, with its parent shell gone. I stopped it.
- `npx playwright test e2e/u2-presets.spec.ts --project chromium-landscape --workers=2`: 4 passed (19.5 s).
- `nice -n 10 npx playwright test e2e/u2-presets.spec.ts --project webkit-portrait --workers=2`: 4 passed (40.9 s).
- `npx playwright test e2e/b3-toolbar.spec.ts --project chromium-landscape --workers=2`: 7 passed (27.3 s).
- `npm run build`, then `npm run check:bundle`: PASS, the same figures as the builder's.
  - Initial JS 184.8 KB gzip (limit 200).
  - Editor chunk 162.7 KB (limit 250).
  - Precache 5.56 MB (limit 12).
- Probes `pc.spec.ts` and `pc5.spec.ts` on chromium-landscape: 4 passed and 1 passed.
- `git show --remerge-diff b8f6a0d`, `git diff 8e0b9ed 21a9cae` and `git diff c68444f 21a9cae` on both conflict
  files: as described under Merges.
- `git diff --check`: clean.

### Follow-ups for KNOWN_ISSUES

1. Minor 2, overlays owner: an active More row's shortcut is 4.3:1 on `--bg-selected` in light.
2. Nit 3: confirm with the owner that the add row comes first at every width where presets overflow into More.
3. Nit 4: the p1 and p3 More captures show no preset row, and the p4 More captures are stale. Recapture after
   finding 1.
4. Nit 5: at 375×744 the More add row needs a 23 px scroll.
5. Tooling, coordinator: `node_modules/.cache/nen-tsc/*.tsbuildinfo` is hard-linked into another tree. Then
   `check-changed.sh` can report errors that `npm run typecheck` does not, as it did here. Consider a per-worktree
   cache path, or breaking the link before writing.
6. Process, builder: stop any `vite preview` you start by hand; one held port 5908 after the builder finished.
7. Carried from re-check 2: minor 2 (the preset names at 200%) and its other follow-ups.

### Unverified

- **Real iPad:**
  - VoiceOver reading "Save current highlighter as preset" on the bar well and on the More row;
  - the More sheet's height in a real 375 pt Split View.
- **Coverage gaps:**
  - The probes ran on chromium only. The u2-presets E2E passes on webkit-portrait.
  - Other owners' specs were not run against the global padding change: B4's paper template, B13's navigator, the
    gallery and the library sheets. Only b3-toolbar was.
- **Open causes:**
  - What produced the builder's `codec.ts` errors.
  - The 776 pt order in nit 3 comes from reading the code, not from a capture.

## Polish re-check (2026-12-08)

**Polish re-check verdict: PASS.** 0 blockers, 0 majors, 1 minor, 4 nits. All four rulings are met, and Kavin's three
answers still hold. The minor and the nits are follow-ups 1 to 5.

- Reviewer: claude-opus-5-5.
- Head: `7d9cafc` (the builder's polish fix). It sits on my polish check `f969e2b`. The sheet padding baseline is
  re-check 2's head `c68444f`.
- Scope: only what `7d9cafc` changed, checked against the coordinator's four rulings.

`7d9cafc` touches 15 files: `Overlays.module.css`, `Sheet.tsx`, `overlays.test.tsx`, `MoreMenu.tsx`, the two E2E
specs, `docs/notes/U2.md` and eight PNGs. From `c68444f` to `7d9cafc`, `src/ui/overlays/` gains only the dense rule,
the active shortcut rule and the `dense` prop with its test. The fix does what the rulings ask. The minor is that the
dense rule wins by source order alone. One WebKit run had an axe failure that `7d9cafc` did not cause. Probe B1
reproduced it as a test timing race, and the colours pass at rest (see the WebKit section).

### Ruling 1: More-only dense body (finding 1): met

**The shared rule is gone, and only More is dense.**
- `.sheetCompact .sheetBody` is gone. Only `.sheetBody` and `.sheetBodyDense` set the body padding.
  `.sheetBodyDense` (`Overlays.module.css:88-91`) sets `padding-block` and `gap` to `var(--space-3)`. `.sheetBody`
  (`:78-86`) is byte-identical to `c68444f`: `padding: var(--space-5)`, `gap: var(--space-4)`.
- `Sheet.tsx:16-17` adds `dense?: boolean` (default `false` at `:42`). `:112` adds `sheetBodyDense` only when `dense`
  is set.
- `MoreMenu.tsx:243` is the only caller (`grep -rn '\bdense\b' src`). `Popover.tsx:188` renders Pen options as
  `<Sheet … compact>` without `dense`.
- `overlays.test.tsx:844-862` checks that the class is there with `dense` and absent without it.

**More at 375×812, 3 presets (probe R1, chromium, light and dark, Pen and then Highlighter active).**
- Body: classes `_sheetBody_7yzjh_78 _sheetBodyDense_7yzjh_88`, padding 12/20/12/20 px, gap 12 px. The head's
  `padding-inline` is 20 px. The title and the menu card both start at x 41, so the body lines up with the title.
- Add row: "Save current pen as preset" with Pen, "Save current highlighter as preset" with Highlighter. It is the
  fifth row, directly before Presets 1 to 3. In all four cases it spans y 723.2 to 767.2, fully inside the scroller
  (516.6 to 775). That scroller is the menu card (`menu.parentElement`, scrollHeight 1226, clientHeight 256), and its
  scrollTop is 0.
- Rows: all 23 rows are 44 px tall and 279 px wide in all four cases, so none wraps.

**Other compact sheets keep their `c68444f` body (probe R2, 375×812).**

| Sheet | Where | Body classes | Padding | Gap | Title x / first child x |
| --- | --- | --- | --- | --- | --- |
| Pen options, light | toolbar popover as a sheet | `sheetBody` | 20 px each side | 16 px | 41 / 41 |
| Pen options, dark | toolbar popover as a sheet | `sheetBody` | 20 px each side | 16 px | 41 / 41 |
| Paper & template | from More | `sheetBody` | 20 px each side | 16 px | 41 / 41 |
| New notebook | library, outside the editor | `sheetBody` | 20 px each side | 16 px | 41 / 41 |

All four dialogs carry `sheetCompact`. While each was open, the document held no `sheetBodyDense` element.

**Minor 1, precedence: the dense rule wins by source order only.**
- Both selectors are single classes, with specificity (0,1,0). R1's rule list shows only two rules matching the More
  body: `._sheetBody_7yzjh_78` (index 81) and `._sheetBodyDense_7yzjh_88` (index 82), neither inside a media query.
- In `dist-e2e`, each rule appears once, both in `assets/main-BQbZDfxT.css`, and the dense rule comes later (byte
  2117 against 1980).
- This is deterministic today, because Vite keeps one CSS module's rules together and in order. Still, it is source
  order and nothing more: if the rules were swapped, or a later `.sheetBody` padding override were added, More would
  silently lose its compaction.
- Not a broken ruling, because the computed values are right in every case. It is follow-up 1:
  `.sheetBody.sheetBodyDense` (0,2,0) makes the intent explicit.

**Mutant: the Pen options check catches a shared padding change.**
- Setup: an export of `7d9cafc` (`git archive`, `node_modules` symlinked) in `/tmp/nen-u2prc/tree-mut`. I changed
  `Overlays.module.css:79` from `padding: var(--space-5);` to `padding: var(--space-3);`, then ran `npm run build:e2e`.
- Result: the 375 test (`u2-presets.spec.ts:213`) failed at `:359`, the Pen options alignment check, with "Expected:
  <= 1, Received: 8".
- Reverted: the copy is identical to the worktree file again (`diff -q`). The worktree itself was never edited.

**Nit, follow-up 2: the new scrollTop check reads the wrong element.**
- `u2-presets.spec.ts:328` takes `menu.parentElement.parentElement`, which is the sheet body. The element that
  scrolls is `menu.parentElement`. The body never scrolls here, so the `scrollTop` check at `:335` cannot fail.
- Visibility is still guarded twice: by `toBeInViewport({ ratio: 1 })` at `:314`, and on the first pass by the box
  check against `menu.parentElement` at `:281-294`.

### Ruling 2: active shortcut contrast (minor 2): met

- `.menuItemActive .menuShortcut { color: var(--text-secondary); }` (`Overlays.module.css:323-325`, specificity
  (0,2,0)) beats `.menuShortcut`'s `var(--text-tertiary)` (`:315-321`). The `any-pointer: fine` block only sets
  `display`.
- Probe R1 with the Highlighter active (Preset 2 is the active row, because it matches the default highlighter):

| Theme | Shortcut colour | Background (`--bg-selected`) | Ratio |
| --- | --- | --- | --- |
| Light | `rgb(86, 81, 105)` (`#565169`) | `rgb(235, 228, 250)` (`#ebe4fa`) | 6.13:1 |
| Dark | `rgb(190, 184, 207)` (`#beb8cf`) | `rgb(46, 35, 74)` (`#2e234a`) | 7.52:1 |

- Both match the builder's figures. The inactive shortcuts are unchanged at 5.15:1 (light) and 4.87:1 (dark).
- chromium-landscape has no fine pointer, so the shortcut is `display: none` there. I measured its computed colour,
  which does not depend on the pointer query.

### Ruling 3: 375 More captures (nit 4): met

- `u2-sheet.spec.ts:172-187`: for 1, 3 and 4 presets, it scrolls `[role="menuitem"][aria-label^="Preset N"]` into
  view with `block: 'end'`. With 0 presets, it does not scroll.
- `git diff --name-only 7d9cafc^ 7d9cafc` lists eight PNGs, exactly
  `docs/design/brand/sheets/U2/after/w375-{light,dark}-p{0,1,3,4}-more.png`. No other image changed.
- I looked at each of the eight.
  - p0: the add row is the last row in view, and there are no presets.
  - p1: the add row, then Preset 1 (Ballpoint · 1.5).
  - p3: the add row, then Presets 1 to 3.
  - p4: Presets 1 to 4, and no add row, because all four slots are full.
  - In all eight, the card's left edge lines up with the title.
- Nit, follow-up 3: the scroll is a silent no-op if the selector misses (`target?.scrollIntoView?.(…)` at `:185`).
  If a label changed, a recapture would quietly fall back to the p0 framing.

### Ruling 4: one add-row rule (nit 3): met

- `docs/notes/U2.md:311` states one rule: the add row comes first at every width where presets live in More (all of
  them at 375 pt, or the overflow at wider or vertical widths).
- `docs/design/components.md:54` (§1.3, States) says the same: "When presets live in More (all of them at `375 pt`,
  or overflow at wider widths), the *Save current … as preset* row comes first in the presets run before the filled
  presets". The two differ only in the word "vertical", and they do not conflict.
- The code matches the rule. `orderMorePresets` (`MoreMenu.tsx:99-112`) runs on every More tools group
  (`MoreMenu.tsx:121`), with no width condition.

### WebKit axe failure (not caused by `7d9cafc`)

**What happened.**
- The first webkit-portrait run of `u2-presets.spec.ts` had 3 passed and 1 failed. Test `:57` failed at its last axe
  check (`:209`) with `[serious] color-contrast` on the selected preset's width badge
  (`._presetSlotSelected… > ._presetFace…[data-preset-face="true"] > ._presetWidthBadge…`).
- A re-run of that test passed (1.2 m). The last three rounds passed this spec on webkit-portrait, 4 of 4 each.

**Not from `7d9cafc`.** `git diff --stat f969e2b 7d9cafc` shows no change to `Toolbar.module.css`, `src/app/editor`
or `src/ui/strings`. The badge rules (`Toolbar.module.css:494-507`) are as before.

**Cause: a test timing race in WebKit (probe B1).**
- B1 ran on webkit-portrait with 2 presets, the first one applied, and reduced motion on. It switched light, dark,
  light, dark. After each switch it waited with `settleTransitions` and ran axe on the preset slots. Then it waited
  2.5 s and ran axe again.
- After the second switch to dark, the early axe run reproduced the exact violation: `#bca5f2` on `#817797`, 1.95:1.
- At that moment the face's `background-color` was still mid-transition, `rgb(129, 119, 151)`. WebKit already listed
  the face's `CSSTransition`s as `finished`, and `settleTransitions` waits only for `running` ones
  (`e2e/support/media.ts:31`), so it returned at once.
- The badge colour does not transition, but the face background does (`Toolbar.module.css:437-441`; 150 ms under
  reduced motion, `:537-543`). Mid-switch, the badge has the new theme's colour on a partly old background.
- After the 2.5 s wait, all four switches were axe-clean, the computed colours equalled the tokens, and
  `getAnimations()` listed no transitions.

**At rest the badge passes AA (4.5:1 for 10 px text):**

| Theme | Badge (`--text-accent`) | Face (`--bg-selected`) | Ratio |
| --- | --- | --- | --- |
| Light | `#7151b8` | `#ebe4fa` | 4.76:1 |
| Dark | `#bca5f2` | `#2e234a` | 6.73:1 |

This is not a WCAG failure and not a U2 defect. It is a test flake that load makes likely (load average about 34 on
8 cores), and it becomes follow-up 4. The light ratio, 4.76:1, leaves little margin.

### Commands

All runs started with `. scripts/env.sh`. Playwright used `E2E_PORT=5908 E2E_WORKERS=2`, one spec per command,
with no queue ticket and no full CI. Logs are in `/tmp/nen-u2prc/`. Every vite preview was Playwright's own, and
port 5908 was free at the end.

- `npx prettier --check` on the six changed code files: clean. `docs/` is in `.prettierignore`.
- `npx eslint --max-warnings 0` on the five changed TS and TSX files: exit 0.
- `npm run typecheck`: PASS, all 4 projects (38 s).
- `npx vitest run src/ui/overlays src/ui/toolbar src/app/editor/tools --maxWorkers=2`: 6 files, 56 tests passed.
- `npm run build:e2e`: PASS.
- `npx playwright test e2e/u2-presets.spec.ts --project chromium-landscape --workers=2`: 4 passed (20.3 s).
- `nice -n 10 npx playwright test e2e/u2-presets.spec.ts --project webkit-portrait --workers=2`: 3 passed, 1 failed
  (1.1 m). The failure is the axe badge race above.
- The same command with `-g "preset slots collapse"` (test `:57` alone): 1 passed (1.2 m).
- `npx playwright test e2e/b3-toolbar.spec.ts --project chromium-landscape --workers=2`: 7 passed (39.3 s).
- `npm run build`, then `npm run check:bundle`: PASS, the same figures as the builder's.
  - Initial JS 184.8 KB gzip (limit 200).
  - Editor chunk 162.7 KB (limit 250).
  - Precache 5.56 MB (limit 12).
- Probes `rc.spec.ts` (R1, R2) on chromium-landscape: 2 passed.
- Probe `rc2.spec.ts` (B1) on webkit-portrait under `nice -n 10`: 1 passed. It caught the axe violation once in four
  theme switches.
- Mutant 1 (shared `.sheetBody` padding to `var(--space-3)`), `build:e2e` in the export, then the 375 test on
  chromium-landscape: failed at `:359`, as intended. Reverted.
- Mutant 2 (`.sheetBodyDense` `padding-block` to `padding`, so More's body has 12 px inline padding and starts 8 px
  left of its title): the 375 test still passed (14.4 s). Reverted. This is follow-up 5.
- `git diff --check`: clean.

### Follow-ups for KNOWN_ISSUES

1. Minor 1, overlays owner: `.sheetBodyDense` beats `.sheetBody` by source order only. Use
   `.sheetBody.sheetBodyDense`.
2. U2 test: `u2-presets.spec.ts:328` reads the sheet body's `scrollTop`. Read `menu.parentElement` (the menu card)
   instead.
3. U2 test: `u2-sheet.spec.ts:183-185` should fail if the "Preset N" row is missing rather than skip the scroll.
4. Test infra, `e2e/support/media.ts`: `settleTransitions` returns while WebKit still lists finished
   `CSSTransition`s whose end colours are not applied yet, so axe can sample mid-switch colours (probe B1). Wait
   until no transitions are listed, or until the computed colours settle.
5. U2 test: nothing checks More's own inline alignment (mutant 2). Add a title against menu card x check next to the
   Pen options one.
6. Carried from the polish check: nit 5 (at 375×744 the add row needs a 23 px scroll), the `tsbuildinfo` hard-link
   tooling item, and stopping hand-started `vite preview` runs.
7. Carried from re-check 2: minor 2 (the preset names at 200%) and its other follow-ups.

### Unverified

- **Real iPad:**
  - VoiceOver reading the More rows;
  - the dense More sheet in a real 375 pt Split View.
- **Coverage gaps:**
  - Probes R1 and R2 ran on chromium only. The u2-presets E2E passed on webkit-portrait in the re-run.
  - Only three other compact sheets were probed (Pen options, Paper & template, New notebook). The rest share the
    unchanged `.sheetBody` rule and pass no `dense`, so they should match `c68444f`. I did not open them.
  - Probe B1 ran once. That the race is the only cause of the first run's failure is an inference, because the
    first run's trace was cleared by the later runs.
- **Seen, not measured:** in the dark 375 captures, Preset 1's black ink bar is hard to see on the dark sheet. This
  predates `7d9cafc`, and I did not check whether an earlier round logged it.
