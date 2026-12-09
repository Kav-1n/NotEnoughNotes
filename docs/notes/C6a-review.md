VERDICT: PASS

# C6a Review — Codec v1 flag bits 7 (`filled`) and 8 (`dotted`)

- **Task:** C6a (`docs/task-specs/C6.md` item 1, under coordinator rulings 1–11 of 2026-12-08)
- **Author:** Antigravity `claude-opus-5-5`
- **Reviewer:** Antigravity Gemini 4 Carbon (independent model family)
- **Date:** 2026-12-08 (UTC)
- **Worktree / branch:** `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/c6a-codec-bits` (`Kav-1n/c6a-codec-bits`)
- **Head reviewed:** `42c5163` (`docs(c6a): coverage run, gate and bundle results in the hand-off note`; commits `2affea6` and `42c5163` were added after the review spec was drafted at `9cb0d26` and touch only `docs/notes/C6a.md`)
- **Base (`git merge-base HEAD Kav1n/train-9-stage`):** `ce226d3b64bd626539235de1e35f8e5305534344` (`ce226d3`, matches expected `Kav1n/train-9-stage`), followed by coordinator owner-block commit `ebf92fd` (`chore(c6a): empty owner blocks for the codec flag bits (coordinator)`)
- **Merges in `ce226d3..HEAD`:** none (`git log --merges --oneline ce226d3..HEAD` is empty)
- **`git status --short` at start:** empty (no uncommitted modifications or untracked leftovers)
- **Issue counts:** **0 blocker, 0 major, 0 minor, 3 nits**

---

## 1. Runs listed in `docs/notes/C6a.md` and reviewer runs on `42c5163`

### 1.1 Runs reported by the author (`docs/notes/C6a.md` §5)

| Run | Head reported | Result reported in `docs/notes/C6a.md` |
| --- | --- | --- |
| `check-changed.sh -b ebf92fd -V` | while building (`9cb0d26`) | 10 changed files; Prettier + ESLint clean; incremental `tsc` clean on `ink`, `worker`, `node` (known false TS2339 on `src/features/images/codec.ts` in `app`; full `typecheck` clean) |
| `NEN_FC_RUNS=1000 timeout 1800 nice -n 10 npx vitest run src/ink/codec/compat.test.ts --maxWorkers=2` | `9cb0d26` | exit 0; 27/27 passed; tests 2,596 ms, Vitest 4.15 s |
| `timeout 1800 npm run typecheck` | `9cb0d26` | exit 0; all 4 TypeScript projects passed (44 s) |
| `timeout 1800 npm run lint` | `9cb0d26` | exit 0 (`eslint . --max-warnings 0`, 2 min 20 s) |
| `timeout 1800 nice -n 10 npx vitest run src/ink src/engine/selection/styleBits.test.ts src/model/strokeFlags.test.ts --maxWorkers=2` | `9cb0d26` | exit 0; 18 files, 350 tests passed (52.3 s) |
| `npx prettier --check` (10 changed source files) | `9cb0d26` | exit 0; all formatted |
| `timeout 1800 npm run build` | `9cb0d26` | exit 0 (4 s) |
| `timeout 600 npm run check:dist` | `9cb0d26` | exit 0 (308 files checked; CSP verified in `index.html`) |
| `timeout 600 npm run check:bundle` | `9cb0d26` | exit 0 (initial JS 188.9 KB / 193,427 B, −2 B vs `ebf92fd`; editor 183.6 KB / 187,984 B, +123 B; precache 6.04 MB / 6,334,758 B) |
| `ci-slot.sh -p 5937 -r "$PWD" -c 'timeout 2700 npx vitest run --coverage src/ink src/model src/engine/selection'` (ticket 173) | `2affea6` (code = `9cb0d26`) | 28 files, 499 tests passed (252.8 s); exited 1 only because unnarrowed `coverage.include` spans untouched folders (`src/ink/**` 98.75% / 82.32%, `src/model/**` 90.79% / 80.43% passed) |
| Full `npm run ci` | — | Replaced by merge train full CI per coordinator ruling 2 (not a finding) |

### 1.2 Reviewer runs on `42c5163`

Every command ran after `. scripts/env.sh`, one at a time, with no probe or mutation present during `typecheck`, `lint`, `prettier`, `build`, `check:dist`, `check:bundle`, or `bundle-report`:

