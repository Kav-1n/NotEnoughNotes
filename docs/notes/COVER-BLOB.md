# NEN-COVER-BLOB: "Failed to load resource" for a library cover `blob:` URL

2026-12-24. Branch `Kav-1n/cover-blob` from `2cd1cc31`. **No app code changed.** One unit test and this note.

## Verdict: harmless to the user

The app does revoke a cover URL while the old `<img>` still holds it, and that is enough for the logged error. It does
not leave a missing or broken picture: the card moves to the new picture straight after.

## The order

In `src/features/templates/thumbnails.ts`, `putMemory` (replaced picture) and `evictIfNeeded` call
`revokeObjectURL` and only then notify the card, which re-renders afterwards. `LibraryCoverThumbnail` and the page
sidebar (`PageNavigator.tsx`) both show the URL with `loading="lazy" decoding="async"`. `destroy` revokes too, at
teardown.

A replacement happens when a cached picture is shown first and a newer render follows (a page changed since the
picture was made). If WebKit has started, but not finished, loading the old URL at that moment, it logs the error.

## Proof

1. **App code** (`LibraryCoverThumbnail.test.tsx`, real service and card, fake worker): each replaced URL is revoked
   while the card still points at it; afterwards the card shows the newest, live URL; after `destroy` the revoked list
   equals the created list. An evicted card falls back to the paper preview. This records today's order; it passes on
   the unchanged source and is not a fix test.
2. **Browser engines** (throwaway page, one 1x1 PNG, not the app):

| Case | WebKit | Chromium |
|---|---|---|
| Lazy image, revoke just after its load starts, then swap `src` | error logged, new picture shown | no error seen |
| Eager image, revoke at once, then swap | error logged, new picture shown | error logged, new picture shown |
| Eager image, remove or swap first, revoke one macrotask later | **error logged** | no error |
| Revoke after the picture loaded | no error, picture stays | no error, picture stays |

   No `error` event reached an image that stayed on the page and got a new `src`.
3. **Why nothing is seen** (by reading, not measured): the notification follows the revoke in the same task, so React
   swaps `src` before the next paint. The covers have `alt=""`, so there is no broken-image label either.

Not shown: the `[SEC-2]` failure itself was not reproduced in the app, and which cover replacement caused it in that
run is inferred. No iPad, no real Safari.

## Proposal (not done; the coordinator decides)

The test error is a real early revoke, so I did not filter it out of the specs. If the flake is worth removing:

- In `thumbnails.ts`, revoke replaced and evicted URLs after a grace period (about 5 s) instead of at once, and have
  `destroy` revoke everything still waiting. Every URL is still revoked; old pictures live a few seconds longer.
- `setTimeout(0)` is **not** enough: WebKit keeps loading after the `<img>` has moved on (table, row 3).
- It needs the LRU test in `thumbnails.test.ts` to use fake timers, and adds a few bytes to a lazy chunk, not the
  Library entry.

Leaving it as it is costs an occasional red `[SEC-2]` run on WebKit (1 in 20 seen).

## Checks

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests | 444 files passed, 1 skipped; 5,926 tests passed, 2 expected failures, 3 skipped |
| `build`, `check:bundle` (entry 195.9 of 200 KB, editor 232.6 of 250 KB), `check:deps` | pass |
| `library-core`, `b4-pages`, `s1-security`, all their projects | 116 passed |

There is no browser spec for library covers alone; `library-core` and `b4-pages` are the closest.
