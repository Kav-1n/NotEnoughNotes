VERDICT: PASS

# B14p review: presentation mode and laser pointer (independent reviewer)

- **Reviewer:** Antigravity, Claude Opus 5.5. The builder was gemini-4-neon. Date: 2026-12-08, 12:10–13:05 UTC.
- **Reviewed:** `git diff 1d6470d...c78536f` and its log. That is 28 files, +2070/−22, in commits `97e7613`, `0676ba0`,
  `b701b05`, `3c8ed08` (merge), `28a6a38` (globalTimeout) and `c78536f` (note). The integration head `d700294` differs
  from `1d6470d` only in docs.
- **Summary:** Apart from where focus lands after the puck exit (issue 1), the shipped behaviour is right on every
  property I probed, in Chromium and, where no pen input is needed, in WebKit:
  - the laser writes nothing;
  - every exit path brings back the chrome and the last drawing tool;
  - the first pen stroke after the laser is inked from its first sample (Chromium);
  - frame requests stop once the trail fades;
  - unmounting mid-drag leaves nothing running;
  - reduced motion and a 320 pt width work.

  I found no blocker and no major. Seven issues are minor:
  - one is a pre-existing focus-mode accessibility gap that B14p now puts on the presenter's exit path;
  - five are test gaps, including two keyboard `fixme` cases that would fail or pass vacuously once B12 lands;
  - one is a pre-existing ContextMenu accessibility follow-up.

  Five issues are nits. I recommend a short, test-only fix round for issues 2–6. Issue 1 needs a coordinator
  decision, because the fix falls outside B14p's allowed lines.

## `npm run ci`

CI pending (ticket 125). At 13:02 UTC the run had not started: ticket 125 was first in line in the shared queue, with
both slots busy (train 2 since 12:37 UTC, fitnessAppAttempt since 11:13 UTC). A full run takes about 45 minutes on
this server, so the coordinator adds the result and the `git diff --stat <CI head> c78536f -- . ':(exclude)docs'`
check.

Commands I ran myself, in this worktree:

| Command | Result |
|---|---|
| `npx vitest run src/app/editor/present/laserTool.test.ts src/app/editor/present/present.test.tsx src/engine/tools/tools.test.ts src/engine/tools/prefs.test.ts scripts/tokens.test.ts --maxWorkers=2` | 71/71 passed, 5 files |
| `npm run tokens:check` | 294/294 PASSED |
| `npm run build:e2e` | built in 17 s |
| `npm run build`, then `npm run check:bundle` | built in 30 s. Initial JS 194.8 KB, editor chunk 109.6 KB, precache 5.28 MB (225 files): all PASS |
| `E2E_PORT=5919 E2E_WORKERS=2 npx playwright test e2e/b14p-present.spec.ts --project chromium-landscape` | 3 passed, 4 skipped (`fixme`), 19.0 s |
| The same spec with `--project webkit-portrait`, under `nice -n 10` | 3 passed, 4 skipped (`fixme`), 55.1 s |
| My own Playwright probes (`.shots/B14p-review/probe.spec.ts` with a config that reuses `playwright.config.ts`; gitignored, outside every runner's include path, kept for the fix round to lift) on chromium-landscape | Probes A–E passed: A–D in 20.9 s, then E and a second run of C in 22.2 s |
| Probes A, C and F on webkit-portrait, under `nice -n 10` (B and D need Chromium's trusted pen input) | A and C passed in 32.7 s, F in 29.2 s; see P27 and P30 |
| Probes G, H0 and H on chromium-landscape (320×820 and reduced motion) | 3 passed in 11.6 s; see P39 and P40 |
| Probe I on chromium-landscape (axe with the More menu open and the laser row checked, light and dark) | passed in 10.8 s; see P41 |
| My mutation runner: 27 source mutants (M1–M23 and four `b` variants), plus M1c by hand, each restored with `git restore` (worktree clean afterwards) | 26 of the 28 killed. M7 was applied by hand after the runner missed its target. M14 is killed only by Vitest's unhandled-error exit. 1 survivor is a real test gap (M9). 1 is equivalent (M20). Two more manual probes show a weak assertion (P4) and redundant code (P25). |
| jsdom probes (temporary `src/app/editor/present/__probe__*.test.tsx`, deleted) | see P26, P29 and P32 |

## Probe table

| # | Property | Probe (my own) | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | The laser writes nothing to the doc | M1: the laser writes a stroke through `ctx.pages.edit` on pointer-up. M1c (by hand): the same write wrapped in `ctx.history.run` | A test fails | Both killed by laserTool "draws tapered trail…" and by the mounted-engine test (state vectors and update spies). The first test's loop over every forbidden spy ([laserTool.test.ts:177](../../src/app/editor/present/laserTool.test.ts#L177)) also covers `strokeEnd.run`, `wet.*`, `selection.*` and `settings.setStyle` | OK |
| P2 | The laser tests actually reach the tool | M1b: count a global (or throw) on pointer-down | A test fails | Killed by 4 laserTool tests | OK |
| P3 | `recordActiveTool` guard ([settings.ts:247](../../src/engine/tools/settings.ts#L247)) | M2: drop `isTransientToolId(activeId) \|\|` | A test fails | Killed by tools.test "[APP-4] transient tool guard…" and 4 present tests | OK |
| P4 | The mounted-engine test's own `tools.state` assertion | M2, running only `laserTool.test.ts` | The mounted test fails | **6/6 pass.** `device.get('tools.state')` is read before the 150 ms debounce | **DEFECT** (issue 5) |
| P5 | `setActiveAndPrevious` guards | M3: drop the transient early return. M3b: drop the transient `previousId` check | A test fails | Both killed (tools.test) | OK |
| P6 | Stored state from older builds | M4 and M4b: drop the `parseToolsState` `activeId` and `previousId` guards | A test fails | Both killed (prefs.test "[APP-4] parseToolsState…") | OK |
| P7 | `tool.previous` transient case | M5: ignore the transient case in `enabled` and `run`. M5b: in `run` only | A test fails | Both killed (tools.test) | OK |
| P8 | No popover for the checked laser row | M6: drop the `tool.select:laser` exclusion in `EditorScreen.activate` | A test fails | Killed (present "activating a checked laser row…") | OK |
| P9 | No empty options for the laser | M7: `tool.options` and `palette.colors` always enabled | A test fails | Killed (present "enter sets focus…") | OK |
| P10 | Idle stop | M8: the laser always requests another frame | A test fails | Killed (4 laserTool tests) | OK |
| P11 | Exit is idempotent | M9: drop `if (!presentStore.exit()) return;` ([PresentOverlay.tsx:24](../../src/app/editor/present/PresentOverlay.tsx#L24)) | A test fails | **Survived: 6/6 pass** | **DEFECT** (issue 4) |
| P12 | Exit restores the drawing tool | M10 | A test fails | Killed | OK |
| P13 | Focus mode turning off ends the presentation | M11: drop the `toolsUiStore` subscription's exit | A test fails | Killed (3 present tests) | OK |
| P14 | Read-only: no laser | M12: select the laser even when read-only | A test fails | Killed | OK |
| P15 | Unmount exits | M13: the cleanup does not exit | A test fails | Killed | OK |
| P16 | A rejected wake lock is harmless | M14: the rejection is not handled | A test fails | Vitest reports 2 unhandled errors and exits non-zero, though no assertion fails. The real code never rejects ([web.ts:307-334](../../src/platform/web.ts#L307-L334)) | OK |
| P17 | Wake lock released on exit | M15: never release | A test fails | Killed (2 tests) | OK |
| P18 | `EXTRA_MORE` sets `pressed` only where declared | M16: drop the `pressed` spread. M17: set `pressed` on every row | A test fails | Both killed | OK |
| P19 | `onHover(null)` clears the dot | M18 | A test fails | Killed | OK |
| P20 | Reduced motion: the dot clears 400 ms after lift | M19: the linger never clears | A test fails | Killed | OK |
| P21 | Reduced motion draws no trail | M20: the draw branch ignores `reduced` | A test fails | Survived. This mutant is equivalent: under reduced motion no trail point is ever pushed, so the branch is dead | OK |
| P22 | The puck label prop | M21: FocusPuck ignores `label` | A test fails | Killed | OK |
| P23 | Enter selects the laser | M22 | A test fails | Killed (3 tests) | OK |
| P24 | Predicted samples stay out of the trail | M23: push predicted samples | A test fails | Killed | OK |
| P25 | Are PresentOverlay's `engine.subscribe('status'\|'tool')` calls needed? | Remove both ([PresentOverlay.tsx:62-68](../../src/app/editor/present/PresentOverlay.tsx#L62-L68)) and count `actions.changed` per tool switch | A test fails or a state goes stale | All 6 present tests pass. Calls per tool switch drop from 2 to 1 | nit (issue 8) |
| P26 | Focus and announcements around a presentation (jsdom, full `EditorScreen` in StrictMode) | More → Present, then `puck.focus()` and click, then unmount | 1 "on", 1 "off", focus on a toolbar control, nothing on unmount | 1 "Presentation mode on. Toolbar hidden." and 1 "Presentation mode off.", 0 more on unmount. **Focus on `<body>`** | Announcements OK. Focus **DEFECT** (issue 1) |
| P27 | Focus after the puck exit in a real browser (Chromium and WebKit) | Probe A: focus the puck and press Enter, then repeat with a pointer click; read `document.activeElement` | A toolbar control | Before: `BUTTON\|Exit presentation\|nen-focus-puck`. After Enter: **`BODY`**. After click: **`BODY`**. The same in both browsers | **DEFECT** (issue 1) |
| P28 | The first pen stroke after exit and after the laser toggle (Chromium, trusted CDP `pointerType: 'pen'`, samples 14 px apart) | Probe B: control stroke; laser pen stroke while presenting; puck exit and pen stroke; More → Laser pointer and a pen stroke; tap the checked row and a pen stroke. `strokeIds`, `probe()` at the first sample, `contactCount()` | Laser adds 0 strokes; every pen stroke inked from its first sample; 0 contacts | Strokes 1 → 1 (laser) → 2 → 2 (laser) → 3. Every first sample on the `ink` layer, `rgba(25,24,32,255)`. Contacts 0 each time | OK |
| P29 | Switching tools in the middle of a laser drag (jsdom, on-page coordinates, wrapped laser) | Laser down and moves, `selectTool(ballpoint)`, then the tail events (none, move, up, move+up), then two pen strokes | No laser output, no stuck pointer, next strokes commit | The laser got down 1, move 2, up/cancel 1 (`router.endAll()`). The tails wrote 0 strokes. The next two pen strokes committed 1 each | OK |
| P30 | No idle frames (Chromium and WebKit, `requestAnimationFrame` counter in an init script) | Probes C and E: idle editor; presenting with no input; drag; fade; after the fade; mouse hover; after exit; stacks of later requests. Probe F: WebKit's own frame rate | 0 per second once the trail is gone | Chromium: idle editor 0/s. Presenting with no input 0/s. Drag 23–29 frames, fade 19–37 frames, then **0/s**. Mouse hover, then 0/s. After exit 0/s. 3 frames once, about 5 s after entering, came from `Object.request` inside a `new Promise` in the `global` chunk. That is the shared `src/lib/scheduler` enqueue, not the laser. WebKit: headless WebKit runs only 2 frame callbacks per second on this server (probe F), so its drag (2) and fade (1) counts mean little, but after the fade it requests **0** in 1 s and 0 in 2 s more (a live loop would show about 2 and 4), and 0/s after hover and after exit | OK |
| P31 | Leaving the editor in-app in the middle of a laser drag (Chromium) | Probe D: `location.hash = '#/'` with the mouse still down, release in the library, reopen the notebook | No frames, no errors, normal chrome after reopening | Library 0 frames/s after 1.5 s, no page error (the `autoErrorMonitor` fixture). Reopened: no puck, More visible, first pen stroke inked at its first sample, contacts 0 | OK |
| P32 | `engine.destroy()` mid-drag (jsdom) | Destroy while the laser is down | No throw | No throw. `router.destroy` → `deactivate` → `overlay.destroy` cancels the frame, and the linger timer is cleared (code read) | OK |
| P33 | Tokens and contrast | `tokens:check`, `scripts/tokens.test.ts:281-312`, recomputed WCAG ratios of `#F02D22` | ≥ 3:1 on 5 papers | 294/294. Test passes. White 4.11, ivory 3.82, lavender mist 3.72, dark 3.87, OLED 5.10 | OK |
| P34 | Icon | Diff of `Icon.tsx` and `iconography.md`; `lucide-react` 1.88.0 `.d.ts` | Only Lucide `presentation` | Only `Presentation` is added (exported at `.d.ts:19542`). `laser` was already mapped ([Icon.tsx:144](../../src/ui/icons/Icon.tsx#L144)). One iconography row | OK |
| P35 | Allowed paths and named exceptions | `git diff --name-only 1d6470d...HEAD`, then every hunk read | Within the spec | All 28 files allowed. Each exception stays within its stated lines (see "Checked and fine") | OK |
| P36 | Keyboard `fixme` cases would pass once B12 lands | Read against `Kav-1n/b12-gestures` `76abf3d` (not run) | Each would pass | Escape passes. **K never passes** (asserts `aria-current`). **⌘. fails on chromium-landscape** (`Meta+.`; WebKit passes only through its Mac user agent). **4-finger is vacuous** | **DEFECT** (issues 2, 3) |
| P37 | Seams | `git merge-tree --write-tree c78536f` against `Kav-1n/b3x-ink-extras` `5940a1e` and against `Kav-1n/u2-presets` `877ab5c`; read U2's `buildPresetValueFromCurrent` | B3x clean; U2 never saves the laser | B3x merges cleanly. U2 conflicts only in `EditorScreen.tsx` (hook lines) and `Icon.tsx` (import list), both trivial. U2 maps any non-highlighter active id to `penType` | OK |
| P38 | Bundle | My own `npm run build` and `npm run check:bundle` on `c78536f`, against the train-1 CI log on `e32bf77` (`git diff --stat e32bf77 1d6470d -- . ':(exclude)docs'` is empty) | Initial ≤ +1.0 KB gz over the merge base (`_feature-common.md:44`) | Initial 194.8 KB, **+0.9 KB** over 193.9. Editor 109.6 KB, +1.6 KB over 108.0 (limit 250). Precache 5.28 MB, +0.01 MB. The same figures as the builder's note | OK, close to the cap (issue 11) |
| P39 | Slide Over width (320×820, Chromium) | Probe G: More → Present, measure the puck, laser drag, exit | Present reachable; puck at least 44×44 and on screen; trail drawn; nothing written; chrome back | The Present row is reachable (the overflow menu scrolls; the row is 44 px high). Puck 44×44 at (20, 752), inside the viewport. 776 red pixels at the tip while down. 0 strokes. After the puck exit the toolbar is back | OK |
| P40 | Reduced motion in a real browser (Chromium, `emulateMedia`) | Probe H0 (control) and probe H: drag, then sample red overlay pixels at the tip and at 60 % along the path; sample the tip again about 150 ms and 650 ms after lift | Control shows a trail. Reduced motion: dot only, kept after lift, gone after 400 ms | Control: tip 768, path 157, then fading (721 at about 150 ms). Reduced motion: tip 648, **path 0**; 648 at about 150 ms after lift, **0** at about 650 ms | OK |
| P41 | axe on the new More rows (the builder's axe runs keep the menu closed) | Probe I: More → Laser pointer, reopen More, run the repo's `expectNoAxeViolations` (WCAG 2.2 AA tags) in light, then in dark | No violations | No violations in either scheme. The laser row carries the `menuItemActive` class. Its shortcut text is hidden in this touch project, because `.menuShortcut` shows only under `(any-pointer: fine)` ([Overlays.module.css:253-265](../../src/ui/overlays/Overlays.module.css#L253-L265)) | OK |

## Issues (most severe first)

### 1. [minor] [a11y] Focus drops to `<body>` when the presentation ends from the puck

- **Where:**
  - [EditorChrome.tsx:234-250](../../src/ui/toolbar/EditorChrome.tsx#L234-L250): in focus mode the chrome renders only
    `FocusPuck`.
  - [EditorScreen.tsx:315-320](../../src/app/editor/EditorScreen.tsx#L315-L320): the puck's `onExitFocus` runs
    `view.focusToggle`.
- **What is wrong:**
  - When `focusMode` turns false, the focused puck unmounts and the toolbar mounts, but nothing moves focus to it.
  - A presenter on a Magic Keyboard or Full Keyboard Access lands at the top of the document. VoiceOver's position is
    undefined. This falls under WCAG 2.2 SC 2.4.3, Focus Order.
  - The behaviour pre-dates B14p (B3's focus mode), but B14p makes the puck the presenter's main exit. The spec allows
    only one optional prop in `EditorChrome.tsx`, so the fix is outside B14p's lines.
- **Evidence:**
  - Playwright probe A, in Chromium and in WebKit: `BUTTON|Exit presentation|nen-focus-puck` before, then `BODY` after
    Enter and `BODY` after a click.
  - jsdom PROBE-A on the full `EditorScreen`: `document.activeElement === document.body` after the puck click.
  - `FocusPuck.tsx` and `EditorChrome.tsx` contain no `.focus()` call.
- **Suggested fix:**
  - In `EditorChrome`, record whether the puck held focus when `focusMode` flips to false.
  - In a `useLayoutEffect` on `focusMode`, focus the toolbar's Focus toggle once the toolbar has mounted, or More if
    Focus is in the overflow.
  - Assert `document.activeElement` in `present.test.tsx` and in the e2e exit test.
  - The coordinator decides: either grant B14p's fix round a small `EditorChrome.tsx` exception, or file this for the
    focus-mode owner.

### 2. [minor] [test] The `K` fixme can never pass, and its second press asserts nothing

- **Where:** [b14p-present.spec.ts:275-284](../../e2e/b14p-present.spec.ts#L275-L284).
- **What is wrong:**
  - The case expects `aria-current="true"` on the "Laser pointer" menuitem. The More menu never renders that attribute:
    - [MoreMenu.tsx:81](../../src/ui/toolbar/MoreMenu.tsx#L81) maps `pressed` to `active`;
    - [ContextMenu.tsx:161](../../src/ui/overlays/ContextMenu.tsx#L161) renders `active` only as the
      `menuItemActive` class.
  - So once B12's keymap dispatches `tool.select:laser` and the `fixme` is lifted, the case fails.
  - The second `k` press (line 283) has no expectation, so the toggle back is untested.
- **Evidence:** No `aria-current` or `aria-checked` is set anywhere in `src/ui/overlays/ContextMenu.tsx` or
  `src/ui/toolbar/MoreMenu.tsx`.
- **Suggested fix:**
  - Assert the tool via `__nen.editor.snapshot('tool').activeId`: `'laser'` after the first K, the previous tool after
    the second.
  - Or switch to `menuitemcheckbox` with `aria-checked` after issue 7.

### 3. [minor] [test] The ⌘. fixme presses `Meta+.`, which B12 ignores on chromium-landscape; the 4-finger fixme is an empty stub

- **Where:**
  - ⌘. case: [b14p-present.spec.ts:291](../../e2e/b14p-present.spec.ts#L291).
  - 4-finger case: [b14p-present.spec.ts:304-311](../../e2e/b14p-present.spec.ts#L304-L311).
- **What is wrong:**
  - **⌘.:** B12 (`Kav-1n/b12-gestures` `76abf3d`) takes the platform from the browser (`detectKeymapPlatform`,
    `src/app/keyboard/lazyKeymap.ts:113`, which looks for Mac, iPhone, iPad or iPod in `navigator.platform` and the
    user agent).
    - Playwright's Chromium reports Linux, so B12 picks `other`. There `mod` is Ctrl without Meta, and a key with Meta
      down but no `mod` matches nothing (`src/app/keyboard/keymap.ts:255-257`).
    - So on chromium-landscape `Meta+.` never reaches `view.focusToggle` (`mod+.`,
      [ToolsOverlay.tsx:123](../../src/app/editor/tools/ui/ToolsOverlay.tsx#L123)), and the case fails.
    - It passes on the WebKit projects only because Playwright's WebKit reports a Mac user agent.
  - **4-finger:** the case enters presentation and stops. It has no tap and no exit assertion, so it would pass
    vacuously.
  - **Escape** (lines 295-302) is right. B12's Escape chain ends in `view.focusToggle` while it is checked, and
    B14p's `toolsUiStore` subscription ends the presentation.
- **Evidence:**
  - B12 code read (not run).
  - A short Playwright script (`.shots/B14p-review/ua.mjs`, gitignored) read each browser's values. Chromium:
    `Linux x86_64` with an `X11; Linux x86_64` user agent, so `other`. WebKit: `Linux x86_64` with a
    `Macintosh; Intel Mac OS X 10_15_7` user agent, so `apple`.
  - The 4-finger body (lines 307-310) has no tap.
- **Suggested fix:**
  - Press the command key the way B12's own e2e does. `keymapMod(page)` (`e2e/gestures-keyboard.spec.ts:115-122` on
    `Kav-1n/b12-gestures`) returns `Meta` when the keymap's platform is `apple` and `Control` otherwise.
  - `ControlOrMeta+.` is not enough: on a Linux host it is Control in every browser, which the WebKit projects
    (`apple`) ignore.
  - Write the 4-finger case with `fingerTap(target, [4 points])` from `e2e/support/fingers.ts`. Assert that the puck
    is gone and the previous tool is back.

### 4. [minor] [test] Exit idempotence is untested (mutant M9 survives)

- **Where:**
  - The guard: [PresentOverlay.tsx:24](../../src/app/editor/present/PresentOverlay.tsx#L24).
  - The cleanup: [PresentOverlay.tsx:105-106](../../src/app/editor/present/PresentOverlay.tsx#L105-L106).
  - The tests: [present.test.tsx:142-303](../../src/app/editor/present/present.test.tsx#L142-L303).
- **What is wrong:**
  - Without the `if (!presentStore.exit()) return;` guard, the unmount cleanup runs the exit body on every editor
    exit, even for a user who never presented. It announces "Presentation mode off." (and re-selects the drawing tool
    if the laser is active), and in StrictMode development mounts it does so at mount time too.
  - No test catches this:
    - test 1 reads the live-region `seq` only after entering;
    - test 2 checks `seq` only for an unmount while presenting.
  - The shipped code is correct (P26: 0 announcements on unmount after an exit).
- **Evidence:** M9 leaves all 6 present tests passing.
- **Suggested fix:** Add two cases and assert the `seq` delta on every exit path:
  - mount and unmount without presenting: `seq` unchanged;
  - exit through `setFocus(false)` or the puck, then unmount: exactly one "off".

### 5. [minor] [test] The mounted-engine test cannot catch a `tools.state` write

- **Where:** [laserTool.test.ts:332](../../src/app/editor/present/laserTool.test.ts#L332) and
  [:376](../../src/app/editor/present/laserTool.test.ts#L376).
- **What is wrong:**
  - The test compares `device.get('tools.state')` straight after the pointer-up.
  - Tool-state writes are debounced by `TOOLS_STATE_DEBOUNCE_MS = 150`
    ([settings.ts:42](../../src/engine/tools/settings.ts#L42)), and the test never advances
    `handle.services.clock` or flushes. The assertion therefore always sees the old value.
  - The guard itself is still covered elsewhere (P3), so this is a weak assertion, not an unguarded path. The spec
    does ask this test to compare state before and after.
- **Evidence:** I dropped the `recordActiveTool` guard and ran only `laserTool.test.ts`: 6/6 pass.
- **Suggested fix:** Call `getToolsRuntime(handle.services.actions)?.settings.flush()`
  ([settings.ts:48](../../src/engine/tools/settings.ts#L48)), or advance the clock by more than 150 ms, before the
  assertion.

### 6. [minor] [test] E2E gaps on exit and Pencil feel

- **Where:** [b14p-present.spec.ts](../../e2e/b14p-present.spec.ts), lines 161-169, 182-184, 191-198, 246 and 254-256.
- **What is wrong:**
  - **Conditional assertions.** The restore checks sit inside `if (await hlBtn.isVisible())` or
    `if (await penBtn.isVisible())`. Whenever the button moves into the overflow (narrow widths, Split View, larger
    text), the test asserts nothing about the restored tool.
  - **Leaving the editor.** The test leaves with `page.goto('./')`, a full reload, so the in-app unmount (overlay
    cleanup, wake lock release, `toolsUiStore.reset()`) is never exercised end to end.
  - **No ink after exit.** No case draws ink after an exit or after the laser toggle, which is the spec's Pencil-feel
    focus.
  - **Single read.** `strokeCount` is read once, right after `mouse.up()` (line 246).
- **Evidence:** My probes B and D cover these paths and pass (P28, P31).
- **Suggested fix:**
  - Assert the tool through `__nen.editor.snapshot('tool').activeId`.
  - Leave in-app with `location.hash = '#/'`.
  - Add a trusted-pen stroke after the exit and after the toggle, checking `strokeIds()` and `probe()` at the first
    sample. Probes B and D can be lifted as they are.
  - Read `strokeCount` after a frame.

### 7. [minor] [a11y, pre-existing] The More menu does not expose the checked state or the shortcut to assistive tech

- **Where:** [ContextMenu.tsx:150-181](../../src/ui/overlays/ContextMenu.tsx#L150-L181) and
  [MoreMenu.tsx:81-83](../../src/ui/toolbar/MoreMenu.tsx#L81-L83).
- **What is wrong:**
  - Rows are `role="menuitem"`. The checked state is a class only, and the shortcut is a `<span aria-hidden="true">`.
  - B14p's new "Laser pointer" and "Present" rows look checked, but VoiceOver reads them as plain items, so a
    presenter cannot hear that the laser or the presentation is on.
  - The `ariaKeyShortcuts` that `toolbarItems.ts` now forwards ends up as visible text only, and that text shows only
    with a fine pointer (`.menuShortcut`, `src/ui/overlays/Overlays.module.css:253-265`).
- **Evidence:** Code read; not verified with VoiceOver.
- **Suggested fix:** A follow-up for the ContextMenu owner:
  - `role="menuitemcheckbox"` with `aria-checked` when `active` is defined;
  - `aria-keyshortcuts` on the item.

### 8. [nit] Redundant engine subscriptions in `PresentOverlay`

- **Where:** [PresentOverlay.tsx:62-68](../../src/app/editor/present/PresentOverlay.tsx#L62-L68).
- **What is wrong:**
  - The note says these subscriptions are needed because `settings.onChange` does not fire for the laser. They are
    not needed: the engine already calls `actions.changed()` whenever the `tool`, `status`, `history`, `page` or
    `viewport` snapshot changes (`src/engine/core/engine.ts:444-463`), and the registry notifies synchronously.
  - The extra `status` subscription fires on every status change (edits, saves) in every editor session, presenting
    or not.
- **Evidence:** P25: with both removed, all present tests pass and `actions.changed()` calls per tool switch drop
  from 2 to 1.
- **Suggested fix:** Remove both subscriptions.

### 9. [nit] The trail looks stepped, not smooth

- **Where:** [laserTool.ts:207-232](../../src/app/editor/present/laserTool.ts#L207-L232) (segment drawing) and
  [laserTool.ts:81-83](../../src/app/editor/present/laserTool.ts#L81-L83) (sample times).
- **What is wrong:** The trail shows visible steps in width and alpha at segment joints near the tip. Two causes:
  - each segment is stroked with `lineCap: 'butt'` and one width and alpha;
  - the samples of one event share one `t`.
- **Evidence:** `.shots/B14p/chromium-landscape-present-trail-light.png` and the other four shots.
- **Suggested fix:** Either way avoids the beading that made the builder drop round caps:
  - stroke the core opaque and taper by width only (opaque overlaps do not bead), interpolating `t` across coalesced
    samples;
  - or stroke the translucent glow as a single path.
- **Unverified:** the look at 120 Hz on iPad, where segments are shorter.

### 10. [nit] No hover dot while a trail fades

- **Where:** [laserTool.ts:236-249](../../src/app/editor/present/laserTool.ts#L236-L249).
- **What is wrong:** The fading trail tip takes priority over `hoverPoint`. For up to 900 ms after a lift, a hovering
  Pencil shows the fading old tip and no dot under the nib.
- **Evidence:** Code read: the branches run in the order contact point, reduced-motion linger, fading trail tip, and
  only then `hoverPoint`.
- **Suggested fix:** Draw the hover dot whenever `hoverPoint` is set, and let the trail fade behind it.
- **Unverified:** real Pencil hover.

### 11. [nit] The bundle estimate in the note is off by 3×

- **Where:** `docs/notes/B14p.md:81`, "Commands, test results & bundle measurements".
- **What is wrong:** The note estimates B14p's share of the library entry at "< +0.3 KB" gz. The measured delta is
  **+0.9 KB** against a +1.0 KB cap, and the editor chunk grows by +1.6 KB.
- **Evidence:** My `npm run build` and `npm run check:bundle` on `c78536f` give 194.8 KB, the same absolute figure as
  the note. The train-1 CI log (`~/.local/state/NotEnoughNotes/ci-logs/train-20261208-092323.log`, `e32bf77`,
  code-identical to `1d6470d`) gives 193.9 KB, and editor 108.0 KB against 109.6 KB.
- **Suggested fix:** Record the measured deltas in the note. What pulled about 0.9 KB into the entry chunk is not
  traced; candidates are the strings, the icon, the tokens and `toolsState`.

### 12. [nit] A test row check passes when the row is missing

- **Where:** [present.test.tsx:420-421](../../src/app/editor/present/present.test.tsx#L420-L421).
- **What is wrong:** `expect(helpRow?.pressed).toBeUndefined()` passes when `helpRow` itself is undefined.
- **Evidence:** `helpRow` comes from `before.more.find((r) => r.id === 'help.shortcuts')` (line 401), and nothing
  asserts that it was found.
- **Suggested fix:** Add `expect(helpRow).toBeDefined()`.

## Missing deliverables and the author's deviations

**Missing deliverables:** none. Deliverables 1–8 are present:

| # | Deliverable | Where |
|---|---|---|
| 1 | Laser tool | `laserTool.ts`, registered in `installs.ts` |
| 2 | Colours | `ink.laser` in tokens and docs |
| 3 | `tool.select:laser` | Registered with `view.presentToggle` in `PresentOverlay` |
| 4 | Transient guard | `toolsState.ts`, `settings.ts`, `index.ts`, `ToolsOverlay.tsx` |
| 5 | Presentation mode | Store and overlay |
| 6 | Toolbar wiring | `EditorScreen` and `toolbarItems` |
| 7 | Strings | 5 keys |
| 8 | Icon | Lucide `presentation` |

The note's extras are present: the feature table, the guard paragraph, the `fixme` list, the bundle figures and the
exception line counts.

**My view on each deviation and decision in the note:**

- **Branch and worktree names, `globalTimeout`:** coordinator exceptions; fine.
- **`lineCap: 'butt'`:** the reason is sound (translucent round caps bead), but the result is stepped (issue 9). An
  opaque core tapered by width avoids both.
- **`engine.subscribe('tool'|'status')`:** unnecessary (issue 8).
- **Keyboard and gesture cases as `test.fixme`:**
  - Marking them `fixme` is as the spec says.
  - The note's claim that "B12 will activate all four paths automatically without changes to B14p" holds for the
    product code: K is `tool.select:laser`'s shortcut, ⌘. and Escape reach `view.focusToggle`, and the
    `toolsUiStore` subscription ends the presentation.
  - It does not hold for the tests: K and ⌘. need fixes and the 4-finger case is empty (issues 2 and 3).
- **"Smooth tapered trail" in the screenshot inspection:** I see steps (issue 9). Otherwise the five shots match the
  note's descriptions.
- **Trail frame time "< 1 ms JS draw cost per frame":** the note shows no measurement, so this stays **unverified**.
  My counts show the frame loop runs only during the drag and the 900 ms fade (P30).
- **Bundle "< +0.3 KB":** measured +0.9 KB (issue 11).
- **Out-of-scope list:** matches the spec.

## Checked and fine

- **Scope:**
  - All 28 changed files are in the spec's allowed list or are named exceptions.
  - No dependency, lockfile or coordinator-owned file changed.
  - Strings are in the `// region B14p` block, with no placeholder text.
- **Named exceptions stay within their lines:**
  - `toolbarItems.ts`: the generic `EXTRA_MORE` loop sets only `pressed` (from `checked`) and `ariaKeyShortcuts`
    (from `shortcuts`). Rows without either render as before, which is tested (P18; help row) — strengthen the check
    per issue 12.
  - `ToolsOverlay.tsx`: only the `enabled` of `tool.options` and `palette.colors`. The deep import
    `@/engine/tools/toolsState` follows the existing `@/engine/tools/prefs` pattern.
  - `EditorScreen.tsx`: the four named edits plus the `usePresentStore` read that the `focusLabel` edit needs.
  - `src/engine/tools/index.ts`: `tool.previous` only.
  - `FocusPuck.tsx` and `EditorChrome.tsx`: one optional prop each (`label`, `focusLabel`).
- **The laser writes nothing:**
  - The tool draws only in `renderOverlay`.
  - The mounted-engine test catches any doc write (M1), even though its `tools.state` line is weak (issue 5).
  - In Chromium, laser pen strokes added 0 strokes (P28), and the e2e spec checks that Undo stays disabled.
- **The guard is complete and small:**
  - Every branch in `recordActiveTool`, `setActiveAndPrevious`, `parseToolsState` and `tool.previous` is killed by a
    test (P3, P5–P7).
  - State stored by older builds is sanitised.
  - For B3x, adding an id to `TRANSIENT_TOOL_IDS` is the only hook a later transient tool needs, and B3x merges
    cleanly.
- **Every exit path:**
  - `setFocus(false)`, Present again, `reset()` and unmount are tested.
  - The puck: e2e and P27.
  - Leaving in-app mid-drag: P31.
  - A tool picked mid-presentation is kept (M10).
  - Read-only notebooks present without the laser (M12).
- **Wake lock:**
  - A rejected wake lock is harmless: the store swallows the rejection (`src/app/editor/present/store.ts:58-60`; M14
    shows that without it Vitest reports unhandled errors), and `web.ts` never rejects anyway.
  - The lock is released on exit, including a late resolve after exit, through the token logic in
    `src/app/editor/present/store.ts:44-61` (M15).
- **Announcements and labels:**
  - Exactly one announcement on enter and one on exit; none on an unmount after an exit (P26).
  - The puck reads "Exit presentation" while presenting and the default label otherwise (M21, P26).
  - The puck icon follows the laser (screenshots).
- **axe:** the builder's axe checks (light and dark, presentation off and on,
  [b14p-present.spec.ts:258-272](../../e2e/b14p-present.spec.ts#L258-L272)) pass in my chromium-landscape and
  webkit-portrait runs. They run with the More menu closed. My probe I runs axe with the menu open and the laser row
  checked, in light and dark, and finds no violations (P41). axe cannot see the missing checked state of issue 7.
- **Narrow width and touch targets:** at 320×820 the Present row is reachable and the puck is 44×44 and on screen
  (P39). The builder's 507×820 shot shows the same.
- **The order in `enterPresentation`** (`presentStore.enter` before `toolsUiStore.setFocus(true)`, the reverse of the
  spec's list) is equivalent: no `toolsUiStore` notification can fire in between with `presenting` true and focus
  mode off.
- **Overlay behaviour:**
  - Frames stop when idle (M8, P30).
  - A hover dot shows without a trail, and `onHover(null)` clears it (M18).
  - Reduced motion draws the dot only and clears it 400 ms after lift (M19, and P40 in Chromium).
  - Predicted samples are ignored (M23).
  - The cursor is none while hovering and a crosshair otherwise.
- **Unmount mid-drag:**
  - `router.destroy` → `deactivate` → `overlay.destroy` cancels the frame, and the linger timer is cleared.
  - Nothing is left running in Chromium (P31, P32).
- **Pencil feel (Chromium):**
  - The first stroke after an exit or a toggle is inked from its first sample, with no stuck contact (P28).
  - Pointer capture is released in `router.release()` (`src/engine/input/router.ts:422-433`).
  - A mid-drag tool switch writes nothing and the next strokes commit (P29).
  - A tool switch during an ink stroke (K, once B12 binds it) ends the contact by the existing ADR-0006 §2 cancel
    rules: `selectTool` calls `router.endAll()` (`src/engine/core/engine.ts:596`), and `endByCancel`
    (`src/engine/input/router.ts:441-460`) commits a stroke older than `cancelShortMs` (80 ms by default) and
    discards a shorter one. That is engine behaviour, not B14p's.
  - The laser is not on the ink path unless it is the active tool.
- **Visuals and tokens:**
  - All 5 screenshots inspected (light and dark, 1180×820, 820×1180, 507×820). The chrome is hidden, the puck is
    reachable with the laser icon, and the trail is unclipped and visible on white and dark.
  - Tokens and contrast: P33.
  - Icon: only Lucide `presentation` (P34). The action group is `view` and the More row sits in section `share`, as
    the spec says.
- **U2 seam:**
  - `buildPresetValueFromCurrent` (U2 `ToolOptionsPopover.tsx:460-472`) saves the `penType` style for any
    non-highlighter tool, so "Save current" while the laser is active saves the pen, never the laser.
  - `tool.options` is disabled while the laser is active.
  - The merge conflicts are trivial (P37).
- **The builder's e2e spec passes on `c78536f`:** chromium-landscape and webkit-portrait, 3 passed and 4 `fixme`
  each.

## Unverified

- Real-iPad Apple Pencil hover (the hover dot and issue 10).
- `navigator.wakeLock` keeping the screen awake.
- VoiceOver reading the puck label, the announcements and the menu rows (issue 7).
- The trail's look and frame time at 120 Hz.
- Safari/WebKit pointer capture and first-sample behaviour with a pen. Trusted pen input exists only in Chromium
  (CDP), so probes B and D ran in Chromium only. In WebKit I ran the builder's spec and probes A, C and F.
- The B12 keymap behaviour, which I read but did not run.

## Confirmation (2026-12-08)

CONFIRMED

- **Reviewer:** Antigravity, Claude Opus 5.5. Date: 2026-12-08, 13:33–13:52 UTC.
- **Confirmed:** the fix round on `Kav-1n/b14p-laser` up to `d3382b6`, against the rulings in
  `docs/task-specs/reviews/B14p-fix.md` (integration `46215f9`). I brought it into this worktree with
  `git merge --ff-only d3382b6`; `94bebc7`, this review, was already an ancestor.
  - The fix commits are `424e498` (the merge of `9a66952`), `bc5d1e4` (ruling 1), `6bbc108` (rulings 4, 5, 8, 9, 10
    and 12), `542c84a` (the E2E rulings 1, 2, 3 and 6) and `d3382b6` (the note).
  - The fix commits (`424e498..d3382b6`) touch 8 files.
  - B14p as a whole (`git diff --stat 9a66952 d3382b6`) is 29 files, +2927/−20, in B14p's allowed paths plus the
    named exceptions.
- **Result:** every ruling is met except one part of ruling 6: the E2E test does not check that the wake lock is
  released (N1). Ruling 7 needed no change, as ruled.
  - I found no blocker and no major.
  - New findings: 2 minor and 3 nits. All of them are follow-ups for `docs/KNOWN_ISSUES.md`.

### Merge check

- `git show --remerge-diff 424e498`, the builder's merge of `9a66952` (first parent `ed9dcfd`, the merge of
  `94bebc7`, which has no remerge diff):
  - `playwright.config.ts`: `9a66952`'s side whole (`expect: { timeout: 15_000 }`, `globalTimeout: 3_600_000`).
  - `src/ui/icons/Icon.tsx`: `9a66952`'s side. The `Presentation` import and the `CORE_ICON_MAP` entry are gone, so
    the core map gains nothing.
  - `src/ui/icons/editorIcons.ts` +2: the `Presentation` import, and `presentation: Presentation` in
    `EDITOR_ICON_MAP`, right after `laser: Laser`.
  - `src/ui/strings/editor.ts` +12: `// region B14p` … `// endregion B14p` holds the five keys, each with its
    `// src: docs/task-specs/B14p.md §7` line.
  - `src/ui/strings/en.ts` −12.
- `git diff 9a66952 d3382b6 -- playwright.config.ts src/ui/icons/Icon.tsx src/ui/strings/en.ts` is empty.
- `scripts/catalogue-guards.test.ts` and `src/ui/strings` pass, as part of my Vitest run below.

### Rulings

| # | Ruling | Met | Evidence |
|---|---|---|---|
| 1 | Focus after the puck exit | Yes | `bc5d1e4`. [EditorChrome.tsx:212-231](../../src/ui/toolbar/EditorChrome.tsx#L212-L231) adds one `useLayoutEffect` on `focusMode`, above the `if (focusMode)` return at :255. It acts only on true→false with `activeElement` null or body, and focuses `[data-item-id="focus"]`, else `[data-item-id="more"]`, inside the `<header ref={chromeRef}>` (:452). Nothing else in the file changed: the import and the two refs serve the effect, and the other 3 added lines against `9a66952` are first-round `focusLabel` lines. Tests: [toolbar.test.tsx:967](../../src/ui/toolbar/toolbar.test.tsx#L967) (1180 → Focus, 390 → More, held focus stays), [present.test.tsx:583](../../src/app/editor/present/present.test.tsx#L583) (`activeElement` after the puck click), and E2E [b14p-present.spec.ts:259-266](../../e2e/b14p-present.spec.ts#L259-L266). **Mutant R1** (the effect removed) is killed by both unit tests ("expected null to be 'focus'"). **Probe A** (keyboard and pointer exit): Chromium 1180×820 lands on the "Focus mode" button both times; WebKit 820×1180 lands on "More options" both times, because Focus sits in the overflow at that width. It was `BODY` on `c78536f`. |
| 2 | `K` fixme asserts the tool | Yes | [b14p-present.spec.ts:403-410](../../e2e/b14p-present.spec.ts#L403-L410): `activeToolId` (`snapshot('tool').activeId`) is `'laser'` after the first `k` and `'ballpoint'` after the second. Still `fixme`, so not run. |
| 3 | ⌘. and 4-finger fixmes | Yes | `keymapMod` at [b14p-present.spec.ts:88-95](../../e2e/b14p-present.spec.ts#L88-L95) uses B12's `detectKeymapPlatform` regex on `platform + userAgent` (`src/app/keyboard/lazyKeymap.ts:113-121` on `Kav-1n/b12-gestures`). It adds the `/i` flag, which gives the same answer on every user agent in our matrix. ⌘. (:412-421) presses `${mod}+.`. 4-finger (:433-448) calls `fingerTap` with four points. Both assert the puck is gone and `ballpoint` is back. `fixme` stays on K, ⌘., Escape and 4-finger. |
| 4 | Exit idempotence | Yes | [present.test.tsx:488](../../src/app/editor/present/present.test.tsx#L488): mount and unmount leave `seq` unchanged (:492-504); `setFocus(false)` then unmount gives +1 (:523-530); the puck click then unmount gives +1 (:576-585). **M9** (`presentStore.exit();` without the early return) is killed by it ("expected 1 to be +0"). |
| 5 | Mounted-engine `tools.state` | Yes | [laserTool.test.ts:381-389](../../src/app/editor/present/laserTool.test.ts#L381-L389) calls `rt?.settings.flush()` before reading `device.get('tools.state')`. **Mutant R5** (the `isTransientToolId` guard dropped, `laserTool.test.ts` alone) is now killed ("expected { activeId: 'laser', …(6) } to deeply equal undefined"). It survived 6/6 on `c78536f` (P4). |
| 6 | E2E gaps | **Partly** (N1) | `activeId` asserts at :249, :257, :264, :276, :313, :357 and :377. The two `isVisible()` checks left (:243, :270) only pick the row button or the More menu, and a hard `activeId` assert follows each. The in-app leave mid-laser-drag (:284-303) asserts no `.viewport`, no `.overlay` and no puck. The reopen (:305-320) asserts no puck, the chrome and `ballpoint`. A pen stroke after the exit (:268-282) and after the toggle (:373-384) checks `strokeCount` and `probeTop(...).layer === 'ink'` at the first sample; the pen input is trusted in Chromium and synthetic in WebKit (`drawPenRow`). `strokeCount` is read after `nextFrame` (:278, :316, :369-370, :380). **Missing:** the wake-lock release, which the test can see (N1). |
| 7 | Menu semantics | No change, as ruled | `docs/KNOWN_ISSUES.md` is untouched on the branch. The builder's note (`docs/notes/B14p.md:141`) lists it as a follow-up, so the coordinator still files it for U1 and Q2. |
| 8 | Redundant subscriptions | Yes | `6bbc108` removes both `engine.subscribe('status' \| 'tool', …)` calls and their unsubscribes from `PresentOverlay.tsx` (−10). The checked laser row still flips back in E2E (:373-377). |
| 9 | The trail | Yes | `6bbc108`. [laserTool.ts:73-106](../../src/app/editor/present/laserTool.ts#L73-L106) interpolates `t`: each sample gets its lag behind the batch's last sample, or an even spread over at most 16 ms when the samples carry no span. Glow, [laserTool.ts:229-257](../../src/app/editor/present/laserTool.ts#L229-L257): one path per contiguous page run, round caps and joins, constant alpha. Core, [laserTool.ts:259-277](../../src/app/editor/present/laserTool.ts#L259-L277): `globalAlpha = 1`, width `max(0.75, 6·life)`. All five shots in `.shots/B14p/` were recaptured at 13:27 and I inspected them: no translucent beading is left, the core tapers to the head, the halo is even on blank and grid paper, the puck is legible in light and dark, and no editing chrome shows. Two notes: faint width steps on long synthetic segments (N4), and no test pins the new rendering (N3). |
| 10 | Hover dot | Yes | [laserTool.ts:283-295](../../src/app/editor/present/laserTool.ts#L283-L295) draws the hover dot whenever `hoverPoint` is set, after the down and linger dots and before the fading tip. The trail (step 1) still draws behind it. [laserTool.test.ts:220](../../src/app/editor/present/laserTool.test.ts#L220) kills **X10** (the old order: hover dot behind the fading tip), "expected [ 60, 60 ] to deeply equal [ 200, 210 ]". |
| 11 | Bundle deltas in the note | Yes | `docs/notes/B14p.md:156-159`. Initial JS: 189.0 against 188.0 KB, +0.90 KB real. Editor: 117.0 against 115.0 KB. Precache: 5.28 against 5.27 MB. My `bundle-report` agrees: 188.1 → 189.0 KB (+0.91 KB), editor 115.0 → 117.0 KB, Lucide icons in the initial set 61 → 61. That is within the +1.0 KB cap, but most of it is unused token data (N2). |
| 12 | `helpRow` assert | Yes | [present.test.tsx:420](../../src/app/editor/present/present.test.tsx#L420): `expect(helpRow).toBeDefined()`. |

**Named exceptions,** against `9a66952`:

- `EditorChrome.tsx` +25/−0: ruling 1, plus the 3 first-round `focusLabel` lines.
- `toolbar.test.tsx` +81: one new `it`.
- `Icon.tsx`: no diff.
- `editorIcons.ts` +2: the conflict only.
- `editor.ts` +12: the five keys only.
- `en.ts` and `playwright.config.ts`: no diff.

### Commands (this worktree, port 5919)

| Command | Result |
|---|---|
| `git merge --ff-only d3382b6` | Fast-forward. The worktree is clean. |
| `npx vitest run --maxWorkers=2 src/app/editor/present src/app/editor/tools src/ui/toolbar src/engine/tools src/ui/icons src/ui/strings scripts/catalogue-guards.test.ts` | 15 files, 148/148 passed, 19.0 s |
| My mutation script (outside the repo; each mutant restored with `git restore`, worktree clean after each) | R1, R4 (M9), R5 and X10 killed, as above. **X9** (`t` instead of the interpolated `sampleT`) and **X9b** (the core back to `globalAlpha = life * 0.85`) **survive** 6/6 (N3). |
| `node scripts/bundle-report.ts --base 9a66952 --head d3382b6` (builds in an OS temp dir) | Initial JS 188.1 → 189.0 KB gzip (+0.91 KB real). Editor 115.0 → 117.0 KB. By module: `src/design/tokens.ts` 1.1 → 1.8 KB (+0.71 est. gzip), `react-dom-client` +0.06. Lucide 61 → 61, nothing added or removed. |
| `npm run build:e2e` | built (Vite 8.4.1), 245 precache entries |
| `E2E_PORT=5919 E2E_WORKERS=2 npx playwright test e2e/b14p-present.spec.ts --project chromium-landscape` | 3 passed, 4 skipped (`fixme`), 22.6 s |
| The same with `--project webkit-portrait`, under `nice -n 10` | 3 passed, 4 skipped (`fixme`), 58.1 s |
| Probe A (`.shots/B14p-review/probe.spec.ts`, gitignored), chromium-landscape then webkit-portrait | Passed (6.1 s, 18.7 s). Focus after the keyboard and the pointer exit: "Focus mode" in Chromium, "More options" in WebKit |
| The five shots in `b14p-laser/.shots/B14p/` (read only) | Inspected; see ruling 9 and N4 |

No full CI and no CI ticket, as the dispatch says: a merge train runs B14p's merge CI.

### New findings

#### N1. [minor] The E2E test does not check the wake-lock release (part of ruling 6)

- **Where:** [b14p-present.spec.ts:284-303](../../e2e/b14p-present.spec.ts#L284-L303), the in-app leave.
- **What is wrong:** Ruling 6 asks for the cleanup after `location.hash = '#/'`, including "wake lock released where
  the test can see it". The test asserts that the viewport, the overlay and the puck are gone, but nothing about the
  wake lock. The builder's note (`docs/notes/B14p.md:140`) does not say why.
- **Evidence:**
  - The test can see the wake lock. `window.__nen.services.services` is the live `AppServices`
    (`src/app/services/e2e.ts:40`, `:184-190`). Its `bridge.acquireWakeLock` is what `PresentOverlay` calls
    ([PresentOverlay.tsx:45](../../src/app/editor/present/PresentOverlay.tsx#L45)).
  - Low risk: jsdom covers the release on every exit path, including unmount
    ([present.test.tsx:234-302](../../src/app/editor/present/present.test.tsx#L234-L302)). The puck and overlay
    asserts show that the overlay unmounted.
- **Suggested fix:**
  1. Before entering presentation, wrap `__nen.services.services.bridge.acquireWakeLock` in `page.evaluate` so that
     it counts acquires and calls to the returned release.
  2. Assert that releases equal acquires after the puck exit and after the hash leave.

#### N2. [minor] The laser colours pull all of `INK_TOKENS` into the library entry chunk

- **Where:** [laserTool.ts:8](../../src/app/editor/present/laserTool.ts#L8) (`import { INK_TOKENS }`), together with
  the generated `src/design/tokens.ts:216` and its generator `scripts/tokens.ts:1031`.
- **What is wrong:** B14p's entry growth (+0.91 KB of the +1.0 KB cap) is mostly token data the library never uses.
  - At `9a66952`, no shipped module imported `INK_TOKENS`. Outside test files and `tokens.ts` itself,
    `git grep INK_TOKENS 9a66952 -- src` finds only the test helper `src/test/ink/designTokens.ts:5`, so the bundler
    dropped the object.
  - `laserTool.ts` is its first shipped importer, so the whole object now ships: pens, highlighters,
    `adaptiveRule` and the laser.
  - `tokens.ts` sits in the entry chunk (through `app/library/operations.ts`), so the whole object lands in the
    library's initial JS, not in the lazy editor chunk that uses two of its strings.
- **Evidence:**
  - `bundle-report` puts +0.71 KB of the +0.91 KB on `src/design/tokens.ts`, whose only B14p change is the 4-line
    `laser` block.
  - In `dist-e2e/assets/main-*.js`, the entry, the full `INK_TOKENS` literal, highlighter colours to
    `laser:{core:…}`, sits next to the toolbar size tokens.
  - This answers the open trace in issue 11.
  - The codebase already has a pattern that avoids this. `src/ink/color.ts:3-4` copies its palettes from the design
    tokens instead of importing them, and `src/ink/color.test.ts:58-82` asserts exact parity with `INK_TOKENS`.
- **Suggested fix:** either of these.
  - Follow that pattern: put the two laser colours as constants in `laserTool.ts`, and assert parity with
    `INK_TOKENS.laser` in `laserTool.test.ts`. Both files are in B14p's paths.
  - Or have `scripts/tokens.ts` emit the laser group as its own export, which `INK_TOKENS.laser` references, and
    import that export.
  - The expected saving is about 0.7 KB gzip on the entry **(unverified until measured)**.

#### N3. [nit] No test pins the new trail rendering (X9 and X9b survive)

- **Where:** [laserTool.ts:85-98](../../src/app/editor/present/laserTool.ts#L85-L98) (the `t` interpolation) and
  [laserTool.ts:259-277](../../src/app/editor/present/laserTool.ts#L259-L277) (the opaque core).
- **What is wrong:** Two regressions pass all 6 laserTool tests: stamping every coalesced sample with the event time,
  and bringing back the core's alpha fade.
- **Suggested fix:** add two cases to `laserTool.test.ts`:
  - a coalesced move of four samples spread over 12 ms that checks the core `lineWidth` falls toward the tail within
    one event;
  - a check that every core `stroke()` runs at `globalAlpha === 1`.

#### N4. [nit] The core shows faint width steps on long segments

- **Where:** [laserTool.ts:270-272](../../src/app/editor/present/laserTool.ts#L270-L272).
- **What is wrong:** Each core segment is stroked at the constant width of its newer end. Where segments are long,
  the width visibly steps at the joints. The builder's "zero joint artifacts" (`docs/notes/B14p.md:143`) is a little
  strong.
  - In the synthetic drags of the shots, segments are about 60–70 px long. In
    `chromium-landscape-present-trail-light.png`, small knots show at three joints along the thicker half.
  - With 120–240 Hz Pencil input, segments are a few pixels long and the steps should vanish **(unverified on a
    device)**.
  - The translucent cap beading from the first round is gone.
- **Suggested fix:** only if it shows on an iPad. Split core segments longer than about 8 px and interpolate the
  width along them, or fill the core as one variable-width outline.

#### N5. [nit] The E2E focus check accepts either target

- **Where:** [b14p-present.spec.ts:265-266](../../e2e/b14p-present.spec.ts#L265-L266),
  `expect(['focus', 'more']).toContain(focusedAfterExit)`.
- **What is wrong:** Probe A shows that each project has exactly one right answer: `focus` at 1180×820 and `more` at
  820×1180. The check would still pass if focus landed on More while the Focus toggle is in the row.
- **Suggested fix:** assert `'focus'` when `[data-item-id="focus"]` is visible in the chrome, and `'more'` otherwise.

### Follow-ups for `docs/KNOWN_ISSUES.md`

- Issue 7 (ruling 7): `menuitemcheckbox` with `aria-checked`, and `aria-keyshortcuts`, for U1 and Q2.
- N1 to N5 above.
- When B12 and B14p have both merged, whichever merges second lifts the four `fixme` cases (K, ⌘., Escape and
  4-finger), as ruling 3 says, and may switch to B12's `keymapMod`.

Still **unverified**, as in the review: real-iPad Pencil hover, `navigator.wakeLock` keeping the screen awake,
VoiceOver, and the trail's look and frame time at 120 Hz.