| Command | Exit | Output tail / summary |
| --- | --- | --- |
| `BASE=$(git merge-base HEAD Kav1n/train-9-stage); echo "$BASE"` | `0` | `ce226d3b64bd626539235de1e35f8e5305534344` |
| `git log --oneline -1; git status --short` | `0` | `42c5163 (HEAD -> Kav-1n/c6a-codec-bits) docs(c6a): coverage run, gate and bundle results in the hand-off note` · empty status |
| `git log --format='%h %an %s' "$BASE"..HEAD; git log --merges --oneline "$BASE"..HEAD` | `0` | 7 commits (`ebf92fd`, `690c313`, `53725d0`, `af081c8`, `9cb0d26`, `2affea6`, `42c5163`); 0 merges |
| `git diff --name-only "$BASE"...HEAD \| grep -vxE "$ALLOWED"` | `1` | Empty output (pass: only the 11 allowed files changed) |
| `git diff ebf92fd..HEAD -- src/ink/types.ts src/ink/stroke.ts src/ink/builder.ts src/test/ink/fixtures.ts src/ink/codec/index.ts src/ink/codec/codec.test.ts` | `0` | Only the spec-listed codec/test lines, `// region C6a` blocks, and the `styleArb` `fc.record(..., { requiredKeys })` exception changed |
| `grep -rn "0x1ff\|~0x7f\|CODEC_VERSION = " src --include=*.ts; grep -n "pg:" src/model/migrations.ts` | `0` | `codec/index.ts:56: CODEC_VERSION = 1`, `codec/index.ts:73: RESERVED_FLAGS = 0xffff & ~0x1ff`, `compat.test.ts:42: RESERVED_BITS = 0xffff & ~0x1ff`, `codecV1Pre.ts:170: LEGACY_RESERVED_FLAGS = 0xffff & ~0x7f`; `migrations.ts:13: pg: 1` |
| `timeout 900 npm run typecheck` | `0` | `All 4 TypeScript projects passed.` (34 s) |
| `timeout 900 npm run lint` | `0` | `eslint . --max-warnings 0` clean, 0 warnings/errors (2 m 17 s) |
| `timeout 600 npx prettier --check --ignore-unknown $(git diff --name-only --diff-filter=ACMR "$BASE"...HEAD)` | `0` | `All matched files use Prettier code style!` |
| `timeout 1800 npx vitest run --maxWorkers=2 src/ink src/model/strokeFlags.test.ts src/engine/selection src/engine/tape src/engine/tools` | `0` | `Test Files 28 passed (28) · Tests 541 passed (541) · Duration 52.18s` |
| `timeout 900 npm run build && npm run check:dist && npm run check:bundle` | `0` | `built in 1.09s` · `check:dist passed (308 files checked; CSP verified in index.html).` · `Initial JS 188.9 KB <= 200.0 KB PASS`, `Editor chunk JS 183.6 KB <= 250.0 KB PASS`, `Precache raw total (304 files) 6.04 MB <= 12.00 MB PASS` |
| `timeout 2400 node scripts/bundle-report.ts --base ebf92fd --head HEAD --out /tmp/nen-c6ar/bundle` | `0` | `Initial JS gzip: 188.9 KB -> 188.9 KB (+0.02 KB real); editor: 183.4 -> 183.6 KB; Lucide icons: 61 -> 61` |
| `ci-slot.sh -p 5937 -r /tmp/nen-c6ar/tree -c "$COV" -l /tmp/nen-c6ar/coverage.log` (queued ticket 174 on `git archive HEAD` snapshot) | `0` | `Test Files 28 passed (28) · Tests 499 passed (499) · Duration 130.70s` · all narrowed folder thresholds passed (`ink` 98.91% / 80.00%, `ink/codec` 99.57% / 91.13%, `ink/shapes` 97.51% / 86.76%, `ink/freehand` 100% / 100%, `model` 90.71% / 80.12%, `engine/selection` 86.93% / 75.80%) |
| `NEN_FC_RUNS=1000 timeout 1800 nice -n 10 npx vitest run src/ink/codec/compat.test.ts --maxWorkers=2` | `0` | `Test Files 1 passed (1) · Tests 27 passed (27) · Duration 2.02s` (properties: 485 ms, 338 ms, 497 ms) |
| `timeout 1200 nice -n 10 npx vitest bench --run src/test/ink/ink.bench.ts -t codec` (base `/tmp/nen-c6ar/base` vs HEAD) | `0` | `node (bench)`: `decode + outline 1,000 strokes` 182.41 ms → 150.34 ms (0.82×); `bake + encode 1,000 strokes` 84.30 ms → 68.83 ms (0.82×) |

### 1.3 Coverage details from `/tmp/nen-c6ar/coverage.log` (ticket 174, exit `0`)

| Target (threshold lines / branches) | % Stmts | % Branch | % Funcs | % Lines | Uncovered lines |
| --- | --- | --- | --- | --- | --- |
| `ink` (85 / 80) | 98.49 | 80.00 | 100.00 | 98.91 | — |
| `ink/codec` (85 / 80) | 99.64 | 91.13 | 100.00 | 99.57 | — |
| `ink/shapes` (85 / 80) | 97.42 | 86.76 | 100.00 | 97.51 | — |
| `ink/freehand` (85 / 80) | 100.00 | 100.00 | 100.00 | 100.00 | — |
| `model` (85 / 80) | 89.86 | 80.12 | 95.43 | 90.71 | — |
| `engine/selection` (75 / 65) | 86.51 | 75.80 | 85.15 | 86.93 | — |
| `src/ink/codec/index.ts` | 99.57 | 90.76 | 100.00 | 99.46 | `230` (unreachable defensive `catch`) |
| `src/ink/stroke.ts` | 100.00 | 95.06 | 100.00 | 100.00 | `46–48, 115` |
| `src/ink/builder.ts` | 100.00 | 92.03 | 100.00 | 100.00 | `226–242, 245` |
| `src/ink/types.ts` | 100.00 | 100.00 | 100.00 | 100.00 | — |

---

## 2. Probe table

Temporary probe suites (`__probe__base.ts` extracted from `ce226d3:src/ink/codec/index.ts`, `__probe__codec.test.ts`, and `__probe__rewrites.test.ts`) were executed against the real modules (`8/8` passed, logged in `/tmp/nen-c6ar/probes.log`) and deleted immediately afterward.

