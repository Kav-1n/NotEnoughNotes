# FOCUS-CLEAR review

Date: 2026-12-25. Branch `Kav-1n/focus-clear-review`. Reviewed `87cd1436..46881612`. No app code or test changed.

## Verdict: FIX NEEDED

The fault is gone for the end-card buttons and for links on the pages. It is not gone for a text box reached again
with Shift+Tab from the format bar, and there the change also adds a wrong page move or a stall of about a second.
Two medium findings, so part 2 (the gates and the wider spec list) was not run.

## Findings

### 1. Medium: the format bar is counted as a bar, so the page moves too far or not at all

`src/engine/core/clearOfBars.ts:26` counts every element outside the canvas box as fixed. The text format bar
(`src/features/text/ui/FormatBar.tsx:71`) is outside the box but follows the text box. When the box is near the top,
the bar sits under it. The search then treats the bar's old place as blocked, although the bar would move with the
page.

Steps (webkit-landscape, 1180 × 820, real text box): type, scroll until the box top is at 60 (toolbar bottom 72),
Tab to the format bar, Shift+Tab.

| Box | Page move | Hit tests | Time searching |
|---|---|---|---|
| 2 lines | **168 px** (24 is enough) | 2,596 | 115 ms |
| 2 lines, format bar ignored by the hit test | 24 px | 414 | 17 ms |
| 11 lines | **none**: top stays at 61, under the toolbar | **36,994** | **1,081 ms** |
| 11 lines, format bar ignored | 24 px | 1,689 | 54 ms |
| base `87cd1436`, both sizes | none | 0 | 0 |

"Ignored" means `pointer-events: none` set on the bar just before the key, which proves the cause.

This is the iPad path: Tiptap focuses the editor at once on iOS and Safari, so the Tab is still down
(`src/features/text/editor/liveEditor.ts:151`). Not tried on a device.

### 2. Medium: the search has no bound, and can block the page for 1 to 2 s

`src/engine/core/clearOfBars.ts:54`: when a focused control fits in the canvas and no place is clear, each 8 px step
in both directions hit tests the control again, on a 16 px grid. The cost grows with the control's area times the
canvas height. Besides the text box above, with a large link placed by the probe:

| Canvas, control | webkit | chromium |
|---|---|---|
| 1180 × 820, 900 × 660 | 1,908 ms (23,962 tests) | 893 ms (26,202 tests) |
| 1180 × 820, 900 × 700 | 1,167 ms | 428 ms |
| 1180 × 820, 240 × 44 (ordinary button, moved) | 116 ms (473) | 31 ms (473) |

The times are frame or focus-to-frame times on this server, so they include other work. The cost does not depend on
the number of pages, and nothing was added to the ink path.

Possible direction for 1 and 2: leave out what follows the content (the placed format bar, not the docked one), and
find the covering boxes once and work out the pan from them, or cap the hit tests. Add a test with a real text box
(WebKit): Tab, Shift+Tab, one small move, under no bar.

### 3. Low: a control at the top of page 1 can be left almost wholly under the toolbar

`src/engine/core/clearOfBars.ts:61`: a pan stopped by the end of the note is taken back unless the control is then
clear **with the 6 px ring**. Shift+Tab to a link at the very top of page 1:

| Layout | After Shift+Tab, covered | At the top of the note, covered |
|---|---|---|
| 1440 × 900 | 44 of 45 points | 0 of 45 |
| 1180 × 820 | 40 of 45 | 16 of 45 |

So a place with the link visible exists and is not used (both engines). By reading, base leaves it in the same spot,
so this is not new. The builder's note calls this case "no place within reach", which is not right at 1440 × 900.

### 4. Low: a Tab whose keyup is lost leaves the flag set

`src/engine/core/engine.ts:918` (`onTabKey`): if the keyup never reaches the window (focus goes to browser UI or
another app), the next focus in the canvas counts as Tab. Probe: a synthetic keydown without keyup, then `focus()`
from code on a covered button, moved the page; with the keyup it did not. A click in that state could move the button
under the pointer (by reading).

### 5. Low: in Chromium, Shift+Tab back into a text box is never checked

Tiptap focuses a frame later there, after the keyup, so the focus counts as given back by the app. Probe: no hit
tests and no move. A covered text box stays covered (same as base).

### Nits

- A finger does not count as holding the page (`camera.held()` is Pencil and mouse, as the brief asked): Tab during a
  finger drag moved the page.
- `clearOfBars.ts:61`: a pan that is tried and taken back still stops a glide or jump (by reading).

## What holds (own probes, synthetic input)

| Question | Result |
|---|---|
| End-card buttons and links, Tab and Shift+Tab through 3 pages: 320 × 800, 200 % text, 820 × 1180, 1180 × 820, 1440 × 900 (chromium) | Clear and still, except links at the very top of page 1 (finding 3 and the builder's stated limit) |
| Real microphone-error banner, 320 and 820 and 1180 wide | A link under it ends up clear |
| Toolbar docked left or right | Cleared at 1180 × 820. At 820 × 1180 a link beside the toolbar stayed partly covered (20 and 25 of 45): the pan is vertical only, as stated |
| Pencil down, then Tab | Page does not move, also not after the lift |
| Touch, Pencil, pinch, glide, jump to fit | The diff touches no pointer or gesture code; `held()` only reads the flag set at `router.ts:684` |
| Existing reveal, then the new move | Both before the next drawing, so one visible move (by reading); no drift seen over repeated Tab |
| `type-scroll.spec.ts` change | Still checks ink under the pen after a mid-stroke scroll. It no longer has the page moving under the pen, which PEN-STOP removed. The new standstill check is stronger. Not run here |
| New tests on `87cd1436` engine sources | 80 failed, all at "under no bar"; the 6 guard runs passed (chromium-landscape and webkit-landscape), as claimed |
| 10 repeats of `focus-clear.spec.ts` | chromium-landscape 430 of 430 (13.3 min); webkit-landscape 215 + 215 of 430 (two turns of 5); 0 failed |
| `git merge-tree` against `Kav-1n/train-16` (`71cff4aa`) | No conflict. The merged tree was not built or tested |

## Not run

Part 2: format:check (run only on this note), typecheck, lint, unit tests, build for production, check:bundle,
check:deps, the other specs and the visual baselines.

## Unproven

- Anything on a real iPad: hardware keyboard, on-screen keyboard, VoiceOver, Switch Control.
- The selection action bar and the link chip also float with the content. No probe put them near a Tab-focused control.
- Probes set up covered positions with the wheel and some used links placed by script. `covered` in the tables is a
  9 × 5 point hit test of the control's box, without the ring.

## Logs

`.shots/focus-clear-review/` (ignored by git): probe specs (`zz-probe*.spec.ts`), probe logs, `base.log` and
`base.json`, repeat logs and JSON reports. One probe run had one failure and one had another, both faults in the
probe itself: a text box click that landed on the toolbar (`probe-chromium.log`), and a menu item that my own locator
could not click at 320 wide (`probe2-chromium.log`). The mic banner case and the tall text
box cases were run again with a corrected probe. The same second run could open a text box in only one of its seven
format-bar layouts, so the third and fourth runs cover the text box instead.
