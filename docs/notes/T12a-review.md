VERDICT: PASS

# T12a-review — Independent review of T12a (the lost second audio segment)

- **Branch / commits reviewed:** `Kav-1n/t12a-audio-segment` at `265ff9e` (fix commit `f85a214`, note `265ff9e`) over base `8cb83a9`.
- **Builder:** `claude-sonnet-5-5` | **Reviewer:** Gemini 4 Carbon (`2026-12-09` UTC).
- **Issue counts:** `0` blockers, `0` majors, `2` minors (`m1`, `m2`), `3` nits (`n1`–`n3`).

---

## 1. Checks, Queued WebKit Run & Seam Merges

### Foreground checks (worktree `265ff9e`)
- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 8cb83a9 -V` (under `nice -n 10 timeout 600`): **PASS** (`4` changed files, `3` code files; Prettier, ESLint `--cache`, and incremental `tsc` across `tsconfig.ink.json`, `tsconfig.worker.json`, `tsconfig.app.json`, `tsconfig.node.json` all clean).
- `nice -n 10 timeout 300 npx vitest run src/features/audio --maxWorkers=2`: **PASS** (`4` test files, `27/27` tests in `2.70s`).
- `nice -n 10 timeout 120 npx prettier --check src/features/audio/chunks.ts src/features/audio/recovery.ts src/features/audio/service.test.ts docs/notes/T12a.md`: **PASS**.

### Queued WebKit E2E repeat run (port `5912`, `dist-e2e` built at `f85a214`)
- Command:
  ```sh
  /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5912 -r "$PWD" \
    -c 'timeout 2400 npx playwright test e2e/b8-audio.spec.ts:597 --repeat-each=10 --project=webkit-landscape --project=webkit-portrait --workers=2 --reporter=line --output=/tmp/t12a-rev'
  ```
- Result: **PASS — `20/20` passed (`2.2m`)**, `0` failures (`10/10` `webkit-landscape`, `10/10` `webkit-portrait`; ticket `44`, log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/t12a-audio-20261209-135401.log`). Combined with the builder's `20/20` repeat run on `webkit-split` and `webkit-1024` plus `15/15` full-spec run, `e2e/b8-audio.spec.ts:597` is `40/40` across all four WebKit projects. Port `5912` verified free after teardown; `/tmp/t12a-rev` and `/tmp/t12a-probe` removed.

### Train 12 seam check (`git merge-tree --write-tree`)
- `Kav-1n/t12a-audio-segment` (`265ff9e`) + `Kav-1n/train-12` (`27bd79d`): **clean (exit `0`)**, tree `d8e407a06e11b8c0afa5d1d37fd4a4e405d1e012`.
- `(Kav-1n/t12a-audio-segment + Kav-1n/train-12)` + `Kav-1n/q2-a11y` (`d9ee692`): **clean (exit `0`)**, tree `499db9e0bba4add09bbde3e1fcaad6492e5e4fdd`.

---

## 2. Issues (Most Severe First)