| Property | Reviewer probe | Expected | Actual | Status |
| --- | --- | --- | --- | --- |
| Pre-C6a records stay byte-identical | Decode & re-encode all 16 `CODEC_V1_PRE` records on HEAD, base (`ce226d3`), and `legacyDecode` | `head === base === legacyDecode` (`toStrictEqual`), `'filled' in style === false`, `'dotted' in style === false`, `encode(decode(b)) === b` | All 16 records match `toStrictEqual` with neither key present and re-encode byte-for-byte on HEAD and base | OK |
| `CODEC_V1_PRE` fixture breadth | Inspect decoded fields across all 16 `CODEC_V1_PRE` entries | Tools 1–6, shape kinds 1–6, audio, measured + simulated + `none` pressure, angles, twist, `dashed`, 1-sample dot | Covers tools `{1,2,3,4,5,6}`, shapes `{1,2,3,4,5,6}`, pressure modes `{'measured','simulated','none'}`, angles, twist, audio, `dashed`, 1-sample dot, and max HLC | OK |
| Plain `strokeArb` parity vs base | Strip `filled`/`dotted` from `strokeArb` (350 runs `INK_SEED` + 350 runs seed `0xc6a2026`) | `encodeStroke(s) === baseEncodeStroke(s)` and `decodeStroke === baseDecodeStroke === legacyDecode` | 700/700 strokes encoded to identical bytes on HEAD and base and decoded to `toStrictEqual` objects | OK |
| Bits 6, 7, 8 mixes & bits 9–15 refusal | All 16 `CODEC_V1_PRE` records × 8 mixes of bits 6/7/8 (128 cases) + each of bits 9–15 (896 cases) | HEAD decodes every mix (incl. `filled` on freehand/line/highlighter/tape and `dotted` on fountain/pencil + with `dashed`) and re-encodes byte-for-byte; base & `legacyDecode` return `unknown-flags` iff bit 7 or 8 set; bits 9–15 return `unknown-flags` on all three | 128/128 mixes round-trip byte-for-byte on HEAD and fail with `unknown-flags` on base/`legacyDecode` whenever bit 7 or 8 is set; 896/896 bit 9–15 cases return `unknown-flags` on HEAD, base, and `legacyDecode` | OK |
| Fuzzing & `legacyDecode === base` (incl. non-zero `byteOffset`) | 1,200 random/header-prefixed byte arrays (seed `0x5eedc6a1`, tested both raw and as `Uint8Array.subarray(pad)`) + 1,000 mutated strokes (seed `0x5eedc6a2`) | No throw, input unmutated, `legacyDecode(b)` equals `baseDecodeStroke(b)` on every input, HEAD agrees whenever bits 7–8 are clear, every HEAD-accepted record re-encodes byte-for-byte | 0 throws, 0 input mutations, `legacyDecode` matched `baseDecodeStroke` on 100% of inputs (subarrays included), and `encodeStroke(head.stroke) === b` held on every accepted input | OK |
| Validator & `normaliseStyle` agreement | Test absent, `undefined`, `true`, `false`, `0`, `1`, `'true'`, `null`, `{}`, `[]` for `filled` and `dotted` across `assertValidStroke`, `encodeStroke`, `createOutlineBuilder` | Absent/`undefined` accepted with key omitted and bit 0; `true` accepted with key `true` and bit 1; every other value throws `style.<key> must be true or absent` | All 20 combinations behaved as specified; `createOutlineBuilder` rejects non-`true` defined values before the first sample | OK |
| Readers draw plainly (batch & streaming) | Compare `outlineStroke` and `createOutlineBuilder` (`peek`, `current`, `finish().outline`) with and without `{ filled: true, dotted: true }` across tools 1–6, plus `grep` for `.filled`/`.dotted` | Identical outlines for tools 1–6 (pencil holes and tape included); zero reader hits outside `codec/index.ts`, `stroke.ts`, `builder.ts` | Outlines (`peek`, `current`, `finish`, `outlineStroke`) are identical across tools 1–6; `grep` found no non-test `.filled`/`.dotted` access outside `codec/index.ts`, `stroke.ts`, `builder.ts` | OK |
| Every rewrite path preserves bits 7 & 8 | Probe recolour, re-weight, similarity bake, shear bake, out-of-range shape-drop bake, `moveSelectionToPage` (+ undo/redo), copy/paste, duplicate, `startShapeClaim`, `preciseErase`, `splitForStorage` (20,005 samples), `adjustFit` + `morphStroke`, `toggleTapeOnPage` + `setAllTapeRevealed`, template byte copy | Every output record keeps `0x0180` (`filled` + `dotted`) and re-encodes byte-for-byte | All 14 operations kept both bits and re-encoded byte-for-byte | OK |
| Older build `strokeIndex` vs Clear page | Upsert record with reserved bit 9 into `createStrokeIndex()` on a populated `PageAccessor` | `strokeIndex` returns `kind: 'skipped'`, increments `decodeFailures`, omits from spatial queries; `page.strokeIds()` still lists it (so `clearCurrentPage` in `tools/index.ts:268-275` deletes it) | Confirmed (`up.kind === 'skipped'`, `idx.decodeFailures === 1`, `idx.get === undefined`, `page.strokeIds()` contains id) | OK |
| Older build on a real iPad keeping C6a records through edits | Real iPad hardware + installed pre-C6a PWA | Untouched bytes across edits | No iPad hardware on Linux server (`AGENTS.md`) | **unverified** |
| Live Google Drive sync between C6a build and older build | Live Google OAuth + two devices | C6a bytes preserved end to end | Headless Yjs peer sync tested in `strokeFlags.test.ts`; live Google Drive sync requires OAuth/devices | **unverified** |

---

## 3. Record table (`CODEC_V1_PRE`)

Verified against HEAD (`decodeStroke` / `encodeStroke`), the merge-base codec (`ce226d3:src/ink/codec/index.ts`), and `legacyDecode`:

