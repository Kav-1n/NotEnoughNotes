# T14t-recheck: re-check of the repaired unreliable tests

- **Verdict:** **PASS WITH NITS** (0 blocker, 0 major, 0 minor, 1 nit)
- **Head reviewed:** `d2dacc56`, branch `Kav-1n/t14t-recheck`. Reviewer: Claude Sonnet 5.6 (`claude-sonnet-5-6`).
- **Range:** `1590bcc3..d2dacc56`, T14t's own base. The merge base with `Kav1n/feat-notenoughnotes-ipad-app` is
  `8b45654a`, but `8b45654a..1590bcc3` is earlier train work, not T14t, and was not re-reviewed. The rescued commit
  `92a7c4ca` is inside the range.

## Findings of `T14t-review.md`

| # | Finding | Status | Where |
|---|---|---|---|
| 1 major | SEC-7 regex never matched | Fixed | `e2e/s1-security.spec.ts:1037-1039`. Checked against `splitErrorMessage` (`coreBundle.js:9628`): new regex matches the split string, the first one does not. False-alarm open issue gone from `T14t.md`. |
| 2 major | hf2 Step 3 raced the pen lockout | Fixed | `e2e/hf2-ink-sharpness.spec.ts:588-605` waits on the page clock past `endStamp + 320`; `endStamp` returned at `:491`; lockout at `router.ts:444,667`. 10/10 on `chromium-landscape`. |
| 3 major | hf4d Step 5 stale settle poll and page gap | Fixed | `e2e/hf4d-pen-window.spec.ts:227-242`: one wheel step to the top, poll `topPt` 0, then draw. |
| 4 minor | No b6 repeats; d4d count | Fixed | `docs/notes/T14t.md:37` and the Fix round 1 repeats table; repeated here, 10/10. |
| 5 nit | b6 editor scoped by text | Fixed | `e2e/b6-images.spec.ts:239,256` scope by `role="textbox"` (`liveEditor.ts:87`). |
| 6 nit | Citations | Fixed | `HF4c.md:313-315`, `HF4e.md:200`, `T14t.md:14,40`. |

## Weakened tests

No assertion was removed, and no retry, skip or soft expect was added. Changes that allow more, all acceptable:

- `hf3-hold-snap`: pulse bound 600 ms to 2 s. The 280 ms lifetime stays pinned by `tipPulse.test.ts:91-92` (250 to 300).
- `hf2` `waitForSettledTiles`: polls until tiles align instead of one read after 300 ms. A permanent misalignment still
  fails.
- `d4d` and `SEC-7`: one narrow error allowance each.
- `gestures-touch` cases 8 and 9: same 2-unit bound, now polled on the live transform, then the snapshot.
- The only fixed sleep near the new code (`hf4d` `waitForTimeout(400)`) predates T14t.

## hf4d Step 5

- **What it guards:** after a pen stroke commits, a 104.2 pt touch inside the 1500 ms pen window is rejected as a size
  palm and the camera does not move. All five assertions are unchanged from the old step; only the setup before them
  differs. At `topPt` 0 the upward drag can still scroll, so the camera assertion is not satisfied by the page edge.
- **Break proof:** `src/engine/palm/shield.ts:334` temporarily changed to `return penDownAt(t);` (the window closes when
  the pen lifts), rebuilt, `-g "strict inside"` on `webkit-landscape`: **failed** at
  `hf4d-pen-window.spec.ts:250`, expected `"palm"`, received `"drag1"`. Restored with `git checkout`, rebuilt; tree
  clean.
- **What the new setup no longer exercises:** the wheel stops any fling before the pen lands. The base version could
  draw while the camera still glided, but never asserted that case on purpose (it was the flake). This is not counted as
  a finding.

## Nit (for the author)

1. `e2e/hf3-hold-snap.spec.ts:409`: the `PULSE_GONE_MS` comment is one 240-character line; wrap it like the rest of the
   file (Prettier does not wrap comments).

## Checks

One `heavy.sh` job (ticket 201), `E2E_PORT=4977`, `--workers=2`:

| Check | Result |
|---|---|
| `npm run build:e2e` | pass |
| `hf2-ink-sharpness`, `chromium-landscape`, `--repeat-each=5` | 10/10 |
| `b6-images`, the two text box `[IMG-1]` tests, `chromium-landscape`, `--repeat-each=5` | 10/10 |
| `hf4d-pen-window`, `webkit-landscape` and `webkit-portrait`, `--repeat-each=5` | 20/20, no failure |
| `s1-security` `SEC-7`, `webkit-landscape` and `webkit-portrait`, `--repeat-each=5` | 10/10 |
| Break proof (above) | failed as expected |

The SEC-7 passes do not show the cancelled load occurred in these runs; the regex check above is what covers it.

Run directly: `format:check`, `typecheck`, `lint` pass; Vitest `src/features/audio` and `tipPulse.test.ts` 35/35.

`hf4d` was run on both WebKit projects because it had failed on each (`HF7-review.md:72` portrait; `C3.md` and
`T14t.md` landscape).