### `m1` (minor) — Residual boot-recovery loss when segment 0's live seal failed before `appendSegment` and a byte-identical segment 1 sealed before reload
- **Where:** `src/features/audio/recovery.ts:218-243`, `docs/notes/T12a.md:76-78`.
- **What is wrong:** `runAudioBootRecovery` sets `const startMsDerived = !(first.startMs > 0)` (`recovery.ts:218`) for every segment whose first chunk has `startMs === 0`, including `segIdx === 0` (whose recorded `priorDurationMs` is genuinely `0`). Its `isSameSegment` override (`recovery.ts:237-241`) matches the first unclaimed existing segment with `seg.blob === sha` regardless of `seg.startMs`. If segment `0` is interrupted by backgrounding (`src/features/audio/serviceRuntime.ts:354-398`), its background `stopAndSeal()` fails before `appendSegment` (e.g. transient `blobStore.put` failure, keeping `[recId, 0, 0..N]` in `recChunks` per A12), and in the same session the user resumes segment `1` (`startMs: 2000`) which encodes to byte-identical audio and seals cleanly before reload, the next `runAudioBootRecovery` claims segment `1` at `segments[0]`, receives `alreadySealed: true`, skips `appendSegment`, and deletes `[recId, 0, 0..N]` — losing segment `0`. This is **not a regression** (`8cb83a9` did the exact same thing via hash-only lookup), but `docs/notes/T12a.md:76-78` slightly understates the trigger as requiring two `startMs: 0` rows *"not produced by the recorder"*.
- **Evidence:** Proven in `/tmp/t12a-probe` (`rec_d` in `probe-recovery.test.ts`): seeding `['rec_d', 0, 0]` (`startMs: 0`, unsealed) and sealing `['rec_d', 1, 0]` (`startMs: 2_000`, identical bytes) followed by `runAudioBootRecovery` returned `summaries = []`, left `segments.map((s) => s.startMs)` equal to `[2000]`, and reduced `recChunks.count()` from `1` to `0`.
- **Suggested fix:** Track in `docs/KNOWN_ISSUES.md` (exact replacement text in §7 below). In a follow-up, either add an explicit `segmentIndex` to `RecordingSegment` (ADR change) or narrow `startMsDerived` to `segIdx > 0 && !(first.startMs > 0)` (so `segIdx === 0` always uses `startMs: 0` with default `(blob, startMs)` identity) paired with `startMs`-ordered timeline/insertion so out-of-order recovery preserves stroke-to-audio offsets.

### `m2` (minor) — Three mutations that can duplicate or lose audio stay green under `src/features/audio/*.test.ts`
- **Where:** `src/features/audio/service.test.ts:1050-1160`, `src/features/audio/chunks.ts:606,610,656`, `src/features/audio/recovery.ts:268`.
- **What is wrong:** Every test in `src/features/audio` passes integer `startMs` values (`0`, `2_000`) and gives `segIdx >= 1` a positive `startMs` (`startMsDerived === false`). As a result, three mutations stay `27/27` green:
  1. Dropping `Math.round` from `sealStartMs` or the `isSame` comparison (`chunks.ts:606` / `:610`): if a caller passes sub-ms float `startMs` values that round to the same integer (e.g. `2000.4` then `2000.2`, or `s.startMs` was stored rounded at `:631` while `:610` compares unrounded `opts.startMs`), re-sealing appends a duplicate segment.
  2. Dropping `if (sealed.segmentPosition !== undefined) claimedPositions.add(sealed.segmentPosition)` (`recovery.ts:268`): when two unsealed segments both have `startMs === 0` (`startMsDerived === true`, e.g. legacy raw-`Blob` rows normalized by `normalizeRecChunk` at `chunks.ts:141-163` or a `< 0.5 ms` background interrupt where `priorDurationMs === 0`) and identical bytes, newly appended segment `0` is never claimed and segment `1` falsely matches it (`alreadySealed: true`), deleting segment `1`'s chunks.
  3. Hardcoding `segmentPosition` to `0` for newly appended segments (`chunks.ts:656`): when three unsealed raw-`Blob` segments share identical bytes (or segment `0` has different bytes and segments `1` and `2` share identical bytes with `startMs: 0`), segment `1` at index `1` claims `0` instead of `1`, and segment `2` falsely matches index `1` and loses its audio.
- **Evidence:** All three stayed `27/27` green in `/tmp/t12a-probe`, and a 25-line probe test turned all three red (`[2000, 2000]` / `[2000.4, 2000.2]` vs `[2000]`, and `[0, 1000]` vs `[0, 1000, 2000]`; see §5).
- **Suggested fix:** Extend the `T12a:` test in `src/features/audio/service.test.ts` with (1) a fractional `startMs` re-seal (`2_000.4` followed by `2_000.2` expecting one segment at `2_000`) and (2) recovery of three raw-`Blob` `recChunks` entries `['rec_raw3', 0..2, 0]` with identical bytes expecting three segments `[0, 1_000, 2_000]`.

