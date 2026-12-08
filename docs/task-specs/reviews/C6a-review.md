# C6a-review — Independent review of task C6a

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is the date in your brief. Review as the student
who draws a filled rectangle and a dotted line on a newer build, opens the notebook on this build and on an older one,
recolours, re-weights, rotates, shears, partly erases, moves and pastes them, syncs both ways, and expects every stroke
back exactly; and as the engineer who will maintain ink codec v1. C6a is the first slice of C6. Codec v1 gains two
render-flag bits, bit 7 `filled` and bit 8 `dotted`; bits 9–15 stay reserved (`RESERVED_FLAGS = 0xffff & ~0x1ff`);
`StrokeStyle` gains `filled?: true` and `dotted?: true`. The codec version and the page schema do not change, and
nothing draws differently yet. Data safety is the whole task: no record written before C6a may change by one byte,
every record C6a accepts must re-encode byte for byte, and no edit may drop, flip or invent a bit.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/c6a-codec-bits` (branch
  `Kav-1n/c6a-codec-bits`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/train-9-stage` (expected `ce226d3`, the coordinator's train 9 staging branch; if it
  differs, say so at the top of the review). On top of it sits `ebf92fd`, the coordinator's commit of the empty
  `// region C6a` blocks. The change under review is `git diff <base>...HEAD` plus `git log <base>..HEAD`; the author's
  own work is `git diff ebf92fd..HEAD`.
- First record `git log --oneline -1` and `git status --short`. Files the author left uncommitted are findings to
  report; never commit, move or delete them.
- When this review was drafted (21:05 UTC), HEAD was `9cb0d26` with four author commits: `690c313` (the codec bits),
  `53725d0` (`codecV1Pre.ts`, `legacyDecode`, `compat.test.ts`), `af081c8` (`styleBits.test.ts`) and `9cb0d26`
  (`strokeFlags.test.ts`). `docs/notes/C6a.md` was still uncommitted, with its checks section (§5) pending. Review
  what you find and list anything still missing.
- `node_modules` is installed (a hard-linked copy: never `npm ci`, `npm install` or `npm prune`). Start every shell
  with `. scripts/env.sh` from the worktree root and wrap every test command in `timeout`. Your port is `5937`; C6a has
  no E2E, so you should not need it.
- Server CPU rules (`AGENTS.md` Environment): Vitest at most `--maxWorkers=2`; the one coverage run only through
  `ci-slot.sh` (see "Checks to run"); any bench or 1,000-run loop under `nice -n 10`. Run long commands in the
  foreground, or as a long-running command your tools track. Never start a detached `( … ) &` or `nohup … &` job:
  it can die when the command session ends, and you would wait on a log that never fills.
- **Queue no full CI.** C6a joins merge train 9 if this review passes before that train's full CI starts, otherwise
  the next train, and that train's full CI is its merge gate (ruling 2). You run the light checks in "Checks to run"
  and one coverage run through the queue.

## Hard rules

- **Read-only** except one file: `docs/notes/C6a-review.md`. Do not edit source, tests, configs or docs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): C6a review`.
- Logs, snapshots and probe output go in `/tmp/nen-c6ar/`.
- **Exception for probes:** to run your own tests against the real modules, you may create temporary test files in the
  worktree, named `src/ink/codec/__probe__*.test.ts`, `src/engine/selection/__probe__*.test.ts` or
  `src/model/__probe__*.test.ts`, and one copy of the base codec made with
  `git show "$BASE":src/ink/codec/index.ts > src/ink/codec/__probe__base.ts` (its relative imports resolve to head
  modules that C6a changed only inside the region blocks). Run them with `npx vitest run --maxWorkers=2 <file>` and
  delete them as soon as you have the result. Run typecheck, lint, Prettier and the build only while no probe exists.
- **Exception for failure proofs:** you may change one tracked source file at a time, and only a file with no
  uncommitted changes. Run the one test file that should fail, then `git restore <file>` and check that
  `git diff --stat` is empty before the next mutation. Never commit a mutation, and never build `dist/` from a mutated
  tree.
- Delete nothing of the author's. Before you commit, `git status --short` must show nothing but your review file and
  the leftovers you recorded first.
- No logins, no deploys, no network services that need accounts, no paid APIs. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` and `_feature-common.md`: the bar the author had to meet.
2. The task spec, which is **not in the tree**: `git show Kav-1n/draft-c3-c6:docs/task-specs/C6.md`. Read item 1
   ("`C6a`") and every `C6a` entry in Allowed paths, Not yours, Tests, Heavy-run budget and the Acceptance checklist.
   The rest of C6 and C3 is context only.