| # | `CODEC_V1_PRE` record | Tool | Shape kind | Flags (plain) | Plain: HEAD RT / Base / `legacyDecode` | + Bit 7 (`filled`), + Bit 8 (`dotted`), + Both (`0x0180`): HEAD RT / Base / `legacyDecode` |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `ballpoint (tool 1), measured pressure` | `1` | none | `0x0001` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 2 | `fountain (tool 2), fixed nib, pressure and angles` | `2` | none | `0x0003` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 3 | `fineliner (tool 3), dashed` | `3` | none | `0x0040` | byte-exact, no keys / equal / equal | HEAD decodes exact keys (with `dashed: true`) & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 4 | `highlighter (tool 4), translucent, stabilised, fixed nib` | `4` | none | `0x0000` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 5 | `pencil (tool 5), every sample plane` | `5` | none | `0x0007` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 6 | `tape (tool 6)` | `6` | none | `0x0000` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 7 | `line (shape kind 1)` | `3` | `1` (line) | `0x0011` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 8 | `polyline (shape kind 2)` | `1` | `2` (polyline) | `0x0011` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 9 | `triangle (shape kind 3)` | `2` | `3` (triangle) | `0x0011` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 10 | `rectangle (shape kind 4)` | `1` | `4` (rectangle) | `0x0011` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 11 | `ellipse (shape kind 5)` | `5` | `5` (ellipse) | `0x0011` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 12 | `polygon (shape kind 6)` | `4` | `6` (polygon) | `0x0011` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 13 | `audio reference` | `1` | none | `0x0021` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 14 | `simulated pressure (finger)` | `1` | none | `0x0008` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 15 | `dot (one sample)` | `1` | none | `0x0001` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |
| 16 | `every pre-C6a flag but simulated (0x0077)` | `3` | `2` (polyline) | `0x0077` | byte-exact, no keys / equal / equal | HEAD decodes exact keys & re-encodes byte-for-byte / Base `unknown-flags` / `legacyDecode` `unknown-flags` |

---

## 4. Validator table (`filled` and `dotted`)

Identical behaviour verified for both `style.filled` and `style.dotted`:

| Input value on `StrokeStyle` | `assertValidStroke` (`stroke.ts:170-178`) | `encodeStroke` (`codec/index.ts:110, 139-140`) | `createOutlineBuilder` (`builder.ts:170-171, 181`) | Key after `decodeStroke(encodeStroke(s))` |
| --- | --- | --- | --- | --- |
| *(absent)* | passes | passes (flag bit `0`) | passes (`key in stroke.style === false`) | absent (`key in style === false`) |
| `undefined` | passes | passes (flag bit `0`, identical bytes to absent) | passes (`normaliseStyle` omits `undefined`; `key in stroke.style === false`) | absent (`key in style === false`) |
| `true` | passes | passes (flag bit `1`) | passes (`stroke.style[key] === true`) | `true` |
| `false` | throws (`style.<key> must be true or absent`) | throws (`style.<key> must be true or absent`) | throws at pen-down (`style.<key> must be true or absent`) | — |
| `0` | throws (`style.<key> must be true or absent`) | throws (`style.<key> must be true or absent`) | throws at pen-down | — |
| `1` | throws (`style.<key> must be true or absent`) | throws (`style.<key> must be true or absent`) | throws at pen-down | — |
| `'true'` | throws (`style.<key> must be true or absent`) | throws (`style.<key> must be true or absent`) | throws at pen-down | — |
| `null` | throws (`style.<key> must be true or absent`) | throws (`style.<key> must be true or absent`) | throws at pen-down | — |
| `{}` / `[]` | throws (`style.<key> must be true or absent`) | throws (`style.<key> must be true or absent`) | throws at pen-down | — |

---

## 5. Rewrite table

Tested starting from a filled + dotted rectangle (`tool: 1`, `shape.kind: 4`, flags `0x0191`) and a filled + dotted freehand stroke (`tool: 1`, `shape: undefined`, flags `0x0181`), plus tool 6 for tape reveal:

| Path | Code (`file:line`) | Author test / Reviewer probe | Bits 7 & 8 after | Shape kind after (rect / freehand) |
| --- | --- | --- | --- | --- |
| Recolour | `src/engine/selection/ops.ts:204, 240` (`{ ...s.style, color }`) | `styleBits.test.ts:269` + `__probe__rewrites.test.ts` | `0x0180` (both kept; Undo restores exact bytes) | `4` (rectangle) / `undefined` |
| Re-weight | `src/engine/selection/ops.ts:219, 240` (`{ ...s.style, width }`) | `styleBits.test.ts:283` + `__probe__rewrites.test.ts` | `0x0180` (both kept) | `4` (rectangle) / `undefined` |
| Bake (similarity: rotate, scale, translate) | `src/engine/selection/ops.ts:137` → `src/ink/transform.ts:218` (`{ ...stroke.style, width, nibAngle }`) | `styleBits.test.ts:292` + `__probe__rewrites.test.ts` | `0x0180` (both kept) | `4` (rectangle; all kinds 1–6 preserved) / `undefined` |
| Bake (shear) | `src/engine/selection/ops.ts:137` → `src/ink/transform.ts:218, 225` | `styleBits.test.ts:307` + `__probe__rewrites.test.ts` | `0x0180` (both kept) | `6` (polygon; ellipse refitted to `5`) / `undefined` |
| Bake (out-of-range shape dropped by `isValidShape`) | `src/ink/transform.ts:218, 225` | `__probe__rewrites.test.ts` (`dx = MAX_ABS_POSITION - 5`) | `0x0180` (both kept) | `undefined` (clamped samples kept) / `undefined` |
| Move to another page | `src/engine/selection/move.ts:176-177` (`bakeTransform`) | `__probe__rewrites.test.ts` (`moveSelectionToPage` + Undo/Redo) | `0x0180` (both kept on target page & across Undo/Redo) | `4` (rectangle) / `undefined` |
| Copy, paste, duplicate | `src/engine/selection/clipboard.ts:132, 336-337` (`bakeTransform`) | `styleBits.test.ts:372, 397` + `__probe__rewrites.test.ts` | `0x0180` (both kept on copies; originals untouched) | `4` (rectangle) / `undefined` |
| Precise erase | `src/engine/tools/eraser.ts:62-64` → `src/ink/erase.ts:270` (`{ ...stroke.style, stabiliser: 0 }`) → `sliceStroke` (`:97`, `style: stroke.style`) | `styleBits.test.ts:329` + `__probe__rewrites.test.ts` | `0x0180` (both kept on every piece) | `undefined` (`sliceStroke` drops `shape`) / `undefined` |
| Split for storage (`> 20,000` samples) | `src/engine/tools/pen.ts:51-59` (`splitForStorage` → `sliceStroke`) | `__probe__rewrites.test.ts` (20,005 samples → 2 pieces) | `0x0180` (both kept on every piece) | `undefined` (`sliceStroke` drops `shape`) / `undefined` |
| Shape handle edit | `src/engine/selection/shapeEdit.ts:166, 172` → `src/ink/shapes/index.ts:1045` (`{ ...raw.style, stabiliser: 0 }`) | `styleBits.test.ts:412` + `__probe__rewrites.test.ts` | `0x0180` (both kept under same stroke id) | `4` (rectangle; `3` for triangle) / — |
| Draw-and-hold refit & morph | `src/engine/tools/drawHold.ts:196` (`{ ...target.style, stabiliser: 0 }`), `pen.ts:137` (`shapeSamples`) | `__probe__rewrites.test.ts` (`adjustFit` + `shapeSamples` + `morphStroke`) | `0x0180` (both kept) | `4` (`shapeSamples`) / `undefined` (`morphStroke` wet frame) |
| Tape reveal / cover | `src/engine/tape/toggle.ts:41, 60, 73` (`{ ...stroke.style, color }`) | `__probe__rewrites.test.ts` (`toggleTapeOnPage`, `setAllTapeRevealed` on tool 6) | `0x0180` (both kept) | `1` (line preserved) |
| Page from template | `src/features/templates/operations.ts:303` (`targetAccessor.setStroke(newId, bytes, 'local')`) | Code inspection + `__probe__rewrites.test.ts` | `0x0180` (raw `Uint8Array` copied verbatim) | unchanged (`4` / `undefined`) |

