# C6a — two render-flag bits in ink codec v1 (hand-off note)

- **Task:** C6a, item 1 of `docs/task-specs/C6.md` (read from `Kav-1n/draft-c3-c6`, not added to this branch) with
  every `C6a` entry in its Allowed paths, Tests, Heavy-run budget and Acceptance checklist, under the coordinator's
  rulings 1–11 of 2026-12-08.
- **Branch:** `Kav-1n/c6a-codec-bits`, from `ebf92fd` (the coordinator's empty `// region C6a` blocks on top of
  `Kav1n/train-9-stage` at `ce226d3`). Never pushed; nothing merged.
- **Builder:** Antigravity claude-opus-5-5. **Date:** 2026-12-08 (UTC).

## 1. Outcome

Codec v1 now reads and writes flag bit 7 `filled` and bit 8 `dotted`; bits 9–15 stay reserved
(`RESERVED_FLAGS = 0xffff & ~0x1ff`). `StrokeStyle` gains `filled?: true` and `dotted?: true`, each `true` or absent:
the decoder sets a key only for a set bit, the encoder sets a bit only for `=== true`, `assertValidStroke` refuses
every other value (including `false`) and `normaliseStyle` copies both, so `encode(decode(b)) = b` and the total
decoder (D3) hold. There is no new codec version, shape kind, trailing field, `CURRENT_SCHEMA.pg` bump, B2 migration,
dependency or renderer change.

The tests pin rulings 3 and 4: the 16 records a pre-C6a build wrote (each tool, each shape kind, audio, simulated
pressure) decode and re-encode byte for byte; the frozen pre-C6a reader (`legacyDecode`) refuses every record with
bit 7 or 8 as `unknown-flags` and a legacy Yjs peer never rewrites one; from C6a the renderers draw a bit-7 or bit-8
stroke exactly as before (solid, unfilled) and every edit path keeps both bits. The gate checks (typecheck, lint,
Vitest, build, `check:dist`, `check:bundle`) pass, the library entry is 2 B smaller and the editor chunk 123 B larger
(gzip). The one queued coverage run passed all 499 tests with `src/ink` and `src/model` above their thresholds; it
exits 1 only for folders a filtered run never loads (§5).

## 2. Files changed

### Codec lines (listed in the spec)

- `src/ink/codec/index.ts`: the header comment's flags row (7 filled, 8 dotted; 9–15 reserved), `FLAG.filled = 1 << 7`,
  `FLAG.dotted = 1 << 8`, `RESERVED_FLAGS = 0xffff & ~0x1ff`, two encoder lines (`style.filled === true`,
  `style.dotted === true`) and two decoder lines that add `filled: true` / `dotted: true` only for a set bit.
- `src/ink/codec/codec.test.ts`: the reserved-bits test now walks bits 9–15 (each gives `unknown-flags`) and checks
  that bits 7 and 8 decode to their keys.

### Owner blocks filled (`// region C6a`)

- `src/ink/types.ts` (end of `StrokeStyle`): `readonly filled?: true` and `readonly dotted?: true`, with their draw
  rules in the doc comments.
- `src/ink/stroke.ts` (`assertValidStroke`, after the style checks): `style.filled must be true or absent` and
  `style.dotted must be true or absent`. The style is read through an `unknown`-typed view, so `false`, `0`, `1`,
  `'true'`, `null`, `{}` and `[]` from an untyped path (a style parsed from JSON, say) are refused too.
