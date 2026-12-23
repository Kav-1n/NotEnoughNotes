# TAPE-PERF review

**Verdict: PASS.** Reviewed `git diff e9c6eed1 16998271` (`bf723161`) on 2026-12-23. No product code changed.

## The cache

`tapeStates` is a `WeakMap` from a stored record (`Uint8Array`) to `covered` / `revealed` / `other`. It can only go
stale if a stored array is edited in place.

- `setStroke` (`src/model/page.ts:580`) stores a copy; every writer in `src/` builds new bytes.
- Readers of `page.stroke(id)` decode or copy. The workers that take transfer lists get packed copies
  (`packStrokes`) or image bitmaps, so no stored array is detached.
- `decodeStroke`, `canRender` and `isTapeRevealed` are synchronous and depend on the bytes only, so a cached `other`
  cannot turn into tape later.

| Attempt | Result |
|---|---|
| Undo, redo, erase, reveal, move, paste, page duplicate, page switch | Right (author's test, rerun) |
| Remote reveal, add and delete; restore into a fresh document | Right (author's test) |
| Undo or a duplicate that reuses the same array | Right: the state depends on the bytes only |
| Notebook switch | A reopened document holds new arrays; decoded once, as before |
| Leak | None: values are constant strings with no reference to the key; entries go with the arrays |
| Very large page | One small entry per stored record; each call still walks the page's stroke ids |

Sync, restore, paste and duplicate are tested as the writes they make, not through their UI.

## Tests under mutation (`tapeState.test.ts`, 3 tests)

| Mutation in `toggle.ts` | Result |
|---|---|
| None | 3 pass |
| Cache check removed (`if (state === undefined)`) | 1 fails (40 decodes, 20 expected) |
| Cache keyed by stroke id, so it can go stale | 2 fail |
| Old `toggle.ts` (`e9c6eed1`) | 1 fails |

## Measurement

The raw profiles and job log are no longer on disk, so the table in `TAPE-PERF.md` was checked for consistency only.
It is consistent: the fall in script time per stroke on the dense page (58.6 to 11.4 ms) matches the fall under
`toolbarItems` (51.7 to 1.56 ms). The author's browser and build checks were not rerun.

## Findings

None.
