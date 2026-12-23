# T14u review — search idempotence, INDEX_VERSION 2, guides property 2

Reviewer: claude-sonnet-5-6 · branch `Kav-1n/t14u-review` at `6d382c13` · commits 07b3ecf9, 0d1cfaab, 947e1271,
6d382c13 · no product code changed.

## Verdict: PASS WITH NITS

The fix is correct and matters more than the author's note says. MiniSearch runs `processText` again on the already
processed query terms, so the old non-idempotence lost real searches. Querying each segmented word of ten sentences
(Japanese, Korean, Thai, Chinese, Lao, Khmer, Burmese) against its own page: **old 75/82, new 82/82**. For example,
`เครื่อง`, `โรงเรียน`, `รองเท้า` and `ご飯` returned nothing before and are found now.

## Findings

1. **Low (docs): the note's scope claim is wrong.** `docs/notes/T14u.md` says ordinary Japanese, Chinese and Thai
   terms and stored indexes do not change. NFKD plus mark removal "changes" any word with a dakuten, Thai or Lao tone
   mark or vowel sign, Khmer sign, or Hangul syllable, so those are segmented again. Seen: `んで`→`ん,て`, `โรงเรียน`→`โรง,เรยน`,
   `เครื่อง`→`เค,รอง`, `ご飯`→`こ,飯`, `ខ្មែរ` in a sentence→`…,ខ,មរ`. This is why the searches above now work, and the
   version bump covers the stored indexes, so no code change is needed.
2. **Low (precision): short fragments.** A query such as `เครื่อง` is now `เค AND รอง` (prefix match), so it can
   match a page holding those pieces in different words, and highlights words that yield either piece. A follow-up
   could segment before removing marks. Not a regression in recall.
3. **Low (cost): understated.** Per 13 400 characters, old → new: Japanese 13–15 → 24–27 ms, Korean 8 → 16 ms,
   Thai 4–8 → 18–26 ms, Khmer 10 → 36 ms (the note says 9 → 16 ms). One 100 000-character run of `㌥`: 0.24 → 2.0 s;
   of kana with dakuten: 0.2 → 0.6 s. Linear, in the worker (main thread only in the fallback). Latin unchanged.
4. **Nit (test): the version bump is not pinned.** With `INDEX_VERSION` back at 1, all 198 tests pass, because the
   old-record test writes `INDEX_VERSION - 1`. Writing the literal `indexVersion: 1` makes that test fail on the
   revert (checked).
5. **Nit (test): two parts of the fix are untested.** Removing the recursion in `resplit`, or the
   `normalized !== segment` guard, keeps all tests green. Without the recursion the full code-point scan and the
   100 000-run fuzz give the same results, so I found no input that needs it.
6. **Nit (pre-existing edge): idempotence is not total.** `"\u3099\u19da"` fails on the Segmenter path, and 610
   scanned strings fail on the regex fallback: a lone U+3099 next to a non-decomposing "other number" (`৴`, `௰`, …).
   The mark selects the dictionary path and then vanishes. No realistic text does this. The note's "fallback has no
   gap" is therefore slightly too strong, and so is the doc comment on `processText`.
7. **Note (pre-existing):** a Khmer word in the middle of a sentence may still not be found when typed alone (`ខ្មែរ`
   against `ភាសាខ្មែរ`: no hit, old and new), because ICU cuts the two contexts differently.

## Index rebuild (read of `indexer.ts`, `persist.ts`)

- Safe: it only reads notes, the local `derived` PDF text and handwriting text, and writes only the `search` store.
  It works offline.
- A version-1 record is ignored; pages re-extract one per `indexing` slice, never during pen contact, open notebook
  first. A notebook's record is written only when none of its pages are pending, so no partial index is stored.
- Big library: until a notebook is rebuilt its pages give no hit (as on a first start). Closing the app mid-notebook
  restarts that notebook.
- Two tabs: only the lock holder writes. During an app update an old and a new tab would each ignore the other's
  records and rebuild; no user data is at risk. (By reading the code; no two-tab browser run.)

## Guides property tests

Not loosened without reason. Both app callers (`state.ts:432`, `transform.ts:330`) pass `snapThresholdPt`, clamped to
1–12 pt, so the narrower threshold generator matches real input. `guide.at` within 1e-9 mirrors `TIE_EPS`; axis,
source and the delta bound are still exact as before, and two counterexamples pin the behaviour. `guides.ts` is
unchanged, so there is no fix to revert. A second guides move of under 1e-9 pt remains (KNOWN_ISSUES text in the
author's note).

## Checks

| Check | Result |
|---|---|
| `vitest run src/features/search src/engine/selection/guides.test.ts --maxWorkers=2` | 17 files, 198 pass |
| guides property 2, `VITE_GUIDES_P2_RUNS=100000` | pass |
| `npm run typecheck` | 4 projects pass |
| `npm run lint` | 0 warnings |
| Mutation: no `resplit` | 8 tests fail |
| Mutation: no `aloneTerms` | 2 tests fail |
| Mutations: version 1, no recursion, no changed-guard, no cache clear | survive (findings 4, 5) |
| Probes: all code points to U+3FFFF in contexts; 100 000-run multi-script fuzz | fuzz: new 0 failures, old 6482 |
| Offsets: emoji, astral, halfwidth kana, combining marks | correct |

Mutations and probes ran in a `/tmp` copy, removed afterwards. No browser or build run: no finding needed one.
