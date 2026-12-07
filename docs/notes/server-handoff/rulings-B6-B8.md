Task: apply the coordinator's rulings to your two drafts. You share the coordinator's worktree (chinook): never
commit, stash, reset or switch branches. Work only on `docs/task-specs/B6.md`, `docs/task-specs/B8.md` and the four
files under "Also write". **Do B6 first** (spec, review file, note), then B8.

# B6 and B8 coordinator rulings (2026-12-07)

Both drafts are thorough: the D5 ordering, the non-destructive crop and the crash-safe chunk pipeline are right. Apply
every ruling below. Then add a "Coordinator rulings (2026-12-07)" section at the end of each spec (one short numbered
line per ruling, as in `B12.md`), remove every "(coordinator: confirm)", "(proposal)", "proposed" and "(unverified)"
mark that a ruling settles, and turn every proposal into a decision. The coordinator amends B1b, B2, B3s, B12, U1,
ADR-0006, ARCH §6.8, the PRD and KNOWN_ISSUES afterwards in one pass, so write against them ("B1b as amended
2026-12-07"), not as open seams. Do not edit those files.

## Shared seams (both specs)

S1. **`EngineExtensionContext.selection: SelectionApi`** (B1b as amended): the installed selection, else B1b's stub.
    Extensions select, read and listen through it.

S2. **`SelectionApi` gains two members** (B1b declares them and stubs them as no-ops, B3s implements them):
    - `registerPasteSource({ id, accepts(types), paste(files, target) }): Unsubscribe`, with
      `target = { pageId, at (page pt), besideItemId: string | null }`. B3s asks sources in registration order and
      uses the first whose `accepts` matches.
    - `registerTapHandler((tap: { pageId, at, pointerType, itemId, strokeId }) => boolean): Unsubscribe`, called
      newest first after B3s's hit test and before `onTap?` and selecting; returning `true` consumes the tap.

S3. **Clipboard** (B3s and B12 as amended). B3s owns every clipboard path: the native `copy`/`cut`/`paste` events
    while an editor is mounted (B12 keeps ⌘C/⌘X/⌘V in the keymap for help and `aria-keyshortcuts` but no longer calls
    preventDefault on them, so the native events fire), the bar and context-menu Paste (`navigator.clipboard.read()`
    unless a fresh internal copy exists), the internal clipboard, and a clipboard marker that tells our own copies from
    foreign content. For image files B3s calls the paste source; on a focused B5 box it passes `besideItemId` and
    leaves the text to ProseMirror. `edit.paste` is enabled when the internal clipboard holds something, or when a
    paste source exists and `navigator.clipboard.read` is available.

S4. **Banners.** U1 gains a generic SafetyBanner `notice` variant (tone info, warning or danger; icon; title; optional
    body; up to two actions; `status` or `alert` role; the D2.4 anatomy) in a follow-up merged before wave 3b. B8's
    resume banner uses it, and so do B11w's quarantine banners.

S5. **Owner blocks.** Before wave 3b I commit empty marked B6 and B8 blocks in `src/app/compose.ts`,
    `src/app/editor/installs.ts`, `src/app/editor/toolbarItems.ts` and `src/ui/strings/en.ts`, and I add `crop`
    (Lucide `Crop`) and `square` (Lucide `Square`) to U1's `ICON_MAP` (lucide-react 1.88.0, ISC). Each task fills only
    its own blocks. Drop every "if not already wired" hedge.

## B6

I1. **Depends on** every wave 3a task merged (B3, B3s, B12, B11w, B4, B5), on top of B1a, B2, U1, B2w and B1b.
    `requestBlob` is `createLateRequestBlob(() => services.sync)` from B11w, wired in B6's compose block. It stays
    optional in `ImagesDeps` so unit tests run without it.

I2. **Owner blocks (D1): confirmed** per S5. The installs.ts B6 block registers the `editor.overlay` fill
    `b6.imagesOverlay`. The toolbarItems.ts B6 block maps row `image` to `image.insert`. Compose step 4 calls
    `installImages`.

I3. **Encode (D2).**
    - Keep the original bytes when the long edge is at most 4096 px and the type is PNG, JPEG or WebP, except a JPEG
      whose EXIF orientation is not 1. Transcode that one upright, so tiles, thumbnails and B7's PDF export never
      need EXIF. `px` is always the upright size.
    - One bounded header reader, with no dependency, reads the orientation and the PNG, JPEG or WebP pixel size. It
      skips segment bodies and reads at most 1 MB; if it finds no size, decode in full.
    - When the long edge exceeds 4096 px, decode straight to the target size with `createImageBitmap(file,
      { resizeWidth, resizeHeight, resizeQuality: 'high' })`. Where those options are unsupported, fall back to a full
      decode. This keeps a 48 MP photo from decoding at full size on an iPad.
    - Pass `imageOrientation: 'from-image'`, and retry without options on a TypeError. Prove the order of orientation
      and resize with an orientation-6 fixture above 4096 px.
    - Above 4096 px, and for HEIC or HEIF always, encode WebP at 0.88. Keep it only if the returned `blob.type` is
      `'image/webp'`, because browsers silently fall back to PNG. Otherwise PNG and WebP sources become PNG, and JPEG,
      HEIC and HEIF sources become JPEG at 0.88.
    - If `createImageBitmap` cannot decode a file, retry once through an `HTMLImageElement` (`decode()`, drawn to a
      canvas) before showing the `state.importError` toast.
    - HEIC stays in `accept`. H1 checks two things on the iPad: whether iPadOS hands over HEIC or a converted JPEG, and
      whether WebKit decodes it. If WebKit cannot, a follow-up drops HEIC from `accept` so iPadOS converts on pick
      (KNOWN_ISSUES).
    - In the note, record the WinCairo and Chromium result for every row of this ruling, plus peak memory and time for
      an 8000 × 6000 JPEG.

I4. **Paste (D3): per S3.**
    - B6 neither wraps `edit.paste` nor listens for `paste`.
    - Its extension registers a paste source through `ctx.selection` that accepts PNG, JPEG, WebP, HEIC and HEIF and
      inserts with B6's placement rules. With `besideItemId`, B6 places the image beside that box (the drafted rule).
    - Drag-and-drop stays B6's: `dragover` and `drop` on `.viewport`. B6 handles a drop in the capture phase when it
      carries an accepted image file: it calls preventDefault and stopPropagation, so neither ProseMirror nor WebKit
      inserts an inline image, on a B5 box as well.
    - Other drops pass through untouched (B7 may take PDFs).

I5. **Z-order (D4): no floating pill.**
    - B3s's bar More menu (as amended) shows "Bring forward" and "Send backward" rows when the selection holds only
      images. They are bound to `image.bringForward` and `image.sendBackward`.
    - No default shortcut: `[` and `]` are B3's width keys (`B3.md`, actions table).
    - The titles stay in B6's string block. Both rows use icon `layers`.

I6. **Selection:** inserted images are selected through `ctx.selection` (S1).

I7. **Minimum size.**
    - When `m` scales both axes equally (a proportional corner drag), `transform` clamps the scale rather than each
      side, so the frame never distorts. A free edge resize clamps its own side.
    - Initial placement always keeps the aspect. An image too thin for a 24 pt short side keeps the thinner side, and
      its hit test inflates to `MIN_IMAGE_PT`.

I8. **B7 seam:** B6 stores PNG, JPEG or WebP. PDF cannot embed WebP, so B7 must transcode WebP (and decode PNG). Say
    so in the B7 seam line and in the hand-off.

I9. **Confirmed as drafted:**
    - the `ItemKind` contract (item 4), with I7 applied;
    - the 48 MB bitmap cache and the missing-blob states (item 5);
    - crop mode and its 2.5.7 parity (item 6);
    - the strings (item 7), minus the keys I5 removes.
    The crop action's icon is `crop`, not `scissors`: `scissors` is Cut's icon in the same bar.

I10. **Logistics:** builder `claude-sonnet-5-5` (high), reviewer `gemini-4-carbon` (high); worktree `..\b6-images`,
     branch `Kav1n/b6-images`; port 5888.

## B8

A1. **Scope (D1):** `AUD-3` is P2 backlog; B8 neither blocks nor waits on B10. **Depends on** every wave 3a task merged
    plus B14, on top of B1a, B2, U1, B2w and B1b.

A2. **ADR-0005 §8 and ARCH §7.10 win** wherever the draft differs:
    - Formats, first supported wins: `audio/webm;codecs=opus` at 48 kbps mono, then `audio/mp4;codecs=mp4a.40.2` at
      64 kbps, then `audio/mp4`.
    - `MediaRecorder.start(1000)`: 1 s chunks go straight to `recChunks`, so a hard kill loses about 1 s. Replace
      "5 s" everywhere in the spec.
    - Pause and Resume stay inside the segment (`MediaRecorder.pause()` and `resume()`). A segment is sealed only on
      Stop, `hidden`, an ended track, or recovery.
    - Peaks: one byte per 100 ms.
    - One `<audio>` element per segment, created when needed. Keep only the current and the next alive, and revoke an
      element's object URL when it is dropped.
    - Verify duration and seeking for WebM and MP4 segments; patch WebM in-house only if needed (no package). The
      player uses each segment's stored `durationMs`, never `audio.duration`.
    - Hashing is whatever `BlobStore.put` ships. Report if a long segment hashes slowly; add no package.
    - H1 checks cross-device playback: WebM recorded on Chromium played on iPadOS, and MP4 played on Chromium. Record
      the WinCairo result.

A3. **Interface.**
    - Use B1b's `RecordingClock { current(): { recordingId, offsetMs } | null; subscribe(cb) }`
      (`src/engine/types.ts`), not `active()`.
    - `AudioService` uses the ARCH §6.8 names: `clock`, `state()`, `subscribe`, `record`, `pause`, `resume`, `stop`,
      `play`, `seek`, `setRate`. Members that need a notebook take `notebookId` first. The draft's extras may stay.
    - `offsetMs` counts from the recorder's `start` event and excludes paused time.
    - The note lists the shipped interface, for the ARCH update.

A4. **Notebooks.**
    - `services.audio.clockFor(notebookId)` returns a clock whose `current()` is `null` unless the running recording
      belongs to that notebook, so only that notebook's strokes are stamped.
    - A recording keeps running across notebooks (ADR). The editor RecordingPill shows in every editor.
    - When no editor is mounted (Library, Settings), an `app.overlay` fill `b8.recordingPillGlobal` shows the compact
      pill: timer, Pause/Resume and Stop. `app.overlay` is U1's slot and renders on every route.
    - The global pill lazy-loads the audio UI only while a recording runs. Its thin wrapper lives in `src/app/audio/**`
      and is registered from B8's compose block.

A5. **Engine seams** (B1b as amended):
    - B8 replaces only the marked `// B8` line in `EditorScreen.tsx` EngineDeps, with
      `recordingClock: services.audio.clockFor(notebookId)`.
    - It fills `editor.puckAccessory` with `b8.puckBadge` (FocusRecordingBadge). There is no overlay fallback.
    - It uses `PagesApi.excludeFromTiles(pageId, ids)`, which is ref-counted. Drop the `src/engine` exception.
    - If merged B1b lacks any of the three, stop and report. Never edit B1b.

A6. **Tap seek.**
    - While the player is open, B8 registers `ctx.selection.registerTapHandler` (S2).
    - A tap on a stroke that has `audio` seeks to `max(0, offsetMs − 2000)` (the ADR's lead-in) in that stroke's
      recording, switching recordings if needed. It flashes the stroke and returns `true`.
    - Any other tap returns `false` and selects normally.
    - Remove "wraps selectAt" and the viewport tap listener.
    - In finger Draw mode a finger tap draws, so seeking there uses the scrubber. Note it (KNOWN_ISSUES).

A7. **Replay.**
    - Future strokes at 0.25 (ADR; V1 aligns 06's 0.28). The active stroke at full opacity over a calm
      `--accent-wash` under-halo (06). Completed strokes at 1.0.
    - Drop the per-frame `sliceStroke` prefix and the leading dot.
    - Redraw the overlay only on a seek or when a stroke changes state, never per frame.
    - Measure frame time. If p95 is over 8 ms with 1,000 recorded strokes on a page, record it in the note with a
      KNOWN_ISSUES proposal.

A8. **Player and pill** (06-audio wins on sizes):
    - RecordingPill 52 pt high (48 compact).
    - Focus Mode badge 44 pt high; tapping it expands Pause and Stop.
    - Stop uses icon `square`.
    - Playback bar: min-height 56, width `min(620px, 100vw − 40px)`, wrapping to two rows at compact.
    - Speeds cycle 0.5×, 0.75×, 1×, 1.25×, 1.5×, 2×. Skips are 15 s.

A9. **Stop and the player's entry points.**
    - Stop shows `audio.savedToast` with a one-tap Play action (R11, at least 8 s). It does not open the player.
    - The player opens from that toast and from a new More row "Recordings": action `audio.openPlayer` in B8's
      toolbarItems block, enabled when the notebook has a live recording.
    - 06's Recordings pill goes to V1 (toolbar-rows.json lacks it).

A10. **Recording selector:** Rename and Delete (06).
     - B2 has no rename, so B8 gets one exception: `rename(recordingId, title, origin)` on B2's
       `NotebookRecordingsApi`, in a marked `// B8` block of `src/model/notebook.ts`. It follows B2's title rules and
       is tested beside B2's tests.
     - Delete asks through U1's Dialog (danger), then trashes with `AUDIO_ORIGIN`, so canvas Undo never touches
       recordings (D6). Rename uses `AUDIO_ORIGIN` too.

A11. **S13.**
     - The resume banner is an `editor.banner` fill `b8.resumeBanner`, not an `editor.overlay` component.
     - It renders U1's SafetyBanner `notice` variant (S4) with the ia.md keys verbatim: `audio.resumeBannerTitle`,
       `audio.resumeBannerBody`, `audio.resumeBannerCta` and `common.dismiss`.
     - Resume continues the same recording with the next segment.
     - The S13 copy drift goes to V1; ia.md wins.

A12. **S14 recovery** runs once per boot in the AudioService (ARCH §7.10), not on editor mount. Schedule it as drafted:
     on the `compaction` lane after `scheduler.quiet()`.
     - The recording tab holds Web Lock `nen-audio-rec:<recordingId>` while it records. Recovery skips any recording
       whose lock is held (`ifAvailable: true`), so a second tab never seals another tab's live chunks.
     - If the owning notebook is present (a trashed one counts), append the recovered segment. If the recording's
       `nb:` write never landed, first create its entry titled `library.recoveredRecordingTitle`.
     - If the owning notebook is gone, create a notebook with that title through B2's library API, with
       `recoveredFrom` set to the old id, holding the recording. B9's Recovered badge, banner and Keep then apply
       (A4x).
     - Rows are deleted only after `docStore.flush()`. A failed seal (for example, storage full) keeps them for the
       next boot.
     - No S13 banner after recovery.

A13. **Owner blocks**, per S5:
     - installs.ts B8 block: `b8.audioOverlay`, `b8.resumeBanner`, `b8.puckBadge`.
     - toolbarItems.ts B8 block: row `record` to `audio.recordToggle`, plus A9's More row.
     - compose.ts: step 4 `installAudio` and the `app.overlay` fill; step 6 `services.audio = createAudioService(…)`.
     - en.ts B8 block: `audio.recordings` plus the draft's keys.
     - The `AppServices`, `TestServices` and keys.ts B8 blocks come from B2w.
     `createAudioService` stays light at boot: the recorder, the player and the UI load on first use. Report the
     initial-bundle delta.

A14. **Confirmed as drafted:** the `services.idle` blocker, the wake lock, `runInBackground` on hidden, D5 and D6, mic
     denial as a toast with zero writes, the silent VoiceOver timer, reduced motion, and no "sync" wording.

A15. **Logistics:** builder `gemini-4-carbon` (high), reviewer `claude-sonnet-5-5` (high); worktree `..\b8-audio`,
     branch `Kav1n/b8-audio`; port 5890.

**Formatting (both specs):**
- a blank line before every heading;
- every line 120 characters or fewer;
- cite sections, never line numbers;
- the rulings section present and no confirm mark left;
- each spec 320 lines or fewer (trim restated ADR text and repeated citations to make room).

## Also write

1. **`docs/task-specs/reviews/B6-review.md`**, in the format of `reviews/B14-review.md`. Probes:
   - **Picker:** multi-file cascade; Cancel is a no-op; context-menu Insert Image lands at the point; read-only blocks
     every write.
   - **Paste (S3):**
     - ⌘V on the canvas with an image, through the native event, in both orders of the keyboard dedupe;
     - ⌘V on a focused B5 box: the image lands beside the box, ProseMirror pastes the text, and no inline image
       appears;
     - menu Paste with a fresh internal copy makes no `clipboard.read`;
     - menu Paste with a system image works in Chromium with clipboard permission;
     - a stale internal copy loses to a newer external image;
     - nothing to paste gives a polite announcement.
   - **Drop:** an image lands at the drop point; on a B5 box (capture phase) no inline image appears; a PDF or text
     drop passes through.
   - **Encode (I3):**
     - originals at most 4096 px are byte-identical;
     - an orientation-6 JPEG is stored upright with `px` swapped;
     - an orientation-6 photo above 4096 px (orientation and resize order);
     - 6000 × 4000 becomes 4096 × 2731;
     - WebP is kept only when `blob.type` matches (stub `convertToBlob` returning PNG);
     - the HEIC result is recorded;
     - the `HTMLImageElement` retry;
     - a corrupt file shows the toast and writes nothing;
     - peak memory for 8000 × 6000.
   - **D5:** identical bytes give one hash; the asset is registered before the item inside one `history.run`; Undo
     removes only the item.
   - **`ItemKind`:**
     - `bounds` and `hitTest` under rotation;
     - `transform` clamps the scale on proportional drags (I7) and normalises `rot`;
     - `prepareClone` registers the asset on the target notebook first;
     - the `exportPart` shape.
   - **Render and cache:**
     - ink and highlighter draw above images, and dark paper never inverts them;
     - thumbnails show images;
     - the crop preview matches the committed render;
     - no decode during contact (E4);
     - the 48 MB cap, with `close()` on eviction and on destroy.
   - **Missing blob:** `requestBlob` once per hash and again on reconnect; the three states; no placeholder flash for a
     local hit under 250 ms.
   - **Crop:**
     - 8 handles with 44 pt targets;
     - Arrow moves 1 %, Shift+Arrow 5 %; the steppers;
     - Reset;
     - Cancel or Escape writes nothing; Done is one history step and leaves the blob untouched;
     - pointercancel or a palm restores the draft;
     - read-only exits crop mode;
     - the icon is `crop`.
   - **Z-order:** the rows appear only for image-only selections; each is one history step; no `[` or `]` binding.
   - **Accessibility and scope:**
     - axe light and dark at 320, 507, 1024 and 1366 pt;
     - VoiceOver names;
     - 44 pt targets;
     - nothing edited outside the allowed paths and marked blocks;
     - no package added.
2. **`docs/task-specs/reviews/B8-review.md`**, same format. Probes:
   - **Recorder:**
     - formats in ADR order with their bitrates (stub `isTypeSupported`);
     - 1 s chunks; a hard kill mid-recording loses at most about 1 s (measured);
     - Pause and Resume inside one segment;
     - seals only on Stop, hidden, an ended track or recovery;
     - strokes drawn while paused are unstamped;
     - `offsetMs` starts at the `start` event, is monotonic and excludes pauses.
   - **Notebooks:**
     - `clockFor` stamps strokes only in the owning notebook;
     - recording continues across notebooks, with the pill in every editor;
     - the global pill shows in the Library and Settings and is gone inside an editor;
     - its UI chunk loads only while recording.
   - **D5 and D6:** the asset is registered before the segment; canvas Undo never touches recordings, assets, Delete
     or rename.
   - **Recovery:**
     - a second tab's boot recovery never seals live chunks (Web Lock);
     - recovery into an existing notebook;
     - recovery when the entry is missing (titled entry);
     - recovery when the notebook is gone (new notebook with `recoveredFrom`, shown with B9's badge);
     - rows are kept when the seal fails;
     - no S13 banner after recovery.
   - **Background:**
     - the wake lock is held, then released;
     - `services.idle` is busy while recording or playing;
     - hidden seals the segment through `runInBackground` and shows the background-saved toast;
     - the S13 banner is the SafetyBanner `notice` in `editor.banner`, with ia.md copy;
     - Resume continues the same recording.
   - **Player:**
     - seamless multi-segment playback (measure the gap);
     - one `<audio>` per segment, at most two alive;
     - six speeds with `preservesPitch`; ±15 s;
     - the scrubber's keyboard and single-tap seek (2.5.7);
     - WebM and MP4 duration and seeking, using the stored `durationMs`.
   - **Replay:**
     - 0.25 future, halo on the active stroke, 1.0 completed;
     - tiles restore when the player closes (the ref-count is shared with selection);
     - no per-frame redraw;
     - frame time p95 with 1,000 strokes.
   - **Tap seek:** a finger tap on a recorded stroke goes to `max(0, t − 2000)`, switching recordings; an unrecorded
     stroke selects normally; with the player closed, selection is normal.
   - **Stop and the selector:**
     - Stop shows the toast with Play (at least 8 s) and does not auto-open the player;
     - the Recordings More row is enabled only with a live recording;
     - rename works; Delete asks for a danger confirm.
   - **Accessibility and scope:**
     - mic denied gives a toast and writes nothing;
     - A8's sizes; the `square` Stop icon;
     - reduced motion;
     - no "sync" wording;
     - axe light and dark at 320, 507, 1024 and 1366 pt;
     - the VoiceOver timer stays silent, with polite announcements;
     - nothing edited outside the allowed paths, the marked blocks, the `// B8` EditorScreen line and the rename
       exception.
3. **`docs/notes/rulings-B6.md`** and **`docs/notes/rulings-B8.md`**, short, like `docs/notes/rulings-B12.md`: what
   changed per ruling, and anything you could not resolve.

Do not commit. When done, report with worker_done:
- each file's path and line count;
- any ruling you could not apply as written, and why;
- any conflict between these rulings and other docs.
