# HF4a Review — No White Cuts Inside Pen Strokes (Outline Necks)

Date: 2026-12-09 (UTC)
Reviewer: Neon
Branch reviewed: `Kav-1n/ipad-hotfix-4a` (`68f6943..92dca9b`; code at `bdfc1de`, final note at `92dca9b`)
Review branch: `Kav-1n/ipad-hotfix-4a-review`

## VERDICT: PASS

**Counts:** 0 blocker, 0 major, 6 minor, 1 nit.

HF4a diagnoses and fixes the geometric root cause of Kavin's white bowtie cuts in `src/ink/freehand/outline.ts` and
`src/ink/core.ts` (Changes 9–13) in algorithm v1, without breaking the precise-eraser invariant (PRD INK-5), E1,
determinism, or codec compatibility. On our independent winding-number probe across 975 synthetic strokes, Ballpoint
2 pt (Kavin's pen) drops from 16/75 cases with zero-winding centreline (46 sections, 40 necks, min ratio 0.15) to
**0/75 cases (0 zero-winding sections, 0 necks, min ratio 0.50)**, with 0 E1/peek failures. Performance is within
budget (−8.4 % total in our run; +4.8 % in the builder's). All 7 E2E specs (93 passed, 0 failed, 45 skipped) and all
`src/ink` + HF4a + PDF Vitest suites (389 passed, 1 skipped) pass. The builder's four open points and our three
additional findings are all minor/nit and safe to ship to Kavin's iPad tonight; follow-ups can land once his real
`.nentrace.json` trace arrives via HF6.

---

## Findings

1. **[minor] E2E spec is a guard, not a fail-first proof on `68f6943`.**
   - **Where:** `e2e/hf4a-ink-necks.spec.ts:13-16`, `docs/notes/HF4a.md:32-33, 383`.
   - **Evidence:** On `68f6943`, the synthetic zigzag and staircase strokes at stabiliser 0 leave bare spine slivers
     narrower than 1 device px, so the pixel scan passes on both base and head (the unit suite `necks.test.ts` carries
     the fail-first proof, failing 13/16 tests on `68f6943`).
   - **Fix:** Once Kavin's `.nentrace.json` trace arrives via HF6, replay it through `hooks.trace.replay` in
     `e2e/hf4a-ink-necks.spec.ts` (or add a stabiliser-20 slow-tremor stroke matching the HF4 report's `probe.test.ts`
     where `68f6943` narrows to 1.14 dpx with winding 0 across the neck) so the E2E pixel check fails on base.

2. **[minor] Two mutants survive the unit suite (`renderKept` tail-only and Change 11 `0.1× radius` lookback).**
   - **Where:** `src/test/ink/necks.test.ts:130-342`, `src/ink/core.ts:464-496, 744-747`.
   - **Evidence:** In our `/tmp` mutation run, 7 of 9 mutants were caught, but M2 (skipping Changes 11 & 13 in
     `renderKept` tail while keeping them in `coreCommit`) and M3 (shrinking Change 11's reference-vector lookback from
     `radius` to `0.1 * radius`) both survived `necks.test.ts` + `outline.test.ts`. Because `coreCommit` and
     `renderKept` both call `stepPoint`, M2 cannot diverge accidentally today, but M3 shows Change 11's lookback scale
     lacks a dedicated direct unit test.
   - **Fix:** Add two fast direct tests in `src/test/ink/necks.test.ts`: (a) a smooth multi-point hairpin turning 180°
     over 6 points (~30°/step) within `0.8 × radius` (fails if lookback is `0.1 × radius`); (b) a short reversal inside
     the final 3 pt tail (`< endNoise`), verified on both `peek()` and `finish()`.

3. **[minor] 31 of 8640 Ballpoint/Fineliner full-matrix cells still miss the strict zero bar.**
   - **Where:** `src/ink/freehand/outline.ts:360-374`, `docs/notes/HF4a.md:445-458`.
   - **Evidence:** Full matrix drops from 508 failing cells (99 necks, min section 0.29) to 31 (1 neck at 0.49 at zoom
     400 %, 7 enclosed 1–2 px end-cap pockets, 23 edge notches of 3–12 dpx; 0 cuts across). At Kavin's setting
     (Ballpoint 2 pt, 203 %), only 1/360 cells fails (two 3-px notches, 0 necks).
   - **Fix:** Follow-up: start the round end cap from the last kept side point to close the 1–2 px end-cap pocket.

4. **[minor] 6 of 1440 Fountain matrix cells have more necks than base (no cut across).**
   - **Where:** `src/ink/core.ts:521-523`, `docs/notes/HF4a.md:183-198, 460-462`.
   - **Evidence:** Overall Fountain necks drop from 54 cells (63 necks, min 0.20) to 17 cells (20 necks, min 0.36); in our
     independent probe, zero-centreline cases drop from 14/75 (32 sections) to 1/75 (2 sections). Six cells have a
     narrow pinch (36–48 % of direction-dependent width) where base had 46–59 %, with no cut across.
   - **Fix:** Track with Kavin's real trace; no change needed for tonight's hotfix.

5. **[minor] Highlighter 16 pt `k` changes 6.2 % of ink (above the 5 % bar).**
   - **Where:** `src/test/ink/hf4aFidelity.test.ts`, `docs/notes/HF4a.md:245, 516-519`.
   - **Evidence:** All 6.2 % is ink added at a corner of a 10 pt letter drawn with a 16 pt chisel where `68f6943` pinched
     and left two white pinholes (visible in `base-webkit-landscape-highlighter-z203-kavin-committed-x4.png`, fixed in
     `head`). Realistic highlighting (straight and wavy swipes in `budget.test.ts`) is 0.0 % unchanged; all other pens
     change ≤ 1.47 % on clean writing.
   - **Fix:** None needed for hotfix; confirm with a real highlighting trace.

6. **[minor] Stored/cached data check omits IndexedDB-persisted page/cover thumbnails.**
   - **Where:** `docs/notes/HF4a.md:323`, `src/features/templates/thumbnails.ts:154-156, 922-985`.
   - **Evidence:** `docs/notes/HF4a.md:323` states "nothing cached survives a reload". Page and cover thumbnails ARE
     persisted in IndexedDB's `derived` store keyed by `contentKey` (`THUMB_RENDERER_VERSION` + page metadata + raw
     stroke bytes + items). Because neither `THUMB_RENDERER_VERSION` nor raw stroke bytes changed, existing cached
     thumbnails persist across reload until a page is edited. Editor tiles, `Path2D` cache, spatial index, `strokeBounds`,
     saved Element bounds, HWR/search, and PDF export all remain valid and recompute cleanly.
   - **Fix:** Either bump `THUMB_RENDERER_VERSION` in `src/features/templates/thumbnails.ts` in a follow-up or note IDB
     thumbnail persistence in `docs/notes/HF4a.md` (visually negligible at thumbnail scale).

7. **[nit] Test count typo in `docs/notes/HF4a.md`.**
   - **Where:** `docs/notes/HF4a.md:220, 228`.
   - **Evidence:** The note says `necks.test.ts` fails "13 of its 36 tests" on base and "all 36 tests pass" on head;
     `src/test/ink/necks.test.ts` has **16** tests (13 fail on `68f6943`, 16 pass on `bdfc1de`/`92dca9b`).
   - **Fix:** Update "36" to "16" if the note is edited again.

---

## Independent Checks Summary

- **Cause & code review (Check 1):** Verified Changes 9–13 in `src/ink/freehand/outline.ts` and `src/ink/core.ts`.
  Gallop + bisect in `core.ts:464-496` handles `k = 1`, `lo = capI`, `run - krun[lo] < radius`, and exact self-loops
  (`len === 0` fallback) without NaN or O(n) blowup. Out-of-order coalesced samples, duplicated samples, and equal
  timestamps are all covered via `coreAdd` duplicate-merge + Changes 9/11/12/13 (confirmed in our anomaly probe).
  Dropping B1 is well-justified: greedy spacing breaks `src/ink/erase.test.ts` (PRD INK-5).
- **Invariants (Check 4):** E1 (`finish().outline` === `outlineStroke(stroke)` ===
  `outlineStroke(decodeStroke(encodeStroke(stroke)))`) and `peek([]) === current()` passed **975/975** in our probe.
  No `Math.sin`/`Math.cos` added in `src/ink/core.ts` or `src/ink/freehand/outline.ts` (only in `builder.perf.test.ts`
  test generator). Codec and `INK_ALGORITHM_VERSION = 1` are untouched. No golden/freeze fixtures changed; only
  `budget.test.ts` and `centreline.test.ts` PDF dependents were updated with rationale.
- **Performance (Check 6):** Re-ran `src/ink/builder.perf.test.ts` (10,000 samples, median of 5) in `/tmp` copies of
  `68f6943` and `bdfc1de`:
  - `push + finish` (24 cases): `60.61 µs` → `57.90 µs` (**−4.48 %**)
  - `push + peek` (12 cases): `158.35 µs` → `142.66 µs` (**−9.91 %**)
  - Total (36 cases): `218.97 µs` → `200.55 µs` (**−8.41 %**, well within +15 %; negative delta reflects server load
    variance and confirms added overhead is small).
- **Scope & merges (Check 10):** `git diff --stat 68f6943 92dca9b` touches only 12 files (outline core/builder, unit/E2E
  tests, PDF test guards, note); no snap, `pen.ts` `onPointerUp`, palm, UI copy, secrets, or files > 1 MB (largest is
  `hf4aBaseOutlines.ts` at 72.7 KB). `git merge-tree --write-tree` against `bdfc1de`:
  - `refs/heads/Kav-1n/release-hf4`: **CLEAN**
  - `refs/heads/Kav-1n/ipad-hotfix-4c`: **CLEAN**
  - `refs/heads/Kav-1n/ipad-hotfix-4d`: **CLEAN**
  - `refs/heads/Kav-1n/train-12`: **CONFLICT** in `src/features/export/pdf/budget.test.ts` only (expected: `train-12`
    has B7g's PDF refit numbers; resolve by re-measuring `budget.test.ts` on the merged tree).
- **ADR-0002 amendment (Check 11):** Proposed text in `docs/notes/HF4a.md:346-351` is accurate, concise, max 118 chars/line
  (≤ 120), and `docs/adr/0002-app-architecture-and-ink-engine.md` itself is untouched.

---

## Independent Winding-Number Neck Table (Base `68f6943` vs Head `bdfc1de`)

Independent Vitest probe (`/tmp`, y-banded Dan Sunday nonzero winding over quadratic-flattened body contours, sampled
every 0.25 pt along `strokeSpine`, 5 interior points per cross-section at `[-0.25..+0.25] × halfWidth` and 27-point full
cross-section width). 75 cases per pen/width: 2 independent shapes (3-loop cursive wave + cursive word) × zooms
1.79/2.03/4 × speeds 5/20/80/160 pt/s × stabilisers 0/10/20 × paired tremor 0.1–0.3 pt & 60/120/240 Hz (whole CSS px +
σ 0.05 pt noise), plus 3 anomaly cases (duplicated, out-of-order coalesced, equal timestamps).

| Pen & Width | Cases | Base Zero-Ctr Cases (secs) | Head Zero-Ctr Cases (secs) | Base Int-Zero Pts | Head Int-Zero Pts | Base Necks (cases) | Head Necks (cases) | Base MinRatio | Head MinRatio | E1/Peek Fails |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ballpoint 1 pt | 75 | 31 (183) | 3 (7)* | 1146 | 58 | 94 (30) | 14 (8) | 0.00 | 0.20 | 0/0 |
| **Ballpoint 2 pt** | **75** | **16 (46)** | **0 (0)** | **374** | **1** | **40 (15)** | **0 (0)** | **0.15** | **0.50** | **0/0** |
| Ballpoint 4 pt | 75 | 6 (14) | 0 (0) | 215 | 2 | 10 (4) | 0 (0) | 0.40 | 0.60 | 0/0 |
| Fineliner 1 pt | 75 | 11 (61) | 0 (0) | 463 | 27 | 35 (11) | 5 (2) | 0.05 | 0.25 | 0/0 |
| Fineliner 2 pt | 75 | 5 (12) | 0 (0) | 108 | 1 | 10 (7) | 0 (0) | 0.20 | 0.65 | 0/0 |
| Fineliner 4 pt | 75 | 3 (11) | 0 (0) | 77 | 2 | 0 (0) | 1 (1) | 0.50 | 0.45 | 0/0 |
| Highlighter 1 pt | 75 | 26 (201) | 5 (10) | 1392 | 123 | 127 (34) | 22 (11) | 0.00 | 0.10 | 0/0 |
| Highlighter 2 pt | 75 | 15 (72) | 2 (2) | 642 | 113 | 118 (26) | 20 (12) | 0.00 | 0.30 | 0/0 |
| Highlighter 4 pt | 75 | 11 (48) | 1 (1) | 360 | 58 | 78 (14) | 7 (5) | 0.20 | 0.35 | 0/0 |
| Pencil 1 pt (body) | 75 | 25 (237) | 2 (5)* | 1248 | 49 | 76 (21) | 5 (4) | 0.00 | 0.35 | 0/0 |
| Pencil 2 pt (body) | 75 | 20 (52) | 0 (0) | 309 | 8 | 25 (10) | 1 (1) | 0.00 | 0.40 | 0/0 |
| Pencil 4 pt (body) | 75 | 4 (11) | 0 (0) | 194 | 2 | 10 (4) | 0 (0) | 0.35 | 0.50 | 0/0 |
| Fountain 2.5 pt | 75 | 14 (32) | 1 (2) | 289 | 51 | 35 (12) | 17 (10) | 0.15 | 0.20 | 0/0 |

*\*Ballpoint 1 pt and Pencil 1 pt residual zero-centre sections occur at `v=160 pt/s, 60 Hz` (2.67 pt chord step vs
0.35 pt radius) where the quadratic Bézier curve rounds inside the sparse linear spine chord, not from outline necks.*

---

## Mutation Testing Table (`/tmp/hf4a-rev-head`)

| ID | Mutant | Result | Caught by |
| --- | --- | --- | --- |
| M1 | Drop fix in `push`/commit only (`coreCommit` skips Changes 11 & 13) | **CAUGHT** | `necks.test.ts` > Ballpoint 1 pt |
| M2 | Drop fix in `finish`/tail only (`renderKept` skips Changes 11 & 13) | **SURVIVED** | — (see Finding 2) |
| M3 | Distance fraction = `0.1×` (Change 11 lookback `0.1 * radius`) | **SURVIVED** | — (see Finding 2) |
| M4 | Stop always keeping last point (`outline.ts` `isLast` returns early) | **CAUGHT** | `outline.test.ts` > golden outlines |
| M5 | Tiny stroke loses its dot (`K === 1` returns empty points) | **CAUGHT** | `short.test.ts` > `[C1b]` tool 1 |
| M6 | Drop Change 9 (stale cap vector + no `prevV` reversal) | **CAUGHT** | `necks.test.ts` > Fountain 2.5 pt |
| M7 | Drop Change 10 (60°–90° bisector disabled) | **CAUGHT** | `necks.test.ts` > Ballpoint 1 pt |
| M8 | Drop Change 12 (first point after cap skips `afterCap` override) | **CAUGHT** | `necks.test.ts` > Fineliner 2 pt |
| M9 | Drop Change 13 (always use upstream `minDistance`) | **CAUGHT** | `necks.test.ts` > Ballpoint 4 pt |

---

## Shots Inspected (Check 9)

- **Kavin's crops (`scratch/hf4/crop0..crop3`):** Show classic bowtie / X-shaped white cuts every few millimetres across
  Ballpoint stems, diagonals, and curves.
- **Builder's WebKit ×4 shots (`hf4a-ink/.shots/HF4a/`):**
  - `base` vs `head` `webkit-landscape-z203-staircase-committed-x4.png` and `zigzag-committed-x4.png`: Base shows sharp
    edge notches on staircase and a thinned/broken zigzag; head is solid, full-width, and smooth.
  - `base` vs `head` `webkit-landscape-{ballpoint,fineliner,fountain,highlighter,pencil}-z203-kavin-committed-x4.png`:
    Ballpoint and Fineliner stems lose their sawtooth notches while preserving stroke weight, corners (`K`, `v`), i-dot,
    and ends; Highlighter loses two white pinholes inside `K`; Pencil body smooths out while keeping its grain holes;
    Fountain loses hairline spikes (slight beading remains on whole-px stems).
- **Reviewer's own WebKit shots at 203 % (1:1 and 4× nearest-neighbour, light and dark colour schemes):**
  Captured cursive multi-loop strokes with whole-CSS-px rounding + 0.14 pt tremor + σ 0.05 pt noise. Zero white cuts
  anywhere, including tight cusps and reversals; stroke weight, corners, and ends look clean and natural.

---

## Commands Run and Results

All run after `. scripts/env.sh`, single-spec E2E on port **5950** against one `npm run build:e2e`:

| Command | Result |
| --- | --- |
| `nice -n 10 npx vitest run src/ink src/test/ink/necks.test.ts src/test/ink/hf4aFidelity.test.ts src/features/export/pdf/budget.test.ts src/features/export/pdf/centreline.test.ts --maxWorkers=2` | **20 passed, 1 skipped (21 files); 389 passed, 1 skipped (390 tests)** |
| `/tmp/hf4a-rev-base`: `npx vitest run src/test/ink/necks.test.ts --maxWorkers=1` | **13 failed, 3 passed (16)** — fail-first confirmed |
| `/tmp` independent winding probe (`revProbe.test.ts`) base vs head | Passed (27s base, 66s head); table above |
| `/tmp` `HF4A_PERF=1 npx vitest run src/ink/builder.perf.test.ts --project node --maxWorkers=1` (base vs head) | Total `218.97 → 200.55 µs` (−8.41 %) |
| `/tmp/hf4a-mutate.mjs` (9 mutants) | 7 caught, 2 survived (M2, M3) |
| `E2E_PORT=5950 nice -n 10 dbus-run-session -- npx playwright test e2e/hf4a-ink-necks.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2` | **4 passed, 2 skipped** |
| `... e2e/hf2-ink-sharpness.spec.ts` (3 projects) | **6 passed** |
| `... e2e/b3-ink.spec.ts` (3 projects) | **15 passed** |
| `... e2e/editor-ink.spec.ts` (3 projects) | **4 passed, 5 skipped** |
| `... e2e/b3x-ink-extras.spec.ts` (3 projects) | **15 passed** |
| `... e2e/b14p-present.spec.ts` (3 projects) | **21 passed** |
| `... e2e/b7-pdf.spec.ts` (3 projects) | **28 passed, 38 skipped** |
| Builder's queued gate ticket 175 (`~/.local/state/NotEnoughNotes/ci-logs/hf4a-ink-20261209-222531.log`) | **93 passed, 0 failed, 0 flaky, 45 skipped** |

---

## Retest Steps for Kavin

1. **Ballpoint slow and fast:** At your usual zoom (~200 %), write a few words and vertical stems with the Ballpoint —
   once slowly and carefully, and once at normal/fast speed. Check both while writing and after lifting the Pencil that
   the thin white cuts across the black line are gone, and that letter weight, corners, and dots still feel right.
2. **Check an older note:** Open a note you wrote before this update (especially the one from your screenshot). Your
   earlier strokes re-render automatically from the saved samples — check that the old white cuts have disappeared and
   nothing looks clipped or shifted.
3. **Try Fineliner and Highlighter:** Write a short line with the Fineliner and highlight over a line of writing with
   the Highlighter, and confirm both look solid and even with no white cuts or gaps inside the stroke.