- `src/ink/builder.ts` (end of `normaliseStyle`'s object): copies both keys when present, as given.
  `createOutlineBuilder` runs `assertValidStroke` on the normalised start style, so a bad value throws before the
  first sample.
- `src/test/ink/fixtures.ts`: `styleArb`'s record gains `filled: fc.constant(true)` and `dotted: fc.constant(true)`;
  the `goldenStrokes` block holds only a comment pointing at the golden bytes in `compat.test.ts` (decision 4).

### Named exception applied

- `src/test/ink/fixtures.ts`, the `styleArb` declaration: `fc.record({ … }, { requiredKeys: ['color', 'width',
  'stabiliser', 'dashed', 'nibAngle'] })`, so the two new keys are optional (absent or `true`), as ruling 5 allows.
  Every property test built on `styleArb` / `strokeArb` (builder, codec, compat, hit and outline tests) now also
  generates strokes with either bit, both or neither.

### New files

- `src/test/ink/codecV1Pre.ts`: 16 codec v1 records as the build at `ebf92fd` wrote them (tools 1–6, shape kinds 1–6,
  an audio reference, simulated pressure, a one-sample dot and every pre-C6a flag at once) and the frozen
  `legacyDecode` (`LEGACY_RESERVED_FLAGS = 0xffff & ~0x7f`).
- `src/ink/codec/compat.test.ts`: 27 tests (the C6a codec contract; §4).
- `src/engine/selection/styleBits.test.ts`: 9 tests (edit paths keep the bits; §4).
- `src/model/strokeFlags.test.ts`: 2 tests (Yjs peers; §4).
- `docs/notes/C6a.md`: this note.

Nothing else changed (`git diff --stat ebf92fd..HEAD`: 10 source and test files, then this note).

## 3. Decisions (and why)

1. **`true` or absent, and a key set to `undefined` is absent.** The encoder tests `=== true` and `assertValidStroke`
   accepts `undefined`, so a caller that spreads an optional value (`{ ...style, filled: maybe }`) cannot write a
   different record from one that omits the key; the compat test proves both encode to the same bytes. The decoder
   never adds a key for a clear bit, so pre-C6a records decode to exactly the objects they did before
   (`toStrictEqual`, `'filled' in style === false`).
2. **The codec stores every mix.** It does not enforce "writers set at most one of `dashed` and `dotted`" or "fill
   only closed kinds": ruling 6 puts those rules on writers (C6) and readers (dotted wins; fill only kinds 3–6 with
   tools 1, 2, 3, 5). Rejecting a mix at decode would hide strokes a future or buggy writer stored, so every
   combination round-trips, `dashed` with `dotted` included.
3. **`legacyDecode` is the pre-C6a header checks, frozen, then today's decoder.** It repeats, in the old order, the
   checks that ran before anything else in the pre-C6a decoder (empty, version, header length, tool, then the flag
   check with `0xffff & ~0x7f`) and then calls `decodeStroke`. Nothing after the flag check changed in C6a, so this is
   the old reader for every input; a test pins the order (the flag check still runs before `bad-flags`).
4. **Golden bytes live in `compat.test.ts`, not in `goldenStrokes`.** `src/ink/outline.test.ts` locks
   `Object.keys(OUTLINE_GOLDEN)` to the `goldenStrokes()` names, so a new entry needs a new committed outline golden in
   `src/test/ink/outlineGolden.ts`, which C6a does not own. Per ruling 5 the filled rectangle and dotted line goldens
   are byte-commented constants in `compat.test.ts`.
