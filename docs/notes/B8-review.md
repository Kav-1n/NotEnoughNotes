VERDICT: FIX NEEDED

# B8 review (AUD-1, AUD-2)

- Reviewer: Antigravity claude-sonnet-5-5. Builder: gemini-4-carbon. Date: 2026-12-08 (UTC).
- Branch `Kav-1n/b8-audio` at `0d2e0e4`, diff `23b8907...HEAD` (48 files).
- Two majors, both against "never lose data" (D5/D6/A12): a failed chunk write silently ends persistence (M1), and a segment can be sealed twice (M2). Everything else is minor or nit.

## Commands and results

| Command | Result |
|---|---|
| `npm run typecheck` | PASS (4 projects) |
| `npx eslint --cache . --max-warnings 0` | PASS (no output) |
| `npx vitest run src/features/audio src/app/audio src/app/editor/audio --maxWorkers=2` | PASS, 5 files, 18 tests (the `src/app/editor/audio` folder has no tests) |
| `npm run build`, `npm run check:dist` | PASS (238 files, CSP verified) |
| `npm run check:bundle` | PASS: library initial JS 189.7 KB gz (cap 200), editor chunk 115.9 KB gz (cap 250), precache 5.34 MB (cap 12) |
| `node scripts/bundle-report.ts --base 23b8907` | library initial JS +0.71 KB gz (cap +1.0 KB), Lucide icons 61 -> 61. Audio in the initial chunk: `service.ts` +0.78, `GlobalRecordingPillFill` +0.25, `extension.ts` +0.16, `boot.ts` +0.07 |
| `npm run build:e2e`, then `E2E_PORT=5890 E2E_WORKERS=2 npx playwright test e2e/b8-audio.spec.ts --project=chromium-landscape` | PASS, 4/4 (30.9 s) |
| `git merge-tree --write-tree --name-only HEAD Kav1n/train-6` | 3 conflicts, see "Train 6" |

No full CI ran, per the coordinator's policy.

### E2E

`build:e2e` ok; chromium-landscape `e2e/b8-audio.spec.ts` 4/4 passed in 30.9 s. WebKit projects were not run (Linux WebKit has no MediaRecorder; the builder used a stand-in).

## Probe table

Probes were temporary `src/features/audio/__probe__*.test.ts` files, deleted after the run. `git status` is clean apart from this file.

| Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|
| A12 / "never sealed twice": chunks re-appear after seal (crash between `flush()` and `deleteSegmentChunks`, or a failed delete) | Boot recovery run, same chunk row written again, recovery run again | One segment | Two segments with the same blob sha (`[0,2000]`, `[2000,2000]`); the second shifts the timeline | DEFECT (M2) |
| Chunk write failure | `store.tx` rejects `QuotaExceededError` on the 2nd `recChunks` put, then 5 s of recording, then Stop | Error surfaced; every later chunk still attempted; segment sealed | Only 1 write attempted after the failure (puts stays 2); chunks 2-5 never written; Stop rejects; 0 segments; no toast; state `idle`; 4 unhandled rejections | DEFECT (M1) |
| D5 order (blob put, `registerAsset`, `appendSegment`, `flush`, delete chunks) | Read `chunks.ts:538-573`; unit spies in `chunks.test.ts` | D5 order | Correct | OK |
| D6 `AUDIO_ORIGIN` on create, registerAsset, appendSegment, rename, trash | Read all call sites | AUDIO_ORIGIN everywhere | Correct. Recovery uses `'system'` for `ensureMeta`, `pages.create` and `library.notebooks.create` | OK |
| Web Lock skip in recovery | Read `recovery.ts:44-59`; covered by `service.test.ts` | Live tab's rows untouched | OK | OK |
| Tap routing with an item over a stroke | Read `selection/tap.ts` and `hitAt` | B8 does not take the tap | `hitAt` returns `strokeId: null` when an item is hit, so B8 returns `false` | OK |
| Replay under stroke move (reasoned, not run) | Read `replay.ts:303-309` cache key | Cache refreshed | Key is `createdAt` + colour + width only. `bakeTransform` keeps `createdAt` and, for a translate, the width, so the cached path and bbox go stale | DEFECT (m1) |
| Codec order, `1 byte/100 ms` peaks, six speeds, `preservesPitch`, `<= 2` audio elements, stored `durationMs` | Read code plus the unit tests | Per ADR | Correct | OK |
| Replay 1,000-stroke redraw p95 | Not re-measured | Builder reports `< 2 ms` (`replay.test.ts`, passes) | Passed, not independently measured | unverified |

