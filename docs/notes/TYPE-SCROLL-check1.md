# TYPE-SCROLL check 1 (2026-12-24)

**Verdict: FIX NEEDED**, one small regression (1) and two tests that do not test what they name (2). The double pan is
fixed. **Keep the engine part**: it is not doubtful, so do not fall back to only the two layout fixes.

Checked `340c7096..02cc295d` on `Kav-1n/type-scroll-check1`, by Claude Sonnet 5.6 (the earlier reviewer). No app or test
code changed.

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| 1 | **medium** | `src/engine/core/engine.ts` `revealFocused`; `src/features/search/ui/FindBar.tsx` `close` | Closing Find jumps the page back. Focus on "Add new page", open Find, move to the top, Escape: the page jumps to the button (4,059 px landscape, 2,245 px portrait, on all three projects). On `52805054` it does not move. Find returns focus with `preventScroll: true`, which the engine cannot see. |
| 2 | minor, test | `e2e/type-scroll.spec.ts` "during an animated page jump" (scroll and ink) and the closed Zoom Box half of "ink written through a focus()" | No collision. The 300 ms jump had finished before the forced scroll in 18 of 18 runs. With the Zoom Box closed the focused box is already on screen, so `focus()` moves nothing. |
| 3 | minor, by reading | `engine.ts` `revealFocused` | After a dropped scroll, an element that still shows is revealed anyway. For one larger than the view that means its top left edge, which could move the caret off screen. Not reproduced. |
| 4 | nit | `docs/notes/TYPE-SCROLL.md` | With `340c7096`'s `src/` I got 16 failed, 41 passed; the note says 17 and 40. |

**Finding 1.** Reached with a keyboard only (focus has to be on a control in the canvas when Find opens). The case seen
is a control **below** the view, which is new with the wider "any side" rule. One possible fix, not tried: reveal below or
right only when the camera had an undrawn move at `focusin`, or a scroll was dropped; keep above and left as they are.
A `preventScroll` focus return to a control above or left would still move the page, as in `fe00bb88`.

## The questions

| Question | Answer |
|---|---|
| Double pan, real Tab and `focus()`, portrait and landscape | Fixed. A box off to the left, the right and each of the four corners, both ways, three projects, 8 times each with a varying delay before the focus: **288 of 288 wholly on screen**. |
| Late Tab scroll: dropped when needed, or let through? | Neither seen. By reading: a late scroll is dropped only while a camera move is undrawn, and the reveal then covers the focused element; after the drawing the browser measures the right view. The gaps are finding 3 and a find-in-page or caret scroll landing in that one frame. |
| Window blur and focus, page scrolled away from an open text box | Does not move (`type-scroll`, 5 times on three projects). **Events are dispatched by the test**; a headless browser would not produce a real app switch. |
| Do the collision tests force the collision? | Pinch, glide, and Zoom Box open: yes (camera seen moving or moved). Page jump and Zoom Box closed with `focus()`: no (finding 2). |
| Page jump collision, run properly (from inside the page, 5 times per project) | A scroll mid-jump stops it there; `focus()` mid-jump shows the box or lets the jump finish; the camera stays free. No fault. A box still on screen when focused can be carried off by the jump, which is expected. |
| Tap in, and type in, a large open box while zoomed | Page did not move (24 of 24). |
| Caret while typing | `b5-text` caret, keyboard and scroll tests, 40 times each on `webkit-landscape`: 120 passed. Own test (14 rows and bursts in a new box near the bottom), 30 times on `webkit-landscape`: 30 passed. |
| New tests fail on the old source | Yes: 16 fail on `340c7096`'s `src/`. |

## Checks

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| Unit tests, all (`--maxWorkers=2`) | 442 files passed, 1 skipped; 5,922 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass (initial 195.9 KB of 200, editor 232.6 KB of 250, precache 10.15 MB of 12) |
| `type-scroll`, `--repeat-each=5`, its three projects | 285 passed |
| `b5-text`, `q2-a11y-audit`, `editor-camera`, `gestures-touch`, `t14-reflow`, `b3x-ink-extras`, `v1-visual-baselines`, all projects | 211 passed, 39 skipped, 0 failed |

My own tests were temporary and are not committed.

## Unproven

Nothing ran on an iPad or in Safari: WebKit's scroll timing there, a real app switch, VoiceOver, the on-screen keyboard.
