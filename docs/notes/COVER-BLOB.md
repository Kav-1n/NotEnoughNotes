# NEN-COVER-BLOB: "Failed to load resource" for a library cover `blob:` URL

2026-12-24. Investigation on `Kav-1n/cover-blob` (from `2cd1cc31`); fix on `Kav-1n/cover-blob-fix` (from `be01e079`).

## Verdict

A user does not see a missing or broken cover. The app did revoke a cover URL while the old `<img>` still held it,
which is enough for the logged error. The coordinator asked for the fix anyway.

## The order

In `src/features/templates/thumbnails.ts`, `putMemory` (replaced picture) and `evictIfNeeded` call
`revokeObjectURL` (before the fix) and only then notify the card, which re-renders afterwards. `LibraryCoverThumbnail` and the page
sidebar (`PageNavigator.tsx`) both show the URL with `loading="lazy" decoding="async"`. `destroy` revokes too, at
teardown.

A replacement happens when a cached picture is shown first and a newer render follows (a page changed since the
picture was made). If WebKit has started, but not finished, loading the old URL at that moment, it logs the error.

## The fix (`thumbnails.ts` only)

- A replaced or evicted URL is revoked `THUMB_REVOKE_GRACE_MS` (5 s) later.
- `destroy` revokes everything still waiting, clears those timers, then revokes the cached URLs. A URL leaves the cache
  once, so none is revoked twice.
- **Worst case:** at most `MAX_THUMB_PENDING_REVOKES` (64) URLs wait at once, on top of the cache; above that the
  oldest is revoked at once. Waiting pictures are not counted in the cache's 16 MB. A 280 px wide thumbnail of a normal
  page is at most about 443 KB even uncompressed, so about 28 MB for 64 of them; tall pages could be larger. Real ones
  are far smaller. Under that much churn the oldest could still log the error.

## Proof

1. **Unit tests.** `LibraryCoverThumbnail.test.tsx` (real service and card): no URL is revoked while a card shows it,
   and created equals revoked after the wait and after `destroy`. `thumbnails.test.ts`: the LRU test now checks the
   exact URL, not revoked before 5 s and revoked after; a new test checks the cap, and that each URL is revoked exactly
   once. All four fail on the old `thumbnails.ts` (with the two new constants added so it compiles).
2. **Browser engines** (throwaway page, one 1x1 PNG, not the app):

| Case | WebKit | Chromium |
|---|---|---|
| Lazy image, revoke just after its load starts, then swap `src` | error logged, new picture shown | no error seen |
| Eager image, revoke at once, then swap | error logged, new picture shown | error logged, new picture shown |
| Eager image, remove or swap first, revoke one macrotask later | **error logged** | no error |
| Revoke after the picture loaded | no error, picture stays | no error, picture stays |

   No `error` event reached an image that stayed on the page and got a new `src`.
3. **The real app on Playwright WebKit** (temporary spec, not committed; landscape and portrait, the first picture
   padded by 8, 32 and 128 MB):

| Source | Old URL revoked | Card still held it | Console errors |
|---|---|---|---|
| Old | at the replacement | yes, 6 of 6 | none |
| Fixed | 5 s after the replacement | no, 0 of 6 | none |

   **The console error could not be forced in the app:** the old picture had always finished loading before the
   replacement arrived. So the run shows the order is fixed, not that the `[SEC-2]` failure (1 in 20) is gone.

## Found on the way

An **ephemeral** WebKit session (what Playwright tests use) cannot store a Blob in IndexedDB ("Error preparing Blob/File data to be stored in object store"),
so thumbnails are never cached there and every cover is rendered twice on first show. A persistent WebKit profile
stores them and renders each cover once (measured in the review). That is why a replacement, and
so this error, can happen in a WebKit test with no page change. jsdom does the same. Whether real iPad Safari stores
them was not checked here; where the cache works, the second pass finds it and draws nothing.

## Checks (on the fix)

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests | 444 files passed, 1 skipped; 5,927 tests passed, 2 expected failures, 3 skipped |
| `build`, `check:bundle` (entry 195.9 of 200 KB, editor 232.6 of 250 KB), `check:deps` | pass |
| `library-core`, `b4-pages`, `s1-security`, all their projects, one queue turn | 116 passed |

No iPad, no real Safari.