---

## 6. Failure-proof table (rows 1–15 + 4 reviewer mutants)

Each mutation was applied to one clean tracked file at a time, tested with `npx vitest run --maxWorkers=2 <file>`, restored with `git restore`, and verified clean via `git diff --stat` and `git status --short` (logged in `/tmp/nen-c6ar/mutants.log`):

| # | Requirement | Mutation applied | Test run alone | Result (exit / failures) |
| --- | --- | --- | --- | --- |
| 1 | Bit numbers | `codec/index.ts`: swap `filled: 1 << 8, dotted: 1 << 7` | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `1 failed \| 26 passed`: `golden bytes: a filled rectangle and a dotted line`) |
| 2 | Reserved bits narrowed | `codec/index.ts`: `RESERVED_FLAGS = 0xffff & ~0x7f` | `src/ink/codec/compat.test.ts`<br>`src/ink/codec/codec.test.ts` | **KILLED** (`exit=1`, `5 failed \| 22 passed` in `compat.test.ts`; `exit=1`, `4 failed \| 47 passed` in `codec.test.ts`) |
| 3 | Bits 9–15 still refused | `codec/index.ts`: `RESERVED_FLAGS = 0xffff & ~0x3ff` | `src/ink/codec/codec.test.ts` | **KILLED** (`exit=1`, `2 failed \| 49 passed`: `reserved flag bits 9–15` and `[D3]` random bytes) |
| 4 | Key only for a set bit | `codec/index.ts:380`: `filled: ((flags & FLAG.filled) !== 0)` | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `22 failed \| 5 passed`: all 16 pre-C6a records + round trips + properties) |
| 5 | Encoder keeps bit 8 | `codec/index.ts:140`: delete `FLAG.dotted` line | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `6 failed \| 21 passed`: round trips, golden bytes, builder, properties) |
| 6 | No invented bit | `codec/index.ts:138`: set `FLAG.dashed \| FLAG.dotted` when `dashed` | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `5 failed \| 22 passed`: `fineliner (tool 3), dashed`, `0x0077`, round trips, properties) |
| 7 | Validator refuses other values | `stroke.ts:168-179`: empty `// region C6a` | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `2 failed \| 25 passed`: `assertValidStroke` refusals and builder up-front refusal) |
| 8 | Validator not stricter (`dashed` + `dotted`) | `stroke.ts`: add `invariant(!(st.dashed && renderFlags.dotted === true))` | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `6 failed \| 21 passed`: round trips with `dashed`, `0x0077`, properties) |
| 9 | Recolour keeps the bits | `ops.ts:204`: rebuild style from the 5 P0 keys | `src/engine/selection/styleBits.test.ts` | **KILLED** (`exit=1`, `1 failed \| 8 passed`: `recolour keeps the bits`) |
| 10 | Bake keeps the bits | `transform.ts:218`: rebuild style from the 5 P0 keys | `src/engine/selection/styleBits.test.ts` | **KILLED** (`exit=1`, `4 failed \| 5 passed`: similarity bake, shear bake, paste, duplicate) |
| 11 | Erase pieces keep the bits | `erase.ts:270`: rebuild `spineStroke.style` from the 5 P0 keys | `src/engine/selection/styleBits.test.ts` | **KILLED** (`exit=1`, `1 failed \| 8 passed`: `precise-erase pieces keep the bits`) |
| 12 | Old reader frozen | `codecV1Pre.ts:170`: `LEGACY_RESERVED_FLAGS = 0xffff & ~0x1ff` | `src/ink/codec/compat.test.ts`<br>`src/model/strokeFlags.test.ts` | **KILLED** (`exit=1`, `5 failed \| 22 passed` in `compat.test.ts`; `exit=1`, `1 failed \| 1 passed` in `strokeFlags.test.ts`) |
| 13 | `filled` on every kind | `stroke.ts`: require `shape.kind` 3–6 when `filled === true` | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `8 failed \| 19 passed`: `CODEC_V1_PRE` bit-7 mixes, round trips, builder, properties) |
| 14 | `normaliseStyle` copies both | `builder.ts:170-171`: empty `// region C6a` | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `1 failed \| 26 passed`: `the builder copies both keys into the finished stroke`) |
| 15 | Fixtures yield the keys | `fixtures.ts:170-173`: empty `// region C6a` in `styleArb` | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `1 failed \| 26 passed`: `seen` counters in `[C6a][D3] properties`) |
| M16 *(reviewer)* | `sliceStroke` keeps the bits | `erase.ts:97`: rebuild `piece.style` from the 5 P0 keys | `src/engine/selection/styleBits.test.ts` | **KILLED** (`exit=1`, `1 failed \| 8 passed`: `precise-erase pieces keep the bits`) |
| M17 *(reviewer)* | `legacyDecode` header check order | `codecV1Pre.ts:183-185`: check `LEGACY_RESERVED_FLAGS` before `unknown-tool` | `src/ink/codec/compat.test.ts` | **KILLED** (`exit=1`, `1 failed \| 26 passed`: `legacyDecode keeps the pre-C6a check order`) |
| M18 *(reviewer)* | `shapeSamples` keeps the bits | `shapes/index.ts:1045`: rebuild `style` from the 5 P0 keys | `src/engine/selection/styleBits.test.ts` | **KILLED** (`exit=1`, `9 failed (9)`: seeded shapes + `a shape vertex drag rewrites the shape`) |
| M19 *(reviewer)* | `reweightSelection` keeps the bits | `ops.ts:219`: rebuild `style` from the 5 P0 keys | `src/engine/selection/styleBits.test.ts` | **KILLED** (`exit=1`, `1 failed \| 8 passed`: `re-weight keeps the bits`) |