## Findings

### Major

**M1. One failed `recChunks` write silently ends persistence; Stop throws and nothing is sealed.**
- `src/features/audio/recorder.ts:312`: `writeChain = writeChain.then(() => writeRecChunk(...))`. After the first rejection, every later `.then` is skipped.
- `recorder.ts:397`: `await writeChain` then throws inside `stopAndSeal`, so `sealSegmentFromChunks` is never reached.
- `serviceRuntime.ts:618-638`: `stop()` has already set `activeRec = null` and `idle`, then rejects. There is no toast and no state, and the UI shows a normal idle state.
- Evidence: probe above. A QuotaExceeded or an IndexedDB abort on a full iPad mid-lecture loses everything after the failing chunk. The earlier chunks only come back at the next app boot (and only as far as the failure). The user is never told while recording.
- Suggested fix: catch per chunk (`writeChain = writeChain.then(write).catch(...)`), retry once, count failures and expose them. On failure show a persistent `warning` toast and keep the recorder state flagged. In `stopAndSeal`, never let a failed write block sealing the chunks that were stored, and have `stop()` catch and show an error toast. Add a unit test with a failing `store.tx`.

**M2. Segment can be sealed twice (no idempotence).**
- `src/features/audio/chunks.ts:517-573` and `recovery.ts:195-242`. Seal appends a segment without checking whether the same blob (sha256) or the same `segmentIndex` is already in the recording. Chunks are deleted only after `flush()`, so a crash or tx failure between `flush()` (line 570) and `deleteSegmentChunks` (line 573) leaves the rows behind. The next boot recovery re-seals them.
- Evidence: probe above, 2 segments with the same blob and a shifted `startMs`. Playback repeats the audio and every later stroke offset after that segment sits on the wrong timeline.
- Suggested fix: before `appendSegment`, skip if `recording.segments.some(s => s.blob === sha256)` (the blob is content-addressed, so the sha is the natural key), still run `flush()` and the delete. Add a test: seal twice with the same chunks gives one segment.

### Minor

**m1. Replay cache goes stale when a recorded stroke is moved or edited.** `replay.ts:303-309`. The `CachedReplayStroke` is reused when `createdAt`, colour and width match. A lasso move with `bakeTransform` keeps those, so the old path and bbox stay, and the real stroke is excluded from tiles. The moved stroke shows at its old position while the player is open. Fix: compare a cheap sample digest (length plus first and last x/y), or invalidate on page `observe` for the touched ids.

**m2. Multi-segment handoff on iPad Safari is unverified and fails silently.** `player.ts:318-322` plays a never-played second `<audio>` element programmatically from `onended` or the tick, and swallows the rejection (`.catch(() => undefined)`). iOS Safari typically requires a user gesture per element. On failure `playing` stays true and the wall-clock playhead keeps moving with no sound. Fix: reuse one element and swap `src` (the gesture grant stays), or surface the failure and set `playing = false`. Unverified on a real iPad.

**m3. Boot recovery always loads the full runtime chunk.** `service.ts:57-64` imports `serviceRuntime` (recorder, player, recovery) on every boot after `quiet()`, even when `recChunks` is empty. It is deferred, so A13 holds for the initial JS, but a cheap `recChunks.count()` check first would avoid downloading the chunk on most boots.

**m4. Stop with zero stored chunks leaves an empty recording and still shows "saved".** `chunks.ts:522-524` returns `null`, and `serviceRuntime.ts:631` falls back to `segmentElapsedMs`. The `recordings.create` row already exists with no segments. This leaves an empty entry that "Recordings" counts as live. Fix: trash or skip it, or say "nothing recorded".

**m5. Record action in notebook B while recording in notebook A stops A.** `extensionRuntime.ts:155-165`: `audio.recordToggle` uses the global `isRecordingActive()`. The action is `checked` in every notebook and Stop wins. This is surprising, though not data loss (it seals). Fix: scope `checked` and `run` to `state.notebookId === ctx.notebookId`.

