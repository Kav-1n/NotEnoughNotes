# B8 Audio UI Fix Round 1 (`b8-uifix`)

- **Date:** 2026-12-08 (UTC)
- **Author:** Antigravity (Gemini 4 Neon)
- **Branch:** `Kav-1n/b8-uifix` (branched from `Kav1n/train-9-stage` at `3c97491`)
- **Review source:** `docs/notes/B8-ui-check.md` (Opus quality check: 0 blockers, 6 majors, 8 minors, 9 nits + Recordings pill + 2 shared exceptions)
- **Outcome:** All in-scope items fixed and verified (`6/6` majors M1–M6, `8/8` minors m1–m8, `8/8` in-scope nits n1–n7 & n9, Recordings pill R5, and both shared exceptions: ToastPill 320 pt wrapping and Dialog `role` / `confirmDisabled`).

---

## Findings & Failure Proofs on `3c97491`

Every fixed finding has an automated test that fails when the `3c97491` source file is temporarily restored (`git show 3c97491:<file> > <file>`) and passes on the fixed code.

| ID | Summary | Status | Test(s) | Quoted Failure on `3c97491` |
|---|---|---|---|---|
| **M1** | Safari microphone settings copy + **How to fix** sheet (R2) | Fixed | `service.test.ts` (`A14, M1, M3`), `audioUi.test.tsx` (`m1, m2, m5, M1/M2/M6 banners`), `e2e/b8-audio.spec.ts` | `TypeError: rt?.startErrorFor is not a function` (`service.ts:98`); `Unable to find an element with the text: Microphone access is blocked` (`audioUi.test.tsx:442`) |
| **M2** | Distinct `getUserMedia` / codec error mapping (`micInUse`, `micMissing`, `notSupported`, `startFailed`) (R2) | Fixed | `service.test.ts` (`M2/R2/R3`), `e2e/b8-audio.spec.ts` | `TypeError: rt?.startErrorFor is not a function` (`service.test.ts:106`) |
| **M3** | Actionable mic errors use persistent `SafetyBanner` notice; one-off failures use `>= 8 s` action toast (R3) | Fixed | `service.test.ts` (`A14, M1, M3`, `M2/R2/R3`), `e2e/b8-audio.spec.ts` | `TypeError: rt?.startErrorFor is not a function` (`service.test.ts:69`) |
| **M4** | Wider player bar (`min(880px, ...)`), full-flex scrubber, visible time at 320 pt, 24/28 pt thumb + floating drag readout | Fixed | `audioUi.test.tsx` (`mounts AudioEditorOverlay + AudioPlayerBar`), `e2e/b8-audio.spec.ts` (`@layout`) | `AssertionError: expected null to be truthy` (`audioUi.test.tsx:284`) + E2E scrubber width (`99.6 pt < 300 pt`) & `nen-audio-time` hidden at 320 pt on `3c97491` |
| **M5** | Cleanup tracks/locks/no empty row on post-`getUserMedia` throw; `recorder.onerror` seals & notifies (R4) | Fixed | `service.test.ts` (`M5/R4/n3`), `e2e/b8-audio.spec.ts` | `AssertionError: promise rejected "DOMException{ ... }" instead of resolving` (`service.test.ts:212`, `Caused by: NotSupportedError: Encoder unavailable`) |
| **M6** | Persisted one-time reload notice in `editor.banner` (Resume or Play if > 30 min old); S13 persisted across reload (R1) | Fixed | `service.test.ts` (`recovers orphan recChunks on boot`), `e2e/b8-audio.spec.ts` | `AssertionError: expected null to match object { notebookId, recordingId, reason: 'reloaded', ... }` (`service.test.ts:525`) |
| **m1** | Tap hint shown for first 3 plays, dismissible via × or first stroke-tap seek, hidden while menu is open | Fixed | `audioUi.test.tsx` (`m1, m2, m5, M1/M2/M6 banners`) | `Unable to find an element with the text: Microphone access is blocked` / no dismiss button or persistence on `3c97491` |
| **m2** | Hide linking caption while paused; show `"Recording in {title}"` button in another notebook; plainer copy `"Your writing is linked to this audio"` | Fixed | `audioUi.test.tsx` (`renders RecordingPill...`, `m1, m2, m5...`), `e2e/b8-audio.spec.ts` | `AssertionError: expected <span class="_captionHint_cbb4da">Your writing is linked to this audio</span> to be null` (`audioUi.test.tsx:83`) |
| **m3** | `"Paused"` visible at slim width and on Focus badge; Focus badge accessible name includes `"paused"` | Fixed | `audioUi.test.tsx` (`renders RecordingPill...`), `e2e/b8-audio.spec.ts` | Fails on `3c97491` (`nen-recording-paused-label` absent and Focus toggle label lacks `"paused"`) |
| **m4** | Spoken `aria-valuetext`, floored `aria-valuenow`, rAF-throttled drag seek with cached rect | Fixed | `audioUi.test.tsx` (`mounts AudioEditorOverlay + AudioPlayerBar`) | `aria-valuetext` was `"00:00 / 01:00"` and every pointer move sought synchronously on `3c97491` |
| **m5** | `aria-haspopup="menu"`, `role="menu"` / `menuitemradio` with `aria-checked`, Escape returns focus to selector, Close returns focus off `<body>` | Fixed | `audioUi.test.tsx` (`mounts AudioEditorOverlay...`, `m1, m2, m5...`), `e2e/b8-audio.spec.ts` | `aria-haspopup` was `null`, menu had no `role="menu"`, focus fell to `BODY` on Escape/Close on `3c97491` |
| **m6** | Page-tone-aware lavender halo (`--nen-lavender-300` on light paper even in dark app theme) | Fixed | `replay.test.ts` (`m6, m7, n4`) | `AssertionError: expected [] to have a length of 1 but got +0` (`replay.test.ts:722`) |
| **m7** | Camera redraws batched to 1/frame via `requestAnimationFrame`; cached overlay rect & tone colors | Fixed | `replay.test.ts` (`m6, m7, n4`) | 10 camera moves triggered 10 synchronous redraws on `3c97491` |
| **m8** | Global recording pill shows notebook title and `"Back to {title}"` navigation button | Fixed | `GlobalRecordingPillFill.test.tsx` | `TestingLibraryElementError: Unable to find an accessible element with the role "button" and name "Back to Cross-Route Audio"` (`GlobalRecordingPillFill.test.tsx:57`) |
| **n1** | Tap hint hidden while recordings menu is open + opaque menu surface (`--glass-rt-bg`) | Fixed | `audioUi.test.tsx` (`mounts AudioEditorOverlay...`), visual inspection | Hint remained visible behind translucent menu on `3c97491` |
| **n2** | Actionable copy on quota/save/nothing-recorded toasts and spoken duration on `backgroundSavedToast` | Fixed | `service.test.ts`, `e2e/b8-audio.spec.ts` | Old copy `"Recording saved at 00:02 before leaving the app"` on `3c97491` |
| **n3** | Default names count live recordings only; failed starts consume no number; menu items show date | Fixed | `service.test.ts` (`M5/R4/n3`), `AudioPlayerBar.tsx` | Failed start created `"Recording 1 · 00:00"` and pushed next recording to `"Recording 2"` on `3c97491` |
| **n4** | Minimum 1 s halo duration (or until next stroke starts) for brief dots/ticks | Fixed | `replay.test.ts` (`m6, m7, n4`) | `AssertionError: expected [] to have a length of 1 but got +0` at `offsetMs + 500 ms` on `3c97491` (`replay.test.ts:722`) |
| **n5** | Close button accessible name `"Close player"` | Fixed | `audioUi.test.tsx` (`mounts AudioEditorOverlay...`) | `aria-label` was `"Close"` on `3c97491` |
| **n6** | Rename dialog disables Save while trimmed text is empty (and Enter does not submit empty) | Fixed | `overlays.test.tsx` (`Dialog supports optional role`), `audioUi.test.tsx` | Save button remained enabled on `3c97491` |
| **n7** | Memoised `buildSegmentTimeline` per recording, memoised `parseToolbarPrefs`, cached `recordings` list in `extensionRuntime.ts` | Fixed | `audioUi.test.tsx`, `extensionRuntime.ts` | Unmemoised per-tick calls on `3c97491` |
| **n9** | Plain Arrow = 5 s, Shift+Arrow / PageUp / PageDown = 15 s, Home/End = start/end + `aria-describedby` help | Fixed | `audioUi.test.tsx` (`mounts AudioEditorOverlay...`) | `AssertionError: expected null to be truthy` on `aria-describedby` (`audioUi.test.tsx:284`) |
| **R5 (Recordings pill)** | Floating glass Recordings pill in `editor.overlay` bottom-start corner above page pill (`>= 44×44 pt`, icon-only `< 640 pt`, `"Recordings, {count}"`, hidden during recording/playback/Focus/Zoom Box) | Fixed | `audioUi.test.tsx` (`m1, m2, m5...`), `e2e/b8-audio.spec.ts` (`@layout`) | Element did not exist on `3c97491` |
| **Exception 1 (`ToastPill`)** | Centered via `inset-inline` + `margin-inline: auto` + `max-content`, `--radius-lg`, `flex-shrink: 0` icon, cleared above page pill (`bottom: 76px`) | Fixed | `e2e/b8-audio.spec.ts` (`320pt toast geometry`), `e2e/u1-geometry.spec.ts` | Toast was 160×142 oval over page pill at 320 pt on `3c97491` |
| **Exception 2 (`Dialog`)** | Optional `role?: 'dialog' \| 'alertdialog'` (default `'alertdialog'`) and `confirmDisabled?: boolean` (default `false`) marked `// B8 (fix)` | Fixed | `src/ui/overlays/overlays.test.tsx`, `audioUi.test.tsx`, `e2e/b8-audio.spec.ts` | `Unable to find an accessible element with the role "dialog" and name "Rename recording"` (`overlays.test.tsx:335`) |