---

## 7. Bundle and speed benchmark tables

### 7.1 Bundle sizes (`check:bundle` and `bundle-report --base ebf92fd --head HEAD`)

`bundle-report` builds `ebf92fd` and `HEAD` in isolated output directories (`/tmp/nen-c6ar/bundle/{base-dist,head-dist}`), causing a minor chunk-hash difference (~14–20 B gzip noise) relative to building inside the worktree `dist/`. Both sets of numbers confirm near-zero growth and sit well inside all budgets:

| Metric | Limit / Cap | Author note (`ebf92fd` → `9cb0d26` `dist`) | Reviewer `check:bundle` (`42c5163` `dist`) | Reviewer `bundle-report` (`ebf92fd` → `42c5163`) | Status |
| --- | --- | --- | --- | --- | --- |
| Initial JS (library entry, gzip) | `<= 200.0 KB` (`+1,024 B` branch cap) | `193,429 B` → `193,427 B` (`−2 B`, `188.9 KB`) | `193,427 B` (`188.9 KB`) | `193,413 B` → `193,433 B` (`+20 B` / `+0.02 KB`, `188.9 KB`) | **PASS** |
| Editor chunk JS (gzip) | `<= 250.0 KB` | `187,861 B` → `187,984 B` (`+123 B`, `183.6 KB`) | `187,984 B` (`183.6 KB`) | `187,841 B` (`183.4 KB`) → `187,981 B` (`183.6 KB`, `+140 B`) | **PASS** |
| Precache raw total (304 files) | `<= 12.00 MB` | `6,334,108 B` → `6,334,758 B` (`+650 B`, `6.04 MB`) | `6,334,758 B` (`6.04 MB`) | `6,334,108 B` → `6,334,758 B` (`+650 B`, `6.04 MB`) | **PASS** |

### 7.2 Optional speed check (`src/test/ink/ink.bench.ts -t codec`, `node (bench)`)

| Benchmark (`1,000` strokes, 64 samples under `nice -n 10`) | Base `ce226d3` (load `20.91`) | Head `42c5163` (load `19.31`) | Ratio (Head / Base mean) | Gate (`<= 1.25×`) |
| --- | --- | --- | --- | --- |
| `decode + outline 1,000 strokes` | `182.41 ms` (`5.63 hz`, rme `±4.55%`) | `150.34 ms` (`6.72 hz`, rme `±2.71%`) | `0.82×` | **OK** |
| `bake (rotate + scale) + encode 1,000 strokes` | `84.30 ms` (`12.40 hz`, rme `±5.82%`) | `68.83 ms` (`14.81 hz`, rme `±4.00%`) | `0.82×` | **OK** |

---

## 8. Issues

**0 blockers · 0 majors · 0 minors · 3 nits.**

1. **[Nit] `docs/notes/C6a.md:199-208` — Proposed ADR-0003 §3 text paraphrases ruling 6 and differs slightly from the amendment already applied in `c78eab1`.**
   - **What is wrong:** Section 6 of the hand-off note rewrites ruling 6(a)–(c) in the author's own words rather than quoting the accepted wording applied on `Kav1n/feat-notenoughnotes-ipad-app` in commit `c78eab1` (merged in `c2d9813`).
   - **Evidence:** Comparing `docs/notes/C6a.md:201-208` against `c78eab1` (`docs/adr/0003-document-model-storage-history.md:164, 178-190`):
     - *(a) Flags table row:* `C6a.md:201-202` retains `(P1)` on `6 dashed` and adds `(C6a)` on `8 dotted`; `c78eab1` writes ``6 dashed, 7 filled, 8 dotted; bits 9–15 reserved (0)`` without phase/task tags.
     - *(b) Render-style flags bullet:* `c78eab1` adds a dedicated `- **Render-style flags (C3/C6).**` bullet that names `(triangle, rectangle, ellipse, polygon)`, states `and is ignored elsewhere`, and includes two sentences absent from `C6a.md`: `"A future freehand fill takes a new bit. An arrow is a canonical polyline (C3) and needs no flag."`
     - *(c) Forward-compatible slice rule:* `c78eab1` appends to **The decoder is total** that new optional render flags take reserved bits within codec v1 `"with no version or page-schema bump, but only after a forward-compatible slice has shipped that decodes them, draws the stroke plainly and keeps the bits through edits (C6a, for bits 7 and 8)"`; `C6a.md:206-208` omits `"with no version or page-schema bump"` and `"keeps the bits through edits"` while adding `unknown-flags` prose.
   - **Suggested fix:** None needed on this branch; `c78eab1` is already applied on the integration branch and matches ruling 6 verbatim.