5. **How `codecV1Pre` was captured.** A throwaway Vite SSR script outside the repo (not committed) encoded the named
   strokes with the codec at `ebf92fd`, before any C6a change: `makeStroke` strokes, and `shapeSamples` (the shape
   tool's path) for the six kinds. Each record decoded and re-encoded to the same bytes there. The fixture header says
   never to regenerate it.
6. **Precise erase is driven as `eraser.ts` drives it.** The test calls `preciseErase`, encodes each piece and deletes
   the original and sets the pieces in one `pages.edit`, the same sequence as the eraser tool, without the pointer rig
   (B3 tests the pointer path). The mutant check below shows the test guards the piece path.
7. **Shape vertex drag goes through the real `startShapeClaim`**, because that path rebuilds the stroke from
   `shapeSamples`, one of the places where a style could have been rebuilt field by field.
8. **Bundle is measured head against `ebf92fd`** (ruling 9), not against the integration merge base: this branch's
   base holds trains 7–9 work the integration branch does not have yet, so only `ebf92fd` isolates C6a's bytes.
9. **Property runs (ruling 7).** `compat.test.ts` uses `seed: INK_SEED` with 200 runs by default (at least 100 in
   CI) and an explicit per-test timeout of `max(60 s, runs × 120 ms)`; `NEN_FC_RUNS` overrides the count for the one
   local 1,000-run pass. The edited `styleArb` also feeds the existing seeded properties at their own run counts.

## 4. Feature → test table

| Spec / ruling | Test (all Vitest, no E2E: C6a has none) |
|---|---|
| Bits 9–15 give `unknown-flags`; bits 7 and 8 decode | `codec.test.ts` "reserved flag bits 9–15 (bits 7 filled and 8 dotted decode since C6a)"; `compat.test.ts` properties |
| Bits 7 and 8 round-trip alone, together and with `dashed`; only the flag bytes change | `compat.test.ts` "round-trip alone, together and with dashed" (3 bases: two samples, a rectangle shape, every optional block; × `dashed` off and on × 3 bit sets), and the same check on all 16 pre-C6a records |
| Committed golden bytes: a filled rectangle, a dotted line | `compat.test.ts` "golden bytes: a filled rectangle and a dotted line" (flags `0x0090` and `0x0110`) |
| `assertValidStroke` refuses `filled: false` (and every non-`true` value); `undefined` is absent | `compat.test.ts` "assertValidStroke and the encoder refuse anything but true" |
| `normaliseStyle` copies both keys | `compat.test.ts` "the builder copies both keys into the finished stroke" |
| `encode(decode(b)) = b`, bits follow keys, total decoder (D3) with the new bits | `compat.test.ts` `[C6a][D3] properties` (3 properties, `INK_SEED`) and the existing `codec.test.ts` properties on the new `styleArb` |
| Pre-C6a records (each tool, each shape kind, audio, simulated pressure) decode and re-encode byte for byte | `compat.test.ts` "records written before C6a" (16 `it.each` cases plus the coverage check) |
| Frozen `legacyDecode` refuses every record with bit 7 or 8, keeps the bytes, keeps the old check order | `compat.test.ts` "with bit 7, 8 or both, the pre-C6a reader refuses each", "legacyDecode keeps the pre-C6a check order", and the property "the pre-C6a reader refuses exactly the records with bit 7 or 8" |
| From C6a the stroke draws solid and unfilled, as `dashed` does | `compat.test.ts` "C6a draws nothing new" (outline with each bit set equals the plain outline, for every golden and pre-C6a stroke) |
| Edits keep both bits: recolour, re-weight, bake (similarity and shear), precise-erase pieces, paste | `styleBits.test.ts` (recolour plus undo to the exact bytes, re-weight, similarity bake, shear bake, precise erase, paste, and also duplicate and shape vertex drag) |
| Legacy Yjs peer converges, edits other strokes, never rewrites the record | `strokeFlags.test.ts` "a legacy peer refuses the flagged records, edits the others, never rewrites them, and converges" |
| Concurrent recolour and move of one filled dotted shape converge with both bits | `strokeFlags.test.ts` "a concurrent recolour and move of one filled dotted shape converge with both bits" (both clientID orders) |
| Elements keep both bits | Not in this base (B3e); follow-up in §7 |

## 5. Checks run and results

Every command ran from the worktree root after `. scripts/env.sh`, in the foreground and one at a time, with the
server at load 18–28.

### While building

- `check-changed.sh -b ebf92fd -V` (27 s): 10 changed files; Prettier and ESLint clean; incremental `tsc` clean for the
  ink, worker and node projects. The app project showed only the false TS2339 errors in `src/features/images/codec.ts`
  (§7); the full typecheck below passes.
- Focused runs, `timeout … nice -n 10 npx vitest run <file> --maxWorkers=2`: `styleBits.test.ts` 9/9 (about 1.5 s),
  `strokeFlags.test.ts` 2/2 (about 1.1 s), `src/ink` 16 files and 339 tests (68 s), all passed.
- **The 1,000-run pass (ruling 7):** `NEN_FC_RUNS=1000 timeout 1800 nice -n 10 npx vitest run
  src/ink/codec/compat.test.ts --maxWorkers=2` at 20:56:47 UTC: 27/27 passed, exit 0; tests 2,596 ms (the three
  properties 913, 866 and 581 ms), Vitest duration 4.15 s, wall time 6 s. The default 200 runs take about 0.6 s.
- **Mutant checks** (each change made by hand, the named tests run, then reverted with `git checkout`; the tree was
  clean afterwards):

| Mutant | Result |
|---|---|
| `RESERVED_FLAGS` back to `0xffff & ~0x7f` | 9 failures across `codec.test.ts` and `compat.test.ts` |
| The encoder's `filled` line removed | 6 failures in `compat.test.ts` |
| Selection recolour (`src/engine/selection/ops.ts`) sets `filled: undefined` | only the recolour test fails |
| Selection re-weight (`ops.ts`) sets `dotted: undefined` | only the re-weight test fails |
| `bakeTransform` (`src/ink/transform.ts`) drops both keys | the similarity, shear, paste and duplicate tests fail |
| Precise-erase pieces (`src/ink/erase.ts`) drop both keys | only the precise-erase test fails |
| The decoder's `dotted` line removed | both `strokeFlags.test.ts` tests fail |

### Gate (ruling 9), on the code at `9cb0d26`

| Command | Result |
|---|---|
| `timeout 1800 npm run typecheck` | all 4 TypeScript projects passed (ink, worker, app, node), 44 s |
| `timeout 1800 npm run lint` (`eslint . --max-warnings 0`) | exit 0, 2 min 20 s |
| `timeout 1800 nice -n 10 npx vitest run src/ink src/engine/selection/styleBits.test.ts src/model/strokeFlags.test.ts --maxWorkers=2` | 18 files, 350 tests passed, 52.3 s |
| `npx prettier --check` on the 10 changed source files | all formatted |
| `timeout 1800 npm run build` | passed (4 s) |
| `timeout 600 npm run check:dist` | passed (308 files checked; CSP verified in `index.html`) |
| `timeout 600 npm run check:bundle` | passed (library entry 188.9 KB of 200 KB, editor chunk 183.6 KB of 250 KB, precache 6.04 MB of 12 MB) |

**Bundle,** in gzip bytes from `checkBundleBudgets('dist')` (`scripts/check-bundle.ts`); the base is a build of
`ebf92fd` in this worktree:

| Metric | Base `ebf92fd` | Head `9cb0d26` | Change | Limit |
|---|---|---|---|---|
| Library entry (initial JS) | 193,429 B | 193,427 B | −2 B | +1,024 B for C6a; 200 KB budget |
| Editor chunk | 187,861 B | 187,984 B | +123 B | 250 KB |
| Precache raw (304 files) | 6,334,108 B | 6,334,758 B | +650 B | 12 MB |

The codec, `assertValidStroke` and `normaliseStyle` lines land in the editor chunk; the library entry only changes by
gzip noise from the renamed chunk hashes.

### Queued coverage run (ruling 8)

`ci-slot.sh -p 5937 -r "$PWD" -l <scratch log> -c 'timeout 2700 npx vitest run --coverage src/ink src/model
src/engine/selection'`, once: queued at 20:58:40 UTC as ticket 173, ran in slot 1 from 21:14:19 to 21:18:34 UTC.

- **Tests:** 28 files, 499 tests, all passed; Vitest duration 252.8 s.
- **Exit 1, from the thresholds of folders this run does not exercise.** `coverage.include` in `vitest.config.ts`
  spans all of `src/`, so a filtered run reports `src/storage`, `src/sync`, `src/features`, `src/app` and
  `src/platform` at 0%, `src/lib` at 10.8% and `src/ui` at 2.1% of lines, and `src/engine/**` as a whole at 16.5%
  (only `engine/selection` ran). The `src/ink/**` and `src/model/**` thresholds passed (no error for either). The
  merge train's full CI is the check for every folder.

| Folder (lines / branches threshold) | Lines | Branches |
|---|---|---|
| `src/ink/**` (85 / 80) | 98.75% (3,077 / 3,116) | 82.32% (2,012 / 2,444) |
| `src/model/**` (85 / 80) | 90.79% (2,307 / 2,541) | 80.43% (1,611 / 2,003) |
| `src/engine/selection/**` (engine's 75 / 65) | 86.94% (1,098 / 1,263) | 75.80% (636 / 839) |

The folder figures are aggregated from `coverage/coverage-final.json` (lines counted by statement start, as Istanbul
does). Touched files: `src/ink/codec/index.ts` 99.46% lines and 90.76% branches (the one uncovered line, 230, is
B1a's unreachable `catch`), `src/ink/stroke.ts` 100% and 95.06%, `src/ink/builder.ts` 100% and 92.03%,
`src/ink/types.ts` 100%. Every C6a branch ran both ways: the encoder's two `=== true` tests, the decoder's two
conditional spreads, both halves of the two `assertValidStroke` checks and the builder's two copies.

## 6. ADR-0003 §3 amendment (ruling 6; the coordinator applies it, C6a did not edit the ADR)

Suggested text for the flags row (today: "6 dashed (P1); bits 7–15 reserved (0)"):

> | 2–3 | `flags`: bit 0 pressure, 1 altitude/azimuth, 2 twist, 3 simulated pressure, 4 shape, 5 audio ref, 6 dashed
> (P1), 7 filled, 8 dotted (C6a); bits 9–15 reserved (0) |

and, under the table: `filled` and `dotted` are `true` or absent in `StrokeStyle`, never `false`. Readers draw `filled`
only on closed shape kinds 3–6 with tools 1, 2, 3 and 5, and `dashed` or `dotted` only with tools 1 and 3; when both
line bits are set, dotted wins. Writers set at most one of `dashed` and `dotted`. A build before C6a refuses a record
with bit 7 or 8 as `unknown-flags`: it keeps the bytes, does not draw the stroke and never rewrites it. Any future flag
bit needs its own forward-compatible slice (a reader that keeps and draws it plainly) merged before any writer sets it.

## 7. Open issues and follow-ups

- **Elements (B3e) is not in this base** (ruling 3). When B3e merges, add an Elements case to
  `src/engine/selection/styleBits.test.ts`: a filled, dotted stroke saved into an element and inserted again keeps
  both bits on every inserted copy.
- **Tool settings rebuild the style field by field** and would drop the keys: `parseStrokeStyle` in
  `src/engine/tools/toolsState.ts` (lines 156–158) and the style patch in `src/engine/tools/settings.ts` (lines
  189–190) build `{ color, width, stabiliser, dashed, nibAngle }`. No tool sets `filled` or `dotted` in C6a, so
  nothing is lost today; C6 has to carry both keys there when it adds `setLineStyle` and `setShapeAutoFill`.
- **Renderers draw both bits plainly until C6**, as intended (`compat.test.ts` proves the outline is unchanged).
  `welcomeContent.ts` (B13) seeds `dashed` only and is unaffected.
- **`check-changed.sh` incremental `tsc`** reports false TS2339 errors in `src/features/images/codec.ts` (lines 64,
  104, 105, 107) on this base; not a C6a file, and the full `npm run typecheck` passes (§5).
- The edited `styleArb` changes the values the existing seeded ink properties draw (same seeds, new optional keys);
  every ink suite still passes, and failures would now also cover strokes with the bits.

## 8. Done checklist

- [x] Bits 7 `filled` and 8 `dotted` in codec v1, bits 9–15 reserved, no version, shape kind, trailing field, schema
  bump or migration
- [x] `filled?: true` / `dotted?: true`: decoder, encoder, `assertValidStroke` and `normaliseStyle` as ruling 1 says
- [x] Golden bytes for a filled rectangle and a dotted line (in `compat.test.ts`, decision 4)
- [x] `codecV1Pre.ts` fixture and frozen `legacyDecode`; pre-C6a records byte for byte; bits 7 and 8 refused before C6a
- [x] Edit paths keep both bits (Elements deferred to the B3e merge, §7); Yjs tests pass
- [x] fast-check: at least 100 runs per property in CI with explicit timeouts; one 1,000-run local pass recorded
- [x] One queued coverage run; gate checks run one at a time in the foreground; bundle recorded against `ebf92fd`
- [x] Only the files and owner blocks C6a owns; no dependency, push, merge or coordinator-owned doc
- [ ] Merge train full `npm run ci` (the coordinator's merge gate, ruling 2)