### `n1` (nit) — `claimedPositions.add(idx)` inside the `findIndex` callback is redundant with post-seal claiming
- **Where:** `src/features/audio/recovery.ts:237-241` vs `src/features/audio/recovery.ts:268`.
- **What is wrong:** `existingRec?.segments.findIndex(...)` (`src/features/audio/chunks.ts:611`) halts immediately on the first `true` return, `sealSegmentFromChunks` returns `segmentPosition: existingIdx` (`chunks.ts:653-655`), and `recovery.ts:268` immediately calls `claimedPositions.add(sealed.segmentPosition)`. Mutating `claimedPositions` inside the predicate is redundant (mutation `M4` stays green and cannot lose or duplicate audio) and makes the predicate impure.
- **Suggested fix:** Keep `isSameSegment` pure (`(seg, idx, sha) => seg.blob === sha && !claimedPositions.has(idx)`) and let `recovery.ts:268` be the sole place that mutates `claimedPositions`.

### `n2` (nit) — `segmentPosition` for newly appended segments is read after two `await` boundaries
- **Where:** `src/features/audio/chunks.ts:627-656`.
- **What is wrong:** `appendSegment` pushes synchronously at `:627`, after which `sealSegmentFromChunks` awaits `opts.docStore.flush()` (`:643`) and `deleteSegmentChunks(...)` (`:648`) before reading `(opts.notebook.recordings.get(opts.recordingId)?.segments.length ?? 1) - 1` at `:656`. Local writers are serialized by `nen-audio-rec:<recordingId>`, so no local recorder/recovery race occurs, but capturing the appended index synchronously right after `appendSegment` avoids assuming no remote Yjs op applied to `recordings` during the awaits.
- **Suggested fix:** Capture `const appendedIdx = Math.max(0, (opts.notebook.recordings.get(opts.recordingId)?.segments.length ?? 1) - 1)` right after `appendSegment` at `:640`.

### `n3` (nit) — Fail-without-fix check was run by reverting in the worktree; one comment line is 128 cols
- **Where:** `docs/notes/T12a.md:51`, `src/features/audio/chunks.ts:577`.
- **What is wrong:** `brief-build-T12a.final.md:65` asked to prove tests fail without the fix in a `/tmp` copy or with a mutation; the builder temporarily reverted `chunks.ts` and `recovery.ts` in the worktree and restored them (`git status` is clean at `265ff9e`). Also `chunks.ts:577` runs to 128 characters (Prettier and ESLint pass).
- **Suggested fix:** None required (process/formatting nit only).

---

## 3. Root-Cause Verification & Caller Audit (Duplicate-Segment Risk)

### Root cause (`e2e/support/audio.ts:132-258` and `8cb83a9:src/features/audio/chunks.ts`)
- Confirmed in `e2e/support/audio.ts:132-258`: when `g.MediaRecorder === undefined` (headless Linux WebKit), `LinuxWebKitMediaRecorder` reports `audio/mp4;codecs=mp4a.40.2` (`:175,:192`), resets `emittedHeader = false` on `start()` (`:199`), emits deterministic 1000 ms chunks starting from phase `0` of a `220 Hz` sine with a fixed 44-byte WAV header on chunk `0` (`makeWavHeader` `:134-155`, `makePcmChunk` `:157-171`), and emits a deterministic `250 ms` tail slice on `stop()` (`:222`). Because `joinChunksToBlob` (`src/features/audio/chunks.ts:522-539`) only runs `patchWebmDuration` on `audio/webm*`, two `audio/mp4` segments with the same number of `1 s` chunks produce byte-identical `Blob`s and identical SHA-256 digests.
- At `8cb83a9`, `sealSegmentFromChunks` matched `existingRec?.segments.find((s) => s.blob === sha256) ?? null`. On segment 2's seal, it matched segment 1's `sha256`, skipped `registerAsset` and `appendSegment`, flushed `docStore`, deleted `[recordingId, 1, 0..N]` from `recChunks`, and returned `alreadySealed: true`.
- Verified in `/tmp/t12a-probe` (`HEAD` with `chunks.ts` and `recovery.ts` replaced from `8cb83a9`): `T12a:` fails at `src/features/audio/service.test.ts:1090:37` (`AssertionError: expected true to be false` on `expect(second?.alreadySealed).toBe(false)`), while the updated `M2:` test passes (`69ms`).