2. **[Nit] `src/ink/codec/compat.test.ts:27-33` — Local `fcRuns` helper duplicates `src/test/sync/arbitraries.ts:12-18`.**
   - **What is wrong:** `fcRuns` is defined locally in `compat.test.ts` with the exact body of `src/test/sync/arbitraries.ts:12-18`.
   - **Evidence:** `tsconfig.ink.json` compiles `src/ink/**/*.ts` with `"lib": ["ES2023"], "types": []` and cannot import `@/test/sync/arbitraries` (which imports `src/sync/**`), and `src/test/ink/fixtures.ts` was restricted to its two `// region C6a` blocks, so the local copy was justified in C6a. However, C6 adds `src/ink/fill.test.ts` and `src/ink/dash.test.ts` under the same `tsconfig.ink.json` with the same 100/1,000 `NEN_FC_RUNS` rule.
   - **Suggested fix:** In C6 (or a shared pure test helper), export `fcRuns` from `src/test/ink/fixtures.ts` so `ink` property suites share one definition.

3. **[Nit] `src/engine/selection/styleBits.test.ts:94-134` — Cross-page `moveSelectionToPage` and `BOTH` on a seeded freehand stroke are not directly in `styleBits.test.ts`.**
   - **What is wrong:** `styleBits.test.ts` covers all five paths named in ruling 3 (`recolour`, `re-weight`, `bake` similarity & shear, `preciseErase`, `paste`) plus `duplicate` and `startShapeClaim`, but does not call `moveSelectionToPage` (`src/engine/selection/move.ts:176-177`), and its seeded freehand stroke (`ink`, line 132) carries `DOTTED` rather than `BOTH` (freehand `BOTH` is only exercised indirectly on the pieces emitted by `preciseErase` of `rect`).
   - **Evidence:** Verified safe by `__probe__rewrites.test.ts` (`moveSelectionToPage` + Undo/Redo and `splitForStorage` at 20,005 samples keep `0x0180`).
   - **Suggested fix:** Include a cross-page `moveSelectionToPage` assertion in C6's `src/engine/selection/fillDash.test.ts` (item 14).

---

## 9. Missing deliverables and assessment of author decisions / deviations

- **Missing deliverables:** **None.** Every file, owner block, golden byte vector, fixture record, engine test, model Yjs test, property test, 1,000-run pass, bundle check, and coverage check required by `C6.md` item 1 and rulings 1–11 is present and committed.
- **Golden bytes in `compat.test.ts` rather than `goldenStrokes` (`C6a.md` decision 4, ruling 5):** **Sound and explicitly permitted by ruling 5.** `src/ink/outline.test.ts` locks `Object.keys(OUTLINE_GOLDEN)` 1-to-1 against `goldenStrokes()`, and `src/test/ink/outlineGolden.ts` is outside C6a's allowed paths. Keeping literal byte-commented hex in `compat.test.ts:270-294` (`01 01 90 00 …` for the filled rectangle, `01 03 10 01 …` for the dotted line) pins the exact wire layout without touching `outlineGolden.ts`; failure proof #1 confirmed that swapping bits 7 and 8 fails this test immediately.
- **`normaliseStyle` copying values as given (`builder.ts:170-171`, `C6a.md` §2):** **Sound; keep strict in `normaliseStyle` and sanitise at untrusted boundaries in C6.** No current non-test caller passes `filled` or `dotted` (`toolsState.ts:147-159` and `settings.ts:190` build styles from the five P0 keys). When C6 adds writers, `C6.md` items 2 and 6 already specify `withFill(style, on)` and `withLineStyle(style, lineStyle)` to omit keys instead of writing `false`. Keeping `normaliseStyle` strict (so `createOutlineBuilder` fails fast via `assertValidStroke` if internal code ever passes `filled: false` by mistake) while having `parseStrokeStyle` in `toolsState.ts` accept only `raw.filled === true` / `raw.dotted === true` from persisted JSON catches writer bugs in tests without ever risking a pen-down throw from corrupt storage.
- **Key set to `undefined` accepted as absent (`stroke.ts:171-178`, `builder.ts:170-171`, `C6a.md` decision 1):** **Sound and idiomatic TypeScript.** Callers spreading optional properties produce identical bytes and normalised `StrokeStyle` objects (without enumerable `undefined` keys after `normaliseStyle` or `decodeStroke`) to callers omitting the key, preserving `encode(decode(b)) = b` and `toStrictEqual` parity.
- **Skipped Elements case (`C6a.md` §7, ruling 3):** **Required by ruling 3.** B3e (`lib.elements`) is not in `ce226d3`; the author left a clean comment in `styleBits.test.ts:9-10` and a follow-up in `C6a.md:212-214` rather than stubbing or faking it.
- **Precise erase tested without the pointer rig (`styleBits.test.ts:329-370`, `C6a.md` decision 6):** **Sound.** It executes the exact `preciseErase` → `encodeStroke` → `deleteStroke`/`setStroke` sequence from `src/engine/tools/eraser.ts:62-80` against a real `PageAccessor`, and both failure proof #11 (`erase.ts:270`) and custom mutant M16 (`erase.ts:97` `sliceStroke`) fail this test immediately.
- **Local `fcRuns` in `compat.test.ts:27-33` (`C6a.md` decision 9):** **Justified for C6a** due to `tsconfig.ink.json` isolation (`"types": []`, no `@/sync` imports) and `fixtures.ts` owner-block boundaries; recorded as Nit 2 for C6 consolidation.
- **ADR-0003 §3 amendment text (`C6a.md` §6 vs `c78eab1`):** The ADR was rightly left unedited on this branch; differences between `C6a.md` §6 and the coordinator's applied commit `c78eab1` are detailed in Nit 1 above.

