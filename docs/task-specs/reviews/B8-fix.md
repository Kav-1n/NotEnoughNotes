# B8-fix — coordinator rulings on the B8 review (2026-12-08)

Review: `docs/notes/B8-review.md` (`3fa6f8c` on `Kav-1n/b8-audio`), by claude-sonnet-5-5, of the code at `0d2e0e4`.
Verdict FIX NEEDED: 0 blockers, 2 majors (M1, M2), 5 minors (m1 to m5) and 4 nits (n1 to n4). The coordinator
accepts every finding, with the rulings below. Aim to make this the only round: after the re-check, findings below
major go to `docs/KNOWN_ISSUES.md`.

The fixer is gemini-4-carbon, the B8 builder, in its worktree on `Kav-1n/b8-audio` (port 5890); claude-sonnet-5-5
re-checks. Paths: B8's allowed paths (`docs/task-specs/B8.md`), plus the three train-6 conflict files below.
`src/storage/**`, `src/ink/**` and the engine stay closed: if a ruling needs them, stop and ask. Order: rulings M1 and
M2, then m1, m2, m4, m3, the nits, then the named merge, then the checks and the note.

## Merge first

1. `3fa6f8c` is already your head (the review note). Queue no full CI: merge train 7 is B8's merge CI.
2. Before the final checks, merge the commit the coordinator names: train 6 with B4's end-card fix, or integration
   once train 6 has landed (B4 pages, B6 images, P1 slice B, B12's fix round). A dry run against `8e0b9ed`
   conflicts in three files; keep both sides in each:
   - `src/app/compose.ts`: the import lines (B8's `createAudioService` and `GlobalRecordingPillFill`, B4's
     `bootTemplates`, B12's `launchFlag` and `lazyKeymap`);
   - `src/app/editor/installs.ts`: the import block (B8's audio imports beside B4's, B6's and B12's);
   - `src/app/services/device/device.test.ts`: `FILLED_OWNER_BLOCKS` holds `B8`, `B4` and `B12`, and the key list
     holds `audio.playbackRate`, `pages.navigatorTab` and `pages.customTemplates`. Run the test after the merge.
   - Keep the `import()` form for `reconcilePurges` and `runBlobGc` in `createAppServices.ts` (P1).
   - B4's `boot` lint entry arrives with this merge, so move B8's start-up import to `src/features/audio/boot.ts` as
     B8.md:318-319 says, and show in the note that `check:bundle` still passes.
   If no name has come when you reach the final checks, ask.

## Rulings

1. **M1 major, a failed chunk write ends persistence.** No chunk write may break the chain or block the seal.
   - Each write is caught. A chunk that fails stays in an in-memory pending list, in order, and every later attempt
     (the next chunk, or a retry timer of about 2 s) writes the pending chunks first. The stored chunks are then
     always a contiguous prefix of the segment, so a seal never has a hole.
   - While a write is failing, show one persistent `warning` toast (a quota error says storage is full; any other
     error a generic message) and flag the recorder state so the RecordingPill caption says the recording is not
     being saved. Clear both when writes succeed again. New strings go to B8's catalogue with `// src:` lines;
     never the word "sync".
   - Cap the pending audio at 30 minutes. At the cap, stop and seal what is stored and show an error toast.
   - `stopAndSeal` tries the pending chunks once more, then seals the stored prefix. `stop()` never rejects into
     the void: it catches, shows an error toast when part of the recording could not be saved, and ends in a
     consistent idle state with no unhandled rejection.
   - Tests: a `store.tx` that rejects `QuotaExceededError` on chunk 2 and recovers at chunk 4 stores every chunk in
     order and seals one complete segment; a write that never recovers seals the stored prefix, shows the toast
     and leaves no unhandled rejection; the cap path. Show that the first test fails on `0d2e0e4`.
2. **M2 major, a segment can be sealed twice.** Before `appendSegment` (`chunks.ts` seal and `recovery.ts`), skip the
   append when the recording already has a segment with the same blob sha256 (the blob is content-addressed;
   `RecordingSegment` has no index), and still run `flush()` and delete the chunk rows. Tests: sealing the same
   chunks twice gives one segment; a crash between `flush()` and the delete (rows left behind) recovers to one
   segment with an unchanged timeline. Show that the second test fails on `0d2e0e4`.
3. **m1, stale replay cache after a move.** Key `CachedReplayStroke` on geometry as well (point count, first and
   last point, bounds), or drop entries for ids the page reports as changed. Test: a lasso move of a recorded stroke
   while the player is open moves its replay path and bounds.
4. **m2, the second segment on iPad Safari.** A blocked `play()` must never fail silently. On rejection, set
   `playing = false`, keep the playhead at the segment boundary, and announce politely that playback paused; Play
   continues from there. Also lower the risk: either reuse one element and swap `src`, or unlock the standby
   element inside the user's Play gesture (play, then pause, as howler.js does). Record the choice in the note.
   Test: a stub whose second `play()` rejects. A real-iPad check of the handoff goes to `KNOWN_ISSUES.md`.
5. **m3, boot recovery loads the runtime chunk every time.** Check for leftover `recChunks` rows with the store API
   B8 already uses (a count or a keys-only read) and import `serviceRuntime` only when there are some. If that needs
   a `src/storage` change, leave the code as it is and say so in the note (it goes to `KNOWN_ISSUES.md`).
6. **m4, Stop with no stored chunk.** When a stop seals nothing and the recording has no segments, trash the row with
   `AUDIO_ORIGIN` and say that nothing was recorded instead of "saved". When writes failed (M1), the M1 error wins.
   Test: start then stop before the first chunk.
7. **m5, Record in notebook B while A records.** No change: one recording at a time, and Stop works from every
   editor, as the RecordingPill does (B8.md:18 and §6). The note records the decision.
8. **Nits.** n1: the model's rename fallback takes the caller's `t('audio.defaultTitle')`; no English literal in
   `src/model`. n2: a distinct "resumed" announcement string. n3: correct the note about `recoverNow`. n4: a
   recovered partial segment uses the real elapsed time (store it with each chunk row) instead of
   `max(1000 * (idx + 1), elapsed)`, if that stays inside `recorder.ts` and `chunks.ts`; otherwise it goes to
   `KNOWN_ISSUES.md`.

## Coordinator decisions

- Finger-tap seek does not fire with `oneFingerMode === 'draw'` or with the text tool; the scrubber and Lasso cover
  it. It goes to `KNOWN_ISSUES.md` at the merge, with the review's unverified items (real-iPad `MediaRecorder`,
  WebM and MP4 playback, interruptions, wake lock, the m2 handoff, WebKit E2E, replay p95).
- `requestBlob` stays unwired until the sync train (B8.md:308-310).
- Bundle: the library entry may grow at most 1.0 KB gz over the base (`_feature-common.md:44-47`). Until the named
  merge the base is `23b8907`; after it, the named commit (`node scripts/bundle-report.ts --base <named>`).

## Done means

- Every ruling met with its test; the M1 and M2 tests shown failing on `0d2e0e4` (quote the failing assertion).
- Every shell starts with `. scripts/env.sh`. While building, use
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`.
- Green before worker_done, on the final head: `npm run typecheck`; `npm run lint`; Vitest at `--maxWorkers=2` on
  `src/features/audio`, `src/app/audio`, `src/app/services/device`, `src/ui/strings` (with `strings.test.ts`) and
  `scripts/catalogue-guards.test.ts`; `npm run build`, `check:bundle` and `check:dist` with the bundle delta; then
  `npm run build:e2e` and `E2E_PORT=5890 E2E_WORKERS=2 npx playwright test e2e/b8-audio.spec.ts
  --project=chromium-landscape`, then the same with `--project=webkit-landscape` under `nice -n 10`.
- Screenshots in `.shots/B8f/` (`SHOTS=1 NEN_TASK=B8f`), light and dark at 1180 × 820 and 320 pt: the not-saving
  warning on the pill and its toast, the nothing-recorded message, the paused-at-boundary player. Inspect them, list
  them in the note, do not commit them.
- A "Fix round (2026-12-08)" section in `docs/notes/B8.md`: each ruling with its commit, the commands with results,
  the failure proofs, the bundle numbers and the merge. Commit with clear messages on `Kav-1n/b8-audio`
  (`fix(audio): …`, `docs(notes): B8 fix round`), do not push, then send worker_done with the head.
