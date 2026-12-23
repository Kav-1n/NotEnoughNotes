# LEFTOVERS-15 review (2026-12-23)

**Verdict: READY.** No blocker or major finding. Reviewed `c2e386eb..e93ba336` on `Kav-1n/leftovers-15-review`, by
Claude Sonnet 5.6, which did not build it. No app code changed here. One test was repaired (`b5653c36`).

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| 1 | minor, test, **fixed** | `e2e/b3x-ink-extras.spec.ts:760` | "measured before the first draw" was a test fault: it stretched the 60 ms redraw debounce to 600 ms and raced it. It failed 18 of 45 runs in one repeat run. It now holds the redraw until the test releases it. |
| 2 | minor, not from this change | `src/app/settings/Settings.module.css` (nav) | At 820 pt and 200 % text the Settings nav labels overlap each other ("Toolbar & presets" runs into "Sync & storage"), "General & appearance" is clipped and the "Appearance" row label runs under its segments. `docs/KNOWN_ISSUES.md` lists clipping there, not overlap. Worth its own task. |
| 3 | minor, not from this change | Settings → Handwriting search | At 320 pt and 200 % text the "Download (83 MB)" button runs off the left of its card. Seen in a probe picture. |
| 4 | nit, already recorded | `src/features/templates/custom.ts:250` | A storage failure while importing a picture as a page template still shows nothing (the new KNOWN_ISSUES entry is right). |

## Checked

**Caret fix** (`src/engine/core/engine.ts`, `measuredOnScreen`): holds.
- The only caller that passes the flag is the text editor (`src/features/text/controller.ts:372`). The other caller,
  `src/engine/zoomBox/controller.ts:318`, passes current `toClient` numbers and behaves as before.
- `drawnView` is set where the world transform is written, after the animation step, so it is the view the DOM shows.
  A pan that is replaced, clamped or cancelled is covered, because the correction uses the camera's actual view.
- Temporary property test, 600 random sequences of zoom, pan, fit width and page scroll before a frame: the corrected
  reveal ended within 1 px (pixel snapping) of a reveal from fresh numbers.
- Temporary browser probe, `webkit-landscape` and `chromium-landscape`: four new lines, deleting them, undo between
  characters, a wheel scroll then typing, and a long line after the zoom shortcut, each in one frame. The caret stayed
  on screen every time and the canvas box was not scrolled.
- Selection handles do not call `reveal`. Two boxes share one camera and one drawn view.
- One small change of timing: a keystroke in the same frame as a page jump now brings the caret back at once, not at
  the next keystroke.

**Image message:** a failed decode or encode still says "damaged or unsupported"; only a failed `blobStore.put` says
"couldn't be saved". PDF import and insert already report storage failures separately. A full disk does not reach
either toast: the store keeps retrying and reports `storage.full`.

**Escape, titles, sheets:** the licences search behaves as described. No Settings section title is cut off at 320, 545,
700 or 820 pt at 100 or 200 % text (measured, and pictures viewed). Pen (worker's picture) and Highlighter (own
picture) options fit at 320 pt.

**Baselines:** both are 320×800; below the header the new one is the old one moved down 8 px, with 17 (light) and 19
(dark) differing pixels in the bottom four rows. No other baseline changed. `8be815c3` and `3006dd82` cancel out:
`src/engine/core/dom.ts` equals `c2e386eb` and the added test lines are gone.

**Fail first:** with `c2e386eb`'s `src/`, the two new unit tests and seven browser tests (`b5-text` one frame,
`b6-images`, `search-field`, three in `t14-reflow`, `q2-a11y-audit` Pen options) fail. All pass on the head.

## Checks

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass (`e93ba336`; the repaired spec checked again after its change) |
| Unit tests, all | 442 files passed, 1 skipped; 5,922 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass |
| `b5-text`, `b6-images`, `search-field`, `t14-reflow`, `q2-a11y-audit`, `b3x-ink-extras`, `v1-visual-baselines`, `editor-camera`, all projects | 257 passed, 20 skipped, 0 failed |
| Repaired `:760` with a forced 700 ms delay, then 30 repeats on 3 projects | 3 passed; 90 passed |
| `:311`, 15 then 40 repeats on 3 projects | 45 passed; 120 passed |

## Unproven

- The `ResizeObserver loop` error at `b3x-ink-extras.spec.ts:311` did not come back in 165 repeats (`webkit-landscape`,
  `webkit-portrait`, `chromium-landscape`). Which observer raised it, and whether app or test is at fault, is unknown.
  The message is raised by the page, so a test-only cause is not likely.
- Nothing ran on a real iPad: the on-screen keyboard, dictation, IME composition and pinch while typing.
- The WebKit `scrollTop` shift of the canvas box (recorded in KNOWN_ISSUES) was not reproduced or measured here.