---

## 10. Checked and fine

- **Scope & hygiene:** `git diff --name-only ce226d3...HEAD` contains only the 11 allowed paths; `ADRs`, `PRD`, coordinator-owned docs, `package.json`, `package-lock.json`, `src/model/migrations.ts` (`CURRENT_SCHEMA.pg === 1`), `src/ink/index.ts`, and `src/test/ink/*Golden.ts` are untouched. `CODEC_VERSION` remains `1`.
- **Region boundaries:** Every edit in `src/ink/types.ts`, `src/ink/stroke.ts`, `src/ink/builder.ts`, and `src/test/ink/fixtures.ts` sits inside `// region C6a` … `// endregion C6a`, except the `styleArb` `fc.record(..., { requiredKeys: ['color', 'width', 'stabiliser', 'dashed', 'nibAngle'] })` wrapper explicitly permitted by ruling 5.
- **Wire format & total decoder (`D3`):** `FLAG.filled === 1 << 7` (`0x0080`), `FLAG.dotted === 1 << 8` (`0x0100`), `RESERVED_FLAGS === 0xffff & ~0x1ff` (`0xfe00`). `decodeStroke` never throws, never mutates or aliases `bytes` (including non-zero `byteOffset` subarrays), checks reserved flags before conflicting flags (`bad-flags`), omits `filled`/`dotted` when clear, and satisfies `encodeStroke(decodeStroke(b).stroke) === b` across every valid combination of tools 1–6, shapes 1–6, planes, audio, and `dashed`.
- **Yjs legacy peer & concurrency (`strokeFlags.test.ts`):** Uses two real `Y.Doc`s with `pageOf` and `Y.encodeStateAsUpdateV2` / `Y.applyUpdateV2`; `writesDuring` observes `strokes` map keys so any accidental rewrite of a bit-7/8 record by the legacy peer fails immediately (proven by failure proof #12). Concurrent recolour and move of a filled+dotted shape are tested in both `clientID` orders (`[11, 22]` and `[22, 11]`), converging LWW with both bits intact.
- **Tool state & settings audit (coordinator note):** Confirmed that `parseStrokeStyle` (`src/engine/tools/toolsState.ts:147-159`) and the style patch in `src/engine/tools/settings.ts:189-190` rebuild `{ color, width, stabiliser, dashed, nibAngle }` from the five P0 keys, while no path a stored stroke record takes today (selection ops, bake, cross-page move, clipboard, precise erase, storage split, shape vertex edit, draw-and-hold, tape reveal, template copy, Yjs sync, or history undo/redo) drops or flips bit 7 or bit 8.

---

## 11. Follow-ups for `KNOWN_ISSUES`

- **`styleBits.test.ts` Elements case (`B3e` merge) — owner: coordinator:** When B3e merges, add an Elements round-trip case to `src/engine/selection/styleBits.test.ts` verifying that saving and stamping an element preserves bits 7 (`filled`) and 8 (`dotted`).
- **ADR-0003 §3 amendment (a)–(c) — owner: coordinator (already done in `c78eab1` / `c2d9813`):** Applied on `Kav1n/feat-notenoughnotes-ipad-app`; no second edit needed when C6a merges.
- **Carry `filled` / `dotted` in tool styles and settings, never `false` in `StrokeStyle` — owner: `C6`:** Update `parseStrokeStyle` (`src/engine/tools/toolsState.ts:158`) and `settings.ts:190` inside their `// region C6` blocks using `withFill` / `withLineStyle` (accepting only `=== true`, never `false`), so `normaliseStyle` (`src/ink/builder.ts:170-171`) stays strict.
- **Filled-shape behaviour after shear or precise erase — owner: `C6`:** A sheared rectangle becomes `SHAPE_KIND.polygon` (stays closed kind 6, so C6 draws it filled per `C6.md` item 5), while `preciseErase` / `sliceStroke` drops `shape` (`shape: undefined`) while keeping bit 7 (`filled: true`, drawn unfilled per `canFill`); pin both in C6's `fillDash.test.ts`.
- **Writer invariant "at most one of `dashed` and `dotted`" and reader precedence ("`dotted` wins") — owner: `C6`:** Enforce in `withLineStyle` (`src/ink/dash.ts`) and pin reader precedence when decoding records that carry both bits 6 and 8.
- **Clear page on an older build deletes undecodable future-flagged strokes — owner: coordinator:** `strokeIndex.ts:128-133` skips undecodable records so erasers, lasso, and scribble leave them untouched, whereas `clearCurrentPage` (`src/engine/tools/index.ts:249-275`) iterates `page.strokeIds()` and deletes every stroke on the page, unreadable ones included.
- **Shared `fcRuns` helper for `tsconfig.ink.json` property suites — owner: `C6`:** Export `fcRuns` from `src/test/ink/fixtures.ts` so `compat.test.ts`, `fill.test.ts`, and `dash.test.ts` share one implementation without importing `@/test/sync/arbitraries`.