### Nit

- n1. `src/model/notebook.ts` rename fallback title `'Recording'` is a hard-coded English literal in the model. Use the `audio.defaultTitle` pattern at the caller.
- n2. Resume announces `audio.startedAnnounce`, not a distinct "resumed" string (`serviceRuntime.ts:615`).
- n3. Notes mention `recoverNow` on the `AudioService` interface, but `service.ts` does not expose it.
- n4. Chunk 0 duration is `max(1000*(idx+1), elapsed)` (`recorder.ts:297`), so a recovered partial segment can overstate its duration by up to 1 s.

## Train 6 merge (`Kav1n/train-6` at `8e0b9ed`)

`git merge-tree` reports three content conflicts. Resolution is "keep both sides" in each:
- `src/app/compose.ts`: the import lines (B8 `createAudioService` and `GlobalRecordingPillFill`, B4 `bootTemplates`, B12 `launchFlag` and `lazyKeymap`).
- `src/app/editor/installs.ts`: the import block (B8 audio imports, B4 and B6 and B12 imports).
- `src/app/services/device/device.test.ts`: `FILLED_OWNER_BLOCKS` (B8 vs B4 and B12; the merged set must contain both `B8`, `B4` and `B12`) and the key list (`audio.playbackRate` vs `pages.navigatorTab` and `pages.customTemplates`).

The merged `FILLED_OWNER_BLOCKS` must be checked by running `device.test.ts` after the merge. No other file conflicts.

### Tap routing

- B8's handler is a `selection.registerTapHandler`, registered only while the player is open and a recording is active. `tap.ts` calls handlers newest first, before `onTap` and normal select. The handler returns `false` unless the hit is a stroke with `audio`, so selection is normal otherwise. B8 is the only non-test user of `registerTapHandler` on train 6.
- B6 images: `hitAt` returns the item and `strokeId: null` when an item is hit, so an image over a stroke keeps its tap. No stealing.
- B12 palm shield and tap owners: tap owners only guard B5's armed text handle at the raw down. They apply to the recogniser's `selectAt` as a whole, so B8 sees nothing in that case, which is correct. The palm shield drops a touch that follows a pen event; the one-finger tap still arrives as `selection.selectAt` otherwise.
- Cases where a finger tap will not seek (real, matches the builder's own note):
  - `oneFingerMode === 'draw'`: a finger draws and no tap fires.
  - The text tool: the action is `text.insertAt`, not `selectAt`.
  Neither is a bug in B8, but it should be a known issue (use the scrubber or Lasso). B8 should not register a tap owner.

## Checked and fine

- D5/D6/A12 ordering in the happy path, `AUDIO_ORIGIN` on every recording write, canvas undo isolation (tests).
- Web Lock held while recording and released after the seal; the hidden/track-ended seal runs through `bridge.runInBackground`; the interrupted prompt is `segmentIndex + 1`.
- Wake lock acquired on record and resume, released on pause, stop and interrupt; `services.idle` blocker registered.
- Codec negotiation order; `<= 2` audio elements; object URLs revoked; stored `durationMs` used (not `audio.duration`); six speeds with `preservesPitch`.
- Replay: no rAF loop, transition timers only, redraw on seek or state change; `excludeFromTiles` released on teardown.
- Delete uses a danger Dialog and trashes with `AUDIO_ORIGIN`; mic denied gives the toast and zero writes.
- No user-visible "sync" wording in `src/features/audio` or in the added `audio.*` strings (only code identifiers).
- Shared-file edits stay inside the marked regions; no package added; `requestBlob` stays optional and unwired, as ruled.
- Bundle: +0.71 KB gz on the library entry (cap +1.0), icons 61 -> 61.

## Unverified

- Real-iPad `MediaRecorder` (WebM/MP4), WebM and MP4 playback across devices, and microphone interruptions.
- iOS Safari autoplay of the second segment (m2) and wake lock on iPadOS.
- WebKit E2E (not run; Linux WebKit has no `MediaRecorder`, so it uses the builder's stand-in).
- Replay redraw p95 and the segment hash time were not re-measured.
- Axe and VoiceOver announcements across `320`, `507`, `1024` and `1366 pt` (not re-run; covered by the builder's E2E).
- The m1 stale-cache effect was found by reading and was not run.
