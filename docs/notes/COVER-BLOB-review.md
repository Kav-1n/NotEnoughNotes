# NEN-COVER-BLOB-REVIEW: `2cd1cc31..6d43c391`

2026-12-24. Branch `Kav-1n/cover-blob-review` (from `6d43c391`). No app code changed.

## Verdict: READY

No defect found that the change adds in any reachable case. Three minor points and one older problem are below.

## Findings

1. **Nit, theoretical** — `src/features/templates/thumbnails.ts:355-372` with `:337`. `evictIfNeeded` queues every
   evicted URL and notifies the cards only after the loop. If one loop evicted more than 64, the oldest would be revoked
   while its card still showed it. That needs `setMinEntries` to have been 129 or more and then drop (or one picture of
   nearly 16 MB). From the sidebar's formula (`PageNavigator.tsx:578`, at most 5 columns) that needs about 13 visible
   rows, so an iPad does not get there. Found by reading; not forced.
2. **Nit** — `thumbnails.ts:43`. Waiting URLs are limited by count, not bytes. 64 × 280 × 396 × 4 = 28.4 MB (27 MiB)
   is right for A4; Letter, A5, square and widescreen are about the same or smaller. A much taller page (an imported
   PDF, say) can exceed it. The author's note says so.
3. **Nit, note wording** — `docs/notes/COVER-BLOB.md`, "Found on the way". It is not Playwright WebKit as such: only an
   **ephemeral** session refuses Blobs. A persistent WebKit profile stores them and renders each cover once (below).
4. **Medium, older than this change** — `src/features/templates/ui/LibraryCoverThumbnail.tsx:26-41`. A card asks for
   its cover only when it mounts or the service changes. A card whose picture is evicted while it stays mounted shows
   the paper preview until it mounts again. The library windows only above 100 entries
   (`src/app/library/VirtualCollection.tsx:4`) and the cache holds 64, so 65 to 100 notebooks should hit this. The unit
   test "an evicted picture" shows the fallback; not tried in a browser with that many notebooks.

## The six checks

1. **Revoke exactly once.** Replace and evict queue the URL after it leaves the cache; `destroy` flushes the queue, then
   the cache. All three `createObjectURL` calls in the service follow an `isDestroyed()` check with no `await` between,
   so none is made after `destroy`. A throwaway test destroyed the service at each of 61 steps of 8 pages' work: every
   created URL was revoked once, none was created afterwards (also with new `requestPage`/`requestNotebookCover`), and
   no timer was left. There is no delete call: a deleted page's picture stays until evicted or destroyed, within the
   cache limits. The cap cannot revoke a shown URL except in finding 1.
2. **Background page.** The cap is applied synchronously in `revokeLater`, so it does not depend on timers. With timers
   frozen and 300 pages (`maxEntries` 64), at most 64 URLs waited. Memory stays limited as in finding 2.
3. **Other early revokes.** None for covers or page thumbnails: `thumbnails.ts` is the only place that makes or revokes
   them. The other `revokeObjectURL` calls are for downloads, image decoding, audio and the selection preview.
4. **Tests.** The LRU test is stronger: "at least one revoked" became "none before 5 s, then exactly the evicted URL,
   all three after `destroy`". No other assertion was removed. With `thumbnails.ts` from `be01e079`, the four changed or
   new tests fail, with and without the two constants added (19 others pass).
5. **Double render.** Measured on the built app, 4 covers, first and second library load alike:

   | Browser session | Blob in IndexedDB | URLs made | Revoked after 12 s |
   |---|---|---|---|
   | Chromium, ephemeral | stored | 4 | 0 |
   | Chromium, persistent | stored | 4 | 0 |
   | WebKit, ephemeral (what the tests use) | `UnknownError Error preparing Blob/File data` | 8 | 4 |
   | WebKit, persistent | stored | 4 | 0 |

   So Chromium does not render twice. **Real Safari, from WebKit's bug tracker, not tested on a device:** Private
   Browsing refuses Blobs ([198278](https://bugs.webkit.org/show_bug.cgi?id=198278),
   [286561](https://bugs.webkit.org/show_bug.cgi?id=286561)), and there was a Safari 17 regression in private mode
   ([268037](https://bugs.webkit.org/show_bug.cgi?id=268037)). A normal tab or home screen app should behave like the
   persistent profile (unverified).
6. **Gates** (one queue turn for build, bundle and browser specs):

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint`, `check:deps` | pass |
| All unit tests | 444 files passed, 1 skipped; 5,927 tests passed, 2 expected failures, 3 skipped |
| `build`, `check:bundle` | pass; entry 195.9 of 200 KB, editor 232.6 of 250 KB |
| `library-core`, `b4-pages`, `s1-security`, all their projects | 116 passed |

The first `typecheck` and `lint` run failed only on my own temporary probe spec; both passed after it was removed. The
first unit run was cut off by my tool's 10-minute limit and was run again in full.

## Unproven

- No iPad, no real Safari (private or normal).
- That the `[SEC-2]` "Failed to load resource" flake (1 in 20) is gone: it was not forced in the app by the author and
  I did not repeat-run it.
- That 5 s is enough for a very slow image load.
