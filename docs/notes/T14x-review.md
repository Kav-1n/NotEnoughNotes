# T14x-review: T14x (HF4b palm test) and N6 (T14gh review follow-ups)

Reviewer: Claude Sonnet 5.6 (`claude-sonnet-5-6`), branch `Kav-1n/t14x-review` from `137ca540`.

| Part | Range | Verdict |
|---|---|---|
| T14x | `ead93677..137ca540` | **PASS WITH NITS** (0 blocker, 0 major, 1 minor, 0 nit) |
| N6 | `5bcf7c0d`, `0bc151cc` | **PASS** (0 findings) |

## T14x

### Finding

1. **Minor, evidence limit (nothing to change in the code).** The cause was never seen in an unforced failure. The
   full-run failures are recorded only as the "slow-palm" or "real-time palm" step (`T14d.md`, `ZOOM-SMOOTH.md`), with
   no assertion line or gesture trace, and `T14x.md` says it did not reproduce them. So "test fault" is a strong
   inference, not a proof: the old test landed its palm 1,349 to 1,449 ms after the pen, 51 to 151 ms inside a
   1,500 ms window, and a forced delay makes the same step fail. The repaired test still checks the camera rollback,
   so an app fault there would fail as `case 8 scroll not rolled back` with the last gesture (break B below). If the step
   fails again, keep that message; do not treat it as the old flake.

### Could the app be at fault: a hand resting after writing?

It is a real case, and it is the designed behaviour since HF4d, not something T14x changed. More than 1.5 s after the
last Pencil event (hover counts, `shield.ts` `seePen`), with One finger set to Scroll, a hand contact up to 112 pt
(124 pt early growth, 133 pt later) may scroll or zoom the page. It never inks, taps, undoes or moves a selection. If the
Pencil arrives within 0.75 s of the hand landing, the page is moved back; after that it is not. Larger palms and Draw
mode stay strict. It is already recorded (`docs/KNOWN_ISSUES.md`, "(HF4d) A resting hand can leave a small scroll").
How large a resting hand reads on a real iPad is **unverified**. Suggested iPad step for Kavin: write, wait 3 seconds,
rest the writing hand, and see whether the page moves.

### Are palms tested as strictly as before?

Yes. Sizes, event offsets and assertions of cases 5 to 9 are the same. Cases 5 and 6 were already dispatched in one call
with stamped times. Cases 7 to 9 now take their times from the stamps, with real waits between events kept. Each pen-window
case draws its own pen line 400 ms before the touch. No retry, new fixed sleep or wider limit.

Break proofs on `webkit-landscape`, `-g HF4b`, each reverted:

| Break in `src/engine/palm/shield.ts` | Result |
|---|---|
| A: pen window closes at pen lift (`return penDownAt(t);`) | **failed** at case 5, `reason: 'size', pointerId: 700` |
| B: no rollback for a late size palm (`touchMove`) | **failed** `case 8 scroll not rolled back`, 85.3 pt off |

The forced-delay proofs in `T14x.md` were not re-run.

## Conflict with `Kav-1n/t14t-recheck` (`0a33f204`): exact resolution

Only `e2e/gestures-touch.spec.ts` conflicts, in two hunks (case 8 and case 9). Checked with
`git merge-tree --write-tree`, both directly and with `0a33f204` first joined to train 14 (`7bdd8f4f`). Each branch alone
merges cleanly into train 14; whichever goes in second hits this conflict.

In **both** hunks:

1. Keep the **T14x** side (`137ca540`, the one with `stampedTouch`) and delete the other side (`penLine`, `settlePen`,
   `idleTopPt`, `runRealTimeTouch`). Which side is "ours" depends on the merge order.
2. In the kept text, change its first line: `const topBeforeSlowPalm = await settledTopPt();` becomes
   `const beforeSlowPalm = await idleTopPt();` (case 9: `const topBeforeEarlyPalm = await settledTopPt();` becomes
   `const beforeEarlyPalm = await idleTopPt();`).

Change nothing else: Git already takes `stampedTouch`, `idleTopPt`, `expectRolledBack` and the two `expectRolledBack`
calls. `git hash-object e2e/gestures-touch.spec.ts` must then print `4bff95ecb86eac0e8c6c868f58d2d6b79d9cb3da` (true in
both orders, as long as nothing else has changed that file). Or run this on the conflicted file:

```sh
python3 -I - e2e/gestures-touch.spec.ts <<'PY'
import re, sys
src = open(sys.argv[1]).read()
def pick(m):
    a, b = m.group(1), m.group(2)
    side = a if 'stampedTouch' in a else b
    for name in ('SlowPalm', 'EarlyPalm'):
        side = side.replace(f'const topBefore{name} = await settledTopPt();', f'const before{name} = await idleTopPt();')
    return side
out, n = re.subn(r'^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n', pick, src, flags=re.S | re.M)
assert n == 2, n
open(sys.argv[1], 'w').write(out)
PY
```

The resolved file passed Prettier, ESLint and `tsc`, and the whole spec on `webkit-landscape`, `webkit-portrait` and
`chromium-landscape` (38 passed, 19 skipped, one run).

## N6

- **Minor 1 (no test for the resize-pill branch): closed.** `handles.test.ts` covers both pills and a rotated box;
  `integration.test.ts` arms the end pill, checks a 125 pt palm and a 93.8 pt relaxed touch change nothing, then a
  fingertip tap and one Undo. Swapping the sign in `handles.ts` fails 4 tests. Ignoring the palm verdict in
  `controller.ts` fails 5; ignoring the relaxed verdict fails 3. Coverage was not measured.
- **Nit 2 (e2e did not check a relaxed touch): closed.** The new step passes on `webkit-landscape` and
  `chromium-landscape`; letting a relaxed touch through makes it fail (`t14-palm.spec.ts:137`, width 284.5 against
  134.5).
- Unit tests at `0bc151cc`, detached: `handles.test.ts` and `integration.test.ts` 67/67. `0bc151cc` merges cleanly into
  train 14 (`7bdd8f4f`).

## Checks

One `heavy.sh` job (ticket 248, 292 s, `E2E_PORT=4977`, `--workers=2`): the merged spec, breaks A and B, and the N6 e2e
with its break, each on a fresh `build:e2e`. All temporary edits were reverted and the tree left clean. Unit tests,
Prettier, ESLint and typecheck ran directly.

One slip: I listed folder names under other worktrees' `test-results/` while looking for old failure traces. No file
there was opened or changed.
