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

## COVER-EVICT: blank covers with 65 to 100 notebooks (review finding 4)

Branch `Kav-1n/cover-evict`, from `06260223`. An older fault: the cache held 64 pictures, the Library mounts every card
up to 100 entries, and a card asks for its cover only when it mounts. An evicted card stayed on the paper preview.

**Fix** (`evictIfNeeded` in `thumbnails.ts`): a cover that a mounted card shows is never evicted and does not count
against the 64 entries or 16 MB. Nothing is requested on eviction, so cards cannot evict each other in a loop. The page
sidebar keeps the whole limit to itself, and `setMinEntries` is unchanged (it is one shared value that the sidebar sets).

**Real app** (temporary spec, not committed): 80 notebooks with 30 strokes each plus Welcome, 1180x820; Chromium and
WebKit, both with a persistent profile. Scroll to the end and back.

| | Blank on screen at the top | Cards with no picture | Pictures made in one page load |
|---|---|---|---|
| Before, Chromium | 8 of 8 | 17 of 81 | 243 first load, 324 after a reload |
| Before, WebKit | 8 of 8 | 17 of 81 | 154 first load, 324 after a reload |
| After, both | 0 of 8 | 0 of 81 | 81 (one per card) |

After the fix the count stayed at 81 through the scrolls and 12 s idle, so there is no endless rendering. Opening an
80-page notebook's sidebar afterwards showed every mounted page card with a picture (6, then 10), and the Library still
had no blank cover on the way back.

**Memory, 100 notebooks:** the cache holds at most one picture per mounted card (100) plus 64 others (at most 16 MB),
and at most 64 URLs wait to be revoked. Measured: 81 live pictures were 106 to 112 KB, so 100 are about 140 KB.
Theoretical ceiling, at 443 KB each uncompressed: 44 + 16 + 28 = about 88 MB (tall pages could be larger). Above 100
entries the Library mounts only the cards near the screen, so only those are held. After the Library closes, its
pictures stay until the next one is stored, which trims the cache to 64 again.

**Finding 1 of the review** (more than 64 evicted in one pass revokes the oldest at once) can now happen: the first
picture stored after leaving a large Library may evict over 64. By reading, none of those is on screen: no card shows
those covers any more, and the sidebar's visible pages were requested last, so they are the newest. Not changed.

**Test:** `LibraryCoverThumbnail.test.tsx`, "mounted cards keep their pictures past the limit": fails on `06260223`
(1 picture of 3 shown). It replaces the earlier "evicted picture" test, which asserted the fallback.

**Checks:** `format:check`, `typecheck`, `lint`, `check:deps` pass; unit tests 444 files passed, 1 skipped (5,928
passed, 2 expected failures, 3 skipped); `build`, `check:bundle` (entry 195.9 of 200 KB, editor 232.6 of 250 KB);
`library-core`, `b4-pages`, `d4b-library`, `s1-security` on all their projects, one queue turn: 146 passed. Not tried:
over 100 notebooks in the app, an iPad, real Safari.