### Caller audit: every `sealSegmentFromChunks` path passes consistent `Math.round(startMs)` on re-seal
Checked every caller (`git grep sealSegmentFromChunks src/` finds only `recorder.ts:527` and `recovery.ts:220`) and every lifecycle path:
1. **Live recording seal (`src/features/audio/recorder.ts:527`):** `ActiveRecorderSession.stopAndSeal()` guards re-entry with `if (finishing) return ...; finishing = true;` (`recorder.ts:477,485`), so a session calls `sealSegmentFromChunks` at most once. Every `recChunks` row written by that session (`recorder.ts:398`) and the `sealSegmentFromChunks` call (`recorder.ts:534`) receive the exact same immutable `deps.priorDurationMs`.
2. **Background interrupt (`src/features/audio/serviceRuntime.ts:354-398`), manual stop (`:683-822`), error stop (`:580-584`), and 30-min pending cap (`:602-606`):** Each takes ownership of `activeRec` (`const rec = activeRec; activeRec = null;` at `:356-357`, `:687-688`, `:1258-1259`) before calling `stopAndSeal()`, preventing concurrent double seals. On failure before `docStore.flush()`, A12 leaves `recChunks` intact for boot recovery without retrying in-memory.
3. **Resume after backgrounding or reload (`src/features/audio/serviceRuntime.ts:478-487, 1219-1240`):** Computes `segmentIndex = Math.max(resumePrompt.nextSegmentIndex, existing?.segments.length ?? 0)` and `priorDurationMs = Math.max(resumePrompt.priorDurationMs, storedDuration)` (`:483-486`). Both `resumePrompt.priorDurationMs` (`:360` `Math.round(rec.session.totalOffsetMs())`, or `:1233` `summary.totalDurationMs`) and `storedDuration` (sum of integer `startMs + durationMs`) are non-negative integers, and this starts a *new* segment (`segmentIndex >= prev + 1`), never a re-seal of an earlier segment.
4. **Retry on start failure (`src/features/audio/serviceRuntime.ts:251-271, 441-443, 675`):** Only reachable before `activeRec` is installed or any chunk is written; retrying invokes `record` or `resumeInterrupted` cleanly.
5. **Boot recovery (`src/features/audio/service.ts:44-65`, `serviceRuntime.ts:1154-1249`, `recovery.ts:218-243`):** Invoked at most once per `AudioService` lifecycle on boot (`service.ts:44-65`). When `first.startMs > 0` (every resumed segment recorded with `priorDurationMs > 0`), `recovery.ts:219,227` passes `startMs: first.startMs` (`=== deps.priorDurationMs`), so `Math.max(0, Math.round(first.startMs))` matches the `sealStartMs` stored by `recorder.ts:534` (or by a prior recovery pass). When `!(first.startMs > 0)`, `startMsDerived` is `true` and `isSameSegment` matches by `(sha256, unclaimed index)` so a shifted `cumulativeStartMs` does not cause duplication. **No new duplicate-segment path exists.**

---

## 4. Recovery Matcher Walkthrough (`src/features/audio/recovery.ts`)

