# LEFTOVERS-15: small follow-ups after train 14 (2026-12-23)

Branch `Kav-1n/leftovers-15`, from `c2e386eb`. By Claude Sonnet 5.6. Nothing pushed or deployed. Not reviewed yet.

**Two visual baselines were re-shot, with the coordinator's OK** (in their own commit):
`settings-general-{light,dark}-webkit-slim.png` (320×800). "General & ap…" is now "General &" / "appearance". In both,
the header grows 8 px: the content below moves down 8 px (17 and 19 anti-aliased pixels differ after that shift, all in
the toggle cut off by the bottom edge) and Back and Done, centred in the header, move down 4 px. No other baseline
changed. Old and new: `.shots/LEFTOVERS-15/baseline-{light,dark}-{old,new}.png`.

## Items

| # | Fault found? | What was done |
|---|---|---|
| 1 | Yes | A failure from storing the picture has its own toast, "…it couldn't be saved on this iPad. Try again." (`state.importNotSaved`). The store retries quota and `UnknownError` failures itself, so those never reached either toast. |
| 2 | Yes | Escape with text in the licences search only empties it. With an empty field it is still Done. |
| 3a Pen options 3 px | Yes | The swatch grid's column gap shrinks only where six swatches do not fit (4 → 2.8 px at 320 pt), for Highlighter too. T14j had limited this to large text so that normal text size would not move. |
| 3b Slot 6 | **No** | On screen at 320 pt, 100 / 150 / 200 % text, Chromium and WebKit, opened directly and from the editor. T14j's second fix round holds and its test guards it. Dropped. |
| 3c "Handwriting search" | Yes, also "General & appearance" and "Toolbar & presets" | The compact header title wraps. |
| 4 | Yes (545, 700 and 820 pt at 200 %) | Titles wrap in the two-pane header too. The "Appearance" row label T14j mentioned is not a title and was not touched. |
| 5 | Yes, **a real fault** | See below. |
| 6 | Yes | Four stale entries and the Slot 6 one moved to Resolved; the Settings titles entry updated; two new entries. |

## Item 5: the caret and the simulated keyboard

`reveal` panned by the caret's position read from the DOM, which shows the last drawn frame. A second keystroke before
the next frame panned the same distance again. Forced on the base (WebKit, 1180×410): 1, 2, 3 and 13 characters in one
frame left the caret at y = 349, 17, −315 and −640. Unforced, the old test's order failed the same way in some of 60
runs (y = −146). The text editor now passes `measuredOnScreen`, and `reveal` takes off the pans not drawn yet. All the
forced orders then end at y = 349, and the old test passed 60 of 60. A real user reaches this when several characters
arrive within one frame (slow frame, fast or held keys, dictation); the next keystroke after a frame brings the caret
back.

Also found, **not fixed**: WebKit sometimes scrolls the canvas box itself while typing (`scrollTop` 495, 35 of 40 runs
of the same order). With the fix above, later keystrokes still bring the caret on screen, but the box stays scrolled.
I tried `overflow: clip` (commit `fix(text): stop the browser scrolling…`): it removed the scroll (100 of 100 runs at
y = 349) but broke keyboard focus on the controls below the page (`q2-a11y-audit`, "Focus obscured", 7 projects), so it
is reverted. Doing it properly means turning native scrolls into camera pans, which is not a small fix.

## Fail first

With the base `src/` and the new tests: the two new unit tests fail; `b5-text` (one frame), `b6-images`, `search-field`,
`t14-reflow` (three tests) and `q2-a11y-audit` (Pen options at 100 %) fail. All pass with the fixes.

## Checks

On the final tree. Browser runs went through `~/orca/shared/heavy.sh` with `--workers=2` and no retries.

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| Unit tests (all) | 442 files; 5,922 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass (initial 195.9 KB of 200, editor 232.3 KB of 250, precache 10.15 MB of 12) |
| `b6-images`, `search-field`, `t14-reflow`, `v1-visual-baselines`, `editor-camera`, all projects | 146 passed, 20 skipped, 1 failed: the V1 slim Settings baseline, before it was re-shot |
| `v1-visual-baselines`, all projects, after the re-shoot | 19 passed, 15 skipped |
| `q2-a11y-audit`, `b3x-ink-extras`, `b5-text`, all projects | 110 passed |
| `b5-text` "simulated soft keyboard", `webkit-landscape`, 60 times | 60 passed |

Seen once, in the first run of the specs, and not again (12 of 12 on both base and head, then a full pass):
`b3x-ink-extras:760` ("measured before the first draw") and `b3x-ink-extras:311` (a `ResizeObserver loop` page error).

## Pictures (not committed), `.shots/LEFTOVERS-15/`

`<name>-before-…` and `<name>-after-…` (`webkit-landscape`):

- `toast` (item 1), `caret` (item 5, eight characters in one frame), `pen-320-100` (3a)
- `title-{general,toolbar,recognition}-320-{100,200}` (3c), `title-{general,toolbar,recognition}-{545,700,820}-200` (4)
- `slot6-320-{100,150,200}` (3b, unchanged)
- `baseline-{light,dark}-{old,new}.png` (the two re-shot baselines)

Item 2 changes focus behaviour only. Nothing here was tried on a real iPad.