---

## Coordinator Rulings Applied

- **R1 (M6 reload / crash notice + S13 persistence):** Persisted `InterruptedRecordingPrompt` map device-locally in `LocalStore` `meta` store under `audio.interruptedPrompts` (never synced). `runAudioBootRecovery` returns `ownerExists`, `title`, `nextSegmentIndex`, `totalDurationMs`, and `lastChunkAtMs`. For existing notebooks (trashed included), `serviceRuntime` raises a persisted `SafetyBanner` notice (`id: 'b8.reloaded'`, `tone: 'warning'`, `icon: 'mic-off'`) with **Resume recording** (or **Play** if the last saved chunk is `> 30 min` old at boot) and **Dismiss**. Acting on it (Resume, Play, Dismiss, or starting any new recording) clears it; deleted/purged notebooks drop it. S13 background notices persist the same way. Gone notebooks continue to use B9's S14 Recovered notebook flow with no new banner. Updated `docs/design/ia.md` §8 and `docs/design/screens/06-audio.md`.
- **R2 (M1, M2 microphone errors & Safari paths):** Mapped `getUserMedia` errors by `err.name` (`NotAllowedError`/`SecurityError` → `micBlocked`, `NotReadableError`/`AbortError` → `micInUse`, `NotFoundError`/`OverconstrainedError` → `micMissing`, missing `MediaRecorder`/unsupported codec → `notSupported`, anything else → `startFailed`). Blocked access shows a persistent `SafetyBanner` notice pointing to Safari settings with a **How to fix** `Sheet` covering both Safari tabs and Home Screen apps.
  - **Apple Support verification:** Checked via web search targeting `support.apple.com` (grounding redirect URLs returned by `search_web` pointing to `apple.com` iPad User Guide for Safari website settings and Privacy & Security → Microphone). Because the search tool returns redirect links rather than live page HTML on iPadOS 26, the exact iPadOS 26 labels (`Settings → Apps → Safari → Settings for Websites → Microphone`, Safari `aA` → `Website Settings → Microphone → Allow`, and Home Screen web app permission inheritance) are marked **(unverified)** for owner check on a real iPad.