| Case | Scenario | Code walkthrough & `/tmp` Vitest verification | Result |
| --- | --- | --- | --- |
| **(a)** | Crash between `appendSegment`/`flush()` and `deleteSegmentChunks` for segment `0` (`first.startMs === 0`, derived start) | `cumulativeStartMs` starts at `2000` (`recovery.ts:198`); `startMsDerived` is `true` (`:218`), so `startMs = 2000` (`:219`) and `isSameSegment` (`:237-241`) checks `segments[0]` (`blob === sha`, `!claimedPositions.has(0)`), claims `0`, and returns `true`. `chunks.ts:614` skips `appendSegment`, flushes, deletes `[recId, 0, ...]`, and returns `alreadySealed: true, segmentPosition: 0`. `segmentsRecovered` stays `0` (`recovery.ts:272`), emitting no reload banner. Proven in `probe-recovery.test.ts` (`rec_a` step 1). | **1 segment** (`[0]`), `0` rows left, no false reload notice. |
| **(b)** | Same crash for a later segment (`segIdx >= 1`) with stored `first.startMs > 0` (including when its bytes equal segment `0`'s) | `startMsDerived` is `false` (`recovery.ts:218`); `startMs = first.startMs` (`2000`), `isSameSegment` is omitted (`:235`). Default `isSame` (`chunks.ts:610`) checks `s.blob === sha256 && s.startMs === 2000`: skips `segments[0]` (`startMs: 0`), matches `segments[1]` (`idx = 1`), skips `appendSegment`, deletes `[recId, 1, ...]`, returns `alreadySealed: true, segmentPosition: 1`. Proven in `probe-recovery.test.ts` (`rec_a` step 2). | **1 segment for `segIdx = 1`** (`[0, 2000]` total), `0` rows left. |
| **(c)** | Two unsealed segments with identical bytes (`[recId, 0, ...]` at `0` and `[recId, 1, ...]` at `2000`, or both `startMs: 0`) | `segIdx = 0` finds `segments = []`, appends at `startMs: 0` (`segmentPosition: 0`), `claimedPositions.add(0)` (`recovery.ts:268`), `cumulativeStartMs = 2000`. `segIdx = 1` with `first.startMs = 2000` uses default `(sha, 2000)` (`segments[0].startMs === 0` misses) and appends at `2000`; even with `first.startMs = 0`, `claimedPositions.has(0)` skips `segments[0]` and appends at `cumulativeStartMs = 2000`. Proven in `service.test.ts:1136-1154` and `probe-recovery.test.ts` (`rec_c`). | **Both appended** at `[0, 2000]`, `segmentsRecovered: 2`, `0` rows left. |
| **(d)** | Residual case: segment `0` failed before `appendSegment` (rows kept per A12), byte-identical segment `1` (`startMs: 2000`) sealed and appended, then boot recovery runs | `segments` holds `[{ blob: sha, startMs: 2000 }]` at `idx = 0`. For `segIdx = 0`, `first.startMs === 0` sets `startMsDerived = true`; `isSameSegment` sees `segments[0].blob === sha` and `!claimedPositions.has(0)`, claims `0`, returns `alreadySealed: true`, skips `appendSegment`, and deletes `[recId, 0, ...]` (**segment `0` audio lost**). **`8cb83a9` did the exact same thing** (`segments.find((s) => s.blob === sha256)` matched `segments[0]` and deleted segment `0`'s rows), so this is **not a regression**. **Candidate tighter rule check:** matching only `seg.startMs === 0 \|\| seg.startMs >= initialEndMs` fixes single-crash `(d)`, **but is unsafe across a two-crash chain** if a `segIdx > 0` row ever has `first.startMs === 0` (e.g. legacy raw `Blob`): if boot 1 appends seg 1 at `2000..3500` (delete fails) and seg 2 at `3500..5000`, boot 2 starts with `initialEndMs = 5000`, so `seg1.startMs = 2000` fails `=== 0 \|\| >= 5000` and duplicates seg 1 at `5000`. Narrowing `startMsDerived` to `segIdx > 0 && !(first.startMs > 0)` safely fixes `(d)` for `segIdx === 0` without breaking multi-crash idempotence (note `appendSegment` still pushes at the tail of `Y.Array`, so `buildSegmentTimeline` at `constants.ts:422` would clamp playback start unless segments are sorted/inserted by `startMs`). Tracked as `m1` + `KNOWN_ISSUES` in §7. | **Claims seg 1 (`idx 0`), reports `alreadySealed`, deletes seg 0's rows (audio lost); same as `8cb83a9` (not a regression).** |
| **(e)** | `claimedPositions.add(idx)` inside `findIndex` callback; behaviour if seal throws after a match | In `recovery.ts:238-240`, `if (seg.blob !== sha \|\| claimedPositions.has(idx)) return false;` runs before `claimedPositions.add(idx); return true;`, and `Array.prototype.findIndex` (`chunks.ts:611`) stops on the first `true`, so **only the single matched index is claimed**. After a match (`existingSeg !== null`), the only throwing call is `await opts.docStore.flush()` (`chunks.ts:643`; `deleteSegmentChunks` at `:647-651` catches all errors). Because `recovery.ts:220` does not catch per-segment errors, a `flush()` rejection aborts the `recordingId` pass, keeps `recChunks` intact (A12), releases `nbDocId` and the Web Lock, and discards the local `claimedPositions` `Set`. Proven in `probe-recovery.test.ts` (`rec_a` step 5). | **Only matched index claimed; post-match throw aborts pass cleanly with A12 intact.** |
| **(f)** | `segmentPosition` for an appended segment assumes `appendSegment` pushes to the end (`src/model/notebook.ts:656`) | Confirmed at `src/model/notebook.ts:656` (`(segs as Y.Array<unknown>).push([entry])`) and `readRecording` (`:347-356`, reads `segsVal.toArray()` in `Y.Array` order; pushed entry has valid non-empty `blob`, so `readSegment` at `:215-227` never drops it). Local concurrency is serialized by `nen-audio-rec:<recordingId>` (`recovery.ts:58,156`, `serviceRuntime.ts:511`); capturing the index before `await opts.docStore.flush()` is noted as `n2`. | **Confirmed (`Y.Array.push` appends to end).** |

---

## 5. Test Gate & Mutation Table

- **Old `M2:` test (`src/features/audio/service.test.ts:926-1048`):** Confirmed sound. Changing the second seal of `segmentIndex: 1` from `startMs: 3_500` to `startMs: 2_000` (`:1022,:1034`) accurately models `B8-fix.md` ruling M2 (*"sealing the same chunks twice gives one segment"*), whereas `3_500` had inadvertently tested sealing a different timeline span with identical bytes.

| # | Mutation | `file:line` | Test result (`npx vitest run src/features/audio`) | Can lose or duplicate audio? |
| --- | --- | --- | --- | --- |
| 1 | Hash-only identity in `chunks.ts` (`s.blob === sha256`) | `src/features/audio/chunks.ts:610` | **FAILED:** `T12a:` at `src/features/audio/service.test.ts:1090:37` (`expected true to be false`) | Yes — drops byte-identical second segment (T12a bug). |
| 2 | Identity without `Math.round` (`s.startMs === Math.max(0, opts.startMs)` at `:610`, or `sealStartMs = Math.max(0, opts.startMs)` at `:606`) | `src/features/audio/chunks.ts:606,610` | **Stayed green** (`27/27` passed) | **Yes (`m2`)** — float `startMs` inputs (`2000.4` vs `2000.2`) duplicate segments on re-seal. |
| 3 | No recovery matcher (omit `startMsDerived ? { isSameSegment } : {}`) | `src/features/audio/recovery.ts:235-243` | **FAILED:** `M2:` at `service.test.ts:992:29` (`length 1` got `2`) and `T12a:` at `service.test.ts:1132:44` (`[0, 2000, 4000]` vs `[0, 2000]`) | Yes — duplicates segment `0` on crash recovery. |
| 4 | Matcher never claims in callback (drop `claimedPositions.add(idx)`) | `src/features/audio/recovery.ts:239` | **Stayed green** (`27/27` passed) | **No (`n1`)** — `findIndex` stops on first `true` and `recovery.ts:268` claims `sealed.segmentPosition` (`existingIdx`) immediately after. |
| 5 | No `claimedPositions.add(sealed.segmentPosition)` after seal | `src/features/audio/recovery.ts:268` | **Stayed green** (`27/27` passed) | **Yes (`m2`)** — drops second unsealed `startMs: 0` (e.g. raw-`Blob`) segment with identical bytes. |
| 6 | `segmentPosition` always `0` for an appended segment | `src/features/audio/chunks.ts:656` | **Stayed green** (`27/27` passed) | **Yes (`m2`)** — drops third unsealed `startMs: 0` (e.g. raw-`Blob`) segment when appended index `>= 1` goes unclaimed. |

**Proposed test addition (`m2`, verified in `/tmp/t12a-probe` to fail on mutations 2, 5, and 6):**
- Seal `['rec_round', 1, 0]` at `startMs: 2_000.4`, then re-seal identical bytes at `startMs: 2_000.2` -> expect `segments.map((s) => s.startMs)` to equal `[2_000]`.
- Store three raw `Blob` rows `['rec_raw3', 0..2, 0]` with identical bytes in `recChunks` (`normalizeRecChunk` sets `startMs: 0` on each), run `runAudioBootRecovery` -> expect `segments.map((s) => s.startMs)` to equal `[0, 1_000, 2_000]`.

---

## 6. Shared-Blob & Hash-Lookup Verification

| Subsystem | `file:line` | Verification (2 segments of 1 recording sharing a blob; 2 recordings sharing a blob where 1 is trashed & purged) | Status |
| --- | --- | --- | --- |
| **Local Blob GC** | `src/storage/blobGc.ts:502-508, 566-606, 739-765, 873-904` | Open notebooks add every `!isPurgeValid(rec)` segment hash to `protectedByOpenNotebook` (`Set`, `:502-508`); closed notebooks add every `!isPurgeValid(rec)` segment hash to `nbRefs` (`Map`) and `globalReferencedHashes` (`Set`, `:566-576`). There is no per-segment delete (`src/model/notebook.ts:157-175`). If recording A and recording B share `sha` (same or different notebooks) and A is trashed + validly purged, B still puts `sha` into `globalReferencedHashes` (`:741`) and keeps an active `undefined` entry in `registryUnrefAges` (`:591, :757-760`), so `blobs` and live `assets` entries are never collected. | Checked & fine |
| **Version snapshots** | `src/storage/versions.ts:575-607` (`:596-601`), `src/storage/blobGc.ts:744`, `src/sync/engine/blobs.ts:1049-1053` | `collectNotebookBlobHashes` gathers `acc.assets()` plus every `segment.blob` of every `!isPurgeValid(recording)` (`includeTrashed: true`) into a `Set<string>`. Local GC (`versionHashes`) and remote Drive GC (`readBlobPins`) both pin every referenced hash. | Checked & fine |
| **Local purge & copy** | `src/storage/purge.ts:578-654, 724-735, 844-873` | `purgeLocalInternal` for `'recording'` (`:724-735`) and `'notebook'` (`:578-654`) never deletes directly from `blobs`; both delegate to `scheduleBackgroundBlobGc` (`:652, :734`). `writeCopiedNotebookDoc` (`:844-873`) clones all `!validPurge` `recordings` (preserving multi-segment `Y.Array`s) and `assets` (clearing `unrefAt`). | Checked & fine |
| **Sync push/pull & sync purge / remote GC** | `src/sync/engine/push.ts:104-122`, `pull.ts:110-140`, `purge.ts:190-200, 214-217`, `blobs.ts:96-118, 202-215, 831-883, 938-1073` | Push/pull sync `nb:<id>` as Yjs updates (`segments` is a `Y.Array`, zero hash dedupe). Sync `targetFiles` returns `[]` for `'recording'` (`sync/engine/purge.ts:215-216`). In `sync/engine/blobs.ts`, `buildRegistry` / `applyRegistry` track all referencing `owners`; even if notebook A is purged (`recordPurgedBlobs` sets `gone[sha]`, `:866-868`), `maintainRemoteBlobs` (`:1041-1046`) keeps `sha` in `live` while any non-purged notebook's `assets` contains `sha`, and `collectRemoteBlobs` (`:950, :981`) skips trashing and clears `gone[sha]`. | Checked & fine |
| **`registerAsset` idempotence** | `src/model/notebook.ts:851-881` | Keyed by `sha256` on `assetsMap`; re-registering an existing `sha256` updates metadata via `setMapFieldIfChanged` and deletes `unrefAt` (`:860-862`). Safe when multiple segments or recordings register the same `sha256`. | Checked & fine |
| **Export & backup (`.nen`, `.nenbackup`, PDF)** | `src/app/services/exportNotebook.ts:179, 201-217`, `src/features/export/nen/writer.ts:48, 96-99`, `src/features/export/backup/writer.ts:260-297, 377, 536, 554`, `importer.ts:188-197, 302-332` | `.nen` and `.nenbackup` deduplicate archive `blobs/<sha256>` entries via `Set`/`Map` while preserving `docs/nb:<id>.ybin` intact; import writes each unique blob once to `blobStore` and clones all non-purged recordings and segments. PDF backup (`backupExporter.ts`) renders pages only. | Checked & fine |
| **Player & stroke replay** | `src/features/audio/player.ts:36-39, 149-190, 250-288, 316-465`, `constants.ts:411-471`, `replay.ts:39-72` | `buildSegmentTimeline` (`constants.ts:411-434`) builds per-index `ResolvedSegmentSpan`s with distinct `timelineStartMs`/`timelineEndMs`. `PreloadedUrlSlot` (`player.ts:36-39`) is keyed by `segmentIndex` (no hash-keyed decode cache), and `buildUrlSlot` (`:250-262`) mints a fresh `createObjectURL(blob)` per slot so revoking segment `0`'s URL on boundary handoff (`:352`) never revokes segment `1`'s URL. Replay (`replay.ts`) keys strictly on `(recordingId, offsetMs)`. | Checked & fine |

- **View on the builder's "no GC test needed" note (`docs/notes/T12a.md:42-43`):** **Agreed (not a finding).** `brief-build-T12a.final.md:63,69` restricted edits to `src/features/audio/**` and required tests for *"each shared-blob case you fix"*. Because `src/storage/blobGc.ts` already handles shared blobs safely via set union (`globalReferencedHashes`) and all-entries `registryUnrefAges` checks, no storage fix was needed and editing `src/storage/*.test.ts` would have violated the brief's path scope. Adding a cross-recording shared-blob purge/GC pin test in `src/storage/gcPurgeAndTorture.test.ts` is an appropriate follow-up.

---

## 7. `docs/KNOWN_ISSUES.md` Recommendation

- **Comparison with `Kav-1n/train-11:docs/KNOWN_ISSUES.md:711-718` and `docs/notes/T12a.md:74-78`:**
  - Train 11 (`docs/KNOWN_ISSUES.md:711-718`) carries `(B8, T12a)` describing both the dropped byte-identical second segment and the `e2e/b8-audio.spec.ts:597` WebKit flake.
  - That live/E2E bug and WebKit flake are resolved by `f85a214`, so the old text must not remain as-is. However, rather than removing the bullet completely (builder item 1) or using the builder's item 2 wording (*"two such rows in one recording (not produced by the recorder, which stores `priorDurationMs`)"*, which misses residual case `3(d)`), **rewrite the `(B8, T12a)` bullet in place** to record only the residual boot-recovery edge case (`m1`).

- **Recommended exact replacement text for `docs/KNOWN_ISSUES.md:711-718`:**
  ```markdown
  - (B8, T12a) In `runAudioBootRecovery` (`src/features/audio/recovery.ts:218-243`), an orphan segment whose first chunk
    has `startMs === 0` (`startMsDerived`) matches the first unclaimed existing segment with the same blob SHA-256. If
    segment 0's background seal failed before `appendSegment` (keeping its `recChunks` rows per A12), and a resumed
    segment 1 in the same recording encoded to byte-identical audio and sealed before reload, boot recovery claims
    segment 1's position (`alreadySealed: true`) and deletes segment 0's `recChunks` rows, losing segment 0. Fix: store an
    explicit segment index/id on `RecordingSegment` (or restrict `startMsDerived` to `segIdx > 0` so `segIdx === 0` always
    uses `startMs: 0` with default `(blob, startMs)` identity, and order recovered segments by `startMs`).
  ```

---

## 8. Checked and Fine (Scope, API Quality & Unverified Items)

- **Scope (`8cb83a9...265ff9e`):** Exactly 4 files changed (`src/features/audio/chunks.ts`, `src/features/audio/recovery.ts`, `src/features/audio/service.test.ts`, `docs/notes/T12a.md`). Zero edits to UI components, strings, CSS, `e2e/`, `src/storage/`, or coordinator-owned files. ADR-0002 §2 import boundaries respected.
- **API & types (`src/features/audio/chunks.ts:554-578`):** `SealSegmentOptions.isSameSegment` and `SealedSegmentResult.segmentPosition` are minimal, strictly typed (zero `any`, `exactOptionalPropertyTypes`-clean), documented, and exercised.
- **Data safety invariants (`D5`, `D6`, `A12`, `M2`):** `blobStore.put` -> `registerAsset(..., AUDIO_ORIGIN)` -> `appendSegment(..., AUDIO_ORIGIN)` -> `await docStore.flush()` -> `deleteSegmentChunks` ordering in `chunks.ts:601-651` is preserved intact.
- **Unverified:** Real-iPad Safari `MediaRecorder` behaviour on equal-length muted/silent segments (whether two separate AAC/MP4 `MediaRecorder` instances can emit byte-identical containers on iPadOS hardware) remains **unverified** without physical iPad hardware.