3. The coordinator's rulings 1–11 for C6a, lines 41–91 of the author's brief
   `/home/kav1nraavii/.gemini/antigravity-cli/brain/d4b39bf1-080e-441f-a295-8f5722781a55/scratch/brief-build-C6a.md`.
   They are binding and override the spec where they differ (ruling 3 drops the spec's Elements case).
4. ADR-0003 §3 (the codec table, lines 156–186) and §11 invariant 3, with the accepted §3 amendment (a)–(c) quoted in
   ruling 6. The coordinator applies that amendment in the integration branch, so an ADR that still says
   "bits 7–15 reserved" (line 164) is correct here, and an edited ADR is a finding. Also ARCHITECTURE §9 (D3, D4) and
   §11.3, `docs/task-specs/B1a.md` and `docs/notes/B1a.md` (where the codec and its golden vectors come from).
5. The author's note `docs/notes/C6a.md` and the diff. Read every changed file, tests included.

## What to check

1. **CI:** do not run the full CI yourself. The train's full CI is C6a's merge gate, so a missing per-branch full CI,
   or a note line such as "full CI: replaced by the train CI (coordinator)", is **not a finding**. Record the runs the
   note lists with the head each ran on, and add your own light runs on the head you review.
2. **Deliverables and paths:** check item 1, every `C6a` acceptance line and every ruling 1–11: done, partly done or
   missing, with file:line evidence.
   - `git diff --name-only <base>...HEAD` lists only `src/ink/codec/index.ts`, `src/ink/codec/codec.test.ts`,
     `src/ink/types.ts`, `src/ink/stroke.ts`, `src/ink/builder.ts`, `src/test/ink/fixtures.ts` and the new files
     `src/test/ink/codecV1Pre.ts`, `src/ink/codec/compat.test.ts`, `src/engine/selection/styleBits.test.ts`,
     `src/model/strokeFlags.test.ts` and `docs/notes/C6a.md`. Any other file is a finding.
   - In `types.ts`, `stroke.ts`, `builder.ts` and `fixtures.ts`, every changed line sits inside a `// region C6a`
     block, except the `styleArb` declaration (ruling 5's named exception; when drafted it had become
     `fc.record({ … }, { requiredKeys: [the five P0 keys] })`).
   - In `codec/index.ts` only the header comment, `FLAG`, `RESERVED_FLAGS`, the two encoder lines and the two decoder
     spreads change. In `codec.test.ts` only the reserved-bits test changes; the golden vectors and every other test
     are unchanged.
   - Untouched: ADRs, the PRD, coordinator-owned docs, `package.json` and the lockfile, `src/model/migrations.ts`
     (`CURRENT_SCHEMA.pg` stays 1), `src/ink/index.ts`, `src/test/ink/*Golden.ts` and every "Not yours" file.
     `CODEC_VERSION` stays 1 and no shape kind, trailing field or migration is added (ruling 1).
   - Every test the spec and rulings 3, 4 and 7 name exists and is **committed**: bits 9–15 give `unknown-flags`;
     bits 7 and 8 round-trip alone, together and with `dashed`; literal golden bytes for a filled rectangle and a
     dotted line; `assertValidStroke` rejects `filled: false`; `codecV1Pre.ts` with `legacyDecode`;
     `styleBits.test.ts` (recolour, re-weight, bake with a similarity and with a shear, precise-erase pieces, paste);
     `strokeFlags.test.ts` (the legacy peer; the concurrent recolour and move).
   - The note records where the golden bytes live and why (ruling 5), the skipped Elements case as the B3e follow-up
     (ruling 3; a faked or stubbed Elements case is a finding), the 1,000-run command with its result and duration
     (ruling 7), the queued coverage run (ruling 8), base and head bundle numbers (ruling 9), and no new dependency.
     `git log --merges <base>..HEAD` is empty (ruling 10).
3. **Defects, highest value first:**
   - any byte change to a record written before C6a: a `codecV1Pre.ts` record, a golden vector in `codec.test.ts`, or a
     stroke without the new keys that encodes differently on head and on the base;
   - any record head's `decodeStroke` accepts that does not re-encode byte for byte (`encode(decode(b)) = b`, D3);
   - any write path that drops, flips or invents bit 7 or 8 (the rewrite table in item 4);
   - any of bits 9–15 accepted, the bit numbers swapped or shifted, or a decoder that is no longer total (a throw, an
     input it aliases or mutates);
   - a codec version, shape kind, trailing field, page-schema or migration change;
   - a validator stricter than the decoder. `assertValidStroke` must accept `filled` on every tool and shape kind and
     `dotted` together with `dashed`: amendment (b) is a rule for readers and writers, and a stricter check would make
     records the decoder accepts impossible to re-encode or edit;
   - a reader that draws a bit-7 or bit-8 stroke differently from the same stroke without the bits (ruling 3);
   - edits outside the allowed paths, the region blocks and the named exceptions.
4. **Focus for C6a.** Prove each claim with your own probe, not only by reading the author's tests.
   - **Old records stay byte-identical (rulings 1 and 4, D3).** In a probe test with the base codec copy:
     - every `CODEC_V1_PRE` record decodes on head and on the base to `toStrictEqual` results with no `filled` or
       `dotted` key (not even one set to `undefined`), and head re-encodes it byte for byte;
     - `strokeArb` strokes with the two keys removed encode to identical bytes on head and on the base (at least 300
       runs with `INK_SEED`, and 300 with a seed of your own);
     - random and mutated bytes (at least 1,000 runs, your own seed): wherever the base decoder accepts, head returns an
       equal result; wherever it refuses, head refuses for the same reason unless bit 7 or 8 is set; and `legacyDecode`
       equals the base decoder on every input. `legacyDecode` freezes only the checks up to the flag check and then
       calls today's decoder, so this probe is what ties it to the real old reader;
     - tabulate what `CODEC_V1_PRE` covers (each tool 1–6, each shape kind 1–6, audio, measured and simulated
       pressure, the angle and twist planes, `dashed`, a one-sample dot). A missing case is a minor gap.
   - **The new bits (ruling 1).** On every `CODEC_V1_PRE` record, every mix of bits 6, 7 and 8 decodes on head to the
     matching keys and re-encodes byte for byte, also where amendment (b) says the bit is not drawn (`filled` on a
     highlighter, a line, a polyline or freehand; `dotted` on a fountain pen or a pencil). The base decoder and
     `legacyDecode` refuse every record with bit 7 or 8 as `unknown-flags`. Each of bits 9–15, added to any of those
     mixes, gives `unknown-flags` on head. The golden bytes in `compat.test.ts` must be literal hex, so a swapped bit
     fails them (when drafted the filled rectangle began `01 01 90 00` and the dotted line `01 03 10 01`).
   - **The validator and the normaliser agree.** For `filled` and for `dotted`, tabulate absent, `undefined`, `true`,
     `false`, `0`, `1`, `'true'`, `null` and `{}` against `assertValidStroke`, `encodeStroke`, `createOutlineBuilder`
     (which runs `normaliseStyle`, `src/ink/builder.ts:177-181`) and the key after a round trip. When drafted, a key
     set to `undefined` was accepted as absent, and `normaliseStyle` copied every other value as given, so
     `createOutlineBuilder` throws on `filled: false` at pen-down. No caller passes either key today:
     `parseStrokeStyle` (`src/engine/tools/toolsState.ts:147-158`) and the settings patch
     (`src/engine/tools/settings.ts:190`) keep only the five P0 keys. Say whether copying only `=== true` would be
     safer before C6 adds writers. That is a judgement for the coordinator, not a defect, unless a current caller can
     pass another value.
   - **Every rewrite keeps both bits (ruling 3).** For each path below, cite the author's `styleBits.test.ts` case or
     run your own probe. Start from a filled dotted rectangle (tool 1) and a filled dotted freehand stroke; record the
     bits and the shape kind after the edit. When drafted, the author's file covered recolour, re-weight, both bakes,
     precise erase (it calls `preciseErase` and `encodeStroke` as `eraser.ts:62-64` does, without the pointer rig),
     paste, duplicate and a shape vertex drag; split for storage, draw-and-hold, tape and templates need your own
     probe or the quoted lines.

     | Path | Code (lines when drafted) |
     |---|---|
     | Recolour, re-weight | `src/engine/selection/ops.ts:204` and `:219`, both written by `restyle` at `:240` |
     | Bake (similarity, shear) | `ops.ts:137` → `bakeTransform`, `src/ink/transform.ts:217-218` |
     | Move to another page | `src/engine/selection/move.ts:176-177` (`bakeTransform`) |
     | Copy, paste, duplicate | `src/engine/selection/clipboard.ts:132` (copy), `:336` (`pasteClip`) |
     | Precise erase | `src/engine/tools/eraser.ts:62-64` → `src/ink/erase.ts:270`, then `sliceStroke` (`:97`) |
     | Split for storage | `splitForStorage`, `src/engine/tools/pen.ts:51` (`sliceStroke`) |
     | Shape handle edit | `src/engine/selection/shapeEdit.ts:166` → `shapeSamples`, `src/ink/shapes/index.ts:1045` |
     | Draw-and-hold refit | `src/engine/tools/drawHold.ts:196` |
     | Tape reveal | `src/engine/tape/toggle.ts:41`, written at `:60` and `:73` |
     | Page from a template | `src/features/templates/operations.ts:303` (copies the bytes) |

     A path that drops, flips or invents a bit is a blocker. A shear turns a rectangle into a polygon and refits an
     ellipse, a baked shape that is no longer valid is dropped, and `sliceStroke` drops the shape of every erase piece.
     A path that keeps both bits while it changes or drops the shape is data-safe: record what happens to the fill as
     a C6 follow-up, not a C6a defect.
   - **Property tests (ruling 7).** The new `styleArb` yields every mix (`filled`, `dotted`, both, neither, and
     `dotted` with `dashed`); the `seen` counters in `compat.test.ts` (lines 375–399 when drafted) assert it. Every
     property in the new files runs at least 100 times with an explicit timeout, and `NEN_FC_RUNS` reaches each one.
     The new `styleArb` changes the random stream of every ink test that uses it (`builder`, `codec`, `compat`, `hit`
     and `outline` tests), so all of `src/ink` must still pass. Re-run the note's 1,000-run command under `nice -n 10`
     only if the note says it took under 5 minutes; otherwise take the note's result.
   - **The legacy peer (ruling 4).** In `strokeFlags.test.ts`, two real `Y.Doc`s exchange updates, and the legacy peer
     decodes with `legacyDecode`. After its edits and the sync, both docs hold the C6a records byte for byte. When
     drafted, its edits went through `editReadable` (lines 188–199), which visits every stroke and skips only the ones
     `legacyDecode` refuses, so the "never rewrites" check can fail; confirm that on your head (row 12 shows it). The
     concurrent recolour and move of one filled dotted shape converge on both docs with both bits set. One path the
     test does not model: an older build leaves unreadable records out of the stroke index
     (`src/engine/spatial/strokeIndex.ts:128-133`), so erasers, selection and scribble never reach them, but Clear
     page (`src/engine/tools/index.ts:249-270`) counts and deletes every stroke id, unreadable ones included. Confirm
     that; it is a follow-up, not a C6a defect.
   - **Readers draw plainly (ruling 3).** Outside tests, `grep -rnE '\.(filled|dotted)\b' src` finds only lines in
     `codec/index.ts`, `stroke.ts` and `builder.ts` (as when drafted; ignore hits in `*.test.ts` and `src/test/**`).
     The readers (`src/engine/render/**`, `src/engine/spatial/strokeIndex.ts`, `src/engine/selection/state.ts`,
     `src/features/templates/{worker,operations,thumbnails}.ts`, `src/features/audio/replay.ts`,
     `src/app/onboarding/WelcomeOverlay.tsx`) read neither key; `canRender` (`src/ink/pens.ts:106`) checks only the
     tool; the outline goldens are unchanged; and the outline of a stroke with both bits equals the plain outline.
   - **Bundle (ruling 9).** Initial JS (library entry, gzip) at most `+1.0 KB` over `ebf92fd` and the editor chunk at
     most 250 KB gz, from `bundle-report` and `check:bundle`, beside the note's numbers. The author measured against
     `ebf92fd`, which adds only comment blocks to the merge base. Expect growth near zero.
   - **Speed (optional, not a gate; the brief names no bench).** If time allows, run the `codec` group of
     `src/test/ink/ink.bench.ts` on a base snapshot and on head. A slowdown over 1.25× is a minor finding.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Checks to run

Run these on the head you review, one command at a time. The last one, the coverage run, goes through the shared
queue and may wait in line: if your tools can keep it running next to your other work (see "Where you are"), start
it first instead. It runs on a snapshot of the committed HEAD in `/tmp/nen-c6ar/tree`, so your probes and mutations
cannot change its result.

```bash
. scripts/env.sh && mkdir -p /tmp/nen-c6ar/tree
BASE=$(git merge-base HEAD Kav1n/train-9-stage); echo "$BASE"
git log --oneline -1; git status --short
git log --format='%h %an %s' "$BASE"..HEAD; git log --merges --oneline "$BASE"..HEAD
ALLOWED='src/ink/(codec/(index|codec\.test|compat\.test)|types|stroke|builder)\.ts'
ALLOWED="$ALLOWED|src/test/ink/(fixtures|codecV1Pre)\.ts|src/engine/selection/styleBits\.test\.ts"
ALLOWED="$ALLOWED|src/model/strokeFlags\.test\.ts|docs/notes/C6a\.md"
git diff --name-only "$BASE"...HEAD | grep -vxE "$ALLOWED"
git diff ebf92fd..HEAD -- src/ink/types.ts src/ink/stroke.ts src/ink/builder.ts src/test/ink/fixtures.ts \
  src/ink/codec/index.ts src/ink/codec/codec.test.ts
grep -rn "0x1ff\|~0x7f\|CODEC_VERSION = " src --include=*.ts; grep -n "pg:" src/model/migrations.ts
timeout 900 npm run typecheck
timeout 900 npm run lint
timeout 600 npx prettier --check --ignore-unknown $(git diff --name-only --diff-filter=ACMR "$BASE"...HEAD)
timeout 1800 npx vitest run --maxWorkers=2 src/ink src/model/strokeFlags.test.ts src/engine/selection \
  src/engine/tape src/engine/tools
timeout 900 npm run build && npm run check:dist && npm run check:bundle
timeout 2400 node scripts/bundle-report.ts --base ebf92fd --head HEAD --out /tmp/nen-c6ar/bundle
# The queued coverage run on a snapshot of HEAD (last, or first as a long-running command your tools track):
git archive HEAD | tar -x -C /tmp/nen-c6ar/tree && ln -s "$PWD/node_modules" /tmp/nen-c6ar/tree/node_modules
COV='timeout 2700 npx vitest run --coverage --coverage.reporter=text --maxWorkers=2'
COV="$COV --coverage.include='src/ink/**' --coverage.include='src/model/**'"
COV="$COV --coverage.include='src/engine/selection/**' --coverage.reportsDirectory=/tmp/nen-c6ar/cov"
COV="$COV src/ink src/model src/engine/selection"
/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5937 -r /tmp/nen-c6ar/tree -c "$COV" \
  -l /tmp/nen-c6ar/coverage.log
```

- The `grep -vxE "$ALLOWED"` line must print nothing (it then exits 1, which is the pass).
- The snapshot's `node_modules` is a symlink. That only breaks `npm ls` (`check:deps`), which this run does not use.
- `vitest.config.ts` sets thresholds per folder: `src/ink/**` and `src/model/**` 85 % lines and 80 % branches,
  `src/engine/**` 75 % and 65 %. The `--coverage.include` options narrow the report to the three folders, so the
  `src/engine/**` threshold then applies to `src/engine/selection` alone. (If your Vitest ignores the repeated option,
  the report covers all of `src/`, and folders whose tests did not run fail their thresholds.) A non-zero exit caused
  only by a folder C6a does not change is not a finding; `src/ink/**` or `src/model/**` below its threshold is. Report
  both folders and the changed source files (`codec/index.ts`, `stroke.ts`, `builder.ts`) from
  `/tmp/nen-c6ar/coverage.log`; `src/test/**`, where `codecV1Pre.ts` lives, is not measured. If the run has not
  finished within your time box, mark it unverified; the train's CI enforces the thresholds.
- Optional speed check: extract the base as you did HEAD (`mkdir -p /tmp/nen-c6ar/base`, then
  `git archive "$BASE" | tar -x -C /tmp/nen-c6ar/base` and the same `node_modules` symlink). With `uptime` before each,
  run `timeout 1200 nice -n 10 npx vitest bench --run --project node src/test/ink/ink.bench.ts -t codec` once in
  `/tmp/nen-c6ar/base` (after `. scripts/env.sh` there) and once in the worktree. If `-t` does not filter bench names,
  run the whole file and read the two `codec` rows ("decode + outline 1,000 strokes" and
  "bake (rotate + scale) + encode 1,000 strokes").

**Failure proofs.** For each row, mutate as described, run the named test file alone, record that it fails, then
`git restore`. Add at least two mutants of your own (for example `erase.ts:97` building the style from the five P0
keys, or `legacyDecode` checking the flags before the tool). Rows 1–12 guard data safety: one that stays green is at
least major. Rows 13–15 that stay green are minor test gaps. A row whose test file is missing is a missing
deliverable. "Build the style from the five P0 keys" means replacing the spread with `color`, `width`, `stabiliser`,
`dashed` and `nibAngle` copied one by one, which drops only the two new keys.

| # | Requirement | Mutation | Test that must fail |
|---|---|---|---|
| 1 | Bit numbers | swap `filled` and `dotted` in `FLAG` (`codec/index.ts`) | `compat.test.ts` (golden bytes) |
| 2 | Reserved bits narrowed | leave `RESERVED_FLAGS = 0xffff & ~0x7f` | `compat.test.ts`, `codec.test.ts` |
| 3 | Bits 9–15 still refused | `RESERVED_FLAGS = 0xffff & ~0x3ff` (bit 9 accepted) | `codec.test.ts` (reserved bits) |
| 4 | Key only for a set bit | decoder writes `filled: (flags & FLAG.filled) !== 0` | `compat.test.ts` (old records) |
| 5 | Encoder keeps bit 8 | delete the encoder's `FLAG.dotted` line | `compat.test.ts` (round trips) |
| 6 | No invented bit | encoder also sets `FLAG.dotted` when `dashed` is set | `compat.test.ts` (old records) |
| 7 | Validator refuses other values | delete both invariants in the `stroke.ts` region | `compat.test.ts` (refusals) |
| 8 | Validator not stricter | add an invariant that refuses `dotted` with `dashed` | `compat.test.ts` (with `dashed`) |
| 9 | Recolour keeps the bits | `ops.ts:204`: build the style from the five P0 keys | `styleBits.test.ts` (recolour) |
| 10 | Bake keeps the bits | `src/ink/transform.ts:218`: the same | `styleBits.test.ts` (bake, paste) |
| 11 | Erase pieces keep the bits | `src/ink/erase.ts:270`: the same | `styleBits.test.ts` (precise erase) |
| 12 | Old reader frozen | `codecV1Pre.ts`: `LEGACY_RESERVED_FLAGS = 0xffff & ~0x1ff` | `compat`, `strokeFlags` tests |
| 13 | `filled` on every kind | add an invariant that `filled` needs shape kind 3–6 | `compat.test.ts` (round trips) |
| 14 | `normaliseStyle` copies both | delete both spreads in the `builder.ts` region | `compat.test.ts` (builder test) |
| 15 | Fixtures yield the keys | delete the two lines in the `styleArb` region | `compat.test.ts` (`seen` counters) |

## Output: `docs/notes/C6a-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The head you reviewed, the base, and the `git status --short` you found at the start.
- The runs the note lists, with the head each ran on, and your light runs: each command, its exit code and the tail of
  its output.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- A **record table**: each `CODEC_V1_PRE` record -> tool, shape kind, flags -> head round trip -> base decoder ->
  `legacyDecode`, and the same with bit 7, bit 8 and both.
- A **validator table**: each value of `filled` and `dotted` -> `assertValidStroke`, `encodeStroke`,
  `createOutlineBuilder` -> the key after a round trip.
- A **rewrite table**: path -> code -> test or probe -> bits after -> shape kind after.
- The **failure-proof table** with a result for every row, and your own mutants.
- A **bundle table**: initial JS (library entry) and the editor chunk, base -> head -> delta (gz), from
  `bundle-report` and `check:bundle`, beside the note's numbers; add the bench rows if you ran them.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**. These are blockers: a byte change to a record written before C6a; a record
  head accepts that does not re-encode byte for byte; a bit dropped, flipped or invented on any write path; any of
  bits 9–15 accepted; a codec version, shape kind or page-schema change.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note. Expected: the
  golden bytes in `compat.test.ts` rather than `goldenStrokes` (ruling 5); `normaliseStyle` copying values as given;
  a key set to `undefined` accepted as absent; the skipped Elements case (ruling 3); precise erase tested without the
  pointer rig; the local `fcRuns` in `compat.test.ts` beside the shared one in `src/test/sync/arbitraries.ts:12`; the
  ADR-0003 §3 amendment text the note proposes (check it against ruling 6).
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- "Follow-ups for KNOWN_ISSUES": one line each with a proposed owner. Expected: the Elements case in
  `styleBits.test.ts` when B3e merges (coordinator); ADR-0003 §3 amendment (a)–(c) in the integration branch
  (coordinator); the two keys in tool styles, which `parseStrokeStyle` (`toolsState.ts:158`) and the settings patch
  (`settings.ts:190`) rebuild from the five P0 keys today, and never `false` in `normaliseStyle` (C6); whether a
  filled shape stays filled after a shear or a precise erase (C6); the writer rule "at most one of `dashed` and
  `dotted`" (C6); Clear page on an older build deleting records it cannot show (coordinator). Add your own.
- Mark anything you could not verify as **unverified**. These always are: an older build on a real iPad keeping a C6a
  record through edits, and Drive sync between a C6a device and an older one.

## Done means

- `docs/notes/C6a-review.md` is committed alone as `docs(notes): C6a review`. After the commit, `git status --short`
  shows only the leftovers you recorded at the start, `git diff --stat` is empty, and no `__probe__` file or mutation
  remains.
- Every command in "Checks to run" is recorded with its exit code on the head you reviewed.
- The bundle numbers come from `bundle-report` and `check:bundle`, not from estimates.
- Every failure-proof row has a result ("not run: time" is allowed only for rows 13–15), and at least two mutants of
  your own are recorded.
- Every probe row has an actual result or is marked unverified; the coverage run is recorded or marked unverified.

Time box: 45–60 minutes of review work (queue waits not counted). If time runs short, keep this order: old records and
round trips, the rewrite table, failure-proof rows 1–12, then the rest. Then report with `worker_done`: the verdict,
issue counts by severity, the top 3 issues in one line each, and the commit hash of the review.