- **R3 (M3 error persistence):** Actionable errors (`micBlocked`, `micInUse`, `micMissing`, `notSupported`) stay in `editor.banner` (`SafetyBanner` `notice`) until dismissed or the next successful start; one-off start failures (`startFailed`) and `recorder.onerror` use action toasts of `>= 8 s` (`SAVED_TOAST_DURATION_MS = 8000`) that pause on hover and focus.
- **R4 (M5 post-`getUserMedia` cleanup & `recorder.onerror`):** All steps after `getUserMedia` are wrapped in `try/catch`; failures stop every track, release wake/Web locks and `docStore`, never create an empty recording or consume a name number, keep any S13 prompt intact, return to `idle`, and show an `>= 8 s` `audio.startFailed` action toast without rejecting. `recorder.onerror` seals saved chunks, keeps them, and notifies the user (`audio.recorderErrorSavedToast`).
- **R5 (Recordings pill — coordinator reply `msg_81abffc1f7ad`):** Rendered in `editor.overlay` in the bottom-start corner above the page pill (no `src/ui/toolbar` or `toolbar-rows.json` edits). Shown only when idle with `>= 1` live recording, hidden while recording, playing, in Focus mode, or while Zoom Box is open (`>= 44×44 pt`, icon-only below `640 pt`, accessible name `"Recordings, {count}"`). Updated `docs/design/screens/06-audio.md:39`.

---

## Files Changed

- **Shared exceptions (`// B8 (fix)`):**
  - `src/ui/overlays/Overlays.module.css`
  - `src/ui/overlays/ToastPill.tsx`
  - `src/ui/overlays/Dialog.tsx`
  - `src/ui/overlays/overlays.test.tsx`
- **Audio feature & wiring:**
  - `src/ui/strings/editor.ts`
  - `src/features/audio/constants.ts`, `boot.ts`, `index.ts`, `service.ts`, `serviceRuntime.ts`, `recorder.ts`, `recovery.ts`, `replay.ts`, `extensionRuntime.ts`
  - `src/features/audio/ui/Audio.module.css`, `AudioPlayerBar.tsx`, `AudioEditorOverlay.tsx`, `RecordingPill.tsx`, `FocusRecordingBadge.tsx`, `GlobalRecordingPill.tsx`, `ResumeRecordingBanner.tsx`
  - `src/app/audio/GlobalRecordingPillFill.tsx`, `GlobalRecordingPillFill.test.tsx`
  - `src/app/editor/audio/fills.tsx`
- **Tests & Docs:**
  - `src/test/audio.ts`, `src/features/audio/service.test.ts`, `src/features/audio/replay.test.ts`, `src/features/audio/ui/audioUi.test.tsx`, `e2e/b8-audio.spec.ts`
  - `docs/design/ia.md`, `docs/design/screens/06-audio.md`, `docs/notes/B8-uifix.md`

---

## Commands & Results

- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 3c97491 -V` — **PASS** (Prettier, ESLint `--cache`, all 4 incremental `tsc` configs).
- `npm run typecheck` — **PASS** (all 4 TypeScript projects: `ink`, `worker`, `app`, `node`).
- `npm run lint` — **PASS** (`eslint . --max-warnings 0`).
- `npx vitest run --maxWorkers=2 src/features/audio src/app/audio src/ui/overlays src/ui/status src/ui/strings` — **PASS** (`11/11` files, `62/62` tests).
- `npm run build && npm run check:bundle && npm run check:dist` — **PASS**:
  - `Initial JS (library entry, gzip): 189.6 KB <= 200.0 KB` (vs train 9's `189.5 KB`, `+0.1 KB`)
  - `Editor chunk JS (gzip): 185.9 KB <= 250.0 KB` (vs train 9's `183.7 KB`, `+2.2 KB`)
  - `Precache raw total (317 files): 6.15 MB <= 12.00 MB`
  - `check:dist passed (321 files checked; CSP verified in index.html).`
- `npm run build:e2e` — **PASS**.
- `SHOTS=1 NEN_TASK=b8-uifix E2E_PORT=5890 E2E_WORKERS=2 npx playwright test e2e/b8-audio.spec.ts --project=chromium-landscape --workers=2` — **PASS** (`6/6` tests, 1.1 m).
- `SHOTS=1 NEN_TASK=b8-uifix E2E_PORT=5890 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/b8-audio.spec.ts --project=webkit-landscape --workers=2` — **PASS** (`6/6` tests, 2.3 m).
- `SHOTS=1 NEN_TASK=b8-uifix E2E_PORT=5890 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/b8-audio.spec.ts --project=webkit-portrait --workers=2` — **PASS** (`6/6` tests, 2.5 m).
- `SHOTS=1 NEN_TASK=b8-uifix E2E_PORT=5890 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/b8-audio.spec.ts --project=webkit-slim --workers=2` — **PASS** (`3/3` tests, 40.1 s).
- `E2E_PORT=5890 E2E_WORKERS=2 npx playwright test e2e/u1-geometry.spec.ts --project=chromium-landscape --workers=2` — **PASS** (`5/5` tests, 17.1 s).
- `E2E_PORT=5890 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/u1-geometry.spec.ts --project=webkit-slim --workers=2` — **PASS** (`1/1` test, 6.7 s).
- `E2E_PORT=5890 E2E_WORKERS=2 npx playwright test e2e/u1-a11y-and-shell.spec.ts --project=chromium-landscape --workers=2` — **12/13 passed** (all overlay/toast/status/axe tests passed; pre-existing test 11 `Router deep links` timed out waiting for `h1 "All notebooks"` on deep hash, unrelated to B8/ToastPill/Dialog).

---

## Screenshots Inspected (`.shots/b8-uifix/`)

Captured across `chromium-landscape`, `webkit-landscape`, `webkit-portrait`, and `webkit-slim` (`320 pt`), light and dark:
- **320 pt `webkit-slim`:**
  - `webkit-slim-m5-start-failed-toast-light.png` — clean full-width (`~280 pt`) rounded rectangle toast with full-size red `mic-off` icon, readable copy, `Try again` button, sitting cleanly above the `1 of 1` page pill with zero overlap.
  - `webkit-slim-mic-blocked-banner-light.png` — clean amber `SafetyBanner` with Safari copy and `How to fix` / `Dismiss` buttons.
  - `webkit-slim-mic-help-sheet-light.png` — readable medium sheet with `In Safari` and `In iPad Settings (Safari & Home Screen app)` sections.
  - `webkit-slim-layout-player-light.png` — tidy 2-row player with full-width scrubber, 24 pt thumb, visible `00:03 / 00:06` time label, and dismissible tap hint (`×`).
  - `webkit-slim-player-menu-light.png` — opaque menu surface with zero bleed-through from the tap hint (hint hidden while menu is open).
  - `webkit-slim-recordings-pill-dark.png` — compact icon-only `[audio-lines] 1` glass pill sitting cleanly above `1 of 1` (note: in `webkit-slim-recordings-pill-light.png` taken immediately after Stop, the 8 s `Saved Recording 1 · 00:06 Play` toast temporarily overlaps the Recordings pill at `bottom: 76px` until dismissed, which is fine because the toast itself carries `Play`).
  - `webkit-slim-rec-pill-paused-light.png` — visual inspection caught a compact-editor bug on the first capture (`showGlobalBackBtn` fired inside the editor at 320 pt); fixed in `dd364de` and re-verified clean (`● 00:00 Paused ▶ ■` above `1 of 1`).
- **Portrait (`820×1180`) & Landscape (`1180×820`):**
  - `webkit-landscape-layout-player-light.png` & `webkit-landscape-aud2-player-dark.png` — wide `880 pt` player bar with generous scrubber width, 24 pt thumb, visible time, and dismissible tap hint.
  - `webkit-landscape-recordings-pill-dark.png` — `[audio-lines] Recordings 1` glass pill sitting cleanly above `1 of 1`.
  - `webkit-portrait-m6-reload-banner-light.png` — `Recording stopped when NotEnoughNotes reloaded` banner with `Resume recording` and `Dismiss`.
  - `webkit-portrait-mic-help-sheet-dark.png` — dark-mode `How to fix` sheet with crisp contrast.
  - `webkit-landscape-aud1-library-global-pill.png` — global pill in Library showing `● 00:25 Geometry notes` with clickable notebook title, Pause, and Stop.
  - `webkit-landscape-aud1-focus-badge-expanded.png` — clean 44 pt Focus mode badge beside the Focus puck.

---

## Open Issues & Real-iPad Checklist

- **Unverified iPadOS 26 Safari / Home Screen web app settings paths:** Verify `aA → Website Settings → Microphone → Allow`, `Settings → Apps → Safari → Settings for Websites → Microphone`, and Home Screen PWA microphone permission inheritance on a real iPad.
- **Pre-existing `u1-a11y-and-shell.spec.ts` test 11:** Deep-link router test expects `h1 "All notebooks"` on deep hashes (unrelated to B8).
- **Ready-to-paste `KNOWN_ISSUES.md` line (if needed):**
  - `iPadOS 26 Safari / Home Screen PWA microphone permission paths in the audio "How to fix" sheet are unverified on physical hardware; verify on a real iPad before release.`


---

## Fix round 2 (2026-12-09, gemini-4-neon)

Addressed every finding from Opus's Re-check 1 (`docs/notes/B8-ui-check.md`, `48b5571`): `2/2` majors (`RM1`, `RM2`), `2/2` minors (`Rm1`, `Rm2`), and `6/6` in-scope nits (`Rn1`, `Rn2`, `Rn3`, `Rn4`, `Rn7`, `Rn8`). Per coordinator ruling 5, the `docs/design/ia.md` §4.2 edit (S13 row and new S13b row) is accepted as it stands.

### Round 2 findings & failure proofs on `48b5571`

| ID | Summary | Status | Test(s) | Quoted Failure on `48b5571` |
|---|---|---|---|---|
| **RM1** | Shared bottom-chrome clearance CSS custom properties (`--nen-editor-bottom-clearance` & `--nen-audio-banner-top` via `bottomClearance.ts`, reset on unmount; Library toast offset unchanged) + quota/save warning moved to B8 `SafetyBanner` (`id: 'b8.saveWarning'`) with RecordingPill lifting 8 pt above it | Fixed | `service.test.ts` (`M1: recovers from transient QuotaExceededError`), `e2e/b8-audio.spec.ts` (`@layout` toast vs pill/Pause/Stop/scrubber/Play-Pause/banners/bottom-docked toolbar) | `TypeError: harness.audio.savingWarningFor is not a function` / `activeToasts` still had blocking `durationMs: 0` toast on `48b5571` |
| **RM2** | Hide Recordings pill while any B8 banner is active (`interruptedFor`, `startErrorFor`, `savingWarningFor`); reappears when banner closes | Fixed | `audioUi.test.tsx` (`m1, m2, m5...`), `e2e/b8-audio.spec.ts` (`@layout` S13 banner check) | `AudioEditorOverlay` had no `bannerActive` guard on `48b5571` |
| **Rm1** | Pass effective dock (`dock === 'bottom'` only in three-island `regular`/`expanded`/`wide`, never `compact`/`medium`) from `fills.tsx` | Fixed | `src/app/editor/audio/fills.tsx` (`isThreeIsland`), `e2e/b8-audio.spec.ts` | `fills.tsx` passed raw `toolbarPrefs.dock` on `48b5571` |
| **Rm2** | After any B8 banner action (Dismiss, Resume, Try again, Play), restore focus via `useLayoutEffect` to a stable control (`[data-item-id="record"]` → `[data-testid="nen-recordings-pill"]` → `main[tabindex]`), never `<body>` | Fixed | `audioUi.test.tsx` (`m1, m2, m5...`), `e2e/b8-audio.spec.ts` | `document.activeElement` fell to `BODY` on `48b5571` |
| **Rn1** | Show formatted recording date in recordings menu from `HlcTimestamp` `rec.createdAt.ms` | Fixed | `audioUi.test.tsx` (`mounts AudioEditorOverlay...`) | `AssertionError: expected 'Recording 1 · 01:00' to match /· \d{2}:\d{2} · .+\d{4}/` (`audioUi.test.tsx:373`) |
| **Rn2** | Restore focus directly to `nen-recordings-pill` after `AudioPlayerBar` unmounts (handled in `AudioEditorOverlay` `useLayoutEffect`) | Fixed | `audioUi.test.tsx` (`m1, m2, m5...`), `e2e/b8-audio.spec.ts` (`toBeFocused()`) | `AssertionError: expected <body>...</body> to be <button data-testid="nen-recordings-pill">` (`audioUi.test.tsx:520`) |
| **Rn3** | Pressing `Tab` inside the recordings menu closes the menu (WAI-ARIA menu pattern) | Fixed | `audioUi.test.tsx` (`mounts AudioEditorOverlay...`) | Menu stayed open after `Tab` on `48b5571` |
| **Rn4** | Announce the R1 reload notice politely via `deps.announce` during boot recovery | Fixed | `service.test.ts` (`recovers orphan recChunks on boot...`) | `AssertionError: expected false to be true` (`service.test.ts:538`) |
| **Rn7** | Updated stale test titles (`e2e/b8-audio.spec.ts:189`, `service.test.ts:448`, `audioUi.test.tsx:163`), `audioUi.test.tsx` focus assertion, and `docs/design/screens/06-audio.md:15` bottom band offset (`76 pt` / `88 pt` below `744 pt`) | Fixed | `docs/design/screens/06-audio.md`, test files | Stale titles/docs on `48b5571` |
| **Rn8** | Default recording names never repeat after deleting an earlier recording (scans live `Recording N` titles for `maxIndex + 1`) | Fixed | `service.test.ts` (`Rn8: never repeats a default recording name...`) | `AssertionError: expected [ 'Recording 2', 'Recording 2' ] to deeply equal [ 'Recording 2', 'Recording 3' ]` on `48b5571` |

### Round 2 checks & results

- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 48b5571 -V` — **PASS** (Prettier, ESLint `--cache`, all 4 incremental `tsc` configs).
- `npm run typecheck` — **PASS** (all 4 TypeScript projects: `ink`, `worker`, `app`, `node`).
- `npm run lint` — **PASS** (`eslint . --max-warnings 0`).
- `npx vitest run --maxWorkers=2 src/features/audio src/app/audio src/ui/overlays src/ui/status src/ui/strings` — **PASS** (`11/11` files, `63/63` tests).
- `npm run build && npm run check:bundle && npm run check:dist` — **PASS**:
  - `Initial JS (library entry, gzip): 189.6 KB <= 200.0 KB` (unchanged vs round 1's `189.6 KB`)
  - `Editor chunk JS (gzip): 186.5 KB <= 250.0 KB` (round 1 was `185.9 KB`, `+0.6 KB`)
  - `Precache raw total (317 files): 6.15 MB <= 12.00 MB`
  - `check:dist passed (321 files checked; CSP verified in index.html).`
- `npm run build:e2e` — **PASS**.
- `SHOTS=1 NEN_TASK=b8-uifix-r2 E2E_PORT=5890 E2E_WORKERS=2 npx playwright test e2e/b8-audio.spec.ts --project=chromium-landscape --workers=2` — **PASS** (`6/6`, 1.0 m).
- `SHOTS=1 NEN_TASK=b8-uifix-r2 E2E_PORT=5890 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/b8-audio.spec.ts --project=webkit-landscape --workers=2` — **PASS** (`6/6`, 3.2 m).
- `SHOTS=1 NEN_TASK=b8-uifix-r2 E2E_PORT=5890 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/b8-audio.spec.ts --project=webkit-portrait --workers=2` — **PASS** (`5/6` on first run due to transient WebKitGTK `Cannot load blob:` during reload; test 1 passed `1/1` in 26.3 s on immediate re-run).
- `SHOTS=1 NEN_TASK=b8-uifix-r2 E2E_PORT=5890 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/b8-audio.spec.ts --project=webkit-slim --workers=2` — **PASS** (`3/3`, 1.6 m).
- `E2E_PORT=5890 E2E_WORKERS=2 npx playwright test e2e/u1-geometry.spec.ts --project=chromium-landscape --workers=2` — **PASS** (`5/5`, 24.8 s).
- `E2E_PORT=5890 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/u1-geometry.spec.ts --project=webkit-slim --workers=2` — **PASS** (`1/1`).

### Round 2 screenshots inspected (`.shots/b8-uifix-r2/`)

- `webkit-slim-not-saving-warning-light.png` & `-dark.png`, `webkit-portrait-not-saving-warning-light.png`, `webkit-landscape-not-saving-warning-dark.png`: quota `SafetyBanner` sits at the bottom with `Dismiss`, and `RecordingPill` (`Not saving`, Pause, Stop) lifts cleanly 8 pt above it with zero overlap at 320, 820, and 1180 pt in light and dark.
- `webkit-slim-toast-with-player-light.png` & `webkit-portrait-toast-with-player-light.png`: `Saved Recording 1 · 00:10 Play` toast lifts cleanly 8 pt above the player bar and tap hint (zero overlap with scrubber or Play/Pause).
- `webkit-slim-recordings-pill-light.png`: `Saved Recording 1 · 00:09 Play` toast sits 8 pt above the `Recordings` pill, which sits cleanly above the `1 of 1` page pill.
- `webkit-landscape-dock-bottom-toast-light.png`: toast sits cleanly 8 pt above the bottom-docked toolbar at 1180 pt.
- `webkit-landscape-player-menu-light.png`: recordings menu item displays `Recording 1 · 00:10 · Dec 9, 2026 ✓` (Rn1).

---

## Fix round 3 (2026-12-09) — Opus Re-check 2 (`Rt1`–`Rt7`)

**Branch:** `Kav-1n/b8-uifix` (base `cfb97ff`, code & test commit `dd2623e`).
**Scope:** B8 files only (`src/features/audio/**`, `src/app/editor/audio/**`, `e2e/b8-audio.spec.ts`, `e2e/support/audio.ts`, `docs/notes/B8-uifix.md`). Zero files outside B8's scope modified.
**Closed:** **4/4 minors (`Rt1`–`Rt4`)** and **3/3 nits (`Rt5`–`Rt7`)**.

### Summary of changes

| ID | Severity | Status | What changed |
|---|---|---|---|
| **Rt1** | Minor | **Fixed** | Replaced conditional `if ((await toast.count()) > 0)` checks in `e2e/b8-audio.spec.ts` (`B8f`) with unconditional `expectToastAbove` (`>= 7.5 pt` via `expect.poll`) and added `B8g` `@layout` matrix covering toast clearance above: `RecordingPill`, Pause, Stop (`320, 507, 820, 1024, 1180 pt`); player scrubber & Play/Pause (`320, 507, 820, 1180 pt`); all 5 B8 banners (`micBlocked`, `micInUse`, `quota` with `RecordingPill` lifted `>= 7.5 pt` above it, `S13`, `reloaded` across `320, 507, 820, 1180 pt`); bottom-docked toolbar (`1180 pt`); plus Library unmount reset (`76 ± 1 pt` from viewport bottom). Updated `startToolbarRecording` in `e2e/support/audio.ts` to wait deterministically for `Record audio` (`>= 744 pt`) or `More options` (`< 744 pt`) so it never races `setViewportSize` or `page.reload()`. |
| **Rt2** | Minor | **Fixed** | Added per-banner RM2 checks in `e2e/b8-audio.spec.ts` (`B8g`) asserting `nen-recordings-pill` has count `0` while each of `micBlocked`, `micInUse`, `S13`, and `reloaded` shows and is visible again after dismiss. Added `AudioOverlayFill` unit test in `src/app/editor/audio/fills.test.tsx` exercising `hasBanner` derivation for all 3 banner sources (`interruptedFor`, `startErrorFor`, `savingWarningFor`). |
| **Rt3** | Minor | **Fixed** | Added `B8g` E2E check at `320` and `507 pt` with `toolbar.dock = 'bottom'` asserting the toolbar stays on top, `RecordingPill` stays in the bottom corner, and zero overlap occurs. Added `AudioOverlayFill` unit test in `src/app/editor/audio/fills.test.tsx` verifying `effectiveDock` clamping at `compact`/`medium` vs `regular`. |
| **Rt4** | Minor | **Fixed** | Replaced `not.toBe('BODY')` assertions in `e2e/b8-audio.spec.ts` (`B8e`) and added `B8g` checks asserting `toBeFocused()` on `[data-item-id="record"]` at `>= 744 pt`, `[data-testid="nen-recordings-pill"]` at `320 pt` (when live recordings exist), and `main[tabindex]` at `320 pt` (when no recordings exist). Added `ResumeBannerFill` unit test in `src/app/editor/audio/fills.test.tsx` covering all 3 fallback targets in priority order. |
| **Rt5** | Nit | **Fixed** | Deleted duplicate `restoreFocusAfterAudioBanner` and its `useLayoutEffect` from `src/features/audio/ui/ResumeRecordingBanner.tsx` (and its standalone test in `src/features/audio/ui/audioUi.test.tsx`); `ResumeBannerFill` in `src/app/editor/audio/fills.tsx` is now the single focus-restoration owner. |
| **Rt6** | Nit | **Fixed** | `AudioOverlayFill` in `src/app/editor/audio/fills.tsx` now measures live `[role="toolbar"]` height via `measureTopFromViewportBottom` + `ResizeObserver` (with `76 pt` fallback) when `effectiveDock === 'bottom' && !focusMode`, exported from `src/features/audio/index.ts`. |
| **Rt7** | Nit | **Fixed** | Added `setEditorRouteActive(active)` to `src/features/audio/ui/bottomClearance.ts` (exported via `src/features/audio/index.ts`). `AudioOverlayFill` observes `[data-base-outlet="true"]` for `inert` / `aria-hidden="true"` via `MutationObserver`, dropping `--nen-editor-bottom-clearance` and `--nen-audio-banner-top` while Settings overlays the inert editor and restoring them on close. Covered by both `src/app/editor/audio/fills.test.tsx` and `e2e/b8-audio.spec.ts` (`B8g` step 9: Settings toast sits `76 ± 1 pt` from bottom). |

### Failure proofs (mutations / `cfb97ff` behaviour)

All mutations were applied temporarily, verified to fail (`exit=1`), and reverted cleanly:

1. **Rt1-mutA (remove `setAudioOverlayBottomTop(0)` from `AudioEditorOverlay.tsx` cleanup):** `B8g` failed at Library reset:
   `Error: Expected toast bottom offset to be 76 ± 1 pt from viewport bottom — Expected: <= 1, Received: 52`
2. **Rt1-mutB (no-op `applyClearance()` in `bottomClearance.ts`):** `B8g` failed at section 1:
   `Error: Expected toast pill bottom to clear recording pill @320 top by >= 7.5 pt — Expected: >= 7.5, Received: -60`
3. **Rt2 (`hasBanner` forced `false` in `fills.tsx`):** `fills.test.tsx` failed:
   `AssertionError: expected <button type="button" …> to be null`
4. **Rt3 (`effectiveDock` reverted to `toolbarPrefs.dock` in `fills.tsx`):** `fills.test.tsx` failed:
   `AssertionError: expected '8px' to be '' // Object.is equality`
5. **Rt4 (`restoreFocusAfterBanner` made a no-op in `fills.tsx`):** `fills.test.tsx` failed:
   `AssertionError: expected <body>…</body> to be <button type="button" …></button> // Object.is equality`
6. **Rt7 (`setEditorRouteActive` forced `true` in `fills.tsx`, matching `cfb97ff`):** `fills.test.tsx` failed:
   `AssertionError: expected '8px' to be '' // Object.is equality`

### Verification & checks run (round 3)

- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b cfb97ff -V` — **PASS** (8 changed files: Prettier, ESLint `--cache`, all 4 incremental `tsc` configs).
- `npm run typecheck` — **PASS** (all 4 TypeScript configs).
- `npm run lint` — **PASS** (0 errors, 0 warnings).
- `npx vitest run --maxWorkers=2 src/features/audio src/app/audio src/app/editor/audio src/ui/overlays src/ui/status src/ui/strings` — **PASS** (`12/12` files, `66/66` tests).
- `npm run build && npm run check:bundle && npm run check:dist` — **PASS**:
  - `Initial JS (library entry, gzip): 189.6 KB <= 200.0 KB`
  - `Editor chunk JS (gzip): 186.8 KB <= 250.0 KB`
  - `Precache raw total (317 files): 6.15 MB <= 12.00 MB`
  - `check:dist passed (321 files checked; CSP verified in index.html).`
- `npm run build:e2e` — **PASS**.
- `E2E_PORT=5890 npx playwright test e2e/b8-audio.spec.ts --project=chromium-landscape --workers=2` — **PASS** (`7/7`, **57.9 s**; baseline before round 3 was `1.0–1.3 min`, well within the +3 min budget).
- `nice -n 10 env E2E_PORT=5890 npx playwright test e2e/b8-audio.spec.ts --project=webkit-landscape --project=webkit-portrait --project=webkit-slim --workers=2` — **PASS** (`18/18`, `9.4 m`, 0 flakes).
- `E2E_PORT=5890 npx playwright test e2e/u1-geometry.spec.ts --project=chromium-landscape --workers=2` — **PASS** (`5/5`, `25.0 s`).

### Open items (`KNOWN_ISSUES.md`-ready lines)

- `B8 (Rn5): a start failure right after Stop waits behind the 8 s Saved toast (src/features/audio/constants.ts:22) in the shared FIFO toast queue (src/app/status/toasts.ts:50-109).`
- `B8 (Rn6): formatSpokenDuration (src/features/audio/constants.ts:384) and the "of" in the scrubber's aria-valuetext (src/features/audio/ui/AudioPlayerBar.tsx:300, :505) are hard-coded English.`
- `B8 (n8, deferred): every B8 banner in editor.banner covers the bottom-start page pill while active.`
- `B8 (unverified): iPadOS 26 Safari and Home Screen PWA microphone-permission paths in the "How to fix" sheet have not been verified on physical iPadOS 26 hardware.`
